/* ---------- Billing (v1.12.0) ----------
   Paying, renewing, cancelling and receipts. The browser only asks; the database decides the price and records everything, and a payment is
   believed only after the Mediary server has asked Paystack about it (api/billing.js, api/paystack-webhook.js). Nothing here activates a plan. */
const BILL_STATUS = { free: 'Free', pending: 'Pending', active: 'Active', past_due: 'Past due', cancelled: 'Cancelled', expired: 'Expired', suspended: 'Suspended', success: 'Paid', failed: 'Failed', abandoned: 'Not completed', review: 'Needs a check' };
const fmtDay = iso => iso ? new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }) : '';
const cycleName = c => c === 'annual' ? 'annual' : 'monthly';
const planPrice = (p, cyc) => cyc === 'annual' ? (p.promo_annual_kobo != null ? p.promo_annual_kobo : p.price_annual_kobo) : (p.promo_monthly_kobo != null ? p.promo_monthly_kobo : p.price_monthly_kobo);

const Bill = {
  data: null,
  async load() {
    if (!Cloud.enabled() || !Auth.session) { this.data = null; return null; }
    try { this.data = await Rest.rpc('my_billing', {}); }
    catch (e) { this.data = null; if (!isNetErr(e) && e.status !== 404) console.error('Bill.load', e); }   // 404 = the database has not been updated to 1.12.0 yet
    return this.data;
  },
  async api(body) { return httpJson('/api/billing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, await Auth.token()); },
  sub() { return this.data ? this.data.subscription : null; },
  paid() { const s = this.sub(); return !!s && s.source !== 'trial' && ['active', 'past_due', 'cancelled'].includes(s.status); },
  onTrial() { const t = this.data && this.data.trial; return !!(t && t.on_trial); },
  canPay() { return !!this.data && this.data.online_payment && !(this.sub() && this.sub().complimentary); },

  /* what each plan card offers, given the person's current plan */
  actions(p, a) {
    if (!(p.price_monthly_kobo > 0)) return null;
    const s = this.sub();
    if (!this.data) return null;
    if (s && s.complimentary) return el('p', { class: 'muted small' }, 'Complimentary access: nothing to pay.');
    if (!this.data.online_payment) return el('p', { class: 'muted small' }, 'Online payment is not switched on yet. Message the Mediary team to change plan.');
    const same = this.paid() && s.plan_id === p.id, up = !this.paid() || p.sort > (a.sort == null ? 0 : a.sort);
    const mk = cyc => { const price = planPrice(p, cyc); if (!(price > 0)) return null;
      const label = (same ? 'Renew ' : up ? (this.onTrial() ? 'Choose ' : 'Upgrade ') : 'Switch at renewal: ') + cycleName(cyc) + ' · ' + fmtNaira(price);
      return el('button', { class: 'btn' + (up || same ? ' pri' : ''), style: 'width:100%;margin-top:6px', onclick: () => Bill.review(p, cyc, same ? 'renewal' : up ? 'upgrade' : 'downgrade', a) }, label); };
    const note = p.price_annual_kobo && p.price_monthly_kobo ? Math.round((12 * p.price_monthly_kobo - p.price_annual_kobo) / p.price_monthly_kobo) : 0;
    return el('div', {}, mk('monthly'), mk('annual'), note > 0 ? el('div', { class: 'muted small', style: 'margin-top:4px' }, 'Annual saves ' + note + ' months') : null);
  },

  /* the review step: price, credit for unused time, what happens, nothing is charged until Paystack.
     The numbers come from the database (billing_quote), the same function checkout uses, so this screen cannot disagree with what is charged. */
  async review(p, cyc, kind, a, code) {
    const s = this.sub(), len = cyc === 'annual' ? 'a year' : 'a month';
    let q = null, codeErr = ''; try { q = await Rest.rpc('billing_quote', code ? { plan: p.id, cyc, promo: code } : { plan: p.id, cyc }); } catch (e) {
      if (code) { codeErr = e.message; code = ''; try { q = await Rest.rpc('billing_quote', { plan: p.id, cyc }); } catch (e2) { toast(e2.message, 'e'); return; } }
      else if (e.status && e.status !== 404) { toast(e.message, 'e'); return; } }   // 404: database not yet on 1.14.0, so no credit is shown
    const price = q ? +q.price_kobo : planPrice(p, cyc), fdisc = q ? +q.founding_kobo || 0 : 0, rdisc = q ? +q.reward_kobo || 0 : 0, pdisc = q ? +q.promo_kobo || 0 : 0, credit = q ? +q.credit_kobo || 0 : 0, charge = q ? +q.charge_kobo : price; if (q) kind = q.kind;
    const ov = el('div', { class: 'modal-ov' }), done = () => ov.remove(), msg = el('div', { class: 'small', style: 'margin-top:8px;color:#ff9aa3' });
    const auto = el('input', { type: 'checkbox' });
    const d = Bill.data, hasCard = !!(d && d.subscription && d.subscription.method);
    const pts = [kind === 'downgrade' ? null : 'One payment covers ' + len + ' of ' + p.name + '. ' + 'Unless you tick the box below, Mediary does not charge you again by itself: you renew from this page before it ends.',
      kind === 'downgrade' ? 'Nothing is charged now. ' + p.name + ' starts when your current period ends' + (s && s.period_end ? ' (' + fmtDay(s.period_end) + ')' : '') + ', and you pay then. Until then you keep everything you have.'
        : kind === 'upgrade' && this.paid() ? 'It starts today, with a fresh ' + (cyc === 'annual' ? 'year' : 'month') + '. ' + (credit > 0 ? 'The paid time you have not used yet on your current plan is taken off the price.' : 'There is no unused paid time to credit.')
        : kind === 'renewal' ? 'The new period is added after your current one, so you lose no time.' : 'It starts as soon as the payment is confirmed.',
      'If a period ends without renewal you keep 7 days to renew, and nothing is ever deleted: Free limits simply apply.',
      q && q.from_trial ? 'You are on a free trial. Paying starts your plan today; the days left on your trial are not added.' : null,
      kind === 'downgrade' ? null : 'You pay on Paystack\'s secure page. Mediary never sees your card details.'].filter(Boolean);
    const sum = !q || kind === 'downgrade' ? null : el('table', { class: 'mtable', style: 'margin:0 0 10px;width:100%' }, el('tbody', {},
      el('tr', {}, el('td', {}, p.name + ' (' + cycleName(cyc) + ')'), el('td', { style: 'text-align:right' }, fmtNaira(price))),
      fdisc > 0 ? el('tr', { id: 'rv-founding' }, el('td', {}, 'Founding Partner discount (' + q.founding_pct + '%)'), el('td', { style: 'text-align:right' }, '− ' + fmtNaira(fdisc))) : null,
      rdisc > 0 ? el('tr', { id: 'rv-reward' }, el('td', {}, 'Referral reward'), el('td', { style: 'text-align:right' }, '− ' + fmtNaira(rdisc))) : null,
      pdisc > 0 ? el('tr', { id: 'rv-promo' }, el('td', {}, 'Code ' + q.promo_code + ' (' + q.promo_label + ')'), el('td', { style: 'text-align:right' }, '− ' + fmtNaira(pdisc))) : null,
      credit > 0 ? el('tr', {}, el('td', {}, 'Credit for unused time on your current plan'), el('td', { style: 'text-align:right' }, '− ' + fmtNaira(credit))) : null,
      el('tr', {}, el('td', {}, el('b', {}, 'To pay today')), el('td', { style: 'text-align:right' }, el('b', {}, fmtNaira(charge))))));
    const capNote = q && credit > 0 && kind === 'upgrade' && credit + 10000 >= price ? el('p', { class: 'muted small', style: 'margin:0 0 8px' }, 'Your remaining credit is more than this plan costs. Credit beyond the price is not carried over, and the smallest payment we can take is ' + fmtNaira(10000) + '.') : null;
    const opt = kind === 'downgrade' || !q ? null : el('label', { class: 'small', style: 'display:flex;gap:8px;align-items:flex-start;margin:10px 0;cursor:pointer' }, auto,
      el('span', {}, el('b', {}, 'Renew automatically with this card'), el('span', { class: 'muted' }, ' (optional). Off unless you tick it. We email you 3 days before each charge, and you can switch it off or remove the card any time on this page. Card payment only.' + (hasCard ? ' This replaces your saved card.' : ''))));
    // promo code: only for a first payment (the database decides; a refused code shows its reason here and the price stays as it was)
    const cin = el('input', { id: 'promo-in', placeholder: 'Promo code', autocomplete: 'off', style: 'text-transform:uppercase;max-width:200px' }), cmsg = el('div', { class: 'small', id: 'promo-msg', style: 'margin-top:4px;color:#ff9aa3' }, codeErr);
    const promoBox = !q || kind !== 'new' || fdisc > 0 || rdisc > 0 ? null : pdisc > 0 ? el('div', { class: 'small', style: 'margin:0 0 10px' }, el('span', { class: 'chip pub' }, 'Code applied'), ' ', el('a', { href: '#', id: 'promo-remove', onclick: ev => { ev.preventDefault(); done(); Bill.review(p, cyc, kind, a); } }, 'Remove code'))
      : el('div', { style: 'margin:0 0 10px' }, el('div', { class: 'row', style: 'gap:8px;align-items:center' }, cin, el('button', { class: 'btn sm', id: 'promo-apply', onclick: () => { const v = cin.value.trim(); if (!v) { cmsg.textContent = 'Type your code first'; return; } done(); Bill.review(p, cyc, kind, a, v); } }, 'Apply')), cmsg);
    const label = kind === 'downgrade' ? 'Schedule the change' : 'Pay ' + fmtNaira(charge) + ' with Paystack';
    const go = el('button', { class: 'btn pri', onclick: async () => {
      go.disabled = true; go.textContent = 'Please wait…'; msg.textContent = '';
      try {
        const r = await Bill.api({ op: 'checkout', plan: p.id, cycle: cyc, auto_renew: !!auto.checked, promo: pdisc > 0 ? q.promo_code : undefined });
        if (r.scheduled) { done(); toast('Scheduled: ' + p.name + ' starts when your current period ends', 's'); await Bill.load(); route(); return; }
        try { localStorage.setItem('mt_pay_ref', r.reference); } catch (e) { }
        location.href = r.url;
      } catch (er) { go.disabled = false; go.textContent = label; msg.textContent = er.net ? 'You appear to be offline.' : er.message; }
    } }, label);
    ov.append(el('div', { class: 'modal' }, el('h3', {}, kind === 'renewal' ? 'Renew ' + p.name : kind === 'downgrade' ? 'Switch to ' + p.name + ' at renewal' : 'Choose ' + p.name),
      el('div', { style: 'margin:6px 0 10px' }, el('span', { class: 'price' }, fmtNaira(kind === 'downgrade' ? price : charge)), el('span', { class: 'muted' }, ' ' + (kind === 'downgrade' ? (cyc === 'annual' ? 'per year, when it starts' : 'per month, when it starts') : 'today' + (credit > 0 ? '' : ' · ' + (cyc === 'annual' ? 'per year' : 'per month')))), p.promo_label ? el('span', { class: 'chip', style: 'margin-left:8px' }, p.promo_label) : null),
      sum, capNote, promoBox, el('ul', { class: 'small muted', style: 'padding-left:18px;margin:0 0 10px' }, ...pts.map(t => el('li', { style: 'margin:4px 0' }, t))), opt, msg,
      el('div', { class: 'row end', style: 'margin-top:12px' }, el('button', { class: 'btn', onclick: done }, 'Not now'), go)));
    document.body.append(ov);
  },

  /* automatic renewal controls (the card itself is held only by Paystack and the server; the browser sees brand and last 4 digits) */
  async setAuto(on) { try { await Rest.rpc('billing_set_auto_renew', { on_: !!on }); toast(on ? 'Automatic renewal is on' : 'Automatic renewal is off', 's'); await Bill.load(); route(); } catch (er) { toast(er.message, 'e'); } },
  async removeCard() {
    const m = this.sub() && this.sub().method; if (!m) return;
    if (!await confirmDialog('Remove your saved ' + (m.brand || 'card') + (m.last4 ? ' ending ' + m.last4 : '') + '?', 'Automatic renewal will be switched off and Paystack will be told to forget this card. Your plan stays active until its end date; you can renew by hand from this page.', 'Remove card')) return;
    try { await Rest.rpc('billing_remove_method', {}); try { await Bill.api({ op: 'cards_sync' }); } catch (e) { } toast('Card removed', 's'); await Bill.load(); route(); } catch (er) { toast(er.message, 'e'); }
  },

  async cancel() {
    const s = this.sub(); if (!s) return;
    if (!await confirmDialog('Cancel ' + s.plan_name + '?', 'You keep ' + s.plan_name + (s.period_end ? ' until ' + fmtDay(s.period_end) : ' to the end of the paid period') + ', then Free limits apply. Nothing is deleted, and you can change your mind before then.', 'Cancel subscription')) return;
    try { await Rest.rpc('billing_cancel', {}); toast('Subscription cancelled', 's'); await Bill.load(); await Ent.refresh(); route(); } catch (er) { toast(er.message, 'e'); }
  },
  async resume() { try { await Rest.rpc('billing_resume', {}); toast('Your plan will continue', 's'); await Bill.load(); await Ent.refresh(); route(); } catch (er) { toast(er.message, 'e'); } },

  /* coming back from Paystack: ask the server to check (Paystack decides, not this page), a few times while it is still processing */
  async handleReturn() {
    if (this.returning || !Cloud.enabled() || !Auth.session) return;
    let ref = null; try { const q = new URLSearchParams(location.search); ref = q.get('reference') || q.get('trxref'); } catch (e) { }
    if (!ref || !/^MED-[A-Z0-9]{6,40}$/.test(ref)) { try { localStorage.removeItem('mt_pay_ref'); } catch (e) { } return; }
    this.returning = true;
    try { history.replaceState(null, '', location.pathname + '#plan'); localStorage.removeItem('mt_pay_ref'); } catch (e) { }
    const box = el('div', { class: 'modal' }, el('h3', {}, 'Confirming your payment…'), el('p', { class: 'muted' }, 'Checking with Paystack. This takes a few seconds.'));
    const ov = el('div', { class: 'modal-ov' }, box); document.body.append(ov);
    const close = () => ov.remove(); let r = null, err = null;
    for (let i = 0; i < 5; i++) {
      try { r = await Bill.api({ op: 'verify', reference: ref }); err = null; if (r.status !== 'pending') break; } catch (e) { err = e; if (e.status && e.status < 500) break; }
      await new Promise(ok => setTimeout(ok, 2500));
    }
    const say = (t, m, ok) => { box.replaceChildren(el('h3', {}, t), el('p', { class: 'muted' }, m), el('div', { class: 'row end' }, el('button', { class: 'btn pri', onclick: () => { close(); go(); } }, ok ? 'See my plan' : 'Close'))); };
    const go = async () => { await Bill.load(); await Ent.refresh(); if (location.hash === '#plan') route(); else App.go('plan'); };
    this.returning = false;
    if (r && r.status === 'success') { say('Payment received', 'Your plan is active' + (r.period_end ? ' until ' + fmtDay(r.period_end) : '') + '. Receipt ' + (r.receipt_no || '') + ' is on your Plan page.', true); await Bill.load(); await Ent.refresh(); }
    else if (r && r.status === 'review') say('We are checking your payment', 'Paystack reported an amount that does not match this order, so nothing was activated. Please send the Mediary team this reference: ' + ref, false);
    else if (r && (r.status === 'failed' || r.status === 'abandoned')) say('Payment not completed', 'Paystack did not complete this payment, so your plan has not changed. You can try again from the Plan page.', false);
    else if (r && r.status === 'pending') say('Still processing', 'Paystack is still processing this payment. Your plan switches on automatically as soon as it is confirmed; check the Plan page in a few minutes. Reference: ' + ref, false);
    else say('Could not confirm yet', (err && err.net ? 'You appear to be offline. ' : '') + 'If you paid, your plan switches on automatically once Paystack confirms it. Reference: ' + ref, false);
  },

  receipt(py) {
    const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to open the receipt', 'e'); return; }
    const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const rows = [['Receipt number', py.receipt_no], ['Date paid', fmtDay(py.paid_at)], ['Account', py.email], ['Plan', py.plan_name + ' (' + cycleName(py.cycle) + ')'], ['Period covered', fmtDay(py.period_start) + ' to ' + fmtDay(py.period_end)],
      ].concat(py.credit_kobo > 0 || py.founding_kobo > 0 || py.reward_kobo > 0 || py.promo_kobo > 0 ? [['Plan price', fmtNaira(+py.amount_kobo + +py.credit_kobo + +(py.founding_kobo || 0) + +(py.reward_kobo || 0) + +(py.promo_kobo || 0))]].concat(py.promo_kobo > 0 ? [['Promo code ' + py.promo_code, '− ' + fmtNaira(py.promo_kobo)]] : [], py.founding_kobo > 0 ? [['Founding Partner discount', '− ' + fmtNaira(py.founding_kobo)]] : [], py.reward_kobo > 0 ? [['Referral reward', '− ' + fmtNaira(py.reward_kobo)]] : [], py.credit_kobo > 0 ? [['Credit for unused time', '− ' + fmtNaira(py.credit_kobo)]] : []) : [], [['Amount paid', fmtNaira(py.amount_kobo)], ['Paid with', py.channel === 'bank_transfer' ? 'Bank transfer (confirmed by Mediary)' : 'Paystack' + (py.channel ? ' (' + py.channel + ')' : '')], ['Payment reference', py.reference]]);
    w.document.write('<!doctype html><meta charset="utf-8"><title>Receipt ' + esc(py.receipt_no) + '</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:560px;margin:40px auto;padding:0 20px;color:#111}h1{margin:0 0 4px;font-size:24px}table{width:100%;border-collapse:collapse;margin-top:18px}td{padding:9px 0;border-bottom:1px solid #ddd;vertical-align:top}td:first-child{color:#555;width:42%}button{margin-top:20px;padding:9px 16px;font-size:14px}@media print{button{display:none}}</style><h1>Mediary</h1><div style="color:#555">Payment receipt</div><table>' +
      rows.map(([k, v]) => '<tr><td>' + esc(k) + '</td><td>' + esc(v) + '</td></tr>').join('') + '</table><p style="color:#555;font-size:13px;margin-top:18px">This receipt was generated by Mediary for a payment received by Mediary. Amounts are in Nigerian naira.</p><button onclick="print()">Print or save as PDF</button>');
    w.document.close();
  },

  /* the free-trial offer (only when the database says this account can have one) */
  trialCard() {
    const T = this.data && this.data.trial; if (!T || !T.available) return null;
    const go = el('button', { class: 'btn pri', id: 'trial-start', onclick: async () => { go.disabled = true; try { await Rest.rpc('trial_start', {}); toast('Your free trial has started', 's'); await Bill.load(); await Ent.refresh(); route(); } catch (e) { toast(e.message, 'e'); go.disabled = false; } } }, 'Start my ' + T.days + '-day free trial');
    return el('div', { class: 'card', id: 'trial-offer' }, el('h3', { style: 'margin-top:0' }, 'Try ' + T.plan_name + ' free for ' + T.days + ' days'),
      el('p', { class: 'muted', style: 'margin:0 0 10px' }, 'No card needed and nothing to cancel. You get everything in ' + T.plan_name + ' right away. When the ' + T.days + ' days end you go back to Free; your outlets, stories and files stay. One free trial per account.'), go);
  },

  /* the Billing card on the Plan page */
  card(a, plans) {
    const D = this.data; if (!D) return null; const s = D.subscription, pays = D.payments || [];
    let head, body = null, btns = [];
    if (!D.online_payment && !(s && s.complimentary)) head = el('div', { class: 'banner' }, 'Online payment is not switched on for this Mediary yet, so plans are changed by the Mediary team. Message us to change plan.');
    if (s && s.complimentary) body = el('p', { style: 'margin:0' }, el('b', {}, s.plan_name), ' (complimentary). Nothing to pay and nothing to renew; the Mediary team set this up for your account.');
    else if (s && s.source === 'trial' && D.trial && D.trial.on_trial) {
      const left = Math.max(0, Math.ceil((new Date(D.trial.ends_at) - Date.now()) / 86400000));
      body = el('div', { id: 'trial-state' }, el('p', { style: 'margin:0' }, el('span', { class: 'chip mp' }, 'Free trial'), ' ', el('b', {}, s.plan_name), ' is open until ', el('b', {}, fmtDay(D.trial.ends_at)), ' (' + left + ' day' + (left === 1 ? '' : 's') + ' left).'),
        el('p', { class: 'muted small', style: 'margin:6px 0 0' }, 'No card is on file and nothing will be charged. Choose a plan below to keep ' + s.plan_name + ' or move up; if you do nothing you return to Free and nothing is deleted.'));
    } else if (s && s.source === 'trial') {
      body = el('p', { id: 'trial-state', style: 'margin:0' }, 'Your free trial of ', el('b', {}, s.plan_name), ' ended on ' + fmtDay(s.period_end) + ', so Free limits apply. Nothing was deleted. Choose a plan below to carry on.');
    } else if (s && s.status === 'active') {
      body = el('div', {}, el('p', { style: 'margin:0' }, el('b', {}, s.plan_name), ' · ' + cycleName(s.cycle) + ' · paid until ', el('b', {}, fmtDay(s.period_end))),
        s.auto_renew && s.method ? el('p', { style: 'margin:6px 0 0' }, el('span', { class: 'chip pub' }, 'Automatic renewal on'), ' We will charge your ' + (s.method.brand || 'card') + ' ending ' + (s.method.last4 || '····') + ' on ' + fmtDay(s.period_end) + ' and email you 3 days before.')
          : el('p', { class: 'muted small', style: 'margin:6px 0 0' }, 'Mediary does not charge you automatically. Renew before this date to keep ' + s.plan_name + (s.method ? '. Your saved card is not used while automatic renewal is off.' : '.')),
        s.auto_failures > 0 && s.auto_renew ? el('p', { class: 'small', style: 'margin:6px 0 0;color:#ffb36b' }, 'The last automatic charge did not go through. We will try again; you can also renew now from the plan list below.') : null,
        s.pending_plan_id ? el('p', { style: 'margin:8px 0 0' }, el('span', { class: 'chip' }, 'Scheduled'), ' Switching to ', el('b', {}, s.pending_plan_name), ' (' + cycleName(s.pending_cycle) + ') on ' + fmtDay(s.period_end) + '. You pay then.') : null);
      if (s.method) { btns.push(el('button', { class: 'btn', onclick: () => Bill.setAuto(!s.auto_renew) }, s.auto_renew ? 'Turn off automatic renewal' : 'Turn on automatic renewal')); btns.push(el('button', { class: 'btn ghost', onclick: () => Bill.removeCard() }, 'Remove saved card')); }
      if (s.pending_plan_id) btns.push(el('button', { class: 'btn', onclick: () => Bill.resume() }, 'Keep ' + s.plan_name)); else btns.push(el('button', { class: 'btn ghost', onclick: () => Bill.cancel() }, 'Cancel subscription'));
    } else if (s && s.status === 'cancelled') {
      body = el('p', { style: 'margin:0' }, el('b', {}, s.plan_name), ' is cancelled. You keep it until ', el('b', {}, fmtDay(s.period_end)), ', then Free limits apply. Your content stays.');
      btns.push(el('button', { class: 'btn pri', onclick: () => Bill.resume() }, 'Keep my plan'));
    } else if (s && s.status === 'past_due') {
      const until = new Date(new Date(s.period_end).getTime() + (s.grace_days || 7) * 86400000).toISOString();
      body = el('p', { style: 'margin:0' }, el('b', {}, s.plan_name), ' ended on ' + fmtDay(s.period_end) + '. Everything still works until ', el('b', {}, fmtDay(until)), '; renew before then to keep ' + s.plan_name + '.');
    } else if (s && s.status === 'expired') {
      body = el('p', { style: 'margin:0' }, 'Your ', el('b', {}, s.plan_name), ' subscription ended on ' + fmtDay(s.period_end) + ', so Free limits apply. Nothing was deleted. Choose a plan below to carry on.');
    } else body = el('p', { style: 'margin:0' }, 'You are on the ', el('b', {}, 'Free'), ' plan. Choose a plan below when you need more.');
    const hist = pays.length ? el('div', { style: 'overflow-x:auto;margin-top:12px' }, el('table', { class: 'mtable' }, el('thead', {}, el('tr', {}, ['Date', 'Plan', 'Amount', 'Status', ''].map(h => el('th', {}, h)))),
      el('tbody', {}, pays.map(py => el('tr', {}, el('td', {}, fmtDay(py.paid_at || py.created_at)), el('td', {}, py.plan_name + ' · ' + cycleName(py.cycle), py.auto ? el('span', { class: 'chip', style: 'margin-left:6px' }, 'Auto') : null), el('td', {}, fmtNaira(py.amount_kobo)),
        el('td', {}, el('span', { class: 'chip' + (py.status === 'success' ? ' pub' : py.status === 'review' ? ' mp' : '') }, BILL_STATUS[py.status] || py.status), py.status === 'review' ? el('div', { class: 'muted small' }, 'Contact us with ' + py.reference) : null),
        el('td', {}, py.status === 'success' ? el('button', { class: 'btn sm ghost', onclick: () => Bill.receipt(py) }, 'Receipt') : null)))))) : null;
    return el('div', { class: 'card' }, el('h3', { style: 'margin-top:0' }, 'Your subscription'), el('div', { class: 'muted small', style: 'margin-bottom:8px' }, 'Your plan belongs to your account and applies to every outlet you own. Being invited to other outlets never uses it.'),
      head, body, btns.length ? el('div', { class: 'row', style: 'margin-top:10px' }, ...btns) : null, hist ? [el('h4', { style: 'margin:16px 0 0' }, 'Payments'), hist] : null);
  }
};
