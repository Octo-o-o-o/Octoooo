import {parsePersonalA2AOwner} from './personal-integration-a2a-owner-http.js';
import {OWNER_INTEGRATION_CONTROLS} from '@anyvia/contracts/personal-execution';
import type {IncomingMessage} from 'node:http';
import {HostError} from '@anyvia/contracts/host';
import {integrationOpaqueToken} from '@anyvia/contracts/integration-digest';
import type {PersonalIntegrationDraft,PersonalIntegrationLoopCreationDraft,PersonalIntegrationOwnerRequest,PersonalIntegrationPairingInput} from '@anyvia/contracts/personal-execution';
import type {PersonalExecutionRuntime} from './personal-execution.js';
import {assertOnlyKeys,HttpError,requireObject,requireText} from './validation.js';
import {parsePersonalWriteBoundary} from './personal-write-boundary-http.js';
import {parsePersonalMemoryOwner} from './personal-integration-memory-owner-http.js';
import type {PrivatePairingOwnerRequest} from './personal-integration-owner-private.js';

/** Structural parsing only. The Original command decoder and permission
 * service validate every operation/payload before staging any intent. */
function draft(value:unknown):PersonalIntegrationDraft{
  const row=requireObject(value);assertOnlyKeys(row,['operationId','connectionId','workspaceId','operation','objectId','expectedRevision','payload','deadline']);
  if(!Number.isSafeInteger(row.deadline)||Number(row.deadline)<0)throw new HttpError(400,'命令截止时间无效');
  const nativeId=(value:unknown)=>value===null?null:integrationOpaqueToken(value);
  return{operationId:requireText(row.operationId,'operationId',256),connectionId:requireText(row.connectionId,'connectionId',256),workspaceId:nativeId(row.workspaceId),operation:requireText(row.operation,'operation',128) as PersonalIntegrationDraft['operation'],objectId:nativeId(row.objectId),expectedRevision:row.expectedRevision===null?null:requireText(row.expectedRevision,'expectedRevision',256),payload:requireObject(row.payload) as PersonalIntegrationDraft['payload'],deadline:Number(row.deadline)};
}
export async function personalIntegrationOwnerHttp(body:Record<string,unknown>,context:{service:PersonalExecutionRuntime;request:IncomingMessage;bearer:string;origin:string;owner():void;reply(status:number,value:unknown):void}):Promise<boolean>{
  if(typeof body.action!=='string'||!body.action.startsWith('integration.'))return false;
  const action=body.action.slice('integration.'.length);let input:PersonalIntegrationOwnerRequest|PrivatePairingOwnerRequest;
  if(action==='pairing.renewal.get'){
    assertOnlyKeys(body,['action','expected','csrf','setupId','connectionId']);input={action,setupId:requireText(body.setupId,'setupId',128),connectionId:requireText(body.connectionId,'connectionId',128)};
  }else if(action==='pairing.renewal.prepare'||action==='pairing.renewal.reconcile'){
    assertOnlyKeys(body,['action','expected','csrf','setupId','connectionId','operationId','grantExpiresAt','approvalDigest','context','confirmed','dispositionDigest']);
    if(action==='pairing.renewal.prepare'&&body.confirmed!==true||!Number.isSafeInteger(body.grantExpiresAt))throw new HostError('AUTH_REVOKED');
    const dispositionDigest=body.dispositionDigest===undefined?undefined:requireText(body.dispositionDigest,'dispositionDigest',80);
    if(dispositionDigest!==undefined&&!/^sha256:[0-9a-f]{64}$/.test(dispositionDigest))throw new HostError('INVALID_REQUEST');
    const request={setupId:requireText(body.setupId,'setupId',128),connectionId:requireText(body.connectionId,'connectionId',128),operationId:requireText(body.operationId,'operationId',128),grantExpiresAt:Number(body.grantExpiresAt),approvalDigest:requireText(body.approvalDigest,'approvalDigest',80),context:requireObject(body.context),...(dispositionDigest===undefined?{}:{dispositionDigest})};
    input=action==='pairing.renewal.prepare'?{action,...request,confirmed:true}:{action,...request};
  }else if(action==='pairing.task.get'){
    assertOnlyKeys(body,['action','expected','csrf','setupId','connectionId']);input={action,setupId:requireText(body.setupId,'setupId',128),connectionId:requireText(body.connectionId,'connectionId',128)};
  }else if(action==='pairing.task.authorize'){
    assertOnlyKeys(body,['action','expected','csrf','setupId','connectionId','input','dispositionDigest','confirmed']);if(body.confirmed!==true)throw new HostError('AUTH_REVOKED');
    input={action,setupId:requireText(body.setupId,'setupId',128),connectionId:requireText(body.connectionId,'connectionId',128),input:requireObject(body.input)as unknown as PersonalIntegrationPairingInput,dispositionDigest:requireText(body.dispositionDigest,'dispositionDigest',80),confirmed:true};
  }else if(action==='pairing.prepare'){
    assertOnlyKeys(body,['action','expected','csrf','input']);input={action,input:requireObject(body.input) as unknown as PersonalIntegrationPairingInput};
  }else if(action==='pairing.reprepare'){
    assertOnlyKeys(body,['action','expected','csrf','setupId','input']);input={action,setupId:requireText(body.setupId,'setupId',128),input:requireObject(body.input) as unknown as PersonalIntegrationPairingInput};
  }else if(action==='pairing.import'||action==='pairing.disposition.import'){
    assertOnlyKeys(body,['action','expected','csrf','setupId','file']);input={action,setupId:requireText(body.setupId,'setupId',128),file:requireObject(body.file)};
  }else if(action==='pairing.resume'||action==='pairing.get'){
    assertOnlyKeys(body,['action','expected','csrf','setupId']);input={action,setupId:requireText(body.setupId,'setupId',128)};
  }else if(action==='pairing.list'){
    assertOnlyKeys(body,['action','expected','csrf','after']);input={action,after:body.after===null?null:requireText(body.after,'after',128)};
  }else if(action==='auth.prepare'||action==='auth.renew'||action==='command.submit'){
    assertOnlyKeys(body,['action','expected','csrf','draft']);const value=draft(body.draft);if(action==='command.submit'&&(OWNER_INTEGRATION_CONTROLS as readonly string[]).includes(value.operation))throw new HostError('INVALID_REQUEST');input={action,draft:value};
  }else if(action==='control.prepare'){
    assertOnlyKeys(body,['action','expected','csrf','input']);const value=requireObject(body.input);assertOnlyKeys(value,['action','draft']);if(value.action!=='command.submit'&&value.action!=='loop.create')throw new HostError('INVALID_REQUEST');input={action,input:value.action==='loop.create'?{action:value.action,draft:draft(value.draft) as unknown as PersonalIntegrationLoopCreationDraft}:{action:value.action,draft:draft(value.draft)}};
  }else if(action==='control.get'||action==='control.preview'){
    assertOnlyKeys(body,['action','expected','csrf','connectionId']);input={action,connectionId:requireText(body.connectionId,'connectionId',256)};
  }else if(action==='control.reconcile'){
    assertOnlyKeys(body,['action','expected','csrf','connectionId','id']);input={action,connectionId:requireText(body.connectionId,'connectionId',256),id:requireText(body.id,'id',256)};
  }else if(action==='control.execute'||action==='control.cancel'||action==='control.authenticate'||action==='control.renewAuthentication'){
    assertOnlyKeys(body,['action','expected','csrf','connectionId','id','expectedRevision']);if(!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<1)throw new HostError('INVALID_REQUEST');input={action,connectionId:requireText(body.connectionId,'connectionId',256),id:requireText(body.id,'id',256),expectedRevision:Number(body.expectedRevision)};
  }else if(action==='auth.confirm'){
    assertOnlyKeys(body,['action','expected','csrf','challengeId','proofRef']);input={action,challengeId:requireText(body.challengeId,'challengeId',128),proofRef:requireText(body.proofRef,'proofRef',128)};
  }else if(action==='operation.list'){
    assertOnlyKeys(body,['action','expected','csrf','connectionId','after']);input={action,connectionId:requireText(body.connectionId,'connectionId',256),after:body.after===null?null:requireText(body.after,'after',128)};
  }else if(action==='operation.get'||action==='operation.result'){
    assertOnlyKeys(body,['action','expected','csrf','connectionId','operationId']);input={action,connectionId:requireText(body.connectionId,'connectionId',256),operationId:requireText(body.operationId,'operationId',256)};
  }else if(action.startsWith('a2a.'))input=parsePersonalA2AOwner(body,action);
  else if(action.startsWith('memory.'))input=parsePersonalMemoryOwner(body,action);
  else throw new HostError('INVALID_REQUEST');
  await context.service.ownerIntegration(context.bearer,requireText(body.csrf,'csrf',128),context.origin,parsePersonalWriteBoundary(body.expected),context.request.headers.cookie,input,result=>{context.owner();context.reply(200,result);});return true;
}
