// Billing server tests (v1.12.0): webhook signatures, the "never trust the body" rule, replay, and the checkout/verify calls, run with a fake Paystack and a fake database.
const assert = require('assert'), crypto = require('crypto'), { verifySignature, hmac512 } = require('../lib/paystack');
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log('PASS', m); };
const ENV = { PAYSTACK_SECRET_KEY: 'sk_test_abcdefgh12345678', PAYSTACK_WEBHOOK_SECRET: 'whsec_testsecret123456', BILLING_DB_SECRET: 'db-secret-0123456789abcdef-0123', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', PUBLIC_APP_URL: 'https://app.example.com' };
const NOW = new Date('2026-12-17T10:00:00Z'), nowSec = Math.floor(NOW.getTime() / 1000);
const v1 = (raw, t, key) => 't=' + t + ',v1=k1:' + hmac512(key || ENV.PAYSTACK_WEBHOOK_SECRET, t + '.' + raw);

// ---- 1. signatures
const raw = JSON.stringify({ event: 'charge.success', data: { reference: 'MED-ABC123DEF456', amount: 1 } });
ok(verifySignature(raw, { 'Paystack-Signature': v1(raw, nowSec) }, ENV, nowSec).ok, 'new-style signature (t + body, whsec secret) is accepted');
ok(verifySignature(raw, { 'x-paystack-signature': hmac512(ENV.PAYSTACK_SECRET_KEY, raw) }, ENV, nowSec).ok, 'older signature (body, secret key) is accepted');
ok(!verifySignature(raw + ' ', { 'paystack-signature': v1(raw, nowSec) }, ENV, nowSec).ok, 'a tampered body is refused (new style)');
ok(!verifySignature(raw + ' ', { 'x-paystack-signature': hmac512(ENV.PAYSTACK_SECRET_KEY, raw) }, ENV, nowSec).ok, 'a tampered body is refused (older style)');
ok(!verifySignature(raw, { 'paystack-signature': v1(raw, nowSec - 400) }, ENV, nowSec).ok, 'a signature older than 5 minutes is refused (replay)');
ok(!verifySignature(raw, { 'paystack-signature': v1(raw, nowSec, 'whsec_someoneelse') }, ENV, nowSec).ok, 'a signature made with the wrong secret is refused');
ok(!verifySignature(raw, {}, ENV, nowSec).ok, 'no signature header is refused');
ok(!verifySignature(raw, { 'x-paystack-signature': hmac512('sk_test_other', raw) }, ENV, nowSec).ok, 'an older-style signature from the wrong key is refused');
ok(!verifySignature(raw, { 'x-paystack-signature': hmac512('', raw) }, { ...ENV, PAYSTACK_SECRET_KEY: '' }, nowSec).ok, 'with no key configured nothing verifies (an empty key cannot be used to forge)');
ok(!verifySignature(raw, { 'paystack-signature': 't=' + nowSec + ',v1=zz' }, ENV, nowSec).ok, 'a malformed signature is refused without throwing');

// ---- fake world
const hook = require('../api/paystack-webhook').makeHandler, bill = require('../api/billing').makeHandler;
function world(o = {}) {
  const W = { calls: [], confirm: [], init: [], payments: { 'MED-ABC123DEF456': { status: 'pending' } }, tx: { reference: 'MED-ABC123DEF456', amount: 250000, currency: 'NGN', status: 'success', channel: 'card', paid_at: '2026-12-17T09:59:00Z' }, ...o };
  W.fetch = async (u, op = {}) => {
    const j = (code, b) => ({ ok: code < 300, status: code, text: async () => JSON.stringify(b), json: async () => b });
    W.calls.push([op.method || 'GET', u]);
    if (u.startsWith('https://api.paystack.co/transaction/verify/')) { if (W.psDown) return j(500, { status: false, message: 'down' }); const ref = decodeURIComponent(u.split('/verify/')[1]); return j(200, { status: true, data: ref === W.tx.reference ? W.tx : { ...W.tx, reference: ref } }); }
    if (u.endsWith('/transaction/initialize')) { if (W.initFail) return j(400, { status: false, message: 'Invalid key' }); const b = JSON.parse(op.body); W.init.push({ ...b, auth: op.headers.Authorization }); return j(200, { status: true, data: { authorization_url: 'https://checkout.paystack.com/abc', reference: b.reference } }); }
    if (u.includes('/rpc/billing_confirm_payment')) { const b = JSON.parse(op.body); W.confirm.push({ ...b, auth: op.headers.Authorization }); if (b.secret !== ENV.BILLING_DB_SECRET) return j(400, { message: 'Not allowed' });
      const p = W.payments[b.ref]; if (!p) return j(200, { ok: false, status: 'unknown' }); if (p.status === 'success') return j(200, { ok: true, status: 'success', duplicate: true, receipt_no: 'MED-000001' });
      if (b.prov_status === 'success') { if (b.paid_kobo !== 250000) return j(200, { ok: false, status: 'review' }); p.status = 'success'; return j(200, { ok: true, status: 'success', duplicate: false, receipt_no: 'MED-000001', plan_id: 'starter', period_end: '2027-01-17T10:00:00Z' }); }
      return j(200, { ok: false, status: 'failed' }); }
    if (u.includes('/rpc/billing_start_checkout')) { const b = JSON.parse(op.body); W.start = { ...b, auth: op.headers.Authorization }; if (W.scheduled) return j(200, { scheduled: true, plan_id: b.plan, effective: '2027-01-01T00:00:00Z' });
      if (b.plan === 'free') return j(400, { message: 'That plan is free' });
      return j(200, { scheduled: false, reference: 'MED-ABC123DEF456', amount_kobo: 250000, currency: 'NGN', email: 'ada@example.com', plan_id: b.plan, plan_name: 'Starter', cycle: b.cyc, kind: 'new' }); }
    if (u.includes('/rest/v1/payments')) return j(200, W.mine === false ? [] : [{ id: 'p1', status: 'pending' }]);
    return j(500, {}); };
  return W;
}
function run(make, W, req, env = ENV) { return new Promise(res => { const r = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { res({ code: this.statusCode, body: JSON.parse(b) }); } };
  make({ fetch: W.fetch, env, now: () => NOW })(req, r).catch(e => res({ code: 599, body: { message: String(e) } })); }); }
