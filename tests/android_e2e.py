# 1.33.0: inside the Google Play app (/app?source=android) there are no prices and nothing to buy; on the web there still are.
exec(open(__file__.replace('android_e2e.py','plans_e2e.py')).read().split("try:\n  with sync_playwright() as p:")[0])
import re
def text(pg): return pg.locator('body').inner_text()
try:
  with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox','--no-proxy-server'])
    for name,q in (('web',''),('android','?source=android')):
        c,A=newpage(b,name); A.goto(URL+q); A.wait_for_selector('#gate'); signup(A,name+'@pp.test','Ada Admin'); A.wait_for_selector('text=Set up your media outlet'); create_outlet(A,name+' News',name+'news'); wait_sync(A)
        A.evaluate("location.hash='plan'"); A.wait_for_selector('text=Stories created this month'); t=text(A)
        if q:
            ok('₦' not in t and A.locator('.plancard').count()==0 and 'Upgrade' not in t,'Android plan page: usage only, no prices or plans')
            ok('cannot be bought' in t,'Android plan page says so without pointing anywhere')
            ok(A.locator('[data-nav=founding]').count()==0,'no Founding Partner offer in the app')
            A.evaluate("Ent.upsell('Your Free plan includes 1 outlet. Upgrade to Starter to add more.','upgrade:starter')")
            m=A.locator('.modal-ov.upsell').inner_text(); ok('Upgrade' not in m and 'See plans' not in m and 'includes 1 outlet' in m,'limit message keeps the reason, drops the sales line')
            A.evaluate("document.querySelector('.modal-ov.upsell').remove();toast('Limit reached. Upgrade to Pro.','w')"); ok('Upgrade' not in A.locator('#toasts').inner_text(),'toasts drop it too')
            A.evaluate("location.hash='help'"); A.wait_for_selector('#help-topics'); ok('pay by bank' not in text(A),'no payment help topic')
            A.goto(URL+'#plan'); A.wait_for_selector('text=Stories created this month'); ok(A.locator('.plancard').count()==0,'stays in app mode after the address loses the flag')
        else: ok('₦' in t and A.locator('.plancard').count()>=3,'web plan page still shows plans and prices')
    ok(not errs,'no page errors '+str(errs))
finally:
    web.terminate(); srv.terminate()
print('FAILS',fails)
