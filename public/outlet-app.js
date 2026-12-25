/* The install button on an outlet's public site (1.34.0). Loaded only when the outlet has switched its reader app on. */
(function () {
  var me = document.currentScript, slug = me && me.getAttribute('data-outlet');
  if (!slug || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) return;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/outlet-sw.js', { scope: '/' + slug }).catch(function () { });
  var btn = document.getElementById('getapp'), hint = document.getElementById('ioshint'), prompt = null;
  if (!btn || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) return;
  var key = 'install-later-' + slug, later = function () { try { localStorage.setItem(key, String(Date.now())); } catch (e) { } };
  var snoozed = function () { try { return Date.now() - (+localStorage.getItem(key) || 0) < 14 * 864e5; } catch (e) { return false; } };
  var bar = null, close = function () { if (bar) { bar.remove(); bar = null; } };
  // a prompt at the bottom of the page, so readers do not have to look for "Install" in the browser menu (1.36.0)
  function invite(isIos) {
    if (bar || snoozed()) return;
    var name = btn.getAttribute('data-name') || 'this site';
    bar = document.createElement('div'); bar.className = 'ibar'; bar.id = 'installbar'; bar.setAttribute('role', 'dialog'); bar.setAttribute('aria-label', 'Install');
    var text = document.createElement('span'); text.textContent = isIos ? 'Add ' + name + ' to your phone: tap Share, then “Add to Home Screen”.' : 'Add ' + name + ' to your home screen for quick reading.';
    bar.appendChild(text);
    if (!isIos) { var go = document.createElement('button'); go.type = 'button'; go.className = 'btn'; go.textContent = 'Install'; go.onclick = function () { later(); close(); btn.click(); }; bar.appendChild(go); }
    var no = document.createElement('button'); no.type = 'button'; no.className = 'btn alt'; no.textContent = isIos ? 'Got it' : 'Not now'; no.onclick = function () { later(); close(); }; bar.appendChild(no);
    document.body.appendChild(bar);
  }
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) { btn.hidden = false; setTimeout(function () { invite(true); }, 2500); }
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); prompt = e; btn.hidden = false; invite(false); });
  window.addEventListener('appinstalled', function () { btn.hidden = true; close(); });
  btn.addEventListener('click', function () {
    if (prompt) { prompt.prompt(); prompt = null; btn.hidden = true; } else if (ios && hint) hint.hidden = !hint.hidden;
  });
})();
