/* ---------- Owner Console: plans, templates, accounts, usage, storage (v1.10.0) ---------- */
const conBytes = b => b >= 1073741824 ? (b / 1073741824).toFixed(2) + ' GB' : b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB';
const conLimTxt = v => v == null ? 'Unlimited' : v;
const CON_STATUS = ['free', 'pending', 'active', 'past_due', 'cancelled', 'expired', 'suspended'];

/* ----- Plans ----- */
async function conPlans(host, a, fail) {
  try {
    const plans = await Con.get('platform_plans');
    const list = () => {
      host.replaceChildren(el('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:12px' }, el('p', { class: 'muted small', style: 'margin:0' }, 'Every number here is data: change it and the database enforces the new value straight away. Existing content is never deleted when a plan changes.'), el('button', { class: 'btn primary', onclick: () => edit(null) }, '+ New plan')),
        el('div', { class: 'card', style: 'overflow-x:auto' }, el('table', { class: 'mtable' }, el('thead', {}, el('tr', {}, ['Plan', 'Monthly', 'Annual', 'Subscribers', 'Shown', ''].map(h => el('th', {}, h)))),
          el('tbody', {}, plans.map(p => el('tr', {}, el('td', {}, el('b', {}, p.name), el('div', { class: 'muted small' }, p.id + ' · ' + (p.tagline || ''))), el('td', {}, p.price_monthly_kobo ? fmtNaira(p.price_monthly_kobo) : 'Free'), el('td', {}, p.price_annual_kobo ? fmtNaira(p.price_annual_kobo) : '—'),
            el('td', {}, p.subscribers), el('td', {}, (p.active ? 'Active' : 'Inactive') + (p.listed ? '' : ' · hidden')),
            el('td', {}, el('button', { class: 'btn sm', onclick: () => edit(p) }, 'Edit'), ' ', el('button', { class: 'btn sm ghost', onclick: () => edit(p, true) }, 'Duplicate'))))))));
    };
    function edit(p, dup) {
      const isNew = !p || dup, P = JSON.parse(JSON.stringify(p || { id: '', name: '', tagline: '', description: '', sort: 100, active: true, listed: true, price_monthly_kobo: 0, price_annual_kobo: 0, limits: {}, features: { brand_kit: 'basic', studio: true, frontpage: true, assignments: false, collaboration: false, support: 'standard' }, templates: { all: false, news: [], frontpage: [], studio: [] } }));
      if (dup) { P.id = ''; P.name = 'Copy of ' + P.name; P.listed = false; }
      const V = { reason: '', mon: (P.price_monthly_kobo || 0) / 100, ann: (P.price_annual_kobo || 0) / 100, pm: P.promo_monthly_kobo == null ? '' : P.promo_monthly_kobo / 100, pa: P.promo_annual_kobo == null ? '' : P.promo_annual_kobo / 100 };
      const inp = (label, k, type, hint) => field(label, el('input', { type: type || 'text', value: P[k] == null ? '' : P[k], oninput: e => { P[k] = type === 'number' ? +e.target.value : e.target.value; } }), hint);
      const inputs = {}, money = (label, k) => field(label, inputs[k] = el('input', { type: 'number', min: 0, value: V[k], placeholder: k === 'pm' || k === 'pa' ? 'No promo' : '0', oninput: e => { V[k] = e.target.value.trim(); } }));
      const chk = (label, get, set) => el('label', { style: 'display:flex;gap:8px;align-items:center;margin:4px 0' }, el('input', { type: 'checkbox', checked: get(), onchange: e => set(e.target.checked) }), label);
      const lim = PLAN_LIMITS.map(([k, l]) => field(l, el('input', { type: 'number', min: 0, placeholder: 'Unlimited', value: P.limits[k] == null ? '' : P.limits[k], oninput: e => { const v = e.target.value.trim(); if (v === '') delete P.limits[k]; else P.limits[k] = Math.max(0, Math.floor(+v)); } })));
      const t = P.templates || {};
      host.replaceChildren(el('button', { class: 'btn', onclick: list }, '← All plans'), el('div', { class: 'card', style: 'margin-top:12px' }, el('h3', {}, isNew ? 'New plan' : 'Edit ' + p.name),
        el('div', { class: 'cols2' }, isNew ? inp('Plan id (letters, numbers, - _)', 'id') : field('Plan id', el('input', { value: P.id, disabled: true })), inp('Name', 'name')),
        inp('Tagline', 'tagline'), inp('Description (optional)', 'description'),
        el('div', { class: 'cols3' }, inp('Order on the plans page', 'sort', 'number', 'Also decides which plan is “next up” for upgrade prompts'), el('div', {}, chk('Active (can be assigned)', () => P.active, v => P.active = v), chk('Shown on the plans page', () => P.listed, v => P.listed = v))),
        el('h4', {}, 'Prices (₦)'), el('div', { class: 'cols2' }, money('Monthly price', 'mon'), money('Annual price', 'ann')),
        el('div', { class: 'row', style: 'margin:-4px 0 8px' }, el('button', { class: 'btn sm ghost', onclick: () => { V.ann = (+V.mon || 0) * 10; inputs.ann.value = V.ann; } }, 'Set annual = 10 × monthly')),
        el('div', { class: 'cols3' }, money('Promo monthly (optional)', 'pm'), money('Promo annual (optional)', 'pa'), inp('Promo label', 'promo_label')),
        el('h4', {}, 'Limits'), el('p', { class: 'muted small', style: 'margin:-4px 0 8px' }, 'Leave a box empty for unlimited.'), el('div', { class: 'cols3' }, ...lim),
        el('h4', {}, 'Features'), el('div', { class: 'cols2' }, field('Brand Kit', el('select', { onchange: e => { P.features.brand_kit = e.target.value; } }, [['basic', 'Basic (name, one logo, colours)'], ['full', 'Full (alt logo, fonts, tagline, contacts)']].map(([v, l]) => el('option', { value: v, selected: (P.features.brand_kit || 'full') === v }, l)))),
          field('Support (label only)', el('select', { onchange: e => { P.features.support = e.target.value; } }, ['standard', 'priority'].map(v => el('option', { value: v, selected: P.features.support === v }, v))))),
        el('div', { class: 'cols2' }, PLAN_FEATURES.map(([k, l]) => chk(l, () => P.features[k] !== false, v => P.features[k] = v))),
        el('h4', {}, 'Templates'), el('p', { class: 'muted small' }, (t.all ? 'All templates, including new ones.' : planTemplateCounts(P)) + ' Change them on the '), el('a', { href: '#console/templates' }, 'Templates tab'),
        field('Reason for this change (recorded in Activity)', el('input', { value: '', placeholder: 'e.g. Raised Starter exports for the launch', oninput: e => { V.reason = e.target.value; } })),
        el('div', { class: 'row end' }, el('button', { class: 'btn primary', onclick: save }, isNew ? 'Create plan' : 'Save plan'))));
      async function save() {
        const kobo = v => v === '' || v == null ? null : Math.round(+v * 100);
        const payload = Object.assign({}, P, { price_monthly_kobo: kobo(V.mon) || 0, price_annual_kobo: kobo(V.ann) || 0, promo_monthly_kobo: kobo(V.pm), promo_annual_kobo: kobo(V.pa) });
        delete payload.subscribers;
        try { await Con.get('platform_save_plan', { plan: payload, reason: V.reason || null }); toast('Plan saved', 's'); conPlans(host, a, fail); } catch (er) { toast(er.message, 'e'); }
      }
    }
    list();
  } catch (e) { fail(e); }
}

