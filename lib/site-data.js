'use strict';
/* Mediary public site — data layer.
   Talks to Supabase with the PUBLISHABLE key only (role "anon"). It never asks for private tables and never uses select=*.
   The database also enforces this (see supabase/schema.sql): anon can read published stories, outlet name/slug and the brand setting, nothing else. */

const DEFAULTS = {
  url: 'https://cxiwdmafwlojlebagsbx.supabase.co',
  key: 'sb_publishable_CTuwZ22iDgyTqAOdHpMM9w_CDBL4BhL'
};
const cfg = () => ({ url: (process.env.SUPABASE_URL || DEFAULTS.url).replace(/\/+$/, ''), key: process.env.SUPABASE_PUBLISHABLE_KEY || DEFAULTS.key });

const PAGE_SIZE = 13; // page 1 = one lead story + 12 cards
const LIST_COLS = 'id,headline,category,summary,photo_url,pub_date,published_ms,byline,author_name,slug,link_mode,url,source';
const STORY_COLS = LIST_COLS + ',body,tags,seo_title,seo_description,updated_ms';
const ORDER = 'order=pub_date.desc.nullslast,published_ms.desc.nullslast';
const OUTLET_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,119}$/;

async function rest(path) {
  const c = cfg();
  const res = await fetch(c.url + '/rest/v1/' + path, { headers: { apikey: c.key, Accept: 'application/json' } });
  if (!res.ok) { const e = new Error('Supabase ' + res.status); e.status = res.status; throw e; }
  return res.json();
}
const enc = encodeURIComponent;
async function reportStory(orgSlug, storySlug, reason, details, contact) {
  const c = cfg();
  const res = await fetch(c.url + '/rest/v1/rpc/report_story', { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ org_slug: orgSlug, slug_of: storySlug, why: reason, more: details, reach: contact }) });
  if (!res.ok) { const e = new Error('Supabase ' + res.status); e.status = res.status; throw e; }
  return res.json();
}
const pubFilter = org => 'org_id=eq.' + enc(org) + '&status=eq.published&slug=not.is.null';

async function getOutlet(slug) {
  if (!OUTLET_RE.test(slug || '')) return null;
  const orgs = await rest('organizations?select=id,name,slug,status&slug=eq.' + enc(slug) + '&limit=1');
  if (!orgs.length) return null;
  const o = orgs[0];
  if (o.status === 'suspended') return null;   // a suspended outlet's public pages are hidden
  const brand = await rest('settings?select=value&org_id=eq.' + enc(o.id) + '&key=eq.brand&limit=1');
  return { id: o.id, name: o.name, slug: o.slug, brand: (brand[0] && brand[0].value) || {} };
}

