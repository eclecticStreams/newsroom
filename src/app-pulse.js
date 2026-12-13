/* Mediary — Morning Pulse generator, Graphics Library, Brand Settings, boot. */

/* ---------- Morning Pulse ---------- */
const Pulse = {
  draft: null,
  blank() { return { dateISO: todayISO(), styleId: 0, lead: null, supports: [], ov: {}, partial: false, brandOv: {} }; },
  async load() { const r = await DB.get('kv', 'pulseDraft'); this.draft = Object.assign(this.blank(), r ? r.value : {}); this.sanitize(true); },
  save: debounce(() => { DB.put('kv', { key: 'pulseDraft', value: Pulse.draft, updatedAt: Date.now() }).then(() => { if (typeof Sync !== 'undefined') Sync.schedule(); }).catch(() => { }); }, 250),
  eligible() { return Stories.list.filter(s => s.includeInPulse); },
  sanitize(notify) { // drop selections whose story was deleted or switched off (records are never touched)
    const d = this.draft, ok = id => { const s = Stories.get(id); return s && s.includeInPulse; };
    const before = (d.lead ? 1 : 0) + d.supports.length;
    if (d.lead && !ok(d.lead)) d.lead = null;
    d.supports = [...new Set(d.supports)].filter(ok).filter(id => id !== d.lead).slice(0, 3);
    const after = (d.lead ? 1 : 0) + d.supports.length;
    if (notify && after < before) setTimeout(() => toast(`${before - after} selected ${before - after === 1 ? 'story is' : 'stories are'} no longer available for Morning Pulse and ${before - after === 1 ? 'was' : 'were'} removed from the bulletin.`, 'w'), 400);
  },
  slot(id) {
    const st = Stories.get(id); if (!st) return null; const o = this.draft.ov[id] || {};
    return { storyId: id, headline: (o.headline || '').trim() || st.headline, category: st.category, photo: { src: st.photo, zoom: o.zoom || 1, x: o.x || 0, y: o.y || 0 }, url: storyLink(st) };
  },
  cfg() { const d = this.draft; return { styleId: d.styleId, dateISO: d.dateISO, slots: [d.lead ? this.slot(d.lead) : null, ...d.supports.map(i => this.slot(i))].map(s => s || null) }; },
  complete() { const d = this.draft; return !!d.lead && d.supports.length === 3; },
  canExport() { const d = this.draft; return this.complete() || (d.partial && !!d.lead); }
};

