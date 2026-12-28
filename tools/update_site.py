#!/usr/bin/env python3
"""Update dashboard.html, index.html, cv.html and the CV (Word + PDF) from Google Scholar.

  python3 tools/update_site.py --list            stored Scholar records: index | cites | year | title | venue
  python3 tools/update_site.py --missing         Scholar titles with no close match in the CV
  python3 tools/update_site.py changes.json      apply changes, rebuild the PDF, check totals

changes.json (every key except snapshot and profile is optional):
{"snapshot":"2026-12-28",
 "profile":{"sinceYear":2021,"Citations":{"all":0,"since":0},"h-index":{...},"i10-index":{...}},
 "history":[[2007,20],...],
 "total_records":285,                     number of rows on the Scholar profile
 "cites":{"0":430},                       record index -> new citation count
 "authors":{"88":"..."},                  record index -> corrected author string
 "venues":{"12":"..."},                   record index -> corrected venue (e.g. preprint now published)
 "added":[[title,authors,venue,cites,year,sid,rank]],
 "cv_entries":[{"section":"2026|journal|preprints","authors":"A, B.; & C, D. (2026).","title":"...","venue":"...","rest":"..."}],
 "cv_remove_preprint":["exact title"]}    drop a preprint line once its published version is added
Stops without writing anything if citations or the record count do not add up to the profile."""
import sys, re, json, copy, subprocess, unicodedata, datetime, pathlib, asyncio
import docx
ROOT = pathlib.Path(__file__).resolve().parent.parent
DASH, DOCX = ROOT/'dashboard.html', ROOT/'docs/Wajdi_Zaghouani_CV.docx'
RX = re.compile(r'(<script id="scholar-data" type="application/json">)(.*?)(</script>)', re.S)
PRE = 'Preprints (not yet peer reviewed)'
def norm(s):
    s = ''.join(c for c in unicodedata.normalize('NFKD', s.lower()) if not unicodedata.combining(c))
    return re.sub(r'[\W_]', '', s)
def load(): return json.loads(RX.search(DASH.read_text('utf-8'))[2])

def sub1(pat, rep, s):
    s, n = re.subn(pat, lambda m: m[1]+rep+m[2], s, flags=re.S)
    assert n == 1, (pat, n); return s

def find(ps, text): return next((i for i, p in enumerate(ps) if p.text.strip() == text), None)
def fill(p_el, e, doc):
    """p_el is a clone of an existing entry; rewrite its runs: bold authors, title in italics, the rest plain (one style for the whole CV)."""
    from docx.text.paragraph import Paragraph
    p = Paragraph(p_el, doc._body); runs = p.runs
    ital = next(r for r in runs if r.italic); plain = next(r for r in runs if not r.italic and not r.bold)
    bold = next(r for r in runs if r.bold)
    parts = [(bold, e['authors']), (plain, ' '), (ital, e['title'].rstrip('.')+('' if e['title'][-1] in '?!' else '.')), (plain, ' '), (plain, e['venue'] + e['rest'])]
    els = []
    for src, t in parts:
        el = copy.deepcopy(src._r)
        for x in list(el):
            if x.tag.endswith('}t') or x.tag.endswith('}br') or x.tag.endswith('}tab'): el.remove(x)
        els.append((el, t))
    for r in runs: r._r.getparent().remove(r._r)
    from docx.text.run import Run
    for el, t in els: p_el.append(el); Run(el, p).text = t

def update_cv(ch, metrics_line):
    d = docx.Document(DOCX); ps = d.paragraphs
    m = [p for p in ps if 'i10' in p.text and 'Google Scholar,' in p.text]; assert len(m) == 1
    rs = [r for r in m[0].runs if r.text.strip()]
    keep = m[0].text[:len(m[0].text)-len(m[0].text.lstrip())]
    fw = re.search(r'Scopus.*$', m[0].text.strip(), re.S)[0]
    first = rs[0]; lead = '\n' if '\n' in keep else ''
    first.text = lead + metrics_line + fw
    for r in rs[1:]: r.text = ''
    tmpl = next(p for p in ps if 'arXiv preprint arXiv:2608.22366' in p.text)
    for t in ch.get('cv_remove_preprint', []):
        i = find(ps, PRE)
        hit = [p for p in ps[i:i+80] if norm(t) in norm(p.text)]; assert len(hit) == 1, t
        assert hit[0]._p is not tmpl._p or len(ch['cv_remove_preprint']) == 1
        hit[0]._p.getparent().remove(hit[0]._p)
    for e in ch.get('cv_entries', []):
        ps = d.paragraphs
        if e['section'] != 'preprints' or find(ps, PRE):
            lo = find(ps, PRE) if e['section'] == 'preprints' else 0
            hi = len(ps) if e['section'] == 'preprints' else (find(ps, PRE) or len(ps))
            if any(norm(e['title']) in norm(p.text) for p in ps[lo:hi] if re.search(r'(19|20)\d\d', p.text) and 'Dataset;' not in p.text):
                print('already in CV:', e['title'][:70]); continue
        if e['section'] == 'journal': after = ps[find(ps, 'Journal Articles')+1]
        elif e['section'] == 'preprints':
            if find(ps, PRE) is None:
                end = find(ps, 'Research Grants Evaluation'); h = copy.deepcopy(ps[find(ps, 'Journal Articles')]._p)
                ps[end]._p.addprevious(h); d.paragraphs[end].runs[0].text = PRE
                for r in d.paragraphs[end].runs[1:]: r.text = ''
                blank = copy.deepcopy(ps[find(ps, 'Journal Articles')+1]._p); h.addnext(blank)
                blank.addnext(tmpl._p); tmpl._p.addnext(copy.deepcopy(blank)); ps = d.paragraphs
            after = ps[find(ps, PRE)+1]
        else:
            i = find(ps, e['section'])
            if i is None:                                   # first paper of a new year
                top = find(ps, 'Published Conference Papers (Peer Reviewed)'); old = next(j for j in range(top+1, len(ps)) if re.fullmatch(r'20\d\d', ps[j].text.strip()))
                y = copy.deepcopy(ps[old]._p); ps[old]._p.addprevious(y); b = copy.deepcopy(ps[top+1]._p); y.addnext(b); b.addnext(copy.deepcopy(b))
                ps = d.paragraphs; q = ps[old]; q.runs[0].text = e['section']
                for r in q.runs[1:]: r.text = ''
                i = old
            after = ps[i+1]
        el = copy.deepcopy(tmpl._p); after._p.addnext(el); fill(el, e, d); print('added to CV:', e['title'][:70])
    d.save(DOCX)
    subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', str(ROOT/'docs'), str(DOCX)], check=True, capture_output=True)

