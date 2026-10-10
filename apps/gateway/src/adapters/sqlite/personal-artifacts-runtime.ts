import type {PersonalArtifactVersion, PersonalWriteBoundary} from "@anyvia/contracts/types";

/** Implemented only by an authenticated, instance-bound provider runtime. Never resolve owner supplied URLs or host paths. */
export interface PersonalArtifactOutput {
  outputId:string;
  spaceId:string;
  fileName:string;
  mimeType:string;
  byteLength:number;
  sha256:string;
  source:Extract<PersonalArtifactVersion["source"],{kind:"agent_output"}>;
  /** Set only from the dispatched revision request, never inferred from a filename. */
  revisionOf:{artifactId:string;versionId:string;sha256:string}|null;
}
export interface PersonalArtifactAgentRuntime {
  list(spaceId:string,caseId:string,signal:AbortSignal):Promise<PersonalArtifactOutput[]>;
  read(input:{spaceId:string;caseId:string;outputId:string},signal:AbortSignal):Promise<{
    output:PersonalArtifactOutput;
    body:AsyncIterable<Uint8Array>;
    /** Synchronous revalidation of original connection instance, authority and native receipt. */
    assertCurrent():void;
  }>;
  /** Must use the sole Dispatch gate, persist unknown outcomes and deduplicate requestId. */
  requestRevision(input:{requestId:string;spaceId:string;artifactId:string;versionId:string;sha256:string;instruction:string;source:PersonalArtifactOutput["source"];expected:PersonalWriteBoundary},signal:AbortSignal,assertCurrent:()=>void):Promise<{
    requestId:string;dispatchId:string;state:"draft"|"accepted"|"unknown";threadId:string;approval?:{provider:"opencode"|"openclaw"|"acp";previewDigest:string;prompt:string;maxCostMicros:number;costUnit:string;expiresAt:number};
  }>;
}

export function artifactRevisionPrompt(input:{artifactId:string;versionId:string;sha256:string;instruction:string;source:{sourceId:string}}):string {return `请修改原会话已经产出的文件，并返回实际文件。\n成果：${input.artifactId}\n原版本：${input.versionId}\n原文件 SHA-256：${input.sha256}\n原生文件回执：${input.source.sourceId}\n修改要求：\n${input.instruction}`;}
