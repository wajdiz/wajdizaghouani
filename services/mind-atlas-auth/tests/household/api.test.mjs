// API acceptance tests for the household app (spec section 13). Run with run.sh.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { API, call, status, makeUser, at, SEED, DOW, addDays } from "./helpers.mjs";

// Fake ntfy server: records the pop-up alerts the app would send to phones.
const PUSHED = [];
const ntfy = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { PUSHED.push({ topic: req.url.slice(1), title: req.headers.title, body: b, priority: req.headers.priority }); res.end("{}"); }); }).listen(8099, "127.0.0.1");
ntfy.unref();
const pushedTo = (topic) => PUSHED.filter((p) => p.topic === topic);

// Calendar used by the tests (Asia/Qatar):
// setup Sun 2026-12-13 = Week 1. Fri 18 Dec is the rest day. Weeks 2-4 start 20 Dec, 27 Dec, 3 Jan.
const SUN = "2026-12-13", MON = "2026-12-14", TUE = "2026-12-15", THU = "2026-12-17", FRI = "2026-12-18", SAT = "2026-12-19";
const now = (d, hm = "10:00") => ({ now: at(`${d} ${hm}`) });
const S = {}; // shared state

test("setup: owner creates the household and imports V18", async () => {
  S.owner = await makeUser("owner@test.local", "Wajdi");
  S.hk = await makeUser("maid@test.local", "Maria");
  S.fam = await makeUser("family@test.local", "Sara");
  S.hk2 = await makeUser("helper@test.local", "Helper");
  S.out = await makeUser("outsider@test.local", "Outsider");
  S.owner2 = await makeUser("other@test.local", "Other owner");
  S.unver = await makeUser("owner3@test.local", "Unverified", false);

  assert.equal(await status(S.out.token, "POST", "/api/hh/setup", { name: "x" }, now(SUN)), 403, "only listed owner emails can create a household");
  assert.equal(await status(S.unver.token, "POST", "/api/hh/setup", { name: "x" }, now(SUN)), 403, "owner email must be verified");
  assert.equal(await status(null, "GET", "/api/hh/me"), 401, "no access without sign-in");

  await call(S.owner.token, "POST", "/api/hh/setup", { name: "Our home", display_name: "Wajdi" }, now(SUN, "09:00"));
  const me = await call(S.owner.token, "GET", "/api/hh/me", undefined, now(SUN));
  assert.equal(me.role, "owner");
  assert.equal(me.household.start_date, SUN);
  assert.deepEqual(me.settings.rest_days, [5]);

  const r1 = await call(S.owner.token, "POST", "/api/hh/import", { seed: SEED }, now(SUN));
  assert.equal(r1.added, 57);
  const t1 = (await call(S.owner.token, "GET", "/api/hh/templates", undefined, now(SUN))).items.find((x) => x.code === "task_001");
  assert.ok(t1.tl.title && t1.tl.steps.length === t1.steps.length, "Tagalog imported with each task");
  const r2 = await call(S.owner.token, "POST", "/api/hh/import", { seed: SEED }, now(SUN));
  assert.equal(r2.added, 0, "import is idempotent");
  assert.equal(r2.kept, 57);

  // invite housekeeper and family; code works once
  const inv = await call(S.owner.token, "POST", "/api/hh/invites", { role: "housekeeper", display_name: "Maria" }, now(SUN));
  assert.equal(await status(S.hk.token, "POST", "/api/hh/join", { code: "WRONGCODE1" }, now(SUN)), 400);
  await call(S.hk.token, "POST", "/api/hh/join", { code: inv.code.toLowerCase() }, now(SUN));
  assert.equal(await status(S.out.token, "POST", "/api/hh/join", { code: inv.code }, now(SUN)), 400, "invite is single use");
  const inv2 = await call(S.owner.token, "POST", "/api/hh/invites", { role: "supervisor", display_name: "Sara" }, now(SUN));
  await call(S.fam.token, "POST", "/api/hh/join", { code: inv2.code }, now(SUN));
  const inv3 = await call(S.owner.token, "POST", "/api/hh/invites", { role: "housekeeper", display_name: "Helper" }, now(SUN));
  await call(S.hk2.token, "POST", "/api/hh/join", { code: inv3.code }, now(SUN));
  assert.equal(await status(S.hk.token, "POST", "/api/hh/invites", { role: "supervisor" }, now(SUN)), 403, "housekeeper cannot invite");
  assert.equal(await status(S.fam.token, "POST", "/api/hh/settings", { work_start: "07:00" }, now(SUN)), 403, "only the owner changes settings");

  const hm = await call(S.hk.token, "GET", "/api/hh/me", undefined, now(SUN));
  assert.equal(hm.role, "housekeeper");
  assert.equal(hm.settings.default_assignee, S.hk.id, "first housekeeper becomes the default assignee");

  // second, separate household for isolation tests
  await call(S.owner2.token, "POST", "/api/hh/setup", { name: "Other home" }, now(SUN));
  await call(S.owner2.token, "POST", "/api/hh/import", { seed: SEED }, now(SUN));
});

test("AT1: Friday never gets routine tasks, reminders, reports or overdue flags", async () => {
  const r = await call(S.owner.token, "GET", `/api/hh/range?from=${SUN}&to=${addDays(SUN, 27)}`, undefined, now(SUN));
  assert.ok(r.items.length > 600);
  assert.equal(r.items.filter((x) => DOW(x.due_date) === 5 || (x.window_start && DOW(x.window_start) === 5)).length, 0, "no task on any Friday");
  const fri = await call(S.hk.token, "GET", `/api/hh/today?date=${FRI}`, undefined, now(FRI));
  assert.equal(fri.working, false);
  assert.equal(fri.rest, "friday");
  assert.equal(fri.tasks.length + fri.week_jobs.length, 0);
  assert.equal(await status(S.hk.token, "POST", "/api/hh/shift", { note: "x" }, now(FRI, "17:00")), 409, "no report on Friday");
  const shiftGet = await call(S.hk.token, "GET", "/api/hh/shift", undefined, now(FRI));
  assert.equal(shiftGet.rest, true);
  // Thursday work left undone: no overdue flags on Friday, they show again on Saturday
  const thu = await call(S.hk.token, "GET", `/api/hh/today?date=${THU}`, undefined, now(THU));
  const dashFri = await call(S.owner.token, "GET", "/api/hh/dashboard", undefined, now(FRI));
  assert.equal(dashFri.alerts_paused, true);
  assert.equal(dashFri.overdue.length, 0);
  assert.equal(dashFri.due_today.length, 0);
  const dashSat = await call(S.owner.token, "GET", "/api/hh/dashboard", undefined, now(SAT));
  assert.ok(dashSat.overdue.some((x) => x.due_date === THU), "missed Thursday work is visible again on Saturday");
  assert.equal(dashSat.proposed_move_to, "2026-12-20", "proposed reschedule skips Friday");
  // cannot put work on Friday
  const task = thu.tasks[0];
  assert.equal(await status(S.owner.token, "POST", `/api/hh/occ/${task.id}/move`, { date: FRI }, now(THU)), 400);
  assert.equal(await status(S.owner.token, "POST", "/api/hh/jobs", { title: "Extra", date: FRI }, now(THU)), 400);
  assert.equal(await status(S.owner.token, "POST", "/api/hh/templates", { title: "Fri job", frequency: "weekly", weekday: 5 }, now(THU)), 400);
  // default move from Thursday goes to Saturday
  const mv = await call(S.owner.token, "POST", `/api/hh/occ/${task.id}/move`, {}, now(THU, "18:00"));
  const moved = await call(S.owner.token, "GET", `/api/hh/occ/${mv.moved}`, undefined, now(THU));
  assert.equal(moved.due_date, SAT);
  // owner cannot remove Friday from rest days
  const st = await call(S.owner.token, "POST", "/api/hh/settings", { rest_days: [] }, now(SUN));
  assert.deepEqual(st.settings.rest_days, [5]);
});

