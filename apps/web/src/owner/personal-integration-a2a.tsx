import {useEffect,useRef,useState} from 'react';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {IntegrationOperation} from '@anyvia/contracts/integration';
import type {PersonalA2ACredentialInput,PersonalA2ACredentialView,PersonalA2AOwnerResult,PersonalExecutionSession,PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';
import type {OwnerClient} from './client.js';
import {t} from '../shared/i18n.js';
import {personalA2AResponse,personalA2APublicKeyThumbprint} from './personal-a2a-response.js';

/** Original Owner preparation only; a prepared token is not an active client. */
export function PersonalIntegrationA2A({client,expected,session,connection}:{client:OwnerClient;expected:PersonalWriteBoundary;session:PersonalExecutionSession;connection:PersonalIntegrationPairingStatus}){
 const [items,setItems]=useState<PersonalA2ACredentialView[]>([]),[loaded,setLoaded]=useState(false),[name,setName]=useState(''),[clientId,setClientId]=useState(''),[key,setKey]=useState<PersonalA2ACredentialInput['publicKey']|null>(null),[operations,setOperations]=useState<IntegrationOperation[]>([]),[minutes,setMinutes]=useState(60),[tokens,setTokens]=useState('256'),[cost,setCost]=useState('1000'),[confirmed,setConfirmed]=useState(false),[draft,setDraft]=useState<PersonalA2ACredentialInput|null>(null),[result,setResult]=useState<Extract<PersonalA2AOwnerResult,{kind:'a2a_credential_prepared'}>|null>(null),[uncertain,setUncertain]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [keyThumbprint,setKeyThumbprint]=useState('');
 const secret=useRef<Extract<PersonalA2AOwnerResult,{kind:'a2a_credential_prepared'}>|null>(null);
 function rememberResult(value:typeof result){secret.current=value;setResult(value);}
 const lifetime=useRef<AbortController|null>(null),inflight=useRef(false);
 const pending=useRef<{action:'prepare';input:PersonalA2ACredentialInput}|{action:'revoke';id:string;revision:number}|null>(null);
 const current=(c:AbortController)=>!c.signal.aborted&&lifetime.current===c;
 async function request(c:AbortController,action:string,fields:Record<string,unknown>={}):Promise<PersonalA2AOwnerResult>{return client.request('/v3/owner/personal/execution',{method:'POST',body:JSON.stringify({action:'integration.a2a.'+action,expected,csrf:session.csrf,...fields}),signal:c.signal});}
 async function refresh(c:AbortController){
  const value=await request(c,'list',{connectionId:connection.connectionId});if(!current(c))return;if(value.kind!=='a2a_credentials')throw Error(t('owner.execution.changed'));setItems(value.items);setLoaded(true);
  if(secret.current&&!currentSecret(secret.current,value.items))rememberResult(null);
  const original=pending.current;
  if(original?.action==='prepare'){
   const credential=value.items.find(v=>v.id===original.input.id);
   if(credential){const observed={kind:'a2a_credential_prepared' as const,credential,token:null};
    if(await personalA2AResponse(observed,{action:'integration.a2a.prepare',input:original.input})&&current(c)&&pending.current===original){rememberResult(observed);setUncertain(false);pending.current=null;}
   }
  }else if(original?.action==='revoke'&&value.items.some(v=>v.id===original.id&&v.state==='revoked'&&v.revision>=original.revision+1)){
   pending.current=null;setUncertain(false);rememberResult(null);
  }
 }
 useEffect(()=>{
  const c=new AbortController();lifetime.current=c;inflight.current=false;pending.current=null;setItems([]);setLoaded(false);setName('');setClientId('');setKey(null);setKeyThumbprint('');setOperations([]);setConfirmed(false);setDraft(null);rememberResult(null);setUncertain(false);setError('');setBusy(false);
  const off=client.onInvalidated(()=>{c.abort();setItems([]);setKey(null);rememberResult(null);setDraft(null);setLoaded(false);});
  void refresh(c).catch(e=>{if(current(c))setError(String(e));});
  return()=>{c.abort();off();};
 },[client,expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence,session.actorId,session.deviceId,session.csrf,session.strongAuthAt,connection.connectionId]);
 async function run(action:(c:AbortController)=>Promise<void>){const c=lifetime.current;if(!c||!current(c)||inflight.current)return;inflight.current=true;setBusy(true);setError('');try{await action(c);}catch(e){if(current(c))setError(String(e));}finally{if(current(c)){inflight.current=false;setBusy(false);}}}
 async function readKey(c:AbortController,file:File){
  setKey(null);setKeyThumbprint('');setConfirmed(false);if(file.size>4096)throw Error(t('owner.a2a.invalidKey'));
  const v:unknown=JSON.parse(await file.text());if(!current(c))return;
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error(t('owner.a2a.invalidKey'));const k=v as Record<string,unknown>;
  if(Object.keys(k).length!==4||Object.keys(k).some(n=>!['kty','crv','x','y'].includes(n))||k.kty!=='EC'||k.crv!=='P-256'||typeof k.x!=='string'||typeof k.y!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(k.x)||!/^[A-Za-z0-9_-]{43}$/.test(k.y))throw Error(t('owner.a2a.invalidKey'));
  await crypto.subtle.importKey('jwk',k,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);const thumbprint=await personalA2APublicKeyThumbprint(k);if(current(c)){setKey({kty:'EC',crv:'P-256',x:k.x,y:k.y});setKeyThumbprint(thumbprint);}
 }
 async function prepare(c:AbortController){
  if(duplicate||!key||!confirmed||!connection.workspaceId||!operations.length||!name.trim()||!clientId.trim()||!Number.isSafeInteger(minutes)||minutes<1||minutes>10080||!/^\d+$/.test(tokens)||!/^\d+$/.test(cost))throw Error(t('owner.octodesk.limitsInvalid'));
  const input:PersonalA2ACredentialInput={id:crypto.randomUUID(),clientId,name,connectionId:connection.connectionId,workspaceId:connection.workspaceId,publicKey:key,operations,budget:{maxIterations:1,maxIdleIterations:1,maxDurationMs:60000,maxTokens:tokens,maxCostMicros:cost,maxToolCalls:0,maxParallel:1,hardCostCap:false},commandTtlMs:30000,expiresAt:Math.min(Date.now()+minutes*60000,connection.grantExpiresAt)};
  pending.current={action:'prepare',input};setDraft(input);setUncertain(true);
  const value=await request(c,'prepare',{input});if(!current(c))return;
  if(value.kind!=='a2a_credential_prepared')throw Error(t('owner.execution.changed'));
  pending.current=null;rememberResult(value);setUncertain(false);setItems(old=>[...old.filter(v=>v.id!==value.credential.id),value.credential]);
 }
 async function revoke(c:AbortController,item:PersonalA2ACredentialView){
  rememberResult(null);pending.current={action:'revoke',id:item.id,revision:item.revision};setUncertain(true);const value=await request(c,'revoke',{connectionId:connection.connectionId,id:item.id,expectedRevision:item.revision});if(!current(c))return;
  if(value.kind!=='a2a_credentials')throw Error(t('owner.execution.changed'));pending.current=null;setUncertain(false);rememberResult(null);setItems(old=>old.map(v=>value.items.find(n=>n.id===v.id)??v));
 }
 function currentSecret(value:NonNullable<typeof result>,rows=items){
  const record=rows.find(v=>v.id===value.credential.id),now=Date.now();
  return connection.state==='active'&&connection.originalGrantState==='active'&&connection.grantExpiresAt>now&&!!record&&record.state==='prepared'&&record.expiresAt>now&&record.revision===value.credential.revision&&record.credentialEpoch===value.credential.credentialEpoch&&record.connectionEpoch===value.credential.connectionEpoch&&record.jkt===value.credential.jkt;
 }
 useEffect(()=>{
  if(!result)return;if(!currentSecret(result)){rememberResult(null);return;}
  const timeout=setTimeout(()=>{if(secret.current===result)rememberResult(null);},Math.max(0,Math.min(result.credential.expiresAt,connection.grantExpiresAt)-Date.now()));
  return()=>clearTimeout(timeout);
 },[result,items,connection.state,connection.originalGrantState,connection.grantExpiresAt]);
 async function download(c:AbortController){
  await refresh(c);const value=secret.current;
  // Last synchronous guard after the fresh Original list and before Blob/write.
  if(!current(c)||pending.current||uncertain||!value?.token||!currentSecret(value))return;
  const url=URL.createObjectURL(new Blob([JSON.stringify({credential:value.credential,token:value.token})+'\n'],{type:'application/json'})),a=document.createElement('a');try{a.href=url;a.download='anyvia-a2a-'+value.credential.id+'.json';a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),0);}
 }
 const scope=connection.file?.proposal.body,available=scope?.operations??[],duplicate=items.some(v=>v.state!=='revoked'&&(v.clientId===clientId||!!keyThumbprint&&v.jkt===keyThumbprint)),canPrepare=loaded&&connection.originalGrantState==='active'&&connection.state==='active'&&!!connection.workspaceId;
 return <section aria-label={t('owner.a2a.title')}><h4>{t('owner.a2a.title')}</h4><p>{t('owner.a2a.help')}</p>
  {error&&<p role="alert">{error}</p>}{uncertain&&<p role="status">{t('owner.a2a.unknown')}</p>}
  <button disabled={busy} onClick={()=>void run(refresh)}>{t('owner.a2a.refresh')}</button>
  <ul>{items.map(item=><li key={item.id}><strong>{item.name}</strong> · {t(`owner.a2a.state.${item.state}`)} · <code>{item.id}</code><p>{item.endpoint} · {item.workspace.id} · {new Date(item.expiresAt).toLocaleString()}</p><p>{t('owner.a2a.fingerprint')} <code>{item.jkt}</code></p><button disabled={busy||uncertain||item.state==='revoked'} onClick={()=>void run(c=>revoke(c,item))}>{t('owner.a2a.revoke')}</button></li>)}</ul>
  <fieldset disabled={busy||!canPrepare||!!draft||uncertain}><legend>{t('owner.a2a.prepare')}</legend>
   <label>{t('owner.a2a.name')}<input value={name} onChange={e=>setName(e.currentTarget.value)}/></label><label>{t('owner.a2a.clientId')}<input value={clientId} onChange={e=>setClientId(e.currentTarget.value)}/></label>
   <label>{t('owner.a2a.publicKey')}<input type="file" accept="application/json,.json" onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void run(c=>readKey(c,file));}}/></label>{key&&<p>{t('owner.a2a.keyLoaded')}</p>}
   <fieldset><legend>{t('owner.a2a.operations')}</legend>{available.map(op=><label key={op}><input type="checkbox" checked={operations.includes(op)} onChange={()=>setOperations(old=>old.includes(op)?old.filter(v=>v!==op):[...old,op])}/>{op}</label>)}</fieldset>
   <label>{t('owner.a2a.minutes')}<input type="number" min="1" max="10080" value={minutes} onChange={e=>setMinutes(Number(e.currentTarget.value))}/></label><label>{t('owner.octodesk.control.maxTokens')}<input inputMode="numeric" value={tokens} onChange={e=>setTokens(e.currentTarget.value)}/></label><label>{t('owner.octodesk.control.maxCostMicros')}<input inputMode="numeric" value={cost} onChange={e=>setCost(e.currentTarget.value)}/></label>
   {duplicate&&<p role="status">{t('owner.a2a.existing')}</p>}<p>{t('owner.a2a.budget')}</p><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.currentTarget.checked)}/>{t('owner.a2a.confirm')}</label><button disabled={duplicate||!key||!confirmed||!operations.length} onClick={()=>void run(prepare)}>{t('owner.a2a.prepare')}</button>
  </fieldset>
  {draft&&<p>{t('owner.a2a.operation')} <code>{draft.id}</code></p>}
  {result&&<div role="status"><p>{t('owner.a2a.state.prepared')}</p><p>{result.token?t('owner.a2a.secretOnce'):t('owner.a2a.secretUnavailable')}</p>{result.token&&currentSecret(result)&&<button disabled={busy||uncertain} onClick={()=>void run(download)}>{t('owner.a2a.download')}</button>}<button onClick={()=>rememberResult(null)}>{t('owner.a2a.hide')}</button></div>}
 </section>;
}
