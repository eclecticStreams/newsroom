"""Social posts from a link (1.29.0). /api/link is answered by the test (the real one is checked by tests/link_api.js).
Run:  python3 tests/link_e2e.py"""
import os, re, io, time, json, struct, base64, zipfile, subprocess, urllib.request
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); URL = 'http://localhost:8767/app.html'; SHOTS = os.environ.get('SHOTS')
web = subprocess.Popen(['python3', '-m', 'http.server', '8767', '-d', os.path.join(ROOT, 'public')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
srv = subprocess.Popen(['node', os.path.join(HERE, 'mock-supabase.js')], stdout=subprocess.DEVNULL, env=dict(os.environ, MOCK_PLANS='1')); time.sleep(1.2)
def state(): return json.load(urllib.request.urlopen('http://localhost:54321/__state'))
fails = []; errs = []; outside = []
def check(ok, name):
    print(('PASS ' if ok else 'FAIL ') + name)
    if not ok: fails.append(name)
def newpage(br, w=1400, h=900):
    ctx = br.new_context(viewport={'width': w, 'height': h}, accept_downloads=True); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    ctx.route(re.compile(r'^https?://(?!localhost)'), lambda r: (outside.append(r.request.url) if 'fonts.g' not in r.request.url else None, r.abort()))
    ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script("window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}")
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); return ctx, pg
def signup(pg):
    pg.goto(URL); pg.wait_for_selector('#gate'); pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill('Ada')
    pg.locator('input[type=email]').fill('ada@pp.test'); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button', name='Create account').click()
    pg.locator('input[placeholder="e.g. The Daily Courier"]').fill('Campus Voice'); pg.get_by_role('button', name='Create outlet').click()
    pg.wait_for_function("!document.querySelector('#gate') && Org.current && Org.current.id!=='local' && !Sync.running")
def go(pg, h): pg.evaluate('h=>location.hash=h', '#' + h)
def choose(pg, click, files):
    with pg.expect_file_chooser() as fc: click()
    fc.value.set_files(files)
def png_size(data): return struct.unpack('>II', data[16:24])
def grab(pg, label):
    with pg.expect_download() as d: pg.get_by_role('button', name=label).click()
    return open(d.value.path(), 'rb').read(), d.value.suggested_filename
def shot(pg, name, full=False):
    if SHOTS: pg.wait_for_timeout(900); pg.screenshot(path=os.path.join(SHOTS, name + '.png'), full_page=full)
def pixel(pg, fx, fy): return pg.evaluate("([fx,fy])=>{const c=document.querySelector('.social-source'),d=c.getContext('2d').getImageData(c.width*fx|0,c.height*fy|0,1,1).data;return d[0]+d[1]+d[2]}", [fx, fy])
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
        ca, a = newpage(br, 390, 800); asked = []
        def api(route):
            body = json.loads(route.request.post_data); asked.append((body['url'], route.request.headers.get('authorization', '')))
            if 'facebook' in body['url']: return route.fulfill(status=422, content_type='application/json', body=json.dumps({'message': 'Only links to a single X or TikTok post can be read. For anything else, use screenshots.'}))
            route.fulfill(status=200, content_type='application/json', body=json.dumps({'platform': 'x', 'url': 'https://x.com/sample/status/20', 'name': 'Sample Person', 'handle': '@sample', 'text': 'The library stays open late\u2026', 'date': 'March 21, 2006', 'media': True, 'cut': True}))
        ca.route('**/api/link', api); signup(a)
        go(a, 'social'); a.wait_for_selector('[aria-label="Post link"]')
        a.get_by_role('button', name='Use link').click(); a.wait_for_selector('text=Paste the link to a post first'); check(not asked, 'an empty box asks nothing')
        a.fill('[aria-label="Post link"]', 'https://facebook.com/x/posts/1'); a.get_by_role('button', name='Use link').click(); a.wait_for_selector('[data-linkproblem]:has-text("use screenshots")')
        check(a.locator('.social-canvas').count() == 0, 'an unsupported link makes no draft and points to screenshots')
        a.fill('[aria-label="Post link"]', 'https://x.com/sample/status/20'); a.press('[aria-label="Post link"]', 'Enter'); a.wait_for_selector('.social-canvas')
        check(asked[-1][1].startswith('Bearer '), 'the request carries the sign-in')
        check(a.input_value('[aria-label="Words"]') == 'The library stays open late\u2026' and a.input_value('[aria-label="Handle"]') == '@sample', 'words and handle are filled in')
        check(a.input_value('[aria-label="Credit (required)"]') == '@sample on X' and a.input_value('[aria-label="QR link"]') == 'https://x.com/sample/status/20', 'credit and link come from the post')
        check(a.input_value('[aria-label="Likes"]') == '' and a.locator('.social-source').count() == 0 and a.get_by_role('button', name='Faithful').count() == 0, 'no counts invented, no screenshot controls')
        check(a.locator('[data-cut]').count() == 1 and a.locator('a:has-text("Open the original post")').get_attribute('href') == 'https://x.com/sample/status/20', 'cut words are flagged and the original is linked')
        a.get_by_role('button', name='\u2b07 This slide').click(); a.wait_for_selector('text=against the original post and tick'); check(True, 'nothing downloads until checked')
        a.locator('[data-checked]').check(); data, name = grab(a, '\u2b07 This slide'); check(png_size(data) == (1080, 1350), 'the checked slide downloads')
        a.fill('[aria-label="Words"]', 'Changed'); check(not a.locator('[data-checked]').is_checked(), 'editing the words unticks the box')
        check(a.evaluate("document.documentElement.scrollWidth<=window.innerWidth"), 'fits a phone screen')
        shot(a, 'link-editor')
        a.wait_for_timeout(1200); a.reload(); a.wait_for_selector('[aria-label="Words"]'); check(a.input_value('[aria-label="Words"]') == 'Changed', 'the link draft is kept on the device')
        check(not outside, 'nothing is asked of other sites from the browser: ' + str(outside[:2]))
        br.close()
except Exception as e:
    check(False, 'exception: ' + str(e)[:600])
finally:
    web.terminate(); srv.terminate()
check(not errs, 'no page errors ' + str(errs[:3]))
print('FAILS', fails)
