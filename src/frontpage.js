/* Mediary — The Frontpage engine (1.6.0).
   A Frontpage is ONE bulletin of 1 lead + 2 to 9 supporting stories, drawn by one of 15 styles in any of the four Studio sizes and any of the four tones.
   cfg = { styleId 0-14, tone, sizeId, dateISO, slots: [ {storyId, headline, category, photo:{src,zoom,x,y}, url}, ... ] }  (slots[0] is the lead)
   Each style draws with draw(d, g, P): d = render context (d.imgs[i] is the photo of slots[i]), g = Studio geometry, P = Studio palette.
   Styles 0-9 are the ten Morning Pulse looks (same ids, same names) rebuilt so they adapt to the number of stories and to every size; 10-14 are new. */

const FRONTPAGE_MIN = 3, FRONTPAGE_MAX = 10;   // total stories on one page: lead + 2..9
const FRONTPAGE_STYLES = [];
function defineFrontpageStyle(id, name, blurb, from, draw) { FRONTPAGE_STYLES[id] = { id, name, blurb, from, draw }; }
function frontpageStyle(id) { return FRONTPAGE_STYLES[id] || FRONTPAGE_STYLES[0]; }

/* ---------- small helpers ---------- */
function rrTop(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x, y + r); ctx.arcTo(x, y, x + r, y, r); ctx.lineTo(x + w - r, y); ctx.arcTo(x + w, y, x + w, y + r, r); ctx.lineTo(x + w, y + h); ctx.closePath(); }
function fpImg(d, i, x, y, w, h, o) {
  o = o || {}; const s = d.cfg.slots[i] || {}, img = d.imgs[i], ctx = d.ctx;
  if (!img && !d.cfg.noPhotoWarn) d.warn('Some stories have no photo — a placeholder is shown for them.');
  const path = o.path || (o.r ? (o.top ? () => rrTop(ctx, x, y, w, h, o.r) : () => rr(ctx, x, y, w, h, o.r)) : null);
  photoIn(d, img, s.photo || {}, x, y, w, h, path);
}
function fpClip(d, path, fn) { d.ctx.save(); path(); d.ctx.clip(); fn(); d.ctx.restore(); }
function fpMast(d, g, P, x, y, w, o) { // masthead + date line; returns the bottom y
  o = o || {}; const ctx = d.ctx, u = g.u, b = d.b, txt = (b.mastheadText || b.outletName || 'THE FRONTPAGE').toUpperCase(), size = (o.size || 64) * u, col = o.color || P.ink;
  ctx.save(); ctx.textBaseline = 'top'; ctx.textAlign = o.align === 'center' ? 'center' : o.align === 'right' ? 'right' : 'left';
  const ax = o.align === 'center' ? x + w / 2 : o.align === 'right' ? x + w : x;
  const s = txt; ctx.fillStyle = col;
  let f = size, mw = 0; for (let k = 0; k < 40; k++) { ctx.font = o.serif ? d.serif(f, 800) : d.font('head', f, 800); mw = ctx.measureText(s).width; if (mw <= w * (o.maxFrac || 1) || f < 18 * u) break; f *= 0.94; }
  ctx.fillText(s, ax, y); let yy = y + f * 1.12;
  if (o.date !== false && d.cfg.dateISO) {
    const ds = (Dt.weekday(d.cfg.dateISO) + '  ·  ' + Dt.long(d.cfg.dateISO)).toUpperCase(), ds2 = (o.tag && b.tagline ? b.tagline.toUpperCase() : '');
    const dsz = (o.dateSize || 24) * u; ctx.font = d.font('head', dsz, 700); ctx.fillStyle = o.dateColor || P.accent;
    ctx.fillText(fitOne(d, ds, w, 'head', 700, dsz, 14 * u), ax, yy + 4 * u); yy += dsz * 1.35 + 4 * u;
    if (ds2) { ctx.font = d.font('body', dsz * 0.85, 500); ctx.fillStyle = o.color ? hexA(o.color, 0.8) : P.sub; ctx.fillText(fitOne(d, ds2, w, 'body', 500, dsz * 0.85, 12 * u), ax, yy); yy += dsz * 1.2; }
  }
  ctx.restore(); return yy;
}
function fpFoot(d, g, P, x, y, w, o) { // logo + handle; returns height
  o = o || {}; const ctx = d.ctx, u = g.u, h = 54 * u;
  sLogo(d, g, P, x, y, 240 * u, h, 'left', o.onPhoto);
  const hy = studioHandle(d); if (hy) { ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'right'; const sz = 26 * u; ctx.font = d.font('body', sz, 700); ctx.fillStyle = o.color || P.ink; ctx.fillText(fitOne(d, hy, w * 0.5, 'body', 700, sz, 16 * u), x + w, y + h / 2); ctx.restore(); }
  return h;
}
function fpCat(d, g, P, text, x, y, w, o) { // small accent category line; returns its height
  o = o || {}; const t = String(text || '').trim(); if (!t) return 0; const ctx = d.ctx, sz = (o.size || 22) * g.u;
  ctx.save(); ctx.textBaseline = 'top'; ctx.textAlign = o.align || 'left'; ctx.font = d.font('head', sz, 800); ctx.fillStyle = o.color || P.accent;
  ctx.fillText(fitOne(d, t.toUpperCase(), w, 'head', 800, sz, 12 * g.u), o.align === 'center' ? x + w / 2 : x, y); ctx.restore(); return sz * 1.45;
}
function fpNum(d, g, P, n, cx, cy, size, o) { // numbered badge: 'circle' | 'plain'
  o = o || {}; const ctx = d.ctx, s = size * g.u; ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (o.plain) { ctx.font = d.font('head', s, 800); ctx.fillStyle = o.color || P.accent; ctx.fillText(String(n).padStart(2, '0'), cx, cy + 1); }
  else { ctx.fillStyle = o.bg || P.accent; ctx.beginPath(); ctx.arc(cx, cy, s * 0.62, 0, 7); ctx.fill(); ctx.fillStyle = o.color || P.onAccent; ctx.font = d.font('head', s * 0.8, 800); ctx.fillText(String(n), cx, cy + 1); }
  ctx.restore();
}
/* lay `n` boxes into rectangle b (balanced rows, last row stretched) */
function fpGrid(n, b, gap, asp, cols) {
  asp = asp || 1.1; let best = cols || 1, bs = 1e9;
  if (!cols) for (let c = 1; c <= Math.min(n, 5); c++) { const rows = Math.ceil(n / c), tw = (b.w - gap * (c - 1)) / c, th = (b.h - gap * (rows - 1)) / rows, s = Math.abs(Math.log((tw / th) / asp)); if (s < bs) { bs = s; best = c; } }
  const rows = Math.ceil(n / best), th = (b.h - gap * (rows - 1)) / rows, out = []; let k = 0;
  for (let r = 0; r < rows; r++) { const cnt = Math.ceil((n - k) / (rows - r)), tw = (b.w - gap * (cnt - 1)) / cnt; for (let j = 0; j < cnt; j++) out.push({ x: b.x + j * (tw + gap), y: b.y + r * (th + gap), w: tw, h: th }); k += cnt; }
  return out;
}
function fpRows(n, b, gap, minH) { const cols = Math.max(1, Math.min(3, Math.ceil((n * (minH + gap) - gap) / b.h))); return fpGrid(n, b, gap, 3, cols); }
/* split the content box: lead area + grid area for the supporting stories */
function fpPlan(g, box, ns, o) {
  o = o || {}; const gap = o.gap != null ? o.gap : 14 * g.u;
  if (g.land) { const lw = Math.round((box.w - gap) * (o.lfrac || (ns > 6 ? 0.4 : 0.46))); return { lead: { x: box.x, y: box.y, w: lw, h: box.h }, grid: { x: box.x + lw + gap, y: box.y, w: box.w - lw - gap, h: box.h } }; }
  const frac = (o.frac || (ns <= 2 ? 0.52 : ns <= 4 ? 0.46 : ns <= 6 ? 0.4 : 0.34)) * (g.tall ? 0.82 : 1), lh = Math.round((box.h - gap) * frac);
  return { lead: { x: box.x, y: box.y, w: box.w, h: lh }, grid: { x: box.x, y: box.y + lh + gap, w: box.w, h: box.h - lh - gap } };
}
function fpFrame(d, g, P, o) { // header + footer; returns the free content box
  o = o || {}; const u = g.u, w = g.right - g.left; let y = g.top;
  if (o.mast !== false) y = fpMast(d, g, P, g.left, y, w, Object.assign({ align: 'center', size: g.land ? 50 : 66 }, o.mastOpt || {})) + 14 * u;
  const fh = 54 * u, fy = g.bottom - fh; if (o.foot !== false) fpFoot(d, g, P, g.left, fy, w, o.footOpt);
  return { x: g.left, y, w, h: fy - 16 * u - y, footY: fy };
}

