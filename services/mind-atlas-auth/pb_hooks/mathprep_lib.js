/// <reference path="../pb_data/types.d.ts" />
// Math Prep server logic for /api/mp/*.
// A student is a users record with a made-up address that can never get mail and a random password nobody
// knows; they sign in with a 6-digit PIN (only a keyed hash is stored). A parent is any confirmed Atlas account.
// Progress is one row per student and prep. Its "data" holds, per question, every choice tried (with the time),
// how many worked steps were opened before answering, and whether the full answer was opened first.
const STU = "mp_students", PROG = "mp_progress";
const PIN_ONLY = /@pin\.[a-z-]+\.invalid$/i, MINE = /@pin\.math-prep\.invalid$/i;
const MAX_STUDENTS = 8;

function fail(status, msg) { throw new ApiError(status, msg, {}); }
function str(v, max) { v = v === undefined || v === null ? "" : String(v).trim(); return max ? v.slice(0, max) : v; }
function body(e) { return e.requestInfo().body || {}; }
function js(rec, f) { const s = rec.getString(f); if (!s) return null; try { return JSON.parse(s); } catch (err) { return null; } }
function nowIso() { return new Date().toISOString(); }
function pinHash(pin) { return $security.hs256(String(pin), "mp-pin-v1:" + ($os.getenv("MP_PIN_SECRET") || "math-prep")); }

function who(e) {
  const u = e.auth;
  if (!u || u.collection().name !== "users") fail(401, "Sign in first.");
  let st = null; try { st = $app.findFirstRecordByFilter(STU, "user = {:u}", { u: u.id }); } catch (err) {}
  return { u, st };
}
function parent(e) {
  const w = who(e);
  if (w.st || PIN_ONLY.test(w.u.email())) fail(403, "This is a student sign-in. A parent signs in with their own account.");
  return w.u;
}
function progJSON(r) {
  return { quiz: r.getString("quiz"), data: js(r, "data") || {}, secs: r.getInt("secs"), last: r.getString("last"), started: r.getString("created") };
}
function progressOf(app, sid) {
  return app.findRecordsByFilter(PROG, "student = {:s}", "quiz", 200, 0, { s: sid }).map(progJSON);
}
function person(app, id) {
  try { const u = app.findRecordById("users", id); return { id: id, name: u.getString("name") || u.email(), email: u.email() }; } catch (err) { return null; }
}
function studentJSON(app, s, full) {
  const out = { id: s.id, name: s.getString("name"), grade: s.getString("grade"), active: s.getBool("active"), has_pin: !!s.getString("pin_hash"), added: s.getString("created") };
  if (full) {
    out.parents = s.getStringSlice("parents").map((id) => person(app, id)).filter(Boolean);
    out.progress = progressOf(app, s.id);
  }
  return out;
}
function mine(u, id) {
  let s = null; try { s = $app.findRecordById(STU, id); } catch (err) {}
  if (!s || s.getStringSlice("parents").indexOf(u.id) < 0) fail(404, "Student not found.");
  return s;
}
function setPin(tx, s) {
  for (let i = 0; i < 50; i++) {
    const pin = $security.randomStringWithAlphabet(6, "0123456789");
    if (/^(\d)\1+$/.test(pin) || "0123456789".indexOf(pin) >= 0 || "9876543210".indexOf(pin) >= 0) continue;
    const hsh = pinHash(pin);
    let taken = null; try { taken = tx.findFirstRecordByFilter(STU, "pin_hash = {:p}", { p: hsh }); } catch (err) {}
    if (taken) continue;
    s.set("pin_hash", hsh); tx.save(s);
    return pin;
  }
  fail(500, "Could not make a PIN. Try again.");
}
// wrong PINs, kept in memory: 5 per address in 15 minutes, 30 for everyone in one hour
function tries(key, ms) {
  const st = $app.store(), now = Date.now();
  const list = (st.has(key) ? st.get(key) : []).filter((t) => now - t < ms);
  return { list, save: (l) => st.set(key, l) };
}

