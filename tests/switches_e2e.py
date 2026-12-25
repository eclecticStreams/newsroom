"""Feature switches and video length per plan (1.28.0). Run:  python3 tests/switches_e2e.py"""
import os, re, time, json, subprocess
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); URL = 'http://localhost:8767/app.html'; SHOTS = os.environ.get('SHOTS')
web = subprocess.Popen(['python3', '-m', 'http.server', '8767', '-d', os.path.join(ROOT, 'public')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
srv = subprocess.Popen(['node', os.path.join(HERE, 'mock-supabase.js')], stdout=subprocess.DEVNULL, env=dict(os.environ, MOCK_PLANS='1')); time.sleep(1.2)
fails = []; errs = []
def check(ok, name):
    print(('PASS ' if ok else 'FAIL ') + name)
    if not ok: fails.append(name)
def newpage(br, w=1400, h=900):
    ctx = br.new_context(viewport={'width': w, 'height': h}); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script("window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}")
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); return ctx, pg
def signup(pg, email, outlet):
    pg.goto(URL); pg.wait_for_selector('#gate'); pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill('Ada')
    pg.locator('input[type=email]').fill(email); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button', name='Create account').click()
    pg.locator('input[placeholder="e.g. The Daily Courier"]').fill(outlet); pg.get_by_role('button', name='Create outlet').click()
    pg.wait_for_function("!document.querySelector('#gate') && Org.current && Org.current.id!=='local' && !Sync.running")
def go(pg, h): pg.evaluate('h=>location.hash=h', '#' + h)
def shot(pg, name, full=False):
    if SHOTS: pg.wait_for_timeout(600); pg.screenshot(path=os.path.join(SHOTS, name + '.png'), full_page=full)
def toggle(a, key, off):
    a.locator(f'[data-switch={key}] button').click()
    if off: a.locator('.modal button', has_text='Switch off').click()
    a.wait_for_selector(f'[data-switch={key}] button:has-text("{"Switch on" if off else "Switch off"}")')
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
        ca, a = newpage(br); signup(a, 'ada@pp.test', 'Campus Voice'); cb, b = newpage(br, 390, 800); signup(b, 'ben@pp.test', 'Town Crier')
        go(a, 'console/features'); a.wait_for_selector('[data-switch]')
        check(a.locator('[data-switch]').count() == 8, 'eight features can be switched')
        shot(a, 'features', True)
        for k in ['meme', 'frontpage']: toggle(a, k, True)
        b.evaluate('Ent.refresh()'); b.wait_for_function("Ent.off('meme')")
        check(b.locator('[data-tab=pulse]').count() == 1 and not b.locator('[data-tab=pulse]').is_visible(), 'the phone bottom bar hides a switched-off feature')
        go(b, 'meme'); b.wait_for_selector('[data-closed=meme]'); check('switched off' in b.inner_text('[data-closed]'), 'its page says it is switched off')
        go(b, 'pulse'); b.wait_for_selector('[data-closed=frontpage]'); go(b, 'dashboard'); b.wait_for_selector('.stat')
        check(b.locator('#main a[href="#pulse"]:visible').count() == 0, 'shortcuts to it disappear')
        msg = b.evaluate("Ent.exportGate('meme',{}).then(()=>'',e=>e.message)"); check('switched off' in msg, 'downloads are refused')
        toggle(a, 'meme', False); toggle(a, 'frontpage', False)
        b.evaluate('Ent.refresh()'); b.wait_for_function("!Ent.off('meme')"); go(b, 'meme'); b.wait_for_selector('[data-builtin]')
        check(b.locator('[data-tab=pulse]').is_visible(), 'switching on brings it back')
        box = a.locator('[aria-label="Video seconds for Starter"]'); box.fill('90'); a.click('[data-savevideo=starter]'); a.wait_for_selector('text=Video length saved for Starter')
        go(a, 'dashboard'); go(a, 'console/features'); a.wait_for_selector('[data-switch]'); check(a.input_value('[aria-label="Video seconds for Starter"]') == '90', 'video length per plan is kept')
        check(a.evaluate("PLAN_LIMITS.every(l=>!l[0].includes('video'))"), 'video length is not advertised to outlets yet')
        a.wait_for_selector('[data-videoservice]:has-text("Render secret")'); check(a.locator('[data-videoservice]:has-text("Never")').count() == 1, 'the console shows the video service is not running yet')
        go(a, 'console/plans'); a.wait_for_selector('text=Edit'); check(True, 'plans tab opens')
        check(not errs, 'no page errors ' + str(errs[:3]))
        br.close()
finally:
    web.terminate(); srv.terminate()
print('FAILS', fails)
