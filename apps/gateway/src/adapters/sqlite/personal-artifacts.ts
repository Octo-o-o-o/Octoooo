import { randomUUID, timingSafeEqual } from "node:crypto";
import {eraseArtifactScope} from "./personal-artifacts-erasure.js";
import type Database from "better-sqlite3";
import type { PersonalArtifact, PersonalArtifactFilter, PersonalArtifactImport, PersonalArtifactVersion, PersonalWriteBoundary } from "@anyvia/contracts/types";
import { ClientError } from "../../modules/shared/client-error.js";
import type { PersonalVault } from "./personal-vault.js";
import type { PersonalAttachments } from "./personal-attachments.js";
import type { PersonalCases } from "./personal-cases.js";

import type {PersonalArtifactAgentRuntime,PersonalArtifactOutput} from "./personal-artifacts-runtime.js";

type ArtifactRow = {id:string;space_id:string;revision:number;object_id:string;erased:number};
type VersionRow = {id:string;artifact_id:string;space_id:string;number:number;object_id:string;attachment_id:string;case_id:string|null;erased:number};
const identifier = (value:unknown): value is string => typeof value==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const text = (value:unknown,max:number): value is string => typeof value==="string"&&!!value.trim()&&Buffer.byteLength(value,"utf8")<=max&&![...value].some(character=>character.charCodeAt(0)<32||character.charCodeAt(0)===127);

