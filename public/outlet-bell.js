/* The bell on an outlet's public site (1.39.0): counts what is new since this reader last opened it. Nothing leaves the device. */
(function () {
  var bell = document.querySelector('details.bell'); if (!bell) return;
  var key = 'mb:' + bell.getAttribute('data-outlet'), badge = bell.querySelector('.bcount'), items = [].slice.call(bell.querySelectorAll('li[data-at]'));
  var at = function (li) { return Number(li.getAttribute('data-at')) || 0; };
  var seen = null; try { seen = localStorage.getItem(key); } catch (e) { }
  // a first visit counts the editors' notices only, not every story already there
  var fresh = items.filter(function (li) { return seen === null ? li.classList.contains('note') : at(li) > Number(seen); });
  fresh.forEach(function (li) { li.classList.add('new'); });
  if (badge) { badge.textContent = fresh.length > 9 ? '9+' : String(fresh.length); badge.hidden = !fresh.length; }
  bell.addEventListener('toggle', function () {
    if (!bell.open) return;
    if (badge) badge.hidden = true;
    var newest = items.reduce(function (n, li) { return Math.max(n, at(li)); }, 0);
    try { localStorage.setItem(key, String(newest)); } catch (e) { }
  });
  document.addEventListener('click', function (e) { if (bell.open && !bell.contains(e.target)) bell.open = false; });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') bell.open = false; });
})();
