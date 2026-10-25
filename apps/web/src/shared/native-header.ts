import {useEffect, useRef} from "react";
import {desktopBridge} from "./desktop.js";

export function nativeHeaderBridge() {
  const bridge=desktopBridge();
  return typeof bridge?.updateHeader==="function" ? bridge : undefined;
}

/** Keep one search implementation; the native toolbar invokes the active one. */
export function useNativeSearch(kind: "pages" | "device", open: () => void) {
  const bridge=nativeHeaderBridge(), fromHost=useRef(false), opener=useRef(open),generation=useRef(0);
  opener.current=open;
  useEffect(()=>{
    if(!bridge) return;
    const launch=()=>{generation.current++;fromHost.current=true;opener.current();};
    window.addEventListener("anyvia:open-search",launch);
    bridge.updateHeader!({search:kind});
    return()=>{generation.current++;window.removeEventListener("anyvia:open-search",launch);bridge.updateHeader!({search:false});};
  },[bridge,kind]);
  return {hosted:!!bridge,fromHost,beginLocal(){generation.current++;fromHost.current=false;},finish(selected=false){
    const version=++generation.current;
    if(fromHost.current) requestAnimationFrame(()=>{if(version===generation.current)bridge?.searchClosed?.(!selected);});
    fromHost.current=false;
  }};
}
