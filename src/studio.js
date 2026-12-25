/* Mediary Graphic Studio — template engine (1.5.0).
   A Studio template is  layout x tone.  A layout is ONE draw function that adapts to any of the four export sizes;
   a tone (dark / light / brand / ink) is a colour treatment taken from the outlet's Brand Kit.
   draw(d, g, P):  d = render context (ctx, W, H, font…), g = geometry for this size, P = palette for this tone. */

const STUDIO_SIZES = {
  portrait: { id: 'portrait', name: 'Portrait', ratio: '4:5', w: 1080, h: 1350, use: 'Instagram and Facebook feed' },
  story: { id: 'story', name: 'Story', ratio: '9:16', w: 1080, h: 1920, use: 'Stories, Reels cover, Status' },
  square: { id: 'square', name: 'Square', ratio: '1:1', w: 1080, h: 1080, use: 'All-round, WhatsApp, X' },
  landscape: { id: 'landscape', name: 'Landscape', ratio: '16:9', w: 1920, h: 1080, use: 'X, LinkedIn, YouTube, TV' },
  a4: { id: 'a4', name: 'A4', ratio: '210×297 mm', w: 1080, h: 1527, use: 'Printed or emailed document (PDF)', doc: true }
};
const STUDIO_SIZE_LIST = ['portrait', 'story', 'square', 'landscape']; // the image sizes; a template may offer only some of them, or a document size (A4), through its `sizes`
const studioSizesOf = t => (t && t.sizes && t.sizes.length) ? t.sizes : STUDIO_SIZE_LIST;
const studioSizeFor = (t, id) => { const L = studioSizesOf(t); return L.includes(id) ? id : L[0]; };
const STUDIO_TONES = [
  { id: 'dark', name: 'Dark', blurb: 'Brand background colour' },
  { id: 'light', name: 'Light', blurb: 'Clean light surface' },
  { id: 'brand', name: 'Brand', blurb: 'Primary brand colour' },
  { id: 'ink', name: 'Ink', blurb: 'Near-black, bold accent' }
];
const STUDIO_FAMILIES = [
  { id: 'news', name: 'News core', blurb: 'Breaking, top stories, photo stories and text-only news cards.' },
  { id: 'people', name: 'Quotes & people', blurb: 'Quote cards, profiles, lower thirds, appointments, interviews and tributes.' },
  { id: 'sbp', name: 'Sports, business & politics', blurb: 'Scores and fixtures, market figures and rates, election results, polls and decisions.' },
  { id: 'promo', name: 'Announcements & promo', blurb: 'Public notices, events, hiring, adverts, coupons and greetings.' },
  { id: 'occasion', name: 'Occasions & greetings', blurb: 'Independence, back to school, New Year, Christmas, congratulations and birthday flyers, three designs each.' },
  { id: 'statement', name: 'Statements & memos', blurb: 'Press releases, rejoinders and memos with a standard structure, three designs each.' }
];
const STUDIO = { templates: [], byId: {}, layouts: {} };

