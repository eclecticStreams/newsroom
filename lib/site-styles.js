'use strict';
/* Looks for the public outlet site (1.35.0). One markup, six stylesheets: each entry only overrides what differs from Classic.
   Keep the ids and names in step with SITE_STYLES in src/core.js (tests/public_site.js checks this). */
const STYLES = { classic: 'Classic', broadsheet: 'Broadsheet', magazine: 'Magazine', wire: 'Wire', night: 'Night', tabloid: 'Tabloid' };

const CSS = {
  classic: () => '',

  /* a printed front page: centred masthead with the date, serif type, ruled columns, no filled blocks */
  broadsheet: () => `
.st-broadsheet{--bg:#fbfaf6;--card:#fbfaf6;--ink:#141414;--line:#cfcbc0;--hf:Georgia,"Times New Roman",serif;--bf:Georgia,"Times New Roman",serif;--hw:700}
.st-broadsheet .mast{background:var(--bg);border:0}
.st-broadsheet .mast .wrap{flex-direction:column;gap:8px;text-align:center}
.st-broadsheet .mast .wm{font-size:clamp(30px,7vw,58px);text-transform:none}
.st-broadsheet .tag{display:block;margin:0;text-align:center;font-style:italic}
.st-broadsheet .dateline{display:block}
.st-broadsheet .nav{background:var(--bg);border-top:3px double var(--ink);border-bottom:1px solid var(--ink)}
.st-broadsheet .nav .wrap{justify-content:safe center}
.st-broadsheet .nav a{color:var(--ink);text-transform:none;font-weight:400;font-size:16px;opacity:1}
.st-broadsheet .cat{background:none;color:var(--link);padding:0;font-style:italic;text-transform:none;letter-spacing:0;font-size:14px}
.st-broadsheet .sect{justify-content:center;border-bottom:1px solid var(--ink)}
.st-broadsheet .sect h1,.st-broadsheet .sect h2{font-size:18px;letter-spacing:3px}
.st-broadsheet .lead{grid-template-columns:1fr;text-align:center;gap:18px;border-bottom:3px double var(--ink)}
.st-broadsheet .lead>div{order:-1;max-width:820px;margin:0 auto}
.st-broadsheet .lead h2{font-size:clamp(30px,5vw,56px)}
.st-broadsheet .lead .media img,.st-broadsheet .lead .media .ph{aspect-ratio:21/9}
.st-broadsheet .lead .media img,.st-broadsheet .lead .media .ph,.st-broadsheet .card .media img,.st-broadsheet .card .media .ph{border-radius:0}
.st-broadsheet .grid{column-gap:0}
.st-broadsheet .card{padding:0 18px;border-left:1px solid var(--line)}
.st-broadsheet .card:nth-child(3n+1){border-left:0;padding-left:0}
.st-broadsheet .card h3{font-size:21px}
.st-broadsheet footer{background:var(--bg);color:var(--ink);border-top:3px double var(--ink)}
.st-broadsheet footer a{color:var(--ink)}
@media(max-width:560px){.st-broadsheet .lead .media img,.st-broadsheet .lead .media .ph{aspect-ratio:16/10}}
@media(max-width:900px){.st-broadsheet .card,.st-broadsheet .card:nth-child(3n+1){border-left:0;border-top:1px solid var(--line);padding:18px 0 0}}
`,

  /* picture-led: a wide cover story with its headline on a panel over the photo, then two large columns */
  magazine: () => `
.st-magazine{--bg:#fff}
.st-magazine .mast{border:0}
.st-magazine .mast .wrap{justify-content:center;flex-wrap:wrap}
.st-magazine .tag{margin-left:0;width:100%;text-align:center}
.st-magazine .nav{background:#fff;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.st-magazine .nav .wrap{justify-content:safe center}
.st-magazine .nav a{color:var(--ink)}
.st-magazine .cat{background:none;color:var(--link);padding:0}
.st-magazine .sect{border:0;justify-content:center}
.st-magazine .sect h1,.st-magazine .sect h2{text-transform:none}
.st-magazine .lead{display:block;border:0;margin-bottom:44px;padding-bottom:0}
.st-magazine .lead .media img,.st-magazine .lead .media .ph{aspect-ratio:21/9;border-radius:14px}
.st-magazine .lead>div{position:relative;background:#fff;max-width:760px;margin:-70px auto 0;padding:24px 30px 0;text-align:center;border-radius:14px 14px 0 0}
.st-magazine .grid{grid-template-columns:repeat(2,1fr);gap:44px 34px}
.st-magazine .card .media img,.st-magazine .card .media .ph{aspect-ratio:4/3;border-radius:12px}
.st-magazine .card h3{font-size:28px}
@media(max-width:560px){.st-magazine .grid{grid-template-columns:1fr}.st-magazine .lead .media img,.st-magazine .lead .media .ph{aspect-ratio:4/3}.st-magazine .lead>div{margin:-36px 10px 0;padding:18px 14px 0}}
`,

  /* a fast news feed: one column, newest first, small pictures at the side */
  wire: () => `
.st-wire{--bg:#fff}
.st-wire main .wrap{max-width:820px}
.st-wire .mast{border-bottom:0;border-top:6px solid var(--p)}
.st-wire .lead,.st-wire .card{display:grid;grid-template-columns:minmax(0,1fr) 200px;gap:20px;align-items:start}
.st-wire .lead{margin:0;padding:0 0 24px}
.st-wire .lead .media,.st-wire .card .media{order:2}
.st-wire .lead h2{font-size:clamp(25px,3.4vw,34px)}
.st-wire .grid,.st-wire .more .grid{display:block}
.st-wire .card{padding:22px 0;border-bottom:1px solid var(--line)}
.st-wire .lead .media img,.st-wire .lead .media .ph,.st-wire .card .media img,.st-wire .card .media .ph{aspect-ratio:4/3}
.st-wire .cat{background:none;color:var(--link);padding:0}
.st-wire .card h3{margin-top:4px}
.st-wire .more{max-width:820px}
@media(max-width:560px){.st-wire .lead,.st-wire .card{grid-template-columns:minmax(0,1fr) 96px;gap:14px}.st-wire .lead p,.st-wire .card p{display:none}.st-wire .lead h2{font-size:22px}.st-wire .card h3{font-size:18px}.st-wire .lead .media img,.st-wire .lead .media .ph,.st-wire .card .media img,.st-wire .card .media .ph{aspect-ratio:1;font-size:30px}}
`,

  /* dark reading */
  night: t => `
.st-night{--bg:#101216;--card:#181b21;--ink:#eef0f3;--mute:#a4abb8;--line:#2b2f39;--link:${t.linkDark};color-scheme:dark}
.st-night .mast{background:var(--card)}
.st-night .lead p,.st-night .card p,.st-night .stand{color:#c9ced8}
.st-night .btn.alt,.st-night .tags span,.st-night .share a,.st-night .src{background:var(--card);color:var(--ink)}
.st-night .nav,.st-night footer{background:#07080a;color:#eef0f3}
.st-night .nav a,.st-night footer a{color:#eef0f3}
.st-night .lead .media img,.st-night .lead .media .ph,.st-night .card .media img,.st-night .card .media .ph{border-radius:10px}
.st-night .card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 10px 14px}
.st-night .brand img.onlight{background:#fff;padding:5px 9px;border-radius:6px}
`,

  /* loud and punchy: brand-colour masthead, black section bar, very large capitals */
  tabloid: () => `
.st-tabloid{--bg:#fff;--ink:#0b0b0b}
.st-tabloid .mast{background:var(--p);color:var(--onp);border:0}
.st-tabloid .mast .tag{color:var(--onp);font-weight:700}
.st-tabloid .mast .wm{font-size:clamp(30px,6vw,52px)}
.st-tabloid .brand img{background:#fff;padding:6px 10px;box-sizing:content-box}
.st-tabloid .mast .getapp{background:#0b0b0b;color:#fff}
.st-tabloid .nav{background:#0b0b0b;border-bottom:0}
.st-tabloid .nav a{color:#fff}
.st-tabloid .ioshint{color:var(--onp)}
.st-tabloid .cat{border-radius:0}
.st-tabloid h1,.st-tabloid .lead h2,.st-tabloid .card h3{text-transform:uppercase}
.st-tabloid .lead{gap:0;border:0;padding:0;background:var(--s);color:var(--ons);align-items:stretch}
.st-tabloid .lead>div{padding:26px;align-self:center}
.st-tabloid .lead h2{font-size:clamp(34px,5.4vw,66px);line-height:1}
.st-tabloid .lead h2 a:hover{color:var(--ons);text-decoration:underline}
.st-tabloid .lead p,.st-tabloid .lead .meta{color:var(--ons)}
.st-tabloid .lead .media{position:relative;min-height:340px}
.st-tabloid .lead .media img,.st-tabloid .lead .media .ph{position:absolute;inset:0;width:100%;height:100%;aspect-ratio:auto;border-radius:0}
.st-tabloid .card{border-top:6px solid var(--ink);padding-top:12px}
.st-tabloid .card .media img,.st-tabloid .card .media .ph{border-radius:0}
.st-tabloid .card h3{font-size:25px}
.st-tabloid .sect{border-bottom:6px solid var(--p)}
.st-tabloid footer{background:#0b0b0b;color:#fff}
.st-tabloid footer a{color:#fff}
@media(max-width:900px){.st-tabloid .lead .media{min-height:0;aspect-ratio:16/10}}
`
};

const pick = id => Object.prototype.hasOwnProperty.call(STYLES, id) ? id : '';
module.exports = { STYLES, pick, css: (id, theme) => CSS[pick(id) || 'classic'](theme) };
