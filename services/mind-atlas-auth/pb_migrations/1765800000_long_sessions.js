/// <reference path="../pb_data/types.d.ts" />
// Keep people signed in: a sign-in lasts one year and is renewed on every visit.
// Wrapped in try/catch so a problem here can never stop the server from starting.
migrate((app) => {
  try {
    const users = app.findCollectionByNameOrId("users");
    users.authToken.duration = 31536000;
    app.save(users);
  } catch (e) { console.log("long_sessions: skipped: " + e); }
}, (app) => {
  try {
    const users = app.findCollectionByNameOrId("users");
    users.authToken.duration = 604800;
    app.save(users);
  } catch (e) {}
});
