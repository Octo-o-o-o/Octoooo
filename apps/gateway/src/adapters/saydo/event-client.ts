import {randomUUID} from 'node:crypto';
import {PERSONAL_CONTEXT_PROTOCOL,jcsDigest,jcsSerialize,type PersonalContextPeerIdentity} from './transport-contracts.js';
import {eventRequestSchema,eventResponseSchema,type PersonalContextEventPollQuery,type PersonalContextEventAckQuery,type PersonalContextEventPollResult,type PersonalContextEventAckResult} from './event-contracts.js';
import type {PersonalContextWindowsTransport} from './windows-transport.js';
/** 只接精确原事件poll/ACK；unknown不要求源重传正文。 */
export class SaydoEventClient {
 private busy=false;private stopped=false;private count=0;private readonly identity:PersonalContextPeerIdentity;
 constructor(private readonly transport:PersonalContextWindowsTransport,identity:PersonalContextPeerIdentity,private readonly assertCurrent:()=>void){this.identity=structuredClone(identity);}
 async poll(query:PersonalContextEventPollQuery,writer:(commit:()=>void)=>void):Promise<PersonalContextEventPollResult>{const r=await this.request(query,writer);if(r.method!=='event/poll')throw Error('saydo_event_response_method');return r.result;}
 async ack(query:PersonalContextEventAckQuery,writer:(commit:()=>void)=>void):Promise<PersonalContextEventAckResult>{const r=await this.request(query,writer);if(r.method!=='event/ack')throw Error('saydo_event_response_method');return r.result;}
 private async request(query:PersonalContextEventPollQuery|PersonalContextEventAckQuery,writer:(commit:()=>void)=>void){
  if(this.stopped||this.busy||this.count>=256)throw Error('saydo_event_session_unavailable');this.busy=true;this.count++;
  const start=performance.now(),deadline=start+30000;let last=start;
  const guard=()=>{const t=performance.now();if(this.stopped||!Number.isFinite(t)||t<last||t>=deadline)throw Error('saydo_event_request_expired');last=t;this.assertCurrent();const after=performance.now();if(!Number.isFinite(after)||after<last||after>=deadline)throw Error('saydo_event_request_expired');last=after;};
  const timer=setTimeout(()=>{this.stopped=true;void this.transport.close().catch(()=>{});},30000);timer.unref();
  try{
   guard();const request=eventRequestSchema.parse({protocol:PERSONAL_CONTEXT_PROTOCOL,version:1,type:'request',requestId:randomUUID(),identity:this.identity,query});
   await this.transport.send(eventRequestSchema,request,commit=>{guard();writer(()=>{guard();commit();});});guard();
   const response=await this.transport.receive(eventResponseSchema);guard();
   if(response.method!==query.method||response.requestId!==request.requestId||response.queryDigest!==jcsDigest(request.query)||jcsSerialize(response.identity)!==jcsSerialize(this.identity))throw Error('saydo_event_response_binding');
   const result=response.result;
   if(response.method==='event/poll'){
    const r=response.result,m=r.kind==='effect'?r.effect.payload:r;
    if(m.mappingId!==query.mappingId||m.mappingRevision!==query.mappingRevision||m.streamEpoch!==query.streamEpoch)throw Error('saydo_event_mapping_response');
   }else{
    if(query.method!=='event/ack')throw Error('saydo_event_response_method');
    const {method,...expected}=query;void method;if(jcsSerialize(result)!==jcsSerialize({...expected,state:'acknowledged'}))throw Error('saydo_event_ack_response');
   }
   return response;
  }catch(error){this.stopped=true;try{await this.transport.close();}catch(cleanup){throw new AggregateError([error,cleanup],'saydo_event_close_failed',{cause:cleanup});}throw error;}
  finally{clearTimeout(timer);this.busy=false;}
 }
 async close(){this.stopped=true;await this.transport.close();}
}
