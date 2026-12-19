/// <reference path="../pb_data/types.d.ts" />
// Helpers for the QF AI in Practice poll routes (qf_polls.pb.js). Loaded with require() inside each route.
const MIN_VOTES = 3;
const CHOICE_MAX = 10;

function totalsFor(poll) {
  const counts = {};
  let n = 0;
  const rows = $app.findRecordsByFilter("qf_ai_practice_votes", "poll = {:p}", "", 10000, 0, { p: poll });
  for (const r of rows) {
    n++;
    const c = String(r.get("choice"));
    counts[c] = (counts[c] || 0) + 1;
  }
  return { count: n, counts: n >= MIN_VOTES ? counts : null };
}

function roomState() {
  const r = $app.findFirstRecordByFilter("qf_ai_practice_room", "id != ''");
  return { poll: String(r.get("poll") || ""), active: !!r.get("active"), record: r };
}

module.exports = { MIN_VOTES, CHOICE_MAX, totalsFor, roomState };
