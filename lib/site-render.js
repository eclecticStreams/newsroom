'use strict';
/* Mediary public site — HTML rendering. Pure functions: data in, string out. No executable scripts are ever emitted
   (pages are plain HTML + CSS with an inert JSON-LD data block; an outlet that turns on its reader app also gets one fixed script of ours, /outlet-app.js), and every value that comes from an outlet is escaped or validated first. */

const S = require('./site-styles');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dateLong = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${+m[3]} ${MONTHS[+m[2] - 1]}, ${m[1]}` : ''; };

/* ---------- validation of outlet-controlled values ---------- */
function safeUrl(u, devOrigin) {
  try { const x = new URL(String(u || '').trim()); if (x.protocol === 'https:' || (devOrigin && x.origin === devOrigin)) return x.href; } catch (e) { }
  return '';
}
function hex(c) { c = String(c || '').trim(); if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) return ''; if (c.length === 4) c = '#' + [...c.slice(1)].map(x => x + x).join(''); return c.toLowerCase(); }
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const onColor = bg => ratio(bg, '#ffffff') >= ratio(bg, '#111111') ? '#ffffff' : '#111111';
function mix(a, b, t) { const A = rgb(a), B = rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
/* the brand colour as text/links on white: darkened until it reads at 4.5:1 */
function textSafe(c, bg) { bg = bg || '#ffffff'; const to = lum(bg) < 0.2 ? '#ffffff' : '#000000'; let n = 0; while (ratio(c, bg) < 4.5 && n++ < 40) c = mix(c, to, 0.1); return c; }

/* Google fonts the Brand Settings menu offers, with the weights that really exist (a wrong weight makes the whole CSS request fail). */
const HEAD_FONTS = { 'Barlow Condensed': [600, 700, 800], 'Oswald': [500, 600, 700], 'Bebas Neue': [400], 'Anton': [400], 'Archivo Narrow': [600, 700], 'Roboto Condensed': [600, 700], 'Playfair Display': [700, 800] };
const BODY_FONTS = { 'Barlow': [400, 500, 700], 'Inter': [400, 500, 700], 'Roboto': [400, 500, 700], 'Open Sans': [400, 600, 700], 'Lato': [400, 700], 'Source Sans 3': [400, 600, 700] };
const SYSTEM_HEAD = { 'Georgia': 'Georgia,"Times New Roman",serif', 'Impact': 'Impact,"Arial Narrow",sans-serif', 'Arial Narrow': '"Arial Narrow",Arial,sans-serif' };
const SYSTEM_BODY = { 'Georgia': 'Georgia,"Times New Roman",serif', 'Arial': 'Arial,Helvetica,sans-serif', 'Helvetica': 'Helvetica,Arial,sans-serif' };
const nearest = (list, w) => list.reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a);

function makeTheme(brand, dev) {
  brand = brand || {}; const c = brand.colors || {};
  const primary = hex(c.primary) || '#7a2cf5', secondary = hex(c.secondary) || '#0a1330';
  const hf = HEAD_FONTS[brand.fontHead] ? brand.fontHead : null, bf = BODY_FONTS[brand.fontBody] ? brand.fontBody : null;
  const hw = hf ? nearest(HEAD_FONTS[hf], +brand.headWeight || 700) : 700, bw = bf ? nearest(BODY_FONTS[bf], +brand.bodyWeight || 400) : 400;
  const fam = [];
  if (hf) fam.push('family=' + hf.replace(/ /g, '+') + ':wght@' + HEAD_FONTS[hf].join(';'));
  if (bf) fam.push('family=' + bf.replace(/ /g, '+') + ':wght@' + BODY_FONTS[bf].join(';'));
  const links = {}; const fb = { facebook: 'Facebook', x: 'X', instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok' };
  const soc = brand.socials || {}; Object.keys(fb).forEach(k => { const u = safeUrl(soc[k], dev); if (u) links[k] = { label: fb[k], url: u }; });
  let wa = ''; const w = String(brand.whatsapp || '').trim(); if (safeUrl(w, dev)) wa = safeUrl(w, dev); else if (/^\+?[\d\s()-]{7,20}$/.test(w)) wa = 'https://wa.me/' + w.replace(/\D/g, '');
  const em = /^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]+$/.test(String(brand.email || '').trim()) ? String(brand.email).trim() : '';
  const logo = safeUrl(brand.logoPrimary, dev) || safeUrl(brand.logoAlt, dev);
  const logoAlt = safeUrl(brand.logoAlt, dev);
  return {
    style: S.pick(brand.siteStyle) || 'classic', preview: '', logoAlt, linkDark: textSafe(primary, '#181b21'),
    primary, secondary, onPrimary: onColor(primary), onSecondary: onColor(secondary), link: textSafe(primary),
    headStack: hf ? `"${hf}",Impact,"Arial Narrow",sans-serif` : (SYSTEM_HEAD[brand.fontHead] || '"Barlow Condensed","Arial Narrow",Impact,sans-serif'),
    bodyStack: bf ? `"${bf}",system-ui,-apple-system,"Segoe UI",Arial,sans-serif` : (SYSTEM_BODY[brand.fontBody] || 'system-ui,-apple-system,"Segoe UI",Arial,sans-serif'),
    hw, bw, fontsHref: fam.length ? 'https://fonts.googleapis.com/css2?' + fam.join('&') + '&display=swap' : '', logo, socials: links, whatsapp: wa, email: em,
    tagline: String(brand.tagline || '').slice(0, 140),
    app: readerApp(brand, dev, secondary),
    notices: readerNotices(brand, dev)
  };
}

/* Notices the outlet's editors posted for readers (1.39.0): at most five, not expired, plain text and https links only. */
function readerNotices(brand, dev) {
  const today = new Date(Date.now() + 3600000).toISOString().slice(0, 10);
  return (Array.isArray(brand.siteNotices) ? brand.siteNotices : []).filter(n => n && typeof n.title === 'string' && n.title.trim() && !(typeof n.until === 'string' && n.until && n.until < today)).slice(0, 5)
    .map(n => ({ title: n.title.trim().slice(0, 100), text: String(n.text || '').slice(0, 300), link: safeUrl(n.link, dev), at: Number(n.at) || 0 }));
}
function bell(ctx) {
  const { outlet, theme: t } = ctx, latest = ctx.latest || [];
  if (!t.notices.length && !latest.length) return '';
  const notes = t.notices.map(n => `<li data-at="${n.at}" class="note">${n.link ? `<a href="${esc(n.link)}" rel="noopener" target="_blank">` : '<div>'}<b>${esc(n.title)}</b>${n.text ? `<span>${esc(n.text)}</span>` : ''}${n.link ? '</a>' : '</div>'}</li>`).join('');
  const news = latest.slice(0, 6).map(s => `<li data-at="${Number(s.published_ms) || 0}"><a href="${esc(storyHref(outlet, s))}"><b>${esc(s.headline)}</b><span>${esc(dateLong(s.pub_date))}</span></a></li>`).join('');
  return `<details class="bell" data-outlet="${esc(outlet.slug)}"><summary aria-label="Notifications"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 17V11a6 6 0 0112 0v6l1.5 2h-15z"/><path d="M10 21h4"/></svg>${t.notices.length ? `<span class="bcount">${t.notices.length}</span>` : '<span class="bcount" hidden></span>'}</summary>
