/// <reference path="../pb_data/types.d.ts" />
// Household tasks app API (/api/hh/*). All logic is in household_lib.js.
// Every route needs a signed-in Atlas account that is an active member of a household.
routerAdd("GET", "/api/hh/{a}", (e) => require(`${__hooks}/household_lib.js`).dispatch(e, "GET"));
routerAdd("POST", "/api/hh/{a}", (e) => require(`${__hooks}/household_lib.js`).dispatch(e, "POST"));
routerAdd("GET", "/api/hh/{a}/{id}", (e) => require(`${__hooks}/household_lib.js`).dispatch(e, "GET"));
routerAdd("POST", "/api/hh/{a}/{id}", (e) => require(`${__hooks}/household_lib.js`).dispatch(e, "POST"));
routerAdd("POST", "/api/hh/{a}/{id}/{b}", (e) => require(`${__hooks}/household_lib.js`).dispatch(e, "POST"));

// Events are append-only: nobody (not even the admin panel) may change or delete one.
onRecordUpdate((e) => { throw new BadRequestError("Household events cannot be changed."); }, "hh_events");
onRecordDelete((e) => {
  if (e.app.store().get("hh_allow_event_delete") === e.record.getString("household")) return e.next();
  throw new BadRequestError("Household events cannot be deleted.");
}, "hh_events");

// Make tomorrow's and next week's tasks every night at 00:10 Qatar time (21:10 UTC),
// and remove photos older than the household's retention setting.
cronAdd("hh_nightly", "10 21 * * *", () => {
  try { require(`${__hooks}/household_lib.js`).nightly($app); } catch (err) { console.log("hh_nightly: " + err); }
});

// Reminders to the housekeeper's phone (only on working days, inside work hours, not in breaks).
cronAdd("hh_remind", "*/5 * * * *", () => {
  try { require(`${__hooks}/household_lib.js`).remindRun($app, Date.now()); } catch (err) { console.log("hh_remind: " + err); }
});

// Rate limits for invite codes and the household API (on top of the server's default rules).
onBootstrap((e) => {
  e.next();
  try {
    const s = e.app.settings();
    const have = {};
    for (const r of s.rateLimits.rules) have[r.label] = true;
    const add = (label, max, dur) => { if (!have[label]) s.rateLimits.rules.push({ label, maxRequests: max, duration: dur, audience: "" }); };
    add("POST /api/hh/join", 5, 60);
    add("POST /api/hh/pin", 10, 60);
    add("/api/hh/", 600, 60);
    e.app.save(s);
  } catch (err) { console.log("household rate limits: skipped: " + err); }
});
