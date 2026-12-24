/* ---------- Founding Media Partners + the shared footer (v1.15.0) ----------
   The browser only asks and shows. The database decides who is a partner, what each payment costs and when a reward is earned (migrate-1.14-to-1.15.sql).
   Before that update the calls answer 404 and everything here quietly stays hidden. */
const FB_CATS = { feature: 'Feature request', bug: 'Bug report', usability: 'Usability complaint', suggestion: 'Suggestion', idea: 'Idea' };
const FB_STATUS = { new: 'New', review: 'Under review', planned: 'Planned', progress: 'In progress', resolved: 'Resolved', declined: 'Declined' };
const FP_STATE = { active: 'Discount running', waiting: 'Starts with your next payment', upcoming: 'Starts soon', ended: 'Discount ended', paused: 'Paused', revoked: 'Ended' };
const fpDay = iso => iso ? new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }) : '—';
const fpPad = n => String(n).padStart(2, '0');
const fpLocal = iso => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); };
const fpIso = v => v ? new Date(v).toISOString() : '';

const Founding = {
  pub: null, my: null, attr: null, off: false,
  async anon(fn, args) { return httpJson(CLOUD.url + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) }, null); },

  /* referral links: remember ?ref=CODE until the person has an account, then tell the database once */
  captureRef() { try { const c = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase(); if (/^[A-Z0-9]{4,20}$/.test(c)) localStorage.setItem('mediary_ref', JSON.stringify({ code: c, at: Date.now() })); } catch (e) { } },
  pendingRef() { try { const v = JSON.parse(localStorage.getItem('mediary_ref') || 'null'); if (v && v.code && Date.now() - v.at < 14 * 86400000) return v.code; } catch (e) { } return null; },
  async attachRef() {
    const c = this.pendingRef(); if (!c || !Cloud.enabled() || !Auth.session) return;
    try { await Rest.rpc('referral_attach', { code: c }); } catch (e) { if (e.status === 404 || isNetErr(e)) return; }
    try { localStorage.removeItem('mediary_ref'); } catch (e) { }
  },

  async load() {
    if (!Cloud.enabled()) return;
    try { this.pub = await this.anon('founding_public'); } catch (e) { this.pub = null; if (e.status === 404) this.off = true; }
    if (Auth.session && !this.off) { try { this.my = await Rest.rpc('founding_my', {}); } catch (e) { this.my = null; } }
  },
  /* the nav item shows for outlet owners when the programme is open to see, or they already took part */
  showNav() { if (ANDROID_APP || this.off || !Cloud.enabled() || !Auth.session || Perm.isContributor() || (Org.current && Org.current.platform)) return false; return !!((this.pub && this.pub.enabled) || (this.my && (this.my.enrolment || this.my.application))); },
  isPartner() { return !!(this.my && this.my.enrolment && this.my.enrolment.status !== 'revoked'); },

  /* the one shared footer component: text, link and on/off all come from the Owner Console */
  async loadAttr() { try { this.attr = await this.anon('app_attribution'); } catch (e) { this.attr = null; } this.paintFooter(); },
  paintFooter() {
    const f = $('#appfoot'); if (!f) return; const a = this.attr;
    if (!a || !a.enabled || !a.text) { f.replaceChildren(); return; }
    f.replaceChildren(a.url ? el('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer' }, a.text) : el('span', {}, a.text));
  },
  badge(title) { return el('span', { class: 'fbadge', title: title || 'Mediary Founding Media Partner' }, '★ ' + (title || 'Mediary Founding Media Partner')); },
  link() { const e = this.my && this.my.enrolment; return e ? location.origin + '/register?ref=' + e.code : ''; },

  /* original price → discount → discounted amount, on the Plan page */
  billingCard() {
    const n = Bill.data && Bill.data.next_charge; if (!n || !(+n.founding_kobo > 0 || +n.reward_kobo > 0)) return null;
    const row = (k, v, b) => el('tr', {}, el('td', {}, b ? el('b', {}, k) : k), el('td', { style: 'text-align:right' }, b ? el('b', {}, v) : v));
    return el('div', { class: 'card', id: 'fpbill' }, el('h3', {}, 'Founding Partner pricing'), el('table', { class: 'mtable', style: 'width:100%' }, el('tbody', {},
      row(n.plan_name + ' (' + cycleName(n.cycle) + '), original price', fmtNaira(n.list_kobo)),
      +n.price_kobo !== +n.list_kobo ? row('Promotional price', fmtNaira(n.price_kobo)) : null,
      +n.founding_kobo > 0 ? row('Founding Partner discount (' + n.founding_pct + '%)', '− ' + fmtNaira(n.founding_kobo)) : null,
      +n.reward_kobo > 0 ? row('Referral reward', '− ' + fmtNaira(n.reward_kobo)) : null,
      row('Your next payment', fmtNaira(n.net_kobo), true))),
      el('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'The plan’s listed price is never changed. The discount is taken off each payment inside your discount period. ', el('a', { href: '#founding' }, 'Founding Partner page')));
  }
};

/* ---------- the partner's page ---------- */
async function viewFounding(m) {
  m.append(pageHead('Founding Media Partners', 'Mediary’s first paying media partners: a launch discount, a direct line to the team, and rewards for introducing other outlets.'));
  const host = el('div', { id: 'fphost' }); m.append(host); host.append(el('div', { class: 'card empty' }, 'Loading…'));
  const draw = async () => {
    let d; try { d = await Rest.rpc('founding_my', {}); Founding.my = d; } catch (e) { host.replaceChildren(el('div', { class: 'card empty' }, e.status === 404 ? 'This feature needs the 1.15.0 database update.' : isNetErr(e) ? 'You are offline.' : e.message)); return; }
    await Bill.load();
    const p = d.programme, en = d.enrolment, parts = [];
    if (en && en.status !== 'revoked') parts.push(partnerCard(d, p, en), referralCard(d, p, en), feedbackCard(draw));
    else parts.push(inviteCard(d, p, draw));
    if (p.announcement) parts.push(el('div', { class: 'card', id: 'fpannounce' }, el('h3', {}, 'Programme announcement'), el('p', { style: 'margin:0;white-space:pre-wrap' }, p.announcement)));
    host.replaceChildren(...parts.filter(Boolean));
    if (en && en.status !== 'revoked') loadFeedbackList();
  };
  await draw();
}
function partnerCard(d, p, en) {
  const n = Bill.data && Bill.data.next_charge, st = en.discount_state, left = en.discount_end ? Math.max(0, Math.ceil((Date.parse(en.discount_end) - Date.now()) / 86400000)) : null;
  return el('div', { class: 'card', id: 'fpcard' },
    el('div', { class: 'row', style: 'justify-content:space-between;flex-wrap:wrap;gap:8px' }, el('div', {}, p.show_badge ? Founding.badge(p.recognition_title) : el('h3', { style: 'margin:0' }, p.recognition_title), el('p', { class: 'muted', style: 'margin:8px 0 0' }, p.recognition_message)), el('span', { class: 'chip ' + (en.status === 'active' ? 'pub' : 'draft') }, en.status === 'active' ? 'Active' : 'Paused')),
    en.status === 'suspended' ? el('div', { class: 'warnbox', style: 'margin-top:12px' }, 'Your benefits are paused' + (en.suspend_reason && en.suspend_reason !== 'lapse' ? ': ' + en.suspend_reason : en.suspend_reason === 'lapse' ? ' because your subscription is not active. Renew it and they come back automatically.' : '.')) : null,
    el('h4', { style: 'margin:16px 0 6px' }, 'Your benefits'),
    el('ul', { style: 'margin:0;padding-left:18px' }, el('li', {}, en.discount_pct + '% off your subscription for ' + en.discount_months + ' months'), el('li', {}, 'Priority onboarding'), el('li', {}, 'A direct feedback channel to the Mediary team (below)'), el('li', {}, 'Founding Partner recognition'), el('li', {}, 'A say in what we build next'), p.ref_enabled ? el('li', {}, 'Rewards for referring other outlets (below)') : null),
    el('h4', { style: 'margin:16px 0 6px' }, 'Your discount'),
    el('table', { class: 'mtable', style: 'width:100%' }, el('tbody', {},
      el('tr', {}, el('td', {}, 'Status'), el('td', { style: 'text-align:right' }, el('span', { id: 'fpstate', class: 'chip' + (st === 'active' ? ' pub' : '') }, FP_STATE[st] || st))),
      en.discount_start ? el('tr', {}, el('td', {}, 'Starts'), el('td', { style: 'text-align:right' }, fpDay(en.discount_start))) : null,
      en.discount_end ? el('tr', {}, el('td', {}, 'Ends'), el('td', { style: 'text-align:right' }, fpDay(en.discount_end) + (st === 'active' && left != null ? ' (' + left + ' day' + (left === 1 ? '' : 's') + ' left)' : ''))) : null)),
    st === 'ended' ? el('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Your discount period has ended. You stay a Founding Media Partner, and your referral link keeps working.') : null,
    n && (+n.founding_kobo > 0) ? el('p', { class: 'small', style: 'margin:10px 0 0' }, 'Your next payment: ', el('b', {}, fmtNaira(n.net_kobo)), ' instead of ', el('s', {}, fmtNaira(n.list_kobo)), '. ', el('a', { href: '#plan' }, 'See the breakdown')) : null);
}
function referralCard(d, p, en) {
  const r = d.referrals; if (!r || !p.ref_enabled) return null;
  const link = Founding.link(), reward = p.ref_type === 'percent' ? p.ref_amount + '% off your next payment' : fmtNaira(p.ref_amount) + ' credit';
  const tile = (n, l, id) => el('div', { class: 'stat card', style: 'padding:12px 14px' }, el('div', { class: 'n', id, style: 'font-size:30px' }, n), el('div', { class: 'l' }, l));
  const avail = r.available_count ? (+r.available_percent ? r.available_percent + '% off' : '') + (+r.available_credit_kobo ? (+r.available_percent ? ' + ' : '') + fmtNaira(r.available_credit_kobo) + ' credit' : '') : 'None yet';
  return el('div', { class: 'card', id: 'fpref' }, el('h3', {}, 'Referral centre'),
    el('p', { class: 'muted', style: 'margin-top:0' }, 'Share your link. When an outlet you refer signs up and makes a verified payment, you earn ' + reward + '. Signing up alone does not count.'),
    r.enabled ? el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, el('div', { style: 'flex:1;min-width:220px' }, el('input', { id: 'fplink', readonly: true, value: link, onfocus: e => e.target.select() })),
      el('button', { class: 'btn', id: 'fpcopy', onclick: async e => { try { await navigator.clipboard.writeText(link); } catch (x) { $('#fplink').select(); document.execCommand && document.execCommand('copy'); } e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy link'; }, 1600); } }, 'Copy link'))
      : el('div', { class: 'warnbox' }, 'Your referral link is paused while your benefits are paused.'),
    el('div', { class: 'grid4', style: 'grid-template-columns:repeat(auto-fit,minmax(120px,1fr));margin:14px 0' }, tile(r.total, 'Referrals', 'fpr-total'), tile(r.successful, 'Successful', 'fpr-ok'), tile(r.pending, 'Waiting for a payment', 'fpr-pend'), tile(r.rewards_earned, 'Rewards earned', 'fpr-earned'), tile(r.rewards_used, 'Rewards used', 'fpr-used')),
    el('p', { class: 'small', style: 'margin:0 0 10px' }, 'Available now: ', el('b', { id: 'fpr-avail' }, avail), ' · applied automatically to your next payment.'),
    r.list.length ? el('table', {}, el('thead', {}, el('tr', {}, ['Who', 'Signed up', 'Status'].map(h => el('th', {}, h)))), el('tbody', {}, r.list.map(x => el('tr', {}, el('td', {}, x.who), el('td', {}, fpDay(x.created_at)), el('td', {}, el('span', { class: 'chip' + (x.status === 'qualified' ? ' pub' : '') }, { pending: 'Waiting for a payment', qualified: 'Paid', rejected: 'Not counted', expired: 'Expired' }[x.status] || x.status), x.reason ? el('span', { class: 'muted small' }, ' ' + x.reason) : null))))) : el('div', { class: 'muted small' }, 'No referrals yet.'));
}
function feedbackCard(redraw) {
  const cat = el('select', { id: 'fbcat' }, Object.entries(FB_CATS).map(([k, v]) => el('option', { value: k }, v))), subj = el('input', { id: 'fbsubj', maxlength: 140, placeholder: 'A short title' }), desc = el('textarea', { id: 'fbdesc', maxlength: 4000, placeholder: 'What happened, or what would help?' }), msg = el('div', { class: 'small' });
  const send = el('button', { class: 'btn pri', id: 'fbsend', onclick: async () => { msg.textContent = ''; send.disabled = true; try { await Rest.rpc('founding_feedback_submit', { category: cat.value, subject: subj.value, description: desc.value }); subj.value = ''; desc.value = ''; toast('Sent to the Mediary team', 's'); loadFeedbackList(); } catch (e) { msg.style.color = '#ff9aa3'; msg.textContent = e.message; } finally { send.disabled = false; } } }, 'Send to Mediary');
  return el('div', { class: 'card', id: 'fpfeed' }, el('h3', {}, 'Feedback centre'), el('p', { class: 'muted', style: 'margin-top:0' }, 'Tell us what to build, fix or improve. The Mediary team reads every message and replies here.'),
    el('div', { class: 'cols2' }, field('Type', cat), field('Subject', subj)), field('Details', desc), el('div', { class: 'row', style: 'gap:10px;align-items:center' }, send, msg), el('h4', { style: 'margin:18px 0 8px' }, 'Your messages'), el('div', { id: 'fblist' }, el('div', { class: 'muted small' }, 'Loading…')));
}
async function loadFeedbackList() {
  const box = $('#fblist'); if (!box) return;
  try {
    const L = await Rest.rpc('founding_my_feedback', {});
    box.replaceChildren(...(L.length ? L.map(f => el('div', { class: 'fbitem' }, el('div', { class: 'row', style: 'justify-content:space-between;gap:8px;flex-wrap:wrap' }, el('b', {}, f.subject), el('span', { class: 'chip fbstatus' + (f.status === 'resolved' ? ' pub' : '') }, FB_STATUS[f.status] || f.status)),
      el('div', { class: 'muted small' }, FB_CATS[f.category] + ' · ' + fpDay(f.created_at)), el('p', { style: 'margin:6px 0;white-space:pre-wrap' }, f.description),
      ...f.replies.map(r => el('div', { class: 'fbreply' }, el('b', { class: 'small' }, 'Mediary team · ' + fpDay(r.created_at)), el('div', { style: 'white-space:pre-wrap' }, r.body))))) : [el('div', { class: 'muted small' }, 'Nothing yet.')]));
  } catch (e) { box.replaceChildren(el('div', { class: 'muted small' }, isNetErr(e) ? 'You are offline.' : e.message)); }
}
function inviteCard(d, p, redraw) {
  const ap = d.application, el_ = d.eligible, pad = fpPad;
  const reward = !p.ref_enabled ? null : el('li', {}, 'Earn ' + (p.ref_type === 'percent' ? p.ref_amount + '% off your next payment' : fmtNaira(p.ref_amount) + ' credit') + ' for every outlet you refer that pays');
  let cta;
  if (ap && ap.status === 'pending') cta = el('div', { class: 'okbox', id: 'fpapplied' }, 'Your application for ' + ap.org_name + ' is waiting for review (sent ' + fpDay(ap.created_at) + '). Applying does not change your plan or price until you are approved.');
  else if (p.open) cta = el('div', {}, ap && ap.status === 'rejected' ? el('div', { class: 'warnbox', style: 'margin-bottom:10px' }, 'Your last application was not approved' + (ap.decision_note ? ': ' + ap.decision_note : '.')) : null,
    !el_.ok ? el('div', { class: 'warnbox', style: 'margin-bottom:10px' }, el_.reason + '. ', el('a', { href: '#plan' }, 'Choose a plan')) : null,
    el('button', { class: 'btn pri', id: 'fpapply', disabled: !el_.ok || !(d.my_orgs || []).length, onclick: () => applyDialog(d, p, redraw) }, p.cta));
  else cta = el('div', { class: 'warnbox', id: 'fpfull' }, p.full || p.status === 'closed' ? p.full_message : 'Applications are not open right now.');
  return el('div', { class: 'card', id: 'fpinvite' }, el('h3', { style: 'margin:0 0 4px' }, p.headline),
    el('p', { class: 'muted' }, p.body),
    el('div', { class: 'row', style: 'gap:14px;align-items:center;margin:8px 0 14px' }, el('div', { class: 'stat card', style: 'padding:10px 16px' }, el('div', { class: 'n', id: 'fpcounter' }, pad(p.enrolled) + '/' + pad(p.target)), el('div', { class: 'l' }, 'Founding Partners')), el('span', { class: 'muted' }, p.remaining > 0 ? p.remaining + (p.remaining === 1 ? ' place left' : ' places left') : 'All places are taken')),
    el('h4', { style: 'margin:0 0 6px' }, 'What you get'),
    el('ul', { style: 'margin:0 0 12px;padding-left:18px' }, el('li', {}, p.discount_pct + '% off your subscription for ' + p.discount_months + ' months'), el('li', {}, 'Priority onboarding'), el('li', {}, 'A direct feedback channel to the Mediary team'), el('li', {}, 'Founding Partner recognition'), el('li', {}, 'A say in what we build next'), reward),
    el('h4', { style: 'margin:0 0 6px' }, 'Who can apply'), el('ul', { style: 'margin:0 0 12px;padding-left:18px' }, String(p.requirements || '').split(/\n+/).filter(Boolean).map(x => el('li', {}, x))),
    p.deadline ? el('p', { class: 'muted small' }, 'Applications close on ' + fpDay(p.deadline) + '.') : null,
    el('details', { style: 'margin:0 0 14px' }, el('summary', { style: 'cursor:pointer' }, 'Programme terms'), el('div', { class: 'small muted', style: 'margin-top:8px' }, String(p.terms || '').split(/\n+/).filter(Boolean).map(x => el('p', { style: 'margin:0 0 6px' }, x)))),
    cta);
}
function applyDialog(d, p, redraw) {
  const ov = el('div', { class: 'modal-ov' }), msg = el('div', { class: 'small', style: 'margin-top:8px;color:#ff9aa3' });
  const org = el('select', { id: 'fpa-org' }, d.my_orgs.map(o => el('option', { value: o.id }, o.name))), nm = el('input', { id: 'fpa-name', value: (Auth.session.profile && Auth.session.profile.display_name) || '' }), ph = el('input', { id: 'fpa-phone', placeholder: '+234…' }), tx = el('textarea', { id: 'fpa-msg', placeholder: 'Tell us about your newsroom (optional)' }), ck = el('input', { type: 'checkbox', id: 'fpa-terms' });
  const go = el('button', { class: 'btn pri', id: 'fpa-go', onclick: async () => { go.disabled = true; msg.textContent = ''; try { await Rest.rpc('founding_apply', { org: org.value, contact_name: nm.value, contact_phone: ph.value, message: tx.value, accept_terms: ck.checked }); ov.remove(); toast('Application sent', 's'); redraw(); } catch (e) { msg.textContent = e.message; go.disabled = false; } } }, 'Send application');
  ov.append(el('div', { class: 'modal', style: 'max-width:520px' }, el('h3', {}, p.headline), field('Outlet', org), field('Contact name', nm), field('Phone', ph), field('About your newsroom', tx),
    el('label', { class: 'small', style: 'display:flex;gap:8px;align-items:flex-start;margin:6px 0' }, ck, el('span', {}, 'I have read and accept the programme terms. I understand that applying does not grant any benefit until Mediary approves it.')), msg,
    el('div', { class: 'row end', style: 'margin-top:12px' }, el('button', { class: 'btn', onclick: () => ov.remove() }, 'Cancel'), go)));
  document.body.append(ov);
}

/* ---------- Owner Console: Founding Media Partners ---------- */
async function conFounding(host, args, fail) {
  const sub = args[0] || 'partners', subs = [['partners', 'Partners'], ['feedback', 'Feedback'], ['analytics', 'Analytics'], ['settings', 'Settings']];
  const nav = el('div', { class: 'seg', style: 'margin-bottom:14px' }, subs.map(([id, l]) => el('a', { class: 'segb' + (sub === id ? ' on' : ''), href: '#console/founding/' + id }, l)));
  const box = el('div'); host.replaceChildren(nav, box);
  const f = ({ partners: conFpPartners, feedback: conFpFeedback, analytics: conFpAnalytics, settings: conFpSettings }[sub] || conFpPartners);
  try { await f(box); } catch (e) { fail(e); }
}
const fpAct = async (fn, args, ok) => { try { await Rest.rpc(fn, args); toast(ok || 'Done', 's'); route(); } catch (e) { toast(e.message, 'e'); } };

async function conFpPartners(box) {
  const [rows, ov] = await Promise.all([Rest.rpc('founding_admin_partners', {}), Rest.rpc('founding_admin_overview', {})]), s = ov.stats;
  const q = el('input', { id: 'fpq', placeholder: 'Search outlet or email' }), tb = el('tbody'), pg = Pager.make('con-partners', 25);
  const chip = x => el('span', { class: 'chip' + (x === 'active' ? ' pub' : x === 'pending' ? ' mp' : '') }, { pending: 'Pending', active: 'Active', suspended: 'Suspended', revoked: 'Revoked', rejected: 'Rejected', withdrawn: 'Withdrawn' }[x] || x);
  const paint = () => {
    const t = q.value.toLowerCase(), L = pg.apply(rows.filter(r => !t || (r.org_name + ' ' + (r.email || '') + ' ' + (r.contact_name || '')).toLowerCase().includes(t)), paint, t);
    tb.replaceChildren(...(L.length ? L.map(r => el('tr', { 'data-org': r.org_name },
      el('td', {}, el('div', { class: 'row', style: 'gap:8px;align-items:center;flex-wrap:nowrap' }, r.logo ? el('img', { src: r.logo, alt: '', style: 'width:28px;height:28px;object-fit:contain;border-radius:6px;background:#fff' }) : el('span', { class: 'fpini' }, (r.org_name || '?')[0].toUpperCase()), el('b', {}, r.org_name))),
      el('td', {}, r.contact_name || '—', el('div', { class: 'muted small' }, r.email || '')), el('td', {}, r.plan || '—', el('div', { class: 'muted small' }, r.sub_status || '')),
      el('td', {}, fpDay(r.applied_at)), el('td', {}, fpDay(r.approved_at)), el('td', {}, chip(r.founding_status), r.kind === 'enrolment' && !r.recognised ? el('div', { class: 'muted small' }, 'No recognition') : null),
      el('td', {}, r.discount_start ? fpDay(r.discount_start) + ' → ' + fpDay(r.discount_end) : '—', r.kind === 'enrolment' ? el('div', { class: 'muted small' }, FP_STATE[r.discount_state] || '') : null),
      el('td', {}, r.kind === 'enrolment' ? r.referrals + ' / ' + r.referrals_all : '—'), el('td', {}, el('span', { class: 'chip' + (r.account_status === 'active' ? ' pub' : ' draft') }, r.account_status)),
      el('td', { style: 'white-space:nowrap' }, rowActions(r)))) : [el('tr', {}, el('td', { colspan: 10, class: 'muted' }, 'No partners or applications yet.'))]));
  };
  const rowActions = r => {
    const b = (t, fn, cls) => el('button', { class: 'btn sm ' + (cls || 'ghost'), style: 'margin-left:4px', onclick: fn }, t);
    if (r.kind === 'application') return [b('View', () => conFpView(r)),
      r.founding_status === 'pending' ? b('Approve', async () => { if (await confirmDialog('Approve ' + r.org_name + '?', 'They become a Founding Partner and the discount window starts. This takes one of ' + s.target + ' places.', 'Approve')) fpAct('founding_admin_decide', { app: r.application_id, approve: true }, 'Approved'); }, 'pri') : null,
      r.founding_status === 'pending' ? b('Reject', async () => { const note = await fpPrompt('Reject ' + r.org_name, 'Reason shown to the applicant (optional)'); if (note !== null) fpAct('founding_admin_decide', { app: r.application_id, approve: false, note }, 'Rejected'); }) : null];
    return [b('View', () => conFpView(r)),
      r.founding_status === 'active' ? b('Suspend', async () => { const why = await fpPrompt('Suspend ' + r.org_name, 'Reason (optional)'); if (why !== null) fpAct('founding_admin_set_status', { enrol: r.enrolment_id, action: 'suspend', reason: why }, 'Suspended'); }) : null,
      r.founding_status === 'suspended' ? b('Reinstate', () => fpAct('founding_admin_set_status', { enrol: r.enrolment_id, action: 'reinstate' }, 'Reinstated')) : null,
      r.founding_status !== 'revoked' ? b('Revoke', async () => { if (await confirmDialog('Revoke ' + r.org_name + '?', 'They lose Founding Partner recognition, the discount and any unused rewards, and the place is freed. Their plan and content are not affected.', 'Revoke')) fpAct('founding_admin_set_status', { enrol: r.enrolment_id, action: 'revoke', reason: 'Revoked by the Mediary team' }, 'Revoked'); }, 'danger') : null,
      r.founding_status === 'revoked' ? b('Enrol again', async () => { if (await confirmDialog('Enrol ' + r.org_name + ' again?', 'The earlier discount window is kept; it is not restarted.', 'Enrol')) fpAct('founding_admin_enrol', { acct: r.account_id, org: r.org_id }, 'Enrolled'); }) : null];
  };
  q.addEventListener('input', paint); paint();
  box.replaceChildren(
    el('div', { class: 'row', style: 'justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px' }, el('div', {}, el('b', { id: 'fpcount', style: 'font-size:22px' }, 'Founding Partners: ' + fpPad(s.enrolled) + '/' + fpPad(s.target)), el('span', { class: 'muted' }, '  ' + ov.programme.status.replace(/^./, c => c.toUpperCase()) + ' · ' + s.remaining + ' place' + (s.remaining === 1 ? '' : 's') + ' left')),
      el('button', { class: 'btn pri', id: 'fpenrol', onclick: () => conFpEnrol() }, '+ Enrol an organisation')),
    el('div', { class: 'card', style: 'padding:6px 10px;overflow:auto' }, el('div', { style: 'padding:8px' }, q), el('table', { id: 'fptable' }, el('thead', {}, el('tr', {}, ['Organisation', 'Contact', 'Plan', 'Applied', 'Approved', 'Founding status', 'Discount', 'Referrals', 'Account', ''].map(h => el('th', {}, h)))), tb), pg.bar));
}
function fpPrompt(title, label) {
  return new Promise(res => { const ov = el('div', { class: 'modal-ov' }), t = el('textarea', { id: 'fpprompt' }); const done = v => { ov.remove(); res(v); };
    ov.append(el('div', { class: 'modal' }, el('h3', {}, title), field(label, t), el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: () => done(null) }, 'Cancel'), el('button', { class: 'btn pri', id: 'fpprompt-ok', onclick: () => done(t.value.trim()) }, 'Continue')))); document.body.append(ov); });
}
async function conFpEnrol() {
  let L; try { L = await Rest.rpc('founding_admin_candidates', {}); } catch (e) { toast(e.message, 'e'); return; }
  const ov = el('div', { class: 'modal-ov' }), sel = el('select', { id: 'fpe-acct' }, L.map(c => el('option', { value: c.account_id }, (c.email || c.account_id) + ' — ' + c.plan + (c.orgs.length ? ' — ' + c.orgs.map(o => o.name).join(', ') : '')))), note = el('textarea', { id: 'fpe-note' });
  ov.append(el('div', { class: 'modal', style: 'max-width:520px' }, el('h3', {}, 'Enrol an organisation'), L.length ? el('div', {}, el('p', { class: 'muted small' }, 'Only accounts with an active paid subscription are listed. The Founding Partner discount window starts as set in Settings.'), field('Account', sel), field('Internal note (optional)', note)) : el('p', { class: 'muted' }, 'No eligible organisation without a place yet. An account needs an active paid subscription.'),
    el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: () => ov.remove() }, 'Cancel'), L.length ? el('button', { class: 'btn pri', id: 'fpe-go', onclick: async () => { const c = L.find(x => x.account_id === sel.value); try { await Rest.rpc('founding_admin_enrol', { acct: sel.value, org: c.orgs[0] ? c.orgs[0].id : null, note: note.value }); ov.remove(); toast('Enrolled', 's'); route(); } catch (e) { toast(e.message, 'e'); } } }, 'Enrol') : null)));
  document.body.append(ov);
}
async function conFpView(r) {
  const ov = el('div', { class: 'modal-ov' }), body = el('div', {}, 'Loading…'); ov.append(el('div', { class: 'modal', style: 'max-width:680px;max-height:88vh;overflow:auto' }, el('div', { class: 'row', style: 'justify-content:space-between' }, el('h3', { style: 'margin:0' }, r.org_name), el('button', { class: 'btn sm', onclick: () => ov.remove() }, 'Close')), body)); document.body.append(ov);
  if (r.kind === 'application') { body.replaceChildren(el('table', { class: 'mtable', style: 'width:100%' }, el('tbody', {}, [['Contact', r.contact_name], ['Email', r.email], ['Phone', r.phone], ['Plan', (r.plan || '—') + ' (' + (r.sub_status || '—') + ')'], ['Eligible now', r.eligible && r.eligible.ok ? 'Yes' : 'No: ' + ((r.eligible || {}).reason || '')], ['Applied', fpDay(r.applied_at)], ['Message', r.message || '—'], ['Decision note', r.decision_note || '—']].map(([k, v]) => el('tr', {}, el('td', {}, k), el('td', {}, v || '—')))))); return; }
  try {
    const D = await Rest.rpc('founding_admin_partner', { enrol: r.enrolment_id }), e = D.enrolment, note = el('textarea', { id: 'fpnote', placeholder: 'Internal note (the partner never sees this)' });
    const sd = el('input', { type: 'datetime-local', id: 'fpd-start', value: fpLocal(e.discount_start) }), ed = el('input', { type: 'datetime-local', id: 'fpd-end', value: fpLocal(e.discount_end) });
    body.replaceChildren(
      el('p', { class: 'muted small' }, D.email + ' · code ' + D.code + ' · ' + (FP_STATE[r.discount_state] || '')),
      e.status !== 'revoked' ? el('div', { class: 'card', style: 'padding:12px;margin-bottom:10px' }, el('b', {}, 'Discount dates (' + e.discount_pct + '% for ' + e.discount_months + ' months)'), el('div', { class: 'cols2', style: 'margin-top:8px' }, field('Starts', sd), field('Ends', ed)),
        el('button', { class: 'btn sm', id: 'fpd-save', onclick: async () => { if (!sd.value || !ed.value) { toast('Set both dates', 'e'); return; } try { await Rest.rpc('founding_admin_set_dates', { enrol: e.id, start_at: fpIso(sd.value), end_at: fpIso(ed.value), reason: 'Edited in the Owner Console' }); ov.remove(); toast('Dates saved', 's'); route(); } catch (x) { toast(x.message, 'e'); } } }, 'Save dates')) : null,
      el('h4', {}, 'Referrals (' + D.referrals.length + ')'), D.referrals.length ? el('table', {}, el('tbody', {}, D.referrals.map(x => el('tr', {}, el('td', {}, x.who), el('td', {}, fpDay(x.created_at)), el('td', {}, x.status))))) : el('div', { class: 'muted small' }, 'None.'),
      el('h4', {}, 'Discounts applied (' + D.discounts.length + ')'), D.discounts.length ? el('table', {}, el('tbody', {}, D.discounts.map(x => el('tr', {}, el('td', {}, fpDay(x.created_at)), el('td', {}, x.kind === 'founding' ? 'Founding discount' : 'Referral reward'), el('td', {}, '− ' + fmtNaira(x.discount_kobo)))))) : el('div', { class: 'muted small' }, 'None yet.'),
      el('h4', {}, 'Internal notes'), ...D.notes.map(n => el('div', { class: 'fbreply' }, el('div', { class: 'muted small' }, (n.author || '') + ' · ' + fpDay(n.created_at)), el('div', { style: 'white-space:pre-wrap' }, n.body))), note,
      el('button', { class: 'btn sm', style: 'margin-top:6px', id: 'fpnote-add', onclick: async () => { if (!note.value.trim()) return; try { await Rest.rpc('founding_admin_add_note', { enrol: e.id, body: note.value }); ov.remove(); toast('Note added', 's'); conFpView(r); } catch (x) { toast(x.message, 'e'); } } }, 'Add note'),
      el('h4', {}, 'History'), D.history.length ? el('ul', { class: 'small', style: 'margin:0;padding-left:18px' }, D.history.map(h => el('li', {}, fpDay(h.at) + ' — ' + (h.summary || h.action)))) : el('div', { class: 'muted small' }, 'Nothing recorded.'));
  } catch (e) { body.replaceChildren(el('div', { class: 'warnbox' }, e.message)); }
}

