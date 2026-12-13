/* Graphic Studio — family 4: Announcements & promo (20 layouts x 4 tones = 80 templates). */
(function () {
  const F = 'promo', ink = (P) => (P.accent === P.bg ? P.ink : P.accent);
  const footH = (g, d) => Math.max(120 * g.u * (d.b.showQR && (d.cfg.url || d.b.qrDefault) && d.cfg.qr !== false ? 1 : 0.4), 44 * g.u);
  const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /* bg, logo, label, footer; returns the free content area */
  function frame(d, g, P, o) {
    o = o || {}; const { W, cfg } = d; d.cfg.noPhotoWarn = true; sBg(d, P);
    if (o.photoBg && d.imgs[0]) { sPhoto(d, 0, 0, W, d.H); d.ctx.fillStyle = hexA(P.bg, o.dim || 0.84); d.ctx.fillRect(0, 0, W, d.H); }
    if (!o.noLogo) sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', false);
    const fh = footH(g, d), fy = g.bottom - fh; if (!o.noFooter) sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    let y = g.top + 96 * g.u;
    if (cfg.label && !o.noLabel) {
      if (g.land) { const ctx = d.ctx, sz = 28 * g.u; ctx.save(); ctx.font = d.font('head', sz, 800); const tw = Math.min(ctx.measureText(String(cfg.label).toUpperCase()).width, 560 * g.u) + sz * 1.2; ctx.restore(); sLabel(d, g, P, g.right - tw, g.top - g.m * 0.3, cfg.label, o.labelStyle || 'bar', { size: 28 }); y = g.top + 70 * g.u; }
      else { const l = sLabel(d, g, P, g.left, y, cfg.label, o.labelStyle || 'bar', { size: 28 }); y += l.h + 30 * g.u; }
    }
    return { x: g.left, w: W - 2 * g.m, y, b: fy - 24 * g.u, fy };
  }
  /* call-to-action button; align 'left' (x = left edge) | 'center' (x = centre) | 'right'. returns {w,h} */
  function cta(d, g, P, x, y, text, o) {
    o = o || {}; const t = String(text || '').trim(); if (!t) return { w: 0, h: 0 }; const ctx = d.ctx, s = (o.size || 36) * g.u; ctx.save(); ctx.font = d.font('head', s, 800); const T = t.toUpperCase(), w = Math.min(ctx.measureText(T).width + s * 2.2, (o.maxW || 760) * g.u), h = s * 1.9;
    const x0 = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x; ctx.fillStyle = o.bg || P.accent; rr(ctx, x0, y, w, h, o.square ? Math.max(g.r * 0.5, 4) : h / 2); ctx.fill();
    ctx.fillStyle = o.fg || P.onAccent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(fitOne(d, T, w - s * 1.4, 'head', 800, s, 16 * g.u), x0 + w / 2, y + h / 2 + 1); ctx.restore(); return { w, h };
  }
  const contact = (d, g, P, x, y, w, align, o) => sLine(d, g, P, d.cfg.contact, x, y, w, Object.assign({ kind: 'body', weight: 600, start: 30, min: 16, color: P.sub, align: align || 'left' }, o || {}));
  /* bullet list of lines (rows[0]) — returns bottom y */
  function bullets(d, g, P, x, y, w, h, rows, o) {
    o = o || {}; const n = Math.max(rows.length, 1), rh = Math.min((o.rh || 84) * g.u, h / n), ctx = d.ctx;
    rows.forEach((r, i) => { const ry = y + i * rh; ctx.fillStyle = P.accent; ctx.beginPath(); ctx.arc(x + 12 * g.u, ry + rh * 0.42, Math.min(11 * g.u, rh * 0.14), 0, 7); ctx.fill(); sLine(d, g, P, r.filter(Boolean).join('  ·  '), x + 44 * g.u, ry, w - 44 * g.u, { kind: 'body', weight: 600, start: rh * 0.42, min: 16, boxH: rh * 0.84, color: o.color || P.ink }); });
    return y + rh * rows.length;
  }
  /* when / venue lines with accent dots */
  const info = (d, g, P, x, y, w, o) => { o = o || {}; const items = [d.cfg.when, d.cfg.venue].filter(s => (s || '').trim()).map(s => [s]); return items.length ? bullets(d, g, P, x, y, w, 200 * g.u, items, { rh: (o.rh || 76), color: o.color }) : y; };
  const A = (d, g, f, tx, ty, tw, th) => ({ x: tx, y: ty, w: tw, h: th });

  /* 1 — Formal Notice */
  defineLayout(F, 'notice-formal', 'Formal Notice', 'Double-ruled public notice with a signature block.', { photo: 'none', uses: ['headline', 'summary', 'person', 'role', 'contact', 'label', 'dateISO'], defaults: { label: 'PUBLIC NOTICE' }, sample: { label: 'PUBLIC NOTICE', headline: 'Notice of scheduled water supply interruption', summary: 'Residents of Zones A and B are advised that supply will be interrupted on Saturday from 8 AM to 4 PM for maintenance. We regret any inconvenience.' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; d.cfg.noPhotoWarn = true; sBg(d, P); const m = g.m * 0.55; ctx.strokeStyle = P.ink; ctx.lineWidth = 4 * g.u; ctx.strokeRect(m, m + g.safeT * 0.4, W - 2 * m, H - 2 * m - g.safeT * 0.4 - g.safeB * 0.4); ctx.lineWidth = 1.5 * g.u; ctx.strokeRect(m + 14 * g.u, m + 14 * g.u + g.safeT * 0.4, W - 2 * m - 28 * g.u, H - 2 * m - 28 * g.u - g.safeT * 0.4 - g.safeB * 0.4);
    const x = g.left + (g.land ? 120 : 20) * g.u, w = W - 2 * x; let y = g.top + 40 * g.u;
    sLogo(d, g, P, W / 2, y - 10 * g.u, 280 * g.u, 70 * g.u, 'center', false); y += 110 * g.u;
    if (cfg.label) { sLine(d, g, P, cfg.label, x, y, w, { kind: 'head', weight: 800, start: 40, align: 'center', color: ink(P), upper: true }); y += 70 * g.u; }
    sRule(d, W / 2 - 80 * g.u, y, 160 * g.u, P.ink, 3 * g.u); y += 36 * g.u;
    const bot = g.bottom - 20 * g.u - ((cfg.person || cfg.role) ? 150 * g.u : 0) - ((cfg.contact || '').trim() ? 60 * g.u : 0);
    sStack(d, g, P, { x, y, w, h: bot - y }, { head: { text: cfg.headline, serif: true, start: 84, min: 32, weight: 700 }, body: { text: cfg.summary, start: 36, maxH: 420 }, align: 'center', gap: 30 }, 'top');
    let by = g.bottom - 30 * g.u; if ((cfg.contact || '').trim()) { by -= 50 * g.u; contact(d, g, P, x, by, w, 'center'); }
    if ((cfg.person || cfg.role)) { const ph = sPersonH(d, g, w * 0.6, { size: 40 }) ; sPerson(d, g, P, x + w * 0.4, by - ph - 24 * g.u, w * 0.6, { align: 'right', size: 40, upper: false }); }
  });

  /* 2 — Bold Announcement */
  defineLayout(F, 'announce-bold', 'Bold Announcement', 'Headline on a big colour block with a button underneath.', { photo: 'none', uses: ['headline', 'summary', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'ANNOUNCEMENT' }, sample: { label: 'ANNOUNCEMENT', cta: 'Read more', headline: 'Registration for the new term opens Monday', summary: 'Parents can register online or at the school office from 8 AM.' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d, f = frame(d, g, P, { noLabel: true }); const on = P.onAccent;
    if (g.land) { const bw = f.w * 0.58, by = g.top + 90 * g.u; ctx.fillStyle = P.accent; rr(ctx, f.x, by, bw, f.fy - 30 * g.u - by, Math.max(g.r, 6)); ctx.fill(); if (cfg.label) sLabel(d, g, { accent: on, onAccent: P.accent }, f.x + 40 * g.u, by + 40 * g.u, cfg.label, 'bar', { size: 26 });
      sText(d, g, P, cfg.headline, f.x + 40 * g.u, by + 120 * g.u, bw - 80 * g.u, f.fy - 30 * g.u - by - 160 * g.u, { kind: 'head', weight: 800, start: 100, min: 34, upper: true, lh: 1, color: on, valign: 'middle', label: 'Headline' });
      const tx = f.x + bw + 50 * g.u, tw = f.w - bw - 50 * g.u; const hb = sText(d, g, P, cfg.summary, tx, by + 30 * g.u, tw, 360 * g.u, { kind: 'body', weight: 500, start: 38, min: 20, color: P.sub, label: 'Summary' }); const ch = cta(d, g, P, tx, hb.bottom + 36 * g.u, cfg.cta); contact(d, g, P, tx, hb.bottom + 36 * g.u + ch.h + 24 * g.u, tw); return; }
    const bh = (f.fy - 30 * g.u - f.y) * 0.56; ctx.fillStyle = P.accent; rr(ctx, f.x, f.y, f.w, bh, Math.max(g.r, 6)); ctx.fill(); const pad = 40 * g.u; let hy = f.y + pad; if (cfg.label) { const l = sLabel(d, g, { accent: on, onAccent: P.accent }, f.x + pad, hy, cfg.label, 'bar', { size: 26 }); hy += l.h + 20 * g.u; }
    sText(d, g, P, cfg.headline, f.x + pad, hy, f.w - 2 * pad, f.y + bh - hy - pad, { kind: 'head', weight: 800, start: 120, min: 36, upper: true, lh: 1, color: on, valign: 'middle', label: 'Headline' });
    const sy = f.y + bh + 34 * g.u, hb = sText(d, g, P, cfg.summary, f.x, sy, f.w, 200 * g.u, { kind: 'body', weight: 500, start: 38, min: 20, color: P.sub, label: 'Summary' }); const ch = cta(d, g, P, f.x, Math.min(hb.bottom + 30 * g.u, f.fy - 150 * g.u), cfg.cta); contact(d, g, P, f.x + ch.w + 30 * g.u * (ch.w ? 1 : 0), Math.min(hb.bottom + 30 * g.u, f.fy - 150 * g.u) + ch.h / 2 - 16 * g.u, f.w - ch.w - 30 * g.u);
  });

  /* 3 — Notice Banner */
  defineLayout(F, 'notice-banner', 'Notice Banner', 'Full-width banner label, centred headline and bulleted points.', { photo: 'none', uses: ['headline', 'summary', 'rows', 'contact', 'label', 'dateISO'], defaults: { label: 'NOTICE' }, sample: { label: 'NOTICE', headline: 'Office hours during the holidays', rows: 'Closed 24 Dec to 2 Jan\nEmergency line stays open\nNormal hours resume 3 Jan' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P, { noLabel: true, noLogo: true }); const bh = 190 * g.u; ctx.fillStyle = P.accent; ctx.fillRect(0, 0, W, g.top + bh - g.m); sLogo(d, g, { tone: P.onAccent === '#ffffff' ? 'dark' : 'light' }, g.left, g.top - g.m * 0.4, 260 * g.u, 70 * g.u, 'left', true);
    sLine(d, g, P, cfg.label || 'NOTICE', 0, g.top + 60 * g.u, W, { start: 100, align: 'center', color: P.onAccent, upper: true });
    let y = g.top + bh + 20 * g.u; y = sText(d, g, P, cfg.headline, f.x, y, f.w, 340 * g.u, { kind: 'head', weight: 800, start: 88, min: 32, upper: true, lh: 1, align: 'center', label: 'Headline' }).bottom + 30 * g.u;
    const rows = studioRows(d.cfg, 6), cb = (cfg.contact || '').trim() ? 60 * g.u : 0; if (rows.length) y = bullets(d, g, P, f.x + 30 * g.u, y, f.w - 60 * g.u, f.fy - 30 * g.u - cb - y, rows, { rh: 96 }) + 10 * g.u; else sText(d, g, P, cfg.summary, f.x, y, f.w, f.fy - cb - y - 30 * g.u, { kind: 'body', weight: 500, start: 38, min: 20, align: 'center', color: P.sub, label: 'Summary' });
    contact(d, g, P, f.x, f.fy - 70 * g.u, f.w, 'center');
  });

  /* 4 — Advisory Card */
  defineLayout(F, 'advisory', 'Advisory Card', 'Warning triangle with a rounded card, for alerts and service updates.', { photo: 'none', uses: ['headline', 'summary', 'contact', 'label', 'dateISO'], defaults: { label: 'ADVISORY' }, sample: { label: 'ADVISORY', headline: 'Heavy rainfall expected: avoid low-lying areas', summary: 'Authorities urge residents near rivers and drains to move to higher ground and avoid unnecessary travel until Sunday.' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P, { noLabel: true }), S = 190 * g.u, cx = f.x + S / 2, cy = f.y + S / 2 + 10 * g.u;
    ctx.fillStyle = P.accent; ctx.beginPath(); ctx.moveTo(cx, cy - S / 2); ctx.lineTo(cx + S / 2, cy + S / 2 - 10 * g.u); ctx.lineTo(cx - S / 2, cy + S / 2 - 10 * g.u); ctx.closePath(); ctx.lineJoin = 'round'; ctx.lineWidth = 14 * g.u; ctx.strokeStyle = P.accent; ctx.stroke(); ctx.fill();
    ctx.save(); ctx.fillStyle = P.onAccent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = d.font('head', S * 0.55, 800); ctx.fillText('!', cx, cy + S * 0.14); ctx.restore();
    if (cfg.label) sLine(d, g, P, cfg.label, f.x + S + 40 * g.u, cy - 50 * g.u, f.w - S - 40 * g.u, { start: 78, min: 24, upper: true, color: ink(P), boxH: 100 * g.u });
    const cy2 = cy + S / 2 + 40 * g.u, ch = f.fy - 30 * g.u - cy2; ctx.fillStyle = P.panel; rr(ctx, f.x, cy2, f.w, ch, Math.max(g.r, 6)); ctx.fill(); ctx.fillStyle = P.accent; ctx.fillRect(f.x, cy2 + ch * 0.1, 12 * g.u, ch * 0.8);
    const cb = (cfg.contact || '').trim() ? 64 * g.u : 0;
    sStack(d, g, P, { x: f.x + 44 * g.u, y: cy2 + 36 * g.u, w: f.w - 88 * g.u, h: ch - 72 * g.u - cb }, { head: { text: cfg.headline, start: 84, min: 30 }, body: { text: cfg.summary, start: 34, maxH: 300 } }, 'top'); contact(d, g, P, f.x + 44 * g.u, cy2 + ch - 36 * g.u - 40 * g.u, f.w - 88 * g.u);
  });

  /* 5 — Press Statement */
  defineLayout(F, 'press-statement', 'Press Statement', 'Statement format: masthead, serif headline, body and signature.', { photo: 'none', uses: ['headline', 'summary', 'person', 'role', 'contact', 'label', 'dateISO'], defaults: { label: 'PRESS STATEMENT' }, sample: { label: 'PRESS STATEMENT', headline: 'Union calls off planned strike after talks', summary: 'The union said on Friday that it had reached an agreement with the employer after two days of negotiation and that work will resume on Monday.' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P, { noLabel: true }); ctx.fillStyle = P.accent; ctx.fillRect(f.x, f.y, 14 * g.u, f.fy - 30 * g.u - f.y);
    const x = f.x + 54 * g.u, w = f.w - 54 * g.u; let y = f.y; if (cfg.label) { sLine(d, g, P, cfg.label, x, y, w, { start: 40, upper: true, color: ink(P), min: 20 }); y += 72 * g.u; }
    const sig = (cfg.person || cfg.role) ? sPersonH(d, g, w, { size: 40, upper: false }) + 24 * g.u : 0, cb = (cfg.contact || '').trim() ? 56 * g.u : 0, bot = f.fy - 30 * g.u - sig - cb;
    sStack(d, g, P, { x, y, w, h: bot - y }, { head: { text: cfg.headline, serif: true, start: 88, min: 32, weight: 700 }, body: { text: cfg.summary, start: 36, maxH: 460 }, gap: 30 }, 'top');
    if (sig) sPerson(d, g, P, x, bot + 10 * g.u, w, { size: 40, upper: false }); contact(d, g, P, x, f.fy - 70 * g.u, w);
  });

  /* 6 — Event Poster */
  const EV = ['headline', 'when', 'venue', 'summary', 'cta', 'contact', 'label', 'dateISO'], EVS = { label: 'EVENT', cta: 'Register now', when: 'Sat 20 Dec · 10:00 AM', venue: 'Landmark Centre, Lagos', headline: 'Lagos Media Summit 2026' };
  defineLayout(F, 'event-poster', 'Event Poster', 'Photo, event title, date and venue, then a button.', { photo: 'required', uses: EV, defaults: { label: 'EVENT' }, sample: EVS }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); let tx, ty, tw;
    if (g.land) { const pw = W * 0.42; sPhoto(d, 0, 0, pw, H); sFade(d, 0, 0, pw, 200 * g.u, '#000', 0.55, 0, 'down'); ctx.fillStyle = P.accent; ctx.fillRect(pw, 0, 14 * g.u, H); tx = pw + 14 * g.u + 56 * g.u; tw = W - g.m - tx; ty = g.top + 70 * g.u; }
    else { const ph = H * (g.tall ? 0.4 : 0.42); sPhoto(d, 0, 0, W, ph); sFade(d, 0, 0, W, 240 * g.u, '#000', 0.55, 0, 'down'); ctx.fillStyle = P.accent; ctx.fillRect(0, ph, W, 14 * g.u); tx = g.left; tw = W - 2 * g.m; ty = ph + 14 * g.u + 34 * g.u; }
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', true); const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, tx, fy, tw);
    const ctaH = (cfg.cta || '').trim() ? 96 * g.u : 0, nInfo = [cfg.when, cfg.venue].filter(s => (s || '').trim()).length, ih = nInfo * 76 * g.u, cb = (cfg.contact || '').trim() ? 50 * g.u : 0;
    let by = fy - 26 * g.u; if (cb) { by -= cb; contact(d, g, P, tx, by + 4 * g.u, tw); } if (ctaH) { by -= ctaH + 6 * g.u; cta(d, g, P, tx, by, cfg.cta); } if (ih) { by -= ih + 18 * g.u; info(d, g, P, tx, by, tw); }
    sStack(d, g, P, { x: tx, y: ty, w: tw, h: by - 20 * g.u - ty }, { label: cfg.label ? { text: cfg.label, style: 'tag', size: 28 } : null, head: { text: cfg.headline, start: 100, min: 36 } }, 'top');
  });

  /* 7 — Date Block */
  defineLayout(F, 'event-date', 'Date Block', 'A giant date square beside the event title.', { photo: 'none', uses: ['headline', 'figure', 'figureLabel', 'when', 'venue', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'SAVE THE DATE' }, sample: { label: 'SAVE THE DATE', figure: '20', figureLabel: 'DEC', headline: 'Community clean-up day', when: 'Saturday · 9:00 AM', venue: 'Freedom Park', cta: 'Join us' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P); const S = g.land ? Math.min(f.b - f.y, 420 * g.u) : Math.min(f.w * 0.42, 380 * g.u), bx = f.x, by = f.y;
    ctx.fillStyle = P.accent; rr(ctx, bx, by, S, S, Math.max(g.r, 8)); ctx.fill(); sLine(d, g, P, cfg.figure, bx, by + S * 0.04, S, { start: 300, min: 60, align: 'center', color: P.onAccent, boxH: S * 0.66 }); sLine(d, g, P, cfg.figureLabel, bx, by + S * 0.66, S, { start: 90, min: 24, align: 'center', color: P.onAccent, upper: true, boxH: S * 0.3 });
    const tx = g.land ? bx + S + 60 * g.u : bx + S + 40 * g.u, tw = f.x + f.w - tx, ty = by;
    const hb = sText(d, g, P, cfg.headline, tx, ty, tw, g.land ? 330 * g.u : S, { kind: 'head', weight: 800, start: g.land ? 100 : 80, min: 28, upper: true, lh: 1, valign: g.land ? 'top' : 'middle', label: 'Headline', maxLines: 4 });
    let y = g.land ? hb.bottom + 30 * g.u : by + S + 40 * g.u, ix = g.land ? tx : f.x; y = info(d, g, P, ix, y, g.land ? tw : f.w) + 30 * g.u; const c = cta(d, g, P, ix, y, cfg.cta); contact(d, g, P, ix, y + c.h + 24 * g.u, g.land ? tw : f.w);
  });

  /* 8 — Ticket */
  defineLayout(F, 'event-ticket', 'Event Ticket', 'A ticket with a tear-off stub for price and button.', { photo: 'none', uses: ['headline', 'when', 'venue', 'figure', 'figureLabel', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'ADMIT ONE' }, sample: { label: 'ADMIT ONE', headline: 'Afrobeats Live', when: 'Fri 19 Dec · 7:00 PM', venue: 'Eko Convention Hall', figure: '₦5,000', figureLabel: 'Regular', cta: 'Get tickets' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P, { noLabel: true }), tw0 = f.w, th = f.fy - 20 * g.u - f.y, R = 34 * g.u; ctx.fillStyle = P.accent; rr(ctx, f.x, f.y, tw0, th, Math.max(g.r, 10)); ctx.fill();
    const stub = g.land ? tw0 * 0.3 : th * 0.3, sx = g.land ? f.x + tw0 - stub : f.x, sy = g.land ? f.y : f.y + th - stub;
    ctx.fillStyle = P.bg; if (g.land) { ctx.beginPath(); ctx.arc(sx, f.y, R, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(sx, f.y + th, R, 0, 7); ctx.fill(); } else { ctx.beginPath(); ctx.arc(f.x, sy, R, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(f.x + tw0, sy, R, 0, 7); ctx.fill(); }
    ctx.save(); ctx.strokeStyle = hexA(P.onAccent, 0.6); ctx.lineWidth = 4 * g.u; ctx.setLineDash([16 * g.u, 14 * g.u]); ctx.beginPath(); if (g.land) { ctx.moveTo(sx, f.y + R); ctx.lineTo(sx, f.y + th - R); } else { ctx.moveTo(f.x + R, sy); ctx.lineTo(f.x + tw0 - R, sy); } ctx.stroke(); ctx.restore();
    const on = P.onAccent, pad = 44 * g.u, mw = g.land ? tw0 - stub - 2 * pad : tw0 - 2 * pad, mh = g.land ? th - 2 * pad : th - stub - 2 * pad; let y = f.y + pad;
    if (cfg.label) { sLine(d, g, P, cfg.label, f.x + pad, y, mw, { start: 32, min: 16, upper: true, color: hexA(on, 0.8) }); y += 60 * g.u; }
    sText(d, g, P, cfg.headline, f.x + pad, y, mw, mh * 0.55, { kind: 'head', weight: 800, start: 110, min: 34, upper: true, lh: 1, color: on, label: 'Headline', maxLines: 3 });
    let iy = f.y + pad + mh - 150 * g.u; [cfg.when, cfg.venue].filter(s => (s || '').trim()).forEach(t => { sLine(d, g, P, t, f.x + pad, iy, mw, { kind: 'body', weight: 700, start: 38, min: 18, color: on }); iy += 70 * g.u; });
    const stx = g.land ? sx + 24 * g.u : f.x + pad, stw = g.land ? stub - 48 * g.u : tw0 - 2 * pad, sty = g.land ? f.y + th / 2 - 130 * g.u : sy + 36 * g.u;
    sLine(d, g, P, cfg.figure, stx, sty, stw, { start: 110, min: 34, color: on, align: g.land ? 'center' : 'left' }); sLine(d, g, P, cfg.figureLabel, stx, sty + 120 * g.u, stw, { kind: 'body', weight: 600, start: 30, min: 16, color: hexA(on, 0.85), align: g.land ? 'center' : 'left' });
    if ((cfg.cta || '').trim()) cta(d, g, P, g.land ? stx + stw / 2 : f.x + tw0 - pad, g.land ? sty + 190 * g.u : sty + 30 * g.u, cfg.cta, { align: g.land ? 'center' : 'right', bg: on, fg: P.accent, size: 30, maxW: g.land ? stw / g.u : 420 });
  });

  /* 9 — Event Overlay */
  defineLayout(F, 'event-overlay', 'Event Overlay', 'Full-bleed photo with the event title and info chips on a fade.', { photo: 'required', uses: EV, defaults: { label: 'EVENT' }, sample: EVS }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sPhoto(d, 0, 0, W, H); sFade(d, 0, 0, W, 240 * g.u, '#000', 0.6, 0, 'down');
    if (g.land) { const gr = ctx.createLinearGradient(0, 0, W * 0.78, 0); gr.addColorStop(0, hexA(P.bg, 0.97)); gr.addColorStop(0.7, hexA(P.bg, 0.9)); gr.addColorStop(1, hexA(P.bg, 0)); ctx.fillStyle = gr; ctx.fillRect(0, 0, W * 0.78, H); } else { const y0 = H * 0.3, gr = ctx.createLinearGradient(0, y0, 0, H); gr.addColorStop(0, hexA(P.bg, 0)); gr.addColorStop(0.22, hexA(P.bg, 0.86)); gr.addColorStop(1, hexA(P.bg, 0.97)); ctx.fillStyle = gr; ctx.fillRect(0, y0, W, H - y0); }
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', true); const fh = footH(g, d), fy = g.bottom - fh, bw = g.land ? W * 0.5 - g.m : W - 2 * g.m; sFooter(d, g, P, g.left, fy, bw);
    let by = fy - 26 * g.u; if ((cfg.cta || '').trim()) { by -= 96 * g.u; cta(d, g, P, g.left, by, cfg.cta); by -= 14 * g.u; }
    const chips = [cfg.when, cfg.venue].filter(s => (s || '').trim()); if (chips.length) { by -= 84 * g.u; let cx = g.left; chips.forEach(t => { ctx.save(); const s = 30 * g.u; ctx.font = d.font('body', s, 700); const w = Math.min(ctx.measureText(t).width + 50 * g.u, bw); ctx.fillStyle = P.panel; rr(ctx, cx, by, w, 70 * g.u, 35 * g.u); ctx.fill(); ctx.fillStyle = P.ink; ctx.textBaseline = 'middle'; ctx.fillText(fitOne(d, t, w - 40 * g.u, 'body', 700, s, 14 * g.u), cx + 25 * g.u, by + 36 * g.u); ctx.restore(); cx += w + 16 * g.u; if (cx > g.left + bw - 200 * g.u) { cx = g.left; by -= 80 * g.u; } }); by -= 14 * g.u; }
    const ty = g.land ? g.top + 80 * g.u : H * 0.44; sStack(d, g, P, { x: g.left, y: ty, w: bw, h: by - ty }, { label: cfg.label ? { text: cfg.label, style: 'tag', size: 28 } : null, head: { text: cfg.headline, start: 112, min: 40 } }, 'bottom');
  });

  /* 10 — Invitation */
  defineLayout(F, 'invitation', 'Invitation', 'Elegant centred invitation or save-the-date in serif type.', { photo: 'none', uses: ['headline', 'summary', 'when', 'venue', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'YOU ARE INVITED' }, sample: { label: 'YOU ARE INVITED', cta: 'RSVP by 10 Dec', headline: 'Annual Awards Dinner', summary: 'An evening honouring excellence in journalism.', when: 'Friday 19 December · 6:30 PM', venue: 'The Civic Centre, Victoria Island' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; d.cfg.noPhotoWarn = true; sBg(d, P); const m = g.m * 0.55; ctx.strokeStyle = ink(P); ctx.lineWidth = 3 * g.u; ctx.strokeRect(m, m + g.safeT * 0.4, W - 2 * m, H - 2 * m - g.safeT * 0.4 - g.safeB * 0.4);
    const x = g.left + (g.land ? 160 : 30) * g.u, w = W - 2 * x; let y = g.top + 30 * g.u; sLogo(d, g, P, W / 2, y, 260 * g.u, 70 * g.u, 'center', false); y += 120 * g.u;
    if (cfg.label) { sLine(d, g, P, cfg.label, x, y, w, { start: 34, align: 'center', color: ink(P), upper: true, min: 16 }); y += 64 * g.u; }
    ctx.fillStyle = ink(P); ctx.save(); ctx.translate(W / 2, y + 8 * g.u); ctx.rotate(Math.PI / 4); ctx.fillRect(-9 * g.u, -9 * g.u, 18 * g.u, 18 * g.u); ctx.restore(); sRule(d, W / 2 - 220 * g.u, y + 6 * g.u, 170 * g.u, P.line, 2 * g.u); sRule(d, W / 2 + 50 * g.u, y + 6 * g.u, 170 * g.u, P.line, 2 * g.u); y += 50 * g.u;
    const bot = g.bottom - 20 * g.u - ((cfg.contact || '').trim() ? 56 * g.u : 0) - ((cfg.cta || '').trim() ? 70 * g.u : 0) - 24 * g.u;
    const bl = [cfg.when, cfg.venue].filter(s => (s || '').trim()).length * 74 * g.u;
    sStack(d, g, P, { x, y, w, h: bot - y - bl }, { head: { text: cfg.headline, serif: true, start: 100, min: 36, weight: 700 }, body: { text: cfg.summary, start: 36, maxH: 200, italic: true }, align: 'center', gap: 26 }, 'middle');
    let by = bot - bl + 10 * g.u; [cfg.when, cfg.venue].filter(s => (s || '').trim()).forEach(t => { sLine(d, g, P, t, x, by, w, { kind: 'serif', start: 40, min: 18, align: 'center', weight: 600 }); by += 74 * g.u; });
    let ey = bot + 14 * g.u; if ((cfg.cta || '').trim()) { sLine(d, g, P, cfg.cta, x, ey, w, { start: 34, align: 'center', color: ink(P), upper: true, min: 16 }); ey += 60 * g.u; } contact(d, g, P, x, ey, w, 'center');
  });

  /* 11 — Hiring Bold */
  defineLayout(F, 'hiring-bold', 'Hiring Bold', 'Giant "we are hiring" call with the role, requirements and apply button.', { photo: 'none', uses: ['label', 'headline', 'rows', 'when', 'cta', 'contact', 'dateISO'], defaults: { label: 'WE ARE HIRING' }, sample: { label: 'WE ARE HIRING', headline: 'Senior Reporter', rows: '3+ years in a newsroom\nStrong writing and fact-checking\nComfortable with video and social', when: 'Apply by 31 Dec', cta: 'Apply now' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P, { noLabel: true }); const half = g.land ? f.w * 0.46 : f.w; let y = f.y;
    const lb = sText(d, g, P, (cfg.label || 'WE ARE HIRING'), f.x, y, half, (g.land ? 380 : 330) * g.u, { kind: 'head', weight: 800, start: 170, min: 50, upper: true, lh: 0.95, color: ink(P), label: 'Label', maxLines: 3 }); y = lb.bottom + 24 * g.u;
    const rx = g.land ? f.x + half + 60 * g.u : f.x, rw = g.land ? f.w - half - 60 * g.u : f.w; let ry = g.land ? f.y : y;
    ry = sText(d, g, P, cfg.headline, rx, ry, rw, 200 * g.u, { kind: 'head', weight: 800, start: 84, min: 30, upper: true, lh: 1, label: 'Role', maxLines: 2 }).bottom + 22 * g.u;
    if ((cfg.when || '').trim()) { sLine(d, g, P, cfg.when, rx, ry, rw, { kind: 'body', weight: 700, start: 34, color: P.sub }); ry += 60 * g.u; }
    const cb = (cfg.contact || '').trim() ? 56 * g.u : 0, ch = (cfg.cta || '').trim() ? 100 * g.u : 0; ry = bullets(d, g, P, rx, ry, rw, f.b - cb - ch - ry - 20 * g.u, studioRows(cfg, 5), { rh: 90 }) + 14 * g.u;
    const c = cta(d, g, P, rx, ry, cfg.cta); contact(d, g, P, rx, ry + c.h + 22 * g.u, rw);
  });

  /* 12 — Job Card */
  defineLayout(F, 'job-card', 'Job Card', 'A clean vacancy card: role, location, requirements, deadline and contact.', { photo: 'none', uses: ['headline', 'venue', 'when', 'rows', 'summary', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'VACANCY' }, sample: { label: 'VACANCY', headline: 'Digital Producer', venue: 'Lagos · Full-time', when: 'Deadline: 31 Dec', rows: 'Edit and publish daily news\nManage social channels\nWork with the graphics team', cta: 'Send your CV' } }, function (d, g, P) {
    const { ctx, cfg } = d, f = frame(d, g, P), cy = f.y, ch = f.fy - 26 * g.u - cy, pad = 44 * g.u; ctx.fillStyle = P.panel; rr(ctx, f.x, cy, f.w, ch, Math.max(g.r, 6)); ctx.fill(); ctx.fillStyle = P.accent; rr(ctx, f.x, cy, f.w, 14 * g.u, [Math.max(g.r, 6), Math.max(g.r, 6), 0, 0]); ctx.fill();
    let y = cy + pad + 14 * g.u, x = f.x + pad, w = f.w - 2 * pad; y = sText(d, g, P, cfg.headline, x, y, w, 200 * g.u, { kind: 'head', weight: 800, start: 96, min: 32, upper: true, lh: 1, label: 'Role', maxLines: 2 }).bottom + 14 * g.u;
    if ((cfg.venue || '').trim()) { sLine(d, g, P, cfg.venue, x, y, w, { kind: 'body', weight: 700, start: 38, color: ink(P) }); y += 62 * g.u; } if ((cfg.when || '').trim()) { sLine(d, g, P, cfg.when, x, y, w, { kind: 'body', weight: 600, start: 32, color: P.sub }); y += 60 * g.u; }
    ctx.fillStyle = P.line; ctx.fillRect(x, y, w, 3 * g.u); y += 26 * g.u; const cb = (cfg.contact || '').trim() ? 54 * g.u : 0, bh = (cfg.cta || '').trim() ? 100 * g.u : 0;
    bullets(d, g, P, x, y, w, cy + ch - pad - cb - bh - y, studioRows(cfg, 5), { rh: 86 }); const by = cy + ch - pad - cb - bh; const c = cta(d, g, P, x, by + 8 * g.u, cfg.cta); contact(d, g, P, x, cy + ch - pad - 40 * g.u, w);
  });

  /* 13 — Vacancy List */
  defineLayout(F, 'vacancy-list', 'Vacancy List', 'Several openings at a glance: role, location, type.', { photo: 'none', uses: ['headline', 'rows', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'OPEN ROLES' }, sample: { label: 'OPEN ROLES', headline: 'Join our newsroom', rows: 'Senior Reporter | Lagos | Full-time\nVideo Editor | Abuja | Contract\nSocial Media Lead | Remote | Full-time\nSports Correspondent | Lagos | Full-time', cta: 'Apply at pulsepoint.ng' } }, function (d, g, P) {
    const { ctx, cfg } = d, f = frame(d, g, P), rows = studioRows(cfg, 6); let y = f.y; y = sText(d, g, P, cfg.headline, f.x, y, f.w, 170 * g.u, { kind: 'head', weight: 800, start: 84, min: 30, upper: true, lh: 1, label: 'Title', maxLines: 2 }).bottom + 24 * g.u;
    const cb = (cfg.contact || '').trim() ? 54 * g.u : 0, bh = (cfg.cta || '').trim() ? 110 * g.u : 0, rh = Math.min(120 * g.u, (f.b - cb - bh - y) / Math.max(rows.length, 1));
    rows.forEach((r, i) => { const ry = y + i * rh; ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0)' : P.panel; rr(ctx, f.x, ry + 3 * g.u, f.w, rh - 6 * g.u, Math.max(g.r * 0.4, 3)); ctx.fill(); ctx.fillStyle = P.accent; ctx.fillRect(f.x, ry + 3 * g.u, 10 * g.u, rh - 6 * g.u);
      sLine(d, g, P, r[0], f.x + 34 * g.u, ry, f.w * 0.5, { start: rh * 0.4, min: 14, boxH: rh }); sLine(d, g, P, [r[1], r[2]].filter(Boolean).join(' · '), f.x + f.w * 0.5, ry, f.w * 0.5 - 24 * g.u, { kind: 'body', weight: 600, start: rh * 0.3, min: 12, align: 'right', color: P.sub, boxH: rh }); });
    const yy = y + rh * rows.length + 20 * g.u; const c = cta(d, g, P, f.x, yy, cfg.cta); contact(d, g, P, f.x, yy + c.h + 16 * g.u, f.w);
  });

  /* 14 — Sale */
  defineLayout(F, 'promo-sale', 'Big Offer', 'A giant offer figure (50% OFF, ₦999…) with button and contact.', { photo: 'optional', uses: ['figure', 'figureLabel', 'headline', 'summary', 'when', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'LIMITED OFFER' }, sample: { label: 'LIMITED OFFER', figure: '50%', figureLabel: 'OFF', headline: 'Annual subscription', summary: 'Subscribe today and read everything.', when: 'Ends 31 Dec', cta: 'Subscribe now' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P, { photoBg: true, dim: 0.78 }); ctx.save(); ctx.globalAlpha = 0.1; ctx.fillStyle = P.accent; for (let i = -4; i < 12; i++) { ctx.beginPath(); ctx.moveTo(W - i * 120 * g.u, 0); ctx.lineTo(W - i * 120 * g.u + 60 * g.u, 0); ctx.lineTo(W - i * 120 * g.u - 400 * g.u, d.H); ctx.lineTo(W - i * 120 * g.u - 460 * g.u, d.H); ctx.fill(); } ctx.restore();
    const av = f.b - f.y, fb = av * (g.land ? 0.8 : 0.4), fw = g.land ? f.w * 0.5 : f.w;
    const fg = sLine(d, g, P, cfg.figure, f.x, f.y, fw, { start: 420, min: 70, color: ink(P), boxH: fb * 0.72 }); sLine(d, g, P, cfg.figureLabel, f.x, f.y + fb * 0.66, fw, { start: 150, min: 36, upper: true, boxH: fb * 0.34 });
    const tx = g.land ? f.x + fw + 50 * g.u : f.x, tw = g.land ? f.w - fw - 50 * g.u : f.w, ty = g.land ? f.y + 20 * g.u : f.y + fb + 20 * g.u;
    const cbH = (cfg.contact || '').trim() ? 54 * g.u : 0, bh = (cfg.cta || '').trim() ? 110 * g.u : 0; let by = f.b - cbH - bh;
    const hb = sStack(d, g, P, { x: tx, y: ty, w: tw, h: by - ty - 20 * g.u - ((cfg.when || '').trim() ? 56 * g.u : 0) }, { head: { text: cfg.headline, start: 76, min: 28 }, body: { text: cfg.summary, start: 34, maxH: 160 } }, 'top');
    if ((cfg.when || '').trim()) sLine(d, g, P, cfg.when, tx, hb.bottom + 20 * g.u, tw, { kind: 'body', weight: 700, start: 32, color: ink(P) });
    const c = cta(d, g, P, tx, by + 6 * g.u, cfg.cta); contact(d, g, P, tx, by + c.h + 22 * g.u, tw);
  });

  /* 15 — Product Spotlight */
  defineLayout(F, 'product', 'Product Spotlight', 'Product photo in a rounded frame with a price tag and button.', { photo: 'required', uses: ['headline', 'summary', 'figure', 'figureLabel', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'NEW' }, sample: { label: 'NEW', headline: 'The Pulse Weekly magazine', summary: 'Twelve pages of the stories that mattered.', figure: '₦1,500', figureLabel: 'per issue', cta: 'Order now' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P); let px, py, pw, ph, tx, ty, tw;
    if (g.land) { pw = f.w * 0.46; px = f.x; py = f.y - 10 * g.u; ph = f.b - py; tx = px + pw + 60 * g.u; tw = f.x + f.w - tx; ty = py + 10 * g.u; } else { px = f.x; py = f.y; pw = f.w; ph = (f.b - f.y) * (g.tall ? 0.5 : 0.52); tx = f.x; tw = f.w; ty = py + ph + 34 * g.u; }
    sPhoto(d, px, py, pw, ph, { r: Math.max(g.r, 8) }); const cw = 270 * g.u, chh = 150 * g.u; if ((cfg.figure || '').trim()) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 24 * g.u; ctx.fillStyle = P.accent; rr(ctx, px + pw - cw - 24 * g.u, py + ph - chh - 24 * g.u, cw, chh, Math.max(g.r * 0.7, 6)); ctx.fill(); ctx.restore(); sLine(d, g, P, cfg.figure, px + pw - cw - 24 * g.u, py + ph - chh - 12 * g.u, cw, { start: 70, min: 24, align: 'center', color: P.onAccent, boxH: chh * 0.62 }); sLine(d, g, P, cfg.figureLabel, px + pw - cw - 24 * g.u, py + ph - chh * 0.38 - 24 * g.u, cw, { kind: 'body', weight: 600, start: 26, min: 14, align: 'center', color: P.onAccent }); }
    const cbH = (cfg.contact || '').trim() ? 54 * g.u : 0, bh = (cfg.cta || '').trim() ? 100 * g.u : 0, by = f.b - cbH - bh;
    sStack(d, g, P, { x: tx, y: ty, w: tw, h: by - ty - 14 * g.u }, { label: cfg.label ? { text: cfg.label, style: 'pill', size: 26 } : null, head: { text: cfg.headline, start: 84, min: 30 }, body: { text: cfg.summary, start: 32, maxH: 160 } }, 'top'); const c = cta(d, g, P, tx, by + 4 * g.u, cfg.cta); contact(d, g, P, tx, by + c.h + 18 * g.u, tw);
  });

  /* 16 — Advert Split */
  defineLayout(F, 'advert-split', 'Advert Split', 'Photo on one side, message, button and contact on the other.', { photo: 'required', uses: ['headline', 'summary', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'ADVERT' }, sample: { label: 'ADVERT', cta: 'Call today', headline: 'Fast, reliable fibre internet for your home', summary: 'Plans from ₦15,000 a month. Free installation this month.' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); let tx, ty, tw; if (g.land) { const pw = W * 0.45; sPhoto(d, W - pw, 0, pw, H); ctx.fillStyle = P.accent; ctx.fillRect(W - pw - 14 * g.u, 0, 14 * g.u, H); tx = g.left; tw = W - pw - 14 * g.u - g.m - tx - 40 * g.u; ty = g.top + 70 * g.u; sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', false); }
    else { const ph = H * (g.tall ? 0.4 : 0.42); sPhoto(d, 0, 0, W, ph); ctx.fillStyle = P.accent; ctx.fillRect(0, ph, W, 14 * g.u); sFade(d, 0, 0, W, 240 * g.u, '#000', 0.55, 0, 'down'); tx = g.left; tw = W - 2 * g.m; ty = ph + 14 * g.u + 36 * g.u; sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', true); }
    const fh = footH(g, d) * 0.7, fy = g.bottom - fh; sFooter(d, g, P, tx, fy, tw, { qr: 90 }); const cb = (cfg.contact || '').trim() ? 54 * g.u : 0, bh = (cfg.cta || '').trim() ? 100 * g.u : 0, by = fy - 26 * g.u - cb - bh;
    sStack(d, g, P, { x: tx, y: ty, w: tw, h: by - ty - 14 * g.u }, { label: cfg.label ? { text: cfg.label, style: 'bar', size: 24 } : null, head: { text: cfg.headline, start: 90, min: 30 }, body: { text: cfg.summary, start: 32, maxH: 170 } }, 'top'); const c = cta(d, g, P, tx, by + 4 * g.u, cfg.cta); contact(d, g, P, tx, by + c.h + 18 * g.u, tw);
  });

  /* 17 — Coupon */
  defineLayout(F, 'coupon', 'Coupon', 'Dashed-border coupon with offer, code and expiry.', { photo: 'none', uses: ['figure', 'figureLabel', 'headline', 'status', 'when', 'cta', 'contact', 'label', 'dateISO'], defaults: { label: 'COUPON' }, sample: { label: 'COUPON', figure: '20%', figureLabel: 'OFF', headline: 'Your next order', status: 'PULSE20', when: 'Valid until 31 Dec', cta: 'Redeem now' } }, function (d, g, P) {
    const { ctx, W, cfg } = d, f = frame(d, g, P, { noLabel: true }); const cy = f.y, ch = f.fy - 24 * g.u - cy; ctx.save(); ctx.strokeStyle = P.accent; ctx.lineWidth = 8 * g.u; ctx.setLineDash([30 * g.u, 20 * g.u]); rr(ctx, f.x, cy, f.w, ch, Math.max(g.r, 10)); ctx.stroke(); ctx.restore();
    const pad = 50 * g.u, x = f.x + pad, w = f.w - 2 * pad; if (cfg.label) sLine(d, g, P, cfg.label, x, cy + pad * 0.8, w, { start: 34, align: 'center', upper: true, color: P.sub, min: 16 });
    const fb = ch * (g.land ? 0.5 : 0.3); sLine(d, g, P, cfg.figure, x, cy + pad + 30 * g.u, g.land ? w * 0.5 : w, { start: 340, min: 60, align: g.land ? 'left' : 'center', color: ink(P), boxH: fb }); sLine(d, g, P, cfg.figureLabel, x, cy + pad + 30 * g.u + fb * 0.72, g.land ? w * 0.5 : w, { start: 100, min: 28, upper: true, align: g.land ? 'left' : 'center', boxH: fb * 0.3 });
    const tx = g.land ? x + w * 0.5 + 30 * g.u : x, tw = g.land ? w * 0.5 - 30 * g.u : w; let y = g.land ? cy + pad + 40 * g.u : cy + pad + 30 * g.u + fb + 30 * g.u;
    y = sText(d, g, P, cfg.headline, tx, y, tw, 160 * g.u, { kind: 'head', weight: 800, start: 66, min: 26, upper: true, lh: 1, align: g.land ? 'left' : 'center', label: 'Headline', maxLines: 2 }).bottom + 24 * g.u;
    if ((cfg.status || '').trim()) { const bh = 120 * g.u; ctx.fillStyle = P.panel; rr(ctx, tx, y, tw, bh, Math.max(g.r * 0.5, 4)); ctx.fill(); sLine(d, g, P, cfg.status, tx, y, tw, { start: 70, min: 24, upper: true, align: 'center', boxH: bh }); y += bh + 20 * g.u; }
    if ((cfg.when || '').trim()) { sLine(d, g, P, cfg.when, tx, y, tw, { kind: 'body', weight: 600, start: 30, align: g.land ? 'left' : 'center', color: P.sub }); y += 56 * g.u; }
    const c = cta(d, g, P, g.land ? tx : W / 2, y + 6 * g.u, cfg.cta, { align: g.land ? 'left' : 'center' }); contact(d, g, P, tx, y + c.h + 24 * g.u, tw, g.land ? 'left' : 'center');
  });

  /* 18 — Festive Greeting */
  defineLayout(F, 'greeting-festive', 'Festive Greeting', 'Warm greeting card with confetti dots, a big greeting and a message.', { photo: 'none', uses: ['headline', 'summary', 'person', 'label', 'dateISO'], defaults: { label: 'SEASON’S GREETINGS' }, sample: { label: 'SEASON’S GREETINGS', headline: 'Merry Christmas', summary: 'Wishing you and your family joy, peace and good health this season.', person: 'From all of us at PulsePoint Media' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; d.cfg.noPhotoWarn = true; sBg(d, P); const r = rnd(7); ctx.save(); for (let i = 0; i < 46; i++) { const x = r() * W, y = r() * H, rad = (6 + r() * 26) * g.u; ctx.globalAlpha = 0.05 + r() * 0.17; ctx.fillStyle = r() > 0.35 ? P.accent : P.ink; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill(); } ctx.restore();
    sLogo(d, g, P, W / 2, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'center', false); const x = g.left + (g.land ? 140 : 10) * g.u, w = W - 2 * x; let y = g.top + 110 * g.u;
    if (cfg.label) { sLine(d, g, P, cfg.label, x, y, w, { start: 36, align: 'center', upper: true, color: ink(P), min: 16 }); y += 70 * g.u; }
    const bot = g.bottom - 30 * g.u - ((cfg.person || '').trim() ? 110 * g.u : 0); sStack(d, g, P, { x, y, w, h: bot - y }, { head: { text: cfg.headline, serif: true, start: 170, min: 50, weight: 700 }, body: { text: cfg.summary, start: 42, maxH: 300, italic: true }, align: 'center', gap: 34 }, 'middle');
    if ((cfg.person || '').trim()) { sRule(d, W / 2 - 50 * g.u, g.bottom - 120 * g.u, 100 * g.u, P.accent, 5 * g.u); sText(d, g, P, cfg.person, x, g.bottom - 96 * g.u, w, 90 * g.u, { kind: 'body', weight: 700, start: 34, min: 18, align: 'center', color: P.ink, label: 'Sign-off', maxLines: 2 }); }
  });

  /* 19 — Photo Greeting */
  defineLayout(F, 'greeting-photo', 'Photo Greeting', 'A full-bleed photo with a centred greeting and message.', { photo: 'required', uses: ['headline', 'summary', 'person', 'label', 'dateISO'], defaults: { label: 'HAPPY HOLIDAYS' }, sample: { label: 'HAPPY HOLIDAYS', headline: 'Happy Independence Day', summary: 'Celebrating the spirit of a great nation.', person: 'PulsePoint Media' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sPhoto(d, 0, 0, W, H); ctx.fillStyle = hexA(P.tone === 'light' ? '#ffffff' : P.bg, P.tone === 'light' ? 0.55 : 0.58); ctx.fillRect(0, 0, W, H); sFade(d, 0, H * 0.45, W, H * 0.55, P.bg, 0, 0.7, 'down');
    sLogo(d, g, P, W / 2, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'center', false); const x = g.left + (g.land ? 160 : 10) * g.u, w = W - 2 * x, bot = g.bottom - 20 * g.u - ((cfg.person || '').trim() ? 100 * g.u : 0), y = g.top + 110 * g.u;
    sStack(d, g, P, { x, y, w, h: bot - y }, { label: cfg.label ? { text: cfg.label, style: 'pill', size: 30 } : null, head: { text: cfg.headline, serif: true, start: 150, min: 46, weight: 700 }, body: { text: cfg.summary, start: 42, maxH: 260 }, align: 'center', gap: 34 }, 'middle');
    if ((cfg.person || '').trim()) sText(d, g, P, cfg.person, x, g.bottom - 90 * g.u, w, 80 * g.u, { kind: 'head', weight: 800, start: 40, min: 18, align: 'center', upper: true, label: 'Sign-off', maxLines: 1 });
  });

  /* 20 — Congratulations */
  defineLayout(F, 'congrats', 'Congratulations', 'Round portrait (or initials) with a big congratulations and a message.', { photo: 'optional', uses: ['headline', 'person', 'role', 'summary', 'label', 'dateISO'], defaults: { label: 'CONGRATULATIONS' }, sample: { label: 'CONGRATULATIONS', headline: 'on your award', person: 'Dr. Amina Bello', role: 'Journalist of the Year', summary: 'We are proud of you.' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; d.cfg.noPhotoWarn = true; sBg(d, P); const has = !!d.imgs[0];
    const D = g.land ? H * 0.58 : Math.min(W * 0.48, H * (g.tall ? 0.26 : H < 1200 ? 0.21 : 0.28)), cx = g.land ? g.left + D / 2 + 60 * g.u : W / 2, cy = g.land ? H / 2 : g.top + (H < 1200 ? 60 : 90) * g.u + D / 2;
    ctx.strokeStyle = P.line; ctx.lineWidth = 2 * g.u; [1.2, 1.4, 1.65].forEach(k => { ctx.beginPath(); ctx.arc(cx, cy, D / 2 * k, 0, 7); ctx.stroke(); }); ctx.fillStyle = P.accent; ctx.beginPath(); ctx.arc(cx, cy, D / 2 + 16 * g.u, 0, 7); ctx.fill();
    if (has) sPhoto(d, cx - D / 2, cy - D / 2, D, D, { path: () => { ctx.beginPath(); ctx.arc(cx, cy, D / 2, 0, 7); ctx.closePath(); } }); else { ctx.fillStyle = P.bg; ctx.beginPath(); ctx.arc(cx, cy, D / 2 - 6 * g.u, 0, 7); ctx.fill(); ctx.save(); ctx.fillStyle = ink(P); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = d.font('head', D * 0.4, 800); ctx.fillText(sInitials(cfg.person), cx, cy + D * 0.02); ctx.restore(); }
    sLogo(d, g, P, g.land ? g.right : g.left, g.top - g.m * 0.4, 280 * g.u, 80 * g.u, g.land ? 'right' : 'left', false);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m); const tx = g.land ? cx + D / 2 + 110 * g.u : g.left, tw = g.land ? W - g.m - tx : W - 2 * g.m, al = g.land ? 'left' : 'center', ty = g.land ? g.top + 90 * g.u : cy + D / 2 + (H < 1200 ? 44 : 56) * g.u;
    let y = ty; if (cfg.label) { y = sText(d, g, P, cfg.label, tx, y, tw, 150 * g.u, { kind: 'head', weight: 800, start: 74, min: 26, upper: true, align: al, color: ink(P), label: 'Label', maxLines: 2 }).bottom + 6 * g.u; }
    y = sText(d, g, P, cfg.headline, tx, y, tw, 120 * g.u, { kind: 'serif', weight: 600, italic: true, start: 56, min: 22, align: al, label: 'Headline', maxLines: 2 }).bottom + 22 * g.u;
    y = sPerson(d, g, P, tx, y, tw, { align: al, size: 56 }) + 20 * g.u; sText(d, g, P, cfg.summary, tx, y, tw, fy - 24 * g.u - y, { kind: 'body', weight: 500, start: 36, min: 20, align: al, color: P.sub, label: 'Message' });
  });
})();
