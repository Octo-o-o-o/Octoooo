/** Pure controller wire types; no projection, signing or validation dependency. */
import type {IntegrationWorkspace,LoopLease} from './integration-domain.js';
import type {IntegrationMemoryCloudSubject,IntegrationMemoryNativeNamespaceSubject,IntegrationMemoryOriginalCommandParent} from './integration-memory-boundary-types.js';
import type {IntegrationSourceWriterController} from './integration-source-writers-types.js';

interface NativeBoundary {
  root:{kind:'task'|'session'|'plan'|'loop';id:string;revision:string;fence:string};
  lease:LoopLease|null;workspace:IntegrationWorkspace;
  nativeEnvironmentDigest:string;budgetSnapshotDigest:string;approvalSnapshotDigest:string;
}
interface NativeMemoryBoundary {
  root:{kind:'memory_operation';id:string;revision:string;fence:string;method:string};lease:null;
  subject:IntegrationMemoryNativeNamespaceSubject;nativeAuthorizationDigest:string;
  nativeEnvironmentDigest:string;budgetSnapshotDigest:string;approvalSnapshotDigest:string;
}
/** An existing Original artifact operation, never its producer Task. Only
 * an immutable manifest already frozen by the producer may enter this path.
 * A list operation uses one durable use per artifact, retaining this same root. */
export type IntegrationMemoryArtifactController={
 kind:'anyvia_artifact_operation';
 root:{kind:'artifact_operation';id:string;revision:string;fence:string;method:'artifacts.manifest'|'artifacts.read'|'artifacts.patch'};
 lease:null;workspace:IntegrationWorkspace;parent:IntegrationMemoryOriginalCommandParent;
 artifact:{artifactId:string;revision:string;digest:string;producerRunId:string};
 nativeAuthorizationDigest:string;nativeEnvironmentDigest:string;budgetSnapshotDigest:string;approvalSnapshotDigest:string;
}&({observation:'original_dispatch';resultDigest:null}|{observation:'completed_receipt_read';resultDigest:string});
export type IntegrationMemoryActualController=
  IntegrationSourceWriterController|
  IntegrationMemoryArtifactController|
  (NativeBoundary&{kind:'anyvia_operation';parent:IntegrationMemoryOriginalCommandParent})|
  (NativeBoundary&{kind:'native_local';localOperationId:string;nativeAuthorizationId:string;nativeAuthorizationRevision:string})|
  (NativeMemoryBoundary&{kind:'anyvia_memory_operation';parent:IntegrationMemoryOriginalCommandParent})|
  (NativeMemoryBoundary&{kind:'native_memory_operation'})|
  {kind:'cloud_memory';operationId:string;subject:IntegrationMemoryCloudSubject;sessionBindingDigest:string;nativeAuthorizationDigest:string};
