import { useEffect, useRef, useState } from "react";
import type { PersonalAttachment, PersonalAttachmentLinks, PersonalRecord, PersonalRecordSearchResult, PersonalRecordSearchSnapshot, PersonalWriteBoundary } from "@anyvia/contracts/types";
import type { OwnerClient } from "./client.js";
import "./personal-attachments.css";

const api = "/v3/owner/personal/", maxFile = 1024 ** 3, memoryDownloadLimit = 32 * 1024 ** 2;
type AttachmentPage = { attachments: PersonalAttachment[]; nextCursor: string | null };
type SavePicker = (options: { suggestedName: string }) => Promise<{ createWritable(): Promise<WritableStream<Uint8Array>> }>;
function savePicker(): SavePicker | undefined { return (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker?.bind(window); }
function size(bytes: number) { return `${bytes.toLocaleString()} 字节（${(bytes / 1024 ** 2).toFixed(2)} MiB）`; }

const recordStates = { confirmed: "已确认", candidate: "候选", conflicted: "有冲突", deleted: "已删除" };
const recordKinds = { fact: "事实", preference: "偏好", direction: "方向", observation: "观察", context: "情境", case_requirement: "事项要求" };

function AttachmentLinksPanel({ client, spaceId, attachment, boundary }: { client: OwnerClient; spaceId: string; attachment: PersonalAttachment; boundary: PersonalWriteBoundary }) {
  const [links, setLinks] = useState<PersonalAttachmentLinks | null>(null);
  const [choices, setChoices] = useState<PersonalRecord[]>([]), [searchResult, setSearchResult] = useState<PersonalRecordSearchResult | null>(null);
  const [query, setQuery] = useState(""), [appliedQuery, setAppliedQuery] = useState("");
  const [selected, setSelected] = useState<PersonalRecord | null>(null);
  const [unlinking, setUnlinking] = useState<PersonalAttachmentLinks["links"][number] | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState(""), [paused, setPaused] = useState(false);
  const epoch = useRef(0), closed = useRef(false), controller = useRef<AbortController | null>(null), timer = useRef<number | null>(null), poll = useRef<number | null>(null);
  const attempts = useRef(0), snapshot = useRef<PersonalRecordSearchSnapshot | null>(null);
  function abort() {
    controller.current?.abort(); controller.current = null;
    if (timer.current !== null) window.clearTimeout(timer.current); timer.current = null;
    if (poll.current !== null) window.clearTimeout(poll.current); poll.current = null;
  }
  function clear() { setLinks(null); setChoices([]); setSearchResult(null); setQuery(""); setAppliedQuery(""); setSelected(null); setUnlinking(null); setError(""); setMessage(""); setBusy(false); setPaused(false); snapshot.current = null; attempts.current = 0; }
  async function run(action: (signal: AbortSignal, generation: number) => Promise<void>) {
    abort(); if (closed.current) return;
    const generation = ++epoch.current, request = new AbortController(); controller.current = request;
    const timeout = window.setTimeout(() => request.abort(new Error("关联操作超时，请刷新核对后重试。")), 15000); timer.current = timeout;
    setBusy(true); setError(""); setMessage("");
    try { await action(request.signal, generation); }
    catch (failure) {
      if (generation === epoch.current && !closed.current) {
        setSelected(null); setUnlinking(null); setLinks(null); setChoices([]); setSearchResult(null); snapshot.current = null;
        const reason: unknown = request.signal.aborted ? request.signal.reason : failure;
        setError(`${reason instanceof Error ? reason.message : "关联操作未完成。"} 请先刷新资料，再重新打开关联并核对当前版本后操作。`);
      }
    } finally { window.clearTimeout(timeout); if (timer.current === timeout) timer.current = null; if (generation === epoch.current) { setBusy(false); controller.current = null; } }
  }
  const current = (generation: number, signal: AbortSignal) => generation === epoch.current && !closed.current && !signal.aborted;
  function validateLinks(result: PersonalAttachmentLinks) {
    if (result.attachmentId !== attachment.id || result.attachmentRevision !== attachment.revision) throw new Error("附件版本已变化。");
  }
  async function loadLinks(signal: AbortSignal, generation: number, cursor?: string) {
    const result = await client.request<PersonalAttachmentLinks>(api + "attachment-links?" + new URLSearchParams({ spaceId, id: attachment.id, revision: String(attachment.revision), limit: "20", ...(cursor ? { cursor } : {}) }), { signal });
    if (!current(generation, signal)) return;
    validateLinks(result); setLinks(previous => cursor && previous ? { ...result, links: [...previous.links, ...result.links] } : result);
  }
  async function search(signal: AbortSignal, generation: number, text: string, cursor?: string) {
    if (!cursor) { setSelected(null); setChoices([]); setSearchResult(null); snapshot.current = null; }
    const result = await client.request<PersonalRecordSearchResult>(api + "record-search?" + new URLSearchParams({ spaceId, query: text, limit: "20", includeInactive: "true", ...(cursor ? { cursor } : {}) }), { signal });
    if (!current(generation, signal)) return;
    if (result.spaceId !== spaceId) throw new Error("可选资料的空间不一致。");
    setAppliedQuery(text); setSearchResult(result);
    if (result.state === "ready") {
      if (cursor && (!snapshot.current || (Object.keys(result.snapshot) as Array<keyof PersonalRecordSearchSnapshot>).some(key => snapshot.current![key] !== result.snapshot[key]))) throw new Error("可选资料分页已失效。");
      snapshot.current = result.snapshot; setChoices(previous => cursor ? [...previous, ...result.records] : result.records); setPaused(false);
    } else {
      setChoices([]); setSelected(null); snapshot.current = null;
      if (result.reason === "building" && attempts.current < 30) {
        attempts.current++;
        poll.current = window.setTimeout(() => {
          poll.current = null;
          if (current(generation, signal) && !document.hidden) void run((nextSignal, next) => search(nextSignal, next, text));
        }, Math.min(2500, 750 + attempts.current * 100));
      } else if (result.reason === "building") setPaused(true);
    }
  }
  async function refresh(signal: AbortSignal, generation: number) {
    attempts.current = 0; setPaused(false); setLinks(null); setSelected(null); setUnlinking(null);
    await loadLinks(signal, generation); if (current(generation, signal)) await search(signal, generation, query);
  }
  async function mutate(action: "link" | "unlink", recordId: string, recordRevision: number, signal: AbortSignal, generation: number) {
    const result = await client.request<PersonalAttachmentLinks>(api + "attachment-links", { method: "POST", signal,
      body: JSON.stringify({ expected: boundary, action, spaceId, id: attachment.id, revision: attachment.revision, recordId, recordRevision }) });
    if (!current(generation, signal)) return;
    validateLinks(result); setLinks(result); setSelected(null); setUnlinking(null);
    setMessage(action === "link" ? "关联已保存。资料状态和用途没有因此改变，附件未发送给 Agent。" : "关联已解除。即使这是最后一条关联，独立附件仍保留；删除附件需另行确认。");
  }
  useEffect(() => {
    closed.current = false; clear(); void run(refresh);
    const invalidated = () => { closed.current = true; epoch.current++; abort(); clear(); };
    const stop = client.onInvalidated(invalidated), hidden = () => { if (document.hidden) invalidated(); };
    document.addEventListener("visibilitychange", hidden);
    return () => { closed.current = true; epoch.current++; abort(); stop(); document.removeEventListener("visibilitychange", hidden); };
  }, [client, spaceId, attachment.id, attachment.revision]);
  return <fieldset className="personal-attachment-links" aria-label={`管理附件关联：${attachment.fileName}`}>
    <legend>关联到当前空间资料</legend>
    <p>关联只是整理关系，不会解析文件、确认候选或扩大用途。已显示的资料状态不代表当前未过期或已经获得行动授权。</p>
    <p>解除最后一条关联会保留独立附件。删除资料时，如果它是附件最后一条仍存在的关联，附件会按删除规则一并删除。</p>
    <button className="btn" disabled={busy} onClick={() => void run(refresh)}>刷新关联与资料</button>
    <p role="status">{busy ? "正在读取或更新关联…" : message}</p><p role="alert">{error}</p>
    <h4>已关联资料</h4>
    {links ? links.links.length ? <ul>{links.links.map(link => <li key={link.recordId}>
      <span>{link.semanticKey} · {recordKinds[link.kind]} · {recordStates[link.state]} · v{link.recordRevision}</span>
      <button className="btn" disabled={busy} onClick={() => setUnlinking(link)}>解除关联：{link.semanticKey}</button>
    </li>)}</ul> : <p>这个附件目前没有资料关联，仍作为独立附件保留。</p> : null}
    {links?.nextCursor ? <button className="btn" disabled={busy} onClick={() => void run((signal, generation) => loadLinks(signal, generation, links.nextCursor!))}>加载更多已关联资料</button> : null}
    {unlinking ? <div role="group" aria-label="确认解除附件关联"><p>确认解除与“{unlinking.semanticKey}”的关联？这不会删除独立附件。</p>
      <button className="btn" disabled={busy} onClick={() => void run((signal, generation) => mutate("unlink", unlinking.recordId, unlinking.recordRevision, signal, generation))}>确认解除关联</button>
      <button className="btn" disabled={busy} onClick={() => setUnlinking(null)}>取消解除关联</button></div> : null}
    <form onSubmit={event => { event.preventDefault(); attempts.current = 0; setPaused(false); void run((signal, generation) => search(signal, generation, query)); }}>
      <label htmlFor={`attachment-record-query-${attachment.id}`}>查找要关联的资料</label><input id={`attachment-record-query-${attachment.id}`} maxLength={200} value={query} disabled={busy} onChange={event => { setQuery(event.target.value); setSelected(null); }} />
      <button className="btn" disabled={busy}>查找关联资料</button>
    </form>
    {searchResult?.state === "not_ready" ? <p role="status">{searchResult.reason === "building" ? "资料索引正在建立" : searchResult.reason === "budget_limited" ? "资料索引达到资源预算，无法列出可选资料" : searchResult.reason === "stale" ? "资料索引已失效，请刷新" : "资料索引失败，请返回空间资料明确重建"}。{searchResult.progress ? `已索引 ${searchResult.progress.indexed} / ${searchResult.progress.total} 条。` : "暂无可确认的进度。"}{paused ? "自动检查已暂停，请手动刷新。" : ""}</p> : null}
    {searchResult?.state === "ready" ? <><p>可选资料：{appliedQuery || "当前空间"}，已加载 {choices.length} 条。请按标题和内容选择，无需输入资料编号。</p>
      {!choices.length ? <p>当前没有匹配的可选资料。</p> : <ul className="personal-attachment-record-choices">{choices.map(record => <li key={record.id}>
        <button className="btn" type="button" disabled={busy} aria-pressed={selected?.id === record.id} onClick={() => setSelected(record)}>选择资料：{record.semanticKey}，版本 {record.revision}</button>
        <p>{recordKinds[record.kind]} · {recordStates[record.state]}{record.validUntil !== null && record.validUntil <= Date.now() ? " · 已过期" : ""} · {record.text.slice(0, 160)}{record.text.length > 160 ? "…" : ""}</p>
      </li>)}</ul>}
      {searchResult.nextCursor ? <button className="btn" disabled={busy} onClick={() => void run((signal, generation) => search(signal, generation, appliedQuery, searchResult.nextCursor!))}>加载更多可选资料</button> : null}</> : null}
    {selected ? <p>已选：“{selected.semanticKey}”，版本 {selected.revision}。提交时会重新检查当前版本。</p> : null}
    <button className="btn primary" disabled={busy || !selected} onClick={() => selected && void run((signal, generation) => mutate("link", selected.id, selected.revision, signal, generation))}>关联所选资料</button>
  </fieldset>;
}

export function PersonalAttachments({ client, spaceId, boundary }: { client: OwnerClient; spaceId: string; boundary: PersonalWriteBoundary }) {
  const [attachments, setAttachments] = useState<PersonalAttachment[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null), [deleting, setDeleting] = useState<string | null>(null);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [managing, setManaging] = useState<string | null>(null);
  const generation = useRef(0), closed = useRef(false), uploadId = useRef(crypto.randomUUID());
  const controller = useRef<AbortController | null>(null), timer = useRef<number | null>(null), chooser = useRef<HTMLInputElement>(null);
  const urls = useRef(new Set<string>()), sink = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  function cancel(reason = "附件操作已中断。节点可能已保存附件或待上传条目，可刷新列表核对。") {
    controller.current?.abort(new Error(reason)); controller.current = null;
    if (timer.current !== null) window.clearTimeout(timer.current); timer.current = null;
    if (sink.current) void sink.current.abort(new Error(reason)).catch(() => { /* The transfer reports its own failure; cleanup never marks it complete. */ });
    sink.current = null;
  }
  function clearFile() { setFile(null); uploadId.current = crypto.randomUUID(); if (chooser.current) chooser.current.value = ""; }
  function clear() {
    generation.current++; cancel(); clearFile(); setAttachments([]); setCursor(null); setDeleting(null); setManaging(null); setLoaded(false); setBusy(""); setError(""); setMessage("");
    for (const url of urls.current) URL.revokeObjectURL(url); urls.current.clear();
  }
  async function perform(label: string, action: (signal: AbortSignal, epoch: number) => Promise<void>, timeout = 15000) {
    if (closed.current) return;
    cancel(); const epoch = ++generation.current, request = new AbortController(); controller.current = request;
    const timeoutId = window.setTimeout(() => request.abort(new Error("附件操作超时，请刷新列表核对后重试。")), timeout); timer.current = timeoutId;
    setBusy(label); setError(""); setMessage("");
    try { await action(request.signal, epoch); }
    catch (failure) {
      if (epoch === generation.current && !closed.current) {
        const reason: unknown = request.signal.aborted ? request.signal.reason : failure;
        setError(reason instanceof Error ? reason.message : "附件操作失败。请刷新列表核对后重试。");
        // An interrupted response cannot prove that a write was rolled back.
        setAttachments([]); setCursor(null); setLoaded(false);
      }
    } finally {
      window.clearTimeout(timeoutId); if (timer.current === timeoutId) timer.current = null;
      if (epoch === generation.current) { controller.current = null; setBusy(""); }
    }
  }
  async function list(signal: AbortSignal, epoch: number, after?: string) {
    try {
      const result = await client.request<AttachmentPage>(api + "attachments?" + new URLSearchParams({ spaceId, limit: "20", ...(after ? { cursor: after } : {}) }), { signal });
      if (epoch !== generation.current || closed.current || signal.aborted) return;
      if (result.attachments.some(attachment => attachment.spaceId !== spaceId)) throw new Error("附件列表空间不一致，已清除结果。");
      setAttachments(previous => after ? [...previous, ...result.attachments] : result.attachments); setCursor(result.nextCursor); setLoaded(true);
    } catch (failure) {
      if (epoch === generation.current) { setAttachments([]); setCursor(null); setLoaded(false); }
      throw failure;
    }
  }
  useEffect(() => {
    closed.current = false; clear(); void perform("正在读取附件…", (signal, epoch) => list(signal, epoch));
    const invalidated = () => { closed.current = true; clear(); };
    const off = client.onInvalidated(invalidated);
    const hidden = () => { if (document.hidden) invalidated(); };
    document.addEventListener("visibilitychange", hidden);
    return () => { closed.current = true; generation.current++; cancel(); for (const url of urls.current) URL.revokeObjectURL(url); urls.current.clear(); if (chooser.current) chooser.current.value = ""; off(); document.removeEventListener("visibilitychange", hidden); };
  }, [client, spaceId]);
  function choose(selected: File | undefined) {
    generation.current++; cancel(); clearFile(); setError(""); setMessage("");
    if (!selected) return;
    if (selected.size > maxFile || !Number.isSafeInteger(selected.size)) { setError("单个附件不能超过 1 GiB。"); return; }
    setFile(selected);
  }
  async function upload(signal: AbortSignal, epoch: number) {
    if (!file) throw new Error("请先选择要上传的原始文件。");
    const expected = { ...boundary };
    const prepared = await client.request<PersonalAttachment>(api + "attachments", { method: "POST", signal,
      body: JSON.stringify({ expected, spaceId, fileName: file.name, mimeType: file.type || "application/octet-stream", byteLength: file.size, uploadId: uploadId.current }) });
    if (epoch !== generation.current || signal.aborted) return;
    if (prepared.spaceId !== spaceId || prepared.byteLength !== file.size || prepared.fileName !== file.name) throw new Error("节点准备的附件与当前所选文件不一致，请刷新核对。");
    const uploaded = prepared.state === "ready" ? prepared : await client.request<PersonalAttachment>(api + "attachment-content?" + new URLSearchParams({ spaceId, id: prepared.id, revision: String(prepared.revision) }), { method: "PUT", body: file, signal, headers: { "X-Anyvia-Personal-Boundary": JSON.stringify(expected) } });
    if (epoch !== generation.current || signal.aborted) return;
    if (uploaded.state !== "ready" || uploaded.id !== prepared.id || uploaded.spaceId !== spaceId || uploaded.byteLength !== file.size) throw new Error("节点尚未确认当前附件保存完成，请刷新列表核对。");
    clearFile(); await list(signal, epoch);
    if (epoch === generation.current) setMessage("原始附件已保存。未自动解析，也未发送给 Agent。");
  }
  async function download(attachment: PersonalAttachment, signal: AbortSignal, epoch: number) {
    const picker = savePicker();
    if (attachment.byteLength > memoryDownloadLimit && !picker) throw new Error("此浏览器不支持大文件流式保存。超过 32 MiB 的附件请使用支持选择本机保存位置的浏览器下载。");
    let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let completed = false;
    try {
      if (attachment.byteLength > memoryDownloadLimit) {
        const handle = await picker!({ suggestedName: attachment.fileName });
        if (epoch !== generation.current || signal.aborted) return;
        writer = (await handle.createWritable()).getWriter(); sink.current = writer;
        if (epoch !== generation.current || signal.aborted) throw new Error("下载已中断。");
      }
      const response = await client.downloadAttachment(api + "attachment-content?" + new URLSearchParams({ spaceId, id: attachment.id, revision: String(attachment.revision) }), { signal });
      if (!response.body) throw new Error("节点未返回附件内容流。");
      reader = response.body.getReader();
      let total = 0;
      while (true) {
        const chunk = await reader.read();
        if (epoch !== generation.current || signal.aborted) { chunk.value?.fill(0); throw new Error("下载已中断。"); }
        if (chunk.done) break;
        total += chunk.value.byteLength;
        if (total > attachment.byteLength || (!writer && total > memoryDownloadLimit)) { chunk.value.fill(0); throw new Error("附件内容超出声明大小，已停止保存。"); }
        try { if (writer) await writer.write(chunk.value); else chunks.push(new Uint8Array(chunk.value)); }
        finally { chunk.value.fill(0); }
      }
      if (total !== attachment.byteLength) throw new Error("附件下载不完整，未保存为成功文件。");
      if (writer) { await writer.close(); completed = true; }
      else {
        const url = URL.createObjectURL(new Blob(chunks, { type: "application/octet-stream" })); urls.current.add(url);
        const anchor = document.createElement("a"); anchor.href = url; anchor.download = attachment.fileName;
        document.body.append(anchor); anchor.click(); anchor.remove(); completed = true;
        window.setTimeout(() => { URL.revokeObjectURL(url); urls.current.delete(url); }, 1000);
      }
      if (epoch === generation.current && !signal.aborted) setMessage("附件已交给浏览器保存为本机明文，请查看下载位置。");
    } finally {
      for (const chunk of chunks) chunk.fill(0); chunks.length = 0;
      if (reader) { if (!completed) await reader.cancel().catch(() => undefined); reader.releaseLock(); }
      if (writer) { if (!completed) await writer.abort().catch(() => undefined); writer.releaseLock(); }
      if (sink.current === writer) sink.current = null;
    }
  }
  return <section className="personal-card personal-attachments" aria-labelledby="personal-attachments-title">
    <h2 id="personal-attachments-title">原始附件</h2>
    <p>文件加密保存在当前个人空间。原始文件不会自动解析，也不会发送给 Agent。下载会产生本机明文副本；删除本节点附件不会抹除已下载或外部保留的副本。</p>
    <label htmlFor="personal-attachment-file">选择原始附件（最多 1 GiB）</label>
    <input id="personal-attachment-file" ref={chooser} type="file" disabled={!!busy} onChange={event => choose(event.currentTarget.files?.[0])} />
    {file ? <p data-testid="personal-attachment-selected">{file.name} · {file.type || "application/octet-stream"} · {size(file.size)}</p> : null}
    <div className="personal-actions"><button className="btn primary" disabled={!!busy || !file} onClick={() => void perform("正在上传原始附件…", upload, 30 * 60 * 1000)}>上传所选附件</button>
      <button className="btn" disabled={!!busy} onClick={clearFile}>清除所选附件</button>
      <button className="btn" disabled={!!busy} onClick={() => void perform("正在刷新附件…", (signal, epoch) => list(signal, epoch))}>刷新附件</button>
      {busy ? <button className="btn" onClick={() => cancel()}>中断附件操作</button> : null}</div>
    <p role="status">{busy || message}</p><p role="alert">{error}</p>
    <p>上传期间不展示未经确认的百分比。中断或失败后可保留当前所选文件重试；刷新列表可核对节点是否已保存。离开、切换空间或锁定会清除本页所选文件。</p>
    {loaded && !attachments.length ? <p>当前空间没有附件。</p> : null}
    <ul className="personal-attachment-list">{attachments.map(attachment => <li key={attachment.id}><article>
      <h3>{attachment.fileName}</h3><p>{attachment.mimeType} · {size(attachment.byteLength)}</p>
      <p>{attachment.state === "pending" ? "待上传：节点尚未保存完整文件。可使用当前所选文件重试，或删除此待上传条目。" : "已保存原始文件，未自动解析"}</p>
      {attachment.sha256 ? <details><summary>文件校验值</summary><p>{attachment.sha256}</p></details> : null}
      {attachment.byteLength > memoryDownloadLimit ? <p>此文件超过 32 MiB，下载需要浏览器支持选择本机保存位置；不支持的浏览器不会将整个大文件装入内存。</p> : null}
      <div className="personal-actions"><button className="btn" disabled={!!busy || attachment.state !== "ready"} onClick={() => void perform("正在下载附件…", (signal, epoch) => download(attachment, signal, epoch), 30 * 60 * 1000)}>下载附件</button>
        <button className="btn" disabled={!!busy || attachment.state !== "ready"} onClick={() => setManaging(current => current === attachment.id ? null : attachment.id)}>{managing === attachment.id ? "收起关联管理" : "关联资料"}</button>
        <button className="btn" disabled={!!busy} onClick={() => setDeleting(attachment.id)}>删除附件</button></div>
      {managing === attachment.id ? <AttachmentLinksPanel key={`${attachment.id}:${attachment.revision}`} client={client} spaceId={spaceId} attachment={attachment} boundary={boundary} /> : null}
      {deleting === attachment.id ? <div role="group" aria-label="确认删除附件"><p>确认从当前空间删除这个附件？外部副本不会被抹除，被备份固定的存储块可能仍被保留。</p>
        <button className="btn" disabled={!!busy} onClick={() => void perform("正在删除附件…", async (signal, epoch) => {
          const result = await client.request<{ deleted: true; storageDisposition: "removed" | "retained_by_pin" | "retained_for_safety"; externalRetention: "not_erased" }>(api + "attachment-actions", { method: "POST", signal, body: JSON.stringify({ expected: boundary, action: "delete", spaceId, id: attachment.id, revision: attachment.revision }) });
          if (epoch !== generation.current || signal.aborted) return;
          setDeleting(null); await list(signal, epoch);
          if (epoch === generation.current) setMessage(result.storageDisposition === "retained_by_pin" ? "附件已从当前空间删除；被固定的存储块仍保留，外部副本未抹除。" : result.storageDisposition === "retained_for_safety" ? "附件已从当前空间删除；当前系统尚不能安全回收密文文件，存储块仍保留。外部副本未抹除。" : "附件已从当前空间删除；外部副本未抹除。");
        })}>确认删除附件</button><button className="btn" disabled={!!busy} onClick={() => setDeleting(null)}>取消删除附件</button></div> : null}
    </article></li>)}</ul>
    {cursor ? <button className="btn" disabled={!!busy} onClick={() => void perform("正在加载更多附件…", (signal, epoch) => list(signal, epoch, cursor))}>加载更多附件</button> : null}
  </section>;
}
