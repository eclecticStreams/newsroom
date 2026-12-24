/* ---------- Meme Studio: images (1.26.0) ----------
   A meme is a "scene": a size, a background and layers. Built-in layouts are original artwork drawn from shapes;
   photos come from the person using them, or from the Mediary library the platform owner publishes with a recorded licence. */
const MEME_SIZES = { square: [1080, 1080, 'Square 1:1'], portrait: [1080, 1350, 'Portrait 4:5'], story: [1080, 1920, 'Story 9:16'], landscape: [1920, 1080, 'Landscape 16:9'] };
const MEME_CATEGORIES = ['Reactions', 'Sarcasm', 'Campus Life', 'Journalism and Newsroom', 'Nigerian Humour', 'Entertainment', 'Sports', 'Politics', 'Workplace', 'Business', 'Everyday Situations', 'Trending Topics'];
const MEME_FONTS = [...new Set([...FONT_CHOICES.head, ...FONT_CHOICES.body])];
const MEME_STICKERS = ['😂', '😭', '😳', '🙄', '😎', '🤔', '😤', '🥲', '🔥', '💯', '👀', '🙏', '👏', '💔', '🎉', '⚽', '📢', '📰', '💸', '⏰', '✅', '❌', '❓', '❗'];

const M = {
  img: (x, y, w, h) => ({ t: 'image', x, y, w, h, src: null, zoom: 1, px: 0, py: 0 }),
  cap: (text, x, y, w, h, o) => Object.assign({ t: 'text', x, y, w, h, text, font: 'Anton', size: 96, color: '#ffffff', stroke: '#000000', strokeW: 8, shadow: false, align: 'center', upper: true, bg: '' }, o),
  plain: (text, x, y, w, h, o) => M.cap(text, x, y, w, h, Object.assign({ font: 'Barlow', size: 54, color: '#111111', strokeW: 0, upper: false }, o)),
  box: (x, y, w, h, fill, kind) => ({ t: 'shape', kind: kind || 'rect', x, y, w, h, fill }),
  sticker: (char, x, y, size) => ({ t: 'sticker', char, x, y, w: size, h: size, rot: 0 }),
  scene: (layers, size, bg) => ({ w: MEME_SIZES[size || 'square'][0], h: MEME_SIZES[size || 'square'][1], bg: bg || '#101425', brand: 'logo', custom: '', layers })
};
const MEME_BUILTINS = [
  ['top-bottom', 'Top and bottom', 'Reactions', () => M.scene([M.img(0, 0, 1080, 1080), M.cap('When you see it', 40, 30, 1000, 220), M.cap('And you cannot unsee it', 40, 830, 1000, 220)])],
  ['expect-reality', 'Expectation vs reality', 'Everyday Situations', () => M.scene([M.img(0, 0, 1080, 672), M.img(0, 678, 1080, 672), M.cap('Expectation', 40, 24, 1000, 130), M.cap('Reality', 40, 702, 1000, 130)], 'portrait', '#ffffff')],
  ['them-us', 'Them vs us', 'Sports', () => M.scene([M.img(0, 150, 537, 930), M.img(543, 150, 537, 930), M.box(0, 0, 537, 150, '#b3261e'), M.box(543, 0, 537, 150, '#146c43'), M.cap('Them', 20, 15, 497, 120, { strokeW: 0 }), M.cap('Us', 563, 15, 497, 120, { strokeW: 0 }), M.cap('After 90 minutes', 40, 900, 1000, 150)])],
  ['caption-above', 'Caption above photo', 'Campus Life', () => M.scene([M.plain('Me walking into the exam hall after reading only the course outline', 50, 30, 980, 240), M.img(0, 290, 1080, 1060)], 'portrait', '#ffffff')],
  ['newsroom', 'Newsroom mood', 'Journalism and Newsroom', () => M.scene([M.img(0, 0, 1080, 800), M.box(0, 800, 1080, 90, '#b3261e'), M.cap('Newsroom mood', 30, 808, 1020, 76, { font: 'Barlow Condensed', strokeW: 0, size: 60 }), M.plain('The source replies five minutes after we publish', 40, 908, 740, 154, { font: 'Barlow Condensed', size: 64, align: 'left' })], 'square', '#ffffff')],
  ['two-chats', 'Two messages', 'Workplace', () => M.scene([M.box(60, 120, 760, 300, '#ffffff', 'bubble'), M.plain('Can you jump on a quick call?', 100, 150, 680, 200), M.box(260, 560, 760, 300, '#cfe8ff', 'bubble'), M.plain('It was not quick.', 300, 590, 680, 200), M.sticker('🥲', 70, 850, 170)], 'square', '#24304f')],
  ['three-levels', 'Three levels', 'Reactions', () => M.scene([0, 1, 2].flatMap(i => [M.box(0, i * 450, 540, 444, ['#ffffff', '#fff1c2', '#ffd3cc'][i]), M.plain(['Mildly worried', 'Very worried', 'Calling my mother'][i], 30, i * 450 + 110, 480, 220), M.img(546, i * 450, 534, 444)]), 'portrait', '#111111')],
  ['also-me', 'Me, and also me', 'Sarcasm', () => M.scene([M.plain('Me: I will sleep early tonight', 50, 30, 980, 160), M.plain('Also me at 2 a.m.:', 50, 190, 980, 110), M.img(0, 320, 1080, 760)], 'square', '#ffffff')],
  ['said-id-do', 'Things I said I would do', 'Business', () => M.scene([M.cap('This quarter', 60, 50, 960, 150, { strokeW: 0, color: '#ffd166' }), ...['Send the invoice', 'Follow up', 'Rest'].flatMap((s, i) => [M.sticker(i < 2 ? '✅' : '❌', 90, 290 + i * 220, 130), M.plain(s, 260, 290 + i * 220, 740, 130, { color: '#ffffff', size: 70, align: 'left' })])], 'square', '#14213d')],
  ['nobody-me', 'Nobody, then me', 'Entertainment', () => M.scene([M.plain('Nobody:', 50, 30, 980, 90, { align: 'left' }), M.plain('Me after one good song:', 50, 140, 980, 130, { align: 'left' }), M.img(0, 290, 1080, 790)], 'square', '#ffffff')],
  ['light-gone', 'Light don go', 'Nigerian Humour', () => M.scene([M.img(0, 0, 1080, 1080), M.cap('Me: finally, let me iron', 40, 30, 1000, 220), M.cap('NEPA: not today', 40, 830, 1000, 220, { color: '#ffd166' })])],
  ['promise-after', 'Promise and after', 'Politics', () => M.scene([M.img(0, 110, 537, 970), M.img(543, 110, 537, 970), M.box(0, 0, 1080, 110, '#14213d'), M.cap('Before the vote', 20, 12, 497, 86, { strokeW: 0, size: 60 }), M.cap('After the vote', 563, 12, 497, 86, { strokeW: 0, size: 60 })])],
  ['everyone-talking', 'Everyone is talking', 'Trending Topics', () => M.scene([M.sticker('📢', 440, 90, 200), M.cap('Everyone is talking about', 60, 340, 960, 280, { strokeW: 0 }), M.cap('your topic here', 60, 660, 960, 240, { strokeW: 0, color: '#ffd166' })], 'square', '#3a1d6e')]
].map(([id, title, category, make]) => ({ id, title, category, make }));

