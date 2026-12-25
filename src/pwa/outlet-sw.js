/* Offline support for one outlet's public site (1.34.0). One copy of this file is registered per outlet, with that outlet's address as its scope.
   It keeps recently read pages of that outlet only. The network is always tried first, so readers see new stories whenever they are online. */
const SLUG = new URL(self.registration.scope).pathname.split('/')[1];
const HOME = '/' + SLUG, PREFIX = 'outlet-' + SLUG + '-', PAGES = PREFIX + 'v1', KEEP = 30;
const mine = p => p === HOME || p.startsWith(HOME + '/');
const OFFLINE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><body style="font:18px/1.6 system-ui,sans-serif;text-align:center;padding:60px 20px"><h1>You are offline</h1><p>Stories you have already opened are still here. Connect to read new ones.</p><p><a href="' + HOME + '">Latest stories</a></p>';

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(PAGES).then(c => c.add(HOME)).catch(() => { })); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== PAGES).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
async function page(req, key) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(req);
    if (res.ok && !res.redirected) {
      await cache.delete(key); await cache.put(key, res.clone());
      const old = (await cache.keys()).filter(r => new URL(r.url).pathname !== HOME);
      for (const r of old.slice(0, Math.max(0, old.length - KEEP))) await cache.delete(r);
    } else if (res.status === 404 || res.status === 410) await cache.delete(key);   // unpublished: forget the saved copy
    else if (res.status >= 500) return (await cache.match(key)) || res;
    return res;
  } catch (e) {
    return (await cache.match(key)) || new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET' || req.mode !== 'navigate') return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin && mine(u.pathname)) e.respondWith(page(req, u.pathname + u.search));
});
