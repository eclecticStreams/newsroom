/* Mediary v1.2 — sign-in gate, outlet chooser, sync badge, Team page, app start-up. */

const OPTS = { migrated: 'cloudMigrated' };
const MT_MARK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12h4l2.5-7 5 14 2.5-7h6"/></svg>';
/* Real Mediary logo (from the brand guide) — reversed (white wordmark) for the dark interface. */
function mtBrandmark(big) {
  return el('div', { class: 'brandmark' + (big ? ' big' : '') }, el('img', { src: (typeof Occasion !== 'undefined' && Occasion.logo()) || MEDIARY_ASSETS.logoReversed, alt: 'Mediary', style: `height:${big ? 52 : 30}px;width:auto;display:block` }));
}

function renderSyncBadge() {
  const box = $('#syncbox'); if (!box) return;
  if (!Cloud.enabled()) { box.replaceChildren(el('div', { class: 'muted small' }, 'Local-only mode (no cloud)')); return; }
  const s = Auth.session; if (!s) { box.replaceChildren(); return; }
  const st = Sync.state, dot = { ok: '#26c281', syncing: '#f5b23c', offline: '#8e9ac9', error: '#ff5a67', idle: '#8e9ac9' }[st] || '#8e9ac9';
  const label = { ok: 'Synced' + (Sync.last ? ' · ' + new Date(Sync.last).toTimeString().slice(0, 5) : ''), syncing: 'Syncing…', offline: Sync.msg || 'Offline', error: Sync.msg || 'Sync problem', idle: 'Ready' }[st];
  box.replaceChildren(
    el('div', { style: 'font-weight:700;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap', title: s.user.email }, (s.profile && s.profile.display_name) || s.user.name || s.user.email),
    el('div', { class: 'muted small', style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, s.user.email),
    el('div', { style: 'display:flex;gap:7px;align-items:center;margin:7px 0', id: 'syncline' }, el('span', { style: `width:9px;height:9px;border-radius:50%;background:${dot};flex:none` }), el('span', { class: 'small' }, label)),
    el('div', { class: 'row', style: 'gap:6px' }, el('button', { class: 'btn sm', onclick: () => { if (Org.current) localStorage.removeItem('pp_sync_paused_' + Org.current.id); Sync.run(); } }, '⟳ Sync now'),
      el('button', { class: 'btn sm ghost', onclick: async () => { await Sync.run(); await Auth.signOut(); toast('Signed out', 'i'); location.hash = ''; location.reload(); } }, 'Sign out')));
}
function renderOutletChip() {
  const box = $('#outletbox'); if (!box) return;
  if (!Org.current) { box.replaceChildren(); return; }
  box.replaceChildren(el('div', { class: 'outlet-chip' }, el('div', { style: 'min-width:0' }, el('div', { class: 'small muted' }, 'Outlet'), el('b', { style: 'display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, Org.current.name),
    Cloud.enabled() ? el('span', { class: 'small muted', style: 'text-transform:capitalize' }, Org.current.role) : null),
    Cloud.enabled() ? el('button', { class: 'btn sm', title: 'Switch or create an outlet', onclick: async () => { await Sync.run(); try { await Org.load(); } catch (e) { } showOutlets(); } }, '⇄') : null));
}

/* ---------- gate ---------- */
function gateShell(...body) {
  let gate = $('#gate'); if (!gate) { gate = el('div', { id: 'gate', class: 'modal-ov', style: 'z-index:80;background:radial-gradient(900px 500px at 70% 0,#142257,#060b1f);overflow:auto' }); document.body.append(gate); }
  gate.replaceChildren(el('div', { class: 'modal', style: 'max-width:440px;margin:auto' }, mtBrandmark(true), ...body.filter(Boolean)));
  return gate;
}
const busyRun = (say) => async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { say(isNetErr(e) ? 'Cannot reach the server. Check your internet connection and try again.' : e.message); } finally { btn.disabled = false; } };

function showGate(mode, note) {
  const msg = el('div'), say = (t, kind) => msg.replaceChildren(t ? el('div', { class: kind === 'ok' ? 'okbox' : 'warnbox', style: 'margin:0 0 14px' }, t) : '');
  if (note) say(note.text, note.kind);
  const email = el('input', { type: 'email', autocomplete: 'email', placeholder: 'you@example.com' }), pw = el('input', { type: 'password', autocomplete: mode === 'signup' ? 'new-password' : 'current-password', placeholder: mode === 'signup' ? 'At least 8 characters' : 'Password' }), name = el('input', { placeholder: 'Your name', autocomplete: 'name' });
  const go = (m, n) => showGate(m, n), busy = busyRun(say);
  const submitBtn = el('button', { class: 'btn pri', style: 'width:100%;justify-content:center;padding:11px' });
  let body;
  if (mode === 'recovery') {
    const np = el('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password (8+ characters)' }); submitBtn.textContent = 'Set new password';
    submitBtn.onclick = () => busy(submitBtn, async () => { if (np.value.length < 8) throw new Error('Use at least 8 characters.'); await Auth.updatePassword(np.value); await Auth.loadProfile(); say('Password updated.', 'ok'); setTimeout(() => finishAuth(), 600); });
    body = [el('h2', {}, 'Choose a new password'), msg, field('New password', np), submitBtn];
  } else if (mode === 'forgot') {
    submitBtn.textContent = 'Send reset link';
    submitBtn.onclick = () => busy(submitBtn, async () => { if (!email.value.trim()) throw new Error('Enter your email.'); if (Captcha.required() && !Captcha.token) throw new Error('Please complete the check above.'); try { await Auth.recover(email.value.trim(), Captcha.token); } finally { Captcha.reset(); } say('If that email has an account, a reset link is on its way.', 'ok'); });
    body = [el('h2', {}, 'Reset password'), msg, field('Email', email), submitBtn, el('p', { class: 'small', style: 'text-align:center' }, el('a', { href: '#', onclick: e => { e.preventDefault(); go('signin'); } }, '← Back to sign in'))];
  } else {
    const up = mode === 'signup'; if (up) Track.signup(); submitBtn.textContent = up ? 'Create account' : 'Sign in';
    submitBtn.onclick = () => busy(submitBtn, async () => {
      if (!email.value.trim() || !pw.value) throw new Error('Enter your email and password.');
      if (up) {
        if (pw.value.length < 8) throw new Error('Use a password with at least 8 characters.');
        if (Captcha.required() && !Captcha.token) throw new Error('Please complete the check above.');
        let r; try { r = await Auth.signUp(email.value.trim(), pw.value, name.value.trim(), Captcha.token); } finally { Captcha.reset(); }
        if (!r.signedIn) { go('signin', { text: 'Account created. Check your email and click the confirmation link, then sign in.', kind: 'ok' }); return; }
      } else { if (Captcha.required() && !Captcha.token) throw new Error('Please complete the check above.'); try { await Auth.signIn(email.value.trim(), pw.value, Captcha.token); } finally { Captcha.reset(); } }
      await finishAuth();
    });
    [email, pw, name].forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') submitBtn.click(); }));
    body = [el('div', { class: 'tagline' }, 'MANAGE. CREATE. PUBLISH.'), el('h2', {}, up ? 'Create your Mediary account' : 'Sign in to Mediary'), el('p', { class: 'muted small', style: 'margin-top:-4px' }, up ? 'Next you will create your media outlet, or join one you were invited to.' : 'Run your newsroom, team and graphics in one place.'), msg,
      up ? field('Name', name) : null, field('Email', email), field('Password', pw), submitBtn,
      el('div', { class: 'row', style: 'justify-content:space-between;margin-top:14px' }, el('a', { href: '#', class: 'small', onclick: e => { e.preventDefault(); go(up ? 'signin' : 'signup'); } }, up ? 'Have an account? Sign in' : 'New here? Create account'), up ? null : el('a', { href: '#', class: 'small', onclick: e => { e.preventDefault(); go('forgot'); } }, 'Forgot password?'))];
  }
  const capHost = el('div', { style: 'margin:10px 0;min-height:0' });
  if (mode !== 'recovery') { const i = body.indexOf(submitBtn); if (i > -1) body.splice(i, 0, capHost); }
  gateShell(...body);
  if (mode !== 'recovery') Captcha.mount(capHost);
}

/* ---------- outlet chooser / creator ---------- */
function readLegacyDb() { // old single-newsroom data (v1.0/v1.1) saved in this browser, read without creating anything
  return new Promise(res => {
    try {
      const rq = indexedDB.open('pulsepoint-newsroom'); rq.onupgradeneeded = () => rq.transaction.abort(); rq.onerror = () => res(null);
      rq.onsuccess = async () => {
        const db = rq.result, get = s => new Promise(r => { try { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => r(q.result); q.onerror = () => r([]); } catch (e) { r([]); } });
        const out = { stories: await get('stories'), graphics: await get('graphics'), kv: await get('kv') }; db.close(); res(out.stories.length || out.graphics.length ? out : null);
      };
    } catch (e) { res(null); }
  });
}
async function copyLegacyInto(legacy) {
  for (const s of legacy.stories) { delete s.rev; delete s.photoRemote; await DB.put('stories', s); }
  for (const g of legacy.graphics) { delete g.rev; await DB.put('graphics', g); }
  for (const k of legacy.kv) if (k.key === 'brand' || k.key === 'pulseDraft') await DB.put('kv', { key: k.key, value: k.value, updatedAt: Date.now() });
}
async function showOutlets(note) {
  const msg = el('div'), say = (t, kind) => msg.replaceChildren(t ? el('div', { class: kind === 'ok' ? 'okbox' : 'warnbox', style: 'margin:0 0 14px' }, t) : ''), busy = busyRun(say);
  if (note) say(note.text, note.kind);
  const legacy = await readLegacyDb(); // offered only when creating
  const nameIn = el('input', { placeholder: 'e.g. The Daily Courier' }), slugIn = el('input', { placeholder: 'daily-courier' }); let slugTouched = false;
  nameIn.addEventListener('input', () => { if (!slugTouched) slugIn.value = slug(nameIn.value).replace(/^graphic$/, ''); });
  slugIn.addEventListener('input', () => { slugTouched = true; });
  const copyBox = legacy ? el('input', { type: 'checkbox', id: 'copylegacy' }) : null;
  const createBtn = el('button', { class: 'btn pri', style: 'width:100%;justify-content:center;padding:11px' }, 'Create outlet');
  createBtn.onclick = () => busy(createBtn, async () => {
    const n = nameIn.value.trim(), sl = slugIn.value.trim().toLowerCase();
    if (n.length < 2) throw new Error('Give your outlet a name.'); if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(sl)) throw new Error('The outlet address needs 2–41 letters, numbers or dashes.');
    const o = await Org.create(n, sl).catch(er => { if (er.plan) Ent.upsell(er.message, er.plan); throw er; }); await openOutlet(o, copyBox && copyBox.checked ? legacy : null);
  });
  const rows = Org.list.map(o => el('button', { class: 'outlet-row', onclick: () => openOutlet(o) }, el('b', {}, o.name), el('span', { class: 'muted small', style: 'text-transform:capitalize' }, o.role + ' · /' + o.slug + (o.status === 'suspended' ? ' · suspended' : ''))));
  const inv = Org.invites.map(i => el('div', { class: 'outlet-row inv' }, el('div', {}, el('b', {}, i.name), el('div', { class: 'muted small' }, 'Invited as ' + i.role)),
    el('button', { class: 'btn sm pri', onclick: e => busy(e.target, async () => { const o = await Org.accept(i.id); await openOutlet(o); }) }, 'Join')));
  gateShell(el('h2', {}, Org.list.length ? 'Choose your outlet' : 'Set up your media outlet'),
    el('p', { class: 'muted small', style: 'margin-top:-4px' }, Auth.session.user.email), msg,
    Org.invites.length ? el('div', { style: 'margin-bottom:16px' }, el('h3', {}, 'Invitations'), ...inv) : null,
    Perm.isPlatformAdmin() ? el('div', { style: 'margin-bottom:16px' }, el('button', { class: 'btn pri', style: 'width:100%', onclick: () => openConsole() }, 'Open Owner Console')) : null,
    Org.list.length ? el('div', { style: 'margin-bottom:16px' }, el('h3', {}, 'Your outlets'), ...rows) : null,
    el('div', { class: 'card', style: 'padding:14px' }, el('h3', { style: 'margin-top:0' }, 'Create a new outlet'), el('p', { class: 'muted small' }, 'Each outlet has its own newsroom, team, brand and graphics, kept separate from every other outlet.'),
      field('Outlet name', nameIn), field('Outlet address', slugIn, 'letters, numbers, dashes'),
      legacy ? el('label', { style: 'display:flex;gap:9px;align-items:flex-start;margin:4px 0 12px' }, copyBox, el('span', { class: 'small' }, `Copy the ${legacy.stories.length} stories and ${legacy.graphics.length} graphics already saved in this browser into this outlet`)) : null, createBtn),
    el('p', { style: 'text-align:center;margin-top:12px' }, el('a', { href: '#', class: 'small', onclick: async e => { e.preventDefault(); await Auth.signOut(); location.reload(); } }, 'Sign out')));
}

