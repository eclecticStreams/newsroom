/* Graphic Studio — family 6: Statements & memos (1.8.3). Press release, rejoinder, memo: three designs each, 4 tones = 36 templates.
   Each follows a standard document structure so the result reads as the real thing:
   - Press release: FOR IMMEDIATE RELEASE, dateline, headline, body, key points, media contact, ###
   - Rejoinder: "in response to" reference, our position, numbered points, closing, signatory and date
   - Memo: TO / FROM / DATE / REF block, subject, body, action items, cc */
(function () {
  const F = 'statement', ink = P => (P.accent === P.bg ? P.ink : P.accent);
  const footH = (g, d) => Math.max(120 * g.u * (d.b.showQR && (d.cfg.url || d.b.qrDefault) && d.cfg.qr !== false ? 1 : 0.4), 44 * g.u);
  const has = s => !!String(s || '').trim();
  const dateTxt = d => Dt.long(d.cfg.dateISO);
  function fr(d, g, P, o) {
    o = o || {}; d.cfg.noPhotoWarn = true; sBg(d, P);
    if (!o.noLogo) sLogo(d, g, o.logoP || P, o.logoX == null ? g.left : o.logoX, o.logoY == null ? g.top - g.m * 0.4 : o.logoY, 280 * g.u, 76 * g.u, o.logoAlign || 'left', !!o.logoOnAccent);
    const fy = g.bottom - footH(g, d); if (!o.noFooter) sFooter(d, g, P, o.fx == null ? g.left : o.fx, fy, o.fw || d.W - 2 * g.m);
    return { fy, b: fy - 24 * g.u, x: g.left, w: d.W - 2 * g.m, top: g.top + 100 * g.u };
  }
  /* list of points: kind 'num' | 'dot' | 'box'. returns bottom y */
  function list(d, g, P, x, y, w, h, rows, o) {
    o = o || {}; const n = rows.length; if (!n) return y; const ctx = d.ctx, u = g.u, rh = Math.min((o.rh || 104) * u, h / n), s = Math.min(rh * 0.3, 30 * u);
    rows.forEach((r, i) => {
      const ry = y + i * rh, cy = ry + rh / 2; ctx.save(); ctx.fillStyle = o.mark || ink(P); ctx.strokeStyle = o.mark || ink(P);
      if (o.kind === 'num') { ctx.beginPath(); ctx.arc(x + s, cy, s, 0, 7); ctx.fill(); ctx.fillStyle = o.onMark || P.onAccent; ctx.font = d.font('head', s * 1.15, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), x + s, cy + 1); }
      else if (o.kind === 'box') { ctx.lineWidth = 3.5 * u; rr(ctx, x + 2 * u, cy - s * 0.8, s * 1.6, s * 1.6, 5 * u); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(x + s * 0.5, cy, Math.min(10 * u, s * 0.5), 0, 7); ctx.fill(); }
      ctx.restore();
      sText(d, g, P, r.filter(Boolean).join(' — '), x + s * 2.4, ry, w - s * 2.4, rh, { kind: o.serif ? 'serif' : 'body', weight: o.serif ? 500 : 600, start: Math.min(38, rh / u * 0.42), min: 15, valign: 'middle', maxLines: 2, color: o.color || P.ink, label: 'Point', lh: 1.18 });
    });
    return y + rh * n;
  }
  /* body paragraph + optional list, sharing a height. returns bottom y */
  function body(d, g, P, x, y, w, h, o) {
    o = o || {}; const cfg = d.cfg, rows = studioRows(cfg, 6), y0 = y; let text = String(cfg.summary || '').trim();
    if (o.dateline && has(cfg.venue)) text = cfg.venue.trim().toUpperCase() + ' — ' + text;
    const need = rows.length ? rows.length * (g.land || d.H < 1200 ? 72 : 92) * g.u + (o.title ? 52 * g.u : 0) + 26 * g.u : 0, bh = rows.length ? Math.max(h - need, h * 0.36) : h;
    if (text) y = sText(d, g, P, text, x, y, w, bh, { kind: o.serif ? 'serif' : 'body', weight: o.serif ? 400 : 500, start: o.start || 40, min: 18, color: o.color || P.ink, lh: 1.32, label: o.what || 'Body' }).bottom + 26 * g.u;
    if (rows.length) { if (o.title) { sLine(d, g, P, o.title, x, y, w, { kind: 'head', weight: 800, start: 26, min: 14, upper: true, color: o.titleColor || ink(P), boxH: 40 * g.u }); y += 52 * g.u; } y = list(d, g, P, x, y, w, h - (y - y0), rows, o.list); }
    return y;
  }
  /* signatory block: caption, name, role, contact. returns its height */
  const signH = (d, g) => (has(d.cfg.person) || has(d.cfg.role) || has(d.cfg.contact)) ? 168 * g.u : 0;
  function sign(d, g, P, x, y, w, o) {
    o = o || {}; const cfg = d.cfg, u = g.u, al = o.align || 'left'; let yy = y;
    if (o.cap) { sLine(d, g, P, o.cap, x, yy, w, { kind: 'head', weight: 800, start: 22, min: 12, upper: true, color: o.capColor || ink(P), align: al, boxH: 32 * u }); yy += 38 * u; }
    if (has(cfg.person)) yy = sText(d, g, P, cfg.person, x, yy, w, 54 * u, { kind: o.serif ? 'serif' : 'head', weight: 800, start: 40, min: 16, color: P.ink, align: al, maxLines: 1, label: 'Name' }).bottom + 2 * u;
    if (has(cfg.role)) yy = sText(d, g, P, cfg.role, x, yy, w, 40 * u, { kind: 'body', weight: 600, start: 28, min: 14, color: P.sub, align: al, maxLines: 1, label: 'Role' }).bottom + 2 * u;
    if (has(cfg.contact)) sText(d, g, P, cfg.contact, x, yy + 4 * u, w, 40 * u, { kind: 'body', weight: 600, start: 28, min: 14, color: P.sub, align: al, maxLines: 1, label: 'Contact' });
  }
  const split = (d, g, f, ratio) => { const gap = 64 * g.u, lw = (f.w - gap) * (ratio || 0.42); return { L: { x: f.x, w: lw }, R: { x: f.x + lw + gap, w: f.w - lw - gap } }; };
  const labelBar = (d, g, P, x, y, text, o) => has(text) ? sLabel(d, g, P, x, y, text, (o && o.style) || 'bar', { size: (o && o.size) || 26 }) : { h: 0 };
  const defn = (key, name, blurb, uses, labels, defaults, sample, draw) => defineLayout(F, key, name, blurb, { photo: 'none', sizes: ['a4'], uses, labels, defaults, sample }, draw);

  /* ====================== PRESS RELEASE ====================== */
  const PR = ['headline', 'venue', 'summary', 'rows', 'person', 'role', 'contact', 'label', 'dateISO'];
  const PRL = { venue: { label: 'Dateline (city)', hint: 'e.g. LAGOS' }, rows: { label: 'Key points', hint: 'one per line' }, summary: { label: 'Body', hint: 'the full statement' }, person: { label: 'Media contact name', hint: 'spokesperson' }, role: { label: 'Media contact title', hint: 'optional' }, contact: { label: 'Media contact line', hint: 'phone, email or website' } };
  const PRS = { label: 'PRESS RELEASE', headline: 'Union calls off planned strike after talks', venue: 'Lagos', summary: 'The union said on Friday that it had reached an agreement with the employer after two days of negotiation and that work will resume on Monday. Both sides thanked mediators for their role.', rows: 'Strike suspended with immediate effect\nWork resumes Monday 8:00 AM\nFull agreement to be signed next week', person: 'Chidi Eze', role: 'Head of Communications', contact: 'press@example.com · 0800 000 0000' };
  const PRD = { label: 'PRESS RELEASE' };
  defn('pr-classic', 'Press Release · Classic', 'Release page: FOR IMMEDIATE RELEASE, serif headline, dateline body, key points, media contact and ###.', PR, PRL, PRD, PRS, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const f = fr(d, g, P), { ctx, W } = d, u = g.u, cfg = d.cfg; const sh = signH(d, g) + 60 * u;
    let y = f.top; const sp = wide ? split(d, g, f, 0.44) : null, hx = sp ? sp.L.x : f.x, hw = sp ? sp.L.w : f.w;
    y += labelBar(d, g, P, hx, y, cfg.label).h + 22 * u;
    sLine(d, g, P, 'FOR IMMEDIATE RELEASE', hx, y, hw, { kind: 'head', weight: 800, start: 26, min: 13, upper: true, color: P.sub, boxH: 36 * u }); if (!sp) sLine(d, g, P, dateTxt(d), hx, y, hw, { kind: 'body', weight: 600, start: 26, min: 13, color: P.sub, align: 'right', boxH: 36 * u }); else sLine(d, g, P, dateTxt(d), hx, y + 40 * u, hw, { kind: 'body', weight: 600, start: 26, min: 13, color: P.sub, boxH: 36 * u });
    y += (sp ? 90 : 56) * u; sRule(d, hx, y, hw, ink(P), 5 * u); y += 28 * u;
    const hb = sp ? f.b - y : Math.min(f.b - y - sh - 200 * u, 270 * u);
    const hr = sText(d, g, P, cfg.headline, hx, y, hw, hb, { kind: 'serif', weight: 800, start: 88, min: 32, lh: 1.08, label: 'Headline' }); y = hr.bottom + 28 * u;
    let bx = f.x, bw = f.w, by = y, bb = f.b - sh; if (sp) { bx = sp.R.x; bw = sp.R.w; by = f.top; bb = f.b - sh; sRule(d, sp.R.x - 32 * u, f.top, 3 * u, P.line || hexA(P.ink, 0.2), f.b - f.top); }
    const end = body(d, g, P, bx, by, bw, bb - by, { dateline: true, serif: true, title: 'KEY POINTS', list: { kind: 'dot', serif: false }, split: 0.5, what: 'Body' });
    const sy = f.b - sh + 10 * u; sRule(d, bx, sy - 14 * u, bw, hexA(P.ink, 0.25), 2 * u); sign(d, g, P, bx, sy + 4 * u, bw, { cap: 'MEDIA CONTACT' });
    ctx.save(); ctx.fillStyle = P.sub; ctx.font = d.font('head', 34 * u, 800); ctx.textAlign = bx === f.x ? 'right' : 'right'; ctx.textBaseline = 'top'; ctx.fillText('###', bx + bw, sy + 4 * u); ctx.restore(); void end;
  });
  defn('pr-sidebar', 'Press Release · Sidebar', 'A coloured spine carries the label and date; headline, body and contact sit in one column beside it.', PR, PRL, PRD, PRS, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const { ctx, W, H } = d, u = g.u, cfg = d.cfg, sw = wide ? 300 * u : 190 * u;
    const f = fr(d, g, P, { logoX: sw + 40 * u }); ctx.fillStyle = P.accent; ctx.fillRect(0, 0, sw, f.fy - 6 * u);
    ctx.save(); ctx.translate(sw / 2 + 8 * u, (f.fy - 6 * u) / 2 + 40 * u); ctx.rotate(-Math.PI / 2); ctx.fillStyle = P.onAccent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = d.font('head', 64 * u, 800); ctx.fillText(fitOne(d, String(cfg.label || 'PRESS RELEASE').toUpperCase(), (f.fy - 200 * u), 'head', 800, 64 * u, 24 * u), 0, 0); ctx.restore();
    ctx.save(); ctx.fillStyle = P.onAccent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = d.font('body', 22 * u, 700); ctx.restore(); sLine(d, g, P, Dt.upper(cfg.dateISO), 12 * u, g.top + 14 * u, sw - 24 * u, { kind: 'body', weight: 700, start: 22, min: 10, color: P.onAccent, align: 'center', boxH: 36 * u });
    const x = sw + 44 * u, w = W - g.m - x; let y = g.top + 110 * u;
    sLine(d, g, P, 'FOR IMMEDIATE RELEASE', x, y, w, { kind: 'head', weight: 800, start: 26, min: 13, upper: true, color: ink(P), boxH: 36 * u }); y += 54 * u;
    const sh = signH(d, g) + 40 * u, hb = wide ? 130 * u : Math.min(300 * u, (f.b - y) * 0.32);
    y = sText(d, g, P, cfg.headline, x, y, w, hb, { kind: 'head', weight: 800, start: 84, min: 30, upper: true, lh: 0.98, label: 'Headline' }).bottom + 28 * u;
    body(d, g, P, x, y, w, f.b - sh - y, { dateline: true, title: 'KEY POINTS', list: { kind: 'dot' }, start: 38, split: 0.5 });
    const sy = f.b - sh + 20 * u; sign(d, g, P, x, sy, w, { cap: 'MEDIA CONTACT' }); ctx.save(); ctx.fillStyle = P.sub; ctx.font = d.font('head', 34 * u, 800); ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText('###', x + w, sy); ctx.restore();
  });
  defn('pr-banner', 'Press Release · Banner', 'Full-width banner with the label, a release chip, headline, body and a key-points panel.', PR, PRL, PRD, PRS, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const { ctx, W } = d, u = g.u, cfg = d.cfg, bh = 210 * u;
    const f = fr(d, g, P, { noLogo: true }); ctx.fillStyle = P.accent; ctx.fillRect(0, 0, W, g.top + bh - g.m);
    sLogo(d, g, { tone: P.onAccent === '#ffffff' ? 'dark' : 'light' }, g.left, g.top - g.m * 0.4, 260 * u, 70 * u, 'left', false);
    sLine(d, g, P, cfg.label || 'PRESS RELEASE', g.left, g.top + 28 * u, W - 2 * g.m, { kind: 'head', weight: 800, start: 90, min: 30, upper: true, color: P.onAccent, align: 'center', boxH: 100 * u });
    let y = g.top + bh + 18 * u; sLine(d, g, P, 'FOR IMMEDIATE RELEASE   ·   ' + dateTxt(d).toUpperCase(), f.x, y, f.w, { kind: 'head', weight: 800, start: 26, min: 13, color: P.sub, boxH: 40 * u }); y += 60 * u;
    const sh = signH(d, g) + 30 * u; const rows = studioRows(cfg, 5), land = wide, pw = land ? f.w * (d.H < 1200 && d.W < 1200 ? 0.42 : 0.34) : f.w;
    const hb = land ? 110 * u : Math.min(230 * u, (f.b - y) * 0.24);
    const hb2 = sText(d, g, P, cfg.headline, f.x, y, f.w, hb, { kind: 'head', weight: 800, start: land ? 60 : 78, min: 28, upper: true, lh: 1, align: 'center', label: 'Headline' }).bottom + 20 * u;
    const text = (has(cfg.venue) ? cfg.venue.trim().toUpperCase() + ' — ' : '') + String(cfg.summary || '');
    if (land) { const bw = f.w - pw - 50 * u; sText(d, g, P, text, f.x, hb2, bw, f.b - sh - hb2, { kind: 'body', weight: 500, start: 36, min: 17, lh: 1.3, label: 'Body' }); const px = f.x + bw + 50 * u; ctx.fillStyle = P.panel; rr(ctx, px, hb2, pw, f.b - sh - hb2, 18 * u); ctx.fill(); if (rows.length) { sLine(d, g, P, 'KEY POINTS', px + 28 * u, hb2 + 24 * u, pw - 56 * u, { kind: 'head', weight: 800, start: 24, min: 12, upper: true, color: ink(P), boxH: 36 * u }); list(d, g, P, px + 28 * u, hb2 + 62 * u, pw - 56 * u, f.b - sh - hb2 - 74 * u, rows, { kind: 'dot', rh: 64 }); } }
    else { const avail = f.b - sh - hb2, ph = rows.length ? Math.min(avail * 0.6, 100 * u + rows.length * 92 * u) : 0; sText(d, g, P, text, f.x, hb2, f.w, avail - ph - 20 * u, { kind: 'body', weight: 500, start: 38, min: 17, lh: 1.3, label: 'Body' }); if (ph) { const py = f.b - sh - ph; ctx.fillStyle = P.panel; rr(ctx, f.x, py, f.w, ph, 18 * u); ctx.fill(); sLine(d, g, P, 'KEY POINTS', f.x + 28 * u, py + 20 * u, f.w - 56 * u, { kind: 'head', weight: 800, start: 24, min: 12, upper: true, color: ink(P), boxH: 36 * u }); list(d, g, P, f.x + 28 * u, py + 66 * u, f.w - 56 * u, ph - 80 * u, rows, { kind: 'dot', rh: 86 }); } }
    const sy = f.b - sh + 16 * u; sRule(d, f.x, sy - 14 * u, f.w, hexA(P.ink, 0.22), 2 * u); sign(d, g, P, f.x, sy + 2 * u, f.w * 0.8, { cap: 'MEDIA CONTACT' }); ctx.save(); ctx.fillStyle = P.sub; ctx.font = d.font('head', 34 * u, 800); ctx.textAlign = 'right'; ctx.textBaseline = 'top'; ctx.fillText('###', f.x + f.w, sy + 2 * u); ctx.restore();
  });

  /* ====================== REJOINDER ====================== */
  const RJ = ['headline', 'quote', 'rows', 'summary', 'person', 'role', 'contact', 'label', 'dateISO'];
  const RJL = { quote: { label: 'Statement responded to', hint: 'the claim or article, without quote marks' }, headline: { label: 'Our position', hint: 'one-line headline of the response' }, rows: { label: 'Points of response', hint: 'one per line' }, summary: { label: 'Closing statement', hint: 'optional' }, person: { label: 'Signed by' }, role: { label: 'Title / organisation' } };
  const RJS = { label: 'REJOINDER', headline: 'The claims in the article are false and misleading', quote: 'The company diverted public funds meant for the road project and failed to complete the work on time.', rows: 'All project funds are audited and accounted for\nThe delay was caused by a court injunction, not mismanagement\nThe contract documents are available for inspection', summary: 'We urge the publisher to retract the claim and correct the record.', person: 'Dr. Amina Bello', role: 'Commissioner for Infrastructure', contact: 'press@example.com' };
  const RJD = { label: 'REJOINDER' };
  defn('rj-points', 'Rejoinder · Point by Point', 'Quoted claim in a tinted box, then our position and numbered points, closing and signature.', RJ, RJL, RJD, RJS, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const f = fr(d, g, P), { ctx } = d, u = g.u, cfg = d.cfg, sh = signH(d, g) + 50 * u; let y = f.top;
    const sp = wide ? split(d, g, f, 0.44) : null, lx = sp ? sp.L.x : f.x, lw = sp ? sp.L.w : f.w;
    y += labelBar(d, g, P, lx, y, cfg.label).h + 26 * u;
    if (has(cfg.quote)) { sLine(d, g, P, 'IN RESPONSE TO', lx, y, lw, { kind: 'head', weight: 800, start: 24, min: 12, upper: true, color: P.sub, boxH: 34 * u }); y += 42 * u; const qh = sp ? Math.min(330 * u, f.b - y) : Math.min(280 * u, (f.b - y) * 0.26); ctx.fillStyle = P.panel; rr(ctx, lx, y, lw, qh, 14 * u); ctx.fill(); ctx.fillStyle = ink(P); ctx.fillRect(lx, y, 10 * u, qh);
      sText(d, g, P, '“' + cfg.quote.trim() + '”', lx + 40 * u, y + 16 * u, lw - 70 * u, qh - 32 * u, { kind: 'serif', weight: 500, italic: true, start: 38, min: 16, valign: 'middle', color: P.sub === P.ink ? P.ink : P.ink, label: 'Statement' }); y += qh + 34 * u; }
    let rx = lx, rw = lw; if (sp) { rx = sp.R.x; rw = sp.R.w; y = f.top; }
    const hr = sText(d, g, P, cfg.headline, rx, y, rw, sp ? 230 * u : Math.min(260 * u, (f.b - sh - y) * 0.3), { kind: 'head', weight: 800, start: 70, min: 28, lh: 1.05, upper: true, label: 'Position' }); y = hr.bottom + 22 * u;
    y = body(d, g, P, rx, y, rw, f.b - sh - y, { list: { kind: 'num' }, start: 36, split: 0.28, color: P.ink });
    const sy = f.b - sh + 24 * u; sRule(d, rx, sy - 16 * u, rw, hexA(P.ink, 0.25), 2 * u); sign(d, g, P, rx, sy, rw * 0.7, { cap: 'SIGNED' }); sLine(d, g, P, dateTxt(d), rx + rw * 0.5, sy, rw * 0.5, { kind: 'body', weight: 600, start: 26, min: 13, color: P.sub, align: 'right', boxH: 36 * u });
  });
  defn('rj-panels', 'Rejoinder · Claim vs Response', 'Two clear panels: THE CLAIM and OUR RESPONSE, with the signature underneath.', RJ, RJL, RJD, RJS, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const f = fr(d, g, P), { ctx } = d, u = g.u, cfg = d.cfg, sh = signH(d, g) + 40 * u; let y = f.top;
    y += labelBar(d, g, P, f.x, y, cfg.label).h + 22 * u;
    const hb = Math.min(wide ? 100 * u : 200 * u, (f.b - y) * 0.2); y = sText(d, g, P, cfg.headline, f.x, y, f.w, hb, { kind: 'head', weight: 800, start: wide ? 56 : 76, min: 28, upper: true, lh: 1, label: 'Position' }).bottom + 26 * u;
    const avail = f.b - sh - y, gap = 30 * u, pw = wide ? (f.w - gap) / 2 : f.w, ph1 = wide ? avail : Math.min(avail * 0.27, 250 * u), ph2 = wide ? avail : avail - ph1 - gap;
    const p2x = wide ? f.x + pw + gap : f.x, p2y = wide ? y : y + ph1 + gap;
    ctx.fillStyle = P.panel; rr(ctx, f.x, y, pw, ph1, 18 * u); ctx.fill(); sLine(d, g, P, 'THE CLAIM', f.x + 30 * u, y + 24 * u, pw - 60 * u, { kind: 'head', weight: 800, start: 26, min: 12, upper: true, color: P.sub, boxH: 38 * u });
    sText(d, g, P, has(cfg.quote) ? '“' + cfg.quote.trim() + '”' : '', f.x + 30 * u, y + 72 * u, pw - 60 * u, ph1 - 96 * u, { kind: 'serif', weight: 500, italic: true, start: 36, min: 15, color: P.ink, label: 'Statement' });
    ctx.strokeStyle = ink(P); ctx.lineWidth = 5 * u; rr(ctx, p2x, p2y, pw, ph2, 18 * u); ctx.stroke(); sLine(d, g, P, 'OUR RESPONSE', p2x + 30 * u, p2y + 24 * u, pw - 60 * u, { kind: 'head', weight: 800, start: 26, min: 12, upper: true, color: ink(P), boxH: 38 * u });
    body(d, g, P, p2x + 30 * u, p2y + 78 * u, pw - 60 * u, ph2 - 100 * u, { list: { kind: 'num', rh: 96 }, start: 34, split: 0.3 });
    const sy = f.b - sh + 22 * u; sign(d, g, P, f.x, sy, f.w * 0.6, { cap: 'SIGNED' }); sLine(d, g, P, dateTxt(d), f.x + f.w * 0.55, sy, f.w * 0.45, { kind: 'body', weight: 600, start: 26, min: 13, color: P.sub, align: 'right', boxH: 36 * u });
  });
  defn('rj-letter', 'Rejoinder · Formal Letter', 'Letter layout in serif: date, RE: line, numbered paragraphs and a signed block.', RJ, RJL, RJD, RJS, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const f0 = fr(d, g, P), u = g.u, f = wide ? Object.assign({}, f0, { w: split(d, g, f0, 0.46).L.w }) : f0, { ctx } = d, cfg = d.cfg, sh = signH(d, g) + 70 * u; let y = f.top;
    sLine(d, g, P, dateTxt(d), f.x, y - 20 * u, f.w, { kind: 'body', weight: 600, start: 26, min: 13, color: P.sub, align: 'right', boxH: 36 * u }); y += 34 * u;
    sLine(d, g, P, cfg.label || 'REJOINDER', f.x, y, f.w, { kind: 'serif', weight: 800, start: 84, min: 30, upper: true, align: 'center', color: P.ink, boxH: 110 * u }); y += 124 * u; sRule(d, f.x, y, f.w, ink(P), 5 * u); sRule(d, f.x, y + 12 * u, f.w, ink(P), 2 * u); y += 44 * u;
    if (has(cfg.quote)) y = sText(d, g, P, 'RE:  ' + cfg.quote.trim(), f.x, y, f.w, Math.min(210 * u, (f.b - sh - y) * 0.24), { kind: 'serif', weight: 700, italic: true, start: 38, min: 16, color: P.sub, label: 'Statement' }).bottom + 24 * u;
    y = sText(d, g, P, cfg.headline, f.x, y, f.w, Math.min(230 * u, (f.b - sh - y) * 0.28), { kind: 'serif', weight: 800, start: 56, min: 24, lh: 1.1, label: 'Position' }).bottom + 24 * u;
    let bx = f.x, bw = f.w, by = y; if (wide) { const sp = split(d, g, f0, 0.46); bx = sp.R.x; bw = sp.R.w; by = f.top; sRule(d, bx - 32 * u, f.top, 3 * u, hexA(P.ink, 0.2), f.b - f.top); }
    body(d, g, P, bx, by, bw, f0.b - sh - by, { serif: true, start: 36, list: { kind: "num", serif: true }, split: 0.28 });
    const sy = f.b - sh + 34 * u; sRule(d, bx, sy - 8 * u, 360 * u, hexA(P.ink, 0.4), 2 * u); sign(d, g, P, bx, sy + 6 * u, bw * 0.8, { serif: true });
  });

  /* ====================== MEMO ====================== */
  const MM = ['headline', 'venue', 'person', 'role', 'summary', 'rows', 'contact', 'label', 'dateISO'];
  const MML = { headline: { label: 'Subject', hint: 'what the memo is about' }, venue: { label: 'To', hint: 'e.g. All staff, Editorial team' }, person: { label: 'From' }, role: { label: 'From (title)', hint: 'optional' }, summary: { label: 'Message', hint: 'the memo body' }, rows: { label: 'Action items', hint: 'one per line' }, contact: { label: 'Reference / cc', hint: 'e.g. Ref: HR/12 · cc: Directors' } };
  const MMS = { label: 'MEMO', headline: 'Office hours during the holiday period', venue: 'All staff', person: 'Dr. Amina Bello', role: 'Managing Editor', summary: 'Please note the arrangements for the coming holiday period. The newsroom stays open with a reduced desk, and all leave requests must be confirmed by Friday.', rows: 'Confirm your leave dates by Friday\nHand over open stories before you go\nDuty desk rota will be shared on Monday', contact: 'Ref: ED/12/26 · cc: Directors' };
  const MMD = { label: 'MEMO' };
  const metaRows = d => [['TO', d.cfg.venue], ['FROM', [d.cfg.person, d.cfg.role].filter(has).join(', ')], ['DATE', dateTxt(d)], ['REF', d.cfg.contact]].filter(r => has(r[1]));
  defn('mm-classic', 'Memo · Classic', 'MEMORANDUM heading, ruled TO / FROM / DATE table, subject, body and action items.', MM, MML, MMD, MMS, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const f = fr(d, g, P), { ctx } = d, u = g.u, cfg = d.cfg; let y = f.top - 10 * u;
    const sp = wide ? split(d, g, f, 0.42) : null, lx = sp ? sp.L.x : f.x, lw = sp ? sp.L.w : f.w;
    y += sText(d, g, P, String(cfg.label || 'MEMO') === 'MEMO' ? 'MEMORANDUM' : cfg.label, lx, y, lw, 120 * u, { kind: 'serif', weight: 800, start: 96, min: 30, upper: true, maxLines: 1, color: P.ink, label: 'Label' }).size ? 0 : 0; y = f.top + 120 * u;
    sRule(d, lx, y, lw, ink(P), 6 * u); y += 26 * u;
    const meta = metaRows(d), rh = 62 * u; meta.forEach((r, i) => { const ry = y + i * rh; sLine(d, g, P, r[0] + ':', lx, ry, 150 * u, { kind: 'head', weight: 800, start: 26, min: 12, color: ink(P), boxH: rh }); sLine(d, g, P, r[1], lx + 160 * u, ry, lw - 160 * u, { kind: 'body', weight: 600, start: 30, min: 13, color: P.ink, boxH: rh }); sRule(d, lx, ry + rh - 2 * u, lw, hexA(P.ink, 0.2), 2 * u); }); y += meta.length * rh + 24 * u;
    sLine(d, g, P, 'SUBJECT:', lx, y, lw, { kind: 'head', weight: 800, start: 24, min: 12, color: ink(P), boxH: 34 * u }); y += 38 * u;
    const hr = sText(d, g, P, cfg.headline, lx, y, lw, sp ? f.b - y : 200 * u, { kind: 'head', weight: 800, start: 56, min: 24, lh: 1.08, label: 'Subject' }); y = hr.bottom + 24 * u;
    let bx = lx, bw = lw; if (sp) { bx = sp.R.x; bw = sp.R.w; y = f.top; sRule(d, bx - 32 * u, f.top, 3 * u, hexA(P.ink, 0.2), f.b - f.top); }
    sRule(d, bx, y, bw, hexA(P.ink, 0.25), 2 * u); y += 24 * u;
    body(d, g, P, bx, y, bw, f.b - y, { serif: true, start: 36, title: 'ACTION ITEMS', list: { kind: 'box' }, split: 0.5 });
  });
  defn('mm-boxed', 'Memo · Boxed', 'Colour header bar with MEMO, a TO / FROM / DATE grid, subject, body and an action checklist.', MM, MML, MMD, MMS, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const { ctx, W } = d, u = g.u, cfg = d.cfg, bh = 190 * u; const f = fr(d, g, P, { noLogo: true }); ctx.fillStyle = P.accent; ctx.fillRect(0, 0, W, g.top + bh - g.m);
    sLogo(d, g, { tone: P.onAccent === '#ffffff' ? 'dark' : 'light' }, g.left, g.top - g.m * 0.4, 260 * u, 70 * u, 'left', false);
    sLine(d, g, P, cfg.label || 'MEMO', g.left, g.top + 24 * u, W - 2 * g.m, { kind: 'head', weight: 800, start: 110, min: 36, upper: true, color: P.onAccent, align: 'right', boxH: 100 * u });
    let y = g.top + bh + 20 * u; const meta = metaRows(d), cols = wide ? Math.min(meta.length, 4) : 2, cw = (f.w - (cols - 1) * 20 * u) / cols, rows = Math.ceil(meta.length / cols), ch = 118 * u;
    ctx.fillStyle = P.panel; rr(ctx, f.x, y, f.w, rows * ch + 20 * u, 16 * u); ctx.fill();
    meta.forEach((r, i) => { const cx = f.x + 20 * u + (i % cols) * (cw), cy = y + 10 * u + Math.floor(i / cols) * ch; sLine(d, g, P, r[0], cx, cy + 10 * u, cw - 30 * u, { kind: 'head', weight: 800, start: 22, min: 11, upper: true, color: ink(P), boxH: 30 * u }); sText(d, g, P, r[1], cx, cy + 44 * u, cw - 30 * u, 62 * u, { kind: 'body', weight: 700, start: 30, min: 13, maxLines: 2, color: P.ink, label: r[0] }); }); y += rows * ch + 46 * u;
    y = sText(d, g, P, cfg.headline, f.x, y, f.w, Math.min(210 * u, (f.b - y) * 0.26), { kind: 'head', weight: 800, start: 66, min: 26, upper: true, lh: 1, label: 'Subject' }).bottom + 24 * u;
    body(d, g, P, f.x, y, f.w, f.b - y, { start: 36, title: 'ACTION ITEMS', list: { kind: 'box' }, split: 0.5 });
  });
  defn('mm-sidebar', 'Memo · Sidebar', 'A tinted side column holds TO / FROM / DATE / REF; subject, body and actions run beside it.', MM, MML, MMD, MMS, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const { ctx, W } = d, u = g.u, cfg = d.cfg, sw = (wide ? 520 : 340) * u;
    const f = fr(d, g, P, { noLogo: true }); ctx.fillStyle = P.panel; ctx.fillRect(0, 0, sw, f.fy - 6 * u); ctx.fillStyle = P.accent; ctx.fillRect(sw - 8 * u, 0, 8 * u, f.fy - 6 * u);
    sLogo(d, g, P, g.left, g.top - g.m * 0.4, sw - g.left - 40 * u, 76 * u, 'left', false);
    sLine(d, g, P, cfg.label || 'MEMO', g.left, g.top + 110 * u, sw - g.left - 40 * u, { kind: 'head', weight: 800, start: 84, min: 28, upper: true, color: ink(P), boxH: 110 * u });
    let y = g.top + 260 * u; metaRows(d).forEach(r => { sLine(d, g, P, r[0], g.left, y, sw - g.left - 40 * u, { kind: 'head', weight: 800, start: 22, min: 11, upper: true, color: ink(P), boxH: 30 * u }); const h = sText(d, g, P, r[1], g.left, y + 34 * u, sw - g.left - 50 * u, 116 * u, { kind: 'body', weight: 700, start: 30, min: 13, maxLines: 3, color: P.ink, label: r[0] }); y = Math.max(h.bottom, y + 80 * u) + 30 * u; });
    const x = sw + 44 * u, w = W - g.m - x; let yy = f.top - 6 * u;
    yy = sText(d, g, P, cfg.headline, x, yy, w, Math.min(320 * u, (f.b - yy) * 0.34), { kind: 'head', weight: 800, start: 80, min: 28, upper: true, lh: 1, label: 'Subject' }).bottom + 26 * u; sRule(d, x, yy, w, hexA(P.ink, 0.25), 2 * u); yy += 24 * u;
    body(d, g, P, x, yy, w, f.b - yy, { start: 36, title: 'ACTION ITEMS', list: { kind: 'box' }, split: 0.5 });
  });
})();