const memeBlank = (size, src) => { const [w, h] = MEME_SIZES[size || 'square']; const s = M.scene(src === undefined ? [] : [Object.assign(M.img(0, 0, w, h), { src })], size); if (src !== undefined) s.layers.push(M.cap('Top text', 40, 30, w - 80, 220), M.cap('Bottom text', 40, h - 250, w - 80, 220)); return s; };

/* Change the size and keep the arrangement. */
function memeResize(scene, size) {
  const [w, h] = MEME_SIZES[size], kx = w / scene.w, ky = h / scene.h, k = Math.min(kx, ky);
  scene.layers.forEach(l => { l.x *= kx; l.y *= ky; if (l.t === 'sticker') { l.w *= k; l.h *= k; } else { l.w *= kx; l.h *= ky; } if (l.t === 'text') { l.size *= k; l.strokeW *= k; } });
  scene.w = w; scene.h = h; return scene;
}
const memeSizeId = s => Object.keys(MEME_SIZES).find(k => MEME_SIZES[k][0] === s.w && MEME_SIZES[k][1] === s.h) || 'square';

function memeWrap(ctx, text, width) {
  const out = [];
  String(text).split('\n').forEach(para => {
    let line = '';
    para.split(/\s+/).filter(Boolean).forEach(word => {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > width) { out.push(line); line = word; } else line = next;
    });
    out.push(line);
  });
  return out;
}
/* The text shrinks until every word and line fits inside its box. */
function memeText(ctx, l) {
  const text = l.upper ? String(l.text).toUpperCase() : String(l.text); if (!text.trim()) return;
  const weight = l.font === 'Anton' || l.font === 'Bebas Neue' || l.font === 'Impact' ? 400 : 700;
  let size = Math.max(10, l.size), lines;
  for (;;) {
    ctx.font = `${weight} ${size}px "${l.font}", ${HEAD_FALLBACK}`;
    lines = memeWrap(ctx, text, l.w);
    if (size <= 10 || (lines.length * size * 1.16 <= l.h && lines.every(s => ctx.measureText(s).width <= l.w))) break;
    size *= 0.93;
  }
  const lh = size * 1.16, x = l.align === 'left' ? l.x : l.align === 'right' ? l.x + l.w : l.x + l.w / 2;
  let y = l.y + (l.h - lines.length * lh) / 2 + lh / 2;
  if (l.bg) { ctx.fillStyle = l.bg; ctx.fillRect(l.x - 12, y - lh / 2 - 8, l.w + 24, lines.length * lh + 16); }
  ctx.textAlign = l.align; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  lines.forEach(s => {
    if (l.shadow) { ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = size * 0.18; ctx.shadowOffsetY = size * 0.07; }
    if (l.strokeW > 0) { ctx.lineWidth = l.strokeW * 2 * (size / l.size); ctx.strokeStyle = l.stroke; ctx.strokeText(s, x, y); ctx.shadowColor = 'transparent'; }
    ctx.fillStyle = l.color; ctx.fillText(s, x, y); ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    y += lh;
  });
}
function memeLayer(ctx, l, imgs, editing) {
  ctx.save();
  if (l.t === 'image') {
    const img = imgs.get(l.src);
    ctx.beginPath(); ctx.rect(l.x, l.y, l.w, l.h); ctx.clip();
    if (img) {
      const k = Math.max(l.w / img.naturalWidth, l.h / img.naturalHeight) * (l.zoom || 1), w = img.naturalWidth * k, h = img.naturalHeight * k;
      ctx.drawImage(img, l.x + (l.w - w) / 2 * (1 - (l.px || 0)), l.y + (l.h - h) / 2 * (1 - (l.py || 0)), w, h);
    } else {
      const g = ctx.createLinearGradient(l.x, l.y, l.x + l.w, l.y + l.h); g.addColorStop(0, '#6b7390'); g.addColorStop(1, '#3d4563'); ctx.fillStyle = g; ctx.fillRect(l.x, l.y, l.w, l.h);
      if (editing) { ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `600 ${Math.max(18, Math.min(l.w, l.h) * 0.07)}px Barlow, sans-serif`; ctx.fillText('Add your photo', l.x + l.w / 2, l.y + l.h / 2); }
    }
  } else if (l.t === 'shape') {
    ctx.fillStyle = l.fill;
    if (l.kind === 'ellipse') { ctx.beginPath(); ctx.ellipse(l.x + l.w / 2, l.y + l.h / 2, l.w / 2, l.h / 2, 0, 0, Math.PI * 2); ctx.fill(); }
    else if (l.kind === 'bubble') {
      const r = Math.min(l.w, l.h) * 0.18, b = l.y + l.h * 0.82;
      ctx.beginPath(); ctx.moveTo(l.x + r, l.y); ctx.arcTo(l.x + l.w, l.y, l.x + l.w, b, r); ctx.arcTo(l.x + l.w, b, l.x, b, r);
      ctx.lineTo(l.x + l.w * 0.3, b); ctx.lineTo(l.x + l.w * 0.14, l.y + l.h); ctx.lineTo(l.x + l.w * 0.16, b); ctx.arcTo(l.x, b, l.x, l.y, r); ctx.arcTo(l.x, l.y, l.x + l.w, l.y, r); ctx.closePath(); ctx.fill();
    } else ctx.fillRect(l.x, l.y, l.w, l.h);
  } else if (l.t === 'sticker') {
    ctx.translate(l.x + l.w / 2, l.y + l.h / 2); ctx.rotate((l.rot || 0) * Math.PI / 180);
    ctx.font = `${l.w * 0.86}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(l.char, 0, l.h * 0.05);
  } else memeText(ctx, l);
  ctx.restore();
}
/* Branding: none, a small logo, a full frame (which shrinks the meme so nothing is covered), or your own words. */
function memeBranding(ctx, scene, b, logo) {
  const { w, h } = scene, u = Math.min(w, h);
  const word = (text, x, y, size, align, max) => { ctx.font = `700 ${size}px "${b.fontBody}", ${BODY_FALLBACK}`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y, max); };
  ctx.save();
  if (scene.brand === 'logo') {
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = u * 0.012; ctx.globalAlpha = 0.92;
    if (logo) { const lh = Math.min(u * 0.07, (w * 0.24) * logo.naturalHeight / logo.naturalWidth), lw = lh * logo.naturalWidth / logo.naturalHeight; ctx.drawImage(logo, w - lw - u * 0.025, h - lh - u * 0.025, lw, lh); }
    else { ctx.fillStyle = '#fff'; word(b.outletName, w - u * 0.025, h - u * 0.045, u * 0.032, 'right', w * 0.4); }
  } else if (scene.brand === 'custom' && scene.custom) {
    ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = u * 0.012; ctx.fillStyle = '#fff'; word(scene.custom, w - u * 0.025, h - u * 0.04, u * 0.034, 'right', w * 0.6);
  }
  ctx.restore();
}
function memeDraw(canvas, scene, brand, imgs, scale, editing) {
  canvas.width = Math.round(scene.w * scale); canvas.height = Math.round(scene.h * scale);
  const ctx = canvas.getContext('2d'), { w, h } = scene; ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.imageSmoothingQuality = 'high';
  const framed = scene.brand === 'frame', pad = framed ? Math.min(w, h) * 0.022 : 0, bar = framed ? Math.min(w, h) * 0.1 : 0;
  ctx.fillStyle = framed ? brand.colors.primary : scene.bg; ctx.fillRect(0, 0, w, h);
  ctx.save();
  if (framed) { const k = Math.min((w - 2 * pad) / w, (h - pad - bar) / h); ctx.translate((w - w * k) / 2, pad); ctx.scale(k, k); ctx.fillStyle = scene.bg; ctx.fillRect(0, 0, w, h); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip(); }
  scene.layers.forEach(l => memeLayer(ctx, l, imgs, editing));
  ctx.restore();
  const logo = imgs.get(logoSource(brand));
  if (framed) {
    const cy = h - bar / 2; ctx.fillStyle = contrastRatio(brand.colors.primary, '#ffffff') >= 3 ? '#fff' : '#111';
    if (logo) { const lh = bar * 0.62, lw = Math.min(w * 0.35, lh * logo.naturalWidth / logo.naturalHeight); ctx.drawImage(logo, pad * 2, cy - lw * logo.naturalHeight / logo.naturalWidth / 2, lw, lw * logo.naturalHeight / logo.naturalWidth); }
    else { ctx.font = `700 ${bar * 0.34}px "${brand.fontBody}", ${BODY_FALLBACK}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(brand.outletName, pad * 2, cy, w * 0.45); }
    ctx.font = `600 ${bar * 0.28}px "${brand.fontBody}", ${BODY_FALLBACK}`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(brand.handle || pretty(brand.siteUrl), w - pad * 2, cy, w * 0.45);
  } else memeBranding(ctx, scene, brand, logo);
}
async function memeAssets(scene, brand) {
  await ensureFonts(brand);
  if (document.fonts && document.fonts.load) await Promise.race([Promise.allSettled([...new Set(scene.layers.filter(l => l.t === 'text').map(l => l.font))].map(f => document.fonts.load(`40px "${f}"`))), new Promise(r => setTimeout(r, 1500))]);
  const imgs = new Map(), srcs = scene.layers.filter(l => l.t === 'image' && l.src).map(l => l.src).concat([logoSource(brand)]).filter(Boolean);
  await Promise.all(srcs.map(async s => { const i = await loadImage(s); if (i) imgs.set(s, i); }));
  return imgs;
}
async function memeThumb(scene, brand) { const c = document.createElement('canvas'); memeDraw(c, scene, brand, await memeAssets(scene, brand), 360 / Math.max(scene.w, scene.h), false); return c.toDataURL('image/jpeg', 0.8); }
