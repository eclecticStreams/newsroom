/* ---------- Social Post Studio pages (1.27.0): #social and #social/draft/<id> ---------- */
const SocialStore = {
  async list() { return (await DB.all('kv')).filter(r => String(r.key).startsWith('social:')).map(r => r.value).sort((a, b) => b.updatedAt - a.updatedAt); },
  async get(id) { const r = await DB.get('kv', 'social:' + id); return r ? r.value : null; },
  put: d => DB.put('kv', { key: 'social:' + d.id, value: d }),
  del: id => DB.del('kv', 'social:' + id)
};
function pickImages(multiple, on) {
  const i = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: multiple || null, onchange: async e => {
    const out = [];
    for (const f of [...e.target.files]) { try { out.push({ id: uid('shot'), src: await fileToDataURL(f, 2400, true) }); } catch (err) { toast(f.name + ': ' + err.message, 'e'); } }
    if (out.length) on(out);
  } });
  i.click();
}
async function readPostLink(url) {
  const ask = async () => httpJson('/api/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) }, await Auth.token());
  try { return await ask(); }
  catch (e) { if (e.status === 401 && Auth.session) { await Auth.refresh(); return ask(); } throw e; }
}
function viewSocial(m, args) {
  if (args[0] === 'draft') return socialEditor(m, args[1]);
  const tok = App.tok, frames = Creative.of('template', false, 'social');
  const frameSel = el('select', { 'aria-label': 'Frame', style: 'width:auto;max-width:100%' }, el('option', { value: '' }, 'Standard frame'), frames.map(f => el('option', { value: f.id }, f.name)));
  const start = () => pickImages(true, async got => {
    if (got.length > SOCIAL_MAX_SLIDES) toast('Only the first ' + SOCIAL_MAX_SLIDES + ' screenshots were used.', 'w');
    got = got.slice(0, SOCIAL_MAX_SLIDES);
    const f = Creative.get(frameSel.value), d = { id: uid('soc'), name: 'Social post', post: Object.assign(socialSettings(), f ? clone(f.record.post) : {}, { slides: got.map(s => socialSlide(s.id)) }), shots: Object.fromEntries(got.map(s => [s.id, s.src])), thumb: '', updatedAt: Date.now() };
    try { await SocialStore.put(d); App.go('social/draft/' + d.id); } catch (e) { toast('These screenshots could not be saved on this device: ' + e.message, 'e'); }
  });
  const link = el('input', { type: 'url', inputmode: 'url', placeholder: 'https://x.com/…/status/…', 'aria-label': 'Post link', style: 'flex:1;min-width:200px' });
  const linkBtn = el('button', { type: 'button', class: 'btn', onclick: useLink }, 'Use link');
  const linkNote = el('div', { class: 'warnbox', style: 'display:none', role: 'alert', 'data-linkproblem': '1' });
  link.addEventListener('keydown', e => { if (e.key === 'Enter') useLink(); });
  async function useLink() {
    const url = link.value.trim(), fail = t => { linkNote.textContent = t; linkNote.style.display = ''; };
    linkNote.style.display = 'none';
    if (!url) { fail('Paste the link to a post first.'); return; }
    if (!Ocr.available() || !Auth.session) { fail('Reading a link needs you to be signed in on your website. Use screenshots instead.'); return; }
    linkBtn.disabled = true; linkBtn.textContent = 'Reading…';
    const outlet = Org.current && Org.current.id;
    try {
      const got = await readPostLink(url);
      if (!got || !got.url) throw new Error('');
      if (tok !== App.tok || !Org.current || Org.current.id !== outlet) return;
      const f = Creative.get(frameSel.value), site = got.platform === 'tiktok' ? 'TikTok' : 'X';
      const d = { id: uid('soc'), name: 'Social post', post: Object.assign(socialSettings(), f ? clone(f.record.post) : {}, { slides: [socialLinkSlide(got)], credit: ((got.handle || got.name) + ' on ' + site).slice(0, 80), link: got.url }), shots: {}, thumb: '', updatedAt: Date.now() };
      await SocialStore.put(d); App.go('social/draft/' + d.id);
    } catch (e) { fail(e.status && e.status !== 404 && e.message ? e.message : 'The link could not be read. Use screenshots instead.'); }
    finally { linkBtn.disabled = false; linkBtn.textContent = 'Use link'; }
  }
  const drafts = el('div'), saved = el('div');
  m.append(pageHead('Social Post Studio', 'Turn screenshots or a post link into branded slides.', []),
    el('div', { class: 'card', style: 'margin-bottom:18px' }, el('h3', {}, 'New post'),
      el('p', { class: 'muted small' }, 'Choose one or more screenshots; each starts as a slide. They stay on this device and are not uploaded.'),
      el('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap;align-items:center' }, frames.length ? frameSel : null, el('button', { class: 'btn pri', onclick: start }, 'Choose screenshots')),
      el('p', { class: 'muted small', style: 'margin:14px 0 6px' }, 'Or paste a link to a public X or TikTok post. Only its words and author are read.'),
      el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;align-items:center' }, link, linkBtn), linkNote,
      el('p', { class: 'muted small', style: 'margin-bottom:0' }, 'Share only posts you are allowed to use, credit the author, and follow the platform’s rules.')),
    saved, drafts);
  function paintFrames() {
    const list = Creative.of('template', false, 'social');
    saved.replaceChildren(...(list.length ? [el('h3', {}, 'Our frames'), el('div', { class: 'card', style: 'margin-bottom:18px' }, list.map(f => el('div', { class: 'row', style: 'justify-content:space-between;gap:10px;margin-bottom:6px', 'data-frame': f.name }, el('span', {}, f.name),
      Creative.canDelete(f) ? el('button', { class: 'btn sm ghost', onclick: async () => { if (await confirmDialog('Delete ' + f.name + '?', 'Posts already made keep their look.', 'Delete')) { await Creative.remove(f); [...frameSel.options].forEach(o => { if (o.value === f.id) o.remove(); }); paintFrames(); } } }, 'Delete') : null)))] : []));
  }
  async function paintDrafts() {
    const list = await SocialStore.list(); if (tok !== App.tok) return;
    drafts.replaceChildren(el('h3', {}, 'Drafts on this device'), list.length ? el('div', { class: 'citems' }, list.map(d => el('article', { class: 'citem', 'data-social': d.id },
      el('a', { class: 'citem-img', href: '#social/draft/' + d.id, 'aria-label': 'Open ' + d.name }, d.thumb ? el('img', { src: d.thumb, alt: '' }) : el('span', { class: 'muted small' }, 'No preview')),
      el('b', { class: 'citem-name' }, d.name), el('div', { class: 'muted small' }, d.post.slides.length + (d.post.slides.length === 1 ? ' slide' : ' slides') + ' · ' + new Date(d.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })),
      el('div', { class: 'row', style: 'gap:4px;margin-top:8px' }, el('a', { class: 'btn sm pri', href: '#social/draft/' + d.id }, 'Continue'),
        el('button', { class: 'btn sm ghost', onclick: async () => { if (await confirmDialog('Delete this draft?', 'It is removed from this device, with any screenshots in it.', 'Delete')) { await SocialStore.del(d.id); paintDrafts(); } } }, 'Delete')))))
      : el('p', { class: 'muted' }, 'No drafts yet.'));
  }
  paintFrames(); paintDrafts();
}

