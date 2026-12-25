"""Graphics layout check: the QR code must be drawn in every news-graphic style, must not touch the footer, and must stay inside the canvas.
Run:  python3 tests/graphics_qr.py   (needs dist/Mediary.html built, python playwright + Pillow)"""
import base64, io, os, re
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops
URL = 'file://' + os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'dist', 'Mediary.html'))
FOOTER_TOP = [1262, 1392, 1360, 1346, 1294, 1372]  # footer y per style (1024x1536 canvas)
SC = 0.5
JS = """async ([s,qr])=>{const b=JSON.parse(JSON.stringify(DEFAULT_BRAND));b.outletName='Test Outlet';b.tagline='Tagline';b.whatsapp='https://wa.me/234800';b.email='a@b.test';b.showQR=qr;
 const cv=document.createElement('canvas');await renderTo(cv,'individual',{styleId:s,label:'',dateISO:'2026-12-11',photo:{src:null},byline:'Ada',showByline:true,
 headline:'Plateau attacks: Tinubu orders investigation as death toll rises, communities mourn victims',
 summary:'President Bola Tinubu has directed security agencies to investigate the recent attacks on communities in Plateau State and arrest those responsible. The attacks left dozens dead.',url:'https://example.com/story/plateau'},b,%s);return cv.toDataURL('image/png')}""" % SC
def img(u): return Image.open(io.BytesIO(base64.b64decode(u.split(',')[1]))).convert('RGB')
fails = 0
with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox','--no-proxy-server'])
    ctx = br.new_context(); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    pg = ctx.new_page(); pg.add_init_script('window.PP_SKIP_MARK=true;'); pg.add_init_script("window.PP_CLOUD_TEST={url:'',key:''}"); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_selector('.nav')
    for s in range(6):
        a = img(pg.evaluate(JS, [s, True])); b = img(pg.evaluate(JS, [s, False]))
        box = ImageChops.difference(a, b).getbbox()
        ok = box is not None
        if ok:
            l, t, r, bt = [v / SC for v in box]
            ok = r <= 1024 and bt <= FOOTER_TOP[s] - 4 and (r - l) >= 90 and (bt - t) >= 90
            print(f'style {s}: QR area x{l:.0f}-{r:.0f} y{t:.0f}-{bt:.0f}  footer top {FOOTER_TOP[s]}  {"OK" if ok else "FAIL"}')
        else: print(f'style {s}: QR NOT DRAWN  FAIL')
        fails += (not ok)
    print('page errors:', errs)
    fails += bool(errs)
print('RESULT:', 'PASS' if not fails else f'{fails} FAIL'); raise SystemExit(1 if fails else 0)
