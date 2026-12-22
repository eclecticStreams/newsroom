'use strict';
/* Mediary owner alerts (1.22.0). When something on the server breaks, the platform owner gets an email, so a failure is not discovered by a customer first.
   Settings (Vercel only): ALERT_EMAIL (who gets it; falls back to SUPPORT_EMAIL), plus the usual email settings (RESEND_API_KEY, EMAIL_FROM).
   Rules: never throws, never blocks a payment; the same kind of alert is sent at most once every 30 minutes per server instance; anything that looks like a key or token is removed before sending. */
const { esc } = require('./mailer');
const GAP_MS = 30 * 60 * 1000;
const scrub = s => String(s == null ? '' : s)
  .replace(/\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]+/g, '[key]').replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi, 'Bearer [hidden]')
  .replace(/eyJ[A-Za-z0-9._-]{16,}/g, '[token]').replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, '[key]').slice(0, 600);

function makeAlerts(env, mailer, nowFn) {
  env = env || process.env; const now = nowFn || (() => Date.now()); const last = new Map();
  const to = () => String(env.ALERT_EMAIL || env.SUPPORT_EMAIL || '').trim();
  const ready = () => !!(mailer && mailer.configured() && to());
  async function send(subject, lines) {
    const text = lines.join('\n') + '\n\nThis is an automatic message from your Mediary server.';
    const html = '<div style="font-family:Arial,sans-serif;max-width:560px;color:#17181c"><h2 style="font-size:17px">' + esc(subject) + '</h2><p style="line-height:1.6">' + lines.map(esc).join('<br>') +
      '</p><p style="font-size:12px;color:#777">This is an automatic message from your Mediary server.</p></div>';
    await mailer.send(to(), { subject, text, html });
  }
  /* one problem, sent now (limited per kind) */
  async function report(kind, detail) {
    try {
      if (!ready()) return { sent: false, reason: 'not set up' };
      const t = now(), prev = last.get(kind); if (prev && t - prev < GAP_MS) return { sent: false, reason: 'recently sent' };
      last.set(kind, t);
      await send('[Mediary alert] ' + String(kind).slice(0, 60), ['What happened: ' + scrub(detail), 'When: ' + new Date(t).toISOString(), '', 'Check Vercel → Logs for the full picture.']);
      return { sent: true };
    } catch (e) { return { sent: false, reason: 'email failed' }; }
  }
  /* the daily summary: failures of today's jobs and the health numbers. Sent only when something needs a look. */
  async function digest(failures, d) {
    try {
      d = d || {}; failures = failures || [];
      const lines = [];
      if (failures.length) { lines.push('Jobs that failed today:'); failures.forEach(f => lines.push(' - ' + f.job + ': ' + scrub(f.error))); lines.push(''); }
      const watch = [['open_tickets', 'Support messages waiting for a reply'], ['payments_for_review', 'Payments held for review'], ['stuck_payments', 'Payments pending for over 2 hours'],
        ['failed_payments_24h', 'Failed payments (24h)'], ['emails_failed_24h', 'Emails that failed to send (24h)'], ['upload_errors_24h', 'Photo upload errors (24h)']];
      const need = watch.filter(w => Number(d[w[0]]) > 0);
      if (need.length) { lines.push('Needs a look:'); need.forEach(w => lines.push(' - ' + w[1] + ': ' + Number(d[w[0]]))); if (Number(d.open_tickets) > 0 && Number(d.oldest_open_hours) > 0) lines.push(' - Oldest waiting message: about ' + Number(d.oldest_open_hours) + ' hours'); lines.push(''); }
      if (!failures.length && !need.length) return { sent: false, reason: 'all quiet' };
      if (d.new_signups_24h != null) lines.push('New sign-ups (24h): ' + Number(d.new_signups_24h));
      if (!ready()) return { sent: false, reason: 'not set up' };
      await send('[Mediary] Daily check: ' + (failures.length ? failures.length + ' job problem(s)' : need.length + ' item(s) need a look'), lines);
      return { sent: true };
    } catch (e) { return { sent: false, reason: 'email failed' }; }
  }
  return { report, digest, ready, scrub };
}
module.exports = { makeAlerts, scrub };
