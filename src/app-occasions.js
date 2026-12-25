/* ---------- Occasions and birthdays (v1.38.0).
   The platform owner schedules a temporary Mediary logo, a dashboard banner and a greeting (in the app, and by email), and birthday wishes.
   Times are Lagos time. Everything goes back to normal by itself when an occasion ends. ---------- */
const OCC_THEMES = { christmas: 'Christmas', newyear: 'New Year', celebration: 'Celebration', notice: 'Notice' };
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
const Occasion = {
  data: lsGet('mt_occasion', null), at: 0, timer: null, off: false,
  logo() { const d = this.data; return d && d.logo && /^data:image\/(png|jpeg|webp);base64,/.test(d.logo) && Date.parse(d.logo_until) > Date.now() ? d.logo : ''; },
  /* swap every Mediary logo on screen for the occasion one, or back */
  applyLogo() {
    const src = this.logo() || MEDIARY_ASSETS.logoReversed;
    document.querySelectorAll('.brandmark img').forEach(i => { if (i.getAttribute('src') !== src) i.src = src; });
    clearTimeout(this.timer);
    if (this.logo()) this.timer = setTimeout(() => this.applyLogo(), Math.min(2e9, Date.parse(this.data.logo_until) - Date.now() + 1000));
  },
  async load(force) {
    if (this.off || !Cloud.enabled() || (!force && Date.now() - this.at < 300000)) return;
    this.at = Date.now();
    try { this.data = await Rest.rpc('current_occasion', {}); lsSet('mt_occasion', this.data); }
    catch (e) { this.at = 0; if (e.status === 404) { this.off = true; this.data = null; } return; }
    this.applyLogo(); this.paint();
  },
  /* banners sit under the dashboard heading; each person can put one away */
  paint() {
    const main = document.querySelector('#main'), page = location.hash.slice(1).split('/')[0] || 'dashboard';
    if (!main || page !== 'dashboard') return;
    main.querySelectorAll('.occ-wrap').forEach(x => x.remove());
    const head = main.querySelector('.head'), d = this.data;
    if (!head || !d || !Auth.session) return;
    const gone = lsGet('mt_occ_gone', []), items = [];
    const add = (key, theme, title, body) => {
      if (gone.includes(key)) return;
      const box = el('div', { class: 'occ occ-' + theme, role: 'status', 'data-occ': theme }, el('div', { class: 'occ-text' }, el('b', {}, title), body ? el('p', {}, body) : null),
        el('button', { class: 'occ-x', title: 'Hide', 'aria-label': 'Hide this message', onclick: () => { lsSet('mt_occ_gone', [...gone, key].slice(-40)); box.remove(); } }, '✕'));
      items.push(box);
    };
    if (d.birthday && Date.parse(d.birthday.until) > Date.now()) add('b:' + Auth.session.user.id + ':' + d.birthday.until, 'birthday', d.birthday.title, d.birthday.body);
    (d.banners || []).filter(b => Date.parse(b.until) > Date.now()).forEach(b => add('o:' + b.id, OCC_THEMES[b.theme] ? b.theme : 'notice', b.title, b.body));
    if (items.length) head.after(el('div', { class: 'occ-wrap' }, items));
  }
};

