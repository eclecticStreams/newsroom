/* ---------- Plan & usage page (v1.10.0) ---------- */
function usageRow(label, used, lim, unit) {
  const pct = lim ? Math.min(100, Math.round(used / lim * 100)) : 0, cls = lim && used >= lim ? 'full' : lim && pct >= 80 ? 'warn' : '';
  return el('tr', {}, el('td', {}, label), el('td', { style: 'width:46%' }, lim == null ? el('span', { class: 'muted small' }, 'No limit') : el('div', { class: 'usebar ' + cls }, el('i', { style: 'width:' + pct + '%' }))),
    el('td', { class: 'c' }, (unit === 'MB' ? (used / 1048576).toFixed(1) : used) + (lim == null ? '' : ' / ' + lim) + (unit && unit !== 'MB' ? ' ' + unit : unit === 'MB' ? ' MB' : '')));
}
function planTemplateCounts(p) {
  const t = p.templates || {};
  if (t.all) return 'All templates, including new ones';
  const lay = (t.studio || []).length;
  return `${(t.news || []).length} news styles · ${(t.frontpage || []).length} Frontpage styles · ${lay} Studio layouts`;
}
function planCard(p, current, actions) {
  const L = p.limits || {}, F = p.features || {}, lim = k => L[k] == null ? 'Unlimited' : L[k];
  const promo = p.promo_monthly_kobo != null;
  return el('div', { class: 'card plancard' + (current ? ' cur' : '') },
    el('div', { class: 'row', style: 'justify-content:space-between' }, el('h3', { style: 'margin:0' }, p.name), current ? el('span', { class: 'chip' }, 'Your plan') : null),
    el('div', { class: 'muted small' }, p.tagline || ''),
    el('div', { style: 'margin:10px 0' }, p.price_monthly_kobo ? [el('span', { class: 'price' }, fmtNaira(promo ? p.promo_monthly_kobo : p.price_monthly_kobo)), el('span', { class: 'muted' }, ' / month'), promo ? el('div', { class: 'muted small' }, el('s', {}, fmtNaira(p.price_monthly_kobo)), ' ' + (p.promo_label || 'Introductory price')) : null, p.price_annual_kobo ? el('div', { class: 'muted small' }, fmtNaira(promo && p.promo_annual_kobo != null ? p.promo_annual_kobo : p.price_annual_kobo) + ' / year') : null] : el('span', { class: 'price' }, 'Free')),
    el('ul', {}, ...PLAN_LIMITS.map(([k, l]) => el('li', {}, l + ': ', el('b', {}, lim(k)))),
      el('li', {}, 'Brand Kit: ', el('b', {}, F.brand_kit === 'basic' ? 'Basic' : 'Full')),
      ...PLAN_FEATURES.map(([k, l]) => el('li', {}, l + ': ', el('b', {}, F[k] === false ? 'No' : 'Yes'))),
      el('li', {}, planTemplateCounts(p))), actions || null);
}
async function viewPlan(m) {
  m.append(pageHead('Plan & usage', 'What your plan includes, and what this outlet has used this month.'));
  if (ANDROID_APP) m.append(el('p', { class: 'muted small', id: 'android-note' }, 'Plans cannot be bought or changed in this app.'));
  if (!Cloud.enabled()) { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Plans apply to cloud outlets'), el('p', { class: 'muted' }, 'This copy of Mediary is not connected to a cloud outlet, so nothing is limited.'))); return; }
  const host = el('div'); m.append(host); host.append(el('div', { class: 'card empty' }, 'Loading…'));
  await Ent.refresh(); await Bill.load();
  let plans = []; try { plans = await Rest.get('plans', 'select=*&order=sort'); } catch (e) { }
  const e = Ent.e(), a = Ent.acct();
  if (!e || !a) { host.replaceChildren(el('div', { class: 'card empty' }, el('h3', {}, 'Plan details are not available'), el('p', { class: 'muted' }, 'You may be offline, or the database has not been updated to 1.10.0 yet.'))); return; }
  const ended = a.subscribed_plan && a.subscribed_plan !== a.plan_id;
  const date = a.period_end ? new Date(a.period_end).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const L = e.limits || {}, U = e.usage || {}, T = e.templates || {};
  const nLay = Object.keys(STUDIO.layouts).length;
  host.replaceChildren(...[
    el('div', { class: 'card' }, el('div', { class: 'row', style: 'justify-content:space-between;flex-wrap:wrap' }, el('div', {}, el('h3', { style: 'margin:0' }, a.plan_name + ' plan'), el('div', { class: 'muted small' }, (a.status === 'free' ? 'Free plan' : 'Status: ' + a.status) + (date ? ' · period ends ' + date : ''))),
        el('div', {}, el('span', { class: 'muted small' }, 'Outlets you own'), el('div', {}, el('b', {}, (a.owned_outlets || 0) + (a.limits && a.limits.max_owned_outlets != null ? ' of ' + a.limits.max_owned_outlets : ' (no limit)'))))),
      ended ? el('p', { class: 'muted', style: 'margin:10px 0 0' }, 'Your ' + a.subscribed_plan + ' subscription has ended, so Free limits apply. Your content is kept.') : null,
      e.plan_id !== a.plan_id ? null : null),
    ANDROID_APP ? null : Bill.trialCard(), ANDROID_APP ? null : Bill.card(a, plans), ANDROID_APP ? null : Founding.billingCard(),
    el('div', { class: 'card' }, el('h3', {}, 'This outlet: ' + Org.current.name), el('table', { class: 'mtable' }, el('tbody', {},
      usageRow('Stories created this month', U.stories_month || 0, L.max_stories_month == null ? null : L.max_stories_month),
      usageRow('Graphic exports this month', U.exports_month || 0, L.max_exports_month == null ? null : L.max_exports_month),
      usageRow('Frontpage editions this month', U.editions_month || 0, L.max_editions_month == null ? null : L.max_editions_month),
      usageRow('Contributors and invitations', U.contributors || 0, L.max_contributors == null ? null : L.max_contributors),
      usageRow('Storage', U.storage_bytes || 0, L.storage_mb == null ? null : L.storage_mb * 1048576 / 1048576, 'MB')), ), el('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Monthly counts restart on the 1st (Lagos time).')),
    el('div', { class: 'card' }, el('h3', {}, 'Included in this outlet'), el('ul', { style: 'margin:0;padding-left:18px' },
      el('li', {}, 'News graphic styles: ', el('b', {}, T.all ? 'all' : (T.news || []).length + ' of ' + STYLES.length)),
      el('li', {}, 'Frontpage styles: ', el('b', {}, T.all ? 'all' : (T.frontpage || []).length + ' of ' + FRONTPAGE_STYLES.length)),
      el('li', {}, 'Graphic Studio layouts: ', el('b', {}, T.all ? 'all' : (T.studio || []).length + ' of ' + nLay)),
      el('li', {}, 'Brand Kit: ', el('b', {}, Ent.brandFull() ? 'Full' : 'Basic')),
      ...PLAN_FEATURES.map(([k, l]) => el('li', {}, l + ': ', el('b', {}, Ent.feature(k) ? 'Yes' : 'No'))))),
    ANDROID_APP ? null : el('h3', { style: 'margin:22px 0 10px' }, 'Plans'),
    ANDROID_APP ? null : el('div', { class: 'plans-grid' }, plans.map(p => planCard(p, p.id === a.plan_id, Bill.actions(p, a)))),
    ANDROID_APP ? null : el('p', { class: 'muted small' }, Bill.data ? 'Your content is never deleted when a plan changes: limits only stop new additions.' : 'Plans are switched by the Mediary team for now. Message us to change plan. Your content is never deleted when a plan changes.')].filter(Boolean));
}
