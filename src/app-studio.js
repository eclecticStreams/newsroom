/* Mediary — Graphic Studio (1.5.0): template gallery and editor. */

const Studio = { sizeId: 'portrait', family: '', layout: '', tone: '', story: null };
function studioLayoutOptions(cur, family) {
  return STUDIO_FAMILIES.filter(f => !family || f.id === family).map(f => el('optgroup', { label: f.name }, studioLayoutList(f.id, cur).map(l => el('option', { value: l.key, selected: l.key === cur }, l.name))));
}
const studioDefaultLabel = key => (STUDIO.layouts[key] && STUDIO.layouts[key].defaults.label) || (Brand.current.labelIndividual || 'NEWS');
const studioSizeLabel = id => { const z = STUDIO_SIZES[id] || STUDIO_SIZES.portrait; return z.name + ' ' + z.ratio; };
function studioTitle(cfg) { return (cfg.headline || cfg.person || cfg.quote || 'Studio graphic').slice(0, 90); }

function studioSegSizes(cur, onPick, list) {
  const wrap = el('div', { class: 'seg' }); list = list || STUDIO_SIZE_LIST;
  const paint = c => wrap.replaceChildren(...list.map(id => { const z = STUDIO_SIZES[id]; return el('button', { type: 'button', class: 'segb' + (id === c ? ' on' : ''), title: z.use + ' · ' + z.w + '×' + z.h, onclick: () => { paint(id); onPick(id); } }, el('b', {}, z.name), el('span', {}, z.ratio)); }));
  paint(cur); return wrap;
}

/* ---------- gallery ---------- */
function viewStudio(m, args) {
  const [mode, id] = args;
  if (mode === 'new') return studioEditor(m, { templateId: id });
  if (mode === 'graphic') return studioEditor(m, { graphicId: id });
  if (mode === 'draft') return studioEditor(m, { draftId: id });
  if (mode === 'use') return studioEditor(m, { useId: id });
  if (mode === 'template') return studioEditor(m, { editId: id });
  if (mode === 'saved') return viewCreative(m, 'template');
  if (mode === 'drafts') return viewCreative(m, 'project');
  if (mode === 'story') { Studio.story = id; }
  const story = Studio.story ? Stories.get(Studio.story) : null;
  m.append(pageHead('Graphic Studio', 'Pick a template, then adapt it to any size. Every template uses your Brand Kit.', [el('a', { class: 'btn', href: '#brand' }, 'Brand Kit')]), studioTabs(''));
  const ctl = el('div', { class: 'card studio-bar' });
  const fam = el('select', { onchange: e => { Studio.family = e.target.value; Studio.layout = ''; route(); } }, el('option', { value: '' }, 'All families'), STUDIO_FAMILIES.filter(f => Ent.familyOk(f.id)).map(f => el('option', { value: f.id, selected: Studio.family === f.id }, f.name)));
  const lay = el('select', { onchange: e => { Studio.layout = e.target.value; paint(); } }, el('option', { value: '' }, 'All layouts (' + studioLayoutList(Studio.family).length + ')'), studioLayoutOptions(Studio.layout, Studio.family));
  const ton = el('select', { onchange: e => { Studio.tone = e.target.value; paint(); } }, el('option', { value: '' }, 'All tones'), studioTonesAllowed().map(t => el('option', { value: t.id, selected: Studio.tone === t.id }, t.name)));
  const sto = el('select', { onchange: e => { Studio.story = e.target.value || null; route(); } }, el('option', { value: '' }, 'Sample text'), Stories.list.slice(0, 80).map(s => el('option', { value: s.id, selected: Studio.story === s.id }, (s.headline || '(untitled)').slice(0, 60))));
  ctl.append(el('div', { class: 'row', style: 'gap:14px;flex-wrap:wrap;align-items:end' }, el('div', {}, el('div', { class: 'muted small', style: 'margin-bottom:5px' }, 'Size'), studioSegSizes(Studio.sizeId, v => { Studio.sizeId = v; paint(); })),
    el('div', {}, el('div', { class: 'muted small', style: 'margin-bottom:5px' }, 'Family'), fam), el('div', {}, el('div', { class: 'muted small', style: 'margin-bottom:5px' }, 'Layout'), lay), el('div', {}, el('div', { class: 'muted small', style: 'margin-bottom:5px' }, 'Tone'), ton), el('div', {}, el('div', { class: 'muted small', style: 'margin-bottom:5px' }, 'Preview with story'), sto)));
  const count = el('p', { class: 'muted small', style: 'margin:0 0 12px' });
  const grid = el('div', { class: 'stg' }); m.append(ctl, count, grid);
  let seq = 0, io = null;
  const B = () => Brand.current;
  const content = () => story ? { headline: story.headline, summary: story.summary, byline: story.byline || '', label: B().labelIndividual || (story.category || 'News').toUpperCase(), photo: story.photo ? { src: story.photo, zoom: 1, x: 0, y: 0 } : undefined } : {};
  function paint() {
    const my = ++seq; if (io) io.disconnect();
    const L = STUDIO.templates.filter(t => Ent.templateVisible(t.id) && (!Studio.family || t.family === Studio.family) && (!Studio.layout || t.layout === Studio.layout) && (!Studio.tone || t.tone === Studio.tone));
    count.textContent = L.length + ' template' + (L.length === 1 ? '' : 's') + ' · ' + studioSizeLabel(Studio.sizeId) + ' (' + STUDIO_SIZES[Studio.sizeId].w + '×' + STUDIO_SIZES[Studio.sizeId].h + ') · documents such as press releases and memos always show at A4';
    const z = STUDIO_SIZES[Studio.sizeId]; let busy = Promise.resolve();
    io = new IntersectionObserver(es => es.forEach(en => { if (!en.isIntersecting) return; io.unobserve(en.target); const cv = en.target, t = studioTemplate(cv.dataset.t), sid = studioSizeFor(t, Studio.sizeId);
      busy = busy.then(async () => { if (my !== seq || !cv.isConnected) return; try { await studioThumb(cv, t.id, sid, B(), content(), 360); cv.classList.add('ready'); } catch (e) { console.error(e); } }); }), { rootMargin: '300px' });
    grid.replaceChildren(...L.map(t => { const zt = STUDIO_SIZES[studioSizeFor(t, Studio.sizeId)], cv = el('canvas', { 'data-t': t.id, style: 'aspect-ratio:' + zt.w + '/' + zt.h }); io.observe(cv);
      const lk = !Ent.templateOk(t.id);
      return el('a', Object.assign({ class: 'tcard' + (lk ? ' locked' : ''), href: lk ? '#plan' : '#studio/new/' + t.id, title: lk ? 'Not included in your plan' : t.blurb }, lk ? { onclick: e => { e.preventDefault(); Ent.upsellTemplate(STUDIO.layouts[t.layout].name); } } : {}), lk ? el('span', { class: 'lockchip' }, '🔒 Plan') : null, cv, el('div', { class: 'tn' }, el('b', {}, STUDIO.layouts[t.layout].name), el('span', {}, (t.sizes ? STUDIO_SIZES[t.sizes[0]].name + ' · ' : '') + STUDIO_TONES.find(x => x.id === t.tone).name))); }));
  }
  paint(); App.cleanup = () => { seq++; if (io) io.disconnect(); };
}

