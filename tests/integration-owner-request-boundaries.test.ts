import {expect,it,vi} from 'vitest';
import type {IncomingMessage} from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {integrationDigest,signIntegrationPairingApproval,verifyIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import {counterSignHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {Gateway} from '../apps/gateway/src/gateway.js';
import type {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {personalIntegrationOwnerHttp} from '../apps/gateway/src/gateway/personal-integration-owner-http.js';
import {PERSONAL_EXECUTION_BODY_BYTES} from '../apps/gateway/src/gateway/personal-execution-http.js';
import {setupFixture} from './integration-pairing-setup-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

// Parser-only capture. This port deliberately supplies no authentication or
// execution evidence; the real HTTP checks below must still reject its cookie.
it.each(['auth.prepare','auth.renew','command.submit'] as const)('Owner %s preserves Native opaque code points without changing Host identifier limits',async action=>{
 const calls:Parameters<PersonalExecutionRuntime['ownerIntegration']>[5][]=[],ownerIntegration:PersonalExecutionRuntime['ownerIntegration']=async(...args)=>{calls.push(args[5]);};
 const context={service:{ownerIntegration} as PersonalExecutionRuntime,request:{headers:{}} as IncomingMessage,bearer:'PUBLIC-not-a-session',origin:'http://localhost',owner:()=>{},reply:()=>{}};
 const expected={nodeId:'PUBLIC-original',authorityEpoch:1,vaultGeneration:1,restrictionSequence:1};
 const native='😀'.repeat(256),draft={operationId:'PUBLIC-operation',connectionId:'PUBLIC-connection',workspaceId:native,objectId:'PUBLIC/native/'+ '🚀'.repeat(129),operation:'task.get',expectedRevision:'1',payload:{},deadline:Date.now()+60000};
 const input={action:'integration.'+action,expected,csrf:'PUBLIC-csrf',draft};
 expect(await personalIntegrationOwnerHttp(input,context)).toBe(true);
 expect(calls).toEqual([{action,draft}]);
 for(const id of ['😀'.repeat(257),'native id','native\ncontrol','']){
  for(const field of ['workspaceId','objectId'])await expect(personalIntegrationOwnerHttp({...input,draft:{...draft,[field]:id}},context)).rejects.toThrow('INVALID_REQUEST');
 }
 await expect(personalIntegrationOwnerHttp({...input,draft:{...draft,operationId:'😀'.repeat(129)}},context)).rejects.toThrow('operationId');
 expect(calls).toHaveLength(1);
});

async function largeSignedCompletion(){
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();
 try{
  f.input.purposes=Array.from({length:32},(_,i)=>'😀'.repeat(255)+String.fromCodePoint(0x1f680+i));
  const setup=await f.make().prepare(f.actor,f.input),invite=counterSignHostIntegrationPairingProposal(setup.proposal!,{tenantId:setup.scope.tenantId,actorId:setup.scope.actorId,deviceId:setup.scope.deviceId,hostId:setup.host.hostId,authorityEpoch:setup.host.authorityEpoch,instanceId:setup.scope.instanceId,instanceFingerprint:setup.scope.instanceFingerprint,gatewayKeys:new Map([['fixture-gateway',f.ex.signing.publicKey]])},f.host.privateKey,f.now());
  const approval=signIntegrationPairingApproval({format:'anyvia.integration.pairing-approval/1',contractVersion:invite.contractVersion,schemaDigest:invite.schemaDigest,fixturesDigest:invite.fixturesDigest,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:invite.connectionId,connectionEpoch:invite.connectionEpoch,tenantId:invite.tenantId,actorId:invite.actorId,deviceId:invite.deviceId,hostId:invite.hostId,octodeskInstanceId:invite.octodeskInstanceId,instanceFingerprint:invite.instanceFingerprint,hostFingerprint:invite.hostFingerprint,credentialId:invite.connectionId,publicKey:f.input.instancePublicKey,grantRef:invite.grantRef,grantExpiresAt:invite.maxGrantExpiresAt,approvedAt:f.now(),operations:invite.operations,workspaces:invite.workspaces,namespaces:invite.namespaces,receivers:invite.receivers,purposes:invite.purposes},f.nativeKeys.privateKey);
  expect(verifyIntegrationPairingApproval(approval,invite,f.nativeKeys.publicKey,invite.maxGrantExpiresAt,f.now())).toEqual(approval);
  const file={format:'anyvia.host.integration-pairing-completion/1',invite,approval};
  expect(Buffer.byteLength(JSON.stringify(file))).toBeGreaterThan(65536);
  expect(Buffer.byteLength(JSON.stringify(file))).toBeLessThan(262144);
  return{file,setupId:setup.id};
 }finally{await f.close();clock.mockRestore();}
}

it.each(['node','fastify'] as const)('%s reads a legal signed completion larger than 64 KiB, retains execution authentication and rejects the bounded request overflow',async transport=>{
 const completion=await largeSignedCompletion(),root=mkdtempSync(join(tmpdir(),'integration-owner-body-')),allowedOrigins:string[]=[],owner='PUBLIC-owner-body-token-0123456789012345678';
 const gateway=new Gateway({host:'127.0.0.1',port:0,allowedOrigins,databasePath:join(root,'personal.sqlite'),personalExecutionHome:join(root,'execution'),eventLogPath:join(root,'events.jsonl'),providerInventoryPath:resolve('devices.yaml'),sourceToken:'PUBLIC-source-body-token-012345678901234567',ownerToken:owner,pairingTtlMs:60000,maxBodyBytes:262144,callback:null,ntfy:null},{transport});
 try{
  const address=await gateway.start(),origin='http://localhost:'+address.port,url=origin+'/v3/owner/personal/execution';allowedOrigins.push(origin);
  const headers={authorization:'Bearer '+owner,'content-type':'application/json',origin,host:'localhost:'+address.port,cookie:'anyvia-execution-session=PUBLIC-invalid-session'};
  const init=await fetch(address.url+'/v3/owner/personal/vault',{method:'POST',headers:{authorization:headers.authorization,'content-type':'application/json'},body:JSON.stringify({action:'initialize',passphrase:'PUBLIC isolated request boundary'})});expect(init.status).toBe(200);
  const vault=await init.json(),expected={nodeId:vault.nodeId,authorityEpoch:vault.authorityEpoch,vaultGeneration:vault.vaultGeneration,restrictionSequence:vault.restrictionSequence};
  const body=JSON.stringify({action:'integration.pairing.import',expected,csrf:'PUBLIC-csrf',...completion});
  const response=await fetch(url,{method:'POST',headers,body});
  expect(response.status).toBe(401);expect(await response.json()).toMatchObject({code:'AUTH_REVOKED'});
  for(const action of ['integration.pairing.task.get','integration.pairing.task.authorize']){
   const taskBody={action,expected,csrf:'PUBLIC-csrf',setupId:completion.setupId,connectionId:completion.file.invite.connectionId,...(action.endsWith('authorize')?{input:{},dispositionDigest:'sha256:'+'0'.repeat(64),confirmed:true}:{})};
   const rejected=await fetch(url,{method:'POST',headers,body:JSON.stringify(taskBody)});expect(rejected.status).toBe(401);expect(await rejected.json()).toMatchObject({code:'AUTH_REVOKED'});
  }
  const memoryInput={action:'memory.keys.create',operationId:'PUBLIC-owner-key',spaceId:'unified',notAfter:Date.now()+60000};
  const memoryBody=JSON.stringify({action:'integration.memory.intents.stage',expected,csrf:'PUBLIC-csrf',id:'PUBLIC-owner-key-intent',connectionId:'PUBLIC-original-connection',input:memoryInput});
  const memoryResponse=await fetch(url,{method:'POST',headers,body:memoryBody});expect(memoryResponse.status).toBe(401);expect(await memoryResponse.json()).toMatchObject({code:'AUTH_REVOKED'});
  const direct=await fetch(url,{method:'POST',headers,body:JSON.stringify({...memoryInput,action:'integration.memory.keys.create',expected,csrf:'PUBLIC-csrf'})});expect(direct.status).toBe(400);
  expect((await fetch(url,{method:'POST',headers:{...headers,authorization:'Bearer PUBLIC-wrong-owner'},body:memoryBody})).status).toBe(401);
  const overflow=await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'integration.pairing.import',padding:'x'.repeat(PERSONAL_EXECUTION_BODY_BYTES)})});expect(overflow.status).toBe(413);
  expect((await fetch(url,{method:'POST',headers:{...headers,authorization:'Bearer PUBLIC-wrong-owner'},body})).status).toBe(401);
 }finally{await gateway.stop();rmSync(root,{recursive:true,force:true});}
},30000);
