/* Mediary — Owner Console (1.7.0): the platform owner's dashboard. Only people with is_platform_admin see it; every call goes through
   owner-only database functions (platform_*), so nothing here can be reached by an outlet owner or a visitor. */
const Con = {
  cache: {},
  async get(fn, args) { return Rest.rpc(fn, args || {}); },
  ago(iso) { if (!iso) return 'never'; const t = typeof iso === 'number' ? iso : Date.parse(iso); if (!t) return 'never'; const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 90) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; if (s < 86400 * 45) return Math.round(s / 86400) + ' days ago'; return Dt.short(new Date(t).toISOString().slice(0, 10)); },
  day(iso) { return iso ? Dt.short(String(iso).slice(0, 10)) : ''; },
  csv(rows, cols) { const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; return [cols.map(c => q(c[0])).join(',')].concat(rows.map(r => cols.map(c => q(c[1](r))).join(','))).join('\n'); },
  save(name, text) { download(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }), name); }
};
const CON_ACTIONS = { 'feature.switch': 'Switched a feature on or off', 'plan.video': 'Changed video length for a plan', 'library.create': 'Added a library template', 'library.update': 'Changed a library template', 'library.set': 'Changed library publishing or access', 'library.delete': 'Deleted a library template', 'library.category': 'Changed a meme category', 'outlet.suspend': 'Suspended an outlet', 'outlet.restore': 'Restored an outlet', 'outlet.limits': 'Changed limits', 'outlet.features': 'Changed what the outlet may use', 'user.suspend': 'Suspended a person', 'user.restore': 'Restored a person', 'owner.grant': 'Made a platform owner', 'owner.revoke': 'Removed platform-owner access', 'plan.create': 'Created a plan', 'plan.update': 'Changed a plan', 'plan.grandfather': 'Introduced plans', 'account.plan': 'Changed an account’s plan', 'config.set': 'Changed a platform setting', 'occasion.save': 'Scheduled or changed an occasion', 'occasion.delete': 'Removed an occasion' };

function viewConsole(m, args) {
  if (!Cloud.enabled()) { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'The Owner Console needs cloud mode'), el('p', {}, 'Connect Mediary to Supabase to manage outlets and people.'))); return; }
  const tab = args[0] || 'overview', tabs = [['overview', 'Overview'], ['outlets', 'Outlets'], ['people', 'People'], ['plans', 'Plans'], ['templates', 'Templates'], ['memes', 'Meme library'], ['occasions', 'Occasions'], ['features', 'Features'], ['accounts', 'Accounts'], ['usage', 'Usage'], ['payments', 'Payments'], ['storage', 'Storage'], ['founding', 'Founding Partners'], ['offers', 'Trials & codes'], ['support', 'Support'], ['activity', 'Activity']];
  m.append(pageHead('Owner Console', 'Everything on the platform: outlets, people, what each outlet may use, and a record of every change you make.', []));
  m.append(el('div', { class: 'seg', style: 'margin-bottom:16px' }, tabs.map(([id, l]) => el('a', { class: 'segb' + ((tab === id || (id === 'outlets' && tab === 'outlet')) ? ' on' : ''), href: '#console/' + id }, l))));
  const host = el('div'); m.append(host);
  const fail = e => host.replaceChildren(el('div', { class: 'warnbox' }, e && /Platform owner access only/.test(e.message) ? 'This account is not a platform owner. Run the one-line SQL in SETUP-v1.7.0.md to make your account the owner.' : 'Could not load: ' + (e && e.message || e)));
  host.append(el('div', { class: 'muted' }, 'Loading…'));
  ({ overview: conOverview, outlets: conOutlets, outlet: conOutlet, people: conPeople, plans: conPlans, templates: conTemplates, memes: conMemes, occasions: conOccasions, features: conFeatures, accounts: conAccounts, usage: conUsage, payments: conPayments, storage: conStorage, founding: conFounding, offers: conOffers, support: conSupport, activity: conActivity }[tab] || conOverview)(host, args.slice(1), fail);
}

function conStat(n, l, sub, cls) { return el('div', { class: 'card stat ' + (cls || '') }, el('div', { class: 'n' }, n), el('div', { class: 'l' }, l), sub ? el('div', { class: 'muted small', style: 'margin-top:4px' }, sub) : null); }