/* ----- Templates: which plan includes which template ----- */
async function conTemplates(host, a, fail) {
  try {
    const plans = (await Con.get('platform_plans')).filter(p => p.active);
    const W = {}; plans.forEach(p => { const t = p.templates || {}; W[p.id] = { all: !!t.all, news: new Set(t.news || []), frontpage: new Set(t.frontpage || []), studio: new Set(t.studio || []) }; });
    function ser(w) { return { all: w.all, news: [...w.news].sort((x, y) => x - y), frontpage: [...w.frontpage].sort((x, y) => x - y), studio: [...w.studio].sort() }; }
    const fams = STUDIO_FAMILIES.map(f => ({ f, ls: Object.values(STUDIO.layouts).filter(l => l.family === f.id) }));
    const cell = (p, set, id) => el('td', { class: 'c' }, el('input', { type: 'checkbox', checked: W[p.id].all || W[p.id][set].has(id), disabled: W[p.id].all, onchange: e => { e.target.checked ? W[p.id][set].add(id) : W[p.id][set].delete(id); count(); } }));
    const counts = el('tr'); const count = () => counts.replaceChildren(el('th', {}, 'Included'), ...plans.map(p => el('th', { class: 'c' }, W[p.id].all ? 'All' : `${W[p.id].news.size}/${W[p.id].frontpage.size}/${W[p.id].studio.size}`)));
    const rate = {};
    const rows = (title, set, items) => [el('tr', {}, el('th', { colspan: plans.length + 1, style: 'background:#0f1a44' }, title)), ...items.map(([id, name]) => el('tr', {}, el('td', {}, name), ...plans.map(p => cell(p, set, id))))];
    const head = el('tr', {}, el('th', {}, 'Template'), ...plans.map(p => el('th', { class: 'c' }, p.name)));
    const body = el('tbody', {},
      el('tr', {}, el('td', {}, el('b', {}, 'All templates, including future ones')), ...plans.map(p => el('td', { class: 'c' }, el('input', { type: 'checkbox', checked: W[p.id].all, onchange: e => { W[p.id].all = e.target.checked; paintBody(); } })))),
      el('tr', {}, el('td', {}, 'Fill by share of each family'), ...plans.map(p => el('td', { class: 'c' }, el('input', { type: 'number', min: 0, max: 100, placeholder: '%', style: 'width:54px', oninput: e => { rate[p.id] = +e.target.value; } }), ' ', el('button', { class: 'btn sm ghost', disabled: W[p.id].all, onclick: () => { const r = (rate[p.id] || 0) / 100; W[p.id].news = new Set(STYLES.slice(0, Math.ceil(STYLES.length * r)).map(s => s.id)); W[p.id].frontpage = new Set(FRONTPAGE_STYLES.slice(0, Math.ceil(FRONTPAGE_STYLES.length * r)).map(s => s.id)); W[p.id].studio = new Set(fams.flatMap(({ ls }) => ls.slice(0, Math.ceil(ls.length * r)).map(l => l.key))); paintBody(); } }, 'Apply')))),
      counts);
    const tb = el('tbody'); function paintBody() { count(); tb.replaceChildren(...rows('News graphic styles', 'news', STYLES.map(s => [s.id, s.id + ' · ' + s.name])), ...rows('Frontpage styles', 'frontpage', FRONTPAGE_STYLES.map(s => [s.id, s.id + ' · ' + s.name])), ...fams.flatMap(({ f, ls }) => rows('Studio · ' + f.name + ' (' + ls.length + ' layouts, each in 4 tones)', 'studio', ls.map(l => [l.key, l.name])))); }
    let reason = '';
    host.replaceChildren(el('p', { class: 'muted small' }, 'Tick what each plan includes. “Included” shows news styles / Frontpage styles / Studio layouts. A template left out of a plan is shown locked with an upgrade hint, and the database refuses to save or export it. New templates added in future releases start unassigned, except on plans marked “All templates”.'),
      el('div', { class: 'card', style: 'overflow-x:auto' }, el('table', { class: 'mtable' }, el('thead', {}, head), body, tb)),
      field('Reason for this change (recorded in Activity)', el('input', { placeholder: 'e.g. Moved 3 promo layouts into Starter', oninput: e => { reason = e.target.value; } })),
      el('div', { class: 'row end' }, el('button', { class: 'btn primary', onclick: async () => {
        try { let n = 0; for (const p of plans) { const t = ser(W[p.id]); if (JSON.stringify(t) === JSON.stringify(ser({ all: !!(p.templates || {}).all, news: new Set((p.templates || {}).news || []), frontpage: new Set((p.templates || {}).frontpage || []), studio: new Set((p.templates || {}).studio || []) }))) continue; const payload = Object.assign({}, p, { templates: t }); delete payload.subscribers; await Con.get('platform_save_plan', { plan: payload, reason: reason || 'Template access changed' }); n++; }
          toast(n ? n + ' plan' + (n > 1 ? 's' : '') + ' updated' : 'Nothing changed', n ? 's' : 'i'); if (n) conTemplates(host, a, fail); } catch (er) { toast(er.message, 'e'); } } }, 'Save template access')));
    paintBody();
  } catch (e) { fail(e); }
}

