/* Mediary — app shell, shared UI parts, Dashboard, News Manager, Graphic Editor. */

const ICONS = {
  reports: '<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  notifications: '<svg viewBox="0 0 24 24"><path d="M6 17V11a6 6 0 0112 0v6l1.5 2h-15z"/><path d="M10 21h4"/></svg>',
  plan: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h4"/></svg>',
  dashboard: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  news: '<svg viewBox="0 0 24 24"><path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2"/><path d="M8 9h5M8 13h5"/></svg>',
  pulse: '<svg viewBox="0 0 24 24"><path d="M3 12h4l2-6 4 12 2-6h6"/></svg>',
  library: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/></svg>',
  team: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14c3 0 5 2 5 5"/></svg>',
  video: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="M16 10l5-3v10l-5-3"/></svg>',
  social: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="14" height="16" rx="2"/><path d="M20 7v11a2 2 0 0 1-2 2M7 9h6M7 13h6"/></svg>',
  meme: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 14c1 2 2.4 3 4 3s3-1 4-3"/><circle cx="9" cy="9.5" r="1"/><circle cx="15" cy="9.5" r="1"/></svg>',
  studio: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 15l5-4 4 3 3-2 6 5"/><circle cx="9" cy="8" r="1.4"/></svg>',
  console: '<svg viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  assignments: '<svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9z"/><path d="M8.5 12l2 2 4-4M8.5 17h7"/></svg>',
  schedule: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M8 14h3M13 14h3M8 17.5h3"/></svg>',
  founding: '<svg viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1L3.2 9.4l6.1-.8z"/></svg>',
  help: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7"/><circle cx="12" cy="17" r=".6"/></svg>',
  profile: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>',
  brand: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="8.5" cy="10" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="15.5" cy="10" r="1.2"/><path d="M12 21c-1.5 0-2-1-2-2 0-2 3-2 3-4"/></svg>'
};
const NAV_BASE = [['dashboard', 'Dashboard'], ['news', 'News Manager'], ['assignments', 'Assignments'], ['schedule', 'Schedule'], ['pulse', 'The Frontpage'], ['studio', 'Graphic Studio'], ['meme', 'Meme Studio'], ['social', 'Social Posts'], ['video', 'Video Studio'], ['library', 'Graphics Library'], ['brand', 'Brand Settings']];
const NAV_CONTRIBUTOR = [['dashboard', 'My Overview'], ['news', 'My Stories'], ['assignments', 'My Assignments'], ['schedule', 'Schedule'], ['library', 'Graphics Library'], ['notifications', 'Notifications'], ['profile', 'My Profile'], ['help', 'Help']];
const navItems = () => Org.current && Org.current.platform ? [['console', 'Owner Console'], ['reports', 'Reader reports']] : Perm.isContributor() ? NAV_CONTRIBUTOR : (Cloud.enabled() ? [...NAV_BASE, ...(Perm.canEdit() ? [['reports', 'Reader reports']] : []), ['team', 'Team'], ['plan', 'Plan & usage'], ...(typeof Founding !== 'undefined' && Founding.showNav() ? [['founding', 'Founding Partner']] : []), ['notifications', 'Notifications'], ['profile', 'My Profile'], ['help', 'Help'], ...(Perm.isPlatformAdmin() ? [['console', 'Owner Console']] : [])] : NAV_BASE.filter(n => n[0] !== 'assignments'));
const styleName = id => (STYLES[id] || STYLES[0]).name;
const STATUS = { draft: 'Draft', pending: 'Pending review', approved: 'Approved', published: 'Published', archived: 'Archived' };
// Lagos date/time of a scheduled moment, e.g. "Tue 22 Dec, 8:00"
const fmtLagos = iso => { try { return new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }); } catch (e) { return ''; } };
const lagosInput = iso => { try { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso)).map(x => [x.type, x.value])); return p.year + '-' + p.month + '-' + p.day + 'T' + (p.hour === '24' ? '00' : p.hour) + ':' + p.minute; } catch (e) { return ''; } };
const statusChip = (s, story) => story && s === 'approved' && story.publishAt ? el('span', { class: 'chip st-approved', title: 'Goes live by itself' }, 'Scheduled · ' + fmtLagos(story.publishAt)) : el('span', { class: 'chip st-' + (STATUS[s] ? s : 'draft') }, STATUS[s] || 'Draft');
const thumbImg = (src, cls) => src ? el('img', { class: cls || 'thumb', src, alt: '' }) : el('div', { class: cls || 'thumb', style: 'display:grid;place-items:center;color:#4f61a8;font-size:11px' }, 'No photo');

const App = {
  view: null, cleanup: null,
  go(hash) { if (location.hash === '#' + hash) route(); else location.hash = hash; }
};