async function conOverview(host, _a, fail) {
  try {
    const [o, ov, growth] = await Promise.all([Con.get('platform_overview'), Con.get('platform_overview_lists'), Con.get('platform_funnel', { days: 30 }).catch(() => null)]), outlets = ov.near;   // 1.19.0: the database picks the few outlets that need attention
    const days = [], map = Object.fromEntries((o.signups || []).map(s => [String(s.day).slice(0, 10), s.users]));
    for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10); days.push([d, map[d] || 0]); }
    const mx = Math.max(1, ...days.map(d => d[1])), bw = 100 / days.length;
    const chart = el('div', { html: `<svg viewBox="0 0 100 34" preserveAspectRatio="none" style="width:100%;height:120px;display:block">${days.map((d, i) => { const h = d[1] / mx * 30; return `<rect x="${(i * bw + 0.4).toFixed(2)}" y="${(32 - h).toFixed(2)}" width="${(bw - 0.8).toFixed(2)}" height="${Math.max(h, d[1] ? 0.6 : 0.15).toFixed(2)}" fill="var(--red2)" opacity="${d[1] ? 1 : .35}"><title>${d[0]}: ${d[1]} new</title></rect>`; }).join('')}</svg>` });
    const near = [], idle = [];
    outlets.forEach(x => { [['max_stories', 'stories', 'stories'], ['max_members', 'members', 'team members'], ['max_graphics', 'graphics', 'graphics']].forEach(([k, f, n]) => { const lim = x.limits && x.limits[k]; if (lim && x[f] >= lim * 0.9) near.push(`${x.name}: ${x[f]} of ${lim} ${n}`); });
      if (x.status === 'active' && (!x.last_activity_ms || Date.now() - x.last_activity_ms > 30 * 86400000) && Date.now() - Date.parse(x.created_at) > 7 * 86400000) idle.push(x); });
    const susp = ov.suspended; idle.length = 0; idle.push(...ov.idle);
    const top = ov.top;
    const kinds = { individual: 'News graphics', studio: 'Graphic Studio', frontpage: 'The Frontpage', pulse: 'Frontpage (classic)' };
    host.replaceChildren(
      el('div', { class: 'grid4', style: 'grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-bottom:16px' },
        conStat(o.outlets, 'Outlets', `${o.suspended_outlets} suspended · ${o.new_outlets_30d} new in 30 days`), conStat(o.users, 'People', `${o.active_users_7d} active this week · ${o.new_users_30d} new in 30 days`),
        conStat(o.stories, 'Stories', `${o.published} published`), conStat(o.graphics, 'Graphics made', Object.entries(o.graphics_by_kind || {}).map(([k, n]) => `${n} ${kinds[k] || k}`).join(' · ') || 'none yet')),
      el('div', { class: 'two', style: 'display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:16px' },
        el('div', { class: 'card' }, el('h3', {}, 'New sign-ups, last 30 days'), chart, el('div', { class: 'muted small', style: 'margin-top:6px' }, days[0][0] + ' → ' + days[29][0])),
        el('div', { class: 'card' }, el('h3', {}, 'Needs attention'),
          !susp.length && !near.length && !idle.length && !o.suspended_users ? el('div', { class: 'okbox' }, '✓ Nothing needs attention.') : el('div', {},
            susp.length ? el('p', {}, el('b', {}, ov.suspended_n + ' suspended outlet' + (ov.suspended_n > 1 ? 's: ' : ': ')), susp.map(x => el('a', { href: '#console/outlet/' + x.id, style: 'margin-right:8px' }, x.name))) : null,
            o.suspended_users ? el('p', {}, el('b', {}, o.suspended_users + ' suspended '), el('a', { href: '#console/people' }, 'person(s)')) : null,
            near.length ? el('div', {}, el('b', {}, 'Near a limit'), el('ul', {}, near.map(t => el('li', {}, t)))) : null,
            idle.length ? el('div', {}, el('b', {}, 'No activity for 30 days'), el('ul', {}, idle.slice(0, 6).map(x => el('li', {}, el('a', { href: '#console/outlet/' + x.id }, x.name))))) : null))),
      conGrowthCard(growth) || '',
      el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', {}, 'Busiest outlets'), top.length ? el('table', {}, el('thead', {}, el('tr', {}, ['Outlet', 'Stories', 'Published', 'Graphics', 'People'].map(h => el('th', {}, h)))),
        el('tbody', {}, top.map(x => el('tr', {}, el('td', {}, el('a', { href: '#console/outlet/' + x.id }, x.name)), el('td', {}, x.stories), el('td', {}, x.published), el('td', {}, x.graphics), el('td', {}, x.members))))) : el('div', { class: 'muted' }, 'No outlets yet.')));
  } catch (e) { fail(e); }
}