test("AT2: all V18 tasks import with correct categories and schedules", async () => {
  const cat = JSON.parse(fs.readFileSync(process.env.HH_CATALOG, "utf8"));
  const t = await call(S.owner.token, "GET", "/api/hh/templates", undefined, now(SUN));
  assert.equal(t.items.length, 57);
  const byCode = Object.fromEntries(t.items.map((x) => [x.code, x]));
  const DAYS = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Saturday: 6 };
  for (const c of cat) {
    const x = byCode[c.id];
    assert.ok(x, "missing " + c.id);
    assert.equal(x.source_text, c.title, "original wording kept for " + c.id);
    assert.equal(x.category, c.category);
    assert.equal(x.frequency, c.frequency);
    if (c.frequency === "weekly") assert.equal(x.weekday, DAYS[c.day], c.id);
    if (c.frequency === "monthly") assert.equal(x.week_of_month, Number(c.day.split(" ")[1]), c.id);
    assert.ok(x.steps.length >= 2, "simple steps for " + c.id);
  }
  // display on the right days
  for (const [d, wd] of [[SAT, 6], [SUN, 0], [MON, 1], [TUE, 2], ["2026-12-16", 3], [THU, 4]]) {
    const day = await call(S.hk.token, "GET", `/api/hh/today?date=${d}`, undefined, now(d));
    const weekly = cat.filter((c) => c.frequency === "weekly" && DAYS[c.day] === wd).map((c) => c.id).sort();
    assert.deepEqual(day.tasks.filter((x) => x.frequency === "weekly" && x.kind === "routine").map((x) => x.code).sort(), weekly, "weekly jobs on " + d);
    assert.equal(day.tasks.filter((x) => x.frequency === "daily" && x.kind === "routine").length, d === THU ? 25 : 26, "daily jobs on " + d);
  }
  // monthly Week 1-4 labels
  for (const [ws, w] of [[SUN, 1], ["2026-12-20", 2], ["2026-12-27", 3], ["2027-01-03", 4]]) {
    const wk = await call(S.owner.token, "GET", `/api/hh/week?date=${ws}`, undefined, now(SUN));
    assert.equal(wk.cycle_week, w);
    const monthly = cat.filter((c) => c.day === "WEEK " + w).map((c) => c.id).sort();
    assert.deepEqual(wk.week_jobs.filter((x) => x.frequency === "monthly").map((x) => x.code).sort(), monthly, "week " + w);
    assert.equal(wk.week_jobs.filter((x) => x.frequency === "weekly_any").length, 1);
    assert.equal(wk.days.find((d) => d.weekday === "Friday").tasks.length, 0);
  }
  const wk4 = await call(S.owner.token, "GET", `/api/hh/week?date=2027-01-03`, undefined, now(SUN));
  assert.equal(wk4.week_jobs.filter((x) => x.frequency === "every_3_months").length, 3);
  assert.equal(wk4.week_jobs.filter((x) => x.frequency === "every_6_months").length, 2);
  const rules = await call(S.hk.token, "GET", "/api/hh/rules", undefined, now(SUN));
  assert.ok(rules.rules.some((r) => r.doc === "06"), "food safety rules visible to housekeeper");
  assert.ok(!rules.rules.some((r) => r.family_only), "family-only sheets hidden from housekeeper");
});

test("AT3 (API part) + AT4: Done in one request; verification keeps the staff record", async () => {
  const day = await call(S.hk.token, "GET", `/api/hh/today?date=${MON}`, undefined, now(MON));
  const t = day.tasks.find((x) => x.code === "task_008");
  const r = await call(S.hk.token, "POST", `/api/hh/occ/${t.id}`, { action: "done", note: "All clean", client_id: "c-1" }, now(MON, "11:05"));
  assert.equal(r.task.status, "done");
  assert.equal(r.task.done_by, S.hk.id);
  const before = r.task;
  // housekeeper cannot verify
  assert.equal(await status(S.hk.token, "POST", `/api/hh/occ/${t.id}/verify`, { result: "ok" }, now(MON)), 403);
  const v = await call(S.fam.token, "POST", `/api/hh/occ/${t.id}/verify`, { result: "ok", note: "Looks good" }, now(MON, "15:00"));
  assert.equal(v.task.status, "verified_ok");
  assert.equal(v.task.verify_result, "ok");
  for (const k of ["done_by", "done_at", "done_note", "done_name"]) assert.equal(v.task[k], before[k], "staff record unchanged: " + k);
  const d = await call(S.owner.token, "GET", `/api/hh/occ/${t.id}`, undefined, now(MON));
  assert.deepEqual(d.events.map((e) => e.action), ["done", "verified_ok"]);
  assert.equal(d.events[0].actor, S.hk.id);
  assert.equal(d.events[1].actor, S.fam.id);
  assert.equal(await status(S.fam.token, "POST", `/api/hh/occ/${t.id}/verify`, { result: "redo" }, now(MON)), 409, "cannot verify twice");
});

test("AT5: Redo creates a correction task and keeps history", async () => {
  const day = await call(S.hk.token, "GET", `/api/hh/today?date=${MON}`, undefined, now(MON));
  const t = day.tasks.find((x) => x.code === "task_010");
  await call(S.hk.token, "POST", `/api/hh/occ/${t.id}`, { action: "done", client_id: "c-2" }, now(MON, "12:00"));
  await call(S.owner.token, "POST", "/api/hh/settings", { work_start: "07:00", work_end: "19:00", breaks: [{ start: "13:00", end: "14:00" }] }, now(MON));
  const v = await call(S.fam.token, "POST", `/api/hh/occ/${t.id}/verify`, { result: "redo", note: "Under the sofa is dusty" }, now(MON, "20:00"));
  assert.equal(v.task.status, "redo");
  assert.equal(v.task.done_by, S.hk.id, "original Done kept");
  const f = v.followup;
  assert.equal(f.kind, "redo");
  assert.equal(f.parent, t.id);
  assert.equal(f.assigned, S.hk.id);
  assert.equal(f.due_date, TUE, "after work hours -> next working day");
  assert.ok(f.steps[0].includes("Under the sofa"));
  const tue = await call(S.hk.token, "GET", `/api/hh/today?date=${TUE}`, undefined, now(TUE));
  assert.equal(tue.tasks[0].id, f.id, "correction shows first on Today");
  const dash = await call(S.owner.token, "GET", "/api/hh/dashboard", undefined, now(TUE));
  assert.ok(dash.needs_reclean.some((x) => x.id === f.id));
  const done = await call(S.hk.token, "POST", `/api/hh/occ/${f.id}`, { action: "done", client_id: "c-3" }, now(TUE, "09:00"));
  assert.equal(done.task.status, "corrected");
  const parent = await call(S.owner.token, "GET", `/api/hh/occ/${t.id}`, undefined, now(TUE));
  assert.equal(parent.status, "corrected");
  const acts = parent.events.map((e) => `${e.subject_id === t.id ? "orig" : "fix"}:${e.action}:${e.actor_name}`);
  assert.deepEqual(acts, ["orig:done:Maria", "orig:redo:Sara", "fix:created_redo:Sara", "fix:done:Maria", "orig:corrected:Maria"]);
  // redo on Thursday evening goes to Saturday, never Friday
  const thuT = (await call(S.hk.token, "GET", `/api/hh/today?date=${THU}`, undefined, now(THU))).tasks.find((x) => x.code === "task_012");
  await call(S.hk.token, "POST", `/api/hh/occ/${thuT.id}`, { action: "done", client_id: "c-4" }, now(THU, "10:00"));
  const v2 = await call(S.fam.token, "POST", `/api/hh/occ/${thuT.id}/verify`, { result: "redo" }, now(THU, "19:30"));
  assert.equal(v2.followup.due_date, SAT);
});

