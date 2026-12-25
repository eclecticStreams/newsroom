// Minimal in-memory stand-in for Supabase (auth + PostgREST + storage) used only for local testing. Mirrors schema v1.2 rules.
const crypto = require('crypto');
const http = require('http'), url = require('url');
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function make(port, opts = {}) {
  const S = { media: [], r2: {}, mediaErrors: [], plans: [], subs: {}, overrides: {}, exportLog: [], config: { storage_capacity_mb: 1024, media_provider: 'supabase', media_public_base: '' }, users: [], profiles: [], organizations: [], memberships: [], invites: [], stories: [], story_private: [], assignments: [], graphics: [], creative_items: [], audit: [], notes: {}, settings: [], objects: {}, recoveries: [], uploads: [], log: [], confirm: !!opts.confirm };
  const jwt = (u, exp) => `${b64({ alg: 'HS256' })}.${b64({ sub: u.id, email: u.email, exp })}.sig`;
  const session = u => { const exp = Math.floor(Date.now() / 1000) + 3600; return { access_token: jwt(u, exp), refresh_token: 'r_' + u.id, expires_in: 3600, expires_at: exp, user: { id: u.id, email: u.email, user_metadata: { display_name: u.name } } }; };
  const userFrom = req => { const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return null; try { const p = JSON.parse(Buffer.from(m[1].split('.')[1], 'base64url')); return S.users.find(u => u.id === p.sub) || null; } catch (e) { return null; } };
  const orgOk = (u, org) => { const o = S.organizations.find(x => x.id === org), pr = u && S.profiles.find(x => x.id === u.id); return !!o && (o.status || 'active') === 'active' && !(pr && pr.suspended); };
// 1.26.0 meme library (rules mirrored from migrate-1.25-to-1.26.sql; the real ones are checked by supabase/meme-selftest.sql)
function memeState() {
  if (!S.memeCats) { S.memeCats = ['Reactions', 'Sarcasm', 'Campus Life', 'Journalism and Newsroom', 'Nigerian Humour', 'Entertainment', 'Sports', 'Politics', 'Workplace', 'Business', 'Everyday Situations', 'Trending Topics'].map((name, i) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, sort: i + 1, active: true })); S.library = []; }
  return S;
}
const memeKey = id => id.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const isAdm = u => !!u && !!(S.profiles.find(x => x.id === u.id) || {}).is_platform_admin;
  const audit = (u, action, tt, tid, tn, detail) => S.audit.push({ id: S.audit.length + 1, at: new Date().toISOString(), actor: u.id, actor_email: u.email, action, target_type: tt, target_id: tid, target_name: tn, detail: detail || {} });
  const mem = (u, org) => orgOk(u, org) && !!u && S.memberships.some(m => m.org_id === org && m.user_id === u.id);
  const own = (u, org) => orgOk(u, org) && !!u && S.memberships.some(m => m.org_id === org && m.user_id === u.id && m.role === 'owner');
  const adm = own;
  const canEdit = (u, org) => orgOk(u, org) && !!u && S.memberships.some(m => m.org_id === org && m.user_id === u.id && ['owner', 'editor'].includes(m.role));
  const storyOpen = (u, row) => canEdit(u, row.org_id) || (mem(u, row.org_id) && row.author_id === u.id && ['draft', 'pending'].includes(row.status)); // write rule (old + new row)
  const storyRead = (u, row) => (row.status === 'published' && (!orgOf(row.org_id) || (orgOf(row.org_id).status || 'active') === 'active')) || canEdit(u, row.org_id) || (mem(u, row.org_id) && row.author_id === u.id);
  const privOpen = (u, row) => canEdit(u, row.org_id) || (mem(u, row.org_id) && (S.stories.find(x => x.org_id === row.org_id && x.id === row.story_id) || {}).author_id === u.id);
  const cell = (x, k) => x[k] == null ? null : x[k];
  const one = (x, k, v) => { // one PostgREST condition
    if (v.startsWith('eq.')) return String(x[k]) === v.slice(3);
    if (v.startsWith('neq.')) return String(x[k]) !== v.slice(4);
    if (v === 'is.null') return cell(x, k) === null;
    if (v === 'not.is.null') return cell(x, k) !== null;
    if (v.startsWith('in.(')) return v.slice(4, -1).split(',').includes(String(x[k]));
    return true;
  };
  const filt = (rows, q) => { let r = rows; for (const [k, v] of Object.entries(q)) {
    if (['select', 'order', 'on_conflict', 'limit', 'offset'].includes(k)) continue;
    if (k === 'or') { const conds = v.replace(/^\(|\)$/g, '').split(',').map(c => { const m = /^(\w+)\.(.+)$/.exec(c); return [m[1], m[2]]; }); r = r.filter(x => conds.some(([ck, cv]) => one(x, ck, cv))); continue; }
    for (const vv of [].concat(v)) r = r.filter(x => one(x, k, vv)); } return r; };
  // what the database lets the anonymous role read (mirrors the column grants in schema.sql)
  const ANON = {
    stories: 'org_id,id,headline,category,summary,body,photo_url,pub_date,source,url,byline,author_name,tags,seo_title,seo_description,frontpage_eligible,published_ms,status,link_mode,slug,created_ms,updated_ms'.split(','),
    organizations: 'id,name,slug,created_at,status'.split(','), settings: 'org_id,key,value,updated_ms'.split(',')
  };
  const sortRows = (r, order) => { if (!order) return r; const keys = order.split(',').map(o => { const [c, ...f] = o.split('.'); return [c, f.includes('desc') ? -1 : 1]; });
    return r.slice().sort((a, b) => { for (const [c, d] of keys) { const x = a[c], y = b[c]; if (x == y) continue; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : 1) * d; } return 0; }); };
  const orgOf = id => S.organizations.find(o => o.id === id);

  /* ---- plans (1.10.0): a small copy of the database rules, switched on with MOCK_PLANS=1 so older tests keep their unlimited outlets ---- */
  const PLANS_ON = process.env.MOCK_PLANS === '1' || opts.plans;
  if (PLANS_ON) {
    const seed = require('./fixtures/plans-seed.json'), all = { all: true };
    S.plans = [
      { id: 'free', name: 'Free', tagline: 'Explore Mediary', sort: 10, active: true, listed: true, price_monthly_kobo: 0, price_annual_kobo: 0, limits: { max_owned_outlets: 1, max_contributors: 1, max_stories_month: 10, max_exports_month: 5, storage_mb: 100, max_editions_month: 1 }, features: { brand_kit: 'basic', studio: true, frontpage: true, assignments: false, collaboration: false, support: 'standard' }, templates: seed.free },
      { id: 'starter', name: 'Starter', tagline: 'Run your newsroom', sort: 20, active: true, listed: true, price_monthly_kobo: 250000, price_annual_kobo: 2500000, limits: { max_owned_outlets: 1, max_contributors: 5, max_stories_month: 300, max_exports_month: 100, storage_mb: 500, max_editions_month: 5 }, features: { brand_kit: 'full', studio: true, frontpage: true, assignments: true, collaboration: true, support: 'standard' }, templates: seed.starter },
      { id: 'pro', name: 'Pro', tagline: 'Grow your publication', sort: 30, active: true, listed: true, price_monthly_kobo: 500000, price_annual_kobo: 5000000, limits: { max_owned_outlets: 3, max_contributors: 15, max_exports_month: 250, storage_mb: 2048 }, features: { brand_kit: 'full', studio: true, frontpage: true, assignments: true, collaboration: true, support: 'priority' }, templates: all },
      { id: 'founding', name: 'Founding (complimentary)', tagline: '', sort: 900, active: true, listed: false, price_monthly_kobo: 0, price_annual_kobo: 0, limits: {}, features: { brand_kit: 'full' }, templates: all }];
  }
  const monthStart = () => { const n = new Date(Date.now() + 3600000); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 1) - 3600000; };
  const planId = acct => { const b = S.subs[acct]; if (b && ['active', 'cancelled', 'past_due'].includes(b.status) && (!b.current_period_end || Date.now() <= Date.parse(b.current_period_end) + (b.grace_days == null ? 7 : b.grace_days) * 86400000)) return b.plan_id; return 'free'; };
  const normL = j => Object.fromEntries(Object.entries(j || {}).filter(([k, v]) => typeof v === 'number' && v >= 0));
  const acctEff = acct => { const p = S.plans.find(x => x.id === planId(acct)) || S.plans[0], ov = S.overrides[acct] || {}, b = S.subs[acct];
    return { plan_id: p.id, plan_name: p.name, sort: p.sort, status: b ? b.status : 'free', cycle: b && b.cycle, period_end: b && b.current_period_end || null, subscribed_plan: b && b.plan_id || null, limits: normL(Object.assign({}, p.limits, ov.limits)), features: Object.assign({}, p.features, ov.features), owned_outlets: S.organizations.filter(o => (o.owner_id || o.created_by) === acct).length }; };
  const orgEff = org => { const o = orgOf(org); if (!o) return null; const a = acctEff(o.owner_id || o.created_by), p = S.plans.find(x => x.id === a.plan_id);
    return { org, plan_id: a.plan_id, plan_name: a.plan_name, status: a.status, limits: normL(Object.assign({}, p.limits, (S.overrides[o.owner_id || o.created_by] || {}).limits, o.limits)), features: Object.assign({}, a.features, Object.fromEntries((S.featuresOff || []).map(k => [k, false]))), switched_off: S.featuresOff || [], templates: p.templates, org_features: o.features || {} }; };
  const mediaBytes = org => S.media.filter(m => m.org_id === org && (m.status === 'ready' || (m.status === 'pending' && Date.now() - m.created_ms < 3600000))).reduce((n, m) => n + m.size, 0);
  const orgUse = org => { const ms = monthStart(), os = mediaBytes(org);
    return { stories_month: S.stories.filter(x => x.org_id === org && x.created_srv >= ms).length, stories_total: S.stories.filter(x => x.org_id === org).length, exports_month: S.exportLog.filter(x => x.org_id === org && x.at >= ms).length,
      editions_month: new Set(S.graphics.filter(g => g.org_id === org && g.kind === 'frontpage' && g.created_srv >= ms).map(g => g.date_iso || g.id)).size, contributors: S.memberships.filter(x => x.org_id === org && x.role !== 'owner').length + S.invites.filter(x => x.org_id === org).length, graphics: S.graphics.filter(g => g.org_id === org).length, storage_bytes: os }; };
  const nextPlan = pid => { const cur = S.plans.find(x => x.id === pid); return S.plans.filter(x => x.active && x.listed && x.sort > (cur ? cur.sort : 0)).sort((a, b) => a.sort - b.sort)[0] || null; };
  const denyPlan = (pid, msg) => { const n = nextPlan(pid); return [400, { message: msg + (n ? ' Upgrade to ' + n.name + ' to continue.' : ' Ask the platform owner to raise this limit.'), hint: n ? 'upgrade:' + n.id : 'contact' }]; };
  const tplOk = (org, kind, ref) => { const e = orgEff(org), t = e.templates || {}; if (ref == null || ref === '') return true;
    if (kind === 'studio') { const lay = String(ref).replace(/-(dark|light|brand|ink)$/, ''); if (((e.org_features || {}).blocked_layouts || []).includes(lay)) return false; return !!t.all || (t.studio || []).includes(lay); }
    if (kind === 'individual') return !/^\d+$/.test(ref) || !!t.all || (t.news || []).includes(+ref);
    if (kind === 'frontpage') return !/^\d+$/.test(ref) || !!t.all || (t.frontpage || []).includes(+ref); return true; };
  const entFor = org => { const e = orgEff(org), n = nextPlan(e.plan_id); return Object.assign({}, e, { usage: orgUse(org), next_plan: n ? { id: n.id, name: n.name } : null }); };
  const server = http.createServer((req, res) => {
    const u = url.parse(req.url, true), q = u.query;
    const send = (code, body, type) => { res.writeHead(code, { 'Access-Control-Allow-Origin': '*', 'Content-Type': type || 'application/json' }); res.end(body == null ? '' : (Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body))); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey,authorization,content-type,prefer,x-upsert,x-client-info,cache-control', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,PATCH,OPTIONS' }); return res.end(); }
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const raw = Buffer.concat(chunks); let body = null; if (/json/.test(req.headers['content-type'] || '') && raw.length) body = JSON.parse(raw.toString());
      S.log.push(req.method + ' ' + u.pathname);
      // ---- stand-ins for Cloudflare R2 and for the /api/media function (1.11.0)
      let r2m = /^\/__r2\/(.+)$/.exec(u.pathname);
      if (r2m) { const key = decodeURIComponent(r2m[1]); if (req.method === 'PUT') { S.r2[key] = { buf: raw, type: req.headers['content-type'] }; return send(200, {}); } if (req.method === 'DELETE') { delete S.r2[key]; return send(204); } const o = S.r2[key]; if (!o) return send(404, {}); res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Length': o.buf.length, 'Content-Type': o.type || 'application/octet-stream' }); return res.end(req.method === 'HEAD' ? undefined : o.buf); }
      if (u.pathname === '/__seed_legacy' && req.method === 'POST') { const o = S.organizations.find(x => x.id === body.org); const buf = Buffer.from(body.b64, 'base64'); S.objects['photos/' + body.path] = { buf, type: body.mime }; S.media.push({ id: crypto.randomUUID(), org_id: body.org, provider: 'supabase', path: body.path, folder: '', name: '', mime: body.mime, size: buf.length, sha256: null, status: 'ready', uploaded_by: null, created_ms: body.old ? Date.now() - 2 * 86400000 : Date.now() }); return send(200, {}); }
      if (u.pathname === '/__api_media') {
        const meA = userFrom(req); if (!meA) return send(401, { message: 'Sign in first' }); if (body.op === 'status') return send(200, { r2: { configured: true } });
        const row = S.media.find(x => x.id === body.media_id && x.uploaded_by === meA.id);
        if (body.op === 'sign') { if (!row || row.provider !== 'r2') return send(404, { message: 'That upload was not registered' }); return send(200, { url: 'http://localhost:54321/__r2/' + encodeURIComponent(row.path).replace(/%2F/g, '/'), method: 'PUT', headers: { 'Content-Type': row.mime } }); }
        if (body.op === 'confirm') { if (!row || row.provider !== 'r2') return send(404, { message: 'That upload was not registered' }); const o = S.r2[row.path]; if (!o) return send(404, { message: 'The file did not arrive. Please try again.' }); if (o.buf.length > row.size) { delete S.r2[row.path]; return send(422, { message: 'The uploaded file is larger than declared, so it was removed.' }); } row.status = 'ready'; return send(200, { ok: true, provider: 'r2', path: row.path, base: S.config.media_public_base }); }
        if (body.op === 'migrate') { if (!isAdm(meA)) return send(403, { message: 'Not allowed' }); const todo = S.media.filter(x => x.provider === 'supabase' && x.status === 'ready').slice(0, body.batch || 10); let moved = 0, failed = []; for (const f of todo) { const o = S.objects['photos/' + f.path]; if (!o) { failed.push({ path: f.path, error: 'read 404' }); continue; } S.r2['mediary/outlets/' + f.path] = { buf: o.buf, type: f.mime }; f.legacy_path = f.path; f.path = 'mediary/outlets/' + f.path; f.provider = 'r2'; moved++; } return send(200, { moved, failed, remaining: S.media.filter(x => x.provider === 'supabase' && x.status === 'ready').length }); }
        if (body.op === 'delete') { let n = 0; for (const f of body.files || []) if (f.provider === 'r2' && /^mediary\/outlets\//.test(f.path)) { delete S.r2[f.path]; n++; } return send(200, { deleted: n }); }
        return send(400, { message: 'Unknown request' });
      }
      if (u.pathname === '/__seedmany' && req.method === 'POST') { const n = body.orgs || 0, now = Date.now();   // many outlets + owners, payments and activity rows, to test server-side paging
        for (let i = 1; i <= n; i++) { const id = 'seed-u' + i, oid = 'seed-o' + i, nn = String(i).padStart(3, '0'); S.profiles.push({ id, email: 'seed' + nn + '@bulk.test', display_name: 'Bulk Person ' + nn, created_at: new Date(now - (n - i) * 60000).toISOString(), suspended: i % 40 === 0 });
          S.organizations.push({ id: oid, name: 'Bulk Outlet ' + nn, slug: 'bulk-' + nn, status: i % 25 === 0 ? 'suspended' : 'active', created_at: new Date(now - (n - i) * 60000).toISOString(), owner_id: id, created_by: id, limits: {}, features: {} }); S.memberships.push({ org_id: oid, user_id: id, role: 'owner' }); }
        for (let i = 1; i <= (body.payments || 0); i++) S.payments.push({ id: 'seedpay' + i, account_id: 'seed-u1', email: 'seed' + String((i % (n || 1)) + 1).padStart(3, '0') + '@bulk.test', plan_id: 'starter', cycle: 'monthly', kind: 'new', amount_kobo: 250000, currency: 'NGN', status: i % 10 === 0 ? 'failed' : 'success', reference: 'BULK-' + String(i).padStart(4, '0'), receipt_no: 'MED-B' + String(i).padStart(4, '0'), created_at: new Date(now - (body.payments - i) * 1000).toISOString(), paid_at: new Date(now - (body.payments - i) * 1000).toISOString() });
        for (let i = 1; i <= (body.audit || 0); i++) S.audit.push({ id: 1000 + i, at: new Date(now - (body.audit - i) * 1000).toISOString(), actor: 'x', actor_email: 'owner@bulk.test', action: 'outlet.note', target_type: 'outlet', target_id: 'x', target_name: 'Audit target ' + String(i).padStart(3, '0'), detail: { summary: 'bulk' } });
        return send(200, { ok: true }); }
      if (u.pathname === '/__notify' && req.method === 'POST') { { const b = body; const pr = S.profiles.find(x => x.email === b.email); if (!pr) return send(404, { message: 'no such profile' }); S.notifs = S.notifs || []; S.notifs.push({ id: 'n' + (S.notifs.length + 1) + '-' + Date.now(), account_id: pr.id, kind: b.kind || 'x', title: b.title, body: b.body || '', link: b.link || null, created_at: new Date(Date.now() - (b.ago_min || 0) * 60000).toISOString(), read_at: null }); return send(200, { ok: true }); } }
      if (u.pathname === '/__state') return send(200, { reports: S.reports || [], occ: S.occ || [], bdays: S.bdays || {}, creative_items: S.creative_items, tickets: S.tickets || [], tracked: S.tracked || {}, supportCfg: S.supportCfg || {}, dueCalls: S.dueCalls || 0, pageCalls: S.pageCalls || 0, methods: S.methods || {}, retired: S.retired || [], notifs: S.notifs || [], deletedAccounts: S.deletedAccounts || [], payments: S.payments || [], plans: S.plans, subs: S.subs, overrides: S.overrides, exportLog: S.exportLog, media: S.media, r2: Object.keys(S.r2), mediaErrors: S.mediaErrors, config: S.config, audit: S.audit, users: S.users.length, profiles: S.profiles, organizations: S.organizations, memberships: S.memberships, invites: S.invites, stories: S.stories, story_private: S.story_private, assignments: S.assignments, graphics: S.graphics, settings: S.settings, objects: Object.keys(S.objects), recoveries: S.recoveries, uploads: S.uploads });
      let pm = /^\/storage\/v1\/object\/public\/(.+)$/.exec(u.pathname); if (pm) { const o = S.objects[pm[1]]; return o ? send(200, o.buf, o.type) : send(404, { message: 'not found' }); }
      if (!req.headers.apikey) return send(401, { message: 'No API key' });
      const path = u.pathname, me = userFrom(req);
      // ---- auth
      if (path === '/auth/v1/signup') {
        if (S.users.find(x => x.email === body.email)) return send(422, { msg: 'User already registered' });
        const user = { id: 'u' + (S.users.length + 1) + '-' + Math.random().toString(16).slice(2, 10), email: body.email, password: body.password, name: (body.data || {}).display_name };
        S.users.push(user); S.profiles.push({ id: user.id, email: user.email, display_name: user.name || user.email.split('@')[0], is_platform_admin: !S.profiles.length, created_at: new Date().toISOString() });
        return S.confirm ? send(200, { id: user.id, email: user.email }) : send(200, session(user));
      }
      if (path === '/auth/v1/token') {
        if (q.grant_type === 'password') { const x = S.users.find(v => v.email === body.email && v.password === body.password); return x ? send(200, session(x)) : send(400, { error_description: 'Invalid login credentials' }); }
        const x = S.users.find(v => 'r_' + v.id === body.refresh_token); return x ? send(200, session(x)) : send(400, { error_description: 'Invalid Refresh Token' });
      }
      if (path === '/auth/v1/logout') return send(204);
      if (path === '/auth/v1/recover') { S.recoveries.push(body.email); return send(200, {}); }
      if (path === '/auth/v1/user' && req.method === 'PUT') { if (!me) return send(401, { msg: 'no' }); me.password = body.password; return send(200, { id: me.id }); }
      // ---- storage (path = bucket/<org>/folder/hash.ext)
      let m = /^\/storage\/v1\/object\/(.+)$/.exec(path);
      if (m && req.method === 'POST') { const org = m[1].split('/')[1]; if (!mem(me, org) || !S.media.some(x => x.provider === 'supabase' && x.path === m[1].replace(/^photos\//, '') && x.uploaded_by === me.id && x.status !== 'deleted')) return send(403, { message: 'new row violates row-level security policy' }); S.objects[m[1]] = { buf: raw, type: req.headers['content-type'], cache: req.headers['cache-control'] || null }; S.uploads.push({ path: m[1], cache: req.headers['cache-control'] || null, size: raw.length, type: req.headers['content-type'] }); return send(200, { Key: m[1] }); }
      // ---- rpc
      m = /^\/rest\/v1\/rpc\/(\w+)$/.exec(path);
      if (m) {
        if (!me && m[1] !== 'billing_confirm_payment' && m[1] !== 'billing_save_method' && m[1] !== 'public_plans' && m[1] !== 'founding_public' && m[1] !== 'trial_public' && m[1] !== 'support_public' && m[1] !== 'track' && m[1] !== 'app_attribution' && m[1] !== 'report_story' && m[1] !== 'current_occasion') return send(401, { message: 'JWT required' }); const fn = m[1], bad = msg => send(400, { message: msg });
            if (fn === 'publish_due_stories') { const now = Date.now(); S.dueCalls = (S.dueCalls || 0) + 1; let n = 0; S.stories.forEach(x => { if (x.status === 'approved' && x.publish_at && new Date(x.publish_at).getTime() <= now) { x.status = 'published'; x.published_ms = new Date(x.publish_at).getTime(); x.publish_at = null; x.updated_ms = now; n++; } }); return send(200, n); }
          { const oc = require('./mock-occasions.js').handle(fn, body, me, S, isAdm); if (oc) return send(oc[0], oc[1]); }
          { const rr = require('./mock-reports.js').handle(fn, body, me, S, isAdm); if (rr) return send(rr[0], rr[1]); }
          { const fr = require('./mock-founding.js').handle(fn, body, me, S, isAdm); if (fr) return send(fr[0], fr[1]); }
          { const sr = require('./mock-support.js').handle(fn, body, me, S, isAdm); if (sr) return send(sr[0], sr[1]); }
          { const fo = require('./mock-offers.js').handle(fn, body, me, S, isAdm, planId); if (fo) return send(fo[0], fo[1]); }
          if (fn === 'public_plans') return send(200, S.plans.filter(x => x.active && x.listed).sort((a, b) => a.sort - b.sort).map(x => ({ id: x.id, name: x.name, tagline: x.tagline || '', currency: 'NGN', price_monthly_kobo: x.price_monthly_kobo || 0, price_annual_kobo: x.price_annual_kobo || 0, promo_monthly_kobo: x.promo_monthly_kobo == null ? null : x.promo_monthly_kobo, promo_annual_kobo: x.promo_annual_kobo == null ? null : x.promo_annual_kobo, promo_label: x.promo_label || null, limits: x.limits || {}, features: x.features || {}, templates: x.templates || {} })));
          /* notifications + account tools (1.13.0): a compact copy of migrate-1.12-to-1.13.sql; the real SQL is tested by notifications-selftest.sql */
          S.notifs = S.notifs || []; S.notifPrefs = S.notifPrefs || {};
          if (fn === 'my_notifications') { const mine = S.notifs.filter(x => x.account_id === me.id).sort((a, b) => b.created_at < a.created_at ? -1 : 1), pr = S.notifPrefs[me.id] || { email_reminders: true, email_activity: true };
            return send(200, { unread: mine.filter(x => !x.read_at).length, items: mine.slice(0, body.lim || 40).map(x => ({ id: x.id, kind: x.kind, title: x.title, body: x.body, link: x.link, created_at: x.created_at, read_at: x.read_at })), prefs: pr }); }
          if (fn === 'mark_notifications_read') { let k = 0; S.notifs.forEach(x => { if (x.account_id === me.id && !x.read_at && (!body.ids || body.ids.includes(x.id))) { x.read_at = new Date().toISOString(); k++; } }); return send(200, k); }
          if (fn === 'set_notification_prefs') { S.notifPrefs[me.id] = { email_reminders: body.reminders !== false, email_activity: body.activity !== false }; return send(204, ''); }
          if (fn === 'export_my_data') return send(200, { exported_at: new Date().toISOString(), note: 'A copy of the personal data Mediary holds about your account.', account: S.profiles.find(x => x.id === me.id) || { email: me.email }, outlets_owned: S.organizations.filter(o => o.owner_id === me.id || o.created_by === me.id).map(o => ({ outlet: o.name })), notifications: S.notifs.filter(x => x.account_id === me.id) });
          if (fn === 'delete_my_account') { const owned = S.organizations.filter(o => o.owner_id === me.id || o.created_by === me.id).length; if (owned) return bad('You own ' + owned + ' outlet(s). Outlets are never deleted automatically: ask the Mediary team to transfer or remove them first, then delete your account.');
            S.profiles = S.profiles.filter(x => x.id !== me.id); S.memberships = S.memberships.filter(x => x.user_id !== me.id); S.notifs = S.notifs.filter(x => x.account_id !== me.id); S.deletedAccounts = (S.deletedAccounts || []).concat(me.id); return send(200, { ok: true }); }
        {
          const base = prov => prov === 'r2' ? String(S.config.media_public_base || '').replace(/\/+$/, '') : null, outp = r => send(r[0], r[1]);
          if (fn === 'request_upload') {
            if (!mem(me, body.org)) return bad('Not allowed');
            const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' }[body.file_mime];
            if (!ext) return bad('That file type is not allowed. Use a JPEG, PNG, WebP, GIF or SVG image.'); if (!(body.file_size > 0)) return bad('The file is empty'); if (body.file_size > 10485760) return bad('Images must be smaller than 10 MB.');
            if (!/^[0-9a-f]{64}$/.test(body.file_sha || '')) return bad('The file fingerprint is not valid'); const f = String(body.file_folder || '').toLowerCase(); if (!['logos', 'news-images', 'graphics', 'frontpages', 'brand', 'stories'].includes(f)) return bad('Unknown upload folder');
            const ex = S.media.find(m => m.org_id === body.org && m.sha256 === body.file_sha && m.status !== 'deleted');
            if (ex) return send(200, { duplicate: ex.status === 'ready', resume: ex.status !== 'ready', id: ex.id, provider: ex.provider, path: ex.path, base: base(ex.provider) });
            if (PLANS_ON) { const e = orgEff(body.org), lim = e.limits.storage_mb, used = mediaBytes(body.org); if (lim != null && used + body.file_size > lim * 1048576) return outp(denyPlan(e.plan_id, `This outlet has used ${(used / 1048576).toFixed(1)} MB of the ${lim} MB storage included in your ${e.plan_name} plan.`)); }
            let prov = S.config.media_provider || 'supabase'; if (prov === 'r2' && !base('r2')) prov = 'supabase';
            const pth = prov === 'r2' ? `mediary/outlets/${body.org}/${f}/${body.file_sha}.${ext}` : `${body.org}/${f}/${body.file_sha}.${ext}`;
            const row = { id: crypto.randomUUID(), org_id: body.org, provider: prov, path: pth, folder: f, name: body.file_name, mime: body.file_mime, size: body.file_size, sha256: body.file_sha, status: 'pending', uploaded_by: me.id, created_ms: Date.now() }; S.media.push(row);
            return send(200, { duplicate: false, id: row.id, provider: prov, path: pth, base: base(prov) });
          }
          if (fn === 'confirm_upload') { const m = S.media.find(x => x.id === body.media_id && x.uploaded_by === me.id); if (!m) return bad('Upload not found'); if (m.status === 'pending') { if (m.provider === 'supabase') { const o = S.objects['photos/' + m.path]; if (!o) return bad('The file did not arrive. Please try again.'); m.size = o.buf.length; } m.status = 'ready'; } return send(200, { ok: true, provider: m.provider, path: m.path, base: base(m.provider) }); }
          if (fn === 'media_for_signing') { const m = S.media.find(x => x.id === body.media_id && x.uploaded_by === me.id && x.status !== 'deleted'); return send(200, m ? { provider: m.provider, path: m.path, mime: m.mime, size: m.size, status: m.status } : null); }
          if (fn === 'log_media_error') { S.mediaErrors.push({ org_id: body.org, provider: body.prov, message: body.msg, at: new Date().toISOString() }); return send(200, null); }
          if (fn.startsWith('platform_media_') || fn === 'platform_storage' || (fn === 'platform_set_config' && ['media_provider', 'media_public_base'].includes(body.cfg_key))) {
            if (!isAdm(me)) return bad('Not allowed');
            if (fn === 'platform_set_config') { if (body.cfg_key === 'media_provider' && body.cfg_value === 'r2' && !base('r2')) return bad('Set the public address for R2 files first'); if (body.cfg_key === 'media_public_base' && body.cfg_value && !/^https:\/\//.test(body.cfg_value)) return bad('The public address must start with https:// and contain no spaces'); S.config[body.cfg_key] = body.cfg_value; audit(me, 'config.set', 'config', body.cfg_key, body.cfg_key, { summary: body.cfg_key + ' set to ' + body.cfg_value }); return send(200, null); }
            if (fn === 'platform_media_to_move') { const t = S.media.filter(x => x.provider === 'supabase' && x.status === 'ready'); return send(200, { remaining: t.length, files: t.slice(0, body.batch || 20).map(x => ({ id: x.id, path: x.path, mime: x.mime, size: x.size })) }); }
            if (fn === 'platform_media_rewrite_urls') {
              if (S.media.some(x => x.provider === 'supabase' && x.status === 'ready')) return bad('some file(s) have not been moved to R2 yet'); if (!String(body.reason || '').trim()) return bad('Give a reason: it is recorded in the activity log');
              const np = base('r2') + '/mediary/outlets/', op = body.old_prefix; let st = 0, g = 0, se = 0; const rp = v => typeof v === 'string' ? v.split(op).join(np) : v;
              S.stories.forEach(x => { if ((x.photo_url || '').includes(op) || (x.body || '').includes(op)) { x.photo_url = rp(x.photo_url); x.body = rp(x.body); st++; } });
              S.graphics.forEach(x => { const t = JSON.stringify(x.record || {}); if ((x.thumb || '').includes(op) || t.includes(op)) { x.thumb = rp(x.thumb); x.record = JSON.parse(t.split(op).join(np)); g++; } });
              (S.settings || []).forEach(x => { const t = JSON.stringify(x.value); if (t.includes(op)) { x.value = JSON.parse(t.split(op).join(np)); se++; } });
              audit(me, 'media.rewrite', 'media', 'urls', 'Photo addresses', { summary: `Rewrote photo addresses to R2: ${st} stories, ${g} graphics, ${se} settings. Reason: ${body.reason}` }); return send(200, { stories: st, graphics: g, settings: se });
            }
            if (fn === 'platform_media_mark_moved') { let n = 0; S.media.forEach(x => { if (body.ids.includes(x.id) && x.provider === 'supabase') { x.legacy_path = x.path; x.path = 'mediary/outlets/' + x.path; x.provider = 'r2'; n++; } }); return send(200, n); }
            if (fn === 'platform_media_legacy') { const t = S.media.filter(x => x.legacy_path && !x.legacy_purged_at); return send(200, { remaining: t.length, files: t.slice(0, body.batch || 50).map(x => ({ id: x.id, legacy_path: x.legacy_path })) }); }
            if (fn === 'platform_media_legacy_done') { S.media.forEach(x => { if (body.ids.includes(x.id)) x.legacy_purged_at = new Date().toISOString(); }); return send(200, body.ids.length); }
            if (fn === 'platform_media_orphans') { const used = x => S.stories.some(s => s.org_id === x.org_id && ((s.photo_url || '').includes(x.path) || (s.body || '').includes(x.path))) || S.graphics.some(g => g.org_id === x.org_id && (((g.thumb || '').includes(x.path)) || JSON.stringify(g.record || {}).includes(x.path))) || (S.settings || []).some(z => z.org_id === x.org_id && JSON.stringify(z.value).includes(x.path)); const t = S.media.filter(x => x.status === 'ready' && Date.now() - x.created_ms > 86400000 && (!x.legacy_path || x.legacy_purged_at) && !used(x)); return send(200, { count: t.length, bytes: t.reduce((n, x) => n + x.size, 0), files: t.slice(0, 200).map(x => ({ id: x.id, org_id: x.org_id, provider: x.provider, path: x.path, size: x.size })) }); }
            if (fn === 'platform_media_delete') { if (!String(body.reason || '').trim()) return bad('Give a reason: it is recorded in the activity log'); const r = S.media.filter(x => body.ids.includes(x.id) && x.status === 'ready'); r.forEach(x => { x.status = 'deleted'; }); audit(me, 'media.delete', 'media', 'files', 'Unused files', { summary: `Deleted ${r.length} unused file(s). Reason: ${body.reason}` }); return send(200, r.map(x => ({ id: x.id, provider: x.provider, path: x.path }))); }
            if (fn === 'platform_storage') { const rd = S.media.filter(x => x.status === 'ready'), by = {}; rd.forEach(x => { by[x.provider] = by[x.provider] || { files: 0, bytes: 0 }; by[x.provider].files++; by[x.provider].bytes += x.size; });
              return send(200, { capacity_mb: S.config.storage_capacity_mb, total_bytes: rd.reduce((n, x) => n + x.size, 0), files: rd.length, uploaded_7d: 0, uploaded_30d: 0, by_provider: by, by_plan: {}, config: { provider: S.config.media_provider, base: S.config.media_public_base || '' }, to_move: S.media.filter(x => x.provider === 'supabase' && x.status === 'ready').length, legacy_to_purge: S.media.filter(x => x.legacy_path && !x.legacy_purged_at).length, outlets: S.organizations.map(o => ({ id: o.id, name: o.name, plan_id: PLANS_ON ? orgEff(o.id).plan_id : 'free', bytes: mediaBytes(o.id), limit_mb: PLANS_ON && orgEff(o.id).limits.storage_mb != null ? orgEff(o.id).limits.storage_mb : null })), largest: rd.slice().sort((a, b) => b.size - a.size).slice(0, 20).map(x => ({ name: x.name || x.path, bytes: x.size, at: new Date(x.created_ms).toISOString(), provider: x.provider, outlet: (S.organizations.find(o => o.id === x.org_id) || {}).name })), errors: S.mediaErrors.slice().reverse().slice(0, 20).map(e => ({ at: e.at, provider: e.provider, message: e.message, outlet: (S.organizations.find(o => o.id === e.org_id) || {}).name })) }); }
          }
        }
        if (PLANS_ON) {
          const out = r => send(r[0], r[1]);
          if (fn === 'my_entitlements') { const a = acctEff(me.id), n = nextPlan(a.plan_id); return send(200, { account: Object.assign({}, a, { next_plan: n ? { id: n.id, name: n.name } : null }), orgs: Object.fromEntries(S.memberships.filter(x => x.user_id === me.id && orgOk(me, x.org_id)).map(x => [x.org_id, entFor(x.org_id)])) }); }
          if (process.env.MOCK_BILLING === '1') {   /* billing (1.12.0): a compact copy of the rules in migrate-1.11-to-1.12.sql; the real SQL is tested by billing-selftest.sql */
            S.payments = S.payments || []; const SECRET = 'mock-billing-secret-0123456789abcdef', DAY = 86400000, pl = id => S.plans.find(x => x.id === id), price = (p, c) => c === 'annual' ? (p.promo_annual_kobo != null ? p.promo_annual_kobo : p.price_annual_kobo) : (p.promo_monthly_kobo != null ? p.promo_monthly_kobo : p.price_monthly_kobo);
            const shown = x => ({ id: x.id, reference: x.reference, plan_id: x.plan_id, plan_name: pl(x.plan_id).name, cycle: x.cycle, kind: x.kind, amount_kobo: x.amount_kobo, currency: x.currency, status: x.status, channel: x.channel || null, receipt_no: x.receipt_no || null, paid_at: x.paid_at || null, period_start: x.period_start || null, period_end: x.period_end || null, created_at: x.created_at, email: x.email, failure_reason: x.failure_reason || null, auto: !!x.auto, credit_kobo: x.credit_kobo || 0, list_kobo: x.list_kobo || null, founding_kobo: x.founding_kobo || 0, promo_kobo: x.promo_kobo || 0, promo_code: x.promo_code || null, reward_kobo: 0 });
            if (fn === 'my_billing') { const b = S.subs[me.id];
              return send(200, { trial: require('./mock-offers.js').trialInfo(S, me.id, planId), subscription: b ? { plan_id: b.plan_id, plan_name: pl(b.plan_id).name, cycle: b.cycle, status: b.status, source: b.source, period_end: b.current_period_end || null, grace_days: b.grace_days == null ? 7 : b.grace_days, cancelled_at: b.cancelled_at || null, pending_plan_id: b.pending_plan_id || null, pending_plan_name: b.pending_plan_id ? pl(b.pending_plan_id).name : null, pending_cycle: b.pending_cycle || null, complimentary: b.source === 'admin' && !b.current_period_end && b.status === 'active', auto_renew: !!(b.auto_renew && (S.methods || {})[me.id]), auto_failures: b.auto_failures || 0, method: (S.methods || {})[me.id] ? { brand: S.methods[me.id].brand, last4: S.methods[me.id].last4, exp_month: S.methods[me.id].exp_month, exp_year: S.methods[me.id].exp_year, bank: S.methods[me.id].bank } : null } : null,
                next_charge: (() => { const fe = S.fnd && S.fnd.enrol[me.id]; if (!b || b.source !== 'paystack') return null; const p = pl(b.pending_plan_id || b.plan_id), c = b.pending_cycle || b.cycle, pr = price(p, c); let fd = 0; if (fe && fe.status === 'active' && fe.discount_start && Date.now() < Date.parse(fe.discount_end)) fd = Math.floor(pr * fe.discount_pct / 100);
                return { plan_name: p.name, cycle: c, currency: 'NGN', list_kobo: c === 'annual' ? p.price_annual_kobo : p.price_monthly_kobo, price_kobo: pr, founding_kobo: fd, founding_pct: fd ? fe.discount_pct : 0, reward_kobo: 0, net_kobo: pr - fd, note: null }; })(),
                online_payment: true, payments: S.payments.filter(x => x.account_id === me.id).sort((a, c) => c.created_at.localeCompare(a.created_at)).map(shown) }); }
            const MINC = 10000;
            const credit = uid => { const b = S.subs[uid]; if (!b || b.source !== 'paystack' || !(Date.parse(b.current_period_end) > Date.now())) return 0; const ok = S.payments.filter(x => x.account_id === uid && x.status === 'success'); const anc = ok.filter(x => ['new', 'upgrade'].includes(x.kind)).map(x => Date.parse(x.paid_at)).reduce((m, v) => Math.max(m, v), -Infinity);
              return Math.floor(ok.filter(x => Date.parse(x.paid_at) >= anc && Date.parse(x.period_end) > Date.now()).reduce((n, x) => { const st = Date.parse(x.period_start), en = Date.parse(x.period_end); return n + (x.amount_kobo + (x.credit_kobo || 0)) * (en - Math.max(Date.now(), st)) / (en - st); }, 0)); };
            const quote = (uid, plan, cyc, promo) => { const p = pl(plan), b = S.subs[uid]; if (!['monthly', 'annual'].includes(cyc)) throw new Error('Choose monthly or annual'); if (!p || !p.active || !p.listed) throw new Error('That plan cannot be bought online');
              const pr = price(p, cyc); if (!(pr > 0)) throw new Error('That plan is free. To move to it, cancel your paid plan.'); if (b && b.source === 'admin' && !b.current_period_end && b.status === 'active') throw new Error('Your account has complimentary access set by the Mediary team, so there is nothing to pay. Contact us to change it.');
              const eff = pl(planId(uid)); let kind = 'new'; if (b && eff.id !== 'free' && b.source !== 'trial') { if (p.id === b.plan_id) kind = 'renewal'; else if (p.sort > eff.sort) kind = 'upgrade'; else if (b.current_period_end && Date.now() <= Date.parse(b.current_period_end) && ['active', 'cancelled'].includes(b.status)) kind = 'downgrade'; }
              const fe = S.fnd && S.fnd.enrol[uid]; let fd = 0; if (fe && fe.status === 'active' && kind !== 'downgrade' && fe.discount_start && Date.now() >= Date.parse(fe.discount_start) && Date.now() < Date.parse(fe.discount_end)) fd = Math.floor(pr * fe.discount_pct / 100);
              let pm = null; if (promo && String(promo).trim()) { if (kind !== 'new') throw new Error('Codes can only be used on your first payment'); if (fd > 0) throw new Error('A code cannot be combined with another discount on your account'); pm = require('./mock-offers.js').promoCheck(S, uid, promo, p, cyc, pr); }
              const pk = pm ? pm.kobo : 0; let cr = 0; if (kind === 'upgrade') cr = Math.min(credit(uid), Math.max(pr - fd - MINC, 0)); return { promo_kobo: pk, promo_id: pm ? pm.id : null, promo_code: pm ? pm.code : null, promo_label: pm ? pm.label : null, from_trial: !!(b && b.source === 'trial'), kind, plan_id: p.id, plan_name: p.name, cycle: cyc, currency: 'NGN', price_kobo: pr, list_kobo: cyc === 'annual' ? p.price_annual_kobo : p.price_monthly_kobo, founding_kobo: fd, founding_pct: fd ? (S.fnd.enrol[uid].discount_pct) : 0, reward_kobo: 0, reward_use: [], discount_note: null, credit_kobo: cr, charge_kobo: kind === 'downgrade' ? 0 : pr - fd - pk - cr, effective: kind === 'downgrade' ? b.current_period_end : null }; };
            if (fn === 'billing_quote') { try { return send(200, quote(me.id, body.plan, body.cyc, body.promo)); } catch (e) { return bad(e.message); } }
            if (fn === 'billing_start_checkout') { let q; try { q = quote(me.id, body.plan, body.cyc, body.promo); } catch (e) { return bad(e.message); } const p = pl(body.plan), b = S.subs[me.id];
              if (q.kind === 'downgrade') { Object.assign(b, { pending_plan_id: p.id, pending_cycle: body.cyc, status: 'active', cancelled_at: null }); return send(200, { scheduled: true, plan_id: p.id, plan_name: p.name, cycle: body.cyc, effective: b.current_period_end }); }
              const ref = 'MED-' + Math.random().toString(36).slice(2, 12).toUpperCase().padEnd(10, 'X'), py = { id: 'pay' + (S.payments.length + 1), account_id: me.id, email: me.email, plan_id: p.id, cycle: body.cyc, kind: q.kind, amount_kobo: q.charge_kobo, credit_kobo: q.credit_kobo, list_kobo: q.list_kobo, founding_kobo: q.founding_kobo, reward_kobo: 0, promo_id: q.promo_id, promo_kobo: q.promo_kobo || 0, promo_code: q.promo_code, save_card: body.auto_renew === true, currency: 'NGN', status: 'pending', reference: ref, created_at: new Date().toISOString() }; S.payments.push(py);
              return send(200, { scheduled: false, reference: ref, amount_kobo: q.charge_kobo, credit_kobo: q.credit_kobo, currency: 'NGN', email: me.email, plan_id: p.id, plan_name: p.name, cycle: body.cyc, kind: q.kind, auto_renew: body.auto_renew === true }); }
            if (fn === 'billing_set_auto_renew') { const b = S.subs[me.id]; S.methods = S.methods || {}; if (!b || b.source !== 'paystack') return bad('Automatic renewal is for plans you paid for online'); if (body.on_ && !S.methods[me.id]) return bad('There is no saved card yet. Tick "Renew automatically" the next time you pay by card.'); b.auto_renew = !!body.on_; b.auto_failures = 0; return send(200, { ok: true, auto_renew: !!body.on_ }); }
            if (fn === 'billing_remove_method') { S.methods = S.methods || {}; delete S.methods[me.id]; S.retired = (S.retired || []).concat('AUTH_' + me.id); const b = S.subs[me.id]; if (b) { b.auto_renew = false; b.auto_failures = 0; } return send(200, { ok: true }); }
            if (fn === 'billing_save_method') { if (body.secret !== SECRET) return bad('Not allowed'); const py = S.payments.find(x => x.reference === body.ref); S.methods = S.methods || {}; if (!py || py.status !== 'success' || !py.save_card || !body.reusable) return send(200, { ok: true, saved: false });
              S.methods[py.account_id] = { auth_code: body.auth_code, brand: body.brand, last4: body.last4, exp_month: body.exp_m, exp_year: body.exp_y, bank: body.bank_ }; S.subs[py.account_id].auto_renew = true; return send(200, { ok: true, saved: true }); }
            if (fn === 'billing_cancel') { const b = S.subs[me.id]; if (!b || planId(me.id) === 'free') return bad('There is no paid plan to cancel'); Object.assign(b, { status: 'cancelled', cancelled_at: new Date().toISOString(), pending_plan_id: null, pending_cycle: null }); return send(200, { ok: true, access_until: b.current_period_end }); }
            if (fn === 'billing_resume') { const b = S.subs[me.id]; if (!b) return bad('There is no subscription'); Object.assign(b, { status: 'active', cancelled_at: null, pending_plan_id: null, pending_cycle: null }); return send(200, { ok: true }); }
            if (fn === 'billing_confirm_payment') { if (body.secret !== SECRET) return bad('Not allowed'); const py = S.payments.find(x => x.reference === body.ref); if (!py) return send(200, { ok: false, status: 'unknown' });
              if (py.status === 'success') return send(200, { ok: true, status: 'success', duplicate: true, receipt_no: py.receipt_no, period_end: py.period_end });
              if (body.prov_status !== 'success') { py.status = body.prov_status === 'abandoned' ? 'abandoned' : 'failed'; return send(200, { ok: false, status: py.status }); }
              if (body.paid_kobo !== py.amount_kobo || body.cur !== py.currency) { py.status = 'review'; py.failure_reason = 'Paid ' + body.paid_kobo + ' but ' + py.amount_kobo + ' was expected'; return send(200, { ok: false, status: 'review' }); }
              const b = S.subs[py.account_id]; let base = Date.now(); if (py.kind === 'renewal' && b && (b.plan_id === py.plan_id || py.auto) && b.current_period_end && Date.parse(b.current_period_end) > base) base = Date.parse(b.current_period_end);
              const end = base + (py.cycle === 'annual' ? 365 : 30) * DAY; S.subs[py.account_id] = { plan_id: py.plan_id, cycle: py.cycle, status: 'active', source: 'paystack', current_period_end: new Date(end).toISOString(), grace_days: 7, auto_renew: b ? !!b.auto_renew : false };
              S.receiptN = (S.receiptN || 0) + 1; Object.assign(py, { status: 'success', channel: body.chan || null, paid_at: new Date().toISOString(), period_start: new Date(base).toISOString(), period_end: new Date(end).toISOString(), receipt_no: 'MED-' + String(S.receiptN).padStart(6, '0') }); require('./mock-offers.js').onPaid(S, py);
              return send(200, { ok: true, status: 'success', duplicate: false, receipt_no: py.receipt_no, plan_id: py.plan_id, period_end: py.period_end }); }
            if (fn === 'payment_manual_quote' || fn === 'payment_manual_record' || fn === 'payment_review_resolve') {   /* 1.17.0: a compact copy of the rules in migrate-1.16-to-1.17.sql; the real SQL is tested by transfer-selftest.sql */
              if (!isAdm(me)) return bad('Platform owner access only');
              const settle = (py, chan, when) => { const b = S.subs[py.account_id]; let base = Date.now(); if (py.kind === 'renewal' && b && b.plan_id === py.plan_id && b.current_period_end && Date.parse(b.current_period_end) > base) base = Date.parse(b.current_period_end);
                const end = base + (py.cycle === 'annual' ? 365 : 30) * DAY; S.subs[py.account_id] = { plan_id: py.plan_id, cycle: py.cycle, status: 'active', source: 'paystack', current_period_end: new Date(end).toISOString(), grace_days: 7, auto_renew: false };
                S.receiptN = (S.receiptN || 0) + 1; Object.assign(py, { status: 'success', channel: chan, paid_at: when || new Date().toISOString(), period_start: new Date(base).toISOString(), period_end: new Date(end).toISOString(), receipt_no: 'MED-' + String(S.receiptN).padStart(6, '0') }); require('./mock-offers.js').onPaid(S, py); };
              if (fn === 'payment_manual_quote') { if (!S.profiles.some(x => x.id === body.acct)) return bad('That account does not exist'); try { return send(200, Object.assign(quote(body.acct, body.plan, body.cyc), { email: (S.profiles.find(x => x.id === body.acct) || {}).email })); } catch (e) { return bad(e.message); } }
              if (fn === 'payment_manual_record') {
                const br = String(body.bank_ref || '').trim(), acc = S.profiles.find(x => x.id === body.acct); if (!acc) return bad('That account does not exist'); if (br.length < 4) return bad('Enter the bank reference or narration of the transfer (4 to 80 characters)'); if (!(body.received_kobo > 0)) return bad('Enter the amount received');
                if (S.payments.some(x => x.manual_ref && x.manual_ref.toLowerCase() === br.toLowerCase())) return bad('A transfer with that bank reference has already been recorded');
                let q; try { q = quote(body.acct, body.plan, body.cyc); } catch (e) { return bad(e.message); } if (q.kind === 'downgrade') return bad('That would be a downgrade. Downgrades are scheduled by the account holder from the Plan page, with nothing to pay.');
                if (body.received_kobo !== q.charge_kobo && String(body.reason || '').trim().length < 3) return bad('The amount received differs from the price (' + q.charge_kobo / 100 + ' NGN). Give a reason; it is recorded in the activity log.');
                const py = { id: 'pay' + (S.payments.length + 1), account_id: body.acct, email: acc.email, plan_id: body.plan, cycle: body.cyc, kind: q.kind, amount_kobo: body.received_kobo, credit_kobo: q.credit_kobo, list_kobo: q.list_kobo, founding_kobo: q.founding_kobo, reward_kobo: 0, currency: 'NGN', status: 'pending', reference: 'MED-BT' + Math.random().toString(36).slice(2, 12).toUpperCase().padEnd(10, 'X'), created_at: new Date().toISOString(), provider: 'bank_transfer', manual_ref: br, manual_note: body.note || body.reason || null };
                S.payments.push(py); settle(py, 'bank_transfer', body.received_at); audit(me, 'payment.manual', 'account', body.acct, acc.email, { summary: 'Bank transfer recorded: ' + pl(body.plan).name + ', bank reference ' + br + (body.reason ? ': ' + body.reason : '') });
                return send(200, { ok: true, reference: py.reference, receipt_no: py.receipt_no, period_end: py.period_end, plan_name: pl(body.plan).name, email: acc.email }); }
              if (fn === 'payment_review_resolve') { const py = S.payments.find(x => x.id === body.pid); if (String(body.reason || '').trim().length < 3) return bad('Give a reason; it is recorded in the activity log'); if (!py) return bad('That payment no longer exists'); if (py.status !== 'review') return bad('Only a payment that needs a check can be settled here');
                if (!body.accept) { py.status = 'failed'; py.failure_reason = 'Rejected by Mediary: ' + body.reason; audit(me, 'payment.reject', 'account', py.account_id, py.email, { summary: 'Payment held for review was rejected: ' + py.reference }); return send(200, { ok: true, status: 'failed' }); }
                settle(py, py.channel || 'review'); audit(me, 'payment.accept', 'account', py.account_id, py.email, { summary: 'Payment held for review was accepted: ' + py.reference }); return send(200, { ok: true, status: 'success', receipt_no: py.receipt_no }); }
            }
            if (fn === 'platform_payments_page') { if (!isAdm(me)) return bad('Platform owner access only'); const qq = String(body.q || '').toLowerCase(), f = body.flt || 'all', off = Math.max(0, body.off || 0), lim = Math.min(200, Math.max(1, body.lim || 25)); S.pageCalls = (S.pageCalls || 0) + 1;
              const L = S.payments.slice().reverse().filter(x => (f === 'all' || (f === 'paid' && x.status === 'success') || (f === 'failed' && ['failed', 'abandoned'].includes(x.status)) || (f === 'review' && x.status === 'review')) && (!qq || [x.email, x.reference, x.receipt_no, x.manual_ref].join(' ').toLowerCase().includes(qq)));
              return send(200, { total: L.length, rows: L.slice(off, off + lim).map(x => Object.assign(shown(x), { email: x.email, failure_reason: x.failure_reason || null, provider: x.provider || 'paystack', manual_ref: x.manual_ref || null, manual_note: x.manual_note || null })) }); }
            if (fn === 'platform_payments') { if (!isAdm(me)) return bad('Platform owner access only'); const ok = S.payments.filter(x => x.status === 'success');
              return send(200, { online_payment: true, totals: { revenue_month_kobo: ok.reduce((n, x) => n + x.amount_kobo, 0), revenue_total_kobo: ok.reduce((n, x) => n + x.amount_kobo, 0), success: ok.length, failed: S.payments.filter(x => ['failed', 'abandoned'].includes(x.status)).length, review: S.payments.filter(x => x.status === 'review').length, pending: S.payments.filter(x => x.status === 'pending').length }, rows: S.payments.slice().reverse().map(x => Object.assign(shown(x), { email: x.email, failure_reason: x.failure_reason || null, provider: x.provider || 'paystack', manual_ref: x.manual_ref || null, manual_note: x.manual_note || null })), events: [] }); }
          }
          if (fn === 'meme_library') { if (!mem(me, body.org)) return bad('Not allowed'); memeState(); const plan = orgEff(body.org).plan_id, act = S.memeCats.filter(c => c.active).sort((a, b) => a.sort - b.sort);
            return send(200, { categories: act.map(c => ({ id: c.id, name: c.name })), templates: S.library.filter(t => t.status === 'published' && act.some(c => c.id === t.category)).sort((a, b) => b.featured - a.featured).map(t => ({ id: t.id, title: t.title, category: t.category, thumb: t.thumb, featured: t.featured, version: t.version, allowed: !t.plans.length || t.plans.includes(plan) })) }); }
          if (fn === 'meme_template_use') { memeState(); if (!canEdit(me, body.org)) return bad('Only owners and editors can use library templates'); const t = S.library.find(x => x.id === body.tid && x.status === 'published'); if (!t) return bad('That template is no longer in the library');
            const e = orgEff(body.org); if (t.plans.length && !t.plans.includes(e.plan_id)) return out(denyPlan(e.plan_id, `That library template is not included in your ${e.plan_name} plan.`)); t.use_count++; return send(200, { id: t.id, title: t.title, version: t.version, scene: t.scene }); }
          if (fn === 'record_export') { if (!mem(me, body.org)) return bad('Not allowed'); const e = orgEff(body.org), n = Math.max(1, Math.min(20, body.n || 1));
            if ((S.featuresOff || []).includes(body.export_kind === 'individual' ? 'news_graphics' : body.export_kind)) return bad('This feature is switched off at the moment.');
            if (['meme', 'social'].includes(body.export_kind) && e.features[body.export_kind] === false) return out(denyPlan(e.plan_id, `That is not included in your ${e.plan_name} plan.`));
            if (['studio', 'frontpage', 'individual'].includes(body.export_kind) && !tplOk(body.org, body.export_kind, body.ref)) return out(denyPlan(e.plan_id, `That template is not included in your ${e.plan_name} plan, so it cannot be exported.`));
            const used = orgUse(body.org).exports_month, lim = e.limits.max_exports_month; if (lim != null && used + n > lim) return out(denyPlan(e.plan_id, `Your ${e.plan_name} plan allows ${lim} graphic exports a month for this outlet and ${used} have been used.`));
            for (let i = 0; i < n; i++) S.exportLog.push({ org_id: body.org, user_id: me.id, kind: body.export_kind, ref: body.ref, at: Date.now() }); return send(200, { used: used + n, limit: lim == null ? null : lim }); }
          if (fn === 'create_organization') { const a = acctEff(me.id), lim = a.limits.max_owned_outlets; if (lim != null && a.owned_outlets >= lim) return out(denyPlan(a.plan_id, `Your ${a.plan_name} plan includes ${lim} outlet${lim === 1 ? '' : 's'} that you own, and you already own ${a.owned_outlets}.`)); }
        }
        if (fn === 'touch_seen') { const pr = S.profiles.find(x => x.id === me.id); if (pr) pr.last_seen_at = new Date().toISOString(); return send(200, null); }
        if (fn.startsWith('platform_')) {
          if (!isAdm(me)) return bad('Platform owner access only');
          if (fn === 'platform_library' || fn.startsWith('platform_library_') || fn === 'platform_meme_category') {
            memeState(); const find = () => S.library.find(x => x.id === body.tid);
            if (fn === 'platform_library') return send(200, { categories: S.memeCats.slice().sort((a, b) => a.sort - b.sort), plans: ['free', 'starter', 'pro', 'founding'].map(id => ({ id, name: id[0].toUpperCase() + id.slice(1) })), templates: S.library.slice().reverse().map(({ scene, history, ...t }) => t) });
            if (fn === 'platform_library_get') { const t = find(); return t ? send(200, t) : bad('Template not found'); }
            if (fn === 'platform_library_save') { if (String(body.licence || '').trim().length < 3) return bad('Say where the artwork comes from (licence or source)');
              if (!body.tid) { const t = { id: 'lib' + (S.library.length + 1) + Date.now(), category: body.category, title: body.title.trim(), scene: body.scene, thumb: body.thumb, licence: body.licence.trim(), status: 'draft', featured: false, plans: [], version: 1, history: [], use_count: 0 }; S.library.push(t); return send(200, t.id); }
              const t = find(); if (!t) return bad('Template not found'); if (JSON.stringify(t.scene) !== JSON.stringify(body.scene)) { t.history.push({ version: t.version, scene: t.scene }); t.version++; }
              Object.assign(t, { category: body.category, title: body.title.trim(), scene: body.scene, thumb: body.thumb, licence: body.licence.trim() }); return send(200, t.id); }
            if (fn === 'platform_library_set') { const t = find(); if (!t) return bad('Template not found'); Object.assign(t, { status: body.new_status, featured: body.new_featured, plans: body.new_plans || [], title: body.new_title, category: body.new_category }); return send(200, null); }
            if (fn === 'platform_library_delete') { const t = find(); if (!t) return bad('Template not found'); if (t.use_count > 0) return bad('Outlets have used this template. Archive it instead.'); S.library.splice(S.library.indexOf(t), 1); return send(200, null); }
            if (S.memeCats.some(c => c.name.toLowerCase() === String(body.cname).trim().toLowerCase() && c.id !== body.cid)) return bad('There is already a category with that name');
            if (!body.cid) S.memeCats.push({ id: memeKey(body.cname), name: body.cname.trim(), sort: body.csort, active: body.cactive }); else Object.assign(S.memeCats.find(c => c.id === body.cid), { name: body.cname.trim(), sort: body.csort, active: body.cactive });
            return send(200, null);
          }
          if (fn === 'platform_video_status') return send(200, { secret_set: false, seen: null, queued: 0, working: 0, failed_week: 0, done_week: 0 });
          if (fn === 'platform_features') return send(200, { off: S.featuresOff || [], plans: (S.plans || []).map(p => ({ id: p.id, name: p.name, max_video_seconds: p.limits.max_video_seconds })) });
          if (fn === 'platform_set_feature') { S.featuresOff = (S.featuresOff || []).filter(k => k !== body.feature); if (!body.is_on) S.featuresOff.push(body.feature); return send(200, null); }
          if (fn === 'platform_set_video_limit') { const p = S.plans.find(x => x.id === body.plan); if (body.seconds == null) delete p.limits.max_video_seconds; else p.limits.max_video_seconds = body.seconds; return send(200, null); }
          const cnt = (a, f) => a.filter(f).length, outletRow = o => ({ id: o.id, name: o.name, slug: o.slug, status: o.status || 'active', suspended_reason: o.suspended_reason || null, created_at: o.created_at, limits: o.limits || {}, features: o.features || {}, note: S.notes[o.id] || '',
            owner_email: ((S.profiles.find(p => p.id === (S.memberships.find(m => m.org_id === o.id && m.role === 'owner') || {}).user_id)) || {}).email || null, plan_id: PLANS_ON ? orgEff(o.id).plan_id : null, plan_name: PLANS_ON ? orgEff(o.id).plan_name : null, eff_limits: PLANS_ON ? orgEff(o.id).limits : {}, usage: PLANS_ON ? orgUse(o.id) : {}, members: cnt(S.memberships, m => m.org_id === o.id),
            stories: cnt(S.stories, x => x.org_id === o.id), published: cnt(S.stories, x => x.org_id === o.id && x.status === 'published'), graphics: cnt(S.graphics, x => x.org_id === o.id), last_activity_ms: Math.max(0, ...S.stories.filter(x => x.org_id === o.id).map(x => x.updated_ms || 0)) || null });
          { const pgv = (L, b) => { const off = Math.max(0, b.off || 0), lim = Math.min(200, Math.max(1, b.lim || 25)); S.pageCalls = (S.pageCalls || 0) + 1; return { total: L.length, rows: L.slice(off, off + lim) }; }, has = (t, q) => !q || String(t).toLowerCase().includes(String(q).trim().toLowerCase());
            if (fn === 'platform_outlet_one') { const o = S.organizations.find(x => x.id === body.org); return send(200, o ? outletRow(o) : null); }
            if (fn === 'platform_outlets_page') { let L = S.organizations.map(outletRow).reverse().filter(x => (!body.st || x.status === body.st) && has(x.name + ' ' + x.slug + ' ' + (x.owner_email || ''), body.q));
              if (body.sort === 'stories') L.sort((a, b) => b.stories - a.stories); else if (body.sort === 'active') L.sort((a, b) => (b.last_activity_ms || 0) - (a.last_activity_ms || 0)); else if (body.sort === 'name') L.sort((a, b) => a.name.localeCompare(b.name)); return send(200, pgv(L, body)); }
            if (fn === 'platform_users_page') { const f = body.flt || '', L = S.profiles.map(p => ({ id: p.id, email: p.email, name: p.display_name, created_at: p.created_at, last_seen_at: p.last_seen_at || null, suspended: !!p.suspended, is_platform_admin: !!p.is_platform_admin, outlets: S.memberships.filter(m => m.user_id === p.id).map(m => ({ org_id: m.org_id, name: (orgOf(m.org_id) || {}).name, role: m.role })) })).reverse()
              .filter(p => (!f || (f === 'suspended' ? p.suspended : f === 'owners' ? p.is_platform_admin : !p.outlets.length)) && has((p.name || '') + ' ' + p.email + ' ' + p.outlets.map(o => o.name).join(' '), body.q)); return send(200, pgv(L, body)); }
            if (fn === 'platform_accounts_page') { const L = S.profiles.map(p => ({ id: p.id, email: p.email, name: p.display_name, created_at: p.created_at, suspended: !!p.suspended, account: acctEff(p.id), subscription: S.subs[p.id] || null, overrides: S.overrides[p.id] || null })).reverse().filter(x => has(x.email + ' ' + (x.name || ''), body.q)); return send(200, pgv(L, body)); }
            if (fn === 'platform_audit_page') { const L = S.audit.slice().reverse().filter(a => has((a.actor_email || '') + ' ' + a.action + ' ' + (a.target_name || '') + ' ' + JSON.stringify(a.detail || {}), body.q)); return send(200, pgv(L, body)); }
            if (fn === 'platform_overview_lists') { const all = S.organizations.map(outletRow).reverse(), near = [], idle = [];
              all.forEach(x => { if ([['max_stories', 'stories'], ['max_members', 'members'], ['max_graphics', 'graphics']].some(([k, f]) => x.limits && x.limits[k] && x[f] >= x.limits[k] * 0.9)) near.push(x); if (x.status === 'active' && (!x.last_activity_ms || Date.now() - x.last_activity_ms > 30 * 86400000) && Date.now() - Date.parse(x.created_at) > 7 * 86400000) idle.push(x); });
              const susp = all.filter(x => x.status === 'suspended'); return send(200, { top: all.slice().sort((a, b) => b.stories - a.stories).slice(0, 5), suspended: susp.slice(0, 20), idle: idle.slice(0, 20), near: near.slice(0, 20), suspended_n: susp.length, idle_n: idle.length, near_n: near.length }); } }
          if (fn === 'platform_overview') { const kinds = {}; S.graphics.forEach(g => kinds[g.kind] = (kinds[g.kind] || 0) + 1); const day = new Date().toISOString().slice(0, 10);
            return send(200, { outlets: S.organizations.length, suspended_outlets: cnt(S.organizations, o => o.status === 'suspended'), users: S.profiles.length, suspended_users: cnt(S.profiles, p => p.suspended), active_users_7d: cnt(S.profiles, p => p.last_seen_at), stories: S.stories.length, published: cnt(S.stories, x => x.status === 'published'), graphics: S.graphics.length, new_outlets_30d: S.organizations.length, new_users_30d: S.profiles.length, graphics_by_kind: kinds, signups: [{ day, users: S.profiles.length }] }); }
          if (fn === 'platform_outlets') return send(200, S.organizations.map(outletRow).reverse());
          if (fn === 'platform_outlet_members') return send(200, S.memberships.filter(m => m.org_id === body.org).map(m => { const p = S.profiles.find(x => x.id === m.user_id) || {}; return { user_id: m.user_id, email: p.email, name: p.display_name, role: m.role, suspended: !!p.suspended, last_seen_at: p.last_seen_at || null, joined: m.created_at }; }));
          if (fn === 'platform_users') return send(200, S.profiles.map(p => ({ id: p.id, email: p.email, name: p.display_name, created_at: p.created_at, last_seen_at: p.last_seen_at || null, suspended: !!p.suspended, is_platform_admin: !!p.is_platform_admin, outlets: S.memberships.filter(m => m.user_id === p.id).map(m => ({ org_id: m.org_id, name: (orgOf(m.org_id) || {}).name, role: m.role })) })));
          if (fn === 'platform_set_outlet') { const o = orgOf(body.org); if (!o) return bad('Outlet not found'); if (o.status !== body.new_status) audit(me, body.new_status === 'suspended' ? 'outlet.suspend' : 'outlet.restore', 'outlet', o.id, o.name, { reason: body.reason });
            if (JSON.stringify(o.limits || {}) !== JSON.stringify(body.new_limits || {})) audit(me, 'outlet.limits', 'outlet', o.id, o.name, { to: body.new_limits }); if (JSON.stringify(o.features || {}) !== JSON.stringify(body.new_features || {})) audit(me, 'outlet.features', 'outlet', o.id, o.name, { to: body.new_features });
            o.status = body.new_status; o.suspended_reason = body.new_status === 'suspended' ? body.reason || null : null; o.limits = body.new_limits || {}; o.features = body.new_features || {}; S.notes[o.id] = body.new_note || ''; return send(200, null); }
          if (fn === 'platform_set_user') { const p = S.profiles.find(x => x.id === body.target); if (!p) return bad('Person not found'); if (p.id === me.id) return bad('You cannot suspend your own account'); if (p.is_platform_admin) return bad('Remove platform-owner access first, then suspend'); p.suspended = !!body.new_suspended; audit(me, p.suspended ? 'user.suspend' : 'user.restore', 'user', p.id, p.email); return send(200, null); }
          if (fn === 'platform_set_admin') { const p = S.profiles.find(x => x.id === body.target); if (!p) return bad('Person not found'); if (!body.make_admin && p.id === me.id) return bad('You cannot remove your own owner access'); p.is_platform_admin = !!body.make_admin; audit(me, body.make_admin ? 'owner.grant' : 'owner.revoke', 'user', p.id, p.email); return send(200, null); }
          if (fn === 'platform_plans') return send(200, S.plans.slice().sort((a, b) => a.sort - b.sort).map(p => Object.assign({}, p, { subscribers: Object.values(S.subs).filter(b => b.plan_id === p.id).length })));
          if (fn === 'platform_save_plan') { const P = body.plan; if (!/^[a-z0-9_-]{2,30}$/.test(P.id || '')) return bad('Plan id: 2 to 30 lowercase letters, numbers, - or _'); if (P.id === 'free' && P.active === false) return bad('The Free plan cannot be deactivated');
            const old = S.plans.find(x => x.id === P.id), nw = Object.assign({ active: true, listed: true, limits: {}, features: {}, templates: {} }, P, { limits: normL(P.limits) }); if (old) Object.assign(old, nw); else S.plans.push(nw);
            audit(me, old ? 'plan.update' : 'plan.create', 'plan', P.id, nw.name, { summary: body.reason || 'no reason given', reason: body.reason }); return send(200, null); }
          if (fn === 'platform_accounts') return send(200, S.profiles.map(p => ({ id: p.id, email: p.email, name: p.display_name, created_at: p.created_at, suspended: !!p.suspended, account: acctEff(p.id), subscription: S.subs[p.id] || null, overrides: S.overrides[p.id] || null })));
          if (fn === 'platform_set_account') { if (!String(body.reason || '').trim()) return bad('Give a reason: it is recorded in the activity log'); if (!S.plans.some(x => x.id === body.new_plan)) return bad('Unknown plan');
            if (body.new_plan === 'free' && ['free', 'active'].includes(body.new_status)) delete S.subs[body.target]; else S.subs[body.target] = { account_id: body.target, plan_id: body.new_plan, cycle: body.new_cycle, status: body.new_status === 'free' ? 'active' : body.new_status, current_period_end: body.new_period_end, grace_days: body.new_grace == null ? 7 : body.new_grace };
            if (Object.keys(body.new_limits || {}).length || Object.keys(body.new_features || {}).length) S.overrides[body.target] = { limits: body.new_limits || {}, features: body.new_features || {} }; else delete S.overrides[body.target];
            audit(me, 'account.plan', 'account', body.target, (S.profiles.find(x => x.id === body.target) || {}).email, { summary: 'Plan change. Reason: ' + body.reason, reason: body.reason }); return send(200, null); }
          if (fn === 'platform_usage') { const ms = monthStart(); return send(200, { accounts: S.profiles.length, owners: new Set(S.organizations.map(o => o.owner_id || o.created_by)).size, outlets: S.organizations.length, by_plan: S.profiles.reduce((m, p) => { const k = planId(p.id); m[k] = (m[k] || 0) + 1; return m; }, {}), stories_month: S.stories.filter(x => x.created_srv >= ms).length, exports_month: S.exportLog.filter(x => x.at >= ms).length, editions_month: 0, contributors: S.memberships.filter(x => x.role !== 'owner').length, expiring: [], outlets_usage: S.organizations.map(o => ({ id: o.id, name: o.name, plan_id: orgEff(o.id).plan_id, limits: orgEff(o.id).limits, usage: orgUse(o.id) })) }); }
          if (fn === 'platform_storage') return send(200, { capacity_mb: S.config.storage_capacity_mb, total_bytes: Object.values(S.objects).reduce((n, o) => n + (o.buf ? o.buf.length : 0), 0), files: Object.keys(S.objects).length, uploaded_7d: 0, uploaded_30d: 0, outlets: S.organizations.map(o => ({ id: o.id, name: o.name, plan_id: orgEff(o.id).plan_id, bytes: orgUse(o.id).storage_bytes, limit_mb: orgEff(o.id).limits.storage_mb == null ? null : orgEff(o.id).limits.storage_mb })), largest: [] });
          if (fn === 'platform_set_config') { S.config[body.cfg_key] = body.cfg_value; audit(me, 'config.set', 'config', body.cfg_key, body.cfg_key, { summary: body.cfg_key + ' set to ' + body.cfg_value }); return send(200, null); }
          if (fn === 'platform_audit_log') return send(200, S.audit.slice().reverse());
        }
        if (fn === 'respond_assignment') {
          if (!mem(me, body.org)) return bad('Sign in to this outlet first'); const a = S.assignments.find(x => x.org_id === body.org && x.id === body.aid); if (!a) return bad('Assignment not found');
          const ed = canEdit(me, body.org);
          if (!['open', 'accepted', 'declined', 'submitted', 'done', 'cancelled'].includes(body.new_status)) return bad('Unknown status');
          if (!ed) {
            if (a.assignee_id && a.assignee_id !== me.id) return bad('This assignment belongs to someone else'); if (!['accepted', 'declined', 'submitted'].includes(body.new_status)) return bad('Writers can accept, decline or submit an assignment');
            if (['done', 'cancelled'].includes(a.status)) return bad('This assignment is already closed');
            const st = body.story && S.stories.find(x => x.org_id === body.org && x.id === body.story); if (st && st.author_id !== me.id) return bad('You can only link your own story');
            if (!a.assignee_id) { a.assignee_id = me.id; a.assignee_name = (S.profiles.find(p => p.id === me.id) || {}).display_name; }
          }
          a.status = body.new_status; if (body.note != null) a.response_note = body.note; if (body.story) a.story_id = body.story; a.updated_ms = Date.now(); return send(200, a);
        }
        if (fn === 'create_organization') {
          const slug = String(body.org_slug).toLowerCase().replace(/[^a-z0-9-]+/g, '-'); if (S.organizations.some(o => o.slug === slug)) return bad('That outlet address is already taken');
          const o = { id: 'o' + (S.organizations.length + 1) + '-' + Math.random().toString(16).slice(2, 8), name: body.org_name, slug, created_by: me.id, created_at: new Date().toISOString() };
          S.organizations.push(o); S.memberships.push({ org_id: o.id, user_id: me.id, role: 'owner', created_at: new Date().toISOString() }); return send(200, o);
        }
        if (fn === 'set_member_role') {
          if (!own(me, body.org)) return bad('Only the outlet owner can change roles'); const t = S.memberships.find(x => x.org_id === body.org && x.user_id === body.target);
          if (t.role === 'owner' && body.new_role !== 'owner' && S.memberships.filter(x => x.org_id === body.org && x.role === 'owner').length <= 1) return bad('An outlet needs at least one owner'); t.role = body.new_role; return send(200, null);
        }
        if (fn === 'remove_member') {
          if (!(own(me, body.org) || body.target === me.id)) return bad('Only the outlet owner can remove people'); const t = S.memberships.find(x => x.org_id === body.org && x.user_id === body.target);
          if (t.role === 'owner' && S.memberships.filter(x => x.org_id === body.org && x.role === 'owner').length <= 1) return bad('An outlet needs at least one owner');
          S.memberships = S.memberships.filter(x => x !== t); return send(200, null);
        }
        if (fn === 'accept_invite') {
          const i = S.invites.find(x => x.id === body.invite && x.email === me.email.toLowerCase()); if (!i) return bad('Invite not found for your email address');
          S.memberships.push({ org_id: i.org_id, user_id: me.id, role: i.role, created_at: new Date().toISOString() }); S.invites = S.invites.filter(x => x !== i); return send(200, JSON.stringify(i.org_id));
        }
        return send(404, { message: 'no such function' });
      }
      m = /^\/rest\/v1\/(\w+)$/.exec(path); if (!m || !S[m[1]] || !Array.isArray(S[m[1]])) return send(404, { message: 'unknown' });
      const t = m[1]; let rows = S[t];
      const anonOk = t === 'stories' || t === 'settings' || t === 'organizations'; if (!me && !anonOk) return send(401, { message: 'JWT required' });
      const key = t === 'settings' ? ['org_id', 'key'] : t === 'story_private' ? ['org_id', 'story_id'] : (t === 'stories' || t === 'graphics' || t === 'assignments' || t === 'creative_items') ? ['org_id', 'id'] : ['id'];
      if (req.method === 'GET') {
        let r = rows;
        if (t === 'profiles') r = rows.filter(x => me && (x.id === me.id || S.memberships.some(a => a.user_id === me.id && S.memberships.some(b => b.org_id === a.org_id && b.user_id === x.id))));
        else if (t === 'plans') r = rows.filter(x => isAdm(me) || (x.active && x.listed));
        else if (t === 'organizations') r = rows;
        else if (t === 'memberships') r = rows.filter(x => me && (x.user_id === me.id || mem(me, x.org_id)));
        else if (t === 'invites') r = rows.filter(x => me && (canEdit(me, x.org_id) || x.email === me.email.toLowerCase()));
        else if (t === 'stories') r = rows.filter(x => storyRead(me, x));
        else if (t === 'story_private') r = rows.filter(x => me && privOpen(me, x));
        else if (t === 'settings') r = rows.filter(x => x.key === 'brand' || mem(me, x.org_id));
        else if (t === 'assignments') r = rows.filter(x => me && (canEdit(me, x.org_id) || (mem(me, x.org_id) && (x.assignee_id === me.id || x.assignee_id == null))));
        else if (t === 'creative_items') r = rows.filter(x => me && canEdit(me, x.org_id) && (x.shared || x.created_by === me.id || own(me, x.org_id)));
        else r = rows.filter(x => mem(me, x.org_id));
        if (!me && ANON[t]) { // column grants: select=* or any non-granted column is refused for anon
          const cols = (q.select || '*').split(','), used = [...cols, ...Object.keys(q).filter(k => !['select', 'order', 'limit', 'offset', 'or'].includes(k))];
          const bad = used.filter(c => c === '*' || !ANON[t].includes(c)); if (bad.length) return send(401, { message: 'permission denied for table ' + t, code: '42501' });
        }
        r = filt(r, q); if (q.order) r = sortRows(r, q.order.replace(/\.nullslast/g, ''));
        if (q.offset) r = r.slice(+q.offset); if (q.limit) r = r.slice(0, +q.limit);
        if (!me && ANON[t] && q.select) { const cols = q.select.split(','); r = r.map(x => Object.fromEntries(cols.map(c => [c, x[c] === undefined ? null : x[c]]))); }
        if (q.order && /created_at\.asc/.test(q.order)) r = r.slice().sort((a, b) => a.created_at < b.created_at ? -1 : 1);
        if ((t === 'memberships' || t === 'invites') && /organizations\(/.test(q.select || '')) r = r.map(x => Object.assign({}, x, { organizations: orgOf(x.org_id) }));
        return send(200, r);
      }
      if (!me) return send(401, { message: 'JWT required' });
      if (req.method === 'POST' && body && !Array.isArray(body)) body = [body];
      const rls = row => send(403, { message: 'new row violates row-level security policy for table "' + t + '"' });
      if (req.method === 'POST') {
        if (PLANS_ON && t === 'invites') { for (const row of body) { const e = orgEff(row.org_id); if (!e) continue; if (row.role === 'editor' && e.features.collaboration === false) { const r = denyPlan(e.plan_id, 'The Editor role (collaboration) is not included in your plan.'); return send(r[0], r[1]); } const lim = e.limits.max_contributors; if (row.role !== 'owner' && lim != null && orgUse(row.org_id).contributors >= lim) { const r = denyPlan(e.plan_id, `Your ${e.plan_name} plan allows ${lim} contributor${lim === 1 ? '' : 's'} per outlet and this outlet has ${orgUse(row.org_id).contributors} (including invitations).`); return send(r[0], r[1]); } } }
        if (PLANS_ON && (t === 'stories' || t === 'graphics')) { for (const row of body) { if (rows.some(x => key.every(k => x[k] === row[k]))) continue; const e = orgEff(row.org_id); if (!e) continue; let r = null;
          if (t === 'stories') { const lim = e.limits.max_stories_month; if (lim != null && orgUse(row.org_id).stories_month >= lim) r = denyPlan(e.plan_id, `Your ${e.plan_name} plan allows ${lim} stories a month for this outlet and ${orgUse(row.org_id).stories_month} have been created this month.`); row.created_srv = Date.now(); }
          else { const ref = row.kind === 'studio' ? (row.record && row.record.cfg || {}).templateId : String(row.style_id); if (['studio', 'frontpage', 'individual'].includes(row.kind) && !tplOk(row.org_id, row.kind, ref)) r = denyPlan(e.plan_id, `That template is not included in your ${e.plan_name} plan.`); row.created_srv = Date.now(); }
          if (r) return send(r[0], r[1]); } }
        if (t === 'invites') { for (const row of body) { if (row.invited_by !== me.id || !(own(me, row.org_id) || (canEdit(me, row.org_id) && row.role === 'contributor'))) return rls(); if (S.invites.some(x => x.org_id === row.org_id && x.email === row.email)) return send(409, { message: 'duplicate key' }); S.invites.push(Object.assign({ id: 'i' + Math.random().toString(16).slice(2, 8), created_at: new Date().toISOString() }, row)); } return send(201, null); }
        if (!['stories', 'story_private', 'graphics', 'settings', 'assignments', 'creative_items'].includes(t)) return rls();
        for (const row of body) {
          const i = rows.findIndex(x => key.every(k => x[k] === row[k]));
          if (t === 'stories') { const okNew = canEdit(me, row.org_id) || (mem(me, row.org_id) && row.author_id === me.id && ['draft', 'pending'].includes(row.status)); if (!okNew || (i >= 0 && !storyOpen(me, rows[i]))) return rls(); }
          else if (t === 'story_private') { if (!privOpen(me, row)) return rls(); }
          else if (t === 'settings') { if (!canEdit(me, row.org_id)) return rls(); }
          else if (t === 'assignments') { if (!canEdit(me, row.org_id)) return rls(); if (row.assignee_id && !S.memberships.some(x => x.org_id === row.org_id && x.user_id === row.assignee_id)) return send(400, { message: 'That person is not a member of this outlet' }); }
          else if (t === 'creative_items') { if (!canEdit(me, row.org_id)) return rls(); const old = rows[i]; if (old && !(old.shared || old.created_by === me.id || own(me, row.org_id))) return rls(); row.created_by = old ? old.created_by : me.id; }
          else if (t === 'graphics') { if (!mem(me, row.org_id) || (i >= 0 && !canEdit(me, row.org_id))) return rls(); }
          if (i >= 0) { if (rows[i].created_srv) row.created_srv = rows[i].created_srv; rows[i] = row; } else { if (t === 'stories' && rows.some(x => x.org_id === row.org_id && x.slug && x.slug === row.slug)) return send(409, { message: 'duplicate slug' }); rows.push(row); }
        }
        return send(201, null);
      }
      if (req.method === 'DELETE') {
        const hit = filt(rows, q); const allowed = x => t === 'invites' ? (own(me, x.org_id) || (canEdit(me, x.org_id) && x.role === 'contributor') || x.email === me.email.toLowerCase()) : t === 'stories' ? storyOpen(me, x) : t === 'graphics' ? (canEdit(me, x.org_id) || x.created_by === me.id) : t === 'settings' ? canEdit(me, x.org_id) : t === 'assignments' ? canEdit(me, x.org_id) : t === 'creative_items' ? canEdit(me, x.org_id) && (x.created_by === me.id || own(me, x.org_id)) : false;
        if (t === 'stories') { const gone = hit.filter(allowed); S.story_private = S.story_private.filter(p => !gone.some(g => g.org_id === p.org_id && g.id === p.story_id)); }
        S[t] = rows.filter(x => !(hit.includes(x) && allowed(x))); return send(204);
      }
      if (req.method === 'PATCH') {
        const hit = filt(rows, q); if (!body) return send(400, { message: 'no body' });
        const patch = Array.isArray(body) ? body[0] : body;
        if (t === 'profiles') { const ok = ['display_name', 'bio', 'beat', 'default_byline']; if (Object.keys(patch).some(k => !ok.includes(k))) return send(403, { message: 'permission denied for table profiles' }); if (S.noProfileCols && Object.keys(patch).some(k => k !== 'display_name')) return send(400, { code: 'PGRST204', message: "Could not find the 'bio' column of 'profiles' in the schema cache" });
          hit.forEach(x => { if (x.id !== me.id) return; Object.assign(x, patch); }); return send(204); }
        if (t === 'assignments') { if (!hit.every(x => canEdit(me, x.org_id))) return rls(); if (patch.assignee_id && hit.some(x => !S.memberships.some(mm => mm.org_id === x.org_id && mm.user_id === patch.assignee_id))) return send(400, { message: 'That person is not a member of this outlet' }); hit.forEach(x => Object.assign(x, patch)); return send(204); }
        return send(405, { message: 'no' });
      }
      send(405, { message: 'no' });
    });
  });
  return { S, listen: () => new Promise(r => server.listen(port, r)), close: () => server.close() };
}
module.exports = { make };
if (require.main === module) { const s = make(54321); s.listen().then(() => console.log('mock up')); }
