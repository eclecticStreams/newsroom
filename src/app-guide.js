/* Counts that someone opened the sign-up form (1.21.0): once per page load, no cookie, nothing about the person. Skipped when the browser says Do Not Track. */
const Track = { sent: false, signup() { if (this.sent) return; this.sent = true; try { if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return; Rest.rpc('track', { k: 'signup_start' }).catch(() => {}); } catch (e) { /* counting is a nicety */ } } };

/* Mediary 1.20.0 — "Get started" checklist (dashboard) and the in-app Help page (#help). Nothing here changes data: the first four steps tick themselves from what you have already done. */
const Guide = {
  key() { return 'mediary.guide.' + (Org.current ? Org.current.id : 'local'); },
  read() { try { return JSON.parse(localStorage.getItem(this.key()) || '{}') || {}; } catch (e) { return {}; } },
  write(o) { try { localStorage.setItem(this.key(), JSON.stringify(o)); } catch (e) { /* private window: the checklist simply starts again next time */ } },
  mark(k) { const o = this.read(); o[k] = 1; this.write(o); },
  steps() {
    const f = this.read(), cloud = Cloud.enabled() && Org.current && Org.current.id !== 'local', site = typeof hasOutletSite === 'function' && hasOutletSite() ? outletHomeUrl() : '';
    const list = [
      { id: 'brand', title: 'Set up your brand', hint: 'Add your square logo and colours once. Every graphic uses them.', href: '#brand', done: !!Brand.current.brandIcon },
      { id: 'story', title: 'Write your first story', hint: 'A headline, a photo and a few lines is enough to start.', href: '#news/edit/new', done: Stories.list.length > 0 },
      { id: 'graphic', title: 'Make a graphic', hint: 'Open the Graphic Studio and pick a template.', href: '#studio', done: Graphics.list.length > 0 },
      { id: 'publish', title: 'Publish a story', hint: 'Approve it, then Publish now, or schedule a time.', href: '#news', done: Stories.list.some(s => s.status === 'published') }];
    if (cloud && Perm.isOwner()) list.push({ id: 'team', title: 'Invite your team', hint: 'Add editors and contributors by email.', href: '#team', done: !!f.team, mark: 'team' });
    if (site) list.push({ id: 'site', title: 'Open your public newsroom', hint: 'See what your readers see, then share the link.', href: site, ext: true, done: !!f.site, mark: 'site' });
    return list;
  },
  /* the card on the dashboard: hidden once dismissed or finished */
  card() {
    const f = this.read(), st = this.steps(), done = st.filter(s => s.done).length;
    if (f.dismissed || done === st.length) return null;
    const c = el('div', { class: 'card', id: 'guide-card', style: 'margin-top:16px' },
      el('div', { class: 'row', style: 'justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap' }, el('h3', { style: 'margin:0' }, 'Get started'),
        el('span', { class: 'muted small' }, done + ' of ' + st.length + ' done'), ),
      el('div', { style: 'height:6px;background:var(--line,#e4e4df);border-radius:4px;margin:10px 0 6px;overflow:hidden' }, el('div', { style: 'height:100%;background:var(--v,#5b3df5);width:' + Math.round(done / st.length * 100) + '%' })),
      this.list(st),
      el('div', { class: 'row', style: 'margin-top:8px;gap:8px;flex-wrap:wrap' }, el('a', { class: 'btn sm', href: '#help' }, 'Open the Help page'),
        el('button', { class: 'btn sm', id: 'guide-hide', onclick: () => { this.mark('dismissed'); c.remove(); } }, 'Hide this')));
    return c;
  },
  list(st) {
    return el('ul', { class: 'guide-list', style: 'list-style:none;margin:8px 0 0;padding:0' }, st.map(s => el('li', { style: 'display:flex;gap:10px;align-items:flex-start;padding:7px 0;border-top:1px solid var(--line,#e4e4df)', 'data-step': s.id, 'data-done': s.done ? '1' : '0' },
      el('span', { style: 'flex:none;width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-size:13px;font-weight:700;' + (s.done ? 'background:#1f9d55;color:#fff' : 'border:2px solid #b9bcc6;color:transparent') }, '✓'),
      el('div', { style: 'flex:1' }, el('a', Object.assign({ href: s.href, style: 'font-weight:600;' + (s.done ? 'text-decoration:line-through;opacity:.7' : ''), onclick: () => { if (s.mark) { this.mark(s.mark); } } }, s.ext ? { target: '_blank', rel: 'noopener' } : {}), s.title),
        el('div', { class: 'muted small' }, s.hint)))));
  }
};

const HELP_TOPICS = [
  ['Write a story and send it for review', 'Open News Manager and choose + Create news. Fill in the headline, category, photo and text, then Save. A contributor sends the story for review; an editor or owner approves it. Stories move through Draft, Pending review, Approved and Published.'],
  ['Publish now, or schedule a story', 'Editors and owners can publish an approved story straight away. To schedule it instead, open the approved story, go to "Publish automatically", pick the date and time in Lagos time and press Schedule. It goes live by itself. You can change the time or unschedule it until then.'],
  ['Make a graphic from a story', 'Open the story, then Graphic Studio, and pick a template. Your logo, colours and fonts from Brand Settings are used automatically. Save it to the Graphics Library, or download it to share.'],
  ['Build The Frontpage', 'Tick "Include in Frontpage" on the stories you want, then open The Frontpage. Choose a lead and supporting stories, pick a style and download the graphic.'],
  ['Invite a teammate and choose their role', 'Owners open Team and invite by email. An owner manages everything, an editor writes, approves and publishes, a contributor writes stories and sends them for review. How many people you can add depends on your plan.'],
  ['See or share your public newsroom', 'Published stories appear on your public newsroom page. The Dashboard shows its link with Copy and Open buttons. Only published stories are ever shown to readers.'],
  ['Upgrade, renew or pay by bank transfer', 'Open Plan & usage. Pick a plan and pay with Paystack by card or bank transfer. If a payment does not show, give it a minute and refresh, then contact us with your receipt number or payment reference.'],
  ['Get a copy of your data', 'Open My Profile, then "Your data". You can download your data there. Your outlets, stories and files are never deleted automatically.']];

