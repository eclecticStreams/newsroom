/* Mediary — The Frontpage editor (1.6.0). Replaces the earlier bulletin editor: 1 lead + 2 to 9 supporting stories, 15 styles, 4 tones, 4 sizes.
   The draft is still stored under the kv key 'pulseDraft', so drafts made in the earlier editor (styles 0-9) carry over unchanged. */
const FP_MAX_SUP = 9, FP_MIN_SUP = 2;
const Pulse = {
  draft: null,
  blank() { return { dateISO: todayISO(), styleId: 0, tone: 'dark', sizeId: 'portrait', numbers: true, lead: null, supports: [], ov: {}, brandOv: {} }; },
  async load() { const r = await DB.get('kv', 'pulseDraft'); this.draft = Object.assign(this.blank(), r ? r.value : {}); this.sanitize(true); },
  save: debounce(() => { DB.put('kv', { key: 'pulseDraft', value: Pulse.draft, updatedAt: Date.now() }).then(() => { if (typeof Sync !== 'undefined') Sync.schedule(); }).catch(() => { }); }, 250),
  eligible() { return Stories.list.filter(s => s.includeInPulse); },
  fromRecord(g) { // open a saved classic or current Frontpage graphic in the editor
    const c = clone(g.compose || {}), d = Object.assign(this.blank(), c); if (!(d.styleId >= 0 && d.styleId < FRONTPAGE_STYLES.length)) d.styleId = 0;
    if (!STUDIO_SIZES[d.sizeId]) d.sizeId = 'portrait'; if (!STUDIO_TONES.some(t => t.id === d.tone)) d.tone = 'dark'; delete d.partial; this.draft = d; this.sanitize(true); this.save();
  },
  sanitize(notify) { // drop selections whose story was deleted or switched off (records are never touched)
    const d = this.draft, ok = id => { const s = Stories.get(id); return s && s.includeInPulse; };
    if (!(d.styleId >= 0 && d.styleId < FRONTPAGE_STYLES.length)) d.styleId = 0; if (!STUDIO_SIZES[d.sizeId]) d.sizeId = 'portrait'; if (!STUDIO_TONES.some(t => t.id === d.tone)) d.tone = 'dark';
    if (typeof Ent !== 'undefined' && Org.current) { const st = Ent.styles(), tn = Ent.tones(); if (st.length && !st.some(x => x.id === d.styleId)) d.styleId = st[0].id; if (tn.length && !tn.some(x => x.id === d.tone)) d.tone = tn[0].id; }
    const before = (d.lead ? 1 : 0) + d.supports.length;
    if (d.lead && !ok(d.lead)) d.lead = null;
    d.supports = [...new Set(d.supports)].filter(ok).filter(id => id !== d.lead).slice(0, FP_MAX_SUP);
    const after = (d.lead ? 1 : 0) + d.supports.length;
    if (notify && after < before) setTimeout(() => toast(`${before - after} selected ${before - after === 1 ? 'story is' : 'stories are'} no longer available for The Frontpage and ${before - after === 1 ? 'was' : 'were'} removed.`, 'w'), 400);
  },
  slot(id) {
    const st = Stories.get(id); if (!st) return null; const o = this.draft.ov[id] || {};
    return { storyId: id, headline: (o.headline || '').trim() || st.headline, category: st.category, photo: { src: st.photo, zoom: o.zoom || 1, x: o.x || 0, y: o.y || 0 }, url: storyLink(st) };
  },
  cfg() { const d = this.draft; return { numbers: d.numbers !== false, styleId: d.styleId, tone: d.tone, sizeId: d.sizeId, dateISO: d.dateISO, slots: [d.lead, ...d.supports].filter(Boolean).map(i => this.slot(i)).filter(Boolean) }; },
  canExport() { const d = this.draft; return !!d.lead && d.supports.length >= FP_MIN_SUP; }
};

