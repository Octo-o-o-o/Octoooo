import {randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {counterSignHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {signIntegrationPairingDisposition} from '@anyvia/contracts/integration-pairing-disposition';
import type {IntegrationActor} from '../apps/gateway/src/modules/personal/ports/integration.js';
import type {IntegrationPairingPlacement} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing.js';
import {setupFixture} from './integration-pairing-setup-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {validOwnerHttpContract} from '@anyvia/contracts/owner';
import {validOwnerResponse} from '../apps/web/src/owner/responses.js';

// Actual isolated Original and Execution transactions; all keys, Native facts
// and Recovery hooks below are synthetic. No physical UV or Native acceptance.
async function fixture(){
 const f=await setupFixture();try{
  f.input.grantExpiresAt=f.now()+60000;const setups=f.make(),parent=await setups.prepare(f.actor,f.input),invite=counterSignHostIntegrationPairingProposal(parent.proposal!,{tenantId:parent.scope.tenantId,actorId:parent.scope.actorId,deviceId:parent.scope.deviceId,hostId:parent.host.hostId,authorityEpoch:parent.scope.authorityEpoch,instanceId:parent.scope.instanceId,instanceFingerprint:parent.scope.instanceFingerprint,gatewayKeys:new Map([['fixture-gateway',f.ex.signing.publicKey]])},f.host.privateKey,f.now());
  const facts={fenceId:'PUBLIC/Native/fence/'+String.fromCodePoint(0x1f680).repeat(129),fenceRevision:'1',fencedAt:f.now(),reason:'precondition_rejected' as const};
  const file=(manifest=structuredClone(f.input.manifest))=>({format:'anyvia.host.integration-pairing-disposition/1',invite,publicManifest:manifest,disposition:signIntegrationPairingDisposition(invite,{...facts,nativeManifestDigest:integrationDigest(manifest)},f.nativeKeys.privateKey)});
  const refresh=async():Promise<IntegrationActor>=>{
   const time=f.now();await f.ex.database.transact({...f.actor.scope,observedAt:time},{reads:[{name:'session',table:'auth_sessions',where:{id:f.actor.scope.session!.id}}],apply:rows=>{const s=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:s.revision,value:{...s,revision:String(BigInt(s.revision)+1n),strong_auth_at:time}}]};}});return{...structuredClone(f.actor),scope:{...structuredClone(f.actor.scope),observedAt:time},strongAuthAt:time};
  };
  const input=()=>({...structuredClone(f.input),operationId:randomUUID(),grantExpiresAt:f.now()+3600000});
  const relink=async()=>{
   const actor=await refresh(),status=f.vault.status(),expected={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
   const session={tenant:actor.scope.tenant,actor:actor.scope.actor,device:actor.scope.device!,csrf:'PUBLIC relink after normal Vault lock',sessionId:actor.scope.session!.id,sessionGeneration:actor.scope.session!.generation,strongAuthAt:actor.strongAuthAt};
   await f.identities.link(session,expected,{tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:f.identities.describe(actor.scope).revision});
   return f.identities.actor(session,expected,randomUUID());
  };
  return{...f,setups,parent,invite,file,refresh,relink,inputNext:input};
 }catch(e){await f.close();throw e;}
}
it('records the signed negative after the old grant and UV expire, preserving every original byte and issuing no grant',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  const before=f.grantCount().n,original=integrationDigest(await f.setups.get(f.actor,f.parent.id)),proof=f.file();f.advance(300001);clock.mockReturnValue(f.now());
  await f.setups.importDisposition(f.actor,f.parent.id,proof);const restarted=f.make();await restarted.importDisposition(f.actor,f.parent.id,proof);
  expect(integrationDigest(await restarted.get(f.actor,f.parent.id))).toBe(original);expect(f.grantCount().n).toBe(before);
  expect(restarted.recoveryStatus(f.actor,f.parent)).toMatchObject({observations:[{fileDigest:integrationDigest(proof)}],replacement:null});
  const actor=await f.refresh();await expect(restarted.prepare(actor,f.input)).rejects.toThrow('AUTH_REVOKED');expect(()=>restarted.withCurrent(actor,f.parent.id,()=>null)).toThrow('AUTH_REVOKED');
 }finally{await f.close();vi.restoreAllMocks();}
});
it('creates a linked new Original grant with the same connection, target, checkout, profile and Native identity',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  const old=integrationDigest(f.parent),before=f.grantCount().n;await f.setups.importDisposition(f.actor,f.parent.id,f.file());
  f.advance(300001);clock.mockReturnValue(f.now());const actor=await f.refresh(),input=f.inputNext(),child=await f.setups.reprepare(actor,f.parent.id,input);
  expect(child.id).not.toBe(f.parent.id);expect(child.grantId).not.toBe(f.parent.grantId);expect(child.state).toBe('proposed');expect(child.completion).toBeUndefined();expect(child.recoveryOf?.setupId).toBe(f.parent.id);
  expect(child.scope.connectionId).toBe(f.parent.scope.connectionId);expect(child.scope.connectionEpoch).toBe(f.parent.scope.connectionEpoch);expect(child.scope.instanceId).toBe(f.parent.scope.instanceId);expect(child.scope.workspaces).toEqual(f.parent.scope.workspaces);expect(child.selection.checkoutId).toBe(f.parent.selection.checkoutId);expect(child.profileId).toBe(f.parent.profileId);
  expect(f.grantCount().n).toBe(before+1);expect(integrationDigest(await f.setups.get(actor,f.parent.id))).toBe(old);expect(await f.setups.reprepare(actor,f.parent.id,input)).toEqual(child);expect(f.grantCount().n).toBe(before+1);
  expect(f.setups.recoveryStatus(actor,f.parent)?.replacement?.setupId).toBe(child.id);
  const rows=await f.ex.database.transact(actor.scope,{readOnly:true,reads:[{name:'checkout',table:'checkouts',where:{id:child.selection.checkoutId}},{name:'profile',table:'profiles',where:{id:child.profileId}}],apply:rows=>({result:{checkout:rows.get('checkout')![0],profile:rows.get('profile')![0]},writes:[]})});
  expect(rows.checkout).toMatchObject({integration_setup_id:child.id,integration_connection_id:f.parent.scope.connectionId,provisioned:false});expect(rows.profile).toMatchObject({integration_setup_id:child.id,providers:[]});
 }finally{await f.close();vi.restoreAllMocks();}
});
it.each(['expired','unexpired'] as const)('recovers a signed negative after a real Vault generation change while preserving the %s historical grant',async expiry=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  const parentDigest=integrationDigest(f.parent),grantDigest=integrationDigest(f.dispatch.inspectGrant(f.parent.grantId!)),before=f.grantCount().n,proof=f.file();
  f.advance(expiry==='expired'?300001:1001);clock.mockReturnValue(f.now());
  f.vault.lock();await f.vault.unlock('PUBLIC original Execution bridge fixture');const actor=await f.relink();
  expect(actor.ownerBoundary.vaultGeneration).toBeGreaterThan(f.parent.expected.vaultGeneration);
  await f.setups.importDisposition(actor,f.parent.id,proof);await f.make().importDisposition(actor,f.parent.id,proof);
  expect(f.grantCount().n).toBe(before);expect(integrationDigest(f.dispatch.inspectGrant(f.parent.grantId!))).toBe(grantDigest);
  expect(()=>f.setups.withCurrent(actor,f.parent.id,()=>null)).toThrow('AUTH_REVOKED');expect(()=>f.setups.assertOriginalCurrent(actor,f.parent)).toThrow('AUTH_REVOKED');
  const input=f.inputNext(),child=await f.setups.reprepare(actor,f.parent.id,input);
  expect(child.expected).toEqual(actor.ownerBoundary);expect(child.scope.expected).toEqual(actor.ownerBoundary);expect(child.scope.connectionId).toBe(f.parent.scope.connectionId);expect(child.scope.workspaces).toEqual(f.parent.scope.workspaces);expect(child.selection.checkoutId).toBe(f.parent.selection.checkoutId);expect(child.profileId).toBe(f.parent.profileId);
  expect(await f.make().reprepare(actor,f.parent.id,input)).toEqual(child);expect(f.grantCount().n).toBe(before+1);expect(integrationDigest(await f.setups.get(actor,f.parent.id))).toBe(parentDigest);expect(integrationDigest(f.dispatch.inspectGrant(f.parent.grantId!))).toBe(grantDigest);
 }finally{await f.close();vi.restoreAllMocks();}
});
it('retains an unknown child across a later Vault generation and cannot replace its operation or grant',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  await f.setups.importDisposition(f.actor,f.parent.id,f.file());f.advance(300001);clock.mockReturnValue(f.now());const actor=await f.refresh(),input=f.inputNext(),before=f.grantCount().n;
  const original=f.placement.reserve.bind(f.placement),port:IntegrationPairingPlacement={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args)=>{await original(...args);throw Error('PUBLIC lost child reservation ACK before Vault lock');}};
  await expect(f.make(port).reprepare(actor,f.parent.id,input)).rejects.toThrow('PUBLIC lost child reservation ACK before Vault lock');const link=f.setups.recoveryStatus(actor,f.parent)!.replacement!;
  f.vault.lock();await f.vault.unlock('PUBLIC original Execution bridge fixture');const current=await f.relink();
  await expect(f.make().reprepare(current,f.parent.id,input)).rejects.toThrow('AUTH_REVOKED');await expect(f.make().reprepare(current,f.parent.id,{...input,operationId:randomUUID()})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
  expect(f.setups.recoveryStatus(current,f.parent)!.replacement).toEqual(link);expect((await f.setups.get(current,link.setupId)).state).toBe('intent');expect(f.grantCount().n).toBe(before);expect(f.db.prepare('SELECT count(*) n FROM personal_integration_pairing_setups').get()).toEqual({n:2});
 }finally{await f.close();vi.restoreAllMocks();}
});
it('does not turn a restriction or authority change into generation-only pairing recovery',async()=>{
 vi.spyOn(Date,'now').mockReturnValue(fixtureTime);const f=await fixture();try{
  const before=f.grantCount().n,proof=f.file(),grant=f.dispatch.inspectGrant(f.parent.grantId!);f.dispatch.revokeOwnerGrant(grant.id,grant.revision,f.actor.ownerBoundary);const actor=await f.relink();
  expect(actor.ownerBoundary.authorityEpoch).toBeGreaterThan(f.parent.expected.authorityEpoch);expect(actor.ownerBoundary.restrictionSequence).toBeGreaterThan(f.parent.expected.restrictionSequence);
  await expect(f.setups.importDisposition(actor,f.parent.id,proof)).rejects.toThrow('AUTH_REVOKED');expect(f.setups.recoveryStatus(actor,f.parent)).toBeNull();await expect(f.setups.reprepare(actor,f.parent.id,f.inputNext())).rejects.toThrow('AUTH_REVOKED');expect(f.grantCount().n).toBe(before);
 }finally{await f.close();vi.restoreAllMocks();}
});
it('recovers a lost reservation ACK by the same persisted child intent and never allocates a second grant',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  await f.setups.importDisposition(f.actor,f.parent.id,f.file());f.advance(300001);clock.mockReturnValue(f.now());const actor=await f.refresh(),input=f.inputNext(),before=f.grantCount().n;
  const original=f.placement.reserve.bind(f.placement),port:IntegrationPairingPlacement={host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args)=>{await original(...args);throw Error('PUBLIC lost Execution reservation ACK');}};
  await expect(f.make(port).reprepare(actor,f.parent.id,input)).rejects.toThrow('PUBLIC lost Execution reservation ACK');
  const link=f.setups.recoveryStatus(actor,f.parent)!.replacement!,pending=await f.setups.get(actor,link.setupId);expect(pending.state).toBe('intent');expect(f.grantCount().n).toBe(before);
  const child=await f.make().reprepare(actor,f.parent.id,input);expect(child.id).toBe(link.setupId);expect(child.scope.connectionId).toBe(f.parent.scope.connectionId);expect(f.grantCount().n).toBe(before+1);
 }finally{await f.close();vi.restoreAllMocks();}
});
it('rechecks the Original identity inside a queued Execution rebind and retains the child intent on failure',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  await f.setups.importDisposition(f.actor,f.parent.id,f.file());f.advance(300001);clock.mockReturnValue(f.now());const actor=await f.refresh(),input=f.inputNext(),before=f.grantCount().n;
  let release!:()=>void,entered!:()=>void;const queued=new Promise<void>(resolve=>{entered=resolve;}),hold=new Promise<void>(resolve=>{release=resolve;}),transact=f.ex.database.transact.bind(f.ex.database);
  vi.spyOn(f.ex.database,'transact').mockImplementation(async(scope,plan)=>{if(plan.reads.some(r=>r.name==='receipt'&&String(r.where?.id).startsWith('ipr:'))){entered();await hold;}return transact(scope,plan);});
  const pending=f.setups.reprepare(actor,f.parent.id,input);await queued;f.rotateOwner();release();await expect(pending).rejects.toThrow('AUTH_REVOKED');expect(f.grantCount().n).toBe(before);
  const ciphertext=f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id GLOB 'integration-pairing-recovery:*'").get();expect(ciphertext).toEqual({n:1});
 }finally{await f.close();vi.restoreAllMocks();}
});
it('preserves same-fence fresh directory observations and keeps retries bound to their original child manifest',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  const first=f.file();await f.setups.importDisposition(f.actor,f.parent.id,first);f.advance(300001);clock.mockReturnValue(f.now());const actor=await f.refresh(),input=f.inputNext(),child=await f.setups.reprepare(actor,f.parent.id,input);
  const next=f.file({...structuredClone(f.input.manifest),providerBuild:'PUBLIC-fresh-directory-build'});await f.setups.importDisposition(actor,f.parent.id,next);
  expect(f.setups.recoveryStatus(actor,f.parent)?.observations.map(x=>x.fileDigest)).toEqual([integrationDigest(first),integrationDigest(next)]);expect(await f.setups.reprepare(actor,f.parent.id,input)).toEqual(child);
 }finally{await f.close();vi.restoreAllMocks();}
});
it('rejects forged facts and changed Native workspaces before creating a child or granting scope',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  const before=f.grantCount().n,bad=f.file();bad.disposition.proof='A'.repeat(86);await expect(f.setups.importDisposition(f.actor,f.parent.id,bad)).rejects.toThrow();expect(f.setups.recoveryStatus(f.actor,f.parent)).toBeNull();
  const changed=structuredClone(f.input.manifest);changed.workspaces[0]!.agentId='PUBLIC-different-Native-Agent';await f.setups.importDisposition(f.actor,f.parent.id,f.file(changed));f.advance(300001);clock.mockReturnValue(f.now());const actor=await f.refresh(),input={...f.inputNext(),manifest:changed};await expect(f.setups.reprepare(actor,f.parent.id,input)).rejects.toThrow('TARGET_CHANGED');expect(f.setups.recoveryStatus(actor,f.parent)?.replacement).toBeNull();expect(f.grantCount().n).toBe(before);
 }finally{await f.close();vi.restoreAllMocks();}
});

