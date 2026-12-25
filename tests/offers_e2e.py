import os,re,sys,time,json,subprocess,urllib.request,urllib.error
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE)
URL='http://localhost:8765/Mediary.html'; MOCK='http://localhost:54321'; SECRET='mock-billing-secret-0123456789abcdef'
INIT="""(()=>{ window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}; })()"""
web=subprocess.Popen(['python3','-m','http.server','8765','-d',os.path.join(ROOT,'dist')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
srv=subprocess.Popen(['node',os.path.join(HERE,'mock-supabase.js')],stdout=subprocess.DEVNULL,env=dict(os.environ,MOCK_PLANS='1',MOCK_BILLING='1')); time.sleep(1)
def state(): return json.load(urllib.request.urlopen(MOCK+'/__state'))
fails=[]
def ok(c,m):
    print(('PASS ' if c else 'FAIL ')+m)
    if not c: fails.append(m)
errs=[]
def rpc(fn,args,auth=None):
    h={'apikey':'sb_publishable_test','Content-Type':'application/json'}
    if auth: h['Authorization']=auth
    try:
        r=urllib.request.urlopen(urllib.request.Request(MOCK+'/rest/v1/rpc/'+fn,data=json.dumps(args).encode(),headers=h,method='POST')); t=r.read().decode(); return r.status,(json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t=e.read().decode()
        try: return e.code,json.loads(t)
        except Exception: return e.code,{'message':t}
MODE={'verify':'success','amount':None}
def api(route,request):
    """stands in for api/billing.js + Paystack: checkout asks the (mock) database; verify answers the way Paystack would, then the database decides"""
    if request.method=='GET': return route.fulfill(status=200,content_type='application/json',body=json.dumps({'paystack':{'configured':True,'db_secret':True,'webhook_secret':False,'mode':'test'}}))
    body=json.loads(request.post_data); auth=request.headers.get('authorization')
    if body['op']=='checkout':
        code,r=rpc('billing_start_checkout',{'plan':body['plan'],'cyc':body['cycle'],'auto_renew':body.get('auto_renew') is True,**({'promo':body['promo']} if body.get('promo') else {})},auth); MODE['sent']=body
        if code!=200: return route.fulfill(status=400,content_type='application/json',body=json.dumps(r))
        if r.get('scheduled'): return route.fulfill(status=200,content_type='application/json',body=json.dumps(r))
        MODE['last']=r['reference']
        return route.fulfill(status=200,content_type='application/json',body=json.dumps({'url':URL+'?trxref='+r['reference']+'&reference='+r['reference'],'reference':r['reference']}))
    if body['op']=='verify':
        p=[x for x in state()['payments'] if x['reference']==body['reference']]
        if not p: return route.fulfill(status=404,content_type='application/json',body=json.dumps({'message':'That payment was not found on your account'}))
        amt=MODE['amount'] if MODE['amount'] is not None else p[0]['amount_kobo']
        code,r=rpc('billing_confirm_payment',{'secret':SECRET,'ref':body['reference'],'paid_kobo':amt,'cur':'NGN','prov_status':MODE['verify'],'chan':'card'})
        if r.get('status')=='success' and not r.get('duplicate'): rpc('billing_save_method',{'secret':SECRET,'ref':body['reference'],'auth_code':'AUTH_test1','cust_email':'x@y.z','reusable':True,'brand':'visa','last4':'4081','exp_m':'09','exp_y':'2030','bank_':'Test Bank'})
        return route.fulfill(status=200,content_type='application/json',body=json.dumps(r))
    if body['op']=='cards_sync': return route.fulfill(status=200,content_type='application/json',body=json.dumps({'retired':1}))
    route.fulfill(status=400,content_type='application/json',body='{"message":"Unknown request"}')
def newpage(b,name):
    ctx=b.new_context(accept_downloads=True,viewport={'width':1400,'height':900}); ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script(INIT); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); ctx.route('**/api/billing**',api); pg=ctx.new_page()
    pg.on('pageerror',lambda e:errs.append(name+' PAGEERR '+str(e))); return ctx,pg
def signup(pg,email,name,pw='password123'):
    pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill(name)
    pg.locator('input[type=email]').fill(email); pg.locator('input[type=password]').fill(pw); pg.get_by_role('button',name='Create account').click()
READY="!document.querySelector('#gate') && typeof Org!=='undefined' && Org.current && document.querySelector('#outletbox').textContent.includes(Org.current.name)"
def create_outlet(pg,name,slug):
    pg.wait_for_selector('text=Create a new outlet'); pg.locator('input[placeholder="e.g. The Daily Courier"]').fill(name); pg.locator('input[placeholder="daily-courier"]').fill(slug)
    pg.get_by_role('button',name='Create outlet').click(); pg.wait_for_function(READY)
def plan_page(pg): pg.goto(URL+'#plan'); pg.wait_for_selector('text=Your subscription'); time.sleep(.3)
def card(pg,name): return pg.locator('.plancard',has=pg.locator('h3',has_text=re.compile('^'+name+'$')))
def pay(pg,btn_name,pay_label):
    card(pg,btn_name[0]).get_by_role('button',name=re.compile(btn_name[1])).click(); pg.wait_for_selector('.modal-ov .modal'); pg.get_by_role('button',name=re.compile(pay_label)).click()
    pg.wait_for_selector('text=Payment received',timeout=15000)

def sub_card(pg): return pg.locator('.card',has_text='Your subscription').first.inner_text()
def me_sub(email):
    s=state(); uid=[x['id'] for x in s['profiles'] if x['email']==email][0]; return uid,s['subs'].get(uid)
def page_for(b,name,email,outlet,slug):
    c,pg=newpage(b,name); pg.goto(URL); pg.wait_for_selector('#gate'); signup(pg,email,name); pg.wait_for_selector('text=Set up your media outlet'); create_outlet(pg,outlet,slug); return c,pg
def buy_starter(pg):
    plan_page(pg); card(pg,'Starter').get_by_role('button',name=re.compile('monthly')).click(); pg.wait_for_selector('.modal-ov .modal'); pg.get_by_role('button',name=re.compile('^Pay ₦')).click(); pg.wait_for_selector('text=Payment received',timeout=15000); pg.get_by_role('button',name='See my plan').click(); pg.wait_for_selector('text=paid until'); time.sleep(.3)
def go(pg,h,sel): pg.goto(URL+h); pg.reload(); pg.wait_for_selector(sel,timeout=10000); time.sleep(.3)
def confirm_modal(pg,label):
    pg.wait_for_selector('.modal-ov .modal'); pg.locator('.modal').get_by_role('button',name=label).click(); time.sleep(.4)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=page_for(b,'Owen Owner','owner@pp.test','Mediary HQ','hq')           # the first account is the platform owner
    # 1. the trial offer
    plan_page(A); ok(A.locator('#trial-offer').count()==1 and '14 days' in A.locator('#trial-offer').inner_text() and 'No card needed' in A.locator('#trial-offer').inner_text(),'a new account is offered a 14-day trial with no card')
    ok('Try Starter free' in A.locator('#trial-offer').inner_text(),'the offer names the plan from the Console setting')
    A.locator('#trial-start').click(); A.wait_for_selector('#trial-state',timeout=8000); time.sleep(.4)
    uid,sub=me_sub('owner@pp.test'); ok(sub and sub['source']=='trial' and sub['plan_id']=='starter','starting the trial gives Starter with source "trial"')
    t=A.locator('#trial-state').inner_text(); ok('Free trial' in t and 'Starter' in t and '14 days left' in t or '13 days left' in t,'the Plan page shows the trial and the days left: '+t[:80].replace('\n',' '))
    ok('nothing will be charged' in t,'it says nothing will be charged')
    ok(A.locator('#trial-offer').count()==0,'the offer disappears once the trial has started')
    ok(not [x for x in state()['payments'] if x['account_id']==uid],'no payment was created')
    ok('Cancel subscription' not in A.locator('.card',has_text='Your subscription').first.inner_text(),'a trial has no cancel button (nothing to cancel)')
    ok(card(A,'Pro').get_by_role('button',name=re.compile('^Choose monthly')).count()==1,'during a trial the plan buttons say Choose, not Renew or Upgrade')
    # 2. Console: trial settings
    go(A,'#console/offers/trials','#tr-save'); ok(A.locator('#tr-days').input_value()=='14' and A.locator('#tr-on').is_checked(),'trial settings show 14 days and on')
    ok('Trials started' in A.locator('body').inner_text(),'the stats show trials started')
    A.locator('#tr-days').fill('0'); A.locator('#tr-save').click(); A.wait_for_selector('text=1 to 60'); ok(True,'a 0-day trial is refused')
    A.locator('#tr-days').fill('10'); A.locator('#tr-save').click(); A.wait_for_selector('text=Trial settings saved'); time.sleep(.5)
    go(A,'#console/offers/trials','#tr-save'); ok(A.locator('#tr-days').input_value()=='10','trial settings persist after a reload')
    A.locator('#tr-days').fill('14'); A.locator('#tr-save').click(); A.wait_for_selector('text=Trial settings saved'); time.sleep(.4)
    ok('owner@pp.test' in A.locator('table').last.inner_text(),'the recent-trials table lists the account')
    # 3. Console: promo codes
    go(A,'#console/offers/codes','#pc-new'); ok('No promo codes yet' in A.locator('body').inner_text(),'there are no codes to start with')
    def newcode(code,kind='percent',value='20',maxu='',plans=None,cycle=None):
        A.locator('#pc-new').click(); A.wait_for_selector('#pc-save'); A.locator('#pc-code').fill(code); A.locator('#pc-kind').select_option(kind); A.locator('#pc-value').fill(value)
        if maxu: A.locator('#pc-max').fill(maxu)
        if cycle: A.locator('#pc-cycle').select_option(cycle)
        for pid in plans or []: A.locator('input[data-plan="%s"]'%pid).check()
        A.locator('#pc-save').click()
    newcode('BAD','percent','150'); A.wait_for_selector('.modal .small:has-text("above 100")'); ok(True,'a code over 100 percent is refused in the form')
    A.locator('#pc-value').fill('20'); A.locator('#pc-code').fill('launch20'); A.locator('#pc-max').fill('2'); A.locator('#pc-save').click(); A.wait_for_selector('text=Code created'); time.sleep(.6)
    row=A.locator('tr[data-code="LAUNCH20"]'); ok(row.count()==1 and '20% off' in row.inner_text() and '0 / 2' in row.inner_text() and 'Live' in row.inner_text(),'the new code is stored in capitals, shows 20% off, 0 / 2 uses and Live')
    newcode('LAUNCH20','fixed','500'); A.wait_for_selector('.modal .small:has-text("already exists")'); ok(True,'a duplicate code is refused'); A.get_by_role('button',name='Cancel').click()
    A.locator('#pc-new').click(); A.wait_for_selector('#pc-save'); A.locator('#pc-code').fill('ANNUAL500'); A.locator('#pc-kind').select_option('fixed'); A.locator('#pc-value').fill('500'); A.locator('#pc-cycle').select_option('annual'); A.locator('#pc-save').click(); A.wait_for_selector('text=Code created'); time.sleep(.5)
    ok('₦500' in A.locator('tr[data-code="ANNUAL500"]').inner_text() and 'Annual only' in A.locator('tr[data-code="ANNUAL500"]').inner_text(),'a naira code shows its amount and Annual only')
    A.locator('#pc-new').click(); A.wait_for_selector('#pc-save'); A.locator('#pc-code').fill('PAUSEME'); A.locator('#pc-value').fill('10'); A.locator('#pc-save').click(); A.wait_for_selector('text=Code created'); time.sleep(.5)
    A.locator('tr[data-code="PAUSEME"]').get_by_role('button',name='Pause').click(); A.wait_for_selector('text=Code paused'); time.sleep(.5); ok('Paused' in A.locator('tr[data-code="PAUSEME"]').inner_text(),'a code can be paused')
    # 4. a second person pays with a code
    cb,B=page_for(b,'Bola Buyer','bola@pp.test','Bola Post','bolapost'); plan_page(B)
    ok(B.locator('#trial-offer').count()==1,'a second new account is offered a trial too')
    card(B,'Starter').get_by_role('button',name=re.compile('monthly')).click(); B.wait_for_selector('.modal-ov .modal'); price=B.locator('.modal .price').inner_text()
    ok(B.locator('#promo-in').count()==1,'the payment review has a promo code box on a first payment')
    B.locator('#promo-in').fill('NOPE'); B.locator('#promo-apply').click(); B.wait_for_selector('#promo-msg:has-text("not valid")'); ok(B.locator('.modal .price').inner_text()==price,'an unknown code is refused and the price stays')
    B.locator('#promo-in').fill('pauseme'); B.locator('#promo-apply').click(); B.wait_for_selector('#promo-msg:has-text("not valid")'); ok(True,'a paused code is refused')
    B.locator('#promo-in').fill('ANNUAL500'); B.locator('#promo-apply').click(); B.wait_for_selector('#promo-msg:has-text("annual payments only")'); ok(True,'an annual-only code is refused on a monthly payment')
    B.locator('#promo-in').fill(' launch20 '); B.locator('#promo-apply').click(); B.wait_for_selector('#rv-promo'); t=B.locator('#rv-promo').inner_text()
    ok('LAUNCH20' in t and '20% off' in t,'a good code adds a line to the review: '+t.replace('\n',' '))
    m=re.search(r'₦([\d,]+)',price); p0=int(m.group(1).replace(',','')); newp=B.locator('.modal .price').inner_text(); p1=int(re.search(r'₦([\d,]+)',newp).group(1).replace(',',''))
    ok(abs(p1-p0*0.8)<1,'the price to pay drops by 20 percent (%d to %d)'%(p0,p1))
    ok(B.locator('#promo-in').count()==0 and B.locator('#promo-remove').count()==1,'once applied the box becomes "Code applied" with a remove link')
    B.locator('#promo-remove').click(); B.wait_for_selector('#promo-in'); ok(B.locator('#rv-promo').count()==0,'removing the code restores the full price')
    B.locator('#promo-in').fill('LAUNCH20'); B.locator('#promo-apply').click(); B.wait_for_selector('#rv-promo')
    B.get_by_role('button',name=re.compile('^Pay ₦')).click(); B.wait_for_selector('text=Payment received',timeout=15000)
    py=[x for x in state()['payments'] if x['status']=='success' and x.get('promo_code')=='LAUNCH20']; ok(len(py)==1 and py[0]['promo_kobo']==int(p0*100*0.2) and MODE['sent'].get('promo')=='LAUNCH20','the payment records the code and the discount; the server was sent the code')
    B.get_by_role('button',name='See my plan').click(); time.sleep(.6)
    with B.expect_popup() as pop: B.get_by_role('button',name='Receipt').first.click()
    rc=pop.value; rc.wait_for_load_state(); rt=rc.inner_text('body'); ok('Promo code LAUNCH20' in rt and 'Plan price' in rt,'the receipt shows the plan price and the code line'); rc.close()
    card(B,'Starter').get_by_role('button',name=re.compile('^Renew monthly')).click(); B.wait_for_selector('.modal-ov .modal'); ok(B.locator('#promo-in').count()==0,'a code box is not offered for a renewal'); B.get_by_role('button',name='Not now').click()
    # 5. the trial account pays with the code: it still counts as a first payment
    plan_page(A); card(A,'Pro').get_by_role('button',name=re.compile('^Choose monthly')).click(); A.wait_for_selector('.modal-ov .modal'); ok('free trial' in A.locator('.modal').inner_text(),'the review says the trial days are not added')
    ok(A.locator('#promo-in').count()==1,'a trial account can still use a code on its first payment')
    A.locator('#promo-in').fill('LAUNCH20'); A.locator('#promo-apply').click(); A.wait_for_selector('#rv-promo'); A.get_by_role('button',name=re.compile('^Pay ₦')).click(); A.wait_for_selector('text=Payment received',timeout=15000)
    uid,sub=me_sub('owner@pp.test'); ok(sub['source']=='paystack' and sub['plan_id']=='pro','paying during the trial makes it a paid Pro plan'); A.get_by_role('button',name='See my plan').click(); time.sleep(.5)
    ok('Free trial' not in A.locator('.card',has_text='Your subscription').first.inner_text(),'the trial banner is gone after paying')
    # 6. the code is now used up
    cc,C=page_for(b,'Chi Client','chi@pp.test','Chi Post','chipost'); plan_page(C); card(C,'Starter').get_by_role('button',name=re.compile('monthly')).click(); C.wait_for_selector('.modal-ov .modal')
    C.locator('#promo-in').fill('LAUNCH20'); C.locator('#promo-apply').click(); C.wait_for_selector('#promo-msg:has-text("fully used")'); ok(True,'a used-up code is refused')
    go(A,'#console/offers/codes','#pc-new'); r=A.locator('tr[data-code="LAUNCH20"]').inner_text(); ok('2 / 2' in r and 'Used up' in r,'the Console shows 2 / 2 uses and Used up: '+r.replace('\n',' '))
    A.locator('tr[data-code="LAUNCH20"]').get_by_role('button',name='Edit').click(); A.wait_for_selector('#pc-save'); ok(A.locator('#pc-code').is_disabled() and A.locator('#pc-value').is_disabled(),'a used code has its name and discount locked')
    A.locator('#pc-max').fill('1'); A.locator('#pc-save').click(); A.wait_for_selector('.modal .small:has-text("already used")'); ok(True,'maximum uses cannot go below the uses made'); A.get_by_role('button',name='Cancel').click()
    A.locator('tr[data-code="LAUNCH20"]').get_by_role('button',name='Delete').click(); confirm_modal(A,'Delete'); time.sleep(.3); ok(A.locator('tr[data-code="LAUNCH20"]').count()==1,'a used code cannot be deleted')
    A.locator('tr[data-code="PAUSEME"]').get_by_role('button',name='Delete').click(); confirm_modal(A,'Delete'); A.wait_for_selector('text=Code deleted'); time.sleep(.4); ok(A.locator('tr[data-code="PAUSEME"]').count()==0,'an unused code can be deleted')
    # 7. an account that has paid is no longer offered a trial; switching trials off hides the offer
    plan_page(B); ok(B.locator('#trial-offer').count()==0,'an account that has paid is not offered a trial')
    go(A,'#console/offers/trials','#tr-save'); A.locator('#tr-on').uncheck(); A.locator('#tr-save').click(); A.wait_for_selector('text=Trial settings saved'); time.sleep(.5)
    go(C,'#plan','text=Your subscription'); ok(C.locator('#trial-offer').count()==0,'with trials switched off the offer is gone')
    go(A,'#console/overview','text=Outlets'); go(A,'#console/founding/settings','#fs-save'); ok(True,'other console tabs still open')
    ok(B.locator('[data-nav=console]').count()==0,'a normal owner has no console')
    ok(not errs,'no script errors: '+str(errs[:2]))
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