/* [{name, slug, count}] for the outlet's published stories, biggest first. */
async function getCategories(orgId) {
  const rows = await rest('stories?select=category&' + pubFilter(orgId) + '&limit=2000');
  const m = new Map();
  for (const r of rows) { const n = (r.category || 'Other').trim() || 'Other'; m.set(n, (m.get(n) || 0) + 1); }
  return [...m].map(([name, count]) => ({ name, count, slug: slugify(name) })).filter(c => c.slug).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

async function getStories(orgId, { category, page } = {}) {
  const off = (Math.max(1, page || 1) - 1) * PAGE_SIZE;
  let q = 'stories?select=' + LIST_COLS + '&' + pubFilter(orgId) + '&' + ORDER + '&limit=' + (PAGE_SIZE + 1) + '&offset=' + off;
  if (category) q += category === 'Other' ? '&or=(category.eq.Other,category.is.null)' : '&category=eq.' + enc(category);
  const rows = await rest(q);
  return { stories: rows.slice(0, PAGE_SIZE), more: rows.length > PAGE_SIZE };
}

// Published stories for the outlet's sitemap (own pages only; stories that just link elsewhere are left out). Newest first, at most 1000.
// The support contact the owner typed in the Console (1.21.0). Cached for 5 minutes so a busy page does not ask each time. Vercel settings still win.
let _sup = { at: 0, v: {} };
async function supportPublic() {
  if (Date.now() - _sup.at < 300000) return _sup.v;
  const c = cfg(); let v = {};
  try { const res = await fetch(c.url + '/rest/v1/rpc/support_public', { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: '{}' }); if (res.ok) v = (await res.json()) || {}; } catch (e) { /* an older database has no such function: use Vercel settings only */ }
  _sup = { at: Date.now(), v }; return v;
}
async function withSupport(env) {
  const e = Object.assign({}, env || process.env), s = await supportPublic();
  if (!e.SUPPORT_EMAIL && s.email) e.SUPPORT_EMAIL = s.email;
  if (!e.SUPPORT_WHATSAPP && s.whatsapp) e.SUPPORT_WHATSAPP = s.whatsapp;
  if (!e.SUPPORT_HOURS && s.hours) e.SUPPORT_HOURS = s.hours;
  return e;
}
// counts a visit to a known page, with no cookie and no personal data (the database ignores any other name)
async function track(k) {
  const c = cfg(); await fetch(c.url + '/rest/v1/rpc/track', { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ k }) });
}
async function sitemapStories(orgId) {
  const rows = await rest('stories?select=slug,category,pub_date,published_ms,link_mode&' + pubFilter(orgId) + '&' + ORDER + '&limit=1000');
  return rows.filter(r => r.link_mode !== 'external');
}
async function getStory(orgId, slug) {
  if (!SLUG_RE.test(slug || '')) return null;
  const rows = await rest('stories?select=' + STORY_COLS + '&' + pubFilter(orgId) + '&slug=eq.' + enc(slug) + '&limit=1');
  return rows[0] || null;
}
async function getRelated(orgId, story, n) {
  const cat = story.category || 'Other';
  let q = 'stories?select=' + LIST_COLS + '&' + pubFilter(orgId) + '&id=neq.' + enc(story.id) + '&' + ORDER + '&limit=' + (n || 3);
  q += cat === 'Other' ? '&or=(category.eq.Other,category.is.null)' : '&category=eq.' + enc(cat);
  return rest(q);
}

/* Old graphics carry /article/<slug> (no outlet). Resolve to the outlet only when exactly one published story matches. */
async function findLegacy(slug) {
  if (!SLUG_RE.test(slug || '')) return null;
  const rows = await rest('stories?select=org_id,slug&status=eq.published&slug=eq.' + enc(slug) + '&limit=2');
  if (rows.length !== 1) return null;
  const orgs = await rest('organizations?select=slug&id=eq.' + enc(rows[0].org_id) + '&limit=1');
  return orgs[0] ? { outlet: orgs[0].slug, slug: rows[0].slug } : null;
}

/* the public pricing feed: an anonymous function that returns only listed, active plans */
async function publicPlans() {
  const c = cfg(), res = await fetch(c.url + '/rest/v1/rpc/public_plans', { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: '{}' });
  if (!res.ok) { const e = new Error('Supabase ' + res.status); e.status = res.status; throw e; }
  return res.json();
}
/* the public Founding Partners invitation and the footer text (anonymous functions) */
async function foundingPublic() {
  const c = cfg(), res = await fetch(c.url + '/rest/v1/rpc/founding_public', { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: '{}' });
  if (!res.ok) { const e = new Error('Supabase ' + res.status); e.status = res.status; throw e; }
  return res.json();
}
/* the free-trial offer for the pricing page (anonymous function; only says whether trials are on, how long, and for which plan) */
async function trialPublic() {
  const c = cfg(), res = await fetch(c.url + '/rest/v1/rpc/trial_public', { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: '{}' });
  if (!res.ok) { const e = new Error('Supabase ' + res.status); e.status = res.status; throw e; }
  return res.json();
}
// Publishes stories whose scheduled time has come (database function publish_due_stories). Safe to call often; errors never block a page.
async function publishDue() {
  const c = cfg(), res = await fetch(c.url + '/rest/v1/rpc/publish_due_stories', { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: '{}' });
  if (!res.ok) { const e = new Error('Supabase ' + res.status); e.status = res.status; throw e; }
  return res.json();
}
module.exports = { reportStory, supportPublic, withSupport, track, sitemapStories, publishDue, trialPublic, foundingPublic, publicPlans, cfg, getOutlet, getCategories, getStories, getStory, getRelated, findLegacy, slugify, PAGE_SIZE, OUTLET_RE, SLUG_RE };
