/* Mediary service worker. Built from src/pwa/sw.js by build.js.
   It stores ONLY the app page, the offline page, the app's own images and web fonts.
   It never stores /api answers, the database, uploaded media or any signed-in data. */
const VERSION = 'ebde41782d67';
const SHELL = 'mediary-shell-' + VERSION, FONTS = 'mediary-fonts';
const PRECACHE = ["/app","/offline.html","/manifest.webmanifest","/assets/mediary-symbol.svg","/assets/apple-touch-icon.png","/assets/icon-192.png","/assets/icon-512.png","/assets/icon-maskable-512.png"];
const APP_PAGES = ['/app', '/app.html'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(PRECACHE.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('mediary-') && k !== SHELL && k !== FONTS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });

/* The app page: the saved copy at once (the page is large, and waiting for it left a phone on the splash screen), refreshed in the
   background. New releases still arrive: each build changes this worker, which stores the new page and offers a reload. */
async function appPage(e) {
  const req = e.request, cache = await caches.open(SHELL), hit = await cache.match('/app');
  const fresh = hit ? fetch(req).then(async res => { if (res.ok && !res.redirected) await cache.put('/app', res.clone()); return res; }) : null;
  if (hit) { e.waitUntil(fresh.catch(() => { })); return hit; }
  try { const res = await fetch(req); if (res.ok && !res.redirected) e.waitUntil(cache.put('/app', res.clone())); return res; }
  catch (err) { return (await cache.match('/offline.html')) || Response.error(); }
}
/* Images and fonts: answer from the saved copy, refresh it in the background. */
async function saved(e, name) {
  const cache = await caches.open(name), hit = await cache.match(e.request);
  const fresh = fetch(e.request).then(res => { if (res.ok) return cache.put(e.request, res.clone()).then(() => res); return res; });
  if (hit) { e.waitUntil(fresh.catch(() => { })); return hit; }
  return fresh;
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') { e.respondWith(saved(e, FONTS)); return; }
  if (u.origin !== self.location.origin) return;
  if (req.mode === 'navigate') { if (APP_PAGES.includes(u.pathname)) e.respondWith(appPage(e)); return; }
  if (PRECACHE.includes(u.pathname) && !APP_PAGES.includes(u.pathname)) e.respondWith(saved(e, SHELL));
});
