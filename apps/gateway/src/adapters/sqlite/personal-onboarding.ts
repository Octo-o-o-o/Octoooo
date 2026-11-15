import type Database from "better-sqlite3";
import type {PersonalWriteBoundary,PersonalOnboardingProgress,PersonalOnboardingChange,PersonalOnboardingEvidence,PersonalOnboardingStatus,PersonalOnboardingTrials,OnboardingTarget} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import {ClientError} from "../../modules/shared/client-error.js";
import {dispatchEffectDigest} from "./personal-dispatch.js";

/** Implemented only by adapters reading existing authenticated connection/trial domains. No HTTP caller supplies evidence. */
export interface OnboardingSource {
 usesDatabase(db:unknown):boolean;
 list(target:OnboardingTarget|null,expected:PersonalWriteBoundary,cursor?:string):Omit<PersonalOnboardingTrials,"progressRevision">;
 select(provider:OnboardingTarget["provider"],connectionId:string|null,revision:number|null):OnboardingTarget;
 inspect(target:OnboardingTarget|null,trialId:string|null,expected:PersonalWriteBoundary):PersonalOnboardingEvidence;
}
interface Stored {progress:PersonalOnboardingProgress;lastMutation:{id:string;digest:string}|null}
const providers=new Set(["codex","generic-acp","antigravity-cli-acp","gemini-cli-acp","cursor-cli-acp","hermes-acp","grok-build-acp","opencode-server","openclaw-gateway","claude-agent-sdk","saydo-local-pipe","chatgpt-dot-plugin","grok-personal-bot-mcp","grok-team-bot-mcp","meta-muse-connector","claude-duet-connector"]);
const steps=new Set(["data","agent","trial","preferences"]),optional=new Set(["import","memory","notifications","backup","default_agent"]);
const uuid=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const keys=(v:object,want:string[])=>Object.keys(v).sort().join(",")===want.sort().join(",");
const invalid=()=>new ClientError("首次设置参数无效",400);
function validate(change:PersonalOnboardingChange):void {
 if(!change||typeof change!=="object"||Array.isArray(change))throw invalid();
 if(change.kind==="step"){if(!keys(change,["kind","step"])||!steps.has(change.step))throw invalid();}
 else if(change.kind==="acknowledge_data"){if(!keys(change,["kind","dataLocation","recoveryPhrase"])||change.dataLocation!==true||change.recoveryPhrase!==true)throw invalid();}
 else if(change.kind==="target"){if(!keys(change,["kind","provider","connectionId","connectionRevision"])||!providers.has(change.provider)||(change.connectionId===null?change.connectionRevision!==null:!uuid(change.connectionId)||!Number.isSafeInteger(change.connectionRevision)||change.connectionRevision!<1)||["chatgpt-dot-plugin","grok-personal-bot-mcp","grok-team-bot-mcp","meta-muse-connector","claude-duet-connector"].includes(change.provider)&&change.connectionId!==null)throw invalid();}
 else if(change.kind==="trial"){if(!keys(change,["kind","trialId"])||!uuid(change.trialId))throw invalid();}
 else if(change.kind==="pause"){if(!keys(change,["kind","paused"])||typeof change.paused!=="boolean")throw invalid();}
 else if(change.kind==="defer"){if(!keys(change,["kind","tasks"])||!Array.isArray(change.tasks)||change.tasks.length>5||new Set(change.tasks).size!==change.tasks.length||change.tasks.some(task=>!optional.has(task)))throw invalid();}
 else if(!["finish","finish_local"].includes(change.kind)||!keys(change,["kind"]))throw invalid();
}
/** Progress is not a grant, a backup assertion or a second provider lifecycle. */
export class PersonalOnboarding {
 constructor(private db:Database.Database,private vault:PersonalVault,private source:OnboardingSource){if(!vault.usesDatabase(db)||!source.usesDatabase(db))throw Error("Onboarding requires the same authoritative database");}
 private identity(){const status=this.vault.status();if(status.state!=="unlocked"||!status.nodeId||!status.ownerId)throw new ClientError("请先解锁个人资料",423);this.vault.attachmentScope("unified");return {nodeId:status.nodeId,ownerId:status.ownerId,expected:{nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}};}
 private read(){const identity=this.identity(),id="onboarding:"+identity.ownerId+(this.vault.recoveryRuntimeId()?":"+this.vault.recoveryRuntimeId():""),item=this.vault.readCaseObject<Stored>("unified",id);if(!item)return {identity,id,value:null};const p=item.value?.progress;
  if(!p||p.schemaVersion!==1||p.ownerId!==identity.ownerId||p.nodeId!==identity.nodeId||p.revision!==item.revision||!steps.has(p.step)||typeof p.paused!=="boolean"||typeof p.dataLocationAcknowledged!=="boolean"||typeof p.recoveryPhraseAcknowledged!=="boolean"||!Array.isArray(p.deferred)||p.deferred.length>5||p.deferred.some(t=>!optional.has(t))||!Number.isSafeInteger(p.updatedAt)||p.finishedAt!==null&&!Number.isSafeInteger(p.finishedAt)||p.target!==null&&(!providers.has(p.target.provider)||p.target.connectionId!==null&&!uuid(p.target.connectionId))||p.trialId!==null&&!uuid(p.trialId))throw new ClientError("首次设置记录身份或正文损坏",422);
  if(p.localCompletedAt!==undefined&&p.localCompletedAt!==null&&(!Number.isSafeInteger(p.localCompletedAt)||p.localCompletedAt<0))throw new ClientError("基础设置记录损坏",422);
  p.localCompletedAt??=null;return {identity,id,value:item.value};
 }
 private status():PersonalOnboardingStatus {const current=this.vault.status();if(current.state!=="unlocked")return {progress:null,expected:null,locked:true,restoreQuarantined:current.restoreQuarantined,evidence:{state:"unavailable",historicRoundtrip:false,currentRoundtrip:false,detail:"解锁后继续首次设置；没有自动发送或恢复授权。"}};
  const row=this.read();let evidence:PersonalOnboardingEvidence;try{evidence=current.restoreQuarantined?{state:"quarantined" as const,historicRoundtrip:false,currentRoundtrip:false,detail:"恢复后的旧连接需要重新核对与授权，不能沿旧进度自动执行。"}:this.source.inspect(row.value?.progress.target??null,row.value?.progress.trialId??null,row.identity.expected);}catch(error){if(!(error instanceof ClientError)||![404,409].includes(error.status))throw error;evidence={state:"unavailable",historicRoundtrip:false,currentRoundtrip:false,detail:"此前选择的连接或试运行已失效；进度仍保留，请重新选择当前连接并核对。不会重发任务。"};}
  return {progress:row.value?structuredClone(row.value.progress):null,evidence,expected:row.identity.expected,locked:false,restoreQuarantined:current.restoreQuarantined};
 }
 listTrials(cursor?:string):PersonalOnboardingTrials{return this.vault.withObservedTime(()=>this.db.transaction(()=>{const row=this.read();if(this.vault.status().restoreQuarantined)throw new ClientError("恢复后的试运行保持隔离",409);return {...this.source.list(row.value?.progress.target??null,row.identity.expected,cursor),progressRevision:row.value?.progress.revision??0};})());}
 get(){return this.vault.withObservedTime(()=>this.db.transaction(()=>this.status())());}
 change(expected:PersonalWriteBoundary,revision:number,mutationId:string,change:PersonalOnboardingChange){validate(change);if(!uuid(mutationId)||!Number.isSafeInteger(revision)||revision<0)throw invalid();const digest=dispatchEffectDigest({revision,change});return this.vault.withObservedTime(time=>this.db.transaction(()=>{
  this.vault.assertOwnerWriteBoundary(expected);if(this.vault.status().restoreQuarantined)throw new ClientError("恢复隔离期间仅能查看原设置，不恢复旧行动权限",409);const row=this.read();
  if(row.value?.lastMutation?.id===mutationId){if(row.value.lastMutation.digest!==digest)throw new ClientError("同一提交标识不能改变首次设置内容",409);return this.status();}
  if((row.value?.progress.revision??0)!==revision)throw new ClientError("首次设置已在另一处更改，请重读后核对",409);
  const p:PersonalOnboardingProgress=row.value?structuredClone(row.value.progress):{schemaVersion:1,nodeId:row.identity.nodeId,ownerId:row.identity.ownerId,revision:0,step:"data",dataLocationAcknowledged:false,recoveryPhraseAcknowledged:false,target:null,trialId:null,paused:false,deferred:[],localCompletedAt:null,finishedAt:null,updatedAt:time};
  if(change.kind==="step")p.step=change.step;
  else if(change.kind==="acknowledge_data"){p.dataLocationAcknowledged=true;p.recoveryPhraseAcknowledged=true;}
  else if(change.kind==="target"){p.target=this.source.select(change.provider,change.connectionId,change.connectionRevision);p.trialId=null;p.finishedAt=null;p.step="agent";}
  else if(change.kind==="trial"){const evidence=this.source.inspect(p.target,change.trialId,row.identity.expected);if(evidence.state==="not_selected"||evidence.state==="not_connected"||evidence.state==="blocked_external")throw new ClientError("试运行必须属于当前已选择的真实连接",409);p.trialId=change.trialId;}
  else if(change.kind==="pause")p.paused=change.paused;
  else if(change.kind==="defer")p.deferred=[...change.tasks];
  else if(change.kind==="finish_local"){if(!p.dataLocationAcknowledged||!p.recoveryPhraseAcknowledged)throw new ClientError("请先确认资料位置并独立保管口令",409);p.localCompletedAt=time;p.paused=false;p.step="preferences";}
  else{const evidence=this.source.inspect(p.target,p.trialId,row.identity.expected);if(!p.dataLocationAcknowledged||!p.recoveryPhraseAcknowledged||evidence.state!=="available"||!evidence.currentRoundtrip)throw new ClientError("首次真实往返尚未核实；可以保留进度并继续本地使用",409);p.finishedAt=time;p.paused=false;p.step="preferences";}
  p.revision++;p.updatedAt=time;this.vault.writeCaseObject("unified",row.id,p.revision,{progress:p,lastMutation:{id:mutationId,digest}} satisfies Stored);this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run("onboarding."+change.kind,row.id,p.revision,time);return this.status();
 }).immediate());}
}
