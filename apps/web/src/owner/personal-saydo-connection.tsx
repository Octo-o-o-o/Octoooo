import {useEffect,useRef,useState} from 'react';
import type {PersonalConnection,PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {OwnerClient} from './client.js';

interface PublicIdentity {installationId:string;connectionId:string;connectionEpoch:number;instanceId:string;publicKey:string;publicKeyDigest:string}
interface PeerState {revision:number;descriptorDigest:string;publicKeyDigest:string;state:'configured';taskCapability:'not_verified'}
/** 仅交换公开配对材料；任何任务能力由后续真实业务往返独立验证。 */
export function SaydoConnection({client,connection,expected,disabled}:{client:OwnerClient;connection:PersonalConnection;expected:PersonalWriteBoundary;disabled:boolean}){
 const [identity,setIdentity]=useState<PublicIdentity|null>(null),[peer,setPeer]=useState<PeerState|null>(null);
 const [publicKey,setPublicKey]=useState(''),[descriptor,setDescriptor]=useState(''),[peerRevision,setPeerRevision]=useState(0);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const active=useRef(true),pending=useRef(false),controllers=useRef(new Set<AbortController>());
 useEffect(()=>{active.current=true;return()=>{active.current=false;for(const c of controllers.current)c.abort();controllers.current.clear();};},[]);
 const paused=['paused','removed'].includes(connection.state);
 async function request<T>(action:string,extra:Record<string,unknown>={}):Promise<T>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);controllers.current.add(controller);
  try{const result=await client.request<T>('/v3/owner/personal/connections/saydo',{method:'POST',signal:controller.signal,body:JSON.stringify({action,spaceId:connection.spaceId,id:connection.id,revision:connection.revision,expected,...extra})});if(!active.current)throw Error('原连接页面已关闭');return result;}finally{clearTimeout(timer);controllers.current.delete(controller);}
 }
 async function run(work:()=>Promise<void>){if(pending.current||disabled)return;pending.current=true;setBusy(true);setError('');setMessage('');try{await work();}catch(e){if(active.current)setError(String(e));}finally{pending.current=false;if(active.current)setBusy(false);}}
 return <section aria-label={'SayDo 配对 '+connection.label}><h4>与这台电脑上的 SayDo 配对</h4>
 <p>先准备 Anyvia 公钥，在 SayDo 的个人节点连接中登记，再带回该连接的公开配对信息。只交换公钥，不需要密码或私钥。</p>
 <fieldset disabled={disabled||busy||paused}><legend>公开身份</legend><button onClick={()=>void run(async()=>{setIdentity(await request<PublicIdentity>('prepare'));})}>准备或查看 Anyvia 公钥</button>
 {identity&&<><label>Anyvia 公钥<textarea aria-label="Anyvia 公钥" readOnly value={identity.publicKey} rows={4}/></label><p>公钥指纹：{identity.publicKeyDigest}</p><details><summary>供 SayDo 登记的节点信息</summary><p>节点：{expected.nodeId}</p><p>安装身份：{identity.installationId}</p></details></>}
 <button onClick={()=>void run(async()=>{const value=await request<PeerState>('state');setPeer(value);setPeerRevision(value.revision);})}>查看已保存的 SayDo 登记</button></fieldset>
 {peer&&<p>已保存对端公钥指纹：{peer.publicKeyDigest}。登记版本 {peer.revision}；尚未验证任务能力。</p>}
 <details><summary>手动导入 SayDo 公开配对信息</summary><p>使用 SayDo 为同一连接导出的公钥和监听信息。重新启动 SayDo 后可更新监听信息；更换对端身份需要重新添加连接。</p>
 <fieldset disabled={disabled||busy||paused}><legend>核对并保存对端</legend><label>SayDo 公钥<textarea aria-label="SayDo 公钥" value={publicKey} maxLength={1024} rows={4} onChange={e=>setPublicKey(e.target.value)}/></label><label>SayDo 监听信息<textarea aria-label="SayDo 监听信息" value={descriptor} maxLength={8192} rows={6} onChange={e=>setDescriptor(e.target.value)}/></label>
 <label>当前登记版本<input type="number" min={0} step={1} value={peerRevision} onChange={e=>setPeerRevision(Number(e.target.value))}/></label><p>首次登记为 0；更新前请先读取已保存登记。</p>
 <button disabled={!publicKey.trim()||!descriptor.trim()||!Number.isSafeInteger(peerRevision)||peerRevision<0} onClick={()=>void run(async()=>{const value=await request<{revision:number}>('register',{peerRevision,publicKey:publicKey.trim(),descriptor:JSON.parse(descriptor)});setPeerRevision(value.revision);setPeer(null);setPublicKey('');setDescriptor('');setMessage('对端登记已保存。请使用连接卡片上的检测按钮核对真实握手。');})}>保存这一个 SayDo 对端</button></fieldset></details>
 {paused&&<button disabled={disabled||busy} onClick={()=>void run(async()=>{const value=await request<{erased:number;remoteRevocation:'not_confirmed'}>('erase');setIdentity(null);setPeer(null);setMessage(`已擦除 ${value.erased} 份本机受保护密钥；远端撤销尚未确认。`);})}>擦除此连接留存的本机密钥</button>}
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 </section>;
}
