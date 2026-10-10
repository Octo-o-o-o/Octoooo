import {useEffect,useRef,useState} from "react";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {OwnerClient} from "./client.js";
interface Permission{id:string;revision:number;label:string;expiresAt:number;state:string}
interface Policy{id:string;revision:number;permissionId:string;permissionRevision:number;state:"active"|"revoked";expiresAt:number;quarantined?:boolean;upload:{mimeTypes:string[];maxItems:number;maxItemBytes:number;maxTotalBytes:number}}
interface Page{policies:Policy[];nextCursor:{after:string;snapshot:string}|null}
/** Receives only the original rendered boundary, never upgrades a stale operation. */
export function PersonalDeviceMediaPanel({client,spaceId,expected,permissions}:{client:OwnerClient;spaceId:string;expected:PersonalWriteBoundary;permissions:Permission[]}){
 const [rows,setRows]=useState<Policy[]>([]),[cursor,setCursor]=useState<Page['nextCursor']>(null),[chosen,setChosen]=useState(''),[maxKiB,setMaxKiB]=useState('512'),[items,setItems]=useState('1'),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[history,setHistory]=useState<{id:string;versions:Policy[];nextBeforeRevision:number|null}|null>(null);
 const lifetime=JSON.stringify([spaceId,expected]),alive=useRef(true),request=useRef(0),cancel=useRef(new AbortController());
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;request.current++;cancel.current.abort();};},[]);
 const post=<T,>(value:object)=>client.request<T>('/v3/owner/personal/device-media',{method:'POST',body:JSON.stringify({...value,expected}),signal:cancel.current.signal});
 async function run(work:(id:number)=>Promise<void>){if(busy)return;const id=++request.current;setBusy(true);setError('');try{await work(id);}catch(e){if(alive.current&&id===request.current)setError(e instanceof Error?e.message:'媒体权限不可用');}finally{if(alive.current&&id===request.current)setBusy(false);}}
 const current=(id:number)=>alive.current&&id===request.current;
 async function list(id:number,after:Page['nextCursor']=null){const p=await post<Page>({action:'list',spaceId,...(after?{cursor:after}:{})});if(current(id)){setRows(old=>after?[...old,...p.policies]:p.policies);setCursor(p.nextCursor);}}
 useEffect(()=>{void run(id=>list(id));},[lifetime]);
 const permission=permissions.find(p=>p.id===chosen),size=Number(maxKiB)*1024,count=Number(items),valid=permission?.state==='active'&&permission.expiresAt>Date.now()&&Number.isSafeInteger(size)&&size>=1024&&size<=16*1024*1024&&Number.isSafeInteger(count)&&count>=1&&count<=8&&size*count<=32*1024*1024;
 return <section aria-label="设备媒体上传权限"><h3>图片上传与披露分开确认</h3><p>此处只允许设备将已去除定位等元数据的 JPEG / PNG 上传到本节点加密保存。就绪不会触发 OCR、转写或发给 Agent。上传后还需为精确版本分别登记处理授权与接收方披露授权，再由原任务明确发送；不自动授权历史记忆。</p>
 <label>原设备输入许可<select aria-label="原设备输入许可" disabled={busy} value={chosen} onChange={e=>{setChosen(e.target.value);setConfirm(false);}}><option value="">选择原许可</option>{permissions.filter(p=>p.state==='active').map(p=><option key={p.id} value={p.id}>{p.label} · v{p.revision}</option>)}</select></label>
 <label>单张上限 KiB<input disabled={busy} type="number" min="1" max="16384" value={maxKiB} onChange={e=>{setMaxKiB(e.target.value);setConfirm(false);}}/></label>
 <label>最多图片数<input disabled={busy} type="number" min="1" max="8" value={items} onChange={e=>{setItems(e.target.value);setConfirm(false);}}/></label>
 <p>上传总上限 {Number.isFinite(size*count)?size*count:0} 字节；期限不超过原输入许可。实际模型请求仍受 1 MiB 编码上限与原费用授权限制，不能发送时会拒绝整次请求，不会悄悄删图只发文字。</p>
 <label><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/>只批准上述设备、原许可及图片范围的上传</label>
 <button disabled={busy||!valid||!confirm} onClick={()=>void run(async id=>{await post({action:'grant',input:{id:crypto.randomUUID(),permissionId:permission!.id,permissionRevision:permission!.revision,expiresAt:permission!.expiresAt,upload:{mimeTypes:['image/jpeg','image/png'],maxItems:count,maxItemBytes:size,maxTotalBytes:size*count}}});if(current(id)){setConfirm(false);await list(id);}})}>登记图片上传许可</button>
 <ul>{rows.map(p=><li key={p.id}>原输入 {p.permissionId} · 上传许可 v{p.revision} · {p.quarantined?'恢复隔离':p.state} · {p.upload.maxItemBytes} 字节/张 · 到期 {new Date(p.expiresAt).toLocaleString()}<button disabled={busy||p.state!=='active'} onClick={()=>void run(async id=>{await post({action:'revoke',id:p.id,revision:p.revision});await list(id);})}>撤销此上传许可</button><button disabled={busy} onClick={()=>void run(async id=>{const h=await post<NonNullable<typeof history>>({action:'history',id:p.id});if(current(id))setHistory(h);})}>查看上传授权历史</button></li>)}</ul>
 {cursor&&<button disabled={busy} onClick={()=>void run(id=>list(id,cursor))}>下一页上传许可</button>}
 {history&&<div aria-label="上传授权历史">{history.versions.map(v=><p key={v.revision}>版本 {v.revision} · {v.state} · {v.upload.maxItemBytes} 字节/张；历史不是当前授权。</p>)}{history.nextBeforeRevision&&<button disabled={busy} onClick={()=>void run(async id=>{const h=await post<NonNullable<typeof history>>({action:'history',id:history.id,beforeRevision:history.nextBeforeRevision});if(current(id))setHistory(old=>old&&old.id===h.id?{...h,versions:[...old.versions,...h.versions]}:h);})}>更早上传授权</button>}</div>}
 <p>撤销会中止后续上传与尚未交出的字节；不能撤回接收方已经获得的内容，未知在途配额不因此返还。</p><p role="status">{busy?'核对原上传范围…':error}</p></section>;
}
