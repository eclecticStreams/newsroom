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

import base64
READY="!document.querySelector('#gate') && typeof Org!=='undefined' && Org.current && document.querySelector('#outletbox').textContent.includes(Org.current.name)"
def newpng(pg,w=40,h=30,type_='image/png'):
    return pg.evaluate("""([w,h,t])=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');for(let i=0;i<30;i++){x.fillStyle='rgb('+(Math.random()*255|0)+','+(Math.random()*255|0)+','+(Math.random()*255|0)+')';x.fillRect(Math.random()*w,Math.random()*h,w/3,h/3)}return c.toDataURL(t)}""",[w,h,type_])
def upload(pg,du,folder=None):
    return pg.evaluate("""([du,f])=>uploadDataUrl(du,(f||(Org.current.id+'/stories'))).then(u=>({ok:u}),e=>({err:e.message}))""",[du,folder])
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ca,A=newpage(b,'A'); A.route('**/api/media',lambda r:r.continue_(url='http://localhost:54321/__api_media')); A.route('**/api/media?op=status',lambda r:r.fulfill(status=200,content_type='application/json',body='{"r2":{"configured":true}}'))
    A.goto(URL); A.wait_for_selector('#gate'); signup(A,'admin@st.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,'Alpha News','alpha'); wait_sync(A)
    org=A.evaluate('Org.current.id'); pub=A.evaluate('Cloud.pub()')
    # ---- a normal upload is registered, validated and confirmed
    du=newpng(A); r=upload(A,du); st=state()
    ok('ok' in r and r['ok'].startswith(pub+'photos/'+org+'/news-images/') and r['ok'].endswith('.png'),'upload returns a Supabase URL in the news-images folder (%s)'%r)
    m=[x for x in st['media'] if x['org_id']==org]; ok(len(m)==1 and m[0]['status']=='ready' and m[0]['provider']=='supabase' and len(m[0]['sha256'])==64,'the file is recorded: ready, provider supabase, with a fingerprint')
    r2=upload(A,du); ok(r2.get('ok')==r['ok'] and len([x for x in state()['media'] if x['org_id']==org])==1,'the same picture is not stored twice')
    # ---- validation
    bad=upload(A,'data:text/plain;base64,'+base64.b64encode(b'hello').decode()); ok('not allowed' in bad.get('err',''),'a non-image is refused: '+bad.get('err',''))
    big=A.evaluate("""()=>{const u=new Uint8Array(11*1048576);crypto.getRandomValues(u.subarray(0,65536));let s='';const ch=0x8000;for(let i=0;i<u.length;i+=ch)s+=String.fromCharCode.apply(null,u.subarray(i,i+ch));return 'data:image/png;base64,'+btoa(s)}""")
    bad=upload(A,big); ok('smaller than 10 MB' in bad.get('err',''),'an 11 MB file is refused: '+bad.get('err',''))
    # ---- photos wider than 2000 px are resized before upload
    wide=A.evaluate("""()=>{const c=document.createElement('canvas');c.width=3200;c.height=1800;const x=c.getContext('2d');for(let i=0;i<60;i++){x.fillStyle='hsl('+(i*6)+',70%,50%)';x.fillRect(i*50,0,50,1800)}return c.toDataURL('image/jpeg',.95)}""")
    r=upload(A,wide); w=A.evaluate("""u=>fetch(u).then(r=>r.blob()).then(createImageBitmap).then(b=>b.width)""",r['ok']); ok(w==2000,'a 3200 px photo is stored at 2000 px wide (%s)'%w)
    # ---- the plan's storage allowance is enforced at upload
    A.evaluate("Rest.rpc('platform_set_outlet',{org:Org.current.id,new_status:'active',reason:'test',new_limits:{storage_mb:1},new_features:{},new_note:''})"); A.evaluate("Ent.refresh()")
    junk=A.evaluate("""()=>{const u=new Uint8Array(1300000);for(let i=0;i<u.length;i+=65536)crypto.getRandomValues(u.subarray(i,Math.min(i+65536,u.length)));let s='';const ch=0x8000;for(let i=0;i<u.length;i+=ch)s+=String.fromCharCode.apply(null,u.subarray(i,i+ch));return 'data:image/png;base64,'+btoa(s)}""")
    bad=upload(A,junk); time.sleep(.3); ok('storage' in bad.get('err','').lower() and A.locator('.modal-ov.upsell').count()==1,'a file over the outlet allowance is refused with an upgrade prompt: '+bad.get('err','')[:80])
    if A.locator('.modal-ov.upsell').count(): A.get_by_role('button',name='Not now').click()
    A.evaluate("Rest.rpc('platform_set_outlet',{org:Org.current.id,new_status:'active',reason:'test',new_limits:{},new_features:{},new_note:''})"); A.evaluate("Ent.refresh()")
    # ---- R2: owner sets the public address and provider, new photos go to R2 through signed links
    A.evaluate("Rest.rpc('platform_set_config',{cfg_key:'media_public_base',cfg_value:'https://cdn.test',reason:'t'}).then(()=>Rest.rpc('platform_set_config',{cfg_key:'media_provider',cfg_value:'r2',reason:'t'}))")
    du2=newpng(A); r=upload(A,du2); st=state()
    ok('ok' in r and r['ok'].startswith('https://cdn.test/mediary/outlets/'+org+'/news-images/'),'with R2 on, a new photo gets an R2 address (%s)'%r)
    key=r['ok'].replace('https://cdn.test/','') if 'ok' in r else ''; ok(key in st['r2'],'the file really arrived in R2 through the signed link')
    ok(A.evaluate("u=>Media.isOurs(u)",r['ok']),'the app recognises R2 photo addresses as its own (so saved items still load for editing)')
    A.evaluate("o=>Media.report(o,'r2',new Error('boom test'))",org); time.sleep(.2); ok(any('boom test' in e['message'] for e in state()['mediaErrors']),'an upload problem is logged for the owner')
    # ---- move existing photos: seed 3 legacy files (one used by a story, one by the brand, one unused)
    A.evaluate("Rest.rpc('platform_set_config',{cfg_key:'media_provider',cfg_value:'supabase',reason:'t'})")
    def seed(path,old=False): urllib.request.urlopen(urllib.request.Request('http://localhost:54321/__seed_legacy',data=json.dumps({'org':org,'path':path,'b64':base64.b64encode(b'\x89PNG....'+path.encode()).decode(),'mime':'image/png','old':old}).encode(),headers={'Content-Type':'application/json','apikey':'x'}))
    seed(org+'/stories/legacy1.png',True); seed(org+'/brand/legacy2.png',True); seed(org+'/stories/legacy3.png',True)
    uid=A.evaluate("Auth.session.user.id"); now=int(time.time()*1000)
    A.evaluate("""async([org,uid,now,pub])=>{await Rest.upsert('stories',[{org_id:org,id:'lg1',headline:'Legacy',category:'Politics',summary:'',body:'',status:'draft',created_ms:now,updated_ms:now,author_id:uid,photo_url:pub+'photos/'+org+'/stories/legacy1.png'}]);await Rest.upsert('settings',[{org_id:org,key:'brand',value:{logoPrimary:pub+'photos/'+org+'/brand/legacy2.png'},updated_ms:now}])}""",[org,uid,now,pub])
    A.goto(URL+'#console/storage'); A.wait_for_selector('text=Move existing photos to R2'); time.sleep(.6)
    ok('Copy 5 photo' in A.locator('#main').inner_text(),'Console counts the 5 photos still in Supabase (3 seeded + 2 uploaded earlier)')
    A.get_by_role('button',name='1. Copy 5 photo(s) to R2').click(); A.wait_for_selector('text=Move existing photos to R2'); time.sleep(1.2); st=state()
    ok(all(x['provider']=='r2' for x in st['media'] if x.get('legacy_path')) and len([x for x in st['media'] if x.get('legacy_path')])==5 and len([k for k in st['r2'] if 'legacy' in k])==3,'step 1 copies the files to R2 and marks them moved')
    A.locator('input[placeholder^="e.g. R2 bucket"]').fill('Moving to R2 before launch'); A.get_by_role('button',name='2. Point saved references at R2').click(); A.get_by_role('button',name='Switch').click(); time.sleep(1.0); st=state()
    story=A.evaluate("Rest.get('stories','select=photo_url&id=eq.lg1')"); ok(story[0]['photo_url']=='https://cdn.test/mediary/outlets/'+org+'/stories/legacy1.png','step 2 rewrites the story photo to the R2 address (%s)'%story[0]['photo_url'])
    ok(any(a['action']=='media.rewrite' for a in st['audit']),'the rewrite is written to the activity log')
    A.get_by_role('button',name='3. Delete 5 old Supabase copies').click(); A.get_by_role('button',name='Delete',exact=True).click(); time.sleep(1.0); st=state()
    ok(all(x.get('legacy_purged_at') for x in st['media'] if x.get('legacy_path')),'step 3 removes the old Supabase copies')
    # ---- unused files: legacy3 is referenced by nothing
    A.goto(URL+'#console/storage'); A.wait_for_selector('text=Unused files'); A.get_by_role('button',name='Find unused files').click(); time.sleep(.6); ok('1 unused file' in A.locator('#main').inner_text(),'unused-file search finds the one unreferenced photo')
    A.locator('input[placeholder^="e.g. R2 bucket"]').fill('Cleaning up'); A.get_by_role('button',name='Delete these files').click(); A.get_by_role('button',name='Delete',exact=True).click(); time.sleep(.8)
    ok(len([x for x in state()['media'] if x['status']=='deleted'])==1,'the unused file is deleted (and only that one)')
    if os.environ.get('SHOTS'): A.goto(URL+'#console/storage'); time.sleep(.8); A.screenshot(path='/tmp/storage-tab.png',full_page=True)
    ok(not errs,'no page errors: '+'; '.join(errs[:3]))
    b.close()
finally:
  web.terminate(); srv.terminate()
print('\n%d failed'%len(fails)); sys.exit(1 if fails else 0)
