import {useEffect,useRef,useState} from 'react';
import type {IntegrationEntity,IntegrationOperation,IntegrationReceipt,IntegrationResult} from '@anyvia/contracts/integration';
import type {PersonalExecutionSession,PersonalIntegrationDraft,PersonalIntegrationOwnerResult,PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {OwnerClient} from './client.js';
import {t} from '../shared/i18n.js';
import {PersonalExecutionControls} from './personal-execution-controls.js';
import {creationControls,entityControls,type OwnerControlOperation} from './personal-execution-controls-model.js';

const queryOperations=['connection.health','connection.discovery','connection.modelRoute','task.list','session.list','plan.list','loop.list','schedule.list','approval.list','usage.get']as const;
const details=new Set<IntegrationOperation>(['task.get','session.get','plan.get','loop.get','schedule.get','approval.get']);
const terminal=new Set(['succeeded','failed','cancelled']);
/** Queries use the same Original command path and bounded calls as controls.
 * A lost submission response freezes its exact operation, never resubmits it.
 * Lists supply Native IDs; no synthetic task/session/workspace is allocated. */
export function PersonalExecutionQueries({client,expected,session,connection}:{client:OwnerClient;expected:PersonalWriteBoundary;session:PersonalExecutionSession;connection:PersonalIntegrationPairingStatus}){
 const [draft,setDraft]=useState<PersonalIntegrationDraft|null>(null),[receipt,setReceipt]=useState<IntegrationReceipt|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [control,setControl]=useState<{operation:OwnerControlOperation;entity:IntegrationEntity|null}|null>(null),[controlLocked,setControlLocked]=useState(false);
 const lifetime=useRef<AbortController|null>(null),inflight=useRef(false);
 useEffect(()=>{const c=new AbortController();lifetime.current=c;inflight.current=false;setDraft(null);setReceipt(null);setBusy(false);setError('');setControl(null);setControlLocked(false);const off=client.onInvalidated(()=>{c.abort();setDraft(null);setReceipt(null);setControl(null);});return()=>{c.abort();off();};},[client,expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence,session.csrf,session.strongAuthAt,connection.connectionId]);
 const current=(c:AbortController)=>!c.signal.aborted&&lifetime.current===c;
 async function request(c:AbortController,action:string,fields:Record<string,unknown>){return client.request<PersonalIntegrationOwnerResult>('/v3/owner/personal/execution',{method:'POST',body:JSON.stringify({action:'integration.'+action,expected,csrf:session.csrf,...fields}),signal:c.signal});}
 async function run(action:(c:AbortController)=>Promise<void>){const c=lifetime.current;if(!c||!current(c)||inflight.current)return;inflight.current=true;setBusy(true);setError('');try{await action(c);}catch(e){if(current(c)){setReceipt(null);setError(String(e));}}finally{if(current(c)){inflight.current=false;setBusy(false);}}}
 async function read(c:AbortController,value:PersonalIntegrationDraft){const result=await request(c,'operation.result',{connectionId:value.connectionId,operationId:value.operationId});if(current(c)&&result.kind==='operation_result'){setReceipt(result.receipt);}}
 async function query(c:AbortController,operation:IntegrationOperation,entity?:IntegrationEntity,cursor:string|null=null){
  const scope=connection.file?.proposal.body,target=scope?.workspaces.find(v=>v.id===connection.workspaceId);
  if(!scope?.operations.includes(operation)||!target||connection.state!=='active'||connection.originalGrantState!=='active')throw Error(t('owner.execution.changed'));
  const value:PersonalIntegrationDraft={operationId:crypto.randomUUID(),connectionId:connection.connectionId,workspaceId:target.id,operation,objectId:entity?.id??null,expectedRevision:entity?.revision??null,payload:operation==='connection.modelRoute'?{target}:operation==='connection.discovery'?{cursor,limit:20}:operation.endsWith('.list')?{cursor,limit:20,namespace:null}:{},deadline:Math.min(Date.now()+60000,connection.grantExpiresAt)};
  setDraft(value);setReceipt(null);
  await request(c,'command.submit',{draft:value});if(current(c))await read(c,value);
 }
 const allowed=connection.file?.proposal.body.operations??[],canStart=!controlLocked&&(!draft||receipt?.deliveryState==='rejected'||!!receipt?.executionState&&terminal.has(receipt.executionState)),result=receipt?.result;
 function entityList(items:IntegrationEntity[]){return <ul>{items.map(entity=>{const op=(entity.entityType+'.get')as IntegrationOperation;return <li key={entity.entityType+':'+entity.id}><code>{entity.id}</code> · {entity.entityType} · {entity.revision} {'state'in entity&&String(entity.state)} {details.has(op)&&allowed.includes(op)&&<button disabled={busy||!canStart} onClick={()=>void run(c=>query(c,op,entity))}>{t('owner.octodesk.query.details')}</button>}{entityControls(entity,allowed).map(action=><button key={action} disabled={busy||!canStart} onClick={()=>setControl({operation:action,entity})}>{t(`owner.octodesk.control.action.${action}`)}</button>)}</li>;})}</ul>;}
 function content(value:Exclude<IntegrationResult,null>){
  if(value.kind==='list')return <>{entityList(value.items)}{value.cursor&&draft&&<button disabled={busy||!canStart} onClick={()=>void run(c=>query(c,draft.operation,undefined,value.cursor))}>{t('owner.octodesk.more')}</button>}</>;
  if(value.kind==='entity')return <>{entityList([value.entity])}<pre>{JSON.stringify(value.entity,null,2)}</pre></>;
  if(value.kind==='catalog')return <>{(['workspaces','agents','skills']as const).map(kind=><section key={kind}><h5>{t(`owner.octodesk.query.${kind}`)}</h5><ul>{value[kind].map(item=><li key={item.id}>{item.name} · <code>{item.id}</code> · {item.availability.ready?t('owner.octodesk.query.ready'):item.availability.reason}</li>)}</ul></section>)}</>;
  if(value.kind==='health')return <p>{value.state} · {value.reason} · {t('owner.octodesk.query.pending')}: {value.pendingReceipts}</p>;
  return <pre>{JSON.stringify(value,null,2)}</pre>;
 }
 return <section aria-label={t('owner.octodesk.query.title')}><h4>{t('owner.octodesk.query.title')}</h4><p>{t('owner.octodesk.query.help')}</p>
  <div>{queryOperations.filter(op=>allowed.includes(op)).map(op=><button key={op} disabled={busy||!canStart} onClick={()=>void run(c=>query(c,op))}>{t(`owner.octodesk.query.${op}`)}</button>)}</div>
  {error&&<p role="alert">{error} {t('owner.octodesk.query.unknown')}</p>}
  {draft&&<div><p>{t('owner.octodesk.query.operation')} <code>{draft.operationId}</code></p><button disabled={busy} onClick={()=>void run(c=>read(c,draft))}>{t('owner.octodesk.query.refresh')}</button><p>{receipt?receipt.deliveryState+' / '+(receipt.executionState??t('owner.octodesk.query.noExecution')):t('owner.octodesk.query.unknown')}</p>{receipt&&<p>{new Date(receipt.receivedAt).toLocaleString()} · {receipt.reason}</p>}</div>}
  {result&&content(result)}
  <div>{creationControls.filter(op=>allowed.includes(op)).map(op=><button key={op} disabled={busy||!canStart} onClick={()=>setControl({operation:op,entity:null})}>{t(`owner.octodesk.control.action.${op}`)}</button>)}</div>
  {control&&<PersonalExecutionControls client={client} expected={expected} session={session} connection={connection} operation={control.operation} entity={control.entity} onLock={setControlLocked} onEntity={entity=>{const operation=entityControls(entity,allowed)[0];setControl(operation?{operation,entity}:null);}}/>}
 </section>;
}
