const fs=require('fs'),p=require('path');const S=p.join(__dirname,'src/');
const js=['config.js','qr.js','core.js','pager.js','cloud.js','plans.js','storage.js','render.js','tpl-individual.js','tpl-individual2.js','tpl-pulse.js','studio.js','creative.js','meme.js','app-meme.js','social.js','app-social.js','video.js','app-video.js','tpl-studio-news.js','tpl-studio-people.js','tpl-studio-sbp.js','tpl-studio-promo.js','tpl-studio-occasions.js','tpl-studio-statements.js','frontpage.js','app-studio.js','app-frontpage.js','app-console.js','app-console-plans.js','app-console-support.js','app-billing.js','app-plans.js','app-notify.js','app-reports.js','app-occasions.js','app-founding.js','app-offers.js','app-guide.js','app-news.js','app-pulse.js','app-desk.js','pwa.js','app-auth.js'].map(f=>fs.readFileSync(S+f,'utf8')).join('\n');
const dataUrl=f=>'data:image/svg+xml;base64,'+fs.readFileSync(S+'assets/'+f).toString('base64');
const A={logo:dataUrl('mediary-logo.svg'),logoReversed:dataUrl('mediary-logo-reversed.svg'),symbol:dataUrl('mediary-symbol.svg')};
const jsAll='const MEDIARY_ASSETS='+JSON.stringify(A)+';\n'+js;
let h=fs.readFileSync(S+'index.html','utf8');
h=h.replace('/*FAVICON*/',A.symbol);
h=h.replace('/*CSS*/',()=>fs.readFileSync(S+'styles.css','utf8')).replace('/*JS*/',()=>jsAll.replace(/<\/script>/g,'<\\/script>'));
fs.mkdirSync(p.join(__dirname,'dist'),{recursive:true});fs.writeFileSync(p.join(__dirname,'dist/Mediary.html'),h);fs.mkdirSync(p.join(__dirname,'public/assets'),{recursive:true});fs.writeFileSync(p.join(__dirname,'public/app.html'),h);fs.readdirSync(S+'assets').forEach(f=>fs.copyFileSync(S+'assets/'+f,p.join(__dirname,'public/assets/'+f)));console.log('built',(h.length/1024).toFixed(0)+'KB');
// installable app: manifest, offline page, icons and a service worker named after this exact build
for(const f of ['outlet-app.js','outlet-sw.js','outlet-bell.js'])fs.copyFileSync(S+'pwa/'+f,p.join(__dirname,'public/'+f));
const icons=fs.readdirSync(S+'assets').filter(f=>f.endsWith('.png')&&/^(icon|apple)/.test(f));
for(const f of ['manifest.webmanifest','offline.html'])fs.copyFileSync(S+'pwa/'+f,p.join(__dirname,'public/'+f));
const pre=['/app','/offline.html','/manifest.webmanifest','/assets/mediary-symbol.svg',...icons.map(f=>'/assets/'+f)];
const swSrc=fs.readFileSync(S+'pwa/sw.js','utf8');
const stamp=require('crypto').createHash('sha256').update(h+swSrc+pre.join()).digest('hex').slice(0,12);
fs.writeFileSync(p.join(__dirname,'public/sw.js'),swSrc.replace('__VERSION__',stamp).replace('__PRECACHE__',JSON.stringify(pre)));
