import {openOwnerPage} from "./helpers/owner-navigation.js";
import {mkdirSync,readFileSync,rmSync,writeFileSync,readdirSync} from "node:fs";
import {createHash,randomUUID,generateKeyPairSync,randomBytes} from "node:crypto";
import {tmpdir} from "node:os";
import {resolve,join,sep,dirname,relative} from "node:path";
import {pathToFileURL} from "node:url";
import {chromium,firefox,webkit,type Page} from "playwright";
import {afterEach,expect,it} from "vitest";
import {Gateway} from "../apps/gateway/src/gateway.js";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
const engine=process.env.OCTO_BROWSER_ENGINE;if(engine!=="chromium"&&engine!=="firefox"&&engine!=="webkit")throw Error("Explicit actual browser project required");
const output=resolve("test-results/saydo-owner-ui",engine,Date.now()+"-"+randomUUID());mkdirSync(output,{recursive:true});const cleanups:Array<()=>Promise<void>>=[];let observed:Page|null=null;
const owner="public-onboarding-browser-owner",phrase="public onboarding browser recovery phrase";
afterEach(async({task})=>{try{if(observed&&!observed.isClosed()){const out=resolve(output,task.name.match(/T08\.\d+/)?.[0]??"unknown");mkdirSync(out,{recursive:true});writeFileSync(resolve(out,"body.txt"),await observed.locator("body").innerText());await observed.screenshot({path:resolve(out,"390.png"),fullPage:true});await observed.setViewportSize({width:1440,height:1000});await observed.screenshot({path:resolve(out,"desktop.png"),fullPage:true});}}finally{observed=null;for(const close of cleanups.splice(0).reverse())await close();}});
async function fixture(){const dir=mkdtempSync(join(tmpdir(),"anyvia-saydo-ui-")),candidate={dist:resolve(process.env.ANYVIA_SAYDO_CANDIDATE_DIST??"apps/web/dist/owner")};let gateway:Gateway|null=null;
 const hash=()=>{const h=createHash("sha256");const walk=(dir:string)=>{for(const e of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const p=join(dir,e.name);if(e.isDirectory())walk(p);else h.update(relative(candidate.dist,p)).update(readFileSync(p));}};walk(candidate.dist);return h.digest("hex");};const before=hash();
 cleanups.push(async()=>{await gateway?.stop();expect(hash()).toBe(before);if(!resolve(dir).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected fixture cleanup");rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
 gateway=new Gateway({host:"127.0.0.1",port:0,databasePath:join(dir,"state.sqlite"),eventLogPath:join(dir,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:"public-onboarding-ui-source",ownerToken:owner,allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,serveWeb:true,webRoot:pathToFileURL(dirname(candidate.dist)+sep).href});const url=(await gateway.start()).url;
 const browser=await({chromium,firefox,webkit})[engine as "chromium"|"firefox"|"webkit"].launch({headless:true});cleanups.push(()=>browser.close());expect(browser.browserType().name()).toBe(engine);writeFileSync(resolve(output,"engine-and-bundle.json"),JSON.stringify({engine,actualType:browser.browserType().name(),browserVersion:browser.version(),dist:candidate.dist,sha256:before},null,2));
 async function page(){const value=await browser.newPage({viewport:{width:390,height:844}});value.setDefaultTimeout(12000);await value.goto(url+"/owner#o-onboarding");await value.getByLabel("Owner Token").fill(owner);await value.getByRole("button",{name:"解锁",exact:true}).click();observed=value;return value;}
 const api=(path:string,body?:unknown)=>fetch(url+"/v3/owner/personal/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:`Bearer ${owner}`,"Octoooo-Protocol-Version":"1.1.0","Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});return {page,api,url};}

it.runIf(process.platform==='win32')('UPGRADE.T08.829 actual Owner browser prepares public identity, saves exact peer and erases paused keys',async()=>{
 const f=await fixture();const init=await f.api('vault',{action:'initialize',passphrase:phrase});expect(init.status).toBe(200);const status=await init.json(),expected={nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
 const page=await f.page();await page.getByRole('heading',{name:'开始使用 Anyvia',exact:true}).waitFor();await page.goto(f.url+'/owner#o-connections');await page.getByRole('heading',{name:'连接中心',exact:true}).waitFor();await page.getByLabel('节点已安装的工作方').selectOption('saydo-local-pipe');await page.getByRole('group',{name:'添加受管实例',exact:true}).getByLabel('连接名称',{exact:true}).fill('本人 SayDo 浏览器测试');await page.getByRole('button',{name:'保存连接配置',exact:true}).click();
 const section=page.getByRole('region',{name:'SayDo 配对 本人 SayDo 浏览器测试'});await section.getByRole('button',{name:'准备或查看 Anyvia 公钥',exact:true}).click();await section.getByLabel('Anyvia 公钥',{exact:true}).waitFor();const pub=await section.getByLabel('Anyvia 公钥',{exact:true}).inputValue();expect(pub).toContain('BEGIN PUBLIC KEY');expect(await section.innerText()).not.toContain('PRIVATE KEY');
 const list=await (await f.api('connections?spaceId=unified')).json(),c=list.connections[0].connection,local=await(await f.api('connections/saydo',{action:'prepare',spaceId:'unified',id:c.id,revision:c.revision,expected})).json();
 const peer=generateKeyPairSync('ed25519'),publicKey=peer.publicKey.export({type:'spki',format:'pem'}).toString(),digest='sha256:'+createHash('sha256').update(peer.publicKey.export({type:'spki',format:'der'})).digest('hex');
 const descriptor={protocol:'anyvia-saydo-personal-context/1',schemaDigest:'sha256:bb3a98e4051698353e5edbf923549a31f99ceefce74e8d2f952f7651a7f02e89',identity:{installationId:randomUUID(),nodeId:expected.nodeId,connectionId:randomUUID(),connectionEpoch:1,peerInstallationId:local.installationId,registrationId:randomUUID(),registrationRevision:1},saydoKeyDigest:digest,anyviaKeyDigest:local.publicKeyDigest,bootEpoch:randomBytes(32).toString('base64url'),endpoint:String.raw`\\.\pipe\saydo-personal-context-`+randomUUID(),local:{pid:process.pid,birth:'public-browser-not-listening'},peer:null};
 await section.getByText('手动导入 SayDo 公开配对信息',{exact:true}).click();await section.getByLabel('SayDo 公钥',{exact:true}).fill(publicKey);await section.getByLabel('SayDo 监听信息',{exact:true}).fill(JSON.stringify(descriptor));await section.getByRole('button',{name:'保存这一个 SayDo 对端',exact:true}).click();await section.getByText('对端登记已保存。请使用连接卡片上的检测按钮核对真实握手。',{exact:true}).waitFor();
 await section.getByRole('button',{name:'查看已保存的 SayDo 登记',exact:true}).click();await section.getByText(/已保存对端公钥指纹/).waitFor();expect(await section.innerText()).toContain('尚未验证任务能力');
 await page.getByRole('button',{name:'暂停连接',exact:true}).click();await section.getByRole('button',{name:'擦除此连接留存的本机密钥',exact:true}).click();await section.getByText('已擦除 1 份本机受保护密钥；远端撤销尚未确认。',{exact:true}).waitFor();
 expect((await(await f.api('connections?spaceId=unified')).json()).connections[0].connection.state).toBe('paused');
});

it('SayDo event panel respects native availability and clears drafts when switching Case',async()=>{
 const f=await fixture();const init=await f.api('vault',{action:'initialize',passphrase:phrase});expect(init.status).toBe(200);
 const status=await init.json(),expected={nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
 for(const rawStatement of ['SayDo 本地历史事项一','SayDo 本地历史事项二'])expect((await f.api('cases',{clientId:randomUUID(),spaceId:'unified',rawStatement,expectations:[],hardConstraints:[],expected})).status).toBe(200);
 const page=await f.page(),errors:string[]=[];page.on('pageerror',error=>errors.push(String(error)));
 await openOwnerPage(page,'我的事项');
 await page.getByRole('button',{name:/SayDo 本地历史事项一/}).click();
 const panel=page.getByRole('region',{name:'SayDo 来源事件',exact:true});
 const resultText=process.platform==='win32'?'本节点尚无此事项的来源事件。':'本节点事件接收未配置';
 await panel.getByRole('button',{name:'查看来源事件',exact:true}).click();
 await panel.getByRole('button',{name:'读取映射与来源历史',exact:true}).click();
 await panel.getByText(resultText,{exact:process.platform==='win32'}).waitFor();
 await panel.getByText('登记新的来源映射（高级）',{exact:true}).click();
 await panel.getByRole('button',{name:'读取当前连接',exact:true}).click();
 const description=panel.getByLabel('源端事件映射描述',{exact:true});await description.fill('尚未登记的本地草稿');
 await page.getByRole('button',{name:/SayDo 本地历史事项二/}).click();
 await panel.getByRole('button',{name:'查看来源事件',exact:true}).click();
 await panel.getByText('登记新的来源映射（高级）',{exact:true}).click();expect(await description.inputValue()).toBe('');
 await panel.getByRole('button',{name:'读取映射与来源历史',exact:true}).click();await panel.getByText(resultText,{exact:process.platform==='win32'}).waitFor();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect((await f.api('saydo-events',{action:'ingest',effect:{summary:'Owner cannot mint source authentication'},expected})).status).toBeGreaterThanOrEqual(400);
 expect((await f.api('vault',{action:'lock'})).status).toBe(200);
 await panel.getByRole('button',{name:'读取映射与来源历史',exact:true}).click();
 await expect.poll(()=>panel.getByText(resultText,{exact:process.platform==='win32'}).count()).toBe(0);
 expect(errors).toEqual([]);
},60000);
