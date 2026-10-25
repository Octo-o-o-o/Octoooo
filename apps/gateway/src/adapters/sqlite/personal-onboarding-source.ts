import type {PersonalProviderOnboardingEvidence} from "./personal-provider-onboarding-evidence.js";
import type Database from "better-sqlite3";
import type {OnboardingTarget,PersonalOnboardingEvidence,PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalConnections} from "./personal-connections.js";
import type {PersonalConnectionTrials} from "./personal-connection-trials.js";
import type {ConnectionTrialRuntime} from "./connection-trial-types.js";
import type {OnboardingSource} from "./personal-onboarding.js";
import {ClientError} from "../../modules/shared/client-error.js";
import {dispatchEffectDigest} from "./personal-dispatch.js";
const result=(state:PersonalOnboardingEvidence["state"],detail:string,historicRoundtrip=false,currentRoundtrip=false):PersonalOnboardingEvidence=>({state,detail,historicRoundtrip,currentRoundtrip});
/** Reuses actual persisted AEAD connections/trials and the owned process binding. No network call or provider-success setter. */
export class PersonalOnboardingSource implements OnboardingSource {
 constructor(private db:Database.Database,private connections:PersonalConnections|null,private trials:PersonalConnectionTrials|null,private runtime:Pick<ConnectionTrialRuntime,"binding">|null,private providers:PersonalProviderOnboardingEvidence|null=null){if(connections&&!connections.usesDatabase(db)||trials&&!trials.usesDatabase(db)||!!trials!==!!runtime||!!trials&&!connections||providers&&!providers.usesDatabase(db))throw Error("Onboarding source database mismatch");}
 usesDatabase(db:unknown){return db===this.db;}
 list(target:OnboardingTarget|null,expected:PersonalWriteBoundary,cursor?:string){if(!target?.connectionId||!this.connections)return {trials:[],nextCursor:null};const c=this.connections.get("unified",target.connectionId);if(c.instanceId!==target.instanceId||c.accountBindingId!==target.accountBindingId||c.connectionEpoch!==target.connectionEpoch)throw new ClientError("请重选当前连接后读取试运行记录",409);return target.provider==="codex"&&this.trials?this.trials.listForOnboarding("unified",c.id,expected,cursor):this.providers?.list(c,expected,cursor)??{trials:[],nextCursor:null};}
 select(provider:OnboardingTarget["provider"],connectionId:string|null,revision:number|null):OnboardingTarget {
  if(connectionId===null)return {provider,connectionId:null,instanceId:null,accountBindingId:null,connectionEpoch:null};
  if(["chatgpt-dot-plugin","grok-personal-bot-mcp","grok-team-bot-mcp","meta-muse-connector","claude-duet-connector"].includes(provider))throw new ClientError("消费产品安装不代表可发起任务的 Agent 连接",409);
  if(!this.connections)throw new ClientError("此节点尚未启用受管 Agent 连接",409);
  const c=this.connections.get("unified",connectionId);if(c.provider!==provider||c.revision!==revision||c.state==="removed"||c.state==="paused")throw new ClientError("所选连接版本或状态已变化",409);
  return {provider,connectionId:c.id,instanceId:c.instanceId,accountBindingId:c.accountBindingId,connectionEpoch:c.connectionEpoch};
 }
 inspect(target:OnboardingTarget|null,trialId:string|null,expected:PersonalWriteBoundary):PersonalOnboardingEvidence {
  if(trialId&&(!target?.connectionId||target.provider==="codex"&&(!this.trials||!this.runtime)||target.provider!=="codex"&&!this.providers))throw new ClientError("该连接没有可核对的独立试运行记录",409);
  if(!target)return result("not_selected","选择一个已有外部 Agent，也可以先使用本地资料。");
  if(["chatgpt-dot-plugin","grok-personal-bot-mcp","grok-team-bot-mcp","meta-muse-connector","claude-duet-connector"].includes(target.provider))return result("blocked_external","该消费产品的官方账户与出站任务控制尚无真实验证；入站资料接口不代表已经完成问答往返。");
  if(!target.connectionId)return result("not_connected","选择已保存的连接；本机启动、账户验证和首次真实往返是独立步骤。");
  if(!this.connections)return result("unavailable","此节点尚未启用受管 Agent 连接；保留你的选择，不会换目标。");
  const c=this.connections.get("unified",target.connectionId);
  let trial:ReturnType<PersonalConnectionTrials["get"]>|null=null,currentBoundary=false;
  if(trialId&&target.provider==="codex"){const stored=this.trials!.readOnboardingEvidence("unified",trialId,expected);trial=stored.trial;currentBoundary=!stored.quarantined&&dispatchEffectDigest(stored.originalExpected)===dispatchEffectDigest(expected);if(trial.connectionId!==c.id||trial.instanceId!==target.instanceId||trial.accountBindingId!==target.accountBindingId)throw new ClientError("试运行不属于当前所选连接与账户",409);}
  if(c.instanceId!==target.instanceId||c.accountBindingId!==target.accountBindingId||c.connectionEpoch!==target.connectionEpoch||c.state==="removed"||c.state==="paused")return result("unavailable","连接已暂停、移除或重新加入，请明确重选当前连接；不会自动切换目标。");
  if(c.provider!==target.provider)throw new ClientError("首次设置的产品与真实连接不一致",422);
  if(c.provider==="saydo-local-pipe")return result("unavailable","SayDo 公钥登记与真实握手可在连接中心核对；任务创建和首次真实问答尚未接通，保留设置后可选择其他目标。");
  if(c.provider!=="codex")return this.providers?.inspect(c,trialId,expected)??result("tool_isolation_unverified","该产品的工具隔离与首次完整原生往返尚待验证；握手不能作为就绪证据。");
  if(!this.trials||!this.runtime)return result("unavailable","此节点尚未接通该产品的独立试运行服务。");
  const historic=!!trial?.accepted&&trial.observation?.state==="completed"&&trial.observation.expectedMarker&&!trial.observation.truncated&&!!trial.observation.outputDigest&&trial.accepted.threadId===trial.observation.threadId&&trial.accepted.turnId===trial.observation.turnId;
  if(c.diagnostic?.account.state!=="present")return result("authentication_required","继续官方登录或配对；没有读取登录密码，也未自动发起试运行。",historic);
  const scoped=c.profileId==="codex-owned-stdio-scoped-linux"&&c.diagnostic.executionScope==="linux_public_empty_v1"&&c.diagnostic.policy.readOnly===true&&c.diagnostic.policy.toolsDisabled===false&&c.diagnostic.policy.networkDisabled===false;
  if((!scoped&&(c.diagnostic.policy.readOnly!==true||c.diagnostic.policy.toolsDisabled!==true||c.diagnostic.policy.networkDisabled!==true))||c.state==="incompatible")return result("tool_isolation_unverified","工具隔离待验证，暂不能开始试运行；可保留设置或选择其他已授权目标。",historic);
  let binding:ReturnType<ConnectionTrialRuntime["binding"]>;
  try{binding=this.runtime.binding(c);}catch(error){if(!(error instanceof ClientError))throw error;return result("unavailable","当前受管进程或账户未就绪；历史回复不代表当前仍可执行。",historic);}
  if(!currentBoundary||!historic||!trial?.accepted||c.state!=="available"||dispatchEffectDigest(binding)!==dispatchEffectDigest(trial.accepted.binding))return result("trial_required","明确同意本次可能用量后，通过连接中心完成一次真实测试，并重新读取回复与来源。",historic);
  return result("available","当前选择与已验证的独立试运行来源一致；没有创建默认 Agent 或扩大资料权限。",true,true);
 }
}
