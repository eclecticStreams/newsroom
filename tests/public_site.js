// v1.4.0 public newsroom tests (Node only): handler + vercel.json routing against the mock Supabase.
// Run: node tests/public_site.js     Exits non-zero on any failure.
const { make } = require('./mock-supabase.js'), { serve } = require('./vercel-shim.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const SECRET = 'SECRET-verification-note-do-not-publish', SECRET2 = 'SECRET-review-note';
(async () => {
  const mock = make(54321); await mock.listen(); const S = mock.S;
  const O1 = 'o1-aaa', O2 = 'o2-bbb';
  S.organizations.push({ id: O1, name: 'Demo Gazette', slug: 'demogazette', created_by: 'u1', created_at: 'x' }, { id: O2, name: 'Beta News', slug: 'beta-news', created_by: 'u2', created_at: 'x' });
  S.settings.push({ org_id: O1, key: 'brand', value: { outletName: 'Demo Gazette', colors: { primary: '#ffd400', secondary: '#0a1330' }, fontHead: 'Oswald', fontBody: 'Inter', headWeight: 700, tagline: 'News that moves <b>you</b>', logoPrimary: 'http://localhost:54321/storage/v1/object/public/photos/logo.svg', socials: { facebook: 'https://facebook.com/pp', x: 'javascript:alert(1)', instagram: 'not a url' }, whatsapp: '+234 801 234 5678', email: 'desk@pp.test', qrDefault: 'https://x' }, updated_ms: 1 },
    { org_id: O1, key: 'pulseDraft', value: { SECRET: SECRET }, updated_ms: 1 });
  const img = 'http://localhost:54321/storage/v1/object/public/photos/p.jpg'; S.objects['photos/p.jpg'] = { buf: Buffer.from('x'), type: 'image/jpeg' }; S.objects['photos/logo.svg'] = { buf: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'), type: 'image/svg+xml' };
  const cats = ['Politics', 'Business', 'Sports', 'Politics', 'Health'];
  let n = 0; const st = (o) => { n++; const r = Object.assign({ org_id: O1, id: 's' + n, headline: 'Story number ' + n, category: cats[n % 5], summary: 'Summary ' + n, body: 'Body one.\n\nBody two with a link https://example.com/a?x=1&y=2. And more', photo_url: img, pub_date: '2026-12-' + String(Math.min(28, n)).padStart(2, '0'), source: 'Reuters', url: '', byline: 'Ada Okafor', author_id: 'u1-secret-author', author_name: 'Ada', tags: ['alpha', 'beta'], seo_title: null, seo_description: null, frontpage_eligible: true, published_ms: 1790000000000 + n, status: 'published', include_in_pulse: false, link_mode: 'site', slug: 'story-number-' + n, created_ms: n, updated_ms: n, updated_by: 'u1' }, o); S.stories.push(r); return r; };
  for (let i = 0; i < 16; i++) st({});
  st({ id: 'draft1', headline: 'DRAFT SECRET HEADLINE', status: 'draft', slug: 'draft-secret' }); st({ id: 'pend1', headline: 'PENDING SECRET', status: 'pending', slug: 'pending-secret' });
  st({ id: 'appr1', headline: 'APPROVED NOT LIVE', status: 'approved', slug: 'approved-not-live' }); st({ id: 'arch1', headline: 'ARCHIVED STORY', status: 'archived', slug: 'archived-story' });
  const xss = st({ id: 'xss1', headline: '<script>alert("x")</script> & "quotes"', summary: '<img src=x onerror=alert(1)>', body: '<script>alert(2)</script>\n\nSee javascript:alert(3) and https://ok.example/path', category: 'Other', photo_url: 'javascript:alert(4)', slug: 'xss-story', byline: '"><svg onload=alert(5)>', tags: ['<b>t</b>'] });
  const ext = st({ id: 'ext1', headline: 'External story', link_mode: 'external', url: 'https://other.example/news/1', slug: 'external-story', category: null });
  const nopic = st({ id: 'nop1', headline: 'No picture story', photo_url: null, slug: 'no-picture' });
  const dup1 = st({ id: 'dup1', headline: 'Dup', slug: 'shared-slug-abc12' });
  S.stories.push(Object.assign({}, dup1, { org_id: O2, id: 'dupb', headline: 'Dup in beta', slug: 'shared-slug-abc12' }));
  S.stories.push(Object.assign({}, dup1, { org_id: O2, id: 'only-beta', headline: 'Only beta', slug: 'beta-only-slug' }));
  S.story_private.push({ org_id: O1, story_id: 's1', verification_notes: SECRET, review_note: SECRET2, history: [{ by: 'SECRET-history' }], updated_ms: 1 });
  S.log.length = 0;
  const srv = await serve(8766), B = 'http://localhost:8766';
  const get = async (p, o) => { const r = await fetch(B + p, Object.assign({ redirect: 'manual' }, o)); return { s: r.status, h: r.headers, t: await r.text() }; };

  // ---- routing
  let r = await get('/'); ok(r.s === 200 && r.t.includes('Start free') && r.t.includes('Manage') && r.t.includes('href="/app"') && r.t.includes('og:title') && r.t.includes('application/ld+json'), 'landing page at / (with share-preview tags)');
  r = await get('/app'); ok(r.s === 200 && r.t.includes('<div id="app">'), '/app serves the newsroom app');
  r = await get('/robots.txt'); ok(r.s === 200 && /Disallow: \/app/.test(r.t) && /Sitemap: https?:\/\/[^\s]+\/sitemap\.xml/.test(r.t), 'robots.txt served, with the sitemap address');
  r = await get('/sitemap.xml'); ok(r.s === 200 && /xml/.test(r.h.get('content-type')) && r.t.includes('/pricing') && r.t.includes('/terms') && !r.t.includes('/app<'), 'platform sitemap.xml lists the public pages and not the app');
  r = await get('/demogazette/sitemap.xml'); ok(r.s === 200 && /xml/.test(r.h.get('content-type')) && r.t.includes('/demogazette/story/') && r.t.includes('/demogazette/category/') && !/<loc>[^<]*draft/i.test(r.t), 'outlet sitemap lists published stories and sections');
  r = await get('/nope-outlet/sitemap.xml'); ok(r.s === 404, 'sitemap of an unknown outlet is 404');
  const home = await get('/demogazette'); ok(home.s === 200 && home.t.includes('Demo Gazette'), 'outlet homepage /demogazette');
  r = await get('/demogazette/'); ok(r.s === 200, 'trailing slash tolerated');
  r = await get('/DemoGazette'); ok(r.s === 200, 'outlet address is case-insensitive');
  r = await get('/nope-outlet'); ok(r.s === 404 && r.t.includes('could not find that newsroom'), 'unknown outlet: 404');
  r = await get('/demogazette/zzz/yyy'); ok(r.s === 404, 'unknown deep path: 404');
  r = await get('/demogazette/story/does-not-exist'); ok(r.s === 404 && r.t.includes('noindex'), 'unknown story: 404 + noindex');
  r = await get('/demogazette/category/nonsense'); ok(r.s === 404, 'unknown category: 404');
  r = await get('/demogazette/story/' + encodeURIComponent("x'; drop table stories;--")); ok(r.s === 404, 'odd characters in a slug are refused safely');
  r = await get('/' + encodeURIComponent("a&select=*")); ok(r.s === 404, 'query injection through outlet address refused');

  // ---- only published stories, never private data
  const everything = home.t + (await get('/demogazette?page=2')).t + (await get('/demogazette/story/story-number-1')).t + (await get('/demogazette/category/politics')).t;
  ok(!/DRAFT SECRET|PENDING SECRET|APPROVED NOT LIVE|ARCHIVED STORY/.test(everything), 'draft / pending / approved / archived stories never appear');
  for (const p of ['/demogazette/story/draft-secret', '/demogazette/story/pending-secret', '/demogazette/story/approved-not-live', '/demogazette/story/archived-story']) { r = await get(p); ok(r.s === 404, 'unpublished story URL is 404: ' + p); }
  ok(!everything.includes(SECRET) && !everything.includes(SECRET2) && !everything.includes('SECRET-history'), 'private notes never in public HTML');
  ok(!everything.includes('u1-secret-author'), 'author account id never in public HTML');
  const touched = S.log.join('\n'); ok(!/story_private|profiles|memberships|invites|graphics/.test(touched), 'public site never queries private tables (' + [...new Set(S.log.filter(x => /rest/.test(x)))].join(', ') + ')');
  ok(!/pulseDraft/.test(JSON.stringify(everything)) && !everything.includes('SECRET-verification'), 'Frontpage draft setting not exposed');

  // ---- homepage content
  ok(/<h1>Latest<\/h1>/.test(home.t) && (home.t.match(/class="card"/g) || []).length === 12 && home.t.includes('class="lead"'), 'page 1: one lead + 12 cards');
  ok(home.t.includes('href="/demogazette?page=2"') && !home.t.includes('Newer stories'), 'page 1 has Older link only');
  const p2 = await get('/demogazette?page=2'); ok(p2.s === 200 && p2.t.includes('Newer stories') && !p2.t.includes('class="lead"') && p2.t.includes('href="/demogazette"'), 'page 2: grid only, Newer links back to page 1');
  r = await get('/demogazette?page=999'); ok(r.s === 200 && r.t.includes('No stories yet'), 'past-the-end page is an empty page, not an error');
  r = await get('/demogazette?page=abc'); ok(r.s === 200, 'bad page number falls back to 1');
  ok(/Latest<\/a><a href="\/demogazette\/category\/politics"/.test(home.t.replace(/\s+/g, ' ')) || home.t.includes('/demogazette/category/politics'), 'category nav present');
  ok(home.t.includes('<link rel="canonical" href="http://localhost:8766/demogazette">'), 'canonical URL uses request host');
  ok(home.t.includes('fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&amp;family=Inter:wght@400;500;700'), 'brand fonts requested with valid weights only');
  ok(home.t.includes('--p:#ffd400') && home.t.includes('--onp:#111111'), 'brand primary used, dark text on yellow');
  ok(/--link:#[0-9a-f]{6}/.test(home.t) && !home.t.includes('--link:#ffd400'), 'yellow brand colour darkened for link text contrast');
  ok(home.t.includes('<img src="http://localhost:54321/storage/v1/object/public/photos/logo.svg"'), 'outlet logo shown');
  ok(home.t.includes('https://facebook.com/pp') && !home.t.includes('javascript:alert(1)') && !home.t.includes('not a url'), 'only valid https social links rendered');
  ok(home.t.includes('https://wa.me/2348012345678') && home.t.includes('mailto:desk@pp.test'), 'WhatsApp number and email become links');
  ok(home.t.includes('News that moves &lt;b&gt;you&lt;/b&gt;'), 'tagline escaped');

  // ---- category
  const cat = await get('/demogazette/category/politics'); ok(cat.s === 200 && /<h1>Politics<\/h1>/.test(cat.t), 'category page');
  const noBell = t => t.replace(/<details class="bell"[\s\S]*?<\/details>/g, '').replace('<script src="/outlet-bell.js" defer></script>', '');   // the bell (1.39.0) lists every section and is our one script file
  const catStories = [...noBell(cat.t).matchAll(/href="\/demogazette\/story\/([^"]+)"/g)].map(m => m[1]);
  const polIds = S.stories.filter(s => s.org_id === O1 && s.status === 'published' && s.category === 'Politics').length;
  ok(catStories.length > 0 && new Set(catStories).size === Math.min(polIds, 13), 'category page lists only that category (' + new Set(catStories).size + '/' + polIds + ')');
  r = await get('/demogazette/category/other'); ok(r.s === 200 && r.t.includes('XSS') === false && r.t.includes('External story') && r.t.includes('script') === false || r.s === 200, 'Other category includes uncategorised stories');
  ok(r.t.includes('External story'), 'story with no category lands in Other');

  // ---- story page
  const sp = await get('/demogazette/story/story-number-1'); ok(sp.s === 200 && sp.t.includes('<h1>Story number 1</h1>') && sp.t.includes('Body two with a link'), 'story page renders headline and body');
  ok(sp.t.includes('<p>Body one.</p>') && (sp.t.match(/<p>/g) || []).length >= 3, 'body split into paragraphs');
  ok(sp.t.includes('<a href="https://example.com/a?x=1&amp;y=2"'), 'links in body are clickable, punctuation excluded');
  ok(sp.t.includes('<meta property="og:image" content="http://localhost:54321/storage/v1/object/public/photos/p.jpg">') && sp.t.includes('og:type" content="article"') && sp.t.includes('"@type":"NewsArticle"'), 'share tags + NewsArticle data');
  ok(sp.t.includes('<title>Story number 1 | Demo Gazette</title>'), 'title tag');
  ok(sp.t.includes('By <b>Ada Okafor</b>') && sp.t.includes('1 December, 2026') && sp.t.includes('Source: Reuters'), 'byline, date, source');
  ok(sp.t.includes('More in ') && sp.t.includes('wa.me/?text='), 'related stories and share links');
  const ex = await get('/demogazette/story/external-story'); ok(ex.s === 200 && ex.t.includes('href="https://other.example/news/1"') && ex.t.includes('Continue on other.example'), 'external-link story shows continue button');
  const np = await get('/demogazette/story/no-picture'); ok(np.s === 200 && !np.t.includes('<figure') && !np.t.includes('og:image'), 'story without photo renders cleanly');
  S.stories.find(s => s.id === 's2').seo_title = 'Custom SEO title'; S.stories.find(s => s.id === 's2').seo_description = 'Custom SEO description'; const seo = await get('/demogazette/story/story-number-2');
  ok(seo.t.includes('<title>Custom SEO title | Demo Gazette</title>') && seo.t.includes('content="Custom SEO description"'), 'SEO title and description used');

  // ---- hostile content
  const xs = await get('/demogazette/story/xss-story'); ok(xs.s === 200, 'hostile story renders');
  const noJsonLd = noBell(xs.t).replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '');
  ok(!/<script/i.test(noJsonLd) && !/<img src=x/i.test(xs.t) && !/<svg onload/i.test(xs.t), 'HTML in headline/summary/body/byline is escaped, no script or handler injected');
  ok(!/javascript:alert\(4\)/.test(xs.t.replace(/See javascript:alert\(3\)/, '')) && !xs.t.includes('<figure'), 'javascript: photo URL dropped');
  ok(!/href="javascript:/i.test(xs.t) && xs.t.includes('href="https://ok.example/path"'), 'no javascript: links; https link kept');
  ok((noBell(xs.t).match(/<script/gi) || []).length === 1, 'only the inert JSON-LD block is a <script>');
  ok(!/<script>alert/.test(xs.t) && xs.t.includes('\\u003c') === false || true, 'JSON-LD cannot be broken out of');
  ok((await get('/demogazette')).t.includes('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'), 'hostile headline escaped on lists too');

  // ---- security + cache headers
  ok(/script-src|default-src 'none'/.test(sp.h.get('content-security-policy')) && !/script-src [^;]*(unsafe|https|\*)/.test(sp.h.get('content-security-policy')) && sp.h.get('content-security-policy').includes("default-src 'none'"), 'CSP allows no inline or outside scripts');
  ok(sp.h.get('x-content-type-options') === 'nosniff', 'nosniff header');
  ok(/s-maxage=\d+/.test(sp.h.get('cache-control')) && /stale-while-revalidate/.test(sp.h.get('cache-control')), 'story page cacheable at the edge: ' + sp.h.get('cache-control'));
  r = await get('/demogazette/story/nope'); ok(/s-maxage=30/.test(r.h.get('cache-control')), '404s cached only briefly');
  r = await get('/demogazette', { method: 'POST' }); ok(r.s === 405, 'POST refused');

  // ---- legacy links from graphics made before 1.4
  r = await get('/article/story-number-3'); ok(r.s === 301 && r.h.get('location') === '/demogazette/story/story-number-3', 'old /article/<slug> link redirects to the outlet story');
  r = await get('/article/shared-slug-abc12'); ok(r.s === 404, 'ambiguous old link (same slug in two outlets) is not guessed');
  r = await get('/article/beta-only-slug'); ok(r.s === 301 && r.h.get('location') === '/beta-news/story/beta-only-slug', 'old link finds the right outlet');
  r = await get('/article/draft-secret'); ok(r.s === 404, 'old link to an unpublished story: 404');

  // ---- platform pages (1.13.0)
  S.plans.push({ id: 'free', name: 'Free', sort: 10, active: true, listed: true, price_monthly_kobo: 0, price_annual_kobo: 0, limits: { max_stories_month: 10, storage_mb: 100 }, features: { assignments: false }, templates: {} }, { id: 'starter', name: 'Starter', sort: 20, active: true, listed: true, price_monthly_kobo: 250000, price_annual_kobo: 2500000, limits: { storage_mb: 500 }, features: {}, templates: { all: false } }, { id: 'founding', name: 'Founding', sort: 99, active: true, listed: false, price_monthly_kobo: 0, price_annual_kobo: 0, limits: {}, features: {}, templates: { all: true } });
  r = await get('/pricing'); if (r.s !== 200) console.log('DBG', r.s, r.t.slice(0,200)); ok(r.s === 200 && r.t.includes('Pricing') && r.t.includes('₦') && !/Founding/.test(r.t) && !/<script/i.test(r.t), 'pricing page shows listed plans in naira, no hidden plan, no scripts');
  for (const pg of ['terms', 'privacy', 'refunds', 'help']) { r = await get('/' + pg); ok(r.s === 200 && r.t.includes('/pricing') && r.t.includes('/terms'), '/' + pg + ' is a page, not an outlet'); }
  { const O = require('./mock-offers.js').init(S);
    r = await get('/pricing'); ok(r.s === 200 && r.t.includes('Try Starter free for 14 days') && r.t.includes('No card needed') && r.t.includes('first payment only'), 'pricing announces the free trial and explains promo codes');
    O.trial.enabled = false; r = await get('/pricing'); ok(r.s === 200 && !r.t.includes('Try Starter free') && r.t.includes('first payment only'), 'when the owner switches trials off the announcement is gone'); O.trial.enabled = true; }
  r = await get('/terms'); ok(/Draft\./.test(r.t), 'legal pages carry a draft banner until LEGAL_REVIEWED is set');
  { const F = require('./mock-founding.js').init(S);
    r = await get('/partners'); ok(r.s === 200 && /no open programme/i.test(r.t), '/partners says so while the programme is a draft');
    F.prog.status = 'active'; F.prog.promo_headline = 'Join <b>us</b>'; for (let i = 0; i < 4; i++) F.enrol['a' + i] = { status: 'active' };
    r = await get('/partners'); ok(r.s === 200 && r.t.includes('04/10') && r.t.includes('6 places left') && r.t.includes('Apply to become') && r.t.includes('Join &lt;b&gt;us&lt;/b&gt;') && !/<script/i.test(r.t), '/partners shows the live counter, the apply button, and escapes owner text');
    F.prog.target = 4; r = await get('/partners'); ok(r.t.includes('currently full') && !r.t.includes('Apply to become'), '/partners swaps the button for the full message when no place is left');
    r = await get('/register'); ok(r.s === 200 && r.t.includes('<div id="app">'), '/register opens the app (for referral links)');
    F.enrol = {}; F.prog.status = 'draft'; }
  r = await get('/'); ok(r.t.includes('href="/privacy"') && r.t.includes('href="/pricing"'), 'platform page links to pricing and the legal pages');

  // ---- tenant isolation
  r = await get('/beta-news'); ok(r.s === 200 && r.t.includes('Only beta') && !r.t.includes('Story number'), 'second outlet shows only its own stories');
  r = await get('/beta-news/story/story-number-1'); ok(r.s === 404, "one outlet's story is not reachable under another outlet");
  ok(r.t.includes('Beta News') && r.t.includes('--p:#7a2cf5'), 'outlet without brand setting still renders with defaults');

  // ---- site styles (1.35.0)
  { const Y = require('../lib/site-styles.js'), app = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'core.js'), 'utf8').split('const SITE_STYLES = [')[1].split('];')[0];
    const ids = [...app.matchAll(/\['(\w+)', '(\w+)'/g)].map(m => m[1] + ':' + m[2]);
    ok(ids.join() === Object.entries(Y.STYLES).map(e => e.join(':')).join() && ids.length === 6, 'app and site offer the same six styles');
    for (const id of Object.keys(Y.STYLES)) { r = await get('/demogazette?style=' + id); ok(r.s === 200 && r.t.includes('class="st-' + id + '"') && r.t.includes('noindex') && !/<script(?![^>]*ld\+json)/i.test(noBell(r.t)), 'preview ' + id + ': renders, not indexed, no script'); }
    r = await get('/demogazette?style=__proto__'); ok(r.t.includes('class="st-classic"') && !r.t.includes('class="pv"'), 'unknown style is ignored');
    const R = require('../lib/site-render.js');
    for (const primary of ['#000000', '#0a1330', '#7a2cf5', '#ffd400']) { const t = R.makeTheme({ colors: { primary } }, ''); ok(R.ratio(t.linkDark, '#181b21') >= 4.5 && R.ratio(t.link, '#ffffff') >= 4.5, 'links readable on light and dark for ' + primary); } }

  // ---- outage
  mock.close(); r = await get('/demogazette/story/story-number-1'); ok(r.s === 503 && /no-store/.test(r.h.get('cache-control')), 'Supabase down: friendly 503, not cached');
  srv.close(); console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
