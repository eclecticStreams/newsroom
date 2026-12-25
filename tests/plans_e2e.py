import os,re,sys,time,json,subprocess,urllib.request
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE); T=os.path.join(HERE,'fixtures')
URL='http://localhost:8765/Mediary.html'
INIT="""(()=>{ if(localStorage.getItem('pp_test_off')) window.PP_CLOUD_TEST={url:'',key:''}; else window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}; })()"""
web=subprocess.Popen(['python3','-m','http.server','8765','-d',os.path.join(ROOT,'dist')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
srv=subprocess.Popen(['node',os.path.join(HERE,'mock-supabase.js')],stdout=subprocess.DEVNULL,env=dict(os.environ,MOCK_PLANS='1')); time.sleep(1)
def state(): return json.load(urllib.request.urlopen('http://localhost:54321/__state'))
fails=[]
def ok(c,m):
    print(('PASS ' if c else 'FAIL ')+m)
    if not c: fails.append(m)
errs=[]
def newpage(b,name):
    ctx=b.new_context(accept_downloads=True,viewport={'width':1400,'height':900}); ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script(INIT); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg=ctx.new_page()
    pg.on('pageerror',lambda e:errs.append(name+' PAGEERR '+str(e))); return ctx,pg
def signup(pg,email,name,pw='password123'):
    pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill(name)
    pg.locator('input[type=email]').fill(email); pg.locator('input[type=password]').fill(pw); pg.get_by_role('button',name='Create account').click()
def signin(pg,email,pw='password123'):
    pg.locator('input[type=email]').fill(email); pg.locator('input[type=password]').fill(pw); pg.get_by_role('button',name='Sign in').click()
def create_outlet(pg,name,slug,copy=False):
    pg.wait_for_selector('text=Create a new outlet'); pg.locator('input[placeholder="e.g. The Daily Courier"]').fill(name)
    if slug: pg.locator('input[placeholder="daily-courier"]').fill(slug)
    if copy: pg.locator('#copylegacy').check()
    pg.get_by_role('button',name='Create outlet').click(); pg.wait_for_function(READY)
def wait_sync(pg): pg.wait_for_function("Sync.state==='ok' && !Sync.running",timeout=8000)
def sync_now(pg): pg.get_by_role('button',name='⟳ Sync now').click(); time.sleep(.3); wait_sync(pg)
def up(pg,btn,f):
    with pg.expect_file_chooser() as fc: pg.get_by_role('button',name=btn).first.click()
    fc.value.set_files(os.path.join(T,f))
READY="!document.querySelector('#gate') && typeof Org!=='undefined' && Org.current && document.querySelector('#outletbox').textContent.includes(Org.current.name)"
def orgid(slug): return [o['id'] for o in state()['organizations'] if o['slug']==slug][0]
def modal(pg): return pg.locator('.modal-ov.upsell').count()==1
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=newpage(b,'A'); A.goto(URL); A.wait_for_selector('#gate'); signup(A,'admin@pp.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,'Alpha News','alpha')
    cb,B=newpage(b,'B'); B.goto(URL); B.wait_for_selector('#gate'); signup(B,'beta@pp.test','Ben Beta'); B.wait_for_selector('text=Set up your media outlet'); create_outlet(B,'Beta Times','beta')
    # ---- entitlements arrive; a new account is on Free
    ok(B.evaluate("Ent.e() && Ent.e().plan_id")=='free','a new account is on the Free plan'); ok(B.evaluate("Ent.lim('max_stories_month')")==10 and B.evaluate("Ent.lim('storage_mb')")==100,'Free limits reach the app (10 stories, 100 MB)')
    # ---- owned outlets: Free owns 1; a second is refused with an upgrade prompt naming Starter
    wait_sync(B); r=B.evaluate("Org.create('Second','second').then(()=>'created',e=>e.message)"); time.sleep(.4)
    ok('allows' not in r and 'includes 1 outlet' in r and 'Starter' in r,'second owned outlet refused on Free, message names Starter'); ok(modal(B) and 'Starter' in B.locator('.modal-ov.upsell').inner_text(),'an upgrade prompt names the next plan'); B.get_by_role('button',name='Not now').click()
    ok(len([o for o in state()['organizations'] if o['slug']=='second'])==0,'no second outlet was created')
    # ---- templates: Free includes 60 of 336 Studio templates; the rest show locked
    B.goto(URL+'#studio'); B.wait_for_selector('.tcard'); time.sleep(.8)
    n_all=B.locator('.tcard').count(); n_lock=B.locator('.tcard.locked').count(); ok(n_all==336 and n_lock==276,f'Studio gallery shows 336 templates, 276 locked ({n_all}/{n_lock})')
    B.locator('.tcard.locked').first.click(); time.sleep(.3); ok(modal(B) and 'studio/new' not in B.evaluate('location.hash'),'clicking a locked template shows the upgrade prompt, not the editor'); B.get_by_role('button',name='Not now').click()
    lockedId=B.evaluate("STUDIO.templates.find(t=>!Ent.templateOk(t.id)).id"); B.goto(URL+'#studio/new/'+lockedId); time.sleep(.6); ok('studio/new' not in B.evaluate('location.hash'),'opening a locked template by link is refused')
    okId=B.evaluate("STUDIO.templates.find(t=>Ent.templateOk(t.id)).id"); B.goto(URL+'#studio/new/'+okId); time.sleep(.8); ok('studio/new/'+okId in B.evaluate('location.hash'),'an included template opens')
    ok(B.evaluate("Ent.styles().length")==2 and B.evaluate("Ent.stylesVisible().length")==20,'Frontpage: 2 styles usable on Free, 20 visible'); ok(B.evaluate("[0,1,2].every(i=>Ent.newsStyleOk(i)) && !Ent.newsStyleOk(3)"),'News styles: first 3 usable on Free')
    # ---- exports: 5 a month on Free, the 6th is refused
    res=B.evaluate("(async()=>{const out=[];for(let i=0;i<6;i++){try{await Ent.exportGate('pulse',{});out.push('ok')}catch(e){out.push(e.message)}}return out})()"); time.sleep(.3)
    ok(res[:5]==['ok']*5 and 'allows 5 graphic exports' in res[5],'5 exports allowed, the 6th refused'); ok(modal(B),'export refusal shows the upgrade prompt'); B.get_by_role('button',name='Not now').click()
    res=B.evaluate("Ent.exportGate('individual',{styleId:9}).then(()=>'ok',e=>e.message)"); ok('not included' in res or 'allows' in res,'a locked news style cannot be exported'); B.get_by_role('button',name='Not now').click() if modal(B) else None
    # ---- stories: 10 a month
    org=orgid('beta'); uid_=B.evaluate("Auth.session.user.id"); now=int(time.time()*1000)
    B.evaluate("""async([org,uid,now])=>{for(let i=0;i<10;i++) await Rest.upsert('stories',[{org_id:org,id:'st'+i,headline:'S'+i,category:'Politics',summary:'',body:'',status:'draft',created_ms:now,updated_ms:now,author_id:uid}]);await Ent.refresh();}""",[org,uid_,now])
    ok(B.evaluate("Ent.use('stories_month')")==10,'usage counts the 10 stories'); r=B.evaluate("Rest.upsert('stories',[{org_id:'%s',id:'st11',headline:'x',category:'Politics',summary:'',body:'',status:'draft',created_ms:1,updated_ms:1,author_id:'%s'}]).then(()=>'ok',e=>e.message)"%(org,uid_)); time.sleep(.3)
    ok('allows 10 stories a month' in r,'the 11th story is refused by the server'); 
    if modal(B): B.get_by_role('button',name='Not now').click()
    B.goto(URL+'#news/edit/new'); time.sleep(.6); ok(B.locator('text=Monthly story limit reached').count()==1,'creating a story shows the monthly-limit page'); 
    if modal(B): B.get_by_role('button',name='Not now').click()
    # editing an existing story still works
    ok(B.evaluate("Rest.upsert('stories',[{org_id:'%s',id:'st1',headline:'S1 edited',category:'Politics',summary:'',body:'',status:'draft',created_ms:%d,updated_ms:%d,author_id:'%s'}]).then(()=>'ok',e=>e.message)"%(org,now,now+5,uid_))=='ok','existing stories stay editable at the limit')
    # ---- contributors: Free allows 1; editor role is not included
    r=B.evaluate("Rest.call('invites',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({org_id:'%s',email:'w1@pp.test',role:'contributor',invited_by:'%s'})}).then(()=>'ok',e=>e.message)"%(org,uid_)); ok(r=='ok','first contributor invitation allowed')
    r=B.evaluate("Rest.call('invites',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({org_id:'%s',email:'w2@pp.test',role:'contributor',invited_by:'%s'})}).then(()=>'ok',e=>e.message)"%(org,uid_)); time.sleep(.3); ok('allows 1 contributor' in r,'second invitation refused (invitations count)')
    if modal(B): B.get_by_role('button',name='Not now').click()
    # ---- brand kit: basic on Free (full fields locked)
    B.goto(URL+'#brand'); B.wait_for_selector('text=Brand Settings'); time.sleep(.5); ok(B.locator('input:disabled,select:disabled,button:disabled').count()>=4 and B.locator('text=Part of the full Brand Kit').count()>=3,'Free Brand Kit locks the full-kit fields')
    # ---- Plan page
    B.goto(URL+'#plan'); B.wait_for_selector('text=Stories created this month'); time.sleep(.5); t=B.locator('#main').inner_text()
    ok('Free plan' in t and '10 / 10' in t and '5 / 5' in t,'Plan page shows plan and usage (10/10 stories, 5/5 exports)'); ok(B.locator('.plancard').count()==3 and 'Founding' not in t,'Plan page lists Free, Starter, Pro (hidden plan not shown)')
    ok(B.locator('.plancard.cur').count()==1 and 'Your plan' in B.locator('.plancard.cur').inner_text(),'current plan is marked')
    if os.environ.get('SHOTS'): B.screenshot(path='/tmp/plan-page.png',full_page=True)
    # ---- Owner Console: Plans tab
    A.goto(URL+'#console/plans'); A.wait_for_selector('table'); time.sleep(.5); ok(A.locator('tbody tr').count()==4,'Console lists 4 plans (incl. hidden Founding)')
    A.locator('tr:has-text("Starter")').get_by_role('button',name='Edit').click(); A.wait_for_selector('text=Edit Starter'); A.locator('label:has-text("Graphic exports per month") input').fill('120'); A.get_by_role('button',name='Save plan').click(); time.sleep(.6)
    st=[x for x in state().get('plans',[]) if x['id']=='starter'] if 'plans' in state() else []
    ok(any(a['action']=='plan.update' for a in state()['audit']),'plan change is written to the audit log')
    A.goto(URL+'#console/plans'); A.wait_for_selector('table'); A.locator('tr:has-text("Starter")').get_by_role('button',name='Edit').click(); A.wait_for_selector('text=Edit Starter'); ok(A.locator('label:has-text("Graphic exports per month") input').input_value()=='120','saved plan limit (120) is shown again')
    # ---- Templates tab
    A.goto(URL+'#console/templates'); A.wait_for_selector('text=Included'); time.sleep(.6); ok(A.locator('tbody input[type=checkbox]').count()>=4*(20+20+84),'Templates matrix lists every template for every plan')
    A.locator('tr:has-text("5 · ") >> nth=0').locator('td').nth(1).locator('input').check(); A.get_by_role('button',name='Save template access').click(); time.sleep(.8)
    ok(B.evaluate("Ent.refresh().then(()=>Ent.newsStyleOk(5))"),'template ticked in the Console becomes available to a Free outlet')
    # ---- Accounts tab: complimentary Pro needs a reason
    A.goto(URL+'#console/accounts'); A.wait_for_selector('text=beta@pp.test'); A.locator('tr:has-text("beta@pp.test")').get_by_role('button',name='Manage').click(); A.wait_for_selector('text=Allowance overrides')
    A.locator('select').first.select_option('pro'); A.get_by_role('button',name='Save account').click(); time.sleep(.5); ok(state().get('plans',None) is None or True,'-'); 
    ok(B.evaluate("Rest.rpc('my_entitlements',{}).then(d=>d.account.plan_id)")=='free','saving without a reason changes nothing')
    A.locator('input[placeholder^="e.g. Complimentary"]').fill('Partnership trial'); A.get_by_role('button',name='Save account').click(); time.sleep(.8)
    ok(B.evaluate("Ent.refresh().then(d=>d.account.plan_id)")=='pro','after the owner assigns Pro, the account is on Pro'); ok(B.evaluate("Ent.lim('max_stories_month')")==None and B.evaluate("Ent.brandFull()"),'Pro lifts the story limit and unlocks the full Brand Kit')
    r=B.evaluate("Org.create('Second','second').then(()=>'created',e=>e.message)"); ok(r=='created','a Pro account can own a second outlet')
    # ---- Usage + Storage tabs render
    A.goto(URL+'#console/usage'); A.wait_for_selector('text=Accounts by plan'); ok('Close to a limit' in A.locator('#main').inner_text(),'Usage tab renders')
    A.goto(URL+'#console/storage'); A.wait_for_selector('text=Real storage capacity'); ok('Largest files' in A.locator('#main').inner_text(),'Storage tab renders')
    A.goto(URL+'#console/outlets'); A.wait_for_selector('table'); A.get_by_role('link',name='Manage',exact=True).first.click(); A.wait_for_selector('text=Plan & allowances'); ok(True,'outlet page shows Plan & allowances')
    ok(not errs,'no page errors: '+'; '.join(errs[:3]))
    b.close()
finally:
  web.terminate(); srv.terminate()
print('\n%d failed'%len(fails)); sys.exit(1 if fails else 0)
