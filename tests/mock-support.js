'use strict';
// Mock of the 1.21.0 support and visit-count functions, for the browser tests.
const TOPICS = ['payment', 'account', 'stories', 'graphics', 'site', 'other'];
exports.handle = function (fn, b, me, S, isAdm) {
  S.tickets = S.tickets || []; S.supportCfg = S.supportCfg || {}; S.tracked = S.tracked || {};
  const bad = m => [400, { message: m }], need = () => (isAdm(me) ? null : bad('Platform owner access only')), now = () => new Date().toISOString();
  const prof = () => S.profiles.find(p => p.id === me.id) || {};
  if (fn === 'rate_limit_me') { S.rl = S.rl || {}; const k = me.id + ':' + b.k; S.rl[k] = (S.rl[k] || 0) + 1; return [200, S.rl[k] <= b.max_n]; }
  if (fn === 'outlet_export') {
    const mm = S.memberships.find(m => m.org_id === b.org && m.user_id === me.id); if (!mm || mm.role !== 'owner') return bad('Only the outlet owner can export everything');
    S.exports = (S.exports || 0) + 1; if (S.exports > 5) return bad('You have exported several times in the last hour. Please try again later.');
    const o = S.organizations.find(x => x.id === b.org);
    return [200, { app: 'mediary-outlet-export', format: 1, exported_at: now(), outlet: { id: o.id, name: o.name, slug: o.slug }, team: S.memberships.filter(m => m.org_id === b.org).map(m => ({ role: m.role })),
      stories: S.stories.filter(x => x.org_id === b.org), story_notes: [], graphics: S.graphics.filter(x => x.org_id === b.org), assignments: [], settings: {} }];
  }
  if (fn === 'support_public') return [200, S.supportCfg];
  if (fn === 'track') { if (['landing', 'pricing', 'partners', 'signup_start'].includes(b.k)) S.tracked[b.k] = (S.tracked[b.k] || 0) + 1; return [200, null]; }
  if (fn === 'support_submit') {
    const subject = String(b.subject || '').trim(), body = String(b.body || '').trim();
    if (subject.length < 3) return bad('Please add a short subject'); if (body.length < 10) return bad('Please describe the problem in a sentence or two');
    if (S.tickets.filter(t => t.account_id === me.id).length >= 5) return bad('You have sent several messages today. Please wait for our reply, or try again tomorrow.');
    const o = b.org && S.memberships.some(m => m.org_id === b.org && m.user_id === me.id) ? S.organizations.find(x => x.id === b.org) : null;
    const t = { id: 'tk' + (S.tickets.length + 1), account_id: me.id, email: prof().email, org_id: o ? o.id : null, org_name: o ? o.name : null, topic: TOPICS.includes(b.topic) ? b.topic : 'other', subject, body, status: 'open', reply: null, replied_at: null, created_at: now() };
    S.tickets.push(t); return [200, t.id];
  }
  if (fn === 'support_mine') return [200, S.tickets.filter(t => t.account_id === me.id).slice().reverse()];
  if (fn === 'platform_support_page') {
    const e = need(); if (e) return e; const q = String(b.q || '').toLowerCase(), off = b.off || 0, lim = Math.min(200, b.lim || 25);
    const L = S.tickets.slice().reverse().filter(t => (!b.st || t.status === b.st) && (!q || [t.email, t.subject, t.body, t.org_name].join(' ').toLowerCase().includes(q)));
    return [200, { total: L.length, rows: L.slice(off, off + lim), open_n: S.tickets.filter(t => t.status === 'open').length }];
  }
  if (fn === 'platform_support_reply') { const e = need(); if (e) return e; const t = S.tickets.find(x => x.id === b.tid); if (!t) return bad('That message no longer exists'); if (String(b.msg || '').trim().length < 2) return bad('Write a reply first'); t.reply = String(b.msg).trim(); t.replied_at = now(); t.status = b.close ? 'closed' : 'answered'; return [200, { ok: true }]; }
  if (fn === 'platform_support_status') { const e = need(); if (e) return e; const t = S.tickets.find(x => x.id === b.tid); if (!t) return bad('That message no longer exists'); t.status = b.st; return [200, { ok: true }]; }
  if (fn === 'platform_support_config_save') {
    const e = need(); if (e) return e; const em = String(b.email || '').trim().toLowerCase(), wa = String(b.whatsapp || '').replace(/\D/g, '');
    if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return bad('That email address does not look right'); if (wa && (wa.length < 8 || wa.length > 15)) return bad('WhatsApp number: use digits with the country code, for example 2348012345678');
    S.supportCfg = { email: em, whatsapp: wa, hours: String(b.hours || '').trim().slice(0, 140) }; return [200, S.supportCfg];
  }
  if (fn === 'platform_funnel') { const e = need(); if (e) return e; const t = S.tracked; return [200, { days: b.days || 30, views: { landing: t.landing || 0, pricing: t.pricing || 0, partners: t.partners || 0, signup_start: t.signup_start || 0 }, signups: S.profiles.length, outlets: S.organizations.length, with_story: S.stories.length ? 1 : 0, with_published: S.stories.some(s => s.status === 'published') ? 1 : 0, trials_started: 0, first_payments: 0, revenue_kobo: 0, daily: [] }]; }
  return null;
};
