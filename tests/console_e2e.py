import os,re,sys,time,json,subprocess,urllib.request
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE); T=os.path.join(HERE,'fixtures')
URL='http://localhost:8765/Mediary.html'
INIT="""(()=>{ if(localStorage.getItem('pp_test_off')) window.PP_CLOUD_TEST={url:'',key:''}; else window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}; })()"""
web=subprocess.Popen(['python3','-m','http.server','8765','-d',os.path.join(ROOT,'dist')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
srv=subprocess.Popen(['node',os.path.join(HERE,'mock-supabase.js')],stdout=subprocess.DEVNULL); time.sleep(1)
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
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=newpage(b,'A'); A.goto(URL); A.wait_for_selector('#gate'); signup(A,'admin@pp.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,'Alpha News','alpha'); wait_sync(A)
    cb,B=newpage(b,'B'); B.goto(URL); B.wait_for_selector('#gate'); signup(B,'beta@pp.test','Ben Beta'); B.wait_for_selector('text=Set up your media outlet'); create_outlet(B,'Beta Times','beta'); wait_sync(B)
    ok(A.locator('[data-nav=console]').count()==1,'platform owner sees Owner Console in the menu'); ok(B.locator('[data-nav=console]').count()==0,'normal outlet owner does not see it')
    B.goto(URL+'#console'); time.sleep(.6); ok(B.locator('text=Owner Console').count()==0 or B.evaluate("location.hash")!='#console' or B.locator('h1:has-text("Owner Console")').count()==0,'normal person cannot open the console page')
    ok(B.locator('h1:has-text("Owner Console"),h2:has-text("Owner Console")').count()==0,'console page not rendered for a normal person')
    A.goto(URL+'#console'); A.wait_for_selector('.stat'); time.sleep(.5)
    txt=A.locator('#main').inner_text(); ok('Outlets' in txt and '2' in A.locator('.stat .n').nth(0).inner_text(),'overview counts 2 outlets'); ok(A.locator('.stat .n').nth(1).inner_text()=='2','overview counts 2 people')
    if os.environ.get('SHOTS'): A.screenshot(path='/tmp/con-overview.png')
    A.goto(URL+'#console/outlets'); A.wait_for_selector('table'); ok(A.locator('tbody tr').count()==2,'outlets list shows both outlets'); A.locator('input[placeholder^="Search outlets"]').fill('beta'); time.sleep(.9); ok(A.locator('tbody tr').count()==1,'outlet search filters')
    A.get_by_role('link',name='Manage',exact=True).click(); A.wait_for_selector('text=What this outlet may use'); ok('Beta Times' in A.locator('h2').first.inner_text(),'outlet page opens')
    if os.environ.get('SHOTS'): A.screenshot(path='/tmp/con-outlet.png',full_page=True)
    # limit + restrict tones/styles
    A.locator('input[data-lim=max_stories]').fill('1'); A.locator('label.chk:has-text("Light")').first.locator('input').uncheck(); A.locator('label.chk:has-text("Brand")').first.locator('input').uncheck(); A.locator('label.chk:has-text("Ink")').first.locator('input').uncheck()
    A.locator('label.chk:has-text("4 · DataPoint")').locator('input').uncheck(); A.get_by_role('button',name='Save changes').click(); time.sleep(1.2)
    o=[x for x in state()['organizations'] if x['slug']=='beta'][0]; ok(o['limits'].get('max_stories')==1 and o['features']['tones']==['dark'] and 4 not in o['features']['frontpage_styles'],'limits and allowed tones/styles saved')
    ok(any(a['action']=='outlet.limits' for a in state()['audit']) and any(a['action']=='outlet.features' for a in state()['audit']),'changes are written to the audit log')
    B.reload(); B.wait_for_function(READY); B.goto(URL+'#studio'); B.wait_for_selector('.tcard'); tones=B.locator('select').nth(2).inner_text() if B.locator('select').count()>2 else ''
    ok(B.evaluate("Ent.tones().map(t=>t.id).join()")=='dark','outlet B now only has the Dark tone'); ok(B.evaluate("Ent.styles().length")==19,'outlet B has 19 of 20 Frontpage styles'); ok(B.evaluate("STUDIO.templates.filter(t=>Ent.templateOk(t.id)).length")==84,'outlet B sees 84 of 336 templates')
    B.goto(URL+'#studio/new/overlay-light'); time.sleep(.6); ok('studio/new' not in B.evaluate("location.hash"),'opening a blocked template is refused')
    B.goto(URL+'#pulse'); B.wait_for_selector('.stg .tcard'); ok(B.locator('.stg .tcard').count()==19 and B.locator('.toneb').count()==1,'Frontpage editor offers only allowed styles and tones')
    # suspend outlet
    A.goto(URL+'#console/outlets'); A.wait_for_selector('table'); A.locator('input[placeholder^="Search outlets"]').fill('beta'); time.sleep(.9); A.get_by_role('link',name='Manage',exact=True).click(); A.wait_for_selector('text=What this outlet may use')
    A.locator('select').first.select_option('suspended'); A.locator('input[placeholder^="e.g. Unpaid"]').fill('Unpaid invoice'); A.get_by_role('button',name='Save changes').click(); A.wait_for_selector('.modal button:has-text("Suspend outlet")'); A.locator('.modal button:has-text("Suspend outlet")').click(); time.sleep(1.2)
    ok([x for x in state()['organizations'] if x['slug']=='beta'][0]['status']=='suspended','outlet suspended')
    B.reload(); B.wait_for_selector('#gate'); gt=B.locator('#gate').inner_text(); ok('Beta Times is suspended' in gt and 'Unpaid invoice' in gt,'suspended outlet shows the blocked screen with the reason')
    A.goto(URL+'#console/outlets'); A.wait_for_selector('table'); ok(A.locator('.chip:has-text("Suspended")').count()==1,'owner list shows the suspended chip')
    A.locator('input[placeholder^="Search outlets"]').fill('beta'); time.sleep(.9); A.get_by_role('link',name='Manage',exact=True).click(); A.wait_for_selector('text=What this outlet may use'); A.locator('select').first.select_option('active'); A.get_by_role('button',name='Save changes').click(); time.sleep(1.2)
    B.reload(); B.wait_for_function(READY); ok(True,'restored outlet opens again')
    # suspend person
    A.goto(URL+'#console/people'); A.wait_for_selector('table'); ok(A.locator('tbody tr').count()==2,'people list shows both people')
    row=A.locator('tbody tr',has_text='beta@pp.test'); row.get_by_role('button',name='Suspend').click(); A.wait_for_selector('.modal button:has-text("Suspend")'); A.locator('.modal button:has-text("Suspend")').last.click(); time.sleep(1)
    ok([p for p in state()['profiles'] if p['email']=='beta@pp.test'][0].get('suspended') is True,'person suspended')
    B.reload(); B.wait_for_selector('#gate'); ok('Your account is suspended' in B.locator('#gate').inner_text(),'suspended person sees the blocked screen')
    ok(A.locator('tbody tr',has_text='admin@pp.test').get_by_role('button',name='Suspend').count()==0,'owner cannot suspend a platform owner (including themselves)')
    A.goto(URL+'#console/activity'); A.wait_for_selector('table'); ok(A.locator('tbody tr').count()>=5,'activity log lists the changes')
    A.goto(URL+'#console/outlets'); A.wait_for_selector('table'); A.get_by_role('button',name='⬇ CSV').click() if False else None
    ok(not errs,'no page errors: '+str(errs[:3]))
    b.close()
finally:
  srv.terminate(); web.terminate()
print('FAILS:',fails); sys.exit(1 if fails else 0)
