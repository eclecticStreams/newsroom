/* Individual news graphic templates — 1024 × 1536. Ten genuinely different layouts (0-5, then 6-9 added in 1.4.5). */
(function () {
  const T = TEMPLATES.individual;

  function img(d) { return d.imgs[0]; }
  function xf(d) { return d.cfg.photo || {}; }
  function checkPhoto(d) { if (!img(d)) d.warn('No photo yet — a placeholder is shown. Upload a photo for the final graphic.'); }
  function tagline(d, x, y, align, size, col) {
    const { ctx, b } = d; ctx.save(); ctx.fillStyle = col || '#fff'; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.font = d.font('body', size || 22, 600);
    ctx.fillText(fitOne(d, String(b.tagline || '').toUpperCase(), 420, 'body', 600, size || 22, 12), x, y); ctx.restore();
  }
  function byline(d, x, y, col, size, align) {
    const c = d.cfg; if (!c.showByline || !c.byline) return; const { ctx } = d; ctx.save(); ctx.fillStyle = col || 'rgba(255,255,255,.8)'; ctx.font = d.font('body', size || 20, 600, true); ctx.textBaseline = 'middle'; ctx.textAlign = align || 'left'; ctx.fillText('By ' + c.byline, x, y); ctx.restore();
  }
  function summary(d, x, y, w, h, o) {
    o = o || {}; const fit = fitBlock(d, d.cfg.summary, { w, h, kind: o.kind || 'body', weight: o.weight || 400, start: o.start || 27, min: o.min || 18, lh: o.lh || 1.32, label: 'Summary', italic: o.italic });
    d.ctx.fillStyle = o.color || 'rgba(255,255,255,.94)'; return drawLines(d.ctx, fit, x, y + (o.center ? Math.max(0, (h - fit.lines.length * fit.lh) / 2) : 0), o.align || 'left');
  }
  function qrFor(d) { return d.cfg.url || d.b.qrDefault; }

  /* 0 — Classic (matches the reference design) */
  T[0] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    navyBg(d, false); radar(ctx, 975, 55, 20, 185, 9, '#ff3b3b'); worldDots(ctx, 250, 120, 620, '#4d6bc9', 0.2, 10);
    drawLogo(d, 24, 36, 300, 86, 'left'); tagline(d, W - 36, 84, 'right', 23);
    labelTag(d, 55, 162, cfg.label || defaultLabel(d), { h: 58, size: 34, slashes: true, maxW: 330 });
    // headline
    const hl = fitBlock(d, cfg.headline, { w: 495, h: 655, kind: 'head', weight: 700, start: 112, min: 50, lh: 0.93, upper: true, label: 'Headline' });
    ctx.fillStyle = '#fff';
    const stack = !hl.truncated && hl.lines.length * hl.lh < 655 * 0.82 ? fillStack(d, cfg.headline, { w: 495, h: 655, cap: 200 }) : null;
    if (stack && stack.h > hl.lines.length * hl.lh) drawStack(d, stack, 26, 222 + Math.max(0, (655 - stack.h) / 2), {}); else drawLines(ctx, hl, 26, 222, 'left');
    // photo with curved red border
    const px = 540, py = 192, pw = W - px, ph = 746;
    const path = () => rr(ctx, px, py, pw + 40, ph, [120, 0, 0, 0]);
    ctx.save(); rr(ctx, px, py, pw + 40, ph, [0, 0, 0, 0]); ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.moveTo(px, py + 120); ctx.arcTo(px, py, px + 120, py, 120); ctx.lineTo(W, py); ctx.lineTo(W, py + ph - 95); ctx.arcTo(W, py + ph, W - 95, py + ph, 95); ctx.lineTo(px, py + ph); ctx.closePath();
    ctx.clip(); if (img(d)) drawCover(ctx, img(d), px, py, pw, ph, xf(d)); else photoIn(d, null, null, px, py, pw, ph); ctx.restore();
    ctx.save(); ctx.strokeStyle = c.primary; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(px + 1, py + ph); ctx.lineTo(px + 1, py + 120); ctx.arcTo(px + 1, py + 1, px + 121, py + 1, 120); ctx.lineTo(W, py + 1);
    ctx.moveTo(W, py + ph - 95); ctx.arcTo(W, py + ph - 1, W - 95, py + ph - 1, 95); ctx.lineTo(px, py + ph - 1); ctx.stroke(); ctx.restore();
    // date + rule
    dateRow(d, 38, 905, Dt.upper(cfg.dateISO), { size: 22 }); byline(d, 330, 905);
    ctx.fillStyle = c.primary; ctx.fillRect(30, 933, 482, 4);
    // summary
    const sumH = b.showFooter ? 160 : 330;
    summary(d, 30, 968, 865, sumH, { start: 27, lh: 1.27 });
    ctx.fillStyle = c.primary; para(ctx, W - 118, 1033, 150, 33, 14); ctx.fill();
    // actions
    actionRow(d, qrFor(d), { y: b.showFooter ? 1138 : 1330, size: 112, x0: 30, x1: W - 30, btn: { w: 240, h: 52, size: 22 } });
    footer(d, 10, 1262, 1004, 130, { layout: 'three', col1: 408, bellW: 95, bellH: 104, hs: 23, ss: 18 });
    bottomBar(d, 104);
  };

  /* 1 — Breaking Redline */
  T[1] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    ctx.fillStyle = '#04060f'; ctx.fillRect(0, 0, W, H);
    photoIn(d, img(d), xf(d), 0, 0, W, 720);
    let g = ctx.createLinearGradient(0, 0, 0, 720); g.addColorStop(0, 'rgba(0,0,0,.78)'); g.addColorStop(0.22, 'rgba(0,0,0,.1)'); g.addColorStop(0.7, 'rgba(0,0,0,.05)'); g.addColorStop(1, 'rgba(0,0,0,.7)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 720);
    drawLogo(d, 36, 30, 270, 76, 'left'); tagline(d, W - 36, 68, 'right', 21);
    // alert bands
    ctx.fillStyle = c.primary; ctx.fillRect(0, 700, W, 70);
    ctx.fillStyle = 'rgba(0,0,0,.22)'; for (let i = 0; i < 9; i++) { para(ctx, 560 + i * 52, 700, 22, 70, 20); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.font = d.font('head', 46, 800, true); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText(fitOne(d, String(cfg.label || 'BREAKING').toUpperCase(), 500, 'head', 800, 46, 22, true), 40, 737);
    const hb = ctx.createLinearGradient(0, 770, 0, 1060); hb.addColorStop(0, '#0b1020'); hb.addColorStop(1, '#04060f'); ctx.fillStyle = hb; ctx.fillRect(0, 770, W, 290);
    ctx.fillStyle = c.primary; ctx.fillRect(0, 770, 14, 290);
    const hl = fitBlock(d, cfg.headline, { w: 940, h: 256, kind: 'head', weight: 800, start: 118, min: 52, lh: 0.95, upper: true, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, 44, 784 + (256 - hl.lines.length * hl.lh) / 2, 'left');
    dateRow(d, 44, 1092, Dt.upper(cfg.dateISO), { size: 22 }); byline(d, 360, 1092);
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(44, 1124, W - 88, 2);
    summary(d, 44, 1142, W - 88, 124, { start: 28, lh: 1.3 });
    actionRow(d, qrFor(d), { y: 1274, size: 108, x0: 44, x1: W - 44, btn: { w: 250, h: 54, fill: true, size: 24 } });
    footer(d, 44, 1392, W - 88, 94, { layout: 'two', panel: true, r: 14, bellW: 84, hs: 22, ss: 16, textW: 330, contactX: 560 });
    bottomBar(d, 36);
  };

  /* 2 — Editorial Prime */
  T[2] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    navyBg(d, false);
    ctx.fillStyle = shade(c.secondary, -0.35); ctx.fillRect(0, 0, W, 150);
    drawLogo(d, 60, 34, 290, 82, 'left'); tagline(d, W - 60, 78, 'right', 20, 'rgba(255,255,255,.85)');
    ctx.fillStyle = c.primary; ctx.fillRect(0, 150, W, 6); ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fillRect(60, 170, W - 120, 1.5);
    ctx.fillStyle = c.primary; ctx.font = d.font('body', 22, 800); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText(fitOne(d, String(cfg.label || defaultLabel(d)).toUpperCase().split('').join(' ').replace(/ {2,}/g, '   '), 700, 'body', 800, 22, 12), 60, 204);
    const hl = fitBlock(d, cfg.headline, { w: 904, h: 290, kind: 'serif', weight: 800, start: 86, min: 42, lh: 1.08, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, 60, 226 + (290 - hl.lines.length * hl.lh) / 2, 'left');
    ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fillRect(60, 536, W - 120, 1.5);
    dateRow(d, 60, 568, Dt.long(cfg.dateISO), { size: 21 }); byline(d, 400, 568, 'rgba(255,255,255,.85)', 21);
    const py = 602, ph = 440; photoIn(d, img(d), xf(d), 60, py, 904, ph);
    ctx.strokeStyle = c.primary; ctx.lineWidth = 6; ctx.strokeRect(60 - 12, py + 12, 904, ph); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2; ctx.strokeRect(60, py, 904, ph);
    if (cfg.summary) { ctx.fillStyle = c.primary; ctx.fillRect(60, 1072, 5, 142); }
    summary(d, 86, 1066, 878, 150, { start: 27, lh: 1.34, kind: 'serif', weight: 400 });
    actionRow(d, qrFor(d), { y: 1236, size: 112, x0: 60, x1: W - 60, btn: { w: 240, h: 52, fill: true, size: 23, r: 4 } });
    footer(d, 60, 1360, W - 120, 118, { layout: 'two', panel: true, r: 6, bellW: 100, hs: 24, ss: 17, textW: 340, contactX: 590 });
    bottomBar(d, 40);
  };

  /* 3 — Global Desk */
  T[3] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    navyBg(d, true); worldDots(ctx, 20, 60, 984, '#5b86ff', 0.26, 12); radar(ctx, W / 2, 470, 340, 700, 8, '#5b86ff');
    drawLogo(d, W / 2, 34, 300, 84, 'center'); tagline(d, W / 2, 142, 'center', 20, 'rgba(255,255,255,.8)');
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(60, 170, 300, 1.5); ctx.fillRect(W - 360, 170, 300, 1.5);
    const px = 72, py = 200, pw = 880, ph = 540;
    ctx.save(); ctx.shadowColor = hexA(c.primary, 0.6); ctx.shadowBlur = 40; ctx.fillStyle = '#000'; rr(ctx, px, py, pw, ph, 40); ctx.fill(); ctx.restore();
    photoIn(d, img(d), xf(d), px, py, pw, ph, () => rr(ctx, px, py, pw, ph, 40));
    ctx.strokeStyle = c.primary; ctx.lineWidth = 5; rr(ctx, px, py, pw, ph, 40); ctx.stroke();
    labelTag(d, px + 30, py + 28, cfg.label || defaultLabel(d), { h: 50, size: 28, padX: 28, maxW: 420 });
    ctx.fillStyle = 'rgba(4,8,24,.92)'; rr(ctx, px + pw - 330, py + ph - 30, 300, 56, 28); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 2; ctx.stroke();
    dateRow(d, px + pw - 308, py + ph - 3, Dt.short(cfg.dateISO).toUpperCase(), { size: 21, icon: 26 });
    const hl = fitBlock(d, cfg.headline, { w: 880, h: 290, kind: 'head', weight: 700, start: 100, min: 48, lh: 0.98, upper: true, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, W / 2, 786 + (290 - hl.lines.length * hl.lh) / 2, 'center');
    ctx.fillStyle = c.primary; ctx.fillRect(W / 2 - 60, 1088, 120, 5);
    byline(d, W / 2, 1118, 'rgba(255,255,255,.8)', 20, 'center');
    summary(d, W / 2, 1140, W - 160, 96, { start: 26, lh: 1.3, align: 'center', color: 'rgba(255,255,255,.88)', min: 18 });
    actionRow(d, qrFor(d), { y: 1240, size: 100, center: true, btn: { w: 250, h: 54, fill: true, size: 23, r: 27 } });
    footer(d, 60, 1346, W - 120, 130, { layout: 'two', panel: true, r: 22, bellW: 110, hs: 24, ss: 17, textW: 330, contactX: 560 });
    bottomBar(d, 46);
  };

  /* 4 — DataPoint (key-point cards; figures are only those present in the story text) */
  T[4] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    navyBg(d, false); ctx.fillStyle = hexA('#5b86ff', 0.07); for (let x = 0; x < W; x += 64) ctx.fillRect(x, 0, 1, H); for (let y = 0; y < H; y += 64) ctx.fillRect(0, y, W, 1);
    drawLogo(d, 40, 30, 280, 80, 'left'); tagline(d, W - 40, 70, 'right', 21);
    labelTag(d, 40, 140, cfg.label || defaultLabel(d), { h: 48, size: 28, padX: 26, maxW: 420 });
    const hl = fitBlock(d, cfg.headline, { w: 944, h: 252, kind: 'head', weight: 800, start: 98, min: 46, lh: 0.96, upper: true, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, 40, 204 + (252 - hl.lines.length * hl.lh) / 2, 'left');
    const top = 480, bh = 540;
    ctx.save(); rr(ctx, 40, top, 450, bh, 22); ctx.restore(); photoIn(d, img(d), xf(d), 40, top, 450, bh, () => rr(ctx, 40, top, 450, bh, 22));
    ctx.strokeStyle = c.primary; ctx.lineWidth = 4; rr(ctx, 40, top, 450, bh, 22); ctx.stroke();
    // key points from the summary's own sentences
    const sents = (String(cfg.summary || '').replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+|[^.!?]+$/g) || []).map(s => s.trim()).filter(Boolean);
    let pts = sents.slice(0, 3); if (sents.length > 3) { pts[2] = sents.slice(2).join(' '); }
    if (!pts.length) { pts = ['']; d.warn('No summary text — add a summary to fill the key-points panel.'); }
    const gap = 16, ch = (bh - gap * (pts.length - 1)) / pts.length;
    pts.forEach((p, i) => {
      const y = top + i * (ch + gap); rr(ctx, 510, y, 474, ch, 16); ctx.fillStyle = 'rgba(14,26,80,.72)'; ctx.fill(); ctx.strokeStyle = 'rgba(120,150,255,.4)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = c.primary; ctx.fillRect(510, y + 14, 6, ch - 28);
      ctx.fillStyle = hexA(c.primary, 0.95); ctx.font = d.font('head', 40, 800); ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillText(String(i + 1).padStart(2, '0'), 536, y + 14);
      if (!p) { ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = d.font('body', 22, 500, true); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText('Add a summary to show key points.', 536, y + 70); return; }
      const f = fitBlock(d, p, { w: 420, h: ch - 72, kind: 'body', weight: 500, start: 25, min: 15, lh: 1.28, label: 'Summary' });
      ctx.fillStyle = '#fff'; drawLines(ctx, f, 536, y + 62, 'left');
    });
    // figures mentioned in the text (no invented data)
    const figs = [...new Set(((cfg.headline || '') + ' ' + (cfg.summary || '')).match(/[$₦£€]?\d[\d,.]*\s?(?:%|per cent|percent|million|billion|trillion|thousand|bn|m|k)?/gi) || [])].map(s => s.trim()).filter(s => s.replace(/\D/g, '').length).slice(0, 4);
    ctx.fillStyle = 'rgba(255,255,255,.65)'; ctx.font = d.font('body', 18, 700); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText(figs.length ? 'FIGURES IN THIS STORY' : 'STORY DETAILS', 40, 1056);
    let fx = 40; const fy = 1080;
    if (figs.length) figs.forEach(f => { ctx.font = d.font('head', 40, 800); const w = Math.min(230, ctx.measureText(f).width + 44); rr(ctx, fx, fy, w, 70, 14); ctx.fillStyle = c.primary; ctx.fill(); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(fitOne(d, f, w - 24, 'head', 800, 40, 18), fx + w / 2, fy + 37); fx += w + 14; });
    else { dateRow(d, 40, fy + 34, Dt.upper(cfg.dateISO), { size: 24 }); }
    if (figs.length) dateRow(d, 640, 1056, Dt.upper(cfg.dateISO), { size: 18, icon: 24 });
    byline(d, 640, 1112, 'rgba(255,255,255,.8)', 20);
    actionRow(d, qrFor(d), { y: 1168, size: 108, x0: 40, x1: W - 40, btn: { w: 250, h: 56, fill: true, size: 24 } });
    footer(d, 40, 1294, W - 80, 140, { layout: 'two', panel: true, r: 18, bellW: 120, hs: 26, ss: 18, textW: 360, contactX: 560 });
    bottomBar(d, 56);
  };

  /* 5 — Frontline */
  T[5] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    ctx.fillStyle = '#04060f'; ctx.fillRect(0, 0, W, H);
    const poly = () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 900); ctx.lineTo(0, 1040); ctx.closePath(); };
    photoIn(d, img(d), xf(d), 0, 0, W, 1040, poly);
    ctx.save(); poly(); ctx.clip(); let g = ctx.createLinearGradient(0, 0, 0, 1040); g.addColorStop(0, 'rgba(0,0,0,.8)'); g.addColorStop(0.2, 'rgba(0,0,0,.05)'); g.addColorStop(0.5, 'rgba(0,0,0,.2)'); g.addColorStop(1, 'rgba(0,0,0,.88)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 1040); ctx.restore();
    ctx.strokeStyle = c.primary; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(0, 1046); ctx.lineTo(W, 906); ctx.stroke();
    ctx.fillStyle = c.primary; ctx.fillRect(0, 0, 26, 1040);
    drawLogo(d, 60, 34, 280, 80, 'left'); tagline(d, W - 40, 72, 'right', 21);
    labelTag(d, 60, 150, cfg.label || defaultLabel(d), { h: 52, size: 30, padX: 28, slashes: true, maxW: 400 });
    // headline lines on black bars, anchored to the bottom of the photo
    const hl = fitBlock(d, cfg.headline, { w: 800, h: 500, kind: 'head', weight: 800, start: 96, min: 46, lh: 1.02, upper: true, label: 'Headline' });
    const startY = 880 - hl.lines.length * hl.lh + (cfg._k || 0); ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    hl.lines.forEach((l, i) => {
      ctx.font = d.font('head', hl.size, 800); const w = ctx.measureText(l).width + 36, y = startY + i * hl.lh - (i ? 0 : 0) - 160 + 160;
      const yy = Math.min(y, 880) - (i === hl.lines.length - 1 ? 0 : 0); ctx.fillStyle = i === hl.lines.length - 1 ? c.primary : 'rgba(0,0,0,.86)'; ctx.fillRect(60, yy - 2, w, hl.lh + 2);
      ctx.fillStyle = '#fff'; ctx.fillText(l, 78, yy + hl.size * 0.04);
    });
    dateRow(d, 60, 1070, Dt.upper(cfg.dateISO), { size: 22 }); byline(d, 360, 1070);
    summary(d, 60, 1108, W - 120, 128, { start: 27, lh: 1.3 });
    actionRow(d, qrFor(d), { y: 1248, size: 108, x0: 60, x1: W - 60, btn: { w: 250, h: 54, fill: true, size: 24, r: 4 } });
    footer(d, 60, 1372, W - 120, 108, { layout: 'two', panel: true, r: 10, bellW: 92, hs: 22, ss: 16, textW: 330, contactX: 560 });
    bottomBar(d, 40);
  };

  const inkOn = col => luminance(col) > 0.62 ? '#111' : '#fff';

  /* 6 — Spotlight: big photo, bold colour headline card overlapping its foot */
  T[6] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    navyBg(d, true);
    photoIn(d, img(d), xf(d), 0, 0, W, 800);
    let g = ctx.createLinearGradient(0, 0, 0, 800); g.addColorStop(0, 'rgba(0,0,0,.72)'); g.addColorStop(0.2, 'rgba(0,0,0,.05)'); g.addColorStop(0.75, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.55)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 800);
    drawLogo(d, 40, 30, 280, 80, 'left'); tagline(d, W - 40, 70, 'right', 21);
    labelTag(d, 40, 706, cfg.label || defaultLabel(d), { h: 54, size: 30, padX: 28, maxW: 420, color: inkOn(c.primary) });
    const cy = 780, ch = 318, ink = inkOn(c.primary);
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12; ctx.fillStyle = c.primary; rr(ctx, 40, cy, W - 80, ch, [0, 26, 0, 26]); ctx.fill(); ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.14)'; para(ctx, W - 250, cy, 90, ch, 40); ctx.fill(); para(ctx, W - 130, cy, 40, ch, 40); ctx.fill();
    const hl = fitBlock(d, cfg.headline, { w: 880, h: ch - 50, kind: 'head', weight: 800, start: 98, min: 44, lh: 0.96, upper: true, label: 'Headline' });
    ctx.fillStyle = ink; drawLines(ctx, hl, 72, cy + 25 + (ch - 50 - hl.lines.length * hl.lh) / 2, 'left');
    dateRow(d, 44, 1140, Dt.upper(cfg.dateISO), { size: 22 }); byline(d, 380, 1140);
    summary(d, 44, 1176, W - 88, 100, { start: 26, lh: 1.3, min: 17 });
    actionRow(d, qrFor(d), { y: 1274, size: 92, x0: 44, x1: W - 44, btn: { w: 250, h: 54, fill: true, size: 24 } });
    footer(d, 44, 1380, W - 88, 100, { layout: 'two', panel: true, r: 16, bellW: 92, hs: 22, ss: 16, textW: 330, contactX: 560 });
    bottomBar(d, 36);
  };

  /* 7 — Newsflash: photo fills the page, headline sits on the image, ticker strip below it */
  T[7] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    ctx.fillStyle = '#04060f'; ctx.fillRect(0, 0, W, H);
    photoIn(d, img(d), xf(d), 0, 0, W, 1090);
    let g = ctx.createLinearGradient(0, 0, 0, 1090); g.addColorStop(0, 'rgba(0,0,0,.75)'); g.addColorStop(0.16, 'rgba(0,0,0,.05)'); g.addColorStop(0.36, 'rgba(0,0,0,.08)'); g.addColorStop(0.72, 'rgba(0,0,0,.72)'); g.addColorStop(1, 'rgba(4,6,15,.97)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 1090);
    drawLogo(d, 40, 30, 280, 80, 'left'); tagline(d, W - 40, 70, 'right', 21);
    const hl = fitBlock(d, cfg.headline, { w: 920, h: 400, kind: 'head', weight: 800, start: 112, min: 50, lh: 0.94, upper: true, label: 'Headline' });
    const y0 = 990 - hl.lines.length * hl.lh;
    labelTag(d, 40, y0 - 78, cfg.label || defaultLabel(d), { h: 54, size: 30, padX: 28, maxW: 420, slashes: true, color: inkOn(c.primary) });
    ctx.save(); ctx.font = d.font('head', hl.size, 800); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 18; ctx.fillStyle = '#fff'; drawLines(ctx, hl, 40, y0, 'left'); ctx.restore();
    ctx.fillStyle = c.primary; ctx.fillRect(0, 1014, W, 64); ctx.fillStyle = 'rgba(0,0,0,.2)'; for (let i = 0; i < 6; i++) { para(ctx, W - 330 + i * 52, 1014, 22, 64, 18); ctx.fill(); }
    dateRow(d, 40, 1046, Dt.upper(cfg.dateISO), { size: 23, color: inkOn(c.primary), iconColor: inkOn(c.primary) }); byline(d, 420, 1046, inkOn(c.primary) === '#fff' ? '#fff' : '#111', 21);
    ctx.fillStyle = 'rgba(8,14,40,.78)'; rr(ctx, 40, 1104, W - 80, 156, 18); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = c.primary; ctx.fillRect(40, 1120, 6, 124);
    summary(d, 70, 1116, W - 130, 132, { start: 27, lh: 1.3, min: 17, center: true });
    actionRow(d, qrFor(d), { y: 1274, size: 104, x0: 44, x1: W - 44, btn: { w: 250, h: 54, fill: true, size: 24 } });
    footer(d, 44, 1392, W - 88, 94, { layout: 'two', panel: true, r: 14, bellW: 84, hs: 22, ss: 16, textW: 330, contactX: 560 });
    bottomBar(d, 36);
  };

  /* 8 — Statement: slim diagonal photo banner, giant text-first headline (works when the photo is weak) */
  T[8] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    navyBg(d, false);
    const poly = () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 350); ctx.lineTo(0, 440); ctx.closePath(); };
    photoIn(d, img(d), xf(d), 0, 0, W, 440, poly);
    ctx.save(); poly(); ctx.clip(); const g = ctx.createLinearGradient(0, 0, 0, 440); g.addColorStop(0, 'rgba(0,0,0,.72)'); g.addColorStop(0.35, 'rgba(0,0,0,.08)'); g.addColorStop(1, 'rgba(0,0,0,.45)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 440); ctx.restore();
    ctx.strokeStyle = c.primary; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(0, 447); ctx.lineTo(W, 357); ctx.stroke();
    drawLogo(d, 40, 30, 280, 80, 'left'); tagline(d, W - 40, 70, 'right', 21);
    labelTag(d, 50, 478, cfg.label || defaultLabel(d), { h: 52, size: 29, padX: 26, slashes: true, maxW: 420, color: inkOn(c.primary) });
    const hl = fitBlock(d, cfg.headline, { w: 900, h: 470, kind: 'head', weight: 800, start: 132, min: 54, lh: 0.92, upper: true, label: 'Headline' });
    const hy = 566 + Math.max(0, (470 - hl.lines.length * hl.lh) / 2);
    ctx.fillStyle = c.primary; ctx.fillRect(34, hy + 6, 9, hl.lines.length * hl.lh - 12);
    const accent = luminance(c.primary) > 0.25;
    hl.lines.forEach((l, i) => { ctx.fillStyle = accent && i === hl.lines.length - 1 && hl.lines.length > 1 ? c.primary : '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.font = d.font('head', hl.size, 800); ctx.fillText(l, 64, hy + i * hl.lh); });
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(50, 1052, W - 100, 2);
    dateRow(d, 50, 1086, Dt.upper(cfg.dateISO), { size: 22 }); byline(d, 390, 1086);
    summary(d, 50, 1120, W - 100, 118, { start: 27, lh: 1.3, min: 17 });
    actionRow(d, qrFor(d), { y: 1252, size: 104, x0: 50, x1: W - 50, btn: { w: 250, h: 54, fill: true, size: 24 } });
    footer(d, 50, 1378, W - 100, 100, { layout: 'two', panel: true, r: 14, bellW: 90, hs: 22, ss: 16, textW: 330, contactX: 560 });
    bottomBar(d, 38);
  };

  /* 9 — Polaroid: tilted photo print with tape, centred headline */
  T[9] = function (d) {
    const { ctx, W, H, c, b, cfg } = d; checkPhoto(d);
    navyBg(d, true);
    ctx.save(); ctx.strokeStyle = hexA(c.primary, 0.07); ctx.lineWidth = 26; for (let x = -H; x < W + 200; x += 110) { ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + H * 0.55, 0); ctx.stroke(); } ctx.restore();
    drawLogo(d, W / 2, 28, 280, 78, 'center'); tagline(d, W / 2, 128, 'center', 19, 'rgba(255,255,255,.75)');
    const cw = 840, chh = 640, ix = -cw / 2 + 26, iy = -chh / 2 + 26, iw = cw - 52, ih = 508;
    ctx.save(); ctx.translate(W / 2, 480); ctx.rotate(-0.035);
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 38; ctx.shadowOffsetY = 18; ctx.fillStyle = '#fbfaf6'; rr(ctx, -cw / 2, -chh / 2, cw, chh, 10); ctx.fill(); ctx.shadowColor = 'transparent';
    photoIn(d, img(d), xf(d), ix, iy, iw, ih);
    ctx.fillStyle = '#1b1f2a'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.font = d.font('head', 34, 800, true); ctx.fillText(fitOne(d, String(cfg.label || defaultLabel(d)).toUpperCase(), 470, 'head', 800, 34, 18, true), ix + 6, iy + ih + 52);
    ctx.fillStyle = '#5d6477'; ctx.textAlign = 'right'; ctx.font = d.font('body', 22, 700); ctx.fillText(Dt.upper(cfg.dateISO), ix + iw - 6, iy + ih + 52);
    ctx.fillStyle = hexA(c.primary, 0.9); ctx.fillRect(ix, iy + ih + 82, 120, 5);
    [[-cw / 2 + 40, -chh / 2 - 14, -0.5], [cw / 2 - 150, -chh / 2 - 14, 0.45]].forEach(([tx, ty, r]) => { ctx.save(); ctx.translate(tx + 55, ty + 20); ctx.rotate(r); ctx.fillStyle = 'rgba(235,225,180,.82)'; ctx.fillRect(-55, -20, 110, 40); ctx.restore(); });
    ctx.restore();
    const hl = fitBlock(d, cfg.headline, { w: 900, h: 250, kind: 'head', weight: 800, start: 92, min: 44, lh: 0.98, upper: true, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, W / 2, 838 + (250 - hl.lines.length * hl.lh) / 2, 'center');
    ctx.fillStyle = c.primary; ctx.fillRect(W / 2 - 60, 1100, 120, 5);
    byline(d, W / 2, 1128, 'rgba(255,255,255,.82)', 20, 'center');
    summary(d, W / 2, 1148, W - 140, 92, { start: 25, lh: 1.3, align: 'center', color: 'rgba(255,255,255,.9)', min: 17 });
    actionRow(d, qrFor(d), { y: 1254, size: 96, center: true, btn: { w: 250, h: 54, fill: true, size: 23, r: 27 } });
    footer(d, 60, 1372, W - 120, 104, { layout: 'two', panel: true, r: 22, bellW: 100, hs: 22, ss: 16, textW: 330, contactX: 560 });
    bottomBar(d, 44);
  };
})();
