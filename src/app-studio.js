/* Mediary — Graphic Studio (1.5.0): template gallery and editor. */

const Studio = { sizeId: 'portrait', layout: '', tone: '', story: null };
const studioSizeLabel = id => { const z = STUDIO_SIZES[id] || STUDIO_SIZES.portrait; return z.name + ' ' + z.ratio; };
function studioTitle(cfg) { return (cfg.headline || 'Studio graphic').slice(0, 90); }

function studioSegSizes(cur, onPick) {
  const wrap = el('div', { class: 'seg' });
  const paint = c => wrap.replaceChildren(...STUDIO_SIZE_LIST.map(id => { const z = STUDIO_SIZES[id]; return el('button', { type: 'button', class: 'segb' + (id === c ? ' on' : ''), title: z.use + ' · ' + z.w + '×' + z.h, onclick: () => { paint(id); onPick(id); } }, el('b', {}, z.name), el('span', {}, z.ratio)); }));
  paint(cur); return wrap;
}

/* ---------- gallery ---------- */
function viewStudio(m, args) {
  const [mode, id] = args;
  if (mode === 'new') return studioEditor(m, { templateId: id });
  if (mode === 'graphic') return studioEditor(m, { graphicId: id });
  if (mode === 'story') { Studio.story = id; }
  const story = Studio.story ? Stories.get(Studio.story) : null;
  m.append(pageHead('Graphic Studio', 'Pick a template, then adapt it to any size. Every template uses your Brand Kit.', [el('a', { class: 'btn', href: '#brand' }, 'Brand Kit')]));
  const ctl = el('div', { class: 'card studio-bar' });
  const lay = el('select', { onchange: e => { Studio.layout = e.target.value; paint(); } }, el('option', { value: '' }, 'All layouts (' + studioLayoutList().length + ')'), studioLayoutList().map(l => el('option', { value: l.key, selected: Studio.layout === l.key }, l.name)));
  const ton = el('select', { onchange: e => { Studio.tone = e.target.value; paint(); } }, el('option', { value: '' }, 'All tones'), STUDIO_TONES.map(t => el('option', { value: t.id, selected: Studio.tone === t.id }, t.name)));
  const sto = el('select', { onchange: e => { Studio.story = e.target.value || null; route(); } }, el('option', { value: '' }, 'Sample text'), Stories.list.slice(0, 80).map(s => el('option', { value: s.id, selected: Studio.story === s.id }, (s.headline || '(untitled)').slice(0, 60))));
  ctl.append(el('div', { class: 'row', style: 'gap:14px;flex-wrap:wrap;align-items:end' }, el('div', {}, el('div', { class: 'muted small', style: 'margin-bottom:5px' }, 'Size'), studioSegSizes(Studio.sizeId, v => { Studio.sizeId = v; paint(); })),
    el('div', {}, el('div', { class: 'muted small', style: 'margin-bottom:5px' }, 'Layout'), lay), el('div', {}, el('div', { class: 'muted small', style: 'margin-bottom:5px' }, 'Tone'), ton), el('div', {}, el('div', { class: 'muted small', style: 'margin-bottom:5px' }, 'Preview with story'), sto)));
  const count = el('p', { class: 'muted small', style: 'margin:0 0 12px' });
  const grid = el('div', { class: 'stg' }); m.append(ctl, count, grid);
  let seq = 0, io = null;
  const B = () => Brand.current;
  const content = () => story ? { headline: story.headline, summary: story.summary, byline: story.byline || '', label: B().labelIndividual || (story.category || 'News').toUpperCase(), photo: story.photo ? { src: story.photo, zoom: 1, x: 0, y: 0 } : undefined } : {};
  function paint() {
    const my = ++seq; if (io) io.disconnect();
    const L = STUDIO.templates.filter(t => (!Studio.layout || t.layout === Studio.layout) && (!Studio.tone || t.tone === Studio.tone));
    count.textContent = L.length + ' template' + (L.length === 1 ? '' : 's') + ' · ' + studioSizeLabel(Studio.sizeId) + ' (' + STUDIO_SIZES[Studio.sizeId].w + '×' + STUDIO_SIZES[Studio.sizeId].h + ')';
    const z = STUDIO_SIZES[Studio.sizeId]; let busy = Promise.resolve();
    io = new IntersectionObserver(es => es.forEach(en => { if (!en.isIntersecting) return; io.unobserve(en.target); const cv = en.target, t = studioTemplate(cv.dataset.t);
      busy = busy.then(async () => { if (my !== seq || !cv.isConnected) return; try { await studioThumb(cv, t.id, Studio.sizeId, B(), content(), 360); cv.classList.add('ready'); } catch (e) { console.error(e); } }); }), { rootMargin: '300px' });
    grid.replaceChildren(...L.map(t => { const cv = el('canvas', { 'data-t': t.id, style: 'aspect-ratio:' + z.w + '/' + z.h }); io.observe(cv);
      return el('a', { class: 'tcard', href: '#studio/new/' + t.id, title: t.blurb }, cv, el('div', { class: 'tn' }, el('b', {}, STUDIO.layouts[t.layout].name), el('span', {}, STUDIO_TONES.find(x => x.id === t.tone).name))); }));
  }
  paint(); App.cleanup = () => { seq++; if (io) io.disconnect(); };
}

