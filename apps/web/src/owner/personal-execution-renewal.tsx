import {useEffect,useRef,useState} from 'react';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalExecutionSession,PersonalIntegrationPairingInput,PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';
import type {OwnerClient} from './client.js';
import {t} from '../shared/i18n.js';

interface RenewalStatus {kind:'pairing_renewal';setupId:string;connectionId:string;approvalDigest:string;successorSetupId:string|null;inputTemplate:Omit<PersonalIntegrationPairingInput,'operationId'|'grantExpiresAt'>|null;blockedReason:string|null;dispositionDigest?:string|null}
interface Attempt {operationId:string;grantExpiresAt:number;approvalDigest:string;context:Record<string,unknown>;dispositionDigest?:string;unpublished?:true}
interface RequestDisposition {kind:'pairing_renewal_request';setupId:string;connectionId:string;operationId:string;disposition:'existing'|'unpublished_expired';successorSetupId:string|null}
export function PersonalExecutionRenewal({client,expected,session,connection,ready,onOpen}:{client:OwnerClient;expected:PersonalWriteBoundary;session:PersonalExecutionSession;connection:PersonalIntegrationPairingStatus;ready:boolean;onOpen(id:string):void}){
  const[status,setStatus]=useState<RenewalStatus|null>(null),[context,setContext]=useState<Record<string,unknown>|null>(null),[expires,setExpires]=useState(''),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[storageBlocked,setStorageBlocked]=useState(false),[attempt,setAttempt]=useState<Attempt|null>(null),alive=useRef<AbortController|null>(null),inflight=useRef(false);
  const key='octoooo.owner.approved-renewal.'+expected.nodeId+'.'+session.actorId+'.'+connection.setupId;
  const request=<T,>(action:string,fields:Record<string,unknown>,signal:AbortSignal)=>client.request<T>('/v3/owner/personal/execution',{method:'POST',body:JSON.stringify({action:'integration.pairing.renewal.'+action,expected,csrf:session.csrf,setupId:connection.setupId,connectionId:connection.connectionId,...fields}),signal});
  const localTime=(n:number)=>{const d=new Date(n);return new Date(n-d.getTimezoneOffset()*60000).toISOString().slice(0,19);};
  useEffect(()=>{const c=new AbortController();alive.current=c;inflight.current=false;setStatus(null);setContext(null);setError('');setBusy(false);setConfirmed(false);setAttempt(null);setExpires(localTime(Date.now()+3600000));
    setStorageBlocked(false);try{const stored=sessionStorage.getItem(key);if(stored){const a=JSON.parse(stored)as Attempt;if(typeof a.operationId!=='string'||!Number.isSafeInteger(a.grantExpiresAt)||typeof a.approvalDigest!=='string'||!a.context||typeof a.context!=='object'||a.unpublished!==undefined&&a.unpublished!==true)throw Error();setAttempt(a);if(!a.unpublished){setContext(a.context);setExpires(localTime(a.grantExpiresAt));}}}catch{setStorageBlocked(true);setError(t('owner.octodesk.renewalStorage'));}
    const off=client.onInvalidated(()=>{c.abort();setStatus(null);setConfirmed(false);});return()=>{c.abort();off();};
  },[client,key,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence,session.deviceId,session.csrf]);
  async function run(action:(c:AbortController)=>Promise<void>){const c=alive.current;if(!c||c.signal.aborted||inflight.current)return;inflight.current=true;setBusy(true);setError('');try{await action(c);}catch(e){if(!c.signal.aborted)setError(String(e));}finally{if(!c.signal.aborted){inflight.current=false;setBusy(false);}}}
  async function refresh(c:AbortController){const s=await request<RenewalStatus>('get',{},c.signal);if(c.signal.aborted)return null;setStatus(s);setConfirmed(false);return s;}
  async function prepare(c:AbortController){
    if(storageBlocked||!context||!confirmed||!status?.inputTemplate||status.blockedReason)throw Error(t('owner.octodesk.renewalChanged'));
    if(Number(context.expiresAt)<=Date.now())throw Error(t('owner.octodesk.renewalContextExpired'));
    const current=await request<RenewalStatus>('get',{},c.signal);if(c.signal.aborted)return;
    if(current.successorSetupId){onOpen(current.successorSetupId);return;}
    if(current.blockedReason||JSON.stringify(current)!==JSON.stringify(status)){setStatus(current);setConfirmed(false);throw Error(t('owner.octodesk.renewalChanged'));}
    const value:Attempt=attempt&&!attempt.unpublished?attempt:{operationId:attempt?.operationId??crypto.randomUUID(),grantExpiresAt:new Date(expires).getTime(),approvalDigest:status.approvalDigest,context,...(status.dispositionDigest?{dispositionDigest:status.dispositionDigest}:{})};
    if(Number(value.context.expiresAt)<=Date.now())throw Error(t('owner.octodesk.renewalContextExpired'));
    if(!Number.isSafeInteger(value.grantExpiresAt)||value.grantExpiresAt<=Date.now()||value.grantExpiresAt>Date.now()+3600000||value.approvalDigest!==current.approvalDigest)throw Error(t('owner.octodesk.limitsInvalid'));
    sessionStorage.setItem(key,JSON.stringify(value));setAttempt(value);setConfirmed(false);
    const result=await request<PersonalIntegrationPairingStatus>('prepare',{...value,confirmed:true},c.signal);if(!c.signal.aborted)onOpen(result.setupId);
  }
  async function reconcile(c:AbortController){
    if(!attempt||attempt.unpublished||storageBlocked)return;
    const result=await request<RequestDisposition>('reconcile',{...attempt},c.signal);if(c.signal.aborted)return;
    if(result.disposition==='existing'){onOpen(result.successorSetupId!);return;}
    const saved:Attempt={...attempt,unpublished:true};sessionStorage.setItem(key,JSON.stringify(saved));setAttempt(saved);setContext(null);setExpires(localTime(Date.now()+3600000));setConfirmed(false);await refresh(c);
  }
  return <section aria-label={t('owner.octodesk.renewalTitle')}><h5>{t('owner.octodesk.renewalTitle')}</h5><p>{t('owner.octodesk.renewalHelp')}</p>
    <button disabled={busy||!ready} onClick={()=>void run(c=>refresh(c).then(()=>{}))}>{t('owner.octodesk.renewalInspect')}</button>
    {error&&<p role="alert">{error}</p>}
    {status?.successorSetupId?<button disabled={busy||!ready} onClick={()=>onOpen(status.successorSetupId!)}>{t('owner.octodesk.renewalOpen')}</button>:status&&<>
      {status.blockedReason&&<p role="status">{t('owner.octodesk.renewalBlocked')} <code>{status.blockedReason}</code></p>}
      {status.inputTemplate&&<><p>{t('owner.octodesk.capabilities')} {status.inputTemplate.operations.join(', ')}</p><p>{t('owner.octodesk.renewalScope')} {status.inputTemplate.namespaceIds.length} / {status.inputTemplate.purposes.length}</p><p>{t('owner.octodesk.renewalRemaining')} {status.inputTemplate.maxCalls} / ${status.inputTemplate.maxCostMicros/1000000}</p>
        <label>{t('owner.octodesk.renewalContext')}<input type="file" accept="application/json,.json" disabled={busy||!!attempt&&!attempt.unpublished} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(async c=>{if(file.size>262144)throw Error(t('owner.octodesk.fileInvalid'));const value=JSON.parse(await file.text())as Record<string,unknown>;if(c.signal.aborted)return;const raw=value?.previousApprovalDigest,digest=typeof raw==='string'&&/^[a-f0-9]{64}$/.test(raw)?'sha256:'+raw:raw;if(!value||typeof value!=='object'||value.connectionId!==connection.connectionId||digest!==status.approvalDigest||!Number.isSafeInteger(value.expiresAt)||Number(value.expiresAt)<=Date.now()||Number(value.expiresAt)>Date.now()+602000)throw Error(t('owner.octodesk.fileInvalid'));setContext(value);setConfirmed(false);});}}/></label>
        {context&&<p>{t('owner.octodesk.renewalContextReady')} <code>{String(context.previousInviteId)}</code> · {new Date(Number(context.expiresAt)).toLocaleString()}</p>}
        <label>{t('owner.octodesk.renewalExpires')}<input type="datetime-local" step="1" disabled={busy||!!attempt&&!attempt.unpublished} value={expires} onChange={e=>{setExpires(e.target.value);setConfirmed(false);}}/></label>
        <label><input type="checkbox" disabled={busy||!ready} checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{t('owner.octodesk.renewalConfirm')}</label>
        <button disabled={busy||!ready||storageBlocked||!context||!confirmed||!!status.blockedReason} onClick={()=>void run(prepare)}>{attempt?t('owner.octodesk.renewalResume'):t('owner.octodesk.renewalPrepare')}</button>
      </>}
    </>}
    {attempt&&<p>{t('owner.octodesk.renewalPending')}</p>}
    {attempt&&!attempt.unpublished&&<button disabled={busy||!ready||storageBlocked} onClick={()=>void run(reconcile)}>{t('owner.octodesk.renewalReconcile')}</button>}
    {attempt?.unpublished&&<p role="status">{t('owner.octodesk.renewalUnpublished')}</p>}
  </section>;
}
