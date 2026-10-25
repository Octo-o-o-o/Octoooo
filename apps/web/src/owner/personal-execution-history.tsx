import {useEffect,useRef,useState} from 'react';
import type {PersonalExecutionSession,PersonalIntegrationOperationRecord,PersonalIntegrationOwnerResult} from '@anyvia/contracts/personal-execution';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {OwnerClient} from './client.js';
import {t} from '../shared/i18n.js';

/** A reload recovers the Original saga through an explicit read. Neither
 * listing nor selecting a retained operation submits or retries a command. */
export function PersonalExecutionHistory({client,expected,session,connectionId}:{client:OwnerClient;expected:PersonalWriteBoundary;session:PersonalExecutionSession;connectionId:string}){
 const [items,setItems]=useState<PersonalIntegrationOperationRecord[]>([]),[next,setNext]=useState<string|null>(null),[selected,setSelected]=useState<string|null>(null),[receipt,setReceipt]=useState<Extract<PersonalIntegrationOwnerResult,{kind:'operation'}>['receipt']>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[loaded,setLoaded]=useState(false);
 const lifetime=useRef<AbortController|null>(null),inflight=useRef(false);
 useEffect(()=>{const c=new AbortController();lifetime.current=c;inflight.current=false;setItems([]);setNext(null);setSelected(null);setReceipt(null);setError('');setBusy(false);setLoaded(false);const off=client.onInvalidated(()=>{c.abort();setItems([]);setReceipt(null);setSelected(null);});return()=>{c.abort();off();};},[client,expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence,session.csrf,session.strongAuthAt,connectionId]);
 const current=(c:AbortController)=>!c.signal.aborted&&lifetime.current===c;
 async function request(c:AbortController,action:string,fields:Record<string,unknown>){return client.request<PersonalIntegrationOwnerResult>('/v3/owner/personal/execution',{method:'POST',body:JSON.stringify({action:'integration.'+action,expected,csrf:session.csrf,connectionId,...fields}),signal:c.signal});}
 async function run(action:(c:AbortController)=>Promise<void>){const c=lifetime.current;if(!c||!current(c)||inflight.current)return;inflight.current=true;setBusy(true);setError('');try{await action(c);}catch(e){if(current(c)){setReceipt(null);setError(String(e));}}finally{if(current(c)){inflight.current=false;setBusy(false);}}}
 async function list(c:AbortController,after:string|null){const page=await request(c,'operation.list',{after});if(current(c)&&page.kind==='operation_history'){setItems(old=>after?[...old,...page.items.filter(v=>!old.some(o=>o.operationId===v.operationId))]:page.items);setNext(page.next);setLoaded(true);}}
 async function read(c:AbortController,operationId:string){setSelected(operationId);setReceipt(null);const result=await request(c,'operation.get',{operationId});if(current(c)&&result.kind==='operation')setReceipt(result.receipt);}
 return <section aria-label={t('owner.octodesk.history.title')}><h5>{t('owner.octodesk.history.title')}</h5><p>{t('owner.octodesk.history.help')}</p><button disabled={busy} onClick={()=>void run(c=>list(c,null))}>{t('owner.octodesk.history.load')}</button>{error&&<p role="alert">{error}</p>}{loaded&&!items.length&&<p>{t('owner.octodesk.history.empty')}</p>}
  <ul>{items.map(v=><li key={v.operationId}><code>{v.operationId}</code> · {v.operation} · {t(`owner.octodesk.history.${v.state}`)} {v.objectId&&<code>{v.objectId}</code>}<button disabled={busy} onClick={()=>void run(c=>read(c,v.operationId))}>{t('owner.octodesk.query.refresh')}</button></li>)}</ul>{next&&<button disabled={busy} onClick={()=>void run(c=>list(c,next))}>{t('owner.octodesk.more')}</button>}
  {selected&&<div><code>{selected}</code><p>{receipt?receipt.deliveryState+' / '+(receipt.executionState??t('owner.octodesk.query.noExecution')):t('owner.octodesk.query.unknown')}</p>{receipt&&<><p>{new Date(receipt.receivedAt).toLocaleString()} · {receipt.reason}</p><pre>{JSON.stringify(receipt.nativeIds,null,2)}</pre></>}</div>}
 </section>;
}
