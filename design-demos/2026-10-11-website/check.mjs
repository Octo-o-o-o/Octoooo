import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
process.env.PLAYWRIGHT_BROWSERS_PATH=fileURLToPath(new URL('../../.playwright-browsers',import.meta.url));
const {chromium}=await import('playwright');
const out=new URL('./review/',import.meta.url);await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:fileURLToPath(new URL('../../.playwright-browsers/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe',import.meta.url))});
const page=await browser.newPage();const errors=[];const checks=[];
page.on('pageerror',e=>errors.push(e.message));
await page.goto('http://127.0.0.1:4318');
for(const width of [1440,768,390,320]){
 await page.setViewportSize({width,height:width>800?1000:844});
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
 checks.push({check:`width ${width} no overflow`,passed:!overflow});
 if(width===1440||width===390){await page.screenshot({path:fileURLToPath(new URL(`v3-page-${width}.png`,out)),fullPage:true});await page.screenshot({path:fileURLToPath(new URL(`v3-hero-${width}.png`,out))});}
}
await page.setViewportSize({width:1440,height:1000});
checks.push({check:'four recognizable agent cards',passed:await page.locator('.agent-card').count()===4});
checks.push({check:'all icons loaded',passed:await page.locator('img').evaluateAll(images=>images.every(img=>img.complete&&img.naturalWidth>0))});
await page.locator('#agents').scrollIntoViewIfNeeded();await page.screenshot({path:fileURLToPath(new URL('v3-agents-desktop.png',out))});
await page.setViewportSize({width:390,height:844});await page.locator('.agent-cards').scrollIntoViewIfNeeded();await page.screenshot({path:fileURLToPath(new URL('v3-agents-mobile.png',out))});
await page.setViewportSize({width:1440,height:1000});
for(let i=0;i<5;i++) {await page.locator(`[data-step="${i}"]`).click();checks.push({check:`journey ${i+1}`,passed:await page.locator(`[data-step="${i}"]`).getAttribute('aria-pressed')==='true'&&await page.locator('#sample h4').innerText()!==''});}
await page.locator('[data-step="3"]').click();
for(const choice of ['agree','reject','modify']){await page.locator(`[data-decision="${choice}"]`).click();checks.push({check:`decision ${choice}`,passed:(await page.locator('#decision-status').innerText()).includes('模拟')});}
await page.screenshot({path:fileURLToPath(new URL('journey-decision.png',out))});
for(const width of [1440,390,320]){await page.setViewportSize({width,height:900});for(const device of ['phone','tablet','desktop','watch']){await page.locator(`[data-device="${device}"]`).click();checks.push({check:`device ${device} at ${width}`,passed:await page.locator('.device-shell').getAttribute('data-shape')===device&&!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))});}}
for(const [filter,count] of [['handled',3],['waiting',1],['owner',1],['all',5]]){await page.locator(`[data-filter="${filter}"]`).click();checks.push({check:`journal ${filter}`,passed:await page.locator('.journal-event:visible').count()===count});}
await page.locator('.journal-event').first().locator('summary').click();checks.push({check:'journal discloses basis',passed:await page.locator('.journal-event').first().locator('p').isVisible()});
await page.locator('[data-filter="owner"]').click();await page.locator('.journal-event[data-kind="owner"] summary').click();await page.locator('#journal-decision-link').click();checks.push({check:'journal to decision',passed:await page.locator('[data-step="3"]').getAttribute('aria-pressed')==='true'});
await page.locator('[data-filter="all"]').click();
await page.setViewportSize({width:1440,height:1000});await page.locator('#journal').scrollIntoViewIfNeeded();await page.screenshot({path:fileURLToPath(new URL('v2-journal.png',out))});
await page.locator('[data-review]').first().click();checks.push({check:'review dialog',passed:await page.locator('#review').isVisible()});await page.keyboard.press('Escape');checks.push({check:'escape closes dialog',passed:!(await page.locator('#review').isVisible())});
await page.locator('.faq summary').first().click();checks.push({check:'FAQ opens',passed:await page.locator('.faq details').first().getAttribute('open')!==null});
const broken=await page.evaluate(()=>[...document.querySelectorAll('a[href^="#"]')].filter(a=>a.hash&&!document.getElementById(a.hash.slice(1))).map(a=>a.hash));checks.push({check:'internal links',passed:broken.length===0});
checks.push({check:'no browser errors',passed:errors.length===0});
await page.goto(new URL('./dist/index.html',import.meta.url).href);checks.push({check:'offline file opens with logo',passed:await page.locator('.brand img').first().evaluate(img=>img.complete&&img.naturalWidth>0)});
checks.push({check:'offline agent icons',passed:await page.locator('.agent-card img').evaluateAll(images=>images.length===4&&images.every(img=>img.complete&&img.naturalWidth>0))});
await browser.close();await writeFile(new URL('v3-checks.json',out),JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({passed:checks.filter(c=>c.passed).length,total:checks.length,failed:checks.filter(c=>!c.passed),errors}));if(checks.some(c=>!c.passed))process.exitCode=1;
