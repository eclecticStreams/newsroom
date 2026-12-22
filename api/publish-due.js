'use strict';
/* Publishes scheduled stories whose time has come (database function publish_due_stories).
   Call it from a free external timer (for example cron-job.org, every 5 minutes) with the header  Authorization: Bearer <CRON_SECRET>.
   Vercel Hobby cron runs only once a day, so without this the public site still publishes due stories whenever a page is built,
   and the app does it once a minute while an editor has it open. Safe to call as often as you like. */
const crypto = require('crypto');
const D = require('../lib/site-data');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function makeHandler(deps) {
  const env = (deps && deps.env) || process.env, publish = (deps && deps.publishDue) || D.publishDue;
  return async function handler(req, res) {
    const out = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
    try {
      if (req.method !== 'GET' && req.method !== 'POST') return out(405, { message: 'Method not allowed' });
      const want = env.CRON_SECRET;
      if (!want || want.length < 16) return out(503, { message: 'CRON_SECRET is not set (use at least 16 characters)' });
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
      if (!m || !same(m[1], want)) return out(401, { message: 'Not allowed' });
      const n = await publish();
      return out(200, { published: Number(n) || 0 });
    } catch (e) { return out(500, { message: e.message || 'Server error' }); }
  };
}
module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