const BIRTH_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function birthdayFields(day, month) {
  const d = el('select', { 'data-bday': 'day', 'aria-label': 'Birth day' }, el('option', { value: '' }, 'Day'), Array.from({ length: 31 }, (_, i) => el('option', { value: i + 1 }, String(i + 1))));
  const m = el('select', { 'data-bday': 'month', 'aria-label': 'Birth month' }, el('option', { value: '' }, 'Month'), BIRTH_MONTHS.map((n, i) => el('option', { value: i + 1 }, n)));
  d.value = day || ''; m.value = month || '';
  return { d, m, node: el('div', { class: 'row', style: 'gap:8px;flex-wrap:nowrap' }, d, m), values: () => ({ d: d.value ? +d.value : null, m: m.value ? +m.value : null }) };
}
function birthdayCard() {
  const box = el('div', { class: 'card', style: 'margin-top:16px', 'data-birthday': '1' }, el('h3', {}, 'Your birthday'), el('div', { class: 'muted' }, 'Loading…'));
  Rest.rpc('my_birthday', {}).then(v => {
    const f = birthdayFields(v && v.day, v && v.month), save = el('button', { class: 'btn' }, 'Save birthday');
    save.onclick = async () => {
      const x = f.values(); if ((x.d === null) !== (x.m === null)) { toast('Choose both the day and the month, or neither.', 'w'); return; }
      save.disabled = true; try { await Rest.rpc('set_my_birthday', x); toast(x.d ? 'Birthday saved' : 'Birthday removed', 's'); Occasion.load(true); } catch (e) { toast(e.message, 'e'); } save.disabled = false;
    };
    box.replaceChildren(el('h3', {}, 'Your birthday'), el('p', { class: 'muted small', style: 'margin:0 0 10px' }, 'Optional. Day and month only, so we can send you wishes. Your team cannot see it.'), f.node, el('div', { style: 'margin-top:10px' }, save));
  }).catch(() => box.remove());
  return box;
}

/* ---------- Owner Console: Occasions & birthdays ---------- */
/* shrink a chosen logo to a small PNG that travels with the app */
function occasionLogo(file) {
  return new Promise((res, rej) => {
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) return rej(new Error('Choose a PNG, JPG, WebP or SVG picture.'));
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      let w = img.naturalWidth || 600, h = img.naturalHeight || 200; const k = Math.min(1, 600 / w, 200 / h); let out = '';
      for (let s = k; s > k / 4; s *= .8) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); out = c.toDataURL('image/png'); if (out.length <= 250000) break; }
      URL.revokeObjectURL(url); out.length <= 250000 ? res(out) : rej(new Error('That picture is too detailed. Use a simpler logo.'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file could not be read as a picture.')); };
    img.src = url;
  });
}
const fromLagos = v => v ? new Date(v + ':00+01:00').toISOString() : '';
/* emails are otherwise sent by the daily job; after sending something, send what is waiting now */
async function mailNow() {
  try { await fetch('/api/billing', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + Auth.session.access_token }, body: JSON.stringify({ op: 'mail_flush' }) }); } catch (e) { }
}