/* ---------- editor ---------- */
function studioEditor(m, o) {
  let gr = null, cfg, snapshot = null, useSnap = false, st = null, draft = null, editing = null;
  const itemId = o.draftId || o.useId || o.editId;
  if (itemId) {
    const it = Creative.get(itemId);
    if (!it || (o.draftId ? it.type !== 'project' : it.type !== 'template') || (o.editId && !Creative.canChange(it))) { m.append(el('div', { class: 'card empty' }, el('h3', {}, o.draftId ? 'Draft not found' : 'Template not found'), el('a', { class: 'btn', href: '#studio' }, 'Back to Studio'))); return; }
    cfg = clone(it.record.cfg); if (!Ent.templateOk(cfg.templateId)) { toast('That template is not available for this outlet.', 'w'); App.go('studio'); return; }
    if (!o.draftId || !cfg.dateISO) cfg.dateISO = todayISO();
    if (!cfg.photo) cfg.photo = { src: null, zoom: 1, x: 0, y: 0 };
    if (o.draftId) { draft = it; st = it.record.storyId ? Stories.get(it.record.storyId) : null; if (it.record.brand) { snapshot = it.record.brand; useSnap = true; } }
    if (o.editId) editing = it;
  } else if (o.graphicId) {
    gr = Graphics.get(o.graphicId); if (!gr || gr.kind !== 'studio') { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Graphic not found'), el('a', { class: 'btn', href: '#library' }, 'Back to library'))); return; }
    cfg = clone(gr.cfg); snapshot = gr.brand; useSnap = true; st = gr.storyId ? Stories.get(gr.storyId) : null;
  } else {
    if (!Ent.templateOk(o.templateId)) { toast('That template is not available for this outlet.', 'w'); App.go('studio'); return; }
    const t = studioTemplate(o.templateId); st = Studio.story ? Stories.get(Studio.story) : null; const B = Brand.current;
    cfg = { templateId: t.id, sizeId: studioSizeFor(t, Studio.sizeId), headline: st ? st.headline : '', summary: st ? st.summary : '', quote: '', person: '', role: '', dates: '', teamA: '', teamB: '', scoreA: '', scoreB: '', status: (STUDIO.layouts[t.layout].sample || {}).status || '', venue: '', figure: '', figureLabel: '', change: '', when: '', cta: (STUDIO.layouts[t.layout].sample || {}).cta || '', contact: '', rows: (STUDIO.layouts[t.layout].sample || {}).rows || '', label: studioDefaultLabel(t.layout) === 'NEWS' || !STUDIO.layouts[t.layout].defaults.label ? (st ? (B.labelIndividual || (st.category || 'News').toUpperCase()) : (B.labelIndividual || 'NEWS')) : STUDIO.layouts[t.layout].defaults.label, dateISO: st && st.pubDate || todayISO(),
      byline: st ? st.byline || '' : '', showByline: !!(st && st.byline), url: st ? storyLink(st) : '', qr: true, showHandle: true, photo: { src: st ? st.photo || null : null, zoom: 1, x: 0, y: 0 } };
  }
  let dirty = !gr, savedOnce = false, busy = false, token = 0;
  const baseBrand = () => (useSnap && snapshot ? snapshot : Brand.current);
  const effBrand = () => { const b = Brand.merge(baseBrand(), {}); b.studioScale = Brand.current.studioScale; b.exportFormat = Brand.current.exportFormat; return b; };
  m.append(pageHead(editing ? 'Editing template: ' + editing.name : 'Studio editor', studioTemplate(cfg.templateId).name + ' · ' + studioSizeLabel(cfg.sizeId), [el('a', { class: 'btn', href: gr ? '#library' : editing ? '#studio/saved' : draft ? '#studio/drafts' : '#studio' }, '← Back')]));
  const canvas = el('canvas'), warnHost = el('div'), info = el('div', { class: 'muted small', style: 'margin-top:8px' });
  const hdr = m.querySelector('.head h1'), sub = m.querySelector('.head p');
  async function refresh() {
    const my = ++token, eff = effBrand();
    try { const prep = await prepare('studio', cfg, eff); if (my !== token) return; const z = sizeOf('studio', cfg); lastWarn = drawPrepared(canvas, prep, Math.min(1, 760 / z.w)); warnHost.replaceChildren(warningsBox(lastWarn)); }
    catch (e) { console.error(e); warnHost.replaceChildren(el('div', { class: 'warnbox' }, 'Preview failed: ' + e.message)); }
    const z = sizeOf('studio', cfg), s = exportScale('studio', eff); info.textContent = `Export size: ${Math.round(z.w * s)} × ${Math.round(z.h * s)} px · ${STUDIO_SIZES[cfg.sizeId].use}`;
    if (sub) sub.textContent = studioTemplate(cfg.templateId).name + ' · ' + studioSizeLabel(cfg.sizeId);
  }
  let lastWarn = [];
  const sched = debounce(refresh, 50), touch = () => { dirty = true; sched(); keep(); };

  /* Drafts save themselves. Editing a template does not: it is saved on purpose, as a new version. */
  let timer = null, pending = false, chain = Promise.resolve();
  const draftName = () => (cfg.headline || cfg.person || cfg.quote || studioTemplate(cfg.templateId).name).slice(0, 80);
  function keep() { if (editing) return; pending = true; clearTimeout(timer); timer = setTimeout(flush, 800); }
  function flush() {
    clearTimeout(timer); if (!pending) return chain; pending = false;
    const snap = clone(cfg), brand = useSnap && snapshot ? snapshot : null, outlet = Org.current && Org.current.id, storyId = st ? st.id : null;
    chain = chain.then(async () => {
      if (!Org.current || Org.current.id !== outlet) return; // the outlet changed: never write one outlet's work into another
      const fresh = !draft; if (fresh) draft = Creative.blank('project', '', { cfg: snap });
      draft.name = draftName(); draft.record = Object.assign({ cfg: snap }, brand ? { brand } : {}, storyId ? { storyId } : {});
      try { draft.thumb = await makeThumb('studio', snap, effBrand()); } catch (e) { }
      await Creative.save(draft);
      if (fresh && location.hash.startsWith('#studio/') && canvas.isConnected) history.replaceState(null, '', location.pathname + location.search + '#studio/draft/' + draft.id);
      savedNote.textContent = 'Draft saved';
    }).catch(e => { pending = true; savedNote.textContent = 'Draft not saved: ' + e.message; });
    return chain;
  }
  const savedNote = el('div', { class: 'muted small', 'aria-live': 'polite', 'data-draftnote': '1' });

  /* template: layout + tone chosen separately */
  const tpl = studioTemplate(cfg.templateId);
  const layoutSel = el('select', { onchange: e => { const old = studioTemplate(cfg.templateId).layout, nl = e.target.value; if (!cfg.label || cfg.label === studioDefaultLabel(old)) cfg.label = studioDefaultLabel(nl); if (!(cfg.rows || '').trim()) cfg.rows = (STUDIO.layouts[nl].sample || {}).rows || ''; cfg.templateId = nl + '-' + studioTemplate(cfg.templateId).tone; cfg.sizeId = studioSizeFor(studioTemplate(cfg.templateId), cfg.sizeId); paintSize(); paintTone(); paintFields(); touch(); } }, studioLayoutOptions(tpl.layout));
  const toneBox = el('div', { class: 'tones' }), sizeBox = el('div');
  function paintSize() {
    const t = studioTemplate(cfg.templateId), L = studioSizesOf(t); cfg.sizeId = studioSizeFor(t, cfg.sizeId);
    sizeBox.replaceChildren(L.length > 1 ? studioSegSizes(cfg.sizeId, v => { cfg.sizeId = v; touch(); }, L) : el('div', { class: 'muted small' }, el('b', {}, STUDIO_SIZES[L[0]].name + ' · ' + STUDIO_SIZES[L[0]].ratio), ' — the standard format for this kind of document. Other sizes are not offered.'));
    if (typeof paintActions === 'function') paintActions();
  }
  const isDoc = () => !!STUDIO_SIZES[cfg.sizeId].doc;
  function paintTone() { const cur = studioTemplate(cfg.templateId).tone; toneBox.replaceChildren(...studioTonesAllowed(cur).map(t => el('button', { type: 'button', class: 'toneb' + (t.id === cur ? ' on' : ''), title: t.blurb, onclick: () => { cfg.templateId = studioTemplate(cfg.templateId).layout + '-' + t.id; paintTone(); touch(); } }, el('i', { style: 'background:' + studioPalette({ c: Brand.current.colors }, t.id).bg }), t.name))); }
  paintTone(); let paintActions = null; paintSize();
  const tplCard = el('div', { class: 'card' }, el('h3', {}, 'Template'), field('Layout', layoutSel, studioLayoutList().length + ' layouts'), el('div', { class: 'f' }, el('span', {}, 'Tone'), toneBox),
    el('div', { class: 'f' }, el('span', {}, 'Size'), sizeBox));

  const fieldCard = el('div', { class: 'card' }, el('h3', {}, 'Content'), el('p', { class: 'muted small', style: 'margin:-6px 0 12px' }, 'Edits here only change this graphic — the story stays untouched.'));
  if (!gr) fieldCard.append(field('Fill from a story', el('select', { onchange: e => { const s = Stories.get(e.target.value); if (!s) return; st = s; Object.assign(cfg, { headline: s.headline, summary: s.summary, dateISO: s.pubDate || cfg.dateISO, byline: s.byline || '', showByline: !!s.byline, url: storyLink(s), label: Brand.current.labelIndividual || (s.category || 'News').toUpperCase() }); Object.assign(cfg.photo, { src: s.photo || null, zoom: 1, x: 0, y: 0 }); paintFields(); touch(); } },
    el('option', { value: '' }, 'Choose a story…'), Stories.list.slice(0, 80).map(s => el('option', { value: s.id }, (s.headline || '(untitled)').slice(0, 60))))));
    const fieldsHost = el('div');
  function paintFields() {
    const use = studioTemplate(cfg.templateId).uses, order = ['headline', 'person', 'role', 'quote', 'teamA', 'scoreA', 'teamB', 'scoreB', 'status', 'venue', 'figure', 'figureLabel', 'change', 'when', 'rows', 'summary', 'dates', 'cta', 'contact', 'label', 'dateISO', 'byline'];
    fieldsHost.replaceChildren(...order.filter(k => use.includes(k)).map(k => { const f = Object.assign({}, STUDIO_FIELDS[k], (studioTemplate(cfg.templateId).labels || {})[k]);
      const inp = f.type === 'textarea' ? el('textarea', { rows: f.rows, 'data-f': k, oninput: e => { cfg[k] = e.target.value; touch(); } }, cfg[k] || '') : el('input', { type: f.type, 'data-f': k, value: cfg[k] || '', oninput: e => { cfg[k] = e.target.value; if (k === 'byline' && cfg.byline) cfg.showByline = true; touch(); } });
      return field(f.label + (k === 'headline' && use.includes('person') && !use.includes('quote') ? '' : ''), inp, f.hint); }));
  }
  paintFields(); fieldCard.append(fieldsHost);
  const urlIn = el('input', { value: cfg.url || '', placeholder: 'Defaults to Brand Kit QR destination', 'data-f': 'url', oninput: e => { cfg.url = e.target.value.trim(); touch(); } });
  const chk = (label, key, def) => el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, el('input', { type: 'checkbox', checked: cfg[key] == null ? def : !!cfg[key], onchange: e => { cfg[key] = e.target.checked; touch(); } }), label);
  fieldCard.append(field('QR / link', urlIn), chk('Show QR code', 'qr', true), chk('Show handle / website', 'showHandle', true), chk('Show byline', 'showByline', false));
  /* Branding for this design only: kept in cfg.brandOv, the permanent Brand Kit is never changed. */
  const brandCard = el('details', { class: 'card', 'data-brandov': '1', open: cfg.brandOv && Object.keys(cfg.brandOv).length ? true : null }, el('summary', {}, 'Branding for this design'), el('div', { style: 'margin-top:10px' }));
  function paintBrandOv() {
    const b = baseBrand(), ov = cfg.brandOv || {};
    const set = (k, v) => { const o = Object.assign({}, cfg.brandOv); if (v === undefined) delete o[k]; else o[k] = v; cfg.brandOv = o; touch(); };
    const pick = (label, value, options, on) => field(label, el('select', { 'aria-label': label, onchange: e => on(e.target.value) }, options.map(([v, l]) => el('option', { value: v, selected: v === value }, l))));
    const logos = [['', 'As in Brand Kit']].concat(b.logoPrimary ? [['primary', 'Primary logo']] : [], b.logoAlt ? [['alt', 'Alternative logo']] : [], b.brandIcon ? [['icon', 'Square logo']] : []);
    const saved = Object.keys(PROFILE_NAMES).filter(k => (b.handles || {})[k]).map(k => [b.handles[k], `${PROFILE_NAMES[k]}: ${b.handles[k]}`]);
    const handleIn = el('input', { value: ov.handle || '', placeholder: b.handle || pretty(b.siteUrl) || 'e.g. @youroutlet', 'aria-label': 'Handle shown', oninput: e => set('handle', e.target.value || undefined) });
    const colour = (label, value, on) => field(label, el('input', { type: 'color', value, 'aria-label': label, oninput: e => on(e.target.value) }));
    const wm = ov.watermark ? (ov.watermark.on ? 'on' : 'off') : '';
    brandCard.lastChild.replaceChildren(...[
      logos.length > 1 ? pick('Logo', ov.logoChoice || '', logos, v => set('logoChoice', v || undefined)) : null,
      field('Handle shown', handleIn),
      saved.length ? pick('Use a saved handle', saved.some(o => o[0] === ov.handle) ? ov.handle : '', [['', 'Choose…']].concat(saved), v => { if (v) { handleIn.value = v; set('handle', v); } }) : null,
      el('div', { class: 'cols2' }, colour('Primary colour', (ov.colors && ov.colors.primary) || b.colors.primary, v => set('colors', { primary: v })),
        colour('QR colour', (ov.qrStyle && ov.qrStyle.color) || (b.qrStyle && b.qrStyle.color) || '#000000', v => set('qrStyle', { color: v }))),
      pick('Watermark', wm, [['', 'As in Brand Kit'], ['on', 'Show on this design'], ['off', 'Hide on this design']], v => set('watermark', v ? { on: v === 'on' } : undefined)),
      el('button', { class: 'btn sm ghost', onclick: () => { delete cfg.brandOv; touch(); paintBrandOv(); } }, 'Use Brand Kit for everything')
    ].filter(Boolean));
  }
  paintBrandOv();
  const photoCard = el('div', { class: 'card' }, el('h3', {}, 'Photo'), photoControls(cfg.photo, () => touch(), { onReset: () => { Object.assign(cfg.photo, { src: st ? st.photo : null, zoom: 1, x: 0, y: 0 }); touch(); }, resetLabel: 'Use story photo' }));

  async function saveAsTemplate() {
    const d = await templateDetails('Save as template', { name: draftName(), shared: true }); if (!d) return;
    try { const t = Creative.blank('template', d.name, { cfg: templateCfg(cfg) }); Object.assign(t, d); t.thumb = await makeThumb('studio', cfg, effBrand()); await Creative.save(t); toast('Saved to Our templates', 's'); }
    catch (e) { toast('Could not save the template: ' + e.message, 'e'); }
  }
  async function saveTemplateChanges() {
    if (busy) return; busy = true;
    try { await Creative.newVersion(editing, templateCfg(cfg), await makeThumb('studio', cfg, effBrand())); toast('Saved as version ' + editing.version, 's'); App.go('studio/saved'); }
    catch (e) { toast('Could not save the template: ' + e.message, 'e'); } finally { busy = false; }
  }
  async function saveRecord() {
    if (busy) return null; busy = true;
    try {
      const eff = effBrand(), thumb = await makeThumb('studio', cfg, eff);
      const same = Graphics.list.filter(g => g.kind === 'studio' && g.cfg.templateId === cfg.templateId && g.cfg.headline === cfg.headline);
      const rec = { id: uid('gfx'), kind: 'studio', storyId: st ? st.id : (gr && gr.storyId) || null, title: studioTitle(cfg), styleId: 0, createdAt: Date.now(), dateISO: cfg.dateISO, cfg: clone(cfg), ov: {}, brand: clone(eff), thumb, parentId: gr ? gr.id : null, version: same.length + 1 };
      await Graphics.add(rec); dirty = false; savedOnce = true; toast('Saved to Graphics Library — earlier versions are kept', 's'); return rec;
    } catch (e) { toast('Could not save graphic: ' + e.message, 'e'); return null; } finally { busy = false; }
  }
  const fileName = (sizeId, ext) => `${slug(Brand.current.outletName || 'news')}-${slug(cfg.headline || cfg.person || cfg.quote || 'graphic').slice(0, 60)}-${studioTemplate(cfg.templateId).id}-${sizeId}.${ext}`;
  async function doDownload(all, pdf) {
    if (!['headline', 'person', 'quote'].some(k => (cfg[k] || '').trim())) { toast('Add some text before exporting.', 'w'); return; }
    if (dirty || !savedOnce) { const r = await saveRecord(); if (!r) return; }
    try {
      for (const sid of all ? studioSizesOf(studioTemplate(cfg.templateId)) : [cfg.sizeId]) { const c2 = Object.assign({}, cfg, { sizeId: sid }); const out = pdf ? await exportPdf('studio', c2, effBrand()) : await exportBlob('studio', c2, effBrand()); download(out.blob, fileName(sid, out.ext)); if (all) await new Promise(r => setTimeout(r, 350)); }
      toast(all ? 'Downloaded all sizes' : pdf ? 'Downloaded PDF' : 'Downloaded', 's');
    } catch (e) { toast(e.message, 'e'); }
  }
  const actions = el('div', { class: 'row', style: 'margin-bottom:12px;gap:8px;flex-wrap:wrap' });
  paintActions = () => actions.replaceChildren(...(isDoc()
    ? [el('button', { class: 'btn pri', onclick: () => doDownload(false, true) }, '⬇ Download PDF (A4)'), el('button', { class: 'btn', onclick: () => doDownload(false, false) }, '⬇ Download image')]
    : [el('button', { class: 'btn pri', onclick: () => doDownload(false) }, '⬇ Download this size'), el('button', { class: 'btn', onclick: () => doDownload(true) }, '⬇ All 4 sizes')]), ...(editing ? [el('button', { class: 'btn pri', onclick: saveTemplateChanges }, 'Save template changes')]
      : [el('button', { class: 'btn', onclick: () => saveRecord() }, 'Save to Library'), el('button', { class: 'btn', onclick: saveAsTemplate }, 'Save as template')]));
  paintActions();
  m.append(el('div', { class: 'editor' }, el('div', { class: 'ctl' }, tplCard, fieldCard, photoCard, brandCard), el('div', { class: 'prev' }, actions, el('div', { class: 'canvas-wrap' }, canvas), info, savedNote, warnHost)));
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);
  App.cleanup = () => { token++; document.removeEventListener('visibilitychange', onHide); flush(); };
  refresh();
}
