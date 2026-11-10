import type { FocusTarget } from "../shared/focus-context.js";
import { Dialog } from "../shared/dialog.js";
import { loadDeviceIdentity, clearPendingIdentity } from "../shared/device-identity.js";
import { t } from "../shared/i18n.js";
import { desktopBridge } from "../shared/desktop.js";
import { ActivityDetails } from "../shared/activity.js";
import { preference } from "../shared/preferences.js";
import { useNavigation, Navigation, NavigationSettings, SearchPalette, type Page } from "../shared/navigation.js";
import { Dashboard, WidgetSettings } from "./dashboard.js";
import { UsagePanel } from "./usage.js";
import { DevicePresentation } from "../presentation/device.js";
import { Assistant } from "./assistant.js";
import { Consumption } from "../shared/consumption.js";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { DeviceClient, type SyncItem } from "@anyvia/client";
import { DeviceSession, type DeviceConnection } from "@anyvia/client/session";
import { Shell, Preferences } from "../shared/shell.js";
import { Tasks } from "./tasks.js";
import { PersonalFocus } from "./personal-focus.js";
import { SourcePanel } from "./resources.js";
import { History, Reply } from "./inbox.js";

import type { ActivitySummary as Activity } from "../shared/activity.js";
function activities(items: SyncItem[]): Activity[] {
  return items.filter((item) => item.kind === "activity").map((item) => {
    const value = item.value as Record<string, unknown>;
    if (!["id", "title", "body", "status", "updated_at"].every((key) => typeof value[key] === "string")) throw new Error(t("device.device.message001"));
    return value as unknown as Activity;
  }).filter(activity => activity.status === "unread");
}
const focusExperience = new URLSearchParams(location.search).get("experience") === "focus";
const pages: Page[] = [...(focusExperience ? [{ id: "now", label: "现在", fixed: true }] : []),{ id: "inbox", label: t("device.device.message002") }, { id: "desk", label: t("device.device.message003") }, { id: "history", label: t("device.device.message004") }, { id: "tasks", label: t("device.device.message005") }, { id: "assistant", label: t("device.device.message006") }, { id: "source", label: t("device.device.message007") }, { id: "usage", label: t("device.device.message008") }, { id: "consumption", label: t("device.device.message009") }, { id: "settings", label: t("device.device.message010"), fixed: true }];
export interface DeviceActions { client: DeviceClient; id: string; scopes: string[] }
export function Device({ base, disconnect, approvePairing, active = true, onActions, tools, focusTarget }: { base: string; disconnect(): void; focusTarget?: FocusTarget | undefined; active?: boolean; tools?: ReactNode; approvePairing?(code: string): Promise<void>; onActions?(value: DeviceActions | null): void }) {
  const [context] = useState(() => ({ client: new DeviceClient({ baseUrl: base }), ...loadDeviceIdentity(base) }));
  const [connection, setConnection] = useState<DeviceConnection>({ state: "connecting", message: t("device.device.message011"), scopes: [] });
  const navigation = useNavigation(pages, focusExperience ? "now" : "inbox", approvePairing ? "d-" : "", active), { view, go: setView } = navigation;
  useEffect(() => { if (focusTarget && focusExperience) setView("now"); }, [focusTarget]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [rows, setRows] = useState<Activity[]>([]), [error, setError] = useState("");
  const [session, setSession] = useState<DeviceSession | null>(null);
  const [items, setItems] = useState<SyncItem[]>([]);
  const [binding, setBinding] = useState(context.identity?.token ?? "");
  const identityToken = useRef(context.identity?.token);
  const pairingRequested = useRef(false);
  const [pairingCompleted, setPairingCompleted] = useState(false);
  useEffect(() => {
    const session = new DeviceSession({ ...context, label: preference("octoooo.deviceLabel", "Anyvia Web").trim() || "Anyvia Web", changed: (state) => { if (state.state === "pairing") pairingRequested.current = true; if (state.state === "ready" && pairingRequested.current) { pairingRequested.current = false; setPairingCompleted(true); } setConnection(state); if (state.state === "revoked") { pairingRequested.current = false; setPairingCompleted(false); setView("inbox"); } if (state.state !== "ready") { setRows([]); setItems([]); setSelected(null); } },
      saveIdentity: (value) => {
        if (!value) clearPendingIdentity(base, identityToken.current);
        identityToken.current = value?.token;
        localStorage.setItem(`anyvia.device.v1:${base}`, JSON.stringify(value ?? { id: context.id })); setBinding(value?.token ?? "");
      },
      synchronized: () => { try { setRows(activities(context.client.cache.list())); setItems(context.client.cache.list()); } catch (error) { setRows([]); setItems([]); setSelected(null); setError(error instanceof Error ? error.message : t("device.device.message012")); } } });
    setSession(session); session.start(); return () => session.stop();
  }, [base, context]);
  useEffect(() => {
    onActions?.(connection.state === "ready" ? { client: context.client, id: context.id, scopes: connection.scopes } : null);
    return () => onActions?.(null);
  }, [connection, context, onActions]);
  useEffect(() => {
    if (connection.state !== "ready" || !session || !["source", "desk", "usage"].includes(view)) return;
    let pending = false;
    const refresh = () => { if (!document.hidden && !pending) { pending = true; void session.refresh().finally(() => { pending = false; }); } };
    refresh(); const timer = setInterval(refresh, 60000); document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [connection.state, session, view]);
  async function action(id: string, name: "read" | "dismiss") {
    setError("");
    try { await context.client.request(`/v1/activities/${encodeURIComponent(id)}/${name}`, { method: "POST", body: "{}" }); await context.client.sync(); setRows(activities(context.client.cache.list())); }
    catch (error) { setError(error instanceof Error ? error.message : t("device.device.message013")); }
  }
  function reset() {
    if (!window.confirm(t("device.device.message014"))) return;
    session?.stop();
    clearPendingIdentity(base, binding);
    const bridge = desktopBridge();
    if (bridge) bridge.reset();
    else { localStorage.removeItem(`anyvia.device.v1:${base}`); location.reload(); }
  }
  function closePairing() { pairingRequested.current = false; session?.stop(); disconnect(); }
  const loadConsumption = useCallback(() => context.client.consumption(), [context]);
  const ready = connection.state === "ready", selectedActivity = ready ? rows.find(row => row.id === selected) : undefined;
  if (!active) return null;
  return <Shell title={t("device.device.message015")} status={connection.message} statusIssue={connection.state==="offline"||connection.state==="revoked"} defaultSkin={focusExperience ? "paper" : "console"} navigation={view === "now" ? undefined : <Navigation state={navigation} />} tools={<>{tools}{view === "now" ? <button className="btn" onClick={() => setMenuOpen(true)}>其他功能</button> : null}<SearchPalette pages={navigation.visible} select={setView} activities={ready ? rows : []} openActivity={id => setSelected(id)} /></>}>
    {menuOpen ? <Dialog title="其他功能" close={() => setMenuOpen(false)}><div className="focus-menu">{navigation.visible.map(page => <button className="btn" key={page.id} onClick={() => { setMenuOpen(false); setView(page.id); }}>{page.label}</button>)}</div></Dialog> : null}
    {pairingCompleted && ready ? <section className="connect-panel" aria-live="polite"><h1>{t("device.device.pairing.success")}</h1><p>{t("device.device.pairing.successDetail")}</p><button className="btn primary" onClick={() => { setPairingCompleted(false); setView(focusExperience ? "now" : "inbox"); }}>{t("device.device.pairing.done")}</button></section> : view === "settings" && connection.state !== "pairing" ? <section className="settings-page"><h1>{t("device.device.message016")}</h1><p>{base}</p><Preferences /><WidgetSettings /><NavigationSettings state={navigation} /><div className="action-row"><button className="btn" onClick={disconnect}>{approvePairing ? t("device.device.message017") : t("device.device.message018")}</button><button className="btn" onClick={reset}>{t("device.device.message019")}</button></div></section> : !ready ? <section id={approvePairing ? "desktop-onboarding" : undefined} className="connect-panel"><h1>{connection.state === "pairing" ? t("device.device.message020") : t("device.device.message021")}</h1><p>{connection.message}</p>{connection.code ? <><p className="pairing-digits" aria-label={t("device.device.message022", { p0: connection.code.split("").join(" ") })}>{connection.code}</p><p>{t("device.device.message023")}{new Date(connection.expiresAt!).toLocaleTimeString()}</p>{approvePairing ? <button id="desktop-connect" className="btn primary" onClick={event => { const button = event.currentTarget; button.disabled = true; void approvePairing(connection.code!).catch(error => { setError(error instanceof Error ? error.message : t("device.device.message024")); if (button.isConnected) button.disabled = false; }); }}>{t("device.device.message025")}</button> : null}</> : null}{connection.state === "pairing" ? <div className="action-row"><button className="btn" onClick={closePairing}>{t("device.device.pairing.cancel")}</button><button className="btn" onClick={closePairing}>{t("device.device.pairing.close")}</button></div> : <button className="btn" onClick={closePairing}>{t("device.device.message026")}</button>}</section> : view === "now" ? <PersonalFocus key={`focus:${binding}:${JSON.stringify(focusTarget)}`} target={focusTarget} client={context.client} binding={`${base}:${binding}`} session={session} voiceAllowed={connection.scopes.includes("reply:create")} legacy={() => setView("tasks")} /> : view === "consumption" ? connection.scopes.includes("consumption:view") ? <Consumption key={binding} load={loadConsumption} /> : <section><h1>{t("device.device.message027")}</h1><p>{t("device.device.message028")}</p></section> : view === "history" ? <History key={binding} client={context.client} /> : view === "desk" ? <Dashboard key={`desk:${binding}`} client={context.client} items={items} status={connection.message} deviceId={context.id} /> : view === "usage" ? <UsagePanel key={`usage:${binding}`} client={context.client} items={items} allowed={connection.scopes.includes("quota:view")} /> : view === "source" ? <SourcePanel client={context.client} /> : view === "assistant" ? <Assistant key={binding} client={context.client} session={session} voiceAllowed={connection.scopes.includes("reply:create")} /> : view === "tasks" ? <Tasks key={binding} client={context.client} binding={`${base}:${binding}`} /> : <section><h1>{t("device.device.message029")}</h1>{!rows.length ? <p>{t("device.device.message030")}</p> : null}<ul className="activity-list">{rows.map((row) => <li key={row.id}><h2>{row.title}</h2><button className="btn" aria-label={t("device.device.message031", { p0: row.title })} onClick={() => setSelected(row.id)}>{t("device.device.message032")}</button><p className="activity-body">{row.body}</p><p className="activity-meta">{row.status} · <time dateTime={row.updated_at}>{new Date(row.updated_at).toLocaleString()}</time></p><div className="action-row"><button className="btn" disabled={!connection.scopes.includes("activity:read")} onClick={() => void action(row.id, "read")}>{t("device.device.message033")}</button><button className="btn" disabled={!connection.scopes.includes("activity:read")} onClick={() => void action(row.id, "dismiss")}>{t("device.device.message034")}</button></div></li>)}</ul><Reply key={binding} client={context.client} allowed={connection.scopes.includes("reply:create")} /></section>}
    {selectedActivity && !pairingCompleted ? <ActivityDetails key={`detail:${binding}:${selectedActivity.id}`} activity={selectedActivity} close={() => setSelected(null)}><div className="action-row"><button className="btn" disabled={!connection.scopes.includes("activity:read")} onClick={() => { void action(selectedActivity.id, "read"); }}>{t("device.device.message035")}</button><button className="btn" disabled={!connection.scopes.includes("activity:read")} onClick={() => { void action(selectedActivity.id, "dismiss"); }}>{t("device.device.message036")}</button><button className="btn" onClick={() => document.dispatchEvent(new CustomEvent("anyvia:speak-activity", { detail: { id: selectedActivity.id } }))}>{t("device.device.message037")}</button></div><Reply client={context.client} allowed={connection.scopes.includes("reply:create")} activityId={selectedActivity.id} /></ActivityDetails> : null}
    {ready && !pairingCompleted && view !== "now" ? <DevicePresentation key={`presentation:${binding}`} client={context.client} session={session} settings={view === "settings"} /> : null}
    <p role="alert">{error}</p></Shell>;
}
