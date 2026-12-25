// 1.38.0 occasions and birthdays (compact copy of migrate-1.37-to-1.38.sql; the real SQL is tested by supabase/occasions-selftest.sql)
const crypto = require('crypto');
exports.handle = function (fn, body, me, S, isAdm) {
  S.occ = S.occ || []; S.bdays = S.bdays || {}; S.wishes = S.wishes || {}; S.bcfg = S.bcfg || { auto: true, email: true, title: 'Happy birthday, {name}!', body: 'Have a wonderful year.' };
  const J = v => [200, JSON.stringify(v)], no = m => [400, { message: m }], now = Date.now();
  const lagos = new Date(now + 3600000), today = { d: lagos.getUTCDate(), m: lagos.getUTCMonth() + 1 };
  const give = (acct, t, b) => { if (S.wishes[acct]) return false; const p = S.profiles.find(x => x.id === acct), n = String(p.display_name || 'friend').split(' ')[0]; S.wishes[acct] = { title: t.replace('{name}', n), body: b, until: new Date(now + 2 * 86400000).toISOString() }; return true; };
  if (fn === 'current_occasion') {
    if (me && S.bcfg.auto && S.bdays[me.id] && S.bdays[me.id].d === today.d && S.bdays[me.id].m === today.m) give(me.id, S.bcfg.title, S.bcfg.body);
    const live = S.occ.filter(o => Date.parse(o.starts_at) <= now && Date.parse(o.ends_at) > now), lg = live.find(o => o.logo);
    return J({ logo: lg ? lg.logo : null, logo_until: lg ? lg.ends_at : null, banners: me ? live.filter(o => o.title).map(o => ({ id: o.id, theme: o.theme, title: o.title, body: o.body, until: o.ends_at })) : [], birthday: (me && S.wishes[me.id]) || null });
  }
  if (fn === 'my_birthday') { const b = S.bdays[me.id]; return J({ day: b ? b.d : null, month: b ? b.m : null }); }
  if (fn === 'set_my_birthday') { if (body.d) S.bdays[me.id] = { d: body.d, m: body.m }; else delete S.bdays[me.id]; return J(null); }
  if (fn === 'set_announcement_email') return J(null);
  if (!/^platform_(occasion|birthday)/.test(fn)) return null;
  if (!isAdm(me)) return no('Platform owner access only');
  if (fn === 'platform_occasions_list') return J(S.occ);
  if (fn === 'platform_occasion_save') { const it = body.item; if (!it.name) return no('Give it a name'); if (!(Date.parse(it.ends_at) > Date.parse(it.starts_at))) return no('The end must be after the start'); const o = S.occ.find(x => x.id === it.id); if (o) Object.assign(o, it); else S.occ.unshift(Object.assign({}, it, { id: crypto.randomUUID() })); return J('x'); }
  if (fn === 'platform_occasion_delete') { S.occ = S.occ.filter(x => x.id !== body.occasion); return J(null); }
  if (fn === 'platform_birthdays') return J({ settings: S.bcfg, people: Object.entries(S.bdays).map(([id, b]) => { const p = S.profiles.find(x => x.id === id); return { account_id: id, name: p.display_name, email: p.email, day: b.d, month: b.m, days_until: b.d === today.d && b.m === today.m ? 0 : 9, sent: !!S.wishes[id] }; }) });
  if (fn === 'platform_birthday_settings') { S.bcfg = { auto: body.auto_on, email: body.mail, title: body.ttl, body: body.bod }; return J(null); }
  if (fn === 'platform_birthday_set') { const p = S.profiles.find(x => x.email === body.person_email); if (!p) return no('No account uses that email'); S.bdays[p.id] = { d: body.d, m: body.m }; return J(null); }
  if (fn === 'platform_birthday_send') return give(body.person, body.ttl, body.bod) ? J(null) : no('This person has already had birthday wishes this year');
  return null;
};
