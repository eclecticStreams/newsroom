/* ---------- Notifications, account tools and the sign-up check (v1.13.0) ----------
   Notifications live in the database (the in-app list is the source of truth; email is a copy of the important ones).
   Before the 1.13.0 database update the calls answer 404 and everything here quietly switches itself off. */
const Notif = {
  data: null, off: false, timer: null,
  async load() {
    if (this.off || !Cloud.enabled() || !Auth.session) return null;
    try { this.data = await Rest.rpc('my_notifications', { lim: 40 }); }
    catch (e) { if (e.status === 404) { this.off = true; this.data = null; } else if (!isNetErr(e)) console.error('Notif.load', e); }
    this.badge(); this.announceNew(); return this.data;
  },
  unread() { return this.data ? +this.data.unread || 0 : 0; },
  /* say so when something arrives while the app is open (not for what was already waiting at sign-in) */
  announceNew() {
    const items = (this.data && this.data.items) || [], ids = items.filter(n => !n.read_at).map(n => n.id);
    if (this.seen) { const n = items.filter(x => !x.read_at && !this.seen.has(x.id)); if (n.length) toast(n.length === 1 ? '🔔 ' + n[0].title : '🔔 ' + n.length + ' new notifications'); }
    this.seen = new Set(ids);
  },
  bell() {
    if (!Cloud.enabled() || !Auth.session) return null;
    return el('button', { class: 'bellbtn', id: 'bell', type: 'button', title: 'Notifications', 'aria-label': 'Notifications', html: ICONS.notifications, onclick: e => { e.stopPropagation(); this.toggle(); } });
  },
  toggle() {
    const open = document.getElementById('bellpanel'); if (open) { open.remove(); return; }
    const panel = el('div', { id: 'bellpanel', role: 'dialog', 'aria-label': 'Notifications' });
    const close = () => { panel.remove(); document.removeEventListener('click', outside); window.removeEventListener('hashchange', close); };
    const outside = e => { if (!panel.contains(e.target)) close(); };
    const paint = () => {
      const items = ((this.data && this.data.items) || []).slice(0, 6);
      panel.replaceChildren(el('div', { class: 'bp-head' }, el('b', {}, 'Notifications'), this.unread() ? el('button', { type: 'button', class: 'btn sm ghost', onclick: async e => { e.stopPropagation(); try { await Rest.rpc('mark_notifications_read', { ids: null }); await this.load(); paint(); } catch (er) { toast(er.message, 'e'); } } }, 'Mark all read') : ''),
        ...(items.length ? items.map(n => el('button', { type: 'button', class: 'notif-row' + (n.read_at ? '' : ' unread'), onclick: async () => { close(); if (!n.read_at) { try { await Rest.rpc('mark_notifications_read', { ids: [n.id] }); this.load(); } catch (e) { } } if (n.link && /^#[a-z]/.test(n.link)) App.go(n.link.slice(1)); else App.go('notifications'); } },
          el('span', { class: 'ndot' }), el('span', { class: 'nmain' }, el('b', {}, n.title), el('span', { class: 'muted small' }, notifWhen(n.created_at))))) : [el('p', { class: 'muted', style: 'padding:12px 14px;margin:0' }, 'Nothing yet.')]),
        el('a', { class: 'bp-all', href: '#notifications' }, 'See all and email settings'));
    };
    paint(); document.body.append(panel); setTimeout(() => { document.addEventListener('click', outside); window.addEventListener('hashchange', close); });
    this.load().then(() => { if (panel.isConnected) paint(); });
  },
  badge() {
    const b = document.getElementById('bell');
    if (b) { b.querySelector('.nbadge') && b.querySelector('.nbadge').remove(); if (this.unread() > 0) b.append(el('b', { class: 'nbadge', title: this.unread() + ' unread' }, this.unread() > 9 ? '9+' : String(this.unread()))); }
    const a = document.querySelector('[data-nav="notifications"]'); if (!a) return;
    a.querySelector('.nbadge') && a.querySelector('.nbadge').remove();
    if (this.unread() > 0) a.append(el('b', { class: 'nbadge', title: this.unread() + ' unread' }, this.unread() > 9 ? '9+' : String(this.unread())));
  },
  start() {
    clearInterval(this.timer); this.off = false; this.data = null; this.seen = null;
    if (!Cloud.enabled() || !Auth.session) return;
    this.load();
    this.timer = setInterval(() => { if (!document.hidden && Auth.session && !this.off) this.load().then(() => { if (location.hash === '#notifications' && !document.querySelector('.notif-prefs :focus')) route(); }); }, 90000);
  },
  stop() { clearInterval(this.timer); this.data = null; this.seen = null; const p = document.getElementById('bellpanel'); if (p) p.remove(); }
};
const Site = {
  cfg: null,
  async load() { if (this.cfg) return this.cfg; try { const r = await fetch('/api/config', { cache: 'no-store' }); this.cfg = r.ok ? await r.json() : {}; } catch (e) { this.cfg = {}; } return this.cfg; },
  async helpLink() { const c = await this.load(); return c; }
};
const notifWhen = iso => { const t = Date.parse(iso); if (!t) return ''; const m = Math.floor((Date.now() - t) / 60000); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.floor(m / 60); if (h < 24) return h + ' h ago'; const d = Math.floor(h / 24); return d < 8 ? d + ' d ago' : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }); };

async function viewNotifications(m) {
  const tok = App.tok;
  m.append(pageHead('Notifications', 'Payments, plan reminders and assignments. Important ones are also emailed to you.'));
  if (!Cloud.enabled() || !Auth.session) { m.append(emptyCard('Notifications need cloud mode', 'Sign in to Mediary to see your notifications.')); return; }
  const box = el('div', { class: 'card' }, el('div', { class: 'muted' }, 'Loading…')); m.append(box);
  const d = await Notif.load(); if (tok !== App.tok) return;
  if (Notif.off) { box.replaceChildren(el('h3', {}, 'Not available yet'), el('p', { class: 'muted' }, 'Notifications need the 1.13.0 database update (supabase/migrate-1.12-to-1.13.sql).')); return; }
  if (!d) { box.replaceChildren(el('p', { class: 'muted' }, 'Could not load notifications. Check your connection and try again.')); return; }
  const items = d.items || [];
  const markAll = el('button', { class: 'btn sm', onclick: async e => { e.target.disabled = true; try { await Rest.rpc('mark_notifications_read', { ids: null }); await Notif.load(); route(); } catch (er) { toast(er.message, 'e'); e.target.disabled = false; } } }, 'Mark all as read');
  const open = async n => { if (!n.read_at) { try { await Rest.rpc('mark_notifications_read', { ids: [n.id] }); n.read_at = new Date().toISOString(); Notif.load(); } catch (e) { } } if (n.link && /^#[a-z]/.test(n.link)) App.go(n.link.slice(1)); else route(); };
  box.replaceChildren(el('div', { class: 'row', style: 'justify-content:space-between;align-items:center;margin-bottom:6px' }, el('h3', { style: 'margin:0' }, d.unread > 0 ? d.unread + ' unread' : 'You are up to date'), d.unread > 0 ? markAll : null),
    items.length ? el('div', {}, items.map(n => el('button', { class: 'notif-row' + (n.read_at ? '' : ' unread'), onclick: () => open(n) },
      el('span', { class: 'ndot' }), el('span', { class: 'nmain' }, el('b', {}, n.title), n.body ? el('span', { class: 'muted small' }, n.body) : null), el('span', { class: 'muted small nwhen' }, notifWhen(n.created_at)))))
      : el('p', { class: 'muted' }, 'Nothing yet. Payment receipts, renewal reminders and assignments will appear here.'));
  const ann = el('input', { type: 'checkbox', checked: d.prefs.email_announcements !== false });
  ann.onchange = async () => { try { await Rest.rpc('set_announcement_email', { on_off: ann.checked }); toast('Saved', 's'); } catch (e) { toast(e.message, 'e'); } };
  const rem = el('input', { type: 'checkbox', checked: d.prefs.email_reminders !== false }), act = el('input', { type: 'checkbox', checked: d.prefs.email_activity !== false });
  const save = async () => { try { await Rest.rpc('set_notification_prefs', { reminders: rem.checked, activity: act.checked }); toast('Saved', 's'); } catch (e) { toast(e.message, 'e'); } };
  rem.onchange = act.onchange = save;
  m.append(el('div', { class: 'card notif-prefs', style: 'margin-top:16px' }, el('h3', {}, 'Email settings'),
    el('p', { class: 'muted small', style: 'margin:0 0 10px' }, 'Payment receipts are always emailed to you. You can switch the rest off; they still show here.'),
    el('label', { class: 'row', style: 'gap:8px;align-items:center;margin:6px 0' }, rem, 'Email me renewal and plan-ending reminders'),
    el('label', { class: 'row', style: 'gap:8px;align-items:center;margin:6px 0' }, act, 'Email me about assignments'),
    d.prefs.email_announcements === undefined ? null : el('label', { class: 'row', style: 'gap:8px;align-items:center;margin:6px 0' }, ann, 'Email me greetings and announcements')),
    el('p', { class: 'muted small', style: 'margin-top:14px' }, 'Need help? ', el('a', { href: siteLink('/help'), target: '_blank', rel: 'noopener' }, 'Help and support ↗'), ' · ', el('a', { href: siteLink('/terms'), target: '_blank', rel: 'noopener' }, 'Terms'), ' · ', el('a', { href: siteLink('/privacy'), target: '_blank', rel: 'noopener' }, 'Privacy'), ' · ', el('a', { href: siteLink('/refunds'), target: '_blank', rel: 'noopener' }, 'Refunds')));
}

/* "Your data" card on the profile page: a copy of your data, and deleting your account */
function yourDataCard() {
  const note = el('div'), say = (t, ok) => note.replaceChildren(t ? el('div', { class: ok ? 'okbox' : 'warnbox' }, t) : '');
  const exp = el('button', { class: 'btn' }, 'Download my data');
  exp.onclick = async () => { exp.disabled = true; say(''); try { const r = await Rest.rpc('export_my_data', {}); download(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }), 'mediary-my-data.json'); say('✓ Your data was downloaded.', true); } catch (e) { say(e.status === 404 ? 'This needs the 1.13.0 database update.' : isNetErr(e) ? 'You are offline. Try again when you are connected.' : e.message); } exp.disabled = false; };
  const del = el('button', { class: 'btn danger' }, 'Delete my account');
  del.onclick = () => {
    const ov = el('div', { class: 'modal-ov' }), inp = el('input', { placeholder: 'Type DELETE', autocomplete: 'off' }), go = el('button', { class: 'btn danger', disabled: true }, 'Delete my account'), err = el('div');
    inp.oninput = () => { go.disabled = inp.value.trim() !== 'DELETE'; };
    go.onclick = async () => { go.disabled = true; try { await Rest.rpc('delete_my_account', {}); Notif.stop(); try { await Auth.signOut(); } catch (e) { } Auth.clear(); ov.remove(); location.hash = ''; location.reload(); }
      catch (e) { err.replaceChildren(el('div', { class: 'warnbox' }, isNetErr(e) ? 'You are offline. Try again when you are connected.' : e.message)); go.disabled = false; } };
    ov.append(el('div', { class: 'modal' }, el('h3', {}, 'Delete your account?'), el('p', { class: 'muted' }, 'This removes your sign-in, your memberships in other people\'s outlets, your plan record and your notifications. It cannot be undone. Payment records are kept for accounting, without your account link. If you own an outlet, contact Mediary first: outlets are never deleted automatically.'),
      err, field('Type DELETE to confirm', inp), el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: () => ov.remove() }, 'Cancel'), go)));
    document.body.append(ov); inp.focus();
  };
  return el('div', { class: 'card', style: 'margin-top:16px' }, el('h3', {}, 'Your data'), el('p', { class: 'muted small', style: 'margin:0 0 10px' }, 'Download a copy of the personal data Mediary holds about you, or delete your account.'), note, el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, exp, del));
}

/* optional Cloudflare Turnstile check on sign-in, sign-up and password reset. It only appears when CAPTCHA_SITE_KEY is set in Vercel; Supabase must have CAPTCHA switched on to enforce it. */
const Captcha = {
  token: null, wid: null, key: null,
  async mount(host) {
    this.token = null; this.wid = null;
    const c = await Site.load(); if (!c.captcha_site_key || !host.isConnected) return;
    this.key = c.captcha_site_key;
    const draw = () => { if (!host.isConnected || !window.turnstile) return; this.wid = window.turnstile.render(host, { sitekey: this.key, callback: t => { this.token = t; }, 'expired-callback': () => { this.token = null; }, 'error-callback': () => { this.token = null; } }); };
    if (window.turnstile) return draw();
    if (!document.querySelector('script[data-turnstile]')) document.head.append(el('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true, defer: true, 'data-turnstile': '1' }));
    let n = 0; const t = setInterval(() => { if (window.turnstile || ++n > 50) { clearInterval(t); draw(); } }, 200);
  },
  required() { return !!this.key; },
  reset() { this.token = null; try { if (window.turnstile && this.wid != null) window.turnstile.reset(this.wid); } catch (e) { } }
};
