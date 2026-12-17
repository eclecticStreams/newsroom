// Minimal in-memory stand-in for Supabase (auth + PostgREST + storage) used only for local testing. Mirrors schema v1.2 rules.
const http = require('http'), url = require('url');
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function make(port, opts = {}) {
  const S = { plans: [], subs: {}, overrides: {}, exportLog: [], config: { storage_capacity_mb: 1024 }, users: [], profiles: [], organizations: [], memberships: [], invites: [], stories: [], story_private: [], assignments: [], graphics: [], audit: [], notes: {}, settings: [], objects: {}, recoveries: [], uploads: [], log: [], confirm: !!opts.confirm };
  const jwt = (u, exp) => `${b64({ alg: 'HS256' })}.${b64({ sub: u.id, email: u.email, exp })}.sig`;
  const session = u => { const exp = Math.floor(Date.now() / 1000) + 3600; return { access_token: jwt(u, exp), refresh_token: 'r_' + u.id, expires_in: 3600, expires_at: exp, user: { id: u.id, email: u.email, user_metadata: { display_name: u.name } } }; };
  const userFrom = req => { const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return null; try { const p = JSON.parse(Buffer.from(m[1].split('.')[1], 'base64url')); return S.users.find(u => u.id === p.sub) || null; } catch (e) { return null; } };
  const orgOk = (u, org) => { const o = S.organizations.find(x => x.id === org), pr = u && S.profiles.find(x => x.id === u.id); return !!o && (o.status || 'active') === 'active' && !(pr && pr.suspended); };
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
    return { org, plan_id: a.plan_id, plan_name: a.plan_name, status: a.status, limits: normL(Object.assign({}, p.limits, (S.overrides[o.owner_id || o.created_by] || {}).limits, o.limits)), features: a.features, templates: p.templates, org_features: o.features || {} }; };
  const orgUse = org => { const ms = monthStart(), os = Object.keys(S.objects).filter(k => k.split('/')[1] === org).reduce((n, k) => n + (S.objects[k].buf ? S.objects[k].buf.length : 0), 0);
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
      if (u.pathname === '/__state') return send(200, { plans: S.plans, subs: S.subs, overrides: S.overrides, exportLog: S.exportLog, audit: S.audit, users: S.users.length, profiles: S.profiles, organizations: S.organizations, memberships: S.memberships, invites: S.invites, stories: S.stories, story_private: S.story_private, assignments: S.assignments, graphics: S.graphics, settings: S.settings, objects: Object.keys(S.objects), recoveries: S.recoveries, uploads: S.uploads });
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
      if (m && req.method === 'POST') { const org = m[1].split('/')[1]; if (!mem(me, org)) return send(403, { message: 'new row violates row-level security policy' }); S.objects[m[1]] = { buf: raw, type: req.headers['content-type'], cache: req.headers['cache-control'] || null }; S.uploads.push({ path: m[1], cache: req.headers['cache-control'] || null, size: raw.length, type: req.headers['content-type'] }); return send(200, { Key: m[1] }); }
      // ---- rpc
      m = /^\/rest\/v1\/rpc\/(\w+)$/.exec(path);
      if (m) {
        if (!me) return send(401, { message: 'JWT required' }); const fn = m[1], bad = msg => send(400, { message: msg });
        if (PLANS_ON) {
          const out = r => send(r[0], r[1]);
          if (fn === 'my_entitlements') { const a = acctEff(me.id), n = nextPlan(a.plan_id); return send(200, { account: Object.assign({}, a, { next_plan: n ? { id: n.id, name: n.name } : null }), orgs: Object.fromEntries(S.memberships.filter(x => x.user_id === me.id && orgOk(me, x.org_id)).map(x => [x.org_id, entFor(x.org_id)])) }); }
          if (fn === 'record_export') { if (!mem(me, body.org)) return bad('Not allowed'); const e = orgEff(body.org), n = Math.max(1, Math.min(20, body.n || 1));
            if (['studio', 'frontpage', 'individual'].includes(body.export_kind) && !tplOk(body.org, body.export_kind, body.ref)) return out(denyPlan(e.plan_id, `That template is not included in your ${e.plan_name} plan, so it cannot be exported.`));
            const used = orgUse(body.org).exports_month, lim = e.limits.max_exports_month; if (lim != null && used + n > lim) return out(denyPlan(e.plan_id, `Your ${e.plan_name} plan allows ${lim} graphic exports a month for this outlet and ${used} have been used.`));
            for (let i = 0; i < n; i++) S.exportLog.push({ org_id: body.org, user_id: me.id, kind: body.export_kind, ref: body.ref, at: Date.now() }); return send(200, { used: used + n, limit: lim == null ? null : lim }); }
          if (fn === 'create_organization') { const a = acctEff(me.id), lim = a.limits.max_owned_outlets; if (lim != null && a.owned_outlets >= lim) return out(denyPlan(a.plan_id, `Your ${a.plan_name} plan includes ${lim} outlet${lim === 1 ? '' : 's'} that you own, and you already own ${a.owned_outlets}.`)); }
        }
        if (fn === 'touch_seen') { const pr = S.profiles.find(x => x.id === me.id); if (pr) pr.last_seen_at = new Date().toISOString(); return send(200, null); }
        if (fn.startsWith('platform_')) {
          if (!isAdm(me)) return bad('Platform owner access only');
          const cnt = (a, f) => a.filter(f).length, outletRow = o => ({ id: o.id, name: o.name, slug: o.slug, status: o.status || 'active', suspended_reason: o.suspended_reason || null, created_at: o.created_at, limits: o.limits || {}, features: o.features || {}, note: S.notes[o.id] || '',
            owner_email: ((S.profiles.find(p => p.id === (S.memberships.find(m => m.org_id === o.id && m.role === 'owner') || {}).user_id)) || {}).email || null, plan_id: PLANS_ON ? orgEff(o.id).plan_id : null, plan_name: PLANS_ON ? orgEff(o.id).plan_name : null, eff_limits: PLANS_ON ? orgEff(o.id).limits : {}, usage: PLANS_ON ? orgUse(o.id) : {}, members: cnt(S.memberships, m => m.org_id === o.id),
            stories: cnt(S.stories, x => x.org_id === o.id), published: cnt(S.stories, x => x.org_id === o.id && x.status === 'published'), graphics: cnt(S.graphics, x => x.org_id === o.id), last_activity_ms: Math.max(0, ...S.stories.filter(x => x.org_id === o.id).map(x => x.updated_ms || 0)) || null });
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
      const key = t === 'settings' ? ['org_id', 'key'] : t === 'story_private' ? ['org_id', 'story_id'] : (t === 'stories' || t === 'graphics' || t === 'assignments') ? ['org_id', 'id'] : ['id'];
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
        if (!['stories', 'story_private', 'graphics', 'settings', 'assignments'].includes(t)) return rls();
        for (const row of body) {
          const i = rows.findIndex(x => key.every(k => x[k] === row[k]));
          if (t === 'stories') { const okNew = canEdit(me, row.org_id) || (mem(me, row.org_id) && row.author_id === me.id && ['draft', 'pending'].includes(row.status)); if (!okNew || (i >= 0 && !storyOpen(me, rows[i]))) return rls(); }
          else if (t === 'story_private') { if (!privOpen(me, row)) return rls(); }
          else if (t === 'settings') { if (!canEdit(me, row.org_id)) return rls(); }
          else if (t === 'assignments') { if (!canEdit(me, row.org_id)) return rls(); if (row.assignee_id && !S.memberships.some(x => x.org_id === row.org_id && x.user_id === row.assignee_id)) return send(400, { message: 'That person is not a member of this outlet' }); }
          else if (t === 'graphics') { if (!mem(me, row.org_id) || (i >= 0 && !canEdit(me, row.org_id))) return rls(); }
          if (i >= 0) { if (rows[i].created_srv) row.created_srv = rows[i].created_srv; rows[i] = row; } else { if (t === 'stories' && rows.some(x => x.org_id === row.org_id && x.slug && x.slug === row.slug)) return send(409, { message: 'duplicate slug' }); rows.push(row); }
        }
        return send(201, null);
      }
      if (req.method === 'DELETE') {
        const hit = filt(rows, q); const allowed = x => t === 'invites' ? (own(me, x.org_id) || (canEdit(me, x.org_id) && x.role === 'contributor') || x.email === me.email.toLowerCase()) : t === 'stories' ? storyOpen(me, x) : t === 'graphics' ? (canEdit(me, x.org_id) || x.created_by === me.id) : t === 'settings' ? canEdit(me, x.org_id) : t === 'assignments' ? canEdit(me, x.org_id) : false;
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
