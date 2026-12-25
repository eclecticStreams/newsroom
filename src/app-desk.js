/* Mediary 1.9 — The Desk: assignments, publication schedule, profile, and the contributor home.
   Assignments live in the cloud (table `assignments`) and are read online; a copy is kept in this browser so the list still opens offline. */

const A_STATUS = { open: 'Open', accepted: 'Accepted', declined: 'Declined', submitted: 'Submitted', done: 'Done', cancelled: 'Cancelled' };
const A_PRIORITY = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
const A_LIVE = ['open', 'accepted', 'declined'];            // still waiting on the writer
const A_ACTIVE = ['open', 'accepted', 'declined', 'submitted'];
const aChip = s => el('span', { class: 'chip as-' + (A_STATUS[s] ? s : 'open') }, A_STATUS[s] || 'Open');
const pChip = p => el('span', { class: 'chip pr-' + (A_PRIORITY[p] ? p : 'normal') }, A_PRIORITY[p] || 'Normal');

function addDays(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function daysBetween(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }
function dueInfo(a) {
  if (!a.dueDate) return { text: 'No deadline', cls: '' };
  if (!A_ACTIVE.includes(a.status)) return { text: Dt.short(a.dueDate), cls: '' };
  const n = daysBetween(todayISO(), a.dueDate);
  if (n < 0 && a.status !== 'submitted') return { text: Math.abs(n) + (Math.abs(n) === 1 ? ' day' : ' days') + ' overdue', cls: 'late' };
  if (n === 0) return { text: 'Due today', cls: 'soon' };
  if (n === 1) return { text: 'Due tomorrow', cls: 'soon' };
  return { text: 'Due ' + Dt.short(a.dueDate), cls: n > 0 && n <= 3 ? 'soon' : '' };
}
const isLate = a => !!a.dueDate && A_LIVE.includes(a.status) && a.dueDate < todayISO();

/* ---------- the assignment store ---------- */
const Work = {
  list: [], loadedFor: null, error: '', _people: null, _peopleOrg: null,
  find(id) { return this.list.find(a => a.id === id); },
  key() { return 'mt_asg_' + (Org.current ? Org.current.id : '') + '_' + Perm.myId(); },
  cache() { try { localStorage.setItem(this.key(), JSON.stringify(this.list)); } catch (e) { } },
  fromRow(r) {
    return { id: r.id, title: r.title || '', brief: r.brief || '', category: r.category || '', priority: r.priority || 'normal', assigneeId: r.assignee_id || '', assigneeName: r.assignee_name || '', dueDate: r.due_date || '', status: r.status || 'open', storyId: r.story_id || '', editorNote: r.editor_note || '', responseNote: r.response_note || '', createdBy: r.created_by || '', createdByName: r.created_by_name || '', createdMs: r.created_ms || 0, updatedMs: r.updated_ms || 0 };
  },
  reset() { this.list = []; this.loadedFor = null; this.error = ''; this._people = null; this._peopleOrg = null; },
  async load() {
    if (!Sync.ready()) { this.list = []; this.error = ''; this.loadedFor = Org.current ? Org.current.id : null; return this.list; }
    try {
      const rows = await Rest.get('assignments', 'select=*&org_id=eq.' + Org.current.id + '&order=created_ms.desc');
      this.list = rows.map(r => Work.fromRow(r)); this.error = ''; this.cache();
    } catch (e) {
      if (isNetErr(e)) { try { this.list = JSON.parse(localStorage.getItem(this.key()) || '[]'); } catch (e2) { this.list = []; } this.error = 'offline'; }
      else if (e.status === 404 || (e.body && /PGRST205|42P01/.test(String(e.body.code || '')))) { this.list = []; this.error = 'missing'; }
      else { this.loadedFor = Org.current.id; throw e; }
    }
    this.loadedFor = Org.current.id; return this.list;
  },
  /* the outlet's members, for the assignee choice and the workload table */
  async people() {
    if (this._people && this._peopleOrg === Org.current.id) return this._people;
    const ms = await Rest.get('memberships', 'select=user_id,role&org_id=eq.' + Org.current.id), ids = ms.map(x => x.user_id);
    const profs = ids.length ? await Rest.get('profiles', 'select=id,email,display_name&id=in.(' + ids.join(',') + ')') : [], pm = new Map(profs.map(p => [p.id, p]));
    this._people = ms.map(x => { const p = pm.get(x.user_id) || {}; return { id: x.user_id, role: x.role, name: p.display_name || p.email || 'Unknown', email: p.email || '' }; }).sort((a, b) => a.name.localeCompare(b.name));
    this._peopleOrg = Org.current.id; return this._people;
  },
  async respond(a, status, opts) {
    opts = opts || {};
    const r = await Rest.rpc('respond_assignment', { org: Org.current.id, aid: a.id, new_status: status, note: opts.note == null ? null : opts.note, story: opts.story || null });
    const n = Work.fromRow(Array.isArray(r) ? r[0] : r), i = this.list.findIndex(x => x.id === n.id);
    if (i >= 0) this.list[i] = n; else this.list.unshift(n); this.cache(); return n;
  },
  /* What a story's status means for the assignment it was written for. */
  statusForStory(storyStatus) { return ({ pending: 'submitted', approved: 'submitted', draft: 'accepted', published: 'done' })[storyStatus] || null; },
  /* Keep the assignment in step with its story. Never blocks saving the story; says so if it could not. */
  async followStory(s, asg) {
    if (!Sync.ready()) return;
    try {
      if (!asg && this.loadedFor !== Org.current.id) await this.load();
      const a = asg ? (this.find(asg.id) || asg) : this.list.find(x => x.storyId === s.id);
      if (!a || ['done', 'cancelled'].includes(a.status)) return;
      const want = this.statusForStory(s.status); if (!want) return;
      if (want === 'done' && !Perm.canEdit()) return;
      if (want === 'accepted' && a.status === 'accepted' && a.storyId === s.id) return;
      if (a.status === want && a.storyId === s.id) return;
      await this.respond(a, want, { story: s.id });
    } catch (e) { toast('Story saved, but its assignment could not be updated' + (isNetErr(e) ? ' (you are offline).' : ': ' + e.message), 'w'); }
  }
};

function missingTableCard() {
  return el('div', { class: 'card' }, el('h3', {}, 'One database step is missing'),
    el('p', { class: 'muted' }, 'Assignments need the 1.9.0 database update. In Supabase open SQL Editor, paste the contents of ', el('b', {}, 'supabase/migrate-1.8-to-1.9.sql'), ', and press Run. It only adds things and is safe to run twice. Then reload this page.'));
}
const emptyCard = (t, p) => el('div', { class: 'card empty' }, el('h3', {}, t), p ? el('p', {}, p) : null);
function simpleModal(title, bodyNodes, buttons) {
  const ov = el('div', { class: 'modal-ov' }), close = () => ov.remove();
  ov.append(el('div', { class: 'modal wide' }, el('h3', {}, title), ...bodyNodes, el('div', { class: 'row end', style: 'margin-top:14px;gap:8px' }, ...buttons(close))));
  document.body.append(ov); return { ov, close };
}
function askText(title, text, placeholder, okLabel) {
  return new Promise(res => {
    const ta = el('textarea', { rows: 3, placeholder: placeholder || '' });
    const mdl = simpleModal(title, [el('p', { class: 'muted small' }, text), ta], close => [
      el('button', { class: 'btn', onclick: () => { close(); res(null); } }, 'Cancel'), el('button', { class: 'btn pri', onclick: () => { close(); res(ta.value.trim()); } }, okLabel || 'Send')]);
    setTimeout(() => ta.focus(), 30); return mdl;
  });
}

/* ---------- assignment form (editors) ---------- */
async function openAssignmentForm(a, done) {
  let people; try { people = await Work.people(); } catch (e) { toast(isNetErr(e) ? 'You are offline.' : e.message, 'e'); return; }
  const isNew = !a, d = a ? clone(a) : { id: uid('asg'), title: '', brief: '', category: '', priority: 'normal', assigneeId: '', dueDate: '', status: 'open', editorNote: '' };
  const title = el('input', { value: d.title, placeholder: 'e.g. Council budget vote: what it means for market traders', maxlength: 200 });
  const brief = el('textarea', { rows: 4, placeholder: 'What the story should cover, who to speak to, length, sources…' }, d.brief);
  const cat = el('select', {}, el('option', { value: '' }, '— none —'), ...[...new Set([...CATEGORIES, d.category].filter(Boolean))].map(c => el('option', { value: c, selected: c === d.category }, c)));
  const pri = el('select', {}, Object.entries(A_PRIORITY).map(([v, l]) => el('option', { value: v, selected: v === d.priority }, l)));
  const who = el('select', {}, el('option', { value: '' }, 'Pitch board — anyone can claim it'), ...people.map(p => el('option', { value: p.id, selected: p.id === d.assigneeId }, p.name + ' (' + p.role + ')')));
  const due = el('input', { type: 'date', value: d.dueDate });
  const note = el('textarea', { rows: 2, placeholder: 'Optional message the writer will see' }, d.editorNote);
  const err = el('div', { class: 'err' });
  const save = el('button', { class: 'btn pri' }, isNew ? 'Create assignment' : 'Save changes');
  const mdl = simpleModal(isNew ? 'New assignment' : 'Edit assignment', [err, field('Title *', title), field('Brief', brief, 'optional'), el('div', { class: 'cols2' }, field('Category', cat), field('Priority', pri)),
    el('div', { class: 'cols2' }, field('Writer', who), field('Deadline', due, 'optional')), field('Note to the writer', note, 'optional')], close => [el('button', { class: 'btn', onclick: close }, 'Cancel'), save]);
  save.onclick = async () => {
    if (!title.value.trim()) { err.textContent = 'Give the assignment a title.'; return; }
    save.disabled = true; const person = people.find(p => p.id === who.value), now = Date.now(); let patch;
    try {
      if (isNew) await Rest.upsert('assignments', [{ org_id: Org.current.id, id: d.id, title: title.value.trim(), brief: brief.value.trim() || null, category: cat.value || null, priority: pri.value, assignee_id: person ? person.id : null, assignee_name: person ? person.name : null, due_date: due.value || null, status: 'open', editor_note: note.value.trim() || null, created_by: Auth.session.user.id, created_by_name: Perm.myName(), created_ms: now, updated_ms: now }]);
      else {
        patch = { title: title.value.trim(), brief: brief.value.trim() || null, category: cat.value || null, priority: pri.value, assignee_id: person ? person.id : null, assignee_name: person ? person.name : null, due_date: due.value || null, editor_note: note.value.trim() || null, updated_ms: now };
        if ((person ? person.id : '') !== (d.assigneeId || '') && !['done', 'cancelled'].includes(d.status)) { patch.status = 'open'; patch.response_note = null; } // a new writer starts fresh
        await Rest.patch('assignments', 'id', d.id, patch, '&org_id=eq.' + Org.current.id);
      }
      mdl.close(); toast(isNew ? 'Assignment created' : 'Assignment updated', 's'); if (done) done();
    } catch (e) { err.textContent = isNetErr(e) ? 'You are offline. Try again when you are connected.' : e.message; save.disabled = false; }
  };
  setTimeout(() => title.focus(), 30);
}

/* ---------- Assignments page ---------- */
async function viewAssignments(m) {
  const editor = Perm.canEdit();
  m.append(pageHead(editor ? 'Assignments' : 'My Assignments', editor ? 'Give stories to writers, set deadlines and follow progress. Anything left on the pitch board can be claimed by any writer.' : 'Stories you have been asked to write, and open pitches you can claim.',
    editor && Sync.ready() ? [el('button', { class: 'btn pri', onclick: () => openAssignmentForm(null, () => reload()) }, '+ New assignment')] : []));
  if (!Sync.ready()) { m.append(emptyCard('Assignments need cloud mode', 'Sign in to a Mediary outlet so the whole team shares one assignment list.')); return; }
  const host = el('div'); m.append(host); host.append(emptyCard('Loading…'));
  const f = { q: '', status: 'active', who: '' }; let tableBox, workBox, people = [], built = false; const pg = Pager.make('assign', 25);
  async function reload() {
    try { await Work.load(); if (editor && !people.length) people = await Work.people().catch(() => []); } catch (e) { host.replaceChildren(el('div', { class: 'card empty' }, el('h3', {}, 'Could not load assignments'), el('p', { class: 'muted' }, e.message))); return; }
    if (Work.error === 'missing') { host.replaceChildren(missingTableCard()); return; }
    if (!built) build(); draw();
  }
  function build() {
    built = true;
    if (!editor) { tableBox = el('div'); host.replaceChildren(el('div', { id: 'offlinenote' }), tableBox); return; }
    workBox = el('div', { class: 'card', style: 'margin-bottom:16px' }); tableBox = el('div', { class: 'card', style: 'padding:6px 10px' });
    const q = el('input', { placeholder: 'Search assignments…', oninput: e => { f.q = e.target.value.toLowerCase(); drawTable(); } });
    const sel = (opts, key) => el('select', { onchange: e => { f[key] = e.target.value; drawTable(); } }, opts.map(([v, l]) => el('option', { value: v, selected: f[key] === v }, l)));
    host.replaceChildren(el('div', { id: 'offlinenote' }), workBox, el('div', { class: 'toolbar' }, el('div', { class: 'grow' }, q),
      sel([['active', 'Active'], ['all', 'All'], ['late', 'Overdue'], ...Object.entries(A_STATUS).map(([v, l]) => [v, l])], 'status'),
      sel([['', 'Everyone'], ['pool', 'Pitch board'], ...people.map(p => [p.id, p.name])], 'who')), tableBox);
  }
  function draw() { const n = $('#offlinenote'); if (n) n.replaceChildren(Work.error === 'offline' ? el('div', { class: 'banner' }, 'You are offline — showing the last list this browser saved. Changes need a connection.') : ''); editor ? (drawWorkload(), drawTable()) : drawMine(); }

  /* editors: who is carrying what */
  function drawWorkload() {
    const now = Date.now();
    const rows = people.map(p => {
      const mine = Work.list.filter(a => a.assigneeId === p.id), live = mine.filter(a => A_ACTIVE.includes(a.status)), late = mine.filter(isLate);
      const theirs = Stories.list.filter(s => s.authorId === p.id);
      return el('tr', {}, el('td', {}, el('b', {}, p.name), el('span', { class: 'muted small', style: 'text-transform:capitalize' }, '  ' + p.role)), el('td', {}, String(live.length)), el('td', { class: late.length ? 'late' : '' }, String(late.length)),
        el('td', {}, String(theirs.filter(s => s.status === 'pending').length)), el('td', {}, String(theirs.filter(s => s.status === 'published' && (s.publishedMs || s.updatedAt) >= now - 30 * 86400000).length)));
    });
    const pool = Work.list.filter(a => !a.assigneeId && a.status === 'open').length;
    workBox.replaceChildren(el('h3', {}, 'Team workload'), el('p', { class: 'muted small', style: 'margin-top:2px' }, 'Active assignments, overdue ones, stories waiting for your review, and stories published in the last 30 days.' + (pool ? ' ' + pool + ' on the pitch board.' : '')),
      people.length ? el('table', {}, el('thead', {}, el('tr', {}, ['Person', 'Active', 'Overdue', 'In review', 'Published (30 d)'].map(h => el('th', {}, h)))), el('tbody', {}, rows)) : el('p', { class: 'muted' }, 'No team members found.'));
  }
  function drawTable() {
    const t = todayISO();
    const L = pg.apply(Work.list.filter(a => (!f.q || (a.title + ' ' + a.brief + ' ' + a.assigneeName + ' ' + a.category).toLowerCase().includes(f.q))
      && (f.status === 'all' || (f.status === 'active' ? A_ACTIVE.includes(a.status) : f.status === 'late' ? isLate(a) : a.status === f.status))
      && (!f.who || (f.who === 'pool' ? !a.assigneeId : a.assigneeId === f.who)))
      .sort((a, b) => (A_ACTIVE.includes(b.status) ? 1 : 0) - (A_ACTIVE.includes(a.status) ? 1 : 0) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || b.createdMs - a.createdMs), drawTable, JSON.stringify(f));
    if (!L.length) { tableBox.replaceChildren(el('div', { class: 'empty' }, el('h3', {}, Work.list.length ? 'No assignments match' : 'No assignments yet'), el('p', {}, Work.list.length ? 'Try another filter.' : 'Create the first one and your writers will see it straight away.'))); return; }
    const act = async (fn, ok) => { try { await fn(); toast(ok, 's'); await reload(); } catch (e) { toast(isNetErr(e) ? 'You are offline.' : e.message, 'e'); } };
    pg.put(tableBox, el('table', {}, el('thead', {}, el('tr', {}, ['Assignment', 'Writer', 'Deadline', 'Priority', 'Status', 'Story', ''].map(h => el('th', {}, h)))),
      el('tbody', {}, L.map(a => { const di = dueInfo(a), st = a.storyId ? Stories.get(a.storyId) : null;
        return el('tr', {}, el('td', {}, el('b', {}, a.title), el('div', { class: 'muted small' }, [a.category, a.brief ? a.brief.slice(0, 90) + (a.brief.length > 90 ? '…' : '') : ''].filter(Boolean).join(' · ')), a.responseNote ? el('div', { class: 'small', style: 'margin-top:3px' }, '💬 ' + a.responseNote) : null),
          el('td', {}, a.assigneeId ? a.assigneeName || 'Writer' : el('span', { class: 'chip as-pool' }, 'Pitch board')),
          el('td', { class: di.cls }, di.text), el('td', {}, pChip(a.priority)), el('td', {}, aChip(a.status)),
          el('td', {}, a.storyId ? (st ? el('a', { href: '#news/edit/' + st.id }, (st.headline || '(untitled)').slice(0, 36), ' ', statusChip(st.status, st)) : el('span', { class: 'muted small' }, 'Linked')) : el('span', { class: 'muted' }, '—')),
          el('td', { style: 'text-align:right;white-space:nowrap' }, el('button', { class: 'btn sm', onclick: () => openAssignmentForm(a, () => reload()) }, 'Edit'), ' ',
            ['submitted', 'accepted'].includes(a.status) ? el('button', { class: 'btn sm', onclick: () => act(() => Work.respond(a, 'done'), 'Marked done') }, 'Mark done') : null,
            ['done', 'cancelled'].includes(a.status) ? el('button', { class: 'btn sm', onclick: () => act(() => Work.respond(a, 'open'), 'Reopened') }, 'Reopen') : el('button', { class: 'btn sm ghost', onclick: () => act(() => Work.respond(a, 'cancelled'), 'Cancelled') }, 'Cancel'), ' ',
            el('button', { class: 'btn sm danger', onclick: async () => { if (await confirmDialog('Delete this assignment?', 'The story written for it, if any, is not deleted.', 'Delete')) act(() => Rest.del('assignments', 'id', a.id, '&org_id=eq.' + Org.current.id), 'Deleted'); } }, '✕')));
      }))));
  }

  /* writers */
  function drawMine() {
    const me = Perm.myId(), mine = Work.list.filter(a => a.assigneeId === me), active = mine.filter(a => A_ACTIVE.includes(a.status)).sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
    const closed = mine.filter(a => !A_ACTIVE.includes(a.status)), pool = Work.list.filter(a => !a.assigneeId && a.status === 'open');
    const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 's'); await reload(); } catch (e) { toast(isNetErr(e) ? 'You are offline.' : e.message, 'e'); } };
    const card = (a, isPool) => { const di = dueInfo(a), st = a.storyId ? Stories.get(a.storyId) : null;
      const acts = [];
      if (isPool) acts.push(el('button', { class: 'btn pri sm', onclick: () => act(() => Work.respond(a, 'accepted'), 'Claimed — it is yours now') }, 'Claim this'));
      else {
        if (a.status === 'open') acts.push(el('button', { class: 'btn pri sm', onclick: () => act(() => Work.respond(a, 'accepted'), 'Accepted') }, 'Accept'));
        if (['open', 'accepted'].includes(a.status)) acts.push(el('button', { class: 'btn sm ghost', onclick: async () => { const n = await askText('Decline this assignment', 'Tell the editors why, so they can reassign it.', 'e.g. I am travelling that week', 'Decline'); if (n !== null) act(() => Work.respond(a, 'declined', { note: n || 'Declined' }), 'Declined'); } }, 'Decline'));
        if (a.status === 'declined') acts.push(el('button', { class: 'btn sm', onclick: () => act(() => Work.respond(a, 'accepted'), 'Accepted') }, 'Accept after all'));
        if (['accepted', 'open'].includes(a.status) && !a.storyId) acts.push(el('button', { class: 'btn pri sm', onclick: () => App.go('news/edit/new/' + a.id) }, 'Write the story'));
        if (a.storyId && st) acts.push(el('a', { class: 'btn sm' + (a.status === 'accepted' ? ' pri' : ''), href: '#news/edit/' + st.id }, a.status === 'submitted' ? 'View story' : 'Continue story'));
      }
      return el('div', { class: 'card asg' }, el('div', { class: 'row', style: 'justify-content:space-between;gap:10px;align-items:flex-start' }, el('div', {}, el('h3', { style: 'margin:0' }, a.title), el('div', { class: 'muted small' }, [a.category, a.createdByName ? 'from ' + a.createdByName : ''].filter(Boolean).join(' · '))),
        el('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;justify-content:flex-end' }, pChip(a.priority), isPool ? el('span', { class: 'chip as-pool' }, 'Pitch board') : aChip(a.status))),
        a.brief ? el('p', { style: 'white-space:pre-wrap;margin:10px 0' }, a.brief) : null,
        a.editorNote ? el('div', { class: 'callout' }, el('b', {}, 'Editor’s note: '), a.editorNote) : null,
        a.responseNote && a.status === 'declined' ? el('div', { class: 'muted small' }, 'Your reason: ' + a.responseNote) : null,
        a.status === 'submitted' ? el('div', { class: 'muted small' }, 'Your story is with the editors.') : null,
        el('div', { class: 'row', style: 'margin-top:10px;justify-content:space-between;gap:10px;flex-wrap:wrap' }, el('span', { class: 'due ' + di.cls }, '📅 ' + di.text), el('div', { class: 'row', style: 'gap:8px' }, acts))); };
    tableBox.replaceChildren(
      el('h3', { style: 'margin:0 0 10px' }, 'Assigned to you'), active.length ? el('div', { class: 'stack' }, active.map(a => card(a))) : emptyCard('Nothing assigned to you right now', 'When an editor gives you a story it appears here.'),
      el('h3', { style: 'margin:22px 0 10px' }, 'Pitch board'), el('p', { class: 'muted small', style: 'margin:-4px 0 10px' }, 'Stories the editors want covered that nobody owns yet. Claim one to make it yours.'),
      pool.length ? el('div', { class: 'stack' }, pool.map(a => card(a, true))) : emptyCard('The pitch board is empty'),
      closed.length ? el('details', { style: 'margin-top:22px' }, el('summary', { class: 'muted' }, 'Closed (' + closed.length + ')'), el('div', { class: 'stack', style: 'margin-top:10px' }, closed.map(a => card(a)))) : null);
    healLinks(mine);
  }
  /* If a story was submitted while offline, bring its assignment up to date now. */
  let healed = false;
  function healLinks(mine) {
    if (healed || Work.error) return; healed = true;
    const todo = mine.filter(a => a.storyId && A_ACTIVE.includes(a.status)).map(a => [a, Stories.get(a.storyId)]).filter(([a, s]) => { const w = s && Work.statusForStory(s.status); return w && w !== 'done' && w !== a.status; });
    if (!todo.length) return;
    Promise.all(todo.map(([a, s]) => Work.respond(a, Work.statusForStory(s.status), { story: s.id }).catch(() => null))).then(() => drawMine());
  }
  reload();
}

