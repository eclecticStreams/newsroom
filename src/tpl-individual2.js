/* Individual news graphic templates 10-19 (added in 1.8.1) — 1024 × 1536. Ten more distinct layouts, three of them on light paper. All read brand colours, logo, contacts and footer from Brand Settings. */
(function () {
  const T = TEMPLATES.individual;
  const img = d => d.imgs[0], xf = d => d.cfg.photo || {};
  const checkPhoto = d => { if (!img(d)) d.warn('No photo yet — a placeholder is shown. Upload a photo for the final graphic.'); };
  const inkOn = col => luminance(col) > 0.62 ? '#111' : '#fff';
  const qrFor = d => d.cfg.url || d.b.qrDefault;
  const label = d => String(d.cfg.label || defaultLabel(d));
  function tagline(d, x, y, align, size, col) {
    const { ctx, b } = d; ctx.save(); ctx.fillStyle = col || '#fff'; ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.fillText(fitOne(d, String(b.tagline || '').toUpperCase(), 420, 'body', 600, size || 22, 12), x, y); ctx.restore();
  }
  function byline(d, x, y, col, size, align) {
    const c = d.cfg; if (!c.showByline || !c.byline) return; const { ctx } = d; ctx.save(); ctx.fillStyle = col || 'rgba(255,255,255,.8)'; ctx.font = d.font('body', size || 20, 600, true); ctx.textBaseline = 'middle'; ctx.textAlign = align || 'left'; ctx.fillText('By ' + c.byline, x, y); ctx.restore();
  }
  function summary(d, x, y, w, h, o) {
    o = o || {}; const fit = fitBlock(d, d.cfg.summary, { w, h, kind: o.kind || 'body', weight: o.weight || 400, start: o.start || 27, min: o.min || 17, lh: o.lh || 1.3, label: 'Summary', italic: o.italic });
    d.ctx.fillStyle = o.color || 'rgba(255,255,255,.94)'; return drawLines(d.ctx, fit, x, y, o.align || 'left');
  }
  /* Everything below the main art: optional date row, summary, Read-more + QR, footer, bottom bar. */
  function tail(d, o) {
    const { ctx, W, c } = d, x = o.x == null ? 44 : o.x, w = o.w || W - 88, ink = o.ink || '#fff', light = !!o.light;
    if (o.date) { dateRow(d, o.date[0], o.date[1], o.dateText || Dt.upper(d.cfg.dateISO), { size: 22, color: ink, iconColor: c.primary }); byline(d, o.date[0] + (o.bx || 340), o.date[1], light ? ink : undefined, 21); }
    summary(d, o.center ? x + w / 2 : x, o.sumY, w, 1258 - o.sumY, Object.assign({ start: 27 }, o.sum, { color: ink === '#fff' ? undefined : ink, align: o.center ? 'center' : 'left' }));
    const btn = { w: 250, h: 54, fill: true, size: 24, r: o.btnR == null ? 12 : o.btnR };
    if (o.center) actionRow(d, qrFor(d), { y: 1270, size: 96, center: true, btn });
    else actionRow(d, qrFor(d), { y: 1270, size: 96, x0: x, x1: x + w, btn, cap: light ? ink : undefined });
    footer(d, 44, 1388, W - 88, 92, { layout: 'two', panel: true, r: 14, bellW: 84, hs: 22, ss: 16, textW: 330, contactX: 560, panelFill: light ? c.background : undefined });
    bottomBar(d, 36);
  }

  /* 10 — Broadsheet Column: cream paper, centred masthead band, serif headline, ruled like a print page */
  T[10] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d);
    ctx.fillStyle = '#f3eee2'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = shade(c.background, -0.1); ctx.fillRect(0, 0, W, 138); drawLogo(d, W / 2, 26, 330, 84, 'center');
    ctx.fillStyle = c.primary; ctx.fillRect(0, 138, W, 6);
    ctx.font = d.font('body', 19, 600); tagline(d, W / 2, 176, 'center', 19, '#5b5546');
    ctx.fillStyle = '#14110c'; ctx.fillRect(60, 200, W - 120, 3); ctx.fillRect(60, 208, W - 120, 1);
    ctx.fillStyle = shade(c.primary, -0.25); ctx.font = d.font('body', 22, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(fitOne(d, label(d).toUpperCase(), 800, 'body', 800, 22, 12), W / 2, 238);
    const hl = fitBlock(d, cfg.headline, { w: 904, h: 270, kind: 'serif', weight: 800, start: 84, min: 38, lh: 1.08, label: 'Headline' });
    ctx.fillStyle = '#14110c'; drawLines(ctx, hl, W / 2, 262 + (270 - hl.lines.length * hl.lh) / 2, 'center');
    ctx.fillStyle = '#14110c'; ctx.fillRect(60, 548, W - 120, 2);
    dateRow(d, 60, 582, Dt.long(cfg.dateISO), { size: 21, color: '#3a3426' }); byline(d, 620, 582, '#3a3426', 21);
    photoIn(d, img(d), xf(d), 60, 614, 904, 430); ctx.strokeStyle = '#14110c'; ctx.lineWidth = 2; ctx.strokeRect(60, 614, 904, 430);
    tail(d, { x: 60, w: 904, sumY: 1068, ink: '#2a2519', light: true, btnR: 4, sum: { kind: 'serif', lh: 1.34 } });
  };

  /* 11 — Bold Block: brand-colour slab with a huge headline, photo card cutting across its edge */
  T[11] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d); navyBg(d, false);
    const ink = inkOn(c.primary);
    ctx.save(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 610); ctx.lineTo(0, 690); ctx.closePath(); ctx.fillStyle = c.primary; ctx.fill(); ctx.clip();
    ctx.strokeStyle = 'rgba(0,0,0,.07)'; ctx.lineWidth = 26; for (let x = -700; x < W + 100; x += 90) { ctx.beginPath(); ctx.moveTo(x, 700); ctx.lineTo(x + 700, 0); ctx.stroke(); } ctx.restore();
    ctx.fillStyle = hexA(c.background, 0.96); rr(ctx, 30, 26, 350, 92, 16); ctx.fill(); drawLogo(d, 48, 34, 314, 76, 'left');
    ctx.fillStyle = ink; ctx.font = d.font('body', 24, 800); ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(fitOne(d, label(d).toUpperCase(), 560, 'body', 800, 24, 13), W - 44, 72);
    const hl = fitBlock(d, cfg.headline, { w: 930, h: 410, kind: 'head', weight: 800, start: 128, min: 52, lh: 0.92, upper: true, label: 'Headline' });
    ctx.fillStyle = ink; drawLines(ctx, hl, 44, 150 + (410 - hl.lines.length * hl.lh) / 2, 'left');
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 34; ctx.shadowOffsetY = 14; ctx.fillStyle = '#000'; rr(ctx, 40, 650, 944, 440, 26); ctx.fill(); ctx.restore();
    photoIn(d, img(d), xf(d), 40, 650, 944, 440, () => rr(ctx, 40, 650, 944, 440, 26)); ctx.strokeStyle = c.background; ctx.lineWidth = 8; rr(ctx, 40, 650, 944, 440, 26); ctx.stroke();
    tail(d, { date: [44, 1120], sumY: 1156, sum: { min: 17 } });
  };

  /* 12 — Sidebar: tall brand-colour spine with the label set vertically, content in one column beside it */
  T[12] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d); navyBg(d, true);
    const sw = 150, ink = inkOn(c.primary);
    ctx.fillStyle = c.primary; ctx.fillRect(0, 0, sw, 1370); ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(sw - 10, 0, 10, 1370);
    ctx.save(); ctx.translate(sw / 2 - 6, 690); ctx.rotate(-Math.PI / 2); ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = d.font('head', 70, 800, true); ctx.fillText(fitOne(d, label(d).toUpperCase(), 1100, 'head', 800, 70, 28, true), 0, 0); ctx.restore();
    drawLogo(d, sw + 40, 30, 320, 80, 'left'); tagline(d, W - 40, 70, 'right', 20, 'rgba(255,255,255,.8)');
    photoIn(d, img(d), xf(d), 190, 140, 794, 520, () => rr(ctx, 190, 140, 794, 520, 20)); ctx.strokeStyle = c.primary; ctx.lineWidth = 4; rr(ctx, 190, 140, 794, 520, 20); ctx.stroke();
    const hl = fitBlock(d, cfg.headline, { w: 794, h: 300, kind: 'head', weight: 800, start: 98, min: 44, lh: 0.96, upper: true, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, 190, 690 + (300 - hl.lines.length * hl.lh) / 2, 'left');
    tail(d, { x: 190, w: 794, date: [190, 1018], bx: 300, sumY: 1056 });
  };

  /* 13 — Quote Card: round portrait, big quote mark, serif italic headline — for statements and reactions */
  T[13] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d); navyBg(d, true);
    drawLogo(d, W / 2, 26, 300, 80, 'center'); tagline(d, W / 2, 124, 'center', 19, 'rgba(255,255,255,.75)');
    const cx = W / 2, cy = 396, r = 190;
    ctx.save(); ctx.shadowColor = hexA(c.primary, 0.55); ctx.shadowBlur = 40; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); ctx.restore();
    photoIn(d, img(d), xf(d), cx - r, cy - r, 2 * r, 2 * r, () => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); });
    ctx.strokeStyle = c.primary; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(cx, cy, r + 10, 0, 7); ctx.stroke(); ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, r + 32, 0, 7); ctx.stroke();
    ctx.fillStyle = c.primary; ctx.font = d.serif(190, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText('“', cx, 770);
    const hl = fitBlock(d, cfg.headline, { w: 860, h: 280, kind: 'serif', weight: 700, italic: true, start: 70, min: 34, lh: 1.14, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, cx, 742 + (280 - hl.lines.length * hl.lh) / 2, 'center');
    ctx.fillStyle = c.primary; ctx.font = d.font('body', 23, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('— ' + fitOne(d, label(d).toUpperCase(), 700, 'body', 800, 23, 13), cx, 1052);
    ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = d.font('body', 21, 700); ctx.fillText(Dt.long(cfg.dateISO), cx, 1088); byline(d, cx, 1118, 'rgba(255,255,255,.8)', 20, 'center');
    tail(d, { center: true, x: 80, w: W - 160, sumY: 1144, sum: { start: 25, min: 16 } });
  };

  /* 14 — Photo Frame: cream border, big framed photo, white headline card overlapping its foot */
  T[14] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d);
    ctx.fillStyle = '#f4f2ec'; ctx.fillRect(0, 0, W, H);
    photoIn(d, img(d), xf(d), 36, 36, 952, 900, () => rr(ctx, 36, 36, 952, 900, 10));
    ctx.fillStyle = hexA(c.background, 0.94); rr(ctx, 64, 64, 330, 86, 14); ctx.fill(); drawLogo(d, 80, 70, 300, 74, 'left');
    labelTag(d, 64, 170, label(d), { h: 48, size: 26, padX: 26, maxW: 420, color: inkOn(c.primary) });
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12; ctx.fillStyle = '#fff'; rr(ctx, 84, 760, 856, 340, 6); ctx.fill(); ctx.restore();
    ctx.fillStyle = c.primary; ctx.fillRect(84, 760, 856, 10);
    const hl = fitBlock(d, cfg.headline, { w: 792, h: 270, kind: 'head', weight: 800, start: 92, min: 42, lh: 0.96, upper: true, label: 'Headline' });
    ctx.fillStyle = '#101522'; drawLines(ctx, hl, 116, 782 + (302 - hl.lines.length * hl.lh) / 2, 'left');
    tail(d, { x: 60, w: 904, date: [60, 1134], bx: 330, sumY: 1168, ink: '#2a2f3d', light: true, sum: { min: 17 } });
  };

  /* 15 — Clean White: photo first with soft corners, dark sans headline, lots of air */
  T[15] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = c.background; ctx.fillRect(0, 0, W, 112); drawLogo(d, 40, 18, 300, 76, 'left'); tagline(d, W - 40, 56, 'right', 19, 'rgba(255,255,255,.8)');
    ctx.fillStyle = c.primary; ctx.fillRect(0, 112, W, 6);
    photoIn(d, img(d), xf(d), 40, 150, 944, 520, () => rr(ctx, 40, 150, 944, 520, 36));
    labelTag(d, 72, 644, label(d), { h: 52, size: 28, padX: 28, maxW: 420, color: inkOn(c.primary) });
    const hl = fitBlock(d, cfg.headline, { w: 944, h: 320, kind: 'head', weight: 800, start: 104, min: 46, lh: 0.95, upper: true, label: 'Headline' });
    ctx.fillStyle = '#0d1324'; drawLines(ctx, hl, 40, 716 + (320 - hl.lines.length * hl.lh) / 2, 'left');
    ctx.fillStyle = c.primary; ctx.fillRect(40, 1048, 120, 8);
    tail(d, { x: 40, w: 944, date: [40, 1088], bx: 320, sumY: 1122, ink: '#2b3142', light: true, sum: { min: 17 } });
  };

  /* 16 — Roundel: circular photo with a halo ring, everything centred */
  T[16] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d); navyBg(d, true);
    drawLogo(d, W / 2, 26, 300, 80, 'center'); tagline(d, W / 2, 124, 'center', 19, 'rgba(255,255,255,.75)');
    const cx = W / 2, cy = 500, r = 280;
    const halo = ctx.createRadialGradient(cx, cy, r, cx, cy, r + 120); halo.addColorStop(0, hexA(c.primary, 0.35)); halo.addColorStop(1, hexA(c.primary, 0)); ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, r + 120, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, r + 44, 0, 7); ctx.stroke();
    photoIn(d, img(d), xf(d), cx - r, cy - r, 2 * r, 2 * r, () => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); });
    ctx.strokeStyle = c.primary; ctx.lineWidth = 12; ctx.beginPath(); ctx.arc(cx, cy, r + 6, 0, 7); ctx.stroke();
    const t = fitOne(d, label(d).toUpperCase(), 520, 'head', 800, 30, 18, true); ctx.font = d.font('head', 30, 800, true);
    const tw = ctx.measureText(t).width + 76; labelTag(d, cx - tw / 2 - 8, 756, label(d), { h: 54, size: 30, padX: 38, maxW: 520, color: inkOn(c.primary) });
    const hl = fitBlock(d, cfg.headline, { w: 900, h: 250, kind: 'head', weight: 800, start: 94, min: 44, lh: 0.97, upper: true, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, cx, 836 + (250 - hl.lines.length * hl.lh) / 2, 'center');
    ctx.fillStyle = 'rgba(255,255,255,.82)'; ctx.font = d.font('body', 22, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(Dt.upper(cfg.dateISO), cx, 1108); byline(d, cx, 1138, 'rgba(255,255,255,.8)', 20, 'center');
    tail(d, { center: true, x: 80, w: W - 160, sumY: 1160, sum: { start: 25, min: 16 }, btnR: 27 });
  };

  /* 17 — Cover Story: the whole page is the photo, big masthead on top, serif headline at the bottom */
  T[17] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d);
    ctx.fillStyle = '#04060f'; ctx.fillRect(0, 0, W, H);
    photoIn(d, img(d), xf(d), 0, 0, W, H);
    let g = ctx.createLinearGradient(0, 0, 0, 320); g.addColorStop(0, 'rgba(0,0,0,.82)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 320);
    g = ctx.createLinearGradient(0, 470, 0, H); g.addColorStop(0, 'rgba(4,6,15,0)'); g.addColorStop(0.5, 'rgba(4,6,15,.82)'); g.addColorStop(1, 'rgba(4,6,15,.97)'); ctx.fillStyle = g; ctx.fillRect(0, 470, W, H - 470);
    drawLogo(d, W / 2, 34, 520, 124, 'center');
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(60, 186, W - 120, 2);
    ctx.fillStyle = '#fff'; ctx.font = d.font('body', 21, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(fitOne(d, label(d).toUpperCase().split('').join(' ').replace(/ {2,}/g, '   '), 880, 'body', 700, 21, 12), W / 2, 214);
    const hl = fitBlock(d, cfg.headline, { w: 904, h: 400, kind: 'serif', weight: 800, start: 100, min: 44, lh: 1.04, label: 'Headline' });
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 20; ctx.fillStyle = '#fff'; drawLines(ctx, hl, 60, 990 - hl.lines.length * hl.lh, 'left'); ctx.restore();
    ctx.fillStyle = c.primary; ctx.fillRect(60, 1008, 120, 6);
    tail(d, { x: 60, w: W - 120, date: [60, 1046], bx: 340, sumY: 1086, sum: { kind: 'serif', start: 27, min: 17, lh: 1.32 } });
  };

  /* 18 — Dispatch: black-and-white photo on a brand-colour offset block, stamp label, dotted paper */
  T[18] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d); navyBg(d, false);
    ctx.fillStyle = 'rgba(255,255,255,.06)'; for (let y = 20; y < H; y += 36) for (let x = 20; x < W; x += 36) ctx.fillRect(x, y, 3, 3);
    drawLogo(d, 40, 28, 300, 80, 'left'); tagline(d, W - 40, 68, 'right', 20, 'rgba(255,255,255,.75)');
    ctx.save(); ctx.translate(W - 280, 176); ctx.rotate(-0.07); const st = fitOne(d, label(d).toUpperCase(), 400, 'head', 800, 40, 20, true);
    ctx.font = d.font('head', 40, 800, true); const sw = ctx.measureText(st).width + 56; ctx.strokeStyle = c.primary; ctx.lineWidth = 6; rr(ctx, -sw / 2, -40, sw, 80, 8); ctx.stroke();
    ctx.fillStyle = c.primary; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(st, 0, 2); ctx.restore();
    ctx.fillStyle = c.primary; ctx.fillRect(80, 306, 880, 460);
    ctx.save(); ctx.filter = 'grayscale(1) contrast(1.06)'; photoIn(d, img(d), xf(d), 60, 286, 880, 460); ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = d.font('body', 20, 700); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('FILED  ·  ' + Dt.upper(cfg.dateISO), 60, 786);
    const hl = fitBlock(d, cfg.headline, { w: 904, h: 240, kind: 'head', weight: 800, start: 90, min: 42, lh: 0.97, upper: true, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, 60, 812 + (240 - hl.lines.length * hl.lh) / 2, 'left');
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 2; ctx.setLineDash([14, 10]); ctx.beginPath(); ctx.moveTo(60, 1072); ctx.lineTo(W - 60, 1072); ctx.stroke(); ctx.restore();
    byline(d, 60, 1098, 'rgba(255,255,255,.85)', 21);
    tail(d, { x: 60, w: W - 120, sumY: d.cfg.showByline && d.cfg.byline ? 1124 : 1096, sum: { min: 17 } });
  };

  /* 19 — Daily Date: oversized day number, month and weekday beside it — made for daily briefs and "today" stories */
  T[19] = function (d) {
    const { ctx, W, H, c, cfg } = d; checkPhoto(d); navyBg(d, false);
    let dt = new Date(String(cfg.dateISO || '') + 'T12:00:00Z'); if (isNaN(dt)) dt = new Date();
    const part = o => dt.toLocaleDateString('en-GB', Object.assign({ timeZone: 'UTC' }, o));
    drawLogo(d, 40, 26, 290, 78, 'left'); tagline(d, W - 40, 64, 'right', 20, 'rgba(255,255,255,.75)');
    ctx.fillStyle = c.primary; ctx.font = d.font('head', 300, 800); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(String(dt.getUTCDate()), 36, 380);
    const nx = 36 + ctx.measureText(String(dt.getUTCDate())).width + 30;
    ctx.fillStyle = '#fff'; ctx.font = d.font('head', 74, 800); ctx.fillText(part({ month: 'long' }).toUpperCase(), nx, 240);
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = d.font('head', 48, 700); ctx.fillText(part({ year: 'numeric' }), nx, 296);
    ctx.fillStyle = c.primary; ctx.fillRect(nx, 322, 90, 6); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = d.font('body', 28, 700); ctx.fillText(part({ weekday: 'long' }).toUpperCase(), nx, 372);
    labelTag(d, 40, 416, label(d), { h: 50, size: 28, padX: 26, slashes: true, maxW: 420, color: inkOn(c.primary) });
    const hl = fitBlock(d, cfg.headline, { w: 944, h: 300, kind: 'head', weight: 800, start: 100, min: 46, lh: 0.95, upper: true, label: 'Headline' });
    ctx.fillStyle = '#fff'; drawLines(ctx, hl, 40, 490 + (300 - hl.lines.length * hl.lh) / 2, 'left');
    photoIn(d, img(d), xf(d), 40, 820, 944, 270, () => rr(ctx, 40, 820, 944, 270, 18)); ctx.strokeStyle = c.primary; ctx.lineWidth = 4; rr(ctx, 40, 820, 944, 270, 18); ctx.stroke();
    byline(d, 40, 1116, 'rgba(255,255,255,.85)', 21);
    tail(d, { sumY: d.cfg.showByline && d.cfg.byline ? 1140 : 1112, sum: { min: 17 } });
  };
})();
