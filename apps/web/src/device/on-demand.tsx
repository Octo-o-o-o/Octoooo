import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ClientFailure, DeviceClient, type AgentInputTarget, type SyncItem } from "@anyvia/client";
import { OnDemandAudio, OnDemandClient, shortResult, type OnDemandPhase } from "@anyvia/client/on-demand";
import { Microphone } from "../shared/microphone.js";
import { loadDeviceIdentity } from "../shared/device-identity.js";
import { t, type MessageKey } from "../shared/i18n.js";
import { Shell, Preferences } from "../shared/shell.js";
import { IndexedDbOnDemandJournal, onDemandBinding } from "./on-demand-journal.js";
import "./on-demand.css";

type Intent = "start" | "follow" | "progress" | "attention";
const intentKeys: Record<Intent, MessageKey> = { start: "device.onDemand.start", follow: "device.onDemand.follow", progress: "device.onDemand.progress", attention: "device.onDemand.attention" };
const phaseKeys: Record<OnDemandPhase, MessageKey> = {
  idle: "device.onDemand.phaseIdle", loading: "device.onDemand.phaseLoading", sending: "device.onDemand.phaseSending", accepted: "device.onDemand.phaseAccepted",
  unknown: "device.onDemand.phaseUnknown", offline: "device.onDemand.phaseOffline", failed: "device.onDemand.phaseFailed", unauthorized: "device.onDemand.phaseUnauthorized",
};
function regularMode(): string { const url = new URL(location.href); url.searchParams.delete("experience"); return url.href; }
// AgentMessageView intentionally permits future string states. Only known queue states
// get a label; unknown values (including object prototype names) never imply success.
const receiptKeys = new Map<string, MessageKey>([
  ["queued", "device.onDemand.receiptQueued"], ["dispatching", "device.onDemand.receiptDispatching"],
  ["delivered", "device.onDemand.receiptDelivered"], ["completed", "device.onDemand.receiptCompleted"],
  ["delivery_unknown", "device.onDemand.receiptDeliveryUnknown"], ["cancelled", "device.onDemand.receiptCancelled"],
  ["expired", "device.onDemand.receiptExpired"], ["failed", "device.onDemand.receiptFailed"],
]);
function receiptState(state: string): string { return t(receiptKeys.get(state) ?? "device.onDemand.receiptUnknown"); }
const draftByteLimit = 16384;
function draftBytes(text: string): number { return new TextEncoder().encode(text).byteLength; }
function failure(error: unknown): string {
  // These are explicit local journal messages, not arbitrary SDK/server diagnostics.
  const journalKeys: MessageKey[] = ["device.onDemand.journalInvalid", "device.onDemand.journalUnavailable", "device.onDemand.journalConflict"];
  if (error instanceof Error) {
    const journal = journalKeys.find(key => error.message === t(key));
    if (journal) return t(journal);
  }
  if (!(error instanceof ClientFailure)) return t("device.onDemand.failed");
  switch (error.status) {
    case 0: return t("device.onDemand.errorConnection");
    case 400: case 413: return t("device.onDemand.errorInput");
    case 401: case 403: case 423: return t("device.onDemand.errorAuthorization");
    case 404: return t("device.onDemand.errorNotFound");
    case 409: return t("device.onDemand.errorConflict");
    case 429: return t("device.onDemand.errorBusy");
    default: return t(error.status >= 500 ? "device.onDemand.errorService" : "device.onDemand.failed");
  }
}
function voiceFailure(error: unknown): string {
  if (error instanceof DOMException) {
    if (["NotAllowedError", "SecurityError"].includes(error.name)) return t("device.onDemand.voicePermission");
    if (["NotFoundError", "NotReadableError", "AbortError", "OverconstrainedError"].includes(error.name)) return t("device.onDemand.voiceDevice");
  }
  if (error instanceof ClientFailure) {
    if ([401, 403, 423].includes(error.status)) return t("device.onDemand.voiceAuthorization");
    if ([400, 413].includes(error.status)) return t("device.onDemand.voiceInvalid");
    if (error.status === 409) return t("device.onDemand.voiceBusy");
  }
  return t("device.onDemand.voiceUnavailable");
}
function field(item: SyncItem, name: string): string { const value = item.value as Record<string, unknown>; return typeof value[name] === "string" ? value[name] : ""; }

