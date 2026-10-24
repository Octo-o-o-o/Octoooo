import {canonicalHost,closedObject,HostError,identifier} from '@anyvia/contracts/host';
import type {IntegrationCapabilityManifest,MemoryNamespace} from '@anyvia/contracts/integration';
import {integrationDigest,integrationNamespaceIdentities} from '@anyvia/contracts/integration-digest';
import type {IntegrationConnectionBinding} from '@anyvia/connector-api/integration';

/** Typed Original placement facts only. These cannot grant Namespace access;
 * Native still checks its original principal/ACL for each final operation. */
export function integrationNamespaceBinding(binding:IntegrationConnectionBinding){
  if(binding.namespaceTarget===undefined&&binding.namespaceIdentities===undefined)return null;
  if(!binding.namespaceTarget||!binding.namespaceIdentities||Object.keys(binding.workspaceIdentities).length)throw new HostError('TARGET_CHANGED');
  const target=closedObject(binding.namespaceTarget,['kind','targetId','namespaceSetDigest']);identifier(target.targetId);
  if(target.kind!=='native_memory_namespace_set'||!/^sha256:[0-9a-f]{64}$/.test(String(target.namespaceSetDigest)))throw new HostError('INVALID_REQUEST');
  const namespaces=Object.keys(binding.namespaceIdentities).map(key=>{let value:MemoryNamespace;try{value=JSON.parse(key) as MemoryNamespace;}catch{throw new HostError('INVALID_REQUEST');}if(canonicalHost(value)!==key)throw new HostError('INVALID_REQUEST');return value;});
  const identities=integrationNamespaceIdentities(namespaces);
  if(canonicalHost(identities)!==canonicalHost(binding.namespaceIdentities)||integrationDigest(identities)!==target.namespaceSetDigest)throw new HostError('TARGET_CHANGED');
  return{target:structuredClone(binding.namespaceTarget),identities,namespaces};
}
export function assertIntegrationNamespaceManifest(binding:IntegrationConnectionBinding,manifest:IntegrationCapabilityManifest){
  const selected=integrationNamespaceBinding(binding);if(!selected)return null;
  if(manifest.workspaces.length||selected.namespaces.some(n=>!manifest.namespaces.some(actual=>canonicalHost(actual)===canonicalHost(n))))throw new HostError('TARGET_CHANGED');return selected;
}
