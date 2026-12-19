/* Free trials and promo codes (1.16.0): a compact copy of the rules in migrate-1.15-to-1.16.sql for the browser tests.
   The real SQL is tested against PostgreSQL by supabase/offers-selftest.sql. */
const DAY = 86400000, MINC = 10000;
function init(S) { if (!S.off) S.off = { trial: { enabled: true, days: 14, plan_id: 'starter' }, trials: {}, promos: [], red: [], n: 0 }; return S.off; }
const paidBefore = (S, uid) => (S.payments || []).some(x => x.account_id === uid && x.status === 'success');
function eligible(S, uid, planId) {
  const O = init(S), T = O.trial, p = S.plans.find(x => x.id === T.plan_id);
  if (!T.enabled || !p || !p.active || !(p.price_monthly_kobo > 0)) return { ok: false, reason: 'Free trials are not available right now' };
  if (O.trials[uid]) return { ok: false, reason: 'This account has already had its free trial' };
  if (paidBefore(S, uid)) return { ok: false, reason: 'Free trials are for accounts that have not paid yet' };
  if (planId(uid) !== 'free') return { ok: false, reason: 'You already have a plan' };
  return { ok: true };
}
function trialInfo(S, uid, planId) {
  const O = init(S), T = O.trial, p = S.plans.find(x => x.id === T.plan_id) || {}, e = eligible(S, uid, planId), tr = O.trials[uid], b = S.subs[uid];
  const ended = tr && tr.status === 'active' && Date.parse(tr.ends_at) <= Date.now();
  return { available: e.ok, reason: e.reason || null, days: T.days, plan_id: T.plan_id, plan_name: p.name, started_at: tr ? tr.started_at : null, ends_at: tr ? tr.ends_at : null,
    status: !tr ? null : ended ? 'ended' : tr.status, on_trial: !!(b && b.source === 'trial' && tr && Date.parse(tr.ends_at) > Date.now()) };
}
function promoCheck(S, uid, raw, p, cyc, price) {
  const O = init(S), code = String(raw || '').trim().toUpperCase(), c = O.promos.find(x => x.code === code);
  if (!c || !c.active) throw new Error('That code is not valid');
  if (c.starts_at && Date.parse(c.starts_at) > Date.now()) throw new Error('That code is not active yet');
  if (c.expires_at && Date.parse(c.expires_at) <= Date.now()) throw new Error('That code has expired');
  if (c.plan_ids.length && !c.plan_ids.includes(p.id)) throw new Error('That code does not apply to the ' + p.name + ' plan');
  if (c.cycle !== 'any' && c.cycle !== cyc) throw new Error('That code is for ' + c.cycle + ' payments only');
  if (p.promo_monthly_kobo != null || p.promo_annual_kobo != null) throw new Error('This plan already has a promotional price, so a code cannot be added');
  if (paidBefore(S, uid) || O.red.some(r => r.promo_id === c.id && r.account_id === uid)) throw new Error('Codes can only be used on your first payment');
  const pend = new Set((S.payments || []).filter(x => x.promo_id === c.id && x.status === 'pending' && x.account_id !== uid).map(x => x.account_id)).size;
  if (c.max_uses != null && O.red.filter(r => r.promo_id === c.id).length + pend >= c.max_uses) throw new Error('That code has been fully used');
  let k = c.kind === 'percent' ? Math.floor(price * c.value / 100) : c.kind === 'fixed' ? Math.min(c.value, price) : Math.floor(price * Math.min(c.value, cyc === 'annual' ? 12 : 1) / (cyc === 'annual' ? 12 : 1));
  k = Math.min(k, Math.max(price - MINC, 0)); if (k <= 0) throw new Error('That code gives no discount on this plan');
  return { id: c.id, code: c.code, kobo: k, label: c.kind === 'percent' ? c.value + '% off' : c.kind === 'fixed' ? (c.value / 100) + ' NGN off' : c.value + ' free month' + (c.value > 1 ? 's' : '') };
}
function onPaid(S, py) {
  const O = init(S);
  if (py.promo_id && py.promo_kobo > 0 && !O.red.some(r => r.payment_id === py.id)) O.red.push({ promo_id: py.promo_id, account_id: py.account_id, payment_id: py.id, kobo: py.promo_kobo });
  const t = O.trials[py.account_id]; if (t) t.status = 'converted';
}
const state = (O, c) => !c.active ? 'paused' : c.expires_at && Date.parse(c.expires_at) <= Date.now() ? 'expired' : c.starts_at && Date.parse(c.starts_at) > Date.now() ? 'scheduled' : c.max_uses != null && O.red.filter(r => r.promo_id === c.id).length >= c.max_uses ? 'used up' : 'live';
function handle(fn, body, me, S, isAdm, planId) {
  const O = init(S), ok = j => [200, j], bad = m => [400, { message: m }];
  if (fn === 'trial_public') { const p = S.plans.find(x => x.id === O.trial.plan_id) || {}; return ok({ enabled: O.trial.enabled, days: O.trial.days, plan_id: O.trial.plan_id, plan_name: p.name }); }
  if (fn === 'trial_start') {
    const e = eligible(S, me.id, planId); if (!e.ok) return bad(e.reason);
    const p = S.plans.find(x => x.id === O.trial.plan_id), end = new Date(Date.now() + O.trial.days * DAY).toISOString();
    O.trials[me.id] = { plan_id: p.id, started_at: new Date().toISOString(), ends_at: end, status: 'active', email: me.email };
    S.subs[me.id] = { account_id: me.id, plan_id: p.id, cycle: 'monthly', status: 'active', source: 'trial', current_period_end: end, grace_days: 0 };
    (S.notifs = S.notifs || []).push({ id: 'n' + Math.random(), account_id: me.id, kind: 'trial_started', title: 'Your free trial has started', body: '', link: '#plan', created_at: new Date().toISOString(), read_at: null });
    return ok({ ok: true, plan_id: p.id, days: O.trial.days, ends_at: end });
  }
  if (!/^(trial_admin_|promo_admin_)/.test(fn)) return null;
  if (!isAdm(me)) return bad('Platform owner access only');
  if (fn === 'trial_admin_get') {
    const all = Object.entries(O.trials).map(([id, t]) => Object.assign({ account_id: id }, t, { status: t.status === 'active' && Date.parse(t.ends_at) <= Date.now() ? 'ended' : t.status }));
    return ok({ config: O.trial, stats: { started: all.length, active: all.filter(t => t.status === 'active').length, converted: all.filter(t => t.status === 'converted').length, ended: all.filter(t => t.status === 'ended').length }, recent: all.reverse() });
  }
  if (fn === 'trial_admin_save') {
    if (!(body.days >= 1 && body.days <= 60)) return bad('A trial can last 1 to 60 days'); const p = S.plans.find(x => x.id === body.plan_id); if (!p || p.id === 'free' || !p.active || !(p.price_monthly_kobo > 0)) return bad('Choose an active paid plan for the trial');
    O.trial = { enabled: body.enabled !== false, days: body.days, plan_id: p.id }; return ok(O.trial);
  }
  if (fn === 'promo_admin_list') return ok(O.promos.slice().reverse().map(c => Object.assign({}, c, { used: O.red.filter(r => r.promo_id === c.id).length, given_kobo: O.red.filter(r => r.promo_id === c.id).reduce((n, r) => n + r.kobo, 0), state: state(O, c) })));
  if (fn === 'promo_admin_save') {
    const p = body.p, code = String(p.code || '').trim().toUpperCase(); if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) return bad('A code is 3 to 32 letters, numbers, - or _');
    if (!['percent', 'fixed', 'months'].includes(p.kind)) return bad('Choose the kind of discount'); if (!(p.value > 0)) return bad('Enter the discount amount'); if (p.kind === 'percent' && p.value > 100) return bad('A percentage cannot be above 100'); if (p.kind === 'months' && p.value > 12) return bad('Free months can be 1 to 12');
    if (p.starts_at && p.expires_at && Date.parse(p.expires_at) <= Date.parse(p.starts_at)) return bad('The end date must be after the start date');
    const old = p.id ? O.promos.find(x => x.id === p.id) : null; if (O.promos.some(x => x.code === code && x !== old)) return bad('That code already exists');
    const used = old ? O.red.filter(r => r.promo_id === old.id).length : 0; if (old && used > 0 && (old.code !== code || old.kind !== p.kind || old.value !== p.value)) return bad('This code has been used, so its name and discount are locked. Pause it and create a new one instead.');
    if (p.max_uses != null && p.max_uses < used) return bad('Maximum uses cannot be below the ' + used + ' already used');
    const row = Object.assign(old || { id: 'pc' + (++O.n), active: true, created_at: new Date().toISOString() }, { code, description: p.description || null, kind: p.kind, value: p.value, plan_ids: p.plan_ids || [], cycle: p.cycle || 'any', starts_at: p.starts_at || null, expires_at: p.expires_at || null, max_uses: p.max_uses == null ? null : p.max_uses });
    if (p.active != null) row.active = p.active; if (!old) O.promos.push(row); return ok({ id: row.id });
  }
  if (fn === 'promo_admin_set_active') { const c = O.promos.find(x => x.id === body.cid); if (!c) return bad('That code no longer exists'); c.active = !!body.on_; return ok({ ok: true }); }
  if (fn === 'promo_admin_delete') { const c = O.promos.find(x => x.id === body.cid); if (!c) return bad('That code no longer exists'); if (O.red.some(r => r.promo_id === c.id)) return bad('This code has been used, so it cannot be deleted. Pause it instead.'); O.promos = O.promos.filter(x => x !== c); return ok({ ok: true }); }
  return null;
}
module.exports = { handle, trialInfo, promoCheck, onPaid, init };
