/* ---------- Meme Studio pages and editor (1.26.0) ----------
   #meme (layouts) · #meme/saved · #meme/drafts · #meme/new · #meme/start/<layout> · #meme/lib/<id> · #meme/use|template|draft/<id> · #meme/video[/draft/<id>] */
function memeTabs(on) {
  const n = Creative.of('project', false, 'meme').length;
  return el('nav', { class: 'subtabs', 'aria-label': 'Meme Studio sections' }, [['', 'Layouts'], ['saved', 'Our templates'], ['drafts', 'Drafts' + (n ? ' (' + n + ')' : '')], ['video', 'Video']].map(([id, label]) => el('a', { href: '#meme' + (id ? '/' + id : ''), class: on === id ? 'on' : '' }, label)));
}
const MemeUI = { category: '', thumbs: new Map(), lib: null };
/* The platform library needs the cloud and the 1.26.0 database update; without them the built-in layouts still work. */
async function memeLibrary() {
  if (!Cloud.enabled() || !Auth.session || !Org.current || Org.current.platform) return null;
  try { MemeUI.lib = await Rest.rpc('meme_library', { org: Org.current.id }); } catch (e) { MemeUI.lib = null; }
  return MemeUI.lib;
}
const memeCategories = () => (MemeUI.lib && MemeUI.lib.categories) || MEME_CATEGORIES.map(name => ({ id: slug(name), name }));

function viewMeme(m, args) {
  const mode = args[0] || '', id = args[1], tok = App.tok;
  if (mode === 'video') {
    if (Ent.off('video')) { m.append(pageHead('Meme Studio', '', []), memeTabs('video'), el('div', { class: 'card empty', 'data-closed': 'video' }, el('h3', {}, 'Not available at the moment'), el('p', { class: 'muted' }, 'Video is switched off. Your saved work is kept.'))); return; }
    return viewVideo(m, args.slice(1), true);
  }
  if (mode === 'saved') return viewCreative(m, 'template', 'meme');
  if (mode === 'drafts') return viewCreative(m, 'project', 'meme');
  if (mode === 'new') return memeEditor(m, { scene: memeBlank('square') });
  if (mode === 'start') { const b = MEME_BUILTINS.find(x => x.id === id); if (b) return memeEditor(m, { scene: b.make(), name: b.title }); }
  if (mode === 'draft' || mode === 'use' || mode === 'template') {
    const it = Creative.get(id);
    if (!it || Creative.kindOf(it) !== 'meme' || (mode === 'draft' ? it.type !== 'project' : it.type !== 'template') || (mode === 'template' && !Creative.canChange(it))) {
      m.append(el('div', { class: 'card empty' }, el('h3', {}, mode === 'draft' ? 'Draft not found' : 'Template not found'), el('p', { class: 'muted' }, 'It may have been deleted, or not synced to this device yet.'), el('a', { class: 'btn', href: '#meme' }, 'Back to Meme Studio'))); return;
    }
    return memeEditor(m, { scene: clone(it.record.scene), name: it.name, draft: mode === 'draft' ? it : null, editing: mode === 'template' ? it : null });
  }
  if (mode === 'lib') {
    const wait = el('div', { class: 'muted' }, 'Opening…'); m.append(wait);
    Rest.rpc('meme_template_use', { org: Org.current.id, tid: id }).then(r => { if (tok !== App.tok) return; wait.remove(); const scene = r.scene; scene.brand = 'logo'; memeEditor(m, { scene, name: r.title }); })
      .catch(e => { if (tok !== App.tok) return; if (e.plan) Ent.upsell(e.message, e.plan); wait.replaceWith(el('div', { class: 'card empty' }, el('h3', {}, 'This template could not be opened'), el('p', { class: 'muted' }, e.message), el('a', { class: 'btn', href: '#meme' }, 'Back to Meme Studio'))); });
    return;
  }
  m.append(pageHead('Meme Studio', 'Start from an original layout, add your own photo and words, and download a PNG or JPEG.', [el('a', { class: 'btn pri', href: '#meme/new' }, 'Blank canvas')]), memeTabs(''));
  const bar = el('div', { style: 'margin-bottom:14px' }), host = el('div'); m.append(bar, host);
  function paint() {
    const cats = memeCategories(), known = new Set(cats.map(c => c.id)), cur = known.has(MemeUI.category) ? MemeUI.category : '';
    bar.replaceChildren(el('select', { 'aria-label': 'Category', style: 'width:auto;max-width:100%', onchange: e => { MemeUI.category = e.target.value; paint(); } }, el('option', { value: '' }, 'All categories'), cats.map(c => el('option', { value: c.id, selected: c.id === cur }, c.name))));
    const name = cid => (cats.find(c => c.id === cid) || {}).name || '';
    const lib = ((MemeUI.lib && MemeUI.lib.templates) || []).filter(t => !cur || t.category === cur);
    const own = MEME_BUILTINS.filter(b => known.has(slug(b.category)) && (!cur || slug(b.category) === cur));
    const libCard = t => el('article', { class: 'citem', 'data-lib': t.id },
      el('a', { href: '#meme/lib/' + t.id, class: 'citem-img', 'aria-label': (t.allowed ? 'Use ' : 'Locked: ') + t.title, onclick: e => { if (!t.allowed) { e.preventDefault(); Ent.upsellTemplate(t.title); } } }, t.thumb ? el('img', { src: t.thumb, alt: '' }) : el('span', { class: 'muted small' }, 'No preview')),
      el('b', { class: 'citem-name' }, t.title), el('div', { class: 'muted small' }, [name(t.category), t.featured ? 'Featured' : '', t.allowed ? '' : '🔒 Higher plan'].filter(Boolean).join(' · ')));
    const builtCard = b => {
      const img = el('img', { alt: '' }), key = b.id + '|' + Brand.current.outletName;
      if (MemeUI.thumbs.has(key)) img.src = MemeUI.thumbs.get(key); else memeThumb(b.make(), Brand.current).then(src => { MemeUI.thumbs.set(key, src); img.src = src; });
      return el('article', { class: 'citem', 'data-builtin': b.id }, el('a', { href: '#meme/start/' + b.id, class: 'citem-img', 'aria-label': 'Use ' + b.title }, img), el('b', { class: 'citem-name' }, b.title), el('div', { class: 'muted small' }, name(slug(b.category))));
    };
    host.replaceChildren(...[
      lib.length ? el('h3', {}, 'From the Mediary library') : null, lib.length ? el('div', { class: 'citems', style: 'margin-bottom:22px' }, lib.map(libCard)) : null,
      own.length ? el('h3', {}, 'Layouts') : null, own.length ? el('div', { class: 'citems' }, own.map(builtCard)) : null,
      !own.length && !lib.length ? el('div', { class: 'card empty' }, el('h3', {}, 'Nothing in this category yet'), el('a', { class: 'btn', href: '#meme/new' }, 'Start from a blank canvas')) : null
    ].filter(Boolean));
  }
  paint();
  memeLibrary().then(l => { if (l && tok === App.tok) paint(); });
}

