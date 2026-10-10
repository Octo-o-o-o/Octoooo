import {randomBytes,randomUUID} from 'node:crypto';
import {jcsDigest,jcsSerialize,type PersonalContextPeerIdentity} from './transport-contracts.js';
import {PERSONAL_CONTEXT_BUSINESS_PROTOCOL,PERSONAL_CONTEXT_BUSINESS_SCHEMA_DIGEST,PERSONAL_CONTEXT_BUSINESS_CAPABILITIES,personalBusinessHelloSchema,personalBusinessHelloResponseSchema,personalBusinessRequestSchema,personalBusinessResponseSchema,type PersonalBusinessQuery} from './business-v2-contracts.js';
import type {PersonalContextWindowsTransport} from './windows-transport.js';
/** 协商固定v2后一次串行请求；失联、未知和超时均关闭原会话，不重放。 */
export class SaydoBusinessClient {
 private negotiated=false;private busy=false;private stopped=false;private count=0;private readonly identity:PersonalContextPeerIdentity;
 constructor(private readonly transport:PersonalContextWindowsTransport,identity:PersonalContextPeerIdentity,private readonly assertCurrent:()=>void){this.identity=structuredClone(identity);}
 private current(){if(this.stopped)throw Error('saydo_business_closed');this.assertCurrent();}
 async negotiate(writer:(write:()=>void)=>void){
  if(this.negotiated||this.busy)throw Error('saydo_business_negotiation_used');this.busy=true;
  try{this.current();const hello=personalBusinessHelloSchema.parse({protocol:PERSONAL_CONTEXT_BUSINESS_PROTOCOL,version:2,type:'negotiate',identity:this.identity,nonce:randomBytes(32).toString('base64url'),schemaDigest:PERSONAL_CONTEXT_BUSINESS_SCHEMA_DIGEST,capabilities:PERSONAL_CONTEXT_BUSINESS_CAPABILITIES});
   await this.transport.send(personalBusinessHelloSchema,hello,write=>{this.current();writer(()=>{this.current();write();});});
   const response=await this.transport.receive(personalBusinessHelloResponseSchema);this.current();
   if(jcsSerialize(response)!==jcsSerialize({...hello,type:'negotiated'}))throw Error('saydo_business_negotiation_mismatch');this.negotiated=true;
  }catch(error){await this.fail(error);}finally{this.busy=false;}
 }
 async request(query:PersonalBusinessQuery,writer:(write:()=>void)=>void){
  if(!this.negotiated||this.busy||this.count>=8)throw Error('saydo_business_session_unavailable');this.busy=true;this.count++;
  const deadline=performance.now()+30000;let last=performance.now();const guard=()=>{this.current();const now=performance.now();if(now<last||now>=deadline)throw Error('saydo_business_expired');last=now;};
  const timer=setTimeout(()=>{this.stopped=true;void this.transport.close().catch(()=>{});},30000);timer.unref();
  try{guard();const request=personalBusinessRequestSchema.parse({protocol:PERSONAL_CONTEXT_BUSINESS_PROTOCOL,version:2,type:'request',requestId:randomUUID(),identity:this.identity,query});
   await this.transport.send(personalBusinessRequestSchema,request,write=>{guard();writer(()=>{guard();write();});});
   const response=await this.transport.receive(personalBusinessResponseSchema);guard();
   if(response.requestId!==request.requestId||response.queryDigest!==jcsDigest(query)||jcsSerialize(response.identity)!==jcsSerialize(this.identity))throw Error('saydo_business_response_binding');return response.result;
  }catch(error){return await this.fail(error);}finally{clearTimeout(timer);this.busy=false;}
 }
 private async fail(error:unknown):Promise<never>{this.stopped=true;try{await this.transport.close();}catch(cleanup){throw new AggregateError([error,cleanup],'saydo_business_close_failed',{cause:cleanup});}throw error;}
 async close(){this.stopped=true;await this.transport.close();}
}
