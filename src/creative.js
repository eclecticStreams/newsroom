/* ---------- Studio drafts and outlet templates (1.25.0) ----------
   A draft is work in progress that saves itself. A template is a saved starting point: using it COPIES it,
   so editing or archiving a template never changes work already made from it. Items are kept in this browser
   (kv 'item:<id>') and synced to the creative_items table. */
const Creative = {
  list: [],
  me: () => (typeof Auth !== 'undefined' && Auth.session ? Auth.session.user.id : null),
  async load() { this.list = (await DB.all('kv')).filter(r => String(r.key).startsWith('item:')).map(r => r.value); this.sort(); return this.list; },
  sort() { this.list.sort((a, b) => b.updatedAt - a.updatedAt); },
  get(id) { return this.list.find(i => i.id === id); },
  kindOf: i => (i.record && i.record.kind) || 'studio',
  of(type, archived, kind) { return this.list.filter(i => i.type === type && (i.status === 'archived') === !!archived && this.kindOf(i) === (kind || 'studio')); },
  dataKey: i => ({ meme: 'scene', social: 'post', video: 'video' })[Creative.kindOf(i)] || 'cfg',
  mine: i => !i.createdBy || i.createdBy === Creative.me(),
  canChange: i => Creative.mine(i) || Perm.isOwner() || (i.type === 'template' && i.shared),
  canDelete: i => Creative.mine(i) || Perm.isOwner(),
  blank(type, name, record) {
    return { id: uid(type === 'template' ? 'tpl' : 'drf'), type, name, category: '', shared: type === 'template', status: 'active', version: 1, record, thumb: '', createdBy: Creative.me(), createdAt: Date.now(), updatedAt: Date.now() };
  },
  async store(item) { await DB.put('kv', { key: 'item:' + item.id, value: item }); const i = this.list.findIndex(x => x.id === item.id); if (i >= 0) this.list[i] = item; else this.list.push(item); this.sort(); },
  async save(item) { item.updatedAt = Math.max(Date.now(), (item.updatedAt || 0) + 1); await this.store(item); Sync.schedule(); return item; },
  async drop(id) { await DB.del('kv', 'item:' + id); this.list = this.list.filter(x => x.id !== id); },
  async remove(item) { await this.drop(item.id); if (item.rev) await Sync.queueDelete('creative_items', item.id); },
  /* A new template version keeps the one it replaces, so it can be brought back. */
  async newVersion(item, cfg, thumb) {
    const key = this.dataKey(item);
    item.record.history = (item.record.history || []).concat([{ version: item.version, [key]: item.record[key], at: item.updatedAt }]);
    item.record[key] = cfg; if (thumb) item.thumb = thumb; item.version += 1; return this.save(item);
  },
  async duplicate(item, type) {
    const record = clone(item.record); delete record.history;
    const copy = this.blank(type || item.type, item.name + ' (copy)', record);
    copy.category = item.category; copy.thumb = item.thumb; if (copy.type === 'template') copy.shared = false;
    return this.save(copy);
  }
};
/* What a template remembers from a design: everything except the date it was made. */
function templateCfg(cfg) { const c = clone(cfg); delete c.dateISO; return c; }

/* Name, category and who can use it. Resolves to null when cancelled. */
function templateDetails(title, start, kind) {
  return new Promise(res => {
    const ov = el('div', { class: 'modal-ov' }), done = v => { ov.remove(); res(v); };
    const name = el('input', { value: start.name || '', maxlength: 80, 'aria-label': 'Template name' });
    const cats = [...new Set(Creative.list.filter(i => i.type === 'template' && i.category && Creative.kindOf(i) === (kind || 'studio')).map(i => i.category))].sort();
    const cat = el('input', { value: start.category || '', maxlength: 40, list: 'tplcats', placeholder: 'e.g. Campus news', 'aria-label': 'Category' });
    const shared = el('input', { type: 'checkbox', checked: start.shared !== false });
    const err = el('div', { class: 'warnbox', style: 'display:none;margin-bottom:10px' });
    ov.append(el('div', { class: 'modal' }, el('h3', {}, title), field('Name', name), field('Category (optional)', cat), el('datalist', { id: 'tplcats' }, cats.map(c => el('option', { value: c }))),
      el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:14px' }, shared, 'Share with the team (owners and editors)'), err,
      el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), el('button', { class: 'btn pri', onclick: () => {
        if (!name.value.trim()) { err.textContent = 'Give the template a name.'; err.style.display = ''; return; }
        done({ name: name.value.trim(), category: cat.value.trim(), shared: shared.checked });
      } }, 'Save'))));
    document.body.append(ov); name.focus();
  });
}

function studioTabs(on) {
  const n = Creative.of('project').length;
  return el('nav', { class: 'subtabs', 'aria-label': 'Studio sections' }, [['', 'Templates'], ['saved', 'Our templates'], ['drafts', 'Drafts' + (n ? ' (' + n + ')' : '')]].map(([id, label]) => el('a', { href: '#studio' + (id ? '/' + id : ''), class: on === id ? 'on' : '' }, label)));
}

