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
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--no-proxy-server'])
    # ---- A: first account, creates Demo Gazette outlet
    ca,A=newpage(b,'A'); A.goto(URL); A.wait_for_selector('#gate'); ok('Mediary' in A.title(),'title is Mediary'); ok('Mediary' in A.locator('#gate').inner_text() or A.locator('#gate .brandmark').count()==1,'gate shows Mediary brand')
    signup(A,'admin@pp.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); ok(True,'new account lands on outlet setup')
    create_outlet(A,'Demo Gazette','demogazette'); wait_sync(A)
    st=state(); ok(st['profiles'][0]['is_platform_admin'] is True,'first account is platform admin')
    ok(len(st['organizations'])==1 and st['memberships'][0]['role']=='owner','outlet created, creator is owner')
    ok(A.locator('#outletbox').inner_text().count('Demo Gazette')==1,'sidebar shows outlet name'); ok(A.locator('[data-nav=team]').count()==1,'Team nav present')
    PP=orgid('demogazette')
    A.goto(URL+'#brand'); A.wait_for_selector('text=Logos'); ok(A.locator('label.f:has-text("Outlet name") input').input_value()=='Demo Gazette','brand outlet name defaults to outlet name')
    A.locator('label.f:has-text("Public site address") input').fill('https://demogazette.test'); time.sleep(.8)
    A.goto(URL+'#news/edit/new'); A.wait_for_selector('text=New story')
    A.locator('label.f:has-text("Headline") input').first.fill('Cloud sync story one'); A.locator('label.f:has-text("Short summary") textarea').fill('Summary text for the cloud story.')
    up(A,'Upload photo','p1.jpg'); A.locator('label.f:has-text("Status") select').select_option('published'); A.locator('.tog').first.click()
    A.get_by_role('button',name='Save story').click(); A.wait_for_selector('text=Edit story'); time.sleep(3.2); wait_sync(A)
    st=state(); s=st['stories'][0] if st['stories'] else {}
    ok(len(st['stories'])==1 and s.get('org_id')==PP,'story saved under the outlet')
    ok(s.get('photo_url','').startswith('http://localhost:54321/storage/v1/object/public/photos/'+PP+'/news-images/'),'photo uploaded under outlet folder')
    A.goto(URL+'#news'); A.wait_for_selector('table'); A.get_by_role('button',name='Generate Graphic').first.click(); A.wait_for_selector('.editor canvas'); time.sleep(.8)
    A.get_by_role('button',name='Save to Library').click(); time.sleep(3.5); wait_sync(A)
    st=state(); g=st['graphics'][0] if st['graphics'] else {}
    ok(len(st['graphics'])==1 and g['org_id']==PP and 'data:image' not in json.dumps(g['record']),'graphic synced under outlet, no base64')
    ok(any(x['key']=='brand' and x['org_id']==PP for x in st['settings']),'brand settings synced under outlet')
    # default logo uses outlet name
    ok(A.evaluate("Brand.current.outletName")=='Demo Gazette','outletName in brand')
    # ---- B: new account, own outlet (isolation)
    cb,B=newpage(b,'B'); B.goto(URL); B.wait_for_selector('#gate'); signup(B,'rita@bn.test','Rita Beta'); create_outlet(B,'Beta News','beta')
    ok(B.evaluate("Stories.list.length")==0,'B newsroom starts empty (no leak from Demo Gazette)')
    B.goto(URL+'#news/edit/new'); B.wait_for_selector('text=New story'); B.locator('label.f:has-text("Headline") input').first.fill('Beta only story'); B.get_by_role('button',name='Save story').click(); B.wait_for_selector('text=Edit story'); time.sleep(3.3); wait_sync(B)
    BN=orgid('beta'); ok([x['org_id'] for x in state()['stories'] if x['headline']=='Beta only story']==[BN],'Beta story stored under Beta')
    sync_now(A); ok(A.evaluate("Stories.list.length")==1,'A does not see Beta story')
    # duplicate address rejected
    B.get_by_role('button',name='⇄').click(); B.wait_for_selector('text=Choose your outlet'); B.locator('input[placeholder="e.g. The Daily Courier"]').fill('Other'); B.locator('input[placeholder="daily-courier"]').fill('demogazette'); B.get_by_role('button',name='Create outlet').click(); B.wait_for_selector('.warnbox'); ok('already taken' in B.locator('.warnbox').inner_text(),'taken outlet address refused')
    # ---- invite B to Demo Gazette
    A.goto(URL+'#team'); A.wait_for_selector('text=Invite someone'); ok(A.locator('tbody tr').count()==1,'team lists 1 member')
    A.locator('input[placeholder="colleague@example.com"]').fill('Rita@BN.test'); A.locator('div.card select').last.select_option('editor'); A.get_by_role('button',name='Invite').click(); time.sleep(.8); ok(len(state()['invites'])==1 and state()['invites'][0]['email']=='rita@bn.test','invite stored lowercase')
    B.get_by_role('button',name='Sign out').click() if False else None
    B.on('console',lambda m:print('CONSOLE',m.text)); B.reload()
    try: B.wait_for_function(READY,timeout=8000)
    except Exception as e: print('DEBUG gate:',B.locator('#gate').inner_text()[:150] if B.locator('#gate').count() else 'none','| sess',B.evaluate("localStorage.getItem('pp_session')") is not None,'| bootErr',B.evaluate('window.__bootErr'),'| keys',B.evaluate('Object.keys(localStorage)'),'| org',B.evaluate("typeof Org!=='undefined' && Org.current && Org.current.name")); raise
    B.get_by_role('button',name='⇄').click(); B.wait_for_selector('text=Invitations'); B.get_by_role('button',name='Join').click(); B.wait_for_function(READY); wait_sync(B)
    ok(any(m['user_id'] and m['org_id']==PP and m['role']=='editor' for m in state()['memberships']),'B joined Demo Gazette as editor')
    ok(B.evaluate("Org.current.name")=='Demo Gazette','B now inside Demo Gazette')
    ok(B.evaluate("Stories.list.length")==1 and B.evaluate("Stories.list[0].photo.startsWith('data:')"),'B pulled Demo Gazette story with photo')
    ok(B.evaluate("Graphics.list.length")==1,'B pulled graphic'); ok(B.evaluate("Brand.current.siteUrl")=='https://demogazette.test','B pulled brand')
    B.goto(URL+'#team'); B.wait_for_selector('tbody tr'); ok(B.locator('tbody select').count()==0,'editor cannot change roles'); ok(B.locator('div.card select option').count()==1,'editor can only invite contributors')
    # editor edits
    B.goto(URL+'#news'); B.wait_for_selector('table'); B.locator('tbody tr').first.get_by_role('button',name='Edit').click(); B.wait_for_selector('text=Edit story')
    B.locator('label.f:has-text("Headline") input').first.fill('Cloud sync story edited by B'); B.get_by_role('button',name='Save changes').click(); time.sleep(3.3); wait_sync(B)
    ok(state()['stories'][[x['org_id'] for x in state()['stories']].index(PP)]['headline']=='Cloud sync story edited by B','B edit reached cloud')
    sync_now(A); ok(A.evaluate("Stories.list[0].headline")=='Cloud sync story edited by B','A received B edit')
    A.goto(URL+'#brand'); A.wait_for_selector('text=Logos'); A.locator('label.f:has-text("Email address") input').fill('newdesk@pp.test'); time.sleep(3.5); wait_sync(A); sync_now(B)
    ok(B.evaluate("Brand.current.email")=='newdesk@pp.test','brand edit synced to B')
    # B switches back to Beta: its own local data
    B.get_by_role('button',name='⇄').click(); B.wait_for_selector('text=Choose your outlet'); B.locator('.outlet-row:has-text("Beta News")').click(); B.wait_for_function(READY); wait_sync(B)
    ok(B.evaluate("Stories.list.map(s=>s.headline)")==['Beta only story'],'switching outlets shows only that outlet\'s stories')
    ok(B.evaluate("Brand.current.siteUrl")=='' and B.evaluate("Brand.current.outletName")=='Beta News','Beta brand is separate')
    B.reload()
    try: B.wait_for_function(READY,timeout=10000)
    except Exception as e: print('DEBUG', B.locator('#gate').inner_text()[:200] if B.locator('#gate').count() else 'nogate', '|', B.evaluate("typeof Org!=='undefined' && Org.current && Org.current.name"), '|', B.evaluate("document.querySelector('#outletbox').textContent"), '|', B.evaluate("localStorage.getItem('pp_session')!==null"), '|', B.evaluate('window.__bootErr')); raise
    ok(B.evaluate("Org.current.name")=='Beta News','last-used outlet remembered after refresh')
    # ---- D: contributor workflow
    A.goto(URL+'#team'); A.wait_for_selector('text=Invite someone'); A.locator('input[placeholder="colleague@example.com"]').fill('dina@pp.test'); ok(A.locator('div.card select').last.locator('option').count()==3,'owner can invite 3 roles'); A.get_by_role('button',name='Invite').click(); time.sleep(.8)
    cd,D=newpage(b,'D'); D.goto(URL); D.wait_for_selector('#gate'); signup(D,'dina@pp.test','Dina Writer'); D.wait_for_selector('text=Invitations'); D.get_by_role('button',name='Join').click(); D.wait_for_function(READY); wait_sync(D)
    ok(D.evaluate("Org.current.role")=='contributor','D joined as contributor')
    navs=D.evaluate("[...document.querySelectorAll('.nav a')].map(a=>a.dataset.nav)"); ok(navs==['dashboard','news','assignments','schedule','library','notifications','profile','help'],'contributor menu is limited: '+str(navs))
    D.goto(URL+'#brand'); time.sleep(.5); ok('Brand Settings' not in D.locator('#main h1').inner_text(),'contributor cannot open Brand Settings')
    ok(D.evaluate("Stories.list.length")==1,'D sees the outlet\'s published story')
    D.goto(URL+'#news/edit/new'); D.wait_for_selector('text=New story'); D.locator('label.f:has-text("Headline") input').first.fill('Dina draft story'); D.locator('label.f:has-text("Short summary") textarea').fill('Summary by Dina.')
    D.locator('label.f:has-text("Private verification notes") textarea').fill('Called the mayor office'); ok(D.locator('label.f:has-text("Status") select').count()==0,'contributor has no status dropdown')
    D.get_by_role('button',name='Submit for review').click(); D.wait_for_selector('text=Submitted — waiting'); sync_now(D)
    ds=[x for x in state()['stories'] if x['headline']=='Dina draft story']; ok(len(ds)==1 and ds[0]['status']=='pending' and ds[0]['author_name']=='Dina Writer','story submitted: pending with author')
    ok(any(p['verification_notes']=='Called the mayor office' for p in state()['story_private']),'private notes stored separately')
    err=D.evaluate("(async()=>{try{const s=Stories.list.find(x=>x.headline==='Dina draft story');await Rest.upsert('stories',[Object.assign(await Sync.storyRow(s),{status:'published'})]);return 'allowed'}catch(e){return 'blocked '+e.status}})()"); ok(err.startswith('blocked'),'server refuses contributor publishing: '+err)
    err2=D.evaluate("(async()=>{try{await Rest.upsert('settings',[{org_id:Org.current.id,key:'brand',value:{},updated_ms:1}]);return 'allowed'}catch(e){return 'blocked '+e.status}})()"); ok(err2.startswith('blocked'),'server refuses contributor brand change')
    sync_now(A); A.goto(URL+'#news'); A.wait_for_selector('table'); A.locator('tbody tr:has-text("Dina draft story")').first.click(); A.wait_for_selector('text=Edit story'); ok(A.get_by_role('button',name='Approve').count()==1,'editor sees review actions')
    A.get_by_role('button',name='Request changes').click(); A.locator('.modal textarea').fill('Add a second source'); A.get_by_role('button',name='Send').click(); time.sleep(3.3); wait_sync(A)
    ds=[x for x in state()['stories'] if x['headline']=='Dina draft story'][0]; ok(ds['status']=='draft' and any(p['review_note']=='Add a second source' for p in state()['story_private']),'changes requested: back to draft with note')
    sync_now(D); D.goto(URL+'#news'); D.wait_for_selector('table'); D.locator('tbody tr:has-text("Dina draft story")').first.click(); D.wait_for_selector('.callout'); ok('Add a second source' in D.locator('.callout').inner_text(),'contributor sees editor note')
    D.get_by_role('button',name='Submit for review').click(); D.wait_for_selector('text=Submitted — waiting'); sync_now(D)
    sync_now(A); A.goto(URL+'#news'); A.wait_for_selector('table'); A.locator('tbody tr:has-text("Dina draft story")').first.click(); A.wait_for_selector('text=Edit story'); A.get_by_role('button',name='Approve').click(); time.sleep(1); print('DBG after approve', A.evaluate("Stories.list.find(s=>s.headline==='Dina draft story').status"), A.locator('#main button').all_inner_texts()); A.get_by_role('button',name='Publish').click(); time.sleep(.5); print('DBG after publish', A.evaluate("Stories.list.find(s=>s.headline==='Dina draft story').status"), [t for t in A.locator('.toast').all_inner_texts()]); time.sleep(3.3); wait_sync(A); print('DBG cloud',[(x['headline'],x['status'],x['published_ms']) for x in state()['stories'] if 'Dina' in x['headline']], [p['history'] for p in state()['story_private'] if p['story_id'] in [x['id'] for x in state()['stories'] if 'Dina' in x['headline']]]); print('DBG sync', A.evaluate('Sync.state+" "+Sync.msg'), A.evaluate("(()=>{const s=Stories.list.find(s=>s.headline==='Dina draft story');return [s.updatedAt,s.rev,s.status]})()"))
    ds=[x for x in state()['stories'] if x['headline']=='Dina draft story'][0]; ok(ds['status']=='published' and ds['published_ms'],'editor approved and published')
    sync_now(D); D.goto(URL+'#news'); D.wait_for_selector('table'); D.locator('tbody tr:has-text("Dina draft story")').first.click(); D.wait_for_selector('text=with the editors'); ok(D.locator('label.f:has-text("Headline") input').first.is_disabled(),'published story is read-only for contributor')
    hist=D.evaluate("Stories.list.find(s=>s.headline==='Dina draft story').history.map(h=>h.to)"); ok(hist==['pending','draft','pending','approved','published'] or hist[-2:]==['approved','published'],'status history recorded: '+str(hist))
    # promote B to admin in Demo Gazette, A cannot demote last admin etc.
    A.goto(URL+'#team'); A.wait_for_selector('tbody tr >> nth=1'); A.locator('tbody tr:has-text("rita@bn.test") select').select_option('owner'); time.sleep(.8)
    ok(any(m['org_id']==PP and m['role']=='owner' for m in state()['memberships'] if m['user_id']!=state()['memberships'][0]['user_id']),'owner promoted editor to owner')
    A.locator('tbody tr:has-text("admin@pp.test") select').select_option('editor'); time.sleep(.8)
    ok(sum(1 for m in state()['memberships'] if m['org_id']==PP and m['role']=='owner')==1,'demoting self allowed while another owner exists')
    A.goto(URL+'#team'); A.wait_for_selector('tbody tr'); ok(A.locator('tbody select').count()==0,'A now editor: roles read-only')
    # offline
    cb.set_offline(True); B.goto(URL+'#news/edit/new'); B.wait_for_selector('text=New story'); B.locator('label.f:has-text("Headline") input').first.fill('Written offline'); B.get_by_role('button',name='Save story').click(); B.wait_for_selector('text=Edit story'); time.sleep(3.5)
    ok(B.evaluate("Sync.state")=='offline','badge shows offline'); n=len(state()['stories'])
    cb.set_offline(False); B.evaluate("Sync.run()"); time.sleep(1.5); wait_sync(B); ok(len(state()['stories'])==n+1,'offline story uploaded after reconnect')
    B.goto(URL+'#news'); B.wait_for_selector('table'); B.locator('tbody tr:has-text("Written offline") button[title="Delete story"]').click(); B.get_by_role('button',name='Delete story').click(); time.sleep(3.3); wait_sync(B)
    ok(len(state()['stories'])==n,'delete propagated to cloud')
    # sign out / in / wrong password / reset
    B.get_by_role('button',name='Sign out').click(); B.wait_for_selector('#gate'); ok(True,'sign out returns to gate')
    signin(B,'rita@bn.test'); B.wait_for_function(READY); ok(B.evaluate("Org.current.name")=='Beta News','sign in reopens remembered outlet')
    B.get_by_role('button',name='Sign out').click(); B.wait_for_selector('#gate'); signin(B,'rita@bn.test','wrongpass1'); B.wait_for_selector('.warnbox'); ok('Invalid login' in B.locator('.warnbox').inner_text(),'wrong password message')
    B.get_by_text('Forgot password?').click(); B.locator('input[type=email]').fill('rita@bn.test'); B.get_by_role('button',name='Send reset link').click(); B.wait_for_selector('.okbox'); ok(state()['recoveries']==['rita@bn.test'],'reset email requested')
    # ---- C: legacy local data copied into a new outlet
    cc,C=newpage(b,'C'); C.goto(URL); C.evaluate("localStorage.setItem('pp_test_off','1')"); C.reload(); C.wait_for_function(READY)
    for h in ['Local one','Local two']:
        C.goto(URL+'#news/edit/new'); C.wait_for_selector('text=New story'); C.locator('label.f:has-text("Headline") input').first.fill(h); C.get_by_role('button',name='Save story').click(); C.wait_for_selector('text=Edit story')
    C.evaluate("localStorage.removeItem('pp_test_off')"); C.goto(URL); C.reload(); C.wait_for_selector('#gate'); signup(C,'carl@c.test','Carl'); C.wait_for_selector('text=Create a new outlet')
    ok(C.locator('#copylegacy').count()==1,'legacy copy offered'); create_outlet(C,'Carl Daily','carl-daily',copy=True)
    C.wait_for_selector('text=Upload this outlet’s work to the cloud?'); C.get_by_role('button',name='Upload and sync').click(); time.sleep(1); wait_sync(C)
    CD=orgid('carl-daily'); hs=sorted(x['headline'] for x in state()['stories'] if x['org_id']==CD); ok(hs==['Local one','Local two'],'legacy stories copied + synced: '+str(hs))
    b.close()
finally:
  srv.terminate(); web.terminate()
print('PAGE ERRORS',errs); print('FAILS',fails)
