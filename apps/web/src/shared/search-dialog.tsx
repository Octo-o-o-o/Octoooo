import {useId,useLayoutEffect,useRef,type KeyboardEvent} from "react";
import "./search-dialog.css";

export interface SearchItem {id:string;label:string;select():void}

/** A stable palette surface; opening never replaces the document or its viewport. */
export function SearchDialog({open,title,inputLabel,query,onQuery,items,close,restoreFocus=true}:{open:boolean;title:string;inputLabel:string;query:string;onQuery(value:string):void;items:SearchItem[];close(selected?:boolean):void;restoreFocus?:boolean}){
 const dialog=useRef<HTMLDialogElement>(null),results=useRef<HTMLUListElement>(null),titleId=useId(),resultsId=useId();
 const origin=useRef<Element|null>(null),returnFocus=useRef(true),opened=useRef(false);
 useLayoutEffect(()=>{
  const target=dialog.current!;
  if(open&&!target.open){
   origin.current=document.activeElement;returnFocus.current=restoreFocus;opened.current=true;
   const input=target.querySelector<HTMLInputElement>('[data-autofocus]')!;
   input.setAttribute('autofocus','');target.showModal();
   if(document.activeElement!==input)input.focus({preventScroll:true});
   if(results.current)results.current.scrollTop=0;
  }else if(!open&&opened.current){
   opened.current=false;target.close();
   if(returnFocus.current&&origin.current instanceof HTMLElement&&origin.current.isConnected)origin.current.focus({preventScroll:true});
  }
 },[open]);
 useLayoutEffect(()=>{const target=dialog.current!;return()=>target.close();},[]);

 function handleInputKeyDown(event:KeyboardEvent<HTMLInputElement>):void {
  if(event.key==="Escape"){
   event.preventDefault();
   event.stopPropagation();
   close();
  }else if(event.key==="ArrowDown"||event.key==="ArrowUp"){
   event.preventDefault();
   const buttons=results.current?.querySelectorAll<HTMLButtonElement>('button');
   const button=buttons?.[event.key==="ArrowDown"?0:buttons.length-1];
   button?.focus({preventScroll:true});
   button?.scrollIntoView({block:'nearest'});
  }else if(event.key==="Enter"&&items.length===1){
   event.preventDefault();
   close(true);
   items[0]!.select();
  }
 }

 function handleResultsKeyDown(event:KeyboardEvent<HTMLUListElement>):void {
  if(event.key!=="ArrowDown"&&event.key!=="ArrowUp")return;
  const buttons=[...results.current!.querySelectorAll<HTMLButtonElement>('button')];
  const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
  if(index<0||!buttons.length)return;
  event.preventDefault();
  buttons[(index+(event.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]!.focus();
 }

 return <dialog ref={dialog} className="product-dialog search-dialog" aria-labelledby={titleId} onCancel={event=>{event.preventDefault();close();}} onClick={event=>{
  if(event.target!==event.currentTarget)return;
  const box=event.currentTarget.getBoundingClientRect();
  if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)close();
 }}>
  <h2 className="search-accessible-title" id={titleId}>{title}</h2>
  <div className="search-input-row">
   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4.5 4.5"/></svg>
   <input type="search" data-autofocus autoComplete="off" spellCheck={false} aria-label={inputLabel} aria-controls={resultsId} placeholder={title} value={query} onChange={event=>onQuery(event.target.value)} onKeyDown={handleInputKeyDown}/>
   <button className="btn search-close" aria-label="关闭搜索" title="关闭搜索" onClick={()=>close()}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
  </div>
  <ul className="search-results" id={resultsId} ref={results} onKeyDown={handleResultsKeyDown}>{items.map(item=><li key={item.id}><button className="btn search-result" onClick={()=>{close(true);item.select();}}>{item.label}</button></li>)}</ul>
  <div className="search-footer"><span role="status" aria-live="polite">{items.length?`${items.length} 个结果`:"没有匹配的页面。"}</span><span>{items.length?"输入名称快速筛选":"试试其他关键词"}</span></div>
 </dialog>;
}
