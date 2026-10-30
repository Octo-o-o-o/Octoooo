import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright';
import { owner, r6Gateway } from '../../../tests/helpers/r6-gateway.js';
import { fixtureBoundary } from '../../../tests/helpers/personal-write-fixture.js';
import { applyPlaywrightBrowsersPath } from '../../../src/test-support/browser-diagnostics.js';
applyPlaywrightBrowsersPath();
const pause=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
const results:unknown[]=[];
for(const candidate of ['baseline','candidate']){
 const root=resolve(candidate==='baseline'?'test-results/ux-performance/baseline-source/dist/owner':'apps/web/dist/owner');
 for(let run=0;run<3;run++){
  const server=createServer((request,response)=>{const file=resolve(root,'.'+(request.url==='/'?'/index.html':request.url!));const child=relative(root,file);if(child.startsWith('..')||isAbsolute(child)){response.writeHead(404).end();return;}try{response.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');response.setHeader('Cache-Control','no-store');response.end(readFileSync(file));}catch{response.writeHead(404).end();}});
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const gateway=await r6Gateway(undefined,{allowedOrigins:[url]});const browser=await chromium.launch({headless:true});
  try{
   const init=await gateway.request('/v3/owner/personal/vault',owner,'POST',{action:'initialize',passphrase:'PUBLIC performance probe recovery phrase'});if(init.status!==200)throw new Error('fixture initialize failed');
   for(let index=0;index<25;index++){
    const saved=await gateway.request('/v3/owner/personal/records',owner,'POST',{expected:fixtureBoundary(gateway),record:{spaceId:'unified',kind:'fact',semanticKey:`PUBLIC-perf-${index}`,text:index===4?'PUBLIC unique match':'PUBLIC synthetic record',source:{namespace:'perf-probe',eventId:`perf-${index}`,revision:1,actor:'owner',derivedFrom:[]},purposes:['delivery'],validUntil:null,caseId:null}});if(saved.status!==201)throw new Error('fixture record failed');
   }
   const page=await browser.newPage();page.setDefaultTimeout(15000);
   const searches:Array<{state:string;elapsedMs:number}>=[];let start=0;
   page.on('response',async response=>{if(new URL(response.url()).pathname.endsWith('/record-search')){try{const body=await response.json();searches.push({state:body.state,elapsedMs:performance.now()-start});}catch{/* A canceled probe response has no JSON result to record. */}}});
   await page.goto(url);await page.getByLabel('Gateway 地址').fill(gateway.url);await page.getByRole('button',{name:'连接',exact:true}).click();await page.getByLabel('Owner Token').fill(owner);await page.getByRole('button',{name:'解锁',exact:true}).click();
   start=performance.now();await page.getByRole('button',{name:'我的资料',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.personal-records article').length===20);const coldMs=performance.now()-start;
   // A fixed per-request wait models latency, never changes server responses.
   await page.route('**/v3/**',async route=>{await pause(120);await route.continue();});
   const calls:string[]=[];page.on('request',request=>{if(request.method()==='GET'&&new URL(request.url()).pathname.startsWith('/v3/'))calls.push(new URL(request.url()).pathname);});
   await page.getByLabel('搜索正文或主题',{exact:true}).fill('unique');const warmStart=performance.now();await page.getByRole('button',{name:'搜索资料',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.personal-records article').length===1);const warmMs=performance.now()-warmStart;
   results.push({candidate,run,coldMs,warmMs,latencyPerRequestMs:120,calls,searches});
   console.log(JSON.stringify({candidate,run,coldMs:Math.round(coldMs),warmMs:Math.round(warmMs),calls}));
  }finally{await browser.close();await gateway.close();server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));}
 }
}
writeFileSync(resolve('test-results/ux-performance/browser-probe.json'),JSON.stringify({runtime:process.version,results},null,2));