function showBlocked(kind, org) { // a suspended person or outlet sees why, and what they can do next
  const mine = Auth.session && Auth.session.profile || {};
  gateShell(el('h2', {}, kind === 'account' ? 'Your account is suspended' : (org.name + ' is suspended')),
    el('p', { class: 'muted' }, kind === 'account' ? 'The platform owner has paused your access to Mediary. Your work has not been deleted.' : 'The platform owner has paused this outlet. Its stories and graphics have not been deleted, and its public pages are hidden until access is restored.'),
    kind === 'outlet' && org.reason ? el('div', { class: 'warnbox', style: 'margin:0 0 14px' }, el('b', {}, 'Reason: '), org.reason) : null,
    el('p', { class: 'small muted' }, 'Please contact the platform owner to have access restored.'),
    el('div', { class: 'row', style: 'gap:8px;margin-top:12px' },
      kind === 'outlet' && Org.list.length > 1 ? el('button', { class: 'btn', onclick: () => showOutlets() }, 'Choose another outlet') : null,
      Perm.isPlatformAdmin() ? el('button', { class: 'btn', onclick: () => openConsole() }, 'Open Owner Console') : null,
      el('button', { class: 'btn ghost', onclick: async () => { await Auth.signOut(); location.reload(); } }, 'Sign out')));
}
async function openConsole() {
  const g = $('#gate'); if (g) g.remove(); Org.current = Org.platformOutlet; Sync.reset(); Work.reset(); await DB.open(Org.dbName());
  Brand.current = clone(DEFAULT_BRAND); Stories.list = []; Graphics.list = []; Creative.list = []; Pulse.draft = Pulse.blank();
  document.title = 'Owner Console · Mediary'; history.replaceState(null, '', location.pathname + location.search + '#console'); startApp();
}
async function finishAuth() {
  await Auth.loadProfile(); await Org.load();
  if (Auth.session.profile && Auth.session.profile.suspended) { showBlocked('account'); return; }
  const o = Org.pick();
  if (o) await openOutlet(o); else await showOutlets();
}

