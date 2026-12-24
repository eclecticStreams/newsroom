/* ---------- Social Post Studio: slides from screenshots (1.27.0) or a post link (1.29.0) ----------
   Nothing is ever invented. "Faithful" shows the screenshot itself (cropped, with details covered). "Recreate" redraws only
   what the person typed or checked, leaves missing things out, and always says that it is a recreation.
   Screenshots stay on this device: drafts live in this browser's per-outlet store and are not uploaded. */
const SOCIAL_SIZES = { portrait: [1080, 1350, 'Portrait 4:5'], square: [1080, 1080, 'Square 1:1'], story: [1080, 1920, 'Story 9:16'] };
const SOCIAL_MAX_SLIDES = 10;
const SOCIAL_NOTICE = 'Recreated from a screenshot. Not the original post.';
const SOCIAL_LINK_NOTICE = 'Recreated from a link. Not the original post.';
const socialSettings = () => ({ size: 'portrait', bg: 'dark', headline: '', credit: '', qr: false, link: '', showLogo: true, showHandle: true, counter: true });
const socialSettingsOf = p => Object.fromEntries(Object.keys(socialSettings()).filter(k => k !== 'credit' && k !== 'link' && k !== 'headline').map(k => [k, p[k]]));
const socialCrop = () => ({ l: 0, t: 0, r: 0, b: 0 });
const socialPiece = shot => ({ shot, crop: socialCrop(), hide: [] });
const socialPost = () => ({ name: '', handle: '', text: '', date: '', likes: '', reposts: '', replies: '', avatar: null });
const socialSlide = shot => ({ mode: 'faithful', pieces: [socialPiece(shot)], shot, posts: [socialPost()], checked: false });
/* A slide from a link has no screenshot: it can only be recreated, and starts unchecked. */
const socialLinkSlide = got => ({ mode: 'recreate', from: got.url, pieces: [], shot: null, checked: false, cut: !!got.cut, media: !!got.media,
  posts: [Object.assign(socialPost(), { name: got.name || '', handle: got.handle || '', text: got.text || '', date: got.date || '' })] });
