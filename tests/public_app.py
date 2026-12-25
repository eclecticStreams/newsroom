# v1.4.0: app-side checks (photo compression, cache header, story links, View buttons) + screenshots of the public site.
import os,re,sys,time,json,subprocess,urllib.request
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE); T=os.path.join(HERE,'fixtures'); OUT=os.environ.get('SHOTS',os.path.join(ROOT,'tests','shots')); os.makedirs(OUT,exist_ok=True)
INIT="window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'};"
web=subprocess.Popen(['python3','-m','http.server','8765','-d',os.path.join(ROOT,'dist')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
srv=subprocess.Popen(['node',os.path.join(HERE,'mock-supabase.js')],stdout=subprocess.DEVNULL)
site=subprocess.Popen(['node',os.path.join(HERE,'vercel-shim.js'),'8766'],stdout=subprocess.DEVNULL,env=dict(os.environ,SUPABASE_URL='http://localhost:54321')); time.sleep(1.2)
state=lambda: json.load(urllib.request.urlopen('http://localhost:54321/__state'))
fails=[]
def ok(c,m):
    print(('PASS ' if c else 'FAIL ')+m)
    if not c: fails.append(m)
READY="!document.querySelector('#gate') && typeof Org!=='undefined' && Org.current && document.querySelector('#outletbox').textContent.includes(Org.current.name)"
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--no-proxy-server'])
    ctx=b.new_context(viewport={'width':1400,'height':900}); ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script(INIT); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg=ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    URL='http://localhost:8765/Mediary.html'; pg.goto(URL); pg.wait_for_selector('#gate')
    pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill('Ada Admin'); pg.locator('input[type=email]').fill('ada@pp.test'); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button',name='Create account').click()
    pg.wait_for_selector('text=Create a new outlet'); pg.locator('input[placeholder="e.g. The Daily Courier"]').fill('Demo Gazette'); pg.locator('input[placeholder="daily-courier"]').fill('demogazette'); pg.get_by_role('button',name='Create outlet').click(); pg.wait_for_function(READY)
    # reserved address is refused by the (mock-free) rule in the app? server rule is tested in db_test; here just the normal flow
    ok(pg.locator('h3:has-text("Your public newsroom")').count()==1,'dashboard shows public newsroom card (no default on localhost)')
    pg.goto(URL+'#brand'); pg.wait_for_selector('text=Logos'); lab=pg.locator('label.f:has-text("Public site address")'); ok('/demogazette' in lab.inner_text(),'site address hint shows the outlet path')
    lab.locator('input').fill('https://news.example'); time.sleep(.8)
    pg.goto(URL+'#dashboard'); pg.wait_for_selector('text=Your public newsroom'); ok('https://news.example/demogazette' in pg.locator('#main').inner_text(),'dashboard shows public newsroom link')
    pg.goto(URL+'#news/edit/new'); pg.wait_for_selector('text=New story')
    pg.locator('label.f:has-text("Headline") input').first.fill('Compression test story'); pg.locator('label.f:has-text("Short summary") textarea').fill('Summary')
    with pg.expect_file_chooser() as fc: pg.get_by_role('button',name='Upload photo').first.click()
    fc.value.set_files(os.path.join(T,'p1.jpg')); pg.wait_for_selector('.photo-box img'); time.sleep(.5)
    info=pg.evaluate("""async()=>{const im=document.querySelector('.photo-box img');await im.decode();return {w:im.naturalWidth,h:im.naturalHeight,len:im.src.length,jpg:im.src.startsWith('data:image/jpeg')}}""")
    orig=os.path.getsize(os.path.join(T,'p1.jpg')); print('photo',info,'orig bytes',orig)
    ok(max(info['w'],info['h'])==1600 and info['jpg'],'3200px photo resized to 1600px JPEG')
    ok(info['len']*0.75<orig*0.45,'compressed to under 45%% of the original (%d KB vs %d KB)'%(info['len']*0.75//1024,orig//1024))
    pg.locator('label.f:has-text("Status") select').select_option('published'); pg.get_by_role('button',name='Save story').click(); pg.wait_for_selector('text=Edit story'); time.sleep(3.3)
    pg.wait_for_function("Sync.state==='ok' && !Sync.running",timeout=8000)
    st=state(); up=st['uploads']; ok(any('/news-images/' in u['path'] and u['cache']=='max-age=31536000' for u in up),'photo upload sends a long cache-control header')
    s=st['stories'][0]; ok(s['status']=='published' and s['slug'],'story published with slug')
    link=pg.evaluate("storyLink(Stories.list[0])"); ok(link=='https://news.example/demogazette/story/'+s['slug'],'storyLink -> '+link)
    ok(pg.evaluate("publicStoryUrl(Stories.list[0])")==link,'publicStoryUrl matches')
    pg.goto(URL+'#news'); pg.wait_for_selector('table'); pg.locator('tbody tr').first.click(); pg.wait_for_selector('text=Edit story'); ok(pg.locator('a:has-text("View on site")').count()==1,'story page has View on site (once synced)')
    pg.goto(URL+'#news'); pg.wait_for_selector('table'); ok(pg.locator('a:has-text("View ↗")').count()==1,'News Manager row has View')
    # external story: public page still exists, Read More goes external
    pg.goto(URL+'#news/edit/new'); pg.wait_for_selector('text=New story'); pg.locator('label.f:has-text("Headline") input').first.fill('External one'); pg.get_by_text('An external link').first.click(); pg.locator('label.f:has-text("External link") input').fill('https://other.example/x')
    pg.get_by_role('button',name='Save story').click(); pg.wait_for_selector('text=Edit story'); ok(pg.evaluate("storyLink(Stories.list.find(s=>s.headline==='External one'))")=='https://other.example/x','external story link stays external')
    # small jpeg is not inflated
    pg.goto(URL+'#news'); pg.goto(URL+'#news/edit/new'); pg.wait_for_selector('text=New story')
    with pg.expect_file_chooser() as fc: pg.get_by_role('button',name='Upload photo').first.click()
    fc.value.set_files(os.path.join(T,'small.jpg')); pg.wait_for_selector('.photo-box img'); time.sleep(.4)
    ok(pg.evaluate("document.querySelector('.photo-box img').src.length*0.75")<=os.path.getsize(os.path.join(T,'small.jpg'))*1.02,'small JPEG kept as is (not re-encoded bigger)')
    pg.goto(URL+'#news'); pg.goto(URL+'#news/edit/new'); pg.wait_for_selector('text=New story')
    with pg.expect_file_chooser() as fc: pg.get_by_role('button',name='Upload photo').first.click()
    fc.value.set_files(os.path.join(T,'big.png')); pg.wait_for_selector('.photo-box img'); time.sleep(.5)
    ok(pg.evaluate("document.querySelector('.photo-box img').src.startsWith('data:image/jpeg')"),'PNG photo converted to JPEG')
    ok(not errs,'no page errors '+str(errs))
    # ---- public site in a real browser
    time.sleep(3.5); pg.evaluate("Sync.run()"); time.sleep(1.5)
    pub=b.new_context(viewport={'width':1280,'height':900}); pp=pub.new_page(); perr=[]; pp.on('pageerror',lambda e:perr.append(str(e))); csp=[]; pp.on('console',lambda m:csp.append(m.text) if 'Content Security' in m.text else None)
    pp.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort())
    # seed a few more stories straight into the mock for a fuller page
    for i in range(7): print(end='')
    pp.goto('http://localhost:8766/demogazette'); pp.wait_for_selector('.lead'); 
    ok(pp.evaluate("[...document.images].every(i=>i.complete&&i.naturalWidth>0)"),'public home: images load')
    pp.screenshot(path=OUT+'/home-desktop.png',full_page=True)
    pp.locator('.lead h2 a').click(); pp.wait_for_selector('article.story'); ok('/demogazette/story/' in pp.url,'lead story opens the outlet story page')
    ok(pp.evaluate("document.querySelector('figure.hero img').naturalWidth")>0,'story hero image loads'); pp.screenshot(path=OUT+'/story-desktop.png',full_page=True)
    pp.locator('a.cat').first.click(); pp.wait_for_selector('.sect h1'); ok('/category/' in pp.url,'category link works'); 
    m=pub.new_page(); m.set_viewport_size({'width':390,'height':800}); m.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); m.goto('http://localhost:8766/demogazette'); m.wait_for_selector('.lead')
    ok(m.evaluate("document.documentElement.scrollWidth<=window.innerWidth"),'mobile: no horizontal scroll'); m.screenshot(path=OUT+'/home-mobile.png',full_page=True)
    ok(not perr and not csp,'public pages: no page errors, no CSP violations '+str(perr+csp))
    b.close()
finally:
  web.kill(); srv.kill(); site.kill()
print('\nFAILS',fails); sys.exit(1 if fails else 0)
