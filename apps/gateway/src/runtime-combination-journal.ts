import Database from "better-sqlite3";
import {createHash,randomUUID} from "node:crypto";
import {join,resolve} from "node:path";
import {ensurePrivateDirectory,ensurePrivateSqlite,existingSqliteSidecarIdentities,finalizePrivateSqlite,inspectPersistentPath} from "./private-fs.js";

export interface RuntimeCombination {
 env:{path:string;sha256:string};
 runtime:{kind:"bundled-bootstrap"|"release";root:string;manifestSha256:string;tupleDigest:string;manifestPath?:string};
 data:{database:string;events:string;attachments:string};
 origin:{kind:"legacy-restore"|"restore"|"configuration"|"upgrade"|"rollback"|"forward-repair";operationId:string;revision:number};
 mode:"run"|"read_only";
}
export interface RuntimeSelectionIntent {
 id:string;revision:number;phase:"pending"|"committed"|"aborted";previousId:string|null;
 combination:RuntimeCombination;digest:string;
}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const sha=/^[a-f0-9]{64}$/u;
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
function normalize(value:RuntimeCombination):RuntimeCombination{
 if(!value||!value.env||!value.runtime||!value.data||!value.origin)throw Error("Incomplete runtime combination");
 const manifestPath=value.runtime.manifestPath??join(value.runtime.root,"manifest.json");
 for(const path of [value.env.path,value.runtime.root,manifestPath,value.data.database,value.data.events,value.data.attachments])if(typeof path!=="string"||path!==resolve(path)||path.length>4096)throw Error("Runtime combination path invalid");
 for(const digest of [value.env.sha256,value.runtime.manifestSha256,value.runtime.tupleDigest])if(typeof digest!=="string"||!sha.test(digest))throw Error("Runtime combination evidence missing");
 if(!["bundled-bootstrap","release"].includes(value.runtime.kind)||!["run","read_only"].includes(value.mode)||!["legacy-restore","restore","configuration","upgrade","rollback","forward-repair"].includes(value.origin.kind)||!uuid.test(value.origin.operationId)||!Number.isSafeInteger(value.origin.revision)||value.origin.revision<0)throw Error("Runtime combination origin invalid");
 // Fixed key order, copied primitive fields. Never persist callers' extra
 // execution flags, credentials or self-declared trusted/compatible claims.
 return {env:{path:value.env.path,sha256:value.env.sha256},runtime:{kind:value.runtime.kind,root:value.runtime.root,manifestSha256:value.runtime.manifestSha256,tupleDigest:value.runtime.tupleDigest,manifestPath},data:{database:value.data.database,events:value.data.events,attachments:value.data.attachments},origin:{kind:value.origin.kind,operationId:value.origin.operationId,revision:value.origin.revision},mode:value.mode};
}

/** Selection metadata only. It never starts a process or returns a trusted
 * executable permit. The supervisor must verify original journal linkage,
 * release trust and real file identities on every resolve under the shared
 * home lease. Missing evidence cannot be repaired by this journal itself. */