const CreativeFilter = { category: '', archived: false };
function viewCreative(m, type, kind) {
  const isT = type === 'template', meme = kind === 'meme', base = meme ? '#meme' : '#studio';
  m.append(pageHead(meme ? 'Meme Studio' : 'Graphic Studio', isT ? 'Starting points your outlet has saved. Using one makes a copy, so later changes to it never alter work already made.' : 'Work in progress. It saves as you type.', [el('a', { class: 'btn', href: '#brand' }, 'Brand Kit')]), meme ? memeTabs(isT ? 'saved' : 'drafts') : studioTabs(isT ? 'saved' : 'drafts'));
  const host = el('div'), bar = el('div', { class: 'row', style: 'gap:12px;margin-bottom:14px;align-items:center;flex-wrap:wrap' }); m.append(bar, host);
  function paint() {
    const all = Creative.of(type, CreativeFilter.archived, kind), cats = [...new Set(all.map(i => i.category).filter(Boolean))].sort();
    if (!cats.includes(CreativeFilter.category)) CreativeFilter.category = '';
    const L = all.filter(i => !isT || !CreativeFilter.category || i.category === CreativeFilter.category);
    bar.replaceChildren(...[
      isT && cats.length ? el('select', { 'aria-label': 'Category', style: 'width:auto', onchange: e => { CreativeFilter.category = e.target.value; paint(); } }, el('option', { value: '' }, 'All categories'), cats.map(c => el('option', { value: c, selected: c === CreativeFilter.category }, c))) : null,
      el('label', { style: 'display:flex;gap:8px;align-items:center' }, el('input', { type: 'checkbox', checked: CreativeFilter.archived, onchange: e => { CreativeFilter.archived = e.target.checked; paint(); } }), 'Show archived')
    ].filter(Boolean));
    if (!L.length) {
      host.replaceChildren(el('div', { class: 'card empty' }, el('h3', {}, CreativeFilter.archived ? 'Nothing archived' : isT ? 'No saved templates yet' : 'No drafts'),
        CreativeFilter.archived ? null : el('p', { class: 'muted' }, isT ? (meme ? 'Open any meme and choose “Save as template”.' : 'Open any design and choose “Save as template”.') : (meme ? 'Memes you start appear here.' : 'Designs you start in the Studio appear here.')),
        CreativeFilter.archived ? null : el('a', { class: 'btn pri', href: base }, meme ? 'Browse layouts' : 'Browse templates')));
      return;
    }
    host.replaceChildren(el('div', { class: 'citems' }, L.map(card)));
  }
  const act = async fn => { try { await fn(); } catch (e) { toast(e.message, 'e'); } paint(); };
  function card(i) {
    const open = base + (isT ? '/use/' : '/draft/') + i.id, can = Creative.canChange(i), archived = i.status === 'archived';
    const btn = (label, on, cls) => el('button', { class: 'btn sm ' + (cls || 'ghost'), onclick: on }, label);
    return el('article', { class: 'citem', 'data-kind': kind || 'studio' },
      el('a', { href: open, class: 'citem-img', 'aria-label': (isT ? 'Use ' : 'Open ') + i.name }, i.thumb ? el('img', { src: i.thumb, alt: '' }) : el('span', { class: 'muted small' }, 'No preview')),
      el('b', { class: 'citem-name' }, i.name),
      el('div', { class: 'muted small' }, [i.category, isT ? 'version ' + i.version : null, isT ? (i.shared ? 'Team' : 'Me and the owner') : null, new Date(i.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')),
      el('div', { class: 'row', style: 'gap:4px;flex-wrap:wrap;margin-top:8px' }, [
        el('a', { class: 'btn sm pri', href: open }, isT ? 'Use' : 'Continue'),
        isT && can ? el('a', { class: 'btn sm', href: base + '/template/' + i.id }, 'Edit design') : null,
        isT && can ? btn('Details', () => act(async () => { const d = await templateDetails('Template details', i, kind); if (d) { Object.assign(i, d); await Creative.save(i); } })) : null,
        btn('Duplicate', () => act(() => Creative.duplicate(i))),
        isT && can && (i.record.history || []).length ? btn('Versions', () => versions(i)) : null,
        can ? btn(archived ? 'Restore' : 'Archive', () => act(async () => { i.status = archived ? 'active' : 'archived'; await Creative.save(i); })) : null,
        (!isT || archived) && Creative.canDelete(i) ? btn('Delete', () => act(async () => { if (await confirmDialog('Delete ' + i.name + '?', 'This cannot be undone. Graphics already made from it are kept.', 'Delete')) await Creative.remove(i); })) : null
      ].filter(Boolean)));
  }
  function versions(i) {
    const ov = el('div', { class: 'modal-ov' });
    ov.append(el('div', { class: 'modal' }, el('h3', {}, 'Earlier versions of ' + i.name), el('p', { class: 'muted small' }, 'Bringing one back saves it as a new version. Nothing is lost.'),
      (i.record.history || []).slice().reverse().map(h => el('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:8px' }, el('span', {}, `Version ${h.version} · ${new Date(h.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`),
        el('button', { class: 'btn sm', onclick: () => act(async () => { ov.remove(); const thumb = meme ? await memeThumb(h.scene, Brand.current) : await makeThumb('studio', Object.assign({ dateISO: todayISO() }, h.cfg), Brand.current); await Creative.newVersion(i, clone(meme ? h.scene : h.cfg), thumb); toast('Version ' + h.version + ' brought back', 's'); }) }, 'Bring back'))),
      el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: () => ov.remove() }, 'Close'))));
    document.body.append(ov);
  }
  paint();
}
