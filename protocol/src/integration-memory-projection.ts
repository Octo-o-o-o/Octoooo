import {assertIntegrationSourceWriterController,isIntegrationSourceWriter} from './integration-source-writers.js';
import type {IntegrationMemoryActualController} from './integration-memory-controller-types.js';
import{canonicalHost,HostError,identifier}from'./host.js';
import{integrationOpaqueToken,integrationDigest}from'./integration-canonical.js';
import type{MemoryNamespace,MemoryRecordRef}from'./integration-domain.js';
import type{IntegrationMemoryNativeSource,IntegrationMemorySourceStatusObservation}from'./integration-memory-source.js';
import type{IntegrationMemoryNativeEntity,IntegrationMemoryStatusTransport}from'./integration-memory-boundary-types.js';
import{schemaValidatorFor}from'./schema-runtime.js';
export type{IntegrationMemoryStatusTransport}from'./integration-memory-boundary-types.js';

/** Shared projections and strict correlation. Native must read and persist
 * the real complete graph; a caller list/signature/hash cannot establish
 * original database completeness. */
export type {IntegrationMemoryOriginalCommandParent} from './integration-memory-boundary-types.js';
export type {IntegrationMemoryActualController,IntegrationMemoryArtifactController} from './integration-memory-controller-types.js';
/** A real operator-imported source registration owns this route. Recovery
 * namespace authority IDs and current request JSON cannot register one. */
export interface IntegrationMemoryProjectionRoute {
  sourceAuthorityId:string;sourceRegistrationId:string;sourceRegistrationRevision:string;
  transport:{connectionId:string;connectionEpoch:string};
}
export interface IntegrationMemoryForeignEdge {
  nativeSource:IntegrationMemoryNativeSource;route:IntegrationMemoryProjectionRoute;
  sourceAccessRef:string;packetId:string;deliveryId:string;originalSource:MemoryRecordRef;
}
export type IntegrationMemoryClosedEdge=
  {kind:'native_owned';nativeSource:IntegrationMemoryNativeSource;namespace:MemoryNamespace}|
  ({kind:'source_authority'}&IntegrationMemoryForeignEdge);
/** Native-internal, never sent wholesale to a source authority. snapshotId and
 * commitmentNonce come from the same original durable use-boundary journal.
 * Nonce stays private, preventing a digest oracle for another source's graph.
 * Unknown/accepted operations retain this snapshot instead of choosing new IDs. */
export interface IntegrationMemoryClosedSnapshot {
  format:'anyvia.integration.memory-closed-snapshot/1';snapshotId:string;commitmentNonce:string;useBoundaryDigest:string;
  useOperationId:string;nativeEntity:IntegrationMemoryNativeEntity;controller:IntegrationMemoryActualController;
  edges:IntegrationMemoryClosedEdge[];
}
export interface IntegrationMemoryAuthorityProjection {
  format:'anyvia.integration.memory-authority-projection/1';snapshotId:string;closedSnapshotDigest:string;useBoundaryDigest:string;
  useOperationId:string;nativeEntity:IntegrationMemoryNativeEntity;controller:IntegrationMemoryActualController;
  route:IntegrationMemoryProjectionRoute;
  /** Complete ordered edges for this exact registration/transport only. No
   * total graph count, global positions, other routes or locally owned refs. */
  dependencies:Array<Omit<IntegrationMemoryForeignEdge,'route'>>;
}
/** An accepting Native/cloud caller owns this local observation. A relay ACK
 * is not the receiving caller's status nonce exchange or used/stop evidence. */
export interface IntegrationMemoryStatusRelayObservation {
  transport:IntegrationMemoryStatusTransport;observation:IntegrationMemorySourceStatusObservation;
  originalProofDigest:string;originalUseRequestDigest:string;
}

