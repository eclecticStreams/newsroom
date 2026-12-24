'use strict';
// 1.33.0: the public pages and files the Google Play app depends on. No database needed.
const P = require('../lib/site-pages'), handler = require('../api/site'), v = require('../vercel.json');
let fails = 0; const ok = (c, m) => { console.log((c ? '  ok ' : '  FAIL ') + m); if (!c) fails++; };
const get = q => new Promise(done => { const h = {}; const res = { statusCode: 200, setHeader: (k, x) => { h[k.toLowerCase()] = x; }, end: b => done({ s: res.statusCode, h, t: String(b || '') }) }; handler({ method: 'GET', query: q, headers: { host: 'x' }, url: '/' }, res); });
(async () => {
  delete process.env.ANDROID_CERT_SHA256;
  let r = await get({ route: 'assetlinks' }); ok(r.s === 200 && r.t === '[]' && /json/.test(r.h['content-type']), 'assetlinks is empty until a fingerprint is set');
  const fp = Array(32).fill('AB').join(':');
  process.env.ANDROID_CERT_SHA256 = fp.toLowerCase() + ', nonsense';
  r = await get({ route: 'assetlinks' }); const j = JSON.parse(r.t); ok(j[0].target.package_name === 'ng.com.mediary.app' && j[0].target.sha256_cert_fingerprints.join() === fp, 'only well-formed fingerprints are published');
  const src = v.rewrites.map(x => x.source);
  ok(src.indexOf('/.well-known/assetlinks.json') > -1 && src.indexOf('/.well-known/assetlinks.json') < src.indexOf('/:outlet/:rest*') && src.indexOf('/help/delete-account') < src.indexOf('/:outlet/:rest*'), 'the new addresses come before the outlet catch-all');
  const d = P.deleteAccount({ SUPPORT_EMAIL: 's@x.ng' }); ok(d.includes('Delete my account') && d.includes('mailto:s@x.ng'), 'deletion page explains both ways');
  for (const [name, html] of [['help', P.help({}, true)], ['privacy', P.privacy({})], ['terms', P.terms({})], ['delete', d]]) ok(!/href="\/(pricing|partners|refunds)"|href="\/"/.test(P.inApp(html)), name + ' page has no way to pricing inside the app');
  ok(P.help({}).includes('I paid but') && !P.help({}, true).includes('I paid but') && P.help({}, true).includes('delete my account'), 'payment questions are only on the web Help page');
  console.log('fails=' + fails); process.exit(fails ? 1 : 0);
})();