const signed = (obj, extra = {}) => { const r = JSON.stringify(obj); return { method: 'POST', body: Buffer.from(r), headers: { 'paystack-signature': v1(r, nowSec) , ...extra } }; };
const evt = (ref, amount = 1) => ({ event: 'charge.success', data: { reference: ref, amount, currency: 'NGN', status: 'success' } });

(async () => {
  // ---- 2. webhook
  let W = world(), r = await run(hook, W, { method: 'POST', body: Buffer.from(raw), headers: { 'paystack-signature': 't=1,v1=bad' } });
  ok(r.code === 401 && W.calls.length === 0, 'webhook with a bad signature: 401, and neither Paystack nor the database was contacted');
  r = await run(hook, W, { method: 'GET', headers: {} }); ok(r.code === 405, 'webhook only accepts POST');
  W = world(); r = await run(hook, W, signed({ event: 'transfer.success', data: { reference: 'MED-ABC123DEF456' } })); ok(r.code === 200 && r.body.ignored && W.calls.length === 0, 'other events are acknowledged and ignored');
  W = world(); r = await run(hook, W, signed(evt('SOMEONE-ELSES-PAYMENT'))); ok(r.code === 200 && r.body.ignored && W.calls.length === 0, 'a reference that is not ours is ignored');
  W = world(); r = await run(hook, W, signed(evt('MED-ABC123DEF456', 1)));
  ok(r.code === 200 && r.body.status === 'success', 'a valid charge.success activates the payment');
  ok(W.calls.some(c => c[1].includes('/transaction/verify/MED-ABC123DEF456')), 'the server asked Paystack about the reference itself');
  ok(W.confirm[0].paid_kobo === 250000 && W.confirm[0].prov_status === 'success', 'the amount sent to the database is Paystack\'s (250000), not the 1 kobo claimed in the webhook body');
  ok(!W.confirm[0].auth, 'the confirmation is made as a visitor with the shared secret, with no person\'s token');
  r = await run(hook, W, signed(evt('MED-ABC123DEF456'))); ok(r.code === 200 && r.body.duplicate === true, 'the same webhook sent again is a harmless duplicate');
  W = world({ tx: { reference: 'MED-ABC123DEF456', amount: 100, currency: 'NGN', status: 'success' } }); r = await run(hook, W, signed(evt('MED-ABC123DEF456', 250000)));
  ok(r.body.status === 'review' && W.payments['MED-ABC123DEF456'].status === 'pending', 'if Paystack reports a smaller amount than checkout recorded, the payment is held for review, even if the body claims the right amount');
  W = world({ tx: { reference: 'MED-ABC123DEF456', amount: 250000, currency: 'NGN', status: 'failed' } }); r = await run(hook, W, signed(evt('MED-ABC123DEF456'))); ok(r.body.status === 'failed', 'a charge.success body about a payment Paystack says failed does not activate');
  W = world({ tx: { reference: 'MED-OTHER000000', amount: 250000, currency: 'NGN', status: 'success' } }); W.fetch0 = W.fetch; W.fetch = async (u, o) => u.includes('/transaction/verify/') ? { ok: true, status: 200, text: async () => JSON.stringify({ status: true, data: W.tx }) } : W.fetch0(u, o);
  r = await run(hook, W, signed(evt('MED-ABC123DEF456'))); ok(r.code === 500 && W.confirm.length === 0, 'if Paystack answers about a different reference, nothing is confirmed');
  W = world({ psDown: true }); r = await run(hook, W, signed(evt('MED-ABC123DEF456'))); ok(r.code === 500, 'if Paystack cannot be reached the webhook answers 500 so Paystack retries');
  W = world(); r = await run(hook, W, signed(evt('MED-ABC123DEF456')), { ...ENV, BILLING_DB_SECRET: '' }); ok(r.code === 503, 'without the payment secret on the server nothing is activated (503)');
  W = world(); r = await run(hook, W, signed(evt('MED-ABC123DEF456')), { ...ENV, BILLING_DB_SECRET: 'the-wrong-secret-the-wrong-secret' }); ok(r.code === 500 && W.payments['MED-ABC123DEF456'].status === 'pending', 'a wrong database secret cannot activate a payment');
  W = world(); const old = signed(evt('MED-ABC123DEF456')); old.headers = { 'x-paystack-signature': hmac512(ENV.PAYSTACK_SECRET_KEY, old.body.toString()) }; r = await run(hook, W, old, { ...ENV, PAYSTACK_WEBHOOK_SECRET: '' }); ok(r.code === 200 && r.body.status === 'success', 'the older signature style works when no webhook secret is configured');
  W = world(); r = await run(hook, W, { method: 'POST', body: JSON.parse(raw), headers: { 'paystack-signature': v1(raw, nowSec) } }); ok(r.code === 200 || r.code === 401, 'a platform-parsed body does not crash the handler');

  // ---- 3. checkout
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'checkout', plan: 'starter', cycle: 'monthly' }, headers: {} }); ok(r.code === 401, 'checkout without a sign-in is refused');
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'checkout', plan: 'starter', cycle: 'monthly', amount_kobo: 1, amount: 1 }, headers: { authorization: 'Bearer tok' } });
  ok(r.code === 200 && r.body.url === 'https://checkout.paystack.com/abc', 'checkout returns the Paystack address');
  ok(W.start.auth === 'Bearer tok' && W.start.plan === 'starter', 'the database is asked with the person\'s own token');
  ok(W.init[0].amount === 250000 && W.init[0].reference === 'MED-ABC123DEF456' && W.init[0].auth === 'Bearer ' + ENV.PAYSTACK_SECRET_KEY, 'the amount sent to Paystack is the database\'s, never one supplied by the browser');
  ok(W.init[0].callback_url === 'https://app.example.com/app' && W.init[0].currency === 'NGN', 'Paystack is told where to send the person back');
  W = world({ scheduled: true }); r = await run(bill, W, { method: 'POST', body: { op: 'checkout', plan: 'starter', cycle: 'monthly' }, headers: { authorization: 'Bearer tok' } }); ok(r.body.scheduled === true && W.init.length === 0, 'a downgrade is scheduled without touching Paystack');
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'checkout', plan: 'free', cycle: 'monthly' }, headers: { authorization: 'Bearer tok' } }); ok(r.code === 400, 'the database\'s refusal (free plan) is passed on');
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'checkout', plan: 'starter', cycle: 'monthly' }, headers: { authorization: 'Bearer tok' } }, { ...ENV, PAYSTACK_SECRET_KEY: '' });
  ok(r.code === 503 && W.confirm.some(c => c.prov_status === 'failed'), 'with no Paystack key: 503, and the unused payment record is closed');
  W = world({ initFail: true }); r = await run(bill, W, { method: 'POST', body: { op: 'checkout', plan: 'starter', cycle: 'monthly' }, headers: { authorization: 'Bearer tok' } }); ok(r.code === 502 && W.confirm.some(c => c.prov_status === 'failed'), 'if Paystack refuses to start: 502, and the payment record is closed');

  // ---- 4. verify (the person coming back from Paystack)
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'verify', reference: '../etc' }, headers: { authorization: 'Bearer tok' } }); ok(r.code === 400, 'a malformed reference is refused');
  W = world({ mine: false }); r = await run(bill, W, { method: 'POST', body: { op: 'verify', reference: 'MED-ABC123DEF456' }, headers: { authorization: 'Bearer tok' } }); ok(r.code === 404 && W.confirm.length === 0, 'a payment that is not on the caller\'s own account is not confirmed');
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'verify', reference: 'MED-ABC123DEF456' }, headers: { authorization: 'Bearer tok' } }); ok(r.code === 200 && r.body.status === 'success' && r.body.receipt_no === 'MED-000001', 'verify asks Paystack, then the database, and reports the result');
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'verify', reference: 'MED-ABC123DEF456' }, headers: {} }); ok(r.code === 401, 'verify without a sign-in is refused');

  // ---- 5. status never leaks secrets
  W = world(); r = await run(bill, W, { method: 'GET', query: { op: 'status' }, headers: {} });
  ok(r.code === 200 && r.body.paystack.configured === true && r.body.paystack.mode === 'test' && !JSON.stringify(r.body).includes('sk_test') && !JSON.stringify(r.body).includes(ENV.BILLING_DB_SECRET), 'status says yes/no and test/live, and never shows a secret');
  r = await run(bill, W, { method: 'GET', query: { op: 'status' }, headers: {} }, {}); ok(r.body.paystack.configured === false, 'status says not configured when the keys are missing');
  console.log('\n' + n + ' checks passed');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
