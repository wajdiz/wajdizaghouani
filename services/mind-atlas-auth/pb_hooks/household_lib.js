/// <reference path="../pb_data/types.d.ts" />
// Household tasks app: server logic for /api/hh/*.
// Rules: Friday is always a rest day (no tasks, no reports, no overdue flags). Completion and
// verification are separate. Every change writes an append-only event. Only the assigned
// housekeeper can report a task. Dates are Asia/Qatar calendar days; timestamps are UTC.

const ROLES = { housekeeper: 1, supervisor: 2, owner: 3 };
const STATUSES = ["due", "done", "help", "notdone", "verified_ok", "redo", "corrected", "skipped"];
const OPEN = { due: 1, help: 1, notdone: 1 };
const FREQS = ["daily", "weekly", "weekly_any", "monthly", "every_3_months", "every_6_months"];
const REPAIR_FLOW = ["reported", "approved", "called", "visit_scheduled", "work_done", "closed"];
const FRIDAY = 5;
const MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"];
const MEAL_SORT = { Breakfast: 2.5, Snack: 3.5, Lunch: 4.5, Dinner: 4.6 };
const MEAL_TL = { Breakfast: "Almusal", Lunch: "Tanghalian", Dinner: "Hapunan", Snack: "Meryenda" };
const COOK_SAFETY_TL = [
  "Maghugas ng kamay gamit ang sabon bago magsimula. Magsuot ng malinis na apron.",
  "Hugasan ang prutas at gulay bago hiwain. Gumamit ng malinis na kutsilyo at sangkalan.",
  "Ilayo ang hilaw na karne sa tinapay, prutas, salad at lutong pagkain.",
  "Lutuin nang husto ang karne. Gamitin ang food thermometer: manok 74 C, giniling 71 C, ininit na pagkain 74 C.",
  "Ilagay ang pagkain sa ref sa loob ng 2 oras. Kung napakainit ng kwarto (higit sa 32 C), sa loob ng 1 oras.",
  "Kung hindi sigurado na ligtas ang pagkain, HUWAG itong ihain. Sabihin sa pamilya.",
];
const COOK_SAFETY = [
  "Wash your hands with soap before you start. Wear a clean apron.",
  "Wash fruit and vegetables before cutting. Use a clean knife and board.",
  "Keep raw meat away from bread, fruit, salad and cooked food.",
  "Cook meat fully. Use the food thermometer: chicken 74 C, minced meat 71 C, reheated food 74 C.",
  "Put food in the fridge within 2 hours. If the room is very hot (over 32 C), within 1 hour.",
  "If you are not sure food is safe, do NOT serve it. Tell the family.",
];

// ---------------------------------------------------------------- small helpers
function fail(status, msg, data) {
  if (data) { const err = new Error(msg); err.hh = { status, body: { status, message: msg, data } }; throw err; }
  throw new ApiError(status, msg, {});
}
function str(v, max) { v = v === undefined || v === null ? "" : String(v).trim(); return max ? v.slice(0, max) : v; }
function js(rec, f) { const s = rec.getString(f); if (!s) return null; try { return JSON.parse(s); } catch (e) { return null; } }
function pad(n) { return (n < 10 ? "0" : "") + n; }
function ymd(d) { return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
function parseDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) fail(400, "Bad date: " + s);
  const p = s.split("-"); const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  if (ymd(d) !== s) fail(400, "Bad date: " + s);
  return d;
}
function addDays(s, n) { const d = parseDay(s); d.setUTCDate(d.getUTCDate() + n); return ymd(d); }
function dow(s) { return parseDay(s).getUTCDay(); }
function daysBetween(a, b) { return Math.round((parseDay(b) - parseDay(a)) / 86400000); }
function nowIso() { return new Date().toISOString(); }
const DAYNAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function defaults(today) {
  return {
    rest_days: [FRIDAY], week_starts: 0, cycle_start: today, work_start: "", work_end: "", breaks: [],
    spot_checks_per_week: 2, max_tasks_per_day: 35, photo_retention_days: 90, off_dates: [],
    default_assignee: "", notify: { in_app: true }, tz: "Asia/Qatar",
    admin_emails: [], meal_servings: 4, hk_lang: "both", reminders: { times: [], end: "" }, alerts: {},
  };
}
function settingsOf(hh) {
  const s = Object.assign(defaults(hh.getString("start_date") || "2026-01-04"), js(hh, "settings") || {});
  const rd = (Array.isArray(s.rest_days) ? s.rest_days : []).map(Number).filter((x) => x >= 0 && x <= 6);
  if (rd.indexOf(FRIDAY) < 0) rd.push(FRIDAY); // Friday is a full rest day, always.
  s.rest_days = rd;
  s.off_dates = Array.isArray(s.off_dates) ? s.off_dates : [];
  return s;
}
function offsetMin(hh) { const o = hh.getInt("tz_offset"); return o || 180; }

// Qatar "today". In test mode only, a request header can set the clock.
function nowFor(e, hh) {
  let ms = Date.now();
  if ($os.getenv("HH_TEST_MODE") === "1" && e) {
    const h = e.request.header.get("X-HH-Now");
    if (h) { const t = Date.parse(h); if (!isNaN(t)) ms = t; }
  }
  return ms;
}
function localParts(ms, hh) {
  const d = new Date(ms + offsetMin(hh) * 60000);
  return { date: ymd(d), hm: pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes()) };
}

// ---------------------------------------------------------------- calendar
function isWorking(s, st) { return st.rest_days.indexOf(dow(s)) < 0 && st.off_dates.indexOf(s) < 0; }
function weekStart(s, st) { const back = (dow(s) - (st.week_starts || 0) + 7) % 7; return addDays(s, -back); }
function weekDays(s, st) { const ws = weekStart(s, st); const out = []; for (let i = 0; i < 7; i++) out.push(addDays(ws, i)); return out; }
function workDaysOfWeek(s, st) { return weekDays(s, st).filter((d) => isWorking(d, st)); }
function cycleInfo(s, st) {
  const base = weekStart(st.cycle_start, st);
  const wk = Math.floor(daysBetween(base, weekStart(s, st)) / 7);
  const w = ((wk % 4) + 4) % 4;
  return { week: w + 1, cycle: Math.floor(wk / 4), cycleStart: addDays(base, (wk - w) * 7) };
}
function nextWorking(s, st, includeSelf) {
  let d = includeSelf ? s : addDays(s, 1);
  for (let i = 0; i < 60; i++) { if (isWorking(d, st)) return d; d = addDays(d, 1); }
  fail(400, "No working day found in the next 60 days.");
}
function inBreakOrOff(hm, st) {
  if (!st.work_start || !st.work_end) return "";
  if (hm < st.work_start || hm >= st.work_end) return "off";
  for (const b of st.breaks || []) if (b && b.start && b.end && hm >= b.start && hm < b.end) return "break";
  return "";
}

// ---------------------------------------------------------------- context and auth
function ctx(e) {
  const auth = e.auth;
  if (!auth || auth.collection().name !== "users") fail(401, "Please sign in.");
  const ms = $app.findRecordsByFilter("hh_members", "user = {:u} && active = true", "created", 10, 0, { u: auth.id });
  const c = { e, user: auth, uid: auth.id, member: null, hh: null, role: "", st: null, names: {} };
  if (ms.length) {
    c.member = ms[0];
    c.hh = $app.findRecordById("hh_households", c.member.getString("household"));
    c.role = c.member.getString("role");
    c.st = settingsOf(c.hh);
    const now = nowFor(e, c.hh), lp = localParts(now, c.hh);
    c.today = lp.date; c.hm = lp.hm;
    for (const m of $app.findRecordsByFilter("hh_members", "household = {:h}", "", 0, 0, { h: c.hh.id })) {
      let n = m.getString("display_name");
      if (!n) { try { const u = $app.findRecordById("users", m.getString("user")); n = u.getString("name") || u.email().split("@")[0]; } catch (err) { n = "?"; } }
      c.names[m.getString("user")] = n;
    }
  }
  return c;
}
function need(c, role) {
  if (!c.hh) fail(403, "You are not part of a household yet.");
  if ((ROLES[c.role] || 0) < ROLES[role]) fail(403, "You cannot do this.");
}
function nameOf(c, uid) { return uid ? (c.names[uid] || "Former member") : ""; }
function body(e) { const b = e.requestInfo().body || {}; return b; }
function q(e, k) { return str(e.request.url.query().get(k)); }
function mine(c, rec) {
  if (!rec || rec.getString("household") !== c.hh.id) fail(404, "Not found.");
  return rec;
}
function find(c, col, id) { let r; try { r = $app.findRecordById(col, id); } catch (err) { fail(404, "Not found."); } return mine(c, r); }

function event(app, c, subjectType, subjectId, action, from, to, note, extra) {
  extra = extra || {};
  const col = app.findCollectionByNameOrId("hh_events");
  const r = new Record(col);
  r.set("household", c.hh.id); r.set("subject_type", subjectType); r.set("subject_id", subjectId);
  r.set("action", action); r.set("from_status", from || ""); r.set("to_status", to || "");
  r.set("note", str(note, 2000)); r.set("actor", c.uid || "system"); r.set("actor_name", c.uid ? nameOf(c, c.uid) : "System");
  r.set("client_id", str(extra.client_id, 80)); r.set("photo", extra.photo || ""); r.set("data", extra.data || {});
  app.save(r);
  return r;
}
function savePhoto(app, c, linkedType, linkedId) {
  let files = [];
  try { files = c.e.findUploadedFiles("photo") || []; } catch (err) { files = []; }
  if (!files.length) return "";
  const col = app.findCollectionByNameOrId("hh_photos");
  const p = new Record(col);
  p.set("household", c.hh.id); p.set("linked_type", linkedType); p.set("linked_id", linkedId);
  p.set("file", files[0]); p.set("created_by", c.uid);
  app.save(p);
  return p.id;
}
function clientSeen(c, cid) {
  if (!cid) return null;
  const r = $app.findRecordsByFilter("hh_events", "household = {:h} && client_id = {:c}", "", 1, 0, { h: c.hh.id, c: cid });
  return r.length ? r[0] : null;
}

// ---------------------------------------------------------------- scheduling
function templatesOf(hhId, activeOnly) {
  return $app.findRecordsByFilter("hh_templates", "household = {:h}" + (activeOnly ? " && active = true" : ""), "sort,created", 0, 0, { h: hhId });
}
// Make the routine task occurrences for [from, to]. Idempotent (unique index on template+date).
function generate(hh, st, from, to, today) {
  const start = hh.getString("start_date");
  if (from < start) from = start;
  const cap = addDays(today, 35);
  if (to > cap) to = cap;
  if (from > to) return 0;
  const tpls = templatesOf(hh.id, true);
  const meals = $app.findRecordsByFilter("hh_meals", "household = {:h} && active = true", "", 0, 0, { h: hh.id });
  if (!tpls.length && !meals.length) return 0;
  const want = []; // {t, due, win, cw}
  const seenWeek = {}, seenCycle = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const ws = weekStart(d, st), ci = cycleInfo(d, st);
    const wd = workDaysOfWeek(d, st).filter((x) => x >= start);
    if (isWorking(d, st)) {
      for (const t of tpls) {
        const f = t.getString("frequency");
        if (f === "daily" || (f === "weekly" && t.getInt("weekday") === dow(d))) want.push({ t, due: d, win: "", cw: ci.week });
      }
      for (const m of meals) {
        const wd = m.get("weekday") === null ? -1 : m.getInt("weekday");
        if ((m.getString("date") === d || (!m.getString("date") && wd === dow(d))) && d >= (m.getString("active_from") || start)) want.push({ meal: m, due: d, win: "", cw: ci.week });
      }
    }
    if (!seenWeek[ws] && wd.length) {
      seenWeek[ws] = 1;
      for (const t of tpls) {
        const f = t.getString("frequency");
        if (f === "weekly_any" || (f === "monthly" && t.getInt("week_of_month") === ci.week))
          want.push({ t, due: wd[wd.length - 1], win: wd[0], cw: ci.week });
      }
    }
    if (!seenCycle[ci.cycleStart]) {
      seenCycle[ci.cycleStart] = 1;
      const days = []; for (let i = 0; i < 28; i++) { const x = addDays(ci.cycleStart, i); if (isWorking(x, st) && x >= start) days.push(x); }
      if (days.length) for (const t of tpls) {
        const f = t.getString("frequency"); if (f !== "every_3_months" && f !== "every_6_months") continue;
        const n = t.getInt("interval_cycles") || (f === "every_3_months" ? 3 : 6);
        if (((ci.cycle % n) + n) % n === 0) want.push({ t, due: days[days.length - 1], win: days[0], cw: 0 });
      }
    }
  }
  if (!want.length) return 0;
  let lo = want[0].due, hi = want[0].due;
  for (const w of want) { if (w.due < lo) lo = w.due; if (w.due > hi) hi = w.due; }
  const have = {};
  for (const o of $app.findRecordsByFilter("hh_occurrences", "household = {:h} && (kind = 'routine' || kind = 'meal') && due_date >= {:a} && due_date <= {:b}", "", 0, 0, { h: hh.id, a: lo, b: hi }))
    have[o.getString("template") + "|" + o.getString("due_date")] = 1;
  const col = $app.findCollectionByNameOrId("hh_occurrences");
  let n = 0;
  for (const w of want) {
    if (w.meal) {
      const mk = "meal_" + w.meal.id + "|" + w.due;
      if (have[mk]) continue;
      have[mk] = 1;
      const o = new Record(col);
      const snap = js(w.meal, "recipe") || {};
      o.set("household", hh.id); o.set("template", "meal_" + w.meal.id); o.set("kind", "meal");
      o.set("title", w.meal.getString("meal") + ": " + w.meal.getString("recipe_name"));
      o.set("steps", { cook: true, meal: w.meal.getString("meal"), servings: w.meal.getInt("servings") || 1, note: w.meal.getString("note"),
        recipe_id: w.meal.getInt("recipe_id"), ingredients: snap.ingredients || [], steps: snap.steps || [], time: snap.time || 0, equip: snap.equip || "", allergens: snap.allergens || [], photo: snap.photo || null,
        house: snap.house || "", base: snap.base || 1, recipe_note: snap.note || "", tl_note: snap.tl_note || "", tl_steps: snap.tl_steps || [] });
      o.set("due_date", w.due); o.set("window_start", ""); o.set("cycle_week", w.cw); o.set("status", "due"); o.set("priority", "normal");
      o.set("assigned", st.default_assignee || "");
      try { $app.save(o); n++; } catch (err) {}
      continue;
    }
    const key = w.t.id + "|" + w.due;
    if (have[key] || w.due < (w.t.getString("active_from") || start)) continue;
    have[key] = 1;
    const o = new Record(col);
    o.set("household", hh.id); o.set("template", w.t.id); o.set("kind", "routine"); o.set("title", w.t.getString("title"));
    o.set("due_date", w.due); o.set("window_start", w.win); o.set("cycle_week", w.cw); o.set("status", "due");
    o.set("priority", w.t.getString("priority") || "normal"); o.set("assigned", st.default_assignee || "");
    try { $app.save(o); n++; } catch (err) { /* made by a parallel request */ }
  }
  return n;
}