function viewPulse(m) {
  Pulse.sanitize(false); const D = Pulse.draft;
  m.append(pageHead('Morning Pulse', 'Curate today’s bulletin from stories already saved in the News Manager.', [
    el('button', { class: 'btn', onclick: async () => { if (await confirmDialog('Clear the bulletin?', 'This only removes your selections — no story is changed or deleted.', 'Clear selections')) { Pulse.draft = Object.assign(Pulse.blank(), { dateISO: D.dateISO, styleId: D.styleId }); Pulse.save(); route(); } } }, 'Clear bulletin')]));
  const f = { q: '', cat: '' };
  const listBox = el('div'), composer = el('div'), pv = el('div', { class: 'pv prev' });
  const canvas = el('canvas'), warnHost = el('div'), readyHost = el('div'), info = el('div', { class: 'muted small', style: 'margin-top:8px' });
  let token = 0;
  const eff = () => Brand.merge(Brand.current, D.brandOv);

  /* eligible stories */
  const cats = [...new Set(Pulse.eligible().map(s => s.category))];
  const q = el('input', { placeholder: 'Search eligible stories…', oninput: e => { f.q = e.target.value.toLowerCase(); paintList(); } });
  const cat = el('select', { onchange: e => { f.cat = e.target.value; paintList(); } }, el('option', { value: '' }, 'All categories'), cats.map(c => el('option', { value: c }, c)));
  const hidden = Stories.list.length - Pulse.eligible().length;
  const left = el('div', {}, el('div', { class: 'card' }, el('h3', {}, 'Eligible stories'), el('div', { class: 'muted small', style: 'margin:-6px 0 10px' }, 'Only stories marked “Include in Morning Pulse” appear here.'),
    el('div', { class: 'row', style: 'margin-bottom:12px' }, el('div', { class: 'grow' }, q), cat), listBox,
    hidden > 0 ? el('p', { class: 'muted small' }, `${hidden} saved ${hidden === 1 ? 'story is' : 'stories are'} not marked for Morning Pulse. `, el('a', { href: '#news' }, 'Manage in News Manager')) : null));
  function paintList() {
    const L = Pulse.eligible().filter(s => (!f.q || (s.headline + ' ' + s.summary).toLowerCase().includes(f.q)) && (!f.cat || s.category === f.cat));
    if (!L.length) { listBox.replaceChildren(el('div', { class: 'empty', style: 'padding:24px 6px' }, el('h3', {}, Pulse.eligible().length ? 'No stories match' : 'No eligible stories yet'),
      el('p', {}, Pulse.eligible().length ? 'Clear the search or category filter.' : 'Open a story in the News Manager and switch on “Include in Morning Pulse”.'), Pulse.eligible().length ? null : el('a', { class: 'btn', href: '#news' }, 'Go to News Manager'))); return; }
    listBox.replaceChildren(...L.map(s => {
      const isLead = D.lead === s.id, si = D.supports.indexOf(s.id), sel = isLead || si >= 0;
      return el('div', { class: 'scard' + (sel ? ' sel' : '') }, thumbImg(s.photo, 'thumb'),
        el('div', { class: 'grow', style: 'min-width:0' }, el('div', { class: 't' }, s.headline), el('div', { class: 'muted small' }, s.category + ' · ' + Dt.short(s.pubDate)),
          el('div', { class: 'row', style: 'gap:6px;margin:5px 0' }, statusChip(s.status), el('span', { class: 'chip mp' }, '✓ Eligible'), !s.photo ? el('span', { class: 'chip', title: 'A placeholder is shown on the graphic' }, 'No photo') : null),
          el('div', { class: 'row', style: 'gap:6px' },
            isLead ? el('span', { class: 'chip pub' }, '★ Lead') : el('button', { class: 'btn sm', onclick: () => setLead(s.id) }, D.lead ? 'Make lead' : 'Set as lead'),
            si >= 0 ? el('span', { class: 'chip pub' }, 'Supporting #' + (si + 1)) : (!isLead ? el('button', { class: 'btn sm', onclick: () => addSupport(s.id) }, '+ Supporting') : null),
            sel ? el('button', { class: 'btn sm ghost', onclick: () => removeStory(s.id) }, 'Remove') : null)));
    }));
  }
  function setLead(id) {
    D.supports = D.supports.filter(x => x !== id); const had = D.lead; D.lead = id; changed();
    if (had && had !== id) toast('Lead replaced — the previous lead story is back in the list.', 'i');
  }
  function addSupport(id) {
    if (D.lead === id) { toast('That story is already the lead. A story can appear only once.', 'w'); return; }
    if (D.supports.includes(id)) return;
    if (D.supports.length >= 3) { toast('The three supporting slots are full. Remove one first to replace it.', 'w'); return; }
    D.supports.push(id); changed();
  }
  function removeStory(id) { if (D.lead === id) D.lead = null; D.supports = D.supports.filter(x => x !== id); changed(); }
  function move(i, dir) { const j = i + dir; if (j < 0 || j >= D.supports.length) return; [D.supports[i], D.supports[j]] = [D.supports[j], D.supports[i]]; changed(); }
  function changed() { Pulse.save(); paintList(); paintComposer(); refresh(); }

  /* composer */
  function slotCard(id, label, isLead, idx) {
    const st = Stories.get(id), o = D.ov[id] = D.ov[id] || {}, ph = { src: st.photo, zoom: o.zoom || 1, x: o.x || 0, y: o.y || 0 };
    const head = el('div', { class: 'slothead' }, el('span', { class: 'grow' }, label),
      !isLead ? [el('button', { class: 'iconbtn', title: 'Move up', disabled: idx === 0, onclick: () => move(idx, -1) }, '↑'), el('button', { class: 'iconbtn', title: 'Move down', disabled: idx === D.supports.length - 1, onclick: () => move(idx, 1) }, '↓')] : null,
      el('button', { class: 'iconbtn', title: 'Remove from bulletin', onclick: () => removeStory(id) }, '✕'));
    const adj = el('details', { style: 'margin:8px 0 0' }, el('summary', {}, 'Adjust photo'), photoControls(ph, () => { o.zoom = ph.zoom; o.x = ph.x; o.y = ph.y; Pulse.save(); sched(); }, { hideUpload: true }));
    return el('div', { class: 'slot' + (isLead ? ' lead' : '') }, head,
      el('div', { class: 'row', style: 'align-items:flex-start;flex-wrap:nowrap' }, thumbImg(st.photo), el('div', { class: 'grow', style: 'min-width:0' }, el('div', { class: 'muted small' }, st.category + ' · original: ' + st.headline.slice(0, 70) + (st.headline.length > 70 ? '…' : '')))),
      el('div', { style: 'margin-top:8px' }, field('Headline for this bulletin', el('textarea', { rows: 2, placeholder: st.headline, oninput: e => { o.headline = e.target.value; Pulse.save(); sched(); } }, o.headline || ''), 'blank = story headline')), adj);
  }
  function paintComposer() {
    Pulse.sanitize(false);
    const sup = [0, 1, 2].map(i => D.supports[i] ? slotCard(D.supports[i], 'Supporting story ' + (i + 1), false, i) : el('div', { class: 'slot empty-slot' }, 'Supporting story ' + (i + 1) + ' — choose from the list'));
    const wd = Dt.weekday(D.dateISO);
    composer.replaceChildren(
      el('div', { class: 'card', style: 'margin-bottom:14px' }, el('h3', {}, 'Bulletin'),
        field('Publication date', el('input', { type: 'date', value: D.dateISO, oninput: e => { if (!e.target.value) return; D.dateISO = e.target.value; wdOut.textContent = Dt.weekday(D.dateISO) + ' · ' + Dt.long(D.dateISO); Pulse.save(); sched(); } })),
        wdOut = el('div', { style: 'margin:-4px 0 14px;font-weight:700;color:var(--red2)' }, wd + ' · ' + Dt.long(D.dateISO)),
        stylePicker(D.styleId, v => { D.styleId = v; Pulse.save(); sched(); }, PULSE_STYLES)),
      D.lead ? slotCard(D.lead, 'Lead story', true) : el('div', { class: 'slot empty-slot lead' }, 'Lead story — choose from the list'),
      ...sup,
      ovDetails());
  }
  let wdOut;
  function ovDetails() {
    const b = Brand.current, host = el('div', { style: 'margin-top:10px' });
    [['mastheadText', 'Masthead text'], ['tagline', 'Tagline'], ['readMoreLabel', 'Read More label'], ['subMessage', 'Subscription message']].forEach(([k, l]) => host.append(field(l, el('input', { value: D.brandOv[k] != null ? D.brandOv[k] : b[k], oninput: e => { if (e.target.value === b[k]) delete D.brandOv[k]; else D.brandOv[k] = e.target.value; Pulse.save(); sched(); } }))));
    host.append(el('button', { class: 'btn sm ghost', onclick: () => { D.brandOv = {}; Pulse.save(); paintComposer(); sched(); } }, 'Clear overrides'));
    return el('details', {}, el('summary', {}, 'Override brand settings for this bulletin'), host);
  }

  /* readiness */
  function paintReady() {
    const n = Pulse.eligible().length, need = [], total = (D.lead ? 1 : 0) + D.supports.length;
    if (n < 4) need.push(`Only ${n} eligible ${n === 1 ? 'story' : 'stories'} saved — a full bulletin needs 4 (1 lead + 3 supporting). Mark ${4 - n} more with “Include in Morning Pulse” in the News Manager.`);
    if (!D.lead) need.push('Choose a lead story.');
    if (D.supports.length < 3) need.push(`Choose ${3 - D.supports.length} more supporting ${3 - D.supports.length === 1 ? 'story' : 'stories'}.`);
    const done = Pulse.complete();
    readyHost.replaceChildren(done ? el('div', { class: 'okbox' }, '✓ Bulletin complete — 1 lead + 3 supporting stories.') : el('div', { class: 'warnbox' }, el('b', {}, `Bulletin incomplete (${total} of 4 chosen)`), el('ul', {}, need.map(t => el('li', {}, t))),
      el('label', { style: 'display:flex;gap:8px;align-items:center;margin-top:10px;color:#fff' }, el('input', { type: 'checkbox', checked: D.partial, onchange: e => { D.partial = e.target.checked; Pulse.save(); paintReady(); } }), 'Allow a partial bulletin (export only the stories chosen — a lead story is still required)')));
  }

  async function refresh() {
    paintReady(); const my = ++token; const cfg = Pulse.cfg(), b = eff();
    try { const prep = await prepare('pulse', cfg, b); if (my !== token) return; const w = drawPrepared(canvas, prep, 0.6); warnHost.replaceChildren(warningsBox(w)); } catch (e) { warnHost.replaceChildren(el('div', { class: 'warnbox' }, 'Preview failed: ' + e.message)); }
    const s = exportScale('pulse', b); info.textContent = `Export size: ${Math.round(SIZES.pulse.w * s)} × ${Math.round(SIZES.pulse.h * s)} px · change in Brand Settings`;
  }
  const sched = debounce(refresh, 50);

  async function saveRecord() {
    if (!Pulse.canExport()) { toast(Pulse.draft.lead ? 'The bulletin is incomplete. Add all 3 supporting stories, or tick “Allow a partial bulletin”.' : 'Choose a lead story first.', 'w'); return null; }
    try {
      const b = eff(), cfg = Pulse.cfg(), thumb = await makeThumb('pulse', cfg, b);
      const same = Graphics.list.filter(g => g.kind === 'pulse' && g.dateISO === D.dateISO);
      const rec = { id: uid('gfx'), kind: 'pulse', storyId: D.lead, title: 'Morning Pulse', styleId: D.styleId, createdAt: Date.now(), dateISO: D.dateISO, cfg: clone(cfg), compose: clone(D), brand: clone(b), thumb, version: same.length + 1, parentId: null };
      await Graphics.add(rec); toast(`Morning Pulse for ${Dt.long(D.dateISO)} saved to the library (version ${rec.version})`, 's'); return rec;
    } catch (e) { toast('Could not save: ' + e.message, 'e'); return null; }
  }
  async function dl() {
    const rec = await saveRecord(); if (!rec) return;
    try { const out = await exportBlob('pulse', rec.cfg, Brand.merge(rec.brand, { exportWidthPulse: Brand.current.exportWidthPulse, exportQuality: Brand.current.exportQuality, studioScale: Brand.current.studioScale, exportFormat: Brand.current.exportFormat })); download(out.blob, `morning-pulse-${D.dateISO}-style${D.styleId}.${out.ext}`); toast(`Downloaded ${out.w} × ${out.h} ${out.ext.toUpperCase()}`, 's'); } catch (e) { toast(e.message, 'e'); }
  }
  pv.append(el('div', { class: 'row', style: 'margin-bottom:12px' }, el('button', { class: 'btn pri', onclick: dl }, '⬇ Download bulletin'), el('button', { class: 'btn', onclick: saveRecord }, 'Save to Library')),
    el('div', { class: 'canvas-wrap' }, canvas), info, readyHost, warnHost);
  m.append(el('div', { class: 'pulse' }, el('div', { class: 'pl' }, left, composer), pv));
  paintList(); paintComposer(); refresh(); App.cleanup = () => { token++; };
}

