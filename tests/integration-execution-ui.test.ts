// Real Gateway HTTP + SQLite and browser WebAuthn protocol automation. CDP UV
// is a software fixture; physical authenticator and native joint gates remain separate.
import {it,expect,vi} from 'vitest';
import {chromium,firefox,webkit} from 'playwright';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Gateway} from '../apps/gateway/src/gateway.js';
import {resolveBrowserEngine} from '../src/test-support/browser-diagnostics.js';
import type {PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';
import {PersonalIntegrationMemorySigning} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-signing.js';
import {memoryOwnerRequest} from '../apps/gateway/src/gateway/personal-memory-owner-runtime.js';
import {memoryOwnerFixture} from './integration-memory-owner-fixture.js';
import {parsePersonalMemoryOwner} from '../apps/gateway/src/gateway/personal-integration-memory-owner-http.js';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {PersonalIntegrationOwnerControls} from '../apps/gateway/src/adapters/sqlite/personal-integration-owner-control.js';
import {generateKeyPairSync} from 'node:crypto';
import {PersonalIntegrationA2ACredentials} from '../apps/gateway/src/adapters/sqlite/personal-integration-a2a-credentials.js';
import {parsePersonalA2AOwner} from '../apps/gateway/src/gateway/personal-integration-a2a-owner-http.js';
const owner='PUBLIC-isolated-execution-ui-owner-0123456789';
// Browser presentation delegates to a separate real Original encrypted fixture.
// Identity ports and displayed pairing are synthetic, not Native approval/UV.
it.skipIf(resolveBrowserEngine()!=='chromium').each(['unknown_prepare','unknown_revoke','external_revoke']as const)('ordinary A2A UI recovers %s without duplicate preparation or stale secret download',async mode=>{
 const f=await fixture(),original=await originalExecutionFixture(Date.now());try{
  const actor={...original.actor,scope:{...original.actor.scope,session:{id:'PUBLIC-a2a-ui-session',generation:'1'}}},identity={assert:async()=>{},assertCurrent:()=>{},delegatedActor:async()=>actor};
  const service=new PersonalIntegrationA2ACredentials(original.db,original.vault,original.dispatch,identity,original.intents,f.origin+'/v3/a2a',()=>actor.strongAuthAt);
  const status:PersonalIntegrationPairingStatus={kind:'pairing_status',setupId:'PUBLIC-a2a-ui-pair',operationId:'PUBLIC-a2a-pair-operation',connectionId:original.connection.connectionId,hostId:original.connection.hostId,instanceId:original.connection.instanceId,workspaceId:original.connection.manifest.workspaces[0]!.id,checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',revision:3,state:'active',phase:'active',grantExpiresAt:original.grant.expiresAt,originalGrantState:'active',probeExpiresAt:null,executionAuthorized:false,contractVersion:null,inviteExpiresAt:null,recoveryOf:null,recovery:null,fileName:'PUBLIC-pairing.json',file:JSON.parse(readFileSync(new URL('../protocol/fixtures/host-integration-pairing-file.json',import.meta.url),'utf8')).file};
  status.file!.proposal.body.operations=['task.create','task.get'];status.file!.proposal.body.workspaces=original.connection.manifest.workspaces;
  const calls:string[]=[],ids:string[]=[];
  await f.page.route('**/v3/owner/personal/execution',async route=>{
   if(route.request().method()==='GET'){const response=await route.fetch(),body=await response.json();return route.fulfill({response,json:{...body,recoveryState:'verified',recovery:{...body.recovery,state:'verified'},identityLink:{state:'active',revision:1}}});}
   const body=route.request().postDataJSON();
   if(body.action==='hosts.status')return route.fulfill({json:{state:'stopped',identity:null,reason:null,addresses:[]}});
   if(body.action==='hosts.list')return route.fulfill({json:{observedAt:Date.now(),nodes:[],pending:[]}});
   if(body.action==='integration.pairing.list')return route.fulfill({json:{kind:'pairing_list',items:[status],next:null}});
   if(body.action==='integration.pairing.get')return route.fulfill({json:status});
   if(body.action==='integration.control.get')return route.fulfill({json:{kind:'control_intent',connectionId:status.connectionId,intent:null}});
   if(body.action==='integration.operation.list')return route.fulfill({json:{kind:'operation_history',connectionId:status.connectionId,items:[],next:null}});
   if(body.action==='integration.memory.intents.list')return route.fulfill({json:{kind:'memory_intents',items:[],next:null}});
   if(!String(body.action).startsWith('integration.a2a.'))return route.continue();
   const action=body.action.slice('integration.'.length),request=parsePersonalA2AOwner(body,action);calls.push(action);
   if(request.action==='a2a.list')return route.fulfill({json:{kind:'a2a_credentials',connectionId:request.connectionId,items:await service.list(actor,request.connectionId)}});
   if(request.action==='a2a.prepare'){
    ids.push(request.input.id);const prepared=await service.prepare(actor,request.input);
    if(mode==='unknown_prepare')return route.fulfill({status:409,json:{error:'PUBLIC simulated lost preparation response'}});
    return route.fulfill({json:{kind:'a2a_credential_prepared',...prepared}});
   }
   const revoked=await service.revoke(actor,request.connectionId,request.id,request.expectedRevision);
   if(mode==='unknown_revoke')return route.fulfill({status:409,json:{error:'PUBLIC simulated lost revoke response'}});
   return route.fulfill({json:{kind:'a2a_credentials',connectionId:request.connectionId,items:[revoked]}});
  });
  const cdp=await f.page.context().newCDPSession(f.page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).click();await f.panel.getByText('已登记本人认证器。',{exact:true}).waitFor();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();
  const recovery=f.panel.getByRole('region',{name:'继续已有配对',exact:true});await recovery.getByRole('button').filter({hasText:status.instanceId}).click();
  const panel=f.panel.getByRole('region',{name:'外部 A2A 客户端',exact:true});await panel.getByLabel('客户端显示名称').fill('PUBLIC client');await panel.getByLabel('客户端标识',{exact:true}).fill('PUBLIC-ui-client');
  const raw=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey.export({format:'jwk'}),publicKey={kty:raw.kty,crv:raw.crv,x:raw.x,y:raw.y};
  await panel.getByLabel('客户端公开验证密钥').setInputFiles({name:'public-jwk.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(publicKey))});await panel.getByText('已读入客户端公钥。',{exact:true}).waitFor();
  await panel.getByLabel('task.create',{exact:true}).check();await panel.getByLabel('task.get',{exact:true}).check();await panel.getByLabel('确认这份客户端范围；保存后仍须 Native 批准。').check();
  const prepare=panel.getByRole('button',{name:'保存待批准客户端',exact:true});await prepare.click();
  if(mode==='unknown_prepare'){
   await panel.getByRole('alert').waitFor();expect(await prepare.isDisabled()).toBe(true);expect(calls.filter(v=>v==='a2a.prepare')).toHaveLength(1);
   await panel.getByRole('button',{name:'查询原凭据记录',exact:true}).click();await panel.getByText('原记录已存在，但这次没有返回凭据。无法重新下载；如凭据未保存，请先明确撤销原记录。',{exact:true}).waitFor();
   expect(await panel.getByRole('button',{name:'下载私有客户端配置',exact:true}).count()).toBe(0);
   await f.page.reload();await f.page.getByLabel('Owner Token',{exact:true}).fill(owner);await f.page.getByRole('button',{name:'解锁',exact:true}).click();await f.panel.waitFor();
   await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();await recovery.getByRole('button').filter({hasText:status.instanceId}).click();
   await panel.getByLabel('客户端显示名称').fill('PUBLIC replacement');await panel.getByLabel('客户端标识',{exact:true}).fill('PUBLIC-ui-client');
   await panel.getByLabel('客户端公开验证密钥').setInputFiles({name:'public-jwk.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(publicKey))});await panel.getByText('已读入客户端公钥。',{exact:true}).waitFor();
   await panel.getByLabel('task.create',{exact:true}).check();await panel.getByLabel('确认这份客户端范围；保存后仍须 Native 批准。').check();
   await panel.getByText('此客户端标识或公钥已有未撤销的原记录。请查询该记录；需要更换时先明确撤销。其他客户端使用自己的标识和公钥。',{exact:true}).waitFor();
   expect(await prepare.isDisabled()).toBe(true);expect(await panel.innerText()).toContain(ids[0]!);
   await panel.getByRole('button',{name:'撤销此客户端',exact:true}).click();
  }else{
   await panel.getByRole('button',{name:'下载私有客户端配置',exact:true}).waitFor();
   if(mode==='unknown_revoke'){
    await panel.getByRole('button',{name:'撤销此客户端',exact:true}).click();await panel.getByRole('alert').waitFor();
    expect(await panel.getByRole('button',{name:'下载私有客户端配置',exact:true}).count()).toBe(0);
   }else{
    const record=(await service.list(actor,status.connectionId))[0]!;await service.revoke(actor,status.connectionId,record.id,record.revision);
   }
   await panel.getByRole('button',{name:'查询原凭据记录',exact:true}).click();
  }
  await expect.poll(()=>panel.locator('li').filter({hasText:ids[0]!}).innerText()).toContain('已撤销');expect(await panel.getByRole('button',{name:'下载私有客户端配置',exact:true}).count()).toBe(0);expect(calls.filter(v=>v==='a2a.prepare')).toHaveLength(1);expect((await service.list(actor,status.connectionId)).map(v=>({id:v.id,state:v.state}))).toEqual([{id:ids[0],state:'revoked'}]);
  expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await f.panel.getByRole('button',{name:'退出执行身份',exact:true}).click();await expect.poll(()=>panel.count()).toBe(0);
 }finally{await original.close();await f.close();}
});
it.skipIf(resolveBrowserEngine()!=='chromium')('preserves a strict cost request from the ordinary mobile page and recovers that same unsubmitted control after scope expiry',async()=>{
 const f=await fixture(),original=await originalExecutionFixture(Date.now());try{
  const a={...original.actor,scope:{...original.actor.scope,session:{id:'fixture-session',generation:'1'}}},authority={assert:async()=>{},assertCurrent:()=>{}},controls=new PersonalIntegrationOwnerControls(original.db,original.vault,authority,original.intents,original.permissions,original.commands,()=>null,()=>a.strongAuthAt);
  const status:PersonalIntegrationPairingStatus={kind:'pairing_status',setupId:'PUBLIC-control-ui',operationId:'PUBLIC-control-pair',connectionId:original.connection.connectionId,hostId:original.connection.hostId,instanceId:original.connection.instanceId,workspaceId:original.connection.manifest.workspaces[0]!.id,checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',revision:3,state:'active',phase:'active',grantExpiresAt:original.grant.expiresAt,originalGrantState:'active',probeExpiresAt:null,executionAuthorized:false,contractVersion:null,inviteExpiresAt:null,recoveryOf:null,recovery:null,fileName:'PUBLIC.json',file:JSON.parse(readFileSync(new URL('../protocol/fixtures/host-integration-pairing-file.json',import.meta.url),'utf8')).file},calls:string[]=[];
  status.file!.proposal.body.operations=['task.create','task.get'];status.file!.proposal.body.workspaces=original.connection.manifest.workspaces;
  await f.page.route('**/v3/owner/personal/execution',async route=>{
   if(route.request().method()==='GET'){const response=await route.fetch(),body=await response.json();return route.fulfill({response,json:{...body,recoveryState:'verified',recovery:{...body.recovery,state:'verified'},identityLink:{state:'active',revision:1}}});}
   const body=route.request().postDataJSON();
   if(body.action==='hosts.status')return route.fulfill({json:{state:'stopped',identity:null,reason:null,addresses:[]}});
   if(body.action==='hosts.list')return route.fulfill({json:{observedAt:Date.now(),nodes:[],pending:[]}});
   if(body.action==='integration.pairing.list')return route.fulfill({json:{kind:'pairing_list',items:[status],next:null}});
   if(body.action==='integration.pairing.get')return route.fulfill({json:status});
   if(body.action==='integration.a2a.list')return route.fulfill({json:{kind:'a2a_credentials',connectionId:status.connectionId,items:[]}});
   // This presentation-only connection belongs to the separate Original
   // fixture. Its unrelated Memory panel must not query a nonexistent link
   // in the browser Gateway and invalidate the actual login with a 403.
   if(body.action==='integration.memory.intents.list')return route.fulfill({json:{kind:'memory_intents',items:[],next:null}});
   if(!body.action.startsWith('integration.control.'))return route.continue();calls.push(body.action);
   let intent;
   if(body.action==='integration.control.prepare'){expect(body.input.draft.connectionId).toBe(status.connectionId);intent=await controls.prepare(a,body.input);}
   else if(body.action==='integration.control.get'){expect(body.connectionId).toBe(status.connectionId);intent=await controls.get(a,status.connectionId);}
   else if(body.action==='integration.control.cancel')intent=await controls.cancel(a,status.connectionId,body.id,body.expectedRevision);
   else throw Error('PUBLIC unexpected admission from recovery');
   return route.fulfill({json:{kind:'control_intent',connectionId:status.connectionId,intent}});
  });
  const cdp=await f.page.context().newCDPSession(f.page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).click();await f.panel.getByText('已登记本人认证器。',{exact:true}).waitFor();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();
  const recovery=f.panel.getByRole('region',{name:'继续已有配对',exact:true});await recovery.getByRole('button').filter({hasText:status.instanceId}).click();await recovery.getByRole('button',{name:'创建有界任务',exact:true}).click();
  const editor=recovery.getByRole('region',{name:'任务、会话、计划与循环控制',exact:true}),strict=editor.getByLabel('要求严格执行费用上限',{exact:true});
  expect(await strict.isChecked()).toBe(false);await editor.getByLabel('本次输入',{exact:true}).fill('PUBLIC bounded preview only');await editor.getByLabel('费用上限（微计费单位）',{exact:true}).fill('100');await strict.check();await editor.getByRole('button',{name:'核对本次操作',exact:true}).click();await editor.locator('pre').waitFor();
  const preview=JSON.parse((await editor.locator('pre').textContent())!);expect(preview).toMatchObject({input:{text:'PUBLIC bounded preview only',memoryPackets:[],artifactRefs:[]},target:original.connection.manifest.workspaces[0],budget:{hardCostCap:true,maxCostMicros:'100',maxParallel:1}});
  const prepared=(await controls.get(a,status.connectionId))!;expect(prepared.state).toBe('prepared');expect(original.intents.inspect(a,status.connectionId,prepared.operationId)).toBeNull();expect(calls.filter(v=>v==='integration.control.prepare')).toHaveLength(1);
  expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  original.dispatch.revokeOwnerGrant(original.grant.id,original.grant.revision,original.expected);const current=original.vault.status();a.ownerBoundary={nodeId:current.nodeId!,authorityEpoch:current.authorityEpoch,vaultGeneration:current.vaultGeneration,restrictionSequence:current.restrictionSequence};status.grantExpiresAt=Date.now()-1;status.originalGrantState='expired';status.file=null;
  await f.page.reload();await f.page.getByLabel('Owner Token',{exact:true}).fill(owner);await f.page.getByRole('button',{name:'解锁',exact:true}).click();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();await recovery.getByRole('button').filter({hasText:status.instanceId}).click();
  calls.length=0;const controlsUi=recovery.getByRole('region',{name:'待处理控制恢复',exact:true});await controlsUi.getByRole('button',{name:'查询原控制记录',exact:true}).click();await expect.poll(()=>controlsUi.innerText()).toContain(prepared.operationId);await controlsUi.getByRole('button',{name:'取消尚未提交的控制',exact:true}).click();await expect.poll(()=>controlsUi.innerText()).toContain('cancelled');expect(calls).toEqual(['integration.control.get','integration.control.cancel']);expect(original.intents.inspect(a,status.connectionId,prepared.operationId)).toBeNull();
 }finally{await original.close();await f.close();}
});
async function fixture(){
  const allowedOrigins:string[]=[];const root=mkdtempSync(join(tmpdir(),'integration-execution-ui-')),gateway=new Gateway({host:'127.0.0.1',port:0,allowedOrigins,databasePath:join(root,'personal.sqlite'),personalExecutionHome:join(root,'execution'),eventLogPath:join(root,'events.jsonl'),providerInventoryPath:resolve('devices.yaml'),sourceToken:'PUBLIC-isolated-execution-ui-source-01234567',ownerToken:owner,webRoot:pathToFileURL(resolve('apps/web/dist')+sep).href,pairingTtlMs:60000,maxBodyBytes:262144,callback:null,ntfy:null});
  const address=await gateway.start(),origin='http://localhost:'+address.port,headers={authorization:'Bearer '+owner,'content-type':'application/json'},api=(path:string,body?:unknown)=>fetch(origin+'/v3/owner/personal/'+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  allowedOrigins.push(origin);expect((await api('vault',{action:'initialize',passphrase:'PUBLIC software execution recovery phrase'})).status).toBe(200);
  const browser=await({chromium,firefox,webkit})[resolveBrowserEngine()].launch({headless:true}).catch(async error=>{await gateway.stop();rmSync(root,{recursive:true,force:true});throw error;});
  try{
  const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(15000);
  await page.goto(origin+'/owner#o-connections');await page.getByLabel('Owner Token',{exact:true}).fill(owner);await page.getByRole('button',{name:'解锁',exact:true}).click();const panel=page.getByRole('region',{name:'OctoDesk 执行与恢复',exact:true});await panel.waitFor();await panel.getByRole('button',{name:'登记本人认证器',exact:true}).waitFor();
  return{page,panel,api,origin,close:async()=>{await browser.close();await gateway.stop();rmSync(root,{recursive:true,force:true});}};
  }catch(error){await browser.close();await gateway.stop();rmSync(root,{recursive:true,force:true});throw error;}
}
it('renders ordinary installation in mobile navigation and clears its setup surface after original Personal lock',async()=>{
  const f=await fixture();try{expect(await f.panel.innerText()).toContain('需要设置独立恢复节点');expect(await f.panel.getByRole('button',{name:'下载公开配对请求'}).count()).toBe(0);expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect((await f.api('vault',{action:'lock'})).status).toBe(200);await expect.poll(()=>f.panel.count(),{timeout:15000}).toBe(0);}finally{await f.close();}
});
it('labels temporary automatic setup and restores ordinary confirmation with the exact Owner stop',async()=>{
  const f=await fixture();try{
    let active=true;const actions:string[]=[],windowId='PUBLIC-browser-test-window';
    await f.page.route('**/v3/owner/personal/execution',async route=>{const request=route.request();if(request.method()==='GET'){const response=await route.fetch(),body=await response.json();return route.fulfill({response,json:{...body,testMode:{kind:'bounded_owner_test',active,windowId,hardStopAtMs:Date.now()+2700000,finalModelReview:'human_required'}}});}const body=request.postDataJSON()as {action:string;windowId?:string};actions.push(body.action);expect(body.action).toBe('test.stop');expect(body.windowId).toBe(windowId);active=false;return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({kind:'bounded_owner_test_stopped',windowId,executionAuthorized:false})});});
    await f.page.reload();await f.page.getByLabel('Owner Token',{exact:true}).fill(owner);await f.page.getByRole('button',{name:'解锁',exact:true}).click();await f.panel.getByRole('heading',{name:'临时联调已开启',exact:true}).waitFor();expect(await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).count()).toBe(0);expect(await f.panel.innerText()).toContain('最终模型请求的全文确认仍由本人完成');
    await f.panel.getByRole('button',{name:'停止临时联调并恢复前置确认',exact:true}).click();await f.panel.getByRole('heading',{name:'临时联调已停止，前置确认已恢复',exact:true}).waitFor();await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).waitFor();expect(actions).toEqual(['test.stop']);expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }finally{await f.close();}
});
// Presentation-only overlay after real browser login. This does not claim a
// Recovery, Native approval, Host probe, or execution authorization occurred.
it.skipIf(resolveBrowserEngine()!=='chromium')('recovers the same pairing from the ordinary mobile page and keeps unknown completion separate from task success',async()=>{
  const f=await fixture();try{
    const calls:Array<{action:string;setupId?:string}>=[],nativeId='native/'+String.fromCodePoint(0x1f680).repeat(129);
    let failResume=true;
    let status:PersonalIntegrationPairingStatus={kind:'pairing_status',setupId:'ui-pairing-setup',operationId:'ui-original-operation',connectionId:'ui-original-connection',hostId:'ui-host',instanceId:nativeId,workspaceId:'workspace/original',checkoutId:'ui-checkout',profileId:'ui-profile',revision:2,state:'intent',phase:null,grantExpiresAt:Date.now()+3600000,originalGrantState:'missing',probeExpiresAt:null,executionAuthorized:false,contractVersion:null,inviteExpiresAt:null,recoveryOf:null,recovery:null,fileName:'public-request.json',file:null};
    await f.page.route('**/v3/owner/personal/execution',async route=>{
      const req=route.request();
      if(req.method()==='GET'){
        const response=await route.fetch(),body=await response.json();
        return route.fulfill({response,json:{...body,recoveryState:'verified',recovery:{...body.recovery,state:'verified'},identityLink:{state:'active',revision:1}}});
      }
      const body=req.postDataJSON();
      if(body.action==='hosts.status')return route.fulfill({json:{state:'stopped',identity:null,reason:null,addresses:[]}});
      if(body.action==='hosts.list')return route.fulfill({json:{observedAt:Date.now(),nodes:[],pending:[]}});
      if(!body.action.startsWith('integration.pairing.'))return route.continue();
      calls.push({action:body.action,...(body.setupId?{setupId:body.setupId}:{})});
      if(body.action==='integration.pairing.list')return route.fulfill({json:{kind:'pairing_list',items:[status],next:null}});
      expect(body.setupId).toBe(status.setupId);
      if(body.action==='integration.pairing.resume'){
        if(failResume){failResume=false;return route.fulfill({status:409,json:{error:'DELIVERY_UNKNOWN'}});}
        status={...status,revision:status.revision+1,state:'proposed',originalGrantState:'active'};
      }
      if(body.action==='integration.pairing.import')status={...status,revision:status.revision+1,state:'completing',phase:'probe_requested',probeExpiresAt:Date.now()+300000};
      return route.fulfill({json:status});
    });
    const cdp=await f.page.context().newCDPSession(f.page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
    await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).click();await f.panel.getByText('已登记本人认证器。',{exact:true}).waitFor();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();
    const recovery=f.panel.getByRole('region',{name:'继续已有配对',exact:true});await recovery.getByRole('button').filter({hasText:nativeId}).click();
    const resume=recovery.getByRole('button',{name:'核实探测并继续激活',exact:true});await resume.click();await recovery.getByRole('alert').waitFor();
    expect(calls.filter(c=>c.action==='integration.pairing.resume')).toEqual([{action:'integration.pairing.resume',setupId:'ui-pairing-setup'}]);
    await recovery.getByRole('button',{name:'查询原记录',exact:true}).last().click();await resume.click();
    await expect.poll(()=>recovery.innerText()).toContain('等待 Native 批准');
    await recovery.getByLabel('导入 Host 导出的 Native 批准完成文件').setInputFiles({name:'completion.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({presentationFixture:true}))});
    await expect.poll(()=>recovery.innerText()).toContain('批准已导入，等待真实设备探测');
    expect(await recovery.innerText()).toContain('实际任务是否执行、完成及其结果需另行查询');
    expect(calls.some(c=>c.action==='integration.pairing.prepare')).toBe(false);
    expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await f.panel.getByRole('button',{name:'退出执行身份',exact:true}).click();await expect.poll(()=>recovery.count()).toBe(0);
  }finally{await f.close();}
});
it.skipIf(resolveBrowserEngine()!=='chromium')('selects only the exported workspace model in the original pairing draft and clears it on workspace change',async()=>{
  const f=await fixture();try{
    const golden=JSON.parse(readFileSync(resolve('protocol/fixtures/integration/golden.json'),'utf8'));
    const workspace={...golden.capabilities.workspaces[0],id:'workspace/原对象',modelId:'model/原模型'},other={...workspace,id:'workspace/另一个',modelId:'model/另一个'};
    const manifest={...golden.capabilities,workspaces:[workspace,other]},calls:Array<{receivers:string[];workspaceId:string;operationId:string}>=[];
    await f.page.route('**/v3/owner/personal/execution',async route=>{
      if(route.request().method()==='GET'){const response=await route.fetch(),body=await response.json();return route.fulfill({response,json:{...body,recoveryState:'verified',recovery:{...body.recovery,state:'verified'},identityLink:{state:'active',revision:1}}});}
      const body=route.request().postDataJSON();
      if(body.action==='hosts.status')return route.fulfill({json:{state:'stopped',identity:null,reason:null,addresses:[]}});
      if(body.action==='hosts.list')return route.fulfill({json:{observedAt:Date.now(),nodes:[{nodeId:'PUBLIC-ui-host',revision:'1',os:'macos',arch:'arm64',keyThumbprint:'PUBLIC-thumb',state:'online',lastSeenAt:Date.now(),connectionEpoch:'1'}],pending:[]}});
      if(body.action==='integration.pairing.list')return route.fulfill({json:{kind:'pairing_list',items:[],next:null}});
      if(body.action==='integration.pairing.prepare'){calls.push(body.input);return route.fulfill({status:409,json:{error:'DELIVERY_UNKNOWN'}});}
      return route.continue();
    });
    const cdp=await f.page.context().newCDPSession(f.page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
    await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).click();await f.panel.getByText('已登记本人认证器。',{exact:true}).waitFor();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();
    const upload=(value:unknown)=>({name:'public.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
    await f.panel.getByLabel('运行 OctoDesk 的已配对设备').selectOption('PUBLIC-ui-host');
    await f.panel.getByLabel('Native 公开目录文件',{exact:true}).setInputFiles(upload(manifest));
    await f.panel.getByLabel('同一 Native 的公开健康文件',{exact:true}).setInputFiles(upload({instanceId:manifest.instanceId,fingerprint:manifest.instanceFingerprint,publicKey:golden.pairing.pinnedInstanceKey,contractVersion:manifest.contractVersion,schemaDigest:manifest.schemaDigest,fixturesDigest:manifest.fixturesDigest,secureStorage:true,pendingOperations:0}));
    const select=f.panel.getByLabel('原生工作区');await select.selectOption(workspace.id);
    await f.panel.getByLabel(workspace.modelId,{exact:true}).check();await select.selectOption(other.id);
    expect(await f.panel.getByLabel(workspace.modelId,{exact:true}).count()).toBe(0);expect(await f.panel.getByLabel(other.modelId,{exact:true}).isChecked()).toBe(false);
    await select.selectOption(workspace.id);expect(await f.panel.getByLabel(workspace.modelId,{exact:true}).isChecked()).toBe(false);await f.panel.getByLabel(workspace.modelId,{exact:true}).check();
    await f.panel.getByLabel(/task\.get$/).check();
    await f.panel.getByLabel('从 Native 页面独立核对的完整实例指纹',{exact:true}).fill(manifest.instanceFingerprint);
    await f.panel.getByLabel('已核对设备指纹、原生范围和限额，允许创建本次配对授权',{exact:true}).check();
    await f.panel.getByRole('button',{name:'创建配对文件',exact:true}).click();await expect.poll(()=>calls.length).toBe(1);
    expect(calls[0]).toMatchObject({workspaceId:workspace.id,receivers:[workspace.modelId]});
    expect(await f.panel.getByLabel('原生工作区').isDisabled()).toBe(true);
    expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }finally{await f.close();}
});
it.skipIf(resolveBrowserEngine()!=='chromium')('registers and logs in with actual browser passkey verification, keeps HttpOnly credentials out of JS, and downloads only a public recovery request',async()=>{
  const f=await fixture();try{
    const cdp=await f.page.context().newCDPSession(f.page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
    await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).click();await f.panel.getByText('已登记本人认证器。',{exact:true}).waitFor();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();await f.panel.getByRole('button',{name:'下载公开配对请求',exact:true}).waitFor();
    expect(await f.page.evaluate(()=>document.cookie)).not.toContain('anyvia-execution-session');const cookies=await f.page.context().cookies();expect(cookies.find(cookie=>cookie.name==='anyvia-execution-session')).toMatchObject({httpOnly:true,sameSite:'Strict',path:'/v3/owner/personal/'});
    expect(await f.panel.getByRole('button',{name:'确认链接',exact:true}).isDisabled()).toBe(true);
    const hosts=f.panel.getByRole('region',{name:'执行设备连接',exact:true});await hosts.getByText('尚未启用连接服务',{exact:true}).waitFor();
    expect(await hosts.getByRole('button',{name:'启用连接',exact:true}).isDisabled()).toBe(true);expect(await hosts.getByText('完成独立恢复节点和本人身份链接后，可以启用和管理执行设备。',{exact:true}).count()).toBe(1);
    expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const downloaded=f.page.waitForEvent('download');await f.panel.getByRole('button',{name:'下载公开配对请求',exact:true}).click();const file=await downloaded,path=await file.path();expect(path).not.toBeNull();const content=readFileSync(path!,'utf8');expect(JSON.parse(content).format).toBe('anyvia.recovery.pair-request/1');expect(content).not.toContain('PRIVATE KEY');expect(content).not.toContain(owner);
    // Host recovery presentation uses the same real login; the approval and
    // directory overlay below is synthetic. Real certificate/Owner transaction
    // and TLS coverage lives in integration-host-certificate-recovery.test.ts.
    const identity=await(await f.api('execution')).json(),recoveryFile={format:'anyvia.host.certificate-recovery/1',input:{nodeId:'PUBLIC-recovery-host',operationId:'PUBLIC-recovery-operation',previousCertificateThumbprint:Array(32).fill('AB').join(':'),issuedAt:Date.now()},enrollment:{input:{tenant:identity.tenantId,actorId:identity.actorId,deviceId:identity.deviceId}}};let recoveryCalls=0;
    await f.page.route('**/v3/owner/personal/execution',async route=>{
      if(route.request().method()==='GET'){const response=await route.fetch(),body=await response.json();return route.fulfill({response,json:{...body,recoveryState:'verified',recovery:{...body.recovery,state:'verified'},identityLink:{state:'active',revision:1}}});}
      const body=route.request().postDataJSON();
      if(body.action==='hosts.status')return route.fulfill({json:{state:'listening',identity:{certificate:'PUBLIC-fixture-certificate',installationId:'PUBLIC-fixture-installation',ticketPublicKey:'PUBLIC-fixture-ticket-key',fingerprint:Array(32).fill('CD').join(':'),address:{host:'127.0.0.1',port:12345}},reason:null,addresses:[]}});
      if(body.action==='hosts.list')return route.fulfill({json:{observedAt:Date.now(),pending:[],nodes:[{nodeId:recoveryFile.input.nodeId,revision:'1',os:'darwin',arch:'arm64',keyThumbprint:'PUBLIC-fixture-key',state:'offline',lastSeenAt:0,connectionEpoch:'0'}]}});
      if(body.action==='integration.pairing.list')return route.fulfill({json:{kind:'pairing_list',items:[],next:null}});
      if(body.action==='hosts.certificate.recover'){recoveryCalls++;if(body.request.input.operationId==='PUBLIC-recovery-confirmed')return route.fulfill({json:{node_id:recoveryFile.input.nodeId}});expect(body.request).toEqual(recoveryFile);return route.abort('failed');}
      return route.continue();
    });
    await f.panel.getByRole('button',{name:'重新核验最新水位',exact:true}).click();
    const upload=hosts.getByLabel('原 Host 恢复请求文件',{exact:true}),recover=hosts.getByRole('button',{name:'确认恢复原 Host 证书',exact:true});
    const confirmedFile={...recoveryFile,input:{...recoveryFile.input,operationId:'PUBLIC-recovery-confirmed'}};
    await upload.setInputFiles({name:'confirmed-host-recovery.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(confirmedFile))});await recover.waitFor();expect(await recover.isDisabled()).toBe(true);
    await hosts.getByLabel('已核对这是原 Host，仅恢复同一公钥的到期证书',{exact:true}).check();await recover.click();await expect.poll(()=>recoveryCalls).toBe(1);await hosts.getByText('已提交本次恢复。请在原 Host 查询同一恢复请求；未知结果不重新提交。',{exact:true}).waitFor();expect(await recover.count()).toBe(0);
    await expect.poll(()=>upload.isEnabled()).toBe(true);expect(await hosts.getByRole('alert').allTextContents()).toEqual([]);
    await upload.setInputFiles({name:'host-recovery.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(recoveryFile))});await recover.waitFor();expect(await recover.isDisabled()).toBe(true);
    await hosts.getByLabel('已核对这是原 Host，仅恢复同一公钥的到期证书',{exact:true}).check();await recover.click();await expect.poll(()=>recoveryCalls).toBe(2);await hosts.getByText('已提交本次恢复。请在原 Host 查询同一恢复请求；未知结果不重新提交。',{exact:true}).waitFor();expect(await recover.count()).toBe(0);
    expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await f.page.reload();await f.page.getByLabel('Owner Token',{exact:true}).fill(owner);await f.page.getByRole('button',{name:'解锁',exact:true}).click();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();
    await upload.setInputFiles({name:'same-host-recovery.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(recoveryFile))});await hosts.getByText('已提交本次恢复。请在原 Host 查询同一恢复请求；未知结果不重新提交。',{exact:true}).waitFor();expect(await recover.count()).toBe(0);expect(recoveryCalls).toBe(2);
    await f.panel.getByRole('button',{name:'退出执行身份',exact:true}).click();await expect.poll(()=>f.panel.getByRole('button',{name:'下载公开配对请求',exact:true}).count()).toBe(0);await expect.poll(()=>hosts.count()).toBe(0);expect((await f.api('execution')).status).toBe(200);
    const status=await(await f.api('execution')).json();expect(status).toMatchObject({identityLink:{state:'unlinked',revision:0},recoveryState:'required',executionAuthorized:false});
  }finally{await f.close();}
});

// Presentation overlay delegates Memory actions to a separate real Original
// SQLite fixture. Its Native receipt/identity ports are synthetic; this is not
// pairing, physical authenticator, same-runtime composition or engine proof.
it.skipIf(resolveBrowserEngine()!=='chromium')('ordinary Memory UI reconciles a lost preparation response without repeating the original mutation',async()=>{
 const f=await fixture(),m=await memoryOwnerFixture();try{
  const signing=new PersonalIntegrationMemorySigning(m.db,m.vault,m.actors,m.now),memory={registry:m.registry,sources:m.sources,signing,ownerIntents:m.ownerIntents},operations:string[]=[],approvals:string[]=[];
  const status:PersonalIntegrationPairingStatus={kind:'pairing_status',setupId:'PUBLIC-memory-ui-pair',operationId:'PUBLIC-pair-operation',connectionId:m.connection.connectionId,hostId:m.connection.hostId,instanceId:m.connection.instanceId,workspaceId:null,checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',revision:3,state:'active',phase:'active',grantExpiresAt:Date.now()+3600000,originalGrantState:'active',probeExpiresAt:null,executionAuthorized:false,contractVersion:null,inviteExpiresAt:null,recoveryOf:null,recovery:null,fileName:'public-pair.json',file:null};
  // Structure-only pairing presentation; not a signed Native approval.
  status.file=JSON.parse(readFileSync(new URL('../protocol/fixtures/host-integration-pairing-file.json',import.meta.url),'utf8')).file;status.file!.proposal.body.operations=['memory.resolveRecipients'];
  let queryId='',loseStageResponse=false;
  await f.page.route('**/v3/owner/personal/execution',async route=>{
   const req=route.request();if(req.method()==='GET'){const response=await route.fetch(),body=await response.json();return route.fulfill({response,json:{...body,recoveryState:'verified',recovery:{...body.recovery,state:'verified'},identityLink:{state:'active',revision:1}}});}
   const body=req.postDataJSON();
   if(body.action==='hosts.status')return route.fulfill({json:{state:'stopped',identity:null,reason:null,addresses:[]}});
   if(body.action==='hosts.list')return route.fulfill({json:{observedAt:Date.now(),nodes:[],pending:[]}});
   if(body.action==='integration.pairing.list')return route.fulfill({json:{kind:'pairing_list',items:[status],next:null}});
   if(body.action==='integration.pairing.get')return route.fulfill({json:status});
   if(body.action==='integration.a2a.list')return route.fulfill({json:{kind:'a2a_credentials',connectionId:status.connectionId,items:[]}});
   if(body.action==='integration.command.submit'){queryId=body.draft.operationId;return route.fulfill({json:{kind:'operation',operationId:queryId,effectId:null,receipt:null}});}
   if(body.action==='integration.operation.result'){
    const result={kind:'memory_recipients',receivers:[m.receivers[0]],cursor:null},receipt={...JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')).receipt,connectionId:m.connection.connectionId,operationId:queryId,operation:'memory.resolveRecipients',deliveryState:'accepted',executionState:'succeeded',result,resultDigest:integrationDigest(result),receivedAt:m.now()};return route.fulfill({json:{kind:'operation_result',operationId:queryId,receipt}});
   }
   if(!String(body.action).startsWith('integration.memory.'))return route.continue();
   const action=body.action.slice('integration.'.length),request=parsePersonalMemoryOwner(body,action);
   let result;
   try{result=await memoryOwnerRequest(memory,m.actor,request);}catch(error){return route.fulfill({status:409,json:{error:String(error)}});}
   if(loseStageResponse&&action==='memory.intents.stage'){loseStageResponse=false;return route.fulfill({status:409,json:{error:'PUBLIC lost staged response'}});}
   if(action==='memory.intents.execute'&&result.kind==='memory_intent'&&result.value.state==='confirmed'){
    if(result.value.action==='memory.sources.prepare'){operations.push(result.value.operationId!);return route.fulfill({status:409,json:{error:'PUBLIC simulated lost response'}});}
    if(result.value.action==='memory.receivers.approve'){approvals.push(result.value.operationId!);return route.fulfill({status:409,json:{error:'PUBLIC lost no-op response'}});}
   }
   return route.fulfill({json:result});
  });
  await f.page.route('**/v3/owner/personal/data-context-list?*',route=>route.fulfill({json:m.data.ownerReads().contexts('unified')}));
  const cdp=await f.page.context().newCDPSession(f.page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).click();await f.panel.getByText('已登记本人认证器。',{exact:true}).waitFor();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();
  const recovery=f.panel.getByRole('region',{name:'继续已有配对',exact:true});await recovery.getByRole('button').filter({hasText:m.connection.instanceId}).click();
  const panel=recovery.getByRole('region',{name:'OctoDesk 资料接收与来源',exact:true});await panel.getByLabel('原资料空间',{exact:true}).selectOption('unified');
  const reloadAndAuthenticate=async()=>{await f.page.reload();await f.page.getByLabel('Owner Token',{exact:true}).fill(owner);await f.page.getByRole('button',{name:'解锁',exact:true}).click();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();await recovery.getByRole('button').filter({hasText:m.connection.instanceId}).click();await panel.waitFor();};
  await panel.getByRole('button',{name:'读取已登记接收方',exact:true}).click();await panel.getByText(m.registered[0]!.id,{exact:true}).waitFor();
  await panel.getByRole('button',{name:'读取原资料编译回执',exact:true}).click();await panel.getByLabel('宿主传输回执',{exact:true}).selectOption(m.hostContexts.contexts[0]!.id);await panel.getByLabel('模型发送回执',{exact:true}).selectOption(m.modelContexts.contexts[0]!.id);await panel.getByLabel('双方共同批准的资料版本',{exact:true}).selectOption(m.records[0]!.id);
  const confirm=panel.getByLabel('我已核对本次选择及其范围，确认执行下方登记或撤销操作',{exact:true});await confirm.check();
  const prepare=panel.getByRole('button',{name:'保存这份来源准备记录',exact:true});await prepare.click();await panel.getByRole('alert').filter({hasText:'PUBLIC simulated lost response'}).waitFor();expect(await prepare.isDisabled()).toBe(true);expect(operations).toHaveLength(1);
  await panel.getByRole('button',{name:'刷新原操作记录',exact:true}).click();await expect.poll(()=>panel.getByText('这次修改的返回结果尚不确定。保留原操作标识，暂停新的修改。',{exact:true}).count()).toBe(0);
  expect(operations).toHaveLength(1);expect(await panel.innerText()).toContain(operations[0]);expect(await confirm.isChecked()).toBe(false);
  await panel.getByRole('button',{name:'查询原生接收方',exact:true}).click();const approve=panel.getByRole('button',{name:'登记此原生接收方',exact:true});await approve.waitFor();await confirm.check();await approve.click();await panel.getByText('这次修改的返回结果尚不确定。保留原操作标识，暂停新的修改。',{exact:true}).waitFor();
  await expect.poll(()=>approvals.length).toBe(1);await panel.getByRole('button',{name:'刷新原操作记录',exact:true}).click();await expect.poll(()=>panel.getByText('这次修改的返回结果尚不确定。保留原操作标识，暂停新的修改。',{exact:true}).count()).toBe(0);
  expect(approvals).toHaveLength(1);expect(await panel.innerText()).toContain('原服务已确认本地登记');expect(await panel.innerText()).toContain(approvals[0]);expect(await confirm.isDisabled()).toBe(false);expect((await m.registry.listForOwner(m.actor,m.connection.connectionId,null)).items.every(v=>v.revision===1)).toBe(true);
  await reloadAndAuthenticate();
  await expect.poll(()=>panel.getByText('原服务已确认本地登记',{exact:false}).count()).toBeGreaterThan(0);
  expect(await panel.innerText()).toContain(operations[0]);expect(await panel.innerText()).toContain(approvals[0]);expect(operations).toHaveLength(1);expect(approvals).toHaveLength(1);
  const createKey=panel.getByRole('button',{name:'创建一天有效的来源签名身份',exact:true}),cancel=panel.getByRole('button',{name:'取消尚未执行的记录',exact:true});
  const originalCreate=m.services.signing.create.bind(m.services.signing),keyCalls=vi.spyOn(m.services.signing,'create').mockImplementation(async(...args)=>{await originalCreate(...args);throw Error('PUBLIC Original key result unknown');});
  loseStageResponse=true;await panel.getByLabel('原资料空间',{exact:true}).selectOption('unified');await confirm.check();await createKey.click();
  await panel.getByRole('alert').filter({hasText:'PUBLIC lost staged response'}).waitFor();
  await cancel.waitFor();expect(keyCalls).not.toHaveBeenCalled();await reloadAndAuthenticate();await cancel.waitFor();
  expect(keyCalls).not.toHaveBeenCalled();expect(await cancel.isDisabled()).toBe(true);await confirm.check();await cancel.click();await expect.poll(()=>cancel.count()).toBe(0);
  await panel.getByLabel('原资料空间',{exact:true}).selectOption('unified');await confirm.check();await createKey.click();
  await panel.getByRole('alert').filter({hasText:'PUBLIC Original key result unknown'}).waitFor();expect(keyCalls).toHaveBeenCalledOnce();
  await reloadAndAuthenticate();
  await panel.getByText('执行结果未知，保留查询',{exact:false}).waitFor();expect(keyCalls).toHaveBeenCalledOnce();expect(await cancel.count()).toBe(0);
  await panel.getByLabel('原资料空间',{exact:true}).selectOption('unified');await confirm.check();await createKey.click();
  await panel.getByRole('alert').filter({hasText:'DELIVERY_UNKNOWN'}).waitFor();expect(keyCalls).toHaveBeenCalledOnce();
  expect(await confirm.isDisabled()).toBe(false);const reconcile=panel.getByRole('button',{name:'核对原服务完成记录',exact:true});await reconcile.waitFor();await reconcile.click();await expect.poll(()=>reconcile.count()).toBe(0);expect(keyCalls).toHaveBeenCalledOnce();
  await reloadAndAuthenticate();expect(await reconcile.count()).toBe(0);expect(await panel.getByText('执行结果未知，保留查询',{exact:false}).count()).toBe(0);expect(keyCalls).toHaveBeenCalledOnce();
  for(const r of m.records)expect(await panel.innerText()).not.toContain(r.text);expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  status.originalGrantState='expired';await reloadAndAuthenticate();await recovery.getByRole('region',{name:'原命令记录',exact:true}).getByRole('button',{name:'读取原命令记录',exact:true}).waitFor();expect(status.workspaceId).toBeNull();
  await f.panel.getByRole('button',{name:'退出执行身份',exact:true}).click();await expect.poll(()=>panel.count()).toBe(0);
 }finally{vi.restoreAllMocks();m.close();await f.close();}
});

// Presentation fixture for the durable parent/child recovery handshake. Real
// Original/Execution transaction and signature tests are separate; this is no
// physical authenticator, actual Native fence or joint approval evidence.
it.skipIf(resolveBrowserEngine()!=='chromium').each(['absent','persisted']as const)('first task authorization keeps a lost %s result query-only across browser reload',async outcome=>{
 const f=await fixture();try{
  const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/host-integration-pairing-file.json',import.meta.url),'utf8')),packet=golden.dispositionFile,invite=packet.invite,nativeKey=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')).pairing.pinnedInstanceKey;
  // The general disposition golden intentionally has no selected workspace.
  // This presentation-only fixture must supply the first-task target explicitly.
  packet.publicManifest.workspaces=structuredClone(invite.workspaces);
  const parent:PersonalIntegrationPairingStatus={kind:'pairing_status',setupId:invite.inviteId,operationId:'PUBLIC-first-task-parent',connectionId:invite.connectionId,hostId:invite.hostId,instanceId:invite.octodeskInstanceId,workspaceId:invite.workspaces[0].id,checkoutId:golden.file.placement.checkoutId,profileId:golden.file.placement.profileId,revision:2,state:'proposed',phase:null,grantExpiresAt:invite.maxGrantExpiresAt,originalGrantState:'expired',probeExpiresAt:null,executionAuthorized:false,fileName:'PUBLIC-old.json',file:null,contractVersion:invite.contractVersion,inviteExpiresAt:invite.expiresAt,recoveryOf:null,recovery:{fenceId:packet.disposition.fenceId,fenceRevision:packet.disposition.fenceRevision,fencedAt:packet.disposition.fencedAt,reason:packet.disposition.reason,dispositionDigest:integrationDigest(packet),replacementSetupId:null,inputTemplate:{hostId:invite.hostId,manifest:packet.publicManifest,instancePublicKey:nativeKey,confirmedInstanceFingerprint:packet.publicManifest.instanceFingerprint,workspaceId:invite.workspaces[0].id,namespaceIds:[],operations:['task.get'],receivers:[],purposes:['user-request'],maxCalls:16,maxCostMicros:0}}};
  let child:PersonalIntegrationPairingStatus|null=null;const posts:unknown[]=[],calls:string[]=[];
  await f.page.route('**/v3/owner/personal/execution',async route=>{
   const req=route.request();if(req.method()==='GET'){const response=await route.fetch(),body=await response.json();return route.fulfill({response,json:{...body,recoveryState:'verified',recovery:{...body.recovery,state:'verified'},identityLink:{state:'active',revision:1}}});}
   const body=req.postDataJSON();if(body.action==='hosts.status')return route.fulfill({json:{state:'stopped',identity:null,reason:null,addresses:[]}});if(body.action==='hosts.list')return route.fulfill({json:{observedAt:Date.now(),nodes:[],pending:[]}});
   if(!String(body.action).startsWith('integration.pairing.'))return route.continue();calls.push(body.action);
   if(body.action==='integration.pairing.list')return route.fulfill({json:{kind:'pairing_list',items:[parent],next:null}});
   if(body.action==='integration.pairing.get')return route.fulfill({json:body.setupId===parent.setupId?parent:child});
   if(body.action==='integration.pairing.task.get'){expect(body.connectionId).toBe(parent.connectionId);return route.fulfill({json:{kind:'pairing_list',items:child?[child]:[],next:null}});}
   if(body.action==='integration.pairing.task.authorize'){
    posts.push(body);expect(body.confirmed).toBe(true);expect(body.setupId).toBe(parent.setupId);expect(body.connectionId).toBe(parent.connectionId);expect(body.dispositionDigest).toBe(parent.recovery!.dispositionDigest);expect(body.input).toMatchObject({operations:['task.get','task.create','task.cancel'],receivers:[invite.workspaces[0].modelId],namespaceIds:[],maxCalls:16,maxCostMicros:20000});
    if(outcome==='persisted')child={...parent,setupId:'PUBLIC-first-task-epoch-2',operationId:body.input.operationId,revision:1,state:'intent',originalGrantState:'missing',grantExpiresAt:body.input.grantExpiresAt,recovery:null,inviteExpiresAt:null};
    return route.fulfill({status:409,json:{error:'PUBLIC unknown first task authorization'}});
   }
   throw Error('Unexpected first task action '+body.action);
  });
  const cdp=await f.page.context().newCDPSession(f.page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).click();await f.panel.getByText('已登记本人认证器。',{exact:true}).waitFor();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();
  const recovery=f.panel.getByRole('region',{name:'继续已有配对',exact:true});await recovery.getByRole('button').filter({hasText:parent.instanceId}).click();
  const section=recovery.getByRole('region',{name:'原连接的首次任务授权',exact:true}),prepare=section.getByRole('button',{name:'准备原连接的新任务授权',exact:true});
  expect(await prepare.isDisabled()).toBe(true);await section.getByRole('checkbox').check();await prepare.click();await recovery.getByRole('alert').filter({hasText:'PUBLIC unknown first task authorization'}).waitFor();expect(posts).toHaveLength(1);expect(await prepare.isDisabled()).toBe(true);
  await f.page.reload();await f.page.getByLabel('Owner Token',{exact:true}).fill(owner);await f.page.getByRole('button',{name:'解锁',exact:true}).click();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();await recovery.getByRole('button').filter({hasText:parent.instanceId}).click();
  expect(await prepare.isDisabled()).toBe(true);expect(await section.getByRole('checkbox').isChecked()).toBe(false);await section.getByRole('button',{name:'查询原任务授权准备结果',exact:true}).click();
  if(outcome==='persisted')await recovery.getByText('原准备意图已保存，尚未发布邀请',{exact:true}).waitFor();else expect(await prepare.isDisabled()).toBe(true);
  expect(posts).toHaveLength(1);expect(calls).not.toContain('integration.pairing.reprepare');expect(calls).not.toContain('integration.pairing.prepare');expect(parent.recovery!.replacementSetupId).toBeNull();
 }finally{await f.close();}
});
it.skipIf(resolveBrowserEngine()!=='chromium').each(['expired','stale'] as const)('ordinary %s recovery queries the same child after a lost replacement response and never republishes the old invite',async originalGrantState=>{
 const f=await fixture();try{
  const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/host-integration-pairing-file.json',import.meta.url),'utf8')),packet=golden.dispositionFile,invite=packet.invite,nativeKey=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')).pairing.pinnedInstanceKey;
  let parent:PersonalIntegrationPairingStatus={kind:'pairing_status',setupId:invite.inviteId,operationId:'PUBLIC-old-pair-operation',connectionId:invite.connectionId,hostId:invite.hostId,instanceId:invite.octodeskInstanceId,workspaceId:invite.workspaces[0].id,checkoutId:golden.file.placement.checkoutId,profileId:golden.file.placement.profileId,revision:2,state:'proposed',phase:null,grantExpiresAt:invite.maxGrantExpiresAt,originalGrantState,probeExpiresAt:null,executionAuthorized:false,fileName:'PUBLIC-old.json',file:null,contractVersion:invite.contractVersion,inviteExpiresAt:invite.expiresAt,recoveryOf:null,recovery:null};
  let child:PersonalIntegrationPairingStatus|null=null,other:PersonalIntegrationPairingStatus|null=null;const calls:string[]=[],operations:string[]=[],expiries:number[]=[];
  await f.page.route('**/v3/owner/personal/execution',async route=>{
   const req=route.request();if(req.method()==='GET'){const response=await route.fetch(),body=await response.json();return route.fulfill({response,json:{...body,recoveryState:'verified',recovery:{...body.recovery,state:'verified'},identityLink:{state:'active',revision:1}}});}
   const body=req.postDataJSON();if(body.action==='hosts.status')return route.fulfill({json:{state:'stopped',identity:null,reason:null,addresses:[]}});if(body.action==='hosts.list')return route.fulfill({json:{observedAt:Date.now(),nodes:[],pending:[]}});
   if(!String(body.action).startsWith('integration.pairing.'))return route.continue();calls.push(body.action);
   if(body.action==='integration.pairing.list')return route.fulfill({json:{kind:'pairing_list',items:[parent,...(other?[other]:[]),...(child?[child]:[])],next:null}});
   if(body.action==='integration.pairing.get')return route.fulfill({json:body.setupId===parent.setupId?parent:body.setupId===other?.setupId?other:child});
   if(body.action==='integration.pairing.disposition.import'){
    expect(body.setupId).toBe(parent.setupId);expect(body.file).toEqual(packet);
    parent={...parent,recovery:{fenceId:packet.disposition.fenceId,fenceRevision:packet.disposition.fenceRevision,fencedAt:packet.disposition.fencedAt,reason:packet.disposition.reason,dispositionDigest:integrationDigest(packet),replacementSetupId:null,inputTemplate:{hostId:parent.hostId,manifest:packet.publicManifest,instancePublicKey:nativeKey,confirmedInstanceFingerprint:packet.publicManifest.instanceFingerprint,workspaceId:parent.workspaceId,namespaceIds:[],operations:invite.operations,receivers:invite.receivers,purposes:invite.purposes,maxCalls:16,maxCostMicros:0}}};other={...structuredClone(parent),setupId:'PUBLIC-other-fenced-pair',operationId:'PUBLIC-other-operation',connectionId:'PUBLIC-other-connection',recovery:{...parent.recovery!,fenceId:'PUBLIC/other/Native/fence',dispositionDigest:integrationDigest('PUBLIC other original negative fact')}};return route.fulfill({json:parent});
   }
   if(body.action==='integration.pairing.reprepare'){
    expect(body.setupId).toBe(parent.setupId);operations.push(body.input.operationId);expiries.push(body.input.grantExpiresAt);if(operations.length===1)return route.fulfill({status:409,json:{error:'PUBLIC unknown before child persistence'}});child={...parent,setupId:'PUBLIC-same-durable-child',operationId:body.input.operationId,revision:1,state:'intent',originalGrantState:'missing',grantExpiresAt:body.input.grantExpiresAt,recoveryOf:parent.setupId,recovery:null,inviteExpiresAt:null};parent={...parent,recovery:{...parent.recovery!,replacementSetupId:child.setupId}};return route.fulfill({status:409,json:{error:'PUBLIC replacement response lost'}});
   }
   throw Error('Unexpected recovery action '+body.action);
  });
  const cdp=await f.page.context().newCDPSession(f.page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
  await f.panel.getByRole('button',{name:'登记本人认证器',exact:true}).click();await f.panel.getByText('已登记本人认证器。',{exact:true}).waitFor();await f.panel.getByRole('button',{name:'验证本人身份',exact:true}).click();
  const recovery=f.panel.getByRole('region',{name:'继续已有配对',exact:true});await recovery.getByRole('button').filter({hasText:parent.instanceId}).click();
  expect(await recovery.getByRole('button',{name:'下载公开配对请求',exact:true}).count()).toBe(0);
  await recovery.getByLabel('导入 Host 核验过的 Native 签名封禁文件',{exact:true}).setInputFiles({name:'disposition.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
  await recovery.getByText('原邀请已由 OctoDesk 封禁',{exact:true}).waitFor();await recovery.getByRole('button',{name:'查询原记录',exact:true}).first().click();
  const confirmation=recovery.getByLabel('我确认同一设备和工作区的上述范围、次数、费用上限及新的有效期',{exact:true});await confirmation.check();
  await recovery.getByRole('button').filter({hasText:'PUBLIC-other-connection'}).click();await recovery.getByText('PUBLIC-other-connection',{exact:true}).waitFor();expect(await confirmation.isChecked()).toBe(false);expect(await recovery.getByRole('button',{name:'创建同范围的新授权',exact:true}).isDisabled()).toBe(true);
  await recovery.getByRole('button').filter({hasText:parent.connectionId}).click();await recovery.getByText(parent.connectionId,{exact:true}).waitFor();const duration=recovery.getByRole('spinbutton');await duration.fill('2');await confirmation.check();await recovery.getByRole('button',{name:'创建同范围的新授权',exact:true}).click();
  await recovery.getByRole('alert').filter({hasText:'PUBLIC unknown before child persistence'}).waitFor();
  await recovery.getByRole('button').filter({hasText:'PUBLIC-other-connection'}).click();await recovery.getByText('PUBLIC-other-connection',{exact:true}).waitFor();await duration.fill('1');await recovery.getByRole('button').filter({hasText:parent.connectionId}).click();await recovery.getByText(parent.connectionId,{exact:true}).waitFor();expect(await duration.inputValue()).toBe('2');expect(await duration.isDisabled()).toBe(true);expect(await confirmation.isChecked()).toBe(false);await confirmation.check();await recovery.getByRole('button',{name:'查询并继续原配对操作',exact:true}).click();
  await recovery.getByRole('alert').filter({hasText:'PUBLIC replacement response lost'}).waitFor();await recovery.getByRole('button',{name:'查询并继续原配对操作',exact:true}).click();
  await recovery.getByText('原准备意图已保存，尚未发布邀请',{exact:true}).waitFor();expect(await recovery.innerText()).toContain(parent.connectionId);expect(await recovery.innerText()).toContain(parent.workspaceId!);expect(operations).toHaveLength(2);expect(new Set(operations).size).toBe(1);expect(expiries[0]).toBe(expiries[1]);expect(expiries[0]!).toBeGreaterThan(Date.now()+3600000);expect(calls.filter(c=>c==='integration.pairing.reprepare')).toHaveLength(2);expect(calls.some(c=>c==='integration.pairing.prepare'||c==='integration.pairing.resume'||c==='integration.pairing.import')).toBe(false);
  expect(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 }finally{await f.close();}
});
