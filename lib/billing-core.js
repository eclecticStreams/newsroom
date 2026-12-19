'use strict';
/* Shared by api/billing.js and api/paystack-webhook.js.
   The one rule: a payment is only ever believed after THIS SERVER has asked Paystack about the reference itself, and the database then checks the
   amount and currency against what it recorded at checkout. A browser "success" page, or a webhook body, can never activate anything alone. */
const { client } = require('./paystack');
const { makeMailer } = require('./mailer');
const REF_RE = /^MED-[A-Z0-9]{6,40}$/;

function makeCore(deps) {
  const D = Object.assign({ fetch: (...a) => fetch(...a), env: process.env, now: () => new Date() }, deps || {});
  const site = () => require('./site-data').cfg ? require('./site-data').cfg() : {};
  const cfg = () => ({ url: (D.env.SUPABASE_URL || site().url).replace(/\/+$/, ''), key: D.env.SUPABASE_PUBLISHABLE_KEY || site().key });
  const ps = client(D.env, D.fetch);
  /* jwt = the signed-in person's token (their own rights apply); without it the call is made as a visitor with the publishable key only */
  async function rpc(name, args, jwt) {
    const c = cfg(), h = { apikey: c.key, 'Content-Type': 'application/json' }; if (jwt) h.Authorization = 'Bearer ' + jwt;
    const r = await D.fetch(c.url + '/rest/v1/rpc/' + name, { method: 'POST', headers: h, body: JSON.stringify(args || {}) });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { }
    if (!r.ok) { const er = new Error((j && j.message) || 'Request refused'); er.status = r.status; throw er; }
    return j;
  }
  async function rows(path, jwt) {
    const c = cfg(), r = await D.fetch(c.url + '/rest/v1/' + path, { headers: { apikey: c.key, Authorization: 'Bearer ' + jwt, Accept: 'application/json' } });
    if (!r.ok) { const er = new Error('Request refused'); er.status = r.status; throw er; }
    return r.json();
  }
  /* ask Paystack, then let the database decide */
  async function settle(reference) {
    if (!ps.configured()) { const e = new Error('Online payment is not set up on this server yet'); e.status = 503; throw e; }
    if (!D.env.BILLING_DB_SECRET) { const e = new Error('The payment secret is missing on this server'); e.status = 503; throw e; }
    const tx = await ps.verify(reference);
    if (!tx || tx.reference !== reference) { const e = new Error('Paystack returned a different payment'); e.status = 502; throw e; }
    return rpc('billing_confirm_payment', { secret: D.env.BILLING_DB_SECRET, ref: reference, paid_kobo: Number.isFinite(+tx.amount) ? Math.round(+tx.amount) : null, cur: tx.currency || null,
      prov_status: String(tx.status || 'unknown'), chan: tx.channel || null, paid_when: tx.paid_at || null }, null);
  }
  const mail = makeMailer(D.env, D.fetch);
  /* send any waiting emails (receipts first). Best effort: it can never make a payment fail; whatever is not sent is retried by the daily job */
  async function flushEmail(max) { try { return await mail.flush(rpc, { max: max || 5 }); } catch (e) { return { error: true }; } }
  return { D, cfg, ps, rpc, rows, settle, mail, flushEmail, REF_RE };
}
module.exports = { makeCore, REF_RE };
