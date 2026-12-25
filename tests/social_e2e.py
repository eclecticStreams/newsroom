"""Social Post Studio (1.27.0): screenshots to slides, faithful mode (trim, cover, extra parts), recreate mode with real
on-device text reading, safeguards, PNG and ZIP downloads, drafts that stay on the device, saved frames.
Run:  python3 tests/social_e2e.py"""
import os, re, io, time, json, struct, base64, zipfile, subprocess, urllib.request
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); URL = 'http://localhost:8767/app.html'; SHOTS = os.environ.get('SHOTS')
web = subprocess.Popen(['python3', '-m', 'http.server', '8767', '-d', os.path.join(ROOT, 'public')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
srv = subprocess.Popen(['node', os.path.join(HERE, 'mock-supabase.js')], stdout=subprocess.DEVNULL, env=dict(os.environ, MOCK_PLANS='1')); time.sleep(1.2)
def state(): return json.load(urllib.request.urlopen('http://localhost:54321/__state'))
fails = []; errs = []; outside = []
def check(ok, name):
    print(('PASS ' if ok else 'FAIL ') + name)
    if not ok: fails.append(name)
def newpage(br, w=1400, h=900):
    ctx = br.new_context(viewport={'width': w, 'height': h}, accept_downloads=True); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    ctx.route(re.compile(r'^https?://(?!localhost)'), lambda r: (outside.append(r.request.url) if 'fonts.g' not in r.request.url else None, r.abort()))
    ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script("window.PP_CLOUD_TEST={url:'http://localhost:54321',key:'sb_publishable_test'}")
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); return ctx, pg
def signup(pg):
    pg.goto(URL); pg.wait_for_selector('#gate'); pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill('Ada')
    pg.locator('input[type=email]').fill('ada@pp.test'); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button', name='Create account').click()
    pg.locator('input[placeholder="e.g. The Daily Courier"]').fill('Campus Voice'); pg.get_by_role('button', name='Create outlet').click()
    pg.wait_for_function("!document.querySelector('#gate') && Org.current && Org.current.id!=='local' && !Sync.running")
def go(pg, h): pg.evaluate('h=>location.hash=h', '#' + h)
def choose(pg, click, files):
    with pg.expect_file_chooser() as fc: click()
    fc.value.set_files(files)
def png_size(data): return struct.unpack('>II', data[16:24])
def grab(pg, label):
    with pg.expect_download() as d: pg.get_by_role('button', name=label).click()
    return open(d.value.path(), 'rb').read(), d.value.suggested_filename
def shot(pg, name, full=False):
    if SHOTS: pg.wait_for_timeout(900); pg.screenshot(path=os.path.join(SHOTS, name + '.png'), full_page=full)
def pixel(pg, fx, fy): return pg.evaluate("([fx,fy])=>{const c=document.querySelector('.social-source'),d=c.getContext('2d').getImageData(c.width*fx|0,c.height*fy|0,1,1).data;return d[0]+d[1]+d[2]}", [fx, fy])
MAKE = """(lines)=>{const c=document.createElement('canvas');c.width=1000;c.height=640;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,1000,640);x.fillStyle='#111';
x.font='bold 44px Arial';x.fillText('Sample Person',60,90);x.font='34px Arial';x.fillStyle='#666';x.fillText('@sampleperson',60,140);x.fillStyle='#111';x.font='46px Arial';lines.forEach((l,i)=>x.fillText(l,60,280+i*70));return c.toDataURL('image/png')}"""
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
        ca, a = newpage(br); signup(a)
        files = []
        for i, lines in enumerate([['The library will stay open', 'until midnight during exams.'], ['Thank you for this news.']]):
            path = f'/tmp/social-shot{i}.png'; open(path, 'wb').write(base64.b64decode(a.evaluate(MAKE, lines).split(',')[1])); files.append(path)
        check(a.locator('[data-nav=social]').count() == 1, 'Social Posts is in the menu')
        go(a, 'social'); a.wait_for_selector('text=No drafts yet'); choose(a, lambda: a.get_by_role('button', name='Choose screenshots').click(), files)
        a.wait_for_selector('.social-canvas'); a.wait_for_selector('.social-source')
        check(a.get_by_role('button', name='Slide 2').count() == 1, 'two screenshots make two slides')
        a.get_by_role('button', name='⬇ This slide').click(); a.wait_for_selector('text=Add the credit first'); check(True, 'nothing downloads without a credit')
        a.fill('[aria-label="Credit (required)"]', '@sampleperson on X'); a.fill('[aria-label="Headline (optional)"]', 'Library hours')
        data, name = grab(a, '⬇ This slide'); check(png_size(data) == (1080, 1350) and name.endswith('-1.png'), 'a slide downloads at 1080 by 1350')

        # faithful: cover a detail, trim, add a part
        a.wait_for_timeout(500); before = pixel(a, 0.5, 0.2)
        a.get_by_role('button', name='Hide details').click(); a.wait_for_timeout(300); box = a.locator('.social-source').bounding_box()
        a.mouse.move(box['x'] + box['width'] * 0.03, box['y'] + box['height'] * 0.05); a.mouse.down(); a.mouse.move(box['x'] + box['width'] * 0.97, box['y'] + box['height'] * 0.26, steps=5); a.mouse.up(); a.wait_for_timeout(500)
        check(before > 600 and pixel(a, 0.8, 0.15) < 100, 'dragging on the screenshot covers that area')
        shot(a, 'social-faithful')
        a.get_by_role('button', name='Undo last cover').click(); a.wait_for_timeout(500); check(pixel(a, 0.8, 0.15) > 600, 'the cover can be removed')
        a.get_by_role('button', name='Add another part of this').click(); a.wait_for_selector('[data-piece="1"]'); check(a.locator('[data-piece]').count() == 2, 'a second part of the same screenshot can be added')
        a.get_by_role('button', name='Remove part').last.click()
        data, name = grab(a, '⬇ All slides'); z = zipfile.ZipFile(io.BytesIO(data))
        check(name.endswith('.zip') and z.testzip() is None and len(z.namelist()) == 2 and all(png_size(z.read(n)) == (1080, 1350) for n in z.namelist()), 'all slides download as one sound ZIP')
        check(len([e for e in state()['exportLog'] if e['kind'] == 'social']) == 3, 'each slide counts against the plan')

        # recreate
        a.get_by_role('button', name='Slide 2').click(); a.get_by_role('button', name='Recreate').click(); a.wait_for_selector('[data-read="0"]')
        check(a.input_value('[aria-label="Words"]') == '' and a.input_value('[aria-label="Name"]') == '' and a.input_value('[aria-label="Likes"]') == '', 'every field starts empty')
        a.get_by_role('button', name='⬇ This slide').click(); a.wait_for_selector('text=Type or read the words'); check(True, 'an empty recreation cannot be downloaded')
        a.click('[data-read="0"]'); a.wait_for_function("/Thank you/.test(document.querySelector('[aria-label=Words]').value)", timeout=90000)
        check(not outside, 'text was read on the device with no outside requests ' + str(outside[:2]))
        a.fill('[aria-label="Words"]', 'Thank you for this news.'); a.fill('[aria-label="Name"]', 'Sample Person'); a.fill('[aria-label="Handle"]', '@sampleperson')
        a.get_by_role('button', name='⬇ This slide').click(); a.wait_for_selector('text=tick the box'); check(True, 'it must be checked against the screenshot first')
        a.check('[data-checked]'); a.fill('[aria-label="Name"]', 'Sample Person '); check(not a.is_checked('[data-checked]'), 'any edit clears the tick')
        a.get_by_role('button', name='+ Add a reply or comment').click(); a.fill('[aria-label="Reply 1 Words"]', 'When does it start?'); a.check('[data-checked]')
        check(a.evaluate("SOCIAL_NOTICE").startswith('Recreated'), 'recreated slides carry the label')
        shot(a, 'social-recreate')
        data, _ = grab(a, '⬇ This slide'); check(png_size(data) == (1080, 1350), 'the recreated slide downloads')
        if SHOTS: open(os.path.join(SHOTS, 'slide-recreate.png'), 'wb').write(data)
        a.fill('[aria-label="Words"]', 'word ' * 900); a.wait_for_selector('[data-problem]:visible'); check('too much text' in a.inner_text('[data-problem]'), 'too much text is reported')
        a.fill('[aria-label="Words"]', 'Thank you for this news.')
        a.check('text=QR code'); a.fill('[aria-label="QR link"]', 'https://example.com/post/1'); a.select_option('[aria-label="Size"]', 'story'); a.select_option('[aria-label="Background"]', 'brand')
        a.get_by_role('button', name='Slide 1').click(); data, _ = grab(a, '⬇ This slide'); check(png_size(data) == (1080, 1920), 'story size works')
        if SHOTS: open(os.path.join(SHOTS, 'slide-faithful.png'), 'wb').write(data)
        a.get_by_role('button', name='Move slide later').click(); a.get_by_role('button', name='Move slide earlier').click()

        a.get_by_role('button', name='Save this frame for the team').click(); a.fill('[aria-label="Template name"]', 'Story frame'); a.locator('.modal button', has_text='Save').click(); a.wait_for_selector('text=Frame saved')
        a.wait_for_selector('text=Draft saved on this device'); a.wait_for_function('!Sync.running'); a.evaluate('Sync.run()'); a.wait_for_function("!Sync.running && Sync.state==='ok'")
        items = state().get('creative_items') or []
        check(len(items) == 1 and items[0]['type'] == 'template' and 'data:' not in json.dumps(items[0]) and '@sampleperson' not in json.dumps(items[0]), 'only the frame is shared, never screenshots or the post')
        durl = a.url; a.reload(); a.wait_for_selector('.social-canvas')
        check(a.url == durl and a.input_value('[aria-label="Credit (required)"]') == '@sampleperson on X', 'the draft reopens after a reload')
        go(a, 'studio/saved'); a.wait_for_selector('.subtabs'); check(a.locator('.citem').count() == 0, 'frames do not appear in the Graphic Studio')
        go(a, 'social'); a.wait_for_selector('[data-social]'); a.select_option('[aria-label="Frame"]', label='Story frame'); choose(a, lambda: a.get_by_role('button', name='Choose screenshots').click(), [files[0]])
        a.wait_for_selector('.social-canvas')
        check(a.input_value('[aria-label="Size"]') == 'story' and a.input_value('[aria-label="Credit (required)"]') == '', 'a saved frame applies the look but not the credit')
        a.set_viewport_size({'width': 390, 'height': 800}); a.wait_for_timeout(500)
        check(a.evaluate("document.documentElement.scrollWidth <= innerWidth"), 'no sideways scrolling on a phone'); shot(a, 'social-phone')
        go(a, 'social'); a.wait_for_selector('[data-social]'); check(a.locator('[data-social]').count() == 2, 'both drafts are listed')
        a.locator('[data-social] button', has_text='Delete').first.click(); a.locator('.modal button', has_text='Delete').click(); a.wait_for_function("document.querySelectorAll('[data-social]').length===1"); check(True, 'a draft can be deleted')
        check(not errs, 'no page errors ' + str(errs[:3]))
        br.close()
finally:
    web.terminate(); srv.terminate()
print('FAILS', fails)
