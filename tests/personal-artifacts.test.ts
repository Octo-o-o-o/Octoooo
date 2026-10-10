import Database from "better-sqlite3";
import {randomUUID} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {expect,it} from "vitest";
import type {PersonalArtifactImport,PersonalWriteBoundary} from "@anyvia/contracts/types";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalAttachments} from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";
import {PersonalArtifacts} from "../apps/gateway/src/adapters/sqlite/personal-artifacts.js";
import {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {Store} from "../apps/gateway/src/store.js";
import {createBackup,prepareRestore,verifyBackup} from "../apps/gateway/src/backup.js";
import {writePrivateFileExclusive} from "../apps/gateway/src/private-fs.js";

async function fixture(){
  const directory=mkdtempSync(join(tmpdir(),"anyvia-artifacts-")),db=new Database(":memory:"),vault=new PersonalVault(db);
  await vault.initialize("synthetic-artifact-recovery-phrase");
  const files=new PersonalAttachments(db,vault,join(directory,"files")),cases=new PersonalCases(db,vault),artifacts=new PersonalArtifacts(db,vault,files,cases);
  const boundary=():PersonalWriteBoundary=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
  async function input(bytes="private artifact bytes"):Promise<PersonalArtifactImport>{
    const buffer=Buffer.from(bytes),pending=files.prepareOwnerUpload({spaceId:"unified",fileName:"same-name.txt",mimeType:"text/plain",byteLength:buffer.length,uploadId:randomUUID()},boundary());
    const ready=await files.uploadOwner("unified",pending.id,pending.revision,(async function*(){yield buffer;})(),boundary());
    return {artifactId:randomUUID(),versionId:randomUUID(),spaceId:"unified",title:"Private artifact title",expectedRevision:0,parentVersionId:null,attachmentId:ready.id,attachmentRevision:ready.revision,sha256:ready.sha256!,source:{kind:"owner_import",control:"unverified",caseId:null,threadId:null,turnId:null,producer:"Owner supplied source",sourceId:"import:test"}};
  }
  return {db,vault,files,cases,artifacts,boundary,input,close:async()=>{await files.dispose();vault.dispose();db.close();rmSync(directory,{recursive:true,force:true});}};
}
it("UPGRADE.T11.940 artifact identity survives same-name versions without inheriting acceptance",async()=>{
  const f=await fixture();try{
    const input=await f.input(),first=f.artifacts.importOwner(input,f.boundary());
    expect(f.artifacts.importOwner(input,f.boundary())).toEqual(first);
    const accepted=f.artifacts.acceptOwner("unified",input.artifactId,1,input.versionId,input.sha256,f.boundary());
    const secondInput={...await f.input("changed bytes"),artifactId:input.artifactId,expectedRevision:accepted.revision,parentVersionId:input.versionId};
    const second=f.artifacts.importOwner(secondInput,f.boundary());
    expect(second.version.number).toBe(2);expect(second.artifact.latestVersionId).toBe(secondInput.versionId);expect(second.artifact.acceptedVersionId).toBe(input.versionId);
    expect(f.artifacts.version("unified",input.artifactId,input.versionId).sha256).toBe(input.sha256);
    expect(()=>f.artifacts.importOwner({...secondInput,versionId:randomUUID()},f.boundary())).toThrow("变化");
    const separate=f.artifacts.importOwner(await f.input(),f.boundary());expect(separate.artifact.id).not.toBe(input.artifactId);
    expect(JSON.stringify(f.db.prepare("SELECT * FROM personal_objects").all())).not.toContain(input.title);
  }finally{await f.close();}
});
it("UPGRADE.T11.941 artifact imports reject cross-space bytes, stale authority and forged source control",async()=>{
  const f=await fixture();try{
    const input=await f.input(),other=f.vault.createSpace("another");
    expect(()=>f.artifacts.importOwner({...input,spaceId:other.id},f.boundary())).toThrow("不存在");
    expect(()=>f.artifacts.importOwner({...input,sha256:"a".repeat(64)},f.boundary())).toThrow("哈希");
    expect(()=>f.artifacts.importOwner({...input,source:{...input.source,control:"verified"}} as unknown as PersonalArtifactImport,f.boundary())).toThrow("来源");
    expect(()=>f.artifacts.importOwner(input,{...f.boundary(),restrictionSequence:99999})).toThrow();
    const result=f.artifacts.importOwner(input,f.boundary());expect(result.version.source.control).toBe("unverified");
    f.vault.lock();expect(()=>f.artifacts.list("unified")).toThrow("解锁");
  }finally{await f.close();}
});
it("UPGRADE.T11.942 artifact cursors bind space, mutation and authenticated identity",async()=>{
  const f=await fixture();try{
    for(let i=0;i<3;i++)f.artifacts.importOwner(await f.input(String(i)),f.boundary());
    const page=f.artifacts.list("unified",1);expect(page.nextCursor).not.toBeNull();
    expect(f.artifacts.list("unified",1,page.nextCursor!).artifacts[0]?.id).not.toBe(page.artifacts[0]!.id);
    const other=f.vault.createSpace("other");expect(()=>f.artifacts.list(other.id,1,page.nextCursor!)).toThrow("游标");
    f.artifacts.importOwner(await f.input("four"),f.boundary());expect(()=>f.artifacts.list("unified",1,page.nextCursor!)).toThrow("失效");
    f.db.prepare("UPDATE personal_artifacts SET revision=revision+1 WHERE id=?").run(page.artifacts[0]!.id);expect(()=>f.artifacts.get("unified",page.artifacts[0]!.id)).toThrow("损坏");
  }finally{await f.close();}
});
it("UPGRADE.T11.943 referenced bytes cannot silently erase artifact metadata even after projection loss",async()=>{
  const f=await fixture();try{
    const input=await f.input();f.artifacts.importOwner(input,f.boundary());
    f.db.prepare("DELETE FROM personal_artifact_versions WHERE id=?").run(input.versionId);
    expect(()=>f.files.deleteOwner("unified",input.attachmentId,input.attachmentRevision,f.boundary())).toThrow("仍被成果引用");
    f.artifacts.deleteOwner("unified",input.artifactId,1,f.boundary());
    f.files.deleteOwner("unified",input.attachmentId,input.attachmentRevision,f.boundary());
    expect(()=>f.artifacts.get("unified",input.artifactId)).toThrow("不存在");
    expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(`case-revision:artifact:${input.versionId}`)).toEqual({envelope:""});
  }finally{await f.close();}
});
it("UPGRADE.T11.944 deleting a source case erases every version while owner deletion retains separately managed files",async()=>{
  const f=await fixture();try{
    const c=f.cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"source case",expectations:[],hardConstraints:[]},"owner"),input=await f.input();input.source.caseId=c.id;
    f.artifacts.importOwner(input,f.boundary());f.cases.delete("unified",c.id,c.revision,"owner",f.boundary());
    expect(()=>f.artifacts.get("unified",input.artifactId)).toThrow("不存在");
    const separate=await f.input();f.artifacts.importOwner(separate,f.boundary());
    expect(f.artifacts.deleteOwner("unified",separate.artifactId,1,f.boundary())).toEqual({deleted:true,filesRetained:true});
    expect(f.files.inspectReady("unified",separate.attachmentId,separate.attachmentRevision).sha256).toBe(separate.sha256);
    expect(()=>f.artifacts.importOwner(separate,f.boundary())).toThrow("已使用");
  }finally{await f.close();}
});
it("UPGRADE.T11.948 real backup restores encrypted artifact identity, accepted version and authenticated file bytes",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"anyvia-artifact-backup-")),path=join(directory,"node.sqlite"),store=new Store(path),vault=new PersonalVault(store.database),files=new PersonalAttachments(store.database,vault,path+".attachments"),cases=new PersonalCases(store.database,vault),artifacts=new PersonalArtifacts(store.database,vault,files,cases),phrase="synthetic-artifact-backup-recovery";
  try{
    writePrivateFileExclusive(join(directory,".env"),"\n");writePrivateFileExclusive(join(directory,"events.jsonl"),"");await vault.initialize(phrase);
    const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence},bytes=Buffer.from("artifact bytes survive backup");
    const pending=files.prepareOwnerUpload({spaceId:"unified",fileName:"backup.txt",mimeType:"text/plain",byteLength:bytes.length,uploadId:randomUUID()},expected),ready=await files.uploadOwner("unified",pending.id,pending.revision,(async function*(){yield bytes;})(),expected);
    const input:PersonalArtifactImport={artifactId:randomUUID(),versionId:randomUUID(),spaceId:"unified",title:"backup result",expectedRevision:0,parentVersionId:null,attachmentId:ready.id,attachmentRevision:ready.revision,sha256:ready.sha256!,source:{kind:"owner_import",control:"unverified",caseId:null,threadId:null,turnId:null,producer:"owner",sourceId:"backup"}};
    artifacts.importOwner(input,expected);artifacts.acceptOwner("unified",input.artifactId,1,input.versionId,input.sha256,expected);
    const backup=await createBackup({DOTENV_CONFIG_PATH:join(directory,".env"),OCTO_DB_PATH:path,OCTO_EVENT_LOG:join(directory,"events.jsonl"),OCTO_BACKUP_DIR:join(directory,"backups")},process.cwd());expect(verifyBackup(backup.backup).status).toBe("verified");
    const destination=join(directory,"restored");expect(prepareRestore(backup.backup,destination).status).toBe("prepared");
    const restoredPath=join(destination,"octoooo.sqlite"),restored=new Store(restoredPath),rv=new PersonalVault(restored.database),rf=new PersonalAttachments(restored.database,rv,restoredPath+".attachments");
    try{
      expect(rv.status()).toMatchObject({state:"locked",restoreQuarantined:true});await rv.unlock(phrase);
      const ra=new PersonalArtifacts(restored.database,rv,rf,new PersonalCases(restored.database,rv));expect(ra.get("unified",input.artifactId).acceptedVersionId).toBe(input.versionId);
      const version=ra.version("unified",input.artifactId,input.versionId);expect(version.source.control).toBe("unverified");
      const chunks:Buffer[]=[];for await(const chunk of rf.download("unified",version.attachmentId,version.attachmentRevision).body)chunks.push(Buffer.from(chunk));expect(Buffer.concat(chunks)).toEqual(bytes);
      expect(()=>ra.acceptOwner("unified",input.artifactId,2,input.versionId,input.sha256,expected)).toThrow();
    }finally{await rf.dispose();rv.dispose();restored.close();}
  }finally{await files.dispose();vault.dispose();store.close();rmSync(directory,{recursive:true,force:true});}
});
it("UPGRADE.T11.949 artifact search binds source, name, type, time and space without plaintext indexes",async()=>{
  const f=await fixture();try{
    const input=await f.input();input.source.threadId="native-reference-unverified";input.source.producer="Example producer";
    const result=f.artifacts.importOwner(input,f.boundary());
    f.artifacts.importOwner({...await f.input("second"),source:input.source},f.boundary());
    f.artifacts.importOwner({...await f.input("third"),title:"Unrelated result"},f.boundary());
    const filter={name:"private artifact",producer:"EXAMPLE",mimePrefix:"text/" as const,threadId:input.source.threadId,createdAfter:result.version.createdAt};
    const page=f.artifacts.list("unified",1,undefined,filter);expect(page.artifacts).toHaveLength(1);expect(page.nextCursor).not.toBeNull();
    expect(f.artifacts.list("unified",1,page.nextCursor!,filter).artifacts).toHaveLength(1);
    expect(()=>f.artifacts.list("unified",1,page.nextCursor!,{...filter,name:"other"})).toThrow("游标");
    expect(f.artifacts.list("unified",20,undefined,{createdBefore:result.version.createdAt-1}).artifacts).toEqual([]);
    expect(f.artifacts.list("unified",20,undefined,{mimePrefix:"image/"}).artifacts).toEqual([]);
    expect(f.artifacts.list(f.vault.createSpace("other").id,20,undefined,{name:"private"}).artifacts).toEqual([]);
    expect(JSON.stringify(f.db.prepare("SELECT * FROM personal_artifact_versions").all())).not.toContain("Example producer");
  }finally{await f.close();}
});

