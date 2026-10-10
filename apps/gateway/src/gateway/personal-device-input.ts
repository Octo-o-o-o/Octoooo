import type Database from "better-sqlite3";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalVault} from "../adapters/sqlite/personal-vault.js";
import type {PersonalDeviceInputPermissions} from "../adapters/sqlite/personal-device-input-permissions.js";
import type {PersonalDeviceInputSubmissions} from "../adapters/sqlite/personal-device-input-submissions.js";
import type {PersonalDispatch} from "../adapters/sqlite/personal-dispatch.js";
import type {PersonalClaudeInvocations} from "../adapters/sqlite/personal-claude-invocations.js";
import type {PersonalOpenCodeInvocations} from "../adapters/sqlite/personal-opencode-invocations.js";
import {ClientError} from "../modules/shared/client-error.js";
/** Routes explicit device text into existing real provider compilers. It owns neither a provider permit nor an execution loop. */
export class PersonalDeviceInput {
 constructor(private db:Database.Database,private vault:PersonalVault,readonly permissions:PersonalDeviceInputPermissions,private submissions:PersonalDeviceInputSubmissions,private dispatch:PersonalDispatch,private claude:PersonalClaudeInvocations|null,private opencode:PersonalOpenCodeInvocations|null){if(!vault.usesDatabase(db)||!permissions.usesDatabase(db)||!submissions.usesDatabase(db)||!dispatch.usesDatabase(db)||claude&&!claude.usesDatabase(db)||opencode&&!opencode.usesDatabase(db))throw Error("Device input composition database mismatch");}
 mediaOptions(deviceId:string,input:Parameters<PersonalDeviceInputSubmissions['mediaOptions']>[1],expected:PersonalWriteBoundary){return this.submissions.mediaOptions(deviceId,input,expected);}
 submit(deviceId:string,input:Parameters<PersonalDeviceInputSubmissions['prepare']>[1],expected:PersonalWriteBoundary){
  if(input.media)throw new ClientError("媒体请求须使用完整媒体派发路径",422);
  const staged=this.submissions.prepare(deviceId,input,expected);
  // A repeated original request is observation only, including a pending request. Never resume unknown automatically.
  if(staged.value.state==='queued')return this.status(deviceId,input.requestId,expected);
  const permission=this.vault.withObservedTime(time=>this.db.transaction(()=>this.permissions.assertCurrent(staged.value.permissionId,deviceId,time)).immediate());
  const compiler=permission.target.provider==='claude'?this.claude:permission.target.provider==='opencode'?this.opencode:null;
  if(!compiler)throw new ClientError("原目标的设备任务编译未接通",422);
  const preview=compiler.preview({clientId:staged.value.id,spaceId:permission.spaceId,caseId:permission.caseScope.caseId,caseRevision:permission.caseScope.caseRevision,connectionId:permission.target.connectionId,prompt:staged.value.text,expected});
  compiler.enqueue(permission.spaceId,preview.id,preview.previewDigest,expected,{admission:staged.admission,port:this.submissions});
  compiler.deliver(permission.spaceId,preview.id,expected);
  return this.status(deviceId,input.requestId,expected);
 }
 async submitMedia(deviceId:string,input:Parameters<PersonalDeviceInputSubmissions['prepare']>[1],expected:PersonalWriteBoundary,signal?:AbortSignal){
  if(!input.media||!this.opencode)throw new ClientError("媒体任务编译未接通",422);
  const staged=this.submissions.prepare(deviceId,input,expected);if(staged.value.state==='queued')return this.status(deviceId,input.requestId,expected);
  const permission=this.vault.withObservedTime(time=>this.db.transaction(()=>this.permissions.assertCurrent(staged.value.permissionId,deviceId,time)).immediate());
  if(permission.target.provider!=='opencode'||!staged.value.media)throw new ClientError("媒体原目标不匹配",409);
  const preview=this.opencode.preview({clientId:staged.value.id,spaceId:permission.spaceId,caseId:permission.caseScope.caseId,caseRevision:permission.caseScope.caseRevision,connectionId:permission.target.connectionId,prompt:staged.value.text,expected},staged.value.media);
  this.opencode.enqueue(permission.spaceId,preview.id,preview.previewDigest,expected,{admission:staged.admission,port:this.submissions});
  await this.opencode.deliverMedia(permission.spaceId,preview.id,expected,signal);return this.status(deviceId,input.requestId,expected);
 }
 status(deviceId:string,requestId:string,expected:PersonalWriteBoundary){const original=this.submissions.status(deviceId,requestId,expected),dispatch=original.state==='queued'?this.dispatch.inspect(original.id):null;return{version:1 as const,requestId:original.requestId,submissionId:original.id,permissionId:original.permissionId,state:dispatch?.state??'prepared',dispatchId:dispatch?.id??null,execution:'not_attested' as const};}
 /** Synchronous re-read before the actual HTTP response; no second submission or native write. */
 beforeWrite(deviceId:string,requestId:string,expected:PersonalWriteBoundary,observed:ReturnType<PersonalDeviceInput['status']>){const current=this.status(deviceId,requestId,expected);if(JSON.stringify(current)!==JSON.stringify(observed))throw new ClientError("原设备请求状态在返回前已变化",409);}
}
