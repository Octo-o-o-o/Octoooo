import {useEffect,useRef,useState} from "react";
import type {PersonalCase,PersonalHumanSources,PersonalMandate,PersonalMandateProposal,PersonalNativeStatusCompilation,PersonalNativeStatusResult} from "@anyvia/contracts/types";
type Request=<T>(path:string,body?:unknown)=>Promise<T>;
export function PersonalNativeStatusTools({caseItem,selected,request,run,disabled,onCreated}:{caseItem:PersonalCase;selected:PersonalMandate|null;request:Request;run(work:()=>Promise<void>,mutation?:boolean):Promise<void>;disabled:boolean;onCreated(value:PersonalMandate):Promise<void>}){
 const [sources,setSources]=useState<Array<{id:string;label:string;active:boolean}>>([]),[next,setNext]=useState<string|null>(null),[source,setSource]=useState(""),[loaded,setLoaded]=useState(false),[receipt,setReceipt]=useState<PersonalNativeStatusResult|null>(null),[attempt,setAttempt]=useState("");
 const draftIdentity=useRef<{source:string;caseRevision:number;clientId:string;mandateId:string;expiresAt:number}|null>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;draftIdentity.current=null;};},[]);
 useEffect(()=>{setReceipt(null);setAttempt("");},[selected?.id,selected?.revision]);
 const query=(value:Record<string,string>)=>new URLSearchParams({spaceId:caseItem.spaceId,...value}).toString();
 async function load(cursor?:string){
  const value=await request<PersonalHumanSources>("human-sources?"+query({caseId:caseItem.id,...(cursor?{bindingsCursor:cursor}:{})}));
  if(!alive.current)return;
  const rows=value.bindings.map((b,index)=>{
   const supported=b.protocol===undefined||b.protocol==="codex-app-server";
   const target=value.targets.find(t=>{
    if(t.projectId!==b.projectId)return false;
    if("nativeSessionId" in b)return "nativeSessionId" in t&&t.protocol===b.protocol&&t.nativeSessionId===b.nativeSessionId;
    if ("nativeSessionKey" in b) return "nativeSessionKey" in t && t.protocol===b.protocol && t.nativeSessionKey===b.nativeSessionKey;
    return "threadId" in t&&t.threadId===b.threadId;
   });
   const provider=b.protocol==="claude-agent-sdk"?"Claude":b.protocol==="opencode-server"?"OpenCode":b.protocol==="openclaw-gateway"?"OpenClaw":"ACP";
   return{id:b.id,active:b.active&&supported,label:!supported?`${provider} 会话（此协议暂不支持状态查询）`:target?`${target.projectName} · ${target.title}`:`事项的受管会话 ${index+1}（完整目标会在核对时显示）`};
  });
  setSources(old=>cursor?[...old,...rows]:rows);setNext(value.bindingsNextCursor);setLoaded(true);
 }
 async function create(){if(!source)return;let identity=draftIdentity.current;if(!identity||identity.source!==source||identity.caseRevision!==caseItem.revision){identity={source,caseRevision:caseItem.revision,clientId:crypto.randomUUID(),mandateId:crypto.randomUUID(),expiresAt:Date.now()+15*60000};draftIdentity.current=identity;}
  const compiled=await request<PersonalNativeStatusCompilation>("native-status-compile",{clientId:identity.clientId,spaceId:caseItem.spaceId,caseId:caseItem.id,caseRevision:identity.caseRevision,registrationId:source,expiresAt:identity.expiresAt});
  const input:PersonalMandateProposal={clientId:identity.mandateId,spaceId:caseItem.spaceId,caseId:caseItem.id,caseRevision:identity.caseRevision,rawStatement:"查询这一个受管工作会话的当前状态一次",interpretation:null,trigger:"本人核对并激活后，手动提交这一固定查询",actions:[compiled.action],processorReadGrantIds:[],recipientDisclosureGrantIds:[],maxActions:1,maxFollowups:0,maxCostMicros:0,maxWorkUnits:1,deadline:compiled.expiresAt,cooldownMs:0};
  const value=await request<PersonalMandate>("mandates",{input});if(alive.current)await onCreated(value);
 }
 const actions=selected?.proposal.actions.filter(a=>a.kind==="query_status")??[];
 async function refresh(id:string){const value=await request<PersonalNativeStatusResult>("native-status?"+query({id}));if(alive.current)setReceipt(value);}
 async function submit(action:typeof actions[number]){if(!selected)return;setAttempt(action.compiledActionRef);await request("native-status",{spaceId:caseItem.spaceId,compilerRef:action.compiledActionRef,mandateId:selected.id,mandateRevision:selected.revision,actionId:action.id});await refresh(action.compiledActionRef);}
 return <section aria-label="受管会话状态查询"><h3>查询已连接工作会话的状态</h3><p>仅查询此事项已经绑定的受管会话。先保存候选，再沿下方现有流程核对并认证激活；不会启动或恢复会话，也不回答原生批准问题。</p><p>名称由本节点登记者提供，不证明工作方的官方身份或账号权限。</p><fieldset disabled={disabled}><legend>准备一次固定查询</legend><button type="button" onClick={()=>void run(()=>load())}>读取本事项已连接会话</button><label>选择本事项受管会话<select value={source} onChange={e=>{setSource(e.target.value);draftIdentity.current=null;}}><option value="">请选择</option>{sources.map(s=><option key={s.id} value={s.id} disabled={!s.active}>{s.label}{s.active?"":" · 当前已断开"}</option>)}</select></label>{next&&<button type="button" onClick={()=>void run(()=>load(next))}>更多已绑定会话</button>}{loaded&&!sources.some(s=>s.active)&&<p>此事项没有当前连接。请先在待回应页面显式绑定已登记的受管会话。</p>}<button type="button" disabled={!source||!sources.some(s=>s.id===source&&s.active)} onClick={()=>void run(create,true)}>保存一次状态查询草案</button><p>候选有效十五分钟；只含一次读取和一个工作量，不向模型发送个人资料，不产生新的推理请求。</p></fieldset>
 {selected?.state==="active"&&actions.map(a=><button key={a.id} disabled={disabled||receipt!==null} onClick={()=>void run(()=>submit(a),true)}>提交这次已授权状态查询</button>)}{attempt&&<button disabled={disabled} onClick={()=>void run(()=>refresh(attempt))}>刷新这次查询回执</button>}
 {receipt&&<section aria-label="原生状态查询回执"><h4>这次查询的来源回执</h4><p>本地派发：{receipt.dispatch.state} · v{receipt.dispatch.revision}</p>{receipt.receipt?<><p>来源报告的会话状态：{({idle:"空闲",active:"运行中",notLoaded:"未载入",systemError:"来源系统错误"} as const)[receipt.receipt.status]}</p><p>观察时间：{new Date(receipt.receipt.observedAt).toLocaleString()}；原生操作：{receipt.receipt.operation}</p><details><summary>查看确切来源</summary><p>本地绑定 {receipt.receipt.sourceRegistrationId} · 实例代次 {receipt.receipt.instanceEpoch} · 会话 {receipt.receipt.threadId}</p></details></>:<p>尚无有效来源回执。未知结果仍保留预算，不会自动重发。</p>}{receipt.receipt&&["unknown","admitted"].includes(receipt.dispatch.state)&&<button disabled={disabled} onClick={()=>void run(async()=>{await request("native-status-reconcile",{spaceId:caseItem.spaceId,id:receipt.id});await refresh(receipt.id);},true)}>按已保存来源回执核对额度</button>}<p>线程状态不是事项成果验收，也不表示其他原生动作执行成功。</p></section>}
 </section>;
}
