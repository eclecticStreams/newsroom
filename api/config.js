'use strict';
/* Public settings the page may show: support contacts and the optional CAPTCHA site key. Only values that are safe for anyone to see are ever sent here. */
module.exports = function handler(req, res) {
  const e = process.env;
  res.statusCode = 200; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'public, max-age=300');
  res.end(JSON.stringify({ support_email: e.SUPPORT_EMAIL || null, support_whatsapp: (e.SUPPORT_WHATSAPP || '').replace(/[^\d]/g, '') || null, captcha_site_key: e.CAPTCHA_SITE_KEY || null }));
};
