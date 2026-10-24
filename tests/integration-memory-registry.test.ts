// Explicit synthetic identity port for component tests; this synchronous
// fixture check is not real Owner/Execution authentication or joint proof.
import {expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalIntegrationPermissions} from '../apps/gateway/src/adapters/sqlite/personal-integration-permissions.js';
import {PersonalIntegrationIntents} from '../apps/gateway/src/adapters/sqlite/personal-integration.js';
import {PersonalIntegrationMemoryRegistry} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-registry.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {integrationDigest,integrationKeyFingerprint,signIntegrationPairingInvite,signIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import {INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import type {IntegrationMemoryReceiverRegistration} from '@anyvia/contracts/integration-memory-lifecycle';
import type {IntegrationActor,IntegrationConnectionReference} from '../apps/gateway/src/modules/personal/ports/integration.js';
import type {PersonalIntegrationScope} from '../apps/gateway/src/modules/shared/personal-integration-scope.js';
import type {OriginalIntegrationMemoryDirectory} from '../apps/gateway/src/modules/personal/ports/integration-memory.js';

const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const recoveryTarget={tenantId:'PUBLIC-tenant',installationId:'PUBLIC-installation',authorityFingerprint:'sha256:'+'1'.repeat(64)};
async function fixture(selectedModels?:string[]){
  let time=Date.now();const now=()=>time,db=new Database(':memory:'),vault=new PersonalVault(db,now);await vault.initialize('PUBLIC original receiver registry fixture');
  const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
  const actor:IntegrationActor={scope:{tenant:'PUBLIC-tenant',actor:'PUBLIC-actor',device:'PUBLIC-device',requestId:'PUBLIC-request',observedAt:time,service:false},strongAuthAt:time,ownerBoundary:expected};
  const gateway=generateKeyPairSync('ed25519'),host=generateKeyPairSync('ed25519'),native=generateKeyPairSync('ed25519'),pem=(key:typeof host.publicKey)=>key.export({format:'pem',type:'spki'}).toString();
  const receiver=structuredClone(f.memoryLifecycle.modelReceiver) as IntegrationMemoryReceiverRegistration;receiver.expiresAt=time+3600000;
  if(receiver.subject.kind!=='native'||receiver.binding.kind!=='native_model')throw Error('PUBLIC model fixture');
  receiver.subject.instanceId='PUBLIC-native-instance';receiver.subject.instanceFingerprint=integrationKeyFingerprint(native.publicKey);
  const workspace=receiver.subject.workspace,dispatch=new PersonalDispatch(db,vault,now),actors={assertCurrent:()=>{},assert:async(current:IntegrationActor,strong:boolean)=>{if(current.scope.actor!==actor.scope.actor||strong&&current.strongAuthAt!==actor.strongAuthAt)throw Error('PUBLIC identity mismatch');}};
  const permissions=new PersonalIntegrationPermissions(vault,dispatch,actors,new Map([['PUBLIC-gateway-key',gateway.publicKey]]),{grant:()=>({recordIds:[],purpose:'PUBLIC-no-data'})},now);
  const scope:PersonalIntegrationScope={format:'anyvia.personal.integration-scope/1',tenantId:actor.scope.tenant,actorId:actor.scope.actor,deviceId:actor.scope.device!,deviceGeneration:'1',hostId:'PUBLIC-host',hostPublicKey:pem(host.publicKey),hostFingerprint:integrationKeyFingerprint(host.publicKey),instanceId:receiver.subject.instanceId,instancePublicKey:pem(native.publicKey),instanceFingerprint:receiver.subject.instanceFingerprint,connectionId:'PUBLIC-connection',connectionEpoch:'1',authorityEpoch:'1',personalSpaceId:'unified',executionSpaceId:'default',operations:['memory.resolveRecipients'],workspaces:[workspace],namespaces:[],receivers:selectedModels??[receiver.binding.target.modelId],purposes:receiver.purposes,expected,activatedStrongAuthAt:time,independentWorkExpiresAt:time+3600000};
  const grant=await permissions.createScope(actor,scope,{maxCalls:100,maxCostMicros:100});
  const invite=signIntegrationPairingInvite({format:'anyvia.integration.pairing/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:f.schemaDigest,fixturesDigest:f.capabilities.fixturesDigest,inviteId:'PUBLIC-invite',connectionId:scope.connectionId,connectionEpoch:'1',tenantId:scope.tenantId,actorId:scope.actorId,deviceId:scope.deviceId,hostId:scope.hostId,hostPublicKey:scope.hostPublicKey,hostFingerprint:scope.hostFingerprint,gatewayIssuers:[{kid:'PUBLIC-gateway-key',publicKey:pem(gateway.publicKey),fingerprint:integrationKeyFingerprint(gateway.publicKey)}],grantRef:grant.id,authorityEpoch:'1',octodeskInstanceId:scope.instanceId,instanceFingerprint:scope.instanceFingerprint,workspaces:[workspace],namespaces:[],operations:scope.operations,receivers:scope.receivers,purposes:scope.purposes,maxGrantExpiresAt:grant.expiresAt,expiresAt:time+60000,nonce:'PUBLIC-single-invite',strongAuthRef:actor.scope.requestId},gateway.privateKey,host.privateKey);
  const approval=signIntegrationPairingApproval({format:'anyvia.integration.pairing-approval/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:f.schemaDigest,fixturesDigest:f.capabilities.fixturesDigest,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:scope.connectionId,connectionEpoch:'1',tenantId:scope.tenantId,actorId:scope.actorId,deviceId:scope.deviceId,hostId:scope.hostId,octodeskInstanceId:scope.instanceId,instanceFingerprint:scope.instanceFingerprint,hostFingerprint:scope.hostFingerprint,credentialId:scope.connectionId,publicKey:pem(native.publicKey),grantRef:grant.id,grantExpiresAt:grant.expiresAt,approvedAt:time,operations:scope.operations,workspaces:[workspace],namespaces:[],receivers:scope.receivers,purposes:scope.purposes},native.privateKey);
  const connection:IntegrationConnectionReference={connectionId:scope.connectionId,connectionEpoch:'1',tenantId:scope.tenantId,actorId:scope.actorId,deviceId:scope.deviceId,hostId:scope.hostId,instanceId:scope.instanceId,authorityEpoch:'1',personalSpaceId:'unified',approval,manifest:{...f.capabilities,instanceId:scope.instanceId,instanceFingerprint:scope.instanceFingerprint,workspaces:[workspace]},execution:{nodeId:scope.hostId,instanceId:scope.instanceId,checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',spaceId:'default'},state:'active',originalScopeRef:grant.id};
  const intents=new PersonalIntegrationIntents(db,vault,dispatch,permissions,now);intents.register(actor,connection,invite);
  let beforeReturn=async()=>{};
  const directory:OriginalIntegrationMemoryDirectory={connection:()=>structuredClone(connection),recipients:async(_actor,id,operationId)=>{const evidence={operationId,receiptDigest:integrationDigest([operationId,receiver]),receivedAt:time,connection:structuredClone(connection),receivers:[structuredClone(receiver)]};if(id!==connection.connectionId)throw Error('PUBLIC connection');await beforeReturn();return evidence;}};
  const registry=new PersonalIntegrationMemoryRegistry(db,vault,dispatch,actors,directory,now),source=new SqlitePersonalRecoverySource(db);
  const input=(expectedRevision=0)=>({connectionId:connection.connectionId,operationId:'PUBLIC-original-directory-operation',registeredRecipientId:receiver.registeredRecipientId,expectedRevision});
  return{db,vault,dispatch,registry,source,actor,expected,scope,grant,input,receiver:()=>receiver,connection:()=>connection,advance:(ms:number)=>{time+=ms;},changeReceiver:(update:(value:IntegrationMemoryReceiverRegistration)=>void)=>update(receiver),changeConnection:(update:(value:IntegrationConnectionReference)=>void)=>update(connection),beforeReturn:(callback:()=>Promise<void>)=>{beforeReturn=callback;},close:()=>{vault.dispose();db.close();}};
}

it.each(['native/实例','𠮷'.repeat(256)])('preserves the Native opaque receiver through original approval and durable lookup: %s',async recipientId=>{
  const x=await fixture();try{
    x.changeReceiver(value=>{value.registeredRecipientId=recipientId;});
    const first=await x.registry.approve(x.actor,x.input()),before=x.source.prepare(recoveryTarget);
    expect(x.registry.registeredForNative(x.scope.connectionId,recipientId).receiver.registeredRecipientId).toBe(recipientId);
    expect(await x.registry.approve(x.actor,x.input(1))).toEqual(first);
    expect(x.source.prepare(recoveryTarget)).toEqual(before);
    for(const invalid of ['𠮷'.repeat(257),'native/ bad','native/\u0001']){
      await expect(x.registry.approve(x.actor,{...x.input(),registeredRecipientId:invalid})).rejects.toThrow('INVALID_REQUEST');
      expect(()=>x.registry.registeredForNative(x.scope.connectionId,invalid)).toThrow('INVALID_REQUEST');
    }
    expect(x.source.prepare(recoveryTarget)).toEqual(before);
  }finally{x.close();}
});
it('registers an actual post-pairing receiver UUID against the original selected model ID, without granting a data use',async()=>{
  const model=f.memoryLifecycle.modelReceiver.binding.target.modelId as string,x=await fixture([model]);
  try{
    expect(x.receiver().registeredRecipientId).not.toBe(model);const before=x.dispatch.inspectBudget(x.grant.id);
    const approved=await x.registry.approve(x.actor,x.input());expect(x.registry.registered(approved.id).receiver).toEqual(x.receiver());
    expect(x.dispatch.inspectBudget(x.grant.id)).toEqual(before);expect(x.db.prepare('SELECT count(*) n FROM personal_data_grants').get()).toEqual({n:0});
  }finally{x.close();}
});
it('refuses a real native model receiver whose model was not selected in the original scope',async()=>{
  const x=await fixture(['PUBLIC-another-selected-model']);try{await expect(x.registry.approve(x.actor,x.input())).rejects.toThrow('AUTH_REVOKED');expect(x.registry.listAvailable().principals).toEqual([]);}finally{x.close();}
});

it('uses original pairing/scope and native receipt metadata, preserves quotas/epoch, and revisions invalidate old recipient identities',async()=>{
  const x=await fixture();try{
    const before=x.dispatch.inspectBudget(x.grant.id),approved=await x.registry.approve(x.actor,x.input());
    expect(approved.revision).toBe(1);expect(x.registry.resolve(approved.id)).toMatchObject({revision:1,providerId:'octodesk',installationId:x.scope.instanceId,hostId:x.scope.hostId,connectionId:x.scope.connectionId});
    expect(await x.registry.approve(x.actor,x.input(1))).toEqual(approved);expect(x.source.prepare(recoveryTarget).records).toHaveLength(3);
    x.changeReceiver(value=>{value.configurationEpoch='5';value.revision='3';});const updated=await x.registry.approve(x.actor,x.input(1));
    expect(updated.revision).toBe(2);expect(updated.stops).toHaveLength(1);expect(updated.stops[0]).toMatchObject({configurationEpoch:'4',recipientRevision:'2',state:'required',connectionEpoch:'1'});
    expect(x.registry.resolve(updated.id).revision).toBe(2);expect(x.registry.registered(updated.id).receiver.configurationEpoch).toBe('5');
    x.vault.withObservedTime(()=>x.db.transaction(()=>x.vault.assertOwnerWriteBoundary(x.expected)).immediate());expect(x.dispatch.inspectBudget(x.grant.id)).toEqual(before);expect(x.source.prepare(recoveryTarget).records).toHaveLength(4);
    expect(x.registry.pendingStops(x.expected).items).toHaveLength(1);
    expect(x.registry.listAvailable().principals.map(value=>value.id)).toEqual([approved.id]);
  }finally{x.close();}
});
it('records revocation and every previous cleanup target atomically; replay returns the original receipt and never claims native stopped',async()=>{
  const x=await fixture();try{
    const first=await x.registry.approve(x.actor,x.input());x.changeReceiver(value=>{value.configurationEpoch='5';value.revision='3';});await x.registry.approve(x.actor,x.input(1));
    const receipt=await x.registry.revoke(x.actor,first.id,2,'PUBLIC-revoke');expect(receipt).toMatchObject({accepted:true,nativeStopConfirmed:false,revokedAtRevision:3});
    expect(await x.registry.revoke(x.actor,first.id,2,'PUBLIC-revoke')).toEqual(receipt);
    await expect(x.registry.revoke(x.actor,first.id,3,'PUBLIC-revoke')).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    expect(()=>x.registry.resolve(first.id)).toThrow('AUTH_REVOKED');expect(x.registry.listAvailable().principals).toEqual([]);
    expect(x.registry.pendingStops(x.expected).items.map(value=>[value.configurationEpoch,value.reason])).toEqual([['4','configuration_replaced'],['5','revoked']]);
    expect(x.source.prepare(recoveryTarget).records).toHaveLength(5);x.vault.withObservedTime(()=>x.db.transaction(()=>x.vault.assertOwnerWriteBoundary(x.expected)).immediate());
  }finally{x.close();}
});
it('refuses original grant revocation, changed connection/workspace/host bindings and stale strong authorization',async()=>{
  const x=await fixture();try{
    const first=await x.registry.approve(x.actor,x.input());x.changeConnection(value=>{value.connectionEpoch='2';});expect(()=>x.registry.resolve(first.id)).toThrow('AUTH_REVOKED');
    x.changeConnection(value=>{value.connectionEpoch='1';value.approval.hostFingerprint='sha256:'+'9'.repeat(64);});expect(()=>x.registry.resolve(first.id)).toThrow('AUTH_REVOKED');
    x.changeConnection(value=>{value.approval.hostFingerprint=x.scope.hostFingerprint;});x.advance(300000);await expect(x.registry.approve(x.actor,x.input(1))).rejects.toThrow('AUTH_REVOKED');
    x.dispatch.revokeGrant(x.grant.id,x.grant.revision);expect(()=>x.registry.resolve(first.id)).toThrow();
    expect(x.source.prepare(recoveryTarget).records.at(-1)?.value).toMatchObject({kind:'personal_source_metadata'});
    expect(x.source.prepare(recoveryTarget).records.some(record=>(record.value as {kind:string}).kind==='personal_source_restriction')).toBe(true);
  }finally{x.close();}
});
it('snapshots approval input across async receipt lookup and rejects a changed current native binding before committing',async()=>{
  const x=await fixture();try{
    const input=x.input();x.beforeReturn(async()=>{input.expectedRevision=99;input.registeredRecipientId='PUBLIC-caller-substitution';});
    const first=await x.registry.approve(x.actor,input);expect(first.revision).toBe(1);
    x.beforeReturn(async()=>{x.changeConnection(value=>{value.connectionEpoch='2';});});
    await expect(x.registry.approve(x.actor,x.input(1))).rejects.toThrow('AUTH_REVOKED');
    expect(x.source.prepare(recoveryTarget).records).toHaveLength(3);
  }finally{x.close();}
});
it('bounds unresolved configuration cleanup while reserving capacity for immediate revocation',async()=>{
  const x=await fixture();try{
    const first=await x.registry.approve(x.actor,x.input());
    for(let revision=1;revision<=7;revision++){
      x.changeReceiver(value=>{value.configurationEpoch=String(4+revision);value.revision=String(2+revision);});
      await x.registry.approve(x.actor,x.input(revision));
    }
    x.changeReceiver(value=>{value.configurationEpoch='12';value.revision='10';});
    await expect(x.registry.approve(x.actor,x.input(8))).rejects.toThrow('DELIVERY_UNKNOWN');
    expect(x.registry.resolve(first.id).revision).toBe(8);expect(x.registry.pendingStops(x.expected).items).toHaveLength(7);
    expect(await x.registry.revoke(x.actor,first.id,8,'PUBLIC-final-revoke')).toMatchObject({revokedAtRevision:9,nativeStopConfirmed:false});
    expect(x.registry.pendingStops(x.expected).items).toHaveLength(8);expect(()=>x.registry.resolve(first.id)).toThrow('AUTH_REVOKED');
  }finally{x.close();}
});
it('returns the original revoke receipt after a different receiver configuration is approved again',async()=>{
  const x=await fixture();try{
    const first=await x.registry.approve(x.actor,x.input()),receipt=await x.registry.revoke(x.actor,first.id,1,'PUBLIC-old-revoke');
    x.changeReceiver(value=>{value.configurationEpoch='5';value.revision='3';});const current=await x.registry.approve(x.actor,x.input(2));expect(current.revision).toBe(3);
    expect(await x.registry.revoke(x.actor,first.id,1,'PUBLIC-old-revoke')).toEqual(receipt);expect(x.registry.resolve(first.id).revision).toBe(3);
    await expect(x.registry.revoke(x.actor,first.id,3,'PUBLIC-old-revoke')).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    const change=current.stops.find(stop=>stop.reason==='configuration_replaced')!;
    await expect(x.registry.revoke(x.actor,first.id,change.expectedRegistrationRevision,change.operationId)).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    expect(x.registry.resolve(first.id).revision).toBe(3);
  }finally{x.close();}
});
for(const expiry of ['original_scope','receiver'] as const)it('keeps '+expiry+' expired after the injected clock moves behind its persisted observation',async()=>{
  const x=await fixture();try{
    if(expiry==='receiver')x.changeReceiver(value=>{value.expiresAt-=1800000;});
    const first=await x.registry.approve(x.actor,x.input());
    const jump=expiry==='original_scope'?3600001:1800001;
    x.advance(jump);expect(()=>x.registry.resolve(first.id)).toThrow('AUTH_REVOKED');
    const observed=x.db.prepare('SELECT high_water FROM personal_vault_clock WHERE singleton=1').get() as {high_water:number};
    x.advance(-jump);
    expect(()=>x.registry.registered(first.id)).toThrow('AUTH_REVOKED');
    expect(()=>x.registry.resolve(first.id)).toThrow('AUTH_REVOKED');
    expect(x.registry.listAvailable().principals).toEqual([]);
    expect(x.db.prepare('SELECT high_water FROM personal_vault_clock WHERE singleton=1').get()).toEqual(observed);
    await expect(x.registry.approve(x.actor,x.input(1))).rejects.toThrow('AUTH_REVOKED');
    // A failed lookup does not replace or reapprove the original metadata.
    expect(x.source.prepare(recoveryTarget).records).toHaveLength(3);
  }finally{x.close();}
});
