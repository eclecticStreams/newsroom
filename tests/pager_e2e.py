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
def rows(pg): return pg.locator('#main tbody tr.click').count()
def info(pg): return pg.locator('.pg-info').first.inner_text()
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=page_for(b,'Owen Owner','owner@pp.test','Mediary HQ','hq')
    A.goto(URL+'#news'); A.wait_for_selector('text=No stories yet'); ok(A.locator('.pg-info').count()==0,'with no stories there is no page bar')
    A.evaluate("""(async()=>{ for(let i=1;i<=60;i++){ const s=Stories.blank(); s.headline='Story number '+String(i).padStart(2,'0'); s.status='draft'; await Stories.save(s); } })()"""); time.sleep(1.5)
    A.goto(URL+'#dashboard'); A.goto(URL+'#news'); A.wait_for_selector('#main tbody tr.click'); time.sleep(.3)
    ok(rows(A)==25 and info(A)=='Showing 1–25 of 60','the story list shows 25 of 60 on page 1')
    ok(A.locator('.pg-prev').first.is_disabled() and not A.locator('.pg-next').first.is_disabled(),'Prev is off on the first page')
    A.locator('.pg-next').first.click(); ok(rows(A)==25 and info(A)=='Showing 26–50 of 60' and 'Page 2 of 3' in A.locator('.pg-page').first.inner_text(),'Next shows 26–50')
    A.locator('.pg-next').first.click(); ok(rows(A)==10 and info(A)=='Showing 51–60 of 60' and A.locator('.pg-next').first.is_disabled(),'the last page shows the remaining 10 and Next is off')
    A.locator('.pg-prev').first.click(); ok(info(A)=='Showing 26–50 of 60','Prev goes back')
    A.locator('.toolbar input').first.fill('number 07'); time.sleep(.3); ok(rows(A)==1 and A.locator('.pg-info').count()==0,'a search goes back to page 1 and the bar hides when everything fits')
    A.locator('.toolbar input').first.fill(''); time.sleep(.3); ok(info(A)=='Showing 1–25 of 60','clearing the search starts again at page 1')
    A.locator('.pg-size').first.select_option('10'); time.sleep(.2); ok(rows(A)==10 and info(A)=='Showing 1–10 of 60','the page size can be changed')
    A.reload(); A.wait_for_selector('#main tbody tr.click'); time.sleep(.3); ok(rows(A)==10,'the page size is remembered on this device')
    A.locator('.pg-size').first.select_option('100'); time.sleep(.2); ok(rows(A)==60 and A.locator('.pager').first.inner_text().startswith('Showing 1–60 of 60'),'100 per page shows all 60')
    # graphics library: 30 saved graphics, 24 per page
    A.evaluate("""(async()=>{ const px='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'; for(let i=1;i<=30;i++){ await Graphics.add({id:'g'+i,kind:'studio',cfg:{headline:'Graphic '+i},brand:{},thumb:px,createdAt:Date.now()-i,styleId:0}); } })()"""); 
    A.goto(URL+'#dashboard'); A.goto(URL+'#library'); A.wait_for_selector('.gcard'); time.sleep(.3)
    ok(A.locator('.gcard').count()==24 and info(A)=='Showing 1–24 of 30','the graphics library shows 24 of 30 per page')
    A.locator('.pg-next').first.click(); ok(A.locator('.gcard').count()==6,'page 2 shows the other 6')
    # owner console people: only 1 person, no bar; no page errors anywhere
    A.goto(URL+'#console/people'); A.wait_for_selector('.toolbar select'); time.sleep(.4); ok(A.locator('.pg-info').count()==0,'a short console list shows no page bar')
    A.goto(URL+'#console/activity'); time.sleep(.6); ok(not errs,'no script errors: '+str(errs[:2]))
    b.close()
finally:
  web.kill(); srv.kill()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
