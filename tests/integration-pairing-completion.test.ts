import {expect,it,vi} from 'vitest';
import {integrationDigest,signIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import {counterSignHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {PersonalIntegrationPairingCompletion} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-completion.js';
import {PersonalIntegrationPairingCompletionPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-completion-placement.js';
import type {IntegrationPairingCompletionPlacement} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-completion-port.js';
import {setupFixture} from './integration-pairing-setup-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

// Actual isolated Original/Execution DBs; Native signature/key and Host record
// are synthetic evidence. This suite does not claim real signed Native probing.
async function completionFixture(opaque=false){
 const f=await setupFixture();try{
  if(opaque){f.input.manifest.instanceId='PUBLIC/native/'+String.fromCodePoint(0x1f680).repeat(129);f.input.manifest.providerBuild='PUBLIC/build/31';f.input.manifest.workspaces[0]!.id='PUBLIC/workspace/'+String.fromCodePoint(0x1f680).repeat(129);f.input.workspaceId=f.input.manifest.workspaces[0]!.id;}
  const setups=f.make(),setup=await setups.prepare(f.actor,f.input);
  const invite=counterSignHostIntegrationPairingProposal(setup.proposal!,{tenantId:setup.scope.tenantId,actorId:setup.scope.actorId,deviceId:setup.scope.deviceId,hostId:setup.host.hostId,authorityEpoch:setup.host.authorityEpoch,instanceId:setup.scope.instanceId,instanceFingerprint:setup.scope.instanceFingerprint,gatewayKeys:new Map([['fixture-gateway',f.ex.signing.publicKey]])},f.host.privateKey,f.now());
  const approve=(approvedAt=f.now())=>signIntegrationPairingApproval({format:'anyvia.integration.pairing-approval/1',contractVersion:invite.contractVersion,schemaDigest:invite.schemaDigest,fixturesDigest:invite.fixturesDigest,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:invite.connectionId,connectionEpoch:invite.connectionEpoch,tenantId:invite.tenantId,actorId:invite.actorId,deviceId:invite.deviceId,hostId:invite.hostId,octodeskInstanceId:invite.octodeskInstanceId,instanceFingerprint:invite.instanceFingerprint,hostFingerprint:invite.hostFingerprint,credentialId:invite.connectionId,publicKey:f.input.instancePublicKey,grantRef:invite.grantRef,grantExpiresAt:invite.maxGrantExpiresAt,approvedAt,operations:invite.operations,workspaces:invite.workspaces,namespaces:invite.namespaces,receivers:invite.receivers,purposes:invite.purposes},f.nativeKeys.privateKey);
  const file={format:'anyvia.host.integration-pairing-completion/1',invite,approval:approve()};
  const placement=new PersonalIntegrationPairingCompletionPlacement(f.ex.database,f.identities,f.placement,(actor,v)=>setups.assertOriginalCurrent(actor,v),f.now),make=(port:IntegrationPairingCompletionPlacement=placement)=>new PersonalIntegrationPairingCompletion(setups,f.identities,f.application.permissions,f.application.intents,port,f.now);
  const record=async()=>{const{session:_session,...scope}=f.actor.scope;void _session;const hostScope={...scope,actor:f.refs.nodeId,device:null,service:true};const challenge=await f.directory.challenge(hostScope,f.directoryIdentity);if(!challenge)throw Error('missing challenge');await f.directory.record(hostScope,f.directoryIdentity,{nonce:challenge.nonce,selection:setup.selection,manifest:f.input.manifest,digest:integrationDigest({selection:setup.selection,manifest:f.input.manifest})});};
  return{...f,setups,setup,approve,file,completionPlacement:placement,completion:make,record};
 }catch(e){await f.close();throw e;}
}

it('imports, waits for Host probe, activates and registers the SAME Original connection after restart',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await completionFixture();try{
  const before=f.grantCount().n,waiting=await f.completion().import(f.actor,f.setup.id,f.file);
  expect(waiting.completion?.phase).toBe('probe_requested');expect(()=>f.application.intents.connectionMetadata(f.setup.scope.connectionId)).toThrow('AUTH_REVOKED');
  expect((await f.setups.list(f.actor,null)).items.map(v=>v.id)).toContain(f.setup.id);
  await f.record();const active=await f.completion().resume(f.actor,f.setup.id);
  expect(active.state).toBe('active');expect(active.selection).toEqual(f.setup.selection);expect(active.profileId).toBe(f.setup.profileId);
  expect(f.application.intents.connectionMetadata(active.scope.connectionId)).toMatchObject({instanceId:f.input.manifest.instanceId,originalScopeRef:f.setup.grantId,execution:{checkoutId:f.setup.selection.checkoutId,profileId:f.setup.profileId}});
  expect(await f.completion().resume(f.actor,f.setup.id)).toEqual(active);expect(f.grantCount().n).toBe(before);
  expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
 }finally{await f.close();clock.mockRestore();}
});

it.each(['beginProbe','approve','activate'] as const)('reconciles a committed %s with lost ACK without replacing the durable intent',async(method)=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await completionFixture();try{
  const base=f.completionPlacement;let lose=true;
  const lost=(name:string)=>{if(method===name&&lose){lose=false;throw Error('PUBLIC ACK unknown');}};
  const port:IntegrationPairingCompletionPlacement={inspect:base.inspect.bind(base),assertCurrent:base.assertCurrent.bind(base),beginProbe:async(...args)=>{await base.beginProbe(...args);lost('beginProbe');},approve:async(...args)=>{await base.approve(...args);lost('approve');},activate:async(...args)=>{await base.activate(...args);lost('activate');}};
  if(method==='beginProbe'){await expect(f.completion(port).import(f.actor,f.setup.id,f.file)).rejects.toThrow('PUBLIC ACK unknown');await f.completion().resume(f.actor,f.setup.id);}
  else await f.completion().import(f.actor,f.setup.id,f.file);
  await f.record();if(method!=='beginProbe')await expect(f.completion(port).resume(f.actor,f.setup.id)).rejects.toThrow('PUBLIC ACK unknown');
  const active=await f.completion().resume(f.actor,f.setup.id);expect(active.state).toBe('active');expect(active.id).toBe(f.setup.id);expect(active.scope.connectionId).toBe(f.setup.scope.connectionId);
 }finally{await f.close();clock.mockRestore();}
});

it('accepts an approval signed before invite expiry after fresh Owner authentication, but rejects a late Native decision',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await completionFixture();try{
  f.advance(f.file.invite.expiresAt-f.now()+1);clock.mockReturnValue(f.now());
  await f.ex.database.transact({...f.actor.scope,observedAt:f.now()},{reads:[{name:'session',table:'auth_sessions',where:{id:f.actor.scope.session!.id}}],apply:rows=>{const row=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),strong_auth_at:f.now()}}]};}});f.actor.strongAuthAt=f.now();
  await expect(f.completion().import(f.actor,f.setup.id,{...f.file,approval:f.approve(f.now())})).rejects.toThrow();
  expect((await f.completion().import(f.actor,f.setup.id,f.file)).completion?.phase).toBe('probe_requested');
 }finally{await f.close();clock.mockRestore();}
});

