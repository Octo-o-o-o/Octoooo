import {it,expect} from 'vitest';
import {chromium,firefox,webkit} from 'playwright';
import {WebSocket} from 'ws';
import {randomUUID,createHash} from 'node:crypto';
import {publishOwnedProviderMedia,listOwnedProviderMedia} from '../../apps/gateway/src/modules/shared/owned-provider-media.js';
import type {ManagedOpenCodeInvocations} from '../../apps/gateway/src/gateway/personal-opencode-managed.js';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ownerProtocolFixture} from './owner-model-fixture.js';
import {Inbox} from '../../tests/helpers/r6-gateway.js';

it('UPGRADE.T10.411 Owner image upload permission remains separate from disclosure',async()=>{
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
  await panel.getByRole('checkbox',{name:/允许此次权限提交精确授权图片/}).check();const grant=panel.getByRole('button',{name:'授予设备文本与图片提交权限',exact:true});expect(await grant.isDisabled()).toBe(true);
  await panel.getByRole('button',{name:'核对模型、接收方和单次预算',exact:true}).click();
  const preview=panel.getByLabel('原设备输入费用预览');await expect.poll(()=>preview.innerText()).toContain('owner-preview-synthetic-recipient');expect(await preview.innerText()).toContain('claude-haiku-4-5-20251001');expect(await preview.innerText()).toContain('USD 0.420480');expect(await grant.isDisabled()).toBe(true);
  await panel.getByRole('checkbox',{name:/我允许此设备在上述范围/}).check();await grant.click();await panel.getByRole('button',{name:'撤销设备输入',exact:true}).waitFor();
  const catalog=await(await devicePost({action:'catalog'})).json() as {permissions:Array<{id:string;target:{hostId:string;connectionId:string};perSubmission:{costUnit:string;maxCostMicros:number}}>};expect(catalog.permissions).toHaveLength(1);const permission=catalog.permissions[0]!;expect(permission.perSubmission).toMatchObject({costUnit:'USD-micro',maxCostMicros:420480});
  const media=page.getByRole('region',{name:'设备媒体上传权限'});await media.getByLabel('原设备输入许可',{exact:true}).selectOption(permission.id);await media.getByLabel('单张上限 KiB',{exact:true}).fill('512');expect(await media.getByRole('button',{name:'登记图片上传许可',exact:true}).isDisabled()).toBe(true);await media.getByRole('checkbox',{name:/只批准上述设备/}).check();await media.getByRole('button',{name:'登记图片上传许可',exact:true}).click();await media.getByRole('button',{name:'撤销此上传许可',exact:true}).waitFor();
  const policies=await f.post('device-media',{action:'list',spaceId:'unified',expected:f.expected});expect(policies.status).toBe(200);const policyPage=await policies.json() as {policies:Array<{id:string}>};expect(policyPage.policies).toHaveLength(1);
  expect(f.writes.filter(v=>v.path.endsWith('/prompt'))).toHaveLength(0);
  await media.getByRole('button',{name:'查看上传授权历史',exact:true}).click();await media.getByLabel('上传授权历史').waitFor();await media.getByRole('button',{name:'撤销此上传许可',exact:true}).click();await expect.poll(()=>media.getByRole('button',{name:'撤销此上传许可',exact:true}).isDisabled()).toBe(true);
  expect((await f.post('vault',{action:'lock'})).status).toBe(200);await page.getByRole('region',{name:'设备媒体上传权限'}).waitFor({state:'detached',timeout:15000}); // Owner status poll is 8s; retain its actual bounded refresh, not Vitest default 1s.

 }finally{const out=join('artifacts/w13-native-authorized-media-development/browser-evidence',engine,randomUUID());mkdirSync(out,{recursive:true});writeFileSync(join(out,'page.txt'),await page.locator('body').innerText());await page.screenshot({path:join(out,'page.png'),fullPage:true});socket?.terminate();await browser.close();await f.close();}
},90000);