async function viewHelp(m) {
  m.append(pageHead('Help', 'Get started, quick answers and how to reach us.'));
  const cloud = Cloud.enabled() && Org.current && Org.current.id !== 'local';
  if (!Perm.isContributor()) m.append(el('div', { class: 'card', id: 'help-guide' }, el('h3', {}, 'Get started'), el('p', { class: 'muted small', style: 'margin:0 0 4px' }, 'These tick themselves as you go.'), Guide.list(Guide.steps())));
  m.append(el('div', { class: 'card', style: 'margin-top:16px', id: 'help-topics' }, el('h3', {}, 'How do I…'), HELP_TOPICS.filter(t => !(ANDROID_APP && /pay|upgrade|founding/i.test(t[0]))).filter(t => !(Perm.isContributor() && /Invite|Upgrade|Publish now|Frontpage/.test(t[0]))).map(([q, a]) => el('details', { style: 'border-top:1px solid var(--line,#e4e4df);padding:8px 0' }, el('summary', { style: 'cursor:pointer;font-weight:600' }, q), el('p', { class: 'muted', style: 'margin:8px 0 2px' }, a)))));
  const box = el('div', { class: 'card', style: 'margin-top:16px', id: 'help-contact' }, el('h3', {}, 'Contact us'), el('p', { class: 'muted' }, 'Loading…')); m.append(box);
  const cfg = (typeof Site !== 'undefined' ? await Site.load() : {}) || {}, bits = [];
  if (cfg.support_email) bits.push(el('a', { class: 'btn sm pri', href: 'mailto:' + cfg.support_email }, 'Email ' + cfg.support_email));
  if (cfg.support_whatsapp) bits.push(el('a', { class: 'btn sm', href: 'https://wa.me/' + cfg.support_whatsapp, target: '_blank', rel: 'noopener' }, 'WhatsApp +' + cfg.support_whatsapp));
  box.replaceChildren(el('h3', {}, 'Contact us'), el('p', { class: 'muted' }, bits.length ? 'Please include your account email and, for payments, your receipt number or payment reference.' : 'Support contact details are being set up. Please check the public Help page.'), el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, bits, cloud ? el('a', { class: 'btn sm', href: '/help', target: '_blank', rel: 'noopener' }, 'Public Help page') : null), cfg.hours ? el('p', { class: 'muted small', style: 'margin:10px 0 0' }, cfg.hours) : null);
  if (cloud && Auth.session && !(Org.current && Org.current.platform)) m.append(supportForm());
}

/* "Send us a message" (1.21.0): stored for the platform owner, who replies from the Owner Console. Replies show here and arrive as a notification. */
function supportForm() {
  const topic = el('select', { id: 'sf-topic' }, Object.entries(SUP_TOPICS).map(([v, l]) => el('option', { value: v }, l))), subject = el('input', { id: 'sf-subject', maxlength: 120, placeholder: 'A short title, for example: My plan did not change' }),
    body = el('textarea', { id: 'sf-body', rows: 5, maxlength: 4000, placeholder: 'What happened? Include your receipt number or payment reference if this is about a payment.', style: 'width:100%' }), mine = el('div', { id: 'sf-mine', style: 'margin-top:14px' });
  const load = async () => {
    try { const L = await Rest.rpc('support_mine', {}); mine.replaceChildren(L.length ? el('h4', { style: 'margin:0 0 6px' }, 'Your messages') : '', ...L.map(t => el('div', { class: 'sf-item', style: 'border-top:1px solid var(--line,#e4e4df);padding:8px 0' }, el('div', {}, el('b', {}, t.subject), ' ', el('span', { class: 'chip st-' + (t.status === 'open' ? 'pending' : t.status === 'answered' ? 'approved' : 'draft') }, t.status === 'open' ? 'Waiting for a reply' : t.status === 'answered' ? 'Answered' : 'Closed'), ' ', el('span', { class: 'muted small' }, Con.ago(t.created_at))),
      t.reply ? el('div', { class: 'okbox', style: 'white-space:pre-wrap;margin-top:6px' }, el('b', {}, 'Reply: '), t.reply) : null))); }
    catch (e) { mine.replaceChildren(); }   // an older database has no support messages yet
  };
  const send = el('button', { class: 'btn pri', id: 'sf-send', onclick: async () => {
    send.disabled = true;
    try { await Rest.rpc('support_submit', { topic: topic.value, subject: subject.value, body: body.value, org: Org.current && Org.current.id !== 'local' ? Org.current.id : null }); toast('Message sent. We will reply here and by notification.', 's'); subject.value = ''; body.value = ''; await load(); }
    catch (e) { toast(e.message || 'Could not send your message', 'e'); } finally { send.disabled = false; }
  } }, 'Send message');
  const card = el('div', { class: 'card', style: 'margin-top:16px', id: 'help-send' }, el('h3', {}, 'Send us a message'), el('p', { class: 'muted small', style: 'margin:0 0 10px' }, 'We reply here, and you also get a notification. You can send up to 5 messages a day.'),
    el('div', { class: 'cols2' }, field('About', topic), field('Subject', subject)), field('Message', body), send, mine);
  load(); return card;
}
