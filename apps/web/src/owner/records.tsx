import type { DeviceActions } from "../device/device.js";
import { t } from "../shared/i18n.js";
import { ActivityDetails } from "../shared/activity.js";
import { useEffect, useRef, useState } from "react";
import { validateContract } from "@anyvia/contracts/browser";
import { contextModes, type Activity, type ContextMode, type ReplyRecord } from "@anyvia/contracts/types";
import type { OwnerClient } from "./client.js";
const failure = (error: unknown) => error instanceof Error ? error.message : t("owner.records.message001");
function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error(t("owner.records.message002"));
  return input as Record<string, unknown>;
}
export function OwnerHistory({ client, actions }: { client: OwnerClient; actions: DeviceActions | null }) {
  const [status, setStatus] = useState("all"), [revision, setRevision] = useState(0);
  return <section><h1>{t("owner.records.message003")}</h1><label htmlFor="history-status">{t("owner.records.message004")}</label><select id="history-status" value={status} onChange={event => setStatus(event.target.value)}><option value="all">{t("owner.records.message005")}</option><option value="unread">{t("owner.records.message006")}</option><option value="read">{t("owner.records.message007")}</option><option value="dismissed">{t("owner.records.message008")}</option></select><button className="btn" onClick={() => setRevision(value => value + 1)}>{t("owner.records.message009")}</button><ActivityPages key={`${status}:${revision}`} client={client} status={status} actions={actions} /></section>;
}
function ActivityPages({ client, status, actions }: { client: OwnerClient; status: string; actions: DeviceActions | null }) {
  const [rows, setRows] = useState<Activity[]>([]), [cursor, setCursor] = useState<string | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const live = useRef(true), inFlight = useRef(false);
  const [acting, setActing] = useState<string | null>(null), requests = useRef(new Map<string, number>());
  const canAct = actions?.scopes.includes("activity:read") === true;
  async function read(id: string) {
    const generation = (requests.current.get(id) ?? 0) + 1; requests.current.set(id, generation);
    const result = record(await client.request(`/v1/owner/activities/${encodeURIComponent(id)}`)).activity;
    if (!validateContract("activity", result).valid || (result as Activity).id !== id) throw Error(t("owner.records.message016"));
    if (live.current && requests.current.get(id) === generation) setRows(previous => previous.map(row => row.id === id ? result as Activity : row));
  }
  async function act(id: string, action: "read" | "dismiss") {
    if (!actions || !canAct || acting) return;
    requests.current.set(id, (requests.current.get(id) ?? 0) + 1); setActing(id); setError("");
    try {
      await actions.client.request(`/v1/activities/${encodeURIComponent(id)}/${action}`, { method: "POST", body: "{}" });
      try { await read(id); } catch { throw Error(t("owner.records.readbackFailed")); }
    } catch (error) { if (live.current) setError(failure(error)); }
    finally { if (live.current) setActing(null); }
  }
  function controls(row: Activity) { return <div className="action-row"><button className="btn" disabled={!canAct || acting !== null || row.status !== "unread"} onClick={() => void act(row.id, "read")}>{t("owner.records.markRead")}</button><button className="btn" disabled={!canAct || acting !== null || row.status === "dismissed"} onClick={() => void act(row.id, "dismiss")}>{t("owner.records.dismiss")}</button></div>; }

  async function load(next: string | null) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError("");
    try {
      const result = record(await client.request(`/v1/owner/activities?status=${status}&limit=50${next ? `&cursor=${encodeURIComponent(next)}` : ""}`));
      if (!Array.isArray(result.activities) || !result.activities.every(row => validateContract("activity", row).valid) || !(result.next_cursor === null || typeof result.next_cursor === "string")) throw Error(t("owner.records.message010"));
      if (live.current) { setRows(previous => next ? [...previous, ...(result.activities as Activity[]).filter(row => !previous.some(prior => prior.id === row.id))] : result.activities as Activity[]); setCursor(result.next_cursor as string | null); }
    } catch (error) { if (live.current) setError(failure(error)); }
    finally { inFlight.current = false; if (live.current) setBusy(false); }
  }
  useEffect(() => { live.current = true; void load(null); return () => { live.current = false; }; }, [client, status]);
  return <><ul className="activity-list">{rows.map(row => <li key={row.id}><h2>{row.title}</h2><button className="btn" aria-label={t("owner.records.message011", { p0: row.title })} onClick={() => setSelected(row.id)}>{t("owner.records.message012")}</button><p className="activity-body">{row.body}</p><p>{row.status} · {row.updated_at}</p>{controls(row)}</li>)}</ul>
    {!canAct ? <p>{t("owner.records.actionPairing")}</p> : null}
    {!busy && !rows.length && !error ? <p>{t("owner.records.message013")}</p> : null}{busy ? <p role="status">{t("owner.records.message014")}</p> : null}
    {rows.find(row => row.id === selected) ? <OwnerActivityDetails key={selected!} initial={rows.find(row => row.id === selected)!} client={client} load={() => read(selected!)} close={() => setSelected(null)}>{controls(rows.find(row => row.id === selected)!)}<p role="alert">{error}</p></OwnerActivityDetails> : null}
    {cursor ? <button className="btn" disabled={busy} onClick={() => void load(cursor)}>{t("owner.records.message015")}</button> : null}<p role="alert">{error}</p></>;
}
function OwnerActivityDetails({ initial, client, close, load, children }: { initial: Activity; client: OwnerClient; close(): void; load(): Promise<void>; children: React.ReactNode }) {
  const [error, setError] = useState("");
  useEffect(() => { let live = true; void load().catch(error => { if (live) setError(failure(error)); }); return () => { live = false; }; }, [initial.id, client]);
  return <ActivityDetails activity={initial} close={close} why={() => client.request(`/v1/activities/${encodeURIComponent(initial.id)}/why`)}>{children}<p role="alert">{error}</p></ActivityDetails>;
}
export function OwnerReplies({ client }: { client: OwnerClient }) {
  const [rows, setRows] = useState<ReplyRecord[]>([]), [error, setError] = useState(""), [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    void client.request("/v1/test-inbox").then(value => {
      const replies = record(value).replies;
      if (!Array.isArray(replies) || !replies.every(value => {
        const row = record(value);
        return ["id", "device_id", "text", "created_at", "correlation_id"].every(key => typeof row[key] === "string") &&
          (row.activity_id === null || typeof row.activity_id === "string") && (row.request_id === null || typeof row.request_id === "string");
      })) throw Error(t("owner.records.message017"));
      if (live) setRows(replies as ReplyRecord[]);
    }).catch(error => { if (live) setError(failure(error)); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [client]);
  return <section><h1>{t("owner.records.message018")}</h1><p>{t("owner.records.message019")}</p>{loading ? <p role="status">{t("owner.records.message020")}</p> : !rows.length && !error ? <p>{t("owner.records.message021")}</p> : null}<ul className="activity-list">{rows.map(row => <li key={row.id}><p className="activity-body">{row.text}</p><p>{row.device_id} · {row.created_at}</p><p>{t("owner.records.message022")}{row.id}</p></li>)}</ul><p role="alert">{error}</p></section>;
}
export function RoutingContext({ client }: { client: OwnerClient }) {
  const [value, setValue] = useState<ContextMode | "">(""), [error, setError] = useState(""), [busy, setBusy] = useState(true);
  const live = useRef(true);
  const decode = (value: unknown): ContextMode => { const context = record(value).context; if (!contextModes.includes(context as ContextMode)) throw Error(t("owner.records.message023")); return context as ContextMode; };
  useEffect(() => { live.current = true; void client.request("/v1/context").then(result => { if (live.current) setValue(decode(result)); }).catch(error => { if (live.current) setError(failure(error)); }).finally(() => { if (live.current) setBusy(false); }); return () => { live.current = false; }; }, [client]);
  async function update(context: ContextMode) {
    setBusy(true); setError("");
    try { const result = record(await client.request("/v1/context", { method: "POST", body: JSON.stringify({ context }) })); if (live.current) setValue(decode(result.context)); }
    catch (error) { if (live.current) setError(failure(error)); }
    finally { if (live.current) setBusy(false); }
  }
  return <section><h1>{t("owner.records.message024")}</h1><p>{t("owner.records.message025")}</p><div className="action-row">{contextModes.map(mode => <button className="btn" key={mode} aria-pressed={value === mode} disabled={busy || !value} onClick={() => void update(mode)}>{mode === "home" ? t("owner.records.message026") : mode === "away" ? t("owner.records.message027") : t("owner.records.message028")}</button>)}</div><p role="alert">{error}</p></section>;
}
