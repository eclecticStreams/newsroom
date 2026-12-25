/* ---------- Branded Video Studio: the look of a video (1.31.0) ----------
   The same drawing makes the on-screen preview and the transparent pictures the render worker lays over the video,
   so what is previewed is what is made. */
const VIDEO_RATIOS = { '9:16': 'Story / Reel 9:16', '1:1': 'Square 1:1', '4:5': 'Portrait 4:5', '16:9': 'Landscape 16:9' };
const VIDEO_PIXELS = { '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350], '16:9': [1920, 1080] };
const VIDEO_MAX_CAPTIONS = 15;
const videoSize = s => VIDEO_PIXELS[s.ratio].map(n => s.res === '720' ? Math.round(n * 2 / 3 / 2) * 2 : n);
const videoSettings = () => ({ ratio: '9:16', res: '1080', fit: 'cover', frame: 'band', colour: 'brand', title: '', showLogo: true, logoPos: 'tl', logoSize: 0.22, showHandle: true, qr: false, qrPos: 'br', link: '', volume: 1, captions: [] });
const videoLook = s => { const c = clone(s); c.captions = []; c.title = ''; c.link = ''; return c; };
/* Video memes (1.32.0): original starting points, each filed under a Meme Studio category the platform owner controls. */
const videoMemeText = (text, pos, from, to) => ({ type: 'meme', pos, text: text || '', sub: '', from: from || 0, to: to || 0 });
const videoMeme = (title, frame, captions) => Object.assign(videoSettings(), { meme: true, frame, ratio: '4:5', brandMode: 'logo', custom: '', showLogo: false, showHandle: false, title, captions: captions || [] });
const VIDEO_MEMES = [
  ['bar', 'Caption above the video', 'Reactions', 'A white bar with your line, over the clip.', () => videoMeme('Me when the lecturer says the test is today', 'meme')],
  ['top-bottom', 'Top and bottom words', 'Sarcasm', 'Big outlined words over the whole clip.', () => videoMeme('', 'none', [videoMemeText('When you see it', 'top'), videoMemeText('And you cannot unsee it', 'bottom')])],
  ['punchline', 'Setup, then punchline', 'Everyday Situations', 'The second line arrives after two seconds.', () => videoMeme('', 'none', [videoMemeText('Me: just five more minutes', 'top'), videoMemeText('Three hours later', 'bottom', 2)])],
  ['newsroom', 'Newsroom mood', 'Journalism and Newsroom', 'A newsroom line above the clip.', () => videoMeme('The newsroom when the embargo lifts', 'meme')],
  ['campus', 'Campus moment', 'Campus Life', 'Words that change half way.', () => videoMeme('', 'none', [videoMemeText('Before registration', 'top', 0, 2), videoMemeText('After registration', 'top', 2)])]
].map(([id, title, category, hint, make]) => ({ id, title, category, hint, make }));
const videoCaption = type => ({ type, text: '', sub: '', from: 0, to: 0 });
/* Where the video sits inside the frame, as fractions of the picture. */
function videoBox(s) {
  const tall = s.ratio !== '16:9';
  if (s.frame === 'meme') return { x: 0, y: tall ? 0.2 : 0.24, w: 1, h: tall ? 0.8 : 0.76 };
  if (s.frame === 'band') return { x: 0, y: tall ? 0.12 : 0.14, w: 1, h: tall ? 0.76 : 0.72 };
  if (s.frame === 'border') return s.ratio === '16:9' ? { x: 0.025, y: 0.044, w: 0.95, h: 0.816 } : { x: 0.045, y: 0.03, w: 0.91, h: 0.85 };
  return { x: 0, y: 0, w: 1, h: 1 };
}
const videoBoxPx = (s, W, H) => { const b = videoBox(s), even = n => Math.max(2, Math.round(n / 2) * 2), w = even(b.w * W), h = even(b.h * H); return { w, h, x: Math.min(Math.round(b.x * W), W - w), y: Math.min(Math.round(b.y * H), H - h) }; };
const videoColour = (s, brand) => s.colour === 'light' ? '#f1f2f6' : s.colour === 'dark' ? '#0f1220' : brand.colors.primary;
const videoCorner = (pos, W, H, w, h, m, box) => ({ x: pos[1] === 'l' ? box.x + m : box.x + box.w - m - w, y: pos[0] === 't' ? box.y + m : box.y + box.h - m - h });

/* A meme's white bar and its small branding. */
function videoDrawMeme(ctx, s, brand, imgs, W, H) {
  const u = Math.min(W, H) / 1080, box = videoBoxPx(s, W, H), head = `"${brand.fontHead}", ${HEAD_FALLBACK}`; let drew = false;
  if (s.frame === 'meme') {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); ctx.clearRect(box.x, box.y, box.w, box.h); drew = true;
    memeText(ctx, { text: s.title, font: 'Barlow', size: 66 * u, color: '#111111', strokeW: 0, align: 'center', x: 40 * u, y: 14 * u, w: W - 80 * u, h: box.y - 28 * u });
  }
  const logo = s.brandMode === 'logo' ? imgs.get(logoSource(brand)) : null, words = s.brandMode === 'custom' ? (s.custom || '').trim() : s.brandMode === 'logo' && !logo ? brand.outletName : '';
  const right = box.x + box.w - 24 * u, bottom = box.y + box.h - 24 * u;
  ctx.save(); ctx.globalAlpha = 0.85;
  if (logo) { const k = Math.min(200 * u / logo.naturalWidth, 70 * u / logo.naturalHeight); ctx.drawImage(logo, right - logo.naturalWidth * k, bottom - logo.naturalHeight * k, logo.naturalWidth * k, logo.naturalHeight * k); drew = true; }
  else if (words) { ctx.font = `700 ${30 * u}px ${head}`; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 6 * u; ctx.fillStyle = '#ffffff'; ctx.fillText(words, right, bottom, W * 0.5); drew = true; }
  ctx.restore();
  return { drew, problem: '' };
}
/* Frame, title, logo, handle and QR: the parts that stay for the whole video. Returns false when there is nothing to draw. */
function videoDrawStatic(ctx, s, brand, imgs, W, H) {
  if (s.meme) return videoDrawMeme(ctx, s, brand, imgs, W, H);
  const u = Math.min(W, H) / 1080, box = videoBoxPx(s, W, H), framed = s.frame !== 'none';
  const head = `"${brand.fontHead}", ${HEAD_FALLBACK}`, body = `"${brand.fontBody}", ${BODY_FALLBACK}`;
  const bg = videoColour(s, brand), ink = framed ? (contrastRatio(bg, '#ffffff') >= 3 ? '#ffffff' : '#111318') : '#ffffff';
  let drew = false, problem = '', titleEnd = 0;
  if (framed) { ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H); ctx.clearRect(box.x, box.y, box.w, box.h); drew = true; }
  const logo = s.showLogo ? imgs.get(logoSource(brand)) : null, name = s.showLogo && !logo ? brand.outletName : '';
  const title = s.title.trim(), handle = s.showHandle ? [brand.handle, pretty(brand.siteUrl)].filter(Boolean)[0] || '' : '';
  const plate = (x, y, w, h) => { if (framed) return; ctx.fillStyle = 'rgba(8,10,18,.72)'; ctx.fillRect(x, y, w, h); };
  const bandTop = framed ? box.y : 0, bandBottom = H - box.y - box.h;
  if (title) {
    let size = 72 * u, lines; const maxW = W - 120 * u, room = s.frame === 'band' ? bandTop - 24 * u : 150 * u;
    do { ctx.font = `700 ${size}px ${head}`; lines = memeWrap(ctx, title, maxW); if (lines.length * size * 1.18 <= room && lines.length <= 3) break; size *= 0.92; } while (size > 24 * u);
    if (lines.length > 3) { problem = 'The title is too long.'; lines = lines.slice(0, 3); }
    const h = lines.length * size * 1.18;
    /* a border frame has no top band, so the title sits on a plate over the video */
    const y = s.frame === 'band' ? (bandTop - h) / 2 : (framed ? box.y + 24 * u : 40 * u);
    if (s.frame !== 'band') { ctx.fillStyle = 'rgba(8,10,18,.72)'; ctx.fillRect(box.x + 24 * u, y - 14 * u, box.w - 48 * u, h + 28 * u); titleEnd = y + h + 14 * u; }
    ctx.fillStyle = s.frame === 'band' ? ink : '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((l, i) => ctx.fillText(l, W / 2, y + size * 1.18 * (i + 0.5), maxW)); drew = true;
  }
  const inBand = framed && (s.frame === 'band' || s.frame === 'border');
  if (logo || name) {
    let w, h; const maxW = W * s.logoSize, maxH = inBand ? bandBottom * 0.6 : H * 0.14;
    if (logo) { const k = Math.min(maxW / logo.naturalWidth, maxH / logo.naturalHeight); w = logo.naturalWidth * k; h = logo.naturalHeight * k; }
    else { ctx.font = `700 ${34 * u}px ${head}`; w = Math.min(ctx.measureText(name).width, W * 0.45); h = 40 * u; }
    const at = inBand ? { x: 40 * u, y: H - bandBottom / 2 - h / 2 } : videoCorner(s.logoPos, W, H, w, h, 40 * u, box);
    if (!inBand && s.logoPos[0] === 't' && titleEnd) at.y = Math.max(at.y, titleEnd + 24 * u);   // never on top of the title
    if (!logo) plate(at.x - 14 * u, at.y - 10 * u, w + 28 * u, h + 20 * u);
    if (logo) ctx.drawImage(logo, at.x, at.y, w, h); else { ctx.fillStyle = ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(name, at.x, at.y + h / 2, w); }
    drew = true;
  }
  let right = W - 40 * u;
  if (s.qr && s.link.trim()) {
    try {
      const m = QR.encode(s.link.trim(), 'M'), side = inBand ? Math.min(bandBottom * 0.82, 200 * u) : 190 * u, cell = side / (m.length + 4);
      const at = inBand ? { x: right - side, y: H - bandBottom / 2 - side / 2 } : videoCorner(s.qrPos, W, H, side, side, 32 * u, box);
      ctx.fillStyle = '#fff'; ctx.fillRect(at.x, at.y, side, side); ctx.fillStyle = '#000';
      for (let r = 0; r < m.length; r++) for (let c = 0; c < m.length; c++) if (m[r][c]) ctx.fillRect(Math.floor(at.x + (c + 2) * cell), Math.floor(at.y + (r + 2) * cell), Math.ceil(cell), Math.ceil(cell));
      if (inBand) right = at.x - 24 * u; drew = true;
    } catch (e) { problem = 'The link is too long for a QR code.'; }
  }
  if (handle) {
    ctx.font = `600 ${30 * u}px ${body}`; const w = Math.min(ctx.measureText(handle).width, W * 0.45), y = inBand ? H - bandBottom / 2 : H - 48 * u;
    const x = inBand ? right : W - 40 * u;
    plate(x - w - 14 * u, y - 24 * u, w + 28 * u, 48 * u);
    ctx.fillStyle = ink; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(handle, x, y, w); drew = true;
  }
  return { drew, problem };
}
/* One timed caption or lower third, drawn over the video area. */
function videoDrawCaption(ctx, s, c, brand, W, H) {
  const u = Math.min(W, H) / 1080, box = videoBoxPx(s, W, H), body = `"${brand.fontBody}", ${BODY_FALLBACK}`, head = `"${brand.fontHead}", ${HEAD_FALLBACK}`;
  if (c.type === 'meme') {
    const h = box.h * 0.24, y = c.pos === 'top' ? box.y + 20 * u : c.pos === 'middle' ? box.y + (box.h - h) / 2 : box.y + box.h - h - (s.brandMode === 'none' ? 20 * u : 100 * u);
    memeText(ctx, { text: c.text, upper: true, font: 'Anton', size: 96 * u, color: '#ffffff', stroke: '#000000', strokeW: 8 * u, align: 'center', x: box.x + 40 * u, y, w: box.w - 80 * u, h });
    return;
  }
  const base = box.y + box.h - (s.frame === 'none' ? 230 * u : 40 * u);
  if (c.type === 'lower') {
    ctx.font = `700 ${48 * u}px ${head}`; const a = ctx.measureText(c.text).width; ctx.font = `500 ${30 * u}px ${body}`;
    const w = Math.min(box.w - 80 * u, Math.max(a, ctx.measureText(c.sub).width) + 60 * u), h = (c.sub.trim() ? 128 : 88) * u, x = box.x + 40 * u, y = base - h;
    ctx.fillStyle = 'rgba(8,10,18,.86)'; ctx.fillRect(x, y, w, h); ctx.fillStyle = brand.colors.primary; ctx.fillRect(x, y, 10 * u, h);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `700 ${48 * u}px ${head}`; ctx.fillText(c.text, x + 34 * u, y + 46 * u, w - 50 * u);
    if (c.sub.trim()) { ctx.font = `500 ${30 * u}px ${body}`; ctx.fillText(c.sub, x + 34 * u, y + 96 * u, w - 50 * u); }
    return;
  }
  ctx.font = `700 ${46 * u}px ${body}`;
  const lines = memeWrap(ctx, c.text.trim(), box.w - 140 * u).slice(0, 4), lh = 60 * u, h = lines.length * lh;
  const w = Math.min(box.w - 80 * u, Math.max(...lines.map(l => ctx.measureText(l).width)) + 48 * u), x = box.x + box.w / 2, y = base - h;
  ctx.fillStyle = 'rgba(8,10,18,.78)'; ctx.fillRect(x - w / 2, y - 14 * u, w, h + 28 * u);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; lines.forEach((l, i) => ctx.fillText(l, x, y + lh * (i + 0.5), w));
}
/* The overlay pictures at full size: [{canvas, from, to}] */
function videoLayers(s, brand, imgs) {
  const [W, H] = videoSize(s), make = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }, out = [];
  const base = make(), got = videoDrawStatic(base.getContext('2d'), s, brand, imgs, W, H);
  if (got.drew) out.push({ canvas: base, from: 0, to: 0 });
  s.captions.filter(c => c.text.trim()).slice(0, VIDEO_MAX_CAPTIONS).forEach(c => { const cv = make(); videoDrawCaption(cv.getContext('2d'), s, c, brand, W, H); out.push({ canvas: cv, from: Math.max(0, +c.from || 0), to: Math.max(0, +c.to || 0) }); });
  return { layers: out, problem: got.problem };
}
const videoShows = (layer, t) => layer.to > layer.from ? t >= layer.from && t <= layer.to : t >= layer.from;

