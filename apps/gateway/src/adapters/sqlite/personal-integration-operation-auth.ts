import type Database from 'better-sqlite3';
import {randomUUID,createPublicKey,type KeyObject} from 'node:crypto';
import {HostError,identifier} from '@anyvia/contracts/host';
import {decodeIntegrationCommand,INTEGRATION_CONTRACT_VERSION,type IntegrationPayloads} from '@anyvia/contracts/integration';
import {integrationDigest,integrationPayloadDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import {integrationNeedsStrongAuthentication,type OriginalIntegrationStrongAuthentication,type IntegrationStrongOperation} from '../../modules/personal/ports/integration-strong-auth.js';
import type {IntegrationActor,IntegrationConnectionReference,IntegrationDraft} from '../../modules/personal/ports/integration.js';
import type {IntegrationOperationTarget,OperationTargetResolver} from '../../modules/shared/operation-authentication.js';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalDispatch} from './personal-dispatch.js';
import type {PersonalIntegrationIdentities} from './personal-integration-identities.js';
import type {PersonalIntegrationIntents} from './personal-integration.js';
import type {PersonalIntegrationPermissions} from './personal-integration-permissions.js';
import type {PersonalWebAuthn} from './personal-webauthn.js';
import {assertPersonalIntegrationAuthSchema} from './personal-integration-auth-schema.js';
import {decodeIntegrationStrongRequest,verifyIntegrationStrongRequest,signIntegrationStrongProof,signIntegrationStrongResponse,integrationStrongCommandInputDigest,type IntegrationStrongRequest,type IntegrationStrongProof,type IntegrationStrongResponse,type IntegrationStrongBinding} from '@anyvia/contracts/integration-strong-auth';
import {integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import type {OriginalMemoryRecoveryAuthority} from '../../modules/personal/ports/integration-memory-source.js';

type Evidence=ReturnType<PersonalWebAuthn['verifyRecordedIntegrationOperation']>;
interface Challenge {
  format:'anyvia.original.integration-operation-auth/1';id:string;revision:number;operationKey:string;inputDigest:string;
  commandInputDigest:string;state:'prepared'|'verified'|'consumed';target:IntegrationOperationTarget;
  connectionDigest:string;scopeDigest:string;proofRef:string|null;evidence:Evidence|null;dispatchId:string|null;
  wire?:{proof:IntegrationStrongProof;responses:Array<{request:IntegrationStrongRequest;response:IntegrationStrongResponse}>};
}
interface Row {id:string;operation_key:string;input_digest:string;object_id:string;revision:number}
const object=(id:string)=>'integration-operation-auth:'+integrationDigest(id).slice(7);
const draftFields=(draft:IntegrationDraft):IntegrationDraft=>({operationId:draft.operationId,connectionId:draft.connectionId,workspaceId:draft.workspaceId,operation:draft.operation,objectId:draft.objectId,expectedRevision:draft.expectedRevision,payload:structuredClone(draft.payload),deadline:draft.deadline});
const inputDigest=(draft:IntegrationDraft)=>integrationDigest({...draftFields(draft),payload:{...draft.payload,strongAuthRef:null}});
const commandInputDigest=(draft:IntegrationDraft)=>integrationDigest(draftFields(draft));
// The strict current command decoder validates the operation/payload pair
// immediately afterwards; adding the server ref cannot turn another kind into
// a sensitive command or bypass its schema.
const withStrongRef=(draft:IntegrationDraft,id:string):IntegrationDraft=>({...draft,payload:{...draft.payload,strongAuthRef:id}as IntegrationPayloads[IntegrationStrongOperation]});

/** Original WebAuthn presentation and once-consumption metadata, in the SAME
 * Personal DB as Dispatch. No payload/Memory/patch body is stored here; exact
 * body digests bind the existing command service. This is not a granting DB. */
export class PersonalIntegrationOperationAuthentication implements OriginalIntegrationStrongAuthentication,OperationTargetResolver {
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly dispatch:PersonalDispatch,private readonly identities:Pick<PersonalIntegrationIdentities,'assert'|'assertCurrent'|'ownerCommitFence'|'delegatedCommitFence'>,private readonly original:Pick<PersonalIntegrationIntents,'connectionMetadata'|'assertAuthenticationUnattempted'|'inspect'>,private readonly permissions:Pick<PersonalIntegrationPermissions,'inspectTarget'>,private readonly authentication:()=>PersonalWebAuthn|null,private readonly now:()=>number=Date.now){
    if(!vault.usesDatabase(db)||!dispatch.usesDatabase(db))throw new HostError('TENANT_MISMATCH');assertPersonalIntegrationAuthSchema(db);
  }
  usesDatabase(db:unknown){return db===this.db;}
  private auth(){const service=this.authentication();if(!service)throw new HostError('CAPABILITY_UNVERIFIED');return service;}
  private link(actor:IntegrationActor){return actor.originalScopeGrantId?this.identities.delegatedCommitFence(actor):this.identities.ownerCommitFence(actor);}
  private record(id:string):Challenge {
    identifier(id);const row=this.db.prepare('SELECT * FROM personal_integration_auth_challenges WHERE id=?').get(id)as Row|undefined,item=row?this.vault.readServiceObject<Challenge>('integration',row.object_id):null,value=item?.value;
    if(!row||!item||!value||value.format!=='anyvia.original.integration-operation-auth/1'||value.id!==id||row.object_id!==object(id)||value.revision!==row.revision||item.revision!==row.revision||value.inputDigest!==row.input_digest||value.operationKey!==row.operation_key||value.target.id!==id||value.target.kind!=='integration_command'||!['prepared','verified','consumed'].includes(value.state))throw new HostError('AUTH_REVOKED');
    this.vault.assertIntegrationMemoryMetadata(row.object_id,item.revision,value);return value;
  }
  private save(value:Challenge,insert=false):void{
    const id=object(value.id);this.vault.writeServiceObject('integration',id,value.revision,value);
    if(insert)this.db.prepare('INSERT INTO personal_integration_auth_challenges VALUES(?,?,?,?,?)').run(value.id,value.operationKey,value.inputDigest,id,value.revision);
    else if(this.db.prepare('UPDATE personal_integration_auth_challenges SET revision=? WHERE id=? AND revision=?').run(value.revision,value.id,value.revision-1).changes!==1)throw new HostError('FENCE_STALE');
    this.vault.recordIntegrationMemoryMetadata(id,{nodeId:value.target.nodeId,authorityEpoch:value.target.authorityEpoch,vaultGeneration:value.target.vaultGeneration,restrictionSequence:value.target.restrictionSequence});
  }
  private current(value:Challenge,time:number,wall:number,renewal=false):void{
    // An outer Original TX can carry an earlier clock observation. Sample the
    // current clock again at this final gate; cached frame time cannot extend
    // a UV proof while synchronous work runs or the caller retains a writer.
    const currentTime=this.now();
    if(!this.db.inTransaction||!Number.isSafeInteger(currentTime)||currentTime<time||wall<time||!renewal&&value.target.expiresAt<=currentTime)throw new HostError('AUTH_REVOKED');
    const t=value.target,c=this.original.connectionMetadata(t.connectionId),grant=this.dispatch.inspectGrant(t.scopeGrantId),s=grant.integrationScope;
    const actor:IntegrationActor={scope:{tenant:t.tenantId,actor:t.actorId,device:t.deviceId,requestId:value.id,observedAt:time,service:false},strongAuthAt:s?.activatedStrongAuthAt??-1,ownerBoundary:{nodeId:t.nodeId,authorityEpoch:t.authorityEpoch,vaultGeneration:t.vaultGeneration,restrictionSequence:t.restrictionSequence},originalScopeGrantId:t.scopeGrantId};
    this.identities.assertCurrent(actor);const link=this.link(actor);link.assertCurrent();
    if(!s||!grant.active||grant.revision!==t.scopeGrantRevision||grant.expiresAt<=currentTime||integrationDigest(grant)!==value.scopeDigest||integrationDigest(c)!==value.connectionDigest||c.state!=='active'||c.tenantId!==t.tenantId||c.actorId!==t.actorId||c.deviceId!==t.deviceId||c.hostId!==t.hostId||c.instanceId!==t.instanceId||c.connectionEpoch!==t.connectionEpoch||c.manifest.instanceFingerprint!==t.instanceFingerprint||s.deviceGeneration!==t.deviceGeneration||link.linkDigest!==t.ownerLinkDigest||t.ownerId!==this.vault.status().ownerId)throw new HostError('AUTH_REVOKED');
  }
  /** Explicit Owner action. Keeps the original business operation, payload,
   * deadline and scope; it can replace UV only before the durable saga's first
   * external attempt. Unknown/attempted operations can only be reconciled. */
  async renew(actor:IntegrationActor,draft:IntegrationDraft){
    actor=structuredClone(actor);draft=structuredClone(draft);if(actor.originalScopeGrantId||!integrationNeedsStrongAuthentication(draft.operation))throw new HostError('INVALID_REQUEST');
    await this.identities.assert(actor,true);this.identities.assertCurrent(actor,true);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      if(wall<time||actor.strongAuthAt>time||actor.strongAuthAt+300000<=time||draft.deadline<=time)throw new HostError('AUTH_REVOKED');
      const operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,draft.connectionId,draft.operationId]),row=this.db.prepare('SELECT id,input_digest FROM personal_integration_auth_challenges WHERE operation_key=?').get(operationKey)as {id:string;input_digest:string}|undefined;
      if(!row)throw new HostError('AUTH_REVOKED');if(row.input_digest!==inputDigest(draft))throw new HostError('IDEMPOTENCY_CONFLICT');
      const value=this.record(row.id),t=value.target,principal=this.auth().requirePrincipal(),c=this.original.connectionMetadata(draft.connectionId);
      if((draft.payload as {strongAuthRef?:unknown}).strongAuthRef!==value.id||commandInputDigest(draft)!==value.commandInputDigest||actor.scope.tenant!==t.tenantId||actor.scope.actor!==t.actorId||actor.scope.device!==t.deviceId||integrationDigest(actor.ownerBoundary)!==integrationDigest({nodeId:t.nodeId,authorityEpoch:t.authorityEpoch,vaultGeneration:t.vaultGeneration,restrictionSequence:t.restrictionSequence})||principal.ownerId!==t.ownerId)throw new HostError('AUTH_REVOKED');
      this.current(value,time,wall,true);this.permissions.inspectTarget(actor,c,draft);
      const staged=this.original.assertAuthenticationUnattempted(actor,'integration:'+operationKey.slice(7),value.commandInputDigest,value.dispatchId===null);
      if(staged!==!!value.dispatchId)throw new HostError('RESTORE_QUARANTINED');
      const grant=this.dispatch.inspectGrant(t.scopeGrantId);value.revision++;value.state='prepared';value.proofRef=null;value.evidence=null;
      value.target={...t,...principal,challengeRevision:t.challengeRevision+1,expiresAt:Math.min(time+120000,draft.deadline,grant.expiresAt)};
      this.save(value);this.current(value,time,wall);return{challengeId:value.id,target:structuredClone(value.target),draft:structuredClone(draft)};
    }).immediate(),this.now);
  }
  async prepare(actor:IntegrationActor,draft:IntegrationDraft){
    actor=structuredClone(actor);draft=structuredClone(draft);if(actor.originalScopeGrantId||!integrationNeedsStrongAuthentication(draft.operation))throw new HostError('INVALID_REQUEST');
    await this.identities.assert(actor,true);this.identities.assertCurrent(actor,true);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      if(wall<time||actor.strongAuthAt>time||actor.strongAuthAt+300000<=time||draft.deadline<=time||draft.deadline>time+7200000)throw new HostError('AUTH_REVOKED');
      const c=this.original.connectionMetadata(draft.connectionId),grant=this.dispatch.inspectGrant(c.originalScopeRef),s=grant.integrationScope,principal=this.auth().requirePrincipal(),ownerLink=this.link(actor);ownerLink.assertCurrent();
      if(!s||!grant.active||grant.expiresAt<=time||principal.ownerId!==this.vault.status().ownerId)throw new HostError('AUTH_REVOKED');
      const operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,c.connectionId,draft.operationId]),digest=inputDigest(draft),old=this.db.prepare('SELECT id,input_digest FROM personal_integration_auth_challenges WHERE operation_key=?').get(operationKey)as {id:string;input_digest:string}|undefined;
      if(old){if(old.input_digest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');const value=this.record(old.id);this.current(value,time,wall);if(value.state==='consumed')throw new HostError('DELIVERY_UNKNOWN');return{challengeId:value.id,target:structuredClone(value.target),draft:withStrongRef(draft,value.id)};}
      const id=randomUUID();draft=withStrongRef(draft,id);
      const command={...draft,protocolVersion:'anyvia.integration/1' as const,contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:c.manifest.schemaDigest,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,hostId:c.hostId,octodeskInstanceId:c.instanceId,authorityEpoch:c.authorityEpoch,grantRef:c.originalScopeRef,traceId:actor.scope.requestId,payloadDigest:integrationDigest(null)};command.payloadDigest=integrationPayloadDigest(command);decodeIntegrationCommand(command);
      this.permissions.inspectTarget(actor,c,draft);this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      const bodyDigest=commandInputDigest(draft),target:IntegrationOperationTarget={kind:'integration_command',caseId:null,id,challengeRevision:1,...actor.ownerBoundary,...principal,spaceId:c.personalSpaceId,tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,deviceGeneration:s.deviceGeneration,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,hostId:c.hostId,instanceId:c.instanceId,instanceFingerprint:c.manifest.instanceFingerprint,scopeGrantId:grant.id,scopeGrantRevision:grant.revision,ownerLinkDigest:ownerLink.linkDigest,operationId:draft.operationId,operation:draft.operation,workspaceId:draft.workspaceId,nativeObjectId:draft.objectId,nativeRevision:draft.expectedRevision,commandInputDigest:bodyDigest,effectDigest:integrationDigest({operationKey,bodyDigest,connection:integrationDigest(c),scope:integrationDigest(grant)}),presentationDigest:integrationDigest({operation:draft.operation,operationId:draft.operationId,workspaceId:draft.workspaceId,objectId:draft.objectId,revision:draft.expectedRevision,commandInputDigest:bodyDigest}),expiresAt:Math.min(time+120000,draft.deadline,grant.expiresAt)};
      const value:Challenge={format:'anyvia.original.integration-operation-auth/1',id,revision:1,operationKey,inputDigest:digest,commandInputDigest:bodyDigest,state:'prepared',target,connectionDigest:integrationDigest(c),scopeDigest:integrationDigest(grant),proofRef:null,evidence:null,dispatchId:null};this.save(value,true);this.current(value,time,wall);return{challengeId:id,target:structuredClone(target),draft:structuredClone(draft)};
    }).immediate(),this.now);
  }
  resolveTarget(kind:IntegrationOperationTarget['kind']|Parameters<OperationTargetResolver['resolveTarget']>[0],spaceId:string,id:string,expected:PersonalWriteBoundary):IntegrationOperationTarget{
    if(kind!=='integration_command'||!this.db.inTransaction)throw new HostError('AUTH_REVOKED');
    return this.vault.withObservedTime((time,wall)=>{const value=this.record(id);this.vault.assertOwnerWriteBoundary(expected);if(value.target.spaceId!==spaceId||integrationDigest(expected)!==integrationDigest({nodeId:value.target.nodeId,authorityEpoch:value.target.authorityEpoch,vaultGeneration:value.target.vaultGeneration,restrictionSequence:value.target.restrictionSequence}))throw new HostError('AUTH_REVOKED');this.current(value,time,wall);return structuredClone(value.target);},this.now);
  }
  async confirm(actor:IntegrationActor,id:string,proofRef:string){
    actor=structuredClone(actor);identifier(proofRef);await this.identities.assert(actor,true);this.identities.assertCurrent(actor,true);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      const value=this.record(id),t=value.target;if(actor.scope.tenant!==t.tenantId||actor.scope.actor!==t.actorId||actor.scope.device!==t.deviceId||actor.originalScopeGrantId||integrationDigest(actor.ownerBoundary)!==integrationDigest({nodeId:t.nodeId,authorityEpoch:t.authorityEpoch,vaultGeneration:t.vaultGeneration,restrictionSequence:t.restrictionSequence}))throw new HostError('AUTH_REVOKED');this.current(value,time,wall);
      if(value.proofRef&&value.proofRef!==proofRef)throw new HostError('IDEMPOTENCY_CONFLICT');this.auth().verifyOperation(proofRef,t);const evidence=this.auth().verifyRecordedIntegrationOperation(proofRef,t);
      if(value.state==='prepared'){
        // A renewed staged command already has its sole Original intent.
        // Consume the replacement proof with that same intent transaction,
        // then flush its Recovery watermark before beginExecution as usual.
        if(value.dispatchId)this.original.assertAuthenticationUnattempted(actor,value.dispatchId,value.commandInputDigest,false);
        value.revision++;value.state=value.dispatchId?'consumed':'verified';value.proofRef=proofRef;value.evidence=structuredClone(evidence);this.save(value);
      }
      return{challengeId:id,state:value.state,assurance:evidence.assurance,expiresAt:t.expiresAt};
    }).immediate(),this.now);
  }
  assert(actor:IntegrationActor,connection:IntegrationConnectionReference,draft:IntegrationDraft):void{
    if(!integrationNeedsStrongAuthentication(draft.operation))return;
    this.vault.withObservedTime((time,wall)=>{
      const ref=(draft.payload as {strongAuthRef?:unknown}).strongAuthRef;if(typeof ref!=='string')throw new HostError('AUTH_REVOKED');const value=this.record(ref);this.current(value,time,wall);const t=value.target;
      if(value.state==='prepared'||!value.proofRef||!value.evidence||commandInputDigest(draft)!==value.commandInputDigest||draft.operation!==t.operation||draft.operationId!==t.operationId||connection.connectionId!==t.connectionId||integrationDigest(connection)!==value.connectionDigest||actor.scope.tenant!==t.tenantId||actor.scope.actor!==t.actorId||actor.scope.device!==t.deviceId)throw new HostError('AUTH_REVOKED');
      const evidence=this.auth().verifyRecordedIntegrationOperation(value.proofRef,t);if(integrationDigest(evidence)!==integrationDigest(value.evidence))throw new HostError('AUTH_REVOKED');
    },this.now);
  }
  consume(actor:IntegrationActor,c:IntegrationConnectionReference,draft:IntegrationDraft,dispatchId:string):void{
    if(!integrationNeedsStrongAuthentication(draft.operation))return;this.assert(actor,c,draft);identifier(dispatchId);
    const id=(draft.payload as {strongAuthRef:string}).strongAuthRef,value=this.record(id),expected='integration:'+integrationDigest([actor.scope.tenant,actor.scope.actor,c.connectionId,draft.operationId]).slice(7);
    if(dispatchId!==expected||value.dispatchId&&value.dispatchId!==dispatchId)throw new HostError('IDEMPOTENCY_CONFLICT');
    if(value.state==='consumed')return;value.revision++;value.state='consumed';value.dispatchId=dispatchId;this.save(value);
  }
  private wireState(request:IntegrationStrongRequest){
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      const value=this.record(request.strongAuthRef);this.current(value,time,wall);
      const t=value.target,c=this.original.connectionMetadata(t.connectionId),scope=this.dispatch.inspectGrant(t.scopeGrantId).integrationScope;
      if(!scope||value.state!=='consumed'||!value.proofRef||!value.evidence||!value.dispatchId)throw new HostError('AUTH_REVOKED');
      const actor:IntegrationActor={scope:{tenant:t.tenantId,actor:t.actorId,device:t.deviceId,requestId:value.id,observedAt:time,service:false},strongAuthAt:scope.activatedStrongAuthAt,ownerBoundary:{nodeId:t.nodeId,authorityEpoch:t.authorityEpoch,vaultGeneration:t.vaultGeneration,restrictionSequence:t.restrictionSequence},originalScopeGrantId:t.scopeGrantId};
      const intent=this.original.inspect(actor,c.connectionId,t.operationId);
      if(!intent||intent.state==='staged'||intent.key!==value.dispatchId||intent.refs.personalDispatchId!==value.dispatchId)throw new HostError('DELIVERY_UNKNOWN');
      const command=decodeIntegrationCommand(intent.command);
      verifyIntegrationStrongRequest(request,{command,approval:c.approval,instanceKey:createPublicKey(c.approval.publicKey),nativeBootId:c.manifest.bootId},time);
      this.assert(actor,c,command);this.permissions.inspectTarget(actor,c,command);
      if(integrationStrongCommandInputDigest(command)!==value.commandInputDigest)throw new HostError('AUTH_REVOKED');
      const fence=this.identities.delegatedCommitFence(actor);fence.assertCurrent();
      return{value,actor,command,fence};
    }).immediate(),this.now);
  }
  /** The original consumed challenge owns both proof and request receipts.
   * No separate granting store, async SQLite transaction or opaque-ref proof.
   * Unknown delivery repeats the same signed bytes and never extends expiry. */
  async authorizeWire(input:IntegrationStrongRequest,issuer:{kid:string;key:KeyObject;assertCurrent():void},recovery:OriginalMemoryRecoveryAuthority){
    const request=decodeIntegrationStrongRequest(input);issuer.assertCurrent();
    const initial=this.wireState(request),actor=initial.actor;
    await this.identities.assert(actor,false);issuer.assertCurrent();this.wireState(request);
    const checkedAt=this.now();let observation=await recovery.memorySourceHead();issuer.assertCurrent();observation.assertCurrent();
    let response=this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      if(wall<time)throw new HostError('AUTH_REVOKED');issuer.assertCurrent();observation.assertCurrent();
      const {value,command}=this.wireState(request),t=value.target;
      const prior=value.wire?.responses.find(r=>r.request.nativeChallengeId===request.nativeChallengeId);
      if(prior){if(integrationDigest(prior.request)!==integrationDigest(request))throw new HostError('IDEMPOTENCY_CONFLICT');return structuredClone(prior.response);}
      if(value.wire&&request.phase==='admission'||!value.wire&&request.phase==='execution')throw new HostError('DELIVERY_UNKNOWN');
      if((value.wire?.responses.length??0)>=64)throw new HostError('CAPACITY_EXHAUSTED');
      const expiresAt=Math.min(t.expiresAt,request.expiresAt,time+30000,checkedAt+30000);
      if(expiresAt<=time+5000)throw new HostError('AUTH_REVOKED');
      if(!value.wire){
        const binding:IntegrationStrongBinding={connectionId:t.connectionId,connectionEpoch:t.connectionEpoch,tenantId:t.tenantId,actorId:t.actorId,deviceId:t.deviceId,hostId:t.hostId,instanceId:t.instanceId,instanceFingerprint:t.instanceFingerprint,operationId:t.operationId,operation:command.operation as IntegrationStrongOperation,workspaceId:t.workspaceId,objectId:t.nativeObjectId,expectedRevision:t.nativeRevision,commandInputDigest:value.commandInputDigest,commandDigest:integrationDigest(command),payloadDigest:command.payloadDigest,executionGrantRef:command.grantRef,dispatchId:value.dispatchId!,scopeGrantId:t.scopeGrantId,scopeGrantRevision:t.scopeGrantRevision,scopeDigest:value.scopeDigest,ownerLinkDigest:t.ownerLinkDigest,ownerMappingDigest:integrationDigest(request.ownerMapping),authorityEpoch:t.authorityEpoch,vaultGeneration:t.vaultGeneration,restrictionSequence:t.restrictionSequence};
        value.wire={proof:signIntegrationStrongProof({format:'anyvia.integration.strong-proof/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:request.schemaDigest,proofId:value.evidence!.ceremonyId,issuerKid:issuer.kid,issuerChallengeId:value.id,issuerChallengeRevision:t.challengeRevision,assurance:value.evidence!.assurance,credentialId:value.evidence!.credentialId,verifiedAt:value.evidence!.verifiedAt,evidenceDigest:'sha256:'+value.evidence!.evidenceDigest,binding,recovery:{...observation.head},issuedAt:time,expiresAt:Math.min(t.expiresAt,command.deadline)},issuer.key),responses:[]};
      }
      const proof=value.wire.proof,proofDigest=integrationDigest(proof);
      if(proof.issuerKid!==issuer.kid||proof.binding.ownerMappingDigest!==integrationDigest(request.ownerMapping)||request.phase==='execution'&&(request.proofId!==proof.proofId||request.proofDigest!==proofDigest))throw new HostError('AUTH_REVOKED');
      const result=signIntegrationStrongResponse({format:'anyvia.integration.strong-response/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:request.schemaDigest,issuerKid:issuer.kid,nativeChallengeId:request.nativeChallengeId,nativeChallengeNonce:request.nativeChallengeNonce,nativeBootId:request.nativeBootId,requestDigest:integrationDigest(request),connectionId:request.connectionId,connectionEpoch:request.connectionEpoch,operationId:request.operationId,payloadDigest:request.payloadDigest,checkedAt,issuedAt:time,expiresAt,authorized:true,proof,proofDigest,issuerState:{enabled:true,fingerprint:integrationKeyFingerprint(issuer.key),revokedAt:null},consumed:{dispatchId:value.dispatchId!,operationId:t.operationId,payloadDigest:command.payloadDigest},current:{authorityEpoch:t.authorityEpoch,vaultGeneration:t.vaultGeneration,restrictionSequence:t.restrictionSequence,recovery:{...observation.head}}},issuer.key);
      value.wire.responses.push({request:structuredClone(request),response:result});value.revision++;this.save(value);return result;
    }).immediate(),this.now);
    // Saving the response changes original antirollback metadata. Anchor that
    // new revision before release, retaining the frozen response/expiry.
    observation=await recovery.memorySourceHead();issuer.assertCurrent();observation.assertCurrent();
    await this.identities.assert(actor,false);
    const assertCurrent=()=>{
      issuer.assertCurrent();observation.assertCurrent();const state=this.wireState(request);state.fence.assertCurrent();
      const stored=state.value.wire?.responses.find(r=>r.request.nativeChallengeId===request.nativeChallengeId);
      if(!stored||integrationDigest(stored.request)!==integrationDigest(request)||integrationDigest(stored.response)!==integrationDigest(response)||response.expiresAt<=this.now()+5000)throw new HostError('AUTH_REVOKED');
    };
    const revalidate=async()=>{await this.identities.assert(actor,false);assertCurrent();};
    response=structuredClone(response);assertCurrent();return{response,executionIdentity:initial.fence.executionIdentity,assertCurrent,revalidate};
  }
}