function reject():never{throw new HostError('AUTH_REVOKED');}
const digest=/^sha256:[a-f0-9]{64}$/;
const revision=/^[1-9][0-9]{0,18}$/;
function routeKey(route:IntegrationMemoryProjectionRoute):string{
  for(const value of [route.sourceAuthorityId,route.sourceRegistrationId,route.transport.connectionId])identifier(value);
  if(!revision.test(route.sourceRegistrationRevision)||!revision.test(route.transport.connectionEpoch))reject();return integrationDigest(route);
}
function checkedSnapshot(input:IntegrationMemoryClosedSnapshot):IntegrationMemoryClosedSnapshot{
  const value=structuredClone(input);canonicalHost(value);
  if(!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/memory-closed-snapshot')(value))reject();
  if(value.format!=='anyvia.integration.memory-closed-snapshot/1'||!digest.test(value.useBoundaryDigest)||! /^[A-Za-z0-9_-]{43}$/.test(value.commitmentNonce)||!Array.isArray(value.edges)||value.edges.length<1||value.edges.length>1024||new Set(value.edges.map(e=>e.nativeSource.sourceId)).size!==value.edges.length)reject();
  for(const id of [value.snapshotId,value.useOperationId,value.nativeEntity.id])identifier(id);
  if(value.controller.kind==='anyvia_operation'||value.controller.kind==='anyvia_memory_operation'||value.controller.kind==='anyvia_artifact_operation'||isIntegrationSourceWriter(value.controller)){
    const p=value.controller.parent,b=p.commandBinding;
    if(p.origin.kind!=='personal_dispatch'||p.operationId!==b.operationId||p.grantRef!==b.grantRef||p.authorityEpoch!==b.authorityEpoch||![p.commandDigest,p.bindingDigest,b.schemaDigest,b.payloadDigest].every(v=>digest.test(v)))reject();
    if(value.controller.kind==='anyvia_memory_operation'?(b.workspaceId!==null||value.controller.root.id!==p.operationId||value.controller.root.method!==b.operation||!b.operation.startsWith('memory.')||b.octodeskInstanceId!==value.controller.subject.instanceId):(b.workspaceId!==value.controller.workspace.id))reject();
    for(const id of [p.effectId,p.origin.id,b.operationId,b.connectionId,b.tenantId,b.actorId,b.deviceId,b.hostId,b.grantRef])identifier(id);
    integrationOpaqueToken(b.octodeskInstanceId);
    if(b.workspaceId!==null)integrationOpaqueToken(b.workspaceId);
  }
  if(value.nativeEntity.kind==='memory_operation'&&(value.controller.kind!=='anyvia_memory_operation'&&value.controller.kind!=='native_memory_operation'||value.nativeEntity.id!==value.controller.root.id||value.nativeEntity.revision!==value.controller.root.revision))reject();
  assertIntegrationArtifactController(value.controller,value.nativeEntity);
  assertIntegrationSourceWriterController(value.controller,value.nativeEntity);
  for(const edge of value.edges){
    identifier(edge.nativeSource.sourceId);if(!digest.test(edge.nativeSource.edgeDigest))reject();
    if(edge.kind==='native_owned'){if(edge.namespace.ownerSystem!=='octodesk')reject();continue;}
    if(edge.kind!=='source_authority'||edge.originalSource.ownerSystem!=='anyvia'||edge.originalSource.namespace.ownerSystem!=='anyvia')reject();
    routeKey(edge.route);for(const id of [edge.sourceAccessRef,edge.packetId,edge.deliveryId])identifier(id);
  }
  return value;
}
/** Shape/correlation only. Original DB, current permission, complete lineage,
 * receiver registration, fresh status and final writer remain mandatory. */
export function assertIntegrationArtifactController(c:IntegrationMemoryActualController,entity?:IntegrationMemoryNativeEntity):void{
 if(c.kind!=='anyvia_artifact_operation'){if(entity?.kind==='artifact_operation')reject();return;}
 const p=c.parent,b=p.commandBinding;
 if(c.lease!==null||c.root.kind!=='artifact_operation'||!['artifacts.manifest','artifacts.read','artifacts.patch'].includes(c.root.method)||c.root.id!==p.operationId||c.root.method!==b.operation||b.workspaceId!==c.workspace.id||!revision.test(c.root.revision)||!revision.test(c.artifact.revision)||!digest.test(c.artifact.digest))reject();
 for(const v of [c.artifact.artifactId,c.artifact.producerRunId])integrationOpaqueToken(v);
 if(c.observation==='original_dispatch'?c.resultDigest!==null:c.observation!=='completed_receipt_read'||!digest.test(c.resultDigest))reject();
 if(entity&&(entity.kind!=='artifact_operation'||entity.id!==c.root.id||entity.revision!==c.root.revision))reject();
}
function project(snapshot:IntegrationMemoryClosedSnapshot,route:IntegrationMemoryProjectionRoute):IntegrationMemoryAuthorityProjection{
  const key=routeKey(route),dependencies=snapshot.edges.flatMap(edge=>{
    if(edge.kind!=='source_authority'||routeKey(edge.route)!==key)return[];
    return[{nativeSource:edge.nativeSource,sourceAccessRef:edge.sourceAccessRef,packetId:edge.packetId,deliveryId:edge.deliveryId,originalSource:edge.originalSource}];
  });
  if(!dependencies.length)reject();
  return structuredClone({format:'anyvia.integration.memory-authority-projection/1',snapshotId:snapshot.snapshotId,closedSnapshotDigest:integrationDigest(snapshot),useBoundaryDigest:snapshot.useBoundaryDigest,useOperationId:snapshot.useOperationId,nativeEntity:snapshot.nativeEntity,controller:snapshot.controller,route,dependencies});
}
/** Reference canonicalization only. The caller must first obtain this snapshot
 * from its original trusted DB reader, not an HTTP/tool/model argument. */
export function projectIntegrationMemoryAuthority(actualSnapshot:IntegrationMemoryClosedSnapshot,registeredRoute:IntegrationMemoryProjectionRoute):IntegrationMemoryAuthorityProjection{
  return project(checkedSnapshot(actualSnapshot),structuredClone(registeredRoute));
}
/** Final Native boundary: compare with a fresh complete ORIGINAL snapshot and
 * require every foreign registration/route exactly once. Caller-supplied lists
 * never define the expected denominator. This does not validate source grants,
 * signatures, fresh status, budgets or the actual engine writer. */
export function assertIntegrationMemoryProjectionCoverage(actualSnapshot:IntegrationMemoryClosedSnapshot,projections:IntegrationMemoryAuthorityProjection[]):void{
  const snapshot=checkedSnapshot(actualSnapshot),routes=new Map<string,IntegrationMemoryProjectionRoute>();
  for(const edge of snapshot.edges)if(edge.kind==='source_authority')routes.set(routeKey(edge.route),edge.route);
  if(projections.length!==routes.size||new Set(projections.map(p=>routeKey(p.route))).size!==projections.length)reject();
  for(const projection of projections){const route=routes.get(routeKey(projection.route));if(!route||integrationDigest(project(snapshot,route))!==integrationDigest(projection))reject();}
}
export function assertIntegrationMemoryStatusTransport(transport:IntegrationMemoryStatusTransport):void{
  if(transport.kind==='host_outbox'){identifier(transport.connectionId);if(!revision.test(transport.connectionEpoch))reject();return;}
  if(transport.kind!=='https')reject();const endpoint=new URL(transport.endpoint);
  if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||endpoint.pathname==='/')reject();
}
