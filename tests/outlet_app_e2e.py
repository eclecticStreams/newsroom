# 1.34.0: an outlet switches on its reader app; its public site then has its own manifest, icon, install button and offline pages.
exec(open(__file__.replace('outlet_app_e2e.py','public_app.py')).read().split("try:\n  with sync_playwright() as p:")[0])
SITE='http://localhost:8766'
def get(path):
    try:
        r=urllib.request.urlopen(SITE+path); return r.status,dict(r.headers),r.read().decode()
    except urllib.error.HTTPError as e: return e.code,dict(e.headers),e.read().decode()
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ctx=b.new_context(viewport={'width':1400,'height':900}); ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script(INIT); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg=ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('http://localhost:8765/Mediary.html'); pg.wait_for_selector('#gate')
    pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill('Ada'); pg.locator('input[type=email]').fill('ada@pp.test'); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button',name='Create account').click()
    pg.wait_for_selector('text=Create a new outlet'); pg.locator('input[placeholder="e.g. The Daily Courier"]').fill('Demo Gazette'); pg.locator('input[placeholder="daily-courier"]').fill('demogazette'); pg.get_by_role('button',name='Create outlet').click(); pg.wait_for_function(READY)
    s,h,t=get('/demogazette'); ok(s==200 and 'manifest' not in t and 'outlet-app.js' not in t and 'worker-src' not in h.get('content-security-policy',h.get('Content-Security-Policy','')),'off by default: plain page, no script')
    ok(get('/demogazette/manifest.webmanifest')[0]==404,'off by default: no manifest')
    pg.evaluate("location.hash='brand'"); pg.wait_for_selector('#readerapp'); pg.locator('#siteapp-on').check(); pg.wait_for_selector('#readerapp img')
    pg.locator('#siteapp-name').fill('Gazette'); saved={}
    for _ in range(40):
        time.sleep(0.5); saved=next((x['value'].get('siteApp') or {} for x in state()['settings'] if x['key']=='brand'),{})
        if saved.get('name')=='Gazette': break
    ok(saved.get('name')=='Gazette','the setting reaches the server')
    ok(saved['on'] and saved['icon512'].startswith('http'),'icons are uploaded, not kept as data: '+saved['icon512'][:40])
    s,h,t=get('/demogazette/manifest.webmanifest'); m=json.loads(t) if s==200 else {}
    ok(m.get('name')=='Demo Gazette' and m.get('short_name')=='Gazette' and m.get('start_url')=='/demogazette' and m.get('scope')=='/demogazette','manifest carries the outlet name and address')
    ok({i['sizes'] for i in m.get('icons',[])}=={'192x192','512x512'},'both icon sizes')
    pub=b.new_context(viewport={'width':390,'height':800},service_workers='allow'); pub.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); q=pub.new_page(); bad=[]
    q.on('console',lambda m:bad.append(m.text) if m.type=='error' and 'Content Security' in m.text else None); q.on('pageerror',lambda e:errs.append(str(e)))
    q.goto(SITE+'/demogazette'); q.wait_for_function("navigator.serviceWorker.ready.then(()=>true)"); q.wait_for_function("!!navigator.serviceWorker.controller")
    ok(q.evaluate("navigator.serviceWorker.ready.then(r=>new URL(r.scope).pathname)")=='/demogazette','offline support is limited to this outlet')
    q.evaluate("(()=>{const e=new Event('beforeinstallprompt');e.prompt=()=>{window.asked=1};window.dispatchEvent(e)})()"); ok(q.locator('#getapp').is_visible(),'install button appears when the browser offers it')
    ok(q.locator('#installbar').is_visible() and 'Add Gazette' in q.inner_text('#installbar'),'readers are prompted to install, without opening any menu')
    q.locator('#installbar').get_by_role('button',name='Install').click(); ok(q.evaluate("window.asked")==1 and q.locator('#installbar').count()==0,'the prompt installs and goes away')
    q.evaluate("(()=>{const e=new Event('beforeinstallprompt');e.prompt=()=>{};window.dispatchEvent(e)})()"); ok(q.locator('#installbar').count()==0,'it is not asked again straight away')
    q.reload(); q.wait_for_selector('.mast'); pub.set_offline(True); site.terminate(); site.wait()
    q.goto(SITE+'/demogazette'); ok(q.locator('.mast').count()==1,'home page still opens offline')
    q.goto(SITE+'/demogazette/story/never-read'); ok('You are offline' in q.inner_text('body'),'unread page shows the offline note')
    ok(not bad and not errs,'no blocked scripts or errors '+str(bad+errs))
finally:
    web.terminate(); srv.terminate(); site.terminate()
print('FAILS',fails)