/* ---------- Publication schedule ---------- */
async function viewSchedule(m) {
  const editor = Perm.canEdit(), me = Perm.myId(), t0 = todayISO();
  let ym = t0.slice(0, 7), sel = t0;
  m.append(pageHead('Publication schedule', 'Plan what goes out and when. Planned stories, published stories and assignment deadlines all show on one calendar.', [el('a', { class: 'btn', href: '#news/edit/new' }, '+ New story')]));
  m.append(el('div', { class: 'muted small', style: 'margin:-8px 0 14px' }, 'Mediary does not publish stories by itself at the planned time. The date is your plan: stories that reach their day show as “due to publish” here and on the dashboard, and an editor publishes them.'));
  const calBox = el('div', { class: 'card' }), side = el('div'), dayBox = el('div', { class: 'card', style: 'margin-top:16px' });
  m.append(el('div', { class: 'two' }, el('div', {}, calBox, dayBox), side));
  const mineS = s => editor || !s.authorId || s.authorId === me;
  const live = s => !['published', 'archived'].includes(s.status);
  const dueA = a => A_ACTIVE.includes(a.status) && a.dueDate && (editor || a.assigneeId === me);
  const itemsOn = day => {
    const out = [];
    Stories.list.forEach(s => { if (!mineS(s)) return; if (s.status === 'published') { if ((s.pubDate || '') === day) out.push({ k: 'pub', s }); } else if (live(s) && s.plannedDate === day) out.push({ k: 'plan', s }); });
    Work.list.forEach(a => { if (a.dueDate === day && dueA(a)) out.push({ k: 'due', a }); });
    return out;
  };
  const shift = n => { const [y, mo] = ym.split('-').map(Number), d = new Date(y, mo - 1 + n, 1); ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); drawCal(); };
  function drawCal() {
    const [y, mo] = ym.split('-').map(Number), first = new Date(y, mo - 1, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, mo, 0).getDate(), cells = [];
    for (let i = 0; i < lead; i++) cells.push(null); for (let d = 1; d <= days; d++) cells.push(ym + '-' + String(d).padStart(2, '0')); while (cells.length % 7) cells.push(null);
    calBox.replaceChildren(el('div', { class: 'row', style: 'justify-content:space-between;align-items:center;margin-bottom:10px' }, el('h3', { style: 'margin:0' }, MONTHS[mo - 1] + ' ' + y),
      el('div', { class: 'row', style: 'gap:6px' }, el('button', { class: 'btn sm', 'aria-label': 'Previous month', onclick: () => shift(-1) }, '‹'), el('button', { class: 'btn sm', onclick: () => { ym = t0.slice(0, 7); sel = t0; drawCal(); } }, 'Today'), el('button', { class: 'btn sm', 'aria-label': 'Next month', onclick: () => shift(1) }, '›'))),
      el('div', { class: 'cal' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => el('div', { class: 'calh' }, d)), cells.map(day => {
        if (!day) return el('div', { class: 'calc off' });
        const it = itemsOn(day), cls = 'calc' + (day === t0 ? ' today' : '') + (day === sel ? ' sel' : '');
        return el('button', { type: 'button', class: cls, 'data-day': day, onclick: () => { sel = day; drawCal(); drawDay(); } }, el('span', { class: 'dn' }, String(+day.slice(8))),
          ...it.slice(0, 3).map(x => el('span', { class: 'ci ' + x.k + (x.k === 'due' && isLate(x.a) ? ' late' : '') }, x.k === 'due' ? x.a.title : x.s.headline || '(untitled)')), it.length > 3 ? el('span', { class: 'more' }, '+' + (it.length - 3) + ' more') : null);
      })),
      el('div', { class: 'legend' }, el('span', { class: 'ci plan' }, 'Planned story'), el('span', { class: 'ci pub' }, 'Published'), el('span', { class: 'ci due' }, 'Assignment deadline'), el('span', { class: 'ci due late' }, 'Overdue')));
  }
  function drawDay() {
    const items = itemsOn(sel), cand = Stories.list.filter(s => live(s) && !s.plannedDate && mineS(s) && Perm.canTouch(s)).slice(0, 100);
    const plan = async (s, day) => { try { const c = clone(s); c.plannedDate = day; await Stories.save(c); toast(day ? 'Planned for ' + Dt.short(day) : 'Date removed', 's'); drawAll(); } catch (e) { toast(e.message, 'e'); } };
    const pick = el('select', {}, el('option', { value: '' }, cand.length ? 'Choose a story…' : 'No unscheduled stories'), ...cand.map(s => el('option', { value: s.id }, (s.headline || '(untitled)').slice(0, 70) + ' — ' + (STATUS[s.status] || s.status))));
    dayBox.replaceChildren(el('h3', {}, Dt.weekday(sel) + ' ' + Dt.long(sel)),
      items.length ? el('div', { class: 'stack', style: 'margin-top:8px' }, items.map(x => x.k === 'due'
        ? el('div', { class: 'dayrow' }, el('span', { class: 'ci due' + (isLate(x.a) ? ' late' : '') }, 'Deadline'), el('div', { style: 'flex:1' }, el('b', {}, x.a.title), el('div', { class: 'muted small' }, (x.a.assigneeName || 'Pitch board') + ' · ' + A_STATUS[x.a.status])), el('a', { class: 'btn sm', href: '#assignments' }, 'Open'))
        : el('div', { class: 'dayrow' }, el('span', { class: 'ci ' + x.k }, x.k === 'pub' ? 'Published' : 'Planned'), el('div', { style: 'flex:1' }, el('b', {}, x.s.headline || '(untitled)'), el('div', { class: 'muted small' }, x.s.category + (x.s.authorName ? ' · ' + x.s.authorName : '') + ' · ' + (STATUS[x.s.status] || x.s.status))),
          x.k === 'plan' && Perm.canTouch(x.s) ? el('button', { class: 'btn sm ghost', onclick: () => plan(x.s, '') }, 'Remove date') : null, el('a', { class: 'btn sm', href: '#news/edit/' + x.s.id }, 'Open')))) : el('p', { class: 'muted' }, 'Nothing planned for this day.'),
      el('div', { class: 'row', style: 'margin-top:14px;gap:8px;flex-wrap:wrap' }, el('div', { style: 'flex:1;min-width:200px' }, pick), el('button', { class: 'btn pri', onclick: () => { const s = Stories.get(pick.value); if (!s) { toast('Choose a story first.', 'w'); return; } plan(s, sel); } }, 'Plan for this day')));
  }
  function drawSide() {
    const due = Stories.list.filter(s => mineS(s) && live(s) && s.plannedDate && s.plannedDate <= t0).sort((a, b) => a.plannedDate.localeCompare(b.plannedDate));
    const nodate = Stories.list.filter(s => mineS(s) && live(s) && !s.plannedDate && (editor ? ['approved', 'pending'].includes(s.status) : true)).slice(0, 8);
    const lst = (arr, empty, tag) => arr.length ? el('div', { class: 'stack', style: 'margin-top:8px' }, arr.map(s => el('a', { class: 'sidel', href: '#news/edit/' + s.id }, el('b', {}, s.headline || '(untitled)'), el('span', { class: 'muted small' }, tag(s))))) : el('p', { class: 'muted small', style: 'margin:8px 0 0' }, empty);
    side.replaceChildren(el('div', { class: 'card' }, el('h3', {}, 'Due to publish'), lst(due, 'Nothing has reached its planned day yet.', s => 'Planned ' + Dt.short(s.plannedDate) + ' · ' + (STATUS[s.status] || s.status) + (s.plannedDate < t0 ? ' · late' : ''))),
      el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', {}, editor ? 'Ready but no date' : 'Your stories without a date'), lst(nodate, editor ? 'Every approved or pending story has a date.' : 'All your stories have a date, or there are none yet.', s => STATUS[s.status] || s.status)));
  }
  const drawAll = () => { drawCal(); drawDay(); drawSide(); };
  drawAll();
  if (Sync.ready()) { try { await Work.load(); drawAll(); } catch (e) { /* the calendar still works without assignments */ } }
}