/** Bootstrap is local-only. No DeviceSession is constructed in this mode. */
export function OnDemandDevice({ base, disconnect }: { base: string; disconnect(): void }) {
  const [client, setClient] = useState<OnDemandClient | null>(null);
  const [error, setError] = useState(""), [unpaired, setUnpaired] = useState(false), [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true, owned: OnDemandClient | null = null;
    setClient(null); setError(""); setUnpaired(false);
    const setup = async () => {
      try {
        const { identity } = loadDeviceIdentity(base);
        if (!identity?.token) { if (live) setUnpaired(true); return; }
        const device = new DeviceClient({ baseUrl: base }); device.bind(identity);
        const binding = await onDemandBinding(base, identity);
        if (!live) { device.invalidate(); return; }
        owned = new OnDemandClient(device, { binding, journal: new IndexedDbOnDemandJournal(binding) });
        await owned.restore();
        if (live) setClient(owned);
      } catch (cause) { if (live) setError(failure(cause)); owned?.dispose(); }
    };
    void setup();
    const storage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== `anyvia.device.v1:${base}`) return;
      owned?.sleep(); setClient(null); setError(t("device.onDemand.storageChanged")); setRevision(value => value + 1);
    };
    window.addEventListener("storage", storage);
    return () => { live = false; window.removeEventListener("storage", storage); owned?.dispose(); };
  }, [base, revision]);
  if (client) return <OnDemandPanel client={client} disconnect={disconnect} />;
  return <Shell title={t("device.onDemand.title")} status={error || t("device.onDemand.localLoading")} statusIssue={!!error} defaultSkin="paper">
    <section className="on-demand"><h1>{t("device.onDemand.title")}</h1><p>{unpaired ? t("device.onDemand.notPaired") : error || t("device.onDemand.localLoading")}</p>
      <div className="action-row"><a className="btn" href={regularMode()}>{t(unpaired ? "device.onDemand.pair" : "device.onDemand.regular")}</a><button className="btn" onClick={disconnect}>{t("device.onDemand.gateway")}</button></div>
      {error && <p role="alert">{error}</p>}
    </section>
  </Shell>;
}

