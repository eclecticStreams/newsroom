/* Mediary — Graphics Library, Brand Settings, boot. (The Frontpage editor is in app-frontpage.js.) */

/* ---------- Graphics Library ---------- */
function viewLibrary(m) {
  m.append(pageHead('Graphics Library', 'Every saved graphic is kept. Re-download or open one to create a new version.', []));
  const f = { q: '', type: '', style: '' };
  const q = el('input', { placeholder: 'Search by story or date…', oninput: e => { f.q = e.target.value.toLowerCase(); paint(); } });
  const sel = (opts, key) => el('select', { onchange: e => { f[key] = e.target.value; paint(); } }, opts.map(([v, l]) => el('option', { value: v }, l)));
  m.append(el('div', { class: 'toolbar' }, el('div', { class: 'grow' }, q), sel([['', 'All types'], ['individual', 'News graphics'], ['studio', 'Graphic Studio'], ['frontpage', 'The Frontpage'], ['pulse', 'Frontpage (classic)']], 'type'), sel([['', 'All styles'], ...STYLES.map(s => [String(s.id), s.name])], 'style')));
  const box = el('div'); m.append(box); const pg = Pager.make('library', 24);
  function paint() {
    const L = pg.apply(Graphics.list.filter(g => (!f.type || g.kind === f.type) && (f.style === '' || (g.kind !== 'studio' && g.kind !== 'frontpage' && String(g.styleId) === f.style)) && (!f.q || (gTitle(g) + ' ' + Dt.long(g.dateISO)).toLowerCase().includes(f.q))), paint, JSON.stringify(f));
    if (!L.length) { box.replaceChildren(el('div', { class: 'card empty' }, el('h3', {}, Graphics.list.length ? 'No graphics match' : 'No graphics yet'), el('p', {}, Graphics.list.length ? 'Clear the filters.' : 'Generate a graphic from a story or build a Frontpage and it will be kept here.'))); return; }
    pg.put(box, el('div', { class: 'lib' }, L.map(g => {
      const st = g.kind !== 'pulse' && g.kind !== 'frontpage' ? Stories.get(g.storyId) : null;
      return el('div', { class: 'card gcard' }, el('img', { src: g.thumb, alt: gTitle(g) }), el('div', { class: 'b' },
        el('div', { class: 't' }, gTitle(g)),
        el('div', { class: 'row', style: 'gap:6px;margin-bottom:6px' }, el('span', { class: 'chip' }, g.kind === 'pulse' ? 'Frontpage' : g.kind === 'frontpage' ? 'The Frontpage' : g.kind === 'studio' ? 'Graphic Studio' : 'News graphic'), el('span', { class: 'chip' }, g.kind === 'studio' || g.kind === 'frontpage' ? studioSizeLabel(g.cfg.sizeId || 'portrait') : styleName(g.styleId)), g.version > 1 ? el('span', { class: 'chip' }, 'v' + g.version) : null),
        el('div', { class: 'muted small', style: 'margin-bottom:10px' }, g.kind === 'pulse' || g.kind === 'frontpage' ? `Front page date: ${Dt.weekday(g.dateISO)}, ${Dt.long(g.dateISO)}` : (st ? 'Story: ' + st.headline.slice(0, 50) + (st.headline.length > 50 ? '…' : '') : 'Story deleted (graphic kept)'), el('br'), 'Created ' + Dt.stamp(g.createdAt)),
        el('div', { class: 'row', style: 'gap:6px' },
          el('button', { class: 'btn sm pri', onclick: async () => { try { const out = await exportBlob(g.kind, g.cfg, Brand.merge(g.brand, { studioScale: Brand.current.studioScale, exportWidthIndividual: Brand.current.exportWidthIndividual, exportWidthPulse: Brand.current.exportWidthPulse, exportQuality: Brand.current.exportQuality, exportFormat: Brand.current.exportFormat })); download(out.blob, `${g.kind === 'pulse' ? 'frontpage-' + g.dateISO : g.kind === 'frontpage' ? 'frontpage-' + g.dateISO : slug((g.brand && g.brand.outletName) || 'news') + '-' + slug(g.cfg.headline)}-${g.kind === 'studio' ? studioTemplate(g.cfg.templateId).id + '-' + g.cfg.sizeId : g.kind === 'frontpage' ? 'style' + g.styleId + '-' + g.cfg.tone + '-' + g.cfg.sizeId : 'style' + g.styleId}-v${g.version || 1}.${out.ext}`); toast(`Downloaded ${out.w} × ${out.h} ${out.ext.toUpperCase()}`, 's'); } catch (e) { toast(e.message, 'e'); } } }, '⬇ Download'),
          el('button', { class: 'btn sm', onclick: () => { if (g.kind === 'pulse' || g.kind === 'frontpage') { Pulse.fromRecord(g); App.go('pulse'); } else App.go((g.kind === 'studio' ? 'studio/graphic/' : 'editor/graphic/') + g.id); } }, 'Edit / regenerate'),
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
  const txt = (k, label, hint, type) => field(label, el('input', Object.assign({ type: type || 'text', value: B[k] == null ? '' : B[k], oninput: e => { B[k] = type === 'number' ? +e.target.value : e.target.value; persist(); } }, brandLocked(k) ? { disabled: true } : {})), brandLocked(k) ? '🔒 Part of the full Brand Kit (higher plan)' : hint);
  const chk = (k, label) => el('label', { style: 'display:flex;gap:9px;align-items:center;margin-bottom:10px' }, el('input', { type: 'checkbox', checked: B[k], onchange: e => { B[k] = e.target.checked; persist(); } }), label);
  function logoBox(key, title, light) {
    const host = el('div');
    const draw = () => host.replaceChildren(el('b', {}, title), el('div', { class: 'logo-prev' + (light ? ' light' : '') }, B[key] ? el('img', { src: B[key], alt: title }) : el('span', { class: 'muted small' }, key === 'logoPrimary' ? 'Default wordmark (your outlet name) in use' : 'None. The primary logo is used')),
      el('div', { class: 'row' }, el('button', Object.assign({ class: 'btn sm' }, brandLocked(key) ? { disabled: true, title: 'Part of the full Brand Kit (higher plan)' } : {}, { onclick: () => el('input', { type: 'file', accept: 'image/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { B[key] = await fileToDataURL(f, 900, true); draw(); persist(); toast('Logo updated', 's'); findColours(key); } catch (er) { toast(er.message, 'e'); } } }).click() }), brandLocked(key) ? '🔒 Alternative logo' : B[key] ? 'Replace logo' : 'Upload logo'), B[key] ? el('button', { class: 'btn sm ghost', onclick: () => { B[key] = null; draw(); persist(); } }, 'Remove') : null));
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
  /* a setting one level down, e.g. watermark.position */
  function sub(group, k, label, type, hint, placeholder) {
    const cur = (B[group] || {})[k], put = v => { B[group] = Object.assign({}, B[group], { [k]: v }); persist(); };
    if (type === 'checkbox') return el('label', { style: 'display:flex;gap:9px;align-items:center;margin-bottom:10px' }, el('input', { type: 'checkbox', checked: !!cur, 'data-k': group + '.' + k, onchange: e => put(e.target.checked) }), label);
    if (Array.isArray(type)) return field(label, el('select', { 'data-k': group + '.' + k, onchange: e => put(e.target.value) }, type.map(([v, l]) => el('option', { value: v, selected: cur === v }, l))), hint);
    return field(label, el('input', { type, value: cur || '', placeholder: placeholder || '', 'data-k': group + '.' + k, oninput: e => put(e.target.value) }), hint);
  }
  function iconBox() {
    const host = el('div', { style: 'margin-top:12px' });
    const draw = () => host.replaceChildren(el('b', {}, 'Square logo (required)'), el('div', { class: 'logo-prev' }, B.brandIcon ? el('img', { src: B.brandIcon, alt: 'Square logo' }) : el('span', { class: 'muted small' }, 'Not added yet')),
      el('p', { class: B.brandIcon ? 'muted small' : 'warnbox small', style: 'margin:6px 0' }, B.brandIcon ? 'Used on the Frontpage, graphics and your reader app.' : 'You need this before you can download graphics. Square, at least 300 × 300 (800 × 800 is best).'),
      el('div', { class: 'row' }, el('button', { class: 'btn sm', onclick: () => el('input', { type: 'file', accept: 'image/*', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { B.brandIcon = await readSquareLogo(f); draw(); persist(); toast('Square logo updated', 's'); } catch (er) { toast(er.message, 'e'); } } }).click() }, B.brandIcon ? 'Replace square logo' : 'Upload square logo')));
    draw(); return host;
  }
  function copyCard() {
    const others = Org.list.filter(o => o.id !== Org.current.id && o.id !== 'local');
    const sel = el('select', { 'aria-label': 'Outlet to copy from' }, others.map(o => el('option', { value: o.id }, o.name)));
    const go = el('button', { class: 'btn sm', onclick: async () => {
      const from = others.find(o => o.id === sel.value); if (!from) return;
      if (!await confirmDialog(`Copy the look of ${from.name}?`, `Logos, colours, fonts, QR colour and watermark of ${Org.current.name} are replaced. Its name, contacts, handles and links stay as they are.`, 'Copy look')) return;
      go.disabled = true;
      try {
        const rows = await Rest.get('settings', 'select=value&key=eq.brand&org_id=eq.' + encodeURIComponent(from.id));
        const src = rows && rows[0] && rows[0].value;
        if (!src) { toast(`${from.name} has no saved Brand Kit yet.`, 'w'); return; }
        const theirs = Brand.merge(DEFAULT_BRAND, src);
        BRAND_LOOK_KEYS.filter(k => !brandLocked(k)).forEach(k => { B[k] = clone(theirs[k]); });
        await Brand.save(); toast(`Copied the look of ${from.name}`, 's'); route();
      } catch (e) { toast('Could not copy: ' + e.message, 'e'); } finally { go.disabled = false; }
    } }, 'Copy look');
    return el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Copy from another outlet'), el('p', { class: 'muted small', style: 'margin:-6px 0 12px' }, 'Start from the look of another outlet you belong to.'), el('div', { class: 'row', style: 'gap:8px' }, sel, go));
  }
  const selIn = (k, label, opts, num) => field(label, el('select', Object.assign({ onchange: e => { B[k] = num ? +e.target.value : e.target.value; persist(); } }, brandLocked(k) ? { disabled: true } : {}), opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return el('option', { value: v, selected: String(B[k]) === String(v) }, l); })), brandLocked(k) ? '🔒 Part of the full Brand Kit (higher plan)' : undefined);

  const kitHost = el('div', { class: 'kitcheck' });
  function kitCheck() {
    const c = B.colors, tones = STUDIO_TONES.map(t => studioPalette({ c }, t.id)), warns = [];
    const chk = (a, b, what) => { const r = contrastRatio(a, b); if (r < 3) warns.push(`${what}: contrast ${r.toFixed(1)}:1 is low — text may be hard to read.`); };
    tones.forEach((P, i) => { chk(P.ink, P.bg, STUDIO_TONES[i].name + ' tone text'); chk(P.onAccent, P.accent, STUDIO_TONES[i].name + ' tone label'); });
    kitHost.replaceChildren(el('div', { class: 'tonechips' }, tones.map((P, i) => el('div', { class: 'tonechip', style: `background:${P.bg};color:${P.ink}` }, el('b', {}, STUDIO_TONES[i].name), el('span', { style: `background:${P.accent};color:${P.onAccent}` }, 'Label')))),
      warns.length ? el('div', { class: 'warnbox', style: 'margin-top:10px' }, el('b', {}, '⚠ Readability'), el('ul', {}, warns.map(w => el('li', {}, w)))) : el('div', { class: 'okbox', style: 'margin-top:10px' }, '✓ All four Studio tones are readable with your colours.'));
  }
  /* 1.34.0: the reader app. Icons are drawn here from the outlet's own mark, so each outlet's app looks like the outlet. */
  async function makeIcons() {
    const a = B.siteApp, c = B.colors, bg = a.bg === 'white' ? '#ffffff' : a.bg === 'accent' ? c.primary : c.secondary;
    const light = contrastRatio(bg, '#ffffff') < contrastRatio(bg, '#111111');
    const mark = await loadImage(B.brandIcon || (light ? B.logoAlt || B.logoPrimary : B.logoPrimary || B.logoAlt));
    const draw = size => { const cv = el('canvas'); cv.width = cv.height = size; const x = cv.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, size, size);
      if (mark && mark.width) { const k = Math.min(size * 0.64 / mark.width, size * 0.56 / mark.height); x.drawImage(mark, (size - mark.width * k) / 2, (size - mark.height * k) / 2, mark.width * k, mark.height * k); }
      else { x.fillStyle = light ? '#111111' : '#ffffff'; x.font = '800 ' + Math.round(size * 0.5) + 'px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText((B.outletName || Org.current.name || 'N').trim().charAt(0).toUpperCase(), size / 2, size * 0.53); }
      return cv.toDataURL('image/png'); };
    B.siteApp = Object.assign({}, B.siteApp, { icon192: draw(192), icon512: draw(512) });
  }
  function siteStyles() {
    if (!hasOutletSite()) return null;
    const host = el('div', { class: 'card', style: 'margin-bottom:16px', id: 'sitestyle' });
    const draw = () => { const cur = B.siteStyle || 'classic', home = outletHomeUrl(); host.replaceChildren(
      el('h3', {}, 'Public site style'),
      el('p', { class: 'muted small' }, 'How your public site looks to readers. It uses your logo and colours.'),
      el('div', { class: 'stylepick' }, SITE_STYLES.map(([id, name, note]) => el('div', { class: 'styleopt' + (cur === id ? ' on' : '') },
        el('label', {}, el('input', { type: 'radio', name: 'sitestyle', value: id, checked: cur === id, onchange: () => { B.siteStyle = id; persist(); draw(); } }),
          el('span', { class: 'mini mini-' + id, 'aria-hidden': 'true', style: `--p:${B.colors.primary};--s:${B.colors.secondary}` }, el('i'), el('i'), el('i'), el('i'), el('i'), el('i')),
          el('b', {}, name), el('small', { class: 'muted' }, note)),
        home ? el('a', { class: 'small', href: home + '?style=' + id, target: '_blank', rel: 'noopener' }, 'Preview ↗') : null))),
      el('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Your public site changes a few minutes after syncing.')); };
    draw(); return host;
  }
  /* notices readers see under the bell on the public site (v1.39.0) */
  function readerNotices() {
    const host = el('div', { class: 'card', style: 'margin-bottom:16px', id: 'notices' });
    const today = () => new Date(Date.now() + 3600000).toISOString().slice(0, 10);
    const draw = () => {
      const list = Array.isArray(B.siteNotices) ? B.siteNotices : [];
      const title = el('input', { maxlength: 100, placeholder: 'e.g. Election results: live updates from 8 pm', 'data-n': 'title' }), text = el('textarea', { rows: 2, maxlength: 300, 'data-n': 'text' });
      const link = el('input', { type: 'url', maxlength: 300, placeholder: 'https://…', 'data-n': 'link' }), until = el('input', { type: 'date', min: today(), 'data-n': 'until' });
      const add = el('button', { type: 'button', class: 'btn pri' }, 'Post notice');
      add.onclick = () => {
        if (!title.value.trim()) { toast('Write a title for the notice.', 'w'); return; }
        const l = link.value.trim(); if (l && !/^https:\/\//i.test(l)) { toast('The link must start with https://', 'w'); return; }
        B.siteNotices = [{ id: Date.now().toString(36), at: Date.now(), title: title.value.trim(), text: text.value.trim(), link: l, until: until.value }, ...list].slice(0, 5); persist(); draw(); toast('Notice posted', 's');
      };
      host.replaceChildren(el('h3', {}, 'Reader notifications'), el('p', { class: 'muted small' }, 'Readers see a bell on your public site. New stories appear there by themselves; post a notice for anything else. Up to 5, newest first. It shows inside the site; it is not a phone push alert.'),
        ...list.map(n => el('div', { class: 'occ-row', 'data-notice': '1' }, el('div', {}, el('b', {}, n.title), el('div', { class: 'muted small' }, n.until ? (n.until < today() ? 'Ended ' : 'Until ') + n.until : 'Until you remove it')),
          el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { B.siteNotices = list.filter(x => x !== n); persist(); draw(); } }, 'Remove'))),
        field('Title', title), field('Message', text, 'optional'), el('div', { class: 'cols2' }, field('Link', link, 'optional'), field('Show until', until, 'optional')), add);
    };
    draw(); return host;
  }
  function readerApp() {
    if (!hasOutletSite()) return null;
    const host = el('div', { class: 'card', style: 'margin-bottom:16px', id: 'readerapp' });
    const set = async (patch, icons) => { B.siteApp = Object.assign({}, B.siteApp, patch); if (icons) { try { await makeIcons(); } catch (e) { toast('The icon could not be made from that logo. Upload the logo again, then retry.', 'e'); } } persist(); draw(); };
    const draw = () => { const a = B.siteApp || {}; host.replaceChildren(...[
      el('h3', {}, 'Reader app'),
      el('p', { class: 'muted small' }, 'Readers can install your public site on their phone, with your name and icon.'),
      el('label', { style: 'display:flex;gap:9px;align-items:center;margin-bottom:10px' }, el('input', { type: 'checkbox', id: 'siteapp-on', checked: !!a.on, onchange: e => set({ on: e.target.checked }, e.target.checked) }), 'Let readers install my public site'),
      a.on ? field('App name under the icon', el('input', { id: 'siteapp-name', maxlength: 12, value: a.name || '', placeholder: (B.outletName || Org.current.name || '').slice(0, 12), oninput: e => { B.siteApp = Object.assign({}, B.siteApp, { name: e.target.value }); persist(); } }), 'Up to 12 characters') : null,
      a.on ? field('Icon background', el('select', { id: 'siteapp-bg', onchange: e => set({ bg: e.target.value }, true) }, [['brand', 'My dark brand colour'], ['accent', 'My main brand colour'], ['white', 'White']].map(([v, l]) => el('option', { value: v, selected: a.bg === v }, l)))) : null,
      a.on && a.icon192 ? el('div', { class: 'row', style: 'gap:12px;align-items:center' }, el('img', { src: a.icon192, alt: 'App icon', width: 64, height: 64, style: 'border-radius:14px' }), el('button', { class: 'btn sm', onclick: () => set({}, true) }, 'Update icon from my logo')) : null,
      a.on ? el('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Changes reach your public site a few minutes after syncing. Phones that already installed it may keep the old icon for a while.') : null
    ].filter(Boolean)); };
    draw(); return host;
  }
  m.append(el('div', { class: 'two brandgrid' }, el('div', {},
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Logos'), el('div', { class: 'cols2' }, logoBox('logoPrimary', 'Primary logo (for dark backgrounds)', false), logoBox('logoAlt', 'Alternative logo (optional)', true)),
      slider('Logo display size', B.logoScale, 50, 160, 1, v => { B.logoScale = v; persist(); }, v => v + '%'),
      chk('logoHasName', 'My logo already includes our name (don’t write it twice)'), chk('useAltLogo', 'Use the alternative logo by default'), iconBox()),
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Watermark'),
      el('p', { class: 'muted small', style: 'margin:-6px 0 12px' }, 'Adds your mark on top of every new graphic. Each design can switch it off.'),
      sub('watermark', 'on', 'Show a watermark', 'checkbox'),
      el('div', { class: 'cols2' }, sub('watermark', 'source', 'Watermark uses', [['logo', 'Logo'], ['icon', 'Square logo'], ['text', 'Text']]), sub('watermark', 'position', 'Position', [['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right'], ['center', 'Centre']])),
      sub('watermark', 'text', 'Watermark text (when using text)', 'text', 'Left empty, your outlet’s name is used'),
      slider('Watermark size', B.watermark.size, 5, 40, 1, v => { B.watermark = Object.assign({}, B.watermark, { size: v }); persist(); }, v => v + '% of width'),
      slider('Watermark opacity', Math.round(B.watermark.opacity * 100), 10, 100, 5, v => { B.watermark = Object.assign({}, B.watermark, { opacity: v / 100 }); persist(); }, v => v + '%')),
    Org.list.length > 1 && Sync.ready() ? copyCard() : null,
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Brand identity'), txt('outletName', 'Outlet name', 'shown in the default logo and graphic labels'), (B.logoPrimary || B.logoAlt) ? el('div', { class: 'row', style: 'margin-bottom:10px' }, el('button', { class: 'btn sm', onclick: () => findColours('logoPrimary') }, '🎨 Find colours in my logo')) : null, palHost, el('div', { class: 'colorrow' }, colorIn('primary', 'Primary'), colorIn('secondary', 'Secondary'), colorIn('accent', 'Accent'), colorIn('background', 'Background')),
      el('div', { class: 'cols2' }, selIn('fontHead', 'Headline font', FONT_CHOICES.head), selIn('headWeight', 'Headline weight', [[500, 'Medium 500'], [600, 'Semi-bold 600'], [700, 'Bold 700'], [800, 'Extra-bold 800']], true)),
      el('div', { class: 'cols2' }, selIn('fontBody', 'Body font', FONT_CHOICES.body), selIn('bodyWeight', 'Body weight', [[400, 'Regular 400'], [500, 'Medium 500'], [600, 'Semi-bold 600']], true)),
      txt('tagline', 'Default tagline'), el('div', { class: 'cols3' }, txt('labelIndividual', 'News graphic label'), txt('mastheadText', 'Frontpage masthead'), txt('pulseLeadLabel', 'Frontpage lead label')),
      el('div', { class: 'cols2' }, txt('pulseSubLabel', 'Supporting label'), txt('moreUpdatesLabel', '“More updates” label'))),
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Brand Kit v2 · Graphic Studio'),
      el('p', { class: 'muted small', style: 'margin:-6px 0 12px' }, 'These feed every Studio template. Light and dark surfaces are used by the Light and Ink/Dark tones.'),
      el('div', { class: 'cols2' }, colorIn('ink', 'Dark ink (text on light)'), colorIn('light', 'Light surface')),
      el('div', { class: 'cols2' }, txt('handle', 'Social handle', 'e.g. @yourpaper, shown on Studio graphics'), selIn('cornerStyle', 'Corner style', [['sharp', 'Sharp'], ['soft', 'Soft'], ['round', 'Round']])),
      selIn('studioScale', 'Studio export quality', [[1, 'Standard — 1080 px (social ready)'], [1.5, 'High — 1.5×'], [2, 'Ultra — 2×']], true), kitHost),
    el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Contact & subscription'), el('div', { class: 'cols2' }, txt('whatsapp', 'WhatsApp number or link'), txt('email', 'Email address')),
      txt('footerHeadline', 'Footer headline'), txt('subMessage', 'Default subscription message'),
      el('div', { class: 'cols3' }, ['facebook', 'x', 'instagram', 'youtube', 'tiktok'].map(k => field(k === 'x' ? 'X / Twitter' : k[0].toUpperCase() + k.slice(1), el('input', { value: B.socials[k] || '', placeholder: 'https://…', oninput: e => { B.socials[k] = e.target.value; persist(); } })))),
      el('h4', { style: 'margin:6px 0 8px' }, 'Social usernames'),
      el('div', { class: 'cols3' }, Object.keys(PROFILE_NAMES).map(k => sub('handles', k, PROFILE_NAMES[k], 'text', '', '@username'))),
      chk('showSocials', 'Show social links in the graphic footer')),
    siteStyles(), readerNotices(), readerApp(), el('div', { class: 'card', style: 'margin-bottom:16px' }, el('h3', {}, 'Graphic settings'), el('div', { class: 'cols2' }, txt('readMoreLabel', 'Default Read More label'), selIn('qrMode', 'QR code opens', [['custom', 'The address below'], ['site', 'Our public website']].concat(Object.keys(PROFILE_NAMES).map(k => [k, PROFILE_NAMES[k] + ' profile link'])))),
      el('div', { class: 'cols2' }, txt('qrDefault', 'Default QR code destination', 'for stories with no link'), sub('qrStyle', 'color', 'QR code colour', 'color', 'keep it dark')),
      txt('siteUrl', 'Public site address', hasOutletSite() ? 'Optional. Leave empty to use the Mediary address. Own domain? e.g. https://yourdomain.com — your newsroom is then at yourdomain.com/' + Org.current.slug : 'e.g. https://yourdomain.com — used for “our site” article links'),
      chk('showBell', 'Show notification (bell) icon'), chk('showFooter', 'Show footer'), chk('showQR', 'Show QR code (news graphics)'),
      el('div', { class: 'cols3' }, txt('exportWidthIndividual', 'News graphic width (px)', 'height keeps 2:3', 'number'), txt('exportWidthPulse', 'Classic Frontpage width (px)', 'only for saved classic graphics', 'number'),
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
    await renderTo(pvI, 'individual', { styleId: 0, headline: 'Sample headline shows your brand settings', summary: 'This is a sample summary so you can check colours, contact details and footer before generating a real graphic.', label: b.labelIndividual, dateISO: todayISO(), photo: ph, url: '' }, b, 0.4);
    await renderTo(pvP, 'frontpage', { styleId: 0, tone: 'dark', sizeId: 'portrait', noPhotoWarn: true, dateISO: todayISO(), slots: ['Sample lead headline for your front page', 'Supporting story one', 'Supporting story two', 'Supporting story three'].map(h => ({ headline: h, category: 'News', photo: ph })) }, b, 0.4);
  } catch (e) { }
}, 120);
function storageCard() {
  const card = el('div', { class: 'card' }, el('h3', {}, 'Storage & backup'));
  const stat = el('p', { class: 'muted small' }, DB.persistent ? 'Records and settings are saved in this browser’s IndexedDB and survive refreshes and restarts.' : 'Browser storage is blocked — data lasts only for this tab.');
  const note = el('p', { class: 'muted small' }, 'MVP limitation: data lives only in this browser on this computer. It is not a server database or cloud image storage — clearing site data, switching browser or device will not carry it over. Export a backup regularly.');
  const use = el('p', { class: 'muted small' });
  if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => { use.textContent = `Using about ${(e.usage / 1048576).toFixed(1)} MB. ` + ''; if (navigator.storage.persisted) navigator.storage.persisted().then(p => { use.textContent += p ? 'Browser has marked this storage as persistent.' : 'Storage may be cleared by the browser under disk pressure.'; }); }).catch(() => { });
  card.append(stat, use, note, el('div', { class: 'row' },
    el('button', { class: 'btn', onclick: async () => { const data = { app: 'mediary-newsroom', outlet: Org.current && Org.current.name, version: PP.VERSION, exportedAt: new Date().toISOString(), brand: Brand.current, stories: Stories.list, graphics: Graphics.list, items: Creative.list }; download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${slug(Brand.current.outletName || 'newsroom')}-backup-${todayISO()}.json`); toast('Backup downloaded', 's'); } }, '⬇ Export backup'),
    el('button', { class: 'btn', onclick: () => el('input', { type: 'file', accept: 'application/json,.json', onchange: async e => {
      const f = e.target.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text()); if (data.app !== 'pulsepoint-newsroom' && data.app !== 'mediary-newsroom') throw new Error('This is not a Mediary backup file.');
        if (!await confirmDialog('Import backup?', `This adds ${(data.stories || []).length} stories and ${(data.graphics || []).length} graphics (items with the same ID are overwritten) and replaces your brand settings.`, 'Import')) return;
        for (const s of data.stories || []) await DB.put('stories', s); for (const g of data.graphics || []) await DB.put('graphics', g); for (const i of data.items || []) await DB.put('kv', { key: 'item:' + i.id, value: Object.assign({}, i, { rev: undefined }) });
        if (data.brand) { Brand.current = Brand.merge(DEFAULT_BRAND, data.brand); await Brand.save(); }
        await Stories.load(); await Graphics.load(); await Creative.load(); Sync.schedule(); toast('Backup imported', 's'); route();
      } catch (er) { toast('Import failed: ' + er.message, 'e'); }
    } }).click() }, '⬆ Import backup')));
  if (Cloud.enabled() && Perm.isOwner()) {   // 1.22.0: the owner can take everything the server holds, in one file
    const btn = el('button', { class: 'btn', onclick: async () => {
      btn.disabled = true; const was = btn.textContent; btn.textContent = 'Preparing…';
      try {
        const data = await Rest.rpc('outlet_export', { org: Org.current.id });
        download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `${slug(Org.current.name || 'outlet')}-full-export-${todayISO()}.json`);
        toast(`Downloaded ${(data.stories || []).length} stories and ${(data.graphics || []).length} graphics`, 's');
      } catch (er) { toast(/several times/.test(er.message) ? er.message : 'Export failed: ' + (er.message || 'try again'), 'e'); }
      btn.disabled = false; btn.textContent = was;
    } }, '⬇ Download everything (owner)');
    card.append(el('div', { class: 'xport' }, el('h4', {}, 'Take everything with you'),
      el('p', { class: 'muted small' }, 'One file with every story (including private notes), every graphic, your team list and settings, straight from the server. Only the outlet owner can do this, up to 5 times an hour. Nothing is removed from Mediary.'), el('div', { class: 'row' }, btn)));
  }
  return card;
}

