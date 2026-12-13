# Renders every Graphic Studio template (layout x tone) at all four sizes with short / long / no-photo content; saves PNGs and reports page errors and layout warnings.
import os,re,sys,base64
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE); OUT=os.environ.get('STUDIO_OUT','/tmp/studio'); os.makedirs(OUT,exist_ok=True)
photo='data:image/jpeg;base64,'+base64.b64encode(open(os.path.join(HERE,'fixtures','small.jpg'),'rb').read()).decode()
CASES={
 'short':dict(headline='Senate passes budget',summary='Lawmakers approved the 2027 budget on Friday.',photo=True),
 'long':dict(headline='Federal government announces new measures to cut fuel prices by 30 percent across all states within two months, officials say',summary='The minister told reporters in Abuja on Friday that the plan will cost ₦2.5 billion and begin next month. Transport unions welcomed the move but asked for details. Economists warned that the subsidy could widen the deficit if oil prices rise again this year.',photo=True),
 'nophoto':dict(headline='Heavy rain expected across the south this weekend',summary='The weather agency says flooding is possible in low-lying areas.',photo=False)}
ONLY=os.environ.get('ONLY_CASES'); 
bad=[]; blank=[]
with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    pg=b.new_page(); pg.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg.add_init_script("window.PP_CLOUD_TEST={url:'',key:''}")
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('file://'+os.path.join(ROOT,'dist','Mediary.html')); pg.wait_for_selector('.nav')
    n=pg.evaluate("STUDIO.templates.length"); print('studio templates:',n,'| layouts:',pg.evaluate("Object.keys(STUDIO.layouts).length"),'| sizes:',pg.evaluate("STUDIO_SIZE_LIST.length"))
    ids=pg.evaluate("STUDIO.templates.map(t=>t.id)")
    for cn,c in CASES.items():
      for sz in ['portrait','story','square','landscape']:
        for tid in ids:
            r=pg.evaluate("""async([tid,sz,c,photo])=>{const cv=document.createElement('canvas');const cfg={templateId:tid,sizeId:sz,headline:c.headline,summary:c.summary,label:'BREAKING NEWS',dateISO:'2026-12-12',byline:'Ada Okafor',showByline:true,url:'https://news.example/o/story/x',photo:c.photo?{src:photo,x:0,y:0,zoom:1}:{src:null,x:0,y:0,zoom:1}};
              const brand=Brand.merge(DEFAULT_BRAND,{outletName:'PulsePoint Media',handle:'@pulsepoint',showQR:true});const w=await renderTo(cv,'studio',cfg,brand,0.4);
              const x=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;let s=new Set();for(let i=0;i<x.length;i+=4*37)s.add((x[i]>>4)+','+(x[i+1]>>4)+','+(x[i+2]>>4));return {w,colors:s.size,png:cv.toDataURL('image/png'),dim:[cv.width,cv.height]}}""",[tid,sz,c,photo])
            if cn=='long' or tid.endswith('-dark') and cn!='x': open(f'{OUT}/{cn}-{sz}-{tid}.png','wb').write(base64.b64decode(r['png'].split(',')[1]))
            if r['colors']<6: blank.append(f'{cn}/{sz}/{tid}')
            for w in r['w']:
                if 'No photo' in w and (cn=='nophoto'): continue
                bad.append(f'{cn}/{sz}/{tid}: {w}')
    b.close()
print('page errors:',errs[:5]); print('blank-looking renders:',blank); print('warnings:',len(bad))
for x in sorted(set(bad))[:40]: print(' ',x)
sys.exit(1 if errs or blank else 0)
