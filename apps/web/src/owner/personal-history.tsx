import { useEffect, useRef, useState } from "react";
import type { PersonalRecordHistory, PersonalRecordHistoryEntry, PersonalRecordVersion } from "@anyvia/contracts/types";
import type { OwnerClient } from "./client.js";
import "./personal-history.css";

const states = { confirmed: "当时已确认", candidate: "当时为候选", conflicted: "当时存在冲突", deleted: "当时已删除" };
const actors = { owner: "本人提供", external_agent: "外部来源（含导入文件）", representative: "个人代表", model: "模型生成" };
const when = (value: number) => new Date(value).toLocaleString();

export function PersonalHistory({ client, spaceId, recordId, onClose }: {
  client: OwnerClient; spaceId: string; recordId: string; onClose(): void;
}) {
  const [history, setHistory] = useState<PersonalRecordHistory | null>(null);
  const [entries, setEntries] = useState<PersonalRecordHistoryEntry[]>([]);
  const [version, setVersion] = useState<PersonalRecordVersion | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const epoch = useRef(0), closed = useRef(false), request = useRef<AbortController | null>(null);
  const timer = useRef<number | null>(null), heading = useRef<HTMLHeadingElement>(null);
  const closeCallback = useRef(onClose); closeCallback.current = onClose;

  function abort() {
    epoch.current++; request.current?.abort(); request.current = null;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }
  function clear() { setHistory(null); setEntries([]); setVersion(null); setError(""); setBusy(false); }
  function close() { closed.current = true; abort(); clear(); closeCallback.current(); }
  async function read<T>(path: string, accept: (value: T) => void) {
    abort(); if (closed.current) return;
    const generation = epoch.current, controller = new AbortController(); request.current = controller;
    const timeout = window.setTimeout(() => controller.abort(new Error("节点响应超时，请重新加载历史。")), 15000); timer.current = timeout;
    setBusy(true); setError("");
    try {
      const result = await client.request<T>(path, { signal: controller.signal });
      if (!closed.current && generation === epoch.current) accept(result);
    } catch (failure) {
      if (!closed.current && generation === epoch.current) {
        setHistory(null); setEntries([]); setVersion(null);
        setError(failure instanceof Error ? failure.message : "历史读取未完成，请重新加载。");
      }
    } finally {
      window.clearTimeout(timeout); if (timer.current === timeout) timer.current = null;
      if (!closed.current && generation === epoch.current) { request.current = null; setBusy(false); }
    }
  }
  function load(cursor: string | null = null) {
    setVersion(null);
    if (!cursor) { setEntries([]); setHistory(null); }
    const query = new URLSearchParams({ spaceId, id: recordId, limit: "20", ...(cursor ? { cursor } : {}) });
    void read<PersonalRecordHistory>(`/v3/owner/personal/record-history?${query}`, result => {
      setHistory(result); setEntries(previous => cursor ? [...previous, ...result.entries] : result.entries);
    });
  }
  function open(revision: number) {
    setVersion(null);
    const query = new URLSearchParams({ spaceId, id: recordId, revision: String(revision) });
    void read<PersonalRecordVersion>(`/v3/owner/personal/record-version?${query}`, setVersion);
  }
  useEffect(() => {
    closed.current = false; clear(); load();
    const off = client.onInvalidated(close);
    const hidden = () => { if (document.hidden) close(); };
    document.addEventListener("visibilitychange", hidden);
    return () => { closed.current = true; abort(); off(); document.removeEventListener("visibilitychange", hidden); };
  }, [client, spaceId, recordId]);
  useEffect(() => { heading.current?.focus(); }, [version]);

  return <section className="personal-page personal-history" aria-labelledby="personal-history-title">
    <div className="personal-actions"><button className="btn" onClick={close}>返回资料</button>
      {version ? <button className="btn" onClick={() => { abort(); setBusy(false); setVersion(null); }}>返回版本列表</button> : null}
      <button className="btn" disabled={busy} onClick={() => load()}>重新加载历史</button></div>
    <h2 id="personal-history-title" ref={heading} tabIndex={-1}>{version ? `版本 v${version.record.revision} 详情` : "资料版本历史"}</h2>
    <p className="personal-notice">这里只展示保存过的版本。当时已确认不等于当前可用或已获授权；历史正文不会自动进入上下文，也不能恢复旧行动权。当前节点删除资料会清除其历史正文，旧备份与外部副本需另行处理。</p>
    <p role="status">{busy ? "正在读取历史…" : ""}</p><p role="alert">{error}</p>
    {history?.earlierVersionsUnavailable ? <p className="personal-notice" data-testid="personal-history-gap">历史从迁移时 v{history.historyStartRevision} 开始，较早正文不可恢复。较早版本和来源链未保存，不能据此推断当时事实。</p> : null}
    {version ? <article className="personal-card" data-testid="personal-history-detail">
      <p className="personal-badge">历史快照 · {states[version.record.state]}</p>
      <h3>{version.record.semanticKey}</h3><p className="personal-body">{version.record.text}</p>
      <dl>
        <dt>记录时间</dt><dd>{when(version.recordedAt)}</dd>
        <dt>保存依据</dt><dd>{version.evidenceKind === "migrated_snapshot" ? "迁移时的真实当前版本快照；不代表记录了最初写入过程。" : "本节点观察到的版本写入"}</dd>
        <dt>当时来源</dt><dd>{actors[version.record.source.actor]} · {version.record.source.namespace} / {version.record.source.eventId} · 来源版本 {version.record.source.revision}</dd>
        <dt>派生来源</dt><dd>{version.record.source.derivedFrom.join("、") || "未声明派生来源"}</dd>
        <dt>当时用途限制</dt><dd>{version.record.purposes.join("、")}</dd>
        <dt>当时有效期</dt><dd>{version.record.validUntil === null ? "当时未设到期时间（不代表永久授权）" : when(version.record.validUntil)}</dd>
        <dt>当时 Case 范围</dt><dd>{version.record.caseId ?? "未指定 Case"}</dd>
      </dl>
    </article> : history ? <>
      <p>本页读取时当前版本 v{history.currentRevision}；本次分页只枚举至 v{history.highestRevision}。新增版本请重新加载。</p>
      <ol className="personal-history-list" aria-label="保存过的资料版本">{entries.map(entry => <li key={entry.revision}>
        <button className="btn" disabled={busy} onClick={() => open(entry.revision)}>查看版本 v{entry.revision}</button>
        <span>{when(entry.recordedAt)} · {entry.evidenceKind === "migrated_snapshot" ? "迁移快照" : "观察到的写入"}</span>
      </li>)}</ol>
      {!entries.length ? <p>当前没有可读取的已保存版本。</p> : null}
      {history.nextCursor ? <button className="btn" disabled={busy} onClick={() => load(history.nextCursor)}>加载更早版本</button> : <p>已到历史起点。</p>}
    </> : null}
  </section>;
}
