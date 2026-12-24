# Rebuilds the store images from the current build:  python3 play/make_assets.py  (needs Playwright). Sample content is invented.
import os,re,base64,shutil
from playwright.sync_api import sync_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT=os.path.join(ROOT,'play')
def url(p,m): return 'data:%s;base64,'%m+base64.b64encode(open(os.path.join(ROOT,p),'rb').read()).decode()
heads=['Students vote in new union executive','Faculty library to open on weekends','Campus team reaches state final','Health centre starts free screening week']
with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    pg=b.new_page(viewport={'width':360,'height':640},device_scale_factor=3,is_mobile=True,has_touch=True)
    pg.route(re.compile(r'fonts\.'),lambda r:r.abort()); pg.add_init_script("window.PP_CLOUD_TEST={url:'',key:''}")
    pg.goto('file://'+ROOT+'/dist/Mediary.html'); pg.wait_for_selector('.nav',state='attached')
    pg.evaluate("""async(h)=>{for(let i=0;i<h.length;i++){const s=Stories.blank();s.headline=h[i];s.summary='A short sample story used to show the newsroom.';s.category=['Campus','Education','Sport','Health'][i]||'Other';s.includeInPulse=true;s.status=['published','approved','pending','draft'][i];await Stories.save(s)}
      Brand.current.outletName='The Campus Gazette';Brand.current.mastheadText='CAMPUS GAZETTE';await Brand.save()}""",heads)
    pg.reload(); pg.wait_for_selector('.nav',state='attached')
    for i,h in enumerate(['dashboard','news','studio','pulse'],1):
        pg.evaluate("h=>{location.hash=h}",h); pg.wait_for_timeout(1500)
        if h=='pulse':
            pg.locator('.scard').nth(0).get_by_text('Set as lead').click()
            for k in (1,2,3): pg.locator('.scard').nth(k).get_by_text('+ Supporting').click()
            pg.wait_for_timeout(1200); pg.locator('.pv canvas').scroll_into_view_if_needed()
        pg.wait_for_timeout(500); pg.screenshot(path=f'{OUT}/screenshot-{i}-{h}.png')
    g=b.new_page(viewport={'width':1024,'height':500})
    g.set_content(f"""<body style="margin:0;width:1024px;height:500px;background:#060b1f;color:#fff;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center">
<img src="{url('src/assets/mediary-logo-reversed.svg','image/svg+xml')}" style="width:560px"><p style="font-size:30px;margin:36px 0 0;color:#c9d0ea">Your newsroom and graphics desk</p></body>""")
    g.wait_for_timeout(300); g.screenshot(path=f'{OUT}/feature-graphic-1024x500.png')
    b.close()
shutil.copy(os.path.join(ROOT,'src/assets/icon-512.png'),f'{OUT}/icon-512.png')
