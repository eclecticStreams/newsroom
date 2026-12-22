'use strict';
/* A one-pixel counter for the public pages (1.21.0). It adds 1 to today's count for one known page name. No cookie, no address, no device,
   and nothing is counted when the browser sends Do Not Track. Always answers with the same tiny picture, so a slow database never slows a page. */
const D = require('../lib/site-data');
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const KEYS = ['landing', 'pricing', 'partners'];

function makeHandler(deps) {
  const track = (deps && deps.track) || D.track;
  return async function handler(req, res) {
    try {
      const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams), k = String(Array.isArray(q.k) ? q.k[0] : q.k || '');
      const dnt = String(req.headers['dnt'] || '') === '1' || String(req.headers['sec-gpc'] || '') === '1';
      if (KEYS.includes(k) && !dnt && req.method === 'GET') { try { await track(k); } catch (e) { /* counting is a nicety, never an error */ } }
    } catch (e) { /* ignore */ }
    res.statusCode = 200; res.setHeader('Content-Type', 'image/gif'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Length', GIF.length); res.end(GIF);
  };
}
module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
