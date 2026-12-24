/* ---------- Plans & entitlements (v1.10.0) ----------
   The database decides what a plan allows (limits, features, templates) and refuses anything beyond it.
   This file only READS that decision so the app can show locks, usage and upgrade prompts. With no plan data
   (not signed in, offline with nothing cached, or the database not yet updated) the app behaves as before. */
const PLAN_LIMITS = [
  ['max_owned_outlets', 'Outlets you own'], ['max_contributors', 'Contributors per outlet'], ['max_stories_month', 'Stories per month'],
  ['max_exports_month', 'Graphic exports per month'], ['max_editions_month', 'Frontpage editions per month'], ['storage_mb', 'Storage per outlet (MB)']];
const PLAN_FEATURES = [['studio', 'Graphic Studio'], ['frontpage', 'Frontpage'], ['assignments', 'Assignments'], ['meme', 'Meme Studio'], ['social', 'Social Posts'], ['collaboration', 'Collaboration (Editor role)']];
/* what the platform owner can switch off for everyone (Owner Console -> Features) */
const FEATURE_SWITCHES = [['studio', 'Graphic Studio'], ['frontpage', 'The Frontpage'], ['meme', 'Meme Studio'], ['social', 'Social Posts'], ['video', 'Video Studio'], ['news_graphics', 'News story graphics'], ['assignments', 'Assignments'], ['schedule', 'Publication schedule']];
const PAGE_FEATURE = { studio: 'studio', pulse: 'frontpage', meme: 'meme', social: 'social', video: 'video', editor: 'news_graphics', assignments: 'assignments', schedule: 'schedule' };
const BRAND_FULL_KEYS = ['logoAlt', 'fontHead', 'fontBody', 'headWeight', 'bodyWeight', 'cornerStyle', 'tagline', 'whatsapp', 'email'];
const brandLocked = k => BRAND_FULL_KEYS.includes(k) && typeof Ent !== 'undefined' && !Ent.brandFull();
const fmtNaira = kobo => '₦' + (Math.round(kobo) / 100).toLocaleString('en-NG');
const lagosMonthStartMs = () => { const n = new Date(Date.now() + 3600000); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), 1) - 3600000; };

Object.assign(Ent, {
  data: null,
  entKey() { return 'mt_ent_' + (Auth.session ? Auth.session.user.id : ''); },
  async refresh() {
    if (!Cloud.enabled() || !Auth.session) { this.data = null; return null; }
    try { this.data = await Rest.rpc('my_entitlements', {}); try { localStorage.setItem(this.entKey(), JSON.stringify(this.data)); } catch (e) { } }
    catch (e) {
      if (!isNetErr(e) && e.status !== 404) console.error('Ent.refresh', e);   // 404 = the database has not been updated to 1.10.0 yet
      if (e.status === 404) this.data = null; else { try { this.data = JSON.parse(localStorage.getItem(this.entKey()) || 'null'); } catch (e2) { this.data = null; } }
    }
    this.applySwitches(); return this.data;
  },
  off(k) { const e = this.e(); return !!(e && e.switched_off && e.switched_off.includes(k)); },
  /* menu items and shortcuts of switched-off features disappear */
  applySwitches() { FEATURE_SWITCHES.forEach(([k]) => document.body.classList.toggle('off-' + k, this.off(k))); },
  e() { const d = this.data, o = typeof Org !== 'undefined' ? Org.current : null; return d && o && d.orgs ? d.orgs[o.id] || null : null; },
  acct() { return this.data ? this.data.account : null; },
  lim(k) { const e = this.e(); return e && e.limits && e.limits[k] != null ? +e.limits[k] : null; },
  use(k) { const e = this.e(); return e && e.usage ? +e.usage[k] || 0 : 0; },
  planName() { const e = this.e(); return e ? e.plan_name : ''; },
  nextHint() { const e = this.e(); return e && e.next_plan ? 'upgrade:' + e.next_plan.id : 'contact'; },
  brandFull() { const e = this.e(); return !e || !e.features || (e.features.brand_kit || 'full') === 'full'; },
  feature(k) { const e = this.e(), v = e && e.features ? e.features[k] : undefined; return v === undefined ? true : v !== false && v !== 'false'; },
  tpl() { const e = this.e(); return e ? e.templates || {} : null; },
  planLayoutOk(key) { const t = this.tpl(); return !t || t.all === true || (t.studio || []).includes(key); },
  planStyleOk(kind, id) { const t = this.tpl(); return !t || t.all === true || (t[kind] || []).includes(+id); },
  newsStyleOk(id) { return this.planStyleOk('news', id); },
  storageFull() { const l = this.lim('storage_mb'); return l != null && this.use('storage_bytes') >= l * 1048576; },
  /* '' when another story may be created this month, otherwise the message to show. Counts what is on this device too, so offline drafts are included. */
  storyBlocked() {
    const l = this.lim('max_stories_month'); if (l == null || !Org.current) return '';
    const from = lagosMonthStartMs(), local = (typeof Stories !== 'undefined' ? Stories.list : []).filter(s => (s.createdAt || 0) >= from).length;
    const used = Math.max(this.use('stories_month'), local);
    return used >= l ? `Your ${this.planName()} plan allows ${l} stories a month for this outlet and ${used} have been created this month.` : '';
  },
  /* the same refusal the database gives, shown as a prompt that names the next plan */
  upsell(msg, hint) {
    if (document.querySelector('.modal-ov.upsell')) return;
    const nx = this.e() && this.e().next_plan, up = !ANDROID_APP && /^upgrade:/.test(hint || '');
    msg = storeText(msg);
    const ov = el('div', { class: 'modal-ov upsell' }), done = () => ov.remove();
    ov.append(el('div', { class: 'modal' }, el('h3', {}, 'Plan limit'), el('p', { class: 'muted' }, msg + (up && nx && !/Upgrade to/.test(msg) ? ' Upgrade to ' + nx.name + ' to continue.' : '')),
      el('div', { class: 'row end' }, el('button', { class: 'btn', onclick: done }, 'Not now'), el('button', { class: 'btn primary', onclick: () => { done(); App.go('plan'); } }, up ? 'See plans' : 'View my plan'))));
    document.body.append(ov); this.refresh();
  },
  upsellTemplate(name) { const p = this.planName() || 'current'; this.upsell(`${name} is not included in your ${p} plan.`, this.nextHint()); },
  /* called before every PNG/PDF download: the database counts the file or refuses it. Offline, or before the database update, exports are allowed. */
  async exportGate(kind, cfg, n) {
    if (!Cloud.enabled() || !Auth.session || !Org.current || Org.current.platform || !this.e()) return;
    const feature = kind === 'individual' ? 'news_graphics' : kind;
    if (this.off(feature)) { toast('This feature is switched off at the moment.', 'w'); throw new Error('This feature is switched off at the moment.'); }
    const ref = kind === 'studio' ? cfg.templateId : ((kind === 'individual' || kind === 'frontpage') && cfg.styleId != null ? String(cfg.styleId) : null);
    try { const r = await Rest.rpc('record_export', { org: Org.current.id, export_kind: kind, ref: ref || null, n: n || 1 }); const e = this.e(); if (e && e.usage && r && r.used != null) e.usage.exports_month = r.used; }
    catch (er) { if (isNetErr(er) || er.status === 404) return; if (er.plan) this.upsell(er.message, er.plan); throw er; }
  }
});