/* The editor. o: { scene, name, draft, editing, library: { title, save(scene, thumb) } } */
function memeEditor(m, o) {
  const scene = o.scene, lib = o.library || null, editing = o.editing || null, brand = () => Brand.current, tok = App.tok;
  let draft = o.draft || null, sel = null, imgs = new Map(), undo = [], lastSnap = null, lastKey = '', lastAt = 0, seq = 0, timer = null, pending = false, chain = Promise.resolve(), busy = false;
  if (lib) scene.brand = 'none';
  const snap = () => Object.assign({}, scene, { layers: scene.layers.map(l => Object.assign({}, l)) });
  lastSnap = snap();
  const canvas = el('canvas', { class: 'meme-canvas', 'aria-label': 'Meme preview. Tap a part to select it, drag to move it.' }), marker = el('div', { class: 'meme-sel' }), stage = el('div', { class: 'meme-stage' }, canvas, marker);
  const note = el('div', { class: 'muted small', 'aria-live': 'polite', 'data-draftnote': '1' }), inspector = el('div', { class: 'card', 'data-inspector': '1' }), list = el('div'), undoBtn = el('button', { class: 'btn sm', disabled: true, onclick: doUndo }, 'Undo');
  const scale = () => Math.min(1, 900 / Math.max(scene.w, scene.h));
  /* where the meme sits inside the canvas (the complete frame shrinks it) */
  function view() {
    if (scene.brand !== 'frame') return { k: 1, x: 0, y: 0 };
    const u = Math.min(scene.w, scene.h), pad = u * 0.022, bar = u * 0.1, k = Math.min((scene.w - 2 * pad) / scene.w, (scene.h - pad - bar) / scene.h);
    return { k, x: (scene.w - scene.w * k) / 2, y: pad };
  }
  function mark() {
    if (!sel || !scene.layers.includes(sel)) { marker.style.display = 'none'; return; }
    const v = view(), px = (n, total) => (n / total * 100) + '%';
    Object.assign(marker.style, { display: '', left: px(v.x + sel.x * v.k, scene.w), top: px(v.y + sel.y * v.k, scene.h), width: px(sel.w * v.k, scene.w), height: px(sel.h * v.k, scene.h) });
  }
  async function refresh() {
    const n = ++seq, got = await memeAssets(scene, brand()); if (n !== seq) return;
    imgs = got; memeDraw(canvas, scene, brand(), imgs, scale(), true); mark();
  }
  function paintNow() { memeDraw(canvas, scene, brand(), imgs, scale(), true); mark(); }
  /* Record a change. Quick repeats of the same control count as one step for Undo. */
  function changed(key) {
    const now = Date.now();
    if (!key || key !== lastKey || now - lastAt > 900) { undo.push(lastSnap); if (undo.length > 40) undo.shift(); }
    lastKey = key || ''; lastAt = now; lastSnap = snap(); undoBtn.disabled = false; paintNow(); keep();
  }
  function doUndo() {
    const s = undo.pop(); if (!s) return; const at = scene.layers.indexOf(sel);
    Object.assign(scene, s, { layers: s.layers.map(l => Object.assign({}, l)) }); lastSnap = snap(); lastKey = ''; undoBtn.disabled = !undo.length;
    sel = scene.layers[at] || null; sizeSel.value = memeSizeId(scene); paintList(); paintInspector(); paintSetup(); refresh(); keep();
  }
  const draftName = () => (o.name && o.name !== 'Top and bottom' ? o.name : ((scene.layers.find(l => l.t === 'text' && l.text.trim()) || {}).text || o.name || 'Meme')).replace(/\s+/g, ' ').slice(0, 80);
  function keep() { if (editing || lib) return; pending = true; note.textContent = ''; clearTimeout(timer); timer = setTimeout(flush, 800); }
  function flush() {
    clearTimeout(timer); if (!pending) return chain; pending = false;
    const s = snap(), outlet = Org.current && Org.current.id;
    chain = chain.then(async () => {
      if (!Org.current || Org.current.id !== outlet) return; // the outlet changed: never write one outlet's work into another
      const fresh = !draft; if (fresh) draft = Creative.blank('project', '', { kind: 'meme', scene: s });
      draft.name = draftName(); draft.record = { kind: 'meme', scene: s };
      try { draft.thumb = await memeThumb(s, brand()); } catch (e) { }
      await Creative.save(draft);
      if (fresh && location.hash.startsWith('#meme') && canvas.isConnected) history.replaceState(null, '', location.pathname + location.search + '#meme/draft/' + draft.id);
      note.textContent = 'Draft saved';
    }).catch(e => { pending = true; note.textContent = 'Draft not saved: ' + e.message; });
    return chain;
  }

  function select(l) { sel = l; paintList(); paintInspector(); mark(); }
  function add(layer) { scene.layers.push(layer); sel = layer; changed(); paintList(); paintInspector(); refresh(); }
  function pickPhoto(layer) {
    const i = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', onchange: async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const src = await fileToDataURL(f, lib ? 1080 : 1400, f.type === 'image/png' && !lib);
        let target = layer || scene.layers.find(l => l.t === 'image' && !l.src);
        if (!target) { target = M.img(scene.w * 0.2, scene.h * 0.2, scene.w * 0.6, scene.h * 0.6); scene.layers.push(target); }
        Object.assign(target, { src, zoom: 1, px: 0, py: 0 }); sel = target; changed(); paintList(); paintInspector(); refresh();
      } catch (err) { toast('That picture could not be read: ' + err.message, 'e'); }
    } });
    i.click();
  }

  /* tap to select, drag to move (dragging a photo moves the picture inside its space) */
  let drag = null;
  const point = e => { const r = canvas.getBoundingClientRect(), v = view(); return { x: ((e.clientX - r.left) / r.width * scene.w - v.x) / v.k, y: ((e.clientY - r.top) / r.height * scene.h - v.y) / v.k }; };
  canvas.addEventListener('pointerdown', e => {
    const p = point(e), hit = [...scene.layers].reverse().find(l => p.x >= l.x && p.x <= l.x + l.w && p.y >= l.y && p.y <= l.y + l.h) || null;
    select(hit); if (!hit) return;
    drag = { l: hit, p, x: hit.x, y: hit.y, px: hit.px || 0, py: hit.py || 0, moved: false }; try { canvas.setPointerCapture(e.pointerId); } catch (x) { }
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return; const p = point(e), dx = p.x - drag.p.x, dy = p.y - drag.p.y; if (!drag.moved && Math.hypot(dx, dy) < 8) return; drag.moved = true;
    const l = drag.l;
    if (l.t === 'image') { l.px = clamp(drag.px + dx / (l.w / 2), -1, 1); l.py = clamp(drag.py + dy / (l.h / 2), -1, 1); }
    else { l.x = clamp(drag.x + dx, -l.w * 0.6, scene.w - l.w * 0.4); l.y = clamp(drag.y + dy, -l.h * 0.6, scene.h - l.h * 0.4); }
    paintNow();
  });
  const drop = () => { if (!drag) return; const d = drag; drag = null; if (d.moved) { changed(); paintInspector(); } else if (d.l.t === 'image' && !d.l.src) pickPhoto(d.l); };
  canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop);

  const LAYER = { image: 'Photo', text: 'Text', sticker: 'Sticker', shape: 'Shape' };
  const layerName = l => l.t === 'text' ? '“' + (l.text.replace(/\s+/g, ' ').slice(0, 28) || 'empty') + '”' : l.t === 'sticker' ? 'Sticker ' + l.char : l.t === 'image' ? (l.src ? 'Photo' : 'Photo (empty)') : 'Shape';
  function move(l, d) { const i = scene.layers.indexOf(l), j = i + d; if (j < 0 || j >= scene.layers.length) return; scene.layers.splice(i, 1); scene.layers.splice(j, 0, l); changed(); paintList(); }
  function paintList() {
    const b = (label, aria, on) => el('button', { type: 'button', class: 'btn sm ghost', 'aria-label': aria, title: aria, onclick: on }, label);
    list.replaceChildren(...[...scene.layers].reverse().map(l => el('div', { class: 'meme-layer' + (l === sel ? ' on' : ''), 'data-layer': l.t },
      el('button', { type: 'button', class: 'meme-layer-name', onclick: () => select(l) }, layerName(l)),
      b('↑', 'Bring forward', () => move(l, 1)), b('↓', 'Send back', () => move(l, -1)),
      b('⧉', 'Duplicate', () => add(Object.assign({}, l, { x: l.x + 30, y: l.y + 30 }))),
      b('✕', 'Delete', () => { scene.layers.splice(scene.layers.indexOf(l), 1); if (sel === l) sel = null; changed(); paintList(); paintInspector(); }))));
    if (!scene.layers.length) list.replaceChildren(el('p', { class: 'muted small' }, 'Nothing here yet. Add a photo or some text.'));
  }
  const colour = (label, value, on) => field(label, el('input', { type: 'color', value, 'aria-label': label, oninput: e => on(e.target.value) }));
  const tick = (label, on, fn) => el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:10px' }, el('input', { type: 'checkbox', checked: on, onchange: e => fn(e.target.checked) }), label);
  const pick = (label, value, options, on) => field(label, el('select', { 'aria-label': label, onchange: e => on(e.target.value) }, options.map(([v, l]) => el('option', { value: v, selected: v === value }, l))));
  function paintInspector() {
    const l = sel;
    if (!l) { inspector.replaceChildren(el('h3', {}, 'Selected part'), el('p', { class: 'muted small' }, 'Tap a part of the meme, or choose it in the list, to change it.')); return; }
    const set = (k, v) => { l[k] = v; changed(k); }, num = (label, key, min, max, step, fmt) => slider(label, l[key] || 0, min, max, step, v => set(key, v), fmt || (v => Math.round(v)));
    const out = [el('h3', {}, LAYER[l.t])];
    if (l.t === 'text') out.push(
      field('Words', el('textarea', { rows: 3, 'aria-label': 'Words', 'data-memetext': '1', oninput: e => { set('text', e.target.value); paintList(); } }, l.text)),
      pick('Font', l.font, MEME_FONTS.map(f => [f, f]), v => { set('font', v); refresh(); }),
      num('Text size (it shrinks to fit its box)', 'size', 20, 260, 2),
      el('div', { class: 'cols2' }, colour('Text colour', l.color, v => set('color', v)), colour('Outline colour', l.stroke, v => set('stroke', v))),
      num('Outline width', 'strokeW', 0, 20, 1),
      pick('Alignment', l.align, [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], v => set('align', v)),
      tick('All capitals', !!l.upper, v => set('upper', v)), tick('Shadow', !!l.shadow, v => set('shadow', v)),
      tick('Box behind the text', !!l.bg, v => { set('bg', v ? '#000000' : ''); paintInspector(); }), l.bg ? colour('Box colour', l.bg, v => set('bg', v)) : null);
    if (l.t === 'image') out.push(el('button', { type: 'button', class: 'btn sm pri', style: 'margin-bottom:12px', onclick: () => pickPhoto(l) }, l.src ? 'Change photo' : 'Add photo'),
      num('Zoom (crop)', 'zoom', 1, 4, 0.05, v => v.toFixed(2) + '×'), num('Crop left ↔ right', 'px', -1, 1, 0.01, v => Math.round(v * 100)), num('Crop up ↕ down', 'py', -1, 1, 0.01, v => Math.round(v * 100)));
    if (l.t === 'sticker') out.push(el('div', { class: 'meme-stickers' }, MEME_STICKERS.map(c => el('button', { type: 'button', class: c === l.char ? 'on' : '', onclick: () => { set('char', c); paintInspector(); paintList(); } }, c))),
      slider('Size', l.w, 60, 600, 5, v => { l.w = l.h = v; changed('w'); }, v => Math.round(v)), num('Turn', 'rot', -180, 180, 1, v => Math.round(v) + '°'));
    if (l.t === 'shape') out.push(pick('Shape', l.kind, [['rect', 'Rectangle'], ['ellipse', 'Oval'], ['bubble', 'Speech bubble']], v => set('kind', v)), colour('Colour', l.fill, v => set('fill', v)));
    const place = el('details', { style: 'margin-top:8px' }, el('summary', {}, 'Position and size'),
      num('Left', 'x', -Math.round(scene.w / 2), scene.w, 2), num('Top', 'y', -Math.round(scene.h / 2), scene.h, 2),
      l.t === 'sticker' ? null : num('Width', 'w', 40, scene.w, 2), l.t === 'sticker' ? null : num('Height', 'h', 40, scene.h, 2),
      el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { Object.assign(l, l.t === 'sticker' ? { x: (scene.w - l.w) / 2, y: (scene.h - l.h) / 2 } : { x: 0, y: 0, w: scene.w, h: scene.h }); changed(); paintInspector(); } }, l.t === 'sticker' ? 'Centre it' : 'Fill the canvas'));
    out.push(place);
    inspector.replaceChildren(...out.filter(Boolean));
  }

  const sizeSel = el('select', { 'aria-label': 'Canvas size', onchange: e => { memeResize(scene, e.target.value); changed(); paintInspector(); } }, Object.entries(MEME_SIZES).map(([k, v]) => el('option', { value: k, selected: k === memeSizeId(scene) }, v[2])));
  const setup = el('div', { class: 'card' });
  function paintSetup() {
    const custom = el('input', { value: scene.custom || '', maxlength: 60, placeholder: 'e.g. @youroutlet', 'aria-label': 'Your branding words', oninput: e => { scene.custom = e.target.value; changed('custom'); } });
    setup.replaceChildren(...[el('h3', {}, 'Canvas'), field('Size', sizeSel), colour('Background', scene.bg, v => { scene.bg = v; changed('bg'); }),
      lib ? null : pick('Branding', scene.brand, [['none', 'No branding'], ['logo', 'Logo watermark'], ['frame', 'Complete branded frame'], ['custom', 'My own words']], v => { scene.brand = v; changed(); paintSetup(); refresh(); }),
      !lib && scene.brand === 'custom' ? field('Your branding words', custom) : null].filter(Boolean));
  }
  const adders = el('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;margin-bottom:10px' }, [
    ['+ Text', () => add(M.cap('Your text', scene.w * 0.08, scene.h * 0.4, scene.w * 0.84, scene.h * 0.2))],
    ['+ Top caption', () => add(M.cap('Top text', 40, 30, scene.w - 80, scene.h * 0.2))],
    ['+ Bottom caption', () => add(M.cap('Bottom text', 40, scene.h * 0.8 - 30, scene.w - 80, scene.h * 0.2))],
    ['+ Photo', () => pickPhoto(null)],
    ['+ Sticker', () => add(M.sticker(MEME_STICKERS[0], scene.w / 2 - 110, scene.h / 2 - 110, 220))],
    ['+ Shape', () => add(M.box(scene.w * 0.2, scene.h * 0.35, scene.w * 0.6, scene.h * 0.3, '#ffffff'))]
  ].map(([label, on]) => el('button', { type: 'button', class: 'btn sm', onclick: on }, label)));

  async function exportImage(type) {
    if (busy) return;
    if (scene.layers.some(l => l.t === 'image' && !l.src)) { toast('Add a photo to every empty space, or delete the space, before downloading.', 'w'); return; }
    busy = true;
    try {
      const full = document.createElement('canvas'); memeDraw(full, scene, brand(), await memeAssets(scene, brand()), 1, false);
      const blob = await new Promise(res => full.toBlob(res, type === 'jpg' ? 'image/jpeg' : 'image/png', 0.92)); if (!blob) throw new Error('This browser could not make the picture.');
      await Ent.exportGate('meme', {});
      download(blob, `${slug(brand().outletName || 'meme')}-${slug(draftName())}-${scene.w}x${scene.h}.${type}`); toast('Downloaded', 's');
    } catch (e) { toast(e.message, 'e'); } finally { busy = false; }
  }
  async function saveAsTemplate() {
    const d = await templateDetails('Save as template', { name: draftName(), shared: true }, 'meme'); if (!d) return;
    try { const t = Creative.blank('template', d.name, { kind: 'meme', scene: snap() }); Object.assign(t, d); t.thumb = await memeThumb(t.record.scene, brand()); await Creative.save(t); toast('Saved to Our templates', 's'); }
    catch (e) { toast('Could not save the template: ' + e.message, 'e'); }
  }
  async function saveChanges() {
    if (busy) return; busy = true;
    try { await Creative.newVersion(editing, snap(), await memeThumb(scene, brand())); toast('Saved as version ' + editing.version, 's'); App.go('meme/saved'); }
    catch (e) { toast('Could not save the template: ' + e.message, 'e'); } finally { busy = false; }
  }
  const actions = el('div', { class: 'row', style: 'margin-bottom:10px;gap:8px;flex-wrap:wrap' }, lib ? [el('button', { class: 'btn pri', onclick: async () => lib.save(snap(), await memeThumb(scene, brand())) }, 'Save to library…'), undoBtn]
    : editing ? [el('button', { class: 'btn pri', onclick: saveChanges }, 'Save template changes'), undoBtn]
      : [el('button', { class: 'btn pri', onclick: () => exportImage('png') }, '⬇ PNG'), el('button', { class: 'btn', onclick: () => exportImage('jpg') }, '⬇ JPEG'), el('button', { class: 'btn', onclick: saveAsTemplate }, 'Save as template'), undoBtn]);

  if (!lib) m.append(pageHead(editing ? 'Editing template: ' + editing.name : 'Meme editor', 'Tap a part to change it; drag to move it.', [el('a', { class: 'btn', href: editing ? '#meme/saved' : '#meme' }, 'Back')]));
  paintList(); paintInspector(); paintSetup();
  m.append(el('div', { class: 'editor meme-editor' }, el('div', { class: 'ctl' }, inspector, el('div', { class: 'card' }, el('h3', {}, 'Parts'), adders, list), setup), el('div', { class: 'prev' }, actions, stage, note)));
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);
  App.cleanup = () => { document.removeEventListener('visibilitychange', onHide); flush(); };
  refresh();
}

