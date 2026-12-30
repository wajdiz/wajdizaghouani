/* Math Prep (/sites/math-prep): maths preps for a student, with a parent view of what was done.
   Sign-in: a parent uses their Atlas account (the one shared by all /sites); a student uses a 6-digit PIN
   the parent made for them. Server routes: /api/mp/* on the Atlas accounts server (services/mind-atlas-auth).
   Preps are plain data files in quizzes/ that push themselves onto window.MATHPREP_QUIZZES. */
(function () {
'use strict';
const QUIZZES = window.MATHPREP_QUIZZES || [];
const API = (window.ATLAS_API || 'https://atlas-api.wajdizaghouani.com').replace(/\/$/, '');
const PK = 'mind-atlas-auth', SK = 'math-prep-student', MK = 'math-prep-mode', QK = 'math-prep-queue', CK = 'math-prep-cache';
const $ = (id) => document.getElementById(id);
const app = $('app'), topbar = $('topbar');
const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
const safe = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const quizById = (id) => QUIZZES.find((q) => q.id === id);

/* ---------------------------------------------------------------- state */
let parentAuth = ls.get(PK), studentAuth = ls.get(SK);
let mode = null;            // 'student' | 'parent'
let rows = {};              // student (or preview): quiz id -> { data, secs, last, started }
let family = null;          // parent: reply of /api/mp/me
let preview = false;        // parent trying a prep: nothing is saved
let offline = false, loaded = false, saveState = '';
const ui = {};              // per quiz: which question is open, hints shown, choice picked this visit
let gateMsg = '';

function pickMode() {
  const want = ls.get(MK);
  if (studentAuth && parentAuth) mode = want === 'parent' ? 'parent' : 'student';
  else mode = studentAuth ? 'student' : parentAuth ? 'parent' : null;
}

async function api(path, opt = {}) {
  const o = { method: opt.method || (opt.body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json' } };
  if (opt.token) o.headers.Authorization = opt.token;
  if (opt.body) o.body = JSON.stringify(opt.body);
  if (opt.keepalive) o.keepalive = true;
  let r;
  try { r = await fetch(API + path, o); } catch (e) { const err = new Error('No connection. Check the internet and try again.'); err.status = 0; throw err; }
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!r.ok) {
    let msg = (j && j.message) || 'Something went wrong. Please try again.';
    if (r.status === 400 && /authenticate/i.test(msg)) msg = 'Wrong email or password.';
    if (r.status === 429 && !/PIN/.test(msg)) msg = 'Too many tries. Wait a minute and try again.';
    const err = new Error(msg); err.status = r.status; throw err;
  }
  return j;
}

/* ---------------------------------------------------------------- progress data (same rules as the server) */
function applyLocal(d, a) {
  const t = a.t;
  if (a.type === 'time') return;
  if (a.type === 'open') { d.seen = d.seen || {}; if (!d.seen[a.view]) d.seen[a.view] = t; return; }
  d.items = d.items || {};
  const key = a.sec + a.item, it = d.items[key] || (d.items[key] = {});
  if (a.type === 'pick') {
    if (it.ok) return;
    it.picks = it.picks || [];
    if (it.picks.length < 25) it.picks.push([a.choice, a.ok ? 1 : 0, t]);
    if (a.ok) { it.ok = t; it.done = it.done || t; it.first = it.picks.length === 1; it.peek = !!it.shown; }
  } else if (a.type === 'hint') { if (!it.ok) it.hints = Math.max(it.hints || 0, a.n || 1); }
  else if (a.type === 'reveal') { if (!it.ok && !it.shown) it.shown = t; }
  else if (a.type === 'mark') { it.marked = it.marked || t; it.done = it.done || t; }
}
function rowOf(qid) { return rows[qid] || (rows[qid] = { quiz: qid, data: {}, secs: 0, last: '', started: '' }); }
function itemOf(qid, sec, i) { const d = rowOf(qid).data; return (d.items && d.items[sec + i]) || {}; }

/* time on task: counts seconds while a prep is on screen, the tab is visible and the student was active in the last 90 s */
let activeSecs = 0, lastTouch = Date.now(), currentQuiz = null;
['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { lastTouch = Date.now(); }, { passive: true }));
setInterval(() => { if (currentQuiz && mode === 'student' && !preview && document.visibilityState === 'visible' && Date.now() - lastTouch < 90000) activeSecs++; }, 1000);
setInterval(() => { if (activeSecs >= 45 && currentQuiz) record(currentQuiz, { type: 'time' }); }, 60000);

/* queue of actions waiting to reach the server; kept in the browser so nothing is lost offline */
let queue = ls.get(QK) || [], sending = false, retry = null;
const cid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function record(qid, a) {
  a.t = new Date().toISOString(); a.cid = cid();
  if (a.type !== 'time') applyLocal(rowOf(qid).data, a);
  rowOf(qid).last = a.t;
  if (preview || mode !== 'student' || !studentAuth) return;
  if (activeSecs > 0) { a.secs = activeSecs; rowOf(qid).secs += activeSecs; activeSecs = 0; }
  queue.push({ sid: studentAuth.record.id, quiz: qid, a }); ls.set(QK, queue);
  cacheRows(); flush();
}
function cacheRows() { if (studentAuth) ls.set(CK, { sid: studentAuth.record.id, rows }); }
function setSave(s) { saveState = s; const el = $('savepill'); if (el) { el.textContent = s === 'wait' ? 'Not saved yet. Will retry.' : s === 'ok' ? 'Saved ✓' : ''; el.className = 'savepill' + (s === 'wait' ? ' warn' : ''); } }
async function flush(keepalive) {
  if (sending || !studentAuth) return;
  queue = queue.filter((x) => x.sid === studentAuth.record.id);
  if (!queue.length) return;
  sending = true; clearTimeout(retry);
  try {
    while (queue.length) {
      const qid = queue[0].quiz, batch = [];
      for (const x of queue) { if (x.quiz !== qid || batch.length >= 60) break; batch.push(x); }
      const r = await api('/api/mp/act', { token: studentAuth.token, body: { quiz: qid, acts: batch.map((x) => x.a) }, keepalive });
      queue = queue.slice(batch.length); ls.set(QK, queue);
      if (!queue.some((x) => x.quiz === qid)) { rows[qid] = r; cacheRows(); }
    }
    setSave('ok');
  } catch (e) {
    if (e.status === 401 || e.status === 403) { sending = false; studentOut('Your sign-in ended. Ask your parent for the PIN and sign in again.'); return; }
    setSave('wait'); retry = setTimeout(flush, 20000);
  } finally { sending = false; }
}
window.addEventListener('online', () => flush());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { if (activeSecs >= 10 && currentQuiz && mode === 'student' && !preview) record(currentQuiz, { type: 'time' }); else flush(true); } });

/* ---------------------------------------------------------------- sessions */
function studentOut(msg) {
  studentAuth = null; ls.del(SK); ls.del(CK); rows = {}; saveState = ''; for (const k in ui) delete ui[k]; loaded = false; gateMsg = msg || '';
  pickMode(); location.hash = '#/'; start();
}
function parentOut() { parentAuth = null; ls.del(PK); family = null; loaded = false; pickMode(); location.hash = '#/'; start(); }

async function start() {
  pickMode(); preview = false; offline = false;
  if (mode === 'student') {
    try {
      const r = await api('/api/mp/me', { token: studentAuth.token });
      if (r.role !== 'student') throw Object.assign(new Error('x'), { status: 403 });
      studentAuth.student = r.student; studentAuth.record.name = r.student.name; ls.set(SK, studentAuth);
      rows = {}; for (const p of r.progress) rows[p.quiz] = p;
      // actions still waiting in this browser are newer than what the server has
      for (const x of queue) if (x.sid === studentAuth.record.id && x.a.type !== 'time') applyLocal(rowOf(x.quiz).data, x.a);
      cacheRows(); flush();
      api('/api/collections/users/auth-refresh', { method: 'POST', token: studentAuth.token }).then((x) => { if (x && x.token) { studentAuth.token = x.token; ls.set(SK, studentAuth); } }).catch(() => {});
    } catch (e) {
      if (e.status === 401 || e.status === 403 || e.status === 404) return studentOut('Your sign-in ended. Ask your parent for the PIN and sign in again.');
      const c = ls.get(CK); rows = c && c.sid === studentAuth.record.id ? c.rows : {}; offline = true;
    }
  } else if (mode === 'parent') {
    try {
      family = await api('/api/mp/me', { token: parentAuth.token });
      if (family.role !== 'parent') throw Object.assign(new Error('x'), { status: 403 });
    } catch (e) {
      if (e.status === 401) { parentAuth = null; ls.del(PK); gateMsg = 'Please sign in again.'; return start(); }
      if (e.status === 403) { parentAuth = null; gateMsg = ''; pickMode(); if (mode) return start(); }
      else { family = null; offline = true; }
    }
  }
  loaded = true; render();
}

/* ---------------------------------------------------------------- small pieces */
function fmtDate(iso, short) {
  if (!iso) return '';
  const d = new Date(String(iso).replace(' ', 'T')); if (isNaN(d)) return '';
  return d.toLocaleString(undefined, short ? { day: 'numeric', month: 'short' } : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function fmtTime(secs) { secs = secs || 0; if (secs < 60) return secs ? '1 min' : '0 min'; const m = Math.round(secs / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
function ago(iso) {
  if (!iso) return 'never';
  const ms = Date.now() - new Date(String(iso).replace(' ', 'T')).getTime(), d = Math.floor(ms / 86400000);
  if (ms < 3600000) return 'less than an hour ago'; if (d < 1) return 'today'; if (d < 2) return 'yesterday'; return d + ' days ago';
}
// stable shuffle of the answer choices, different for each student and question (most correct answers sit first in the data)
function order(seed, n) {
  let h = 2166136261; for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  const rnd = () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const seedBase = () => (mode === 'student' && studentAuth ? studentAuth.record.id : 'preview');
const keyFor = (x) => `Q${x.group}${x.part ? `(${x.part})` : ''}`;

function summarize(q, row) {
  const items = (row && row.data && row.data.items) || {};
  const s = { warmOk: 0, warmTotal: q.warm.length, ok: 0, done: 0, total: q.practice.length, first: 0, peek: 0, markedOnly: 0, wrong: 0, hints: 0, tried: 0,
    secs: (row && row.secs) || 0, last: (row && row.last) || '', started: (row && row.started) || '' };
  q.warm.forEach((x, i) => { if ((items['w' + i] || {}).ok) s.warmOk++; });
  q.practice.forEach((x, i) => {
    const it = items['p' + i] || {};
    const wrong = (it.picks || []).filter((p) => !p[1]).length;
    s.wrong += wrong; s.hints += it.hints || 0;
    if (it.done) s.done++;
    if (it.ok) { s.ok++; if (it.peek) s.peek++; else if (it.first) s.first++; }
    else if (it.marked) s.markedOnly++;
    else if ((it.picks || []).length) s.tried++;
  });
  s.status = !row || (!s.last && !Object.keys(items).length) ? 'none' : (s.warmOk === s.warmTotal && s.ok === s.total) ? 'done' : (s.done === s.total && s.warmOk === s.warmTotal) ? 'donemark' : 'going';
  return s;
}
function statusBadge(s) {
  return s.status === 'none' ? '<span class="badge n">Not started</span>' : s.status === 'done' ? '<span class="badge g">Finished ✓</span>'
    : s.status === 'donemark' ? '<span class="badge a">Finished, some not answered</span>' : '<span class="badge b">In progress</span>';
}
function bars(s) {
  const row = (label, a, b) => `<div class="bar-row"><span>${label}</span><div class="bar"><i style="width:${b ? a / b * 100 : 0}%"></i></div><span>${a}/${b}</span></div>`;
  return `<div class="bars">${row('Warm-up', s.warmOk, s.warmTotal)}${row('Questions', s.done, s.total)}</div>`;
}

/* ---------------------------------------------------------------- top bar and footer */
function paintTop(q, view) {
  let nav = '';
  if (q) nav = [['home', 'Start'], ['warm', 'Easy warm-up'], ['practice', 'Question practice'], ['guide', 'Study guide']]
    .map(([v, l]) => `<a class="nav-btn ${view === v ? 'active' : ''}" href="#/q/${q.id}/${v}" style="text-decoration:none">${l}</a>`).join('');
  let who = '';
  if (mode === 'student') who = `<span class="savepill" id="savepill"></span><span class="who"><i>${safe((studentAuth.record.name || '?')[0].toUpperCase())}</i>${safe(studentAuth.record.name || 'Student')}</span>${parentAuth ? '<button class="nav-btn" data-do="toparent">Parent view</button>' : ''}<button class="nav-btn" data-do="sout">Sign out</button>`;
  else if (mode === 'parent') who = `<span class="who parent"><i>P</i>${safe((parentAuth.record.name || parentAuth.record.email || 'Parent').split(/[\s@]/)[0])} · parent</span>${studentAuth ? '<button class="nav-btn" data-do="tostudent">Student view</button>' : ''}<button class="nav-btn" data-do="pout">Sign out</button>`;
  topbar.innerHTML = `<a class="brand" href="#/" aria-label="Math Prep home"><span class="brand-mark" aria-hidden="true">x²</span><span>${q ? safe(q.title) : 'Math Prep'}</span></a>
    <nav class="header-actions" aria-label="Main sections">${q ? `<a class="nav-btn" href="#/" style="text-decoration:none">← ${mode === 'parent' ? 'Parent view' : 'All preps'}</a>` : ''}${nav}${who}</nav>`;
  $('foot').innerHTML = q ? safe(q.source || '') : 'Math Prep · a private family study page on wajdizaghouani.com';
  setSave(saveState);
}
topbar.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]'); if (!b) return;
  const d = b.dataset.do;
  if (d === 'sout') { if (queue.length && !confirm('Some answers are not saved yet. Sign out anyway?')) return; studentOut(''); }
  else if (d === 'pout') parentOut();
  else if (d === 'toparent') { ls.set(MK, 'parent'); loaded = false; location.hash = '#/'; start(); }
  else if (d === 'tostudent') { ls.set(MK, 'student'); loaded = false; location.hash = '#/'; start(); }
});

/* ---------------------------------------------------------------- sign-in screen */
function renderGate(onlyPin) {
  currentQuiz = null; paintTop();
  const pinCard = `<div class="content-card"><p class="eyebrow">Student</p><h2>Enter your PIN</h2><p>Type the 6 numbers your parent gave you. You stay signed in on this device.</p>
    <form id="pinform" novalidate><label class="field">PIN<input class="pin" name="pin" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="6" aria-describedby="pinerr"></label>
    <button class="btn btn-primary" type="submit" style="width:100%">Start my prep →</button><p class="err" id="pinerr" role="alert">${safe(gateMsg)}</p></form></div>`;
  const parentCard = `<div class="content-card"><p class="eyebrow" style="color:var(--purple)">Parent</p><h2>See your child's progress</h2><p>Sign in with your Atlas account, the same one you use on the other sites.</p>
    <form id="parentform" novalidate><label class="field">Email<input name="email" type="email" autocomplete="email"></label><label class="field">Password<input name="password" type="password" autocomplete="current-password"></label>
    <button class="btn" type="submit" style="width:100%">Sign in as parent</button><p class="err" id="parenterr" role="alert"></p></form>
    <p class="muted" style="font-size:14px;margin:8px 0 0">No account or forgot the password? Use <a href="/sites/mind-atlas/">Sign in on Mind Atlas</a> to create one or reset it, then come back.</p></div>`;
  app.innerHTML = `<div class="hero" style="grid-template-columns:1fr"><div><p class="eyebrow">Math Prep</p><h1>Get ready,<br><em>one small step at a time.</em></h1>
    <p class="lead" style="margin:0">Short lessons, easy warm-up questions and fully worked answers for each maths test.</p></div></div>
    <div class="gate" ${onlyPin ? 'style="grid-template-columns:minmax(0,520px)"' : ''}>${pinCard}${onlyPin ? '' : parentCard}</div>
    ${onlyPin ? '<p style="margin-top:16px"><a href="#/">← Back to the parent view</a></p>' : ''}`;
  gateMsg = '';
  const pf = $('pinform');
  pf.addEventListener('submit', async (e) => {
    e.preventDefault(); const pin = pf.elements.pin.value.replace(/\D/g, ''), err = $('pinerr'), btn = pf.querySelector('button');
    if (pin.length !== 6) { err.textContent = 'The PIN has 6 numbers.'; return; }
    btn.disabled = true; err.textContent = '';
    try {
      const r = await api('/api/mp/pin', { body: { pin } });
      studentAuth = { token: r.token, record: { id: r.record.id, name: r.record.name }, student: r.student }; ls.set(SK, studentAuth); ls.set(MK, 'student');
      loaded = false; location.hash = '#/'; start();
    } catch (ex) { err.textContent = ex.message; pf.elements.pin.value = ''; btn.disabled = false; }
  });
  const pa = $('parentform');
  if (pa) pa.addEventListener('submit', async (e) => {
    e.preventDefault(); const err = $('parenterr'), btn = pa.querySelector('button');
    const email = pa.elements.email.value.trim(), password = pa.elements.password.value;
    if (!email || !password) { err.textContent = 'Type your email and password.'; return; }
    btn.disabled = true; err.textContent = '';
    try {
      const r = await api('/api/collections/users/auth-with-password', { body: { identity: email, password } });
      parentAuth = { token: r.token, record: { id: r.record.id, email: r.record.email, name: r.record.name || '', verified: !!r.record.verified } };
      ls.set(PK, parentAuth); ls.set(MK, 'parent'); loaded = false; start();
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
  });
}

/* ---------------------------------------------------------------- student: list of preps */
function renderPreps() {
  currentQuiz = null; paintTop();
  const name = mode === 'student' ? studentAuth.record.name.split(' ')[0] : '';
  let h = `<div class="section-head"><div><p class="eyebrow">${preview ? 'Preview' : 'Your preps'}</p><h2 class="h2">${preview ? 'Try a prep as a student' : `Hi ${safe(name)}. What are we preparing today?`}</h2>
    <p class="desc">${preview ? 'Nothing you tap here is saved.' : 'Pick a prep. Your answers are saved as you go, so you can stop and come back.'}</p></div></div>`;
  if (offline) h += '<div class="banner warn">No connection right now. You can keep working; your answers are kept on this device and sent when the internet is back.</div>';
  h += '<div class="prep-grid">';
  for (const q of QUIZZES) {
    const s = summarize(q, rows[q.id]);
    h += `<article class="prep"><div><span class="badge p">${safe(q.grade)}</span> <span class="badge n">${safe(q.unit)}</span> ${preview ? '' : statusBadge(s)}</div><h3>${safe(q.title)}</h3><p>${safe(q.blurb)}</p>${preview ? '' : bars(s)}
      <a class="btn btn-primary" href="#/q/${q.id}/${s.status === 'none' ? 'home' : s.warmOk < s.warmTotal ? 'warm' : 'practice'}" style="text-decoration:none;margin-top:auto">${s.status === 'none' || preview ? 'Start' : s.status === 'going' ? 'Continue' : 'Open again'} →</a></article>`;
  }
  app.innerHTML = h + '</div>';
}

/* ---------------------------------------------------------------- the prep itself */
function uiOf(q) { return ui[q.id] || (ui[q.id] = { warm: 0, prac: 0, hints: 0, pick: null, wpick: {}, opened: {} }); }
function firstOpen(q, sec) { const list = sec === 'w' ? q.warm : q.practice; const i = list.findIndex((x, n) => !itemOf(q.id, sec, n).done); return i < 0 ? 0 : i; }
function lessonBefore(x) {
  let h = `<section class="lesson-before" aria-label="Read the full explanation before answering"><div class="lesson-eyebrow"><span class="lesson-bullet">1</span> First: learn the skill</div><h4>Understand this before you answer</h4><p class="lesson-intro">${safe(x.intro)}</p><div class="lesson-grid"><div class="lesson-panel"><h5>Exactly what to do, step by step</h5><ol>`;
  x.method.forEach((s) => { h += `<li>${safe(s)}</li>`; });
  h += '</ol></div><div class="lesson-panel"><h5>A different example, already solved for you</h5><div class="lesson-demo">';
  x.demo.forEach((l) => { h += `<p>${safe(l)}</p>`; });
  return h + `</div></div></div><div class="lesson-trap"><strong>One common mistake to avoid</strong>${safe(x.pitfall || x.trap || '')}</div></section>`;
}
function drawGraph(q, type, reveal) {
  const z = q.graphs[type], width = 620, height = 320, xL = 47, xR = 600, yT = 25, yB = 286;
  const xp = (x) => xL + (x - z.xmin) / (z.xmax - z.xmin) * (xR - xL), yp = (y) => yB - (y - z.ymin) / (z.ymax - z.ymin) * (yB - yT);
  let out = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${safe(z.aria)}"><rect x="${xL}" y="${yT}" width="${xR - xL}" height="${yB - yT}" fill="#fcfdff" stroke="#e4eaf5" rx="4"/>`;
  for (let x = Math.ceil(z.xmin); x <= Math.floor(z.xmax); x++) { out += `<line x1="${xp(x)}" y1="${yT}" x2="${xp(x)}" y2="${yB}" stroke="#e9edf5" stroke-width="1"/>`; if (z.ticks) out += `<text x="${xp(x)}" y="${yp(0) + 17}" fill="#77849b" font-size="12" text-anchor="middle">${x}</text>`; }
  for (let y = Math.ceil(z.ymin / z.ystep) * z.ystep; y <= z.ymax; y += z.ystep) { out += `<line x1="${xL}" y1="${yp(y)}" x2="${xR}" y2="${yp(y)}" stroke="#e9edf5" stroke-width="1"/>`; if (z.ticks && y !== 0) out += `<text x="${xp(0) - 8}" y="${yp(y) - 3}" text-anchor="end" fill="#77849b" font-size="11">${y}</text>`; }
  out += `<line x1="${xL}" y1="${yp(0)}" x2="${xR + 1}" y2="${yp(0)}" stroke="#52617c" stroke-width="2"/><line x1="${xp(0)}" y1="${yB}" x2="${xp(0)}" y2="${yT}" stroke="#52617c" stroke-width="2"/><text x="${xR - 8}" y="${yp(0) - 7}" font-size="14" fill="#52617c">x</text><text x="${xp(0) + 7}" y="${yT + 12}" font-size="14" fill="#52617c">y</text>`;
  if (z.vline != null) out += `<line x1="${xp(z.vline)}" y1="${yT}" x2="${xp(z.vline)}" y2="${yB}" stroke="#7c72c5" stroke-width="2" stroke-dasharray="6 6"/><text x="${xp(z.vline) + 8}" y="${yB - 9}" font-size="14" font-weight="750" fill="#6755b0">x = ${z.vline}</text>`;
  const pts = []; for (let i = 0; i <= 500; i++) { const x = z.xmin + (z.xmax - z.xmin) * i / 500; pts.push(`${i ? 'L' : 'M'}${xp(x).toFixed(2)} ${yp(z.f(x)).toFixed(2)}`); }
  out += `<defs><clipPath id="clip-${type}"><rect x="${xL}" y="${yT}" width="${xR - xL}" height="${yB - yT}"/></clipPath></defs><path d="${pts.join(' ')}" fill="none" stroke="#4469c5" stroke-width="3.4" stroke-linecap="round" clip-path="url(#clip-${type})"/>`;
  const dot = (m, color) => `<circle cx="${xp(m[0])}" cy="${yp(m[1])}" r="5.2" fill="${color}" stroke="white" stroke-width="1.8"/><text x="${xp(m[0]) + m[3]}" y="${yp(m[1]) + m[4]}" fill="${color}" font-weight="750" font-size="14">${safe(m[2])}</text>`;
  (z.marks || []).forEach((m) => { out += dot(m, '#224db8'); });
  if (reveal) (z.reveal || []).forEach((m) => { out += dot(m, '#08785b'); });
  return out + '</svg>';
}

function renderQuiz(q, view) {
  const u = uiOf(q), s = summarize(q, rows[q.id]);
  currentQuiz = q.id; paintTop(q, view);
  if (!u.opened[view]) { u.opened[view] = true; if (!((rowOf(q.id).data.seen || {})[view])) record(q.id, { type: 'open', view }); }
  const banner = preview ? '<div class="banner preview noprint"><strong>Parent preview.</strong> You see what the student sees. Nothing here is saved or counted.</div>' : '';
  if (view === 'home') {
    app.innerHTML = banner + `<section class="screen"><div class="hero"><div><p class="eyebrow">${safe(q.grade)} maths · ${safe(q.unit)}</p><h1>${safe(q.short)},<br><em>made simple.</em></h1>
      <p class="lead">Starting from zero? That is fine. Learn one tiny idea, try one easy question, and see exactly how to work out the answer.</p>
      <div class="cta-row"><a class="btn btn-primary" href="#/q/${q.id}/warm" style="text-decoration:none">Start with easy wins <span aria-hidden="true">→</span></a><a class="btn" href="#/q/${q.id}/practice" style="text-decoration:none">Go to Question 1</a></div></div>
      <div class="hero-card"><span class="smalltag">${safe(q.hero.tag)}</span><span class="mathbig">${safe(q.hero.math)}</span><p class="explain">${q.hero.text}</p></div></div>
      <div class="feature-row"><div class="feature"><b>${q.warm.length}</b><span>very easy warm-up questions</span></div><div class="feature"><b>${q.practice.length}</b><span>small checks across all ${Object.keys(q.groups).length} questions</span></div><div class="feature"><b>${Object.keys(q.groups).length}</b><span>complete worked exam examples</span></div></div>
      <div class="info-row"><strong>How to use this:</strong> Start with <strong>Easy warm-up</strong>. Read each lesson before choosing an answer. Then do <strong>Question practice</strong> in order. For any question, press <strong>Show the next step</strong> as many times as you need. There is no timer and no penalty for a wrong choice. ${safe(q.source || '')}</div></section>`;
    return;
  }
  if (view === 'warm') return renderWarm(q, u, s, banner);
  if (view === 'guide') return renderGuide(q, banner);
  return renderPractice(q, u, s, banner);
}

function renderWarm(q, u, s, banner) {
  if (u.warmInit !== true) { u.warm = firstOpen(q, 'w'); u.warmInit = true; }
  const i = u.warm, x = q.warm[i], it = itemOf(q.id, 'w', i), solved = !!it.ok;
  const chosen = u.wpick[i] !== undefined ? u.wpick[i] : solved ? x.correct : undefined;
  const ord = order(seedBase() + q.id + 'w' + i, x.choices.length);
  let h = banner + `<section class="screen"><div class="section-head"><div><p class="eyebrow">Stage 1 · Start here</p><h2 class="h2">${q.warm.length} easy wins</h2><p class="desc">Every easy question starts with a full explanation and a worked example. Read first, then try.</p></div><span class="count">${s.warmOk} of ${q.warm.length} learned</span></div>
    <div class="content-card warm-width"><div class="step-track" aria-label="Warm-up progress"><div style="width:${s.warmOk / q.warm.length * 100}%"></div></div><div class="warm-body"><div class="warm-number">Easy win ${i + 1} of ${q.warm.length} ${solved ? ' · learned ✓' : ''}</div><h3 class="question-title">${safe(x.title)}</h3>${lessonBefore(x)}
    <p class="your-turn">2 · Your turn to try</p><p class="warm-prompt">${safe(x.question)}</p>`;
  ord.forEach((c, pos) => { const cls = chosen === c ? (c === x.correct ? 'good' : 'bad') : ''; h += `<button class="warm-choice ${cls}" data-wc="${c}" ${solved ? 'disabled' : ''}><span class="circle">${String.fromCharCode(65 + pos)}</span>${safe(x.choices[c])}</button>`; });
  if (chosen !== undefined) {
    const ok = chosen === x.correct;
    h += `<div role="status" class="warm-result show" style="${ok ? '' : 'background:#fff9e9;border-color:#f0d5a2'}"><strong>${ok ? 'Yes. You understood it.' : 'Good try. Here is how to correct it.'}</strong><div class="feedback-details"><div class="feedback-item"><strong>${ok ? 'Why your answer is correct' : 'Why that answer is not correct'}</strong><p>${safe(x.why[chosen])}</p></div>`;
    if (!ok) h += `<div class="feedback-item"><strong>What to change</strong><p>${safe(x.fixes[chosen])}</p></div>`;
    h += `<div class="feedback-item"><strong>How to check it yourself</strong><p>${safe(x.check)}</p></div><div class="feedback-item"><strong>A tiny example to remember</strong><p>${safe(x.example)}</p></div></div><p class="feedback-note">${ok ? 'When ready, go to the next small question.' : 'Read the explanation and try a different choice. Mistakes are part of learning.'}</p></div>`;
  }
  h += `</div><div class="warm-footer"><button class="btn" id="wprev" ${i === 0 ? 'disabled' : ''}>← Previous</button><button class="btn btn-primary" id="wnext">${i === q.warm.length - 1 ? 'Continue to the paper →' : 'Next easy question →'}</button></div></div></section>`;
  app.innerHTML = h;
  app.querySelectorAll('[data-wc]').forEach((b) => b.addEventListener('click', () => {
    if (itemOf(q.id, 'w', i).ok) return;
    const c = Number(b.dataset.wc); u.wpick[i] = c;
    record(q.id, { type: 'pick', sec: 'w', item: i, choice: c, ok: c === x.correct }); route();
  }));
  $('wprev').addEventListener('click', () => { u.warm = clamp(i - 1, 0, q.warm.length - 1); route(); window.scrollTo(0, 0); });
  $('wnext').addEventListener('click', () => { if (i >= q.warm.length - 1) { location.hash = `#/q/${q.id}/practice`; } else { u.warm = i + 1; route(); window.scrollTo(0, 0); } });
}

function goPractice(q, u, i) { u.prac = clamp(i, 0, q.practice.length - 1); const it = itemOf(q.id, 'p', u.prac); u.pick = it.ok ? q.practice[u.prac].correct : null; u.hints = it.ok ? q.practice[u.prac].steps.length : 0; }
function renderPractice(q, u, s, banner) {
  if (u.pracInit !== true) { goPractice(q, u, firstOpen(q, 'p')); u.pracInit = true; }
  const i = u.prac, x = q.practice[i], it = itemOf(q.id, 'p', i), solved = !!it.ok, isDone = !!it.done, n = q.practice.length;
  const ord = order(seedBase() + q.id + 'p' + i, x.choices.length);
  let h = `<div class="progress-copy">Small check ${i + 1} of ${n} · ${s.done} learned so far</div><div class="step-track"><div style="width:${s.done / n * 100}%"></div></div><div class="kicker"><span class="pill">${safe(keyFor(x))}</span><span class="pill purple">Teacher level ${safe(x.level)}</span><span class="muted">Paper page ${x.page}</span>${isDone ? '<span style="color:#0c785c">✓ Learned</span>' : ''}</div><h3 class="question-title">${safe(x.title)}</h3>`;
  h += lessonBefore(x);
  h += `<div class="lesson-target"><strong>Now apply it to this exam question:</strong> ${safe(x.meaning)}<br><strong>First move:</strong> ${safe(x.first)}</div>
    <p class="your-turn">2 · Your question from the paper</p><div class="prompt"><p class="prompt-label">Read this carefully</p><p class="equation">${safe(x.prompt)}</p></div>`;
  if (x.graph) h += `<div class="graph-wrap">${drawGraph(q, x.graph, u.hints >= x.steps.length)}<p class="graph-caption">Recreated graph from the supplied paper. Additional green points appear after revealing the worked solution.</p></div>`;
  h += `<h4 class="ask">${safe(x.ask)}</h4><div class="choices">`;
  ord.forEach((c, pos) => { const sel = u.pick === c, st = sel ? (c === x.correct ? 'correct' : 'incorrect') : ''; h += `<button ${solved ? 'disabled' : ''} class="choice ${sel ? 'selected' : ''} ${st}" data-choice="${c}" aria-pressed="${sel}"><span class="letter">${String.fromCharCode(65 + pos)}</span><span>${safe(x.choices[c][0])}</span></button>`; });
  h += '</div>';
  if (u.pick !== null) {
    const good = u.pick === x.correct;
    h += `<div role="status" class="feedback ${good ? 'good' : 'retry'}"><strong>${good ? 'Correct. See exactly why it works.' : 'That answer has a mistake. Here is the correction.'}</strong><div class="feedback-details"><div class="feedback-item"><strong>${good ? 'Why this answer is correct' : 'The specific error in this choice'}</strong><p>${safe(x.choices[u.pick][1])}</p></div>`;
    if (!good) h += `<div class="feedback-item"><strong>How to repair that mistake, step by step</strong><p>${safe(x.fixes[u.pick])}</p></div>`;
    h += `<div class="feedback-item"><strong>Independent check using the real numbers</strong><p>${safe(x.verify)}</p></div>`;
    if (good) h += `<div class="feedback-item"><strong>What to avoid next time</strong><p>${safe(x.trap)}</p></div>`;
    h += `</div><p class="feedback-note">${good ? 'The complete worked solution is shown below. Read each step before moving on.' : 'You can now try another choice, or open the full worked solution underneath.'}</p></div>`;
  }
  h += `<div class="actions-line"><button class="btn btn-soft" id="show-step" ${u.hints >= x.steps.length ? 'disabled' : ''}>${u.hints === 0 ? 'Help me: show one step' : 'Show the next step'} ${u.hints > 0 ? `(${u.hints}/${x.steps.length})` : ''}</button><button class="btn" id="show-all" ${u.hints >= x.steps.length ? 'disabled' : ''}>Show the full worked answer</button></div>`;
  if (u.hints > 0) {
    const full = u.hints >= x.steps.length;
    h += `<section class="worked" aria-label="Step-by-step worked solution"><h3>${full ? 'Complete working, one step at a time' : 'Follow these small steps'}</h3><ol class="work-steps">`;
    x.steps.slice(0, u.hints).forEach((st) => { h += `<li>${safe(st)}</li>`; });
    h += '</ol>';
    if (full) { h += `<div class="solution">Answer: ${safe(x.final)}</div><p class="exam-tip"><strong>How to check it:</strong> ${safe(x.verify)}</p><p class="exam-tip"><strong>What to remember:</strong> ${safe(x.memory)}</p>`; if (!isDone) h += '<button class="btn btn-green" style="margin-top:14px" id="mark-learned">I followed the steps. Mark as learned ✓</button>'; }
    h += '</section>';
  }
  h += `<div class="foot-nav"><button class="btn" id="back-practice" ${i === 0 ? 'disabled' : ''}>← Previous part</button><button class="btn btn-primary" id="next-practice">${i === n - 1 ? 'Go to study guide →' : 'Next small question →'}</button></div>`;
  if (s.done === n) h += `<div class="completion"><h3>All ${n} checks completed.</h3><p>Now open the study guide. Practise writing the worked answers on paper without peeking, especially the questions that took you longer.</p></div>`;
  let map = '';
  for (const g of Object.keys(q.groups)) { const all = q.practice.map((p, j) => (String(p.group) === g ? j : -1)).filter((v) => v >= 0); const comp = all.every((j) => itemOf(q.id, 'p', j).done); map += `<button class="map-btn ${String(x.group) === g ? 'current' : ''} ${comp ? 'done' : ''}" data-map="${g}" title="Question ${g}: ${safe(q.groups[g])}">Q${g}</button>`; }
  app.innerHTML = banner + `<section class="screen"><div class="section-head"><div><p class="eyebrow">Stage 2 · Practice, with help</p><h2 class="h2">The ${Object.keys(q.groups).length} questions, made smaller</h2><p class="desc">Each question starts with a beginner lesson, a clear method and a solved example. Then you try it and learn from your answer.</p></div><span class="count">${s.done} of ${n} learned</span></div>
    <div class="practice-layout"><article class="content-card">${h}</article><aside class="sidebar" aria-label="Jump to a paper question"><h3>Jump to a question</h3><p>${Object.keys(q.groups).length} questions on the paper. Tick marks mean you have completed every part of that question.</p><div class="q-map">${map}</div><hr><div class="side-notes"><h3>Keep this in mind</h3><p>First move, then calculate, then check. If stuck, uncover one step. You do not need to get everything right first time.</p><p><strong>${safe(q.paperNote || '')}</strong></p></div><a class="btn btn-soft" href="#/q/${q.id}/guide" style="text-decoration:none">See the full study guide</a></aside></div></section>`;
  const go = (j) => { goPractice(q, u, j); route(); window.scrollTo(0, 0); };
  app.querySelectorAll('[data-choice]').forEach((b) => b.addEventListener('click', () => {
    if (itemOf(q.id, 'p', i).ok) return;
    const c = Number(b.dataset.choice), ok = c === x.correct; u.pick = c;
    record(q.id, { type: 'pick', sec: 'p', item: i, choice: c, ok });
    if (ok) u.hints = x.steps.length;
    route();
  }));
  $('show-step').addEventListener('click', () => {
    u.hints = Math.min(x.steps.length, u.hints + 1);
    if (!solved) { record(q.id, { type: 'hint', sec: 'p', item: i, n: u.hints }); if (u.hints >= x.steps.length) record(q.id, { type: 'reveal', sec: 'p', item: i }); }
    route();
  });
  $('show-all').addEventListener('click', () => { u.hints = x.steps.length; if (!solved) record(q.id, { type: 'reveal', sec: 'p', item: i }); route(); });
  const mark = $('mark-learned'); if (mark) mark.addEventListener('click', () => { record(q.id, { type: 'mark', sec: 'p', item: i }); route(); });
  $('back-practice').addEventListener('click', () => go(i - 1));
  $('next-practice').addEventListener('click', () => { if (i === n - 1) location.hash = `#/q/${q.id}/guide`; else go(i + 1); });
  app.querySelectorAll('[data-map]').forEach((el) => el.addEventListener('click', () => go(q.practice.findIndex((p) => String(p.group) === el.dataset.map))));
}

function renderGuide(q, banner) {
  let h = banner + `<section class="screen"><div class="section-head"><div class="review-intro"><p class="eyebrow">Stage 3 · Your exam toolkit</p><h2 class="h2">Keep these rules nearby</h2><p class="desc">Here are the few formulas you need, followed by worked solutions to every original question. You can print this section.</p></div><div class="review-toolbar"><button class="btn" id="print-guide">Print the study guide</button></div></div><div class="formula-grid">`;
  for (const f of q.formulas || []) h += `<div class="formula"><div class="name">${safe(f.name)}</div><div class="eq"${f.small ? ' style="font-size:19px"' : ''}>${f.eq}</div><p class="use">${safe(f.use)}</p></div>`;
  h += `</div><h2 class="h2" style="font-size:28px;margin:20px 0 9px">All ${Object.keys(q.groups).length} worked questions</h2><p class="desc">Open a question to see the explanation, another solved example, the real working, the checks and the mistakes to avoid.</p><div id="review-list">`;
  for (const g of Object.keys(q.groups)) {
    const parts = q.practice.filter((p) => String(p.group) === g);
    h += `<details class="review-box"><summary>Q${g} · ${safe(q.groups[g])} <span style="font-weight:500;font-size:12px;color:#77849b;white-space:nowrap">Level ${safe(parts[0].level)}</span></summary><div class="review-body">`;
    for (const p of parts) {
      h += `<div class="answer-piece"><h4>${safe(keyFor(p))}: ${safe(p.title)}</h4><div class="review-training"><strong>First understand the idea</strong><p>${safe(p.intro)}</p><strong>Easy example to learn from</strong><ol>`;
      p.demo.forEach((st) => { h += `<li>${safe(st)}</li>`; });
      h += `</ol><p><strong>Common error:</strong> ${safe(p.trap)}</p></div><div class="muted">${safe(p.prompt)}</div><p><strong>First move:</strong> ${safe(p.first)}</p><ol>`;
      p.steps.forEach((st) => { h += `<li>${safe(st)}</li>`; });
      h += `</ol><div class="final">Final answer: ${safe(p.final)}</div><p><strong>Independent check:</strong> ${safe(p.verify)}</p><p class="hint-note"><strong>Memory tip:</strong> ${safe(p.memory)}</p></div>`;
    }
    h += '</div></details>';
  }
  app.innerHTML = h + '</div></section>';
  $('print-guide').addEventListener('click', () => { app.querySelectorAll('#review-list details').forEach((d) => { d.open = true; }); window.print(); });
}

/* ---------------------------------------------------------------- parent view */
function resultOf(q, sec, i, it) {
  const x = sec === 'w' ? q.warm[i] : q.practice[i];
  const text = (c) => (sec === 'w' ? x.choices[c] : (x.choices[c] || [])[0]) || '?';
  const wrong = (it.picks || []).filter((p) => !p[1]);
  let badge, rank;
  if (it.ok && it.peek) { badge = '<span class="badge a">Opened the worked answer first, then answered</span>'; rank = 2; }
  else if (it.ok && it.first) { badge = '<span class="badge g">Right first time</span>'; rank = 0; }
  else if (it.ok) { badge = `<span class="badge a">Right after ${wrong.length} wrong ${wrong.length === 1 ? 'try' : 'tries'}</span>`; rank = 1; }
  else if (it.marked) { badge = '<span class="badge r">Marked “learned” without answering</span>'; rank = 3; }
  else if ((it.picks || []).length) { badge = `<span class="badge r">Tried ${wrong.length}×, not solved yet</span>`; rank = 3; }
  else if (it.hints || it.shown) { badge = '<span class="badge n">Looked at the steps, no answer yet</span>'; rank = 3; }
  else { badge = '<span class="badge n">Not done</span>'; rank = 4; }
  const d = [];
  if (wrong.length) d.push('Wrong choice' + (wrong.length > 1 ? 's' : '') + ' picked: ' + wrong.map((p) => '“' + safe(text(p[0])) + '”').join(', '));
  if (it.hints && !it.shown) d.push(`Opened ${it.hints} of ${x.steps.length} help steps before answering`);
  if (it.shown && !it.peek && !it.ok) d.push('Opened the full worked answer');
  return { badge, rank, detail: d.join('. '), when: it.ok || it.done || (it.picks && it.picks.length ? it.picks[it.picks.length - 1][2] : '') };
}
function quizReport(st, q) {
  const row = (st.progress || []).find((p) => p.quiz === q.id), s = summarize(q, row), items = (row && row.data && row.data.items) || {};
  let h = `<div class="quiz-report"><div class="qr-head"><h4>${safe(q.title)} <span class="muted" style="font-weight:500;font-size:14px">· ${safe(q.grade)}, ${safe(q.unit)}</span></h4>${statusBadge(s)}</div>`;
  if (s.status === 'none') return h + `<p class="verdict muted">${safe(st.name)} has not opened this prep yet.</p></div>`;
  const left = s.total - s.ok, verdict = s.status === 'done' ? `Done: all ${s.warmTotal} warm-up questions and all ${s.total} paper questions were answered correctly.`
    : `Not finished: ${s.warmOk} of ${s.warmTotal} warm-up and ${s.ok} of ${s.total} paper questions answered correctly` + (s.markedOnly ? `; ${s.markedOnly} marked “learned” without an answer` : '') + (left - s.markedOnly > 0 ? `; ${left - s.markedOnly} still to do` : '') + '.';
  h += `<p class="verdict"><strong>${verdict}</strong></p>${bars(s)}
    <div class="stat-row"><div class="stat"><b>${s.first}/${s.total}</b><span>right first time, without the answer</span></div><div class="stat"><b>${s.wrong}</b><span>wrong tries</span></div><div class="stat"><b>${s.peek}</b><span>answered after opening the worked answer</span></div><div class="stat"><b>${s.hints}</b><span>help steps opened</span></div><div class="stat"><b>${fmtTime(s.secs)}</b><span>active time</span></div><div class="stat"><b style="font-size:17px;line-height:1.6">${safe(fmtDate(s.last, true) || 'never')}</b><span>last worked, ${ago(s.last)}</span></div></div>`;
  const weak = [], lines = { w: '', p: '' };
  q.warm.forEach((x, i) => { const r = resultOf(q, 'w', i, items['w' + i] || {}); lines.w += `<tr><td class="k">W${i + 1}</td><td>${safe(x.title)}${r.detail ? `<div class="d">${r.detail}</div>` : ''}</td><td>${r.badge}</td><td class="d" style="white-space:nowrap">${safe(fmtDate(r.when))}</td></tr>`; });
  q.practice.forEach((x, i) => { const r = resultOf(q, 'p', i, items['p' + i] || {}); if (r.rank >= 1 && r.rank <= 3) weak.push(`<li><strong>${safe(keyFor(x))} ${safe(x.title)}</strong>: ${r.badge}</li>`); lines.p += `<tr><td class="k">${safe(keyFor(x))}</td><td>${safe(x.title)} <span class="muted" style="font-size:12px">· level ${safe(x.level)}</span>${r.detail ? `<div class="d">${r.detail}</div>` : ''}</td><td>${r.badge}</td><td class="d" style="white-space:nowrap">${safe(fmtDate(r.when))}</td></tr>`; });
  if (weak.length) h += `<p style="margin:14px 0 0"><strong>Worth going over together (${weak.length}):</strong></p><ul class="review-list">${weak.join('')}</ul>`;
  h += `<details class="more"><summary>Every question, one by one</summary><div class="rep-wrap"><table class="rep"><thead><tr><th></th><th>Question</th><th>Result</th><th>When</th></tr></thead><tbody><tr class="sec"><td colspan="4">Easy warm-up</td></tr>${lines.w}<tr class="sec"><td colspan="4">Paper questions</td></tr>${lines.p}</tbody></table></div>
    <p class="muted" style="font-size:13px">The answer choices are shuffled for each student. Questions are multiple choice, so a right answer can still be a guess: ask for the working on paper for the ones listed above. Active time counts only while the prep is on screen and in use.</p>
    <div class="tools noprint"><button class="btn btn-danger" data-reset="${q.id}" data-st="${st.id}">Clear this prep so it can be done again</button></div></details></div>`;
  return h;
}
function renderParent() {
  currentQuiz = null; paintTop();
  if (!family) { app.innerHTML = '<div class="banner warn">Could not reach the server. Check the internet and <a href="#/" onclick="location.reload()">try again</a>.</div>'; return; }
  let h = `<div class="section-head"><div><p class="eyebrow" style="color:var(--purple)">Parent view</p><h2 class="h2">Who has done their prep?</h2><p class="desc">Each student signs in with their own PIN. You see what they opened, answered and needed help with.</p></div>
    <div class="tools noprint"><button class="btn" id="refresh">Refresh</button><a class="btn" href="#/try" style="text-decoration:none">Try the preps yourself</a>${studentAuth ? '' : '<a class="btn" href="#/pin" style="text-decoration:none">Student sign-in on this device</a>'}</div></div>`;
  if (!family.me.verified) h += '<div class="banner warn">Please confirm your email first: open the link sent to you when you created your account. Then press Refresh.</div>';
  if (!family.students.length) h += `<div class="content-card empty"><h3 style="margin:0 0 6px;color:var(--ink)">No student yet</h3><p style="margin:0">Add your child below. You get a 6-digit PIN to give them.</p></div>`;
  for (const st of family.students) {
    h += `<article class="student-card" id="st-${st.id}"><div class="student-head"><div><h3>${safe(st.name)}</h3><p class="muted" style="margin:2px 0 0">${safe(st.grade || '')}${st.grade ? ' · ' : ''}added ${safe(fmtDate(st.added, true))}${st.parents.length > 1 ? ' · also followed by ' + st.parents.filter((p) => p.id !== family.me.id).map((p) => safe(p.name)).join(', ') : ''}</p></div>
      <div class="tools noprint"><button class="btn" data-act="pin" data-st="${st.id}">New PIN</button><button class="btn" data-act="rename" data-st="${st.id}">Rename</button><button class="btn" data-act="share" data-st="${st.id}">Share with another parent</button><button class="btn btn-danger" data-act="remove" data-st="${st.id}">Remove</button></div></div>`;
    for (const q of QUIZZES) h += quizReport(st, q);
    h += '</article>';
  }
  h += `<div class="content-card noprint"><h3 style="margin:0 0 4px;font-size:21px">Add a student</h3><p class="muted" style="margin:0 0 14px">No email needed for the student.</p><form id="addform" class="addrow" novalidate><label class="field">Name<input name="name" maxlength="80" autocomplete="off"></label><label class="field">Grade (optional)<input name="grade" maxlength="40" placeholder="Grade 10" autocomplete="off"></label><button class="btn btn-primary" type="submit">Add and get a PIN</button></form><p class="err" id="adderr" role="alert"></p></div>`;
  app.innerHTML = h;
  $('refresh').addEventListener('click', () => { loaded = false; start(); });
  const T = parentAuth.token, find = (id) => family.students.find((x) => x.id === id);
  const put = (st) => { const k = family.students.findIndex((x) => x.id === st.id); if (k >= 0) family.students[k] = st; else family.students.push(st); };
  const af = $('addform');
  af.addEventListener('submit', async (e) => {
    e.preventDefault(); const err = $('adderr'), btn = af.querySelector('button'); btn.disabled = true; err.textContent = '';
    try { const r = await api('/api/mp/students', { token: T, body: { name: af.elements.name.value, grade: af.elements.grade.value } }); put(r.student); renderParent(); pinSheet(r.student, r.pin); }
    catch (ex) { err.textContent = ex.message; btn.disabled = false; }
  });
  app.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', async () => {
    const st = find(b.dataset.st), act = b.dataset.act; let body = {};
    if (act === 'pin' && !confirm(`Make a new PIN for ${st.name}? The old PIN stops working. A device where ${st.name} is already signed in stays signed in.`)) return;
    if (act === 'remove' && !confirm(`Remove ${st.name} and delete all of their progress? This cannot be undone.`)) return;
    if (act === 'rename') { const name = prompt('Student name', st.name); if (!name) return; const grade = prompt('Grade (optional)', st.grade || ''); body = { name, grade: grade || '' }; }
    if (act === 'share') { const email = prompt(`Email of the other parent's Atlas account. They will see ${st.name}'s progress when they sign in here.`); if (!email) return; body = { email }; }
    b.disabled = true;
    try {
      const r = await api(`/api/mp/students/${st.id}/${act}`, { token: T, body });
      if (act === 'remove') family.students = family.students.filter((x) => x.id !== st.id); else put(r.student);
      renderParent(); if (act === 'pin') pinSheet(r.student, r.pin);
    } catch (ex) { alert(ex.message); b.disabled = false; }
  }));
  app.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
    const st = find(b.dataset.st), q = quizById(b.dataset.reset);
    if (!confirm(`Clear everything ${st.name} did in “${q.title}”? Use this to let them do it again from the start.`)) return;
    try { const r = await api(`/api/mp/students/${st.id}/reset`, { token: T, body: { quiz: q.id } }); put(r.student); renderParent(); } catch (ex) { alert(ex.message); }
  }));
}
function pinSheet(st, pin) {
  const link = location.origin + location.pathname;
  const d = document.createElement('dialog'); d.className = 'sheet';
  d.innerHTML = `<div class="in"><h3>${safe(st.name)}'s PIN</h3><p class="muted" style="margin:0">Give these 6 numbers to ${safe(st.name)}:</p><div class="pinshow">${safe(pin)}</div>
    <p>On their device they open <strong>${safe(link.replace(/^https?:\/\//, ''))}</strong>, type the PIN and press Start. They stay signed in on that device.</p>
    <p class="muted" style="font-size:14px">The PIN is shown once and only a coded copy is kept. If it is lost, press “New PIN”.</p><button class="btn btn-primary" style="width:100%">Done</button></div>`;
  document.body.appendChild(d); d.querySelector('button').addEventListener('click', () => d.close()); d.addEventListener('close', () => d.remove()); d.showModal();
}

/* ---------------------------------------------------------------- routing */
let wasPreview = false;
function route() {
  if (!loaded) return;
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!mode) return renderGate(false);
  if (mode === 'parent') {
    if (parts[0] === 'pin') return renderGate(true);
    preview = parts[0] === 'try' || parts[0] === 'q';
    if (preview && !wasPreview) { rows = {}; for (const k in ui) delete ui[k]; }
    wasPreview = preview;
    if (!preview) return renderParent();
    if (parts[0] === 'try') return renderPreps();
  }
  if (parts[0] === 'q') {
    const q = quizById(parts[1]);
    if (q) return renderQuiz(q, ['home', 'warm', 'practice', 'guide'].indexOf(parts[2]) >= 0 ? parts[2] : 'home');
  }
  return renderPreps();
}
function render() { route(); }
window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
window.addEventListener('storage', (e) => { if (e.key === PK || e.key === SK) { parentAuth = ls.get(PK); studentAuth = ls.get(SK); loaded = false; start(); } });
start();
})();
