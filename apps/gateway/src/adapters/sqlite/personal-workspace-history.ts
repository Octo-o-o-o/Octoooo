import {readSaydoEventObservation} from "./personal-saydo-event-read.js";
import type Database from "better-sqlite3";
import type {PersonalVault} from "./personal-vault.js";
import {PersonalWorkspaceRead, type WorkspaceReadScope} from "./personal-workspace-read.js";
import {ClientError} from "../../modules/shared/client-error.js";

type Domain = "saydo" | "record" | "case" | "obligation" | "mandate" | "human";
type Audit = {sequence:number;operation:string;object_id:string;revision:number;created_at:number};
type Ref = {space_id:string;revision:number;case_id:string|null;object_id:string;hidden:number};
type HistoricalBody = {id:string;spaceId:string;revision:number;caseId?:string;ownerId?:string;updatedAt:number;[key:string]:unknown};
export interface WorkspaceHistoryEvent {
  id:string;domain:Domain;objectId:string;caseId:string|null;revision:number;
  operation:string;observedAt:number;body:unknown;evidence:"observed_write"|"migrated_snapshot";
}
export interface WorkspaceHistoryPage {
  scope:WorkspaceReadScope;events:WorkspaceHistoryEvent[];nextCursor:string|null;scanned:number;
  coverage:"local_persisted_revisions";
}
const operations: Record<Domain,ReadonlySet<string>> = {
  saydo:new Set(["saydo.event_received"]),
  record:new Set(["record.saved","record.owner_confirmed"]),
  case:new Set(["case.created","case.amended","case.pause","case.takeover","case.resume","case.closed","case.reopened","case.host_handoff_requested","case.host_handoff_completed"]),
  obligation:new Set(["obligation.created","obligation.read","obligation.later","obligation.resolve","obligation.defer","obligation.abandon","obligation.dispute","obligation.reopen"]),
  mandate:new Set(["mandate.proposed","mandate.revised","mandate.activated","mandate.revoked"]),
  human:new Set(["human.observed","human.source_updated","human.read","human.later","human.owner_decided"]),
};
const MAX_SCAN=200, MAX_EVENTS=20, MAX_DECODED=1024*1024, MAX_ENVELOPE=512*1024;
class PageCapacity extends Error {}

