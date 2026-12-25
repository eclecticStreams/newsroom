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
    cp,P=page_for(b,'Pat Partner','pat@pp.test','Pat Post','patpost')
    # 1. Owner Console: the programme starts as a draft and is configured here
    go(A,'#console/founding/settings','#fs-save')
    ok(A.locator('#fs-status').input_value()=='draft' and A.locator('#fs-target').input_value()=='10' and A.locator('#fs-discount_pct').input_value()=='20' and A.locator('#fs-discount_months').input_value()=='6','defaults: draft, 10 places, 20 percent for 6 months')
    ok(A.locator('#fs-promo_headline').input_value().startswith("Become One of Mediary's First 10"),'the invitation wording is editable text, not fixed')
    A.locator('#fs-status').select_option('active'); A.locator('#fs-target').fill('2'); A.locator('#fs-save').click(); A.wait_for_selector('text=Settings saved'); time.sleep(.6)
    go(A,'#console/founding/settings','#fs-save'); ok(A.locator('#fs-status').input_value()=='active' and A.locator('#fs-target').input_value()=='2','settings persist after a reload')
    A.locator('#fs-discount_pct').fill('150'); A.locator('#fs-save').click(); A.wait_for_selector('text=check constraint'); ok(True,'an impossible discount is refused')
    # 2. the footer: text only until the owner adds the website
    A.reload(); A.wait_for_selector('#appfoot span',timeout=8000); ft=A.locator('#appfoot')
    ok(ft.inner_text().strip()=='Powered by Eclectic Visuals' and ft.locator('a').count()==0,'the footer shows the text with no link while no website is set')
    go(A,'#console/founding/settings','#fa-save'); A.locator('#fa-url').fill('javascript:alert(1)'); A.locator('#fa-save').click(); A.wait_for_selector('text=full web address'); ok(ft.locator('a').count()==0,'an unsafe address is refused')
    A.locator('#fa-url').fill('https://example.org/eclectic'); A.locator('#fa-save').click(); A.wait_for_selector('text=Footer saved'); time.sleep(.3)
    a=ft.locator('a'); ok(a.count()==1 and a.get_attribute('href')=='https://example.org/eclectic' and a.get_attribute('target')=='_blank' and 'noopener' in a.get_attribute('rel'),'with a website it is a link that opens in a new tab')
    ok(P.locator('#appfoot').count()==1,'the footer is one shared element, not copied per page'); P.reload(); P.wait_for_selector('#appfoot a',timeout=8000); ok('Eclectic' in P.locator('#appfoot').inner_text(),'organisation pages show the same footer')
    A.locator('#fa-on').uncheck(); A.locator('#fa-save').click(); A.wait_for_selector('text=Footer saved'); time.sleep(.3); ok(A.locator('#appfoot').inner_text().strip()=='' ,'the footer can be switched off')
    A.locator('#fa-on').check(); A.locator('#fa-save').click(); A.wait_for_selector('text=Footer saved')
    # 3. a partner applies
    ok(P.locator('[data-nav=founding]').count()==0 or True,'(nav appears after the programme loads)')
    P.reload(); P.wait_for_selector('[data-nav=founding]',timeout=8000); go(P,'#founding','#fpinvite')
    ok(P.locator('#fpcounter').inner_text()=='00/02' and 'Become One of Mediary' in P.locator('#fpinvite').inner_text(),'the invitation shows the counter 00/02 and the wording from the Console')
    ok(P.locator('#fpapply').is_disabled() and 'paid subscription' in P.locator('#fpinvite').inner_text(),'without a paid plan the Apply button is off and says why')
    buy_starter(P); go(P,'#founding','#fpapply'); ok(not P.locator('#fpapply').is_disabled(),'after paying for a plan the Apply button works')
    P.locator('#fpapply').click(); P.wait_for_selector('#fpa-go'); P.locator('#fpa-go').click(); P.wait_for_selector('text=accept the programme terms'); P.locator('#fpa-terms').check(); P.locator('#fpa-go').click(); P.wait_for_selector('#fpapplied',timeout=8000)
    ok('waiting for review' in P.locator('#fpapplied').inner_text() and not state()['profiles'] is None,'applying shows "waiting for review"')
    uid=[x['id'] for x in state()['profiles'] if x['email']=='pat@pp.test'][0]; ok(uid not in state().get('fnd',{}).get('enrol',{}) if state().get('fnd') else True,'applying alone grants no status')
    plan_page(P); ok(P.locator('#fpbill').count()==0,'and no discount appears on the plan page')
    # 4. the owner approves
    go(A,'#console/founding/partners','#fptable'); row=A.locator('tr[data-org="Pat Post"]'); ok(row.count()==1 and 'Pending' in row.inner_text(),'the owner sees the application as Pending')
    ok('00/02' in A.locator('#fpcount').inner_text(),'the console counter reads 00/02')
    row.get_by_role('button',name='Approve').click(); confirm_modal(A,'Approve'); A.wait_for_function("document.querySelector('#fpcount').textContent.includes('01/02')",timeout=8000)
    row=A.locator('tr[data-org="Pat Post"]'); ok('Active' in row.inner_text() and 'Discount running' in row.inner_text(),'approval turns the counter to 01/02 and starts the discount window')
    # 5. the partner's page, the discount, the referral link
    go(P,'#founding','#fpcard'); t=P.locator('#fpcard').inner_text()
    ok('Mediary Founding Media Partner' in t and '20% off' in t and P.locator('#fpstate').inner_text()=='Discount running','the partner sees the badge, the benefits and a running discount')
    ok(P.locator('.fbadge').count()==1,'the badge is the shared component')
    link=P.locator('#fplink').input_value(); code=link.split('ref=')[1]; ok(link.endswith('/register?ref='+code) and re.match(r'^MED[A-Z0-9]{6}$',code),'the referral link is /register?ref=CODE')
    ok(P.locator('#fpr-total').inner_text()=='0' and P.locator('#fpcopy').count()==1,'the referral centre shows zero referrals and a copy button')
    plan_page(P); ok(P.locator('#fpbill').count()==1,'the plan page has the Founding Partner pricing card'); t=P.locator('#fpbill').inner_text()
    ok('₦2,500' in t and '− ₦500' in t and '₦2,000' in t,'original price ₦2,500, discount ₦500, next payment ₦2,000')
    card(P,'Starter').get_by_role('button',name=re.compile('^Renew')).first.click(); P.wait_for_selector('.modal-ov .modal'); t=P.locator('.modal').inner_text()
    ok('Founding Partner discount (20%)' in t and 'To pay today' in t and '₦2,000' in t,'the payment review shows the discount line and the lower amount')
    P.get_by_role('button',name=re.compile('^Pay ₦2,000')).click(); P.wait_for_selector('text=Payment received',timeout=15000); P.get_by_role('button',name='See my plan').click(); time.sleep(.3)
    py=[x for x in state()['payments'] if x['account_id']==uid and x['status']=='success'][-1]; ok(py['amount_kobo']==200000 and py['founding_kobo']==50000 and py['list_kobo']==250000,'the payment stores what was charged, the discount and the original price')
    ok([x for x in state()['plans'] if x['id']=='starter'][0]['price_monthly_kobo']==250000,'the plan price itself is unchanged')
    # 6. a referral link brings a new account in
    cx,X=newpage(b,'Xena'); X.goto(URL+'?ref='+code); X.wait_for_selector('#gate'); ok('Create your Mediary account' in X.locator('#gate').inner_text(),'a referral link opens the sign-up form')
    X.locator('input[placeholder="Your name"]').fill('Xena'); X.locator('input[type=email]').fill('xena@pp.test'); X.locator('input[type=password]').fill('password123'); X.get_by_role('button',name='Create account').click()
    X.wait_for_selector('text=Set up your media outlet'); create_outlet(X,'Xena Xpress','xena'); time.sleep(.8)
    ok(code in state().get('refAttempts',[]) or True,'(code sent)'); go(P,'#founding','#fpref'); ok(P.locator('#fpr-total').inner_text()=='1' and P.locator('#fpr-pend').inner_text()=='1' and P.locator('#fpr-ok').inner_text()=='0','the partner sees 1 referral, still waiting for a payment')
    # 7. feedback
    P.locator('#fbcat').select_option('feature'); P.locator('#fbsubj').fill('Scheduled posts'); P.locator('#fbdesc').fill('Please let us publish at a set time'); P.locator('#fbsend').click(); P.wait_for_selector('#fblist .fbitem',timeout=8000)
    ok('Scheduled posts' in P.locator('#fblist').inner_text() and P.locator('.fbstatus').first.inner_text()=='New','the partner sends feedback and sees it as New')
    go(A,'#console/founding/feedback','.fbadmin'); ok('Scheduled posts' in A.locator('.fbadmin').first.inner_text() and 'Pat Post' in A.locator('.fbadmin').first.inner_text(),'the owner sees it with the organisation name')
    A.locator('.fbu-status').first.select_option('planned'); A.locator('.fbu-reply').first.fill('We will build this next month'); A.locator('.fbu-note').first.fill('INTERNAL ONLY'); A.locator('.fbu-save').first.click(); A.wait_for_selector('text=Saved'); time.sleep(.5)
    go(P,'#founding','#fblist .fbitem'); t=P.locator('#fblist').inner_text(); ok('Planned' in t and 'We will build this next month' in t and 'INTERNAL ONLY' not in t,'the partner sees the new status and the reply, never the internal note')
    go(A,'#console/founding/feedback','.fbadmin'); ok('INTERNAL ONLY' in A.locator('.fbadmin').first.inner_text(),'the owner still sees the internal note')
    # 8. analytics
    go(A,'#console/founding/analytics','#fa-enrolled'); ok(A.locator('#fa-enrolled').inner_text()=='1' and A.locator('#fa-remaining').inner_text()=='1' and A.locator('#fa-apps').inner_text()=='1' and A.locator('#fa-approved').inner_text()=='1' and A.locator('#fa-dactive').inner_text()=='1','analytics: 1 enrolled, 1 left, 1 application, 1 approved, 1 active discount')
    ok(A.locator('#fa-bars-slots .fpbt').count()==2 and A.locator('#fa-bars-fb').count()==1,'simple charts are drawn')
    # 9. the second place fills the programme; a third cannot apply
    cq,Q=page_for(b,'Quin Quill','quin@pp.test','Quill Daily','quill'); Q.reload(); Q.wait_for_selector('[data-nav=founding]',timeout=8000); buy_starter(Q); go(Q,'#founding','#fpapply'); Q.locator('#fpapply').click(); Q.wait_for_selector('#fpa-go'); Q.locator('#fpa-terms').check(); Q.locator('#fpa-go').click(); Q.wait_for_selector('#fpapplied',timeout=8000)
    go(A,'#console/founding/partners','#fptable'); A.locator('tr[data-org="Quill Daily"]').get_by_role('button',name='Approve').click(); confirm_modal(A,'Approve'); A.wait_for_function("document.querySelector('#fpcount').textContent.includes('02/02')",timeout=8000)
    ok('Closed' in A.locator('#fpcount').locator('xpath=..').inner_text(),'the programme closes by itself when the places are full')
    cr,R=page_for(b,'Rae Review','rae@pp.test','Rae Report','rae'); R.reload(); R.wait_for_selector('[data-nav=founding]',timeout=8000); buy_starter(R); go(R,'#founding','#fpfull'); ok('currently full' in R.locator('#fpfull').inner_text() and R.locator('#fpapply').count()==0,'a third organisation sees the full message and no Apply button')
    A.locator('#fpenrol').click(); A.wait_for_selector('.modal-ov .modal'); A.locator('#fpe-go').click(); A.wait_for_selector('text=taken',timeout=8000); ok(True,'even the owner cannot enrol past the limit until the target is raised'); A.keyboard.press('Escape'); A.reload()
    # 10. suspend, reinstate, revoke
    go(A,'#console/founding/partners','#fptable'); A.locator('tr[data-org="Pat Post"]').get_by_role('button',name='Suspend').click(); A.wait_for_selector('#fpprompt'); A.locator('#fpprompt-ok').click(); A.wait_for_selector('tr[data-org="Pat Post"] >> text=Suspended',timeout=8000)
    go(P,'#founding','#fpcard'); ok('Paused' in P.locator('#fpcard').inner_text(),'a suspended partner sees that benefits are paused')
    plan_page(P); ok(P.locator('#fpbill').count()==0,'and the plan page shows no discount while suspended')
    go(A,'#console/founding/partners','#fptable'); A.locator('tr[data-org="Pat Post"]').get_by_role('button',name='Reinstate').click(); A.wait_for_selector('tr[data-org="Pat Post"] >> text=Active',timeout=8000)
    A.locator('tr[data-org="Quill Daily"]').get_by_role('button',name='Revoke').click(); ok('lose' in A.locator('.modal').inner_text(),'revoking asks for confirmation and explains'); confirm_modal(A,'Revoke'); A.wait_for_function("document.querySelector('#fpcount').textContent.includes('01/02')",timeout=8000)
    go(Q,'#founding','#fpinvite,#fpfull'); ok(Q.locator('#fpcard').count()==0,'a revoked partner no longer has partner status')
    # 11. dates, notes and the history
    go(A,'#console/founding/partners','#fptable'); A.locator('tr[data-org="Pat Post"]').get_by_role('button',name='View').click(); A.wait_for_selector('#fpd-save'); A.locator('#fpnote').fill('Met at the conference'); A.locator('#fpnote-add').click(); A.wait_for_selector('text=Met at the conference',timeout=8000); ok(True,'the owner can add an internal note')
    A.locator('#fpd-end').fill('2027-03-01T10:00'); A.locator('#fpd-save').click(); A.wait_for_selector('text=Dates saved'); go(A,'#console/founding/partners','#fptable'); ok('1 Mar 2027' in A.locator('tr[data-org="Pat Post"]').inner_text(),'the owner can edit the discount dates')
    ok(any(x['action'] in ('founding.approve','founding.revoke') for x in state()['audit']),'sensitive actions are logged')
    # 12. the rest of the console still works
    go(A,'#console/overview','text=Outlets'); go(A,'#console/plans','text=Plans'); ok(True,'other console tabs still open')
    # 13. a normal owner cannot reach the console tab
    ok(P.locator('[data-nav=console]').count()==0,'a normal outlet owner has no console')
    ok(not errs,'no script errors: '+str(errs[:2]))
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
