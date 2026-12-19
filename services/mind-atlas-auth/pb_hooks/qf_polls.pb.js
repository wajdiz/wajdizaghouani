/// <reference path="../pb_data/types.d.ts" />
// QF "AI in Practice" live polls (/api/qf-ai-practice/poll, /poll/control, /vote). Logic is in qf_polls_lib.js.
// Rules:
//   - Only the superuser (instructor) can open or close a poll.
//   - A signed-in Atlas account can vote once per poll (unique index on votes).
//   - Totals are shown only when at least 3 votes exist, so small groups cannot be read back.
//   - Votes are never listed to participants; the page only receives aggregate totals.
routerAdd("GET", "/api/qf-ai-practice/poll", (e) => {
  const L = require(`${__hooks}/qf_polls_lib.js`);
  const room = L.roomState();
  const t = room.poll ? L.totalsFor(room.poll) : { count: 0, counts: null };
  return e.json(200, { poll: room.poll, active: room.active, count: t.count, counts: t.counts, minVotes: L.MIN_VOTES });
});

routerAdd("POST", "/api/qf-ai-practice/poll/control", (e) => {
  if (!e.hasSuperuserAuth()) return e.json(403, { message: "Instructor only." });
  const L = require(`${__hooks}/qf_polls_lib.js`);
  const b = e.requestInfo().body || {};
  const poll = String(b.poll || "").trim();
  if (!poll || poll.length > 60) return e.json(400, { message: "Invalid poll." });
  if (typeof b.active !== "boolean") return e.json(400, { message: "Invalid state." });
  const room = L.roomState();
  room.record.set("poll", poll);
  room.record.set("active", b.active);
  $app.save(room.record);
  const t = L.totalsFor(poll);
  return e.json(200, { poll, active: b.active, count: t.count, counts: t.counts, minVotes: L.MIN_VOTES });
});

routerAdd("POST", "/api/qf-ai-practice/vote", (e) => {
  const a = e.auth;
  if (!a || a.collection().name !== "users") return e.json(401, { message: "Sign in to vote." });
  const L = require(`${__hooks}/qf_polls_lib.js`);
  const b = e.requestInfo().body || {};
  const room = L.roomState();
  if (!room.active || !room.poll || b.poll !== room.poll) return e.json(409, { message: "This poll is closed or has changed." });
  const choice = Number(b.choice);
  if (!Number.isInteger(choice) || choice < 0 || choice > L.CHOICE_MAX) return e.json(400, { message: "Invalid choice." });
  try {
    const col = $app.findCollectionByNameOrId("qf_ai_practice_votes");
    const rec = new Record(col);
    rec.set("user", a.id);
    rec.set("poll", room.poll);
    rec.set("choice", choice);
    $app.save(rec);
  } catch (err) {
    return e.json(409, { message: "You have already voted in this poll." });
  }
  const t = L.totalsFor(room.poll);
  return e.json(200, { ok: true, poll: room.poll, count: t.count, counts: t.counts, minVotes: L.MIN_VOTES });
});

// Quiz grading. The answer key lives in the QF_ANSWER_KEY environment variable (comma-separated option
// indexes, one per question), never in this public repository. Only the first answer to each question counts.
routerAdd("POST", "/api/qf-ai-practice/score", (e) => {
  const a = e.auth;
  if (!a || a.collection().name !== "users") return e.json(401, { message: "Sign in to answer." });
  const key = ($os.getenv("QF_ANSWER_KEY") || "").split(",").filter((x) => x !== "").map(Number);
  if (!key.length || key.some((x) => !Number.isInteger(x))) return e.json(503, { message: "Quiz not configured." });
  const b = e.requestInfo().body || {};
  const q = Number(b.q), pick = Number(b.pick);
  if (!Number.isInteger(q) || q < 0 || q >= key.length || !Number.isInteger(pick) || pick < 0 || pick > 10)
    return e.json(400, { message: "Invalid answer." });
  let rec;
  try {
    rec = $app.findFirstRecordByFilter("qf_ai_practice_progress", "user = {:u}", { u: a.id });
  } catch (err) {
    rec = new Record($app.findCollectionByNameOrId("qf_ai_practice_progress"));
    rec.set("user", a.id);
    rec.set("data", {});
  }
  let data = {};
  try { data = JSON.parse(rec.getString("data") || "{}") || {}; } catch (err) { data = {}; }
  data.scores = data.scores || {};
  if (String(q) in data.scores) return e.json(200, { correct: data.scores[String(q)], first: false });
  const correct = pick === key[q] ? 1 : 0;
  data.scores[String(q)] = correct;
  rec.set("data", JSON.stringify(data));
  $app.save(rec);
  return e.json(200, { correct, first: true });
});
