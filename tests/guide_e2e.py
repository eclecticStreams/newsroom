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
def wait_sync(pg): pg.wait_for_function("Sync.state==='ok' && !Sync.running",timeout=8000)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=newpage(b,'A'); A.goto(URL); A.wait_for_selector('#gate'); signup(A,'ada@pp.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,'Alpha News','alpha')
    A.goto(URL+'#dashboard'); A.wait_for_selector('#guide-card'); 
    ok('0 of 5 done' in A.locator('#guide-card').inner_text(),'a new outlet sees the Get started card with nothing ticked: '+A.locator('#guide-card .muted.small').first.inner_text())
    ok(A.locator('#guide-card li').count()==5 and A.locator('#guide-card li[data-done="1"]').count()==0,'five steps, none done')
    A.goto(URL+'#news/edit/new'); A.wait_for_selector('text=New story'); A.locator('label.f:has-text("Headline") input').first.fill('First story here'); A.get_by_role('button',name='Save story').click(); A.wait_for_selector('text=Edit story'); time.sleep(.5)
    A.goto(URL+'#dashboard'); A.wait_for_selector('#guide-card')
    ok(A.locator('li[data-step="story"]').get_attribute('data-done')=='1' and '1 of 5' in A.locator('#guide-card').inner_text(),'writing a story ticks "Write your first story" by itself')
    A.locator('li[data-step="team"] a').click(); time.sleep(.5); A.goto(URL+'#dashboard'); A.wait_for_selector('#guide-card')
    ok(A.locator('li[data-step="team"]').get_attribute('data-done')=='1','visiting the Invite step ticks it')
    ok(A.locator('#guide-card a:has-text("Open the Help page")').count()==1,'the card links to Help')
    A.locator('#guide-hide').click(); time.sleep(.2); ok(A.locator('#guide-card').count()==0,'Hide this removes the card')
    A.reload(); A.wait_for_selector('.stat'); time.sleep(.6); ok(A.locator('#guide-card').count()==0,'and it stays hidden after a reload')
    A.locator('a[data-nav="help"]').click(); A.wait_for_selector('#help-topics'); 
    ok(A.locator('#help-guide li').count()==5 and A.locator('#help-topics details').count()>=6,'Help page: checklist and how-to topics')
    ok('schedule' in A.locator('#help-topics').text_content().lower() and 'Lagos' in A.locator('#help-topics').text_content(),'Help explains scheduling in Lagos time')
    A.locator('#help-topics summary').first.click(); ok(A.locator('#help-topics details[open]').count()==1,'a topic opens')
    A.wait_for_selector('#help-contact'); time.sleep(.5); ok(A.locator('#help-contact').inner_text().strip()!='' and 'Loading' not in A.locator('#help-contact').inner_text(),'Contact card finishes loading')
    # a contributor has no outlet-owner steps
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