async function conOutlets(host, _a, fail) {
  try {
    const f = { q: '', st: '', sort: 'new' }, box = el('div'), page = (off, lim) => Con.get('platform_outlets_page', { q: f.q, st: f.st, sort: f.sort, lim, off }),
      pg = Pager.remote('con-outlets', 25, page, L => paint(L)), reload = () => pg.load(JSON.stringify(f)), reloadSoon = debounce(reload, 300);   // the database filters, sorts and pages (1.19.0)
    const paint = L => {
      pg.put(box, el('div', { class: 'card', style: 'padding:6px 10px;overflow:auto' }, L.length ? el('table', {}, el('thead', {}, el('tr', {}, ['Outlet', 'Owner', 'People', 'Stories', 'Graphics', 'Last activity', 'Status', ''].map(h => el('th', {}, h)))),
        el('tbody', {}, L.map(x => { const lim = x.features && Object.values(x.features).some(v => Array.isArray(v) && v.length) || (x.limits && Object.values(x.limits).some(v => v));
          return el('tr', {}, el('td', {}, el('b', {}, x.name), el('div', { class: 'muted small' }, '/' + x.slug)), el('td', { class: 'small' }, x.owner_email || '—'), el('td', {}, x.members), el('td', {}, `${x.stories} (${x.published} live)`), el('td', {}, x.graphics),
            el('td', { class: 'small' }, Con.ago(x.last_activity_ms)), el('td', {}, x.status === 'suspended' ? el('span', { class: 'chip st-pending' }, 'Suspended') : el('span', { class: 'chip pub' }, 'Active'), lim ? el('span', { class: 'chip', style: 'margin-left:4px', title: 'Has limits or restrictions' }, 'Restricted') : null),
            el('td', { style: 'text-align:right' }, el('a', { class: 'btn sm', href: '#console/outlet/' + x.id }, 'Manage'))); }))) : el('div', { class: 'empty' }, 'No outlets match.')));
    };
    host.replaceChildren(el('div', { class: 'toolbar' }, el('div', { class: 'grow' }, el('input', { placeholder: 'Search outlets, addresses or owners…', oninput: e => { f.q = e.target.value; reloadSoon(); } })),
      el('select', { onchange: e => { f.st = e.target.value; reload(); } }, [['', 'All statuses'], ['active', 'Active'], ['suspended', 'Suspended']].map(([v, l]) => el('option', { value: v }, l))),
      el('select', { onchange: e => { f.sort = e.target.value; reload(); } }, [['new', 'Newest first'], ['stories', 'Most stories'], ['active', 'Most recently active'], ['name', 'Name A–Z']].map(([v, l]) => el('option', { value: v }, l))),
      el('button', { class: 'btn', onclick: async () => { try { const all = await pg.all(page); Con.save('mediary-outlets-' + todayISO() + '.csv', Con.csv(all, [['Outlet', x => x.name], ['Address', x => x.slug], ['Owner', x => x.owner_email], ['Status', x => x.status], ['People', x => x.members], ['Stories', x => x.stories], ['Published', x => x.published], ['Graphics', x => x.graphics], ['Created', x => Con.day(x.created_at)]])); } catch (e) { toast(e.message, 'e'); } } }, '⬇ CSV')), box);
    reload();
  } catch (e) { fail(e); }
}