/* ---------- Dashboard: today's desk (editors) ---------- */
function deskCard() {
  const t = todayISO(), box = el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', {}, 'Today’s desk')), grid = el('div', { class: 'desk' }); box.append(grid);
  const tile = (label, n, href, cls) => el('a', { class: 'desk-tile ' + (n && cls ? cls : ''), href }, el('div', { class: 'n' }, String(n)), el('div', { class: 'l' }, label));
  const live = s => !['published', 'archived'].includes(s.status);
  function fill() {
    const tiles = [tile('Due to publish', Stories.list.filter(s => live(s) && s.plannedDate && s.plannedDate <= t).length, '#schedule', 'warn'), tile('Waiting for review', Stories.list.filter(s => s.status === 'pending').length, '#news', 'warn')];
    if (Sync.ready() && !Work.error) {
      const A = Work.list; tiles.push(tile('Overdue assignments', A.filter(isLate).length, '#assignments', 'bad'), tile('Declined — reassign', A.filter(a => a.status === 'declined').length, '#assignments', 'warn'), tile('On the pitch board', A.filter(a => !a.assigneeId && a.status === 'open').length, '#assignments', ''));
    }
    grid.replaceChildren(...tiles);
  }
  fill(); if (Sync.ready()) Work.load().then(fill).catch(() => { });
  return box;
}

