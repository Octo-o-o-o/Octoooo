import {createHash,timingSafeEqual} from "node:crypto";
import type Database from "better-sqlite3";
import type {PersonalConnection,PersonalWriteBoundary,PersonalOnboardingTrials,PersonalOnboardingEvidence} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import type {PersonalOpenCodeInvocations} from "./personal-opencode-invocations.js";
import type {PersonalOpenClawInvocations} from "./personal-openclaw-invocations.js";
import type {PersonalAcpInvocations} from "./personal-acp-invocations.js";
import type {PersonalClaudeInvocations} from "./personal-claude-invocations.js";
import type {OpenCodeInvocationRuntime,OpenCodeInvocationRecord} from "../../modules/shared/opencode-invocation-types.js";
import type {OpenClawInvocationRuntime} from "../../modules/shared/openclaw-invocation-types.js";
import type {AcpInvocationRuntime} from "../../modules/shared/acp-invocation-types.js";
import type {ClaudeInvocationRuntime} from "../../modules/shared/claude-invocation-types.js";
import {ClientError} from "../../modules/shared/client-error.js";
import {dispatchEffectDigest} from "./personal-dispatch.js";
const equal=(a:unknown,b:unknown)=>dispatchEffectDigest(a)===dispatchEffectDigest(b);
const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
const text=(v:unknown)=>typeof v==="string"&&v.trim().length>0&&Buffer.byteLength(v)<=1024*1024;
const evidence=(state:PersonalOnboardingEvidence["state"],detail:string,historicRoundtrip=false,currentRoundtrip=false):PersonalOnboardingEvidence=>({state,detail,historicRoundtrip,currentRoundtrip});
export interface ProviderOnboardingServices {
 openCode?:{invocations:PersonalOpenCodeInvocations;runtime:Pick<OpenCodeInvocationRuntime,"binding"|"inspect">}|null;
 openClaw?:{invocations:PersonalOpenClawInvocations;runtime:Pick<OpenClawInvocationRuntime,"binding"|"assertBinding">}|null;
 acp?:{invocations:PersonalAcpInvocations;runtime:Pick<AcpInvocationRuntime,"binding">}|null;
 claude?:{invocations:PersonalClaudeInvocations;runtime:Pick<ClaudeInvocationRuntime,"binding"|"inspect">}|null;
}
/** Read-only evidence projection: only native terminal output from existing encrypted invocation domains can establish a round trip. */
export class PersonalProviderOnboardingEvidence {
 constructor(private db:Database.Database,private vault:PersonalVault,private services:ProviderOnboardingServices){if(!vault.usesDatabase(db)||Object.values(services).some(s=>s&&!s.invocations.usesDatabase(db)))throw Error("Provider onboarding evidence database mismatch");}
 usesDatabase(db:unknown){return db===this.db;}
 private kind(c:PersonalConnection){if(c.provider==="opencode-server")return "openCode" as const;if(c.provider==="openclaw-gateway")return "openClaw" as const;if(c.provider==="claude-agent-sdk")return "claude" as const;if(["generic-acp","antigravity-cli-acp","gemini-cli-acp","cursor-cli-acp","hermes-acp","grok-build-acp"].includes(c.provider))return "acp" as const;return null;}
 private table(c:PersonalConnection){const k=this.kind(c);return k==="openCode"?"personal_opencode_invocations":k==="openClaw"?"personal_openclaw_invocations":k==="claude"?"personal_claude_invocations":k==="acp"?"personal_acp_invocations":null;}
 private record(c:PersonalConnection,id:string,expected:PersonalWriteBoundary){
  const table=this.table(c),kind=this.kind(c);if(!table||!kind||!this.services[kind])throw new ClientError("该产品的独立调用证据服务尚未接通",409);
  const row=this.db.prepare(`SELECT id,connection_id,quarantined FROM ${table} WHERE space_id=? AND id=? AND erased=0`).get("unified",id) as {id:string;connection_id:string;quarantined:number}|undefined;if(!row||row.connection_id!==c.id)throw new ClientError("调用记录不属于当前选择的连接",409);
  const p=kind==="openCode"?this.services.openCode!.invocations.get("unified",id):kind==="openClaw"?this.services.openClaw!.invocations.get("unified",id):kind==="claude"?this.services.claude!.invocations.get("unified",id,expected):this.services.acp!.invocations.get("unified",id,expected);
  if(p.id!==id||p.spaceId!=="unified"||p.binding.connectionId!==c.id)throw new ClientError("调用来源身份损坏",422);
  return {kind,p,quarantined:!!row.quarantined};
 }
 private openCodeOutput(p:OpenCodeInvocationRecord):boolean {
  if(p.observation?.state!=="native_admitted"||!p.observation.sessionId||!p.observation.messageId||p.cancellation)return false;
  const events:Array<{type:string;data:Record<string,unknown>;durable?:{seq:number}}>=[];let cursor:string|undefined;
  for(let page=0;page<20;page++){const found=this.services.openCode!.invocations.history("unified",p.id,50,cursor);for(const raw of found.entries){const e=object(raw),data=object(e?.data),durable=object(e?.durable);if(typeof e?.type!=="string"||!data||!Number.isSafeInteger(durable?.seq))return false;events.push({type:e.type,data,durable:{seq:durable!.seq as number}});}if(!found.nextCursor)break;if(page===19)return false;cursor=found.nextCursor;}
  const terminal=events.at(-1);if(!terminal||terminal.type!=="session.next.step.ended"||terminal.data.sessionID!==p.observation.sessionId||!["stop","end_turn","end-turn"].includes(String(terminal.data.finish))||!terminal.durable||terminal.durable.seq<=(p.observation.admittedSeq??0))return false;
  const assistant=terminal.data.assistantMessageID,starts=new Set<string>(),ends=new Map<string,string>();
  for(const event of events){if(event.data.assistantMessageID!==assistant)continue;if(event.type==="session.next.text.started"&&typeof event.data.textID==="string")starts.add(event.data.textID);if(event.type==="session.next.text.ended"&&typeof event.data.textID==="string"&&typeof event.data.text==="string"){if(ends.has(event.data.textID))return false;ends.set(event.data.textID,event.data.text);}}
  return starts.size>0&&starts.size===ends.size&&[...starts].every(id=>ends.has(id))&&text([...ends.values()].join(""));
 }
 private proof(c:PersonalConnection,id:string,expected:PersonalWriteBoundary){
  const {kind,p,quarantined}=this.record(c,id,expected),now=this.vault.withObservedTime(time=>time);let complete:boolean,accepted:boolean,modelId:string;let current=false;
  if(kind==="openCode"){const record=this.services.openCode!.invocations.get("unified",id);accepted=record.observation?.state==="native_admitted";complete=this.openCodeOutput(record);modelId=record.binding.modelTarget?.modelId??"原生模型";}
  else if(kind==="openClaw"){const record=this.services.openClaw!.invocations.get("unified",id),r=record.runProjection,event=object(r?.event),message=object(event?.message),content=message?.content;accepted=record.observation?.admission==="native_started";const source=r?.source;complete=!!source&&source.bootId===record.binding.bootId&&source.connectionId===record.binding.socketConnectionId&&source.deviceId===record.binding.deviceId&&source.sessionKey===record.payload.requestedSessionKey&&source.sessionId===record.observation?.sessionId&&source.runId===record.observation?.runId&&source.agentId===record.binding.agentId&&r?.state==="output_final"&&r.coverage==="live_only"&&event?.state==="final"&&event.yielded!==true&&message?.role==="assistant"&&Array.isArray(content)&&content.every(part=>object(part)?.type==="text"&&typeof object(part)?.text==="string")&&text(content.map(part=>String(object(part)!.text)).join(""))&&!record.cancellation;modelId=record.binding.target.model;}
  else if(kind==="acp"){const record=this.services.acp!.invocations.get("unified",id,expected);accepted=record.observation?.state==="terminal";complete=record.observation?.state==="terminal"&&record.observation.stopReason==="end_turn"&&!!record.output&&!record.output.truncated&&text(record.output.text)&&sha(record.output.text)===record.output.sha256;modelId=record.binding.modelTarget?.model??c.provider;}
  else{const record=this.services.claude!.invocations.get("unified",id,expected);accepted=record.observation?.state==="terminal";complete=record.observation?.state==="terminal"&&record.observation.stopReason==="success"&&!!record.output&&!record.output.truncated&&text(record.output.text)&&text(record.output.nativeSessionId)&&sha(record.output.text)===record.output.sha256;modelId=record.binding.modelTarget?.modelId??"Claude 原生模型";}
  complete=complete&&p.state==="queued"&&p.consentDigest===p.previewDigest&&!quarantined;
  if(!quarantined&&equal(p.expected,expected)&&p.binding.connectionRevision===c.revision&&p.binding.connectionEpoch===c.connectionEpoch&&p.binding.hostId===c.hostId&&!['paused','removed','unavailable','incompatible','authentication_required'].includes(c.state)){
   try{const actual=kind==="openCode"?this.services.openCode!.runtime.binding("unified",c.id):kind==="openClaw"?this.services.openClaw!.runtime.binding("unified",c.id):kind==="claude"?this.services.claude!.runtime.binding("unified",c.id):this.services.acp!.runtime.binding("unified",c.id,(p.binding as {nativeSessionId:string}).nativeSessionId);current=equal(actual,p.binding)&&actual.policy.expiresAt>now;if(kind==="openClaw")this.services.openClaw!.runtime.assertBinding(p.binding as Parameters<OpenClawInvocationRuntime["assertBinding"]>[0],now);}
   catch{current=false;}
  }
  return {complete,current,quarantined,choice:{id:p.id,modelId,expiresAt:p.expiresAt,dispatchState:p.dispatch?.state??null,sourceState:quarantined?"quarantined":complete?"completed":(p.observation&&"state" in p.observation?p.observation.state:p.observation&&"admission" in p.observation?p.observation.admission:null),hasAcceptedReceipt:accepted}};
 }
 list(c:PersonalConnection,expected:PersonalWriteBoundary,cursor?:string):Omit<PersonalOnboardingTrials,"progressRevision"> {return this.vault.withObservedTime(()=>this.db.transaction(()=>this.listNow(c,expected,cursor))());}
 private listNow(c:PersonalConnection,expected:PersonalWriteBoundary,cursor?:string):Omit<PersonalOnboardingTrials,"progressRevision"> {
  this.vault.assertOwnerWriteBoundary(expected);const table=this.table(c),kind=this.kind(c);if(!table||!kind||!this.services[kind])return {trials:[],nextCursor:null};
  const scope=dispatchEffectDigest([c.provider,c.id,c.revision,c.instanceId,c.accountBindingId,c.connectionEpoch,expected]);let after="";
  if(cursor){if(cursor.length>2048||!/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor))throw new ClientError("调用记录游标无效",409);const [encoded,signature]=cursor.split(".") as [string,string];if(!timingSafeEqual(Buffer.from(this.vault.attachmentCursor(encoded),"hex"),Buffer.from(signature,"hex")))throw new ClientError("调用记录游标无效",409);let value:unknown;try{value=JSON.parse(Buffer.from(encoded,"base64url").toString());}catch{throw new ClientError("调用记录游标无效",409);}if(!Array.isArray(value)||value.length!==2||value[0]!==scope||typeof value[1]!=="string"||!/^[a-f0-9-]{36}$/.test(value[1]))throw new ClientError("调用记录游标已失效",409);after=value[1];}
  const rows=this.db.prepare(`SELECT id FROM ${table} WHERE space_id='unified' AND connection_id=? AND erased=0 AND quarantined=0 AND id>? ORDER BY id LIMIT 21`).all(c.id,after) as Array<{id:string}>;const trials=rows.slice(0,20).map(row=>this.proof(c,row.id,expected).choice);let nextCursor:string|null=null;if(rows.length>20){const encoded=Buffer.from(JSON.stringify([scope,rows[19]!.id])).toString("base64url");nextCursor=encoded+"."+this.vault.attachmentCursor(encoded);}return {trials,nextCursor};
 }
 inspect(c:PersonalConnection,id:string|null,expected:PersonalWriteBoundary):PersonalOnboardingEvidence {return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.vault.assertOwnerWriteBoundary(expected);return this.inspectNow(c,id,expected);})());}
 private inspectNow(c:PersonalConnection,id:string|null,expected:PersonalWriteBoundary):PersonalOnboardingEvidence {
  const kind=this.kind(c);if(!kind||!this.services[kind]){if(id)throw new ClientError("该产品没有可核对的独立调用证据",409);return evidence("tool_isolation_unverified","该产品的受控执行与独立调用证据服务尚未接通；握手不能算作真实往返。");}
  if(!id)return evidence("trial_required","在连接中心选择已有事项，明确核对原话与本次用量后发送，再手动读取完整原生回复；然后选择这条已保存记录。");
  const proof=this.proof(c,id,expected);if(proof.quarantined)return evidence("quarantined","该来源记录已隔离，不能沿恢复前的旧授权宣告就绪。");if(!proof.complete)return evidence("trial_required","原生完成回执与完整非截断回复尚未同时核实；握手、受理和派发 unknown 都不算首次往返。");if(!proof.current)return evidence("unavailable","已保存一次完整原生回复，但当前进程、账户绑定、连接版本或操作边界已变化；历史成功不代表当前可执行。",true);return evidence("available","已核实此产品的原生终态与完整回复，且仍是原连接、账户绑定、受控实例和个人空间；没有扩大资料权限。",true,true);
 }
}
