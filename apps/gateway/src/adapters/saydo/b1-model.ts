import {lookup} from 'node:dns/promises';
import {request,type RequestOptions} from 'node:https';
import type {TLSSocket} from 'node:tls';
import type {IncomingMessage} from 'node:http';
import {publicRelayAddress} from '../opencode-model-relay.js';
import {assertOpenCodeModelTarget,type OpenCodeModelTarget} from '../../modules/shared/opencode-model-target.js';
/** 一轮B1文本API；无工具、持久会话、重试或重定向。credential仅由部署配置提供。 */
export class SaydoB1Model {
 constructor(readonly target:OpenCodeModelTarget,private readonly credential:()=>string){}
 protected async destination():Promise<RequestOptions>{const all=await lookup('api.anthropic.com',{all:true,verbatim:true});if(!all.length||all.some(x=>!publicRelayAddress(x.address)))throw Error('saydo_model_address');const selected=all[0]!;return {hostname:'api.anthropic.com',port:443,servername:'api.anthropic.com',rejectUnauthorized:true,lookup:(_host,_options,done)=>done(null,selected.address,selected.family)};}
 body(input:{system:string;prompt:string;maxOutputTokens:number}){assertOpenCodeModelTarget(this.target,Date.now());if(typeof input.system!=='string'||Buffer.byteLength(input.system)>65536||typeof input.prompt!=='string'||!input.prompt.trim()||Buffer.byteLength(input.prompt)>32768||!Number.isSafeInteger(input.maxOutputTokens)||input.maxOutputTokens<1||input.maxOutputTokens>Math.min(4096,this.target.billing.maxOutputTokens))throw Error('saydo_model_request_bound');return Buffer.from(JSON.stringify({model:this.target.modelId,max_tokens:input.maxOutputTokens,system:input.system,messages:[{role:'user',content:input.prompt}],stream:true}));}
 async run(body:Buffer,writer:(write:()=>void)=>void,guard:()=>void,signal:AbortSignal):Promise<string>{
  const parsed=JSON.parse(body.toString('utf8')) as {system:string;messages:Array<{role:string;content:string}>;max_tokens:number;model:string;stream:boolean};
  if(Object.keys(parsed).sort().join()!=='max_tokens,messages,model,stream,system'||!Array.isArray(parsed.messages)||parsed.messages.length!==1||Object.keys(parsed.messages[0]??{}).sort().join()!=='content,role'||parsed.messages[0]?.role!=='user'||parsed.model!==this.target.modelId||parsed.stream!==true)throw Error('saydo_model_request_shape');
  const expected=this.body({system:parsed.system,prompt:parsed.messages[0]!.content,maxOutputTokens:parsed.max_tokens});try{if(!body.equals(expected))throw Error('saydo_model_request_changed');}finally{expected.fill(0);}
  guard();signal.throwIfAborted();const local=new AbortController(),abort=()=>local.abort();signal.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,20000);timer.unref();let upstream:ReturnType<typeof request>|undefined;
  try{const destination=await this.destination();guard();signal.throwIfAborted();assertOpenCodeModelTarget(this.target,Date.now());const key=this.credential();if(typeof key!=='string'||key.length<8||key.length>8192||/[\r\n]/.test(key))throw Error('saydo_model_credential');
   upstream=request({...destination,path:'/v1/messages',method:'POST',agent:false,signal:local.signal,headers:{'x-api-key':key,'anthropic-version':'2023-06-01','content-type':'application/json','content-length':body.length}});upstream.setTimeout(10000,()=>upstream!.destroy(Error('saydo_model_idle')));
   const pending=new Promise<IncomingMessage>((resolve,reject)=>{upstream!.once('response',resolve);upstream!.once('error',reject);});void pending.catch(()=>{});
   await new Promise<void>((resolve,reject)=>{upstream!.once('error',reject);upstream!.once('socket',socket=>{const tls=socket as TLSSocket;tls.once('secureConnect',()=>{if(!tls.authorized)reject(Error('saydo_model_tls'));else resolve();});});});
   writer(()=>{guard();signal.throwIfAborted();local.signal.throwIfAborted();assertOpenCodeModelTarget(this.target,Date.now());upstream!.end(body);});
   const response=await pending;if(response.statusCode!==200||!response.headers['content-type']?.startsWith('text/event-stream'))throw Error('saydo_model_response');
   const decoder=new TextDecoder('utf-8',{fatal:true});let buffer='',output='',bytes=0,ended=false,started=false,complete=false,blockOpen=false,blockIndex=0;
   const processEvent=(event:string)=>{const lines=event.split('\n'),data=lines.filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');if(!data)return;const x=JSON.parse(data) as {type?:string;index?:number;delta?:{type?:string;text?:string;stop_reason?:string};message?:{model?:string;type?:string;content?:unknown[]};content_block?:{type?:string;text?:string}};
    const named=lines.find(x=>x.startsWith('event:'))?.slice(6).trim();if(named&&named!==x.type)throw Error('saydo_model_event_binding');
    if(ended||x.type==='error')throw Error('saydo_model_after_stop');if(x.type==='ping')return;
    if(x.type==='message_start'){if(started||x.message?.model!==this.target.modelId||x.message.type!=='message'||!Array.isArray(x.message.content)||x.message.content.length!==0)throw Error('saydo_model_identity');started=true;return;}
    if(!started)throw Error('saydo_model_before_start');
    if(x.type==='content_block_start'){if(complete||blockOpen||blockIndex>=32||x.index!==blockIndex||x.content_block?.type!=='text'||x.content_block.text!=='')throw Error('saydo_model_nontext');blockOpen=true;}
    else if(x.type==='content_block_delta'){if(complete||!blockOpen||x.index!==blockIndex||x.delta?.type!=='text_delta'||typeof x.delta.text!=='string')throw Error('saydo_model_nontext');output+=x.delta.text;if(Buffer.byteLength(output)>16384)throw Error('saydo_model_output_bound');}
    else if(x.type==='content_block_stop'){if(complete||!blockOpen||x.index!==blockIndex)throw Error('saydo_model_block_stop');blockOpen=false;blockIndex++;}
    else if(x.type==='message_delta'){if(complete||blockOpen||blockIndex===0||x.delta?.stop_reason!=='end_turn')throw Error('saydo_model_incomplete');complete=true;}
    else if(x.type==='message_stop'){if(!complete||blockOpen)throw Error('saydo_model_incomplete');ended=true;}
    else throw Error('saydo_model_event');
   };
   for await(const chunk of response){guard();signal.throwIfAborted();bytes+=Buffer.byteLength(chunk);if(bytes>262144)throw Error('saydo_model_response_bound');buffer+=decoder.decode(chunk,{stream:true});buffer=buffer.replace(/\r\n/g,'\n');let end:number;while((end=buffer.indexOf('\n\n'))>=0){processEvent(buffer.slice(0,end));buffer=buffer.slice(end+2);}if(buffer.length>32768)throw Error('saydo_model_frame_bound');}
   buffer+=decoder.decode();if(buffer.trim())processEvent(buffer);guard();if(!started||!ended||!output.trim())throw Error('saydo_model_incomplete');return output;
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);local.abort();upstream?.destroy();body.fill(0);}
 }
}
