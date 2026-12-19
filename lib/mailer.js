'use strict';
/* Mediary email (1.13.0). Provider-independent: the rest of the code only calls send() and flush(); today the provider is Resend (https://resend.com).
   Settings live in Vercel only: RESEND_API_KEY, EMAIL_FROM (an address on your own domain, e.g. "Mediary <hello@yourdomain.com>"), EMAIL_REPLY_TO (optional), PUBLIC_APP_URL.
   Nothing here can break a payment: callers wrap flush() so a failed email is retried later and never blocks anything. */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function makeMailer(env, fetchFn) {
  const f = fetchFn || ((...a) => fetch(...a));
  env = env || process.env;
  const from = () => String(env.EMAIL_FROM || '').trim();
  const configured = () => !!(env.RESEND_API_KEY && from());
  const appUrl = () => (env.PUBLIC_APP_URL || '').replace(/\/+$/, '');
  /* "#plan" becomes a full link into the app */
  const absLink = l => !l ? appUrl() + '/app' : /^https?:\/\//i.test(l) ? l : appUrl() + '/app' + (l.charAt(0) === '#' ? l : '#' + l);

  function render(n) {
    const name = n.name ? String(n.name).split(' ')[0] : '', link = absLink(n.link), support = env.SUPPORT_EMAIL || '';
    const text = (name ? 'Hi ' + name + ',\n\n' : '') + n.title + '\n\n' + (n.body ? n.body + '\n\n' : '') + 'Open Mediary: ' + link + '\n\n' +
      (n.class === 'receipt' ? 'This is a record of your payment. Keep it for your books.\n' : 'You can switch these emails off under Notifications in Mediary.\n') + (support ? 'Need help? ' + support + '\n' : '') + '\nMediary: Manage. Create. Publish.';
    const html = '<!doctype html><html><body style="margin:0;background:#f4f4f1;font-family:Arial,Helvetica,sans-serif;color:#17181c"><div style="max-width:520px;margin:0 auto;padding:24px 16px">' +
      '<div style="font-weight:700;letter-spacing:.08em;font-size:13px;color:#555;margin-bottom:12px">MEDIARY</div>' +
      '<div style="background:#fff;border:1px solid #e3e3de;border-radius:10px;padding:22px">' + (name ? '<p style="margin:0 0 12px">Hi ' + esc(name) + ',</p>' : '') +
      '<h1 style="font-size:18px;line-height:1.3;margin:0 0 12px">' + esc(n.title) + '</h1>' + (n.body ? '<p style="margin:0 0 18px;line-height:1.55;color:#333">' + esc(n.body).replace(/\n/g, '<br>') + '</p>' : '') +
      '<a href="' + esc(link) + '" style="display:inline-block;background:#17181c;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600;font-size:14px">Open Mediary</a></div>' +
      '<p style="font-size:12px;color:#777;line-height:1.5;margin:14px 4px 0">' + (n.class === 'receipt' ? 'This is a record of your payment. Keep it for your books.' : 'You can switch these emails off under Notifications in Mediary.') + (support ? ' Need help? ' + esc(support) : '') + '</p></div></body></html>';
    return { subject: n.title, text, html };
  }

  async function send(to, msg) {
    if (!configured()) { const e = new Error('Email is not set up on this server'); e.status = 503; throw e; }
    if (!EMAIL_RE.test(String(to || ''))) throw new Error('No valid email address');
    const body = { from: from(), to: [to], subject: String(msg.subject).slice(0, 200), text: msg.text, html: msg.html };
    if (env.EMAIL_REPLY_TO) body.reply_to = env.EMAIL_REPLY_TO;
    const r = await f('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { }
    if (!r.ok) { const e = new Error((j && (j.message || j.error)) ? String(j.message || j.error).slice(0, 200) : 'Email provider refused (' + r.status + ')'); e.status = r.status; throw e; }
    return j;
  }

  /* take the queued notifications from the database, send each, report each result. Returns counts. */
  async function flush(rpc, opts) {
    opts = opts || {};
    const res = { configured: configured(), claimed: 0, sent: 0, failed: 0 };
    if (!res.configured || !env.BILLING_DB_SECRET) return res;
    const rows = await rpc('notifications_claim_email', { secret: env.BILLING_DB_SECRET, max_n: opts.max || 25, daily_cap: opts.cap || Number(env.EMAIL_DAILY_CAP) || 90 }, null);
    res.claimed = rows.length;
    for (const n of rows) {
      let ok = false, err = null;
      try { await send(n.email, render(n)); ok = true; } catch (e) { err = e.message; }
      try { await rpc('notifications_email_result', { secret: env.BILLING_DB_SECRET, nid: n.id, ok, err }, null); } catch (e) { }
      if (ok) res.sent++; else res.failed++;
    }
    return res;
  }
  return { configured, send, render, flush, absLink };
}
module.exports = { makeMailer, esc, EMAIL_RE };
