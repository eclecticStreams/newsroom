/* ---------- Paging for long lists (v1.15.1) ----------
   Lists show one page at a time (10, 25, 50 or 100 rows, remembered per list on this device), so a long story list, graphics library or console table
   stays quick. Changing a filter or search goes back to page 1. The bar is hidden when everything fits on one small page.
   Usage inside a paint(): const L = pg.apply(filteredList, paint, JSON.stringify(filters)); ... pg.put(box, content) puts the page bar under the content. */
const Pager = {
  sizes: [10, 25, 50, 100],
  make(key, size) {
    let ps = size || 25; try { const v = +localStorage.getItem('mediary_ps_' + key); if (Pager.sizes.includes(v)) ps = v; } catch (e) { }
    const P = { page: 0, size: ps, sig: null, total: 0, repaint: null, bar: el('div', { class: 'pager' }) };
    P.go = n => { P.page = Math.max(0, n); if (P.repaint) P.repaint(); };
    P.draw = (pages, a, n) => {
      if (P.total <= Pager.sizes[0]) { P.bar.replaceChildren(); return; }
      P.bar.replaceChildren(
        el('span', { class: 'muted small pg-info' }, 'Showing ' + (a + 1) + '–' + (a + n) + ' of ' + P.total),
        el('span', { class: 'pg-ctl' },
          el('button', { class: 'btn sm pg-prev', 'aria-label': 'Previous page', disabled: P.page <= 0, onclick: () => P.go(P.page - 1) }, '‹ Prev'),
          el('span', { class: 'small pg-page' }, 'Page ' + (P.page + 1) + ' of ' + pages),
          el('button', { class: 'btn sm pg-next', 'aria-label': 'Next page', disabled: P.page >= pages - 1, onclick: () => P.go(P.page + 1) }, 'Next ›'),
          el('select', { class: 'pg-size', 'aria-label': 'Rows per page', onchange: e => { P.size = +e.target.value; P.page = 0; try { localStorage.setItem('mediary_ps_' + key, String(P.size)); } catch (x) { } if (P.repaint) P.repaint(); } },
            Pager.sizes.map(s => el('option', { value: s, selected: s === P.size }, s + ' per page')))));
    };
    P.apply = (list, repaint, sig) => {
      if (sig !== undefined && sig !== P.sig) { P.sig = sig; P.page = 0; }
      P.repaint = repaint; P.total = list.length;
      const pages = Math.max(1, Math.ceil(list.length / P.size)); if (P.page >= pages) P.page = pages - 1;
      const a = P.page * P.size, items = list.slice(a, a + P.size); P.draw(pages, a, items.length); return items;
    };
    P.put = (box, ...kids) => box.replaceChildren(...kids, P.bar);
    return P;
  }
};

/* ---------- Server-side paging (v1.19.0) ----------
   For very large lists the database does the filtering, sorting and slicing and returns ONE page plus the total, so nothing big is downloaded.
   Usage: const pg = Pager.remote('key', 25, (off, lim) => Rest.rpc('fn', { ..., lim, off }), rows => paint(rows));  pg.put(box, content);  pg.load(JSON.stringify(filters)) after a filter changes (goes back to page 1), pg.load() to refresh.
   pg.all(fetch) collects every page (200 at a time, at most 5000 rows) for a CSV export. A slower earlier answer never overwrites a newer one. */
Pager.remote = function (key, size, fetcher, onRows) {
  const P = Pager.make(key, size); let seq = 0; P.rows = []; P.error = null;
  P.load = async function (sig) {
    if (sig !== undefined && sig !== P.sig) { P.sig = sig; P.page = 0; }
    const my = ++seq;
    try {
      const r = await fetcher(P.page * P.size, P.size); if (my !== seq) return;
      const total = Number(r.total) || 0, pages = Math.max(1, Math.ceil(total / P.size));
      if (P.page >= pages && P.page > 0) { P.page = pages - 1; return P.load(); }   // the list shrank (a row was removed): step back
      P.total = total; P.rows = r.rows || []; P.error = null; P.draw(pages, P.page * P.size, P.rows.length); onRows(P.rows);
    } catch (e) { if (my === seq) { P.error = e; toast(e.message || 'Could not load this list', 'e'); } }
  };
  P.repaint = () => P.load();
  P.all = async function (fetch, cap) {
    const out = [], max = cap || 5000; let total = Infinity;
    for (let off = 0; off < Math.min(total, max); off += 200) { const r = await fetch(off, 200); total = Number(r.total) || 0; out.push(...(r.rows || [])); if (!(r.rows || []).length) break; }
    return out;
  };
  return P;
};