it('UPGRADE.T10.413 Owner two image grants compile exact context then Device HTTP sends once to explicit software OpenCode peer',async()=>{
 const engine=process.env.OCTO_BROWSER_ENGINE as 'chromium'|'firefox'|'webkit';
 const f=await ownerProtocolFixture('node',true),browser=await({chromium,firefox,webkit})[engine].launch({headless:true});
 let removeOwned:(()=>void)|undefined;let socket:WebSocket|undefined;const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(15000);
 try{
  // 官方二进制只做隔离诊断；任务接收方是显式软件协议对端，不调用供应商账户。
  const diagnosed=await f.post('connections',{action:'diagnose',spaceId:'unified',id:f.connection.id,revision:f.connection.revision,expected:f.expected});
  expect(diagnosed.status).toBe(200);const connection=await diagnosed.json() as {id:string;revision:number;state:string};
  expect(connection.state).toBe('verified_transport');
  const prepared=await f.post('opencode-invocations',{action:'prepare',spaceId:'unified',connectionId:connection.id,connectionRevision:connection.revision,expected:f.expected});expect(prepared.status).toBe(200);const managed=(f.gateway as unknown as {personalOpenCodeManaged:ManagedOpenCodeInvocations}).personalOpenCodeManaged;const binding=managed.binding('unified',connection.id);removeOwned=publishOwnedProviderMedia(binding,()=>{managed.binding('unified',connection.id);});const recipient=listOwnedProviderMedia().find(p=>p.sessionId===binding.instanceEpoch)!;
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
  await panel.getByRole('checkbox',{name:/允许此次权限提交精确授权图片/}).check();const grant=panel.getByRole('button',{name:'授予设备文本与图片提交权限',exact:true});expect(await grant.isDisabled()).toBe(true);
  await panel.getByRole('button',{name:'核对模型、接收方和单次预算',exact:true}).click();
  const preview=panel.getByLabel('原设备输入费用预览');await expect.poll(()=>preview.innerText()).toContain('owner-preview-synthetic-recipient');expect(await preview.innerText()).toContain('claude-haiku-4-5-20251001');expect(await preview.innerText()).toContain('USD 0.420480');expect(await grant.isDisabled()).toBe(true);
  await panel.getByRole('checkbox',{name:/我允许此设备在上述范围/}).check();await grant.click();await panel.getByRole('button',{name:'撤销设备输入',exact:true}).waitFor();
  const catalog=await(await devicePost({action:'catalog'})).json() as {permissions:Array<{id:string;target:{hostId:string;connectionId:string};perSubmission:{costUnit:string;maxCostMicros:number}}>};expect(catalog.permissions).toHaveLength(1);const permission=catalog.permissions[0]!;expect(permission.perSubmission).toMatchObject({costUnit:'USD-micro',maxCostMicros:420480});
  const media=page.getByRole('region',{name:'设备媒体上传权限'});await media.getByLabel('原设备输入许可',{exact:true}).selectOption(permission.id);await media.getByLabel('单张上限 KiB',{exact:true}).fill('512');expect(await media.getByRole('button',{name:'登记图片上传许可',exact:true}).isDisabled()).toBe(true);await media.getByRole('checkbox',{name:/只批准上述设备/}).check();await media.getByRole('button',{name:'登记图片上传许可',exact:true}).click();await media.getByRole('button',{name:'撤销此上传许可',exact:true}).waitFor();
  const policies=await f.post('device-media',{action:'list',spaceId:'unified',expected:f.expected});expect(policies.status).toBe(200);const policyPage=await policies.json() as {policies:Array<{id:string}>};expect(policyPage.policies).toHaveLength(1);
  expect(f.writes.filter(v=>v.path.endsWith('/prompt'))).toHaveLength(0);
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jp1sAAAAASUVORK5CYII=','base64'),draftId=randomUUID(),sha256=createHash('sha256').update(bytes).digest('hex');
  const mediaPost=(body:unknown)=>fetch(f.address.url+'/v3/device/personal/media',{method:'POST',headers:{Authorization:`Bearer ${token}`,'x-octo-device-id':'model-input-phone','content-type':'application/json'},body:JSON.stringify(body)});
  const preparedUpload=await mediaPost({action:'prepare',expected:f.expected,input:{requestId:randomUUID(),policyId:policyPage.policies[0]!.id,manifest:{version:1,draftId,draftRevision:1,parts:[{kind:'image',id:randomUUID(),revision:1,mimeType:'image/png',byteLength:bytes.length,sha256}]}}});expect(preparedUpload.status).toBe(200);const upload=await preparedUpload.json() as {id:string;attachmentId:string};
  const uploaded=await fetch(f.address.url+'/v3/device/personal/media?id='+upload.id+'&revision=1',{method:'PUT',headers:{Authorization:`Bearer ${token}`,'x-octo-device-id':'model-input-phone','content-type':'application/octet-stream','x-anyvia-personal-boundary':JSON.stringify(f.expected)},body:bytes});expect(uploaded.status).toBe(200);expect(await uploaded.json()).toMatchObject({state:'ready',disclosure:'not_authorized'});
  await page.goto((f.origin??f.address.url)+'/owner#o-personal');await page.getByRole('button',{name:'管理资料读取与披露授权',exact:true}).click();const details=page.getByRole('region',{name:'精确图片处理与披露'});await details.getByRole('checkbox',{name:/image\/png/}).check();await details.getByLabel('图片用于哪个原事项',{exact:true}).selectOption(f.c.id);await details.getByLabel('真实受管接收实例',{exact:true}).selectOption(recipient.id);await details.getByRole('button',{name:'重新核对未来 45 秒范围',exact:true}).click();
  const compile=details.getByRole('button',{name:'按两份授权准备原媒体范围',exact:true});expect(await compile.isDisabled()).toBe(true);await details.getByRole('checkbox',{name:/允许本机编译器读取/}).check();await details.getByRole('button',{name:'登记图片处理读取授权',exact:true}).click();await expect.poll(()=>details.getByRole('button',{name:'登记图片处理读取授权',exact:true}).isDisabled()).toBe(true);expect(await compile.isDisabled()).toBe(true);await details.getByRole('checkbox',{name:/另外允许将同一组图片/}).check();await details.getByRole('button',{name:'登记图片接收方披露授权',exact:true}).click();await expect.poll(()=>compile.isEnabled()).toBe(true);await compile.click();await details.getByText(/原编译范围/).waitFor();
  const choices=await devicePost({action:'mediaContexts',input:{permissionId:permission.id,draftId,draftRevision:1,sessionIds:[upload.id]},expected:f.expected});expect(choices.status).toBe(200);const options=await choices.json() as {options:Array<{id:string}>};expect(options.options).toHaveLength(1);const input={id:randomUUID(),permissionId:permission.id,requestId:randomUUID(),draftId,draftRevision:1,text:'Describe the public image.',route:{hostId:permission.target.hostId,connectionId:permission.target.connectionId},media:{contextId:options.options[0]!.id,sessionIds:[upload.id]}},body={action:'submit',input,expected:f.expected};
  const submitted=await devicePost(body);expect(submitted.status).toBe(200);await submitted.json();await expect.poll(()=>f.writes.filter(w=>w.path.endsWith('/prompt')).length).toBe(1);expect((f.writes.find(w=>w.path.endsWith('/prompt'))!.body as {prompt:{files:unknown[]}}).prompt.files).toEqual([{uri:'data:image/png;base64,'+bytes.toString('base64')}]);expect((await devicePost(body)).status).toBe(200);expect(f.writes.filter(w=>w.path.endsWith('/prompt'))).toHaveLength(1);

 }finally{const out=join('artifacts/w13-native-authorized-media-development/browser-evidence',engine,randomUUID());mkdirSync(out,{recursive:true});writeFileSync(join(out,'page.txt'),await page.locator('body').innerText());await page.screenshot({path:join(out,'page.png'),fullPage:true});removeOwned?.();socket?.terminate();await browser.close();await f.close();}
},90000);
