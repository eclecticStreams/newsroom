// Automatic renewal server tests (v1.14.0): saving a card, the daily charge run, failures, network trouble, card removal, and the checkout card-only rule. Fake Paystack and fake database.
const assert = require('assert'); let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log('PASS', m); };
const { makeCore } = require('../lib/billing-core'), bill = require('../api/billing').makeHandler, cron = require('../api/cron-reminders').makeHandler;
const ENV = { PAYSTACK_SECRET_KEY: 'sk_test_abcdefgh12345678', BILLING_DB_SECRET: 'db-secret-0123456789abcdef-0123', CRON_SECRET: 'cron-secret-0123456789', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', PUBLIC_APP_URL: 'https://app.example.com' };
function world(o = {}) {
  const W = { due: [{ reference: 'MED-DUE000000001', amount_kobo: 250000, currency: 'NGN', email: 'ada@example.com', auth_code: 'AUTH_secret1', account_id: 'a1', plan_name: 'Starter' }], pendingAuto: [], retired: [], log: [], saved: [], failed: [], confirms: [], charges: [], deact: [], done: [], init: [], chargeResult: { status: 'success' }, verifyResult: {}, ...o };
  W.fetch = async (u, op = {}) => { const j = (c, b) => ({ ok: c < 300, status: c, text: async () => JSON.stringify(b) }), body = op.body ? JSON.parse(op.body) : {}; W.log.push(u.replace(/^https:\/\/[^/]+/, ''));
    if (u.endsWith('/transaction/charge_authorization')) { W.charges.push(body); if (W.chargeNet) throw new Error('network down'); if (W.chargeRefuse) return j(400, { status: false, message: 'Invalid authorization' }); return j(200, { status: true, data: { reference: body.reference, ...W.chargeResult } }); }
    if (u.includes('/transaction/verify/')) { const ref = decodeURIComponent(u.split('/verify/')[1]); const v = W.verifyResult[ref] || { status: 'success' };
      return j(200, { status: true, data: { reference: ref, amount: 250000, currency: 'NGN', status: v.status, gateway_response: v.gw, channel: 'card', paid_at: '2026-12-18T07:00:00Z', customer: { email: 'ada@example.com' }, authorization: { authorization_code: 'AUTH_secret1', reusable: true, card_type: 'visa ', last4: '4081', exp_month: '09', exp_year: '2030', bank: 'Test Bank' } } }); }
    if (u.endsWith('/customer/deactivate_authorization')) { W.deact.push(body.authorization_code); return j(200, { status: true, data: {} }); }
    if (u.endsWith('/transaction/initialize')) { W.init.push(body); return j(200, { status: true, data: { authorization_url: 'https://checkout.paystack.com/x', reference: body.reference } }); }
    if (u.includes('/rpc/billing_due_charges')) { if (body.secret !== ENV.BILLING_DB_SECRET) return j(400, { message: 'Not allowed' }); const d = W.due; W.due = []; return j(200, d); }
    if (u.includes('/rpc/billing_pending_auto')) return j(200, W.pendingAuto);
    if (u.includes('/rpc/billing_confirm_payment')) { W.confirms.push(body); return j(200, { ok: true, status: 'success', duplicate: false, receipt_no: 'MED-000009' }); }
    if (u.includes('/rpc/billing_save_method')) { W.saved.push(body); return j(200, { ok: true, saved: true }); }
    if (u.includes('/rpc/billing_charge_failed')) { W.failed.push(body); return j(200, { ok: true, changed: true }); }
    if (u.includes('/rpc/billing_retired_methods')) return j(200, W.retired);
    if (u.includes('/rpc/billing_retired_done')) { W.done.push(body.rid); return j(200, null); }
    if (u.includes('/rpc/billing_start_checkout')) { W.start = body; return j(200, { scheduled: false, reference: 'MED-ABC123DEF456', amount_kobo: 250000, credit_kobo: 0, currency: 'NGN', email: 'ada@example.com', plan_id: 'starter', plan_name: 'Starter', cycle: 'monthly', kind: 'new', auto_renew: body.auto_renew }); }
    if (u.includes('/rpc/trial_sweep')) return j(200, { ending_soon: 0, ended: 0 });
    if (u.includes('/rpc/notifications_sweep')) return j(200, { created: 0 });
    return j(500, {}); };
  return W;
}
const run = (make, W, req, env = ENV) => new Promise(res => { const r = { headers: {}, setHeader() { }, end(b) { res({ code: this.statusCode, body: JSON.parse(b) }); } }; make({ fetch: W.fetch, env })(req, r).catch(e => res({ code: 599, body: { message: String(e) } })); });
(async () => {
  // 1. a successful automatic charge
  let W = world(), core = makeCore({ fetch: W.fetch, env: ENV }), r = await core.runAutoRenewals();
  ok(r.due === 1 && r.charged === 1 && r.failed === 0, 'a due renewal is charged and counted');
  ok(W.charges[0].authorization_code === 'AUTH_secret1' && W.charges[0].amount === 250000 && W.charges[0].email === 'ada@example.com' && W.charges[0].reference === 'MED-DUE000000001', 'the charge uses the saved card, the plan price from the database, and the same email as the card');
  ok(W.log.some(x => x.includes('/transaction/verify/MED-DUE000000001')) && W.confirms.length === 1 && W.confirms[0].paid_kobo === 250000, 'success is only believed after asking Paystack and letting the database check the amount');
  // 2. declined
  W = world({ chargeResult: { status: 'failed', gateway_response: 'Insufficient funds' } }); r = await makeCore({ fetch: W.fetch, env: ENV }).runAutoRenewals();
  ok(r.failed === 1 && r.charged === 0 && W.failed[0].ref === 'MED-DUE000000001' && /Insufficient/.test(W.failed[0].reason) && W.confirms.length === 0, 'a declined card is reported failed with the reason, and nothing is activated');
  W = world({ chargeRefuse: true }); r = await makeCore({ fetch: W.fetch, env: ENV }).runAutoRenewals(); ok(r.failed === 1 && W.failed.length === 1, 'Paystack refusing the saved card (expired or removed) counts as a failed charge');
  // 3. pending and network trouble never count as declines
  W = world({ chargeResult: { status: 'pending' } }); r = await makeCore({ fetch: W.fetch, env: ENV }).runAutoRenewals(); ok(r.pending === 1 && W.failed.length === 0 && W.confirms.length === 0, 'a charge Paystack has not finished is left alone (the webhook or the next run settles it)');
  W = world({ chargeNet: true }); r = await makeCore({ fetch: W.fetch, env: ENV }).runAutoRenewals(); ok(r.errors === 1 && W.failed.length === 0, 'a network problem is not treated as a declined card');
  // 4. earlier unanswered charges are settled before new ones, so a missed webhook cannot cause a second charge
  W = world({ due: [], pendingAuto: ['MED-OLD0000000A', 'MED-OLD0000000B'], verifyResult: { 'MED-OLD0000000B': { status: 'failed', gw: 'Declined' } } }); r = await makeCore({ fetch: W.fetch, env: ENV }).runAutoRenewals();
  ok(r.settled === 2 && W.confirms.some(c => c.ref === 'MED-OLD0000000A') && W.failed.some(f => f.ref === 'MED-OLD0000000B' && f.reason === 'Declined'), 'old unanswered charges are checked with Paystack first: paid ones activate, failed ones are recorded');
  // 5. not configured
  r = await makeCore({ fetch: world().fetch, env: { ...ENV, PAYSTACK_SECRET_KEY: '' } }).runAutoRenewals(); ok(r.skipped === true && r.charged === 0, 'without Paystack set up the renewal run does nothing');
  // 6. wrong secret: the database refuses and the run throws, charging nothing
  W = world(); let e = null; try { await makeCore({ fetch: W.fetch, env: { ...ENV, BILLING_DB_SECRET: 'wrong-secret-wrong-secret-xx' } }).runAutoRenewals(); } catch (x) { e = x; } ok(e && W.charges.length === 0, 'with the wrong database secret nothing is charged');
  // 7. saving a card after a verified payment
  W = world(); core = makeCore({ fetch: W.fetch, env: ENV }); await core.settle('MED-ABC123DEF456');
  ok(W.saved.length === 1 && W.saved[0].auth_code === 'AUTH_secret1' && W.saved[0].reusable === true && W.saved[0].brand === 'visa' && W.saved[0].last4 === '4081' && W.saved[0].cust_email === 'ada@example.com', 'after a verified payment the card details go to the database (which decides whether to keep them)');
  // 8. removed cards are deactivated at Paystack, then marked done
  W = world({ due: [], retired: [{ id: 'r1', auth_code: 'AUTH_old1' }, { id: 'r2', auth_code: 'AUTH_old2' }] }); r = await makeCore({ fetch: W.fetch, env: ENV }).runAutoRenewals();
  ok(W.deact.join() === 'AUTH_old1,AUTH_old2' && W.done.join() === 'r1,r2' && r.cards_retired === 2, 'removed cards are deactivated at Paystack and then marked done');
  // 9. checkout: card-only when saving the card; the flag goes to the database
  W = world(); let c = await run(bill, W, { method: 'POST', headers: { authorization: 'Bearer jwt' }, body: { op: 'checkout', plan: 'starter', cycle: 'monthly', auto_renew: true } });
  ok(c.code === 200 && W.start.auto_renew === true && W.init[0].channels.join() === 'card', 'ticking auto-renew limits the Paystack page to card (a bank transfer cannot be reused) and tells the database');
  W = world(); c = await run(bill, W, { method: 'POST', headers: { authorization: 'Bearer jwt' }, body: { op: 'checkout', plan: 'starter', cycle: 'monthly' } });
  ok(W.start.auto_renew === false && !W.init[0].channels, 'without the tick all payment methods stay available and nothing is saved');
  W = world(); c = await run(bill, W, { method: 'POST', headers: { authorization: 'Bearer jwt' }, body: { op: 'checkout', plan: 'starter', cycle: 'monthly', auto_renew: 'yes' } }); ok(W.start.auto_renew === false, 'only a real true turns it on');
  // 10. the card key never leaves the server
  W = world(); c = await run(bill, W, { method: 'POST', headers: { authorization: 'Bearer jwt' }, body: { op: 'checkout', plan: 'starter', cycle: 'monthly', auto_renew: true } }); ok(!JSON.stringify(c.body).includes('AUTH_'), 'no card key is ever in a reply to the browser');
  // 10b. promo code (1.16.0): passed to the database as typed (trimmed); the amount still comes only from the database
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'checkout', plan: 'starter', cycle: 'monthly', promo: '  launch20  ', amount_kobo: 1 }, headers: { authorization: 'Bearer tok' } });
  ok(r.code === 200 && W.start.promo === 'launch20', 'a promo code is passed to the database, which prices it');
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'checkout', plan: 'starter', cycle: 'monthly', promo: {} }, headers: { authorization: 'Bearer tok' } }); ok(r.code === 200 && W.start.promo === undefined, 'a promo that is not text is ignored');
  W = world(); r = await run(bill, W, { method: 'POST', body: { op: 'checkout', plan: 'starter', cycle: 'monthly', promo: 'x'.repeat(500) }, headers: { authorization: 'Bearer tok' } }); ok(W.start.promo.length === 40, 'an over-long code is cut to 40 characters');
  // 11. cards_sync needs a signed-in person
  W = world({ due: [], retired: [{ id: 'r1', auth_code: 'AUTH_old1' }] }); c = await run(bill, W, { method: 'POST', headers: {}, body: { op: 'cards_sync' } }); ok(c.code === 401 && W.deact.length === 0, 'asking to sync cards without signing in is refused');
  c = await run(bill, W, { method: 'POST', headers: { authorization: 'Bearer jwt' }, body: { op: 'cards_sync' } }); ok(c.code === 200 && c.body.retired === 1, 'after removing a card the app can have Paystack told straight away');
  // 12. the daily job runs renewals first, then reminders, and reports both
  W = world(); c = await run(cron, W, { method: 'GET', headers: { authorization: 'Bearer ' + ENV.CRON_SECRET } });
  ok(c.code === 200 && c.body.renewals.charged === 1 && c.body.reminders_created === 0 && W.log.findIndex(x => x.includes('charge_authorization')) < W.log.findIndex(x => x.includes('notifications_sweep')), 'the daily job charges due renewals before it makes reminders');
  ok(W.log.some(x => x.includes('trial_sweep')) && W.log.findIndex(x => x.includes('trial_sweep')) < W.log.findIndex(x => x.includes('notifications_sweep')), 'the daily job also runs the free-trial reminders (before the normal reminders)');
  console.log('\n' + n + ' checks passed');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
