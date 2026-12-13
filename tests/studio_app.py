# Studio UI smoke test: gallery thumbnails render, editor opens, size/tone/layout switch, save to library, library lists it, nav entry exists.
import os,re,sys,base64
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
photo='data:image/jpeg;base64,'+base64.b64encode(open(os.path.join(ROOT,'tests','fixtures','small.jpg'),'rb').read()).decode()
ok=True
def chk(n,c):
    global ok; print(('PASS ' if c else 'FAIL ')+n); ok=ok and bool(c)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server']); pg=b.new_page(viewport={'width':1400,'height':1000}); pg.route(re.compile(r'fonts\.'),lambda r:r.abort()); pg.add_init_script("window.PP_CLOUD_TEST={url:'',key:''}")
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('file://'+ROOT+'/dist/Mediary.html'); pg.wait_for_selector('.nav')
    chk('nav has Graphic Studio',pg.locator('[data-nav=studio]').count()==1)
    pg.evaluate("location.hash='#studio'"); pg.wait_for_selector('.tcard')
    chk('gallery lists 40 templates',pg.locator('.tcard').count()==40)
    pg.wait_for_function("document.querySelectorAll('.tcard canvas.ready').length>=4",timeout=20000); chk('thumbnails render lazily',True)
    pg.locator('.segb',has_text='Story').click(); pg.wait_for_timeout(300)
    chk('size switch updates count line','1080×1920' in pg.inner_text('.card.studio-bar + p'))
    pg.locator('.tcard').first.click(); pg.wait_for_selector('.editor canvas')
    pg.fill('textarea[data-f=headline]','Test headline for the studio'); pg.wait_for_timeout(400)
    chk('editor canvas is story ratio',pg.evaluate("(()=>{const c=document.querySelector('.editor canvas');return Math.abs(c.height/c.width-1920/1080)<0.01})()"))
    pg.locator('.toneb',has_text='Light').click(); pg.wait_for_timeout(200); pg.locator('.segb',has_text='Landscape').click(); pg.wait_for_timeout(400)
    chk('landscape switch',pg.evaluate("(()=>{const c=document.querySelector('.editor canvas');return c.width>c.height})()"))
    pg.locator('button',has_text='Save to Library').click(); pg.wait_for_timeout(1200)
    n=pg.evaluate("Graphics.list.filter(g=>g.kind==='studio').length"); chk('saved as kind studio',n==1)
    g=pg.evaluate("(()=>{const g=Graphics.list[0];return {t:g.cfg.templateId,s:g.cfg.sizeId,thumb:!!g.thumb}})()"); chk('saved cfg has template+size',g['t'].endswith('-light') and g['s']=='landscape' and g['thumb'])
    pg.evaluate("location.hash='#library'"); pg.wait_for_selector('.gcard'); chk('library shows Graphic Studio chip','Graphic Studio' in pg.inner_text('.gcard'))
    pg.locator('.gcard button',has_text='Edit').click(); pg.wait_for_selector('.editor canvas'); chk('reopen from library',pg.evaluate("location.hash").startswith('#studio/graphic/'))
    pg.evaluate("location.hash='#brand'"); pg.wait_for_selector('.tonechips'); chk('Brand Kit v2 card + readability check','Readability' in pg.inner_text('.kitcheck') or 'readable' in pg.inner_text('.kitcheck'))
    b.close()
chk('no page errors',not errs); print(errs[:3]); sys.exit(0 if ok else 1)
