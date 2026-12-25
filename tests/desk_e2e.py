# Mediary 1.9.0: assignments, publication schedule, profile, contributor home (python + Playwright against tests/mock-supabase.js)
import os,re,sys,time,json,subprocess,urllib.request
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE)
URL='http://localhost:8765/Mediary.html'
INIT="""(()=>{ if(localStorage.getItem('pp_test_off')) window.PP_CLOUD_TEST={url:'',key:''}; else window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}; })()"""
web=subprocess.Popen(['python3','-m','http.server','8765','-d',os.path.join(ROOT,'dist')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
srv=subprocess.Popen(['node',os.path.join(HERE,'mock-supabase.js')],stdout=subprocess.DEVNULL); time.sleep(1)
def state(): return json.load(urllib.request.urlopen('http://localhost:54321/__state'))
fails=[]; errs=[]
def ok(c,m):
    print(('PASS ' if c else 'FAIL ')+m)
    if not c: fails.append(m)
def newpage(b,name):
    ctx=b.new_context(viewport={'width':1400,'height':900}); ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script(INIT); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg=ctx.new_page()
    pg.on('pageerror',lambda e:errs.append(name+' PAGEERR '+str(e))); return ctx,pg
def signup(pg,email,name,pw='password123'):
    pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill(name)
    pg.locator('input[type=email]').fill(email); pg.locator('input[type=password]').fill(pw); pg.get_by_role('button',name='Create account').click()
READY="!document.querySelector('#gate') && typeof Org!=='undefined' && Org.current && document.querySelector('#outletbox').textContent.includes(Org.current.name)"
def wait_sync(pg): pg.wait_for_function("Sync.state==='ok' && !Sync.running",timeout=8000)
def sync_now(pg): pg.get_by_role('button',name='⟳ Sync now').click(); time.sleep(.3); wait_sync(pg)
def create_outlet(pg,name,slug):
    pg.wait_for_selector('text=Create a new outlet'); pg.locator('input[placeholder="e.g. The Daily Courier"]').fill(name); pg.locator('input[placeholder="daily-courier"]').fill(slug)
    pg.get_by_role('button',name='Create outlet').click(); pg.wait_for_function(READY)
def visit(pg,h):
    pg.goto(URL+h)
    try: pg.wait_for_function(READY,timeout=8000)
    except Exception: pass
    pg.evaluate('route()')
SH=os.path.join(HERE,'shots')
def shot(pg,name):
    os.makedirs(SH,exist_ok=True); pg.screenshot(path=os.path.join(SH,'desk-'+name+'.png'))
def iso(n):
    import datetime; return (datetime.date.today()+datetime.timedelta(days=n)).isoformat()
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--no-proxy-server'])
    ca,A=newpage(b,'A'); A.goto(URL); A.wait_for_selector('#gate'); signup(A,'ed@pp.test','Edna Editor'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,'Demo Gazette','demogazette'); wait_sync(A)
    OID=state()['organizations'][0]['id']
    navs=A.evaluate("[...document.querySelectorAll('.nav a')].map(a=>a.dataset.nav)"); ok('assignments' in navs and 'schedule' in navs and 'profile' in navs,'editor menu has Assignments, Schedule, My Profile: '+str(navs))
    # ---- invite and join a contributor
    visit(A,'#team'); A.wait_for_selector('text=Invite someone'); A.locator('input[placeholder="colleague@example.com"]').fill('dina@pp.test'); A.get_by_role('button',name='Invite').click(); time.sleep(.8)
    cd,D=newpage(b,'D'); D.goto(URL); D.wait_for_selector('#gate'); signup(D,'dina@pp.test','Dina Writer'); D.wait_for_selector('text=Invitations'); D.get_by_role('button',name='Join').click(); D.wait_for_function(READY); wait_sync(D)
    # ---- contributor home before any assignment
    visit(D,'#dashboard'); D.wait_for_selector('text=Needs your attention'); ok('Welcome, Dina' in D.locator('#main h1').inner_text(),'contributor home greets by first name')
    D.wait_for_function("document.querySelector('a.stat .n').textContent==='0'"); ok(True,'contributor home shows 0 active assignments')
    # ---- editor: create assignments
    visit(A,'#assignments'); A.wait_for_selector('text=Team workload'); ok(A.locator('text=No assignments yet').count()==1,'empty assignments state')
    A.get_by_role('button',name='+ New assignment').click(); A.wait_for_selector('.modal')
    A.get_by_role('button',name='Create assignment').click(); ok('title' in A.locator('.modal .err').inner_text().lower(),'title is required')
    A.locator('.modal input').first.fill('Council budget vote'); A.locator('.modal textarea').first.fill('Cover the vote and talk to two traders.')
    A.locator('.modal label.f:has-text("Writer") select').select_option(label='Dina Writer (contributor)'); A.locator('.modal input[type=date]').fill(iso(-2)); A.locator('.modal label.f:has-text("Priority") select').select_option('high')
    A.locator('.modal label.f:has-text("Note to the writer") textarea').fill('Keep it under 400 words'); A.get_by_role('button',name='Create assignment').click(); A.wait_for_selector('text=Council budget vote')
    a1=state()['assignments']; ok(len(a1)==1 and a1[0]['assignee_name']=='Dina Writer' and a1[0]['priority']=='high' and a1[0]['status']=='open','assignment stored with writer and priority')
    ok(A.locator('tbody tr:has-text("Council budget vote") td.late').count()==1,'overdue deadline flagged red')
    # pitch board item
    A.get_by_role('button',name='+ New assignment').click(); A.wait_for_selector('.modal'); A.locator('.modal input').first.fill('Market day feature'); A.locator('.modal input[type=date]').fill(iso(5)); A.get_by_role('button',name='Create assignment').click(); A.wait_for_selector('text=Market day feature')
    ok(state()['assignments'][1]['assignee_id'] is None,'unassigned assignment goes to the pitch board'); ok(A.locator('tbody tr:has-text("Market day feature") .chip.as-pool').count()==1,'pitch board chip shown')
    shot(A,'assignments-editor')
    # ---- editor dashboard desk
    visit(A,'#dashboard'); A.wait_for_selector('.desk-tile'); ok('Overdue assignments' in A.locator('.desk').inner_text(),'dashboard desk card shows assignment tiles')
    A.wait_for_function("[...document.querySelectorAll('.desk-tile')].find(t=>t.textContent.includes('Overdue assignments')).querySelector('.n').textContent==='1'"); ok(True,'desk counts 1 overdue assignment')
    # ---- contributor: sees only own + pitch board, accepts, writes story, submits
    visit(D,'#assignments'); D.wait_for_selector('text=Assigned to you'); D.wait_for_selector('.asg')
    ok(D.locator('.asg').count()==2,'contributor sees own assignment + pitch board item'); ok('Keep it under 400 words' in D.locator('.asg').first.inner_text(),'editor note visible to the writer')
    D.locator('.asg:has-text("Council budget vote")').get_by_role('button',name='Accept').click(); D.wait_for_selector('.asg:has-text("Council budget vote") .chip.as-accepted')
    ok(state()['assignments'][0]['status']=='accepted','accept reached the database')
    D.locator('.asg:has-text("Council budget vote")').get_by_role('button',name='Write the story').click(); D.wait_for_selector('text=Assignment: Council budget vote')
    ok(D.locator('label.f:has-text("Headline") input').first.input_value()=='Council budget vote','new story pre-filled from the assignment')
    ok(D.locator('label.f:has-text("Planned publish date") input').input_value()==iso(-2),'planned date pre-filled from the deadline')
    D.locator('label.f:has-text("Short summary") textarea').fill('The council voted on the budget today.')
    D.get_by_role('button',name='Save draft').click(); D.wait_for_selector('text=Edit story'); time.sleep(.5)
    sid=D.evaluate("Stories.list[0].id"); ok(state()['assignments'][0]['story_id']==sid,'story linked to the assignment on first save')
    D.get_by_role('button',name='Submit for review').click(); D.wait_for_selector('text=Submitted — waiting'); time.sleep(.6)
    ok(state()['assignments'][0]['status']=='submitted','submitting the story marks the assignment submitted')
    sync_now(D)
    # claim from the pitch board
    visit(D,'#assignments'); D.wait_for_selector('.asg:has-text("Market day feature")'); D.locator('.asg:has-text("Market day feature")').get_by_role('button',name='Claim this').click(); D.wait_for_selector('.asg:has-text("Market day feature") .chip.as-accepted')
    ok(state()['assignments'][1]['assignee_name']=='Dina Writer' and state()['assignments'][1]['status']=='accepted','claiming a pitch makes it theirs')
    # decline needs a reason
    visit(A,'#assignments'); A.get_by_role('button',name='+ New assignment').click(); A.wait_for_selector('.modal'); A.locator('.modal input').first.fill('Weekend sports roundup'); A.locator('.modal label.f:has-text("Writer") select').select_option(label='Dina Writer (contributor)'); A.get_by_role('button',name='Create assignment').click(); A.wait_for_selector('text=Weekend sports roundup')
    visit(D,'#assignments'); D.wait_for_selector('.asg:has-text("Weekend sports")'); D.locator('.asg:has-text("Weekend sports")').get_by_role('button',name='Decline').click(); D.locator('.modal textarea').fill('Travelling that weekend'); D.get_by_role('button',name='Decline',exact=True).last.click()
    shot(D,'assignments-writer')
    D.wait_for_selector('.asg:has-text("Weekend sports") .chip.as-declined'); ok(state()['assignments'][2]['status']=='declined' and state()['assignments'][2]['response_note']=='Travelling that weekend','decline with a reason stored')
    visit(A,'#assignments'); A.wait_for_selector('tbody tr:has-text("Weekend sports")'); ok('Travelling that weekend' in A.locator('tbody tr:has-text("Weekend sports")').inner_text(),'editor sees the decline reason')
    visit(A,'#dashboard'); A.wait_for_function("[...document.querySelectorAll('.desk-tile')].find(t=>t.textContent.includes('Declined'))?.querySelector('.n').textContent==='1'"); ok(True,'desk shows 1 declined assignment to reassign')
    # security: writer cannot reach other people's rows or edit fields; cannot mark done
    r=D.evaluate("(async()=>{try{await Work.respond(Work.list.find(a=>a.title==='Council budget vote'),'done');return 'allowed'}catch(e){return 'blocked: '+e.message}})()"); ok(r.startswith('blocked'),'writer cannot mark an assignment done: '+r)
    r=D.evaluate("(async()=>{try{await Rest.patch('assignments','id',Work.list[0].id,{title:'hacked'},'&org_id=eq.'+Org.current.id);return 'allowed'}catch(e){return 'blocked '+e.status}})()"); ok(r.startswith('blocked') and state()['assignments'][0]['title']=='Council budget vote','writer cannot edit assignment fields directly: '+r)
    r=D.evaluate("(async()=>{try{await Rest.upsert('assignments',[{org_id:Org.current.id,id:'x1',title:'self',status:'open',created_ms:1,updated_ms:1}]);return 'allowed'}catch(e){return 'blocked '+e.status}})()"); ok(r.startswith('blocked'),'writer cannot create assignments: '+r)
    # ---- editor publishes the story: assignment closes
    sync_now(A); visit(A,'#news'); A.wait_for_selector('tbody tr:has-text("Council budget vote")'); A.locator('tbody tr:has-text("Council budget vote")').first.click(); A.wait_for_selector('text=Assignment: Council budget vote')
    A.get_by_role('button',name='Publish',exact=True).click(); time.sleep(1); ok(state()['assignments'][0]['status']=='done','publishing the linked story marks the assignment done')
    # ---- schedule
    visit(A,'#schedule'); A.wait_for_selector('.cal'); ok(A.locator('.calc.today').count()==1,'calendar marks today')
    A.locator('.calc.today').click(); ok(A.locator('.calc.sel').count()==1,'day can be selected')
    visit(A,'#news/edit/new'); A.wait_for_selector('text=New story'); A.locator('label.f:has-text("Headline") input').first.fill('Planned feature piece'); A.locator('label.f:has-text("Planned publish date") input').fill(iso(0)); A.get_by_role('button',name='Save story').click(); A.wait_for_selector('text=Edit story'); time.sleep(3.2); wait_sync(A)
    ok(any(x.get('planned_date')==iso(0) for x in state()['stories']),'planned date synced to the database')
    visit(A,'#schedule'); A.wait_for_selector('.cal'); A.wait_for_selector('.calc.today .ci.plan'); ok('Planned feature piece' in A.locator('.calc.today').inner_text(),'planned story appears on today')
    ok(A.locator('.card:has-text("Due to publish") a.sidel:has-text("Planned feature piece")').count()==1,'planned-today story listed under Due to publish')
    shot(A,'schedule')
    # plan another story from the day panel
    visit(A,'#news/edit/new'); A.wait_for_selector('text=New story'); A.locator('label.f:has-text("Headline") input').first.fill('Unscheduled story'); A.get_by_role('button',name='Save story').click(); A.wait_for_selector('text=Edit story')
    visit(A,'#schedule'); A.wait_for_selector('.cal'); A.locator('.calc.today').click(); A.locator('select:has(option:has-text("Unscheduled story"))').select_option(label=re.compile('Unscheduled story').pattern) if False else A.locator('.card select').last.select_option(index=1)
    A.get_by_role('button',name='Plan for this day').click(); time.sleep(.5); ok(A.evaluate("Stories.list.filter(s=>s.plannedDate).length")==3,'story planned from the day panel')
    A.locator('.dayrow:has-text("Unscheduled story")').get_by_role('button',name='Remove date').click(); time.sleep(.5); ok(A.evaluate("Stories.list.filter(s=>s.plannedDate).length")==2,'date can be removed')
    sync_now(A); time.sleep(.3); ok(not any(x['headline']=='Unscheduled story' and x.get('planned_date') for x in state()['stories']),'cleared date also cleared in the database')
    # month navigation
    A.get_by_role('button',name='Next month').click(); ok(A.locator('.calc.today').count()==0,'next month shows no today'); A.get_by_role('button',name='Today').click(); ok(A.locator('.calc.today').count()==1,'Today button returns')
    # contributor schedule only shows their own
    visit(D,'#schedule'); D.wait_for_selector('.cal'); ok('Planned feature piece' not in D.locator('.cal').inner_text(),'contributor does not see an editor\'s planned story')
    visit(D,'#dashboard'); D.wait_for_selector('.asg, .sidel'); time.sleep(.6); shot(D,'contributor-home')
    # ---- profile
    visit(D,'#profile'); D.wait_for_selector('text=Your details'); D.locator('label.f:has-text("Beat or role") input').fill('Metro reporter'); D.locator('label.f:has-text("Default byline") input').fill('Dina W.'); D.locator('label.f:has-text("About you") textarea').fill('Covers the council.')
    D.locator('label.f:has-text("Name") input').first.fill('Dina Writer-Okoye'); D.get_by_role('button',name='Save profile').click(); D.wait_for_selector('text=Profile saved')
    pr=[x for x in state()['profiles'] if x['email']=='dina@pp.test'][0]; ok(pr['beat']=='Metro reporter' and pr['default_byline']=='Dina W.' and pr['bio']=='Covers the council.' and pr['display_name']=='Dina Writer-Okoye','profile saved to the database')
    ok('Dina Writer-Okoye' in D.locator('#syncbox').inner_text(),'sidebar shows the new name')
    visit(D,'#news/edit/new'); D.wait_for_selector('text=New story'); ok(D.locator('label.f:has-text("Byline") input').input_value()=='Dina W.','new stories use the default byline')
    shot(D,'profile')
    r=D.evaluate("(async()=>{try{await Rest.patch('profiles','id',Auth.session.user.id,{is_platform_admin:true});return 'allowed'}catch(e){return 'blocked '+e.status}})()"); ok(r.startswith('blocked'),'cannot make yourself platform admin: '+r)
    visit(D,'#profile'); D.wait_for_selector('text=Change password'); D.locator('input[placeholder="New password (8+ characters)"]').fill('short'); D.get_by_role('button',name='Change password').click(); ok('at least 8' in D.locator('.warnbox').inner_text(),'short password refused')
    D.locator('input[placeholder="New password (8+ characters)"]').fill('newpassword1'); D.locator('input[placeholder="Repeat new password"]').fill('newpassword1'); D.get_by_role('button',name='Change password').click(); D.wait_for_selector('text=Password changed')
    # ---- before the 1.9.0 database update is run: clear messages, no crashes, stories still save
    cx,X=newpage(b,'X'); X.goto(URL); X.wait_for_selector('#gate')
    X.locator('input[type=email]').fill('ed@pp.test'); X.locator('input[type=password]').fill('password123'); X.get_by_role('button',name='Sign in').click(); X.wait_for_function(READY)
    X.route(re.compile(r'/rest/v1/assignments'),lambda r:r.fulfill(status=404,content_type='application/json',body=json.dumps({'code':'PGRST205','message':"Could not find the table 'public.assignments' in the schema cache"})))
    X.route(re.compile(r'/rest/v1/profiles\?id=eq'),lambda r:r.fulfill(status=400,content_type='application/json',body=json.dumps({'code':'PGRST204','message':"Could not find the 'bio' column of 'profiles' in the schema cache"})) if (r.request.method=='PATCH' and 'beat' in (r.request.post_data or '')) else r.continue_())
    visit(X,'#assignments'); X.wait_for_selector('text=One database step is missing'); ok('migrate-1.8-to-1.9.sql' in X.locator('#main').inner_text(),'missing table shows the migration step')
    visit(X,'#dashboard'); X.wait_for_selector('.desk-tile'); ok(X.locator('.desk-tile').count()==2,'dashboard desk hides assignment tiles when the table is missing')
    visit(X,'#profile'); X.wait_for_selector('text=Your details'); X.locator('label.f:has-text("Beat or role") input').fill('Chief'); X.get_by_role('button',name='Save profile').click(); X.wait_for_selector('.warnbox'); ok('1.9.0 database update' in X.locator('.warnbox').inner_text(),'profile fields explain the missing update')
    visit(X,'#news/edit/new'); X.wait_for_selector('text=New story'); X.locator('label.f:has-text("Headline") input').first.fill('Saved without migration'); X.get_by_role('button',name='Save story').click(); X.wait_for_selector('text=Edit story'); time.sleep(3.3); wait_sync(X)
    ok(any(x['headline']=='Saved without migration' for x in state()['stories']),'stories without a planned date still sync before the migration')
    # ---- local-only mode: Schedule stays, Assignments and Profile need the cloud
    cl,L=newpage(b,'L'); L.goto(URL); L.evaluate("localStorage.setItem('pp_test_off','1')"); L.reload(); L.wait_for_function("typeof Org!=='undefined' && Org.current")
    navs=L.evaluate("[...document.querySelectorAll('.nav a')].map(a=>a.dataset.nav)"); ok('schedule' in navs and 'assignments' not in navs and 'profile' not in navs,'local mode menu: '+str(navs))
    L.goto(URL+'#schedule'); L.wait_for_selector('.cal'); ok(L.locator('.calc').count()>=28,'schedule works without the cloud')
    b.close()
finally:
  srv.terminate(); web.terminate()
print('PAGE ERRORS',errs); print('FAILS',fails); sys.exit(1 if fails or errs else 0)
