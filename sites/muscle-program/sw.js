/* Offline support for the muscle program log.
   Pages and the account script: network first, so you always get the newest when online.
   Versioned scripts, pictures and the 3D demos you have opened: kept on the phone and reused. */
const V = 'mp-2026-12-27a', D3 = 'mp-3d-1', D3MAX = 300;
const SHELL = ['./', './guided.js?v=20261227a', './heart.js?v=20261227a', '/sites/shared/atlas-account.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('mp-') && k !== V && k !== D3).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req, cacheName) {
  const c = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200) c.put(req, res.clone());
    return res;
  } catch (e) {
    return (await c.match(req, {ignoreSearch: true})) || (req.mode === 'navigate' ? await c.match('./') : null) || Response.error();
  }
}
async function cacheFirst(req, cacheName, max) {
  const c = await caches.open(cacheName);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) {
    await c.put(req, res.clone());
    if (max) { const ks = await c.keys(); for (const k of ks.slice(0, Math.max(0, ks.length - max))) await c.delete(k); }
  }
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) {
    if (req.mode === 'navigate' || u.pathname.endsWith('.html') || u.pathname.endsWith('/') || u.pathname.startsWith('/sites/shared/')) { e.respondWith(networkFirst(req, V)); return; }
    if (u.pathname.startsWith('/sites/muscle-program/')) {
      if (/\.(js|css)$/.test(u.pathname) && !u.search) { e.respondWith(networkFirst(req, V)); return; }
      e.respondWith(cacheFirst(req, V)); return;
    }
    return;
  }
  if (u.origin === 'https://wajdiz.github.io' && u.pathname.startsWith('/form-check/')) {
    if (u.pathname.startsWith('/form-check/3d/') || u.pathname.startsWith('/form-check/vendor/')) {
      if (u.pathname.endsWith('.json')) { e.respondWith(networkFirst(req, D3)); return; }
      e.respondWith(cacheFirst(req, D3, D3MAX)); return;
    }
    if (u.pathname.startsWith('/form-check/js/')) { e.respondWith(networkFirst(req, D3)); return; }
  }
});
