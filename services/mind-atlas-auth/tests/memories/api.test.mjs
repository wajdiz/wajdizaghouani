// Memory Lane API tests: privacy between accounts, friend rooms, file rules and storage limits.
// Run through run.sh (starts a throwaway PocketBase with the real migrations and hooks).
import test from 'node:test';
import assert from 'node:assert/strict';
const A = process.env.MEM_API || 'http://127.0.0.1:8096';
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64');
const call = async (path, { token, json, form, method } = {}) => {
  const h = {}; if (token) h.Authorization = token; if (json) h['Content-Type'] = 'application/json';
  let r;
  for (let tries = 0; ; tries++) { // the server limits bursts per address; wait and go on
    r = await fetch(A + path, { method: method || (json || form ? 'POST' : 'GET'), headers: h, body: json ? JSON.stringify(json) : form });
    if (r.status !== 429 || tries > 60) break;
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j };
};
const user = async (name) => {
  const email = name + Date.now() + Math.floor(Math.random() * 1e6) + '@test.local', password = 'Passw0rd!x';
  await call('/api/collections/users/records', { json: { name, email, password, passwordConfirm: password } });
  const r = await call('/api/collections/users/auth-with-password', { json: { identity: email, password } });
  return { token: r.j.token, id: r.j.record.id, name };
};
const add = (u, fields, file, thumb) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ user: u.id, by: u.id, year: 2014, kind: 'note', ...fields })) fd.append(k, String(v));
  if (file) fd.append('file', new Blob([file.data], { type: file.type }), file.name);
  if (thumb) fd.append('thumb', new Blob([JPEG], { type: 'image/jpeg' }), 't.jpg');
  return call('/api/collections/memories_items/records', { token: fields._as ? fields._as.token : u.token, form: fd });
};
const list = (u, filter) => call('/api/collections/memories_items/records?perPage=200' + (filter ? '&filter=' + encodeURIComponent(filter) : ''), { token: u && u.token });
const fileStatus = async (u, rec, field = 'file') => {
  const t = await call('/api/files/token', { token: u.token, method: 'POST' });
  return (await call(`/api/files/memories_items/${rec.id}/${rec[field]}?token=${t.j.token}`)).status;
};

