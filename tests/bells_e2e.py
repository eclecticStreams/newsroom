# 1.39.0: notification bells in Mediary and on the public site.
exec(open(__file__.replace('bells_e2e.py','public_app.py')).read().split("try:\n  with sync_playwright() as p:")[0])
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
    pg.evaluate("location.hash='news/edit/new'"); pg.wait_for_timeout(600)
    st=state(); org=st['organizations'][0]['id']
    r=pg.evaluate("""async(org)=>{const r=await fetch('http://localhost:54321/rest/v1/stories',{method:'POST',headers:{apikey:'x',Authorization:'Bearer '+Auth.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({org_id:org,id:'st1',headline:'Flood hits the market',category:'Metro',status:'published',slug:'flood-hits',body:'Water rose overnight.',summary:'Traders count losses.',pub_date:'2026-12-25',published_ms:Date.now(),created_ms:Date.now(),updated_ms:Date.now(),tags:[]})});return r.status+' '+await r.text()}""",org)
    print('insert',r[:200], [x.get('slug') for x in state()['stories']])
    pg.evaluate("location.hash='brand'"); pg.wait_for_selector('#notices [data-n=title]')
    pg.locator('[data-n=title]').fill('Election results from 8 pm'); pg.locator('[data-n=text]').fill('<b>Stay</b> with us'); pg.get_by_role('button',name='Post notice').click(); pg.wait_for_selector('[data-notice]')
    for _ in range(40):
        time.sleep(0.5)
        if any((x['value'].get('siteNotices')) for x in state()['settings'] if x['key']=='brand'): break
    s,h,t=get('/demogazette'); ok('Election results from 8 pm' in t and '&lt;b&gt;Stay' in t and '/outlet-bell.js' in t,'notice and stories in the public bell, words escaped')
    ok("script-src 'self'" in str(h) and "'unsafe-inline' https" in str(h),'only our own script may run')
    pub=b.new_context(viewport={'width':390,'height':800}); pub.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); q=pub.new_page(); q.on('pageerror',lambda e:errs.append(str(e)))
    q.goto(SITE+'/demogazette'); q.wait_for_selector('.bell'); q.wait_for_timeout(500)
    ok(q.inner_text('.bcount')=='1','first visit counts the notice')
    q.locator('.bell summary').click(); q.wait_for_selector('.bcount',state='hidden'); ok(q.locator('.bpanel').is_visible() and 'Flood hits the market' in q.inner_text('.bpanel') and not q.locator('.bcount').is_visible(),'opens with notices and stories; count clears')
    q.screenshot(path='/tmp/mdy/shot-bell-public.png')
    q.reload(); q.wait_for_selector('.bell'); q.wait_for_timeout(500); ok(not q.locator('.bcount').is_visible(),'still read after reload')
    pg.evaluate("location.hash='dashboard'"); pg.wait_for_selector('#bell')
    me=state()['profiles'][0]['email']
    urllib.request.urlopen(urllib.request.Request('http://localhost:54321/__notify',data=json.dumps({'email':me,'title':'Payment received','body':'Thank you'}).encode(),headers={'Content-Type':'application/json'}))
    pg.evaluate("void Notif.load()"); pg.wait_for_selector('#bell .nbadge'); ok('Payment received' in pg.inner_text('#toasts'),'a pop-up says something arrived')
    pg.locator('#bell').click(); pg.wait_for_selector('#bellpanel .notif-row'); ok('Payment received' in pg.inner_text('#bellpanel'),'bell lists it')
    pg.screenshot(path='/tmp/mdy/shot-bell-app.png')
    pg.get_by_role('button',name='Mark all read').click(); pg.wait_for_selector('#bell .nbadge',state='detached'); ok(True,'read clears the badge')
    pg.set_viewport_size({'width':390,'height':800}); pg.wait_for_timeout(400); pg.locator('#bell').click() if pg.locator('#bellpanel').count()==0 else None; pg.wait_for_selector('#bellpanel'); pg.screenshot(path='/tmp/mdy/shot-bell-mobile.png')
    ok(not errs,'no errors '+str(errs))
finally:
    web.terminate(); srv.terminate(); site.terminate()
print('FAILS',fails)