function viewPulse(m) {
  Pulse.sanitize(false); const D = Pulse.draft;
  m.append(pageHead('The Frontpage', 'Build a front page from stories saved in the News Manager: 1 lead and 2 to 9 supporting stories, in 15 styles and 4 sizes.', [
    el('button', { class: 'btn', onclick: async () => { if (await confirmDialog('Clear the front page?', 'This only removes your selections — no story is changed or deleted.', 'Clear selections')) { Pulse.draft = Object.assign(Pulse.blank(), { dateISO: D.dateISO, styleId: D.styleId, tone: D.tone, sizeId: D.sizeId }); Pulse.save(); App.go('pulse', true); } } }, 'Clear selections')]));
  const f = { q: '', cat: '' }, listBox = el('div'), composer = el('div'), pv = el('div', { class: 'pv prev' });
  const canvas = el('canvas'), warnHost = el('div'), readyHost = el('div'), info = el('div', { class: 'muted small', style: 'margin-top:8px' }), styleHost = el('div');
  let token = 0, wdOut;
  const eff = () => Brand.merge(Brand.current, D.brandOv);

  const cats = [...new Set(Pulse.eligible().map(s => s.category))];
  const q = el('input', { placeholder: 'Search eligible stories…', oninput: e => { f.q = e.target.value.toLowerCase(); paintList(); } });
  const cat = el('select', { onchange: e => { f.cat = e.target.value; paintList(); } }, el('option', { value: '' }, 'All categories'), cats.map(c => el('option', { value: c }, c)));
  const hidden = Stories.list.length - Pulse.eligible().length;
  const left = el('div', {}, el('div', { class: 'card' }, el('h3', {}, 'Eligible stories'), el('div', { class: 'muted small', style: 'margin:-6px 0 10px' }, 'Only stories marked “Include in The Frontpage” appear here.'),
    el('div', { class: 'row', style: 'margin-bottom:12px' }, el('div', { class: 'grow' }, q), cat), listBox,
    hidden > 0 ? el('p', { class: 'muted small' }, `${hidden} saved ${hidden === 1 ? 'story is' : 'stories are'} not marked for The Frontpage. `, el('a', { href: '#news' }, 'Manage in News Manager')) : null));
  function paintList() {
    const L = Pulse.eligible().filter(s => (!f.q || (s.headline + ' ' + s.summary).toLowerCase().includes(f.q)) && (!f.cat || s.category === f.cat));
    if (!L.length) { listBox.replaceChildren(el('div', { class: 'empty', style: 'padding:24px 6px' }, el('h3', {}, Pulse.eligible().length ? 'No stories match' : 'No eligible stories yet'), el('p', {}, Pulse.eligible().length ? 'Clear the search or category filter.' : 'Open a story in the News Manager and switch on “Include in The Frontpage”.'), Pulse.eligible().length ? null : el('a', { class: 'btn', href: '#news' }, 'Go to News Manager'))); return; }
    listBox.replaceChildren(...L.map(s => {
      const isLead = D.lead === s.id, si = D.supports.indexOf(s.id), sel = isLead || si >= 0;
      return el('div', { class: 'scard' + (sel ? ' sel' : '') }, thumbImg(s.photo, 'thumb'),
        el('div', { class: 'grow', style: 'min-width:0' }, el('div', { class: 't' }, s.headline), el('div', { class: 'muted small' }, s.category + ' · ' + Dt.short(s.pubDate)),
          el('div', { class: 'row', style: 'gap:6px;margin:5px 0' }, statusChip(s.status, s), !s.photo ? el('span', { class: 'chip', title: 'A placeholder is shown on the graphic' }, 'No photo') : null),
          el('div', { class: 'row', style: 'gap:6px' },
            isLead ? el('span', { class: 'chip pub' }, '★ Lead') : el('button', { class: 'btn sm', onclick: () => setLead(s.id) }, D.lead ? 'Make lead' : 'Set as lead'),
            si >= 0 ? el('span', { class: 'chip pub' }, 'Supporting #' + (si + 1)) : (!isLead ? el('button', { class: 'btn sm', onclick: () => addSupport(s.id) }, '+ Supporting') : null),
            sel ? el('button', { class: 'btn sm ghost', onclick: () => removeStory(s.id) }, 'Remove') : null)));
    }));
  }
  function setLead(id) { D.supports = D.supports.filter(x => x !== id); const had = D.lead; D.lead = id; changed(); if (had && had !== id) toast('Lead replaced — the previous lead story is back in the list.', 'i'); }
  function addSupport(id) {
    if (D.lead === id) { toast('That story is already the lead. A story can appear only once.', 'w'); return; }
    if (D.supports.includes(id)) return;
    if (D.supports.length >= FP_MAX_SUP) { toast(`A front page holds 1 lead and up to ${FP_MAX_SUP} supporting stories. Remove one first.`, 'w'); return; }
    D.supports.push(id); changed();
  }
  function removeStory(id) { if (D.lead === id) D.lead = null; D.supports = D.supports.filter(x => x !== id); changed(); }
  function move(i, dir) { const j = i + dir; if (j < 0 || j >= D.supports.length) return; [D.supports[i], D.supports[j]] = [D.supports[j], D.supports[i]]; changed(); }
  function changed() { Pulse.save(); paintList(); paintComposer(); refresh(); }

  function slotCard(id, label, isLead, idx) {
    const st = Stories.get(id), o = D.ov[id] = D.ov[id] || {}, ph = { src: st.photo, zoom: o.zoom || 1, x: o.x || 0, y: o.y || 0 };
    const head = el('div', { class: 'slothead' }, el('span', { class: 'grow' }, label),
      !isLead ? [el('button', { class: 'iconbtn', title: 'Move up', disabled: idx === 0, onclick: () => move(idx, -1) }, '↑'), el('button', { class: 'iconbtn', title: 'Move down', disabled: idx === D.supports.length - 1, onclick: () => move(idx, 1) }, '↓')] : null,
      el('button', { class: 'iconbtn', title: 'Remove from the front page', onclick: () => removeStory(id) }, '✕'));
    const adj = el('details', { style: 'margin:8px 0 0' }, el('summary', {}, 'Adjust photo'), photoControls(ph, () => { o.zoom = ph.zoom; o.x = ph.x; o.y = ph.y; Pulse.save(); sched(); }, { hideUpload: true }));
    return el('div', { class: 'slot' + (isLead ? ' lead' : '') }, head,
      el('div', { class: 'row', style: 'align-items:flex-start;flex-wrap:nowrap' }, thumbImg(st.photo), el('div', { class: 'grow', style: 'min-width:0' }, el('div', { class: 'muted small' }, st.category + ' · original: ' + st.headline.slice(0, 70) + (st.headline.length > 70 ? '…' : '')))),
      el('div', { style: 'margin-top:8px' }, field('Headline for this front page', el('textarea', { rows: 2, placeholder: st.headline, oninput: e => { o.headline = e.target.value; Pulse.save(); sched(); } }, o.headline || ''), 'blank = story headline')), adj);
  }
  function toneBtns() {
    const w = el('div', { class: 'tones' }), paint = c => w.replaceChildren(...studioTonesAllowed(D.tone).map(t => el('button', { type: 'button', class: 'toneb' + (t.id === c ? ' on' : ''), title: t.blurb, onclick: () => { paint(t.id); D.tone = t.id; Pulse.save(); sched(); paintStyles(); } }, t.name))); paint(D.tone); return w;
  }
  let stTimer;
  function paintStyles() { // 15 style cards, thumbnails drawn with sample content in the chosen size and tone
    const n = Math.max(3, Math.min(FRONTPAGE_MAX, (D.lead ? 1 : 0) + D.supports.length || 6)); const z = STUDIO_SIZES[D.sizeId];
    const cards = Ent.stylesVisible().map(s => { const cv = el('canvas'); const lk = !Ent.planStyleOk('frontpage', s.id); const c = el('button', { type: 'button', class: 'tcard' + (s.id === D.styleId ? ' on' : '') + (lk ? ' locked' : ''), title: lk ? 'Not included in your plan' : s.blurb, onclick: () => { if (lk) return Ent.upsellTemplate('Frontpage style “' + s.name + '”'); D.styleId = s.id; Pulse.save(); cards.forEach(x => x.classList.toggle('on', +x.dataset.sid === s.id)); sched(); } }, lk ? el('span', { class: 'lockchip' }, '🔒 Plan') : null, el('div', { class: 'tth', style: `aspect-ratio:${z.w}/${z.h};max-height:190px` }, cv), el('b', {}, s.id + ' · ' + s.name), el('span', { class: 'muted small' }, s.from === 'paper' ? 'Newspaper front' : s.from === 'new' ? 'New' : 'Classic')); c._cv = cv; c.dataset.sid = s.id; return c; });
    styleHost.replaceChildren(el('div', { class: 'stg', style: 'grid-template-columns:repeat(auto-fill,minmax(130px,1fr))' }, cards));
    clearTimeout(stTimer); const run = ++token; stTimer = setTimeout(async () => { const b = eff(); for (const c of cards) { if (!c.isConnected) return; try { await frontpageThumb(c._cv, +c.dataset.sid, D.tone, D.sizeId, b, n, 150); } catch (e) { } } }, 60);
  }
  function paintComposer() {
    Pulse.sanitize(false);
    const sup = D.supports.map((id, i) => slotCard(id, 'Supporting story ' + (i + 1), false, i));
    if (D.supports.length < FP_MAX_SUP) sup.push(el('div', { class: 'slot empty-slot' }, D.supports.length < FP_MIN_SUP ? `Supporting story ${D.supports.length + 1} — choose from the list` : `Optional: add up to ${FP_MAX_SUP - D.supports.length} more supporting ${FP_MAX_SUP - D.supports.length === 1 ? 'story' : 'stories'}`));
    composer.replaceChildren(
      el('div', { class: 'card', style: 'margin-bottom:14px' }, el('h3', {}, 'Front page'),
        field('Publication date', el('input', { type: 'date', value: D.dateISO, oninput: e => { if (!e.target.value) return; D.dateISO = e.target.value; wdOut.textContent = Dt.weekday(D.dateISO) + ' · ' + Dt.long(D.dateISO); Pulse.save(); sched(); } })),
        wdOut = el('div', { style: 'margin:-4px 0 14px;font-weight:700;color:var(--red2)' }, Dt.weekday(D.dateISO) + ' · ' + Dt.long(D.dateISO)),
        el('div', { class: 'f' }, el('span', {}, 'Size'), studioSegSizes(D.sizeId, v => { D.sizeId = v; Pulse.save(); sched(); paintStyles(); })),
        el('div', { class: 'f' }, el('span', {}, 'Tone'), toneBtns()),
        el('label', { class: 'chk', style: 'display:flex;gap:8px;align-items:center;margin:2px 0 12px' }, el('input', { type: 'checkbox', checked: D.numbers !== false, onchange: e => { D.numbers = e.target.checked; Pulse.save(); sched(); paintStyles(); } }), el('span', {}, 'Show story numbers (1, 2, 3…)')),
        el('div', { class: 'f' }, el('span', {}, 'Layout shortcut'), el('button', { type: 'button', class: 'btn sm', title: 'The original Frontpage structure', onclick: onePlusThree }, '1 lead + 3 stories')),
        el('div', { class: 'f' }, el('span', {}, 'Style'), styleHost)),
      D.lead ? slotCard(D.lead, 'Lead story', true) : el('div', { class: 'slot empty-slot lead' }, 'Lead story — choose from the list'),
      ...sup, ovDetails());
    paintStyles();
  }
  function ovDetails() {
    const b = Brand.current, host = el('div', { style: 'margin-top:10px' });
    [['mastheadText', 'Masthead text'], ['pulseLeadLabel', 'Lead label']].forEach(([k, l]) => host.append(field(l, el('input', { value: D.brandOv[k] != null ? D.brandOv[k] : b[k], oninput: e => { D.brandOv[k] = e.target.value; Pulse.save(); sched(); } }))));
    host.append(el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, el('input', { type: 'checkbox', checked: !!(D.brandOv.watermark || b.watermark || {}).on, onchange: e => { if (e.target.checked === !!(b.watermark && b.watermark.on)) delete D.brandOv.watermark; else D.brandOv.watermark = { on: e.target.checked }; Pulse.save(); sched(); } }), 'Show watermark'));
    host.append(el('button', { class: 'btn sm ghost', onclick: () => { D.brandOv = {}; Pulse.save(); paintComposer(); sched(); } }, 'Clear overrides'));
    return el('details', {}, el('summary', {}, 'Override brand settings for this front page'), host);
  }
  function paintReady() {
    const n = Pulse.eligible().length, need = [], total = (D.lead ? 1 : 0) + D.supports.length;
    if (n < 3) need.push(`Only ${n} eligible ${n === 1 ? 'story' : 'stories'} saved — a front page needs at least 3 (1 lead + 2 supporting). Mark ${3 - n} more with “Include in The Frontpage” in the News Manager.`);
    if (!D.lead) need.push('Choose a lead story.');
    if (D.supports.length < FP_MIN_SUP) need.push(`Choose ${FP_MIN_SUP - D.supports.length} more supporting ${FP_MIN_SUP - D.supports.length === 1 ? 'story' : 'stories'}.`);
    readyHost.replaceChildren(Pulse.canExport() ? el('div', { class: 'okbox' }, `✓ Ready — 1 lead + ${D.supports.length} supporting ${D.supports.length === 1 ? 'story' : 'stories'}.`) : el('div', { class: 'warnbox' }, el('b', {}, `Not ready yet (${total} chosen, minimum 3)`), el('ul', {}, need.map(t => el('li', {}, t)))));
  }
  async function refresh() {
    paintReady(); const my = ++token; const cfg = Pulse.cfg(), b = eff();
    if (!cfg.slots.length) { const c = canvas.getContext('2d'); c.clearRect(0, 0, canvas.width, canvas.height); warnHost.replaceChildren(); info.textContent = 'Choose a lead story to see the preview.'; return; }
    try { const prep = await prepare('frontpage', cfg, b); if (my !== token) return; const z = sizeOf('frontpage', cfg); const w = drawPrepared(canvas, prep, Math.min(0.6, 760 / Math.max(z.w, z.h))); warnHost.replaceChildren(warningsBox(w)); } catch (e) { warnHost.replaceChildren(el('div', { class: 'warnbox' }, 'Preview failed: ' + e.message)); }
    const z = sizeOf('frontpage', cfg), s = exportScale('frontpage', b); info.textContent = `${studioSizeLabel(D.sizeId)} · export ${Math.round(z.w * s)} × ${Math.round(z.h * s)} px · change in Brand Settings`;
  }
  const sched = debounce(refresh, 50);
  function titleOf() { return 'The Frontpage'; }
  async function saveRecord() {
    if (!Pulse.canExport()) { toast(D.lead ? 'Add at least 2 supporting stories first.' : 'Choose a lead story first.', 'w'); return null; }
    try {
      const b = eff(), cfg = Pulse.cfg(), thumb = await makeThumb('frontpage', cfg, b), same = Graphics.list.filter(g => g.kind === 'frontpage' && g.dateISO === D.dateISO);
      const rec = { id: uid('gfx'), kind: 'frontpage', storyId: D.lead, title: titleOf(), styleId: D.styleId, createdAt: Date.now(), dateISO: D.dateISO, cfg: clone(cfg), compose: clone(D), brand: clone(b), thumb, version: same.length + 1, parentId: null };
      await Graphics.add(rec); toast(`The Frontpage for ${Dt.long(D.dateISO)} saved to the library (version ${rec.version})`, 's'); return rec;
    } catch (e) { toast('Could not save: ' + e.message, 'e'); return null; }
  }
  async function dlPdf() {
    const rec = await saveRecord(); if (!rec) return;
    try { const out = await exportPdf('frontpage', rec.cfg, Brand.merge(rec.brand, { studioScale: Brand.current.studioScale, exportQuality: Brand.current.exportQuality, exportFormat: Brand.current.exportFormat })); download(out.blob, `frontpage-${rec.dateISO}-style${rec.styleId}-${rec.cfg.tone}-${rec.cfg.sizeId}-v${rec.version}.pdf`); toast('Downloaded PDF', 's'); } catch (e) { toast(e.message, 'e'); }
  }
  function onePlusThree() { // the original Frontpage structure: 1 lead + 3 supporting
    const pool = Pulse.eligible().map(s => s.id).filter(id => id !== D.lead);
    if (!D.lead) D.lead = pool.shift() || null;
    const keep = D.supports.filter(id => id !== D.lead).slice(0, 3); for (const id of pool) { if (keep.length >= 3) break; if (!keep.includes(id)) keep.push(id); }
    D.supports = keep; Pulse.save(); paintComposer(); sched();
    toast(keep.length >= FP_MIN_SUP ? `Set to 1 lead + ${keep.length} supporting` + (keep.length < 3 ? ' (only ' + keep.length + ' eligible stories saved)' : '') : 'Not enough eligible stories yet.', keep.length >= FP_MIN_SUP ? 's' : 'w');
  }
  async function dl(all) {
    const rec = await saveRecord(); if (!rec) return;
    try {
      for (const sid of (all ? STUDIO_SIZE_LIST : [rec.cfg.sizeId])) {
        const cfg = Object.assign({}, rec.cfg, { sizeId: sid }), out = await exportBlob('frontpage', cfg, Brand.merge(rec.brand, { studioScale: Brand.current.studioScale, exportQuality: Brand.current.exportQuality, exportFormat: Brand.current.exportFormat }));
        download(out.blob, `frontpage-${rec.dateISO}-style${rec.styleId}-${rec.cfg.tone}-${sid}-v${rec.version}.${out.ext}`); if (!all) toast(`Downloaded ${out.w} × ${out.h} ${out.ext.toUpperCase()}`, 's');
      }
      if (all) toast('Downloaded all 4 sizes', 's');
    } catch (e) { toast(e.message, 'e'); }
  }
  pv.append(el('div', { class: 'row', style: 'margin-bottom:12px' }, el('button', { class: 'btn pri', onclick: () => dl(false) }, '⬇ Download this size'), el('button', { class: 'btn', onclick: () => dl(true) }, '⬇ All 4 sizes'), el('button', { class: 'btn', onclick: dlPdf }, '⬇ PDF'), el('button', { class: 'btn', onclick: saveRecord }, 'Save to Library')),
    el('div', { class: 'canvas-wrap' }, canvas), info, readyHost, warnHost);
  m.append(el('div', { class: 'pulse' }, el('div', { class: 'pl' }, left, composer), pv));
  paintList(); paintComposer(); refresh(); App.cleanup = () => { token++; clearTimeout(stTimer); };
}
