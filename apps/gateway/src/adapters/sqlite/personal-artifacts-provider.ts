import {createHash} from "node:crypto";
import type {PersonalConnection} from "@anyvia/contracts/types";
import type {PersonalConnections} from "./personal-connections.js";
import type {PersonalOpenCodeInvocations} from "./personal-opencode-invocations.js";
import type {PersonalOpenClawInvocations} from "./personal-openclaw-invocations.js";
import type {PersonalArtifactAgentRuntime,PersonalArtifactOutput} from "./personal-artifacts-runtime.js";
import {ClientError} from "../../modules/shared/client-error.js";

type AgentSource=PersonalArtifactOutput["source"];
type Extracted={sourceId:string;fileName:string;mimeType:string;bytes:Buffer;turnId:string|null};
const object=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const id=(value:unknown):value is string=>typeof value==="string"&&value.length>0&&Buffer.byteLength(value)<=200&&![...value].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127);
/** Inline source bytes only. Never fetch a URL, decode a host path, parse assistant text as an attachment or claim user inputs as outputs. */
export function artifactInlineData(uri:unknown,mime:unknown,name:unknown):Omit<Extracted,"sourceId"|"turnId">|null {
 if(typeof uri!=="string"||!uri.startsWith("data:")||uri.length>4*1024*1024||typeof mime!=="string"||!/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(mime))return null;
 const prefix=`data:${mime};base64,`;if(!uri.startsWith(prefix))return null;const encoded=uri.slice(prefix.length);
 if(!encoded||encoded.length%4!==0||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))return null;
 const bytes=Buffer.from(encoded,"base64");if(bytes.length>3*1024*1024||bytes.toString("base64")!==encoded)return null;
 const fileName=typeof name==="string"&&name?name:`artifact-${createHash("sha256").update(bytes).digest("hex").slice(0,12)}.bin`;
 if(Buffer.byteLength(fileName)>512||/[\\/]/.test(fileName)||[...fileName].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127)||fileName==="."||fileName===".."){bytes.fill(0);return null;}return {fileName,mimeType:mime,bytes};
}
export function extractOpenCodeArtifact(event:unknown):Extracted[]{
 const e=object(event),data=object(e?.data),durable=object(e?.durable);
 // The locked 1.18.35 v2 contract has tool-success files, not v1 message.part events.
 if(e?.type!=="session.next.tool.success"||!id(e.id)||!data||!id(data.assistantMessageID)||!Array.isArray(data.content)||!durable||!Number.isSafeInteger(durable.seq))return [];
 const result:Extracted[]=[];for(const [index,raw]of data.content.entries()){const file=object(raw);if(file?.type!=="file")continue;const parsed=artifactInlineData(file.uri,file.mime,file.name);if(parsed)result.push({...parsed,sourceId:`opencode:${e.id}:${index}`,turnId:null});}return result;
}
export function extractOpenClawArtifact(message:unknown,pageIdentity:string,index:number):Extracted[]{
 const m=object(message);if(m?.role!=="assistant"||!Array.isArray(m.content))return [];
 const result:Extracted[]=[];for(const [partIndex,raw]of m.content.entries()){const part=object(raw);if(!part)continue;let uri:unknown,mime:unknown,name:unknown=part.name;
 // Provider-native embedded base64 image blocks. Remote/managed references need the authenticated native download port.
 if(part.type==="image"){const source=object(part.source);if(source?.type==="base64"){mime=source.media_type;uri=`data:${mime};base64,${source.data}`;}else if(typeof part.data==="string"&&typeof part.mimeType==="string"){mime=part.mimeType;uri=`data:${mime};base64,${part.data}`;}}
 if(part.type==="file"&&typeof part.uri==="string"){uri=part.uri;mime=part.mime;name=part.name;}
 const parsed=artifactInlineData(uri,mime,name);if(parsed)result.push({...parsed,sourceId:`openclaw:${pageIdentity}:${index}:${partIndex}`,turnId:null});}return result;
}
interface Candidate {output:PersonalArtifactOutput;bytes:Buffer;assertCurrent():void}
/** Reads only authenticated, persisted provider output receipts. The scope is revalidated again at every byte release. */
export class PersonalArtifactProviderRuntime implements PersonalArtifactAgentRuntime {
 constructor(private connections:PersonalConnections,private openCode:PersonalOpenCodeInvocations|null,private openClaw:PersonalOpenClawInvocations|null,private continuation?:PersonalArtifactAgentRuntime["requestRevision"],private additional?:PersonalArtifactAgentRuntime){}
 private connection(spaceId:string,binding:{connectionId:string;connectionRevision:number;connectionEpoch:number;instanceEpoch:string}):PersonalConnection {
  const c=this.connections.get(spaceId,binding.connectionId);if(c.revision!==binding.connectionRevision||c.connectionEpoch!==binding.connectionEpoch||["paused","removed","unavailable","incompatible","authentication_required"].includes(c.state))throw new ClientError("成果连接身份已变化",409);return c;
 }
 private async candidates(spaceId:string,caseId:string,signal:AbortSignal):Promise<Candidate[]>{
  const result:Candidate[]=[],seen=new Set<string>();let bytes=0;
  try{
  const append=(files:Extracted[],source:Omit<AgentSource,"sourceId"|"turnId">,guard:()=>void,revisionOf:PersonalArtifactOutput["revisionOf"])=>{for(const file of files){const output:PersonalArtifactOutput={outputId:digest([source,file.sourceId,createHash("sha256").update(file.bytes).digest("hex")]),spaceId,fileName:file.fileName,mimeType:file.mimeType,byteLength:file.bytes.length,sha256:createHash("sha256").update(file.bytes).digest("hex"),source:{...source,sourceId:file.sourceId,turnId:file.turnId},revisionOf};if(seen.has(output.outputId)){file.bytes.fill(0);continue;}seen.add(output.outputId);bytes+=file.bytes.length;if(bytes>32*1024*1024){file.bytes.fill(0);throw new ClientError("来源文件总量超限",429);}result.push({output,bytes:file.bytes,assertCurrent:guard});if(result.length>100)throw new ClientError("单事项成果超出读取限额",429);}};
  for(const provider of ["opencode","openclaw"] as const){const service=provider==="opencode"?this.openCode:this.openClaw;if(!service)continue;
   for(const invocationId of service.artifactInvocationIds(spaceId,caseId)){
    let record:ReturnType<typeof service.artifactObservation>,c:PersonalConnection;
    try{record=service.artifactObservation(spaceId,invocationId);c=this.connection(spaceId,record.binding);}catch(error){if(error instanceof ClientError&&[403,404,409].includes(error.status))continue;throw error;}
    const snapshot=digest(record.binding),connectionSnapshot=digest(c),source:Omit<AgentSource,"sourceId"|"turnId">={kind:"agent_output",control:"verified",caseId,threadId:record.observation!.sessionId!,invocationId,producer:c.label,connectionId:c.id,instanceId:c.instanceId,connectionEpoch:c.connectionEpoch,accountBindingId:c.accountBindingId,runtimeInstanceEpoch:record.binding.instanceEpoch};
    const guard=()=>{const current=service.artifactObservation(spaceId,invocationId);if(current.caseId!==caseId||digest(current.binding)!==snapshot||current.observation?.sessionId!==source.threadId||digest(this.connection(spaceId,current.binding))!==connectionSnapshot)throw new ClientError("成果原生来源已变化",409);};
    let cursor:string|undefined;let pages=0;
    do{if(++pages>20)throw new ClientError("来源历史过多，请缩小事项范围",429);
     if(provider==="opencode"){const page=this.openCode!.history(spaceId,invocationId,50,cursor);for(const event of page.entries)append(extractOpenCodeArtifact(event),source,guard,record.payload.continuation?.artifact??null);cursor=page.nextCursor??undefined;}
     else{const page=this.openClaw!.history(spaceId,invocationId,50,cursor);for(const entry of page.entries){const identity=digest([source.threadId,entry.offset]).slice(0,32);for(const [index,message]of entry.page.messages.entries())append(extractOpenClawArtifact(message,identity,index),source,guard,record.payload.continuation?.artifact??null);}cursor=page.nextCursor??undefined;}
    }while(cursor);guard();if(provider==="openclaw"){const files=await this.openClaw!.artifactFiles(spaceId,invocationId,signal);append(files.map(file=>({sourceId:`openclaw-artifact:${file.runId}:${file.artifactId}`,fileName:file.fileName,mimeType:file.mimeType,bytes:Buffer.from(file.bytes.buffer,file.bytes.byteOffset,file.bytes.byteLength),turnId:null})),source,guard,record.payload.continuation?.artifact??null);guard();}
   }
  }return result;
  }catch(error){for(const candidate of result)candidate.bytes.fill(0);throw error;}
 }
 async list(spaceId:string,caseId:string,signal:AbortSignal){signal.throwIfAborted();
 for(const provider of ["opencode","openclaw"] as const){const service=provider==="opencode"?this.openCode:this.openClaw;if(!service)continue;for(const invocationId of service.artifactInvocationIds(spaceId,caseId)){let record:ReturnType<typeof service.artifactObservation>;try{record=service.artifactObservation(spaceId,invocationId);}catch(error){if(error instanceof ClientError&&[403,404,409].includes(error.status))continue;throw error;}if(record.continuedBy)continue;if(provider==="opencode"){for(let page=0;page<20;page++){const result=await this.openCode!.refreshHistory(spaceId,invocationId,record.expected,signal);if(!result.hasMore)break;if(page===19)throw new ClientError("来源历史超出读取限额",429);}}else{let offset=record.payload.continuation?.checkpoint&&"messageCount" in record.payload.continuation.checkpoint?record.payload.continuation.checkpoint.messageCount:0;for(let page=0;page<20;page++){const result=await this.openClaw!.refreshHistory(spaceId,invocationId,offset,record.expected,signal);if(!result.page.hasMore)break;if(page===19||result.page.nextOffset===null||result.page.nextOffset<=offset)throw new ClientError("来源历史超出读取限额",429);offset=result.page.nextOffset;}}}}
const candidates=await this.candidates(spaceId,caseId,signal);try{const result=candidates.map(c=>{c.assertCurrent();return c.output;});if(this.additional)result.push(...await this.additional.list(spaceId,caseId,signal));signal.throwIfAborted();return result;}finally{for(const c of candidates)c.bytes.fill(0);}}
 async read(input:{spaceId:string;caseId:string;outputId:string},signal:AbortSignal){signal.throwIfAborted();const candidates=await this.candidates(input.spaceId,input.caseId,signal),candidate=candidates.find(c=>c.output.outputId===input.outputId);for(const c of candidates)if(c!==candidate)c.bytes.fill(0);
  if(!candidate){if(this.additional)return this.additional.read(input,signal);throw new ClientError("来源文件不可用，请读取最新原生回执",404);}candidate.assertCurrent();
  return {output:candidate.output,assertCurrent:candidate.assertCurrent,body:(async function*(){try{signal.throwIfAborted();candidate.assertCurrent();yield candidate.bytes;signal.throwIfAborted();candidate.assertCurrent();}finally{candidate.bytes.fill(0);}})()};
 }
 async requestRevision(input:Parameters<PersonalArtifactAgentRuntime["requestRevision"]>[0],signal:AbortSignal,guard:()=>void){signal.throwIfAborted();guard();const c=this.connections.get(input.spaceId,input.source.connectionId);if(c.instanceId!==input.source.instanceId||c.connectionEpoch!==input.source.connectionEpoch||c.accountBindingId!==input.source.accountBindingId)throw new ClientError("原成果连接身份已变化",409);
 if(c.provider==="opencode-server"&&this.openCode){const p=await this.openCode.previewArtifactRevision(input,signal,guard);return {requestId:input.requestId,dispatchId:p.id,state:p.state==="preview"?"draft" as const:"unknown" as const,threadId:input.source.threadId,approval:{provider:"opencode" as const,previewDigest:p.previewDigest,prompt:p.payload.prompt,maxCostMicros:p.binding.modelTarget?.billing.maxCostMicros??1000000,costUnit:p.binding.modelTarget?"USD-micro":"prompt-request",expiresAt:p.expiresAt}};}
 if(c.provider==="openclaw-gateway"&&this.openClaw){const p=await this.openClaw.previewArtifactRevision(input,signal,guard);return {requestId:input.requestId,dispatchId:p.id,state:p.state==="preview"?"draft" as const:"unknown" as const,threadId:input.source.threadId,approval:{provider:"openclaw" as const,previewDigest:p.previewDigest,prompt:p.payload.prompt,maxCostMicros:p.binding.target.maxCostMicros,costUnit:p.binding.target.costUnit,expiresAt:p.expiresAt}};}
 if(this.continuation)return this.continuation(input,signal,guard);if(this.additional)return this.additional.requestRevision(input,signal,guard);throw new ClientError("原工作方尚无已验证的原会话修改通道",409);}
}