/* ----- Accounts: who is on which plan, complimentary access, overrides ----- */
async function conAccounts(host, a, fail) {
  try {
    const plans = await Con.get('platform_plans');
    let q = ''; const pg = Pager.remote('con-accounts', 25, (off, lim) => Con.get('platform_accounts_page', { q, lim, off }), L => paint(L)), reload = () => pg.load(q), reloadSoon = debounce(reload, 300);   // 1.19.0: server-side paging
    const tbl = el('div', { class: 'card', style: 'overflow-x:auto' });
    const paint = L => {
      pg.put(tbl, el('table', { class: 'mtable' }, el('thead', {}, el('tr', {}, ['Person', 'Plan', 'Status', 'Ends', 'Outlets', ''].map(h => el('th', {}, h)))),
        el('tbody', {}, L.map(x => { const ac = x.account || {}, lim = (ac.limits || {}).max_owned_outlets; return el('tr', {}, el('td', {}, el('b', {}, x.name || x.email), el('div', { class: 'muted small' }, x.email)), el('td', {}, ac.plan_name + (x.overrides ? ' · overrides' : '')), el('td', {}, ac.status + (ac.subscribed_plan && ac.subscribed_plan !== ac.plan_id ? ' (ended)' : '')), el('td', {}, ac.period_end ? Con.day(ac.period_end) : '—'), el('td', {}, (ac.owned_outlets || 0) + (lim != null ? ' / ' + lim : '')), el('td', {}, el('button', { class: 'btn sm', onclick: () => manage(x) }, 'Manage'))); })))); };
    host.replaceChildren(el('input', { placeholder: 'Search by name or email', style: 'margin-bottom:12px;max-width:340px', oninput: e => { q = e.target.value.trim(); reloadSoon(); } }), tbl); reload();
    function manage(x) {
      const ac = x.account || {}, sub = x.subscription || {}, ov = x.overrides || { limits: {}, features: {} };
      const S = { plan: sub.plan_id || 'free', cycle: sub.cycle || 'monthly', status: sub.status || 'free', end: sub.current_period_end ? String(sub.current_period_end).slice(0, 10) : '', grace: sub.grace_days == null ? 7 : sub.grace_days, limits: Object.assign({}, ov.limits), reason: '' };
      const sel = (opts, k) => el('select', { onchange: e => { S[k] = e.target.value; } }, opts.map(([v, l]) => el('option', { value: v, selected: S[k] === v }, l)));
      host.replaceChildren(el('button', { class: 'btn', onclick: () => conAccounts(host, a, fail) }, '← All accounts'), el('div', { class: 'card', style: 'margin-top:12px' }, el('h3', {}, x.name || x.email), el('div', { class: 'muted small' }, x.email + ' · now on the ' + ac.plan_name + ' plan'),
        el('div', { class: 'cols3' }, field('Plan', sel(plans.map(p => [p.id, p.name + (p.active ? '' : ' (inactive)')]), 'plan')), field('Billing cycle', sel([['monthly', 'Monthly'], ['annual', 'Annual']], 'cycle')), field('Status', sel(CON_STATUS.map(s => [s, s]), 'status'))),
        el('div', { class: 'cols2' }, field('Paid until (empty = no end date)', el('input', { type: 'date', value: S.end, oninput: e => { S.end = e.target.value; } })), field('Grace days after the end date', el('input', { type: 'number', min: 0, max: 60, value: S.grace, oninput: e => { S.grace = +e.target.value; } }))),
        el('h4', {}, 'Allowance overrides for this account'), el('p', { class: 'muted small', style: 'margin:-4px 0 8px' }, 'Empty follows the plan. −1 = unlimited. Use these for complimentary access, extra outlets or extra storage.'),
        el('div', { class: 'cols3' }, PLAN_LIMITS.map(([k, l]) => field(l, el('input', { type: 'number', min: -1, placeholder: 'Plan: ' + conLimTxt((ac.limits || {})[k]), value: S.limits[k] == null ? '' : S.limits[k], oninput: e => { const v = e.target.value.trim(); if (v === '') delete S.limits[k]; else S.limits[k] = Math.max(-1, Math.floor(+v)); } })))),
        field('Reason (required, recorded in Activity)', el('input', { placeholder: 'e.g. Complimentary Pro for 3 months, partnership', oninput: e => { S.reason = e.target.value; } })),
        el('div', { class: 'row end' }, el('button', { class: 'btn primary', onclick: async () => {
          try { await Con.get('platform_set_account', { target: x.id, new_plan: S.plan, new_cycle: S.cycle, new_status: S.status, new_period_end: S.end ? new Date(S.end + 'T23:59:59').toISOString() : null, new_grace: S.grace, new_limits: S.limits, new_features: ov.features || {}, reason: S.reason });
            toast('Account updated', 's'); conAccounts(host, a, fail); } catch (er) { toast(er.message, 'e'); } } }, 'Save account'))));
    }
  } catch (e) { fail(e); }
}

