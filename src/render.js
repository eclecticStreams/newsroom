/* Mediary — rendering engine.
   Templates are pure draw functions:  TEMPLATES[kind][styleId](d)
   `d` carries the 2D context, size, effective brand, loaded images and helpers,
   so every template reads logos, colours, contacts and labels from Brand Settings. */

/* Both the classic Frontpage and the news graphics have 10 styles (ids 0-9). Each kind has its own set of layouts. */
const PULSE_STYLES = [
  { id: 0, name: 'Classic', blurb: 'The original layout (default).' },
  { id: 1, name: 'Breaking Redline', blurb: 'Full-bleed photo, red alert bands, urgent tone.' },
  { id: 2, name: 'Editorial Prime', blurb: 'Serif headlines, ruled columns, magazine feel.' },
  { id: 3, name: 'Global Desk', blurb: 'World-map backdrop, centred international desk look.' },
  { id: 4, name: 'DataPoint', blurb: 'Numbered tiles; the only figure shown is the real count of stories.' },
  { id: 5, name: 'Frontline', blurb: 'Diagonal poster cut with a stacked bold headline.' },
  { id: 6, name: 'Spotlight', blurb: 'Wide lead photo, bold colour headline card, photo rows below.' },
  { id: 7, name: 'Newsflash', blurb: 'Full-bleed lead with the headline on the image and numbered text updates.' },
  { id: 8, name: 'Statement', blurb: 'Huge text-first lead headline beside a slanted photo.' },
  { id: 9, name: 'Polaroid', blurb: 'Tilted photo prints with tape.' }
];
const STYLES = [
  { id: 0, name: 'Classic', blurb: 'The original layout (default).' },
  { id: 1, name: 'Breaking Redline', blurb: 'Full-bleed photo, red alert bands, urgent tone.' },
  { id: 2, name: 'Editorial Prime', blurb: 'Serif headlines, ruled columns, magazine feel.' },
  { id: 3, name: 'Global Desk', blurb: 'World-map backdrop, centred international desk look.' },
  { id: 4, name: 'DataPoint', blurb: 'Grid of key-point cards; only numbers found in the text are called out.' },
  { id: 5, name: 'Frontline', blurb: 'Diagonal poster cut with a stacked bold headline.' },
  { id: 6, name: 'Spotlight', blurb: 'Big photo on top with a bold colour headline card.' },
  { id: 7, name: 'Newsflash', blurb: 'Full-bleed photo, headline over the image, ticker strip.' },
  { id: 8, name: 'Statement', blurb: 'Slim photo banner and a huge, text-first headline.' },
  { id: 9, name: 'Polaroid', blurb: 'Tilted photo frame with tape and a centred headline.' },
  { id: 10, name: 'Broadsheet Column', blurb: 'Cream paper, masthead band, serif headline, ruled like print.' },
  { id: 11, name: 'Bold Block', blurb: 'Brand-colour slab with a huge headline; photo card cuts across it.' },
  { id: 12, name: 'Sidebar', blurb: 'Tall colour spine with a vertical label, one clean column.' },
  { id: 13, name: 'Quote Card', blurb: 'Round portrait, big quote mark, serif italic headline.' },
  { id: 14, name: 'Photo Frame', blurb: 'Cream border, framed photo, white headline card.' },
  { id: 15, name: 'Clean White', blurb: 'Photo first, soft corners, dark headline, lots of air.' },
  { id: 16, name: 'Roundel', blurb: 'Circular photo with a halo ring, all centred.' },
  { id: 17, name: 'Cover Story', blurb: 'Full-page photo, big masthead, serif headline.' },
  { id: 18, name: 'Dispatch', blurb: 'Black-and-white photo on a colour block, stamp label.' },
  { id: 19, name: 'Daily Date', blurb: 'Oversized day number with month and weekday.' }
];
const SIZES = { individual: { w: 1024, h: 1536 }, pulse: { w: 1149, h: 1369 } };
const TEMPLATES = { individual: {}, pulse: {} };
function sizeOf(kind, cfg) { if (kind === 'studio' || kind === 'frontpage') { let id = (cfg && cfg.sizeId) || 'portrait'; if (kind === 'studio' && cfg && cfg.templateId) id = studioSizeFor(studioTemplate(cfg.templateId), id); const z = STUDIO_SIZES[id] || STUDIO_SIZES.portrait; return { w: z.w, h: z.h }; } return SIZES[kind]; }

/* ---------- fonts ---------- */
const HEAD_FALLBACK = '"Barlow Condensed","Roboto Condensed","Liberation Sans Narrow","Arial Narrow",sans-serif';
const BODY_FALLBACK = '"Barlow","Inter","Roboto","Helvetica Neue",Arial,sans-serif';
function fontString(brand, kind, size, weight, italic) {
  const fam = kind === 'head' ? brand.fontHead : kind === 'serif' ? 'Playfair Display' : brand.fontBody;
  const fb = kind === 'head' ? HEAD_FALLBACK : kind === 'serif' ? 'Georgia,"DejaVu Serif",serif' : BODY_FALLBACK;
  const w = weight || (kind === 'head' ? brand.headWeight : brand.bodyWeight);
  return `${italic ? 'italic ' : ''}${w} ${size}px "${fam}",${fb}`;
}
async function ensureFonts(brand) {
  if (!document.fonts || !document.fonts.load) return;
  const css = document.getElementById('gfonts');   // the font stylesheet no longer blocks the first screen, so wait for it before drawing
  if (css && !css.dataset.ready && navigator.onLine !== false) { await new Promise(r => { css.addEventListener('load', r, { once: true }); css.addEventListener('error', r, { once: true }); setTimeout(r, 2500); }); css.dataset.ready = 1; }   // wait once only
  const jobs = [];
  [[brand.fontHead, [brand.headWeight, 700, 800]], [brand.fontBody, [400, brand.bodyWeight, 600, 700]], ['Playfair Display', [700, 800]]].forEach(([f, ws]) => {
    [...new Set(ws)].forEach(w => { jobs.push(document.fonts.load(`${w} 40px "${f}"`)); jobs.push(document.fonts.load(`italic ${w} 40px "${f}"`)); });
  });
  await Promise.race([Promise.allSettled(jobs), new Promise(r => setTimeout(r, 3500))]);
}

