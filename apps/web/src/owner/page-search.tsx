import {useEffect,useState} from "react";
import {SearchDialog} from "../shared/search-dialog.js";
import type {Page} from "../shared/navigation.js";
import {useNativeSearch} from "../shared/native-header.js";

/** Page navigation only; no claim to search private Case/record content. */
export function OwnerPageSearch({pages,select}:{pages:Page[];select(id:string):void}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState("");
 const native=useNativeSearch("pages",()=>{if(open)close();else{setQuery("");setOpen(true);}});
 const close=(selected=false)=>{setOpen(false);native.finish(selected);};
 useEffect(()=>{const key=(event:KeyboardEvent)=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();if(open)close();else{native.beginLocal();setQuery("");setOpen(true);}}},hide=()=>{if(document.hidden)close();};document.addEventListener("keydown",key);document.addEventListener("visibilitychange",hide);return()=>{document.removeEventListener("keydown",key);document.removeEventListener("visibilitychange",hide);};},[open]);
 const needle=query.trim().toLowerCase(),matches=pages.filter(page=>!needle||page.label.toLowerCase().includes(needle));
 return <>{!native.hosted?<button className="btn page-search-trigger" aria-haspopup="dialog" aria-expanded={open} aria-keyshortcuts="Control+k Meta+k" onClick={()=>{setQuery("");setOpen(true);}}>搜索页面</button>:null}<SearchDialog open={open} title="搜索页面" inputLabel="页面名称" query={query} onQuery={setQuery} items={matches.map(page=>({id:page.id,label:page.label,select:()=>select(page.id)}))} close={close} restoreFocus={!native.fromHost.current}/></>;
}
