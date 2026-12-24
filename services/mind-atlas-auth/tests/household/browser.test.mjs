// Browser acceptance tests (Chromium via Playwright). Run by run.sh after the API tests.
// Covers AT3 (Done in <= 2 taps), AT9 (persists across reload/devices), AT10 (offline queue),
// AT12 (320px, keyboard, labels), AT13 (add weekly task in the UI), AT14 (print without clipping).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { call, login, API } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE || "playwright");
const ROOT = path.resolve(process.env.HH_SITE, "..", "..");
const S = JSON.parse(fs.readFileSync(process.env.HH_STATE, "utf8"));
const SUNDAY = "2026-12-20T10:00:00+03:00", FRIDAY = "2026-12-25T10:00:00+03:00";
let server, base, browser;

before(async () => {
  const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png" };
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}/sites/household/`;
  browser = await chromium.launch();
});
after(async () => { await browser.close(); server.close(); });

const url = (now, hash = "") => `${base}?api=${encodeURIComponent(API)}&now=${encodeURIComponent(now)}${hash}`;
async function page(opts = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 800 }, hasTouch: true }, opts.ctx || {}));
  if (opts.auth) {
    const a = { token: opts.auth.token, record: { id: opts.auth.id, email: opts.auth.email, name: "", verified: true } };
    await ctx.addInitScript((v) => { try { localStorage.setItem("mind-atlas-auth", v); } catch (e) {} }, JSON.stringify(a));
  }
  const p = await ctx.newPage();
  p.on("pageerror", (e) => { throw e; });
  return p;
}
const tok = async (u) => (await login(u.email, u.pw));

test("sign in through the shared Atlas login, then Today loads", async () => {
  const p = await page();
  await p.goto(url(SUNDAY));
  await p.getByLabel("Email").fill(S.hk.email);
  await p.getByLabel("Password").fill(S.hk.pw);
  await p.locator("#sf").getByRole("button", { name: /Sign in/ }).click();
  await p.getByRole("heading", { name: /Today/ }).waitFor();
  const stored = await p.evaluate(() => JSON.parse(localStorage.getItem("mind-atlas-auth")));
  assert.equal(stored.record.email, S.hk.email, "uses the same localStorage key as the Atlas sites");
  await p.context().close();
});

test("housekeeper signs in with a PIN only (no email), and stays signed in", async () => {
  const ow = await tok(S.owner), opt = { now: new Date(SUNDAY).toISOString() };
  const m = (await call(ow.token, "GET", "/api/hh/members", undefined, opt)).members.find((x) => x.user === S.hk.id);
  const { pin } = await call(ow.token, "POST", `/api/hh/members/${m.id}/pin`, {}, opt);
  const p = await page();
  await p.goto(url(SUNDAY));
  await p.getByLabel("PIN").fill("111222");
  await p.locator("#pf").getByRole("button", { name: /Sign in/ }).click();
  await p.locator("#pf .err").getByText(/Mali ang PIN/).waitFor();
  await p.getByLabel("PIN").fill(pin);
  await p.locator("#pf").getByRole("button", { name: /Sign in/ }).click();
  await p.getByRole("heading", { name: /Today/ }).waitFor();
  await p.reload();
  await p.getByRole("heading", { name: /Today/ }).waitFor();
  await p.context().close();
});

test("AT3: a task is marked Done with one tap on Today", async () => {
  const hk = await tok(S.hk);
  const p = await page({ auth: hk });
  await p.goto(url(SUNDAY));
  const btn = p.getByRole("button", { name: /^Done: / }).first();
  const label = await btn.getAttribute("aria-label");
  const title = label.replace(/^Done: /, "");
  await btn.tap(); // tap 1 (the only one)
  await p.getByText("✓ Saved. Thank you!").waitFor();
  const day = await call(hk.token, "GET", "/api/hh/today?date=2026-12-20", undefined, { now: new Date(SUNDAY).toISOString() });
  const t = day.tasks.find((x) => x.title === title);
  assert.equal(t.status, "done");
  // the card moved to "Finished": no Done button left for it
  await p.waitForFunction((l) => !document.querySelector(`[aria-label="${l}"]`), label);
  S.uiDone = t.id;
  await p.context().close();
});

test("AT9: the Done shows on another device and after reload", async () => {
  const hk = await tok(S.hk);
  const p = await page({ auth: hk, ctx: { viewport: { width: 1280, height: 900 } } });
  await p.goto(url(SUNDAY, "#task/" + S.uiDone));
  await p.getByText(/✓ Done \d\d:\d\d/).waitFor();
  await p.reload();
  await p.getByText(/✓ Done \d\d:\d\d/).waitFor();
  const owner = await tok(S.owner);
  const q = await page({ auth: owner });
  await q.goto(url(SUNDAY, "#occ/" + S.uiDone));
  await q.getByText("Done (not checked)").waitFor();
  await q.getByText(/marked Done/).waitFor();
  await p.context().close(); await q.context().close();
});

test("AT10: offline or failed sends stay visibly unsynced and retry safely", async () => {
  const hk = await tok(S.hk);
  const p = await page({ auth: hk });
  await p.goto(url(SUNDAY));
  await p.getByRole("button", { name: /^Done: / }).first().waitFor();
  // 1) server error: stays queued, not shown as Done
  let fail = true;
  await p.route("**/api/hh/occ/*", (r) => (fail && r.request().method() === "POST" ? r.fulfill({ status: 503, body: "{}" }) : r.continue()));
  const b1 = p.getByRole("button", { name: /^Done: / }).first();
  const l1 = await b1.getAttribute("aria-label");
  await b1.click();
  await p.getByText(/not sent yet/i).first().waitFor();
  assert.equal(await p.getByText("✓ Saved. Thank you!").count(), 0);
  assert.equal((await p.evaluate(() => window.HH.queue())).length, 1);
  // 2) offline: a second task also waits
  await p.context().setOffline(true);
  const b2 = p.getByRole("button", { name: /^Done: / }).first();
  const l2 = await b2.getAttribute("aria-label");
  assert.notEqual(l1, l2);
  await b2.click();
  await p.getByText(/Not sent yet\. It will send when the internet is back/).first().waitFor();
  assert.equal((await p.evaluate(() => window.HH.queue())).length, 2);
  // the queue survives a reload (still offline: the saved copy of Today is shown)
  await p.reload().catch(() => {});
  // back online: both are sent once
  fail = false;
  await p.context().setOffline(false);
  await p.goto(url(SUNDAY));
  await p.evaluate(() => window.HH.flush());
  await p.waitForFunction(() => window.HH.queue().length === 0);
  const day = await call(hk.token, "GET", "/api/hh/today?date=2026-12-20", undefined, { now: new Date(SUNDAY).toISOString() });
  for (const l of [l1, l2]) {
    const t = day.tasks.find((x) => "Done: " + x.title === l);
    assert.equal(t.status, "done", l);
    const d = await call(hk.token, "GET", "/api/hh/occ/" + t.id, undefined, { now: new Date(SUNDAY).toISOString() });
    assert.equal(d.events.filter((e) => e.action === "done").length, 1, "sent exactly once: " + l);
  }
  await p.context().close();
});

async function checkFits(p, what) {
  const r = await p.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")].filter((el) => {
      if (el.closest(".scroll") || el.closest("nav.bottom") || el.closest("dialog:not([open])")) return false;
      const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > W + 1 || b.left < -1);
    }).map((el) => el.tagName + "." + el.className);
    const small = [...document.querySelectorAll("button, a.btn, input, select, textarea, p, li, label, h1, h2, h3, b")].filter((el) => el.offsetParent && parseFloat(getComputedStyle(el).fontSize) < 16 && !el.closest(".small,.pill,.hist,.sub,.tbl,nav")).map((el) => el.tagName + ":" + el.textContent.slice(0, 30));
    const tiny = [...document.querySelectorAll("button, a.btn, .chip")].filter((el) => el.offsetParent && el.getBoundingClientRect().height < 44).map((el) => el.textContent.slice(0, 30));
    const unnamed = [...document.querySelectorAll("button, a, input, select, textarea")].filter((el) => el.offsetParent && !(el.getAttribute("aria-label") || el.textContent.trim() || el.labels && el.labels.length || el.title)).map((el) => el.outerHTML.slice(0, 60));
    return { W, scroll: document.documentElement.scrollWidth, wide, small, tiny, unnamed };
  });
  assert.ok(r.scroll <= r.W, `${what}: page scrolls sideways (${r.scroll} > ${r.W}) ${r.wide.slice(0, 5)}`);
  assert.deepEqual(r.small, [], what + ": text under 16px");
  assert.deepEqual(r.tiny, [], what + ": touch targets under 44px");
  assert.deepEqual(r.unnamed, [], what + ": controls without a name");
}

test("AT12: readable and usable at 320px; keyboard and screen-reader basics", async () => {
  const hk = await tok(S.hk);
  const p = await page({ auth: hk, ctx: { viewport: { width: 320, height: 640 } } });
  for (const h of ["#today", "#week", "#shop", "#problems", "#end", "#rules", "#rule/06", "#more", "#help", "#menu", "#alerts", "#task/" + S.uiDone]) {
    await p.goto(url(SUNDAY, h));
    await p.waitForSelector("#app h1, #app h2");
    await p.waitForTimeout(150);
    await checkFits(p, h);
  }
  // a sheet (Need help) at 320px
  await p.goto(url(SUNDAY, "#today"));
  await p.getByRole("button", { name: /^Problem: / }).first().click();
  await p.getByRole("heading", { name: "What is wrong?" }).waitFor();
  await checkFits(p, "help sheet");
  await p.getByRole("button", { name: "Close" }).click();
  // keyboard only: Tab to the first Done button and press Enter
  await p.goto(url(SUNDAY, "#today"));
  await p.getByRole("button", { name: /^Done: / }).first().waitFor();
  let found = false;
  for (let i = 0; i < 40 && !found; i++) { await p.keyboard.press("Tab"); found = await p.evaluate(() => /^Done: /.test(document.activeElement.getAttribute("aria-label") || "")); }
  assert.ok(found, "Done button reachable with Tab");
  const l = await p.evaluate(() => document.activeElement.getAttribute("aria-label"));
  await p.keyboard.press("Enter");
  await p.getByText("✓ Saved. Thank you!").waitFor();
  assert.ok(await p.evaluate((x) => !document.querySelector(`[aria-label="${x}"]`), l));
  // landmarks and live region
  assert.equal(await p.locator("nav[aria-label=Main]").count(), 1);
  assert.equal(await p.locator("[role=progressbar]").count(), 1);
  assert.equal(await p.locator("#app[aria-live=polite]").count(), 1);
  // family screens at 320px
  const owner = await tok(S.owner);
  const q = await page({ auth: owner, ctx: { viewport: { width: 320, height: 640 } } });
  for (const h of ["#dash", "#tasks", "#repairs", "#more", "#shoplist", "#people", "#settings", "#cal", "#cook", "#alerts"]) {
    await q.goto(url(SUNDAY, h));
    await q.waitForSelector("#app h1");
    await q.waitForTimeout(150);
    await checkFits(q, "family " + h);
  }
  await p.context().close(); await q.context().close();
});

test("Housekeeper sends shopping, a food alert and a problem from the phone", async () => {
  const hk = await tok(S.hk);
  const p = await page({ auth: hk, ctx: { viewport: { width: 360, height: 760 } } });
  const now = { now: new Date(SUNDAY).toISOString() };
  await p.goto(url(SUNDAY, "#shop"));
  await p.getByRole("button", { name: /Need to buy/ }).click();
  await p.getByLabel("What?").fill("Rice 5 kg");
  await p.getByRole("button", { name: "Today" }).click();
  await p.getByRole("button", { name: "Send" }).click();
  await p.getByText("Rice 5 kg").waitFor();
  await p.getByRole("button", { name: /Food problem/ }).click();
  await p.getByLabel("Which food?").fill("Milk");
  await p.getByRole("button", { name: "Expired" }).click();
  await p.getByRole("button", { name: "Send" }).click();
  await p.locator("li", { hasText: "Milk" }).first().waitFor();
  await p.goto(url(SUNDAY, "#problems"));
  await p.getByRole("button", { name: /Report a problem/ }).click();
  await p.getByRole("button", { name: "Bathroom" }).click();
  await p.getByLabel("What is wrong?").fill("Tap drips");
  await p.getByRole("button", { name: "Send" }).click();
  await p.getByText(/Tap drips/).waitFor();
  const owner = await tok(S.owner);
  const d = await call(owner.token, "GET", "/api/hh/dashboard", undefined, now);
  assert.ok(d.shopping.some((x) => x.item === "Rice 5 kg" && x.urgency === "today"));
  assert.ok(d.food.some((x) => x.item === "Milk" && x.issue === "expired"));
  assert.ok(d.repairs.some((x) => x.description === "Tap drips" && x.room === "Bathroom"));
  await p.context().close();
});

test("Practice: an admin tries the housekeeper screens and nothing is saved", async () => {
  const owner = await tok(S.owner);
  const p = await page({ auth: owner });
  await p.goto(url(SUNDAY, "#more"));
  await p.getByRole("button", { name: /Try as housekeeper/ }).click();
  await p.getByText(/Practice\./).first().waitFor();
  await p.getByRole("heading", { name: /Today/ }).waitFor();
  assert.equal(await p.locator("nav a", { hasText: "Shopping" }).count(), 1, "housekeeper tabs");
  const b = p.getByRole("button", { name: /^Done: / }).first();
  const label = await b.getAttribute("aria-label");
  await b.click();
  await p.getByText(/practice: not saved/).waitFor();
  await p.waitForFunction((l) => !document.querySelector(`[aria-label="${l}"]`), label);
  const day = await call(owner.token, "GET", "/api/hh/today?date=2026-12-20", undefined, { now: new Date(SUNDAY).toISOString() });
  const t = day.tasks.find((x) => "Done: " + x.title === label);
  assert.equal(t.status, "due", "server unchanged");
  const ev = await call(owner.token, "GET", "/api/hh/occ/" + t.id, undefined, { now: new Date(SUNDAY).toISOString() });
  assert.equal(ev.events.length, 0, "no history written");
  // practice shopping
  await p.goto(url(SUNDAY, "#shop"));
  await p.getByRole("button", { name: /Need to buy/ }).click();
  await p.getByLabel("What?").fill("Practice sponge");
  await p.getByRole("button", { name: "Send" }).click();
  await p.getByText("Practice sponge").waitFor();
  const shop = await call(owner.token, "GET", "/api/hh/shopping", undefined, { now: new Date(SUNDAY).toISOString() });
  assert.ok(!shop.items.some((x) => x.item === "Practice sponge"), "shopping not sent");
  await p.getByRole("button", { name: "Exit practice" }).click();
  await p.getByRole("heading", { name: /^Home/ }).waitFor();
  await p.context().close();
});

test("English + Tagalog: her screens, job steps, safety and rules show both; she can switch", async () => {
  const hk = await tok(S.hk);
  const p = await page({ auth: hk, ctx: { viewport: { width: 360, height: 760 } } });
  await p.goto(url(SUNDAY, "#today"));
  await p.locator("nav").getByText("Ngayon", { exact: true }).waitFor();
  await p.locator(".task .tt .tl[lang=tl]").first().waitFor();
  assert.ok((await p.locator(".task .tt .tl[lang=tl]").count()) > 10, "job titles in Tagalog too");
  assert.ok(await p.getByRole("button", { name: /^Done: / }).first().textContent().then((t) => /Done/.test(t) && /Tapos na/.test(t)), "Done button in both languages");
  const day = await call(hk.token, "GET", "/api/hh/today?date=2026-12-20", undefined, { now: new Date(SUNDAY).toISOString() });
  const t = day.tasks.find((x) => x.code === "task_016");
  await p.goto(url(SUNDAY, "#task/" + t.id));
  await p.getByText("Ang hilaw na karne ay nasa PINAKAIBABANG estante, sa malalim na lalagyan o tray.").waitFor();
  await p.getByText("Raw meat goes on the BOTTOM shelf, in a deep box or tray.").waitFor();
  await p.getByText("Ilayo ang hilaw na karne sa tinapay, prutas, salad at lutong pagkain.").waitFor();
  await p.goto(url(SUNDAY, "#rule/06"));
  await p.getByText("KALIGTASAN SA PAGKAIN: BASAHIN BAGO MAGLUTO").waitFor();
  await p.getByText(/Manok \/ pabo : 74 C/).waitFor();
  await checkFits(p, "rules in two languages");
  await p.goto(url(SUNDAY, "#more"));
  await p.getByRole("button", { name: "English", exact: true }).click();
  await p.goto(url(SUNDAY, "#today"));
  await p.getByRole("heading", { name: /Today/ }).waitFor();
  assert.equal(await p.getByText("Ngayon", { exact: true }).count(), 0, "English only after switching");
  await p.evaluate(() => localStorage.removeItem("hh-lang"));
  // family screens stay in English
  const owner = await tok(S.owner);
  const q = await page({ auth: owner });
  await q.goto(url(SUNDAY, "#dash"));
  await q.getByRole("heading", { name: /^Home/ }).waitFor();
  assert.equal(await q.getByText("Ngayon", { exact: true }).count(), 0);
  await p.context().close(); await q.context().close();
});

test("Friday: the housekeeper sees a rest day, no jobs and no report", async () => {
  const hk = await tok(S.hk);
  const p = await page({ auth: hk });
  await p.goto(url(FRIDAY, "#today"));
  await p.getByText("Today is Friday. Your day off.").waitFor();
  assert.equal(await p.getByRole("button", { name: /^Done: / }).count(), 0);
  await p.goto(url(FRIDAY, "#end"));
  await p.getByText("No report today. Rest well.").waitFor();
  const owner = await tok(S.owner);
  const q = await page({ auth: owner });
  await q.goto(url(FRIDAY, "#dash"));
  await q.getByText(/Rest day\. No tasks and no alerts today\./).waitFor();
  await p.context().close(); await q.context().close();
});

test("Supervisor verifies OK in the UI; AT13: adds a weekly task without code", async () => {
  const owner = await tok(S.owner);
  const p = await page({ auth: owner, ctx: { viewport: { width: 1280, height: 900 } } });
  await p.goto(url(SUNDAY, "#occ/" + S.uiDone));
  await p.getByRole("button", { name: "OK", exact: true }).click();
  await p.getByText("Checked: OK").first().waitFor();
  await p.getByText("Checked OK").first().waitFor();
  const d = await call(owner.token, "GET", "/api/hh/occ/" + S.uiDone, undefined, { now: new Date(SUNDAY).toISOString() });
  assert.equal(d.status, "verified_ok");
  assert.equal(d.done_name, "Maria", "staff record unchanged");
  await p.goto(url(SUNDAY, "#tasks"));
  await p.getByRole("button", { name: "+ Add a job" }).click();
  await p.getByLabel("The job (short, simple English)").fill("Clean the bird cage");
  await p.getByRole("button", { name: "One day a week" }).click();
  await p.getByRole("button", { name: "Mon", exact: true }).click();
  await p.getByText("Steps (optional)").click();
  await p.getByLabel("One step per line").fill("Take out the tray.\nWash it.\nPut it back.");
  await p.getByRole("button", { name: "Add", exact: true }).click();
  await p.getByText(/Added\. It starts today/).waitFor();
  const hk = await tok(S.hk);
  const mon = await call(hk.token, "GET", "/api/hh/today?date=2026-12-21", undefined, { now: new Date(SUNDAY).toISOString() });
  assert.ok(mon.tasks.some((x) => x.title === "Clean the bird cage"), "new weekly task is on Monday");
  await p.context().close();
});

test("Tasks: switch a job off and on with one tap; add a one-day job", async () => {
  const owner = await tok(S.owner);
  const p = await page({ auth: owner });
  const now = { now: new Date(SUNDAY).toISOString() };
  await p.goto(url(SUNDAY, "#tasks"));
  await p.getByText(/^Every day \(/).click();
  const sw = p.getByRole("checkbox", { name: "On: Feed the turtle. Check its water" });
  await sw.click();
  await p.getByText(/Removed from the schedule from today/).waitFor();
  let t = (await call(owner.token, "GET", "/api/hh/templates", undefined, now)).items.find((x) => x.code === "task_022");
  assert.equal(t.active, false);
  const mon = await call(owner.token, "GET", "/api/hh/today?date=2026-12-21", undefined, now);
  assert.ok(!mon.tasks.some((x) => x.code === "task_022"), "gone from future days");
  await p.getByText(/^Switched off \(/).click();
  await p.getByRole("checkbox", { name: "On: Feed the turtle. Check its water" }).click();
  await p.getByText(/Back on the schedule/).waitFor();
  t = (await call(owner.token, "GET", "/api/hh/templates", undefined, now)).items.find((x) => x.code === "task_022");
  assert.equal(t.active, true);
  await p.getByRole("button", { name: "+ Add a job" }).click();
  await p.getByLabel("The job (short, simple English)").fill("Wash the guest towels");
  await p.getByRole("button", { name: "One day only" }).click();
  await p.getByLabel("Which day?").fill("2026-12-22");
  await p.getByRole("button", { name: "Add", exact: true }).click();
  await p.getByText(/Added for Tue 22 Dec/).waitFor();
  const tue = await call(owner.token, "GET", "/api/hh/today?date=2026-12-22", undefined, now);
  assert.ok(tue.tasks.some((x) => x.title === "Wash the guest towels" && x.kind === "extra"));
  await p.context().close();
});

test("Cooking: pick a recipe from Dorm Kitchen Atlas for every Monday dinner; she sees it with ingredients", async () => {
  const owner = await tok(S.owner);
  const p = await page({ auth: owner });
  await p.goto(url(SUNDAY, "#cook"));
  await p.locator(".card", { hasText: "Every Monday" }).getByRole("button", { name: "+ Add a meal" }).click();
  await p.getByLabel("Search a recipe").fill("tuna wrap");
  await p.getByRole("button", { name: /Harissa tuna/ }).first().click();
  await p.getByRole("button", { name: "Dinner", exact: true }).click();
  await p.getByLabel("For how many people?").fill("3");
  await p.getByRole("button", { name: "Add to the menu" }).click();
  await p.getByText(/Added to the menu/).waitFor();
  await p.locator(".card", { hasText: "Every Monday" }).getByText(/Dinner:/).waitFor();
  // the recipe page on Dorm Kitchen Atlas shows the button to family only
  await p.goto(base.replace("/household/", "/dorm-kitchen-atlas/"));
  await p.evaluate(() => openRecipe(5));
  await p.locator(".hh-add").waitFor();
  assert.match(await p.locator(".hh-add").getAttribute("href"), /#cook\?add=5$/);
  await p.locator(".hh-add").click();
  await p.getByRole("button", { name: "Add to the menu" }).waitFor();
  await p.context().close();
  const student = await page({ auth: await tok({ email: "outsider@test.local", pw: "Passw0rd-Outsider" }) });
  await student.goto(base.replace("/household/", "/dorm-kitchen-atlas/"));
  await student.evaluate(() => openRecipe(5));
  await student.waitForTimeout(1500);
  assert.equal(await student.locator(".hh-add").count(), 0, "students never see the button");
  await student.context().close();
  const hk = await tok(S.hk);
  const q = await page({ auth: hk });
  // outside dish photos: answer with a tiny picture (the test machine has no internet)
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");
  await q.route(/^https:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await q.goto(url("2026-12-21T09:00:00+03:00", "#today"));
  await q.getByText(/Dinner: Harissa tuna/).first().click();
  await q.getByText(/Cook for 3 people/).first().waitFor();
  await q.getByRole("heading", { name: /You need/ }).waitFor();
  await q.getByText(/74 C/).first().waitFor();
  // dish photo with its credit, and every recipe step and ingredient also in Tagalog
  await q.locator("figure.dish img").waitFor();
  await q.getByText(/Example photo \/ Halimbawang larawan/).waitFor();
  const steps = q.locator("ol.steps li");
  const n = await steps.count();
  assert.ok(n >= 2);
  assert.equal(await q.locator("ol.steps li .tl").count(), n, "each cooking step has Tagalog");
  // an ingredient whose Tagalog is the same word (Hummus, Tempeh...) is written once
  const ingOK = await q.evaluate(async () => {
    const N = (await (await fetch("/sites/household/recipe_tl.json")).json()).names;
    return [...document.querySelectorAll("ul.steps li")].every((li) => { const b = li.querySelector("b").textContent.trim(); return li.querySelector(".tl") || N[b] === b; });
  });
  assert.ok(ingOK, "each ingredient has Tagalog");
  await q.locator(".safety .tl").first().waitFor();
  await q.context().close();
});

test("Our recipes: admin imports the recipes file with photos; the photos show and a dish goes on the menu", async () => {
  const ow = await tok(S.owner);
  const file = path.join(process.env.TMPDIR || "/tmp", "hh_our_recipes_test.json");
  fs.writeFileSync(file, JSON.stringify({ format: "home-tasks-recipes-v1", source: "test plan", recipes: [{ name: "Shakshouka and oats", tl_name: "Shakshouka at oats", meal: "Breakfast", base: 1, time: 10,
    ingredients: [{ name: "Eggs", amount: "1 whole egg + 4 egg whites", tl: "Itlog" }], steps: ["Chop the tomato."], tl_steps: ["Hiwain ang kamatis."], note: "", tl_note: "",
    photo_files: [{ name: "a.jpg", data: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDOooor5s+4P//Z" }, { name: "b.jpg", data: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDOooor5s+4P//Z" }] }] }));
  const p = await page({ auth: ow });
  await p.goto(url(SUNDAY, "#cook"));
  await p.getByRole("heading", { name: /Our recipes/ }).waitFor();
  await p.getByText("Import recipes from a file").click();
  await p.locator("#recfile").setInputFiles(file);
  await p.getByRole("button", { name: "Import" }).click();
  await p.getByText("Imported 1 recipes.").waitFor();
  await p.getByRole("button", { name: "Shakshouka and oats" }).waitFor();
  await p.waitForFunction(() => [...document.querySelectorAll("img[data-rphoto]")].some((i) => i.src.startsWith("blob:") && i.naturalWidth > 0));
  await p.getByRole("button", { name: "Shakshouka and oats" }).click();
  await p.getByText(/Our recipe · Breakfast/).waitFor();
  await p.locator("dialog figure.dish img").waitFor();
  await p.locator("dialog").getByRole("button", { name: "Add to the menu" }).click();
  await p.getByText("Added to the menu. It starts today.").waitFor();
  await p.context().close();
  // she sees the photo and the Tagalog step on the cooking job
  const q = await page({ auth: await tok(S.hk) });
  await q.goto(url(SUNDAY, "#today"));
  await q.getByText(/Breakfast: Shakshouka and oats/).first().click();
  await q.getByText(/Photo from our meal plan/).waitFor();
  await q.getByText("Hiwain ang kamatis.").waitFor();
  await q.waitForFunction(() => { const i = document.querySelector("figure.dish img"); return i && i.src.startsWith("blob:"); });
  await q.context().close();
});

test("Phone alerts page: turn pop-ups on and see how to connect the phone", async () => {
  const hk = await tok(S.hk);
  const p = await page({ auth: hk });
  await p.goto(url(SUNDAY, "#alerts"));
  await p.getByRole("button", { name: "Turn on pop-ups" }).click();
  await p.getByRole("link", { name: "Connect this phone" }).waitFor();
  assert.match(await p.getByRole("link", { name: "Connect this phone" }).getAttribute("href"), /^ntfy:\/\/127\.0\.0\.1:8099\/hh-/);
  await p.getByRole("button", { name: "Turn off" }).click();
  await p.getByRole("button", { name: "Turn on pop-ups" }).waitFor();
  await p.context().close();
});

test("AT11 + AT14: 4-week view totals and printable week/cycle views without clipping", async () => {
  const owner = await tok(S.owner);
  const p = await page({ auth: owner, ctx: { viewport: { width: 1280, height: 900 } } });
  await p.goto(url(SUNDAY, "#cal?v=cycle&d=2026-12-20"));
  await p.getByRole("cell", { name: "Week 4", exact: true }).first().waitFor();
  const rows = await p.locator("table.tbl").first().locator("tbody tr").count();
  assert.equal(rows, 4, "Week 1-4 rows");
  for (const type of ["week", "cycle"]) {
    await p.goto(url(SUNDAY, `#print?type=${type}&d=2026-12-20`));
    await p.getByRole("heading", { name: type === "week" ? /WEEKLY CHECKLIST/ : /MONTHLY AND OCCASIONAL JOBS/ }).waitFor();
    await p.emulateMedia({ media: "print" });
    await p.setViewportSize({ width: 1047, height: 740 }); // A4 landscape minus 10 mm margins, at 96 dpi
    const r = await p.evaluate(() => {
      const W = document.documentElement.clientWidth;
      const over = [...document.querySelectorAll("table, td, th")].filter((el) => el.getBoundingClientRect().right > W + 1 || el.scrollWidth > el.clientWidth + 2).length;
      return { W, scroll: document.documentElement.scrollWidth, over, rows: document.querySelectorAll("table.tbl tbody tr").length, navShown: getComputedStyle(document.querySelector("nav.bottom")).display !== "none" };
    });
    assert.ok(r.scroll <= r.W, `${type}: page wider than paper`);
    assert.equal(r.over, 0, `${type}: clipped cells`);
    assert.ok(r.rows > 5, `${type}: has rows`);
    assert.equal(r.navShown, false, "navigation hidden on paper");
    const pdf = await p.pdf({ format: "A4", landscape: true, preferCSSPageSize: true });
    assert.ok(pdf.length > 5000, type + " PDF made");
    fs.writeFileSync(path.join(path.dirname(process.env.HH_STATE), `print_${type}.pdf`), pdf);
    await p.emulateMedia({ media: "screen" });
    await p.setViewportSize({ width: 1280, height: 900 });
  }
  await p.context().close();
});
