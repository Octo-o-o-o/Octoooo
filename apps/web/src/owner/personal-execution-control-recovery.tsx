import {useEffect,useRef,useState} from 'react';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalExecutionSession,PersonalIntegrationControlIntent,PersonalIntegrationOwnerResult} from '@anyvia/contracts/personal-execution';
import type {OwnerClient} from './client.js';
import {t} from '../shared/i18n.js';

/** Minimal recovery remains available after business permission expires. It
 * neither previews payloads nor admits work or replaces an attempted ID. */
export function PersonalExecutionControlRecovery({client,expected,session,connectionId}:{client:OwnerClient;expected:PersonalWriteBoundary;session:PersonalExecutionSession;connectionId:string}){
 const [intent,setIntent]=useState<PersonalIntegrationControlIntent|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lifetime=useRef<AbortController|null>(null),inflight=useRef(false);
 useEffect(()=>{const c=new AbortController();lifetime.current=c;inflight.current=false;setIntent(null);setError('');setBusy(false);const off=client.onInvalidated(()=>{c.abort();setIntent(null);});return()=>{c.abort();off();};},[client,expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence,session.csrf,connectionId]);
 async function run(cancel=false){const c=lifetime.current;if(!c||c.signal.aborted||inflight.current)return;inflight.current=true;setBusy(true);setError('');
  const request=async(action:string,fields:object={})=>{const v=await client.request<PersonalIntegrationOwnerResult>('/v3/owner/personal/execution',{method:'POST',body:JSON.stringify({action:'integration.'+action,expected,csrf:session.csrf,connectionId,...fields}),signal:c.signal});if(c.signal.aborted||lifetime.current!==c)throw Error('AUTH_REVOKED');if(v.kind!=='control_intent'||v.connectionId!==connectionId||v.intent?.preview!=null)throw Error('RECEIPT_CONFLICT');return v.intent;};
  try{let v=cancel&&intent?.state==='prepared'?await request('control.cancel',{id:intent.id,expectedRevision:intent.revision}):await request('control.get');setIntent(v);if(!cancel&&v?.state==='attempted'){v=await request('control.reconcile',{id:v.id});setIntent(v);}}catch(e){if(!c.signal.aborted&&lifetime.current===c)setError(String(e));}finally{if(lifetime.current===c){inflight.current=false;if(!c.signal.aborted)setBusy(false);}}
 }
 return <section aria-label={t('owner.octodesk.control.recoveryTitle')}><h4>{t('owner.octodesk.control.recoveryTitle')}</h4><p>{t('owner.octodesk.control.recoveryHelp')}</p>{error&&<p role="alert">{error}</p>}<button disabled={busy} onClick={()=>void run()}>{t('owner.octodesk.control.recover')}</button>{intent&&<><p><code>{intent.operationId}</code> · {intent.operation} · {intent.state}</p>{intent.state==='prepared'&&<button disabled={busy} onClick={()=>void run(true)}>{t('owner.octodesk.control.cancelPrepared')}</button>}{intent.state==='attempted'&&<p>{t('owner.octodesk.control.submitted')}</p>}</>}</section>;
}
