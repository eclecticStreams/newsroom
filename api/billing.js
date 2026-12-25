'use strict';
/* Mediary billing service (one Vercel function; the browser never holds a Paystack key).
     GET  ?op=status                          is online payment set up on this server? (only yes/no, never a secret)
     POST {op:'checkout', plan, cycle}        asks the database to record a payment at the plan's own price, then opens a Paystack checkout. A downgrade is only scheduled (nothing is charged).
     POST {op:'verify', reference}            after the person returns from Paystack: asks Paystack itself, then the database confirms. The page the person lands on proves nothing.
   Every call carries the person's own sign-in token, so the database applies that person's own rights. The signed webhook is api/paystack-webhook.js. */
const { makeCore } = require('../lib/billing-core');

function makeHandler(deps) {
  const core = makeCore(deps), D = core.D, { ps, rpc, rows, settle } = core;
  const appUrl = req => (D.env.PUBLIC_APP_URL ? D.env.PUBLIC_APP_URL.replace(/\/+$/, '') : 'https://' + (req.headers['x-forwarded-host'] || req.headers.host || 'localhost')) + '/app';
  return async function handler(req, res) {
    const out = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
    try {
      const q = req.query || {}, body = req.body && typeof req.body === 'object' ? req.body : {};
      if (req.method === 'GET') return q.op === 'status' ? out(200, { paystack: { configured: ps.configured(), db_secret: !!D.env.BILLING_DB_SECRET, webhook_secret: !!D.env.PAYSTACK_WEBHOOK_SECRET, mode: /^sk_live_/.test(D.env.PAYSTACK_SECRET_KEY || '') ? 'live' : /^sk_test_/.test(D.env.PAYSTACK_SECRET_KEY || '') ? 'test' : null } }) : out(404, { message: 'Not found' });
      if (req.method !== 'POST') return out(405, { message: 'Method not allowed' });
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return out(401, { message: 'Sign in first' });
      const jwt = m[1];
      const LIMITS = { checkout: [10, 600], verify: [30, 600], cards_sync: [10, 600], mail_flush: [20, 600] };   // per person, per 10 minutes
      if (LIMITS[body.op] && !await core.allow('billing_' + body.op, LIMITS[body.op][0], LIMITS[body.op][1], jwt)) return out(429, { message: 'Too many attempts. Please wait a few minutes and try again.' });
      if (body.op === 'checkout') {
        const args = { plan: String(body.plan || ''), cyc: String(body.cycle || ''), auto_renew: body.auto_renew === true };
        if (typeof body.promo === 'string' && body.promo.trim()) args.promo = body.promo.trim().slice(0, 40);   // the database decides whether the code is valid
        const r = await rpc('billing_start_checkout', args, jwt);
        if (r.scheduled) return out(200, r);
        const fail = async (code, msg) => { try { if (D.env.BILLING_DB_SECRET) await rpc('billing_confirm_payment', { secret: D.env.BILLING_DB_SECRET, ref: r.reference, paid_kobo: 0, cur: r.currency, prov_status: 'failed' }, null); } catch (e) { } return out(code, { message: msg }); };
        if (!ps.configured() || !D.env.BILLING_DB_SECRET) return fail(503, 'Online payment is not set up on this server yet. Please contact Mediary.');
        let init; try { init = await ps.initialize(Object.assign({ email: r.email, amount: r.amount_kobo, currency: r.currency, reference: r.reference, callback_url: appUrl(req), metadata: { plan_id: r.plan_id, cycle: r.cycle, kind: r.kind, product: 'mediary' } }, r.auto_renew ? { channels: ['card'] } : {})); }
        catch (e) { return fail(502, 'Paystack could not start the payment: ' + e.message); }
        return out(200, { url: init.authorization_url, reference: r.reference, amount_kobo: r.amount_kobo, plan_name: r.plan_name });
      }
      if (body.op === 'verify') {
        const ref = String(body.reference || ''); if (!core.REF_RE.test(ref)) return out(400, { message: 'That payment reference is not valid' });
        const mine = await rows('payments?select=id,status&reference=eq.' + encodeURIComponent(ref), jwt);   // row-level security: a person only ever sees their own payments
        if (!mine.length) return out(404, { message: 'That payment was not found on your account' });
        const r = await settle(ref);
        if (r && r.status === 'review') await core.alerts.report('payment held for review', 'A payment was received that does not match what was recorded (' + ref + '). Open Console → Payments.');
        if (r && r.status === 'success' && !r.duplicate) await core.flushEmail();
        return out(200, { status: r.status, receipt_no: r.receipt_no || null, period_end: r.period_end || null, plan_id: r.plan_id || null });
      }
      if (body.op === 'cards_sync') { const n = await core.retireCards(); return out(200, { retired: n }); }   // after "remove card": tell Paystack now instead of waiting for the daily job
      if (body.op === 'mail_flush') { await rpc('platform_email_status', {}, jwt);   // the database refuses anyone but the platform owner
        return out(200, await core.flushEmail(30)); }
      return out(400, { message: 'Unknown request' });
    } catch (e) { if (!e.status || e.status >= 500 && e.status !== 503) await core.alerts.report('billing error', (req.body && req.body.op || 'request') + ': ' + (e.message || 'unknown'));
      return out(e.status === 401 || e.status === 403 || e.status === 503 ? e.status : e.status === 400 || e.status === 409 ? 400 : 500, { message: e.message || 'Server error' }); }
  };
}
module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