/* ---------- one story as a tile: modes 'over' (headline on photo), 'below' (card), 'side' (thumb + text), 'text' (no photo), 'col' (editorial column) ---------- */
function fpTile(d, g, P, i, x, y, w, h, o) {
  o = o || {}; const ctx = d.ctx, u = g.u, s = d.cfg.slots[i]; if (!s) return; let mode = o.mode || 'over';
  const r = o.r != null ? o.r : g.r * 0.6, serif = !!o.serif, up = o.upper !== undefined ? o.upper : !serif, pad = Math.max(10 * u, Math.min(w, h) * 0.055);
  if (mode === 'below' && (h < 200 * u || w < 170 * u)) mode = 'over';
  if (mode === 'side' && (w < 260 * u)) mode = 'over';
  const hd = (tx, ty, tw, th, oo) => sHead(d, g, P, s.headline, tx, ty, tw, th, Object.assign({ serif, upper: up, start: o.start || 64, min: o.min || 17, lh: serif ? 1.08 : 0.99, weight: serif ? 700 : 800 }, oo));
  if (mode === 'over') {
    fpImg(d, i, x, y, w, h, { r }); ctx.save(); rr(ctx, x, y, w, h, r); ctx.clip(); const fh = h * (o.fade || 0.78), gr = ctx.createLinearGradient(0, y + h - fh, 0, y + h);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.55, 'rgba(0,0,0,.62)'); gr.addColorStop(1, 'rgba(0,0,0,.9)'); ctx.fillStyle = gr; ctx.fillRect(x, y + h - fh, w, fh);
    if (o.tint) { ctx.fillStyle = o.tint; ctx.fillRect(x, y, w, h); } ctx.restore();
    let top = y + pad; const tw = w - pad * 2;
    if (o.badge) { const L = sLabel(d, g, P, x + pad, y + pad, o.badge, 'pill', { size: 22 * (o.badgeScale || 1), maxW: tw }); top += L.h + 6 * u; }
    if (o.num && !o.bignum) fpNum(d, g, P, o.num, x + pad + 22 * u, y + pad + 22 * u, 28);
    if (o.bignum) { ctx.save(); ctx.textBaseline = 'top'; ctx.font = d.font('head', Math.min(h * 0.3, 120 * u), 800); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillText(String(o.num).padStart(2, '0'), x + pad, y + pad * 0.6); ctx.restore(); }
    const cat = o.cat !== false && h > 230 * u ? 26 * u : 0; let bot = y + h - pad;
    const th = Math.max(40 * u, bot - (y + h * 0.32)) - cat; const used = hd(x + pad, bot - th, tw, th, { valign: 'bottom', color: '#ffffff', start: o.start || 64 });
    if (cat) fpCat(d, g, P, s.category, x + pad, used.top - cat - 4 * u, tw, { size: 20 });
    return;
  }
  if (mode === 'below') {
    ctx.fillStyle = P.panel; rr(ctx, x, y, w, h, r); ctx.fill(); const ph = Math.round(h * (o.photoFrac || 0.56)); fpImg(d, i, x, y, w, ph, { r, top: true });
    let ty = y + ph + pad * 0.8; const tw = w - pad * 2; if (h > 260 * u) ty += fpCat(d, g, P, s.category, x + pad, ty, tw, { size: 19 });
    hd(x + pad, ty, tw, y + h - pad - ty, { color: P.ink, start: o.start || 40 }); if (o.num) fpNum(d, g, P, o.num, x + pad + 18 * u, y + ph - 4 * u, 26); return;
  }
  if (mode === 'side') {
    if (!o.plain) { ctx.fillStyle = P.panel; rr(ctx, x, y, w, h, r); ctx.fill(); } const ps = Math.min(h - 0, w * 0.36); fpImg(d, i, x, y, ps, h, { r: Math.min(r, ps / 6) });
    if (o.bar) { ctx.fillStyle = P.accent; ctx.fillRect(x + ps, y, 6 * u, h); }
    const tx = x + ps + pad * 1.2 + (o.bar ? 6 * u : 0), tw = w - ps - pad * 2.2 - (o.bar ? 6 * u : 0); let ty = y + pad * 0.7; const cat = h > 130 * u ? fpCat(d, g, P, s.category, tx, ty, tw, { size: 18 }) : 0;
    hd(tx, ty + cat, tw, y + h - pad * 0.7 - ty - cat, { color: P.ink, start: o.start || 36, valign: cat ? 'top' : 'middle' }); if (o.num) fpNum(d, g, P, o.num, x + 20 * u, y + 20 * u, 24); return;
  }
  if (mode === 'col') {
    ctx.fillStyle = P.ink; ctx.fillRect(x, y, w, 3 * u); let ty = y + 12 * u; const tw = w - 4 * u;
    if (h > 250 * u) { const ph = Math.round(h * 0.4); fpImg(d, i, x, ty, tw, ph, { r: 0 }); ty += ph + 10 * u; }
    ty += fpCat(d, g, P, s.category, x, ty, tw, { size: 17, color: P.accent }); hd(x, ty, tw, y + h - ty, { color: P.ink, start: o.start || 36 }); return;
  }
  /* text */
  if (!o.plain) { ctx.fillStyle = o.panel || P.panel; rr(ctx, x, y, w, h, r); ctx.fill(); }
  const nw = o.num ? Math.min(h * 0.9, 76 * u) : 0; if (o.num) fpNum(d, g, P, o.num, x + pad + nw / 2, y + h / 2, Math.min(h * 0.46, 44), { plain: true, color: o.numColor });
  const tx = x + pad + nw + (o.num ? 8 * u : 0), tw = w - (tx - x) - pad; let ty = y + pad * 0.6; const cat = h > 110 * u ? fpCat(d, g, P, s.category, tx, ty, tw, { size: 17, color: o.catColor }) : 0;
  hd(tx, ty + cat, tw, y + h - pad * 0.6 - ty - cat, { color: o.color || P.ink, start: o.start || 34, valign: cat ? 'top' : 'middle' });
}
function fpLeadHead(d, g, P, x, y, w, h, o) { return sHead(d, g, P, d.cfg.slots[0].headline, x, y, w, h, Object.assign({ start: 120, min: 28, lh: 0.97 }, o || {})); }

