import type Database from "better-sqlite3";
import type {PersonalMandates} from "../adapters/sqlite/personal-mandates.js";
import type {OperationAuthentication,OperationTargetResolver} from "../modules/shared/operation-authentication.js";
import {ClientError} from "../modules/shared/client-error.js";
/** Exact same database and server-owned target. Human's existing decision ceremony remains independent. */
export function mandateOperationTargets(db:Database.Database,mandates:PersonalMandates):OperationTargetResolver {
 if(!mandates.usesDatabase(db))throw new Error("Mandate operation resolver database mismatch");
 return {usesDatabase:candidate=>candidate===db&&mandates.usesDatabase(db),resolveTarget(kind,spaceId,challengeId,expected){
  if(kind!=="mandate_activation")throw new ClientError("此操作类型尚未接通独立目标核验",422);
  return mandates.resolveActivationTarget(spaceId,challengeId,expected);
 }};
}
/** The same WebAuthn authority used by Human operations; no alternate proof or credential store. */
export function attachMandateOperationAuthentication(mandates:PersonalMandates,runtime:{readonly webAuthn:OperationAuthentication|null}) {
 const authority=()=>{if(!runtime.webAuthn)throw new ClientError("本节点尚未接通加强认证，委托保持草案",422);return runtime.webAuthn;};
 mandates.attachActivationAuthentication({requirePrincipal:()=>authority().requirePrincipal(),verifyOperation:(proof,target)=>authority().verifyOperation(proof,target)});
}