async function conFpFeedback(box) {
  const L = await Rest.rpc('founding_admin_feedback', {}), pg = Pager.make('con-feedback', 10), st = el('select', { id: 'fbf-status' }, [['', 'All statuses']].concat(Object.entries(FB_STATUS)).map(([k, v]) => el('option', { value: k }, v))), list = el('div');
  const paint = () => list.replaceChildren(...(pg.apply(L.filter(f => !st.value || f.status === st.value), paint, st.value).map(f => {
    const sel = el('select', { class: 'fbu-status' }, Object.entries(FB_STATUS).map(([k, v]) => el('option', { value: k, selected: k === f.status }, v))), rep = el('textarea', { class: 'fbu-reply', placeholder: 'Reply (the partner sees this)' }), inn = el('textarea', { class: 'fbu-note', placeholder: 'Internal note (private)' });
    return el('div', { class: 'card fbadmin', style: 'margin-bottom:12px' }, el('div', { class: 'row', style: 'justify-content:space-between;flex-wrap:wrap;gap:8px' }, el('div', {}, el('b', {}, f.subject), el('div', { class: 'muted small' }, f.org_name + ' · ' + FB_CATS[f.category] + ' · ' + fpDay(f.created_at))), el('span', { class: 'chip' + (f.status === 'resolved' ? ' pub' : '') }, FB_STATUS[f.status])),
      el('p', { style: 'white-space:pre-wrap;margin:8px 0' }, f.description), ...f.replies.map(r => el('div', { class: 'fbreply', style: r.internal ? 'opacity:.75;border-style:dashed' : '' }, el('b', { class: 'small' }, (r.internal ? 'Internal note' : 'Reply') + ' · ' + fpDay(r.created_at)), el('div', { style: 'white-space:pre-wrap' }, r.body))),
      el('div', { class: 'cols2', style: 'margin-top:8px' }, field('Status', sel), el('div')), field('Reply to the partner', rep), field('Internal note', inn),
      el('button', { class: 'btn sm pri fbu-save', onclick: () => fpAct('founding_admin_feedback_update', { fid: f.id, new_status: sel.value, reply: rep.value || null, internal_note: inn.value || null }, 'Saved') }, 'Save'));
  }).concat(L.length ? [] : [el('div', { class: 'card empty' }, 'No feedback yet.')])));
  st.addEventListener('change', paint); paint(); box.replaceChildren(el('div', { style: 'max-width:240px;margin-bottom:12px' }, st), list, pg.bar);
}

