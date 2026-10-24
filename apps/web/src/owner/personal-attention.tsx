import {PersonalAttentionReview} from './personal-attention-review.js';
import {useEffect,useId,useRef,useState} from 'react';
import type {PersonalAttentionItem,PersonalAttentionList,PersonalAttentionPolicy,PersonalAttentionReason,PersonalAttentionRule,PersonalVaultStatus} from '@anyvia/contracts/types';
import type {OwnerClient} from './client.js';
import {usePersonalWorkspace,workspaceLifetime} from './personal-workspace.js';
const reasons:Record<PersonalAttentionReason,string>={eligible:'已准入应用内提醒',disabled:'提醒权限已关闭',quiet:'在静默期内',already_read:'已读，原事项仍保留',later:'已选稍后，未延长业务期限',expired:'原请求已过期',resolved:'来源已解决',budget:'当前小时提醒预算不足',clock_uncertain:'时钟回拨，暂停新增提醒',quarantined:'恢复隔离，旧提醒未恢复权限'};
const clock=(minute:number)=>String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
const minute=(text:string)=>{const [h,m]=text.split(':').map(Number);return h!*60+m!;};
export function PersonalAttentionPage({client,onOpen,onPending}:{client:OwnerClient;onOpen(item:PersonalAttentionItem):void;onPending():void}){
 const workspace=usePersonalWorkspace(),s=workspace?.status;
 if(!s||s.state!=='unlocked'||!workspace?.spaceId)return <section><h1>提醒与安静时间</h1><p>请先解锁并选择当前空间。</p><button onClick={onPending}>待回应始终可查看</button></section>;
 return <AttentionScope key={workspaceLifetime(s)+workspace.spaceId} client={client} spaceId={workspace.spaceId} status={s} invalidate={workspace.invalidate} onOpen={onOpen} onPending={onPending}/>;
}
function AttentionScope({client,spaceId,status,invalidate,onOpen,onPending}:{client:OwnerClient;spaceId:string;status:PersonalVaultStatus;invalidate():void;onOpen(item:PersonalAttentionItem):void;onPending():void}){
 const id=useId(),lifetime=workspaceLifetime(status),controller=useRef(new AbortController()),pageCursor=useRef<string|undefined>(undefined),live=useRef(false),running=useRef(false);
 const [policy,setPolicy]=useState<PersonalAttentionPolicy|null>(null),[draft,setDraft]=useState<PersonalAttentionRule|null>(null),[page,setPage]=useState<PersonalAttentionList|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[dirty,setDirty]=useState(false),[conflict,setConflict]=useState(false);
 const expected={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
 const api='/v3/owner/personal/',query='spaceId='+encodeURIComponent(spaceId);
 const current=(signal:AbortSignal)=>live.current&&!signal.aborted&&controller.current.signal===signal;
 async function verify(signal:AbortSignal){const next=await client.request<PersonalVaultStatus>(api+'vault',{signal});if(!current(signal))throw new Error('页面已切换');if(workspaceLifetime(next)!==lifetime){invalidate();throw new Error('节点、空间或解锁代次已变化，旧页面已清除');}}
 async function load(cursor?:string,reset=false){if(running.current)return;running.current=true;const signal=controller.current.signal;setBusy(true);try{await verify(signal);const [p,items]=await Promise.all([client.request<PersonalAttentionPolicy>(api+'attention-policy?'+query,{signal}),client.request<PersonalAttentionList>(api+'attention-inbox?'+query+(cursor?'&cursor='+encodeURIComponent(cursor):''),{signal})]);await verify(signal);if(current(signal)){setPage(items);pageCursor.current=cursor;if(dirty&&!reset&&policy?.revision!==p.revision){setConflict(true);setNotice("其他设备已修改提醒规则，请重新核对后保存。");}if(reset||!dirty){setPolicy(p);setDraft(p.rule);setDirty(false);setConflict(false);}setError('');}}catch(cause){if(current(signal))setError(String(cause));}finally{if(current(signal)){running.current=false;setBusy(false);}}}
 async function refreshInbox(){if(running.current||!live.current||pageCursor.current!==undefined)return;running.current=true;const signal=controller.current.signal;try{await verify(signal);const next=await client.request<PersonalAttentionList>(api+'attention-inbox?'+query,{signal});await verify(signal);if(current(signal)){setPage(next);setError('');}}catch(cause){if(current(signal))setError(String(cause));}finally{if(current(signal))running.current=false;}}
 useEffect(()=>{live.current=true;running.current=false;controller.current=new AbortController();void load(undefined,true);const timer=setInterval(()=>{if(!document.hidden)void refreshInbox();},8000);return()=>{live.current=false;controller.current.abort();clearInterval(timer);};},[client,spaceId,lifetime]);
 function change(rule:PersonalAttentionRule){setDraft(rule);setDirty(true);setNotice('');}
 async function save(disable=false){if(running.current||!policy||!draft||conflict)return;running.current=true;const signal=controller.current.signal;setBusy(true);setError('');try{await verify(signal);const result=await client.request<PersonalAttentionPolicy>(api+'attention-policy',{method:'POST',signal,body:JSON.stringify({spaceId,revision:policy.revision,rule:disable?{...draft,enabled:false}:draft,expected})});await verify(signal);if(current(signal)){setPolicy(result);setDraft(result.rule);setDirty(false);setNotice(disable?'已关闭此空间提醒；未取消原请求、代表权限或外部执行。':'已保存提醒规则；已单独授权的设备通知也遵守此规则，不包含自动批准。');}}catch(cause){if(current(signal)){setError(String(cause));setConflict(true);setNotice('提交结果未确认。请重新读取当前规则并核对后再次保存，旧草稿不会自动覆盖其他设备改动。');}}finally{if(current(signal)){running.current=false;setBusy(false);}}}
 const groups=new Map<string,PersonalAttentionItem[]>();for(const item of page?.items??[]){const window=(policy?.rule.mergeMinutes??0)*60000,key=window&&item.admittedAt!==null?item.caseId+':'+Math.floor(item.admittedAt/window):item.id;const list=groups.get(key)??[];list.push(item);groups.set(key,list);}
 return <section style={{maxWidth:'var(--content-width)',overflowWrap:'anywhere'}}><h1>提醒与安静时间</h1><p>此空间的应用内提醒需要单独开启。关闭或静默不会清除问题、责任，也不会替你回应。单独授权的设备仅接收通用更新通知，不含个人资料；点击后重新核对当前来源。</p><p>节点：{status.nodeId} · {client.base} · 空间：{spaceId}</p><button onClick={onPending}>打开待回应（不受提醒开关影响）</button>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {draft&&policy&&<form onSubmit={event=>{event.preventDefault();void save();}}><fieldset disabled={busy||conflict}><legend>独立提醒权限</legend>
   <label><input type="checkbox" checked={draft.enabled} onChange={e=>change({...draft,enabled:e.target.checked})}/>允许此空间在应用内显示提醒</label>
   <p><label htmlFor={id+'zone'}>提醒时区</label><input id={id+'zone'} value={draft.timeZone} required maxLength={100} onChange={e=>change({...draft,timeZone:e.target.value})}/></p>
   <label><input type="checkbox" checked={draft.quiet!==null} onChange={e=>change({...draft,quiet:e.target.checked?{days:[0,1,2,3,4,5,6],startMinute:1320,endMinute:480}:null})}/>启用静默时间</label>
   {draft.quiet&&<><p>跨午夜时，星期表示静默开始的那一天；夏令时重复小时均遵守静默。</p><div>{['日','一','二','三','四','五','六'].map((day,index)=><label key={day}><input type="checkbox" checked={draft.quiet!.days.includes(index)} onChange={e=>change({...draft,quiet:{...draft.quiet!,days:e.target.checked?[...draft.quiet!.days,index].sort():draft.quiet!.days.filter(x=>x!==index)}})}/>周{day}</label>)}</div><p><label htmlFor={id+'start'}>静默开始</label><input id={id+'start'} type="time" required value={clock(draft.quiet.startMinute)} onChange={e=>change({...draft,quiet:{...draft.quiet!,startMinute:minute(e.target.value)}})}/><label htmlFor={id+'end'}>静默结束</label><input id={id+'end'} type="time" required value={clock(draft.quiet.endMinute)} onChange={e=>change({...draft,quiet:{...draft.quiet!,endMinute:minute(e.target.value)}})}/></p></>}
   <label><input type="checkbox" checked={draft.urgentDeadline!==null} onChange={e=>change({...draft,urgentDeadline:e.target.checked?{withinMinutes:5}:null})}/>明确允许临近期限的提醒打破静默</label>
   {draft.urgentDeadline&&<p><label htmlFor={id+'urgent'}>距离期限的分钟数</label><input id={id+'urgent'} type="number" min={1} max={1440} required value={draft.urgentDeadline.withinMinutes} onChange={e=>change({...draft,urgentDeadline:{withinMinutes:Number(e.target.value)}})}/></p>}
   <p>紧急例外仍受开关与每小时预算约束。未答复不会批准请求，也不会延长期限。</p>
   <p><label htmlFor={id+'budget'}>每滚动小时最多准入提醒数</label><input id={id+'budget'} type="number" min={0} max={60} required value={draft.maxPerHour} onChange={e=>change({...draft,maxPerHour:Number(e.target.value)})}/></p>
   <p><label htmlFor={id+'merge'}>同事项在多少分钟内合并展示</label><input id={id+'merge'} type="number" min={0} max={60} required value={draft.mergeMinutes} onChange={e=>change({...draft,mergeMinutes:Number(e.target.value)})}/>（0 表示逐项；每项仍独立占用预算及处理。）</p>
   <button type="submit" disabled={!dirty}>保存提醒规则</button><button type="button" onClick={()=>void save(true)}>只关闭提醒</button>
  </fieldset></form>}
  {dirty&&<p>尚未保存。离开、切换空间、锁定或隐藏页面时草稿会清除。</p>}
  <button disabled={busy} onClick={()=>void load(undefined,true)}>{conflict?'放弃旧草稿并重新核对':'重新读取规则与第一页'}</button>
  <PersonalAttentionReview client={client} spaceId={spaceId} verify={verify} current={current} signal={controller.current.signal} onOpen={onOpen}/>
  <h2>应用内提醒记录</h2><p>“已准入”只表示此页面可以呈现，不表示系统通知送达、本人已读或外部执行完成。打开原始事项后逐项处理。</p>
  {page?.workerError&&<p role="alert">{page.workerError}</p>}{page?.items.length===0&&<p>此页没有提醒记录；请仍查看待回应和我的事项。</p>}
  {[...groups.entries()].map(([key,items])=><article key={key}>{items.length>1&&<h3>同事项合并展示 · {items.length} 项</h3>}{items.map(item=><div key={item.id}><h3>{item.sourceKind==='human'?'原生待本人回应':'未结责任提醒'}</h3><p>{reasons[item.reason]}{item.urgent?' · 符合本人设置的临期例外':''}</p><p>来源版本 {item.sourceRevision} · {item.deadline===null?'未设置期限':new Date(item.deadline).toLocaleString()}</p><button onClick={()=>onOpen(item)}>打开原始问题与完整上下文</button></div>)}</article>)}
  {page?.nextCursor&&<button disabled={busy} onClick={()=>void load(page.nextCursor!)}>下一页提醒</button>}
 </section>;
}