/* ---------- Contributor home ---------- */
function viewContributorHome(m) {
  const me = Perm.myId(), mine = Stories.list.filter(s => !s.authorId || s.authorId === me), cnt = st => mine.filter(s => s.status === st).length, t = todayISO();
  const feedback = mine.filter(s => s.status === 'draft' && s.reviewNote), first = (Perm.myName() || '').split(/[ @]/)[0];
  const month = mine.filter(s => s.status === 'published' && (s.publishedMs || s.updatedAt) >= Date.now() - 30 * 86400000).length;
  m.append(pageHead('Welcome' + (first ? ', ' + first : ''), (Org.current ? Org.current.name : '') + ' · your writing desk', [el('a', { class: 'btn pri', href: '#news/edit/new' }, '+ New story')]));
  const asgN = el('div', { class: 'n' }, '…');
  m.append(el('div', { class: 'grid4', style: 'grid-template-columns:repeat(auto-fit,minmax(150px,1fr))' },
    [['Drafts', cnt('draft') - feedback.length, ''], ['Changes requested', feedback.length, feedback.length ? 'red' : ''], ['In review', cnt('pending') + cnt('approved'), ''], ['Published', cnt('published'), ''], ['Published (30 days)', month, '']].map(([l, n, c]) => el('div', { class: 'card stat ' + c }, el('div', { class: 'n' }, String(n)), el('div', { class: 'l' }, l))),
    el('a', { class: 'card stat', href: '#assignments', style: 'text-decoration:none;color:inherit' }, asgN, el('div', { class: 'l' }, 'Active assignments'))));
  const attn = el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', {}, 'Needs your attention')), asg = el('div', { class: 'card' }, el('h3', {}, 'Your assignments'), emptyCard('Loading…'));
  const fbRows = feedback.map(s => el('a', { class: 'sidel', href: '#news/edit/' + s.id }, el('b', {}, s.headline || '(untitled)'), el('span', { class: 'small' }, 'Editor’s note: ' + s.reviewNote)));
  const paintAttn = extra => { const rows = [...fbRows, ...extra]; attn.replaceChildren(el('h3', {}, 'Needs your attention'), rows.length ? el('div', { class: 'stack', style: 'margin-top:8px' }, rows) : el('p', { class: 'muted', style: 'margin:8px 0 0' }, 'Nothing needs your attention. Nice and tidy.')); };
  paintAttn([]);
  const recent = mine.slice(0, 5), recentCard = el('div', { class: 'card' }, el('h3', {}, 'Your recent stories'),
    recent.length ? el('table', {}, el('tbody', {}, recent.map(s => el('tr', { class: 'click', onclick: () => App.go('news/edit/' + s.id) }, el('td', {}, el('b', {}, s.headline || '(untitled)'), el('div', { class: 'muted small' }, s.category + ' · ' + Dt.short(s.pubDate))), el('td', { style: 'text-align:right' }, statusChip(s.status, s)))))) : el('div', { class: 'empty' }, el('p', {}, 'You have not written a story yet.'), el('a', { class: 'btn pri', href: '#news/edit/new' }, 'Write your first story')));
  m.append(attn, el('div', { class: 'two', style: 'margin-top:16px;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr)' }, recentCard, asg));
  if (Sync.ready()) Work.load().then(() => {
    const A = Work.list.filter(a => a.assigneeId === me && A_ACTIVE.includes(a.status)).sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')), pool = Work.list.filter(a => !a.assigneeId && a.status === 'open').length;
    asgN.textContent = Work.error === 'missing' ? '—' : String(A.length);
    asg.replaceChildren(el('h3', {}, 'Your assignments'), Work.error === 'missing' ? el('p', { class: 'muted' }, 'Assignments are not switched on for this outlet yet. Ask the outlet owner.')
      : A.length ? el('div', { class: 'stack', style: 'margin-top:8px' }, A.slice(0, 5).map(a => { const di = dueInfo(a); return el('a', { class: 'sidel', href: '#assignments' }, el('b', {}, a.title), el('span', { class: 'small due ' + di.cls }, di.text + ' · ' + A_STATUS[a.status])); })) : el('p', { class: 'muted', style: 'margin:8px 0 0' }, 'Nothing assigned to you.'),
      el('div', { class: 'row', style: 'margin-top:12px;gap:8px' }, el('a', { class: 'btn sm', href: '#assignments' }, 'All assignments'), pool ? el('a', { class: 'btn sm pri', href: '#assignments' }, pool + ' on the pitch board') : null, el('a', { class: 'btn sm', href: '#schedule' }, 'Schedule')));
    paintAttn(A.filter(a => dueInfo(a).cls === 'late' || dueInfo(a).cls === 'soon' || a.status === 'open').slice(0, 4).map(a => el('a', { class: 'sidel', href: '#assignments' }, el('b', {}, 'Assignment: ' + a.title), el('span', { class: 'small due ' + dueInfo(a).cls }, a.status === 'open' ? 'Waiting for you to accept · ' + dueInfo(a).text : dueInfo(a).text))));
  }).catch(() => { asgN.textContent = '—'; asg.replaceChildren(el('h3', {}, 'Your assignments'), el('p', { class: 'muted' }, 'Could not load assignments right now.')); });
  else { asgN.textContent = '0'; asg.replaceChildren(el('h3', {}, 'Your assignments'), el('p', { class: 'muted' }, 'Sign in to see assignments.')); }
}

