import {createRequire} from 'node:module';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync,cpSync,symlinkSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';

const root=resolve(import.meta.dirname,'..'), out=join(root,'test-results/ai-native-focus');
mkdirSync(out,{recursive:true});
const require=createRequire(import.meta.url);
// Use installed package bytes without repairing unrelated broken workspace links.
function pkg(name){
  try{return dirname(require.resolve(`${name}/package.json`));}catch{ /* Fall back to the installed pnpm store below. */ }
  const prefix=name.replaceAll('/','+')+'@';
  const entry=readdirSync(join(root,'node_modules/.pnpm')).find(x=>x.startsWith(prefix)&&existsSync(join(root,'node_modules/.pnpm',x,'node_modules',name,'package.json')));
  if(!entry)throw Error(`Missing installed dependency: ${name}`);
  return join(root,'node_modules/.pnpm',entry,'node_modules',name);
}
const aliases={react:pkg('react'),'react-dom':pkg('react-dom'),scheduler:pkg('scheduler'),
  '@anyvia/client':join(root,'packages/client/src/client.ts'),
  '@anyvia/client/session':join(root,'packages/client/src/session.ts'),
  '@anyvia/client/presentation':join(root,'packages/client/src/presentation.ts'),
  '@anyvia/contracts/browser':join(root,'protocol/generated/browser/index.js'),
  '@anyvia/contracts/browser/r6':join(root,'protocol/generated/browser/r6.js'),
  '@anyvia/contracts/browser/owner':join(root,'protocol/generated/browser/owner.js'),
  '@anyvia/contracts/resources':join(root,'protocol/generated/node/resources.js')};
