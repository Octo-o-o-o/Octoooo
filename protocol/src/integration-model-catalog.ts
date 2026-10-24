import {HostError,canonicalHost} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import type {IntegrationWorkspace} from './integration-domain.js';
import {assertIntegrationMemoryReceiver} from './integration-memory-lifecycle.js';
import type {IntegrationMemoryReceiverRegistration} from './integration-memory-types.js';

/** A scoped read from one actual Native routing/configuration snapshot. No
 * model credential, raw ModelConfig, user-provided label or prompt inference. */
export interface IntegrationModelRoute {
  kind:'model_route';format:'anyvia.integration.model-route/1';instanceId:string;instanceFingerprint:string;target:IntegrationWorkspace;observedAt:number;
  state:'ready'|'unavailable';reasonCode:string|null;
  receiver:IntegrationMemoryReceiverRegistration|null;
  modelFamily:'deepseek'|'unknown';
  familyEvidence:{kind:'native_exact_endpoint';protocol:'https:';hostname:string;endpointBinding:string}|{kind:'unverified';reasonCode:string};
}
export const decodeIntegrationModelRoute=(input:unknown):IntegrationModelRoute=>{
  if(Buffer.byteLength(canonicalHost(input))>1048576||!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/model-route')(input))throw new HostError('INVALID_REQUEST');return input as IntegrationModelRoute;
};
/** Native passes its ACTUAL sanitized resolved endpoint and exact target.
 * This classifier never makes an observation trusted or proves a backend;
 * the authenticated original configuration/receipt is a separate boundary. */
export function integrationModelFamilyFromEndpoint(actual:{engine:'direct'|'proxy';protocol:string;hostname:string;endpointBinding:string}):Pick<IntegrationModelRoute,'modelFamily'|'familyEvidence'> {
  if(!/^[a-f0-9]{64}$/.test(actual.endpointBinding)||!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(actual.hostname))throw new HostError('INVALID_REQUEST');
  if(actual.engine==='direct'&&actual.protocol==='https:'&&actual.hostname==='api.deepseek.com')return{modelFamily:'deepseek',familyEvidence:{kind:'native_exact_endpoint',protocol:'https:',hostname:actual.hostname,endpointBinding:actual.endpointBinding}};
  return{modelFamily:'unknown',familyEvidence:{kind:'unverified',reasonCode:actual.engine==='proxy'?'PROXY_BACKEND_UNVERIFIED':'MODEL_FAMILY_UNVERIFIED'}};
}
/** Compare to the original scoped command target, not fields echoed by this
 * result. Native must generate receiver/family atomically from the same real
 * route and Gateway must verify its original authenticated response/nonce. */
export function verifyIntegrationModelRoute(input:unknown,expected:{instanceId:string;instanceFingerprint:string;target:IntegrationWorkspace},now:number):IntegrationModelRoute {
  const value=decodeIntegrationModelRoute(input);
  if(!Number.isSafeInteger(now)||now<0||value.instanceId!==expected.instanceId||value.instanceFingerprint!==expected.instanceFingerprint||canonicalHost(value.target)!==canonicalHost(expected.target)||value.observedAt>now+1000||value.observedAt<now-30000)throw new HostError('AUTH_REVOKED');
  if(value.state==='unavailable')return structuredClone(value);
  const receiver=assertIntegrationMemoryReceiver(value.receiver,now);
  if(receiver.subject.kind!=='native'||receiver.subject.instanceId!==expected.instanceId||receiver.subject.instanceFingerprint!==expected.instanceFingerprint||canonicalHost(receiver.subject.workspace)!==canonicalHost(expected.target)||receiver.binding.kind!=='native_model'||receiver.binding.target.modelId!==expected.target.modelId||receiver.binding.target.agentId!==expected.target.agentId||!receiver.uses.includes('model_send'))throw new HostError('AUTH_REVOKED');
  if(value.modelFamily==='deepseek'&&(value.familyEvidence.kind!=='native_exact_endpoint'||receiver.binding.target.engine!=='direct'||value.familyEvidence.protocol!=='https:'||value.familyEvidence.hostname!=='api.deepseek.com'||value.familyEvidence.endpointBinding!==receiver.binding.target.endpointBinding))throw new HostError('AUTH_REVOKED');
  return structuredClone(value);
}