/* ---------- Profile ---------- */
async function viewProfile(m) {
  const tok = App.tok;
  m.append(pageHead('My profile', 'How you appear to your team, and your sign-in details.'));
  if (!Cloud.enabled() || !Auth.session) { m.append(emptyCard('Profiles need cloud mode', 'Sign in to Mediary to keep a profile.')); return; }
  try { await Auth.loadProfile(); } catch (e) { /* keep the cached profile when offline */ }
  if (tok !== App.tok) return;
  const P = Auth.session.profile || {}, u = Auth.session.user;
  const name = el('input', { value: P.display_name || u.name || '', maxlength: 80 }), beat = el('input', { value: P.beat || '', maxlength: 80, placeholder: 'e.g. Politics reporter, Sports desk, Photographer' }),
    byl = el('input', { value: P.default_byline || '', maxlength: 80, placeholder: 'e.g. Ada Okafor — fills the byline of your new stories' }), bio = el('textarea', { rows: 5, maxlength: 600, placeholder: 'A few lines about you and what you cover. Your outlet team can read this.' }, P.bio || '');
  const count = el('em', {}, (P.bio || '').length + '/600'); bio.addEventListener('input', () => { count.textContent = bio.value.length + '/600'; });
  const save = el('button', { class: 'btn pri' }, 'Save profile'), note = el('div');
  save.onclick = async () => {
    if (!name.value.trim()) { note.replaceChildren(el('div', { class: 'warnbox' }, 'Your name cannot be empty.')); return; }
    save.disabled = true;
    const full = { display_name: name.value.trim(), beat: beat.value.trim() || null, default_byline: byl.value.trim() || null, bio: bio.value.trim() || null };
    try {
      let partial = false;
      try { await Rest.patch('profiles', 'id', u.id, full); }
      catch (e) { if (isNetErr(e) || !/column|schema cache|PGRST204|42703|permission/i.test(e.message + JSON.stringify(e.body || ''))) throw e; await Rest.patch('profiles', 'id', u.id, { display_name: full.display_name }); partial = true; }
      Object.assign(Auth.session.profile = Auth.session.profile || {}, partial ? { display_name: full.display_name } : full); Auth.persist(); renderSyncBadge();
      note.replaceChildren(partial ? el('div', { class: 'warnbox' }, 'Your name was saved. The other fields need the 1.9.0 database update (supabase/migrate-1.8-to-1.9.sql).') : el('div', { class: 'okbox' }, '✓ Profile saved.'));
    } catch (e) { note.replaceChildren(el('div', { class: 'warnbox' }, isNetErr(e) ? 'You are offline. Try again when you are connected.' : e.message)); }
    save.disabled = false;
  };
  const pw1 = el('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password (8+ characters)' }), pw2 = el('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Repeat new password' }), pwNote = el('div'), pwBtn = el('button', { class: 'btn' }, 'Change password');
  pwBtn.onclick = async () => {
    if (pw1.value.length < 8) { pwNote.replaceChildren(el('div', { class: 'warnbox' }, 'Use at least 8 characters.')); return; } if (pw1.value !== pw2.value) { pwNote.replaceChildren(el('div', { class: 'warnbox' }, 'The two passwords do not match.')); return; }
    pwBtn.disabled = true; try { await Auth.updatePassword(pw1.value); pw1.value = pw2.value = ''; pwNote.replaceChildren(el('div', { class: 'okbox' }, '✓ Password changed.')); } catch (e) { pwNote.replaceChildren(el('div', { class: 'warnbox' }, isNetErr(e) ? 'You are offline.' : e.message)); } pwBtn.disabled = false;
  };
  const me = Perm.myId(), mine = Stories.list.filter(s => s.authorId === me), act = el('div', { class: 'muted' }, 'Loading…');
  const statLine = () => { const done = Work.list.filter(a => a.assigneeId === me && a.status === 'done').length; act.replaceChildren(el('div', { class: 'row', style: 'gap:22px;flex-wrap:wrap' }, [['Stories written', mine.length], ['Published', mine.filter(s => s.status === 'published').length], ['In review', mine.filter(s => ['pending', 'approved'].includes(s.status)).length], ['Assignments completed', done]].map(([l, n]) => el('div', {}, el('div', { style: 'font:800 30px "Barlow Condensed",sans-serif' }, String(n)), el('div', { class: 'muted small' }, l))))); };
  statLine(); if (Sync.ready()) Work.load().then(statLine).catch(() => { });
  m.append(el('div', { class: 'two', style: 'grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)' },
    el('div', { class: 'card' }, el('h3', {}, 'Your details'), note, field('Name', name, 'shown to your team'), field('Email', el('input', { value: u.email || '', disabled: true }), 'sign-in address — cannot be changed here'),
      field('Beat or role', beat, 'optional'), field('Default byline', byl, 'optional'), field('About you', bio, 'optional', null), el('div', { class: 'row', style: 'justify-content:space-between;align-items:center' }, count, save)),
    el('div', {}, el('div', { class: 'card' }, el('h3', {}, 'In ' + (Org.current ? Org.current.name : 'this outlet')), el('p', { class: 'muted', style: 'margin:4px 0 12px;text-transform:capitalize' }, 'Role: ' + Perm.role()), act),
      el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', {}, 'Change password'), pwNote, field('New password', pw1), field('Repeat it', pw2), pwBtn), birthdayCard(), yourDataCard())));
}
