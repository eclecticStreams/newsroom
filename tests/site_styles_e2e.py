# 1.35.0: an owner picks a public-site style; readers get it; ?style= previews without saving; no sideways scrolling on a phone.
exec(open(__file__.replace('site_styles_e2e.py','public_app.py')).read().split("try:\n  with sync_playwright() as p:")[0])
SITE='http://localhost:8766'
get=lambda path: urllib.request.urlopen(SITE+path).read().decode()
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ctx=b.new_context(viewport={'width':1400,'height':900}); ctx.add_init_script('window.PP_SKIP_MARK=true;'); ctx.add_init_script(INIT); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg=ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('http://localhost:8765/Mediary.html'); pg.wait_for_selector('#gate')
    pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill('Ada'); pg.locator('input[type=email]').fill('ada@pp.test'); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button',name='Create account').click()
    pg.wait_for_selector('text=Create a new outlet'); pg.locator('input[placeholder="e.g. The Daily Courier"]').fill('Demo Gazette'); pg.locator('input[placeholder="daily-courier"]').fill('demogazette'); pg.get_by_role('button',name='Create outlet').click(); pg.wait_for_function(READY)
    heads=['Council approves new market for traders','Schools reopen with more classrooms','Local team reaches the state final','Water supply returns to the east side','Farmers report a strong harvest','Road repairs begin on Monday','Library opens a reading room']
    pics=['p1.jpg','small.jpg','p1.jpg','small.jpg','p1.jpg']
    for i,h in enumerate(heads):
        pg.goto('http://localhost:8765/Mediary.html#news'); pg.goto('http://localhost:8765/Mediary.html#news/edit/new'); pg.wait_for_selector('text=New story')
        pg.locator('label.f:has-text("Headline") input').first.fill(h); pg.locator('label.f:has-text("Short summary") textarea').fill('A short summary of the story so readers know what happened and why it matters to them.')
        if i<len(pics):
            with pg.expect_file_chooser() as fc: pg.get_by_role('button',name='Upload photo').first.click()
            fc.value.set_files(os.path.join(T,pics[i])); pg.wait_for_selector('.photo-box img')
        pg.locator('label.f:has-text("Status") select').select_option('published'); pg.get_by_role('button',name='Save story').click(); pg.wait_for_selector('text=Edit story')
    for _ in range(60):
        time.sleep(.5)
        if len([s for s in state()['stories'] if s['status']=='published'])==len(heads): break
    pg.goto('http://localhost:8765/Mediary.html#brand'); pg.wait_for_selector('#sitestyle'); ok(pg.locator('#sitestyle input[type=radio]').count()==6,'six styles to choose from')
    pg.locator('#sitestyle').screenshot(path=os.path.join(OUT,'style-picker.png'))
    pg.locator('#sitestyle input[value=magazine]').check(); saved=None
    for _ in range(40):
        time.sleep(.5); saved=next((x['value'].get('siteStyle') for x in state()['settings'] if x['key']=='brand'),None)
        if saved=='magazine': break
    ok(saved=='magazine','the choice reaches the server')
    ok('class="st-magazine"' in get('/demogazette'),'the public site uses it')
    t=get('/demogazette?style=night'); ok('class="st-night"' in t and 'noindex' in t and 'class="pv"' in t and 'story/' in t and '?style=night"' in t,'preview shows another style and keeps it on links')
    ok('class="st-magazine"' in get('/demogazette?style=nonsense'),'unknown style is ignored')
    for name,w,h in (('desk',1200,900),('phone',390,780)):
        c=b.new_context(viewport={'width':w,'height':h}); c.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); q=c.new_page()
        for st in ['classic','broadsheet','magazine','wire','night','tabloid']:
            q.goto(SITE+'/demogazette?style='+st); q.evaluate("document.querySelector('.pv').remove()")
            ok(q.evaluate("document.documentElement.scrollWidth<=innerWidth"),f'{st} {name}: no sideways scrolling')
            q.screenshot(path=os.path.join(OUT,f'style-{name}-{st}.png'))
            q.locator('.lead h2 a').click(); q.wait_for_selector('article.story')
            ok(q.evaluate("document.documentElement.scrollWidth<=innerWidth"),f'{st} {name}: story page fits'); q.screenshot(path=os.path.join(OUT,f'style-{name}-{st}-story.png'))
        c.close()
    ok(not errs,'no page errors '+str(errs))
finally:
    web.terminate(); srv.terminate(); site.terminate()
print('FAILS',fails)
