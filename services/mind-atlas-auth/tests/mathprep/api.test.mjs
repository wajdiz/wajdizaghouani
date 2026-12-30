// Math Prep API tests: PIN sign-in, saving answers, what a parent sees, and privacy between families.
// Run through run.sh (starts a throwaway PocketBase with the real migrations and hooks).
import test from 'node:test';
import assert from 'node:assert/strict';
const A = process.env.MP_API || 'http://127.0.0.1:8095';
const call = async (path, { token, json, method } = {}) => {
  const h = {}; if (token) h.Authorization = token; if (json) h['Content-Type'] = 'application/json';
  let r;
  for (let n = 0; ; n++) {
    r = await fetch(A + path, { method: method || (json ? 'POST' : 'GET'), headers: h, body: json ? JSON.stringify(json) : undefined });
    if (r.status !== 429 || n > 60 || path === '/api/mp/pin') break;
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j };
};
let admin = null;
const account = async (name, verified = true) => {
  const email = name.toLowerCase() + Date.now() + Math.floor(Math.random() * 1e6) + '@test.local', password = 'Passw0rd!x';
  const c = await call('/api/collections/users/records', { json: { name, email, password, passwordConfirm: password } });
  if (verified) {
    if (!admin) admin = (await call('/api/collections/_superusers/auth-with-password', { json: { identity: 'admin@test.local', password: 'AdminPass123' } })).j.token;
    const p = await call('/api/collections/users/records/' + c.j.id, { token: admin, method: 'PATCH', json: { verified: true } });
    assert.equal(p.status, 200);
  }
  const r = await call('/api/collections/users/auth-with-password', { json: { identity: email, password } });
  return { token: r.j.token, id: r.j.record.id, name, email };
};

test('parent adds a student, student signs in with the PIN and saves answers, parent sees them', async () => {
  const dad = await account('Dad');
  const empty = await call('/api/mp/me', { token: dad.token });
  assert.equal(empty.status, 200); assert.equal(empty.j.role, 'parent'); assert.deepEqual(empty.j.students, []);
  const add = await call('/api/mp/students', { token: dad.token, json: { name: 'Sami', grade: 'Grade 10' } });
  assert.equal(add.status, 200); assert.match(add.j.pin, /^\d{6}$/); assert.equal(add.j.student.name, 'Sami');
  assert.equal(JSON.stringify(add.j).includes('pin_hash'), false);
  const sid = add.j.student.id;

  const bad = await call('/api/mp/pin', { json: { pin: add.j.pin === '111112' ? '111113' : '111112' } });
  assert.equal(bad.status, 400);
  const inn = await call('/api/mp/pin', { json: { pin: add.j.pin } });
  assert.equal(inn.status, 200); assert.ok(inn.j.token); assert.equal(inn.j.record.name, 'Sami'); assert.equal(inn.j.record.email, '');
  const kid = inn.j.token;

  const me = await call('/api/mp/me', { token: kid });
  assert.equal(me.j.role, 'student'); assert.deepEqual(me.j.progress, []);

  const q = 'g10-quadratics';
  const a1 = await call('/api/mp/act', { token: kid, json: { quiz: q, acts: [
    { cid: 'a1', type: 'open', view: 'warm' },
    { cid: 'a2', type: 'pick', sec: 'w', item: 0, choice: 1, ok: false },
    { cid: 'a3', type: 'pick', sec: 'w', item: 0, choice: 0, ok: true, secs: 40 },
    { cid: 'a4', type: 'pick', sec: 'p', item: 0, choice: 0, ok: true },
    { cid: 'a5', type: 'hint', sec: 'p', item: 1, n: 2 },
    { cid: 'a6', type: 'reveal', sec: 'p', item: 1 },
    { cid: 'a7', type: 'pick', sec: 'p', item: 1, choice: 0, ok: true },
    { cid: 'a8', type: 'reveal', sec: 'p', item: 2 },
    { cid: 'a9', type: 'mark', sec: 'p', item: 2 },
  ] } });
  assert.equal(a1.status, 200);
  const it = a1.j.data.items;
  assert.equal(it.w0.picks.length, 2); assert.equal(it.w0.first, false); assert.ok(it.w0.ok);
  assert.equal(it.p0.first, true); assert.equal(it.p0.peek, false);
  assert.equal(it.p1.hints, 2); assert.equal(it.p1.peek, true); assert.equal(it.p1.first, true);
  assert.ok(it.p2.marked); assert.ok(it.p2.done); assert.equal(it.p2.ok, undefined);
  assert.equal(a1.j.secs, 40); assert.ok(a1.j.data.seen.warm);

  // the same actions sent again (lost reply) change nothing; a pick after a correct answer is ignored
  const a2 = await call('/api/mp/act', { token: kid, json: { quiz: q, acts: [
    { cid: 'a3', type: 'pick', sec: 'w', item: 0, choice: 0, ok: true, secs: 40 },
    { cid: 'b1', type: 'pick', sec: 'p', item: 0, choice: 2, ok: false },
    { cid: 'b2', type: 'time', secs: 100000 },
  ] } });
  assert.equal(a2.j.data.items.w0.picks.length, 2); assert.equal(a2.j.data.items.p0.picks.length, 1);
  assert.equal(a2.j.secs, 940);

  const seen = await call('/api/mp/me', { token: dad.token });
  const st = seen.j.students[0];
  assert.equal(st.id, sid); assert.equal(st.progress.length, 1); assert.equal(st.progress[0].quiz, q);
  assert.equal(st.progress[0].data.items.p1.peek, true); assert.equal(st.parents[0].email, dad.email);

  // a parent cannot save answers; a student cannot add students or act as a parent
  assert.equal((await call('/api/mp/act', { token: dad.token, json: { quiz: q, acts: [] } })).status, 403);
  assert.equal((await call('/api/mp/students', { token: kid, json: { name: 'X' } })).status, 403);
  assert.equal((await call(`/api/mp/students/${sid}/pin`, { token: kid, json: {} })).status, 403);
  assert.equal((await call('/api/mp/act', { token: kid, json: { quiz: '../x', acts: [] } })).status, 400);
  assert.equal((await call('/api/mp/me')).status, 401);

  // the collections are closed to direct reads, for everyone but the admin
  for (const c of ['mp_students', 'mp_progress']) {
    for (const t of [dad.token, kid, undefined]) {
      const r = await call(`/api/collections/${c}/records`, { token: t });
      assert.ok(r.status === 403 || (r.j.items || []).length === 0, c + ' is closed');
    }
  }

  // new PIN: the old one stops working
  const np = await call(`/api/mp/students/${sid}/pin`, { token: dad.token, json: {} });
  assert.match(np.j.pin, /^\d{6}$/); assert.notEqual(np.j.pin, add.j.pin);
  assert.equal((await call('/api/mp/pin', { json: { pin: add.j.pin } })).status, 400);
  assert.equal((await call('/api/mp/pin', { json: { pin: np.j.pin } })).status, 200);

  // rename, reset one prep
  const rn = await call(`/api/mp/students/${sid}/rename`, { token: dad.token, json: { name: 'Sami Z', grade: 'G10' } });
  assert.equal(rn.j.student.name, 'Sami Z');
  const rs = await call(`/api/mp/students/${sid}/reset`, { token: dad.token, json: { quiz: q } });
  assert.deepEqual(rs.j.student.progress, []);
});

