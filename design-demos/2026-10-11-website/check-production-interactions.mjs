import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const out=new URL('./review/production/',import.meta.url);await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:fileURLToPath(new URL('../../.playwright-browsers/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe',import.meta.url))});
const page=await browser.newPage({reducedMotion:'reduce'}),checks=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
const response=await page.goto('http://127.0.0.1:4320');checks.push({check:'HTTP ready',passed:response.status()===200});
for(const width of [1440,1024,768,390,320]){
 await page.setViewportSize({width,height:1000});
 checks.push({check:`no overflow ${width}`,passed:await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)});
 checks.push({check:`two connection and execution explanations ${width}`,passed:await page.locator('.reach-explained article:visible').count()===2});
 if(width===1440||width===390){await page.screenshot({path:fileURLToPath(new URL(`final-hero-${width}.png`,out))});await page.screenshot({path:fileURLToPath(new URL(`final-page-${width}.png`,out)),fullPage:true});}
}
checks.push({check:'all four agents and icons',passed:await page.locator('.agent').count()===4&&await page.locator('img').evaluateAll(xs=>xs.every(x=>x.complete&&x.naturalWidth>0))});
checks.push({check:'broader ecosystem',passed:await page.locator('.ecosystem-names>span').count()===10});
checks.push({check:'whole story initially visible',passed:await page.locator('[data-event]').count()===4&&await page.locator('[data-event="3"]').innerText().then(t=>t.includes('需要你'))});
for(let i=0;i<4;i++){await page.locator(`[data-event="${i}"]`).click();checks.push({check:`record ${i}`,passed:await page.locator(`[data-event="${i}"]`).getAttribute('aria-pressed')==='true'&&await page.locator('#record-ref').innerText()==='RECORD / 00'+(i+1)});}
for(const decision of ['agree','reject','modify']){await page.locator(`[data-decision="${decision}"]`).click();checks.push({check:`decision ${decision}`,passed:(await page.locator('#record-feedback').innerText()).includes('模拟')});}
await page.locator('[data-event="0"]').click();checks.push({check:'decision actions disappear for nondecision',passed:!(await page.locator('#record-actions').isVisible())});
for(const width of [1440,390]){await page.setViewportSize({width,height:1000});for(const id of ['agents','story','memory','reach','privacy','start']){await page.locator('#'+id).scrollIntoViewIfNeeded();await page.screenshot({path:fileURLToPath(new URL(`final-${id}-${width}.png`,out))});}}
await page.locator('a[href="#connection-details"]').click();checks.push({check:'connection link reveals conditions',passed:await page.locator('#connection-details').getAttribute('open')!==null});
await page.locator('[data-review]').last().click();checks.push({check:'review dialog opens',passed:await page.locator('#review').isVisible()});await page.keyboard.press('Escape');checks.push({check:'escape closes dialog',passed:!(await page.locator('#review').isVisible())});
checks.push({check:'anchor targets',passed:await page.evaluate(()=>[...document.querySelectorAll('a[href^="#"]')].every(a=>!a.hash||document.getElementById(a.hash.slice(1))))});
await page.setViewportSize({width:1440,height:1000});await page.evaluate(()=>document.body.style.zoom='2');checks.push({check:'200% zoom no overflow',passed:await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)});await page.evaluate(()=>document.body.style.zoom='');
checks.push({check:'no autoplay animation',passed:await page.evaluate(()=>document.getAnimations().length===0)});
await page.goto(new URL('../../anyvia-site/index.html',import.meta.url).href);checks.push({check:'offline icons',passed:await page.locator('img').evaluateAll(xs=>xs.every(x=>x.complete&&x.naturalWidth>0))});
const nojs=await browser.newPage({javaScriptEnabled:false});await nojs.goto(new URL('../../anyvia-site/index.html',import.meta.url).href);checks.push({check:'no JS still has core story and remote relation',passed:(await nojs.locator('.reach-explained').innerText()).includes('本机也能直接使用')&&await nojs.locator('[data-event]').count()===4});
checks.push({check:'five device classes',passed:JSON.stringify(await page.locator('.access-devices figcaption').allTextContents())===JSON.stringify(['手机','手表','电脑','音箱','汽车'])});
checks.push({check:'connected devices path',passed:!!await page.locator('.device-out').getAttribute('d')});
await page.locator('.privacy-boundary summary').click();checks.push({check:'privacy expands',passed:await page.locator('.privacy-boundary details').getAttribute('open')!==null});
for(const d of await page.locator('.faq details').all()){await d.locator('summary').click();checks.push({check:'FAQ expanded',passed:await d.locator('p').isVisible()});}
checks.push({check:'browser errors',passed:errors.length===0});
console.log(JSON.stringify({passed:checks.filter(c=>c.passed).length,total:checks.length,failed:checks.filter(c=>!c.passed),errors}));await writeFile(new URL('final-checks.json',out),JSON.stringify({checks,errors},null,2));await browser.close();if(checks.some(c=>!c.passed))process.exitCode=1;