test("AT6: food alerts and shopping requests reach the supervisor dashboard", async () => {
  await call(S.hk.token, "POST", "/api/hh/food", { item: "Bananas", issue: "use_soon", note: "Very ripe", client_id: "f-1" }, now(TUE));
  await call(S.hk.token, "POST", "/api/hh/food", { item: "Yogurt", issue: "expired", client_id: "f-2" }, now(TUE));
  const s1 = await call(S.hk.token, "POST", "/api/hh/shopping", { item: "Dish soap", quantity: "2", urgency: "soon", client_id: "s-1" }, now(TUE));
  const s2 = await call(S.hk.token, "POST", "/api/hh/shopping", { item: "dish  soaps", urgency: "today", client_id: "s-2" }, now(TUE));
  assert.equal(s2.duplicate, true, "duplicate request is merged");
  assert.equal(s2.item.id, s1.item.id);
  assert.equal(s2.item.urgency, "today");
  assert.equal(s2.item.times_asked, 2);
  const dash = await call(S.fam.token, "GET", "/api/hh/dashboard", undefined, now(TUE));
  assert.ok(dash.food.some((x) => x.item === "Bananas" && x.issue === "use_soon"));
  assert.ok(dash.food.some((x) => x.item === "Yogurt"));
  assert.equal(dash.shopping.filter((x) => x.item === "Dish soap").length, 1);
  assert.equal(await status(S.hk.token, "POST", `/api/hh/shopping/${s1.item.id}`, { status: "approved" }, now(TUE)), 403, "housekeeper cannot approve");
  await call(S.fam.token, "POST", `/api/hh/shopping/${s1.item.id}`, { status: "approved" }, now(TUE));
  const b = await call(S.fam.token, "POST", `/api/hh/shopping/${s1.item.id}`, { status: "bought" }, now(TUE));
  assert.equal(b.item.status, "bought");
  const s3 = await call(S.hk.token, "POST", "/api/hh/shopping", { item: "Dish soap", client_id: "s-3" }, now(TUE));
  assert.ok(!s3.duplicate, "after it is bought, a new request is allowed");
  const f = (await call(S.fam.token, "GET", "/api/hh/food", undefined, now(TUE))).items.find((x) => x.item === "Yogurt");
  const fr = await call(S.fam.token, "POST", `/api/hh/food/${f.id}`, { status: "done", reply: "Throw it away" }, now(TUE));
  assert.equal(fr.item.reply, "Throw it away");
  // event times are the real server clock (UTC), not the test clock
  const real = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const ev = await call(S.owner.token, "GET", `/api/hh/events?from=${addDays(real, -1)}&to=${addDays(real, 1)}&type=shopping`, undefined, now(TUE));
  assert.ok(ev.items.length >= 5, "shopping history kept");
});

test("AT7: repair is reported, authorized, called, followed up and closed", async () => {
  const v = await call(S.owner.token, "POST", "/api/hh/vendors", { name: "Ali Plumbing", phone: "+97455550000", trade: "Plumber" }, now(TUE));
  assert.equal(await status(S.hk.token, "POST", "/api/hh/vendors", { name: "X" }, now(TUE)), 403);
  const r = await call(S.hk.token, "POST", "/api/hh/repairs", { room: "Kitchen", description: "Sink drips", urgency: "normal", client_id: "r-1" }, now(TUE));
  const id = r.item.id;
  assert.equal(r.item.status, "reported");
  assert.equal(r.item.vendor, null);
  let dash = await call(S.fam.token, "GET", "/api/hh/dashboard", undefined, now(TUE));
  assert.ok(dash.repairs_action.includes(id), "awaiting family action");
  assert.equal(await status(S.hk.token, "POST", `/api/hh/repairs/${id}`, { step: "called" }, now(TUE)), 403, "cannot call before approval");
  assert.equal(await status(S.hk.token, "POST", `/api/hh/repairs/${id}`, { step: "approve" }, now(TUE)), 403, "housekeeper cannot approve");
  await call(S.fam.token, "POST", `/api/hh/repairs/${id}`, { step: "approve", vendor: v.id, note: "Call Ali" }, now(TUE));
  const seen = await call(S.hk.token, "GET", `/api/hh/repairs/${id}`, undefined, now(TUE));
  assert.equal(seen.vendor.phone, "+97455550000", "number visible after approval");
  assert.equal(await status(S.hk.token, "POST", `/api/hh/repairs/${id}`, { step: "note", note: "ok", cost: "200" }, now(TUE)), 403, "housekeeper cannot agree a price");
  await call(S.hk.token, "POST", `/api/hh/repairs/${id}`, { step: "called", note: "He will come Thursday", next_followup_at: THU, client_id: "r-2" }, now(TUE));
  await call(S.hk.token, "POST", `/api/hh/repairs/${id}`, { step: "visit", visit_at: THU + " 10:00", client_id: "r-3" }, now(TUE));
  dash = await call(S.fam.token, "GET", "/api/hh/dashboard", undefined, now(THU));
  assert.ok(dash.repairs_action.includes(id), "follow-up date reached");
  await call(S.hk.token, "POST", `/api/hh/repairs/${id}`, { step: "work_done", note: "Fixed, no drip", client_id: "r-4" }, now(THU));
  assert.equal(await status(S.hk.token, "POST", `/api/hh/repairs/${id}`, { step: "close" }, now(THU)), 403, "only family closes");
  const c = await call(S.fam.token, "POST", `/api/hh/repairs/${id}`, { step: "close", note: "Checked" }, now(THU));
  assert.equal(c.item.status, "closed");
  const full = await call(S.fam.token, "GET", `/api/hh/repairs/${id}`, undefined, now(THU));
  assert.deepEqual(full.events.map((e) => e.to), ["reported", "approved", "called", "visit_scheduled", "work_done", "closed"]);
  assert.equal(await status(S.hk.token, "POST", `/api/hh/repairs/${id}`, { step: "note", note: "x" }, now(THU)), 409, "closed stays closed");
});