/* ----- Usage ----- */
async function conUsage(host, a, fail) {
  try {
    const [u, plans] = await Promise.all([Con.get('platform_usage'), Con.get('platform_plans')]);
    const pn = id => (plans.find(p => p.id === id) || { name: id }).name;
    const pct = (used, l) => l ? Math.round(used / l * 100) : 0;
    const near = [];
    (u.outlets_usage || []).forEach(o => { const L = o.limits || {}, U = o.usage || {}; [['stories_month', 'max_stories_month', 'stories this month'], ['exports_month', 'max_exports_month', 'exports this month'], ['editions_month', 'max_editions_month', 'editions this month'], ['contributors', 'max_contributors', 'contributors']].forEach(([uk, lk, n]) => { if (L[lk] != null && pct(U[uk] || 0, L[lk]) >= 80) near.push([o, `${U[uk]} of ${L[lk]} ${n}`, pct(U[uk], L[lk])]); }); if (L.storage_mb != null && pct((U.storage_bytes || 0) / 1048576, L.storage_mb) >= 80) near.push([o, `${conBytes(U.storage_bytes)} of ${L.storage_mb} MB storage`, pct(U.storage_bytes / 1048576, L.storage_mb)]); });
    host.replaceChildren(el('div', { class: 'cols4', style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px' },
      conStat(u.accounts, 'Accounts', u.owners + ' own an outlet'), conStat(u.outlets, 'Outlets'), conStat(u.stories_month, 'Stories this month'), conStat(u.exports_month, 'Graphic exports this month'), conStat(u.editions_month, 'Frontpage editions this month'), conStat(u.contributors, 'Contributors in total')),
      el('div', { class: 'card' }, el('h3', {}, 'Accounts by plan'), el('table', { class: 'mtable' }, el('tbody', {}, Object.entries(u.by_plan || {}).map(([k, n]) => el('tr', {}, el('td', {}, pn(k)), el('td', { class: 'c' }, n)))))),
      el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Close to a limit (80% or more)'), near.length ? el('table', { class: 'mtable' }, el('tbody', {}, near.sort((x, y) => y[2] - x[2]).map(([o, t, p]) => el('tr', {}, el('td', {}, el('a', { href: '#console/outlet/' + o.id }, o.name)), el('td', {}, pn(o.plan_id)), el('td', {}, t), el('td', { class: 'c' }, p + '%'))))) : el('p', { class: 'muted' }, 'No outlet is close to a limit.')),
      el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Subscriptions ending within 14 days'), (u.expiring || []).length ? el('table', { class: 'mtable' }, el('tbody', {}, u.expiring.map(x => el('tr', {}, el('td', {}, x.email), el('td', {}, pn(x.plan_id)), el('td', {}, x.status), el('td', {}, Con.day(x.period_end)))))) : el('p', { class: 'muted' }, 'None.')),
      el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Payments'), el('p', { class: 'muted', style: 'margin:0' }, 'Revenue, failed payments and receipts are on the ', el('a', { href: '#console/payments' }, 'Payments tab'), '.')));
  } catch (e) { fail(e); }
}

/* ----- Storage ----- */
async function conStorage(host, a, fail) {
  try {
    const [s, plans] = await Promise.all([Con.get('platform_storage'), Con.get('platform_plans')]);
    let api = { r2: { configured: false } }; try { api = await (await fetch('/api/media?op=status')).json(); } catch (e) { }
    const pn = id => (plans.find(p => p.id === id) || { name: id }).name, cap = s.capacity_mb, cfg = s.config || {}, prov = s.by_provider || {};
    const alloc = (s.outlets || []).reduce((n, o) => n + (o.limit_mb || 0), 0), unl = (s.outlets || []).filter(o => o.limit_mb == null).length;
    const F = { cap: cap, base: cfg.base || '', provider: cfg.provider || 'supabase', reason: '' }, log = el('div', { class: 'muted small', style: 'margin-top:8px;white-space:pre-wrap' });
    const ulog = el('div', { class: 'muted small', style: 'margin-top:8px;white-space:pre-wrap' }), say = t => { log.textContent = t; }, again = () => conStorage(host, a, fail);
    const step = async (fn) => { try { await fn(); } catch (er) { toast(er.message, 'e'); say('Stopped: ' + er.message); } };
    const delSupabase = async path => { try { await httpJson(CLOUD.url + '/storage/v1/object/photos/' + path.split('/').map(encodeURIComponent).join('/'), { method: 'DELETE' }, await Auth.token()); return true; } catch (e) { return e.status === 404; } };
    const card = (title, ...kids) => el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, title), ...kids);
    host.replaceChildren(el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px' },
        conStat(conBytes(s.total_bytes), 'Stored now', s.files + ' files'), conStat(cap ? Math.round(s.total_bytes / 1048576 / cap * 100) + '%' : '—', 'Of capacity', cap ? 'Capacity ' + cap + ' MB' : 'Set the capacity below'), conStat(conBytes(s.uploaded_7d), 'Uploaded in 7 days'), conStat(conBytes(s.uploaded_30d), 'Uploaded in 30 days')),
      cap && (alloc > cap || unl) ? el('div', { class: 'warnbox', style: 'margin-bottom:14px' }, `Allowances handed out to outlets add up to ${alloc} MB${unl ? ', and ' + unl + ' outlet(s) have no limit' : ''}, against a real capacity of ${cap} MB. They are promises you may not be able to keep if every outlet fills up.`) : null,
      card('Where new photos go', el('p', { class: 'muted small', style: 'margin:-6px 0 10px' }, `Supabase Storage: ${(prov.supabase || { files: 0 }).files} files, ${conBytes((prov.supabase || { bytes: 0 }).bytes)}. Cloudflare R2: ${(prov.r2 || { files: 0 }).files} files, ${conBytes((prov.r2 || { bytes: 0 }).bytes)}. R2 on this server: `, el('b', {}, api.r2 && api.r2.configured ? 'keys found' : 'not set up (add the R2 keys in Vercel; see SETUP-v1.11.0.md)')),
        el('div', { class: 'cols2' }, field('Public address of the R2 bucket', el('input', { value: F.base, placeholder: 'https://media.yourdomain.com', oninput: e => { F.base = e.target.value.trim(); } }), 'Where readers load photos from (a custom domain, or the bucket’s r2.dev address).'),
          field('Send new photos to', el('select', { onchange: e => { F.provider = e.target.value; } }, [['supabase', 'Supabase Storage'], ['r2', 'Cloudflare R2']].map(([v, l]) => el('option', { value: v, selected: F.provider === v }, l))))),
        field('Reason (recorded in Activity)', el('input', { placeholder: 'e.g. R2 bucket created and tested', oninput: e => { F.reason = e.target.value; } })),
        el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: () => step(async () => { if (F.base !== (cfg.base || '')) await Con.get('platform_set_config', { cfg_key: 'media_public_base', cfg_value: F.base, reason: F.reason }); if (F.provider !== (cfg.provider || 'supabase')) await Con.get('platform_set_config', { cfg_key: 'media_provider', cfg_value: F.provider, reason: F.reason }); toast('Saved', 's'); again(); }) }, 'Save')),
        el('p', { class: 'muted small', style: 'margin:8px 0 0' }, 'Switching only changes where NEW photos go. Photos already stored keep working from where they are until you move them below.')),
      card('Move existing photos to R2', s.to_move || s.legacy_to_purge ? [
        el('p', { class: 'muted small', style: 'margin:-6px 0 10px' }, 'Three steps, in order. Nothing is deleted until step 3, and you can stop and continue at any time.'),
        el('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px' },
          el('button', { class: 'btn', disabled: !s.to_move || !(api.r2 && api.r2.configured) || cfg.provider !== 'r2' && !cfg.base, onclick: () => step(async () => { let left = s.to_move, bad = 0; while (left > 0) { const r = await Media.api({ op: 'migrate', batch: 10 }); bad += r.failed.length; left = r.remaining; say(`Copied so far… ${s.to_move - left} of ${s.to_move}` + (bad ? `, ${bad} failed` : '')); if (!r.moved) break; } toast(left ? 'Some files could not be copied' : 'All photos copied to R2', left ? 'w' : 's'); again(); }) }, `1. Copy ${s.to_move} photo(s) to R2`),
          el('button', { class: 'btn', disabled: s.to_move > 0 || !s.legacy_to_purge, onclick: async () => { if (!F.reason.trim()) return toast('Give a reason above first', 'w'); if (!await confirmDialog('Point saved references at R2?', 'Every story photo, graphic and brand logo will be switched to the new address. Old photo links keep working until step 3.', 'Switch')) return; step(async () => { const r = await Con.get('platform_media_rewrite_urls', { old_prefix: Cloud.pub() + 'photos/', reason: F.reason }); toast(`Updated ${r.stories} stories, ${r.graphics} graphics, ${r.settings} settings`, 's'); again(); }); } }, '2. Point saved references at R2'),
          el('button', { class: 'btn', disabled: !s.legacy_to_purge || s.to_move > 0, onclick: async () => { if (!await confirmDialog('Delete the old Supabase copies?', 'Only do this after step 2 and after checking a few photos load from R2. This cannot be undone.', 'Delete')) return; step(async () => { let n = 0; for (;;) { const b = await Con.get('platform_media_legacy', { batch: 50 }); if (!b.files.length) break; const done = []; for (const f of b.files) if (await delSupabase(f.legacy_path)) done.push(f.id); if (!done.length) throw new Error('Could not delete from Supabase'); await Con.get('platform_media_legacy_done', { ids: done }); n += done.length; say('Deleted ' + n + ' old copies…'); } toast('Old copies deleted', 's'); again(); }); } }, `3. Delete ${s.legacy_to_purge || 0} old Supabase copies`)),
        log] : el('p', { class: 'muted', style: 'margin:0' }, 'Nothing to move: no photo is waiting in Supabase Storage.')),
      card('Unused files', el('p', { class: 'muted small', style: 'margin:-6px 0 10px' }, 'Files no story, graphic or brand setting refers to any more (older than a day). Finding them changes nothing.'),
        el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => step(async () => { const o = await Con.get('platform_media_orphans'); ulog.textContent = (o.count ? `${o.count} unused file(s), ${conBytes(o.bytes)}.` : 'No unused files.');
          if (o.count) ulog.append(el('div', { style: 'margin-top:8px' }, el('button', { class: 'btn', onclick: async () => { if (!F.reason.trim()) return toast('Give a reason in “Where new photos go” first', 'w'); if (!await confirmDialog('Delete ' + o.count + ' unused file(s)?', 'This cannot be undone.', 'Delete')) return; step(async () => { const del = await Con.get('platform_media_delete', { ids: o.files.map(f => f.id), reason: F.reason }); const r2 = del.filter(f => f.provider === 'r2'); if (r2.length) await Media.api({ op: 'delete', files: r2 }); for (const f of del.filter(f => f.provider === 'supabase')) await delSupabase(f.path); toast(del.length + ' file(s) deleted', 's'); again(); }); } }, 'Delete these files'))); }) }, 'Find unused files')), ulog),
      card('Real storage capacity', el('p', { class: 'muted small', style: 'margin:-6px 0 10px' }, 'The space your Supabase plan (or R2 allowance) really includes, so this page can warn you before you promise more than you have.'),
        el('div', { class: 'row' }, el('input', { type: 'number', min: 1, value: cap || '', style: 'max-width:160px', oninput: e => { F.cap = +e.target.value; } }), el('span', { class: 'muted' }, 'MB'), el('button', { class: 'btn', onclick: () => step(async () => { await Con.get('platform_set_config', { cfg_key: 'storage_capacity_mb', cfg_value: F.cap, reason: F.reason }); toast('Saved', 's'); again(); }) }, 'Save'))),
      card('By plan', el('table', { class: 'mtable' }, el('tbody', {}, Object.entries(s.by_plan || {}).map(([k, b]) => el('tr', {}, el('td', {}, pn(k)), el('td', {}, conBytes(b))))))),
      el('div', { class: 'card', style: 'margin-top:14px;overflow-x:auto' }, el('h3', {}, 'By outlet'), el('table', { class: 'mtable' }, el('thead', {}, el('tr', {}, ['Outlet', 'Plan', 'Used', 'Allowance'].map(h => el('th', {}, h)))),
        el('tbody', {}, (s.outlets || []).slice().sort((x, y) => y.bytes - x.bytes).map(o => el('tr', {}, el('td', {}, el('a', { href: '#console/outlet/' + o.id }, o.name)), el('td', {}, pn(o.plan_id)), el('td', {}, conBytes(o.bytes)), el('td', {}, o.limit_mb == null ? 'Unlimited' : o.limit_mb + ' MB (' + Math.round(o.bytes / 1048576 / o.limit_mb * 100) + '%)')))))),
      el('div', { class: 'card', style: 'margin-top:14px;overflow-x:auto' }, el('h3', {}, 'Largest files'), el('table', { class: 'mtable' }, el('tbody', {}, (s.largest || []).map(f => el('tr', {}, el('td', { class: 'small' }, f.name), el('td', {}, f.outlet || ''), el('td', {}, f.provider), el('td', {}, conBytes(f.bytes)), el('td', {}, Con.day(f.at))))))),
      el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Recent upload problems'), (s.errors || []).length ? el('table', { class: 'mtable' }, el('tbody', {}, s.errors.map(e => el('tr', {}, el('td', {}, Con.day(e.at)), el('td', {}, e.outlet || ''), el('td', {}, e.provider || ''), el('td', { class: 'small' }, e.message))))) : el('p', { class: 'muted', style: 'margin:0' }, 'None reported.')));
  } catch (e) { fail(e); }
}

