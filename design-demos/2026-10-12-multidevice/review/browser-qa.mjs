import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const output = process.env.ANYVIA_DEMO_REVIEW_DIR || __dirname;
fs.mkdirSync(output, { recursive: true });
const origin = (process.env.ANYVIA_DEMO_URL || "http://127.0.0.1:55952").replace(/\/$/, "");
const out=output;const base=origin+'/';
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});const page=await browser.newPage({viewport:{width:1600,height:1250},deviceScaleFactor:1});let errors=[];page.on('pageerror',e=>errors.push(e.message));let rows=[];
for(const concept of ['A','B','C'])for(const device of ['web','desktop','phone','tablet','watch','tab5','round','passport','linux']){
await page.goto(base+`?concept=${concept}&device=${device}`);await page.waitForSelector('#product-root :is(button,h1)');
const screen=page.locator('#device-screen');await screen.screenshot({path:path.join(out,`${concept}-${device}.png`)});
const row=await page.evaluate(()=>{let s=document.querySelector('#device-screen');return {concept:App.ui.concept,device:App.ui.device,size:[s.clientWidth,s.clientHeight],variants:[...document.querySelector('#review-variant').options].map(o=>o.value),buttons:s.querySelectorAll('button').length,overflow:[...s.querySelectorAll('*')].filter(e=>e.clientWidth>0&&e.scrollWidth>e.clientWidth+3&&['hidden','visible'].includes(getComputedStyle(e).overflowX)).map(e=>({tag:e.tagName,cls:e.className,w:e.clientWidth,sw:e.scrollWidth})).slice(0,12)}});rows.push(row);
}
fs.writeFileSync(path.join(out,'matrix.json'),JSON.stringify({rows,errors},null,2));console.log(JSON.stringify({count:rows.length,errors,overflow:rows.filter(r=>r.overflow.length)}));await browser.close();})();
