import {useEffect,useRef} from "react";
import type {NavigationState} from "../shared/navigation.js";
import {NavIcon} from "../shared/nav-icon.js";
import {t} from "../shared/i18n.js";
import "./product-owner.css";

const primary=new Set(["now","workspace","human","cases","artifacts","personal"]);
const shortLabels:Readonly<Record<string,string>>={
  backup:t("owner.navigation.backup"),
  attention:t("owner.navigation.attention"),
  "human-settings":t("owner.navigation.humanSettings"),
  connections:t("owner.navigation.connections"),
  mcp:t("owner.navigation.mcp"),
  cases:t("owner.navigation.cases"),
  personal:t("owner.navigation.personal"),
  device:t("owner.navigation.device"),
  devices:t("owner.navigation.devices"),
  management:t("owner.navigation.management"),
  history:t("owner.navigation.history"),
  replies:t("owner.navigation.replies"),
  context:t("owner.navigation.context"),
  consumption:t("owner.navigation.consumption"),
  speech:t("owner.navigation.speech"),
  studio:t("owner.navigation.studio"),
  feishu:t("owner.navigation.feishu"),
};
export function OwnerProductMenu({state}:{state:NavigationState}){
  const more=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{if(more.current&&state.view!=="onboarding"&&!primary.has(state.view))more.current.open=true;},[state.view]);
  const button=(id:string,label:string)=><button type="button" data-nav={id} key={id} className="btn nav-item" aria-label={label} title={label} aria-pressed={state.view===id} aria-current={state.view===id?"page":undefined} onClick={()=>state.go(id)}><NavIcon name={id}/><span className="nav-label">{shortLabels[id]??label}</span></button>;
  return <div className="owner-product-nav">
    <div className="owner-primary-pages">{state.visible.filter(page=>primary.has(page.id)).map(page=>button(page.id,page.label))}</div>
    <details ref={more} className="owner-other-pages"><summary aria-label={t("owner.navigation.moreDescription")}><NavIcon name="more"/><span className="nav-label">{t("owner.navigation.more")}</span><NavIcon name="chevron" className="disclosure-chevron"/></summary><div>{state.visible.filter(page=>!primary.has(page.id)).map(page=>button(page.id,page.label))}</div></details>
  </div>;
}
