import type { FocusTarget } from "../shared/focus-context.js";
import {useEffect,useRef,useState} from "react";
import type {PersonalCase,PersonalCaseList,PersonalVaultStatus} from "@anyvia/contracts/types";
import type {OwnerClient} from "./client.js";
import {usePersonalWorkspace,workspaceLifetime} from "./personal-workspace.js";
import "./personal-focus.css";

export function PersonalFocus({client,onOpenCase,onOpen,onContinue}:{client:OwnerClient;onOpenCase(id:string):void;onOpen(page:string):void;onContinue?:((target:FocusTarget)=>void)|undefined}){
  const workspace=usePersonalWorkspace(),status=workspace?.status;
  return <section className="personal-focus"><p className="focus-eyebrow">现在 · 个人空间</p><h1>接着做哪件事？</h1>
    {status?.state==="unlocked"&&workspace?.spaceId?<FocusScope key={workspaceLifetime(status)+":"+workspace.spaceId} client={client} status={status} spaceId={workspace.spaceId} invalidate={workspace.invalidate} onOpenCase={onOpenCase} onOpen={onOpen} onContinue={onContinue}/>:<><p>解锁资料库后，在这里接续你的事项。</p><button className="btn primary" onClick={()=>onOpen("personal")}>打开个人资料</button></>}
  </section>;
}
function FocusScope({client,status,spaceId,invalidate,onOpenCase,onOpen,onContinue}:{client:OwnerClient;status:PersonalVaultStatus;spaceId:string;invalidate():void;onOpenCase(id:string):void;onOpen(page:string):void;onContinue?:((target:FocusTarget)=>void)|undefined}){
  const [cases,setCases]=useState<PersonalCase[]>([]),[selected,setSelected]=useState(""),[filter,setFilter]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[next,setNext]=useState<string|null>(null);
  const active=useRef<AbortController|null>(null),turn=useRef(0);
  const context=workspaceLifetime(status),current=cases.find(c=>c.id===selected);
  async function read(cursor?:string){
    active.current?.abort();const controller=new AbortController(),ticket=++turn.current;active.current=controller;setBusy(true);setError("");
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]),live=()=>turn.current===ticket&&!signal.aborted;
    try{
      const before=await client.request<PersonalVaultStatus>("/v3/owner/personal/vault",{signal});
      if(!live())return;if(workspaceLifetime(before)!==context){invalidate();return;}
      const data=await client.request<PersonalCaseList>("/v3/owner/personal/cases?"+new URLSearchParams({spaceId,...(cursor?{cursor}:{})}),{signal});
      const after=await client.request<PersonalVaultStatus>("/v3/owner/personal/vault",{signal});
      if(!live())return;if(workspaceLifetime(after)!==context){invalidate();return;}
      setCases(old=>cursor?[...new Map([...old,...data.cases].map(c=>[c.id,c])).values()]:data.cases);setNext(data.nextCursor);
      if(!cursor)setSelected(id=>data.cases.some(c=>c.id===id)?id:"");
    }catch(cause){if(turn.current===ticket&&!controller.signal.aborted){setCases([]);setSelected("");setNext(null);setError(cause instanceof Error?cause.message:"读取未完成");}}
    finally{if(turn.current===ticket){setBusy(false);active.current=null;}}
  }
  useEffect(()=>{void read();const hidden=()=>{if(document.hidden){turn.current++;active.current?.abort();setCases([]);setSelected("");setFilter("");setNext(null);setBusy(false);}else void read();};document.addEventListener("visibilitychange",hidden);return()=>{turn.current++;active.current?.abort();document.removeEventListener("visibilitychange",hidden);};},[]);
  const shown=cases.filter(c=>c.rawStatement.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  return <><div className="personal-focus-grid"><div><label>在已读取的事项中找一句话<input type="search" value={filter} onChange={event=>setFilter(event.target.value)} placeholder="输入原话里的词"/></label>
    <div className="focus-case-options" aria-label="选择当前事项">{shown.map(item=><button className="btn" key={item.id} aria-pressed={selected===item.id} onClick={()=>setSelected(item.id)}>{item.rawStatement}<small>版本 {item.revision} · {item.state}</small></button>)}</div>
    {!busy&&!shown.length&&<p>{filter?"已读取事项中没有匹配内容。":"还没有可接续的事项。"}</p>}
    <div className="action-row"><button className="btn" disabled={busy} onClick={()=>void read()}>重新读取</button>{next&&<button className="btn" disabled={busy} onClick={()=>void read(next)}>读取更多事项</button>}<button className="btn" onClick={()=>onOpen("cases")}>写下新事项</button></div></div>
    <section className="focus-current" aria-label="当前个人事项">{current?<><p className="focus-eyebrow">你选中的事 · v{current.revision}</p><h2>{current.rawStatement}</h2><p>本地状态：{current.state}。这不证明外部 Agent 已完成。</p><button className="btn primary" onClick={()=>onContinue?onContinue({nodeId:status.nodeId!,spaceId,caseId:current.id,caseRevision:current.revision}):onOpenCase(current.id)}>向这件事说或写</button><button className="btn" onClick={()=>onOpenCase(current.id)}>核对事项与授权</button><details><summary>当前期待与硬规则</summary><h3>期待</h3><ul>{current.expectations.map((x,i)=><li key={i}>{x}</li>)}</ul><h3>硬规则</h3><ul>{current.hardConstraints.map((x,i)=><li key={i}>{x}</li>)}</ul></details></>:<><h2>先选定，再接续。</h2><p>不会替你选第一个事项，也不会把一句搜索文字当成执行许可。</p></>}</section></div>
    <div className="focus-secondary"><button className="btn" onClick={()=>onOpen("device")}>向已授权会话说或写</button><button className="btn" onClick={()=>onOpen("artifacts")}>展开成果</button><button className="btn" onClick={()=>onOpen("human")}>需要我回应</button></div>
    <p role="status">{busy?"正在核对当前空间…":""}</p><p role="alert">{error}</p></>;
}
