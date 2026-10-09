import type Database from "better-sqlite3";
import type {PersonalHumanRequest} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import {PersonalWorkspaceRead,type WorkspaceReadScope} from "./personal-workspace-read.js";
import {ClientError} from "../../modules/shared/client-error.js";

export interface WorkspacePendingPage {
  scope:WorkspaceReadScope;requests:PersonalHumanRequest[];nextCursor:string|null;scanned:number;
  coverage:"observed_native_human_requests";
}

/** Cross-case attention projection. This does not create decision sessions or action permits. */
export class PersonalWorkspacePending {
  private readonly reader:PersonalWorkspaceRead;
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault) {
    this.reader=new PersonalWorkspaceRead(db,vault);
  }
  list(spaceId:string,limit=20,cursor?:string):WorkspacePendingPage {
    if(!Number.isSafeInteger(limit)||limit<1||limit>20)throw new ClientError("待回应分页数量需为1至20",400);
    return this.reader.read(spaceId,scope=>{
      const after=this.reader.decode(scope,"pending",limit,cursor,"");
      const rows=this.db.prepare(`SELECT id,case_id,object_id,revision FROM personal_human_requests
        WHERE space_id=? AND erased=0 AND id>? ORDER BY id LIMIT 101`).all(spaceId,after) as Array<{id:string;case_id:string;object_id:string;revision:number}>;
      const requests:PersonalHumanRequest[]=[];let scanned=0,last:string|null=null,bytes=0,envelopeBytes=0;
      for(const row of rows.slice(0,100)){
        const parent=this.db.prepare("SELECT state,space_id FROM personal_cases WHERE id=?").get(row.case_id) as {state:string;space_id:string}|undefined;
        if(!parent||parent.state==="deleted"){scanned++;last=row.id;continue;}
        if(parent.space_id!==scope.spaceId)throw new ClientError("待回应事项空间损坏",422);
        const readBytes=this.envelope(row.case_id,64*1024)+this.envelope(row.object_id,512*1024);
        if(envelopeBytes+readBytes>4*1024*1024)break;
        envelopeBytes+=readBytes;this.vault.caseDispatchState(spaceId,row.case_id);
        const item=this.vault.readCaseObject<PersonalHumanRequest>(spaceId,row.object_id);
        if(!item||item.revision!==row.revision||item.value.revision!==row.revision||item.value.id!==row.id||item.value.caseId!==row.case_id||item.value.spaceId!==spaceId||item.value.ownerId!==scope.ownerId)
          throw new ClientError("待回应身份或版本损坏",422);
        const request=item.value;
        if(!Array.isArray(request.attempts)||request.attempts.length>32)throw new ClientError("回应尝试超过列表读取容量",413);
        for(const attempt of request.attempts){
          const current=this.db.prepare("SELECT state FROM personal_dispatches WHERE id=?").get(attempt.dispatchId) as {state:PersonalHumanRequest["attempts"][number]["state"]}|undefined;
          if(!current)throw new ClientError("回应出站尝试缺失",422);
          attempt.state=current.state;
        }
        // Read/later and local decision do not resolve the original native request.
        const include=request.remoteState.state!=="resolved";
        const size=include?Buffer.byteLength(JSON.stringify(request)):0;
        if(bytes+size>1024*1024){if(!requests.length)throw new ClientError("待回应正文超过列表容量",413);break;}
        scanned++;last=row.id;bytes+=size;if(include)requests.push(request);
        if(requests.length===limit)break;
      }
      const more=last!==null&&rows.some(row=>row.id>last!);
      return {scope,requests,scanned,nextCursor:more?this.reader.encode(scope,"pending",limit,last!):null,coverage:"observed_native_human_requests"};
    });
  }
  private envelope(id:string,max:number):number {
    const row=this.db.prepare("SELECT length(envelope) AS n FROM personal_objects WHERE id=? AND state='active'").get(id) as {n:number}|undefined;
    if(!row||!Number.isSafeInteger(row.n)||row.n<1)throw new ClientError("待回应正文缺失",422);
    if(row.n>max)throw new ClientError("待回应正文超过安全读取容量",413);
    return row.n;
  }
}