/* What each input in the editor is. Templates list the ones they use in `uses`. */
const STUDIO_FIELDS = {
  headline: { label: 'Headline', type: 'textarea', rows: 3 },
  summary: { label: 'Summary', type: 'textarea', rows: 4 },
  label: { label: 'Label', type: 'text', hint: 'e.g. BREAKING NEWS' },
  dateISO: { label: 'Date', type: 'date' },
  byline: { label: 'Byline', type: 'text', hint: 'optional' },
  quote: { label: 'Quote', type: 'textarea', rows: 4, hint: 'without quote marks' },
  person: { label: 'Name', type: 'text', hint: 'who is speaking / featured' },
  role: { label: 'Role / title', type: 'text', hint: 'optional' },
  dates: { label: 'Dates', type: 'text', hint: 'e.g. 1950 – 2026' },
  teamA: { label: 'Team / side A', type: 'text' }, teamB: { label: 'Team / side B', type: 'text' },
  scoreA: { label: 'Score / % A', type: 'text' }, scoreB: { label: 'Score / % B', type: 'text' },
  status: { label: 'Status / stamp', type: 'text', hint: 'e.g. FULL TIME, PASSED, SAT 4PM' },
  venue: { label: 'Venue / place', type: 'text', hint: 'optional' },
  figure: { label: 'Big figure', type: 'text', hint: 'e.g. ₦1,450 or 33.2%' },
  figureLabel: { label: 'Figure label', type: 'text', hint: 'e.g. Dollar rate' },
  change: { label: 'Change', type: 'text', hint: 'e.g. +2.4% or -0.8%' },
  rows: { label: 'Rows', type: 'textarea', rows: 6, hint: 'one per line, separated by |  (see example)' },
  when: { label: 'Date & time', type: 'text', hint: 'e.g. Sat 20 Dec · 10:00 AM' },
  cta: { label: 'Button / call to action', type: 'text', hint: 'e.g. Register now' },
  contact: { label: 'Contact line', type: 'text', hint: 'phone, email or website' }
};
function studioRows(cfg, max) { return String(cfg.rows || '').split('\n').map(l => l.split('|').map(x => x.trim())).filter(r => r[0]).slice(0, max || 8); }
const STUDIO_UP = '#19b86b', STUDIO_DOWN = '#e5484d';
function studioChangeColor(ch) { const t = String(ch || '').trim(); return t.startsWith('-') || t.startsWith('\u2212') || t.startsWith('\u25BC') ? STUDIO_DOWN : t ? STUDIO_UP : null; }
const STUDIO_SAMPLE = {
  headline: 'City unveils new transport plan to cut commute times', summary: 'Officials say the plan will add two bus corridors and a new ferry route by next year.',
  label: 'BREAKING NEWS', byline: 'Ada Okafor', url: 'https://example.com/story',
  quote: 'We will not stop until every community has clean water and reliable power.', person: 'Dr. Amina Bello', role: 'Commissioner for Infrastructure', dates: '1952 – 2026',
  teamA: 'Lagos Lions', teamB: 'Abuja United', scoreA: '2', scoreB: '1', status: 'FULL TIME', venue: 'Teslim Balogun Stadium', figure: '₦1,450', figureLabel: 'Dollar rate (official)', change: '+2.4%', when: 'Sat 20 Dec · 10:00 AM', cta: 'Register now', contact: 'info@example.com · 0800 000 0000',
  rows: 'Lagos Lions | 28 | 61\nAbuja United | 28 | 58\nKano Pillars | 28 | 52\nRivers FC | 28 | 49\nEnugu Rangers | 28 | 45'
};

/* ---------- registry ---------- */
function defineLayout(family, key, name, blurb, o, draw) {
  o = o || {}; STUDIO.layouts[key] = { family, key, name, blurb, photo: o.photo || 'optional', defaults: o.defaults || {}, sample: o.sample || {}, sizes: o.sizes || null };
  (o.tones || STUDIO_TONES.map(t => t.id)).forEach(tone => {
    const tn = STUDIO_TONES.find(t => t.id === tone), t = { id: key + '-' + tone, family, layout: key, tone, name: name + ' · ' + tn.name, blurb, photo: o.photo || 'optional', labels: o.labels || {}, sizes: o.sizes || null, uses: o.uses || ['headline', 'summary', 'label', 'dateISO', 'byline'], defaults: o.defaults || {}, sample: o.sample || {}, draw };
    STUDIO.templates.push(t); STUDIO.byId[t.id] = t;
  });
}
function studioTemplate(id) { return STUDIO.byId[id] || STUDIO.templates[0]; }
function studioLayoutList(family, keep) { return Object.values(STUDIO.layouts).filter(l => (!family || l.family === family) && (l.key === keep || typeof Ent === 'undefined' || Ent.layoutOk(l.key))); } // layouts the platform owner has not switched off for this outlet
const studioTonesAllowed = keep => STUDIO_TONES.filter(t => t.id === keep || typeof Ent === 'undefined' || Ent.toneOk(t.id));

