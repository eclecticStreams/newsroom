/* ---------- installable app (1.24.0): service worker, updates, offline notice, install ---------- */
/* Inside the Google Play app nothing may be sold or pointed to: Play requires its own billing for that, so the Android app only uses a plan
   bought elsewhere. The package starts at /app?source=android. Session storage, because the app shares other storage with the person's Chrome. */
const ANDROID_APP = (() => {
  let on = false;
  try { on = /[?&]source=android(&|#|$)/.test(location.search) || /^android-app:\/\/ng\.com\.mediary/.test(document.referrer) || sessionStorage.getItem('mt_android') === '1'; if (on) sessionStorage.setItem('mt_android', '1'); } catch (e) { }
  if (on) document.documentElement.classList.add('android-app');
  return on;
})();
const storeText = t => ANDROID_APP ? String(t).replace(/\s*Upgrade\b[^.!?]*[.!?]?/g, '').trim() : t;
/* links to Mediary's public pages, without the pricing menu inside the Android app */
const siteLink = path => ANDROID_APP ? path + '?app=1' : path;
const PWA = {
  prompt: null, waiting: null, reloading: false,
  standalone: () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  ios: () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
  canInstall: () => !PWA.standalone() && !!(PWA.prompt || PWA.ios()),
  async install() {
    if (PWA.prompt) { const p = PWA.prompt; PWA.prompt = null; p.prompt(); try { await p.userChoice; } catch (e) { } PWA.paint(); return; }
    const ov = el('div', { class: 'modal-ov' });
    ov.append(el('div', { class: 'modal' }, el('h3', {}, 'Add Mediary to your Home Screen'),
      el('p', { class: 'muted' }, 'In Safari, tap the Share button, then “Add to Home Screen”, then “Add”.'),
      el('div', { class: 'row end' }, el('button', { class: 'btn pri', onclick: () => ov.remove() }, 'Done'))));
    document.body.append(ov);
  },
  paint() { $$('[data-install]').forEach(b => { b.style.display = PWA.canInstall() ? '' : 'none'; }); PWA.invite(); },
  /* 1.36.0: ask people to install, so nobody has to find it in the menu. "Not now" keeps it away for two weeks. */
  snoozed() { try { return Date.now() - (+localStorage.getItem('pp_install_later') || 0) < 14 * 864e5; } catch (e) { return false; } },
  snooze() { try { localStorage.setItem('pp_install_later', String(Date.now())); } catch (e) { } },
  invite() {
    const on = PWA.canInstall() && !ANDROID_APP && !PWA.snoozed();
    PWA.bar('installbar', on, el('span', {}, 'Install Mediary and open it like any other app.'),
      el('button', { class: 'btn sm pri', onclick: () => { PWA.snooze(); PWA.invite(); PWA.install(); } }, 'Install'),
      el('button', { class: 'btn sm ghost', onclick: () => { PWA.snooze(); PWA.invite(); } }, 'Not now'));
  },
  bar(id, on, ...body) {
    let b = document.getElementById(id);
    if (!on) { if (b) b.remove(); return; }
    if (!b) { b = el('div', { id, class: 'appbar', role: 'status' }); document.body.append(b); }
    b.replaceChildren(...body);
  },
  offline() { PWA.bar('offbar', navigator.onLine === false, el('span', {}, 'You’re offline. Some screens need a connection.')); },
  updateReady(worker) {
    PWA.waiting = worker;
    PWA.bar('updbar', true, el('span', {}, 'A new version of Mediary is ready. Save your work, then reload.'),
      el('button', { class: 'btn sm pri', onclick: () => { PWA.reloading = true; PWA.waiting.postMessage('skipWaiting'); } }, 'Reload'),
      el('button', { class: 'btn sm ghost', onclick: () => PWA.bar('updbar', false) }, 'Later'));
  },
  async register() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/app' });
      const watch = w => { if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) PWA.updateReady(w); }); };
      if (reg.waiting && navigator.serviceWorker.controller) PWA.updateReady(reg.waiting);
      watch(reg.installing); reg.addEventListener('updatefound', () => watch(reg.installing));
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (PWA.reloading) location.reload(); });
      let checked = Date.now(); // look for a new release when someone comes back to a tab left open
      document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - checked > 3600000) { checked = Date.now(); reg.update().catch(() => { }); } });
    } catch (e) { console.warn('Offline support is not available', e); }
  },
  /* Phones: four main places in a bottom bar, everything else under “More”. */
  tabs() {
    const items = navItems(), pick = ['dashboard', 'news', 'studio', 'pulse', 'console'].map(id => items.find(i => i[0] === id)).filter(Boolean).slice(0, 4);
    const short = { dashboard: 'Home', news: 'News', studio: 'Studio', pulse: 'Frontpage', console: 'Console' };
    let bar = document.getElementById('tabbar'); if (!bar) { bar = el('nav', { id: 'tabbar', 'aria-label': 'Main' }); document.body.append(bar); }
    bar.replaceChildren(...pick.map(([id]) => el('a', { href: '#' + id, 'data-tab': id, html: ICONS[id] + '<span>' + short[id] + '</span>' })),
      el('button', { type: 'button', 'data-more': '1', 'aria-expanded': 'false', onclick: () => PWA.more(), html: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>More</span>' }));
    PWA.more(false);
  },
  more(open) {
    const side = document.getElementById('side'), btn = document.querySelector('#tabbar [data-more]'); if (!side) return;
    const on = open === undefined ? !side.classList.contains('open') : open;
    side.classList.toggle('open', on); if (btn) { btn.setAttribute('aria-expanded', String(on)); btn.classList.toggle('on', on); }
  }
};
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); PWA.prompt = e; PWA.paint(); });
window.addEventListener('appinstalled', () => { PWA.prompt = null; PWA.paint(); });
window.addEventListener('online', () => PWA.offline());
window.addEventListener('offline', () => PWA.offline());
window.addEventListener('hashchange', () => PWA.more(false));
window.addEventListener('keydown', e => { if (e.key === 'Escape') PWA.more(false); });
window.addEventListener('load', () => { PWA.offline(); PWA.register(); setTimeout(() => PWA.paint(), 1500); });
