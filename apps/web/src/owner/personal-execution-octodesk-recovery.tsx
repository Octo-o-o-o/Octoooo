import {PersonalIntegrationA2A} from './personal-integration-a2a.js';
import {PersonalExecutionRenewal} from './personal-execution-renewal.js';
import {PersonalExecutionControlRecovery} from './personal-execution-control-recovery.js';
import {useEffect,useRef,useState} from 'react';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalExecutionSession,PersonalIntegrationPairingStatus,PersonalIntegrationPairingList,PersonalIntegrationPairingInput} from '@anyvia/contracts/personal-execution';
import type {OwnerClient} from './client.js';
import {t} from '../shared/i18n.js';
import {PersonalExecutionQueries} from './personal-execution-queries.js';
import {PersonalExecutionHistory} from './personal-execution-history.js';
import {PersonalIntegrationMemory} from './personal-integration-memory.js';

const path='/v3/owner/personal/execution';
export function PersonalExecutionOctodeskRecovery({client,expected,session,ready,setupId}:{client:OwnerClient;expected:PersonalWriteBoundary;session:PersonalExecutionSession;ready:boolean;setupId:string|null}){
 const [items,setItems]=useState<PersonalIntegrationPairingStatus[]>([]),[next,setNext]=useState<string|null>(null),[selected,setSelected]=useState<PersonalIntegrationPairingStatus|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lifetime=useRef<AbortController|null>(null),inflight=useRef(false);
 const renewals=useRef(new Map<string,{input:PersonalIntegrationPairingInput;hours:string}>()),[renewalHours,setRenewalHours]=useState('1'),[renewalConfirmation,setRenewalConfirmation]=useState<string|null>(null);
 const[firstTaskConfirmation,setFirstTaskConfirmation]=useState<string|null>(null),[,setFirstTaskAttemptVersion]=useState(0);
 const firstTaskKey=(v:PersonalIntegrationPairingStatus)=>JSON.stringify([expected,session.actorId,session.deviceId,v.setupId,v.connectionId,v.recovery?.dispositionDigest,v.recovery?.inputTemplate]);
 const attemptKey=(v:PersonalIntegrationPairingStatus)=>'octoooo.owner.first-task-authorization.'+expected.nodeId+'.'+session.actorId+'.'+v.setupId;
 const taskAttempted=(v:PersonalIntegrationPairingStatus)=>{try{return sessionStorage.getItem(attemptKey(v))!==null;}catch{return true;}};
 const current=(controller:AbortController)=>!controller.signal.aborted&&lifetime.current===controller;
 const confirmationFor=(value:PersonalIntegrationPairingStatus)=>JSON.stringify([value.setupId,value.recovery?.dispositionDigest,value.recovery?.inputTemplate,renewals.current.get(value.setupId)??{hours:renewalHours}]);
 useEffect(()=>{renewals.current.clear();setRenewalConfirmation(null);setFirstTaskConfirmation(null);},[client,expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence,session.actorId,session.deviceId]);
 async function request<T>(controller:AbortController,action:string,fields:Record<string,unknown>={}):Promise<T>{return client.request<T>(path,{method:'POST',body:JSON.stringify({action:'integration.pairing.'+action,expected,csrf:session.csrf,...fields}),signal:controller.signal});}
 useEffect(()=>{
  const controller=new AbortController();lifetime.current=controller;inflight.current=false;setItems([]);setNext(null);setSelected(null);setError('');setBusy(false);
  const off=client.onInvalidated(()=>{controller.abort();setItems([]);setSelected(null);setNext(null);});
  if(ready){setBusy(true);inflight.current=true;void (async()=>{
   const page=await request<PersonalIntegrationPairingList>(controller,'list',{after:null});if(!current(controller))return;setItems(page.items);setNext(page.next);
   if(setupId){const value=await request<PersonalIntegrationPairingStatus>(controller,'get',{setupId});if(current(controller))setSelected(value);}
  })().catch(e=>{if(current(controller))setError(String(e));}).finally(()=>{if(current(controller)){inflight.current=false;setBusy(false);}});}
  return()=>{controller.abort();off();};
 },[client,expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence,session.actorId,session.deviceId,session.csrf,session.strongAuthAt,ready,setupId]);
 async function run(action:(controller:AbortController)=>Promise<void>){const controller=lifetime.current;if(!controller||!current(controller)||inflight.current)return;inflight.current=true;setBusy(true);setError('');try{await action(controller);}catch(e){if(current(controller))setError(String(e));}finally{if(current(controller)){inflight.current=false;setBusy(false);}}}
 function remember(value:PersonalIntegrationPairingStatus){setSelected(value);setItems(old=>old.some(v=>v.setupId===value.setupId)?old.map(v=>v.setupId===value.setupId?value:v):[value,...old]);}
 async function load(controller:AbortController,id:string,action:'get'|'resume'){const value=await request<PersonalIntegrationPairingStatus>(controller,action,{setupId:id});if(current(controller))remember(value);}
 async function importFile(controller:AbortController,file:File,id:string,disposition=false){
  if(file.size>262144)throw Error(t('owner.octodesk.fileInvalid'));const value:unknown=JSON.parse(await file.text());if(!current(controller))return;
  const result=await request<PersonalIntegrationPairingStatus>(controller,disposition?'disposition.import':'import',{setupId:id,file:value});if(current(controller)){remember(result);setRenewalConfirmation(null);}
 }
 async function reprepare(controller:AbortController,id:string){
  // Query the durable parent link before every submit/retry. A lost response
  // can only resume the same child, never issue another grant or invitation.
  const parent=await request<PersonalIntegrationPairingStatus>(controller,'get',{setupId:id});if(!current(controller))return;remember(parent);
  if(parent.recovery?.replacementSetupId){await load(controller,parent.recovery.replacementSetupId,'get');return;}
  if(!parent.recovery||renewalConfirmation!==confirmationFor(parent)){setRenewalConfirmation(null);throw Error(t('owner.octodesk.fileInvalid'));}
  let input=renewals.current.get(id)?.input;
  if(input){const{operationId:_operationId,grantExpiresAt:_expires,...fixed}=input;void _operationId;void _expires;if(JSON.stringify(fixed)!==JSON.stringify(parent.recovery.inputTemplate)){setRenewalConfirmation(null);throw Error(t('owner.octodesk.fileInvalid'));}}
  if(!input){const duration=Number(renewalHours)*3600000;if(!Number.isSafeInteger(duration)||duration<60000||duration>90*86400000)throw Error(t('owner.octodesk.limitsInvalid'));input={...parent.recovery.inputTemplate,operationId:crypto.randomUUID(),grantExpiresAt:Date.now()+duration};renewals.current.set(id,{input,hours:renewalHours});setRenewalConfirmation(confirmationFor(parent));}
  const result=await request<PersonalIntegrationPairingStatus>(controller,'reprepare',{setupId:id,input});if(current(controller))remember(result);
 }
 async function queryFirstTask(controller:AbortController,parent:PersonalIntegrationPairingStatus){
  const page=await request<PersonalIntegrationPairingList>(controller,'task.get',{setupId:parent.setupId,connectionId:parent.connectionId});if(!current(controller))return null;
  if(page.items.length>1||page.items.some(v=>v.connectionId!==parent.connectionId))throw Error(t('owner.octodesk.fileInvalid'));
  const found=page.items[0]??null;if(found)remember(found);return found;
 }
 async function prepareFirstTask(controller:AbortController,id:string){
  const parent=await request<PersonalIntegrationPairingStatus>(controller,'get',{setupId:id});if(!current(controller))return;
  if(await queryFirstTask(controller,parent)||!current(controller))return;
  const r=parent.recovery,target=r?.inputTemplate.manifest.workspaces.find(w=>w.id===parent.workspaceId);
  if(!r||r.replacementSetupId||!target||taskAttempted(parent)||firstTaskConfirmation!==firstTaskKey(parent)){setFirstTaskConfirmation(null);throw Error(t('owner.octodesk.fileInvalid'));}
  const input:PersonalIntegrationPairingInput={...r.inputTemplate,operationId:crypto.randomUUID(),grantExpiresAt:Date.now()+3600000,operations:[...r.inputTemplate.operations,'task.create','task.cancel'],receivers:[target.modelId],namespaceIds:[],maxCalls:Math.min(r.inputTemplate.maxCalls,16),maxCostMicros:20000};
  // Retain the operation before POST. A missing response only enables lookup;
  // remounting this page must not turn an unknown creation into another grant.
  sessionStorage.setItem(attemptKey(parent),JSON.stringify({operationId:input.operationId,dispositionDigest:r.dispositionDigest,connectionId:parent.connectionId}));setFirstTaskAttemptVersion(v=>v+1);
  const result=await request<PersonalIntegrationPairingStatus>(controller,'task.authorize',{setupId:id,connectionId:parent.connectionId,input,dispositionDigest:r.dispositionDigest,confirmed:true});if(current(controller))remember(result);
 }
 function download(value:PersonalIntegrationPairingStatus){if(!value.file)return;const url=URL.createObjectURL(new Blob([JSON.stringify(value.file)+'\n'],{type:'application/json'})),link=document.createElement('a');try{link.href=url;link.download=value.fileName;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),0);}}
 const phase=(v:PersonalIntegrationPairingStatus)=>t(v.recovery?(v.recovery.replacementSetupId?'owner.octodesk.phase.replaced':'owner.octodesk.phase.fenced'):v.state==='intent'?'owner.octodesk.phase.intent':v.state==='proposed'?'owner.octodesk.phase.proposed':v.phase==='probe_requested'?'owner.octodesk.phase.probe':v.phase==='active'?'owner.octodesk.phase.active':'owner.octodesk.phase.completing');
 return <section aria-label={t('owner.octodesk.recovery')}><h4>{t('owner.octodesk.recovery')}</h4><p>{t('owner.octodesk.recoveryHelp')}</p>{error&&<p role="alert">{error} {t('owner.octodesk.recoveryError')}</p>}
  <button disabled={busy||!ready} onClick={()=>void run(async controller=>{const page=await request<PersonalIntegrationPairingList>(controller,'list',{after:null});if(current(controller)){setItems(page.items);setNext(page.next);}})}>{t('owner.octodesk.refresh')}</button>
  <ul>{items.map(v=><li key={v.setupId}><button disabled={busy||!ready} onClick={()=>void run(controller=>load(controller,v.setupId,'get'))}>{v.instanceId} · {phase(v)} · {v.connectionId}</button></li>)}</ul>
  {next&&<button disabled={busy||!ready} onClick={()=>void run(async controller=>{const page=await request<PersonalIntegrationPairingList>(controller,'list',{after:next});if(current(controller)){setItems(old=>[...old,...page.items.filter(v=>!old.some(item=>item.setupId===v.setupId))]);setNext(page.next);}})}>{t('owner.octodesk.more')}</button>}
  {selected&&<div role="status"><p>{phase(selected)}</p><p>{t('owner.octodesk.instance')} <code>{selected.instanceId}</code> · <code>{selected.workspaceId??selected.checkoutId}</code></p><p>{t('owner.octodesk.connection')} <code>{selected.connectionId}</code></p><p>{t('owner.octodesk.grantState')} {selected.originalGrantState} · {new Date(selected.grantExpiresAt).toLocaleString()}</p>
   {selected.inviteExpiresAt!==null&&<p>{t('owner.octodesk.inviteExpires')} {new Date(selected.inviteExpiresAt).toLocaleString()}</p>}
   {selected.recoveryOf&&<p>{t('owner.octodesk.recoveredFrom')} <code>{selected.recoveryOf}</code></p>}
   <button disabled={busy||!ready} onClick={()=>void run(controller=>load(controller,selected.setupId,'get'))}>{t('owner.octodesk.refresh')}</button>
   {selected.file&&<button disabled={busy} onClick={()=>download(selected)}>{t('owner.octodesk.download')}</button>}
   {!selected.recovery&&(selected.originalGrantState==='active'||selected.state==='intent')&&<><label>{t('owner.octodesk.completionFile')}<input disabled={busy||!ready||selected.state==='intent'||selected.state==='active'} type="file" accept="application/json,.json" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void run(controller=>importFile(controller,file,selected.setupId));}}/></label><button disabled={busy||!ready||selected.state!=='completing'&&selected.state!=='intent'} onClick={()=>void run(controller=>load(controller,selected.setupId,'resume'))}>{t('owner.octodesk.continue')}</button></>}
   {selected.state==='proposed'&&<label>{t('owner.octodesk.dispositionFile')}<input disabled={busy||!ready} type="file" accept="application/json,.json" onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void run(controller=>importFile(controller,file,selected.setupId,true));}}/></label>}
   {selected.contractVersion&&!selected.file&&!selected.recovery&&selected.state==='proposed'&&<p>{t('owner.octodesk.legacyFile')}</p>}
   {selected.recovery&&!selected.renewalOf&&<section aria-label={t('owner.octodesk.reauthorize')}><p>{t('owner.octodesk.fenceHelp')}</p><p><code>{selected.recovery.fenceId}</code> · {new Date(selected.recovery.fencedAt).toLocaleString()}</p>
    {selected.recovery.replacementSetupId?<button disabled={busy||!ready} onClick={()=>void run(controller=>load(controller,selected.recovery!.replacementSetupId!,'get'))}>{t('owner.octodesk.openReplacement')}</button>:<>
     <p>{t('owner.octodesk.capabilities')} {selected.recovery.inputTemplate.operations.join(', ')}</p><p>{t('owner.octodesk.calls')} {selected.recovery.inputTemplate.maxCalls} · {t('owner.octodesk.cost')} {selected.recovery.inputTemplate.maxCostMicros/1000000}</p>
     <label>{t('owner.octodesk.hours')}<input type="number" min="0.017" max="2160" step="any" disabled={busy||renewals.current.has(selected.setupId)} value={renewals.current.get(selected.setupId)?.hours??renewalHours} onChange={event=>{setRenewalHours(event.target.value);setRenewalConfirmation(null);}}/></label>
     {renewals.current.has(selected.setupId)&&<p>{t('owner.octodesk.fixedGrantExpires')} {new Date(renewals.current.get(selected.setupId)!.input.grantExpiresAt).toLocaleString()}</p>}
     <label><input type="checkbox" disabled={busy} checked={renewalConfirmation===confirmationFor(selected)} onChange={event=>setRenewalConfirmation(event.target.checked?confirmationFor(selected):null)}/>{t('owner.octodesk.reauthorizeConfirm')}</label>
     <button disabled={busy||!ready||taskAttempted(selected)||renewalConfirmation!==confirmationFor(selected)||!['expired','revoked','stale'].includes(selected.originalGrantState)} onClick={()=>void run(controller=>reprepare(controller,selected.setupId))}>{renewals.current.has(selected.setupId)?t('owner.octodesk.retry'):t('owner.octodesk.reauthorize')}</button>
    </>}
   </section>}
   {selected.recovery&&!selected.renewalOf&&!selected.recovery.replacementSetupId&&selected.workspaceId&&selected.recovery.inputTemplate.maxCostMicros===0&&!selected.recovery.inputTemplate.namespaceIds.length&&!selected.recovery.inputTemplate.receivers.length&&<section aria-label={t('owner.octodesk.firstTaskTitle')}>
    <h5>{t('owner.octodesk.firstTaskTitle')}</h5><p>{t('owner.octodesk.firstTaskHelp')}</p><p>{t('owner.octodesk.firstTaskBounds')}</p>
    <p>{t('owner.octodesk.capabilities')} {[...selected.recovery.inputTemplate.operations,'task.create','task.cancel'].join(', ')}</p>
    <p>{t('owner.octodesk.receivers')} <code>{selected.recovery.inputTemplate.manifest.workspaces.find(w=>w.id===selected.workspaceId)?.modelId}</code></p>
    <label><input type="checkbox" disabled={busy||!ready||taskAttempted(selected)} checked={firstTaskConfirmation===firstTaskKey(selected)} onChange={event=>setFirstTaskConfirmation(event.target.checked?firstTaskKey(selected):null)}/>{t('owner.octodesk.firstTaskConfirm')}</label>
    <button disabled={busy||!ready||taskAttempted(selected)||firstTaskConfirmation!==firstTaskKey(selected)||!['expired','revoked','stale'].includes(selected.originalGrantState)} onClick={()=>void run(controller=>prepareFirstTask(controller,selected.setupId))}>{t('owner.octodesk.firstTaskPrepare')}</button>
    <button disabled={busy||!ready} onClick={()=>void run(controller=>queryFirstTask(controller,selected).then(()=>{}))}>{t('owner.octodesk.firstTaskQuery')}</button>
    {taskAttempted(selected)&&<p>{t('owner.octodesk.firstTaskUnknown')}</p>}
   </section>}
   {selected.phase==='probe_requested'&&<p>{t('owner.octodesk.probeHelp')}</p>}<p>{t('owner.octodesk.noExecutionClaim')}</p>
   {ready&&selected.state==='active'&&selected.originalGrantState==='active'&&selected.workspaceId&&<PersonalExecutionQueries client={client} expected={expected} session={session} connection={selected}/>}
   {ready&&selected.state==='active'&&<PersonalExecutionControlRecovery client={client} expected={expected} session={session} connectionId={selected.connectionId}/>}
   {(selected.state==='active'||!!selected.renewalOf&&!!selected.recovery)&&<PersonalExecutionRenewal client={client} expected={expected} session={session} connection={selected} ready={ready} onOpen={id=>void run(controller=>load(controller,id,'get'))}/>}
   {ready&&selected.state==='active'&&<PersonalExecutionHistory client={client} expected={expected} session={session} connectionId={selected.connectionId}/>}
   {ready&&selected.state==='active'&&<PersonalIntegrationA2A client={client} expected={expected} session={session} connection={selected}/>}
   {ready&&selected.state==='active'&&<PersonalIntegrationMemory client={client} expected={expected} session={session} connection={selected}/>}
  </div>}
 </section>;
}
