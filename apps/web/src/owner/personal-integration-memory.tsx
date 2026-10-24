import {useEffect,useRef,useState} from 'react';
import type {PersonalSpace,PersonalDataContextList,PersonalDataContextView,PersonalIntegrationDataUse,PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalExecutionSession,PersonalIntegrationDraft,PersonalIntegrationOwnerResult,PersonalIntegrationPairingStatus,PersonalMemoryOwnerRequest,PersonalMemoryOwnerResult,PersonalMemoryReceiver,PersonalMemoryKey,PersonalMemorySource,PersonalMemoryMutation,PersonalMemoryMutationResult,PersonalMemoryIntent} from '@anyvia/contracts/personal-execution';
import type {IntegrationReceipt} from '@anyvia/contracts/integration';
import type {OwnerClient} from './client.js';
import {t} from '../shared/i18n.js';
const path='/v3/owner/personal/execution',uses=['query','read','host_transfer','model_send','capture','review','apply','forget']as const;
type Retained=Exclude<PersonalDataContextView,{state:'erased'}>;
/** All identity/context choices come from original directories. A prepared
 * source is local metadata, not a dispatch or an engine-use confirmation. */
export function PersonalIntegrationMemory({client,expected,session,connection}:{client:OwnerClient;expected:PersonalWriteBoundary;session:PersonalExecutionSession;connection:PersonalIntegrationPairingStatus}){
 const [spaces,setSpaces]=useState<PersonalSpace[]>([]),[space,setSpace]=useState(''),[receivers,setReceivers]=useState<PersonalMemoryReceiver[]>([]),[keys,setKeys]=useState<PersonalMemoryKey[]>([]),[sources,setSources]=useState<PersonalMemorySource[]>([]);
 const [receiverNext,setReceiverNext]=useState<string|null>(null),[keyNext,setKeyNext]=useState<string|null>(null),[sourceNext,setSourceNext]=useState<string|null>(null),[contexts,setContexts]=useState<PersonalDataContextList|null>(null);
 const [hostContext,setHostContext]=useState(''),[modelContext,setModelContext]=useState(''),[record,setRecord]=useState(''),[use,setUse]=useState<PersonalIntegrationDataUse>('host_transfer'),[confirmed,setConfirmed]=useState(false);
 const [query,setQuery]=useState<PersonalIntegrationDraft|null>(null),[receipt,setReceipt]=useState<IntegrationReceipt|null>(null),[pending,setPending]=useState<string|null>(null),[intents,setIntents]=useState<PersonalMemoryIntent[]>([]),[intentNext,setIntentNext]=useState<string|null>(null),[intentsReady,setIntentsReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const lifetime=useRef<AbortController|null>(null),inflight=useRef(false),pendingRef=useRef<string|null>(null);
 const current=(c:AbortController)=>!c.signal.aborted&&lifetime.current===c;
 async function request(c:AbortController,action:string,fields:Record<string,unknown>={}):Promise<PersonalIntegrationOwnerResult>{return client.request(path,{method:'POST',body:JSON.stringify({action:'integration.'+action,expected,csrf:session.csrf,...fields}),signal:c.signal});}
 async function memory(c:AbortController,input:PersonalMemoryOwnerRequest){const {action,...fields}=input;return await request(c,action,fields) as PersonalMemoryOwnerResult;}
 useEffect(()=>{
  const c=new AbortController();lifetime.current=c;inflight.current=false;pendingRef.current=null;setSpaces([]);setSpace('');setReceivers([]);setKeys([]);setSources([]);setContexts(null);setQuery(null);setReceipt(null);setPending(null);setBusy(false);setError('');setMessage('');setConfirmed(false);setHostContext('');setModelContext('');setRecord('');setReceiverNext(null);setKeyNext(null);setSourceNext(null);
  setIntents([]);setIntentNext(null);setIntentsReady(false);
  const off=client.onInvalidated(()=>{c.abort();setSpaces([]);setReceivers([]);setKeys([]);setSources([]);setContexts(null);setReceipt(null);setIntents([]);setIntentNext(null);setIntentsReady(false);});
  void client.request<{spaces:PersonalSpace[]}>('/v3/owner/personal/spaces',{signal:c.signal}).then(v=>{if(current(c))setSpaces(v.spaces);},e=>{if(current(c))setError(String(e));});
  void loadIntents(c).catch(e=>{if(current(c))setError(String(e));});
  return()=>{c.abort();off();};
 },[client,expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence,session.csrf,session.strongAuthAt,connection.connectionId]);
 async function run(action:(c:AbortController)=>Promise<void>){const c=lifetime.current;if(!c||!current(c)||inflight.current)return;inflight.current=true;setBusy(true);setError('');try{await action(c);}catch(e){if(current(c))setError(String(e));}finally{if(current(c)){inflight.current=false;setBusy(false);}}}
 async function list(c:AbortController,kind:'receivers'|'keys'|'sources',after:string|null=null){
  const result=await memory(c,kind==='keys'?{action:'memory.keys.list',spaceId:space,after}:{action:kind==='receivers'?'memory.receivers.list':'memory.sources.list',connectionId:connection.connectionId,after});if(!current(c))return;
  if(result.kind==='memory_receivers'){setReceivers(old=>after?[...old,...result.items.filter(v=>!old.some(o=>o.id===v.id))]:result.items);setReceiverNext(result.next);}
  if(result.kind==='memory_keys'){setKeys(old=>after?[...old,...result.items.filter(v=>!old.some(o=>o.id===v.id))]:result.items);setKeyNext(result.next);}
  if(result.kind==='memory_sources'){setSources(old=>after?[...old,...result.items.filter(v=>!old.some(o=>o.operationId===v.operationId))]:result.items);setSourceNext(result.next);}
 }
 function retainIntent(value:PersonalMemoryIntent){setIntents(old=>[value,...old.filter(v=>v.id!==value.id)]);}
 function showResult(result:PersonalMemoryMutationResult){
  setMessage(t('owner.octodesk.memory.localOnly'));
  if(result.kind==='memory_source')setSources(old=>[result.value,...old.filter(v=>v.operationId!==result.value.operationId)]);
  if(result.kind==='memory_receiver')setReceivers(old=>[result.value,...old.filter(v=>v.id!==result.value.id)]);
  if(result.kind==='memory_key')setKeys(old=>[result.value,...old.filter(v=>v.id!==result.value.id)]);
 }
 async function loadIntents(c:AbortController,after:string|null=null){
  const page=await memory(c,{action:'memory.intents.list',connectionId:connection.connectionId,after});
  if(!current(c)||page.kind!=='memory_intents')return;
  setIntents(old=>after?[...old,...page.items.filter(v=>!old.some(o=>o.id===v.id))]:page.items);setIntentNext(page.next);setIntentsReady(true);
  const id=pendingRef.current;
  if(id)await lookupPending(c,id);
 }
 async function lookupPending(c:AbortController,id:string){
  const result=await memory(c,{action:'memory.intents.lookup',id});
  if(!current(c)||pendingRef.current!==id)return;
  if(result.kind==='memory_intent_absent'){pendingRef.current=null;setPending(null);setConfirmed(false);}
  if(result.kind==='memory_intent'){retainIntent(result.value);pendingRef.current=null;setPending(null);setConfirmed(false);if(result.value.state==='confirmed'&&result.value.result)showResult(result.value.result);}
 }
 async function change(c:AbortController,input:PersonalMemoryMutation){
  if(!intentsReady||pendingRef.current)throw Error(t('owner.octodesk.memory.unknown'));
  const id=crypto.randomUUID();pendingRef.current=id;setPending(id);setMessage('');
  let staged:PersonalMemoryOwnerResult;
  try{staged=await memory(c,{action:'memory.intents.stage',id,connectionId:connection.connectionId,input});}
  catch(error){try{await lookupPending(c,id);}catch{/* Retain the exact pending ID when the Original query is also unavailable. */}throw error;}
  if(!current(c)||staged.kind!=='memory_intent')return;retainIntent(staged.value);
  const done=staged.value.state==='staged'?await memory(c,{action:'memory.intents.execute',id,expectedRevision:staged.value.revision}):staged;
  if(!current(c)||done.kind!=='memory_intent')return;
  retainIntent(done.value);pendingRef.current=null;setPending(null);setConfirmed(false);
  if(done.value.state==='confirmed'&&done.value.result)showResult(done.value.result);
 }
 async function reconcileIntent(c:AbortController,value:PersonalMemoryIntent){
  const result=await memory(c,{action:'memory.intents.reconcile',id:value.id});
  if(current(c)&&result.kind==='memory_intent'){retainIntent(result.value);setConfirmed(false);if(result.value.state==='confirmed'&&result.value.result)showResult(result.value.result);else setMessage(t('owner.octodesk.memory.unproven'));}
 }
 async function cancelIntent(c:AbortController,value:PersonalMemoryIntent){
  const result=await memory(c,{action:'memory.intents.cancel',id:value.id,expectedRevision:value.revision});
  if(current(c)&&result.kind==='memory_intent'){retainIntent(result.value);setConfirmed(false);}
 }
 async function queryResult(c:AbortController,value:PersonalIntegrationDraft){const r=await request(c,'operation.result',{connectionId:value.connectionId,operationId:value.operationId});if(current(c)&&r.kind==='operation_result')setReceipt(r.receipt);}
 async function queryReceivers(c:AbortController,cursor:string|null=null){
  const scope=connection.file?.proposal.body;
  if(connection.originalGrantState!=='active'||!scope?.operations.includes('memory.resolveRecipients'))throw Error(t('owner.execution.changed'));
  const value:PersonalIntegrationDraft={operationId:crypto.randomUUID(),connectionId:connection.connectionId,workspaceId:connection.workspaceId,operation:'memory.resolveRecipients',objectId:null,expectedRevision:null,payload:{use,cursor,limit:20},deadline:Math.min(Date.now()+60000,connection.grantExpiresAt)};
  setQuery(value);setReceipt(null);await request(c,'command.submit',{draft:value});if(current(c))await queryResult(c,value);
 }
 async function loadContexts(c:AbortController,cursor?:string){const page=await client.request<PersonalDataContextList>('/v3/owner/personal/data-context-list?'+new URLSearchParams({spaceId:space,limit:'20',...(cursor?{cursor}:{})}),{signal:c.signal});if(current(c))setContexts(old=>cursor&&old?{...page,contexts:[...old.contexts,...page.contexts]}:page);}
 function contextOptions(kind:'host_transfer'|'model_send'){return(contexts?.contexts??[]).filter((v):v is Retained=>v.state==='retained'&&v.scope.integrationUse===kind&&v.receipt.expiresAt>Date.now()&&receivers.some(r=>r.state==='active'&&r.id===v.scope.recipient.id));}
 const host=contextOptions('host_transfer').find(v=>v.id===hostContext),model=contextOptions('model_send').find(v=>v.id===modelContext),recordIds=host&&model?Object.keys(host.scope.recordRevisions).filter(id=>model.scope.recordRevisions[id]===host.scope.recordRevisions[id]):[];
 const canMutate=intentsReady&&!busy&&!pending&&confirmed,queryDone=!query||receipt?.deliveryState==='rejected'||receipt?.executionState==='succeeded'||receipt?.executionState==='failed'||receipt?.executionState==='cancelled';
 const found=receipt?.deliveryState==='accepted'&&receipt.executionState==='succeeded'&&receipt.result?.kind==='memory_recipients'?receipt.result:null;
 function approve(c:AbortController,r:PersonalMemoryReceiver['receiver']){if(!query)throw Error(t('owner.execution.changed'));return change(c,{action:'memory.receivers.approve',connectionId:connection.connectionId,operationId:query.operationId,registeredRecipientId:r.registeredRecipientId,expectedRevision:receivers.find(v=>v.receiver.registeredRecipientId===r.registeredRecipientId)?.revision??0});}
 function download(k:PersonalMemoryKey){const url=URL.createObjectURL(new Blob([JSON.stringify(k,null,2)+'\n'],{type:'application/json'})),a=document.createElement('a');try{a.href=url;a.download='anyvia-source-public-'+k.id+'.json';a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),0);}}
 return <section aria-label={t('owner.octodesk.memory.title')}><h4>{t('owner.octodesk.memory.title')}</h4><p>{t('owner.octodesk.memory.help')}</p>{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  <label>{t('owner.octodesk.memory.space')}<select aria-label={t('owner.octodesk.memory.space')} disabled={busy||!!pending} value={space} onChange={e=>{setSpace(e.target.value);setContexts(null);setKeys([]);setKeyNext(null);setHostContext('');setModelContext('');setRecord('');setConfirmed(false);}}><option value="">{t('owner.octodesk.memory.choose')}</option>{spaces.map(s=><option key={s.id} value={s.id}>{s.name} · {s.id}</option>)}</select></label>
  <label><input type="checkbox" disabled={busy||!!pending} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{t('owner.octodesk.memory.confirm')}</label>
  <button disabled={busy} onClick={()=>void run(c=>list(c,'receivers'))}>{t('owner.octodesk.memory.receivers')}</button>
  <ul>{receivers.map(r=><li key={r.id}><code>{r.id}</code> · {r.receiver.registeredRecipientId} · {r.state} · {t('owner.octodesk.memory.stops')} {r.pendingStops}<button disabled={!canMutate||r.state==='revoked'} onClick={()=>void run(c=>change(c,{action:'memory.receivers.revoke',id:r.id,expectedRevision:r.revision,operationId:crypto.randomUUID()}))}>{t('owner.octodesk.memory.revokeReceiver')}</button></li>)}</ul>{receiverNext&&<button disabled={busy} onClick={()=>void run(c=>list(c,'receivers',receiverNext))}>{t('owner.octodesk.more')}</button>}
  <label>{t('owner.octodesk.memory.use')}<select aria-label={t('owner.octodesk.memory.use')} value={use} disabled={busy||!queryDone} onChange={e=>{setUse(e.target.value as PersonalIntegrationDataUse);setConfirmed(false);}}>{uses.map(u=><option key={u} value={u}>{t(`owner.octodesk.memory.use.${u}`)}</option>)}</select></label>
  <button disabled={busy||!queryDone||!connection.file?.proposal.body.operations.includes('memory.resolveRecipients')||connection.originalGrantState!=='active'} onClick={()=>void run(c=>queryReceivers(c))}>{t('owner.octodesk.memory.query')}</button>
  {query&&<div><code>{query.operationId}</code><button disabled={busy} onClick={()=>void run(c=>queryResult(c,query))}>{t('owner.octodesk.query.refresh')}</button><p>{receipt?receipt.deliveryState+' / '+(receipt.executionState??t('owner.octodesk.query.noExecution')):t('owner.octodesk.query.unknown')}</p></div>}
  {found&&<><ul>{found.receivers.map(r=><li key={r.registeredRecipientId}><code>{r.registeredRecipientId}</code> · {r.binding.kind} · {r.uses.join(', ')}<button disabled={!canMutate} onClick={()=>void run(c=>approve(c,r))}>{t('owner.octodesk.memory.approve')}</button></li>)}</ul>{found.cursor&&<button disabled={busy||!queryDone} onClick={()=>void run(c=>queryReceivers(c,found.cursor))}>{t('owner.octodesk.more')}</button>}</>}
  <button disabled={busy||!space} onClick={()=>void run(c=>list(c,'keys'))}>{t('owner.octodesk.memory.keys')}</button><button disabled={!canMutate||!space} onClick={()=>void run(c=>change(c,{action:'memory.keys.create',spaceId:space,operationId:crypto.randomUUID(),notAfter:Date.now()+86400000}))}>{t('owner.octodesk.memory.createKey')}</button>
  <ul>{keys.map(k=><li key={k.id}><code>{k.key.fingerprint}</code> · {k.state} · {new Date(k.key.notAfter).toLocaleString()}<button onClick={()=>download(k)}>{t('owner.octodesk.memory.exportKey')}</button><button disabled={!canMutate||k.state==='revoked'} onClick={()=>void run(c=>change(c,{action:'memory.keys.revoke',id:k.id,expectedRevision:k.revision}))}>{t('owner.octodesk.memory.revokeKey')}</button></li>)}</ul>{keyNext&&<button disabled={busy} onClick={()=>void run(c=>list(c,'keys',keyNext))}>{t('owner.octodesk.more')}</button>}
  <p>{t('owner.octodesk.memory.contextHelp')}</p><button disabled={busy||!space} onClick={()=>void run(c=>loadContexts(c))}>{t('owner.octodesk.memory.contexts')}</button>{contexts?.nextCursor&&<button disabled={busy} onClick={()=>void run(c=>loadContexts(c,contexts.nextCursor!))}>{t('owner.octodesk.more')}</button>}
  <label>{t('owner.octodesk.memory.hostContext')}<select aria-label={t('owner.octodesk.memory.hostContext')} disabled={busy||!!pending} value={hostContext} onChange={e=>{setHostContext(e.target.value);setRecord('');setConfirmed(false);}}><option value="">{t('owner.octodesk.memory.choose')}</option>{contextOptions('host_transfer').map(v=><option key={v.id} value={v.id}>{v.id} · {v.scope.processingPurpose}</option>)}</select></label>
  <label>{t('owner.octodesk.memory.modelContext')}<select aria-label={t('owner.octodesk.memory.modelContext')} disabled={busy||!!pending} value={modelContext} onChange={e=>{setModelContext(e.target.value);setRecord('');setConfirmed(false);}}><option value="">{t('owner.octodesk.memory.choose')}</option>{contextOptions('model_send').map(v=><option key={v.id} value={v.id}>{v.id} · {v.scope.processingPurpose}</option>)}</select></label>
  <label>{t('owner.octodesk.memory.record')}<select aria-label={t('owner.octodesk.memory.record')} disabled={busy||!!pending} value={record} onChange={e=>{setRecord(e.target.value);setConfirmed(false);}}><option value="">{t('owner.octodesk.memory.choose')}</option>{recordIds.map(id=><option key={id} value={id}>{id} · {host?.scope.recordRevisions[id]}</option>)}</select></label>
  <button disabled={!canMutate||!host||!model||!recordIds.includes(record)} onClick={()=>void run(c=>change(c,{action:'memory.sources.prepare',input:{operationId:crypto.randomUUID(),spaceId:space,hostPrincipalId:host!.scope.recipient.id,modelPrincipalId:model!.scope.recipient.id,entries:[{recordId:record,hostContextId:host!.id,modelContextId:model!.id}]}}))}>{t('owner.octodesk.memory.prepare')}</button>
  <button disabled={busy} onClick={()=>void run(c=>list(c,'sources'))}>{t('owner.octodesk.memory.sources')}</button><ul>{sources.map(s=><li key={s.operationId}><code>{s.operationId}</code> · {s.packetId} · v{s.sourceMappingRevision} · {t('owner.octodesk.memory.localOnly')}</li>)}</ul>{sourceNext&&<button disabled={busy} onClick={()=>void run(c=>list(c,'sources',sourceNext))}>{t('owner.octodesk.more')}</button>}
  <button disabled={busy} onClick={()=>void run(c=>loadIntents(c))}>{t('owner.octodesk.memory.intents')}</button>
  <p>{t('owner.octodesk.memory.intentHelp')}</p><ul>{intents.map(v=><li key={v.id}><code>{v.id}</code> · {v.action} · {v.operationId} · {t(`owner.octodesk.memory.intent.${v.state}`)}<code>{v.inputDigest}</code>{v.state==='unknown'&&<button disabled={busy} onClick={()=>void run(c=>reconcileIntent(c,v))}>{t('owner.octodesk.memory.reconcileIntent')}</button>}{v.state==='staged'&&<button disabled={busy||!confirmed} onClick={()=>void run(c=>cancelIntent(c,v))}>{t('owner.octodesk.memory.cancelIntent')}</button>}</li>)}</ul>
  {intentNext&&<button disabled={busy} onClick={()=>void run(c=>loadIntents(c,intentNext))}>{t('owner.octodesk.more')}</button>}
  {pending&&<div role="alert"><p>{t('owner.octodesk.memory.unknown')}</p><code>{pending}</code><p>{t('owner.octodesk.memory.reconcile')}</p></div>}

 </section>;
}