/* ---------- Owner Console: the Mediary meme library ---------- */
function libraryDetails(start, categories) {
  return new Promise(res => {
    const ov = el('div', { class: 'modal-ov' }), done = v => { ov.remove(); res(v); };
    const title = el('input', { value: start.title || '', maxlength: 80, 'aria-label': 'Title' });
    const cat = el('select', { 'aria-label': 'Category' }, categories.map(c => el('option', { value: c.id, selected: c.id === start.category }, c.name)));
    const lic = el('textarea', { rows: 2, maxlength: 300, 'aria-label': 'Licence or source', placeholder: 'e.g. Own artwork · Photo by our staff photographer · CC0 from …' }, start.licence || '');
    const err = el('div', { class: 'warnbox', style: 'display:none;margin-bottom:10px' });
    ov.append(el('div', { class: 'modal' }, el('h3', {}, 'Library details'), field('Title', title), field('Category', cat), field('Licence or source', lic, 'Required'),
      el('p', { class: 'muted small' }, 'Only publish artwork and photos you own or are licensed to share with every outlet.'), err,
      el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), el('button', { class: 'btn pri', onclick: () => {
        if (!title.value.trim() || lic.value.trim().length < 3) { err.textContent = 'Give a title and say where the artwork comes from.'; err.style.display = ''; return; }
        done({ title: title.value.trim(), category: cat.value, licence: lic.value.trim() });
      } }, 'Save'))));
    document.body.append(ov); title.focus();
  });
}

