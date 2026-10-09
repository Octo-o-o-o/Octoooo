import {useEffect,useRef,useState,type ReactNode} from "react";
import type {PersonalHumanRequest,PersonalVaultStatus,PersonalWorkspacePendingPage} from "@anyvia/contracts/types";
import type {OwnerClient} from "./client.js";
import {workspaceLifetime} from "./personal-workspace.js";

/** Selection remains in memory. Browser entries contain a random scope and view only. */
export function WorkspacePending({client,status,spaceId,detail,initialRequestId=""}:{client:OwnerClient;status:PersonalVaultStatus;spaceId:string;initialRequestId?:string;detail:(id:string,onBack:()=>void)=>ReactNode}){
  const [requests,setRequests]=useState<PersonalHumanRequest[]>([]),[next,setNext]=useState<string|null>(null),[selected,setSelected]=useState<string|null>(initialRequestId||null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[loaded,setLoaded]=useState(false);
  const entries=useRef(new Map<string,string>()),alive=useRef(false),ticket=useRef(0),active=useRef<AbortController|null>(null);
  const original=workspaceLifetime(status);
  const clear=()=>{ticket.current++;active.current?.abort();active.current=null;entries.current.clear();setSelected(null);setRequests([]);setNext(null);setLoaded(false);setBusy(false);};
  async function load(cursor?:string){
    if(!alive.current||document.hidden||active.current)return;
    const controller=new AbortController(),turn=++ticket.current;active.current=controller;setBusy(true);setError("");
    const valid=()=>alive.current&&turn===ticket.current&&!controller.signal.aborted;
    try{
      const before=await client.request<PersonalVaultStatus>("/v3/owner/personal/vault",{signal:controller.signal});if(!valid())return;
      if(workspaceLifetime(before)!==original){clear();setError("节点权限已变化，请刷新空间重新读取");return;}
      const page=await client.request<PersonalWorkspacePendingPage>("/v3/owner/personal/workspace-pending?"+new URLSearchParams({spaceId,limit:"20",...(cursor?{cursor}:{})}),{signal:controller.signal});if(!valid())return;
      const after=await client.request<PersonalVaultStatus>("/v3/owner/personal/vault",{signal:controller.signal});if(!valid())return;
      const value=page.scope;
      if(workspaceLifetime(after)!==original||value.nodeId!==status.nodeId||value.ownerId!==status.ownerId||value.spaceId!==spaceId||value.authorityEpoch!==status.authorityEpoch||value.vaultGeneration!==status.vaultGeneration||value.restrictionSequence!==status.restrictionSequence){clear();setError("待回应返回的身份或权限已变化，请刷新空间");return;}
      setRequests(old=>cursor?[...old,...page.requests]:page.requests);setNext(page.nextCursor);setLoaded(true);
    }catch(cause){if(valid())setError(String(cause));}
    finally{if(valid()){active.current=null;setBusy(false);}}
  }
  useEffect(()=>{
    alive.current=true;const off=client.onInvalidated(clear);
    const hidden=()=>{if(document.hidden)clear();else void load();};
    const pop=(event:PopStateEvent)=>{
      const value=event.state as {anyviaWorkspacePending?:{scope?:unknown;view?:unknown}}|null;
      const entry=value?.anyviaWorkspacePending;
      const id=typeof entry?.scope==="string"?entries.current.get(entry.scope):undefined;
      if(id&&entry?.view==="detail"){setSelected(id);return;}
      setSelected(null);
    };
    document.addEventListener("visibilitychange",hidden);window.addEventListener("popstate",pop);void load();
    return()=>{alive.current=false;ticket.current++;active.current?.abort();entries.current.clear();off();document.removeEventListener("visibilitychange",hidden);window.removeEventListener("popstate",pop);};
  },[client,original,spaceId]);
  function open(id:string){
    if(!requests.some(request=>request.id===id))return;
    const entry=crypto.randomUUID();entries.current.set(entry,id);if(entries.current.size>100)entries.current.delete(entries.current.keys().next().value!);setSelected(id);
    const existing=history.state&&typeof history.state==="object"?history.state:{};
    history.pushState({...existing,anyviaWorkspacePending:{scope:entry,view:"detail"}},"",location.href);
  }
  function back(){
    const entry=(history.state as {anyviaWorkspacePending?:{scope?:unknown}}|null)?.anyviaWorkspacePending;
    if(typeof entry?.scope==="string"&&entries.current.has(entry.scope))history.back();else setSelected(null);
  }
  if(selected)return <section aria-label="本人回应详情">{detail(selected,back)}</section>;
  return <section className="workspace-records"><h1>待回应</h1><p>当前空间所有已收到的本人回应请求。已读、稍后和原端处理状态分别保留。</p>
    {error&&<p role="alert">{error}。请重新读取后核对，未自动提交或续发。</p>}
    <button type="button" disabled={busy} onClick={()=>void load()}>重新读取待回应</button>
    {loaded&&!requests.length&&<p>{next?"这一批没有未解决请求，可以继续查看下一批。":"当前空间没有已收到且未解决的原生回应请求。"}</p>}
    <ul className="workspace-event-list">{requests.map(request=><li key={request.id}><article>
      <h2>{request.native.method==="item/tool/requestUserInput"?"原生 Agent 等你回答问题":"原生 Agent 请求你核对操作"}</h2>
      <p>{request.attention.read?"已读":"未读"}{request.attention.later?" · 稍后":""} · {request.remoteState.state==="unknown"?"原端状态未知":"最近收到的来源状态：待处理"}</p>
      <p>{request.localDecision?"已经记录本地决定；这不证明原端已消费或执行完成。":"尚未记录本地决定。"}</p>
      <p>收到于 <time dateTime={new Date(request.createdAt).toISOString()}>{new Date(request.createdAt).toLocaleString()}</time></p>
      <button type="button" onClick={()=>open(request.id)}>打开完整原始问题与精确目标</button>
    </article></li>)}</ul>
    {busy&&<p role="status">正在读取待回应…</p>}{next&&<button type="button" disabled={busy} onClick={()=>void load(next)}>继续读取</button>}
    <p>这里只覆盖节点实际收到的原生请求；连接登记成功不等于 ChatGPT dot、Grok Bot 或 Meta Muse 已提供完整对话事件。</p>
  </section>;
}
