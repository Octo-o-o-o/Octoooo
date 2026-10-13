import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {webkit} from '../Anyvia/node_modules/playwright/index.mjs';
const [executable,output]=process.argv.slice(2);assert(executable&&output&&!existsSync(output));
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const wav=Buffer.alloc(32044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(32000,40);
for(let i=0;i<16000;i++)wav.writeInt16LE(Math.round(1000*Math.sin(i*2*Math.PI*200/16000)),44+i*2);
const server=createServer((request,response)=>{
 response.setHeader('Cache-Control','no-store');
 if(request.url==='/tone.wav'){response.setHeader('Content-Type','audio/wav');response.end(wav);return;}
 response.setHeader('Content-Type','text/html;charset=utf-8');
 response.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; media-src 'self'"+(request.url==='/csp'?'':" blob:")+"; frame-src 'self'; object-src 'none'; base-uri 'none'");
 response.end('<!doctype html><html><meta charset="utf-8"><title>公开音频验收夹具</title><button id="go">播放公开夹具</button><audio muted controls></audio></html>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const rows=[];let browser;
async function run(name,operation){const start=performance.now();try{const evidence=await operation();rows.push({name,status:'PASS',seconds:(performance.now()-start)/1000,evidence});}catch(error){rows.push({name,status:'FAIL',seconds:(performance.now()-start)/1000,error:String(error)});}}
async function prepare(target,kind,externalSource=null){
 await target.evaluate(async({kind,externalSource})=>{
  const audio=document.querySelector('audio'),events=[],times=[],violations=[];
  const ordinary=new Uint8Array(await(await fetch('/tone.wav')).arrayBuffer());
  // RIFF JUNK 补齐总文件字节数，PCM 始终为真实的一秒，边界控制保持同一合法格式。
  const padded=length=>{const data=new Uint8Array(length),view=new DataView(data.buffer),junk=length-32052;data.set(ordinary.subarray(0,36));view.setUint32(4,length-8,true);data.set([74,85,78,75],36);view.setUint32(40,junk,true);const start=44+junk;data.set([100,97,116,97],start);view.setUint32(start+4,32000,true);data.set(ordinary.subarray(44),start+8);return data;};
  const bytes=kind==='oversize'?padded(64*1024*1024+2):kind==='exact-limit'||kind==='replace-at-loadstart'||kind==='destroy-loading-frame'?padded(64*1024*1024):kind==='below-limit'?padded(64*1024*1024-2):kind==='invalid'?new TextEncoder().encode('invalid audio data'):ordinary;
  const ownURLs=[],make=data=>{const url=URL.createObjectURL(new Blob([data],{type:'audio/wav'}));ownURLs.push(url);return url;};
  const source=externalSource??(kind==='http'?location.origin+'/tone.wav':make(bytes));
  if(kind==='revoked')URL.revokeObjectURL(source);
  const state=window.__media={events,times,violations,promises:[],source,replacement:null,finished:false,cutover:null,ownURLs,fixtureBytes:bytes.length,started:performance.now()};
  const sample=setInterval(()=>times.push({time:audio.currentTime,at:performance.now(),ended:audio.ended,src:audio.currentSrc}),10);state.sample=sample;
  for(const type of ['loadstart','loadedmetadata','canplay','play','playing','timeupdate','ended','error','abort','emptied'])audio.addEventListener(type,()=>events.push({type,time:audio.currentTime,at:performance.now(),src:audio.currentSrc,readyState:audio.readyState,error:audio.error?.code??null}));
  document.addEventListener('securitypolicyviolation',event=>violations.push({directive:event.violatedDirective,blockedURI:event.blockedURI}));
  const attempt=label=>audio.play().then(()=>state.promises.push({label,state:'resolved'}),error=>state.promises.push({label,state:'rejected',name:error.name}));
  const replace=()=>{state.cutover={readyState:audio.readyState,src:audio.currentSrc,at:performance.now(),metadata:events.some(e=>e.type==='loadedmetadata')};state.replacement=make(ordinary);audio.src=state.replacement;attempt('replacement');};
  if(kind==='replace-at-loadstart')audio.addEventListener('loadstart',replace,{once:true});
  if(kind==='replace-after-metadata')audio.addEventListener('loadedmetadata',replace,{once:true});
  audio.addEventListener('ended',()=>{state.finished=true;clearInterval(sample);});
  document.querySelector('#go').onclick=()=>{audio.src=source;attempt('first');};
 },{kind,externalSource});
}
async function snapshot(target){return target.evaluate(()=>{const audio=document.querySelector('audio'),state=window.__media;clearInterval(state.sample);return {currentSrc:audio.currentSrc,duration:audio.duration,currentTime:audio.currentTime,error:audio.error?.code??null,readyState:audio.readyState,ended:audio.ended,...state};});}
async function release(target){await target.evaluate(()=>{const state=window.__media;if(state){clearInterval(state.sample);document.querySelector('audio')?.pause();for(const url of state.ownURLs)URL.revokeObjectURL(url);}});}
async function positive(target,kind){
 await prepare(target,kind);await target.click('#go');await target.waitForFunction(()=>window.__media.finished,{},{timeout:5000});const state=await snapshot(target);
 assert(state.ended);assert.equal(state.error,null);assert(!state.events.some(e=>e.type==='error'));assert(state.duration>0.9&&state.duration<1.1);assert.equal(state.events.filter(e=>e.type==='ended').length,1);
 const src=state.replacement??state.source,events=state.events.filter(e=>e.src===src),advances=state.times.filter(t=>t.src===src&&!t.ended&&t.time>0.05);
 assert(events.findIndex(e=>e.type==='loadedmetadata')>=0);assert(events.findIndex(e=>e.type==='playing')>events.findIndex(e=>e.type==='loadedmetadata'));assert(events.findIndex(e=>e.type==='ended')>events.findIndex(e=>e.type==='playing'));
 assert(advances.length>=3);let increases=0;for(let i=1;i<advances.length;i++)if(advances[i].time>advances[i-1].time&&advances[i].at>advances[i-1].at)increases++;assert(increases>=3);
 assert(state.promises.some(p=>p.state==='resolved'&&p.label===(state.replacement?'replacement':'first')));
 if(state.replacement){const first=state.promises.filter(p=>p.label==='first');assert.equal(first.length,1);if(kind==='replace-at-loadstart'){assert.equal(first[0].state,'rejected');assert.equal(first[0].name,'AbortError');}assert.equal(state.currentSrc,state.replacement);assert.equal(state.cutover.src,state.source);if(kind==='replace-at-loadstart'){assert.equal(state.cutover.readyState,0);assert.equal(state.cutover.metadata,false);}else assert(state.cutover.metadata);assert(!state.events.some(e=>e.at>state.cutover.at&&e.src===state.source&&['playing','ended','error'].includes(e.type)));}
 return state;
}
async function negative(target,kind,externalSource=null){
 await prepare(target,kind,externalSource);await target.click('#go');await target.waitForFunction(()=>window.__media.promises.some(p=>p.state==='rejected')&&document.querySelector('audio').error,{},{timeout:5000});const state=await snapshot(target);
 assert.equal(state.currentTime,0);assert(!state.ended);assert(!state.events.some(e=>['loadedmetadata','playing','ended'].includes(e.type)));assert(state.error);if(kind==='csp')assert(state.violations.some(v=>v.directive.startsWith('media-src')));if(externalSource)assert.equal(state.source,externalSource);return state;
}
try{
 browser=await webkit.launch({headless:true,executablePath:executable});
 const context=await browser.newContext();
 for(const kind of ['http','blob','below-limit','exact-limit','replace-at-loadstart','replace-after-metadata','csp','revoked','invalid','oversize'])await run(kind,async()=>{const page=await context.newPage();try{await page.goto(origin+(kind==='csp'?'/csp':'/'));return await(['http','blob','below-limit','exact-limit','replace-at-loadstart','replace-after-metadata'].includes(kind)?positive(page,kind):negative(page,kind));}finally{await release(page);await page.close();}});
 await run('cross-origin-blob-rejected',async()=>{const owner=await context.newPage(),receiver=await context.newPage();try{await owner.goto(origin);const url=await owner.evaluate(async()=>URL.createObjectURL(new Blob([await(await fetch('/tone.wav')).arrayBuffer()],{type:'audio/wav'})));await receiver.goto(origin.replace('127.0.0.1','localhost'));return await negative(receiver,'blob',url);}finally{await owner.close();await receiver.close();}});
 await run('separate-context-blob-rejected',async()=>{const second=await browser.newContext(),owner=await context.newPage(),receiver=await second.newPage();try{await owner.goto(origin);const url=await owner.evaluate(async()=>URL.createObjectURL(new Blob([await(await fetch('/tone.wav')).arrayBuffer()],{type:'audio/wav'})));await receiver.goto(origin);return await negative(receiver,'blob',url);}finally{await owner.close();await second.close();}});
 await run('destroy-real-loading-same-origin-frame-survivor',async()=>{
  const page=await context.newPage(),sentinel=randomUUID(),crashes=[];page.on('crash',()=>crashes.push('crash'));
  try{await page.goto(origin);await page.evaluate(({origin,sentinel})=>{window.__sentinel=sentinel;const frame=document.createElement('iframe');frame.id='dying';frame.src=origin;document.body.append(frame);},{origin,sentinel});const frame=await(await page.waitForSelector('#dying')).contentFrame();await frame.waitForSelector('#go');await prepare(frame,'destroy-loading-frame');
   // 父页在真实 loadstart 回调同步移除同源子 frame；没有重建存活页或浏览器上下文。
   await frame.evaluate(()=>{const audio=document.querySelector('audio');audio.addEventListener('loadstart',()=>{parent.__destroyEvidence={readyState:audio.readyState,src:audio.currentSrc,metadata:window.__media.events.some(e=>e.type==='loadedmetadata')};parent.document.querySelector('#dying').remove();},{once:true});});
   await page.locator('#dying').scrollIntoViewIfNeeded();const box=await frame.locator('#go').boundingBox();assert(box);await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
   await page.waitForFunction(()=>window.__destroyEvidence,{},{timeout:5000});const state=await page.evaluate(()=>({sentinel:window.__sentinel,destroy:window.__destroyEvidence}));assert.equal(state.sentinel,sentinel);assert.equal(state.destroy.readyState,0);assert.equal(state.destroy.metadata,false);assert(state.destroy.src.startsWith('blob:'));assert.deepEqual(crashes,[]);const playback=await positive(page,'blob');assert.equal(await page.evaluate(()=>window.__sentinel),sentinel);assert.deepEqual(crashes,[]);return {state,playback,sameSurvivorPage:true};
  }finally{await page.close();}
 });
 await context.close();
}catch(error){rows.push({name:'browser-launch-or-harness',status:'FAIL',error:String(error)});}
finally{
 try{await browser?.close();}catch(error){rows.push({name:'browser-cleanup',status:'FAIL',error:String(error)});}
 try{server.closeAllConnections();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}catch(error){rows.push({name:'server-cleanup',status:'FAIL',error:String(error)});}
}
writeFileSync(output,JSON.stringify({node:process.execPath,version:process.version,executable,executableSHA256:existsSync(executable)?hash(executable):null,harnessSHA256:hash(fileURLToPath(import.meta.url)),toneBytes:wav.length,toneSHA256:createHash('sha256').update(wav).digest('hex'),rows},null,2),{flag:'wx'});
process.exitCode=rows.length!==13||rows.some(row=>row.status!=='PASS')?1:0;
