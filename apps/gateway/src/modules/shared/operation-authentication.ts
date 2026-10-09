/** Shared structural port, no dependency on Human or Mandate service implementations.
 * verifyOperation must run inside the caller's existing immediate SQLite transaction,
 * recheck current session/credential/boundary/deadline and verify the exact target digest.
 * It does not consume a domain challenge. The domain atomically consumes its own challenge.
 */
export interface OperationPrincipal {ownerId:string;sessionId:string;installationId:string;sessionRevision:number}
interface OperationTargetBase extends OperationPrincipal {id:string;nodeId:string;spaceId:string;caseId:string;authorityEpoch:number;vaultGeneration:number;restrictionSequence:number;effectDigest:string;presentationDigest:string;expiresAt:number}
export interface MandateActivationTarget extends OperationTargetBase {kind:"mandate_activation";mandateId:string;mandateRevision:number;controlGeneration:number;hardConstraintsRevision:number;hostRevision:number}
export interface HumanResponseTarget extends OperationTargetBase {kind:"human_response";requestId:string;requestRevision:number;presentationId:string;controlGeneration:number;hardConstraintsRevision:number}
export type OperationTarget=MandateActivationTarget|HumanResponseTarget;
export interface OperationAuthentication {
 requirePrincipal():OperationPrincipal;
 /** Also checks session expiry/revocation/Owner credential digest and target's original authority boundary. */
 verifyOperation(proofRef:string,target:OperationTarget):void;
}
export interface OperationTargetResolver {
 usesDatabase(db:unknown):boolean;
 /** Only server domain state can construct this target; never accept a target from an Owner JSON body. */
 resolveTarget(kind:OperationTarget["kind"],spaceId:string,challengeId:string,expected:{nodeId:string;authorityEpoch:number;vaultGeneration:number;restrictionSequence:number}):OperationTarget;
}
