import {createHash} from 'node:crypto';
import {ClientError} from './client-error.js';
import {assertOpenCodeModelTarget,type OpenCodeModelTarget} from './opencode-model-target.js';
import type {DataAttachmentSubject} from './personal-data-media.js';

/** Compiler-owned effect; not a permission or an object accepted from device JSON. */
export interface ProviderMediaEffect {
  readonly target:OpenCodeModelTarget;
  readonly prompt:string;
  readonly system:ReadonlyArray<{type:'text';text:string;cache_control?:{type:'ephemeral'}}>;
  readonly images:ReadonlyArray<DataAttachmentSubject>;
}
export interface ProviderMediaEncoding {readonly effectDigest:string;readonly encodedDigest:string;readonly byteLength:number}
const proofs=new WeakMap<object,{effect:string;body:Buffer;digest:string;target:OpenCodeModelTarget}>();
function fail():never {throw new ClientError('Media model bytes differ from the frozen effect',422);}
const hash=(b:string|Buffer)=>createHash('sha256').update(b).digest('hex');
function canonical(v:unknown):string {if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Record<string,unknown>)[k])).join(',')+'}';}
function exact(v:unknown,keys:string[]):asserts v is Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==keys.sort().join(','))fail();}
/** Strict single-turn PNG/JPEG variant. No URL, assistant history, tool, agent, audio or extra paid field. */
export function inspectProviderMediaEncoding(effect:ProviderMediaEffect,body:Buffer,time:number):ProviderMediaEncoding {
  assertOpenCodeModelTarget(effect.target,time);
  if(!effect.prompt||Buffer.byteLength(effect.prompt)>32768||effect.images.length<1||effect.images.length>8||body.length<1||body.length>24*1024*1024)fail();
  let value:unknown;try{value=JSON.parse(body.toString('utf8'));}catch{fail();}
  exact(value,['model','system','messages','stream','max_tokens','service_tier']);
  if(value.model!==effect.target.modelId||value.max_tokens!==effect.target.billing.maxOutputTokens||value.stream!==true||value.service_tier!=='standard_only'||canonical(value.system)!==canonical(effect.system))fail();
  if(!Array.isArray(value.messages)||value.messages.length!==1)fail();
  const message=value.messages[0];exact(message,['role','content']);if(message.role!=='user'||!Array.isArray(message.content)||message.content.length!==effect.images.length+1)fail();
  const text=message.content[0];exact(text,['type','text','cache_control']);if(text.type!=='text'||text.text!==effect.prompt||canonical(text.cache_control)!=='{"type":"ephemeral"}')fail();
  for(let i=0;i<effect.images.length;i++){
    const expected=effect.images[i]!,part=message.content[i+1];exact(part,['type','source']);if(part.type!=='image')fail();exact(part.source,['type','media_type','data']);
    if(!['image/png','image/jpeg'].includes(expected.mimeType)||part.source.type!=='base64'||part.source.media_type!==expected.mimeType||typeof part.source.data!=='string'||part.source.data.length>Math.ceil(expected.byteLength/3)*4)fail();
    const decoded=Buffer.from(part.source.data,'base64');try{if(decoded.toString('base64')!==part.source.data||decoded.length!==expected.byteLength||hash(decoded)!==expected.sha256)fail();}finally{decoded.fill(0);}
  }
  const frozen=canonical(effect),digest=hash(body);const proof=Object.freeze({effectDigest:hash(frozen),encodedDigest:digest,byteLength:body.length});
  proofs.set(proof,{effect:frozen,body,digest,target:structuredClone(effect.target)});return proof;
}
/** Must run inside the final synchronous authority callback, immediately before writing this same Buffer. */
export function assertProviderMediaEncoding(proof:ProviderMediaEncoding,effect:ProviderMediaEffect,body:Buffer,time:number):void {
  const held=proofs.get(proof);if(!held||held.body!==body||held.effect!==canonical(effect)||held.digest!==hash(body))fail();assertOpenCodeModelTarget(held.target,time);
}
export function releaseProviderMediaEncoding(proof:ProviderMediaEncoding):void {proofs.delete(proof);}

/** Narrow internal writer port. It does not replace the surrounding sole-Dispatch authority callback. */
export interface ProviderMediaWriter {inspect(body:Buffer,time:number):void;beforeWrite(body:Buffer,time:number):void;dispose():void}
export function providerMediaWriter(effect:ProviderMediaEffect,assertDisclosureCurrent:()=>void):ProviderMediaWriter {
 const frozen=structuredClone(effect);let proof:ProviderMediaEncoding|undefined,original:Buffer|undefined,closed=false;
 return {
  inspect(body,time){if(closed||original&&original!==body)fail();if(!proof){proof=inspectProviderMediaEncoding(frozen,body,time);original=body;}else assertProviderMediaEncoding(proof,frozen,body,time);},
  beforeWrite(body,time){if(closed||!proof||original!==body)fail();const returned:unknown=assertDisclosureCurrent();if(returned!==undefined){if(returned&&typeof returned==='object'&&'then' in returned)void Promise.resolve(returned).catch(()=>{});fail();}assertProviderMediaEncoding(proof,frozen,body,time);},
  dispose(){closed=true;if(proof)releaseProviderMediaEncoding(proof);proof=undefined;original=undefined;},
 };
}
