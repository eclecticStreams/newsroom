/* Mediary — core: storage (IndexedDB), brand model, utilities.
   Data is kept in four logically separate places:
     stories  : the news records (never touched by graphics)
     graphics : generated-graphic records (own config + brand snapshot + thumbnail)
     kv       : brand settings, Frontpage working draft, misc
   See README notes in the UI (Brand Settings > Storage) for persistence limits. */

const PP = { VERSION: "1.38.0" };

/* ---------- tiny helpers ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const uid = p => (p || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  });
  kids.flat().forEach(k => { if (k != null) e.append(k.nodeType ? k : document.createTextNode(k)); });
  return e;
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

/* ---------- dates ---------- */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function parseISO(s) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : null; }
function todayISO() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const Dt = {
  weekday: s => { const d = parseISO(s); return d ? DAYS[d.getDay()] : ''; },
  long: s => { const d = parseISO(s); return d ? `${d.getDate()} ${MONTHS[d.getMonth()]}, ${d.getFullYear()}` : ''; },   // 8 December, 2026
  upper: s => { const d = parseISO(s); return d ? `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()].toUpperCase()} ${d.getFullYear()}` : ''; }, // 07 DECEMBER 2026
  short: s => { const d = parseISO(s); return d ? `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}` : ''; },
  stamp: ts => { const d = new Date(ts); return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
};

/* ---------- IndexedDB ---------- */
const DB = (function () {
  let db = null, mem = null; // mem = in-memory fallback if IndexedDB is blocked
  const STORES = ['stories', 'graphics', 'kv'];
  function open(name) {
    if (db) { db.close(); db = null; } mem = null;
    return new Promise(res => {
      try {
        const rq = indexedDB.open(name || 'pulsepoint-newsroom', 1);
        rq.onupgradeneeded = () => { STORES.forEach(s => { if (!rq.result.objectStoreNames.contains(s)) rq.result.createObjectStore(s, { keyPath: s === 'kv' ? 'key' : 'id' }); }); };
        rq.onsuccess = () => { db = rq.result; res(true); };
        rq.onerror = rq.onblocked = () => { mem = { stories: {}, graphics: {}, kv: {} }; res(false); };
      } catch (e) { mem = { stories: {}, graphics: {}, kv: {} }; res(false); }
    });
  }
  function tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode), s = t.objectStore(store); let out;
      const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = t.onabort = () => rej(t.error);
    });
  }
  return {
    open, get persistent() { return !!db; },
    all: s => mem ? Promise.resolve(Object.values(mem[s])) : tx(s, 'readonly', st => st.getAll()),
    get: (s, k) => mem ? Promise.resolve(mem[s][k]) : tx(s, 'readonly', st => st.get(k)),
    put: (s, v) => { if (mem) { mem[s][v.id || v.key] = v; return Promise.resolve(); } return tx(s, 'readwrite', st => st.put(v)); },
    del: (s, k) => { if (mem) { delete mem[s][k]; return Promise.resolve(); } return tx(s, 'readwrite', st => st.delete(k)); },
    clear: s => mem ? (mem[s] = {}, Promise.resolve()) : tx(s, 'readwrite', st => st.clear())
  };
})();

