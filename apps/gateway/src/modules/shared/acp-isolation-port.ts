/** Implemented by a controlled execution host, never by caller JSON or provider labels. */
export interface AcpIsolationRequirements {
 hostId:string;connectionId:string;instanceEpoch:string;profileDigest:string;workspace:string;
 filesystem:"read_only_private_workspace";
 builtinTools:"disabled";
 toolNetwork:"denied";
 providerInferenceNetwork:"separately_scoped";
 childProcesses:"same_restrictions";
 noEscalation:true;
}
export interface AcpIsolationEvidence {
 evidenceId:string;requirementsDigest:string;hostGeneration:string;expiresAt:number;
 /** Runtime-only object produced by the host. Do not serialize this as proof of authority. */
 lease:object;
}
export interface AcpExecutionIsolationPort {
 /** Setup can yield; a failed or unverified platform cannot return an attestation. */
 establish(requirements:AcpIsolationRequirements,signal:AbortSignal):Promise<AcpIsolationEvidence>;
 /** Bounded synchronous local recheck called at sole Dispatch's final transaction boundary. */
 verify(evidence:AcpIsolationEvidence,requirements:AcpIsolationRequirements,time:number):void;
 revoke(evidence:AcpIsolationEvidence):Promise<{localScopeClosed:boolean;externalEffects:"unknown"}>;
}
