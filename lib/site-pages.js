'use strict';
/* Public platform pages (1.13.0): pricing, terms, privacy, refunds, help. Plain HTML with no scripts, cached at the edge.
   Company details and support contacts come from Vercel settings (COMPANY_LEGAL_NAME, COMPANY_ADDRESS, SUPPORT_EMAIL, SUPPORT_WHATSAPP).
   The legal pages are a DRAFT written to match how Mediary actually behaves; a "draft" banner shows on them until LEGAL_REVIEWED=yes is set, which you do only after a Nigerian lawyer has read them. */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const naira = kobo => '₦' + (Math.round(kobo) / 100).toLocaleString('en-NG');
const LIM = [['max_owned_outlets', 'Outlets you own'], ['max_contributors', 'Contributors per outlet'], ['max_stories_month', 'Stories per month'], ['max_exports_month', 'Graphic exports per month'], ['max_editions_month', 'Frontpage editions per month'], ['storage_mb', 'Storage per outlet']];
const FEAT = [['assignments', 'Assignments'], ['collaboration', 'Collaboration (Editor role)']];
const PATHS = { pricing: '/pricing', partners: '/partners', terms: '/terms', privacy: '/privacy', refunds: '/refunds', help: '/help' };

function co(env) {
  const e = env || process.env, mail = (e.SUPPORT_EMAIL || '').trim(), wa = (e.SUPPORT_WHATSAPP || '').replace(/[^\d]/g, '');
  return { name: (e.COMPANY_LEGAL_NAME || 'Mediary').trim(), address: (e.COMPANY_ADDRESS || '').trim(), mail, wa, reviewed: /^(yes|true|1)$/i.test(String(e.LEGAL_REVIEWED || '')) };
}
const contact = c => (c.mail ? `<a href="mailto:${esc(c.mail)}">${esc(c.mail)}</a>` : '') + (c.mail && c.wa ? ' or ' : '') + (c.wa ? `WhatsApp <a href="https://wa.me/${esc(c.wa)}">+${esc(c.wa)}</a>` : '') || 'the support contact shown on the Help page';

function layout(title, desc, body, c, opts) {
  const links = Object.keys(PATHS).map(k => `<a href="${PATHS[k]}">${k[0].toUpperCase() + k.slice(1)}</a>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — Mediary</title><meta name="description" content="${esc(desc)}"><link rel="icon" href="/assets/mediary-symbol.svg">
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
<main>${body}</main><footer><p>${links.replace(/<a /g, '<a ')}</p><p>${esc(c.name)}${c.address ? ' · ' + esc(c.address) : ''}</p></footer></body></html>`;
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
  return layout('Pricing', 'Mediary plans and prices for newsrooms, in naira.', body, c, { wide: true });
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
<h2>What we hold</h2><ul><li><b>Account:</b> your name, email address and role in each outlet.</li><li><b>Your work:</b> stories, graphics, photos, assignments and settings you create.</li><li><b>Payments:</b> the plan, amount, date, reference and receipt number. Card details are handled by Paystack; we never see or store your card number. If you choose automatic renewal we keep only a reference that lets Paystack charge your card again, plus the card type and last four digits so you can recognise it. Removing your card deletes the reference and tells Paystack to forget it.</li><li><b>Messages:</b> in-app notifications, and the emails we send you about your account and payments.</li></ul>
<h2>Why we use it</h2><p>To run your account and outlet, take and record payments, send receipts and reminders, keep the service secure, and answer your questions. We do not sell your data and we do not run advertising on it.</p>
<h2>Who helps us run Mediary</h2><p>We use trusted providers who handle data only on our behalf: Supabase (database and sign-in), Vercel (hosting), Cloudflare (photo and file storage), Paystack (payments) and Resend (email). Some of them process data outside Nigeria; we use providers that protect it appropriately.</p>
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

function help(env) {
  const c = co(env), faq = [
    ['I paid but my plan did not change.', 'Wait a minute and refresh the Plan page: payment is confirmed with Paystack before your plan changes, which can take a moment. If it still has not changed, contact us with your payment reference or receipt number and we will check it straight away. Your money is safe.'],
    ['Will you charge my card every month?', 'Only if you tick "Renew automatically" when you pay by card. It is off by default. We email you 3 days before each charge, and you can turn it off or remove your card any time on the Plan page. Otherwise you renew by hand and we send a reminder before your plan ends.'],
    ['How does upgrading work when I have already paid?', 'The paid time you have not used on your current plan is taken off the price of the new one, and the new period starts the day you pay. You see the exact amount before you pay.'],
    ['What happens if my plan ends?', 'You have 7 days to renew. After that, Free limits apply. Your outlets, stories and files are never deleted.'],
    ['How do I pay by bank transfer?', 'Pick a plan and choose bank transfer on the Paystack page. If you cannot use that, contact us and we will help.'],
    ['How do I add a contributor?', 'Open your outlet, go to Team, and invite them by email. The number of contributors depends on your plan.'],
    ['I did not get an email.', 'Check your spam folder, and look under Notifications in the app: everything we email you is also shown there.'],
    ['How do I get a copy of my data or delete my account?', 'Open your Profile: there is a "Your data" section with both. If you own an outlet, contact us first so it is handed over safely.']];
  return layout('Help', 'Answers and how to reach Mediary support.', `<h1>Help and support</h1><p>Contact us: ${contact(c)}</p><p class="mut">Please include your account email and, for payments, your receipt number or payment reference.</p><h2>Common questions</h2>
${faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}`, c);
}

/* the Founding Media Partners invitation (1.15.0). Every word comes from the Owner Console settings; nothing here is invented. */
function partners(f, env) {
  const c = co(env);
  if (!f || !f.enabled) return layout('Founding Media Partners', 'Mediary Founding Media Partners programme.', '<h1>Founding Media Partners</h1><p class="mut">There is no open programme right now. Please check back soon.</p>', c);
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
  return layout(f.name || 'Founding Media Partners', 'Become one of Mediary\'s first media partners.', body, c);
}
module.exports = { partners, pricing, terms, privacy, refunds, help, naira, esc, co };
