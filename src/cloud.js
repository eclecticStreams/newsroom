/* Mediary v1.2 — Supabase client (plain fetch, no dependency), auth, and two-way sync.
   Sync model: every synced record keeps `rev` = the updatedAt value last agreed with the cloud.
   local changed  = updatedAt !== rev      remote changed = remote.updated_ms !== rev
   Both changed -> last write wins. A synced record that disappears remotely is deleted locally;
   a local delete is queued in `pendingDeletes` and applied remotely on the next sync. */

const Cloud = {
  enabled: () => !!(CLOUD.url && CLOUD.key),
  pub: () => CLOUD.url + '/storage/v1/object/public/'
};
const isNetErr = e => e instanceof TypeError || (e && e.net);

async function httpJson(url, opt, token) {
  const headers = Object.assign({ apikey: CLOUD.key }, opt.headers || {});
  if (token) headers.Authorization = 'Bearer ' + token;
  let res;
  try { res = await fetch(url, Object.assign({}, opt, { headers })); } catch (e) { const er = new Error('You appear to be offline.'); er.net = true; throw er; }
  let body = null; const txt = await res.text(); try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = txt; }
  if (!res.ok) {
    const er = new Error((body && (body.msg || body.error_description || body.message || body.error)) || ('Request failed (' + res.status + ')'));
    er.status = res.status; er.body = body;
    /* v1.10: a refused plan limit carries a hint; in the foreground the person gets an upgrade prompt (background sync only shows its badge) */
    if (body && typeof body.hint === 'string' && /^(upgrade:|contact$)/.test(body.hint)) { er.plan = body.hint; if (!(typeof Sync !== 'undefined' && Sync.running)) setTimeout(() => Ent.upsell(er.message, body.hint), 0); }
    throw er;
  }
  return body;
}

