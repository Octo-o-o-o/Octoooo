import { t } from "./i18n.js";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePreference } from "./preferences.js";
import { gatewayEndpoint } from "./endpoint.js";
import {nativeHeaderBridge} from "./native-header.js";
import {desktopBridge} from "./desktop.js";
import {BrandMark} from "./brand-mark.js";
import "./theme.css";
import "./shell.css";

function fitUtf8(value: string, maxBytes: number): string {
  const encoder = new TextEncoder();
  if (encoder.encode(value).length <= maxBytes) return value;
  let out = "";
  for (const ch of value) {
    if (encoder.encode(`${out}${ch}…`).length > maxBytes) break;
    out += ch;
  }
  return out ? `${out}…` : "";
}

export function Shell({ title, status, statusIssue=false, children, navigation, tools, defaultSkin="light" }: { title: string; status: string; statusIssue?:boolean; children: ReactNode; navigation?: ReactNode; tools?: ReactNode; defaultSkin?:"console"|"paper"|"phosphor"|"daylight"|"light"|"dark" }) {
  const subtitle = title.trim();
  const nativeHeader=nativeHeaderBridge();
  const openFullPanel=nativeHeader?undefined:desktopBridge()?.openFullPanel;
  const headerRef = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const [collapsedTitle, setCollapsedTitle] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const notice=statusIssue?status.replace(/\p{Cc}/gu," ").trim():"";
  const nativeNotice=notice&&new TextEncoder().encode(notice).length>128?"连接异常，请在页面中查看详情":notice;
  const nativeTitle = fitUtf8(collapsedTitle, 96);
  useLayoutEffect(()=>{if(nativeHeader){document.documentElement.dataset.nativeHeader="true";nativeHeader.updateHeader!({status:nativeNotice,title:nativeTitle});}},[nativeHeader,nativeNotice,nativeTitle]);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const main = mainRef.current;
      const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
      setScrolled(prev => (prev !== (scrollTop > 4) ? scrollTop > 4 : prev));
      if (!main || scrollTop <= 4) {
        setCollapsedTitle(prev => (prev ? "" : prev));
        return;
      }
      const heading = main.querySelector("h1");
      const raw = heading?.textContent?.replace(/\p{Cc}/gu, " ").trim() ?? "";
      if (!heading || !raw || raw.toLowerCase() === "anyvia") {
        setCollapsedTitle(prev => (prev ? "" : prev));
        return;
      }
      const headerBottom = nativeHeader ? 0 : (headerRef.current?.getBoundingClientRect().bottom ?? 0);
      const headingRect = heading.getBoundingClientRect();
      const next = headingRect.height > 0 && headingRect.bottom <= headerBottom + 6 ? raw : "";
      setCollapsedTitle(prev => (prev !== next ? next : prev));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    const observer = mainRef.current ? new MutationObserver(schedule) : undefined;
    if (observer && mainRef.current) observer.observe(mainRef.current, { childList: true, subtree: true, characterData: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [nativeHeader]);
  const [skin] = usePreference("octoooo.skin", defaultSkin), [eink] = usePreference("octoooo.eink", "0"), [font] = usePreference("octoooo.fontStep", "0");
  useEffect(() => { document.documentElement.dataset.skin = ["console", "paper", "phosphor", "daylight", "light", "dark"].includes(skin) ? skin : defaultSkin; document.documentElement.dataset.eink = String(eink === "1"); document.documentElement.dataset.fontstep = ["-1", "0", "1", "2", "3"].includes(font) ? font : "0"; }, [skin, eink, font, defaultSkin]);
  return <div className={`product-shell${navigation ? " has-navigation" : ""}`}><a className="skip-link" href="#main">{t("shared.shell.message001")}</a>{!nativeHeader?<header ref={headerRef} className="product-header" data-scrolled={scrolled ? "true" : "false"}><a className="wordmark" href={location.pathname === "/owner" ? "/owner" : "/"}><BrandMark size={32}/>Anyvia</a>{collapsedTitle ? <span className="header-page-title" aria-hidden="true">{collapsedTitle}</span> : subtitle && subtitle.toLowerCase() !== "anyvia" ? <span>{subtitle}</span> : null}<p id="connection" hidden={!statusIssue} role="status" aria-live="polite">{status}</p>{tools||openFullPanel ? <div className="header-tools">{openFullPanel?<button className="btn" onClick={openFullPanel}>完整面板</button>:null}{tools}</div> : null}</header>:null}{navigation ? <nav aria-label={t("shared.shell.message002")} className="product-nav">{navigation}</nav> : null}<main ref={mainRef} id="main" tabIndex={-1}>{nativeHeader&&tools?<div className="desktop-page-tools">{tools}</div>:null}{children}</main></div>;
}
export function GatewayForm({ onConnect, initial = "" }: { onConnect(value: string): void; initial?: string }) {
  const [value, setValue] = useState(initial), [error, setError] = useState("");
  return <section className="connect-panel"><h1>{t("shared.shell.message003")}</h1><p>{t("shared.shell.message004")}</p><form onSubmit={(event) => { event.preventDefault(); try { onConnect(gatewayEndpoint(value.trim())); } catch (error) { setError(error instanceof Error ? error.message : t("shared.shell.message005")); } }}><label htmlFor="gateway">{t("shared.shell.message006")}</label><input id="gateway" type="url" required value={value} placeholder="https://gateway.example.com" onChange={(event) => setValue(event.target.value)} autoComplete="url" /><button className="btn primary">{t("shared.shell.message007")}</button><p role="alert">{error}</p></form></section>;
}
export function Preferences({defaultSkin="light"}:{defaultSkin?:"console"|"paper"|"phosphor"|"daylight"|"light"|"dark"}={}) {
  const [skin, setSkin] = usePreference("octoooo.skin", defaultSkin), [eink, setEink] = usePreference("octoooo.eink", "0"), [font, setFont] = usePreference("octoooo.fontStep", "0"), [label, setLabel] = usePreference("octoooo.deviceLabel", "Anyvia Web");
  return <fieldset><legend>{t("shared.shell.message008")}</legend><label>{t("shared.shell.message009")}<select aria-label={t("shared.shell.message010")} value={skin} onChange={event => setSkin(event.target.value)}><option value="light">Light · 浅色</option><option value="dark">Dark · 深色</option><option value="console">{t("shared.shell.message011")}</option><option value="paper">{t("shared.shell.message012")}</option><option value="phosphor">{t("shared.shell.message013")}</option><option value="daylight">{t("shared.shell.message014")}</option></select></label>
    <label><input type="checkbox" checked={eink === "1"} onChange={event => setEink(event.target.checked ? "1" : "0")} />{t("shared.shell.message015")}</label><label>{t("shared.shell.message016")}<select aria-label={t("shared.shell.message017")} value={font} onChange={event => setFont(event.target.value)}><option value="-1">{t("shared.shell.message018")}</option><option value="0">{t("shared.shell.message019")}</option><option value="1">{t("shared.shell.message020")}</option><option value="2">{t("shared.shell.message021")}</option><option value="3">{t("shared.shell.message022")}</option></select></label>
    <label>{t("shared.shell.message023")}<input aria-label={t("shared.shell.message024")} value={label} maxLength={80} onChange={event => setLabel(event.target.value)} /></label><p>{t("shared.shell.message025")}</p></fieldset>;
}