function tplMap(hhId) { const m = {}; for (const t of templatesOf(hhId, false)) m[t.id] = t; return m; }
function occJSON(c, o, tm, full) {
  const t = tm[o.getString("template")];
  const st = o.getString("status");
  const due = o.getString("due_date");
  const out = {
    id: o.id, kind: o.getString("kind"), template: o.getString("template"), code: t ? t.getString("code") : "",
    title: o.getString("title") || (t ? t.getString("title") : ""), area: t ? t.getString("area") : "Extra",
    category: t ? t.getString("category") : "Extra jobs", frequency: t ? t.getString("frequency") : "once",
    due_date: due, window_start: o.getString("window_start"), cycle_week: o.getInt("cycle_week"), status: st,
    priority: o.getString("priority") || "normal", assigned: o.getString("assigned"), assigned_name: nameOf(c, o.getString("assigned")),
    done_by: o.getString("done_by"), done_name: nameOf(c, o.getString("done_by")), done_at: o.getString("done_at"), done_note: o.getString("done_note"),
    verify_result: o.getString("verify_result"), verifier_name: nameOf(c, o.getString("verifier")), verified_at: o.getString("verified_at"),
    verify_note: o.getString("verify_note"), parent: o.getString("parent"), followup: o.getString("followup"), moved_to: o.getString("moved_to"),
    help_reply: o.getString("help_reply"), skip_reason: o.getString("skip_reason"), has_photo: !!o.getString("photo"),
    requires_photo: t ? t.getBool("requires_photo") : false, sort: t ? t.getInt("sort") : 9999,
    missed: !!OPEN[st] && due < c.today && !o.getString("moved_to") && !!o.getString("assigned"),
  };
  const steps = js(o, "steps");
  out.steps = Array.isArray(steps) && steps.length ? steps : (t ? (js(t, "steps") || []) : []);
  out.safety = t ? (js(t, "safety") || []) : [];
  out.rule_refs = t ? (js(t, "rule_refs") || []) : [];
  if (full) { out.source_text = t ? t.getString("source_text") : ""; out.source_file = t ? t.getString("source_file") : ""; }
  const tl = t ? (js(t, "tl") || {}) : {};
  out.tl = { title: o.getString("kind") === "redo" ? (tl.title ? "Linisin ulit: " + tl.title : "") : (o.getString("title") === (t ? t.getString("title") : "") ? (tl.title || "") : ""),
    steps: tl.steps || [], safety: tl.safety || [] };
  if (steps && !Array.isArray(steps) && steps.cook) {
    out.cook = { meal: steps.meal, servings: steps.servings, note: steps.note, recipe_id: steps.recipe_id, ingredients: steps.ingredients || [], time: steps.time, equip: steps.equip, allergens: steps.allergens || [], photo: steps.photo || null,
      house: steps.house || "", base: steps.base || 1, recipe_note: steps.recipe_note || "", tl_note: steps.tl_note || "" };
    out.steps = steps.steps || []; out.safety = COOK_SAFETY; out.rule_refs = ["06"]; out.category = "Cooking"; out.area = steps.meal;
    out.frequency = "meal"; out.sort = MEAL_SORT[steps.meal] || 4.5;
    // recipe steps are translated on the phone from the recipe word list (recipe_tl.json)
    out.tl = { title: (MEAL_TL[steps.meal] || steps.meal) + ": " + (out.title.split(": ").slice(1).join(": ")), steps: steps.tl_steps || [], safety: COOK_SAFETY_TL };
  }
  return out;
}
function occsBetween(c, from, to) {
  return $app.findRecordsByFilter("hh_occurrences", "household = {:h} && due_date >= {:a} && due_date <= {:b}", "due_date,created", 0, 0, { h: c.hh.id, a: from, b: to });
}
function canSee(c, o) { return ROLES[c.role] >= 2 || !o.getString("assigned") || o.getString("assigned") === c.uid; }
function sortTasks(list) {
  const pr = { high: 0, normal: 1, low: 2 };
  return list.sort((a, b) => (a.kind === "redo" ? -1 : 0) - (b.kind === "redo" ? -1 : 0) || (pr[a.priority] - pr[b.priority]) || (a.sort - b.sort));
}

// ---------------------------------------------------------------- views
function dayView(c, date) {
  const st = c.st;
  const working = isWorking(date, st);
  const res = { date, today: c.today, weekday: DAYNAMES[dow(date)], working, cycle_week: cycleInfo(date, st).week, tasks: [], week_jobs: [] };
  if (!working) { res.rest = dow(date) === FRIDAY ? "friday" : "off"; return res; }
  const ws = weekStart(date, st), we = addDays(ws, 6);
  generate(c.hh, st, ws, we, c.today);
  const tm = tplMap(c.hh.id);
  for (const o of occsBetween(c, date, we)) {
    if (!canSee(c, o) || o.getString("moved_to")) continue;
    const j = occJSON(c, o, tm, false);
    if (j.window_start) { if (j.window_start <= date && j.due_date >= date) res.week_jobs.push(j); }
    else if (j.due_date === date) res.tasks.push(j);
  }
  sortTasks(res.tasks); sortTasks(res.week_jobs);
  const left = (l) => l.filter((x) => x.status === "due" || x.status === "help" || x.status === "notdone").length;
  res.counts = { total: res.tasks.length, left: left(res.tasks), week_total: res.week_jobs.length, week_left: left(res.week_jobs) };
  res.notice = date === c.today ? inBreakOrOff(c.hm, st) : "";
  return res;
}

function weekView(c, date) {
  const st = c.st;
  const days = weekDays(date, st);
  generate(c.hh, st, days[0], days[6], c.today);
  const tm = tplMap(c.hh.id);
  const out = { start: days[0], end: days[6], cycle_week: cycleInfo(date, st).week, days: [], week_jobs: [] };
  const all = occsBetween(c, days[0], days[6]).filter((o) => canSee(c, o) && !o.getString("moved_to")).map((o) => occJSON(c, o, tm, false));
  for (const d of days) {
    const w = isWorking(d, st);
    out.days.push({ date: d, weekday: DAYNAMES[dow(d)], working: w, rest: w ? "" : (dow(d) === FRIDAY ? "friday" : "off"),
      tasks: w ? sortTasks(all.filter((x) => !x.window_start && x.due_date === d)) : [] });
  }
  out.week_jobs = all.filter((x) => x.window_start);
  return out;
}

function summarize(list) {
  const s = { total: 0, due: 0, done: 0, verified_ok: 0, redo: 0, corrected: 0, help: 0, notdone: 0, skipped: 0, missed: 0, moved: 0 };
  for (const x of list) {
    if (x.kind === "redo") continue; // corrections are counted on the original task
    s.total++;
    if (x.moved_to) { s.moved++; continue; }
    s[x.status] = (s[x.status] || 0) + 1;
    if (x.missed) s.missed++;
  }
  s.finished = s.done + s.verified_ok + s.corrected;
  return s;
}

function rangeView(c, from, to) {
  need(c, "supervisor");
  if (daysBetween(from, to) > 62 || from > to) fail(400, "Choose up to 62 days.");
  generate(c.hh, c.st, from, to, c.today);
  const tm = tplMap(c.hh.id);
  const list = occsBetween(c, from, to).map((o) => occJSON(c, o, tm, false))
    .sort((x, y) => (x.due_date < y.due_date ? -1 : x.due_date > y.due_date ? 1 : x.sort - y.sort));
  const weeks = {};
  for (const x of list) {
    const ws = weekStart(x.due_date, c.st);
    (weeks[ws] = weeks[ws] || { start: ws, cycle_week: cycleInfo(ws, c.st).week, items: [] }).items.push(x);
  }
  const wk = Object.keys(weeks).sort().map((k) => ({ start: k, cycle_week: weeks[k].cycle_week, summary: summarize(weeks[k].items),
    incomplete: weeks[k].items.filter((x) => x.missed || x.status === "redo").map((x) => ({ id: x.id, title: x.title, due_date: x.due_date, status: x.status })) }));
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push({ date: d, weekday: DAYNAMES[dow(d)], working: isWorking(d, c.st) });
  return { from, to, today: c.today, days, items: list, weeks: wk, summary: summarize(list) };
}

function dashboard(c) {
  need(c, "supervisor");
  const st = c.st, today = c.today;
  const restToday = !isWorking(today, st);
  const ws = weekStart(today, st);
  generate(c.hh, st, addDays(ws, -7), addDays(ws, 13), today);
  const tm = tplMap(c.hh.id);
  const recent = occsBetween(c, addDays(today, -28), addDays(ws, 13)).map((o) => occJSON(c, o, tm, false));
  const dueToday = recent.filter((x) => (x.due_date === today && !x.window_start) || (x.window_start && x.window_start <= today && x.due_date >= today));
  const weekItems = recent.filter((x) => x.due_date >= ws && x.due_date <= addDays(ws, 6));
  const verifiedThisWeek = $app.findRecordsByFilter("hh_events", "household = {:h} && subject_type = 'task' && (action = 'verified_ok' || action = 'redo') && created >= {:a}", "", 0, 0,
    { h: c.hh.id, a: new Date(Date.parse(ws + "T00:00:00Z") - offsetMin(c.hh) * 60000).toISOString().replace("T", " ") });
  const shopping = $app.findRecordsByFilter("hh_shopping", "household = {:h} && (status = 'requested' || status = 'approved')", "-created", 100, 0, { h: c.hh.id });
  const food = $app.findRecordsByFilter("hh_food", "household = {:h} && status != 'done'", "-created", 100, 0, { h: c.hh.id });
  const repairs = $app.findRecordsByFilter("hh_repairs", "household = {:h} && status != 'closed' && status != 'cancelled'", "-created", 100, 0, { h: c.hh.id });
  const shift = $app.findRecordsByFilter("hh_shifts", "household = {:h}", "-date", 1, 0, { h: c.hh.id });
  const loadToday = dueToday.length;
  return {
    today, weekday: DAYNAMES[dow(today)], rest_today: restToday, alerts_paused: restToday, cycle_week: cycleInfo(today, st).week,
    due_today: restToday ? [] : dueToday,
    due_today_summary: summarize(dueToday),
    overdue: restToday ? [] : recent.filter((x) => x.missed),
    proposed_move_to: nextWorking(today, st, false),
    needs_help: recent.filter((x) => x.status === "help"),
    needs_reclean: recent.filter((x) => x.kind === "redo" && (x.status === "due" || x.status === "help" || x.status === "notdone")),
    to_verify: weekItems.filter((x) => x.status === "done" || x.status === "corrected"),
    spot_checks: { done: verifiedThisWeek.length, target: st.spot_checks_per_week || 2 },
    week_summary: summarize(weekItems),
    shopping: shopping.map(shopJSON.bind(null, c)), food: food.map(foodJSON.bind(null, c)),
    repairs: repairs.map(repairJSON.bind(null, c, true)),
    repairs_action: repairs.filter((r) => r.getString("status") === "reported" || r.getString("status") === "work_done" ||
      (r.getString("next_followup_at") && r.getString("next_followup_at") <= today)).map((r) => r.id),
    last_shift: shift.length ? shiftJSON(shift[0]) : null,
    workload_today: loadToday, max_tasks_per_day: st.max_tasks_per_day,
  };
}