test("AT8: nobody else can complete a task without permission; households are isolated", async () => {
  const day = await call(S.hk.token, "GET", `/api/hh/today?date=${TUE}`, undefined, now(TUE));
  const t = day.tasks.find((x) => x.code === "task_013");
  assert.equal(await status(S.fam.token, "POST", `/api/hh/occ/${t.id}`, { action: "done" }, now(TUE)), 403, "family member");
  assert.equal(await status(S.owner.token, "POST", `/api/hh/occ/${t.id}`, { action: "done" }, now(TUE)), 403, "owner");
  assert.equal(await status(S.hk2.token, "POST", `/api/hh/occ/${t.id}`, { action: "done" }, now(TUE)), 403, "other housekeeper");
  assert.equal(await status(S.out.token, "POST", `/api/hh/occ/${t.id}`, { action: "done" }, now(TUE)), 403, "non-member");
  assert.equal(await status(S.owner2.token, "POST", `/api/hh/occ/${t.id}`, { action: "done" }, now(TUE)), 404, "other household");
  assert.equal(await status(S.owner2.token, "GET", `/api/hh/occ/${t.id}`, undefined, now(TUE)), 404);
  assert.equal(await status(S.owner2.token, "POST", `/api/hh/occ/${t.id}/verify`, { result: "ok" }, now(TUE)), 404);
  const other = await call(S.owner2.token, "GET", "/api/hh/dashboard", undefined, now(TUE));
  assert.equal(other.food.length + other.shopping.length + other.repairs.length, 0, "no data leaks between households");
  // direct collection access is closed
  assert.equal(await status(S.hk.token, "GET", "/api/collections/hh_occurrences/records"), 403);
  assert.ok([403, 404].includes(await status(S.hk.token, "PATCH", `/api/collections/hh_occurrences/records/${t.id}`, { status: "done" })));
  const ev = (await call(S.owner.token, "GET", `/api/hh/occ/${day.tasks[0].id}`, undefined, now(TUE)));
  assert.ok(ev);
  // after reassigning to the second housekeeper (permission), she can report it
  await call(S.owner.token, "POST", `/api/hh/occ/${t.id}/assign`, { user: S.hk2.id }, now(TUE));
  assert.equal(await status(S.hk.token, "POST", `/api/hh/occ/${t.id}`, { action: "done" }, now(TUE)), 403);
  const ok = await call(S.hk2.token, "POST", `/api/hh/occ/${t.id}`, { action: "done", client_id: "h2-1" }, now(TUE));
  assert.equal(ok.task.done_by, S.hk2.id);
  // supervisors cannot verify their own work; events cannot be edited even by the admin
  const st = (await import("./helpers.mjs")).superToken;
  const evs = await call(await st(), "GET", "/api/collections/hh_events/records?perPage=1");
  assert.equal(await status(await st(), "PATCH", `/api/collections/hh_events/records/${evs.items[0].id}`, { note: "changed" }), 400);
  assert.equal(await status(await st(), "DELETE", `/api/collections/hh_events/records/${evs.items[0].id}`), 400);
});

test("Need help, Not done, missed work and reschedule approval", async () => {
  const day = await call(S.hk.token, "GET", `/api/hh/today?date=${TUE}`, undefined, now(TUE));
  const a = day.tasks.find((x) => x.code === "task_022"), b = day.tasks.find((x) => x.code === "task_027" || x.code === "task_030");
  await call(S.hk.token, "POST", `/api/hh/occ/${a.id}`, { action: "help", reason: "unclear", note: "How much food?", client_id: "h-1" }, now(TUE, "11:00"));
  let dash = await call(S.fam.token, "GET", "/api/hh/dashboard", undefined, now(TUE));
  assert.ok(dash.needs_help.some((x) => x.id === a.id));
  const rep = await call(S.fam.token, "POST", `/api/hh/occ/${a.id}/reply`, { note: "One spoon only" }, now(TUE, "11:30"));
  assert.equal(rep.task.status, "due");
  assert.equal(rep.task.help_reply, "One spoon only");
  await call(S.hk.token, "POST", `/api/hh/occ/${b.id}`, { action: "notdone", reason: "no_time", note: "Not enough time", client_id: "n-1" }, now(TUE, "18:00"));
  dash = await call(S.fam.token, "GET", "/api/hh/dashboard", undefined, now("2026-12-16"));
  const missed = dash.overdue.find((x) => x.id === b.id);
  assert.ok(missed, "not-done task is visible as missed");
  const mv = await call(S.fam.token, "POST", `/api/hh/occ/${b.id}/move`, {}, now("2026-12-16"));
  const m = await call(S.fam.token, "GET", `/api/hh/occ/${mv.moved}`, undefined, now("2026-12-16"));
  assert.equal(m.due_date, THU);
  const orig = await call(S.fam.token, "GET", `/api/hh/occ/${b.id}`, undefined, now("2026-12-16"));
  assert.equal(orig.status, "notdone", "original record keeps its status");
  assert.equal(orig.moved_to, mv.moved);
  dash = await call(S.fam.token, "GET", "/api/hh/dashboard", undefined, now("2026-12-16"));
  assert.ok(!dash.overdue.some((x) => x.id === b.id), "moved task leaves the missed list");
  // skip needs a reason
  const c = day.tasks.find((x) => x.code === "task_023");
  assert.equal(await status(S.fam.token, "POST", `/api/hh/occ/${c.id}/skip`, {}, now(TUE)), 400);
  const sk = await call(S.fam.token, "POST", `/api/hh/occ/${c.id}/skip`, { reason: "Rain" }, now(TUE));
  assert.equal(sk.task.status, "skipped");
  // undo own report
  const d = day.tasks.find((x) => x.code === "task_024");
  await call(S.hk.token, "POST", `/api/hh/occ/${d.id}`, { action: "done", client_id: "u-1" }, now(TUE));
  const u = await call(S.hk.token, "POST", `/api/hh/occ/${d.id}`, { action: "undo", client_id: "u-2" }, now(TUE));
  assert.equal(u.task.status, "due");
  // future task cannot be reported early
  const thu = await call(S.hk.token, "GET", `/api/hh/today?date=${THU}`, undefined, now(TUE));
  assert.equal(await status(S.hk.token, "POST", `/api/hh/occ/${thu.tasks[1].id}`, { action: "done" }, now(TUE)), 409);
});

test("AT9 + AT10 (API part): retries are safe and do not double-count", async () => {
  const day = await call(S.hk.token, "GET", `/api/hh/today?date=${TUE}`, undefined, now(TUE));
  const t = day.tasks.find((x) => x.code === "task_014");
  const body = { action: "done", client_id: "retry-1" };
  const [x, y] = await Promise.all([
    call(S.hk.token, "POST", `/api/hh/occ/${t.id}`, body, Object.assign(now(TUE), { raw: true })),
    call(S.hk.token, "POST", `/api/hh/occ/${t.id}`, body, Object.assign(now(TUE), { raw: true })),
  ]);
  assert.ok([x.status, y.status].includes(200));
  const again = await call(S.hk.token, "POST", `/api/hh/occ/${t.id}`, body, now(TUE));
  assert.equal(again.repeat, true, "a resent action is recognised");
  const d = await call(S.owner.token, "GET", `/api/hh/occ/${t.id}`, undefined, now(TUE));
  assert.equal(d.events.filter((e) => e.action === "done").length, 1, "only one Done event");
  assert.equal(await status(S.hk.token, "POST", `/api/hh/occ/${t.id}`, { action: "done", client_id: "retry-2" }, now(TUE)), 409, "second device sees: already done");
  S.persist = t.id;
});

