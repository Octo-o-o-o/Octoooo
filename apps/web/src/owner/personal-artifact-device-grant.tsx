import {useEffect,useRef,useState} from 'react';
import type {PersonalArtifactVersion,PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {OwnerClient} from './client.js';
interface Grant{id:string;revision:number;state:'active'|'revoked';artifactId:string;versionId:string;expiresAt:number}
/** Mount with key=version.id + workspace lifetime; a source change destroys the disclosure consent. */
export function PersonalArtifactDeviceGrant({client,version,expected}:{client:OwnerClient;version:PersonalArtifactVersion;expected:PersonalWriteBoundary}){
 const [deviceId,setDeviceId]=useState(''),[hours,setHours]=useState('24'),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[grants,setGrants]=useState<Grant[]>([]);
 const serial=useRef(0),alive=useRef(true),active=useRef<AbortController|null>(null),pending=useRef<object|null>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;serial.current++;active.current?.abort();};},[]);
 const scope=JSON.stringify([version.id,version.sha256,expected]);
 useEffect(()=>{serial.current++;active.current?.abort();setConsent(false);setGrants([]);setBusy(false);pending.current=null;},[scope]);
 async function run(action:(signal:AbortSignal)=>Promise<string>){if(busy)return;const ticket=++serial.current,controller=new AbortController();active.current=controller;setBusy(true);setMessage('');try{const result=await action(controller.signal);if(alive.current&&ticket===serial.current)setMessage(result);}catch(e){if(alive.current&&ticket===serial.current)setMessage((e instanceof Error?e.message:'请求失败')+'；请先读取现有授权核对，不能根据超时判断已授权。');}finally{if(alive.current&&ticket===serial.current){setBusy(false);setConsent(false);}}}
 const post=<T,>(body:object,signal:AbortSignal)=>client.request<T>('/v3/owner/personal/device-artifacts',{method:'POST',signal,body:JSON.stringify({...body,expected})});
 const validHours=Number.isInteger(Number(hours))&&Number(hours)>=1&&Number(hours)<=168;
 return <details><summary>将这个精确版本共享给手机或平板</summary><p>只授予原文件版本读取；不包含批准、验收、编辑、Agent 外发或后续版本。最多16MiB，手表不接收成果正文。</p>
 <label>已配对设备标识<input value={deviceId} maxLength={128} disabled={busy||pending.current!==null} onChange={e=>{setDeviceId(e.target.value);setConsent(false);setGrants([]);}}/></label><p>在“设备”页核对并复制目标设备标识。</p>
 <label>有效小时数（最多168）<input type="number" min={1} max={168} value={hours} disabled={busy||pending.current!==null} onChange={e=>{setHours(e.target.value);setConsent(false);}}/></label>
 <p>原版本 {version.id} · SHA256 {version.sha256} · {version.byteLength} 字节</p>
 <label><input type="checkbox" disabled={busy} checked={consent} onChange={e=>setConsent(e.target.checked)}/>我确认把这一个版本的完整文件内容共享给该设备</label>
 <button disabled={busy||!consent||!deviceId.trim()||!validHours||version.byteLength>16777216} onClick={()=>void run(async signal=>{pending.current??={clientId:crypto.randomUUID(),spaceId:version.spaceId,deviceId,artifactId:version.artifactId,versionId:version.id,sha256:version.sha256,expiresAt:Date.now()+Number(hours)*3600000};await post({action:'grant',input:pending.current},signal);pending.current=null;return '已授予这一版本；请在手机或平板主动读取授权目录。';})}>{pending.current?'核对并重试同一授权标识':'授予这一精确版本读取'}</button>
 <button disabled={busy||!deviceId.trim()} onClick={()=>void run(async signal=>{const result=await post<{grants:Grant[]}>({action:'list',deviceId},signal);if(!signal.aborted)setGrants(result.grants);return '已读取此设备的精确成果授权。';})}>读取此设备的现有授权</button>
 <ul>{grants.filter(g=>g.artifactId===version.artifactId).map(g=><li key={g.id}>版本 {g.versionId} · {g.state} · {new Date(g.expiresAt).toLocaleString()}<button disabled={busy||g.state==='revoked'} onClick={()=>void run(async signal=>{await post({action:'revoke',id:g.id,revision:g.revision},signal);if(!signal.aborted)setGrants(old=>old.map(v=>v.id===g.id?{...v,state:'revoked',revision:v.revision+1}:v));return '已撤销后续读取；已被查看的内容无法收回。';})}>撤销这个版本读取</button></li>)}</ul>
 <p role="status">{message}</p></details>;
}
