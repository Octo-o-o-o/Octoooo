import {createHash} from 'node:crypto';
import type {DataPrincipal} from './data-principal.js';
import type {OpenCodeExecutionBinding} from './opencode-invocation-types.js';
import {assertOpenCodeModelTarget,openCodeTargetDigest} from './opencode-model-target.js';
import {ClientError} from './client-error.js';
interface Entry {principal:DataPrincipal;binding:OpenCodeExecutionBinding;assertCurrent:()=>void}
const entries=new Map<string,Entry>();
const denied=():never=>{throw new ClientError('Owned model recipient is unavailable',422);};
/** Internal runtime registration only, after native policy/readiness proof. No HTTP registration API. */
export function publishOwnedProviderMedia(binding:OpenCodeExecutionBinding,assertCurrent:()=>void):()=>void {
 assertCurrent();if(!binding.modelTarget||binding.policy.networkDisabled||!binding.policy.builtInToolsDisabled)denied();
 const target=binding.modelTarget!;assertOpenCodeModelTarget(target,Date.now());if(binding.policy.networkRecipientDigest!==openCodeTargetDigest(target))denied();
 for(const [id,e] of entries)try{e.assertCurrent();}catch{entries.delete(id);}
 if(entries.size>=64)throw new ClientError('Owned recipient capacity reached',429);
 const id='provider-media:'+createHash('sha256').update(JSON.stringify([binding.hostId,binding.connectionId,binding.instanceEpoch,openCodeTargetDigest(target)])).digest('hex');
 const principal:DataPrincipal={id,revision:binding.connectionRevision,locality:'remote',providerId:target.providerId,installationId:binding.instanceEpoch,hostKeyId:target.credentialReferenceDigest,hostId:binding.hostId,connectionId:binding.connectionId,sessionId:binding.instanceEpoch,audience:target.origin+target.path};
 const entry={principal:structuredClone(principal),binding:structuredClone(binding),assertCurrent};if(entries.has(id))denied();entries.set(id,entry);
 return()=>{if(entries.get(id)===entry)entries.delete(id);};
}
export function resolveOwnedProviderMedia(id:string):DataPrincipal {const e=entries.get(id);if(!e) return denied();e.assertCurrent();assertOpenCodeModelTarget(e.binding.modelTarget!,Date.now());return structuredClone(e.principal);}
export function ownedProviderMediaBinding(id:string):OpenCodeExecutionBinding {resolveOwnedProviderMedia(id);return structuredClone(entries.get(id)!.binding);}
export function listOwnedProviderMedia():DataPrincipal[]{const result:DataPrincipal[]=[];for(const id of entries.keys())try{result.push(resolveOwnedProviderMedia(id));}catch{entries.delete(id);}return result;}