async function conOutlet(host, a, fail) {
  try {
    const [one, members] = await Promise.all([Con.get('platform_outlet_one', { org: a[0] }), Con.get('platform_outlet_members', { org: a[0] })]);
    const x = one && one.id === a[0] ? one : null; if (!x) { host.replaceChildren(el('div', { class: 'card empty' }, el('h3', {}, 'Outlet not found'), el('a', { class: 'btn', href: '#console/outlets' }, 'Back to outlets'))); return; }
    const S = { status: x.status, reason: x.suspended_reason || '', note: x.note || '', limits: Object.assign({}, x.limits), tones: new Set(Array.isArray(x.features.tones) && x.features.tones.length ? x.features.tones : STUDIO_TONES.map(t => t.id)),
      families: new Set(Array.isArray(x.features.families) && x.features.families.length ? x.features.families : STUDIO_FAMILIES.map(f => f.id)), blocked: new Set(x.features.blocked_layouts || []),
      styles: new Set(Array.isArray(x.features.frontpage_styles) && x.features.frontpage_styles.length ? x.features.frontpage_styles : FRONTPAGE_STYLES.map(s => s.id)) };
    const dirty = el('span', { class: 'chip st-pending', style: 'display:none' }, 'Unsaved changes'), touch = () => { dirty.style.display = ''; };
    const chk = (label, on, fn, title) => el('label', { class: 'chk', style: 'display:flex;gap:8px;align-items:center;margin:4px 0', title: title || '' }, el('input', { type: 'checkbox', checked: on, onchange: e => { fn(e.target.checked); touch(); } }), el('span', {}, label));
    const num = (k, label) => field(label, el('input', { type: 'number', min: 0, placeholder: 'Unlimited', value: S.limits[k] == null ? '' : S.limits[k], oninput: e => { const v = e.target.value.trim(); if (v === '') delete S.limits[k]; else S.limits[k] = Math.max(0, Math.floor(+v)); touch(); } }));
    const lim = (k, f) => S.limits[k] ? `${x[f]} used of ${S.limits[k]}` : `${x[f]} used`;
    const layoutBox = el('div');
    const paintLayouts = () => layoutBox.replaceChildren(...STUDIO_FAMILIES.map(f => { const ls = Object.values(STUDIO.layouts).filter(l => l.family === f.id);
      return el('details', { style: 'margin:6px 0' }, el('summary', {}, f.name + ` — ${ls.filter(l => !S.blocked.has(l.key)).length} of ${ls.length} layouts on`),
        el('div', { class: 'row', style: 'margin:6px 0' }, el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { ls.forEach(l => S.blocked.delete(l.key)); touch(); paintLayouts(); } }, 'All on'), el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { ls.forEach(l => S.blocked.add(l.key)); touch(); paintLayouts(); } }, 'All off')),
        el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:2px 12px' }, ls.map(l => chk(l.name, !S.blocked.has(l.key), on => { if (on) S.blocked.delete(l.key); else S.blocked.add(l.key); }))));
    }));
    paintLayouts();
    const stylesBox = el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:2px 12px' });
    const toneBox = el('div', { class: 'row', style: 'gap:16px' }), famBox = el('div', { class: 'row', style: 'gap:16px' });
    const paintSets = () => { toneBox.replaceChildren(...STUDIO_TONES.map(t => chk(t.name, S.tones.has(t.id), on => { on ? S.tones.add(t.id) : S.tones.delete(t.id); })));
      famBox.replaceChildren(...STUDIO_FAMILIES.map(f => chk(f.name, S.families.has(f.id), on => { on ? S.families.add(f.id) : S.families.delete(f.id); })));
      stylesBox.replaceChildren(...FRONTPAGE_STYLES.map(s => chk(s.id + ' · ' + s.name, S.styles.has(s.id), on => { on ? S.styles.add(s.id) : S.styles.delete(s.id); }))); };
    paintSets();
    const preset = (name) => { if (name === 'all') { S.tones = new Set(STUDIO_TONES.map(t => t.id)); S.families = new Set(STUDIO_FAMILIES.map(f => f.id)); S.blocked = new Set(); S.styles = new Set(FRONTPAGE_STYLES.map(s => s.id)); S.limits = {}; }
      else { S.tones = new Set(['dark', 'light']); S.families = new Set(['news']); S.blocked = new Set(); S.styles = new Set([0, 2, 6, 11]); S.limits = { max_stories: 50, max_members: 3, max_graphics: 60 }; }
      touch(); paintSets(); paintLayouts(); host.querySelectorAll('input[data-lim]').forEach(i => { i.value = S.limits[i.dataset.lim] == null ? '' : S.limits[i.dataset.lim]; }); };
    const statusSel = el('select', { onchange: e => { S.status = e.target.value; reasonF.style.display = S.status === 'suspended' ? '' : 'none'; touch(); } }, el('option', { value: 'active', selected: S.status === 'active' }, 'Active — normal access'), el('option', { value: 'suspended', selected: S.status === 'suspended' }, 'Suspended — no access, public pages hidden'));
    const reasonF = field('Reason shown to the outlet’s team', el('input', { value: S.reason, placeholder: 'e.g. Unpaid invoice', oninput: e => { S.reason = e.target.value; touch(); } })); reasonF.style.display = S.status === 'suspended' ? '' : 'none';
    async function save(btn) {
      const f = {}; if (S.tones.size && S.tones.size < STUDIO_TONES.length) f.tones = [...S.tones]; if (S.families.size && S.families.size < STUDIO_FAMILIES.length) f.families = [...S.families];
      if (S.blocked.size) f.blocked_layouts = [...S.blocked]; if (S.styles.size && S.styles.size < FRONTPAGE_STYLES.length) f.frontpage_styles = [...S.styles].sort((p, q) => p - q);
      if (!S.tones.size || !S.families.size || !S.styles.size) { toast('Keep at least one tone, one family and one Frontpage style switched on.', 'w'); return; }
      if (S.status === 'suspended' && x.status !== 'suspended' && !(await confirmDialog('Suspend ' + x.name + '?', 'Nobody in this outlet will be able to open it, and its public pages are hidden until you restore it. Nothing is deleted.', 'Suspend outlet'))) return;
      btn.disabled = true; try { await Con.get('platform_set_outlet', { org: x.id, new_status: S.status, reason: S.reason, new_limits: S.limits, new_features: f, new_note: S.note }); toast('Saved', 's'); App.go('console/outlet/' + x.id, true); route(); } catch (e) { toast(e.message, 'e'); } finally { btn.disabled = false; }
    }
    const saveBtn = el('button', { class: 'btn pri', onclick: e => save(e.target) }, 'Save changes');
    host.replaceChildren(
      el('div', { class: 'row', style: 'margin-bottom:12px' }, el('a', { class: 'btn sm', href: '#console/outlets' }, '← All outlets'), el('h2', { style: 'margin:0' }, x.name), x.status === 'suspended' ? el('span', { class: 'chip st-pending' }, 'Suspended') : el('span', { class: 'chip pub' }, 'Active'), el('span', { class: 'muted small' }, '/' + x.slug + ' · created ' + Con.day(x.created_at)), dirty),
      el('div', { class: 'grid4', style: 'grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-bottom:16px' }, conStat(x.stories, 'Stories', x.published + ' published'), conStat(x.graphics, 'Graphics'), conStat(x.members, 'People'), conStat(Con.ago(x.last_activity_ms), 'Last activity')),
      el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'People in this outlet'), members.length ? el('table', {}, el('thead', {}, el('tr', {}, ['Person', 'Role', 'Joined', 'Last seen', ''].map(h => el('th', {}, h)))),
        el('tbody', {}, members.map(p => el('tr', {}, el('td', {}, el('b', {}, p.name || p.email), el('div', { class: 'muted small' }, p.email)), el('td', { style: 'text-transform:capitalize' }, p.role), el('td', { class: 'small' }, Con.day(p.joined)), el('td', { class: 'small' }, Con.ago(p.last_seen_at)), el('td', {}, p.suspended ? el('span', { class: 'chip st-pending' }, 'Suspended') : null))))) : el('div', { class: 'muted' }, 'No one has joined.')),
      el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Access'), field('Status', statusSel), reasonF),
      el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Limits'), el('p', { class: 'muted small', style: 'margin:-6px 0 10px' }, 'Leave a box empty for no limit. The database refuses new items past a limit; existing items can still be edited.'),
        el('div', { class: 'cols3' }, ...[['max_stories', 'Stories', 'stories'], ['max_members', 'People', 'members'], ['max_graphics', 'Saved graphics', 'graphics']].map(([k, l, f]) => { const fl = num(k, l + ' (' + lim(k, f) + ')'); fl.querySelector('input').dataset.lim = k; return fl; }))),
      el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Plan & allowances'),
        el('p', { class: 'muted small', style: 'margin:-6px 0 10px' }, `${x.plan_name || 'Free'} plan, from ${x.owner_email || 'the owner'}'s account. Change the plan under Accounts. A box here overrides the plan for THIS outlet only: empty follows the plan, −1 means unlimited. Used now: ${((x.usage || {}).stories_month || 0)} stories and ${((x.usage || {}).exports_month || 0)} exports this month, ${(((x.usage || {}).storage_bytes || 0) / 1048576).toFixed(1)} MB stored.`),
        el('div', { class: 'cols3' }, ...[['storage_mb', 'Storage (MB)'], ['max_contributors', 'Contributors'], ['max_stories_month', 'Stories per month'], ['max_exports_month', 'Exports per month'], ['max_editions_month', 'Frontpage editions per month']].map(([k, l]) => field(l, el('input', { type: 'number', min: -1, placeholder: 'Plan: ' + (x.eff_limits && x.eff_limits[k] != null ? x.eff_limits[k] : 'unlimited'), value: S.limits[k] == null ? '' : S.limits[k], oninput: e => { const v = e.target.value.trim(); if (v === '') delete S.limits[k]; else S.limits[k] = Math.max(-1, Math.floor(+v)); touch(); } }))))),
      el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'What this outlet may use'), el('p', { class: 'muted small', style: 'margin:-6px 0 10px' }, 'Switch off what this outlet should not see. Saved graphics are never deleted; the options simply stop appearing. This shapes the app’s menus; it is not a security boundary like suspension and limits are.'),
        el('div', { class: 'row', style: 'margin-bottom:10px' }, el('button', { class: 'btn sm', onclick: () => preset('all') }, 'Allow everything'), el('button', { class: 'btn sm', title: 'Dark and Light tones, News family, 4 Frontpage styles, 50 stories, 3 people, 60 graphics — edit freely', onclick: () => preset('basic') }, 'Basic preset')),
        el('h4', {}, 'Studio tones'), toneBox, el('h4', { style: 'margin-top:12px' }, 'Studio families'), famBox, el('h4', { style: 'margin-top:12px' }, 'Individual layouts'), layoutBox, el('h4', { style: 'margin-top:12px' }, 'Frontpage styles'), stylesBox),
      el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Private note'), el('p', { class: 'muted small', style: 'margin:-6px 0 8px' }, 'Only platform owners can see this.'), el('textarea', { rows: 3, oninput: e => { S.note = e.target.value; touch(); } }, S.note)),
      el('div', { class: 'row' }, saveBtn, el('a', { class: 'btn ghost', href: '#console/outlets' }, 'Back')));
  } catch (e) { fail(e); }
}

