'use strict';
/* Private video files and the render queue (1.30.0). Video lives in its own PRIVATE R2 bucket (R2_PRIVATE_BUCKET);
   the browser and the worker only ever get short-lived links to single files. Storage keys stay on this server.
     GET  ?op=status                                  is private video storage set up?
     POST {op:'sign'|'confirm'|'download', file_id}   with the person's sign-in token
     POST {op:'claim'|'progress'|'done'|'fail'|'cleanup'}  from the render worker, with the render secret
   The database decides who may do what, including whether the render secret is right. */
const { R2 } = require('../lib/r2');

function makeHandler(deps) {
  const D = Object.assign({ fetch: (...a) => fetch(...a), env: process.env, now: () => new Date() }, deps || {});
  const cfg = () => ({ url: (D.env.SUPABASE_URL || require('../lib/site-data').cfg().url).replace(/\/+$/, ''), key: D.env.SUPABASE_PUBLISHABLE_KEY || require('../lib/site-data').cfg().key });
  async function rpc(name, args, jwt) {
    const c = cfg(), headers = { apikey: c.key, 'Content-Type': 'application/json' }; if (jwt) headers.Authorization = 'Bearer ' + jwt;
    const r = await D.fetch(c.url + '/rest/v1/rpc/' + name, { method: 'POST', headers, body: JSON.stringify(args) });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { }
    if (!r.ok) { const er = new Error((j && j.message) || 'Request refused'); er.status = r.status; throw er; }
    return j;
  }
  const ready = () => R2.configured(D.env) && !!D.env.R2_PRIVATE_BUCKET && D.env.R2_PRIVATE_BUCKET !== D.env.R2_BUCKET;
  const link = (method, path, expires, query) => R2.url(Object.assign({}, D.env, { R2_BUCKET: D.env.R2_PRIVATE_BUCKET }), method, path, { now: D.now(), expires, query });
  const head = async path => { const h = await D.fetch(link('HEAD', path), { method: 'HEAD' }); return h.ok ? +h.headers.get('content-length') : 0; };

  async function worker(body, secret) {
    if (body.op === 'claim') {
      const job = await rpc('render_claim', { secret }); if (!job) return { job: null };
      const get = f => ({ mime: f.mime, url: link('GET', f.path, 3600) });
      return { job: job.job, lease: job.lease, spec: job.spec, max_seconds: job.max_seconds, input: get(job.input),
        files: Object.fromEntries(Object.entries(job.files || {}).map(([id, f]) => [id, get(f)])), output: link('PUT', job.output, 3600) };
    }
    if (body.op === 'progress') return { ok: await rpc('render_progress', { secret, job: body.job, ticket: body.lease, percent: Math.round(+body.percent || 0) }) };
    if (body.op === 'fail') return { ok: await rpc('render_fail', { secret, job: body.job, ticket: body.lease, message: String(body.message || '').slice(0, 300) }) };
    if (body.op === 'done') {
      const path = await rpc('render_output', { secret, job: body.job, ticket: body.lease }); if (!path) return { ok: false };
      const size = await head(path); if (!size) { const e = new Error('The finished video did not arrive'); e.status = 409; throw e; }
      return { ok: await rpc('render_finish', { secret, job: body.job, ticket: body.lease, out_size: size }) };
    }
    const list = await rpc('video_purge_list', { secret }) || [], gone = [];
    for (const f of list) { const r = await D.fetch(link('DELETE', f.path), { method: 'DELETE' }); if (r.ok || r.status === 404) gone.push(f.id); }
    if (gone.length) await rpc('video_purged', { secret, ids: gone });
    return { removed: gone.length };
  }

  return async function handler(req, res) {
    const out = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
    try {
      const q = req.query || {}, body = req.body && typeof req.body === 'object' ? req.body : {};
      if (req.method === 'GET') return q.op === 'status' ? out(200, { configured: ready() }) : out(404, { message: 'Not found' });
      if (req.method !== 'POST') return out(405, { message: 'Method not allowed' });
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return out(401, { message: 'Sign in first' });
      if (!ready()) return out(503, { message: 'Private video storage is not set up on this server yet' });
      if (['claim', 'progress', 'done', 'fail', 'cleanup'].includes(body.op)) return out(200, await worker(body, m[1]));
      if (!['sign', 'confirm', 'download'].includes(body.op)) return out(400, { message: 'Unknown request' });
      const f = await rpc('video_for_signing', { file_id: body.file_id }, m[1]);
      if (!f) return out(404, { message: 'That file is not available' });
      if (body.op === 'download') return f.status === 'ready' ? out(200, { url: link('GET', f.path, 600, { 'response-content-disposition': 'attachment; filename="' + (f.mime === 'video/mp4' ? 'video.mp4' : 'file') + '"' }) }) : out(409, { message: 'That file is not ready' });
      if (f.status !== 'pending') return out(409, { message: 'That upload is already complete' });
      if (body.op === 'sign') return out(200, { url: link('PUT', f.path, 900), method: 'PUT', headers: { 'Content-Type': f.mime } });
      const size = await head(f.path);
      if (!size) return out(404, { message: 'The file did not arrive. Please try again.' });
      if (size > f.size) { await D.fetch(link('DELETE', f.path), { method: 'DELETE' }); return out(422, { message: 'The uploaded file is larger than declared, so it was removed.' }); }
      await rpc('video_confirm', { file_id: body.file_id, real_size: size }, m[1]);
      return out(200, { ok: true });
    } catch (e) { return out(e.status && e.status < 500 ? e.status : 500, { message: e.status && e.status < 500 ? e.message : 'The video service could not do that just now.' }); }
  };
}
module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