it('preserves slash and non-BMP Native instance/workspace/build IDs through actual persisted activation',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await completionFixture(true);try{
  await f.completion().import(f.actor,f.setup.id,f.file);await f.record();const value=await f.completion().resume(f.actor,f.setup.id);
  expect(value.state).toBe('active');expect(f.application.intents.connectionMetadata(value.scope.connectionId).instanceId).toBe(f.input.manifest.instanceId);
  expect(f.ex.raw.prepare('SELECT id FROM collaboration_instances WHERE id=?').get(f.input.manifest.instanceId)).toEqual({id:f.input.manifest.instanceId});
 }finally{await f.close();clock.mockRestore();}
});

it('retains the same setup for diagnosis after Original grant revocation, but denies completion',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await completionFixture();try{
  await f.completion().import(f.actor,f.setup.id,f.file);await f.record();
  const grant=f.dispatch.inspectGrant(f.setup.grantId!);f.dispatch.revokeOwnerGrant(grant.id,grant.revision,f.actor.ownerBoundary);
  await expect(f.completion().resume(f.actor,f.setup.id)).rejects.toMatchObject({status:409});
  expect(()=>f.application.intents.connectionMetadata(f.setup.scope.connectionId)).toThrow('AUTH_REVOKED');
  expect(f.db.prepare('SELECT id FROM personal_integration_pairing_setups').all()).toEqual([{id:f.setup.id}]);
 }finally{await f.close();clock.mockRestore();}
});