test('families are private; sharing with a second parent; removing a student', async () => {
  const dad = await account('Dad'), mum = await account('Mum'), other = await account('Other'), fresh = await account('Fresh', false);
  assert.equal((await call('/api/mp/students', { token: fresh.token, json: { name: 'Kid' } })).status, 403); // email not confirmed
  const add = await call('/api/mp/students', { token: dad.token, json: { name: 'Sami' } });
  const sid = add.j.student.id;
  const kid = (await call('/api/mp/pin', { json: { pin: add.j.pin } })).j.token;
  await call('/api/mp/act', { token: kid, json: { quiz: 'g10-quadratics', acts: [{ type: 'pick', sec: 'p', item: 3, choice: 0, ok: true }] } });

  assert.deepEqual((await call('/api/mp/me', { token: other.token })).j.students, []);
  for (const w of ['pin', 'rename', 'reset', 'share', 'remove']) assert.equal((await call(`/api/mp/students/${sid}/${w}`, { token: other.token, json: { name: 'x', email: other.email } })).status, 404);
  assert.deepEqual((await call('/api/mp/me', { token: mum.token })).j.students, []);

  assert.equal((await call(`/api/mp/students/${sid}/share`, { token: dad.token, json: { email: 'nobody@test.local' } })).status, 404);
  const sh = await call(`/api/mp/students/${sid}/share`, { token: dad.token, json: { email: mum.email.toUpperCase() } });
  assert.equal(sh.status, 200); assert.equal(sh.j.student.parents.length, 2);
  const m = await call('/api/mp/me', { token: mum.token });
  assert.equal(m.j.students.length, 1); assert.ok(m.j.students[0].progress[0].data.items.p3.ok);
  const un = await call(`/api/mp/students/${sid}/unshare`, { token: dad.token, json: { user: mum.id } });
  assert.equal(un.j.student.parents.length, 1);
  assert.deepEqual((await call('/api/mp/me', { token: mum.token })).j.students, []);

  assert.equal((await call(`/api/mp/students/${sid}/remove`, { token: dad.token, json: {} })).status, 200);
  assert.deepEqual((await call('/api/mp/me', { token: dad.token })).j.students, []);
  assert.equal((await call('/api/mp/me', { token: kid })).status, 401);
  assert.equal((await call('/api/mp/pin', { json: { pin: add.j.pin } })).status, 400);
});

test('wrong PINs are limited', async () => {
  let last = 0;
  for (let i = 0; i < 8; i++) last = (await call('/api/mp/pin', { json: { pin: '00000' + (i % 2) } })).status;
  assert.equal(last, 429);
});