it('passes actual Runtime recovery/list responses through both canonical Owner validators and rejects expanded fields',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  await f.setups.importDisposition(f.actor,f.parent.id,f.file());f.advance(300001);clock.mockReturnValue(f.now());
  const present:unknown=Reflect.get(PersonalExecutionRuntime.prototype,'pairingStatus');if(typeof present!=='function')throw Error('Missing actual Runtime presenter');
  const body:unknown=Reflect.apply(present,{dispatch:f.dispatch,pairings:f.setups,pairingIssuer:{kid:'fixture-gateway',key:f.ex.signing.privateKey}},[f.actor,f.parent]),path='/v3/owner/personal/execution';
  expect(validOwnerHttpContract('personal-execution',body)).toBe(true);expect(validOwnerResponse('personal-execution',path,body,JSON.stringify({action:'integration.pairing.get',setupId:f.parent.id}))).toBe(true);
  expect(validOwnerHttpContract('personal-execution',{kind:'pairing_list',items:[body],next:null})).toBe(true);
  const expanded=structuredClone(body)as {executionAuthorized:boolean;recovery:{inputTemplate:Record<string,unknown>}};expanded.executionAuthorized=true;expect(validOwnerHttpContract('personal-execution',expanded)).toBe(false);expanded.executionAuthorized=false;expanded.recovery.inputTemplate.command='task.create';expect(validOwnerHttpContract('personal-execution',expanded)).toBe(false);
 }finally{await f.close();vi.restoreAllMocks();}
});