it('rejects a changed Native signature and an invite for a different original setup without persisting completion',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await completionFixture();try{
  await expect(f.completion().import(f.actor,f.setup.id,{...f.file,approval:{...f.file.approval,proof:'A'.repeat(86)}})).rejects.toThrow();
  await expect(f.completion().import(f.actor,f.setup.id,{...f.file,invite:{...f.file.invite,connectionId:'PUBLIC-another-connection'}})).rejects.toThrow();
  expect((await f.setups.get(f.actor,f.setup.id)).state).toBe('proposed');
 }finally{await f.close();clock.mockRestore();}
});

it('rejects a signed Native decision dated before the original invitation existed',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await completionFixture();try{
  await expect(f.completion().import(f.actor,f.setup.id,{...f.file,approval:f.approve(f.setup.proposalIssuedAt!-1)})).rejects.toThrow('AUTH_REVOKED');
  expect((await f.setups.get(f.actor,f.setup.id)).state).toBe('proposed');
 }finally{await f.close();clock.mockRestore();}
});

it('retains an expired approval intent and renews only its read-only probe after authoritative absence, then completes',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await completionFixture();try{
  await f.completion().import(f.actor,f.setup.id,f.file);await f.record();const base=f.completionPlacement;
  const port:IntegrationPairingCompletionPlacement={inspect:base.inspect.bind(base),assertCurrent:base.assertCurrent.bind(base),beginProbe:base.beginProbe.bind(base),approve:async()=>{throw Error('PUBLIC interrupted before approval');},activate:base.activate.bind(base)};
  await expect(f.completion(port).resume(f.actor,f.setup.id)).rejects.toThrow('PUBLIC interrupted before approval');
  const interrupted=await f.setups.get(f.actor,f.setup.id);expect(interrupted.completion?.phase).toBe('approval_requested');
  f.advance(300001);clock.mockReturnValue(f.now());
  await f.ex.database.transact({...f.actor.scope,observedAt:f.now()},{reads:[{name:'session',table:'auth_sessions',where:{id:f.actor.scope.session!.id}}],apply:rows=>{const row=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),strong_auth_at:f.now()}}]};}});f.actor.strongAuthAt=f.now();
  const waiting=await f.completion().resume(f.actor,f.setup.id);expect(waiting.completion?.phase).toBe('probe_requested');expect(waiting.completion?.retiredProbes?.[0]?.approval).toEqual(interrupted.completion?.approval);expect(waiting.completion?.probe?.nonce).not.toBe(interrupted.completion?.probe?.nonce);
  await expect(base.approve(f.actor,interrupted,interrupted.completion!.approval!)).rejects.toThrow();
  await f.record();expect((await f.completion().resume(f.actor,f.setup.id)).state).toBe('active');
 }finally{await f.close();clock.mockRestore();}
});

it('resumes the stored original prepare input after a lost reservation ACK without a new operation',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();try{
  const setups=f.make({host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(...args)=>{await f.placement.reserve(...args);throw Error('PUBLIC reserve ACK unknown');}});
  await expect(setups.prepare(f.actor,f.input)).rejects.toThrow('PUBLIC reserve ACK unknown');const id=(await setups.list(f.actor,null)).items[0]!.id,original=f.make();
  const placement=new PersonalIntegrationPairingCompletionPlacement(f.ex.database,f.identities,f.placement,(actor,v)=>original.assertOriginalCurrent(actor,v),f.now),domain=new PersonalIntegrationPairingCompletion(original,f.identities,f.application.permissions,f.application.intents,placement,f.now);
  const prepared=await domain.resume(f.actor,id);expect(prepared.state).toBe('proposed');expect(prepared.id).toBe(id);expect(prepared.input.operationId).toBe(f.input.operationId);expect((await original.list(f.actor,null)).items).toHaveLength(1);
 }finally{await f.close();clock.mockRestore();}
});