/* ---------- text ---------- */
function wrapText(ctx, text, maxW) {
  const lines = [];
  String(text).split('\n').forEach(par => {
    let line = '';
    par.split(/\s+/).filter(Boolean).forEach(word => {
      // break words wider than the line
      while (ctx.measureText(word).width > maxW && word.length > 1) {
        let n = word.length - 1; while (n > 1 && ctx.measureText(word.slice(0, n)).width > maxW) n--;
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, n)); word = word.slice(n);
      }
      const t = line ? line + ' ' + word : word;
      if (line && ctx.measureText(t).width > maxW) { lines.push(line); line = word; } else line = t;
    });
    lines.push(line);
  });
  while (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}
/* Largest font size in [min,start] whose wrapped text fits w×h. At `min` it truncates with an ellipsis and warns. */
function fitBlock(d, text, o) {
  const ctx = d.ctx;
  const t = (o.upper ? String(text || '').toUpperCase() : String(text || '')).replace(/[ \t]+/g, ' ').trim();
  const fontAt = s => d.font(o.kind || 'body', s, o.weight, o.italic);
  if (!t) { ctx.font = fontAt(o.min); return { size: o.min, lines: [], lh: o.min * (o.lh || 1.2), truncated: false }; }
  for (let s = o.start; s >= o.min; s--) {
    ctx.font = fontAt(s);
    if (s > o.min && t.split(' ').some(w => ctx.measureText(w).width > o.w)) continue; // never break a word above the minimum size
    const lines = wrapText(ctx, t, o.w), lh = s * (o.lh || 1.2);
    if (lines.length * lh <= o.h + 0.5 && (!o.maxLines || lines.length <= o.maxLines)) return { size: s, lines, lh, truncated: false };
  }
  const s = o.min; ctx.font = fontAt(s);
  let lines = wrapText(ctx, t, o.w); const lh = s * (o.lh || 1.2);
  const maxL = Math.max(1, Math.min(o.maxLines || 99, Math.floor(o.h / lh)));
  lines = lines.slice(0, maxL);
  let last = lines[maxL - 1] || '';
  while (last.length > 1 && ctx.measureText(last + '…').width > o.w) last = last.slice(0, -1);
  lines[maxL - 1] = last.trimEnd() + '…';
  d.warn(`${o.label || 'Text'} is too long for this layout and was cut off at a readable size. Shorten it or pick another style.`);
  return { size: s, lines, lh, truncated: true };
}
function drawLines(ctx, fit, x, y, align) {
  ctx.textAlign = align || 'left'; ctx.textBaseline = 'top';
  fit.lines.forEach((l, i) => ctx.fillText(l, x, y + i * fit.lh));
  return y + fit.lines.length * fit.lh;
}
function fitOne(d, text, maxW, kind, weight, start, min, italic) { // single line; shrink then ellipsis
  const ctx = d.ctx; let s = start;
  for (; s >= min; s--) { ctx.font = d.font(kind, s, weight, italic); if (ctx.measureText(text).width <= maxW) return text; }
  ctx.font = d.font(kind, min, weight, italic); let t = String(text);
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}

