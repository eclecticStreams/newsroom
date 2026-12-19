/* ---------- Free trials and promo codes (v1.16.0): Owner Console → Trials & codes ----------
   The rules live in the database (trial_*, promo_*); this page only edits settings and codes. Codes cannot be listed or read by anyone except the owner. */
const OFFER_STATE = { live: 'Live', paused: 'Paused', expired: 'Expired', scheduled: 'Scheduled', 'used up': 'Used up' };
async function conOffers(host, args, fail) {
  const sub = args[0] || 'codes', subs = [['codes', 'Promo codes'], ['trials', 'Free trial']];
  const nav = el('div', { class: 'seg', style: 'margin-bottom:14px' }, subs.map(([id, l]) => el('a', { class: 'segb' + (sub === id ? ' on' : ''), href: '#console/offers/' + id }, l)));
  const box = el('div'); host.replaceChildren(nav, box);
  try { await (sub === 'trials' ? conOfTrials : conOfCodes)(box); } catch (e) { fail(e); }
}
const ofDesc = c => c.kind === 'percent' ? c.value + '% off' : c.kind === 'fixed' ? fmtNaira(c.value) + ' off' : c.value + ' free month' + (c.value > 1 ? 's' : '') + ' (off the first payment)';

async function conOfCodes(box) {
  const [rows, plans] = await Promise.all([Rest.rpc('promo_admin_list', {}), Rest.get('plans', 'select=id,name,price_monthly_kobo&order=sort').catch(() => [])]), paid = plans.filter(p => p.price_monthly_kobo > 0);
  const pg = Pager.make('con-promos', 25), tb = el('tbody'), act = async (fn, args, ok) => { try { await Rest.rpc(fn, args); toast(ok, 's'); route(); } catch (e) { toast(e.message, 'e'); } };
  const paint = () => {
    const L = pg.apply(rows, paint, 'p');
    tb.replaceChildren(...(L.length ? L.map(c => el('tr', { 'data-code': c.code },
      el('td', {}, el('b', {}, c.code), c.description ? el('div', { class: 'muted small' }, c.description) : null), el('td', {}, ofDesc(c)),
      el('td', {}, (c.plan_ids && c.plan_ids.length ? c.plan_ids.map(id => (plans.find(p => p.id === id) || { name: id }).name).join(', ') : 'Every plan'), el('div', { class: 'muted small' }, c.cycle === 'any' ? 'Monthly or annual' : c.cycle === 'annual' ? 'Annual only' : 'Monthly only')),
      el('td', {}, c.starts_at ? fpDay(c.starts_at) : 'Now', ' → ', c.expires_at ? fpDay(c.expires_at) : 'No end'),
      el('td', {}, c.used + (c.max_uses ? ' / ' + c.max_uses : ''), el('div', { class: 'muted small' }, fmtNaira(c.given_kobo) + ' given')),
      el('td', {}, el('span', { class: 'chip' + (c.state === 'live' ? ' pub' : c.state === 'scheduled' ? ' mp' : ' draft') }, OFFER_STATE[c.state] || c.state)),
      el('td', { style: 'white-space:nowrap' }, el('button', { class: 'btn sm', onclick: () => form(c) }, 'Edit'), ' ',
        el('button', { class: 'btn sm ghost', onclick: () => act('promo_admin_set_active', { cid: c.id, on_: !c.active }, c.active ? 'Code paused' : 'Code resumed') }, c.active ? 'Pause' : 'Resume'), ' ',
        el('button', { class: 'btn sm ghost', onclick: async () => { if (await confirmDialog('Delete ' + c.code + '?', c.used ? 'This code has been used, so it cannot be deleted. Pause it instead.' : 'This removes the code for good.', 'Delete')) act('promo_admin_delete', { cid: c.id }, 'Code deleted'); } }, 'Delete')))) : [el('tr', {}, el('td', { colspan: 7, class: 'muted' }, 'No promo codes yet. Create the first one.'))]));
  };
  const form = c => {
    c = c || {}; const S = { plan_ids: new Set(c.plan_ids || []) }, ov = el('div', { class: 'modal-ov' }), msg = el('div', { class: 'small', style: 'margin-top:8px;color:#ff9aa3' }), locked = c.used > 0;
    const code = el('input', { id: 'pc-code', value: c.code || '', disabled: locked, placeholder: 'e.g. LAUNCH20', style: 'text-transform:uppercase' }), desc = el('input', { id: 'pc-desc', value: c.description || '', placeholder: 'Only you see this' });
    const kind = el('select', { id: 'pc-kind', disabled: locked }, [['percent', 'Percent off'], ['fixed', 'Naira off'], ['months', 'Free months (off the first payment)']].map(([v, l]) => el('option', { value: v, selected: (c.kind || 'percent') === v }, l)));
    const val = el('input', { id: 'pc-value', type: 'number', min: 1, disabled: locked, value: c.value == null ? '' : c.kind === 'fixed' ? c.value / 100 : c.value }), cyc = el('select', { id: 'pc-cycle' }, [['any', 'Monthly or annual'], ['monthly', 'Monthly only'], ['annual', 'Annual only']].map(([v, l]) => el('option', { value: v, selected: (c.cycle || 'any') === v }, l)));
    const sa = el('input', { id: 'pc-start', type: 'datetime-local', value: fpLocal(c.starts_at) }), ea = el('input', { id: 'pc-end', type: 'datetime-local', value: fpLocal(c.expires_at) }), mu = el('input', { id: 'pc-max', type: 'number', min: 1, value: c.max_uses || '', placeholder: 'No limit' });
    const hint = () => kind.value === 'percent' ? '1 to 100' : kind.value === 'fixed' ? 'In naira' : 'Number of months, 1 to 12'; const vf = field('Discount', val, hint()); kind.addEventListener('change', () => { const h = vf.querySelector('.hint,.muted'); if (h) h.textContent = hint(); });
    const pick = el('div', { class: 'row', style: 'gap:12px;flex-wrap:wrap' }, paid.map(p => el('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center' }, el('input', { type: 'checkbox', 'data-plan': p.id, style: 'width:auto', checked: S.plan_ids.has(p.id), onchange: e => { e.target.checked ? S.plan_ids.add(p.id) : S.plan_ids.delete(p.id); } }), p.name)));
    const save = el('button', { class: 'btn pri', id: 'pc-save', onclick: async () => {
      save.disabled = true; msg.textContent = '';
      try {
        const v = +val.value, p = { code: code.value.trim(), description: desc.value, kind: kind.value, value: kind.value === 'fixed' ? Math.round(v * 100) : Math.round(v), plan_ids: [...S.plan_ids], cycle: cyc.value, starts_at: sa.value ? fpIso(sa.value) : null, expires_at: ea.value ? fpIso(ea.value) : null, max_uses: mu.value ? +mu.value : null };
        if (c.id) { p.id = c.id; p.active = c.active; }
        await Rest.rpc('promo_admin_save', { p }); ov.remove(); toast(c.id ? 'Code saved' : 'Code created', 's'); route();
      } catch (e) { msg.textContent = e.message; save.disabled = false; }
    } }, 'Save');
    ov.append(el('div', { class: 'modal', style: 'max-width:560px' }, el('h3', {}, c.id ? 'Edit ' + c.code : 'New promo code'),
      locked ? el('p', { class: 'muted small', style: 'margin-top:0' }, 'This code has been used, so its name and discount are locked. You can still change who it applies to, its dates and its limit.') : null,
      el('div', { class: 'cols2' }, field('Code', code, '3 to 32 letters, numbers, - or _'), field('Note', desc)), el('div', { class: 'cols2' }, field('Kind', kind), vf),
      field('Applies to', pick, 'Leave all unticked for every plan'), el('div', { class: 'cols2' }, field('Payment', cyc), field('Maximum uses', mu, 'Empty = no limit')),
      el('div', { class: 'cols2' }, field('Starts', sa, 'Empty = now'), field('Ends', ea, 'Empty = no end')),
      el('p', { class: 'muted small' }, 'A code works only on a person\u2019s first payment, once per account. It is never added to a plan that already has a promotional price, or to another discount on the account. The charge never goes below ' + fmtNaira(10000) + '.'),
      msg, el('div', { class: 'row end', style: 'margin-top:12px' }, el('button', { class: 'btn', onclick: () => ov.remove() }, 'Cancel'), save)));
    document.body.append(ov);
  };
  const used = rows.reduce((n, c) => n + c.used, 0), given = rows.reduce((n, c) => n + +c.given_kobo, 0);
  box.replaceChildren(el('div', { class: 'card' }, el('div', { class: 'row', style: 'justify-content:space-between;flex-wrap:wrap' }, el('div', {}, el('h3', { style: 'margin:0' }, 'Promo codes'),
      el('div', { class: 'muted small' }, rows.length + ' code' + (rows.length === 1 ? '' : 's') + ' · used ' + used + ' time' + (used === 1 ? '' : 's') + ' · ' + fmtNaira(given) + ' given in total')), el('button', { class: 'btn pri', id: 'pc-new', onclick: () => form() }, 'New code')),
    el('div', { style: 'overflow-x:auto;margin-top:12px' }, el('table', { class: 'mtable' }, el('thead', {}, el('tr', {}, ['Code', 'Discount', 'Applies to', 'Dates', 'Uses', 'State', ''].map(h => el('th', {}, h)))), tb)), pg.bar));
  paint();
}