function renderShell() {
  const nav = el('nav', { class: 'nav' }, navItems().map(([id, label]) => el('a', { href: '#' + id, 'data-nav': id, html: ICONS[id] + '<span>' + label + '</span>' })));
  $('#side').replaceChildren(
    ...[mtBrandmark(false), typeof Notif !== 'undefined' ? Notif.bell() : null, el('div', { id: 'outletbox' })].filter(Boolean),
    nav, el('div', { class: 'sidefoot' }, el('div', { id: 'syncbox' }), el('button', { class: 'btn sm', 'data-install': '1', style: 'margin-top:8px', onclick: () => PWA.install() }, 'Install app'), el('div', { style: 'margin-top:8px' }, el('a', { href: siteLink('/help'), target: '_blank', rel: 'noopener', style: 'color:inherit' }, 'Help & support'), ' · '),
 el('div', { style: 'margin-top:4px' }, 'v' + PP.VERSION + ' · ' + (DB.persistent ? 'Saved in this browser' : 'Temporary session only'))));
  PWA.tabs(); PWA.paint();
  if (typeof Notif !== 'undefined') Notif.badge();
  if (typeof renderSyncBadge === 'function') renderSyncBadge();
  if (typeof renderOutletChip === 'function') renderOutletChip();
}
function setActiveNav(id) { $$('[data-tab]').forEach(a => a.classList.toggle('on', a.dataset.tab === id)); $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === id)); }
function pageHead(title, sub, actions) {
  return el('div', { class: 'head' }, el('div', {}, el('h1', {}, title), sub ? el('p', {}, sub) : null), el('div', { class: 'row' }, actions || []));
}
function field(label, input, hint, err) {
  return el('label', { class: 'f' }, el('span', {}, label, hint ? el('em', {}, hint) : null), input, err ? el('div', { class: 'err' }, err) : null);
}
function slider(label, val, min, max, step, onInput, fmt) {
  const out = el('em', {}, fmt ? fmt(val) : val);
  const i = el('input', { type: 'range', min, max, step, value: val, oninput: e => { const v = +e.target.value; out.textContent = fmt ? fmt(v) : v; onInput(v); } });
  return el('label', { class: 'f' }, el('span', {}, label, out), i);
}
function stylePicker(cur, onPick, list) {
  const news = !list; list = list || STYLES;   // v1.10: the news styles follow the plan
  const wrap = el('div', { class: 'styles' });
  const paint = c => { wrap.replaceChildren(...list.map(s => { const lk = news && !Ent.newsStyleOk(s.id) && s.id !== cur; return el('button', { type: 'button', class: 'sty' + (s.id === c ? ' on' : '') + (lk ? ' locked' : ''), onclick: () => { if (lk) return Ent.upsellTemplate('News style “' + s.name + '”'); paint(s.id); onPick(s.id); } }, el('b', {}, (lk ? '🔒 ' : '') + s.id + ' · ' + s.name), el('span', {}, s.blurb)); })); };
  paint(cur); return wrap;
}
function photoControls(photo, onChange, opts) {
  opts = opts || {};
  const box = el('div');
  const draw = () => {
    box.replaceChildren(
      !opts.hideUpload ? el('div', { class: 'row', style: 'margin-bottom:10px' },
        el('button', { type: 'button', class: 'btn sm', onclick: () => { const i = el('input', { type: 'file', accept: 'image/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { photo.src = await fileToDataURL(f, 1800); photo.zoom = 1; photo.x = 0; photo.y = 0; onChange(true); draw(); } catch (er) { toast(er.message, 'e'); } } }); i.click(); } }, photo.src ? 'Replace photo' : 'Upload photo'),
        opts.onReset ? el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { opts.onReset(); draw(); } }, opts.resetLabel || 'Reset photo') : null) : null,
      slider('Zoom', photo.zoom || 1, 1, 3, 0.01, v => { photo.zoom = v; onChange(); }, v => v.toFixed(2) + '×'),
      slider('Move left ↔ right', photo.x || 0, -1, 1, 0.01, v => { photo.x = v; onChange(); }, v => Math.round(v * 100)),
      slider('Move up ↕ down', photo.y || 0, -1, 1, 0.01, v => { photo.y = v; onChange(); }, v => Math.round(v * 100)),
      el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { photo.zoom = 1; photo.x = 0; photo.y = 0; onChange(); draw(); } }, 'Centre photo'));
  };
  draw(); return box;
}
function warningsBox(list) {
  return list.length ? el('div', { class: 'warnbox' }, el('b', {}, '⚠ Needs attention'), el('ul', {}, list.map(w => el('li', {}, w)))) : el('div', { class: 'okbox' }, '✓ Everything fits — text is at a readable size.');
}

/* ---------- router ---------- */
function route() {
  App.tok = (App.tok || 0) + 1;   // lets slow async views notice they have been replaced
  if (App.cleanup) { App.cleanup(); App.cleanup = null; }
  const parts = (location.hash.slice(1) || 'dashboard').split('/');
  const main = $('#main'); main.replaceChildren(); window.scrollTo(0, 0);
  let page = parts[0];
  if (Perm.isContributor() && !['dashboard', 'news', 'library', 'editor', 'assignments', 'schedule', 'notifications', 'profile', 'help'].includes(page)) { page = 'dashboard'; parts[0] = page; }
  const map = { help: viewHelp, dashboard: viewDashboard, news: viewNews, pulse: viewPulse, library: viewLibrary, studio: viewStudio, meme: viewMeme, social: viewSocial, video: viewVideo, brand: viewBrand, editor: viewEditor, team: viewTeam, plan: viewPlan, console: viewConsole, assignments: viewAssignments, schedule: viewSchedule, notifications: viewNotifications, profile: viewProfile, founding: viewFounding, reports: viewReports };
  if (Org.current && Org.current.platform && page !== 'reports') page = parts[0] = 'console';
  if (page === 'console' && !Perm.isPlatformAdmin()) page = parts[0] = 'dashboard';
  setActiveNav(page === 'editor' ? 'news' : page);
  Ent.applySwitches();
  const need = PAGE_FEATURE[page], closed = need && Ent.off(need), notInPlan = !closed && (page === 'meme' || page === 'social') && !Ent.feature(page);
  if (closed || notInPlan) { main.append(el('div', { class: 'card empty', 'data-closed': need }, el('h3', {}, closed ? 'Not available at the moment' : 'Not included in your plan'), el('p', { class: 'muted' }, closed ? 'This feature is switched off. Your saved work is kept.' : storeText('Upgrade your plan to use this. Your saved work is kept.')), el('a', { class: 'btn', href: notInPlan && !ANDROID_APP ? '#plan' : '#dashboard' }, notInPlan && !ANDROID_APP ? 'See plans' : 'Back to dashboard'))); return; }
  try { (map[page] || viewDashboard)(main, parts.slice(1)); } catch (e) { console.error(e); main.append(el('div', { class: 'card' }, el('h3', {}, 'Something went wrong'), el('p', { class: 'muted' }, e.message))); }
  if (page === 'dashboard') { Occasion.paint(); Occasion.load(); }
}

/* ---------- dashboard ---------- */
function viewDashboard(m) {
  if (Perm.isContributor() && Cloud.enabled()) return viewContributorHome(m);
  const S = Stories.list, cnt = st => S.filter(s => s.status === st).length, pub = cnt('published'), mp = S.filter(s => s.includeInPulse).length;
  m.append(pageHead('Dashboard', (Org.current ? Org.current.name : 'Your') + ' newsroom overview', [
    Perm.canEdit() ? el('a', { class: 'btn', href: '#pulse' }, 'Build The Frontpage') : null, el('a', { class: 'btn pri', href: '#news/edit/new' }, '+ Create news')].filter(Boolean)));
  if (!DB.persistent) m.append(el('div', { class: 'banner' }, 'Browser storage is blocked, so nothing will be saved after you close this tab. Allow site data for this page, or use Brand Settings → Backup to export your work.'));
  m.append(el('div', { class: 'grid4', style: 'grid-template-columns:repeat(auto-fit,minmax(150px,1fr))' },
    [['Total stories', S.length, ''], ['Published', pub, ''], ['Drafts', cnt('draft'), ''], ['Pending review', cnt('pending'), 'red'], ...(Perm.canEdit() ? [['Frontpage picks', mp, '']] : [])].map(([l, n, c]) => el('div', { class: 'card stat ' + c }, el('div', { class: 'n' }, n), el('div', { class: 'l' }, l)))));
  if (Perm.canEdit()) m.append(deskCard());
  { const g = Perm.canEdit() ? Guide.card() : null; if (g) m.append(g); }   // 1.20.0: Get started checklist
  if (Perm.canEdit() && hasOutletSite()) {
    const home = outletHomeUrl();
    m.append(el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', {}, 'Your public newsroom'),
      home ? el('div', { class: 'row', style: 'align-items:center;gap:10px;flex-wrap:wrap' }, el('b', { style: 'word-break:break-all' }, home),
        el('a', { class: 'btn sm pri', href: home, target: '_blank', rel: 'noopener' }, 'Open ↗'),
        el('button', { class: 'btn sm', onclick: async () => { try { await navigator.clipboard.writeText(home); toast('Link copied', 's'); } catch (e) { toast('Copy it by hand: ' + home, 'w'); } } }, 'Copy link'))
        : el('p', { class: 'muted', style: 'margin:0' }, 'Your public newsroom address will show here once Mediary is opened from its web address (not from a file or localhost).'),
      el('p', { class: 'muted small', style: 'margin:10px 0 0' }, (!(Brand.current.siteUrl||'').trim() ? 'Using the Mediary address. If you later get your own domain, enter it in Brand Settings → Public site address. ' : '') + 'Only published stories appear there. Drafts, review notes and private verification notes are never public. A change can take a couple of minutes to show for readers.')));
  }
  const recent = S.slice(0, 6);
  const articles = el('div', { class: 'card' }, el('h3', {}, 'Recent articles'),
    recent.length ? el('table', {}, el('tbody', {}, recent.map(s => el('tr', { class: 'click', onclick: () => App.go('news/edit/' + s.id) },
      el('td', { style: 'width:74px' }, thumbImg(s.photo)), el('td', {}, el('b', {}, s.headline || '(untitled)'), el('div', { class: 'muted small' }, s.category + ' · ' + Dt.short(s.pubDate))), el('td', { style: 'width:150px;text-align:right' }, statusChip(s.status, s), ' ', s.includeInPulse ? el('span', { class: 'chip mp' }, 'Pulse') : null)))))
      : el('div', { class: 'empty' }, el('h3', {}, 'No stories yet'), el('p', {}, 'Create your first story to start building graphics.'), el('a', { class: 'btn pri', href: '#news/edit/new' }, '+ Create news')));
  const gs = Graphics.list.slice(0, 6);
  const graphics = el('div', { class: 'card' }, el('h3', {}, 'Recently generated graphics'),
    gs.length ? el('div', { class: 'grid4', style: 'grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:10px' }, gs.map(g => el('a', { href: '#library', title: gTitle(g) }, el('img', { src: g.thumb, style: 'width:100%;border-radius:8px;display:block;border:1px solid var(--line)', alt: gTitle(g) }))))
      : el('div', { class: 'empty' }, el('p', {}, 'Graphics you save will appear here.')));
  m.append(el('div', { class: 'two', style: 'margin-top:16px;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr)' }, articles, graphics));
  m.append(el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', {}, 'Quick actions'), el('div', { class: 'row' },
    el('a', { class: 'btn pri', href: '#news/edit/new' }, '+ Create news'), Perm.canEdit() ? el('a', { class: 'btn', href: '#pulse' }, 'Build The Frontpage') : null, el('a', { class: 'btn', href: '#news' }, 'Open News Manager'), Perm.canEdit() ? el('a', { class: 'btn', href: '#brand' }, 'Brand Settings') : null)));
}
function gTitle(g) {
  return g.kind === 'pulse' ? 'Frontpage — ' + Dt.weekday(g.dateISO) + ' ' + Dt.long(g.dateISO) : g.kind === 'frontpage' ? 'The Frontpage — ' + Dt.weekday(g.dateISO) + ' ' + Dt.long(g.dateISO) : (g.title || 'News graphic');
}