test('own memories: every kind, validation, privacy', async () => {
  const ann = await user('Ann'), bob = await user('Bob');
  const photo = await add(ann, { kind: 'photo', date: '2014-07-04', title: 'Beach' }, { data: JPEG, type: 'image/jpeg', name: 'p.jpg' }, true);
  assert.equal(photo.status, 200); assert.equal(photo.j.size, JPEG.length * 2); assert.equal(photo.j.by, ann.id);
  assert.equal((await add(ann, { kind: 'note', note: 'hello' })).status, 200);
  assert.equal((await add(ann, { kind: 'link', url: 'https://example.com/x' })).status, 200);
  assert.equal((await add(ann, { kind: 'person', title: 'Grandma' })).status, 200);
  assert.equal((await add(ann, { kind: 'object', title: 'Walkman' }, { data: JPEG, type: 'image/jpeg', name: 'p.jpg' })).status, 200);
  assert.equal((await add(ann, { kind: 'scan' }, { data: JPEG, type: 'image/jpeg', name: 'p.jpg' })).status, 200);
  for (const bad of [{ kind: 'link', url: 'javascript:alert(1)' }, { kind: 'link' }, { kind: 'note' }, { kind: 'person' }, { kind: 'photo' }, { kind: 'scan' },
    { kind: 'zzz', note: 'x' }, { year: 1800, note: 'x' }, { year: 2999, note: 'x' }, { date: '2013-01', note: 'x' }, { date: '2014-13', note: 'x' }, { kind: 'note', note: 'x', by: bob.id }])
    assert.equal((await add(ann, bad)).status, 400, JSON.stringify(bad));
  assert.equal((await add(ann, { kind: 'note', note: 'sneak', user: bob.id })).status, 403, 'cannot write into a stranger year');
  assert.equal((await add(ann, { kind: 'note', note: 'x' }, { data: JPEG, type: 'image/jpeg', name: 'p.jpg' })).status, 400, 'a note has no file');
  assert.equal((await add(ann, { kind: 'photo' }, { data: Buffer.from('<html>'), type: 'text/html', name: 'p.html' })).status, 400, 'html is not a photo');
  const forged = await add(ann, { kind: 'note', note: 'x', size: 999999 }); assert.equal(forged.j.size, 0);
  assert.equal((await list(ann)).j.items.length, 7);
  assert.equal((await list(bob)).j.items.length, 0); assert.equal((await list(null)).j.items.length, 0);
  assert.equal(await fileStatus(ann, photo.j), 200); assert.equal(await fileStatus(bob, photo.j), 404);
  assert.equal((await call(`/api/files/memories_items/${photo.j.id}/${photo.j.file}`)).status, 404, 'no token, no file');
  const rec = '/api/collections/memories_items/records/' + photo.j.id;
  assert.equal((await call(rec, { token: ann.token, method: 'PATCH', json: { title: 'Sea', year: 2015, date: '2015-08' } })).j.year, 2015);
  for (const body of [{ size: 1 }, { kind: 'note' }, { user: bob.id }, { by: bob.id }]) assert.equal((await call(rec, { token: ann.token, method: 'PATCH', json: body })).status, 404, JSON.stringify(body));
  assert.equal((await call(rec, { token: ann.token, method: 'PATCH', json: { file: null } })).status, 400);
  assert.equal((await call(rec, { token: bob.token, method: 'PATCH', json: { title: 'x' } })).status, 404);
  assert.equal((await call(rec, { token: bob.token, method: 'DELETE' })).status, 404);
  assert.equal((await call(rec, { token: ann.token, method: 'DELETE' })).status, 204);
  assert.equal((await call('/api/memories/usage')).status, 401);
  assert.equal((await call('/api/memories/usage', { token: ann.token })).j.used, JPEG.length * 2);
});

