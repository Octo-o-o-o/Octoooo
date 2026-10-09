import {useEffect,useId,useRef,useState} from "react";
import type {PersonalKeyRotationResponse,PersonalKeyRotationStatus,PersonalVaultStatus} from "@anyvia/contracts/types";
import type {OwnerClient} from "./client.js";
import "./personal-key-rotation.css";
const endpoint="/v3/owner/personal/key-rotation";
const phases:Record<PersonalKeyRotationStatus["phase"],string>={prepare:"清点资料",rewrap:"生成新密文",verify:"独立校验",activate:"切换密钥",retire:"整理旧材料",complete:"已完成",aborted:"已取消"};
export function PersonalKeyRotation({client,vault,onChanged,blockedByEditor=false}:{client:OwnerClient;vault:PersonalVaultStatus;onChanged():void;blockedByEditor?:boolean}){
 const [status,setStatus]=useState<PersonalKeyRotationStatus|null>(null),[verified,setVerified]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [currentPhrase,setCurrentPhrase]=useState(""),[newPhrase,setNewPhrase]=useState(""),[confirmed,setConfirmed]=useState("");
 const [consent,setConsent]=useState(false),[confirmActivation,setConfirmActivation]=useState(false),[confirmCancel,setConfirmCancel]=useState(false),[confirmRepair,setConfirmRepair]=useState(false);
 const epoch=useRef(0),active=useRef<AbortController|null>(null),changed=useRef(onChanged),prefix=useId();changed.current=onChanged;
 const identity=JSON.stringify([vault.nodeId,vault.ownerId,vault.state,vault.authorityEpoch,vault.vaultGeneration,vault.restrictionSequence,vault.restoreQuarantined]);
 function clearSecrets(){setCurrentPhrase("");setNewPhrase("");setConfirmed("");setConsent(false);setConfirmActivation(false);setConfirmCancel(false);setConfirmRepair(false);}
 function valid(result:PersonalKeyRotationResponse){if(result.rotation&&(result.rotation.nodeId!==vault.nodeId||result.rotation.ownerId!==vault.ownerId))throw new Error("资料身份已改变，请刷新资料后重新读取轮换进度。");return result.rotation;}
 async function refresh(syncParent=false){const ticket=++epoch.current;active.current?.abort();const controller=new AbortController();active.current=controller;clearSecrets();setBusy(true);setVerified(false);setMessage("");setStatus(null);
  try{const result=await client.request<PersonalKeyRotationResponse>(endpoint,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});if(ticket!==epoch.current||controller.signal.aborted||document.hidden)return;setStatus(valid(result));setVerified(true);if(syncParent)changed.current();}catch(error){if(ticket===epoch.current&&!controller.signal.aborted)setMessage(error instanceof Error?error.message:"无法读取轮换进度。");}finally{if(ticket===epoch.current){active.current=null;setBusy(false);}}
 }
 useEffect(()=>{void refresh();const clear=()=>{epoch.current++;active.current?.abort();active.current=null;clearSecrets();setStatus(null);setVerified(false);setBusy(false);setMessage("请重新读取真实进度后继续。");};const hidden=()=>{if(document.hidden)clear();};const unbind=client.onInvalidated(clear);document.addEventListener("visibilitychange",hidden);return()=>{epoch.current++;active.current?.abort();active.current=null;unbind();document.removeEventListener("visibilitychange",hidden);};},[client,identity]);
 function stop(){epoch.current++;active.current?.abort();active.current=null;clearSecrets();setBusy(false);setVerified(false);setMessage("已停止本次等待。服务器可能已经完成当前一批，请重新读取进度核实；不会自动重试。");}
 async function act(action:"prepare"|"advance"|"activate"|"finish"|"cancel"|"repair"){
  if(busy||active.current||!verified||!vault.nodeId||!vault.ownerId||document.hidden)return;
  if(action==="prepare"&&(!consent||blockedByEditor||vault.state!=="unlocked"||vault.restoreQuarantined||newPhrase!==confirmed||newPhrase===currentPhrase))return;
  if(action==="repair"&&(!confirmRepair||status?.phase!=="retire"||status.readyToFinish))return;
  if(action==="activate"&&(!status?.readyToActivate||!confirmActivation)||action==="finish"&&!status?.readyToFinish||action==="cancel"&&!confirmCancel)return;
  const ticket=++epoch.current,controller=new AbortController();active.current=controller;setBusy(true);setMessage("");const expected={nodeId:vault.nodeId,authorityEpoch:vault.authorityEpoch,vaultGeneration:vault.vaultGeneration,restrictionSequence:vault.restrictionSequence};let progress=status;
  try{for(;;){controller.signal.throwIfAborted();if(ticket!==epoch.current||document.hidden)return;
    const body=action==="prepare"?{action,expected,currentPhrase,newPhrase,confirmedNewPhrase:confirmed}:{action,expected,jobId:progress?.jobId,revision:progress?.revision,newPhrase};
    const result=await client.request<PersonalKeyRotationResponse>(endpoint,{method:"POST",body:JSON.stringify(body),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])});if(ticket!==epoch.current||controller.signal.aborted||document.hidden)return;const next=valid(result);if(!next)throw new Error("服务器未返回真实轮换进度。");if(progress&&next.jobId===progress.jobId&&next.revision<=progress.revision)throw new Error("轮换版本没有推进，请重新读取核实。");progress=next;setStatus(next);setVerified(true);
    if(action==="advance"&&!next.readyToActivate&&!next.readyToFinish&&next.phase!=="complete"&&next.phase!=="aborted")continue;
    if(action==="cancel"&&next.phase!=="aborted")continue;break;
   }
   if(ticket!==epoch.current)return;clearSecrets();setMessage(progress?.phase==="complete"?"本节点当前资料密钥轮换已完成。资料库保持锁定，请用新恢复口令显式解锁。":progress?.phase==="aborted"?"未激活的新密钥已取消。原资料仍使用原恢复口令；已收紧的授权不会自动恢复。":"已完成本阶段。请核对真实进度后进行下一步。");
   if(action==="prepare"||action==="activate"||action==="finish"||progress?.phase==="aborted")changed.current();
  }catch(error){if(ticket===epoch.current&&!controller.signal.aborted){clearSecrets();setVerified(false);setMessage(error instanceof Error?error.message:"轮换未完成，请重新读取进度。" );}}
  finally{if(ticket===epoch.current){active.current=null;setBusy(false);}}
 }
 const ongoing=!!status&&!['complete','aborted'].includes(status.phase),byteLength=new TextEncoder().encode(newPhrase).length,phraseValid=byteLength>=12&&byteLength<=1024;
 return <section className="personal-card personal-key-rotation" aria-label="资料库密钥轮换"><h2>轮换资料库密钥</h2>
  <p>更换当前连接的资料节点中，资料、历史版本和附件的加密密钥。处理期间资料访问与行动暂停，已有披露授权、委托和认证会话需要重新核对。</p>
  <p>旧备份、外部平台副本和独立加密的浏览器离线草稿不会一起更换；请分别保留它们的恢复材料。本节点 OS 便利解锁会停用，需要本人另行启用。</p>
  {message?<p role="status">{message}</p>:null}<button className="btn" disabled={busy} onClick={()=>void refresh(true)}>重新读取轮换进度</button>
  {status?<div><p>当前阶段：{status.cancelRequested&&status.phase!=="aborted"?"正在取消并清理暂存材料":phases[status.phase]}{!verified?"（上次读取，尚未重新核实）":""}</p><p>已校验资料 {status.objectsVerified} / {status.objectsStaged}；已复验附件块 {status.filesVerified} / {status.filesStaged}；已整理资料 {status.objectsCompacted}。</p>
   {status.repairActive?<p>正在从保留的原始附件重建：已保存 {status.repairFramesDone} / {status.repairFramesTotal} 块。完整验证与引用切换尚未完成；中断后可重新读取并继续。</p>:null}
   {status.legacySuppressionRetention?<p>为继续阻止已删除来源被重新导入，受保护的旧来源抑制密钥材料仍保留。这不表示所有旧密钥字节已销毁。</p>:null}
   {status.retainedManagedBlobs>0?<p>仍保留 {status.retainedManagedBlobs} 份受管加密文件，当前平台未确认安全移除；不代表离线副本或物理介质已擦除。</p>:null}</div>:null}
  {!ongoing?<form onSubmit={event=>{event.preventDefault();void act("prepare");}}><fieldset disabled={busy||blockedByEditor||!verified||vault.state!=="unlocked"||vault.restoreQuarantined}><legend>开始新的轮换</legend>
   <label htmlFor={prefix+"-old"}>当前恢复口令</label><input id={prefix+"-old"} type="password" autoComplete="off" value={currentPhrase} onChange={event=>setCurrentPhrase(event.target.value)} maxLength={1024}/>
   <label htmlFor={prefix+"-new"}>新的独立恢复口令</label><input id={prefix+"-new"} type="password" autoComplete="new-password" value={newPhrase} onChange={event=>setNewPhrase(event.target.value)} maxLength={1024}/>
   <label htmlFor={prefix+"-repeat"}>再次输入新恢复口令</label><input id={prefix+"-repeat"} type="password" autoComplete="new-password" value={confirmed} onChange={event=>setConfirmed(event.target.value)} maxLength={1024}/>
   <p>需为 12–1024 字节，且不同于当前恢复口令。请先保存在你可独立取得的安全位置。</p>
   <label className="personal-check"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)}/><span>我已独立保存新恢复口令，并理解资料暂停、授权失效和旧副本保留的影响。</span></label>
   <button className="btn" type="submit" disabled={!consent||!phraseValid||newPhrase!==confirmed||newPhrase===currentPhrase}>确认准备轮换</button>
  </fieldset>{blockedByEditor?<p>请先保存或清空当前资料编辑，完成草稿核对后再开始轮换。</p>:null}{vault.state!=="unlocked"?<p>开始新轮换前，请先本人解锁资料库。</p>:null}{vault.restoreQuarantined?<p>恢复隔离尚未解除，不能开始新轮换。</p>:null}</form>:<div>
   <label htmlFor={prefix+"-resume"}>本次轮换的新恢复口令</label><input id={prefix+"-resume"} type="password" autoComplete="off" disabled={busy} value={newPhrase} onChange={event=>setNewPhrase(event.target.value)} maxLength={1024}/>
   <p>继续时重新证明恢复材料；刷新、隐藏页面或断开身份后不会自动处理。</p>
   {!status!.readyToActivate&&!status!.readyToFinish?<button className="btn" disabled={busy||!verified||!phraseValid} onClick={()=>void act("advance")}>{status!.cancelRequested?"继续取消与清理":"处理至本阶段校验完成"}</button>:null}
   {status!.readyToActivate?<><label className="personal-check"><input type="checkbox" disabled={busy} checked={confirmActivation} onChange={event=>setConfirmActivation(event.target.checked)}/><span>我已核对独立校验结果，确认切换到新密钥；切换后只能继续整理，不能退回旧密钥。</span></label><button className="btn" disabled={busy||!verified||!phraseValid||!confirmActivation} onClick={()=>void act("activate")}>确认切换新密钥</button></>:null}
   {status!.phase==="retire"&&!status!.readyToFinish?<><p>如果当前附件校验失败，可显式从尚未退休的原始附件重建。每次开始都会生成独立文件代与新密钥，不覆盖损坏文件，也不会恢复旧行动授权。原始材料本身损坏时会拒绝完成；外部备份恢复需另行处理。</p><label className="personal-check"><input type="checkbox" disabled={busy} checked={confirmRepair} onChange={event=>setConfirmRepair(event.target.checked)}/><span>我确认从保留的原始附件开始新的重建尝试；已有未完成尝试将停止，暂存文件保留至核对清理。</span></label><button className="btn" disabled={busy||!verified||!phraseValid||!confirmRepair} onClick={()=>void act("repair")}>{status!.repairActive?"重新开始附件重建":"从保留的原始附件重建"}</button></>:null}
   {status!.readyToFinish?<button className="btn" disabled={busy||!verified||!phraseValid} onClick={()=>void act("finish")}>确认完成轮换并保持锁定</button>:null}
   {['prepare','rewrap','verify'].includes(status!.phase)&&!status!.cancelRequested?<><label className="personal-check"><input type="checkbox" disabled={busy} checked={confirmCancel} onChange={event=>setConfirmCancel(event.target.checked)}/><span>放弃尚未激活的新密钥，清理本次暂存材料并保留原资料。</span></label><button className="btn" disabled={busy||!verified||!phraseValid||!confirmCancel} onClick={()=>void act("cancel")}>确认取消未激活轮换</button></>:null}
  </div>}
  {busy?<button className="btn" onClick={stop}>停止本次处理</button>:null}
 </section>;
}
