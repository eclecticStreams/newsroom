'use strict';
/* Daily job (Vercel Cron, see vercel.json): 1. make the day's reminder notifications (renewal due, grace, plan ended), 2. send the waiting emails.
   Vercel sends "Authorization: Bearer <CRON_SECRET>" when the CRON_SECRET environment variable exists. Without the right secret this does nothing.
   Safe to call twice: reminders are recorded once each, and emails are claimed once each. */
const crypto = require('crypto');
const D2 = require('../lib/site-data');
const { makeCore } = require('../lib/billing-core');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function makeHandler(deps) {
  const core = makeCore(deps), D = core.D;
  return async function handler(req, res) {
    const out = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
    try {
      if (req.method !== 'GET' && req.method !== 'POST') return out(405, { message: 'Method not allowed' });
      const want = D.env.CRON_SECRET;
      if (!want || want.length < 16) return out(503, { message: 'CRON_SECRET is not set (use at least 16 characters)' });
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
      if (!m || !same(m[1], want)) return out(401, { message: 'Not allowed' });
      if (!D.env.BILLING_DB_SECRET) return out(503, { message: 'BILLING_DB_SECRET is not set' });
      let renew = { skipped: true }; try { renew = await core.runAutoRenewals(30); } catch (e) { renew = { error: e.message }; }   // charges first, so the reminders below see the new end dates
      let founding = { skipped: true }; try { founding = await core.rpc('founding_sweep', { secret: D.env.BILLING_DB_SECRET }, null); } catch (e) { founding = { error: e.message }; }   // expire rewards, pause lapsed partners, discount-ending reminders
      let trials = { skipped: true }; try { trials = await core.rpc('trial_sweep', { secret: D.env.BILLING_DB_SECRET }, null); } catch (e) { trials = { error: e.message }; }   // trial ending reminders and ending
      let sched = { skipped: true }; try { sched = { published: Number(await D2.publishDue()) || 0 }; } catch (e) { sched = { error: e.message }; }   // scheduled stories (safety net: the site and app also do this)
      const sweep = await core.rpc('notifications_sweep', { secret: D.env.BILLING_DB_SECRET }, null);
      let occasions = { skipped: true }; try { occasions = { sent: Number(await core.rpc('occasions_sweep', { secret: D.env.BILLING_DB_SECRET }, null)) || 0 }; } catch (e) { if (e.status !== 404) occasions = { error: e.message }; }   // greetings and birthdays due today
      let mailOut = { configured: core.mail.configured(), claimed: 0, sent: 0, failed: 0 };
      if (mailOut.configured) mailOut = await core.mail.flush(core.rpc, { max: 90 });
      const fails = []; [['automatic renewals', renew], ['founding sweep', founding], ['trial sweep', trials], ['scheduled publishing', sched], ['greetings and birthdays', occasions]].forEach(x => { if (x[1] && x[1].error) fails.push({ job: x[0], error: x[1].error }); });
      if (mailOut.failed > 0) fails.push({ job: 'email sending', error: mailOut.failed + ' email(s) could not be sent' });
      if (renew && renew.errors > 0) fails.push({ job: 'automatic renewals', error: renew.errors + ' renewal(s) hit a system error' });
      let health = null; try { health = await core.rpc('ops_digest', { secret: D.env.BILLING_DB_SECRET }, null); } catch (e) { fails.push({ job: 'health summary', error: e.message }); }
      const alert = await core.alerts.digest(fails, health);
      return out(200, { alert, renewals: renew, founding, trials, scheduled: sched, occasions, reminders_created: sweep && sweep.created, email: mailOut });
    } catch (e) { return out(500, { message: e.message || 'Server error' }); }
  };
}
module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