/* ======================= the ten Morning Pulse looks (0-9), rebuilt to adapt ======================= */

/* 0 Classic */
defineFrontpageStyle(0, 'Classic', 'The original bulletin: lead photo on top, supporting story cards below.', 'pulse', (d, g, P) => {
  sBg(d, P); const u = g.u, n = d.cfg.slots.length, ns = n - 1, F = fpFrame(d, g, P), pl = fpPlan(g, F);
  fpTile(d, g, P, 0, pl.lead.x, pl.lead.y, pl.lead.w, pl.lead.h, { mode: 'over', badge: d.b.pulseLeadLabel, start: 110, r: g.r });
  fpGrid(ns, pl.grid, 14 * u, 1.05).forEach((c, k) => fpTile(d, g, P, k + 1, c.x, c.y, c.w, c.h, { mode: 'below' }));
});

/* 1 Breaking Redline  /  7 Newsflash share one full-bleed layout */
function fpFullBleed(d, g, P, skin) {
  const ctx = d.ctx, u = g.u, W = d.W, H = d.H, ns = d.cfg.slots.length - 1, red = '#d9111f', band = skin === 'red';
  fpImg(d, 0, 0, 0, W, H); ctx.save(); const gr = ctx.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(0.35, 'rgba(0,0,0,.12)'); gr.addColorStop(0.62, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,.92)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H); ctx.restore();
  const w = g.right - g.left, bandH = 86 * u, by = g.safeT || 0;
  if (band) { ctx.fillStyle = red; ctx.fillRect(0, by, W, bandH); ctx.fillStyle = '#fff'; ctx.save(); ctx.textBaseline = 'middle'; ctx.font = d.font('head', 40 * u, 800); ctx.textAlign = 'left'; ctx.fillText(fitOne(d, (d.b.pulseLeadLabel || 'BREAKING').toUpperCase(), w * 0.45, 'head', 800, 40 * u, 18 * u), g.left, by + bandH / 2 + 1); ctx.textAlign = 'right'; ctx.font = d.font('head', 26 * u, 700); ctx.fillText(fitOne(d, (Dt.weekday(d.cfg.dateISO) + ' · ' + Dt.long(d.cfg.dateISO)).toUpperCase(), w * 0.52, 'head', 700, 26 * u, 14 * u), g.right, by + bandH / 2 + 1); ctx.restore(); }
  else { fpMast(d, g, { ink: '#fff', accent: P.accent, sub: 'rgba(255,255,255,.8)' }, g.left, g.top, w, { size: g.land ? 44 : 52, color: '#fff', dateColor: '#fff' }); }
  const fh = 54 * u, fy = g.bottom - fh; fpFoot(d, g, { ink: '#fff', sub: '#fff', tone: 'ink' }, g.left, fy, w, { color: '#fff', onPhoto: true });
  const top = (band ? by + bandH : g.top + 150 * u) + 16 * u, bot = fy - 16 * u, gap = 8 * u;
  let rows, lead;
  if (g.land) { const cw = Math.round(w * 0.42); rows = { x: g.right - cw, y: top, w: cw, h: bot - top }; lead = { x: g.left, y: top, w: w - cw - 30 * u, h: bot - top }; }
  else { const rh = Math.min(ns * (92 * u + gap), (bot - top) * 0.46); rows = { x: g.left, y: bot - rh, w, h: rh }; lead = { x: g.left, y: top, w, h: rows.y - top - 18 * u }; }
  const L = sStack(d, g, { ink: '#fff', sub: 'rgba(255,255,255,.85)', accent: band ? red : P.accent, onAccent: '#fff', tone: 'ink' }, lead, { head: { text: d.cfg.slots[0].headline, start: 120, min: 30, color: '#fff' } }, 'bottom');
  const rc = fpRows(ns, rows, gap, 60 * u);
  rc.forEach((c, k) => {
    if (band) { ctx.fillStyle = red; ctx.fillRect(c.x, c.y, c.w, c.h); ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillRect(c.x, c.y, Math.min(c.h, 70 * u), c.h); }
    else { ctx.fillStyle = 'rgba(8,10,20,.62)'; rr(ctx, c.x, c.y, c.w, c.h, g.r * 0.4); ctx.fill(); ctx.fillStyle = P.accent; ctx.fillRect(c.x, c.y + c.h * 0.15, 6 * u, c.h * 0.7); }
    fpTile(d, g, { ink: '#fff', accent: band ? '#fff' : P.accent, panel: 'rgba(0,0,0,0)', sub: '#fff' }, k + 1, c.x + (band ? 0 : 8 * u), c.y, c.w - (band ? 0 : 8 * u), c.h, { mode: 'text', plain: true, num: k + 1, color: '#fff', catColor: band ? 'rgba(255,255,255,.8)' : P.accent, numColor: '#fff', start: 32 });
  });
}
defineFrontpageStyle(1, 'Breaking Redline', 'Full-bleed lead photo, red alert bands and the rest as red update rows.', 'pulse', (d, g, P) => fpFullBleed(d, g, P, 'red'));
defineFrontpageStyle(7, 'Newsflash', 'Full-bleed lead with the headline on the image and numbered text updates.', 'pulse', (d, g, P) => fpFullBleed(d, g, P, 'glass'));