async function conPeople(host, _a, fail) {
  try {
    const me = Auth.session.user.id, f = { q: '', st: '' }, box = el('div'), page = (off, lim) => Con.get('platform_users_page', { q: f.q, flt: f.st, lim, off }),
      pg = Pager.remote('con-people', 25, page, L => paint(L)), reload = () => pg.load(JSON.stringify(f)), reloadSoon = debounce(reload, 300);   // 1.19.0: server-side paging
    const act = async (fn, args, ok) => { try { await Con.get(fn, args); toast(ok, 's'); route(); } catch (e) { toast(e.message, 'e'); } };
    const paint = L => {
      pg.put(box, el('div', { class: 'card', style: 'padding:6px 10px;overflow:auto' }, L.length ? el('table', {}, el('thead', {}, el('tr', {}, ['Person', 'Outlets', 'Joined', 'Last seen', 'Status', ''].map(h => el('th', {}, h)))),
        el('tbody', {}, L.map(p => el('tr', {}, el('td', {}, el('b', {}, p.name || p.email), p.is_platform_admin ? el('span', { class: 'chip pub', style: 'margin-left:6px' }, 'Platform owner') : null, el('div', { class: 'muted small' }, p.email)),
          el('td', { class: 'small' }, p.outlets.length ? p.outlets.map(o => el('div', {}, el('a', { href: '#console/outlet/' + o.org_id }, o.name), ' · ' + o.role)) : el('span', { class: 'muted' }, 'none')), el('td', { class: 'small' }, Con.day(p.created_at)), el('td', { class: 'small' }, Con.ago(p.last_seen_at)),
          el('td', {}, p.suspended ? el('span', { class: 'chip st-pending' }, 'Suspended') : el('span', { class: 'chip pub' }, 'Active')),
          el('td', { style: 'text-align:right;white-space:nowrap' }, p.id === me ? el('span', { class: 'muted small' }, 'You') : [
            !p.is_platform_admin ? el('button', { class: 'btn sm' + (p.suspended ? '' : ' danger'), onclick: async () => { if (p.suspended || await confirmDialog('Suspend ' + (p.name || p.email) + '?', 'They will lose access to every outlet until you restore them. Nothing is deleted.', 'Suspend')) act('platform_set_user', { target: p.id, new_suspended: !p.suspended }, p.suspended ? 'Restored' : 'Suspended'); } }, p.suspended ? 'Restore' : 'Suspend') : null,
            el('button', { class: 'btn sm ghost', style: 'margin-left:6px', onclick: async () => { if (await confirmDialog(p.is_platform_admin ? 'Remove owner access?' : 'Make a platform owner?', p.is_platform_admin ? (p.email + ' will no longer see the Owner Console.') : (p.email + ' will be able to see and control every outlet and person on the platform.'), p.is_platform_admin ? 'Remove access' : 'Make owner')) act('platform_set_admin', { target: p.id, make_admin: !p.is_platform_admin }, 'Updated'); } }, p.is_platform_admin ? 'Remove owner' : 'Make owner')])))) ) : el('div', { class: 'empty' }, 'No one matches.')));
    };
    host.replaceChildren(el('div', { class: 'toolbar' }, el('div', { class: 'grow' }, el('input', { placeholder: 'Search by name, email or outlet…', oninput: e => { f.q = e.target.value; reloadSoon(); } })),
      el('select', { onchange: e => { f.st = e.target.value; reload(); } }, [['', 'Everyone'], ['suspended', 'Suspended'], ['owners', 'Platform owners'], ['none', 'Not in any outlet']].map(([v, l]) => el('option', { value: v }, l))),
      el('button', { class: 'btn', onclick: async () => { try { const all = await pg.all(page); Con.save('mediary-people-' + todayISO() + '.csv', Con.csv(all, [['Name', p => p.name], ['Email', p => p.email], ['Outlets', p => p.outlets.map(o => o.name + ' (' + o.role + ')').join('; ')], ['Joined', p => Con.day(p.created_at)], ['Last seen', p => Con.day(p.last_seen_at)], ['Suspended', p => p.suspended ? 'yes' : 'no']])); } catch (e) { toast(e.message, 'e'); } } }, '⬇ CSV')), box);
    reload();
  } catch (e) { fail(e); }
}