/* ---------- Graphics Library ---------- */
function viewLibrary(m) {
  m.append(pageHead('Graphics Library', 'Every saved graphic is kept. Re-download or open one to create a new version.', []));
  const f = { q: '', type: '', style: '' };
  const q = el('input', { placeholder: 'Search by story or date…', oninput: e => { f.q = e.target.value.toLowerCase(); paint(); } });
  const sel = (opts, key) => el('select', { onchange: e => { f[key] = e.target.value; paint(); } }, opts.map(([v, l]) => el('option', { value: v }, l)));
  m.append(el('div', { class: 'toolbar' }, el('div', { class: 'grow' }, q), sel([['', 'All types'], ['individual', 'News graphics'], ['studio', 'Graphic Studio'], ['pulse', 'Morning Pulse']], 'type'), sel([['', 'All styles'], ...STYLES.map(s => [String(s.id), s.name])], 'style')));
  const box = el('div'); m.append(box);
  function paint() {
    const L = Graphics.list.filter(g => (!f.type || g.kind === f.type) && (f.style === '' || (g.kind !== 'studio' && String(g.styleId) === f.style)) && (!f.q || (gTitle(g) + ' ' + Dt.long(g.dateISO)).toLowerCase().includes(f.q)));
    if (!L.length) { box.replaceChildren(el('div', { class: 'card empty' }, el('h3', {}, Graphics.list.length ? 'No graphics match' : 'No graphics yet'), el('p', {}, Graphics.list.length ? 'Clear the filters.' : 'Generate a graphic from a story or build a Morning Pulse bulletin and it will be kept here.'))); return; }
    box.replaceChildren(el('div', { class: 'lib' }, L.map(g => {
      const st = g.kind !== 'pulse' ? Stories.get(g.storyId) : null;
      return el('div', { class: 'card gcard' }, el('img', { src: g.thumb, alt: gTitle(g) }), el('div', { class: 'b' },
        el('div', { class: 't' }, gTitle(g)),
        el('div', { class: 'row', style: 'gap:6px;margin-bottom:6px' }, el('span', { class: 'chip' }, g.kind === 'pulse' ? 'Morning Pulse' : g.kind === 'studio' ? 'Graphic Studio' : 'News graphic'), el('span', { class: 'chip' }, g.kind === 'studio' ? studioSizeLabel(g.cfg.sizeId) : styleName(g.styleId)), g.version > 1 ? el('span', { class: 'chip' }, 'v' + g.version) : null),
        el('div', { class: 'muted small', style: 'margin-bottom:10px' }, g.kind === 'pulse' ? `Bulletin date: ${Dt.weekday(g.dateISO)}, ${Dt.long(g.dateISO)}` : (st ? 'Story: ' + st.headline.slice(0, 50) + (st.headline.length > 50 ? '…' : '') : 'Story deleted (graphic kept)'), el('br'), 'Created ' + Dt.stamp(g.createdAt)),
        el('div', { class: 'row', style: 'gap:6px' },
          el('button', { class: 'btn sm pri', onclick: async () => { try { const out = await exportBlob(g.kind, g.cfg, Brand.merge(g.brand, { exportWidthIndividual: Brand.current.exportWidthIndividual, exportWidthPulse: Brand.current.exportWidthPulse, exportQuality: Brand.current.exportQuality, exportFormat: Brand.current.exportFormat })); download(out.blob, `${g.kind === 'pulse' ? 'morning-pulse-' + g.dateISO : slug((g.brand && g.brand.outletName) || 'news') + '-' + slug(g.cfg.headline)}-${g.kind === 'studio' ? studioTemplate(g.cfg.templateId).id + '-' + g.cfg.sizeId : 'style' + g.styleId}-v${g.version || 1}.${out.ext}`); toast(`Downloaded ${out.w} × ${out.h} ${out.ext.toUpperCase()}`, 's'); } catch (e) { toast(e.message, 'e'); } } }, '⬇ Download'),
          el('button', { class: 'btn sm', onclick: () => { if (g.kind === 'pulse') { Pulse.draft = Object.assign(Pulse.blank(), clone(g.compose || {})); Pulse.sanitize(true); Pulse.save(); App.go('pulse'); } else App.go((g.kind === 'studio' ? 'studio/graphic/' : 'editor/graphic/') + g.id); } }, 'Edit / regenerate'),
          el('button', { class: 'btn sm danger', title: 'Delete this version', onclick: async () => { if (await confirmDialog('Delete this graphic?', 'Only this saved version is removed. The story and other versions are not affected.', 'Delete graphic')) { await DB.del('graphics', g.id); Graphics.list = Graphics.list.filter(x => x.id !== g.id); if (g.rev) await Sync.queueDelete('graphics', g.id); toast('Graphic deleted', 's'); paint(); } } }, '🗑'))));
    })));
  }
  paint();
}

