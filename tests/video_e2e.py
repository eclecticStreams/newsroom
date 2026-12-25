"""Video Studio (1.31.0): upload, frame, captions, preview, make, list, download, limits and the switch. The storage service and render
functions are answered by the test; they are really checked by tests/render_api.js and supabase/video-selftest.sql.
Run:  python3 tests/video_e2e.py"""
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
subprocess.check_call(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x00ff00:size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '/tmp/clip.mp4'])
subprocess.check_call(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=880', '-t', '1', '/tmp/tune.mp3'])
calls = []; jobs = []; uploads = {}; counter = [0]
CORS = {'access-control-allow-origin': '*', 'access-control-allow-methods': 'PUT,GET,POST', 'access-control-allow-headers': '*'}
def j(route, body, status=200): route.fulfill(status=status, content_type='application/json', headers=CORS, body=json.dumps(body))
def rpc(route):
    name = route.request.url.split('/rpc/')[1].split('?')[0]; args = json.loads(route.request.post_data or '{}'); calls.append((name, args))
    if name == 'video_upload_request': counter[0] += 1; uploads['f%d' % counter[0]] = args; return j(route, {'id': 'f%d' % counter[0]})
    if name == 'render_create': jobs.insert(0, {'id': 'j1', 'status': 'queued', 'progress': 0, 'name': args['spec']['name'], 'meme': args['spec']['meme'], 'error': None, 'output_id': None, 'expires_at': None}); return j(route, 'j1')
    if name == 'render_list': return j(route, jobs)
    if name in ('render_cancel', 'render_remove'): jobs.clear(); return j(route, None)
    route.fallback()
def service(route):
    if route.request.method == 'GET': return j(route, {'configured': True})
    body = json.loads(route.request.post_data); calls.append(('api', body))
    if body['op'] == 'sign': return j(route, {'url': 'https://acct.r2.cloudflarestorage.com/private/' + body['file_id']})
    if body['op'] == 'download': return j(route, {'url': 'https://acct.r2.cloudflarestorage.com/private/done.mp4'})
    j(route, {'ok': True})
def bucket(route):
    if route.request.method == 'PUT': calls.append(('put', route.request.url.rsplit('/', 1)[1])); return route.fulfill(status=200, headers=CORS, body='')
    route.fulfill(status=200, headers={'content-type': 'video/mp4', 'content-disposition': 'attachment; filename="video.mp4"'}, body=open('/tmp/clip.mp4', 'rb').read())
def colour(pg, fx, fy): return pg.evaluate("([fx,fy])=>{const c=document.querySelector('.video-canvas');return [...c.getContext('2d').getImageData(c.width*fx|0,c.height*fy|0,1,1).data].slice(0,3)}", [fx, fy])
green = lambda c: c[1] > 200 and c[0] < 80 and c[2] < 80
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--no-proxy-server'])
        ca, a = newpage(br, 390, 800)
        ca.route('**/rest/v1/rpc/**', rpc); ca.route('**/api/render**', service); ca.route('https://acct.r2.cloudflarestorage.com/**', bucket)
        signup(a)
        go(a, 'video'); a.wait_for_selector('text=No drafts yet')
        choose(a, lambda: a.get_by_role('button', name='Choose a video').click(), ['/tmp/clip.mp4'])
        a.wait_for_selector('.video-canvas'); a.wait_for_selector('text=4.0 s long after trimming'); a.wait_for_timeout(900)
        check(green(colour(a, 0.5, 0.5)) and not green(colour(a, 0.05, 0.04)), 'the preview shows the video inside the branded bands')
        a.select_option('[aria-label="Frame"]', 'none'); a.wait_for_timeout(600); check(green(colour(a, 0.5, 0.04)), 'full picture fills the whole frame')
        a.select_option('[aria-label="Frame"]', 'band')
        a.fill('[aria-label="Title (optional)"]', 'Match day'); a.check('text=QR code'); a.fill('[aria-label="QR link"]', 'https://example.org/story')
        a.get_by_role('button', name='+ Caption').click(); a.fill('[aria-label="Words 1"]', 'Kick off'); a.fill('[aria-label="From 1"]', '2'); a.fill('[aria-label="To 1"]', '3')
        a.get_by_role('button', name='+ Lower third').click(); a.fill('[aria-label="Name 2"]', 'Ada Obi'); a.fill('[aria-label="Title or role 2"]', 'Captain')
        a.fill('[aria-label="Start (seconds)"]', '1'); a.wait_for_selector('text=3.0 s long after trimming'); check(True, 'trimming changes the length')
        choose(a, lambda: a.get_by_role('button', name='Replace the sound').click(), ['/tmp/tune.mp3']); a.wait_for_selector('text=Sound: tune.mp3')
        a.get_by_role('button', name='▶ Play').click(); a.wait_for_timeout(1200); check(a.evaluate("+document.querySelector('[aria-label=Position]').value") > 1.3, 'the preview plays')
        a.get_by_role('button', name='❚❚ Pause').click()
        check(not a.evaluate("/(^|\\n)(null|undefined)|null[A-Z]/.test(document.querySelector('#main').innerText)"), 'no stray words on the page')
        check(a.evaluate("document.documentElement.scrollWidth<=window.innerWidth"), 'fits a phone screen'); shot(a, 'video-editor', True)
        a.get_by_role('button', name='Save this frame for the team').click(); a.fill('[aria-label="Template name"]', 'Sport'); a.locator('.modal').get_by_role('button', name='Save').click(); a.wait_for_selector('text=Frame saved')
        a.wait_for_timeout(1200); a.reload(); a.wait_for_selector('[aria-label="Words 1"]'); check(a.input_value('[aria-label="Words 1"]') == 'Kick off' and a.locator('text=Sound: tune.mp3').count() == 1, 'the draft, video and sound are kept on the device')
        a.get_by_role('button', name='Make the video').click(); a.wait_for_selector('[data-status=queued]', timeout=20000)
        spec = [c for c in calls if c[0] == 'render_create'][0][1]['spec']
        kinds = [u['file_mime'] for u in uploads.values()]
        check(kinds == ['image/png', 'image/png', 'image/png', 'audio/mpeg', 'video/mp4'], 'graphics, sound and video are uploaded: ' + str(kinds))
        check(len([c for c in calls if c[0] == 'put']) == 5, 'each upload reaches storage')
        check(spec['ratio'] == '9:16' and spec['res'] == '1080' and spec['start'] == 1 and spec['box'] == {'x': 0, 'y': 0.12, 'w': 1, 'h': 0.76} and spec['audio'] == 'f4', 'the job carries size, trim, frame box and sound')
        check([(o['from'], o['to']) for o in spec['overlays']][:2] == [(0, 0), (2, 3)], 'timed captions carry their times')
        check(a.locator('text=Waiting').count() >= 1, 'the video shows as waiting')
        jobs[0].update(status='done', output_id='out', expires_at='2027-01-20T10:00:00Z'); a.wait_for_selector('[data-status=done]', timeout=12000)
        with a.expect_download() as dl: a.get_by_role('button', name='Download').click()
        check(dl.value.suggested_filename == 'video.mp4', 'the finished video downloads')
        a.get_by_role('button', name='Remove', exact=True).click(); a.locator('.modal').get_by_role('button', name='Remove').click(); a.wait_for_selector('[data-job]', state='detached'); check(any(c[0] == 'render_remove' for c in calls), 'a finished video can be removed')
        check(a.locator('[data-frame=Sport]').count() == 1, 'the saved frame is listed')

        # video memes (1.32.0)
        calls.clear(); jobs.clear(); uploads.clear(); counter[0] = 0
        go(a, 'meme/video'); a.wait_for_selector('[data-videomeme]'); check(a.locator('[data-videomeme]').count() == 5, 'five video meme layouts')
        choose(a, lambda: a.locator('[data-videomeme=bar]').get_by_role('button', name='Choose a video').click(), ['/tmp/clip.mp4'])
        a.wait_for_selector('[aria-label="Line in the bar"]'); a.wait_for_timeout(900)
        white = colour(a, 0.02, 0.02); check(min(white) > 240 and green(colour(a, 0.5, 0.6)), 'a white caption bar sits above the video')
        a.fill('[aria-label="Line in the bar"]', 'When the clip lands'); a.get_by_role('button', name='+ Meme text').click(); a.fill('[aria-label="Words 1"]', 'wow'); a.select_option('[aria-label="Position 1"]', 'middle'); a.wait_for_timeout(900); shot(a, 'video-meme')
        a.get_by_role('button', name='Make the video').click(); a.wait_for_selector('[data-status=queued]', timeout=20000)
        spec = [c for c in calls if c[0] == 'render_create'][0][1]['spec']
        check(spec['meme'] is True and spec['ratio'] == '4:5' and spec['box']['y'] == 0.2 and len(spec['overlays']) == 2, 'the meme is queued with its bar and words')
        go(a, 'video'); a.wait_for_selector('[data-videodraft]'); check(a.locator('[data-videodraft]').count() == 1, 'meme drafts are not mixed into Video Studio')
        check(a.locator('[data-job]').count() == 0, 'meme videos are listed in Meme Studio only')
        a.evaluate("async()=>{await Rest.rpc('platform_meme_category',{cid:'sarcasm',cname:'Sarcasm',csort:2,cactive:false})}")
        go(a, 'meme/video'); a.wait_for_selector('[data-videomeme]'); a.wait_for_selector('[data-videomeme=top-bottom]', state='detached'); check(True, 'hiding a category hides its video layout')
        check(a.locator('[data-job]').count() == 1, 'the meme video is in the Meme Studio list'); jobs.clear()

        # limits and the switch
        a.evaluate("async()=>{await Rest.rpc('platform_set_video_limit',{plan:'free',seconds:2});await Ent.refresh()}")
        go(a, 'dashboard'); go(a, 'video'); a.wait_for_selector('text=up to 2 seconds'); a.locator('[data-videodraft]').get_by_role('link', name='Continue').click(); a.wait_for_selector('text=3.0 s long')
        n = counter[0]; a.get_by_role('button', name='Make the video').click(); a.wait_for_selector('text=Trim this one first'); check(counter[0] == n, 'a too-long video is stopped before any upload')
        a.evaluate("async()=>{await Rest.rpc('platform_set_video_limit',{plan:'free',seconds:0});await Ent.refresh()}")
        go(a, 'video'); a.wait_for_selector('[data-novideo]'); check(a.get_by_role('button', name='Choose a video').count() == 0, 'a plan without video offers an upgrade instead')
        a.evaluate("async()=>{await Rest.rpc('platform_set_feature',{feature:'video',is_on:false});await Ent.refresh()}")
        go(a, 'dashboard'); go(a, 'video'); a.wait_for_selector('[data-closed=video]'); check(True, 'the owner can switch Video Studio off')
        check(not outside, 'no other site is asked: ' + str(outside[:2]))
        br.close()
except Exception as e:
    check(False, 'exception: ' + str(e)[:900])
finally:
    web.terminate(); srv.terminate()
check(not errs, 'no page errors ' + str(errs[:3]))
print('FAILS', fails)
