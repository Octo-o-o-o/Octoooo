from pathlib import Path
from playwright.sync_api import sync_playwright
import json
BASE=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 context=browser.new_context(viewport={'width':1440,'height':1000},device_scale_factor=1,offline=True)
 page=context.new_page();requests=[];errors=[]
 page.on('request',lambda r:requests.append(r.url))
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto((BASE/'index.html').as_uri(),wait_until='load')
 page.evaluate('document.fonts.ready');page.screenshot(path=str(BASE/'qa'/'desktop-1440.png'),full_page=True)
 report={'viewport':[1440,1000],'offline':True,'page_dimensions':page.evaluate('({width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight})'),'external_requests':[r for r in requests if r.startswith(('http:','https:'))],'javascript_errors':errors,'font_status':page.evaluate('document.fonts.status'),'anchors':[]}
 for href in ['#familiar-agents','#avatar-day','#connect-anywhere']:
  a=page.locator('nav a[href="'+href+'"]');a.click();page.wait_for_timeout(600)
  report['anchors'].append({'href':href,'hash':page.evaluate('location.hash'),'target_exists':page.locator(href).count()==1,'focused':page.evaluate('document.activeElement.id')==href[1:]})
 for w in [390,768,1024]:
  page.set_viewport_size({'width':w,'height':844});page.goto((BASE/'index.html').as_uri(),wait_until='load');page.evaluate('document.fonts.ready');page.screenshot(path=str(BASE/'qa'/('viewport-'+str(w)+'.png')),full_page=True)
  report[str(w)]=page.evaluate('({width:innerWidth,documentWidth:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight})')
 (BASE/'qa'/'qa-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,indent=2));browser.close()
