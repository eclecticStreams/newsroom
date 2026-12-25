# Renders every Graphic Studio template (layout x tone) at all four sizes with short / long / no-photo content; saves PNGs and reports page errors and layout warnings.
import os,re,sys,base64
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE); OUT=os.environ.get('STUDIO_OUT','/tmp/studio'); os.makedirs(OUT,exist_ok=True)
photo='data:image/jpeg;base64,'+base64.b64encode(open(os.path.join(HERE,'fixtures','small.jpg'),'rb').read()).decode()
CASES={
 'short':dict(headline='Senate passes budget',summary='Lawmakers approved the 2027 budget on Friday.',photo=True,quote='Short and sharp.',person='Ada Obi',role='Mayor',dates='1950 – 2026',wh='Sat 20 Dec · 10 AM',cta='Register now',co='info@example.com · 0800 000 0000',ta='Lagos Lions',tb='Abuja United',sa='2',sb='1',st='FULL TIME',ve='National Stadium',fg='₦1,450',fl='Dollar rate',ch='+2.4%',rows='Lagos Lions | 28 | 61\nAbuja United | 28 | 58\nKano Pillars | 28 | 52'),
 'long':dict(headline='Federal government announces new measures to cut fuel prices by 30 percent across all states within two months, officials say',summary='The minister told reporters in Abuja on Friday that the plan will cost ₦2.5 billion and begin next month. Transport unions welcomed the move but asked for details. Economists warned that the subsidy could widen the deficit if oil prices rise again this year.',photo=True,quote='We have waited long enough for clean water and reliable power in every community across this state, and we will not rest until the work is finished, no matter how long it takes or how hard the road becomes.',person='Dr. Amina Bello-Okonkwo of the Federal Ministry',role='Honourable Commissioner for Infrastructure, Housing and Urban Development',dates='1952 – 2026',wh='Saturday 20 December 2026 at 10:00 AM West Africa Time',cta='Register for the free community event today',co='info@demogazettemedia.example.com · +234 800 000 0000 · www.demogazettemedia.example.com',ta='Federal Capital Territory Football Club Abuja',tb='Lagos Metropolitan Sporting Union',sa='12',sb='10',st='AFTER EXTRA TIME AND PENALTIES',ve='The Moshood Abiola National Stadium, Abuja, Nigeria',fg='₦1,450,000,000',fl='Total value of the contract awarded this week',ch='-12.45%',rows='Federal Capital Territory | 28 | 61\nLagos Metropolitan Sporting Union | 28 | 58\nKano | 28 | 52\nRivers | 28 | 49\nEnugu | 28 | 45\nPlateau | 28 | 40\nAbia | 28 | 38\nImo | 28 | 30'),
 'nophoto':dict(headline='Heavy rain expected across the south this weekend',summary='The weather agency says flooding is possible in low-lying areas.',photo=False,quote='We will fix the roads before the rains.',person='Chidi Eze',role='Governor',dates='1960 – 2026',wh='',cta='',co='',ta='Eze',tb='Lawal',sa='52%',sb='48%',st='PASSED',ve='',fg='33%',fl='Inflation',ch='-0.8%',rows='')}
ONLY=os.environ.get('ONLY_CASES'); 
bad=[]; blank=[]
with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    pg=b.new_page(); pg.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg.add_init_script('window.PP_SKIP_MARK=true;'); pg.add_init_script("window.PP_CLOUD_TEST={url:'',key:''}")
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('file://'+os.path.join(ROOT,'dist','Mediary.html')); pg.wait_for_selector('.nav')
    n=pg.evaluate("STUDIO.templates.length"); print('studio templates:',n,'| layouts:',pg.evaluate("Object.keys(STUDIO.layouts).length"),'| sizes:',pg.evaluate("STUDIO_SIZE_LIST.length"))
    ids=pg.evaluate("STUDIO.templates.map(t=>t.id)")
    for cn,c in CASES.items():
      for sz in ['portrait','story','square','landscape']:
        for tid in ids:
            r=pg.evaluate("""async([tid,sz,c,photo])=>{const cv=document.createElement('canvas');const cfg={templateId:tid,sizeId:sz,headline:c.headline,summary:c.summary,quote:c.quote,person:c.person,role:c.role,dates:c.dates,when:c.wh,cta:c.cta,contact:c.co,teamA:c.ta,teamB:c.tb,scoreA:c.sa,scoreB:c.sb,status:c.st,venue:c.ve,figure:c.fg,figureLabel:c.fl,change:c.ch,rows:c.rows,label:'BREAKING NEWS',dateISO:'2026-12-12',byline:'Ada Okafor',showByline:true,url:'https://news.example/o/story/x',photo:c.photo?{src:photo,x:0,y:0,zoom:1}:{src:null,x:0,y:0,zoom:1}};
              const brand=Brand.merge(DEFAULT_BRAND,{outletName:'Demo Gazette',handle:'@demogazette',showQR:true});const w=await renderTo(cv,'studio',cfg,brand,0.4);
              const x=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;let s=new Set();for(let i=0;i<x.length;i+=4*37)s.add((x[i]>>4)+','+(x[i+1]>>4)+','+(x[i+2]>>4));return {w,colors:s.size,png:cv.toDataURL('image/png'),dim:[cv.width,cv.height]}}""",[tid,sz,c,photo])
            if cn=='long' or tid.endswith('-dark') and cn!='x': open(f'{OUT}/{cn}-{sz}-{tid}.png','wb').write(base64.b64decode(r['png'].split(',')[1]))
            if r['colors']<6: blank.append(f'{cn}/{sz}/{tid}')
            for w in r['w']:
                if 'No photo' in w and (cn=='nophoto'): continue
                bad.append(f'{cn}/{sz}/{tid}: {w}')
    b.close()
print('page errors:',errs[:5]); print('blank-looking renders:',blank); print('warnings:',len(bad))
for x in sorted(set(bad)) if os.environ.get('ALLW') else sorted(set(b for b in bad if not b.startswith('long')))[:40]: print(' ',x)
sys.exit(1 if errs or blank else 0)