test("AT11: Week 1-4 and cycle progress show correct totals and incomplete tasks", async () => {
  const r = await call(S.owner.token, "GET", `/api/hh/range?from=${SUN}&to=2027-01-09`, undefined, now("2026-12-16"));
  const tpl = await call(S.owner.token, "GET", "/api/hh/templates", undefined, now(SUN));
  const n = (f) => tpl.items.filter((x) => x.frequency === f).length;
  const base = 6 * n("daily") + n("weekly") + n("weekly_any");
  const expect = [base + 3, base + 3, base + 3, base + 4 + n("every_3_months") + n("every_6_months")];
  // extras, moved and redo tasks made by earlier tests are counted on top of the plan
  const plan = r.items.filter((x) => x.kind === "routine");
  for (let i = 0; i < 4; i++) {
    const ws = addDays(SUN, 7 * i);
    const count = plan.filter((x) => x.due_date >= ws && x.due_date <= addDays(ws, 6)).length;
    assert.equal(count, expect[i], "routine tasks in week " + (i + 1));
    assert.equal(r.weeks[i].cycle_week, i + 1);
  }
  const w1 = r.weeks[0].summary;
  assert.equal(w1.total, r.items.filter((x) => x.kind !== "redo" && x.due_date <= SAT).length);
  const finished = r.items.filter((x) => x.kind !== "redo" && x.due_date <= SAT && !x.moved_to && ["done", "verified_ok", "corrected"].includes(x.status)).length;
  assert.equal(w1.finished, finished);
  const missed = r.items.filter((x) => x.kind !== "redo" && x.due_date <= SAT && x.missed && !x.moved_to).length;
  assert.equal(w1.missed, missed);
  assert.ok(w1.missed >= 70, "Sunday to Tuesday unfinished work counted as missed (about 3 x 26)");
  assert.ok(r.weeks[0].incomplete.length >= w1.missed);
  assert.equal(r.summary.total, r.items.filter((x) => x.kind !== "redo").length);
});

test("AT13: family adds a new weekly task without code changes; edits keep source wording and versions", async () => {
  const add = await call(S.fam.token, "POST", "/api/hh/templates", { title: "Water the plants", frequency: "weekly", weekday: 2, steps: "Fill the can.\nWater each plant.", category: "Weekly chores", area: "Outside" }, now("2026-12-16"));
  assert.equal(add.template.version, 1);
  const nextTue = "2026-12-22";
  const d = await call(S.hk.token, "GET", `/api/hh/today?date=${nextTue}`, undefined, now("2026-12-20"));
  const t = d.tasks.find((x) => x.template === add.template.id);
  assert.ok(t, "new weekly task appears on Tuesday");
  assert.deepEqual(t.steps, ["Fill the can.", "Water each plant."]);
  const past = await call(S.owner.token, "GET", `/api/hh/today?date=${TUE}`, undefined, now("2026-12-16"));
  assert.ok(!past.tasks.some((x) => x.template === add.template.id), "not created in the past");
  assert.equal(await status(S.hk.token, "POST", "/api/hh/templates", { title: "x", frequency: "daily" }, now(TUE)), 403, "housekeeper cannot edit tasks");
  // edit a V18 task: original wording stays, version history grows, schedule change moves future copies
  const all = await call(S.fam.token, "GET", "/api/hh/templates", undefined, now(SUN));
  const v18 = all.items.find((x) => x.code === "task_037");
  const ed = await call(S.fam.token, "POST", `/api/hh/templates/${v18.id}`, { title: "Wipe TV and remotes", weekday: 4, source_text: "HACKED", reason: "Wednesday is busy" }, now("2026-12-16"));
  assert.equal(ed.template.source_text, v18.source_text, "original V18 wording cannot be changed");
  assert.equal(ed.template.version, 2);
  const h = await call(S.fam.token, "GET", `/api/hh/templates/${v18.id}`, undefined, now("2026-12-16"));
  assert.equal(h.versions.length, 2);
  assert.equal(h.versions[1].snapshot.weekday, 3);
  const wed = await call(S.owner.token, "GET", `/api/hh/today?date=2026-12-23`, undefined, now("2026-12-16"));
  assert.ok(!wed.tasks.some((x) => x.code === "task_037"), "removed from future Wednesdays");
  const thu = await call(S.owner.token, "GET", `/api/hh/today?date=2026-12-24`, undefined, now("2026-12-16"));
  assert.ok(thu.tasks.some((x) => x.code === "task_037"), "now on Thursdays");
});

test("Extra jobs respect a daily workload limit", async () => {
  await call(S.owner.token, "POST", "/api/hh/settings", { max_tasks_per_day: 28 }, now("2026-12-16"));
  const r = await call(S.fam.token, "POST", "/api/hh/jobs", { title: "Clean the balcony glass", date: "2026-12-26", priority: "high" }, Object.assign(now("2026-12-16"), { raw: true }));
  assert.equal(r.status, 409, "warns before making an impossible day");
  assert.equal(r.body.data.warning, "workload");
  const f = await call(S.fam.token, "POST", "/api/hh/jobs", { title: "Clean the balcony glass", date: "2026-12-26", priority: "high", force: true }, now("2026-12-16"));
  assert.equal(f.task.kind, "extra");
  assert.equal(f.task.assigned, S.hk.id);
  await call(S.owner.token, "POST", "/api/hh/settings", { max_tasks_per_day: 35 }, now("2026-12-16"));
});

test("Photos: optional, private to the household, served only through the API", async () => {
  const day = await call(S.hk.token, "GET", `/api/hh/today?date=${TUE}`, undefined, now(TUE));
  const t = day.tasks.find((x) => x.code === "task_019");
  const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
  const fd = new FormData();
  fd.set("action", "done"); fd.set("client_id", "p-1"); fd.set("note", "photo");
  fd.set("photo", new Blob([png], { type: "image/png" }), "fridge.png");
  const r = await call(S.hk.token, "POST", `/api/hh/occ/${t.id}`, fd, now(TUE));
  assert.equal(r.task.has_photo, true);
  const ev = (await call(S.fam.token, "GET", `/api/hh/occ/${t.id}`, undefined, now(TUE))).events.find((e) => e.action === "done");
  assert.ok(ev.photo);
  const ok = await call(S.fam.token, "GET", `/api/hh/photo/${ev.photo}`, undefined, { raw: true });
  assert.equal(ok.status, 200);
  assert.equal(await status(S.hk2.token, "GET", `/api/hh/photo/${ev.photo}`), 403, "another housekeeper cannot see it");
  assert.equal(await status(S.owner2.token, "GET", `/api/hh/photo/${ev.photo}`), 404, "other household cannot see it");
  assert.equal(await status(null, "GET", `/api/hh/photo/${ev.photo}`), 401);
});