/** Owner import does not attest external provenance or grant any native session authority. */
export class PersonalArtifacts {
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly attachments:PersonalAttachments,private readonly cases:PersonalCases,private readonly runtime:PersonalArtifactAgentRuntime|null=null) {
    if(!vault.usesDatabase(db)||!attachments.usesDatabase(db)||!cases.usesDatabase(db))throw new Error("Artifacts must share authority database");
  }
  usesDatabase(db:unknown):boolean{return this.db===db;}
  get(spaceId:string,id:string):PersonalArtifact {
    this.vault.attachmentScope(spaceId);
    const row=this.db.prepare("SELECT * FROM personal_artifacts WHERE id=? AND space_id=? AND erased=0").get(id,spaceId) as ArtifactRow|undefined;
    if(!row)throw new ClientError("成果不存在",404);
    const item=this.vault.readCaseObject<PersonalArtifact>(spaceId,row.object_id),value=item?.value;
    if(!value||item?.revision!==row.revision||value.revision!==row.revision||value.id!==id||value.spaceId!==spaceId||row.object_id!==`artifact:${id}`)throw new ClientError("成果身份损坏",422);
    return value;
  }
  version(spaceId:string,artifactId:string,id:string):PersonalArtifactVersion {
    this.get(spaceId,artifactId);
    const row=this.db.prepare("SELECT * FROM personal_artifact_versions WHERE id=? AND artifact_id=? AND space_id=? AND erased=0").get(id,artifactId,spaceId) as VersionRow|undefined;
    if(!row)throw new ClientError("成果版本不存在",404);
    const item=this.vault.readCaseObject<PersonalArtifactVersion>(spaceId,row.object_id),value=item?.value;
    if(!value||item?.revision!==1||value.id!==id||value.artifactId!==artifactId||value.spaceId!==spaceId||value.number!==row.number||value.attachmentId!==row.attachment_id||value.source.caseId!==row.case_id||row.object_id!==`case-revision:artifact:${id}`)throw new ClientError("成果版本身份损坏",422);
    return value;
  }
  importOwner(input:PersonalArtifactImport,expected:PersonalWriteBoundary):{artifact:PersonalArtifact;version:PersonalArtifactVersion} {
    if(!input||!identifier(input.artifactId)||!identifier(input.versionId)||!identifier(input.attachmentId)||!text(input.title,512)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||!Number.isSafeInteger(input.attachmentRevision)||input.attachmentRevision<1||!/^[a-f0-9]{64}$/.test(input.sha256))throw new ClientError("成果导入参数无效");
    const source=input.source;
    if(!source||source.kind!=="owner_import"||source.control!=="unverified"||!text(source.producer,200)||!text(source.sourceId,200)||[source.caseId,source.threadId,source.turnId].some(value=>value!==null&&!text(value,200))||Object.keys(source).some(key=>!["kind","control","caseId","threadId","turnId","producer","sourceId"].includes(key)))throw new ClientError("成果来源无效");
    return this.saveVersion(input,source,expected);
  }
  private saveVersion(input:Omit<PersonalArtifactImport,"source">,source:PersonalArtifactVersion["source"],expected:PersonalWriteBoundary):{artifact:PersonalArtifact;version:PersonalArtifactVersion} {
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(expected);this.vault.attachmentScope(input.spaceId);
      const duplicate=this.db.prepare("SELECT * FROM personal_artifact_versions WHERE id=?").get(input.versionId) as VersionRow|undefined;
      if(duplicate){
        if(duplicate.erased||duplicate.space_id!==input.spaceId||duplicate.artifact_id!==input.artifactId)throw new ClientError("成果版本标识已使用",409);
        const artifact=this.get(input.spaceId,input.artifactId),version=this.version(input.spaceId,input.artifactId,input.versionId);
        if(version.attachmentId!==input.attachmentId||version.attachmentRevision!==input.attachmentRevision||version.sha256!==input.sha256||version.parentVersionId!==input.parentVersionId||JSON.stringify(version.source)!==JSON.stringify(source)||artifact.title!==input.title)throw new ClientError("成果版本标识内容不同",409);
        return {artifact,version};
      }
      const info=this.attachments.inspectReady(input.spaceId,input.attachmentId,input.attachmentRevision);
      if(info.sha256!==input.sha256)throw new ClientError("成果文件哈希已变化",409);
      if(source.caseId!==null)this.cases.get(input.spaceId,source.caseId);
      const exists=this.db.prepare("SELECT 1 FROM personal_artifacts WHERE id=?").get(input.artifactId);
      const current=exists?this.get(input.spaceId,input.artifactId):null;
      if((current?.revision??0)!==input.expectedRevision||(current?.latestVersionId??null)!==input.parentVersionId)throw new ClientError("成果版本已变化，请重新核对父版本",409);
      const parent=current?this.version(input.spaceId,current.id,current.latestVersionId):null;
      const version:PersonalArtifactVersion={id:input.versionId,artifactId:input.artifactId,spaceId:input.spaceId,number:(parent?.number??0)+1,parentVersionId:input.parentVersionId,attachmentId:info.id,attachmentRevision:info.revision,fileName:info.fileName,mimeType:info.mimeType,byteLength:info.byteLength,sha256:info.sha256!,createdAt:time,source:structuredClone(source),storage:"encrypted_local",access:"owner",retention:"until_owner_deletion"};
      const artifact:PersonalArtifact={id:input.artifactId,spaceId:input.spaceId,revision:input.expectedRevision+1,title:input.title,latestVersionId:version.id,acceptedVersionId:current?.acceptedVersionId??null,createdAt:current?.createdAt??time,updatedAt:time};
      this.vault.writeCaseObject(input.spaceId,`case-revision:artifact:${version.id}`,1,version);
      this.db.prepare("INSERT INTO personal_artifact_versions VALUES(?,?,?,?,?,?,?,0)").run(version.id,artifact.id,artifact.spaceId,version.number,`case-revision:artifact:${version.id}`,version.attachmentId,source.caseId);
      this.write(artifact,"artifact.imported",time);
      return {artifact,version};
    }).immediate());
  }
  private agentRuntime():PersonalArtifactAgentRuntime {if(!this.runtime)throw new ClientError("尚无可读取成果的已验证工作方",503);return this.runtime;}
  private checkOutput(value:PersonalArtifactOutput,spaceId:string,caseId:string):void {
    const s=value?.source;
    if(!value||value.spaceId!==spaceId||!text(value.outputId,200)||!text(value.fileName,512)||/[\\/]/.test(value.fileName)||!text(value.mimeType,200)||!Number.isSafeInteger(value.byteLength)||value.byteLength<0||value.byteLength>1024**3||!/^[a-f0-9]{64}$/.test(value.sha256)||!s||s.kind!=="agent_output"||s.control!=="verified"||s.caseId!==caseId||[s.threadId,s.invocationId,s.producer,s.sourceId,s.connectionId,s.instanceId,s.runtimeInstanceEpoch].some(v=>!text(v,200))||(s.turnId!==null&&!text(s.turnId,200))||!Number.isSafeInteger(s.connectionEpoch)||s.connectionEpoch<0||(s.accountBindingId!==null&&!text(s.accountBindingId,200)))throw new ClientError("原工作方成果身份无效",422);
    if(value.revisionOf&&(!identifier(value.revisionOf.artifactId)||!identifier(value.revisionOf.versionId)||!/^[a-f0-9]{64}$/.test(value.revisionOf.sha256)))throw new ClientError("原工作方版本关联无效",422);
  }
  async outputs(spaceId:string,caseId:string,signal:AbortSignal):Promise<PersonalArtifactOutput[]> {
    this.cases.get(spaceId,caseId);const result=await this.agentRuntime().list(spaceId,caseId,signal);
    this.cases.get(spaceId,caseId);if(signal.aborted)throw new ClientError("成果读取已取消",409);
    if(!Array.isArray(result)||result.length>100)throw new ClientError("工作方成果数量超限",422);
    for(const output of result)this.checkOutput(output,spaceId,caseId);return result;
  }
  async importAgent(input:{spaceId:string;caseId:string;outputId:string;artifactId:string;versionId:string;title:string;expectedRevision:number;parentVersionId:string|null},expected:PersonalWriteBoundary,signal:AbortSignal):Promise<{artifact:PersonalArtifact;version:PersonalArtifactVersion}> {
    if(!identifier(input.artifactId)||!identifier(input.versionId)||!text(input.title,512)||!text(input.outputId,200)||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0||(input.parentVersionId!==null&&!identifier(input.parentVersionId)))throw new ClientError("成果回流参数无效");
    const guard=()=>{if(signal.aborted)throw new ClientError("成果读取已取消",409);this.vault.withObservedTime(()=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(expected);this.cases.get(input.spaceId,input.caseId);})());};guard();
    const read=await this.agentRuntime().read({spaceId:input.spaceId,caseId:input.caseId,outputId:input.outputId},signal);guard();read.assertCurrent();
    const output=structuredClone(read.output);this.checkOutput(output,input.spaceId,input.caseId);
    if(output.outputId!==input.outputId)throw new ClientError("工作方成果标识不匹配",422);
    // Retry of the same owner import cannot allocate another attachment or create another version.
    const duplicate=this.db.prepare("SELECT 1 FROM personal_artifact_versions WHERE id=?").get(input.versionId);
    if(duplicate){const artifact=this.get(input.spaceId,input.artifactId),version=this.version(input.spaceId,input.artifactId,input.versionId);if(artifact.title!==input.title||version.sha256!==output.sha256||JSON.stringify(version.source)!==JSON.stringify(output.source)||version.parentVersionId!==input.parentVersionId)throw new ClientError("成果版本标识内容不同",409);return {artifact,version};}
    const checkParent=()=>{
      const exists=this.db.prepare("SELECT 1 FROM personal_artifacts WHERE id=?").get(input.artifactId),current=exists?this.get(input.spaceId,input.artifactId):null;
      if((current?.revision??0)!==input.expectedRevision||(current?.latestVersionId??null)!==input.parentVersionId)throw new ClientError("成果父版本已变化",409);
      if(current){const parent=this.version(input.spaceId,current.id,current.latestVersionId),ref=output.revisionOf;
        if(!ref||ref.artifactId!==current.id||ref.versionId!==parent.id||ref.sha256!==parent.sha256||parent.source.kind!=="agent_output"||parent.source.connectionId!==output.source.connectionId||parent.source.instanceId!==output.source.instanceId||parent.source.runtimeInstanceEpoch!==output.source.runtimeInstanceEpoch||parent.source.connectionEpoch!==output.source.connectionEpoch||parent.source.accountBindingId!==output.source.accountBindingId||parent.source.threadId!==output.source.threadId)throw new ClientError("成果缺少原版本的真实修改关联",409);
      }else if(output.revisionOf)throw new ClientError("修改成果须回到原成果版本链",409);
    };checkParent();
    const pending=this.attachments.prepareOwnerUpload({spaceId:input.spaceId,fileName:output.fileName,mimeType:output.mimeType,byteLength:output.byteLength,uploadId:randomUUID()},expected);
    const checked=(async function*(){for await(const chunk of read.body){guard();read.assertCurrent();yield chunk;}guard();read.assertCurrent();})();
    const ready=await this.attachments.uploadOwner(input.spaceId,pending.id,pending.revision,checked,expected,signal);
    guard();read.assertCurrent();checkParent();if(ready.sha256!==output.sha256)throw new ClientError("工作方成果哈希不匹配；未加入成果库",422);
    return this.saveVersion({...input,attachmentId:ready.id,attachmentRevision:ready.revision,sha256:output.sha256},output.source,expected);
  }
  async requestRevision(input:{spaceId:string;artifactId:string;versionId:string;sha256:string;requestId:string;instruction:string},expected:PersonalWriteBoundary,signal:AbortSignal){
    if(!identifier(input.requestId)||!text(input.instruction,16000))throw new ClientError("成果修改要求无效");
    const version=this.version(input.spaceId,input.artifactId,input.versionId);
    if(version.source.kind!=="agent_output")throw new ClientError("导入来源没有已验证的原生控制通道",409);
    const guard=()=>{if(signal.aborted)throw new ClientError("修改请求已取消；请核对是否已受理",409);this.vault.withObservedTime(()=>this.db.transaction(()=>this.vault.assertOwnerWriteBoundary(expected))());const current=this.version(input.spaceId,input.artifactId,input.versionId);const file=this.attachments.inspectReady(input.spaceId,current.attachmentId,current.attachmentRevision);if(input.sha256!==current.sha256||file.sha256!==input.sha256)throw new ClientError("原成果文件已变化",409);};guard();
    const result=await this.agentRuntime().requestRevision({...input,source:structuredClone(version.source),expected},signal,guard);
    if(result.requestId!==input.requestId||result.threadId!==version.source.threadId||!text(result.dispatchId,200)||!["draft","accepted","unknown"].includes(result.state))throw new ClientError("修改回执不匹配；状态未知，请回到来源核对",422);return result;
  }
  private write(value:PersonalArtifact,operation:string,time:number):void {
    this.vault.writeCaseObject(value.spaceId,`artifact:${value.id}`,value.revision,value);
    this.db.prepare("INSERT INTO personal_artifacts VALUES(?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision").run(value.id,value.spaceId,value.revision,`artifact:${value.id}`);
    this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(operation,value.id,value.revision,time);
  }
  acceptOwner(spaceId:string,id:string,revision:number,versionId:string,sha256:string,expected:PersonalWriteBoundary):PersonalArtifact {
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(expected);const artifact=this.get(spaceId,id);
      if(artifact.revision!==revision)throw new ClientError("成果已变化",409);
      const version=this.version(spaceId,id,versionId),info=this.attachments.inspectReady(spaceId,version.attachmentId,version.attachmentRevision);
      if(sha256!==version.sha256||info.sha256!==sha256)throw new ClientError("成果文件哈希已变化",409);
      const value={...artifact,revision:artifact.revision+1,acceptedVersionId:versionId,updatedAt:time};
      this.write(value,"artifact.accepted",time);return value;
    }).immediate());
  }
  list(spaceId:string,limit=20,cursor?:string,filter:PersonalArtifactFilter={}):{artifacts:PersonalArtifact[];nextCursor:string|null} {
    if(this.db.inTransaction)throw new ClientError("不能读取尚未提交的成果",409);
    return this.db.transaction(()=>this.listSnapshot(spaceId,limit,cursor,filter))();
  }
  private listSnapshot(spaceId:string,limit:number,cursor:string|undefined,filter:PersonalArtifactFilter):{artifacts:PersonalArtifact[];nextCursor:string|null} {
    const scope=this.vault.attachmentScope(spaceId);
    if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw new ClientError("分页数量无效");
    if(!filter||Object.keys(filter).some(key=>!["name","mimePrefix","producer","caseId","threadId","createdAfter","createdBefore"].includes(key))||[filter.name,filter.producer,filter.caseId,filter.threadId].some(value=>value!==undefined&&!text(value,200))||filter.mimePrefix!==undefined&&!["image/","audio/","video/","text/","application/"].includes(filter.mimePrefix)||[filter.createdAfter,filter.createdBefore].some(value=>value!==undefined&&(!Number.isSafeInteger(value)||value<0))||filter.createdAfter!==undefined&&filter.createdBefore!==undefined&&filter.createdAfter>filter.createdBefore)throw new ClientError("成果筛选条件无效");
    const sequence=(this.db.prepare("SELECT sequence FROM personal_artifact_state WHERE singleton=1").get() as {sequence:number}).sequence;
    const filtering=[filter.name??null,filter.mimePrefix??null,filter.producer??null,filter.caseId??null,filter.threadId??null,filter.createdAfter??null,filter.createdBefore??null];
    const binding=["artifact-list-v1",spaceId,scope.nodeId,scope.authorityEpoch,scope.vaultGeneration,scope.restrictionSequence,sequence,filtering];let after="";
    if(cursor!==undefined){
      if(cursor.length>2048||!/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor))throw new ClientError("成果游标无效",409);
      const [encoded,signature]=cursor.split(".") as [string,string];
      if(!timingSafeEqual(Buffer.from(this.vault.attachmentCursor(encoded),"hex"),Buffer.from(signature,"hex")))throw new ClientError("成果游标无效",409);
      let data:unknown;try{data=JSON.parse(Buffer.from(encoded,"base64url").toString());}catch{throw new ClientError("成果游标无效",409);}
      if(!Array.isArray(data)||data.length!==binding.length+1||JSON.stringify(data.slice(0,-1))!==JSON.stringify(binding)||!identifier(data.at(-1)))throw new ClientError("成果游标已失效",409);
      after=data.at(-1) as string;
    }
    // Search authenticated metadata in bounded pages; no plaintext filename/source index on disk.
    const rows=this.db.prepare("SELECT id FROM personal_artifacts WHERE space_id=? AND erased=0 AND id>? ORDER BY id LIMIT 201").all(spaceId,after) as Array<{id:string}>;
    const artifacts:PersonalArtifact[]=[];let examined=0,last=after;
    for(const row of rows.slice(0,200)){
      const value=this.get(spaceId,row.id),version=this.version(spaceId,row.id,value.latestVersionId);examined++;last=row.id;
      if(filter.name&&!value.title.toLocaleLowerCase().includes(filter.name.toLocaleLowerCase()))continue;
      if(filter.mimePrefix&&!version.mimeType.startsWith(filter.mimePrefix))continue;
      if(filter.producer&&!version.source.producer.toLocaleLowerCase().includes(filter.producer.toLocaleLowerCase()))continue;
      if(filter.caseId&&version.source.caseId!==filter.caseId||filter.threadId&&version.source.threadId!==filter.threadId)continue;
      if(filter.createdAfter!==undefined&&version.createdAt<filter.createdAfter||filter.createdBefore!==undefined&&version.createdAt>filter.createdBefore)continue;
      artifacts.push(value);if(artifacts.length===limit)break;
    }
    let nextCursor:string|null=null;
    if(rows.length>examined){const encoded=Buffer.from(JSON.stringify([...binding,last])).toString("base64url");nextCursor=`${encoded}.${this.vault.attachmentCursor(encoded)}`;}
    return {artifacts,nextCursor};
  }
  deleteOwner(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary):{deleted:true;filesRetained:true} {
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(expected);const artifact=this.get(spaceId,id);
      if(artifact.revision!==revision)throw new ClientError("成果已变化",409);
      eraseArtifactScope(this.db,this.vault,{artifactId:id},time);
      return {deleted:true as const,filesRetained:true as const};
    }).immediate());
  }
  versions(spaceId:string,id:string,before=Number.MAX_SAFE_INTEGER):{versions:PersonalArtifactVersion[];nextBefore:number|null} {
    this.get(spaceId,id);
    if(!Number.isSafeInteger(before)||before<1)throw new ClientError("版本分页无效");
    const rows=this.db.prepare("SELECT id,number FROM personal_artifact_versions WHERE artifact_id=? AND space_id=? AND erased=0 AND number<? ORDER BY number DESC LIMIT 21").all(id,spaceId,before) as Array<{id:string;number:number}>;
    return {versions:rows.slice(0,20).map(row=>this.version(spaceId,id,row.id)),nextBefore:rows.length>20?rows[19]!.number:null};
  }
}
