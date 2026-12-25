"""Brand Kit 1.23.0: watermark, QR colour and destination, logo/icon choice, per-design overrides, settings UI.
Run:  python3 tests/brandkit_app.py   (needs dist/Mediary.html built, python playwright)"""
import os, re
from playwright.sync_api import sync_playwright
URL = 'file://' + os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'dist', 'Mediary.html'))
JS = """async ()=>{
 const base=JSON.parse(JSON.stringify(DEFAULT_BRAND));base.outletName='Test Outlet';base.qrDefault='https://example.com/a';
 const ph={src:null,zoom:1,x:0,y:0},cfg={templateId:(typeof STUDIO.templates!=='undefined'?STUDIO.templates:STUDIO_TEMPLATES)[0].id,sizeId:'portrait',headline:'Headline',dateISO:'2026-12-11',photo:ph,qr:true,showHandle:true};
 const square=c=>{const v=document.createElement('canvas');v.width=v.height=64;const x=v.getContext('2d');x.fillStyle=c;x.fillRect(0,0,64,64);return v.toDataURL()};
 const run=async(over,c)=>{const cv=document.createElement('canvas');const p=await prepare('studio',c||cfg,Brand.merge(base,over||{}));const w=drawPrepared(cv,p,0.35);return {url:cv.toDataURL(),warn:w,b:p.b,logo:p.logoImg&&p.logoImg.src,wm:p.wmImg&&p.wmImg.src}};
 const r={},plain=await run();
 r['watermark off changes nothing']=(await run({watermark:{on:false,source:'text',text:'X'}})).url===plain.url;
 r['text watermark is drawn']=(await run({watermark:{on:true,source:'text',text:'COPYRIGHT'}})).url!==plain.url;
 const icon=square('#00ff00'),logo=square('#ff0000');
 const wi=await run({brandIcon:icon,watermark:{on:true,source:'icon',position:'center',opacity:1,size:20}});
 r['icon watermark uses the icon']=wi.wm===icon&&wi.url!==plain.url;
 r['missing icon warns']=(await run({watermark:{on:true,source:'icon'}})).warn.some(w=>/No square logo/.test(w));
 r['QR colour changes the code']=(await run({qrStyle:{color:'#5b10c0'}})).url!==plain.url;
 const pale=await run({qrStyle:{color:'#ffee88'}});
 r['pale QR colour falls back to black']=pale.url===plain.url&&pale.warn.some(w=>/too light/.test(w));
 r['QR can open a profile link']=(await run({qrMode:'x',socials:{x:'https://x.com/test'}})).b.qrDefault==='https://x.com/test';
 r['empty profile keeps the default']=(await run({qrMode:'youtube'})).b.qrDefault==='https://example.com/a';
 r['design can choose the icon as logo']=(await run({logoPrimary:logo,brandIcon:icon},Object.assign({},cfg,{brandOv:{logoChoice:'icon'}}))).logo===icon;
 const keep=JSON.stringify(Brand.current);
 const ov=await run({},Object.assign({},cfg,{brandOv:{handle:'@campus',colors:{primary:'#008844'},watermark:{on:true}}}));
 r['design override applies']=ov.b.handle==='@campus'&&ov.b.colors.primary==='#008844'&&ov.b.colors.secondary===base.colors.secondary&&ov.url!==plain.url;
 r['permanent kit untouched']=JSON.stringify(Brand.current)===keep;
 return r}"""
fails = []
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
    ctx = br.new_context(viewport={'width': 1360, 'height': 900}); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    pg = ctx.new_page(); pg.add_init_script('window.PP_SKIP_MARK=true;'); pg.add_init_script("window.PP_CLOUD_TEST={url:'',key:''}"); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    def check(name, ok):
        print(('OK   ' if ok else 'FAIL ') + name)
        if not ok: fails.append(name)
    pg.goto(URL); pg.wait_for_selector('.nav')
    for k, v in pg.evaluate(JS).items(): check(k, v)
    shots = os.environ.get('SHOTS')
    pg.goto(URL + '#brand'); pg.wait_for_selector('[data-k="watermark.on"]')
    pg.check('[data-k="watermark.on"]'); pg.select_option('[data-k="watermark.source"]', 'text'); pg.fill('[data-k="watermark.text"]', 'TEST OUTLET')
    pg.fill('[data-k="handles.x"]', '@testoutlet'); pg.wait_for_timeout(1200)
    pg.reload(); pg.wait_for_selector('[data-k="watermark.on"]')
    check('settings survive a reload', pg.is_checked('[data-k="watermark.on"]') and pg.input_value('[data-k="handles.x"]') == '@testoutlet')
    pg.wait_for_timeout(1500)
    if shots: pg.screenshot(path=shots + '/brand.png', full_page=True)
    pg.goto(URL + '#studio/new/quote-classic-dark'); pg.wait_for_selector('.editor canvas')
    pg.wait_for_selector('[data-brandov]')
    pg.click('[data-brandov] summary'); pg.select_option('[data-brandov] select[aria-label="Use a saved handle"]', '@testoutlet')
    pg.select_option('[data-brandov] select[aria-label="Watermark"]', 'off'); pg.wait_for_timeout(800)
    check('design panel sets the handle', pg.input_value('[data-brandov] input[aria-label="Handle shown"]') == '@testoutlet')
    if shots: pg.locator('[data-brandov]').screenshot(path=shots + '/studio.png')
    pg.locator('[data-f]').first.fill('Saved with its own branding'); pg.locator('button', has_text='Save to Library').click(); pg.wait_for_timeout(1500)
    saved = pg.evaluate("Graphics.list.filter(g=>g.kind==='studio').map(g=>({ov:g.cfg.brandOv,h:g.brand.handle,on:g.brand.watermark.on}))")
    check('override saved with the design, not in the kit', bool(saved) and saved[0]['ov']['handle'] == '@testoutlet' and saved[0]['ov']['watermark']['on'] is False and saved[0]['h'] == '' and saved[0]['on'] is True)
    # copy from another outlet (outlet list and server read are stand-ins: this checks what is copied, not the server)
    pg.goto(URL + '#dashboard'); pg.wait_for_timeout(500)
    pg.evaluate("""()=>{Org.list=[{id:'a',name:'Mine'},{id:'b',name:'Campus Voice'}];Org.current=Org.list[0];Sync.ready=()=>true;Sync.schedule=()=>{};
      window.asked='';Rest.get=async(t,q)=>{if(t==='settings')window.asked=t+'?'+q;return [{value:{outletName:'Campus Voice',email:'b@b.test',handles:{x:'@campus'},colors:{primary:'#008844'},watermark:{on:true}}}]};
      Brand.current.outletName='Mine';Brand.current.email='a@a.test';location.hash='#brand'}""")
    pg.locator('button', has_text='Copy look').click()
    pg.locator('.modal button, dialog button, [role=dialog] button').filter(has_text='Copy look').click(); pg.wait_for_timeout(800)
    got = pg.evaluate("({c:Brand.current.colors.primary,on:Brand.current.watermark.on,n:Brand.current.outletName,e:Brand.current.email,h:Brand.current.handles.x,q:window.asked})")
    check('copy takes the look only', got['c'] == '#008844' and got['on'] is True and got['n'] == 'Mine' and got['e'] == 'a@a.test' and got['h'] != '@campus' and 'org_id=eq.b' in got['q'])
    check('no page errors ' + str(errs), not errs)
print('RESULT:', 'PASS' if not fails else f'{len(fails)} FAIL'); raise SystemExit(1 if fails else 0)
