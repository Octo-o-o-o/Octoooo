import type {DataPrincipal} from './data-principal.js';
import {type AcpExecutionBinding,validAcpExecutionPolicy} from './acp-invocation-types.js';
import {createHash} from 'node:crypto';
import {ClientError} from './client-error.js';
export interface OwnedTextBinding {spaceId:string;binding:AcpExecutionBinding}
export interface OwnedTextRegistry {list():OwnedTextBinding[];current(entry:OwnedTextBinding):AcpExecutionBinding;now():number}
const registries=new WeakMap<object,OwnedTextRegistry>();
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const unavailable=():never=>{throw new ClientError('受控文本模型接收方不可用，请重新准备独立会话',409);};
/** Registration is internal, scoped to one authoritative vault; no HTTP identity registration. */
export function registerOwnedProviderText(owner:object,registry:OwnedTextRegistry){if(registries.has(owner))throw Error('Owned text registry already attached');registries.set(owner,registry);return()=>{if(registries.get(owner)===registry)registries.delete(owner);};}
function principal(entry:OwnedTextBinding,registry:OwnedTextRegistry):DataPrincipal {
 const b=registry.current(entry),t=b.modelTarget;if(hash(b)!==hash(entry.binding)||!t||!validAcpExecutionPolicy(b,registry.now()))return unavailable();
 return {id:'provider-text:'+hash([entry.spaceId,b]),revision:b.connectionRevision,locality:'remote',providerId:t.provider,installationId:b.instanceEpoch,hostKeyId:t.accountDigest,hostId:b.hostId,connectionId:b.connectionId,sessionId:b.nativeSessionId,audience:new URL(t.origin).href};
}
export function listOwnedProviderText(owner:object):DataPrincipal[]{const r=registries.get(owner);if(!r)return [];const found=new Map<string,DataPrincipal>();for(const entry of r.list())try{const p=principal(entry,r);found.set(p.id,p);}catch{/* Expired runtime identities cannot grant access. */}return [...found.values()];}
export function ownedProviderTextBinding(owner:object,id:string):OwnedTextBinding {const r=registries.get(owner);if(!r)return unavailable();for(const entry of r.list())try{if(principal(entry,r).id===id)return structuredClone(entry);}catch{/* A stale sibling cannot authorize this identity. */}return unavailable();}
export function resolveOwnedProviderText(owner:object,id:string):DataPrincipal {const r=registries.get(owner);if(!r)return unavailable();return principal(ownedProviderTextBinding(owner,id),r);}
