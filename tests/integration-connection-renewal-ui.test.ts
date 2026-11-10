import {expect,it,vi} from 'vitest';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import type {PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';
import {validOwnerResponse} from '../apps/web/src/owner/responses.js';
import {approvedRenewalFixture} from './integration-connection-renewal-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
import {randomUUID} from 'node:crypto';

it('Owner browser requires explicit context/deadline confirmation and finds the same committed renewal after a lost response and reload',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
  const server=createServer();try{
    f.advance(2500);clock.mockImplementation(f.now);let posts=0;const postedIds:string[]=[];
    const status:PersonalIntegrationPairingStatus={kind:'pairing_status',setupId:f.parent.id,operationId:f.parent.input.operationId,connectionId:f.parent.scope.connectionId,hostId:f.parent.host.hostId,instanceId:f.parent.scope.instanceId,workspaceId:f.parent.selection.workspaceId,checkoutId:f.parent.selection.checkoutId,profileId:f.parent.profileId,revision:f.parent.revision,state:'active',phase:'active',grantExpiresAt:f.parent.input.grantExpiresAt,originalGrantState:'expired',probeExpiresAt:null,executionAuthorized:false,contractVersion:f.parent.proposal!.body.contractVersion,inviteExpiresAt:f.parent.proposal!.body.expiresAt,recoveryOf:null,recovery:null,fileName:'PUBLIC.json',file:null};
    const compiled=await build({write:false,bundle:true,format:'esm',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},stdin:{resolveDir:resolve('apps/web'),loader:'tsx',contents:`import React from 'react';import{createRoot}from'react-dom/client';import{PersonalExecutionRenewal}from'./src/owner/personal-execution-renewal.tsx';import{OwnerClient}from'./src/owner/client.ts';const client=new OwnerClient(location.origin);client.bind('PUBLIC-software-owner');createRoot(document.getElementById('root')).render(<PersonalExecutionRenewal client={client} expected={${JSON.stringify(f.actor.ownerBoundary)}} session={${JSON.stringify({actorId:f.actor.scope.actor,deviceId:f.actor.scope.device,csrf:'PUBLIC-csrf'})}} connection={${JSON.stringify(status)}} ready={true} onOpen={id=>document.getElementById('opened').textContent=id}/>);`}});
    server.on('request',async(req,res)=>{try{
      if(req.url==='/app.js'){res.setHeader('content-type','text/javascript');res.end(compiled.outputFiles[0]!.text);return;}
      if(req.method!=='POST'){res.setHeader('content-type','text/html');res.end('<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><output id="opened"></output><script type="module" src="/app.js"></script>');return;}
      const chunks:Buffer[]=[];for await(const part of req)chunks.push(Buffer.from(part));const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));res.setHeader('content-type','application/json');
      if(req.headers.authorization!=='Bearer PUBLIC-software-owner')throw Error('PUBLIC wrong fixture owner');
      if(input.action==='integration.pairing.renewal.get'){res.end(JSON.stringify(await f.setups.renewalStatus(f.actor,f.parent.id)));return;}
      if(input.action==='integration.pairing.renewal.prepare'){posts++;postedIds.push(input.operationId);await f.setups.renew(f.actor,f.parent.id,input);res.statusCode=409;res.end(JSON.stringify({error:'PUBLIC committed renewal response lost'}));return;}
      if(input.action==='integration.pairing.renewal.reconcile'){const{operationId,grantExpiresAt,approvalDigest,context}=input;res.end(JSON.stringify(await f.setups.reconcileRenewalRequest(f.actor,f.parent.id,{operationId,grantExpiresAt,approvalDigest,context})));return;}
      throw Error('PUBLIC unexpected action');
    }catch(e){res.statusCode=409;res.end(JSON.stringify({error:String(e)}));}});
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();if(!address||typeof address==='string')throw Error('fixture address');
    browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:390,height:844}});await page.addInitScript(n=>{Date.now=()=>n;},f.now());
    await page.goto('http://127.0.0.1:'+address.port);await page.getByRole('button',{name:'核对原连接与剩余额度',exact:true}).click();const prepare=page.getByRole('button',{name:'确认并准备同连接续期文件',exact:true});await prepare.waitFor();expect(await prepare.isDisabled()).toBe(true);
    const nativeContext=f.context();nativeContext.previousApprovalDigest=nativeContext.previousApprovalDigest.slice(7);nativeContext.expiresAt=f.now()+1000;const upload=page.getByLabel('导入 Mac 原连接导出的续期目录（十分钟有效）',{exact:true});await upload.setInputFiles({name:'PUBLIC-native-context.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(nativeContext))});await page.getByText('已选原批准的续期目录 / 技术截止时间：',{exact:false}).waitFor();await page.getByRole('checkbox').check();f.advance(1001);await page.evaluate(n=>{Date.now=()=>n;},f.now());await prepare.click();await page.getByRole('alert').filter({hasText:'续期目录已过期'}).waitFor();expect(posts).toBe(0);expect(await upload.isEnabled()).toBe(true);
    // Restore a browser's retained pre-admission request. The server must
    // establish its nonpublication before the UI unlocks its fixed fields.
    const recoveredId=randomUUID(),stored={operationId:recoveredId,grantExpiresAt:f.now()+60000,approvalDigest:'sha256:'+nativeContext.previousApprovalDigest,context:nativeContext};await page.evaluate(({key,value})=>sessionStorage.setItem(key,JSON.stringify(value)),{key:'octoooo.owner.approved-renewal.'+f.actor.ownerBoundary.nodeId+'.'+f.actor.scope.actor+'.'+f.parent.id,value:stored});await page.reload();await page.evaluate(n=>{Date.now=()=>n;},f.now());await page.getByRole('button',{name:'核对原连接与剩余额度',exact:true}).click();expect(await upload.isDisabled()).toBe(true);await page.getByRole('button',{name:'核实原请求是否已保存，或已过期且从未发布',exact:true}).click();await page.getByText('Gateway 已正式记录旧请求过期前从未保存授权意图。',{exact:false}).waitFor();expect(await upload.isEnabled()).toBe(true);
    const fresh=f.context();fresh.previousApprovalDigest=fresh.previousApprovalDigest.slice(7);await upload.setInputFiles({name:'PUBLIC-native-context-fresh.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fresh))});await page.getByText('已选原批准的续期目录 / 技术截止时间：',{exact:false}).waitFor();const resumePrepare=page.getByRole('button',{name:'继续原续期操作',exact:true});expect(await resumePrepare.isDisabled()).toBe(true);await page.getByRole('checkbox').check();await resumePrepare.click();await page.getByRole('alert').waitFor();expect(posts).toBe(1);expect(postedIds).toEqual([recoveredId]);
    const committed=(await f.setups.renewalStatus(f.actor,f.parent.id)).successorSetupId!;await page.reload();await page.getByRole('button',{name:'核对原连接与剩余额度',exact:true}).click();await page.getByRole('button',{name:'打开已保存的续期记录',exact:true}).click();expect(await page.locator('#opened').textContent()).toBe(committed);expect(posts).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }finally{await browser?.close();await new Promise<void>(resolve=>server.close(()=>resolve()));await f.close();clock.mockRestore();}
},45000);

it('private Owner renewal response validates the request binding without broadening the SDK response contract',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await approvedRenewalFixture();try{
    const request={action:'integration.pairing.renewal.get',setupId:f.parent.id,connectionId:f.parent.scope.connectionId},body=await f.setups.renewalStatus(f.actor,f.parent.id),validate=(value:unknown)=>validOwnerResponse('personal-execution','/v3/owner/personal/execution',value,JSON.stringify(request));
    expect(validate(body)).toBe(true);expect(validate({...body,connectionId:'PUBLIC-other'})).toBe(false);expect(validate({...body,inputTemplate:{...body.inputTemplate,operations:'task.create'}})).toBe(false);expect(validate({...body,unexpected:true})).toBe(false);
  }finally{await f.close();clock.mockRestore();}
});