// ---------------------------------------------------------------- task actions
function setStatus(app, c, o, to, action, note, extra) {
  const from = o.getString("status");
  o.set("status", to);
  app.save(o);
  return event(app, c, "task", o.id, action, from, to, note, extra);
}
function taskAction(c, id) {
  need(c, "housekeeper");
  const b = body(c.e), action = str(b.action), note = str(b.note, 1000), cid = str(b.client_id, 80);
  const o = find(c, "hh_occurrences", id);
  const seen = clientSeen(c, cid);
  const tm = () => tplMap(c.hh.id);
  if (seen) return { ok: true, repeat: true, task: occJSON(c, $app.findRecordById("hh_occurrences", id), tm(), true) };
  if (["done", "help", "notdone", "undo"].indexOf(action) < 0) fail(400, "Unknown action.");
  // Only the person the task is assigned to may report it (or any housekeeper if no one is assigned).
  const assigned = o.getString("assigned");
  if (c.role !== "housekeeper" && !(assigned && assigned === c.uid)) fail(403, "Only the housekeeper can report this task.");
  if (assigned && assigned !== c.uid) fail(403, "This task belongs to someone else.");
  const due = o.getString("due_date"), win = o.getString("window_start");
  if (!isWorking(c.today, c.st)) fail(409, "Today is your day off. Rest well.");
  if ((win || due) > c.today) fail(409, "This task is for a later day.");
  if (o.getString("moved_to")) fail(409, "This task was moved to another day.");
  const cur = o.getString("status");
  let res;
  $app.runInTransaction((tx) => {
    const r = tx.findRecordById("hh_occurrences", id);
    if (r.getString("status") !== cur) fail(409, "This task changed. Please look again.");
    if (!assigned) r.set("assigned", c.uid);
    if (action === "undo") {
      if (r.getString("done_by") !== c.uid && cur !== "help" && cur !== "notdone") fail(403, "You can only undo your own report.");
      if (["done", "help", "notdone"].indexOf(cur) < 0) fail(409, "This cannot be undone now.");
      r.set("done_by", ""); r.set("done_at", ""); r.set("done_note", "");
      setStatus(tx, c, r, "due", "undo", note, { client_id: cid });
      if (r.getString("kind") === "redo" && r.getString("parent")) syncParent(tx, c, r, "redo");
      return;
    }
    if (action === "done") {
      if (["due", "help", "notdone"].indexOf(cur) < 0) fail(409, cur === "done" || cur === "corrected" || cur === "verified_ok" ? "Already done." : "This task cannot be marked done now.");
      const photo = savePhoto(tx, c, "task", id);
      r.set("done_by", c.uid); r.set("done_at", nowIso()); r.set("done_note", note);
      if (photo) r.set("photo", photo);
      const to = r.getString("kind") === "redo" ? "corrected" : "done";
      setStatus(tx, c, r, to, "done", note, { client_id: cid, photo });
      if (to === "corrected") syncParent(tx, c, r, "corrected");
    } else {
      if (["due", "help", "notdone"].indexOf(cur) < 0) fail(409, "This task is already reported.");
      const photo = savePhoto(tx, c, "task", id);
      if (photo) r.set("photo", photo);
      r.set("done_note", note);
      setStatus(tx, c, r, action, action, note, { client_id: cid, photo, data: { reason: str(b.reason, 60) } });
    }
    res = r;
  });
  const fresh = $app.findRecordById("hh_occurrences", id);
  if (action === "help") queueNotice(c, familyIds(c.hh.id), nameOf(c, c.uid) + " needs help", fresh.getString("title") + (note ? ": " + note : ""), { priority: "high", tag: "raising_hand", hash: "#dash" });
  if (action === "notdone") queueNotice(c, familyIds(c.hh.id), "Not done: " + fresh.getString("title"), note || "No reason given.", { tag: "x", hash: "#dash" });
  return { ok: true, task: occJSON(c, fresh, tm(), true) };
}
function syncParent(tx, c, child, to) {
  const p = tx.findRecordById("hh_occurrences", child.getString("parent"));
  const from = p.getString("status");
  if (from === to) return;
  p.set("status", to); tx.save(p);
  event(tx, c, "task", p.id, to === "corrected" ? "corrected" : "correction_undone", from, to, "Correction task " + child.id);
}

function verify(c, id) {
  need(c, "supervisor");
  const b = body(c.e), result = str(b.result), note = str(b.note, 1000);
  if (result !== "ok" && result !== "redo") fail(400, "Choose OK or Redo.");
  let newId = "";
  $app.runInTransaction((tx) => {
    const o = mine(c, tx.findRecordById("hh_occurrences", id));
    const cur = o.getString("status");
    if (cur !== "done" && cur !== "corrected") fail(409, "Only finished tasks can be checked.");
    if (o.getString("done_by") === c.uid) fail(403, "You cannot check your own work.");
    o.set("verify_result", result); o.set("verifier", c.uid); o.set("verified_at", nowIso()); o.set("verify_note", note);
    if (result === "ok") { setStatus(tx, c, o, "verified_ok", "verified_ok", note); return; }
    // Redo: keep the original Done record and make a new correction task.
    const day = nextWorking(c.today, c.st, true);
    const late = day === c.today && c.st.work_end && c.hm >= c.st.work_end;
    const due = late ? nextWorking(c.today, c.st, false) : day;
    const col = tx.findCollectionByNameOrId("hh_occurrences");
    const f = new Record(col);
    f.set("household", c.hh.id); f.set("template", o.getString("template")); f.set("kind", "redo");
    f.set("title", "Clean again: " + o.getString("title").replace(/^Clean again: /, ""));
    const os = js(o, "steps");
    if (os && !Array.isArray(os)) { const c2 = Object.assign({}, os); c2.steps = (note ? ["Family says: " + note] : []).concat(os.steps || []); f.set("steps", c2); }
    else f.set("steps", (note ? ["Family says: " + note] : []).concat(os || []));
    f.set("due_date", due); f.set("status", "due"); f.set("priority", "high"); f.set("parent", o.id);
    f.set("assigned", o.getString("done_by") || o.getString("assigned")); f.set("created_by", c.uid);
    f.set("cycle_week", cycleInfo(due, c.st).week);
    tx.save(f);
    newId = f.id;
    o.set("followup", f.id);
    setStatus(tx, c, o, "redo", "redo", note, { data: { followup: f.id } });
    event(tx, c, "task", f.id, "created_redo", "", "due", note, { data: { parent: o.id } });
  });
  const tm = tplMap(c.hh.id);
  if (newId) { const f = $app.findRecordById("hh_occurrences", newId); queueNotice(c, [f.getString("assigned")], "Please clean again", f.getString("title").replace(/^Clean again: /, "") + (note ? ". Family says: " + note : "") + " (" + f.getString("due_date") + ")", { toHK: true, tag: "repeat", hash: "#today" }); }
  return { ok: true, task: occJSON(c, $app.findRecordById("hh_occurrences", id), tm, true), followup: newId ? occJSON(c, $app.findRecordById("hh_occurrences", newId), tm, true) : null };
}

function supervise(c, id, what) {
  need(c, "supervisor");
  const b = body(c.e), note = str(b.note || b.reason, 1000);
  let out = {};
  $app.runInTransaction((tx) => {
    const o = mine(c, tx.findRecordById("hh_occurrences", id));
    const cur = o.getString("status");
    if (what === "skip") {
      if (!note) fail(400, "Please write a reason.");
      if (!OPEN[cur]) fail(409, "Only open tasks can be skipped.");
      o.set("skip_reason", note);
      setStatus(tx, c, o, "skipped", "skipped", note);
    } else if (what === "reply") {
      if (!note) fail(400, "Please write an answer.");
      if (cur !== "help") fail(409, "This task is not waiting for help.");
      o.set("help_reply", note);
      setStatus(tx, c, o, "due", "help_answered", note);
      queueNotice(c, [o.getString("assigned")], "The family answered", o.getString("title") + ": " + note, { toHK: true, tag: "speech_balloon", hash: "#task/" + o.id });
    } else if (what === "move") {
      if (!OPEN[cur]) fail(409, "Only open tasks can be moved.");
      if (o.getString("moved_to")) fail(409, "Already moved.");
      const date = str(b.date) || nextWorking(c.today, c.st, false);
      parseDay(date);
      if (!isWorking(date, c.st)) fail(400, dow(date) === FRIDAY ? "Friday is a rest day. Choose another day." : "That day is not a working day.");
      if (date < c.today) fail(400, "Choose today or a later day.");
      const col = tx.findCollectionByNameOrId("hh_occurrences");
      const m = new Record(col);
      for (const k of ["household", "template", "title", "priority", "assigned"]) m.set(k, o.get(k));
      m.set("steps", js(o, "steps") || []);
      m.set("kind", "moved"); m.set("due_date", date); m.set("status", "due"); m.set("parent", o.id); m.set("created_by", c.uid);
      m.set("cycle_week", cycleInfo(date, c.st).week);
      tx.save(m);
      o.set("moved_to", m.id); tx.save(o);
      event(tx, c, "task", o.id, "moved", cur, cur, note, { data: { to: m.id, date } });
      event(tx, c, "task", m.id, "created_moved", "", "due", note, { data: { from: o.id } });
      out.moved = m.id;
    } else if (what === "assign") {
      const to = str(b.user);
      if (to && !c.names[to]) fail(400, "Unknown person.");
      if (!OPEN[cur]) fail(409, "Only open tasks can be reassigned.");
      const was = o.getString("assigned");
      o.set("assigned", to); tx.save(o);
      event(tx, c, "task", o.id, "assigned", cur, cur, note, { data: { from: was, to } });
    } else fail(404, "Unknown action.");
  });
  return Object.assign({ ok: true, task: occJSON(c, $app.findRecordById("hh_occurrences", id), tplMap(c.hh.id), true) }, out);
}

function addJob(c) {
  need(c, "supervisor");
  const b = body(c.e);
  const title = str(b.title, 300); if (!title) fail(400, "Please write the job.");
  const date = str(b.date) || nextWorking(c.today, c.st, true);
  parseDay(date);
  if (!isWorking(date, c.st)) fail(400, dow(date) === FRIDAY ? "Friday is a rest day. Choose another day." : "That day is not a working day.");
  if (date < c.today) fail(400, "Choose today or a later day.");
  const priority = ["high", "normal", "low"].indexOf(str(b.priority)) >= 0 ? str(b.priority) : "normal";
  const steps = (Array.isArray(b.steps) ? b.steps : str(b.steps, 2000).split("\n")).map((s) => str(s, 300)).filter(Boolean);
  generate(c.hh, c.st, date, date, c.today);
  const load = $app.findRecordsByFilter("hh_occurrences", "household = {:h} && due_date = {:d} && window_start = '' && status != 'skipped' && moved_to = ''", "", 0, 0, { h: c.hh.id, d: date }).length;
  const max = c.st.max_tasks_per_day || 35;
  if (load + 1 > max && !b.force) fail(409, "This day already has " + load + " tasks (limit " + max + "). Choose another day, or add anyway.", { load, max, warning: "workload" });
  let id = "";
  $app.runInTransaction((tx) => {
    const col = tx.findCollectionByNameOrId("hh_occurrences");
    const o = new Record(col);
    o.set("household", c.hh.id); o.set("kind", "extra"); o.set("title", title); o.set("steps", steps); o.set("due_date", date);
    o.set("status", "due"); o.set("priority", priority); o.set("assigned", str(b.user) || c.st.default_assignee || "");
    o.set("created_by", c.uid); o.set("cycle_week", cycleInfo(date, c.st).week);
    tx.save(o); id = o.id;
    event(tx, c, "task", o.id, "created_extra", "", "due", "", { data: { load: load + 1 } });
    if (date === c.today) queueNotice(c, [o.getString("assigned")], "New job today", title, { toHK: true, tag: "new", hash: "#today" });
  });
  return { ok: true, load: load + 1, max, task: occJSON(c, $app.findRecordById("hh_occurrences", id), {}, true) };
}

function taskDetail(c, id) {
  need(c, "housekeeper");
  const o = find(c, "hh_occurrences", id);
  if (!canSee(c, o)) fail(404, "Not found.");
  const j = occJSON(c, o, tplMap(c.hh.id), true);
  const ids = [o.id]; if (j.parent) ids.push(j.parent); if (j.followup) ids.push(j.followup); if (j.moved_to) ids.push(j.moved_to);
  j.events = eventsFor(c, ids);
  return j;
}
function eventsFor(c, ids) {
  const p = { h: c.hh.id }, parts = [];
  ids.forEach((id, i) => { p["s" + i] = id; parts.push("subject_id = {:s" + i + "}"); });
  return $app.findRecordsByFilter("hh_events", "household = {:h} && (" + parts.join(" || ") + ")", "created,@rowid", 0, 0, p).map(evJSON);
}
function evJSON(ev) {
  return { id: ev.id, subject_type: ev.getString("subject_type"), subject_id: ev.getString("subject_id"), action: ev.getString("action"),
    from: ev.getString("from_status"), to: ev.getString("to_status"), note: ev.getString("note"), actor: ev.getString("actor"),
    actor_name: ev.getString("actor_name"), photo: ev.getString("photo"), data: js(ev, "data") || {}, created: ev.getString("created") };
}
function mineView(c) {
  need(c, "housekeeper");
  const from = addDays(c.today, -14);
  const tm = tplMap(c.hh.id);
  const list = $app.findRecordsByFilter("hh_occurrences", "household = {:h} && done_by = {:u} && due_date >= {:a}", "-done_at", 200, 0, { h: c.hh.id, u: c.uid, a: from });
  return { items: list.map((o) => occJSON(c, o, tm, false)) };
}

