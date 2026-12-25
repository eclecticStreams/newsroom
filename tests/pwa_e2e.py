"""Installable app (1.24.0): manifest, service worker, offline start (signed out of cloud and signed in), update prompt, nothing private cached, phone navigation.
Run:  python3 tests/pwa_e2e.py   (needs node build.js done, node, python playwright)"""
import os, re, time, json, subprocess
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); BASE = 'http://localhost:8766'
SW = os.path.join(ROOT, 'public', 'sw.js'); ORIGINAL = open(SW).read()
def start(args):
    p = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1.2); return p
web = start(['node', os.path.join(HERE, 'vercel-shim.js'), '8766'])
mock = start(['node', os.path.join(HERE, 'mock-supabase.js')])
fails = []; errs = []
def check(ok, name):
    print(('PASS ' if ok else 'FAIL ') + name)
    if not ok: fails.append(name)
def page(br, cloud, **kw):
    ctx = br.new_context(**kw); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script("window.PP_CLOUD_TEST=" + json.dumps({'url': 'http://localhost:54321', 'key': 'sb_publishable_test'} if cloud else {'url': '', 'key': ''}))
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); return ctx, pg
CACHED = "async()=>{const out=[];for(const k of await caches.keys())for(const r of await (await caches.open(k)).keys())out.push(r.url);return out}"
def controlled(pg): pg.wait_for_function('navigator.serviceWorker.controller !== null', timeout=15000)
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
        ctx, pg = page(br, False); pg.goto(BASE + '/app'); pg.wait_for_selector('.nav'); controlled(pg)
        check(True, 'service worker takes control of /app')
        cdp = ctx.new_cdp_session(pg)
        man = cdp.send('Page.getAppManifest'); check(man['url'].endswith('/manifest.webmanifest') and not man['errors'], 'manifest loads without errors')
        problems = [e for e in cdp.send('Page.getInstallabilityErrors')['installabilityErrors'] if e['errorId'] != 'in-incognito']
        check(not problems, 'Chrome reports no installability errors ' + json.dumps(problems))
        for icon in json.loads(man['data'])['icons']:
            r = ctx.request.get(BASE + icon['src']); check(r.ok and r.headers['content-type'] == 'image/png', 'icon ' + icon['src'])
        pg.goto(BASE + '/app#studio/new/quote-classic-dark'); pg.wait_for_selector('.editor canvas')
        ctx.set_offline(True); pg.wait_for_selector('#offbar'); check(True, 'offline notice appears')
        ctx.set_offline(False); pg.wait_for_selector('#offbar', state='detached'); check(True, 'offline notice clears')

        # a new release
        first = pg.evaluate('caches.keys()')
        open(SW, 'w').write(ORIGINAL.replace("const VERSION = '", "const VERSION = 'next-"))
        pg.evaluate('navigator.serviceWorker.getRegistration("/app").then(r=>r.update())')
        pg.wait_for_selector('#updbar', timeout=15000); check(True, 'update notice appears, page not reloaded by itself')
        pg.evaluate('window.__old=1'); pg.locator('#updbar button', has_text='Reload').click()
        pg.wait_for_function('window.__old===undefined', timeout=15000); pg.wait_for_selector('.editor canvas')
        keys = pg.evaluate('caches.keys()')
        check(any('next-' in k for k in keys) and not any(k in keys for k in first if 'shell' in k), 'Reload switches to the new version and drops the old copy')
        open(SW, 'w').write(ORIGINAL)

        # signed in, with work saved
        cc, c = page(br, True); c.goto(BASE + '/app'); c.wait_for_selector('#gate'); controlled(c)
        c.get_by_text('New here? Create account').click(); c.locator('input[placeholder="Your name"]').fill('Ada')
        c.locator('input[type=email]').fill('ada@pp.test'); c.locator('input[type=password]').fill('password123'); c.get_by_role('button', name='Create account').click()
        c.locator('input[placeholder="e.g. The Daily Courier"]').fill('Campus Voice'); c.get_by_role('button', name='Create outlet').click()
        c.wait_for_function("!document.querySelector('#gate') && Org.current && document.querySelector('#outletbox').textContent.includes('Campus Voice')")
        c.reload(); c.wait_for_selector('#outletbox >> text=Campus Voice'); time.sleep(1.5)
        cached = c.evaluate(CACHED)
        bad = [u for u in cached if '54321' in u or '/api/' in u or '/rest/' in u or '/auth/' in u]
        check(len(cached) > 4 and not bad, f'only app files are cached ({len(cached)} entries) {bad}')

        # public pages are not taken over
        r = c.goto(BASE + '/pricing'); check(r is not None and not r.from_service_worker, 'public pages do not come from the service worker')
        c.goto(BASE + '/app'); c.wait_for_selector('#outletbox >> text=Campus Voice')

        web.terminate(); mock.terminate(); web.wait(); mock.wait()   # really no server now
        c.reload(); c.wait_for_selector('#outletbox >> text=Campus Voice', timeout=15000)
        check(c.locator('#gate').count() == 0, 'signed-in app opens with no server, still signed in')
        c.goto(BASE + '/app#studio/new/quote-classic-dark'); c.wait_for_selector('.editor canvas')
        c.locator('[data-f]').first.fill('Made offline'); c.locator('button', has_text='Save to Library').click(); time.sleep(1.5); c.reload(); c.wait_for_selector('#outletbox >> text=Campus Voice')
        check(c.evaluate("Graphics.list.length") == 1, 'a graphic saved offline is still there after a restart')

        # phone
        m, ph = page(br, False, viewport={'width': 390, 'height': 780}, is_mobile=True, has_touch=True)
        web = start(['node', os.path.join(HERE, 'vercel-shim.js'), '8766'])
        ph.goto(BASE + '/app'); ph.wait_for_selector('#tabbar')
        check(ph.locator('#tabbar').is_visible() and not ph.locator('#side .nav').is_visible(), 'phone: bottom bar instead of the long menu')
        ph.click('[data-tab=studio]'); ph.wait_for_selector('.tcard'); check(ph.locator('[data-tab=studio].on').count() == 1, 'phone: tab opens Studio')
        ph.click('[data-more]'); check(ph.locator('[data-nav=brand]').is_visible(), 'phone: More lists the other places')
        ph.click('[data-nav=brand]'); ph.wait_for_selector('.brandgrid'); check(not ph.locator('#side .nav').is_visible(), 'phone: More closes after choosing')
        boxes = ph.evaluate("[...document.querySelector('.brandgrid').children].map(e=>{const r=e.getBoundingClientRect();return [r.top,r.bottom,r.right]})")
        check(boxes[1][0] >= boxes[0][1] - 1 and max(b[2] for b in boxes) <= 391, 'phone: Brand Settings stacks without overlap')
        check(not errs, 'no page errors ' + str(errs))
finally:
    open(SW, 'w').write(ORIGINAL); web.terminate(); mock.terminate()
print('RESULT:', 'PASS' if not fails else f'{len(fails)} FAIL'); raise SystemExit(1 if fails else 0)
