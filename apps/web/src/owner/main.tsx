import type { FocusTarget } from "../shared/focus-context.js";
import "./backup-callback.js";
// Shared form styles are used across routes, including their first lazy visit.
import "./personal.css";
import "./onboarding.css";
import {OwnerPageSearch} from "./page-search.js";
import {PersonalWorkspaceProvider,PersonalWorkspaceSelector,usePersonalWorkspace} from "./personal-workspace.js";
import {WorkspaceRecords} from "./workspace-records.js";
import {OwnerProductMenu} from "./product-menu.js";
import { useOwnerNavigation } from "./product-navigation.js";
import {NavIcon} from "../shared/nav-icon.js";
import { t } from "../shared/i18n.js";
import { desktopBridge, gatewayMeta } from "../shared/desktop.js";
import { Device as DeviceSurface, type DeviceActions } from "../device/device.js";
import { NavigationSettings, type Page } from "../shared/navigation.js";
import { Devices, type Device, type Pairing } from "./devices.js";
import { Consumption } from "../shared/consumption.js";
import type { ConsumptionResponse } from "@anyvia/contracts/resources";
import { OriginBoundary } from "../shared/origin.js";
import { lazy, useCallback, useEffect, useRef, useState } from "react";
import { PageBoundary } from "../shared/page-boundary.js";
import { createRoot } from "react-dom/client";
import { GatewayForm, Preferences, Shell } from "../shared/shell.js";
import { OwnerClient } from "./client.js";
import { OwnerHistory, OwnerReplies, RoutingContext } from "./records.js";
const SettingsHub = lazy(() => import("./settings-hub.js").then(module => ({ default: module.SettingsHub })));
const PersonalFocus = lazy(() => import("./personal-focus.js").then(module => ({ default: module.PersonalFocus })));
const PersonalBackup = lazy(() => import("./personal-backup.js").then(module => ({ default: module.PersonalBackup })));
const PersonalNodeEntry = lazy(() => import("./personal-node-entry.js").then(module => ({ default: module.PersonalNodeEntry })));
const PersonalArtifactsPage = lazy(() => import("./personal-artifacts.js").then(module => ({ default: module.PersonalArtifactsPage })));
const PersonalAttentionPage = lazy(() => import("./personal-attention.js").then(module => ({ default: module.PersonalAttentionPage })));
const PersonalDeviceInputPanel = lazy(() => import("./personal-device-input.js").then(module => ({ default: module.PersonalDeviceInputPanel })));
const PersonalDeviceAccessPanel = lazy(() => import("./personal-device-access.js").then(module => ({ default: module.PersonalDeviceAccessPanel })));
const PersonalOnboarding = lazy(() => import("./personal-onboarding.js").then(module => ({ default: module.PersonalOnboarding })));
const WorkspaceConnections = lazy(() => import("./workspace-connections.js").then(module => ({ default: module.WorkspaceConnections })));
const PersonalMcp = lazy(() => import("./personal-mcp.js").then(module => ({ default: module.PersonalMcp })));
const PersonalHumanPage = lazy(() => import("./personal-human.js").then(module => ({ default: module.PersonalHumanPage })));
const PersonalCasesPage = lazy(() => import("./personal-cases.js").then(module => ({ default: module.PersonalCasesPage })));
const Personal = lazy(() => import("./personal.js").then(module => ({ default: module.Personal })));
const AvatarStudio = lazy(() => import("./studio.js").then(module => ({ default: module.AvatarStudio })));
const SpeechSettings = lazy(() => import("./speech.js").then(module => ({ default: module.SpeechSettings })));
const Feishu = lazy(() => import("./feishu.js").then(module => ({ default: module.Feishu })));
const Management = lazy(() => import("./management.js").then(module => ({ default: module.Management })));
function records<T>(value: unknown, key: string, fields: string[]): T[] {
  if (!value || typeof value !== "object") throw new Error(t("owner.main.message001"));
  const rows = (value as Record<string, unknown>)[key];
  if (!Array.isArray(rows) || !rows.every((row: unknown) => row && typeof row === "object" && fields.every((field) => typeof (row as Record<string, unknown>)[field] === "string"))) throw new Error(t("owner.main.message002"));
  return rows as T[];
}
const focusExperience = new URLSearchParams(location.search).get("experience") === "focus";
const pages: Page[] = [{id:"now",label:"现在",fixed:true},{id:"backup",label:"备份与恢复",fixed:true},{id:"artifacts",label:"成果",fixed:true},{id:"attention",label:"提醒与安静时间",fixed:true},{id:"onboarding",label:"首次设置",fixed:true},{id:"human-settings",label:"本人回应身份与设置",fixed:true},{id:"connections",label:"连接中心",fixed:true},{id:"workspace",label:"记录",fixed:true},{id:"mcp",label:"MCP连接",fixed:true},{id:"human",label:"待回应",fixed:true},{id:"cases",label:"我的事项"},{ id: "personal", label: t("owner.personal.title") }, { id: "device", label: t("owner.main.deviceActions") }, { id: "devices", label: t("owner.main.message003"), fixed: true }, { id: "management", label: t("owner.main.message004") }, { id: "history", label: "设备历史" }, { id: "replies", label: t("owner.main.message006") }, { id: "context", label: t("owner.main.message007") }, { id: "consumption", label: t("owner.main.message008") }, { id: "speech", label: t("owner.main.message009") }, { id: "studio", label: t("owner.main.message010") }, { id: "feishu", label: t("owner.main.message011") }, { id: "settings", label: t("owner.main.message012"), fixed: true }];
function NodeOnboarding({client,onOpen,onConnect}:{client:OwnerClient;onOpen(page:string):void;onConnect(value:string):void}){const workspace=usePersonalWorkspace();return <section className="onboarding-page"><h1>开始使用 Anyvia</h1><p>可以从备份恢复，或先完成本地资料设置。Agent 连接是可选步骤，稍后也能配置。</p><PersonalNodeEntry base={client.base} initialized={workspace?.status?.initialized??false} onConnect={onConnect} onRestore={()=>onOpen("backup")}><PersonalOnboarding client={client} onOpen={onOpen}/></PersonalNodeEntry></section>;}
function Console({ base, disconnect,connect }: { base: string; disconnect(): void;connect(value:string):void }) {
  const [client] = useState(() => new OwnerClient(base)), [token, setToken] = useState(""), [unlocked, setUnlocked] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]), [pairings, setPairings] = useState<Pairing[]>([]), [status, setStatus] = useState(t("owner.main.message013")), [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const [ignoredCount, setIgnoredCount] = useState(0);
  const [mcpProvider,setMcpProvider]=useState("");
  const [focusTarget,setFocusTarget]=useState<FocusTarget>();
  const [destination,setDestination]=useState<{domain:string;id:string;caseId:string|null;revision:number}|null>(null);
  useEffect(()=>{const prior=document.documentElement.dataset.product;document.documentElement.dataset.product="owner";return()=>{if(prior===undefined)delete document.documentElement.dataset.product;else document.documentElement.dataset.product=prior;};},[]);
  const [consentRequest,setConsentRequest]=useState<string|null>(()=>/^#mcp-consent=[a-f0-9-]{36}$/.test(location.hash)?location.hash.slice(13):null);
  const loadConsumption = useCallback(() => client.request<ConsumptionResponse>("/v2/owner/consumption?days=30"), [client]);
  const [desktop] = useState(() => desktopBridge());
  const [deviceActions, setDeviceActions] = useState<DeviceActions | null>(null);
  const [deviceMounted, setDeviceMounted] = useState(!!desktop);
  const navigation = useOwnerNavigation(pages, focusExperience ? "now" : "workspace", unlocked), { view } = navigation;
  useEffect(()=>{const take=()=>{if(/^#mcp-consent=[a-f0-9-]{36}$/.test(location.hash)){setConsentRequest(location.hash.slice(13));navigation.go("mcp");}};take();window.addEventListener("hashchange",take);return()=>window.removeEventListener("hashchange",take);},[]);
  useEffect(() => { if (view === "device") setDeviceMounted(true);if(destination&&view!==(destination.domain==="record"?"personal":destination.domain==="human"?"human":"cases"))setDestination(null); }, [view,destination]);
  useEffect(() => () => { epoch.current++; client.bind(""); }, [client]);
  function lock() { setFocusTarget(undefined);setMcpProvider("");setDestination(null);epoch.current++; client.bind(""); setToken(""); setUnlocked(false); setDevices([]); setPairings([]); setIgnoredCount(0); setStatus(t("owner.main.message015")); setBusy(false); }
  useEffect(() => client.onInvalidated(lock), [client]);
  async function refresh() {
    const generation = epoch.current;
    const [deviceRows, pairingRows, firstVault, attention] = await Promise.all([
      client.request("/v1/devices"), client.request("/v1/pairings"),
      client.request<{initialized:boolean}>("/v3/owner/personal/vault"),
      client.request<{ignoredCount:number}>("/v1/pairing-attention"),
    ]);
    if (generation !== epoch.current) return;
    setIgnoredCount(attention.ignoredCount);
    setDevices(records<Device>(deviceRows, "devices", ["id", "label", "target"])); setPairings(records<Pairing>(pairingRows, "pairings", ["code", "device_id", "label", "expires_at"]));
    setUnlocked(true);if(location.hash==="#backup")navigation.go("backup");else if(!unlocked&&!firstVault.initialized&&!consentRequest&&location.hash!=="#o-devices")navigation.go("onboarding"); setStatus(t("owner.main.message016"));
  }
  useEffect(() => {
    if (!unlocked || busy) return;
    let cancelled = false, pending = false;
    const generation = epoch.current;
    const poll = async () => {
      if (pending) return;
      pending = true;
      try {
        const [rows, attention] = await Promise.all([client.request("/v1/pairings"), client.request<{ignoredCount:number}>("/v1/pairing-attention")]);
        if (cancelled || generation !== epoch.current) return;
        setPairings(records<Pairing>(rows, "pairings", ["code", "device_id", "label", "expires_at"]));
        setIgnoredCount(attention.ignoredCount);
      } catch { /* Explicit refresh retains the existing error/reauthentication flow. */ }
      finally { pending = false; }
    };
    void poll(); const timer = window.setInterval(() => void poll(), 5000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [client, unlocked, busy, view]);
  async function run(action: () => Promise<void>) {
    const generation = epoch.current; setBusy(true);
    try { await action(); } catch (error) { if (generation === epoch.current) { setDevices([]); setPairings([]); setStatus(error instanceof Error ? error.message : t("owner.main.message017")); } }
    finally { if (generation === epoch.current) setBusy(false); }
  }
  useEffect(() => {
    if (!desktop) return;
    const credential = desktop.takeOwnerToken();
    if (credential) { client.bind(credential); void run(refresh); }
  }, [desktop, client]);
  return <PersonalWorkspaceProvider client={client} enabled={unlocked}>{unlocked && deviceMounted ? <><DeviceSurface focusTarget={focusTarget} tools={<button className="btn" onClick={() => navigation.go("devices")}>{t("owner.main.message018")}</button>} onActions={setDeviceActions} active={view === "device"} base={base} disconnect={() => { setDeviceMounted(false); navigation.go("devices"); }} approvePairing={async code => { await client.request(`/v1/pairings/${code}/approve`, { method: "POST", body: JSON.stringify({ target: "web-surface", role: "surface", scopes: ["activity:view", "activity:read", "reply:create"] }) }); }} /></> : null}{!(unlocked && deviceMounted && view === "device") ? <Shell defaultSkin="light" title="Anyvia" status={status} statusIssue={![t("owner.main.message013"),t("owner.main.message015"),t("owner.main.message016")].includes(status)} navigation={unlocked ? <><OwnerProductMenu state={navigation} /><PersonalWorkspaceSelector onScopeChange={()=>{setDestination(null);setFocusTarget(undefined);}}/><div className="nav-tools"><button className="btn nav-item" aria-label={t("owner.main.message019")} title={t("owner.main.message019")} disabled={busy} onClick={() => void run(refresh)}><NavIcon name="devices"/><span className="nav-label">{t("owner.navigation.refresh")}</span></button><button className="btn nav-item" onClick={lock}><NavIcon name="lock"/><span className="nav-label">{t("owner.main.message020")}</span></button></div></> : undefined} tools={unlocked ? <OwnerPageSearch pages={navigation.visible} select={navigation.go} /> : null}>
    {unlocked && view !== "devices" && pairings.some(row => !row.ignored && Date.parse(row.expires_at) > Date.now()) ? <aside role="status">有设备等待授权 <button className="btn" onClick={() => navigation.go("devices")}>查看设备请求</button></aside> : null}
    <PageBoundary key={unlocked ? view : "locked"}>{!unlocked ? <section className="connect-panel"><h1>{t("owner.main.message021")}</h1><p>{base}</p><form onSubmit={(event) => { event.preventDefault(); client.bind(token); setToken(""); void run(refresh); }}><label htmlFor="owner-token">Owner Token</label><input id="owner-token" type="password" autoComplete="off" required value={token} onChange={(event) => setToken(event.target.value)} /><button className="btn primary" disabled={busy}>{t("owner.main.message022")}</button></form><button className="btn" onClick={disconnect}>{t("owner.main.message023")}</button></section> : view === "now" ? <PersonalFocus client={client} onContinue={target=>{setFocusTarget(target);navigation.go("device");}} onOpen={page=>{if(page==="device")setFocusTarget(undefined);navigation.go(page);}} onOpenCase={id=>{setDestination({domain:"case",id,caseId:id,revision:0});navigation.go("cases");}}/> : view === "backup" ? <PersonalBackup client={client}/> : view === "onboarding" ? <NodeOnboarding client={client} onOpen={navigation.go} onConnect={connect}/> : view === "human-settings" ? <PersonalHumanPage client={client} settings/> : view === "attention" ? <PersonalAttentionPage client={client} onPending={()=>navigation.go("human")} onOpen={item=>{setDestination({domain:item.sourceKind==="human"?"human":"obligation",id:item.sourceId,caseId:item.caseId,revision:item.sourceRevision});navigation.go(item.sourceKind==="human"?"human":"cases");}}/> : view === "connections" ? <WorkspaceConnections client={client} onOpenData={()=>navigation.go("personal")} onOpenMcp={provider=>{setMcpProvider(provider);navigation.go("mcp");}}/> : view === "workspace" ? <WorkspaceRecords client={client} onOpen={target=>{setDestination(target);navigation.go(target.domain==="record"?"personal":target.domain==="human"?"human":"cases");}}/> : view === "settings" ? <section className="settings-page"><h1>{t("owner.main.message024")}</h1><SettingsHub onOpen={navigation.go}/><Preferences defaultSkin="light" /><NavigationSettings state={navigation} /></section> : view === "mcp" ? <PersonalMcp client={client} initialProvider={mcpProvider} requestId={consentRequest} onCloseRequest={()=>setConsentRequest(null)} onOpenData={()=>navigation.go("personal")}/> : view === "human" ? <PersonalHumanPage client={client} onOpenSettings={()=>navigation.go("human-settings")} initialRequestId={destination?.domain==="human"?destination.id:""}/> : view === "artifacts" ? <PersonalArtifactsPage client={client} onOpenAttachments={()=>navigation.go("personal")} onOpenCase={id=>{setDestination({domain:"case",id,caseId:id,revision:0});navigation.go("cases");}}/> : view === "cases" ? <PersonalCasesPage client={client} initialCaseId={destination&&["case","obligation","mandate","saydo"].includes(destination.domain)?destination.caseId??destination.id:""}/> : view === "personal" ? <Personal client={client} initialRecordId={destination?.domain==="record"?destination.id:""}/> : view === "studio" ? <AvatarStudio client={client} /> : view === "speech" ? <SpeechSettings client={client} /> : view === "feishu" ? <Feishu client={client} /> : view === "consumption" ? <Consumption load={loadConsumption} /> : view === "management" ? <Management client={client} /> : view === "history" ? <OwnerHistory client={client} actions={deviceActions} /> : view === "replies" ? <OwnerReplies client={client} /> : view === "context" ? <RoutingContext client={client} /> : <><Devices devices={devices} pairings={pairings} client={client} busy={busy} ignoredCount={ignoredCount}
      ignore={pairing => void run(async () => { await client.request(`/v1/pairings/${pairing.code}/ignore`, {method:"POST", body:"{}"}); await refresh(); })}
      clearIgnored={() => void run(async () => { await client.request("/v1/pairing-attention/clear-ignored", {method:"POST", body:"{}"}); await refresh(); })}
      approve={(pairing, body) => void run(async () => { await client.request(`/v1/pairings/${pairing.code}/approve`, { method: "POST", body: JSON.stringify(body) }); await refresh(); })}
      revoke={device => void run(async () => { await client.request(`/v1/devices/${encodeURIComponent(device.id)}/revoke`, { method: "POST", body: "{}" }); await refresh(); })} /><PersonalDeviceAccessPanel client={client} devices={devices}/><PersonalDeviceInputPanel client={client} devices={devices}/><SettingsHub onOpen={navigation.go}/><Preferences defaultSkin="light" /></>}
    </PageBoundary><p role="alert">{status === t("owner.main.message025") || status === t("owner.main.message026") ? "" : status}</p></Shell> : null}</PersonalWorkspaceProvider>;
}
function App() {
  const [base, setBase] = useState(() => desktopBridge() ? location.origin : gatewayMeta());
  return base ? <Console key={base} base={base} disconnect={() => setBase("")} connect={setBase} /> : <Shell defaultSkin="light" title="Anyvia" status={t("owner.main.message027")}><GatewayForm onConnect={setBase} /></Shell>;
}
if (desktopBridge()) document.documentElement.dataset.desktop = "windows";
createRoot(document.getElementById("root")!).render(<OriginBoundary product="owner"><App /></OriginBoundary>);