/* 2 Editorial Prime */
defineFrontpageStyle(2, 'Editorial Prime', 'Serif headlines, ruled columns, magazine feel.', 'pulse', (d, g, P) => {
  sBg(d, P); const ctx = d.ctx, u = g.u, ns = d.cfg.slots.length - 1, w = g.right - g.left;
  let y = fpMast(d, g, P, g.left, g.top, w, { align: 'center', serif: true, size: g.land ? 56 : 76, date: false });
  sRule(d, g.left, y + 4 * u, w, P.ink, 4 * u); sRule(d, g.left, y + 12 * u, w, P.ink, 1.5 * u);
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.font = d.font('head', 22 * u, 700); ctx.fillStyle = P.sub; ctx.fillText((Dt.weekday(d.cfg.dateISO) + ' · ' + Dt.long(d.cfg.dateISO)).toUpperCase(), g.left + w / 2, y + 22 * u); ctx.restore(); y += 62 * u;
  const fh = 54 * u, fy = g.bottom - fh; fpFoot(d, g, P, g.left, fy, w); sRule(d, g.left, fy - 10 * u, w, P.line, 2 * u);
  const box = { x: g.left, y, w, h: fy - 22 * u - y }, pl = fpPlan(g, box, ns, { gap: 22 * u }), L = pl.lead;
  const ph = Math.round(L.h * (g.land ? 0.56 : 0.58)); fpImg(d, 0, L.x, L.y, L.w, ph, { r: 0 });
  let ty = L.y + ph + 12 * u; ty += fpCat(d, g, P, d.cfg.slots[0].category, L.x, ty, L.w, { size: 20 });
  sHead(d, g, P, d.cfg.slots[0].headline, L.x, ty, L.w, L.y + L.h - ty, { serif: true, upper: false, start: 84, min: 26, lh: 1.05 });
  fpGrid(ns, pl.grid, 22 * u, 0.9).forEach((c, k) => fpTile(d, g, P, k + 1, c.x, c.y, c.w, c.h, { mode: 'col', serif: true }));
});

