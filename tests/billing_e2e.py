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
        code,r=rpc('billing_start_checkout',{'plan':body['plan'],'cyc':body['cycle']},auth)
        if code!=200: return route.fulfill(status=400,content_type='application/json',body=json.dumps(r))
        if r.get('scheduled'): return route.fulfill(status=200,content_type='application/json',body=json.dumps(r))
        MODE['last']=r['reference']
        return route.fulfill(status=200,content_type='application/json',body=json.dumps({'url':URL+'?trxref='+r['reference']+'&reference='+r['reference'],'reference':r['reference']}))
    if body['op']=='verify':
        p=[x for x in state()['payments'] if x['reference']==body['reference']]
        if not p: return route.fulfill(status=404,content_type='application/json',body=json.dumps({'message':'That payment was not found on your account'}))
        amt=MODE['amount'] if MODE['amount'] is not None else p[0]['amount_kobo']
        code,r=rpc('billing_confirm_payment',{'secret':SECRET,'ref':body['reference'],'paid_kobo':amt,'cur':'NGN','prov_status':MODE['verify'],'chan':'card'})
        return route.fulfill(status=200,content_type='application/json',body=json.dumps(r))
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
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=newpage(b,'A'); A.goto(URL); A.wait_for_selector('#gate'); signup(A,'admin@pp.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,'Alpha News','alpha')
    cb,B=newpage(b,'B'); B.goto(URL); B.wait_for_selector('#gate'); signup(B,'beta@pp.test','Ben Beta'); B.wait_for_selector('text=Set up your media outlet'); create_outlet(B,'Beta Times','beta')
    # ---- 1. a Free account sees the plans with buttons
    plan_page(B)
    ok(B.get_by_text('You are on the').count()>0 and B.locator('text=Free').count()>0,'a new account is shown as Free in the subscription card')
    ok(card(B,'Starter').get_by_role('button').count()==2 and card(B,'Pro').get_by_role('button').count()==2,'Starter and Pro each offer a monthly and an annual button')
    ok(card(B,'Free').get_by_role('button').count()==0,'the Free plan has no buy buttons')
    ok(card(B,'Starter').get_by_role('button',name=re.compile('annual')).inner_text().startswith('Upgrade annual') and '₦25,000' in card(B,'Starter').inner_text(),'prices come from the plan data (annual ₦25,000)')
    # ---- 2. review, pay, come back, confirmed by the server
    card(B,'Starter').get_by_role('button',name=re.compile('monthly')).click(); B.wait_for_selector('.modal-ov .modal')
    t=B.locator('.modal').inner_text(); ok('₦2,500' in t and 'does not charge you again by itself' in t and 'never sees your card' in t,'the review step states the price, the no-auto-charge rule and who sees the card')
    B.get_by_role('button',name=re.compile('Pay ₦2,500')).click(); B.wait_for_selector('text=Payment received',timeout=15000)
    s=state(); py=s['payments'][-1]
    ok(py['status']=='success' and py['receipt_no']=='MED-000001' and s['subs'][[k for k in s['subs']][-1]]['plan_id']=='starter','the verified payment is recorded with a receipt and Starter is active')
    B.get_by_role('button',name='See my plan').click(); B.wait_for_selector('text=paid until'); time.sleep(.3)
    ok('?reference' not in B.url and B.url.endswith('#plan'),'the payment reference is removed from the address bar')
    ok('paid until' in B.locator('.card',has_text='Your subscription').first.inner_text() and 'Starter' in B.locator('.card',has_text='Your subscription').first.inner_text(),'the subscription card shows Starter and its end date')
    ok(card(B,'Starter').get_by_role('button',name=re.compile('^Renew monthly')).count()==1 and card(B,'Pro').get_by_role('button',name=re.compile('^Upgrade')).count()==2,'the current plan now offers Renew, and Pro offers Upgrade')
    # ---- 3. receipt
    with B.context.expect_page() as pop: B.get_by_role('button',name='Receipt').first.click()
    r=pop.value; r.wait_for_load_state(); rt=r.inner_text('body'); ok('MED-000001' in rt and '₦2,500' in rt and 'Paystack' in rt and 'Starter' in rt,'the receipt shows number, plan, amount and Paystack'); r.close()
    # ---- 4. renewal adds time on top
    end1=[v for v in state()['subs'].values() if v['plan_id']=='starter'][0]['current_period_end']
    card(B,'Starter').get_by_role('button',name=re.compile('^Renew monthly')).click(); B.get_by_role('button',name=re.compile('Pay ₦2,500')).click(); B.wait_for_selector('text=Payment received',timeout=15000)
    end2=[v for v in state()['subs'].values() if v['plan_id']=='starter'][0]['current_period_end']
    ok(time.mktime(time.strptime(end2[:19],'%Y-%m-%dT%H:%M:%S'))-time.mktime(time.strptime(end1[:19],'%Y-%m-%dT%H:%M:%S'))>29*86400-5,'an early renewal extends from the current end date')
    B.get_by_role('button',name='See my plan').click(); B.wait_for_selector('text=paid until')
    # ---- 5. upgrade to Pro, then schedule a downgrade, then keep Pro
    pay(B,('Pro','^Upgrade annual'),r'Pay ₦4\d,\d{3}'); B.get_by_role('button',name='See my plan').click(); B.wait_for_selector('text=paid until')
    ok(any(v['plan_id']=='pro' for v in state()['subs'].values()),'upgrading to Pro applies after payment')
    ok(card(B,'Starter').get_by_role('button',name=re.compile('^Switch at renewal')).count()==2,'a lower plan is offered as "switch at renewal"')
    n_before=len(state()['payments']); card(B,'Starter').get_by_role('button',name=re.compile('^Switch at renewal: monthly')).click(); B.wait_for_selector('.modal-ov .modal')
    ok('Nothing is charged now' in B.locator('.modal').inner_text(),'the downgrade review says nothing is charged now'); B.get_by_role('button',name='Schedule the change').click(); B.wait_for_selector('text=Scheduled'); time.sleep(.3)
    ok(len(state()['payments'])==n_before and 'Switching to' in B.locator('.card',has_text='Your subscription').first.inner_text(),'a downgrade creates no payment and shows as scheduled')
    B.get_by_role('button',name=re.compile('^Keep Pro')).click(); B.wait_for_selector('text=Cancel subscription'); ok(B.get_by_text('Switching to').count()==0,'"Keep Pro" removes the scheduled downgrade')
    # ---- 6. cancel and undo
    B.get_by_role('button',name='Cancel subscription').click(); B.get_by_role('button',name='Cancel subscription').last.click(); B.wait_for_selector('text=is cancelled')
    ok('You keep it until' in B.inner_text('body') or 'is cancelled. You keep it until' in B.inner_text('body'),'cancelling says access continues to the end of the period')
    B.get_by_role('button',name='Keep my plan').click(); B.wait_for_selector('text=paid until'); ok(True,'a cancellation can be undone')
    # ---- 7. a failed and a mismatched payment never activate anything
    s0=json.dumps(state()['subs'],sort_keys=True); MODE['verify']='failed'
    card(B,'Pro').get_by_role('button',name=re.compile('^Renew monthly')).click(); B.get_by_role('button',name=re.compile('Pay ₦5,000')).click(); B.wait_for_selector('text=Payment not completed',timeout=15000)
    ok(json.dumps(state()['subs'],sort_keys=True)==s0 and state()['payments'][-1]['status']=='failed','a failed payment leaves the plan untouched and is recorded as failed'); B.get_by_role('button',name='Close').click()
    MODE['verify']='success'; MODE['amount']=100
    B.goto(URL+'#plan'); B.wait_for_selector('text=Your subscription'); card(B,'Pro').get_by_role('button',name=re.compile('^Renew monthly')).click(); B.get_by_role('button',name=re.compile('Pay ₦5,000')).click(); B.wait_for_selector('text=We are checking your payment',timeout=15000)
    ok(state()['payments'][-1]['status']=='review' and json.dumps(state()['subs'],sort_keys=True)==s0,'a payment of the wrong amount is held for review and activates nothing'); B.get_by_role('button',name='Close').click(); MODE['amount']=None
    # ---- 8. a forged return link does nothing
    B.goto(URL+'?reference=MED-FORGEDREF000&trxref=MED-FORGEDREF000'); B.wait_for_selector('text=Could not confirm yet',timeout=15000); ok(json.dumps(state()['subs'],sort_keys=True)==s0,'a made-up payment reference activates nothing'); B.get_by_role('button',name='Close').click()
    B.goto(URL+'?reference=not-a-reference#plan'); B.wait_for_selector('text=Your subscription'); ok(B.locator('text=Confirming your payment').count()==0,'a malformed reference is ignored')
    # ---- 9. Owner Console, Payments tab
    A.goto(URL+'#console/payments'); A.wait_for_selector('text=Online payment status'); time.sleep(.3); ct=A.inner_text('body')
    tot=sum(x['amount_kobo'] for x in state()['payments'] if x['status']=='success'); fmt='₦{:,}'.format(round(tot/100))   # (the Pro upgrade is now prorated, so the total is computed)
    ok('Received in total' in ct and fmt in ct and 'MED-000001' in ct and 'beta@pp.test' in ct,'the Console lists payments, receipts and the total received')
    ok('Paystack key found on the server (test mode)' in ct and 'api/paystack-webhook' in ct and 'online payment is ON' in ct,'the Console shows the setup status and the webhook address')
    A.get_by_role('link',name=re.compile('^Failed or not completed')).click(); time.sleep(.3); ok('Failed' in A.inner_text('body') or 'Not completed' in A.inner_text('body'),'the Failed filter shows the failed payment')
    A.get_by_role('link',name=re.compile('^Needs a check')).click(); time.sleep(.3); ok('Paid 100 but' in A.inner_text('body'),'the Needs-a-check filter shows the mismatched payment and why')
    with A.expect_download() as dl: A.get_by_role('button',name='Download CSV').click()
    ok(dl.value.suggested_filename.startswith('mediary-payments-'),'payments can be downloaded as CSV')
    # a non-owner cannot read the payments report
    code,r=rpc('platform_payments',{}, 'Bearer '+B.evaluate("Auth.session.access_token")); ok(code!=200,'a non-owner cannot read the payments report')
    ok(not errs,'no page errors: '+'; '.join(errs[:3]))
finally:
  web.terminate(); srv.terminate()
print('\nFAILED: '+str(len(fails)) if fails else '\nALL PASSED'); sys.exit(1 if fails else 0)
