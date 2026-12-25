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
        code,r=rpc('billing_start_checkout',{'plan':body['plan'],'cyc':body['cycle'],'auto_renew':body.get('auto_renew') is True},auth); MODE['sent']=body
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
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    cc,C=newpage(b,'C'); C.goto(URL); C.wait_for_selector('#gate'); signup(C,'cara@pp.test','Cara'); C.wait_for_selector('text=Set up your media outlet'); create_outlet(C,'Cara News','cara')
    cd,D=newpage(b,'D'); D.goto(URL); D.wait_for_selector('#gate'); signup(D,'dan@pp.test','Dan'); D.wait_for_selector('text=Set up your media outlet'); create_outlet(D,'Dan Daily','dan')
    # 1. review: the box exists, is off by default, and is explained
    plan_page(C); card(C,'Starter').get_by_role('button',name=re.compile('monthly')).click(); C.wait_for_selector('.modal-ov .modal')
    box=C.locator('.modal input[type=checkbox]'); t=C.locator('.modal').inner_text()
    ok(box.count()==1 and not box.is_checked(),'the "renew automatically" box is there and OFF by default')
    ok('Off unless you tick it' in t and '3 days before' in t and 'Card payment only' in t and 'To pay today' in t and '₦2,500' in t,'the review explains it: optional, email 3 days before, card only, and shows the amount to pay today')
    ok('Credit for unused time' not in t,'no credit line when there is nothing to credit')
    box.check(); C.get_by_role('button',name=re.compile('Pay ₦2,500')).click(); C.wait_for_selector('text=Payment received',timeout=15000)
    ok(MODE['sent'].get('auto_renew') is True,'the tick is sent with the checkout')
    C.get_by_role('button',name='See my plan').click(); C.wait_for_selector('text=paid until'); time.sleep(.5)
    uid,sb=me_sub('cara@pp.test'); st=state()
    ok(sb['auto_renew'] is True and st['methods'][uid]['last4']=='4081','the server saved the card for this account and switched auto-renew on')
    t=sub_card(C); ok('visa ending 4081' in t.lower() and 'email you 3 days before' in t and 'Auto' not in t.split('Payments')[0].replace('Automatic','').replace('automatic',''),'the plan page shows the card brand and last 4 digits and what will happen')
    ok(C.get_by_role('button',name='Turn off automatic renewal').count()==1 and C.get_by_role('button',name='Remove saved card').count()==1,'turn-off and remove-card buttons are offered')
    ok('AUTH_test1' not in C.content(),'the card key is nowhere in the page')
    # 2. switch off and on
    C.get_by_role('button',name='Turn off automatic renewal').click(); C.wait_for_selector('text=Turn on automatic renewal'); uid,sb=me_sub('cara@pp.test')
    ok(not sb['auto_renew'] and 'not used while automatic renewal is off' in sub_card(C) and 'Automatic renewal on' not in sub_card(C),'turning it off is immediate and the page says the card is not used')
    C.get_by_role('button',name='Turn on automatic renewal').click(); C.wait_for_selector('text=Turn off automatic renewal'); ok(me_sub('cara@pp.test')[1]['auto_renew'],'and it can be turned on again while a card is saved')
    # 3. proration on an upgrade
    card(C,'Pro').get_by_role('button',name=re.compile('^Upgrade monthly')).click(); C.wait_for_selector('.modal-ov .modal'); t=C.locator('.modal').inner_text()
    ok('Credit for unused time on your current plan' in t and 'To pay today' in t and '₦5,000' in t and 'taken off the price' in t,'the upgrade review shows the plan price, the credit for unused time and the amount to pay today')
    m=re.search(r'−\s*₦([\d,]+)',t); credit=int(m.group(1).replace(',','')) if m else 0
    ok(2000<=credit<=2500,'the credit is close to the unused paid month (₦%d)'%credit)
    ok(re.search(r'Pay ₦2,\d{3}|Pay ₦3,\d{3}',C.locator('.modal').inner_text()) is not None and not C.locator('.modal input[type=checkbox]').is_checked(),'the pay button shows the reduced amount; the card box is off again for this payment')
    C.get_by_role('button',name=re.compile(r'^Pay ₦')).click(); C.wait_for_selector('text=Payment received',timeout=15000)
    py=[x for x in state()['payments'] if x['plan_id']=='pro'][-1]; ok(py['status']=='success' and py['credit_kobo']>=200000 and py['amount_kobo']+py['credit_kobo']==500000,'the payment records the charge and the credit, and they add up to the plan price')
    C.get_by_role('button',name='See my plan').click(); C.wait_for_selector('text=paid until')
    with C.context.expect_page() as pop: C.get_by_role('button',name='Receipt').first.click()
    r=pop.value; r.wait_for_load_state(); rt=r.inner_text('body'); ok('Credit for unused time' in rt and 'Plan price' in rt and '₦5,000' in rt,'the receipt shows plan price, credit and the amount paid'); r.close()
    ok(me_sub('cara@pp.test')[1]['auto_renew'],'upgrading without ticking the box leaves the existing automatic renewal as it was')
    # 4. paying without the tick never saves a card
    plan_page(D); card(D,'Starter').get_by_role('button',name=re.compile('monthly')).click(); C2=D.locator('.modal'); D.wait_for_selector('.modal-ov .modal'); D.get_by_role('button',name=re.compile('Pay ₦2,500')).click(); D.wait_for_selector('text=Payment received',timeout=15000)
    D.get_by_role('button',name='See my plan').click(); D.wait_for_selector('text=paid until'); uid,sb=me_sub('dan@pp.test')
    ok(MODE['sent'].get('auto_renew') is not True and uid not in state()['methods'] and not sb.get('auto_renew'),'paying without the tick saves no card and turns nothing on')
    ok(D.get_by_role('button',name=re.compile('automatic renewal|Remove saved card')).count()==0 and 'does not charge you automatically' in sub_card(D),'that account sees no card controls and the "never charged by itself" message')
    # 5. remove the card
    C.get_by_role('button',name='Remove saved card').click(); C.wait_for_selector('.modal-ov .modal'); ok('Paystack will be told to forget this card' in C.locator('.modal').inner_text(),'removing asks first and says what happens')
    C.locator('.modal').get_by_role('button',name='Remove card').click(); C.wait_for_selector('text=Remove saved card',state='detached',timeout=8000); uid,sb=me_sub('cara@pp.test'); st=state()
    ok(uid not in st['methods'] and not sb['auto_renew'] and len(st['retired'])==1 and sb['plan_id']=='pro','the card is removed, auto-renew is off, Paystack is queued to forget it, and the plan itself is untouched')
    ok('Automatic renewal on' not in sub_card(C) and C.get_by_role('button',name=re.compile('automatic renewal')).count()==0,'the page no longer shows card controls')
    # 6. history marks automatic renewals
    st=state(); uid=me_sub('cara@pp.test')[0]; st_pay=[x for x in st['payments'] if x['account_id']==uid]; ok(len(st_pay)==2,'two payments on this account')
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
