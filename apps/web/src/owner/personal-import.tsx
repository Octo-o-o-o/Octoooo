import { useEffect, useRef, useState } from "react";
import type { PersonalImportInput, PersonalImportReport } from "@anyvia/contracts/types";
import type { OwnerClient } from "./client.js";

const limit = 1024 * 1024;
const outcomes = { candidate: "待本人确认的候选", conflicted: "与已有资料冲突", duplicate: "已有相同来源，不重复写入", expired_skipped: "已过期，本次跳过", rejected: "被拒绝" };
const reasons = { requires_confirmation: "不会自动用于上下文。", conflict: "请先处理已有资料冲突。", same_source: "保留已有记录及其当前确认状态。", expired: "不延长历史有效期，也不恢复旧授权。", source_changed: "同一来源的内容或范围已改变，请查看原条记录。", source_rejected: "来源被删除限制或重复来源规则阻止，不能重新生成。", dependency_unavailable: "派生来源缺失、被跳过或存在循环。", storage_error: "本次未写入，请检查节点状态后重新预览。" };

export function PersonalImportPanel({ client, spaceId, onCommitted }: { client: OwnerClient; spaceId: string; onCommitted(): void }) {
  const [content, setContent] = useState(""), [filename, setFilename] = useState("");
  const [format, setFormat] = useState<PersonalImportInput["format"]>("text");
  const [allowedPurposes, setAllowedPurposes] = useState("");
  const [namespace, setNamespace] = useState("owner-file-import"), [eventId, setEventId] = useState(""), [semanticKey, setSemanticKey] = useState("");
  const [report, setReport] = useState<PersonalImportReport | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const epoch = useRef(0), controller = useRef<AbortController | null>(null), chooser = useRef<HTMLInputElement>(null);
  const fileEpoch = useRef(0);
  const requestTimer = useRef<number | null>(null);

  function stopTimer() { if (requestTimer.current !== null) { window.clearTimeout(requestTimer.current); requestTimer.current = null; } }
  function invalidate() { epoch.current++; controller.current?.abort(); controller.current = null; stopTimer(); setReport(null); setError(""); setBusy(false); }
  function clearFile() {
    fileEpoch.current++;
    setContent(""); setFilename(""); setEventId(""); setSemanticKey("");
    if (chooser.current) chooser.current.value = "";
  }
  useEffect(() => {
    const invalidated = () => { invalidate(); clearFile(); setAllowedPurposes(""); setNamespace("owner-file-import"); };
    const stop = client.onInvalidated(invalidated);
    const hidden = () => { if (document.hidden) invalidated(); };
    document.addEventListener("visibilitychange", hidden);
    return () => { epoch.current++; fileEpoch.current++; controller.current?.abort(); controller.current = null; stopTimer(); if (chooser.current) chooser.current.value = ""; stop(); document.removeEventListener("visibilitychange", hidden); };
  }, [client, spaceId]);

  async function choose(file: File | undefined) {
    invalidate(); clearFile();
    if (!file) return;
    const generation = fileEpoch.current;
    const extension = file.name.split(".").at(-1)?.toLowerCase();
    if (!["txt", "md", "json"].includes(extension ?? "")) { setError("请选择 TXT、Markdown 或 Anyvia 可读 JSON 导出文件。"); return; }
    if (file.size > limit || file.size === 0) { setError("文件必须有内容，且不能超过 1 MiB。"); return; }
    setBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      if (generation !== fileEpoch.current) return;
      const value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (!value.trim() || value.includes("\u0000")) throw new Error("请选择有效的 UTF-8 文本文件，不支持二进制内容。");
      setFormat(extension === "json" ? "anyvia-json" : extension === "md" ? "markdown" : "text");
      setContent(value); setFilename(file.name); setEventId(file.name); setSemanticKey(file.name);
    } catch (failure) { if (generation === fileEpoch.current) setError(failure instanceof Error ? failure.message : "无法读取所选文件。"); }
    finally { if (generation === fileEpoch.current) setBusy(false); }
  }
  function input(): PersonalImportInput {
    const purposes = [...new Set(allowedPurposes.split(/[,，]/).map(value => value.trim()).filter(Boolean))];
    if (!content || !spaceId || !purposes.length) throw new Error("请选择文件、目标空间和允许用途。");
    return { format, content, spaceId, purposes, ...(format === "anyvia-json" ? {} : {
      source: { namespace: namespace.trim(), eventId: eventId.trim(), revision: 1 }, semanticKey: semanticKey.trim(),
    }) };
  }
  async function submit(action: "prepare" | "commit") {
    const generation = ++epoch.current; controller.current?.abort(); stopTimer();
    const requestController = new AbortController(); controller.current = requestController;
    const timeout = window.setTimeout(() => requestController.abort(new Error("节点响应超时，请检查连接后重新预览。")), 15000);
    requestTimer.current = timeout;
    setBusy(true); setError("");
    try {
      if (action === "commit" && report?.state !== "preview") throw new Error("请先取得有效预览。");
      const result = await client.request<PersonalImportReport>("/v3/owner/personal/import", {
        method: "POST", signal: requestController.signal,
        body: JSON.stringify({ action, input: input(), ...(action === "commit" ? { binding: report!.binding } : {}) }),
      });
      if (generation !== epoch.current) return;
      setReport(result);
      if (action === "commit" && result.state === "committed") { clearFile(); onCommitted(); }
    } catch (failure) {
      if (generation === epoch.current) {
        setReport(null);
        setError(`${failure instanceof Error ? failure.message : "导入请求未完成。"}${action === "commit" ? " 请重新预览核对结果；不要直接重复提交。" : ""}`);
      }
    } finally {
      window.clearTimeout(timeout); if (requestTimer.current === timeout) requestTimer.current = null;
      if (generation === epoch.current) { controller.current = null; setBusy(false); }
    }
  }
  return <section className="personal-card" aria-labelledby="personal-import-title">
    <h2 id="personal-import-title">导入已选择的资料</h2>
    <p>只读取你选择的 TXT、Markdown 或 Anyvia JSON 文件。点击预览后发送到你的节点校验，确认提交后加密保存为候选，不恢复旧行动权。所选文件不存入浏览器持久存储，锁定、切换空间或离开后清除本页内容。</p>
    <form onSubmit={event => { event.preventDefault(); void submit("prepare"); }}>
      <fieldset disabled={busy}>
        <label htmlFor="personal-import-file">选择资料文件（最多 1 MiB）</label>
        <input id="personal-import-file" ref={chooser} type="file" accept=".txt,.md,.json,text/plain,text/markdown,application/json" onChange={event => void choose(event.currentTarget.files?.[0])} />
        <p>纯文本与 Markdown 单条最多 64 KiB；JSON 最多 100 条。导入目标为上方当前个人空间，其他空间不会自动读取。</p>
        {filename ? <p>已选择：{filename}</p> : null}
        <label htmlFor="personal-import-purposes">导入允许用途（逗号分隔）</label>
        <input id="personal-import-purposes" required value={allowedPurposes} onChange={event => { invalidate(); setAllowedPurposes(event.target.value); }} />
        {filename && format !== "anyvia-json" ? <>
          <p>同名文件默认视为同一来源。内容改变时，请编辑原条资料；重复导入不会覆盖旧记录或绕过删除限制。</p>
          <details><summary>高级：来源与主题</summary>
          <label htmlFor="personal-import-namespace">来源名称空间</label><input id="personal-import-namespace" required maxLength={200} value={namespace} onChange={event => { invalidate(); setNamespace(event.target.value); }} />
          <label htmlFor="personal-import-event">稳定来源标识</label><input id="personal-import-event" required maxLength={200} value={eventId} onChange={event => { invalidate(); setEventId(event.target.value); }} />
          <label htmlFor="personal-import-key">导入主题</label><input id="personal-import-key" required maxLength={200} value={semanticKey} onChange={event => { invalidate(); setSemanticKey(event.target.value); }} />
          </details>
        </> : format === "anyvia-json" && filename ? <p>保留 JSON 内原始来源，所选用途只会收窄原用途。过期历史会明确跳过，不能把这次导入当作完整恢复。</p> : null}
        {content ? <details><summary>查看所选文件原文</summary><pre>{content}</pre></details> : null}
        <div className="personal-actions"><button className="btn" disabled={!content || !spaceId}>预览导入</button><button className="btn" type="button" onClick={() => { invalidate(); clearFile(); }}>清除所选文件</button></div>
      </fieldset>
    </form>
    <p role="status">{busy ? "正在校验或提交导入…" : ""}</p><p role="alert">{error}</p>
    {report ? <div data-testid="personal-import-report">
      <h3>{report.state === "committed" ? "导入已提交" : report.state === "rejected" ? "本批次未提交" : "导入预览（尚未写入）"}</h3>
      <p>共 {report.total} 条；{report.state === "committed" ? "新增" : "计划新增"} {report.created} 条，重复 {report.duplicates} 条，冲突 {report.conflicts} 条，过期跳过 {report.expiredSkipped} 条。</p>
      {report.state === "rejected" ? <p>整批未写入。以下列出已检查到的结果；未列出的条目尚未检查，不能视为通过。</p> : null}
      <ol>{report.entries.map(entry => <li key={entry.index}>第 {entry.index + 1} 条：{outcomes[entry.outcome]}。{reasons[entry.reason]}</li>)}</ol>
      {report.state === "preview" ? <><p>确认后只写入候选资料，仍需本人逐条确认；不会恢复连接、委托或批准。提交时会重新检查冲突与有效期，以实际报告为准。</p><button className="btn primary" disabled={busy} onClick={() => void submit("commit")}>确认导入候选资料</button></> : null}
    </div> : null}
  </section>;
}
