import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const root=resolve(import.meta.dirname,'..'),output=resolve(root,'artifacts/brand01-ui-20261022'),url=JSON.parse(readFileSync(resolve(output,'demo-server.json'),'utf8')).url;
const browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1100}});const errors=[];page.on('pageerror',error=>errors.push(error.message));const records=[];
mkdirSync(resolve(output,'screenshots'),{recursive:true});
function ratio(a,b){const l=color=>{const parts=color.match(/[\d.]+/g).slice(0,3).map(Number).map(value=>{value/=255;return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;});return parts[0]*.2126+parts[1]*.7152+parts[2]*.0722;};const x=l(a),y=l(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
async function scene(name){await page.getByRole('button',{name,exact:true}).click();}
try{
 await page.goto(url);await page.locator('.review-shell').waitFor();
 for(const palette of ['当前配色','候选配色'])for(const theme of ['浅色','深色']){
  await page.getByRole('button',{name:palette,exact:true}).click();await page.getByRole('button',{name:theme,exact:true}).click();
  await page.waitForFunction(({palette,theme})=>globalThis.document.documentElement.dataset.reviewPalette===(palette==='候选配色'?'candidate':'current')&&globalThis.document.documentElement.dataset.skin===(theme==='深色'?'dark':'light'),{palette,theme});
  const prefix=(palette==='候选配色'?'candidate':'current')+'-'+(theme==='深色'?'dark':'light');
  await scene('工作区');
  for(const width of [1440,960,760,390,320]){await page.setViewportSize({width,height:1100});assert.equal(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),true,prefix+'/'+width+': overflow');records.push({palette,theme,width,phase:'workspace'});}
  await page.setViewportSize({width:1440,height:1100});
  const primary=page.locator('.owner-primary-pages button'),utilities=page.locator('.workspace-selector button,.nav-tools button'),summary=page.locator('.owner-other-pages>summary');
  const rows=await primary.or(utilities).or(summary).evaluateAll(nodes=>nodes.map(node=>{const rect=node.getBoundingClientRect(),style=globalThis.getComputedStyle(node),icon=node.querySelector('svg').getBoundingClientRect();return {x:rect.x,width:rect.width,height:rect.height,font:style.fontSize,weight:style.fontWeight,border:style.borderStyle,iconCenter:icon.y+icon.height/2,center:rect.y+rect.height/2};}));
  assert(rows.every(row=>Math.abs(row.x-rows[0].x)<1&&Math.abs(row.width-rows[0].width)<1&&row.height>=44&&Math.abs(row.iconCenter-row.center)<1),'Navigation row metrics differ');
  await page.screenshot({path:resolve(output,`screenshots/${prefix}-workspace.png`),fullPage:true});
  await summary.focus();await page.keyboard.press('Enter');assert.equal(await page.locator('.owner-other-pages').getAttribute('open'),'');await page.keyboard.press('Space');assert.equal(await page.locator('.owner-other-pages').getAttribute('open'),null);
  await summary.click();await page.locator('[data-nav="backup"]').click();assert.equal(await page.locator('[data-nav="backup"]').getAttribute('aria-current'),'page');
  if(palette==='候选配色'){const selected=page.locator('[data-nav="backup"]');await page.mouse.move(1200,190);const background=await selected.evaluate(node=>globalThis.getComputedStyle(node).backgroundColor);await selected.hover();assert.equal(await selected.evaluate(node=>globalThis.getComputedStyle(node).backgroundColor),background,'Selected navigation changes back to solid accent on hover');}
  await page.screenshot({path:resolve(output,`screenshots/${prefix}-navigation-expanded.png`),fullPage:true});
  await summary.click();await page.locator('[data-nav="workspace"]').click();
  await page.evaluate(()=>globalThis.document.documentElement.style.fontSize='200%');
  assert.equal(await page.evaluate(()=>globalThis.document.documentElement.scrollWidth<=globalThis.innerWidth),true,prefix+': 200% text overflow');
  records.push({palette,theme,phase:'200%-text-and-expanded-navigation',passed:true});
  await page.evaluate(()=>globalThis.document.documentElement.style.removeProperty('font-size'));
  await scene('组件与表单');
  const colors=await page.locator('.demo-status,.button-states button').evaluateAll(nodes=>nodes.map(node=>{const style=globalThis.getComputedStyle(node);return {text:node.textContent,foreground:style.color,background:style.backgroundColor};}));
  for(const color of colors){const contrast=ratio(color.foreground,color.background);records.push({palette,theme,phase:'contrast',...color,contrast});if(palette==='候选配色')assert(contrast>=4.5,`${prefix} ${color.text}: ${contrast}`);}
  if(palette==='候选配色'){
   const measurements=await page.locator('#form-example input:not([type=checkbox])').evaluate(node=>{const style=globalThis.getComputedStyle(node);const card=globalThis.getComputedStyle(node.closest('.demo-card'));return {border:style.borderTopColor,field:style.backgroundColor,surface:card.backgroundColor};});
   const boundaryContrast=ratio(measurements.border,measurements.surface);assert(boundaryContrast>=3,prefix+': control border');
   await page.locator('#form-example input:not([type=checkbox])').focus();
   const ring=await page.locator('#form-example input:not([type=checkbox])').evaluate(node=>{const style=globalThis.getComputedStyle(node);return {color:style.outlineColor,width:style.outlineWidth,offset:style.outlineOffset};});
   const focusContrast=ratio(ring.color,measurements.surface);assert(focusContrast>=3);assert(parseFloat(ring.width)>=2);
   records.push({palette,theme,phase:'non-text-contrast',boundaryContrast,focusContrast,...ring});
  }
  await page.locator('#form-example input:not([type=checkbox])').focus();await page.screenshot({path:resolve(output,`screenshots/${prefix}-components.png`),fullPage:true});
  await scene('图标校样');
  const marks=await page.locator('.logo-sizes .anyvia-brand-mark').evaluateAll(nodes=>nodes.map(node=>({width:node.getBoundingClientRect().width,role:node.dataset.brandRole,images:Array.from(node.querySelectorAll('img')).map(img=>({visible:globalThis.getComputedStyle(img).display!=='none',width:img.naturalWidth,height:img.naturalHeight}))})));
  assert(marks.every(mark=>mark.images.filter(image=>image.visible).length===1&&mark.images.every(image=>image.width>0)),'Broken mark variants');
  assert.deepEqual(marks.map(mark=>mark.role),['micro','micro','small','compact','compact']);
  await page.evaluate(()=>globalThis.document.documentElement.dataset.eink='true');
  const monochrome=await page.locator('.logo-sizes .anyvia-brand-mark').evaluateAll(nodes=>nodes.every(node=>Array.from(node.querySelectorAll('img')).filter(image=>globalThis.getComputedStyle(image).display!=='none').every(image=>image.classList.contains('brand-mono'))));assert(monochrome);
  await page.evaluate(()=>globalThis.document.documentElement.dataset.eink='false');
  const duplicates=await page.evaluate(()=>{const ids=Array.from(globalThis.document.querySelectorAll('[id]')).map(node=>node.id);return ids.filter((id,index)=>ids.indexOf(id)!==index);});assert.deepEqual(duplicates,[]);
  await page.screenshot({path:resolve(output,`screenshots/${prefix}-assets.png`),fullPage:true});
  await scene('官网');const frame=page.frameLocator('iframe');await frame.locator('.hero-copy h1').waitFor();
  await page.waitForFunction(theme=>globalThis.document.querySelector('iframe').contentDocument.documentElement.dataset.theme===(theme==='深色'?'dark':'light'),theme);
  const logo=await frame.locator('.brand .anyvia-site-mark').first().evaluate(node=>Array.from(node.querySelectorAll('img')).filter(image=>globalThis.getComputedStyle(image).display!=='none').map(image=>({src:image.src,filter:globalThis.getComputedStyle(image).filter,complete:image.complete})));
  assert.equal(logo.length,1);assert.equal(logo[0].filter,'none');assert(logo[0].complete);
  if(palette==='候选配色'){const style=await frame.locator('.button-primary').first().evaluate(node=>{const style=globalThis.getComputedStyle(node);return {color:style.color,background:style.backgroundColor};});assert.equal(style.background,theme==='浅色'?'rgb(166, 83, 54)':'rgb(217, 154, 124)');assert(ratio(style.color,style.background)>=4.5);}
  await page.screenshot({path:resolve(output,`screenshots/${prefix}-website.png`),fullPage:true});
 }
 await page.goto(pathToFileURL(resolve(output,'demo/demo.html')).href);await page.locator('.review-shell').waitFor();
 await scene('官网');await page.locator('.website-fallback').waitFor();assert((await page.locator('.website-fallback').innerText()).includes('离线官网结构示例'));
 await page.screenshot({path:resolve(output,'screenshots/offline-demo.png'),fullPage:true});records.push({phase:'self-contained-file-preview',passed:true,website:'explicit offline sample'});
 assert.deepEqual(errors,[]);writeFileSync(resolve(output,'demo-checks.json'),JSON.stringify({passed:true,records,errors,url},null,2));
 console.log(JSON.stringify({passed:true,scenarios:4,records:records.length,url}));
}catch(error){await page.screenshot({path:resolve(output,'screenshots/demo-failure.png'),fullPage:true});writeFileSync(resolve(output,'demo-checks-failure.json'),JSON.stringify({passed:false,error:error.stack,records,errors},null,2));throw error;}finally{await browser.close();}
