import {canonicalHost,HostError,HOST_LIMITS} from '@anyvia/contracts/host';
import {decodeIntegrationCapabilities,requiredIntegrationExtensions,integrationAllowsNamespaceTarget,type IntegrationCommand,type IntegrationWorkspace} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {StoredEntity} from '../ports/database.js';
import type {IntegrationRegisteredProfile} from '../ports/integration.js';
import {assertIntegrationNamespaceManifest} from './integration-namespace-target.js';

/** Rechecked from original transaction rows both before reservation and handoff. */
export function admitIntegrationTarget(command:IntegrationCommand,tenant:StoredEntity,node:StoredEntity,instance:StoredEntity,checkout:StoredEntity,time:number){
  const registered=(instance.integration_profiles as Record<string,IntegrationRegisteredProfile>|undefined)?.[command.connectionId];
  if(tenant.status!=='active'||tenant.quarantined!==false||tenant.authority_epoch!==command.authorityEpoch||node.id!==command.hostId||node.revoked_at!==null||node.draining===true||Number(node.last_seen_at)+HOST_LIMITS.staleMs<=time)throw new HostError('AUTH_REVOKED');
  if(!registered||instance.provider!=='octodesk'||instance.runtime_profile!=='native-integration'||instance.manifest_approved!==true||instance.capability_verified!==true)throw new HostError('CAPABILITY_UNVERIFIED');
  const b=registered.binding,manifest=decodeIntegrationCapabilities(registered.manifest);
  if(b.connectionId!==command.connectionId||b.connectionEpoch!==command.connectionEpoch||b.tenantId!==command.tenantId||b.actorId!==command.actorId||b.deviceId!==command.deviceId||b.hostId!==command.hostId||b.instanceId!==command.octodeskInstanceId||b.authorityEpoch!==command.authorityEpoch||b.instanceFingerprint!==manifest.instanceFingerprint||manifest.instanceId!==instance.id||manifest.schemaDigest!==command.schemaDigest||registered.manifestDigest!==integrationDigest(manifest)||registered.nodeGeneration!==node.generation||registered.connectorRevision!==instance.connector_revision||instance.node_id!==node.id)throw new HostError('TARGET_CHANGED');
  const namespace=assertIntegrationNamespaceManifest(b,manifest),target=manifest.workspaces.find(w=>w.id===command.workspaceId);
  if(command.workspaceId===null){
    if(!namespace||!integrationAllowsNamespaceTarget(command.operation)||namespace.target.targetId!==checkout.id||checkout.mode!=='native_memory_namespace_set'||checkout.node_id!==node.id||checkout.integration_connection_id!==command.connectionId||checkout.native_workspace_id!==null||checkout.canonical_identity!==namespace.target.namespaceSetDigest||canonicalHost(checkout.namespace_identities)!==canonicalHost(namespace.identities))throw new HostError('TARGET_CHANGED');
  }else if(namespace||!target||b.workspaceIdentities[target.id]!==target.canonicalIdentity||registered.workspaceCheckouts[target.id]!==checkout.id||checkout.mode!=='native_workspace'||checkout.node_id!==node.id||checkout.integration_connection_id!==command.connectionId||checkout.native_workspace_id!==command.workspaceId||checkout.canonical_identity!==target.canonicalIdentity)throw new HostError('WORKSPACE_CHANGED');
  const capabilities=manifest.capabilities;
  if(![...capabilities.observe,...capabilities.execute].includes(command.operation)||requiredIntegrationExtensions(command).some(uri=>!manifest.extensionUris.includes(uri)))throw new HostError('CAPABILITY_UNVERIFIED');
  const payload=command.payload as {target?:IntegrationWorkspace;schedule?:{target:IntegrationWorkspace};lease?:{workspace:IntegrationWorkspace};mode?:'native_resume'|'queued_append'|'safe_checkpoint_continuation';handler?:string;handlerCapability?:string};
  for(const chosen of [payload.target,payload.schedule?.target,payload.lease?.workspace])if(chosen&&(!target||canonicalHost(chosen)!==canonicalHost(target)))throw new HostError('TARGET_CHANGED');
  if(payload.mode&&capabilities[payload.mode]!==true||command.operation==='task.steer'&&!capabilities.steer||command.operation==='session.steer'&&!capabilities.steer)throw new HostError('CAPABILITY_UNVERIFIED');
  if(command.operation==='approval.decision'&&(payload.handlerCapability!=='remote_strong'||!capabilities.approvals.some(a=>a.handler===payload.handler&&a.guarantee==='native_unique_confirmation')))throw new HostError('CAPABILITY_UNVERIFIED');
  return registered;
}