test('friend rooms: only the invited year opens, and only to invited friends', async () => {
  const ann = await user('Ann'), fay = await user('Fay'), gus = await user('Gus'), zed = await user('Zed');
  const p10 = (await add(ann, { year: 2010, kind: 'photo' }, { data: JPEG, type: 'image/jpeg', name: 'p.jpg' }, true)).j;
  const p11 = (await add(ann, { year: 2011, kind: 'photo' }, { data: JPEG, type: 'image/jpeg', name: 'p.jpg' })).j;
  await add(ann, { year: 2012, kind: 'note', note: 'private year' });
  const r10 = (await call('/api/memories/rooms/share', { token: ann.token, json: { year: 2010 } })).j;
  const r11 = (await call('/api/memories/rooms/share', { token: ann.token, json: { year: 2011 } })).j;
  assert.match(r10.code, /^[A-Za-z0-9]{24}$/); assert.notEqual(r10.code, r11.code);
  assert.equal((await call('/api/memories/rooms/share', { token: ann.token, json: { year: 2010 } })).j.code, r10.code, 'same link when asked twice');
  assert.equal((await call('/api/memories/rooms/join', { token: fay.token, json: { code: 'nope' } })).status, 400);
  assert.equal((await call('/api/memories/rooms/join', { token: fay.token, json: { code: 'A'.repeat(24) } })).status, 404);
  const j = (await call('/api/memories/rooms/join', { token: fay.token, json: { code: r10.code } })).j;
  assert.deepEqual([j.owner, j.ownerName, j.year, j.own], [ann.id, 'Ann', 2010, false]);
  await call('/api/memories/rooms/join', { token: gus.token, json: { code: r11.code } });
  // Fay is in 2010 only, Gus in 2011 only, Zed nowhere
  const years = async (u) => [...new Set((await list(u, `user='${ann.id}'`)).j.items.map((i) => i.year))].sort();
  assert.deepEqual(await years(fay), [2010]); assert.deepEqual(await years(gus), [2011]); assert.deepEqual(await years(zed), []);
  assert.equal(await fileStatus(fay, p10), 200); assert.equal(await fileStatus(fay, p10, 'thumb'), 200);
  assert.equal(await fileStatus(fay, p11), 404); assert.equal(await fileStatus(zed, p10), 404);
  // Fay adds to Ann's 2010; not to 2011 or 2012; Zed cannot add anywhere
  const gift = await add(ann, { year: 2010, kind: 'note', note: 'I was there too', by: fay.id, _as: fay });
  assert.equal(gift.status, 200); assert.equal(gift.j.user, ann.id); assert.equal(gift.j.by, fay.id);
  assert.equal((await add(ann, { year: 2011, kind: 'note', note: 'x', by: fay.id, _as: fay })).status, 403);
  assert.equal((await add(ann, { year: 2012, kind: 'note', note: 'x', by: fay.id, _as: fay })).status, 403);
  assert.equal((await add(ann, { year: 2010, kind: 'note', note: 'x', by: zed.id, _as: zed })).status, 403);
  assert.equal((await add(ann, { year: 2010, kind: 'note', note: 'x', by: ann.id, _as: fay })).status, 400, 'cannot post under the owner name');
  const gp = '/api/collections/memories_items/records/' + gift.j.id;
  assert.equal((await call(gp, { token: fay.token, method: 'PATCH', json: { note: 'edited' } })).j.note, 'edited');
  assert.equal((await call(gp, { token: fay.token, method: 'PATCH', json: { year: 2012, date: '' } })).status, 400, 'a friend cannot move it to another year');
  assert.equal((await call(gp, { token: ann.token, method: 'PATCH', json: { note: 'owner edit' } })).status, 404, 'the owner cannot rewrite a friend note');
  assert.equal((await call('/api/collections/memories_items/records/' + p10.id, { token: fay.token, method: 'PATCH', json: { title: 'x' } })).status, 404);
  assert.equal((await call('/api/collections/memories_items/records/' + p10.id, { token: fay.token, method: 'DELETE' })).status, 404, 'a friend cannot delete the owner things');
  // what each side sees in the room list (names only, never emails)
  const mine = (await call('/api/memories/rooms', { token: ann.token })).j;
  assert.deepEqual(mine.mine.map((r) => r.year), [2011, 2010]);
  assert.deepEqual(mine.mine[1].people.map((p) => p.name), ['Ann', 'Fay']); assert.ok(!JSON.stringify(mine).includes('@'));
  const hers = (await call('/api/memories/rooms', { token: fay.token })).j;
  assert.deepEqual(hers.joined.map((r) => [r.owner, r.ownerName, r.year]), [[ann.id, 'Ann', 2010]]); assert.ok(!JSON.stringify(hers).includes(r10.code), 'friends do not get the invite code');
  // owner removes Fay: access ends, her note stays in Ann's year and Ann can delete it
  await call('/api/memories/rooms/remove', { token: ann.token, json: { year: 2010, member: fay.id } });
  assert.deepEqual(await years(fay), []); assert.equal(await fileStatus(fay, p10), 404);
  assert.equal((await call(gp, { token: fay.token, method: 'PATCH', json: { note: 'again' } })).status, 403);
  assert.equal((await list(ann, 'year=2010')).j.items.length, 2);
  assert.equal((await call(gp, { token: ann.token, method: 'DELETE' })).status, 204);
  // Gus leaves on his own; stop sharing removes the room
  await call('/api/memories/rooms/leave', { token: gus.token, json: { owner: ann.id, year: 2011 } });
  assert.deepEqual(await years(gus), []);
  await call('/api/memories/rooms/unshare', { token: ann.token, json: { year: 2011 } });
  assert.equal((await call('/api/memories/rooms/join', { token: gus.token, json: { code: r11.code } })).status, 404);
  for (const p of ['share', 'unshare', 'remove', 'leave', 'join']) assert.equal((await call('/api/memories/rooms/' + p, { json: { year: 2010 } })).status, 401);
});

