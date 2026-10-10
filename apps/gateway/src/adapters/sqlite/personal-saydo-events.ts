import {readSaydoEventObservation} from './personal-saydo-event-read.js';
import {createPublicKey,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import type Database from 'better-sqlite3';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalCases} from './personal-cases.js';
import type {PersonalConnections} from './personal-connections.js';
import type {SaydoKeyCustody} from '../saydo/key-custody.js';
import type {SaydoPeerRegistry} from '../saydo/peer-registry.js';
import {openWin32PersonalPipe,type Win32PersonalPipe} from '../saydo/windows-pipe.js';
import type {PersonalContextWindowsTransport} from '../saydo/windows-transport.js';
import {SaydoEventClient} from '../saydo/event-client.js';
import {eventEffectSchema,eventLinkSchema,eventBoundarySchema,type PersonalContextEventEffect,type PersonalContextEventAckQuery} from '../saydo/event-contracts.js';
import {jcsDigest,jcsSerialize,type PersonalContextPeerIdentity} from '../saydo/transport-contracts.js';
import {ClientError} from '../../modules/shared/client-error.js';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const integer=(v:unknown):v is number=>Number.isSafeInteger(v)&&(v as number)>0;
const equal=(a:unknown,b:unknown)=>jcsSerialize(a)===jcsSerialize(b);
function fail(message:string):never{throw new ClientError(message,409);}
export interface SaydoEventMappingInput {id:string;spaceId:string;caseId:string;connectionId:string;connectionRevision:number;sourceMappingId:string;sourceMappingRevision:number;streamEpoch:string;initialSequence:number;link:PersonalContextEventEffect['link'];boundary:PersonalContextEventEffect['boundary'];expiresAt:number}
export interface SaydoEventMapping extends SaydoEventMappingInput {revision:number;state:'active'|'revoked';instanceId:string;connectionEpoch:number;peerIdentity:PersonalContextPeerIdentity;peerRevision:number;peerDigest:string;expected:PersonalWriteBoundary;createdAt:number}
interface MappingRow{id:string;space_id:string;case_id:string;object_id:string;revision:number;state:string;erased:number;quarantined:number}
interface ReceiptRow{id:string;space_id:string;case_id:string;mapping_id:string;object_id:string;connection_instance:string;operation_id:string;effect_digest:string;source_sequence:number;receipt_digest:string;erased:number;quarantined:number}
export interface SaydoEventObservation {id:string;spaceId:string;caseId:string;mappingId:string;connectionId:string;instanceId:string;peerIdentity:PersonalContextPeerIdentity;effect:PersonalContextEventEffect;receivedAt:number;receiptDigest:string;source:'saydo';ownerVerified:false}
export type SaydoSyncOutcome={state:'empty';acknowledgedSequence:number}|{state:'blocked_unknown';operationId:string}|{state:'acknowledged';observationId:string;receiptDigest:string};
export interface SaydoSyncWindow {state:'window_ended';polls:number;acknowledged:number;last:SaydoSyncOutcome|null}
interface Attempt {mappingId:string;stopped:boolean;pipe?:Win32PersonalPipe;transport?:PersonalContextWindowsTransport;done:Promise<void>;resolve():void}
interface Session {mapping:SaydoEventMapping;attempt:Attempt;signal:AbortSignal;peerRevision:number;peerDigest:string}
/** 只有本服务真实握手后才mint私有句柄；HTTP无法提交effect或自报认证。 */
export class PersonalSaydoEvents {
 private handles=new WeakMap<object,Session>();private attempts=new Map<string,Attempt>();private cleanupFailures:unknown[]=[];private disposed=false;private unlisten:()=>void;
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly cases:PersonalCases,private readonly connections:PersonalConnections,private readonly keys:SaydoKeyCustody,private readonly peers:SaydoPeerRegistry){
  if(!vault.usesDatabase(db)||!cases.usesDatabase(db)||!connections.usesDatabase(db)||!keys.usesDatabase(db)||!peers.usesDatabase(db))throw Error('saydo_events_database');
  this.unlisten=cases.onDeleted((space,id)=>{for(const a of this.attempts.values()){const row=this.db.prepare('SELECT space_id,case_id FROM personal_saydo_event_mappings WHERE id=?').get(a.mappingId) as {space_id:string;case_id:string}|undefined;if(row?.space_id===space&&row.case_id===id)this.stopAttempt(a);}});
 }
 usesDatabase(db:Database.Database){return this.db===db;}
 private tx<T>(work:(time:number)=>T):T{return this.vault.withObservedTime(time=>this.db.transaction(()=>work(time)).immediate());}
 private audit(op:string,id:string,revision:number,time:number){this.db.prepare('INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)').run(op,id,revision,time);}
 private load(space:string,id:string){
  this.vault.attachmentScope(space);const row=this.db.prepare('SELECT * FROM personal_saydo_event_mappings WHERE id=? AND space_id=?').get(id,space) as MappingRow|undefined;
  if(!row||row.erased)fail('事件映射不存在或已删除');const item=this.vault.readCaseObject<SaydoEventMapping>(space,row.object_id),m=item?.value;
  if(!m||row.object_id!=='saydo-event-map:'+id||m.id!==id||m.spaceId!==space||m.caseId!==row.case_id||m.revision!==row.revision||item!.revision!==m.revision||m.state!==row.state)fail('事件映射密文身份损坏');return {row,m};
 }
 private current(m:SaydoEventMapping,time:number){
  if(this.disposed)fail('事件服务已停止');this.vault.assertOwnerWriteBoundary(m.expected);if(this.vault.status().restoreQuarantined)fail('恢复映射不能自动重新授权');
  const live=this.load(m.spaceId,m.id);if(live.row.quarantined||live.m.state!=='active'||!equal(live.m,m)||m.expiresAt<=time)fail('事件原映射已失效');
  const c=this.connections.get(m.spaceId,m.connectionId);if(c.revision!==m.connectionRevision||c.instanceId!==m.instanceId||c.connectionEpoch!==m.connectionEpoch||!equal(c.expected,m.expected)||['paused','removed'].includes(c.state))fail('事件原连接已变化');
  const peer=this.peers.read(m.spaceId,m.connectionId,m.connectionRevision,m.expected);if(!equal(peer.descriptor.identity,m.peerIdentity))fail('事件原对端已变化');
  const target=this.vault.caseDispatchState(m.spaceId,m.caseId);if(!target||!['open','active','waiting'].includes(target.state)||target.revision!==m.link.caseRevision||target.controlGeneration!==m.link.controlGeneration||target.hardConstraintsRevision!==m.link.hardConstraintsRevision)fail('事件事项原范围已变化');return peer;
 }
 register(input:SaydoEventMappingInput,expected:PersonalWriteBoundary){
  if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).sort().join()!==['id','spaceId','caseId','connectionId','connectionRevision','sourceMappingId','sourceMappingRevision','streamEpoch','initialSequence','link','boundary','expiresAt'].sort().join()||![input.id,input.caseId,input.connectionId,input.sourceMappingId,input.streamEpoch].every(uuid)||!integer(input.connectionRevision)||!integer(input.sourceMappingRevision)||!Number.isSafeInteger(input.initialSequence)||input.initialSequence<0)throw new ClientError('事件映射字段无效',400);
  const value=structuredClone(input);value.link=eventLinkSchema.parse(value.link);value.boundary=eventBoundarySchema.parse(value.boundary);
  return this.tx(time=>{
   this.vault.assertOwnerWriteBoundary(expected);if(!integer(value.expiresAt)||value.expiresAt<=time||value.expiresAt>time+30*86400000)throw new ClientError('事件映射期限无效',400);
   const c=this.connections.get(value.spaceId,value.connectionId),peer=this.peers.read(value.spaceId,value.connectionId,value.connectionRevision,expected),i=peer.descriptor.identity,b=value.boundary;
   if(value.link.spaceId!==value.spaceId||value.link.caseId!==value.caseId||b.installationId!==i.installationId||b.nodeId!==i.nodeId||b.connectionId!==i.connectionId||b.connectionEpoch!==i.connectionEpoch||b.authorityEpoch!==expected.authorityEpoch||b.vaultGeneration!==expected.vaultGeneration||b.restrictionSequence!==expected.restrictionSequence)fail('源事件与本地原映射不一致');
   const existing=this.db.prepare('SELECT id FROM personal_saydo_event_mappings WHERE id=?').get(value.id);
   if(existing){const old=this.load(value.spaceId,value.id).m;this.current(old,time);if(!equal(Object.fromEntries(Object.keys(value).map(k=>[k,old[k as keyof SaydoEventMapping]])),value)||!equal(old.expected,expected))fail('事件映射提交标识冲突');return old;}
   if((this.db.prepare('SELECT count(*) n FROM personal_saydo_event_mappings WHERE erased=0').get() as {n:number}).n>=128)throw new ClientError('事件映射容量已满',429);
   const m:SaydoEventMapping={...value,revision:1,state:'active',instanceId:c.instanceId,connectionEpoch:c.connectionEpoch,peerIdentity:structuredClone(i),peerRevision:peer.revision,peerDigest:peer.descriptorDigest,expected:structuredClone(expected),createdAt:time};
   this.vault.writeCaseObject(m.spaceId,'saydo-event-map:'+m.id,1,m);this.db.prepare("INSERT INTO personal_saydo_event_mappings(id,space_id,case_id,object_id,revision,state) VALUES(?,?,?,?,1,'active')").run(m.id,m.spaceId,m.caseId,'saydo-event-map:'+m.id);this.current(m,time);this.audit('saydo.event_mapping_registered',m.id,1,time);return m;
  });
 }
 revoke(space:string,id:string,revision:number,expected:PersonalWriteBoundary){const result=this.tx(time=>{this.vault.assertOwnerWriteBoundary(expected);const {m}=this.load(space,id);if(m.revision!==revision)fail('事件映射版本已变化');if(m.state==='revoked')return m;m.state='revoked';m.revision++;this.vault.writeCaseObject(space,'saydo-event-map:'+id,m.revision,m);this.db.prepare("UPDATE personal_saydo_event_mappings SET state='revoked',revision=? WHERE id=?").run(m.revision,id);this.audit('saydo.event_mapping_revoked',id,m.revision,time);return m;});for(const a of this.attempts.values())if(a.mappingId===id)this.stopAttempt(a);return result;}
 private session(handle:object,time:number){const s=this.handles.get(handle);if(!s||s.attempt.stopped||s.signal.aborted)fail('事件受管会话已关闭');const peer=this.current(s.mapping,time);if(peer.revision!==s.peerRevision||peer.descriptorDigest!==s.peerDigest)fail('事件原会话描述已变化');return s;}
 private verifyEffect(m:SaydoEventMapping,input:unknown){const e=eventEffectSchema.parse(input),p=e.payload;const fixed=(link:PersonalContextEventEffect['link'])=>{const {focusRevision,focusAuthorityEpoch,...rest}=link;void focusRevision;void focusAuthorityEpoch;return rest;};if(p.mappingId!==m.sourceMappingId||p.mappingRevision!==m.sourceMappingRevision||p.streamEpoch!==m.streamEpoch||p.commitSequence<=m.initialSequence||!equal(e.boundary,m.boundary)||!equal(fixed(e.link),fixed(m.link))||e.expiresAt>m.expiresAt)fail('事件来源原范围不匹配');return e;}
 private receipt(row:ReceiptRow,m:SaydoEventMapping,history=false){if(row.quarantined&&!history)fail('恢复后的事件仅可读取');const {observation:o}=readSaydoEventObservation(this.db,this.vault,row.space_id,row.id);if(o.mappingId!==m.id||!equal(o.peerIdentity,m.peerIdentity))fail('事件回执原映射已变化');this.verifyEffect(m,o.effect);return o;}
 private accept(handle:object,input:unknown){return this.tx(time=>{const {mapping:m}=this.session(handle,time),e=this.verifyEffect(m,input);if(e.expiresAt<=time)fail('事件效果已过期');
  const old=this.db.prepare('SELECT * FROM personal_saydo_event_receipts WHERE connection_instance=? AND operation_id=?').get(m.instanceId,e.operationId) as ReceiptRow|undefined;
  if(old){const o=this.receipt(old,m);if(!equal(o.effect,e))fail('事件操作摘要冲突');return o;}
  if(this.db.prepare('SELECT id FROM personal_saydo_event_receipts WHERE mapping_id=? AND source_sequence=?').get(m.id,e.payload.commitSequence))fail('事件源序号冲突');
  if((this.db.prepare('SELECT count(*) n FROM personal_saydo_event_receipts').get() as {n:number}).n>=10000)throw new ClientError('事件历史容量已满',429);
  const id=randomUUID(),receiptDigest=jcsDigest({domain:'anyvia-saydo-event-receipt/1',nodeId:m.expected.nodeId,peerIdentity:m.peerIdentity,mappingId:m.id,sourceMappingId:m.sourceMappingId,sourceMappingRevision:m.sourceMappingRevision,streamEpoch:m.streamEpoch,operationId:e.operationId,payloadDigest:e.payloadDigest,id});
  const o:SaydoEventObservation={id,spaceId:m.spaceId,caseId:m.caseId,mappingId:m.id,connectionId:m.connectionId,instanceId:m.instanceId,peerIdentity:structuredClone(m.peerIdentity),effect:e,receivedAt:time,receiptDigest,source:'saydo',ownerVerified:false};this.vault.writeCaseObject(m.spaceId,'case-revision:saydo-event:'+id,1,o);
  this.db.prepare('INSERT INTO personal_saydo_event_receipts(id,space_id,case_id,mapping_id,object_id,connection_instance,operation_id,effect_digest,source_sequence,receipt_digest) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,m.spaceId,m.caseId,m.id,'case-revision:saydo-event:'+id,m.instanceId,e.operationId,e.payloadDigest,e.payload.commitSequence,receiptDigest);this.audit('saydo.event_received',id,1,time);return o;
 });}
 async syncOne(space:string,id:string,revision:number,expected:PersonalWriteBoundary,signal?:AbortSignal,assertOwner:()=>void=()=>{}){return this.syncSession(space,id,revision,expected,signal,assertOwner);}
 /** 本人明确启动的有界同步；同一握手内轮询，结束后不自动重连。 */
 async syncWindow(space:string,id:string,revision:number,expected:PersonalWriteBoundary,signal?:AbortSignal,assertOwner:()=>void=()=>{}){return this.syncSession(space,id,revision,expected,signal,assertOwner,true);}
 private async syncSession(space:string,id:string,revision:number,expected:PersonalWriteBoundary,signal:AbortSignal|undefined,assertOwner:()=>void,continuous=false){
  if(signal?.aborted)fail('事件读取已取消');if(this.disposed||this.cleanupFailures.length)fail('事件服务清理状态未确认');if(this.attempts.has(id)||this.attempts.size>=4)throw new ClientError('事件读取正在进行',409);
  const m=this.tx(time=>{this.vault.assertOwnerWriteBoundary(expected);const {m}=this.load(space,id);if(m.revision!==revision||!equal(m.expected,expected))fail('事件映射原版本已变化');this.current(m,time);return m;});
  const lease=this.connections.acquireScopedLease(space,m.connectionId,m.connectionRevision,m.expected);let resolve!:()=>void;const done=new Promise<void>(r=>{resolve=r;}),a:Attempt={mappingId:id,stopped:false,done,resolve};this.attempts.set(id,a);
  const abort=()=>this.stopAttempt(a);signal?.addEventListener('abort',abort,{once:true});lease.signal.addEventListener('abort',abort,{once:true});let handle:object|undefined,failure:unknown,result:SaydoSyncOutcome|SaydoSyncWindow|undefined;
  let originalPeer:ReturnType<SaydoPeerRegistry['read']>|undefined;
  const guard=()=>{assertOwner();if(a.stopped||signal?.aborted||lease.signal.aborted)fail('事件原会话已取消');const peer=this.tx(time=>this.current(m,time));if(originalPeer&&(peer.revision!==originalPeer.revision||peer.descriptorDigest!==originalPeer.descriptorDigest))fail('事件原会话描述已变化');return peer;};
  const started=performance.now(),windowDeadline=started+(continuous?120000:30000);let lastTick=started;
  const windowCurrent=()=>{const at=performance.now();if(!Number.isFinite(at)||at<lastTick||at>=windowDeadline)fail('事件同步窗口已结束');lastTick=at;guard();};
  const timer=setTimeout(abort,continuous?125000:30000);timer.unref();let opening=false;
  try{
   const peer=guard();originalPeer=peer;opening=true;a.pipe=await openWin32PersonalPipe(peer.descriptor.endpoint);opening=false;guard();
   if(!equal(a.pipe.assertCurrent().peer,peer.descriptor.local))fail('事件对端进程身份已变化');
   a.transport=await this.keys.establishSession(space,m.connectionId,m.connectionRevision,m.expected,a.pipe,{identity:peer.descriptor.identity,bootEpoch:randomBytes(32).toString('base64url'),expectedPeerBootEpoch:peer.descriptor.bootEpoch,peerKey:createPublicKey(peer.publicKey)});guard();
   handle={};this.handles.set(handle,{mapping:m,attempt:a,signal:lease.signal,peerRevision:peer.revision,peerDigest:peer.descriptorDigest});const authenticated=handle;
   const client=new SaydoEventClient(a.transport,m.peerIdentity,()=>{windowCurrent();this.tx(time=>{this.session(authenticated,time);});});
   const writer=(commit:()=>void)=>this.tx(time=>{assertOwner();this.session(authenticated,time);commit();});
   const query={method:'event/poll' as const,mappingId:m.sourceMappingId,mappingRevision:m.sourceMappingRevision,streamEpoch:m.streamEpoch};
   const outcomes:SaydoSyncOutcome[]=[];
   for(let iteration=0;iteration<(continuous?100:1);iteration++){
   windowCurrent();const polled=await client.poll(query,writer);guard();
   if(polled.kind==='empty'){if(polled.acknowledgedSequence<m.initialSequence)fail('事件源游标回退');result={state:'empty',acknowledgedSequence:polled.acknowledgedSequence};}
   else{
    const observation=polled.kind==='effect'?this.accept(authenticated,polled.effect):this.tx(time=>{this.session(authenticated,time);const row=this.db.prepare('SELECT * FROM personal_saydo_event_receipts WHERE connection_instance=? AND operation_id=?').get(m.instanceId,polled.operationId) as ReceiptRow|undefined;if(!row)return null;const o=this.receipt(row,m);if(o.effect.payloadDigest!==polled.payloadDigest||o.effect.payload.commitSequence!==polled.commitSequence)fail('未知事件原回执不匹配');return o;});
    if(!observation){if(polled.kind!=='blocked_unknown')fail('事件接收事实缺失');result={state:'blocked_unknown',operationId:polled.operationId};}
    else{
     const ack:PersonalContextEventAckQuery={...query,method:'event/ack',commitSequence:observation.effect.payload.commitSequence,operationId:observation.effect.operationId,payloadDigest:observation.effect.payloadDigest,sourceReceiptDigest:observation.receiptDigest};
     await client.ack(ack,commit=>this.tx(time=>{assertOwner();this.session(authenticated,time);const row=this.db.prepare('SELECT * FROM personal_saydo_event_receipts WHERE id=?').get(observation.id) as ReceiptRow|undefined;if(!row||!equal(this.receipt(row,m),observation))fail('事件ACK原回执已变化');commit();}));guard();
     result={state:'acknowledged',observationId:observation.id,receiptDigest:observation.receiptDigest};
    }
   }
   if(!continuous)break;
   if(!result)throw Error('saydo_event_sync_result_missing');
   outcomes.push(result);
   if(result.state==='blocked_unknown'||iteration===99||performance.now()+2250>=windowDeadline)break;
   await new Promise<void>((resolve,reject)=>{const cancel=()=>{clearTimeout(wait);signal?.removeEventListener('abort',cancel);lease.signal.removeEventListener('abort',cancel);reject(Error('saydo_event_sync_cancelled'));};const wait=setTimeout(()=>{signal?.removeEventListener('abort',cancel);lease.signal.removeEventListener('abort',cancel);resolve();},1000);signal?.addEventListener('abort',cancel,{once:true});lease.signal.addEventListener('abort',cancel,{once:true});if(signal?.aborted||lease.signal.aborted)cancel();});
   }
   if(continuous)result={state:'window_ended',polls:outcomes.length,acknowledged:outcomes.filter(x=>x.state==='acknowledged').length,last:outcomes.at(-1)??null};
  }catch(error){failure=error;if(opening&&!a.pipe)this.cleanupFailures.push(error);}
  finally{
   if(handle)this.handles.delete(handle);a.stopped=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);lease.signal.removeEventListener('abort',abort);
   try{if(a.transport)await a.transport.close();else await a.pipe?.close();}catch(cleanup){this.cleanupFailures.push(cleanup);failure=failure?new AggregateError([failure,cleanup],'saydo_event_cleanup'):cleanup;}
   lease.release();if(this.attempts.get(id)===a)this.attempts.delete(id);a.resolve();
  }
  if(failure)throw failure;return result;
 }
 list(space:string,caseId:string,expected:PersonalWriteBoundary){return this.tx(()=>{this.vault.assertOwnerWriteBoundary(expected);this.vault.attachmentScope(space);const rows=this.db.prepare('SELECT id,quarantined FROM personal_saydo_event_mappings WHERE space_id=? AND case_id=? AND erased=0 ORDER BY id LIMIT 129').all(space,caseId) as Array<{id:string;quarantined:number}>;if(rows.length>128)fail('事件映射数量异常');return rows.map(row=>({mapping:this.load(space,row.id).m,quarantined:!!row.quarantined}));});}
 history(space:string,caseId:string,expected:PersonalWriteBoundary,limit=20,cursor?:string){return this.tx(()=>{
  this.vault.assertOwnerWriteBoundary(expected);this.vault.attachmentScope(space);if(!integer(limit)||limit>50)throw new ClientError('事件历史分页无效',400);const c=this.vault.caseDispatchState(space,caseId);if(!c)fail('事项已删除或不存在');
  const sequence=(this.db.prepare('SELECT sequence FROM personal_saydo_event_state WHERE singleton=1').get() as {sequence:number}).sequence,mark=jcsDigest({space,caseId,expected,sequence,caseRevision:c.revision});if(!Number.isSafeInteger(sequence)||sequence<0)fail('事件读取水位损坏');let after='';
  if(cursor){if(typeof cursor!=='string'||cursor.length>4096)fail('事件历史游标无效');const [payload,signature,...extra]=cursor.split('.'),actual=this.vault.attachmentCursor(payload??'');if(extra.length||!payload||!signature||Buffer.byteLength(signature)!==Buffer.byteLength(actual)||!timingSafeEqual(Buffer.from(signature),Buffer.from(actual)))fail('事件历史游标无效');let value:unknown;try{value=JSON.parse(Buffer.from(payload,'base64url').toString());}catch{fail('事件历史游标无效');}if(!Array.isArray(value)||value.length!==2||value[0]!==mark||!uuid(value[1]))fail('事件历史已变化');after=value[1];}
  const rows=this.db.prepare('SELECT * FROM personal_saydo_event_receipts WHERE space_id=? AND case_id=? AND erased=0 AND id>? ORDER BY id LIMIT ?').all(space,caseId,after,limit+1) as ReceiptRow[];
  const items=rows.slice(0,limit).map(row=>{const m=this.load(space,row.mapping_id).m;return {observation:this.receipt(row,m,true),quarantined:!!row.quarantined};});let nextCursor:string|null=null;if(rows.length>limit){const payload=Buffer.from(JSON.stringify([mark,rows[limit-1]!.id])).toString('base64url');nextCursor=payload+'.'+this.vault.attachmentCursor(payload);}return {spaceId:space,caseId,items,nextCursor};
 });}

 private stopAttempt(a:Attempt){a.stopped=true;void (a.transport?a.transport.close():a.pipe?.close())?.catch(error=>{this.cleanupFailures.push(error);});}
 async dispose(){this.disposed=true;this.unlisten();for(const a of this.attempts.values())this.stopAttempt(a);await Promise.all([...this.attempts.values()].map(a=>a.done));if(this.cleanupFailures.length)throw new AggregateError(this.cleanupFailures,'saydo_events_cleanup');}
}