// ---------------------------------------------------------------- templates
const TPL_FIELDS = ["title", "area", "category", "frequency", "weekday", "week_of_month", "interval_cycles", "steps", "safety", "priority", "requires_photo", "active", "rule_refs"];
function tplJSON(t) {
  const o = { id: t.id, version: t.getInt("version") || 1, code: t.getString("code"), source_text: t.getString("source_text"), source_file: t.getString("source_file"),
    active_from: t.getString("active_from"), sort: t.getInt("sort"), tl: js(t, "tl") || {} };
  for (const f of TPL_FIELDS) o[f] = (f === "steps" || f === "safety" || f === "rule_refs") ? (js(t, f) || []) :
    (f === "weekday" || f === "week_of_month" || f === "interval_cycles") ? (t.get(f) === null ? null : t.getInt(f)) :
    (f === "requires_photo" || f === "active") ? t.getBool(f) : t.getString(f);
  if (o.frequency !== "weekly") o.weekday = null;
  if (o.frequency !== "monthly") o.week_of_month = null;
  return o;
}
function cleanTpl(b, base) {
  const o = Object.assign({}, base || {});
  if (b.title !== undefined) o.title = str(b.title, 300);
  if (b.area !== undefined) o.area = str(b.area, 60);
  if (b.category !== undefined) o.category = str(b.category, 60);
  if (b.frequency !== undefined) { if (FREQS.indexOf(b.frequency) < 0) fail(400, "Unknown schedule."); o.frequency = b.frequency; }
  if (b.weekday !== undefined && b.weekday !== null && b.weekday !== "") {
    const w = parseInt(b.weekday, 10); if (!(w >= 0 && w <= 6)) fail(400, "Bad weekday.");
    if (w === FRIDAY) fail(400, "Friday is a rest day. Choose another day."); o.weekday = w;
  }
  if (b.week_of_month !== undefined && b.week_of_month !== null && b.week_of_month !== "") { const w = parseInt(b.week_of_month, 10); if (!(w >= 1 && w <= 4)) fail(400, "Week must be 1 to 4."); o.week_of_month = w; }
  if (b.interval_cycles !== undefined && b.interval_cycles !== null && b.interval_cycles !== "") { const n = parseInt(b.interval_cycles, 10); if (!(n >= 1 && n <= 13)) fail(400, "Every 1 to 13 cycles."); o.interval_cycles = n; }
  for (const f of ["steps", "safety", "rule_refs"]) if (b[f] !== undefined) o[f] = (Array.isArray(b[f]) ? b[f] : str(b[f], 4000).split("\n")).map((s) => str(s, 300)).filter(Boolean);
  if (b.priority !== undefined) o.priority = ["high", "normal", "low"].indexOf(b.priority) >= 0 ? b.priority : "normal";
  if (b.requires_photo !== undefined) o.requires_photo = !!b.requires_photo;
  if (b.active !== undefined) o.active = !!b.active;
  if (!o.title) fail(400, "Please write the task.");
  if (o.frequency === "weekly" && (o.weekday === null || o.weekday === undefined)) fail(400, "Choose the weekday.");
  if (o.frequency === "monthly" && !o.week_of_month) fail(400, "Choose week 1, 2, 3 or 4.");
  return o;
}
function applyTpl(t, o) { for (const f of TPL_FIELDS) if (o[f] !== undefined) t.set(f, o[f] === null ? null : o[f]); }
function clearFuture(tx, c, t) {
  // Remove only future routine copies that nobody has touched (no events). History stays.
  const fut = tx.findRecordsByFilter("hh_occurrences", "household = {:h} && template = {:t} && kind = 'routine' && status = 'due' && due_date > {:d}", "", 0, 0, { h: c.hh.id, t: t.id, d: c.today });
  let n = 0;
  for (const o of fut) {
    if (tx.findRecordsByFilter("hh_events", "subject_id = {:s}", "", 1, 0, { s: o.id }).length) continue;
    tx.delete(o); n++;
  }
  return n;
}
function templatesPost(c, id) {
  need(c, "supervisor");
  const b = body(c.e);
  let res;
  $app.runInTransaction((tx) => {
    const col = tx.findCollectionByNameOrId("hh_templates");
    if (!id) {
      const o = cleanTpl(b, { frequency: "weekly", category: "Weekly chores", area: "Extra", priority: "normal", active: true, steps: [], safety: [], rule_refs: [] });
      const t = new Record(col);
      t.set("household", c.hh.id); applyTpl(t, o);
      t.set("code", "fam_" + $security.randomStringWithAlphabet(6, "abcdefghijkmnpqrstuvwxyz23456789"));
      t.set("source_text", o.title); t.set("source_file", "Added by family"); t.set("version", 1);
      t.set("active_from", c.today); t.set("edited_by", c.uid); t.set("sort", 1000 + templatesOf(c.hh.id, false).length);
      t.set("tl", { title: str(b.title_tl, 300), steps: (Array.isArray(b.steps_tl) ? b.steps_tl : str(b.steps_tl, 4000).split("\n")).map((x) => str(x, 300)).filter(Boolean), safety: [] });
      tx.save(t);
      version(tx, c, t, "Created");
      event(tx, c, "template", t.id, "template_created", "", "", o.title);
      res = t;
      return;
    }
    const t = mine(c, tx.findRecordById("hh_templates", id));
    const before = tplJSON(t);
    const o = cleanTpl(b, before);
    applyTpl(t, o);
    const sched = ["frequency", "weekday", "week_of_month", "interval_cycles", "active"].some((k) => String(before[k]) !== String(tplJSON(t)[k]));
    // Tagalog: use what the family typed; drop old Tagalog text that no longer matches a changed English text.
    const tl = Object.assign({}, before.tl || {});
    if (b.title_tl !== undefined) tl.title = str(b.title_tl, 300); else if (before.title !== o.title) tl.title = "";
    if (b.steps_tl !== undefined) tl.steps = (Array.isArray(b.steps_tl) ? b.steps_tl : str(b.steps_tl, 4000).split("\n")).map((x) => str(x, 300)).filter(Boolean);
    else if (JSON.stringify(before.steps) !== JSON.stringify(o.steps)) tl.steps = [];
    t.set("tl", tl);
    if (sched) t.set("active_from", c.today);
    t.set("version", (t.getInt("version") || 1) + 1); t.set("edited_by", c.uid);
    tx.save(t);
    const removed = sched ? clearFuture(tx, c, t) : 0;
    version(tx, c, t, str(b.reason, 300) || "Edited");
    event(tx, c, "template", t.id, "template_edited", "", "", str(b.reason, 300), { data: { before, after: tplJSON(t), removed_future: removed } });
    res = t;
  });
  return { ok: true, template: tplJSON(res) };
}
function version(tx, c, t, reason) {
  const col = tx.findCollectionByNameOrId("hh_template_versions");
  const v = new Record(col);
  v.set("household", c.hh.id); v.set("template", t.id); v.set("version", t.getInt("version")); v.set("snapshot", tplJSON(t));
  v.set("changed_by", c.uid); v.set("reason", reason);
  tx.save(v);
}
function templateHistory(c, id) {
  need(c, "supervisor");
  const t = find(c, "hh_templates", id);
  return { template: tplJSON(t), versions: $app.findRecordsByFilter("hh_template_versions", "template = {:t}", "-version", 0, 0, { t: t.id })
    .map((v) => ({ version: v.getInt("version"), snapshot: js(v, "snapshot"), changed_by: nameOf(c, v.getString("changed_by")), reason: v.getString("reason"), created: v.getString("created") })) };
}

