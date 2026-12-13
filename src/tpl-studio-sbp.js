/* Graphic Studio — family 3: Sports, business & politics (16 layouts x 4 tones = 64 templates). */
(function () {
  const F = 'sbp', num = v => parseFloat(String(v || '').replace(/[^0-9.\-]/g, '')) || 0;
  const footH = (g, d) => Math.max(120 * g.u * (d.b.showQR && (d.cfg.url || d.b.qrDefault) && d.cfg.qr !== false ? 1 : 0.4), 44 * g.u);
  /* common frame: background (optionally a dimmed photo), logo, label, footer. Returns the free content area. */
  function frame(d, g, P, o) {
    o = o || {}; const { W, cfg } = d; d.cfg.noPhotoWarn = true; sBg(d, P);
    if (o.photoBg && d.imgs[0]) { sPhoto(d, 0, 0, W, d.H); d.ctx.fillStyle = hexA(P.bg, 0.84); d.ctx.fillRect(0, 0, W, d.H); }
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', false);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    let y = g.top + 96 * g.u;
    if (cfg.label && !o.noLabel) {
      if (g.land) { const ctx = d.ctx, sz = 28 * g.u; ctx.save(); ctx.font = d.font('head', sz, 800); const tw = Math.min(ctx.measureText(String(cfg.label).toUpperCase()).width, 560 * g.u) + sz * (o.labelStyle === 'tag' ? 1.8 : 1.2); ctx.restore(); sLabel(d, g, P, g.right - tw, g.top - g.m * 0.3, cfg.label, o.labelStyle || 'bar', { size: 28 }); y = g.top + 70 * g.u; }
      else { const l = sLabel(d, g, P, g.left, y, cfg.label, o.labelStyle || 'bar', { size: 28 }); y += l.h + 30 * g.u; }
    }
    return { x: g.left, w: W - 2 * g.m, y, b: fy - 28 * g.u, fy };
  }
  const pill = (d, g, P, cx, y, text, o) => { // centred status pill; returns height
    o = o || {}; const t = String(text || '').trim().toUpperCase(); if (!t) return 0; const ctx = d.ctx, s = (o.size || 34) * g.u; ctx.save(); ctx.font = d.font('head', s, 800); const w = Math.min(ctx.measureText(t).width + s * 1.6, (o.maxW || 700) * g.u), h = s * 1.7;
    ctx.fillStyle = o.bg || P.accent; rr(ctx, cx - w / 2, y, w, h, h / 2); ctx.fill(); ctx.fillStyle = o.fg || P.onAccent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(fitOne(d, t, w - s, 'head', 800, s, 16 * g.u), cx, y + h / 2 + 1); ctx.restore(); return h;
  };
  const SCORE = ['teamA', 'teamB', 'scoreA', 'scoreB', 'status', 'venue', 'label', 'dateISO'];
  const SSAMP = { label: 'PREMIER LEAGUE', status: 'FULL TIME' };

  /* 1 — Score Hero */
  defineLayout(F, 'score-hero', 'Score Hero', 'Big final score with both team names, status and venue. Photo optional.', { photo: 'optional', uses: SCORE.concat([]), defaults: { label: 'PREMIER LEAGUE' }, sample: SSAMP }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P, { photoBg: true }), av = f.b - f.y, sc = (cfg.scoreA || '0') + '  –  ' + (cfg.scoreB || '0');
    if (g.land) {
      const cw = f.w * 0.3, mid = f.y + av * 0.42;
      sText(d, g, P, cfg.teamA, f.x, f.y, cw, av * 0.8, { kind: 'head', weight: 800, start: 90, min: 30, upper: true, align: 'left', valign: 'middle', lh: 1.02, label: 'Team A', maxLines: 3 });
      sText(d, g, P, cfg.teamB, f.x + f.w - cw, f.y, cw, av * 0.8, { kind: 'head', weight: 800, start: 90, min: 30, upper: true, align: 'right', valign: 'middle', lh: 1.02, label: 'Team B', maxLines: 3 });
      sLine(d, g, P, sc, f.x + cw, f.y, f.w - 2 * cw, { start: 300, min: 60, align: 'center', color: P.accent === P.bg ? P.ink : P.accent, boxH: av * 0.8 });
      const py = f.y + av * 0.84; pill(d, g, P, W / 2, py, cfg.status); sLine(d, g, P, cfg.venue, f.x, py + 70 * g.u, f.w, { kind: 'body', weight: 600, start: 30, align: 'center', color: P.sub });
      return;
    }
    sText(d, g, P, cfg.teamA, f.x, f.y, f.w, av * 0.2, { kind: 'head', weight: 800, start: 96, min: 30, upper: true, align: 'center', valign: 'bottom', lh: 1.02, label: 'Team A', maxLines: 2 });
    sLine(d, g, P, sc, f.x, f.y + av * 0.22, f.w, { start: 360, min: 60, align: 'center', color: P.accent === P.bg ? P.ink : P.accent, boxH: av * 0.36 });
    sText(d, g, P, cfg.teamB, f.x, f.y + av * 0.6, f.w, av * 0.2, { kind: 'head', weight: 800, start: 96, min: 30, upper: true, align: 'center', valign: 'top', lh: 1.02, label: 'Team B', maxLines: 2 });
    const py = f.y + av * 0.84; const ph = pill(d, g, P, W / 2, py, cfg.status); sLine(d, g, P, cfg.venue, f.x, py + ph + 20 * g.u, f.w, { kind: 'body', weight: 600, start: 30, align: 'center', color: P.sub });
  });

  /* 2 — Score Split: two coloured halves */
  defineLayout(F, 'score-split', 'Score Split', 'Two bold halves, one per team, with the score on each.', { photo: 'none', uses: SCORE, defaults: { label: 'FULL TIME' }, sample: SSAMP }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; d.cfg.noPhotoWarn = true; sBg(d, P); const top = g.top + 90 * g.u, bot = g.bottom - footH(g, d) - 20 * g.u, gap = 16 * g.u;
    const halves = g.land ? [[g.left, top, (W - 2 * g.m - gap) / 2, bot - top], [g.left + (W - 2 * g.m + gap) / 2, top, (W - 2 * g.m - gap) / 2, bot - top]] : [[g.left, top, W - 2 * g.m, (bot - top - gap) / 2], [g.left, top + (bot - top + gap) / 2, W - 2 * g.m, (bot - top - gap) / 2]];
    [[cfg.teamA, cfg.scoreA, P.accent, P.onAccent], [cfg.teamB, cfg.scoreB, P.panel, P.ink]].forEach((t, i) => { const [x, y, w, h] = halves[i]; ctx.fillStyle = t[2]; rr(ctx, x, y, w, h, Math.max(g.r, 4)); ctx.fill(); if (i === 1 && P.tone !== 'brand') { ctx.strokeStyle = P.line; ctx.lineWidth = 3 * g.u; ctx.stroke(); }
      const pad = 40 * g.u; if (g.land) { sText(d, g, P, t[0], x + pad, y + pad, w - 2 * pad, h * 0.3, { kind: 'head', weight: 800, start: 70, min: 26, upper: true, color: t[3], label: 'Team', maxLines: 2 }); sLine(d, g, P, t[1], x, y + h * 0.3, w, { start: 380, min: 80, align: 'center', color: t[3], boxH: h * 0.7 }); }
      else { sText(d, g, P, t[0], x + pad, y, w * 0.5 - pad, h, { kind: 'head', weight: 800, start: 80, min: 26, upper: true, color: t[3], valign: 'middle', label: 'Team', maxLines: 3 }); sLine(d, g, P, t[1], x + w * 0.5, y, w * 0.5 - pad, { start: 340, min: 80, align: 'right', color: t[3], boxH: h }); } });
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', false); if (cfg.label) { ctx.save(); ctx.fillStyle = P.accent === P.bg ? P.ink : P.accent; sLabel(d, g, P, g.right - 380 * g.u, g.top - g.m * 0.2, cfg.label, 'plain', { size: 28, maxW: 380 * g.u }); ctx.restore(); }
    sFooter(d, g, P, g.left, g.bottom - footH(g, d), W - 2 * g.m);
    const c = g.land ? [W / 2, (top + bot) / 2] : [W / 2, (top + bot) / 2]; pill(d, g, P, c[0], c[1] - 28 * g.u, cfg.status || 'VS', { bg: P.bg, fg: P.ink, size: 30 });
  });

  /* 3 — Match Preview */
  defineLayout(F, 'match-preview', 'Match Preview', 'Match-day card: crest monograms, VS, kick-off and venue.', { photo: 'none', uses: SCORE.filter(k => !/score/.test(k)), defaults: { label: 'MATCH DAY' }, sample: { label: 'MATCH DAY', status: 'SAT · 4:00 PM' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P), av = f.b - f.y; const D = g.land ? Math.min(av * 0.55, 300 * g.u) : Math.min(f.w * 0.34, av * 0.26);
    const mono = (cx, cy, name) => { ctx.fillStyle = P.accent; ctx.beginPath(); ctx.arc(cx, cy, D / 2, 0, 7); ctx.fill(); ctx.save(); ctx.fillStyle = P.onAccent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = d.font('head', D * 0.42, 800); ctx.fillText(sInitials(name), cx, cy + D * 0.02); ctx.restore(); };
    if (g.land) { const cy = f.y + av * 0.36, c1 = f.x + f.w * 0.2, c2 = f.x + f.w * 0.8; mono(c1, cy, cfg.teamA); mono(c2, cy, cfg.teamB); sLine(d, g, P, 'VS', f.x, cy - 100 * g.u, f.w, { start: 200, align: 'center', color: P.accent === P.bg ? P.ink : P.accent, boxH: 200 * g.u });
      [[cfg.teamA, c1], [cfg.teamB, c2]].forEach(t => sText(d, g, P, t[0], t[1] - f.w * 0.19, cy + D / 2 + 24 * g.u, f.w * 0.38, 150 * g.u, { kind: 'head', weight: 800, start: 54, min: 24, upper: true, align: 'center', label: 'Team', maxLines: 2 }));
      const py = f.y + av * 0.8; const ph = pill(d, g, P, W / 2, py, cfg.status, { size: 36 }); sLine(d, g, P, cfg.venue, f.x, py + ph + 14 * g.u, f.w, { kind: 'body', weight: 600, start: 30, align: 'center', color: P.sub }); return; }
    const k = Math.min(1, av / (860 * g.u)), Dp = Math.max(70 * g.u, Math.min(300 * g.u, (av - 500 * g.u * k) / 2)), blk = Dp + 110 * g.u * k, vsH = 150 * g.u * k, total = 2 * blk + vsH + 130 * g.u * k, y0 = f.y + Math.max(0, (av - total) / 2), D2 = Dp;
    const mono2 = (cx, cy, name) => { ctx.fillStyle = P.accent; ctx.beginPath(); ctx.arc(cx, cy, D2 / 2, 0, 7); ctx.fill(); ctx.save(); ctx.fillStyle = P.onAccent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = d.font('head', D2 * 0.42, 800); ctx.fillText(sInitials(name), cx, cy + D2 * 0.02); ctx.restore(); };
    const nm = (t, y) => sText(d, g, P, t, f.x, y, f.w, 90 * g.u * k, { kind: 'head', weight: 800, start: 60 * k, min: 22, upper: true, align: 'center', label: 'Team', maxLines: 1 });
    mono2(W / 2, y0 + D2 / 2, cfg.teamA); nm(cfg.teamA, y0 + D2 + 12 * g.u * k);
    sLine(d, g, P, 'VS', f.x, y0 + blk, f.w, { start: 130 * k, align: 'center', color: P.accent === P.bg ? P.ink : P.accent, boxH: vsH });
    const y2 = y0 + blk + vsH; mono2(W / 2, y2 + D2 / 2, cfg.teamB); nm(cfg.teamB, y2 + D2 + 12 * g.u * k);
    const py = y2 + blk + 20 * g.u * k; const ph = pill(d, g, P, W / 2, py, cfg.status, { size: 34 * k }); sLine(d, g, P, cfg.venue, f.x, py + ph + 8 * g.u, f.w, { kind: 'body', weight: 600, start: 28 * k, align: 'center', color: P.sub });
  });

  /* 4 — Result Photo: photo with a scoreboard strip */
  defineLayout(F, 'result-photo', 'Result Photo', 'Match photo, headline and a scoreboard strip along the bottom.', { photo: 'required', uses: SCORE.concat(['headline']), defaults: { label: 'FULL TIME' }, sample: { label: 'FULL TIME', headline: 'Late winner sends Lagos Lions top of the table' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sPhoto(d, 0, 0, W, H); sFade(d, 0, 0, W, 260 * g.u, '#000000', 0.6, 0, 'down'); sFade(d, 0, H * 0.35, W, H * 0.65, '#000000', 0, 0.85, 'down');
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', true); if (cfg.label) sLabel(d, g, P, g.right - 420 * g.u, g.top - g.m * 0.2, cfg.label, 'tag', { size: 28, maxW: 420 * g.u });
    const sh = 150 * g.u, sy = g.bottom - sh - 10 * g.u; ctx.fillStyle = P.bg; rr(ctx, g.left, sy, W - 2 * g.m, sh, Math.max(g.r * 0.6, 4)); ctx.fill(); ctx.fillStyle = P.accent; ctx.fillRect(g.left, sy, 12 * g.u, sh);
    const w = W - 2 * g.m, cw = w * 0.28, pad = 28 * g.u;
    sText(d, g, P, cfg.teamA, g.left + pad + 12 * g.u, sy, w * 0.36 - pad, sh, { kind: 'head', weight: 800, start: 46, min: 18, upper: true, valign: 'middle', align: 'left', label: 'Team A', maxLines: 2 });
    sText(d, g, P, cfg.teamB, g.left + w * 0.64, sy, w * 0.36 - pad, sh, { kind: 'head', weight: 800, start: 46, min: 18, upper: true, valign: 'middle', align: 'right', label: 'Team B', maxLines: 2 });
    sLine(d, g, P, (cfg.scoreA || '0') + ' – ' + (cfg.scoreB || '0'), g.left + w * 0.36, sy, w * 0.28, { start: 110, min: 40, align: 'center', color: P.accent === P.bg ? P.ink : P.accent, boxH: sh });
    const hw = g.land ? W * 0.62 : W - 2 * g.m, hy = g.top + 130 * g.u; sText(d, g, P, cfg.headline, g.left, hy, hw, sy - 30 * g.u - hy, { kind: 'head', weight: 800, start: 100, min: 36, lh: 1, upper: true, color: '#ffffff', valign: 'bottom', label: 'Headline' });
  });

  /* 5 — Star Player */
  defineLayout(F, 'star-player', 'Star Player', 'Man of the match: portrait, name and a headline stat.', { photo: 'required', uses: ['person', 'role', 'figure', 'figureLabel', 'label', 'dateISO'], defaults: { label: 'MAN OF THE MATCH' }, sample: { label: 'MAN OF THE MATCH', figure: '2 GOALS', figureLabel: '1 assist · 9/10 rating' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); let tx, ty, tw;
    if (g.land) { const pw = W * 0.45; sPhoto(d, 0, 0, pw, H); sFade(d, 0, 0, pw, 220 * g.u, '#000000', 0.55, 0, 'down'); ctx.fillStyle = P.accent; ctx.fillRect(pw, 0, 14 * g.u, H); tx = pw + 14 * g.u + 60 * g.u; tw = W - g.m - tx; ty = g.top + 80 * g.u; }
    else { const ph = H * (g.tall ? 0.46 : 0.5); sPhoto(d, 0, 0, W, ph); sFade(d, 0, 0, W, 240 * g.u, '#000000', 0.55, 0, 'down'); ctx.fillStyle = P.accent; ctx.fillRect(0, ph, W, 14 * g.u); tx = g.left; tw = W - 2 * g.m; ty = ph + 14 * g.u + 36 * g.u; }
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', true); const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, tx, fy, tw);
    let y = ty; if (cfg.label) { const l = sLabel(d, g, P, tx, y, cfg.label, 'bar', { size: 26 }); y += l.h + 22 * g.u; }
    y = sText(d, g, P, cfg.person, tx, y, tw, 200 * g.u, { kind: 'head', weight: 800, start: 100, min: 34, upper: true, lh: 1, label: 'Name', maxLines: 2 }).bottom + 8 * g.u;
    if ((cfg.role || '').trim()) y = sText(d, g, P, cfg.role, tx, y, tw, 70 * g.u, { kind: 'body', weight: 600, start: 36, min: 20, color: P.sub, label: 'Role', maxLines: 1 }).bottom + 20 * g.u;
    const l1 = sLine(d, g, P, cfg.figure, tx, y, tw, { start: 150, min: 50, color: P.accent === P.bg ? P.ink : P.accent }); sLine(d, g, P, cfg.figureLabel, tx, y + l1.h, tw, { kind: 'body', weight: 600, start: 34, min: 18, color: P.sub });
  });

  /* 6 — League Table */
  defineLayout(F, 'league-table', 'League Table', 'Ranked table: team, played, points. Leader highlighted.', { photo: 'none', uses: ['headline', 'rows', 'label', 'dateISO'], defaults: { label: 'LEAGUE TABLE' }, sample: { label: 'LEAGUE TABLE', headline: 'Top of the table' } }, function (d, g, P) {
    const { ctx, cfg } = d, f = frame(d, g, P), rows = studioRows(cfg, 8); let y = f.y;
    y = sText(d, g, P, cfg.headline, f.x, y, f.w, 150 * g.u, { kind: 'head', weight: 800, start: 84, min: 30, upper: true, lh: 1, label: 'Title', maxLines: 2 }).bottom + 26 * g.u;
    const n = Math.max(rows.length, 1), rh = Math.min(104 * g.u, (f.b - y) / n), cols = Math.max(...rows.map(r => r.length), 2);
    rows.forEach((r, i) => { const ry = y + i * rh, first = i === 0; ctx.fillStyle = first ? P.accent : (i % 2 ? 'rgba(0,0,0,0)' : P.panel); rr(ctx, f.x, ry + 3 * g.u, f.w, rh - 6 * g.u, Math.max(g.r * 0.4, 3)); ctx.fill(); const col = first ? P.onAccent : P.ink;
      sLine(d, g, P, String(i + 1), f.x + 18 * g.u, ry, 60 * g.u, { start: rh * 0.42, color: first ? P.onAccent : P.sub, boxH: rh });
      const cw = (cols - 1) * 130 * g.u; sLine(d, g, P, r[0], f.x + 90 * g.u, ry, f.w - 110 * g.u - cw, { start: rh * 0.44, min: 16, color: col, boxH: rh });
      for (let c = 1; c < cols; c++) sLine(d, g, P, r[c] || '', f.x + f.w - (cols - c) * 130 * g.u, ry, 110 * g.u, { start: rh * 0.44, align: 'right', color: col, boxH: rh }); });
  });

  /* 7 — Market Figure */
  const FIG = ['figure', 'figureLabel', 'change', 'headline', 'label', 'dateISO'];
  defineLayout(F, 'market-figure', 'Market Figure', 'One giant number with its change arrow and a line of context.', { photo: 'none', uses: FIG, defaults: { label: 'MARKETS' }, sample: { label: 'MARKETS', headline: 'Naira weakens against the dollar at the official window' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P), av = f.b - f.y, cc = studioChangeColor(cfg.change);
    ctx.save(); ctx.strokeStyle = P.line; ctx.lineWidth = 2 * g.u; for (let i = 0; i < 5; i++) { const y = f.b - 20 * g.u - i * 34 * g.u; ctx.beginPath(); ctx.moveTo(f.x, y); ctx.lineTo(f.x + f.w, y); ctx.stroke(); } ctx.restore();
    sLine(d, g, P, cfg.figureLabel, f.x, f.y, f.w, { kind: 'body', weight: 700, start: 44, upper: true, color: P.sub, align: 'center' });
    const fy = f.y + 70 * g.u; sLine(d, g, P, cfg.figure, f.x, fy, f.w, { start: 400, min: 70, align: 'center', boxH: av * 0.42 });
    if ((cfg.change || '').trim()) { const t = (cc === STUDIO_DOWN ? '▼ ' : '▲ ') + String(cfg.change).replace(/^[+\-−▲▼]\s*/, ''); pill(d, g, P, W / 2, fy + av * 0.44, t, { bg: cc, fg: '#ffffff', size: 44, maxW: 600 }); }
    sText(d, g, P, cfg.headline, f.x, f.y + av * 0.7, f.w, av * 0.22, { kind: 'body', weight: 600, start: 44, min: 22, align: 'center', color: P.ink, valign: 'middle', label: 'Headline' });
  });

  /* 8 — Rates Board */
  defineLayout(F, 'rates-board', 'Rates Board', 'Board of rates or prices with up / down changes.', { photo: 'none', uses: ['headline', 'rows', 'label', 'dateISO'], defaults: { label: 'MARKET WATCH' }, sample: { label: 'MARKET WATCH', headline: 'Today’s rates', rows: 'USD / NGN | ₦1,450 | +0.4%\nGBP / NGN | ₦1,830 | +0.1%\nEUR / NGN | ₦1,560 | -0.2%\nBrent crude | $82.10 | +1.3%\nGold (oz) | $2,340 | -0.5%' } }, function (d, g, P) {
    const { ctx, cfg } = d, f = frame(d, g, P), rows = studioRows(cfg, 8); let y = f.y;
    y = sText(d, g, P, cfg.headline, f.x, y, f.w, 140 * g.u, { kind: 'head', weight: 800, start: 84, min: 30, upper: true, lh: 1, label: 'Title', maxLines: 2 }).bottom + 26 * g.u;
    const rh = Math.min(120 * g.u, (f.b - y) / Math.max(rows.length, 1));
    rows.forEach((r, i) => { const ry = y + i * rh; ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0)' : P.panel; rr(ctx, f.x, ry + 3 * g.u, f.w, rh - 6 * g.u, Math.max(g.r * 0.4, 3)); ctx.fill(); const cc = studioChangeColor(r[2]);
      sLine(d, g, P, r[0], f.x + 26 * g.u, ry, f.w * 0.42, { start: rh * 0.4, min: 16, boxH: rh }); sLine(d, g, P, r[1] || '', f.x + f.w * 0.42, ry, f.w * 0.3, { start: rh * 0.44, min: 16, align: 'right', boxH: rh });
      if (r[2]) sLine(d, g, P, (cc === STUDIO_DOWN ? '▼ ' : '▲ ') + r[2].replace(/^[+\-−]/, ''), f.x + f.w * 0.72, ry, f.w * 0.28 - 22 * g.u, { start: rh * 0.36, min: 14, align: 'right', color: cc, boxH: rh }); });
  });

  /* 9 — Business Headline */
  defineLayout(F, 'business-headline', 'Business Headline', 'Photo story with a figure chip, for company and economy news.', { photo: 'optional', uses: ['headline', 'summary', 'figure', 'figureLabel', 'change', 'label', 'dateISO'], defaults: { label: 'BUSINESS' }, sample: { label: 'BUSINESS', figure: '33.2%', figureLabel: 'Inflation, Nov', change: '+0.3 pts', headline: 'Inflation climbs again as food prices stay high', summary: 'Statistics office says the annual rate is the highest in a year.' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; d.cfg.noPhotoWarn = true; sBg(d, P); const has = !!d.imgs[0]; let tx = g.left, ty, tw = W - 2 * g.m, ph = 0;
    if (g.land) { const pw = has ? W * 0.45 : 0; if (has) { sPhoto(d, W - pw, 0, pw, H); sFade(d, W - pw, 0, pw, 200 * g.u, '#000000', 0.5, 0, 'down'); ctx.fillStyle = P.accent; ctx.fillRect(W - pw - 14 * g.u, 0, 14 * g.u, H); } tw = W - pw - 14 * g.u * (has ? 1 : 0) - g.m - tx - (has ? 50 * g.u : 0); ty = g.top + 90 * g.u; }
    else { ph = has ? H * (g.tall ? 0.36 : 0.38) : 0; if (has) { sPhoto(d, 0, 0, W, ph); sFade(d, 0, 0, W, 240 * g.u, '#000000', 0.5, 0, 'down'); ctx.fillStyle = P.accent; ctx.fillRect(0, ph, W, 14 * g.u); } ty = ph + (has ? 54 : 130) * g.u; }
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', has && !g.land);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, tx, fy, tw);
    const chipH = (cfg.figure || '').trim() ? 190 * g.u : 0, cc = studioChangeColor(cfg.change);
    if (chipH) { const cy = fy - 24 * g.u - chipH; ctx.fillStyle = P.panel; rr(ctx, tx, cy, tw, chipH, Math.max(g.r * 0.6, 4)); ctx.fill(); ctx.fillStyle = P.accent; ctx.fillRect(tx, cy, 12 * g.u, chipH);
      sLine(d, g, P, cfg.figure, tx + 40 * g.u, cy + 14 * g.u, tw * 0.5, { start: 120, min: 40, color: P.ink }); sLine(d, g, P, cfg.figureLabel, tx + 40 * g.u, cy + chipH - 56 * g.u, tw * 0.55, { kind: 'body', weight: 600, start: 30, min: 16, color: P.sub });
      if ((cfg.change || '').trim()) pill(d, g, P, tx + tw - 150 * g.u, cy + chipH / 2 - 30 * g.u, (cc === STUDIO_DOWN ? '▼ ' : '▲ ') + String(cfg.change).replace(/^[+\-−]/, ''), { bg: cc, fg: '#fff', size: 30, maxW: 280 }); }
    sStack(d, g, P, { x: tx, y: ty, w: tw, h: fy - 24 * g.u - (chipH ? chipH + 24 * g.u : 0) - ty }, { label: cfg.label ? { text: cfg.label, style: 'bar', size: 26 } : null, head: { text: cfg.headline, start: 96, min: 36 }, body: { text: cfg.summary, start: 32, maxH: 190 } }, 'top');
  });

  /* 10 — Stat Card */
  defineLayout(F, 'stat-card', 'Stat Card', 'A single statistic, big and clear, with the story behind it.', { photo: 'none', uses: ['figure', 'figureLabel', 'headline', 'summary', 'label', 'dateISO'], defaults: { label: 'BY THE NUMBERS' }, sample: { label: 'BY THE NUMBERS', figure: '1 in 3', figureLabel: 'households report power cuts daily', headline: 'Survey: power supply is still the top complaint', summary: 'The study covered 12,000 households across six regions.' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P), av = f.b - f.y; ctx.fillStyle = P.accent; ctx.fillRect(f.x, f.y, 14 * g.u, av * 0.56);
    const bx = f.x + 50 * g.u, bw = f.w - 50 * g.u, fh = av * 0.34;
    sLine(d, g, P, cfg.figure, bx, f.y, bw, { start: 380, min: 70, color: P.accent === P.bg ? P.ink : P.accent, boxH: fh });
    sText(d, g, P, cfg.figureLabel, bx, f.y + fh + 6 * g.u, bw, av * 0.2, { kind: 'head', weight: 700, start: 56, min: 24, lh: 1.05, label: 'Figure label', maxLines: 3, upper: true });
    sStack(d, g, P, { x: f.x, y: f.y + av * 0.62, w: f.w, h: av * 0.38 }, { head: { text: cfg.headline, start: 64, min: 28, upper: false, weight: 700 }, body: { text: cfg.summary, start: 30, maxH: 140 } }, 'top');
  });

  /* 11 — Bar Chart */
  const barRows = (d, g, P, f, y, rows, o) => {
    const ctx = d.ctx, max = Math.max(...rows.map(r => Math.abs(num(r[1]))), 1), rh = Math.min(o.maxRow * g.u, (f.b - y) / Math.max(rows.length, 1));
    rows.forEach((r, i) => { const ry = y + i * rh, v = Math.abs(num(r[1])), bh = rh * 0.34, by = ry + rh * 0.5, win = o.first && i === 0;
      sLine(d, g, P, r[0] + (o.party && r[2] ? '  ·  ' + r[2] : ''), f.x, ry + rh * 0.04, f.w * 0.72, { kind: 'head', weight: 700, start: rh * 0.3, min: 14, color: win ? P.ink : P.sub });
      ctx.fillStyle = P.line; rr(ctx, f.x, by, f.w, bh, bh / 2); ctx.fill(); ctx.fillStyle = win || !o.first ? P.accent : hexA(P.accent, 0.5); rr(ctx, f.x, by, Math.max(bh, f.w * (v / max)), bh, bh / 2); ctx.fill();
      sLine(d, g, P, r[o.valCol || 1] || '', f.x + f.w * 0.5, ry + rh * 0.02, f.w * 0.5, { start: rh * 0.34, min: 14, align: 'right', color: P.ink }); });
  };
  defineLayout(F, 'bar-chart', 'Bar Chart', 'Horizontal bars for polls, budgets or any ranked numbers.', { photo: 'none', uses: ['headline', 'rows', 'summary', 'label', 'dateISO'], defaults: { label: 'POLL' }, sample: { label: 'POLL', headline: 'Which issue matters most to voters?', rows: 'Electricity | 38%\nSecurity | 27%\nJobs | 21%\nEducation | 14%', summary: 'Source: sample survey of 2,000 adults' } }, function (d, g, P) {
    const { cfg } = d, f = frame(d, g, P); let y = f.y; y = sText(d, g, P, cfg.headline, f.x, y, f.w, 220 * g.u, { kind: 'head', weight: 800, start: 84, min: 30, upper: true, lh: 1, label: 'Title', maxLines: 3 }).bottom + 30 * g.u;
    const note = (cfg.summary || '').trim() ? 60 * g.u : 0; barRows(d, g, P, { x: f.x, w: f.w, b: f.b - note }, y, studioRows(cfg, 8), { maxRow: 150 });
    if (note) sLine(d, g, P, cfg.summary, f.x, f.b - note + 20 * g.u, f.w, { kind: 'body', weight: 500, start: 26, min: 16, color: P.sub });
  });

  /* 12 — Election Result */
  defineLayout(F, 'election-result', 'Election Result', 'Candidates, parties and votes. The leader is highlighted.', { photo: 'none', uses: ['headline', 'rows', 'status', 'label', 'dateISO'], defaults: { label: 'ELECTION RESULT' }, sample: { label: 'ELECTION RESULT', headline: 'Governorship: final result', status: 'DECLARED WINNER: A. EZE', rows: 'Adaeze Eze | APC | 412,305\nBayo Lawal | PDP | 389,910\nChika Obi | LP | 120,447\nMusa Ali | NNPP | 56,102' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P); let y = f.y; y = sText(d, g, P, cfg.headline, f.x, y, f.w, 180 * g.u, { kind: 'head', weight: 800, start: 80, min: 30, upper: true, lh: 1, label: 'Title', maxLines: 2 }).bottom + 24 * g.u;
    const st = (cfg.status || '').trim() ? 110 * g.u : 0; barRows(d, g, P, { x: f.x, w: f.w, b: f.b - st }, y, studioRows(cfg, 6).map(r => [r[0], r[2] || r[1] || '', r[1] || '']), { maxRow: 150, first: true, party: true, valCol: 1 });
    if (st) { ctx.fillStyle = P.accent; rr(ctx, f.x, f.b - st + 14 * g.u, f.w, st - 14 * g.u, Math.max(g.r * 0.5, 4)); ctx.fill(); sLine(d, g, P, cfg.status, f.x + 30 * g.u, f.b - st + 14 * g.u, f.w - 60 * g.u, { start: 48, min: 20, upper: true, color: P.onAccent, align: 'center', boxH: st - 14 * g.u }); }
  });

  /* 13 — Face-off */
  defineLayout(F, 'face-off', 'Face-off', 'Two sides head to head with a share bar (polls, votes, rivals).', { photo: 'none', uses: ['headline', 'teamA', 'teamB', 'scoreA', 'scoreB', 'status', 'label', 'dateISO'], defaults: { label: 'HEAD TO HEAD' }, sample: { label: 'HEAD TO HEAD', headline: 'Runoff poll: who leads?', teamA: 'Adaeze Eze', teamB: 'Bayo Lawal', scoreA: '52%', scoreB: '48%', status: 'MARGIN OF ERROR ±3' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P), av = f.b - f.y; let y = f.y; y = sText(d, g, P, cfg.headline, f.x, y, f.w, 170 * g.u, { kind: 'head', weight: 800, start: 76, min: 28, upper: true, lh: 1, label: 'Title', maxLines: 2 }).bottom + 30 * g.u;
    const a = Math.max(num(cfg.scoreA), 0), b2 = Math.max(num(cfg.scoreB), 0), tot = a + b2 || 1, h = f.b - y - (cfg.status ? 80 * g.u : 0), colW = f.w / 2 - 20 * g.u;
    [[cfg.teamA, cfg.scoreA, f.x, 'left'], [cfg.teamB, cfg.scoreB, f.x + f.w / 2 + 20 * g.u, 'right']].forEach((t, i) => { const al = i ? 'right' : 'left', x = t[2];
      sText(d, g, P, t[0], x, y, colW, h * 0.28, { kind: 'head', weight: 800, start: 56, min: 20, upper: true, align: al, lh: 1.02, label: 'Name', maxLines: 2 });
      sLine(d, g, P, t[1], x, y + h * 0.28, colW, { start: 300, min: 60, align: al, color: i ? P.ink : (P.accent === P.bg ? P.ink : P.accent), boxH: h * 0.48 }); });
    const by = y + h * 0.8, bh = 46 * g.u; ctx.fillStyle = P.panel; rr(ctx, f.x, by, f.w, bh, bh / 2); ctx.fill(); ctx.fillStyle = P.accent; rr(ctx, f.x, by, Math.max(bh, f.w * (a / tot)), bh, bh / 2); ctx.fill();
    sLine(d, g, P, cfg.status, f.x, f.b - 60 * g.u, f.w, { kind: 'body', weight: 700, start: 28, align: 'center', color: P.sub, upper: true });
  });

  /* 14 — Decision Stamp */
  defineLayout(F, 'decision-stamp', 'Decision Stamp', 'A bold stamp (PASSED, REJECTED, CONFIRMED…) over the headline. Photo optional.', { photo: 'optional', uses: ['status', 'headline', 'summary', 'label', 'dateISO'], defaults: { label: 'BREAKING' }, sample: { label: 'BREAKING', status: 'PASSED', headline: 'Senate approves the 2027 budget after marathon session', summary: 'The vote was 71 to 28.' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P, { photoBg: true }), av = f.b - f.y;
    const sh = av * (g.land ? 0.5 : 0.3), t = String(cfg.status || '').trim().toUpperCase();
    if (t) { ctx.save(); ctx.translate(W / 2, f.y + sh / 2 + 10 * g.u); ctx.rotate(-0.07); const s = 190 * g.u; ctx.font = d.font('head', s, 800); const tw = Math.min(ctx.measureText(t).width + 100 * g.u, f.w - 40 * g.u), bh = Math.min(sh, s * 1.5);
      ctx.strokeStyle = P.accent; ctx.lineWidth = 14 * g.u; rr(ctx, -tw / 2, -bh / 2, tw, bh, Math.max(g.r * 0.5, 6)); ctx.stroke(); ctx.fillStyle = P.accent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(fitOne(d, t, tw - 100 * g.u, 'head', 800, s, 40 * g.u), 0, 6 * g.u); ctx.restore(); }
    sStack(d, g, P, { x: f.x, y: f.y + sh + 40 * g.u, w: f.w, h: f.b - f.y - sh - 40 * g.u }, { head: { text: cfg.headline, start: 96, min: 34 }, body: { text: cfg.summary, start: 34, maxH: 190 }, align: 'center' }, 'top');
  });

  /* 15 — Live Timeline */
  defineLayout(F, 'timeline', 'Live Timeline', 'Time-stamped updates down a line: live blogs, match events, results as they come.', { photo: 'none', uses: ['headline', 'rows', 'label', 'dateISO'], defaults: { label: 'LIVE UPDATES' }, sample: { label: 'LIVE UPDATES', headline: 'Election day as it happened', rows: '08:00 | Polls open across the state\n10:30 | Long queues reported in Ikeja\n13:15 | INEC confirms card readers working\n16:00 | Voting ends; counting begins' } }, function (d, g, P) {
    const { ctx, cfg } = d, f = frame(d, g, P, { labelStyle: 'tag' }), rows = studioRows(cfg, 6); let y = f.y; y = sText(d, g, P, cfg.headline, f.x, y, f.w, 170 * g.u, { kind: 'head', weight: 800, start: 76, min: 28, upper: true, lh: 1, label: 'Title', maxLines: 2 }).bottom + 30 * g.u;
    const rh = Math.min(170 * g.u, (f.b - y) / Math.max(rows.length, 1)), lx = f.x + 170 * g.u; ctx.fillStyle = P.line; ctx.fillRect(lx - 2 * g.u, y, 4 * g.u, rh * rows.length - rh * 0.35);
    rows.forEach((r, i) => { const ry = y + i * rh; sLine(d, g, P, r[0], f.x, ry, 130 * g.u, { start: rh * 0.3, min: 16, align: 'right', color: P.accent === P.bg ? P.ink : P.accent }); ctx.fillStyle = P.accent; ctx.beginPath(); ctx.arc(lx, ry + rh * 0.16, 12 * g.u, 0, 7); ctx.fill();
      sText(d, g, P, r[1] || '', lx + 40 * g.u, ry - 4 * g.u, f.x + f.w - lx - 40 * g.u, rh * 0.86, { kind: 'body', weight: 600, start: rh * 0.3, min: 18, lh: 1.2, label: 'Update', maxLines: 3 }); });
  });

  /* 16 — Key Numbers */
  defineLayout(F, 'key-numbers', 'Key Numbers', 'A grid of up to six figures with labels (budget lines, vote counts, quarterly results).', { photo: 'none', uses: ['headline', 'rows', 'summary', 'label', 'dateISO'], defaults: { label: 'KEY NUMBERS' }, sample: { label: 'KEY NUMBERS', headline: '2027 budget at a glance', rows: 'Total | ₦54.9tn\nDeficit | ₦13.8tn\nCapital | ₦22.1tn\nRecurrent | ₦18.4tn', summary: 'Source: Ministry of Budget' } }, function (d, g, P) {
    const { ctx, cfg } = d, f = frame(d, g, P), rows = studioRows(cfg, 6); let y = f.y; y = sText(d, g, P, cfg.headline, f.x, y, f.w, 170 * g.u, { kind: 'head', weight: 800, start: 80, min: 28, upper: true, lh: 1, label: 'Title', maxLines: 2 }).bottom + 30 * g.u;
    const note = (cfg.summary || '').trim() ? 56 * g.u : 0, cols = g.land ? 3 : 2, n = Math.max(rows.length, 1), rws = Math.ceil(n / cols), gap = 22 * g.u, cw = (f.w - gap * (cols - 1)) / cols, ch = Math.min(300 * g.u, (f.b - note - y - gap * (rws - 1)) / rws);
    rows.forEach((r, i) => { const cx = f.x + (i % cols) * (cw + gap), cy = y + Math.floor(i / cols) * (ch + gap); ctx.fillStyle = P.panel; rr(ctx, cx, cy, cw, ch, Math.max(g.r * 0.6, 4)); ctx.fill(); ctx.fillStyle = P.accent; ctx.fillRect(cx, cy + ch * 0.18, 10 * g.u, ch * 0.64);
      sLine(d, g, P, r[1] || '', cx + 34 * g.u, cy + ch * 0.12, cw - 56 * g.u, { start: ch * 0.36, min: 20, color: P.ink }); sLine(d, g, P, r[0], cx + 34 * g.u, cy + ch * 0.62, cw - 56 * g.u, { kind: 'body', weight: 600, start: ch * 0.15, min: 14, color: P.sub, upper: true }); });
    if (note) sLine(d, g, P, cfg.summary, f.x, f.b - note + 20 * g.u, f.w, { kind: 'body', weight: 500, start: 26, min: 16, color: P.sub });
  });
})();
