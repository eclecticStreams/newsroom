'use strict';
// Node test for 1.22.0: owner alerts (lib/alerts.js), request limits on the billing service, alert hooks in the webhook and the daily job.
const assert = require('assert'); let pass = 0; const ok = (c, m) => { assert(c, m); pass++; console.log('PASS ' + m); };
const crypto = require('crypto');
global.fetch = async () => ({ ok: true, status: 200, text: async () => '0', json: async () => 0 });   // the scheduled-publishing step inside the daily job reaches the database through the global fetch
const { makeAlerts, scrub } = require('../lib/alerts'), { makeMailer } = require('../lib/mailer');
const ENV = { RESEND_API_KEY: 're_test_1', EMAIL_FROM: 'Mediary <hello@example.com>', ALERT_EMAIL: 'owner@example.com', PUBLIC_APP_URL: 'https://app.example.com', BILLING_DB_SECRET: 'db-secret-0123456789abcdef-0123',
  CRON_SECRET: 'cron-secret-0123456789abcdef', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_t', PAYSTACK_SECRET_KEY: 'sk_test_abcdefgh12' };
function world(o = {}) {
  const W = Object.assign({ sent: [], limitCalls: [], limitAnswer: true, limitBroken: false, health: { open_tickets: 0 }, confirm: { status: 'success' }, boom: false }, o);
  const j = (c, b) => ({ ok: c < 300, status: c, text: async () => JSON.stringify(b), json: async () => b });
  W.fetch = async (u, op = {}) => {
    if (u === 'https://api.resend.com/emails') { W.sent.push(JSON.parse(op.body)); return j(200, { id: 'e' }); }
    if (u.includes('/rpc/rate_limit_me')) { if (W.limitBroken) return j(404, { message: 'function not found' }); W.limitCalls.push(JSON.parse(op.body)); return j(200, W.limitAnswer); }
    if (u.includes('/rpc/billing_start_checkout')) { if (W.boom) return j(500, { message: 'database exploded sk_live_SECRET123 Bearer abc.def.ghi' }); return j(200, { scheduled: true }); }
    if (u.includes('/rpc/ops_digest')) return j(200, W.health);
    if (u.includes('/rpc/billing_confirm_payment')) return j(200, W.confirm);
    if (u.includes('/rpc/trial_sweep') || u.includes('/rpc/founding_sweep')) return j(W.sweepFail ? 500 : 200, W.sweepFail ? { message: 'sweep broke' } : {});
    if (u.includes('/rpc/notifications_sweep')) return j(200, { created: 0 });
    if (u.includes('/rpc/notifications_claim_email')) return j(200, []);
    if (/rpc\/(billing_pending_auto|billing_due_charges|billing_retired_methods)/.test(u)) return j(200, []);
    if (u.includes('/rpc/')) return j(200, {});
    if (u.includes('paystack.co/transaction/verify')) return j(200, { status: true, data: { reference: 'MED-ABC123DEF456', status: 'success', amount: 250000, currency: 'NGN' } });
    return j(404, {});
  };
  return W;
}
const call = (make, W, req, env = ENV) => new Promise(res => { const r = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { res({ code: this.statusCode, body: b ? JSON.parse(b) : null }); } }; make({ fetch: W.fetch, env })(req, r); });
(async () => {
  // scrub + alerts
  ok(!/sk_live_|Bearer abc|eyJ/.test(scrub('x sk_live_ABCDEF Bearer abc.def eyJhbGciOiJIUzI1NiIsInR5cCI6 sb_secret_zzz')) && scrub('x'.repeat(2000)).length === 600, 'keys and tokens are removed from alert text, and it is cut short');
  let W = world(), t = 1000, a = makeAlerts(ENV, makeMailer(ENV, W.fetch), () => t);
  let r = await a.report('billing error', 'checkout: boom sk_test_SECRET9');
  ok(r.sent && W.sent.length === 1 && W.sent[0].to[0] === 'owner@example.com' && W.sent[0].subject.startsWith('[Mediary alert]') && !JSON.stringify(W.sent[0]).includes('SECRET9'), 'an alert goes to ALERT_EMAIL with no secret in it');
  r = await a.report('billing error', 'again'); ok(!r.sent && W.sent.length === 1, 'the same kind is not sent twice within 30 minutes');
  r = await a.report('other kind', 'x'); ok(r.sent && W.sent.length === 2, 'a different kind is still sent');
  t += 31 * 60000; r = await a.report('billing error', 'later'); ok(r.sent && W.sent.length === 3, 'after 30 minutes the same kind may be sent again');
  W = world(); a = makeAlerts({ ...ENV, ALERT_EMAIL: '', SUPPORT_EMAIL: 'help@example.com' }, makeMailer(ENV, W.fetch)); await a.report('k', 'd'); ok(W.sent[0].to[0] === 'help@example.com', 'without ALERT_EMAIL the support address is used');
  W = world(); a = makeAlerts({ ...ENV, ALERT_EMAIL: '' }, makeMailer({ ...ENV }, W.fetch)); r = await a.report('k', 'd'); ok(!r.sent && W.sent.length === 0, 'with no address nothing is sent and nothing breaks');
  a = makeAlerts(ENV, makeMailer({}, W.fetch)); r = await a.report('k', 'd'); ok(!r.sent, 'with email not set up nothing is sent and nothing breaks');
  W = world(); a = makeAlerts(ENV, makeMailer(ENV, async () => { throw new Error('network'); })); r = await a.report('k', 'd'); ok(!r.sent, 'an email failure never throws');
  // digest
  W = world(); a = makeAlerts(ENV, makeMailer(ENV, W.fetch));
  r = await a.digest([], { open_tickets: 0, failed_payments_24h: 0, new_signups_24h: 5 }); ok(!r.sent && r.reason === 'all quiet' && W.sent.length === 0, 'a quiet day sends nothing');
  r = await a.digest([], { open_tickets: 3, oldest_open_hours: 30, payments_for_review: 1, new_signups_24h: 2 }); ok(r.sent && /3/.test(W.sent[0].text) && /Payments held for review: 1/.test(W.sent[0].text) && /30 hours/.test(W.sent[0].text), 'open messages and held payments are listed');
  r = await a.digest([{ job: 'trial sweep', error: 'boom' }], {}); ok(r.sent && /trial sweep: boom/.test(W.sent[1].text) && /1 job problem/.test(W.sent[1].subject), 'a failed job is named');
  // billing: request limits
  const billing = require('../api/billing').makeHandler;
  const post = (op, extra) => ({ method: 'POST', headers: { authorization: 'Bearer user.jwt.token' }, body: Object.assign({ op, plan: 'starter', cycle: 'monthly' }, extra) });
  W = world(); r = await call(billing, W, post('checkout'));
  ok(r.code === 200 && W.limitCalls.length === 1 && W.limitCalls[0].k === 'billing_checkout' && W.limitCalls[0].max_n === 10 && W.limitCalls[0].window_s === 600, 'checkout asks the database for a limit of 10 per 10 minutes');
  W = world({ limitAnswer: false }); r = await call(billing, W, post('checkout'));
  ok(r.code === 429 && /Too many/.test(r.body.message), 'over the limit the answer is 429 with a plain message');
  r = await call(billing, W, post('verify', { reference: 'MED-ABC123DEF456' })); ok(r.code === 429, 'verify is limited too');
  r = await call(billing, W, post('cards_sync')); ok(r.code === 429, 'card sync is limited too');
  W = world({ limitBroken: true }); r = await call(billing, W, post('checkout')); ok(r.code === 200, 'if the limiter itself is unavailable (migration not run) payments still work');
  W = world(); r = await call(billing, W, { method: 'GET', headers: {}, query: { op: 'status' } }); ok(r.code === 200 && W.limitCalls.length === 0, 'the status check is not limited');
  // billing: failure alert
  W = world({ boom: true }); r = await call(billing, W, post('checkout'));
  ok(r.code === 500 && W.sent.length === 1 && /billing error/.test(W.sent[0].subject) && !JSON.stringify(W.sent[0]).includes('SECRET123'), 'a server error in billing alerts the owner without leaking secrets');
  // webhook: review alert
  const hook = require('../api/paystack-webhook').makeHandler;
  const body = JSON.stringify({ event: 'charge.success', data: { reference: 'MED-ABC123DEF456' } });
  const sign = crypto.createHmac('sha512', ENV.PAYSTACK_SECRET_KEY).update(body).digest('hex');
  W = world({ confirm: { status: 'review' } }); r = await call(hook, W, { method: 'POST', headers: { 'x-paystack-signature': sign }, body: JSON.parse(body), rawBody: body });
  ok(r.code === 200 && W.sent.length === 1 && /payment held for review/.test(W.sent[0].subject) && W.sent[0].text.includes('MED-ABC123DEF456'), 'a payment that does not match what was recorded alerts the owner');
  W = world({ boom: true }); W.fetch0 = W.fetch; W.fetch = async (u, o) => u.includes('/rpc/billing_confirm_payment') ? { ok: false, status: 500, text: async () => '{"message":"db down"}' } : W.fetch0(u, o);
  r = await call(hook, W, { method: 'POST', headers: { 'x-paystack-signature': sign }, body: JSON.parse(body), rawBody: body }); ok(r.code === 500 && W.sent.length === 1 && /webhook error/.test(W.sent[0].subject), 'a webhook failure alerts the owner (so Paystack retries and you know)');
  W = world(); r = await call(hook, W, { method: 'POST', headers: { 'x-paystack-signature': 'bad' }, body: JSON.parse(body), rawBody: body }); ok(r.code === 401 && W.sent.length === 0, 'a forged webhook is refused and does not email you');
  // cron: digest on failure
  const cron = require('../api/cron-reminders').makeHandler;
  W = world({ sweepFail: true, health: { open_tickets: 2, oldest_open_hours: 5 } }); r = await call(cron, W, { method: 'POST', headers: { authorization: 'Bearer ' + ENV.CRON_SECRET } });
  ok(r.code === 200 && r.body.alert && r.body.alert.sent && /founding sweep|trial sweep/.test(W.sent.map(x => x.text).join('')) && /2/.test(W.sent[0].text), 'the daily job emails failed jobs and waiting support messages');
  W = world(); r = await call(cron, W, { method: 'POST', headers: { authorization: 'Bearer ' + ENV.CRON_SECRET } }); ok(r.code === 200 && r.body.alert && !r.body.alert.sent && W.sent.length === 0, 'a quiet daily job sends no alert');
  W = world({ health: { open_tickets: 0 } }); W.fetch0 = W.fetch; W.fetch = async (u, o) => u.includes('/rpc/ops_digest') ? { ok: false, status: 404, text: async () => '{"message":"missing"}' } : W.fetch0(u, o);
  r = await call(cron, W, { method: 'POST', headers: { authorization: 'Bearer ' + ENV.CRON_SECRET } }); ok(r.code === 200 && W.sent.length === 1 && /health summary/.test(W.sent[0].text), 'if the health summary cannot be read, that itself is reported and the job still finishes');
  console.log('ALL PASSED (' + pass + ')');
})().catch(e => { console.error('FAIL', e.stack || e.message); process.exit(1); });