// ---------------------------------------------------------------- household setup, members, invites
function setup(c) {
  if (c.hh) fail(409, "You already have a household.");
  if (firstHousehold() && $os.getenv("HH_TEST_MODE") !== "1") fail(409, "The household already exists. Use Join as admin.");
  const allowed = str($os.getenv("HH_OWNER_EMAILS")).toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  const email = c.user.email().toLowerCase();
  if (allowed.indexOf(email) < 0) fail(403, "This account cannot create a household. Ask the owner for an invite.");
  if (!c.user.verified()) fail(403, "Please confirm your email first (check your inbox).");
  const b = body(c.e);
  const today = localParts(nowFor(c.e, null), { getInt: () => 180 }).date;
  const ws = weekStart(today, { week_starts: 0 });
  $app.runInTransaction((tx) => {
    const h = new Record(tx.findCollectionByNameOrId("hh_households"));
    h.set("name", str(b.name, 120) || "Our home"); h.set("tz", "Asia/Qatar"); h.set("tz_offset", 180);
    h.set("start_date", today); h.set("created_by", c.uid);
    const st = defaults(ws); h.set("settings", st);
    tx.save(h);
    const m = new Record(tx.findCollectionByNameOrId("hh_members"));
    m.set("household", h.id); m.set("user", c.uid); m.set("role", "owner"); m.set("display_name", str(b.display_name, 80) || c.user.getString("name"));
    m.set("active", true); m.set("created_by", c.uid);
    tx.save(m);
    c.hh = h; c.names[c.uid] = m.getString("display_name") || "Owner";
    event(tx, c, "household", h.id, "household_created", "", "", h.getString("name"));
  });
  return { ok: true };
}
function importSeed(c) {
  need(c, "owner");
  const b = body(c.e);
  const seed = b.seed || b;
  if (!seed || seed.format !== "household-seed" || !Array.isArray(seed.templates)) fail(400, "This is not a household seed file.");
  const have = {};
  for (const t of templatesOf(c.hh.id, false)) have[t.getString("code")] = 1;
  let added = 0, kept = 0;
  $app.runInTransaction((tx) => {
    const col = tx.findCollectionByNameOrId("hh_templates");
    let tlUpdated = 0;
    for (const s of seed.templates) {
      if (have[s.code]) {
        kept++;
        if (s.tl) { // translations only: no new version; keep the family's own Tagalog if they edited the English text
          const t = tx.findFirstRecordByFilter("hh_templates", "household = {:h} && code = {:c}", { h: c.hh.id, c: s.code });
          const cur = js(t, "tl") || {};
          const englishSame = t.getString("title") === s.title;
          t.set("tl", { title: englishSame ? s.tl.title : (cur.title || ""), steps: JSON.stringify(js(t, "steps")) === JSON.stringify(s.steps) ? s.tl.steps : (cur.steps || []), safety: s.tl.safety || [] });
          tx.save(t); tlUpdated++;
        }
        continue;
      }
      const o = cleanTpl(s, {});
      const t = new Record(col);
      t.set("household", c.hh.id); applyTpl(t, o);
      t.set("code", str(s.code, 60)); t.set("source_text", str(s.source_text, 2000)); t.set("source_file", str(s.source_file, 120));
      t.set("sort", s.sort || 0); t.set("version", 1); t.set("active_from", c.hh.getString("start_date")); t.set("edited_by", c.uid);
      if (s.tl) t.set("tl", s.tl);
      tx.save(t); version(tx, c, t, "Imported from " + (seed.version || "seed")); added++;
    }
    const h = tx.findRecordById("hh_households", c.hh.id);
    if (Array.isArray(seed.rules)) h.set("rules", seed.rules);
    h.set("seed_digest", str(seed.digest, 40));
    tx.save(h);
    event(tx, c, "household", h.id, "imported", "", "", "", { data: { added, kept, digest: seed.digest || "" } });
  });
  return { ok: true, added, kept, total: added + kept };
}
function ownerListed(c) {
  const env = str($os.getenv("HH_OWNER_EMAILS")).toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  const hh = firstHousehold(), extra = hh ? (settingsOf(hh).admin_emails || []) : [];
  return env.concat(extra.map((x) => String(x).toLowerCase())).indexOf(c.user.email().toLowerCase()) >= 0;
}
function firstHousehold() { const l = $app.findRecordsByFilter("hh_households", "id != ''", "created", 1, 0); return l.length ? l[0] : null; }
// An admin email listed in HH_OWNER_EMAILS joins the existing household as admin (owner role).
function joinAdmin(c) {
  if (c.hh) fail(409, "You are already in a household.");
  if (!ownerListed(c)) fail(403, "This account is not on the admin list.");
  if (!c.user.verified()) fail(403, "Please confirm your email first (check your inbox).");
  const hh = firstHousehold(); if (!hh) fail(404, "No household yet. Create it instead.");
  $app.runInTransaction((tx) => {
    const m = new Record(tx.findCollectionByNameOrId("hh_members"));
    m.set("household", hh.id); m.set("user", c.uid); m.set("role", "owner"); m.set("display_name", str(body(c.e).display_name, 80) || c.user.getString("name"));
    m.set("active", true); m.set("created_by", c.uid);
    tx.save(m);
    c.hh = hh; c.names[c.uid] = m.getString("display_name") || "Admin";
    event(tx, c, "member", m.id, "joined", "", "", "", { data: { role: "owner", via: "admin list" } });
  });
  return { ok: true };
}
function me(c) {
  if (!c.hh) { const listed = ownerListed(c), hh = listed ? firstHousehold() : null;
    return { member: false, can_setup: listed && (!hh || $os.getenv("HH_TEST_MODE") === "1"), can_join_admin: listed && !!hh,
    user: { id: c.uid, name: c.user.getString("name"), email: c.user.email(), verified: c.user.verified() } }; }
  const st = c.st;
  const out = { member: true, role: c.role, user: { id: c.uid, name: nameOf(c, c.uid), email: c.user.email() },
    household: { id: c.hh.id, name: c.hh.getString("name"), start_date: c.hh.getString("start_date"), seed_digest: c.hh.getString("seed_digest"),
      templates: templatesOf(c.hh.id, false).length },
    today: c.today, now_hm: c.hm, weekday: DAYNAMES[dow(c.today)], working_today: isWorking(c.today, st), notice: inBreakOrOff(c.hm, st),
    cycle_week: cycleInfo(c.today, st).week, settings: st, people: Object.keys(c.names).map((k) => ({ id: k, name: c.names[k] })) };
  return out;
}
function rules(c) {
  need(c, "housekeeper");
  const r = js(c.hh, "rules") || [];
  return { rules: ROLES[c.role] >= 2 ? r : r.filter((x) => !x.family_only) };
}
function members(c) {
  need(c, "supervisor");
  const list = $app.findRecordsByFilter("hh_members", "household = {:h}", "created", 0, 0, { h: c.hh.id }).map((m) => {
    let email = ""; try { email = $app.findRecordById("users", m.getString("user")).email(); } catch (err) {}
    if (PIN_ONLY.test(email)) email = "";
    return { id: m.id, user: m.getString("user"), name: nameOf(c, m.getString("user")), role: m.getString("role"), active: m.getBool("active"), email: ROLES[c.role] >= 3 ? email : "", has_pin: !!m.getString("pin_hash") };
  });
  const inv = ROLES[c.role] >= 3 ? $app.findRecordsByFilter("hh_invites", "household = {:h} && used_by = '' && revoked = false", "-created", 50, 0, { h: c.hh.id })
    .map((i) => ({ id: i.id, role: i.getString("role"), display_name: i.getString("display_name"), expires: i.getString("expires") })) : [];
  return { members: list, invites: inv };
}
function hashCode(code) { return $security.sha256("hh-invite:" + code.toUpperCase().replace(/[^A-Z0-9]/g, "")); }
function invite(c) {
  need(c, "owner");
  const b = body(c.e), role = str(b.role);
  if (["housekeeper", "supervisor", "owner"].indexOf(role) < 0) fail(400, "Choose housekeeper, family or admin.");
  const code = $security.randomStringWithAlphabet(10, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
  $app.runInTransaction((tx) => {
    const r = new Record(tx.findCollectionByNameOrId("hh_invites"));
    r.set("household", c.hh.id); r.set("code_hash", hashCode(code)); r.set("role", role); r.set("display_name", str(b.display_name, 80));
    r.set("expires", new Date(Date.now() + 7 * 86400000).toISOString()); r.set("created_by", c.uid); r.set("revoked", false);
    tx.save(r);
    event(tx, c, "member", r.id, "invite_created", "", "", str(b.display_name, 80), { data: { role } });
  });
  return { ok: true, code, expires_days: 7 };
}
function join(c) {
  if (c.hh) fail(409, "You are already in a household.");
  const code = str(body(c.e).code, 40);
  if (!code) fail(400, "Please type the code.");
  let r;
  try { r = $app.findFirstRecordByFilter("hh_invites", "code_hash = {:h}", { h: hashCode(code) }); } catch (err) { fail(400, "This code is not right."); }
  if (r.getBool("revoked") || r.getString("used_by")) fail(400, "This code was already used.");
  if (Date.parse(r.getString("expires").replace(" ", "T")) < Date.now()) fail(400, "This code is too old. Ask for a new one.");
  $app.runInTransaction((tx) => {
    const inv = tx.findRecordById("hh_invites", r.id);
    if (inv.getString("used_by")) fail(400, "This code was already used.");
    inv.set("used_by", c.uid); inv.set("used_at", nowIso()); tx.save(inv);
    const m = new Record(tx.findCollectionByNameOrId("hh_members"));
    m.set("household", inv.getString("household")); m.set("user", c.uid); m.set("role", inv.getString("role"));
    m.set("display_name", inv.getString("display_name") || c.user.getString("name")); m.set("active", true); m.set("created_by", inv.getString("created_by"));
    tx.save(m);
    const hh = tx.findRecordById("hh_households", inv.getString("household"));
    const st = settingsOf(hh);
    if (inv.getString("role") === "housekeeper" && !st.default_assignee) {
      st.default_assignee = c.uid; hh.set("settings", st); tx.save(hh);
      for (const o of tx.findRecordsByFilter("hh_occurrences", "household = {:h} && assigned = '' && status = 'due' && due_date >= {:d}", "", 0, 0, { h: hh.id, d: localParts(nowFor(c.e, hh), hh).date })) { o.set("assigned", c.uid); tx.save(o); }
    }
    c.hh = hh; c.names[c.uid] = m.getString("display_name");
    event(tx, c, "member", m.id, "joined", "", "", "", { data: { role: m.getString("role") } });
  });
  return { ok: true };
}
function memberPost(c, id, what) {
  need(c, "owner");
  const b = body(c.e);
  const m = find(c, "hh_members", id);
  if (m.getString("user") === c.uid && what !== "rename") fail(400, "You cannot change your own owner account here.");
  let out = { ok: true };
  $app.runInTransaction((tx) => {
    const r = tx.findRecordById("hh_members", m.id);
    if (what === "rename") { r.set("display_name", str(b.display_name, 80)); tx.save(r); event(tx, c, "member", r.id, "renamed", "", "", r.getString("display_name")); }
    else if (what === "role") {
      const role = str(b.role); if (["housekeeper", "supervisor", "owner"].indexOf(role) < 0) fail(400, "Bad role.");
      const was = r.getString("role"); r.set("role", role); tx.save(r); event(tx, c, "member", r.id, "role_changed", was, role, "");
    } else if (what === "active") {
      r.set("active", !!b.active); tx.save(r); event(tx, c, "member", r.id, b.active ? "activated" : "deactivated", "", "", "");
    } else if (what === "password") {
      if (r.getString("role") !== "housekeeper") fail(403, "Only a housekeeper account can be reset here. Family members use 'Forgot password'.");
      const u = tx.findRecordById("users", r.getString("user"));
      const pw = $security.randomStringWithAlphabet(4, "abcdefghijkmnpqrstuvwxyz") + "-" + $security.randomStringWithAlphabet(4, "23456789") + "-" + $security.randomStringWithAlphabet(4, "abcdefghijkmnpqrstuvwxyz");
      u.setPassword(pw); tx.save(u);
      event(tx, c, "member", r.id, "password_reset", "", "", "");
      out.password = pw;
    } else if (what === "pin") {
      if (r.getString("role") !== "housekeeper") fail(403, "Only the housekeeper signs in with a PIN.");
      out.pin = setPin(tx, r);
      event(tx, c, "member", r.id, "pin_set", "", "", "");
    } else if (what === "nopin") {
      r.set("pin_hash", ""); tx.save(r); event(tx, c, "member", r.id, "pin_removed", "", "", "");
    } else fail(404, "Unknown action.");
  });
  return out;
}
// ---------------------------------------------------------------- PIN sign-in (housekeeper, no email needed)
const PIN_ONLY = /@pin\.home-tasks\.invalid$/i;
function pinHash(pin) { return $security.hs256(String(pin), "hh-pin-v1:" + ($os.getenv("HH_PIN_SECRET") || "home-tasks")); }
function setPin(tx, m) {
  // 6 random digits, not all the same and not 123456-style, unique among members
  for (let i = 0; i < 50; i++) {
    const pin = $security.randomStringWithAlphabet(6, "0123456789");
    if (/^(\d)\1+$/.test(pin) || "0123456789".indexOf(pin) >= 0 || "9876543210".indexOf(pin) >= 0) continue;
    const hsh = pinHash(pin);
    let taken = null; try { taken = tx.findFirstRecordByFilter("hh_members", "pin_hash = {:p}", { p: hsh }); } catch (err) {}
    if (taken) continue;
    m.set("pin_hash", hsh); tx.save(m);
    return pin;
  }
  fail(500, "Could not make a PIN. Try again.");
}
// failed tries, kept in memory: 5 per phone (address) in 15 minutes, 30 for everyone in one hour
function pinTries(key, ms) {
  const st = $app.store(); const now = Date.now();
  const list = (st.has(key) ? st.get(key) : []).filter((t) => now - t < ms);
  return { list, save: (l) => st.set(key, l) };
}
function pinLogin(e) {
  const ip = "hhpin:" + (e.realIP() || "?");
  const mine = pinTries(ip, 15 * 60000), all = pinTries("hhpin:all", 3600000);
  if (mine.list.length >= 5) fail(429, "Too many wrong PINs. Wait 15 minutes. / Masyadong maraming maling PIN. Maghintay ng 15 minuto.");
  if (all.list.length >= 30) fail(429, "PIN sign-in is paused for one hour. Ask the family. / Nakahinto ang PIN nang isang oras. Magtanong sa pamilya.");
  const pin = String(body(e).pin || "").replace(/\D/g, "");
  let m = null;
  if (/^\d{6}$/.test(pin)) { try { m = $app.findFirstRecordByFilter("hh_members", "pin_hash = {:p} && active = true && role = 'housekeeper'", { p: pinHash(pin) }); } catch (err) {} }
  if (!m) {
    mine.list.push(Date.now()); mine.save(mine.list); all.list.push(Date.now()); all.save(all.list);
    fail(400, "This PIN is not right. / Mali ang PIN.");
  }
  mine.save([]);
  const u = $app.findRecordById("users", m.getString("user"));
  return { token: u.newAuthToken(), record: { id: u.id, email: u.email(), name: u.getString("name"), verified: u.verified() } };
}
function createAccount(c) {
  // The owner makes the housekeeper's account directly (for someone without easy email access).
  need(c, "owner");
  const b = body(c.e);
  const email = str(b.email, 200).toLowerCase(), name = str(b.display_name, 80), pw = String(b.password || "");
  if (!name) fail(400, "Please enter a name.");
  if (email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "Please enter a valid email, or leave it empty.");
    if (pw.length < 8) fail(400, "The password needs at least 8 characters.");
    let exists = null; try { exists = $app.findAuthRecordByEmail("users", email); } catch (err) {}
    if (exists) fail(409, "This email already has an account. Send an invite code instead.");
  }
  let pin = "";
  $app.runInTransaction((tx) => {
    const u = new Record(tx.findCollectionByNameOrId("users"));
    // no email: a made-up address that can never get mail, and a long random password nobody knows; she uses the PIN
    u.setEmail(email || ("hk-" + $security.randomStringWithAlphabet(12, "abcdefghijkmnpqrstuvwxyz23456789") + "@pin.home-tasks.invalid"));
    u.setPassword(email ? pw : $security.randomString(40)); u.set("name", name); u.setVerified(true);
    tx.save(u);
    const m = new Record(tx.findCollectionByNameOrId("hh_members"));
    m.set("household", c.hh.id); m.set("user", u.id); m.set("role", "housekeeper"); m.set("display_name", name); m.set("active", true); m.set("created_by", c.uid);
    tx.save(m);
    pin = setPin(tx, m);
    const hh = tx.findRecordById("hh_households", c.hh.id);
    const st = settingsOf(hh);
    if (!st.default_assignee) {
      st.default_assignee = u.id; hh.set("settings", st); tx.save(hh);
      for (const o of tx.findRecordsByFilter("hh_occurrences", "household = {:h} && assigned = '' && status = 'due' && due_date >= {:d}", "", 0, 0, { h: hh.id, d: c.today })) { o.set("assigned", u.id); tx.save(o); }
    }
    c.names[u.id] = name;
    event(tx, c, "member", m.id, "account_created", "", "", name, { data: { role: "housekeeper", pin_only: !email } });
  });
  return { ok: true, pin };
}
function saveSettings(c) {
  need(c, "owner");
  const b = body(c.e), st = Object.assign({}, c.st);
  const hm = (v) => { v = str(v); if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) fail(400, "Times look like 08:00."); return v; };
  if (b.rest_days !== undefined) st.rest_days = (Array.isArray(b.rest_days) ? b.rest_days : []).map(Number).filter((x) => x >= 0 && x <= 6);
  if (b.week_starts !== undefined) { const w = parseInt(b.week_starts, 10); if (!(w >= 0 && w <= 6) || w === FRIDAY) fail(400, "Bad first day of week."); st.week_starts = w; }
  if (b.cycle_start !== undefined) { parseDay(str(b.cycle_start)); st.cycle_start = str(b.cycle_start); }
  if (b.work_start !== undefined) st.work_start = hm(b.work_start);
  if (b.work_end !== undefined) st.work_end = hm(b.work_end);
  if (st.work_start && st.work_end && st.work_start >= st.work_end) fail(400, "Work end must be after work start.");
  if (b.breaks !== undefined) st.breaks = (Array.isArray(b.breaks) ? b.breaks : []).map((x) => ({ start: hm(x.start), end: hm(x.end) })).filter((x) => x.start && x.end && x.start < x.end);
  for (const k of ["spot_checks_per_week", "max_tasks_per_day", "photo_retention_days"]) if (b[k] !== undefined) {
    const n = parseInt(b[k], 10); if (!(n >= 0 && n <= 1000)) fail(400, "Bad number for " + k); st[k] = n;
  }
  if (b.off_dates !== undefined) st.off_dates = (Array.isArray(b.off_dates) ? b.off_dates : []).map((d) => { parseDay(str(d)); return str(d); });
  if (b.default_assignee !== undefined) { const a = str(b.default_assignee); if (a && !c.names[a]) fail(400, "Unknown person."); st.default_assignee = a; }
  if (b.notify !== undefined && typeof b.notify === "object") st.notify = b.notify;
  if (b.admin_emails !== undefined) st.admin_emails = (Array.isArray(b.admin_emails) ? b.admin_emails : str(b.admin_emails, 2000).split(/[\s,]+/)).map((x) => str(x, 200).toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  if (b.hk_lang !== undefined) { if (["en", "both", "tl"].indexOf(b.hk_lang) < 0) fail(400, "Bad language."); st.hk_lang = b.hk_lang; }
  if (b.meal_servings !== undefined) { const n = parseInt(b.meal_servings, 10); if (!(n >= 1 && n <= 30)) fail(400, "People to cook for: 1 to 30."); st.meal_servings = n; }
  if (b.reminders !== undefined) {
    const times = (Array.isArray(b.reminders.times) ? b.reminders.times : []).map(hm).filter(Boolean).sort();
    st.reminders = { times: times.slice(0, 6), end: hm(b.reminders.end || "") };
  }
  if (st.rest_days.indexOf(FRIDAY) < 0) st.rest_days.push(FRIDAY);
  $app.runInTransaction((tx) => {
    const h = tx.findRecordById("hh_households", c.hh.id);
    const before = settingsOf(h);
    if (b.name !== undefined && str(b.name, 120)) h.set("name", str(b.name, 120));
    h.set("settings", st); tx.save(h);
    // Days that became rest/off days: remove their untouched future routine tasks.
    const fut = tx.findRecordsByFilter("hh_occurrences", "household = {:h} && kind = 'routine' && status = 'due' && due_date > {:d}", "", 0, 0, { h: h.id, d: c.today });
    let removed = 0;
    const changedCal = String(before.week_starts) !== String(st.week_starts) || before.cycle_start !== st.cycle_start;
    for (const o of fut) {
      const d = o.getString("due_date");
      if (!changedCal && isWorking(d, st) && (!o.getString("window_start") || isWorking(o.getString("window_start"), st))) continue;
      if (tx.findRecordsByFilter("hh_events", "subject_id = {:s}", "", 1, 0, { s: o.id }).length) continue;
      tx.delete(o); removed++;
    }
    c.hh = h;
    event(tx, c, "settings", h.id, "settings_changed", "", "", "", { data: { before, after: st, removed_future: removed } });
  });
  return { ok: true, settings: st };
}

