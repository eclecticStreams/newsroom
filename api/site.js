'use strict';
/* Mediary public newsroom — one Vercel function behind clean URLs (see vercel.json):
     /                              platform landing page (also /sitemap.xml and /robots.txt)
     /<outlet>/sitemap.xml          that outlet's sitemap
     /<outlet>                      outlet homepage            ?page=2 for older stories
     /<outlet>/category/<category>  category page
     /<outlet>/story/<slug>         story page
     /article/<slug>                old graphic links -> redirected to the story page
   Only published stories are ever read. Responses are cached at the Vercel edge so readers do not hit Supabase each time. */
const D = require('../lib/site-data');
const R = require('../lib/site-render');
const P = require('../lib/site-pages');
const Y = require('../lib/site-styles');

const CACHE_OK = 'public, max-age=0, s-maxage=120, stale-while-revalidate=900';
const CACHE_404 = 'public, max-age=0, s-maxage=30';
const one = v => Array.isArray(v) ? v[0] : v;

function send(res, code, html, cache, extra, forms) {
  const dev = D.cfg().url, devOrigin = /^https:/.test(dev) ? '' : ' ' + new URL(dev).origin;
  res.statusCode = code;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // scripts are switched off outright, except our own two files: /outlet-app.js (reader app) and /outlet-bell.js (the notification count). Nothing inline ever runs.
  const app = html.includes('<link rel="manifest" href="/') ? "; script-src 'self'; manifest-src 'self'; worker-src 'self'" : html.includes('<script src="/outlet-bell.js"') ? "; script-src 'self'" : '';
  res.setHeader('Content-Security-Policy', `default-src 'none'; img-src https: data:${devOrigin}; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; base-uri 'none'; form-action ${forms ? "'self'" : "'none'"}; frame-ancestors 'self'${app}`);
  Object.entries(extra || {}).forEach(([k, v]) => res.setHeader(k, v));
  res.end(html);
}
function sendText(res, code, body, type, cache) {
  res.statusCode = code; res.setHeader('Content-Type', type + '; charset=utf-8'); res.setHeader('Cache-Control', cache); res.setHeader('X-Content-Type-Options', 'nosniff'); res.end(body);
}
function origin(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  const host = one(req.headers['x-forwarded-host']) || req.headers.host || '', proto = one(req.headers['x-forwarded-proto']) || (/^localhost|^127\./.test(host) ? 'http' : 'https');
  return /^[a-z0-9.:-]+$/i.test(host) ? proto + '://' + host : '';
}

async function flushMail() {
  if (!process.env.RESEND_API_KEY || !process.env.BILLING_DB_SECRET) return;
  try { await require('../lib/billing-core').makeCore().flushEmail(5); } catch (e) { /* the daily job sends whatever is left */ }
}

async function context(req, outlet, categories) {
  const dev = /^https:/.test(D.cfg().url) ? '' : new URL(D.cfg().url).origin, base = origin(req);
  const theme = R.makeTheme(outlet.brand, dev), bySlug = new Map(categories.map(c => [c.name, c.slug]));
  // ?style=… shows one of our looks without saving it (1.35.0); anything else is ignored
  const look = Y.pick(String(one((req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams)).style) || ''));
  if (look) theme.style = theme.preview = look;
  const name = (outlet.brand && String(outlet.brand.outletName || '').trim()) || outlet.name;
  return {
    outlet: { id: outlet.id, slug: outlet.slug, name: name.slice(0, 80) }, theme, dev, nav: categories.slice(0, 12), categories,
    abs: p => base + p, catSlug: c => bySlug.get(c || 'Other') || D.slugify(c || 'Other'),
    firstImage: list => { const s = list.find(x => R.safeUrl(x.photo_url, dev)); return s ? R.safeUrl(s.photo_url, dev) : ''; }
  };
}

/* the report form posts ordinary form fields; Vercel usually parses them, a plain Node server does not */
async function formBody(req) {
  let b = req.body;
  if (b == null) { let raw = ''; for await (const c of req) { raw += c; if (raw.length > 20000) break; } b = raw; }
  if (Buffer.isBuffer(b)) b = b.toString();
  if (typeof b === 'string') b = Object.fromEntries(new URLSearchParams(b.slice(0, 20000)));
  const out = {}; for (const k of ['reason', 'details', 'contact', 'website']) out[k] = String((b && b[k]) || '').replace(/\r\n/g, '\n');
  return out;
}