// one saved action from the student's page, applied to the prep's data
function apply(d, a, now) {
  const type = str(a.type, 10);
  let t = now;
  if (a.t) { const ms = Date.parse(a.t); if (ms && ms <= Date.now() + 60000 && ms > Date.now() - 14 * 86400000) t = new Date(ms).toISOString(); }
  let secs = 0;
  if (a.secs > 0) secs = Math.min(900, Math.floor(a.secs));
  if (type === "time") return secs;
  if (type === "open") {
    const v = str(a.view, 12);
    if (["home", "warm", "practice", "guide"].indexOf(v) >= 0) { d.seen = d.seen || {}; if (!d.seen[v]) d.seen[v] = t; }
    return secs;
  }
  const sec = a.sec === "w" ? "w" : a.sec === "p" ? "p" : "", n = parseInt(a.item, 10);
  if (!sec || !(n >= 0 && n < 300)) return secs;
  d.items = d.items || {};
  const key = sec + n, it = d.items[key] || (d.items[key] = {});
  if (type === "pick") {
    if (it.ok) return secs;                       // already answered correctly: later taps change nothing
    const c = parseInt(a.choice, 10);
    if (!(c >= 0 && c < 12)) return secs;
    it.picks = it.picks || [];
    if (it.picks.length < 25) it.picks.push([c, a.ok ? 1 : 0, t]);
    if (a.ok) { it.ok = t; it.done = it.done || t; it.first = it.picks.length === 1; it.peek = !!it.shown; }
  } else if (type === "hint") {
    if (!it.ok) it.hints = Math.max(it.hints || 0, Math.min(40, parseInt(a.n, 10) || 1));
  } else if (type === "reveal") {
    if (!it.ok && !it.shown) it.shown = t;        // opened the full worked answer before answering
  } else if (type === "mark") {
    it.marked = it.marked || t; it.done = it.done || t;
  }
  return secs;
}

