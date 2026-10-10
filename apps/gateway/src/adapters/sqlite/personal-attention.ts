import {timingSafeEqual,randomBytes,createHmac,createHash} from "node:crypto";
import type Database from "better-sqlite3";
import type {PersonalAttentionItem,PersonalAttentionPolicy,PersonalAttentionSourceKind,PersonalHumanRequest,PersonalObligation,PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import {ClientError} from "../../modules/shared/client-error.js";
import {defaultAttentionRule,validateAttentionRule,decideAttention,type AttentionFacts} from "../../modules/personal/domain/attention-policy.js";

type StoredPolicy=PersonalAttentionPolicy&{indexKey:string};
interface HumanReader {usesDatabase(db:Database.Database):boolean;get(spaceId:string,id:string):PersonalHumanRequest}
interface ObligationReader {usesDatabase(db:Database.Database):boolean;get(spaceId:string,caseId:string,id:string):PersonalObligation}
type Ref={kind:PersonalAttentionSourceKind;source_id:string;space_id:string;case_id:string;quarantined:number};
type Facts=AttentionFacts&{revision:number;semantic:unknown};
type Row={id:string;space_id:string;case_id:string;kind:PersonalAttentionSourceKind;source_id:string;source_revision:number;source_digest:string;policy_revision:number;reason:PersonalAttentionItem['reason'];urgent:number;deadline:number|null;observed_at:number;admitted_at:number|null};
function fail(message:string,status=409):never{throw new ClientError(message,status);}
/** App-local reminder eligibility, never an action/disclosure grant or read-state authority. */
export class PersonalAttention {
 private timer:ReturnType<typeof setTimeout>|null=null;
 private disposed=false;
 private error:string|null=null;
 constructor(private db:Database.Database,private vault:PersonalVault,private human:HumanReader,private obligations:ObligationReader){
  if(!vault.usesDatabase(db)||!human.usesDatabase(db)||!obligations.usesDatabase(db))throw new Error('Attention requires the authoritative database');
 }
 policy(spaceId:string):PersonalAttentionPolicy {
  this.vault.attachmentScope(spaceId);
  const row=this.db.prepare('SELECT revision,object_id,quarantined FROM personal_attention_policies WHERE space_id=?').get(spaceId) as {revision:number;object_id:string;quarantined:number}|undefined;
  if(!row)return {spaceId,revision:0,rule:defaultAttentionRule(),updatedAt:null,quarantined:false};
  const object=this.vault.readCaseObject<StoredPolicy>(spaceId,row.object_id),p=object?.value;
  if(!p||object!.revision!==row.revision||p.revision!==row.revision||p.spaceId!==spaceId||row.object_id!==`attention-policy:${spaceId}`)fail('提醒规则正文身份损坏',422);
  if(!/^[a-f0-9]{64}$/.test(p.indexKey))fail('提醒索引身份损坏',422);validateAttentionRule(p.rule);return {spaceId:p.spaceId,revision:p.revision,rule:p.rule,updatedAt:p.updatedAt,quarantined:!!row.quarantined};
 }
 savePolicy(spaceId:string,revision:number,input:unknown,expected:PersonalWriteBoundary):PersonalAttentionPolicy {
  const rule=validateAttentionRule(input);
  if(!Number.isSafeInteger(revision)||revision<0)fail('提醒规则版本无效',400);
  return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
   this.vault.assertOwnerWriteBoundary(expected);const previous=this.policy(spaceId);
   if(previous.revision!==revision)fail('提醒规则已变化，请重新核对');
   // A disabled rule grants nothing. It remains available during clock rollback and restoration.
   if(rule.enabled&&(wall<time||this.vault.status().restoreQuarantined))fail('当前时钟或恢复隔离不允许启用提醒');
   const value:PersonalAttentionPolicy={spaceId,revision:revision+1,rule,updatedAt:time,quarantined:previous.quarantined};
   const indexKey=previous.revision===0?randomBytes(32).toString('hex'):this.vault.readCaseObject<StoredPolicy>(spaceId,`attention-policy:${spaceId}`)!.value.indexKey;
   this.vault.writeCaseObject(spaceId,`attention-policy:${spaceId}`,value.revision,{...value,indexKey});
   this.db.prepare('INSERT INTO personal_attention_policies(space_id,revision,object_id) VALUES(?,?,?) ON CONFLICT(space_id) DO UPDATE SET revision=excluded.revision').run(spaceId,value.revision,`attention-policy:${spaceId}`);
   this.db.prepare('UPDATE personal_attention_queue SET next_at=0 WHERE space_id=?').run(spaceId);
   this.audit('attention.rule_saved',spaceId,value.revision,time);return value;
  }).immediate());
 }
 private source(ref:Ref,time:number):Facts|null {
  const table=ref.kind==='human'?'personal_human_requests':'personal_obligations';
  const row=this.db.prepare(`SELECT space_id,case_id,erased FROM ${table} WHERE id=?`).get(ref.source_id) as {space_id:string;case_id:string;erased:number}|undefined;
  if(!row||row.erased)return null;
  if(row.space_id!==ref.space_id||row.case_id!==ref.case_id)fail('提醒来源身份不一致',422);
  const c=this.vault.caseDispatchState(ref.space_id,ref.case_id);if(!c||c.state==='deleted')return null;
  if(ref.kind==='human'){
   const h=this.human.get(ref.space_id,ref.source_id);
   return {revision:h.revision,semantic:{native:h.native,registration:h.sourceRegistrationId},resolved:h.remoteState.state==='resolved',read:h.attention.read,later:h.attention.later,deadline:h.expiresAt,canExpire:true};
  }
  const o=this.obligations.get(ref.space_id,ref.case_id,ref.source_id);
  return {revision:o.revision,semantic:{statement:o.statement,source:o.source,state:o.state,responsible:o.responsible,dueAt:o.dueAt,resolution:o.resolution},resolved:['resolved','abandoned'].includes(o.state),read:o.attention.readAt!==null&&o.attention.readAt>=o.updatedAt,later:o.attention.laterUntil!==null&&o.attention.laterUntil>time,deadline:o.dueAt,canExpire:false};
 }
 private decision(ref:Ref,time:number,wall:number,reserve:boolean):PersonalAttentionItem|null {
  const facts=this.source(ref,time);if(!facts)return null;
  const policy=this.policy(ref.space_id);let id:string;
  if(policy.revision===0)id=createHash('sha256').update(JSON.stringify(['attention-disabled-v1',ref.kind,ref.source_id])).digest('hex');
  else{const key=Buffer.from(this.vault.readCaseObject<StoredPolicy>(ref.space_id,`attention-policy:${ref.space_id}`)!.value.indexKey,'hex');try{id=createHmac('sha256',key).update(JSON.stringify(['attention-item-v1',ref.kind,ref.source_id,facts.semantic])).digest('hex');}finally{key.fill(0);}}
  const decision=decideAttention(policy.rule,facts,time,wall>=time,!!ref.quarantined||policy.quarantined||this.vault.status().restoreQuarantined);
  const admitted=this.db.prepare('SELECT admitted_at FROM personal_attention_admissions WHERE id=?').get(id) as {admitted_at:number}|undefined;
  let admittedAt=admitted?.admitted_at??null;
  if(decision.reason==='eligible'&&!admitted){
   const count=(this.db.prepare('SELECT count(*) AS n FROM personal_attention_admissions WHERE space_id=? AND admitted_at>?').get(ref.space_id,time-3600000) as {n:number}).n;
   if(count>=policy.rule.maxPerHour)decision.reason='budget';
   else if(reserve){this.db.prepare('INSERT INTO personal_attention_admissions(id,space_id,admitted_at) VALUES(?,?,?)').run(id,ref.space_id,time);admittedAt=time;this.audit('attention.available_in_app',id,1,time);}
  }
  return {id,spaceId:ref.space_id,caseId:ref.case_id,sourceKind:ref.kind,sourceId:ref.source_id,sourceRevision:facts.revision,reason:decision.reason,urgent:decision.urgent,deadline:facts.deadline,observedAt:time,admittedAt,delivery:decision.reason==='eligible'&&admittedAt!==null?'available_in_app':'not_admitted'};
 }
 /** At most 32 authenticated sources / 8ms per turn. All reservations and audit are atomic. */
 processBatch():{processed:number;error:string|null} {
  if(this.disposed||this.vault.status().state!=='unlocked')return {processed:0,error:this.error};
  if(!this.db.prepare('SELECT 1 FROM personal_attention_queue WHERE quarantined=0 LIMIT 1').get())return {processed:0,error:this.error};
  return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
   const rows=this.db.prepare('SELECT * FROM personal_attention_queue WHERE quarantined=0 AND next_at<=? ORDER BY next_at,kind,source_id LIMIT 32').all(time) as Ref[];
   const start=performance.now();let processed=0;
   for(const ref of rows){
    try{this.db.transaction(()=>{const item=this.decision(ref,time,wall,true);
    if(item){this.db.prepare(`INSERT INTO personal_attention_decisions(id,space_id,case_id,kind,source_id,source_revision,source_digest,policy_revision,reason,urgent,deadline,observed_at,admitted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET source_revision=excluded.source_revision,policy_revision=excluded.policy_revision,reason=excluded.reason,urgent=excluded.urgent,deadline=excluded.deadline,observed_at=excluded.observed_at,admitted_at=excluded.admitted_at`).run(item.id,item.spaceId,item.caseId,item.sourceKind,item.sourceId,item.sourceRevision,item.id,this.policy(item.spaceId).revision,item.reason,+item.urgent,item.deadline,time,item.admittedAt);
     const rule=this.policy(item.spaceId).rule,threshold=item.deadline!==null&&rule.urgentDeadline?item.deadline-rule.urgentDeadline.withinMinutes*60000:null;
     const nextAt=Math.min(time+60000,...[item.deadline,threshold].filter((x):x is number=>x!==null&&x>time));
     this.db.prepare('UPDATE personal_attention_queue SET next_at=?,current_decision_id=?,failure=0 WHERE kind=? AND source_id=?').run(nextAt,item.id,ref.kind,ref.source_id);
    }else{this.db.prepare('DELETE FROM personal_attention_queue WHERE kind=? AND source_id=?').run(ref.kind,ref.source_id);this.db.prepare('DELETE FROM personal_attention_decisions WHERE kind=? AND source_id=?').run(ref.kind,ref.source_id);}
    })();}catch{this.db.prepare('UPDATE personal_attention_queue SET next_at=?,failure=1 WHERE kind=? AND source_id=?').run(time+60000,ref.kind,ref.source_id);}
    processed++;if(performance.now()-start>=8)break;
   }
   this.error=this.db.prepare('SELECT 1 FROM personal_attention_queue WHERE failure=1 LIMIT 1').get()?'提醒核对失败；原待处理事项未清除，请重试或检查节点':null;return {processed,error:this.error};
  }).immediate());
 }
 list(spaceId:string,limit=20,cursor?:string){
  if(this.db.inTransaction||!Number.isSafeInteger(limit)||limit<1||limit>50||cursor!==undefined&&cursor.length>4096)fail('提醒分页无效',400);
  return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
   const s=this.vault.attachmentScope(spaceId),seq=(this.db.prepare('SELECT sequence FROM personal_attention_state WHERE singleton=1').get() as {sequence:number}).sequence;
   const mark=JSON.stringify(['attention-page-v1',spaceId,s.nodeId,s.authorityEpoch,s.vaultGeneration,s.restrictionSequence,seq,limit]);let after='';
   if(cursor){const [encoded,signature,...extra]=cursor.split('.');if(!encoded||!signature||extra.length)fail('提醒游标失效');const expected=this.vault.attachmentCursor(encoded);if(signature.length!==expected.length||!timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))fail('提醒游标失效');let d:unknown;try{d=JSON.parse(Buffer.from(encoded,'base64url').toString());}catch{fail('提醒游标失效');}if(!Array.isArray(d)||d.length!==2||d[0]!==mark||typeof d[1]!=='string'||! /^[a-f0-9]{64}$/.test(d[1]))fail('提醒游标失效');after=d[1];}
   const rows=this.db.prepare('SELECT d.* FROM personal_attention_decisions d JOIN personal_attention_queue q ON q.current_decision_id=d.id AND q.kind=d.kind AND q.source_id=d.source_id WHERE d.space_id=? AND d.id>? ORDER BY d.id LIMIT ?').all(spaceId,after,limit+1) as Row[];
   const items:PersonalAttentionItem[]=[];
   for(const row of rows.slice(0,limit)){const ref=this.db.prepare('SELECT * FROM personal_attention_queue WHERE kind=? AND source_id=?').get(row.kind,row.source_id) as Ref|undefined;if(!ref)continue;const item=this.decision(ref,time,wall,false);if(item&&item.id===row.id)items.push(item);}
   let nextCursor:string|null=null;if(rows.length>limit){const body=Buffer.from(JSON.stringify([mark,rows[limit-1]!.id])).toString('base64url');nextCursor=body+'.'+this.vault.attachmentCursor(body);}
   return {spaceId,items,nextCursor,workerError:this.error??(this.db.prepare('SELECT 1 FROM personal_attention_queue WHERE space_id=? AND failure=1 LIMIT 1').get(spaceId)?'提醒核对失败；原待处理事项未清除，请重试或检查节点':null),deliveryChannel:'app_local' as const};
  })());
 }
 start():void {if(this.timer||this.disposed)return;const tick=()=>{this.timer=null;if(this.disposed)return;let delay=1000;try{if(this.processBatch().processed>0)delay=0;}catch{this.error='提醒核对失败；原待处理事项未清除，请重试或检查节点';}this.timer=setTimeout(tick,delay);this.timer.unref();};this.timer=setTimeout(tick,0);this.timer.unref();}
 dispose():void {this.disposed=true;if(this.timer)clearTimeout(this.timer);this.timer=null;}
 private audit(operation:string,id:string,revision:number,time:number){this.db.prepare('INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)').run(operation,id,revision,time);}
}
