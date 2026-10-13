import {createRoot} from "react-dom/client";
import {useState} from "react";
import type {OwnerClient} from "../../apps/web/src/owner/client.js";
import type {PersonalArtifactVersion} from "@anyvia/contracts/types";
import {PersonalArtifactCompare} from "../../apps/web/src/owner/personal-artifact-compare.js";
import {PersonalArtifactsPage} from "../../apps/web/src/owner/personal-artifacts.js";
import {PersonalFocus} from "../../apps/web/src/owner/personal-focus.js";
import {PersonalWorkspaceProvider} from "../../apps/web/src/owner/personal-workspace.js";
import {Shell} from "../../apps/web/src/shared/shell.js";
import "../../apps/web/src/owner/personal-artifacts.css";

const state={downloads:[] as string[],corrupt:false,hold:false,release:null as null|(()=>void),opened:[] as string[],writes:0,revision:1};
Object.assign(window,{ownerFocusFixture:state});
const texts=["旧版：保持授权边界。","新版：先选择目标，再确认发送。"];
const versions=await Promise.all(texts.map(async(text,index)=>({
  id:`v${index+1}`,artifactId:"artifact",spaceId:"unified",number:index+1,parentVersionId:index?"v1":null,attachmentId:`file${index+1}`,attachmentRevision:1,fileName:"proposal.md",mimeType:"text/markdown",
  byteLength:new TextEncoder().encode(text).length,sha256:[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text)))].map(n=>n.toString(16).padStart(2,"0")).join(""),createdAt:1,
  source:{kind:"owner_import",caseId:null,threadId:null,turnId:null,producer:"验收夹具",sourceId:"fixture",control:"unverified"},storage:"encrypted_local",access:"owner",retention:"until_owner_deletion"
} as PersonalArtifactVersion)));
const vault={initialized:true,state:"unlocked",nodeId:"node",ownerId:"owner",authorityEpoch:1,vaultGeneration:1,restrictionSequence:1,restoreQuarantined:false};
const client={onInvalidated:()=>()=>{},request:async(path:string,options?:RequestInit)=>{
  if(options?.method&&options.method!=="GET"){state.writes++;throw Error("Fixture forbids writes");}
  if(path.includes("artifacts?")){const q=new URLSearchParams(path.split("?")[1]);return q.has("id")?{artifact:{id:"artifact",revision:state.revision,title:"测试成果",latestVersionId:"v2",acceptedVersionId:null},versions:q.has("before")?[versions[0]]:versions,nextBefore:q.has("before")?null:1}:{artifacts:[{id:"artifact",title:"测试成果"}],nextCursor:null};}
  if(path.endsWith("vault"))return vault;if(path.endsWith("spaces"))return{spaces:[{id:"unified",name:"个人空间"}]};
  if(path.includes("cases?"))return{cases:[{id:"case-a",spaceId:"unified",revision:2,state:"active",rawStatement:"把语音入口放在第一位",expectations:["单手接续"],hardConstraints:["不得自动派发"]}],nextCursor:null};throw Error(path);
},downloadAttachment:async(path:string)=>{state.downloads.push(path);if(state.hold)await new Promise<void>(resolve=>state.release=resolve);const index=path.includes("file2")?1:0;return new Response(state.corrupt?"corrupt":texts[index]);}} as unknown as OwnerClient;
function Fixture(){const [mounted,setMounted]=useState(true);const artifacts=new URLSearchParams(location.search).has("artifacts");return <Shell title="个人入口验收夹具" status="不连接真实节点" defaultSkin="paper" tools={<button className="btn" onClick={()=>setMounted(!mounted)}>切换比较挂载</button>}><PersonalWorkspaceProvider client={client} enabled>{artifacts?<PersonalArtifactsPage client={client} onOpenCase={()=>{}} onOpenAttachments={()=>{}}/>:<PersonalFocus client={client} onOpen={page=>state.opened.push(page)} onOpenCase={id=>state.opened.push(id)}/>}</PersonalWorkspaceProvider>{mounted&&!artifacts&&<PersonalArtifactCompare client={client} versions={versions}/>}</Shell>;}
createRoot(document.getElementById("root")!).render(<Fixture/>);
