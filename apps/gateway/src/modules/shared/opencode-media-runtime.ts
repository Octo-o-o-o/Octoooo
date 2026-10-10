import type {ProviderMediaWriter} from './provider-media-encoding.js';

declare const originalMedia:unique symbol;
/** Process-local materialization; never accepted from a device or Owner JSON body. */
export interface OpenCodePreparedMedia {readonly [originalMedia]:true}
interface Entry {invocationId:string;payloadJson:string;instanceEpoch:string;files:Array<{uri:string}>;writer:ProviderMediaWriter;assertCurrent():void;close():void;claimed:boolean;timer?:ReturnType<typeof setTimeout>;expiresAt:number;lastObserved:number;copies:Array<Array<{uri:string}>>}
const live=new WeakMap<OpenCodePreparedMedia,Entry>();
function current(entry:Entry){const now=performance.now();if(!Number.isFinite(now)||now<entry.lastObserved||now>=entry.expiresAt)throw Error('Original media materialization expired');entry.lastObserved=now;entry.assertCurrent();const after=performance.now();if(after<now||after>=entry.expiresAt)throw Error('Original media materialization expired');entry.lastObserved=after;}
export function inspectOpenCodePreparedMedia(ticket:OpenCodePreparedMedia,invocationId:string,payloadJson:string,instanceEpoch:string):ProviderMediaWriter {
 const entry=live.get(ticket);if(!entry||entry.claimed||entry.invocationId!==invocationId||entry.payloadJson!==payloadJson||entry.instanceEpoch!==instanceEpoch)throw Error('Original media materialization unavailable');current(entry);return entry.writer;
}
export function publishOpenCodePreparedMedia(entry:Omit<Entry,'claimed'|'timer'|'expiresAt'|'lastObserved'|'copies'>):OpenCodePreparedMedia {
 const now=performance.now();if(!Number.isFinite(now))throw Error('Media monotonic clock unavailable');
 const ticket=Object.freeze({}) as OpenCodePreparedMedia;live.set(ticket,{...entry,files:entry.files.map(f=>({...f})),claimed:false,expiresAt:now+30000,lastObserved:now,copies:[],timer:setTimeout(()=>closeOpenCodePreparedMedia(ticket),30000).unref()});return ticket;
}
export function claimOpenCodePreparedMedia(ticket:OpenCodePreparedMedia,invocationId:string,payloadJson:string,instanceEpoch:string){
 const entry=live.get(ticket);
 if(!entry||entry.claimed||entry.invocationId!==invocationId||entry.payloadJson!==payloadJson||entry.instanceEpoch!==instanceEpoch)throw Error('Original media materialization unavailable');
 current(entry);entry.claimed=true;const files=entry.files.map(f=>({...f}));entry.copies.push(files);
 return {files,writer:entry.writer,assertCurrent:()=>{if(live.get(ticket)!==entry)throw Error('Media materialization closed');current(entry);},close:()=>closeOpenCodePreparedMedia(ticket)};
}
export function closeOpenCodePreparedMedia(ticket:OpenCodePreparedMedia):void {const entry=live.get(ticket);if(!entry)return;live.delete(ticket);if(entry.timer)clearTimeout(entry.timer);for(const files of [entry.files,...entry.copies]){for(const file of files)file.uri='';files.length=0;}entry.copies.length=0;entry.writer.dispose();entry.close();}
