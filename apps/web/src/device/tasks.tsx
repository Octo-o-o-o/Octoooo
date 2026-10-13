import { createRequestId } from "@anyvia/client";
import { t } from "../shared/i18n.js";
import { useEffect, useRef, useState } from "react";
import { ClientFailure, type DeviceClient } from "@anyvia/client";
interface Session { id: string; title: string }
interface Message { id: string; text: string; state: string; result: string; reason: string }
interface Pending { request_id: string; session_id: string; text: string }
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
const labels: Record<string, string> = { queued: t("device.tasks.message003"), dispatching: t("device.tasks.message004"), delivered: t("device.tasks.message005"), completed: t("device.tasks.message006"), delivery_unknown: t("device.tasks.message007"), cancelled: t("device.tasks.message008"), expired: t("device.tasks.message009"), failed: t("device.tasks.message010") };
export function Tasks({ client, binding }: { client: DeviceClient; binding: string }) {
  const key = "anyvia.pendingAgentRequest.v1";
  const [catalog, setCatalog] = useState<Session[]>([]), [session, setSession] = useState(""), [rows, setRows] = useState<Message[]>([]);
  const [text, setText] = useState(""), [status, setStatus] = useState(""), [busy, setBusy] = useState(false), [retry, setRetry] = useState(false);
  const [pending, setPending] = useState<Pending | null>(() => {
    try { const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null"); if (object(saved) && saved.binding === binding && object(saved.input) && ["request_id", "session_id", "text"].every((name) => typeof (saved.input as Record<string, unknown>)[name] === "string")) return saved.input as unknown as Pending; } catch { /* Corrupt local pending state cannot create a request. */ }
    sessionStorage.removeItem(key); return null;
  });
  const generation = useRef(0), queueGeneration = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    void client.catalog().then((value) => { if (generation.current !== current) return; const list = value.sessions; setCatalog(list); setSession(pending?.session_id ?? list[0]?.id ?? ""); }).catch((error: unknown) => { if (generation.current === current) setStatus(error instanceof Error ? error.message : t("device.tasks.message011")); });
    return () => { generation.current++; };
  }, [client]);
  useEffect(() => {
    if (!pending) return;
    const current = generation.current; let live = true;
    setBusy(true); setRetry(false);
    void client.receipt(pending.request_id).then(() => {
      if (!live || current !== generation.current) return;
      save(null); setText(""); setStatus(t("device.tasks.message013"));
    }).catch((error: unknown) => {
      if (!live || current !== generation.current) return;
      if (error instanceof ClientFailure && error.status === 404) { setRetry(true); setStatus(t("device.tasks.message014")); }
      else setStatus(error instanceof Error ? error.message : t("device.tasks.message015"));
    }).finally(() => { if (live && current === generation.current) setBusy(false); });
    return () => { live = false; };
  }, [client]);
  useEffect(() => {
    const current = ++queueGeneration.current;
    if (session) void client.queue(session).then((value) => { if (queueGeneration.current === current) setRows(value.messages); }).catch((error: unknown) => { if (queueGeneration.current === current) setStatus(error instanceof Error ? error.message : t("device.tasks.message012")); });
    else setRows([]);
    return () => { queueGeneration.current++; };
  }, [client, session]);
  function save(value: Pending | null) { setPending(value); if (value) sessionStorage.setItem(key, JSON.stringify({ binding, input: value })); else sessionStorage.removeItem(key); }
  async function refresh() {
    const current = generation.current; setBusy(true); setRetry(false);
    try {
      if (pending) {
        try { await client.receipt(pending.request_id); if (current !== generation.current) return; save(null); setText(""); setStatus(t("device.tasks.message013")); }
        catch (error) { if (current !== generation.current) return; if (error instanceof ClientFailure && error.status === 404) { setRetry(true); setStatus(t("device.tasks.message014")); } else throw error; }
      }
      if (session) { const value = await client.queue(session); if (current === generation.current) setRows(value.messages); }
    } catch (error) { if (current === generation.current) setStatus(error instanceof Error ? error.message : t("device.tasks.message015")); }
    finally { if (current === generation.current) setBusy(false); }
  }
  async function send(input: Pending) {
    const current = generation.current; save(input); setBusy(true); setRetry(false);
    try {
      await client.submit(input); if (current !== generation.current) return;
      save(null); setText(""); setStatus(t("device.tasks.message016"));
      const value = await client.queue(input.session_id); if (current === generation.current) setRows(value.messages);
    } catch (error) { if (current === generation.current) setStatus(t("device.tasks.message018", { p0: error instanceof Error ? error.message : t("device.tasks.message017") })); }
    finally { if (current === generation.current) setBusy(false); }
  }
  return <section><h1>{t("device.tasks.message019")}</h1><p>{t("device.tasks.message020")}</p><label>{t("device.tasks.message021")}<select value={session} disabled={busy || !!pending} onChange={(event) => setSession(event.target.value)}>{catalog.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label><label>{t("device.tasks.message022")}<textarea value={pending?.text ?? text} disabled={busy || !!pending} onChange={(event) => setText(event.target.value)} /></label><div className="action-row"><button className="btn primary" disabled={!session || !text.trim() || busy || !!pending} onClick={() => void send({ request_id: createRequestId(), session_id: session, text })}>{t("device.tasks.message023")}</button><button className="btn" disabled={busy} onClick={() => void refresh()}>{t("device.tasks.message024")}</button>{retry && pending ? <button className="btn" disabled={busy} onClick={() => void send(pending)}>{t("device.tasks.message025")}</button> : null}</div><p role="status">{status}</p>{!catalog.length ? <p>{t("device.tasks.message026")}</p> : null}<ul className="activity-list">{rows.map((row) => <li key={row.id}><h2>{labels[row.state] ?? row.state}</h2><p className="activity-body">{row.text}</p><p>{row.result || (row.state === "delivery_unknown" ? t("device.tasks.message027") : row.reason || t("device.tasks.message028"))}</p></li>)}</ul></section>;
}
