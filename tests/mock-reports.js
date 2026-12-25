// 1.37.0 reader reports (compact copy of migrate-1.36-to-1.37.sql; the real SQL is tested by supabase/reports-selftest.sql)
const crypto = require('crypto');
exports.handle = function (fn, body, me, S, isAdm) {
  S.reports = S.reports || [];
  const canEdit = org => !!me && S.memberships.some(m => m.org_id === org && m.user_id === me.id && ['owner', 'editor'].includes(m.role));
  if (fn === 'report_story') {
    const o = S.organizations.find(x => x.slug === body.org_slug), s = o && S.stories.find(x => x.org_id === o.id && x.slug === body.slug_of && x.status === 'published');
    if (!s) return [200, '"gone"'];
    if (S.reports.filter(r => r.org_id === o.id && r.story_id === s.id && r.status === 'open').length >= 20) return [200, '"busy"'];
    S.reports.push({ id: crypto.randomUUID(), org_id: o.id, story_id: s.id, story_slug: s.slug, headline: s.headline, reason: body.why, details: body.more || '', contact: body.reach || '', status: 'open', note: '', created_at: new Date().toISOString() });
    return [200, '"ok"'];
  }
  if (fn === 'story_reports_list') {
    if (body.org ? !(canEdit(body.org) || isAdm(me)) : !isAdm(me)) return [400, { message: 'Not allowed' }];
    return [200, S.reports.filter(r => !body.org || r.org_id === body.org).map(r => { const o = S.organizations.find(x => x.id === r.org_id); return Object.assign({ outlet: o.name, outlet_slug: o.slug }, r); }).reverse()];
  }
  if (fn === 'story_report_set') { const r = S.reports.find(x => x.id === body.report); if (!r || !(canEdit(r.org_id) || isAdm(me))) return [400, { message: 'Not allowed' }]; r.status = body.new_status; return [200, null]; }
  return null;
};
