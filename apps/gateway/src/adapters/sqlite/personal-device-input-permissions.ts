import {assertOpenCodeModelTarget} from "../../modules/shared/opencode-model-target.js";
import type Database from "better-sqlite3";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalDeviceIdentityPort} from "../../modules/shared/personal-device-types.js";
import type {PersonalDeviceInputPermission} from "../../modules/shared/personal-device-input-types.js";
import type {PersonalVault} from "./personal-vault.js";
import {ClientError} from "../../modules/shared/client-error.js";
import {dispatchEffectDigest} from "./personal-dispatch.js";
export interface DeviceInputTargetReader {
 usesDatabase(db:unknown):boolean;
 current(spaceId:string,connectionId:string):PersonalDeviceInputPermission["target"];
}
type Row={id:string;space_id:string;device_id:string;object_id:string;revision:number;state:string;quarantined:number};
const uuid=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
const same=(a:unknown,b:unknown)=>dispatchEffectDigest(a)===dispatchEffectDigest(b);
/** Local device input allowance; task compilers and sole Dispatch remain separate mandatory authorities. */
export class PersonalDeviceInputPermissions {
 constructor(private db:Database.Database,private vault:PersonalVault,private devices:PersonalDeviceIdentityPort,private targets:DeviceInputTargetReader){if(!vault.usesDatabase(db)||!devices.usesDatabase(db)||!targets.usesDatabase(db))throw Error("Device input permissions require same database");}
 usesDatabase(db:unknown){return db===this.db;}
 private boundary(expected:PersonalWriteBoundary){this.vault.assertOwnerWriteBoundary(expected);if(this.vault.status().restoreQuarantined)throw new ClientError("设备输入权限处于恢复隔离",409);}
 private read(id:string){const row=this.db.prepare("SELECT * FROM personal_device_input_permissions WHERE id=?").get(id) as Row|undefined;if(!row)throw new ClientError("设备输入许可不存在",404);const object=this.vault.readCaseObject<PersonalDeviceInputPermission>(row.space_id,row.object_id),v=object?.value;if(!v||row.object_id!==`device-input-permission:${id}`||v.id!==id||v.spaceId!==row.space_id||v.deviceId!==row.device_id||v.revision!==row.revision||object!.revision!==row.revision||v.state!==row.state)throw new ClientError("设备输入许可身份损坏",422);return{row,value:v};}
 private write(v:PersonalDeviceInputPermission,time:number,operation:string){
  this.vault.writeCaseObject(v.spaceId,`device-input-permission:${v.id}`,v.revision,v);
  const history=`case-revision:device-input-permission:${v.id}:${v.revision}`;
  this.vault.writeCaseObject(v.spaceId,history,1,v);
  this.db.prepare("INSERT INTO personal_device_input_permission_versions VALUES(?,?,?)").run(v.id,v.revision,history);
  this.db.prepare("INSERT INTO personal_device_input_permissions VALUES(?,?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,state=excluded.state").run(v.id,v.spaceId,v.deviceId,`device-input-permission:${v.id}`,v.revision,v.state);
  this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(operation,v.id,v.revision,time);
 }
 private budget(target:PersonalDeviceInputPermission["target"],time:number):PersonalDeviceInputPermission["perSubmission"]{if(target.modelTarget){if(target.provider!=="opencode")throw new ClientError("模型目标不属于原连接",422);assertOpenCodeModelTarget(target.modelTarget,time);return{maxRequests:1,maxCostMicros:target.modelTarget.billing.maxCostMicros,costUnit:"USD-micro"};}return{maxRequests:1,maxCostMicros:1000000,costUnit:"prompt-request"};}
 preview(spaceId:string,connectionId:string,caseId:string,caseRevision:number,expected:PersonalWriteBoundary,allowedParts:readonly ("text"|"image")[]=["text"]){if(JSON.stringify(allowedParts)!==JSON.stringify(["text"])&&JSON.stringify(allowedParts)!==JSON.stringify(["text","image"]))throw new ClientError("输入内容类型无效",400);return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.boundary(expected);const target=this.targets.current(spaceId,connectionId),c=this.vault.caseDispatchState(spaceId,caseId);if(!c||c.revision!==caseRevision)throw new ClientError("事项版本已变化",409);if(allowedParts.includes("image")&&(target.provider!=="opencode"||!target.modelTarget))throw new ClientError("图片任务须精确受管模型目标",422);const perSubmission=this.budget(target,time),presentation={...(allowedParts.includes("image")?{allowedParts:[...allowedParts]}:{}),target,caseScope:{caseId,caseRevision,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision},perSubmission,expected};return{...presentation,consentDigest:dispatchEffectDigest(presentation)};}).immediate());}
 grant(input:{id:string;label:string;spaceId:string;deviceId:string;connectionId:string;caseId:string;caseRevision:number;expiresAt:number;maxSubmissions:number;consentDigest?:string;allowedParts?:readonly ("text"|"image")[]},expected:PersonalWriteBoundary){
  if(!input||Object.keys(input).filter(k=>k!=="consentDigest"&&k!=="allowedParts").sort().join(',')!=="caseId,caseRevision,connectionId,deviceId,expiresAt,id,label,maxSubmissions,spaceId"||typeof input.label!=="string"||!input.label.trim()||Buffer.byteLength(input.label)>256||[...input.label].some(char=>char.charCodeAt(0)<=31)||!uuid(input.id)||(typeof input.spaceId!=="string"||! /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(input.spaceId))||!uuid(input.caseId)||!uuid(input.connectionId)||typeof input.deviceId!=="string"||input.deviceId.length>128||!Number.isSafeInteger(input.caseRevision)||!Number.isSafeInteger(input.maxSubmissions)||input.maxSubmissions<1||input.maxSubmissions>32||!Number.isSafeInteger(input.expiresAt))throw new ClientError("设备输入授权格式无效",400);
  return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
   this.boundary(expected);if(wall<time||input.expiresAt<=time||input.expiresAt>time+86400000)throw new ClientError("设备输入许可期限必须在未来24小时内",409);
   const device=this.devices.current(input.deviceId);if(device.formFactor==="watch")throw new ClientError("手表不能直接授权任务派发，请在可信设备继续",403);
   const target=this.targets.current(input.spaceId,input.connectionId);if(target.provider==="codex")throw new ClientError("Codex 原生设备任务编译尚未装配",422);const c=this.vault.caseDispatchState(input.spaceId,input.caseId);
   if(!c||c.revision!==input.caseRevision)throw new ClientError("事项版本已变化",409);
   const presentation=this.preview(input.spaceId,input.connectionId,input.caseId,input.caseRevision,expected,input.allowedParts);if((target.modelTarget||input.allowedParts?.includes("image")||input.consentDigest!==undefined)&&input.consentDigest!==presentation.consentDigest)throw new ClientError("请核对原模型、接收方和货币预算后确认",409);
   const value:PersonalDeviceInputPermission={id:input.id,label:input.label,revision:1,state:"active",spaceId:input.spaceId,deviceId:input.deviceId,deviceFingerprint:device.fingerprint,bindingId:device.bindingId,deviceGeneration:device.generation,expected:structuredClone(expected),createdAt:time,expiresAt:input.expiresAt,target:structuredClone(target),caseScope:{caseId:input.caseId,caseRevision:c.revision,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision},allowedParts:input.allowedParts?[...input.allowedParts]:["text"],maxSubmissions:input.maxSubmissions,perSubmission:presentation.perSubmission};
   if(this.db.prepare("SELECT id FROM personal_device_input_permissions WHERE id=?").get(input.id)){const old=this.read(input.id);if(old.row.quarantined||!same({...old.value,createdAt:0},{...value,createdAt:0}))throw new ClientError("原授权请求已存在不同内容",409);return old.value;}
   if((this.db.prepare("SELECT count(*) n FROM personal_device_input_permissions").get() as {n:number}).n>=1024)throw new ClientError("设备输入许可历史容量已满",429);
   if((this.db.prepare("SELECT count(*) n FROM personal_device_input_permissions WHERE device_id=?").get(input.deviceId) as {n:number}).n>=32)throw new ClientError("此设备输入权限历史已达容量",429);
   this.write(value,time,"device_input.granted");return structuredClone(value);
  }).immediate());
 }
 /** Called inside actual provider/Dispatch transaction, with its single observed clock. */
 assertCurrent(id:string,deviceId:string,time:number):PersonalDeviceInputPermission {
  if(!this.db.inTransaction)throw Error("Device input final validation requires business transaction");
  const {row,value}=this.read(id);if(row.quarantined||value.state!=="active"||value.deviceId!==deviceId||time>=value.expiresAt)throw new ClientError("设备输入许可已失效",403);
  this.boundary(value.expected);const device=this.devices.current(deviceId);
  if(device.fingerprint!==value.deviceFingerprint||device.bindingId!==value.bindingId||device.generation!==value.deviceGeneration||device.formFactor==="watch")throw new ClientError("设备身份或权限已变化",403);
  this.budget(value.target,time);if(!same(this.targets.current(value.spaceId,value.target.connectionId),value.target))throw new ClientError("原连接目标已变化",409);
  const c=this.vault.caseDispatchState(value.spaceId,value.caseScope.caseId);
  if(!c||c.revision!==value.caseScope.caseRevision||c.controlGeneration!==value.caseScope.controlGeneration||c.hardConstraintsRevision!==value.caseScope.hardConstraintsRevision)throw new ClientError("原事项或主持权限已变化",409);
  return structuredClone(value);
 }
 assertOriginalIdentity(id:string,deviceId:string,expected:PersonalWriteBoundary){if(!this.db.inTransaction)throw Error("Device original identity requires transaction");const item=this.read(id),p=item.value;this.boundary(expected);if(item.row.quarantined||p.deviceId!==deviceId||!same(expected,p.expected))throw new ClientError("原设备请求读取身份变化",409);const d=this.devices.current(deviceId);if(d.fingerprint!==p.deviceFingerprint||d.bindingId!==p.bindingId||d.generation!==p.deviceGeneration)throw new ClientError("设备绑定已变化",403);return p;}
 ownerList(deviceId:string,expected:PersonalWriteBoundary){return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.boundary(expected);const rows=this.db.prepare("SELECT id FROM personal_device_input_permissions WHERE device_id=? ORDER BY id LIMIT 33").all(deviceId) as Array<{id:string}>;if(rows.length>32)throw new ClientError("设备输入许可数量异常",422);return{permissions:rows.map(row=>{const item=this.read(row.id);return{permission:item.value,quarantined:!!item.row.quarantined};})};}).immediate());}
 catalog(deviceId:string){return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.devices.current(deviceId);const rows=this.db.prepare("SELECT id FROM personal_device_input_permissions WHERE device_id=? AND state='active' AND quarantined=0 ORDER BY id LIMIT 33").all(deviceId) as Array<{id:string}>;if(rows.length>32)throw new ClientError("设备输入许可数量异常",422);const permissions=[];for(const row of rows){try{const p=this.assertCurrent(row.id,deviceId,time);permissions.push({id:p.id,revision:p.revision,label:p.label,spaceId:p.spaceId,expected:p.expected,target:p.target,caseScope:p.caseScope,expiresAt:p.expiresAt,allowedParts:p.allowedParts,maxSubmissions:p.maxSubmissions,perSubmission:p.perSubmission});}catch(error){if(error instanceof ClientError&&[403,404,409].includes(error.status))continue;throw error;}}return{version:1 as const,permissions};}).immediate());}
 revoke(id:string,revision:number,expected:PersonalWriteBoundary){return this.vault.withObservedTime(time=>this.db.transaction(()=>{this.boundary(expected);const {value}=this.read(id);if(value.revision!==revision)throw new ClientError("设备输入许可版本已变化",409);if(value.state==="revoked")return value;value.state="revoked";value.revision++;this.write(value,time,"device_input.revoked");return structuredClone(value);}).immediate());}
}