test('a friend who deletes their account leaves what they added in the room', async () => {
  const ann = await user('Ann'), fay = await user('Fay');
  const r = (await call('/api/memories/rooms/share', { token: ann.token, json: { year: 2005 } })).j;
  await call('/api/memories/rooms/join', { token: fay.token, json: { code: r.code } });
  await add(ann, { year: 2005, kind: 'note', note: 'from fay', by: fay.id, _as: fay });
  assert.equal((await call('/api/collections/users/records/' + fay.id, { token: fay.token, method: 'DELETE' })).status, 204);
  const left = (await list(ann, 'year=2005')).j.items;
  assert.equal(left.length, 1); assert.equal(left[0].by, '');
  assert.deepEqual((await call('/api/memories/rooms', { token: ann.token })).j.mine[0].people.map((p) => p.name), ['Ann']);
});

test('storage limit (server started with MEM_QUOTA_MB=2) and large files', async () => {
  const ann = await user('Ann');
  const big = Buffer.concat([JPEG, Buffer.alloc(1.2 * 1024 * 1024)]);
  assert.equal((await add(ann, { kind: 'photo' }, { data: big, type: 'image/jpeg', name: 'p.jpg' })).status, 200);
  const over = await add(ann, { kind: 'photo' }, { data: big, type: 'image/jpeg', name: 'p.jpg' });
  assert.equal(over.status, 400); assert.match(over.j.message, /storage is full/);
  assert.equal((await add(ann, { kind: 'note', note: 'text still fits' })).status, 200);
});

test('family tree: private, links stay inside one tree, no loops', async () => {
  const ann = await user('Ann'), bob = await user('Bob');
  const kin = (u, body, id) => call('/api/collections/memories_kin/records' + (id ? '/' + id : ''), { token: u.token, json: id ? body : { user: u.id, ...body }, method: id ? 'PATCH' : 'POST' });
  const gran = (await kin(ann, { name: 'Gran', born: 1930, died: 2010 })).j;
  const mum = (await kin(ann, { name: 'Mum', born: 1955, parents: [gran.id] })).j;
  const dad = (await kin(ann, { name: 'Dad', partners: [mum.id] })).j;
  assert.deepEqual(mum.parents, [gran.id]); assert.deepEqual(dad.partners, [mum.id]);
  const theirs = (await kin(bob, { name: 'Bob senior' })).j;
  assert.equal((await kin(ann, { name: 'X', parents: [theirs.id] })).status, 403, 'no link into another tree');
  assert.equal((await kin(ann, { name: 'X', user: bob.id })).status, 400, 'no writing into another tree');
  assert.equal((await kin(ann, { parents: [mum.id] }, gran.id)).status, 400, 'no ancestor loop');
  assert.equal((await kin(ann, { partners: [gran.id] }, gran.id)).status, 400, 'no self link');
  assert.equal((await kin(ann, { name: 'Y', born: 1950, died: 1940 })).status, 400);
  assert.equal((await kin(ann, { name: 'Y', born: 12 })).status, 400);
  assert.equal((await kin(ann, { name: '' })).status, 400);
  assert.equal((await kin(bob, { name: 'hijack' }, gran.id)).status, 404);
  const seen = async (u) => (await call('/api/collections/memories_kin/records?perPage=50', { token: u && u.token })).j.items.map((i) => i.name).sort();
  assert.deepEqual(await seen(ann), ['Dad', 'Gran', 'Mum']); assert.deepEqual(await seen(bob), ['Bob senior']); assert.deepEqual(await seen(null), []);
  assert.equal((await call('/api/collections/memories_kin/records/' + gran.id, { token: ann.token, method: 'DELETE' })).status, 204);
  assert.deepEqual((await call('/api/collections/memories_kin/records/' + mum.id, { token: ann.token })).j.parents, [], 'the link to a removed parent is cleared');
});
