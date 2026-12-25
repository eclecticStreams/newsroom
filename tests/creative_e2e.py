"""Studio drafts and outlet templates (1.25.0): autosave, resume, save as template, use, edit as a new version, bring back,
duplicate, archive, team sharing between two editors, private drafts, offline. Run:  python3 tests/creative_e2e.py"""
import os, re, time, json, subprocess, urllib.request
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); URL = 'http://localhost:8767/Mediary.html'
web = subprocess.Popen(['python3', '-m', 'http.server', '8767', '-d', os.path.join(ROOT, 'dist')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
srv = subprocess.Popen(['node', os.path.join(HERE, 'mock-supabase.js')], stdout=subprocess.DEVNULL); time.sleep(1.2)
def state(): return json.load(urllib.request.urlopen('http://localhost:54321/__state'))
def items(): return state().get('creative_items') or []
fails = []; errs = []
def check(ok, name):
    print(('PASS ' if ok else 'FAIL ') + name)
    if not ok: fails.append(name)
def newpage(br):
    ctx = br.new_context(viewport={'width': 1400, 'height': 900}); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script("window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}")
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); return ctx, pg
def signup(pg, email, name):
    pg.goto(URL); pg.wait_for_selector('#gate'); pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill(name)
    pg.locator('input[type=email]').fill(email); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button', name='Create account').click()
def sync(pg): pg.wait_for_function('!Sync.running'); pg.evaluate('Sync.run()'); pg.wait_for_function("!Sync.running && Sync.state==='ok'", timeout=10000)
def modal(pg, button): pg.locator('.modal button', has_text=button).click()
def go(pg, h): pg.evaluate('h=>location.hash=h', '#' + h)
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
        ca, a = newpage(br); signup(a, 'ada@pp.test', 'Ada')
        a.locator('input[placeholder="e.g. The Daily Courier"]').fill('Campus Voice'); a.get_by_role('button', name='Create outlet').click()
        a.wait_for_function("!document.querySelector('#gate') && Org.current && Org.current.id!=='local'")

        go(a, 'studio/new/quote-classic-dark'); a.wait_for_selector('.editor canvas')
        a.wait_for_timeout(1500); check(a.evaluate('Creative.list.length') == 0, 'opening a template creates no draft until something is typed')
        a.fill('[data-f=person]', 'Grace'); a.fill('[data-f=quote]', 'We begin again'); a.wait_for_selector('text=Draft saved')
        check(a.evaluate('Creative.list.length') == 1 and a.evaluate('location.hash').startswith('#studio/draft/'), 'typing saves one draft')
        a.reload(); a.wait_for_selector('.editor canvas'); check(a.input_value('[data-f=quote]') == 'We begin again', 'the draft is there after a reload')
        a.fill('[data-f=quote]', 'We begin again today'); go(a, 'studio/drafts'); a.wait_for_selector('.citem')
        a.wait_for_function("Creative.list[0].record.cfg.quote==='We begin again today'"); check(a.locator('.citem').count() == 1, 'leaving at once still saves the last change')

        go(a, 'studio/draft/' + a.evaluate('Creative.list[0].id')); a.wait_for_selector('.editor canvas')
        a.locator('button', has_text='Save as template').click(); a.fill('[aria-label="Template name"]', 'Quote of the week'); a.fill('[aria-label="Category"]', 'Campus'); modal(a, 'Save')
        a.wait_for_function("Creative.of('template').length===1"); tid = a.evaluate("Creative.of('template')[0].id"); sync(a)
        check(any(i['id'] == tid and i['shared'] and i['category'] == 'Campus' for i in items()), 'template reaches the server')

        # using it copies it
        go(a, 'studio/saved'); a.wait_for_selector('.citem'); a.locator('.citem a', has_text='Use').click(); a.wait_for_selector('.editor canvas')
        a.fill('[data-f=quote]', 'A different week'); a.wait_for_selector('text=Draft saved'); a.wait_for_timeout(1200)
        check(a.evaluate("Creative.get('%s').record.cfg.quote" % tid) == 'We begin again today' and a.evaluate("Creative.of('project').length") == 2, 'using a template leaves it unchanged and makes a new draft')

        # edit = new version; earlier work untouched
        go(a, 'studio/template/' + tid); a.wait_for_selector('text=Editing template')
        a.fill('[data-f=person]', 'Grace O.'); a.wait_for_timeout(1200)
        check(a.evaluate("Creative.get('%s').version" % tid) == 1, 'editing a template changes nothing until saved')
        a.locator('button', has_text='Save template changes').click(); a.wait_for_function("Creative.get('%s').version===2" % tid)
        check(a.evaluate("Creative.of('project').every(d=>d.record.cfg.person==='Grace')"), 'drafts made earlier keep their content')
        a.wait_for_selector('.citem'); a.locator('.citem button', has_text='Versions').click(); modal(a, 'Bring back')
        a.wait_for_function("Creative.get('%s').version===3" % tid)
        check(a.evaluate("Creative.get('%s').record.cfg.person" % tid) == 'Grace' and a.evaluate("Creative.get('%s').record.history.length" % tid) == 2, 'an earlier version can be brought back, keeping all of them')
        sync(a)

        # a second editor
        cb, b = newpage(br); signup(b, 'ben@pp.test', 'Ben'); b.wait_for_selector('text=Set up your media outlet')
        oid = state()['organizations'][0]['id']
        a.evaluate("o=>Rest.call('invites',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({org_id:o,email:'ben@pp.test',role:'editor',invited_by:Auth.session.user.id})})", oid)
        b.evaluate("async()=>{const i=await Rest.get('invites','select=id&email=eq.ben@pp.test');await Rest.rpc('accept_invite',{invite:i[0].id})}"); b.reload()
        b.wait_for_function("!document.querySelector('#gate') && Org.current && Org.current.id!=='local'"); sync(b)
        check(b.evaluate("Creative.of('template').length") == 1 and b.evaluate("Creative.of('project').length") == 0, 'a colleague gets the team template and not the private drafts')
        go(b, 'studio/saved'); b.wait_for_selector('.citem')
        b.locator('.citem button', has_text='Details').click(); b.fill('[aria-label="Template name"]', 'Weekly quote'); modal(b, 'Save'); sync(b); sync(a)
        check(a.evaluate("Creative.get('%s').name" % tid) == 'Weekly quote' and next(i for i in items() if i['id'] == tid)['created_by'] == a.evaluate('Auth.session.user.id'), "a colleague's change arrives and the creator stays")
        check(b.locator('.citem button', has_text='Delete').count() == 0, "a colleague is not offered delete")

        b.locator('.citem button', has_text='Duplicate').click(); b.wait_for_function("Creative.of('template').length===2"); sync(b); sync(a)
        check(a.evaluate("Creative.of('template').length") == 2, 'the owner sees a private copy (as the label says)')
        go(a, 'studio/saved'); a.wait_for_selector('.citem')
        card = a.locator('.citem', has_text='Weekly quote (copy)'); card.locator('button', has_text='Archive').click(); a.wait_for_timeout(300)
        check(a.locator('.citem').count() == 1, 'archived template leaves the list')
        a.check('text=Show archived'); a.locator('.citem button', has_text='Delete').click(); modal(a, 'Delete'); a.wait_for_timeout(300); sync(a); sync(b)
        check(len([i for i in items() if i['type'] == 'template']) == 1 and b.evaluate("Creative.of('template',true).length+Creative.of('template').length") == 1, 'delete reaches the server and the colleague')

        # offline, then back
        ca.set_offline(True); go(a, 'studio/new/quote-classic-dark'); a.wait_for_selector('.editor canvas'); a.fill('[data-f=quote]', 'Written offline'); a.wait_for_selector('text=Draft saved')
        check(not any(i['record']['cfg'].get('quote') == 'Written offline' for i in items()), 'offline draft stays on the device')
        ca.set_offline(False); sync(a); check(any(i['record']['cfg'].get('quote') == 'Written offline' for i in items()), 'and syncs when back online')
        check(not errs, 'no page errors ' + str(errs))
finally:
    web.terminate(); srv.terminate()
print('RESULT:', 'PASS' if not fails else f'{len(fails)} FAIL'); raise SystemExit(1 if fails else 0)