it("UPGRADE.T11.950 deleting old source bytes preserves newer accepted versions until explicit whole-artifact removal",async()=>{
  const f=await fixture();try{
    const first=await f.input("old file"),head=f.artifacts.importOwner(first,f.boundary());
    const next={...await f.input("new accepted file"),artifactId:first.artifactId,expectedRevision:head.artifact.revision,parentVersionId:first.versionId};
    const second=f.artifacts.importOwner(next,f.boundary());
    const accepted=f.artifacts.acceptOwner("unified",first.artifactId,second.artifact.revision,next.versionId,next.sha256,f.boundary());
    expect(()=>f.files.deleteOwner("unified",first.attachmentId,first.attachmentRevision,f.boundary())).toThrow("仍被成果引用");
    expect(f.artifacts.get("unified",first.artifactId)).toEqual(accepted);
    expect(f.artifacts.versions("unified",first.artifactId).versions).toHaveLength(2);
    expect(f.files.inspectReady("unified",first.attachmentId,first.attachmentRevision).sha256).toBe(first.sha256);
    f.artifacts.deleteOwner("unified",first.artifactId,accepted.revision,f.boundary());
    f.files.deleteOwner("unified",first.attachmentId,first.attachmentRevision,f.boundary());
    expect(f.files.inspectReady("unified",next.attachmentId,next.attachmentRevision).sha256).toBe(next.sha256);
  }finally{await f.close();}
});
it("UPGRADE.T11.951 explicit artifact and case erasure remove authenticated residuals hidden by mutable state",async()=>{
  const f=await fixture();try{
    const first=await f.input();f.artifacts.importOwner(first,f.boundary());
    f.db.prepare("UPDATE personal_objects SET state='deleted' WHERE id=?").run(`case-revision:artifact:${first.versionId}`);
    f.artifacts.deleteOwner("unified",first.artifactId,1,f.boundary());
    expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(`case-revision:artifact:${first.versionId}`)).toEqual({envelope:""});
    const c=f.cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"private source",expectations:[],hardConstraints:[]},"owner"),next=await f.input();next.source.caseId=c.id;f.artifacts.importOwner(next,f.boundary());
    f.db.prepare("UPDATE personal_objects SET state='deleted' WHERE id IN (?,?)").run(`artifact:${next.artifactId}`,`case-revision:artifact:${next.versionId}`);
    f.cases.delete("unified",c.id,c.revision,"owner",f.boundary());
    for(const id of [`artifact:${next.artifactId}`,`case-revision:artifact:${next.versionId}`])expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(id)).toEqual({envelope:""});
  }finally{await f.close();}
});

