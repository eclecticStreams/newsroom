"""Meme Studio and the Mediary library (1.26.0): layouts, photo, captions, drag, undo, sizes, branding, PNG/JPEG files,
autosaved drafts, outlet templates, Owner Console library (create, publish, plan access, versions, categories) and a
second outlet using it. Run:  python3 tests/meme_e2e.py"""
import os, re, time, json, struct, base64, subprocess, urllib.request
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); URL = 'http://localhost:8767/Mediary.html'; SHOTS = os.environ.get('SHOTS')
web = subprocess.Popen(['python3', '-m', 'http.server', '8767', '-d', os.path.join(ROOT, 'dist')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
srv = subprocess.Popen(['node', os.path.join(HERE, 'mock-supabase.js')], stdout=subprocess.DEVNULL, env=dict(os.environ, MOCK_PLANS='1')); time.sleep(1.2)
def state(): return json.load(urllib.request.urlopen('http://localhost:54321/__state'))
def items(): return state().get('creative_items') or []
fails = []; errs = []
def check(ok, name):
    print(('PASS ' if ok else 'FAIL ') + name)
    if not ok: fails.append(name)
def newpage(br, w=1400, h=900):
    ctx = br.new_context(viewport={'width': w, 'height': h}, accept_downloads=True); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script("window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}")
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); return ctx, pg
def signup(pg, email, name, outlet):
    pg.goto(URL); pg.wait_for_selector('#gate'); pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill(name)
    pg.locator('input[type=email]').fill(email); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button', name='Create account').click()
    pg.locator('input[placeholder="e.g. The Daily Courier"]').fill(outlet); pg.get_by_role('button', name='Create outlet').click()
    pg.wait_for_function("!document.querySelector('#gate') && Org.current && Org.current.id!=='local' && !Sync.running")
def sync(pg): pg.wait_for_function('!Sync.running'); pg.evaluate('Sync.run()'); pg.wait_for_function("!Sync.running && Sync.state==='ok'", timeout=10000)
def modal(pg, button): pg.locator('.modal button', has_text=button).click()
def go(pg, h): pg.evaluate('h=>location.hash=h', '#' + h)
def photo(pg, click):
    with pg.expect_file_chooser() as fc: click()
    fc.value.set_files(PHOTO)
def size_of(data):
    if data[:8] == b'\x89PNG\r\n\x1a\n': return ('png',) + struct.unpack('>II', data[16:24])
    i = 2
    while i < len(data):
        marker = data[i + 1]; n = struct.unpack('>H', data[i + 2:i + 4])[0]
        if marker in (0xC0, 0xC2): h, w = struct.unpack('>HH', data[i + 5:i + 9]); return ('jpg', w, h)
        i += 2 + n
def grab(pg, label):
    with pg.expect_download() as d: pg.get_by_role('button', name=label).click()
    path = d.value.path(); return open(path, 'rb').read(), d.value.suggested_filename
def shot(pg, name, full=False):
    if SHOTS: pg.wait_for_timeout(700); pg.screenshot(path=os.path.join(SHOTS, name + '.png'), full_page=full)
PHOTO = '/tmp/meme-photo.png'
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
        ca, a = newpage(br); signup(a, 'ada@pp.test', 'Ada', 'Campus Voice')
        # a stand-in photograph, drawn here
        url = a.evaluate("()=>{const c=document.createElement('canvas');c.width=1600;c.height=1100;const x=c.getContext('2d');x.fillStyle='#2c7a7b';x.fillRect(0,0,1600,1100);x.fillStyle='#f6ad55';x.beginPath();x.arc(800,500,300,0,7);x.fill();x.fillStyle='#1a202c';x.fillRect(600,800,400,300);return c.toDataURL('image/png')}")
        open(PHOTO, 'wb').write(base64.b64decode(url.split(',')[1]))

        check(a.locator('[data-nav=meme]').count() == 1, 'Meme Studio is in the menu')
        go(a, 'meme'); a.wait_for_selector('[data-builtin]'); a.wait_for_function("[...document.querySelectorAll('[data-builtin] img')].every(i=>i.src)")
        check(a.locator('[data-builtin]').count() == 13, 'thirteen original layouts')
        shot(a, 'meme-gallery', True)
        check(a.evaluate("MEME_CATEGORIES.every(c=>MEME_BUILTINS.some(b=>b.category===c))"), 'every category has a layout')
        a.select_option('[aria-label=Category]', 'sports'); check(a.locator('[data-builtin]').count() == 1, 'the category filter narrows the layouts'); a.select_option('[aria-label=Category]', '')

        go(a, 'meme/start/top-bottom'); a.wait_for_selector('.meme-canvas')
        a.get_by_role('button', name='⬇ PNG').click(); a.wait_for_timeout(300)
        check(a.locator('text=Add a photo to every empty space').count() > 0, 'an empty photo space blocks the download')
        check(items() == [], 'just opening a layout saves no draft')
        photo(a, lambda: a.get_by_role('button', name='+ Photo').click())
        a.locator('[data-layer=text] .meme-layer-name').first.click(); a.fill('[data-memetext]', 'Deadline is in five minutes')
        a.wait_for_selector('text=Draft saved'); sync(a)
        d = [i for i in items() if i['type'] == 'project']
        check(len(d) == 1 and d[0]['record']['kind'] == 'meme' and '/draft/' in a.url, 'the meme saves itself as one draft')
        check('data:image' not in json.dumps(d[0]['record']), 'the photo is stored as a file, not inside the row')
        shot(a, 'meme-editor')
        data, name = grab(a, '⬇ PNG'); check(size_of(data) == ('png', 1080, 1080) and name.endswith('.png'), 'PNG download is 1080 by 1080')
        data, name = grab(a, '⬇ JPEG'); check(size_of(data) == ('jpg', 1080, 1080) and name.endswith('.jpg'), 'JPEG download is 1080 by 1080')
        check(len([e for e in state()['exportLog'] if e['kind'] == 'meme']) == 2, 'both downloads are counted against the plan')

        # drag the selected caption
        a.locator('[data-layer=text] .meme-layer-name').first.click(); box = a.locator('.meme-sel').bounding_box(); cx, cy = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        a.mouse.move(cx, cy); a.mouse.down(); a.mouse.move(cx, cy + 120, steps=6); a.mouse.up(); a.wait_for_timeout(200)
        check(a.locator('.meme-sel').bounding_box()['y'] > box['y'] + 80, 'a caption can be dragged')
        a.get_by_role('button', name='Undo').click(); a.wait_for_timeout(300)
        check(abs(a.locator('.meme-sel').bounding_box()['y'] - box['y']) < 3, 'undo puts it back')
        n = a.locator('[data-layer]').count(); a.get_by_role('button', name='+ Sticker').click(); a.get_by_role('button', name='+ Shape').click()
        check(a.locator('[data-layer]').count() == n + 2, 'stickers and shapes can be added')
        a.get_by_role('button', name='Delete').first.click(); a.get_by_role('button', name='Delete').first.click(); check(a.locator('[data-layer]').count() == n, 'and deleted')

        a.select_option('[aria-label="Canvas size"]', 'story'); a.wait_for_timeout(300)
        data, _ = grab(a, '⬇ PNG'); check(size_of(data) == ('png', 1080, 1920), 'story size downloads at 1080 by 1920')
        a.select_option('[aria-label="Canvas size"]', 'portrait'); a.select_option('[aria-label=Branding]', 'frame'); a.wait_for_timeout(400)
        px = a.evaluate("()=>{const c=document.querySelector('.meme-canvas'),d=c.getContext('2d').getImageData(2,c.height-2,1,1).data;return '#'+[d[0],d[1],d[2]].map(v=>v.toString(16).padStart(2,'0')).join('')}")
        check(px.lower() == a.evaluate('Brand.current.colors.primary').lower(), 'the complete frame uses the Brand Kit colour')
        shot(a, 'meme-framed')
        a.select_option('[aria-label=Branding]', 'custom'); a.fill('[aria-label="Your branding words"]', '@campusvoice')
        a.wait_for_timeout(1200); a.wait_for_selector('text=Draft saved'); durl = a.url; a.reload(); a.wait_for_selector('.meme-canvas')
        check(a.url == durl and a.input_value('[aria-label="Your branding words"]') == '@campusvoice' and a.input_value('[aria-label="Canvas size"]') == 'portrait', 'the draft reopens as it was left')

        a.get_by_role('button', name='Save as template').click(); a.fill('[aria-label="Template name"]', 'Deadline'); modal(a, 'Save'); a.wait_for_selector('text=Saved to Our templates'); sync(a)
        go(a, 'meme/saved'); a.wait_for_selector('.citem'); check(a.locator('.citem').count() == 1, 'the template is listed in Our templates')
        go(a, 'studio/saved'); a.wait_for_selector('.subtabs'); check(a.locator('.citem').count() == 0, 'meme templates do not appear in the Graphic Studio')
        go(a, 'studio/drafts'); a.wait_for_selector('.subtabs'); check(a.locator('.citem').count() == 0, 'meme drafts do not appear in the Graphic Studio')
        go(a, 'meme/saved'); a.wait_for_selector('.citem'); a.locator('.citem a', has_text='Edit design').click(); a.wait_for_selector('.meme-canvas')
        a.locator('[data-layer=text] .meme-layer-name').first.click(); a.fill('[data-memetext]', 'New wording'); a.get_by_role('button', name='Save template changes').click(); a.wait_for_selector('text=Saved as version 2')
        a.wait_for_selector('.citem button:has-text("Versions")'); check(True, 'editing a template keeps the earlier version')

        # ---------- Owner Console library ----------
        go(a, 'console/memes'); a.wait_for_selector('text=The library is empty')
        go(a, 'console/memes/new'); a.wait_for_selector('.meme-canvas'); photo(a, lambda: a.get_by_role('button', name='+ Photo').click())
        a.get_by_role('button', name='+ Top caption').click(); a.get_by_role('button', name='Save to library…').click(); modal(a, 'Save')
        check(a.locator('.modal .warnbox').is_visible(), 'a licence or source is required')
        a.fill('[aria-label=Title]', 'Library one'); a.select_option('.modal [aria-label=Category]', 'sports'); a.fill('[aria-label="Licence or source"]', 'Own artwork'); modal(a, 'Save')
        a.wait_for_selector('[data-libadm="Library one"]')
        check(len(items()) and state() is not None and a.locator('[data-libadm="Library one"]', has_text='Draft').count() == 1, 'it starts as a draft')
        cb, b = newpage(br, 390, 800); signup(b, 'ben@pp.test', 'Ben', 'Town Crier')
        go(b, 'meme'); b.wait_for_selector('[data-builtin]'); b.wait_for_timeout(600); check(b.locator('[data-lib]').count() == 0, 'other outlets do not see drafts')
        adm = a.locator('[data-libadm="Library one"]')
        adm.get_by_role('button', name='Publish').click(); a.wait_for_selector('[data-libadm="Library one"] button:has-text("Unpublish")')
        adm.get_by_role('button', name='Feature').click(); a.wait_for_selector('[data-libadm="Library one"] button:has-text("Unfeature")')
        shot(a, 'console-library', True)
        go(b, 'dashboard'); go(b, 'meme'); b.wait_for_selector('[data-lib]'); check(b.locator('[data-lib]', has_text='Featured').count() == 1, 'the published template reaches another outlet')
        shot(b, 'meme-gallery-phone')
        b.locator('[data-lib] a').click(); b.wait_for_selector('.meme-canvas'); b.wait_for_timeout(500)
        check(b.input_value('[aria-label=Branding]') == 'logo', 'it opens with that outlet\'s branding')
        shot(b, 'meme-editor-phone')
        check(b.evaluate("document.documentElement.scrollWidth <= innerWidth"), 'no sideways scrolling on a phone')
        data, _ = grab(b, '⬇ PNG'); check(size_of(data) == ('png', 1080, 1080), 'and downloads')
        go(a, 'dashboard'); go(a, 'console/memes'); a.wait_for_selector('[data-libadm]')
        check(adm.locator('button', has_text='Delete').count() == 0 and '1 use' in adm.inner_text(), 'a used template cannot be deleted, only archived')
        adm.get_by_role('button', name='Plan access').click(); a.locator('.modal label', has_text='Pro').locator('input').check(); modal(a, 'Save'); a.wait_for_selector('[data-libadm] :text("Plans: Pro")')
        go(b, 'dashboard'); go(b, 'meme'); b.wait_for_selector('[data-lib] :text("Higher plan")'); b.locator('[data-lib] a').click(); b.wait_for_selector('.upsell')
        check(True, 'plan access locks it for a Free outlet'); modal(b, 'Not now')
        adm.locator('a', has_text='Edit design').click(); a.wait_for_selector('.meme-canvas'); a.get_by_role('button', name='+ Bottom caption').click(); a.get_by_role('button', name='Save to library…').click(); modal(a, 'Save')
        a.wait_for_selector('[data-libadm] :text("version 2")'); check(True, 'changing the design makes version 2')
        a.locator('[data-cats] summary').click(); a.fill('[aria-label="Category name Sports"]', 'Football'); a.locator('[aria-label="Category name Sports"] + button').click(); a.wait_for_selector('[data-libadm] :text("Football")')
        a.locator('[data-cats] summary').click(); a.locator('[aria-label="Category name Football"] ~ button', has_text='Hide').click(); a.wait_for_selector('text=Category hidden')
        go(b, 'dashboard'); go(b, 'meme'); b.wait_for_selector('[data-builtin]'); b.wait_for_function("!document.querySelector('[data-lib]') && !document.querySelector('[data-builtin=them-us]')")
        check(True, 'hiding a category hides its templates and layouts')
        go(a, 'dashboard'); go(a, 'console/memes'); a.wait_for_selector('[data-libadm]'); adm.get_by_role('button', name='Archive').click(); a.wait_for_selector('[data-libadm] :text("Archived")'); check(True, 'archive works')
        check(not errs, 'no page errors ' + str(errs[:3]))
        br.close()
finally:
    web.terminate(); srv.terminate()
print('FAILS', fails)
