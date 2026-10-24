import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {decodeIntegrationCommand,type IntegrationReceipt} from '@anyvia/contracts/integration';
import {integrationDigest,integrationPayloadDigest} from '@anyvia/contracts/integration-digest';
import {PersonalIntegrationMemoryAuthorityDirectory} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-authority-directory.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import type {IntegrationActor,IntegrationConnectionReference,IntegrationIntentRecord} from '../apps/gateway/src/modules/personal/ports/integration.js';

const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
function fixture(){
  const state=structuredClone(f.memoryAuthority.state),time=f.memoryAuthority.verifyAt,approval=structuredClone(f.memoryTransport.approval),command=structuredClone(f.requests.find((value:{operation:string})=>value.operation==='memory.sourceAuthorityGet'));
  Object.assign(command,{connectionId:state.connectionId,connectionEpoch:state.connectionEpoch,octodeskInstanceId:state.instanceId,tenantId:approval.tenantId,actorId:approval.actorId,deviceId:approval.deviceId,hostId:approval.hostId,payload:{sourceAuthorityId:state.sourceAuthorityId,registrationId:state.receipt.registration.registrationId}});command.payloadDigest=integrationPayloadDigest(command);decodeIntegrationCommand(command);
  approval.publicKey=createPublicKey(memorySourceTransportFixtureKey('native')).export({format:'pem',type:'spki'}).toString();
  const connection:IntegrationConnectionReference={connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,tenantId:command.tenantId,actorId:command.actorId,deviceId:command.deviceId,hostId:command.hostId,instanceId:command.octodeskInstanceId,authorityEpoch:command.authorityEpoch,personalSpaceId:'unified',approval,manifest:{...f.capabilities,instanceId:state.instanceId,instanceFingerprint:state.instanceFingerprint},execution:{nodeId:command.hostId,instanceId:command.octodeskInstanceId,checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',spaceId:'default'},state:'active',originalScopeRef:command.grantRef};
  const actor:IntegrationActor={scope:{tenant:command.tenantId,actor:command.actorId,device:command.deviceId,requestId:'PUBLIC-policy-query',observedAt:time,service:false},strongAuthAt:time,ownerBoundary:{nodeId:'PUBLIC-original-node',authorityEpoch:1,vaultGeneration:1,restrictionSequence:0}};
  const record:IntegrationIntentRecord={key:'PUBLIC-original-policy-saga',command,refs:{...connection.execution,personalDispatchId:'PUBLIC-original-policy-saga'},binding:null,state:'settled',effectId:'PUBLIC-sole-policy-effect'};
  let receipt:IntegrationReceipt|null={...f.receipt,connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,tenantId:command.tenantId,actorId:command.actorId,operation:command.operation,operationId:command.operationId,payloadDigest:command.payloadDigest,executionState:'succeeded',receivedAt:time,operationUsage:f.catalogReceipt.operationUsage,result:state,resultDigest:integrationDigest(state)};
  const operation=vi.fn(async()=>receipt),original={connectionMetadata:()=>structuredClone(connection),inspect:()=>structuredClone(record)};
  return{state,command,connection,actor,record,operation,original,service:new PersonalIntegrationMemoryAuthorityDirectory(original,{operation},()=>time),receipt:()=>receipt!,setReceipt:(value:IntegrationReceipt|null)=>{receipt=value;}};
}
it('reads current Native r3 policy from the exact original scoped query and preserves Native registration and consent IDs',async()=>{
  const x=fixture(),result=await x.service.authority(x.actor,x.command.connectionId,x.command.operationId);
  expect(x.operation).toHaveBeenCalledOnce();expect(result.state).toEqual(x.state);expect(result.state.receipt!.operatorAuthorization.id).toBe(x.state.receipt.operatorAuthorization.id);expect(result.receiptDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
  result.state.receipt!.registration.revision='999';expect(x.receipt().result).toEqual(x.state);
});
it('rejects stale, unknown, substituted, wrong-key and mismatched-registration policy evidence without submitting another effect',async()=>{
  for(const mutate of [
    (x:ReturnType<typeof fixture>)=>x.setReceipt(null),
    (x:ReturnType<typeof fixture>)=>{x.record.effectId=null;},
    (x:ReturnType<typeof fixture>)=>{x.receipt().deliveryState='unknown';},
    (x:ReturnType<typeof fixture>)=>{x.receipt().receivedAt-=30001;},
    (x:ReturnType<typeof fixture>)=>{x.state.observedAt-=30001;x.receipt().resultDigest=integrationDigest(x.state);},
    (x:ReturnType<typeof fixture>)=>{x.state.receipt.registration.revision='999';x.receipt().resultDigest=integrationDigest(x.state);},
    (x:ReturnType<typeof fixture>)=>{x.connection.approval.publicKey=createPublicKey(memorySourceTransportFixtureKey('cloud')).export({format:'pem',type:'spki'}).toString();},
    (x:ReturnType<typeof fixture>)=>{x.command.payload.registrationId='PUBLIC-other-original-slot';x.command.payloadDigest=integrationPayloadDigest(x.command);x.receipt().payloadDigest=x.command.payloadDigest;},
    (x:ReturnType<typeof fixture>)=>{x.connection.connectionEpoch='999';},
  ]){const x=fixture();mutate(x);await expect(x.service.authority(x.actor,x.command.connectionId,x.command.operationId)).rejects.toThrow();}
});
