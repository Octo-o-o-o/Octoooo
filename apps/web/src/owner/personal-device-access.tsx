import {useEffect,useRef,useState} from "react";
import type {PersonalCaseList,PersonalVaultStatus,PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {OwnerClient} from "./client.js";
import type {Device} from "./devices.js";
import {usePersonalWorkspace,workspaceLifetime} from "./personal-workspace.js";
interface Grant{id:string;deviceId:string;revision:number;state:"active"|"revoked";expiresAt:number;cases:Array<{caseId:string;label:string}>}
interface Row{grant:Grant;quarantined:boolean}
export function PersonalDeviceAccessPanel({client,devices}:{client:OwnerClient;devices:Device[]}){
 const workspace=usePersonalWorkspace(),status=workspace?.status;
 return <section aria-label="设备资料共享"><h2>明确共享给设备的摘要</h2><p>设备配对不授予个人资料权限。手表和其他屏幕仅显示你写下的公开摘要标签、事项状态与版本，不能批准、执行或读取原始正文。</p>
 {!workspace||!status?.nodeId||status.state!=="unlocked"||status.restoreQuarantined||!workspace.spaceId?<p>请在可信设备解锁资料库、完成恢复核对并选择空间。</p>:<DeviceScope key={workspaceLifetime(status)+workspace.spaceId} client={client} devices={devices} status={status} spaceId={workspace.spaceId}/>}</section>;
}
function DeviceScope({client,devices,status,spaceId}:{client:OwnerClient;devices:Device[];status:PersonalVaultStatus;spaceId:string}){
 const [device,setDevice]=useState(""),[cases,setCases]=useState<PersonalCaseList["cases"]>([]),[next,setNext]=useState<string|null>(null),[selected,setSelected]=useState(""),[label,setLabel]=useState(""),[hours,setHours]=useState("24"),[rows,setRows]=useState<Row[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false);
 const [notifyUpdates,setNotifyUpdates]=useState(false);
 const serial=useRef(0),controller=useRef(new AbortController()),alive=useRef(true);
 const expected:PersonalWriteBoundary={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;serial.current++;controller.current.abort();};},[]);
 async function post<T>(body:object){return client.request<T>("/v3/owner/personal/device-access",{method:"POST",body:JSON.stringify({...body,expected}),signal:controller.current.signal});}
 async function run(action:(id:number)=>Promise<void>){if(busy)return;const id=++serial.current;setBusy(true);setError("");try{await action(id);}catch(e){if(alive.current&&id===serial.current){setRows([]);setConfirm(false);setError(e instanceof Error?e.message:"请求失败");}}finally{if(alive.current&&id===serial.current)setBusy(false);}}
 const current=(id:number)=>alive.current&&id===serial.current;
 async function listCases(id:number,cursor?:string){const q=new URLSearchParams({spaceId,...(cursor?{cursor}:{})});const result=await client.request<PersonalCaseList>("/v3/owner/personal/cases?"+q,{signal:controller.current.signal});if(current(id)){setCases(old=>cursor?[...old,...result.cases]:result.cases);setNext(result.nextCursor);}}
 useEffect(()=>{void run(id=>listCases(id));},[]);
 async function reload(id:number,deviceId=device){const result=await post<{grants:Row[]}>({action:"list",deviceId});if(current(id))setRows(result.grants);}
 return <div><label>接收设备<select disabled={busy} value={device} onChange={e=>{const value=e.target.value;setDevice(value);setRows([]);setConfirm(false);if(value)void run(id=>reload(id,value));}}><option value="">请选择已配对设备</option>{devices.filter(d=>!d.revoked_at).map(d=><option key={d.id} value={d.id}>{d.label} · {d.id}</option>)}</select></label>
 <label>当前空间的事项<select disabled={busy} value={selected} onChange={e=>{setSelected(e.target.value);setLabel("");setConfirm(false);}}><option value="">选择事项</option>{cases.map(c=><option key={c.id} value={c.id}>{c.rawStatement.slice(0,80)}</option>)}</select></label>{next&&<button disabled={busy} onClick={()=>void run(id=>listCases(id,next))}>加载更多事项</button>}
 <label>你同意在该设备显示的标签<input maxLength={128} disabled={busy} value={label} onChange={e=>{setLabel(e.target.value);setConfirm(false);}}/></label><label>有效小时数（最多720）<input type="number" min={1} max={720} disabled={busy} value={hours} onChange={e=>{setHours(e.target.value);setConfirm(false);}}/></label>
 <label><input type="checkbox" checked={notifyUpdates} disabled={busy} onChange={e=>{setNotifyUpdates(e.target.checked);setConfirm(false);}}/>另允许这项摘要变化时发送通用通知（通知服务商会观察设备与时间，不含事项标签或正文）。系统通知许可和真实推送配置仍须独立具备。</label>
 <label><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/>我确认将上面的标签、事项状态和版本共享给所选设备；资料正文、硬规则和行动权限不在范围内。</label>
 <button disabled={busy||!device||!selected||!label.trim()||!confirm||!Number.isInteger(Number(hours))||Number(hours)<1||Number(hours)>720} onClick={()=>void run(async id=>{await post({action:"grant",input:{clientId:crypto.randomUUID(),spaceId,deviceId:device,cases:[{caseId:selected,label}],expiresAt:Date.now()+Number(hours)*3600000,notifyUpdates}});if(current(id)){setLabel("");setConfirm(false);await reload(id);}})}>授予此项只读摘要</button>
 <p>锁定、恢复、设备重新配对或资料边界变化后旧授权会停止读取，需重新明确授权。撤销立即阻止新读取；已显示的内容无法从接收者记忆中收回。</p>
 <ul>{rows.map(({grant:g,quarantined})=><li key={g.id}>{g.cases.map(c=>c.label).join("；")} · {quarantined?"恢复隔离":g.state==="revoked"?"已撤销":g.expiresAt<=Date.now()?"已过期":"已授权"} · {new Date(g.expiresAt).toLocaleString()}<button disabled={busy||g.state==="revoked"} onClick={()=>void run(async id=>{await post({action:"revoke",id:g.id,revision:g.revision});await reload(id);})}>撤销摘要读取</button></li>)}</ul><p role="status">{busy?"正在核对当前授权…":error}</p></div>;
}