// ---------------------------------------------------------------- shopping, food, repairs, vendors
function shopJSON(c, r) {
  return { id: r.id, item: r.getString("item"), quantity: r.getString("quantity"), urgency: r.getString("urgency"), status: r.getString("status"),
    note: r.getString("note"), reply: r.getString("reply"), requested_by: r.getString("requested_by"), requested_name: r.getString("requested_name"),
    has_photo: !!r.getString("photo"), times_asked: r.getInt("times_asked") || 1, created: r.getString("created"), updated: r.getString("updated") };
}
function foodJSON(c, r) {
  return { id: r.id, item: r.getString("item"), issue: r.getString("issue"), note: r.getString("note"), status: r.getString("status"), reply: r.getString("reply"),
    reported_name: r.getString("reported_name"), has_photo: !!r.getString("photo"), created: r.getString("created"), updated: r.getString("updated") };
}
function repairJSON(c, full, r) {
  const st = r.getString("status");
  const o = { id: r.id, room: r.getString("room"), description: r.getString("description"), urgency: r.getString("urgency"), status: st,
    visit_at: r.getString("visit_at"), next_followup_at: r.getString("next_followup_at"), outcome: r.getString("outcome"),
    reported_name: r.getString("reported_name"), has_photo: !!r.getString("photo"), created: r.getString("created"), updated: r.getString("updated"),
    closed_at: r.getString("closed_at"), vendor: null };
  // The housekeeper sees the vendor's number only after the family approved contact.
  const v = r.getString("vendor");
  if (v && (ROLES[c.role] >= 2 || REPAIR_FLOW.indexOf(st) >= 1)) {
    try { const vr = $app.findRecordById("hh_vendors", v); o.vendor = { id: vr.id, name: vr.getString("name"), phone: vr.getString("phone"), trade: vr.getString("trade") }; } catch (err) {}
  }
  return o;
}
function itemKey(s) { return s.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, " ").trim().replace(/s\b/g, ""); }
function shopping(c, id, b2) {
  need(c, "housekeeper");
  if (c.e.request.method === "GET") {
    const list = $app.findRecordsByFilter("hh_shopping", "household = {:h}", "-updated", 300, 0, { h: c.hh.id });
    return { items: list.map((r) => shopJSON(c, r)) };
  }
  const b = body(c.e), cid = str(b.client_id, 80);
  if (clientSeen(c, cid)) return { ok: true, repeat: true };
  let out;
  if (!id) {
    const item = str(b.item, 120); if (!item) fail(400, "Please write what to buy.");
    const key = itemKey(item);
    const dup = $app.findRecordsByFilter("hh_shopping", "household = {:h} && item_key = {:k} && (status = 'requested' || status = 'approved')", "", 1, 0, { h: c.hh.id, k: key });
    $app.runInTransaction((tx) => {
      if (dup.length) {
        const r = tx.findRecordById("hh_shopping", dup[0].id);
        r.set("times_asked", (r.getInt("times_asked") || 1) + 1);
        const urg = { today: 3, soon: 2, normal: 1 };
        if ((urg[str(b.urgency)] || 0) > (urg[r.getString("urgency")] || 0)) r.set("urgency", str(b.urgency));
        if (str(b.quantity)) r.set("quantity", str(b.quantity, 60));
        tx.save(r);
        event(tx, c, "shopping", r.id, "asked_again", r.getString("status"), r.getString("status"), str(b.note, 500), { client_id: cid });
        out = { ok: true, duplicate: true, item: shopJSON(c, r) };
        return;
      }
      const r = new Record(tx.findCollectionByNameOrId("hh_shopping"));
      r.set("household", c.hh.id); r.set("item", item); r.set("item_key", key); r.set("quantity", str(b.quantity, 60));
      r.set("urgency", ["today", "soon", "normal"].indexOf(str(b.urgency)) >= 0 ? str(b.urgency) : "normal");
      r.set("status", "requested"); r.set("note", str(b.note, 500)); r.set("requested_by", c.uid); r.set("requested_name", nameOf(c, c.uid)); r.set("times_asked", 1);
      tx.save(r);
      const p = savePhoto(tx, c, "shopping", r.id); if (p) { r.set("photo", p); tx.save(r); }
      event(tx, c, "shopping", r.id, "requested", "", "requested", str(b.note, 500), { client_id: cid, photo: p });
      if (r.getString("urgency") === "today" && ROLES[c.role] < 2) queueNotice(c, familyIds(c.hh.id), "Needed today: " + item, "Shopping request from " + nameOf(c, c.uid), { tag: "shopping_cart", hash: "#shoplist" });
      out = { ok: true, item: shopJSON(c, r) };
    });
    return out;
  }
  const to = str(b.status);
  $app.runInTransaction((tx) => {
    const r = mine(c, tx.findRecordById("hh_shopping", id));
    const from = r.getString("status");
    if (to === "cancelled") { if (r.getString("requested_by") !== c.uid && ROLES[c.role] < 2) fail(403, "You cannot do this."); }
    else { need(c, "supervisor"); if (["approved", "bought", "not_needed"].indexOf(to) < 0) fail(400, "Unknown status."); }
    if (from === "bought" || from === "not_needed" || from === "cancelled") fail(409, "This request is closed.");
    r.set("status", to); if (b.reply !== undefined) r.set("reply", str(b.reply, 500)); tx.save(r);
    event(tx, c, "shopping", r.id, to, from, to, str(b.reply, 500), { client_id: cid });
    out = { ok: true, item: shopJSON(c, r) };
  });
  return out;
}
function food(c, id) {
  need(c, "housekeeper");
  if (c.e.request.method === "GET") return { items: $app.findRecordsByFilter("hh_food", "household = {:h}", "-created", 300, 0, { h: c.hh.id }).map((r) => foodJSON(c, r)) };
  const b = body(c.e), cid = str(b.client_id, 80);
  if (clientSeen(c, cid)) return { ok: true, repeat: true };
  let out;
  if (!id) {
    const item = str(b.item, 120); if (!item) fail(400, "Please write the food.");
    const issue = ["use_soon", "spoiled", "expired", "meat_leak", "other"].indexOf(str(b.issue)) >= 0 ? str(b.issue) : "use_soon";
    $app.runInTransaction((tx) => {
      const r = new Record(tx.findCollectionByNameOrId("hh_food"));
      r.set("household", c.hh.id); r.set("item", item); r.set("issue", issue); r.set("note", str(b.note, 500)); r.set("status", "open");
      r.set("reported_by", c.uid); r.set("reported_name", nameOf(c, c.uid));
      tx.save(r);
      const p = savePhoto(tx, c, "food", r.id); if (p) { r.set("photo", p); tx.save(r); }
      event(tx, c, "food", r.id, "reported", "", "open", str(b.note, 500), { client_id: cid, photo: p, data: { issue } });
      queueNotice(c, familyIds(c.hh.id), "Food: " + item, ({ use_soon: "Use soon", spoiled: "Bad or spoiled", expired: "Expired", meat_leak: "Meat juice leak", other: "Food problem" })[issue] + (str(b.note) ? ". " + str(b.note, 200) : ""), { priority: issue === "meat_leak" || issue === "spoiled" ? "high" : "default", tag: "warning", hash: "#foodlist" });
      out = { ok: true, item: foodJSON(c, r) };
    });
    return out;
  }
  need(c, "supervisor");
  const to = str(b.status);
  if (["seen", "done"].indexOf(to) < 0) fail(400, "Unknown status.");
  $app.runInTransaction((tx) => {
    const r = mine(c, tx.findRecordById("hh_food", id));
    const from = r.getString("status");
    r.set("status", to); if (b.reply !== undefined) r.set("reply", str(b.reply, 500)); tx.save(r);
    event(tx, c, "food", r.id, to, from, to, str(b.reply, 500), { client_id: cid });
    out = { ok: true, item: foodJSON(c, r) };
  });
  return out;
}
function repairs(c, id) {
  need(c, "housekeeper");
  if (c.e.request.method === "GET") {
    if (id) { const r = find(c, "hh_repairs", id); const j = repairJSON(c, true, r); j.events = eventsFor(c, [r.id]); return j; }
    return { items: $app.findRecordsByFilter("hh_repairs", "household = {:h}", "-created", 300, 0, { h: c.hh.id }).map((r) => repairJSON(c, true, r)) };
  }
  const b = body(c.e), cid = str(b.client_id, 80);
  if (clientSeen(c, cid)) return { ok: true, repeat: true };
  let out;
  if (!id) {
    const desc = str(b.description, 1000); if (!desc) fail(400, "Please say what is wrong.");
    $app.runInTransaction((tx) => {
      const r = new Record(tx.findCollectionByNameOrId("hh_repairs"));
      r.set("household", c.hh.id); r.set("room", str(b.room, 80)); r.set("description", desc);
      r.set("urgency", ["normal", "urgent", "safety"].indexOf(str(b.urgency)) >= 0 ? str(b.urgency) : "normal");
      r.set("status", "reported"); r.set("reported_by", c.uid); r.set("reported_name", nameOf(c, c.uid));
      tx.save(r);
      const p = savePhoto(tx, c, "repair", r.id); if (p) { r.set("photo", p); tx.save(r); }
      event(tx, c, "repair", r.id, "reported", "", "reported", desc, { client_id: cid, photo: p, data: { urgency: r.getString("urgency") } });
      const u = r.getString("urgency");
      queueNotice(c, familyIds(c.hh.id), (u === "safety" ? "DANGER: " : u === "urgent" ? "Urgent: " : "Problem: ") + str(b.room, 80), desc, { priority: u === "safety" ? "urgent" : u === "urgent" ? "high" : "default", tag: u === "safety" ? "rotating_light" : "wrench", hash: "#repair/" + r.id });
      out = { ok: true, item: repairJSON(c, true, r) };
    });
    return out;
  }
  // Steps: approve (family) -> called -> visit_scheduled -> work_done -> closed (family). Also: not_fixed, followup, cancel.
  const step = str(b.step), note = str(b.note, 1000);
  $app.runInTransaction((tx) => {
    const r = mine(c, tx.findRecordById("hh_repairs", id));
    const from = r.getString("status");
    if (from === "closed" || from === "cancelled") fail(409, "This repair is closed.");
    const fam = ROLES[c.role] >= 2;
    let to = from;
    const data = {};
    if (step === "approve") {
      if (!fam) fail(403, "Only the family can approve a call.");
      const v = str(b.vendor);
      if (v) { mine(c, tx.findRecordById("hh_vendors", v)); r.set("vendor", v); }
      r.set("approved_by", c.uid); to = "approved"; data.vendor = v;
      queueNotice(c, [r.getString("reported_by"), c.st.default_assignee].filter((x, i, a) => x && a.indexOf(x) === i), "Repair: you can call now", str(r.getString("room")) + ": " + r.getString("description") + (note ? ". " + note : ""), { toHK: true, tag: "telephone_receiver", hash: "#problems" });
    } else if (step === "called") {
      if (REPAIR_FLOW.indexOf(from) < 1) fail(403, "Wait for the family to say yes before you call.");
      if (b.next_followup_at) { parseDay(str(b.next_followup_at)); r.set("next_followup_at", str(b.next_followup_at)); }
      to = "called"; data.next_followup_at = str(b.next_followup_at);
    } else if (step === "visit") {
      if (REPAIR_FLOW.indexOf(from) < 1) fail(403, "Wait for the family to say yes.");
      const at = str(b.visit_at, 30); if (!at) fail(400, "Choose the visit date.");
      r.set("visit_at", at); r.set("next_followup_at", at.slice(0, 10)); to = "visit_scheduled"; data.visit_at = at;
    } else if (step === "work_done") {
      if (REPAIR_FLOW.indexOf(from) < 1) fail(403, "Wait for the family to say yes.");
      r.set("outcome", note); to = "work_done";
    } else if (step === "not_fixed") {
      if (REPAIR_FLOW.indexOf(from) < 1) fail(409, "Not approved yet.");
      r.set("outcome", note); to = "approved";
      if (b.next_followup_at) { parseDay(str(b.next_followup_at)); r.set("next_followup_at", str(b.next_followup_at)); }
    } else if (step === "followup") {
      if (!fam) fail(403, "You cannot do this.");
      parseDay(str(b.next_followup_at)); r.set("next_followup_at", str(b.next_followup_at)); data.next_followup_at = str(b.next_followup_at);
    } else if (step === "close") {
      if (!fam) fail(403, "Only the family can close a repair.");
      to = "closed"; r.set("closed_at", nowIso()); r.set("next_followup_at", "");
    } else if (step === "cancel") {
      if (!fam) fail(403, "Only the family can cancel a repair.");
      to = "cancelled"; r.set("closed_at", nowIso()); r.set("next_followup_at", "");
    } else if (step === "note") {
      if (!note) fail(400, "Write a note.");
    } else fail(400, "Unknown step.");
    if (b.cost !== undefined && !fam) fail(403, "Only the family can agree a price.");
    if (b.cost !== undefined) data.cost = str(b.cost, 60);
    r.set("status", to); tx.save(r);
    const p = savePhoto(tx, c, "repair", r.id);
    event(tx, c, "repair", r.id, step, from, to, note, { client_id: cid, photo: p, data });
    out = { ok: true, item: repairJSON(c, true, r) };
  });
  return out;
}
function vendors(c, id) {
  need(c, "supervisor");
  if (c.e.request.method === "GET") return { items: $app.findRecordsByFilter("hh_vendors", "household = {:h}", "name", 0, 0, { h: c.hh.id })
    .map((v) => ({ id: v.id, name: v.getString("name"), phone: v.getString("phone"), trade: v.getString("trade"), notes: v.getString("notes"), active: v.getBool("active") })) };
  need(c, "owner");
  const b = body(c.e);
  let out;
  $app.runInTransaction((tx) => {
    const v = id ? mine(c, tx.findRecordById("hh_vendors", id)) : new Record(tx.findCollectionByNameOrId("hh_vendors"));
    if (!id) { v.set("household", c.hh.id); v.set("active", true); }
    for (const k of ["name", "phone", "trade", "notes"]) if (b[k] !== undefined) v.set(k, str(b[k], k === "notes" ? 500 : 120));
    if (b.active !== undefined) v.set("active", !!b.active);
    if (!v.getString("name")) fail(400, "Please enter a name.");
    tx.save(v);
    event(tx, c, "vendor", v.id, id ? "vendor_edited" : "vendor_added", "", "", v.getString("name"));
    out = { ok: true, id: v.id };
  });
  return out;
}

