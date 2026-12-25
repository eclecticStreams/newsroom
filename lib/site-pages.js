'use strict';
/* Public platform pages (1.13.0): pricing, terms, privacy, refunds, help. Plain HTML with no scripts, cached at the edge.
   Company details and support contacts come from Vercel settings (COMPANY_LEGAL_NAME, COMPANY_ADDRESS, SUPPORT_EMAIL, SUPPORT_WHATSAPP).
   The legal pages are a DRAFT written to match how Mediary actually behaves; a "draft" banner shows on them until LEGAL_REVIEWED=yes is set, which you do only after a Nigerian lawyer has read them. */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const naira = kobo => '₦' + (Math.round(kobo) / 100).toLocaleString('en-NG');
const LIM = [['max_owned_outlets', 'Outlets you own'], ['max_contributors', 'Contributors per outlet'], ['max_stories_month', 'Stories per month'], ['max_exports_month', 'Graphic exports per month'], ['max_editions_month', 'Frontpage editions per month'], ['storage_mb', 'Storage per outlet']];
const FEAT = [['assignments', 'Assignments'], ['collaboration', 'Collaboration (Editor role)']];
const PATHS = { pricing: '/pricing', partners: '/partners', terms: '/terms', privacy: '/privacy', refunds: '/refunds', help: '/help' };

const TITLEPATH = { 'Pricing': '/pricing', 'Terms of Service': '/terms', 'Privacy Policy': '/privacy', 'Refund Policy': '/refunds', 'Help': '/help', 'Founding Media Partners': '/partners' };

function co(env) {
  const e = env || process.env, mail = (e.SUPPORT_EMAIL || '').trim(), wa = (e.SUPPORT_WHATSAPP || '').replace(/[^\d]/g, '');
  return { base: (e.PUBLIC_APP_URL || e.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, ''), name: (e.COMPANY_LEGAL_NAME || 'Mediary').trim(), address: (e.COMPANY_ADDRESS || '').trim(), mail, wa, hours: (e.SUPPORT_HOURS || '').trim().slice(0, 140), reviewed: /^(yes|true|1)$/i.test(String(e.LEGAL_REVIEWED || '')) };
}
const contact = c => (c.mail ? `<a href="mailto:${esc(c.mail)}">${esc(c.mail)}</a>` : '') + (c.mail && c.wa ? ' or ' : '') + (c.wa ? `WhatsApp <a href="https://wa.me/${esc(c.wa)}">+${esc(c.wa)}</a>` : '') || 'the support contact shown on the Help page';

