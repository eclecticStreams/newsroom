'use strict';
// Node test for api/publish-due.js (1.18.0): secret guard, method guard, call-through.
const assert = require('assert'), { makeHandler } = require('../api/publish-due');
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log('PASS ' + m); };
const run = async (h, { method = 'GET', auth } = {}) => { let code, body; const res = { setHeader() {}, end(b) { body = JSON.parse(b); }, set statusCode(v) { code = v; } }; await h({ method, headers: auth ? { authorization: auth } : {} }, res); return [code, body]; };
(async () => {
  let calls = 0; const good = 'cron-secret-0123456789';
  const h = makeHandler({ env: { CRON_SECRET: good }, publishDue: async () => { calls++; return 3; } });
  let r = await run(h, { auth: 'Bearer ' + good }); ok(r[0] === 200 && r[1].published === 3 && calls === 1, 'the right secret runs it and reports how many were published');
  r = await run(h); ok(r[0] === 401 && calls === 1, 'no secret: refused, nothing runs');
  r = await run(h, { auth: 'Bearer wrong-secret-0123456789' }); ok(r[0] === 401 && calls === 1, 'wrong secret: refused');
  r = await run(h, { method: 'DELETE', auth: 'Bearer ' + good }); ok(r[0] === 405 && calls === 1, 'other methods are refused');
  r = await run(makeHandler({ env: {}, publishDue: async () => 1 }), { auth: 'Bearer x' }); ok(r[0] === 503, 'without CRON_SECRET it says so and does nothing');
  r = await run(makeHandler({ env: { CRON_SECRET: good }, publishDue: async () => { throw new Error('db down'); } }), { auth: 'Bearer ' + good }); ok(r[0] === 500 && /db down/.test(r[1].message), 'a database error is reported, not hidden');
  console.log('ALL PASSED (' + pass + ')');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
