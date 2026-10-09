import {useEffect,useState} from "react";
import {Dialog} from "../shared/dialog.js";
import type {Page} from "../shared/navigation.js";

/** Page navigation only; no claim to search private Case/record content. */
export function OwnerPageSearch({pages,select}:{pages:Page[];select(id:string):void}){
 const [open,setOpen]=useState(false),[query,setQuery]=useState("");
 const close=()=>{setOpen(false);setQuery("");};
 useEffect(()=>{const key=(event:KeyboardEvent)=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==="k"){event.preventDefault();setQuery("");setOpen(value=>!value);}},hide=()=>{if(document.hidden){setOpen(false);setQuery("");}};document.addEventListener("keydown",key);document.addEventListener("visibilitychange",hide);return()=>{document.removeEventListener("keydown",key);document.removeEventListener("visibilitychange",hide);};},[]);
 const needle=query.trim().toLowerCase(),matches=pages.filter(page=>!needle||page.label.toLowerCase().includes(needle));
 return <><button className="btn" onClick={()=>{setQuery("");setOpen(true);}}>搜索页面</button>{open&&<Dialog title="搜索页面" close={close}><p>在当前可用页面中定位入口。</p><label>页面名称<input data-autofocus aria-label="页面名称" value={query} onChange={event=>setQuery(event.target.value)}/></label>{matches.length?<ul>{matches.map(page=><li key={page.id}><button className="btn" onClick={()=>{close();select(page.id);}}>{page.label}</button></li>)}</ul>:<p role="status">没有匹配的页面。</p>}</Dialog>}</>;
}
