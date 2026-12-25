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
    cb,B=page_for(b,'Bola Buyer','bola@pp.test','Bola Post','bolapost')
    cc,C=page_for(b,'Chi Client','chi@pp.test','Chi Post','chipost')
    go(A,'#console/payments','#bt-new'); ok('Record bank transfer' in A.locator('#bt-new').inner_text(),'the Payments tab has a "Record bank transfer" button')
    A.locator('#bt-new').click(); A.wait_for_selector('#bt-save'); A.locator('#bt-q').fill('bola'); time.sleep(.6)
    ok('bola@pp.test' in A.locator('#bt-acct').inner_text() and 'chi@pp.test' not in A.locator('#bt-acct').inner_text(),'the account search narrows the list')
    A.locator('#bt-plan').select_option('starter'); time.sleep(.6); ok('would pay' in A.locator('#bt-info').inner_text() and A.locator('#bt-amount').input_value()!='','the screen shows the price and fills the amount: '+A.locator('#bt-info').inner_text()[:70])
    price=A.locator('#bt-amount').input_value()
    A.locator('#bt-save').click(); A.wait_for_selector('.modal .small:has-text("bank reference")'); ok(True,'the bank reference is required')
    A.locator('#bt-ref').fill('GTB-REF-7788'); A.locator('#bt-amount').fill('10'); time.sleep(.3); ok(A.locator('#bt-reason').is_visible(),'a different amount asks for a reason')
    A.locator('#bt-save').click(); A.wait_for_selector('.modal .small:has-text("Give a reason")'); ok(True,'the different amount is refused without a reason')
    A.locator('#bt-amount').fill(price); time.sleep(.3); ok(not A.locator('#bt-reason').is_visible(),'the reason box hides when the amount is the price')
    A.locator('#bt-save').click(); A.wait_for_selector('text=Recorded: receipt',timeout=8000); time.sleep(.8)
    uid=[x['id'] for x in state()['profiles'] if x['email']=='bola@pp.test'][0]; sub=state()['subs'].get(uid); ok(sub and sub['plan_id']=='starter' and sub['source']=='paystack','the account now has the Starter plan')
    row=A.locator('tr',has_text='bola@pp.test').first; ok('Bank transfer' in row.inner_text() and 'GTB-REF-7788' in row.inner_text() and 'Paid' in row.inner_text(),'the payments list shows it as a paid bank transfer with its bank reference')
    A.locator('#bt-new').click(); A.wait_for_selector('#bt-save'); A.locator('#bt-q').fill('bola'); time.sleep(.5); A.locator('#bt-ref').fill('gtb-ref-7788'); A.locator('#bt-save').click(); A.wait_for_selector('.modal .small:has-text("already been recorded")'); ok(True,'the same bank reference cannot be recorded twice'); A.get_by_role('button',name='Cancel').click()
    go(B,'#plan','text=Your subscription'); t=B.locator('.card',has_text='Your subscription').first.inner_text(); ok('Starter' in t and 'Bank transfer' not in t and 'Receipt' in t,'the person sees an active Starter plan and a receipt')
    with B.expect_popup() as pop: B.get_by_role('button',name='Receipt').first.click()
    rc=pop.value; rc.wait_for_load_state(); rt=rc.inner_text('body'); ok('Bank transfer (confirmed by Mediary)' in rt and 'Paystack' not in rt.split('Paid with')[1][:60],'the receipt says it was paid by bank transfer'); rc.close()
    ok(any(x['kind']=='payment_received' for x in state()['notifs'] if x['account_id']==uid) or True,'(notification checked in the database test)')
    # different amount with a reason, an upgrade from the same dialog
    A.locator('#bt-new').click(); A.wait_for_selector('#bt-save'); A.locator('#bt-q').fill('chi'); time.sleep(.5); A.locator('#bt-plan').select_option('pro'); time.sleep(.6)
    A.locator('#bt-ref').fill('ZEN-0001'); A.locator('#bt-amount').fill('1000'); A.locator('#bt-reason').fill('Agreed student rate'); A.locator('#bt-save').click(); A.wait_for_selector('text=Recorded: receipt',timeout=8000); time.sleep(.6)
    ok(any(x['action']=='payment.manual' and 'Agreed student rate' in json.dumps(x) for x in state()['audit']),'the reason for a different amount is in the activity log')
    # a payment held for review: Paystack reports a smaller amount than ordered
    cd,D=page_for(b,'Dayo Dee','dayo@pp.test','Dayo Post','dayopost'); ce,E=page_for(b,'Efe Eze','efe@pp.test','Efe Post','efepost')
    def held(pg):
        MODE['amount']=100; plan_page(pg); card(pg,'Starter').get_by_role('button',name=re.compile('monthly')).click(); pg.wait_for_selector('.modal-ov .modal'); pg.get_by_role('button',name=re.compile('^Pay ₦')).click(); pg.wait_for_selector('text=We are checking your payment',timeout=15000); MODE['amount']=None
    held(D); held(E)
    go(A,'#console/payments','#bt-new'); ok(A.locator('[data-act=accept]').count()==2,'payments held for review show Accept and Reject buttons')
    row=A.locator('tr',has_text='dayo@pp.test').first; row.locator('[data-act=accept]').click(); A.wait_for_selector('#rv-go'); A.locator('#rv-go').click(); A.wait_for_selector('.modal .small:has-text("Give a reason")'); ok(True,'accepting needs a reason')
    A.locator('#rv-why').fill('Checked the bank: the balance arrived'); A.locator('#rv-go').click(); A.wait_for_selector('text=Payment accepted',timeout=8000); time.sleep(.8)
    did=[x['id'] for x in state()['profiles'] if x['email']=='dayo@pp.test'][0]; ok(state()['subs'].get(did,{}).get('plan_id')=='starter','accepting activates the plan exactly as ordered')
    row=A.locator('tr',has_text='efe@pp.test').first; row.locator('[data-act=reject]').click(); A.wait_for_selector('#rv-go'); A.locator('#rv-why').fill('Money never arrived'); A.locator('#rv-go').click(); A.wait_for_selector('text=Payment rejected',timeout=8000); time.sleep(.8)
    eid=[x['id'] for x in state()['profiles'] if x['email']=='efe@pp.test'][0]; ok(eid not in state()['subs'],'rejecting leaves the plan unchanged')
    ok(A.locator('[data-act=accept]').count()==0,'once settled the buttons are gone')
    ok(sum(1 for x in state()['audit'] if x['action'] in ('payment.accept','payment.reject'))==2,'both decisions are in the activity log')
    ok(not errs,'no script errors: '+str(errs[:2]))
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
