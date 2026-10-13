import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const repo=process.env.OCTO_DEMO_CANDIDATE||process.cwd();
const require=createRequire(path.join(repo,'package.json'));
const {chromium}=require('playwright');
const {Gateway}=await import(pathToFileURL(path.join(repo,'src/gateway.ts')));
const segment=Number(process.argv[2]||1), name=`core-${segment}`;
const out=path.join(root,'docs/recordings');mkdirSync(out,{recursive:true});
const dir=mkdtempSync(path.join(tmpdir(),'octoooo-demo-'));
const ownerToken='demo-only-owner-token-0123456789abcdef',sourceToken='demo-only-source-token-0123456789abcdef';
const config={host:'127.0.0.1',port:0,databasePath:path.join(dir,'state.sqlite'),eventLogPath:path.join(dir,'events.jsonl'),providerInventoryPath:path.join(repo,'devices.yaml'),ownerToken,sourceToken,pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null};
let gateway=new Gateway(config);
const report={createdAt:new Date().toISOString(),scenario:name,demoData:{mode:'mock',backend:'real Gateway + temporary SQLite + JSONL',secondSurface:'separate Chromium context, assertions only',production:false},captions:[],steps:[],apiAssertions:[],stateAssertions:[],consoleMessages:[],pageErrors:[],responseErrors:[],qualityGates:{maxOverflow:0,allowPageErrors:false,allowedResponseErrors:[],allowedConsoleErrors:[],requireApiSuccess:true,requireDbAssertions:false}};
let browser,ctx,other,page,second,url,video,videoClock,formalStart,cutSeconds;
const elapsed=()=>Math.round(performance.now()-formalStart);
const hold=ms=>new Promise(r=>setTimeout(r,ms));
async function api(route,body,token=ownerToken){const r=await fetch(url+route,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json','Octoooo-Protocol-Version':'1.1.0'},...(body===undefined?{}:{body:JSON.stringify(body)})});report.apiAssertions.push({label:route,status:r.status,ok:r.ok});assert(r.ok,`${route}: HTTP ${r.status} ${await r.clone().text()}`);return r.json();}
async function post(title,body,sensitivity='low'){return api('/v1/events',{title,body,sensitivity},sourceToken);}
async function nav(p,v){await p.locator(`[data-nav="${v}"]`).click();}
async function pair(p){await p.goto(url,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>/^\d{6}$/.test(document.querySelector('#pairing-code')?.textContent||''));await api('/v1/pairings/'+await p.locator('#pairing-code').textContent()+'/approve',{role:'surface',target:'web-surface',scopes:['activity:view','activity:read','reply:create']});await p.waitForFunction(()=>document.querySelector('#connection')?.textContent==='已连接');}
async function unlock(){await nav(page,'settings');await page.locator('#owner-token').fill(ownerToken);await page.locator('#owner-form button').click();await page.locator('#owner-panel').waitFor();}
async function check(label,fn){await fn();report.stateAssertions.push({label,ok:true});}
async function say(title,body,ms=8500){await page.evaluate(({title,body})=>{document.querySelector('#demo-caption')?.remove();const d=document.createElement('div');d.id='demo-caption';d.style.cssText='position:fixed;bottom:24px;left:260px;right:32px;z-index:2147483647;padding:15px 22px;border-left:4px solid #78a9ff;background:rgba(17,24,39,.96);color:white;font:500 18px/1.7 system-ui;pointer-events:none;border-radius:6px;box-shadow:0 8px 32px #0003';const h=document.createElement('strong');h.textContent=title;h.style.cssText='display:block;color:#93c5fd;font-size:14px';const b=document.createElement('span');b.textContent=body;d.append(h,b);document.body.append(d);},{title,body});await hold(160);const startMs=elapsed();await hold(ms);report.captions.push({title,body,startMs,endMs:elapsed(),durationMs:elapsed()-startMs,kind:'caption'});await page.screenshot({path:path.join(out,`${name}-step-${report.steps.length+1}.png`)});await page.evaluate(()=>document.querySelector('#demo-caption')?.remove());report.steps.push({label:title,atMs:elapsed(),...await page.evaluate(()=>({overflow:Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth),highlightVisible:false,url:location.hash}))});console.log(title);}
const card=(p,title)=>p.locator('article.activity').filter({hasText:title});
try{
 ({url}=await gateway.start());report.baseUrl=url;if(segment===3){report.qualityGates.allowedConsoleErrors=[`WebSocket connection to '${url.replace('http','ws')}/ws' failed: Error in connection establishment: net::ERR_CONNECTION_REFUSED`];report.expectedFault='Temporary Gateway deliberately stopped and restarted on same port';}browser=await chromium.launch();ctx=await browser.newContext({viewport:{width:1440,height:960},recordVideo:{dir:out,size:{width:1440,height:960}},locale:'zh-CN',timezoneId:'Asia/Shanghai'});other=await browser.newContext({viewport:{width:1280,height:900}});
 await ctx.addInitScript(()=>localStorage.setItem('octoooo.deviceLabel','书桌浏览器'));await other.addInitScript(()=>localStorage.setItem('octoooo.deviceLabel','随身浏览器'));
 page=await ctx.newPage();videoClock=performance.now();video=page.video();page.setDefaultTimeout(12000);second=await other.newPage();second.setDefaultTimeout(12000);
 page.on('pageerror',e=>report.pageErrors.push(String(e)));page.on('console',m=>{if(m.type()==='error')report.consoleMessages.push({type:'error',text:m.text()});});page.on('response',r=>{if(r.status()>=400)report.responseErrors.push({status:r.status(),url:r.url()});});
 await pair(page);await pair(second);
 await post('设计稿已更新','首页布局与文案已整理，请在方便时查看。');await post('下午三点的项目对齐','确认今天的演示范围与待办事项。');await card(page,'设计稿已更新').waitFor();await card(second,'设计稿已更新').waitFor();
 if(segment===2){await post('预算方案待确认','内部预算仅供本人查看。','high');await unlock();await nav(page,'inbox');await page.locator('#inbox-scope-owner').click();await card(page,'预算方案待确认').waitFor();}
 if(segment===3){await unlock();await nav(page,'devices');await page.locator('#devices-list').waitFor();}
 await hold(1500);formalStart=performance.now();cutSeconds=(formalStart-videoClock)/1000;
 if(segment===1){
 await say('01 · 事项来到眼前','来源统一汇入收件箱，两块屏共享同一条事项。');
 await post('发布说明已就绪','文档检查完成，可以开始人工复核。');await card(page,'发布说明已就绪').waitFor();await card(second,'发布说明已就绪').waitFor();await say('实时投递','新事项直接出现，无需刷新页面。');
 await card(page,'发布说明已就绪').locator('h3').click();await page.locator('#detail-body').waitFor();await say('看清来源与上下文','打开详情，核对正文、来源和投递信息。');
 await page.locator('#detail-reply-input').fill('收到，稍后复核发布说明。');await page.locator('#detail-reply-form button').click();await page.getByText('已回发到无工具测试端',{exact:true}).waitFor();await check('reply committed to test-inbox',async()=>{const r=await api('/v1/test-inbox');assert(r.replies.some(x=>x.text==='收到，稍后复核发布说明。'));});await say('回发边界','回复已记入测试收件箱；当前不会执行真实 Agent 操作。',10000);
 await page.locator('#detail-read').click();await page.locator('#detail').waitFor({state:'hidden'});await card(page,'发布说明已就绪').waitFor({state:'hidden'});await card(second,'发布说明已就绪').waitFor({state:'hidden'});await check('both surfaces converged to read',async()=>{const r=await api('/v1/owner/activities?status=all');assert.equal(r.activities.find(x=>x.title==='发布说明已就绪').status,'read');});await nav(page,'history');await page.getByText('发布说明已就绪',{exact:true}).waitFor();await say('只读一次','已读在另一浏览器同步消失，历史页仍可找回。');
 await nav(page,'inbox');await card(page,'下午三点的项目对齐').getByRole('button',{name:'关闭',exact:true}).click();await card(second,'下午三点的项目对齐').waitFor({state:'hidden'});await say('结束一条事项','关闭后不再占据未读列表，权威状态保持一致。');
 }else if(segment===2){
 await say('02 · 完整找回与隐私','本人管理视图可以查看全部事项，包括敏感内容。');
 await card(page,'预算方案待确认').locator('h3').click();await say('本人可查阅','敏感事项保留完整内容，便于本人处理。');await page.locator('#detail-close').click();
 await nav(page,'settings');await page.locator('#owner-lock').click();await nav(page,'inbox');assert(!await page.locator('body').innerText().then(t=>t.includes('内部预算仅供本人查看。')));await say('锁定管理面','回到普通设备权限后，敏感原文不再出现在页面。');
 await unlock();await page.locator('[data-context="dnd"]').click();await post('专注期间的新事项','结束专注后再集中处理。');await nav(page,'inbox');await page.locator('#inbox-scope-owner').click();await card(page,'专注期间的新事项').waitFor();await say('勿扰仍可找回','勿扰期间没有推送目标的事项，仍保存在全部列表。');
 await card(page,'专注期间的新事项').getByRole('button',{name:'标为已读',exact:true}).click();await page.waitForFunction(()=>[...document.querySelectorAll('article.activity')].some(n=>n.textContent.includes('专注期间的新事项')&&n.dataset.activityStatus==='read'));await check('owner-only action persisted',async()=>{const r=await api('/v1/owner/activities?status=all');assert.equal(r.activities.find(x=>x.title==='专注期间的新事项').status,'read');});await say('状态立即回读','即使没有推送目标，标为已读后也能看到确认结果。');
 await nav(page,'replies');await say('集中审计回程','管理面提供回发记录入口，回程仍限定在无工具测试端。');
 }else{
 await say('03 · 接入与恢复','已批准的浏览器具备明确身份、权限和撤销入口。');await check('two enrolled devices',async()=>{const r=await api('/v1/devices');assert(JSON.stringify(r).includes('web-'));});
 await nav(page,'settings');await page.locator('[data-skin="paper"]').click();await say('适配日常屏幕','同一份事项可以使用纸感界面，也提供墨水屏模式。');
 await page.locator('#owner-lock').click();await nav(page,'inbox');await gateway.stop();await page.waitForFunction(()=>document.querySelector('#connection')?.textContent!=='已连接');await page.locator('#composer-input').fill('离线记录：明天补充设备实测。');await page.locator('#composer-form button').click();await say('断网不冒充提交','离线输入保留在页面，界面明确提示尚未提交。');assert.equal(await page.locator('#composer-input').inputValue(),'离线记录：明天补充设备实测。');
 gateway=new Gateway({...config,port:Number(new URL(url).port)});await gateway.start();await page.waitForFunction(()=>document.querySelector('#connection')?.textContent==='已连接');await say('恢复连接','重新鉴权并同步状态，草稿留给本人确认后发送。');await page.locator('#composer-form button').click();await check('offline draft submitted only after reconnection',async()=>{await hold(300);const r=await api('/v1/test-inbox');assert(r.replies.some(x=>x.text==='离线记录：明天补充设备实测。'));});
 await unlock();await nav(page,'replies');await page.getByText('离线记录：明天补充设备实测。',{exact:true}).waitFor();await say('回到可核对的记录','回发记录可查；真实通知、原 Agent 与真机仍待实测。',10000);
 }
 await hold(500);report.completed=true;
}catch(e){report.completed=false;report.failure=String(e.stack||e);process.exitCode=1;console.error(e);}finally{
 if(ctx)await ctx.close();if(other)await other.close();if(browser)await browser.close();await gateway.stop();rmSync(dir,{recursive:true,force:true});
 if(video){const src=await video.path();report.webm=path.relative(root,src);if(report.completed){const dest=path.join(out,`${name}.mp4`);const r=spawnSync('ffmpeg',['-y','-ss',String(cutSeconds),'-i',src,'-c:v','libx264','-crf','20','-preset','veryfast','-pix_fmt','yuv420p','-an',dest],{encoding:'utf8'});assert.equal(r.status,0,r.stderr.slice(-1500));report.mp4=path.relative(root,dest);report.video=report.mp4;}}
 writeFileSync(path.join(out,`${name}-report.json`),JSON.stringify(report,null,2));console.log(JSON.stringify({segment,completed:report.completed,steps:report.steps.length,failure:report.failure}));
}
