import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {decodeIntegrationCommand,type IntegrationReceipt} from '@anyvia/contracts/integration';
import {integrationDigest,integrationPayloadDigest} from '@anyvia/contracts/integration-digest';
import {PersonalIntegrationMemoryCompilerDirectory} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-compiler-directory.js';
import type {IntegrationActor,IntegrationConnectionReference,IntegrationIntentRecord} from '../apps/gateway/src/modules/personal/ports/integration.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
/** Public signed wire and explicit synthetic Original read ports. This tests
 * observation binding/guard only, not actual Source approval/nonce storage,
 * authentication, Native registry/key store or joint acceptance. */
function fixture(){
  const f=structuredClone(golden.memoryCompiler),approval=structuredClone(golden.memoryTransport.approval),command=structuredClone(golden.requests.find((v:{operation:string})=>v.operation==='memory.compilerGet'));
  let time=f.observation.responseReceivedAt;
  Object.assign(command,{connectionId:f.expected.connectionId,connectionEpoch:f.expected.connectionEpoch,octodeskInstanceId:f.expected.instanceId,tenantId:approval.tenantId,actorId:approval.actorId,deviceId:approval.deviceId,hostId:approval.hostId,payload:{sourceAuthorityId:f.expected.sourceAuthorityId,compilerRegistrationId:f.expected.compilerRegistrationId,requestNonce:f.expected.requestNonce}});
  command.payloadDigest=integrationPayloadDigest(command);decodeIntegrationCommand(command);approval.publicKey=f.publicKey;
  const connection:IntegrationConnectionReference={connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,tenantId:command.tenantId,actorId:command.actorId,deviceId:command.deviceId,hostId:command.hostId,instanceId:command.octodeskInstanceId,authorityEpoch:command.authorityEpoch,personalSpaceId:'unified',approval,manifest:{...golden.capabilities,instanceId:f.expected.instanceId,instanceFingerprint:f.expected.instanceFingerprint},execution:{nodeId:command.hostId,instanceId:command.octodeskInstanceId,checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',spaceId:'default'},state:'active',originalScopeRef:command.grantRef};
  const actor:IntegrationActor={scope:{tenant:command.tenantId,actor:command.actorId,device:command.deviceId,requestId:'PUBLIC-compiler-observation',observedAt:time,service:false},strongAuthAt:time,ownerBoundary:{nodeId:'PUBLIC-original-node',authorityEpoch:1,vaultGeneration:1,restrictionSequence:0}};
  const record:IntegrationIntentRecord={key:'PUBLIC-compiler-saga',command,refs:{...connection.execution,personalDispatchId:'PUBLIC-compiler-saga'},binding:null,state:'settled',effectId:'PUBLIC-original-effect'};
  const result={kind:'memory_compiler',compiler:f.active};
  let receipt:IntegrationReceipt|null={...golden.receipt,connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,tenantId:command.tenantId,actorId:command.actorId,operation:command.operation,operationId:command.operationId,payloadDigest:command.payloadDigest,executionState:'succeeded',receivedAt:time,result,resultDigest:integrationDigest(result)};
  const operation=vi.fn(async()=>receipt),original={connectionMetadata:()=>structuredClone(connection),inspect:()=>structuredClone(record)},service=new PersonalIntegrationMemoryCompilerDirectory(original,{operation},()=>time);
  const observe=()=>service.compiler(actor,command.connectionId,command.operationId,f.expected,f.observation);
  return{f,command,connection,record,receipt:()=>receipt!,setReceipt:(value:IntegrationReceipt|null)=>{receipt=value;},advance:(ms:number)=>{time+=ms;},operation,observe};
}
it('observes only the completed original nonce-bound compiler query and does not submit another operation',async()=>{
  const x=fixture(),result=await x.observe();expect(x.operation).toHaveBeenCalledOnce();expect(result.state).toEqual(x.f.active);expect(()=>result.assertCurrent()).not.toThrow();
});
it('cannot extend a signed observation by mutating its returned expiresAt',async()=>{
  const x=fixture(),result=await x.observe();result.state.expiresAt+=3600000;x.advance(30000);
  expect(()=>result.assertCurrent()).toThrow('AUTH_REVOKED');expect(x.operation).toHaveBeenCalledOnce();
});
it('cannot replace a returned compiler key while keeping the original query and connection unchanged',async()=>{
  const x=fixture(),result=await x.observe();result.state.registration!.keys[0]!.publicKey=x.f.publicKey;
  expect(()=>result.assertCurrent()).toThrow('AUTH_REVOKED');
});
it('rechecks the original connection and command after observation, and expires unchanged signed data conservatively',async()=>{
  for(const mutate of [(x:ReturnType<typeof fixture>)=>{x.connection.connectionEpoch='999';},(x:ReturnType<typeof fixture>)=>{x.record.effectId='PUBLIC-other-effect';},(x:ReturnType<typeof fixture>)=>x.advance(30000),(x:ReturnType<typeof fixture>)=>x.advance(-1)]){
    const x=fixture(),result=await x.observe();mutate(x);expect(()=>result.assertCurrent()).toThrow('AUTH_REVOKED');
  }
});
it('rejects unknown, uncompleted, wrong-slot, wrong-nonce and current-connection substitutions',async()=>{
  for(const mutate of [(x:ReturnType<typeof fixture>)=>x.setReceipt(null),(x:ReturnType<typeof fixture>)=>{x.receipt().executionState='queued';},(x:ReturnType<typeof fixture>)=>{x.record.effectId=null;},(x:ReturnType<typeof fixture>)=>{x.command.payload.compilerRegistrationId='PUBLIC-other-slot';x.command.payloadDigest=integrationPayloadDigest(x.command);x.receipt().payloadDigest=x.command.payloadDigest;},(x:ReturnType<typeof fixture>)=>{x.command.payload.requestNonce=Buffer.alloc(32,9).toString('base64url');x.command.payloadDigest=integrationPayloadDigest(x.command);x.receipt().payloadDigest=x.command.payloadDigest;},(x:ReturnType<typeof fixture>)=>{x.connection.connectionEpoch='999';}]){
    const x=fixture();mutate(x);await expect(x.observe()).rejects.toThrow();expect(x.operation).toHaveBeenCalledOnce();
  }
});
