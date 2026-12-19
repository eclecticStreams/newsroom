'use strict';
/* Paystack helpers (v1.12.0). Nothing here is ever sent to the browser.
   Secrets come only from Vercel environment variables: PAYSTACK_SECRET_KEY (sk_live_… / sk_test_…), PAYSTACK_WEBHOOK_SECRET (optional, whsec_…), BILLING_DB_SECRET. */
const crypto = require('crypto');
const API = 'https://api.paystack.co';
const hmac512 = (key, data) => crypto.createHmac('sha512', key).update(data).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/* Checks that a webhook really came from Paystack. Two signature styles are accepted, because Paystack is moving from one to the other:
   - Paystack-Signature: "t=<unix seconds>,v1=<key id>:<hex>"  = HMAC-SHA512 over "<t>.<raw body>" with the whsec_ signing secret (rejected if t is more than 5 minutes off)
   - X-Paystack-Signature (older): HMAC-SHA512 of the raw body with the secret key
   Either one being valid is enough. The comparison is constant-time. */
function verifySignature(raw, headers, env, nowSec) {
  const h = {}; Object.keys(headers || {}).forEach(k => { h[k.toLowerCase()] = headers[k]; });
  raw = typeof raw === 'string' ? raw : '';
  const now = nowSec == null ? Math.floor(Date.now() / 1000) : nowSec;
  const nh = h['paystack-signature'], wh = env.PAYSTACK_WEBHOOK_SECRET;
  if (nh && wh) {
    const parts = String(nh).split(',').map(s => s.trim()), t = (parts.find(p => p.startsWith('t=')) || '').slice(2);
    if (/^\d+$/.test(t) && Math.abs(now - +t) <= 300) {
      const want = hmac512(wh, t + '.' + raw);
      for (const p of parts.filter(p => p.startsWith('v1='))) { const v = p.slice(3), sig = v.includes(':') ? v.slice(v.lastIndexOf(':') + 1) : v; if (safeEq(sig, want)) return { ok: true, scheme: 'v1' }; }
    }
  }
  const lh = h['x-paystack-signature'], sk = env.PAYSTACK_SECRET_KEY;
  if (lh && sk && safeEq(String(lh).toLowerCase(), hmac512(sk, raw))) return { ok: true, scheme: 'legacy' };
  return { ok: false };
}

function client(env, fetchFn) {
  async function call(method, path, body) {
    const r = await fetchFn(API + path, { method, headers: { Authorization: 'Bearer ' + env.PAYSTACK_SECRET_KEY, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { }
    if (!r.ok || !j || j.status !== true) { const e = new Error((j && j.message) || 'Paystack did not accept the request'); e.status = r.status; e.paystack = true; throw e; }
    return j.data;
  }
  return {
    configured: () => /^sk_(live|test)_\S{8,}$/.test(env.PAYSTACK_SECRET_KEY || ''),
    initialize: p => call('POST', '/transaction/initialize', p),
    verify: ref => call('GET', '/transaction/verify/' + encodeURIComponent(ref)),
    chargeAuthorization: p => call('POST', '/transaction/charge_authorization', p),            // renews with a saved card (only works for authorizations Paystack marked reusable)
    deactivateAuthorization: code => call('POST', '/customer/deactivate_authorization', { authorization_code: code })
  };
}
module.exports = { verifySignature, client, hmac512 };