/* 3 Global Desk */
defineFrontpageStyle(3, 'Global Desk', 'World-map backdrop, centred international desk look.', 'pulse', (d, g, P) => {
  sBg(d, P); const ctx = d.ctx, u = g.u, ns = d.cfg.slots.length - 1, W = d.W, H = d.H;
  ctx.save(); ctx.strokeStyle = hexA(P.accent, 0.22); ctx.lineWidth = 1.6 * u; const cx = W / 2, cy = H * 0.42, R = Math.min(W, H) * (g.land ? 0.62 : 0.58);
  for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.ellipse(cx, cy, R * Math.abs(Math.cos(k * 0.32)) * 0.5 + 1, R, 0, 0, 7); ctx.stroke(); }
  for (let k = -3; k <= 3; k++) { const yy = cy + k * R * 0.27; const rx = Math.sqrt(Math.max(0, R * R - (k * R * 0.27) ** 2)); ctx.beginPath(); ctx.ellipse(cx, yy, rx, rx * 0.12, 0, 0, 7); ctx.stroke(); }
  ctx.fillStyle = hexA(P.accent, 0.3); for (let a = 0; a < 90; a++) { const px = cx + (((a * 7919) % 1000) / 1000 - 0.5) * R * 1.7, py = cy + (((a * 104729) % 1000) / 1000 - 0.5) * R * 1.5; ctx.beginPath(); ctx.arc(px, py, 3.4 * u, 0, 7); ctx.fill(); } ctx.restore();
  const F = fpFrame(d, g, P, { mastOpt: { tag: true } }), pl = fpPlan(g, F, ns, { frac: ns > 6 ? 0.3 : 0.4 });
  fpTile(d, g, P, 0, pl.lead.x, pl.lead.y, pl.lead.w, pl.lead.h, { mode: 'over', badge: d.b.pulseLeadLabel, start: 104, r: g.r });
  fpRows(ns, pl.grid, 10 * u, 98 * u).forEach((c, k) => fpTile(d, g, P, k + 1, c.x, c.y, c.w, c.h, { mode: 'side' }));
});

/* 4 DataPoint */
defineFrontpageStyle(4, 'DataPoint', 'Numbered tiles; the figure shown is the real count of stories.', 'pulse', (d, g, P) => {
  sBg(d, P); const ctx = d.ctx, u = g.u, n = d.cfg.slots.length, ns = n - 1, w = g.right - g.left; let y = g.top;
  ctx.save(); ctx.textBaseline = 'top'; const big = (g.land ? 120 : 170) * u; ctx.font = d.font('head', big, 800); ctx.fillStyle = P.accent; const num = String(n).padStart(2, '0'); ctx.fillText(num, g.left, y - big * 0.08); const nw = ctx.measureText(num).width;
  ctx.font = d.font('head', 34 * u, 800); ctx.fillStyle = P.ink; ctx.fillText('STORIES', g.left + nw + 22 * u, y + big * 0.14); ctx.font = d.font('head', 22 * u, 700); ctx.fillStyle = P.sub; ctx.fillText((Dt.weekday(d.cfg.dateISO) + ' · ' + Dt.long(d.cfg.dateISO)).toUpperCase(), g.left + nw + 22 * u, y + big * 0.14 + 44 * u); ctx.restore();
  ctx.save(); ctx.textAlign = 'right'; ctx.textBaseline = 'top'; const mt = (d.b.mastheadText || d.b.outletName || '').toUpperCase(); const ms = (g.land ? 30 : 34) * u; ctx.font = d.font('head', ms, 800); ctx.fillStyle = P.ink; ctx.fillText(fitOne(d, mt, w * 0.4, 'head', 800, ms, 16 * u), g.right, y + 6 * u); ctx.restore();
  y += big * 0.95; sRule(d, g.left, y, w, P.accent, 5 * u); y += 18 * u;
  const fh = 54 * u, fy = g.bottom - fh; fpFoot(d, g, P, g.left, fy, w); const box = { x: g.left, y, w, h: fy - 16 * u - y }, pl = fpPlan(g, box, ns);
  fpTile(d, g, P, 0, pl.lead.x, pl.lead.y, pl.lead.w, pl.lead.h, { mode: 'over', num: 1, bignum: true, start: 100 });
  fpGrid(ns, pl.grid, 12 * u, 1.1).forEach((c, k) => fpTile(d, g, P, k + 1, c.x, c.y, c.w, c.h, { mode: 'over', num: k + 2, bignum: true, start: 46 }));
});

