import {integrationOpaqueToken} from '@anyvia/contracts/integration-digest';
import type {PersonalMemoryOwnerRequest,PersonalMemoryDirectRequest,PersonalMemoryMutation} from '@anyvia/contracts/personal-execution';
import {assertOnlyKeys,HttpError,requireObject,requireText} from './validation.js';

/** Parse a closed presentation request, not a new grant/compiler. */
function parseDirectMemory(body:Record<string,unknown>,action:string):PersonalMemoryDirectRequest{
 const keys=(...fields:string[])=>assertOnlyKeys(body,['action','expected','csrf',...fields]);
 const text=(name:string)=>requireText(body[name],name,256);
 const integer=(name:string,min=0)=>{const value=body[name];if(!Number.isSafeInteger(value)||Number(value)<min)throw new HttpError(400,'Memory 请求整数无效');return Number(value);};
 const after=()=>body.after===null?null:text('after');
 if(action==='memory.receivers.list'||action==='memory.sources.list'){keys('connectionId','after');return{action,connectionId:text('connectionId'),after:after()};}
 if(action==='memory.receivers.approve'||action==='memory.receivers.approveAuthority'){keys('connectionId','operationId','registeredRecipientId','expectedRevision');return{action,connectionId:text('connectionId'),operationId:text('operationId'),registeredRecipientId:integrationOpaqueToken(body.registeredRecipientId),expectedRevision:integer('expectedRevision')};}
 if(action==='memory.receivers.revoke'){keys('id','expectedRevision','operationId');return{action,id:text('id'),expectedRevision:integer('expectedRevision',1),operationId:text('operationId')};}
 if(action==='memory.keys.list'){keys('spaceId','after');return{action,spaceId:text('spaceId'),after:after()};}
 if(action==='memory.keys.create'){keys('operationId','spaceId','notAfter');return{action,operationId:text('operationId'),spaceId:text('spaceId'),notAfter:integer('notAfter')};}
 if(action==='memory.keys.revoke'){keys('id','expectedRevision');return{action,id:text('id'),expectedRevision:integer('expectedRevision',1)};}
 if(action==='memory.sources.get'){keys('connectionId','operationId');return{action,connectionId:text('connectionId'),operationId:text('operationId')};}
 if(action==='memory.sources.prepare'){
  keys('input');const input=requireObject(body.input);assertOnlyKeys(input,['operationId','spaceId','hostPrincipalId','modelPrincipalId','entries']);
  if(!Array.isArray(input.entries)||input.entries.length<1||input.entries.length>100)throw new HttpError(400,'Memory 准备条目无效');
  const entries=input.entries.map(value=>{const e=requireObject(value);assertOnlyKeys(e,['recordId','hostContextId','modelContextId']);return{recordId:requireText(e.recordId,'recordId',128),hostContextId:requireText(e.hostContextId,'hostContextId',128),modelContextId:requireText(e.modelContextId,'modelContextId',128)};});
  return{action,input:{operationId:requireText(input.operationId,'operationId',128),spaceId:requireText(input.spaceId,'spaceId',128),hostPrincipalId:requireText(input.hostPrincipalId,'hostPrincipalId',128),modelPrincipalId:requireText(input.modelPrincipalId,'modelPrincipalId',128),entries}};
 }
 if(action==='memory.sources.bind'){
  keys('operationId','sourceAccessRef','principalId','contextId','use','expectedRevision');const use=body.use;
  if(use!=='query'&&use!=='read'&&use!=='host_transfer'&&use!=='model_send'&&use!=='capture'&&use!=='review'&&use!=='apply'&&use!=='forget')throw new HttpError(400,'Memory 单项用途无效');
  return{action,operationId:text('operationId'),sourceAccessRef:text('sourceAccessRef'),principalId:text('principalId'),contextId:text('contextId'),use,expectedRevision:integer('expectedRevision',1)};
 }
 throw new HttpError(400,'未知 Memory 管理请求');
}

const reads=new Set(['memory.receivers.list','memory.keys.list','memory.sources.list','memory.sources.get']);
export function parsePersonalMemoryOwner(body:Record<string,unknown>,action:string):PersonalMemoryOwnerRequest{
 if(reads.has(action))return parseDirectMemory(body,action) as Exclude<PersonalMemoryDirectRequest,PersonalMemoryMutation>;
 const keys=(...names:string[])=>assertOnlyKeys(body,['action','expected','csrf',...names]);
 const id=(name:string)=>requireText(body[name],name,128);
 if(action==='memory.intents.stage'){
  keys('id','connectionId','input');const input=requireObject(body.input),name=requireText(input.action,'action',128);
  if(reads.has(name)||Object.hasOwn(input,'expected')||Object.hasOwn(input,'csrf'))throw new HttpError(400,'Memory 意图必须是原操作');
  const mutation=parseDirectMemory(input,name) as PersonalMemoryMutation;
  return{action,id:id('id'),connectionId:id('connectionId'),input:mutation};
 }
 if(action==='memory.intents.list'){keys('connectionId','after');return{action,connectionId:id('connectionId'),after:body.after===null?null:id('after')};}
 if(action==='memory.intents.lookup'||action==='memory.intents.get'||action==='memory.intents.reconcile'){keys('id');return{action,id:id('id')};}
 if(action==='memory.intents.execute'||action==='memory.intents.cancel'){
  keys('id','expectedRevision');if(!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<1)throw new HttpError(400,'Memory 意图版本无效');
  return{action,id:id('id'),expectedRevision:Number(body.expectedRevision)};
 }
 throw new HttpError(400,'Memory 修改必须先保存原意图');
}
