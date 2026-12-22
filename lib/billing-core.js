'use strict';
/* Shared by api/billing.js and api/paystack-webhook.js.
   The one rule: a payment is only ever believed after THIS SERVER has asked Paystack about the reference itself, and the database then checks the
   amount and currency against what it recorded at checkout. A browser "success" page, or a webhook body, can never activate anything alone. */
const { client } = require('./paystack');
const { makeMailer } = require('./mailer');
const { makeAlerts } = require('./alerts');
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
    const res = await rpc('billing_confirm_payment', { secret: D.env.BILLING_DB_SECRET, ref: reference, paid_kobo: Number.isFinite(+tx.amount) ? Math.round(+tx.amount) : null, cur: tx.currency || null,
      prov_status: String(tx.status || 'unknown'), chan: tx.channel || null, paid_when: tx.paid_at || null }, null);
    if (res && res.status === 'success' && !res.duplicate) await saveMethod(reference, tx);
    return res;
  }
  /* keep the card for automatic renewal. The database only keeps it if the person ticked the box at checkout AND Paystack says it is reusable. Best effort: it can never undo a payment. */
  async function saveMethod(reference, tx) {
    const a = tx && tx.authorization; if (!a || !a.authorization_code) return;
    try { await rpc('billing_save_method', { secret: D.env.BILLING_DB_SECRET, ref: reference, auth_code: a.authorization_code, cust_email: (tx.customer && tx.customer.email) || null, reusable: a.reusable === true,
      brand: String(a.card_type || a.brand || '').trim() || null, last4: a.last4 || null, exp_m: a.exp_month || null, exp_y: a.exp_year || null, bank_: a.bank || null }, null); } catch (e) { }
  }
  /* tell Paystack to forget cards that were removed (or whose account was deleted) */
  async function retireCards() {
    let n = 0; if (!ps.configured() || !D.env.BILLING_DB_SECRET) return n;
    const list = await rpc('billing_retired_methods', { secret: D.env.BILLING_DB_SECRET }, null);
    for (const c of list || []) { try { await ps.deactivateAuthorization(c.auth_code); } catch (e) { if (!e.paystack) continue; } try { await rpc('billing_retired_done', { secret: D.env.BILLING_DB_SECRET, rid: c.id }, null); n++; } catch (e) { } }
    return n;
  }
  /* the daily renewal run: settle charges Paystack had not answered, charge what is due, then retire removed cards */
  async function runAutoRenewals(max) {
    const out = { due: 0, charged: 0, failed: 0, pending: 0, errors: 0, settled: 0, cards_retired: 0 };
    if (!ps.configured() || !D.env.BILLING_DB_SECRET) { out.skipped = true; return out; }
    const S = D.env.BILLING_DB_SECRET, failIt = (ref, why) => rpc('billing_charge_failed', { secret: S, ref, reason: String(why || '').slice(0, 150) }, null);
    for (const ref of await rpc('billing_pending_auto', { secret: S }, null) || []) {
      try { const tx = await ps.verify(ref);
        if (tx && tx.status === 'success') { await settle(ref); out.settled++; } else if (tx && ['failed', 'abandoned', 'reversed'].includes(tx.status)) { await failIt(ref, tx.gateway_response || tx.status); out.settled++; } } catch (e) { if (e.paystack) { try { await failIt(ref, e.message); out.settled++; } catch (x) { } } }
    }
    for (const d of await rpc('billing_due_charges', { secret: S, max_n: max || 20 }, null) || []) {
      out.due++;
      try {
        const c = await ps.chargeAuthorization({ authorization_code: d.auth_code, email: d.email, amount: d.amount_kobo, currency: d.currency, reference: d.reference, metadata: { product: 'mediary', auto: true } });
        const st = String((c && c.status) || '');
        if (st === 'success') { const r = await settle(d.reference); if (r && r.status === 'success') out.charged++; else out.failed++; }
        else if (['pending', 'ongoing', 'processing', 'queued'].includes(st)) out.pending++;
        else { await failIt(d.reference, (c && c.gateway_response) || st); out.failed++; }
      } catch (e) {
        if (e.paystack) { try { await failIt(d.reference, e.message); } catch (x) { } out.failed++; } else out.errors++;   // a network problem is not a declined card: it stays pending and is checked with Paystack next run
      }
    }
    try { out.cards_retired = await retireCards(); } catch (e) { }
    return out;
  }
  const mail = makeMailer(D.env, D.fetch);
  /* send any waiting emails (receipts first). Best effort: it can never make a payment fail; whatever is not sent is retried by the daily job */
  async function flushEmail(max) { try { return await mail.flush(rpc, { max: max || 5 }); } catch (e) { return { error: true }; } }
  const alerts = makeAlerts(D.env, mail, () => D.now().getTime());
  /* 1.22.0: per-person request limit, counted by the database. If the limiter itself cannot answer, the request goes ahead (a limiter must never break payments). */
  async function allow(key, max, windowS, jwt) { try { return (await rpc('rate_limit_me', { k: key, max_n: max, window_s: windowS }, jwt)) !== false; } catch (e) { return e.status === 401 ? (() => { throw e; })() : true; } }
  return { D, cfg, ps, rpc, rows, settle, mail, alerts, allow, flushEmail, runAutoRenewals, retireCards, REF_RE };
}
module.exports = { makeCore, REF_RE };