/* ---------- geometry: one unit u = 1 at every export size (all four sizes are 1080 on their short side) ---------- */
function studioGeo(d) {
  const W = d.W, H = d.H, u = Math.min(W, H) / 1080, land = W / H > 1.3, tall = H / W > 1.6, m = Math.round(64 * u);
  const safeT = tall ? Math.round(190 * u) : 0, safeB = tall ? Math.round(250 * u) : 0; // Stories keep clear of the app's top bar and reply box
  return { W, H, u, land, tall, m, safeT, safeB, top: m + safeT, bottom: H - m - safeB, left: m, right: W - m, r: ({ sharp: 0, soft: 18, round: 44 })[d.b.cornerStyle || 'soft'] * u };
}
/* ---------- palette per tone, all from the Brand Kit ---------- */
function readableOn(hex, dark, light) { return luminance(hex) > 0.6 ? (dark || '#0b1020') : (light || '#ffffff'); }
function studioPalette(d, tone) {
  const c = d.c, ink = c.ink || '#0b1020', light = c.light || '#f4f6fb';
  if (tone === 'light') return { tone, bg: light, ink, sub: hexA(ink, 0.72), accent: c.primary, onAccent: readableOn(c.primary), panel: '#ffffff', line: hexA(ink, 0.18), photoShade: 'rgba(255,255,255,0)' };
  if (tone === 'brand') { const on = readableOn(c.primary); return { tone, bg: c.primary, ink: on, sub: hexA(on, 0.82), accent: on === '#ffffff' ? c.accent || '#ffffff' : ink, onAccent: on === '#ffffff' ? readableOn(c.accent || '#ffffff') : '#ffffff', panel: shade(c.primary, -0.18), line: hexA(on, 0.3) }; }
  if (tone === 'ink') return { tone, bg: '#07080d', ink: '#ffffff', sub: 'rgba(255,255,255,.78)', accent: c.primary, onAccent: readableOn(c.primary), panel: '#12141d', line: 'rgba(255,255,255,.2)' };
  return { tone: 'dark', bg: c.background, ink: '#ffffff', sub: 'rgba(255,255,255,.82)', accent: c.primary, onAccent: readableOn(c.primary), panel: shade(c.background, 0.08), line: 'rgba(255,255,255,.2)' };
}

