// Explicit synthetic identity port for component tests; this synchronous
// fixture check is not real Owner/Execution authentication or joint proof.
import Database from 'better-sqlite3';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalDataAccess} from '../apps/gateway/src/adapters/sqlite/personal-data-access.js';
import {LocalDataPrincipals} from '../apps/gateway/src/adapters/sqlite/personal-data-principals.js';
import {PersonalIntegrationPermissions} from '../apps/gateway/src/adapters/sqlite/personal-integration-permissions.js';
import {PersonalIntegrationIntents} from '../apps/gateway/src/adapters/sqlite/personal-integration.js';
import {PersonalIntegrationMemoryRegistry} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-registry.js';
import {PersonalIntegrationMemorySources,originalPersonalMemoryNamespace} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-sources.js';
import {integrationDigest,integrationKeyFingerprint,signIntegrationPairingInvite,signIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import {INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import type {IntegrationMemoryReceiverRegistration} from '@anyvia/contracts/integration-memory-lifecycle';
import type {IntegrationActor,IntegrationConnectionReference} from '../apps/gateway/src/modules/personal/ports/integration.js';
import type {PersonalIntegrationScope} from '../apps/gateway/src/modules/shared/personal-integration-scope.js';
import type {OriginalIntegrationMemoryDirectory} from '../apps/gateway/src/modules/personal/ports/integration-memory.js';

const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
/** Real original SQLite/Vault/Dispatch/DataAccess/receiver registry. The
 * identity port, Native receipt and public keys are synthetic component facts;
 * there is no real passkey, Native process, provider call or engine evidence. */
export async function memorySourceFixture(options?:{connectionId?:string;withoutConnectionRegistrationForMigration?:boolean;nativeOpaqueId?:string}){
  let time=Date.now(),beforeAssert=async()=>{};const now=()=>time,db=new Database(':memory:'),vault=new PersonalVault(db,now);await vault.initialize('PUBLIC memory source fixture');
  const boundary=()=>{const s=vault.status();return{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
  const actor:IntegrationActor={scope:{tenant:'PUBLIC-tenant',actor:'PUBLIC-actor',device:'PUBLIC-device',requestId:'PUBLIC-request',observedAt:time,service:false},strongAuthAt:time,ownerBoundary:boundary()};
  const gateway=generateKeyPairSync('ed25519'),hostKey=generateKeyPairSync('ed25519'),native=generateKeyPairSync('ed25519'),pem=(key:typeof native.publicKey)=>key.export({format:'pem',type:'spki'}).toString();
  const receivers=[structuredClone(f.memoryLifecycle.hostReceiver),structuredClone(f.memoryLifecycle.modelReceiver)] as IntegrationMemoryReceiverRegistration[];
  for(const receiver of receivers){receiver.expiresAt=time+3600000;if(receiver.subject.kind!=='native')throw Error('PUBLIC native fixture');receiver.subject.instanceFingerprint=integrationKeyFingerprint(native.publicKey);}
  const host=receivers[0]!,model=receivers[1]!;if(host.subject.kind!=='native'||host.binding.kind!=='native_host'||model.binding.kind!=='native_model')throw Error('PUBLIC host/model fixture');
  if(options?.nativeOpaqueId){for(const receiver of receivers){if(receiver.subject.kind!=='native')throw Error('PUBLIC native fixture');receiver.subject.instanceId=options.nativeOpaqueId;}host.binding.octodeskInstanceId=options.nativeOpaqueId;model.registeredRecipientId=options.nativeOpaqueId;}
  if(options?.connectionId)host.binding.connectionId=options.connectionId;
  const namespace=originalPersonalMemoryNamespace(boundary().nodeId,'unified'),workspace=host.subject.workspace;
  const actors={assertCurrent:()=>{},assert:async(current:IntegrationActor,strong:boolean)=>{await beforeAssert();if(current.scope.actor!==actor.scope.actor||strong&&current.strongAuthAt!==actor.strongAuthAt)throw Error('PUBLIC fixture identity mismatch');}};
  const dispatch=new PersonalDispatch(db,vault,now),permissions=new PersonalIntegrationPermissions(vault,dispatch,actors,new Map([['PUBLIC-gateway-key',gateway.publicKey]]),{grant:()=>{throw Error('PUBLIC source-only fixture never executes');}},now);
  const scope:PersonalIntegrationScope={format:'anyvia.personal.integration-scope/1',tenantId:actor.scope.tenant,actorId:actor.scope.actor,deviceId:actor.scope.device!,deviceGeneration:'1',hostId:host.binding.hostId,hostPublicKey:pem(hostKey.publicKey),hostFingerprint:integrationKeyFingerprint(hostKey.publicKey),instanceId:host.subject.instanceId,instancePublicKey:pem(native.publicKey),instanceFingerprint:integrationKeyFingerprint(native.publicKey),connectionId:host.binding.connectionId,connectionEpoch:host.binding.connectionEpoch,authorityEpoch:'1',personalSpaceId:'unified',executionSpaceId:'default',operations:['memory.resolveRecipients'],workspaces:[workspace],namespaces:[namespace],receivers:[model.binding.target.modelId],purposes:host.purposes,expected:boundary(),activatedStrongAuthAt:time,independentWorkExpiresAt:time+3600000};
  host.binding.hostPublicKeyFingerprint=scope.hostFingerprint;host.binding.deviceId=scope.deviceId;
  const grant=await permissions.createScope(actor,scope,{maxCalls:100,maxCostMicros:100});
  const invite=signIntegrationPairingInvite({format:'anyvia.integration.pairing/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:f.schemaDigest,fixturesDigest:f.capabilities.fixturesDigest,inviteId:'PUBLIC-invite',connectionId:scope.connectionId,connectionEpoch:scope.connectionEpoch,tenantId:scope.tenantId,actorId:scope.actorId,deviceId:scope.deviceId,hostId:scope.hostId,hostPublicKey:scope.hostPublicKey,hostFingerprint:scope.hostFingerprint,gatewayIssuers:[{kid:'PUBLIC-gateway-key',publicKey:pem(gateway.publicKey),fingerprint:integrationKeyFingerprint(gateway.publicKey)}],grantRef:grant.id,authorityEpoch:scope.authorityEpoch,octodeskInstanceId:scope.instanceId,instanceFingerprint:scope.instanceFingerprint,workspaces:[workspace],namespaces:[namespace],operations:scope.operations,receivers:scope.receivers,purposes:scope.purposes,maxGrantExpiresAt:grant.expiresAt,expiresAt:time+60000,nonce:'PUBLIC-single-use-invite',strongAuthRef:actor.scope.requestId},gateway.privateKey,hostKey.privateKey);
  const approval=signIntegrationPairingApproval({format:'anyvia.integration.pairing-approval/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:f.schemaDigest,fixturesDigest:f.capabilities.fixturesDigest,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:scope.connectionId,connectionEpoch:scope.connectionEpoch,tenantId:scope.tenantId,actorId:scope.actorId,deviceId:scope.deviceId,hostId:scope.hostId,octodeskInstanceId:scope.instanceId,instanceFingerprint:scope.instanceFingerprint,hostFingerprint:scope.hostFingerprint,credentialId:scope.connectionId,publicKey:pem(native.publicKey),grantRef:grant.id,grantExpiresAt:grant.expiresAt,approvedAt:time,operations:scope.operations,workspaces:[workspace],namespaces:[namespace],receivers:scope.receivers,purposes:scope.purposes},native.privateKey);
  const connection:IntegrationConnectionReference={connectionId:scope.connectionId,connectionEpoch:scope.connectionEpoch,tenantId:scope.tenantId,actorId:scope.actorId,deviceId:scope.deviceId,hostId:scope.hostId,instanceId:scope.instanceId,authorityEpoch:scope.authorityEpoch,personalSpaceId:scope.personalSpaceId,approval,manifest:{...f.capabilities,instanceId:scope.instanceId,instanceFingerprint:scope.instanceFingerprint,workspaces:[workspace]},execution:{nodeId:scope.hostId,instanceId:scope.instanceId,checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',spaceId:'default'},state:'active',originalScopeRef:grant.id};
  // Migration-only Memory fixtures use the synthetic directory below without
  // creating a future Source11 connection anchor in an alleged older database.
  if(!options?.withoutConnectionRegistrationForMigration)new PersonalIntegrationIntents(db,vault,dispatch,permissions,now).register(actor,connection,invite);
  const directory:OriginalIntegrationMemoryDirectory={connection:()=>structuredClone(connection),recipients:async(_actor,id,operationId)=>{if(id!==connection.connectionId)throw Error('PUBLIC connection mismatch');return{operationId,receivedAt:time,receiptDigest:integrationDigest([operationId,receivers]),connection:structuredClone(connection),receivers:structuredClone(receivers)};}};
  const registry=new PersonalIntegrationMemoryRegistry(db,vault,dispatch,actors,directory,now);
  const approve=async(receiver:IntegrationMemoryReceiverRegistration,expectedRevision=0)=>registry.approve(actor,{connectionId:scope.connectionId,operationId:'PUBLIC-original-directory',registeredRecipientId:receiver.registeredRecipientId,expectedRevision});
  const registered=[await approve(host),await approve(model)],data=new PersonalDataAccess(db,vault,new LocalDataPrincipals(vault));data.attachIntegrationPrincipals(registry);
  const caseRecord=new PersonalCases(db,vault).create({clientId:randomUUID(),spaceId:'unified',rawStatement:'PUBLIC deterministic Memory source component',expectations:[],hardConstraints:[]},'owner',boundary());
  const ancestor=vault.saveRecord({spaceId:'unified',caseId:caseRecord.id,kind:'fact',semanticKey:'PUBLIC source ancestor',text:'PUBLIC original ancestor body',purposes:host.purposes,validUntil:null,source:{namespace:'PUBLIC original provenance',eventId:randomUUID(),revision:1,actor:'owner',derivedFrom:[]}});
  const records=[0,1].map(index=>{const record=vault.saveRecord({spaceId:'unified',caseId:caseRecord.id,kind:'fact',semanticKey:'PUBLIC source '+index,text:'PUBLIC original source body '+index,purposes:host.purposes,validUntil:null,source:{namespace:'PUBLIC original provenance',eventId:randomUUID(),revision:1,actor:'owner',derivedFrom:[ancestor.id]}});return vault.confirmRecord('unified',record.id,record.revision);});
  const base={spaceId:'unified',caseId:caseRecord.id,processingPurpose:host.purposes[0]!,recordRevisions:Object.fromEntries(records.map(record=>[record.id,record.revision])),fields:['text' as const],expiresAt:time+600000,maxUses:100,maxBytes:1000000};
  const processor=data.create({...base,clientId:randomUUID(),kind:'processor_read',principalId:'anyvia.local.compiler'},boundary());
  const makeContexts=(index:0|1)=>{
    const use=index===0?'host_transfer' as const:'model_send' as const,r=data.create({...base,clientId:randomUUID(),kind:'recipient_disclosure',principalId:registered[index]!.id,integrationUse:use},boundary());
    const contexts=records.map(record=>data.compile({clientId:randomUUID(),spaceId:'unified',caseId:caseRecord.id,processorGrantId:processor.id,disclosureGrantId:r.id,recipientId:registered[index]!.id,processingPurpose:base.processingPurpose,recordRevisions:{[record.id]:record.revision},fields:base.fields,expiresAt:time+300000,maxBytes:10000,integrationUse:use},boundary()));
    return{grant:r,contexts};
  };
  const hostContexts=makeContexts(0),modelContexts=makeContexts(1),sources=new PersonalIntegrationMemorySources(db,vault,data,dispatch,registry,actors,now);
  const input={operationId:'PUBLIC-original-source-prepare',spaceId:'unified',hostPrincipalId:registered[0]!.id,modelPrincipalId:registered[1]!.id,entries:records.map((record,index)=>({recordId:record.id,hostContextId:hostContexts.contexts[index]!.id,modelContextId:modelContexts.contexts[index]!.id}))};
  const request=(handle:string,index:0|1=1)=>({sourceAccessRef:handle,connectionId:connection.connectionId,nativeInstanceId:connection.instanceId,registeredRecipientId:receivers[index]!.registeredRecipientId,recipientRevision:receivers[index]!.revision,configurationEpoch:receivers[index]!.configurationEpoch,use:index===0?'host_transfer' as const:'model_send' as const,purpose:base.processingPurpose});
  return{db,vault,data,dispatch,registry,directory,actors,now,actor,boundary,namespace,connection,receivers,registered,records,ancestor,processor,sources,input,request,hostContexts,modelContexts,makeContexts,approve,advance:(ms:number)=>{time+=ms;},beforeAssert:(hook:()=>Promise<void>)=>{beforeAssert=hook;},close:()=>{vault.dispose();db.close();}};
}
