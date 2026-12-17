// Storage service tests: request signing is checked against AWS's published example, then the handler is run with a fake network.
const assert = require('assert'), { presign } = require('../lib/r2'), { makeHandler } = require('../api/media');
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log('PASS', m); };
// 1. AWS documentation example (S3 presigned GET) must give exactly AWS's signature
const u = presign({ method: 'GET', host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', accessKey: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', expires: 86400, now: new Date('2013-05-24T00:00:00Z') });
ok(u.endsWith('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404'), 'signer reproduces the AWS reference signature');
// 2. handler with a fake network
const ENV = { R2_ACCOUNT_ID: 'acct', R2_ACCESS_KEY_ID: 'AK', R2_SECRET_ACCESS_KEY: 'SK', R2_BUCKET: 'bkt', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk' };
function run(deps, req) { return new Promise(res => { const r = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { res({ code: this.statusCode, body: JSON.parse(b) }); } }; makeHandler(deps)(req, r); }); }
const calls = [], files = { f1: { provider: 'r2', path: 'mediary/outlets/o1/news-images/aa.jpg', mime: 'image/jpeg', size: 1000, status: 'pending' }, s1: { provider: 'supabase', path: 'o1/x.jpg', mime: 'image/jpeg', size: 5, status: 'pending' } };
let headSize = 900, moved = [];
const fakeFetch = async (u, o = {}) => { calls.push([o.method || 'GET', u]);
  const j = (code, b) => ({ ok: code < 300, status: code, text: async () => JSON.stringify(b), headers: { get: () => String(headSize) }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
  if (u.includes('/rpc/media_for_signing')) { const f = files[JSON.parse(o.body).media_id]; return f ? j(200, f) : j(200, null); }
  if (u.includes('/rpc/confirm_upload')) return j(200, { ok: true });
  if (u.includes('/rpc/platform_media_to_move')) return j(200, { remaining: 2, files: [{ id: 'a', path: 'o1/a.jpg', mime: 'image/jpeg', size: 3 }, { id: 'b', path: 'o1/b.jpg', mime: 'image/jpeg', size: 3 }] });
  if (u.includes('/rpc/platform_media_mark_moved')) { moved = JSON.parse(o.body).ids; return j(200, moved.length); }
  if (u.includes('/rpc/platform_storage')) return j(200, {});
  if (u.includes('/storage/v1/object/public/photos/o1/b.jpg')) return j(404, {});
  if (u.includes('/storage/v1/object/public/photos/')) return j(200, {});
  if (u.includes('r2.cloudflarestorage.com')) return o.method === 'PUT' || o.method === 'DELETE' || o.method === 'HEAD' ? j(200, {}) : j(404, {});
  return j(500, {}); };
const D = { fetch: fakeFetch, env: ENV, now: () => new Date('2026-12-16T10:00:00Z') }, H = { authorization: 'Bearer tok' };
(async () => {
  let r = await run(D, { method: 'GET', query: { op: 'status' }, headers: {} }); ok(r.code === 200 && r.body.r2.configured === true, 'status reports R2 configured');
  r = await run({ ...D, env: {} }, { method: 'GET', query: { op: 'status' }, headers: {} }); ok(r.body.r2.configured === false, 'status reports R2 not configured when keys are missing');
  r = await run(D, { method: 'POST', body: { op: 'sign', media_id: 'f1' }, headers: {} }); ok(r.code === 401, 'signing without a sign-in is refused');
  r = await run({ ...D, env: {} }, { method: 'POST', body: { op: 'sign', media_id: 'f1' }, headers: H }); ok(r.code === 503, 'signing without R2 keys says R2 is not set up');
  r = await run(D, { method: 'POST', body: { op: 'sign', media_id: 'nope' }, headers: H }); ok(r.code === 404, 'an unregistered upload is never signed');
  r = await run(D, { method: 'POST', body: { op: 'sign', media_id: 's1' }, headers: H }); ok(r.code === 404, 'a Supabase-provider upload is not signed for R2');
  r = await run(D, { method: 'POST', body: { op: 'sign', media_id: 'f1' }, headers: H }); ok(r.code === 200 && r.body.method === 'PUT' && r.body.url.startsWith('https://acct.r2.cloudflarestorage.com/bkt/mediary/outlets/o1/news-images/aa.jpg?') && r.body.url.includes('X-Amz-Signature=') && r.body.headers['Content-Type'] === 'image/jpeg', 'a registered upload gets a signed PUT link for exactly its path');
  ok(!JSON.stringify(r.body).includes('SK'), 'the secret key is never returned');
  r = await run(D, { method: 'POST', body: { op: 'confirm', media_id: 'f1' }, headers: H }); ok(r.code === 200 && r.body.ok, 'confirm accepts a file no larger than declared');
  headSize = 5000; r = await run(D, { method: 'POST', body: { op: 'confirm', media_id: 'f1' }, headers: H }); ok(r.code === 422 && calls.some(c => c[0] === 'DELETE'), 'confirm removes a file larger than declared');
  r = await run(D, { method: 'POST', body: { op: 'migrate', batch: 5 }, headers: H }); ok(r.code === 200 && r.body.moved === 1 && r.body.failed.length === 1 && moved.join() === 'a' && r.body.remaining === 1, 'migrate copies what it can, reports failures, marks only the copied files');
  ok(calls.some(c => c[0] === 'PUT' && c[1].includes('/bkt/mediary/outlets/o1/a.jpg?')), 'migrated files land under mediary/outlets/<old path>');
  r = await run(D, { method: 'POST', body: { op: 'delete', files: [{ provider: 'r2', path: 'mediary/outlets/o1/x.jpg' }, { provider: 'r2', path: '../../etc' }, { provider: 'supabase', path: 'o1/y.jpg' }] }, headers: H }); ok(r.body.deleted === 1, 'delete only touches R2 files under mediary/outlets/');
  console.log('\n' + n + ' passed');
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