/* ---------- shared pieces used by the layouts ---------- */
function sPhoto(d, x, y, w, h, o) {
  o = o || {}; const img = d.imgs[0], ctx = d.ctx;
  if (!img && !d.cfg.noPhotoWarn) d.warn('No photo yet — a placeholder is shown. Upload a photo for the final graphic.');
  photoIn(d, img, d.cfg.photo || {}, x, y, w, h, o.path || (o.r ? () => rr(ctx, x, y, w, h, o.r) : null));
  if (o.gray) { ctx.save(); (o.path || (o.r ? () => rr(ctx, x, y, w, h, o.r) : () => { ctx.beginPath(); ctx.rect(x, y, w, h); }))(); ctx.clip(); ctx.globalCompositeOperation = 'saturation'; ctx.fillStyle = '#808080'; ctx.fillRect(x, y, w, h); ctx.restore(); }
  if (o.tint) { ctx.save(); (o.path || (o.r ? () => rr(ctx, x, y, w, h, o.r) : () => { ctx.beginPath(); ctx.rect(x, y, w, h); }))(); ctx.clip(); ctx.fillStyle = o.tint; ctx.fillRect(x, y, w, h); ctx.restore(); }
}
function sFade(d, x, y, w, h, color, from, to, dir) { // linear fade of `color` between alpha `from` and `to`; dir 'down' (top→bottom) | 'up' | 'right' | 'left'
  const ctx = d.ctx; const g = dir === 'right' || dir === 'left' ? ctx.createLinearGradient(x, y, x + w, y) : ctx.createLinearGradient(x, y, x, y + h);
  const rev = dir === 'up' || dir === 'left'; g.addColorStop(0, hexA(color, rev ? to : from)); g.addColorStop(1, hexA(color, rev ? from : to)); ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
}
function sBg(d, P) { d.ctx.fillStyle = P.bg; d.ctx.fillRect(0, 0, d.W, d.H); }
function sLogo(d, g, P, x, y, maxW, maxH, align, onPhoto) {
  const dark = P.tone === 'light' && !onPhoto; return drawLogo(d, x, y, maxW, maxH, align, { dark });
}
/* label: 'tag' (slanted), 'pill', 'bar' (solid block), 'plain' (text with underline) */
function sLabel(d, g, P, x, y, text, style, o) {
  o = o || {}; const ctx = d.ctx, u = g.u, t = String(text || '').trim(); if (!t) return { w: 0, h: 0 };
  const size = (o.size || 34) * u;
  if (style === 'tag') return labelTag(d, x, y, t, { h: size * 1.7, size, maxW: o.maxW || 520 * u, color: P.onAccent, padX: size * 0.9 });
  const T = t.toUpperCase(); ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const s = fitOne(d, T, o.maxW || 560 * u, 'head', 800, size, 16 * u); ctx.font = d.font('head', size, 800); const tw = ctx.measureText(s).width;
  let w = tw, h = size * 1.5;
  if (style === 'pill') { const px = size * 0.7; w = tw + px * 2; h = size * 1.6; ctx.fillStyle = P.accent; rr(ctx, x, y, w, h, h / 2); ctx.fill(); ctx.fillStyle = P.onAccent; ctx.fillText(s, x + px, y + h / 2 + 1); }
  else if (style === 'bar') { const px = size * 0.6; w = tw + px * 2; h = size * 1.5; ctx.fillStyle = P.accent; rr(ctx, x, y, w, h, g.r * 0.35); ctx.fill(); ctx.fillStyle = P.onAccent; ctx.fillText(s, x + px, y + h / 2 + 1); }
  else { ctx.fillStyle = P.accent; ctx.fillText(s, x, y + h / 2); ctx.fillRect(x, y + h - 2 * u, Math.min(tw, 160 * u) + 40 * u, 5 * u); h += 6 * u; }
  ctx.restore(); return { w, h };
}
/* headline in a box; returns bottom y. o: kind, weight, start, min, upper, lh, color, align, valign ('top'|'bottom'|'middle'), serif */
function sHead(d, g, P, text, x, y, w, h, o) {
  o = o || {}; const ctx = d.ctx, u = g.u;
  let fit;
  if (o.serif) { const real = d.font; d.font = (k, s, wt, it) => d.serif(s, wt, it); try { fit = fitBlock(d, text, { w, h, kind: 'head', weight: o.weight || 700, start: (o.start || 90) * u, min: (o.min || 34) * u, lh: o.lh || 1.08, upper: o.upper, label: 'Headline', maxLines: o.maxLines }); } finally { d.font = real; } ctx.font = d.serif(fit.size, o.weight || 700); }
  else fit = fitBlock(d, text, { w, h, kind: 'head', weight: o.weight || 800, start: (o.start || 120) * u, min: (o.min || 40) * u, lh: o.lh || 0.98, upper: o.upper !== false, label: 'Headline', maxLines: o.maxLines });
  const used = fit.lines.length * fit.lh; let yy = y; if (o.valign === 'bottom') yy = y + h - used; else if (o.valign === 'middle') yy = y + (h - used) / 2;
  ctx.save(); ctx.fillStyle = o.color || P.ink; if (!o.serif) ctx.font = d.font('head', fit.size, o.weight || 800); else ctx.font = d.serif(fit.size, o.weight || 700);
  drawLines(ctx, fit, o.align === 'center' ? x + w / 2 : o.align === 'right' ? x + w : x, yy, o.align || 'left'); ctx.restore(); return { top: yy, bottom: yy + used, size: fit.size, lines: fit.lines.length };
}
function sBody(d, g, P, text, x, y, w, h, o) {
  o = o || {}; const u = g.u; if (!String(text || '').trim()) return { top: y, bottom: y };
  const fit = fitBlock(d, text, { w, h, kind: 'body', weight: o.weight || 500, start: (o.start || 38) * u, min: (o.min || 24) * u, lh: o.lh || 1.3, label: 'Summary', italic: o.italic, maxLines: o.maxLines });
  const used = fit.lines.length * fit.lh; let yy = y; if (o.valign === 'bottom') yy = y + h - used;
  d.ctx.save(); d.ctx.fillStyle = o.color || P.sub; d.ctx.font = d.font('body', fit.size, o.weight || 500, o.italic); drawLines(d.ctx, fit, o.align === 'center' ? x + w / 2 : x, yy, o.align || 'left'); d.ctx.restore();
  return { top: yy, bottom: yy + used, size: fit.size };
}
function studioHandle(d) { const b = d.b; return (b.handle || '').trim() || pretty(b.siteUrl) || ''; }
/* Footer line: date / byline on the left, handle (or QR) on the right. Returns used height. */
function sFooter(d, g, P, x, y, w, o) {
  o = o || {}; const ctx = d.ctx, u = g.u, c = d.cfg, size = (o.size || 26) * u; const col = o.color || P.sub;
  const left = [c.dateISO ? Dt.short(c.dateISO) : '', (c.showByline !== false && c.byline) ? 'By ' + c.byline : ''].filter(Boolean).join('  ·  ');
  const qrOn = !!(d.b.showQR && (c.url || d.b.qrDefault) && c.qr !== false);
  const qs = qrOn ? (o.qr || 120) * u : 0;
  ctx.save(); ctx.textBaseline = 'middle'; ctx.fillStyle = col; ctx.font = d.font('body', size, 600);
  const hy = studioHandle(d), midY = y + (Math.max(qs, size * 1.5)) / 2;
  const maxL = qrOn ? w - qs - 24 * u : w * 0.6;
  if (left) { ctx.textAlign = 'left'; ctx.fillText(fitOne(d, left, maxL, 'body', 600, size, 16 * u), x, midY); }
  if (hy && c.showHandle !== false) { ctx.textAlign = 'right'; ctx.font = d.font('body', size, 700); ctx.fillStyle = o.handleColor || P.ink; ctx.fillText(fitOne(d, hy, w * 0.45 - qs, 'body', 700, size, 16 * u), x + w - (qrOn ? qs + 24 * u : 0), midY); }
  ctx.restore();
  if (qrOn) drawQR(d, c.url || d.b.qrDefault, x + w - qs, y, qs, 2);
  return Math.max(qs, size * 1.5);
}
function sRule(d, x, y, w, col, th) { d.ctx.fillStyle = col; d.ctx.fillRect(x, y, w, th); }