<div class="bpanel">${notes ? `<p class="bh">Notices</p><ul>${notes}</ul>` : ''}${news ? `<p class="bh">Latest stories</p><ul>${news}</ul>` : ''}</div></details>`;
}

/* The outlet's installable reader app (1.34.0): only when switched on and both icons are real web addresses. */
function readerApp(brand, dev, secondary) {
  const a = brand.siteApp || {}, i192 = safeUrl(a.icon192, dev), i512 = safeUrl(a.icon512, dev);
  if (a.on !== true || !i192 || !i512) return null;
  return { name: String(a.name || '').replace(/\s+/g, ' ').trim().slice(0, 12), icon192: i192, icon512: i512, bg: secondary };
}
function manifest(ctx) {
  const { outlet, theme: t } = ctx, a = t.app, root = '/' + outlet.slug;
  const icons = [];
  for (const [src, sizes] of [[a.icon192, '192x192'], [a.icon512, '512x512']]) for (const purpose of ['any', 'maskable']) icons.push({ src, sizes, type: 'image/png', purpose });
  return JSON.stringify({ id: root, name: outlet.name, short_name: a.name || outlet.name.slice(0, 12), description: t.tagline || 'News from ' + outlet.name,
    start_url: root, scope: root, display: 'standalone', background_color: '#fafaf8', theme_color: a.bg, categories: ['news'], icons });
}

/* ---------- text ---------- */
function paragraphs(text) {
  const paras = String(text || '').replace(/\r\n?/g, '\n').split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
  return paras.map(p => '<p>' + linkify(esc(p)).replace(/\n/g, '<br>') + '</p>').join('\n');
}
function linkify(escaped) {
  return escaped.replace(/https?:\/\/[^\s<]+/g, m => {
    const t = (m.match(/[.,;:!?)\]]+$/) || [''])[0]; const u = t ? m.slice(0, -t.length) : m;
    const raw = u.replace(/&amp;/g, '&');
    return /^https?:\/\/[^\s"'<>]+$/.test(raw) && safeUrl(raw, null) ? `<a href="${esc(raw)}" rel="nofollow noopener ugc" target="_blank">${u}</a>${t}` : m;
  });
}
const plain = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };

/* ---------- page shell ---------- */
const CSS = t => `
:root{--p:${t.primary};--onp:${t.onPrimary};--s:${t.secondary};--ons:${t.onSecondary};--link:${t.link};--ink:#16181d;--mute:#5b6270;--line:#e3e5ea;--bg:#fafaf8;--card:#fff;--hf:${t.headStack};--bf:${t.bodyStack};--hw:${t.hw};--bw:${t.bw}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:var(--bw) 17px/1.6 var(--bf)}
a{color:inherit}img{max-width:100%;display:block}
.wrap{max-width:1140px;margin:0 auto;padding:0 20px}
.dateline{display:none;font-size:13px;color:var(--mute)}.pv{background:#111;color:#fff;text-align:center;font-size:14px;padding:8px 14px}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;background:#fff;padding:8px 12px;z-index:9}
.mast{background:#fff;border-bottom:1px solid var(--line)}
.mast .wrap{display:flex;align-items:center;gap:18px;padding-top:18px;padding-bottom:18px}
.brand{display:flex;align-items:center;gap:14px;text-decoration:none;min-width:0}
.brand img{height:46px;width:auto;max-width:240px;object-fit:contain}
.wm{font:var(--hw) 30px/1 var(--hf);letter-spacing:.2px;text-transform:uppercase}
.tag{color:var(--mute);font-size:14px;margin-left:auto;text-align:right}
.nav{background:var(--s);border-bottom:4px solid var(--p)}
.nav .wrap{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none}
.nav a{color:var(--ons);text-decoration:none;font:600 14px/1 var(--bf);letter-spacing:.4px;text-transform:uppercase;padding:15px 13px;white-space:nowrap;opacity:.88}
.nav a:hover,.nav a[aria-current]{opacity:1;box-shadow:inset 0 -3px 0 var(--p)}
main{padding:28px 0 56px}
h1,h2,h3{font-family:var(--hf);font-weight:var(--hw);line-height:1.12;margin:0}
.cat{display:inline-block;background:var(--p);color:var(--onp);font:700 12px/1 var(--bf);letter-spacing:.7px;text-transform:uppercase;text-decoration:none;padding:6px 9px;border-radius:3px}
.meta{color:var(--mute);font-size:14px}
.ph{background:linear-gradient(135deg,var(--s),var(--p));aspect-ratio:16/10;display:flex;align-items:center;justify-content:center;color:var(--ons);font:var(--hw) 54px/1 var(--hf);opacity:.92}
.lead{display:grid;grid-template-columns:1.35fr 1fr;gap:28px;align-items:center;margin-bottom:36px;padding-bottom:36px;border-bottom:1px solid var(--line)}
.lead .media img,.lead .media .ph{width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:6px}
.lead h2{font-size:clamp(28px,4vw,44px);margin:12px 0 10px}.lead h2 a{text-decoration:none}.lead h2 a:hover{color:var(--link)}
.lead p{font-size:18px;color:#343a46;margin:0 0 10px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:30px 26px}
.card .media img,.card .media .ph{width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:5px}
.card h3{font-size:22px;margin:10px 0 6px}.card h3 a{text-decoration:none}.card h3 a:hover{color:var(--link)}
.card p{margin:0 0 8px;color:#343a46;font-size:15.5px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.sect{display:flex;align-items:baseline;gap:14px;margin:0 0 20px;border-bottom:2px solid var(--ink);padding-bottom:8px}
.sect h1,.sect h2{font-size:30px;text-transform:uppercase}
.ibar{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:20;max-width:560px;margin:0 auto;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:flex-end;background:#fff;color:#16181d;border:1px solid var(--line);border-top:4px solid var(--p);border-radius:8px;box-shadow:0 8px 30px rgba(0,0,0,.25);padding:14px}.ibar span{flex:1 1 220px;font-size:15px;line-height:1.4}.ibar button{border:0;cursor:pointer}.ibar .btn.alt{border:1px solid #d5d7de;background:#fff;color:#16181d}
.getapp{border:0;cursor:pointer;margin-left:auto;white-space:nowrap}.tag+.getapp{margin-left:0}.getapp[hidden],.ioshint[hidden]{display:none}.ioshint{padding-top:0;padding-bottom:14px;font-size:15px;color:var(--mute)}
@media(max-width:560px){.tag+.getapp{margin-left:auto}}
.pager{display:flex;justify-content:space-between;margin-top:40px}
.btn{display:inline-block;background:var(--p);color:var(--onp);font:700 14px/1 var(--bf);letter-spacing:.5px;text-transform:uppercase;text-decoration:none;padding:13px 20px;border-radius:4px}
.btn.alt{background:#fff;color:var(--ink);border:1px solid var(--line)}
article.story{max-width:760px;margin:0 auto}
article.story h1{font-size:clamp(32px,5vw,52px);margin:14px 0 14px}
.stand{font-size:21px;line-height:1.5;color:#343a46;margin:0 0 18px}
.by{display:flex;flex-wrap:wrap;gap:6px 16px;padding:12px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);margin-bottom:24px}
.by b{font-weight:700}
figure.hero{margin:0 0 28px}figure.hero img{width:100%;height:auto;border-radius:6px}
.body p{margin:0 0 1.15em;font-size:18.5px;line-height:1.7}.body a{color:var(--link)}
.tags{display:flex;flex-wrap:wrap;gap:8px;margin:26px 0}.tags span{border:1px solid var(--line);background:#fff;border-radius:99px;padding:5px 12px;font-size:13.5px;color:var(--mute)}
.share{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:8px 0 0}.share a{font-size:14px;border:1px solid var(--line);background:#fff;padding:8px 13px;border-radius:4px;text-decoration:none}
.share a:hover{border-color:var(--p)}
.src{background:#fff;border:1px solid var(--line);border-left:4px solid var(--p);padding:14px 16px;margin:22px 0;border-radius:4px}
.more{max-width:1140px;margin:56px auto 0;padding-top:26px;border-top:2px solid var(--ink)}
.rep{margin:22px 0 0;font-size:13.5px}.rep a{color:var(--mute)}
.rform label{display:block;font-weight:600;margin:16px 0 6px}.rform fieldset{border:1px solid var(--line);border-radius:6px;background:#fff;color:#16181d;padding:6px 14px 12px;margin:0}.rform legend{font-weight:600;padding:0 4px}
.rform fieldset label{display:flex;gap:10px;align-items:center;font-weight:400;margin:8px 0}
.rform textarea,.rform input[type=text]{width:100%;font:inherit;padding:10px;border:1px solid #c9ccd3;border-radius:5px;background:#fff;color:#16181d}
.rform .hp{position:absolute;left:-9999px}.rform .btn{border:0;cursor:pointer;margin-top:18px}.rerr{background:#fdecea;color:#8a1c14;border-radius:5px;padding:10px 14px}
.mast{position:relative}.bell{margin-left:auto}.tag~.bell{margin-left:0}.getapp~.bell{margin-left:0}
.bell summary{list-style:none;cursor:pointer;position:relative;padding:8px;line-height:0;border-radius:6px}.bell summary::-webkit-details-marker{display:none}
.bcount{position:absolute;top:0;right:0;min-width:17px;height:17px;border-radius:9px;background:var(--p);color:var(--onp);font:700 11px/17px var(--bf);text-align:center;padding:0 4px}.bcount[hidden]{display:none}
.bpanel{position:absolute;right:12px;top:100%;z-index:30;width:min(360px,calc(100vw - 24px));max-height:70vh;overflow:auto;background:#fff;color:#16181d;border:1px solid #d9dbe1;border-radius:8px;box-shadow:0 12px 30px rgba(0,0,0,.18);text-align:left}
.bpanel ul{list-style:none;margin:0;padding:0}.bpanel li a,.bpanel li>div{display:block;padding:10px 14px;text-decoration:none;border-top:1px solid #eceef1;color:#16181d}.bpanel li b{display:block;font:600 14.5px/1.35 var(--bf)}.bpanel li span{display:block;font-size:13px;color:#5b6270}
.bpanel li.new{box-shadow:inset 3px 0 0 var(--p)}.bh{margin:0;padding:10px 14px 6px;font:700 11.5px/1 var(--bf);letter-spacing:.8px;text-transform:uppercase;color:#5b6270}
@media(max-width:560px){.tag+.bell{margin-left:auto}.getapp+.bell{margin-left:0}}
.st-broadsheet .mast .bell,.st-magazine .mast .bell{position:absolute;right:12px;top:12px;margin:0}.st-broadsheet .mast .bpanel,.st-magazine .mast .bpanel{right:0}
.empty{text-align:center;padding:70px 0;color:var(--mute)}
footer{background:var(--s);color:var(--ons);padding:34px 0 40px;font-size:14.5px}
footer .wrap{display:flex;flex-wrap:wrap;gap:16px 40px;justify-content:space-between;align-items:center}
footer a{color:var(--ons);opacity:.9}footer .links{display:flex;flex-wrap:wrap;gap:6px 18px}
footer .pw{opacity:.7;font-size:13px}
@media(max-width:900px){.grid{grid-template-columns:repeat(2,1fr)}.lead{grid-template-columns:1fr}}
@media(max-width:560px){.grid{grid-template-columns:1fr}.tag{display:none}.wm{font-size:24px}.brand img{height:38px}main{padding-top:20px}.body p{font-size:17.5px}}
`;

function shell(ctx, o) {
  const { outlet, theme: t, nav } = ctx;
  const title = o.title ? `${o.title} | ${outlet.name}` : outlet.name;
  const brandTxt = `<span class="wm">${esc(outlet.name)}</span>`;
  // Night has a dark masthead: use the alternative (light) logo there, or set the main one on a white plate
  const dark = t.style === 'night', logo = dark && t.logoAlt ? t.logoAlt : t.logo;
  const brandEl = logo ? `<img src="${esc(logo)}" alt="${esc(outlet.name)}" height="46"${dark && !t.logoAlt ? ' class="onlight"' : ''}>` : brandTxt;
  const links = [];
  Object.values(t.socials).forEach(s => links.push(`<a href="${esc(s.url)}" rel="noopener" target="_blank">${esc(s.label)}</a>`));
  if (t.whatsapp) links.push(`<a href="${esc(t.whatsapp)}" rel="noopener" target="_blank">WhatsApp</a>`);
  if (t.email) links.push(`<a href="mailto:${esc(t.email)}">${esc(t.email)}</a>`);
  const canonical = o.canonical ? `<link rel="canonical" href="${esc(o.canonical)}">` : '';
  const img = o.image ? `<meta property="og:image" content="${esc(o.image)}"><meta name="twitter:image" content="${esc(o.image)}">` : '';
  const desc = o.description ? `<meta name="description" content="${esc(o.description)}"><meta property="og:description" content="${esc(o.description)}">` : '';
  const hasBell = !!bell(ctx);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>${desc}${canonical}
<meta property="og:site_name" content="${esc(outlet.name)}"><meta property="og:title" content="${esc(o.title || outlet.name)}"><meta property="og:type" content="${o.ogType || 'website'}">${o.canonical ? `<meta property="og:url" content="${esc(o.canonical)}">` : ''}
<meta name="twitter:card" content="${o.image ? 'summary_large_image' : 'summary'}">${img}${o.noindex || t.preview ? '<meta name="robots" content="noindex">' : ''}${o.extraHead || ''}
${t.app ? `<link rel="manifest" href="/${esc(outlet.slug)}/manifest.webmanifest"><link rel="apple-touch-icon" href="${esc(t.app.icon192)}"><meta name="theme-color" content="${t.app.bg}"><meta name="apple-mobile-web-app-title" content="${esc(t.app.name || outlet.name.slice(0, 12))}"><script src="/outlet-app.js" data-outlet="${esc(outlet.slug)}" defer></script>` : ''}
${t.fontsHref ? `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${esc(t.fontsHref)}">` : ''}
<style>${CSS(t)}${S.css(t.style, t)}</style></head><body class="st-${t.style}">
${t.preview ? `<div class="pv">Preview of the ${S.STYLES[t.preview]} style. Choose it in Brand Settings to use it.</div>` : ''}
<a class="skip" href="#main">Skip to content</a>
<header class="mast"><div class="wrap"><a class="brand" href="/${esc(outlet.slug)}" aria-label="${esc(outlet.name)} home">${brandEl}</a><div class="dateline">${esc(dateLong(new Date(Date.now() + 3600000).toISOString()))}</div>${t.tagline ? `<div class="tag">${esc(t.tagline)}</div>` : ''}${t.app ? '<button type="button" class="btn getapp" id="getapp" data-name="' + esc(t.app.name || outlet.name) + '" hidden>Install app</button>' : ''}${bell(ctx)}</div>${t.app ? '<div class="wrap ioshint" id="ioshint" hidden>To install: tap the Share button, then “Add to Home Screen”.</div>' : ''}</header>
<nav class="nav" aria-label="Sections"><div class="wrap"><a href="/${esc(outlet.slug)}"${o.nav === '' ? ' aria-current="page"' : ''}>Latest</a>${nav.map(c => `<a href="/${esc(outlet.slug)}/category/${esc(c.slug)}"${o.nav === c.slug ? ' aria-current="page"' : ''}>${esc(c.name)}</a>`).join('')}</div></nav>
<main id="main"><div class="wrap">${o.body}</div></main>
<footer><div class="wrap"><div><b>${esc(outlet.name)}</b>${links.length ? `<div class="links" style="margin-top:8px">${links.join('')}</div>` : ''}</div><div class="pw">Published with <a href="/">Mediary</a></div></div></footer>
</body></html>`.replace('</body></html>', m => (hasBell ? '<script src="/outlet-bell.js" defer></script>' : '') + m);
  if (!t.preview) return html;
  // while previewing, links inside the outlet's site keep the previewed style
  const inside = new RegExp(`<a ([^>]*?)href="(/${outlet.slug}(?:/(?:category|story)/[a-z0-9-]+)?)(\\?page=\\d+)?"`, 'g');
  return html.replace(inside, (m, pre, path, q) => `<a ${pre}href="${path}${q ? q + '&' : '?'}style=${t.preview}"`);
}

/* ---------- pages ---------- */
const storyHref = (o, s) => `/${o.slug}/story/${s.slug}`;
function card(ctx, s, big) {
  const o = ctx.outlet, href = storyHref(o, s), photo = safeUrl(s.photo_url, ctx.dev);
  const media = photo ? `<img src="${esc(photo)}" alt="" ${big ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">` : `<div class="ph" aria-hidden="true">${esc((o.name || 'M').trim().charAt(0).toUpperCase())}</div>`;
  const cat = s.category || 'Other', cs = ctx.catSlug(cat);
  const date = dateLong(s.pub_date), tag = big ? 'h2' : 'h3';
  const text = `${cs ? `<a class="cat" href="/${esc(o.slug)}/category/${esc(cs)}">${esc(cat)}</a>` : ''}<${tag}><a href="${esc(href)}">${esc(s.headline)}</a></${tag}>${s.summary ? `<p>${esc(plain(s.summary, big ? 260 : 170))}</p>` : ''}<div class="meta">${esc([s.byline || s.author_name, date].filter(Boolean).join(' · '))}</div>`;
  return big ? `<section class="lead"><a class="media" href="${esc(href)}" tabindex="-1" aria-hidden="true">${media}</a><div>${text}</div></section>`
    : `<article class="card"><a class="media" href="${esc(href)}" tabindex="-1" aria-hidden="true">${media}</a><div>${text}</div></article>`;
}
function listBlock(ctx, stories, page) {
  if (!stories.length) return '<div class="empty"><h2>No stories yet</h2><p>Check back soon.</p></div>';
  if (page > 1) return `<div class="grid">${stories.map(s => card(ctx, s)).join('')}</div>`;
  return card(ctx, stories[0], true) + (stories.length > 1 ? `<div class="grid">${stories.slice(1).map(s => card(ctx, s)).join('')}</div>` : '');
}
function pager(base, page, more) {
  if (page <= 1 && !more) return '';
  const prev = page > 1 ? `<a class="btn alt" href="${esc(page === 2 ? base : base + '?page=' + (page - 1))}">← Newer stories</a>` : '<span></span>';
  const next = more ? `<a class="btn" href="${esc(base + '?page=' + (page + 1))}" rel="next">Older stories →</a>` : '<span></span>';
  return `<div class="pager">${prev}${next}</div>`;
}

function homePage(ctx, { stories, more, page }) {
  const o = ctx.outlet, base = `/${o.slug}`;
  return shell(ctx, {
    title: page > 1 ? `Latest stories, page ${page}` : '', nav: '', canonical: ctx.abs(page > 1 ? `${base}?page=${page}` : base),
    description: ctx.theme.tagline || `Latest news from ${o.name}.`, image: ctx.firstImage(stories),
    body: `<div class="sect"><h1>Latest</h1></div>` + listBlock(ctx, stories, page) + pager(base, page, more)
  });
}
function categoryPage(ctx, cat, { stories, more, page }) {
  const o = ctx.outlet, base = `/${o.slug}/category/${cat.slug}`;
  return shell(ctx, {
    title: cat.name + (page > 1 ? `, page ${page}` : ''), nav: cat.slug, canonical: ctx.abs(page > 1 ? `${base}?page=${page}` : base),
    description: `${cat.name} news from ${o.name}.`, image: ctx.firstImage(stories),
    body: `<div class="sect"><h1>${esc(cat.name)}</h1></div>` + listBlock(ctx, stories, page) + pager(base, page, more)
  });
}

function storyPage(ctx, s, related) {
  const o = ctx.outlet, t = ctx.theme, href = storyHref(o, s), url = ctx.abs(href), photo = safeUrl(s.photo_url, ctx.dev);
  const cat = s.category || 'Other', cs = ctx.catSlug(cat), ext = s.link_mode === 'external' ? safeUrl(s.url, null) : '';
  const desc = plain(s.seo_description || s.summary || s.body, 200), title = (s.seo_title || s.headline || '').trim();
  const iso = s.published_ms ? new Date(+s.published_ms).toISOString() : (s.pub_date ? s.pub_date + 'T00:00:00+01:00' : '');
  const author = s.byline || s.author_name || '';
  const ld = { '@context': 'https://schema.org', '@type': 'NewsArticle', headline: s.headline, description: desc, mainEntityOfPage: url, publisher: { '@type': 'Organization', name: o.name }, ...(photo ? { image: [photo] } : {}), ...(iso ? { datePublished: iso } : {}), ...(s.updated_ms ? { dateModified: new Date(+s.updated_ms).toISOString() } : {}), ...(author ? { author: { '@type': 'Person', name: author } } : {}) };
  const enc = encodeURIComponent, sh = enc(s.headline + ' ' + url);
  let host = ''; if (ext) { try { host = new URL(ext).hostname.replace(/^www\./, ''); } catch (e) { } }
  const body = `<article class="story">
${cs ? `<a class="cat" href="/${esc(o.slug)}/category/${esc(cs)}">${esc(cat)}</a>` : ''}
<h1>${esc(s.headline)}</h1>
${s.summary ? `<p class="stand">${esc(s.summary)}</p>` : ''}
<div class="by meta">${author ? `<span>By <b>${esc(author)}</b></span>` : ''}${dateLong(s.pub_date) ? `<time datetime="${esc(s.pub_date)}">${esc(dateLong(s.pub_date))}</time>` : ''}${s.source ? `<span>Source: ${esc(s.source)}</span>` : ''}</div>
${photo ? `<figure class="hero"><img src="${esc(photo)}" alt="${esc(s.headline)}" fetchpriority="high" decoding="async"></figure>` : ''}
<div class="body">${paragraphs(s.body)}</div>
${ext ? `<div class="src"><b>Read the full story</b><br><a class="btn" style="margin-top:10px" href="${esc(ext)}" rel="noopener" target="_blank">Continue on ${esc(host || 'the original site')} →</a></div>` : ''}
${(s.tags || []).length ? `<div class="tags">${s.tags.slice(0, 12).map(x => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
<div class="share"><span class="meta">Share</span><a href="https://wa.me/?text=${sh}" rel="noopener" target="_blank">WhatsApp</a><a href="https://twitter.com/intent/tweet?text=${enc(s.headline)}&url=${enc(url)}" rel="noopener" target="_blank">X</a><a href="https://www.facebook.com/sharer/sharer.php?u=${enc(url)}" rel="noopener" target="_blank">Facebook</a></div>
<p class="rep"><a href="${esc(href)}/report" rel="nofollow">Report this story</a></p>
</article>
${related.length ? `<section class="more"><div class="sect"><h2>More in ${esc(cat)}</h2></div><div class="grid">${related.map(r => card(ctx, r)).join('')}</div></section>` : ''}`;
  return shell(ctx, { title, nav: cs || '', canonical: url, description: desc, image: photo, ogType: 'article', body, extraHead: `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` });
}

const REASONS = { inaccurate: 'Inaccurate or misleading information', offensive: 'Offensive or harmful', privacy: 'Invades someone’s privacy', copyright: 'Uses work without permission', other: 'Something else' };
function reportPage(ctx, s, f, error) {
  const href = storyHref(ctx.outlet, s); f = f || {};
  const body = `<article class="story"><h1>Report this story</h1><p class="stand">${esc(s.headline)}</p>
${error ? `<p class="rerr" role="alert">${esc(error)}</p>` : ''}
<form class="rform" method="post" action="${esc(href)}/report">
<fieldset><legend>What is wrong?</legend>${Object.entries(REASONS).map(([k, v]) => `<label><input type="radio" name="reason" value="${k}" required${f.reason === k ? ' checked' : ''}> ${esc(v)}</label>`).join('')}</fieldset>
<label for="rd">Details (optional)</label><textarea id="rd" name="details" rows="5" maxlength="1000">${esc(f.details || '')}</textarea>
<label for="rc">Your email or phone (optional, if the newsroom may reply)</label><input id="rc" type="text" name="contact" maxlength="120" value="${esc(f.contact || '')}">
<div class="hp" aria-hidden="true"><input type="text" name="website" tabindex="-1" autocomplete="off"></div>
<button class="btn" type="submit">Send report</button> <a href="${esc(href)}">Cancel</a>
<p class="meta">Your report goes to the editors of ${esc(ctx.outlet.name)} and to Mediary. It is not published.</p></form></article>`;
  return shell(ctx, { title: 'Report a story', nav: null, noindex: true, body });
}
function reportDone(ctx, s, result) {
  const m = result === 'busy' ? ['We already have several reports', 'The newsroom has been told about this and will look at it.'] : result === 'gone' ? ['That story is no longer published', 'There is nothing to report now.'] : ['Thank you', 'Your report has been sent to the newsroom.'];
  return shell(ctx, { title: 'Report sent', nav: null, noindex: true, body: `<div class="empty"><h1>${esc(m[0])}</h1><p>${esc(m[1])}</p><p><a class="btn" href="${esc(storyHref(ctx.outlet, s))}">Back to the story</a></p></div>` });
}

function notFound(ctx, what) {
  const msg = what || 'That page could not be found.';
  if (!ctx) return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found</title><style>body{font:18px/1.6 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#fafaf8;color:#16181d;text-align:center;padding:20px}a{color:#4b2bd0}</style></head><body><div><h1>Page not found</h1><p>${esc(msg)}</p><p><a href="/">Go to the home page</a></p></div></body></html>`;
  return shell(ctx, { title: 'Page not found', nav: null, noindex: true, body: `<div class="empty"><h1>Page not found</h1><p>${esc(msg)}</p><p><a class="btn" href="/${esc(ctx.outlet.slug)}">Back to ${esc(ctx.outlet.name)}</a></p></div>` });
}
function unavailable() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Temporarily unavailable</title><style>body{font:18px/1.6 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#fafaf8;color:#16181d;text-align:center;padding:20px}</style></head><body><div><h1>We'll be right back</h1><p>This page could not be loaded just now. Please try again in a minute.</p></div></body></html>`;
}
// sitemap.xml for one outlet (1.20.0)
function sitemapXml(ctx, stories, cats) {
  const o = ctx.outlet, u = [{ loc: ctx.abs('/' + o.slug) }].concat((cats || []).map(c => ({ loc: ctx.abs('/' + o.slug + '/category/' + c.slug) })), stories.map(s => ({ loc: ctx.abs(storyHref(o, s)), lastmod: s.published_ms ? new Date(Number(s.published_ms)).toISOString().slice(0, 10) : '' })));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${u.map(x => `<url><loc>${esc(x.loc)}</loc>${x.lastmod ? `<lastmod>${x.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}
function platformPage() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mediary — Manage. Create. Publish.</title><meta name="description" content="Mediary is the newsroom and graphics platform for media outlets."><link rel="icon" href="/assets/mediary-symbol.svg">
<style>:root{--v:#5b3df5}body{margin:0;font:18px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;background:#fafaf8;color:#16181d;min-height:100vh;display:grid;place-items:center;text-align:center;padding:24px}
img{width:min(320px,70vw);height:auto;margin:0 auto 22px;display:block}h1{font-size:15px;letter-spacing:3px;margin:0 0 26px;color:#5b6270}p.f{margin:34px 0 0;font-size:14px}p.f a{color:#5b6270;margin:0 9px;text-decoration:none}a.b{display:inline-block;background:var(--v);color:#fff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:6px}</style></head>
<body><main><img src="/assets/mediary-logo.svg" alt="Mediary"><h1>MANAGE. CREATE. PUBLISH.</h1><a class="b" href="/app">Sign in to your newsroom</a><p class="f"><a href="/pricing">Pricing</a><a href="/help">Help</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/refunds">Refunds</a></p></main></body></html>`;
}

module.exports = { REASONS, reportPage, reportDone, manifest, sitemapXml, esc, safeUrl, makeTheme, homePage, categoryPage, storyPage, notFound, unavailable, platformPage, paragraphs, linkify, ratio, textSafe, hex, dateLong, plain };
