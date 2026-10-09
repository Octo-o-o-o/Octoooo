import {createHash} from "node:crypto";
import type Database from "better-sqlite3";
import type {PersonalVault} from "./personal-vault.js";
import type {PersonalDataAccess} from "./personal-data-access.js";
import type {McpAuthHandle,McpIdentityPort} from "../../modules/shared/mcp-identity.js";
import type {DataPrincipal} from "../../modules/shared/data-principal.js";
import {ClientError} from "../../modules/shared/client-error.js";
const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(x);
export interface RecipientReportInput {spaceId:string;contextId:string;clientReceiptId:string;payloadDigest:string;report:"received"|"used"}
interface Report extends RecipientReportInput {id:string;dispatchId:string;caseId:string;recordIds:string[];principal:Readonly<DataPrincipal>;observedAt:number;statement:"authenticated_principal_report"}
/** A recipient assertion is never independent delivery/completion evidence or a refund authority. */
export class PersonalRecipientReports {
 constructor(private db:Database.Database,private vault:PersonalVault,private identity:McpIdentityPort & {usesDatabase(db:Database.Database):boolean},private data:PersonalDataAccess){if(!vault.usesDatabase(db)||!data.usesDatabase(db)||!identity.usesDatabase(db))throw new Error("Recipient reports require authoritative database");}
 report(handle:McpAuthHandle,input:RecipientReportInput){
  if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==5||Object.keys(input).some(k=>!["spaceId","contextId","clientReceiptId","payloadDigest","report"].includes(k))||![input.spaceId,input.contextId,input.clientReceiptId].every(id)||!/^[a-f0-9]{64}$/.test(input.payloadDigest)||!["received","used"].includes(input.report))throw new ClientError("接收方声明字段无效",400);
  return this.identity.withAuthenticated(handle,()=>this.db.transaction(()=>{
   const auth=this.identity.assertScope(handle,"receipt:write");
   const evidence=this.data.assertRecipientReport(input.spaceId,input.contextId,auth.principal,auth.expected,input.payloadDigest);
   const key=createHash("sha256").update(JSON.stringify([auth.principal.id,input.clientReceiptId])).digest("hex"),objectId=`data-recipient-report:${key}`;
   const row=this.db.prepare("SELECT * FROM personal_data_recipient_reports WHERE id=?").get(key) as {object_id:string;erased:number;quarantined:number;space_id:string;context_id:string;principal_id:string;dispatch_id:string;report_kind:string}|undefined;
   if(row){const item=this.vault.readCaseObject<Report>(input.spaceId,row.object_id),r=item?.value;
    if(row.erased||row.quarantined||!r||item!.revision!==1||r.id!==key||row.object_id!==objectId||r.spaceId!==row.space_id||r.contextId!==row.context_id||r.principal.id!==row.principal_id||r.dispatchId!==row.dispatch_id||r.report!==row.report_kind||JSON.stringify(r.principal)!==JSON.stringify(auth.principal)||Object.entries(input).some(([k,v])=>r[k as keyof Report]!==v))throw new ClientError("声明标识已使用、已删除或身份损坏",409);
    return this.ack(r);
   }
   const count=this.db.prepare("SELECT count(*) AS n FROM personal_data_recipient_reports WHERE context_id=?").get(input.contextId) as {n:number};
   if(count.n>=32)throw new ClientError("本资料包声明已达32条限额",429);
   const report:Report={...input,id:key,dispatchId:evidence.dispatchId,caseId:evidence.caseId,recordIds:evidence.recordIds,principal:auth.principal,observedAt:evidence.observedAt,statement:"authenticated_principal_report"};
   this.vault.writeCaseObject(input.spaceId,objectId,1,report);
   this.db.prepare("INSERT INTO personal_data_recipient_reports(id,space_id,context_id,dispatch_id,principal_id,object_id,report_kind) VALUES(?,?,?,?,?,?,?)").run(key,input.spaceId,input.contextId,evidence.dispatchId,auth.principal.id,objectId,input.report);
   this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,1,?)").run(`data.recipient_reported_${input.report}`,key,evidence.observedAt);
   return this.ack(report);
  }).immediate());
 }
 private ack(r:Report){return {id:r.id,report:r.report,evidence:"authenticated_principal_report" as const,businessCompletion:"not_proven" as const,dispatchBudget:"unchanged" as const};}
}
