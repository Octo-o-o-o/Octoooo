import { useOwnerNavigation } from "./product-navigation.js";
import {PersonalMcp} from "./personal-mcp.js";
import {PersonalHumanPage} from "./personal-human.js";
import { PersonalCasesPage } from "./personal-cases.js";
import { t } from "../shared/i18n.js";
import { desktopBridge, gatewayMeta } from "../shared/desktop.js";
import { Device as DeviceSurface, type DeviceActions } from "../device/device.js";
import { Navigation, NavigationSettings, SearchPalette, type Page } from "../shared/navigation.js";
import { Personal } from "./personal.js";
import { AvatarStudio } from "./studio.js";
import { SpeechSettings } from "./speech.js";
import { Feishu } from "./feishu.js";
import { Devices, type Device, type Pairing } from "./devices.js";
import { Consumption } from "../shared/consumption.js";
import type { ConsumptionResponse } from "@anyvia/contracts/resources";
import { OriginBoundary } from "../shared/origin.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { GatewayForm, Preferences, Shell } from "../shared/shell.js";
import { OwnerClient } from "./client.js";
import { Management } from "./management.js";
import { OwnerHistory, OwnerReplies, RoutingContext } from "./records.js";
function records<T>(value: unknown, key: string, fields: string[]): T[] {
  if (!value || typeof value !== "object") throw new Error(t("owner.main.message001"));
  const rows = (value as Record<string, unknown>)[key];
  if (!Array.isArray(rows) || !rows.every((row: unknown) => row && typeof row === "object" && fields.every((field) => typeof (row as Record<string, unknown>)[field] === "string"))) throw new Error(t("owner.main.message002"));
  return rows as T[];
}
const pages: Page[] = [{id:"mcp",label:"MCP连接",fixed:true},{id:"human",label:"待回应",fixed:true},{id:"cases",label:"我的事项"},{ id: "personal", label: t("owner.personal.title") }, { id: "device", label: t("owner.main.deviceActions") }, { id: "devices", label: t("owner.main.message003") }, { id: "management", label: t("owner.main.message004") }, { id: "history", label: t("owner.main.message005") }, { id: "replies", label: t("owner.main.message006") }, { id: "context", label: t("owner.main.message007") }, { id: "consumption", label: t("owner.main.message008") }, { id: "speech", label: t("owner.main.message009") }, { id: "studio", label: t("owner.main.message010") }, { id: "feishu", label: t("owner.main.message011") }, { id: "settings", label: t("owner.main.message012"), fixed: true }];
function Console({ base, disconnect }: { base: string; disconnect(): void }) {
  const [client] = useState(() => new OwnerClient(base)), [token, setToken] = useState(""), [unlocked, setUnlocked] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]), [pairings, setPairings] = useState<Pairing[]>([]), [status, setStatus] = useState(t("owner.main.message013")), [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const [consentRequest,setConsentRequest]=useState<string|null>(()=>/^#mcp-consent=[a-f0-9-]{36}$/.test(location.hash)?location.hash.slice(13):null);
  const loadConsumption = useCallback(() => client.request<ConsumptionResponse>("/v2/owner/consumption?days=30"), [client]);
  const [desktop] = useState(() => desktopBridge());
  const [deviceActions, setDeviceActions] = useState<DeviceActions | null>(null);
  const [deviceMounted, setDeviceMounted] = useState(!!desktop);
  const navigation = useOwnerNavigation(pages, desktop ? "device" : "devices", unlocked), { view } = navigation;
  useEffect(()=>{const take=()=>{if(/^#mcp-consent=[a-f0-9-]{36}$/.test(location.hash)){setConsentRequest(location.hash.slice(13));navigation.go("mcp");}};take();window.addEventListener("hashchange",take);return()=>window.removeEventListener("hashchange",take);},[]);
  useEffect(() => { if (view === "device") setDeviceMounted(true); }, [view]);
  useEffect(() => () => { epoch.current++; client.bind(""); }, [client]);
  function lock() { epoch.current++; client.bind(""); setToken(""); setUnlocked(false); setDevices([]); setPairings([]); setStatus(t("owner.main.message015")); setBusy(false); }
  useEffect(() => client.onInvalidated(lock), [client]);
  async function refresh() {
    const generation = epoch.current;
    const [deviceRows, pairingRows] = await Promise.all([client.request("/v1/devices"), client.request("/v1/pairings")]);
    if (generation !== epoch.current) return;
    setDevices(records<Device>(deviceRows, "devices", ["id", "label", "target"])); setPairings(records<Pairing>(pairingRows, "pairings", ["code", "device_id", "label", "expires_at"]));
    setUnlocked(true); setStatus(t("owner.main.message016"));
  }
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
  return <>{unlocked && deviceMounted ? <><DeviceSurface tools={<button className="btn" onClick={() => navigation.go("devices")}>{t("owner.main.message018")}</button>} onActions={setDeviceActions} active={view === "device"} base={base} disconnect={() => navigation.go("devices")} approvePairing={async code => { await client.request(`/v1/pairings/${code}/approve`, { method: "POST", body: JSON.stringify({ target: "web-surface", role: "surface", scopes: ["activity:view", "activity:read", "reply:create"] }) }); }} /></> : null}{!(unlocked && deviceMounted && view === "device") ? <Shell title="Owner Console" status={status} navigation={unlocked ? <><Navigation state={navigation} /><div className="nav-tools"><button className="btn" disabled={busy} onClick={() => void run(refresh)}>{t("owner.main.message019")}</button><button className="btn" onClick={lock}>{t("owner.main.message020")}</button></div></> : undefined} tools={unlocked ? <SearchPalette pages={navigation.visible} select={navigation.go} /> : null}>
    {!unlocked ? <section className="connect-panel"><h1>{t("owner.main.message021")}</h1><p>{base}</p><form onSubmit={(event) => { event.preventDefault(); client.bind(token); setToken(""); void run(refresh); }}><label htmlFor="owner-token">Owner Token</label><input id="owner-token" type="password" autoComplete="off" required value={token} onChange={(event) => setToken(event.target.value)} /><button className="btn primary" disabled={busy}>{t("owner.main.message022")}</button></form><button className="btn" onClick={disconnect}>{t("owner.main.message023")}</button></section> : view === "settings" ? <section className="settings-page"><h1>{t("owner.main.message024")}</h1><Preferences /><NavigationSettings state={navigation} /></section> : view === "mcp" ? <PersonalMcp client={client} requestId={consentRequest} onCloseRequest={()=>setConsentRequest(null)} onOpenData={()=>navigation.go("personal")}/> : view === "human" ? <PersonalHumanPage client={client} /> : view === "cases" ? <PersonalCasesPage client={client} /> : view === "personal" ? <Personal client={client} /> : view === "studio" ? <AvatarStudio client={client} /> : view === "speech" ? <SpeechSettings client={client} /> : view === "feishu" ? <Feishu client={client} /> : view === "consumption" ? <Consumption load={loadConsumption} /> : view === "management" ? <Management client={client} /> : view === "history" ? <OwnerHistory client={client} actions={deviceActions} /> : view === "replies" ? <OwnerReplies client={client} /> : view === "context" ? <RoutingContext client={client} /> : <><Devices devices={devices} pairings={pairings} client={client} busy={busy}
      approve={(pairing, body) => void run(async () => { await client.request(`/v1/pairings/${pairing.code}/approve`, { method: "POST", body: JSON.stringify(body) }); await refresh(); })}
      revoke={device => void run(async () => { await client.request(`/v1/devices/${encodeURIComponent(device.id)}/revoke`, { method: "POST", body: "{}" }); await refresh(); })} /><Preferences /></>}
    <p role="alert">{status === t("owner.main.message025") || status === t("owner.main.message026") ? "" : status}</p></Shell> : null}</>;
}
function App() {
  const [base, setBase] = useState(() => desktopBridge() ? location.origin : gatewayMeta());
  return base ? <Console key={base} base={base} disconnect={() => setBase("")} /> : <Shell title="Owner Console" status={t("owner.main.message027")}><GatewayForm onConnect={setBase} /></Shell>;
}
createRoot(document.getElementById("root")!).render(<OriginBoundary product="owner"><App /></OriginBoundary>);