async function conFpAnalytics(box) {
  const ov = await Rest.rpc('founding_admin_overview', {}), s = ov.stats;
  const tile = (n, l, id) => el('div', { class: 'card stat' }, el('div', { class: 'n', id }, n), el('div', { class: 'l' }, l));
  const bars = (title, items, id) => { const mx = Math.max(1, ...items.map(i => i[1])); return el('div', { class: 'card', id }, el('h3', {}, title), ...items.map(([l, v]) => el('div', { class: 'fpbar' }, el('span', { class: 'fpbl' }, l), el('span', { class: 'fpbt' }, el('i', { style: 'width:' + Math.round(v / mx * 100) + '%' })), el('b', {}, v)))); };
  box.replaceChildren(
    el('div', { class: 'grid4', style: 'grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-bottom:14px' }, tile(s.target, 'Target', 'fa-target'), tile(s.enrolled, 'Enrolled', 'fa-enrolled'), tile(s.remaining, 'Places left', 'fa-remaining'), tile(s.applications, 'Applications', 'fa-apps'), tile(s.pending, 'Pending', 'fa-pending'), tile(s.approved, 'Approved', 'fa-approved'), tile(s.rejected, 'Rejected', 'fa-rejected'),
      tile(s.discounts_active, 'Active discounts', 'fa-dactive'), tile(s.discounts_expired, 'Expired discounts', 'fa-dexpired'), tile(s.referrals_successful, 'Successful referrals', 'fa-refok'), tile(s.rewards_issued, 'Rewards issued', 'fa-rewards'), tile(fmtNaira(s.discount_given_kobo), 'Discount given', 'fa-given')),
    el('div', { class: 'cols2' }, bars('Places filled', [['Enrolled', s.enrolled], ['Left', s.remaining]], 'fa-bars-slots'), bars('Applications', [['Pending', s.pending], ['Approved', s.approved], ['Rejected', s.rejected]], 'fa-bars-apps'),
      bars('Referrals', [['Total', s.referrals_total], ['Paid', s.referrals_successful], ['Waiting', s.referrals_pending]], 'fa-bars-refs'), bars('Feedback by status', Object.entries(FB_STATUS).map(([k, v]) => [v, +(s.feedback[k] || 0)]), 'fa-bars-fb')));
}

