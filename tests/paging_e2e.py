import os,re,sys,time,json,subprocess,urllib.request,urllib.error
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE)
URL='http://localhost:8765/Mediary.html'; MOCK='http://localhost:54321'
INIT="""(()=>{ window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}; })()"""
web=subprocess.Popen(['python3','-m','http.server','8765','-d',os.path.join(ROOT,'dist')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
srv=subprocess.Popen(['node',os.path.join(HERE,'mock-supabase.js')],stdout=subprocess.DEVNULL,env=dict(os.environ,MOCK_PLANS='1',MOCK_BILLING='1')); time.sleep(1)
def state(): return json.load(urllib.request.urlopen(MOCK+'/__state'))
def seed(email,title,**k):
    urllib.request.urlopen(urllib.request.Request(MOCK+'/__notify',data=json.dumps(dict(email=email,title=title,**k)).encode(),headers={'Content-Type':'application/json'},method='POST')).read()
fails=[]; errs=[]
def ok(c,m):
    print(('PASS ' if c else 'FAIL ')+m)
    if not c: fails.append(m)
CAP={'on':False}
def cfg(route,request): route.fulfill(status=200,content_type='application/json',body=json.dumps({'support_email':'help@x.test','captcha_site_key':'1x00000000000000000000AA' if CAP['on'] else None}))
def newpage(b,name):
    ctx=b.new_context(accept_downloads=True,viewport={'width':1400,'height':900}); ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script(INIT); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); ctx.route('**/api/config',cfg)
    ctx.route(re.compile(r'challenges\.cloudflare\.com'),lambda r:r.fulfill(status=200,content_type='application/javascript',body="window.turnstile={render:(h,o)=>{h.setAttribute('data-ts','1');window.__tsopts=o;return 1},reset:()=>{window.__tsreset=(window.__tsreset||0)+1}};"))
    pg=ctx.new_page(); pg.on('pageerror',lambda e:errs.append(name+' PAGEERR '+str(e))); return ctx,pg
def signup(pg,email,name,pw='password123'):
    pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill(name)
    pg.locator('input[type=email]').fill(email); pg.locator('input[type=password]').fill(pw); pg.get_by_role('button',name='Create account').click()
READY="!document.querySelector('#gate') && typeof Org!=='undefined' && Org.current && document.querySelector('#outletbox').textContent.includes(Org.current.name)"
def create_outlet(pg,name,slug):
    pg.wait_for_selector('text=Create a new outlet'); pg.locator('input[placeholder="e.g. The Daily Courier"]').fill(name); pg.locator('input[placeholder="daily-courier"]').fill(slug)
    pg.get_by_role('button',name='Create outlet').click(); pg.wait_for_function(READY)
def wait_sync(pg): pg.wait_for_function("Sync.state==='ok' && !Sync.running",timeout=8000)
def seedmany(**k): urllib.request.urlopen(urllib.request.Request(MOCK+'/__seedmany',data=json.dumps(k).encode(),headers={'Content-Type':'application/json'},method='POST')).read()
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=newpage(b,'A'); A.goto(URL); A.wait_for_selector('#gate'); signup(A,'ada@pp.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,'Alpha News','alpha')
    seedmany(orgs=120,payments=90,audit=120)
    def rows(): return A.locator('tbody tr').count()
    def info(): return A.locator('.pg-info').inner_text() if A.locator('.pg-info').count() else ''
    # outlets
    c0=state()['pageCalls']
    A.goto(URL+'#console/outlets'); A.wait_for_selector('tbody tr'); time.sleep(.6)
    ok(rows()==25 and 'of 121' in info(),'outlets: first page shows 25 rows and the true total (121), not the number downloaded: '+info())
    ok(state()['pageCalls']-c0==1,'outlets: opening the list asked the server for one page only')
    A.locator('.pg-next').click(); time.sleep(.7); ok('26–50 of 121' in info() and rows()==25,'outlets: Next fetches page 2 from the server')
    A.locator('.pg-size').select_option('100'); time.sleep(.7); ok(rows()==100 and '1–100 of 121' in info(),'outlets: 100 per page')
    A.locator('.pg-next').click(); time.sleep(.7); ok(rows()==21 and '101–121 of 121' in info(),'outlets: the last page holds the remaining 21')
    A.locator('input[placeholder^="Search outlets"]').fill('Bulk Outlet 007'); time.sleep(1); ok(rows()==1 and A.locator('.pg-info').count()==0,'outlets: search is done by the server and goes back to page 1 (1 match, no pager bar)')
    A.locator('input[placeholder^="Search outlets"]').fill(''); time.sleep(.9)
    A.locator('select').nth(0).select_option('suspended'); time.sleep(.9); ok('of 4' in info() or rows()==4,'outlets: the status filter counts suspended outlets on the server (4)')
    A.locator('select').nth(0).select_option(''); time.sleep(.6); A.locator('select').nth(1).select_option('name'); time.sleep(.9)
    ok('Alpha News' in A.locator('tbody tr').first.inner_text(),'outlets: sort by name is done by the server (Alpha News first)')
    # csv gets everything
    with A.expect_download() as d: A.get_by_role('button',name='⬇ CSV').click()
    t=open(d.value.path(),encoding='utf-8-sig').read().strip().split('\n'); ok(len(t)==122,'outlets: the CSV export collects all pages (121 outlets + header): '+str(len(t)))
    # people
    A.goto(URL+'#console/people'); A.wait_for_selector('tbody tr'); time.sleep(.6); ok(rows()==25 and 'of 121' in info(),'people: server paged, total 121')
    A.locator('input[placeholder^="Search by name"]').fill('bulk person 11'); time.sleep(1); ok(rows()>=1 and 'Bulk Person 11' in A.locator('tbody').inner_text(),'people: search by name on the server')
    # accounts
    A.goto(URL+'#console/accounts'); A.wait_for_selector('tbody tr'); time.sleep(.6); ok(rows()==25 and 'of 121' in info(),'accounts: server paged, total 121')
    A.locator('.pg-last,.pg-next').last.click(); time.sleep(.6)
    # payments
    A.goto(URL+'#console/payments'); A.wait_for_selector('tbody tr'); time.sleep(.8); ok(rows()==25 and 'of 90' in info(),'payments: server paged, total 90: '+info())
    A.get_by_text('Failed or not completed',exact=False).first.click(); time.sleep(.8); ok('of 9' in info() or rows()==9,'payments: the Failed filter is applied by the server (9)')
    A.get_by_text('All',exact=True).first.click(); time.sleep(.6)
    A.locator('#pay-q').fill('bulk-0042'); time.sleep(1); ok(rows()==1 and 'BULK-0042' in A.locator('tbody').inner_text(),'payments: search by reference on the server')
    # bank transfer account search is server side
    A.locator('#bt-new').click(); A.wait_for_selector('#bt-save'); A.locator('#bt-q').fill('seed099'); time.sleep(.9)
    ok(A.locator('#bt-acct option').count()==1 and 'seed099@bulk.test' in A.locator('#bt-acct option').first.inner_text(),'bank transfer: the account search asks the server (121 accounts, 1 match shown)')
    A.get_by_role('button',name='Cancel').first.click()
    # activity
    A.goto(URL+'#console/activity'); A.wait_for_selector('tbody tr'); time.sleep(.7); ok(rows()==50 and 'of 1' in info(),'activity: server paged 50 per page: '+info())
    A.locator('#act-q').fill('Audit target 077'); time.sleep(1); ok(rows()==1,'activity: search on the server')
    # overview
    A.goto(URL+'#console'); A.wait_for_selector('.stat'); time.sleep(.6); ok('suspended outlet' in A.locator('#main').inner_text() and 'Busiest outlets' in A.locator('#main').inner_text(),'overview: lists of outlets needing attention come from the server')
    # single outlet opens without the full list
    A.goto(URL+'#console/outlets'); A.wait_for_selector('tbody tr'); time.sleep(.6); A.locator('input[placeholder^="Search outlets"]').fill('Bulk Outlet 099'); time.sleep(1); A.get_by_role('link',name='Manage',exact=True).click(); A.wait_for_selector('text=What this outlet may use'); ok('Bulk Outlet 099' in A.locator('#main').inner_text(),'one outlet opens from its own server call')
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
