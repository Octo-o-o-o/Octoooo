import {it,expect} from 'vitest';
import {chromium,firefox,webkit} from 'playwright';
import {WebSocket} from 'ws';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ownerProtocolFixture} from './opencode-linux-owner-model-fixture.js';
import {Inbox} from './helpers/r6-gateway.js';

it('UPGRADE.T10.373 Owner model consent binds paired device input to real HTTP and sole Dispatch',async()=>{
 const engine=process.env.OCTO_BROWSER_ENGINE as 'chromium'|'firefox'|'webkit';
 const f=await ownerProtocolFixture('node',true),browser=await({chromium,firefox,webkit})[engine].launch({headless:true});
 let socket:WebSocket|undefined;const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(15000);
 try{
  // 官方二进制只做隔离诊断；任务接收方是显式软件协议对端，不调用供应商账户。
  const diagnosed=await f.post('connections',{action:'diagnose',spaceId:'unified',id:f.connection.id,revision:f.connection.revision,expected:f.expected});
  expect(diagnosed.status).toBe(200);const connection=await diagnosed.json() as {id:string;revision:number;state:string};
  expect(connection.state).toBe('verified_transport');
  const prepared=await f.post('opencode-invocations',{action:'prepare',spaceId:'unified',connectionId:connection.id,connectionRevision:connection.revision,expected:f.expected});expect(prepared.status).toBe(200);
  socket=new WebSocket(f.address.url.replace('http','ws')+'/ws');const inbox=new Inbox(socket);await inbox.next('hello');
  socket.send(JSON.stringify({type:'pair.request',device_id:'model-input-phone',label:'Explicit input phone',protocol_version:'1.1.0',capabilities:['device_profile','presentation_tiers']}));
  const challenge=await inbox.next('pairing.required');
  const approved=await fetch(f.address.url+`/v1/pairings/${String(challenge.code)}/approve`,{method:'POST',headers:{Authorization:`Bearer ${f.owner}`,'Content-Type':'application/json'},body:JSON.stringify({role:'surface',target:'web-surface',scopes:['activity:view']})});expect(approved.status).toBe(200);const {token}=await approved.json() as {token:string};
  const devicePost=(body:unknown)=>fetch(f.address.url+'/v3/device/personal/input',{method:'POST',headers:{Authorization:`Bearer ${token}`,'x-octo-device-id':'model-input-phone','Octoooo-Protocol-Version':'1.1.0','Content-Type':'application/json'},body:JSON.stringify(body)});
  expect(await(await devicePost({action:'catalog'})).json()).toEqual({version:1,permissions:[]});
  await page.goto((f.origin??f.address.url)+'/owner#o-devices');await page.getByLabel('Owner Token',{exact:true}).fill(f.owner);await page.getByRole('button',{name:'解锁',exact:true}).click();
  const panel=page.getByRole('region',{name:'设备主动输入'});
  await panel.getByLabel('提交设备').selectOption('model-input-phone');await panel.getByLabel('限定事项').selectOption(f.c.id);await panel.getByLabel('精确原生连接').selectOption(connection.id);
  await panel.getByLabel('允许在设备显示的标签',{exact:true}).fill('Explicit model question');
  const grant=panel.getByRole('button',{name:'授予设备文本提交权限',exact:true});expect(await grant.isDisabled()).toBe(true);
  await panel.getByRole('button',{name:'核对模型、接收方和单次预算',exact:true}).click();
  const preview=panel.getByLabel('原设备输入费用预览');await expect.poll(()=>preview.innerText()).toContain('owner-preview-synthetic-recipient');expect(await preview.innerText()).toContain('claude-haiku-4-5-20251001');expect(await preview.innerText()).toContain('USD 0.420480');expect(await grant.isDisabled()).toBe(true);
  await panel.getByRole('checkbox',{name:/^我允许此设备在上述范围提交文本/}).check();await grant.click();await panel.getByRole('button',{name:'撤销设备输入',exact:true}).waitFor();
  const catalog=await(await devicePost({action:'catalog'})).json() as {permissions:Array<{id:string;target:{hostId:string;connectionId:string};perSubmission:{costUnit:string;maxCostMicros:number}}>};expect(catalog.permissions).toHaveLength(1);const permission=catalog.permissions[0]!;expect(permission.perSubmission).toMatchObject({costUnit:'USD-micro',maxCostMicros:420480});
  const input={id:randomUUID(),permissionId:permission.id,requestId:randomUUID(),draftId:randomUUID(),draftRevision:1,text:'question',route:{hostId:permission.target.hostId,connectionId:permission.target.connectionId}},body={action:'submit',input,expected:f.expected};
  const sent=await devicePost(body);expect(sent.status).toBe(200);expect(await sent.json()).toMatchObject({requestId:input.requestId,execution:'not_attested'});await expect.poll(()=>f.writes.filter(v=>v.path.endsWith('/prompt')).length).toBe(1);
  expect((await devicePost(body)).status).toBe(200);expect(f.writes.filter(v=>v.path.endsWith('/prompt'))).toHaveLength(1);
  // Disabled also means the revoke request is in flight; await its committed receipt and refreshed UI.
  const revoked=page.waitForResponse(response=>response.url().endsWith('/v3/owner/personal/device-input')&&response.request().method()==='POST'&&response.request().postDataJSON()?.action==='revoke');
  await panel.getByRole('button',{name:'撤销设备输入',exact:true}).click();
  const revokeReceipt=await revoked;expect(revokeReceipt.status()).toBe(200);expect(await revokeReceipt.json()).toMatchObject({permission:{id:permission.id,state:'revoked'}});
  await expect.poll(()=>panel.getByRole('listitem').filter({hasText:'Explicit model question'}).innerText()).toContain('已撤销');
  const blocked=await devicePost({...body,input:{...input,id:randomUUID(),requestId:randomUUID()}});expect(blocked.status).toBe(403);expect(f.writes.filter(v=>v.path.endsWith('/prompt'))).toHaveLength(1);
 }finally{const out=join('artifacts/w13-native-root-integration/model-browser',engine,randomUUID());mkdirSync(out,{recursive:true});writeFileSync(join(out,'page.txt'),await page.locator('body').innerText());await page.screenshot({path:join(out,'page.png'),fullPage:true});socket?.terminate();await browser.close();await f.close();}
},90000);
