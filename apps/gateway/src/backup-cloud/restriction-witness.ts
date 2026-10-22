import type Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {BackupJournal} from './journal.js';
import {BackupFailure} from './types.js';
import type {BackupBoundary} from './service.js';
interface Restriction{sequence:number;kind:string;object_id:string;authority_epoch:number;created_at:number}
interface Witness{stamp:string;nodeId:string;baselineAt:number;observedAt:number;events:Restriction[]}
/** A write-ahead witness is independent of the restorable business database. Gaps are never repaired implicitly. */
export class BackupRestrictionWitness {
 private journal:BackupJournal;private allowLazyBaseline=false;
 constructor(private db:Database.Database,root:string){this.journal=new BackupJournal(root);db.exec('CREATE TABLE IF NOT EXISTS personal_backup_witness_stamp(singleton INTEGER PRIMARY KEY CHECK(singleton=1),stamp TEXT NOT NULL,node_id TEXT NOT NULL)');this.allowLazyBaseline=!db.prepare('SELECT 1 FROM personal_backup_witness_stamp').get()&&!this.journal.read('restriction-witness','current');db.function('anyvia_backup_restriction_witness',(raw:unknown)=>{this.append(JSON.parse(String(raw)) as {stamp:string|null;nodeId:string;sequence:number;quarantined:number;events:Restriction[]});return 1;});db.exec(`CREATE TEMP TRIGGER IF NOT EXISTS personal_backup_witness_insert AFTER INSERT ON main.personal_restrictions BEGIN
 INSERT OR IGNORE INTO personal_backup_witness_stamp(singleton,stamp,node_id) SELECT 1,lower(hex(randomblob(16))),node_id FROM personal_vault WHERE singleton=1 AND restore_quarantined=0;
 SELECT anyvia_backup_restriction_witness(json_object('stamp',(SELECT stamp FROM personal_backup_witness_stamp WHERE singleton=1),'nodeId',(SELECT node_id FROM personal_vault WHERE singleton=1),'sequence',(SELECT restriction_sequence FROM personal_vault WHERE singleton=1),'quarantined',(SELECT restore_quarantined FROM personal_vault WHERE singleton=1),'events',json((SELECT json_group_array(json_object('sequence',sequence,'kind',kind,'object_id',object_id,'authority_epoch',authority_epoch,'created_at',created_at)) FROM (SELECT * FROM personal_restrictions ORDER BY sequence)))));
 END`);}

