# 1.37.0: a reader reports a story; editors handle it.
exec(open(__file__.replace('reports_e2e.py','public_app.py')).read().split("try:\n  with sync_playwright() as p:")[0])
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
    s,h,t=get('/demogazette/story/flood-hits'); ok(s==200 and 'Report this story' in t and "form-action 'none'" in str(h),'the story page offers a report and still blocks forms')
    s,h,t=get('/demogazette/story/flood-hits/report'); ok(s==200 and "form-action 'self'" in str(h) and 'name="reason"' in t and '<script' not in t,'report form, no scripts')
    pub=b.new_context(viewport={'width':390,'height':800}); pub.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); q=pub.new_page()
    q.goto(SITE+'/demogazette/story/flood-hits'); q.get_by_text('Report this story').click(); q.wait_for_selector('.rform')
    q.screenshot(path='/tmp/mdy/shot-report-form.png',full_page=True)
    q.get_by_label('Invades someone’s privacy').check(); q.locator('#rd').fill('It names my child.'); q.locator('#rc').fill('me@example.com'); q.get_by_role('button',name='Send report').click(); q.wait_for_selector('text=Thank you')
    r=state()['reports']; ok(len(r)==1 and r[0]['reason']=='privacy' and r[0]['details']=='It names my child.' and r[0]['contact']=='me@example.com','the report reaches the database')
    pg.evaluate("location.hash='reports'"); pg.wait_for_selector('[data-report]')
    ok('It names my child.' in pg.inner_text('#main') and '1 open' in pg.inner_text('#main'),'the editor sees it')
    pg.screenshot(path='/tmp/mdy/shot-reports.png')
    pg.get_by_role('button',name='Mark resolved').click(); pg.wait_for_selector('text=No open reports'); ok(state()['reports'][0]['status']=='resolved','resolved')
    ok(not errs,'no errors '+str(errs))
finally:
    web.terminate(); srv.terminate(); site.terminate()
print('FAILS',fails)
