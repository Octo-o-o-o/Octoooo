import {chromium} from 'playwright';
import fs from 'node:fs';
const browser=await chromium.launch({executablePath:'C:/WorkSpace/Octoooo/.playwright-browsers/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe'});
const page=await browser.newPage({reducedMotion:'reduce'}),errors=[],bad=[],checks=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)bad.push(r.url())});
await page.goto('http://127.0.0.1:4320');
for(const lang of ['zh','en']){if(lang==='en')await page.locator('#language').click();for(const theme of ['light','dark']){await page.selectOption('#appearance',theme);for(const width of [1440,1024,768,390,320]){await page.setViewportSize({width,height:1000});await page.waitForTimeout(100);checks.push({lang,theme,width,overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)});if(width===1440||width===390)await page.screenshot({path:`design-demos/2026-10-11-website/review/production/${lang}-${theme}-${width}.png`,fullPage:true});}}}
console.log(JSON.stringify({checks,errors,bad,untranslated:await page.evaluate(()=>{let a=[],w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),n;while(n=w.nextNode())if(!n.parentElement.closest('script,style,#language')&&/[\u3400-\u9fff]/.test(n.textContent))a.push(n.textContent.trim());return a})}));
await browser.close();