/* ---------- Brand Settings ---------- */
function viewBrand(m) {
  const B = Brand.current; const ind = el('span', { class: 'saved-ind' }, '✓ Saved');
  m.append(pageHead('Brand Settings', 'Applies to every newly generated graphic. Saved graphics keep the branding they were made with.', [ind,
    el('button', { class: 'btn danger', onclick: async () => { if (await confirmDialog('Reset all brand settings?', 'Logos, colours, contact details and export options return to the defaults. Saved graphics are not changed.', 'Reset to default')) { await Brand.reset(); toast('Brand settings reset', 's'); route(); } } }, 'Reset to Default')]));
  let t; const persist = () => { if (typeof kitCheck === 'function') kitCheck(); clearTimeout(t); t = setTimeout(async () => { try { await Brand.save(); ind.classList.add('on'); setTimeout(() => ind.classList.remove('on'), 1500); } catch (e) { toast('Could not save settings: ' + e.message, 'e'); } preview(); }, 350); };
  const txt = (k, label, hint, type) => field(label, el('input', { type: type || 'text', value: B[k] == null ? '' : B[k], oninput: e => { B[k] = type === 'number' ? +e.target.value : e.target.value; persist(); } }), hint);
  const chk = (k, label) => el('label', { style: 'display:flex;gap:9px;align-items:center;margin-bottom:10px' }, el('input', { type: 'checkbox', checked: B[k], onchange: e => { B[k] = e.target.checked; persist(); } }), label);
  function logoBox(key, title, light) {
    const host = el('div');
    const draw = () => host.replaceChildren(el('b', {}, title), el('div', { class: 'logo-prev' + (light ? ' light' : '') }, B[key] ? el('img', { src: B[key], alt: title }) : el('span', { class: 'muted small' }, key === 'logoPrimary' ? 'Default wordmark (your outlet name) in use' : 'None. The primary logo is used')),
      el('div', { class: 'row' }, el('button', { class: 'btn sm', onclick: () => el('input', { type: 'file', accept: 'image/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { B[key] = await fileToDataURL(f, 900, true); draw(); persist(); toast('Logo updated', 's'); findColours(key); } catch (er) { toast(er.message, 'e'); } } }).click() }, B[key] ? 'Replace logo' : 'Upload logo'), B[key] ? el('button', { class: 'btn sm ghost', onclick: () => { B[key] = null; draw(); persist(); } }, 'Remove') : null));
    draw(); return host;
  }
  const colorEls = {};
  const colorIn = (k, label) => field(label, colorEls[k] = el('input', { type: 'color', value: B.colors[k], oninput: e => { B.colors[k] = e.target.value; persist(); } }));
  const ROLES = [['primary', 'Primary'], ['secondary', 'Secondary'], ['accent', 'Accent'], ['background', 'Background']];
  function setColor(k, hex) { B.colors[k] = hex; if (colorEls[k]) colorEls[k].value = hex; persist(); }
  // Colours found in the logo are only SUGGESTIONS: nothing changes until the person picks a role for a colour (or applies the suggested set).
  const palHost = el('div');
  async function findColours(key) {
    const src = B[key] || B.logoPrimary || B.logoAlt; if (!src) { palHost.replaceChildren(); return; }
    palHost.replaceChildren(el('p', { class: 'muted small' }, 'Reading colours from your logo…'));
    let pal; try { pal = await extractPalette(src, 6); } catch (e) { pal = { colors: [], neutrals: [] }; }
    const all = pal.colors.concat(pal.neutrals);
    if (!all.length) { palHost.replaceChildren(el('p', { class: 'muted small' }, 'No usable colours were found in this logo (it may be fully transparent or one flat shade). Pick your colours below.')); return; }
    const light = pal.neutrals.concat(pal.colors).filter(c => luminance(c.hex) > 0.85)[0];
    const sug = { primary: (pal.colors[0] || all[0]).hex, secondary: (pal.colors[1] || pal.colors[0] || all[0]).hex, accent: light ? light.hex : '#ffffff', background: toDarkTone((pal.colors[1] || pal.colors[0] || all[0]).hex, 0.08) };
    if (sug.secondary === sug.primary) sug.secondary = shade(sug.primary, -0.55);
    const apply = (role, hex, label) => { setColor(role, hex); const warn = role === 'primary' && luminance(hex) > 0.72 ? ' This colour is very light — white text on buttons and tags may be hard to read.' : ''; toast(`${label} colour set to ${hex.toUpperCase()}.${warn}`, warn ? 'e' : 's'); };
    const sw = c => el('div', { class: 'pal-sw' }, el('span', { class: 'pal-dot', style: 'background:' + c.hex, title: c.hex }), el('div', { class: 'pal-hex' }, c.hex.toUpperCase(), el('small', {}, Math.max(1, Math.round(c.share * 100)) + '% of logo')),
      el('div', { class: 'pal-btns' }, ROLES.map(([role, label]) => el('button', { class: 'btn sm', title: role === 'background' ? 'Used as a very dark version so white text stays readable' : '', onclick: () => apply(role, role === 'background' ? toDarkTone(c.hex, 0.09) : c.hex, label) }, label))));
    palHost.replaceChildren(el('div', { class: 'pal' }, el('h4', {}, 'Colours found in your logo'),
      el('p', { class: 'muted small' }, 'Nothing has changed yet. Choose what each colour should be used for, or apply the suggested set. “Background” uses a dark version of the colour so the white text in your graphics stays readable.'),
      el('div', { class: 'pal-list' }, pal.colors.map(sw), pal.neutrals.length ? el('div', { class: 'muted small', style: 'margin:8px 0 4px' }, 'Neutral shades') : null, pal.neutrals.map(sw)),
      el('div', { class: 'row', style: 'margin-top:10px' },
        el('button', { class: 'btn pri sm', onclick: () => { ROLES.forEach(([r]) => setColor(r, sug[r])); toast('Suggested brand colours applied. You can still change any of them.', 's'); } }, 'Apply suggested set'),
        el('span', { class: 'row', style: 'gap:4px' }, ROLES.map(([r, l]) => el('span', { class: 'pal-mini', style: 'background:' + sug[r], title: l + ' ' + sug[r].toUpperCase() }))),
        el('button', { class: 'btn sm ghost', onclick: () => palHost.replaceChildren() }, 'Keep my current colours'))));
  }
  const selIn = (k, label, opts, num) => field(label, el('select', { onchange: e => { B[k] = num ? +e.target.value : e.target.value; persist(); } }, opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return el('option', { value: v, selected: String(B[k]) === String(v) }, l); })));

  const kitHost = el('div', { class: 'kitcheck' });
  function kitCheck() {
    const c = B.colors, tones = STUDIO_TONES.map(t => studioPalette({ c }, t.id)), warns = [];
    const chk = (a, b, what) => { const r = contrastRatio(a, b); if (r < 3) warns.push(`${what}: contrast ${r.toFixed(1)}:1 is low — text may be hard to read.`); };
    tones.forEach((P, i) => { chk(P.ink, P.bg, STUDIO_TONES[i].name + ' tone text'); chk(P.onAccent, P.accent, STUDIO_TONES[i].name + ' tone label'); });
    kitHost.replaceChildren(el('div', { class: 'tonechips' }, tones.map((P, i) => el('div', { class: 'tonechip', style: `background:${P.bg};color:${P.ink}` }, el('b', {}, STUDIO_TONES[i].name), el('span', { style: `background:${P.accent};color:${P.onAccent}` }, 'Label')))),
      warns.length ? el('div', { class: 'warnbox', style: 'margin-top:10px' }, el('b', {}, '⚠ Readability'), el('ul', {}, warns.map(w => el('li', {}, w)))) : el('div', { class: 'okbox', style: 'margin-top:10px' }, '✓ All four Studio tones are readable with your colours.'));
  }
  m.append(el('div', { class: 'two', style: 'grid-template-columns:minmax(0,1fr) 340px' }, el('div', {},
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Logos'), el('div', { class: 'cols2' }, logoBox('logoPrimary', 'Primary logo (for dark backgrounds)', false), logoBox('logoAlt', 'Alternative logo (optional)', true)),
      slider('Logo display size', B.logoScale, 50, 160, 1, v => { B.logoScale = v; persist(); }, v => v + '%'),
      chk('useAltLogo', 'Use the alternative logo by default')),
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Brand identity'), txt('outletName', 'Outlet name', 'shown in the default logo and graphic labels'), (B.logoPrimary || B.logoAlt) ? el('div', { class: 'row', style: 'margin-bottom:10px' }, el('button', { class: 'btn sm', onclick: () => findColours('logoPrimary') }, '🎨 Find colours in my logo')) : null, palHost, el('div', { class: 'colorrow' }, colorIn('primary', 'Primary'), colorIn('secondary', 'Secondary'), colorIn('accent', 'Accent'), colorIn('background', 'Background')),
      el('div', { class: 'cols2' }, selIn('fontHead', 'Headline font', FONT_CHOICES.head), selIn('headWeight', 'Headline weight', [[500, 'Medium 500'], [600, 'Semi-bold 600'], [700, 'Bold 700'], [800, 'Extra-bold 800']], true)),
      el('div', { class: 'cols2' }, selIn('fontBody', 'Body font', FONT_CHOICES.body), selIn('bodyWeight', 'Body weight', [[400, 'Regular 400'], [500, 'Medium 500'], [600, 'Semi-bold 600']], true)),
      txt('tagline', 'Default tagline'), el('div', { class: 'cols3' }, txt('labelIndividual', 'News graphic label'), txt('mastheadText', 'Morning Pulse masthead'), txt('pulseLeadLabel', 'Pulse lead label')),
      el('div', { class: 'cols2' }, txt('pulseSubLabel', 'Supporting label'), txt('moreUpdatesLabel', '“More updates” label'))),
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Brand Kit v2 · Graphic Studio'),
      el('p', { class: 'muted small', style: 'margin:-6px 0 12px' }, 'These feed every Studio template. Light and dark surfaces are used by the Light and Ink/Dark tones.'),
      el('div', { class: 'cols2' }, colorIn('ink', 'Dark ink (text on light)'), colorIn('light', 'Light surface')),
      el('div', { class: 'cols2' }, txt('handle', 'Social handle', 'e.g. @pulsepointmedia, shown on Studio graphics'), selIn('cornerStyle', 'Corner style', [['sharp', 'Sharp'], ['soft', 'Soft'], ['round', 'Round']])),
      selIn('studioScale', 'Studio export quality', [[1, 'Standard — 1080 px (social ready)'], [1.5, 'High — 1.5×'], [2, 'Ultra — 2×']], true), kitHost),
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Contact & subscription'), el('div', { class: 'cols2' }, txt('whatsapp', 'WhatsApp number or link'), txt('email', 'Email address')),
      txt('footerHeadline', 'Footer headline'), txt('subMessage', 'Default subscription message'),
      el('div', { class: 'cols3' }, ['facebook', 'x', 'instagram', 'youtube', 'tiktok'].map(k => field(k === 'x' ? 'X / Twitter' : k[0].toUpperCase() + k.slice(1), el('input', { value: B.socials[k] || '', placeholder: 'https://…', oninput: e => { B.socials[k] = e.target.value; persist(); } })))),
      chk('showSocials', 'Show social links in the graphic footer')),
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Graphic settings'), el('div', { class: 'cols2' }, txt('readMoreLabel', 'Default Read More label'), txt('qrDefault', 'Default QR code destination', 'used when a story has no link')),
      txt('siteUrl', 'Public site address', hasOutletSite() ? 'Optional. Leave empty to use the Mediary address. Own domain? e.g. https://yourdomain.com — your newsroom is then at yourdomain.com/' + Org.current.slug : 'e.g. https://yourdomain.com — used for “our site” article links'),
      chk('showBell', 'Show notification (bell) icon'), chk('showFooter', 'Show footer'), chk('showQR', 'Show QR code (news graphics)'),
      el('div', { class: 'cols3' }, txt('exportWidthIndividual', 'News graphic width (px)', 'height keeps 2:3', 'number'), txt('exportWidthPulse', 'Morning Pulse width (px)', 'height keeps original ratio', 'number'),
        selIn('exportQuality', 'Export quality', [[1, 'Standard (1×)'], [1.5, 'High (1.5×)'], [2, 'Ultra (2×)']], true)),
      selIn('exportFormat', 'Export format', [['png', 'PNG (lossless, recommended)'], ['jpg', 'JPEG (smaller file)']])),
    storageCard()),
    el('div', {}, el('div', { class: 'card', style: 'position:sticky;top:14px' }, el('h3', {}, 'Live preview'), el('div', { class: 'muted small', style: 'margin:-6px 0 10px' }, 'Sample content with your current settings.'), pvI = el('canvas', { style: 'width:100%;border-radius:6px;margin-bottom:12px;display:block' }), pvP = el('canvas', { style: 'width:100%;border-radius:6px;display:block' })))));
  kitCheck(); preview();
}
let pvI, pvP;
const preview = debounce(async () => {
  if (!pvI || !pvI.isConnected) return; const b = Brand.current;
  const ph = { src: null, zoom: 1, x: 0, y: 0 };
  try {
    await renderTo(pvI, 'individual', { styleId: 0, headline: 'Sample headline shows your brand settings', summary: 'This is a sample summary so you can check colours, contact details and footer before generating a real graphic.', label: b.labelIndividual, dateISO: todayISO(), photo: ph, url: b.qrDefault }, b, 0.4);
    await renderTo(pvP, 'pulse', { styleId: 0, dateISO: todayISO(), slots: [{ headline: 'Sample lead headline for your bulletin', photo: ph }, { headline: 'Supporting story one', photo: ph }, { headline: 'Supporting story two', photo: ph }, { headline: 'Supporting story three', photo: ph }] }, b, 0.3);
  } catch (e) { }
}, 120);
function storageCard() {
  const card = el('div', { class: 'card' }, el('h3', {}, 'Storage & backup'));
  const stat = el('p', { class: 'muted small' }, DB.persistent ? 'Records and settings are saved in this browser’s IndexedDB and survive refreshes and restarts.' : 'Browser storage is blocked — data lasts only for this tab.');
  const note = el('p', { class: 'muted small' }, 'MVP limitation: data lives only in this browser on this computer. It is not a server database or cloud image storage — clearing site data, switching browser or device will not carry it over. Export a backup regularly.');
  const use = el('p', { class: 'muted small' });
  if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => { use.textContent = `Using about ${(e.usage / 1048576).toFixed(1)} MB. ` + ''; if (navigator.storage.persisted) navigator.storage.persisted().then(p => { use.textContent += p ? 'Browser has marked this storage as persistent.' : 'Storage may be cleared by the browser under disk pressure.'; }); }).catch(() => { });
  card.append(stat, use, note, el('div', { class: 'row' },
    el('button', { class: 'btn', onclick: async () => { const data = { app: 'mediary-newsroom', outlet: Org.current && Org.current.name, version: PP.VERSION, exportedAt: new Date().toISOString(), brand: Brand.current, stories: Stories.list, graphics: Graphics.list }; download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${slug(Brand.current.outletName || 'newsroom')}-backup-${todayISO()}.json`); toast('Backup downloaded', 's'); } }, '⬇ Export backup'),
    el('button', { class: 'btn', onclick: () => el('input', { type: 'file', accept: 'application/json,.json', onchange: async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text()); if (data.app !== 'pulsepoint-newsroom' && data.app !== 'mediary-newsroom') throw new Error('This is not a Mediary backup file.');
        if (!await confirmDialog('Import backup?', `This adds ${(data.stories || []).length} stories and ${(data.graphics || []).length} graphics (items with the same ID are overwritten) and replaces your brand settings.`, 'Import')) return;
        for (const s of data.stories || []) await DB.put('stories', s); for (const g of data.graphics || []) await DB.put('graphics', g);
        if (data.brand) { Brand.current = Brand.merge(DEFAULT_BRAND, data.brand); await Brand.save(); }
        await Stories.load(); await Graphics.load(); toast('Backup imported', 's'); route();
      } catch (er) { toast('Import failed: ' + er.message, 'e'); }
    } }).click() }, '⬆ Import backup')));
  return card;
}

