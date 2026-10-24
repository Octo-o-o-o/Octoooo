import {useEffect,useRef,useState} from 'react';
import {startRegistration,startAuthentication,WebAuthnAbortService,type PublicKeyCredentialCreationOptionsJSON,type PublicKeyCredentialRequestOptionsJSON} from '@simplewebauthn/browser';
import type {PersonalDecisionAuthStatus,PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {OwnerClient} from './client.js';
import {t} from '../shared/i18n.js';

/** The existing Original Personal credential store. Execution login and this
 * per-command verifier retain distinct ceremonies and revocation boundaries. */
export function PersonalIntegrationAuthenticators({client,expected}:{client:OwnerClient;expected:PersonalWriteBoundary}){
  const [status,setStatus]=useState<PersonalDecisionAuthStatus|null>(null),[label,setLabel]=useState(''),[recovery,setRecovery]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const lifetime=useRef<AbortController|null>(null),inflight=useRef(false);
  useEffect(()=>{
    const controller=new AbortController();lifetime.current=controller;inflight.current=false;setStatus(null);setLabel('');setRecovery('');setError('');setBusy(false);
    const clear=()=>{controller.abort();setStatus(null);setLabel('');setRecovery('');WebAuthnAbortService.cancelCeremony();};
    const off=client.onInvalidated(clear);
    void client.request<PersonalDecisionAuthStatus>('/v3/owner/personal/decision-auth',{signal:controller.signal}).then(value=>{if(!controller.signal.aborted&&lifetime.current===controller)setStatus(value);},e=>{if(!controller.signal.aborted&&lifetime.current===controller)setError(String(e));});
    return()=>{clear();off();};
  },[client,expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence]);
  function current(controller:AbortController){if(controller.signal.aborted||lifetime.current!==controller)throw Error(t('owner.execution.changed'));}
  async function request<T>(controller:AbortController,path:string,body:object){current(controller);const value=await client.request<T>('/v3/owner/personal/'+path,{method:'POST',body:JSON.stringify({...body,expected}),signal:controller.signal});current(controller);return value;}
  async function run(action:(controller:AbortController)=>Promise<void>){const controller=lifetime.current;if(!controller||controller.signal.aborted||inflight.current)return;inflight.current=true;setBusy(true);setError('');try{await request(controller,'decision-session',{action:'create'});await action(controller);const next=await client.request<PersonalDecisionAuthStatus>('/v3/owner/personal/decision-auth',{signal:controller.signal});current(controller);setStatus(next);}catch(e){if(!controller.signal.aborted&&lifetime.current===controller)setError(String(e));}finally{if(lifetime.current===controller){setRecovery('');inflight.current=false;if(!controller.signal.aborted)setBusy(false);}}}
  async function register(controller:AbortController){
    const phrase=recovery;setRecovery('');
    const ceremony=await request<{ceremonyId:string;options:PublicKeyCredentialCreationOptionsJSON}>(controller,'decision-auth',{action:'beginRegistration',label:label.trim()}),response=await startRegistration({optionsJSON:ceremony.options});current(controller);
    await request(controller,'decision-auth',{action:'finishRegistration',ceremonyId:ceremony.ceremonyId,response,recoveryPhrase:phrase});setLabel('');
  }
  async function enroll(controller:AbortController,id:string){
    const phrase=recovery;setRecovery('');
    const ceremony=await request<{ceremonyId:string;options:PublicKeyCredentialRequestOptionsJSON}>(controller,'decision-auth',{action:'beginIntegrationEnrollment',id}),response=await startAuthentication({optionsJSON:ceremony.options});current(controller);
    await request(controller,'decision-auth',{action:'finishIntegrationEnrollment',ceremonyId:ceremony.ceremonyId,response,recoveryPhrase:phrase});
  }
  return <fieldset disabled={busy}><legend>{t('owner.integrationAuth.title')}</legend><p>{t('owner.integrationAuth.explain')}</p>{error&&<p role="alert">{error}</p>}{status?.available&&<>
    <p>{t('owner.integrationAuth.enrollment')}</p>
    <ul>{status.credentials.map(credential=><li key={credential.id}>{credential.label} <span>{t(credential.integrationEligible?'owner.integrationAuth.eligible':'owner.integrationAuth.retained')}</span> {!credential.integrationEligible&&<button type="button" disabled={!recovery} onClick={()=>void run(controller=>enroll(controller,credential.id))}>{t('owner.integrationAuth.upgrade')}</button>} <button type="button" onClick={()=>void run(controller=>request(controller,'decision-auth',{action:'revoke',id:credential.id}).then(()=>undefined))}>{t('owner.integrationAuth.revoke')}</button></li>)}</ul>
    <label>{t('owner.integrationAuth.label')}<input value={label} maxLength={128} autoComplete="off" onChange={event=>setLabel(event.target.value)}/></label>
    <label>{t('owner.integrationAuth.recovery')}<input type="password" value={recovery} maxLength={1024} autoComplete="off" onChange={event=>setRecovery(event.target.value)}/></label>
    <button type="button" disabled={!label.trim()||!recovery} onClick={()=>void run(register)}>{t('owner.integrationAuth.register')}</button>
  </>}</fieldset>;
}
