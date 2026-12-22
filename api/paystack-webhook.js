'use strict';
/* Paystack webhook (set its URL in the Paystack dashboard to https://YOUR-APP/api/paystack-webhook).
   1. The signature must be valid (see lib/paystack.js), otherwise 401 and nothing is read.
   2. Only "charge.success" is acted on; everything else is acknowledged and ignored.
   3. The body is NOT trusted: only the reference is taken from it, and this server asks Paystack for the real amount, currency and status.
   4. The database applies it once per reference (a replay changes nothing) and refuses an amount that is not what checkout recorded.
   Answers 200 for anything that is finished (paid, duplicate, unknown, ignored) so Paystack stops retrying; answers 500 only when something could be retried later. */
const { makeCore } = require('../lib/billing-core');
const { verifySignature } = require('../lib/paystack');

async function rawBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  if (typeof req.body === 'string') return req.body;
  if (req.rawBody) return String(req.rawBody);
  if (req.body === undefined && typeof req.on === 'function') return new Promise((ok, no) => { const c = []; req.on('data', d => c.push(Buffer.from(d))); req.on('end', () => ok(Buffer.concat(c).toString('utf8'))); req.on('error', no); });
  return req.body && typeof req.body === 'object' ? JSON.stringify(req.body) : '';   // last resort when the platform already parsed it
}

function makeHandler(deps) {
  const core = makeCore(deps), D = core.D;
  return async function handler(req, res) {
    const out = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
    try {
      if (req.method !== 'POST') return out(405, { message: 'Method not allowed' });
      const raw = await rawBody(req);
      const sig = verifySignature(raw, req.headers, D.env, Math.floor(D.now().getTime() / 1000));
      if (!sig.ok) return out(401, { message: 'Invalid signature' });
      let ev; try { ev = JSON.parse(raw); } catch (e) { return out(400, { message: 'Not JSON' }); }
      if (!ev || ev.event !== 'charge.success') return out(200, { ignored: true });
      const ref = ev.data && ev.data.reference;
      if (typeof ref !== 'string' || !core.REF_RE.test(ref)) return out(200, { ignored: true });   // not one of ours (the Paystack account may serve other things)
      const r = await core.settle(ref);
      if (r && r.status === 'review') await core.alerts.report('payment held for review', 'A payment was received that does not match what was recorded (' + ref + '). Open Console → Payments.');
      if (r && r.status === 'success' && !r.duplicate) await core.flushEmail();
      return out(200, { status: r.status, duplicate: !!r.duplicate });
    } catch (e) { if (e.status !== 503) await core.alerts.report('payment webhook error', e.message || 'unknown');
      return out(e.status === 503 ? 503 : 500, { message: e.message || 'Server error' }); }
  };
}
module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
module.exports.config = { api: { bodyParser: false } };   // Vercel: keep the raw bytes Paystack signed
