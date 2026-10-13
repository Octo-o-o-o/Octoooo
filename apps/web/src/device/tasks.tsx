import { Microphone } from "../shared/microphone.js";
import type { DeviceSession } from "@anyvia/client/session";
import type { AgentCatalog, AgentQueue } from "@anyvia/contracts/resources";
import "./focus.css";
import { createRequestId } from "@anyvia/client";
import { t } from "../shared/i18n.js";
import { useEffect, useRef, useState } from "react";
import { ClientFailure, type DeviceClient } from "@anyvia/client";
type Session = AgentCatalog["sessions"][number];
interface Message { id: string; text: string; state: string; result: string; reason: string }
interface Pending { request_id: string; session_id: string; text: string }
function object(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
const labels: Record<string, string> = { queued: t("device.tasks.message003"), dispatching: t("device.tasks.message004"), delivered: t("device.tasks.message005"), completed: t("device.tasks.message006"), delivery_unknown: t("device.tasks.message007"), cancelled: t("device.tasks.message008"), expired: t("device.tasks.message009"), failed: t("device.tasks.message010") };
export function Tasks({ client, binding, focused = false, voiceSession = null, voiceAllowed = false }: { client: DeviceClient; binding: string; focused?: boolean; voiceSession?: DeviceSession | null; voiceAllowed?: boolean }) {
  const key = "anyvia.pendingAgentRequest.v1";
  const [catalog, setCatalog] = useState<Session[]>([]), [session, setSession] = useState(""), [rows, setRows] = useState<Message[]>([]);
  const [text, setText] = useState(""), [status, setStatus] = useState(""), [busy, setBusy] = useState(false), [retry, setRetry] = useState(false);
  const [pending, setPending] = useState<Pending | null>(() => {
    try { const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null"); if (object(saved) && saved.binding === binding && object(saved.input) && ["request_id", "session_id", "text"].every((name) => typeof (saved.input as Record<string, unknown>)[name] === "string")) return saved.input as unknown as Pending; } catch { /* Corrupt local pending state cannot create a request. */ }
    try { sessionStorage.removeItem(key); } catch { /* Sending will fail closed if the outbox cannot be saved. */ } return null;
  });
  const generation = useRef(0), queueGeneration = useRef(0), flight = useRef(false);
  const drafts = useRef<Record<string, string>>({});
  const [recording, setRecording] = useState(false);
  const [projects, setProjects] = useState<AgentCatalog["projects"]>([]);
  function acceptQueue(value: AgentQueue) {
    setRows(value.messages);
    setCatalog(previous => previous.map(row => row.id === value.session.id ? { ...row, ...value.session, steer: value.steer } : row));
  }
  useEffect(() => {
    const current = ++generation.current;
    void client.catalog().then((value) => { if (generation.current !== current) return; const list = value.sessions; setCatalog(list); setProjects(value.projects); setSession(pending?.session_id ?? (focused ? "" : list[0]?.id ?? "")); }).catch((error: unknown) => { if (generation.current === current) setStatus(error instanceof Error ? error.message : t("device.tasks.message011")); });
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
    setRows([]);
    if (session) void client.queue(session).then((value) => { if (queueGeneration.current === current) acceptQueue(value); }).catch((error: unknown) => { if (queueGeneration.current === current) setStatus(error instanceof Error ? error.message : t("device.tasks.message012")); });
    else setRows([]);
    return () => { queueGeneration.current++; };
  }, [client, session]);
  function save(value: Pending | null) { if (value) sessionStorage.setItem(key, JSON.stringify({ binding, input: value })); else sessionStorage.removeItem(key); setPending(value); }
  async function refresh() {
    if (flight.current) return;
    flight.current = true; const current = generation.current; const queueTicket = ++queueGeneration.current; setBusy(true); setRetry(false);
    try {
      if (pending) {
        try { await client.receipt(pending.request_id); if (current !== generation.current) return; save(null); setText(""); setStatus(t("device.tasks.message013")); }
        catch (error) { if (current !== generation.current) return; if (error instanceof ClientFailure && error.status === 404) { setRetry(true); setStatus(t("device.tasks.message014")); } else throw error; }
      }
      if (session) { const value = await client.queue(session); if (current === generation.current && queueTicket === queueGeneration.current) acceptQueue(value); }
    } catch (error) { if (current === generation.current) setStatus(error instanceof Error ? error.message : t("device.tasks.message015")); }
    finally { if (current === generation.current) { flight.current = false; setBusy(false); } }
  }
  async function send(input: Pending) {
    if (flight.current) return;
    flight.current = true; const current = generation.current; const queueTicket = ++queueGeneration.current;
    try { save(input); } catch { flight.current = false; setStatus("无法保留原请求编号，尚未发送。请检查浏览器存储。"); return; }
    setBusy(true); setRetry(false);
    try {
      await client.submit(input); if (current !== generation.current) return;
      save(null); setText(""); delete drafts.current[input.session_id]; setStatus(t("device.tasks.message016"));
      const value = await client.queue(input.session_id); if (current === generation.current && queueTicket === queueGeneration.current) acceptQueue(value);
    } catch (error) { if (current === generation.current) setStatus(t("device.tasks.message018", { p0: error instanceof Error ? error.message : t("device.tasks.message017") })); }
    finally { if (current === generation.current) { flight.current = false; setBusy(false); } }
  }
  if (focused) {
    const selected = catalog.find(row => row.id === session);
    const project = projects.find(row => row.id === selected?.project_id);
    const latest = rows.at(-1);
    const switchSession = (next: string) => {
      queueGeneration.current++; setRows([]); setStatus(""); setRecording(false);
      if (session) drafts.current[session] = text;
      setText(drafts.current[next] ?? ""); setSession(next);
    };
    const sendable = !!selected && !selected.paused && !pending && !busy && !recording;
    return <section className="intent-focus" aria-label="现在 · 已授权会话">
      <header className="focus-heading"><p className="focus-eyebrow">ANYVIA / NOW</p><h1>接着，说。</h1><p>把下一句话交给正在一起工作的 Agent。</p></header>
      <div className="focus-destination"><label>本次交给<select value={session} disabled={busy || !!pending} onChange={event => switchSession(event.target.value)}><option value="">选择一个已授权会话</option>{catalog.map(row => <option key={row.id} value={row.id}>{row.title}{row.paused ? " · 已暂停" : ""}</option>)}</select></label>
        {selected ? <><p className="activity-meta">{project ? `${project.provider} · ${project.host} · ${project.name}` : "项目详情尚未取得"}</p><details><summary>核对接收方详情</summary><p className="activity-meta">工作区版本 {project?.workspace_revision ?? "未知"} · 会话 {selected.id}{selected.native_id ? ` · 原生 ${selected.native_id}` : " · 原生会话尚未绑定"}</p></details></> : <p>由你选定去向。不会默认交给列表中的第一个 Agent。</p>}
      </div>
      <div className="focus-workspace">
        <section className="focus-response" aria-label="当前回执"><p className="focus-eyebrow">{latest ? "当前回执" : "留白，等你的下一句"}</p>
          {latest ? <><h2>{labels[latest.state] ?? latest.state}</h2><p className="focus-response-text">{latest.result || (latest.state === "delivery_unknown" ? t("device.tasks.message027") : latest.reason || t("device.tasks.message028"))}</p><details><summary>核对原话与请求编号</summary><p className="activity-body">{latest.text}</p><p>{latest.id}</p></details></> : <h2>{selected ? "从这件事继续。" : "先确定和谁继续。"}</h2>}
          <p className="focus-caption">文字回执可用 · 收听待接入授权音频</p>
        </section>
        <section className="focus-compose" aria-label="表达下一句"><h2>你的下一句</h2>
          <Microphone key={session} session={voiceSession} disabled={!voiceAllowed || !selected || !!selected.paused || busy || !!pending} onActiveChange={setRecording} onText={value => setText(old => old ? `${old}\n${value}` : value)} />
          {!voiceAllowed && <p className="activity-meta">此设备未获语音输入权限，仍可输入文字。</p>}
          <label>核对文字后发送<textarea value={pending?.text ?? text} disabled={busy || !!pending || !selected || recording} maxLength={4000} onChange={event => setText(event.target.value)} placeholder="说出你希望它接着做的事…" /></label>
          <div className="action-row"><button className="btn primary" disabled={!sendable || !text.trim()} onClick={() => void send({ request_id: createRequestId(), session_id: session, text: text.trim() })}>发送这一句</button><button className="btn" disabled={busy || recording} onClick={() => void refresh()}>核对回执</button>{retry && pending ? <button className="btn" disabled={busy} onClick={() => void send(pending)}>使用原请求重试</button> : null}</div>
          {pending && <p>原请求 {pending.request_id} · 接收会话 {pending.session_id}。尚未确认结果，先核对回执，不会自动重发。</p>}
          {selected?.paused ? <p>此会话已暂停，请回原端处理；不会换用另一个会话。</p> : null}
          <p role="status">{status}</p><p className="focus-caption">录音只生成草稿。会话之间保留独立草稿；离开本页清除未发送内容。浏览器或转写不可用时请用文字。</p>
        </section>
      </div>
      {!catalog.length ? <p>{t("device.tasks.message026")}</p> : null}
      {rows.length > 1 && <details className="focus-history"><summary>更早的回执 · {rows.length - 1}</summary><ul className="activity-list">{rows.slice(0, -1).map(row => <li key={row.id}><h2>{labels[row.state] ?? row.state}</h2><p className="activity-body">{row.text}</p><p>{row.result || row.reason || t("device.tasks.message028")}</p></li>)}</ul></details>}
      <p className="focus-caption">已授权会话入口 · 仅显示此设备的提交与回执。个人事项和成果画布将分步接入。</p>
    </section>;
  }
  return <section><h1>{t("device.tasks.message019")}</h1><p>{t("device.tasks.message020")}</p><label>{t("device.tasks.message021")}<select value={session} disabled={busy || !!pending} onChange={(event) => setSession(event.target.value)}>{catalog.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}</select></label><label>{t("device.tasks.message022")}<textarea value={pending?.text ?? text} disabled={busy || !!pending} onChange={(event) => setText(event.target.value)} /></label><div className="action-row"><button className="btn primary" disabled={!session || !text.trim() || busy || !!pending} onClick={() => void send({ request_id: createRequestId(), session_id: session, text })}>{t("device.tasks.message023")}</button><button className="btn" disabled={busy} onClick={() => void refresh()}>{t("device.tasks.message024")}</button>{retry && pending ? <button className="btn" disabled={busy} onClick={() => void send(pending)}>{t("device.tasks.message025")}</button> : null}</div><p role="status">{status}</p>{!catalog.length ? <p>{t("device.tasks.message026")}</p> : null}<ul className="activity-list">{rows.map((row) => <li key={row.id}><h2>{labels[row.state] ?? row.state}</h2><p className="activity-body">{row.text}</p><p>{row.result || (row.state === "delivery_unknown" ? t("device.tasks.message027") : row.reason || t("device.tasks.message028"))}</p></li>)}</ul></section>;
}