/* 5 Frontline */
defineFrontpageStyle(5, 'Frontline', 'Diagonal poster cut with a stacked bold headline.', 'pulse', (d, g, P) => {
  sBg(d, P); const ctx = d.ctx, u = g.u, ns = d.cfg.slots.length - 1, F = fpFrame(d, g, P, { mastOpt: { size: g.land ? 40 : 50 } }), pl = fpPlan(g, F, ns, { frac: ns > 6 ? 0.52 : 0.58, gap: 18 * u }), L = pl.lead, cut = Math.min(L.w, L.h) * 0.14;
  const poly = g.land ? () => { ctx.beginPath(); ctx.moveTo(L.x, L.y); ctx.lineTo(L.x + L.w, L.y); ctx.lineTo(L.x + L.w - cut, L.y + L.h); ctx.lineTo(L.x, L.y + L.h); ctx.closePath(); } : () => { ctx.beginPath(); ctx.moveTo(L.x, L.y); ctx.lineTo(L.x + L.w, L.y); ctx.lineTo(L.x + L.w, L.y + L.h - cut); ctx.lineTo(L.x, L.y + L.h); ctx.closePath(); };
  fpImg(d, 0, L.x, L.y, L.w, L.h, { path: poly });
  fpClip(d, poly, () => { sFade(d, L.x, L.y + L.h * 0.25, L.w, L.h * 0.75, '#000000', 0, 0.9, 'down'); });
  ctx.save(); ctx.strokeStyle = P.accent; ctx.lineWidth = 12 * u; ctx.beginPath(); if (g.land) { ctx.moveTo(L.x + L.w, L.y); ctx.lineTo(L.x + L.w - cut, L.y + L.h); } else { ctx.moveTo(L.x, L.y + L.h); ctx.lineTo(L.x + L.w, L.y + L.h - cut); } ctx.stroke(); ctx.restore();
  const lb = sLabel(d, g, P, L.x + 22 * u, L.y + 22 * u, d.b.pulseLeadLabel, 'tag', { size: 24, maxW: L.w * 0.6 });
  sHead(d, g, P, d.cfg.slots[0].headline, L.x + 26 * u, L.y + L.h * 0.3, L.w - 52 * u - (g.land ? cut : 0), L.h * 0.7 - 30 * u - (g.land ? 0 : cut), { valign: 'bottom', color: '#fff', start: 124, min: 28, lh: 0.94 });
  fpGrid(ns, pl.grid, 12 * u, 1.15).forEach((c, k) => fpTile(d, g, P, k + 1, c.x, c.y, c.w, c.h, { mode: 'over', num: k + 1, start: 40 }));
});

/* 6 Spotlight */
defineFrontpageStyle(6, 'Spotlight', 'Wide lead photo, bold colour headline card, photo rows below.', 'pulse', (d, g, P) => {
  sBg(d, P); const u = g.u, ns = d.cfg.slots.length - 1, F = fpFrame(d, g, P, { mastOpt: { align: 'left', size: g.land ? 44 : 56 } }), pl = fpPlan(g, F, ns, { frac: ns > 6 ? 0.4 : 0.46 }), L = pl.lead, ctx = d.ctx;
  fpImg(d, 0, L.x, L.y, L.w, L.h, { r: g.r }); const cw = L.w * (g.land ? 0.92 : 0.84), ch = L.h * (g.land ? 0.46 : 0.44), cx = L.x + 18 * u, cy = L.y + L.h - ch - 18 * u;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 24 * u; ctx.fillStyle = P.accent; rr(ctx, cx, cy, cw, ch, g.r * 0.7); ctx.fill(); ctx.restore();
  sHead(d, g, { ink: P.onAccent }, d.cfg.slots[0].headline, cx + 26 * u, cy + 22 * u, cw - 52 * u, ch - 44 * u, { color: P.onAccent, start: 90, min: 26, valign: 'middle', lh: 0.98 });
  sLabel(d, g, P, L.x + 18 * u, L.y + 18 * u, d.b.pulseLeadLabel, 'pill', { size: 22, maxW: L.w * 0.6 });
  fpRows(ns, pl.grid, 10 * u, 104 * u).forEach((c, k) => fpTile(d, g, P, k + 1, c.x, c.y, c.w, c.h, { mode: 'side' }));
});

/* 8 Statement */
defineFrontpageStyle(8, 'Statement', 'Huge text-first lead headline beside a slanted photo.', 'pulse', (d, g, P) => {
  sBg(d, P); const ctx = d.ctx, u = g.u, ns = d.cfg.slots.length - 1, F = fpFrame(d, g, P, { mastOpt: { align: 'left', size: g.land ? 40 : 50 } }), pl = fpPlan(g, F, ns, { frac: ns > 6 ? 0.46 : 0.52, lfrac: 0.5 }), L = pl.lead;
  const pw = L.w * 0.4, px = L.x + L.w - pw, sk = Math.min(70 * u, L.h * 0.12), poly = () => { ctx.beginPath(); ctx.moveTo(px + sk, L.y); ctx.lineTo(px + pw, L.y); ctx.lineTo(px + pw, L.y + L.h); ctx.lineTo(px, L.y + L.h); ctx.closePath(); };
  fpImg(d, 0, px, L.y, pw, L.h, { path: poly }); ctx.save(); ctx.fillStyle = P.accent; ctx.beginPath(); ctx.moveTo(px + sk - 14 * u, L.y); ctx.lineTo(px + sk, L.y); ctx.lineTo(px, L.y + L.h); ctx.lineTo(px - 14 * u, L.y + L.h); ctx.closePath(); ctx.fill(); ctx.restore();
  const tw = L.w - pw - 30 * u, lb = sLabel(d, g, P, L.x, L.y, d.b.pulseLeadLabel, 'plain', { size: 24, maxW: tw });
  sHead(d, g, P, d.cfg.slots[0].headline, L.x, L.y + lb.h + 8 * u, tw, L.h - lb.h - 8 * u, { start: 150, min: 26, lh: 0.95, valign: 'top' });
  fpRows(ns, pl.grid, 8 * u, 74 * u).forEach((c, k) => fpTile(d, g, P, k + 1, c.x, c.y, c.w, c.h, { mode: 'text', num: k + 1, plain: true, start: 34 }));
  fpRows(ns, pl.grid, 8 * u, 74 * u).forEach(c => sRule(d, c.x, c.y + c.h + 3 * u, c.w, P.line, 2 * u));
});