/* ---------- start-up ---------- */
let appStarted = false;
async function openOutlet(org, legacyToCopy, keepHash) {
  if (org.status === 'suspended' && !org.platform) { showBlocked('outlet', org); return; }
  Org.current = org; if (Auth.session && !org.platform) Org.remember(org.id);
  Sync.reset(); Work.reset(); await DB.open(Org.dbName());
  Brand.current = clone(DEFAULT_BRAND); Stories.list = []; Graphics.list = []; Creative.list = []; Pulse.draft = Pulse.blank();
  try { if (legacyToCopy) await copyLegacyInto(legacyToCopy); await Brand.load(); await Stories.load(); await Graphics.load(); await Creative.load(); await Pulse.load(); } catch (e) { console.error(e); toast('Could not read saved data: ' + e.message, 'e'); }
  const g = $('#gate'); if (g) g.remove();
  if (typeof URL_MEMO !== 'undefined') URL_MEMO.clear();
  document.title = org.name + ' · Mediary';
  if (!keepHash) history.replaceState(null, '', location.pathname + location.search);
  startApp();
  if (Cloud.enabled() && Auth.session) Rest.rpc('touch_seen', {}).catch(() => { });
  if (typeof Bill !== 'undefined') Bill.handleReturn();
  if (typeof Notif !== 'undefined') Notif.start();
  Occasion.load(true);
}
async function startApp() {
  renderShell();
  Founding.loadAttr();
  Founding.attachRef().then(() => Founding.load()).then(() => { if (Founding.showNav()) { renderShell(); setActiveNav((location.hash.slice(1) || 'dashboard').split('/')[0]); } });
  if (!appStarted) { appStarted = true; window.addEventListener('hashchange', route); }
  route();
  if (Sync.ready()) {
    const done = await DB.get('kv', OPTS.migrated);
    if (!done && (Stories.list.length || Graphics.list.length)) {
      const ok = await confirmDialog('Upload this outlet’s work to the cloud?', `This browser holds ${Stories.list.length} stories and ${Graphics.list.length} graphics for ${Org.current.name}. Upload them so your whole team can see them? Anything already in the cloud is kept and merged.`, 'Upload and sync');
      if (!ok) { localStorage.setItem('pp_sync_paused_' + Org.current.id, '1'); toast('Cloud sync is paused. Use “Sync now” when you are ready.', 'w'); }
    }
    await DB.put('kv', { key: OPTS.migrated, value: true });
    Sync.start();
  }
}
async function boot() {
  renderShell();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  if (!Cloud.enabled()) { await openOutlet(Org.localOutlet, null, true); return; }
  Founding.captureRef();
  const arrived = Auth.handleHash(); if (!arrived) Auth.load();
  if (arrived === 'recovery') { showGate('recovery'); return; }
  if (Auth.session) {
    try { await Auth.token(); } catch (e) { window.__bootErr = 'token: ' + e.message + ' ' + e.status; if (!isNetErr(e) && [400, 401, 403].includes(e.status)) Auth.clear(); }
    if (Auth.session) { try { await Auth.loadProfile(); await Org.load(); } catch (e) { window.__bootErr = 'load: ' + e.message + ' ' + e.status; console.error(e); } }
  }
  if (!Auth.session) { showGate(Founding.pendingRef() || location.pathname === '/register' ? 'signup' : 'signin'); return; }
  if (Auth.session.profile && Auth.session.profile.suspended) { showBlocked('account'); return; }
  const o = Org.pick(); if (o) await openOutlet(o, null, true); else await showOutlets();
}