test("End-of-day report and spot checks", async () => {
  const sh = await call(S.hk.token, "GET", "/api/hh/shift", undefined, now(TUE, "18:30"));
  assert.ok(sh.summary.unfinished.length > 0);
  assert.ok(sh.summary.food.length > 0);
  const sent = await call(S.hk.token, "POST", "/api/hh/shift", { note: "Iron is slow", client_id: "sh-1" }, now(TUE, "18:40"));
  assert.equal(sent.shift.date, TUE);
  assert.equal(await status(S.fam.token, "POST", "/api/hh/shift", {}, now(TUE)), 403);
  const dash = await call(S.fam.token, "GET", "/api/hh/dashboard", undefined, now(TUE, "19:00"));
  assert.equal(dash.last_shift.note, "Iron is slow");
  assert.equal(dash.spot_checks.target, 2);
  assert.ok(dash.spot_checks.done >= 2, "verifications this week counted as spot checks");
  const pick = await call(S.fam.token, "GET", "/api/hh/spotcheck", undefined, now(TUE));
  assert.ok(pick.items.length >= 1 && pick.items.length <= 2);
  const mine = await call(S.hk.token, "GET", "/api/hh/mine", undefined, now(TUE));
  assert.ok(mine.items.some((x) => x.verify_result === "ok"), "housekeeper sees family checks on her work");
});

test("Owner account tools: create housekeeper account and reset its password", async () => {
  assert.equal(await status(S.fam.token, "POST", "/api/hh/members", { email: "x@test.local", password: "12345678", display_name: "X" }, now(TUE)), 403);
  const m = await call(S.owner.token, "GET", "/api/hh/members", undefined, now(TUE));
  const hk = m.members.find((x) => x.user === S.hk.id);
  assert.equal(await status(S.owner.token, "POST", `/api/hh/members/${m.members.find((x) => x.user === S.fam.id).id}/password`, {}, now(TUE)), 403, "family passwords are not reset here");
  const r = await call(S.owner.token, "POST", `/api/hh/members/${hk.id}/password`, {}, now(TUE));
  assert.match(r.password, /^[a-z]{4}-\d{4}-[a-z]{4}$/);
  const { login } = await import("./helpers.mjs");
  const again = await login("maid@test.local", r.password);
  assert.ok(again.token);
  S.hk.token = again.token;
  S.hk.pw = r.password;
});

test("Admins: listed email joins as admin; invites can make admins; bulk move of missed jobs", async () => {
  const wife = await makeUser("wife@test.local", "Wife");
  const pre = await call(wife.token, "GET", "/api/hh/me", undefined, now(TUE));
  assert.equal(pre.member, false);
  assert.equal(pre.can_join_admin, true);
  assert.equal(await status(S.out.token, "POST", "/api/hh/joinadmin", {}, now(TUE)), 403, "not on the list");
  await call(wife.token, "POST", "/api/hh/joinadmin", { display_name: "Wife" }, now(TUE));
  const w = await call(wife.token, "GET", "/api/hh/me", undefined, now(TUE));
  assert.equal(w.role, "owner");
  assert.equal(w.household.id, (await call(S.owner.token, "GET", "/api/hh/me", undefined, now(TUE))).household.id, "joins the existing household");
  const inv = await call(w.token || wife.token, "POST", "/api/hh/invites", { role: "owner" }, now(TUE));
  const extra = await makeUser("admin2@test.local", "Second admin");
  await call(extra.token, "POST", "/api/hh/join", { code: inv.code }, now(TUE));
  assert.equal((await call(extra.token, "GET", "/api/hh/me", undefined, now(TUE))).role, "owner");
  // bulk move: every missed job goes to the next working day, never Friday
  const day = "2026-12-14"; // Monday: Sunday 13 Dec jobs are missed -> moved to Tuesday 15 Dec
  const before = await call(S.owner.token, "GET", "/api/hh/dashboard", undefined, now(day));
  assert.ok(before.overdue.length > 20);
  assert.ok(before.overdue.every((x) => x.assigned), "only assigned jobs count as missed");
  assert.equal(await status(S.hk.token, "POST", "/api/hh/missed", { action: "move" }, now(day)), 403);
  const r = await call(wife.token, "POST", "/api/hh/missed", { action: "move" }, now(day));
  assert.equal(r.date, "2026-12-15");
  assert.equal(r.count, before.overdue.length);
  const after = await call(S.owner.token, "GET", "/api/hh/dashboard", undefined, now(day));
  assert.equal(after.overdue.length, 0);
  assert.equal(await status(S.owner.token, "POST", "/api/hh/missed", { action: "skip" }, now(day)), 400, "skip needs a reason");
  assert.equal(await status(S.owner.token, "POST", "/api/hh/missed", { action: "move" }, now("2026-12-18")), 409, "nothing on Friday");
});

test("Cooking menu: plan a recipe for a weekday or one date; it becomes a cooking job with ingredients", async () => {
  const recipe = { id: 1, name: "Harissa tuna wrap", cat: "Wraps", time: 5, equip: "No cook", ingredients: [{ name: "Tortilla wrap", amount: "1 large" }, { name: "Tuna", amount: "100 g" }], steps: ["Drain the tuna.", "Fill and roll the wrap."], allergens: ["fish"], photo: { url: "https://example.org/wrap.jpg", source: "https://example.org/", publisher: "Example", caption: "Wrap" } };
  assert.equal(await status(S.hk.token, "POST", "/api/hh/meals", { meal: "Dinner", weekday: 1, recipe }, now(SUN)), 403, "housekeeper cannot plan meals");
  assert.equal(await status(S.owner.token, "POST", "/api/hh/meals", { meal: "Dinner", weekday: 5, recipe }, now(SUN)), 400, "no cooking on Friday");
  const m = await call(S.owner.token, "POST", "/api/hh/meals", { meal: "Dinner", weekday: 1, recipe, servings: 4, note: "Less chilli" }, now("2026-12-27"));
  const one = await call(S.owner.token, "POST", "/api/hh/meals", { meal: "Breakfast", date: "2026-12-29", recipe: Object.assign({}, recipe, { id: 2, name: "Oat porridge" }) }, now("2026-12-27"));
  const mon = await call(S.hk.token, "GET", "/api/hh/today?date=2026-12-28", undefined, now("2026-12-28"));
  const cook = mon.tasks.find((x) => x.frequency === "meal");
  assert.equal(cook.title, "Dinner: Harissa tuna wrap");
  assert.equal(cook.cook.servings, 4);
  assert.equal(cook.cook.ingredients.length, 2);
  assert.deepEqual(cook.steps, recipe.steps);
  assert.ok(cook.safety.some((x) => /74 C/.test(x)), "cooking safety rules shown");
  assert.ok(cook.tl && cook.tl.safety.length === cook.safety.length && /^Hapunan: /.test(cook.tl.title), "cooking safety and title also in Tagalog");
  assert.equal(cook.cook.photo.url, "https://example.org/wrap.jpg", "dish photo kept for the cooking job");
  const bad = await call(S.owner.token, "POST", "/api/hh/meals", { meal: "Lunch", date: "2026-12-30", recipe: Object.assign({}, recipe, { id: 3, name: "Bad link", photo: { url: "javascript:alert(1)" } }) }, now("2026-12-27"));
  assert.equal(bad.item.recipe.photo, null, "only https photo links are kept");
  await call(S.owner.token, "POST", "/api/hh/meals/" + bad.item.id, { active: false }, now("2026-12-27"));
  const tue = await call(S.hk.token, "GET", "/api/hh/today?date=2026-12-29", undefined, now("2026-12-28"));
  assert.ok(tue.tasks.some((x) => x.title === "Breakfast: Oat porridge"));
  assert.ok(!tue.tasks.some((x) => x.title.startsWith("Dinner")), "weekly meal only on its day");
  const r = await call(S.hk.token, "POST", `/api/hh/occ/${cook.id}`, { action: "done", client_id: "meal-1" }, now("2026-12-28", "19:00"));
  assert.equal(r.task.status, "done");
  // remove the weekly meal: future copies go, done history stays
  await call(S.owner.token, "POST", "/api/hh/meals/" + m.item.id, { active: false }, now("2026-12-30"));
  const nextMon = await call(S.hk.token, "GET", "/api/hh/today?date=2027-01-04", undefined, now("2027-01-03"));
  assert.ok(!nextMon.tasks.some((x) => x.frequency === "meal"), "removed meal is not planned again");
  const old = await call(S.owner.token, "GET", "/api/hh/occ/" + cook.id, undefined, now("2027-01-03"));
  assert.equal(old.status, "done", "history kept");
  const list = await call(S.hk.token, "GET", "/api/hh/meals", undefined, now("2027-01-03"));
  assert.ok(list.items.every((x) => x.active), "housekeeper sees only the active menu");
  assert.ok(list.items.some((x) => x.id === one.item.id));
});

