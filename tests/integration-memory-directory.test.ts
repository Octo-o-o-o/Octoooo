import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {decodeIntegrationCommand,type IntegrationReceipt} from '@anyvia/contracts/integration';
import {integrationDigest,integrationPayloadDigest} from '@anyvia/contracts/integration-digest';
import {PersonalIntegrationMemoryDirectory} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-directory.js';
import type {IntegrationActor,IntegrationConnectionReference,IntegrationIntentRecord} from '../apps/gateway/src/modules/personal/ports/integration.js';

const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
function fixture(){
  const command=structuredClone(f.requests.find((r:{operation:string})=>r.operation==='memory.resolveRecipients'));
  command.payload.use='model_send';command.payloadDigest=integrationPayloadDigest(command);decodeIntegrationCommand(command);
  const connection:IntegrationConnectionReference={connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,tenantId:command.tenantId,actorId:command.actorId,deviceId:command.deviceId,hostId:command.hostId,instanceId:command.octodeskInstanceId,authorityEpoch:command.authorityEpoch,personalSpaceId:'unified',approval:f.pairing.approval,manifest:f.capabilities,execution:{nodeId:command.hostId,instanceId:command.octodeskInstanceId,checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',spaceId:'default'},state:'active',originalScopeRef:command.grantRef};
  const actor:IntegrationActor={scope:{tenant:command.tenantId,actor:command.actorId,device:command.deviceId,requestId:'PUBLIC-request',observedAt:Date.now(),service:false},strongAuthAt:Date.now(),ownerBoundary:{nodeId:'PUBLIC-original-node',authorityEpoch:1,vaultGeneration:1,restrictionSequence:0}};
  const record:IntegrationIntentRecord={key:'PUBLIC-original-saga',command,refs:{...connection.execution,personalDispatchId:'PUBLIC-dispatch'},binding:null,state:'settled',effectId:'PUBLIC-only-execution-effect'};
  const result={kind:'memory_recipients' as const,receivers:[structuredClone(f.memoryLifecycle.modelReceiver)],cursor:null};
  let receipt:IntegrationReceipt|null={...f.receipt,operation:command.operation,operationId:command.operationId,payloadDigest:command.payloadDigest,executionState:'succeeded',receivedAt:Date.now(),operationUsage:f.catalogReceipt.operationUsage,result,resultDigest:integrationDigest(result)};
  const operation=vi.fn(async()=>receipt),original={connectionMetadata:()=>structuredClone(connection),inspect:()=>structuredClone(record)};
  return{command,connection,actor,record,result,operation,original,service:new PersonalIntegrationMemoryDirectory(original,{operation}),setReceipt:(value:IntegrationReceipt|null)=>{receipt=value;},receipt:()=>receipt!};
}
it('reads the original directory operation and exact sole Execution result without submitting another effect',async()=>{
  const x=fixture(),received=await x.service.recipients(x.actor,x.command.connectionId,x.command.operationId);
  expect(x.operation).toHaveBeenCalledOnce();expect(received.receivers).toEqual(x.result.receivers);expect(received.operationId).toBe(x.command.operationId);
  expect(received.receiptDigest).toMatch(/^sha256:[a-f0-9]{64}$/);received.receivers[0]!.configurationEpoch='999';expect(x.receipt().result).toEqual(x.result);
});
it('rejects absent/unknown/incomplete operations, changed current binding, payload substitution, and an unrelated native use',async()=>{
  for(const mutate of [
    (x:ReturnType<typeof fixture>)=>x.setReceipt(null),
    (x:ReturnType<typeof fixture>)=>{x.receipt().deliveryState='unknown';},
    (x:ReturnType<typeof fixture>)=>{x.receipt().executionState='running';},
    (x:ReturnType<typeof fixture>)=>{x.connection.connectionEpoch='2';},
    (x:ReturnType<typeof fixture>)=>{x.receipt().payloadDigest=integrationDigest('PUBLIC substituted');},
    (x:ReturnType<typeof fixture>)=>{x.receipt().resultDigest=integrationDigest('PUBLIC wrong body');},
    (x:ReturnType<typeof fixture>)=>{x.record.command.operation='task.get';},
    (x:ReturnType<typeof fixture>)=>{x.command.payload.use='query';},
    (x:ReturnType<typeof fixture>)=>{x.result.receivers.push(structuredClone(x.result.receivers[0]));x.receipt().resultDigest=integrationDigest(x.result);},
  ]){const x=fixture();mutate(x);await expect(x.service.recipients(x.actor,x.command.connectionId,x.command.operationId)).rejects.toThrow();}
});
