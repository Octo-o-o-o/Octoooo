import type Database from 'better-sqlite3';
import {createPublicKey,randomUUID,type KeyObject} from 'node:crypto';
import {HostError,identifier} from '@anyvia/contracts/host';
import {integrationDigest,integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {prepareHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {verifyHostIntegrationPairingDispositionFile} from '@anyvia/contracts/host-integration-pairing-disposition';
import {PersonalIntegrationPairingRecoveries,type PairingRecoveryRecord} from '../../apps/gateway/src/adapters/sqlite/personal-integration-pairing-recovery.js';
import type {IntegrationActor} from '../../apps/gateway/src/modules/personal/ports/integration.js';
import type {IntegrationActorAuthority} from '../../apps/gateway/src/modules/personal/application/integration-commands.js';
import {assertIntegrationActorCurrent} from '../../apps/gateway/src/modules/personal/application/integration-commands.js';
import type {PersonalVault} from '../../apps/gateway/src/adapters/sqlite/personal-vault.js';
import type {PersonalDispatch} from '../../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import type {PersonalIntegrationPermissions} from '../../apps/gateway/src/adapters/sqlite/personal-integration-permissions.js';
import {assertPersonalIntegrationPairingIndex} from '../../apps/gateway/src/adapters/sqlite/personal-integration-pairing-schema.js';
import {buildIntegrationPairingSetup,integrationPairingInviteBody,type IntegrationPairingHostFacts,type IntegrationPairingInput,type IntegrationPairingSetup} from '../../apps/gateway/src/adapters/sqlite/personal-integration-pairing-types.js';

export interface IntegrationPairingPlacement {
  host(actor:IntegrationActor,id:string):Promise<IntegrationPairingHostFacts>;
  reserve(actor:IntegrationActor,setup:IntegrationPairingSetup,assertOriginal:()=>void,predecessor?:{setupId:string;reservationDigest:string}):Promise<void>;
  /** Current original typed resource, Host key/generation, device/authority
   * and profile from the actual Execution store, synchronous at grant commit. */
  assertReserved(actor:IntegrationActor,setup:IntegrationPairingSetup):void;
}
class ExistingSetup extends Error{constructor(readonly setup:IntegrationPairingSetup){super('existing Original pairing setup');}}
const object=(id:string)=>'integration-pairing-setup:'+integrationDigest(id).slice(7);

/** Technical setup saga in ORIGINAL Personal. Its only granting object is
 * the existing Dispatch scope; Native owner approval/probe are later gates.
 * No private Host key or model credential is stored, exported or requested. */
export class PersonalIntegrationPairingSetups {
  private readonly recoveries:PersonalIntegrationPairingRecoveries;
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly dispatch:PersonalDispatch,private readonly permissions:PersonalIntegrationPermissions,private readonly identities:IntegrationActorAuthority,private readonly placement:IntegrationPairingPlacement,private readonly issuer:{kid:string;key:KeyObject},private readonly now:()=>number=Date.now){
    if(!vault.usesDatabase(db)||!dispatch.usesDatabase(db)||issuer.key.type!=='private'||issuer.key.asymmetricKeyType!=='ed25519')throw new HostError('TENANT_MISMATCH');assertPersonalIntegrationPairingIndex(db);this.recoveries=new PersonalIntegrationPairingRecoveries(db,vault);
  }
  private read(id:string):IntegrationPairingSetup{
    identifier(id);const row=this.db.prepare('SELECT * FROM personal_integration_pairing_setups WHERE id=?').get(id)as {id:string;operation_key:string;input_digest:string;object_id:string;revision:number}|undefined,item=row?this.vault.readServiceObject<IntegrationPairingSetup>('integration',row.object_id):null,v=item?.value;
    if(!row||!item||!v||v.format!=='anyvia.original.integration-pairing-setup/1'||v.id!==id||row.object_id!==object(id)||row.revision!==item.revision||row.revision!==v.revision||row.operation_key!==v.operationKey||row.input_digest!==v.inputDigest||integrationDigest(v.input)!==v.inputDigest||!['intent','proposed','completing','active'].includes(v.state)||(v.state==='intent'?(v.grantId!==null||v.proposal!==null):(v.grantId===null||v.proposal===null)))throw new HostError('RESTORE_QUARANTINED');
    const p=v.completion;
    if(v.recoveryOf){identifier(v.recoveryOf.setupId);if(v.recoveryOf.setupId===v.id||!/^sha256:[0-9a-f]{64}$/.test(v.recoveryOf.dispositionDigest))throw new HostError('RESTORE_QUARANTINED');}
    if(v.proposalIssuedAt!==undefined&&(!Number.isSafeInteger(v.proposalIssuedAt)||v.proposalIssuedAt<v.scope.activatedStrongAuthAt||!v.proposal||v.proposal.body.expiresAt!==Math.min(v.proposalIssuedAt+600000,v.input.grantExpiresAt)))throw new HostError('RESTORE_QUARANTINED');
    if(['completing','active'].includes(v.state)!==!!p||p&&(p.fileDigest!==integrationDigest(p.file)||!['imported','probe_requested','approval_requested','profile_approved','activation_requested','registering','active'].includes(p.phase)||(v.state==='active')!==(p.phase==='active')||p.phase!=='imported'&&!p.probe||!['imported','probe_requested'].includes(p.phase)&&(!p.approval||!p.manifest)))throw new HostError('RESTORE_QUARANTINED');
    this.vault.assertIntegrationMemoryMetadata(row.object_id,item.revision,v);return v;
  }
  private save(v:IntegrationPairingSetup,insert=false){
    this.vault.writeServiceObject('integration',object(v.id),v.revision,v);
    if(insert)this.db.prepare('INSERT INTO personal_integration_pairing_setups VALUES(?,?,?,?,?)').run(v.id,v.operationKey,v.inputDigest,object(v.id),v.revision);
    else if(this.db.prepare('UPDATE personal_integration_pairing_setups SET revision=? WHERE id=? AND revision=?').run(v.revision,v.id,v.revision-1).changes!==1)throw new HostError('FENCE_STALE');
    this.vault.recordIntegrationMemoryMetadata(object(v.id),v.expected);
  }
  private originalActor(actor:IntegrationActor,v:IntegrationPairingSetup){
    if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId||integrationDigest(actor.ownerBoundary)!==integrationDigest(v.expected))throw new HostError('AUTH_REVOKED');this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
  }
  private actor(actor:IntegrationActor,v:IntegrationPairingSetup,mutation=true){
    this.originalActor(actor,v);assertIntegrationActorCurrent(this.identities,actor,mutation);
  }
  /** A signed negative and its historical parent grant nothing. A normal
   * lock/restart may advance the Vault generation after the SAME Owner has
   * linked the SAME Execution identity again. Other authority/restriction
   * changes do not use this recovery path. Completion stays on strict actor(). */
  private recoveryParentActor(actor:IntegrationActor,v:IntegrationPairingSetup){
    const old=v.expected,current=actor.ownerBoundary;
    if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId||old.nodeId!==current.nodeId||old.authorityEpoch!==current.authorityEpoch||old.restrictionSequence!==current.restrictionSequence||!Number.isSafeInteger(old.vaultGeneration)||old.vaultGeneration<0||old.vaultGeneration>current.vaultGeneration)throw new HostError('AUTH_REVOKED');
    // Original-only half: preparationCurrent also runs INSIDE Execution's
    // commit fence, which already checks its own current identity/session.
    this.vault.assertOwnerWriteBoundary(current);
  }
  private recoveryActor(actor:IntegrationActor,v:IntegrationPairingSetup,mutation=true){
    this.recoveryParentActor(actor,v);assertIntegrationActorCurrent(this.identities,actor,mutation);
  }
  private recovery(v:IntegrationPairingSetup):PairingRecoveryRecord|null{
    const r=this.recoveries.read(v.id);
    if(r&&(r.parentInputDigest!==v.inputDigest||r.parentProposalDigest!==integrationDigest(v.proposal)||integrationDigest(r.expected)!==integrationDigest(v.expected)||v.state!=='proposed'||v.completion))throw new HostError('RESTORE_QUARANTINED');return r;
  }
  private unfenced(v:IntegrationPairingSetup):void{if(this.recovery(v))throw new HostError('AUTH_REVOKED');}
  /** This synchronous Original half is rechecked inside every queued
   * Execution reservation commit, before a new grant can be issued. */
  private preparationCurrent(actor:IntegrationActor,expected:IntegrationPairingSetup){
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const v=this.read(expected.id);this.originalActor(actor,v);this.unfenced(v);
      if(integrationDigest(v)!==integrationDigest(expected))throw new HostError('FENCE_STALE');
      if(!v.recoveryOf)return undefined;
      const parent=this.read(v.recoveryOf.setupId),r=this.recovery(parent),p=r?.replacement;
      this.recoveryParentActor(actor,parent);
      if(!p||p.setupId!==v.id||p.operationKey!==v.operationKey||p.inputDigest!==v.inputDigest||p.dispositionDigest!==v.recoveryOf.dispositionDigest||!r!.observations.some(x=>x.fileDigest===p.dispositionDigest))throw new HostError('FENCE_STALE');
      return{setupId:parent.id,reservationDigest:integrationDigest({setupId:parent.id,profileId:parent.profileId,selection:parent.selection,manifest:parent.input.manifest})};
    }).immediate(),this.now);
  }
  recoveryStatus(actor:IntegrationActor,v:IntegrationPairingSetup):PairingRecoveryRecord|null{
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.identities,actor,false);if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId)throw new HostError('AUTH_REVOKED');return this.recovery(v);}).immediate(),this.now);
  }
  /** Recording a negative fact does not require renewing an expired grant
   * or spending a fresh UV window. Original identity and Recovery still hold. */
  async importDisposition(actorInput:IntegrationActor,id:string,input:unknown):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput),raw=structuredClone(input);await this.identities.assert(actor,false);
    const result=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const v=this.read(id);this.recoveryActor(actor,v,false);
      if(v.state!=='proposed'||!v.proposal||v.completion)throw new HostError('FENCE_STALE');
      const file=verifyHostIntegrationPairingDispositionFile(raw,{gatewayKeys:new Map([[this.issuer.kid,createPublicKey(this.issuer.key)]]),hostPublicKey:createPublicKey(v.host.hostPublicKey),instancePublicKey:createPublicKey(v.scope.instancePublicKey)},time),{hostProof:_host,...signed}=file.invite;void _host;
      if(integrationDigest(signed)!==integrationDigest({...v.proposal.body,gatewayProof:v.proposal.gatewayProof}))throw new HostError('TARGET_CHANGED');
      let r=this.recovery(v);const fileDigest=integrationDigest(file);
      if(r?.observations.some(x=>x.fileDigest===fileDigest))return structuredClone(v);
      if(r&&r.observations.length>=16)throw new HostError('CAPABILITY_UNVERIFIED');
      if(r){const fixed=(f:typeof file)=>{const{nativeManifestDigest:_manifest,proof:_proof,...rest}=f.disposition;void _manifest;void _proof;return rest;};if(integrationDigest(fixed(file))!==integrationDigest(fixed(r.observations[0]!.file)))throw new HostError('IDEMPOTENCY_CONFLICT');r.revision++;r.observations.push({file,fileDigest,observedAt:time});}
      else r={format:'anyvia.original.integration-pairing-recovery/1',parentId:v.id,revision:1,parentInputDigest:v.inputDigest,parentProposalDigest:integrationDigest(v.proposal),expected:structuredClone(v.expected),observations:[{file,fileDigest,observedAt:time}],replacement:null};
      this.recoveries.save(r,actor.ownerBoundary);this.recoveryActor(actor,v,false);return structuredClone(v);
    }).immediate(),this.now);
    await this.identities.assert(actor,false);return this.get(actor,result.id);
  }
  /** A separately confirmed, current Original grant. Its intent and parent
   * link commit atomically before the first cross-store reservation call. */
  async reprepare(actorInput:IntegrationActor,parentId:string,inputInput:IntegrationPairingInput):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput),input=structuredClone(inputInput);await this.identities.assert(actor,true);
    const host=await this.placement.host(actor,input.hostId);
    const child=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const parent=this.read(parentId);this.recoveryActor(actor,parent);const r=this.recovery(parent),observation=r?.observations.at(-1),grant=parent.grantId?this.dispatch.inspectGrant(parent.grantId):null;
      // A historically active grant from an older Vault generation cannot
      // execute again. The verified Native fence permits a separately
      // confirmed current grant, never a revival or edit of that old scope.
      if(!r||!observation||!grant||integrationDigest(grant.integrationScope)!==integrationDigest(parent.scope)||grant.active&&grant.expiresAt>time&&integrationDigest(parent.expected)===integrationDigest(actor.ownerBoundary))throw new HostError('AUTH_REVOKED');
      const operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,input.operationId]),digest=integrationDigest(input);
      if(r.replacement){const p=r.replacement;if(p.operationKey!==operationKey||p.inputDigest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');const old=this.read(p.setupId);this.actor(actor,old);this.preparationCurrent(actor,old);return old;}
      if(integrationDigest(host)!==integrationDigest(parent.host)||integrationDigest(input.manifest)!==integrationDigest(observation.file.publicManifest)||input.instancePublicKey!==parent.input.instancePublicKey||input.confirmedInstanceFingerprint!==parent.input.confirmedInstanceFingerprint||input.hostId!==parent.input.hostId||input.workspaceId!==parent.input.workspaceId)throw new HostError('TARGET_CHANGED');
      for(const key of ['operations','namespaceIds','receivers','purposes']as const)if(integrationDigest(input[key])!==integrationDigest(parent.input[key]))throw new HostError('TARGET_CHANGED');
      if(input.maxCalls>parent.input.maxCalls||input.maxCostMicros>parent.input.maxCostMicros)throw new HostError('AUTH_REVOKED');
      if(this.db.prepare('SELECT 1 FROM personal_integration_pairing_setups WHERE operation_key=?').get(operationKey))throw new HostError('IDEMPOTENCY_CONFLICT');
      const v=buildIntegrationPairingSetup(actor,input,host,{id:randomUUID(),connectionId:parent.scope.connectionId,checkoutId:parent.selection.checkoutId,profileId:parent.profileId},time);
      if(integrationDigest(v.scope.workspaces)!==integrationDigest(parent.scope.workspaces)||integrationDigest(v.scope.namespaces)!==integrationDigest(parent.scope.namespaces)||v.scope.connectionEpoch!==parent.scope.connectionEpoch||v.scope.instanceId!==parent.scope.instanceId||v.scope.instanceFingerprint!==parent.scope.instanceFingerprint)throw new HostError('TARGET_CHANGED');
      v.recoveryOf={setupId:parent.id,dispositionDigest:observation.fileDigest};this.actor(actor,v);this.save(v,true);
      r.revision++;r.replacement={setupId:v.id,operationKey:v.operationKey,inputDigest:v.inputDigest,dispositionDigest:observation.fileDigest,createdAt:time};this.recoveries.save(r,actor.ownerBoundary);return v;
    }).immediate(),this.now);
    return this.prepare(actor,child.input);
  }
  private reserved(actor:IntegrationActor,v:IntegrationPairingSetup){
    const check=this.placement.assertReserved;if(typeof check!=='function'||check.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');const result:unknown=check.call(this.placement,structuredClone(actor),structuredClone(v));if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
  }
  /** Internal synchronous completion boundary; never pass HTTP callbacks.
   * Every current Original grant/metadata mutation shares this transaction. */
  withCurrent<T>(actor:IntegrationActor,id:string,action:(value:IntegrationPairingSetup)=>T):T{
    if(action.constructor.name==='AsyncFunction')throw new HostError('INVALID_REQUEST');
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const v=this.read(id);this.actor(actor,v);this.unfenced(v);const grant=v.grantId?this.dispatch.inspectGrant(v.grantId):null;
      if(!grant?.active||grant.expiresAt<=time||integrationDigest(grant.integrationScope)!==integrationDigest(v.scope))throw new HostError('AUTH_REVOKED');
      const result=action(v);if(result instanceof Promise){void result.catch(()=>{});throw new HostError('INVALID_REQUEST');}this.actor(actor,v);return result;
    }).immediate(),this.now);
  }
  /** Original-only half of an Execution commit fence. The wrapping Execution
   * transaction checks its own session/identity without a nested DB read. */
  assertOriginalCurrent(actor:IntegrationActor,expected:IntegrationPairingSetup):void{
    this.vault.withObservedTime(time=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const v=this.read(expected.id),grant=v.grantId?this.dispatch.inspectGrant(v.grantId):null;this.unfenced(v);
      if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId||integrationDigest(actor.ownerBoundary)!==integrationDigest(v.expected)||!grant?.active||grant.expiresAt<=time||integrationDigest(grant.integrationScope)!==integrationDigest(v.scope))throw new HostError('AUTH_REVOKED');
      if(integrationDigest(v)!==integrationDigest(expected))throw new HostError('FENCE_STALE');
    }).immediate(),this.now);
  }
  persistCurrent(v:IntegrationPairingSetup):void{
    if(!this.db.inTransaction)throw new HostError('AUTH_REVOKED');const previous=this.read(v.id);this.unfenced(previous);
    const immutable=(value:IntegrationPairingSetup)=>{const{completion:_completion,state:_state,revision:_revision,...fixed}=value;void _completion;void _state;void _revision;return fixed;};
    if(previous.revision!==v.revision||integrationDigest(immutable(previous))!==integrationDigest(immutable(v)))throw new HostError('FENCE_STALE');
    v.state=v.completion?.phase==='active'?'active':'completing';v.revision++;this.save(v);
  }
  async get(actorInput:IntegrationActor,id:string):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput);await this.identities.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const v=this.read(id);this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.identities,actor,false);
      if(actor.originalScopeGrantId||actor.scope.tenant!==v.scope.tenantId||actor.scope.actor!==v.scope.actorId||actor.scope.device!==v.scope.deviceId)throw new HostError('AUTH_REVOKED');return structuredClone(v);
    }).immediate(),this.now);
  }
  async list(actorInput:IntegrationActor,after:string|null,limit=50):Promise<{items:IntegrationPairingSetup[];next:string|null}>{
    const actor=structuredClone(actorInput);if(after!==null)identifier(after);if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new HostError('INVALID_REQUEST');await this.identities.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.identities,actor,false);if(actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');
      const rows=this.db.prepare('SELECT id FROM personal_integration_pairing_setups WHERE id>? ORDER BY id LIMIT ?').all(after??'',limit+1)as Array<{id:string}>;
      const values=rows.slice(0,limit).map(row=>this.read(row.id)),items=values.filter(v=>v.scope.tenantId===actor.scope.tenant&&v.scope.actorId===actor.scope.actor&&v.scope.deviceId===actor.scope.device);
      return{items:structuredClone(items),next:rows.length>limit?rows[limit-1]!.id:null};
    }).immediate(),this.now);
  }
  async prepare(actor:IntegrationActor,input:IntegrationPairingInput):Promise<IntegrationPairingSetup>{
    actor=structuredClone(actor);input=structuredClone(input);if(actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');await this.identities.assert(actor,true);assertIntegrationActorCurrent(this.identities,actor,true);
    const host=structuredClone(await this.placement.host(structuredClone(actor),input.hostId));assertIntegrationActorCurrent(this.identities,actor,true);
    const operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,input.operationId]),digest=integrationDigest(input);
    let v=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      const old=this.db.prepare('SELECT id,input_digest FROM personal_integration_pairing_setups WHERE operation_key=?').get(operationKey)as {id:string;input_digest:string}|undefined;
      if(old){if(old.input_digest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');const v=this.read(old.id);this.actor(actor,v);this.unfenced(v);if(integrationDigest(v.host)!==integrationDigest(host))throw new HostError('TARGET_CHANGED');return v;}
      const v=buildIntegrationPairingSetup(actor,input,host,{id:randomUUID(),connectionId:randomUUID(),checkoutId:randomUUID(),profileId:randomUUID()},time);this.actor(actor,v);this.save(v,true);return v;
    }).immediate(),this.now);
    if(v.state==='intent'){
      // Confirm the Original intent watermark before the first cross-store
      // metadata call. A lost ACK keeps the same fixed setup/target IDs.
      await this.identities.assert(actor,true);assertIntegrationActorCurrent(this.identities,actor,true);const reserved=structuredClone(v),predecessor=this.preparationCurrent(actor,reserved);await this.placement.reserve(structuredClone(actor),reserved,()=>{this.preparationCurrent(actor,reserved);},predecessor);assertIntegrationActorCurrent(this.identities,actor,true);
      try{
        await this.permissions.createScopeAtomic(actor,()=>{
          v=this.read(v.id);this.actor(actor,v);this.unfenced(v);this.reserved(actor,v);if(v.state==='proposed')throw new ExistingSetup(v);
          v.scope.activatedStrongAuthAt=actor.strongAuthAt;return{scope:v.scope,limits:{maxCalls:v.input.maxCalls,maxCostMicros:v.input.maxCostMicros}};
        },grant=>{
          const key=createPublicKey(this.issuer.key),time=this.now();v.revision++;v.state='proposed';v.grantId=grant.id;v.proposalIssuedAt=time;
          v.proposal=prepareHostIntegrationPairingProposal(integrationPairingInviteBody(v,grant.id,{kid:this.issuer.kid,publicKey:key.export({type:'spki',format:'pem'}).toString(),fingerprint:integrationKeyFingerprint(key)},actor.scope.session?.id??actor.scope.requestId,time),this.issuer.key);this.save(v);this.actor(actor,v);this.reserved(actor,v);
        });
      }catch(error){if(error instanceof ExistingSetup)v=error.setup;else throw error;}
    }
    // Never export an unconfirmed new grant/metadata watermark. A retry reads
    // the same Original proposal; it does not mint a replacement invitation.
    await this.identities.assert(actor,true);assertIntegrationActorCurrent(this.identities,actor,true);
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      v=this.read(v.id);this.actor(actor,v);this.unfenced(v);this.reserved(actor,v);const grant=v.grantId?this.dispatch.inspectGrant(v.grantId):null;
      if(!grant?.active||grant.expiresAt<=time||!v.proposal||v.proposal.body.expiresAt<=time||integrationDigest(grant.integrationScope)!==integrationDigest(v.scope))throw new HostError('AUTH_REVOKED');return structuredClone(v);
    }).immediate(),this.now);
  }
}
