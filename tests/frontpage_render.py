# Renders every Frontpage style (15) at all four sizes with 3, 6 and 10 stories (short and long headlines, dark/light/brand/ink); saves PNGs and reports page errors, blank renders and layout warnings.
import os,re,sys,base64
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.dirname(HERE); OUT=os.environ.get('FP_OUT','/tmp/fp'); os.makedirs(OUT,exist_ok=True)
photo='data:image/jpeg;base64,'+base64.b64encode(open(os.path.join(HERE,'fixtures','small.jpg'),'rb').read()).decode()
SHORT=['Senate passes budget','Flood warning for river towns','Lions win regional final','New hospital wing opens','Fuel prices ease again','Students unveil solar classroom','Bridge closed this weekend','Traders back waste scheme','Library extends hours']
LONG=['Federal government announces new measures to cut fuel prices by 30 percent across all states within two months, officials say']+['Heavy rain expected across the southern states this weekend as the weather agency warns of flooding in low-lying areas and urges residents to move early']*9
CATS=['Politics','Weather','Sport','Health','Business','Education','Traffic','Local','Culture','Opinion']
NS=[int(x) for x in os.environ.get('FP_N','3,6,10').split(',')]; TONES=os.environ.get('FP_TONES','dark,light,brand,ink').split(',')
bad=[]; blank=[]; seen=0
with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    pg=b.new_page(); pg.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg.add_init_script('window.PP_SKIP_MARK=true;'); pg.add_init_script("window.PP_CLOUD_TEST={url:'',key:''}")
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('file://'+os.path.join(ROOT,'dist','Mediary.html')); pg.wait_for_selector('.nav')
    print('styles:',pg.evaluate("FRONTPAGE_STYLES.length"),'| ids ok:',pg.evaluate("FRONTPAGE_STYLES.every((s,i)=>s&&s.id===i)"))
    for case,heads in (('short',SHORT),('long',LONG)):
      for n in NS:
        for sz in ['portrait','story','square','landscape']:
          for st in range(20):
            for tone in (TONES if (case=='short' and n==6) else ['dark']):
              r=pg.evaluate("""async([st,tone,sz,n,heads,cats,photo])=>{const cv=document.createElement('canvas');
                const cfg={styleId:st,tone,sizeId:sz,dateISO:'2026-12-12',slots:Array.from({length:n},(_,i)=>({storyId:'s'+i,headline:heads[i%heads.length],category:cats[i%cats.length],photo:{src:i==4?null:photo,x:0,y:0,zoom:1},url:''}))};
                const brand=Brand.merge(DEFAULT_BRAND,{outletName:'Demo Gazette',handle:'@demogazette',mastheadText:'THE FRONTPAGE'});const w=await renderTo(cv,'frontpage',cfg,brand,0.4);
                const x=cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;let s=new Set();for(let i=0;i<x.length;i+=4*37)s.add((x[i]>>4)+','+(x[i+1]>>4)+','+(x[i+2]>>4));return {w,colors:s.size,png:cv.toDataURL('image/png')}}""",[st,tone,sz,n,heads,CATS,photo])
              seen+=1; open(f'{OUT}/{case}-{n}-{sz}-{st:02d}-{tone}.png','wb').write(base64.b64decode(r['png'].split(',')[1]))
              if r['colors']<6: blank.append(f'{case}/{n}/{sz}/{st}/{tone}')
              for w in r['w']:
                  if 'no photo' in w.lower(): continue
                  bad.append(f'{case}/{n}/{sz}/{st}: {w}')
    b.close()
print('renders:',seen); print('page errors:',errs[:5]); print('blank-looking renders:',blank); print('warnings:',len(bad))
for x in sorted(set(bad if os.environ.get('ALLW') else [w for w in bad if not w.startswith('long')]))[:40]: print(' ',x)
sys.exit(1 if errs or blank else 0)
