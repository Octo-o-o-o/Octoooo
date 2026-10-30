import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {expect,it,vi} from 'vitest';
import {counterSignHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {integrationDigest,signIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import type {IntegrationCommand} from '@anyvia/contracts/integration';
import {signIntegrationPairingDisposition} from '@anyvia/contracts/integration-pairing-disposition';
import {validOwnerHttpContract} from '@anyvia/contracts/owner';
import {PersonalIntegrationPairingSetups as Source16Reader} from './fixtures/source16-pairing-reader.js';
import type {IntegrationActor,IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';
import type {IntegrationPairingPlacement} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing.js';
import type {IntegrationPairingInput,IntegrationPairingSetup} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-types.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {PersonalIntegrationPairingCompletion} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-completion.js';
import {PersonalIntegrationPairingCompletionPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-completion-placement.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import {validOwnerResponse} from '../apps/web/src/owner/responses.js';
import {setupFixture} from './integration-pairing-setup-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

// Isolated real Original/Execution stores; Native signature and UV are fixtures.
// No real connection, provider, owner operation, or campaign budget is consumed.
async function fixture(){
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();
 try{
  const setups=f.make();f.input.grantExpiresAt=f.now()+60000;
  const parent=await setups.prepare(f.actor,f.input);
  const proof=(v:IntegrationPairingSetup)=>{
   const invite=counterSignHostIntegrationPairingProposal(v.proposal!,{tenantId:v.scope.tenantId,actorId:v.scope.actorId,deviceId:v.scope.deviceId,hostId:v.host.hostId,authorityEpoch:v.scope.authorityEpoch,instanceId:v.scope.instanceId,instanceFingerprint:v.scope.instanceFingerprint,gatewayKeys:new Map([['fixture-gateway',f.ex.signing.publicKey]])},f.host.privateKey,f.now());
   const manifest=structuredClone(v.input.manifest);
   return{format:'anyvia.host.integration-pairing-disposition/1',invite,publicManifest:manifest,disposition:signIntegrationPairingDisposition(invite,{fenceId:'PUBLIC-first-task-'+v.id,fenceRevision:'1',fencedAt:f.now(),reason:'precondition_rejected',nativeManifestDigest:integrationDigest(manifest)},f.nativeKeys.privateKey)};
  };
  const negative=proof(parent);await setups.importDisposition(f.actor,parent.id,negative);
  const refresh=async():Promise<IntegrationActor>=>{
   const time=f.now();clock.mockReturnValue(time);
   await f.ex.database.transact({...f.actor.scope,observedAt:time},{reads:[{name:'session',table:'auth_sessions',where:{id:f.actor.scope.session!.id}}],apply:rows=>{const s=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:s.revision,value:{...s,revision:String(BigInt(s.revision)+1n),strong_auth_at:time}}]};}});
   return{...structuredClone(f.actor),scope:{...structuredClone(f.actor.scope),observedAt:time},strongAuthAt:time};
  };
  f.advance(300001);const actor=await refresh();
  const input=():IntegrationPairingInput=>({...structuredClone(f.input),operationId:randomUUID(),grantExpiresAt:f.now()+3600000,operations:[...f.input.operations,'task.create','task.cancel'],receivers:[parent.scope.workspaces[0]!.modelId],maxCostMicros:20000});
  const legacy=(port:IntegrationPairingPlacement=f.placement)=>new Source16Reader(f.db,f.vault,f.dispatch,f.application.permissions,f.identities,port,{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now);
  const authorize=(request=input(),port:IntegrationPairingPlacement=f.placement)=>f.make(port).authorizeFirstTask(actor,parent.id,request,integrationDigest(negative));
  return{...f,setups,parent,negative,actor,proof,refresh,input,legacy,authorize};
 }catch(e){await f.close();vi.restoreAllMocks();throw e;}
}
it('preserves all old records and creates only one ordinary epoch-2 grant on the original target',async()=>{
 const f=await fixture();try{
  const old=integrationDigest(f.parent),oldGrant=integrationDigest(f.dispatch.inspectGrant(f.parent.grantId!)),negative=integrationDigest(f.setups.recoveryStatus(f.actor,f.parent)),before=f.grantCount().n,input=f.input();
  expect(await f.setups.taskAuthorization(f.actor,f.parent.id)).toBeNull();
  const v=await f.authorize(input);
  expect(v.state).toBe('proposed');expect(v.recoveryOf).toBeUndefined();expect(v.completion).toBeUndefined();expect(v.scope.connectionEpoch).toBe('2');expect(v.selection.binding.connectionEpoch).toBe('2');expect(v.proposal?.body.connectionEpoch).toBe('2');
  expect(v.scope.connectionId).toBe(f.parent.scope.connectionId);expect(v.profileId).toBe(f.parent.profileId);expect(v.selection.checkoutId).toBe(f.parent.selection.checkoutId);expect(v.scope.workspaces).toEqual(f.parent.scope.workspaces);expect(v.scope.namespaces).toEqual([]);expect(v.grantId).not.toBe(f.parent.grantId);
  expect(integrationDigest(await f.setups.get(f.actor,f.parent.id))).toBe(old);expect(integrationDigest(f.dispatch.inspectGrant(f.parent.grantId!))).toBe(oldGrant);expect(integrationDigest(f.setups.recoveryStatus(f.actor,f.parent))).toBe(negative);
  expect(await f.make().taskAuthorization(f.actor,f.parent.id)).toEqual(v);expect(await f.authorize(input)).toEqual(v);expect(f.grantCount().n).toBe(before+1);
  await expect(f.setups.reprepare(f.actor,f.parent.id,{...f.input(),operations:f.parent.input.operations})).rejects.toThrow('FENCE_STALE');
  const present=Reflect.get(PersonalExecutionRuntime.prototype,'pairingStatus')as (...args:unknown[])=>unknown;
  const body=Reflect.apply(present,{dispatch:f.dispatch,pairings:f.setups,pairingIssuer:{kid:'fixture-gateway',key:f.ex.signing.privateKey}},[f.actor,v]),request={action:'integration.pairing.task.authorize',connectionId:v.scope.connectionId,input};
  expect(validOwnerHttpContract('personal-execution',body)).toBe(true);expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',body,JSON.stringify(request))).toBe(true);
  expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',body,JSON.stringify({...request,connectionId:randomUUID()}))).toBe(false);
 }finally{await f.close();vi.restoreAllMocks();}
});
it('serializes competing operations and keeps one persisted intent after a lost reservation acknowledgement',async()=>{
 const f=await fixture();try{
  const before=f.grantCount().n,input=f.input(),original=f.placement.reserve.bind(f.placement),port:IntegrationPairingPlacement={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args)=>{await original(...args);throw Error('PUBLIC lost reservation acknowledgement');}};
  await expect(f.authorize(input,port)).rejects.toThrow('PUBLIC lost reservation acknowledgement');
  const pending=await f.make().taskAuthorization(f.actor,f.parent.id);expect(pending?.state).toBe('intent');expect(f.grantCount().n).toBe(before);
  const results=await Promise.allSettled([f.authorize(input),f.authorize(f.input())]);
  expect(results[0].status).toBe('fulfilled');expect(results[1]).toMatchObject({status:'rejected',reason:{message:'IDEMPOTENCY_CONFLICT'}});
  expect((await f.make().taskAuthorization(f.actor,f.parent.id))?.id).toBe(pending!.id);expect(f.grantCount().n).toBe(before+1);expect(f.db.prepare('SELECT count(*) n FROM personal_integration_pairing_setups').get()).toEqual({n:2});
 }finally{await f.close();vi.restoreAllMocks();}
});
it.each(['receiver','purpose','memory','cost','calls','duration','workspace','manifest','digest']as const)('rejects a changed %s before issuing any authority',async change=>{
 const f=await fixture();try{
  const input=f.input(),before=f.grantCount().n;
  if(change==='receiver')input.receivers=['PUBLIC-other-model'];if(change==='purpose')input.purposes=[];if(change==='memory')input.operations.push('memory.query');if(change==='cost')input.maxCostMicros++;if(change==='calls')input.maxCalls++;if(change==='duration')input.grantExpiresAt++;if(change==='workspace')input.workspaceId='PUBLIC-other-workspace';if(change==='manifest')input.manifest.providerBuild+='-changed';
  await expect(f.setups.authorizeFirstTask(f.actor,f.parent.id,input,change==='digest'?'sha256:'+'0'.repeat(64):integrationDigest(f.negative))).rejects.toThrow();
  expect(f.grantCount().n).toBe(before);expect(await f.setups.taskAuthorization(f.actor,f.parent.id)).toBeNull();expect(f.setups.recoveryStatus(f.actor,f.parent)?.replacement).toBeNull();
 }finally{await f.close();vi.restoreAllMocks();}
});
it('rechecks Original revocation inside a queued Execution reservation and preserves the inert intent',async()=>{
 const f=await fixture();try{
  const before=f.grantCount().n,original=f.placement.reserve.bind(f.placement),port:IntegrationPairingPlacement={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args)=>{const grant=f.dispatch.inspectGrant(f.parent.grantId!);f.dispatch.revokeOwnerGrant(grant.id,grant.revision,f.actor.ownerBoundary);return original(...args);}};
  await expect(f.authorize(f.input(),port)).rejects.toThrow('资料请求的节点或权限代次已变化');expect(f.grantCount().n).toBe(before);
 }finally{await f.close();vi.restoreAllMocks();}
});
it('retains epoch 2 during subsequent same-scope Source16 expiry recovery',async()=>{
 const f=await fixture();try{
  const v=await f.authorize({...f.input(),grantExpiresAt:f.now()+60000}),negative=f.proof(v);await f.setups.importDisposition(f.actor,v.id,negative);
  f.advance(60001);const actor=await f.refresh(),child=await f.setups.reprepare(actor,v.id,{...v.input,operationId:randomUUID(),grantExpiresAt:f.now()+3600000});
  expect(child.scope.connectionEpoch).toBe('2');expect(child.recoveryOf?.setupId).toBe(v.id);expect(child.scope.operations).toEqual(v.scope.operations);expect(child.scope.connectionId).toBe(v.scope.connectionId);expect(f.setups.recoveryStatus(actor,f.parent)?.replacement).toBeNull();
 }finally{await f.close();vi.restoreAllMocks();}
});
it('pins the captured Source16 reader logic; only import locations are rebased',()=>{
 const meta=JSON.parse(readFileSync(new URL('./fixtures/source16-pairing-reader.json',import.meta.url),'utf8'))as {fixtureSha256:string};
 expect(createHash('sha256').update(readFileSync(new URL('./fixtures/source16-pairing-reader.ts',import.meta.url))).digest('hex')).toBe(meta.fixtureSha256);
});
it('requires the probe before activation, preserves explicit empty Native purposes, then stages one no-Memory task under the original authorization',async()=>{
 const f=await fixture();try{
  const v=await f.authorize(),invite=f.proof(v).invite,approval=signIntegrationPairingApproval({format:'anyvia.integration.pairing-approval/1',contractVersion:invite.contractVersion,schemaDigest:invite.schemaDigest,fixturesDigest:invite.fixturesDigest,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:invite.connectionId,connectionEpoch:invite.connectionEpoch,tenantId:invite.tenantId,actorId:invite.actorId,deviceId:invite.deviceId,hostId:invite.hostId,octodeskInstanceId:invite.octodeskInstanceId,instanceFingerprint:invite.instanceFingerprint,hostFingerprint:invite.hostFingerprint,credentialId:invite.connectionId,publicKey:v.input.instancePublicKey,grantRef:invite.grantRef,grantExpiresAt:invite.maxGrantExpiresAt,approvedAt:f.now(),operations:invite.operations,workspaces:invite.workspaces,namespaces:[],receivers:invite.receivers,purposes:[]},f.nativeKeys.privateKey);
  const placement=new PersonalIntegrationPairingCompletionPlacement(f.ex.database,f.identities,f.placement,(actor,setup)=>f.setups.assertOriginalCurrent(actor,setup),f.now),completion=new PersonalIntegrationPairingCompletion(f.setups,f.identities,f.application.permissions,f.application.intents,placement,f.now);
  const waiting=await completion.import(f.actor,v.id,{format:'anyvia.host.integration-pairing-completion/1',invite,approval});expect(waiting.completion?.phase).toBe('probe_requested');expect(()=>f.application.intents.connectionMetadata(v.scope.connectionId)).toThrow('AUTH_REVOKED');
  const{session:_session,...scope}=f.actor.scope;void _session;const hostScope={...scope,actor:f.refs.nodeId,device:null,service:true},challenge=await f.directory.challenge(hostScope,f.directoryIdentity);expect(challenge).not.toBeNull();
  await f.directory.record(hostScope,f.directoryIdentity,{nonce:challenge!.nonce,selection:v.selection,manifest:v.input.manifest,digest:integrationDigest({selection:v.selection,manifest:v.input.manifest})});expect((await completion.resume(f.actor,v.id)).state).toBe('active');
  // Advancing the fixture past the old grant also expires the old Host pulse.
  // Use the actual heartbeat domain path before the new transport hello.
  await new HostDirectory(f.ex.database).heartbeat(hostScope,f.refs.nodeId,'1');
  await f.directory.hello(hostScope,f.directoryIdentity,{protocol:'anyvia.host/2',encoding:'anyvia-json/1',connectionEpoch:'1',stream:{id:'PUBLIC-first-task-stream',epoch:'1',sequence:'0'},effectId:'PUBLIC-first-task-hello',ticket:null,kind:'hello',body:{tenantId:f.actor.scope.tenant,hostId:f.refs.nodeId,bootId:'PUBLIC-domain-fixture-boot',contractVersion:v.input.manifest.contractVersion,schemaDigest:v.input.manifest.schemaDigest,manifestDigest:integrationDigest('manifest-a'),protocols:['anyvia.host/1','anyvia.host/2']}});
  expect(f.application.intents.connectionMetadata(v.scope.connectionId).approval.purposes).toEqual([]);
  const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'))as {requests:IntegrationCommand<'task.create'>[]},payload=structuredClone(vectors.requests.find(x=>x.operation==='task.create')!.payload);payload.target=v.scope.workspaces[0]!;payload.input.memoryPackets=[];payload.input.artifactRefs=[];payload.budget={...payload.budget,maxCostMicros:'100',maxIterations:1,maxToolCalls:0,hardCostCap:true};
  const draft:IntegrationDraft={operationId:randomUUID(),connectionId:v.scope.connectionId,workspaceId:v.input.workspaceId,operation:'task.create',objectId:null,expectedRevision:null,payload,deadline:f.now()+60000};
  const result=await f.application.commands.submit(f.actor,draft);expect(await f.application.commands.submit(f.actor,draft)).toEqual(result);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
  expect(f.setups.recoveryStatus(f.actor,f.parent)?.replacement).toBeNull();
 }finally{await f.close();vi.restoreAllMocks();}
});
it.each(['before-reservation','after-reservation','proposed']as const)('the actual old Source16 reader safely handles epoch-2 %s records',async phase=>{
 const f=await fixture();try{
  const before=f.grantCount().n,input=f.input(),original=f.placement.reserve.bind(f.placement),port:IntegrationPairingPlacement={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args)=>{if(phase==='before-reservation')throw Error('PUBLIC stop before reserve');await original(...args);if(phase==='after-reservation')throw Error('PUBLIC stop after reserve');}};
  if(phase==='proposed')await f.authorize(input,port);else await expect(f.authorize(input,port)).rejects.toThrow('PUBLIC stop');
  const v=(await f.setups.taskAuthorization(f.actor,f.parent.id))!,reader=f.legacy();
  expect(await reader.get(f.actor,v.id)).toEqual(v);expect((await reader.list(f.actor,null)).items).toHaveLength(2);expect(reader.recoveryStatus(f.actor,f.parent)?.replacement).toBeNull();
  if(phase==='before-reservation'){await expect(reader.prepare(f.actor,input)).rejects.toThrow();expect(f.grantCount().n).toBe(before);}
  else{const resumed=await reader.prepare(f.actor,input);expect(resumed.id).toBe(v.id);expect(resumed.scope.connectionEpoch).toBe('2');expect(resumed.state).toBe('proposed');expect(f.grantCount().n).toBe(before+1);}
  await expect(reader.prepare(f.actor,{...input,maxCostMicros:0})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
 }finally{await f.close();vi.restoreAllMocks();}
});
