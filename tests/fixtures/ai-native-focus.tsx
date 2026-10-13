import { createRoot } from "react-dom/client";
import { useState } from "react";
import { Tasks } from "../../apps/web/src/device/tasks.js";
import { Shell } from "../../apps/web/src/shared/shell.js";
import { ClientFailure } from "@anyvia/client";
import type { DeviceClient } from "@anyvia/client";
import type { DeviceSession } from "@anyvia/client/session";

// Browser fixture only. Actual React product components, deterministic transport.
const state = {
  calls: [] as Array<{request_id:string;session_id:string;text:string}>,
  receiptIds: [] as string[], fail: false, missing: true, slow: false,
  blocked: false, resolveQueue: null as null | (() => void),
  resolveText: null as null | ((text:string) => void), aborted: false,
  pausedOverride: {} as Record<string,number>,
};
Object.assign(window, { focusFixture: state });
const sessionRow = (id:string) => ({ id, title:id === "a" ? "书房调整" : "书店活动", project_id:"p", native_id:`native-${id}`, source_key:null, paused:state.pausedOverride[id] ?? (id === "paused" ? 1 : 0), steer:false });
const message = (id:string) => ({id:`result-${id}`,session_id:id,text:`${id} 的原话`,state:"completed",result:`${id} 的真实组件夹具回执`,reason:"",position:1,revision:1,native_turn:null,expires_at:Date.now()+60000});
const client = {
  catalog: async () => ({protocol:"anyvia-agent-input/1", sessions:[sessionRow("a"),sessionRow("b"),sessionRow("paused")], projects:[{id:"p",name:"个人工作区",provider:"codex",host:"本机夹具",workspace_revision:"r1"}]}),
  queue: async (id:string) => {if(state.slow && id === "a") await new Promise<void>(resolve=>{state.resolveQueue=resolve;});return {session:sessionRow(id),messages:[message(id)],steer:false};},
  receipt: async (id:string) => {state.receiptIds.push(id); if(state.missing) throw new ClientFailure("未找到原请求",404);return message("a");},
  submit: async (input:{request_id:string;session_id:string;text:string}) => {state.calls.push({...input});await new Promise(resolve=>setTimeout(resolve,50));if(state.fail)throw new Error("响应中断，结果未知");return {...message(input.session_id),id:input.request_id};},
} as unknown as DeviceClient;
const session = {transcribe: (_pcm:Uint8Array, options:{signal:AbortSignal}) => new Promise<string>((resolve,reject)=>{
  state.aborted=false;state.resolveText=resolve;options.signal.addEventListener("abort",()=>{state.aborted=true;reject(new Error("cancelled"));},{once:true});
})} as unknown as DeviceSession;
function Fixture(){const [mounted,setMounted]=useState(true);return <Shell title="交互验收夹具" status="不连接真实 Agent" defaultSkin="paper" tools={<button className="btn" onClick={()=>setMounted(!mounted)}>切换挂载</button>}>{mounted ? <Tasks client={client} binding="fixture-only" focused voiceAllowed voiceSession={session}/> : <p>已离开会话</p>}</Shell>;}
createRoot(document.getElementById("root")!).render(<Fixture/>);