test("Phone alerts: housekeeper reminders and family alerts, never on Friday or in breaks", async () => {
  const hkA = await call(S.hk.token, "POST", "/api/hh/alerts", { on: true }, now(SUN));
  assert.ok(hkA.topic.startsWith("hh-") && hkA.subscribe_url.endsWith(hkA.topic));
  const famA = await call(S.fam.token, "POST", "/api/hh/alerts", { on: true }, now(SUN));
  await call(S.hk.token, "POST", "/api/hh/alerts/test", {}, now(SUN));
  assert.equal(pushedTo(hkA.topic).at(-1).title, "Home Tasks test");
  // reminder times (work 07:00-19:00, break 13:00-14:00 set earlier)
  await call(S.owner.token, "POST", "/api/hh/settings", { reminders: { times: ["11:00", "13:30"], end: "18:30" } }, now(SUN));
  const day = "2027-01-05"; // Tuesday
  await call(S.hk.token, "GET", `/api/hh/today?date=${day}`, undefined, now(day, "08:00"));
  let n0 = pushedTo(hkA.topic).length;
  await call(S.owner.token, "POST", "/api/hh/_remindnow", {}, now(day, "11:02"));
  assert.equal(pushedTo(hkA.topic).length, n0 + 1, "11:00 reminder sent");
  assert.match(pushedTo(hkA.topic).at(-1).title, /^Jobs left today: \d+/);
  await call(S.owner.token, "POST", "/api/hh/_remindnow", {}, now(day, "11:06"));
  assert.equal(pushedTo(hkA.topic).length, n0 + 1, "sent once only");
  await call(S.owner.token, "POST", "/api/hh/_remindnow", {}, now(day, "13:31"));
  assert.equal(pushedTo(hkA.topic).length, n0 + 1, "no reminder during the break");
  await call(S.owner.token, "POST", "/api/hh/_remindnow", {}, now(day, "18:31"));
  assert.equal(pushedTo(hkA.topic).at(-1).title, "Before you finish");
  n0 = pushedTo(hkA.topic).length;
  await call(S.owner.token, "POST", "/api/hh/_remindnow", {}, now("2027-01-08", "11:01"));
  assert.equal(pushedTo(hkA.topic).length, n0, "nothing on Friday");
  // instant: help -> family; answer -> housekeeper
  const t = (await call(S.hk.token, "GET", `/api/hh/today?date=${day}`, undefined, now(day, "10:00"))).tasks.find((x) => x.status === "due");
  const f0 = pushedTo(famA.topic).length;
  await call(S.hk.token, "POST", `/api/hh/occ/${t.id}`, { action: "help", note: "No soap", client_id: "al-1" }, now(day, "10:00"));
  assert.equal(pushedTo(famA.topic).length, f0 + 1);
  assert.match(pushedTo(famA.topic).at(-1).body, /No soap/);
  assert.equal(pushedTo(famA.topic).at(-1).priority, "high");
  await call(S.fam.token, "POST", `/api/hh/occ/${t.id}/reply`, { note: "Use the blue bottle" }, now(day, "10:10"));
  assert.equal(pushedTo(hkA.topic).at(-1).title, "The family answered");
  // answer during her break: not pushed to her
  const t2 = (await call(S.hk.token, "GET", `/api/hh/today?date=${day}`, undefined, now(day, "10:00"))).tasks.filter((x) => x.status === "due")[1];
  await call(S.hk.token, "POST", `/api/hh/occ/${t2.id}`, { action: "help", client_id: "al-2" }, now(day, "12:50"));
  n0 = pushedTo(hkA.topic).length;
  await call(S.fam.token, "POST", `/api/hh/occ/${t2.id}/reply`, { note: "Later" }, now(day, "13:20"));
  assert.equal(pushedTo(hkA.topic).length, n0, "no alert to her during the break");
  // danger report -> urgent family alert
  await call(S.hk.token, "POST", "/api/hh/repairs", { room: "Kitchen", description: "Smell of gas", urgency: "safety", client_id: "al-3" }, now(day, "15:00"));
  assert.equal(pushedTo(famA.topic).at(-1).priority, "urgent");
  // turning alerts off
  const off = await call(S.hk.token, "POST", "/api/hh/alerts", { on: false }, now(day));
  assert.equal(off.on, false);
});

test("Admin list in settings lets a new admin join without a code", async () => {
  const u = await makeUser("cousin@test.local", "Cousin");
  assert.equal((await call(u.token, "GET", "/api/hh/me", undefined, now(TUE))).can_join_admin, false);
  assert.equal(await status(S.fam.token, "POST", "/api/hh/settings", { admin_emails: ["cousin@test.local"] }, now(TUE)), 403);
  await call(S.owner.token, "POST", "/api/hh/settings", { admin_emails: "cousin@test.local, bad-email" }, now(TUE));
  const me2 = await call(u.token, "GET", "/api/hh/me", undefined, now(TUE));
  assert.equal(me2.can_join_admin, true);
  await call(u.token, "POST", "/api/hh/joinadmin", {}, now(TUE));
  assert.equal((await call(u.token, "GET", "/api/hh/me", undefined, now(TUE))).role, "owner");
});