async function conActivity(host, _a, fail) {
  try {
    const f = { q: '' }, box = el('div'), pg = Pager.remote('con-activity', 50, (off, lim) => Con.get('platform_audit_page', { q: f.q, lim, off }), L => paint(L)), reload = () => pg.load(JSON.stringify(f)), reloadSoon = debounce(reload, 300), paint = L => {
    pg.put(box, el('div', { class: 'card', style: 'padding:6px 10px;overflow:auto' }, L.length ? el('table', {}, el('thead', {}, el('tr', {}, ['When', 'Who', 'What', 'Target', 'Detail'].map(h => el('th', {}, h)))),
      el('tbody', {}, L.map(a => { const d = a.detail || {}; const det = d.summary ? d.summary : d.reason ? 'Reason: ' + d.reason : (d.to ? Object.entries(d.to).map(([k, v]) => k + ': ' + (Array.isArray(v) ? v.length + ' allowed' : v)).join(', ') || 'cleared' : '');
        return el('tr', {}, el('td', { class: 'small', style: 'white-space:nowrap' }, Dt.stamp(Date.parse(a.at))), el('td', { class: 'small' }, a.actor_email || '—'), el('td', {}, CON_ACTIONS[a.action] || a.action), el('td', {}, a.target_name || '—'), el('td', { class: 'small muted' }, det)); }))) : el('div', { class: 'empty' }, 'No changes recorded yet. Every suspension, limit and permission change you make is listed here.')));
    };
    host.replaceChildren(el('div', { class: 'toolbar' }, el('div', { class: 'grow' }, el('input', { id: 'act-q', placeholder: 'Search activity: who, what, which outlet or person…', oninput: e => { f.q = e.target.value; reloadSoon(); } }))), box);
    reload();
  } catch (e) { fail(e); }
}

