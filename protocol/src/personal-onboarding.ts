import type {PersonalWriteBoundary} from "./personal-node.js";

export type OnboardingStep="data"|"agent"|"trial"|"preferences";
export type OnboardingProvider="codex"|"generic-acp"|"antigravity-cli-acp"|"gemini-cli-acp"|"cursor-cli-acp"|"hermes-acp"|"grok-build-acp"|"opencode-server"|"openclaw-gateway"|"claude-agent-sdk"|"saydo-local-pipe"|"chatgpt-dot-plugin"|"grok-personal-bot-mcp"|"grok-team-bot-mcp"|"meta-muse-connector"|"claude-duet-connector";
export interface OnboardingTarget {provider:OnboardingProvider;connectionId:string|null;instanceId:string|null;accountBindingId:string|null;connectionEpoch:number|null}
export interface PersonalOnboardingProgress {
 schemaVersion:1;nodeId:string;ownerId:string;revision:number;step:OnboardingStep;
 dataLocationAcknowledged:boolean;recoveryPhraseAcknowledged:boolean;
 target:OnboardingTarget|null;trialId:string|null;paused:boolean;
 deferred:Array<"import"|"memory"|"notifications"|"backup"|"default_agent">;
 localCompletedAt?:number|null;finishedAt:number|null;updatedAt:number;
}
export interface PersonalOnboardingEvidence {
 state:"not_selected"|"not_connected"|"authentication_required"|"tool_isolation_unverified"|"trial_required"|"available"|"unavailable"|"blocked_external"|"quarantined";
 historicRoundtrip:boolean;currentRoundtrip:boolean;detail:string;
}
export interface PersonalOnboardingStatus {progress:PersonalOnboardingProgress|null;evidence:PersonalOnboardingEvidence;expected:PersonalWriteBoundary|null;locked:boolean;restoreQuarantined:boolean}
export type PersonalOnboardingChange =
 {kind:"step";step:OnboardingStep}|{kind:"acknowledge_data";dataLocation:true;recoveryPhrase:true}|
 {kind:"target";provider:OnboardingProvider;connectionId:string|null;connectionRevision:number|null}|
 {kind:"trial";trialId:string}|{kind:"pause";paused:boolean}|
 {kind:"defer";tasks:PersonalOnboardingProgress["deferred"]}|{kind:"finish"}|{kind:"finish_local"};

export interface PersonalOnboardingTrialChoice {id:string;modelId:string;expiresAt:number;dispatchState:string|null;sourceState:string|null;hasAcceptedReceipt:boolean}
export interface PersonalOnboardingTrials {trials:PersonalOnboardingTrialChoice[];nextCursor:string|null;progressRevision:number}
