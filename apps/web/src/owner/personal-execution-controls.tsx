import {useEffect,useRef,useState} from 'react';
import {startAuthentication,WebAuthnAbortService,type PublicKeyCredentialRequestOptionsJSON} from '@simplewebauthn/browser';
import type {IntegrationEntity,IntegrationReceipt} from '@anyvia/contracts/integration';
import type {PersonalExecutionSession,PersonalIntegrationControlIntent,PersonalIntegrationOwnerResult,PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {OwnerClient} from './client.js';
import {buildOwnerControl,initialExecutionControlFields,newBudgetControls,retainedBudgetControls,strongControls,type ExecutionControlFields,type OwnerControlOperation} from './personal-execution-controls-model.js';
import {t} from '../shared/i18n.js';

/** The Original active slot survives reload/login. No browser state or new ID
 * can replace its unresolved attempt. All recovery calls are query-only. */
export function PersonalExecutionControls({client,expected,session,connection,operation,entity,onLock,onEntity}:{client:OwnerClient;expected:PersonalWriteBoundary;session:PersonalExecutionSession;connection:PersonalIntegrationPairingStatus;operation:OwnerControlOperation;entity:IntegrationEntity|null;onLock(value:boolean):void;onEntity(value:IntegrationEntity):void}){
 const [fields,setFields]=useState<ExecutionControlFields>({...initialExecutionControlFields}),[intent,setIntent]=useState<PersonalIntegrationControlIntent|null>(null),[loaded,setLoaded]=useState(false),[uncertain,setUncertain]=useState(false),[receipt,setReceipt]=useState<IntegrationReceipt|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const lifetime=useRef<AbortController|null>(null),inflight=useRef(false);
 const active=!!intent&&['prepared','attempted'].includes(intent.state);
 useEffect(()=>{
  const c=new AbortController();lifetime.current=c;inflight.current=false;setFields({...initialExecutionControlFields});setIntent(null);setLoaded(false);setUncertain(false);setReceipt(null);setBusy(true);setError('');
  const clear=()=>{c.abort();WebAuthnAbortService.cancelCeremony();setIntent(null);setFields({...initialExecutionControlFields});setReceipt(null);setLoaded(false);};const off=client.onInvalidated(clear);
  void integration(c,'control.get',{connectionId:connection.connectionId}).then(value=>{current(c);if(value.kind!=='control_intent')throw Error('RECEIPT_CONFLICT');setIntent(value.intent&&['prepared','attempted'].includes(value.intent.state)?value.intent:null);setLoaded(true);}).catch(e=>{if(!c.signal.aborted&&lifetime.current===c)setError(String(e));}).finally(()=>{if(!c.signal.aborted&&lifetime.current===c)setBusy(false);});
  return()=>{clear();off();};
 },[client,expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence,session.csrf,session.strongAuthAt,connection.connectionId,operation,entity?.id,entity?.revision]);
 useEffect(()=>{onLock(!loaded||active||uncertain);return()=>onLock(false);},[loaded,active,uncertain,onLock]);
 function current(c:AbortController){if(c.signal.aborted||lifetime.current!==c)throw Error(t('owner.execution.changed'));}
 async function request<T>(c:AbortController,path:string,body:object){current(c);const value=await client.request<T>('/v3/owner/personal/'+path,{method:'POST',body:JSON.stringify({...body,expected}),signal:c.signal});current(c);return value;}
 async function integration(c:AbortController,action:string,fields:Record<string,unknown>){return request<PersonalIntegrationOwnerResult>(c,'execution',{action:'integration.'+action,csrf:session.csrf,...fields});}
 function remember(value:PersonalIntegrationOwnerResult){if(value.kind!=='control_intent'||value.connectionId!==connection.connectionId)throw Error('RECEIPT_CONFLICT');setIntent(value.intent);setLoaded(true);setUncertain(false);return value.intent;}
 async function run(action:(c:AbortController)=>Promise<void>){const c=lifetime.current;if(!c||c.signal.aborted||inflight.current)return;inflight.current=true;setBusy(true);setError('');try{await action(c);}catch(e){if(!c.signal.aborted&&lifetime.current===c)setError(String(e));}finally{if(lifetime.current===c){inflight.current=false;if(!c.signal.aborted)setBusy(false);}}}
 async function preview(c:AbortController){remember(await integration(c,'control.preview',{connectionId:connection.connectionId}));}
 async function authenticate(c:AbortController){
  if(!intent||intent.state!=='prepared'||intent.preview===null)return;
  await request(c,'decision-session',{action:'create'});
  const value=await integration(c,intent.authentication?'control.renewAuthentication':'control.authenticate',{connectionId:connection.connectionId,id:intent.id,expectedRevision:intent.revision});
  if(value.kind!=='authentication_challenge'||value.operationId!==intent.operationId)throw Error('RECEIPT_CONFLICT');await preview(c);
  const ceremony=await request<{ceremonyId:string;options:PublicKeyCredentialRequestOptionsJSON}>(c,'decision-auth',{action:'beginOperation',kind:'integration_command',spaceId:value.spaceId,challengeId:value.challengeId});
  const response=await startAuthentication({optionsJSON:ceremony.options});current(c);
  const proof=await request<{proofRef:string}>(c,'decision-auth',{action:'finishOperation',ceremonyId:ceremony.ceremonyId,response});
  const confirmed=await integration(c,'auth.confirm',{challengeId:value.challengeId,proofRef:proof.proofRef});
  if(confirmed.kind!=='authentication_confirmed'||confirmed.challengeId!==value.challengeId||confirmed.state!=='verified')throw Error('AUTH_REVOKED');await preview(c);
 }
 async function submit(c:AbortController){if(!intent||intent.state!=='prepared'||intent.preview===null||strongControls.has(intent.operation)&&!intent.authenticationReady)return;setUncertain(true);setReceipt(null);remember(await integration(c,'control.execute',{connectionId:connection.connectionId,id:intent.id,expectedRevision:intent.revision}));}
 async function query(c:AbortController){let value=remember(await integration(c,'control.get',{connectionId:connection.connectionId}));if(value?.state==='attempted')value=remember(await integration(c,'control.reconcile',{connectionId:connection.connectionId,id:value.id}));if(value&&['attempted','known'].includes(value.state)&&connection.originalGrantState==='active'){const result=await integration(c,'operation.result',{connectionId:connection.connectionId,operationId:value.operationId});if(result.kind==='operation_result')setReceipt(result.receipt);}}
 async function cancel(c:AbortController){if(!intent||intent.state!=='prepared')return;remember(await integration(c,'control.cancel',{connectionId:connection.connectionId,id:intent.id,expectedRevision:intent.revision}));}
 function field<K extends keyof ExecutionControlFields>(key:K,value:ExecutionControlFields[K]){setFields(old=>({...old,[key]:value}));}
 const returned=receipt?.deliveryState==='accepted'&&receipt.result?.kind==='entity'?receipt.result.entity:null;
 return <section aria-label={t('owner.octodesk.control.title')}><h4>{t('owner.octodesk.control.title')}</h4><p>{t(`owner.octodesk.control.action.${operation}`)} · <code>{entity?.id??t('owner.octodesk.control.new')}</code>{entity&&' · '+entity.revision}</p><p>{t('owner.octodesk.control.help')}</p>
  {error&&<p role="alert">{error}</p>}
  <button disabled={busy} onClick={()=>void run(query)}>{t('owner.octodesk.control.recover')}</button>
  {!active&&!uncertain&&loaded&&<fieldset disabled={busy}>
   <label>{t('owner.octodesk.control.input')}<textarea value={fields.text} onChange={e=>field('text',e.currentTarget.value)}/></label>
   <label>{t('owner.octodesk.control.name')}<input value={fields.title} onChange={e=>field('title',e.currentTarget.value)}/></label>
   <label>{t('owner.octodesk.control.reason')}<input value={fields.reason} onChange={e=>field('reason',e.currentTarget.value)}/></label>
   {operation.startsWith('plan.')&&<><label>{t('owner.octodesk.control.steps')}<textarea value={fields.steps} onChange={e=>field('steps',e.currentTarget.value)}/></label>{entity?.entityType==='plan'&&<label>{t('owner.octodesk.control.step')}<select value={fields.stepId} onChange={e=>field('stepId',e.currentTarget.value)}><option value="">{t('owner.octodesk.control.choose')}</option>{entity.steps.map(s=><option key={s.stepId} value={s.stepId}>{s.stepId} · {s.summary}</option>)}</select></label>}</>}
   {operation.startsWith('loop.')&&<><label>{t('owner.octodesk.control.conditionTarget')}<input value={fields.conditionTarget} onChange={e=>field('conditionTarget',e.currentTarget.value)}/></label><label>{t('owner.octodesk.control.conditionExpected')}<input value={fields.conditionExpected} onChange={e=>field('conditionExpected',e.currentTarget.value)}/></label></>}
   {operation.endsWith('.append')&&<label>{t('owner.octodesk.control.appendMode')}<select value={fields.appendMode} onChange={e=>field('appendMode',e.currentTarget.value as ExecutionControlFields['appendMode'])}>{(['queued_append','safe_checkpoint_continuation','native_resume']as const).map(mode=><option key={mode} value={mode}>{t(`owner.octodesk.control.${mode}`)}</option>)}</select></label>}
   {newBudgetControls.has(operation)&&<fieldset><legend>{t('owner.octodesk.control.budget')}</legend>{(['maxIterations','maxIdleIterations','maxDurationMs','maxToolCalls']as const).map(key=><label key={key}>{t(`owner.octodesk.control.${key}`)}<input type="number" min={key==='maxToolCalls'||key==='maxIdleIterations'?0:1} step="1" value={fields[key]} onChange={e=>field(key,Number(e.currentTarget.value))}/></label>)}{(['maxTokens','maxCostMicros']as const).map(key=><label key={key}>{t(`owner.octodesk.control.${key}`)}<input inputMode="numeric" value={fields[key]} onChange={e=>field(key,e.currentTarget.value)}/></label>)}
    <label><input type="checkbox" checked={fields.hardCostCap} onChange={e=>field('hardCostCap',e.currentTarget.checked)}/>{t('owner.octodesk.control.hardCostCap')}</label><p>{t('owner.octodesk.control.hardCostCapHelp')}</p>
   </fieldset>}
   {retainedBudgetControls.has(operation)&&<p>{t('owner.octodesk.control.retainedBudgetHelp')}</p>}
   <button onClick={()=>void run(async c=>{const input=buildOwnerControl(connection,operation,entity,fields,Date.now());setUncertain(true);const value=await integration(c,'control.prepare',{input});remember(value);})}>{t('owner.octodesk.control.review')}</button>
  </fieldset>}
  {intent&&<><p>{t('owner.octodesk.query.operation')} <code>{intent.operationId}</code> · {intent.operation} · {intent.state}</p>
   {intent.state==='prepared'&&<><button disabled={busy||uncertain} onClick={()=>void run(preview)}>{t('owner.octodesk.control.previewOriginal')}</button><button disabled={busy||uncertain} onClick={()=>void run(cancel)}>{t('owner.octodesk.control.cancelPrepared')}</button>{intent.preview!==null&&<><pre>{intent.preview}</pre>{strongControls.has(intent.operation)&&!intent.authenticationReady&&<button disabled={busy||uncertain} onClick={()=>void run(authenticate)}>{t('owner.octodesk.control.authenticate')}</button>}<button disabled={busy||uncertain||strongControls.has(intent.operation)&&!intent.authenticationReady} onClick={()=>void run(submit)}>{t('owner.octodesk.control.submit')}</button></>}</>}
   {intent.state==='attempted'&&<p>{t('owner.octodesk.control.submitted')} <code>{intent.effectId}</code></p>}
   {intent.state==='known'&&<p>{t('owner.octodesk.control.known')}</p>}
   {receipt&&<><p>{receipt.deliveryState+' / '+(receipt.executionState??t('owner.octodesk.query.noExecution'))}</p><pre>{JSON.stringify(receipt.result,null,2)}</pre></>}
   {returned&&intent.state==='known'&&<button disabled={busy} onClick={()=>{setIntent(null);setReceipt(null);onEntity(returned);}}>{t('owner.octodesk.control.useReturned')}</button>}
  </>}
 </section>;
}
