import type {ManagedAcpInvocations} from "./personal-acp-managed.js";
import type {PersonalAcpInvocations} from "../adapters/sqlite/personal-acp-invocations.js";
import type {ManagedOpenClawInvocations} from "./personal-openclaw-managed.js";
import type {PersonalOpenClawInvocations} from "../adapters/sqlite/personal-openclaw-invocations.js";
import type {ManagedOpenCodeInvocations} from "./personal-opencode-managed.js";
import type {PersonalOpenCodeInvocations} from "../adapters/sqlite/personal-opencode-invocations.js";
import type {ManagedClaudeInvocations} from "./personal-claude-managed.js";
import type {PersonalClaudeInvocations} from "../adapters/sqlite/personal-claude-invocations.js";
import type {PersonalNativeStatus} from "../adapters/sqlite/personal-native-status.js";
import {PersonalAuthMaintenance} from "../adapters/sqlite/personal-auth-maintenance.js";
import type {OperationTargetResolver} from "../modules/shared/operation-authentication.js";
import {PersonalWebAuthn,type PersonalWebAuthnConfig} from "../adapters/sqlite/personal-webauthn.js";
import {ClientError} from "../modules/shared/client-error.js";
import type Database from "better-sqlite3";
import type {ManagedHumanRuntime} from "../adapters/sqlite/personal-human-broker.js";
import type {PersonalVault} from "../adapters/sqlite/personal-vault.js";
import type {PersonalDispatch} from "../adapters/sqlite/personal-dispatch.js";
import {PersonalHumanRequests} from "../adapters/sqlite/personal-human-requests.js";
import {PersonalHumanDecisions} from "../adapters/sqlite/personal-human-decisions.js";
import {PersonalDecisionSessions} from "../adapters/sqlite/personal-decision-sessions.js";
import {PersonalHumanBroker} from "../adapters/sqlite/personal-human-broker.js";
import {HumanResponseWorker} from "../adapters/sqlite/human-response-worker.js";
export class PersonalHumanRuntime {
 acp:{managed:ManagedAcpInvocations;invocations:PersonalAcpInvocations}|null=null;
 openclaw:{managed:ManagedOpenClawInvocations;invocations:PersonalOpenClawInvocations}|null=null;
 opencode:{managed:ManagedOpenCodeInvocations;invocations:PersonalOpenCodeInvocations}|null=null;
 claude:{managed:ManagedClaudeInvocations;invocations:PersonalClaudeInvocations}|null=null;
 nativeStatus:PersonalNativeStatus|null=null;
 attachNativeStatus(service:PersonalNativeStatus){if(this.nativeStatus)throw new Error("Native status already attached");this.nativeStatus=service;}
 readonly maintenance:PersonalAuthMaintenance;
 readonly webAuthn:PersonalWebAuthn|null;
 readonly requests:PersonalHumanRequests;readonly decisions:PersonalHumanDecisions;readonly sessions:PersonalDecisionSessions;readonly broker:PersonalHumanBroker;private worker:HumanResponseWorker|undefined;
 constructor(private db:Database.Database,vault:PersonalVault,cases:{onDeleted(listener:(spaceId:string,id:string)=>void):()=>void},runtime:ManagedHumanRuntime,ownerCredentialDigest:()=>string,webAuthnConfig?:PersonalWebAuthnConfig,operationTargets?:OperationTargetResolver){
  this.maintenance=new PersonalAuthMaintenance(db,vault);
  this.requests=new PersonalHumanRequests(db,vault);this.sessions=new PersonalDecisionSessions(db,vault,ownerCredentialDigest,{verify:(proof,ch,effect)=>{if(!this.webAuthn)throw new ClientError("本节点尚未配置加强认证",422);this.webAuthn.verify(proof,ch,effect);}});this.broker=new PersonalHumanBroker(db,vault,this.requests,runtime,cases);this.decisions=new PersonalHumanDecisions(db,vault,this.requests,this.sessions,this.broker);this.webAuthn=webAuthnConfig?new PersonalWebAuthn(db,vault,this.sessions,this.decisions,webAuthnConfig,operationTargets):null;
 }
 start(dispatch:PersonalDispatch){if(this.worker)return;this.worker=new HumanResponseWorker(this.db,dispatch,this.requests,this.broker);this.worker.start();this.maintenance.start();this.nativeStatus?.start();}
 async dispose(){this.openclaw?.invocations.dispose();this.opencode?.invocations.dispose();this.claude?.invocations.dispose();this.maintenance.dispose();const statusStopped=this.nativeStatus?.dispose();this.broker.dispose();await Promise.all([statusStopped,this.worker?.dispose()]);this.worker=undefined;}
}
