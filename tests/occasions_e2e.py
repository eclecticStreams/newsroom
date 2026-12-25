# 1.38.0: the owner schedules a logo, a banner and birthday wishes.
exec(open(__file__.replace('occasions_e2e.py','public_app.py')).read().split("try:\n  with sync_playwright() as p:")[0])
SITE='http://localhost:8766'
def get(path):
    try:
        r=urllib.request.urlopen(SITE+path); return r.status,dict(r.headers),r.read().decode()
    except urllib.error.HTTPError as e: return e.code,dict(e.headers),e.read().decode()
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ctx=b.new_context(viewport={'width':1400,'height':900}); ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script(INIT); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg=ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('http://localhost:8765/Mediary.html'); pg.wait_for_selector('#gate')
    pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill('Ada'); pg.locator('input[type=email]').fill('ada@pp.test'); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button',name='Create account').click()
    pg.wait_for_selector('text=Create a new outlet'); pg.locator('input[placeholder="e.g. The Daily Courier"]').fill('Demo Gazette'); pg.locator('input[placeholder="daily-courier"]').fill('demogazette'); pg.get_by_role('button',name='Create outlet').click(); pg.wait_for_function(READY)
    from datetime import datetime,timedelta,timezone
    lag=datetime.now(timezone.utc)+timedelta(hours=1); fmt=lambda d:d.strftime('%Y-%m-%dT%H:%M')
    pg.evaluate("location.hash='console/occasions'"); pg.wait_for_selector('[data-occ-form] [data-f=name]')
    f=pg.locator('[data-occ-form]'); f.locator('[data-f=name]').fill('Christmas'); f.locator('[data-f=to]').fill(fmt(lag+timedelta(days=2)))
    f.locator('[data-f=logo]').set_input_files(os.path.join(T,'wide.png')); pg.wait_for_selector('.occ-logo img[src^="data:image/png"]')
    f.locator('[data-f=theme]').select_option('christmas'); f.locator('[data-f=title]').fill('Merry Christmas from Mediary'); f.locator('[data-f=body]').fill('Thank you for publishing with us this year.')
    ok(f.locator('[data-f=email]').is_disabled(),'email needs a notification first'); f.locator('[data-f=notify]').check(); f.locator('[data-f=email]').check()
    f.get_by_role('button',name='Schedule it').click(); pg.wait_for_selector('[data-occ-row=Live]')
    o=state()['occ'][0]; ok(o['logo'].startswith('data:image/png') and o['notify'] and o['email'],'saved with logo, notification and email')
    pg.wait_for_function("document.querySelector('#side .brandmark img').src.startsWith('data:image/png')"); ok(True,'the temporary logo shows in the app')
    pg.screenshot(path='/tmp/mdy/shot-occ-console.png',full_page=True)
    pg.evaluate("location.hash='profile'"); pg.wait_for_selector('[data-bday=day]'); pg.locator('[data-bday=day]').select_option(str(lag.day)); pg.locator('[data-bday=month]').select_option(str(lag.month))
    pg.get_by_role('button',name='Save birthday').click(); pg.wait_for_timeout(1200)
    ok(len(state()['bdays'])==1,'birthday saved')
    pg.evaluate("Occasion.load(true)"); pg.evaluate("location.hash='dashboard'"); pg.wait_for_selector('[data-occ=birthday]')
    t=pg.inner_text('#main'); ok('Happy birthday, Ada!' in t and 'Merry Christmas from Mediary' in t,'birthday and Christmas banners on the dashboard')
    pg.screenshot(path='/tmp/mdy/shot-occ-dash.png')
    pg.set_viewport_size({'width':390,'height':800}); pg.wait_for_timeout(400); pg.screenshot(path='/tmp/mdy/shot-occ-mobile.png'); pg.set_viewport_size({'width':1400,'height':900})
    pg.locator('[data-occ=christmas] .occ-x').click(); pg.evaluate("location.hash='news'"); pg.evaluate("location.hash='dashboard'"); pg.wait_for_selector('[data-occ=birthday]'); ok(pg.locator('[data-occ=christmas]').count()==0,'a hidden banner stays hidden')
    pg.evaluate("location.hash='console/occasions'"); pg.wait_for_selector('[data-bd-row]'); ok('Sent this year' in pg.inner_text('[data-birthdays]'),'owner sees the wishes went')
    pg.locator('[data-occ-row] button:has-text("Remove")').click(); pg.locator('.modal button:has-text("Remove")').click(); pg.wait_for_selector('[data-birthdays]')
    pg.wait_for_function("!document.querySelector('#side .brandmark img').src.startsWith('data:image/png')"); ok(True,'removing it brings the usual logo back')
    ok(not errs,'no errors '+str(errs))
finally:
    web.terminate(); srv.terminate(); site.terminate()
print('FAILS',fails)