async function conMemes(host, a, fail) {
  const tok = App.tok;
  try {
    if (a[0] === 'new' || a[0] === 'edit') {
      const cats = (await Con.get('platform_library')).categories, cur = a[0] === 'edit' ? await Con.get('platform_library_get', { tid: a[1] }) : null;
      if (tok !== App.tok) return;
      host.replaceChildren(el('div', { class: 'row', style: 'margin-bottom:12px;gap:10px;align-items:center' }, el('a', { class: 'btn sm', href: '#console/memes' }, '← Library'), el('h2', { style: 'margin:0' }, cur ? 'Design: ' + cur.title : 'New library template')));
      let busy = false;
      memeEditor(host, { scene: cur ? cur.scene : memeBlank('square'), name: cur ? cur.title : 'Library template', library: { async save(scene, thumb) {
        if (busy) return;
        const d = await libraryDetails(cur || {}, cats); if (!d) return; busy = true;
        try { await Con.get('platform_library_save', { tid: cur ? cur.id : null, title: d.title, category: d.category, scene, thumb, licence: d.licence }); toast(cur ? 'Saved as a new version' : 'Saved as a draft. Publish it when you are ready.', 's'); App.go('console/memes'); }
        catch (e) { toast(e.message, 'e'); } finally { busy = false; }
      } } });
      return;
    }
    const d = await Con.get('platform_library'); if (tok !== App.tok) return;
    const plans = d.plans || [], cats = d.categories, T = d.templates;
    const run = async (fn, args, ok) => { try { await Con.get(fn, args); if (ok) toast(ok, 's'); conMemes(host, a, fail); } catch (e) { toast(e.message, 'e'); } };
    const set = (t, patch, ok) => run('platform_library_set', Object.assign({ tid: t.id, new_status: t.status, new_featured: t.featured, new_plans: t.plans, new_title: t.title, new_category: t.category }, patch), ok);
    function access(t) {
      const chosen = new Set(t.plans), ov = el('div', { class: 'modal-ov' });
      ov.append(el('div', { class: 'modal' }, el('h3', {}, 'Who can use ' + t.title), el('p', { class: 'muted small' }, 'Tick nothing to let every plan use it.'),
        plans.map(p => el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, el('input', { type: 'checkbox', checked: chosen.has(p.id), onchange: e => e.target.checked ? chosen.add(p.id) : chosen.delete(p.id) }), p.name)),
        el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: () => ov.remove() }, 'Cancel'), el('button', { class: 'btn pri', onclick: () => { ov.remove(); set(t, { new_plans: [...chosen] }, 'Access saved'); } }, 'Save'))));
      document.body.append(ov);
    }
    async function details(t) {
      const n = await libraryDetails(t, cats); if (!n) return;
      try { const full = await Con.get('platform_library_get', { tid: t.id }); await Con.get('platform_library_save', { tid: t.id, title: n.title, category: n.category, scene: full.scene, thumb: full.thumb, licence: n.licence }); toast('Saved', 's'); conMemes(host, a, fail); }
      catch (e) { toast(e.message, 'e'); }
    }
    const btn = (label, on) => el('button', { class: 'btn sm ghost', onclick: on }, label);
    const card = t => el('article', { class: 'citem', 'data-libadm': t.title },
      el('a', { class: 'citem-img', href: '#console/memes/edit/' + t.id, 'aria-label': 'Edit ' + t.title }, t.thumb ? el('img', { src: t.thumb, alt: '' }) : el('span', { class: 'muted small' }, 'No preview')),
      el('b', { class: 'citem-name' }, t.title),
      el('div', { class: 'muted small' }, [(cats.find(c => c.id === t.category) || {}).name, { draft: 'Draft', published: 'Published', archived: 'Archived' }[t.status], t.featured ? 'Featured' : null, 'version ' + t.version, t.use_count + ' use' + (t.use_count === 1 ? '' : 's'),
        t.plans.length ? 'Plans: ' + t.plans.map(id => (plans.find(p => p.id === id) || { name: id }).name).join(', ') : 'All plans'].filter(Boolean).join(' · ')),
      el('div', { class: 'muted small' }, 'Source: ' + t.licence),
      el('div', { class: 'row', style: 'gap:4px;flex-wrap:wrap;margin-top:8px' }, [
        t.status === 'published' ? btn('Unpublish', () => set(t, { new_status: 'draft' }, 'Unpublished')) : el('button', { class: 'btn sm pri', onclick: () => set(t, { new_status: 'published' }, 'Published') }, 'Publish'),
        el('a', { class: 'btn sm', href: '#console/memes/edit/' + t.id }, 'Edit design'),
        btn('Details', () => details(t)), btn('Plan access', () => access(t)),
        btn(t.featured ? 'Unfeature' : 'Feature', () => set(t, { new_featured: !t.featured })),
        t.status === 'archived' ? null : btn('Archive', () => set(t, { new_status: 'archived' }, 'Archived')),
        t.use_count ? null : btn('Delete', async () => { if (await confirmDialog('Delete ' + t.title + '?', 'This cannot be undone.', 'Delete')) run('platform_library_delete', { tid: t.id }, 'Deleted'); })
      ].filter(Boolean)));
    const catRow = c => {
      const name = el('input', { value: c.name, maxlength: 40, 'aria-label': 'Category name ' + c.name, style: 'max-width:280px' });
      return el('div', { class: 'row', style: 'gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap' }, name,
        el('button', { class: 'btn sm', onclick: () => run('platform_meme_category', { cid: c.id, cname: name.value, csort: c.sort, cactive: c.active }, 'Category saved') }, 'Rename'),
        btn(c.active ? 'Hide' : 'Show', () => run('platform_meme_category', { cid: c.id, cname: c.name, csort: c.sort, cactive: !c.active }, c.active ? 'Category hidden' : 'Category shown')));
    };
    const added = el('input', { placeholder: 'New category', maxlength: 40, 'aria-label': 'New category', style: 'max-width:280px' });
    host.replaceChildren(
      el('div', { class: 'row', style: 'justify-content:space-between;gap:10px;margin-bottom:12px;flex-wrap:wrap' }, el('p', { class: 'muted', style: 'margin:0' }, 'Templates you publish here appear in every outlet’s Meme Studio.'), el('a', { class: 'btn pri', href: '#console/memes/new' }, 'New template')),
      T.length ? el('div', { class: 'citems' }, T.map(card)) : el('div', { class: 'card empty' }, el('h3', {}, 'The library is empty'), el('p', { class: 'muted' }, 'Outlets still have the built-in layouts.')),
      el('details', { class: 'card', style: 'margin-top:18px', 'data-cats': '1' }, el('summary', {}, 'Categories (' + cats.length + ')'), cats.map(catRow),
        el('div', { class: 'row', style: 'gap:8px;margin-top:8px' }, added, el('button', { class: 'btn sm', onclick: () => run('platform_meme_category', { cid: null, cname: added.value, csort: cats.length + 1, cactive: true }, 'Category added') }, 'Add'))));
  } catch (e) { fail(e); }
}