/* ---------- shapes ---------- */
function rr(ctx, x, y, w, h, r) {
  const tl = Array.isArray(r) ? r : [r, r, r, r]; // tl,tr,br,bl
  ctx.beginPath(); ctx.moveTo(x + tl[0], y); ctx.lineTo(x + w - tl[1], y); if (tl[1]) ctx.arcTo(x + w, y, x + w, y + tl[1], tl[1]);
  ctx.lineTo(x + w, y + h - tl[2]); if (tl[2]) ctx.arcTo(x + w, y + h, x + w - tl[2], y + h, tl[2]);
  ctx.lineTo(x + tl[3], y + h); if (tl[3]) ctx.arcTo(x, y + h, x, y + h - tl[3], tl[3]);
  ctx.lineTo(x, y + tl[0]); if (tl[0]) ctx.arcTo(x, y, x + tl[0], y, tl[0]); ctx.closePath();
}
function para(ctx, x, y, w, h, skew) { // parallelogram, slanted to the right at the top
  ctx.beginPath(); ctx.moveTo(x + skew, y); ctx.lineTo(x + w + skew, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath();
}
function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return `rgba(255,255,255,${a})`;
  const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
function shade(hex, f) { // f -1..1
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex;
  const n = parseInt(m[1], 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const t = f < 0 ? 0 : 255, p = Math.abs(f);
  r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b);
  return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
}
function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0; const n = parseInt(m[1], 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

/* ---------- brand colours from a logo ---------- */
function _hex(r, g, b) { return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
function _hsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, dl = mx - mn; let h = 0, s = 0;
  if (dl) { s = dl / (1 - Math.abs(2 * l - 1)); h = mx === r ? ((g - b) / dl) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4; h = (h * 60 + 360) % 360; } return { h, s, l }; }
function _fromHsl(h, s, l) { const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2; let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x]; else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  return _hex((r + m) * 255, (g + m) * 255, (b + m) * 255); }
function toDarkTone(hex, l) { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return '#050a1e'; const n = parseInt(m[1], 16), o = _hsl(n >> 16, (n >> 8) & 255, n & 255); return _fromHsl(o.h, Math.min(0.75, o.s), l == null ? 0.09 : l); }
/* Looks at the pixels of an image and returns { colors: [{hex, share}], neutrals: [{hex, share}] }, most prominent first. Transparent pixels are ignored. */
async function extractPalette(src, max) {
  max = max || 6; const img = await loadImage(src); if (!img) return { colors: [], neutrals: [] };
  const iw = img.naturalWidth || img.width || 1, ih = img.naturalHeight || img.height || 1, k = Math.min(1, 120 / Math.max(iw, ih));
  const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(iw * k)); cv.height = Math.max(1, Math.round(ih * k));
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0, cv.width, cv.height);
  let data; try { data = cx.getImageData(0, 0, cv.width, cv.height).data; } catch (e) { return { colors: [], neutrals: [] }; }
  const B = new Map(); let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 140) continue; total++;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const e = B.get(key) || { n: 0, r: 0, g: 0, b: 0 }; e.n++; e.r += data[i]; e.g += data[i + 1]; e.b += data[i + 2]; B.set(key, e);
  }
  if (!total) return { colors: [], neutrals: [] };
  const chroma = [], neutral = [];
  B.forEach(e => { const r = e.r / e.n, g = e.g / e.n, b = e.b / e.n, h = _hsl(r, g, b), o = { r, g, b, n: e.n, s: h.s, l: h.l }; (h.s < 0.2 || h.l < 0.07 || h.l > 0.95 ? neutral : chroma).push(o); });
  const dist = (a, b) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
  const pick = (list, minShare, limit, gap, weight) => {
    list.sort((a, b) => weight(b) - weight(a)); const out = [];
    for (const c of list) { if (c.n / total < minShare) continue; const near = out.find(o => dist(o, c) < gap); if (near) { near.n += c.n; continue; } out.push({ r: c.r, g: c.g, b: c.b, n: c.n }); if (out.length >= limit) break; }
    return out.map(c => ({ hex: _hex(c.r, c.g, c.b), share: c.n / total }));
  };
  return { colors: pick(chroma, 0.004, max, 70, c => c.n * (0.4 + c.s)), neutrals: pick(neutral, 0.03, 2, 90, c => c.n) };
}

/* ---------- photos ---------- */
/* Cover-fit with zoom/pan: never stretches. xf = {zoom>=1, x,y in -1..1}. Caller sets the clip. */
function drawCover(ctx, img, x, y, w, h, xf) {
  xf = xf || {}; const z = Math.max(1, xf.zoom || 1);
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight) * z, dw = img.naturalWidth * s, dh = img.naturalHeight * s;
  const sx = (dw - w) / 2, sy = (dh - h) / 2;
  ctx.drawImage(img, x - sx * (1 + clamp(xf.x || 0, -1, 1)), y - sy * (1 + clamp(xf.y || 0, -1, 1)), dw, dh);
}
function photoIn(d, img, xf, x, y, w, h, path) { // draw photo (or placeholder) inside the given clip path fn
  const ctx = d.ctx; ctx.save();
  if (path) path(); else { ctx.beginPath(); ctx.rect(x, y, w, h); }
  ctx.clip();
  if (img) drawCover(ctx, img, x, y, w, h, xf);
  else {
    const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, '#1a2550'); g.addColorStop(1, '#0a1030');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 4; const s = Math.min(w, h) * 0.18, cx = x + w / 2, cy = y + h / 2;
    rr(ctx, cx - s, cy - s * 0.7, s * 2, s * 1.4, 10); ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, s * 0.4, 0, 7); ctx.stroke();
  }
  ctx.restore();
}

/* ---------- icons ---------- */
const Icon = {
  bell(ctx, cx, cy, s, col, lw) {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(s / 100, s / 100); ctx.strokeStyle = col; ctx.lineWidth = lw || 5; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-34, 30); ctx.bezierCurveTo(-30, 22, -28, 10, -28, -8); ctx.bezierCurveTo(-28, -30, -14, -40, 0, -40);
    ctx.bezierCurveTo(14, -40, 28, -30, 28, -8); ctx.bezierCurveTo(28, 10, 30, 22, 34, 30); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -40); ctx.lineTo(0, -48); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 40, 10, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke(); ctx.restore();
  },
  calendar(ctx, x, y, s, col) {
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = Math.max(2, s / 11); ctx.lineJoin = 'round';
    rr(ctx, x, y + s * 0.12, s, s * 0.88, s * 0.14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y + s * 0.38); ctx.lineTo(x + s, y + s * 0.38); ctx.moveTo(x + s * 0.28, y); ctx.lineTo(x + s * 0.28, y + s * 0.24); ctx.moveTo(x + s * 0.72, y); ctx.lineTo(x + s * 0.72, y + s * 0.24); ctx.stroke();
    ctx.fillStyle = col; for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) ctx.fillRect(x + s * (0.17 + c * 0.25), y + s * (0.5 + r * 0.22), s * 0.12, s * 0.1);
    ctx.restore();
  },
  clock(ctx, cx, cy, r, col) {
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = Math.max(2, r / 5); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(cx, cy - r * 0.55); ctx.lineTo(cx, cy); ctx.lineTo(cx + r * 0.4, cy + r * 0.25); ctx.stroke(); ctx.restore();
  },
  whatsapp(ctx, cx, cy, r) {
    ctx.save(); ctx.fillStyle = '#25d366'; rr(ctx, cx - r, cy - r, r * 2, r * 2, r * 0.5); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = r * 0.14; ctx.beginPath(); ctx.arc(cx, cy - r * 0.02, r * 0.55, 0.6 * Math.PI, 2.45 * Math.PI); ctx.lineTo(cx - r * 0.7, cy + r * 0.72); ctx.lineTo(cx - r * 0.45, cy + r * 0.45); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx - r * 0.05, cy - r * 0.02, r * 0.2, 0, 7); ctx.fill(); ctx.restore();
  },
  mail(ctx, cx, cy, w, col) {
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = Math.max(2, w / 12); ctx.lineJoin = 'round'; const h = w * 0.68;
    rr(ctx, cx - w / 2, cy - h / 2, w, h, w * 0.14); ctx.stroke(); ctx.beginPath(); ctx.moveTo(cx - w / 2, cy - h / 2 + 2); ctx.lineTo(cx, cy + h * 0.1); ctx.lineTo(cx + w / 2, cy - h / 2 + 2); ctx.stroke(); ctx.restore();
  },
  arrow(ctx, x, y, w, col, lw) {
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = lw || 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.moveTo(x + w - w * 0.3, y - w * 0.28); ctx.lineTo(x + w, y); ctx.lineTo(x + w - w * 0.3, y + w * 0.28); ctx.stroke(); ctx.restore();
  },
  link(ctx, cx, cy, s, col) {
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = s / 7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy, s / 2, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, cy, s / 5, s / 2, 0, 0, 7); ctx.moveTo(cx - s / 2, cy); ctx.lineTo(cx + s / 2, cy); ctx.stroke(); ctx.restore();
  }
};

