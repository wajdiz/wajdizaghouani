/* Home Tasks: household task app for the housekeeper and the family.
   Same sign-in as the Atlas sites (localStorage "mind-atlas-auth", accounts server atlas-api).
   The server is the source of truth. This browser keeps only: the sign-in, a copy of the
   last screens for offline viewing, and actions waiting to be sent (clearly shown as not sent). */
(function () {
  "use strict";
  // ------------------------------------------------------------ config
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const QS = new URLSearchParams(location.search);
  const ss = { get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} } };
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }, del: (k) => { try { localStorage.removeItem(k); } catch (e) {} } };
  if (LOCAL && QS.get("api")) ss.set("hh-api", QS.get("api"));
  if (LOCAL && QS.get("now")) ss.set("hh-now", QS.get("now"));
  const API = (LOCAL && ss.get("hh-api")) || "https://atlas-api.wajdizaghouani.com";
  const TEST_NOW = LOCAL ? ss.get("hh-now") : null; // only for local tests
  const AK = "mind-atlas-auth";
  const TZ = "Asia/Qatar";
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const h = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const app = $("#app"), nav = $("#nav"), sheet = $("#sheet");
  let auth = null, me = null, rendering = 0;
  try { auth = JSON.parse(ls.get(AK) || "null"); } catch (e) { auth = null; }
  const textSize = ls.get("hh-text") || "";
  if (textSize) document.documentElement.classList.add(textSize);

  // ------------------------------------------------------------ words
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const HK_STATUS = { due: "To do", done: "Done", help: "Waiting for family", notdone: "Not done", verified_ok: "Family checked: OK", redo: "Family asks: clean again", corrected: "Cleaned again", skipped: "Not needed" };
  const FAM_STATUS = { due: "Due", done: "Done (not checked)", help: "Needs help", notdone: "Not done", verified_ok: "Checked OK", redo: "Redo requested", corrected: "Corrected", skipped: "Skipped" };
  const SYM = { due: "☐", done: "✓", help: "?", notdone: "✗", verified_ok: "✓✓", redo: "↺", corrected: "✓↺", skipped: "–" };
  const REPAIR = { reported: "Told the family", approved: "Family says: you can call", called: "Called", visit_scheduled: "Visit booked", work_done: "Work done. Family will check", closed: "Fixed and closed", cancelled: "Cancelled" };
  const REPAIR_FAM = { reported: "Reported: needs approval", approved: "Approved: call the vendor", called: "Called", visit_scheduled: "Visit scheduled", work_done: "Work done: confirm and close", closed: "Closed", cancelled: "Cancelled" };
  const SHOP = { requested: "Asked", approved: "Family will buy", bought: "Bought", not_needed: "Not needed", cancelled: "Cancelled" };
  const FOOD = { use_soon: "Use soon", spoiled: "Bad or spoiled", expired: "Expired", meat_leak: "Meat juice leak", other: "Other" };
  const FOODST = { open: "Sent to family", seen: "Family saw it", done: "Done" };
  const MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"];
  const ROLE = { owner: "Admin", supervisor: "Family", housekeeper: "Housekeeper" };
  const URG = { normal: "Normal", soon: "Soon", today: "Today" };
  const FREQ = { daily: "Every working day", weekly: "Every week", weekly_any: "Once a week (any day)", monthly: "Once a month (week 1-4)", every_3_months: "Every 3 months", every_6_months: "Every 6 months" };
  const ACT = { done: "marked Done", help: "asked for help", notdone: "marked Not done", undo: "undid the report", verified_ok: "checked: OK", redo: "asked to clean again", corrected: "correction done", created_redo: "made a correction task", created_moved: "moved here", moved: "moved to another day", skipped: "skipped", help_answered: "answered", assigned: "reassigned", created_extra: "added this job", correction_undone: "correction undone" };
  const fmtDay = (d, long) => { if (!d) return ""; const x = new Date(d + "T00:00:00Z"); return (long ? DAYS[x.getUTCDay()] : DAYS[x.getUTCDay()].slice(0, 3)) + " " + x.getUTCDate() + " " + MONTHS[x.getUTCMonth()]; };
  const toDate = (s) => new Date(String(s).replace(" ", "T"));
  const fmtTime = (s) => s ? toDate(s).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: TZ }) : "";
  const fmtWhen = (s) => s ? toDate(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ }) : "";
  const addDays = (s, n) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dow = (s) => new Date(s + "T00:00:00Z").getUTCDay();
  const isFam = () => me && (me.role === "supervisor" || me.role === "owner");
  // Practice: an admin or family member sees the housekeeper screens. Nothing is sent; changes live in this tab only.
  let practice = ss.get("hh-practice") === "1";
  const asHK = () => !isFam() || (practice && isFam());
  const inPractice = () => practice && isFam();
  const loadP = () => { try { return JSON.parse(ss.get("hh-pstate") || "{}"); } catch (e) { return {}; } };
  const saveP = (p) => ss.set("hh-pstate", JSON.stringify(p));
  const OPENST = ["due", "help", "notdone"];
  function practiceAct(path, body) {
    const P = loadP(); P.t = P.t || {}; P.shop = P.shop || []; P.food = P.food || []; P.rep = P.rep || [];
    const now = new Date().toISOString(); let m;
    if ((m = path.match(/^\/api\/hh\/occ\/([^/]+)$/))) { const a = body.action; P.t[m[1]] = a === "undo" ? { status: "due", done_at: "" } : { status: a, done_at: a === "done" ? now : "", done_note: body.note || "" }; }
    else if (path === "/api/hh/shopping") P.shop.unshift({ id: "p" + Date.now(), item: body.item, quantity: body.quantity || "", urgency: body.urgency || "normal", status: "requested", times_asked: 1, requested_by: auth.record.id, created: now });
    else if ((m = path.match(/^\/api\/hh\/shopping\/(.+)$/))) { const x = P.shop.find((y) => y.id === m[1]); if (x) x.status = body.status; }
    else if (path === "/api/hh/food") P.food.unshift({ id: "p" + Date.now(), item: body.item, issue: body.issue, note: body.note || "", status: "open", created: now });
    else if (path === "/api/hh/repairs") P.rep.unshift({ id: "p" + Date.now(), room: body.room, description: body.description, urgency: body.urgency, status: "reported", created: now });
    else if ((m = path.match(/^\/api\/hh\/repairs\/(.+)$/))) { const x = P.rep.find((y) => y.id === m[1]); if (x) { x.status = { visit: "visit_scheduled", called: "called", work_done: "work_done", not_fixed: "approved" }[body.step] || x.status; if (body.visit_at) x.visit_at = body.visit_at; } }
    else if (path === "/api/hh/shift") P.shift = { created: now, note: body.note || "" };
    saveP(P);
    return { ok: true, data: {}, practice: true };
  }
  function overlay(path, j) {
    const P = loadP(), T = P.t || {};
    const fix = (t) => { if (T[t.id]) Object.assign(t, T[t.id]); return t; };
    const open = (x) => OPENST.includes(x.status);
    if (path.indexOf("/api/hh/today") === 0 && j.tasks) { j.tasks.forEach(fix); j.week_jobs.forEach(fix); j.counts = { total: j.tasks.length, left: j.tasks.filter(open).length, week_total: j.week_jobs.length, week_left: j.week_jobs.filter(open).length }; }
    else if (path.indexOf("/api/hh/week") === 0) { j.days.forEach((d) => d.tasks.forEach(fix)); j.week_jobs.forEach(fix); }
    else if (path.indexOf("/api/hh/occ/") === 0) { fix(j); j.events = []; j.has_photo = false; }
    else if (path === "/api/hh/shopping") j.items = (P.shop || []).concat(j.items);
    else if (path === "/api/hh/food") j.items = (P.food || []).concat(j.items);
    else if (path === "/api/hh/repairs") j.items = (P.rep || []).concat(j.items);
    else if (path.indexOf("/api/hh/shift") === 0 && !j.rest) { j.sent = P.shift || null; j.summary.unfinished = j.summary.unfinished.filter((x) => !T[x.id] || open(T[x.id])); }
    else if (path === "/api/hh/mine") j.items = [];
    return j;
  }
  const isOwner = () => me && me.role === "owner";

  // ------------------------------------------------------------ toast, sheet
  function toast(t) { if (inPractice() && !/practice/i.test(t)) t += " (practice: not saved)"; const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 3200); }
  function openSheet(html, onSubmit) {
    sheet.innerHTML = `<div class="in">${html}<div class="row" style="margin-top:12px"><button class="btn line" type="button" data-close>${L("Close")}</button></div></div>`;
    if (!sheet.open) sheet.showModal();
    const f = $("form", sheet);
    if (f && onSubmit) f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const b = $("button[type=submit]", f); if (b) b.disabled = true;
      try { await onSubmit(f); } catch (err) { showErr(err, f); } finally { if (b) b.disabled = false; }
    });
    const first = $("input:not([type=hidden]),textarea,select", sheet); if (first && !first.classList.contains("noauto")) setTimeout(() => first.focus(), 50);
  }
  sheet.addEventListener("click", (e) => {
    if (e.target === sheet || e.target.closest("[data-close]")) sheet.close();
    const chip = e.target.closest(".chip[data-v]");
    if (chip) { const g = chip.parentElement; $$(".chip", g).forEach((c) => c.setAttribute("aria-pressed", String(c === chip))); const inp = $("input[name=" + g.dataset.name + "]", sheet); if (inp) inp.value = chip.dataset.v;
      if (g.dataset.name === "freq" || g.dataset.name === "when") $$("[data-show-for]", sheet).forEach((el) => { el.hidden = !el.dataset.showFor.split(" ").includes(chip.dataset.v); });
      if (g.dataset.name === "rmeal" && $("#rres")) $("#rres").innerHTML = recipeList(filterRecipes($("#rq").value, chip.dataset.v)); }
  });
  sheet.addEventListener("input", (e) => { if (e.target.id === "rq" && RECIPES) $("#rres").innerHTML = recipeList(filterRecipes(e.target.value, ($("input[name=rmeal]", sheet) || {}).value || "")); });
  function chips(name, opts, val, tr) {
    return `<div class="chips" role="group" data-name="${name}">${Object.keys(opts).map((k) => `<button type="button" class="chip" data-v="${h(k)}" aria-pressed="${k === val}">${tr ? L(opts[k]) : h(opts[k])}</button>`).join("")}</div><input type="hidden" name="${name}" value="${h(val || "")}">`;
  }
  function showErr(err, where) {
    const msg = (err && err.message) || "Something went wrong.";
    let p = where && $(".err", where);
    if (where && !p) { p = document.createElement("p"); p.className = "err banner bad"; where.appendChild(p); }
    if (p) p.textContent = msg; else toast(msg);
  }

  // ------------------------------------------------------------ network
  async function api(method, path, body, opt) {
    opt = opt || {};
    const headers = {};
    if (auth && auth.token) headers.Authorization = auth.token;
    if (TEST_NOW) headers["X-HH-Now"] = TEST_NOW;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
    let r;
    try { r = await fetch(API + path, { method, headers, body: payload, cache: "no-store" }); }
    catch (e) { const err = new Error("No internet. Try again later."); err.offline = true; throw err; }
    if (opt.blob) { if (!r.ok) { const err = new Error("Photo not available."); err.status = r.status; throw err; } return r.blob(); }
    let j = null; try { j = await r.json(); } catch (e) {}
    if (r.status === 401 && path.indexOf("/api/hh/") === 0) { signOut(true); render(); }
    if (!r.ok) { const err = new Error((j && j.message) || "Something went wrong."); err.status = r.status; err.data = j && j.data; throw err; }
    return j;
  }
  // GET with an offline copy
  async function get(path) {
    const key = "hh-c:" + (auth && auth.record ? auth.record.id : "") + ":" + path;
    try {
      const j = await api("GET", path);
      ls.set(key, JSON.stringify({ t: Date.now(), j }));
      setOffline(false);
      return inPractice() ? overlay(path, j) : j;
    } catch (err) {
      if (!err.offline) throw err;
      setOffline(true);
      const c = ls.get(key);
      if (c) { const o = JSON.parse(c); o.j._cached = o.t; return o.j; }
      throw err;
    }
  }
  let offline = false;
  function setOffline(v) { if (offline !== v) { offline = v; paintQueue(); } }

  // ------------------------------------------------------------ queue of actions not yet sent
  const qKey = () => "hh-q:" + (auth && auth.record ? auth.record.id : "");
  const loadQ = () => { try { return JSON.parse(ls.get(qKey()) || "[]"); } catch (e) { return []; } };
  const saveQ = (q) => { if (!ls.set(qKey(), JSON.stringify(q))) { const small = q.map((x) => Object.assign({}, x, { photo: null })); ls.set(qKey(), JSON.stringify(small)); toast("Photo too big to keep offline. The rest will be sent."); } };
  const cid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  function pendingFor(id) { return loadQ().filter((x) => x.ref === id); }
  // send one action: queue it first, then try. The UI shows "Sending" until the server answers.
  async function act(path, body, ref, photoData) {
    if (inPractice()) return practiceAct(path, body || {});
    body = Object.assign({ client_id: cid() }, body);
    const item = { id: body.client_id, path, body, ref: ref || "", photo: photoData || null, at: Date.now(), tries: 0 };
    const q = loadQ(); q.push(item); saveQ(q); paintQueue();
    const res = await sendItem(item);
    return res;
  }
  async function sendItem(item) {
    let body = item.body;
    if (item.photo) { const fd = new FormData(); for (const k in item.body) fd.set(k, item.body[k]); fd.set("photo", dataToBlob(item.photo), "photo.jpg"); body = fd; }
    try {
      const r = await api("POST", item.path, body);
      dropQ(item.id); setOffline(false);
      return { ok: true, data: r };
    } catch (err) {
      if (err.offline) { bumpQ(item.id); setOffline(true); return { ok: false, queued: true }; }
      if (err.status >= 500 || err.status === 429) { bumpQ(item.id); return { ok: false, queued: true }; }
      dropQ(item.id); // the server said no: show why, do not retry
      return { ok: false, error: err };
    } finally { paintQueue(); }
  }
  function dropQ(id) { saveQ(loadQ().filter((x) => x.id !== id)); }
  function bumpQ(id) { const q = loadQ(); const x = q.find((y) => y.id === id); if (x) { x.tries++; saveQ(q); } }
  let flushing = false;
  async function flush() {
    if (flushing || !auth || inPractice()) return; flushing = true;
    let sent = 0;
    try {
      for (const it of loadQ()) {
        const r = await sendItem(it);
        if (r.queued) break;
        sent++;
        if (r.error) toast("Not saved: " + r.error.message);
      }
    } finally { flushing = false; }
    if (sent && !loadQ().length && document.visibilityState === "visible") softRefresh();
  }
  window.addEventListener("online", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") flush(); });
  setInterval(() => { if (loadQ().length) flush(); }, 20000);
  function paintQueue() {
    const n = loadQ().length;
    let b = $("#qbar");
    if (!n && !offline) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("div"); b.id = "qbar"; b.className = "banner warn noprint"; b.setAttribute("role", "status"); app.prepend(b); }
    b.innerHTML = (offline ? "No internet. " : "") + (n ? `${n} ${n === 1 ? "thing is" : "things are"} <u>not sent yet</u>. ${offline ? "They will send when the internet is back." : "Sending…"} <button class="linkbtn" data-a="flush">Try now</button>` : "You see a saved copy.");
  }
  function dataToBlob(d) { const [m, b64] = d.split(","); const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: m.split(":")[1].split(";")[0] }); }
  async function shrinkPhoto(file) {
    if (!file) return null;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const s = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL("image/jpeg", 0.78);
    } catch (e) {
      return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
    } finally { URL.revokeObjectURL(url); }
  }
  async function photoOf(f) { const inp = $("input[type=file]", f); return inp && inp.files && inp.files[0] ? shrinkPhoto(inp.files[0]) : null; }
  const photoInput = (label) => `<label class="f">${label ? h(label) : L("Photo (you can skip)")}<input class="i noauto" type="file" name="photo" accept="image/*" capture="environment"></label><p class="small muted">${L("Only the job or the problem. No people, no bedrooms, no papers.")}</p>`;
  async function showPhoto(id, el) {
    try { const b = await api("GET", "/api/hh/photo/" + id, undefined, { blob: true }); const img = document.createElement("img"); img.className = "ph"; img.alt = "Photo"; img.src = URL.createObjectURL(b); el.replaceWith(img); }
    catch (e) { el.textContent = e.message; }
  }

  // ------------------------------------------------------------ sign-in (shared with the Atlas sites)
  function saveAuth(r) { auth = { token: r.token, record: { id: r.record.id, email: r.record.email, name: r.record.name || "", verified: !!r.record.verified } }; ls.set(AK, JSON.stringify(auth)); }
  function signOut(quiet) { auth = null; me = null; ls.del(AK); if (!quiet) toast("Signed out."); }
  async function refreshAuth() {
    try { saveAuth(await api("POST", "/api/collections/users/auth-refresh")); return true; }
    catch (e) { if (e.offline) return true; if (e.status === 401 || e.status === 403 || e.status === 404) signOut(true); return false; }
  }
  function pinSheet(pin) {
    const link = location.origin + location.pathname;
    return `<h2 id="sheetT">Her PIN</h2><p>Write it on paper for her:</p><p class="pinshow" style="font-size:2em;font-weight:800;letter-spacing:.2em">${h(pin)}</p>
      <p>On her phone: open <b>${h(link)}</b>, type the PIN, press Sign in. Then add the page to the home screen.</p>
      <p class="small muted">Shown once; only a coded copy is saved. Lost it? Press "New PIN" on this page.</p>`;
  }
  function joinCode() { const m = location.hash.match(/join=([A-Za-z0-9-]+)/); return m ? m[1].toUpperCase() : ""; }
  function viewSignIn(mode) {
    nav.hidden = true;
    const code = joinCode();
    mode = mode || (code ? "new" : "in");
    app.innerHTML = `<div class="top"><h1>Home Tasks<span class="sub">${L("Household jobs, shopping and repairs")}</span></h1></div>
    ${code ? `<div class="banner info">${L("You have a code: {c}.", { c: code })} ${mode === "new" ? L("Make your account first.") : L("Sign in first.")}</div>` : ""}
    ${mode === "in" && !code ? `<div class="card"><form id="pf" novalidate>
      <h2>${L("Housekeeper: sign in with your PIN")}</h2>
      <label class="f">PIN<input class="i pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" maxlength="6" required></label>
      <button class="btn go full" type="submit" style="margin-top:14px">${L("Sign in")}</button>
      <p class="err banner bad" hidden></p></form></div>` : ""}
    <div class="card"><form id="sf" novalidate>
      ${mode === "in" && !code ? `<p class="small muted">${L("Family: sign in with email.")}</p>` : ""}
      <h2>${mode === "new" ? L("Make your account") : mode === "reset" ? L("New password") : L("Sign in")}</h2>
      ${mode === "new" ? `<label class="f">${L("Your name")}<input class="i" name="name" autocomplete="name" maxlength="80" required></label>` : ""}
      <label class="f">Email<input class="i" name="email" type="email" autocomplete="email" inputmode="email" required></label>
      ${mode === "reset" ? "" : `<label class="f">Password<input class="i" name="password" type="password" autocomplete="${mode === "new" ? "new-password" : "current-password"}" minlength="8" required></label>`}
      <button class="btn go full" type="submit" style="margin-top:14px">${mode === "new" ? L("Make account") : mode === "reset" ? L("Send me a link") : L("Sign in")}</button>
      <p class="err banner bad" hidden></p>
    </form>
    <div class="row" style="margin-top:6px">
      ${mode !== "in" ? `<button class="linkbtn" data-mode="in">${L("I have an account: sign in")}</button>` : ""}
      ${mode === "in" ? `<button class="linkbtn" data-mode="new">${L("Make a new account")}</button>` : ""}
      ${mode === "in" ? `<button class="linkbtn" data-mode="reset">${L("Forgot password?")}</button>` : ""}
    </div></div>
    <p class="small muted">${L("This is a private page for one household. You stay signed in on this phone.")} Your account is the same as on the other wajdizaghouani.com sites.</p>`;
    $$("[data-mode]").forEach((b) => b.addEventListener("click", () => viewSignIn(b.dataset.mode)));
    const pf = $("#pf");
    if (pf) pf.addEventListener("submit", async (e) => {
      e.preventDefault();
      const err = $(".err", pf), btn = $("button[type=submit]", pf), pin = pf.elements.pin.value.replace(/\D/g, "");
      err.hidden = true;
      if (pin.length !== 6) { err.textContent = Lp("The PIN has 6 numbers."); err.hidden = false; return; }
      btn.disabled = true;
      try { saveAuth(await api("POST", "/api/hh/pin", { pin })); await start(); }
      catch (ex) { err.textContent = ex.status === 429 && !/PIN/.test(ex.message) ? Lp("Too many tries. Wait one minute.") : ex.message; err.hidden = false; pf.elements.pin.value = ""; }
      finally { btn.disabled = false; }
    });
    $("#sf").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target, err = $(".err", f), btn = $("button[type=submit]", f);
      const v = (n) => (f.elements[n] ? f.elements[n].value.trim() : "");
      const email = v("email"), pw = f.elements.password ? f.elements.password.value : "";
      err.hidden = true;
      const say = (t) => { err.textContent = t; err.hidden = false; };
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say(Lp("Please type a good email."));
      if (mode !== "reset" && pw.length < 8) return say(Lp("The password needs at least 8 letters or numbers."));
      if (mode === "new" && !v("name")) return say(Lp("Please type your name."));
      btn.disabled = true;
      try {
        if (mode === "reset") { await api("POST", "/api/collections/users/request-password-reset", { email }); say(Lp("If this email has an account, we sent a link. Look in your email (also spam).")); err.className = "err banner ok"; return; }
        if (mode === "new") { await api("POST", "/api/collections/users/records", { name: v("name"), email, password: pw, passwordConfirm: pw }); try { await api("POST", "/api/collections/users/request-verification", { email }); } catch (x) {} }
        saveAuth(await api("POST", "/api/collections/users/auth-with-password", { identity: email, password: pw }));
        await start();
      } catch (ex) {
        let m = ex.message;
        if (ex.status === 400 && mode === "in") m = Lp("Wrong email or password.");
        if (ex.data && ex.data.email) m = Lp("This email already has an account. Sign in instead.");
        if (ex.status === 429) m = Lp("Too many tries. Wait one minute.");
        say(m);
      } finally { btn.disabled = false; }
    });
  }
  function viewNoHousehold() {
    nav.hidden = true;
    const code = joinCode();
    app.innerHTML = `<div class="top"><h1>Home Tasks<span class="sub">Signed in as ${h(me.user.email)}</span></h1><button class="iconbtn" data-a="signout">Sign out</button></div>
    ${me.can_join_admin ? `<div class="card"><h2>You are on the admin list</h2>${me.user.verified ? `<button class="btn go full" data-a="joinadmin">Join as admin</button>` :
      `<p>Please confirm your email first. We sent a link to <b>${h(me.user.email)}</b> (look in spam too). Then come back here.</p><div class="row"><button class="btn line" data-a="verify">Send the link again</button><button class="btn go" data-a="reload">I confirmed it</button></div>`}</div>` : ""}
    <div class="card"><form id="jf"><h2>${L("Type your code")}</h2><p class="muted">${L("The family gives you a code.")}</p>
      <label class="f">Code<input class="i" name="code" value="${h(code)}" autocapitalize="characters" autocomplete="off" maxlength="20" required></label>
      <button class="btn go full" type="submit" style="margin-top:12px">${L("Join")}</button></form></div>
    ${me.can_setup ? `<div class="card"><form id="hf"><h2>Owner: create the household</h2>
      <label class="f">Household name<input class="i" name="name" value="Our home" maxlength="120"></label>
      <label class="f">Your name in the app<input class="i" name="display_name" value="${h(me.user.name || "")}" maxlength="80"></label>
      <button class="btn info full" type="submit" style="margin-top:12px">Create household</button></form></div>` : ""}`;
    $("#jf").addEventListener("submit", async (e) => { e.preventDefault(); try { await api("POST", "/api/hh/join", { code: e.target.elements.code.value }); history.replaceState(null, "", location.pathname + location.search); await start(); } catch (err) { showErr(err, e.target); } });
    const hf = $("#hf");
    if (hf) hf.addEventListener("submit", async (e) => { e.preventDefault(); try { await api("POST", "/api/hh/setup", { name: hf.elements.name.value, display_name: hf.elements.display_name.value }); location.hash = "#settings"; await start(); } catch (err) { showErr(err, hf); } });
  }

  // ------------------------------------------------------------ navigation
  function paintNav(route) {
    const hk = [["today", "☀️", "Today"], ["week", "📅", "This week"], ["shop", "🛒", "Shopping"], ["problems", "🔧", "Problems"]];
    const fam = [["dash", "🏠", "Home"], ["cal", "📅", "Calendar"], ["tasks", "📋", "Tasks"], ["cook", "🍳", "Cooking"], ["more", "☰", "More"]];
    const items = asHK() ? hk : fam;
    nav.innerHTML = items.map(([r, ic, t]) => `<a href="#${r}" ${route === r ? 'aria-current="page"' : ""}><span class="ic" aria-hidden="true">${ic}</span>${asHK() ? L(t) : t}</a>`).join("");
    nav.hidden = false;
  }
  function parseRoute() {
    const raw = location.hash.replace(/^#/, "");
    const [path, query] = raw.split("?");
    const parts = path.split("/");
    return { name: parts[0] || (asHK() ? "today" : "dash"), id: parts[1] || "", q: new URLSearchParams(query || "") };
  }
  let lastRoute = "";
  async function render() {
    const my = ++rendering;
    if (sheet.open) sheet.close();
    const rk = location.hash.split("?")[0];
    if (rk !== lastRoute && me && me.member) app.innerHTML = '<p class="muted" style="padding:40px 0">Loading…</p>';
    lastRoute = rk;
    if (!auth) return viewSignIn();
    if (!me) { try { me = await get("/api/hh/me"); } catch (e) { app.innerHTML = `<div class="banner bad">${h(e.message)}</div><button class="btn line" data-a="reload">Try again</button>`; return; } }
    if (!me.member) return viewNoHousehold();
    const r = parseRoute();
    document.body.classList.toggle("wide", !asHK() && ["cal", "print", "audit", "review"].includes(r.name));
    paintNav(r.name === "task" ? "today" : r.name === "occ" || r.name === "repair" ? (asHK() ? "today" : "dash") : r.name);
    const V = asHK() ? HKV : FAMV;
    const fn = V[r.name] || V[asHK() ? "today" : "dash"];
    try {
      const html = await fn(r);
      if (my !== rendering) return;
      if (html !== undefined) app.innerHTML = (inPractice() ? `<div class="banner warn noprint" role="note">👀 <b>Practice.</b> You see what the housekeeper sees. Nothing is saved or sent. <button class="linkbtn" data-a="practicereset">Start again</button> <button class="linkbtn" data-a="practiceoff">Exit practice</button></div>` : "") + html;
      paintQueue();
      const c = $("[data-cached]");
      if (c) c.textContent = "Saved copy from " + fmtWhen(new Date(+c.dataset.cached).toISOString());
      $$("[data-photo]").forEach((el) => showPhoto(el.dataset.photo, el));
      window.scrollTo(0, r.keep ? window.scrollY : 0);
    } catch (e) {
      if (my !== rendering) return;
      app.innerHTML = `<div class="banner bad" role="alert">${h(e.message)}</div><button class="btn line" data-a="reload">Try again</button>`;
    }
  }
  let refreshT = 0;
  function softRefresh() { clearTimeout(refreshT); refreshT = setTimeout(() => { if (sheet.open) return softRefresh(); const y = window.scrollY; render().then(() => window.scrollTo(0, y)); }, 150); }
  window.addEventListener("hashchange", render);
  const cachedNote = (d) => d && d._cached ? `<p class="small muted" data-cached="${d._cached}"></p>` : "";
  const header = (title, sub, extra) => `<div class="top"><h1>${title}${sub ? `<span class="sub">${sub}</span>` : ""}</h1>${extra || ""}${asHK() ? `<a class="iconbtn" href="#more" aria-label="More">☰ ${L("More")}</a>` : ""}</div>`;

  // ------------------------------------------------------------ housekeeper views
  // ------------------------------------------------------------ English + Tagalog for the housekeeper screens
  const TLD = {
    "Today": "Ngayon", "This week": "Ngayong linggo", "Shopping": "Pamimili", "Problems": "Mga problema", "More": "Iba pa",
    "✓ Done": "✓ Tapos na", "Problem?": "May problema?", "Undo": "Bawiin", "Done": "Tapos", "Cleaned again": "Nalinis ulit",
    "Family checked: OK": "Tiningnan ng pamilya: OK", "Waiting for family": "Hinihintay ang pamilya", "Not done": "Hindi nagawa",
    "Family asks: clean again (see the new job)": "Sabi ng pamilya: linisin ulit (tingnan ang bagong trabaho)", "Not needed today": "Hindi kailangan ngayon",
    "Sending…": "Ipinapadala…", "Not sent yet. It will send when the internet is back.": "Hindi pa naipadala. Ipapadala ito kapag may internet na.",
    "Clean again": "Linisin ulit", "Moved here": "Inilipat dito", "Extra job": "Dagdag na trabaho", "Important": "Mahalaga", "Family answered": "Sumagot ang pamilya",
    "From {d}": "Mula {d}", "By {d}": "Hanggang {d}", "🍳 Cooking · for {n}": "🍳 Pagluluto · para sa {n}",
    "Week {n}": "Linggo {n}", "Break time. Rest now.": "Oras ng pahinga. Magpahinga ka.", "Your work time is over. Rest.": "Tapos na ang oras ng trabaho mo. Magpahinga ka.",
    "{n} jobs left": "{n} trabaho pa", "{n} jobs left of {t}": "{n} trabaho pa sa {t}", "of {n}": "sa {n}", "All jobs for today are reported. Thank you!": "Naiulat na lahat ng trabaho ngayong araw. Salamat!",
    "📅 Jobs for this week: {n} left": "📅 Mga trabaho ngayong linggo: {n} pa", "Do them on any day this week.": "Gawin sa kahit anong araw ngayong linggo.",
    "Finished and reported ({n})": "Tapos at naiulat ({n})", "🌙 End of day: tell the family": "🌙 Katapusan ng araw: sabihin sa pamilya",
    "Today is Friday. Your day off.": "Biyernes ngayon. Araw ng pahinga mo.", "Today is a day off.": "Araw ng pahinga ngayon.",
    "No jobs and no report today. Rest well.": "Walang trabaho at walang report ngayon. Magpahinga nang mabuti.",
    "Jobs for this week": "Mga trabaho ngayong linggo", "Do these on any working day this week.": "Gawin ito sa kahit anong araw ng trabaho ngayong linggo.",
    "No week jobs.": "Walang trabaho para sa linggo.", "Friday: your day off": "Biyernes: araw ng pahinga mo", "Day off": "Araw ng pahinga", "No jobs. Rest well.": "Walang trabaho. Magpahinga nang mabuti.",
    "{n} left of {t}": "{n} pa sa {t}", "← Back": "← Bumalik", "Family says: {x}": "Sabi ng pamilya: {x}", "Family answer: {x}": "Sagot ng pamilya: {x}",
    "Any day until {d}": "Kahit anong araw hanggang {d}", "Steps": "Mga hakbang", "⚠️ Be safe": "⚠️ Mag-ingat", "Read the rules": "Basahin ang mga patakaran",
    "Original words": "Orihinal na salita", "Finished?": "Tapos na?", "Note (you can skip)": "Tala (puwedeng laktawan)", "Problem with this job?": "May problema sa trabahong ito?",
    "You can report this job on its day.": "Maiuulat mo ang trabahong ito sa araw nito.", "Loading photo…": "Kinukuha ang litrato…",
    "Cook for {n} people. The recipe is for 1 person: use {n} times each amount.": "Magluto para sa {n} tao. Ang recipe ay para sa 1 tao: gamitin nang {n} beses ang bawat sukat.",
    "About {m} minutes for one.": "Mga {m} minuto para sa isa.", "You need": "Kailangan mo", "Allergens: {x}": "Allergen: {x}",
    "Food and shopping": "Pagkain at pamimili", "Tell the family": "Sabihin sa pamilya", "🛒 Need to buy": "🛒 Kailangang bilhin", "🍌 Food problem": "🍌 Problema sa pagkain",
    "Shopping list": "Listahan ng bibilhin", "Nothing asked.": "Walang hiningi.", "Older ({n})": "Mas luma ({n})", "Food alerts": "Babala sa pagkain", "No food alerts.": "Walang babala sa pagkain.",
    "⚠️ Food safety": "⚠️ Kaligtasan sa pagkain", "If you are not sure food is safe, do NOT serve it. Tell the family.": "Kung hindi sigurado na ligtas ang pagkain, HUWAG itong ihain. Sabihin sa pamilya.",
    "Do not taste old food to check it.": "Huwag tikman ang lumang pagkain para malaman kung sira.",
    "If raw meat touches cooked food, stop. Do not serve that food. Ask the family.": "Kung dumikit ang hilaw na karne sa lutong pagkain, huminto. Huwag ihain ang pagkaing iyon. Magtanong sa pamilya.",
    "All food rules": "Lahat ng patakaran sa pagkain", "Problems and repairs": "Mga problema at pagkumpuni", "Broken things, leaks, not working": "Sirang gamit, tagas, hindi gumagana",
    "⚠️ Report a problem": "⚠️ Mag-ulat ng problema", "If it is unsafe, tell the family immediately.": "Kung delikado, sabihin agad sa pamilya.",
    "Do not fix electrical problems or dangerous leaks yourself.": "Huwag ayusin nang mag-isa ang problema sa kuryente o mapanganib na tagas.",
    "Call maintenance ONLY when the family says yes.": "Tumawag LAMANG sa maintenance kapag pumayag ang pamilya.",
    "Do not agree a price, pay money or let unknown workers in.": "Huwag makipagkasundo sa presyo, magbayad o magpapasok ng hindi kilalang trabahador.",
    "No open problems.": "Walang bukas na problema.", "Fixed and closed ({n})": "Naayos at sarado ({n})", "Danger": "Delikado", "Urgent": "Madalian", "Normal": "Karaniwan",
    "Visit: {x}": "Pagbisita: {x}", "Next check: {d}": "Susunod na pagtingin: {d}", "Wait. The family will say if you can call.": "Maghintay. Sasabihin ng pamilya kung puwede kang tumawag.",
    "📞 Call {x}": "📞 Tawagan si {x}", "What did they say?": "Ano ang sinabi nila?", "Write what happened": "Isulat ang nangyari", "Problem": "Problema",
    "End of day": "Katapusan ng araw", "Today is your day off": "Araw ng pahinga mo ngayon", "No report today. Rest well.": "Walang report ngayon. Magpahinga nang mabuti.",
    "Sent at {t}. You can send again if something changed.": "Naipadala nang {t}. Puwede kang magpadala ulit kung may nagbago.",
    "Jobs not finished ({n})": "Mga trabahong hindi natapos ({n})", "All reported. Good work!": "Naiulat lahat. Magaling!", "Food to use soon": "Pagkaing dapat gamitin agad",
    "None.": "Wala.", "To buy": "Bibilhin", "Nothing.": "Wala.", "Repairs": "Pagkumpuni", "Anything else? (you can skip)": "May iba pa? (puwedeng laktawan)",
    "📨 Send to the family": "📨 Ipadala sa pamilya", "My work": "Ang trabaho ko", "Last 14 days": "Huling 14 na araw", "Done {t}": "Tapos {t}", "Cleaned again {t}": "Nalinis ulit {t}",
    "Family: OK": "Pamilya: OK", "Family: clean again": "Pamilya: linisin ulit", "Nothing yet.": "Wala pa.", "Family: {x}": "Pamilya: {x}", "asked {n} times": "{n} beses hiningi", "Cancel": "Kanselahin",
    "Cooking": "Pagluluto", "Example photo": "Halimbawang larawan", "Photo from our meal plan": "Larawan mula sa aming meal plan",
    "Cook for {n} people. This recipe makes {b} portions.": "Magluto para sa {n} tao. Ang recipe na ito ay para sa {b} bahagi.", "Use each amount × {f}.": "Gamitin ang bawat sukat × {f}.", "About {m} minutes.": "Mga {m} minuto.", "What to cook each day": "Ano ang lulutuin bawat araw", "Nothing planned.": "Walang nakaplano.", "Special days": "Espesyal na araw", "for {n}": "para sa {n}",
    "House rules": "Mga patakaran sa bahay", "Read and follow": "Basahin at sundin", "Rules": "Mga patakaran", "No rules yet. The owner imports them.": "Wala pang patakaran.", "From: {x}": "Mula sa: {x}",
    "🌙 End of day": "🌙 Katapusan ng araw", "🍳 This week's cooking": "🍳 Lutuin ngayong linggo", "🔔 Phone alerts": "🔔 Alerto sa telepono", "📖 House rules": "📖 Mga patakaran sa bahay",
    "✔️ My work": "✔️ Ang trabaho ko", "❓ How to use": "❓ Paano gamitin", "Text size": "Laki ng letra", "Language": "Wika", "Sign out": "Mag-sign out", "Signed in as {x}": "Naka-sign in bilang {x}",
    "How to use": "Paano gamitin",
    "TODAY shows your jobs for today.": "Ipinapakita ng TODAY ang mga trabaho mo ngayon.", "Finished a job? Press ✓ Done.": "Tapos na ang trabaho? Pindutin ang ✓ Done.",
    "A problem with a job? Press Problem?. Choose \"Ask the family\" or \"I could not do it\".": "May problema sa trabaho? Pindutin ang Problem?. Piliin ang \"Magtanong sa pamilya\" o \"Hindi ko nagawa\".",
    "Press the job name to see the steps.": "Pindutin ang pangalan ng trabaho para makita ang mga hakbang.", "THIS WEEK: jobs for any day this week.": "THIS WEEK: mga trabaho para sa kahit anong araw ngayong linggo.",
    "SHOPPING: tell the family what to buy, and food to use soon.": "SHOPPING: sabihin sa pamilya kung ano ang bibilhin, at ang pagkaing dapat gamitin agad.",
    "PROBLEMS: tell the family about broken things.": "PROBLEMS: sabihin sa pamilya ang mga sirang gamit.", "Before you finish, open End of day and press Send.": "Bago matapos, buksan ang End of day at pindutin ang Send.",
    "Friday is your day off. No jobs, no report.": "Ang Biyernes ay araw ng pahinga mo. Walang trabaho, walang report.",
    "\"Not sent yet\" means no internet. Keep the app open later. It will send.": "Ang \"Hindi pa naipadala\" ay walang internet. Buksan ulit ang app mamaya. Ipapadala ito.",
    "Phone alerts": "Alerto sa telepono", "Get a pop-up reminder on this phone": "Makatanggap ng paalala sa teleponong ito", "Pop-ups on this phone": "Pop-up sa teleponong ito", "On.": "Naka-on.",
    "Turn on pop-ups": "I-on ang pop-up", "Turn off": "I-off", "Send a test": "Magpadala ng test", "Also send them by email": "Ipadala rin sa email",
    "No alerts on Friday, in your breaks or after your work time.": "Walang alerto tuwing Biyernes, sa oras ng pahinga, o pagkatapos ng oras ng trabaho.",
    "Reminders like \"5 jobs left today\", and a message when the family answers you.": "Mga paalala tulad ng \"5 trabaho pa ngayon\", at mensahe kapag sumagot ang pamilya.",
    "Connect this phone": "Ikonekta ang teleponong ito",
    "What is wrong?": "Ano ang problema?", "Ask the family": "Magtanong sa pamilya", "I could not do it": "Hindi ko nagawa", "Why?": "Bakit?",
    "I don't understand": "Hindi ko maintindihan", "No supplies": "Walang supply", "No time": "Walang oras", "Broken tool": "Sirang gamit", "Not safe": "Hindi ligtas", "Other": "Iba pa",
    "Say more (you can skip)": "Magdagdag ng detalye (puwedeng laktawan)", "Send to the family": "Ipadala sa pamilya", "Close": "Isara",
    "What to buy?": "Ano ang bibilhin?", "What?": "Ano?", "When?": "Kailan?", "Soon": "Malapit na", "Send": "Ipadala",
    "Food problem": "Problema sa pagkain", "Which food?": "Anong pagkain?", "What is the problem?": "Ano ang problema?", "Use soon": "Gamitin agad", "Bad or spoiled": "Sira o panis",
    "Expired": "Expired", "Meat juice leak": "Tagas ng katas ng karne",
    "If you are not sure food is safe, do NOT serve it. Ask the family.": "Kung hindi sigurado na ligtas ang pagkain, HUWAG itong ihain. Magtanong sa pamilya.",
    "Report a problem": "Mag-ulat ng problema", "Where?": "Saan?", "Kitchen": "Kusina", "Bathroom": "Banyo", "Bedroom": "Kwarto", "Living room": "Sala", "Outside": "Labas",
    "How bad?": "Gaano kalala?", "Danger (fire, gas, electric, big leak)? Tell the family NOW too. Do not fix it yourself.": "Delikado (sunog, gas, kuryente, malaking tagas)? Sabihin AGAD sa pamilya. Huwag itong ayusin nang mag-isa.",
    "What happened?": "Ano ang nangyari?", "They will come": "Darating sila", "Called, no answer / call again": "Walang sumagot / tatawag ulit", "Work is done": "Tapos na ang trabaho", "Still broken": "Sira pa rin",
    "Visit day and time (if they will come)": "Araw at oras ng pagbisita (kung darating sila)", "Next check day": "Susunod na araw ng pagtingin", "Save": "I-save",
    "✓ Saved. Thank you!": "✓ Na-save. Salamat!", "Undone.": "Binawi.", "Sent to the family.": "Naipadala sa pamilya.", "Not sent yet. It will send later.": "Hindi pa naipadala. Ipapadala ito mamaya.",
    "Already on the list. We told the family again.": "Nasa listahan na. Sinabihan ulit ang pamilya.", "Saved.": "Na-save.", "Sent. Thank you! Rest well.": "Naipadala. Salamat! Magpahinga nang mabuti.",
    "Photo (you can skip)": "Litrato (puwedeng laktawan)", "Only the job or the problem. No people, no bedrooms, no papers.": "Ang trabaho o problema lang. Walang tao, walang kwarto, walang papeles.",
    "Breakfast": "Almusal", "Lunch": "Tanghalian", "Dinner": "Hapunan", "Snack": "Meryenda",
    "Sunday": "Linggo", "Monday": "Lunes", "Tuesday": "Martes", "Wednesday": "Miyerkules", "Thursday": "Huwebes", "Friday": "Biyernes", "Saturday": "Sabado",
    "To do": "Gagawin", "Told the family": "Nasabi na sa pamilya", "Family says: you can call": "Sabi ng pamilya: puwede kang tumawag", "Called": "Natawagan", "Visit booked": "May schedule ng pagbisita",
    "Work done. Family will check": "Tapos na. Titingnan ng pamilya", "Fixed and closed": "Naayos at sarado", "Cancelled": "Kinansela",
    "Asked": "Hiningi", "Family will buy": "Bibilhin ng pamilya", "Bought": "Nabili", "Not needed": "Hindi kailangan", "Sent to family": "Naipadala sa pamilya", "Family saw it": "Nakita ng pamilya",
    "English": "English", "English + Tagalog": "English + Tagalog", "Tagalog": "Tagalog", "Family asks: clean again": "Sabi ng pamilya: linisin ulit",
    "Household jobs, shopping and repairs": "Mga trabaho sa bahay, pamimili at pagkumpuni", "Make your account": "Gumawa ng account mo", "Housekeeper: sign in with your PIN": "Kasambahay: mag-sign in gamit ang PIN mo", "Family: sign in with email.": "Pamilya: mag-sign in gamit ang email.", "The PIN has 6 numbers.": "May 6 na numero ang PIN.", "New password": "Bagong password", "Sign in": "Mag-sign in",
    "Your name": "Pangalan mo", "Make account": "Gumawa ng account", "Send me a link": "Padalhan ako ng link", "I have an account: sign in": "May account na ako: mag-sign in",
    "Make a new account": "Gumawa ng bagong account", "Forgot password?": "Nakalimutan ang password?", "You have a code: {c}.": "May code ka: {c}.", "Make your account first.": "Gumawa muna ng account.",
    "Sign in first.": "Mag-sign in muna.", "This is a private page for one household. You stay signed in on this phone.": "Pribadong page ito para sa isang pamilya. Mananatili kang naka-sign in sa teleponong ito.",
    "Type your code": "I-type ang code mo", "The family gives you a code.": "Ibibigay ng pamilya ang code.", "Join": "Sumali", "Wrong email or password.": "Mali ang email o password.",
    "Please type a good email.": "Pakisulat ang tamang email.", "The password needs at least 8 letters or numbers.": "Kailangan ng password ng hindi bababa sa 8 letra o numero.", "Please type your name.": "Pakisulat ang pangalan mo.",
    "Too many tries. Wait one minute.": "Masyadong maraming subok. Maghintay ng isang minuto.", "This email already has an account. Sign in instead.": "May account na ang email na ito. Mag-sign in na lang.",
    "If this email has an account, we sent a link. Look in your email (also spam).": "Kung may account ang email na ito, nagpadala kami ng link. Tingnan ang email mo (pati spam).",
  };
  function langMode() { if (!asHK()) return "en"; const o = ls.get("hh-lang"); if (o) return o; return (me && me.settings && me.settings.hk_lang) || "both"; }
  function fill(s, v) { if (s && v) for (const k in v) s = s.split("{" + k + "}").join(v[k]); return s; }
  function bi(en, tl) { const m = langMode(); if (m === "en" || !tl || tl === en) return h(en); if (m === "tl") return `<span lang="tl">${h(tl)}</span>`; return `${h(en)}<span class="tl" lang="tl">${h(tl)}</span>`; }
  function L(en, v) { return bi(fill(en, v), fill(TLD[en], v)); }
  function Lp(en, v) { const e = fill(en, v), t = fill(TLD[en], v), m = langMode(); if (m === "en" || !t || t === e) return e; return m === "tl" ? t : e + " / " + t; }
  const LS = (k) => (TLD[k] ? L(k) : h(k)); // a status or label word
  const biList = (en, tl) => en.map((x, i) => bi(x, (tl || [])[i]));

  function taskState(t) {
    const pend = pendingFor(t.id);
    if (pend.length) return `<div class="state wait" role="status">⏳ ${offline ? L("Not sent yet. It will send when the internet is back.") : L("Sending…")}</div>`;
    const undo = `<button class="btn line" data-a="undo" data-id="${t.id}" aria-label="Undo: ${h(t.title)}">${L("Undo")}</button>`;
    if (t.status === "done" || t.status === "corrected") return `<div class="state done"><span>✓ ${t.status === "corrected" ? L("Cleaned again {t}", { t: fmtTime(t.done_at) }) : L("Done {t}", { t: fmtTime(t.done_at) })}</span> ${undo}</div>`;
    if (t.status === "verified_ok") return `<div class="state done">✓ ${L("Family checked: OK")}</div>`;
    if (t.status === "help") return `<div class="state help"><span>? ${L("Waiting for family")}</span> ${undo}</div>`;
    if (t.status === "notdone") return `<div class="state no"><span>✗ ${L("Not done")}</span> ${undo}</div>`;
    if (t.status === "redo") return `<div class="state help">↺ ${L("Family asks: clean again (see the new job)")}</div>`;
    if (t.status === "skipped") return `<div class="state no">– ${L("Not needed today")}</div>`;
    return "";
  }
  function taskCard(t, canAct) {
    const open = ["due"].includes(t.status) && !pendingFor(t.id).length;
    const pills = [];
    if (t.cook) pills.push(`<span class="pill info">${L("🍳 Cooking · for {n}", { n: t.cook.servings })}</span>`);
    if (t.kind === "redo") pills.push(`<span class="pill bad">${L("Clean again")}</span>`);
    if (t.kind === "moved") pills.push(`<span class="pill info">${L("Moved here")}</span>`);
    if (t.kind === "extra") pills.push(`<span class="pill info">${L("Extra job")}</span>`);
    if (t.priority === "high") pills.push(`<span class="pill warn">${L("Important")}</span>`);
    if (t.help_reply) pills.push(`<span class="pill ok">${L("Family answered")}</span>`);
    if (t.missed) pills.push(`<span class="pill warn">${L("From {d}", { d: fmtDay(t.due_date) })}</span>`);
    if (t.window_start) pills.push(`<span class="pill">${L("By {d}", { d: fmtDay(t.due_date) })}</span>`);
    return `<div class="task ${t.kind === "redo" ? "redo" : ""}" id="t-${t.id}">
      <button class="tt" data-go="#task/${t.id}" aria-label="Open steps: ${h(t.title)}"><b>${bi(t.title, t.tl && t.tl.title)}</b><span class="meta">${pills.join("")}</span></button>
      ${open && canAct ? `<div class="acts"><button class="btn go" data-a="done" data-id="${t.id}" aria-label="Done: ${h(t.title)}">${L("✓ Done")}</button>
        <button class="btn line prob" data-a="problem" data-id="${t.id}" aria-label="Problem: ${h(t.title)}">${L("Problem?")}</button></div>` : taskState(t)}
    </div>`;
  }
  const isOpen = (t) => ["due", "help", "notdone"].includes(t.status);
  const dayName = (d, long) => { const x = fmtDay(d, long); const w = DAYS[dow(d)]; return bi(x, TLD[w] ? x.replace(long ? w : w.slice(0, 3), long ? TLD[w] : TLD[w].slice(0, 3)) : ""); };
  const HKV = {
    async today() {
      const d = await get("/api/hh/today");
      if (!d.working) return header(L("Today"), dayName(d.date, true)) + restBlock(d) + cachedNote(d);
      const todo = d.tasks.filter((t) => t.status === "due" && !pendingFor(t.id).length);
      const rest = d.tasks.filter((t) => !(t.status === "due" && !pendingFor(t.id).length));
      const done = d.counts.total - d.counts.left;
      const pct = d.counts.total ? Math.round((done / d.counts.total) * 100) : 0;
      return header(L("Today"), dayName(d.date, true)) + cachedNote(d) +
        (d.notice === "break" ? `<div class="banner info">${L("Break time. Rest now.")}</div>` : d.notice === "off" ? `<div class="banner info">${L("Your work time is over. Rest.")}</div>` : "") +
        `<div class="card"><b>${L("{n} jobs left of {t}", { n: todo.length, t: d.counts.total })}</b>
        <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${d.counts.total}" aria-valuenow="${done}" aria-label="Jobs finished today"><i style="width:${pct}%"></i></div></div>` +
        (todo.length ? todo.map((t) => taskCard(t, true)).join("") : `<div class="banner ok">${L("All jobs for today are reported. Thank you!")}</div>`) +
        (d.counts.week_left ? `<a class="card" style="display:block;text-decoration:none;color:inherit" href="#week"><b>${L("📅 Jobs for this week: {n} left", { n: d.counts.week_left })}</b><span class="muted" style="display:block">${L("Do them on any day this week.")}</span></a>` : "") +
        (rest.length ? `<details class="fold"><summary>${L("Finished and reported ({n})", { n: rest.length })}</summary>${rest.map((t) => taskCard(t, true)).join("")}</details>` : "") +
        `<a class="btn info full" href="#end" style="margin:14px 0">${L("🌙 End of day: tell the family")}</a>`;
    },
    async week(r) {
      const d = await get("/api/hh/week");
      const today = me.today;
      const sel = r.q.get("d") || today;
      const day = d.days.find((x) => x.date === sel) || d.days[0];
      return header(L("This week"), `${L("Week {n}", { n: d.cycle_week })} · ${fmtDay(d.start)} – ${fmtDay(d.end)}`) + cachedNote(d) +
        `<div class="card"><h2>${L("Jobs for this week")}</h2><p class="muted small">${L("Do these on any working day this week.")}</p>
        ${d.week_jobs.length ? d.week_jobs.map((t) => taskCard(t, t.window_start <= today)).join("") : `<p class="muted">${L("No week jobs.")}</p>`}</div>
        <div class="tabs" role="tablist">${d.days.map((x) => `<button role="tab" class="${x.working ? "" : "off"}" aria-selected="${x.date === day.date}" data-go="#week?d=${x.date}">${langMode() === "tl" ? TLD[x.weekday].slice(0, 3) : x.weekday.slice(0, 3)} ${+x.date.slice(8)}${x.date === today ? " •" : ""}</button>`).join("")}</div>
        ${!day.working ? `<div class="rest"><div class="big" aria-hidden="true">🌴</div><h2>${day.rest === "friday" ? L("Friday: your day off") : L("Day off")}</h2><p>${L("No jobs. Rest well.")}</p></div>` :
        `<h2 style="font-size:1em">${dayName(day.date, true)}: ${L("{n} left of {t}", { n: day.tasks.filter(isOpen).length, t: day.tasks.length })}</h2>` + day.tasks.map((t) => taskCard(t, day.date <= today)).join("")}`;
    },
    async task(r) {
      const t = await get("/api/hh/occ/" + r.id);
      const canAct = t.status === "due" && (t.window_start || t.due_date) <= me.today && me.working_today;
      const tl = t.tl || {};
      let ingTL = {};
      if (t.cook) {
        if (!t.cook.photo && t.cook.recipe_id) { try { const rr = (await loadRecipes()).find((x) => x.id === t.cook.recipe_id); if (rr) t.cook.photo = rr.photo; } catch (e) {} }
        if (langMode() !== "en") { const R = await loadRTL(), own = tl.steps || []; tl.steps = t.steps.map((x, i) => R.steps[x] || own[i] || ""); ingTL = R.names; }
      }
      return `<div class="top"><button class="iconbtn" data-a="back">${L("← Back")}</button></div>
      <div class="card"><h2 style="font-size:1.2em">${bi(t.title, tl.title)}</h2><p style="margin:4px 0;display:flex;gap:6px;flex-wrap:wrap"><span class="pill">${LS(HK_STATUS[t.status])}</span>${t.window_start ? `<span class="pill">${L("Any day until {d}", { d: fmtDay(t.due_date) })}</span>` : ""}</p>
      ${t.verify_note && t.kind !== "redo" ? `<div class="banner warn">${L("Family says: {x}", { x: t.verify_note })}</div>` : ""}
      ${t.help_reply ? `<div class="banner ok">${L("Family answer: {x}", { x: t.help_reply })}</div>` : ""}
      ${t.cook ? `${dishPhoto(t.cook.photo)}<div class="banner info">${t.cook.base > 1 ? L("Cook for {n} people. This recipe makes {b} portions.", { n: t.cook.servings, b: t.cook.base }) + (t.cook.servings !== t.cook.base ? " " + L("Use each amount × {f}.", { f: fmtF(t.cook.servings / t.cook.base) }) : "") + (t.cook.time ? " " + L("About {m} minutes.", { m: t.cook.time }) : "")
        : L("Cook for {n} people. The recipe is for 1 person: use {n} times each amount.", { n: t.cook.servings }) + (t.cook.time ? " " + L("About {m} minutes for one.", { m: t.cook.time }) : "")}${t.cook.note ? `<br>${L("Family says: {x}", { x: t.cook.note })}` : ""}</div>
      <h3 style="margin-top:12px">${L("You need")}</h3><ul class="steps">${t.cook.ingredients.map((x) => { const tn = ingTL[x.name] || x.tl, m = langMode(), two = m === "both" && tn && tn !== x.name;
        const fct = t.cook.servings / (t.cook.base || 1);
        return `<li><b>${m === "tl" && tn ? `<span lang="tl">${h(tn)}</span>` : h(x.name)}</b>${x.amount ? `: ${h(x.amount)}${fct !== 1 ? ` <span class="muted">× ${fmtF(fct)}</span>` : ""}` : ""}${two ? `<span class="tl" lang="tl">${h(tn)}</span>` : ""}</li>`; }).join("")}</ul>
      ${t.cook.allergens.length ? `<p class="small muted">${L("Allergens: {x}", { x: t.cook.allergens.join(", ") })}</p>` : ""}
      ${t.cook.recipe_note ? `<div class="banner warn">${bi(t.cook.recipe_note, t.cook.tl_note)}</div>` : ""}` : ""}
      <h3 style="margin-top:12px">${L("Steps")}</h3><ol class="steps">${biList(t.steps, tl.steps).map((s) => `<li>${s}</li>`).join("")}</ol>
      ${t.safety.length ? `<div class="safety" role="note"><b>${L("⚠️ Be safe")}</b><ul>${biList(t.safety, tl.safety).map((s) => `<li>${s}</li>`).join("")}</ul></div>` : ""}
      ${t.rule_refs.length ? `<p>${t.rule_refs.filter((x) => x !== "03").map((x) => `<a href="#rule/${x}">${L("Read the rules")}</a>`).slice(0, 1).join("")}</p>` : ""}
      ${t.source_text ? `<details class="fold"><summary>${L("Original words")}</summary><p>${h(t.source_text)}</p></details>` : ""}
      </div>
      ${canAct ? `<div class="card"><form id="df"><h3>${L("Finished?")}</h3>${photoInput()}<label class="f">${L("Note (you can skip)")}<input class="i noauto" name="note" maxlength="300"></label>
        <button class="btn go full" type="submit" style="margin-top:12px">${L("✓ Done")}</button></form>
        <button class="btn line full" style="margin-top:8px" data-a="problem" data-id="${t.id}">${L("Problem with this job?")}</button></div>` : `<div class="card">${taskState(t) || `<p class='muted'>${L("You can report this job on its day.")}</p>`}</div>`}
      ${t.has_photo ? `<div class="card"><p data-photo="${h(lastPhoto(t))}">${L("Loading photo…")}</p></div>` : ""}`;
    },
    async shop() {
      const [s, f] = await Promise.all([get("/api/hh/shopping"), get("/api/hh/food")]);
      const open = s.items.filter((x) => x.status === "requested" || x.status === "approved");
      const closed = s.items.filter((x) => !(x.status === "requested" || x.status === "approved")).slice(0, 20);
      const fo = f.items.slice(0, 30);
      return header(L("Food and shopping"), L("Tell the family")) + cachedNote(s) +
        `<div class="row"><button class="btn go" data-a="newshop">${L("🛒 Need to buy")}</button><button class="btn help" data-a="newfood">${L("🍌 Food problem")}</button></div>
        <div class="card"><h2>${L("Shopping list")}</h2>${open.length ? `<ul class="list">${open.map(shopLi).join("")}</ul>` : `<p class="muted">${L("Nothing asked.")}</p>`}
        ${closed.length ? `<details class="fold"><summary>${L("Older ({n})", { n: closed.length })}</summary><ul class="list">${closed.map(shopLi).join("")}</ul></details>` : ""}</div>
        <div class="card"><h2>${L("Food alerts")}</h2>${fo.length ? `<ul class="list">${fo.map(foodLi).join("")}</ul>` : `<p class="muted">${L("No food alerts.")}</p>`}</div>
        <div class="safety"><b>${L("⚠️ Food safety")}</b><ul><li>${L("If you are not sure food is safe, do NOT serve it. Tell the family.")}</li><li>${L("Do not taste old food to check it.")}</li><li>${L("If raw meat touches cooked food, stop. Do not serve that food. Ask the family.")}</li></ul><a href="#rule/06">${L("All food rules")}</a></div>`;
    },
    async problems() {
      const r = await get("/api/hh/repairs");
      const open = r.items.filter((x) => x.status !== "closed" && x.status !== "cancelled");
      const closed = r.items.filter((x) => x.status === "closed" || x.status === "cancelled").slice(0, 15);
      return header(L("Problems and repairs"), L("Broken things, leaks, not working")) + cachedNote(r) +
        `<button class="btn bad full" data-a="newrepair" style="min-height:64px">${L("⚠️ Report a problem")}</button>
        <div class="safety"><b>${L("⚠️ Be safe")}</b><ul><li>${L("If it is unsafe, tell the family immediately.")}</li><li>${L("Do not fix electrical problems or dangerous leaks yourself.")}</li><li>${L("Call maintenance ONLY when the family says yes.")}</li><li>${L("Do not agree a price, pay money or let unknown workers in.")}</li></ul></div>
        ${open.map(repairCardHK).join("") || `<p class="muted">${L("No open problems.")}</p>`}
        ${closed.length ? `<details class="fold"><summary>${L("Fixed and closed ({n})", { n: closed.length })}</summary>${closed.map(repairCardHK).join("")}</details>` : ""}`;
    },
    async end() {
      const d = await get("/api/hh/shift");
      if (d.rest) return header(L("End of day"), "") + `<div class="rest"><div class="big" aria-hidden="true">🌴</div><h2>${L("Today is your day off")}</h2><p>${L("No report today. Rest well.")}</p></div>`;
      const s = d.summary;
      return header(L("End of day"), dayName(d.date, true)) + cachedNote(d) +
        (d.sent ? `<div class="banner ok">${L("Sent at {t}. You can send again if something changed.", { t: fmtTime(d.sent.created) })}</div>` : "") +
        `<div class="card"><h2>${L("Jobs not finished ({n})", { n: s.unfinished.length })}</h2>${s.unfinished.length ? `<ul class="list">${s.unfinished.map((x) => `<li>${h(x.title)} <span class="pill">${LS(HK_STATUS[x.status])}</span></li>`).join("")}</ul>` : `<p class="muted">${L("All reported. Good work!")}</p>`}</div>
        <div class="card"><h2>${L("Food to use soon")}</h2>${s.food.length ? `<ul class="list">${s.food.map((x) => `<li>${h(x.item)}: ${LS(FOOD[x.issue])}</li>`).join("")}</ul>` : `<p class="muted">${L("None.")}</p>`}</div>
        <div class="card"><h2>${L("To buy")}</h2>${s.shopping.length ? `<ul class="list">${s.shopping.map((x) => `<li>${h(x.item)} ${x.quantity ? "(" + h(x.quantity) + ")" : ""}</li>`).join("")}</ul>` : `<p class="muted">${L("Nothing.")}</p>`}</div>
        <div class="card"><h2>${L("Repairs")}</h2>${s.repairs.length ? `<ul class="list">${s.repairs.map((x) => `<li>${h(x.room)}: ${h(x.description)} <span class="pill">${LS(REPAIR[x.status])}</span></li>`).join("")}</ul>` : `<p class="muted">${L("None.")}</p>`}</div>
        <form id="ef" class="card"><label class="f">${L("Anything else? (you can skip)")}<textarea class="i noauto" name="note" maxlength="1000"></textarea></label>
        <button class="btn go full" type="submit" style="margin-top:12px">${L("📨 Send to the family")}</button></form>`;
    },
    async mine() {
      const d = await get("/api/hh/mine");
      return header(L("My work"), L("Last 14 days")) + cachedNote(d) + `<div class="card"><ul class="list">${d.items.map((t) => `<li><b>${bi(t.title, t.tl && t.tl.title)}</b><span class="small muted" style="display:block">${fmtDay(t.due_date)} · ${L("Done {t}", { t: fmtTime(t.done_at) })}</span> ${t.verify_result === "ok" ? `<span class="pill ok">${L("Family: OK")}</span>` : t.verify_result === "redo" ? `<span class="pill bad">${L("Family: clean again")}</span>` : ""}${t.verify_note ? `<br><span class="small">${h(t.verify_note)}</span>` : ""}</li>`).join("") || `<li class="muted">${L("Nothing yet.")}</li>`}</ul></div>`;
    },
    rules: rulesView, rule: ruleView, more: moreView, help: helpView, alerts: alertsView,
    async menu() {
      const m = await get("/api/hh/meals");
      const items = m.items.filter((x) => x.active);
      const days = [0, 1, 2, 3, 4, 6].filter((d) => !me.settings.rest_days.includes(d));
      return header(L("Cooking"), L("What to cook each day")) + days.map((d) => {
        const list = items.filter((x) => x.weekday === d).sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
        return `<div class="card"><h2>${L(DAYS[d])}</h2>${list.length ? `<ul class="list">${list.map((x) => `<li class="dishrow">${dishPhoto(x.recipe && x.recipe.photo, true)}<span><b>${L(x.meal)}:</b> ${h(x.recipe_name)} <span class="small muted">${L("for {n}", { n: x.servings })}</span></span></li>`).join("")}</ul>` : `<p class="muted">${L("Nothing planned.")}</p>`}</div>`;
      }).join("") + (items.some((x) => x.date) ? `<div class="card"><h2>${L("Special days")}</h2><ul class="list">${items.filter((x) => x.date).map((x) => `<li>${fmtDay(x.date, true)}: <b>${L(x.meal)}</b> ${h(x.recipe_name)}</li>`).join("")}</ul></div>` : "");
    },
  };
  function restBlock(d) { return `<div class="rest"><div class="big" aria-hidden="true">🌴</div><h2>${d.rest === "friday" ? L("Today is Friday. Your day off.") : L("Today is a day off.")}</h2><p>${L("No jobs and no report today. Rest well.")}</p></div>`; }
  function lastPhoto(t) { return t.events ? (t.events.filter((e) => e.photo).slice(-1)[0] || {}).photo || "" : ""; }
  const shopLi = (x) => `<li><b>${h(x.item)}</b>${x.quantity ? " · " + h(x.quantity) : ""} <span class="pill ${x.urgency === "today" ? "bad" : x.urgency === "soon" ? "warn" : ""}">${LS(URG[x.urgency])}</span> <span class="pill ${x.status === "bought" ? "ok" : ""}">${LS(SHOP[x.status])}</span>${x.times_asked > 1 ? ` <span class="small muted">${L("asked {n} times", { n: x.times_asked })}</span>` : ""}${x.reply ? `<br><span class="small">${L("Family: {x}", { x: x.reply })}</span>` : ""}
    ${x.status === "requested" && auth && x.requested_by === auth.record.id ? ` <button class="linkbtn" data-a="shopcancel" data-id="${x.id}">${L("Cancel")}</button>` : ""}</li>`;
  const foodLi = (x) => `<li><b>${h(x.item)}</b> <span class="pill ${x.issue === "use_soon" ? "warn" : "bad"}">${LS(FOOD[x.issue])}</span> <span class="pill">${LS(FOODST[x.status])}</span>${x.note ? `<br><span class="small">${h(x.note)}</span>` : ""}${x.reply ? `<br><span class="small">${L("Family: {x}", { x: x.reply })}</span>` : ""}</li>`;
  function repairCardHK(x) {
    const canCall = x.vendor && x.vendor.phone && ["approved", "called", "visit_scheduled"].includes(x.status);
    return `<div class="card"><h3>${h(x.room || Lp("Problem"))}: ${h(x.description)}</h3>
      <p style="display:flex;gap:6px;flex-wrap:wrap;margin:4px 0"><span class="pill ${x.urgency === "safety" ? "bad" : x.urgency === "urgent" ? "warn" : ""}">${x.urgency === "safety" ? L("Danger") : x.urgency === "urgent" ? L("Urgent") : L("Normal")}</span><span class="pill ${x.status === "closed" ? "ok" : "info"}">${LS(REPAIR[x.status])}</span></p>
      ${x.visit_at ? `<p>${L("Visit: {x}", { x: x.visit_at.replace("T", " ") })}</p>` : ""}${x.next_followup_at && x.status !== "closed" ? `<p class="small muted">${L("Next check: {d}", { d: fmtDay(x.next_followup_at) })}</p>` : ""}
      ${x.status === "reported" ? `<p class="small muted">${L("Wait. The family will say if you can call.")}</p>` : ""}
      ${canCall ? `<div class="row" style="margin-top:8px"><a class="btn go" href="tel:${h(x.vendor.phone.replace(/[^+\d]/g, ""))}">${L("📞 Call {x}", { x: x.vendor.name })}</a><button class="btn line" data-a="aftercall" data-id="${x.id}">${L("What did they say?")}</button></div>` : ""}
      ${["approved", "called", "visit_scheduled"].includes(x.status) && !canCall ? `<button class="btn line" data-a="aftercall" data-id="${x.id}">${L("Write what happened")}</button>` : ""}
    </div>`;
  }
  async function rulesView() {
    const d = await get("/api/hh/rules");
    if (!d.rules.length) return header(L("Rules"), "") + `<p class="muted">${L("No rules yet. The owner imports them.")}</p>`;
    return header(L("House rules"), L("Read and follow")) + cachedNote(d) + d.rules.map((r) => `<a class="card" style="display:block;text-decoration:none;color:inherit" href="#rule/${h(r.doc)}"><b>${bi(r.title, r.title_tl)}</b>${r.family_only ? ' <span class="pill">Family</span>' : ""}</a>`).join("");
  }
  async function ruleView(r) {
    const d = await get("/api/hh/rules");
    const x = d.rules.find((y) => y.doc === r.id);
    if (!x) return '<p class="muted">Not found.</p>';
    return `<div class="top noprint"><button class="iconbtn" data-a="back">${L("← Back")}</button></div><div class="card"><h2 style="font-size:1.2em">${bi(x.source_title, x.source_title_tl)}</h2>
      ${x.sections.map((s) => `${s.heading ? `<h3 style="margin-top:14px">${bi(s.heading, s.heading_tl)}</h3>` : ""}${biList(s.intro, s.intro_tl).map((p) => `<p>${p}</p>`).join("")}${s.items.length ? `<ul>${biList(s.items, s.items_tl).map((i) => `<li>${i}</li>`).join("")}</ul>` : ""}`).join("")}
      ${x.callouts.map((c, i) => `<div class="safety" style="white-space:pre-line">${bi(c, (x.callouts_tl || [])[i])}</div>`).join("")}
      <p class="small muted">${L("From: {x}", { x: x.source_file })}</p></div>`;
  }
  function moreView() {
    const fam = !asHK();
    const links = fam ? [["#alerts", "🔔 Phone alerts"], ["#repairs", "🔧 Repairs and vendors"], ["#shoplist", "🛒 Shopping list"], ["#foodlist", "🍌 Food alerts"], ["#review", "🗓️ Monthly review"], ["#print?type=week", "🖨️ Print this week"], ["#print?type=cycle", "🖨️ Print 4-week cycle"], ["#rules", "📖 House rules"], ["#audit", "📜 History"]]
      .concat(isOwner() ? [["#people", "👥 People"], ["#settings", "⚙️ Settings"]] : [])
      : [["#end", "🌙 End of day"], ["#menu", "🍳 This week's cooking"], ["#alerts", "🔔 Phone alerts"], ["#rules", "📖 House rules"], ["#mine", "✔️ My work"], ["#help", "❓ How to use"]];
    const cur = langMode();
    return header(fam ? "More" : L("More"), h(me.household.name)) + (fam ? '<button class="btn line full" data-a="practiceon" style="margin:8px 0">👀 Try as housekeeper (practice)</button>' : "") + links.map(([u, t]) => `<a class="card" style="display:block;text-decoration:none;color:inherit;font-weight:800" href="${u}">${fam ? t : L(t)}</a>`).join("") +
      (fam ? "" : `<div class="card"><h3>${L("Language")}</h3><div class="chips">${[["en", "English"], ["both", "English + Tagalog"], ["tl", "Tagalog"]].map(([c, t]) => `<button class="chip" data-a="lang" data-v="${c}" aria-pressed="${cur === c}">${t}</button>`).join("")}</div></div>`) +
      `<div class="card"><h3>${fam ? "Text size" : L("Text size")}</h3><div class="chips">${[["", "A"], ["t1", "A+"], ["t2", "A++"]].map(([c, t]) => `<button class="chip" data-a="text" data-v="${c}" aria-pressed="${(ls.get("hh-text") || "") === c}">${t}</button>`).join("")}</div></div>
      <div class="card"><p class="small muted">${fam ? "Signed in as " + h(me.user.name) : L("Signed in as {x}", { x: me.user.name })} (${h(me.user.email)}) · ${h(ROLE[me.role])}</p><button class="btn line" data-a="signout">${fam ? "Sign out" : L("Sign out")}</button></div>`;
  }
  function helpView() {
    const lines = ["TODAY shows your jobs for today.", "Finished a job? Press ✓ Done.", "A problem with a job? Press Problem?. Choose \"Ask the family\" or \"I could not do it\".",
      "Press the job name to see the steps.", "THIS WEEK: jobs for any day this week.", "SHOPPING: tell the family what to buy, and food to use soon.",
      "PROBLEMS: tell the family about broken things.", "Before you finish, open End of day and press Send.", "Friday is your day off. No jobs, no report.",
      "\"Not sent yet\" means no internet. Keep the app open later. It will send."];
    return header(L("How to use"), "") + `<div class="card"><ol class="steps">${lines.map((x) => `<li>${L(x)}</li>`).join("")}</ol></div>`;
  }

  // ------------------------------------------------------------ family views
  const famTask = (x, extra) => `<li><a href="#occ/${x.id}"><b>${h(x.title)}</b></a><br><span class="small muted">${fmtDay(x.due_date)}${x.done_at ? " · done " + fmtWhen(x.done_at) + " by " + h(x.done_name) : ""}${x.assigned_name ? " · " + h(x.assigned_name) : ""}</span> <span class="pill st-${x.status}">${h(FAM_STATUS[x.status])}</span>${x.done_note ? `<br><span class="small">Note: ${h(x.done_note)}</span>` : ""}${extra || ""}</li>`;
  const verifyBtns = (x) => `<div class="row" style="margin-top:6px"><button class="btn go" style="min-height:48px;flex:0 1 auto" data-a="vok" data-id="${x.id}">OK</button><button class="btn bad" style="min-height:48px;flex:0 1 auto" data-a="vredo" data-id="${x.id}">Clean again</button></div>`;
  const FAMV = {
    async dash() {
      const d = await get("/api/hh/dashboard");
      const s = d.due_today_summary;
      const hasHK = me.people.some((p) => p.id === me.settings.default_assignee);
      const needs = [];
      const sec = (title, body) => needs.push(`<h3 style="margin:14px 0 4px">${title}</h3>${body}`);
      if (d.needs_help.length) sec(`❓ Questions from the housekeeper (${d.needs_help.length})`, `<ul class="list">${d.needs_help.map((x) => famTask(x, `<div class="row" style="margin-top:6px"><button class="btn info" style="min-height:48px" data-a="reply" data-id="${x.id}">Answer</button></div>`)).join("")}</ul>`);
      if (d.repairs_action.length) sec(`🔧 Repairs to act on (${d.repairs_action.length})`, `<ul class="list">${d.repairs.filter((x) => d.repairs_action.includes(x.id)).map((x) => `<li><a href="#repair/${x.id}"><b>${h(x.room)}: ${h(x.description)}</b></a><br><span class="pill warn">${h(REPAIR_FAM[x.status])}</span></li>`).join("")}</ul>`);
      if (d.shopping.length) sec(`🛒 To buy (${d.shopping.length})`, `<ul class="list">${d.shopping.map(shopFamLi).join("")}</ul>`);
      const openFood = d.food.filter((x) => x.status !== "done");
      if (openFood.length) sec(`🍌 Food alerts (${openFood.length})`, `<ul class="list">${openFood.map(foodFamLi).join("")}</ul>`);
      if (d.needs_reclean.length) sec(`↺ Waiting to be cleaned again (${d.needs_reclean.length})`, `<ul class="list">${d.needs_reclean.map((x) => famTask(x)).join("")}</ul>`);
      if (d.overdue.length) sec(`⚠️ Missed (${d.overdue.length})`, `<div class="row"><button class="btn line" data-a="moveall" data-d="${d.proposed_move_to}">Move all to ${fmtDay(d.proposed_move_to)}</button><button class="btn line" data-a="skipall">Skip all…</button></div>
        <details class="fold"><summary>See the list</summary><ul class="list">${d.overdue.slice(0, 80).map((x) => famTask(x, `<div class="row" style="margin-top:6px"><button class="btn line" style="min-height:44px" data-a="move" data-id="${x.id}" data-d="${d.proposed_move_to}">Move</button><button class="btn line" style="min-height:44px" data-a="skip" data-id="${x.id}">Skip</button></div>`)).join("")}</ul></details>`);
      return header("Home", `${fmtDay(d.today, true)} · Week ${d.cycle_week}`) + cachedNote(d) +
        (!me.household.templates && isOwner() ? '<div class="banner warn">No tasks yet. Open <a href="#settings">Settings</a> and import the V18 task list.</div>' : "") +
        (!hasHK ? `<div class="banner info">No housekeeper has joined yet. Try her screens first: <button class="linkbtn" data-a="practiceon">👀 Try as housekeeper</button>. When ready: More > People > Invite housekeeper.</div>` : "") +
        (d.rest_today ? '<div class="banner info">🌴 Rest day. No tasks and no alerts today.</div>' :
          `<div class="card"><h2>Today: ${s.finished} of ${s.total - s.skipped} done</h2><div class="progress"><i style="width:${s.total ? Math.round((s.finished + s.skipped) / s.total * 100) : 0}%"></i></div><a href="#cal?day=${d.today}">See today's jobs</a></div>`) +
        (needs.length ? `<div class="card"><h2>Needs you</h2>${needs.join("")}</div>` : '<div class="banner ok">✓ Nothing needs you now.</div>') +
        `<div class="card" id="s-check"><h2>Check her work: ${d.spot_checks.done} of ${d.spot_checks.target} this week</h2><p class="small muted">Look at a few finished jobs. Press OK or Clean again.</p>
          <button class="btn line" data-a="pick">Pick ${d.spot_checks.target} jobs for me</button><div id="picked"></div>
          ${d.to_verify.length ? `<details class="fold"><summary>All finished jobs this week (${d.to_verify.length})</summary><ul class="list">${d.to_verify.map((x) => famTask(x, verifyBtns(x))).join("")}</ul></details>` : ""}</div>` +
        (d.last_shift ? `<div class="card"><h2>Last end-of-day report</h2><p><b>${fmtDay(d.last_shift.date, true)}</b> at ${fmtTime(d.last_shift.created)}${d.last_shift.note ? `: “${h(d.last_shift.note)}”` : ""}</p><p class="small muted">${d.last_shift.summary.unfinished.length} jobs not finished</p></div>` : "") +
        `<div class="row"><button class="btn info" data-a="newjob">+ Extra job</button><button class="btn line" data-a="practiceon">👀 Try as housekeeper</button></div>`;
    },
    async occ(r) {
      const t = await get("/api/hh/occ/" + r.id);
      const photos = t.events.filter((e) => e.photo);
      return `<div class="top"><button class="iconbtn" data-a="back">← Back</button><h1>${h(t.title)}<span class="sub">${fmtDay(t.due_date, true)}${t.window_start ? " (any day from " + fmtDay(t.window_start) + ")" : ""} · ${h(t.category)} · ${h(FREQ[t.frequency] || "Extra job")}</span></h1></div>
      <div class="card"><p><span class="pill st-${t.status}">${h(FAM_STATUS[t.status])}</span> ${t.kind !== "routine" ? `<span class="pill info">${h(t.kind)}</span>` : ""} ${t.missed ? '<span class="pill bad">Missed</span>' : ""}</p>
        <p class="small">Assigned to: <b>${h(t.assigned_name || "anyone")}</b></p>
        ${t.done_by ? `<p class="small">Staff report: <b>${h(t.done_name)}</b> at ${fmtWhen(t.done_at)}${t.done_note ? ` · “${h(t.done_note)}”` : ""}</p>` : ""}
        ${t.verify_result ? `<p class="small">Family check: <b>${t.verify_result === "ok" ? "OK" : "Redo"}</b> by ${h(t.verifier_name)} at ${fmtWhen(t.verified_at)}${t.verify_note ? ` · “${h(t.verify_note)}”` : ""}</p>` : ""}
        ${t.parent ? `<p class="small"><a href="#occ/${t.parent}">Original task</a></p>` : ""}${t.followup ? `<p class="small"><a href="#occ/${t.followup}">Correction task</a></p>` : ""}${t.moved_to ? `<p class="small">Moved: <a href="#occ/${t.moved_to}">new copy</a></p>` : ""}
        ${t.help_reply ? `<p class="small">Answer given: ${h(t.help_reply)}</p>` : ""}${t.skip_reason ? `<p class="small">Skip reason: ${h(t.skip_reason)}</p>` : ""}
        <div class="row">
        ${t.status === "done" || t.status === "corrected" ? verifyBtns(t) : ""}
        ${t.status === "help" ? `<button class="btn info" data-a="reply" data-id="${t.id}">Answer</button>` : ""}
        ${isOpen(t) && !t.moved_to ? `<button class="btn line" data-a="move" data-id="${t.id}">Move…</button><button class="btn line" data-a="skip" data-id="${t.id}">Skip…</button><button class="btn line" data-a="assign" data-id="${t.id}">Reassign…</button>` : ""}
        </div></div>
      <div class="card"><h3>Steps the housekeeper sees</h3><ol class="steps">${t.steps.map((s) => `<li>${h(s)}</li>`).join("")}</ol>${t.safety.length ? `<div class="safety"><b>Safety</b><ul>${t.safety.map((s) => `<li>${h(s)}</li>`).join("")}</ul></div>` : ""}
        ${t.source_text ? `<p class="small muted">Original V18 words (${h(t.source_file)}): ${h(t.source_text)}</p>` : ""}${t.template ? `<p class="small"><a href="#tpl/${t.template}">Edit this task's template</a></p>` : ""}</div>
      ${photos.map((p) => `<div class="card"><p data-photo="${h(p.photo)}">Loading photo…</p><p class="small muted">${fmtWhen(p.created)} by ${h(p.actor_name)}</p></div>`).join("")}
      <div class="card"><h3>History</h3><ul class="hist">${t.events.map((e) => `<li>${fmtWhen(e.created)}: <b>${h(e.actor_name)}</b> ${h(ACT[e.action] || e.action)}${e.subject_id !== t.id ? ' <span class="small">(linked task)</span>' : ""}${e.note ? ` · “${h(e.note)}”` : ""}</li>`).join("") || "<li>Nothing yet.</li>"}</ul></div>`;
    },
    async cal(r) {
      const v = r.q.get("v") || "week";
      const base = r.q.get("d") || me.today;
      if (v === "cycle") return cycleView(base);
      const ws = weekStartOf(base), we = addDays(ws, 6);
      const d = await get(`/api/hh/range?from=${ws}&to=${we}`);
      const days = d.days;
      const routine = d.items.filter((x) => !x.window_start);
      const rows = {};
      for (const x of routine) { const k = (x.kind === "routine" || x.kind === "moved") && x.template ? x.template : x.id; (rows[k] = rows[k] || { title: x.title.replace(/^Clean again: /, ""), cat: x.category, items: {} }); (rows[k].items[x.due_date] = rows[k].items[x.due_date] || []).push(x); }
      const sel = r.q.get("day");
      const dayList = sel ? d.items.filter((x) => x.due_date === sel || (x.window_start && x.window_start <= sel && x.due_date >= sel)) : null;
      return calHead("week", base, ws, we) +
        `<div class="card"><h2>Week ${d.weeks[0] ? d.weeks[0].cycle_week : ""}: ${sumLine(d.summary)}</h2></div>` +
        (dayList ? `<div class="card"><h2>${fmtDay(sel, true)}</h2><ul class="list">${dayList.map((x) => famTask(x, x.status === "done" || x.status === "corrected" ? verifyBtns(x) : "")).join("")}</ul></div>` : "") +
        `<div class="card scroll"><table class="tbl"><thead><tr><th style="min-width:180px">Job</th>${days.map((x) => `<th><a href="#cal?d=${base}&day=${x.date}">${x.weekday.slice(0, 3)} ${+x.date.slice(8)}</a>${x.working ? "" : "<br>OFF"}</th>`).join("")}</tr></thead><tbody>
        ${Object.values(rows).map((row) => `<tr><td>${h(row.title)}</td>${days.map((x) => `<td>${!x.working ? "" : (row.items[x.date] || []).map((o) => `<a href="#occ/${o.id}" class="st-${o.status}" title="${h(FAM_STATUS[o.status])}" aria-label="${h(row.title)} ${x.weekday}: ${h(FAM_STATUS[o.status])}">${SYM[o.status]}${o.missed ? "!" : ""}</a>`).join(" ")}</td>`).join("")}</tr>`).join("")}
        </tbody></table><p class="small muted">☐ due · ✓ done · ✓✓ checked OK · ? help · ✗ not done · ↺ redo · – skipped · ! missed</p></div>
        <div class="card"><h2>Jobs for this week</h2><ul class="list">${d.items.filter((x) => x.window_start).map((x) => famTask(x, x.status === "done" || x.status === "corrected" ? verifyBtns(x) : "")).join("") || '<li class="muted">None.</li>'}</ul></div>`;
    },
    async tasks() {
      const d = await get("/api/hh/templates");
      const on = d.items.filter((t) => t.active), off = d.items.filter((t) => !t.active);
      const row = (t) => `<li class="trow"><button class="tname" data-a="tedit" data-id="${t.id}">${h(t.title)}</button><label class="sw"><input type="checkbox" data-a="ttoggle" data-id="${t.id}" ${t.active ? "checked" : ""} aria-label="On: ${h(t.title)}"><span aria-hidden="true"></span></label></li>`;
      const groups = [["Every day", (t) => t.frequency === "daily"]]
        .concat([0, 1, 2, 3, 4, 6].map((w) => ["Every " + DAYS[w], (t) => t.frequency === "weekly" && t.weekday === w]))
        .concat([["Once a week, any day", (t) => t.frequency === "weekly_any"]])
        .concat([1, 2, 3, 4].map((w) => ["Once a month: week " + w, (t) => t.frequency === "monthly" && t.week_of_month === w]))
        .concat([["Every 3 or 6 months", (t) => t.frequency.indexOf("every_") === 0]]);
      return header("Tasks", `${on.length} jobs on the schedule`) +
        `<p class="small muted">Switch a job off to remove it from the schedule. It is removed from today on; history stays. Tap a job name to change it.</p>
        <button class="btn go full" data-a="tadd" style="margin:6px 0 4px">+ Add a job</button>` +
        groups.map(([g, f]) => { const l = on.filter(f); return l.length ? `<details class="fold card" ${g === "Every day" ? "" : ""}><summary>${h(g)} (${l.length})</summary><ul class="list">${l.map(row).join("")}</ul></details>` : ""; }).join("") +
        (off.length ? `<details class="fold card"><summary>Switched off (${off.length})</summary><ul class="list">${off.map(row).join("")}</ul></details>` : "");
    },
    async tpl(r) {
      const d = await get("/api/hh/templates/" + r.id);
      const t = d.template;
      return `<div class="top"><button class="iconbtn" data-a="back">← Back</button><h1>Edit task<span class="sub">${h(t.code)} · version ${t.version}</span></h1></div>
      <form id="tf" class="card">${tplFields(t)}<label class="f">Why are you changing it? (kept in history)<input class="i" name="reason" maxlength="300"></label>
      <button class="btn go full" type="submit" style="margin-top:12px">Save</button></form>
      <div class="card"><h3>Original V18 words (cannot change)</h3><p>${h(t.source_text)}</p><p class="small muted">${h(t.source_file)}</p></div>
      <div class="card"><h3>Version history</h3><ul class="hist">${d.versions.map((v) => `<li>v${v.version} · ${fmtWhen(v.created)} · ${h(v.changed_by)} · ${h(v.reason)}<br>${h(v.snapshot.title)} · ${h(schedText(v.snapshot))}</li>`).join("")}</ul></div>`;
    },
    async repairs() {
      const [r, v] = await Promise.all([get("/api/hh/repairs"), get("/api/hh/vendors")]);
      const open = r.items.filter((x) => x.status !== "closed" && x.status !== "cancelled");
      const closed = r.items.filter((x) => x.status === "closed" || x.status === "cancelled");
      return header("Repairs", "Reported → approved → called → visit → work done → closed") +
        `<button class="btn line" data-a="newrepair">+ Report a problem</button>` +
        (open.map((x) => repairCardFam(x, v.items)).join("") || '<p class="muted">No open repairs.</p>') +
        (closed.length ? `<details class="fold"><summary>Closed (${closed.length})</summary>${closed.map((x) => repairCardFam(x, v.items)).join("")}</details>` : "") +
        `<div class="card"><h2>Approved vendors</h2><ul class="list">${v.items.map((x) => `<li><b>${h(x.name)}</b> · ${h(x.trade)} · <a href="tel:${h(x.phone)}">${h(x.phone)}</a>${x.active ? "" : ' <span class="pill">Off</span>'}${isOwner() ? ` <button class="linkbtn" data-a="vendor" data-id="${x.id}">Edit</button>` : ""}</li>`).join("") || '<li class="muted">None yet.</li>'}</ul>${isOwner() ? '<button class="btn line" data-a="vendor">+ Add vendor</button>' : ""}</div>`;
    },
    async repair(r) {
      const [x, v] = await Promise.all([get("/api/hh/repairs/" + r.id), get("/api/hh/vendors")]);
      return `<div class="top"><button class="iconbtn" data-a="back">← Back</button></div>` + repairCardFam(x, v.items) +
        `<div class="card"><h3>History</h3><ul class="hist">${x.events.map((e) => `<li>${fmtWhen(e.created)}: <b>${h(e.actor_name)}</b> ${h(e.action)}${e.to && e.to !== e.from ? " → " + h(REPAIR_FAM[e.to] || e.to) : ""}${e.note ? ` · “${h(e.note)}”` : ""}${e.data && e.data.cost ? " · cost " + h(e.data.cost) : ""}${e.photo ? ` <span data-photo="${h(e.photo)}"></span>` : ""}</li>`).join("")}</ul></div>`;
    },
    async shoplist() {
      const d = await get("/api/hh/shopping");
      const open = d.items.filter((x) => x.status === "requested" || x.status === "approved");
      return header("Shopping", "") + `<button class="btn line" data-a="newshop">+ Add item</button><div class="card"><h2>Open (${open.length})</h2><ul class="list">${open.map(shopFamLi).join("") || '<li class="muted">Nothing.</li>'}</ul></div>
      <div class="card"><h2>History</h2><ul class="list">${d.items.filter((x) => !open.includes(x)).slice(0, 100).map(shopFamLi).join("") || '<li class="muted">Nothing.</li>'}</ul></div>`;
    },
    async foodlist() {
      const d = await get("/api/hh/food");
      return header("Food alerts", "") + `<div class="card"><ul class="list">${d.items.map(foodFamLi).join("") || '<li class="muted">None.</li>'}</ul></div>`;
    },
    async people() {
      if (!isOwner()) return '<p class="muted">Owner only.</p>';
      const d = await get("/api/hh/members");
      return header("People", "") +
        `<div class="card"><ul class="list">${d.members.map((m) => `<li><b>${h(m.name)}</b> <span class="pill">${h(ROLE[m.role])}</span>${m.active ? "" : ' <span class="pill bad">Off</span>'}<br><span class="small muted">${m.email ? h(m.email) : m.role === "housekeeper" ? "Signs in with PIN only (no email)" : ""}${m.has_pin ? " · PIN set" : ""}</span>
          ${m.user !== me.user.id ? `<div class="row" style="margin-top:6px"><button class="linkbtn" data-a="mrename" data-id="${m.id}" data-v="${h(m.name)}">Rename</button>${["owner", "supervisor", "housekeeper"].filter((r) => r !== m.role).map((r) => `<button class="linkbtn" data-a="mrole" data-id="${m.id}" data-v="${r}">Make ${ROLE[r].toLowerCase()}</button>`).join("")}<button class="linkbtn" data-a="mactive" data-id="${m.id}" data-v="${m.active ? "0" : "1"}">${m.active ? "Turn off" : "Turn on"}</button>${m.role === "housekeeper" ? `<button class="linkbtn" data-a="mpin" data-id="${m.id}">${m.has_pin ? "New PIN" : "Make PIN"}</button>${m.has_pin && m.email ? `<button class="linkbtn" data-a="mnopin" data-id="${m.id}">Remove PIN</button>` : ""}${m.email ? `<button class="linkbtn" data-a="mpw" data-id="${m.id}">New password</button>` : ""}` : ""}</div>` : ""}</li>`).join("")}</ul></div>
        <div class="card"><h2>Invite someone</h2><p class="small muted">They open the link on their phone, make an account (or sign in) and join. The code works once, for 7 days.</p>
          <div class="row"><button class="btn go" data-a="invite" data-v="housekeeper">Invite housekeeper</button><button class="btn line" data-a="invite" data-v="supervisor">Invite family</button><button class="btn line" data-a="invite" data-v="owner">Invite admin</button></div><div id="invout"></div>
          <p class="small muted">Admins on the server list (you and your wife) do not need a code: they sign in and press "Join as admin".</p>
          ${d.invites.length ? `<p class="small muted">${d.invites.length} unused code(s).</p>` : ""}</div>
        <div class="card"><h2>Make the housekeeper's account (PIN, no email)</h2><form id="caf"><p class="small muted">Type her name. You get a 6-number PIN. Give it to her on paper. On her phone she opens this page and types the PIN once; the phone stays signed in.</p>
          <label class="f">Name<input class="i" name="display_name" maxlength="80" required></label>
          <details class="fold"><summary class="small">She has an email (optional)</summary><label class="f">Email<input class="i" name="email" type="email"></label><label class="f">Password (8+ characters)<input class="i" name="password" minlength="8"></label></details>
          <button class="btn go full" type="submit" style="margin-top:12px">Make account and PIN</button></form></div>`;
    },
    async settings() {
      if (!isOwner()) return '<p class="muted">Owner only.</p>';
      const d = await get("/api/hh/settings");
      const s = d.settings;
      const days = [0, 1, 2, 3, 4, 6];
      return header("Settings", me.household.name) +
        `<form id="stf" class="card"><h2>Working time</h2><p class="small muted">Agree these with the housekeeper. Friday is always a full rest day.</p>
        <label class="f">Household name<input class="i" name="name" value="${h(d.name)}" maxlength="120"></label>
        <div class="row"><label class="f">Work starts<input class="i" type="time" name="work_start" value="${h(s.work_start)}"></label><label class="f">Work ends<input class="i" type="time" name="work_end" value="${h(s.work_end)}"></label></div>
        <label class="f">Breaks (one per line, like 13:00-14:00)<textarea class="i" name="breaks">${h((s.breaks || []).map((b) => b.start + "-" + b.end).join("\n"))}</textarea></label>
        <label class="f">Other rest days each week (Friday is always off)</label><div class="chips">${days.map((x) => `<label class="chip"><input type="checkbox" name="rest" value="${x}" ${s.rest_days.includes(x) ? "checked" : ""}> ${DAYS[x]}</label>`).join("")}</div>
        <label class="f">Days off (holidays, leave): one date per line, like 2026-12-18<textarea class="i" name="off_dates">${h((s.off_dates || []).join("\n"))}</textarea></label>
        <h2 style="margin-top:16px">Reminders to her phone</h2><p class="small muted">Sent only on working days, inside work time, never in breaks. She turns pop-ups on in More > Phone alerts.</p>
        <div class="row"><label class="f">"Jobs left" reminders at (like 11:00, 16:00)<input class="i" name="rem_times" value="${h((s.reminders && s.reminders.times || []).join(", "))}" placeholder="11:00, 16:00"></label>
        <label class="f">"Send End of day" reminder at<input class="i" type="time" name="rem_end" value="${h(s.reminders && s.reminders.end || "")}"></label></div>
        <label class="f">Language of her screens<select class="i" name="hk_lang">${[["both", "English + Tagalog (both)"], ["en", "English"], ["tl", "Tagalog"]].map(([v, t]) => `<option value="${v}" ${(s.hk_lang || "both") === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="f">People to cook for (default)<input class="i" type="number" min="1" max="30" name="meal_servings" value="${s.meal_servings || 4}"></label>
        <label class="f">Admins who can join without a code (emails)<input class="i" name="admin_emails" value="${h((s.admin_emails || []).join(", "))}" placeholder="name@example.com"></label>
        <details class="fold"><summary>More settings</summary>
        <h2 style="margin-top:8px">Calendar</h2>
        <div class="row"><label class="f">Week starts on<select class="i" name="week_starts">${days.map((x) => `<option value="${x}" ${+s.week_starts === x ? "selected" : ""}>${DAYS[x]}</option>`).join("")}</select></label>
        <label class="f">Week 1 starts on (4-week cycle)<input class="i" type="date" name="cycle_start" value="${h(s.cycle_start)}"></label></div>
        <h2 style="margin-top:16px">Checks and limits</h2>
        <div class="row"><label class="f">Spot checks per week<input class="i" type="number" min="0" max="50" name="spot_checks_per_week" value="${s.spot_checks_per_week}"></label>
        <label class="f">Max tasks per day (warning)<input class="i" type="number" min="1" max="200" name="max_tasks_per_day" value="${s.max_tasks_per_day}"></label>
        <label class="f">Keep photos (days, 0 = forever)<input class="i" type="number" min="0" max="1000" name="photo_retention_days" value="${s.photo_retention_days}"></label></div>
        <label class="f">Jobs go to<select class="i" name="default_assignee"><option value="">Anyone (first housekeeper who reports)</option>${me.people.map((p) => `<option value="${p.id}" ${s.default_assignee === p.id ? "selected" : ""}>${h(p.name)}</option>`).join("")}</select></label>
        </details>
        <button class="btn go full" type="submit" style="margin-top:14px">Save settings</button></form>
        <details class="fold card"><summary>Task list (V18): ${me.household.templates} tasks</summary><p>${me.household.templates} task templates. ${me.household.seed_digest ? "Imported seed " + h(me.household.seed_digest) + "." : "Not imported yet."}</p>
        <label class="f">Import household_seed_v18.json (safe to repeat: existing tasks are kept)<input class="i" type="file" accept="application/json,.json" id="seedfile"></label><button class="btn info" data-a="import">Import</button></details>`;
    },
    async audit(r) {
      const from = r.q.get("from") || addDays(me.today, -14), to = r.q.get("to") || me.today, type = r.q.get("type") || "";
      const d = await get(`/api/hh/events?from=${from}&to=${to}${type ? "&type=" + type : ""}`);
      window.__audit = d.items;
      return header("History (audit log)", "Every change is kept. Nothing can be edited or deleted.") +
        `<form id="af" class="card noprint"><div class="row"><label class="f">From<input class="i" type="date" name="from" value="${from}"></label><label class="f">To<input class="i" type="date" name="to" value="${to}"></label>
        <label class="f">Type<select class="i" name="type">${["", "task", "shopping", "food", "repair", "template", "settings", "member", "shift"].map((x) => `<option ${x === type ? "selected" : ""} value="${x}">${x || "all"}</option>`).join("")}</select></label></div>
        <div class="row"><button class="btn line" type="submit">Show</button><button class="btn line" type="button" data-a="csvaudit">Download CSV</button><button class="btn line" type="button" data-a="print">Print</button></div></form>
        <div class="card scroll"><table class="tbl"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Item</th><th>Change</th><th>Note</th></tr></thead><tbody>
        ${d.items.map((e) => `<tr><td>${fmtWhen(e.created)}</td><td>${h(e.actor_name)}</td><td>${h(e.subject_type)}</td><td>${e.subject_type === "task" ? `<a href="#occ/${e.subject_id}">${h(e.subject_id)}</a>` : h(e.subject_id)}</td><td>${h(e.action)}${e.from || e.to ? ` (${h(e.from)}→${h(e.to)})` : ""}</td><td>${h(e.note)}</td></tr>`).join("")}</tbody></table></div>`;
    },
    async review(r) { return reviewView(r.q.get("d") || me.today); },
    async print(r) { return printView(r.q.get("type") || "week", r.q.get("d") || me.today); },
    rules: rulesView, rule: ruleView, more: moreView, alerts: alertsView, cook: cookView, menu: cookView,
  };
  function weekStartOf(d) { const ws = (me.settings.week_starts || 0); return addDays(d, -((dow(d) - ws + 7) % 7)); }
  function cycleStartOf(d) { const base = weekStartOf(me.settings.cycle_start); const wk = Math.floor((Date.parse(weekStartOf(d)) - Date.parse(base)) / 6048e5); const w = ((wk % 4) + 4) % 4; return addDays(base, (wk - w) * 7); }
  const sumLine = (s) => `${s.finished} of ${s.total - s.skipped - s.moved} finished · ${s.verified_ok} checked OK · ${s.redo} redo · ${s.missed} missed · ${s.help} help · ${s.notdone} not done`;
  function calHead(v, base, from, to) {
    const step = v === "week" ? 7 : 28;
    return header("Calendar", `${fmtDay(from)} to ${fmtDay(to)}`) + `<div class="row noprint"><a class="btn line" href="#cal?v=${v}&d=${addDays(base, -step)}">← Back</a><a class="btn line" href="#cal?v=${v}&d=${me.today}">Today</a><a class="btn line" href="#cal?v=${v}&d=${addDays(base, step)}">Next →</a></div>
      <div class="tabs noprint" role="tablist"><button role="tab" aria-selected="${v === "week"}" data-go="#cal?v=week&d=${base}">Week</button><button role="tab" aria-selected="${v === "cycle"}" data-go="#cal?v=cycle&d=${base}">4 weeks</button>
      <button data-go="#print?type=${v === "week" ? "week" : "cycle"}&d=${base}">🖨️ Print</button><button data-a="csv" data-from="${from}" data-to="${to}">⬇️ CSV</button></div>`;
  }
  async function cycleView(base) {
    const cs = cycleStartOf(base), ce = addDays(cs, 27);
    const d = await get(`/api/hh/range?from=${cs}&to=${ce}`);
    const monthly = d.items.filter((x) => x.window_start);
    return calHead("cycle", base, cs, ce) +
      `<div class="card"><h2>4-week total: ${sumLine(d.summary)}</h2><p class="small muted">Six working days a week. Friday off.</p></div>
      <div class="card scroll"><table class="tbl"><thead><tr><th>Week</th><th>Dates</th><th>Planned</th><th>Finished</th><th>Checked OK</th><th>Redo</th><th>Missed</th><th>Help</th><th>Not done</th><th>Skipped</th></tr></thead><tbody>
      ${d.weeks.map((w) => `<tr><td><b>Week ${w.cycle_week}</b></td><td><a href="#cal?v=week&d=${w.start}">${fmtDay(w.start)}</a></td><td>${w.summary.total - w.summary.moved}</td><td>${w.summary.finished}</td><td>${w.summary.verified_ok}</td><td>${w.summary.redo}</td><td>${w.summary.missed}</td><td>${w.summary.help}</td><td>${w.summary.notdone}</td><td>${w.summary.skipped}</td></tr>`).join("")}</tbody></table></div>
      <div class="card"><h2>Monthly and weekly jobs</h2><table class="tbl"><thead><tr><th>When</th><th>Task</th><th>Status</th></tr></thead><tbody>${monthly.map((x) => `<tr><td>${x.cycle_week ? "Week " + x.cycle_week : "Cycle"}</td><td><a href="#occ/${x.id}">${h(x.title)}</a></td><td class="st-${x.status}">${h(FAM_STATUS[x.status])}${x.missed ? " (missed)" : ""}</td></tr>`).join("")}</tbody></table></div>
      ${d.weeks.map((w) => w.incomplete.length ? `<details class="fold card"><summary>Week ${w.cycle_week}: ${w.incomplete.length} incomplete</summary><ul class="list">${w.incomplete.map((x) => `<li><a href="#occ/${x.id}">${h(x.title)}</a> · ${fmtDay(x.due_date)} · ${h(FAM_STATUS[x.status])}</li>`).join("")}</ul></details>` : "").join("")}`;
  }
  async function reviewView(base) {
    const cs = cycleStartOf(base), ce = addDays(cs, 27);
    const [d, ev, rep, shop] = await Promise.all([get(`/api/hh/range?from=${cs}&to=${ce}`), get(`/api/hh/events?from=${cs}&to=${ce}&type=task`), get("/api/hh/repairs"), get("/api/hh/shopping")]);
    const checks = ev.items.filter((e) => e.action === "verified_ok" || e.action === "redo");
    const byId = Object.fromEntries(d.items.map((x) => [x.id, x]));
    const unfinishedMonthly = d.items.filter((x) => x.window_start && ["due", "help", "notdone"].includes(x.status) && !x.moved_to);
    const probs = d.items.filter((x) => x.kind !== "redo" && (x.missed || x.status === "redo" || x.status === "notdone"));
    const reps = rep.items.filter((x) => x.created.slice(0, 10) >= addDays(cs, -1) || (x.status !== "closed" && x.status !== "cancelled"));
    return header("Monthly review", `4-week cycle ${fmtDay(cs)} to ${fmtDay(ce)}`) +
      `<div class="row noprint"><a class="btn line" href="#review?d=${addDays(cs, -28)}">← Back</a><a class="btn line" href="#review?d=${addDays(cs, 28)}">Next →</a><button class="btn line" data-a="print">🖨️ Print</button></div>
      <div class="card"><h2>A. Family spot checks (target ${me.settings.spot_checks_per_week} a week)</h2><table class="tbl"><thead><tr><th>Week</th><th>Job checked</th><th>Result</th><th>By</th></tr></thead><tbody>
      ${checks.slice().reverse().map((e) => { const x = byId[e.subject_id]; return `<tr><td>${x ? "Week " + x.cycle_week : ""}</td><td>${h(x ? x.title : e.subject_id)}</td><td>${e.action === "verified_ok" ? "OK" : "CLEAN AGAIN"}</td><td>${h(e.actor_name)}</td></tr>`; }).join("") || '<tr><td colspan="4">No checks yet.</td></tr>'}</tbody></table></div>
      <div class="card"><h2>B. Jobs not done or done badly (${probs.length})</h2><table class="tbl"><thead><tr><th>Date</th><th>Job</th><th>Status</th><th>Fix by</th></tr></thead><tbody>
      ${probs.slice(0, 300).map((x) => `<tr><td>${fmtDay(x.due_date)}</td><td>${h(x.title)}</td><td>${h(FAM_STATUS[x.status])}${x.missed ? " (missed)" : ""}</td><td>${x.followup ? "correction task" : x.moved_to ? "moved" : ""}</td></tr>`).join("") || '<tr><td colspan="4">None.</td></tr>'}</tbody></table></div>
      <div class="card"><h2>C. Maintenance calls and follow-up</h2><table class="tbl"><thead><tr><th>Date</th><th>Problem / room</th><th>Status</th><th>Next visit</th><th>Fixed?</th></tr></thead><tbody>
      ${reps.map((x) => `<tr><td>${fmtWhen(x.created)}</td><td>${h(x.room)}: ${h(x.description)}</td><td>${h(REPAIR_FAM[x.status])}</td><td>${h(x.visit_at || x.next_followup_at || "")}</td><td>${x.status === "closed" ? "Yes" : "No"}</td></tr>`).join("") || '<tr><td colspan="5">None.</td></tr>'}</tbody></table></div>
      <div class="card"><h2>End of month</h2><p><b>Unfinished monthly jobs:</b> ${unfinishedMonthly.map((x) => h(x.title)).join("; ") || "none"}</p><p><b>Supplies to buy:</b> ${shop.items.filter((x) => x.status === "requested" || x.status === "approved").map((x) => h(x.item)).join("; ") || "none"}</p>
      <p class="printonly">Staff initials: ________ Family initials: ________ Review date: ________ · Ask before paid repairs or letting workers inside.</p></div>`;
  }
  async function printView(type, base) {
    if (type === "cycle") {
      const cs = cycleStartOf(base), ce = addDays(cs, 27);
      const d = await get(`/api/hh/range?from=${cs}&to=${ce}`);
      const monthly = d.items.filter((x) => x.window_start);
      return `<div class="noprint row"><button class="btn line" data-a="back">← Back</button><button class="btn go" data-a="print">🖨️ Print or save as PDF</button></div>
        <h1 style="font-size:16pt;margin:6px 0">MONTHLY AND OCCASIONAL JOBS · ${fmtDay(cs)} to ${fmtDay(ce)}</h1><p class="small">Friday is OFF. Housekeeper: DONE only when finished. Family: CHECKED only for jobs you inspect.</p>
        <table class="tbl"><thead><tr><th style="width:12%">When</th><th>Task</th><th style="width:14%">Done</th><th style="width:16%">Family check</th></tr></thead><tbody>
        ${monthly.map((x) => `<tr><td>${x.cycle_week ? "WEEK " + x.cycle_week : x.frequency === "every_3_months" ? "EVERY 3 MONTHS" : x.frequency === "every_6_months" ? "EVERY 6 MONTHS" : ""}${x.frequency === "weekly_any" ? " (weekly)" : ""}</td><td>${h(x.title)}</td><td>${["done", "corrected", "verified_ok"].includes(x.status) ? "✓ " + fmtDay(x.done_at ? x.done_at.slice(0, 10) : x.due_date) : "☐"}</td><td>${x.verify_result === "ok" ? "✓ OK" : x.verify_result === "redo" ? "CLEAN AGAIN" : "☐"}</td></tr>`).join("")}</tbody></table>
        <h2 style="font-size:12pt">Week totals</h2><table class="tbl"><thead><tr><th>Week</th><th>Planned</th><th>Finished</th><th>Checked OK</th><th>Redo</th><th>Missed</th></tr></thead><tbody>${d.weeks.map((w) => `<tr><td>Week ${w.cycle_week} (${fmtDay(w.start)})</td><td>${w.summary.total - w.summary.moved}</td><td>${w.summary.finished}</td><td>${w.summary.verified_ok}</td><td>${w.summary.redo}</td><td>${w.summary.missed}</td></tr>`).join("")}</tbody></table>`;
    }
    const ws = weekStartOf(base), we = addDays(ws, 6);
    const d = await get(`/api/hh/range?from=${ws}&to=${we}`);
    const work = d.days.filter((x) => x.working);
    const rows = {};
    for (const x of d.items.filter((y) => !y.window_start)) { const k = x.template || x.id; (rows[k] = rows[k] || { title: x.title, items: {} }).items[x.due_date] = x; }
    const mark = (o) => !o ? "" : o.moved_to ? "→" : ["done", "corrected", "verified_ok"].includes(o.status) ? "✓" : o.status === "skipped" ? "–" : o.status === "help" ? "?" : o.status === "notdone" ? "✗" : "☐";
    return `<div class="noprint row"><button class="btn line" data-a="back">← Back</button><button class="btn go" data-a="print">🖨️ Print or save as PDF</button></div>
      <h1 style="font-size:16pt;margin:6px 0">WEEKLY CHECKLIST · Week ${d.weeks[0] ? d.weeks[0].cycle_week : ""} · ${fmtDay(ws)} to ${fmtDay(we)}</h1><p class="small">Friday = full day OFF. Tick ONLY after the job is done. Use separate cloths for toilet / bathroom / kitchen / floor.</p>
      <table class="tbl"><thead><tr><th style="width:46%">JOB</th>${work.map((x) => `<th>${x.weekday.slice(0, 3).toUpperCase()} ${+x.date.slice(8)}</th>`).join("")}</tr></thead><tbody>
      ${Object.values(rows).map((r) => `<tr><td>${h(r.title)}</td>${work.map((x) => `<td style="text-align:center">${mark(r.items[x.date])}</td>`).join("")}</tr>`).join("")}</tbody></table>
      <h2 style="font-size:12pt">Jobs for this week</h2><table class="tbl"><tbody>${d.items.filter((y) => y.window_start).map((x) => `<tr><td>${h(x.title)}</td><td style="width:16%">${mark(x)}</td></tr>`).join("")}</tbody></table>`;
  }
  const shopFamLi = (x) => `<li><b>${h(x.item)}</b>${x.quantity ? " · " + h(x.quantity) : ""} <span class="pill ${x.urgency === "today" ? "bad" : x.urgency === "soon" ? "warn" : ""}">${h(URG[x.urgency])}</span> <span class="pill">${h(SHOP[x.status])}</span>${x.times_asked > 1 ? ` <span class="small muted">×${x.times_asked}</span>` : ""}<br><span class="small muted">${h(x.requested_name)} · ${fmtWhen(x.created)}</span>${x.note ? `<br><span class="small">${h(x.note)}</span>` : ""}${x.has_photo ? ` <button class="linkbtn" data-a="shopphoto" data-id="${x.id}">Photo</button>` : ""}
    ${x.status === "requested" || x.status === "approved" ? `<div class="row" style="margin-top:6px">${x.status === "requested" ? `<button class="btn line" style="min-height:44px" data-a="shopst" data-v="approved" data-id="${x.id}">Approve</button>` : ""}<button class="btn go" style="min-height:44px" data-a="shopst" data-v="bought" data-id="${x.id}">Bought</button><button class="btn line" style="min-height:44px" data-a="shopst" data-v="not_needed" data-id="${x.id}">Not needed</button></div>` : ""}</li>`;
  const foodFamLi = (x) => `<li><b>${h(x.item)}</b> <span class="pill ${x.issue === "use_soon" ? "warn" : "bad"}">${h(FOOD[x.issue])}</span> <span class="pill">${h(FOODST[x.status])}</span><br><span class="small muted">${h(x.reported_name)} · ${fmtWhen(x.created)}</span>${x.note ? `<br>${h(x.note)}` : ""}${x.reply ? `<br><span class="small">Answer: ${h(x.reply)}</span>` : ""}
    ${x.status !== "done" ? `<div class="row" style="margin-top:6px">${x.status === "open" ? `<button class="btn line" style="min-height:44px" data-a="foodst" data-v="seen" data-id="${x.id}">Seen</button>` : ""}<button class="btn go" style="min-height:44px" data-a="foodreply" data-id="${x.id}">Answer and close</button></div>` : ""}</li>`;
  function repairCardFam(x, vendors) {
    const st = x.status, closed = st === "closed" || st === "cancelled";
    return `<div class="card"><h3><a href="#repair/${x.id}">${h(x.room || "Problem")}: ${h(x.description)}</a></h3>
      <p><span class="pill ${x.urgency === "safety" ? "bad" : x.urgency === "urgent" ? "warn" : ""}">${x.urgency === "safety" ? "Safety" : h(x.urgency)}</span> <span class="pill info">${h(REPAIR_FAM[st])}</span> <span class="small muted">by ${h(x.reported_name)} · ${fmtWhen(x.created)}</span></p>
      ${x.vendor ? `<p class="small">Vendor: <b>${h(x.vendor.name)}</b> <a href="tel:${h(x.vendor.phone)}">${h(x.vendor.phone)}</a></p>` : ""}${x.visit_at ? `<p class="small">Visit: ${h(x.visit_at.replace("T", " "))}</p>` : ""}${x.next_followup_at && !closed ? `<p class="small">Next follow-up: ${fmtDay(x.next_followup_at)}</p>` : ""}${x.outcome ? `<p class="small">Result: ${h(x.outcome)}</p>` : ""}
      ${x.has_photo ? `<button class="linkbtn" data-a="repphoto" data-id="${x.id}">See photo</button>` : ""}
      ${closed ? "" : `<div class="row" style="margin-top:6px">${st === "reported" ? `<button class="btn go" data-a="rapprove" data-id="${x.id}">Approve contact…</button>` : ""}
        ${st !== "reported" ? `<button class="btn line" data-a="aftercall" data-id="${x.id}">Log call / visit…</button>` : ""}
        <button class="btn line" data-a="rfollow" data-id="${x.id}">Follow-up date…</button>
        ${st === "work_done" || st !== "reported" ? `<button class="btn go" data-a="rclose" data-id="${x.id}">Confirm fixed and close</button>` : ""}
        <button class="btn line" data-a="rnote" data-id="${x.id}">Note / cost…</button><button class="btn line" data-a="rcancel" data-id="${x.id}">Cancel…</button></div>`}
    </div>`;
  }
  function schedText(t) {
    if (t.frequency === "weekly") return "Every " + DAYS[t.weekday];
    if (t.frequency === "monthly") return "Week " + t.week_of_month + " of each 4-week cycle";
    if (t.frequency === "every_3_months" || t.frequency === "every_6_months") return "Every " + (t.interval_cycles || (t.frequency === "every_3_months" ? 3 : 6)) + " cycles";
    return FREQ[t.frequency] || t.frequency;
  }
  function tplFields(t) {
    t = t || { frequency: "weekly", weekday: 0, steps: [], safety: [], priority: "normal", active: true, category: "Weekly chores", area: "" };
    const cats = ["Daily", "Weekly chores", "Appliances and tools", "Monthly and occasional"];
    return `<label class="f">Task (short, simple English)<input class="i" name="title" value="${h(t.title || "")}" maxlength="300" required></label>
      <label class="f">Steps (one per line)<textarea class="i" name="steps" rows="5">${h((t.steps || []).join("\n"))}</textarea></label>
      <label class="f">Safety notes (one per line)<textarea class="i" name="safety" rows="3">${h((t.safety || []).join("\n"))}</textarea></label>
      <div class="row"><label class="f">Category<select class="i" name="category">${cats.map((c) => `<option ${t.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></label><label class="f">Area<input class="i" name="area" value="${h(t.area || "")}" maxlength="60"></label></div>
      <div class="row"><label class="f">How often<select class="i" name="frequency">${Object.keys(FREQ).map((k) => `<option value="${k}" ${t.frequency === k ? "selected" : ""}>${FREQ[k]}</option>`).join("")}</select></label>
      <label class="f">Weekday (for every week)<select class="i" name="weekday">${[0, 1, 2, 3, 4, 6].map((x) => `<option value="${x}" ${t.weekday === x ? "selected" : ""}>${DAYS[x]}</option>`).join("")}</select></label>
      <label class="f">Week (for monthly)<select class="i" name="week_of_month">${[1, 2, 3, 4].map((x) => `<option value="${x}" ${t.week_of_month === x ? "selected" : ""}>Week ${x}</option>`).join("")}</select></label>
      <label class="f">Every N cycles (3/6 months)<input class="i" type="number" min="1" max="13" name="interval_cycles" value="${h(t.interval_cycles || "")}"></label></div>
      <div class="row"><label class="f">Priority<select class="i" name="priority">${["normal", "high", "low"].map((x) => `<option ${t.priority === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
      <label class="f"><input type="checkbox" name="active" ${t.active ? "checked" : ""}> Active</label><label class="f"><input type="checkbox" name="requires_photo" ${t.requires_photo ? "checked" : ""}> Ask for a photo</label></div>`;
  }
  function tplBody(f) {
    const v = (n) => f.elements[n] ? f.elements[n].value : undefined;
    const freq = v("frequency");
    return { title: v("title"), steps: v("steps"), safety: v("safety"), category: v("category"), area: v("area"), frequency: freq,
      weekday: freq === "weekly" ? v("weekday") : undefined, week_of_month: freq === "monthly" ? v("week_of_month") : undefined,
      interval_cycles: freq.indexOf("every_") === 0 ? (v("interval_cycles") || (freq === "every_3_months" ? 3 : 6)) : undefined,
      priority: v("priority"), active: f.elements.active.checked, requires_photo: f.elements.requires_photo.checked, reason: v("reason") };
  }
  function csv(rows) { return rows.map((r) => r.map((c) => { c = String(c == null ? "" : c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(",")).join("\n"); }
  function download(name, text) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv" })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }

  // ------------------------------------------------------------ simple job form (add / change)
  const FREQ_SIMPLE = { daily: "Every day", weekly: "One day a week", weekly_any: "Once a week, any day", monthly: "Once a month", once: "One day only" };
  function jobForm(t) {
    t = t || { frequency: "weekly", weekday: dow(me.today) === 5 ? 6 : dow(me.today), week_of_month: 1, steps: [] };
    const f = t.frequency.indexOf("every_") === 0 ? "monthly" : t.frequency;
    const vis = (k) => (k.split(" ").includes(f) ? "" : "hidden");
    return `<label class="f">The job (short, simple English)<input class="i" name="title" value="${h(t.title || "")}" maxlength="300" required placeholder="Example: Clean the balcony glass"></label>
      <label class="f">How often?</label>${chips("freq", t.id ? Object.fromEntries(Object.entries(FREQ_SIMPLE).filter(([k]) => k !== "once")) : FREQ_SIMPLE, f)}
      <div data-show-for="weekly" ${vis("weekly")}><label class="f">Which day?</label>${chips("weekday", { 0: "Sun", 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 6: "Sat" }, String(t.weekday == null ? 0 : t.weekday))}</div>
      <div data-show-for="monthly" ${vis("monthly")}><label class="f">Which week of the 4-week cycle?</label>${chips("week", { 1: "Week 1", 2: "Week 2", 3: "Week 3", 4: "Week 4" }, String(t.week_of_month || 1))}</div>
      <div data-show-for="once" ${vis("once")}><label class="f">Which day?<input class="i noauto" type="date" name="date" min="${me.today}"></label></div>
      <details class="fold"><summary>Steps (optional)</summary><label class="f">One step per line<textarea class="i noauto" name="steps" rows="4">${h((t.steps || []).join("\n"))}</textarea></label></details>`;
  }
  async function saveJob(f, id) {
    const freq = f.elements.freq.value, title = f.elements.title.value.trim(), steps = f.elements.steps.value;
    if (!title) throw new Error("Please write the job.");
    if (freq === "once") {
      const date = f.elements.date.value; if (!date) throw new Error("Choose the day.");
      if (dow(date) === 5) throw new Error("Friday is a rest day. Choose another day.");
      try { await api("POST", "/api/hh/jobs", { title, steps, date, force: !!f.dataset.force }); }
      catch (err) { if (err.status === 409 && err.data && err.data.warning === "workload") { f.dataset.force = "1"; $("button[type=submit]", f).textContent = "Add anyway"; } throw err; }
      return "Added for " + fmtDay(date) + ".";
    }
    const body = { title, steps, frequency: freq, category: { daily: "Daily", weekly: "Weekly chores", weekly_any: "Weekly chores", monthly: "Monthly and occasional" }[freq] };
    if (freq === "weekly") body.weekday = +f.elements.weekday.value;
    if (freq === "monthly") body.week_of_month = +f.elements.week.value;
    if (id) { body.reason = "Changed from the Tasks list"; await api("POST", "/api/hh/templates/" + id, body); return "Saved. It applies from today."; }
    body.area = "Extra"; await api("POST", "/api/hh/templates", body); return "Added. It starts today.";
  }

  // ------------------------------------------------------------ recipes from Dorm Kitchen Atlas (read live from that site)
  let RECIPES = null, RTL = null;
  // first {...} object written after a marker in a page's script (reads the recipe site's data)
  function objAfter(t, mark) {
    const i = t.indexOf(mark); if (i < 0) return null;
    let k = i + mark.length, depth = 0, inStr = false, esc = false;
    for (; k < t.length; k++) { const ch = t[k]; if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; } if (ch === '"') inStr = true; else if (ch === "{") depth++; else if (ch === "}") { depth--; if (!depth) { k++; break; } } }
    try { return JSON.parse(t.slice(i + mark.length, k)); } catch (e) { return null; }
  }
  // Tagalog for the recipe steps and ingredient names of the recipe bank
  async function loadRTL() {
    if (RTL) return RTL;
    try { const r = await fetch("/sites/household/recipe_tl.json"); RTL = r.ok ? await r.json() : { steps: {}, names: {} }; } catch (e) { return { steps: {}, names: {} }; }
    return RTL;
  }
  // a dish picture with its credit (outside link from the recipe site)
  function dishPhoto(p, small) {
    if (p && p.house && p.file) {
      const k = h(p.house + "/" + p.file);
      if (small) return `<img class="dish sm" data-rphoto="${k}" alt="">`;
      return `<figure class="dish"><img data-rphoto="${k}" alt="Dish photo"><figcaption class="small muted">${Lp("Photo from our meal plan")}</figcaption></figure>`;
    }
    if (!p || !/^https:\/\//.test(p.url || "")) return "";
    if (small) return `<img class="dish sm" src="${h(p.url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`;
    return `<figure class="dish"><img src="${h(p.url)}" alt="${h(p.caption || "Dish photo")}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('figure').remove()"><figcaption class="small muted">${Lp("Example photo")}${p.publisher ? ` · ${p.source ? `<a href="${h(p.source)}" target="_blank" rel="noopener noreferrer">${h(p.publisher)}</a>` : h(p.publisher)}` : ""}</figcaption></figure>`;
  }
  function fmtF(x) { return String(Math.round(x * 100) / 100); }
  // our own recipe photos are private: fetch them with the sign-in, then show
  const RPH = {};
  function hydratePhotos(root) {
    (root || document).querySelectorAll("img[data-rphoto]:not([src])").forEach((img) => {
      const k = img.dataset.rphoto, [rid, file] = k.split("/");
      img.setAttribute("src", "data:image/gif;base64,R0lGODlhAQABAAAAACw=");
      (RPH[k] || (RPH[k] = api("GET", `/api/hh/rphoto/${encodeURIComponent(rid)}?f=${encodeURIComponent(file)}`, undefined, { blob: true }).then((b) => URL.createObjectURL(b))))
        .then((u) => { img.src = u; }).catch(() => { delete RPH[k]; const fig = img.closest("figure"); (fig || img).remove(); });
    });
  }
  new MutationObserver(() => hydratePhotos()).observe(document.body, { childList: true, subtree: true });
  function houseRecipe(x) {
    return { id: "h" + x.id, house: x.id, name: x.name, tl_name: x.tl_name, cat: "Our recipes", meal: x.meal, cuisine: "", time: x.time, equip: "", veg: false, allergens: [], base: x.base || 1,
      steps: x.steps, tl_steps: x.tl_steps, note: x.note, tl_note: x.tl_note, ingredients: x.ingredients, active: x.active,
      photo: x.photos.length ? { house: x.id, file: x.photos[0] } : null, photos: x.photos.map((p) => ({ house: x.id, file: p })) };
  }
  async function loadRecipes() {
    if (RECIPES) return RECIPES;
    let ours = [];
    try { ours = (await api("GET", "/api/hh/recipes")).items.filter((x) => x.active).map(houseRecipe); } catch (e) {}
    const r = await fetch("/sites/dorm-kitchen-atlas/index.html", { cache: "no-cache" });
    if (!r.ok) throw new Error("Could not open the recipe bank.");
    const t = await r.text();
    const i = t.indexOf("const DATA=");
    if (i < 0) throw new Error("Recipe bank format changed.");
    let k = i + 11, depth = 0, inStr = false, esc = false;
    for (; k < t.length; k++) { const ch = t[k]; if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; } if (ch === '"') inStr = true; else if (ch === "{") depth++; else if (ch === "}") { depth--; if (!depth) { k++; break; } } }
    const D = JSON.parse(t.slice(i + 11, k)), I = D.ingredients || {};
    const P = objAfter(t, "const PHOTO_CATALOG=") || {};
    RECIPES = D.recipes.map((x) => ({ id: x.id, photo: P[String(x.id)] ? { url: P[String(x.id)].url, source: P[String(x.id)].source, publisher: P[String(x.id)].publisher, caption: P[String(x.id)].caption } : null, name: x.name, cat: x.cat, meal: x.meal, cuisine: x.cuisine, time: x.time, equip: x.equip, veg: x.veg, spicy: x.spicy, allergens: x.allergens || [], steps: x.steps || [],
      ingredients: (x.keys || []).map((key) => (I[key] ? { name: I[key][0], amount: I[key][1] } : { name: key, amount: "" }))
        .concat((x.seasoning || []).filter((z) => !(x.keys || []).includes(z.key)).map((z) => ({ name: z.name, amount: z.amount }))) }));
    RECIPES = ours.concat(RECIPES);
    return RECIPES;
  }
  function recipeList(list) {
    return list.length ? `<ul class="list">${list.slice(0, 40).map((x) => `<li class="dishrow">${dishPhoto(x.photo, true)}<span><button class="linkbtn" style="text-align:left" data-a="pickrecipe" data-id="${x.id}"><b>${h(x.name)}</b></button><br><span class="small muted">${x.house ? `⭐ Our recipe · ${h(x.meal)} · ${x.time} min · makes ${x.base}` : `${h(x.meal)} · ${h(x.cat)} · ${x.time} min · ${h(x.equip)}${x.veg ? " · vegetarian" : ""}`}</span></span></li>`).join("")}</ul>${list.length > 40 ? `<p class="small muted">${list.length - 40} more: type more words.</p>` : ""}` : '<p class="muted">No recipe found.</p>';
  }
  function filterRecipes(q, meal) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (RECIPES || []).filter((x) => (!meal || x.meal === meal) && words.every((w) => (x.name + " " + x.cat + " " + x.cuisine + " " + x.ingredients.map((i) => i.name).join(" ")).toLowerCase().includes(w)));
  }
  async function openCookAdd(pre) {
    pre = pre || {};
    openSheet(`<h2 id="sheetT">Add to the cooking menu</h2><p class="small muted">⭐ Our recipes come first, then Dorm Kitchen Atlas. New recipes there show here too.</p>
      <label class="f">Search a recipe<input class="i" id="rq" placeholder="Example: chicken rice" autocomplete="off"></label>
      ${chips("rmeal", { "": "All", Breakfast: "Breakfast", Lunch: "Lunch", Dinner: "Dinner", Snack: "Snack" }, pre.meal || "")}
      <div id="rres"><p class="muted">Loading recipes…</p></div>`);
    sheet.dataset.cook = JSON.stringify(pre);
    try { await loadRecipes(); } catch (err) { $("#rres").innerHTML = `<p class="banner bad">${h(err.message)}</p>`; return; }
    if (pre.recipe) return showPicked(pre.recipe);
    $("#rres").innerHTML = recipeList(filterRecipes("", pre.meal || ""));
  }
  function showPicked(id) {
    const r = (RECIPES || []).find((x) => String(x.id) === String(id)); if (!r) return toast("Recipe not found.");
    const pre = JSON.parse(sheet.dataset.cook || "{}");
    const days = { 0: "Sun", 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 6: "Sat" };
    sheet.innerHTML = `<div class="in"><form><h2 id="sheetT">${h(r.name)}</h2><p class="small muted">${r.house ? `⭐ Our recipe · ${h(r.meal)} · ${r.time} min · makes ${r.base} portion${r.base > 1 ? "s" : ""}` : `${h(r.meal)} · ${h(r.cat)} · ${r.time} min for 1 person · ${h(r.equip)}`}</p>${dishPhoto(r.photo)}
      ${r.photos && r.photos.length > 1 ? `<div class="row">${r.photos.slice(1).map((p) => dishPhoto(p, true)).join("")}</div>` : ""}
      <details class="fold"><summary>Ingredients and steps</summary><ul>${r.ingredients.map((x) => `<li>${h(x.name)}${x.amount ? ": " + h(x.amount) : ""}</li>`).join("")}</ul><ol>${r.steps.map((x) => `<li>${h(x)}</li>`).join("")}</ol>${r.note ? `<p class="small">${h(r.note)}</p>` : ""}</details>
      <label class="f">Which meal?</label>${chips("meal", { Breakfast: "Breakfast", Lunch: "Lunch", Dinner: "Dinner", Snack: "Snack" }, pre.meal || r.meal)}
      <label class="f">When?</label>${chips("when", { weekly: "Every week", once: "One day only" }, "weekly")}
      <div data-show-for="weekly"><label class="f">Which day?</label>${chips("weekday", days, pre.weekday != null ? String(pre.weekday) : String(dow(me.today) === 5 ? 6 : dow(me.today)))}</div>
      <div data-show-for="once" hidden><label class="f">Date<input class="i noauto" type="date" name="date" min="${me.today}"></label></div>
      <label class="f">For how many people?<input class="i noauto" type="number" name="servings" min="1" max="30" value="${r.house ? r.base : me.settings.meal_servings || 4}"></label>
      <label class="f">Note for her (you can skip)<input class="i noauto" name="note" maxlength="300" placeholder="Example: less chilli"></label>
      <button class="btn go full" type="submit" style="margin-top:12px">Add to the menu</button></form>
      <div class="row" style="margin-top:12px"><button class="btn line" type="button" data-a="cookback">← Other recipe</button><button class="btn line" type="button" data-close>Close</button></div></div>`;
    $("form", sheet).addEventListener("submit", async (e) => {
      e.preventDefault(); const f = e.target;
      try {
        const body = { meal: f.elements.meal.value, recipe: r.house ? { house: r.house, name: r.name } : r, servings: f.elements.servings.value, note: f.elements.note.value };
        if (f.elements.when.value === "once") { if (!f.elements.date.value) throw new Error("Choose the date."); if (dow(f.elements.date.value) === 5) throw new Error("Friday is a rest day."); body.date = f.elements.date.value; }
        else body.weekday = +f.elements.weekday.value;
        await api("POST", "/api/hh/meals", body);
        sheet.close(); toast("Added to the menu. It starts today."); history.replaceState(null, "", "#cook"); softRefresh();
      } catch (err) { showErr(err, f); }
    });
  }
  async function cookView(r) {
    const m = await get("/api/hh/meals");
    const items = m.items.filter((x) => x.active);
    const days = [0, 1, 2, 3, 4, 6].filter((d) => !me.settings.rest_days.includes(d));
    const fam = !asHK();
    if (fam && r && r.q && r.q.get("add")) setTimeout(() => openCookAdd({ recipe: r.q.get("add") }), 50);
    let byId = {};
    if (items.some((x) => !(x.recipe && x.recipe.photo) && x.recipe_id)) { try { (await loadRecipes()).forEach((y) => { byId[y.id] = y.photo; }); } catch (e) {} }
    const cell = (x) => `<li><span class="dishrow">${dishPhoto((x.recipe && x.recipe.photo) || byId[x.recipe_id], true)}<span><button class="linkbtn" style="text-align:left" data-a="mealedit" data-id="${x.id}"><b>${h(x.meal)}:</b> ${h(x.recipe_name)}</button> <span class="small muted">for ${x.servings}</span></span></span></li>`;
    return header("Cooking menu", "Recipes from Dorm Kitchen Atlas become cooking jobs on their day") +
      days.map((d) => {
        const list = items.filter((x) => x.weekday === d).sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
        return `<div class="card"><h2>Every ${DAYS[d]}</h2>${list.length ? `<ul class="list">${list.map(cell).join("")}</ul>` : '<p class="muted small">Nothing planned.</p>'}${fam ? `<button class="btn line" style="min-height:44px" data-a="cookadd" data-d="${d}">+ Add a meal</button>` : ""}</div>`;
      }).join("") +
      `<div class="card"><h2>One day only</h2>${items.some((x) => x.date) ? `<ul class="list">${items.filter((x) => x.date).sort((a, b) => (a.date < b.date ? -1 : 1)).map((x) => cell(x).replace("<li>", `<li>${fmtDay(x.date)} · `)).join("")}</ul>` : '<p class="muted small">None.</p>'}${fam ? '<button class="btn line" style="min-height:44px" data-a="cookadd" data-once="1">+ Add for one day</button>' : ""}</div>` +
      (fam ? await ourRecipesCard() : "") +
      (fam ? `<p class="small muted"><a href="/sites/dorm-kitchen-atlas/" target="_blank" rel="noopener">Open Dorm Kitchen Atlas</a>: on any recipe there, press "Add to home menu".</p>` : "");
  }
  async function ourRecipesCard() {
    let list = []; try { list = (await get("/api/hh/recipes")).items; } catch (e) {}
    const row = (x) => `<li class="dishrow${x.active ? "" : " muted"}">${dishPhoto(x.photos.length ? { house: x.id, file: x.photos[0] } : null, true)}<span><button class="linkbtn" style="text-align:left" data-a="ouradd" data-id="h${x.id}"><b>${h(x.name)}</b></button><br><span class="small muted">${h(x.meal)} · ${x.time} min · makes ${x.base} · ${x.photos.length} photo${x.photos.length === 1 ? "" : "s"}${x.active ? "" : " · off"}</span>
      ${isOwner() ? ` <button class="linkbtn small" data-a="ouractive" data-id="${x.id}" data-v="${x.active ? "0" : "1"}">${x.active ? "Hide" : "Show"}</button>` : ""}</span></li>`;
    return `<div class="card"><h2>⭐ Our recipes</h2><p class="small muted">Your own dishes with photos. Only your household sees them. Tap one to add it to the menu.</p>
      ${list.length ? `<ul class="list">${list.map(row).join("")}</ul>` : '<p class="muted small">None yet.</p>'}
      ${isOwner() ? `<details class="fold"><summary class="small">Import recipes from a file</summary><input type="file" id="recfile" aria-label="Recipes file" accept=".json,application/json" multiple><button class="btn line" data-a="recimport" style="margin-top:8px">Import</button><p class="small muted">Same names are updated, not doubled.</p></details>` : ""}</div>`;
  }
  async function alertsView() {
    const a = await get("/api/hh/alerts");
    const host = new URL(a.subscribe_url || "https://ntfy.sh").host;
    const fam = !asHK();
    const T = (x) => (fam ? h(x) : L(x));
    return header(T("Phone alerts"), fam ? "Get a pop-up when she needs help, reports danger or sends End of day" : L("Get a pop-up reminder on this phone")) +
      `<div class="card"><h2>${T("Pop-ups on this phone")}</h2>
      ${a.on ? `<p class="banner ok">${T("On.")}</p><ol class="steps"><li>Install the free <b>ntfy</b> app: <a href="https://play.google.com/store/apps/details?id=io.heckel.ntfy" target="_blank" rel="noopener">Google Play</a> or <a href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noopener">App Store</a>.</li>
        <li><a class="btn info" style="min-height:44px" href="ntfy://${h(host)}/${h(a.topic)}">${T("Connect this phone")}</a>. If that does not open the app: in ntfy press +, and type this name: <b style="user-select:all">${h(a.topic)}</b></li>
        <li><button class="btn line" style="min-height:44px" data-a="alerttest">${T("Send a test")}</button></li></ol>
        <p class="small muted">Keep this name private. Anyone with it can read the alerts. Alerts say only short things like "5 jobs left today".</p>
        <button class="btn line" data-a="alerton" data-v="0">${T("Turn off")}</button>`
        : `<p>${fam ? "Alerts when she asks for help, reports a problem or danger, needs shopping today, or sends End of day." : L("Reminders like \"5 jobs left today\", and a message when the family answers you.")}</p><button class="btn go full" data-a="alerton" data-v="1">${T("Turn on pop-ups")}</button>`}
      </div>
      <div class="card"><label class="f"><input type="checkbox" data-a="alertemail" ${a.email ? "checked" : ""}> ${T("Also send them by email")}</label></div>
      ${!fam ? `<p class="small muted">${L("No alerts on Friday, in your breaks or after your work time.")}</p>` : ""}`;
  }

  // ------------------------------------------------------------ actions
  const REASONS_HELP = { unclear: "I don't understand", supplies: "No supplies", no_time: "No time", tool: "Broken tool", unsafe: "Not safe", other: "Other" };
  const REASONS_NO = { no_time: "Not enough time", supplies: "No supplies", tool: "Broken tool", unclear: "I don't know how", other: "Other" };
  async function doTask(id, action, note, reason, photo) {
    const card = $("#t-" + id);
    if (card) { const a = $(".acts", card); if (a) a.outerHTML = `<div class="state wait" role="status">⏳ ${L("Sending…")}</div>`; }
    const r = await act("/api/hh/occ/" + id, { action, note: note || "", reason: reason || "" }, id, photo);
    if (r.ok) toast(Lp(action === "done" ? "✓ Saved. Thank you!" : action === "undo" ? "Undone." : "Sent to the family."));
    else if (r.queued) toast(Lp("Not sent yet. It will send when the internet is back."));
    else toast(r.error.message);
    softRefresh();
  }
  document.addEventListener("click", async (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { location.hash = go.dataset.go; return; }
    const b = e.target.closest("[data-a]");
    if (!b) return;
    const a = b.dataset.a, id = b.dataset.id;
    try {
      if (a === "done") return doTask(id, "done");
      if (a === "undo") return doTask(id, "undo");
      if (a === "problem" || a === "help" || a === "notdone") {
        return openSheet(`<form><h2 id="sheetT">${L("What is wrong?")}</h2>${chips("what", { help: "Ask the family", notdone: "I could not do it" }, a === "notdone" ? "notdone" : "help", true)}
          <label class="f">${L("Why?")}</label>${chips("reason", REASONS_HELP, "", true)}
          <label class="f">${L("Say more (you can skip)")}<input class="i noauto" name="note" maxlength="300"></label>
          <button class="btn help full" type="submit" style="margin-top:12px">${L("Send to the family")}</button></form>`, async (f) => {
          const what = f.elements.what.value || "help", reason = f.elements.reason.value, label = REASONS_HELP[reason] || "";
          const note = [label, f.elements.note.value.trim()].filter(Boolean).join(": ");
          sheet.close(); await doTask(id, what, note, reason, null);
        });
      }
      if (a === "back") { history.length > 1 ? history.back() : (location.hash = ""); return; }
      if (a === "reload") { me = null; if (auth) await refreshAuth(); return render(); }
      if (a === "verify") { await api("POST", "/api/collections/users/request-verification", { email: me.user.email }); return toast("Sent. Look in your email."); }
      if (a === "joinadmin") { await api("POST", "/api/hh/joinadmin", {}); me = null; location.hash = "#dash"; return render(); }
      if (a === "flush") return flush();
      if (a === "tadd") return openSheet(`<form><h2 id="sheetT">Add a job</h2>${jobForm()}<button class="btn go full" type="submit" style="margin-top:12px">Add</button></form>`, async (f) => { const m = await saveJob(f); sheet.close(); toast(m); softRefresh(); });
      if (a === "tedit") { const t = (await get("/api/hh/templates")).items.find((x) => x.id === id);
        return openSheet(`<form><h2 id="sheetT">Change this job</h2>${jobForm(t)}<p class="small muted">Original V18 words: ${h(t.source_text)}</p><button class="btn go full" type="submit" style="margin-top:12px">Save</button></form>
          <div class="row" style="margin-top:8px"><button class="btn bad" type="button" data-a="tremove" data-id="${t.id}">${t.active ? "Remove from schedule" : "Put back on schedule"}</button><a class="btn line" href="#tpl/${t.id}">More options</a></div>`, async (f) => { const m = await saveJob(f, id); sheet.close(); toast(m); softRefresh(); }); }
      if (a === "ttoggle" || a === "tremove") {
        const on = a === "ttoggle" ? b.checked : !(await get("/api/hh/templates")).items.find((x) => x.id === id).active;
        await api("POST", "/api/hh/templates/" + id, { active: on, reason: on ? "Switched on" : "Switched off" });
        if (sheet.open) sheet.close(); toast(on ? "Back on the schedule from today." : "Removed from the schedule from today."); return softRefresh();
      }
      if (a === "cookadd") return openCookAdd(b.dataset.once ? {} : { weekday: b.dataset.d != null ? +b.dataset.d : null });
      if (a === "pickrecipe") return showPicked(id);
      if (a === "ouradd") { await openCookAdd({}); return showPicked(id); }
      if (a === "ouractive") { await api("POST", "/api/hh/recipes/" + id, { active: b.dataset.v === "1" }); RECIPES = null; return softRefresh(); }
      if (a === "recimport") { const fi = $("#recfile"); if (!fi.files.length) return toast("Choose the file first."); b.disabled = true;
        try { let n = 0; for (const file of fi.files) { const d = JSON.parse(await file.text()); if (d.format !== "home-tasks-recipes-v1") throw new Error("This is not a recipes file.");
            for (const r of d.recipes) { const fd = new FormData(); const { photo_files, photos, ...data } = r; data.source = d.source || "";
              fd.append("@jsonPayload", JSON.stringify(data));
              for (const p of photo_files || []) fd.append("photos", await (await fetch(p.data)).blob(), p.name);
              await api("POST", "/api/hh/recipes", fd); n++; toast(`Imported ${n}…`); } }
          toast(`Imported ${n} recipes.`); RECIPES = null; softRefresh(); } catch (err) { showErr(err); } finally { b.disabled = false; } return; }
      if (a === "cookback") { const pre = JSON.parse(sheet.dataset.cook || "{}"); delete pre.recipe; return openCookAdd(pre); }
      if (a === "mealedit") { const x = (await get("/api/hh/meals")).items.find((y) => y.id === id);
        return openSheet(`<form><h2 id="sheetT">${h(x.meal)}: ${h(x.recipe_name)}</h2><p class="small muted">${x.date ? fmtDay(x.date, true) : "Every " + DAYS[x.weekday]}</p>
          <label class="f">For how many people?<input class="i noauto" type="number" name="servings" min="1" max="30" value="${x.servings}"></label><label class="f">Note for her<input class="i noauto" name="note" maxlength="300" value="${h(x.note)}"></label>
          <button class="btn go full" type="submit" style="margin-top:12px">Save</button></form><button class="btn bad" style="margin-top:8px" data-a="mealremove" data-id="${x.id}">Remove from the menu</button>`,
          async (f) => { await api("POST", "/api/hh/meals/" + id, { servings: f.elements.servings.value, note: f.elements.note.value }); sheet.close(); toast("Saved. It applies from today."); softRefresh(); }); }
      if (a === "mealremove") { await api("POST", "/api/hh/meals/" + id, { active: false }); sheet.close(); toast("Removed from the menu from today."); return softRefresh(); }
      if (a === "alerton") { await api("POST", "/api/hh/alerts", { on: b.dataset.v === "1" }); return softRefresh(); }
      if (a === "alertemail") { await api("POST", "/api/hh/alerts", { email: b.checked }); return toast(b.checked ? "Email alerts on." : "Email alerts off."); }
      if (a === "alerttest") { const r = await api("POST", "/api/hh/alerts/test", {}); return toast(r.sent ? "Test sent. Look at the phone." : "Not sent. Is the ntfy app connected?"); }
      if (a === "practiceon") { practice = true; ss.set("hh-practice", "1"); ss.set("hh-pstate", "{}"); location.hash = "#today"; return render(); }
      if (a === "practicereset") { ss.set("hh-pstate", "{}"); toast("Practice cleared."); return render(); }
      if (a === "practiceoff") { practice = false; ss.set("hh-practice", "0"); ss.set("hh-pstate", "{}"); location.hash = "#dash"; return render(); }
      if (a === "signout") { signOut(); return render(); }
      if (a === "lang") { ls.set("hh-lang", b.dataset.v); return render(); }
      if (a === "text") { document.documentElement.classList.remove("t1", "t2"); if (b.dataset.v) document.documentElement.classList.add(b.dataset.v); ls.set("hh-text", b.dataset.v); return render(); }
      if (a === "print") return window.print();
      if (a === "newshop") return openSheet(`<form><h2 id="sheetT">${L("What to buy?")}</h2><label class="f">${L("What?")}<input class="i" name="thing" maxlength="120" required placeholder="2 dish soap"></label><label class="f">${L("When?")}</label>${chips("urgency", URG, "normal", true)}
        <button class="btn go full" type="submit" style="margin-top:12px">${L("Send")}</button></form>`, async (f) => {
        if (!f.elements.thing.value.trim()) throw new Error("Please write what to buy.");
        const r = await act("/api/hh/shopping", { item: f.elements.thing.value, urgency: f.elements.urgency.value }, "", null);
        sheet.close(); toast(r.ok ? Lp(r.data.duplicate ? "Already on the list. We told the family again." : "Sent to the family.") : r.queued ? Lp("Not sent yet. It will send later.") : r.error.message); softRefresh();
      });
      if (a === "newfood") return openSheet(`<form><h2 id="sheetT">${L("Food problem")}</h2><label class="f">${L("Which food?")}<input class="i" name="thing" maxlength="120" required placeholder="Bananas"></label>
        <label class="f">${L("What is the problem?")}</label>${chips("issue", FOOD, "use_soon", true)}<label class="f">${L("Say more (you can skip)")}<input class="i noauto" name="note" maxlength="300"></label>
        <div class="safety"><b>⚠️</b> ${L("If you are not sure food is safe, do NOT serve it. Ask the family.")}</div>
        <button class="btn help full" type="submit">${L("Send")}</button></form>`, async (f) => {
        if (!f.elements.thing.value.trim()) throw new Error("Please write the food.");
        const r = await act("/api/hh/food", { item: f.elements.thing.value, issue: f.elements.issue.value, note: f.elements.note.value }, "", null);
        sheet.close(); toast(r.ok ? Lp("Sent to the family.") : r.queued ? Lp("Not sent yet. It will send later.") : r.error.message); softRefresh();
      });
      if (a === "newrepair") return openSheet(`<form><h2 id="sheetT">${L("Report a problem")}</h2><label class="f">${L("Where?")}</label>${chips("room", { Kitchen: "Kitchen", Bathroom: "Bathroom", Bedroom: "Bedroom", "Living room": "Living room", Outside: "Outside", Other: "Other" }, "", true)}
        <label class="f">${L("What is wrong?")}<input class="i" name="description" maxlength="300" required placeholder="Water under the sink"></label>
        <label class="f">${L("How bad?")}</label>${chips("urgency", { normal: "Normal", urgent: "Urgent", safety: "Danger" }, "normal", true)}${photoInput()}
        <div class="safety"><b>⚠️</b> ${L("Danger (fire, gas, electric, big leak)? Tell the family NOW too. Do not fix it yourself.")}</div>
        <button class="btn bad full" type="submit">${L("Send")}</button></form>`, async (f) => {
        if (!f.elements.description.value.trim()) throw new Error("Please say what is wrong.");
        const photo = await photoOf(f);
        const r = await act("/api/hh/repairs", { room: f.elements.room.value, description: f.elements.description.value, urgency: f.elements.urgency.value }, "", photo);
        sheet.close(); toast(r.ok ? Lp("Sent to the family.") : r.queued ? Lp("Not sent yet. It will send later.") : r.error.message); softRefresh();
      });
      if (a === "aftercall") return openSheet(`<form><h2 id="sheetT">${L("What happened?")}</h2>${chips("step", { visit: "They will come", called: "Called, no answer / call again", work_done: "Work is done", not_fixed: "Still broken" }, "visit", asHK())}
        <label class="f">${L("Visit day and time (if they will come)")}<input class="i noauto" type="datetime-local" name="visit_at"></label><label class="f">${L("Next check day")}<input class="i noauto" type="date" name="next" min="${me.today}"></label>
        <label class="f">${L("What did they say?")}<input class="i noauto" name="note" maxlength="300"></label>${photoInput()}<button class="btn go full" type="submit">${L("Save")}</button></form>`, async (f) => {
        const step = f.elements.step.value, body = { step, note: f.elements.note.value };
        if (step === "visit") { if (!f.elements.visit_at.value) throw new Error("Choose the visit day."); body.visit_at = f.elements.visit_at.value.replace("T", " "); }
        if (f.elements.next.value) body.next_followup_at = f.elements.next.value;
        const photo = await photoOf(f);
        const r = await act("/api/hh/repairs/" + id, body, id, photo);
        if (r.error) throw r.error; sheet.close(); toast(r.ok ? Lp("Saved.") : Lp("Not sent yet. It will send later.")); softRefresh();
      });
      if (a === "shopcancel") { const r = await act("/api/hh/shopping/" + id, { status: "cancelled" }, id); if (r.error) toast(r.error.message); return softRefresh(); }
      // family
      if (a === "vok") { await api("POST", `/api/hh/occ/${id}/verify`, { result: "ok" }); toast("Checked: OK"); return softRefresh(); }
      if (a === "vredo") return openSheet(`<form><h2 id="sheetT">Clean again</h2><p class="small muted">The Done record stays. A new correction job goes to the housekeeper in working hours.</p><label class="f">What is wrong? (she will see this)<input class="i" name="note" maxlength="300" placeholder="Example: Dust under the sofa"></label><button class="btn bad full" type="submit" style="margin-top:12px">Ask to clean again</button></form>`, async (f) => {
        const r = await api("POST", `/api/hh/occ/${id}/verify`, { result: "redo", note: f.elements.note.value }); sheet.close(); toast("Correction job made for " + fmtDay(r.followup.due_date)); softRefresh(); });
      if (a === "reply") return openSheet(`<form><h2 id="sheetT">Answer</h2><label class="f">Your answer (simple English)<input class="i" name="note" maxlength="300" required></label><button class="btn info full" type="submit" style="margin-top:12px">Send</button></form>`, async (f) => {
        await api("POST", `/api/hh/occ/${id}/reply`, { note: f.elements.note.value }); sheet.close(); toast("Answer sent. The job is back on her list."); softRefresh(); });
      if (a === "move") return openSheet(`<form><h2 id="sheetT">Move to another day</h2><p class="small muted">The original stays in history as missed. Friday is not allowed.</p><label class="f">Day<input class="i" type="date" name="date" value="${h(b.dataset.d || "")}" min="${me.today}" required></label><button class="btn go full" type="submit" style="margin-top:12px">Move</button></form>`, async (f) => {
        if (dow(f.elements.date.value) === 5) throw new Error("Friday is a rest day. Choose another day.");
        await api("POST", `/api/hh/occ/${id}/move`, { date: f.elements.date.value }); sheet.close(); toast("Moved."); softRefresh(); });
      if (a === "skip") return openSheet(`<form><h2 id="sheetT">Skip this task</h2><label class="f">Reason (required)<input class="i" name="reason" maxlength="300" required></label><button class="btn line full" type="submit" style="margin-top:12px">Skip</button></form>`, async (f) => {
        await api("POST", `/api/hh/occ/${id}/skip`, { reason: f.elements.reason.value }); sheet.close(); toast("Skipped."); softRefresh(); });
      if (a === "assign") return openSheet(`<form><h2 id="sheetT">Give this task to</h2><select class="i" name="user"><option value="">Anyone</option>${me.people.map((p) => `<option value="${p.id}">${h(p.name)}</option>`).join("")}</select><button class="btn go full" type="submit" style="margin-top:12px">Save</button></form>`, async (f) => {
        await api("POST", `/api/hh/occ/${id}/assign`, { user: f.elements.user.value }); sheet.close(); toast("Saved."); softRefresh(); });
      if (a === "moveall") { await api("POST", "/api/hh/missed", { action: "move" }).then((r) => toast(r.count + " jobs moved to " + fmtDay(r.date))); return softRefresh(); }
      if (a === "skipall") return openSheet(`<form><h2 id="sheetT">Skip all missed jobs</h2><label class="f">Reason (kept in history)<input class="i" name="reason" maxlength="300" required></label><button class="btn line full" type="submit" style="margin-top:12px">Skip all</button></form>`, async (f) => {
        const r = await api("POST", "/api/hh/missed", { action: "skip", reason: f.elements.reason.value }); sheet.close(); toast(r.count + " jobs skipped."); softRefresh(); });
      if (a === "pick") { const r = await api("GET", "/api/hh/spotcheck"); $("#picked").innerHTML = r.items.length ? `<ul class="list">${r.items.map((x) => famTask(x, verifyBtns(x))).join("")}</ul>` : '<p class="muted">No finished jobs to check yet this week.</p>'; return; }
      if (a === "newjob") return openSheet(`<form><h2 id="sheetT">Extra job</h2><label class="f">Job (simple English)<input class="i" name="title" maxlength="300" required></label><label class="f">Steps (one per line, you can skip)<textarea class="i" name="steps"></textarea></label>
        <div class="row"><label class="f">Day<input class="i" type="date" name="date" min="${me.today}" required value="${me.working_today ? me.today : ""}"></label><label class="f">Priority<select class="i" name="priority"><option>normal</option><option>high</option><option>low</option></select></label></div>
        <input type="hidden" name="force" value=""><button class="btn go full" type="submit" style="margin-top:12px">Add job</button></form>`, async (f) => {
        if (dow(f.elements.date.value) === 5) throw new Error("Friday is a rest day. Choose another day.");
        try {
          await api("POST", "/api/hh/jobs", { title: f.elements.title.value, steps: f.elements.steps.value, date: f.elements.date.value, priority: f.elements.priority.value, force: !!f.elements.force.value });
        } catch (err) {
          if (err.status === 409 && err.data && err.data.warning === "workload") { f.elements.force.value = "1"; $("button[type=submit]", f).textContent = "Add anyway"; throw err; }
          throw err;
        }
        sheet.close(); toast("Job added."); softRefresh();
      });
      if (a === "newtpl") return openSheet(`<form><h2 id="sheetT">New task</h2>${tplFields()}<button class="btn go full" type="submit" style="margin-top:12px">Add task</button></form>`, async (f) => {
        const r = await api("POST", "/api/hh/templates", tplBody(f)); sheet.close(); toast("Task added. It starts today."); location.hash = "#tpl/" + r.template.id; });
      if (a === "shopst") { await api("POST", "/api/hh/shopping/" + id, { status: b.dataset.v }); toast("Saved."); return softRefresh(); }
      if (a === "foodst") { await api("POST", "/api/hh/food/" + id, { status: b.dataset.v }); return softRefresh(); }
      if (a === "foodreply") return openSheet(`<form><h2 id="sheetT">Answer about this food</h2>${chips("q", { "Use it today": "Use it today", "Throw it away": "Throw it away", "Keep it": "Keep it", "I will check": "I will check" }, "")}
        <label class="f">Or write (simple English)<input class="i noauto" name="reply" maxlength="300"></label><button class="btn go full" type="submit" style="margin-top:12px">Send and close</button></form>`, async (f) => {
        await api("POST", "/api/hh/food/" + id, { status: "done", reply: f.elements.reply.value || f.elements.q.value }); sheet.close(); softRefresh(); });
      if (a === "rapprove") { const v = await api("GET", "/api/hh/vendors"); return openSheet(`<form><h2 id="sheetT">Approve contact</h2><p class="small muted">The housekeeper may then call this vendor. She cannot agree prices or pay.</p>
        <label class="f">Vendor<select class="i" name="vendor"><option value="">(none: family will call)</option>${v.items.filter((x) => x.active).map((x) => `<option value="${x.id}">${h(x.name)} · ${h(x.trade)}</option>`).join("")}</select></label><label class="f">Note to her<input class="i noauto" name="note" maxlength="300"></label>
        <button class="btn go full" type="submit" style="margin-top:12px">Approve</button></form>`, async (f) => { await api("POST", "/api/hh/repairs/" + id, { step: "approve", vendor: f.elements.vendor.value, note: f.elements.note.value }); sheet.close(); softRefresh(); }); }
      if (a === "rfollow") return openSheet(`<form><h2 id="sheetT">Follow-up date</h2><input class="i" type="date" name="d" min="${me.today}" required><button class="btn go full" type="submit" style="margin-top:12px">Save</button></form>`, async (f) => { await api("POST", "/api/hh/repairs/" + id, { step: "followup", next_followup_at: f.elements.d.value }); sheet.close(); softRefresh(); });
      if (a === "rclose") return openSheet(`<form><h2 id="sheetT">Confirm fixed and close</h2><label class="f">Note<input class="i noauto" name="note" maxlength="300"></label><button class="btn go full" type="submit" style="margin-top:12px">Close repair</button></form>`, async (f) => { await api("POST", "/api/hh/repairs/" + id, { step: "close", note: f.elements.note.value }); sheet.close(); softRefresh(); });
      if (a === "rcancel") return openSheet(`<form><h2 id="sheetT">Cancel repair</h2><label class="f">Reason<input class="i" name="note" maxlength="300" required></label><button class="btn bad full" type="submit" style="margin-top:12px">Cancel repair</button></form>`, async (f) => { await api("POST", "/api/hh/repairs/" + id, { step: "cancel", note: f.elements.note.value }); sheet.close(); softRefresh(); });
      if (a === "rnote") return openSheet(`<form><h2 id="sheetT">Note or cost</h2><label class="f">Note<input class="i" name="note" maxlength="300" required></label><label class="f">Agreed cost (family only)<input class="i noauto" name="cost" maxlength="60"></label><button class="btn go full" type="submit" style="margin-top:12px">Save</button></form>`, async (f) => { const body = { step: "note", note: f.elements.note.value }; if (f.elements.cost.value) body.cost = f.elements.cost.value; await api("POST", "/api/hh/repairs/" + id, body); sheet.close(); softRefresh(); });
      if (a === "repphoto" || a === "shopphoto") { location.hash = a === "repphoto" ? "#repair/" + id : "#audit?type=shopping"; return; }
      if (a === "vendor") { const v = id ? (await api("GET", "/api/hh/vendors")).items.find((x) => x.id === id) : { active: true };
        return openSheet(`<form><h2 id="sheetT">${id ? "Edit" : "Add"} vendor</h2><label class="f">Name<input class="i" name="name" value="${h(v.name || "")}" required></label><label class="f">Phone<input class="i" name="phone" type="tel" value="${h(v.phone || "")}"></label>
          <label class="f">Trade<input class="i" name="trade" value="${h(v.trade || "")}" placeholder="Plumber, AC, Electrician"></label><label class="f">Notes<input class="i" name="notes" value="${h(v.notes || "")}"></label><label class="f"><input type="checkbox" name="active" ${v.active ? "checked" : ""}> Active</label>
          <button class="btn go full" type="submit" style="margin-top:12px">Save</button></form>`, async (f) => { await api("POST", "/api/hh/vendors" + (id ? "/" + id : ""), { name: f.elements.name.value, phone: f.elements.phone.value, trade: f.elements.trade.value, notes: f.elements.notes.value, active: f.elements.active.checked }); sheet.close(); softRefresh(); }); }
      if (a === "invite") { const r = await api("POST", "/api/hh/invites", { role: b.dataset.v }); const link = location.origin + location.pathname + "#join=" + r.code;
        $("#invout").innerHTML = `<div class="banner ok">Code: <b style="font-size:1.3em;letter-spacing:.08em">${h(r.code)}</b><br>Link: <a href="${h(link)}">${h(link)}</a><br><span class="small">Works once, for 7 days. Send it only to this person.</span></div>`; return; }
      if (a === "mrename") return openSheet(`<form><h2 id="sheetT">Rename</h2><input class="i" name="n" value="${h(b.dataset.v)}" maxlength="80"><button class="btn go full" type="submit" style="margin-top:12px">Save</button></form>`, async (f) => { await api("POST", `/api/hh/members/${id}/rename`, { display_name: f.elements.n.value }); sheet.close(); me = null; render(); });
      if (a === "mrole") { await api("POST", `/api/hh/members/${id}/role`, { role: b.dataset.v }); return softRefresh(); }
      if (a === "mactive") { await api("POST", `/api/hh/members/${id}/active`, { active: b.dataset.v === "1" }); return softRefresh(); }
      if (a === "mpin") { if (b.textContent === "New PIN" && !confirm("Make a new PIN for her? The old PIN stops working. Her phone stays signed in.")) return; const r = await api("POST", `/api/hh/members/${id}/pin`, {});
        openSheet(pinSheet(r.pin)); sheet.addEventListener("close", () => softRefresh(), { once: true }); return; }
      if (a === "mnopin") { if (!confirm("Remove her PIN? She then signs in with email only.")) return; await api("POST", `/api/hh/members/${id}/nopin`, {}); return softRefresh(); }
      if (a === "mpw") { if (!confirm("Make a new password for her? The old one stops working.")) return; const r = await api("POST", `/api/hh/members/${id}/password`, {});
        return openSheet(`<h2 id="sheetT">New password</h2><p>Write it on paper for her:</p><p style="font-size:1.6em;font-weight:800;letter-spacing:.05em">${h(r.password)}</p><p class="small muted">Shown once. It is not saved anywhere you can see again.</p>`); }
      if (a === "import") { const fi = $("#seedfile"); if (!fi.files[0]) return toast("Choose the seed file first."); const seed = JSON.parse(await fi.files[0].text()); const r = await api("POST", "/api/hh/import", { seed }); toast(`Imported: ${r.added} new, ${r.kept} kept.`); me = null; return render(); }
      if (a === "csv") { const d = await api("GET", `/api/hh/range?from=${b.dataset.from}&to=${b.dataset.to}`);
        download(`household_tasks_${b.dataset.from}_${b.dataset.to}.csv`, csv([["date", "window_start", "cycle_week", "category", "task", "kind", "status", "missed", "assigned", "done_by", "done_at_qatar", "done_note", "verify_result", "verified_by", "verified_at_qatar", "verify_note", "skip_reason"]]
          .concat(d.items.map((x) => [x.due_date, x.window_start, x.cycle_week, x.category, x.title, x.kind, x.status, x.missed ? "yes" : "", x.assigned_name, x.done_name, fmtWhen(x.done_at), x.done_note, x.verify_result, x.verifier_name, fmtWhen(x.verified_at), x.verify_note, x.skip_reason])))); return; }
      if (a === "csvaudit") { download("household_history.csv", csv([["time_qatar", "who", "type", "item", "action", "from", "to", "note"]].concat((window.__audit || []).map((e) => [fmtWhen(e.created), e.actor_name, e.subject_type, e.subject_id, e.action, e.from, e.to, e.note])))); return; }
    } catch (err) { showErr(err); }
  });
  document.addEventListener("submit", async (e) => {
    const f = e.target;
    if (f.closest("dialog")) return;
    if (f.id === "df") { e.preventDefault(); const id = parseRoute().id; const photo = await photoOf(f); await doTask(id, "done", f.elements.note.value, "", photo); history.back(); return; }
    if (f.id === "ef") { e.preventDefault(); const r = await act("/api/hh/shift", { note: f.elements.note.value }, "shift"); toast(r.ok ? Lp("Sent. Thank you! Rest well.") : r.queued ? Lp("Not sent yet. It will send when the internet is back.") : r.error.message); return softRefresh(); }
    if (f.id === "tf") { e.preventDefault(); try { await api("POST", "/api/hh/templates/" + parseRoute().id, tplBody(f)); toast("Saved. Future days use the new version."); softRefresh(); } catch (err) { showErr(err, f); } return; }
    if (f.id === "caf") { e.preventDefault(); try { const r = await api("POST", "/api/hh/members", { display_name: f.elements.display_name.value, email: f.elements.email.value.trim(), password: f.elements.password.value }); me = null; await render(); openSheet(pinSheet(r.pin)); } catch (err) { showErr(err, f); } return; }
    if (f.id === "af") { e.preventDefault(); location.hash = `#audit?from=${f.elements.from.value}&to=${f.elements.to.value}&type=${f.elements.type.value}`; return; }
    if (f.id === "stf") { e.preventDefault();
      try {
        const breaks = f.elements.breaks.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const m = l.match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/); if (!m) throw new Error("Breaks look like 13:00-14:00"); const p = (s) => s.padStart(5, "0"); return { start: p(m[1]), end: p(m[2]) }; });
        const rest = $$("input[name=rest]:checked", f).map((x) => +x.value).concat([5]);
        await api("POST", "/api/hh/settings", { name: f.elements.name.value, work_start: f.elements.work_start.value, work_end: f.elements.work_end.value, breaks, rest_days: rest,
          off_dates: f.elements.off_dates.value.split("\n").map((s) => s.trim()).filter(Boolean), week_starts: f.elements.week_starts.value, cycle_start: f.elements.cycle_start.value,
          spot_checks_per_week: f.elements.spot_checks_per_week.value, max_tasks_per_day: f.elements.max_tasks_per_day.value, photo_retention_days: f.elements.photo_retention_days.value, default_assignee: f.elements.default_assignee.value,
          reminders: { times: f.elements.rem_times.value.split(/[\s,]+/).filter(Boolean).map((x) => x.padStart(5, "0")), end: f.elements.rem_end.value }, meal_servings: f.elements.meal_servings.value, admin_emails: f.elements.admin_emails.value, hk_lang: f.elements.hk_lang.value });
        toast("Settings saved."); me = null; render();
      } catch (err) { showErr(err, f); }
    }
  });

  // ------------------------------------------------------------ start
  async function start() {
    me = null;
    if (auth) { await refreshAuth(); }
    await render();
    flush();
  }
  if ("serviceWorker" in navigator && !LOCAL) navigator.serviceWorker.register("sw.js").catch(() => {});
  window.HH = { flush, queue: loadQ };
  start();
})();
