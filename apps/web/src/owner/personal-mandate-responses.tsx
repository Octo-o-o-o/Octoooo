import {useEffect,useRef,useState} from 'react';
import type {PersonalCase,PersonalHumanRequest,PersonalHumanRequestList,PersonalMandate,PersonalMandateAction,PersonalMandateProposal} from '@anyvia/contracts/types';
type Request=<T>(path:string,body?:unknown)=>Promise<T>;
type Compilation={id:string;spaceId:string;caseId:string;expiresAt:number;action:PersonalMandateAction};
type Receipt={id:string;actor:'representative';dispatch:{state:string;revision:number}|null;source:PersonalHumanRequest;executionOutcome:'not_inferred'};
type Question={id:string;header:string;question:string;isSecret?:boolean;isOther?:boolean;options?:Array<{label:string;description:string}>|null};
const decisions={decline:'拒绝这次请求',cancel:'拒绝并取消当前轮次',accept:'仅允许这次确切效果'} as const;
/** Authoring the exact owner scope precedes the shared operation-bound activation ceremony. */
export function PersonalMandateResponseTools({caseItem,selected,request,run,disabled,onCreated}:{caseItem:PersonalCase;selected:PersonalMandate|null;request:Request;run(work:()=>Promise<void>,mutation?:boolean):Promise<void>;disabled:boolean;onCreated(value:PersonalMandate):Promise<void>}){
 const [sources,setSources]=useState<PersonalHumanRequest[]>([]),[next,setNext]=useState<string|null>(null),[chosen,setChosen]=useState(''),[answers,setAnswers]=useState<Record<string,string>>({}),[decision,setDecision]=useState<keyof typeof decisions>('decline'),[receipt,setReceipt]=useState<Receipt|null>(null),[attempt,setAttempt]=useState('');
 const alive=useRef(true),draftIdentity=useRef<{key:string;clientId:string;mandateId:string;expiresAt:number}|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;draftIdentity.current=null;};},[]);
 useEffect(()=>{setReceipt(null);setAttempt('');},[selected?.id,selected?.revision]);
 const query=(value:Record<string,string>)=>new URLSearchParams({spaceId:caseItem.spaceId,...value}).toString(),source=sources.find(s=>s.id===chosen),codex=source&&(!source.native.ref.protocol||source.native.ref.protocol==='codex-app-server'),questions=codex&&source.native.method==='item/tool/requestUserInput'?source.native.params.questions as Question[]:null;
 const supported=!!codex&&(questions?questions.every(q=>!q.isSecret):['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(source!.native.method)&&source!.native.contextComplete),current=source?.remoteState.state==='pending'&&source.native.state==='pending'&&source.expiresAt>Date.now();
 async function load(cursor?:string){const value=await request<PersonalHumanRequestList>('human-requests?'+query({caseId:caseItem.id,...(cursor?{cursor}:{})}));if(alive.current){setSources(old=>cursor?[...old,...value.requests]:value.requests);setNext(value.nextCursor);if(!cursor){setChosen('');setAnswers({});draftIdentity.current=null;}}}
 async function create(){
  if(!source||!supported||!current)return;
  const kind=questions?'answer_confirmed':'choose_within_mandate',response=questions?{answers:Object.fromEntries(questions.map(q=>[q.id,{answers:[answers[q.id]??'']}]))}:undefined,key=JSON.stringify([source.id,source.revision,caseItem.revision,kind,response??null,decision]);
  let identity=draftIdentity.current;if(!identity||identity.key!==key){identity={key,clientId:crypto.randomUUID(),mandateId:crypto.randomUUID(),expiresAt:Math.min(source.expiresAt,Date.now()+5*60000)};draftIdentity.current=identity;}
  const compiled=await request<Compilation>('mandate-response-compile',{clientId:identity.clientId,spaceId:caseItem.spaceId,caseId:caseItem.id,caseRevision:caseItem.revision,requestId:source.id,requestRevision:source.revision,kind,...(questions?{response}:{preferredDecisions:[decision]}),expiresAt:identity.expiresAt});
  const input:PersonalMandateProposal={clientId:identity.mandateId,spaceId:caseItem.spaceId,caseId:caseItem.id,caseRevision:caseItem.revision,rawStatement:questions?'代表我按本次确认的确切答案回应这一个问题':'代表我按本次指定选项处理这一个确切原生效果',interpretation:null,trigger:'本人核对实际效果并加强认证激活后，手动提交一次',actions:[compiled.action],processorReadGrantIds:[],recipientDisclosureGrantIds:[],maxActions:1,maxFollowups:0,maxCostMicros:0,maxWorkUnits:1,deadline:compiled.expiresAt,cooldownMs:0};
  const value=await request<PersonalMandate>('mandates',{input});if(alive.current)await onCreated(value);
 }
 const actions=selected?.proposal.actions.filter(a=>['answer_confirmed','choose_within_mandate'].includes(a.kind))??[];
 async function refresh(id:string){const value=await request<Receipt>('mandate-response?'+query({id}));if(alive.current)setReceipt(value);}
 async function submit(action:PersonalMandateAction){if(!selected)return;setAttempt(action.compiledActionRef);await request('mandate-response',{spaceId:caseItem.spaceId,compilerRef:action.compiledActionRef,mandateId:selected.id,mandateRevision:selected.revision,actionId:action.id});await refresh(action.compiledActionRef);}
 return <section aria-label="有限代表回应"><h3>准备一次有限代表回应</h3><p>仅处理此事项当前已绑定的原生请求。完整问题、实际命令或文件变更以及确切回应会一起冻结，沿下方同一流程核对并认证激活。不会读取你的其他资料，也不会推断长期偏好。</p>
 <fieldset disabled={disabled}><legend>原始请求与本人指定范围</legend><button type="button" onClick={()=>void run(()=>load())}>读取当前原生请求</button><label>本事项原生请求<select value={chosen} onChange={e=>{setChosen(e.target.value);setAnswers({});draftIdentity.current=null;}}><option value="">请选择</option>{sources.map((s,i)=><option key={s.id} value={s.id}>请求 {i+1} · {s.native.method} · v{s.revision} · {s.remoteState.state}</option>)}</select></label>{next&&<button type="button" onClick={()=>void run(()=>load(next))}>更多原生请求</button>}
 {source&&<><details open><summary>原始问题及实际效果</summary><pre>{JSON.stringify({method:source.native.method,params:source.native.params,item:source.native.item},null,2)}</pre></details>{!supported&&<p>此请求尚无可解释的代表效果，或涉及秘密，请在待回应页面由本人处理。</p>}{!current&&<p>此请求已变化或过期。请重新读取；旧候选不会继续发送。</p>}
 {supported&&questions?.map(q=><label key={q.id}>{q.header} · {q.question}{q.options?.length&&!q.isOther?<select value={answers[q.id]??''} onChange={e=>setAnswers(a=>({...a,[q.id]:e.target.value}))}><option value="">选择确切答案</option>{q.options.map(o=><option key={o.label} value={o.label}>{o.label} · {o.description}</option>)}</select>:<textarea maxLength={2048} value={answers[q.id]??''} onChange={e=>setAnswers(a=>({...a,[q.id]:e.target.value}))}/>}</label>)}
 {supported&&!questions&&<label>只允许本次确切效果下的选项<select value={decision} onChange={e=>setDecision(e.target.value as keyof typeof decisions)}>{Object.entries(decisions).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}
 <button type="button" disabled={!supported||!current||!!questions?.some(q=>!answers[q.id]?.trim())} onClick={()=>void run(create,true)}>保存有限代表草案</button></>}
 </fieldset><p>草案最多有效五分钟，动作和工作量各一次。草案与已读都不表示批准。实际效果变化必须重新核对。</p>
 {selected?.state==='active'&&actions.map(action=><button key={action.id} disabled={disabled||receipt?.dispatch!==null&&receipt!==null} onClick={()=>void run(()=>submit(action),true)}>提交这次已激活的代表回应</button>)}
 {attempt&&<button disabled={disabled} onClick={()=>void run(()=>refresh(attempt))}>刷新代表回应与来源状态</button>}
 {receipt&&<section aria-label="代表回应回执"><h4>代表回应记录</h4><p>操作身份：代表 · 本地派发：{receipt.dispatch?.state??'尚未派发'} · 原生来源：{receipt.source.remoteState.state}</p><p>来源报告结果：{receipt.source.remoteState.result}。传输完成不等于源端消费，来源状态不等于事项验收；未知结果不会自动重发。</p></section>}
 </section>;
}
