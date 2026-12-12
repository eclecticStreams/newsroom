/* Morning Pulse bulletin templates — 1149 × 1369. Slot 0 = lead story, slots 1-3 = supporting. */
(function () {
  const T = TEMPLATES.pulse;
  const slot = (d, i) => d.cfg.slots[i] ? { s: d.cfg.slots[i], img: d.imgs[i], xf: (d.cfg.slots[i].photo || {}) } : null;
  const supports = d => [1, 2, 3].map(i => slot(d, i)).filter(Boolean);
  function tagline(d, x, y, align, size, col) {
    const { ctx, b } = d; ctx.save(); ctx.fillStyle = col || '#fff'; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.font = d.font('body', size || 24, 600);
    ctx.fillText(fitOne(d, String(b.tagline || '').toUpperCase(), 440, 'body', 600, size || 24, 12), x, y); ctx.restore();
  }
  function dateBlock(d, x, y, o) {
    o = o || {}; const { ctx, c } = d, iso = d.cfg.dateISO; ctx.save();
    Icon.calendar(ctx, x, y - 14, o.icon || 28, o.iconColor || c.primary);
    ctx.fillStyle = o.color || '#fff'; ctx.font = d.font('body', o.size || 20, 700); ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(Dt.long(iso), x + (o.icon || 28) + 12, y);
    Icon.clock(ctx, x + (o.icon || 28) / 2, y + 48, (o.icon || 28) * 0.5, o.iconColor || c.primary);
    ctx.font = d.font('body', (o.size || 20) + 4, 700); ctx.fillText(Dt.weekday(iso), x + (o.icon || 28) + 12, y + 48); ctx.restore();
  }
  function masthead(d, x, y, w, size, o) {
    o = o || {}; const { ctx, c, b } = d; const words = String(b.mastheadText || 'THE MORNING PULSE').toUpperCase().split(/\s+/).filter(Boolean);
    const top = words.length > 2 ? words.slice(0, -1).join(' ') : words[0], bot = words.length > 1 ? (words.length > 2 ? words[words.length - 1] : words[1]) : '';
    const h = size * 1.15; ctx.save(); ctx.font = d.font('body', size, 800, true);
    let t = top; while (ctx.measureText(t).width > w - 60 && size > 30) { size -= 2; ctx.font = d.font('body', size, 800, true); }
    const tw = ctx.measureText(t).width, bw = Math.min(w, tw + 70);
    const g = ctx.createLinearGradient(x, y, x + bw, y); g.addColorStop(0, c.primary); g.addColorStop(1, shade(c.primary, -0.45)); ctx.fillStyle = g; para(ctx, x, y, bw, h, h * 0.16); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(t, x + 18 + h * 0.08, y + h / 2 + size * 0.03);
    if (bot) { ctx.fillStyle = o.botColor || '#fff'; ctx.fillText(bot, x + 18, y + h + size * 0.58); }
    ctx.restore(); return { h: h + (bot ? size * 1.0 : 0) };
  }
  function supHeadline(d, text, x, y, w, h, o) {
    o = o || {}; const f = fitBlock(d, text, { w, h, kind: o.kind || 'body', weight: o.weight || 800, start: o.start || 25, min: o.min || 14, lh: o.lh || 1.12, upper: o.upper !== false, label: 'Supporting headline' });
    d.ctx.fillStyle = o.color || '#fff'; return drawLines(d.ctx, f, x, y, o.align || 'left');
  }
  function leadHeadline(d, text, x, y, w, h, o) {
    o = o || {}; const f = fitBlock(d, text, { w, h, kind: o.kind || 'body', weight: o.weight || 700, start: o.start || 80, min: o.min || 34, lh: o.lh || 1.04, upper: o.upper !== false, label: 'Lead headline' });
    d.ctx.fillStyle = o.color || '#fff'; const ey = drawLines(d.ctx, f, x, y + (o.center ? Math.max(0, (h - f.lines.length * f.lh) / 2) : 0), o.align || 'left'); return { f, ey };
  }
  function noLead(d, x, y, w, h) {
    const { ctx } = d; ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.setLineDash([10, 8]); ctx.lineWidth = 3; rr(ctx, x, y, w, h, 16); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = d.font('body', 26, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('Select a lead story', x + w / 2, y + h / 2); ctx.restore(); d.warn('No lead story selected.');
  }
  function checkPhotos(d) { d.cfg.slots.forEach((s, i) => { if (s && !d.imgs[i]) d.warn(`${i ? 'Supporting story ' + i : 'The lead story'} has no photo — a placeholder is shown.`); }); }
  function leadLabel(d, x, y, h, size) { return labelTag(d, x, y, d.b.pulseLeadLabel || 'PULSE UPDATE', { h: h || 44, size: size || 24, padX: 22, color: '#fff' }); }
  function supLabel(d, x, y, size, col) { const { ctx, c } = d; ctx.save(); ctx.fillStyle = col || c.primary; ctx.font = d.font('body', size || 22, 800); ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillText(d.b.pulseSubLabel || 'Update', x, y); ctx.restore(); }
  function pulseFooter(d, y, h, o) { footer(d, 42, y, d.W - 84, h, Object.assign({ layout: 'two', panel: true, r: 18, bellW: h * 0.96, hs: 26, ss: 19, italicSub: true, textW: 400, followTitle: true, contactX: 640 }, o || {})); }

  /* 0 — Classic (matches reference) */
  T[0] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); navyBg(d, true);
    const bg = ctx.createRadialGradient(W, 250, 10, W, 250, 260); bg.addColorStop(0, hexA('#ff2a2a', 0.0)); ctx.fillStyle = bg; radar(ctx, W + 10, 215, 25, 190, 9, '#ff3b3b');
    drawLogo(d, 38, 28, 320, 90, 'left'); tagline(d, W - 40, 66, 'right', 24);
    masthead(d, 40, 128, 700, 104); dateBlock(d, 845, 180);
    const L = slot(d, 0), ly = 352;
    ctx.save(); rr(ctx, 22, ly, W - 62, 534, 28); ctx.fillStyle = 'rgba(12,24,90,.55)'; ctx.fill(); ctx.restore();
    if (!L) noLead(d, 40, ly + 36, 560, 500); else {
      photoIn(d, L.img, L.xf, 22, 386, 578, 550); leadLabel(d, 798, 338);
      const { ey } = leadHeadline(d, L.s.headline, 622, 392, 486, 430, { start: 74, min: 34 });
      readMore(d, 805, 836, 208, 48, { size: 19, lw: 2.5 }); labelTag(d, 42, 910, d.b.moreUpdatesLabel || 'MORE UPDATES', { h: 44, size: 24, padX: 24 });
    }
    const S = supports(d);
    if (S.length) {
      ctx.save(); rr(ctx, 40, 944, W - 80, 198, 22); ctx.fillStyle = 'rgba(10,22,90,.6)'; ctx.fill(); ctx.strokeStyle = 'rgba(120,140,220,.35)'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
      const cw = (W - 80) / S.length;
      S.forEach((s, i) => {
        const x = 40 + i * cw; if (i) { ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(x, 962, 2, 162); }
        photoIn(d, s.img, s.xf, x + 2, 966, 165, 152); supLabel(d, x + 176, 962); supHeadline(d, s.s.headline, x + 176, 992, cw - 190, 140, { start: 21, min: 13 });
      });
    }
    if (b.showFooter) pulseFooter(d, 1175, 118); bottomBar(d, 63);
  };

  /* 1 — Breaking Redline */
  T[1] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); ctx.fillStyle = '#04060f'; ctx.fillRect(0, 0, W, H);
    drawLogo(d, 38, 24, 300, 84, 'left'); tagline(d, W - 40, 62, 'right', 22);
    ctx.fillStyle = c.primary; ctx.fillRect(0, 124, W, 126); ctx.fillStyle = 'rgba(0,0,0,.2)'; for (let i = 0; i < 8; i++) { para(ctx, 640 + i * 60, 124, 26, 126, 26); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.font = d.font('head', 100, 800, true); ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(fitOne(d, String(b.mastheadText || 'THE MORNING PULSE').toUpperCase(), 620, 'head', 800, 100, 40, true), 40, 190);
    ctx.fillStyle = '#04060f'; rr(ctx, 840, 148, 270, 80, 6); ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = d.font('body', 21, 700); ctx.textAlign = 'center'; ctx.fillText(Dt.long(d.cfg.dateISO), 975, 175); ctx.fillStyle = c.primary; ctx.font = d.font('head', 34, 800, true); ctx.fillText(Dt.weekday(d.cfg.dateISO).toUpperCase(), 975, 206);
    const L = slot(d, 0);
    if (!L) noLead(d, 40, 280, W - 80, 470); else {
      photoIn(d, L.img, L.xf, 0, 250, W, 500); const g = ctx.createLinearGradient(0, 250, 0, 750); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.35, 'rgba(0,0,0,.1)'); g.addColorStop(1, 'rgba(0,0,0,.92)'); ctx.fillStyle = g; ctx.fillRect(0, 250, W, 500);
      leadLabel(d, 40, 272, 48, 26);
      const hh = 250; const f = fitBlock(d, L.s.headline, { w: 800, h: hh, kind: 'head', weight: 800, start: 88, min: 40, lh: 0.98, upper: true, label: 'Lead headline' });
      ctx.fillStyle = '#fff'; drawLines(ctx, f, 40, 736 - f.lines.length * f.lh, 'left'); readMore(d, W - 40 - 220, 676, 220, 54, { fill: true, size: 22 });
    }
    ctx.fillStyle = c.primary; ctx.fillRect(0, 750, W, 8);
    const S = supports(d); const gap = 22, n = Math.max(S.length, 1), cw = (W - 80 - gap * (n - 1)) / n;
    S.forEach((s, i) => {
      const x = 40 + i * (cw + gap), y = 786; photoIn(d, s.img, s.xf, x, y, cw, 210); ctx.fillStyle = c.primary; ctx.fillRect(x, y, cw, 6); ctx.fillStyle = '#04060f'; ctx.fillRect(x, y + 6, 54, 44); ctx.fillStyle = '#fff'; ctx.font = d.font('head', 36, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 2).padStart(2, '0'), x + 27, y + 30);
      supHeadline(d, s.s.headline, x, y + 226, cw, 110, { start: 24, min: 14, kind: 'head', weight: 800, lh: 1.05 });
    });
    if (b.showFooter) pulseFooter(d, 1160, 128); bottomBar(d, 40);
  };

  /* 2 — Editorial Prime */
  T[2] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); navyBg(d, false);
    drawLogo(d, 40, 24, 270, 76, 'left'); tagline(d, W - 40, 60, 'right', 20, 'rgba(255,255,255,.85)');
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(40, 118, W - 80, 3); ctx.fillRect(40, 126, W - 80, 1);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = d.font('serif', 96, 800, true);
    ctx.fillText(fitOne(d, String(b.mastheadText || 'The Morning Pulse').toLowerCase().replace(/\b\w/g, m => m.toUpperCase()), W - 120, 'serif', 800, 96, 40, true), W / 2, 196);
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(40, 260, W - 80, 1); ctx.fillRect(40, 268, W - 80, 3);
    ctx.fillStyle = c.primary; ctx.font = d.font('body', 22, 800); ctx.fillText(`${Dt.weekday(d.cfg.dateISO).toUpperCase()}  ·  ${Dt.long(d.cfg.dateISO).toUpperCase()}`, W / 2, 298);
    const L = slot(d, 0), y0 = 332;
    if (!L) noLead(d, 40, y0, W - 80, 470); else {
      photoIn(d, L.img, L.xf, 40, y0, 560, 480); ctx.strokeStyle = c.primary; ctx.lineWidth = 5; ctx.strokeRect(28, y0 + 12, 560, 480); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(40, y0, 560, 480);
      ctx.fillStyle = c.primary; ctx.font = d.font('body', 20, 800); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText((b.pulseLeadLabel || 'PULSE UPDATE').toUpperCase().split('').join(' '), 636, y0);
      leadHeadline(d, L.s.headline, 636, y0 + 40, 473, 330, { kind: 'serif', weight: 800, start: 62, min: 30, lh: 1.1, upper: false });
      readMore(d, 636, y0 + 410, 220, 52, { fill: true, size: 22, r: 4 });
    }
    ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.fillRect(40, 842, W - 80, 2);
    const S = supports(d), n = Math.max(S.length, 1), cw = (W - 80) / n;
    S.forEach((s, i) => {
      const x = 40 + i * cw, pad = i ? 22 : 0, ww = cw - (i ? 22 : 0) - (i < S.length - 1 ? 22 : 0);
      if (i) { ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(x, 862, 1.5, 250); }
      photoIn(d, s.img, s.xf, x + pad, 862, ww, 130); supLabel(d, x + pad, 1000, 19);
      supHeadline(d, s.s.headline, x + pad, 1026, ww, 90, { kind: 'serif', weight: 800, upper: false, start: 22, min: 14, lh: 1.12 });
    });
    if (b.showFooter) pulseFooter(d, 1160, 128, { r: 6 }); bottomBar(d, 40);
  };

  /* 3 — Global Desk */
  T[3] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); navyBg(d, true); worldDots(ctx, 20, 20, 1109, '#5b86ff', 0.25, 13); radar(ctx, W / 2, 300, 280, 640, 7, '#5b86ff');
    drawLogo(d, 38, 24, 280, 80, 'left'); tagline(d, W - 40, 60, 'right', 21, 'rgba(255,255,255,.85)');
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = d.font('head', 100, 800);
    ctx.fillText(fitOne(d, String(b.mastheadText || 'THE MORNING PULSE').toUpperCase(), W - 100, 'head', 800, 100, 40), W / 2, 176);
    ctx.fillStyle = c.primary; ctx.fillRect(W / 2 - 70, 232, 140, 5);
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.font = d.font('body', 24, 700); ctx.fillText(`${Dt.weekday(d.cfg.dateISO)}  |  ${Dt.long(d.cfg.dateISO)}`, W / 2, 268);
    const L = slot(d, 0), px = 50, py = 304, pw = W - 100, ph = 340;
    if (!L) noLead(d, px, py, pw, ph); else {
      ctx.save(); ctx.shadowColor = hexA(c.primary, .55); ctx.shadowBlur = 34; ctx.fillStyle = '#000'; rr(ctx, px, py, pw, ph, 34); ctx.fill(); ctx.restore();
      photoIn(d, L.img, L.xf, px, py, pw, ph, () => rr(ctx, px, py, pw, ph, 34)); ctx.strokeStyle = c.primary; ctx.lineWidth = 5; rr(ctx, px, py, pw, ph, 34); ctx.stroke();
      leadLabel(d, px + 26, py + 24, 44, 24);
      leadHeadline(d, L.s.headline, W / 2, py + ph + 22, pw - 40, 124, { kind: 'head', weight: 800, start: 66, min: 32, lh: 1, align: 'center', center: true });
      readMore(d, W / 2 - 110, py + ph + 152, 220, 46, { fill: true, size: 21, r: 24 });
    }
    const S = supports(d), n = Math.max(S.length, 1), cw = (W - 100) / n;
    S.forEach((s, i) => {
      const cx = 50 + cw * i + cw / 2, cy = 940, r = 60;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r + 6, 0, 7); ctx.fillStyle = c.primary; ctx.fill(); ctx.restore();
      photoIn(d, s.img, s.xf, cx - r, cy - r, r * 2, r * 2, () => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); });
      supHeadline(d, s.s.headline, cx, 1020, cw - 40, 112, { kind: 'head', start: 25, min: 14, lh: 1.08, align: 'center', weight: 700 });
    });
    if (b.showFooter) pulseFooter(d, 1152, 136, { r: 22 }); bottomBar(d, 50);
  };

  /* 4 — DataPoint (numbered tiles; the only figure shown is the real count of stories) */
  T[4] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); navyBg(d, false);
    ctx.fillStyle = hexA('#5b86ff', .07); for (let x = 0; x < W; x += 64) ctx.fillRect(x, 0, 1, H); for (let y = 0; y < H; y += 64) ctx.fillRect(0, y, W, 1);
    drawLogo(d, 38, 24, 280, 80, 'left'); tagline(d, W - 40, 60, 'right', 21);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = d.font('head', 92, 800); ctx.fillText(fitOne(d, String(b.mastheadText || 'THE MORNING PULSE').toUpperCase(), 760, 'head', 800, 92, 40), 40, 170);
    const n = d.cfg.slots.filter(Boolean).length;
    ctx.fillStyle = c.primary; rr(ctx, 830, 130, 280, 82, 14); ctx.fill(); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = d.font('head', 40, 800); ctx.fillText(`${n} ${n === 1 ? 'STORY' : 'STORIES'}`, 970, 160); ctx.font = d.font('body', 18, 700); ctx.fillText(`${Dt.weekday(d.cfg.dateISO).toUpperCase()}  ${Dt.short(d.cfg.dateISO).toUpperCase()}`, 970, 192);
    const L = slot(d, 0), y0 = 246, lh = 440;
    ctx.save(); rr(ctx, 40, y0, W - 80, lh, 22); ctx.fillStyle = 'rgba(14,26,80,.7)'; ctx.fill(); ctx.strokeStyle = 'rgba(120,150,255,.45)'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
    if (!L) noLead(d, 60, y0 + 20, 520, lh - 40); else {
      photoIn(d, L.img, L.xf, 40, y0, 540, lh, () => rr(ctx, 40, y0, 540, lh, [22, 0, 0, 22])); ctx.fillStyle = c.primary; ctx.font = d.font('head', 70, 800); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText('01', 604, y0 + 16);
      leadLabel(d, 700, y0 + 28, 40, 21);
      leadHeadline(d, L.s.headline, 606, y0 + 100, 478, 250, { kind: 'head', weight: 800, start: 64, min: 30, lh: 1 });
      readMore(d, 606, y0 + lh - 70, 210, 46, { fill: true, size: 20 });
    }
    const S = supports(d), gap = 20, k = Math.max(S.length, 1), cw = (W - 80 - gap * (k - 1)) / k, y1 = 706, th = 410;
    S.forEach((s, i) => {
      const x = 40 + i * (cw + gap); rr(ctx, x, y1, cw, th, 18); ctx.fillStyle = 'rgba(14,26,80,.7)'; ctx.fill(); ctx.strokeStyle = 'rgba(120,150,255,.45)'; ctx.lineWidth = 2; ctx.stroke();
      photoIn(d, s.img, s.xf, x, y1, cw, 190, () => rr(ctx, x, y1, cw, 190, [18, 18, 0, 0])); ctx.fillStyle = c.primary; ctx.fillRect(x, y1 + 190, cw, 5);
      ctx.fillStyle = c.primary; ctx.font = d.font('head', 46, 800); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(String(i + 2).padStart(2, '0'), x + 18, y1 + 206);
      supHeadline(d, s.s.headline, x + 18, y1 + 262, cw - 36, 136, { kind: 'head', weight: 700, start: 26, min: 14, lh: 1.06 });
    });
    if (b.showFooter) pulseFooter(d, 1148, 140, { r: 18 }); bottomBar(d, 50);
  };

  /* 5 — Frontline */
  T[5] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); ctx.fillStyle = '#04060f'; ctx.fillRect(0, 0, W, H);
    const L = slot(d, 0), poly = () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 690); ctx.lineTo(0, 790); ctx.closePath(); };
    if (L) photoIn(d, L.img, L.xf, 0, 0, W, 790, poly); else { noLead(d, 40, 330, W - 80, 340); }
    ctx.save(); poly(); ctx.clip(); const g = ctx.createLinearGradient(0, 0, 0, 790); g.addColorStop(0, 'rgba(0,0,0,.85)'); g.addColorStop(0.3, 'rgba(0,0,0,.15)'); g.addColorStop(1, 'rgba(0,0,0,.85)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, 790); ctx.restore();
    ctx.strokeStyle = c.primary; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(0, 796); ctx.lineTo(W, 696); ctx.stroke(); ctx.fillStyle = c.primary; ctx.fillRect(0, 0, 24, 790);
    drawLogo(d, 50, 24, 270, 76, 'left'); tagline(d, W - 40, 60, 'right', 21);
    masthead(d, 50, 118, 700, 70, { botColor: '#fff' });
    ctx.fillStyle = '#fff'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.font = d.font('body', 22, 700); ctx.fillText(Dt.long(d.cfg.dateISO), W - 40, 150); ctx.fillStyle = '#fff'; ctx.font = d.font('head', 36, 800, true); ctx.fillText(Dt.weekday(d.cfg.dateISO).toUpperCase(), W - 40, 188);
    if (L) {
      leadLabel(d, 50, 372, 44, 24);
      const f = fitBlock(d, L.s.headline, { w: 760, h: 230, kind: 'head', weight: 800, start: 78, min: 36, lh: 1.04, upper: true, label: 'Lead headline' });
      const sy = 690 - f.lines.length * f.lh; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      f.lines.forEach((l, i) => { ctx.font = d.font('head', f.size, 800); const w = ctx.measureText(l).width + 32, y = sy + i * f.lh; ctx.fillStyle = i === f.lines.length - 1 ? c.primary : 'rgba(0,0,0,.86)'; ctx.fillRect(50, y, w, f.lh); ctx.fillStyle = '#fff'; ctx.fillText(l, 66, y + f.size * 0.05); });
      readMore(d, W - 40 - 214, 700, 214, 48, { fill: true, size: 20, r: 4 });
    }
    const S = supports(d), k = Math.max(S.length, 1), gap = 18, cw = (W - 100 - gap * (k - 1)) / k;
    S.forEach((s, i) => {
      const x = 50 + i * (cw + gap), y = 830, ph = 150;
      photoIn(d, s.img, s.xf, x, y, cw, ph, () => para(ctx, x, y, cw - 20, ph, 20)); ctx.fillStyle = c.primary; para(ctx, x, y + ph, cw - 20, 6, 20); ctx.fill();
      supHeadline(d, s.s.headline, x, y + ph + 20, cw - 10, 100, { kind: 'head', weight: 800, start: 24, min: 14, lh: 1.05 });
    });
    if (b.showFooter) pulseFooter(d, 1148, 132, { r: 10 }); bottomBar(d, 48);
  };

  const inkOn = col => luminance(col) > 0.62 ? '#111' : '#fff';
  const card = (ctx, x, y, w, h, r) => { rr(ctx, x, y, w, h, r); ctx.fillStyle = 'rgba(10,22,90,.6)'; ctx.fill(); ctx.strokeStyle = 'rgba(120,140,220,.35)'; ctx.lineWidth = 2; ctx.stroke(); };

  /* 6 — Spotlight: wide lead photo, bold colour headline card, supporting stories as photo rows */
  T[6] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); navyBg(d, true);
    drawLogo(d, 38, 24, 280, 80, 'left'); tagline(d, W - 40, 60, 'right', 21);
    masthead(d, 40, 118, 700, 70); dateBlock(d, 845, 150);
    const L = slot(d, 0), py = 296, ph = 346;
    if (!L) noLead(d, 40, py, W - 80, ph + 120); else {
      photoIn(d, L.img, L.xf, 40, py, W - 80, ph, () => rr(ctx, 40, py, W - 80, ph, 24));
      const g = ctx.createLinearGradient(0, py, 0, py + ph); g.addColorStop(0, 'rgba(0,0,0,.35)'); g.addColorStop(0.3, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.5)'); ctx.save(); rr(ctx, 40, py, W - 80, ph, 24); ctx.clip(); ctx.fillStyle = g; ctx.fillRect(40, py, W - 80, ph); ctx.restore();
      leadLabel(d, 64, py + 22, 44, 24);
      const cy = py + ph - 62, chh = 232; ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 10; ctx.fillStyle = c.primary; rr(ctx, 70, cy, W - 140, chh, [0, 24, 0, 24]); ctx.fill(); ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,.14)'; para(ctx, W - 330, cy, 80, chh, 36); ctx.fill(); para(ctx, W - 220, cy, 34, chh, 36); ctx.fill();
      leadHeadline(d, L.s.headline, 102, cy + 20, W - 204, chh - 40, { kind: 'head', weight: 800, start: 70, min: 32, lh: 1, color: inkOn(c.primary), center: true });
      readMore(d, W - 70 - 214, cy + chh + 14, 214, 46, { fill: true, size: 20 });
    }
    const S = supports(d), ry = 898, rh = 78, gap = 12;
    S.forEach((s, i) => {
      const y = ry + i * (rh + gap); card(ctx, 40, y, W - 80, rh, 14);
      photoIn(d, s.img, s.xf, 40, y, 132, rh, () => rr(ctx, 40, y, 132, rh, [14, 0, 0, 14]));
      ctx.fillStyle = c.primary; ctx.font = d.font('head', 42, 800); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 2).padStart(2, '0'), 192, y + rh / 2 + 2);
      supHeadline(d, s.s.headline, 262, y + 9, W - 80 - 238, rh - 18, { kind: 'head', weight: 700, start: 27, min: 14, lh: 1.05 });
    });
    if (b.showFooter) pulseFooter(d, 1182, 112, { r: 16 }); bottomBar(d, 50);
  };

  /* 7 — Newsflash: full-bleed lead photo with the headline on the image, ticker strip, text-only numbered updates */
  T[7] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); ctx.fillStyle = '#04060f'; ctx.fillRect(0, 0, W, H);
    const L = slot(d, 0), ph = 800;
    if (!L) noLead(d, 40, 280, W - 80, 480); else photoIn(d, L.img, L.xf, 0, 0, W, ph);
    const g = ctx.createLinearGradient(0, 0, 0, ph); g.addColorStop(0, 'rgba(0,0,0,.8)'); g.addColorStop(0.24, 'rgba(0,0,0,.12)'); g.addColorStop(0.5, 'rgba(0,0,0,.12)'); g.addColorStop(1, 'rgba(4,6,15,.96)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, ph);
    drawLogo(d, 38, 24, 280, 80, 'left'); tagline(d, W - 40, 60, 'right', 21);
    masthead(d, 40, 112, 640, 76, { botColor: '#fff' }); dateBlock(d, 845, 150);
    if (L) {
      const f = fitBlock(d, L.s.headline, { w: 800, h: 300, kind: 'head', weight: 800, start: 94, min: 40, lh: 0.96, upper: true, label: 'Lead headline' });
      const y0 = 770 - f.lines.length * f.lh; leadLabel(d, 40, y0 - 62, 44, 24);
      ctx.save(); ctx.font = d.font('head', f.size, 800); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 16; ctx.fillStyle = '#fff'; drawLines(ctx, f, 40, y0, 'left'); ctx.restore();
      readMore(d, W - 40 - 214, 706, 214, 52, { fill: true, size: 21 });
    }
    ctx.fillStyle = c.primary; ctx.fillRect(0, 800, W, 62); ctx.fillStyle = 'rgba(0,0,0,.2)'; for (let i = 0; i < 7; i++) { para(ctx, W - 380 + i * 54, 800, 22, 62, 18); ctx.fill(); }
    ctx.fillStyle = inkOn(c.primary); ctx.font = d.font('head', 34, 800, true); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(fitOne(d, String(b.moreUpdatesLabel || 'MORE UPDATES').toUpperCase(), 700, 'head', 800, 34, 18, true), 40, 832);
    const S = supports(d), ry = 878, rh = 88;
    S.forEach((s, i) => {
      const y = ry + i * rh; if (i) { ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fillRect(40, y, W - 80, 2); }
      ctx.fillStyle = c.primary; ctx.font = d.font('head', 56, 800); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 2).padStart(2, '0'), 40, y + rh / 2 + 4);
      supHeadline(d, s.s.headline, 150, y + 12, W - 190, rh - 24, { kind: 'head', weight: 700, start: 34, min: 16, lh: 1.04 });
    });
    if (b.showFooter) pulseFooter(d, 1166, 128, { r: 14 }); bottomBar(d, 44);
  };

  /* 8 — Statement: huge text-first lead headline beside a slanted photo; supporting stories as numbered photo tiles */
  T[8] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); navyBg(d, false);
    drawLogo(d, 38, 24, 280, 80, 'left'); tagline(d, W - 40, 60, 'right', 21);
    masthead(d, 40, 118, 700, 70); dateBlock(d, 845, 150);
    const L = slot(d, 0), y0 = 296, h0 = 526;
    if (!L) noLead(d, 40, y0, W - 80, h0); else {
      const poly = () => { ctx.beginPath(); ctx.moveTo(735, y0); ctx.lineTo(W, y0); ctx.lineTo(W, y0 + h0); ctx.lineTo(635, y0 + h0); ctx.closePath(); };
      photoIn(d, L.img, L.xf, 635, y0, W - 635, h0, poly);
      ctx.strokeStyle = c.primary; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(735 - 6, y0); ctx.lineTo(635 - 6, y0 + h0); ctx.stroke();
      leadLabel(d, 56, y0, 44, 24);
      const f = fitBlock(d, L.s.headline, { w: 560, h: 370, kind: 'head', weight: 800, start: 100, min: 40, lh: 0.94, upper: true, label: 'Lead headline' });
      const hy = y0 + 70 + Math.max(0, (370 - f.lines.length * f.lh) / 2);
      ctx.fillStyle = c.primary; ctx.fillRect(40, hy + 4, 8, f.lines.length * f.lh - 8);
      ctx.save(); ctx.font = d.font('head', f.size, 800); ctx.fillStyle = '#fff'; drawLines(ctx, f, 66, hy, 'left'); ctx.restore();
      readMore(d, 56, y0 + h0 - 52, 214, 48, { fill: true, size: 20 });
    }
    const S = supports(d), k = Math.max(S.length, 1), gap = 20, cw = (W - 80 - gap * (k - 1)) / k, ty = 862, th = 296;
    S.forEach((s, i) => {
      const x = 40 + i * (cw + gap); card(ctx, x, ty, cw, th, 18);
      photoIn(d, s.img, s.xf, x, ty, cw, 160, () => rr(ctx, x, ty, cw, 160, [18, 18, 0, 0]));
      ctx.fillStyle = c.primary; ctx.beginPath(); ctx.arc(x + 44, ty + 160, 30, 0, 7); ctx.fill(); ctx.fillStyle = inkOn(c.primary); ctx.font = d.font('head', 32, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 2), x + 44, ty + 162);
      supHeadline(d, s.s.headline, x + 18, ty + 200, cw - 36, th - 212, { kind: 'head', weight: 700, start: 25, min: 14, lh: 1.06 });
    });
    if (b.showFooter) pulseFooter(d, 1176, 118, { r: 16 }); bottomBar(d, 52);
  };

  /* 9 — Polaroid: tilted photo prints with tape; the lead print has its headline beside it */
  T[9] = function (d) {
    const { ctx, W, H, c, b } = d; checkPhotos(d); navyBg(d, true);
    ctx.save(); ctx.strokeStyle = hexA(c.primary, 0.07); ctx.lineWidth = 28; for (let x = -H; x < W + 200; x += 120) { ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + H * 0.55, 0); ctx.stroke(); } ctx.restore();
    drawLogo(d, 38, 24, 280, 80, 'left'); tagline(d, W - 40, 60, 'right', 21);
    masthead(d, 40, 118, 700, 70); dateBlock(d, 845, 150);
    const print = (cx, cy, w, h, rot, s, capH, tapeW) => { // photo print centred on (cx,cy)
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 14; ctx.fillStyle = '#fbfaf6'; rr(ctx, -w / 2, -h / 2, w, h, 8); ctx.fill(); ctx.shadowColor = 'transparent';
      const m = Math.round(w * 0.04); photoIn(d, s.img, s.xf, -w / 2 + m, -h / 2 + m, w - m * 2, h - m - capH);
      ctx.fillStyle = 'rgba(235,225,180,.85)'; ctx.save(); ctx.translate(0, -h / 2 + 2); ctx.rotate(-0.04); ctx.fillRect(-tapeW / 2, -18, tapeW, 36); ctx.restore();
      ctx.restore();
    };
    const L = slot(d, 0);
    if (!L) noLead(d, 40, 296, 540, 500); else {
      print(330, 556, 560, 500, -0.03, L, 80, 120);
      ctx.fillStyle = '#1b1f2a'; ctx.save(); ctx.translate(330, 556); ctx.rotate(-0.03); ctx.font = d.font('head', 28, 800, true); ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(fitOne(d, String(b.pulseLeadLabel || 'PULSE UPDATE').toUpperCase(), 400, 'head', 800, 28, 16, true), -280 + 24, 250 - 38); ctx.restore();
      const f = fitBlock(d, L.s.headline, { w: 470, h: 370, kind: 'head', weight: 800, start: 76, min: 34, lh: 0.98, upper: true, label: 'Lead headline' });
      const hy = 316 + Math.max(0, (370 - f.lines.length * f.lh) / 2); ctx.save(); ctx.font = d.font('head', f.size, 800); ctx.fillStyle = '#fff'; drawLines(ctx, f, 640, hy, 'left'); ctx.restore();
      ctx.fillStyle = c.primary; ctx.fillRect(640, hy - 18, 110, 5);
      readMore(d, 640, 700, 214, 48, { fill: true, size: 20 });
    }
    const S = supports(d), k = Math.max(S.length, 1), gap = 24, cw = (W - 80 - gap * (k - 1)) / k, rots = [0.025, -0.02, 0.03];
    S.forEach((s, i) => {
      const cx = 40 + i * (cw + gap) + cw / 2, ch = 300, cy = 880 + ch / 2 - 10, pw = Math.min(cw, 360);
      print(cx, cy, pw, ch, rots[i % 3], s, 96, 90);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rots[i % 3]); supHeadline(d, s.s.headline, -pw / 2 + 16, ch / 2 - 90, pw - 32, 80, { kind: 'head', weight: 800, start: 24, min: 13, lh: 1.04, color: '#1b1f2a' }); ctx.restore();
    });
    if (b.showFooter) pulseFooter(d, 1190, 112, { r: 16 }); bottomBar(d, 46);
  };
})();
