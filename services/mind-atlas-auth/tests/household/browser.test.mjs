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
  await p.getByRole("button", { name: "Sign in" }).click();
  await p.getByRole("heading", { name: /Today/ }).waitFor();
  const stored = await p.evaluate(() => JSON.parse(localStorage.getItem("mind-atlas-auth")));
  assert.equal(stored.record.email, S.hk.email, "uses the same localStorage key as the Atlas sites");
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
  for (const h of ["#today", "#week", "#shop", "#problems", "#end", "#rules", "#rule/06", "#more", "#help", "#task/" + S.uiDone]) {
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
  for (const h of ["#dash", "#tasks", "#repairs", "#more", "#shoplist", "#people", "#settings", "#cal"]) {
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
  await p.getByRole("button", { name: "+ New task" }).click();
  await p.getByLabel("Task (short, simple English)").fill("Clean the bird cage");
  await p.getByLabel("Steps (one per line)").fill("Take out the tray.\nWash it.\nPut it back.");
  await p.getByLabel("How often").selectOption("weekly");
  await p.getByLabel("Weekday (for every week)").selectOption("1");
  await p.getByRole("button", { name: "Add task" }).click();
  await p.getByText("Original V18 words (cannot change)").waitFor();
  const hk = await tok(S.hk);
  const mon = await call(hk.token, "GET", "/api/hh/today?date=2026-12-21", undefined, { now: new Date(SUNDAY).toISOString() });
  assert.ok(mon.tasks.some((x) => x.title === "Clean the bird cage"), "new weekly task is on Monday");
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
