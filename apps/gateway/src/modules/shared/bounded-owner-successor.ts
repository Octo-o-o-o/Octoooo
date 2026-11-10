import {closedObject,HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';

/** Private owner authorization. This is neither a wire command nor human-presence proof. */
export interface BoundedOwnerSuccessorPermit {
  format:'anyvia.bounded-owner-successor/1';permitId:string;connectionId:string;bindingsDigest:string;
  original:{goalDigest:string;goalClaimDigest:string;authorizationDigest:string;operationId:string;taskId:string;runId:string;effectId:string;scopeGrantId:string};
  candidate:{anyviaSourceDigest:string;anyviaRuntimeDigest:string;nativeSourceDigest:string;nativeRuntimeDigest:string};
  approval:{kind:'explicit_owner_chat';threadId:string;turnId:string;text:string;textDigest:string;approvedAt:number;maximumNewTasks:1;maximumProviderAttempts:1;additionalCostMicros:'0'|'20000'};
  operationId:string;issuedAt:number;expiresAt:number;maxCostMicros:'20000';
}
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const opaque=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=256&&!/\s/u.test(v)&&Array.from(v).every(c=>c.codePointAt(0)!>=32);
const digest=(v:unknown)=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v);

export function decodeBoundedOwnerSuccessorPermit(value:unknown):BoundedOwnerSuccessorPermit {
  const p=closedObject(value,['format','permitId','connectionId','bindingsDigest','original','candidate','approval','operationId','issuedAt','expiresAt','maxCostMicros']);
  const o=closedObject(p.original,['goalDigest','goalClaimDigest','authorizationDigest','operationId','taskId','runId','effectId','scopeGrantId']);
  const c=closedObject(p.candidate,['anyviaSourceDigest','anyviaRuntimeDigest','nativeSourceDigest','nativeRuntimeDigest']);
  const a=closedObject(p.approval,['kind','threadId','turnId','text','textDigest','approvedAt','maximumNewTasks','maximumProviderAttempts','additionalCostMicros']);
  if(p.format!=='anyvia.bounded-owner-successor/1'||!uuid(p.permitId)||!uuid(p.operationId)||!opaque(p.connectionId)||!digest(p.bindingsDigest)||!Object.entries(o).every(([k,v])=>k.endsWith('Digest')?digest(v):opaque(v))||!Object.values(c).every(digest)||a.kind!=='explicit_owner_chat'||!uuid(a.threadId)||!uuid(a.turnId)||typeof a.text!=='string'||a.text.length<1||a.text.length>8192||a.textDigest!==integrationDigest(a.text)||!Number.isSafeInteger(a.approvedAt)||!Number.isSafeInteger(p.issuedAt)||!Number.isSafeInteger(p.expiresAt)||Number(a.approvedAt)<0||Number(a.approvedAt)>Number(p.issuedAt)||Number(p.issuedAt)>=Number(p.expiresAt)||Number(p.expiresAt)-Number(p.issuedAt)>2700000||a.maximumNewTasks!==1||a.maximumProviderAttempts!==1||!['0','20000'].includes(String(a.additionalCostMicros))||p.maxCostMicros!=='20000'||p.operationId===o.operationId)throw new HostError('AUTH_REVOKED');
  return structuredClone(p) as unknown as BoundedOwnerSuccessorPermit;
}
