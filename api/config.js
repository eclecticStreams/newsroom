'use strict';
/* Public settings the page may show: support contacts and the optional CAPTCHA site key. Only values that are safe for anyone to see are ever sent here.
   Support details typed in the Owner Console fill in what Vercel settings leave empty (1.21.0). */
const D = require('../lib/site-data');
module.exports = async function handler(req, res) {
  const e = process.env; let s = {};
  try { s = await D.supportPublic(); } catch (x) { s = {}; }
  res.statusCode = 200; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'public, max-age=300');
  res.end(JSON.stringify({ support_email: e.SUPPORT_EMAIL || s.email || null, support_whatsapp: (e.SUPPORT_WHATSAPP || s.whatsapp || '').replace(/[^\d]/g, '') || null, hours: e.SUPPORT_HOURS || s.hours || null, captcha_site_key: e.CAPTCHA_SITE_KEY || null }));
};