function socialCropPx(img, c) {
  const x = Math.round(img.naturalWidth * c.l), y = Math.round(img.naturalHeight * c.t);
  return { x, y, w: Math.max(1, Math.round(img.naturalWidth * (1 - c.l - c.r))), h: Math.max(1, Math.round(img.naturalHeight * (1 - c.t - c.b))) };
}
/* Draw part of a screenshot with the hidden areas painted over. */
function socialDrawPiece(ctx, img, piece, x, y, k) {
  const c = socialCropPx(img, piece.crop);
  ctx.drawImage(img, c.x, c.y, c.w, c.h, x, y, c.w * k, c.h * k);
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, c.w * k, c.h * k); ctx.clip(); ctx.fillStyle = '#111';
  piece.hide.forEach(h => ctx.fillRect(x + (h.x * img.naturalWidth - c.x) * k, y + (h.y * img.naturalHeight - c.y) * k, h.w * img.naturalWidth * k, h.h * img.naturalHeight * k));
  ctx.restore();
}
/* Lay out a recreated post at scale s; returns its height, and draws when a context position is given. */
function socialLayoutPosts(ctx, posts, b, width, s, imgs, at) {
  let y = 0; const body = `"${b.fontBody}", ${BODY_FALLBACK}`;
  posts.forEach((p, i) => {
    const k = s * (i ? 0.8 : 1), indent = i ? 56 * s : 0, w = width - indent, av = p.avatar ? imgs.get(p.avatar) : null, x = at ? at.x + indent : 0, top = y;
    const line = (text, size, weight, colour, dx) => { ctx.font = `${weight} ${size}px ${body}`; if (at) { ctx.fillStyle = colour; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(text, x + (dx || 0), at.y + y, w - (dx || 0)); } y += size * 1.3; };
    const head = av ? 92 * k : 0;
    if (av && at) { const d = 74 * k, side = Math.min(av.naturalWidth, av.naturalHeight); ctx.save(); ctx.beginPath(); ctx.arc(x + d / 2, at.y + y + d / 2, d / 2, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(av, (av.naturalWidth - side) / 2, (av.naturalHeight - side) / 2, side, side, x, at.y + y, d, d); ctx.restore(); }
    if (p.name.trim()) line(p.name.trim(), 36 * k, 700, '#111318', head);
    if (p.handle.trim()) line(p.handle.trim(), 29 * k, 500, '#5b6472', head);
    if (av) y = Math.max(y, top + 84 * k);
    if (p.text.trim()) {
      y += 12 * k; ctx.font = `500 ${42 * k}px ${body}`;
      memeWrap(ctx, p.text.trim(), w).forEach(t => line(t, 42 * k, 500, '#111318'));
    }
    const meta = [p.date.trim(), ...[['likes', 'likes'], ['reposts', 'reposts'], ['replies', 'replies']].filter(([key]) => String(p[key]).trim()).map(([key, label]) => String(p[key]).trim() + ' ' + label)].filter(Boolean).join('  ·  ');
    if (meta) { y += 8 * k; line(meta, 27 * k, 500, '#5b6472'); }
    if (i && at) { ctx.fillStyle = '#c9ced8'; ctx.fillRect(at.x + 20 * s, at.y + top, 4, y - top); }
    y += 30 * s;
  });
  return Math.max(0, y - 30 * s);
}
/* Draw slide n. Returns { problem } when something will not fit. */
function socialDraw(canvas, post, n, brand, imgs, scale) {
  const [W, H] = SOCIAL_SIZES[post.size], slide = post.slides[n]; canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d'); ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.imageSmoothingQuality = 'high';
  const bg = post.bg === 'light' ? '#f1f2f6' : post.bg === 'brand' ? brand.colors.primary : '#0f1220', ink = contrastRatio(bg, '#ffffff') >= 3 ? '#ffffff' : '#111318';
  const body = `"${brand.fontBody}", ${BODY_FALLBACK}`, head = `"${brand.fontHead}", ${HEAD_FALLBACK}`, pad = 56;
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const text = (t, x, y, size, weight, align, max, font) => { ctx.font = `${weight} ${size}px ${font || body}`; ctx.fillStyle = ink; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle'; ctx.fillText(t, x, y, max); };
  let top = pad, problem = '';
  if (post.headline.trim()) {
    ctx.font = `700 58px ${head}`; const lines = memeWrap(ctx, post.headline.trim(), W - 2 * pad - 30);
    if (lines.length > 3) problem = 'The headline is too long.';
    const shown = lines.slice(0, 3); ctx.fillStyle = post.bg === 'brand' ? ink : brand.colors.primary; ctx.fillRect(pad, top, 10, shown.length * 66);
    shown.forEach((l, i) => text(l, pad + 30, top + 33 + i * 66, 58, 700, 'left', W - 2 * pad - 30, head));
    top += shown.length * 66 + 32;
  }
  const qr = post.qr && post.link.trim(), foot = qr ? 150 : 96, footY = H - pad - foot;
  let right = W - pad;
  if (qr) {
    try {
      const m = QR.encode(post.link.trim(), 'M'), cell = 150 / (m.length + 4), x = W - pad - 150, y = footY;
      ctx.fillStyle = '#fff'; ctx.fillRect(x, y, 150, 150); ctx.fillStyle = '#000';
      for (let r = 0; r < m.length; r++) for (let c = 0; c < m.length; c++) if (m[r][c]) ctx.fillRect(Math.round(x + (c + 2) * cell), Math.round(y + (r + 2) * cell), Math.ceil(cell), Math.ceil(cell));
      right = x - 28;
    } catch (e) { problem = 'The link is too long for a QR code.'; }
  }
  const logo = post.showLogo ? imgs.get(logoSource(brand)) : null, mid = footY + foot / 2;
  if (logo) { const k = Math.min(360 / logo.naturalWidth, 76 / logo.naturalHeight); ctx.drawImage(logo, pad, mid - logo.naturalHeight * k / 2, logo.naturalWidth * k, logo.naturalHeight * k); }
  else if (post.showLogo) text(brand.outletName, pad, mid, 38, 700, 'left', (right - pad) * 0.55, head);
  if (post.showHandle) {
    const lines = [brand.handle, pretty(brand.siteUrl)].filter((v, i, a) => v && a.indexOf(v) === i);
    lines.forEach((l, i) => text(l, right, mid + (i - (lines.length - 1) / 2) * 34, 27, 600, 'right', (right - pad) * 0.45));
  }
  const creditY = footY - 34;
  ctx.globalAlpha = 0.3; ctx.fillStyle = ink; ctx.fillRect(pad, creditY + 22, W - 2 * pad, 2); ctx.globalAlpha = 1;
  if (post.credit.trim()) text('Source: ' + post.credit.trim(), pad, creditY, 28, 600, 'left', W - 2 * pad - 140);
  if (post.counter && post.slides.length > 1) text(`${n + 1}/${post.slides.length}`, W - pad, creditY, 28, 700, 'right');
  const area = { x: pad, y: top, w: W - 2 * pad, h: creditY - 40 - top };
  if (slide.mode === 'faithful') {
    const got = slide.pieces.map(p => ({ p, img: imgs.get(p.shot) })).filter(o => o.img);
    if (got.length) {
      const gap = 20, sizes = got.map(o => { const c = socialCropPx(o.img, o.p.crop), k = area.w / c.w; return { k, h: c.h * k }; });
      const total = sizes.reduce((a, s) => a + s.h, 0), f = Math.min(1, (area.h - gap * (got.length - 1)) / total);
      let y = area.y + (area.h - (total * f + gap * (got.length - 1))) / 2;
      got.forEach((o, i) => { socialDrawPiece(ctx, o.img, o.p, area.x + area.w * (1 - f) / 2, y, sizes[i].k * f); y += sizes[i].h * f + gap; });
    }
  } else {
    const inner = area.w - 80, noteH = 58, room = area.h - noteH - 80;
    let s = 1.15, h = socialLayoutPosts(ctx, slide.posts, brand, inner, s, imgs);
    while (h > room && s > 0.5) { s *= 0.95; h = socialLayoutPosts(ctx, slide.posts, brand, inner, s, imgs); }
    if (h > room) problem = 'There is too much text for one slide. Move some to another slide.';
    const cardH = Math.min(h, room) + 80, cy = area.y + (area.h - cardH - noteH) / 2;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(area.x, cy, area.w, cardH);
    ctx.save(); ctx.beginPath(); ctx.rect(area.x, cy, area.w, cardH); ctx.clip(); socialLayoutPosts(ctx, slide.posts, brand, inner, s, imgs, { x: area.x + 40, y: cy + 40 }); ctx.restore();
    text(slide.from ? SOCIAL_LINK_NOTICE : SOCIAL_NOTICE, W / 2, cy + cardH + 32, 27, 600, 'center', area.w);
  }
  return { problem };
}
/* Why this slide cannot be downloaded yet, or ''. */
function socialSlideProblem(post, n) {
  const s = post.slides[n];
  if (s.mode !== 'recreate') return s.pieces.length ? '' : 'Slide ' + (n + 1) + ' has no screenshot.';
  if (!s.posts.some(p => p.text.trim())) return 'Type or read the words of the post on slide ' + (n + 1) + '.';
  if (!s.checked) return 'Check slide ' + (n + 1) + (s.from ? ' against the original post' : ' against its screenshot') + ' and tick the box.';
  return '';
}
async function socialAssets(post, shots, brand) {
  await ensureFonts(brand);
  const imgs = new Map(), want = new Map(Object.entries(shots));
  post.slides.forEach(s => s.posts.forEach(p => { if (p.avatar) want.set(p.avatar, p.avatar); }));
  const logo = logoSource(brand); if (logo) want.set(logo, logo);
  await Promise.all([...want].map(async ([key, src]) => { const i = await loadImage(src); if (i) imgs.set(key, i); }));
  return imgs;
}

/* A plain (uncompressed) ZIP, so a set of slides downloads as one file on any phone. */
const CRC_TABLE = (() => Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }))();
function zipStore(files) {
  const enc = new TextEncoder(), parts = [], dir = []; let offset = 0;
  const rec = (len, fill) => { const u = new Uint8Array(len), v = new DataView(u.buffer); fill(v); return u; };
  files.forEach(f => {
    const name = enc.encode(f.name); let c = 0xffffffff; for (const byte of f.data) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8); c = (c ^ 0xffffffff) >>> 0;
    const local = rec(30, v => { v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x800, true); v.setUint16(12, 0x21, true); v.setUint32(14, c, true); v.setUint32(18, f.data.length, true); v.setUint32(22, f.data.length, true); v.setUint16(26, name.length, true); });
    dir.push(rec(46, v => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); v.setUint16(8, 0x800, true); v.setUint16(14, 0x21, true); v.setUint32(16, c, true); v.setUint32(20, f.data.length, true); v.setUint32(24, f.data.length, true); v.setUint16(28, name.length, true); v.setUint32(42, offset, true); }), name);
    parts.push(local, name, f.data); offset += 30 + name.length + f.data.length;
  });
  const size = dir.reduce((a, b) => a + b.length, 0);
  const end = rec(22, v => { v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, offset, true); });
  return new Blob([...parts, ...dir, end], { type: 'application/zip' });
}

/* Text reading on this device (Tesseract, Apache-2.0, files in public/ocr). Loaded only when first asked for. */
const Ocr = {
  worker: null, onProgress: null,
  available: () => location.protocol === 'http:' || location.protocol === 'https:',
  async start() {
    if (this.worker) return this.worker;
    const base = location.origin + '/ocr';
    if (!window.Tesseract) await new Promise((res, rej) => { const s = el('script', { src: base + '/tesseract.min.js' }); s.onload = res; s.onerror = () => { s.remove(); rej(new Error('The text reader could not be downloaded. Check your connection and try again.')); }; document.head.append(s); });
    this.worker = await window.Tesseract.createWorker('eng', 1, { workerPath: base + '/worker.min.js', corePath: base, langPath: base, workerBlobURL: false, logger: m => { if (this.onProgress) this.onProgress(m); } });
    return this.worker;
  },
  async read(canvas) { const w = await this.start(), r = await w.recognize(canvas); return String(r.data.text || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }
};