/* ---------- backdrops ---------- */
function radar(ctx, cx, cy, r0, r1, n, col) {
  ctx.save(); ctx.lineWidth = 2;
  for (let i = 0; i < n; i++) { const r = r0 + (r1 - r0) * i / (n - 1); ctx.strokeStyle = hexA(col, 0.05 + 0.5 * (1 - i / n) * 0.5); ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke(); }
  ctx.restore();
}
const LAND = [
  [[6, 8], [20, 4], [34, 6], [40, 12], [34, 20], [28, 26], [22, 28], [16, 22], [8, 16]],
  [[24, 30], [34, 30], [38, 38], [34, 48], [28, 50], [26, 40]],
  [[44, 10], [56, 8], [60, 14], [54, 20], [46, 20]],
  [[44, 22], [56, 22], [60, 32], [54, 46], [48, 46], [44, 34]],
  [[58, 6], [84, 6], [92, 14], [86, 24], [74, 30], [64, 26], [60, 16]],
  [[78, 36], [90, 36], [92, 44], [82, 46]]
];
function inPoly(px, py, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) c = !c; } return c; }
function worldDots(ctx, x, y, w, col, alpha, step) {
  const h = w / 2; step = step || 9; ctx.save(); ctx.fillStyle = hexA(col, alpha);
  for (let gy = 0; gy < h; gy += step) for (let gx = 0; gx < w; gx += step) {
    const nx = gx / w * 100, ny = gy / h * 50; if (LAND.some(p => inPoly(nx, ny, p))) { ctx.beginPath(); ctx.arc(x + gx, y + gy, step * 0.28, 0, 7); ctx.fill(); }
  }
  ctx.restore();
}
function navyBg(d, glow) {
  const { ctx, W, H, c } = d;
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H); g.addColorStop(0, shade(c.background, 0.04)); g.addColorStop(0.6, c.background); g.addColorStop(1, shade(c.secondary, -0.35));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (glow) { const r = ctx.createRadialGradient(W * 0.75, H * 0.35, 20, W * 0.75, H * 0.35, W * 0.9); r.addColorStop(0, hexA(c.secondary, 0.9)); r.addColorStop(1, hexA(c.secondary, 0)); ctx.fillStyle = r; ctx.fillRect(0, 0, W, H); }
}
function bottomBar(d, h) {
  const { ctx, W, H, c } = d; const g = ctx.createLinearGradient(0, H - h, 0, H); g.addColorStop(0, shade(c.primary, -0.25)); g.addColorStop(0.08, c.primary); g.addColorStop(1, c.primary);
  ctx.fillStyle = g; ctx.fillRect(0, H - h, W, h);
}

/* A headline that fills its column: each line is sized to the column's width, so short headlines do not leave a hole (1.36.0). */
function fillStack(d, text, o) {
  const ctx = d.ctx, words = String(text || '').toUpperCase().split(/\s+/).filter(Boolean); if (!words.length || words.length > 14) return null;
  ctx.font = d.font(o.kind || 'head', 100, o.weight || 700);
  const wd = words.map(t => ctx.measureText(t).width), sp = ctx.measureText(' ').width, lh = o.lh || 0.93;
  const lineW = (i, j) => wd.slice(i, j).reduce((a, v) => a + v, 0) + sp * (j - i - 1);
  let best = null;
  for (let n = 1; n <= Math.min(words.length, 8); n++) {
    // break into n lines, keeping the widest line as narrow as possible
    const memo = new Map(), split = (i, k) => { const key = i * 100 + k; if (memo.has(key)) return memo.get(key); let r = null;
      if (k === 1) r = { max: lineW(i, words.length), cuts: [words.length] };
      else for (let j = i + 1; j <= words.length - k + 1; j++) { const rest = split(j, k - 1), m = Math.max(lineW(i, j), rest.max); if (!r || m < r.max) r = { max: m, cuts: [j, ...rest.cuts] }; }
      memo.set(key, r); return r; };
    let from = 0; const lines = split(0, n).cuts.map(to => { const t = words.slice(from, to).join(' '), size = Math.min(o.cap || 190, 100 * o.w / lineW(from, to)); from = to; return { t, size }; });
    const small = Math.min(...lines.map(l => l.size)); lines.forEach(l => { l.size = Math.min(l.size, small * 1.6); });
    const h = lines.reduce((a, l) => a + l.size * lh, 0);
    if (h <= o.h && small >= (o.min || 50) && (!best || h > best.h)) best = { lines, h, lh };
  }
  return best;
}
function drawStack(d, st, x, y, o) {
  const ctx = d.ctx; ctx.save(); ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  st.lines.forEach(l => { ctx.font = d.font(o.kind || 'head', l.size, o.weight || 700); ctx.fillText(l.t, x, y); y += l.size * st.lh; });
  ctx.restore(); return y;
}