async function socialEditor(m, id) {
  const tok = App.tok, d = await SocialStore.get(id); if (tok !== App.tok) return;
  if (!d) { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Draft not found'), el('p', { class: 'muted' }, 'Drafts of social posts stay on the device where they were made.'), el('a', { class: 'btn', href: '#social' }, 'Back'))); return; }
  const post = d.post, brand = () => Brand.current, outlet = Org.current && Org.current.id;
  let cur = 0, imgs = new Map(), seq = 0, timer = null, pending = false, busy = false, hiding = null;
  const canvas = el('canvas', { class: 'social-canvas', 'aria-label': 'Slide preview' }), warn = el('div', { class: 'warnbox', style: 'display:none', 'data-problem': '1' });
  const note = el('div', { class: 'muted small', 'aria-live': 'polite', 'data-draftnote': '1' }), strip = el('div', { class: 'social-strip' }), slideBox = el('div', { class: 'card' }), deckBox = el('div', { class: 'card' });
  const slide = () => post.slides[cur];
  async function refresh() {
    const n = ++seq, got = await socialAssets(post, d.shots, brand()); if (n !== seq) return; imgs = got;
    const r = socialDraw(canvas, post, cur, brand(), imgs, 0.6); warn.textContent = r.problem; warn.style.display = r.problem ? '' : 'none';
  }
  async function flush() {
    clearTimeout(timer); if (!pending) return; pending = false;
    if (!Org.current || Org.current.id !== outlet) return; // never write one outlet's work into another
    d.updatedAt = Date.now(); d.name = (post.headline || post.credit || 'Social post').slice(0, 80);
    try { const c = document.createElement('canvas'); socialDraw(c, post, 0, brand(), imgs, 360 / SOCIAL_SIZES[post.size][0]); d.thumb = c.toDataURL('image/jpeg', 0.75); await SocialStore.put(d); note.textContent = 'Draft saved on this device'; }
    catch (e) { pending = true; note.textContent = 'Draft not saved: ' + e.message; }
  }
  function changed() { pending = true; note.textContent = ''; clearTimeout(timer); timer = setTimeout(flush, 700); refresh(); }
  /* drop screenshots nothing points to any more */
  function prune() { const used = new Set(post.slides.flatMap(s => [s.shot, ...s.pieces.map(p => p.shot)])); Object.keys(d.shots).forEach(k => { if (!used.has(k)) delete d.shots[k]; }); }
  function all() { paintStrip(); paintSlide(); changed(); }

  function addSlides() {
    if (post.slides.length >= SOCIAL_MAX_SLIDES) { toast('A post can have up to ' + SOCIAL_MAX_SLIDES + ' slides.', 'w'); return; }
    pickImages(true, got => { got.slice(0, SOCIAL_MAX_SLIDES - post.slides.length).forEach(s => { d.shots[s.id] = s.src; post.slides.push(socialSlide(s.id)); cur = post.slides.length - 1; }); all(); });
  }
  function paintStrip() {
    const b = (label, aria, on, off) => el('button', { type: 'button', class: 'btn sm ghost', 'aria-label': aria, disabled: off || null, onclick: on }, label);
    const move = step => { const j = cur + step; [post.slides[cur], post.slides[j]] = [post.slides[j], post.slides[cur]]; cur = j; all(); };
    strip.replaceChildren(...post.slides.map((s, i) => el('button', { type: 'button', class: 'btn sm' + (i === cur ? ' pri' : ''), 'aria-label': 'Slide ' + (i + 1), onclick: () => { cur = i; hiding = null; paintStrip(); paintSlide(); refresh(); } }, String(i + 1))),
      el('button', { type: 'button', class: 'btn sm', onclick: addSlides }, '+ Slide'),
      b('◀', 'Move slide earlier', () => move(-1), cur === 0), b('▶', 'Move slide later', () => move(1), cur === post.slides.length - 1),
      b('✕', 'Delete slide', async () => { if (!(await confirmDialog('Delete slide ' + (cur + 1) + '?', 'This cannot be undone.', 'Delete'))) return; post.slides.splice(cur, 1); cur = Math.max(0, cur - 1); prune(); all(); }, post.slides.length === 1));
  }

  /* the whole screenshot, showing what is kept; in "hide" mode, drag on it to cover details */
  function sourceView(piece) {
    const c = el('canvas', { class: 'social-source', 'aria-label': 'Screenshot' }); let start = null, box = null;
    const draw = () => loadImage(d.shots[piece.shot]).then(img => {
      if (!img) return; const k = Math.min(1, 600 / img.naturalWidth); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const x = c.getContext('2d'), r = socialCropPx(img, piece.crop); x.drawImage(img, 0, 0, c.width, c.height);
      x.fillStyle = '#111'; piece.hide.concat(box ? [box] : []).forEach(h => x.fillRect(h.x * c.width, h.y * c.height, h.w * c.width, h.h * c.height));
      x.fillStyle = 'rgba(5,8,20,.68)'; x.beginPath(); x.rect(0, 0, c.width, c.height); x.rect(r.x * k, r.y * k, r.w * k, r.h * k); x.fill('evenodd');
    });
    const at = e => { const r = c.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }; };
    c.addEventListener('pointerdown', e => { if (hiding !== piece) return; start = at(e); try { c.setPointerCapture(e.pointerId); } catch (x) { } });
    c.addEventListener('pointermove', e => { if (!start) return; const p = at(e); box = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; draw(); });
    const up = () => { if (!start) return; start = null; if (box && box.w > 0.01 && box.h > 0.004) { piece.hide.push(box); box = null; paintSlide(); changed(); } else { box = null; draw(); } };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.style.touchAction = hiding === piece ? 'none' : 'auto';
    draw(); return { canvas: c, draw };
  }
  function cropControls(piece, view, after) {
    const side = (label, key, other) => slider(label, piece.crop[key], 0, 0.9, 0.005, v => { piece.crop[key] = Math.min(v, 0.95 - piece.crop[other]); view.draw(); if (after) after(); changed(); }, v => Math.round(v * 100) + '%');
    return [side('Trim top', 't', 'b'), side('Trim bottom', 'b', 't'), side('Trim left', 'l', 'r'), side('Trim right', 'r', 'l')];
  }
  const small = (label, on, cls) => el('button', { type: 'button', class: 'btn sm ' + (cls || ''), onclick: on }, label);
  function pieceCard(s, piece, i) {
    const view = sourceView(piece), on = hiding === piece;
    return el('div', { class: 'social-piece', 'data-piece': String(i) }, s.pieces.length > 1 ? el('h4', {}, 'Part ' + (i + 1)) : null, view.canvas,
      el('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;margin:8px 0' },
        small(on ? 'Done hiding' : 'Hide details', () => { hiding = on ? null : piece; paintSlide(); }, on ? 'pri' : ''),
        piece.hide.length ? small('Undo last cover', () => { piece.hide.pop(); paintSlide(); changed(); }) : null,
        small('Add another part of this', () => { s.pieces.splice(i + 1, 0, { shot: piece.shot, crop: Object.assign({}, piece.crop), hide: piece.hide.map(h => Object.assign({}, h)) }); paintSlide(); changed(); }),
        s.pieces.length > 1 ? small('Remove part', () => { s.pieces.splice(i, 1); if (hiding === piece) hiding = null; s.shot = s.pieces[0].shot; prune(); paintSlide(); changed(); }) : null),
      on ? el('p', { class: 'muted small' }, 'Drag across the picture to cover names, photos or numbers.') : null,
      el('details', { open: s.pieces.length === 1 || null }, el('summary', {}, 'Trim'), cropControls(piece, view)));
  }
  function recreateCard(s) {
    const area = s.shot && s.pieces[0] && s.pieces[0].shot === s.shot ? s.pieces[0] : socialPiece(s.shot), view = s.shot ? sourceView(area) : null;
    const agree = el('input', { type: 'checkbox', checked: s.checked, 'data-checked': '1', onchange: e => { s.checked = e.target.checked; changed(); } });
    const edited = () => { s.checked = false; agree.checked = false; changed(); };
    async function read(p, box, button) {
      if (!Ocr.available()) { toast('Reading text needs the app to be open from your website, not from a file.', 'w'); return; }
      if (busy) return; busy = true; button.disabled = true; const label = button.textContent;
      try {
        const img = await loadImage(d.shots[s.shot]), r = socialCropPx(img, area.crop), k = Math.max(1, Math.min(3, 1400 / r.w)), c = document.createElement('canvas'); c.width = r.w * k; c.height = r.h * k;
        socialDrawPiece(c.getContext('2d'), img, area, 0, 0, k);
        Ocr.onProgress = x => { button.textContent = x.status === 'recognizing text' ? 'Reading… ' + Math.round(x.progress * 100) + '%' : 'Getting the reader ready…'; };
        const text = await Ocr.read(c);
        if (!text) toast('No text was found there. Type it instead.', 'w');
        else if (!p.text.trim() || await confirmDialog('Replace the words?', 'What is in the box now will be replaced.', 'Replace')) { p.text = text; box.value = text; edited(); }
      } catch (e) { toast(e.message || 'The text could not be read. Type it instead.', 'e'); }
      finally { busy = false; button.disabled = false; button.textContent = label; }
    }
    const postFields = (p, i) => {
      const inp = (label, key, hint) => field(label, el('input', { value: p[key], placeholder: hint || '', 'aria-label': (i ? 'Reply ' + i + ' ' : '') + label, oninput: e => { p[key] = e.target.value; edited(); } }));
      const box = el('textarea', { rows: 5, 'aria-label': (i ? 'Reply ' + i + ' ' : '') + 'Words', oninput: e => { p.text = e.target.value; edited(); } }, p.text);
      const readBtn = el('button', { type: 'button', class: 'btn sm', 'data-read': String(i), onclick: () => read(p, box, readBtn) }, 'Read words from the screenshot');
      return el('div', { class: 'social-post' }, el('h4', {}, i ? 'Reply ' + i : 'Post'), inp('Name', 'name'), inp('Handle', 'handle', '@name'), field('Words', box), view ? el('div', { style: 'margin:-4px 0 12px' }, readBtn) : null,
        el('details', {}, el('summary', {}, 'Date, numbers and picture'), el('p', { class: 'muted small' }, 'Fill in only what ' + (view ? 'the screenshot' : 'the original post') + ' shows. Empty boxes are left out.'), inp('Date', 'date'), el('div', { class: 'cols3' }, inp('Likes', 'likes'), inp('Reposts', 'reposts'), inp('Replies', 'replies')),
          el('div', { class: 'row', style: 'gap:6px' }, small(p.avatar ? 'Change profile picture' : 'Add profile picture', () => pickImages(false, got => { p.avatar = got[0].src; paintSlide(); edited(); })), p.avatar ? small('Remove picture', () => { p.avatar = null; paintSlide(); edited(); }) : null)),
        i ? small('Remove reply', () => { s.posts.splice(i, 1); paintSlide(); edited(); }, 'ghost') : null);
    };
    const source = view ? [view.canvas, el('details', { open: true }, el('summary', {}, 'Area to read'), el('p', { class: 'muted small' }, 'Trim to the words you want read.'), cropControls(area, view))]
      : [el('p', { class: 'small' }, el('a', { href: s.from, target: '_blank', rel: 'noopener noreferrer' }, 'Open the original post')),
        s.cut ? el('div', { class: 'warnbox', 'data-cut': '1' }, 'These words look cut short. Compare them with the original post.') : null,
        s.media ? el('p', { class: 'muted small' }, 'Pictures and video in the post are not copied. To show them, add a screenshot slide.') : null];
    return el('div', {}, ...source.filter(Boolean),
      s.posts.map(postFields), small('+ Add a reply or comment', () => { s.posts.push(socialPost()); paintSlide(); edited(); }),
      el('label', { style: 'display:flex;gap:8px;align-items:flex-start;margin-top:14px' }, agree, el('span', {}, 'I checked every name, word and number on this slide against ' + (view ? 'the screenshot.' : 'the original post.'))));
  }
  function paintSlide() {
    const s = slide();
    const modes = el('div', { class: 'row', style: 'gap:6px;margin-bottom:10px' }, [['faithful', 'Faithful'], ['recreate', 'Recreate']].map(([v, l]) => el('button', { type: 'button', class: 'btn sm' + (s.mode === v ? ' pri' : ''), 'aria-pressed': String(s.mode === v), onclick: () => { if (s.mode !== v) { s.mode = v; hiding = null; paintSlide(); changed(); } } }, l)));
    if (s.from) { slideBox.replaceChildren(el('h3', {}, 'Slide ' + (cur + 1)), el('p', { class: 'muted small' }, 'Made from a link. The slide says it is a recreation.'), recreateCard(s)); return; }
    slideBox.replaceChildren(...[el('h3', {}, 'Slide ' + (cur + 1)), modes,
      el('p', { class: 'muted small' }, s.mode === 'faithful' ? 'Shows the screenshot itself. Trim it or cover details.' : 'Redraws the post in your frame from words you check. The slide says it is a recreation.'),
      ...(s.mode === 'faithful' ? [...s.pieces.map((p, i) => pieceCard(s, p, i)), small('+ Add another screenshot to this slide', () => pickImages(false, got => { d.shots[got[0].id] = got[0].src; s.pieces.push(socialPiece(got[0].id)); paintSlide(); changed(); }))] : [recreateCard(s)])]);
  }
  function paintDeck() {
    const text = (label, key, hint, max) => field(label, el('input', { value: post[key], placeholder: hint, maxlength: max, 'aria-label': label, oninput: e => { post[key] = e.target.value; changed(); } }));
    const tick = (label, key) => el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, el('input', { type: 'checkbox', checked: post[key], onchange: e => { post[key] = e.target.checked; changed(); } }), label);
    const pick = (label, key, options) => field(label, el('select', { 'aria-label': label, onchange: e => { post[key] = e.target.value; changed(); } }, options.map(([v, l]) => el('option', { value: v, selected: v === post[key] }, l))));
    deckBox.replaceChildren(el('h3', {}, 'All slides'), text('Credit (required)', 'credit', 'e.g. @name on X', 80), text('Headline (optional)', 'headline', '', 120),
      pick('Size', 'size', Object.entries(SOCIAL_SIZES).map(([k, v]) => [k, v[2]])), pick('Background', 'bg', [['dark', 'Dark'], ['light', 'Light'], ['brand', 'Brand colour']]),
      tick('Show logo', 'showLogo'), tick('Show handle and website', 'showHandle'), tick('Slide numbers', 'counter'), tick('QR code', 'qr'), text('QR link', 'link', 'https://…', 300),
      el('button', { type: 'button', class: 'btn sm', onclick: saveFrame }, 'Save this frame for the team'));
  }
  async function saveFrame() {
    const det = await templateDetails('Save frame', { name: brand().outletName + ' frame', shared: true }, 'social'); if (!det) return;
    try { const t = Creative.blank('template', det.name, { kind: 'social', post: socialSettingsOf(post) }); Object.assign(t, det); await Creative.save(t); toast('Frame saved', 's'); }
    catch (e) { toast('Could not save the frame: ' + e.message, 'e'); }
  }
  async function exportSlides(which) {
    if (busy) return;
    if (!post.credit.trim()) { toast('Add the credit first: say whose post this is.', 'w'); return; }
    for (const i of which) { const p = socialSlideProblem(post, i); if (p) { toast(p, 'w'); return; } }
    busy = true;
    try {
      const got = await socialAssets(post, d.shots, brand()), files = [], base = `${slug(brand().outletName || 'post')}-${slug(post.headline || post.credit)}`;
      for (const i of which) {
        const c = document.createElement('canvas'), r = socialDraw(c, post, i, brand(), got, 1); if (r.problem) throw new Error('Slide ' + (i + 1) + ': ' + r.problem);
        const blob = await new Promise(res => c.toBlob(res, 'image/png')); if (!blob) throw new Error('This browser could not make the picture.');
        files.push({ name: `${base}-${i + 1}.png`, blob });
      }
      await Ent.exportGate('social', {}, files.length);
      if (files.length === 1) download(files[0].blob, files[0].name);
      else download(zipStore(await Promise.all(files.map(async f => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })))), base + '.zip');
      toast('Downloaded', 's');
    } catch (e) { toast(e.message, 'e'); } finally { busy = false; }
  }
  m.append(pageHead('Social post', 'Credit and branding appear on every slide.', [el('a', { class: 'btn', href: '#social' }, 'Back')]));
  paintStrip(); paintSlide(); paintDeck();
  const actions = el('div', { class: 'row', style: 'margin-bottom:10px;gap:8px;flex-wrap:wrap' }, el('button', { class: 'btn pri', onclick: () => exportSlides([cur]) }, '⬇ This slide'), el('button', { class: 'btn', onclick: () => exportSlides(post.slides.map((_, i) => i)) }, '⬇ All slides'));
  m.append(el('div', { class: 'editor social-editor' }, el('div', { class: 'ctl' }, slideBox, deckBox), el('div', { class: 'prev' }, strip, actions, canvas, warn, note)));
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);
  App.cleanup = () => { document.removeEventListener('visibilitychange', onHide); flush(); };
  refresh();
}