const dependencies=Object.fromEntries(['react','react-dom','esbuild','typescript'].map(name=>[name,{path:pkg(name),version:JSON.parse(readFileSync(join(pkg(name),'package.json'),'utf8')).version}]));
writeFileSync(join(out,'dependencies.json'),JSON.stringify(dependencies,null,2));
const mode=process.argv[2]??'build';
if(mode==='production'){
  const candidate=join(out,'production-'+Date.now()),web=join(candidate,'apps/web');
  mkdirSync(web,{recursive:true});
  for(const file of ['src','device','owner','public','legacy','vite.config.ts','draft-offline-plugin.ts','package.json'])cpSync(join(root,'apps/web',file),join(web,file),{recursive:true});
  writeFileSync(join(candidate,'package.json'),'{"type":"module","private":true}');
  const packages={vite:pkg('vite'),react:pkg('react'),'react-dom':pkg('react-dom'),scheduler:pkg('scheduler'),'pdfjs-dist':pkg('pdfjs-dist'),'@simplewebauthn/browser':pkg('@simplewebauthn/browser'),'@anyvia/client':join(root,'packages/client'),'@anyvia/contracts':join(root,'protocol')};
  for(const [name,target] of Object.entries(packages)){const link=join(candidate,'node_modules',name);mkdirSync(dirname(link),{recursive:true});symlinkSync(target,link,process.platform==='win32'?'junction':'dir');}
  // Aliases cover imports inside workspace packages whose own links are stale.
  const {build}=await import(new URL('file:///'+join(pkg('vite'),'dist/node/index.js').replaceAll('\\','/')));
  for(const product of ['device','owner'])await build({root:join(web,product),mode:product,configFile:join(web,'vite.config.ts'),resolve:{alias:Object.entries(aliases).sort((a,b)=>b[0].length-a[0].length).map(([find,replacement])=>({find,replacement}))}});
  writeFileSync(join(out,'production-build.json'),JSON.stringify({passed:true,candidate,products:['device','owner'],config:'Unchanged copied project Vite config, installed dependency aliases; original checkout links untouched'},null,2));
  console.log(JSON.stringify({passed:true,candidate}));process.exit(0);
}
if(mode==='typecheck'){
  const paths={};
  for(const name of ['react','react-dom']){const folder=pkg('@types/'+name);paths[name]=[join(folder,'index.d.ts')];paths[name+'/*']=[join(folder,'*')];}
  paths['@anyvia/client']=[join(root,'packages/client/src/client.ts')];paths['@anyvia/client/*']=[join(root,'packages/client/src/*.ts')];
  paths['@anyvia/contracts/browser']=[join(root,'protocol/generated/browser/index.d.ts')];paths['@anyvia/contracts/*']=[join(root,'protocol/generated/node/*.d.ts')];
  for(const name of ['@simplewebauthn/browser','pdfjs-dist']){paths[name]=[pkg(name)];paths[name+'/*']=[join(pkg(name),'*')];}
  const config={extends:join(root,'apps/web/tsconfig.json'),compilerOptions:{types:[],paths,ignoreDeprecations:'6.0'},include:[join(root,'apps/web/src/**/*.ts'),join(root,'apps/web/src/**/*.tsx'),join(out,'env.d.ts')]};
  writeFileSync(join(out,'env.d.ts'),'interface ImportMeta { readonly env: {readonly PROD:boolean} }\ndeclare module "*.svg" {const value:string;export default value;}\n');
  writeFileSync(join(out,'tsconfig.json'),JSON.stringify(config,null,2));
  const compiler=JSON.parse(readFileSync(join(pkg('typescript'),'package.json'),'utf8'));
  const compilerBin=typeof compiler.bin==='string'?compiler.bin:compiler.bin.tsc??compiler.bin.tsc6;
  if(!compilerBin)throw Error('Installed TypeScript package does not provide a compiler');
  const result=spawnSync(process.execPath,[join(pkg('typescript'),compilerBin),'-p',join(out,'tsconfig.json')],{encoding:'utf8',timeout:60000});
  writeFileSync(join(out,'typecheck.log'),(result.stdout??'')+(result.stderr??''));console.log(result.stdout,result.stderr);process.exit(result.status??1);
}
if(mode==='build'){
  const {build}=require(join(pkg('esbuild'),'lib/main.js'));
  for(const [name,entry] of [['owner-fixture','tests/fixtures/ai-native-owner.tsx'],['fixture','tests/fixtures/ai-native-focus.tsx'],['device','apps/web/src/device/main.tsx'],['integration','apps/web/src/device/main.tsx']]){
    const transport=join(root,'tests/fixtures/ai-native-device-transport.ts');
    const selectedAliases=name==='integration'?{...aliases,'@anyvia/client':transport,'@anyvia/client/session':transport,'@anyvia/client/presentation':transport}:aliases;
    await build({absWorkingDir:root,entryPoints:[entry],bundle:true,format:'esm',jsx:'automatic',alias:selectedAliases,outfile:join(out,name+'.js'),sourcemap:true,plugins:[{name:'fixture-unused-pdf-worker',setup(b){b.onResolve({filter:/pdf[.]worker.*[?]url$/},()=>({path:'fixture-unused-pdf-worker',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export default null'}));}}],define:{'process.env.NODE_ENV':'"production"','import.meta.env.PROD':'false'}});
    writeFileSync(join(out,name+'.html'),`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Anyvia · ${name}</title><link rel="stylesheet" href="${name}.css"><div id="root"></div><script type="module" src="${name}.js"></script></html>`);
  }
  console.log('Built real device entry and component fixture; deployment/service-worker build not claimed.');process.exit(0);
}
if(mode!=='browser')throw Error('Expected build, typecheck or browser');
const {chromium}=process.env.ANYVIA_PLAYWRIGHT_PATH ? require(process.env.ANYVIA_PLAYWRIGHT_PATH) : require('playwright');
const server=createServer((req,res)=>{const name=new URL(req.url,'http://localhost').pathname.slice(1);if(!/^[a-z-]+\.(?:html|js|css|map)$/.test(name)){res.writeHead(404).end();return;}try{res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html');res.end(readFileSync(join(out,name)));}catch{res.writeHead(404).end();}});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const browser=await chromium.launch({headless:true,...(process.env.ANYVIA_CHROME_PATH?{executablePath:process.env.ANYVIA_CHROME_PATH}:{})});
const checks=[],errors=[];
async function check(name,work){await work();checks.push(name);}
const page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(7000);
await page.addInitScript(()=>{
  window.captureFixture={stops:0,closes:0};
  Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>window.captureFixture.stops++}]})}});
  window.AudioContext=class {sampleRate=16000;state='running';destination={};audioWorklet={addModule:async()=>{}};createMediaStreamSource(){return {connect:node=>node,disconnect(){}};}createGain(){return {gain:{value:0},connect(){},disconnect(){}};}async resume(){}async close(){this.state='closed';window.captureFixture.closes++;}};
  window.AudioWorkletNode=class {port={onmessage:null,close(){}};constructor(){setTimeout(()=>this.port.onmessage?.({data:new Float32Array(16000)}),20);}connect(node){return node;}disconnect(){}};
});
const url=`http://127.0.0.1:${server.address().port}/fixture.html`;
async function fresh(){await page.goto(url);await page.getByRole('heading',{name:'接着，说。'}).waitFor();await page.getByRole('option',{name:'书房调整',exact:true}).waitFor({state:'attached'});}
try{
 await fresh();
 await check('No default target or automatic submission',async()=>{assert.equal(await page.getByLabel('本次交给').inputValue(),'');assert(await page.getByRole('button',{name:'发送这一句'}).isDisabled());assert.equal(await page.evaluate(()=>focusFixture.calls.length),0);});
 await check('Independent drafts across explicit targets',async()=>{await page.getByLabel('本次交给').selectOption('a');await page.getByLabel('核对文字后发送').fill('书房草稿');await page.getByLabel('本次交给').selectOption('b');assert.equal(await page.getByLabel('核对文字后发送').inputValue(),'');await page.getByLabel('核对文字后发送').fill('书店草稿');await page.getByLabel('本次交给').selectOption('a');assert.equal(await page.getByLabel('核对文字后发送').inputValue(),'书房草稿');});
 await check('Double click dispatches once and binds exact target',async()=>{await page.getByRole('button',{name:'发送这一句'}).evaluate(el=>{el.click();el.click();});await page.getByText('请求已保存，请刷新查看最新回执。').waitFor();const calls=await page.evaluate(()=>focusFixture.calls);assert.equal(calls.length,1);assert.equal(calls[0].session_id,'a');assert.equal(calls[0].text,'书房草稿');});
 await check('Unknown delivery queries original ID then explicitly retries same payload',async()=>{await page.evaluate(()=>focusFixture.fail=true);await page.getByLabel('核对文字后发送').fill('不要重复执行');await page.getByRole('button',{name:'发送这一句'}).click();await page.getByText(/响应中断，结果未知/).waitFor();assert.equal(await page.getByRole('button',{name:'使用原请求重试'}).count(),0);await page.getByRole('button',{name:'核对回执'}).click();await page.getByRole('button',{name:'使用原请求重试'}).waitFor();await page.evaluate(()=>focusFixture.fail=false);await page.getByRole('button',{name:'使用原请求重试'}).click();await page.getByText('请求已保存，请刷新查看最新回执。').waitFor();const state=await page.evaluate(()=>focusFixture);assert.equal(state.calls.length,3);assert.deepEqual(state.calls[1],state.calls[2]);assert.equal(state.receiptIds.at(-1),state.calls[1].request_id);});
 await fresh();
 await check('Late queue result cannot cross selected session',async()=>{await page.evaluate(()=>focusFixture.slow=true);await page.getByLabel('本次交给').selectOption('a');await page.waitForFunction(()=>!!focusFixture.resolveQueue);await page.getByLabel('本次交给').selectOption('b');await page.getByText('b 的真实组件夹具回执',{exact:true}).waitFor();await page.evaluate(()=>focusFixture.resolveQueue());await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.equal(await page.getByText('a 的真实组件夹具回执',{exact:true}).count(),0);});
 await check('Paused destination cannot record or send',async()=>{await page.getByLabel('本次交给').selectOption('paused');assert(await page.getByRole('button',{name:'开始录音'}).isDisabled());assert(await page.getByRole('button',{name:'发送这一句'}).isDisabled());});
 await check('Receipt refresh observes remote resume and pause',async()=>{await page.evaluate(()=>focusFixture.pausedOverride.paused=0);await page.getByRole('button',{name:'核对回执'}).click();await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='开始录音').disabled);await page.getByLabel('核对文字后发送').fill('恢复后继续');assert(!(await page.getByRole('button',{name:'发送这一句'}).isDisabled()));await page.evaluate(()=>focusFixture.pausedOverride.paused=1);await page.getByRole('button',{name:'核对回执'}).click();await page.getByText('此会话已暂停，请回原端处理；不会换用另一个会话。').waitFor();assert(await page.getByRole('button',{name:'发送这一句'}).isDisabled());assert(await page.getByRole('button',{name:'开始录音'}).isDisabled());});
 await fresh();await page.getByLabel('本次交给').selectOption('a');
 await check('Transcription appends to existing draft and never submits',async()=>{await page.getByLabel('核对文字后发送').fill('已有文字');await page.getByRole('button',{name:'开始录音'}).click();await page.getByRole('button',{name:'停止并识别'}).waitFor();await page.waitForTimeout(60);await page.getByRole('button',{name:'停止并识别'}).click();await page.waitForFunction(()=>!!focusFixture.resolveText);await page.evaluate(()=>focusFixture.resolveText('语音新增'));await page.getByRole('button',{name:'开始录音'}).waitFor();assert.equal(await page.getByLabel('核对文字后发送').inputValue(),'已有文字\n语音新增');assert.equal(await page.evaluate(()=>focusFixture.calls.length),0);});
 await check('Blur stops recording hardware',async()=>{await page.getByRole('button',{name:'开始录音'}).click();await page.getByRole('button',{name:'停止并识别'}).waitFor();const before=await page.evaluate(()=>captureFixture.stops);await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await page.getByRole('button',{name:'开始录音'}).waitFor();assert((await page.evaluate(()=>captureFixture.stops))>before);});
 await check('Target switch cancels late transcription',async()=>{await page.evaluate(()=>focusFixture.resolveText=null);await page.getByRole('button',{name:'开始录音'}).click();await page.getByRole('button',{name:'停止并识别'}).waitFor();await page.waitForTimeout(60);await page.getByRole('button',{name:'停止并识别'}).click();await page.waitForFunction(()=>!!focusFixture.resolveText);await page.getByLabel('本次交给').selectOption('b');await page.evaluate(()=>focusFixture.resolveText('迟到的旧会话文字'));assert(await page.evaluate(()=>focusFixture.aborted));assert.equal(await page.getByLabel('核对文字后发送').inputValue(),'');});
 await check('Permission completing after blur releases the acquired microphone',async()=>{await page.evaluate(()=>navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>window.resolvePermission=resolve));await page.getByRole('button',{name:'开始录音'}).click();await page.getByText('等待麦克风许可…').waitFor();const before=await page.evaluate(()=>captureFixture.stops);await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await page.evaluate(()=>window.resolvePermission({getTracks:()=>[{stop:()=>captureFixture.stops++}]}));await page.waitForFunction(before=>captureFixture.stops>before,before);assert.equal(await page.getByRole('button',{name:'停止并识别'}).count(),0);});
 await fresh();await page.getByLabel('本次交给').selectOption('a');
 await check('Unmount releases recording and cannot submit',async()=>{await page.getByRole('button',{name:'开始录音'}).click();await page.getByRole('button',{name:'停止并识别'}).waitFor();await page.getByRole('button',{name:'切换挂载'}).click();await page.getByText('已离开会话').waitFor();assert((await page.evaluate(()=>captureFixture.stops))>0);assert.equal(await page.evaluate(()=>focusFixture.calls.length),0);await page.getByRole('button',{name:'切换挂载'}).click();await page.getByRole('heading',{name:'接着，说。'}).waitFor();});
 await page.getByLabel('本次交给').selectOption('a');
 await check('Reload preserves unresolved request ID and never auto-resends',async()=>{await page.evaluate(()=>focusFixture.fail=true);await page.getByLabel('核对文字后发送').fill('未决请求');await page.getByRole('button',{name:'发送这一句'}).click();await page.getByText(/响应中断，结果未知/).waitFor();const id=await page.evaluate(()=>focusFixture.calls[0].request_id);await page.reload();await page.getByRole('button',{name:'使用原请求重试'}).waitFor();assert.equal(await page.evaluate(()=>focusFixture.calls.length),0);assert.equal(await page.evaluate(()=>focusFixture.receiptIds[0]),id);await page.getByRole('button',{name:'使用原请求重试'}).click();await page.getByText('请求已保存，请刷新查看最新回执。').waitFor();assert.equal(await page.evaluate(()=>focusFixture.calls[0].request_id),id);});
 await check('Layout: mobile, tablet, desktop and 200% text',async()=>{for(const width of [320,390,820,1440]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(out,`focus-${width}.png`),fullPage:true});}await page.setViewportSize({width:320,height:900});await page.evaluate(()=>document.documentElement.style.fontSize='32px');assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.evaluate(()=>document.documentElement.style.fontSize='');});
 await check('Mobile microphone is above the fold',async()=>{await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,0));const box=await page.getByRole('button',{name:'开始录音'}).boundingBox();assert(box.y+box.height<844);});
 await page.addInitScript(()=>sessionStorage.setItem('anyvia.gateway.v1',location.origin));
 const integration=url.replace('fixture.html','integration.html?experience=focus#inbox');
 const speech=(intent='auto')=>({type:'presentation.speech',intent,job_id:'hitl-fixture',client_generation:1,generation:1,opaque_ref:'fixture',origin:{conversation:'fixture',turn:crypto.randomUUID(),result_kind:'reply'}});
 await check('Entering Now stops active playback; auto and HITL stay silent',async()=>{
   await page.goto(integration);await page.getByRole('heading',{name:'收件箱',exact:true}).waitFor();
   await page.waitForFunction(()=>presentationFixture.subscribers()===1);
   await page.evaluate(value=>presentationFixture.emit(value),speech());await page.waitForFunction(()=>presentationFixture.plays===1);
   await page.locator('[data-nav="now"]').click();await page.getByRole('heading',{name:'接着，说。'}).waitFor();
   assert.equal(await page.evaluate(()=>presentationFixture.subscribers()),0);assert((await page.evaluate(()=>presentationFixture.pauses))>0);
   await page.evaluate(value=>presentationFixture.emit(value),speech());await page.evaluate(value=>presentationFixture.emit(value),speech('hitl'));
   assert.equal(await page.evaluate(()=>presentationFixture.plays),1);assert.equal(await page.locator('.product-nav').count(),0);
   await page.getByRole('button',{name:'其他功能',exact:true}).click();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');assert(await page.getByRole('button',{name:'其他功能',exact:true}).evaluate(el=>el===document.activeElement));
 });
 await check('In-flight audio cannot play after entering Now',async()=>{
   await page.goto(integration.replace('#inbox','&scenario=inflight#inbox'));await page.getByRole('heading',{name:'收件箱',exact:true}).waitFor();await page.waitForFunction(()=>presentationFixture.subscribers()===1);
   await page.evaluate(()=>presentationFixture.hold=true);await page.evaluate(value=>presentationFixture.emit(value),speech());await page.waitForFunction(()=>!!presentationFixture.release);
   await page.locator('[data-nav="now"]').click();await page.getByRole('heading',{name:'接着，说。'}).waitFor();await page.evaluate(()=>presentationFixture.release());await page.waitForFunction(()=>presentationFixture.cancelled>0);assert.equal(await page.evaluate(()=>presentationFixture.plays),0);
 });
 await check('Existing default entry remains Inbox',async()=>{await page.goto(url.replace('fixture.html','integration.html'));await page.getByRole('heading',{name:'收件箱',exact:true}).waitFor();assert.equal(await page.locator('[data-nav="now"]').count(),0);});
 await check('Owner focus requires explicit case and performs no writes',async()=>{
   await page.goto(url.replace('fixture.html','owner-fixture.html'));await page.getByRole('button',{name:/把语音入口放在第一位/}).waitFor();
   assert.equal(await page.getByRole('button',{name:'接续这件事',exact:true}).count(),0);
   await page.getByRole('button',{name:/把语音入口放在第一位/}).click();await page.getByRole('button',{name:'接续这件事',exact:true}).click();
   assert.deepEqual(await page.evaluate(()=>ownerFocusFixture.opened),['case-a']);assert.equal(await page.evaluate(()=>ownerFocusFixture.writes),0);
 });
 await check('Comparison binds explicit versions and verifies bytes before displaying',async()=>{
   assert.equal(await page.evaluate(()=>ownerFocusFixture.downloads.length),0);assert(await page.getByRole('button',{name:'读取并排文字'}).isDisabled());
   await page.getByLabel('左侧版本').selectOption('v1');await page.getByLabel('右侧版本').selectOption('v1');assert(await page.getByRole('button',{name:'读取并排文字'}).isDisabled());
   await page.getByLabel('右侧版本').selectOption('v2');await page.getByRole('button',{name:'读取并排文字'}).click();await page.getByText('新版：先选择目标，再确认发送。',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>ownerFocusFixture.downloads.length),2);assert.equal(await page.evaluate(()=>ownerFocusFixture.writes),0);
 });
 await check('Changing version clears content; hash mismatch discloses no unverified text',async()=>{
   await page.getByLabel('左侧版本').selectOption('v2');assert.equal(await page.getByText('旧版：保持授权边界。',{exact:true}).count(),0);
   await page.getByLabel('左侧版本').selectOption('v1');await page.evaluate(()=>ownerFocusFixture.corrupt=true);await page.getByRole('button',{name:'读取并排文字'}).click();await page.getByRole('alert').filter({hasText:/文件大小与版本记录不符|文件下载不完整|文件校验失败/}).waitFor();assert.equal(await page.locator('.artifact-comparison pre').count(),0);
 });
 await check('Cancelled comparison ignores late bytes',async()=>{
   await page.evaluate(()=>{ownerFocusFixture.corrupt=false;ownerFocusFixture.hold=true;});await page.getByRole('button',{name:'读取并排文字'}).click();await page.waitForFunction(()=>!!ownerFocusFixture.release);
   await page.getByRole('button',{name:'取消读取'}).click();await page.evaluate(()=>ownerFocusFixture.release());await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.equal(await page.locator('.artifact-comparison pre').count(),0);
 });
 await check('Owner and comparison fit phone tablet and desktop widths',async()=>{
   for(const width of [320,390,820,1440]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
   await page.screenshot({path:join(out,'owner-focus-1440.png'),fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(out,'owner-focus-390.png'),fullPage:true});
 });
 await check('Real artifact page retains fixed pair across revision refresh and history paging',async()=>{
   await page.goto(url.replace('fixture.html','owner-fixture.html?artifacts=1'));await page.getByRole('button',{name:'读取成果',exact:true}).click();await page.getByRole('button',{name:'测试成果',exact:true}).click();
   await page.getByLabel('左侧版本').selectOption('v1');await page.getByLabel('右侧版本').selectOption('v2');await page.getByRole('button',{name:'读取并排文字'}).click();await page.locator('.artifact-comparison pre').first().waitFor();
   await page.evaluate(()=>ownerFocusFixture.revision=2);await page.getByRole('button',{name:'测试成果',exact:true}).click();await page.getByRole('button',{name:'更早版本'}).click();
   assert.equal(await page.getByLabel('左侧版本').inputValue(),'v1');assert.equal(await page.getByLabel('右侧版本').inputValue(),'v2');assert.equal(await page.locator('.artifact-comparison pre').count(),2);
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});await page.getByText('请先解锁个人资料并选择空间。').waitFor();assert.equal(await page.locator('.artifact-comparison').count(),0);
 });
 assert.deepEqual(errors,[]);
 writeFileSync(join(out,'browser-results.json'),JSON.stringify({passed:true,browser:browser.version(),checks,errors,evidence:'Real Chromium, real React components; deterministic client and audio capture fixtures, no live Agent/ASR/hardware proof'},null,2));
 console.log(JSON.stringify({passed:true,checks:checks.length,browser:browser.version()}));
}catch(error){writeFileSync(join(out,'browser-failure.json'),JSON.stringify({error:String(error),checks,errors},null,2));await page.screenshot({path:join(out,'failure.png'),fullPage:true});throw error;}
finally{await browser.close();await new Promise(done=>server.close(done));}
