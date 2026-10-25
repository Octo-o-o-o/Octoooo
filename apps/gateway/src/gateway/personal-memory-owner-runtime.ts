import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import type {PersonalMemoryMutationResult,PersonalMemoryOwnerRequest,PersonalMemoryOwnerResult} from '@anyvia/contracts/personal-execution';
import {PersonalMemoryOwnerIntents} from '../adapters/sqlite/personal-memory-owner-intent.js';
import type {PersonalVault} from '../adapters/sqlite/personal-vault.js';
import type {IntegrationActorAuthority} from '../modules/personal/application/integration-commands.js';
import type {IntegrationActor,IntegrationConnectionReference} from '../modules/personal/ports/integration.js';
import {personalMemoryOwner,memoryOwnerReceiver} from './personal-integration-memory-owner.js';

type Memory=Parameters<typeof personalMemoryOwner>[0];
/** Composition uses Original authorities. No request supplies a connection,
 * recipient registration, key body or compiler implementation. */
export function composeMemoryOwnerIntents(db:Database.Database,personal:PersonalVault,actors:IntegrationActorAuthority,memory:Memory,connection:(id:string)=>IntegrationConnectionReference,now:()=>number=Date.now){
 const {registry,sources,signing}=memory;
 return new PersonalMemoryOwnerIntents(db,personal,actors,{
  connection:(actor,id)=>{const c=connection(id);if(c.connectionId!==id||c.tenantId!==actor.scope.tenant||c.actorId!==actor.scope.actor||c.deviceId!==actor.scope.device)throw new HostError('TENANT_MISMATCH');return c;},
  assertTarget:(actor,c,input)=>{
   // Revocation tightens authority even after the business grant expires.
   // Its Original owner/target/revision fences still apply below.
   if(input.action!=='memory.keys.revoke'&&input.action!=='memory.receivers.revoke')registry.assertOwnerConnection(actor,c);
   switch(input.action){
    case 'memory.receivers.approve':case 'memory.receivers.approveAuthority':if(input.connectionId!==c.connectionId)throw new HostError('TENANT_MISMATCH');break;
    case 'memory.receivers.revoke':registry.assertOwnerRevocationTarget(actor,c,input.id,input.expectedRevision);break;
    case 'memory.keys.create':if(input.spaceId!==c.personalSpaceId||!personal.spaces().some(v=>v.id===input.spaceId))throw new HostError('TENANT_MISMATCH');break;
    case 'memory.keys.revoke':signing.assertOwnerRevocationTarget(c.personalSpaceId,input.id,input.expectedRevision);break;
    case 'memory.sources.prepare':sources.assertOwnerPreparationTarget(actor,c,input.input);break;
    case 'memory.sources.bind':sources.assertOwnerBindingTarget(actor,c,input.sourceAccessRef,input.principalId,input.expectedRevision);break;
   }
  },
  reconcile:(actor,connectionId,input,originalExpected,connectionDigest)=>{
   switch(input.action){
    case 'memory.keys.create':{const {action,...request}=input;void action;const value=signing.ownerCreationReceipt(actor,request);return value?{kind:'memory_key',value}:null;}
    case 'memory.keys.revoke':return null; // Old revoke records have no operation attribution; never invent it.
    case 'memory.receivers.approve':case 'memory.receivers.approveAuthority':{const {action,...request}=input;const value=registry.ownerApprovalReceipt(actor,request,action==='memory.receivers.approveAuthority',connectionDigest);return value?{kind:'memory_receiver',value:memoryOwnerReceiver(value)}:null;}
    case 'memory.receivers.revoke':{const value=registry.ownerRevocationReceipt(actor,connectionId,input);return value?{kind:'memory_receiver_revoked',...value}:null;}
    case 'memory.sources.prepare':{const value=sources.ownerPreparationReceipt(actor,connectionId,input.input,originalExpected);return value?{kind:'memory_source',value}:null;}
    case 'memory.sources.bind':{const {action,...request}=input;void action;const value=sources.ownerBindingReceipt(actor,connectionId,request);return value?{kind:'memory_source_bound',...value}:null;}
   }
  },
  execute:async(actor,input)=>await personalMemoryOwner(memory,actor,input) as PersonalMemoryMutationResult,
 },now);
}
/** Closed ordinary Owner entry. Direct mutations cannot bypass its journal. */
export async function memoryOwnerRequest(memory:Memory&{ownerIntents:PersonalMemoryOwnerIntents},actor:IntegrationActor,input:PersonalMemoryOwnerRequest):Promise<PersonalMemoryOwnerResult>{
 const journal=memory.ownerIntents;
 switch(input.action){
  case 'memory.intents.stage':return{kind:'memory_intent',value:await journal.stage(actor,input.id,input.connectionId,input.input)};
  case 'memory.intents.reconcile':return{kind:'memory_intent',value:await journal.reconcile(actor,input.id)};
  case 'memory.intents.lookup':{const value=await journal.lookup(actor,input.id);return value?{kind:'memory_intent',value}:{kind:'memory_intent_absent',id:input.id};}
  case 'memory.intents.get':return{kind:'memory_intent',value:await journal.get(actor,input.id)};
  case 'memory.intents.list':return{kind:'memory_intents',...await journal.list(actor,input.connectionId,input.after)};
  case 'memory.intents.execute':case 'memory.intents.cancel':return{kind:'memory_intent',value:await journal[input.action==='memory.intents.execute'?'execute':'cancel'](actor,input.id,input.expectedRevision)};
  case 'memory.receivers.list':case 'memory.keys.list':case 'memory.sources.list':case 'memory.sources.get':return personalMemoryOwner(memory,actor,input);
  default:throw new HostError('INVALID_REQUEST');
 }
}