/* ---------- brand model ---------- */
const DEFAULT_BRAND = {
  outletName: '', logoPrimary: null, logoAlt: null, useAltLogo: false, logoScale: 100,
  colors: { primary: '#7a2cf5', secondary: '#0a1330', accent: '#ffffff', background: '#060b1f', ink: '#0b1020', light: '#f4f6fb' },
  /* Brand Kit v2 (1.5.0) */
  handle: '', cornerStyle: 'soft', studioScale: 1,
  fontHead: 'Barlow Condensed', fontBody: 'Barlow', headWeight: 700, bodyWeight: 500,
  tagline: '',
  labelIndividual: '', mastheadText: 'THE FRONTPAGE', pulseLeadLabel: 'TOP STORY', pulseSubLabel: 'Update', moreUpdatesLabel: 'MORE UPDATES',
  whatsapp: '', email: '',
  socials: { facebook: '', x: '', instagram: '', youtube: '', tiktok: '' },
  subMessage: 'Get real-time updates on the stories that matter to you.',
  footerHeadline: 'Stay Informed. Stay Ahead.',
  readMoreLabel: 'READ MORE', qrDefault: '', siteUrl: '',
  showBell: true, showFooter: true, showQR: true, showSocials: false,
  exportWidthIndividual: 1024, exportWidthPulse: 1149, exportQuality: 2, exportFormat: 'png',
  /* Brand Kit v3 (1.23.0). Every default leaves existing graphics unchanged. */
  brandIcon: null, logoHasName: false, handles: { facebook: '', x: '', instagram: '', youtube: '', tiktok: '' },
  qrMode: 'custom', qrStyle: { color: '#000000' },
  /* 1.34.0: lets readers install the outlet's public site as an app. The icons are made in Brand Settings and uploaded like logos. */
  siteApp: { on: false, name: '', bg: 'brand', icon192: '', icon512: '' },
  watermark: { on: false, source: 'logo', text: '', position: 'tr', opacity: 0.5, size: 14 },
  siteStyle: 'classic'
};
/* Looks for the public site (1.35.0); the stylesheets are in lib/site-styles.js. */
const SITE_STYLES = [
  ['classic', 'Classic', 'Lead story and three columns'],
  ['broadsheet', 'Broadsheet', 'Printed front page, serif, ruled columns'],
  ['magazine', 'Magazine', 'Big cover picture, two columns'],
  ['wire', 'Wire', 'Fast one-column news feed'],
  ['night', 'Night', 'Dark, easy on the eyes'],
  ['tabloid', 'Tabloid', 'Bold colour and large capitals']
];
/* What "copy from another outlet" takes: the look only. Names, contacts, handles and links stay with each outlet. */
const BRAND_LOOK_KEYS = ['logoPrimary', 'logoAlt', 'useAltLogo', 'logoScale', 'brandIcon', 'logoHasName', 'colors', 'fontHead', 'fontBody', 'headWeight', 'bodyWeight', 'cornerStyle', 'qrStyle', 'watermark', 'siteStyle'];
const PROFILE_NAMES = { facebook: 'Facebook', x: 'X / Twitter', instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok' };
const FONT_CHOICES = {
  head: ['Barlow Condensed', 'Oswald', 'Bebas Neue', 'Anton', 'Archivo Narrow', 'Roboto Condensed', 'Playfair Display', 'Georgia', 'Impact', 'Arial Narrow'],
  body: ['Barlow', 'Inter', 'Roboto', 'Open Sans', 'Lato', 'Source Sans 3', 'Georgia', 'Arial', 'Helvetica']
};
const Brand = {
  current: clone(DEFAULT_BRAND),
  async load() {
    const rec = await DB.get('kv', 'brand');
    this.current = rec ? Brand.merge(DEFAULT_BRAND, rec.value) : clone(DEFAULT_BRAND);
    if (!this.current.outletName && typeof Org !== 'undefined' && Org.current) this.current.outletName = Org.current.name;
    return this.current;
  },
  merge(base, over) {
    const out = clone(base);
    Object.keys(over || {}).forEach(k => {
      if (over[k] && typeof over[k] === 'object' && !Array.isArray(over[k]) && out[k] && typeof out[k] === 'object') out[k] = Object.assign({}, out[k], over[k]);
      else if (over[k] !== undefined) out[k] = over[k];
    });
    if (/^the morning pulse$/i.test(out.mastheadText || '')) out.mastheadText = 'THE FRONTPAGE';
    if (out.pulseLeadLabel === 'PULSE UPDATE') out.pulseLeadLabel = 'TOP STORY';
    return out;
  },
  async save() { await DB.put('kv', { key: 'brand', value: this.current, updatedAt: Date.now() }); if (typeof Sync !== 'undefined') Sync.schedule(); },
  async reset() { const n = this.current.outletName; this.current = clone(DEFAULT_BRAND); this.current.outletName = n; await this.save(); },
  /* Brand + per-graphic overrides (only keys the editor explicitly overrode). */
  effective(ov) { return Brand.merge(this.current, ov || {}); }
};

/* ---------- images ---------- */
const IMG_CACHE = new Map();
function loadImage(src) {
  if (!src) return Promise.resolve(null);
  if (IMG_CACHE.has(src)) return IMG_CACHE.get(src);
  const p = new Promise(res => { const i = new Image(); if (/^https?:/i.test(src)) i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  IMG_CACHE.set(src, p); if (IMG_CACHE.size > 60) IMG_CACHE.delete(IMG_CACHE.keys().next().value);
  return p;
}
/* Read a file, downscale so its long edge <= max, return a data URL. */
/* opts.photo: story photographs for the public site are always re-encoded as JPEG (~80%) at <= max px on the long edge, to protect
   storage and bandwidth. A small JPEG that is already within the size limit is kept as it is. */
/* 1.36.0: the square logo. Graphics, the Frontpage and the reader app all use it, so it must be square-ish and sharp. */
async function readSquareLogo(file) {
  const src = await fileToDataURL(file, 800, true), img = await loadImage(src), w = img && img.naturalWidth, h = img && img.naturalHeight;
  if (!w || !h) throw new Error('That image could not be read.');
  if (Math.max(w, h) / Math.min(w, h) > 1.25) throw new Error('That logo is not square. Use your mark or a square version of your logo.');
  if (file.type !== 'image/svg+xml' && Math.max(w, h) < 300) throw new Error('That logo is too small to print clearly. Use at least 300 × 300, ideally 800 × 800.');
  if (w === h) return src;
  const c = document.createElement('canvas'); c.width = c.height = Math.max(w, h); c.getContext('2d').drawImage(img, (c.width - w) / 2, (c.height - h) / 2);
  return c.toDataURL('image/png');
}
/* No graphic leaves without the square logo: editors are asked for it there and then. (PP_SKIP_MARK is set by automated tests.) */
function requireSquareLogo() {
  if (window.PP_SKIP_MARK || Brand.current.brandIcon) return Promise.resolve();
  if (!Perm.canEdit()) return Promise.reject(new Error('Your newsroom needs its square logo first. Ask the owner or an editor to add it in Brand Settings.'));
  return new Promise((resolve, reject) => {
    const msg = el('p', { class: 'muted small', role: 'status' }), ov = el('div', { class: 'modal-ov', id: 'needmark' });
    const pick = () => el('input', { type: 'file', accept: 'image/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { Brand.current.brandIcon = await readSquareLogo(f); await Brand.save(); ov.remove(); toast('Square logo saved', 's'); resolve(); } catch (er) { msg.textContent = er.message; } } }).click();
    ov.append(el('div', { class: 'modal' }, el('h3', {}, 'Add your square logo first'),
      el('p', { class: 'muted' }, 'It keeps your graphics and Frontpage clear and professional. You only do this once. A square PNG, 800 × 800, works best.'), msg,
      el('div', { class: 'row end' }, el('button', { class: 'btn ghost', onclick: () => { ov.remove(); reject(new Error('Add your square logo to download graphics.')); } }, 'Cancel'), el('button', { class: 'btn pri', id: 'needmark-up', onclick: pick }, 'Upload square logo'))));
    document.body.append(ov);
  });
}
function fileToDataURL(file, max, keepAlpha, opts) {
  return new Promise((res, rej) => {
    if (!file || !/^image\//.test(file.type)) return rej(new Error('That file is not an image.'));
    const fr = new FileReader();
    fr.onerror = () => rej(new Error('Could not read the file.'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => rej(new Error('That image could not be decoded.'));
      img.onload = () => {
        const sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * sc)), h = Math.max(1, Math.round(img.naturalHeight * sc));
        if (opts && opts.photo) {
          const isJpg = file.type === 'image/jpeg';
          if (sc === 1 && isJpg && file.size < 400000) return res(fr.result);
          const pc = document.createElement('canvas'); pc.width = w; pc.height = h; const px = pc.getContext('2d');
          px.fillStyle = '#fff'; px.fillRect(0, 0, w, h); px.imageSmoothingQuality = 'high'; px.drawImage(img, 0, 0, w, h);
          const out = pc.toDataURL('image/jpeg', opts.quality || 0.8);
          return res(sc === 1 && isJpg && out.length > fr.result.length ? fr.result : out);
        }
        if (sc === 1 && file.size < 900000 && /png|jpeg|webp/.test(file.type)) return res(fr.result);
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d');
        const alpha = keepAlpha || /png|webp|gif|svg/.test(file.type);
        if (!alpha) { x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); }
        x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h);
        res(alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

/* ---------- categories ---------- */
const CATEGORIES = ['Politics', 'Security', 'Business', 'Economy', 'Health', 'Education', 'Sports', 'Entertainment', 'Technology', 'World', 'Metro', 'Opinion', 'Other'];

/* ---------- stories store ---------- */
const Stories = {
  list: [],
  async load() { this.list = (await DB.all('stories')).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); return this.list; },
  get(id) { return this.list.find(s => s.id === id); },
  blank() {
    return { id: uid('story'), headline: '', category: 'Politics', summary: '', body: '', photo: null, pubDate: todayISO(), source: '', url: '', linkMode: 'site', byline: (Auth.session && Auth.session.profile && Auth.session.profile.default_byline) || '', plannedDate: '', publishAt: '', status: 'draft', includeInPulse: false, tags: [], seoTitle: '', seoDescription: '', frontpageEligible: true, verificationNotes: '', reviewNote: '', history: [], publishedMs: null, authorId: Perm.myId(), authorName: Perm.myName(), createdAt: Date.now(), updatedAt: Date.now() };
  },
  async save(s) {
    s.updatedAt = Date.now();
    const before = this.get(s.id); if (!s.history) s.history = [];
    if (s.status !== 'approved') s.publishAt = '';   // only an approved story can be scheduled
    if (!before || before.status !== s.status) { s.history.push({ at: s.updatedAt, by: Perm.myName(), to: s.status, note: s.reviewNote && s.status === 'draft' ? s.reviewNote : '' }); if (s.status === 'published' && !s.publishedMs) s.publishedMs = s.updatedAt; }
    if (!s.slug) s.slug = (slug(s.headline).slice(0, 60) + '-' + s.id.slice(-5)).replace(/^-/, '');
    if (!s.linkMode) s.linkMode = storyLinkMode(s);
    await DB.put('stories', s);
    const i = this.list.findIndex(x => x.id === s.id);
    if (i >= 0) this.list[i] = s; else this.list.unshift(s);
    this.list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (typeof Sync !== 'undefined') Sync.schedule();
    return s;
  },
  async remove(id) { const s = this.get(id); await DB.del('stories', id); this.list = this.list.filter(s => s.id !== id); if (s && s.rev && typeof Sync !== 'undefined') await Sync.queueDelete('stories', id); }
};

/* ---------- graphics store ---------- */
const Graphics = {
  list: [],
  async load() { this.list = (await DB.all('graphics')).sort((a, b) => b.createdAt - a.createdAt); return this.list; },
  get(id) { return this.list.find(g => g.id === id); },
  async add(rec) { await DB.put('graphics', rec); this.list.unshift(rec); if (typeof Sync !== 'undefined') Sync.schedule(); return rec; },
  async update(rec) { await DB.put('graphics', rec); const i = this.list.findIndex(x => x.id === rec.id); if (i >= 0) this.list[i] = rec; }
};

/* ---------- ui feedback ---------- */
function toast(msg, type) {
  if (typeof storeText === 'function') msg = storeText(msg);
  const t = el('div', { class: 'toast ' + (type || 'i') }, ({ s: '✓ ', e: '✕ ', w: '⚠ ', i: '' })[type || 'i'] + msg);
  $('#toasts').append(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, type === 'e' || type === 'w' ? 5000 : 2800);
}
function confirmDialog(title, text, okLabel) {
  return new Promise(res => {
    const ov = el('div', { class: 'modal-ov' });
    const done = v => { ov.remove(); res(v); };
    ov.append(el('div', { class: 'modal' }, el('h3', {}, title), el('p', { class: 'muted' }, text),
      el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'), el('button', { class: 'btn danger', onclick: () => done(true) }, okLabel || 'Confirm'))));
    document.body.append(ov);
  });
}
function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
/* Where "Read More" and the QR code point for a story: its own article page on the public site, or an external link. */
function storyLinkMode(s) { return s.linkMode || (s.url ? 'external' : 'site'); }
/* The public site lives at <site address>/<outlet address>/… (v1.4). Local-only mode has no outlet, so it keeps the old /article/<slug> form. */
function publicBase() {
  const b = (Brand.current.siteUrl || '').trim().replace(/\/+$/, '');
  if (b) return /^https?:\/\//i.test(b) ? b : 'https://' + b;
  // Default: the address Mediary itself is served from (e.g. mediary.vercel.app or your domain), so no outlet needs its own domain.
  try { if (/^https?:$/.test(location.protocol) && !/^(localhost|127\.|\[::1\])/.test(location.hostname)) return location.origin; } catch (e) { }
  return '';
}
function hasOutletSite() { return typeof Org !== 'undefined' && !!Org.current && Org.current.id !== 'local' && !!Org.current.slug; }
function outletHomeUrl() { const b = publicBase(); return b && hasOutletSite() ? b + '/' + Org.current.slug : ''; }
function storyLink(s) {
  if (storyLinkMode(s) === 'external') return s.url || '';
  const b = publicBase(); if (!b || !s.slug) return '';
  return hasOutletSite() ? b + '/' + Org.current.slug + '/story/' + s.slug : b + '/article/' + s.slug;
}
/* The reader-facing page of a story (exists for every published story, whichever way Read More is set). */
function publicStoryUrl(s) { const b = publicBase(); return b && hasOutletSite() && s && s.slug && s.status === 'published' ? b + '/' + Org.current.slug + '/story/' + s.slug : ''; }
const slug = s => String(s || 'graphic').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'graphic';