/* A believable sample picture so the gallery shows real-looking cards (never saved, never exported). */
let _samplePhoto = null, _samplePhotoKey = '';
async function studioSamplePhoto(b) {
  const key = b.colors.primary + b.colors.secondary; if (_samplePhoto && _samplePhotoKey === key) return _samplePhoto;
  const cv = document.createElement('canvas'); cv.width = 900; cv.height = 700; const x = cv.getContext('2d');
  const g = x.createLinearGradient(0, 0, 900, 700); g.addColorStop(0, shade(b.colors.secondary, 0.25)); g.addColorStop(0.55, b.colors.primary); g.addColorStop(1, shade(b.colors.secondary, -0.3)); x.fillStyle = g; x.fillRect(0, 0, 900, 700);
  x.fillStyle = 'rgba(255,255,255,.12)'; for (let i = 0; i < 7; i++) { x.beginPath(); x.arc(150 + i * 120, 520 - (i % 3) * 90, 80 + (i % 4) * 30, 0, 7); x.fill(); }
  x.fillStyle = 'rgba(0,0,0,.28)'; x.beginPath(); x.moveTo(0, 700); x.lineTo(0, 480); x.lineTo(220, 380); x.lineTo(430, 470); x.lineTo(640, 340); x.lineTo(900, 460); x.lineTo(900, 700); x.fill();
  _samplePhotoKey = key; return (_samplePhoto = await loadImage(cv.toDataURL('image/jpeg', 0.8)));
}
/* Render one template to a canvas for the gallery / template strip, with sample text. */
async function studioThumb(canvas, templateId, sizeId, brand, content, width) {
  const cfg = Object.assign({ templateId, sizeId, noPhotoWarn: true, dateISO: todayISO(), showByline: true, photo: { src: null, zoom: 1, x: 0, y: 0 } }, STUDIO_SAMPLE, (studioTemplate(templateId).sample || {}), content || {});
  Object.keys(cfg).forEach(k => { if (typeof cfg[k] === 'string') cfg[k] = cfg[k].replace(/\bMediary\b(?!\.)/g, brand.outletName || 'our newsroom'); });   // sample greetings are signed by the outlet, not by us
  const prep = await prepare('studio', cfg, brand);
  if (!prep.imgs[0]) prep.imgs = [await studioSamplePhoto(brand)];
  const z = sizeOf('studio', cfg); return drawPrepared(canvas, prep, width / z.w);
}