export function OnDemandPanel({ client, disconnect }: { client: OnDemandClient; disconnect(): void }) {
  const state = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const [intent, setIntent] = useState<Intent>("start"), [project, setProject] = useState(""), [session, setSession] = useState("");
  const [text, setText] = useState(""), [confirmed, setConfirmed] = useState(false), [sleeping, setSleeping] = useState(false), [error, setError] = useState("");
  const generation = useRef(0), active = useRef(true), flight = useRef(false);
  const audio = useMemo(() => new OnDemandAudio(client.device), [client]);
  const [recording, setRecording] = useState(false);
  const textBytes = draftBytes(text), overByteLimit = textBytes > draftByteLimit;
  const validDraft = !!text.trim() && !text.includes("\0") && !overByteLimit;
  const busy = state.phase === "loading" || state.phase === "sending";
  const uncertain = state.record?.phase === "uncertain";
  const selectedProject = state.catalog?.projects.find(row => row.id === project);
  const selectedSession = state.catalog?.sessions.find(row => row.id === session);
  const progressSession = selectedSession ?? (intent === "progress" && state.queue?.session.id === session ? state.queue.session : null);
  const target: AgentInputTarget | null = intent === "start" && selectedProject ? { project_id: selectedProject.id, workspace_revision: selectedProject.workspace_revision }
    : intent === "follow" && selectedSession && !selectedSession.paused ? { session_id: selectedSession.id } : null;
  const targetLabel = intent === "start" ? selectedProject ? `${selectedProject.provider} · ${selectedProject.host} · ${selectedProject.name}` : ""
    : intent === "progress" ? progressSession?.title ?? "" : selectedSession?.title ?? "";
  const activities = state.items.filter(item => item.kind === "activity");
  const visibleReceipt = state.receipt && ((intent === "start" && state.record?.target.project_id === project)
    || ((intent === "follow" || intent === "progress") && state.receipt.session_id === session)) ? state.receipt : null;
  const receiptText = visibleReceipt?.result || visibleReceipt?.reason || "";
  const queueText = intent === "progress" && state.queue?.session.id === session ? state.queue.messages.at(-1)?.result : "";
  const previewText = sleeping ? t("device.onDemand.hiddenPreview") : state.stale ? t("device.onDemand.emptyPreview")
    : receiptText || queueText || (intent === "attention" && activities[0] ? field(activities[0], "title") : t("device.onDemand.emptyPreview"));

  function clearDraft() { setText(""); setConfirmed(false); setProject(""); setSession(""); setError(""); }
  function sleep() { generation.current++; flight.current = false; audio.cancel(); setRecording(false); client.sleep(); clearDraft(); setSleeping(true); }
  useEffect(() => {
    active.current = true;
    const hidden = () => { if (document.hidden) sleep(); };
    const pagehide = () => sleep();
    document.addEventListener("visibilitychange", hidden); window.addEventListener("pagehide", pagehide);
    if (document.hidden) sleep();
    return () => { active.current = false; generation.current++; document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", pagehide); audio.cancel(); client.sleep(); };
  }, [client, audio]);
  useEffect(() => { if (state.stale) setConfirmed(false); if (state.phase === "unauthorized") clearDraft(); }, [state.stale, state.phase]);
  async function run(work: () => Promise<void>, onSuccess?: () => void) {
    if (flight.current) return;
    flight.current = true; const current = generation.current; setError("");
    try { await work(); if (active.current && current === generation.current) onSuccess?.(); }
    catch (cause) { if (active.current && current === generation.current) setError(failure(cause)); }
    finally { if (active.current && current === generation.current) flight.current = false; }
  }
  function choose(next: Intent) { setIntent(next); setConfirmed(false); setText(""); setError(""); }
  const displayStatus = t(phaseKeys[state.phase]);
  return <Shell title={t("device.onDemand.title")} status={displayStatus} statusIssue={["unknown", "offline", "failed", "unauthorized"].includes(state.phase)} defaultSkin="paper">
    <section className="on-demand">
      <header className="on-demand-heading"><h1>{t("device.onDemand.title")}</h1><p>{t("device.onDemand.intro")}</p></header>
      <div className="on-demand-layout">
        <figure className="on-demand-preview">
          <div className="on-demand-card" aria-label={t("device.onDemand.preview")}>
            <div className="on-demand-card-brand">ANYVIA</div>
            <h2>{t(sleeping ? "device.onDemand.hiddenPreview" : intentKeys[intent])}</h2>
            <p className="on-demand-card-excerpt">{shortResult(previewText, 72).text}</p>
            <div className="on-demand-card-footer"><span>{!sleeping && !state.stale && state.fetchedAt !== null ? t("device.onDemand.cardCache", { p0: new Date(state.fetchedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }) }) : t("device.onDemand.cardOffline")}</span><span>{t("device.onDemand.battery")} · {t("device.onDemand.networkUnknown")}</span></div>
          </div>
          <figcaption>{t("device.onDemand.preview")}<br />{t("device.onDemand.previewNote")}</figcaption>
        </figure>
        <div className="on-demand-controls">
          <div className="action-row"><button className="btn" onClick={sleep}>{t("device.onDemand.privacy")}</button><button className="btn" onClick={sleep}>{t("device.onDemand.sleep")}</button></div>
          {sleeping ? <section><p>{t("device.onDemand.sleeping")}</p><button className="btn primary" disabled={busy || recording} onClick={() => { void run(() => client.restore(), () => setSleeping(false)); }}>{t("device.onDemand.wake")}</button></section> : <>
            <fieldset className="on-demand-intents"><legend>{t("device.onDemand.choose")}</legend>{(Object.keys(intentKeys) as Intent[]).map(value => <button key={value} className={`btn${value === intent ? " primary" : ""}`} aria-pressed={value === intent} disabled={busy || recording} onClick={() => choose(value)}>{t(intentKeys[value])}</button>)}</fieldset>
            <p role="status">{displayStatus}</p>
            <p className="on-demand-caption">{state.stale || state.fetchedAt === null ? t("device.onDemand.stale") : t("device.onDemand.cachedAt", { p0: new Date(state.fetchedAt).toLocaleString("zh-CN") })}</p>
            <p className="on-demand-caption">{t("device.onDemand.lease")}</p>
            {state.unchanged && <p>{t("device.onDemand.unchanged")}</p>}
            {uncertain && <p className="on-demand-warning">{t("device.onDemand.uncertain")}</p>}
            {intent !== "attention" && <section className="on-demand-section">
              <button className="btn" disabled={busy || recording} onClick={() => { setConfirmed(false); void run(() => client.catalog()); }}>{t("device.onDemand.catalog")}</button><p className="on-demand-caption">{t("device.onDemand.catalogHint")}</p>
              {intent === "start" ? <label>{t("device.onDemand.project")}<select aria-label={t("device.onDemand.project")} value={project} disabled={busy || recording || !!uncertain || !state.catalog} onChange={event => { setProject(event.target.value); setConfirmed(false); setText(""); }}><option value="">{t("device.onDemand.select")}</option>{state.catalog?.projects.map(row => <option key={row.id} value={row.id}>{row.name} · {row.provider} · {row.host}</option>)}</select></label>
                : <label>{t("device.onDemand.session")}<select aria-label={t("device.onDemand.session")} value={session} disabled={busy || recording || !state.catalog || (intent === "follow" && !!uncertain)} onChange={event => { setSession(event.target.value); setConfirmed(false); setText(""); }}><option value="">{t("device.onDemand.select")}</option>{intent === "progress" && !state.catalog && session && (state.queue?.session.id === session || state.receipt?.session_id === session) && <option value={session}>{progressSession?.title ?? session}</option>}{state.catalog?.sessions.map(row => <option key={row.id} value={row.id}>{row.title}{row.paused ? ` · ${t("device.onDemand.paused")}` : ""}</option>)}</select></label>}
              {targetLabel && <p>{t("device.onDemand.target", { p0: targetLabel })}</p>}
              {intent === "start" && selectedProject && <p className="on-demand-caption">{t("device.onDemand.revision", { p0: selectedProject.workspace_revision })}</p>}
              {(intent === "start" || intent === "follow") && <form onSubmit={event => {
                event.preventDefault();
                // Revalidate at the submit boundary too; never truncate the user's words.
                if (draftBytes(text) > draftByteLimit) { setConfirmed(false); setError(t("device.onDemand.draftTooLarge")); return; }
                if (!text.trim() || text.includes("\0")) { setConfirmed(false); setError(t("device.onDemand.draftInvalid")); return; }
                if (!target || !confirmed || uncertain || state.stale || busy || recording) return;
                const input = text; setConfirmed(false); void run(() => client.submit(target, input), () => setText(""));
              }}>
                <label>{t("device.onDemand.draft")}<textarea aria-label={t("device.onDemand.draft")} rows={5} value={text} aria-describedby="on-demand-draft-bytes on-demand-draft-limit" aria-invalid={overByteLimit} disabled={busy || recording || !!uncertain || !target || state.stale} onChange={event => { setText(event.target.value); setConfirmed(false); setError(""); }} /></label>
                <p id="on-demand-draft-bytes" className="on-demand-caption" aria-live="polite">{t("device.onDemand.draftBytes", { p0: textBytes, p1: draftByteLimit })}</p>
                <p id="on-demand-draft-limit" className={overByteLimit ? "on-demand-warning" : "on-demand-caption"}>{overByteLimit ? t("device.onDemand.draftTooLarge") : ""}</p>
                <Microphone key={`${intent}:${project}:${session}`} session={audio} formatError={voiceFailure} disabled={busy || !!uncertain || state.phase === "unauthorized" || (!recording && (!target || state.stale || !state.catalog?.projects.length))} onActiveChange={setRecording} onText={value => { setText(old => old ? `${old}\n${value}` : value); setConfirmed(false); setError(""); }} />
                <p className="on-demand-caption">{t("device.onDemand.voiceDraft")}</p>
                <label className="on-demand-confirm"><input type="checkbox" checked={confirmed} disabled={busy || recording || !!uncertain || !target || !validDraft || state.stale} onChange={event => setConfirmed(event.target.checked && validDraft)} />{t("device.onDemand.confirm")}</label>
                <button className="btn primary" type="submit" disabled={busy || recording || !!uncertain || !confirmed || !target || !validDraft || state.stale}>{t(intent === "start" ? "device.onDemand.sendNew" : "device.onDemand.sendFollow")}</button>
              </form>}
              {intent === "progress" && <button className="btn" disabled={busy || recording || !progressSession || state.stale} onClick={() => { void run(() => client.queue(session)); }}>{t("device.onDemand.queue")}</button>}
            </section>}
            {state.record ? <section className="on-demand-section"><h2>{t("device.onDemand.journal")}</h2><p className="on-demand-id">{state.record.requestId}</p><p>{t("device.onDemand.journalHint")}</p><button className="btn" disabled={busy || recording} onClick={() => { void run(() => client.reconcile(), () => { const receipt = client.getSnapshot().receipt; if (receipt) { setIntent("progress"); setSession(receipt.session_id); setText(""); setConfirmed(false); } }); }}>{t("device.onDemand.check")}</button></section> : intent === "progress" ? <p>{t("device.onDemand.noRecord")}</p> : null}
            {visibleReceipt && !state.stale && <section className="on-demand-section"><h2>{t("device.onDemand.receipt")}</h2><p>{t("device.onDemand.receiptState", { p0: receiptState(visibleReceipt.state) })}</p><p>{t("device.onDemand.receiptHint")}</p><p className="on-demand-result">{receiptText ? shortResult(receiptText, client.profile.summaryCharacters).text : t("device.onDemand.noResult")}</p><p className="on-demand-caption">{t("device.onDemand.excerpt")}</p><p className="on-demand-id">{t("device.onDemand.originalSession", { p0: visibleReceipt.session_id })}</p><p>{t("device.onDemand.crossScreen")}</p></section>}
            {intent === "progress" && state.queue && state.queue.session.id === session && !state.stale && <ul className="on-demand-results">{state.queue.messages.map(row => <li key={row.id}><p>{t("device.onDemand.receiptState", { p0: receiptState(row.state) })}</p><p className="on-demand-id">{row.id}</p><p className="on-demand-result">{shortResult(row.result || row.reason || t("device.onDemand.noResult"), client.profile.summaryCharacters).text}</p></li>)}</ul>}
            {intent === "attention" && <section className="on-demand-section"><h2>{t("device.onDemand.attention")}</h2><p>{t("device.onDemand.pageHint")}</p><div className="action-row"><button className="btn primary" disabled={busy || recording} onClick={() => { void run(() => client.refreshPage()); }}>{t("device.onDemand.pageLoad")}</button><button className="btn" disabled={busy || recording || state.stale || !state.page?.hasMore} onClick={() => { void run(() => client.nextPage()); }}>{t("device.onDemand.pageNext")}</button></div>
              {state.page && !state.stale && <><p>{t("device.onDemand.pagePosition", { p0: state.items.length ? state.page.offset + 1 : 0, p1: state.page.offset + state.items.length, p2: state.page.total })}</p>{!activities.length && <p>{t("device.onDemand.noActivities")}</p>}
                <ul className="on-demand-results">{activities.map(item => <li key={item.id}><h3>{field(item, "title") || t("device.onDemand.untitled")}</h3><p>{t(field(item, "status") === "read" ? "device.onDemand.activityRead" : field(item, "status") === "dismissed" ? "device.onDemand.activityDismissed" : "device.onDemand.activityUnread")}</p><p className="on-demand-result">{shortResult(field(item, "body"), client.profile.summaryCharacters).text}</p>{field(item, "status") === "unread" && <button className="btn" disabled={busy || recording} onClick={() => { void run(() => client.markRead(item.id)); }}>{t("device.onDemand.markRead")}</button>}</li>)}</ul>
              </>}
            </section>}
          </>}
          {error && <p role="alert" className="on-demand-error">{error}</p>}
        </div>
      </div>
      <footer className="on-demand-footer"><div className="action-row"><a className="btn" href={regularMode()}>{t("device.onDemand.regular")}</a><button className="btn" onClick={() => { sleep(); disconnect(); }}>{t("device.onDemand.gateway")}</button></div><details><summary>{t("device.onDemand.preferences")}</summary><Preferences defaultSkin="paper" /></details></footer>
    </section>
  </Shell>;
}