/* ---------- news manager ---------- */
function viewNews(m, args) {
  if (args[0] === 'edit') return viewStoryForm(m, args[1], args[2]);
  m.append(pageHead(Perm.isContributor() ? 'My Stories' : 'News Manager', Perm.isContributor() ? 'Write stories, save drafts and submit them to the editors.' : 'Every story is written and saved here first. Frontpage picks from this library.', [el('a', { class: 'btn pri', href: '#news/edit/new' }, '+ New story')]));
  const f = { q: '', status: '', cat: '', mp: '', who: '' };
  const q = el('input', { placeholder: 'Search headline, summary, source…', oninput: e => { f.q = e.target.value.toLowerCase(); paint(); } });
  const sel = (opts, key) => el('select', { onchange: e => { f[key] = e.target.value; paint(); } }, opts.map(([v, l]) => el('option', { value: v }, l)));
  const cats = [...new Set([...CATEGORIES, ...Stories.list.map(s => s.category)])];
  m.append(el('div', { class: 'toolbar' }, el('div', { class: 'grow' }, q), sel([['', 'All statuses'], ...Object.entries(STATUS)], 'status'),
    sel([['', 'All categories'], ...cats.map(c => [c, c])], 'cat'), sel([['', 'All authors'], ['me', 'My stories'], ...[...new Set(Stories.list.map(s => s.authorName).filter(Boolean))].map(n => ['n:' + n, n])], 'who'),
    Perm.canEdit() ? sel([['', 'The Frontpage: any'], ['yes', 'Included in The Frontpage'], ['no', 'Not included']], 'mp') : null));
  const box = el('div', { class: 'card', style: 'padding:6px 10px' }); m.append(box); const pg = Pager.make('news', 25);
  function paint() {
    const L = pg.apply(Stories.list.filter(s => (!f.q || (s.headline + ' ' + s.summary + ' ' + s.source + ' ' + s.body).toLowerCase().includes(f.q)) && (!f.status || s.status === f.status) && (!f.cat || s.category === f.cat) && (!f.who || (f.who === 'me' ? (!s.authorId || s.authorId === Perm.myId()) : s.authorName === f.who.slice(2))) && (!f.mp || (f.mp === 'yes') === !!s.includeInPulse)), paint, JSON.stringify(f));
    if (!L.length) { box.replaceChildren(el('div', { class: 'empty' }, el('h3', {}, Stories.list.length ? 'No stories match these filters' : 'No stories yet'), el('p', {}, Stories.list.length ? 'Try clearing the search or filters.' : 'Create your first story to get started.'))); return; }
    pg.put(box, el('table', { class: 'newstable' }, el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', {}, 'Story'), el('th', { class: 'hm' }, 'Date'), el('th', {}, 'Status'), Perm.canEdit() ? el('th', {}, 'Frontpage') : null, el('th', {}, ''))),
      el('tbody', {}, L.map(s => el('tr', { class: 'click', onclick: () => App.go('news/edit/' + s.id) },
        el('td', { style: 'width:78px' }, thumbImg(s.photo)),
        el('td', {}, el('b', {}, s.headline || '(untitled)'), el('div', { class: 'muted small' }, s.category + (s.authorName ? ' · by ' + s.authorName : '') + (s.source ? ' · ' + s.source : ''))),
        el('td', { class: 'hm muted' }, Dt.short(s.pubDate)), el('td', {}, statusChip(s.status, s)),
        Perm.canEdit() ? el('td', {}, s.includeInPulse ? el('span', { class: 'chip mp' }, '✓ On Frontpage') : el('span', { class: 'muted small' }, 'Not on Frontpage')) : null,
        el('td', { style: 'text-align:right;white-space:nowrap', onclick: e => e.stopPropagation() },
          el('button', { class: 'btn sm pri', onclick: () => App.go('editor/story/' + s.id) }, 'Generate Graphic'), ' ', Perm.canEdit() ? el('button', { class: 'btn sm', title: 'Open Graphic Studio with this story', onclick: () => App.go('studio/story/' + s.id) }, 'Studio') : null, ' ',
          publicStoryUrl(s) && s.rev === s.updatedAt ? el('a', { class: 'btn sm', href: publicStoryUrl(s), target: '_blank', rel: 'noopener', title: 'Open the story on your public site' }, 'View ↗') : null, ' ',
          el('button', { class: 'btn sm', onclick: () => App.go('news/edit/' + s.id) }, 'Edit'), ' ',
          Perm.canTouch(s) ? el('button', { class: 'btn sm danger', title: 'Delete story', onclick: async () => { if (await confirmDialog('Delete this story?', 'Graphics already saved from it stay in the Graphics Library. This cannot be undone.', 'Delete story')) { await Stories.remove(s.id); toast('Story deleted', 's'); paint(); } } }, '🗑') : null))))));
  }
  paint();
}

