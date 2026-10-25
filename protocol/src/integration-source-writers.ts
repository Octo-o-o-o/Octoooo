import {createHash,sign,verify,type KeyObject} from 'node:crypto';
import {canonicalHost,HostError,identifier} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import {INTEGRATION_CONTRACT_VERSION} from './integration-domain.js';
import {integrationCurrentSchemaDigest} from './integration-history-runtime.js';
import {integrationDigest,integrationKeyFingerprint,integrationOpaqueToken} from './integration-canonical.js';
import type {IntegrationMemoryNativeEntity} from './integration-memory-boundary-types.js';
import type {IntegrationMemoryReceiverRegistration,IntegrationMemorySourceStatusObservation} from './integration-memory-types.js';
import type {IntegrationMemoryActualController} from './integration-memory-controller-types.js';
import type {IntegrationNativeWriterAdmission} from './integration-source-writers-types.js';
import type {IntegrationWriterSignature,IntegrationNativeExportIntent,IntegrationNativeExportPrepared,IntegrationNativeExportBodyReceipt,IntegrationNativeExportFinalObservation,IntegrationNativeArtifactProductionIntent,IntegrationNativeArtifactProductionCommitment,IntegrationNativeMessagePersistenceIntent,IntegrationNativeMessagePersistenceCommitment,IntegrationSourceWriterController} from './integration-source-writers-types.js';
export type * from './integration-source-writers-types.js';
function reject():never{throw new HostError('AUTH_REVOKED');}
const same=(a:unknown,b:unknown)=>integrationDigest(a)===integrationDigest(b);
function decode<T>(name:string,input:unknown):T{
 if(Buffer.byteLength(canonicalHost(input))>1048576||!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/'+name)(input))throw new HostError('INVALID_REQUEST');return input as T;
}
export const decodeIntegrationResultExportIntent=(v:unknown)=>decode<IntegrationNativeExportIntent>('result-export-intent',v);
export const decodeIntegrationResultExportPrepared=(v:unknown)=>decode<IntegrationNativeExportPrepared>('result-export-prepared',v);
export const decodeIntegrationResultExportBodyReceipt=(v:unknown)=>decode<IntegrationNativeExportBodyReceipt>('result-export-body-receipt',v);
export const decodeIntegrationResultExportFinalObservation=(v:unknown)=>decode<IntegrationNativeExportFinalObservation>('result-export-final-observation',v);
export const decodeIntegrationArtifactProductionIntent=(v:unknown)=>decode<IntegrationNativeArtifactProductionIntent>('artifact-production-intent',v);
export const decodeIntegrationArtifactProductionCommitment=(v:unknown)=>decode<IntegrationNativeArtifactProductionCommitment>('artifact-production-commitment',v);
export const decodeIntegrationMessagePersistenceIntent=(v:unknown)=>decode<IntegrationNativeMessagePersistenceIntent>('message-persistence-intent',v);
export const decodeIntegrationMessagePersistenceCommitment=(v:unknown)=>decode<IntegrationNativeMessagePersistenceCommitment>('message-persistence-commitment',v);
export const decodeIntegrationSourceWriterController=(v:unknown)=>decode<IntegrationSourceWriterController>('source-writer-controller',v);
export const decodeIntegrationSourceWriterAdmission=(v:unknown)=>decode<IntegrationNativeWriterAdmission>('source-writer-admission',v);
export function isIntegrationSourceWriter(c:IntegrationMemoryActualController):c is IntegrationSourceWriterController{return ['anyvia_result_export','native_artifact_production','native_message_persistence'].includes(c.kind);}
export function assertIntegrationA2AResource(resource:string):void{
 let u:URL;try{u=new URL(resource);}catch{return reject();}
 if(u.href!==resource||u.username||u.password||u.search||u.hash||u.pathname!=='/v3/a2a'||!(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))reject();
}
/** Shape and immutable correlation. Real Original lifecycle evidence must
 * establish not_created; this function cannot infer it from a missing Run. */
export function assertIntegrationSourceWriterController(input:IntegrationMemoryActualController,entity?:IntegrationMemoryNativeEntity):void{
 if(!isIntegrationSourceWriter(input)){if(entity&&['result_export','artifact_production','message_persistence'].includes(entity.kind))reject();return;}
 const c=decodeIntegrationSourceWriterController(input),p=c.parent,b=p.commandBinding;
 if(entity&&(entity.kind!==c.root.kind||entity.id!==c.root.id||entity.revision!==c.root.revision)||c.lease!==null||b.workspaceId!==c.workspace.id||p.operationId!==b.operationId||p.grantRef!==b.grantRef||p.authorityEpoch!==b.authorityEpoch)reject();
 for(const id of [c.root.id,p.effectId,p.origin.id,p.operationId,p.grantRef,b.connectionId,b.tenantId,b.actorId,b.deviceId,b.hostId])identifier(id);
 integrationOpaqueToken(b.octodeskInstanceId);
 integrationOpaqueToken(c.workspace.id);
 if(c.kind==='anyvia_result_export'){
  const intent=c.intent;assertIntegrationA2AResource(intent.request.resource);
  if(c.root.id!==intent.exportOperationId||c.root.method!==b.operation||c.exportRevision!==c.root.revision||intent.exportOperationId===p.operationId||intent.originalBusinessOperationId===p.operationId||intent.exportOperationId===intent.originalBusinessOperationId)reject();
  for(const id of [intent.exportOperationId,intent.originalBusinessOperationId,intent.writerId,intent.a2aTaskId])identifier(id);
 }else{
  const i=c.intent;
  if(i.maximumBytes==='0'||BigInt(i.maximumBytes)>10485760n||i.originalDispatchDigest!==p.commandDigest||i.producerOperationId!==p.operationId)reject();
  if(c.kind==='native_artifact_production'){
   const v=c.intent;if(c.root.id!==v.productionOperationId||v.producerWorkspaceId!==c.workspace.id||v.producerAgentId!==c.workspace.agentId||v.producerModelId!==c.workspace.modelId)reject();
   for(const id of [v.producerTaskId,v.producerExecutionId,v.producerRunId,v.producerConversationId,v.artifactId,v.artifactReservationId])integrationOpaqueToken(id);
  }else{
   const v=c.intent;if(c.root.id!==v.persistenceOperationId)reject();
   for(const id of [v.producerTaskId,v.producerExecutionId,v.conversationId,v.messageId,v.messageReservationId])integrationOpaqueToken(id);
   if(v.producerRunState==='existing')integrationOpaqueToken(v.producerRunId);
  }
 }
}
/** Distinct receiving purposes cannot be relabelled as model_send/capture. */
export function assertIntegrationSourceWriterReceiver(c:IntegrationSourceWriterController,receiver:IntegrationMemoryReceiverRegistration,use:string):void{
 const binding=receiver.binding,p=c.parent.commandBinding;
 if(receiver.subject.kind!=='native'||!same(receiver.subject.workspace,c.workspace)||receiver.subject.instanceId!==p.octodeskInstanceId)reject();
 if(c.kind==='anyvia_result_export'){
  const i=c.intent,r=i.receiver;
  if(use!=='result_export'||binding.kind!=='external_a2a_client'||r.id!==receiver.registeredRecipientId||r.revision!==receiver.revision||r.configurationEpoch!==receiver.configurationEpoch||r.bindingDigest!==integrationDigest(receiver)||binding.connectionId!==p.connectionId||binding.connectionEpoch!==p.connectionEpoch||binding.resource!==i.request.resource||binding.dpopJkt!==i.request.dpopJkt||binding.credentialEpoch!==i.request.credentialEpoch)reject();
 }else{
  if(c.kind==='native_artifact_production'?(use!=='artifact_produce'||binding.kind!=='native_artifact_store'):(use!=='message_persist'||binding.kind!=='native_conversation_store'))reject();
  if(binding.kind!=='native_artifact_store'&&binding.kind!=='native_conversation_store')reject();
  if(binding.instanceId!==p.octodeskInstanceId||binding.instanceFingerprint!==receiver.subject.instanceFingerprint||binding.workspaceIdentityDigest!==integrationDigest(c.workspace)||c.intent.receiverBindingDigest!==integrationDigest(receiver))reject();
 }
}
type SignedWriter=IntegrationNativeExportPrepared|IntegrationNativeExportBodyReceipt|IntegrationNativeExportFinalObservation|IntegrationNativeArtifactProductionCommitment|IntegrationNativeMessagePersistenceCommitment|IntegrationNativeWriterAdmission;
const names:Record<SignedWriter['format'],string>={'anyvia.integration.result-export-prepared/1':'result-export-prepared','anyvia.integration.result-export-body-receipt/1':'result-export-body-receipt','anyvia.integration.result-export-final-observation/1':'result-export-final-observation','anyvia.integration.artifact-production-commitment/1':'artifact-production-commitment','anyvia.integration.message-persistence-commitment/1':'message-persistence-commitment','anyvia.integration.source-writer-admission/1':'source-writer-admission'};
export function signIntegrationSourceWriter<T extends SignedWriter>(input:Omit<T,'signature'>,key:KeyObject):T{
 if(key.type!=='private'||key.asymmetricKeyType!=='ed25519')reject();const value=structuredClone(input);
 return decode<T>(names[value.format],{...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
export type IntegrationWriterExpected=Pick<IntegrationWriterSignature,'instanceId'|'instanceFingerprint'|'connectionId'|'connectionEpoch'>;
export function verifyIntegrationSourceWriter<T extends SignedWriter>(input:T,expected:IntegrationWriterExpected,key:KeyObject):T{
 if(!input||!Object.hasOwn(names,input.format))reject();const value=decode<T>(names[input.format],input);
 if(value.contractVersion!==INTEGRATION_CONTRACT_VERSION||value.schemaDigest!==integrationCurrentSchemaDigest()||key.type!=='public'||key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==expected.instanceFingerprint)reject();
 for(const field of ['instanceId','instanceFingerprint','connectionId','connectionEpoch']as const)if(value[field]!==expected[field])reject();
 const {signature,...unsigned}=value;if(!verify(null,Buffer.from(canonicalHost(unsigned)),key,Buffer.from(signature,'base64url')))reject();return structuredClone(value);
}
export type IntegrationExportExpected=IntegrationWriterExpected&{intent:IntegrationNativeExportIntent;originalPrepareParentDigest:string};
export const integrationResultExportBoundaryDigest=(p:Pick<IntegrationNativeExportPrepared,'intent'|'exportRevision'|'originalPrepareParentDigest'|'versionVectorDigest'|'selectionDigest'>)=>integrationDigest({intent:p.intent,exportRevision:p.exportRevision,originalPrepareParentDigest:p.originalPrepareParentDigest,versionVectorDigest:p.versionVectorDigest,selectionDigest:p.selectionDigest});
function preparedBinding(p:IntegrationNativeExportPrepared,expected:IntegrationExportExpected){
 if(!same(p.intent,expected.intent)||p.originalPrepareParentDigest!==expected.originalPrepareParentDigest||p.preparedBoundaryDigest!==integrationResultExportBoundaryDigest(p)||p.versionVectorDigest!==integrationDigest(p.versionVector))reject();
}
export function verifyIntegrationResultExportPrepared(input:IntegrationNativeExportPrepared,expected:IntegrationExportExpected,key:KeyObject,now:number):IntegrationNativeExportPrepared{
 const p=verifyIntegrationSourceWriter(input,expected,key);preparedBinding(p,expected);if(p.format!=='anyvia.integration.result-export-prepared/1'||!Number.isSafeInteger(now)||p.preparedAt>now+5000||p.preparedAt>=p.intent.expiresAt||p.intent.expiresAt<=now+5000)reject();
 const keys=new Set<string>();for(const v of p.versionVector){const k=integrationDigest([v.kind,v.id]);if(keys.has(k))reject();keys.add(k);integrationOpaqueToken(v.id);
  if(['task_context_body','message_context_body','conversation_body'].includes(v.kind)?v.revisionBasis!=='context_body_version':['paged_snapshot','immutable_export_snapshot'].includes(v.kind)?v.revisionBasis!=='immutable_snapshot':!['original_row_revision','original_row_version'].includes(v.revisionBasis))reject();
 }
 return p;
}
export function verifyIntegrationResultExportBody(input:IntegrationNativeExportBodyReceipt,prepared:IntegrationNativeExportPrepared,dataBase64:string,expected:IntegrationExportExpected,key:KeyObject):IntegrationNativeExportBodyReceipt{
 const r=verifyIntegrationSourceWriter(input,expected,key),p=verifyIntegrationSourceWriter(prepared,expected,key),i=p.intent;
 preparedBinding(p,expected);
 if(r.format!=='anyvia.integration.result-export-body-receipt/1'||r.exportOperationId!==i.exportOperationId||r.exportRevision!==p.exportRevision||r.preparedBoundaryDigest!==p.preparedBoundaryDigest||r.writerId!==i.writerId||r.receiverBindingDigest!==i.receiver.bindingDigest||r.requestCommitmentDigest!==integrationDigest(i.request)||r.versionVectorDigest!==p.versionVectorDigest||r.committedAt<p.preparedAt||r.committedAt>=i.expiresAt||BigInt(r.bytes)>524288n)reject();
 const body=Buffer.from(dataBase64,'base64');if(body.toString('base64')!==dataBase64||String(body.length)!==r.bytes||'sha256:'+createHash('sha256').update(body).digest('hex')!==r.resultDigest)reject();return r;
}
/** Fresh nonce-bound observation only. The caller still checks live Original
 * credential/Source state synchronously after its last await at socket write. */
export function verifyIntegrationResultExportFinal(input:IntegrationNativeExportFinalObservation,prepared:IntegrationNativeExportPrepared,receipt:IntegrationNativeExportBodyReceipt,challenge:string,observation:IntegrationMemorySourceStatusObservation,expected:IntegrationExportExpected,key:KeyObject):IntegrationNativeExportFinalObservation{
 const v=verifyIntegrationSourceWriter(input,expected,key),p=verifyIntegrationSourceWriter(prepared,expected,key),r=verifyIntegrationSourceWriter(receipt,expected,key),i=p.intent;
 preparedBinding(p,expected);
 if(r.exportOperationId!==i.exportOperationId||r.exportRevision!==p.exportRevision||r.preparedBoundaryDigest!==p.preparedBoundaryDigest||r.writerId!==i.writerId||r.receiverBindingDigest!==i.receiver.bindingDigest||r.requestCommitmentDigest!==integrationDigest(i.request)||r.versionVectorDigest!==p.versionVectorDigest||r.committedAt<p.preparedAt||r.committedAt>=i.expiresAt)reject();
 if(!observation||!Number.isSafeInteger(observation.requestStartedAt)||observation.requestStartedAt<0||!Number.isSafeInteger(observation.responseReceivedAt)||observation.responseReceivedAt<observation.requestStartedAt||!Number.isFinite(observation.monotonicElapsedMs)||observation.monotonicElapsedMs<0)reject();
 const elapsed=Math.max(observation.responseReceivedAt-observation.requestStartedAt,observation.monotonicElapsedMs);
 if(v.format!=='anyvia.integration.result-export-final-observation/1'||v.challenge!==challenge||v.exportOperationId!==i.exportOperationId||v.exportRevision!==p.exportRevision||v.receiptDigest!==integrationDigest(r)||v.resultDigest!==r.resultDigest||v.writerId!==i.writerId||v.requestCommitmentDigest!==integrationDigest(i.request)||v.receiverBindingDigest!==i.receiver.bindingDigest||v.currentVersionVectorDigest!==p.versionVectorDigest||v.currentClosedSnapshotDigest!==p.closedSnapshotDigest||v.observedAt<observation.requestStartedAt-5000||v.observedAt>observation.responseReceivedAt+5000||v.expiresAt<=observation.responseReceivedAt+5000||v.expiresAt>i.expiresAt||v.expiresAt<=v.observedAt||v.expiresAt-v.observedAt>30000||elapsed>=v.expiresAt-v.observedAt)reject();return v;
}
/** Historical commitment verification; this never authorizes a new write or
 * reread. bytes must be the actual already-admitted producer observation. */
export function verifyIntegrationNativeWriterCommitment(input:IntegrationNativeArtifactProductionCommitment|IntegrationNativeMessagePersistenceCommitment,intent:IntegrationNativeArtifactProductionIntent|IntegrationNativeMessagePersistenceIntent,admission:IntegrationNativeWriterAdmission,bytes:Uint8Array,expected:IntegrationWriterExpected,key:KeyObject){
 const c=verifyIntegrationSourceWriter(input,expected,key),a=verifyIntegrationSourceWriter(admission,expected,key);
 const artifact='productionOperationId' in intent,operationId=artifact?intent.productionOperationId:intent.persistenceOperationId;
 if(a.kind!==(artifact?'artifact_production':'message_persistence')||a.operationId!==operationId||a.intentDigest!==integrationDigest(intent)||a.expiresAt>intent.expiresAt||a.admittedAt>=a.expiresAt||c.intentDigest!==a.intentDigest||c.closedSnapshotDigest!==a.closedSnapshotDigest||c.acceptedSourceUsesDigest!==a.acceptedSourceUsesDigest||c.committedAt<a.admittedAt||c.committedAt>=a.expiresAt||c.bytes!==String(bytes.byteLength)||BigInt(c.bytes)>BigInt(intent.maximumBytes)||BigInt(intent.maximumBytes)>10485760n||c.digest!=='sha256:'+createHash('sha256').update(bytes).digest('hex'))reject();
 if(c.format==='anyvia.integration.artifact-production-commitment/1'){
  if(!artifact||c.productionOperationId!==intent.productionOperationId||c.artifactId!==intent.artifactId||c.artifactReservationId!==intent.artifactReservationId||c.artifactReservationRevision!==intent.artifactReservationRevision||c.producerRunId!==intent.producerRunId)reject();
 }else{
  if(artifact||c.persistenceOperationId!==intent.persistenceOperationId||c.messageId!==intent.messageId||BigInt(c.conversationRevision)<BigInt(intent.conversationRevision)||BigInt(c.conversationBodyRevision)<=BigInt(intent.conversationBodyRevision))reject();
 }
 return c;
}
