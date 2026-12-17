'use strict';
/* Mediary storage service (one Vercel function). The browser never holds R2 secrets:
     GET  ?op=status                      is R2 set up on this server?
     POST {op:'sign',    media_id}        a short-lived upload link for a file the person already registered (quota + type were checked by the database)
     POST {op:'confirm', media_id}        checks the uploaded file really arrived and is not bigger than declared, then marks it ready
     POST {op:'migrate', batch}           (platform owner) copies existing Supabase photos to R2
     POST {op:'delete',  files:[...]}     (platform owner) removes unused R2 files
   Every call carries the person's own sign-in token and asks the database, so nothing here can be done by someone who is not allowed to. */
const { R2 } = require('../lib/r2');
const MAX = 10 * 1024 * 1024;

function makeHandler(deps) {
  const D = Object.assign({ fetch: (...a) => fetch(...a), env: process.env, now: () => new Date() }, deps || {});
  const cfg = () => ({ url: (D.env.SUPABASE_URL || require('../lib/site-data').cfg().url).replace(/\/+$/, ''), key: D.env.SUPABASE_PUBLISHABLE_KEY || require('../lib/site-data').cfg().key });
  async function rpc(name, args, jwt) {
    const c = cfg(), r = await D.fetch(c.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: c.key, Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { }
    if (!r.ok) { const er = new Error((j && j.message) || 'Request refused'); er.status = r.status; throw er; }
    return j;
  }
  const url = (m, key, extra) => R2.url(D.env, m, key, Object.assign({ now: D.now() }, extra));
  return async function handler(req, res) {
    const out = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
    try {
      const q = req.query || {}, body = req.body && typeof req.body === 'object' ? req.body : {};
      if (req.method === 'GET') return q.op === 'status' ? out(200, { r2: { configured: R2.configured(D.env) } }) : out(404, { message: 'Not found' });
      if (req.method !== 'POST') return out(405, { message: 'Method not allowed' });
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return out(401, { message: 'Sign in first' });
      const jwt = m[1];
      if (!R2.configured(D.env)) return out(503, { message: 'R2 storage is not set up on this server yet' });
      if (body.op === 'sign' || body.op === 'confirm') {
        const f = await rpc('media_for_signing', { media_id: body.media_id }, jwt);
        if (!f || f.provider !== 'r2') return out(404, { message: 'That upload was not registered' });
        if (body.op === 'sign') { if (f.status !== 'pending') return out(409, { message: 'That upload is already complete' }); return out(200, { url: url('PUT', f.path), method: 'PUT', headers: { 'Content-Type': f.mime } }); }
        const h = await D.fetch(url('HEAD', f.path), { method: 'HEAD' });
        if (h.status === 404) return out(404, { message: 'The file did not arrive. Please try again.' });
        if (!h.ok) return out(502, { message: 'Could not check the uploaded file' });
        const size = +h.headers.get('content-length');
        if (!(size > 0) || size > MAX || size > f.size) { await D.fetch(url('DELETE', f.path), { method: 'DELETE' }); return out(422, { message: 'The uploaded file is larger than declared, so it was removed.' }); }
        return out(200, await rpc('confirm_upload', { media_id: body.media_id }, jwt));
      }
      if (body.op === 'migrate') {
        const todo = await rpc('platform_media_to_move', { batch: Math.min(Math.max(+body.batch || 10, 1), 20) }, jwt), moved = [], failed = [], c = cfg();
        for (const f of todo.files) {
          try {
            const src = await D.fetch(c.url + '/storage/v1/object/public/photos/' + f.path.split('/').map(encodeURIComponent).join('/'));
            if (!src.ok) throw new Error('read ' + src.status);
            const buf = Buffer.from(await src.arrayBuffer()), put = await D.fetch(url('PUT', 'mediary/outlets/' + f.path), { method: 'PUT', headers: { 'Content-Type': f.mime }, body: buf });
            if (!put.ok) throw new Error('write ' + put.status); moved.push(f.id);
          } catch (e) { failed.push({ path: f.path, error: e.message }); }
        }
        if (moved.length) await rpc('platform_media_mark_moved', { ids: moved }, jwt);
        return out(200, { moved: moved.length, failed, remaining: todo.remaining - moved.length });
      }
      if (body.op === 'delete') {
        await rpc('platform_storage', {}, jwt);   // refuses anyone who is not a platform owner
        let n = 0; for (const f of (body.files || []).slice(0, 200)) { if (f.provider === 'r2' && /^mediary\/outlets\//.test(f.path || '')) { const r = await D.fetch(url('DELETE', f.path), { method: 'DELETE' }); if (r.ok || r.status === 404) n++; } }
        return out(200, { deleted: n });
      }
      return out(400, { message: 'Unknown request' });
    } catch (e) { return out(e.status === 401 || e.status === 403 ? e.status : 500, { message: e.message || 'Server error' }); }
  };
}
module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
