/// <reference path="../pb_data/types.d.ts" />
// AI adviser for the Muscle Program site (/api/coach/*). All logic is in coach_lib.js.
// The Anthropic API key stays on this server (ANTHROPIC_API_KEY); the website never sees it.
routerAdd("GET", "/api/coach/status", (e) => require(`${__hooks}/coach_lib.js`).status(e));
routerAdd("POST", "/api/coach/sets", (e) => require(`${__hooks}/coach_lib.js`).sets(e));
