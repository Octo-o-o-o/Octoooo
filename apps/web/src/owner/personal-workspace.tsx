import {createContext,useCallback,useContext,useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import type {PersonalSpace,PersonalVaultStatus} from "@anyvia/contracts/types";
import type {OwnerClient} from "./client.js";
import {NavIcon} from "../shared/nav-icon.js";
import {t} from "../shared/i18n.js";

export const workspaceLifetime=(s:PersonalVaultStatus)=>JSON.stringify([s.nodeId,s.ownerId,s.state,s.authorityEpoch,s.vaultGeneration,s.restrictionSequence,s.restoreQuarantined]);
export interface PersonalWorkspaceState {
  status:PersonalVaultStatus|null;spaces:PersonalSpace[];spaceId:string;error:string;loading:boolean;
  selectSpace:(spaceId:string)=>void;refresh:(preferredSpaceId?:string)=>Promise<void>;
  invalidate:()=>void;
}
const WorkspaceContext=createContext<PersonalWorkspaceState|null>(null);
export const usePersonalWorkspace=()=>useContext(WorkspaceContext);

/** Memory-only UI context. Never provides expected values to an already-started action. */
export function PersonalWorkspaceProvider({client,children,enabled}:{client:OwnerClient;children:ReactNode;enabled:boolean}){
  const [status,setStatus]=useState<PersonalVaultStatus|null>(null),[spaces,setSpaces]=useState<PersonalSpace[]>([]),
    [spaceId,setSpaceId]=useState(""),[error,setError]=useState(""),[loading,setLoading]=useState(true);
  const active=useRef(false),generation=useRef(0),request=useRef<AbortController|null>(null),observed=useRef<PersonalVaultStatus|null>(null);
  const clear=useCallback(()=>{generation.current++;request.current?.abort();request.current=null;observed.current=null;setStatus(null);setSpaces([]);setSpaceId("");setLoading(false);},[]);
  const refresh=useCallback(async(preferredSpaceId?:string)=>{
    if(!active.current||document.hidden)return;
    request.current?.abort();const controller=new AbortController(),turn=++generation.current;request.current=controller;setLoading(true);
    const current=()=>active.current&&generation.current===turn&&!controller.signal.aborted;
    const timeout=setTimeout(()=>{if(current()){controller.abort();request.current=null;observed.current=null;setStatus(null);setSpaces([]);setSpaceId("");setLoading(false);setError("读取空间状态超时，请重新读取；尚未确认的旧状态已清除。");}},15000);
    try{
      const next=await client.request<PersonalVaultStatus>("/v3/owner/personal/vault",{signal:controller.signal});
      if(!current())return;
      const prior=observed.current;
      if(prior&&(prior.nodeId!==next.nodeId||prior.ownerId!==next.ownerId)){setSpaces([]);setSpaceId("");}
      observed.current=next;setStatus(next);
      if(next.state!=="unlocked"||!next.nodeId||!next.ownerId){setSpaces([]);setSpaceId("");setError("");return;}
      const result=await client.request<{spaces:PersonalSpace[]}>("/v3/owner/personal/spaces",{signal:controller.signal});
      if(!current())return;
      // The spaces response and status must refer to the same authority lifetime.
      const after=await client.request<PersonalVaultStatus>("/v3/owner/personal/vault",{signal:controller.signal});
      if(!current())return;
      if(workspaceLifetime(after)!==workspaceLifetime(next)){
        observed.current=after;setStatus(after);setSpaces([]);setSpaceId("");throw new Error("空间读取期间权限已变化，请刷新后选择");
      }
      setSpaces(result.spaces);setSpaceId(old=>result.spaces.some(space=>space.id===(preferredSpaceId??old))?(preferredSpaceId??old):result.spaces.find(space=>space.id==="unified")?.id??result.spaces[0]?.id??"");setError("");
    }catch(cause){if(current()){setSpaces([]);setSpaceId("");setError(String(cause));}}
    finally{clearTimeout(timeout);if(current()){request.current=null;setLoading(false);}}
  },[client]);
  useEffect(()=>{
    if(!enabled){active.current=false;clear();return;}
    active.current=true;const unsubscribe=client.onInvalidated(clear);
    const visibility=()=>{if(document.hidden)clear();else void refresh();};
    document.addEventListener("visibilitychange",visibility);void refresh();
    // A periodic observation must not abort its own slower predecessor.
    // Explicit refresh still replaces an obsolete user-selected scope.
    const timer=setInterval(()=>{if(!document.hidden&&!request.current)void refresh();},8000);
    return()=>{active.current=false;generation.current++;request.current?.abort();request.current=null;unsubscribe();clearInterval(timer);document.removeEventListener("visibilitychange",visibility);observed.current=null;};
  },[client,clear,refresh,enabled]);
  const selectSpace=useCallback((id:string)=>{
    if(!observed.current||observed.current.state!=="unlocked"||!spaces.some(space=>space.id===id))return;
    setSpaceId(id);
  },[spaces]);
  return <WorkspaceContext.Provider value={{status,spaces,spaceId,error,loading,selectSpace,refresh,invalidate:clear}}>{children}</WorkspaceContext.Provider>;
}

export function PersonalWorkspaceSelector({onScopeChange}:{onScopeChange?:()=>void}){
  const workspace=usePersonalWorkspace(),notify=useRef(onScopeChange),id=useId();notify.current=onScopeChange;
  useLayoutEffect(()=>{notify.current?.();},[workspace?.status?.nodeId,workspace?.status?.ownerId,workspace?.spaceId]);
  if(!workspace)return null;
  return <div className="workspace-selector">
    {workspace.status?.state==="unlocked"&&workspace.spaces.length>0&&<div className="workspace-space-control"><label htmlFor={id}>当前空间</label><select id={id} value={workspace.spaceId} onChange={event=>workspace.selectSpace(event.target.value)}>
      {workspace.spaces.map(space=><option key={space.id} value={space.id}>{space.name}</option>)}
    </select></div>}
    {workspace.error&&<p role="alert">{workspace.error}</p>}
    <button type="button" className="nav-item" aria-label={t("owner.navigation.refreshSpaceDescription")} title={t("owner.navigation.refreshSpaceDescription")} disabled={workspace.loading} onClick={()=>void workspace.refresh()}><NavIcon name="refresh"/><span className="nav-label">{t("owner.navigation.refreshSpace")}</span></button>
  </div>;
}