/* ---------- Team (outlet admins) ---------- */
async function viewTeam(m) {
  if (!Cloud.enabled()) { m.append(el('div', { class: 'card empty' }, el('h3', {}, 'Team accounts need cloud mode'))); return; }
  const org = Org.current, isAdmin = Perm.isOwner(), canInvite = Perm.canEdit(), me = Auth.session.user.id;
  m.append(pageHead('Team — ' + org.name, isAdmin ? 'Add people to this outlet and choose what they can do. Owners run the outlet, editors review and publish, contributors write and submit stories.' : 'Everyone with access to this outlet. Only the owner can change roles' + (canInvite ? '; you can invite contributors.' : '.'), [el('button', { class: 'btn', onclick: () => route() }, '⟳ Refresh')]));
  const box = el('div', { class: 'card', style: 'padding:6px 10px' }, el('div', { class: 'empty' }, 'Loading…')), invBox = el('div', { class: 'card', style: 'margin-top:16px' }); m.append(box, invBox);
  try {
    const ms = await Rest.get('memberships', 'select=user_id,role,created_at&org_id=eq.' + org.id + '&order=created_at.asc');
    const ids = ms.map(x => x.user_id), profs = ids.length ? await Rest.get('profiles', 'select=id,email,display_name&id=in.(' + ids.join(',') + ')') : [], pm = new Map(profs.map(p => [p.id, p]));
    const act = async (fn, okMsg) => { try { await fn(); toast(okMsg, 's'); route(); } catch (er) { toast(er.message, 'e'); if (er.plan) Ent.upsell(er.message, er.plan); route(); } };
    box.replaceChildren(el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Name'), el('th', {}, 'Email'), el('th', {}, 'Role'), el('th', {}, ''))), el('tbody', {}, ms.map(r => { const p = pm.get(r.user_id) || {};
      return el('tr', {}, el('td', {}, el('b', {}, p.display_name || '—'), r.user_id === me ? el('span', { class: 'muted small' }, '  (you)') : null), el('td', { class: 'muted' }, p.email || ''),
        el('td', { style: 'width:160px' }, isAdmin ? el('select', { onchange: e => act(async () => { await Rest.rpc('set_member_role', { org: org.id, target: r.user_id, new_role: e.target.value }); if (r.user_id === me) { await Org.load(); Org.current = Org.list.find(o => o.id === org.id) || Org.current; } }, `${p.email} is now ${e.target.value}`) }, ['owner', 'editor', 'contributor'].map(x => el('option', { value: x, selected: x === r.role }, x[0].toUpperCase() + x.slice(1)))) : el('span', { style: 'text-transform:capitalize' }, r.role)),
        el('td', { style: 'text-align:right' }, isAdmin || r.user_id === me ? el('button', { class: 'btn sm danger', onclick: async () => { if (await confirmDialog(r.user_id === me ? 'Leave this outlet?' : 'Remove ' + (p.email || 'this person') + '?', 'They lose access to this outlet’s newsroom. Stories and graphics stay.', r.user_id === me ? 'Leave' : 'Remove')) act(async () => { await Rest.rpc('remove_member', { org: org.id, target: r.user_id }); if (r.user_id === me) { location.reload(); } }, 'Removed'); } }, r.user_id === me ? 'Leave' : 'Remove') : null)); }))));
    if (canInvite) {
      const iv = await Rest.get('invites', 'select=id,email,role,created_at&org_id=eq.' + org.id + '&order=created_at.asc');
      const em = el('input', { type: 'email', placeholder: 'colleague@example.com' }), rl = el('select', {}, ...(isAdmin ? [['contributor', 'Contributor'], ['editor', 'Editor'], ['owner', 'Owner']] : [['contributor', 'Contributor']]).map(([v, l]) => el('option', { value: v }, l)));
      const add = el('button', { class: 'btn pri', onclick: () => act(async () => { const e = em.value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(e)) throw new Error('Enter a valid email address.'); await Rest.call('invites', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ org_id: org.id, email: e, role: rl.value, invited_by: me }) }); }, 'Invitation saved') }, 'Invite');
      invBox.replaceChildren(el('h3', {}, 'Invite someone'), el('p', { class: 'muted small' }, 'Mediary does not send an email yet. Tell them to create a Mediary account (or sign in) with exactly this email address, and the invitation will be waiting for them.'),
        el('div', { class: 'row' }, el('div', { style: 'flex:1' }, em), rl, add),
        iv.length ? el('div', { style: 'margin-top:12px' }, el('b', { class: 'small' }, 'Waiting to join'), ...iv.map(i => el('div', { class: 'row', style: 'justify-content:space-between;padding:6px 0' }, el('span', {}, i.email, el('span', { class: 'muted small', style: 'text-transform:capitalize' }, ' · ' + i.role)), el('button', { class: 'btn sm', onclick: () => act(() => Rest.del('invites', 'id', i.id), 'Invitation cancelled') }, 'Cancel')))) : null);
    } else invBox.remove();
  } catch (e) { box.replaceChildren(el('div', { class: 'empty' }, isNetErr(e) ? 'You are offline.' : e.message)); invBox.remove(); }
}
document.addEventListener('DOMContentLoaded', () => {
  Occasion.load();   // a temporary logo also shows on the sign-in screen
  // the "Opening Mediary…" cover goes as soon as there is something to use, and never stays longer than a few seconds
  const done = () => { const s = document.getElementById('starting'); if (s) s.remove(); };
  const t = setTimeout(done, 6000); boot().catch(e => console.error(e)).finally(() => { clearTimeout(t); done(); });
});
