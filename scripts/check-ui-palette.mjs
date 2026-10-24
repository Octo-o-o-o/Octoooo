import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,mkdirSync,statSync} from 'node:fs';
import {resolve,relative,isAbsolute,extname} from 'node:path';
import {chromium} from 'playwright';

// Read-only browser checks against the actual site and supplied product build.
const root=resolve(import.meta.dirname,'..');
const web=resolve(process.argv[2]??resolve(root,'apps/web/dist'));
const output=resolve(process.argv[3]??resolve(root,'test-results/ui-palette'));
const palette=JSON.parse(readFileSync(resolve(root,'docs/brand/ui-palette.json'),'utf8').replace(/^\uFEFF/,''));
const records=[],errors=[];
mkdirSync(output,{recursive:true});
function ratio(a,b){const l=color=>{const values=color.startsWith('#')?[1,3,5].map(index=>parseInt(color.slice(index,index+2),16)):color.match(/[\d.]+/g).slice(0,3).map(Number);const v=values.map(value=>{value/=255;return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;});return v[0]*.2126+v[1]*.7152+v[2]*.0722;};const x=l(a),y=l(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
const rgb=hex=>`rgb(${[1,3,5].map(index=>parseInt(hex.slice(index,index+2),16)).join(', ')})`;
for(const theme of ['light','dark']){
 const colors=palette[theme];
 const pairs=[['text','canvas',4.5],['muted','surface',4.5],['faint','canvas',4.5],['link','surface',4.5],['onSelection','selection',4.5],...['action','actionHover','actionPressed'].map(role=>['onAction',role,4.5]),...['canvas','surface','inset'].flatMap(surface=>[['controlBorder',surface,3],['focus',surface,3]]),...['success','warning','error','information'].flatMap(role=>[['text',role+'Soft',4.5],[role,role+'Soft',4.5],[role,'canvas',4.5]])];
 for(const [foreground,background,minimum]of pairs){const contrast=ratio(colors[foreground],colors[background]);assert(contrast>=minimum,`${theme}/${foreground}/${background}: ${contrast}`);records.push({theme,foreground,background,contrast,minimum});}
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'};
const server=createServer((request,response)=>{
 let path;try{path=decodeURIComponent(new URL(request.url,'http://127.0.0.1').pathname);}catch{response.writeHead(400);response.end();return;}
 const site=path.startsWith('/site/'),folder=site?resolve(root,'anyvia-site'):web;
 const file=resolve(folder,'.'+(site?path.slice(5):path)),child=relative(folder,file);
 try{if(isAbsolute(child)||child.startsWith('..')||!statSync(file).isFile())throw new Error('Not a public file');response.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});response.end(readFileSync(file));}catch{response.writeHead(404);response.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const url=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true});
const paths=['/site/index.html','/site/guide.html','/site/404.html','/owner/index.html','/device/index.html','/execution/index.html','/owner/offline/index.html'];
try{
 for(const theme of ['light','dark']){
  const context=await browser.newContext({viewport:{width:1440,height:1000},colorScheme:theme});
  await context.addInitScript(theme=>{globalThis.localStorage.setItem('anyvia-theme',theme);globalThis.localStorage.setItem('octoooo.skin',theme);},theme);
  for(const path of paths){
   const page=await context.newPage();page.on('pageerror',error=>errors.push({theme,path,error:error.message}));
   await page.goto(url+path);await page.waitForLoadState('load');
   if(path.startsWith('/owner/index')||path.startsWith('/device/index'))await page.waitForFunction(theme=>globalThis.document.documentElement.dataset.skin===theme,theme);
   const expected=palette[theme];
   const colors=await page.locator('body').evaluate(node=>{const body=globalThis.getComputedStyle(node),canvas=body.backgroundColor==='rgba(0, 0, 0, 0)'?globalThis.getComputedStyle(globalThis.document.documentElement).backgroundColor:body.backgroundColor;return {background:canvas,color:body.color};});
   assert.equal(colors.background,rgb(expected.canvas),`${theme}/${path}: canvas`);assert.equal(colors.color,rgb(expected.text),`${theme}/${path}: text`);
   const chrome=page.locator('meta[name="theme-color"]');if(await chrome.count())assert.equal((await chrome.getAttribute('content')).toUpperCase(),expected.canvas.toUpperCase(),`${theme}/${path}: browser chrome`);
   const mark=page.locator('.anyvia-site-mark:visible img:visible,.anyvia-brand-mark:visible img:visible').first();
   if(await mark.count()){assert((await mark.getAttribute('class')).includes(theme==='dark'?'reverse':'color'),`${theme}/${path}: logo variant`);assert.equal(await mark.evaluate(node=>globalThis.getComputedStyle(node).filter),'none');}
   const primary=page.locator('.button-primary:visible').first();
   if(await primary.count()){
    await primary.scrollIntoViewIfNeeded();await page.mouse.move(0,0);
    assert.equal(await primary.evaluate(node=>globalThis.getComputedStyle(node).backgroundColor),rgb(expected.action));
    await primary.hover();await page.waitForTimeout(250);assert.equal(await primary.evaluate(node=>globalThis.getComputedStyle(node).backgroundColor),rgb(expected.actionHover));
    await page.mouse.down();await page.waitForTimeout(250);assert.equal(await primary.evaluate(node=>globalThis.getComputedStyle(node).backgroundColor),rgb(expected.actionPressed));
    // Move away before releasing so link activation does not navigate the fixture.
    await page.mouse.move(0,0);await page.mouse.up();
    await page.keyboard.press('Tab');await primary.focus();const focus=await primary.evaluate(node=>({width:globalThis.getComputedStyle(node).outlineWidth,color:globalThis.getComputedStyle(node).outlineColor}));assert(parseFloat(focus.width)>=2);assert.equal(focus.color,rgb(expected.focus));
   }
   const name=path.replaceAll('/','-').replace(/^-/,'').replace('.html','');
   await page.screenshot({path:resolve(output,`${theme}-${name}.png`),fullPage:true});
   records.push({theme,path,colors,logo:await mark.count(),passed:true});await page.close();
  }
  await context.close();
 }
 assert.deepEqual(errors,[]);writeFileSync(resolve(output,'surface-palette-results.json'),JSON.stringify({passed:true,web,records,errors},null,2));
 console.log(JSON.stringify({passed:true,pages:paths.length*2,contrastChecks:records.length-paths.length*2,web}));
}catch(error){writeFileSync(resolve(output,'surface-palette-failure.json'),JSON.stringify({passed:false,error:error.stack,records,errors},null,2));throw error;}
finally{await browser.close();await new Promise(done=>server.close(done));}
