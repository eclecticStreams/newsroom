/* The install button on an outlet's public site (1.34.0). Loaded only when the outlet has switched its reader app on. */
(function () {
  var me = document.currentScript, slug = me && me.getAttribute('data-outlet');
  if (!slug || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) return;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/outlet-sw.js', { scope: '/' + slug }).catch(function () { });
  var btn = document.getElementById('getapp'), hint = document.getElementById('ioshint'), prompt = null;
  if (!btn || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) return;
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) btn.hidden = false;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); prompt = e; btn.hidden = false; });
  window.addEventListener('appinstalled', function () { btn.hidden = true; });
  btn.addEventListener('click', function () {
    if (prompt) { prompt.prompt(); prompt = null; btn.hidden = true; } else if (ios && hint) hint.hidden = !hint.hidden;
  });
})();
