import {sign,verify,type KeyObject} from 'node:crypto';
import {HostError,canonicalHost} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import {INTEGRATION_CONTRACT_VERSION} from './integration-domain.js';
import {integrationCurrentSchemaDigest} from './integration-history-runtime.js';
import {integrationDigest,integrationKeyFingerprint} from './integration-canonical.js';
import {assertIntegrationDigest,integrationBindingDigest} from './integration-digest.js';
import {decodeHost2Ticket,type Host2ExecutionTicket,type IntegrationCommand,type IntegrationPairingApproval} from './integration.js';
import type {IntegrationMemoryRecoveryHead} from './integration-memory-types.js';
import {INTEGRATION_STRONG_OPERATIONS,type IntegrationOwnerMapping,type IntegrationStrongProof,type IntegrationStrongRequest,type IntegrationStrongResponse,type IntegrationStrongPoll,type IntegrationStrongPage,type IntegrationStrongAck,type IntegrationStrongBinding} from './integration-strong-auth-types.js';
export * from './integration-strong-auth-types.js';

const margin=5000;
const fail=():never=>{throw new HostError('AUTH_REVOKED');};
const equal=(a:unknown,b:unknown)=>canonicalHost(a)===canonicalHost(b);
function decode<T>(name:string,input:unknown):T{
 if(Buffer.byteLength(canonicalHost(input))>1024*1024||!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/'+name)(input))throw new HostError('INVALID_REQUEST');
 return structuredClone(input) as T;
}
export const decodeIntegrationOwnerMapping=(input:unknown)=>decode<IntegrationOwnerMapping>('owner-mapping',input);
export const decodeIntegrationStrongProof=(input:unknown)=>decode<IntegrationStrongProof>('strong-proof',input);
export const decodeIntegrationStrongRequest=(input:unknown)=>decode<IntegrationStrongRequest>('strong-request',input);
export const decodeIntegrationStrongResponse=(input:unknown)=>decode<IntegrationStrongResponse>('strong-response',input);
export const decodeIntegrationStrongPoll=(input:unknown)=>decode<IntegrationStrongPoll>('strong-poll',input);
export const decodeIntegrationStrongPage=(input:unknown)=>decode<IntegrationStrongPage>('strong-page',input);
export const decodeIntegrationStrongAck=(input:unknown)=>decode<IntegrationStrongAck>('strong-ack',input);
function pin(value:{contractVersion:string;schemaDigest:string}):void{if(value.contractVersion!==INTEGRATION_CONTRACT_VERSION||value.schemaDigest!==integrationCurrentSchemaDigest())fail();}
function unsigned(value:{signature:string}):Record<string,unknown>{return Object.fromEntries(Object.entries(value).filter(([name])=>name!=='signature'));}
function signature(value:{signature:string},key:KeyObject):void{
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519'||!verify(null,Buffer.from(canonicalHost(unsigned(value))),key,Buffer.from(value.signature,'base64url')))fail();
}
function signed<T extends {signature:string}>(input:Omit<T,'signature'>,key:KeyObject,decoder:(input:unknown)=>T):T{
 if(key.type!=='private'||key.asymmetricKeyType!=='ed25519')fail();const value=structuredClone(input);
 return decoder({...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
export const signIntegrationOwnerMapping=(input:Omit<IntegrationOwnerMapping,'signature'>,key:KeyObject)=>signed(input,key,decodeIntegrationOwnerMapping);
export const signIntegrationStrongProof=(input:Omit<IntegrationStrongProof,'signature'>,key:KeyObject)=>signed(input,key,decodeIntegrationStrongProof);
export const signIntegrationStrongRequest=(input:Omit<IntegrationStrongRequest,'signature'>,key:KeyObject)=>signed(input,key,decodeIntegrationStrongRequest);
export const signIntegrationStrongPage=(input:Omit<IntegrationStrongPage,'signature'>,key:KeyObject)=>signed(input,key,decodeIntegrationStrongPage);
export const signIntegrationStrongAck=(input:Omit<IntegrationStrongAck,'signature'>,key:KeyObject)=>signed(input,key,decodeIntegrationStrongAck);
type UnsignedResponse=IntegrationStrongResponse extends infer T?T extends {signature:string}?Omit<T,'signature'>:never:never;
export const signIntegrationStrongResponse=(input:UnsignedResponse,key:KeyObject):IntegrationStrongResponse=>signed(input,key,decodeIntegrationStrongResponse);

/** Same Original draft digest on both sides; no final grant substitution or
 * transport-only trace fields are hidden inside this digest. */
export function integrationStrongCommandInputDigest(command:IntegrationCommand):string{
 return integrationDigest(Object.fromEntries(['operationId','connectionId','workspaceId','operation','objectId','expectedRevision','payload','deadline'].map(k=>[k,command[k as keyof IntegrationCommand]])));
}
function lifetime(value:{issuedAt:number;expiresAt:number},now:number,maximum:number):void{
 if(!Number.isSafeInteger(now)||now<0||value.issuedAt>now+margin||value.expiresAt<=now+margin||value.expiresAt<=value.issuedAt||value.expiresAt-value.issuedAt>maximum)fail();
}
/** Historical Native identity fact, bound to the original approved record.
 * This verifies no current grant, issuer freshness, UV or execution right. */
export function verifyIntegrationOwnerMapping(input:unknown,approval:IntegrationPairingApproval,key:KeyObject,now:number):IntegrationOwnerMapping{
 const value=decodeIntegrationOwnerMapping(input);pin(value);signature(value,key);
 if(integrationKeyFingerprint(key)!==approval.instanceFingerprint||value.native.instanceId!==approval.octodeskInstanceId||value.native.fingerprint!==approval.instanceFingerprint||value.mappingRevision!==approval.connectionEpoch||value.inviteDigest!==approval.inviteDigest||value.approval.approvedAt!==approval.approvedAt||value.approval.bindingDigest!==approval.bindingDigest||value.approval.scopeDigest!==approval.scopeDigest||value.issuedAt<approval.approvedAt||value.issuedAt>now+margin||value.expiresAt<=now+margin||value.expiresAt>approval.grantExpiresAt)fail();
 for(const k of ['connectionId','connectionEpoch','credentialId','grantRef']as const)if(value[k]!==approval[k])fail();
 for(const k of ['actorId','tenantId','deviceId','hostId']as const)if(value.remote[k]!==approval[k])fail();
 return value;
}
export function verifyIntegrationStrongRequest(input:unknown,expected:{command:IntegrationCommand;approval:IntegrationPairingApproval;instanceKey:KeyObject;nativeBootId:string},now:number):IntegrationStrongRequest{
 const value=decodeIntegrationStrongRequest(input),c=expected.command;pin(value);assertIntegrationDigest(c);
 verifyIntegrationOwnerMapping(value.ownerMapping,expected.approval,expected.instanceKey,now);signature(value,expected.instanceKey);lifetime(value,now,120000);
 const ref=(c.payload as {strongAuthRef?:unknown}).strongAuthRef;
 if(!INTEGRATION_STRONG_OPERATIONS.includes(c.operation as typeof INTEGRATION_STRONG_OPERATIONS[number])||typeof ref!=='string'||value.strongAuthRef!==ref||value.nativeBootId!==expected.nativeBootId||value.commandInputDigest!==integrationStrongCommandInputDigest(c)||value.commandDigest!==integrationDigest(c)||value.expiresAt>c.deadline||value.expiresAt>value.ownerMapping.expiresAt)fail();
 for(const k of ['connectionId','connectionEpoch','operationId','payloadDigest']as const)if(value[k]!==c[k])fail();
 if(c.octodeskInstanceId!==value.ownerMapping.native.instanceId)fail();
 for(const k of ['actorId','tenantId','deviceId','hostId']as const)if(c[k]!==value.ownerMapping.remote[k])fail();
 return value;
}
export interface IntegrationStrongObservation {nativeBootId:string;requestStartedAt:number;responseReceivedAt:number;monotonicElapsedMs:number}
export interface IntegrationStrongIssuer {kid:string;key:KeyObject;enabled:boolean;revokedAt:number|null}
/** Consumers supply their current original issuer registration, command and
 * already-bound source scope. Return is evidence only: proof once-consumption
 * must be atomic with the ORIGINAL Native journal.accept transaction. */
function verifyResponseEnvelope(input:unknown,expected:{request:IntegrationStrongRequest;issuer:IntegrationStrongIssuer},observation:IntegrationStrongObservation):IntegrationStrongResponse{
 const value=decodeIntegrationStrongResponse(input),request=decodeIntegrationStrongRequest(expected.request),o=observation,issuer=expected.issuer;pin(value);pin(request);
 if(!Number.isSafeInteger(o.requestStartedAt)||o.requestStartedAt<0||!Number.isSafeInteger(o.responseReceivedAt)||o.responseReceivedAt<o.requestStartedAt||!Number.isFinite(o.monotonicElapsedMs)||o.monotonicElapsedMs<0||o.nativeBootId!==request.nativeBootId||!issuer.enabled||issuer.revokedAt!==null||value.issuerKid!==issuer.kid)fail();
 signature(value,issuer.key);lifetime(value,o.responseReceivedAt,30000);
 if(value.requestDigest!==integrationDigest(request)||value.checkedAt<o.requestStartedAt-margin||value.checkedAt>value.issuedAt||value.expiresAt>request.expiresAt||Math.max(o.monotonicElapsedMs,o.responseReceivedAt-o.requestStartedAt)>=10000)fail();
 for(const k of ['nativeChallengeId','nativeChallengeNonce','nativeBootId','connectionId','connectionEpoch','operationId','payloadDigest']as const)if(value[k]!==request[k])fail();
 return value;
}
export function verifyIntegrationStrongResponse(input:unknown,expected:{request:IntegrationStrongRequest;binding:IntegrationStrongBinding;issuer:IntegrationStrongIssuer},observation:IntegrationStrongObservation):IntegrationStrongResponse{
 const value=verifyResponseEnvelope(input,expected,observation),request=expected.request,o=observation,issuer=expected.issuer;
 if(!value.authorized)return value;
 const p=decodeIntegrationStrongProof(value.proof),b=p.binding,current=value.current;pin(p);signature(p,issuer.key);lifetime(p,o.responseReceivedAt,120000);
 if(p.issuerKid!==issuer.kid||p.issuerChallengeId!==request.strongAuthRef||p.verifiedAt>p.issuedAt||p.expiresAt-p.verifiedAt>120000||value.proofDigest!==integrationDigest(p)||!equal(b,expected.binding)||b.ownerMappingDigest!==integrationDigest(request.ownerMapping)||b.commandInputDigest!==request.commandInputDigest||b.commandDigest!==request.commandDigest||p.expiresAt<value.expiresAt||value.issuerState.fingerprint!==integrationKeyFingerprint(issuer.key))fail();
 if(request.proofId!==null&&(request.proofId!==p.proofId||request.proofDigest!==value.proofDigest))fail();
 for(const k of ['connectionId','connectionEpoch','operationId','payloadDigest']as const)if(b[k]!==request[k])fail();
 if(!equal(value.consumed,{dispatchId:b.dispatchId,operationId:b.operationId,payloadDigest:b.payloadDigest}))fail();
 for(const k of ['authorityEpoch','vaultGeneration','restrictionSequence']as const)if(current[k]!==b[k])fail();
 const head=current.recovery,previous=p.recovery;
 if(head.authorityFingerprint!==previous.authorityFingerprint||BigInt(head.sequence)<BigInt(previous.sequence)||head.sequence===previous.sequence&&head.recordsDigest!==previous.recordsDigest||head.observedAt<value.checkedAt||head.observedAt>value.issuedAt||previous.observedAt>p.issuedAt||previous.observedAt<p.issuedAt-30000)fail();
 return value;
}

/** Native-side evidence verifier. All arguments come from ORIGINAL Native
 * command/ticket/approval/issuer/recovery rows, never this response. The six
 * Anyvia-only scope/link/vault facts are authenticated issuer assertions;
 * they are not purported independent Native observations. */
export function verifyIntegrationStrongResponseForNative(input:unknown,expected:{
 request:IntegrationStrongRequest;command:IntegrationCommand;ticket:Host2ExecutionTicket;
 approval:IntegrationPairingApproval;instanceKey:KeyObject;issuer:IntegrationStrongIssuer;
 recoveryFloor:IntegrationMemoryRecoveryHead;recoveryVerifiedAt:number;
},observation:IntegrationStrongObservation):IntegrationStrongResponse{
 const request=verifyIntegrationStrongRequest(expected.request,{command:expected.command,approval:expected.approval,instanceKey:expected.instanceKey,nativeBootId:observation.nativeBootId},observation.requestStartedAt);
 const value=verifyResponseEnvelope(input,{request,issuer:expected.issuer},observation);
 if(!value.authorized)return value;
 const c=expected.command,t=decodeHost2Ticket(expected.ticket),approval=expected.approval,floor=expected.recoveryFloor,now=observation.responseReceivedAt;
 for(const k of ['tenantId','actorId','deviceId','hostId','connectionId','connectionEpoch','octodeskInstanceId','workspaceId','operationId','grantRef','authorityEpoch']as const)if(t[k]!==c[k])fail();
 if(t.commandDigest!==integrationDigest(c)||t.bindingDigest!==integrationBindingDigest(c)||t.origin.kind!=='personal_dispatch'||approval.grantRef!==request.ownerMapping.grantRef)fail();
 // This floor was installed by a DIFFERENT verified Recovery command. It
 // is a Gateway-attested RA observation, not a direct Native RA signature.
 if(!floor||floor.complete!==true||!/^sha256:[a-f0-9]{64}$/.test(floor.authorityFingerprint)||!/^sha256:[a-f0-9]{64}$/.test(floor.recordsDigest)||!/^(0|[1-9][0-9]{0,18})$/.test(floor.sequence)||!Number.isSafeInteger(floor.observedAt)||floor.observedAt<now-60000||floor.observedAt>now+margin||!Number.isSafeInteger(expected.recoveryVerifiedAt)||expected.recoveryVerifiedAt<now-60000||expected.recoveryVerifiedAt>now+margin)fail();
 const proof=decodeIntegrationStrongProof(value.proof);pin(proof);signature(proof,expected.issuer.key);
 const head=value.current.recovery;
 if(head.authorityFingerprint!==floor.authorityFingerprint||BigInt(head.sequence)<BigInt(floor.sequence)||head.sequence===floor.sequence&&head.recordsDigest!==floor.recordsDigest||head.observedAt<floor.observedAt)fail();
 const binding:IntegrationStrongBinding={
  connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,hostId:c.hostId,
  instanceId:c.octodeskInstanceId,instanceFingerprint:approval.instanceFingerprint,operationId:c.operationId,operation:c.operation as IntegrationStrongBinding['operation'],
  workspaceId:c.workspaceId,objectId:c.objectId,expectedRevision:c.expectedRevision,commandInputDigest:integrationStrongCommandInputDigest(c),commandDigest:integrationDigest(c),payloadDigest:c.payloadDigest,
  executionGrantRef:c.grantRef,dispatchId:t.origin.id,scopeGrantId:approval.grantRef,ownerMappingDigest:integrationDigest(request.ownerMapping),
  scopeGrantRevision:proof.binding.scopeGrantRevision,scopeDigest:proof.binding.scopeDigest,ownerLinkDigest:proof.binding.ownerLinkDigest,authorityEpoch:proof.binding.authorityEpoch,vaultGeneration:proof.binding.vaultGeneration,restrictionSequence:proof.binding.restrictionSequence,
 };
 return verifyIntegrationStrongResponse(value,{request,binding,issuer:expected.issuer},observation);
}