it("UPGRADE.T11.952 record deletion cannot bypass artifact protection through its final attachment reference",async()=>{
  const f=await fixture();try{
    const record=f.vault.saveRecord({spaceId:"unified",semanticKey:"linked source",text:"private record",kind:"fact",purposes:["reply"],validUntil:null,caseId:null,source:{namespace:"artifact-test",eventId:"source-record",revision:1,actor:"owner",derivedFrom:[]}});
    const first=await f.input("old source"),head=f.artifacts.importOwner(first,f.boundary());
    f.files.linkOwner("unified",first.attachmentId,first.attachmentRevision,record.id,record.revision,f.boundary());
    const next={...await f.input("new accepted source"),artifactId:first.artifactId,expectedRevision:head.artifact.revision,parentVersionId:first.versionId},second=f.artifacts.importOwner(next,f.boundary());
    const accepted=f.artifacts.acceptOwner("unified",first.artifactId,second.artifact.revision,next.versionId,next.sha256,f.boundary());
    const snapshot=()=>JSON.stringify(f.db.prepare("SELECT * FROM personal_objects ORDER BY id").all());
    const before=snapshot(),boundary=f.boundary();
    let deletions=0;const unsubscribe=f.vault.onAttachmentDeletion(()=>deletions++);
    const download=f.files.download("unified",next.attachmentId,next.attachmentRevision),iterator=download.body[Symbol.asyncIterator]();
    expect((await iterator.next()).value?.toString()).toBe("new accepted source");
    expect(()=>f.vault.deleteOwnerRecord("unified",record.id,record.revision,boundary)).toThrow("仍被成果引用");
    expect(snapshot()).toBe(before);expect(f.boundary()).toEqual(boundary);
    expect(deletions).toBe(0);expect(download.signal.aborted).toBe(false);expect((await iterator.next()).done).toBe(true);unsubscribe();
    expect(f.artifacts.get("unified",first.artifactId)).toEqual(accepted);
    expect(f.db.prepare("SELECT attachment_id FROM personal_attachment_refs WHERE record_id=?").all(record.id)).toEqual([{attachment_id:first.attachmentId}]);
    f.artifacts.deleteOwner("unified",first.artifactId,accepted.revision,f.boundary());
    expect(f.vault.deleteOwnerRecord("unified",record.id,record.revision,f.boundary()).deleted).toEqual([record.id]);
    expect(f.files.inspectReady("unified",next.attachmentId,next.attachmentRevision).sha256).toBe(next.sha256);
  }finally{await f.close();}
});