/* ---------- logo ---------- */
function defaultLabel(d) { return d.b.outletName === undefined ? 'MEDIARY UPDATE' : ((d.b.outletName || 'News') + ' update').toUpperCase(); }
/* Default wordmark for outlets that have not uploaded a logo: pulse line + the outlet's name. */
function drawDefaultLogo(d, x, y, h, dark) {
  const { ctx, c } = d; const ink = dark ? c.secondary : c.accent, name = (d.b.outletName === undefined ? 'Mediary' : d.b.outletName || 'Your outlet').trim(); // undefined: graphics saved before v1.2
  ctx.save(); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  const mark = d.markImg, gap = mark ? h * 1.12 : h * 0.62;   // the outlet's square logo takes the place of the pulse line
  if (mark) { const k = Math.min(h / mark.naturalWidth, h / mark.naturalHeight); ctx.drawImage(mark, x + (h - mark.naturalWidth * k) / 2, y + (h - mark.naturalHeight * k) / 2, mark.naturalWidth * k, mark.naturalHeight * k); }
  ctx.strokeStyle = c.primary; ctx.lineWidth = Math.max(2, h * 0.04); ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
  const mid = y + h * 0.45; if (!mark) { ctx.moveTo(x, mid); ctx.lineTo(x + h * 0.14, mid); ctx.lineTo(x + h * 0.22, mid + h * 0.1); ctx.lineTo(x + h * 0.3, mid - h * 0.4); ctx.lineTo(x + h * 0.38, mid + h * 0.4); ctx.lineTo(x + h * 0.46, mid - h * 0.04); ctx.lineTo(x + h * 0.54, mid); ctx.stroke(); }
  const tx = x + gap, avail = 4.1 * h - gap; let fs = h * 0.7; ctx.font = d.font('head', fs, 800, false);
  const w0 = ctx.measureText(name).width; if (w0 > avail) { fs = Math.max(h * 0.28, fs * avail / w0); ctx.font = d.font('head', fs, 800, false); }
  ctx.fillStyle = ink; const base = y + h * 0.62; ctx.fillText(name, tx, base); const tw = Math.min(ctx.measureText(name).width, avail);
  ctx.fillStyle = c.primary; ctx.fillRect(tx, base + h * 0.1, Math.min(tw, h * 1.2), Math.max(3, h * 0.06)); ctx.restore();
  return { w: tx + tw - x, h };
}
/* Draws the uploaded logo (alternative if selected) or the default wordmark inside maxW×maxH, scaled by Brand "logo size". */
function drawLogo(d, x, y, maxW, maxH, align, opts) {
  opts = opts || {}; const sc = (d.b.logoScale || 100) / 100, bw = maxW * sc, bh = maxH * sc;
  const img = d.logoImg; let w, h;
  if (img) { const s = Math.min(bw / img.naturalWidth, bh / img.naturalHeight); w = img.naturalWidth * s; h = img.naturalHeight * s; }
  else { w = 4.1 * bh; h = bh; if (w > bw) { h = bh * bw / w; w = bw; } }
  const lx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  if (img) d.ctx.drawImage(img, lx, y, w, h); else drawDefaultLogo(d, lx, y, h, opts.dark);
  return { x: lx, y, w, h };
}
function drawQR(d, url, x, y, size, pad) { // white rounded plate with a proper quiet zone; size = whole plate
  if (!d.b.showQR || !url) return false;
  let m; try { m = QR.encode(url, 'M'); } catch (e) { d.warn('The link is too long to fit in a QR code.'); return false; }
  const ctx = d.ctx, n = m.length, q = pad == null ? 2 : pad, cell = size / (n + q * 2);
  ctx.save(); ctx.fillStyle = '#fff'; rr(ctx, x, y, size, size, Math.max(6, size * 0.07)); ctx.fill(); ctx.fillStyle = qrColour(d);
  for (let r = 0; r < n; r++) for (let cc = 0; cc < n; cc++) if (m[r][cc]) ctx.fillRect(Math.round(x + (cc + q) * cell), Math.round(y + (r + q) * cell), Math.ceil(cell), Math.ceil(cell));
  ctx.restore(); return true;
}
/* Button + QR on one row. o: y, size (QR plate), btn {w,h,fill,size,r}; x0/x1 bounds (left-aligned) or center:true. Never overlaps the footer: callers pick y so y+size < footer top. */
function actionRow(d, url, o) {
  const S = o.size, bw = o.btn.w, bh = o.btn.h, qrOn = !!(d.b.showQR && url), by = o.y + (S - bh) / 2;
  if (o.center) {
    const gap = 44, total = qrOn ? bw + gap + S : bw, x0 = (d.W - total) / 2;
    readMore(d, x0, by, bw, bh, o.btn); if (qrOn) drawQR(d, url, x0 + bw + gap, o.y, S, 2); return;
  }
  readMore(d, o.x0, by, bw, bh, o.btn);
  if (qrOn && drawQR(d, url, o.x1 - S, o.y, S, 2)) {
    const ctx = d.ctx; ctx.save(); ctx.fillStyle = o.cap || 'rgba(255,255,255,.88)'; ctx.font = d.font('body', 20, 700); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillText('SCAN TO READ', o.x1 - S - 18, o.y + S / 2 + 1); ctx.restore();
  }
}
function pretty(u) { return String(u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); }

