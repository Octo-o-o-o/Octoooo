import {useEffect,useRef,useState} from "react";
import type {PersonalVaultStatus,PersonalWorkspaceEvent,PersonalWorkspaceHistoryPage} from "@anyvia/contracts/types";
import type {OwnerClient} from "./client.js";
import {usePersonalWorkspace,workspaceLifetime} from "./personal-workspace.js";
import "./workspace-records.css";

type Destination={domain:PersonalWorkspaceEvent["domain"];id:string;caseId:string|null;revision:number};
export function WorkspaceRecords({client,onOpen}:{client:OwnerClient;onOpen:(target:Destination)=>void}){
  const workspace=usePersonalWorkspace();
  if(!workspace?.status||workspace.status.state!=="unlocked"||!workspace.spaceId)return <section><h1>记录</h1><p>请先解锁个人资料并选择空间。</p></section>;
  return <RecordScope key={workspaceLifetime(workspace.status)+workspace.spaceId} client={client} status={workspace.status} spaceId={workspace.spaceId} onOpen={onOpen}/>;
}

function summary(event:PersonalWorkspaceEvent):string {
  switch(event.domain){
    case "saydo":return event.body.observation.effect.payload.summary||"已保存 SayDo 原始来源事件；不是本人确认的事实或事项验收。";
    case "record":return event.body.text;
    case "case":return event.body.latestAmendment?.text??event.body.rawStatement;
    case "obligation":return event.body.statement;
    case "mandate":return event.body.proposal.rawStatement;
    case "human":return "来自原生 Agent 的本人回应请求；打开原始问题核对内容与目标。";
  }
}
const names:Record<PersonalWorkspaceEvent["domain"],string>={saydo:"SayDo 来源事件",record:"个人资料",case:"事项",obligation:"持续责任",mandate:"委托规则",human:"本人回应"};
const labels:Record<string,string>={
  "saydo.event_received":"收到 SayDo 来源事件",
  "record.saved":"保存资料","record.owner_confirmed":"本人确认资料",
  "case.created":"记录事项原话","case.amended":"修订事项期待与规则","case.pause":"暂停事项","case.takeover":"本人接管事项","case.resume":"恢复本地事项","case.closed":"本人验收关闭事项","case.reopened":"重新打开事项","case.host_handoff_requested":"请求交接事项","case.host_handoff_completed":"完成已核对的交接",
  "obligation.created":"记录持续责任","obligation.read":"责任提醒标为已读","obligation.later":"责任提醒设为稍后","obligation.resolve":"本人判断责任已解决","obligation.defer":"本人决定延期","obligation.abandon":"本人明确放弃","obligation.dispute":"记录责任争议","obligation.reopen":"重新打开责任",
  "mandate.proposed":"拟定委托","mandate.revised":"修订委托","mandate.activated":"本人激活已核对委托","mandate.revoked":"撤销委托",
  "human.observed":"收到原生回应请求","human.source_updated":"原生请求状态更新","human.read":"回应请求标为已读","human.later":"回应请求设为稍后","human.owner_decided":"记录本人决定，等待原端证据",
};