async def dash_counts():
    """Ask the dashboard's own code for its de-duplicated paper count and shared-task count."""
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); await pg.goto(DASH.as_uri()); await pg.wait_for_timeout(1500)
        t = await pg.inner_text('body'); await b.close(); assert not errs, errs; return t

def main():
    a = sys.argv[1]; d = load(); R = d['records']
    if a == '--list':
        print(d['snapshot'], json.dumps(d['profile']))
        for i, r in enumerate(R): print(i, r[3], r[4], r[0], r[2], sep=' | ')
        return
    if a == '--missing':
        P = [set(re.findall(r'\w{4,}', p.text.lower())) for p in docx.Document(DOCX).paragraphs]
        for i, r in enumerate(R):
            w = set(re.findall(r'\w{4,}', r[0].lower()))
            if w and max(len(w & p) for p in P)/len(w) < .8: print(i, r[4], r[0], r[1], r[2], sep=' | ')
        return
    ch = json.load(open(a)); pr = ch['profile']
    for k, v in ch.get('cites', {}).items(): R[int(k)][3] = v
    for k, v in ch.get('authors', {}).items(): R[int(k)][1] = v
    for k, v in ch.get('venues', {}).items(): R[int(k)][2] = v
    have = {(norm(r[0]), norm(r[2])) for r in R}
    R += [r for r in ch.get('added', []) if (norm(r[0]), norm(r[2])) not in have]
    tot = sum(r[3] for r in R)
    if tot != pr['Citations']['all']: sys.exit(f"STOP: records sum to {tot} citations, profile says {pr['Citations']['all']}. Nothing written.")
    if ch.get('total_records') and len(R) != ch['total_records']: sys.exit(f"STOP: {len(R)} records, profile lists {ch['total_records']}. Nothing written.")
    d.update(snapshot=ch['snapshot'], profile=pr, declared=len(R), parsed=len(R))
    if ch.get('history'): d['history'] = [{'year': y, 'cites': c} for y, c in ch['history']]
    s = DASH.read_text('utf-8'); js = json.dumps(d, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    DASH.write_text(RX.sub(lambda m: m[1]+js+m[3], s), 'utf-8')
    day = datetime.date.fromisoformat(ch['snapshot']); my = f'{day:%B %Y}'; c = f"{pr['Citations']['all']:,}"
    h, i10 = str(pr['h-index']['all']), str(pr['i10-index']['all'])
    update_cv(ch, f'Citations: {c}; h‐index {h}; i10‐index: {i10} (Google Scholar, {my}); ')
    t = asyncio.run(dash_counts()); (ROOT.parent/'dash.txt').write_text(t)
    n = re.search(ch.get('papers_regex', r'PAPERS\s+([\d,]+)'), t, re.I); assert n, 'paper count not found on dashboard'
    papers = n[1]; print('papers (merged):', papers)
    f = ROOT/'cv.html'; s = f.read_text('utf-8')
    for lbl, v in (('Total citations', c), ('h-index', h), ('i10-index', i10), ('Publications on Google Scholar', papers)):
        s = sub1(r'(<div class="val"[^>]*>)[\d,]+(</div> <div class="lbl"[^>]*>'+re.escape(lbl)+'</div>)', v, s)
    s = sub1(r'(PDF, last updated )\w+ \d{4}(</div>)', my, s)
    s = sub1(r'(from Google Scholar, )\d+ \w+ \d{4}( \()', f'{day.day} {my}', s); f.write_text(s, 'utf-8')
    f = ROOT/'index.html'; s = f.read_text('utf-8')
    for lbl, v in (('Citations', c), ('Papers on Google Scholar', papers)):
        s = sub1(r'(<div class="df-v">)[\d,]+(</div><div class="df-l">'+lbl+'</div>)', v, s)
    s = sub1(r'(Figures as of )\w+ \d{4}(\.)', my, s); f.write_text(s, 'utf-8')
main()
