// Shared helpers for the household tests. The server is started by run.sh.
import fs from "node:fs";
export const API = process.env.HH_API || "http://127.0.0.1:8097";
export const SEED = JSON.parse(fs.readFileSync(process.env.HH_SEED, "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Qatar time -> header value. "2026-12-13 10:00" is a Sunday morning in Doha.
export const at = (local) => new Date(Date.parse(local.replace(" ", "T") + ":00+03:00")).toISOString();

export async function call(token, method, path, body, opt = {}) {
  for (let tries = 0; ; tries++) {
    const headers = {};
    if (token) headers.Authorization = token;
    if (opt.now) headers["X-HH-Now"] = opt.now;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
    const r = await fetch(API + path, { method, headers, body: payload });
    if (r.status === 429 && tries < 20) { await sleep(1500); continue; }
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch (e) { j = text; }
    if (opt.raw) return { status: r.status, body: j, headers: r.headers, ok: r.ok };
    if (!r.ok) { const err = new Error(`${method} ${path} -> ${r.status}: ${j && j.message}`); err.status = r.status; err.body = j; throw err; }
    return j;
  }
}
export async function status(token, method, path, body, opt = {}) {
  return (await call(token, method, path, body, Object.assign({}, opt, { raw: true }))).status;
}

let superTok = null;
export async function superToken() {
  if (superTok) return superTok;
  const r = await call(null, "POST", "/api/collections/_superusers/auth-with-password", { identity: "admin@test.local", password: "AdminPass123" });
  return (superTok = r.token);
}
export async function makeUser(email, name, verified = true) {
  const pw = "Passw0rd-" + name.replace(/\W/g, "");
  await call(null, "POST", "/api/collections/users/records", { email, name, password: pw, passwordConfirm: pw });
  if (verified) {
    const st = await superToken();
    const list = await call(st, "GET", "/api/collections/users/records?filter=" + encodeURIComponent(`email='${email}'`));
    await call(st, "PATCH", "/api/collections/users/records/" + list.items[0].id, { verified: true });
  }
  return login(email, pw);
}
export async function login(email, pw) {
  const r = await call(null, "POST", "/api/collections/users/auth-with-password", { identity: email, password: pw });
  return { token: r.token, id: r.record.id, email, pw };
}
export const DOW = (d) => new Date(d + "T00:00:00Z").getUTCDay();
export function addDays(s, n) { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
