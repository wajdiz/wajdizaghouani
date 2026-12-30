/// <reference path="../pb_data/types.d.ts" />
// Math Prep (/sites/math-prep) API. All logic is in mathprep_lib.js.
//   POST /api/mp/pin                 student signs in with the PIN a parent gave them (no account needed)
//   GET  /api/mp/me                  student: own progress. parent: their students and each one's progress
//   POST /api/mp/act                 student: save answers, steps opened and time
//   POST /api/mp/students            parent: add a student (returns the PIN once)
//   POST /api/mp/students/{id}/{do}  parent: pin, rename, reset, share, unshare, remove
routerAdd("POST", "/api/mp/pin", (e) => require(`${__hooks}/mathprep_lib.js`).pin(e));
routerAdd("GET", "/api/mp/me", (e) => require(`${__hooks}/mathprep_lib.js`).me(e), $apis.requireAuth());
routerAdd("POST", "/api/mp/act", (e) => require(`${__hooks}/mathprep_lib.js`).act(e), $apis.requireAuth());
routerAdd("POST", "/api/mp/students", (e) => require(`${__hooks}/mathprep_lib.js`).addStudent(e), $apis.requireAuth());
routerAdd("POST", "/api/mp/students/{id}/{what}", (e) => require(`${__hooks}/mathprep_lib.js`).student(e), $apis.requireAuth());

onBootstrap((e) => {
  e.next();
  try {
    const s = e.app.settings();
    const have = {};
    for (const r of s.rateLimits.rules) have[r.label] = true;
    const add = (label, max, dur) => { if (!have[label]) s.rateLimits.rules.push({ label, maxRequests: max, duration: dur, audience: "" }); };
    add("POST /api/mp/pin", 10, 60);
    add("/api/mp/", 300, 60);
    e.app.save(s);
  } catch (err) { console.log("math prep rate limits: skipped: " + err); }
});
