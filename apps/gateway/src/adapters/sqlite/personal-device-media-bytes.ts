import type Database from "better-sqlite3";
import {createHash} from "node:crypto";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import type {PersonalAttachments} from "./personal-attachments.js";
import type {DataAttachmentSubject} from "../../modules/shared/personal-data-media.js";
import {validateAttachmentSubjects} from "../../modules/shared/personal-data-media.js";
import {ClientError} from "../../modules/shared/client-error.js";

declare const preparedMedia:unique symbol;
export interface PreparedMediaBytes {readonly [preparedMedia]:true}
interface Entry {spaceId:string;expected:PersonalWriteBoundary;subjects:DataAttachmentSubject[];buffers:Buffer[];expiresAtMonotonic:number;lastMonotonic:number;deadline?:ReturnType<typeof setTimeout>;state:"prepared"|"handed"|"closed"}
/** Bounded byte ownership only, no Grant/Dispatch authority. A trusted final writer must separately
 * validate actual processor/disclosure/action grants in the same synchronous write boundary. */
export class PersonalDeviceMediaBytes {
 private readonly entries=new Map<PreparedMediaBytes,Entry>();
 private readonly unobserveLock:()=>void;private readonly unobserveDeletion:()=>void;private disposed=false;
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly attachments:PersonalAttachments){if(!vault.usesDatabase(db)||!attachments.usesDatabase(db))throw Error("Media bytes require same DB");this.unobserveLock=vault.onLock(()=>this.clear());this.unobserveDeletion=vault.onAttachmentDeletion(()=>this.clear());}
 private fail():never{throw new ClientError("原媒体字节或资料边界已失效",409);}
 private current(entry:Entry){const now=performance.now();if(!Number.isFinite(now)||now<entry.lastMonotonic||now>=entry.expiresAtMonotonic||this.disposed||entry.state==="closed")this.fail();entry.lastMonotonic=now;this.vault.withObservedTime(()=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(entry.expected);for(const subject of entry.subjects)this.attachments.dataSubject(entry.spaceId,subject);}).immediate());}
 async prepare(spaceId:string,subjects:DataAttachmentSubject[],expected:PersonalWriteBoundary,signal?:AbortSignal):Promise<PreparedMediaBytes>{
  validateAttachmentSubjects(subjects);if(this.disposed)this.fail();if(this.entries.size>=2)throw new ClientError("媒体编译并发容量已满",429);
  const ticket=Object.freeze({}) as PreparedMediaBytes,entry:Entry={spaceId,subjects:structuredClone(subjects),expected:structuredClone(expected),buffers:[],expiresAtMonotonic:performance.now()+30000,lastMonotonic:performance.now(),state:"prepared"};
  this.current(entry);this.entries.set(ticket,entry);entry.deadline=setTimeout(()=>this.close(ticket),30000).unref();
  try{
   for(const subject of entry.subjects){
    this.current(entry);if(signal?.aborted)this.fail();const download=this.attachments.download(spaceId,subject.id,subject.revision),target=Buffer.alloc(subject.byteLength);entry.buffers.push(target);let offset=0;
    for await(const chunk of download.body){try{if(signal?.aborted||download.signal.aborted||entry.state!=="prepared")this.fail();this.current(entry);if(offset+chunk.length>target.length)this.fail();chunk.copy(target,offset);offset+=chunk.length;}finally{chunk.fill(0);}}
    if(offset!==target.length||createHash("sha256").update(target).digest("hex")!==subject.sha256)this.fail();
   }
   this.current(entry);return ticket;
  }catch(error){this.close(ticket);throw error;}
 }
 /** Copy into one bounded, canonical payload before admission. No network effect here. */
 encode<T>(ticket:PreparedMediaBytes,encoder:(parts:ReadonlyArray<{subject:Readonly<DataAttachmentSubject>;bytes:Buffer}>)=>T):T{
  const e=this.entries.get(ticket);if(!e||e.state!=="prepared")this.fail();this.current(e);
  for(let i=0;i<e.subjects.length;i++)if(createHash("sha256").update(e.buffers[i]!).digest("hex")!==e.subjects[i]!.sha256)this.fail();
  const result=encoder(e.subjects.map((subject,i)=>({subject,bytes:e.buffers[i]!})));
  if(result!==null&&(typeof result==="object"||typeof result==="function")&&"then" in result){void Promise.resolve(result).catch(()=>{});throw new ClientError("媒体编码必须同步",409);}
  this.current(e);return result;
 }
 /** The final writer also checks the stored encoded-payload digest and grants; this only
  * reconfirms original attachment identity and original clear bytes immediately before it. */
 assertCurrent(ticket:PreparedMediaBytes):void{const e=this.entries.get(ticket);if(!e)this.fail();this.current(e);}
 beforeWrite(ticket:PreparedMediaBytes):void{const e=this.entries.get(ticket);if(!e||e.state!=="prepared")this.fail();this.current(e);for(let i=0;i<e.subjects.length;i++)if(createHash("sha256").update(e.buffers[i]!).digest("hex")!==e.subjects[i]!.sha256)this.fail();this.current(e);e.state="handed";}
 close(ticket:PreparedMediaBytes):void{const e=this.entries.get(ticket);if(!e)return;e.state="closed";if(e.deadline)clearTimeout(e.deadline);for(const b of e.buffers)b.fill(0);e.buffers.length=0;this.entries.delete(ticket);}
 private clear():void{for(const ticket of this.entries.keys())this.close(ticket);}
 dispose():void{this.disposed=true;this.clear();this.unobserveLock();this.unobserveDeletion();}
}
