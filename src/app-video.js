/* ---------- Video Studio pages (1.31.0): #video and #video/draft/<id> ---------- */
const VideoStore = {
  async list() { return (await DB.all('kv')).filter(r => String(r.key).startsWith('video:')).map(r => r.value).sort((a, b) => b.updatedAt - a.updatedAt); },
  async get(id) { const r = await DB.get('kv', 'video:' + id); return r ? r.value : null; },
  put: d => DB.put('kv', { key: 'video:' + d.id, value: d }),
  del: id => DB.del('kv', 'video:' + id)
};
const VIDEO_STATUS = { queued: 'Waiting', working: 'Being made', done: 'Ready', failed: 'Could not be made', cancelled: 'Cancelled' };
function pickFile(accept, on) { const i = el('input', { type: 'file', accept, onchange: e => { const f = e.target.files[0]; if (f) on(f); } }); i.click(); }
const videoOnline = () => Cloud.enabled() && !!Auth.session && !!Org.current && !Org.current.platform && Org.current.id !== 'local';

/* meme = the same pages inside Meme Studio (1.32.0) */
function viewVideo(m, args, meme) {
  if (args[0] === 'draft') return videoEditor(m, args[1]);
  const base = meme ? 'meme/video' : 'video';
  const tok = App.tok, none = Ent.lim('max_video_seconds') === 0;
  const myFrames = () => Creative.of('template', false, 'video').filter(f => !!f.record.video.meme === !!meme), frames = myFrames();
  const frameSel = el('select', { 'aria-label': meme ? 'Our style' : 'Frame', style: 'width:auto;max-width:100%' }, el('option', { value: '' }, meme ? 'Layout’s own look' : 'Standard frame'), frames.map(f => el('option', { value: f.id }, f.name)));
  const start = preset => pickFile('video/mp4,video/quicktime,video/webm,.mov', async file => {
    if (file.size > 200 * 1048576) { toast('Videos can be up to 200 MB.', 'w'); return; }
    if (!VideoApi.mime(file).startsWith('video/')) { toast('Choose an MP4, MOV or WebM video.', 'w'); return; }
    const f = Creative.get(frameSel.value), from = preset ? preset.make() : videoSettings(), look = f ? clone(f.record.video) : {};
    delete look.title; delete look.captions; if (preset) delete look.frame;
    const d = { id: uid('vid'), name: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Video', settings: Object.assign(from, look),
      file, fileName: file.name, mime: VideoApi.mime(file), duration: 0, start: 0, end: 0, audio: null, audioName: '', uploaded: null, updatedAt: Date.now() };
    try { await VideoStore.put(d); App.go(base + '/draft/' + d.id); } catch (e) { toast('This video could not be kept on this device: ' + e.message, 'e'); }
  });
  const jobs = el('div', { 'data-jobs': '1' }), saved = el('div'), drafts = el('div'), setup = el('div');
  const limit = Ent.lim('max_video_seconds');
  const styles = el('div', { class: 'citems', 'data-videomemes': '1' });
  const paintStyles = () => {
    const known = new Set(memeCategories().map(c => c.id)), list = VIDEO_MEMES.filter(v => known.has(slug(v.category)));
    styles.replaceChildren(...(list.length ? list.map(v => el('article', { class: 'citem', 'data-videomeme': v.id }, el('b', { class: 'citem-name' }, v.title), el('div', { class: 'muted small' }, v.category), el('p', { class: 'muted small' }, v.hint),
      el('button', { type: 'button', class: 'btn sm pri', onclick: () => start(v) }, 'Choose a video'))) : [el('p', { class: 'muted' }, 'No video meme layouts are open at the moment.')]));
  };
  if (meme) { paintStyles(); memeLibrary().then(l => { if (l && tok === App.tok) paintStyles(); }); }
  if (meme) m.append(pageHead('Meme Studio', 'Put your words on a short clip and download it as an MP4.', []), memeTabs('video'), setup);
  else m.append(pageHead('Video Studio', 'Put your brand on a video and download it as an MP4.', []), setup);
  m.append(
    none ? el('div', { class: 'card empty', 'data-novideo': '1' }, el('h3', {}, 'Video is not included in your plan'), ANDROID_APP ? null : el('p', { class: 'muted' }, 'Upgrade to make videos.'), ANDROID_APP ? null : el('a', { class: 'btn pri', href: '#plan' }, 'See plans'))
      : meme ? el('div', { style: 'margin-bottom:18px' }, el('p', { class: 'muted small' }, 'MP4, MOV or WebM up to 200 MB' + (limit ? ', and up to ' + limit + ' seconds after trimming' : '') + '. Use only clips and audio you made or have permission to use.'), frames.length ? el('div', { style: 'margin-bottom:10px' }, frameSel) : null, styles)
      : el('div', { class: 'card', style: 'margin-bottom:18px' }, el('h3', {}, 'New video'),
        el('p', { class: 'muted small' }, 'MP4, MOV or WebM up to 200 MB' + (limit ? ', and up to ' + limit + ' seconds after trimming' : '') + '. Use only video you have the right to publish.'),
        el('div', { class: 'row', style: 'gap:10px;flex-wrap:wrap;align-items:center' }, frames.length ? frameSel : null, el('button', { class: 'btn pri', onclick: () => start() }, 'Choose a video'))),
    jobs, saved, drafts);

  if (videoOnline()) VideoApi.ready().then(ok => { if (tok === App.tok && !ok) setup.replaceChildren(el('div', { class: 'warnbox', style: 'margin:0 0 14px' }, 'Video making is not switched on for this site yet. You can prepare a video and make it later.')); });
  else setup.replaceChildren(el('div', { class: 'warnbox', style: 'margin:0 0 14px' }, 'Sign in on your website to make videos. You can still prepare one here.'));

  let timer = null;
  async function paintJobs() {
    if (!videoOnline()) return;
    let list; try { list = await Rest.rpc('render_list', { org: Org.current.id }); } catch (e) { if (tok === App.tok && e.status !== 404) jobs.replaceChildren(el('p', { class: 'muted small' }, 'Your videos could not be listed: ' + e.message)); return; }
    if (tok !== App.tok) return;
    list = list.filter(j => !!j.meme === !!meme);
    const act = (label, fn, cls) => el('button', { type: 'button', class: 'btn sm ' + (cls || 'ghost'), onclick: async e => { e.target.disabled = true; try { await fn(); } catch (er) { toast(er.message, 'e'); e.target.disabled = false; } } }, label);
    jobs.replaceChildren(...(list.length ? [el('h3', {}, 'Your videos'), el('div', { class: 'card', style: 'margin-bottom:18px' }, list.map(j => el('div', { class: 'video-job', 'data-job': j.id, 'data-status': j.status },
      el('div', {}, el('b', {}, j.name || 'Video'), el('div', { class: 'muted small' }, VIDEO_STATUS[j.status] + (j.status === 'working' ? ' · ' + j.progress + '%' : '') + (j.status === 'done' && j.output_id ? ' · kept until ' + new Date(j.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : j.status === 'done' ? ' · the finished copy has expired' : '')),
        j.error && j.status === 'failed' ? el('div', { class: 'small', style: 'color:#ffd990' }, j.error) : null),
      el('div', { class: 'row', style: 'gap:6px' },
        j.output_id ? act('Download', async () => { const r = await VideoApi.call({ op: 'download', file_id: j.output_id }); el('a', { href: r.url, rel: 'noopener' }).click(); }, 'pri') : null,
        j.status === 'queued' ? act('Cancel', async () => { await Rest.rpc('render_cancel', { job: j.id }); paintJobs(); }) : null,
        ['done', 'failed', 'cancelled'].includes(j.status) ? act('Remove', async () => { if (!(await confirmDialog('Remove this video?', 'The finished video and its uploaded original are deleted from your storage.', 'Remove'))) return; await Rest.rpc('render_remove', { job: j.id }); paintJobs(); }) : null))))] : []));
    clearTimeout(timer);
    if (list.some(j => j.status === 'queued' || j.status === 'working')) timer = setTimeout(paintJobs, 5000);
  }
  function paintFrames() {
    const list = myFrames();
    saved.replaceChildren(...(list.length ? [el('h3', {}, meme ? 'Our styles' : 'Our frames'), el('div', { class: 'card', style: 'margin-bottom:18px' }, list.map(f => el('div', { class: 'row', style: 'justify-content:space-between;gap:10px;margin-bottom:6px', 'data-frame': f.name }, el('span', {}, f.name),
      Creative.canDelete(f) ? el('button', { class: 'btn sm ghost', onclick: async () => { if (await confirmDialog('Delete ' + f.name + '?', 'Videos already made keep their look.', 'Delete')) { await Creative.remove(f); [...frameSel.options].forEach(o => { if (o.value === f.id) o.remove(); }); paintFrames(); } } }, 'Delete') : null)))] : []));
  }
  async function paintDrafts() {
    const list = (await VideoStore.list()).filter(d => !!d.settings.meme === !!meme); if (tok !== App.tok) return;
    drafts.replaceChildren(el('h3', {}, 'Drafts on this device'), list.length ? el('div', { class: 'card' }, list.map(d => el('div', { class: 'video-job', 'data-videodraft': d.id },
      el('div', {}, el('b', {}, d.name), el('div', { class: 'muted small' }, VIDEO_RATIOS[d.settings.ratio] + ' · ' + new Date(d.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))),
      el('div', { class: 'row', style: 'gap:6px' }, el('a', { class: 'btn sm pri', href: '#' + base + '/draft/' + d.id }, 'Continue'),
        el('button', { class: 'btn sm ghost', onclick: async () => { if (await confirmDialog('Delete this draft?', 'It is removed from this device. Videos already made are not affected.', 'Delete')) { await VideoStore.del(d.id); paintDrafts(); } } }, 'Delete')))))
      : el('p', { class: 'muted' }, 'No drafts yet.'));
  }
  paintJobs(); paintFrames(); paintDrafts();
  App.cleanup = () => clearTimeout(timer);
}

async function videoEditor(m, id) {
  const tok = App.tok, d = await VideoStore.get(id); if (tok !== App.tok) return;
  if (!d) { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Draft not found'), el('p', { class: 'muted' }, 'Video drafts stay on the device where they were made.'), el('a', { class: 'btn', href: '#video' }, 'Back'))); return; }
  const s = d.settings, base = s.meme ? 'meme/video' : 'video', brand = () => Brand.current, outlet = Org.current && Org.current.id;
  const url = URL.createObjectURL(d.file), audioUrl = d.audio ? { v: URL.createObjectURL(d.audio) } : { v: '' };
  const vid = el('video', { src: url, preload: 'auto', playsinline: '', style: 'display:none', 'data-source': '1' }), music = el('audio', { loop: '', style: 'display:none' });
  if (audioUrl.v) music.src = audioUrl.v;
  const canvas = el('canvas', { class: 'video-canvas', 'aria-label': 'Video preview' }), warn = el('div', { class: 'warnbox', style: 'display:none', 'data-problem': '1' });
  const note = el('div', { class: 'muted small', 'aria-live': 'polite', 'data-draftnote': '1' });
  const progress = el('div', { class: 'small', 'aria-live': 'polite', 'data-progress': '1', style: 'margin-top:8px' });
  let layers = [], problem = '', imgs = new Map(), seq = 0, timer = null, raf = 0, pending = false, busy = false, gone = false;

  const stopAt = () => d.end > d.start ? d.end : (d.duration || Infinity);
  function frame() {
    const [W, H] = videoSize(s), k = 0.4; if (canvas.width !== Math.round(W * k) || canvas.height !== Math.round(H * k)) { canvas.width = Math.round(W * k); canvas.height = Math.round(H * k); }
    const ctx = canvas.getContext('2d'); ctx.setTransform(k, 0, 0, k, 0, 0); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const box = videoBoxPx(s, W, H);
    if (vid.readyState >= 2 && vid.videoWidth) {
      const f = (s.fit === 'contain' ? Math.min : Math.max)(box.w / vid.videoWidth, box.h / vid.videoHeight), w = vid.videoWidth * f, h = vid.videoHeight * f;
      ctx.save(); ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip(); ctx.drawImage(vid, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h); ctx.restore();
    }
    const t = vid.currentTime - d.start; layers.forEach(l => { if (videoShows(l, t)) ctx.drawImage(l.canvas, 0, 0); });
  }
  function tick() {
    frame();
    if (vid.currentTime >= stopAt() - 0.03 || vid.ended) { vid.currentTime = d.start; if (!vid.paused) vid.play().catch(() => { }); }
    scrub.value = vid.currentTime; clock.textContent = Math.max(0, vid.currentTime - d.start).toFixed(1) + ' s';
    if (!vid.paused && !gone) raf = requestAnimationFrame(tick);
  }
  const playBtn = el('button', { type: 'button', class: 'btn sm pri', onclick: () => { if (vid.paused) vid.play().catch(() => toast('This video cannot be previewed here. It can still be made.', 'w')); else vid.pause(); } }, '▶ Play');
  const clock = el('span', { class: 'small muted' }, '0.0 s');
  const scrub = el('input', { type: 'range', min: 0, max: 0, step: 0.1, value: 0, 'aria-label': 'Position', style: 'flex:1', oninput: e => { vid.currentTime = +e.target.value; } });
  vid.addEventListener('play', () => { playBtn.textContent = '❚❚ Pause'; if (audioUrl.v) { vid.muted = true; music.volume = Math.min(1, s.volume); music.play().catch(() => { }); } else { vid.muted = false; vid.volume = Math.min(1, s.volume); } cancelAnimationFrame(raf); tick(); });
  vid.addEventListener('pause', () => { playBtn.textContent = '▶ Play'; music.pause(); });
  vid.addEventListener('seeked', frame); vid.addEventListener('loadeddata', frame);
  vid.addEventListener('loadedmetadata', () => { d.duration = Number.isFinite(vid.duration) ? vid.duration : 0; scrub.max = d.duration || 60; vid.currentTime = d.start || 0.001; paintClip(); changed(); });
  vid.addEventListener('error', () => { warn.textContent = 'This video cannot be previewed in this browser. It can still be made.'; warn.style.display = ''; });

  async function redraw() {
    const n = ++seq; await ensureFonts(brand()); if (s.meme && document.fonts) await Promise.race([Promise.allSettled([document.fonts.load('400 40px Anton'), document.fonts.load('700 40px Barlow')]), new Promise(r => setTimeout(r, 3000))]);
    const logo = logoSource(brand()), img = logo ? await loadImage(logo) : null; if (n !== seq) return;
    imgs = new Map(img ? [[logo, img]] : []);
    const got = videoLayers(s, brand(), imgs); layers = got.layers; problem = got.problem;
    warn.textContent = problem; warn.style.display = problem ? '' : 'none'; frame();
  }
  async function flush() {
    clearTimeout(timer); if (!pending) return; pending = false;
    if (!Org.current || Org.current.id !== outlet) return;
    d.updatedAt = Date.now(); d.name = (s.title.trim() || (s.meme && s.captions.map(c => c.text.trim()).find(Boolean)) || d.fileName.replace(/\.[^.]+$/, '') || 'Video').slice(0, 80);
    try { await VideoStore.put(d); note.textContent = 'Draft saved on this device'; } catch (e) { pending = true; note.textContent = 'Draft not saved: ' + e.message; }
  }
  function changed() { pending = true; note.textContent = ''; clearTimeout(timer); timer = setTimeout(flush, 700); redraw(); }

  const pick = (label, value, options, on) => field(label, el('select', { 'aria-label': label, onchange: e => { on(e.target.value); changed(); } }, options.map(([v, l]) => el('option', { value: v, selected: v === value }, l))));
  const tickBox = (label, key) => el('label', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, el('input', { type: 'checkbox', checked: s[key], onchange: e => { s[key] = e.target.checked; changed(); } }), label);
  const text = (label, value, on, hint, max) => field(label, el('input', { value, placeholder: hint || '', maxlength: max, 'aria-label': label, oninput: e => { on(e.target.value); changed(); } }));
  const secs = (label, value, on) => field(label, el('input', { type: 'number', min: 0, step: 0.1, value: value || '', placeholder: '0', 'aria-label': label, oninput: e => { on(Math.max(0, +e.target.value || 0)); changed(); } }));
  const corners = [['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']];
  const frameCard = el('div', { class: 'card' }), clipCard = el('div', { class: 'card' }), textCard = el('div', { class: 'card' });
  function paintMeme() {
    frameCard.replaceChildren(...[el('h3', {}, 'Meme look'),
      pick('Size', s.ratio, Object.entries(VIDEO_RATIOS), v => { s.ratio = v; }), pick('Quality', s.res, [['1080', '1080p (sharpest)'], ['720', '720p (smaller file)']], v => { s.res = v; }),
      pick('Words go', s.frame, [['meme', 'In a white bar above'], ['none', 'Over the video']], v => { s.frame = v; paintFrame(); }),
      s.frame === 'meme' ? text('Line in the bar', s.title, v => { s.title = v; }, '', 140) : null,
      pick('Video fits by', s.fit, [['cover', 'Filling the space (edges trimmed)'], ['contain', 'Showing all of it']], v => { s.fit = v; }),
      pick('Branding', s.brandMode, [['logo', 'Small logo'], ['custom', 'My own words'], ['none', 'None']], v => { s.brandMode = v; paintFrame(); }),
      s.brandMode === 'custom' ? text('Brand words', s.custom, v => { s.custom = v; }, '', 40) : null,
      el('button', { type: 'button', class: 'btn sm', onclick: saveFrame }, 'Save this style for the team')].filter(Boolean));
  }
  function paintFrame() {
    if (s.meme) return paintMeme();
    frameCard.replaceChildren(...[el('h3', {}, 'Frame and brand'),
      pick('Size', s.ratio, Object.entries(VIDEO_RATIOS), v => { s.ratio = v; }), pick('Quality', s.res, [['1080', '1080p (sharpest)'], ['720', '720p (smaller file)']], v => { s.res = v; }),
      pick('Frame', s.frame, [['band', 'Bands top and bottom'], ['border', 'Border'], ['none', 'Full picture']], v => { s.frame = v; paintFrame(); }),
      s.frame !== 'none' ? pick('Frame colour', s.colour, [['brand', 'Brand colour'], ['dark', 'Dark'], ['light', 'Light']], v => { s.colour = v; }) : null,
      pick('Video fits by', s.fit, [['cover', 'Filling the space (edges trimmed)'], ['contain', 'Showing all of it']], v => { s.fit = v; }),
      text('Title (optional)', s.title, v => { s.title = v; }, '', 100),
      tickBox('Show logo', 'showLogo'), s.frame === 'none' ? pick('Logo position', s.logoPos, corners, v => { s.logoPos = v; }) : null,
      slider('Logo size', s.logoSize, 0.1, 0.45, 0.01, v => { s.logoSize = v; changed(); }, v => Math.round(v * 100) + '%'),
      tickBox('Show handle or website', 'showHandle'), tickBox('QR code', 'qr'), text('QR link', s.link, v => { s.link = v; }, 'https://…', 300),
      s.frame === 'none' ? pick('QR position', s.qrPos, corners, v => { s.qrPos = v; }) : null,
      el('button', { type: 'button', class: 'btn sm', onclick: saveFrame }, 'Save this frame for the team')].filter(Boolean));
  }
  function paintClip() {
    const len = d.duration ? (stopAt() - d.start).toFixed(1) + ' s long after trimming' : 'Length unknown until it is made';
    const out = el('p', { class: 'muted small', 'data-length': '1' }, len);
    const trim = () => { out.textContent = d.duration ? Math.max(0, stopAt() - d.start).toFixed(1) + ' s long after trimming' : len; vid.currentTime = d.start; };
    clipCard.replaceChildren(...[el('h3', {}, 'Trim and sound'),
      el('div', { class: 'cols3' }, secs('Start (seconds)', d.start, v => { d.start = v; trim(); }), secs('End (seconds, 0 = to the end)', d.end, v => { d.end = v; trim(); })), out,
      slider('Volume', s.volume, 0, 2, 0.05, v => { s.volume = v; vid.volume = music.volume = Math.min(1, v); changed(); }, v => Math.round(v * 100) + '%'),
      el('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' },
        el('button', { type: 'button', class: 'btn sm', onclick: () => pickFile('audio/mpeg,audio/mp4,.mp3,.m4a', f => {
          if (!VideoApi.mime(f).startsWith('audio/') || f.size > 30 * 1048576) { toast('Choose an MP3 or M4A up to 30 MB.', 'w'); return; }
          vid.pause(); d.audio = f; d.audioName = f.name; audioUrl.v = URL.createObjectURL(f); music.src = audioUrl.v; paintClip(); changed(); }) }, d.audio ? 'Change the sound' : 'Replace the sound'),
        d.audio ? el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { vid.pause(); d.audio = null; d.audioName = ''; audioUrl.v = ''; music.removeAttribute('src'); paintClip(); changed(); } }, 'Use the video’s sound') : null),
      d.audio ? el('p', { class: 'muted small' }, 'Sound: ' + d.audioName + '. Use only audio you have the right to use.') : null].filter(Boolean));
  }
  function paintText() {
    textCard.replaceChildren(el('h3', {}, s.meme ? 'Words on the video' : 'Captions and lower thirds'), el('p', { class: 'muted small' }, 'Times are seconds from the start of the finished video. Leave “to” at 0 to keep it until the end.'),
      ...s.captions.map((c, i) => el('div', { class: 'social-post', 'data-caption': String(i) }, el('h4', {}, (c.type === 'lower' ? 'Lower third ' : c.type === 'meme' ? 'Meme text ' : 'Caption ') + (i + 1)),
        text(c.type === 'lower' ? 'Name ' + (i + 1) : 'Words ' + (i + 1), c.text, v => { c.text = v; }, '', 200), c.type === 'lower' ? text('Title or role ' + (i + 1), c.sub, v => { c.sub = v; }, '', 100) : null, c.type === 'meme' ? pick('Position ' + (i + 1), c.pos, [['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], v => { c.pos = v; }) : null,
        el('div', { class: 'cols3' }, secs('From ' + (i + 1), c.from, v => { c.from = v; }), secs('To ' + (i + 1), c.to, v => { c.to = v; })),
        el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { s.captions.splice(i, 1); paintText(); changed(); } }, 'Remove'))),
      el('div', { class: 'row', style: 'gap:6px;margin-top:10px' }, (s.meme ? [['meme', '+ Meme text']] : [['caption', '+ Caption'], ['lower', '+ Lower third']]).map(([type, label]) => el('button', { type: 'button', class: 'btn sm', disabled: s.captions.length >= VIDEO_MAX_CAPTIONS || null,
        onclick: () => { const c = type === 'meme' ? videoMemeText('', 'bottom') : videoCaption(type); c.from = Math.max(0, Math.round((vid.currentTime - d.start) * 10) / 10) || 0; s.captions.push(c); paintText(); changed(); } }, label))));
  }
  async function saveFrame() {
    const det = await templateDetails(s.meme ? 'Save style' : 'Save frame', { name: brand().outletName + (s.meme ? ' video meme' : ' video frame'), shared: true }, 'video'); if (!det) return;
    try { const t = Creative.blank('template', det.name, { kind: 'video', video: videoLook(s) }); Object.assign(t, det); await Creative.save(t); toast(s.meme ? 'Style saved' : 'Frame saved', 's'); }
    catch (e) { toast('Could not save the frame: ' + e.message, 'e'); }
  }

  const makeBtn = el('button', { class: 'btn pri', onclick: make }, 'Make the video');
  async function make() {
    if (busy) return;
    const say = t => { progress.textContent = t; };
    if (!videoOnline()) { toast('Sign in on your website to make videos.', 'w'); return; }
    const max = Ent.lim('max_video_seconds'), stop = stopAt(), length = stop - d.start;
    if (max === 0) { Ent.upsell('Video is not included in your plan.', Ent.nextHint()); return; }
    if (Number.isFinite(stop) && length <= 0) { toast('The trim starts after the video ends.', 'w'); return; }
    if (max != null && Number.isFinite(stop) && length > max + 0.5) { toast(`Your plan allows videos up to ${max} seconds. Trim this one first.`, 'w'); return; }
    if (problem) { toast(problem, 'w'); return; }
    busy = true; makeBtn.disabled = true; vid.pause();
    const org = Org.current.id;
    try {
      if (!(await VideoApi.ready())) throw new Error('Video making is not switched on for this site yet.');
      await redraw(); await flush();
      const overlays = [];
      for (let i = 0; i < layers.length; i++) {
        say(`Preparing graphics ${i + 1} of ${layers.length}…`);
        const blob = await new Promise(r => layers[i].canvas.toBlob(r, 'image/png')); if (!blob) throw new Error('This browser could not make the graphics.');
        overlays.push({ id: await VideoApi.upload(org, blob, 'overlay.png', 'image/png'), from: layers[i].from, to: layers[i].to });
      }
      let audio = '';
      if (d.audio) { say('Uploading the sound…'); audio = await VideoApi.upload(org, d.audio, d.audioName, VideoApi.mime(d.audio)); }
      const spec = () => ({ name: d.name, meme: !!s.meme, ratio: s.ratio, res: s.res, fit: s.fit, start: d.start, end: d.end, volume: s.volume, box: videoBox(s), overlays, audio });
      const send = async () => { const up = await VideoApi.upload(org, d.file, d.fileName, d.mime, p => say('Uploading the video… ' + Math.round(p * 100) + '%')); d.uploaded = { org, id: up }; pending = true; await flush(); };
      const create = () => Rest.rpc('render_create', { org, input: d.uploaded.id, spec: spec() });
      /* the video is uploaded once; if that copy has since been removed it is sent again */
      if (!d.uploaded || d.uploaded.org !== org) await send();
      try { say('Adding it to the queue…'); await create(); }
      catch (e) { if (!/Upload the video first/.test(e.message)) throw e; await send(); await create(); }
      say(''); toast('Your video is in the queue', 's'); if (tok === App.tok) App.go(base);
    } catch (e) { say(''); toast(e.message, 'e'); }
    finally { busy = false; makeBtn.disabled = false; }
  }

  m.append(pageHead(s.meme ? 'Video meme' : 'Video', 'What you see is what is made.', [el('a', { class: 'btn', href: '#' + base }, 'Back')]), vid, music);
  paintFrame(); paintClip(); paintText();
  m.append(el('div', { class: 'editor video-editor' }, el('div', { class: 'ctl' }, frameCard, clipCard, textCard),
    el('div', { class: 'prev' }, canvas, el('div', { class: 'row', style: 'gap:8px;align-items:center;margin-bottom:10px' }, playBtn, scrub, clock), makeBtn, progress, warn, note)));
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);
  App.cleanup = () => { gone = true; cancelAnimationFrame(raf); vid.pause(); music.pause(); document.removeEventListener('visibilitychange', onHide); flush(); URL.revokeObjectURL(url); };
  redraw();
}