module.exports = async function handler(req, res) {
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  const route = one(q.route) || 'home', outletSlug = String(one(q.outlet) || '').toLowerCase();
  const page = Math.min(500, Math.max(1, parseInt(one(q.page), 10) || 1));
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !(req.method === 'POST' && route === 'report')) return send(res, 405, R.notFound(null, 'Not allowed.'), 'no-store', { Allow: 'GET, HEAD' });
    if (route === 'pricing') { let plans = []; try { plans = await D.publicPlans(); } catch (e) { return send(res, 503, R.unavailable(), 'no-store'); } let trial = null; try { trial = await D.trialPublic(); } catch (e) { }   // the page works without it (an older database has no trial function)
      return send(res, 200, P.pricing(plans, await D.withSupport(), trial), 'public, max-age=0, s-maxage=300, stale-while-revalidate=900'); }
    if (route === 'partners') { let f = null; try { f = await D.foundingPublic(); } catch (e) { return send(res, 503, R.unavailable(), 'no-store'); } return send(res, 200, P.partners(f, await D.withSupport()), 'public, max-age=0, s-maxage=60'); }
    if (route === 'terms' || route === 'privacy' || route === 'refunds' || route === 'help' || route === 'deleteaccount') {
      const app = one(q.app) === '1', env = await D.withSupport(), html = route === 'deleteaccount' ? P.deleteAccount(env) : P[route](env, app);
      return send(res, 200, app ? P.inApp(html) : html, 'public, max-age=0, s-maxage=600'); }
    /* proves to Android that the Play app and this website belong together (1.33.0). Fingerprints are public, not secrets. */
    if (route === 'assetlinks') {
      const pkg = String(process.env.ANDROID_PACKAGE_NAME || 'ng.com.mediary.app').trim();
      const prints = String(process.env.ANDROID_CERT_SHA256 || '').toUpperCase().split(/[,\s]+/).filter(x => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x));
      const body = prints.length ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: prints } }] : [];
      return sendText(res, 200, JSON.stringify(body), 'application/json', 'public, max-age=0, s-maxage=300'); }
    if (route === 'platform') return send(res, 200, P.landing(await D.withSupport()), 'public, max-age=300, s-maxage=3600');
    if (route === 'sitemap') return sendText(res, 200, P.sitemap(process.env, origin(req)), 'application/xml', 'public, max-age=300, s-maxage=3600');
    if (route === 'robots') return sendText(res, 200, P.robots(process.env, origin(req)), 'text/plain', 'public, max-age=300, s-maxage=3600');
    if (route === 'legacy') {
      const hit = await D.findLegacy(String(one(q.slug) || ''));
      return hit ? send(res, 301, '', 'public, max-age=0, s-maxage=600', { Location: `/${hit.outlet}/story/${hit.slug}` }) : send(res, 404, R.notFound(null, 'That story link is no longer available.'), CACHE_404);
    }
    if (route === 'notfound') return send(res, 404, R.notFound(null), CACHE_404);

    if (req.method !== 'POST') try { await D.publishDue(); } catch (e) { /* scheduled stories are only a nicety here: an older database has no such function, or Supabase is slow */ }   // 1.18.0: publish anything whose time has come before this page is built
    const outlet = await D.getOutlet(outletSlug);
    if (!outlet) return send(res, 404, R.notFound(null, 'We could not find that newsroom.'), CACHE_404);
    const cats = await D.getCategories(outlet.id), ctx = await context(req, outlet, cats);
    if (route === 'home' || route === 'category' || route === 'story') try { ctx.latest = (await D.getStories(outlet.id, { page: 1 })).stories.slice(0, 6); } catch (e) { /* the bell just lists notices */ }

    if (route === 'outletmanifest') return ctx.theme.app ? sendText(res, 200, R.manifest(ctx), 'application/manifest+json', 'public, max-age=300, s-maxage=300') : send(res, 404, R.notFound(ctx), CACHE_404);
    if (route === 'outletsitemap') return sendText(res, 200, R.sitemapXml(ctx, await D.sitemapStories(outlet.id), cats), 'application/xml', CACHE_OK);
    if (route === 'home') return send(res, 200, R.homePage(ctx, Object.assign(await D.getStories(outlet.id, { page }), { page })), CACHE_OK);
    if (route === 'category') {
      const cat = cats.find(c => c.slug === String(one(q.cat) || '').toLowerCase());
      if (!cat) return send(res, 404, R.notFound(ctx, 'We could not find that section.'), CACHE_404);
      return send(res, 200, R.categoryPage(ctx, cat, Object.assign(await D.getStories(outlet.id, { category: cat.name, page }), { page })), CACHE_OK);
    }
    if (route === 'report') {
      const s = await D.getStory(outlet.id, String(one(q.slug) || '').toLowerCase());
      if (!s) return send(res, 404, R.notFound(ctx, 'That story is not available. It may have been unpublished.'), CACHE_404);
      if (req.method !== 'POST') return send(res, 200, R.reportPage(ctx, s), 'no-store', null, true);
      const f = await formBody(req);
      if (f.website) return send(res, 200, R.reportDone(ctx, s, 'ok'), 'no-store');   // the hidden field only a robot fills in
      if (!R.REASONS[f.reason]) return send(res, 422, R.reportPage(ctx, s, f, 'Choose what is wrong with the story.'), 'no-store', null, true);
      let result;
      try { result = await D.reportStory(outlet.slug, s.slug, f.reason, f.details.slice(0, 1000), f.contact.slice(0, 120)); }
      catch (e) { console.error('report', e && e.message); return send(res, 503, R.reportPage(ctx, s, f, 'Your report could not be sent just now. Please try again in a little while.'), 'no-store', null, true); }
      if (result === 'ok') await flushMail();   // tell the newsroom now rather than at the next daily job
      return send(res, result === 'busy' ? 429 : 200, R.reportDone(ctx, s, result), 'no-store');
    }
    if (route === 'story') {
      const s = await D.getStory(outlet.id, String(one(q.slug) || '').toLowerCase());
      if (!s) return send(res, 404, R.notFound(ctx, 'That story is not available. It may have been unpublished.'), CACHE_404);
      return send(res, 200, R.storyPage(ctx, s, await D.getRelated(outlet.id, s, 3)), CACHE_OK);
    }
    return send(res, 404, R.notFound(null), CACHE_404);
  } catch (e) {
    console.error('site error', route, e && e.message);
    return send(res, 503, R.unavailable(), 'no-store');
  }
};
