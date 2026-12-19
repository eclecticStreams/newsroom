// Email + daily job tests (v1.13.0), with a fake email provider and a fake database.
const assert = require('assert'); let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log('PASS', m); };
const { makeMailer } = require('../lib/mailer'), cron = require('../api/cron-reminders').makeHandler;
const ENV = { RESEND_API_KEY: 're_test_123', EMAIL_FROM: 'Mediary <hello@example.com>', EMAIL_REPLY_TO: 'help@example.com', PUBLIC_APP_URL: 'https://app.example.com', BILLING_DB_SECRET: 'db-secret-0123456789abcdef-0123', CRON_SECRET: 'cron-secret-0123456789', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk', SUPPORT_EMAIL: 'support@example.com' };
function world(o = {}) {
  const W = { sent: [], results: [], rows: [{ id: 'n1', kind: 'payment_received', class: 'receipt', title: 'Payment received: <Starter>', body: 'Receipt MED-000001', link: '#plan', email: 'ada@example.com', name: 'Ada Obi' }, { id: 'n2', kind: 'renewal_due', class: 'reminder', title: 'Your plan ends soon', body: '', link: '#plan', email: 'bad-address', name: null }], swept: 0, ...o };
  W.fetch = async (u, op = {}) => { const j = (c, b) => ({ ok: c < 300, status: c, text: async () => JSON.stringify(b) });
    if (u === 'https://api.resend.com/emails') { const b = JSON.parse(op.body); W.sent.push({ ...b, auth: op.headers.Authorization }); if (W.mailDown) return j(500, { message: 'provider down' }); return j(200, { id: 'e1' }); }
    if (u.includes('/rpc/notifications_sweep')) { if (JSON.parse(op.body).secret !== ENV.BILLING_DB_SECRET) return j(400, { message: 'Not allowed' }); W.swept++; return j(200, { created: 3 }); }
    if (u.includes('/rpc/notifications_claim_email')) { const b = JSON.parse(op.body); W.claimArgs = b; const r = W.rows; W.rows = []; return j(200, r); }
    if (u.includes('/rpc/notifications_email_result')) { W.results.push(JSON.parse(op.body)); return j(200, null); }
    return j(500, {}); };
  return W;
}
const run = (make, W, req, env = ENV) => new Promise(res => { const r = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { res({ code: this.statusCode, body: JSON.parse(b) }); } }; make({ fetch: W.fetch, env })(req, r).catch(e => res({ code: 599, body: { message: String(e) } })); });
(async () => {
  let W = world(), m = makeMailer(ENV, W.fetch);
  ok(m.configured() && !makeMailer({}, W.fetch).configured() && !makeMailer({ RESEND_API_KEY: 'x' }, W.fetch).configured(), 'email counts as set up only with both a key and a sender address');
  ok(m.absLink('#plan') === 'https://app.example.com/app#plan' && m.absLink(null) === 'https://app.example.com/app' && m.absLink('https://x.test/a') === 'https://x.test/a', 'links in emails are full addresses on your own domain');
  const msg = m.render(W.rows[0]);
  ok(!msg.html.includes('<Starter>') && msg.html.includes('&lt;Starter&gt;') && msg.html.includes('Hi Ada,') && msg.text.includes('Open Mediary: https://app.example.com/app#plan'), 'email text is escaped and personal; plain-text copy included');
  ok(msg.text.includes('record of your payment') && !m.render(W.rows[1]).text.includes('record of your payment') && m.render(W.rows[1]).text.includes('switch these emails off'), 'receipts say they are a record; reminders say how to switch them off');
  let e = null; try { await makeMailer({}, W.fetch).send('a@b.co', msg); } catch (x) { e = x; } ok(e && e.status === 503 && W.sent.length === 0, 'sending without setup is refused and nothing leaves');
  e = null; try { await m.send('not-an-email', msg); } catch (x) { e = x; } ok(e && W.sent.length === 0, 'a bad address is refused before the provider is contacted');
  // flush
  const r = await m.flush(W.fetch && ((name, args) => W.fetch('https://x.supabase.co/rest/v1/rpc/' + name, { method: 'POST', headers: {}, body: JSON.stringify(args) }).then(x => x.text()).then(t => t ? JSON.parse(t) : null)));
  ok(r.claimed === 2 && r.sent === 1 && r.failed === 1, 'flush sends the good one and reports the bad address as failed');
  ok(W.sent[0].to[0] === 'ada@example.com' && W.sent[0].from === ENV.EMAIL_FROM && W.sent[0].reply_to === ENV.EMAIL_REPLY_TO && W.sent[0].auth === 'Bearer re_test_123', 'the email goes from your own address with the reply-to, using the key only in the server header');
  ok(W.results.length === 2 && W.results.find(x => x.nid === 'n1').ok === true && W.results.find(x => x.nid === 'n2').ok === false, 'each result is reported back to the database');
  ok(W.claimArgs.daily_cap === 90 && W.claimArgs.secret === ENV.BILLING_DB_SECRET, 'the daily cap (90, under the free plan 100) and the secret are sent');
  W = world({ mailDown: true }); const rpc = (name, args) => W.fetch('https://x.supabase.co/rest/v1/rpc/' + name, { method: 'POST', headers: {}, body: JSON.stringify(args) }).then(x => x.text()).then(t => t ? JSON.parse(t) : null);
  const r2 = await makeMailer(ENV, W.fetch).flush(rpc); ok(r2.sent === 0 && r2.failed === 2 && W.results.every(x => x.ok === false && /provider down|valid email/.test(x.err)), 'when the provider is down nothing is lost: each row is reported failed, to be retried');
  const r3 = await makeMailer({ ...ENV, RESEND_API_KEY: '' }, W.fetch).flush(rpc); ok(!r3.configured && r3.claimed === 0, 'with email not set up, flush claims nothing (rows wait in the queue)');
  // cron
  W = world(); let c = await run(cron, W, { method: 'GET', headers: {} }); ok(c.code === 401 && W.swept === 0, 'daily job without the secret: refused, nothing run');
  c = await run(cron, W, { method: 'GET', headers: { authorization: 'Bearer wrong-secret-0000000000' } }); ok(c.code === 401 && W.swept === 0, 'daily job with a wrong secret: refused');
  c = await run(cron, W, { method: 'GET', headers: { authorization: 'Bearer ' + ENV.CRON_SECRET } }); ok(c.code === 200 && c.body.reminders_created === 3 && c.body.email.sent === 1 && W.swept === 1, 'daily job with the secret: reminders made, emails sent');
  c = await run(cron, world(), { method: 'GET', headers: { authorization: 'Bearer x' } }, { ...ENV, CRON_SECRET: '' }); ok(c.code === 503, 'with no CRON_SECRET the job refuses to run for anyone');
  c = await run(cron, world(), { method: 'GET', headers: { authorization: 'Bearer ' + ENV.CRON_SECRET } }, { ...ENV, RESEND_API_KEY: '' }); ok(c.code === 200 && c.body.email.configured === false, 'with email not set up the job still makes in-app reminders');
  c = await run(cron, world(), { method: 'DELETE', headers: {} }); ok(c.code === 405, 'daily job only answers GET/POST');
  console.log('\n' + n + ' checks passed');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
