import {useEffect,useRef} from "react";
import type {NavigationState} from "../shared/navigation.js";
import mark from "./anyvia-mark.svg";
import "./product-owner.css";

const primary=new Set(["workspace","human","cases","artifacts","personal"]);
export function OwnerProductMenu({state}:{state:NavigationState}){
  const more=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{if(more.current&&!primary.has(state.view))more.current.open=true;},[state.view]);
  const button=(id:string,label:string)=><button type="button" data-nav={id} key={id} className="btn" aria-pressed={state.view===id} onClick={()=>state.go(id)}>{label}</button>;
  return <div className="owner-product-nav"><div className="owner-product-brand"><img src={mark} alt="" aria-hidden="true"/><span>你的资料、事项与回应</span></div>
    <div className="owner-primary-pages">{state.visible.filter(page=>primary.has(page.id)).map(page=>button(page.id,page.label))}</div>
    <details ref={more} className="owner-other-pages"><summary>更多功能与设置</summary><div>{state.visible.filter(page=>!primary.has(page.id)).map(page=>button(page.id,page.label))}</div></details>
  </div>;
}