/* ---------- shared blocks ---------- */
function labelTag(d, x, y, text, o) { // red slanted tag with italic text
  o = o || {}; const { ctx, c } = d, h = o.h || 56, size = o.size || 34;
  ctx.font = d.font('head', size, 800, true); const t = fitOne(d, text, o.maxW || 420, 'head', 800, size, 18, true); const tw = ctx.measureText(t).width;
  const w = tw + (o.padX || 38) * 2, sk = h * 0.22;
  ctx.save(); const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, shade(c.primary, 0.08)); g.addColorStop(1, shade(c.primary, -0.2)); ctx.fillStyle = g; para(ctx, x, y, w, h, sk); ctx.fill();
  ctx.fillStyle = o.color || '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(t, x + (o.padX || 38) + sk / 2 - 6, y + h / 2 + 1);
  if (o.slashes) { ctx.fillStyle = c.primary; for (let i = 0; i < 3; i++) { para(ctx, x + w + 8 + i * 15, y, 8, h, sk); ctx.fill(); } }
  ctx.restore(); return { w, h };
}
function readMore(d, x, y, w, h, o) {
  o = o || {}; const { ctx, c, b } = d; ctx.save();
  rr(ctx, x, y, w, h, o.r == null ? 10 : o.r);
  if (o.fill) { ctx.fillStyle = c.primary; ctx.fill(); } else { ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fill(); ctx.strokeStyle = c.primary; ctx.lineWidth = o.lw || 3; ctx.stroke(); }
  const label = b.readMoreLabel || 'READ MORE'; const size = o.size || h * 0.42;
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const t = fitOne(d, label, w - h * 1.3, 'body', 700, size, 12);
  ctx.fillText(t, x + h * 0.4, y + h / 2 + 1); const tw = ctx.measureText(t).width;
  Icon.arrow(ctx, Math.min(x + h * 0.4 + tw + h * 0.35, x + w - h * 0.95), y + h / 2, h * 0.62, o.fill ? '#fff' : c.primary, o.lw || 3); ctx.restore();
}
/* Footer: bell block + headline/sub-message + contacts. layout 'three' (individual) or 'two' (pulse). */
function footer(d, x, y, w, h, o) {
  const b = d.b; if (!b.showFooter) return;
  o = o || {}; const { ctx, c } = d; ctx.save();
  if (o.panel) { rr(ctx, x, y, w, h, o.r || 18); ctx.fillStyle = o.panelFill || 'rgba(10,20,70,.55)'; ctx.fill(); ctx.strokeStyle = o.panelStroke || 'rgba(120,140,220,.35)'; ctx.lineWidth = 2; ctx.stroke(); }
  const bw = b.showBell ? (o.bellW || h * 0.92) : 0, bx = x + (o.panel ? 0 : 0);
  if (b.showBell) {
    ctx.fillStyle = c.primary; rr(ctx, bx, y + (o.panel ? 0 : (h - (o.bellH || h * 0.8)) / 2), bw, o.panel ? h : (o.bellH || h * 0.8), o.panel ? [o.r || 18, 0, 0, o.r || 18] : 10); ctx.fill();
    const bh = o.panel ? h : (o.bellH || h * 0.8); Icon.bell(ctx, bx + bw / 2, y + (o.panel ? 0 : (h - bh) / 2) + bh / 2, Math.min(bw, bh) * 0.7, '#fff', 4.5);
  }
  const tx = x + bw + 24, cols = o.layout === 'three';
  const textW = cols ? w * 0.665 - bw - 48 : (o.textW || w * 0.4);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  const fh = fitOne(d, b.footerHeadline, textW, 'body', 700, o.hs || 24, 14);
  ctx.fillText(fh, tx, y + h * 0.18);
  const sub = fitBlock(d, b.subMessage, { w: textW, h: h * 0.5, kind: 'body', weight: 400, start: o.ss || 19, min: 13, lh: 1.25, italic: !!o.italicSub, label: 'Subscription message' });
  ctx.fillStyle = 'rgba(255,255,255,.85)'; drawLines(ctx, sub, tx, y + h * 0.18 + (o.hs || 24) * 1.35, 'left');
  const cx = o.contactX != null ? o.contactX : (cols ? x + w * 0.665 : x + w * 0.62);
  if (cols && (b.whatsapp || b.email || (b.showSocials && Object.values(b.socials || {}).some(Boolean)))) { // a divider, only when there are contacts to set apart
    ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + w * 0.665, y + h * 0.1); ctx.lineTo(x + w * 0.665, y + h * 0.95); ctx.stroke();
  }
  contacts(d, cx + (cols ? 22 : 0), y + (cols ? h * 0.3 : h * 0.12), x + w - 16 - cx - (cols ? 22 : 0), h, o);
  ctx.restore();
}
function contacts(d, x, y, w, h, o) {
  o = o || {}; const { ctx, c, b } = d; ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  let cy = y + 4;
  if (o.followTitle) { ctx.fillStyle = '#fff'; ctx.font = d.font('body', 22, 800, true); ctx.fillText('FOLLOW US', x + 16, cy + 6); cy += 34; }
  const rows = []; if (b.whatsapp) rows.push(['wa', pretty(b.whatsapp)]); if (b.email) rows.push(['mail', b.email]);
  if (b.showSocials) Object.entries(b.socials || {}).forEach(([k, v]) => { if (v) rows.push(['link', pretty(v)]); });
  const rh = Math.min(34, (h * 0.78 - (o.followTitle ? 34 : 0)) / Math.max(1, rows.length));
  rows.slice(0, 5).forEach(([k, t]) => {
    const ix = x + 16;
    if (k === 'wa') Icon.whatsapp(ctx, ix + 12, cy + rh / 2, 13); else if (k === 'mail') Icon.mail(ctx, ix + 12, cy + rh / 2, 28, c.primary); else Icon.link(ctx, ix + 12, cy + rh / 2, 20, c.primary);
    ctx.fillStyle = '#fff'; ctx.fillText(fitOne(d, t, w - 52, 'body', 400, 21, 12), ix + 38, cy + rh / 2); cy += rh;
  });
  ctx.restore();
}
function dateRow(d, x, y, text, o) {
  o = o || {}; const { ctx, c } = d; ctx.save(); Icon.calendar(ctx, x, y - 14, o.icon || 32, o.iconColor || c.primary);
  ctx.fillStyle = o.color || '#fff'; ctx.font = d.font('body', o.size || 22, 700); ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(text, x + (o.icon || 32) + 12, y + 4); ctx.restore();
}

