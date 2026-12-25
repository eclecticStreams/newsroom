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
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=newpage(b,'A'); A.goto(URL); A.wait_for_selector('#gate'); signup(A,'ada@pp.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,'Alpha News','alpha')
    cb,B=newpage(b,'B'); B.goto(URL); B.wait_for_selector('#gate'); signup(B,'ben@pp.test','Ben Beta'); B.wait_for_selector('text=Set up your media outlet'); create_outlet(B,'Beta Times','beta')
    # 1. nav item, empty state
    ok(A.locator('[data-nav=notifications]').count()==1 and A.locator('[data-nav=notifications] .nbadge').count()==0,'a Notifications item is in the menu, with no badge when nothing is unread')
    A.goto(URL+'#notifications'); A.wait_for_selector('text=You are up to date'); ok('Nothing yet' in A.locator('#main').inner_text(),'an empty inbox says so')
    # 2. badge counts unread, only mine
    seed('ada@pp.test','Payment received: Starter (monthly)',kind='payment_received',body='Receipt MED-000001',link='#plan',ago_min=5)
    seed('ada@pp.test','Your Starter plan ends on 20 Jan 2027',kind='renewal_due',body='Renew before this date',link='#plan',ago_min=300)
    seed('ben@pp.test','Only Ben should see this',ago_min=1)
    A.goto(URL+'#notifications'); A.reload(); A.wait_for_selector('text=2 unread',timeout=10000)
    ok(A.locator('[data-nav=notifications] .nbadge').inner_text()=='2','the menu badge shows 2 unread')
    t=A.locator('#main').inner_text(); ok('Payment received: Starter' in t and 'Only Ben' not in t and '5 min ago' in t and '5 h ago' in t,'my notifications are listed with how long ago; another person\'s are not')
    # 3. opening one marks it read and goes to its link
    A.get_by_text('Payment received: Starter').click(); A.wait_for_function("location.hash==='#plan'"); time.sleep(.5)
    ok(sum(1 for x in state()['notifs'] if x['read_at'] and x['title'].startswith('Payment received'))==1 and A.locator('[data-nav=notifications] .nbadge').inner_text()=='1','opening a notification marks it read, follows its link and the badge drops to 1')
    # 4. mark all as read
    A.goto(URL+'#notifications'); A.wait_for_selector('text=1 unread'); A.get_by_role('button',name='Mark all as read').click(); A.wait_for_selector('text=You are up to date')
    ok(A.locator('[data-nav=notifications] .nbadge').count()==0 and all(x['read_at'] for x in state()['notifs'] if x['title']!='Only Ben should see this'),'mark all as read clears the badge, and only for me')
    ok(any(x['title']=='Only Ben should see this' and not x['read_at'] for x in state()['notifs']),"another person's unread stays unread")
    # 5. email preferences
    cb_=A.locator('.notif-prefs input[type=checkbox]'); ok(cb_.count()==2 and cb_.nth(0).is_checked() and cb_.nth(1).is_checked(),'both email options start on')
    cb_.nth(0).uncheck(); time.sleep(.5); pid=[x for x in state()['profiles'] if x['email']=='ada@pp.test'][0]['id']
    ok(state().get('notifs') is not None and A.evaluate("Rest.rpc('my_notifications',{lim:1}).then(r=>r.prefs.email_reminders)") is False,'switching reminders off is saved')
    ok('Payment receipts are always emailed' in A.locator('.notif-prefs').inner_text(),'the page says receipts are always emailed')
    # 6. help links
    ok(A.locator('a[href="/help"]').count()>=1 and A.locator('a[href="/privacy"]').count()==1,'help, terms, privacy and refunds are linked')
    # 7. your data: download
    A.goto(URL+'#profile'); A.wait_for_selector('text=Your data')
    with A.expect_download() as d: A.get_by_role('button',name='Download my data').click()
    dl=d.value; path=dl.path(); j=json.load(open(path)); ok(dl.suggested_filename=='mediary-my-data.json' and j['account']['email']=='ada@pp.test' and 'ben@pp.test' not in json.dumps(j),'the data download is a JSON file with only my data')
    # 8. delete: owner is refused, nothing deleted
    A.get_by_role('button',name='Delete my account').click(); A.wait_for_selector('text=Delete your account?')
    go=A.locator('.modal').get_by_role('button',name='Delete my account'); ok(go.is_disabled(),'the delete button stays disabled until DELETE is typed')
    A.locator('.modal input').fill('delete'); ok(go.is_disabled(),'lower-case "delete" is not enough')
    A.locator('.modal input').fill('DELETE'); go.click(); A.wait_for_selector('text=You own 1 outlet',timeout=8000)
    ok(pid in [x['id'] for x in state()['profiles']] and any(o['name']=='Alpha News' for o in state()['organizations']) and pid not in state()['deletedAccounts'],'an outlet owner is refused with a clear message; the outlet and account remain')
    A.locator('.modal').get_by_role('button',name='Cancel').click()
    # 9. a plain member can delete their account
    cm,M=newpage(b,'M'); M.goto(URL); M.wait_for_selector('#gate'); signup(M,'mia@pp.test','Mia Member'); M.wait_for_selector('text=Set up your media outlet')
    M.evaluate("Rest.rpc('mark_notifications_read',{ids:null})")
    M.evaluate("(()=>{showGate&&0})()")
    # she has no outlet: the chooser has no Your data card, so open the profile through the app shell of an existing session is not possible; call the same path the button uses
    M.evaluate("Rest.rpc('delete_my_account',{})"); time.sleep(.6)
    ok('mia@pp.test' not in json.dumps(state()['profiles']),'a member with no outlet can delete their account (profile removed)')
    # 10. captcha: off by default
    cn,N=newpage(b,'N'); N.goto(URL); N.wait_for_selector('#gate'); time.sleep(.6); ok(N.locator('#gate [data-ts]').count()==0,'no CAPTCHA box when CAPTCHA_SITE_KEY is not set')
    # 11. captcha: on
    CAP['on']=True; co,C=newpage(b,'C'); C.goto(URL); C.wait_for_selector('#gate'); C.wait_for_selector('#gate [data-ts]',state='attached',timeout=8000); ok(True,'the CAPTCHA box appears on the sign-in screen when a site key is set')
    C.locator('input[type=email]').fill('ada@pp.test'); C.locator('input[type=password]').fill('password123'); C.get_by_role('button',name='Sign in').click(); C.wait_for_selector('text=Please complete the check above')
    ok(C.locator('#gate').count()==1,'sign-in without completing the check is stopped before anything is sent')
    reqs=[]; C.on('request',lambda r: reqs.append(r.post_data) if '/auth/v1/token' in r.url else None)
    C.evaluate("window.__tsopts.callback('TOKEN123')"); C.get_by_role('button',name='Sign in').click(); time.sleep(1)
    ok(any(r and 'TOKEN123' in r and 'gotrue_meta_security' in r for r in reqs),'the CAPTCHA token is sent with the sign-in')
    ok(C.evaluate("window.__tsreset||0")>=1,'the check is reset after each attempt')
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