 private node(){return this.db.prepare('SELECT node_id,authority_epoch,vault_generation,restriction_sequence,restore_quarantined FROM personal_vault WHERE singleton=1').get() as {node_id:string;authority_epoch:number;vault_generation:number;restriction_sequence:number;restore_quarantined:number}|undefined;}
 private records(){return this.db.prepare('SELECT sequence,kind,object_id,authority_epoch,created_at FROM personal_restrictions ORDER BY sequence').all() as Restriction[];}
 /** Called only inside the explicit phrase-verified takeover transaction.
  * This is a new target baseline, never evidence of the source's latest state.
  * External writes precede the DB commit: interruption remains fail closed. */
 establishRestoredBaseline(runtimeId:string):void {
  const node=this.node(),runtime=this.db.prepare("SELECT id FROM personal_recovery_runtimes WHERE current=1 AND state='staged'").get() as {id:string}|undefined;
  if(!this.db.inTransaction||!node?.restore_quarantined||runtime?.id!==runtimeId)throw new BackupFailure('identity','需要已验证的恢复接管事务');
  const stamp='restored:'+runtimeId,prior=this.db.prepare('SELECT stamp,node_id FROM personal_backup_witness_stamp').get(),events=this.records(),now=Date.now();
  if((events.at(-1)?.sequence??0)!==node.restriction_sequence)throw new BackupFailure('identity','恢复限制记录不完整');
  const old=this.journal.read<Witness>('restriction-witness','current');
  if(old&&old.value.stamp!==stamp)this.journal.write('restriction-witness-history',old.value.stamp,old.value);
  this.journal.write('restriction-witness-baseline',stamp,{nodeId:node.node_id,runtimeId,sequence:node.restriction_sequence,observedAt:now,source:'explicit-restored-target-baseline',sourceFreshness:'unknown',sourceStamp:prior??null});
  this.journal.write('restriction-witness','current',{stamp,nodeId:node.node_id,baselineAt:now,observedAt:now,events});
  this.db.prepare('INSERT INTO personal_backup_witness_stamp VALUES(1,?,?) ON CONFLICT(singleton) DO UPDATE SET stamp=excluded.stamp,node_id=excluded.node_id').run(stamp,node.node_id);
  this.allowLazyBaseline=false;
 }
 private current(allowBaseline:boolean,excludeLast=false):Witness {const node=this.node();if(!node)throw new BackupFailure('identity','资料库尚未初始化，独立限制日志尚未建立');const stamp=this.db.prepare('SELECT stamp,node_id FROM personal_backup_witness_stamp WHERE singleton=1').get() as {stamp:string;node_id:string}|undefined,stored=this.journal.read<Witness>('restriction-witness','current');if(!stamp){if(stored||!allowBaseline||node.restore_quarantined)throw new BackupFailure('identity','独立限制日志缺失或恢复身份隔离，不能自动标记为最新');const all=this.records(),events=excludeLast?all.slice(0,-1):all,now=Date.now(),value={stamp:randomUUID(),nodeId:node.node_id,baselineAt:now,observedAt:now,events};if((events.at(-1)?.sequence??0)!==node.restriction_sequence)throw new BackupFailure('identity','初始限制日志与当前权限水位不一致');this.db.transaction(()=>{this.db.prepare('INSERT INTO personal_backup_witness_stamp VALUES(1,?,?)').run(value.stamp,node.node_id);this.journal.write('restriction-witness','current',value,0);this.journal.write('restriction-witness-baseline',value.stamp,{nodeId:node.node_id,sequence:node.restriction_sequence,observedAt:now,source:'explicit-feature-enable-live-database'});}).immediate();return value;}
  if(!stored||stored.value.stamp!==stamp.stamp||stored.value.nodeId!==node.node_id||stamp.node_id!==node.node_id)throw new BackupFailure('identity','独立限制日志丢失或不属于此节点；不能用备份库重建新鲜水位');return stored.value;
 }
 private append(input:{stamp:string|null;nodeId:string;sequence:number;quarantined:number;events:Restriction[]}){const record=this.journal.read<Witness>('restriction-witness','current'),event=input.events.at(-1),prefix=input.events.slice(0,-1);if(!event)throw new BackupFailure('identity','限制事件缺失');if(input.quarantined){this.journal.write('quarantined-restriction',randomUUID(),{nodeId:input.nodeId,stamp:input.stamp,event,observedAt:Date.now(),freshness:'unverified'});return;}if(!input.stamp)throw new BackupFailure('identity','独立限制日志身份缺失');let stored=record?.value;if(!stored){if(!this.allowLazyBaseline)throw new BackupFailure('identity','独立限制日志缺失，不能重新建立水位');if((prefix.at(-1)?.sequence??0)!==input.sequence)throw new BackupFailure('identity','初始限制日志不一致');const marker=this.journal.read('restriction-witness-baseline',input.stamp);if(marker)throw new BackupFailure('identity','独立限制日志已丢失');stored={stamp:input.stamp,nodeId:input.nodeId,baselineAt:Date.now(),observedAt:Date.now(),events:prefix};this.journal.write('restriction-witness-baseline',input.stamp,{nodeId:input.nodeId,sequence:input.sequence,observedAt:stored.observedAt,source:'explicit-feature-enable-live-database'});}
 if(stored.stamp!==input.stamp||stored.nodeId!==input.nodeId||JSON.stringify(prefix)!==JSON.stringify(stored.events)||event.sequence<=(stored.events.at(-1)?.sequence??0))throw new BackupFailure('identity','独立限制日志与事务不一致，已阻止撤权记录提交');this.journal.write('restriction-witness','current',{...stored,observedAt:Date.now(),events:input.events});this.allowLazyBaseline=false;}

 initialize(){try{this.current(true);return this.status();}catch(error){if(error instanceof BackupFailure)return {state:'blocked' as const,reason:error.message,sequence:null,observedAt:null,baselineAt:null};throw error;}}
 status(){try{const value=this.current(false),node=this.node()!;if(JSON.stringify(value.events)!==JSON.stringify(this.records())||(value.events.at(-1)?.sequence??0)!==node.restriction_sequence||node.restore_quarantined)throw new BackupFailure('identity','当前库与独立限制日志不一致或处于恢复隔离');return {state:'current' as const,reason:null,sequence:node.restriction_sequence,observedAt:value.observedAt,baselineAt:value.baselineAt};}catch(error){if(error instanceof BackupFailure)return {state:'blocked' as const,reason:error.message,sequence:null,observedAt:null,baselineAt:null};throw error;}}
 boundary():BackupBoundary {const state=this.status(),node=this.node();if(state.state!=='current'||!node)throw new BackupFailure('identity',state.reason??'独立限制日志不可用');return {nodeId:node.node_id,epoch:`${node.authority_epoch}:${node.vault_generation}`,restrictionSequence:state.sequence!,restrictionObservedAt:state.observedAt!};}
 close(){this.db.exec('DROP TRIGGER IF EXISTS temp.personal_backup_witness_insert');this.journal.close();}
}
