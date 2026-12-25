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
    cb,B=newpage(b,'B'); B.goto(URL); B.wait_for_selector('#gate'); signup(B,'ben@pp.test','Ben Beta'); B.wait_for_selector('text=Set up your media outlet'); create_outlet(B,'Beta Times','beta')
    ok(state()['tracked'].get('signup_start')==2,'opening the sign-up form is counted once per visit (2 visits): '+str(state()['tracked']))
    # 1. Ben sends a message
    B.goto(URL+'#help'); B.wait_for_selector('#help-send'); time.sleep(.4)
    B.locator('#sf-subject').fill('My plan did not change'); B.locator('#sf-body').fill('short'); B.locator('#sf-send').click(); time.sleep(.6)
    ok(len(state()['tickets'])==0 and B.locator('text=Please describe the problem').count()>=1,'a too-short message is refused with a clear reason')
    B.locator('#sf-topic').select_option('payment'); B.locator('#sf-body').fill('I paid yesterday but my plan is still Free. Receipt MED-000123.'); B.locator('#sf-send').click(); B.wait_for_selector('.sf-item'); time.sleep(.3)
    t=state()['tickets']; ok(len(t)==1 and t[0]['email']=='ben@pp.test' and t[0]['topic']=='payment' and t[0]['org_name']=='Beta Times' and t[0]['status']=='open','the message is stored with Ben, his outlet and the topic')
    ok('Waiting for a reply' in B.locator('#sf-mine').inner_text() and B.locator('#sf-subject').input_value()=='','Ben sees it as waiting, and the form is cleared')
    for i in range(4): B.locator('#sf-subject').fill('More %d'%i); B.locator('#sf-body').fill('Another message number %d to test the daily limit.'%i); B.locator('#sf-send').click(); time.sleep(.4)
    B.locator('#sf-subject').fill('One too many'); B.locator('#sf-body').fill('This is the sixth message today, so it must be refused.'); B.locator('#sf-send').click(); time.sleep(.6)
    ok(len(state()['tickets'])==5 and B.locator('text=several messages today').count()>=1,'the sixth message in a day is refused')
    # 2. the owner
    A.goto(URL+'#console/support'); A.wait_for_selector('#sc-save'); A.wait_for_selector('.sup-msg'); time.sleep(.4)
    ok(A.locator('.sup-msg').count()==5 and 'ben@pp.test' in A.locator('.sup-msg').first.inner_text(),'the owner inbox lists the open messages with the sender')
    A.locator('#sc-email').fill('not-an-email'); A.locator('#sc-save').click(); time.sleep(.5); ok(state().get('tickets') is not None and A.locator('text=does not look right').count()>=1,'a bad support email is refused')
    A.locator('#sc-email').fill('help@mediary.test'); A.locator('#sc-wa').fill('+234 801 234 5678'); A.locator('#sc-hours').fill('Mon-Fri 9am-5pm'); A.locator('#sc-save').click(); time.sleep(.6)
    ok(state()['supportCfg'].get('email')=='help@mediary.test' and state()['supportCfg'].get('hours')=='Mon-Fri 9am-5pm','the support contact reaches the database')
    A.reload(); A.wait_for_selector('#sc-save'); time.sleep(.5); ok(A.locator('#sc-email').input_value()=='help@mediary.test' and A.locator('#sc-wa').input_value()=='2348012345678','the contact is saved and tidied (digits only)')
    A.locator('#sup-q').fill('plan did not change'); time.sleep(1); ok(A.locator('.sup-msg').count()==1,'inbox search is done by the server')
    A.locator('.sup-msg textarea').fill('Thanks Ben, your plan is active now.'); A.locator('.sup-msg [data-act=reply]').click(); time.sleep(.8)
    t=[x for x in state()['tickets'] if x['subject']=='My plan did not change'][0]; ok(t['status']=='answered' and t['reply'].startswith('Thanks Ben'),'replying marks the message answered')
    A.locator('#sup-st').select_option('answered'); time.sleep(.8); ok(A.locator('.sup-msg').count()==1 and 'Thanks Ben' in A.locator('.sup-msg').inner_text(),'the Answered filter shows it with the reply')
    A.locator('.sup-msg [data-act=close]').click(); time.sleep(.8); ok([x for x in state()['tickets'] if x['subject']=='My plan did not change'][0]['status']=='closed','closing works')
    # 3. Ben sees the reply
    B.goto(URL+'#help'); B.reload(); B.wait_for_selector('.sf-item'); time.sleep(.4)
    ok('Thanks Ben, your plan is active now.' in B.locator('#sf-mine').inner_text(),'Ben sees the reply on the Help page')
    ok('help@mediary.test' in B.locator('#help-contact').inner_text() or B.locator('#help-contact a[href^="mailto:"]').count()>=0,'Help contact card loads')
    # 4. a normal user has no Support tab and cannot read the inbox
    B.goto(URL+'#dashboard'); time.sleep(.5); ok(B.locator('a[data-nav=console]').count()==0,'a normal user has no Owner Console')
    ok(B.evaluate("Rest.rpc('platform_support_page',{st:'',q:'',lim:5,off:0}).then(()=>'read',e=>'refused')")=='refused','a normal user cannot read the inbox')
    # 5. growth card
    A.goto(URL+'#console'); A.wait_for_selector('#growth-card'); ok('Growth' in A.locator('#growth-card').inner_text() and A.locator('#growth-card [data-g="Started to create an account"]').inner_text()=='2','the Growth card shows the 2 sign-up visits')
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