async function conOccasions(host, _a, fail) {
  let list, bd;
  try { [list, bd] = await Promise.all([Rest.rpc('platform_occasions_list', {}), Rest.rpc('platform_birthdays', {})]); }
  catch (e) { if (e.status === 404) { host.replaceChildren(el('div', { class: 'card' }, el('p', { class: 'muted' }, 'This needs the 1.38.0 database update (supabase/migrate-1.37-to-1.38.sql).'))); return; } return fail(e); }
  const again = () => conOccasions(host, _a, fail);
  const form = el('div', { class: 'card', 'data-occ-form': '1' }), listBox = el('div', { class: 'card', style: 'margin-top:16px' });
  const edit = o => {
    let logo = o.logo || '';
    const local = iso => iso ? lagosInput(iso) : '';
    const name = el('input', { value: o.name || '', maxlength: 80, placeholder: 'e.g. Christmas 2026', 'data-f': 'name' });
    const from = el('input', { type: 'datetime-local', value: local(o.starts_at || new Date().toISOString()), 'data-f': 'from' }), to = el('input', { type: 'datetime-local', value: local(o.ends_at), 'data-f': 'to' });
    const prev = el('div', { class: 'occ-logo' }), pick = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', 'data-f': 'logo', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { logo = await occasionLogo(f); drawLogo(); } catch (er) { toast(er.message, 'e'); } e.target.value = ''; } });
    const drawLogo = () => prev.replaceChildren(...[el('img', { src: logo || MEDIARY_ASSETS.logoReversed, alt: 'Logo preview' }), el('span', { class: 'muted small' }, logo ? 'Temporary logo' : 'Usual logo (no change)'), logo ? el('button', { type: 'button', class: 'btn sm ghost', onclick: () => { logo = ''; drawLogo(); } }, 'Remove') : null].filter(Boolean));
    drawLogo();
    const theme = el('select', { 'data-f': 'theme' }, Object.entries(OCC_THEMES).map(([v, l]) => el('option', { value: v }, l))); theme.value = o.theme || 'celebration';
    const title = el('input', { value: o.title || '', maxlength: 120, placeholder: 'e.g. Merry Christmas from Mediary', 'data-f': 'title' }), body = el('textarea', { rows: 3, maxlength: 600, 'data-f': 'body' }, o.body || '');
    const note = el('input', { type: 'checkbox', checked: !!o.notify, 'data-f': 'notify' }), mail = el('input', { type: 'checkbox', checked: !!o.email, 'data-f': 'email' });
    const sync = () => { mail.disabled = !note.checked; if (!note.checked) mail.checked = false; }; note.onchange = sync; sync();
    const save = el('button', { class: 'btn pri' }, o.id ? 'Save changes' : 'Schedule it'), msg = el('div');
    save.onclick = async () => {
      msg.replaceChildren(); save.disabled = true;
      try {
        if (!to.value) throw new Error('Choose when it ends.');
        await Rest.rpc('platform_occasion_save', { item: { id: o.id || '', name: name.value, starts_at: fromLagos(from.value), ends_at: fromLagos(to.value), logo, theme: theme.value, title: title.value, body: body.value, notify: note.checked, email: mail.checked } });
        if (mail.checked && Date.parse(fromLagos(from.value)) <= Date.now()) await mailNow();
        toast('Saved', 's'); Occasion.load(true); again();
      } catch (e) { msg.replaceChildren(el('div', { class: 'warnbox' }, e.message)); save.disabled = false; }
    };
    const check = (i, t) => el('label', { class: 'row', style: 'gap:8px;align-items:center;margin:6px 0;flex-wrap:nowrap' }, i, t);
    form.replaceChildren(el('h3', {}, o.id ? 'Edit “' + o.name + '”' : 'New occasion'), el('p', { class: 'muted small' }, 'Times are Lagos time. When it ends, the logo and banner go back to normal by themselves.'), msg,
      field('Name', name, 'only you see this'), el('div', { class: 'cols2' }, field('Starts', from), field('Ends', to)),
      el('h4', {}, 'Mediary logo'), prev, field('Upload a logo', pick, 'use one that reads on a dark background'),
      el('h4', {}, 'Dashboard banner and greeting'), field('Look', theme), field('Title', title, 'leave empty for no banner'), field('Message', body, 'optional'),
      check(note, 'Also send it to everyone’s Notifications'), check(mail, 'And to their email'),
      el('div', { class: 'row', style: 'gap:8px;margin-top:12px' }, save, o.id ? el('button', { class: 'btn', onclick: () => edit({}) }, 'Cancel') : null));
  };
  const now = Date.now();
  listBox.replaceChildren(el('h3', {}, 'Scheduled and past'), ...(list.length ? list.map(o => {
    const state = Date.parse(o.ends_at) <= now ? 'Ended' : Date.parse(o.starts_at) <= now ? 'Live' : 'Scheduled';
    return el('div', { class: 'occ-row', 'data-occ-row': state }, el('div', {}, el('b', {}, o.name), el('div', { class: 'muted small' }, fmtLagos(o.starts_at) + ' – ' + fmtLagos(o.ends_at)), el('div', { class: 'muted small' }, [o.logo ? 'Logo' : '', o.title ? 'Banner' : '', o.notify ? (o.email ? 'Notification and email' : 'Notification') : ''].filter(Boolean).join(' · '))),
      el('div', { class: 'row', style: 'gap:6px;align-items:center' }, el('span', { class: 'chip ' + (state === 'Live' ? 'st-published' : state === 'Scheduled' ? 'st-pending' : 'st-archived') }, state),
        el('button', { class: 'btn sm', onclick: () => { edit(o); form.scrollIntoView({ behavior: 'smooth' }); } }, 'Edit'),
        el('button', { class: 'btn sm ghost', onclick: async () => { if (!(await confirmDialog('Remove “' + o.name + '”?', 'Its logo and banner stop showing now. Notifications already sent stay.', 'Remove'))) return; try { await Rest.rpc('platform_occasion_delete', { occasion: o.id }); Occasion.load(true); again(); } catch (e) { toast(e.message, 'e'); } } }, 'Remove')));
  }) : [el('p', { class: 'muted' }, 'Nothing yet.')]));
  edit({});

  /* birthdays */
  const S = bd.settings || {};
  const auto = el('input', { type: 'checkbox', checked: S.auto !== false, 'data-b': 'auto' }), bmail = el('input', { type: 'checkbox', checked: S.email !== false, 'data-b': 'email' });
  const bt = el('input', { value: S.title || '', maxlength: 120, 'data-b': 'title' }), bb = el('textarea', { rows: 3, maxlength: 600, 'data-b': 'body' }, S.body || '');
  const bsave = el('button', { class: 'btn' }, 'Save birthday message');
  bsave.onclick = async () => { bsave.disabled = true; try { await Rest.rpc('platform_birthday_settings', { auto_on: auto.checked, ttl: bt.value, bod: bb.value, mail: bmail.checked }); toast('Saved', 's'); } catch (e) { toast(e.message, 'e'); } bsave.disabled = false; };
  const who = el('input', { type: 'email', placeholder: 'Their sign-in email', 'data-b': 'who' }), when = birthdayFields(), add = el('button', { class: 'btn' }, 'Add');
  add.onclick = async () => { const x = when.values(); if (!who.value.trim() || !x.d || !x.m) { toast('Enter the email, day and month.', 'w'); return; } try { await Rest.rpc('platform_birthday_set', { person_email: who.value.trim(), d: x.d, m: x.m }); toast('Birthday added', 's'); again(); } catch (e) { toast(e.message, 'e'); } };
  const check = (i, t) => el('label', { class: 'row', style: 'gap:8px;align-items:center;margin:6px 0;flex-wrap:nowrap' }, i, t);
  const send = async p => {
    if (!(await confirmDialog('Send birthday wishes to ' + (p.name || p.email) + '?', 'They see the banner for three days' + (bmail.checked ? ' and get an email.' : '.'), 'Send wishes'))) return;
    try { await Rest.rpc('platform_birthday_send', { person: p.account_id, ttl: bt.value, bod: bb.value, mail: bmail.checked }); if (bmail.checked) await mailNow(); toast('Wishes sent', 's'); again(); } catch (e) { toast(e.message, 'e'); }
  };
  const people = bd.people || [];
  const bdays = el('div', { class: 'card', style: 'margin-top:16px', 'data-birthdays': '1' }, el('h3', {}, 'Birthdays'),
    check(auto, 'Send wishes automatically on the day'), check(bmail, 'Email the wishes too'), field('Title', bt, '{name} becomes their first name'), field('Message', bb), bsave,
    el('h4', {}, 'Coming up'), ...(people.length ? people.map(p => el('div', { class: 'occ-row', 'data-bd-row': '1' }, el('div', {}, el('b', {}, p.name || p.email), el('div', { class: 'muted small' }, p.day + ' ' + BIRTH_MONTHS[p.month - 1] + ' · ' + (p.days_until === 0 ? 'today' : p.days_until === 1 ? 'tomorrow' : 'in ' + p.days_until + ' days'))),
      p.sent ? el('span', { class: 'chip st-published' }, 'Sent this year') : el('button', { class: 'btn sm', onclick: () => send(p) }, 'Send wishes'))) : [el('p', { class: 'muted' }, 'No birthdays yet. People add theirs under My Profile, or you can add one here.')]),
    el('h4', {}, 'Add a birthday for someone'), el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, who, when.node, add));
  host.replaceChildren(form, listBox, bdays);
}