function RecordScope({client,status,spaceId,onOpen}:{client:OwnerClient;status:PersonalVaultStatus;spaceId:string;onOpen:(target:Destination)=>void}){
  const [events,setEvents]=useState<PersonalWorkspaceEvent[]>([]),[next,setNext]=useState<string|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false),[mode,setMode]=useState<"records"|"overview">("records");
  const live=useRef(false),turn=useRef(0),controller=useRef<AbortController|null>(null),inflight=useRef(false);
  const original=workspaceLifetime(status);
  function clear(){turn.current++;controller.current?.abort();controller.current=null;inflight.current=false;setEvents([]);setNext(null);setLoaded(false);setBusy(false);}
  async function load(cursor?:string){
    if(!live.current||document.hidden||inflight.current)return;
    const ticket=++turn.current,active=new AbortController();controller.current=active;inflight.current=true;setBusy(true);setError("");
    const current=()=>live.current&&turn.current===ticket&&!active.signal.aborted;
    const timeout=setTimeout(()=>{if(current()){active.abort();inflight.current=false;controller.current=null;setBusy(false);setError("读取记录超时，请重新读取");}},15000);
    try{
      const before=await client.request<PersonalVaultStatus>("/v3/owner/personal/vault",{signal:active.signal});if(!current())return;
      if(workspaceLifetime(before)!==original){clear();setError("节点或权限已变化，请刷新空间后重新读取");return;}
      const page=await client.request<PersonalWorkspaceHistoryPage>("/v3/owner/personal/workspace-history?"+new URLSearchParams({spaceId,limit:"20",...(cursor?{cursor}:{})}),{signal:active.signal});if(!current())return;
      const after=await client.request<PersonalVaultStatus>("/v3/owner/personal/vault",{signal:active.signal});if(!current())return;
      if(workspaceLifetime(after)!==original||page.scope.nodeId!==status.nodeId||page.scope.ownerId!==status.ownerId||page.scope.spaceId!==spaceId||page.scope.authorityEpoch!==status.authorityEpoch||page.scope.vaultGeneration!==status.vaultGeneration||page.scope.restrictionSequence!==status.restrictionSequence){clear();setError("记录返回的身份或权限已变化，请刷新空间");return;}
      setEvents(old=>cursor?[...old,...page.events]:page.events);setNext(page.nextCursor);setLoaded(true);
    }catch(cause){if(current())setError(String(cause));}
    finally{clearTimeout(timeout);if(current()){inflight.current=false;controller.current=null;setBusy(false);}}
  }
  useEffect(()=>{
    live.current=true;const invalidate=()=>clear(),unsubscribe=client.onInvalidated(invalidate);
    const visibility=()=>{if(document.hidden)clear();else void load();};document.addEventListener("visibilitychange",visibility);void load();
    return()=>{live.current=false;turn.current++;controller.current?.abort();inflight.current=false;unsubscribe();document.removeEventListener("visibilitychange",visibility);};
  },[client,original,spaceId]);
  return <section className="workspace-records"><header><h1>{mode==="records"?"记录":"概览"}</h1><p>当前空间中，节点实际保存的资料与事项版本。未接收的外部对话不会出现在这里。</p></header>
    <div className="workspace-record-controls"><button type="button" aria-pressed={mode==="records"} onClick={()=>setMode("records")}>记录视图</button><button type="button" aria-pressed={mode==="overview"} onClick={()=>setMode("overview")}>概览视图</button><button type="button" disabled={busy} onClick={()=>void load()}>重新读取记录</button></div>
    {error&&<p role="alert">{error}。保留的记录属于先前读取；请手动重新读取，未自动拼接新的分页。</p>}
    {loaded&&!events.length&&<p>{next?"这一批没有可显示的当前空间记录，可继续查阅更早一批。":"当前空间没有可显示的已保存记录。"}</p>}
    <ol className={mode==="overview"?"workspace-event-grid":"workspace-event-list"}>{events.map(event=><li key={event.id}>
      <article><header><h2>{labels[event.operation]??names[event.domain]}</h2><p><time dateTime={new Date(event.observedAt).toISOString()}>{new Date(event.observedAt).toLocaleString()}</time> · 第 {event.revision} 版</p></header>
        <p className="workspace-excerpt">{summary(event)}</p>
        {event.evidence==="migrated_snapshot"&&<p>迁移时可见的快照；更早的原始版本未获验证。</p>}
        {event.domain==="saydo"&&<p>来源观察，未经本人确认{event.body.quarantined?"；恢复后隔离，只读":""}。原来源版本与提交序号保存在所属事项的来源历史中，不恢复执行。</p>}
        {event.domain==="human"&&<p>{event.body.attention.read?"已读":"未读"}{event.body.attention.later?" · 稍后提醒":""} · 该版本原端状态 {event.body.remoteState.state==="pending"?"等待你的回应":event.body.remoteState.state==="resolved"?"原端已结束此请求":"尚未确认"}；不代表已经回答或执行完成。</p>}
        {event.domain==="case"&&<details><summary>查看这一版保留的原话与规则</summary><h3>原话</h3><p className="workspace-excerpt">{event.body.rawStatement}</p><h3>期待</h3><ul>{event.body.expectations.map((line,index)=><li key={index}>{line}</li>)}</ul><h3>硬规则</h3><ul>{event.body.hardConstraints.map((line,index)=><li key={index}>{line}</li>)}</ul>{event.body.interpretation&&<p>候选解释：{event.body.interpretation.text}（不是行动授权）</p>}<p>这一版的本地状态：{event.body.state}；外部执行仍按原端证据核对。</p></details>}
        {event.domain==="obligation"&&<details><summary>查看这一版责任来源与判断</summary><p>{event.body.source.text}</p><p>本人报告，来源未独立验证；责任方：{event.body.responsible.label}。</p><p>这一版状态：{event.body.state}</p>{event.body.resolution&&<p>本人判断：{event.body.resolution.text}</p>}</details>}
        <button type="button" onClick={()=>onOpen({domain:event.domain,id:event.objectId,caseId:event.caseId,revision:event.revision})}>{event.domain==="obligation"||event.domain==="mandate"||event.domain==="saydo"?"打开所属事项，核对当前责任与委托":`打开${names[event.domain]}，核对当前版本`}</button>
      </article>
    </li>)}</ol>
    {busy&&<p role="status">正在读取节点记录…</p>}{next&&<button type="button" disabled={busy} onClick={()=>void load(next)}>继续查阅更早记录</button>}
    <p className="workspace-coverage">这里展示已保存版本，不包含尚未接线的外部原生消息、完整执行回执或成果验收。概览与记录使用同一批数据；不会据此估算全局完成数量。</p>
  </section>;
}
