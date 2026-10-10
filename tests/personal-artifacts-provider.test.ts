import {expect,it} from "vitest";
import {artifactInlineData,extractOpenCodeArtifact,extractOpenClawArtifact,PersonalArtifactProviderRuntime} from "../apps/gateway/src/adapters/sqlite/personal-artifacts-provider.js";
import type {PersonalConnections} from "../apps/gateway/src/adapters/sqlite/personal-connections.js";
import type {PersonalOpenCodeInvocations} from "../apps/gateway/src/adapters/sqlite/personal-opencode-invocations.js";
import type {PersonalOpenClawInvocations} from "../apps/gateway/src/adapters/sqlite/personal-openclaw-invocations.js";
const uri="data:text/plain;base64,"+Buffer.from("verified file").toString("base64");
const event={id:"evt_real",type:"session.next.tool.success",durable:{aggregateID:"ses_real",seq:4},data:{sessionID:"ses_real",assistantMessageID:"msg_real",content:[{type:"file",uri,mime:"text/plain",name:"report.txt"}]}};
it("UPGRADE.T11.969 native attachment extraction never promotes user text, paths, remote URLs or malformed base64",()=>{
 expect(extractOpenCodeArtifact(event)[0]?.bytes.toString()).toBe("verified file");expect(extractOpenCodeArtifact({...event,type:"message.part.updated"})).toEqual([]);
 for(const bad of ["file:///private/report.txt","https://example.test/report.txt","data:text/plain;base64,%%%",uri+"="])expect(artifactInlineData(bad,"text/plain","report.txt")).toBeNull();expect(artifactInlineData(uri,"text/plain","../report.txt")).toBeNull();
 const image={type:"image",source:{type:"base64",media_type:"image/png",data:Buffer.from("image bytes").toString("base64")}};expect(extractOpenClawArtifact({role:"assistant",content:[image]},"page",0)).toHaveLength(1);expect(extractOpenClawArtifact({role:"user",content:[image]},"page",0)).toEqual([]);expect(extractOpenClawArtifact({role:"assistant",content:[{type:"text",text:uri}]},"page",0)).toEqual([]);
});
it("UPGRADE.T11.970 production source adapter binds persisted receipt, revision lineage and byte-release connection identity",async()=>{
 let epoch=1,refreshes=0;const connection={id:"c",provider:"opencode-server",revision:1,connectionEpoch:1,instanceId:"i",accountBindingId:"a",state:"ready",label:"provider"};
 const record={id:"invocation",caseId:"case",binding:{connectionId:"c",connectionRevision:1,connectionEpoch:1,instanceEpoch:"runtime"},observation:{sessionId:"ses_real"},expected:{},payload:{continuation:{artifact:{artifactId:"artifact",versionId:"version",sha256:"a".repeat(64)}}}};
 const code={artifactInvocationIds:()=>["invocation"],artifactObservation:()=>record,refreshHistory:async()=>{refreshes++;return{hasMore:false};},history:()=>({entries:[event,event],nextCursor:null})} as unknown as PersonalOpenCodeInvocations;
 const claw={artifactInvocationIds:()=>[]} as unknown as PersonalOpenClawInvocations;
 const connections={get:()=>({...connection,connectionEpoch:epoch})} as unknown as PersonalConnections;
 const runtime=new PersonalArtifactProviderRuntime(connections,code,claw),signal=new AbortController().signal,outputs=await runtime.list("unified","case",signal);expect(refreshes).toBe(1);expect(outputs).toHaveLength(1);expect(outputs[0]).toMatchObject({fileName:"report.txt",source:{invocationId:"invocation",runtimeInstanceEpoch:"runtime",threadId:"ses_real",sourceId:"opencode:evt_real:0"},revisionOf:record.payload.continuation.artifact});const read=await runtime.read({spaceId:"unified",caseId:"case",outputId:outputs[0]!.outputId},signal);epoch=2;await expect(async()=>{for await(const _chunk of read.body){void _chunk;}}).rejects.toThrow("身份");expect(await runtime.list("unified","case",signal)).toEqual([]);
});