/* ---------- stacked text block: label, headline, summary measured first, then placed together (top / middle / bottom) ---------- */
function sHeadFit(d, g, text, w, h, o) {
  o = o || {}; const u = g.u;
  if (o.serif) { const real = d.font; d.font = (k, s, wt, it) => d.serif(s, wt, it); try { return fitBlock(d, text, { w, h, kind: 'head', weight: o.weight || 700, start: (o.start || 90) * u, min: (o.min || 34) * u, lh: o.lh || 1.1, label: 'Headline', maxLines: o.maxLines }); } finally { d.font = real; } }
  return fitBlock(d, text, { w, h, kind: 'head', weight: o.weight || 800, start: (o.start || 120) * u, min: (o.min || 40) * u, lh: o.lh || 0.98, upper: o.upper !== false, label: 'Headline', maxLines: o.maxLines });
}
function sLabelH(g, l) { const s = (l.size || 34) * g.u; return l.style === 'tag' ? s * 1.7 : l.style === 'pill' ? s * 1.6 : l.style === 'bar' ? s * 1.5 : s * 1.5 + 6 * g.u; }
function sStack(d, g, P, box, spec, valign) {
  const u = g.u, ctx = d.ctx, gap = (spec.gap || 24) * u, lab = spec.label && String(spec.label.text || '').trim() ? spec.label : null;
  const hasBody = !!(spec.body && String(spec.body.text || '').trim()), align = spec.align || 'left';
  let used = 0; const lh = lab ? sLabelH(g, lab) : 0; if (lab) used += lh + gap;
  const headMax = (box.h - used) * (hasBody ? 0.68 : 1), hf = sHeadFit(d, g, spec.head.text, box.w, Math.max(40 * u, headMax), spec.head);
  const hh = hf.lines.length * hf.lh; used += hh;
  let bf = null, bh = 0;
  if (hasBody) { const room = box.h - used - gap; if (room > 30 * u) { bf = fitBlock(d, spec.body.text, { w: box.w, h: Math.min(room, (spec.body.maxH || 260) * u), kind: 'body', weight: spec.body.weight || 500, start: (spec.body.start || 36) * u, min: (spec.body.min || 24) * u, lh: 1.3, label: 'Summary', italic: spec.body.italic, maxLines: spec.body.maxLines }); bh = bf.lines.length * bf.lh; used += gap + bh; } }
  let y = box.y; if (valign === 'bottom') y = box.y + box.h - used; else if (valign === 'middle') y = box.y + (box.h - used) / 2;
  const top = y, ax = align === 'center' ? box.x + box.w / 2 : align === 'right' ? box.x + box.w : box.x;
  if (lab) { const lx = align === 'center' ? box.x + box.w / 2 - 0 : box.x; // centred labels are measured, then centred
    if (align === 'center') { ctx.save(); const sz = (lab.size || 34) * u; ctx.font = d.font('head', sz, 800, lab.style === 'tag'); const tw = Math.min(ctx.measureText(String(lab.text).toUpperCase()).width, 560 * u) + sz * 1.8; ctx.restore(); sLabel(d, g, P, box.x + box.w / 2 - tw / 2, y, lab.text, lab.style, { size: lab.size }); }
    else sLabel(d, g, P, lx, y, lab.text, lab.style, { size: lab.size }); y += lh + gap; }
  ctx.save(); ctx.fillStyle = spec.head.color || P.ink; ctx.font = spec.head.serif ? d.serif(hf.size, spec.head.weight || 700) : d.font('head', hf.size, spec.head.weight || 800); drawLines(ctx, hf, ax, y, align); ctx.restore(); y += hh;
  if (bf) { y += gap; ctx.save(); ctx.fillStyle = spec.body.color || P.sub; ctx.font = d.font('body', bf.size, spec.body.weight || 500, spec.body.italic); drawLines(ctx, bf, ax, y, align); ctx.restore(); y += bh; }
  return { top, bottom: y };
}

function contrastRatio(a, b) {
  const lum = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return 0; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0); };
  const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/* single block of text; kind 'head' | 'body' | 'serif'. Returns {top,bottom,size}. */