test("Our recipes: owner adds a private recipe with photos; it becomes a cooking job with Tagalog and portions", async () => {
  const JPG = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDOooor5s+4P//Z", "base64");
  const form = (data, n) => { const fd = new FormData(); fd.append("@jsonPayload", JSON.stringify(data)); for (let i = 0; i < n; i++) fd.append("photos", new Blob([JPG], { type: "image/jpeg" }), `p${i}.jpg`); return fd; };
  const rec = { name: "Salmon and okra", tl_name: "Salmon at okra", meal: "Dinner", base: 2, time: 15,
    ingredients: [{ name: "Raw salmon", amount: "300 g", tl: "Hilaw na salmon" }], steps: ["Cook the salmon until fully cooked (63°C inside)."], tl_steps: ["Lutuin ang salmon hanggang buo nang luto (63°C sa loob)."],
    note: "Use extra-virgin olive oil only.", tl_note: "Extra-virgin olive oil lang." };
  assert.equal(await status(S.fam.token, "POST", "/api/hh/recipes", form(rec, 1), now(TUE)), 403, "family cannot add recipes");
  const a = await call(S.owner.token, "POST", "/api/hh/recipes", form(rec, 2), now(TUE));
  assert.equal(a.item.photos.length, 2);
  // same name again = update, not a second copy
  const a2 = await call(S.owner.token, "POST", "/api/hh/recipes", form(Object.assign({}, rec, { time: 20 }), 1), now(TUE));
  assert.equal(a2.item.id, a.item.id); assert.equal(a2.item.time, 20); assert.equal(a2.item.photos.length, 1);
  const list = await call(S.hk.token, "GET", "/api/hh/recipes", undefined, now(TUE));
  assert.equal(list.items.length, 1);
  // photos are private to the household
  const pf = a2.item.photos[0];
  const ph = await call(S.hk.token, "GET", `/api/hh/rphoto/${a.item.id}?f=${encodeURIComponent(pf)}`, undefined, { raw: true });
  assert.equal(ph.status, 200);
  assert.equal(await status(S.owner2.token, "GET", `/api/hh/rphoto/${a.item.id}?f=${encodeURIComponent(pf)}`), 404);
  assert.equal(await status(null, "GET", `/api/hh/rphoto/${a.item.id}?f=${encodeURIComponent(pf)}`), 401);
  // plan it for one day; the server copies the recipe itself (the client sends only its id)
  const day = "2026-12-29";
  const m = await call(S.owner.token, "POST", "/api/hh/meals", { meal: "Dinner", date: day, servings: 3, recipe: { house: a.item.id, name: "x", steps: ["fake"] } }, now(TUE));
  assert.equal(m.item.recipe.steps[0], rec.steps[0]);
  const t = (await call(S.hk.token, "GET", `/api/hh/today?date=${day}`, undefined, now(day))).tasks.find((x) => x.cook && x.title === "Dinner: Salmon and okra");
  assert.ok(t, "cooking job made");
  assert.equal(t.cook.base, 2); assert.equal(t.cook.servings, 3);
  assert.equal(t.tl.steps[0], rec.tl_steps[0]);
  assert.equal(t.cook.ingredients[0].tl, "Hilaw na salmon");
  assert.equal(t.cook.recipe_note, rec.note);
  assert.deepEqual(t.cook.photo, { house: a.item.id, file: pf });
  assert.equal(await status(S.owner2.token, "POST", "/api/hh/meals", { meal: "Dinner", date: day, recipe: { house: a.item.id } }, now(TUE)), 404, "other household cannot use it");
  // hidden recipes stay off the housekeeper list
  await call(S.owner.token, "POST", "/api/hh/recipes/" + a.item.id, { active: false }, now(TUE));
  assert.equal((await call(S.hk.token, "GET", "/api/hh/recipes", undefined, now(TUE))).items.length, 0);
  assert.equal((await call(S.owner.token, "GET", "/api/hh/recipes", undefined, now(TUE))).items.length, 1);
  await call(S.owner.token, "POST", "/api/hh/recipes/" + a.item.id, { active: true }, now(TUE));
  await call(S.owner.token, "POST", "/api/hh/meals/" + m.item.id, { active: false }, now(TUE));
});

test("PIN sign-in: housekeeper account with no email, PIN works, new PIN replaces old, wrong PINs lock", async () => {
  assert.equal(await status(S.fam.token, "POST", "/api/hh/members", { display_name: "Joy" }, now(TUE)), 403);
  const r = await call(S.owner.token, "POST", "/api/hh/members", { display_name: "Joy" }, now(TUE));
  assert.match(r.pin, /^\d{6}$/);
  const pinRaw = (pin) => fetch(API + "/api/hh/pin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) }).then(async (x) => ({ status: x.status, body: await x.json() }));
  const ok = await pinRaw(r.pin);
  assert.equal(ok.status, 200);
  assert.match(ok.body.record.email, /@pin\.home-tasks\.invalid$/);
  const me2 = await call(ok.body.token, "GET", "/api/hh/me", undefined, now(TUE));
  assert.equal(me2.role, "housekeeper");
  assert.equal(await status(ok.body.token, "GET", `/api/hh/today?date=${TUE}`, undefined, now(TUE)), 200);
  // the session can be renewed like any account
  const ref = await call(ok.body.token, "POST", "/api/collections/users/auth-refresh");
  assert.ok(ref.token);
  // the list shows no made-up email and says a PIN is set; the PIN hash never leaves the server
  const ms = await call(S.owner.token, "GET", "/api/hh/members", undefined, now(TUE));
  const joy = ms.members.find((m) => m.name === "Joy");
  assert.equal(joy.email, ""); assert.equal(joy.has_pin, true);
  assert.ok(!JSON.stringify(ms).includes("pin_hash"));
  // only the owner makes a PIN, only for a housekeeper
  assert.equal(await status(S.fam.token, "POST", `/api/hh/members/${joy.id}/pin`, {}, now(TUE)), 403);
  const fam = ms.members.find((m) => m.role === "supervisor");
  assert.equal(await status(S.owner.token, "POST", `/api/hh/members/${fam.id}/pin`, {}, now(TUE)), 403);
  const r2 = await call(S.owner.token, "POST", `/api/hh/members/${joy.id}/pin`, {}, now(TUE));
  assert.notEqual(r2.pin, r.pin);
  assert.equal((await pinRaw(r.pin)).status, 400, "old PIN stops working");
  assert.equal((await pinRaw(r2.pin)).status, 200);
  // turned off: PIN does not work
  await call(S.owner.token, "POST", `/api/hh/members/${joy.id}/active`, { active: false }, now(TUE));
  assert.equal((await pinRaw(r2.pin)).status, 400);
  await call(S.owner.token, "POST", `/api/hh/members/${joy.id}/active`, { active: true }, now(TUE));
  // wrong PINs: after 5 failures this phone must wait, even with the right PIN
  let locked = false;
  for (let i = 0; i < 9 && !locked; i++) { const x = await pinRaw("00000" + (i % 10)); if (x.status === 429 && /15 minutes/.test(x.body.message)) locked = true; }
  assert.ok(locked, "wrong PINs lock sign-in");
  const y = await pinRaw(r2.pin);
  assert.equal(y.status, 429);
});

test("AT9: data persists across a server restart (run.sh restarts, then this file checks)", async () => {
  fs.writeFileSync(process.env.HH_STATE, JSON.stringify({ persist: S.persist, hk: S.hk, owner: S.owner }));
});
