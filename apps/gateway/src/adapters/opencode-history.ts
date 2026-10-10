import {operationResponse} from './opencode-contract.js';
import type {OpenCodeOwnedHttp} from './opencode-owned-http.js';
/** A candidate page only. Caller must atomically persist authenticated original
 * events and cursor under its original connection/space boundary before advancing.
 * Native public-event filtering permits sequence gaps; contiguous sequence is not
 * invented. Permissions/questions are separate live snapshots, not durable history. */
export function validateHistory(sessionID:string,after:number,value:unknown){
 if(!Number.isSafeInteger(after)||after<0)throw Error('Invalid original history cursor');
 operationResponse('v2.session.history',200,value);
 const page=value as {data:Array<{id:string;type:string;durable?:{aggregateID:string;seq:number};data:{sessionID?:string;[key:string]:unknown}}>;hasMore:boolean};
 if(page.data.length>100||page.hasMore&&!page.data.length)throw Error('History page cannot make bounded progress');
 let cursor=after;const ids=new Set<string>();
 for(const event of page.data){
  if(!event.durable||event.durable.aggregateID!==sessionID||event.data.sessionID!==sessionID||!Number.isSafeInteger(event.durable.seq)||event.durable.seq<=cursor||ids.has(event.id))throw Error('Native history identity or order mismatch');
  ids.add(event.id);cursor=event.durable.seq;
 }
 return {events:page.data,candidateCursor:cursor,hasMore:page.hasMore};
}
export async function readHistory(http:OpenCodeOwnedHttp,sessionID:string,after:number,signal:AbortSignal){
 if(!Number.isSafeInteger(after)||after<0)throw Error('Invalid original history cursor');
 const result=await http.read('v2.session.history',{sessionID,after:String(after),limit:'100'},signal);
 if(!result.ok)throw Error('Native session history unavailable');return validateHistory(sessionID,after,result.value);
}