/* 9 Polaroid */
defineFrontpageStyle(9, 'Polaroid', 'Tilted photo prints with tape.', 'pulse', (d, g, P) => {
  sBg(d, P); const ctx = d.ctx, u = g.u, ns = d.cfg.slots.length - 1, F = fpFrame(d, g, P, { mastOpt: { size: g.land ? 44 : 56 } }), pl = fpPlan(g, F, ns, { frac: ns > 6 ? 0.36 : 0.42, gap: 6 * u });
  const rects = [pl.lead].concat(fpGrid(ns, pl.grid, 4 * u, 0.95));
  rects.forEach((c, k) => {
    const inset = 12 * u, bw = c.w - inset * 2, bh = c.h - inset * 2, ang = ((k * 37) % 5 - 2) * 0.017 * (k === 0 ? 0.5 : 1), pad = Math.max(8 * u, Math.min(bw, bh) * 0.045), cap = Math.max(46 * u, bh * (k === 0 ? 0.2 : 0.26));
    ctx.save(); ctx.translate(c.x + c.w / 2, c.y + c.h / 2); ctx.rotate(ang); const x = -bw / 2, y = -bh / 2;
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 18 * u; ctx.shadowOffsetY = 6 * u; ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, bw, bh); ctx.shadowColor = 'transparent';
    fpImg(d, k, x + pad, y + pad, bw - pad * 2, bh - pad * 2 - cap, { r: 0 });
    sHead(d, g, P, d.cfg.slots[k].headline, x + pad, y + bh - cap - pad * 0.2, bw - pad * 2, cap, { color: '#141824', start: k === 0 ? 56 : 30, min: 15, valign: 'middle', lh: 1 });
    ctx.fillStyle = hexA(P.accent, 0.7); ctx.translate(0, y); ctx.rotate(-ang * 2.2 - 0.05); ctx.fillRect(-46 * u, -12 * u, 92 * u, 28 * u); ctx.restore();
  });
});

/* ======================= five new styles (10-14) ======================= */

/* 10 Mosaic */
defineFrontpageStyle(10, 'Mosaic', 'Edge-to-edge photo tiles under a solid masthead band; every story gets a picture.', 'new', (d, g, P) => {
  sBg(d, P); const ctx = d.ctx, u = g.u, ns = d.cfg.slots.length - 1, w = g.right - g.left, bandH = (g.land ? 100 : 130) * u;
  ctx.fillStyle = P.accent; ctx.fillRect(0, g.safeT, d.W, bandH); const bp = { ink: P.onAccent, accent: P.onAccent, sub: P.onAccent };
  fpMast(d, g, bp, g.left, g.safeT + 14 * u, w * 0.62, { size: g.land ? 44 : 54, color: P.onAccent, dateColor: P.onAccent, dateSize: 20 }); ctx.save(); ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = P.onAccent; ctx.font = d.font('head', 28 * u, 800); ctx.fillText(String(d.cfg.slots.length) + ' STORIES', g.right, g.safeT + bandH / 2); ctx.restore();
  const fh = 54 * u, fy = g.bottom - fh; fpFoot(d, g, P, g.left, fy, w); const box = { x: 0, y: g.safeT + bandH + 8 * u, w: d.W, h: fy - 12 * u - g.safeT - bandH - 8 * u }, pl = fpPlan(g, box, ns, { gap: 8 * u });
  fpTile(d, g, P, 0, pl.lead.x, pl.lead.y, pl.lead.w, pl.lead.h, { mode: 'over', badge: d.b.pulseLeadLabel, start: 108, r: 0 });
  fpGrid(ns, pl.grid, 8 * u, 1.1).forEach((c, k) => fpTile(d, g, P, k + 1, c.x, c.y, c.w, c.h, { mode: 'over', r: 0, start: 44 }));
});

/* 11 Rundown */
defineFrontpageStyle(11, 'Rundown', 'A lead picture, then a numbered rundown of the rest — the best choice for nine.', 'new', (d, g, P) => {
  sBg(d, P); const ctx = d.ctx, u = g.u, ns = d.cfg.slots.length - 1, F = fpFrame(d, g, P, { mastOpt: { align: 'left', size: g.land ? 42 : 54 } }), pl = fpPlan(g, F, ns, { frac: ns > 6 ? 0.3 : 0.38, lfrac: 0.44 });
  fpTile(d, g, P, 0, pl.lead.x, pl.lead.y, pl.lead.w, pl.lead.h, { mode: 'over', badge: d.b.pulseLeadLabel, start: 100, r: g.r });
  const rows = fpRows(ns, pl.grid, 0, 92 * u);
  rows.forEach((c, k) => { sRule(d, c.x, c.y, c.w, P.line, 2 * u); fpTile(d, g, P, k + 1, c.x, c.y + 2 * u, c.w, c.h - 2 * u, { mode: 'text', plain: true, num: k + 1, start: 34 }); });
});