async function conOfTrials(box) {
  const [D, plans] = await Promise.all([Rest.rpc('trial_admin_get', {}), Rest.get('plans', 'select=id,name,price_monthly_kobo,active&order=sort').catch(() => [])]), C = D.config, st = D.stats, paid = plans.filter(p => p.price_monthly_kobo > 0 && p.active);
  const on = el('input', { type: 'checkbox', id: 'tr-on', style: 'width:auto', checked: C.enabled }), days = el('input', { id: 'tr-days', type: 'number', min: 1, max: 60, value: C.days }), pl = el('select', { id: 'tr-plan' }, paid.map(p => el('option', { value: p.id, selected: p.id === C.plan_id }, p.name)));
  const save = el('button', { class: 'btn pri', id: 'tr-save', onclick: async () => { save.disabled = true; try { await Rest.rpc('trial_admin_save', { enabled: on.checked, days: +days.value, plan_id: pl.value }); toast('Trial settings saved', 's'); route(); } catch (e) { toast(e.message, 'e'); save.disabled = false; } } }, 'Save');
  const rate = st.started ? Math.round(st.converted / st.started * 100) + '%' : '—', pg = Pager.make('con-trials', 10), tb = el('tbody');
  const paint = () => { const L = pg.apply(D.recent, paint, 't'); tb.replaceChildren(...(L.length ? L.map(r => el('tr', {}, el('td', {}, r.email || '—'), el('td', {}, r.plan_id), el('td', {}, fpDay(r.started_at)), el('td', {}, fpDay(r.ends_at)), el('td', {}, el('span', { class: 'chip' + (r.status === 'converted' ? ' pub' : r.status === 'active' ? ' mp' : ' draft') }, { active: 'On trial', ended: 'Ended', converted: 'Paid' }[r.status] || r.status)))) : [el('tr', {}, el('td', { colspan: 5, class: 'muted' }, 'Nobody has started a trial yet.'))])); };
  const stat = (n, l) => el('div', { class: 'card', style: 'flex:1;min-width:120px;text-align:center;margin:0' }, el('div', { style: 'font-size:26px;font-weight:700' }, String(n)), el('div', { class: 'muted small' }, l));
  box.replaceChildren(
    el('div', { class: 'card' }, el('h3', { style: 'margin-top:0' }, 'Free trial'), el('p', { class: 'muted small', style: 'margin-top:0' }, 'A trial needs no card and takes no payment. It is once per account, only for accounts that have never paid, and when it ends the account goes back to Free (nothing is deleted).'),
      el('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;margin-bottom:10px' }, on, el('span', {}, 'Offer free trials')), el('div', { class: 'cols2' }, field('Length (days)', days, '1 to 60'), field('Plan the trial gives', pl)), el('div', { class: 'row', style: 'margin-top:8px' }, save)),
    el('div', { class: 'row', style: 'gap:12px;flex-wrap:wrap;margin:14px 0' }, stat(st.started, 'Trials started'), stat(st.active, 'On trial now'), stat(st.converted, 'Became paying'), stat(rate, 'Converted')),
    el('div', { class: 'card' }, el('h3', { style: 'margin-top:0' }, 'Recent trials'), el('div', { style: 'overflow-x:auto' }, el('table', { class: 'mtable' }, el('thead', {}, el('tr', {}, ['Account', 'Plan', 'Started', 'Ends', 'Status'].map(h => el('th', {}, h)))), tb)), pg.bar));
  paint();
}
