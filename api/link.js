'use strict';
/* Reads the public words of one post from its link (1.29.0), for the Social Post Studio.
     POST {url}  with the person's sign-in token  ->  {platform, url, name, handle, text, date, media, cut}
   Only X and TikTok publish this without a key (their oEmbed services). The address asked for is built here from the
   post number, never taken from the person, and nothing but plain words is sent back: no HTML, scripts, pictures or counts. */
const LIMIT = 200000;

function parse(input) {
  let u; try { u = new URL(String(input || '').trim()); } catch (e) { return null; }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.port) return null;
  const host = u.hostname.toLowerCase().replace(/^(www|mobile|m)\./, '');
  if (host === 'x.com' || host === 'twitter.com') {
    const m = /^\/(\w{1,15}|i\/web)\/status\/(\d{1,20})(\/|$)/.exec(u.pathname);
    return m ? { platform: 'x', url: `https://x.com/${m[1]}/status/${m[2]}` } : null;
  }
  if (host === 'tiktok.com') {
    const m = /^\/@([\w.]{1,30})\/(video|photo)\/(\d{1,25})(\/|$)/.exec(u.pathname);
    return m ? { platform: 'tiktok', url: `https://www.tiktok.com/@${m[1]}/${m[2]}/${m[3]}` } : null;
  }
  return null;
}
const ENDPOINT = { x: u => 'https://publish.x.com/oembed?omit_script=1&dnt=true&url=' + encodeURIComponent(u), tiktok: u => 'https://www.tiktok.com/oembed?url=' + encodeURIComponent(u) };

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return Object.prototype.hasOwnProperty.call(NAMED, e.toLowerCase()) ? NAMED[e.toLowerCase()] : m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n <= 0x10ffff ? String.fromCodePoint(n) : m;
});
const plain = html => decode(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
const str = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n) : '';
const handleFrom = (authorUrl, re) => { const m = re.exec(str(authorUrl, 200)); return m ? '@' + m[1] : ''; };

/* Turn the service's answer into words only. Missing things stay empty; nothing is guessed. */
function read(post, j) {
  const out = { platform: post.platform, url: post.url, name: str(j.author_name, 80), handle: '', text: '', date: '', media: false, cut: false };
  if (post.platform === 'x') {
    out.handle = handleFrom(j.author_url, /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/(\w{1,15})\/?$/i);
    const html = String(j.html || ''), p = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html);
    let text = p ? plain(p[1]) : '';
    out.media = /pic\.(twitter|x)\.com\/\w+/.test(text);
    text = text.replace(/\s*pic\.(twitter|x)\.com\/\w+/g, '').trim();
    out.text = text.slice(0, 4000); out.cut = /…(\s*https:\/\/t\.co\/\w+)?$/.test(text);
    const d = /<a\b[^>]*>([^<]{1,40})<\/a>\s*<\/blockquote>/i.exec(html);
    if (d && /\d{4}/.test(d[1])) out.date = str(plain(d[1]), 40);
  } else {
    out.handle = handleFrom(j.author_url, /^https:\/\/www\.tiktok\.com\/@([\w.]{1,30})\/?$/i);
    out.text = str(j.title, 4000); out.media = true;
  }
  return out;
}

function makeHandler(deps) {
  const D = Object.assign({ fetch: (...a) => fetch(...a), env: process.env }, deps || {});
  const cfg = () => ({ url: (D.env.SUPABASE_URL || require('../lib/site-data').cfg().url).replace(/\/+$/, ''), key: D.env.SUPABASE_PUBLISHABLE_KEY || require('../lib/site-data').cfg().key });
  return async function handler(req, res) {
    const out = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
    try {
      if (req.method !== 'POST') return out(405, { message: 'Method not allowed' });
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return out(401, { message: 'Sign in first' });
      const c = cfg(), who = await D.fetch(c.url + '/auth/v1/user', { headers: { apikey: c.key, Authorization: 'Bearer ' + m[1] } });
      if (!who.ok) return out(401, { message: 'Sign in again' });
      const post = parse(req.body && req.body.url);
      if (!post) return out(422, { message: 'Only links to a single X or TikTok post can be read. For anything else, use screenshots.' });
      const label = post.platform === 'x' ? 'X' : 'TikTok';
      const failed = () => out(502, { message: label + ' did not give this post. It may be private or deleted. Use screenshots instead.' });
      let j;
      try {
        const r = await D.fetch(ENDPOINT[post.platform](post.url), { redirect: 'error', signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } });
        if (!r.ok) return failed();
        const body = await r.text(); if (body.length > LIMIT) return failed();
        j = JSON.parse(body);
      } catch (e) { return failed(); }
      const got = read(post, j || {});
      if (!got.text && !got.name) return failed();
      return out(200, got);
    } catch (e) { return out(500, { message: 'The link could not be read just now. Use screenshots instead.' }); }
  };
}
module.exports = makeHandler();
module.exports.makeHandler = makeHandler;
module.exports.parse = parse;
module.exports.read = read;
