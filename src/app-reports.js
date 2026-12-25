/* ---------- Reader reports (v1.37.0): what readers flagged on the public site. Editors see their outlet; the platform owner can see every outlet. ---------- */
const REPORT_REASONS = { inaccurate: 'Inaccurate or misleading', offensive: 'Offensive or harmful', privacy: 'Privacy', copyright: 'Copyright', other: 'Something else' };

async function viewReports(m) {
  const tok = App.tok;
  m.append(pageHead('Reader reports', 'Stories readers have flagged. Nothing is taken down by itself: you decide.'));
  if (!Cloud.enabled() || !Auth.session) { m.append(emptyCard('Reports need cloud mode', 'Sign in to Mediary to see reader reports.')); return; }
  const owner = Perm.isPlatformAdmin(), org = Org.current && !Org.current.platform && Perm.canEdit() ? Org.current.id : null;
  if (!org && !owner) { m.append(emptyCard('Editors only', 'Reader reports are shown to outlet owners and editors.')); return; }
  let all = owner && !org, showDone = false, rows = null;
  const bar = el('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap;margin-bottom:14px' }), list = el('div', { 'data-reports': '1' }, el('div', { class: 'muted' }, 'Loading…'));
  m.append(bar, list);
  const load = async () => {
    try { rows = await Rest.rpc('story_reports_list', { org: all ? null : org }); }
    catch (e) { list.replaceChildren(el('div', { class: 'card' }, el('p', { class: 'muted' }, e.status === 404 ? 'Reader reports need the 1.37.0 database update (supabase/migrate-1.36-to-1.37.sql).' : isNetErr(e) ? 'You are offline. Try again when you are connected.' : e.message))); return; }
    if (tok === App.tok) paint();
  };
  const set = async (r, status) => { try { await Rest.rpc('story_report_set', { report: r.id, new_status: status, new_note: r.note || '' }); await load(); } catch (e) { toast(e.message, 'e'); } };
  const paint = () => {
    const open = rows.filter(r => r.status === 'open'), shown = showDone ? rows : open;
    bar.replaceChildren(...[el('b', {}, open.length + ' open'),
      el('button', { class: 'btn sm', onclick: () => { showDone = !showDone; paint(); } }, showDone ? 'Show open only' : 'Show handled too'),
      owner && org ? el('button', { class: 'btn sm', onclick: () => { all = !all; load(); } }, all ? 'This outlet only' : 'All outlets') : null].filter(Boolean));
    list.replaceChildren(...(shown.length ? shown.map(card) : [el('div', { class: 'card empty' }, el('h3', {}, 'No open reports'), el('p', { class: 'muted' }, 'When a reader reports a story on your public site, it shows here and editors are emailed.'))]));
  };
  const card = r => {
    const base = publicBase(), url = base ? base + '/' + r.outlet_slug + '/story/' + r.story_slug : '/' + r.outlet_slug + '/story/' + r.story_slug;
    const mine = org && r.org_id === org;
    return el('div', { class: 'card', style: 'margin-bottom:12px', 'data-report': r.status },
      el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;align-items:center' }, el('span', { class: 'chip ' + (r.status === 'open' ? 'st-draft' : 'st-archived') }, r.status === 'open' ? 'Open' : r.status === 'resolved' ? 'Resolved' : 'Dismissed'),
        el('span', { class: 'chip' }, REPORT_REASONS[r.reason] || r.reason), el('span', { class: 'muted small' }, (all ? r.outlet + ' · ' : '') + fmtLagos(r.created_at))),
      el('h3', { style: 'margin:10px 0 4px' }, r.headline || '(untitled)'),
      r.details ? el('p', { style: 'margin:0 0 8px;white-space:pre-wrap;word-break:break-word' }, r.details) : null,
      r.contact ? el('p', { class: 'muted small', style: 'margin:0 0 8px;word-break:break-all' }, 'Reader contact: ' + r.contact) : null,
      el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, el('a', { class: 'btn sm', href: url, target: '_blank', rel: 'noopener' }, 'View story ↗'),
        mine && Stories.list.some(s => s.id === r.story_id) ? el('button', { class: 'btn sm', onclick: () => App.go('news/edit/' + r.story_id) }, 'Edit story') : null,
        r.status === 'open' ? el('button', { class: 'btn sm pri', onclick: () => set(r, 'resolved') }, 'Mark resolved') : el('button', { class: 'btn sm', onclick: () => set(r, 'open') }, 'Reopen'),
        r.status === 'open' ? el('button', { class: 'btn sm ghost', onclick: () => set(r, 'dismissed') }, 'Dismiss') : null));
  };
  await load();
}