/* Talking to the private video storage. */
const VideoApi = {
  mime(file) {
    const ext = String(file.name || '').split('.').pop().toLowerCase();
    return ({ mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', png: 'image/png' })[ext] || file.type;
  },
  async call(body) {
    const ask = async () => httpJson('/api/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, await Auth.token());
    try { return await ask(); } catch (e) { if (e.status === 401 && Auth.session) { await Auth.refresh(); return ask(); } throw e; }
  },
  async ready() { try { const r = await fetch('/api/render?op=status'); return r.ok && !!(await r.json()).configured; } catch (e) { return false; } },
  async upload(org, blob, name, mime, onProgress) {
    const reg = await Rest.rpc('video_upload_request', { org, file_name: name, file_mime: mime, file_size: blob.size });
    const sign = await this.call({ op: 'sign', file_id: reg.id });
    await new Promise((res, rej) => {
      const x = new XMLHttpRequest(); x.open('PUT', sign.url); x.setRequestHeader('Content-Type', mime);
      x.upload.onprogress = e => { if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = () => x.status < 300 ? res() : rej(new Error('The upload was refused. Please try again.'));
      x.onerror = () => rej(new Error('The upload stopped. Check your connection and try again.'));
      x.send(blob);
    });
    await this.call({ op: 'confirm', file_id: reg.id });
    return reg.id;
  }
};