/** A read model of observed historical revisions, not an external conversation archive. */
export class PersonalWorkspaceHistory {
  private readonly reader:PersonalWorkspaceRead;
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault) {
    this.reader=new PersonalWorkspaceRead(db,vault);
  }

  list(spaceId:string,limit=20,cursor?:string):WorkspaceHistoryPage {
    if(!Number.isSafeInteger(limit)||limit<1||limit>MAX_EVENTS)throw new ClientError("记录分页数量需为1至20",400);
    return this.reader.read(spaceId,scope=>{
      const before=this.reader.decode(scope,"history",limit,cursor,Number.MAX_SAFE_INTEGER);
      const newest=this.db.prepare("SELECT sequence FROM personal_audit ORDER BY sequence DESC LIMIT 1").get() as {sequence:number}|undefined;
      if(newest&&(!Number.isSafeInteger(newest.sequence)||newest.sequence<1))throw new ClientError("节点记录序列超出可读取范围",422);
      const rows=this.db.prepare(`SELECT sequence,operation,object_id,revision,created_at FROM personal_audit WHERE sequence${cursor===undefined?"<=":"<"}? ORDER BY sequence DESC LIMIT ?`).all(before,MAX_SCAN+1) as Audit[];
      const events:WorkspaceHistoryEvent[]=[];let scanned=0,decoded=0,last:number|null=null;
      const budget={envelopeBytes:0};
      for(const row of rows.slice(0,MAX_SCAN)) {
        const domain=(Object.keys(operations) as Domain[]).find(kind=>operations[kind].has(row.operation));
        // Unknown namespaces do not acquire an invented meaning from current state.
        if(!domain){scanned++;last=row.sequence;continue;}
        let candidate:WorkspaceHistoryEvent|null;
        try{candidate=this.event(scope,domain,row,budget);}catch(error){
          if(!(error instanceof PageCapacity))throw error;
          if(!scanned)throw new ClientError("单条历史超出读取容量",413);
          break;
        }
        const bytes=candidate?Buffer.byteLength(JSON.stringify(candidate)):0;
        if(candidate && decoded+bytes>MAX_DECODED){
          if(!events.length)throw new ClientError("单条历史超出记录页容量，请在原始详情读取",413);
          break;
        }
        scanned++;last=row.sequence;decoded+=bytes;if(candidate)events.push(candidate);
        if(events.length===limit)break;
      }
      const more=last!==null&&rows.some(row=>row.sequence<last!);
      return {scope,events,scanned,nextCursor:more?this.reader.encode(scope,"history",limit,last!):null,coverage:"local_persisted_revisions"};
    });
  }

  private event(scope:WorkspaceReadScope,domain:Domain,audit:Audit,budget:{envelopeBytes:number}):WorkspaceHistoryEvent|null {
    if(!Number.isSafeInteger(audit.revision)||audit.revision<1)throw new ClientError("节点记录版本损坏",422);
    let body:unknown,evidence:WorkspaceHistoryEvent["evidence"]="observed_write",caseId:string|null=null;
    if(domain==="saydo"){
      const row=this.db.prepare("SELECT space_id,case_id,mapping_id,object_id,erased FROM personal_saydo_event_receipts WHERE id=?").get(audit.object_id) as {space_id:string;case_id:string;mapping_id:string;object_id:string;erased:number}|undefined;
      if(!row||row.erased||row.space_id!==scope.spaceId)return null;
      const parent=this.db.prepare("SELECT space_id,state FROM personal_cases WHERE id=?").get(row.case_id) as {space_id:string;state:string}|undefined;
      if(!parent||parent.state==="deleted")return null;if(parent.space_id!==scope.spaceId)throw new ClientError("来源事件所属事项空间损坏",422);
      this.envelopeBudget(budget,"SELECT length(envelope) AS n FROM personal_objects WHERE id=?",row.case_id);this.vault.caseDispatchState(scope.spaceId,row.case_id);
      this.envelopeBudget(budget,"SELECT length(envelope) AS n FROM personal_objects WHERE id=?",row.object_id);
      this.envelopeBudget(budget,"SELECT length(envelope) AS n FROM personal_objects WHERE id=?",'saydo-event-map:'+row.mapping_id);
      const body=readSaydoEventObservation(this.db,this.vault,scope.spaceId,audit.object_id);if(audit.revision!==1||body.observation.receivedAt!==audit.created_at)throw new ClientError("来源事件与原审计时间不一致",422);
      return {id:`local-audit:${audit.sequence}`,domain,objectId:audit.object_id,caseId:row.case_id,revision:1,operation:audit.operation,observedAt:audit.created_at,body,evidence};
    }
    if(domain==="record"){
      const row=this.db.prepare("SELECT space_id,state FROM personal_objects WHERE id=? AND kind='record'").get(audit.object_id) as {space_id:string;state:string}|undefined;
      if(!row||row.space_id!==scope.spaceId||row.state==="deleted")return null;
      this.envelopeBudget(budget,"SELECT length(envelope) AS n FROM personal_record_versions WHERE record_id=? AND space_id=? AND revision=? AND erased_at IS NULL",audit.object_id,scope.spaceId,audit.revision);
      const version=this.vault.recordVersion(scope.spaceId,audit.object_id,audit.revision);
      body=version.record;evidence=version.evidenceKind;
    }else{
      const queries:Record<Exclude<Domain,"record"|"saydo">,string>={
        case:"SELECT space_id,revision,NULL AS case_id,id AS object_id,state='deleted' AS hidden FROM personal_cases WHERE id=?",
        obligation:"SELECT space_id,revision,case_id,object_id,erased AS hidden FROM personal_obligations WHERE id=?",
        mandate:"SELECT space_id,revision,case_id,object_id,erased AS hidden FROM personal_mandates WHERE id=?",
        human:"SELECT space_id,revision,case_id,object_id,erased AS hidden FROM personal_human_requests WHERE id=?",
      };
      const ref=this.db.prepare(queries[domain]).get(audit.object_id) as Ref|undefined;
      if(!ref||ref.space_id!==scope.spaceId||ref.hidden)return null;
      caseId=domain==="case"?audit.object_id:ref.case_id;
      if(!caseId)throw new ClientError("历史事项关联损坏",422);
      const parent=this.db.prepare("SELECT state,space_id FROM personal_cases WHERE id=?").get(caseId) as {state:string;space_id:string}|undefined;
      if(!parent||parent.state==="deleted")return null;
      if(parent.space_id!==scope.spaceId)throw new ClientError("历史事项空间损坏",422);
      this.envelopeBudget(budget,"SELECT length(envelope) AS n FROM personal_objects WHERE id=?",caseId);
      this.vault.caseDispatchState(scope.spaceId,caseId);
      if(audit.revision>ref.revision)throw new ClientError("节点记录引用未来版本",422);
      const tables={case:["personal_case_revisions","case_id"],obligation:["personal_obligation_versions","id"],mandate:["personal_mandate_versions","id"],human:["personal_human_versions","id"]} as const;
      const [table,idColumn]=tables[domain];
      const version=this.db.prepare(`SELECT object_id FROM ${table} WHERE ${idColumn}=? AND revision=?`).get(audit.object_id,audit.revision) as {object_id:string}|undefined;
      if(!version)throw new ClientError("节点记录历史映射缺失",422);
      const expectedId=`case-revision:${domain==="case"?"":domain+":"}${audit.object_id}:${audit.revision}`;
      if(version.object_id!==expectedId)throw new ClientError("节点记录历史命名空间损坏",422);
      this.envelopeBudget(budget,"SELECT length(envelope) AS n FROM personal_objects WHERE id=?",version.object_id);
      const item=this.vault.readCaseObject<HistoricalBody>(scope.spaceId,version.object_id);
      if(!item||item.revision!==1||item.value.id!==audit.object_id||item.value.spaceId!==scope.spaceId||item.value.revision!==audit.revision||
        (domain!=="case"&&item.value.caseId!==caseId)||(domain==="human"&&item.value.ownerId!==scope.ownerId))throw new ClientError("节点记录历史身份损坏",422);
      body=item.value;
    }
    const value=body as {updatedAt?:unknown};
    if(!Number.isSafeInteger(value.updatedAt)||value.updatedAt!==audit.created_at)throw new ClientError("节点记录与历史时间不匹配",422);
    return {id:`local-audit:${audit.sequence}`,domain,objectId:audit.object_id,caseId,revision:audit.revision,operation:audit.operation,observedAt:audit.created_at,body,evidence};
  }

  private envelopeBudget(budget:{envelopeBytes:number},sql:string,...args:Array<string|number>):void {
    const row=this.db.prepare(sql).get(...args) as {n:number}|undefined;
    if(!row||!Number.isSafeInteger(row.n)||row.n<1)throw new ClientError("历史正文缺失",422);
    if(row.n>MAX_ENVELOPE)throw new ClientError("历史正文超过安全读取容量",413);
    if(budget.envelopeBytes+row.n>4*1024*1024)throw new PageCapacity();
    budget.envelopeBytes+=row.n;
  }
}
