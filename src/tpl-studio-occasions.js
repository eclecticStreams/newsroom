/* Graphic Studio — family 5: Occasions & greetings (1.8.2). Six occasions x three designed layouts x 4 tones = 72 templates.
   Independence, Welcome back to school, New Year, Christmas, Congratulations, Birthday. Each occasion has its own festive colours;
   the tone decides whether the page is deep, light paper, brand-coloured or ink. Logo, footer and contact come from the Brand Kit. */
(function () {
  const F = 'occasion';
  const NEXT_YEAR = String(new Date().getMonth() >= 9 ? new Date().getFullYear() + 1 : new Date().getFullYear());
  const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /* festive palettes: deep = dark page, paper = light page, ink = text on paper, c1..c3 = accents, p-variants read on paper */
  const TH = {
    indep: { deep: '#06361f', paper: '#f5f9f2', ink: '#0a2e1b', c1: '#13a35e', c2: '#ffffff', c3: '#7fd3a2', c1p: '#0b8a4b', c2p: '#cfe8d8' },
    school: { deep: '#10264f', paper: '#fff8e8', ink: '#10264f', c1: '#ffc928', c2: '#ff6b4a', c3: '#3ec1d3', c1p: '#f0a800', c2p: '#ff6b4a' },
    ny: { deep: '#0a0b1c', paper: '#faf6ea', ink: '#14142b', c1: '#f2c14e', c2: '#ffe9a8', c3: '#9b7bff', c1p: '#b8871f', c2p: '#d9b866' },
    xmas: { deep: '#0d3b2c', paper: '#fbf6ec', ink: '#143528', c1: '#d62839', c2: '#f2c14e', c3: '#ffffff', c1p: '#c01f31', c2p: '#b8871f' },
    cong: { deep: '#161235', paper: '#fbf7ee', ink: '#1d1740', c1: '#f2b632', c2: '#ff7a9c', c3: '#7fd3c2', c1p: '#c98a0a', c2p: '#e8587f' },
    bday: { deep: '#2a0f4a', paper: '#fff6f2', ink: '#2a1245', c1: '#ff4f8b', c2: '#ffd23f', c3: '#34d1bf', c1p: '#e63a78', c2p: '#f0b400', c4: '#7a5cff' }
  };
  function pal(d, P, k) {
    const t = TH[k], tone = P.tone; let Q;
    if (tone === 'light') Q = { bg: t.paper, ink: t.ink, sub: hexA(t.ink, 0.74), a1: t.c1p, a2: t.c2p, a3: t.c3, a4: t.c4 || t.c3, panel: '#ffffff', deep: t.deep };
    else if (tone === 'brand') Q = { bg: P.bg, ink: P.ink, sub: P.sub, a1: P.accent, a2: hexA(P.ink, 0.9), a3: hexA(P.ink, 0.55), a4: P.accent, panel: P.panel, deep: shade(P.bg, -0.3) };
    else if (tone === 'ink') Q = { bg: '#07080d', ink: '#ffffff', sub: 'rgba(255,255,255,.78)', a1: t.c1, a2: t.c2, a3: t.c3, a4: t.c4 || t.c3, panel: '#12141d', deep: '#000000' };
    else Q = { bg: t.deep, ink: '#ffffff', sub: 'rgba(255,255,255,.82)', a1: t.c1, a2: t.c2, a3: t.c3, a4: t.c4 || t.c3, panel: shade(t.deep, 0.1), deep: shade(t.deep, -0.3) };
    Q.on1 = readableOn(/^#/.test(Q.a1) ? Q.a1 : '#ffffff'); Q.light = tone === 'light'; Q.th = t;
    Q.P = { tone: tone === 'light' ? 'light' : 'dark', ink: Q.ink, sub: Q.sub, accent: Q.a1, onAccent: Q.on1, bg: Q.bg, panel: Q.panel, line: hexA(/^#/.test(Q.ink) ? Q.ink : '#ffffff', 0.2) };
    return Q;
  }
  const footH = (g, d) => Math.max(120 * g.u * (d.b.showQR && (d.cfg.url || d.b.qrDefault) && d.cfg.qr !== false ? 1 : 0.4), 44 * g.u);
  const star = (ctx, x, y, r, col, rot) => { ctx.save(); ctx.translate(x, y); ctx.rotate(rot == null ? -Math.PI / 2 : rot); ctx.fillStyle = col; ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5, q = i % 2 ? r * 0.46 : r; ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q); } ctx.closePath(); ctx.fill(); ctx.restore(); };
  const spark = (ctx, x, y, r, col) => { ctx.save(); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r); ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill(); ctx.restore(); };
  const arch = (ctx, x, y, w, h) => { ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x, y + w / 2); ctx.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); ctx.lineTo(x + w, y + h); ctx.closePath(); };
  function confetti(d, g, seed, n, cols, avoid, a) {
    const { ctx, W, H } = d, r = rnd(seed), u = g.u; ctx.save();
    for (let i = 0; i < n; i++) {
      const x = r() * W, y = r() * H, s = (9 + r() * 20) * u, col = cols[Math.floor(r() * cols.length)], rot = r() * 6.28, kind = r(), al = a == null ? 0.9 : a;
      if (avoid && x > avoid.x - s && x < avoid.x + avoid.w + s && y > avoid.y - s && y < avoid.y + avoid.h + s) continue;
      ctx.globalAlpha = al * (0.55 + r() * 0.45); ctx.fillStyle = col; ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      if (kind < 0.5) ctx.fillRect(-s * 0.6, -s * 0.22, s * 1.2, s * 0.44); else if (kind < 0.8) { ctx.beginPath(); ctx.arc(0, 0, s * 0.3, 0, 7); ctx.fill(); } else { ctx.beginPath(); ctx.moveTo(0, -s * 0.5); ctx.lineTo(s * 0.45, s * 0.4); ctx.lineTo(-s * 0.45, s * 0.4); ctx.closePath(); ctx.fill(); }
      ctx.restore();
    }
    ctx.restore();
  }
  function balloon(ctx, x, y, r, col) {
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = Math.max(2, r * 0.03); ctx.beginPath(); ctx.moveTo(x, y + r * 1.22); ctx.bezierCurveTo(x - r * 0.3, y + r * 1.7, x + r * 0.3, y + r * 2.1, x, y + r * 2.6); ctx.stroke();
    ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y, r * 0.82, r, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(x, y + r * 0.98); ctx.lineTo(x - r * 0.12, y + r * 1.22); ctx.lineTo(x + r * 0.12, y + r * 1.22); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.38, r * 0.14, r * 0.28, 0.5, 0, 7); ctx.fill(); ctx.restore();
  }
  function rays(d, cx, cy, n, col, al, rad) { const ctx = d.ctx; ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = col; ctx.globalAlpha = al; for (let i = 0; i < n; i += 2) { const a0 = i * 2 * Math.PI / n, a1 = (i + 1) * 2 * Math.PI / n; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a0) * rad, Math.sin(a0) * rad); ctx.lineTo(Math.cos(a1) * rad, Math.sin(a1) * rad); ctx.closePath(); ctx.fill(); } ctx.restore(); }
  function setup(d, g, P, k) { const Q = pal(d, P, k), fh = footH(g, d), fy = g.bottom - fh; d.cfg.noPhotoWarn = true; sBg(d, Q.P); return { Q, P2: Q.P, fh, fy, ctx: d.ctx, W: d.W, H: d.H, u: g.u, cfg: d.cfg }; }
  const foot = (d, g, S, x, w) => sFooter(d, g, S.P2, x == null ? g.left : x, S.fy, w == null ? S.W - 2 * g.m : w, { color: S.Q.sub, handleColor: S.Q.ink });
  /* label + headline + message (+ sign-off) stacked inside a box */
  function words(d, g, S, box, o) {
    o = o || {}; const cfg = d.cfg, u = g.u, sign = !o.noSign && (cfg.person || '').trim() && !o.person, sh = sign ? 92 * u : 0, al = box.align || 'center';
    const r = sStack(d, g, S.P2, { x: box.x, y: box.y, w: box.w, h: box.h - sh }, { label: cfg.label && !o.noLabel ? { text: cfg.label, style: o.label || 'pill', size: o.lsize || 26 } : null, head: { text: cfg.headline, serif: o.serif, start: o.start || 130, min: o.min || 40, weight: o.weight, upper: o.upper, color: o.hc || S.Q.ink, lh: o.lh }, body: { text: cfg.summary, start: o.bstart || 40, maxH: o.bmax || 280, italic: o.italic, color: o.bc || S.Q.sub }, align: al, gap: o.gap || 28 }, o.valign || 'middle');
    if (sign) sText(d, g, S.P2, cfg.person, box.x, box.y + box.h - sh + 10 * u, box.w, sh - 10 * u, { kind: 'head', weight: 800, start: 36, min: 18, align: al, upper: true, color: o.sc || S.Q.ink, label: 'Sign-off', maxLines: 1 });
    return r;
  }
  const box = (d, g, S, o) => { o = o || {}; const u = g.u, W = d.W; if (g.land) { const x = o.lx == null ? W * 0.46 : o.lx, w = (o.lw == null ? W - g.m - x : o.lw); return { x, y: g.top + 20 * u, w, h: S.fy - 24 * u - g.top - 20 * u, align: o.lalign || 'left' }; } const x = g.left + (o.px == null ? 20 : o.px) * u; return { x, y: (o.y == null ? g.top + 120 * u : o.y), w: W - 2 * x, h: S.fy - 24 * u - (o.y == null ? g.top + 120 * u : o.y) - (o.bot || 0), align: o.align || 'center' }; };
  const logo = (d, g, S, align, x) => sLogo(d, g, S.P2, x == null ? (align === 'center' ? d.W / 2 : align === 'right' ? g.right : g.left) : x, g.top - g.m * 0.4, 290 * g.u, 80 * g.u, align, false);
  const SMP = (label, headline, summary, person, extra) => Object.assign({ label, headline, summary, person }, extra || {});
  const BASE = ['headline', 'summary', 'person', 'label', 'dateISO'];
  const def = (key, name, blurb, photo, uses, label, sample, draw) => defineLayout(F, key, name, blurb, { photo, uses, defaults: { label }, sample }, draw);

  /* ================= INDEPENDENCE ================= */
  def('indep-flag', 'Independence · Flag Bands', 'Green-white-green bands with a white centre panel and a faint seal.', 'none', BASE, 'INDEPENDENCE DAY', SMP('INDEPENDENCE DAY', 'Happy Independence Day', 'Proud of our past, working for a brighter future. Wishing every citizen a peaceful and joyful celebration.', 'PulsePoint Media'), function (d, g, P) {
    const S = setup(d, g, P, 'indep'), { ctx, W, H, u, Q } = S, tone = P.tone, sw = g.land ? W * 0.2 : W * 0.13;
    ctx.fillStyle = tone === 'light' ? '#bfe3cf' : tone === 'brand' ? P.bg : tone === 'ink' ? '#0b2417' : '#008751'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#ffffff'; ctx.fillRect(sw, 0, W - 2 * sw, H);
    for (let y = g.top + 30 * u; y < H - 80 * u; y += 170 * u) { star(ctx, sw / 2, y, 20 * u, 'rgba(255,255,255,.7)'); star(ctx, W - sw / 2, y + 85 * u, 20 * u, 'rgba(255,255,255,.7)'); }
    const mc = W / 2, ink = '#0a2e1b', P3 = { tone: 'light', ink, sub: 'rgba(10,46,27,.75)', accent: '#008751', onAccent: '#ffffff', bg: '#fff', panel: '#f1f7f3', line: 'rgba(10,46,27,.2)' }, S3 = Object.assign({}, S, { P2: P3, Q: Object.assign({}, Q, { ink, sub: P3.sub, a1: '#008751' }) });
    ctx.save(); ctx.strokeStyle = 'rgba(0,135,81,.10)'; ctx.lineWidth = 34 * u; ctx.beginPath(); ctx.arc(mc, H * 0.5, Math.min(W - 2 * sw, H) * 0.36, 0, 7); ctx.stroke(); ctx.lineWidth = 8 * u; ctx.beginPath(); ctx.arc(mc, H * 0.5, Math.min(W - 2 * sw, H) * 0.28, 0, 7); ctx.stroke(); ctx.restore();
    sLogo(d, g, P3, mc, g.top - g.m * 0.4, 290 * u, 80 * u, 'center', false);
    for (let i = -2; i <= 2; i++) star(ctx, mc + i * 56 * u, g.top + 150 * u, (i === 0 ? 24 : 16) * u, '#008751');
    words(d, g, S3, { x: sw + 40 * u, y: g.top + 200 * u, w: W - 2 * sw - 80 * u, h: S.fy - 24 * u - g.top - 200 * u, align: 'center' }, { serif: true, start: 150, min: 44, hc: '#0a2e1b', label: 'pill', sc: '#008751' });
    sFooter(d, g, P3, sw + 30 * u, S.fy, W - 2 * sw - 60 * u, { color: P3.sub, handleColor: ink });
  });
  def('indep-burst', 'Independence · Sunburst', 'Radiating green rays, a star row and a tri-colour base stripe.', 'none', BASE, 'INDEPENDENCE DAY', SMP('INDEPENDENCE DAY', 'Happy Independence Day', 'One nation, one purpose. Celebrating the spirit of a great people.', 'PulsePoint Media'), function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const S = setup(d, g, P, 'indep'), { ctx, W, H, u, Q } = S; const cx = wide ? W * 0.27 : W / 2, cy = wide ? H * 0.5 : H * 0.34;
    rays(d, cx, cy, 28, Q.a1, 0.16, Math.max(W, H)); const hal = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.min(W, H) * 0.5); hal.addColorStop(0, hexA(Q.a1, 0.55)); hal.addColorStop(1, hexA(Q.a1, 0)); ctx.fillStyle = hal; ctx.fillRect(0, 0, W, H);
    const R = Math.min(W * (wide ? 0.2 : 0.3), H * 0.2); ctx.fillStyle = Q.a1; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill(); ctx.strokeStyle = Q.light ? '#ffffff' : Q.a2; ctx.lineWidth = 12 * u; ctx.beginPath(); ctx.arc(cx, cy, R + 18 * u, 0, 7); ctx.stroke(); star(ctx, cx, cy + 4 * u, R * 0.62, Q.light ? '#ffffff' : '#ffffff');
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; star(ctx, cx + Math.cos(a) * (R + 62 * u), cy + Math.sin(a) * (R + 62 * u), 9 * u, Q.a2); }
    const b = wide ? { x: W * 0.5, y: g.top + 20 * u, w: W - g.m - W * 0.5, h: S.fy - 24 * u - g.top - 20 * u, align: 'left' } : { x: g.left + 20 * u, y: cy + R + 110 * u, w: W - 2 * g.left - 40 * u, h: S.fy - 24 * u - (cy + R + 110 * u), align: 'center' };
    confetti(d, g, 11, 60, [Q.a1, Q.a2, Q.a3], { x: b.x - 20 * u, y: b.y, w: b.w + 40 * u, h: b.h }, 0.7);
    logo(d, g, S, wide ? 'right' : 'left'); words(d, g, S, b, { start: 128, min: 40, label: 'bar' });
    ctx.fillStyle = '#008751'; ctx.fillRect(0, H - 24 * u, W / 3, 24 * u); ctx.fillStyle = '#ffffff'; ctx.fillRect(W / 3, H - 24 * u, W / 3, 24 * u); ctx.fillStyle = '#008751'; ctx.fillRect(2 * W / 3, H - 24 * u, W / 3, 24 * u); foot(d, g, S);
  });
  def('indep-photo', 'Independence · Photo Arch', 'Your photo in a tall arch with a green ring, greeting on a white curve.', 'optional', BASE, 'INDEPENDENCE DAY', SMP('INDEPENDENCE DAY', 'Happy Independence Day', 'Celebrating the spirit and resilience of our nation.', 'PulsePoint Media'), function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const S = setup(d, g, P, 'indep'), { ctx, W, H, u, Q } = S;
    ctx.fillStyle = Q.light ? '#e6f2ea' : hexA('#000000', 0.18); ctx.fillRect(0, 0, W, H);
    const aw = wide ? Math.min(W * 0.3, (S.fy - g.top - 60 * u) * 0.82) : W * 0.62, ah = wide ? S.fy - g.top - 40 * u : (S.fy - g.top) * 0.5, ax = wide ? g.left + 60 * u : (W - aw) / 2, ay = wide ? g.top + 10 * u : g.top + 100 * u;
    ctx.fillStyle = Q.a1; arch(ctx, ax - 22 * u, ay - 22 * u, aw + 44 * u, ah + 22 * u); ctx.fill(); ctx.fillStyle = '#ffffff'; arch(ctx, ax - 10 * u, ay - 10 * u, aw + 20 * u, ah + 10 * u); ctx.fill();
    sPhoto(d, ax, ay, aw, ah, { path: () => arch(ctx, ax, ay, aw, ah), tint: hexA(Q.a1, 0.22) });
    star(ctx, ax + aw / 2, ay - 52 * u, 26 * u, Q.a2); logo(d, g, S, wide ? 'right' : 'left');
    const b = wide ? { x: ax + aw + 100 * u, y: g.top + 80 * u, w: W - g.m - (ax + aw + 100 * u), h: S.fy - 24 * u - g.top - 80 * u, align: 'left' } : { x: g.left + 20 * u, y: ay + ah + 50 * u, w: W - 2 * g.left - 40 * u, h: S.fy - 24 * u - (ay + ah + 50 * u), align: 'center' };
    words(d, g, S, b, { serif: true, start: 118, min: 38, label: 'pill', bstart: 36 });
    foot(d, g, S); ctx.fillStyle = '#008751'; ctx.fillRect(0, H - 14 * u, W, 14 * u);
  });

  /* ================= WELCOME BACK TO SCHOOL ================= */
  const SCH = ['headline', 'summary', 'when', 'person', 'label', 'dateISO'];
  const schSample = SMP('NEW TERM', 'Welcome Back to School', 'We cannot wait to see every smiling face. Let us make this term the best one yet.', 'Sunrise Academy', { when: 'Resumption: Monday 5 January' });
  const whenChip = (d, g, S, x, y, w, align) => { const t = (d.cfg.when || '').trim(); if (!t) return 0; const u = g.u, h = 78 * u; d.ctx.fillStyle = S.Q.a2; rr(d.ctx, x, y, w, h, h / 2); d.ctx.fill(); sLine(d, g, S.P2, t, x, y, w, { start: 34, min: 16, align: 'center', color: readableOn(/^#/.test(S.Q.a2) ? S.Q.a2 : '#ffffff'), boxH: h, upper: true }); return h + 22 * u; };
  def('school-notebook', 'Back to School · Notebook', 'Ruled notebook page with a margin line, spiral holes and a pencil.', 'none', SCH, 'NEW TERM', schSample, function (d, g, P) {
    const S = setup(d, g, P, 'school'), { ctx, W, H, u, Q } = S;
    ctx.strokeStyle = hexA(Q.light ? '#3a7bd5' : '#8fb4ff', Q.light ? 0.3 : 0.18); ctx.lineWidth = 2 * u; for (let y = g.top + 60 * u; y < H; y += 62 * u) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    const mx = g.left + 110 * u; ctx.strokeStyle = hexA(Q.a2, 0.75); ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.moveTo(mx, 0); ctx.lineTo(mx, H); ctx.stroke();
    for (let y = g.top + 30 * u; y < H - 60 * u; y += 170 * u) { ctx.fillStyle = Q.light ? '#d9cfb8' : 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(34 * u, y, 15 * u, 0, 7); ctx.fill(); }
    logo(d, g, S, 'right'); const x = mx + 44 * u, w = W - x - g.m - (g.land ? 380 : 160) * u;
    let bot = S.fy - 24 * u; const chip = (d.cfg.when || '').trim() ? 100 * u : 0;
    const r = words(d, g, S, { x, y: g.top + 130 * u, w, h: bot - g.top - 130 * u - chip, align: 'left' }, { start: 150, min: 44, label: 'bar', valign: 'top', bstart: 38, person: false });
    ctx.strokeStyle = Q.a2; ctx.lineWidth = 8 * u; ctx.lineCap = 'round'; ctx.beginPath(); const yy = r.bottom + 26 * u; if (yy < S.fy - 24 * u - chip - 150 * u) { for (let i = 0; i <= 12; i++) { const px = x + i * 36 * u; ctx.lineTo(px, yy + (i % 2 ? 10 : -10) * u); } ctx.stroke(); }
    if (chip) whenChip(d, g, S, x, S.fy - 24 * u - 80 * u, Math.min(w, 620 * u), 'left');
    ctx.save(); ctx.translate(g.land ? W - 220 * u : W - 100 * u, g.land ? H * 0.52 : S.fy - 330 * u); ctx.rotate(-1.2); const L = (g.land ? 640 : 380) * u, T = 52 * u;
    ctx.fillStyle = '#f48fb1'; ctx.fillRect(-L / 2, -T / 2, 42 * u, T); ctx.fillStyle = '#b0b7c3'; ctx.fillRect(-L / 2 + 42 * u, -T / 2, 22 * u, T); ctx.fillStyle = Q.a1; ctx.fillRect(-L / 2 + 64 * u, -T / 2, L - 64 * u - 90 * u, T); ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.fillRect(-L / 2 + 64 * u, 0, L - 154 * u, T / 2);
    ctx.fillStyle = '#f3d9b1'; ctx.beginPath(); ctx.moveTo(L / 2 - 90 * u, -T / 2); ctx.lineTo(L / 2, 0); ctx.lineTo(L / 2 - 90 * u, T / 2); ctx.closePath(); ctx.fill(); ctx.fillStyle = Q.ink; ctx.beginPath(); ctx.moveTo(L / 2 - 20 * u, -T * 0.12); ctx.lineTo(L / 2, 0); ctx.lineTo(L / 2 - 20 * u, T * 0.12); ctx.closePath(); ctx.fill(); ctx.restore();
    foot(d, g, S);
  });
  def('school-blocks', 'Back to School · Colour Blocks', 'Playful geometric shapes with a round resumption-date badge.', 'none', SCH, 'NEW TERM', schSample, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const S = setup(d, g, P, 'school'), { ctx, W, H, u, Q } = S, R = Math.min(W, H) * 0.34;
    ctx.fillStyle = Q.a1; ctx.beginPath(); ctx.moveTo(W, 0); ctx.lineTo(W, R); ctx.arc(W, 0, R, Math.PI / 2, Math.PI); ctx.closePath(); ctx.fill();
    ctx.fillStyle = Q.a3; ctx.beginPath(); ctx.moveTo(W, H); ctx.lineTo(W - R * 0.9, H); ctx.arc(W, H, R * 0.9, Math.PI, Math.PI * 1.5); ctx.closePath(); ctx.fill();
    ctx.save(); ctx.translate(wide ? W * 0.66 : 110 * u, H * (wide ? 0.8 : 0.7)); ctx.rotate(0.4); ctx.fillStyle = Q.a2; ctx.fillRect(-60 * u, -60 * u, 120 * u, 120 * u); ctx.restore();
    ctx.fillStyle = hexA(Q.ink, 0.18); for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { ctx.beginPath(); ctx.arc(g.left + 10 * u + i * 30 * u, H * 0.58 + j * 30 * u, 5 * u, 0, 7); ctx.fill(); }
    logo(d, g, S, 'left', g.left + (wide ? 0 : 0)); const hasW = (d.cfg.when || '').trim(), BD = 250 * u;
    let b; if (wide) { b = { x: W * 0.12, y: g.top + 20 * u, w: W * 0.5, h: S.fy - 24 * u - g.top - 20 * u, align: 'left' }; } else b = { x: g.left + 20 * u, y: g.top + 130 * u, w: W - 2 * g.left - 40 * u, h: S.fy - 24 * u - g.top - 130 * u - (hasW ? BD + 20 * u : 0), align: 'center' };
    words(d, g, S, b, { start: 150, min: 44, label: 'pill', person: false, noSign: !wide && false });
    if (hasW) { const bx = wide ? W * 0.82 : W / 2, by = wide ? H * 0.46 : S.fy - 24 * u - BD / 2; ctx.fillStyle = Q.a2; ctx.beginPath(); for (let i = 0; i < 40; i++) { const a = i * Math.PI / 20, rr_ = (i % 2 ? 0.9 : 1) * BD / 2; ctx.lineTo(bx + Math.cos(a) * rr_, by + Math.sin(a) * rr_); } ctx.closePath(); ctx.fill();
      const on = readableOn(/^#/.test(Q.a2) ? Q.a2 : '#ffffff'); sText(d, g, S.P2, d.cfg.when, bx - BD * 0.38, by - BD * 0.3, BD * 0.76, BD * 0.6, { kind: 'head', weight: 800, start: 54, min: 18, lh: 1.02, align: 'center', color: on, valign: 'middle', upper: true, label: 'Date' }); }
    foot(d, g, S);
  });
  def('school-photo', 'Back to School · Photo Wave', 'A wide photo with a coloured wave edge and the resumption chip.', 'optional', SCH, 'NEW TERM', schSample, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const S = setup(d, g, P, 'school'), { ctx, W, H, u, Q } = S;
    const pw = wide ? W * 0.46 : W, ph = wide ? H : (S.fy - g.top) * 0.4 + g.top;
    sPhoto(d, 0, 0, pw, ph); ctx.save(); ctx.beginPath(); ctx.rect(0, 0, pw, ph + 80 * u); ctx.clip();
    const wave = (off, col) => { ctx.fillStyle = col; ctx.beginPath(); if (wide) { ctx.moveTo(pw - off, 0); for (let y = 0; y <= H; y += 8) ctx.lineTo(pw - off + Math.sin(y / (70 * u)) * 26 * u, y); ctx.lineTo(pw + 200, H); ctx.lineTo(pw + 200, 0); } else { ctx.moveTo(0, ph - off); for (let x = 0; x <= W; x += 8) ctx.lineTo(x, ph - off + Math.sin(x / (80 * u)) * 26 * u); ctx.lineTo(W, H); ctx.lineTo(0, H); } ctx.closePath(); ctx.fill(); };
    ctx.restore(); wave(-26 * u, Q.a1); wave(-4 * u, Q.bg);
    sLogo(d, g, { tone: 'dark' }, g.left, g.top - g.m * 0.4, 290 * u, 80 * u, 'left', true);
    const b = wide ? { x: pw + 70 * u, y: g.top + 20 * u, w: W - g.m - pw - 70 * u, h: S.fy - 24 * u - g.top - 20 * u - ((d.cfg.when || '').trim() ? 100 * u : 0), align: 'left' } : { x: g.left + 20 * u, y: ph + 50 * u, w: W - 2 * g.left - 40 * u, h: S.fy - 24 * u - ph - 50 * u - ((d.cfg.when || '').trim() ? 100 * u : 0), align: 'center' };
    words(d, g, S, b, { start: 120, min: 38, label: 'pill', bstart: 36 });
    if ((d.cfg.when || '').trim()) { const cw = Math.min(b.w, 700 * u); whenChip(d, g, S, wide ? b.x : (W - cw) / 2, S.fy - 24 * u - 78 * u, cw); }
    foot(d, g, S);
  });

  /* ================= NEW YEAR ================= */
  const NYB = ['headline', 'summary', 'person', 'label', 'dateISO'];
  def('ny-fireworks', 'New Year · Fireworks', 'Night sky with gold and violet fireworks bursts and a serif greeting.', 'none', NYB, 'NEW YEAR', SMP('NEW YEAR', 'Happy New Year', 'May the year ahead bring good health, fresh opportunities and plenty to celebrate.', 'From all of us at PulsePoint Media'), function (d, g, P) {
    const S = setup(d, g, P, 'ny'), { ctx, W, H, u, Q } = S, r = rnd(5);
    const burst = (cx, cy, R, col) => { ctx.save(); ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineCap = 'round'; ctx.lineWidth = 5 * u; for (let i = 0; i < 26; i++) { const a = i * 2 * Math.PI / 26, r0 = R * 0.28, r1 = R * (0.75 + (i % 3) * 0.12); ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.stroke(); ctx.beginPath(); ctx.arc(cx + Math.cos(a) * (r1 + 24 * u), cy + Math.sin(a) * (r1 + 24 * u), 5.5 * u, 0, 7); ctx.fill(); } ctx.restore(); };
    const m = Math.min(W, H); burst(W * (g.land ? 0.14 : 0.2), H * (g.land ? 0.4 : 0.17), m * 0.2, Q.a1); burst(W * (g.land ? 0.93 : 0.84), H * (g.land ? 0.62 : 0.24), m * (g.land ? 0.14 : 0.17), Q.a3); if (g.land) burst(W * 0.06, H * 0.88, m * 0.09, Q.a2);
    for (let i = 0; i < 40; i++) spark(ctx, r() * W, r() * H, (6 + r() * 12) * u, hexA(/^#/.test(Q.a2) ? Q.a2 : '#ffffff', 0.35 + r() * 0.5));
    logo(d, g, S, g.land ? 'right' : 'center', g.land ? g.right : W / 2); const b = g.land ? box(d, g, S, { lx: W * 0.3, lw: W * 0.58, lalign: 'center' }) : box(d, g, S, { y: H * 0.3, px: 50 });
    words(d, g, S, b, { serif: true, hc: Q.a1, start: 160, min: 46, label: 'plain', weight: 700, valign: 'middle' }); foot(d, g, S);
  });
  def('ny-numerals', 'New Year · Gold Numerals', 'A giant gold year figure with a greeting above and a message below.', 'none', ['headline', 'summary', 'figure', 'person', 'label', 'dateISO'], 'NEW YEAR', SMP('NEW YEAR', 'Happy New Year', 'Thank you for being part of our story. Here is to a bright year ahead.', 'PulsePoint Media', { figure: NEXT_YEAR }), function (d, g, P) {
    const S = setup(d, g, P, 'ny'), { ctx, W, H, u, Q } = S; confetti(d, g, 3, 70, [Q.a1, Q.a2, Q.a3], null, 0.55); logo(d, g, S, g.land ? 'right' : 'left');
    const fig = (d.cfg.figure || '').trim(), top = g.top + 110 * u, avail = S.fy - 24 * u - top; let fb, tb;
    if (g.land) { fb = { x: g.left, y: top, w: W * 0.52, h: avail }; tb = { x: W * 0.56, y: g.top + 20 * u, w: W - g.m - W * 0.56, h: S.fy - 24 * u - g.top - 20 * u, align: 'left' }; } else { fb = { x: g.left, y: top + avail * 0.26, w: W - 2 * g.left, h: avail * 0.36 }; tb = null; }
    if (fig) { const grd = ctx.createLinearGradient(0, fb.y, 0, fb.y + fb.h); grd.addColorStop(0, Q.a2); grd.addColorStop(1, Q.a1); ctx.save(); ctx.shadowColor = hexA(/^#/.test(Q.a1) ? Q.a1 : '#ffffff', 0.5); ctx.shadowBlur = 40 * u; sLine(d, g, S.P2, fig, fb.x, fb.y, fb.w, { start: 460, min: 80, align: 'center', color: grd, boxH: fb.h }); ctx.restore(); }
    if (g.land) words(d, g, S, tb, { serif: true, start: 110, min: 38, label: 'plain', hc: Q.ink });
    else { const hb = { x: g.left + 30 * u, y: top, w: W - 2 * g.left - 60 * u, h: avail * 0.26, align: 'center' }, lb = { x: g.left + 30 * u, y: top + avail * 0.64, w: hb.w, h: avail * 0.36, align: 'center' };
      sStack(d, g, S.P2, hb, { label: d.cfg.label ? { text: d.cfg.label, style: 'plain', size: 26 } : null, head: { text: d.cfg.headline, serif: true, start: 96, min: 38, color: Q.ink, weight: 700 }, align: 'center', gap: 16 }, 'middle');
      sStack(d, g, S.P2, { x: lb.x, y: lb.y, w: lb.w, h: lb.h - ((d.cfg.person || '').trim() ? 80 * u : 0) }, { head: { text: d.cfg.summary, start: 40, min: 22, weight: 500, upper: false, color: Q.sub, lh: 1.3 }, align: 'center' }, 'top');
      if ((d.cfg.person || '').trim()) sText(d, g, S.P2, d.cfg.person, lb.x, lb.y + lb.h - 70 * u, lb.w, 60 * u, { kind: 'head', weight: 800, start: 34, min: 16, upper: true, align: 'center', color: Q.a1, label: 'Sign-off', maxLines: 1 }); }
    foot(d, g, S);
  });
  def('ny-frame', 'New Year · Golden Frame', 'Art-deco double frame with corner ornaments and a champagne sparkle.', 'none', NYB, 'NEW YEAR', SMP('NEW YEAR', 'Happy New Year', 'Wishing you peace, prosperity and joy in the year ahead.', 'PulsePoint Media'), function (d, g, P) {
    const S = setup(d, g, P, 'ny'), { ctx, W, H, u, Q } = S, r = rnd(9);
    for (let i = 0; i < 55; i++) { ctx.fillStyle = hexA(/^#/.test(Q.a1) ? Q.a1 : '#ffffff', 0.08 + r() * 0.25); ctx.beginPath(); ctx.arc(r() * W, H * 0.45 + r() * H * 0.55, (3 + r() * 14) * u, 0, 7); ctx.fill(); }
    const m1 = 40 * u, m2 = 62 * u; ctx.strokeStyle = Q.a1; ctx.lineWidth = 4 * u; ctx.strokeRect(m1, m1, W - 2 * m1, H - 2 * m1); ctx.lineWidth = 1.6 * u; ctx.strokeRect(m2, m2, W - 2 * m2, H - 2 * m2);
    [[m1, m1, 1, 1], [W - m1, m1, -1, 1], [m1, H - m1, 1, -1], [W - m1, H - m1, -1, -1]].forEach(([x, y, sx, sy]) => { ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy); ctx.fillStyle = Q.bg; ctx.fillRect(0, 0, 90 * u, 90 * u); ctx.strokeStyle = Q.a1; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.arc(0, 0, 70 * u, 0, Math.PI / 2); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 44 * u, 0, Math.PI / 2); ctx.stroke(); star(ctx, 52 * u, 52 * u, 12 * u, Q.a1); ctx.restore(); });
    sLogo(d, g, S.P2, W / 2, g.top + 10 * u - g.m * 0.4, 280 * u, 76 * u, 'center', false); for (let i = -2; i <= 2; i++) star(ctx, W / 2 + i * 50 * u, g.top + 126 * u, (i === 0 ? 20 : 13) * u, Q.a1);
    const b = { x: g.left + 70 * u, y: g.top + 170 * u, w: W - 2 * g.left - 140 * u, h: S.fy - 24 * u - g.top - 170 * u, align: 'center' };
    const rr_ = words(d, g, S, b, { serif: true, hc: Q.a1, start: 150, min: 44, label: 'plain', weight: 700, italic: true });
    ctx.fillStyle = Q.a1; ctx.save(); ctx.translate(W / 2, rr_.top - 36 * u); ctx.rotate(Math.PI / 4); ctx.fillRect(-9 * u, -9 * u, 18 * u, 18 * u); ctx.restore(); sRule(d, W / 2 - 170 * u, rr_.top - 36 * u - 1.5 * u, 130 * u, Q.a1, 3 * u); sRule(d, W / 2 + 40 * u, rr_.top - 36 * u - 1.5 * u, 130 * u, Q.a1, 3 * u);
    foot(d, g, S, g.left + 60 * u, W - 2 * g.left - 120 * u);
  });

  /* ================= CHRISTMAS ================= */
  def('xmas-garland', 'Christmas · Garland', 'A string of festive lights across the top, snowfall and a serif greeting.', 'none', NYB, 'SEASON’S GREETINGS', SMP('SEASON’S GREETINGS', 'Merry Christmas', 'Wishing you and your family joy, peace and good health this festive season.', 'From all of us at PulsePoint Media'), function (d, g, P) {
    const S = setup(d, g, P, 'xmas'), { ctx, W, H, u, Q } = S, r = rnd(21);
    for (let i = 0; i < 90; i++) { ctx.fillStyle = hexA(Q.light ? '#9fb7a8' : '#ffffff', 0.25 + r() * 0.5); ctx.beginPath(); ctx.arc(r() * W, r() * H, (2 + r() * 7) * u, 0, 7); ctx.fill(); }
    const dip = 120 * u, y0 = g.top + 30 * u; ctx.strokeStyle = Q.light ? '#2f6b4c' : '#1f7a4d'; ctx.lineWidth = 10 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-20, y0 - 20 * u); ctx.quadraticCurveTo(W / 2, y0 + dip * 2, W + 20, y0 - 20 * u); ctx.stroke();
    const cols = [Q.a1, Q.a2, '#ffffff', Q.light ? '#2f6b4c' : '#3fbf7f']; const n = Math.max(8, Math.round(W / (g.land ? 110 : 100) / u * u)); for (let i = 1; i < n; i++) { const t = i / n, x = (1 - t) * (1 - t) * -20 + 2 * (1 - t) * t * (W / 2) + t * t * (W + 20), y = (1 - t) * (1 - t) * (y0 - 20 * u) + 2 * (1 - t) * t * (y0 + dip * 2) + t * t * (y0 - 20 * u); const c = cols[i % cols.length]; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 26 * u); ctx.stroke(); ctx.fillStyle = c; ctx.shadowColor = c; ctx.shadowBlur = 24 * u; ctx.beginPath(); ctx.ellipse(x, y + 46 * u, 15 * u, 22 * u, 0, 0, 7); ctx.fill(); ctx.shadowBlur = 0; }
    const lg = g.land ? { x: g.left, y: g.top + 190 * u } : { x: g.left, y: g.top + 250 * u }; sLogo(d, g, S.P2, g.land ? g.right : g.left, g.bottom - footH(g, d) - 20 * u - 70 * u, 1, 1, 'left', false);
    const b = { x: g.left + (g.land ? 160 : 20) * u, y: lg.y, w: W - 2 * g.left - (g.land ? 320 : 40) * u, h: S.fy - 24 * u - lg.y, align: 'center' };
    words(d, g, S, b, { serif: true, start: 170, min: 46, label: 'pill', weight: 700, italic: false }); foot(d, g, S);
  });
  def('xmas-bauble', 'Christmas · Bauble', 'A big hanging bauble with the greeting inside and the message beneath.', 'none', NYB, 'SEASON’S GREETINGS', SMP('SEASON’S GREETINGS', 'Merry Christmas', 'May your home be filled with love, laughter and peace.', 'PulsePoint Media'), function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const S = setup(d, g, P, 'xmas'), { ctx, W, H, u, Q } = S, r = rnd(4);
    for (let i = 0; i < 24; i++) star(ctx, r() * W, r() * H, (6 + r() * 12) * u, hexA(Q.light ? '#b8871f' : '#f2c14e', 0.3 + r() * 0.4));
    const D = wide ? Math.min(S.fy - g.top - 60 * u, W * 0.4) : Math.min(W * 0.84, (S.fy - g.top) * 0.6), cx = wide ? g.left + 60 * u + D / 2 + 30 * u : W / 2, cy = (wide ? g.top + 80 * u : g.top + 150 * u) + D / 2;
    ctx.strokeStyle = Q.light ? '#8a7a55' : 'rgba(255,255,255,.55)'; ctx.lineWidth = 4 * u; ctx.beginPath(); ctx.moveTo(cx, -10); ctx.lineTo(cx, cy - D / 2 - 40 * u); ctx.stroke();
    ctx.fillStyle = Q.a2; rr(ctx, cx - 40 * u, cy - D / 2 - 46 * u, 80 * u, 50 * u, 8 * u); ctx.fill();
    const gr = ctx.createRadialGradient(cx - D * 0.2, cy - D * 0.25, D * 0.05, cx, cy, D / 2); gr.addColorStop(0, shade(Q.a1 === '#ffffff' ? '#d62839' : Q.a1, 0.3)); gr.addColorStop(1, Q.a1); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, D / 2, 0, 7); ctx.fill();
    ctx.strokeStyle = Q.a2; ctx.lineWidth = 12 * u; ctx.beginPath(); ctx.arc(cx, cy, D / 2 - 26 * u, 0, 7); ctx.stroke(); ctx.lineWidth = 3 * u; ctx.beginPath(); ctx.arc(cx, cy, D / 2 - 50 * u, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.beginPath(); ctx.ellipse(cx - D * 0.22, cy - D * 0.26, D * 0.1, D * 0.18, 0.7, 0, 7); ctx.fill();
    const inW = D * 0.64, on = readableOn(/^#/.test(Q.a1) ? Q.a1 : '#d62839'); sStack(d, g, S.P2, { x: cx - inW / 2, y: cy - D * 0.28, w: inW, h: D * 0.56 }, { head: { text: d.cfg.headline, serif: true, start: 110, min: 30, color: '#ffffff', weight: 700 }, align: 'center' }, 'middle'); void on;
    logo(d, g, S, wide ? 'right' : 'left');
    const b = wide ? { x: cx + D / 2 + 80 * u, y: g.top + 80 * u, w: W - g.m - (cx + D / 2 + 80 * u), h: S.fy - 24 * u - g.top - 80 * u, align: 'left' } : { x: g.left + 30 * u, y: cy + D / 2 + 40 * u, w: W - 2 * g.left - 60 * u, h: S.fy - 24 * u - (cy + D / 2 + 40 * u), align: 'center' };
    const cfg2 = Object.assign({}, d.cfg); d.cfg = Object.assign({}, d.cfg, { headline: '' });
    sStack(d, g, S.P2, { x: b.x, y: b.y, w: b.w, h: b.h - ((cfg2.person || '').trim() ? 90 * u : 0) }, { label: cfg2.label ? { text: cfg2.label, style: 'plain', size: 26 } : null, head: { text: cfg2.summary, start: 46, min: 24, weight: 500, upper: false, color: Q.ink, lh: 1.25, serif: true }, align: b.align, gap: 20 }, wide ? 'middle' : 'top');
    d.cfg = cfg2; if ((cfg2.person || '').trim()) sText(d, g, S.P2, cfg2.person, b.x, b.y + b.h - 80 * u, b.w, 70 * u, { kind: 'head', weight: 800, start: 34, min: 16, upper: true, align: b.align, color: Q.a2, label: 'Sign-off', maxLines: 1 });
    foot(d, g, S);
  });
  def('xmas-card', 'Christmas · Candy Card', 'Cream card with candy-stripe edges and holly in the corners.', 'none', NYB, 'SEASON’S GREETINGS', SMP('SEASON’S GREETINGS', 'Merry Christmas', 'Warmest wishes for a peaceful Christmas and a happy, healthy New Year.', 'PulsePoint Media'), function (d, g, P) {
    const S = setup(d, g, P, 'xmas'), { ctx, W, H, u, Q } = S, sb = 46 * u;
    const stripes = (y) => { ctx.save(); ctx.beginPath(); ctx.rect(0, y, W, sb); ctx.clip(); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, y, W, sb); ctx.fillStyle = Q.a1; for (let x = -sb; x < W + sb; x += sb * 1.4) { ctx.beginPath(); ctx.moveTo(x, y + sb); ctx.lineTo(x + sb * 0.7, y + sb); ctx.lineTo(x + sb * 1.7, y); ctx.lineTo(x + sb, y); ctx.closePath(); ctx.fill(); } ctx.restore(); };
    stripes(0); stripes(H - sb);
    const holly = (x, y, rot, sc) => { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(sc, sc); [-0.5, 0.5].forEach(a => { ctx.save(); ctx.rotate(a); ctx.fillStyle = Q.light ? '#2f7d54' : '#2e9e63'; ctx.strokeStyle = Q.light ? '#1c5236' : '#17653c'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(50, -34, 130, 0); ctx.quadraticCurveTo(50, 34, 0, 0); ctx.fill(); ctx.stroke(); ctx.restore(); }); ctx.fillStyle = Q.a1 === '#ffffff' ? '#d62839' : Q.a1; [[10, -14], [-6, 12], [22, 12]].forEach(([bx, by]) => { ctx.beginPath(); ctx.arc(bx, by, 17, 0, 7); ctx.fill(); }); ctx.restore(); };
    holly(g.left * 0.6, sb + 40 * u, Math.PI / 4, u * 1.4); holly(W - g.left * 0.6, sb + 40 * u, Math.PI * 0.75, u * 1.4);
    logo(d, g, S, 'center', W / 2); const b = box(d, g, S, { y: g.top + 120 * u, px: 60 }); if (g.land) { b.x = W * 0.16; b.w = W * 0.68; b.align = 'center'; }
    words(d, g, S, b, { serif: true, italic: true, start: 160, min: 46, hc: Q.light ? Q.a1 : '#ffffff', label: 'bar', weight: 700, bstart: 40 }); foot(d, g, S);
  });

  /* ================= CONGRATULATIONS ================= */
  const CON = ['headline', 'person', 'role', 'summary', 'label', 'dateISO'];
  const conSample = SMP('CONGRATULATIONS', 'Congratulations', 'Your hard work and dedication have truly paid off. We are so proud of you.', 'Dr. Amina Bello', { role: 'Journalist of the Year' });
  function portrait(d, g, S, cx, cy, D) { const { ctx, Q, u } = S, has = !!d.imgs[0]; ctx.fillStyle = Q.a1; ctx.beginPath(); ctx.arc(cx, cy, D / 2 + 14 * u, 0, 7); ctx.fill();
    if (has) sPhoto(d, cx - D / 2, cy - D / 2, D, D, { path: () => { ctx.beginPath(); ctx.arc(cx, cy, D / 2, 0, 7); ctx.closePath(); } }); else { ctx.fillStyle = Q.light ? '#ffffff' : Q.bg; ctx.beginPath(); ctx.arc(cx, cy, D / 2 - 4 * u, 0, 7); ctx.fill(); ctx.save(); ctx.fillStyle = Q.light ? Q.ink : Q.a1; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = d.font('head', D * 0.4, 800); ctx.fillText(sInitials(d.cfg.person) || '★', cx, cy + D * 0.02); ctx.restore(); } }
  def('cong-confetti', 'Congratulations · Gold Confetti', 'Giant gold headline, round portrait and a shower of confetti.', 'optional', CON, 'CONGRATULATIONS', conSample, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const S = setup(d, g, P, 'cong'), { ctx, W, H, u, Q } = S; logo(d, g, S, wide ? 'right' : 'left');
    const top = g.top + 100 * u, avail = S.fy - 24 * u - top; let hb, cx, cy, D, tb;
    if (wide) { D = Math.min(avail * 0.8, W * 0.3); cx = g.left + 60 * u + D / 2; cy = g.top + avail / 2 + 40 * u; tb = { x: cx + D / 2 + 110 * u, y: g.top + 110 * u, w: W - g.m - (cx + D / 2 + 110 * u), h: S.fy - 24 * u - g.top - 110 * u }; }
    else { D = Math.min(W * 0.54, avail * 0.38); cx = W / 2; cy = top + avail * 0.2 + 20 * u + D / 2; tb = { x: g.left + 20 * u, y: cy + D / 2 + 70 * u, w: W - 2 * g.left - 40 * u, h: S.fy - 24 * u - (cy + D / 2 + 70 * u) }; hb = { x: g.left, y: top + 10 * u, w: W - 2 * g.left, h: avail * 0.2 }; }
    confetti(d, g, 17, 90, [Q.a1, Q.a2, Q.a3, '#ffffff'], { x: tb.x, y: tb.y, w: tb.w, h: tb.h }, 0.85);
    portrait(d, g, S, cx, cy, D);
    const al = wide ? 'left' : 'center'; let y = tb.y;
    if (wide) y = sText(d, g, S.P2, d.cfg.headline, tb.x, y, tb.w, 300 * u, { kind: 'head', weight: 800, start: 150, min: 32, upper: true, lh: 0.95, align: al, color: Q.a1, label: 'Headline', maxLines: 3 }).bottom + 24 * u; else sText(d, g, S.P2, d.cfg.headline, hb.x, hb.y, hb.w, hb.h, { kind: 'head', weight: 800, start: 170, min: 40, upper: true, lh: 0.95, align: 'center', color: Q.a1, valign: 'middle', label: 'Headline', maxLines: 2 });
    y = sPerson(d, g, S.P2, tb.x, y, tb.w, { align: al, size: 72 }) + 26 * u; sText(d, g, S.P2, d.cfg.summary, tb.x, y, tb.w, tb.y + tb.h - y, { kind: 'body', weight: 500, start: 44, min: 20, align: al, color: Q.sub, label: 'Message' }); foot(d, g, S);
  });
  def('cong-ribbon', 'Congratulations · Laurel Ribbon', 'Laurel wreath round the portrait with a ribbon banner for the headline.', 'optional', CON, 'CONGRATULATIONS', conSample, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const S = setup(d, g, P, 'cong'), { ctx, W, H, u, Q } = S; const top = g.top + 90 * u, avail = S.fy - 24 * u - top;
    const D = wide ? Math.min(avail * 0.62, W * 0.26) : Math.min(W * 0.44, avail * 0.31), cx = wide ? W * 0.27 : W / 2, cy = wide ? g.top + avail * 0.4 : top + D / 2 + 40 * u;
    rays(d, cx, cy, 36, Q.a1, 0.1, Math.max(W, H)); logo(d, g, S, wide ? 'right' : 'left');
    [-1, 1].forEach(sd => { for (let i = 0; i < 9; i++) { const a = Math.PI / 2 + sd * (0.55 + i * 0.3), rr0 = D / 2 + 46 * u, x = cx + Math.cos(a) * rr0, y = cy + Math.sin(a) * rr0; ctx.save(); ctx.translate(x, y); ctx.rotate(a + (sd < 0 ? Math.PI : 0) - sd * 0.5 + (sd < 0 ? 0 : Math.PI)); ctx.fillStyle = i % 2 ? Q.a3 : Q.a1; ctx.beginPath(); ctx.ellipse(0, 0, 36 * u, 14 * u, 0, 0, 7); ctx.fill(); ctx.restore(); } });
    portrait(d, g, S, cx, cy, D);
    const rw = wide ? W - g.m - W * 0.5 : W - 2 * g.left - 120 * u, rx = wide ? W * 0.5 : (W - rw) / 2, rh = 140 * u, ry = wide ? g.top + 120 * u : cy + D / 2 + 100 * u;
    ctx.fillStyle = shade(/^#/.test(Q.a1) ? Q.a1 : '#f2b632', -0.3); [[rx - 36 * u, 1], [rx + rw - 40 * u, -1]].forEach(([x, s]) => { ctx.beginPath(); ctx.moveTo(x, ry + 22 * u); ctx.lineTo(x + 76 * u, ry + 22 * u); ctx.lineTo(x + 76 * u, ry + rh + 22 * u); ctx.lineTo(x, ry + rh + 22 * u); ctx.lineTo(x + (s > 0 ? 28 : 48) * u, ry + rh / 2 + 22 * u); ctx.closePath(); ctx.fill(); });
    ctx.fillStyle = Q.a1; ctx.fillRect(rx, ry, rw, rh); ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(rx, ry, rw, 10 * u);
    sLine(d, g, S.P2, d.cfg.headline, rx + 30 * u, ry, rw - 60 * u, { start: 84, min: 26, align: 'center', upper: true, color: Q.on1, boxH: rh });
    const ty = ry + rh + 70 * u, al = wide ? 'left' : 'center'; let y = sPerson(d, g, S.P2, rx, ty, rw, { align: 'center', size: 72 }) + 24 * u; sText(d, g, S.P2, d.cfg.summary, rx + 20 * u, y, rw - 40 * u, S.fy - 24 * u - y, { kind: 'body', weight: 500, start: 42, min: 20, align: 'center', color: Q.sub, label: 'Message' }); void al;
    foot(d, g, S);
  });
  def('cong-card', 'Congratulations · Clean Card', 'A quiet, elegant card: stars, serif headline, name and message.', 'optional', CON, 'WELL DONE', conSample, function (d, g, P) {
    const wide = g.land || d.H < 1200;
    const S = setup(d, g, P, 'cong'), { ctx, W, H, u, Q } = S; logo(d, g, S, 'left');
    const cw = W - 2 * g.left, avl = S.fy - 24 * u - (g.top + 100 * u), ch = wide ? avl : avl * 0.84, cx0 = g.left, cy0 = g.top + 100 * u + (avl - ch) / 2; ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.28)'; ctx.shadowBlur = 40 * u; ctx.shadowOffsetY = 16 * u; ctx.fillStyle = Q.panel; rr(ctx, cx0, cy0, cw, ch, Math.max(g.r, 12 * u)); ctx.fill(); ctx.restore();
    ctx.fillStyle = Q.a1; rr(ctx, cx0, cy0, cw, 14 * u, [Math.max(g.r, 12 * u), Math.max(g.r, 12 * u), 0, 0]); ctx.fill();
    const tone = Q.light, ink = tone ? Q.ink : '#ffffff', P3 = Object.assign({}, S.P2, { ink }); const S3 = Object.assign({}, S, { P2: P3 }); let x = cx0 + 60 * u, w = cw - 120 * u, y = cy0 + 70 * u; const has = !!d.imgs[0];
    if (wide) { const D = Math.min(ch - 140 * u, cw * 0.28); if (has) sPhoto(d, x, cy0 + (ch - D) / 2, D, D, { r: Math.max(g.r, 16 * u) }); else { ctx.fillStyle = hexA(/^#/.test(Q.a1) ? Q.a1 : '#f2b632', 0.18); rr(ctx, x, cy0 + (ch - D) / 2, D, D, Math.max(g.r, 16 * u)); ctx.fill(); sLine(d, g, P3, sInitials(d.cfg.person) || '★', x, cy0 + (ch - D) / 2, D, { start: 200, align: 'center', color: Q.a1, boxH: D }); } x += D + 70 * u; w -= D + 70 * u; }
    else if (has) { const D = Math.min(cw * 0.34, ch * 0.24); portrait(d, g, S, W / 2, cy0 + D / 2 + 20 * u, D); y = cy0 + D + 60 * u; }
    for (let i = -2; i <= 2; i++) star(ctx, x + w / 2 + i * 46 * u, y + 20 * u, (i === 0 ? 20 : 13) * u, Q.a1); y += 70 * u;
    const al = 'center', yb = sText(d, g, P3, d.cfg.headline, x, y, w, 220 * u, { kind: 'serif', weight: 700, start: 128, min: 36, align: al, color: ink, lh: 1.05, label: 'Headline', maxLines: 2 }).bottom + 18 * u; sRule(d, x + w / 2 - 50 * u, yb, 100 * u, Q.a1, 5 * u);
    let y2 = sPerson(d, g, P3, x, yb + 26 * u, w, { align: al, size: 54, color: ink, roleColor: Q.light ? Q.sub : 'rgba(255,255,255,.75)' }) + 16 * u; sText(d, g, P3, d.cfg.summary, x, y2, w, cy0 + ch - 40 * u - y2, { kind: 'body', weight: 500, italic: true, start: 38, min: 20, align: al, color: Q.light ? Q.sub : 'rgba(255,255,255,.8)', label: 'Message' }); foot(d, g, S3);
  });

  /* ================= BIRTHDAY ================= */
  const BD = ['headline', 'summary', 'person', 'role', 'label', 'dateISO'];
  const bdSample = SMP('HAPPY BIRTHDAY', 'Happy Birthday', 'Wishing you a day filled with joy, laughter and everything you love.', 'Amina', { role: 'Turning 30 today' });
  const bdCols = Q => [Q.a1, Q.a2, Q.a3, Q.a4];
  function birthText(d, g, S, b, o) { o = o || {}; const { Q, u } = S, al = b.align || 'center', cfg = d.cfg; let y = b.y;
    if (cfg.label && !o.noLabel) { y += sLabel(d, g, S.P2, al === 'center' ? b.x + b.w / 2 - Math.min(d.ctx.measureText(String(cfg.label)).width, 560 * u) / 2 - 90 * u : b.x, y, cfg.label, 'pill', { size: 24 }).h + 20 * u; }
    y = sText(d, g, S.P2, cfg.headline, b.x, y, b.w, (o.hh || 250) * u, { kind: 'head', weight: 800, start: o.hs || 150, min: 40, upper: true, lh: 0.95, align: al, color: o.hc || Q.ink, label: 'Headline', maxLines: 2 }).bottom + 14 * u;
    y = sText(d, g, S.P2, cfg.person, b.x, y, b.w, 190 * u, { kind: 'serif', weight: 700, italic: true, start: o.ns || 120, min: 34, align: al, color: Q.a1, label: 'Name', maxLines: 1 }).bottom + 6 * u;
    if ((cfg.role || '').trim()) y = sText(d, g, S.P2, cfg.role, b.x, y, b.w, 70 * u, { kind: 'body', weight: 700, start: 34, min: 18, align: al, color: Q.ink, label: 'Role', maxLines: 1 }).bottom + 10 * u;
    sText(d, g, S.P2, cfg.summary, b.x, y + 10 * u, b.w, b.y + b.h - y - 10 * u, { kind: 'body', weight: 500, start: 38, min: 20, align: al, color: Q.sub, label: 'Message' }); }
  def('bday-balloons', 'Birthday · Balloons', 'A bunch of balloons, confetti, a big headline and the name in script-style serif.', 'none', BD, 'HAPPY BIRTHDAY', bdSample, function (d, g, P) {
    const S = setup(d, g, P, 'bday'), { ctx, W, H, u, Q } = S, cols = bdCols(Q), m = Math.min(W, H);
    const pos = g.land ? [[0.1, 0.62, 0.115], [0.2, 0.34, 0.14], [0.31, 0.7, 0.12], [0.07, 0.25, 0.1], [0.28, 0.18, 0.1]] : [[0.34, 0.17, 0.1], [0.5, 0.09, 0.12], [0.66, 0.18, 0.11], [0.82, 0.09, 0.11], [0.92, 0.2, 0.08]];
    const b = g.land ? { x: W * 0.44, y: g.top + 100 * u, w: W - g.m - W * 0.44, h: S.fy - 24 * u - g.top - 100 * u, align: 'left' } : { x: g.left + 20 * u, y: H * 0.34, w: W - 2 * g.left - 40 * u, h: S.fy - 24 * u - H * 0.34, align: 'center' };
    confetti(d, g, 31, 70, cols, { x: b.x, y: b.y, w: b.w, h: b.h }, 0.8);
    pos.forEach(([px, py, pr], i) => balloon(ctx, W * px, H * py, m * pr, cols[i % 4])); logo(d, g, S, g.land ? 'right' : 'left'); if (g.land) sLogo(d, g, S.P2, g.right, g.top - g.m * 0.4, 290 * u, 80 * u, 'right', false);
    birthText(d, g, S, b, { hs: d.H < 1200 && !g.land ? 100 : 140, noLabel: true, ns: d.H < 1200 && !g.land ? 90 : 120 }); foot(d, g, S);
  });
  def('bday-age', 'Birthday · Age Badge', 'A scalloped badge with a giant age figure, confetti and the name.', 'none', ['headline', 'summary', 'person', 'figure', 'label', 'dateISO'], 'HAPPY BIRTHDAY', SMP('HAPPY BIRTHDAY', 'Happy Birthday', 'Another year of being amazing. Enjoy every moment of your day!', 'Amina', { figure: '30', role: '' }), function (d, g, P) {
    const S = setup(d, g, P, 'bday'), { ctx, W, H, u, Q } = S, cols = bdCols(Q), top = g.top + 90 * u, avail = S.fy - 24 * u - top;
    const D = g.land ? Math.min(avail * 0.82, W * 0.34) : Math.min(W * 0.62, avail * (H < 1200 ? 0.3 : 0.42)), cx = g.land ? W * 0.27 : W / 2, cy = g.land ? g.top + avail / 2 + 40 * u : top + D / 2 + 20 * u;
    confetti(d, g, 5, 80, cols, null, 0.7); logo(d, g, S, g.land ? 'right' : 'left');
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = 36 * u; ctx.shadowOffsetY = 14 * u; ctx.fillStyle = Q.a1; ctx.beginPath(); for (let i = 0; i < 48; i++) { const a = i * Math.PI / 24, r_ = (i % 2 ? 0.93 : 1) * D / 2; ctx.lineTo(cx + Math.cos(a) * r_, cy + Math.sin(a) * r_); } ctx.closePath(); ctx.fill(); ctx.restore();
    ctx.strokeStyle = Q.a2; ctx.lineWidth = 8 * u; ctx.setLineDash([2, 18 * u]); ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy, D / 2 - 36 * u, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    const fig = (d.cfg.figure || '').trim(); if (fig) sLine(d, g, S.P2, fig, cx - D * 0.36, cy - D * 0.3, D * 0.72, { start: 420, min: 60, align: 'center', color: Q.on1, boxH: D * 0.6 }); else star(ctx, cx, cy, D * 0.3, Q.on1);
    const b = g.land ? { x: W * 0.5, y: g.top + 100 * u, w: W - g.m - W * 0.5, h: S.fy - 24 * u - g.top - 100 * u, align: 'left' } : { x: g.left + 20 * u, y: cy + D / 2 + 50 * u, w: W - 2 * g.left - 40 * u, h: S.fy - 24 * u - (cy + D / 2 + 50 * u), align: 'center' };
    birthText(d, g, S, b, { hs: 110, hh: 160, ns: 100, noLabel: !g.land }); foot(d, g, S);
  });
  def('bday-photo', 'Birthday · Photo Bunting', 'Bunting flags across the top and the celebrant’s photo in a tilted frame.', 'optional', BD, 'HAPPY BIRTHDAY', bdSample, function (d, g, P) {
    const S = setup(d, g, P, 'bday'), { ctx, W, H, u, Q } = S, cols = bdCols(Q);
    ctx.strokeStyle = hexA(/^#/.test(Q.ink) ? Q.ink : '#ffffff', 0.5); ctx.lineWidth = 3 * u; ctx.beginPath(); const n = g.land ? 18 : 10, fl = (W / n); ctx.moveTo(0, 20 * u); ctx.quadraticCurveTo(W / 2, 90 * u, W, 20 * u); ctx.stroke();
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = (1 - t) * (1 - t) * 0 + 2 * (1 - t) * t * (W / 2) + t * t * W, y = (1 - t) * (1 - t) * 20 * u + 2 * (1 - t) * t * 90 * u + t * t * 20 * u; ctx.fillStyle = cols[i % 4]; ctx.beginPath(); ctx.moveTo(x - fl * 0.36, y); ctx.lineTo(x + fl * 0.36, y); ctx.lineTo(x, y + fl * 0.78); ctx.closePath(); ctx.fill(); }
    confetti(d, g, 8, 60, cols, null, 0.7);
    const top = g.top + (g.land ? 70 : 150) * u, avail = S.fy - 24 * u - top, D = g.land ? Math.min(avail * 0.84, W * 0.32) : Math.min(W * 0.56, avail * (H < 1200 ? 0.3 : 0.38)), px = g.land ? W * 0.07 : (W - D) / 2, py = g.land ? top + (avail - D) / 2 : top + 30 * u;
    ctx.save(); ctx.translate(px + D / 2, py + D / 2); ctx.rotate(-0.05); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 36 * u; ctx.shadowOffsetY = 16 * u; ctx.fillStyle = '#ffffff'; rr(ctx, -D / 2 - 22 * u, -D / 2 - 22 * u, D + 44 * u, D + 44 * u, 14 * u); ctx.fill(); ctx.shadowColor = 'transparent'; sPhoto(d, -D / 2, -D / 2, D, D, { r: 8 * u }); ctx.restore();
    sLogo(d, g, S.P2, g.land ? g.right : g.left, g.top + 100 * u - g.m * 0.4, 280 * u, 76 * u, g.land ? 'right' : 'left', false);
    const b = g.land ? { x: px + D + 110 * u, y: top + 90 * u, w: W - g.m - (px + D + 110 * u), h: S.fy - 24 * u - top - 90 * u, align: 'left' } : { x: g.left + 20 * u, y: py + D + 70 * u, w: W - 2 * g.left - 40 * u, h: S.fy - 24 * u - (py + D + 70 * u), align: 'center' };
    birthText(d, g, S, b, { hs: d.H < 1200 && !g.land ? 84 : 110, hh: 180, ns: d.H < 1200 && !g.land ? 80 : 100, noLabel: true }); foot(d, g, S);
  });
})();