// ---------------------------------------------------------------- end of shift
function shiftJSON(s) { return { id: s.id, date: s.getString("date"), user_name: s.getString("user_name"), note: s.getString("note"), summary: js(s, "summary"), created: s.getString("created") }; }
function shiftSummary(c, date) {
  const d = dayView(c, date);
  const unfinished = d.tasks.concat(d.week_jobs.filter((x) => x.due_date === date)).filter((x) => OPEN[x.status]).map((x) => ({ id: x.id, title: x.title, status: x.status }));
  const food = $app.findRecordsByFilter("hh_food", "household = {:h} && status != 'done'", "-created", 50, 0, { h: c.hh.id }).map((r) => foodJSON(c, r));
  const shop = $app.findRecordsByFilter("hh_shopping", "household = {:h} && (status = 'requested' || status = 'approved')", "-created", 50, 0, { h: c.hh.id }).map((r) => shopJSON(c, r));
  const rep = $app.findRecordsByFilter("hh_repairs", "household = {:h} && status != 'closed' && status != 'cancelled'", "-created", 50, 0, { h: c.hh.id }).map((r) => repairJSON(c, false, r));
  return { date, unfinished, done: d.tasks.filter((x) => !OPEN[x.status]).length, total: d.tasks.length, food, shopping: shop, repairs: rep };
}
function shift(c) {
  need(c, "housekeeper");
  const date = c.today;
  if (c.e.request.method === "GET") {
    if (!isWorking(date, c.st)) return { rest: true, date };
    const sent = $app.findRecordsByFilter("hh_shifts", "household = {:h} && date = {:d} && user = {:u}", "", 1, 0, { h: c.hh.id, d: date, u: c.uid });
    return { date, summary: shiftSummary(c, date), sent: sent.length ? shiftJSON(sent[0]) : null };
  }
  if (c.role !== "housekeeper") fail(403, "Only the housekeeper sends the end-of-day report.");
  if (!isWorking(date, c.st)) fail(409, "Today is your day off. No report today.");
  const b = body(c.e);
  let out;
  $app.runInTransaction((tx) => {
    const ex = tx.findRecordsByFilter("hh_shifts", "household = {:h} && date = {:d} && user = {:u}", "", 1, 0, { h: c.hh.id, d: date, u: c.uid });
    const s = ex.length ? ex[0] : new Record(tx.findCollectionByNameOrId("hh_shifts"));
    s.set("household", c.hh.id); s.set("date", date); s.set("user", c.uid); s.set("user_name", nameOf(c, c.uid));
    s.set("note", str(b.note, 1000)); s.set("summary", shiftSummary(c, date));
    tx.save(s);
    event(tx, c, "shift", s.id, ex.length ? "shift_resent" : "shift_sent", "", "", str(b.note, 1000), { client_id: str(b.client_id, 80) });
    const sm = js(s, "summary") || {};
    queueNotice(c, familyIds(c.hh.id), "End of day report", (sm.unfinished ? sm.unfinished.length : 0) + " jobs not finished." + (str(b.note) ? " Note: " + str(b.note, 300) : ""), { tag: "crescent_moon", hash: "#dash" });
    out = { ok: true, shift: shiftJSON(s) };
  });
  return out;
}

// ---------------------------------------------------------------- photos, audit, spot checks
function photo(c, id) {
  need(c, "housekeeper");
  let p; try { p = mine(c, $app.findRecordById("hh_photos", id)); } catch (err) { fail(404, "This photo was removed (older than the keep time) or does not exist."); }
  if (ROLES[c.role] < 2 && p.getString("created_by") !== c.uid) fail(403, "You cannot see this photo.");
  const fs = $app.newFilesystem();
  try {
    c.e.response.header().set("Cache-Control", "private, max-age=3600");
    fs.serve(c.e.response, c.e.request, p.baseFilesPath() + "/" + p.getString("file"), p.getString("file"));
  } finally { fs.close(); }
  return null;
}
function events(c) {
  need(c, "supervisor");
  const from = q(c.e, "from") || addDays(c.today, -30), to = q(c.e, "to") || c.today;
  parseDay(from); parseDay(to);
  const a = new Date(Date.parse(from + "T00:00:00Z") - offsetMin(c.hh) * 60000).toISOString().replace("T", " ");
  const z = new Date(Date.parse(addDays(to, 1) + "T00:00:00Z") - offsetMin(c.hh) * 60000).toISOString().replace("T", " ");
  const type = q(c.e, "type");
  const list = $app.findRecordsByFilter("hh_events", "household = {:h} && created >= {:a} && created < {:z}" + (type ? " && subject_type = {:t}" : ""), "-created", 2000, 0, { h: c.hh.id, a, z, t: type });
  return { from, to, items: list.map(evJSON) };
}
function spotPick(c) {
  need(c, "supervisor");
  const ws = weekStart(c.today, c.st);
  const tm = tplMap(c.hh.id);
  const pool = occsBetween(c, ws, c.today).filter((o) => o.getString("status") === "done" || o.getString("status") === "corrected").map((o) => occJSON(c, o, tm, false));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  return { items: pool.slice(0, Math.max(1, c.st.spot_checks_per_week || 2)) };
}

// Move or skip every missed task at once (supervisor approval in one step).
function missedBulk(c) {
  need(c, "supervisor");
  const b = body(c.e), what = str(b.action), reason = str(b.reason, 300);
  if (what !== "move" && what !== "skip") fail(400, "Choose move or skip.");
  if (!isWorking(c.today, c.st)) fail(409, "Rest day: nothing to do today.");
  if (what === "skip" && !reason) fail(400, "Please write a reason.");
  const to = nextWorking(c.today, c.st, false);
  const list = $app.findRecordsByFilter("hh_occurrences", "household = {:h} && due_date < {:d} && due_date >= {:a} && moved_to = '' && assigned != '' && (status = 'due' || status = 'help' || status = 'notdone')", "due_date", 0, 0,
    { h: c.hh.id, d: c.today, a: addDays(c.today, -28) });
  let n = 0;
  $app.runInTransaction((tx) => {
    const col = tx.findCollectionByNameOrId("hh_occurrences");
    for (const r of list) {
      const o = tx.findRecordById("hh_occurrences", r.id);
      const cur = o.getString("status");
      if (what === "skip") { o.set("skip_reason", reason); setStatus(tx, c, o, "skipped", "skipped", reason); n++; continue; }
      const m = new Record(col);
      for (const k of ["household", "template", "title", "priority", "assigned"]) m.set(k, o.get(k));
      m.set("steps", js(o, "steps") || []); m.set("kind", "moved"); m.set("due_date", to); m.set("status", "due"); m.set("parent", o.id);
      m.set("created_by", c.uid); m.set("cycle_week", cycleInfo(to, c.st).week);
      tx.save(m);
      o.set("moved_to", m.id); tx.save(o);
      event(tx, c, "task", o.id, "moved", cur, cur, reason, { data: { to: m.id, date: to, bulk: true } });
      event(tx, c, "task", m.id, "created_moved", "", "due", reason, { data: { from: o.id } });
      n++;
    }
  });
  return { ok: true, count: n, date: what === "move" ? to : "" };
}