/* ---------- editor ---------- */
function studioEditor(m, o) {
  let gr = null, cfg, snapshot = null, useSnap = false, st = null;
  if (o.graphicId) {
    gr = Graphics.get(o.graphicId); if (!gr || gr.kind !== 'studio') { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Graphic not found'), el('a', { class: 'btn', href: '#library' }, 'Back to library'))); return; }
    cfg = clone(gr.cfg); snapshot = gr.brand; useSnap = true; st = gr.storyId ? Stories.get(gr.storyId) : null;
  } else {
    const t = studioTemplate(o.templateId); st = Studio.story ? Stories.get(Studio.story) : null; const B = Brand.current;
    cfg = { templateId: t.id, sizeId: Studio.sizeId, headline: st ? st.headline : '', summary: st ? st.summary : '', label: st ? (B.labelIndividual || (st.category || 'News').toUpperCase()) : (B.labelIndividual || 'NEWS'), dateISO: st && st.pubDate || todayISO(),
      byline: st ? st.byline || '' : '', showByline: !!(st && st.byline), url: st ? storyLink(st) : '', qr: true, showHandle: true, photo: { src: st ? st.photo || null : null, zoom: 1, x: 0, y: 0 } };
  }
  let dirty = !gr, savedOnce = false, busy = false, token = 0;
  const baseBrand = () => (useSnap && snapshot ? snapshot : Brand.current);
  const effBrand = () => { const b = Brand.merge(baseBrand(), {}); b.studioScale = Brand.current.studioScale; b.exportFormat = Brand.current.exportFormat; return b; };
  m.append(pageHead('Studio editor', studioTemplate(cfg.templateId).name + ' · ' + studioSizeLabel(cfg.sizeId), [el('a', { class: 'btn', href: gr ? '#library' : '#studio' }, '← Back')]));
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
  const sched = debounce(refresh, 50), touch = () => { dirty = true; sched(); };

  /* template: layout + tone chosen separately */
  const tpl = studioTemplate(cfg.templateId);
  const layoutSel = el('select', { onchange: e => { cfg.templateId = e.target.value + '-' + studioTemplate(cfg.templateId).tone; paintTone(); touch(); } }, studioLayoutList().map(l => el('option', { value: l.key, selected: l.key === tpl.layout }, l.name)));
  const toneBox = el('div', { class: 'tones' });
  function paintTone() { const cur = studioTemplate(cfg.templateId).tone; toneBox.replaceChildren(...STUDIO_TONES.map(t => el('button', { type: 'button', class: 'toneb' + (t.id === cur ? ' on' : ''), title: t.blurb, onclick: () => { cfg.templateId = studioTemplate(cfg.templateId).layout + '-' + t.id; paintTone(); touch(); } }, el('i', { style: 'background:' + studioPalette({ c: Brand.current.colors }, t.id).bg }), t.name))); }
  paintTone();
  const tplCard = el('div', { class: 'card' }, el('h3', {}, 'Template'), field('Layout', layoutSel, studioLayoutList().length + ' layouts'), el('div', { class: 'f' }, el('span', {}, 'Tone'), toneBox),
    el('div', { class: 'f' }, el('span', {}, 'Size'), studioSegSizes(cfg.sizeId, v => { cfg.sizeId = v; touch(); })));

  const fieldCard = el('div', { class: 'card' }, el('h3', {}, 'Content'), el('p', { class: 'muted small', style: 'margin:-6px 0 12px' }, 'Edits here only change this graphic — the story stays untouched.'));
  if (!gr) fieldCard.append(field('Fill from a story', el('select', { onchange: e => { const s = Stories.get(e.target.value); if (!s) return; st = s; Object.assign(cfg, { headline: s.headline, summary: s.summary, dateISO: s.pubDate || cfg.dateISO, byline: s.byline || '', showByline: !!s.byline, url: storyLink(s), label: Brand.current.labelIndividual || (s.category || 'News').toUpperCase() }); Object.assign(cfg.photo, { src: s.photo || null, zoom: 1, x: 0, y: 0 }); fieldCard.querySelectorAll('[data-f]').forEach(i => { i.value = cfg[i.dataset.f] == null ? '' : cfg[i.dataset.f]; }); touch(); } },
    el('option', { value: '' }, 'Choose a story…'), Stories.list.slice(0, 80).map(s => el('option', { value: s.id }, (s.headline || '(untitled)').slice(0, 60))))));
  const uses = () => studioTemplate(cfg.templateId).uses;
  ['headline', 'summary', 'label', 'dateISO', 'byline'].forEach(k => { const f = STUDIO_FIELDS[k]; const inp = f.type === 'textarea' ? el('textarea', { rows: f.rows, 'data-f': k, oninput: e => { cfg[k] = e.target.value; touch(); } }, cfg[k] || '') : el('input', { type: f.type, 'data-f': k, value: cfg[k] || '', oninput: e => { cfg[k] = e.target.value; if (k === 'byline' && cfg.byline) cfg.showByline = true; touch(); } });
    fieldCard.append(field(f.label, inp, f.hint)); });
  const urlIn = el('input', { value: cfg.url || '', placeholder: 'Defaults to Brand Kit QR destination', 'data-f': 'url', oninput: e => { cfg.url = e.target.value.trim(); touch(); } });
  const chk = (label, key, def) => el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, el('input', { type: 'checkbox', checked: cfg[key] == null ? def : !!cfg[key], onchange: e => { cfg[key] = e.target.checked; touch(); } }), label);
  fieldCard.append(field('QR / link', urlIn), chk('Show QR code', 'qr', true), chk('Show handle / website', 'showHandle', true), chk('Show byline', 'showByline', false));
  const photoCard = el('div', { class: 'card' }, el('h3', {}, 'Photo'), photoControls(cfg.photo, () => touch(), { onReset: () => { Object.assign(cfg.photo, { src: st ? st.photo : null, zoom: 1, x: 0, y: 0 }); touch(); }, resetLabel: 'Use story photo' }));

  async function saveRecord() {
    if (busy) return null; busy = true;
    try {
      const eff = effBrand(), thumb = await makeThumb('studio', cfg, eff);
      const same = Graphics.list.filter(g => g.kind === 'studio' && g.cfg.templateId === cfg.templateId && g.cfg.headline === cfg.headline);
      const rec = { id: uid('gfx'), kind: 'studio', storyId: st ? st.id : (gr && gr.storyId) || null, title: studioTitle(cfg), styleId: 0, createdAt: Date.now(), dateISO: cfg.dateISO, cfg: clone(cfg), ov: {}, brand: clone(eff), thumb, parentId: gr ? gr.id : null, version: same.length + 1 };
      await Graphics.add(rec); dirty = false; savedOnce = true; toast('Saved to Graphics Library — earlier versions are kept', 's'); return rec;
    } catch (e) { toast('Could not save graphic: ' + e.message, 'e'); return null; } finally { busy = false; }
  }
  const fileName = (sizeId, ext) => `${slug(Brand.current.outletName || 'news')}-${slug(cfg.headline || 'graphic')}-${studioTemplate(cfg.templateId).id}-${sizeId}.${ext}`;
  async function doDownload(all) {
    if (!(cfg.headline || '').trim()) { toast('Add a headline before exporting.', 'w'); return; }
    if (dirty || !savedOnce) { const r = await saveRecord(); if (!r) return; }
    try {
      for (const sid of all ? STUDIO_SIZE_LIST : [cfg.sizeId]) { const c2 = Object.assign({}, cfg, { sizeId: sid }); const out = await exportBlob('studio', c2, effBrand()); download(out.blob, fileName(sid, out.ext)); if (all) await new Promise(r => setTimeout(r, 350)); }
      toast(all ? 'Downloaded all four sizes' : 'Downloaded', 's');
    } catch (e) { toast(e.message, 'e'); }
  }
  const actions = el('div', { class: 'row', style: 'margin-bottom:12px;gap:8px;flex-wrap:wrap' }, el('button', { class: 'btn pri', onclick: () => doDownload(false) }, '⬇ Download this size'), el('button', { class: 'btn', onclick: () => doDownload(true) }, '⬇ All 4 sizes'), el('button', { class: 'btn', onclick: () => saveRecord() }, 'Save to Library'));
  m.append(el('div', { class: 'editor' }, el('div', { class: 'ctl' }, tplCard, fieldCard, photoCard), el('div', { class: 'prev' }, actions, el('div', { class: 'canvas-wrap' }, canvas), info, warnHost)));
  App.cleanup = () => { token++; };
  refresh();
}
