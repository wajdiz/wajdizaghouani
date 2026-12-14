// Runs after run.sh restarted the server: data written before the restart must still be there.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { call, at } from "./helpers.mjs";

test("AT9: a Done task and its history survive a server restart", async () => {
  const S = JSON.parse(fs.readFileSync(process.env.HH_STATE, "utf8"));
  const d = await call(S.owner.token, "GET", `/api/hh/occ/${S.persist}`, undefined, { now: at("2026-12-15 12:00") });
  assert.equal(d.status, "done");
  assert.equal(d.done_by, S.hk.id);
  assert.equal(d.events.filter((e) => e.action === "done").length, 1);
  const me = await call(S.hk.token, "GET", "/api/hh/me", undefined, { now: at("2026-12-15 12:00") });
  assert.equal(me.role, "housekeeper", "sign-in still valid after restart");
});