/* 12 Magazine Cover */
defineFrontpageStyle(12, 'Magazine Cover', 'Giant serif masthead over a full-bleed cover photo, with cover lines.', 'new', (d, g, P) => {
  const ctx = d.ctx, u = g.u, W = d.W, H = d.H, ns = d.cfg.slots.length - 1, w = g.right - g.left, white = { ink: '#fff', sub: 'rgba(255,255,255,.85)', accent: P.accent, onAccent: P.onAccent, tone: 'ink' };
  fpImg(d, 0, 0, 0, W, H); const gr = ctx.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(0.3, 'rgba(0,0,0,.1)'); gr.addColorStop(0.5, 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,.92)'); ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  const sg = ctx.createLinearGradient(0, 0, W * (g.land ? 0.62 : 0.85), 0); sg.addColorStop(0, 'rgba(0,0,0,.6)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = sg; ctx.fillRect(0, H * 0.2, W, H * 0.6);
  let y = fpMast(d, g, white, g.left, g.top, w, { align: 'center', serif: true, size: g.land ? 96 : 130, color: '#fff', dateColor: '#fff', dateSize: 22 });
  const fh = 54 * u, fy = g.bottom - fh; fpFoot(d, g, white, g.left, fy, w, { color: '#fff', onPhoto: true });
  const headH = (g.land ? 0.3 : 0.2) * H, hy = fy - 16 * u - headH; sHead(d, g, white, d.cfg.slots[0].headline, g.left, hy, w, headH, { serif: true, upper: false, color: '#fff', valign: 'bottom', start: 104, min: 30, lh: 1.02 });
  sLabel(d, g, white, g.left, hy - 50 * u, d.b.pulseLeadLabel, 'tag', { size: 22, maxW: w * 0.5 });
  const lb = { x: g.left, y: y + 12 * u, w: g.land ? w * 0.42 : w * 0.56, h: hy - 70 * u - y - 12 * u };
  if (lb.h > 90 * u) fpRows(ns, lb, 8 * u, 64 * u).forEach((c, k) => fpTile(d, g, white, k + 1, c.x, c.y, c.w, c.h, { mode: 'text', plain: true, num: k + 1, color: '#fff', numColor: P.accent, cat: false, start: 28 }));
});

/* 13 Split Page */
defineFrontpageStyle(13, 'Split Page', 'The page in two halves: the lead on the left, a stack of stories on the right.', 'new', (d, g, P) => {
  sBg(d, P); const u = g.u, ns = d.cfg.slots.length - 1, F = fpFrame(d, g, P, { mastOpt: { size: g.land ? 42 : 52 } }), gap = 14 * u, lw = Math.round((F.w - gap) * 0.5);
  fpTile(d, g, P, 0, F.x, F.y, lw, F.h, { mode: 'below', photoFrac: 0.62, start: 70, r: g.r });
  fpRows(ns, { x: F.x + lw + gap, y: F.y, w: F.w - lw - gap, h: F.h }, 10 * u, 100 * u).forEach((c, k) => fpTile(d, g, P, k + 1, c.x, c.y, c.w, c.h, { mode: 'side', bar: true, start: 32 }));
});

/* 14 Text Wire */
defineFrontpageStyle(14, 'Text Wire', 'No photos: big type, a numbered list and thin rules — fast to read, light to share.', 'new', (d, g, P) => {
  sBg(d, P); const ctx = d.ctx, u = g.u, ns = d.cfg.slots.length - 1, F = fpFrame(d, g, P, { mastOpt: { align: 'left', size: g.land ? 40 : 50 } }), pl = fpPlan(g, F, ns, { frac: ns > 6 ? 0.34 : 0.42, lfrac: 0.5, gap: 26 * u }), L = pl.lead;
  sRule(d, L.x, L.y, L.w, P.accent, 8 * u); let y = L.y + 22 * u; const lb = sLabel(d, g, P, L.x, y, d.b.pulseLeadLabel, 'plain', { size: 24, maxW: L.w }); y += lb.h + 6 * u;
  fpLeadHead(d, g, P, L.x, y, L.w, L.y + L.h - y, { start: 132, min: 30 });
  fpRows(ns, pl.grid, 0, 84 * u).forEach((c, k) => { sRule(d, c.x, c.y, c.w, P.line, 2 * u); fpTile(d, g, P, k + 1, c.x, c.y + 2 * u, c.w, c.h - 2 * u, { mode: 'text', plain: true, num: k + 1, start: 36 }); });
});

/* ---------- registry helpers used by the editor ---------- */
function frontpageSizeLabel(id) { return studioSizeLabel(id); }
function frontpageSample(n) {
  const heads = ['Council approves the new city budget after a long overnight sitting', 'Flood warning issued for river communities', 'Local team wins the regional final in extra time', 'Hospital opens its new emergency wing', 'Fuel prices ease for the third week running', 'Students unveil a solar-powered classroom', 'Road works to close the main bridge this weekend', 'Market traders welcome the new waste scheme', 'Library extends opening hours across the city'];
  const cats = ['Politics', 'Weather', 'Sport', 'Health', 'Business', 'Education', 'Traffic', 'Local', 'Culture'];
  return { styleId: 0, tone: 'dark', sizeId: 'portrait', dateISO: todayISO(), noPhotoWarn: true, slots: Array.from({ length: n }, (_, i) => ({ storyId: 'sample' + i, headline: heads[i % heads.length], category: cats[i % cats.length], photo: { src: null, zoom: 1, x: 0, y: 0 }, url: '' })) };
}
async function frontpageThumb(canvas, styleId, tone, sizeId, brand, n, width) {
  const cfg = Object.assign(frontpageSample(n || 6), { styleId, tone, sizeId }), prep = await prepare('frontpage', cfg, brand), ph = await studioSamplePhoto(brand);
  prep.imgs = cfg.slots.map(() => ph); const z = sizeOf('frontpage', cfg); return drawPrepared(canvas, prep, width / z.w);
}
