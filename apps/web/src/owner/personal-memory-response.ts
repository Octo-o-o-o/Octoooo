import type {PersonalMemoryOwnerResult,PersonalMemoryOwnerRequest} from '@anyvia/contracts/personal-execution';
/** Called only after the canonical strict Owner schema accepts the body. */
export function personalMemoryResponse(body:PersonalMemoryOwnerResult,request:PersonalMemoryOwnerRequest):boolean{
 switch(request.action){
  case 'memory.receivers.list':return body.kind==='memory_receivers'&&body.items.every(v=>v.connectionId===request.connectionId);
  case 'memory.keys.list':return body.kind==='memory_keys'&&body.items.every(v=>v.spaceId===request.spaceId);
  case 'memory.sources.list':return body.kind==='memory_sources';
  case 'memory.sources.get':return body.kind==='memory_source'&&body.value.operationId===request.operationId;
  case 'memory.intents.stage':return body.kind==='memory_intent'&&body.value.id===request.id&&body.value.connectionId===request.connectionId&&body.value.action===request.input.action;
  case 'memory.intents.list':return body.kind==='memory_intents'&&body.items.every(v=>v.connectionId===request.connectionId);
  case 'memory.intents.lookup':return body.kind==='memory_intent'&&body.value.id===request.id||body.kind==='memory_intent_absent'&&body.id===request.id;
  case 'memory.intents.reconcile':case 'memory.intents.get':case 'memory.intents.execute':case 'memory.intents.cancel':return body.kind==='memory_intent'&&body.value.id===request.id;
  default:return false;
 }
}
