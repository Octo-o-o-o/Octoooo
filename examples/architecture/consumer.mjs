import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = dirname(fileURLToPath(import.meta.resolve('@anyvia/contracts/manifest.json')));
const load = (name) => JSON.parse(readFileSync(join(root,name),'utf8'));
const cases = load('fixtures/architecture/scenarios.json');
const pages = load('fixtures/shared/snapshot-pages.json');
const delta = load('fixtures/shared/delta-read.json');
const now = Date.parse(pages[0].expires_at)-1000;
function materialize(step) {
  const payload=structuredClone(step.op==='delta'?delta:pages[step.index??0]);
  Object.assign(payload,step.patch??{});
  if(step.duplicate) payload.items[1]=structuredClone(payload.items[0]);
  if(step.projection) {
    const item=payload.items[0];
    item.value={...item.value,title:'有敏感事项',body:'有更新',sensitivity:'high',presentation_request:'summary',actions:[]};
    payload.items=[item];payload.total=1;payload.complete=true;payload.next_page=null;payload.cursor=pages[1].cursor;
  }
  return {...step,expect:undefined,payload,now:step.expired?Date.parse(payload.expires_at):now};
}
const requests=[]; const errors=[];
const server=createServer((req,res)=>{
  try {
    const path=new URL(req.url,'http://localhost').pathname;
    if(path.startsWith('/fixture/')) {
      const [, ,id,index]=path.split('/');const scenario=cases.find(c=>c.id===id);
      const step=scenario?.steps[Number(index)];if(!step) {res.writeHead(404);res.end();return;}
      res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');res.end(JSON.stringify(materialize(step)));return;
    }
    let file;
    if(path==='/') file=join(root,'examples/browser/index.html');
    else if(path==='/app.js') file=join(root,'examples/browser/app.js');
    else if(path.startsWith('/contract/') && !path.includes('..')) file=join(root,path.slice('/contract/'.length));
    else {res.writeHead(404);res.end();return;}
    res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.json')?'application/json':'text/html');
    res.end(readFileSync(file));
  } catch {res.writeHead(500);res.end('fixture failure');}
});
let browser;
const results=[];
try {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(undefined)));
  const address=server.address(); assert(address && typeof address !== 'string');
  const base=`http://127.0.0.1:${address.port}`;
  browser=await chromium.launch({headless:true,timeout:20_000});
  const page=await browser.newPage();page.setDefaultTimeout(5_000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{const url=route.request().url();requests.push(url);return url.startsWith(base+'/')?route.continue():route.abort();});
  await page.goto(base,{timeout:10_000});
  await page.waitForFunction(()=>document.querySelector('#state')?.textContent.includes('ready'));
  assert.equal(await page.locator('#state').getAttribute('data-http-fixtures'), String(load('fixtures/architecture/http-responses.json').length));
  for(const scenario of cases) {
    await page.selectOption('#scenario',scenario.id);
    let stepIndex=0;
    for(const step of scenario.steps) {
      await page.click('#next');
      await page.waitForFunction(index=>document.querySelector('#state').getAttribute('data-step')===String(index),stepIndex+1);
      // Each response completes before the next click; the button is enabled only after rendering.
      const state=JSON.parse(await page.textContent('#state'));
      for(const [key,value] of Object.entries(step.expect)) assert.deepEqual(state[key],value,`${scenario.id}/${stepIndex} ${key}`);
      assert.equal(await page.locator('#items li').count(),step.expect.count);
      if(scenario.mode==='restricted-projection' && step.op==='snapshot') {
        assert((await page.textContent('#items')).includes('有敏感事项'));
        assert(!(await page.textContent('#items')).includes('原生合成事项'));
      }
      stepIndex++;
    }
    results.push({id:scenario.id,steps:stepIndex,status:'pass'});
    if(scenario.id==='SYNC-01-atomic-pages-and-read') await page.screenshot({path:'browser-snapshot.png',fullPage:true});
  }
  // Hold an old request across selection changes, including returning to the same ID.
  for (const failure of [false, true]) {
    const id='PROJECTION-01-authorized-summary';
    const url=`${base}/fixture/${id}/0`;
    let release=()=>{};
    const held=new Promise(resolve=>{release=()=>resolve(undefined);});
    let arrived=()=>{};
    const intercepted=new Promise(resolve=>{arrived=()=>resolve(undefined);});
    const handler=async route=>{
      arrived(); await held;
      await route.fulfill({status:failure?503:200,contentType:'application/json',
        body:failure?'{}':JSON.stringify(materialize(cases.find(c=>c.id===id).steps[0]))});
    };
    await page.route(url,handler);
    await page.selectOption('#scenario',id); await page.click('#next'); await intercepted;
    await page.selectOption('#scenario','SYNC-01-atomic-pages-and-read');
    if(failure) await page.selectOption('#scenario',id);
    const before=await page.textContent('#state');
    const response=page.waitForResponse(url); release(); await (await response).finished();
    await page.evaluate(()=>new Promise(resolve=>globalThis.requestAnimationFrame(()=>globalThis.requestAnimationFrame(()=>resolve(undefined)))));
    assert.equal(await page.textContent('#state'),before,`old ${failure?'failure':'success'} must not mutate the new selection`);
    assert.equal(await page.getAttribute('#state','data-step'),'0');
    assert.equal(await page.locator('#next').isEnabled(),true);
    await page.unroute(url,handler);
    results.push({id:`UI-late-${failure?'failure-ABA':'success'}`,steps:1,status:'pass'});
  }
  // Exercise the browser bundle's semantic validator, not just the Node entrypoint.
  assert.equal(await page.evaluate(async()=>{
    const moduleUrl='/contract/browser/index.js'; const api=await import(moduleUrl);
    const value=await (await fetch(api.assetUrl('fixtures/contracts/1.1.0/activity-duplicate-action-ids.json'))).json();
    return api.validateContract('activity',value).errors.some(e=>e.keyword==='uniqueBy');
  }),true);
  assert.deepEqual(errors,[]);assert(requests.every(url=>url.startsWith(base+'/')));
  writeFileSync('browser-results.json',JSON.stringify({results,requests,errors},null,2));
  console.log(JSON.stringify({browser:'pass',scenarios:results.length,steps:results.reduce((n,r)=>n+r.steps,0),externalRequests:0}));
} catch(error) {
  console.error(JSON.stringify({errors,requests})); throw error;
} finally {
  await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
}
