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
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=newpage(b,'A'); A.goto(URL); A.wait_for_selector('#gate'); signup(A,'ada@pp.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,'Alpha News','alpha')
    A.goto(URL+'#news/edit/new'); A.wait_for_selector('text=New story'); A.locator('label.f:has-text("Headline") input').first.fill('Budget passes at midnight'); A.get_by_role('button',name='Save story').click(); A.wait_for_selector('text=Edit story'); time.sleep(3.2); wait_sync(A)
    ok(A.locator('#sch-box').count()==0,'a draft story has no schedule box (only an approved story can be scheduled)')
    A.get_by_role('button',name='Publish now').count()
    A.locator('.card:has-text("Publishing") select').select_option('approved'); A.get_by_role('button',name='Save changes').click(); time.sleep(3.2); wait_sync(A)
    ok(A.locator('#sch-box').count()==1 and A.locator('#sch-go').inner_text()=='Schedule','an approved story shows the Publish automatically box')
    # past time is refused
    A.locator('#sch-at').fill('2020-01-01T08:00'); A.locator('#sch-go').click(); time.sleep(.4)
    ok(A.locator('text=already passed').count()>=1 and not any(s.get('publish_at') for s in state()['stories']),'a time in the past is refused and nothing is saved')
    # schedule in the future (Lagos time)
    A.locator('#sch-at').fill('2031-05-04T08:30'); A.locator('#sch-go').click(); time.sleep(3.4); wait_sync(A)
    st=[s for s in state()['stories'] if s['headline']=='Budget passes at midnight'][0]
    ok(st['status']=='approved' and st['publish_at'].startswith('2031-05-04T07:30'),'the time is saved as Lagos time (08:30 Lagos = 07:30 UTC) and the story stays approved')
    ok(A.locator('text=Goes live on').count()==1 and A.locator('#sch-off').count()==1 and A.locator('#sch-go').inner_text()=='Change time','the box now shows the time and offers change / unschedule')
    A.goto(URL+'#news'); A.wait_for_selector('text=Budget passes at midnight')
    ok(A.locator('.chip:has-text("Scheduled")').count()>=1,'the story list shows a Scheduled chip')
    # unschedule
    A.goto(URL+'#news'); A.locator('text=Budget passes at midnight').first.click(); A.wait_for_selector('#sch-off'); A.locator('#sch-off').click(); time.sleep(3.4); wait_sync(A)
    st=[s for s in state()['stories'] if s['headline']=='Budget passes at midnight'][0]
    ok(st['status']=='approved' and not st.get('publish_at'),'unscheduling clears the time and the story stays approved')
    # due story is published by the app's own check
    A.evaluate("(async()=>{const s=Stories.list.find(x=>x.headline==='Budget passes at midnight'); s.publishAt=new Date(Date.now()+3000).toISOString(); await Stories.save(s);})()")
    time.sleep(1); sync_now=A.get_by_role('button',name='⟳ Sync now')
    A.wait_for_function("Sync.state==='ok' && !Sync.running"); time.sleep(4); A.evaluate("Sync.run()"); time.sleep(2.5); wait_sync(A)
    st=[s for s in state()['stories'] if s['headline']=='Budget passes at midnight'][0]
    ok(st['status']=='published' and not st.get('publish_at') and state()['dueCalls']>=1,'when the time comes the app asks the database, and the story is published')
    A.evaluate("Sync.run()"); time.sleep(1.5); wait_sync(A)
    ok(A.evaluate("Stories.list.find(x=>x.headline==='Budget passes at midnight').status")=='published','the app picks up the published status and no longer shows it as scheduled')
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