/* ---------- engine ---------- */
/* The brand one design is drawn with: the kit, plus this design's own overrides, with the QR destination resolved. */
function designBrand(cfg, brand) {
  let b = cfg && cfg.brandOv ? Brand.merge(brand, cfg.brandOv) : brand;
  const mode = b.qrMode, url = mode === 'site' ? b.siteUrl : mode && mode !== 'custom' ? (b.socials || {})[mode] : '';
  if (url) b = Object.assign({}, b, { qrDefault: url });
  return b;
}
/* Designs that already write the outlet's name in type. A logo that carries the name too would say it twice (1.36.0). */
function writesName(kind, cfg, b) {
  const n = s => String(s || '').trim().toLowerCase();
  if (kind === 'frontpage') return !!n(b.outletName) && n(b.mastheadText || b.outletName) === n(b.outletName);
  return kind === 'studio' && /^(editorial|quote-editorial)(-(dark|light|brand|ink))?$/.test(cfg.templateId || '');
}
function logoSource(b) {
  if (b.logoChoice === 'icon' && b.brandIcon) return b.brandIcon;
  if (b.logoChoice === 'primary') return b.logoPrimary;
  if (b.logoChoice === 'alt' && b.logoAlt) return b.logoAlt;
  return b.useAltLogo && b.logoAlt ? b.logoAlt : b.logoPrimary; // none uploaded: the outlet-name wordmark is drawn instead
}
async function prepare(kind, cfg, brandEff) {
  brandEff = designBrand(cfg, brandEff);
  await ensureFonts(brandEff);
  const markImg = brandEff.brandIcon ? await loadImage(brandEff.brandIcon) : null;
  const logoImg = brandEff.logoHasName && markImg && writesName(kind, cfg, brandEff) ? markImg : await loadImage(logoSource(brandEff));
  const wm = brandEff.watermark || {};
  const wmImg = !wm.on || wm.source === 'text' ? null : wm.source === 'icon' ? await loadImage(brandEff.brandIcon) : logoImg;
  const photos = kind === 'pulse' || kind === 'frontpage' ? cfg.slots.map(s => s && s.photo) : [cfg.photo];
  const imgs = await Promise.all(photos.map(p => p && p.src ? loadImage(p.src) : null));
  const iconImg = kind === 'frontpage' && !logoImg && !markImg ? await loadImage(MEDIARY_ASSETS.symbol) : null; // no logo yet: the Mediary icon stands in on a Frontpage
  return { kind, cfg, b: brandEff, logoImg, markImg, iconImg, imgs, wmImg };
}
function drawPrepared(canvas, prep, scale) {
  const { w, h } = sizeOf(prep.kind, prep.cfg); scale = scale || 1;
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d'); ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, w, h);
  const warnings = [];
  const d = {
    ctx, W: w, H: h, b: prep.b, c: prep.b.colors, cfg: prep.cfg, logoImg: prep.logoImg, markImg: prep.markImg, iconImg: prep.iconImg, imgs: prep.imgs,
    font: (kind, size, weight, italic) => fontString(prep.b, kind, size, weight, italic),
    serif: (size, weight, italic) => (italic ? 'italic ' : '') + (weight || 700) + ' ' + size + 'px "Playfair Display",Georgia,"Liberation Serif","Times New Roman",serif',
    warn: m => { if (!warnings.includes(m)) warnings.push(m); }, warnings
  };
  ctx.save();
  if (prep.kind === 'studio') { const tp = studioTemplate(prep.cfg.templateId); tp.draw(d, studioGeo(d), studioPalette(d, tp.tone)); }
  else if (prep.kind === 'frontpage') { const tp = studioPalette(d, prep.cfg.tone || 'dark'); frontpageStyle(prep.cfg.styleId || 0).draw(d, studioGeo(d), tp); }
  else (TEMPLATES[prep.kind][prep.cfg.styleId || 0] || TEMPLATES[prep.kind][0])(d);
  ctx.restore();
  drawWatermark(d, prep.wmImg);
  return warnings;
}
function drawWatermark(d, img) {
  const wm = d.b.watermark; if (!wm || !wm.on) return;
  const ctx = d.ctx, pos = wm.position || 'tr', pct = Math.min(40, Math.max(5, +wm.size || 14)) / 100;
  const opacity = Math.min(1, Math.max(0.1, wm.opacity == null ? 0.5 : +wm.opacity)), m = Math.round(Math.min(d.W, d.H) * 0.035);
  let w = d.W * pct, h, text = '';
  if (img) { h = w * img.naturalHeight / img.naturalWidth; const max = d.H * 0.25; if (h > max) { w *= max / h; h = max; } }
  else {
    if (wm.source === 'icon') d.warn('No square logo uploaded, so the watermark uses text.');
    text = (wm.text || d.b.outletName || '').trim(); if (!text) return;
  }
  ctx.save(); ctx.globalAlpha = opacity;
  if (text) { // fit the text to the chosen width
    ctx.font = d.font('body', 100, 700); const size = 100 * w / Math.max(1, ctx.measureText(text).width);
    h = Math.min(size, d.H * 0.08); ctx.font = d.font('body', h, 700); w = ctx.measureText(text).width;
  }
  const x = pos === 'center' ? (d.W - w) / 2 : pos[1] === 'l' ? m : d.W - m - w;
  const y = pos === 'center' ? (d.H - h) / 2 : pos[0] === 't' ? m : d.H - m - h;
  if (img) ctx.drawImage(img, x, y, w, h);
  else { ctx.fillStyle = '#fff'; ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = h * 0.25; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(text, x, y); }
  ctx.restore();
}
/* QR modules must stay dark enough to scan on the white plate. */
function qrColour(d) {
  const c = d.b.qrStyle && d.b.qrStyle.color; if (!c || c === '#000000') return '#000';
  if (contrastRatio(c, '#ffffff') >= 4.5) return c;
  d.warn('The QR colour is too light to scan reliably, so black is used.'); return '#000';
}
async function renderTo(canvas, kind, cfg, brandEff, scale) {
  const prep = await prepare(kind, cfg, brandEff); return drawPrepared(canvas, prep, scale);
}
function exportScale(kind, brand) {
  if (kind === 'studio' || kind === 'frontpage') return clamp(brand.studioScale || 1, 1, 3);
  const base = SIZES[kind].w, w = kind === 'individual' ? brand.exportWidthIndividual : brand.exportWidthPulse;
  return (clamp(w, 300, 4000) / base) * (brand.exportQuality || 1);
}
async function exportBlob(kind, cfg, brandEff) {
  await requireSquareLogo(); if (!brandEff.brandIcon && Brand.current.brandIcon) brandEff = Object.assign({}, brandEff, { brandIcon: Brand.current.brandIcon });
  await Ent.exportGate(kind, cfg);   // v1.10: counts the file against the plan, or refuses
  const c = document.createElement('canvas'); let s = exportScale(kind, brandEff);
  const sz = sizeOf(kind, cfg), maxDim = 8000; const big = Math.max(sz.w, sz.h) * s; if (big > maxDim) s *= maxDim / big;
  await renderTo(c, kind, cfg, brandEff, s);
  const jpg = brandEff.exportFormat === 'jpg';
  return new Promise((res, rej) => c.toBlob(b => b ? res({ blob: b, w: c.width, h: c.height, ext: jpg ? 'jpg' : 'png' }) : rej(new Error('Export failed — the image may be too large for this browser. Lower the export quality in Brand Settings.')), jpg ? 'image/jpeg' : 'image/png', 0.95));
}
/* PDF export: one page, the artwork fills the sheet (A4 for documents; other sizes keep their own proportions on a page 842 pt on the long side). */
async function exportPdf(kind, cfg, brandEff) {
  await requireSquareLogo(); if (!brandEff.brandIcon && Brand.current.brandIcon) brandEff = Object.assign({}, brandEff, { brandIcon: Brand.current.brandIcon });
  await Ent.exportGate(kind, cfg);
  const c = document.createElement('canvas'), s = Math.max(1, Math.min(2, exportScale(kind, brandEff))); await renderTo(c, kind, cfg, brandEff, s);
  const jpg = await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('PDF export failed — try a lower export quality in Brand Settings.')), 'image/jpeg', 0.93)), data = new Uint8Array(await jpg.arrayBuffer());
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0; const put = x => { const u8 = typeof x === 'string' ? enc.encode(x) : x; parts.push(u8); len += u8.length; };
  const obj = (n, body) => { offs[n] = len; put(n + ' 0 obj\n' + body + '\nendobj\n'); };
  const a4 = kind === 'studio' && STUDIO_SIZES[studioSizeFor(studioTemplate(cfg.templateId), cfg.sizeId)].doc, L = 841.89, pw = a4 ? 595.28 : c.height >= c.width ? +(L * c.width / c.height).toFixed(2) : L, ph = a4 ? L : c.height >= c.width ? L : +(L * c.height / c.width).toFixed(2);
  put('%PDF-1.4\n'); obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pw + ' ' + ph + '] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>');
  const cs = 'q ' + pw + ' 0 0 ' + ph + ' 0 0 cm /Im0 Do Q'; obj(4, '<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream');
  offs[5] = len; put('5 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + c.width + ' /Height ' + c.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + data.length + ' >>\nstream\n'); put(data); put('\nendstream\nendobj\n');
  const xr = len; put('xref\n0 6\n0000000000 65535 f \n' + [1, 2, 3, 4, 5].map(n => String(offs[n]).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF');
  return { blob: new Blob(parts, { type: 'application/pdf' }), w: c.width, h: c.height, ext: 'pdf' };
}
async function makeThumb(kind, cfg, brandEff) {
  const c = document.createElement('canvas'); await renderTo(c, kind, cfg, brandEff, 360 / sizeOf(kind, cfg).w);
  return c.toDataURL('image/jpeg', 0.82);
}
