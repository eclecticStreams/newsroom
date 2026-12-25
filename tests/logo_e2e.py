# 1.36.0: the square logo is required before a graphic is downloaded; a logo that carries the name is not repeated; people are asked to install.
exec(open(__file__.replace('logo_e2e.py','public_app.py')).read().split("try:\n  with sync_playwright() as p:")[0])
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    ctx=b.new_context(viewport={'width':1400,'height':900},accept_downloads=True); ctx.add_init_script(INIT); ctx.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'),lambda r:r.abort()); pg=ctx.new_page()
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto('http://localhost:8765/Mediary.html'); pg.wait_for_selector('#gate')
    pg.get_by_text('New here? Create account').click(); pg.locator('input[placeholder="Your name"]').fill('Ada'); pg.locator('input[type=email]').fill('ada@pp.test'); pg.locator('input[type=password]').fill('password123'); pg.get_by_role('button',name='Create account').click()
    pg.wait_for_selector('text=Create a new outlet'); pg.locator('input[placeholder="e.g. The Daily Courier"]').fill('Demo Gazette'); pg.locator('input[placeholder="daily-courier"]').fill('demogazette'); pg.get_by_role('button',name='Create outlet').click(); pg.wait_for_function(READY)
    pg.evaluate("window.__r='';void exportBlob('individual',{styleId:0,headline:'H',summary:'S',label:'L',dateISO:'2026-12-25',photo:{src:null,zoom:1,x:0,y:0},url:''},Brand.current).then(o=>window.__r='ok '+o.w,e=>window.__r='no '+e.message);0")
    pg.wait_for_selector('#needmark'); ok(True,'download asks for the square logo first')
    with pg.expect_file_chooser() as fc: pg.locator('#needmark-up').click()
    fc.value.set_files(os.path.join(T,'wide.png')); pg.wait_for_selector('#needmark >> text=not square'); ok(True,'a wide logo is refused with a reason')
    with pg.expect_file_chooser() as fc: pg.locator('#needmark-up').click()
    fc.value.set_files(os.path.join(T,'mark.png')); pg.wait_for_function("window.__r.startsWith('ok')",timeout=10000); ok(pg.locator('#needmark').count()==0,'after the upload the same download finishes')
    pg.goto('http://localhost:8765/Mediary.html#brand'); pg.wait_for_selector('text=Square logo (required)'); pg.get_by_text('My logo already includes our name').click(); time.sleep(1)
    r=pg.evaluate("""async()=>{const b=Object.assign({},Brand.current,{logoPrimary:MEDIARY_ASSETS.logo||Brand.current.brandIcon+'#w'});
      const c={templateId:'editorial',sizeId:'portrait',headline:'H',photo:{}};const a=await prepare('studio',c,b),n=await prepare('studio',Object.assign({},c,{templateId:'x-other'}),b);
      const f=await prepare('frontpage',{styleId:0,tone:'dark',sizeId:'portrait',slots:[],dateISO:'2026-12-25'},Object.assign({},b,{mastheadText:b.outletName}));
      return {has:Brand.current.logoHasName,a:a.logoImg===a.markImg||a.logoImg.src===a.markImg.src,n:n.logoImg.src!==n.markImg.src,f:f.logoImg.src===f.markImg.src}}""")
    ok(r=={'has':True,'a':True,'n':True,'f':True},'where the name is written, only the square mark is added '+str(r))
    pg.evaluate("localStorage.removeItem('pp_install_later');(()=>{const e=new Event('beforeinstallprompt');e.prompt=()=>{window.asked=1};e.userChoice=Promise.resolve();window.dispatchEvent(e)})()")
    ok(pg.locator('#installbar').is_visible(),'the app asks people to install')
    pg.locator('#installbar').get_by_role('button',name='Install').click(); ok(pg.evaluate("window.asked")==1 and pg.locator('#installbar').count()==0,'Install opens the prompt')
    ok(not errs,'no page errors '+str(errs))
finally:
    web.terminate(); srv.terminate(); site.terminate()
print('FAILS',fails)