/* ----- Payments (v1.12.0) ----- */
async function conPayments(host, a, fail) {
  try {
    const [P, api] = await Promise.all([Con.get('platform_payments', { max_rows: 1 }), fetch('/api/billing?op=status').then(r => r.json()).catch(() => null)]);
    const T = P.totals || {}, ps = (api && api.paystack) || {};
    let flt = 'all', pq = ''; const page = (off, lim) => Con.get('platform_payments_page', { flt, q: pq, lim, off }), pg = Pager.remote('con-payments', 25, page, L => paint(L));   // 1.19.0: server-side paging
    const tick = (ok, yes, no) => el('li', { style: 'margin:4px 0' }, el('b', { style: 'color:' + (ok ? '#5fe3ad' : '#ffcb6b') }, ok ? '✓ ' : '✗ '), ok ? yes : no);
    const stChip = st => el('span', { class: 'chip' + (st === 'success' ? ' pub' : st === 'review' ? ' mp' : st === 'pending' ? '' : ' draft') }, BILL_STATUS[st] || st);
    const hook = location.origin + '/api/paystack-webhook';
    const tbl = el('div', { style: 'overflow-x:auto' });
    const draw = () => pg.load(flt + '|' + pq), drawSoon = debounce(draw, 300);
    const paint = list => {
      pg.put(tbl, list.length ? el('table', { class: 'mtable' }, el('thead', {}, el('tr', {}, ['Date', 'Account', 'Plan', 'Amount', 'Status', 'Receipt / reference'].map(h => el('th', {}, h)))),
        el('tbody', {}, list.map(r => el('tr', {}, el('td', {}, Con.day(r.paid_at || r.created_at)), el('td', {}, r.email || '—'), el('td', {}, r.plan_name + ' · ' + r.cycle + (r.kind !== 'new' ? ' · ' + r.kind : '')), el('td', {}, fmtNaira(r.amount_kobo)),
          el('td', {}, stChip(r.status), r.provider === 'bank_transfer' ? el('span', { class: 'chip', style: 'margin-left:6px' }, 'Bank transfer') : null, r.failure_reason ? el('div', { class: 'muted small' }, r.failure_reason) : null,
            r.status === 'review' ? el('div', { class: 'row', style: 'gap:6px;margin-top:6px' }, el('button', { class: 'btn sm pri', 'data-act': 'accept', onclick: () => reviewDialog(r, true) }, 'Accept'), el('button', { class: 'btn sm', 'data-act': 'reject', onclick: () => reviewDialog(r, false) }, 'Reject')) : null),
          el('td', { class: 'small' }, r.receipt_no ? el('b', {}, r.receipt_no) : null, el('div', { class: 'muted' }, r.reference), r.manual_ref ? el('div', { class: 'muted' }, 'Bank ref: ' + r.manual_ref) : null))))) : el('div', { class: 'empty' }, 'No payments here yet.'));
    };
    /* settle a payment that was held for review (Paystack reported a different amount): accept it as ordered, or reject it. A reason is required and logged. */
    const reviewDialog = (r, accept) => {
      const ov = el('div', { class: 'modal-ov' }), why = el('input', { id: 'rv-why', placeholder: 'Reason (recorded in the activity log)' }), msg = el('div', { class: 'small', style: 'margin-top:8px;color:#ff9aa3' });
      const go = el('button', { class: 'btn pri', id: 'rv-go', onclick: async () => { go.disabled = true; msg.textContent = ''; try { await Rest.rpc('payment_review_resolve', { pid: r.id, accept, reason: why.value }); ov.remove(); toast(accept ? 'Payment accepted: the plan is active' : 'Payment rejected', 's'); route(); } catch (e) { msg.textContent = e.message; go.disabled = false; } } }, accept ? 'Accept and activate' : 'Reject');
      ov.append(el('div', { class: 'modal' }, el('h3', {}, (accept ? 'Accept ' : 'Reject ') + r.reference),
        el('p', { class: 'muted small', style: 'margin-top:0' }, r.email + ' · ' + r.plan_name + ' (' + r.cycle + ') · ordered ' + fmtNaira(r.amount_kobo) + (r.failure_reason ? ' · ' + r.failure_reason : '') + '. ' + (accept ? 'Accepting activates the plan exactly as ordered. Only do this when you have checked that the money reached you.' : 'Rejecting leaves the plan unchanged and tells the person.')),
        field('Reason', why), msg, el('div', { class: 'row end', style: 'margin-top:12px' }, el('button', { class: 'btn', onclick: () => ov.remove() }, 'Cancel'), go)));
      document.body.append(ov);
    };
    /* record a bank transfer that arrived outside Paystack. The database prices it the same way as checkout, then confirms it through the same path as an online payment. */
    const transferDialog = async () => {
      let accts = [], plans = []; try { [accts, plans] = await Promise.all([Con.get('platform_accounts_page', { q: '', lim: 40, off: 0 }).then(r => r.rows), Rest.get('plans', 'select=id,name,price_monthly_kobo&order=sort')]); } catch (e) { toast(e.message, 'e'); return; }
      plans = plans.filter(p => p.price_monthly_kobo > 0);
      const ov = el('div', { class: 'modal-ov' }), msg = el('div', { class: 'small', style: 'margin-top:8px;color:#ff9aa3' }), info = el('div', { class: 'small muted', id: 'bt-info', style: 'margin:6px 0' });
      const find = el('input', { id: 'bt-q', placeholder: 'Type part of the email' }), acct = el('select', { id: 'bt-acct', size: 4, style: 'width:100%' });
      let fseq = 0; const fill = async () => { const my = ++fseq; try { const r = await Con.get('platform_accounts_page', { q: find.value.trim(), lim: 40, off: 0 }); if (my !== fseq) return; accts = r.rows; } catch (e) { return; } const L = accts; acct.replaceChildren(...L.map(a => el('option', { value: a.id }, (a.email || a.id) + (a.account && a.account.plan_name ? ' · ' + a.account.plan_name : '')))); if (L.length) acct.value = L[0].id; quote(); };
      const plan = el('select', { id: 'bt-plan' }, plans.map(p => el('option', { value: p.id }, p.name))), cyc = el('select', { id: 'bt-cycle' }, [['monthly', 'Monthly'], ['annual', 'Annual']].map(([v, l]) => el('option', { value: v }, l)));
      const amt = el('input', { id: 'bt-amount', type: 'number', min: 1, step: '0.01' }), ref = el('input', { id: 'bt-ref', placeholder: 'Bank reference or narration' }), day = el('input', { id: 'bt-date', type: 'date', value: todayISO() }), note = el('input', { id: 'bt-note', placeholder: 'Optional' });
      const why = el('input', { id: 'bt-reason', placeholder: 'Why the amount differs from the price' }), whyF = field('Reason for the different amount', why); whyF.style.display = 'none';
      let expect = null;
      const diff = () => { const d = expect != null && Math.round((+amt.value || 0) * 100) !== expect; whyF.style.display = d ? '' : 'none'; };
      async function quote() {
        expect = null; info.textContent = ''; if (!acct.value) return;
        try { const q = await Rest.rpc('payment_manual_quote', { acct: acct.value, plan: plan.value, cyc: cyc.value }); if (q.kind === 'downgrade') { info.textContent = 'That would be a downgrade, which the account holder schedules from their Plan page.'; return; }
          expect = +q.charge_kobo; amt.value = (expect / 100).toString(); info.textContent = q.email + ' would pay ' + fmtNaira(expect) + ' (' + q.kind + (+q.founding_kobo ? ', includes the Founding Partner discount' : '') + (+q.credit_kobo ? ', after a credit of ' + fmtNaira(q.credit_kobo) : '') + ').'; diff(); }
        catch (e) { info.textContent = e.message; }
      }
      find.addEventListener('input', debounce(fill, 250)); acct.addEventListener('change', quote); plan.addEventListener('change', quote); cyc.addEventListener('change', quote); amt.addEventListener('input', diff);
      const go = el('button', { class: 'btn pri', id: 'bt-save', onclick: async () => {
        go.disabled = true; msg.textContent = '';
        try { const r = await Rest.rpc('payment_manual_record', { acct: acct.value, plan: plan.value, cyc: cyc.value, received_kobo: Math.round((+amt.value || 0) * 100), bank_ref: ref.value, received_at: day.value ? new Date(day.value + 'T12:00:00').toISOString() : null, note: note.value || null, reason: why.value || null });
          ov.remove(); toast('Recorded: receipt ' + r.receipt_no + ', ' + r.plan_name + ' active for ' + r.email, 's'); route(); } catch (e) { msg.textContent = e.message; go.disabled = false; }
      } }, 'Record transfer and activate');
      ov.append(el('div', { class: 'modal', style: 'max-width:560px' }, el('h3', {}, 'Record a bank transfer'),
        el('p', { class: 'muted small', style: 'margin-top:0' }, 'Use this only after you have seen the money in your bank account. It activates the plan exactly like an online payment, with a receipt and an email to the person.'),
        field('Account', el('div', {}, find, acct)), el('div', { class: 'cols2' }, field('Plan', plan), field('Billing', cyc)), info,
        el('div', { class: 'cols2' }, field('Amount received (₦)', amt), field('Date received', day)), field('Bank reference', ref, 'The reference or narration on your bank statement. The same transfer cannot be recorded twice.'), whyF, field('Note', note), msg,
        el('div', { class: 'row end', style: 'margin-top:12px' }, el('button', { class: 'btn', onclick: () => ov.remove() }, 'Cancel'), go)));
      document.body.append(ov); fill();
    };
    const bar = el('div', { class: 'seg', style: 'margin-bottom:10px' });
    [['all', 'All'], ['paid', 'Paid'], ['failed', 'Failed or not completed (' + (T.failed || 0) + ')'], ['review', 'Needs a check (' + (T.review || 0) + ')']].forEach(([id, l]) => bar.append(el('a', { class: 'segb' + (flt === id ? ' on' : ''), href: '#', onclick: e => { e.preventDefault(); flt = id; [...bar.children].forEach(c => c.classList.toggle('on', c === e.target)); draw(); } }, l)));
    draw();
    host.replaceChildren(el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:16px' },
      conStat(fmtNaira(T.revenue_month_kobo || 0), 'Received this month'), conStat(fmtNaira(T.revenue_total_kobo || 0), 'Received in total'), conStat(T.success || 0, 'Successful payments'),
      conStat(T.failed || 0, 'Failed or not completed'), conStat(T.review || 0, 'Need a check', 'Amount did not match', T.review ? 'warn' : '')),
      el('div', { class: 'card' }, el('h3', {}, 'Online payment status'), el('ul', { style: 'list-style:none;padding:0;margin:0' },
        tick(ps.configured, 'Paystack key found on the server' + (ps.mode ? ' (' + ps.mode + ' mode)' : ''), 'Paystack key not found on the server (Vercel: PAYSTACK_SECRET_KEY)'),
        tick(ps.db_secret, 'Payment secret found on the server', 'Payment secret not found on the server (Vercel: BILLING_DB_SECRET)'),
        tick(P.online_payment, 'Payment secret set in the database: online payment is ON', 'Payment secret not set in the database, so online payment is OFF (see SETUP-v1.12.0.md)'),
        tick(ps.webhook_secret, 'Webhook signing secret found (optional)', 'No webhook signing secret: the older X-Paystack-Signature check is used (this works)')),
        el('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Paystack webhook address: ', el('code', {}, hook), '. Event: charge.success. Mediary never asks for secrets in chat; they live only in Vercel and your SQL Editor.')),
      el('div', { class: 'card', style: 'margin-top:14px' }, el('div', { class: 'row', style: 'justify-content:space-between;flex-wrap:wrap' }, el('h3', { style: 'margin:0' }, 'Payments'),
        el('span', { class: 'row', style: 'gap:8px' }, el('button', { class: 'btn sm pri', id: 'bt-new', onclick: () => transferDialog() }, 'Record bank transfer'), el('button', { class: 'btn sm', onclick: async () => { try { const rows = await pg.all(page); Con.save('mediary-payments-' + todayISO() + '.csv', Con.csv(rows, [['Date', r => Con.day(r.paid_at || r.created_at)], ['Account', r => r.email], ['Plan', r => r.plan_name], ['Cycle', r => r.cycle], ['Kind', r => r.kind], ['Amount (NGN)', r => r.amount_kobo / 100], ['Status', r => r.status], ['Receipt', r => r.receipt_no], ['Reference', r => r.reference], ['Note', r => r.failure_reason]])); } catch (e) { toast(e.message, 'e'); } } }, 'Download CSV'))),
        el('div', { style: 'margin-top:10px' }, bar, el('input', { id: 'pay-q', placeholder: 'Search email, reference, receipt or bank reference', style: 'max-width:380px;margin-bottom:10px', oninput: e => { pq = e.target.value.trim(); drawSoon(); } }), tbl)),
      (P.events || []).length ? el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Recent payment-server events'), el('table', { class: 'mtable' }, el('tbody', {}, P.events.map(e => el('tr', {}, el('td', { class: 'small' }, Con.day(e.at)), el('td', {}, e.outcome), el('td', { class: 'small muted' }, (e.reference || '') + (e.detail ? ' · ' + e.detail : ''))))))) : null);
  } catch (e) { fail(e); }
}
