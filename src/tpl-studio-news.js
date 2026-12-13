/* Graphic Studio — family 1: News core (10 layouts x 4 tones = 40 templates). Every layout adapts to Portrait, Story, Square and Landscape. */
(function () {
  const F = 'news';
  const topFade = (d, g, h) => sFade(d, 0, 0, d.W, h * g.u, '#000000', 0.62, 0, 'down');
  const footH = (g, d) => Math.max(120 * g.u * (d.b.showQR && (d.cfg.url || d.b.qrDefault) && d.cfg.qr !== false ? 1 : 0.4), 44 * g.u);

  /* 1 — Hero Overlay: full-bleed photo, text on a fade */
  defineLayout(F, 'overlay', 'Hero Overlay', 'Full-bleed photo with the story set on a colour fade.', { photo: 'required' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sPhoto(d, 0, 0, W, H); topFade(d, g, 260);
    if (g.land) { const gr = ctx.createLinearGradient(0, 0, W * 0.78, 0); gr.addColorStop(0, hexA(P.bg, 0.97)); gr.addColorStop(0.7, hexA(P.bg, 0.9)); gr.addColorStop(1, hexA(P.bg, 0)); ctx.fillStyle = gr; ctx.fillRect(0, 0, W * 0.78, H); }
    else { const y0 = H * 0.3, gr = ctx.createLinearGradient(0, y0, 0, H); gr.addColorStop(0, hexA(P.bg, 0)); gr.addColorStop(0.22, hexA(P.bg, 0.86)); gr.addColorStop(1, hexA(P.bg, 0.97)); ctx.fillStyle = gr; ctx.fillRect(0, y0, W, H - y0); }
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 330 * g.u, 90 * g.u, 'left', true);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, g.land ? W * 0.5 - g.m : W - 2 * g.m, { color: P.sub });
    const bx = g.left, bw = g.land ? W * 0.5 - g.m : W - 2 * g.m, by = g.land ? g.top + 70 * g.u : H * 0.46, bh = fy - 30 * g.u - by;
    sStack(d, g, P, { x: bx, y: by, w: bw, h: bh }, { label: cfg.label ? { text: cfg.label, style: 'tag', size: 32 } : null, head: { text: cfg.headline, start: 124, min: 46 }, body: { text: cfg.summary, start: 36, maxH: 240 } }, 'bottom');
  });

  /* 2 — Split Panel: photo on one side, solid panel on the other */
  defineLayout(F, 'split', 'Split Panel', 'Photo and a solid text panel with an accent bar.', { photo: 'required' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); const bar = 14 * g.u;
    let px, py, pw, ph, tx, ty, tw, th;
    if (g.land) { pw = W * 0.5; px = W - pw; py = 0; ph = H; sPhoto(d, px, py, pw, ph); topFade(d, g, 200); ctx.fillStyle = P.accent; ctx.fillRect(px - bar, 0, bar, H); tx = g.left; ty = g.top + 90 * g.u; tw = W - pw - g.m * 2 - bar; th = 0; }
    else { ph = H * (g.tall ? 0.45 : 0.5); sPhoto(d, 0, 0, W, ph); topFade(d, g, 240); ctx.fillStyle = P.accent; ctx.fillRect(0, ph, W, bar); tx = g.left; ty = ph + bar + 40 * g.u; tw = W - 2 * g.m; }
    sLogo(d, g, P, g.land ? g.left : g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', !g.land);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, tx, fy, tw);
    sStack(d, g, P, { x: tx, y: ty, w: tw, h: fy - 24 * g.u - ty }, { label: cfg.label ? { text: cfg.label, style: 'bar', size: 30 } : null, head: { text: cfg.headline, start: 112, min: 42 }, body: { text: cfg.summary, start: 34, maxH: 230 } }, 'top');
  });

  /* 3 — Headline Card: a floating card over the photo */
  defineLayout(F, 'card', 'Headline Card', 'A rounded card floats over a full-bleed photo.', { photo: 'required' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sPhoto(d, 0, 0, W, H); topFade(d, g, 240); sLogo(d, g, P, g.right, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'right', true);
    const cx = g.left, cw = g.land ? W * 0.47 : W - 2 * g.m, cy = g.land ? g.m : H * (g.tall ? 0.45 : 0.46), ch = (g.land ? H - 2 * g.m : g.bottom - cy), pad = 44 * g.u;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 40 * g.u; ctx.shadowOffsetY = 12 * g.u; ctx.fillStyle = P.bg; rr(ctx, cx, cy, cw, ch, Math.max(g.r, 6)); ctx.fill(); ctx.restore();
    ctx.fillStyle = P.accent; rr(ctx, cx, cy, cw, 12 * g.u, [Math.max(g.r, 6), Math.max(g.r, 6), 0, 0]); ctx.fill();
    const fh = footH(g, d) * 0.8, fy = cy + ch - pad - fh; sFooter(d, g, P, cx + pad, fy, cw - 2 * pad, { qr: 96 });
    sStack(d, g, P, { x: cx + pad, y: cy + pad + 12 * g.u, w: cw - 2 * pad, h: fy - 20 * g.u - (cy + pad + 12 * g.u) }, { label: cfg.label ? { text: cfg.label, style: 'pill', size: 28 } : null, head: { text: cfg.headline, start: 100, min: 40 }, body: { text: cfg.summary, start: 32, maxH: 200 } }, 'top');
  });

  /* 4 — Poster Type: giant headline, photo as a strip */
  defineLayout(F, 'poster', 'Poster Type', 'A huge headline leads; the photo is a supporting strip.', { photo: 'optional' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sLogo(d, g, P, g.left, g.top - g.m * 0.3, 300 * g.u, 84 * g.u, 'left', false);
    if (cfg.label) sLabel(d, g, P, g.right - 520 * g.u, g.top - g.m * 0.1, cfg.label, 'plain', { size: 30, maxW: 520 * g.u });
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    if (g.land) {
      const pw = W * 0.34, px = W - g.m - pw, py = g.top + 120 * g.u, ph = fy - 30 * g.u - py; sPhoto(d, px, py, pw, ph, { r: g.r });
      const bx = g.left, bw = px - 50 * g.u - bx, by = g.top + 120 * g.u; ctx.fillStyle = P.accent; ctx.fillRect(bx, by - 28 * g.u, 120 * g.u, 10 * g.u);
      sStack(d, g, P, { x: bx, y: by, w: bw, h: fy - 30 * g.u - by }, { head: { text: cfg.headline, start: 150, min: 48 }, body: { text: cfg.summary, start: 34, maxH: 200 } }, 'top'); return;
    }
    const ph = H * (g.tall ? 0.27 : 0.27), py = fy - 30 * g.u - ph; sPhoto(d, g.left, py, W - 2 * g.m, ph, { r: g.r });
    const by = g.top + 130 * g.u; ctx.fillStyle = P.accent; ctx.fillRect(g.left, by - 30 * g.u, 140 * g.u, 12 * g.u);
    sStack(d, g, P, { x: g.left, y: by, w: W - 2 * g.m, h: py - 40 * g.u - by }, { head: { text: cfg.headline, start: 170, min: 50 }, body: { text: cfg.summary, start: 36, maxH: 170 } }, 'top');
  });

  /* 5 — Editorial Serif: magazine front page */
  defineLayout(F, 'editorial', 'Editorial Serif', 'Serif headline, ruled masthead and a framed photo.', { photo: 'optional' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); const name = (d.b.outletName || '').trim();
    const mw = g.land ? W * 0.5 - g.m : W - 2 * g.m; let mx = g.left;
    ctx.save(); ctx.fillStyle = P.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; const ms = 46 * g.u;
    ctx.font = d.serif(ms, 800); const nm = name ? fitOne({ ctx, font: (k, s, w, i) => d.serif(s, w, i) }, name.toUpperCase(), (g.land ? W - 2 * g.m : mw), 'head', 800, ms, 24 * g.u, false) : ''; ctx.font = d.serif(ms, 800);
    if (nm) ctx.fillText(nm, W / 2, g.top - g.m * 0.2); ctx.restore();
    const ry = g.top + ms * 1.35; sRule(d, g.left, ry, W - 2 * g.m, P.ink, 4 * g.u); sRule(d, g.left, ry + 10 * g.u, W - 2 * g.m, P.ink, 1.5 * g.u);
    const fh = footH(g, d), fy = g.bottom - fh; sRule(d, g.left, fy - 18 * g.u, W - 2 * g.m, P.line, 2 * g.u); sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    const top = ry + 44 * g.u;
    if (g.land) {
      const pw = W * 0.44, ph = fy - 40 * g.u - top; sPhoto(d, g.left, top, pw, ph); ctx.strokeStyle = P.ink; ctx.lineWidth = 2 * g.u; ctx.strokeRect(g.left, top, pw, ph);
      const tx = g.left + pw + 56 * g.u; sStack(d, g, P, { x: tx, y: top, w: W - g.m - tx, h: ph }, { label: cfg.label ? { text: cfg.label, style: 'plain', size: 28 } : null, head: { text: cfg.headline, serif: true, start: 96, min: 38 }, body: { text: cfg.summary, start: 32, maxH: 260, italic: true } }, 'middle'); return;
    }
    const ph = (fy - 18 * g.u - top) * (g.tall ? 0.42 : 0.46); sPhoto(d, g.left, top, W - 2 * g.m, ph); ctx.strokeStyle = P.ink; ctx.lineWidth = 2 * g.u; ctx.strokeRect(g.left, top, W - 2 * g.m, ph);
    const ty = top + ph + 38 * g.u; sStack(d, g, P, { x: g.left, y: ty, w: W - 2 * g.m, h: fy - 40 * g.u - ty }, { label: cfg.label ? { text: cfg.label, style: 'plain', size: 28 } : null, head: { text: cfg.headline, serif: true, start: 104, min: 40 }, body: { text: cfg.summary, start: 34, maxH: 230, italic: true }, align: 'center' }, 'top');
  });

  /* 6 — Breaking Banner: slanted band cuts across the photo */
  defineLayout(F, 'banner', 'Breaking Banner', 'A slanted label band across the photo, headline underneath.', { photo: 'required' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); const lab = (cfg.label || '').toUpperCase();
    let ph, bandY, tx, ty, tw;
    if (g.land) { const pw = W * 0.56; sPhoto(d, 0, 0, pw, H); topFade(d, g, 200); tx = pw + 56 * g.u; tw = W - g.m - tx; ty = g.top + 150 * g.u; bandY = g.top + 20 * g.u; }
    else { ph = H * (g.tall ? 0.5 : 0.56); sPhoto(d, 0, 0, W, ph); topFade(d, g, 240); bandY = ph - 44 * g.u; tx = g.left; tw = W - 2 * g.m; ty = ph + 100 * g.u; }
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', true);
    if (lab) { const bh = 92 * g.u, sk = 40 * g.u, bx = g.land ? tx - 20 * g.u : -sk, bw = g.land ? tw + 60 * g.u : Math.min(W * 0.78, 880 * g.u);
      ctx.save(); ctx.fillStyle = P.accent; para(ctx, bx, bandY, bw, bh, sk); ctx.fill(); ctx.fillStyle = hexA('#000000', 0.18); para(ctx, bx + bw - 26 * g.u, bandY, 26 * g.u, bh, sk); ctx.fill();
      ctx.fillStyle = P.onAccent; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const fs = fitOne(d, lab, bw - 120 * g.u, 'head', 800, 56 * g.u, 22 * g.u, true); ctx.font = d.font('head', 56 * g.u, 800, true); ctx.fillText(fs, bx + (g.land ? 36 * g.u : sk + g.m), bandY + bh / 2 + 2); ctx.restore(); if (g.land) ty = bandY + bh + 50 * g.u; }
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, tx, fy, tw);
    sStack(d, g, P, { x: tx, y: ty, w: tw, h: fy - 24 * g.u - ty }, { head: { text: cfg.headline, start: 108, min: 42 }, body: { text: cfg.summary, start: 34, maxH: 220 } }, 'top');
  });

  /* 7 — Circle Spotlight */
  defineLayout(F, 'circle', 'Circle Spotlight', 'A round photo with an accent ring and centred headline.', { photo: 'required' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P);
    const D = g.land ? H * 0.74 : Math.min(W * 0.72, H * (g.tall ? 0.36 : 0.4)), cx = g.land ? W - g.m - D / 2 - 40 * g.u : W / 2, cy = g.land ? H / 2 : g.top + 70 * g.u + D / 2 + 30 * g.u;
    ctx.save(); ctx.strokeStyle = P.line; ctx.lineWidth = 2 * g.u; [1.22, 1.42, 1.66].forEach(k => { ctx.beginPath(); ctx.arc(cx, cy, D / 2 * k, 0, 7); ctx.stroke(); }); ctx.restore();
    ctx.fillStyle = P.accent; ctx.beginPath(); ctx.arc(cx, cy, D / 2 + 18 * g.u, 0, 7); ctx.fill();
    sPhoto(d, cx - D / 2, cy - D / 2, D, D, { path: () => { ctx.beginPath(); ctx.arc(cx, cy, D / 2, 0, 7); ctx.closePath(); } });
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', false);
    const fh = footH(g, d), fy = g.bottom - fh; const tx = g.left, tw = g.land ? cx - D / 2 - 90 * g.u - g.left : W - 2 * g.m;
    sFooter(d, g, P, g.left, fy, g.land ? tw : W - 2 * g.m);
    const ty = g.land ? g.top + 120 * g.u : cy + D / 2 + 60 * g.u;
    sStack(d, g, P, { x: tx, y: ty, w: tw, h: fy - 24 * g.u - ty }, { label: cfg.label ? { text: cfg.label, style: 'pill', size: 28 } : null, head: { text: cfg.headline, start: 104, min: 40 }, body: { text: cfg.summary, start: 32, maxH: 200 }, align: g.land ? 'left' : 'center' }, g.land ? 'middle' : 'top');
  });

  /* 8 — Gallery Frame: photo inside a printed-style frame */
  defineLayout(F, 'frame', 'Gallery Frame', 'A framed photo with the label hanging off the frame.', { photo: 'required' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); const t = 16 * g.u;
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', false);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    let fx = g.left, fy0 = g.top + 100 * g.u, fw, fhh, tx, ty, tw;
    if (g.land) { fw = W * 0.5; fhh = fy - 30 * g.u - fy0; tx = fx + fw + 60 * g.u; tw = W - g.m - tx; ty = fy0 + 40 * g.u; }
    else { fw = W - 2 * g.m; fhh = (fy - 30 * g.u - fy0) * (g.tall ? 0.5 : 0.56); tx = g.left; tw = fw; ty = fy0 + fhh + 80 * g.u; }
    ctx.fillStyle = P.accent; rr(ctx, fx, fy0, fw, fhh, g.r * 0.4); ctx.fill(); ctx.fillStyle = P.bg; ctx.fillRect(fx + t, fy0 + t, fw - 2 * t, fhh - 2 * t);
    sPhoto(d, fx + t * 1.6, fy0 + t * 1.6, fw - t * 3.2, fhh - t * 3.2, {});
    if (cfg.label) { sLabel(d, g, P, fx + 40 * g.u, fy0 + fhh - 26 * g.u * 1.5, cfg.label, 'bar', { size: 30 }); }
    sStack(d, g, P, { x: tx, y: ty, w: tw, h: fy - 24 * g.u - ty }, { head: { text: cfg.headline, start: 100, min: 40 }, body: { text: cfg.summary, start: 32, maxH: 220 }, align: g.land ? 'left' : 'center' }, 'top');
  });

  /* 9 — Ticker Strip: dimmed photo, centred headline, news ticker along the bottom */
  defineLayout(F, 'ticker', 'Ticker Strip', 'Dimmed full-bleed photo with a broadcast-style ticker.', { photo: 'required' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sPhoto(d, 0, 0, W, H); ctx.fillStyle = hexA(P.tone === 'light' ? '#ffffff' : P.bg, P.tone === 'light' ? 0.62 : 0.66); ctx.fillRect(0, 0, W, H);
    sLogo(d, g, P, W / 2, g.top - g.m * 0.4, 340 * g.u, 90 * g.u, 'center', false);
    const th = 150 * g.u, ty = g.bottom - th + (g.tall ? 40 * g.u : g.m * 0.5), tyy = Math.min(H - th, ty);
    ctx.fillStyle = P.accent; ctx.fillRect(0, tyy, W, th); ctx.fillStyle = hexA('#000000', 0.18); ctx.fillRect(0, tyy, W, 8 * g.u);
    ctx.save(); ctx.fillStyle = P.onAccent; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; const lab = (cfg.label || 'NEWS').toUpperCase(); let x = g.left; const ls = 52 * g.u;
    ctx.font = d.font('head', ls, 800, true); const lw = Math.min(ctx.measureText(lab).width, W * 0.36); ctx.fillText(fitOne(d, lab, lw, 'head', 800, ls, 22 * g.u, true), x, tyy + th * 0.5 + 2);
    x += lw + 36 * g.u; ctx.globalAlpha = 0.55; for (let i = 0; i < 3; i++) { para(ctx, x + i * 22 * g.u, tyy + th * 0.28, 10 * g.u, th * 0.44, 10 * g.u); ctx.fill(); } ctx.globalAlpha = 1; x += 90 * g.u;
    const meta = [cfg.dateISO ? Dt.short(cfg.dateISO) : '', studioHandle(d)].filter(Boolean).join('  ·  '); ctx.font = d.font('body', 32 * g.u, 700); ctx.textAlign = 'right';
    if (meta) ctx.fillText(fitOne(d, meta, W - x - g.m - 20 * g.u, 'body', 700, 32 * g.u, 18 * g.u), W - g.m, tyy + th / 2 + 2); ctx.restore();
    const by = g.top + 130 * g.u, bh = tyy - 40 * g.u - by; sStack(d, g, P, { x: g.left, y: by, w: W - 2 * g.m, h: bh }, { label: null, head: { text: cfg.headline, start: 150, min: 48 }, body: { text: cfg.summary, start: 36, maxH: 200 }, align: 'center' }, 'middle');
  });

  /* 10 — Minimal Type: text-first card; the photo is optional */
  defineLayout(F, 'minimal', 'Minimal Type', 'Text-first card with bold type. Works with or without a photo.', { photo: 'none' }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P);
    ctx.save(); ctx.fillStyle = P.accent; ctx.globalAlpha = 0.14; for (let i = 0; i < 6; i++) { para(ctx, W - (260 - i * 38) * g.u * (g.land ? 1.6 : 1) - 60 * g.u, 0, 18 * g.u, H * (g.land ? 1 : 0.34), 80 * g.u); ctx.fill(); } ctx.restore();
    ctx.fillStyle = P.accent; ctx.fillRect(g.left, g.top - g.m * 0.2, 14 * g.u, g.land ? 340 * g.u : 280 * g.u);
    const hasPhoto = !!d.imgs[0]; d.cfg.noPhotoWarn = true;
    sLogo(d, g, P, g.right, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'right', false);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    let bw = W - 2 * g.m - 40 * g.u, bx = g.left + 40 * g.u, by = g.top + 20 * g.u, bh = fy - 40 * g.u - by;
    if (hasPhoto) { if (g.land) { const pw = W * 0.28; sPhoto(d, W - g.m - pw, g.top + 110 * g.u, pw, bh - 110 * g.u, { r: g.r }); bw = W - g.m - pw - 60 * g.u - bx; } else { const ph = bh * 0.3; sPhoto(d, bx, by + bh - ph, bw, ph, { r: g.r }); bh -= ph + 36 * g.u; } }
    sStack(d, g, P, { x: bx, y: by, w: bw, h: bh }, { label: cfg.label ? { text: cfg.label, style: 'plain', size: 32 } : null, head: { text: cfg.headline, start: 150, min: 46 }, body: { text: cfg.summary, start: 38, maxH: 260 } }, 'middle');
  });
})();
