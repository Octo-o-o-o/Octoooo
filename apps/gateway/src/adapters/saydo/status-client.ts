import {randomUUID} from 'node:crypto';
import {jcsDigest,jcsSerialize,PERSONAL_CONTEXT_PROTOCOL,type PersonalContextPeerIdentity} from './transport-contracts.js';
import {saydoOperationQuerySchema,saydoStatusRequestSchema,saydoStatusResponseSchema,type SaydoOperationQuery,type SaydoOperationStatus} from './business-contracts.js';
import type {PersonalContextWindowsTransport} from './windows-transport.js';
/** 当前只读对账客户端；not_found/unknown 永远不触发业务重放。 */
export class SaydoStatusClient {
 private busy=false;private stopped=false;private requests=0;
 private readonly identity:PersonalContextPeerIdentity;
 constructor(private readonly transport:PersonalContextWindowsTransport,identity:PersonalContextPeerIdentity,private readonly assertCurrent:()=>void){this.identity=structuredClone(identity);}
 async query(input:SaydoOperationQuery,finalWriter:(commit:()=>void)=>void):Promise<SaydoOperationStatus>{
  if(this.stopped||this.busy||this.requests>=256)throw Error('saydo_status_session_unavailable');
  this.busy=true;this.requests++;
  const start=performance.now(),deadline=start+30000;let last=start;
  const guard=()=>{const at=performance.now();if(this.stopped||!Number.isFinite(at)||at<last||at>=deadline)throw Error('saydo_status_request_expired');last=at;this.assertCurrent();const after=performance.now();if(!Number.isFinite(after)||after<last||after>=deadline)throw Error('saydo_status_request_expired');last=after;};
  const timer=setTimeout(()=>{this.stopped=true;void this.transport.close().catch(()=>{});},30000);timer.unref();
  try{
   guard();const query=saydoOperationQuerySchema.parse(input),b=query.boundary,i=this.identity;
   if(b.installationId!==i.installationId||b.nodeId!==i.nodeId||b.connectionId!==i.connectionId||b.connectionEpoch!==i.connectionEpoch)throw Error('saydo_status_query_identity');
   const request=saydoStatusRequestSchema.parse({protocol:PERSONAL_CONTEXT_PROTOCOL,version:1,type:'request',requestId:randomUUID(),identity:i,query});
   await this.transport.send(saydoStatusRequestSchema,request,commit=>{guard();finalWriter(()=>{guard();commit();});});guard();
   const response=await this.transport.receive(saydoStatusResponseSchema);guard();
   if(response.requestId!==request.requestId||jcsSerialize(response.identity)!==jcsSerialize(i)||response.queryDigest!==jcsDigest(query)||response.result.operationId!==query.operationId||response.result.payloadDigest!==query.payloadDigest)throw Error('saydo_status_response_binding');
   return structuredClone(response.result);
  }catch(error){this.stopped=true;try{await this.transport.close();}catch(cleanup){throw new AggregateError([error,cleanup],'saydo_status_close_failed',{cause:cleanup});}throw error;}
  finally{clearTimeout(timer);this.busy=false;}
 }
 async close(){this.stopped=true;await this.transport.close();}
}