module.exports = {
  pin(e) {
    const ip = "mppin:" + (e.realIP() || "?");
    const own = tries(ip, 15 * 60000), all = tries("mppin:all", 3600000);
    if (own.list.length >= 5) fail(429, "Too many wrong PINs. Wait 15 minutes, or ask your parent for the PIN.");
    if (all.list.length >= 30) fail(429, "PIN sign-in is paused for one hour.");
    const pin = String(body(e).pin || "").replace(/\D/g, "");
    let s = null;
    if (/^\d{6}$/.test(pin)) { try { s = $app.findFirstRecordByFilter(STU, "pin_hash = {:p} && active = true", { p: pinHash(pin) }); } catch (err) {} }
    if (!s) {
      own.list.push(Date.now()); own.save(own.list); all.list.push(Date.now()); all.save(all.list);
      fail(400, "This PIN is not right.");
    }
    own.save([]);
    const u = $app.findRecordById("users", s.getString("user"));
    return e.json(200, { token: u.newAuthToken(), record: { id: u.id, email: "", name: s.getString("name"), verified: true }, student: studentJSON($app, s, false) });
  },

  me(e) {
    const w = who(e);
    if (w.st) {
      if (!w.st.getBool("active")) fail(403, "This student sign-in is switched off.");
      return e.json(200, { role: "student", student: studentJSON($app, w.st, false), progress: progressOf($app, w.st.id) });
    }
    if (PIN_ONLY.test(w.u.email())) fail(403, "This sign-in is for another app.");
    const list = $app.findRecordsByFilter(STU, "parents ~ {:u}", "created", 50, 0, { u: w.u.id })
      .filter((s) => s.getStringSlice("parents").indexOf(w.u.id) >= 0);
    return e.json(200, { role: "parent", me: { id: w.u.id, name: w.u.getString("name"), email: w.u.email(), verified: w.u.verified() }, students: list.map((s) => studentJSON($app, s, true)) });
  },

  act(e) {
    const w = who(e);
    if (!w.st) fail(403, "Only a student sign-in saves answers. A parent's preview is not saved.");
    if (!w.st.getBool("active")) fail(403, "This student sign-in is switched off.");
    const b = body(e), quiz = str(b.quiz, 60);
    if (!/^[a-z0-9][a-z0-9-]{1,58}$/.test(quiz)) fail(400, "Unknown prep.");
    const acts = Array.isArray(b.acts) ? b.acts.slice(0, 80) : [];
    let out = null;
    $app.runInTransaction((tx) => {
      let r = null; try { r = tx.findFirstRecordByFilter(PROG, "student = {:s} && quiz = {:q}", { s: w.st.id, q: quiz }); } catch (err) {}
      if (!r) { r = new Record(tx.findCollectionByNameOrId(PROG)); r.set("student", w.st.id); r.set("quiz", quiz); }
      const d = (r.id && js(r, "data")) || {}, now = nowIso();
      const seen = d.cids || [];
      let secs = r.getInt("secs");
      for (const a of acts) {
        if (!a || typeof a !== "object") continue;
        const cid = str(a.cid, 24);
        if (cid) { if (seen.indexOf(cid) >= 0) continue; seen.push(cid); }   // a resend after a lost reply is applied once
        secs += apply(d, a, now);
      }
      d.cids = seen.slice(-150);
      r.set("data", d); r.set("secs", secs); r.set("last", now);
      tx.save(r);
      out = { quiz: quiz, data: d, secs: secs, last: now, started: r.getString("created") };
    });
    return e.json(200, out);
  },

  addStudent(e) {
    const u = parent(e);
    if (!u.verified()) fail(403, "Please confirm your email first (open the link we sent you), then try again.");
    const b = body(e), name = str(b.name, 80), grade = str(b.grade, 40);
    if (!name) fail(400, "Type the student's name.");
    const have = $app.findRecordsByFilter(STU, "parents ~ {:u}", "", 50, 0, { u: u.id });
    if (have.length >= MAX_STUDENTS) fail(400, "You can add up to " + MAX_STUDENTS + " students.");
    let pin = "", s = null;
    $app.runInTransaction((tx) => {
      const su = new Record(tx.findCollectionByNameOrId("users"));
      su.setEmail("st-" + $security.randomStringWithAlphabet(14, "abcdefghijkmnpqrstuvwxyz23456789") + "@pin.math-prep.invalid");
      su.setPassword($security.randomString(40)); su.set("name", name); su.setVerified(true);
      tx.save(su);
      s = new Record(tx.findCollectionByNameOrId(STU));
      s.set("user", su.id); s.set("parents", [u.id]); s.set("name", name); s.set("grade", grade); s.set("active", true);
      tx.save(s);
      pin = setPin(tx, s);
    });
    return e.json(200, { pin: pin, student: studentJSON($app, $app.findRecordById(STU, s.id), true) });
  },

  student(e) {
    const u = parent(e), what = e.request.pathValue("what"), b = body(e);
    const s = mine(u, e.request.pathValue("id"));
    const out = { ok: true };
    if (what === "remove") {
      // deleting the sign-in deletes the student and all their progress with it
      const su = $app.findRecordById("users", s.getString("user"));
      if (!MINE.test(su.email())) fail(400, "This student cannot be removed here.");
      $app.delete(su);
      return e.json(200, out);
    }
    $app.runInTransaction((tx) => {
      const r = tx.findRecordById(STU, s.id);
      if (what === "pin") { out.pin = setPin(tx, r); }
      else if (what === "rename") {
        const name = str(b.name, 80); if (!name) fail(400, "Type the student's name.");
        r.set("name", name); r.set("grade", str(b.grade, 40)); tx.save(r);
        const su = tx.findRecordById("users", r.getString("user")); su.set("name", name); tx.save(su);
      }
      else if (what === "reset") {
        const quiz = str(b.quiz, 60);
        let p = null; try { p = tx.findFirstRecordByFilter(PROG, "student = {:s} && quiz = {:q}", { s: r.id, q: quiz }); } catch (err) {}
        if (p) tx.delete(p);
      }
      else if (what === "share") {
        const email = str(b.email, 200).toLowerCase();
        let other = null; try { other = tx.findAuthRecordByEmail("users", email); } catch (err) {}
        if (!other || PIN_ONLY.test(other.email())) fail(404, "No account uses this email yet. Ask them to create one on any Atlas site first.");
        const ps = r.getStringSlice("parents");
        if (ps.indexOf(other.id) < 0) { if (ps.length >= 6) fail(400, "Up to 6 people can follow one student."); ps.push(other.id); r.set("parents", ps); tx.save(r); }
      }
      else if (what === "unshare") {
        const ps = r.getStringSlice("parents"), id = str(b.user, 40);
        if (id === u.id) fail(400, "You cannot remove yourself. Remove the student instead.");
        r.set("parents", ps.filter((x) => x !== id)); tx.save(r);
      }
      else fail(404, "Unknown action.");
    });
    out.student = studentJSON($app, $app.findRecordById(STU, s.id), true);
    return e.json(200, out);
  },
};
