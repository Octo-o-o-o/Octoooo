import {ClientError} from "../../modules/shared/client-error.js";
export type { PersonalHumanRequest as HumanRequest,PersonalDecisionPresentation as DecisionPresentation,PersonalDecisionChallenge as DecisionChallenge } from "@anyvia/contracts/types";
import type { PersonalDecisionChallenge as DecisionChallenge } from "@anyvia/contracts/types";
/** Trusted auth layer supplies these after validating actual session/device credentials. Never copied from JSON body. */
export interface DecisionPrincipal {ownerId:string;sessionId:string;installationId:string;sessionRevision:number}
export interface DecisionAuthentication {
 requirePrincipal():DecisionPrincipal;
 verifySession(challenge:DecisionChallenge,time:number):void;
 verifyStepUp(proofRef:string,challenge:DecisionChallenge,effectDigest:string):void;
}
/** Strong confirmation is deliberately unavailable until an operation-bound authenticator is registered. */
export const unavailableDecisionAuthentication:DecisionAuthentication={requirePrincipal(){throw new ClientError("本人设备会话尚未配置，不能签发决定挑战",422);},verifySession(){throw new ClientError("本人设备会话尚未配置",422);},verifyStepUp(){throw new ClientError("操作绑定的加强认证尚未配置，不能批准",422);}};
