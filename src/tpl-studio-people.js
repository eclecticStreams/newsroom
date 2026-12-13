/* Graphic Studio — family 2: Quotes & people (11 layouts x 4 tones = 44 templates). All adapt to the four export sizes. */
(function () {
  const F = 'people', ctxPath = (ctx, cx, cy, D) => () => { ctx.beginPath(); ctx.arc(cx, cy, D / 2, 0, 7); ctx.closePath(); };
  const topFade = (d, g, h) => sFade(d, 0, 0, d.W, h * g.u, '#000000', 0.62, 0, 'down');
  const footH = (g, d) => Math.max(120 * g.u * (d.b.showQR && (d.cfg.url || d.b.qrDefault) && d.cfg.qr !== false ? 1 : 0.4), 44 * g.u);
  const QUOTE_USES = ['quote', 'person', 'role', 'label', 'dateISO'], QUOTE = { label: 'QUOTE OF THE DAY' };

  /* 1 — Classic Quote (text only) */
  defineLayout(F, 'quote-classic', 'Classic Quote', 'Big quotation mark, centred quote, name and role. No photo needed.', { photo: 'none', uses: QUOTE_USES, defaults: QUOTE }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); d.cfg.noPhotoWarn = true;
    sLogo(d, g, P, W / 2, g.top - g.m * 0.4, 320 * g.u, 84 * g.u, 'center', false);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    const bx = g.left + (g.land ? 120 : 20) * g.u, bw = W - 2 * bx;
    let y = g.top + 100 * g.u; if (cfg.label) { sLabel(d, g, P, bx, y, cfg.label, 'plain', { size: 28 }); y += 70 * g.u; }
    sMark(d, g, P, W / 2, y - 20 * g.u, g.land ? 260 : 340, P.accent, 'center'); y += (g.land ? 190 : 250) * g.u;
    const pb = fy - 36 * g.u, ph = sPersonH(d, g, bw, { size: 48 }) + 40 * g.u;
    sText(d, g, P, cfg.quote, bx, y, bw, pb - ph - y - 30 * g.u, { kind: 'serif', weight: 600, italic: true, start: 92, min: 34, lh: 1.18, align: 'center', valign: 'middle', label: 'Quote' });
    sRule(d, W / 2 - 50 * g.u, pb - ph, 100 * g.u, P.accent, 6 * g.u); sPerson(d, g, P, bx, pb - ph + 26 * g.u, bw, { align: 'center', size: 48 });
  });

  /* 2 — Portrait Quote: round portrait + quote */
  defineLayout(F, 'quote-portrait', 'Portrait Quote', 'A round portrait with ring, quote and name.', { photo: 'required', uses: QUOTE_USES, defaults: QUOTE }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P);
    const D = g.land ? H * 0.62 : Math.min(W * 0.46, H * (g.tall ? 0.24 : 0.28)), cx = g.land ? g.left + D / 2 + 50 * g.u : W / 2, cy = g.land ? H / 2 : g.top + 80 * g.u + D / 2;
    ctx.fillStyle = P.accent; ctx.beginPath(); ctx.arc(cx, cy, D / 2 + 16 * g.u, 0, 7); ctx.fill(); sPhoto(d, cx - D / 2, cy - D / 2, D, D, { path: ctxPath(ctx, cx, cy, D) });
    sLogo(d, g, P, g.land ? g.right : g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, g.land ? 'right' : 'left', false);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    const tx = g.land ? cx + D / 2 + 90 * g.u : g.left, tw = g.land ? W - g.m - tx : W - 2 * g.m, ty = g.land ? g.top + 110 * g.u : cy + D / 2 + 60 * g.u, al = g.land ? 'left' : 'center';
    const pbH = sPersonH(d, g, tw, { size: 46 }) + 24 * g.u, qb = fy - 30 * g.u - pbH - ty - 20 * g.u;
    sMark(d, g, P, al === 'center' ? W / 2 : tx, ty - 30 * g.u, 160, P.accent, al); const q = sText(d, g, P, cfg.quote, tx, ty + 90 * g.u, tw, qb - 90 * g.u, { kind: 'head', weight: 700, start: 70, min: 30, lh: 1.15, align: al, valign: 'top', label: 'Quote' });
    sPerson(d, g, P, tx, fy - 30 * g.u - pbH + 10 * g.u, tw, { align: al, size: 46 });
  });

  /* 3 — Split Quote */
  defineLayout(F, 'quote-split', 'Split Quote', 'Photo on one side, quote panel on the other.', { photo: 'required', uses: QUOTE_USES, defaults: QUOTE }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); const bar = 14 * g.u; let tx, ty, tw, th;
    if (g.land) { const pw = W * 0.42; sPhoto(d, 0, 0, pw, H); topFade(d, g, 200); ctx.fillStyle = P.accent; ctx.fillRect(pw, 0, bar, H); tx = pw + bar + 70 * g.u; tw = W - g.m - tx; ty = g.top + 70 * g.u; }
    else { const ph = H * (g.tall ? 0.42 : 0.44); sPhoto(d, 0, 0, W, ph); topFade(d, g, 220); ctx.fillStyle = P.accent; ctx.fillRect(0, ph, W, bar); tx = g.left; tw = W - 2 * g.m; ty = ph + bar + 36 * g.u; }
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', true);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, tx, fy, tw);
    const pbH = sPersonH(d, g, tw, { size: 44 }) + 24 * g.u;
    sMark(d, g, P, tx, ty - 24 * g.u, 150, P.accent); sText(d, g, P, cfg.quote, tx, ty + 80 * g.u, tw, fy - 30 * g.u - pbH - ty - 80 * g.u, { kind: 'head', weight: 700, start: 74, min: 30, lh: 1.14, valign: 'top', label: 'Quote' });
    sPerson(d, g, P, tx, fy - 24 * g.u - pbH, tw, { size: 44 });
  });

  /* 4 — Overlay Quote */
  defineLayout(F, 'quote-overlay', 'Overlay Quote', 'Full-bleed photo with the quote on a fade.', { photo: 'required', uses: QUOTE_USES, defaults: QUOTE }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sPhoto(d, 0, 0, W, H); topFade(d, g, 240);
    if (g.land) { const gr = ctx.createLinearGradient(0, 0, W * 0.8, 0); gr.addColorStop(0, hexA(P.bg, 0.97)); gr.addColorStop(0.7, hexA(P.bg, 0.9)); gr.addColorStop(1, hexA(P.bg, 0)); ctx.fillStyle = gr; ctx.fillRect(0, 0, W * 0.8, H); }
    else { const y0 = H * 0.3, gr = ctx.createLinearGradient(0, y0, 0, H); gr.addColorStop(0, hexA(P.bg, 0)); gr.addColorStop(0.22, hexA(P.bg, 0.86)); gr.addColorStop(1, hexA(P.bg, 0.97)); ctx.fillStyle = gr; ctx.fillRect(0, y0, W, H - y0); }
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', true);
    const fh = footH(g, d), fy = g.bottom - fh, bw = g.land ? W * 0.52 - g.m : W - 2 * g.m; sFooter(d, g, P, g.left, fy, bw);
    const pbH = sPersonH(d, g, bw - 32 * g.u, { size: 44 }) + 24 * g.u, by = g.land ? g.top + 70 * g.u : H * 0.44;
    sMark(d, g, P, g.left, by - 6 * g.u, 170, P.accent); sText(d, g, P, cfg.quote, g.left, by + 100 * g.u, bw, fy - 30 * g.u - pbH - by - 100 * g.u, { kind: 'head', weight: 700, start: 78, min: 30, lh: 1.14, valign: 'bottom', label: 'Quote' });
    ctx.fillStyle = P.accent; ctx.fillRect(g.left, fy - 24 * g.u - pbH + 8 * g.u, 10 * g.u, pbH - 20 * g.u); sPerson(d, g, P, g.left + 32 * g.u, fy - 24 * g.u - pbH, bw - 32 * g.u, { size: 44 });
  });

  /* 5 — Bold Quote: quote on a solid accent panel */
  defineLayout(F, 'quote-bold', 'Bold Quote', 'Huge quote type on a solid colour panel, speaker underneath.', { photo: 'optional', uses: QUOTE_USES, defaults: QUOTE }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); d.cfg.noPhotoWarn = true; const hasPhoto = !!d.imgs[0], on = P.onAccent;
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', false);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    const px = g.left, py = g.top + 90 * g.u, pw = g.land ? W * 0.62 : W - 2 * g.m, ph = g.land ? fy - 34 * g.u - py : (fy - 34 * g.u - py) * 0.7, pad = 46 * g.u;
    ctx.fillStyle = P.accent; rr(ctx, px, py, pw, ph, Math.max(g.r, 6)); ctx.fill();
    sMark(d, g, { accent: on }, px + pad, py + pad * 0.1, 170, on); sText(d, g, P, cfg.quote, px + pad, py + pad + 120 * g.u, pw - 2 * pad, ph - 2 * pad - 120 * g.u, { kind: 'head', weight: 800, start: 100, min: 34, lh: 1.05, upper: true, color: on, valign: 'top', label: 'Quote' });
    const ax = g.land ? px + pw + 50 * g.u : px, ay = g.land ? py : py + ph + 34 * g.u, aw = g.land ? W - g.m - ax : pw, D = 150 * g.u;
    let tx = ax; if (hasPhoto) { const cx = ax + D / 2, cy = ay + D / 2; ctx.fillStyle = P.accent; ctx.beginPath(); ctx.arc(cx, cy, D / 2 + 8 * g.u, 0, 7); ctx.fill(); sPhoto(d, cx - D / 2, cy - D / 2, D, D, { path: ctxPath(ctx, cx, cy, D) }); tx = g.land ? ax : ax + D + 30 * g.u; }
    sPerson(d, g, P, tx, g.land && hasPhoto ? ay + D + 30 * g.u : ay + (hasPhoto ? 14 * g.u : 0), (g.land && hasPhoto ? aw : aw - (tx - ax)), { size: 44 });
  });

  /* 6 — Editorial Quote */
  defineLayout(F, 'quote-editorial', 'Editorial Quote', 'Serif italic quote between ruled lines, with a small portrait.', { photo: 'optional', uses: QUOTE_USES, defaults: QUOTE }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); d.cfg.noPhotoWarn = true; const hasPhoto = !!d.imgs[0], name = (d.b.outletName || '').trim();
    ctx.save(); ctx.fillStyle = P.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; const ms = 40 * g.u; ctx.font = d.serif(ms, 800); if (name) ctx.fillText(fitOne({ ctx, font: (k, s, w, i) => d.serif(s, w, i) }, name.toUpperCase(), W - 2 * g.m, 'head', 800, ms, 22 * g.u, false), W / 2, g.top - g.m * 0.2); ctx.restore();
    const ry = g.top + ms * 1.4; sRule(d, g.left, ry, W - 2 * g.m, P.ink, 4 * g.u); sRule(d, g.left, ry + 10 * g.u, W - 2 * g.m, P.ink, 1.5 * g.u);
    const fh = footH(g, d), fy = g.bottom - fh; sRule(d, g.left, fy - 18 * g.u, W - 2 * g.m, P.line, 2 * g.u); sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    const top = ry + 50 * g.u, pb = fy - 40 * g.u, S = 150 * g.u, ph = S + 20 * g.u;
    if (cfg.label) sLabel(d, g, P, g.left, top, cfg.label, 'plain', { size: 26 });
    const qy = top + (cfg.label ? 70 * g.u : 0);
    sMark(d, g, P, g.left - 6 * g.u, qy - 10 * g.u, 220, P.accent);
    sText(d, g, P, cfg.quote, g.left + (g.land ? 120 : 0) * g.u, qy + 150 * g.u, W - 2 * g.m - (g.land ? 240 : 0) * g.u, pb - ph - qy - 170 * g.u, { kind: 'serif', weight: 600, italic: true, start: 84, min: 32, lh: 1.2, valign: 'top', label: 'Quote' });
    sRule(d, g.left, pb - ph, W - 2 * g.m, P.line, 2 * g.u); let tx = g.left;
    if (hasPhoto) { sPhoto(d, g.left, pb - S + 4 * g.u, S, S, { r: g.r * 0.5 }); tx += S + 30 * g.u; }
    sPerson(d, g, P, tx, pb - S + 14 * g.u, W - g.m - tx, { size: 46, upper: false });
  });

  const PEOPLE = ['person', 'role', 'summary', 'label', 'dateISO'];
  /* 7 — Profile Card */
  defineLayout(F, 'profile-card', 'Profile Card', 'Big rounded portrait, name, role and a short bio.', { photo: 'required', uses: PEOPLE, defaults: { label: 'PROFILE' }, sample: { label: 'PROFILE', summary: 'Led the state water project from planning to delivery and now oversees roads, power and housing.' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', false);
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    let px, py, pw, ph, tx, ty, tw; py = g.top + 100 * g.u;
    if (g.land) { px = g.left; pw = W * 0.34; ph = fy - 34 * g.u - py; tx = px + pw + 70 * g.u; tw = W - g.m - tx; ty = py; }
    else { px = g.left; pw = W - 2 * g.m; ph = (fy - 34 * g.u - py) * (g.tall ? 0.52 : 0.5); tx = g.left; tw = pw; ty = py + ph + 36 * g.u; }
    sPhoto(d, px, py, pw, ph, { r: g.r }); ctx.fillStyle = P.accent; ctx.fillRect(px, py + ph - 10 * g.u, pw, 10 * g.u);
    let y = ty; if (cfg.label) { const l = sLabel(d, g, P, tx, y, cfg.label, 'bar', { size: 28 }); y += l.h + 26 * g.u; }
    const nb = sText(d, g, P, cfg.person, tx, y, tw, 240 * g.u, { kind: 'head', weight: 800, start: 130, min: 40, lh: 1, upper: true, label: 'Name', maxLines: 3 }); y = nb.bottom + 12 * g.u;
    if ((cfg.role || '').trim()) y = sText(d, g, P, cfg.role, tx, y, tw, 100 * g.u, { kind: 'body', weight: 700, start: 44, min: 22, lh: 1.2, color: P.accent === P.bg ? P.ink : P.accent, label: 'Role', maxLines: 2 }).bottom + 18 * g.u;
    sText(d, g, P, cfg.summary, tx, y, tw, fy - 24 * g.u - y, { kind: 'body', weight: 500, start: 36, min: 22, lh: 1.3, color: P.sub, label: 'Summary' });
  });

  /* 8 — Lower Third: TV-style name strap */
  defineLayout(F, 'lowerthird', 'Lower Third', 'TV-style name strap over a full-bleed photo.', { photo: 'required', uses: ['person', 'role', 'headline', 'label', 'dateISO'], defaults: { label: 'LIVE' }, sample: { label: 'LIVE', headline: 'Commissioner speaks on the new water project' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sPhoto(d, 0, 0, W, H); topFade(d, g, 240); sFade(d, 0, H * 0.55, W, H * 0.45, '#000000', 0, 0.72, 'down');
    sLogo(d, g, P, g.right, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'right', true); if (cfg.label) sLabel(d, g, P, g.left, g.top - g.m * 0.3, cfg.label, 'tag', { size: 32 });
    const bw = g.land ? W * 0.66 : W - 2 * g.m, bx = g.left, hasTopic = (cfg.headline || '').trim(), nh = 150 * g.u, rh = ((cfg.role || '').trim() ? 64 : 0) * g.u, th = hasTopic ? 120 * g.u : 0;
    const fh0 = footH(g, d) * 0.8, total = nh + rh + th, by = g.bottom - fh0 - 24 * g.u - total;
    ctx.fillStyle = P.accent; ctx.fillRect(bx, by, bw, nh); ctx.fillStyle = P.bg; ctx.fillRect(bx, by + nh, bw, rh + th); ctx.fillStyle = P.accent; ctx.fillRect(bx, by, 14 * g.u, total);
    sText(d, g, P, cfg.person, bx + 44 * g.u, by + 12 * g.u, bw - 80 * g.u, nh - 24 * g.u, { kind: 'head', weight: 800, start: 84, min: 30, lh: 1, upper: true, color: P.onAccent, valign: 'middle', label: 'Name', maxLines: 1 });
    if (rh) sText(d, g, P, cfg.role, bx + 44 * g.u, by + nh + 8 * g.u, bw - 80 * g.u, rh - 12 * g.u, { kind: 'body', weight: 700, start: 38, min: 20, lh: 1.1, color: P.ink, valign: 'middle', label: 'Role', maxLines: 1 });
    if (th) sText(d, g, P, cfg.headline, bx + 44 * g.u, by + nh + rh + 6 * g.u, bw - 80 * g.u, th - 12 * g.u, { kind: 'body', weight: 500, start: 32, min: 20, lh: 1.2, color: P.sub, valign: 'middle', label: 'Topic', maxLines: 2 });
    sFooter(d, g, P, g.left, g.bottom - fh0, W - 2 * g.m, { color: 'rgba(255,255,255,.85)', handleColor: '#fff', qr: 96 });
  });

  /* 9 — Tribute: grey portrait in an oval, dates and message */
  defineLayout(F, 'tribute', 'Tribute', 'Dignified tribute: monochrome oval portrait, name, dates and message.', { photo: 'required', uses: ['person', 'dates', 'summary', 'label', 'dateISO'], defaults: { label: 'IN LOVING MEMORY' }, sample: { label: 'IN LOVING MEMORY', summary: 'A devoted teacher and community leader whose kindness touched thousands. Rest in peace.' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sLogo(d, g, P, W / 2, g.top - g.m * 0.4, 300 * g.u, 80 * g.u, 'center', false);
    const ow = g.land ? H * 0.52 : Math.min(W * 0.46, H * (H < 1200 ? 0.2 : 0.25)), oh = ow * 1.24, cx = g.land ? g.left + ow / 2 + 80 * g.u : W / 2, cy = g.land ? H / 2 : g.top + (H < 1200 ? 70 : 100) * g.u + oh / 2;
    ctx.save(); ctx.strokeStyle = P.accent; ctx.lineWidth = 5 * g.u; ctx.beginPath(); ctx.ellipse(cx, cy, ow / 2 + 22 * g.u, oh / 2 + 22 * g.u, 0, 0, 7); ctx.stroke(); ctx.restore();
    sPhoto(d, cx - ow / 2, cy - oh / 2, ow, oh, { gray: true, path: () => { ctx.beginPath(); ctx.ellipse(cx, cy, ow / 2, oh / 2, 0, 0, 7); ctx.closePath(); } });
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, g.left, fy, W - 2 * g.m);
    const tx = g.land ? cx + ow / 2 + 120 * g.u : g.left, tw = g.land ? W - g.m - tx : W - 2 * g.m, al = g.land ? 'left' : 'center'; let y = g.land ? g.top + 140 * g.u : cy + oh / 2 + (H < 1200 ? 56 : 70) * g.u;
    if (cfg.label) { sText(d, g, P, cfg.label.toUpperCase(), tx, y, tw, 50 * g.u, { kind: 'body', weight: 700, start: 30, min: 18, align: al, color: P.accent === P.bg ? P.ink : P.accent, upper: false, label: 'Label', maxLines: 1 }); y += 64 * g.u; }
    y = sText(d, g, P, cfg.person, tx, y, tw, 230 * g.u, { kind: 'serif', weight: 700, start: 96, min: 34, lh: 1.05, align: al, label: 'Name', maxLines: 2 }).bottom + 12 * g.u;
    if ((cfg.dates || '').trim()) y = sText(d, g, P, cfg.dates, tx, y, tw, 70 * g.u, { kind: 'serif', weight: 500, start: 48, min: 22, align: al, color: P.sub, label: 'Dates', maxLines: 1 }).bottom + 16 * g.u;
    sRule(d, al === 'center' ? W / 2 - 50 * g.u : tx, y, 100 * g.u, P.accent, 4 * g.u); y += 34 * g.u;
    sText(d, g, P, cfg.summary, tx, y, tw, fy - 26 * g.u - y, { kind: 'serif', weight: 500, italic: true, start: 38, min: 22, lh: 1.3, align: al, color: P.sub, label: 'Message' });
  });

  /* 10 — Appointment: announcement with a name card */
  defineLayout(F, 'appointment', 'Appointment', 'Announce a new role: headline plus a name and title card.', { photo: 'required', uses: ['headline', 'person', 'role', 'label', 'dateISO'], defaults: { label: 'NEW APPOINTMENT' }, sample: { label: 'NEW APPOINTMENT', headline: 'President names new health commissioner' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); sLogo(d, g, P, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', !g.land);
    let px, py, pw, ph;
    if (g.land) { pw = W * 0.4; px = W - pw; py = 0; ph = H; sPhoto(d, px, py, pw, ph); topFade(d, g, 200); ctx.fillStyle = P.accent; ctx.fillRect(px - 14 * g.u, 0, 14 * g.u, H); }
    else { ph = H * (g.tall ? 0.42 : 0.45); sPhoto(d, 0, 0, W, ph); topFade(d, g, 240); ctx.fillStyle = P.accent; ctx.fillRect(0, ph, W, 14 * g.u); }
    const tx = g.left, tw = g.land ? W - pw - 14 * g.u - g.m - g.left : W - 2 * g.m, ty = g.land ? g.top + 90 * g.u : ph + 14 * g.u + 40 * g.u;
    const fh = footH(g, d), fy = g.bottom - fh; sFooter(d, g, P, tx, fy, tw);
    const cardH = sPersonH(d, g, tw - 70 * g.u, { size: 46, nameH: 80 }) + 48 * g.u, cy = fy - 26 * g.u - cardH;
    ctx.fillStyle = P.panel; rr(ctx, tx, cy, tw, cardH, Math.max(g.r * 0.6, 4)); ctx.fill(); ctx.fillStyle = P.accent; ctx.fillRect(tx, cy, 12 * g.u, cardH);
    sPerson(d, g, P, tx + 40 * g.u, cy + 22 * g.u, tw - 70 * g.u, { size: 46, nameH: 80 });
    sStack(d, g, P, { x: tx, y: ty, w: tw, h: cy - 30 * g.u - ty }, { label: cfg.label ? { text: cfg.label, style: 'tag', size: 30 } : null, head: { text: cfg.headline, start: 100, min: 38 } }, 'top');
  });

  /* 11 — Interview: round portrait on a colour band, topic and answer */
  defineLayout(F, 'interview', 'Interview', 'Portrait on an angled colour band, topic headline and a pulled answer.', { photo: 'required', uses: ['headline', 'quote', 'person', 'role', 'label', 'dateISO'], defaults: { label: 'INTERVIEW' }, sample: { label: 'INTERVIEW', headline: 'On fixing the roads before the rains' } }, function (d, g, P) {
    const { ctx, W, H, cfg } = d; sBg(d, P); const bandC = P.tone === 'brand' ? P.panel : P.accent;
    let D, cx, cy; ctx.fillStyle = bandC;
    if (g.land) { const bw = W * 0.38; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(bw, 0); ctx.lineTo(bw - 110 * g.u, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill(); D = H * 0.5; cx = bw / 2 - 40 * g.u; cy = H / 2; }
    else { const bh = H * (g.tall ? 0.3 : 0.34); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, bh - 70 * g.u); ctx.lineTo(0, bh + 40 * g.u); ctx.closePath(); ctx.fill(); D = Math.min(W * 0.42, H * 0.22); cx = W / 2; cy = bh - 10 * g.u; }
    ctx.fillStyle = P.bg; ctx.beginPath(); ctx.arc(cx, cy, D / 2 + 14 * g.u, 0, 7); ctx.fill(); sPhoto(d, cx - D / 2, cy - D / 2, D, D, { path: ctxPath(ctx, cx, cy, D) });
    sLogo(d, g, { tone: bandC === P.accent ? P.tone : 'dark' }, g.left, g.top - g.m * 0.4, 300 * g.u, 84 * g.u, 'left', true);
    const fh = footH(g, d), fy = g.bottom - fh, tx = g.land ? W * 0.38 + 30 * g.u : g.left, tw = g.land ? W - g.m - tx : W - 2 * g.m, al = g.land ? 'left' : 'center';
    sFooter(d, g, P, tx, fy, tw);
    const ty = g.land ? g.top + 40 * g.u : cy + D / 2 + 50 * g.u, pbH = sPersonH(d, g, tw, { size: 42 }) + 24 * g.u, hasQ = (cfg.quote || '').trim();
    const hb = sStack(d, g, P, { x: tx, y: ty, w: tw, h: (fy - 20 * g.u - pbH - ty) * (hasQ ? 0.5 : 1) }, { label: cfg.label ? { text: cfg.label, style: 'pill', size: 26 } : null, head: { text: cfg.headline, start: 92, min: 36 }, align: al }, 'top');
    if (hasQ) { const qy = hb.bottom + 26 * g.u; sText(d, g, P, '“' + cfg.quote.trim() + '”', tx, qy, tw, fy - 20 * g.u - pbH - qy, { kind: 'serif', weight: 500, italic: true, start: 48, min: 24, lh: 1.25, align: al, color: P.sub, valign: 'top', label: 'Quote' }); }
    sPerson(d, g, P, tx, fy - 20 * g.u - pbH, tw, { align: al, size: 42 });
  });
})();