/* ---------- auth ---------- */
const Auth = {
  session: null, KEY: 'pp_session',
  load() { try { this.session = JSON.parse(localStorage.getItem(this.KEY) || 'null'); } catch (e) { this.session = null; } return this.session; },
  persist() { try { if (this.session) localStorage.setItem(this.KEY, JSON.stringify(this.session)); else localStorage.removeItem(this.KEY); } catch (e) { } },
  clear() { this.session = null; this.persist(); },
  setFrom(r, keepProfile) {
    const prev = this.session;
    this.session = { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: r.expires_at || (Math.floor(Date.now() / 1000) + (r.expires_in || 3600)), user: { id: r.user.id, email: r.user.email, name: r.user.user_metadata && r.user.user_metadata.display_name }, profile: keepProfile && prev ? prev.profile : null };
    this.persist();
  },
  async refresh() {
    if (!this.session) throw new Error('Not signed in');
    try {
      const r = await httpJson(CLOUD.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: this.session.refresh_token }) });
      this.setFrom(r, true);
    } catch (e) { if (!isNetErr(e)) this.clear(); throw e; }
  },
  async token() {
    if (!this.session) return null;
    if (this.session.expires_at - Math.floor(Date.now() / 1000) < 60) await this.refresh();
    return this.session.access_token;
  },
  async signIn(email, password, captcha) {
    const r = await httpJson(CLOUD.url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(captcha ? { email, password, gotrue_meta_security: { captcha_token: captcha } } : { email, password }) });
    this.setFrom(r, false); await this.loadProfile(); return this.session;
  },
  async signUp(email, password, name, captcha) {
    const r = await httpJson(CLOUD.url + '/auth/v1/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ email, password, data: { display_name: name || '' } }, captcha ? { gotrue_meta_security: { captcha_token: captcha } } : {})) });
    if (r && r.access_token) { this.setFrom(r, false); await this.loadProfile(); return { signedIn: true }; }
    return { signedIn: false };
  },
  async signOut() {
    try { if (this.session) await httpJson(CLOUD.url + '/auth/v1/logout', { method: 'POST' }, this.session.access_token); } catch (e) { }
    this.clear();
  },
  recover(email, captcha) { return httpJson(CLOUD.url + '/auth/v1/recover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(captcha ? { email, gotrue_meta_security: { captcha_token: captcha } } : { email }) }); },
  async updatePassword(password) { return httpJson(CLOUD.url + '/auth/v1/user', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) }, await this.token()); },
  async loadProfile() {
    try {
      const base = 'id,email,display_name,is_platform_admin,suspended';
      let rows;
      try { rows = await Rest.get('profiles', 'select=' + base + ',bio,beat,default_byline&id=eq.' + this.session.user.id); }
      catch (e) { if (isNetErr(e) || e.status === 401) throw e; rows = await Rest.get('profiles', 'select=' + base + '&id=eq.' + this.session.user.id); } // 1.9 columns not added yet
      this.session.profile = rows[0] || {}; this.persist();
    } catch (e) { if (!isNetErr(e) || !this.session.profile) throw e; } // offline: keep cached role
  },
  /* Email links (confirm / reset password) arrive as #access_token=…&type=… */
  handleHash() {
    const h = location.hash.slice(1); if (!/access_token=/.test(h)) return null;
    const p = new URLSearchParams(h); history.replaceState(null, '', location.pathname + location.search);
    const at = p.get('access_token'); if (!at) return null;
    let user = {}; try { user = JSON.parse(atob(at.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { }
    this.setFrom({ access_token: at, refresh_token: p.get('refresh_token'), expires_in: +p.get('expires_in') || 3600, user: { id: user.sub, email: user.email } }, false);
    return p.get('type') || 'signup';
  }
};

/* ---------- REST (PostgREST) ---------- */
const Rest = {
  async call(path, opt) {
    let t = await Auth.token();
    try { return await httpJson(CLOUD.url + '/rest/v1/' + path, opt, t); }
    catch (e) { if (e.status === 401 && Auth.session) { await Auth.refresh(); return httpJson(CLOUD.url + '/rest/v1/' + path, opt, Auth.session.access_token); } throw e; }
  },
  get: (table, q) => Rest.call(table + (q ? '?' + q : ''), { method: 'GET' }),
  upsert: (table, rows) => Rest.call(table + '?on_conflict=' + (table === 'settings' ? 'org_id,key' : table === 'story_private' ? 'org_id,story_id' : table === 'stories' || table === 'graphics' || table === 'assignments' ? 'org_id,id' : 'id'), { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows) }),
  patch: (table, col, val, obj, extra) => Rest.call(table + '?' + col + '=eq.' + encodeURIComponent(val) + (extra || ''), { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(obj) }),
  del: (table, col, val, extra) => Rest.call(table + '?' + col + '=eq.' + encodeURIComponent(val) + (extra || ''), { method: 'DELETE', headers: { Prefer: 'return=minimal' } }),
  rpc: (fn, args) => Rest.call('rpc/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
};

/* ---------- file helpers ---------- */
async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
function dataUrlToBlob(u) {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(u); const bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]); const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: m[1] });
}
const URL_MEMO = new Map();
function urlToDataUrl(url) {
  if (URL_MEMO.has(url)) return URL_MEMO.get(url);
  const p = fetch(url).then(r => { if (!r.ok) throw new Error('download failed'); return r.blob(); })
    .then(b => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(b); }))
    .catch(() => url); // fall back to the plain URL (still displayable)
  URL_MEMO.set(url, p); return p;
}
async function mapStrings(node, test, fn, memo) {
  memo = memo || new Map();
  if (typeof node === 'string') { if (!test(node)) return node; if (!memo.has(node)) memo.set(node, fn(node)); return memo.get(node); }
  if (Array.isArray(node)) return Promise.all(node.map(n => mapStrings(n, test, fn, memo)));
  if (node && typeof node === 'object') { const out = {}; for (const k of Object.keys(node)) out[k] = await mapStrings(node[k], test, fn, memo); return out; }
  return node;
}
const upImages = (obj, folder) => mapStrings(obj, s => s.startsWith('data:image/'), s => uploadDataUrl(s, folder));
const downImages = obj => mapStrings(obj, s => Media.isOurs(s), s => urlToDataUrl(s));

