import {HostError} from '@anyvia/contracts/host';
import type {PersonalMemoryDirectRequest,PersonalMemoryDirectResult,PersonalMemoryReceiver,PersonalMemoryKey} from '@anyvia/contracts/personal-execution';
import type {IntegrationActor} from '../modules/personal/ports/integration.js';
import type {PersonalIntegrationMemoryRegistry} from '../adapters/sqlite/personal-integration-memory-registry.js';
import type {PersonalIntegrationMemorySources} from '../adapters/sqlite/personal-integration-memory-sources.js';
import type {PersonalIntegrationMemorySigning} from '../adapters/sqlite/personal-integration-memory-signing.js';
type Memory={registry:PersonalIntegrationMemoryRegistry;sources:PersonalIntegrationMemorySources;signing:PersonalIntegrationMemorySigning};
export const memoryOwnerReceiver=(v:Awaited<ReturnType<Memory['registry']['approve']>>):PersonalMemoryReceiver=>({id:v.id,revision:v.revision,state:v.state,connectionId:v.connectionId,receiver:v.receiver,sourceOperationId:v.sourceOperationId,pendingStops:v.stops.filter(s=>s.state!=='confirmed').length,stops:v.stops.map(s=>({operationId:s.operationId,expectedRegistrationRevision:s.expectedRegistrationRevision,state:s.state,reason:s.reason}))});
const key=(v:PersonalMemoryKey):PersonalMemoryKey=>({id:v.id,revision:v.revision,state:v.state,operationId:v.operationId,spaceId:v.spaceId,sourceAuthorityId:v.sourceAuthorityId,sourceNamespaces:v.sourceNamespaces,key:v.key});
/** Delegate all authority to the original services. Never return packet bodies
 * or private signing material through this reconciliation surface. */
export async function personalMemoryOwner(memory:Memory,actor:IntegrationActor,input:PersonalMemoryDirectRequest):Promise<PersonalMemoryDirectResult>{
 switch(input.action){
  case 'memory.receivers.list':{const page=await memory.registry.listForOwner(actor,input.connectionId,input.after);return{kind:'memory_receivers',items:page.items.map(memoryOwnerReceiver),next:page.next};}
  case 'memory.receivers.approve':case 'memory.receivers.approveAuthority':{
   const {action,...request}=input;const result=action==='memory.receivers.approve'?await memory.registry.approve(actor,request):await memory.registry.approveAuthority(actor,request);return{kind:'memory_receiver',value:memoryOwnerReceiver(result)};
  }
  case 'memory.receivers.revoke':return{kind:'memory_receiver_revoked',...await memory.registry.revoke(actor,input.id,input.expectedRevision,input.operationId)};
  case 'memory.keys.list':{const page=await memory.signing.listForOwner(actor,input.spaceId,input.after);return{kind:'memory_keys',items:page.items.map(key),next:page.next};}
  case 'memory.keys.create':return{kind:'memory_key',value:key(await memory.signing.create(actor,{operationId:input.operationId,spaceId:input.spaceId,notAfter:input.notAfter}))};
  case 'memory.keys.revoke':return{kind:'memory_key',value:key(await memory.signing.revoke(actor,input.id,input.expectedRevision))};
  case 'memory.sources.list':return{kind:'memory_sources',...await memory.sources.listForOwner(actor,input.connectionId,input.after)};
  case 'memory.sources.get':return{kind:'memory_source',value:await memory.sources.receipt(actor,input.connectionId,input.operationId)};
  case 'memory.sources.prepare':{const result=await memory.sources.prepare(actor,input.input);return{kind:'memory_source',value:await memory.sources.receipt(actor,result.connectionId,input.input.operationId)};}
  case 'memory.sources.bind':return{kind:'memory_source_bound',...await memory.sources.bindUse(actor,{operationId:input.operationId,sourceAccessRef:input.sourceAccessRef,principalId:input.principalId,contextId:input.contextId,use:input.use,expectedRevision:input.expectedRevision})};
  default:throw new HostError('INVALID_REQUEST');
 }
}