async function conFpSettings(box) {
  const [ov, attr, plans] = await Promise.all([Rest.rpc('founding_admin_overview', {}), Founding.anon('app_attribution'), Rest.get('plans', 'select=id,name,price_monthly_kobo&order=sort').catch(() => [])]), P = ov.programme, paid = plans.filter(p => p.price_monthly_kobo > 0), S = {};
  const bind = (k, node, get) => { node.dataset.k = k; const h = () => { S[k] = get(node); }; node.addEventListener('input', h); node.addEventListener('change', h); return node; };
  const txt = (k, label, hint) => field(label, bind(k, el('input', { id: 'fs-' + k, value: P[k] == null ? '' : P[k] }), n => n.value), hint);
  const num = (k, label, hint) => field(label, bind(k, el('input', { id: 'fs-' + k, type: 'number', value: P[k] }), n => +n.value), hint);
  const area = (k, label, hint) => field(label, bind(k, el('textarea', { id: 'fs-' + k, style: 'min-height:90px' }, P[k] || ''), n => n.value), hint);
  const sel = (k, label, opts) => field(label, bind(k, el('select', { id: 'fs-' + k }, opts.map(([v, l]) => el('option', { value: v, selected: String(P[k]) === String(v) }, l))), n => n.value));
  const bool = (k, label) => el('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;margin:0 0 10px' }, bind(k, el('input', { id: 'fs-' + k, type: 'checkbox', checked: !!P[k], style: 'width:auto' }), n => n.checked), el('span', {}, label));
  const plansPick = (k, label) => { const cur = new Set(P[k] || []); S[k] = [...cur]; return field(label, el('div', { class: 'row', style: 'gap:12px;flex-wrap:wrap' }, paid.map(p => el('label', { class: 'small', style: 'display:flex;gap:6px;align-items:center' }, el('input', { type: 'checkbox', style: 'width:auto', checked: cur.has(p.id), onchange: e => { e.target.checked ? cur.add(p.id) : cur.delete(p.id); S[k] = [...cur]; } }), p.name))), 'None ticked = every paid plan'); };
  const refAmt = field('Reward amount', bind('ref_amount', el('input', { id: 'fs-ref_amount', type: 'number', value: P.ref_type === 'credit' ? P.ref_amount / 100 : P.ref_amount }), n => Math.round((+n.value) * (($('#fs-ref_type') || {}).value === 'credit' ? 100 : 1))), 'A percentage, or naira when the type is fixed credit');
  const dl = field('Application deadline', bind('deadline', el('input', { id: 'fs-deadline', type: 'datetime-local', value: fpLocal(P.deadline) }), n => n.value ? fpIso(n.value) : ''), 'Leave empty for no deadline');
  const minPay = field('Minimum qualifying payment (₦)', bind('ref_min_kobo', el('input', { id: 'fs-ref_min_kobo', type: 'number', value: P.ref_min_kobo / 100 }), n => Math.round((+n.value) * 100)));
  const save = el('button', { class: 'btn pri', id: 'fs-save', onclick: async () => { if (!Object.keys(S).length) { toast('Nothing changed', 'w'); return; } save.disabled = true; try { await Rest.rpc('founding_admin_save', { s: S }); toast('Settings saved', 's'); route(); } catch (e) { toast(e.message, 'e'); save.disabled = false; } } }, 'Save settings');
  // footer attribution
  const A = {}, aOn = el('input', { type: 'checkbox', id: 'fa-on', style: 'width:auto', checked: attr.enabled, onchange: e => { A.enabled = e.target.checked; } }), aTxt = el('input', { id: 'fa-text', value: attr.text, oninput: e => { A.text = e.target.value; } }), aUrl = el('input', { id: 'fa-url', value: attr.url, placeholder: 'https://…', oninput: e => { A.url = e.target.value; } });
  const aSave = el('button', { class: 'btn', id: 'fa-save', onclick: async () => { try { const r = await Rest.rpc('attribution_save', { enabled: A.enabled == null ? attr.enabled : A.enabled, txt: A.text == null ? attr.text : A.text, url: A.url == null ? attr.url : A.url }); Founding.attr = r; Founding.paintFooter(); toast('Footer saved', 's'); } catch (e) { toast(e.message, 'e'); } } }, 'Save footer');
  box.replaceChildren(
    el('div', { class: 'card', id: 'fa-card' }, el('h3', {}, 'Footer attribution'), el('p', { class: 'muted small', style: 'margin-top:0' }, 'One shared line at the bottom of every dashboard page. Add the official website address to make it a link that opens in a new tab. Until an address is set, the text is shown without a link.'),
      el('label', { class: 'small', style: 'display:flex;gap:8px;align-items:center;margin-bottom:10px' }, aOn, el('span', {}, 'Show the footer')), el('div', { class: 'cols2' }, field('Footer text', aTxt), field('Website address', aUrl)), aSave),
    el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Programme'), el('div', { class: 'cols2' }, txt('name', 'Programme name'), sel('status', 'Status', [['draft', 'Draft'], ['active', 'Active'], ['paused', 'Paused'], ['closed', 'Closed']])), area('description', 'Description'),
      el('div', { class: 'cols2' }, num('target', 'Number of places', 'Cannot go below the partners already enrolled'), dl), bool('application_open', 'Applications are open'), bool('auto_close', 'Close recruitment automatically when the places are full'), bool('show_promo', 'Show the invitation (public page and dashboard)')),
    el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Discount'), el('div', { class: 'cols2' }, num('discount_pct', 'Discount (%)'), num('discount_months', 'Duration (months)')),
      sel('start_rule', 'When the discount period starts', [['approval', 'On approval'], ['next_payment', 'With the partner’s next payment']]), plansPick('eligible_plans', 'Eligible plans'), bool('combine_promos', 'May combine with a plan’s own promotional price'), bool('allow_cancelled', 'A cancelled plan that has not ended yet still qualifies'),
      sel('on_lapse', 'When the subscription ends or goes unpaid', [['keep', 'Keep the partner (the discount simply is not used)'], ['suspend', 'Suspend benefits until they renew']])),
    el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Referral rewards'), bool('ref_enabled', 'Referrals are on'), el('div', { class: 'cols2' }, sel('ref_type', 'Reward type', [['percent', 'Percentage off the next payment'], ['credit', 'Fixed credit (₦)']]), refAmt),
      el('div', { class: 'cols2' }, num('ref_expiry_days', 'Reward valid for (days)'), num('ref_max', 'Most rewards per partner', '0 = no limit')), plansPick('ref_plans', 'Plans the referred outlet must buy'), minPay, bool('ref_combine_founding', 'A reward may combine with the founding discount'), bool('ref_combine_promos', 'A reward may combine with a plan’s promotional price'),
      el('div', { class: 'cols2' }, num('ref_attach_hours', 'A link counts for accounts created within (hours)'), num('ref_pending_days', 'A referral expires if unpaid after (days)'))),
    el('div', { class: 'card', style: 'margin-top:14px' }, el('h3', {}, 'Public wording'), txt('promo_headline', 'Headline'), area('promo_body', 'Invitation text'), el('div', { class: 'cols2' }, txt('cta_label', 'Apply button'), txt('full_message', 'Message when full')), area('requirements', 'Eligibility requirements', 'One per line'), area('terms', 'Terms and conditions', 'One paragraph per line'), area('announcement', 'Announcement to partners'),
      el('div', { class: 'cols2' }, txt('recognition_title', 'Recognition title'), txt('recognition_message', 'Recognition message')), bool('show_badge', 'Show the Founding Partner badge')),
    el('div', { class: 'row', style: 'margin-top:14px' }, save));
  const rt = $('#fs-ref_type'); if (rt) rt.addEventListener('change', () => { const a = $('#fs-ref_amount'); S.ref_amount = Math.round((+a.value) * (rt.value === 'credit' ? 100 : 1)); });
}
