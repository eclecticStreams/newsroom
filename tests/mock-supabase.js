// Minimal in-memory stand-in for Supabase (auth + PostgREST + storage) used only for local testing. Mirrors schema v1.2 rules.
const http = require('http'), url = require('url');
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function make(port, opts = {}) {
  const S = { users: [], profiles: [], organizations: [], memberships: [], invites: [], stories: [], story_private: [], graphics: [], settings: [], objects: {}, recoveries: [], uploads: [], log: [], confirm: !!opts.confirm };
  const jwt = (u, exp) => `${b64({ alg: 'HS256' })}.${b64({ sub: u.id, email: u.email, exp })}.sig`;
  const session = u => { const exp = Math.floor(Date.now() / 1000) + 3600; return { access_token: jwt(u, exp), refresh_token: 'r_' + u.id, expires_in: 3600, expires_at: exp, user: { id: u.id, email: u.email, user_metadata: { display_name: u.name } } }; };
  const userFrom = req => { const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return null; try { const p = JSON.parse(Buffer.from(m[1].split('.')[1], 'base64url')); return S.users.find(u => u.id === p.sub) || null; } catch (e) { return null; } };
  const mem = (u, org) => !!u && S.memberships.some(m => m.org_id === org && m.user_id === u.id);
  const own = (u, org) => !!u && S.memberships.some(m => m.org_id === org && m.user_id === u.id && m.role === 'owner');
  const adm = own;
  const canEdit = (u, org) => !!u && S.memberships.some(m => m.org_id === org && m.user_id === u.id && ['owner', 'editor'].includes(m.role));
  const storyOpen = (u, row) => canEdit(u, row.org_id) || (mem(u, row.org_id) && row.author_id === u.id && ['draft', 'pending'].includes(row.status)); // write rule (old + new row)
  const storyRead = (u, row) => row.status === 'published' || canEdit(u, row.org_id) || (mem(u, row.org_id) && row.author_id === u.id);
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
    organizations: 'id,name,slug,created_at'.split(','), settings: 'org_id,key,value,updated_ms'.split(',')
  };
  const sortRows = (r, order) => { if (!order) return r; const keys = order.split(',').map(o => { const [c, ...f] = o.split('.'); return [c, f.includes('desc') ? -1 : 1]; });
    return r.slice().sort((a, b) => { for (const [c, d] of keys) { const x = a[c], y = b[c]; if (x == y) continue; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : 1) * d; } return 0; }); };
  const orgOf = id => S.organizations.find(o => o.id === id);
  const server = http.createServer((req, res) => {
    const u = url.parse(req.url, true), q = u.query;
    const send = (code, body, type) => { res.writeHead(code, { 'Access-Control-Allow-Origin': '*', 'Content-Type': type || 'application/json' }); res.end(body == null ? '' : (Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body))); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey,authorization,content-type,prefer,x-upsert,x-client-info,cache-control', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,PATCH,OPTIONS' }); return res.end(); }
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const raw = Buffer.concat(chunks); let body = null; if (/json/.test(req.headers['content-type'] || '') && raw.length) body = JSON.parse(raw.toString());
      S.log.push(req.method + ' ' + u.pathname);
      if (u.pathname === '/__state') return send(200, { users: S.users.length, profiles: S.profiles, organizations: S.organizations, memberships: S.memberships, invites: S.invites, stories: S.stories, story_private: S.story_private, story_private: S.story_private, graphics: S.graphics, settings: S.settings, objects: Object.keys(S.objects), recoveries: S.recoveries, uploads: S.uploads });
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
      const key = t === 'settings' ? ['org_id', 'key'] : t === 'story_private' ? ['org_id', 'story_id'] : (t === 'stories' || t === 'graphics') ? ['org_id', 'id'] : ['id'];
      if (req.method === 'GET') {
        let r = rows;
        if (t === 'profiles') r = rows.filter(x => me && (x.id === me.id || S.memberships.some(a => a.user_id === me.id && S.memberships.some(b => b.org_id === a.org_id && b.user_id === x.id))));
        else if (t === 'organizations') r = rows;
        else if (t === 'memberships') r = rows.filter(x => me && (x.user_id === me.id || mem(me, x.org_id)));
        else if (t === 'invites') r = rows.filter(x => me && (canEdit(me, x.org_id) || x.email === me.email.toLowerCase()));
        else if (t === 'stories') r = rows.filter(x => storyRead(me, x));
        else if (t === 'story_private') r = rows.filter(x => me && privOpen(me, x));
        else if (t === 'settings') r = rows.filter(x => x.key === 'brand' || mem(me, x.org_id));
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
        if (t === 'invites') { for (const row of body) { if (row.invited_by !== me.id || !(own(me, row.org_id) || (canEdit(me, row.org_id) && row.role === 'contributor'))) return rls(); if (S.invites.some(x => x.org_id === row.org_id && x.email === row.email)) return send(409, { message: 'duplicate key' }); S.invites.push(Object.assign({ id: 'i' + Math.random().toString(16).slice(2, 8), created_at: new Date().toISOString() }, row)); } return send(201, null); }
        if (!['stories', 'story_private', 'graphics', 'settings'].includes(t)) return rls();
        for (const row of body) {
          const i = rows.findIndex(x => key.every(k => x[k] === row[k]));
          if (t === 'stories') { const okNew = canEdit(me, row.org_id) || (mem(me, row.org_id) && row.author_id === me.id && ['draft', 'pending'].includes(row.status)); if (!okNew || (i >= 0 && !storyOpen(me, rows[i]))) return rls(); }
          else if (t === 'story_private') { if (!privOpen(me, row)) return rls(); }
          else if (t === 'settings') { if (!canEdit(me, row.org_id)) return rls(); }
          else if (t === 'graphics') { if (!mem(me, row.org_id) || (i >= 0 && !canEdit(me, row.org_id))) return rls(); }
          if (i >= 0) rows[i] = row; else { if (t === 'stories' && rows.some(x => x.org_id === row.org_id && x.slug && x.slug === row.slug)) return send(409, { message: 'duplicate slug' }); rows.push(row); }
        }
        return send(201, null);
      }
      if (req.method === 'DELETE') {
        const hit = filt(rows, q); const allowed = x => t === 'invites' ? (own(me, x.org_id) || (canEdit(me, x.org_id) && x.role === 'contributor') || x.email === me.email.toLowerCase()) : t === 'stories' ? storyOpen(me, x) : t === 'graphics' ? (canEdit(me, x.org_id) || x.created_by === me.id) : t === 'settings' ? canEdit(me, x.org_id) : false;
        if (t === 'stories') { const gone = hit.filter(allowed); S.story_private = S.story_private.filter(p => !gone.some(g => g.org_id === p.org_id && g.id === p.story_id)); }
        S[t] = rows.filter(x => !(hit.includes(x) && allowed(x))); return send(204);
      }
      send(405, { message: 'no' });
    });
  });
  return { S, listen: () => new Promise(r => server.listen(port, r)), close: () => server.close() };
}
module.exports = { make };
if (require.main === module) { const s = make(54321); s.listen().then(() => console.log('mock up')); }
