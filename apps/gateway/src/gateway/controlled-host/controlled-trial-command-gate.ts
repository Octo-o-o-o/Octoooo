import {connectionTrialPrompt} from '../../adapters/sqlite/connection-trial-types.js';
/** Per-exact-instance RPC gate. It grants no budget: construction requires the
 * consumed delivery's fixed effect, and every transition rechecks its authority. */
export class ControlledTrialCommandGate {
 private phase:'armed'|'thread_requested'|'thread_bound'|'turn_sent'='armed';
 private thread:string|undefined;
 constructor(private readonly effect:{modelId:string;prompt:typeof connectionTrialPrompt},private readonly current:()=>void){
  if(effect.prompt!==connectionTrialPrompt||!effect.modelId||effect.modelId.length>200)throw Error('Invalid fixed public effect');
  this.effect=Object.freeze({...effect});
 }
 bindThread(id:string){this.current();if(this.phase!=='thread_requested'||typeof id!=='string'||!id||id.length>512)throw Error('Unexpected native thread binding');this.thread=id;this.phase='thread_bound';}
 check(frame:Record<string,unknown>){
  this.current();const params=frame.params as Record<string,unknown>|undefined;
  if(!params||typeof params!=='object'||Array.isArray(params))throw Error('Invalid controlled RPC parameters');
  if(frame.method==='thread/start'){
   if(this.phase!=='armed'||Object.keys(params).sort().join(',')!=='approvalPolicy,cwd,ephemeral,model,sandbox'||params.cwd!=='/workspace'||params.model!==this.effect.modelId||params.sandbox!=='read-only'||params.approvalPolicy!=='never'||params.ephemeral!==true)throw Error('Controlled thread differs from frozen public effect');
   this.phase='thread_requested';return;
  }
  if(frame.method==='turn/start'){
   const expected={threadId:this.thread,approvalPolicy:'never',sandboxPolicy:{type:'readOnly',networkAccess:false},input:[{type:'text',text:this.effect.prompt,text_elements:[]}]};
   const canonical=(value:unknown):string=>JSON.stringify(value,(_key,item:unknown)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))):item);
   if(this.phase!=='thread_bound'||canonical(params)!==canonical(expected))throw Error('Controlled turn differs from frozen public effect');
   // A failed pipe write remains consumed. Never retry through another turn.
   this.phase='turn_sent';return;
  }
  throw Error('Operation not included in one-request public trial');
 }
}
