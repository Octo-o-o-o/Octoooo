import { useEffect, useRef, useState } from "react";
import type { OwnerClient } from "./client.js";

type Format = "json" | "markdown";
type SavePicker = (options: { suggestedName: string }) => Promise<{ createWritable(): Promise<WritableStream<Uint8Array>> }>;
const memoryLimit = 32 * 1024 ** 2;
function picker(): SavePicker | undefined { return (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker?.bind(window); }

export function PersonalExportPanel({ client, spaceId }: { client: OwnerClient; spaceId: string }) {
  const [consent, setConsent] = useState(false), [format, setFormat] = useState<Format>("json");
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  const generation = useRef(0), closed = useRef(false), request = useRef<AbortController | null>(null);
  const reader = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const writer = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  const url = useRef<string | null>(null), revokeTimer = useRef<number | null>(null);
  function revoke() {
    if (url.current) URL.revokeObjectURL(url.current); url.current = null;
    if (revokeTimer.current !== null) window.clearTimeout(revokeTimer.current); revokeTimer.current = null;
  }
  function stop() {
    generation.current++; request.current?.abort(); request.current = null;
    void reader.current?.cancel().catch(() => undefined); reader.current = null;
    void writer.current?.abort().catch(() => undefined); writer.current = null; revoke();
  }
  function clear() { stop(); setConsent(false); setFormat("json"); setBusy(false); setMessage(""); setError(""); }
  useEffect(() => {
    closed.current = false; clear();
    const invalidated = () => { closed.current = true; clear(); };
    const unbind = client.onInvalidated(invalidated);
    const visibility = () => { if (document.hidden) clear(); };
    document.addEventListener("visibilitychange", visibility);
    return () => { closed.current = true; stop(); unbind(); document.removeEventListener("visibilitychange", visibility); };
  }, [client, spaceId]);

  async function download(direct: boolean) {
    if (!consent || busy || request.current || closed.current || document.hidden) return;
    const save = direct ? picker() : undefined;
    if (direct && !save) { setError("当前浏览器不提供直接保存文件功能，请使用普通下载或按空间分别导出。"); return; }
    revoke(); const epoch = ++generation.current, controller = new AbortController(); request.current = controller;
    const selected = format, fileName = `anyvia-personal-export.${selected === "json" ? "json" : "md"}`;
    const valid = () => epoch === generation.current && !controller.signal.aborted && !closed.current && !document.hidden;
    const guard = () => { if (!valid()) throw new Error("导出已中断。"); };
    let sink: WritableStreamDefaultWriter<Uint8Array> | null = null, source: ReadableStreamDefaultReader<Uint8Array> | null = null;
    const chunks: Uint8Array<ArrayBuffer>[] = []; let length = 0, tail = new Uint8Array(0), completed = false;
    setBusy(true); setConsent(false); setError(""); setMessage("正在准备明文导出…");
    try {
      // Invoke the real picker within the explicit user click; never substitute a fake implementation.
      const handle = save ? await save({ suggestedName: fileName }) : null; guard();
      if (handle) {
        const writable = await handle.createWritable(); sink = writable.getWriter();
        if (!valid()) { await sink.abort(); return; }
        writer.current = sink;
      }
      const response = await client.downloadPersonalExport("/v3/owner/personal/export-content?" + new URLSearchParams({ spaceId, format: selected }), { signal: controller.signal });
      guard(); if (!response.body) throw new Error("导出没有返回可读取的文件流。");
      const declared = response.headers.get("content-length");
      if (!direct && declared && /^\d+$/.test(declared) && Number(declared) > memoryLimit) {
        await response.body.cancel().catch(() => undefined); throw new Error("导出超过普通下载的 32 MiB 上限。请改用直接保存文件，或按空间分别导出。");
      }
      source = response.body.getReader(); reader.current = source;
      for (;;) {
        guard(); const next = await source.read(); guard();
        if (next.done) break;
        length += next.value.byteLength;
        if (!Number.isSafeInteger(length)) throw new Error("导出文件过大。");
        if (!direct && length > memoryLimit) { await source.cancel().catch(() => undefined); throw new Error("导出超过普通下载的 32 MiB 上限。请改用直接保存文件，或按空间分别导出。"); }
        const end = new Uint8Array(Math.min(512, tail.length + next.value.length));
        if (next.value.length >= end.length) end.set(next.value.subarray(next.value.length - end.length));
        else { end.set(tail.subarray(tail.length - (end.length - next.value.length))); end.set(next.value, end.length - next.value.length); }
        tail.fill(0); tail = end;
        if (sink) await sink.write(next.value); else chunks.push(new Uint8Array(next.value));
        guard(); setMessage(`已读取 ${length.toLocaleString()} 字节，尚未完成导出。`);
      }
      guard();
      const ending = new TextDecoder().decode(tail);
      if (selected === "json" ? !ending.endsWith("]}\n") : !/\n导出完整结束，共 \d+ 条当前资料。\n$/.test(ending)) throw new Error("导出缺少完整结束标记，未保存为成功结果。");
      if (sink) {
        await sink.close(); guard(); completed = true;
        setMessage("明文导出已完整写入所选文件。请妥善保管。");
      } else {
        const blob = new Blob(chunks, { type: selected === "json" ? "application/json" : "text/markdown;charset=utf-8" }); guard();
        url.current = URL.createObjectURL(blob);
        const anchor = document.createElement("a"); anchor.href = url.current; anchor.download = fileName;
        document.body.append(anchor); anchor.click(); anchor.remove(); completed = true;
        revokeTimer.current = window.setTimeout(revoke, 60_000);
        setMessage("完整明文导出已交给浏览器下载，请核对下载结果并妥善保管。");
      }
    } catch (failure) {
      if (valid()) { setMessage(""); setError(`${failure instanceof Error ? failure.message : "导出未完成。"} 未确认保存成功；如已选择文件，请核对是否留下不完整文件。`); }
    } finally {
      // Clear buffered plaintext before waiting on browser/OS cancellation, which can be slow.
      for (const chunk of chunks) chunk.fill(0); tail.fill(0);
      if (!completed) {
        controller.abort(); await source?.cancel().catch(() => undefined); await sink?.abort().catch(() => undefined);
      }
      try { source?.releaseLock(); } catch { /* A concurrent cancel may already release the stream. */ }
      try { sink?.releaseLock(); } catch { /* The aborted destination is no longer writable. */ }
      if (epoch === generation.current) { request.current = null; reader.current = null; writer.current = null; setBusy(false); }
    }
  }

  return <section className="personal-card personal-export" aria-labelledby="personal-export-title" aria-busy={busy}>
    <h2 id="personal-export-title">导出当前空间资料</h2>
    <p>导出包含敏感明文，保存到当前使用浏览器的设备。它不是恢复包，不包含历史版本、附件原件或行动授权，也不会自动上传给其他服务。</p>
    <p>JSON 适合读取结构化资料；Markdown 保留正文原文及来源、用途和状态。普通下载最多 32 MiB；更大文件需浏览器支持直接保存，或按空间分别导出。</p>
    <label><input type="checkbox" checked={consent} disabled={busy} onChange={event => setConsent(event.target.checked)} />我确认将当前空间的敏感明文保存到此设备，并自行保护导出文件。</label>
    <label htmlFor="personal-export-format">导出文件格式</label><select id="personal-export-format" value={format} disabled={busy} onChange={event => setFormat(event.target.value as Format)}><option value="json">JSON</option><option value="markdown">Markdown</option></select>
    <div className="personal-actions"><button className="btn" disabled={busy || !consent} onClick={() => void download(false)}>下载当前空间资料</button>
      {picker() ? <button className="btn" disabled={busy || !consent} onClick={() => void download(true)}>直接保存资料到文件</button> : <p>当前浏览器不提供直接保存文件功能。</p>}
      {busy ? <button className="btn" onClick={() => { stop(); setBusy(false); setConsent(false); setMessage("导出已中断。未确认保存成功；请检查已选择的文件，已交给浏览器的副本无法收回。"); setError(""); }}>中断资料导出</button> : null}
    </div>
    <p role="status" aria-live="polite">{message}</p><p role="alert">{error}</p>
  </section>;
}
