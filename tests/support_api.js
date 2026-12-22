'use strict';
// Node test for 1.21.0: the visit pixel (api/t.js), support contact merging (lib/site-data.js, api/config.js) and the pages that show it.
const assert = require('assert'); let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log('PASS ' + m); };
process.env.SUPABASE_URL = 'https://stub.supabase.test'; process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_stub';
const calls = []; let support = { email: 'db@mediary.test', whatsapp: '2348011112222', hours: 'Mon to Fri' };
global.fetch = async (url, opt) => { calls.push({ url: String(url), body: opt && opt.body }); if (/rpc\/support_public/.test(url)) return { ok: true, json: async () => support }; return { ok: true, json: async () => ({}) }; };
const t = require('../api/t'), D = require('../lib/site-data'), P = require('../lib/site-pages');
const run = async (h, { url = '/api/t?k=landing', headers = {}, method = 'GET' } = {}) => { let code, hd = {}, body; const res = { setHeader(k, v) { hd[k.toLowerCase()] = v; }, set statusCode(v) { code = v; }, end(b) { body = b; } }; await h({ method, url, headers }, res); return { code, hd, body }; };
(async () => {
  let r = await run(t); ok(r.code === 200 && r.hd['content-type'] === 'image/gif' && Buffer.isBuffer(r.body) && r.hd['cache-control'] === 'no-store', 'the pixel answers with a GIF that is never cached');
  ok(calls.filter(c => /rpc\/track/.test(c.url)).length === 1 && JSON.parse(calls.find(c => /rpc\/track/.test(c.url)).body).k === 'landing', 'a known page is counted once');
  const n = calls.length; await run(t, { url: '/api/t?k=signup_start' }); await run(t, { url: '/api/t?k=evil' }); await run(t, { url: '/api/t' }); ok(calls.length === n, 'unknown names and the sign-up name cannot be counted through the pixel');
  await run(t, { headers: { dnt: '1' } }); await run(t, { headers: { 'sec-gpc': '1' } }); ok(calls.length === n, 'Do Not Track and Global Privacy Control are respected');
  await run(t, { method: 'POST' }); ok(calls.length === n, 'only GET counts');
  const bad = require('../api/t').makeHandler({ track: async () => { throw new Error('db down'); } }); r = await run(bad, { url: '/api/t?k=pricing' }); ok(r.code === 200 && r.hd['content-type'] === 'image/gif', 'a database error never breaks the page: still a picture');
  // support contact
  let e = await D.withSupport({}); ok(e.SUPPORT_EMAIL === 'db@mediary.test' && e.SUPPORT_WHATSAPP === '2348011112222' && e.SUPPORT_HOURS === 'Mon to Fri', 'with no Vercel settings the Console contact is used');
  e = await D.withSupport({ SUPPORT_EMAIL: 'vercel@mediary.test' }); ok(e.SUPPORT_EMAIL === 'vercel@mediary.test' && e.SUPPORT_WHATSAPP === '2348011112222', 'a Vercel setting wins; the rest falls back to the Console');
  const before = calls.filter(c => /support_public/.test(c.url)).length; await D.withSupport({}); await D.withSupport({}); ok(calls.filter(c => /support_public/.test(c.url)).length === before, 'the contact is cached for five minutes');
  // config api
  let out = ''; const res = { setHeader() {}, set statusCode(v) {}, end(b) { out = b; } }; delete process.env.SUPPORT_EMAIL; await require('../api/config')({}, res); const cfg = JSON.parse(out); ok(cfg.support_email === 'db@mediary.test' && cfg.support_whatsapp === '2348011112222' && cfg.hours === 'Mon to Fri', '/api/config shows the Console contact');
  // pages
  const help = P.help(e); ok(help.includes('vercel@mediary.test') && help.includes('Mon to Fri') && help.includes('wa.me/2348011112222'), 'the public Help page shows the contact and hours');
  ok(P.landing({}).includes('/api/t?k=landing') && P.pricing([], {}, null).includes('/api/t?k=pricing') && P.partners(null, {}).includes('/api/t?k=partners'), 'landing, pricing and partners carry the counter');
  ok(!P.help({}).includes('/api/t?k=') && !P.terms({}).includes('/api/t?k='), 'Help and legal pages are not counted');
  ok(P.privacy({}).includes('Do Not Track') && P.privacy({}).includes('no cookies'), 'the privacy page says what is counted');
  console.log('ALL PASSED (' + pass + ')');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