function viewStoryForm(m, id, asgId) {
  if (id === 'new' && Ent.storyBlocked()) { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Monthly story limit reached'), el('p', { class: 'muted' }, Ent.storyBlocked()), el('a', { class: 'btn primary', href: '#plan' }, 'See plans'), ' ', el('a', { class: 'btn', href: '#news' }, 'Back'))); Ent.upsell(Ent.storyBlocked(), Ent.nextHint()); return; }
  /* v1.9: a story can be written for an assignment (#news/edit/new/<assignment id>) */
  if (asgId && !Work.find(asgId) && Work.loadedFor !== (Org.current && Org.current.id) && Sync.ready()) {
    m.append(el('div', { class: 'card empty' }, 'Loading the assignment…')); Work.load().then(() => route()).catch(() => { Work.loadedFor = Org.current.id; route(); }); return;
  }
  let asg = asgId ? (Work.find(asgId) || null) : null;
  const isNew = id === 'new'; let orig = isNew ? Stories.blank() : Stories.get(id);
  if (isNew && asg) { orig.headline = asg.title; if (asg.category) orig.category = asg.category; if (asg.dueDate && !orig.plannedDate) orig.plannedDate = asg.dueDate; }
  if (!asg && !isNew && orig && Sync.ready()) asg = Work.list.find(a => a.storyId === orig.id) || null;
  if (!orig) { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Story not found'), el('a', { class: 'btn', href: '#news' }, 'Back to News Manager'))); return; }
  const s = clone(orig); s.linkMode = storyLinkMode(s); let errs = {};
  m.append(pageHead(isNew ? 'New story' : 'Edit story', isNew ? 'Fill in what you have — only the headline is required.' : 'Changes here update the story record. Graphics keep their own copy of the text.',
    [publicStoryUrl(orig) && orig.rev === orig.updatedAt ? el('a', { class: 'btn', href: publicStoryUrl(orig), target: '_blank', rel: 'noopener' }, 'View on site ↗') : null, el('a', { class: 'btn', href: '#news' }, '← Back')].filter(Boolean)));
  const form = el('div'); m.append(form);
  function linkBlock() {
    const seg = (v, label, hint) => el('button', { type: 'button', class: 'sty' + (s.linkMode === v ? ' on' : ''), onclick: () => { s.linkMode = v; draw(); } }, el('b', {}, label), el('span', {}, hint));
    const base = (Brand.current.siteUrl || '').trim();
    const box = el('div', { class: 'f' }, el('span', { style: 'display:block;font-weight:600;color:#c9d2f5;margin-bottom:5px;font-size:13px' }, 'Read More / QR code opens'),
      el('div', { class: 'styles' }, seg('site', 'Our site article page', 'The full story on your own website'), seg('external', 'An external link', 'Another website you choose')));
    if (s.linkMode === 'external') box.append(el('div', { style: 'margin-top:10px' }, field('External link', el('input', { value: s.url, placeholder: 'https://…', oninput: e => { s.url = e.target.value; } }), 'required', errs.url)));
    else box.append(el('div', { class: 'muted small', style: 'margin-top:8px' }, base ? ['Readers will land on: ', el('b', {}, storyLink(Object.assign({}, s, { slug: s.slug || '(set when saved)' })) || '—')] : ['No public site address is set yet — ', el('a', { href: '#brand' }, 'add it in Brand Settings'), ' so graphics can link to the story. Until then the default QR destination is used.']));
    return box;
  }
  function draw() {
    const hl = el('input', { value: s.headline, placeholder: 'e.g. FG launches digital portal to track hidden wealth', oninput: e => { s.headline = e.target.value; } });
    const catSel = el('select', { onchange: e => { s.category = e.target.value; } }, [...new Set([...CATEGORIES, s.category])].map(c => el('option', { value: c, selected: c === s.category }, c)));
    const left = el('div', { class: 'card' },
      field('Headline *', hl, null, errs.headline),
      el('div', { class: 'cols2' }, field('Category', catSel), field('Publication date', el('input', { type: 'date', value: s.pubDate, oninput: e => { s.pubDate = e.target.value; } }))),
      field('Short summary', el('textarea', { rows: 4, placeholder: 'Two or three sentences shown on graphics', oninput: e => { s.summary = e.target.value; } }, s.summary), 'used on graphics'),
      field('News body / full article', el('textarea', { rows: 9, oninput: e => { s.body = e.target.value; } }, s.body), 'optional'),
      el('div', { class: 'cols2' }, field('Source / reference', el('input', { value: s.source, placeholder: 'e.g. Reuters, State House', oninput: e => { s.source = e.target.value; } }), 'optional'),
        field('Byline', el('input', { value: s.byline, placeholder: 'e.g. Ada Okafor', oninput: e => { s.byline = e.target.value; } }), 'optional')),
      linkBlock(), moreFields());
    const pbox = el('div', { class: 'photo-box' }, s.photo ? el('img', { src: s.photo, alt: '' }) : el('span', { class: 'muted' }, 'No photo yet'));
    const fileIn = el('input', { type: 'file', accept: 'image/*', class: 'hide', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { s.photo = await fileToDataURL(f, 1600, false, { photo: true }); draw(); toast('Photo added (resized for the web)', 's'); } catch (er) { toast(er.message, 'e'); } } });
    const togMP = !Perm.canEdit() ? el('span') : el('div', { class: 'tog' + (s.includeInPulse ? ' on' : ''), role: 'switch', tabindex: 0, 'aria-checked': String(!!s.includeInPulse), onclick: () => { s.includeInPulse = !s.includeInPulse; draw(); }, onkeydown: e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); s.includeInPulse = !s.includeInPulse; draw(); } } },
      el('div', { class: 'sw' }), el('div', {}, el('b', { style: 'font-size:15.5px' }, 'Include in The Frontpage'), el('div', { class: 'muted small' }, 'Makes this story selectable in The Frontpage. It does not publish the story.')));
    const right = el('div', {},
      el('div', { class: 'card', style: 'margin-bottom:14px' }, el('h3', {}, 'Main photograph'), pbox, fileIn,
        el('div', { class: 'row', style: 'margin-top:10px' }, el('button', { class: 'btn sm', onclick: () => fileIn.click() }, s.photo ? 'Replace photo' : 'Upload photo'), s.photo ? el('button', { class: 'btn sm ghost', onclick: () => { s.photo = null; draw(); } }, 'Remove') : null)),
      workflowCard(togMP),
      buttonsCard());
    const banner = asg ? el('div', { class: 'card', style: 'margin-bottom:14px' }, el('div', { class: 'row', style: 'justify-content:space-between;gap:10px;flex-wrap:wrap' }, el('b', {}, '📋 Assignment: ' + asg.title), el('span', { class: 'row', style: 'gap:6px' }, aChip(asg.status), asg.dueDate ? el('span', { class: 'due ' + dueInfo(asg).cls }, dueInfo(asg).text) : null)),
      asg.brief ? el('p', { style: 'white-space:pre-wrap;margin:8px 0 0' }, asg.brief) : null, asg.editorNote ? el('div', { class: 'callout', style: 'margin:10px 0 0' }, el('b', {}, 'Editor’s note: '), asg.editorNote) : null) : null;
    form.replaceChildren(...[banner, el('div', { class: 'two' }, left, right)].filter(Boolean));
    if (isLocked()) form.querySelectorAll('input,textarea,select').forEach(x => { x.disabled = true; });
  }
  const isLocked = () => !isNew && !Perm.canTouch(orig);
  const okey = (a, b) => el('option', { value: a, selected: s.status === a }, b);
  function moreFields() {
    const tags = el('input', { value: (s.tags || []).join(', '), placeholder: 'e.g. election, lagos, budget', oninput: e => { s.tags = e.target.value.split(',').map(t => t.trim()).filter(Boolean).slice(0, 12); } });
    const seoT = el('input', { value: s.seoTitle, placeholder: 'Defaults to the headline', oninput: e => { s.seoTitle = e.target.value; } });
    const seoD = el('textarea', { rows: 2, placeholder: 'Defaults to the summary', oninput: e => { s.seoDescription = e.target.value; } }, s.seoDescription);
    const notes = el('textarea', { rows: 3, placeholder: 'Who you spoke to, documents checked… visible to your outlet team only, never published.', oninput: e => { s.verificationNotes = e.target.value; } }, s.verificationNotes);
    return el('div', {}, field('Tags', tags, 'comma separated, optional'),
      el('div', { class: 'cols2' }, field('SEO title', seoT, 'optional'), field('SEO description', seoD, 'optional')),
      field('Private verification notes', notes, 'team only'));
  }
  function workflowCard(togMP) {
    const c = el('div', { class: 'card', style: 'margin-bottom:14px' }, el('h3', {}, 'Publishing'),
      el('div', { class: 'row', style: 'margin-bottom:10px' }, el('span', { class: 'muted small' }, 'Status'), statusChip(orig.status || 'draft', orig)),
      field('Planned publish date', el('input', { type: 'date', value: s.plannedDate || '', oninput: e => { s.plannedDate = e.target.value; } }), 'optional · shows on the Schedule'));
    if (s.reviewNote && ['draft', 'pending'].includes(orig.status)) c.append(el('div', { class: 'callout' }, el('b', {}, 'Editor’s note: '), s.reviewNote));
    if (Perm.canEdit()) {
      c.append(field('Status', el('select', { onchange: e => { s.status = e.target.value; } }, Object.entries(STATUS).map(([v, l]) => okey(v, l)))), togMP);
      if (!isNew) {
        const q = [];
        if (orig.status === 'pending') q.push(['Approve', 'approved', 'btn'], ['Request changes', 'draft', 'btn', true], ['Publish', 'published', 'btn pri']);
        else if (orig.status === 'approved') q.push(['Publish', 'published', 'btn pri']);
        else if (orig.status === 'draft') q.push(['Publish now', 'published', 'btn pri']);
        else if (orig.status === 'published') q.push(['Archive', 'archived', 'btn']);
        else if (orig.status === 'archived') q.push(['Restore to draft', 'draft', 'btn']);
        if (orig.status === 'approved') c.append(scheduleBox());
        if (q.length) c.append(el('div', { class: 'row', style: 'margin-top:12px;gap:8px;flex-wrap:wrap' }, q.map(([l, to, cls, ask]) => el('button', { class: cls + ' sm', onclick: async () => {
          let note; if (ask) { note = await askNote('Request changes', 'Tell the writer what to fix. They will see this note.'); if (note === null) return; }
          await save(false, to, note);
        } }, l))));
      }
    } else {
      c.append(el('p', { class: 'muted small', style: 'margin:0' }, isLocked() ? 'This story is with the editors, so it can no longer be changed here.' : orig.status === 'pending' ? 'Submitted — waiting for an editor to review it.' : 'Save drafts as often as you like, then submit when it is ready for review.'));
    }
    return c;
  }
  // Scheduling (1.18.0): an approved story can go live by itself at a time you choose (Lagos time).
  function scheduleBox() {
    const inp = el('input', { type: 'datetime-local', id: 'sch-at', value: s.publishAt ? lagosInput(s.publishAt) : '' });
    const box = el('div', { class: 'callout', id: 'sch-box', style: 'margin-top:12px' }, el('b', {}, 'Publish automatically'),
      el('p', { class: 'muted small', style: 'margin:4px 0 8px' }, s.publishAt && orig.publishAt ? 'Goes live on ' + fmtLagos(orig.publishAt) + ' (Lagos time). Change it or cancel below.' : 'Pick a date and time (Lagos time). The story goes live by itself.'), inp,
      el('div', { class: 'row', style: 'margin-top:8px;gap:8px;flex-wrap:wrap' },
        el('button', { class: 'btn pri sm', id: 'sch-go', onclick: async () => {
          if (!inp.value) { toast('Pick the date and time first.', 'w'); return; }
          const d = new Date(inp.value + ':00+01:00');
          if (isNaN(d) || d.getTime() < Date.now() - 120000) { toast('That time has already passed. Pick a time in the future.', 'w'); return; }
          s.publishAt = d.toISOString(); s.plannedDate = inp.value.slice(0, 10); await save(false, 'approved', undefined, true);
        } }, orig.publishAt ? 'Change time' : 'Schedule'),
        orig.publishAt ? el('button', { class: 'btn sm', id: 'sch-off', onclick: async () => { s.publishAt = ''; await save(false, 'approved', undefined, true); toast('Schedule cancelled. The story stays approved.', 's'); } }, 'Unschedule') : null));
    return box;
  }
  function buttonsCard() {
    if (isLocked()) return el('div', { class: 'card' }, el('a', { class: 'btn', href: '#news' }, '← Back to stories'), ' ', el('button', { class: 'btn pri', onclick: () => App.go('editor/story/' + s.id) }, 'Generate Graphic'));
    const row = el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' });
    if (Perm.canEdit()) row.append(el('button', { class: 'btn pri grow', onclick: () => save(false) }, isNew ? 'Save story' : 'Save changes'), el('button', { class: 'btn grow', onclick: () => save(true) }, 'Save & Generate Graphic'));
    else {
      row.append(el('button', { class: 'btn grow', onclick: () => save(false, 'draft') }, 'Save draft'));
      row.append(orig.status === 'pending' && !isNew ? el('button', { class: 'btn grow', onclick: () => save(false, 'draft') }, 'Withdraw to draft') : el('button', { class: 'btn pri grow', onclick: () => save(false, 'pending') }, 'Submit for review'));
      row.append(el('button', { class: 'btn grow', onclick: () => save(true) }, 'Save & Generate Graphic'));
    }
    const card = el('div', { class: 'card' }, row);
    if (!isNew && Perm.canTouch(orig)) card.append(el('div', { class: 'row', style: 'margin-top:10px' }, el('button', { class: 'btn danger sm', onclick: async () => { if (await confirmDialog('Delete this story?', 'Graphics already saved from it stay in the Graphics Library.', 'Delete story')) { await Stories.remove(s.id); toast('Story deleted', 's'); App.go('news'); } } }, 'Delete story')));
    if ((s.history || []).length) card.append(el('div', { style: 'margin-top:14px' }, el('b', { class: 'small' }, 'History'), el('ul', { class: 'hist' }, [...s.history].reverse().slice(0, 8).map(h => el('li', {}, new Date(h.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · ' + (h.by || '') + ' → ' + (STATUS[h.to] || h.to) + (h.note ? ' — “' + h.note + '”' : ''))))));
    return card;
  }
  async function save(gen, toStatus, note, scheduled) {
    errs = {};
    if (toStatus) { s.status = toStatus; if (note !== undefined) s.reviewNote = note; else if (toStatus === 'pending') s.reviewNote = ''; }
    if (s.status === 'pending' && !((s.summary || '').trim() || (s.body || '').trim())) errs.headline = 'Add a summary or the story body before submitting for review.';
    if (!s.headline.trim()) errs.headline = 'A headline is required.';
    let u = (s.url || '').trim(); if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u; s.url = u;
    if (s.linkMode === 'external' && !u) errs.url = 'Add the external link, or switch to “Our site article page”.';
    else if (u && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(u)) errs.url = 'That does not look like a valid link.';
    if (Object.keys(errs).length) { draw(); toast('Please fix the highlighted fields.', 'w'); return; }
    s.headline = s.headline.trim();
    try { const saved = clone(s); await Stories.save(saved); Object.assign(s, saved); } catch (e) { toast('Could not save: ' + e.message, 'e'); return; }
    if (asg || (!isNew && Sync.ready())) await Work.followStory(s, asg);
    if (!(scheduled && !s.publishAt)) toast(scheduled && s.publishAt ? 'Scheduled for ' + fmtLagos(s.publishAt) + ' (Lagos time)' : scheduled ? '' : s.status === 'pending' ? 'Submitted for review' : s.status === 'published' ? 'Story published' : 'Story saved' + (s.includeInPulse ? ' · eligible for The Frontpage' : ''), 's');
    if (gen) App.go('editor/story/' + s.id); else if (isNew) App.go('news/edit/' + s.id); else { orig = clone(s); draw(); }
  }
  draw();
}

/* ---------- individual graphic editor ---------- */
const OV_FIELDS = [['tagline', 'Tagline', 'text'], ['readMoreLabel', 'Read More label', 'text'], ['subMessage', 'Subscription message', 'text'], ['whatsapp', 'WhatsApp link', 'text'], ['email', 'Email', 'text']];
function viewEditor(m, args) {
  const [mode, id] = args; let st = null, gr = null, cfg, ov = {}, snapshot = null, useSnap = false;
  if (mode === 'graphic') {
    gr = Graphics.get(id); if (!gr || gr.kind !== 'individual') { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Graphic not found'), el('a', { class: 'btn', href: '#library' }, 'Back to library'))); return; }
    st = Stories.get(gr.storyId); cfg = clone(gr.cfg); ov = clone(gr.ov || {}); snapshot = gr.brand; useSnap = true;
  } else {
    st = Stories.get(id); if (!st) { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Story not found'), el('a', { class: 'btn', href: '#news' }, 'Back to News Manager'))); return; }
    cfg = { styleId: 0, headline: st.headline, summary: st.summary, label: Brand.current.labelIndividual || (((!Brand.current.logoHasName && Brand.current.outletName) || 'News') + ' update').toUpperCase(), dateISO: st.pubDate || todayISO(), photo: { src: st.photo || null, zoom: 1, x: 0, y: 0 }, url: storyLink(st), byline: st.byline || '', showByline: !!st.byline };
  }
  let dirty = !gr, savedOnce = false, busy = false, token = 0, lastWarn = [];
  const baseBrand = () => (useSnap && snapshot ? snapshot : Brand.current);
  const effBrand = () => { const b = Brand.merge(baseBrand(), ov); ['exportWidthIndividual', 'exportWidthPulse', 'exportQuality', 'exportFormat'].forEach(k => { b[k] = Brand.current[k]; }); return b; };
  const title = () => st ? st.headline : (gr ? gr.title : 'Graphic');

  m.append(pageHead('Graphic editor', st ? 'Story: ' + st.headline : 'The original story has been deleted — this graphic keeps its own copy of the content.', [
    el('a', { class: 'btn', href: gr ? '#library' : '#news' }, '← Back')]));
  const canvas = el('canvas'); const warnHost = el('div'); const info = el('div', { class: 'muted small', style: 'margin-top:8px' });
  async function refresh() {
    const my = ++token; const eff = effBrand();
    try { const prep = await prepare('individual', cfg, eff); if (my !== token) return; lastWarn = drawPrepared(canvas, prep, 0.7); warnHost.replaceChildren(warningsBox(lastWarn)); } catch (e) { warnHost.replaceChildren(el('div', { class: 'warnbox' }, 'Preview failed: ' + e.message)); }
    info.textContent = `Export size: ${Math.round(SIZES.individual.w * exportScale('individual', eff))} × ${Math.round(SIZES.individual.h * exportScale('individual', eff))} px · change in Brand Settings`;
  }
  const sched = debounce(refresh, 50);
  const touch = () => { dirty = true; sched(); };

  const ctl = el('div', { class: 'ctl' });
  const content = el('div', { class: 'card' }, el('h3', {}, 'Graphic content'),
    el('p', { class: 'muted small', style: 'margin:-6px 0 12px' }, 'Edits here only change this graphic — the original article stays untouched.'),
    field('Headline on graphic', el('textarea', { rows: 3, oninput: e => { cfg.headline = e.target.value; touch(); } }, cfg.headline)),
    field('Summary on graphic', el('textarea', { rows: 5, oninput: e => { cfg.summary = e.target.value; touch(); } }, cfg.summary)));
  const labelIn = el('input', { value: cfg.label, oninput: e => { cfg.label = e.target.value; touch(); } });
  const dateIn = el('input', { type: 'date', value: cfg.dateISO, oninput: e => { cfg.dateISO = e.target.value; touch(); } });
  const bylineIn = el('input', { value: cfg.byline, placeholder: 'Optional', oninput: e => { cfg.byline = e.target.value; touch(); } });
  const urlIn = el('input', { value: cfg.url, placeholder: 'Defaults to Brand Settings QR destination', oninput: e => { cfg.url = e.target.value.trim(); touch(); } });
  content.append(field('Category label', labelIn, 'e.g. BREAKING NEWS'),
    el('div', { class: 'row', style: 'margin:-6px 0 12px' }, el('button', { class: 'btn sm ghost', onclick: () => { cfg.label = (st ? st.category : 'News').toUpperCase(); labelIn.value = cfg.label; touch(); } }, 'Use story category'), el('button', { class: 'btn sm ghost', onclick: () => { cfg.label = Brand.current.labelIndividual; labelIn.value = cfg.label; touch(); } }, 'Reset label')),
    el('div', { class: 'cols2' }, field('Date shown', dateIn), field('Byline', bylineIn)),
    el('label', { style: 'display:flex;gap:8px;align-items:center;margin:-4px 0 12px' }, el('input', { type: 'checkbox', checked: cfg.showByline, onchange: e => { cfg.showByline = e.target.checked; touch(); } }), 'Show byline on graphic'),
    field('Read More / QR link', urlIn));
  const photoCard = el('div', { class: 'card' }, el('h3', {}, 'Photo'), photoControls(cfg.photo, () => touch(), { onReset: () => { Object.assign(cfg.photo, { src: st ? st.photo : null, zoom: 1, x: 0, y: 0 }); touch(); }, resetLabel: 'Use story photo' }));
  const styleCard = el('div', { class: 'card' }, el('h3', {}, 'Design style'), stylePicker(cfg.styleId, v => { cfg.styleId = v; touch(); }));
  const ovCard = el('details', {}, el('summary', {}, 'Override brand settings for this graphic'), el('div', { style: 'margin-top:10px' }));
  function drawOv() {
    const host = ovCard.lastChild, b = baseBrand(); const rows = [];
    if (snapshot) rows.push(el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:12px' }, el('input', { type: 'checkbox', checked: !useSnap, onchange: e => { useSnap = !e.target.checked; touch(); drawOv(); } }), 'Use current Brand Settings (instead of the saved brand)'));
    OV_FIELDS.forEach(([k, l]) => rows.push(field(l, el('input', { value: ov[k] != null ? ov[k] : (b[k] || ''), oninput: e => { const v = e.target.value; if (v === (b[k] || '')) delete ov[k]; else ov[k] = v; touch(); } }))));
    rows.push(field('Accent (red) colour', el('input', { type: 'color', value: (ov.colors && ov.colors.primary) || b.colors.primary, oninput: e => { if (e.target.value === b.colors.primary) { if (ov.colors) delete ov.colors.primary; } else ov.colors = Object.assign({}, ov.colors, { primary: e.target.value }); touch(); } })));
    [['showQR', 'Show QR code'], ['showFooter', 'Show footer'], ['showBell', 'Show notification icon']].forEach(([k, l]) => rows.push(el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, el('input', { type: 'checkbox', checked: ov[k] != null ? ov[k] : b[k], onchange: e => { if (e.target.checked === b[k]) delete ov[k]; else ov[k] = e.target.checked; touch(); } }), l)));
    rows.push(el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, el('input', { type: 'checkbox', disabled: !b.logoAlt, checked: ov.useAltLogo != null ? ov.useAltLogo : b.useAltLogo, onchange: e => { if (e.target.checked === b.useAltLogo) delete ov.useAltLogo; else ov.useAltLogo = e.target.checked; touch(); } }), 'Use alternative logo' + (b.logoAlt ? '' : ' (upload one in Brand Settings)')));
    rows.push(el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, el('input', { type: 'checkbox', checked: !!(ov.watermark || b.watermark || {}).on, onchange: e => { if (e.target.checked === !!(b.watermark && b.watermark.on)) delete ov.watermark; else ov.watermark = { on: e.target.checked }; touch(); } }), 'Show watermark'));
    rows.push(el('button', { class: 'btn sm ghost', onclick: () => { ov = {}; touch(); drawOv(); } }, 'Clear all overrides'));
    host.replaceChildren(...rows);
  }
  drawOv();
  ctl.append(content, photoCard, styleCard, ovCard);

  async function saveRecord() {
    if (busy) return null; busy = true;
    try {
      const eff = effBrand(); const thumb = await makeThumb('individual', cfg, eff);
      const same = Graphics.list.filter(g => g.kind === 'individual' && g.storyId === (st ? st.id : (gr && gr.storyId)));
      const rec = { id: uid('gfx'), kind: 'individual', storyId: st ? st.id : gr.storyId, title: title(), styleId: cfg.styleId, createdAt: Date.now(), dateISO: cfg.dateISO, cfg: clone(cfg), ov: clone(ov), brand: clone(eff), thumb, parentId: gr ? gr.id : null, version: same.length + 1 };
      await Graphics.add(rec); dirty = false; savedOnce = true; toast(`Saved to Graphics Library (version ${rec.version}) — earlier versions are kept`, 's'); return rec;
    } catch (e) { toast('Could not save graphic: ' + e.message, 'e'); return null; } finally { busy = false; }
  }
  async function doDownload() {
    if (!(cfg.headline || '').trim()) { toast('Add a headline before exporting.', 'w'); return; }
    if (dirty || !savedOnce) { const r = await saveRecord(); if (!r) return; }
    try { const out = await exportBlob('individual', cfg, effBrand()); download(out.blob, `${slug(Brand.current.outletName || 'news')}-${slug(cfg.headline)}-style${cfg.styleId}.${out.ext}`); toast(`Downloaded ${out.w} × ${out.h} ${out.ext.toUpperCase()}`, 's'); } catch (e) { toast(e.message, 'e'); }
  }
  const actions = el('div', { class: 'row', style: 'margin-bottom:12px' },
    el('button', { class: 'btn pri', onclick: doDownload }, '⬇ Download image'), el('button', { class: 'btn', onclick: () => saveRecord() }, 'Save to Library'),
    el('span', { class: 'muted small' }, gr ? 'Saving creates a new version; the original graphic is never overwritten.' : 'Each save is kept as a separate version.'));
  const prev = el('div', { class: 'prev' }, actions, el('div', { class: 'canvas-wrap' }, canvas), info, warnHost);
  m.append(el('div', { class: 'editor' }, ctl, prev));
  App.cleanup = () => { token++; };
  refresh();
}

function askNote(title, text) {
  return new Promise(res => {
    const ov = el('div', { class: 'modal-ov' }), ta = el('textarea', { rows: 4, placeholder: 'Your note…' }), done = v => { ov.remove(); res(v); };
    ov.append(el('div', { class: 'modal' }, el('h3', {}, title), el('p', { class: 'muted' }, text), ta, el('div', { class: 'row', style: 'margin-top:12px;justify-content:flex-end' }, el('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), el('button', { class: 'btn pri', onclick: () => { if (!ta.value.trim()) { ta.focus(); return; } done(ta.value.trim()); } }, 'Send'))));
    document.body.append(ov); ta.focus();
  });
}