/* ---------- sync ---------- */
const Sync = {
  state: Cloud.enabled() ? 'idle' : 'off', msg: '', last: null, running: false, again: false, timer: null,
  set(state, msg) { this.state = state; this.msg = msg || ''; if (typeof renderSyncBadge === 'function') renderSyncBadge(); },
  async pendingDeletes() { const r = await DB.get('kv', 'pendingDeletes'); return r ? r.value : []; },
  async queueDelete(table, id) { const l = await this.pendingDeletes(); l.push({ table, id }); await DB.put('kv', { key: 'pendingDeletes', value: l }); this.schedule(); },
  schedule: debounce(() => Sync.run(), 2500),
  async countPending() {
    let n = (await this.pendingDeletes()).length;
    n += Stories.list.filter(s => s.updatedAt !== s.rev).length + Graphics.list.filter(g => !g.rev).length;
    n += Creative.list.filter(i => i.updatedAt !== i.rev).length;
    for (const k of ['brand', 'pulseDraft']) { const l = await DB.get('kv', k), r = await DB.get('kv', 'rev:' + k); if (l && (l.updatedAt || 0) !== (r ? r.value : undefined)) n++; }
    return n;
  },
  ready: () => Cloud.enabled() && !!Auth.session && !!Org.current && Org.current.id !== 'local' && !Org.current.platform,
  reset() { clearInterval(Sync.timer); Sync.running = false; Sync.again = false; Sync.last = null; Sync.state = Cloud.enabled() ? 'idle' : 'off'; Sync.msg = ''; },
  start() {
    if (!Sync.ready()) return;
    window.addEventListener('online', () => this.run()); clearInterval(this.timer); this.timer = setInterval(() => this.run(), 60000); this.run();
  },
  // Scheduled stories whose time has come are published by the database (publish_due_stories). Any open app asks once a minute; the public site and the daily job ask too.
  async publishDue() {
    if (!Org.current || Org.current.platform || !Perm.canEdit()) return 0;
    try { const n = await Rest.rpc('publish_due_stories', {}); return Number(n) > 0 ? 1 : 0; } catch (e) { return 0; }   // an older database has no such function: ignore
  },
  async run() {
    if (!Sync.ready() || localStorage.getItem('pp_sync_paused_' + Org.current.id) === '1') return;
    if (this.running) { this.again = true; return; }
    this.running = true; this.set('syncing'); let changed = false;
    try {
      changed = (await this.publishDue()) | (await this.doDeletes()) | (await this.syncStories()) | (await this.syncGraphics()) | (await this.syncSettings()) | (await this.syncItems());
      this.last = Date.now(); this.set('ok');
    } catch (e) {
      if (isNetErr(e)) this.set('offline', `Offline — ${await this.countPending()} change(s) waiting`);
      else if (e.status === 401 || e.status === 403) this.set('error', 'Your account is not allowed to sync this outlet (' + e.message + ')');
      else { console.error(e); this.set('error', e.message); }
    } finally {
      this.running = false; if (this.again) { this.again = false; this.schedule(); }
    }
    if (changed) { Pulse.sanitize(false); if (/^#?(dashboard|library|team)?$|^#news$|^#studio\/(saved|drafts)$/.test(location.hash) && !document.querySelector('.modal-ov')) route(); }
  },
  async doDeletes() {
    const list = await this.pendingDeletes(); if (!list.length) return 0;
    const left = [];
    for (const d of list) { try { await Rest.del(d.table, 'id', d.id, '&org_id=eq.' + Org.current.id); } catch (e) { if (isNetErr(e)) throw e; left.push(d); } }
    await DB.put('kv', { key: 'pendingDeletes', value: left }); return 0;
  },
  async pendingIds(table) { return new Set((await this.pendingDeletes()).filter(d => d.table === table).map(d => d.id)); },

  /* stories */
  async storyRow(s) {
    let photo_url = null;
    if (s.photo) {
      if (s.photo.startsWith('data:')) {
        const h = await sha256Hex(s.photo);
        if (s.photoRemote && s.photoRemote.hash === h) photo_url = s.photoRemote.url; else { photo_url = await uploadDataUrl(s.photo, Org.current.id + '/stories'); s.photoRemote = { hash: h, url: photo_url }; }
      } else photo_url = s.photo;
    }
    const row = { org_id: Org.current.id, id: s.id, headline: s.headline, category: s.category || null, summary: s.summary || null, body: s.body || null, photo_url, pub_date: s.pubDate || null, source: s.source || null, url: s.url || null, byline: s.byline || null, author_id: (s.authorId && s.authorId !== 'local') ? s.authorId : Auth.session.user.id, author_name: s.authorName || null, tags: s.tags || [], seo_title: s.seoTitle || null, seo_description: s.seoDescription || null, frontpage_eligible: s.frontpageEligible !== false, published_ms: s.publishedMs || null, status: s.status, include_in_pulse: !!s.includeInPulse, link_mode: storyLinkMode(s), slug: s.slug || null, created_ms: s.createdAt || s.updatedAt, updated_ms: s.updatedAt, updated_by: Auth.session.user.id };
    // planned_date is only sent when set (or when clearing a value that was synced), so outlets that have not yet run migrate-1.8-to-1.9.sql keep syncing
    if (s.plannedDate) { row.planned_date = s.plannedDate; s.plannedSynced = true; } else if (s.plannedSynced) { row.planned_date = null; s.plannedSynced = false; }
    // publish_at (1.18.0) follows the same rule, so an outlet that has not run migrate-1.17-to-1.18.sql keeps syncing
    if (s.publishAt) { row.publish_at = s.publishAt; s.publishSynced = true; } else if (s.publishSynced) { row.publish_at = null; s.publishSynced = false; }
    return row;
  },
  async pushStory(s) {
    const row = await this.storyRow(s); await Rest.upsert('stories', [row]);
    await Rest.upsert('story_private', [{ org_id: Org.current.id, story_id: s.id, verification_notes: s.verificationNotes || null, review_note: s.reviewNote || null, history: s.history || [], updated_ms: s.updatedAt }]);
    s.authorId = row.author_id; s.rev = s.updatedAt; await DB.put('stories', s); },
  async pullStory(r, l, priv) {
    let photo = null, photoRemote = null;
    if (r.photo_url) {
      if (l && l.photoRemote && l.photoRemote.url === r.photo_url && l.photo) { photo = l.photo; photoRemote = l.photoRemote; }
      else { photo = await urlToDataUrl(r.photo_url); photoRemote = { hash: photo.startsWith('data:') ? await sha256Hex(photo) : '', url: r.photo_url }; }
    }
    const s = { id: r.id, headline: r.headline, category: r.category || 'Other', summary: r.summary || '', body: r.body || '', photo, photoRemote, pubDate: r.pub_date || '', source: r.source || '', url: r.url || '', byline: r.byline || '', authorId: r.author_id || null, authorName: r.author_name || '', tags: r.tags || [], seoTitle: r.seo_title || '', seoDescription: r.seo_description || '', plannedDate: r.planned_date || '', plannedSynced: !!r.planned_date, publishAt: r.publish_at || '', publishSynced: !!r.publish_at, frontpageEligible: r.frontpage_eligible !== false, publishedMs: r.published_ms || null, verificationNotes: priv ? priv.verification_notes || '' : (l ? l.verificationNotes || '' : ''), reviewNote: priv ? priv.review_note || '' : (l ? l.reviewNote || '' : ''), history: priv ? priv.history || [] : (l ? l.history || [] : []), status: r.status, includeInPulse: !!r.include_in_pulse, linkMode: r.link_mode, slug: r.slug, createdAt: r.created_ms, updatedAt: r.updated_ms, rev: r.updated_ms };
    await DB.put('stories', s); const i = Stories.list.findIndex(x => x.id === s.id); if (i >= 0) Stories.list[i] = s; else Stories.list.push(s);
    Stories.list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  },
  async syncStories() {
    const remote = await Rest.get('stories', 'select=*&org_id=eq.' + Org.current.id), rmap = new Map(remote.map(r => [r.id, r])), pend = await this.pendingIds('stories'); let changed = 0;
    const privRows = await Rest.get('story_private', 'select=*&org_id=eq.' + Org.current.id), pmap = new Map(privRows.map(p => [p.story_id, p]));
    for (const r of remote) {
      if (pend.has(r.id)) continue; const l = Stories.get(r.id);
      if (!l) { await this.pullStory(r, null, pmap.get(r.id)); changed = 1; continue; }
      const lc = l.updatedAt !== l.rev, rc = r.updated_ms !== l.rev;
      const editorsDecide = Perm.isContributor() && rc && !['draft', 'pending'].includes(r.status); // editors' decisions win over a contributor's stale copy
      if (rc && (!lc || r.updated_ms > l.updatedAt || editorsDecide)) { await this.pullStory(r, l, pmap.get(r.id)); changed = 1; } else if (lc) await this.pushStory(l);
    }
    for (const l of Stories.list.slice()) {
      if (rmap.has(l.id)) continue;
      if (l.rev) { await DB.del('stories', l.id); Stories.list = Stories.list.filter(x => x.id !== l.id); changed = 1; } else await this.pushStory(l);
    }
    return changed;
  },

  /* graphics (immutable once created) */
  async pushGraphic(g) {
    const record = await upImages(clone({ cfg: g.cfg, ov: g.ov || {}, brand: g.brand, compose: g.compose || null, parentId: g.parentId || null }), Org.current.id + '/graphics');
    await Rest.upsert('graphics', [{ org_id: Org.current.id, id: g.id, kind: g.kind, story_id: g.storyId || null, style_id: g.styleId || 0, date_iso: g.dateISO || null, version: g.version || 1, title: g.title || null, created_ms: g.createdAt, created_by: Auth.session.user.id, thumb: g.thumb, record }]);
    g.rev = g.createdAt; await DB.put('graphics', g);
  },
  async pullGraphic(row) {
    const rec = await downImages(row.record);
    const g = { id: row.id, kind: row.kind, storyId: row.story_id, title: row.title, styleId: row.style_id, createdAt: row.created_ms, dateISO: row.date_iso || '', version: row.version, thumb: row.thumb, cfg: rec.cfg, ov: rec.ov, brand: rec.brand, compose: rec.compose, parentId: rec.parentId, rev: row.created_ms };
    await DB.put('graphics', g); Graphics.list.push(g); Graphics.list.sort((a, b) => b.createdAt - a.createdAt);
  },
  async syncGraphics() {
    const remote = await Rest.get('graphics', 'select=id&org_id=eq.' + Org.current.id), rset = new Set(remote.map(r => r.id)), pend = await this.pendingIds('graphics'); let changed = 0;
    const missing = remote.map(r => r.id).filter(id => !Graphics.get(id) && !pend.has(id));
    for (let i = 0; i < missing.length; i += 4) { const rows = await Rest.get('graphics', 'select=*&org_id=eq.' + Org.current.id + '&id=in.(' + missing.slice(i, i + 4).join(',') + ')'); for (const row of rows) { await this.pullGraphic(row); changed = 1; } }
    for (const g of Graphics.list.slice()) {
      if (rset.has(g.id)) { if (!g.rev) { g.rev = g.createdAt; await DB.put('graphics', g); } continue; }
      if (g.rev) { await DB.del('graphics', g.id); Graphics.list = Graphics.list.filter(x => x.id !== g.id); changed = 1; } else await this.pushGraphic(g);
    }
    return changed;
  },

  /* Studio drafts and outlet templates: newest change wins. Who may see or change one is decided by the database. */
  async pushItem(i) {
    const at = i.updatedAt, record = await upImages(clone(i.record), Org.current.id + '/graphics');
    await Rest.upsert('creative_items', [{ org_id: Org.current.id, id: i.id, type: i.type, name: i.name || 'Untitled', category: i.category || null, shared: !!i.shared, status: i.status, version: i.version, record, thumb: i.thumb || null, created_ms: i.createdAt, updated_ms: at }]);
    const now = Creative.get(i.id); if (now) { now.rev = at; await Creative.store(now); }
  },
  async pullItem(r) {
    await Creative.store({ id: r.id, type: r.type, name: r.name, category: r.category || '', shared: r.shared, status: r.status, version: r.version, record: await downImages(r.record), thumb: r.thumb || '', createdBy: r.created_by, createdAt: r.created_ms, updatedAt: r.updated_ms, rev: r.updated_ms });
  },
  async syncItems() {
    if (!Perm.canEdit()) return 0;
    let remote;
    try { remote = await Rest.get('creative_items', 'select=id,updated_ms&org_id=eq.' + Org.current.id); }
    catch (e) { if (e.status === 404) return 0; throw e; }   // database not yet migrated to 1.25.0: keep working locally
    const rmap = new Map(remote.map(r => [r.id, r.updated_ms])), pend = await this.pendingIds('creative_items'); let changed = 0, failed = null;
    const want = remote.filter(r => { const l = Creative.get(r.id); return !pend.has(r.id) && (!l || (r.updated_ms !== l.rev && (l.updatedAt === l.rev || r.updated_ms > l.updatedAt))); }).map(r => r.id);
    for (let n = 0; n < want.length; n += 4) { const rows = await Rest.get('creative_items', 'select=*&org_id=eq.' + Org.current.id + '&id=in.(' + want.slice(n, n + 4).join(',') + ')'); for (const r of rows) { await this.pullItem(r); changed = 1; } }
    for (const i of Creative.list.slice()) {
      if (i.rev && !rmap.has(i.id) && i.updatedAt === i.rev) { await Creative.drop(i.id); changed = 1; continue; }   // deleted or no longer shared
      if (i.updatedAt !== i.rev) { try { await this.pushItem(i); } catch (e) { if (isNetErr(e)) throw e; failed = e; } }
    }
    if (failed) throw failed;
    return changed;
  },

  /* settings: brand + Morning Pulse draft */
  async syncSettings() {
    const remote = await Rest.get('settings', 'select=*&org_id=eq.' + Org.current.id), rmap = new Map(remote.map(r => [r.key, r])); let changed = 0;
    for (const key of (Perm.canEdit() ? ['brand', 'pulseDraft'] : ['brand'])) {
      let local = await DB.get('kv', key); const rr = await DB.get('kv', 'rev:' + key), rev = rr ? rr.value : undefined, r = rmap.get(key);
      if (local && !local.updatedAt) { local.updatedAt = Date.now(); await DB.put('kv', local); }
      const lu = local ? local.updatedAt : 0, lc = !!local && lu !== rev, rc = !!r && r.updated_ms !== rev;
      if (r && (!local || (rc && (!lc || r.updated_ms > lu)))) {
        const value = await downImages(r.value);
        await DB.put('kv', { key, value, updatedAt: r.updated_ms }); await DB.put('kv', { key: 'rev:' + key, value: r.updated_ms });
        if (key === 'brand') Brand.current = Brand.merge(DEFAULT_BRAND, value); else Pulse.draft = Object.assign(Pulse.blank(), value);
        changed = 1;
      } else if (local && (lc || !r) && Perm.canEdit()) {
        const value = await upImages(clone(local.value), Org.current.id + '/brand');
        await Rest.upsert('settings', [{ org_id: Org.current.id, key, value, updated_ms: lu, updated_by: Auth.session.user.id }]); await DB.put('kv', { key: 'rev:' + key, value: lu });
      }
    }
    return changed;
  }
};


/* ---------- outlets (organisations) ---------- */
const Org = {
  current: null, list: [], invites: [],
  localOutlet: { id: 'local', name: 'PulsePoint Media', slug: 'local', role: 'owner' },
  dbName() { return !this.current || this.current.id === 'local' ? 'pulsepoint-newsroom' : 'mediary-' + this.current.id; },
  cacheKey() { return 'mt_orgs_' + (Auth.session ? Auth.session.user.id : ''); },
  async load() {
    const uid_ = Auth.session.user.id, email = (Auth.session.user.email || '').toLowerCase();
    try {
      const ms = await Rest.get('memberships', 'select=role,organizations(id,name,slug,status,suspended_reason,limits,features)&user_id=eq.' + uid_);
      this.list = ms.filter(m => m.organizations).map(m => ({ id: m.organizations.id, name: m.organizations.name, slug: m.organizations.slug, role: m.role, status: m.organizations.status || 'active', reason: m.organizations.suspended_reason || '', limits: m.organizations.limits || {}, features: m.organizations.features || {} })).sort((a, b) => a.name.localeCompare(b.name));
      const iv = await Rest.get('invites', 'select=id,role,organizations(id,name)&email=eq.' + encodeURIComponent(email));
      this.invites = iv.filter(i => i.organizations).map(i => ({ id: i.id, role: i.role, orgId: i.organizations.id, name: i.organizations.name }));
      try { localStorage.setItem(this.cacheKey(), JSON.stringify(this.list)); } catch (e) { }
      await Ent.refresh();
    } catch (e) {
      if (!isNetErr(e)) console.error('Org.load', e); // fall back to the last known list rather than signing the person out
      try { this.list = JSON.parse(localStorage.getItem(this.cacheKey()) || '[]'); } catch (e2) { this.list = []; } this.invites = [];
    }
    return this.list;
  },
  remembered() { try { return localStorage.getItem('mt_org_' + (Auth.session ? Auth.session.user.id : '')); } catch (e) { return null; } },
  remember(id) { try { localStorage.setItem('mt_org_' + Auth.session.user.id, id); } catch (e) { } },
  /* The outlet to open automatically: the last one used, or the only one. null = show the chooser. */
  pick() { return this.list.find(o => o.id === this.remembered()) || (this.list.length === 1 ? this.list[0] : null); },
  /* the platform owner can open the Owner Console without belonging to any outlet */
  platformOutlet: { id: 'platform', name: 'Mediary Platform', slug: 'platform', role: 'owner', platform: true, status: 'active', limits: {}, features: {} },
  async create(name, slugText) { const o = await Rest.rpc('create_organization', { org_name: name, org_slug: slugText }); await this.load(); return this.list.find(x => x.id === o.id); },
  async accept(inviteId) { const id = await Rest.rpc('accept_invite', { invite: inviteId }); await this.load(); return this.list.find(x => x.id === id); }
};

/* ---------- permissions (the database enforces these too; this only shapes the interface) ---------- */
const Perm = {
  isPlatformAdmin() { return !!(Auth.session && Auth.session.profile && Auth.session.profile.is_platform_admin); },
  role() { return Org.current ? Org.current.role : 'owner'; },
  isOwner() { return this.role() === 'owner'; },
  canEdit() { return this.role() === 'owner' || this.role() === 'editor'; },   // review, publish, brand, Morning Pulse
  isContributor() { return this.role() === 'contributor'; },
  myId() { return Auth.session ? Auth.session.user.id : 'local'; },
  myName() { const s = Auth.session; return s ? ((s.profile && s.profile.display_name) || s.user.name || s.user.email) : 'You'; },
  /* contributors may only change their own stories while they are a draft or waiting for review */
  canTouch(s) { return this.canEdit() || (!!s && (!s.authorId || s.authorId === this.myId()) && ['draft', 'pending'].includes(s.status)); }
};

/* ---------- what the platform owner has allowed this outlet (tones, templates, Frontpage styles) and its limits ---------- */
const Ent = {
  f() { return (Org.current && Org.current.features) || {}; },
  tones() { const t = this.f().tones; return STUDIO_TONES.filter(x => !Array.isArray(t) || !t.length || t.includes(x.id)); },
  toneOk(id) { return this.tones().some(t => t.id === id); },
  familyOk(id) { const t = this.f().families; return !Array.isArray(t) || !t.length || t.includes(id); },
  layoutVisible(key) { const L = STUDIO.layouts[key], b = this.f().blocked_layouts; return !!L && this.familyOk(L.family) && !(Array.isArray(b) && b.includes(key)); },
  layoutOk(key) { return this.layoutVisible(key) && this.planLayoutOk(key); },   // v1.10: also part of the outlet's plan
  templateVisible(id) { const t = studioTemplate(id); return !!t && this.toneOk(t.tone) && this.layoutVisible(t.layout); },
  templateOk(id) { const t = studioTemplate(id); return !!t && this.toneOk(t.tone) && this.layoutOk(t.layout); },
  stylesVisible() { const t = this.f().frontpage_styles; return FRONTPAGE_STYLES.filter(x => !Array.isArray(t) || !t.length || t.includes(x.id)); },
  styles() { return this.stylesVisible().filter(x => this.planStyleOk('frontpage', x.id)); },
  limit(k) { const v = Org.current && Org.current.limits && Org.current.limits[k]; return v == null || v === '' ? null : +v; },
  restricted() { const f = this.f(); return ['tones', 'families', 'blocked_layouts', 'frontpage_styles'].some(k => Array.isArray(f[k]) && f[k].length); }
};
