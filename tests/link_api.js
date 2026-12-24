// api/link.js with simulated X / TikTok answers (the real services are not reachable from the build machine).
const link = require('../api/link.js');
let fails = 0; const check = (ok, name) => { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) fails++; };
const X = { author_name: 'Sample Person', author_url: 'https://twitter.com/sample', html: '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">Open late &amp; free.<br>See <a href="https://t.co/a">#library</a> <a href="https://t.co/b">pic.twitter.com/Ab1</a></p>&mdash; Sample Person (@sample) <a href="https://twitter.com/sample/status/20">March 21, 2006</a></blockquote>\n<script src="x.js"></script>' };
const T = { author_name: 'Scout', author_url: 'https://www.tiktok.com/@scout', title: 'Hello <b>there</b>', html: '<script></script>' };
const calls = [];
const handler = (answer, userOk = true) => link.makeHandler({ env: { SUPABASE_URL: 'http://db', SUPABASE_PUBLISHABLE_KEY: 'k' }, fetch: async (u, o) => {
  calls.push([u, o]); if (u === 'http://db/auth/v1/user') return { ok: userOk };
  if (answer instanceof Error) throw answer; return { ok: answer !== null, text: async () => typeof answer === 'string' ? answer : JSON.stringify(answer) };
} });
const run = (h, url, o = {}) => new Promise(done => { const res = { setHeader() { }, end(b) { done([this.statusCode, JSON.parse(b)]); } }; h({ method: o.method || 'POST', headers: o.anon ? {} : { authorization: 'Bearer t' }, body: { url } }, res); });
(async () => {
  let [c, j] = await run(handler(X), 'https://mobile.twitter.com/sample/status/20?s=1');
  check(c === 200 && j.name === 'Sample Person' && j.handle === '@sample' && j.date === 'March 21, 2006' && j.url === 'https://x.com/sample/status/20', 'X post: author, handle, date, clean link');
  check(j.text === 'Open late & free.\nSee #library' && j.media === true && !('html' in j) && !('likes' in j), 'X post: words only, media flagged, no HTML or counts');
  check(calls.at(-1)[0].startsWith('https://publish.x.com/oembed?') && calls.at(-1)[1].redirect === 'error', 'only the fixed X address is asked, without following redirects');
  [c, j] = await run(handler(T), 'https://www.tiktok.com/@scout/video/123');
  check(c === 200 && j.handle === '@scout' && j.text === 'Hello <b>there</b>' && j.date === '', 'TikTok post: caption and author, no invented date');
  const bad = ['https://evil.com/a/status/1', 'https://x.com.evil.com/a/status/1', 'https://u@x.com/a/status/1', 'https://x.com:8/a/status/1', 'https://x.com/a', 'ftp://x.com/a/status/1', 'http://169.254.169.254/', 'https://vm.tiktok.com/abc', 'https://facebook.com/a/posts/1', 'nonsense', ''];
  let n = calls.length, all = true; for (const u of bad) { [c] = await run(handler(X), u); if (c !== 422) all = false; }
  check(all && calls.slice(n).every(x => x[0] === 'http://db/auth/v1/user'), 'other addresses are refused and never fetched');
  n = calls.length; [c] = await run(handler(X), 'https://x.com/a/status/1', { anon: true }); check(c === 401 && calls.length === n, 'signed-out people are refused');
  [c] = await run(handler(X, false), 'https://x.com/a/status/1'); check(c === 401, 'a bad sign-in is refused');
  [c] = await run(handler(X), 'https://x.com/a/status/1', { method: 'GET' }); check(c === 405, 'only POST');
  for (const [a, name] of [[null, 'refusal'], [new Error('timeout'), 'timeout'], ['<html>', 'non-JSON'], ['x'.repeat(300000), 'oversized answer'], [{}, 'empty answer']]) {
    [c, j] = await run(handler(a), 'https://x.com/a/status/1'); check(c === 502 && /screenshots/.test(j.message), 'service ' + name + ' points to screenshots');
  }
  console.log('fails=' + fails); process.exit(fails ? 1 : 0);
})();
