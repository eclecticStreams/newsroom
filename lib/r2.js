'use strict';
/* Cloudflare R2 request signing (AWS Signature V4, "query string" form). No packages: only Node's crypto.
   A signed link lets the browser upload ONE named file for a few minutes; the secret key never leaves the server. */
const crypto = require('crypto');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const sha = d => crypto.createHash('sha256').update(d).digest('hex');
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = p => p.split('/').map(enc).join('/');

function presign(o) {
  const region = o.region || 'auto', service = 's3', expires = o.expires || 300, now = o.now || new Date();
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, ''), date = amz.slice(0, 8), scope = date + '/' + region + '/' + service + '/aws4_request';
  const q = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': o.accessKey + '/' + scope, 'X-Amz-Date': amz, 'X-Amz-Expires': String(expires), 'X-Amz-SignedHeaders': 'host' };
  Object.assign(q, o.query || {});
  const cq = Object.keys(q).sort().map(k => enc(k) + '=' + enc(q[k])).join('&');
  const canonical = [o.method, encPath(o.path), cq, 'host:' + o.host + '\n', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const sts = ['AWS4-HMAC-SHA256', amz, scope, sha(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + o.secret, date), region), service), 'aws4_request');
  return 'https://' + o.host + encPath(o.path) + '?' + cq + '&X-Amz-Signature=' + hmac(key, sts).toString('hex');
}
const R2 = {
  configured: env => !!(env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET),
  url(env, method, key, extra) {
    return presign(Object.assign({ method, host: env.R2_ACCOUNT_ID + '.r2.cloudflarestorage.com', path: '/' + env.R2_BUCKET + '/' + key, accessKey: env.R2_ACCESS_KEY_ID, secret: env.R2_SECRET_ACCESS_KEY, region: 'auto' }, extra || {}));
  }
};
module.exports = { presign, R2 };