function sText(d, g, P, text, x, y, w, h, o) {
  o = o || {}; const u = g.u, ctx = d.ctx, t = String(text || '').trim(); if (!t) return { top: y, bottom: y, size: 0 };
  const kind = o.kind || 'body', real = d.font; if (kind === 'serif') d.font = (k, s, wt, it) => d.serif(s, wt, it);
  let fit; try { fit = fitBlock(d, t, { w, h, kind: kind === 'serif' ? 'head' : kind, weight: o.weight || 600, start: (o.start || 60) * u, min: (o.min || 26) * u, lh: o.lh || 1.2, upper: o.upper, italic: o.italic, label: o.label || 'Text', maxLines: o.maxLines }); } finally { d.font = real; }
  const used = fit.lines.length * fit.lh; let yy = y; if (o.valign === 'bottom') yy = y + h - used; else if (o.valign === 'middle') yy = y + (h - used) / 2;
  ctx.save(); ctx.fillStyle = o.color || P.ink; ctx.font = kind === 'serif' ? d.serif(fit.size, o.weight || 600, o.italic) : d.font(kind, fit.size, o.weight || 600, o.italic);
  drawLines(ctx, fit, o.align === 'center' ? x + w / 2 : o.align === 'right' ? x + w : x, yy, o.align || 'left'); ctx.restore(); return { top: yy, bottom: yy + used, size: fit.size };
}
function sMark(d, g, P, x, y, size, color, align) { // big opening quotation mark
  const ctx = d.ctx; ctx.save(); ctx.fillStyle = color || P.accent; ctx.font = d.serif(size * g.u, 800); ctx.textBaseline = 'top'; ctx.textAlign = align || 'left'; ctx.fillText('\u201C', x, y); ctx.restore();
}
/* name + role block; returns bottom y. o: size, align, color, roleColor */
function sPerson(d, g, P, x, y, w, o) {
  o = o || {}; const c = d.cfg, u = g.u; let yy = y;
  if ((c.person || '').trim()) { const r = sText(d, g, P, c.person, x, yy, w, (o.nameH || 120) * u, { kind: 'head', weight: 800, start: o.size || 56, min: 28, lh: 1.05, upper: o.upper !== false, align: o.align, color: o.color, label: 'Name', maxLines: 2 }); yy = r.bottom + 6 * u; }
  if ((c.role || '').trim()) { const r = sText(d, g, P, c.role, x, yy, w, 90 * u, { kind: 'body', weight: 600, start: (o.size || 56) * 0.55, min: 20, lh: 1.25, align: o.align, color: o.roleColor || P.sub, label: 'Role', maxLines: 2 }); yy = r.bottom; }
  return yy;
}

/* height sPerson will need for the current name/role at width w (so layouts can reserve exactly enough room) */
function sPersonH(d, g, w, o) {
  o = o || {}; const c = d.cfg, u = g.u; let h = 0, real = d.font;
  const fh = (text, kind, weight, start, maxH, upper, maxLines) => { const f = fitBlock(d, text, { w, h: maxH, kind, weight, start, min: kind === 'head' ? 28 : 20, lh: kind === 'head' ? 1.05 : 1.25, upper, label: 'x', maxLines }); return f.lines.length * f.lh; };
  const w0 = d.warn; d.warn = () => {}; try {
    if ((c.person || '').trim()) h += fh(c.person, 'head', 800, (o.size || 56) * u, (o.nameH || 120) * u, o.upper !== false, 2) + 6 * u;
    if ((c.role || '').trim()) h += fh(c.role, 'body', 600, (o.size || 56) * 0.55 * u, 90 * u, false, 2);
  } finally { d.warn = w0; }
  return h;
}

/* single line of text, shrunk to fit; align left|center|right; returns {w,h} */
function sLine(d, g, P, text, x, y, w, o) {
  o = o || {}; const t = String(text == null ? '' : text).trim(); if (!t) return { w: 0, h: 0 }; const ctx = d.ctx, u = g.u, start = Math.min((o.start || 48) * u, o.boxH ? o.boxH / 1.12 : 1e9);
  ctx.save(); ctx.fillStyle = o.color || P.ink; ctx.textBaseline = 'top'; ctx.textAlign = o.align || 'left';
  const realFont = d.font; if (o.kind === 'serif') d.font = (k, sz, wt, it) => d.serif(sz, wt, it); let out; try { out = fitOne(d, o.upper ? t.toUpperCase() : t, w, o.kind || 'head', o.weight || 800, start, (o.min || 18) * u, o.italic); } finally { d.font = realFont; } const tw = ctx.measureText(out).width;
  const sz = parseFloat(/(\d+(\.\d+)?)px/.exec(ctx.font)[1]); if (o.boxH) y += (o.boxH - sz * 1.12) / 2; ctx.fillText(out, o.align === 'center' ? x + w / 2 : o.align === 'right' ? x + w : x, y); ctx.restore(); return { w: tw, h: sz * 1.12 };
}
function sInitials(name) { return String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase(); }