// ---------------------------------------------------------------- cooking menu
function mealJSON(m) {
  const wd = m.get("weekday") === null ? -1 : m.getInt("weekday");
  return { id: m.id, weekday: m.getString("date") ? null : wd, date: m.getString("date"), meal: m.getString("meal"), recipe_id: m.getInt("recipe_id"),
    recipe_name: m.getString("recipe_name"), recipe: js(m, "recipe") || {}, servings: m.getInt("servings") || 1, note: m.getString("note"),
    active: m.getBool("active"), active_from: m.getString("active_from") };
}
function clearFutureMeal(tx, c, mealId) {
  let n = 0;
  for (const o of tx.findRecordsByFilter("hh_occurrences", "household = {:h} && template = {:t} && kind = 'meal' && status = 'due' && due_date > {:d}", "", 0, 0, { h: c.hh.id, t: "meal_" + mealId, d: c.today })) {
    if (tx.findRecordsByFilter("hh_events", "subject_id = {:s}", "", 1, 0, { s: o.id }).length) continue;
    tx.delete(o); n++;
  }
  // today's copy too, if nobody touched it yet (so a removed or changed meal does not stay on today's list)
  for (const o of tx.findRecordsByFilter("hh_occurrences", "household = {:h} && template = {:t} && kind = 'meal' && status = 'due' && due_date = {:d}", "", 0, 0, { h: c.hh.id, t: "meal_" + mealId, d: c.today })) {
    if (tx.findRecordsByFilter("hh_events", "subject_id = {:s}", "", 1, 0, { s: o.id }).length) continue;
    tx.delete(o); n++;
  }
  return n;
}
function cleanRecipe(r) {
  r = r || {};
  const name = str(r.name, 200); if (!name) fail(400, "Choose a recipe.");
  return { id: parseInt(r.id, 10) || 0, name, cat: str(r.cat, 60), cuisine: str(r.cuisine, 60), time: parseInt(r.time, 10) || 0, equip: str(r.equip, 60),
    ingredients: (Array.isArray(r.ingredients) ? r.ingredients : []).slice(0, 40).map((x) => ({ name: str(x.name, 200), amount: str(x.amount, 120) })).filter((x) => x.name),
    steps: (Array.isArray(r.steps) ? r.steps : []).slice(0, 40).map((x) => str(x, 600)).filter(Boolean),
    allergens: (Array.isArray(r.allergens) ? r.allergens : []).slice(0, 20).map((x) => str(x, 60)), photo: cleanPhoto(r.photo) };
}
// reference picture of the dish, copied from the Dorm Kitchen Atlas photo list (an outside link with its credit)
function cleanPhoto(p) {
  if (!p || typeof p !== "object") return null;
  const url = str(p.url, 1000);
  if (!/^https:\/\/[^\s"'<>]+$/.test(url)) return null;
  const src = str(p.source, 1000);
  return { url, source: /^https:\/\/[^\s"'<>]+$/.test(src) ? src : "", publisher: str(p.publisher, 120), caption: str(p.caption, 200) };
}
// ---------------------------------------------------------------- our own recipes (private, with photos)
function arr(v, max, len) { return (Array.isArray(v) ? v : []).slice(0, max).map((x) => str(x, len)).filter(Boolean); }
function recipeJSON(r) {
  return { id: r.id, house: r.id, name: r.getString("name"), tl_name: r.getString("tl_name"), meal: r.getString("meal"), base: r.getInt("base") || 1, time: r.getInt("time"),
    ingredients: js(r, "ingredients") || [], steps: js(r, "steps") || [], tl_steps: js(r, "tl_steps") || [], note: r.getString("note"), tl_note: r.getString("tl_note"),
    source: r.getString("source"), photos: r.getStringSlice("photos"), active: r.getBool("active") };
}
function houseSnap(c, id) {
  const r = find(c, "hh_recipes", id), j = recipeJSON(r);
  return { id: 0, house: r.id, name: j.name, tl_name: j.tl_name, cat: "Our recipes", cuisine: "", time: j.time, equip: "", base: j.base,
    ingredients: j.ingredients, steps: j.steps, tl_steps: j.tl_steps, note: j.note, tl_note: j.tl_note, allergens: [],
    photo: j.photos.length ? { house: r.id, file: j.photos[0] } : null };
}
function recipesRoute(c, id) {
  need(c, "housekeeper");
  if (c.e.request.method === "GET") {
    const list = $app.findRecordsByFilter("hh_recipes", "household = {:h}" + (ROLES[c.role] >= 2 ? "" : " && active = true"), "meal,name", 0, 0, { h: c.hh.id });
    return { items: list.map(recipeJSON) };
  }
  need(c, "owner");
  const b = body(c.e);
  let files = []; try { files = c.e.findUploadedFiles("photos") || []; } catch (err) { files = []; }
  let out;
  $app.runInTransaction((tx) => {
    let r = null;
    if (id) r = mine(c, tx.findRecordById("hh_recipes", id));
    else {
      const name = str(b.name, 200); if (!name) fail(400, "Type the recipe name.");
      try { r = tx.findFirstRecordByFilter("hh_recipes", "household = {:h} && name = {:n}", { h: c.hh.id, n: name }); } catch (err) { r = null; }
      if (!r) { r = new Record(tx.findCollectionByNameOrId("hh_recipes")); r.set("household", c.hh.id); r.set("created_by", c.uid); r.set("active", true); }
    }
    if (b.active !== undefined) r.set("active", !!b.active);
    if (b.name !== undefined) { const n = str(b.name, 200); if (!n) fail(400, "Type the recipe name."); r.set("name", n); }
    if (b.tl_name !== undefined) r.set("tl_name", str(b.tl_name, 200));
    if (b.meal !== undefined) { if (MEALS.indexOf(str(b.meal)) < 0) fail(400, "Choose breakfast, lunch, dinner or snack."); r.set("meal", str(b.meal)); }
    if (b.base !== undefined) { const n = parseInt(b.base, 10); r.set("base", n >= 1 && n <= 30 ? n : 1); }
    if (b.time !== undefined) r.set("time", Math.max(0, Math.min(600, parseInt(b.time, 10) || 0)));
    if (b.ingredients !== undefined) r.set("ingredients", (Array.isArray(b.ingredients) ? b.ingredients : []).slice(0, 40)
      .map((x) => ({ name: str(x && x.name, 200), amount: str(x && x.amount, 120), tl: str(x && x.tl, 200) })).filter((x) => x.name));
    if (b.steps !== undefined) r.set("steps", arr(b.steps, 40, 600));
    if (b.tl_steps !== undefined) r.set("tl_steps", (Array.isArray(b.tl_steps) ? b.tl_steps : []).slice(0, 40).map((x) => str(x, 600)));
    if (b.note !== undefined) r.set("note", str(b.note, 3000));
    if (b.tl_note !== undefined) r.set("tl_note", str(b.tl_note, 3000));
    if (b.source !== undefined) r.set("source", str(b.source, 300));
    if (files.length) r.set("photos", files.slice(0, 12)); // new photos replace the old ones
    if (!r.getString("name")) fail(400, "Type the recipe name.");
    if (MEALS.indexOf(r.getString("meal")) < 0) r.set("meal", "Lunch");
    const isNew = !r.id;
    tx.save(r);
    event(tx, c, "recipe", r.id, isNew ? "recipe_added" : "recipe_changed", "", "", r.getString("name"), { data: { photos: r.getStringSlice("photos").length } });
    out = { ok: true, item: recipeJSON(r) };
  });
  return out;
}
function recipePhoto(c, id) {
  need(c, "housekeeper");
  const r = find(c, "hh_recipes", id), f = q(c.e, "f");
  if (r.getStringSlice("photos").indexOf(f) < 0) fail(404, "Photo not found.");
  const fs = $app.newFilesystem();
  try {
    c.e.response.header().set("Cache-Control", "private, max-age=86400");
    fs.serve(c.e.response, c.e.request, r.baseFilesPath() + "/" + f, f);
  } finally { fs.close(); }
  return null;
}
function mealsRoute(c, id) {
  need(c, "housekeeper");
  if (c.e.request.method === "GET") {
    const list = $app.findRecordsByFilter("hh_meals", "household = {:h}" + (ROLES[c.role] >= 2 ? "" : " && active = true"), "created", 0, 0, { h: c.hh.id });
    return { items: list.map(mealJSON), servings: c.st.meal_servings || 4 };
  }
  need(c, "supervisor");
  const b = body(c.e);
  let out;
  $app.runInTransaction((tx) => {
    if (!id) {
      const meal = str(b.meal); if (MEALS.indexOf(meal) < 0) fail(400, "Choose breakfast, lunch, dinner or snack.");
      const date = str(b.date);
      let wd = -1;
      if (date) { parseDay(date); if (!isWorking(date, c.st)) fail(400, dow(date) === FRIDAY ? "Friday is a rest day. Choose another day." : "That day is not a working day."); if (date < c.today) fail(400, "Choose today or a later day."); }
      else { wd = parseInt(b.weekday, 10); if (!(wd >= 0 && wd <= 6)) fail(400, "Choose a day."); if (c.st.rest_days.indexOf(wd) >= 0) fail(400, wd === FRIDAY ? "Friday is a rest day. Choose another day." : "That is a rest day."); }
      const rec = b.recipe && b.recipe.house ? houseSnap(c, str(b.recipe.house, 40)) : cleanRecipe(b.recipe);
      const m = new Record(tx.findCollectionByNameOrId("hh_meals"));
      m.set("household", c.hh.id); m.set("weekday", date ? -1 : wd); m.set("date", date); m.set("meal", meal);
      m.set("recipe_id", rec.id); m.set("recipe_name", rec.name); m.set("recipe", rec);
      const sv = parseInt(b.servings, 10); m.set("servings", sv >= 1 && sv <= 30 ? sv : (c.st.meal_servings || 4));
      m.set("note", str(b.note, 500)); m.set("active", true); m.set("active_from", c.today); m.set("created_by", c.uid);
      tx.save(m);
      event(tx, c, "meal", m.id, "meal_added", "", "", rec.name, { data: { meal, weekday: wd, date } });
      out = { ok: true, item: mealJSON(m) };
      return;
    }
    const m = mine(c, tx.findRecordById("hh_meals", id));
    const before = mealJSON(m);
    if (b.active !== undefined) m.set("active", !!b.active);
    if (b.servings !== undefined) { const sv = parseInt(b.servings, 10); if (!(sv >= 1 && sv <= 30)) fail(400, "People: 1 to 30."); m.set("servings", sv); }
    if (b.note !== undefined) m.set("note", str(b.note, 500));
    if (b.recipe !== undefined) { const rec = b.recipe && b.recipe.house ? houseSnap(c, str(b.recipe.house, 40)) : cleanRecipe(b.recipe); m.set("recipe_id", rec.id); m.set("recipe_name", rec.name); m.set("recipe", rec); }
    m.set("active_from", c.today);
    tx.save(m);
    const removed = clearFutureMeal(tx, c, m.id);
    event(tx, c, "meal", m.id, m.getBool("active") ? "meal_changed" : "meal_removed", "", "", m.getString("recipe_name"), { data: { before, after: mealJSON(m), removed_future: removed } });
    out = { ok: true, item: mealJSON(m) };
  });
  return out;
}

// ---------------------------------------------------------------- phone alerts (ntfy app pop-ups and/or email)
const NTFY = () => (str($os.getenv("HH_NTFY_URL")) || "https://ntfy.sh").replace(/\/$/, "");
const APP_URL = "https://wajdizaghouani.com/sites/household/";
const ascii = (t) => String(t || "").replace(/[^\x20-\x7E]/g, "").slice(0, 120);
function familyIds(hhId) { return $app.findRecordsByFilter("hh_members", "household = {:h} && active = true && (role = 'owner' || role = 'supervisor')", "", 0, 0, { h: hhId }).map((m) => m.getString("user")); }
function sendAlert(hh, uids, title, msg, opt) {
  opt = opt || {};
  const st = settingsOf(hh), A = st.alerts || {};
  let sent = 0;
  for (const uid of uids) {
    const a = A[uid]; if (!a) continue;
    if (a.topic) {
      try {
        const r = $http.send({ url: NTFY() + "/" + a.topic, method: "POST", body: String(msg).slice(0, 1000), timeout: 6,
          headers: { "Title": ascii(title), "Priority": opt.priority || "default", "Tags": opt.tag || "house", "Click": APP_URL + (opt.hash || "") } });
        if (r.statusCode < 300) sent++;
      } catch (err) { console.log("hh alert ntfy: " + err); }
    }
    if (a.email) {
      try {
        const u = $app.findRecordById("users", uid);
        const m = new MailerMessage({ from: { address: $app.settings().meta.senderAddress, name: "Home Tasks" }, to: [{ address: u.email() }], subject: title,
          html: "<p>" + String(msg).replace(/[&<>]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[x])) + "</p><p><a href=\"" + APP_URL + "\">Open Home Tasks</a></p>" });
        $app.newMailClient().send(m); sent++;
      } catch (err) { console.log("hh alert email: " + err); }
    }
  }
  return sent;
}
// Housekeeper alerts respect rest days, work hours and breaks. Family alerts go any time.
const HK_TL = { "Please clean again": "Pakilinis ulit", "The family answered": "Sumagot ang pamilya", "New job today": "Bagong trabaho ngayon", "Repair: you can call now": "Pagkumpuni: puwede ka nang tumawag" };
function queueNotice(c, toUids, title, msg, opt) {
  if (opt && opt.toHK && c.st && c.st.hk_lang !== "en" && HK_TL[title]) msg = msg + "\n(" + HK_TL[title] + ")"; (c.notices = c.notices || []).push({ to: toUids, title, msg, opt: opt || {} }); }
function flushNotices(c) {
  if (!c.notices || !c.hh) return;
  for (const n of c.notices) {
    let to = n.to.filter((u) => u && u !== c.uid);
    if (n.opt.toHK) {
      const now = localParts(nowFor(c.e, c.hh), c.hh);
      if (!isWorking(now.date, c.st) || inBreakOrOff(now.hm, c.st)) continue;
    }
    if (to.length) sendAlert(c.hh, to, n.title, n.msg, n.opt);
  }
  c.notices = [];
}
function alertsRoute(c, b2) {
  need(c, "housekeeper");
  const A = c.st.alerts || {}, mineA = A[c.uid] || { topic: "", email: false };
  const view = (a) => ({ on: !!a.topic, email: !!a.email, topic: a.topic || "", subscribe_url: a.topic ? NTFY() + "/" + a.topic : "" });
  if (c.e.request.method === "GET") return view(mineA);
  if (b2 === "test") {
    const n = sendAlert(c.hh, [c.uid], "Home Tasks test", "This is a test. Alerts work on this phone.", { tag: "white_check_mark" });
    return { ok: true, sent: n };
  }
  const b = body(c.e);
  let out;
  $app.runInTransaction((tx) => {
    const h = tx.findRecordById("hh_households", c.hh.id);
    const st = settingsOf(h); st.alerts = st.alerts || {};
    const a = st.alerts[c.uid] || { topic: "", email: false };
    if (b.on !== undefined) a.topic = b.on ? (a.topic || "hh-" + $security.randomStringWithAlphabet(22, "abcdefghijkmnpqrstuvwxyz23456789")) : "";
    if (b.email !== undefined) a.email = !!b.email;
    if (a.topic || a.email) st.alerts[c.uid] = a; else delete st.alerts[c.uid];
    h.set("settings", st); tx.save(h);
    c.hh = h; c.st = st;
    out = Object.assign({ ok: true }, view(a));
  });
  return out;
}
// Reminder run (every 5 minutes): "jobs left" at the set times, and "send End of day" at the end time.
function remindRun(app, nowMs) {
  let total = 0;
  for (const hh of app.findRecordsByFilter("hh_households", "id != ''", "", 0, 0)) {
    try {
      const st = settingsOf(hh), now = localParts(nowMs, hh), rem = st.reminders || {};
      const hk = st.default_assignee;
      if (!hk || !isWorking(now.date, st) || inBreakOrOff(now.hm, st)) continue;
      const due = (t) => t && now.hm >= t && now.hm < addMin(t, 10);
      const sentMark = st._sent && st._sent.date === now.date ? st._sent : { date: now.date, keys: [] };
      const todo = [];
      for (const t of rem.times || []) if (due(t) && sentMark.keys.indexOf("left" + t) < 0) todo.push({ key: "left" + t, kind: "left" });
      if (due(rem.end) && sentMark.keys.indexOf("end") < 0) todo.push({ key: "end", kind: "end" });
      if (!todo.length) continue;
      const open = app.findRecordsByFilter("hh_occurrences", "household = {:h} && due_date = {:d} && window_start = '' && moved_to = '' && (status = 'due' || status = 'notdone') && (assigned = {:u} || assigned = '')", "", 0, 0, { h: hh.id, d: now.date, u: hk });
      const shift = app.findRecordsByFilter("hh_shifts", "household = {:h} && date = {:d}", "", 1, 0, { h: hh.id, d: now.date });
      for (const x of todo) {
        sentMark.keys.push(x.key);
        const tlOn = st.hk_lang !== "en";
        if (x.kind === "left" && open.length) { sendAlert(hh, [hk], "Jobs left today: " + open.length, "You have " + open.length + " jobs left today. Open Home Tasks to see them." + (tlOn ? "\nMay " + open.length + " trabaho ka pang natitira ngayon. Buksan ang Home Tasks para makita." : ""), { tag: "clipboard" }); total++; }
        if (x.kind === "end" && !shift.length) { sendAlert(hh, [hk], "Before you finish", (open.length ? open.length + " jobs are not reported. " : "") + "Open End of day and press Send." + (tlOn ? "\n" + (open.length ? open.length + " trabaho ang hindi pa naiulat. " : "") + "Buksan ang End of day at pindutin ang Send." : ""), { tag: "crescent_moon" }); total++; }
      }
      const h2 = app.findRecordById("hh_households", hh.id), st2 = settingsOf(h2);
      st2._sent = sentMark; h2.set("settings", st2); app.save(h2);
    } catch (err) { console.log("hh remind: " + err); }
  }
  return total;
}
function addMin(t, n) { const p = t.split(":"); let m = (+p[0]) * 60 + (+p[1]) + n; if (m > 1439) m = 1439; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); }

// ---------------------------------------------------------------- nightly job
function nightly(app) {
  for (const hh of app.findRecordsByFilter("hh_households", "id != ''", "", 0, 0)) {
    const st = settingsOf(hh), today = localParts(Date.now(), hh).date;
    try { generate(hh, st, today, addDays(today, 8), today); } catch (err) { console.log("hh generate: " + err); }
    const keep = st.photo_retention_days;
    if (keep > 0) {
      const cut = new Date(Date.now() - keep * 86400000).toISOString().replace("T", " ");
      for (const p of app.findRecordsByFilter("hh_photos", "household = {:h} && created < {:c}", "", 500, 0, { h: hh.id, c: cut })) {
        try { app.delete(p); } catch (err) { console.log("hh photo delete: " + err); }
      }
    }
  }
}

// ---------------------------------------------------------------- router
function dispatch(e, method) {
  try { return route(e, method); }
  catch (err) { if (err && err.hh) return e.json(err.hh.status, err.hh.body); throw err; }
}
function route(e, method) {
  const a = e.request.pathValue("a"), id = e.request.pathValue("id") || "", b2 = e.request.pathValue("b") || "";
  if (a === "pin") { if (method !== "POST") fail(405, "POST only"); return e.json(200, pinLogin(e)); }
  const c = ctx(e);
  let out;
  const G = method === "GET";
  switch (a) {
    case "me": out = me(c); break;
    case "setup": if (G) fail(405, "POST only"); out = setup(c); break;
    case "join": if (G) fail(405, "POST only"); out = join(c); break;
    case "joinadmin": if (G) fail(405, "POST only"); out = joinAdmin(c); break;
    case "import": need(c, "owner"); out = importSeed(c); break;
    case "today": need(c, "housekeeper"); { const d = q(e, "date") || c.today; parseDay(d); if (ROLES[c.role] < 2 && (d < addDays(c.today, -6) || d > addDays(c.today, 6))) fail(403, "You can see this week only."); out = dayView(c, d); } break;
    case "week": need(c, "housekeeper"); { const d = q(e, "date") || c.today; parseDay(d); if (ROLES[c.role] < 2 && Math.abs(daysBetween(c.today, d)) > 7) fail(403, "You can see this week only."); out = weekView(c, d); } break;
    case "range": out = rangeView(c, q(e, "from"), q(e, "to")); break;
    case "dashboard": out = dashboard(c); break;
    case "mine": out = mineView(c); break;
    case "occ":
      if (G) out = taskDetail(c, id);
      else if (!b2) out = taskAction(c, id);
      else if (b2 === "verify") out = verify(c, id);
      else out = supervise(c, id, b2);
      break;
    case "jobs": out = addJob(c); break;
    case "templates":
      if (G) { need(c, "supervisor"); out = id ? templateHistory(c, id) : { items: templatesOf(c.hh.id, false).map(tplJSON) }; }
      else out = templatesPost(c, id);
      break;
    case "rules": out = rules(c); break;
    case "members": if (G || !id) { if (!G && !id) out = createAccount(c); else out = members(c); } else out = memberPost(c, id, b2); break;
    case "invites": if (G) out = members(c); else out = invite(c); break;
    case "settings": if (G) { need(c, "supervisor"); out = { settings: c.st, name: c.hh.getString("name") }; } else out = saveSettings(c); break;
    case "shopping": out = shopping(c, id); break;
    case "food": out = food(c, id); break;
    case "repairs": out = repairs(c, id); break;
    case "vendors": out = vendors(c, id); break;
    case "shift": out = shift(c); break;
    case "photo": photo(c, id); return;
    case "events": out = events(c); break;
    case "spotcheck": out = spotPick(c); break;
    case "missed": if (G) fail(405, "POST only"); out = missedBulk(c); break;
    case "meals": out = mealsRoute(c, id); break;
    case "recipes": out = recipesRoute(c, id); break;
    case "rphoto": recipePhoto(c, id); return;
    case "alerts": out = alertsRoute(c, id); break;
    case "_remindnow": if ($os.getenv("HH_TEST_MODE") !== "1") fail(404, "Unknown address."); out = { sent: remindRun($app, nowFor(e, null)) }; break;
    default: fail(404, "Unknown address.");
  }
  try { flushNotices(c); } catch (err) { console.log("hh notices: " + err); }
  return e.json(200, out);
}

module.exports = { dispatch, nightly, remindRun, _t: { addDays, dow, weekStart, cycleInfo, isWorking, nextWorking } };
