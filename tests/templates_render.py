# Renders every news-graphic style (0-9) and every Frontpage style (0-9) with short / long / no-photo content and brand variants; saves PNGs and reports layout warnings.
import os,re,sys,base64,json
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE); OUT=os.environ.get('TPL_OUT','/tmp/tpl'); os.makedirs(OUT,exist_ok=True)
photo='data:image/jpeg;base64,'+base64.b64encode(open(os.path.join(HERE,'fixtures','small.jpg'),'rb').read()).decode()
CASES={
 'short':dict(headline='Senate passes budget',summary='Lawmakers approved the 2027 budget on Friday after a long debate.',photo=True),
 'long':dict(headline='Federal government announces new measures to cut fuel prices by 30 percent across all states within two months, officials say',summary='The minister told reporters in Abuja on Friday that the plan will cost ₦2.5 billion and begin next month. Transport unions welcomed the move but asked for details. Economists warned that the subsidy could widen the deficit if oil prices rise again this year.',photo=True),
 'nophoto':dict(headline='Heavy rain expected across the south this weekend',summary='The weather agency says flooding is possible in low-lying areas.',photo=False)}
BRANDS={'default':{}, 'yellow':{'colors':{'primary':'#ffd400','secondary':'#0a1330','accent':'#ffffff','background':'#050a1e'},'outletName':'Lagos Courier','showFooter':True,'whatsapp':'+234 801 234 5678','email':'desk@courier.test'}}
bad=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--no-proxy-server'])
    pg=b.new_page(); pg.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg.add_init_script('window.PP_SKIP_MARK=true;'); pg.add_init_script("window.PP_CLOUD_TEST={url:'',key:''}")
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('file://'+os.path.join(ROOT,'dist','Mediary.html')); pg.wait_for_selector('.nav')
    n=pg.evaluate("STYLES.length"); print('news styles:',n,'| pulse styles:',pg.evaluate("PULSE_STYLES.length"),'| templates:',pg.evaluate("Object.keys(TEMPLATES.individual).length"))
    for bn,bo in BRANDS.items():
      for cn,c in CASES.items():
        for sid in range(n):
            r=pg.evaluate("""async([sid,c,bo,photo])=>{const cv=document.createElement('canvas');const cfg={styleId:sid,headline:c.headline,summary:c.summary,label:'',dateISO:'2026-12-12',byline:'Ada Okafor',showByline:true,url:'https://news.example/o/story/x',photo:c.photo?{src:photo,x:0,y:0,zoom:1}:null};
              const brand=Brand.merge(DEFAULT_BRAND,Object.assign({outletName:'Demo Gazette',showQR:true},bo));const w=await renderTo(cv,'individual',cfg,brand,0.5);return {w,png:cv.toDataURL('image/png')}}""",[sid,c,bo,photo])
            open(f'{OUT}/{bn}-{cn}-{sid}.png','wb').write(base64.b64decode(r['png'].split(',')[1]))
            for w in r['w']:
                if 'No photo' in w and cn=='nophoto': continue
                bad.append(f'{bn}/{cn}/style {sid}: {w}')
    b.close()
print('page errors:',errs); print('warnings:',len(bad)); [print(' ',x) for x in bad]
bad2=[]

# ---- Frontpage bulletin
PS=lambda h,ph=True:{'headline':h,'photo':({'src':photo,'x':0,'y':0,'zoom':1} if ph else None)}
PCASES={
 'full':[PS('Senate passes 2027 budget after long debate'),PS('Fuel price falls by 12 percent in Lagos'),PS('Super Eagles name squad for Ghana friendly'),PS('Heavy rain expected across the south this weekend')],
 'long':[PS('Federal government announces new measures to cut fuel prices by 30 percent across all states within two months, officials say'),PS('Transport unions welcome the move but ask for full details of the plan before the new year begins in January'),PS('Economists warn that the subsidy could widen the deficit if oil prices rise again this year and demand rises'),PS('Weather agency says flooding is possible in low-lying areas of the south and the coast this weekend and beyond')],
 'partial':[PS('Senate passes 2027 budget after long debate'),PS('Fuel price falls by 12 percent in Lagos')],
 'leadonly':[PS('Senate passes 2027 budget after long debate')],
 'nophoto':[PS('Senate passes 2027 budget',False),PS('Fuel price falls in Lagos',False),PS('Super Eagles name squad',False),PS('Heavy rain expected this weekend',False)],
 'nolead':[None,PS('Fuel price falls by 12 percent in Lagos'),PS('Super Eagles name squad for Ghana friendly')]}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--no-proxy-server'])
    pg=b.new_page(); pg.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg.add_init_script('window.PP_SKIP_MARK=true;'); pg.add_init_script("window.PP_CLOUD_TEST={url:'',key:''}")
    errs2=[]; pg.on('pageerror',lambda e:errs2.append(str(e)))
    pg.goto('file://'+os.path.join(ROOT,'dist','Mediary.html')); pg.wait_for_selector('.nav')
    pn=pg.evaluate("Object.keys(TEMPLATES.pulse).length"); print('pulse templates:',pn)
    for bn,bo in BRANDS.items():
      for cn,slots in PCASES.items():
        for sid in range(pn):
            r=pg.evaluate("""async([sid,slots,bo])=>{const cv=document.createElement('canvas');const cfg={styleId:sid,dateISO:'2026-12-12',slots:slots};
              const brand=Brand.merge(DEFAULT_BRAND,Object.assign({outletName:'Demo Gazette'},bo));const w=await renderTo(cv,'pulse',cfg,brand,0.45);return {w,png:cv.toDataURL('image/png')}}""",[sid,slots,bo])
            open(f'{OUT}/p-{bn}-{cn}-{sid}.png','wb').write(base64.b64decode(r['png'].split(',')[1]))
            for w in r['w']:
                if cn in('nophoto','nolead') and ('no photo' in w or 'lead story' in w.lower()): continue
                bad2.append(f'pulse {bn}/{cn}/style {sid}: {w}')
    b.close()
print('pulse page errors:',errs2); print('pulse warnings:',len(bad2)); [print(' ',x) for x in bad2]
sys.exit(1 if errs or errs2 else 0)