// Share-preview and search tags (1.20.0). Canonical and image addresses need the public web address (PUBLIC_APP_URL); without it they are left out rather than guessed.
function seo(c, title, desc, path, opts) {
  const abs = p => c.base ? c.base + p : '', url = abs(path || '/'), img = abs('/assets/og-mediary.png');
  return (url ? `<link rel="canonical" href="${esc(url)}">` : '') + `<meta property="og:type" content="website"><meta property="og:site_name" content="Mediary"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">` + (url ? `<meta property="og:url" content="${esc(url)}">` : '') +
    (img ? `<meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Mediary: Manage. Create. Publish.">` : '') +
    `<meta name="twitter:card" content="${img ? 'summary_large_image' : 'summary'}"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}">` + (img ? `<meta name="twitter:image" content="${esc(img)}">` : '') + ((opts && opts.noindex) ? '<meta name="robots" content="noindex">' : '');
}
function layout(title, desc, body, c, opts) {
  const links = Object.keys(PATHS).map(k => `<a href="${PATHS[k]}">${k[0].toUpperCase() + k.slice(1)}</a>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — Mediary</title><meta name="description" content="${esc(desc)}"><link rel="icon" href="/assets/mediary-symbol.svg">${seo(c, title + ' — Mediary', desc, (opts && opts.path) || TITLEPATH[title] || '', opts)}${(opts && opts.head) || ''}
<style>:root{--v:#5b3df5;--ink:#16181d;--mut:#5b6270;--line:#e4e4df}*{box-sizing:border-box}body{margin:0;font:17px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif;background:#fafaf8;color:var(--ink)}
header,footer,main{max-width:${opts && opts.wide ? '1040px' : '760px'};margin:0 auto;padding:18px 20px}header{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border-bottom:1px solid var(--line)}
header img{height:30px;display:block}nav a,footer a{color:var(--mut);text-decoration:none;margin-left:16px;font-size:15px}nav a:hover,footer a:hover{color:var(--ink)}a{color:var(--v)}
h1{font-size:30px;line-height:1.2;margin:28px 0 8px}h2{font-size:20px;margin:30px 0 6px}p,li{color:#2b2e36}.mut{color:var(--mut)}.draft{background:#fff7e0;border:1px solid #ecd27a;border-radius:8px;padding:10px 14px;font-size:15px;margin:18px 0}
.btn{display:inline-block;background:var(--v);color:#fff;text-decoration:none;font-weight:700;padding:11px 20px;border-radius:6px;font-size:15px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;margin:22px 0}.card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:20px;display:flex;flex-direction:column}
.card h3{margin:0 0 2px;font-size:20px}.price{font-size:28px;font-weight:700;margin:10px 0 0}.price small{font-size:14px;font-weight:400;color:var(--mut)}.card ul{list-style:none;padding:0;margin:14px 0;font-size:15px;flex:1}.card li{padding:3px 0}
.was{text-decoration:line-through;color:var(--mut);font-size:15px;font-weight:400}.tag{display:inline-block;background:#efeafe;color:var(--v);font-size:12px;font-weight:700;padding:2px 8px;border-radius:10px}
footer{border-top:1px solid var(--line);margin-top:40px;font-size:14px;color:var(--mut)}footer a{margin:0 14px 0 0}details{background:#fff;border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin:10px 0}summary{cursor:pointer;font-weight:600}
</style></head><body><header><a href="/"><img src="/assets/mediary-logo.svg" alt="Mediary"></a><nav><a href="/pricing">Pricing</a><a href="/help">Help</a><a class="btn" style="margin-left:16px;color:#fff" href="/app">Sign in</a></nav></header>
<main>${body}</main>${opts && opts.track ? `<img src="/api/t?k=${opts.track}" width="1" height="1" alt="" style="position:absolute;left:-9999px">` : ''}<footer><p>${links.replace(/<a /g, '<a ')}</p><p>${esc(c.name)}${c.address ? ' · ' + esc(c.address) : ''}</p></footer></body></html>`;
}
const draftBanner = c => c.reviewed ? '' : '<div class="draft"><b>Draft.</b> This page is awaiting legal review and may change before launch.</div>';
const updated = () => '<p class="mut">Last updated: December 2026</p>';

function pricing(plans, env, trial) {
  const c = co(env), list = Array.isArray(plans) ? plans : [];
  const cards = list.map(p => {
    const mo = +p.price_monthly_kobo || 0, an = +p.price_annual_kobo || 0, pm = p.promo_monthly_kobo != null ? +p.promo_monthly_kobo : null, pa = p.promo_annual_kobo != null ? +p.promo_annual_kobo : null;
    const lim = p.limits || {}, f = p.features || {};
    const rows = LIM.filter(([k]) => lim[k] != null).map(([k, l]) => `<li>${k === 'storage_mb' ? (+lim[k] >= 1024 ? (+lim[k] / 1024) + ' GB' : lim[k] + ' MB') + ' storage per outlet' : esc(lim[k]) + ' ' + esc(l.toLowerCase())}</li>`)
      .concat(LIM.filter(([k]) => lim[k] == null && k !== 'storage_mb').map(([k, l]) => `<li>Unlimited ${esc(l.toLowerCase())}</li>`)).concat(FEAT.map(([k, l]) => f[k] === false ? `<li class="mut">No ${esc(l.toLowerCase())}</li>` : `<li>${esc(l)}</li>`));
    rows.push(p.templates && p.templates.all === true ? '<li>All graphic templates</li>' : '<li>A selection of graphic templates</li>');
    const shownM = pm != null ? pm : mo, shownA = pa != null ? pa : an;
    return `<div class="card"><h3>${esc(p.name)}</h3><div class="mut">${esc(p.tagline || '')}</div>${p.promo_label && (pm != null || pa != null) ? `<div style="margin-top:8px"><span class="tag">${esc(p.promo_label)}</span></div>` : ''}
<div class="price">${mo === 0 ? 'Free' : (pm != null ? `<span class="was">${naira(mo)}</span> ` : '') + naira(shownM) + '<small> / month</small>'}</div>
${an > 0 ? `<div class="mut" style="font-size:15px">or ${pa != null ? `<span class="was">${naira(an)}</span> ` : ''}${naira(shownA)} a year</div>` : ''}<ul>${rows.join('')}</ul><a class="btn" href="/app">${mo === 0 ? 'Start free' : 'Choose ' + esc(p.name)}</a></div>`;
  }).join('');
  const body = `<h1>Simple pricing for newsrooms</h1><p class="mut">Prices are in Nigerian naira. Start free; upgrade when your newsroom grows. You pay by card, bank or transfer through Paystack. You renew by hand unless you choose automatic renewal with your card: it is off by default, we email you 3 days before each charge, and you can turn it off or remove your card any time.</p>
${trial && trial.enabled && +trial.days > 0 && trial.plan_name ? `<div class="card" id="trial" style="margin:16px 0"><b>Try ${esc(trial.plan_name)} free for ${+trial.days} days.</b> No card needed, one trial per account. When it ends you go back to Free and nothing is deleted. <a href="/app">Start your trial</a></div>` : ''}
${cards ? `<div class="grid">${cards}</div>` : '<p>Plans will appear here shortly. Please check back soon.</p>'}
<h2>Good to know</h2><ul><li>If a plan ends, you have 7 days to renew, then Free limits apply. <b>Nothing is ever deleted</b>: your outlets, stories and files stay.</li><li>Have a promo code? You enter it when you review your first payment. A code works once per account, on a first payment only.</li><li>Upgrading mid-period? The paid time you have not used is taken off the price of the new plan.</li><li>Changing to a cheaper plan takes effect when your current period ends.</li><li>Refunds: see our <a href="/refunds">refund policy</a>.</li><li>Questions? Ask ${contact(c)}.</li></ul>`;
  return layout('Pricing', 'Mediary plans and prices for newsrooms, in naira.', body, c, { wide: true, track: 'pricing' });
}

function terms(env) {
  const c = co(env);
  return layout('Terms of Service', 'The rules for using Mediary.', `<h1>Terms of Service</h1>${updated()}${draftBanner(c)}
<p>These terms are between you and ${esc(c.name)} ("Mediary", "we"). By creating an account or using Mediary you agree to them.</p>
<h2>1. What Mediary is</h2><p>Mediary is a service for managing a media outlet: writing and publishing stories, making graphics, and working with a small team. Features depend on your plan.</p>
<h2>2. Your account</h2><p>You must give a real email address and keep your password private. You are responsible for what happens under your account and for the people you invite to your outlet.</p>
<h2>3. Your content</h2><p>Your stories, photos and graphics belong to you or your outlet. You give us only the permission needed to store them, show them to your readers on your outlet's public pages, and back them up. You promise you have the right to publish what you upload, and that it does not break the law or anyone's rights. We may remove content that is unlawful, or that we are legally required to remove.</p>
<h2>4. Plans and payment</h2><p>Paid plans are paid in naira through Paystack. A paid period starts when your payment is confirmed. We do not charge your card automatically unless you choose automatic renewal when paying by card. It is off by default; we email you 3 days before each charge, and you can turn it off or remove your card at any time on the Plan page. If an automatic charge fails we try again on the next days, up to 3 times, and then switch it off. When you upgrade during a paid period, the paid time you have not used is credited toward the new plan (credit beyond the new price is not carried over). If a plan ends there is a 7-day grace period, then Free limits apply. We never delete your outlets, stories or files because a plan ended. Prices may change for future periods; we will not change a period you have already paid for.</p>
<h2>5. Fair use</h2><p>Do not attack the service, try to reach other people's data, use Mediary to send spam, or upload malicious files. We may suspend an account that does, and will tell you why.</p>
<h2>6. Availability</h2><p>We work to keep Mediary running but cannot promise it will never be interrupted. Keep your own copy of anything you cannot afford to lose; you can export your data from your profile.</p>
<h2>7. Ending your account</h2><p>You can delete your account from your profile if you do not own an outlet. If you own an outlet, contact us first so it is handed over or removed safely. We may close accounts that break these terms.</p>
<h2>8. Liability</h2><p>To the extent the law allows, we are not liable for indirect losses, and our total liability for a claim is limited to what you paid us in the 12 months before it. Nothing here limits liability that cannot be limited by law.</p>
<h2>9. Law</h2><p>These terms are governed by the laws of the Federal Republic of Nigeria.</p>
<h2>10. Contact</h2><p>${contact(c)}</p>`, c);
}

function privacy(env) {
  const c = co(env);
  return layout('Privacy Policy', 'What personal data Mediary holds and why.', `<h1>Privacy Policy</h1>${updated()}${draftBanner(c)}
<p>${esc(c.name)} ("Mediary") is the controller of the personal data described here. We handle it in line with the Nigeria Data Protection Act 2023.</p>
<h2>What we hold</h2><ul><li><b>Account:</b> your name, email address and role in each outlet.</li><li><b>Your work:</b> stories, graphics, photos, assignments and settings you create.</li><li><b>Birthday (optional):</b> day and month only, used to send you wishes. You can remove it under My Profile.</li><li><b>Reader reports:</b> if you report a story, the reason, your words and any contact you choose to give. They go to that outlet's editors and to Mediary.</li><li><b>Payments:</b> the plan, amount, date, reference and receipt number. Card details are handled by Paystack; we never see or store your card number. If you choose automatic renewal we keep only a reference that lets Paystack charge your card again, plus the card type and last four digits so you can recognise it. Removing your card deletes the reference and tells Paystack to forget it.</li><li><b>Messages:</b> in-app notifications, and the emails we send you about your account and payments.</li></ul>
<h2>Why we use it</h2><p>To run your account and outlet, take and record payments, send receipts and reminders, keep the service secure, and answer your questions. We do not sell your data and we do not run advertising on it.</p>
<h2>Who helps us run Mediary</h2><p>We use trusted providers who handle data only on our behalf: Supabase (database and sign-in), Vercel (hosting), Cloudflare (photo, video and file storage), Paystack (payments) and Resend (email). Some of them process data outside Nigeria; we use providers that protect it appropriately.</p>
<h2>Visits to our public pages</h2><p>We count visits to our home, pricing and partner pages and to the sign-up form, to see how many people find us. The count is a number per day: it uses no cookies and stores no address, device or personal details. If your browser sends a "Do Not Track" signal, we do not count the visit.</p>
<h2>Your stories are public once published</h2><p>Stories you publish appear on your outlet's public page and can be seen and shared by anyone.</p>
<h2>Your rights</h2><p>You can see and download a copy of your data from your profile, correct it, and ask us to delete your account. Deleting an account removes your sign-in, memberships, subscription record and notifications. Payment records are kept, without your account link, because we must keep financial records. You can also complain to the Nigeria Data Protection Commission.</p>
<h2>How long we keep it</h2><p>Account data stays while your account exists. Financial records are kept as long as the law requires.</p>
<h2>Security</h2><p>Access is controlled by sign-in and by rules in the database itself, so one account cannot read another's private data. No service is perfectly secure; if something affecting you goes wrong we will tell you.</p>
<h2>Contact</h2><p>${contact(c)}</p>`, c);
}

function refunds(env) {
  const c = co(env);
  return layout('Refund Policy', 'When and how Mediary refunds payments.', `<h1>Refund Policy</h1>${updated()}${draftBanner(c)}
<ul><li><b>First payment:</b> you can ask for a full refund within 7 days of your first payment for a plan, if you have not been happy with it.</li><li><b>Renewals:</b> are not refundable once the new period has started, but you can cancel any time so you are not asked to renew.</li><li><b>Mistakes:</b> if you were charged twice, or charged an amount that is not the plan's price, we will refund the difference in full.</li><li><b>How:</b> write to ${contact(c)} with your receipt number (it looks like MED-000123). Refunds go back through Paystack to the way you paid, and your bank may take several working days to show it.</li><li><b>After a refund:</b> your plan returns to Free limits. Your content is not deleted.</li></ul>
<p class="mut">Mediary charges your card automatically only if you chose automatic renewal, and you can switch it off or remove your card on the Plan page at any time. If you are charged automatically after switching it off, or by mistake, we will refund it in full.</p>`, c);
}

function help(env, app) {
  const c = co(env), all = [
    ['I paid but my plan did not change.', 'Wait a minute and refresh the Plan page: payment is confirmed with Paystack before your plan changes, which can take a moment. If it still has not changed, contact us with your payment reference or receipt number and we will check it straight away. Your money is safe.'],
    ['Will you charge my card every month?', 'Only if you tick "Renew automatically" when you pay by card. It is off by default. We email you 3 days before each charge, and you can turn it off or remove your card any time on the Plan page. Otherwise you renew by hand and we send a reminder before your plan ends.'],
    ['How does upgrading work when I have already paid?', 'The paid time you have not used on your current plan is taken off the price of the new one, and the new period starts the day you pay. You see the exact amount before you pay.'],
    ['What happens if my plan ends?', 'You have 7 days to renew. After that, Free limits apply. Your outlets, stories and files are never deleted.'],
    ['How do I pay by bank transfer?', 'Pick a plan and choose bank transfer on the Paystack page. If you cannot use that, contact us and we will help.'],
    ['How do I add a contributor?', 'Open your outlet, go to Team, and invite them by email. The number of contributors depends on your plan.'],
    ['I did not get an email.', 'Check your spam folder, and look under Notifications in the app: everything we email you is also shown there.'],
    ['How do I get a copy of my data or delete my account?', 'Open your Profile: there is a "Your data" section with both. If you own an outlet, contact us first so it is handed over safely.']];
  const faq = app ? all.filter(([q]) => !/paid|pay|charge|card|upgrad|plan ends/i.test(q)) : all;
  return layout('Help', 'Answers and how to reach Mediary support.', `<h1>Help and support</h1><p>Contact us: ${contact(c)}</p>${c.hours ? `<p class="mut">${esc(c.hours)}</p>` : ''}<p class="mut">Please include your account email and, for payments, your receipt number or payment reference.</p><h2>Common questions</h2>
${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}`, c);
}

/* the Founding Media Partners invitation (1.15.0). Every word comes from the Owner Console settings; nothing here is invented. */
function partners(f, env) {
  const c = co(env);
  if (!f || !f.enabled) return layout('Founding Media Partners', 'Mediary Founding Media Partners programme.', '<h1>Founding Media Partners</h1><p class="mut">There is no open programme right now. Please check back soon.</p>', c, { track: 'partners' });
  const lines = t => String(t || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
  const pad = n => String(n).padStart(2, '0');
  const reward = !f.ref_enabled ? '' : '<li>Earn ' + (f.ref_type === 'percent' ? esc(f.ref_amount) + '% off your next payment' : esc(naira(f.ref_amount)) + ' credit') + ' for every outlet you refer that pays</li>';
  const cta = f.open ? `<a class="btn" href="/app?partner=1#founding">${esc(f.cta)}</a>` : `<p><b>${esc(f.status === 'closed' || f.full ? f.full_message : 'Applications are not open right now.')}</b></p>`;
  const body = `<h1>${esc(f.headline)}</h1><p class="mut">${esc(f.body)}</p>
<div class="card" style="margin:20px 0"><div class="mut" style="font-size:14px">Founding Partners</div><div class="price" style="margin:2px 0">${pad(f.enrolled)}/${pad(f.target)}</div><div class="mut">${f.remaining > 0 ? esc(f.remaining) + (f.remaining === 1 ? ' place' : ' places') + ' left' : 'All places are taken'}</div></div>
${f.announcement ? `<div class="draft" style="background:#efeafe;border-color:#cfc3fb">${esc(f.announcement)}</div>` : ''}
<h2>What you get</h2><ul><li>${esc(f.discount_pct)}% off your subscription for ${esc(f.discount_months)} months</li><li>Priority onboarding</li><li>A direct feedback channel to the Mediary team</li><li>Founding Partner recognition</li><li>A say in what we build next</li>${reward}</ul>
<h2>Who can apply</h2><ul>${lines(f.requirements).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
${f.deadline ? `<p class="mut">Applications close on ${esc(new Date(f.deadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }))}.</p>` : ''}
<p style="margin:22px 0">${cta}</p>
<details><summary>Programme terms</summary>${lines(f.terms).map(x => `<p>${esc(x)}</p>`).join('')}</details>`;
  return layout(f.name || 'Founding Media Partners', 'Become one of Mediary\'s first media partners.', body, c, { track: 'partners' });
}

/* The front door (1.20.0): what Mediary is, who it is for, and where to start. Only features that exist today are described. */
function landing(env) {
  const c = co(env), title = 'Mediary: Manage. Create. Publish.', desc = 'The newsroom and graphics platform for student media and small newsrooms in Nigeria. Manage stories, design share graphics and publish your own news site. Priced in naira.';
  const css = `<style>.hero{padding:44px 0 26px;text-align:center}.hero h1{font-size:clamp(30px,6vw,48px);line-height:1.1;margin:0 0 14px}.hero p{font-size:19px;color:var(--mut);max-width:620px;margin:0 auto 24px}.hero .btn{padding:14px 26px;font-size:17px}.hero .btn.alt{background:#fff;color:var(--v);border:1px solid var(--v);margin-left:8px}
.kick{letter-spacing:3px;font-size:13px;color:var(--mut);font-weight:700;margin:0 0 14px}.three{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px;margin:26px 0}.three .card h2{margin:0 0 6px;font-size:22px}.three ul{padding-left:18px;margin:8px 0 0;font-size:15.5px}.three li{padding:2px 0}
.steps{counter-reset:s;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;list-style:none;padding:0;margin:18px 0}.steps li{counter-increment:s;background:#fff;border:1px solid var(--line);border-radius:10px;padding:18px}.steps li:before{content:counter(s);display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:var(--v);color:#fff;font-weight:700;margin-bottom:8px}
.band{background:#efeafe;border-radius:12px;padding:26px;text-align:center;margin:34px 0}.band h2{margin-top:0}.sec{max-width:1040px}</style>`;
  const body = `${css}<section class="hero"><p class="kick">MANAGE. CREATE. PUBLISH.</p><h1>Run your newsroom, design your graphics, publish your own news site.</h1>
<p>Mediary is built for student media and small newsrooms in Nigeria. One place for your stories, your team, your share graphics and your public website, priced in naira.</p>
<a class="btn" href="/app">Start free</a><a class="btn alt" href="/pricing">See pricing</a></section>
<div class="three"><div class="card"><h2>Manage</h2><p class="mut">Keep every story moving.</p><ul><li>Draft, review, approve and publish workflow</li><li>Assignments and a publishing schedule</li><li>Schedule an approved story to go live by itself</li><li>Owner, editor and contributor roles</li></ul></div>
<div class="card"><h2>Create</h2><p class="mut">Graphics that look like your outlet.</p><ul><li>News graphics from ready-made templates</li><li>Your colours, logo and fonts, set once</li><li>The Frontpage and Morning Pulse bulletins</li><li>Download and share in one click</li></ul></div>
<div class="card"><h2>Publish</h2><p class="mut">Your own newsroom website.</p><ul><li>A public page for your outlet, with sections</li><li>Search-friendly story pages and a sitemap</li><li>Readers see only what you publish</li><li>Your files stay yours, and are never auto-deleted</li></ul></div></div>
<h2>How it works</h2><ol class="steps"><li><b>Create your outlet</b><br><span class="mut">Sign up, name your newsroom and set your brand.</span></li><li><b>Write and design</b><br><span class="mut">Add stories, invite your team, make graphics from your stories.</span></li><li><b>Publish</b><br><span class="mut">Approve, publish or schedule. Your public page updates.</span></li></ol>
<div class="band"><h2>Start free. Upgrade when you grow.</h2><p>Paid plans are priced in naira and paid securely with Paystack by card or bank transfer. We email you before any renewal and you can switch auto-renew off any time.</p><a class="btn" href="/pricing">See plans and prices</a> <a class="btn alt" style="background:#fff;color:var(--v);border:1px solid var(--v)" href="/partners">Founding Media Partners</a></div>
<h2>Questions</h2><details><summary>Who is Mediary for?</summary><p>Student publications, campus radio and TV news teams, and small newsrooms that want one tool for stories, graphics and a public website.</p></details>
<details><summary>Is there a free plan?</summary><p>Yes. Free has limits, and your work is never deleted if you stay on it. See the pricing page for what each plan includes.</p></details>
<details><summary>Do I need my own domain?</summary><p>No. Your newsroom gets a Mediary address you can share straight away.</p></details>
<details><summary>How do I get help?</summary><p>Open the Help page, or contact us: ${contact(c)}</p></details>`;
  const ld = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Mediary', url: c.base || undefined, logo: c.base ? c.base + '/assets/mediary-symbol.svg' : undefined, description: desc }).replace(/</g, '\\u003c')}</script>`;
  return layout('Mediary', desc, body, c, { wide: true, path: '/', head: ld, track: 'landing' }).replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
}

// sitemap.xml and robots.txt for the platform pages (1.20.0)
function sitemap(env, host) {
  const c = co(env), u = ['/', '/pricing', '/partners', '/help', '/terms', '/privacy', '/refunds'];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${u.map(x => `<url><loc>${esc((c.base || host || '') + x)}</loc></url>`).join('\n')}\n</urlset>\n`;
}
function robots(env, host) {
  const c = co(env), base = c.base || host || '';
  return `User-agent: *\nAllow: /\nDisallow: /app\nDisallow: /api/\n` + (base ? `\nSitemap: ${base}/sitemap.xml\n` : '');
}

/* Account deletion page (1.33.0): Google Play asks for a web address where a person can ask for this without installing the app. */
function deleteAccount(env) {
  const c = co(env);
  return layout('Delete your account', 'How to delete your Mediary account and what happens to your data.', `<h1>Delete your Mediary account</h1>
<h2>In Mediary</h2><ol><li>Sign in at <a href="/app">the app</a>.</li><li>Open <b>My Profile</b>. Under <b>Your data</b> you can download a copy first.</li><li>Press <b>Delete my account</b> and type DELETE.</li></ol>
<h2>If you own an outlet, or cannot sign in</h2><p>Write from your account email to ${contact(c)} and ask us to delete your account. We hand over or remove the outlet first.</p>
<h2>What is removed</h2><p>Your sign-in, profile and membership of outlets are removed. Stories and graphics that belong to an outlet stay with that outlet. Payment records we must keep by law are kept. See the <a href="/privacy">Privacy Policy</a>.</p>`, c, { path: '/help/delete-account' });
}
/* The same public pages opened from inside the Google Play app: no pricing menu and no way to a page that sells. */
function inApp(html) {
  return html.replace(/<a [^>]*href="\/(pricing|partners|refunds)"[^>]*>[^<]*<\/a>/g, '')
    .replace(/href="\/(terms|privacy|help|help\/delete-account)"/g, 'href="/$1?app=1"')
    .replace(/href="\/"/g, 'href="/app"');
}

module.exports = { deleteAccount, inApp, landing, sitemap, robots, partners, pricing, terms, privacy, refunds, help, naira, esc, co };