export class RuntimeCombinationJournal {
 private readonly db:Database.Database;
 readonly path:string;
 constructor(home:string){
  const root=resolve(home);ensurePrivateDirectory(root);this.path=join(root,"runtime-selection.sqlite");
  const existed=inspectPersistentPath(this.path).exists;ensurePrivateSqlite(this.path);const prior=existingSqliteSidecarIdentities(this.path);this.db=new Database(this.path,{timeout:0});
  try{
   if(existed&&this.db.pragma("user_version",{simple:true})!==1)throw Error("Runtime selection journal damaged or unsupported");
   this.db.pragma("journal_mode=DELETE");this.db.pragma("synchronous=FULL");
   if(!existed)this.db.transaction(()=>{
    this.db.exec("CREATE TABLE selections(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,phase TEXT NOT NULL,previous_id TEXT,body TEXT NOT NULL,digest TEXT NOT NULL);CREATE UNIQUE INDEX one_pending ON selections((1)) WHERE phase='pending';CREATE TABLE selection_events(id TEXT NOT NULL,revision INTEGER NOT NULL,phase TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(id,revision));CREATE TABLE active_selection(singleton INTEGER PRIMARY KEY CHECK(singleton=1),id TEXT,revision INTEGER NOT NULL);INSERT INTO active_selection VALUES(1,NULL,0);");this.db.pragma("user_version=1");
   }).immediate();
   if((this.db.prepare("SELECT count(*) AS n FROM active_selection").get() as {n:number}).n!==1)throw Error("Runtime selection pointer damaged");
   finalizePrivateSqlite(this.path,prior);
  }catch(error){this.db.close();throw error;}
 }
 close(){this.db.close();}
 private pointer(){const row=this.db.prepare("SELECT id,revision FROM active_selection WHERE singleton=1").get() as {id:string|null;revision:number}|undefined;if(!row||!Number.isSafeInteger(row.revision)||row.revision<0||(row.id!==null&&!uuid.test(row.id)))throw Error("Runtime selection pointer damaged");return row;}
 get(id:string):RuntimeSelectionIntent{
  if(!uuid.test(id))throw Error("Runtime selection identity invalid");
  const row=this.db.prepare("SELECT revision,phase,previous_id AS previousId,body,digest FROM selections WHERE id=?").get(id) as {revision:number;phase:RuntimeSelectionIntent["phase"];previousId:string|null;body:string;digest:string}|undefined;
  if(!row||!Number.isSafeInteger(row.revision)||row.revision<0||!["pending","committed","aborted"].includes(row.phase)||(row.previousId!==null&&!uuid.test(row.previousId)))throw Error("Runtime selection record damaged");
  const combination=normalize(JSON.parse(row.body) as RuntimeCombination),digest=hash({id,previousId:row.previousId,combination});
  if(digest!==row.digest)throw Error("Runtime selection digest damaged");
  const event=this.db.prepare("SELECT phase,digest FROM selection_events WHERE id=? AND revision=?").get(id,row.revision) as {phase:string;digest:string}|undefined;
  if(event?.phase!==row.phase||event.digest!==digest)throw Error("Runtime selection audit damaged");
  return {id,revision:row.revision,phase:row.phase,previousId:row.previousId,combination,digest};
 }
 current():RuntimeSelectionIntent|null{return this.db.transaction(()=>{const pointer=this.pointer();if(!pointer.id)return null;const value=this.get(pointer.id);if(value.phase!=="committed")throw Error("Runtime selection is not committed");return value;})();}
 pending():RuntimeSelectionIntent|null{const row=this.db.prepare("SELECT id FROM selections WHERE phase='pending'").get() as {id:string}|undefined;return row?this.get(row.id):null;}
 selectedForVerification():RuntimeSelectionIntent{
  return this.db.transaction(()=>{
   if(this.pending())throw Error("Runtime combination transition is pending; ordinary startup blocked");
   const selected=this.current();if(!selected)throw Error("Runtime combination has no committed selection");
   if(selected.combination.mode!=="run")throw Error("Runtime combination is read-only; ordinary startup blocked");
   return selected;
  })();
 }
 stage(expectedSelectionId:string|null,input:RuntimeCombination):RuntimeSelectionIntent{
  const combination=normalize(input);
  return this.write(()=>{
   const pointer=this.pointer();if(pointer.id!==expectedSelectionId)throw Error("Runtime combination selection changed");
   if(pointer.id)this.get(pointer.id);
   if((this.db.prepare("SELECT count(*) AS n FROM selections").get() as {n:number}).n>=1000)throw Error("Runtime selection history limit reached; explicit maintenance required");
   const id=randomUUID(),digest=hash({id,previousId:pointer.id,combination});
   this.db.prepare("INSERT INTO selections VALUES(?,0,'pending',?,?,?)").run(id,pointer.id,JSON.stringify(combination),digest);
   this.db.prepare("INSERT INTO selection_events VALUES(?,0,'pending',?)").run(id,digest);return this.get(id);
  });
 }
 /** Caller supplies the exact digest already committed by the original
  * operation journal. This is a linkage CAS, not proof of release trust.
  * The integration resolver must re-read the actual source journal; it must
  * never accept this digest from an HTTP/IPC body's claimed 'verified' field. */
 commitLinked(id:string,revision:number,upstreamIntentDigest:string):RuntimeSelectionIntent{
  return this.write(()=>{
   const value=this.get(id),pointer=this.pointer();
   if(value.phase!=="pending"||value.revision!==revision||pointer.id!==value.previousId||upstreamIntentDigest!==value.digest)throw Error("Runtime selection linkage changed");
   const updated=this.db.prepare("UPDATE selections SET revision=revision+1,phase='committed' WHERE id=? AND revision=? AND phase='pending'").run(id,revision);if(updated.changes!==1)throw Error("Runtime selection CAS failed");
   this.db.prepare("INSERT INTO selection_events VALUES(?,?,'committed',?)").run(id,revision+1,value.digest);
   const selected=this.db.prepare("UPDATE active_selection SET id=?,revision=revision+1 WHERE singleton=1 AND revision=?").run(id,pointer.revision);if(selected.changes!==1)throw Error("Runtime pointer CAS failed");return this.get(id);
  });
 }
 /** Upstream rollback must already be read from its actual durable journal by
  * the supervisor. Aborting retains the original active pointer and history. */
 abortLinked(id:string,revision:number,upstreamIntentDigest:string):RuntimeSelectionIntent{
  return this.write(()=>{const value=this.get(id),pointer=this.pointer();if(value.phase!=="pending"||value.revision!==revision||pointer.id!==value.previousId||value.digest!==upstreamIntentDigest)throw Error("Runtime abort linkage changed");
   const changed=this.db.prepare("UPDATE selections SET revision=revision+1,phase='aborted' WHERE id=? AND revision=? AND phase='pending'").run(id,revision);if(changed.changes!==1)throw Error("Runtime abort CAS changed");
   this.db.prepare("INSERT INTO selection_events VALUES(?,?,'aborted',?)").run(id,revision+1,value.digest);return this.get(id);});
 }
 private write<T>(action:()=>T):T{const prior=existingSqliteSidecarIdentities(this.path);try{return this.db.transaction(action).immediate();}finally{finalizePrivateSqlite(this.path,prior);}}
}
