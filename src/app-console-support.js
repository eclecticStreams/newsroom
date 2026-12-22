/* Mediary 1.21.0 — Owner Console: Support inbox and contact settings, and the Growth card for the Overview. */
const SUP_TOPICS = { payment: 'Payment or plan', account: 'My account', stories: 'Stories', graphics: 'Graphics', site: 'Public site', other: 'Something else' };

async function conSupport(host, _a, fail) {
  try {
    const cfg = await Con.get('support_public'); const f = { st: 'open', q: '' };
    const page = (off, lim) => Con.get('platform_support_page', { st: f.st, q: f.q, lim, off });
    const list = el('div'), head = el('div', { class: 'muted small', id: 'sup-count' });
    const pg = Pager.remote('con-support', 10, page, rows => paint(rows)), reload = () => pg.load(JSON.stringify(f)), reloadSoon = debounce(reload, 300);
    const email = el('input', { id: 'sc-email', value: cfg.email || '', placeholder: 'help@yourdomain.com' }), wa = el('input', { id: 'sc-wa', value: cfg.whatsapp || '', placeholder: '2348012345678' }), hrs = el('input', { id: 'sc-hours', value: cfg.hours || '', placeholder: 'Mon–Fri, 9am–5pm. We reply within one working day.' });
    const settings = el('div', { class: 'card' }, el('h3', {}, 'Support contact'),
      el('p', { class: 'muted small', style: 'margin:0 0 10px' }, 'Shown on the Help pages and the landing page. If you also set SUPPORT_EMAIL / SUPPORT_WHATSAPP in Vercel, those take priority.'),
      el('div', { class: 'cols2' }, field('Support email', email), field('WhatsApp number (digits with country code)', wa)), field('When you reply (optional)', hrs),
      el('button', { class: 'btn pri', id: 'sc-save', onclick: async () => { try { await Con.get('platform_support_config_save', { email: email.value, whatsapp: wa.value, hours: hrs.value }); toast('Support contact saved', 's'); } catch (e) { toast(e.message, 'e'); } } }, 'Save contact'));
    const act = async (fn, args, ok) => { try { await Con.get(fn, args); toast(ok, 's'); reload(); } catch (e) { toast(e.message, 'e'); } };
    const paint = rows => {
      head.textContent = pg.total ? pg.total + ' message' + (pg.total === 1 ? '' : 's') : '';
      pg.put(list, ...(rows.length ? rows.map(t => {
        const box = el('textarea', { rows: 3, placeholder: 'Write your reply. The person is notified, and emailed if their settings allow.', style: 'width:100%', 'data-reply': t.id });
        return el('div', { class: 'card sup-msg', 'data-id': t.id, style: 'margin-top:12px' },
          el('div', { class: 'row', style: 'justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center' }, el('b', {}, t.subject),
            el('span', {}, el('span', { class: 'chip' }, SUP_TOPICS[t.topic] || t.topic), ' ', el('span', { class: 'chip st-' + (t.status === 'open' ? 'pending' : t.status === 'answered' ? 'approved' : 'draft') }, t.status[0].toUpperCase() + t.status.slice(1)))),
          el('div', { class: 'muted small' }, t.email + (t.org_name ? ' · ' + t.org_name : '') + ' · ' + Con.ago(t.created_at)),
          el('p', { style: 'white-space:pre-wrap;margin:8px 0' }, t.body),
          t.reply ? el('div', { class: 'okbox', style: 'white-space:pre-wrap' }, el('b', {}, 'Your reply ' + Con.ago(t.replied_at) + ': '), t.reply) : null,
          el('div', { style: 'margin-top:8px' }, box),
          el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;margin-top:8px' },
            el('button', { class: 'btn sm pri', 'data-act': 'reply', onclick: () => act('platform_support_reply', { tid: t.id, msg: box.value, close: false }, 'Reply sent') }, 'Send reply'),
            el('button', { class: 'btn sm', 'data-act': 'replyclose', onclick: () => act('platform_support_reply', { tid: t.id, msg: box.value, close: true }, 'Reply sent and message closed') }, 'Reply and close'),
            t.status === 'closed' ? el('button', { class: 'btn sm', 'data-act': 'reopen', onclick: () => act('platform_support_status', { tid: t.id, st: 'open' }, 'Reopened') }, 'Reopen') : el('button', { class: 'btn sm', 'data-act': 'close', onclick: () => act('platform_support_status', { tid: t.id, st: 'closed' }, 'Closed') }, 'Close without reply')));
      }) : [el('div', { class: 'empty' }, f.st === 'open' && !f.q ? '✓ No open messages.' : 'No messages match.')]));
    };
    host.replaceChildren(settings, el('div', { class: 'toolbar', style: 'margin-top:16px' }, el('div', { class: 'grow' }, el('input', { id: 'sup-q', placeholder: 'Search messages, emails or outlets…', oninput: e => { f.q = e.target.value; reloadSoon(); } })),
      el('select', { id: 'sup-st', onchange: e => { f.st = e.target.value; reload(); } }, [['open', 'Open'], ['answered', 'Answered'], ['closed', 'Closed'], ['', 'All']].map(([v, l]) => el('option', { value: v }, l)))), head, list);
    reload();
  } catch (e) { fail(e); }
}

/* the growth card shown on the Overview: what happened in the last 30 days, and how far people got */
function conGrowthCard(g) {
  if (!g) return null;
  const v = g.views || {}, rows = [['Visited the home page', v.landing, 'Counts page loads, not people; search-engine robots can be included. No cookies, no tracking of individuals.'], ['Looked at pricing', v.pricing], ['Started to create an account', v.signup_start], ['Created an account', g.signups], ['Created an outlet', g.outlets], ['Wrote a first story', g.with_story, 'Of outlets created in this period'], ['Published a story', g.with_published, 'Of outlets created in this period'], ['Started a free trial', g.trials_started], ['Paid for the first time', g.first_payments]];
  const top = Math.max(1, ...rows.map(r => Number(r[1]) || 0));
  return el('div', { class: 'card', id: 'growth-card', style: 'margin-top:16px' }, el('h3', {}, 'Growth, last ' + g.days + ' days'),
    el('div', { style: 'display:grid;gap:6px;margin-top:8px' }, rows.map(([l, n, tip]) => el('div', { class: 'row', style: 'align-items:center;gap:10px', title: tip || '' },
      el('div', { style: 'flex:0 0 210px;font-size:14px' }, l), el('div', { style: 'flex:1;background:var(--line,#e4e4df);border-radius:4px;height:14px;overflow:hidden' }, el('div', { style: 'height:100%;background:var(--v,#5b3df5);width:' + Math.round((Number(n) || 0) / top * 100) + '%' })), el('b', { style: 'flex:0 0 52px;text-align:right', 'data-g': l }, Number(n) || 0)))),
    el('div', { class: 'muted small', style: 'margin-top:10px' }, 'Revenue in this period: ' + fmtNaira(g.revenue_kobo || 0) + '. Visits are counted without cookies or any personal data.'));
}