/* ---------- Features: switches for everyone, and video length per plan (1.28.0) ---------- */
async function videoServiceStatus(box) {
  const line = (label, value, ok) => el('div', { class: 'row', style: 'justify-content:space-between;gap:10px;margin-bottom:4px' }, el('span', {}, label), el('b', { style: ok === false ? 'color:var(--warn,#d9a441)' : '' }, value));
  try {
    const [d, store] = await Promise.all([Con.get('platform_video_status'), fetch('/api/render?op=status').then(r => r.ok ? r.json() : null).catch(() => null)]);
    const seen = d.seen ? Date.parse(d.seen) : 0;
    box.replaceChildren(el('h3', {}, 'Video render service'),
      line('Private video storage', store && store.configured ? 'Set up' : 'Not set up', !!(store && store.configured)),
      line('Render secret', d.secret_set ? 'Set' : 'Not set', d.secret_set),
      line('Worker last seen', seen ? new Date(seen).toLocaleString('en-GB') : 'Never', !!seen && Date.now() - seen < 30 * 60000),
      line('Waiting / being made', d.queued + ' / ' + d.working), line('Made / failed this week', d.done_week + ' / ' + d.failed_week, !d.failed_week),
      el('p', { class: 'muted small', style: 'margin-bottom:0' }, 'Setup steps: SETUP-v1.30.0.md.'));
  } catch (e) { box.replaceChildren(el('h3', {}, 'Video render service'), el('p', { class: 'muted small' }, 'Run supabase/migrate-1.29-to-1.30.sql to see this.')); }
}
async function conFeatures(host, a, fail) {
  const tok = App.tok;
  try {
    const d = await Con.get('platform_features'); if (tok !== App.tok) return;
    const run = async (fn, args, ok) => { try { await Con.get(fn, args); toast(ok, 's'); await Ent.refresh(); conFeatures(host, a, fail); } catch (e) { toast(e.message, 'e'); } };
    const row = ([k, label]) => { const on = !d.off.includes(k);
      return el('div', { class: 'row', style: 'justify-content:space-between;align-items:center;gap:10px;border-bottom:1px solid var(--line);padding:8px 0', 'data-switch': k },
        el('div', {}, el('b', {}, label), el('div', { class: 'muted small' }, on ? 'On' : 'Off for every outlet')),
        el('button', { class: 'btn sm' + (on ? '' : ' pri'), onclick: async () => { if (on && !(await confirmDialog('Switch off ' + label + '?', 'It disappears for every outlet, including yours. Saved work is kept.', 'Switch off'))) return; run('platform_set_feature', { feature: k, is_on: !on }, label + (on ? ' switched off' : ' switched on')); } }, on ? 'Switch off' : 'Switch on')); };
    const service = el('div', { class: 'card', style: 'margin-top:16px', 'data-videoservice': '1' }, el('h3', {}, 'Video render service'), el('p', { class: 'muted small' }, 'Checking…'));
    videoServiceStatus(service);
    const videoRow = p => {
      const box = el('input', { type: 'number', min: 0, max: 3600, placeholder: 'No limit', value: p.max_video_seconds == null ? '' : p.max_video_seconds, 'aria-label': 'Video seconds for ' + p.name, style: 'width:130px' });
      return el('div', { class: 'row', style: 'gap:10px;align-items:center;margin-bottom:8px;flex-wrap:wrap' }, el('b', { style: 'min-width:150px' }, p.name), box, el('span', { class: 'muted small' }, 'seconds'),
        el('button', { class: 'btn sm', 'data-savevideo': p.id, onclick: () => { const v = box.value.trim(); run('platform_set_video_limit', { plan: p.id, seconds: v === '' ? null : Math.round(+v) }, 'Video length saved for ' + p.name); } }, 'Save'));
    };
    host.replaceChildren(
      el('div', { class: 'card', style: 'margin-bottom:18px' }, el('h3', {}, 'Feature switches'), el('p', { class: 'muted small' }, 'These apply to every outlet. To give a feature to some plans only, edit the plan under Plans.'), FEATURE_SWITCHES.map(row)),
      el('div', { class: 'card' }, el('h3', {}, 'Video length per plan'), el('p', { class: 'muted small' }, 'The longest video each plan may make. 0 means no video; an empty box means no limit. The Video Studio enforces these.'), d.plans.map(videoRow)), service);
  } catch (e) { fail(e); }
}
