import { useEffect, useMemo, useRef, useState } from "react";
import { PersonalArtifactClient, type DeviceClient, type DeviceArtifactReference } from "@anyvia/client";

type Preview = { ref: DeviceArtifactReference; text: string | null; image: string | null };
/** Only exact-version device grants enter this canvas; a case input permission grants no file bytes. */
export function PersonalCanvas({ client, spaceId, caseId }: { client: DeviceClient; spaceId: string; caseId: string }) {
  const api = useMemo(() => new PersonalArtifactClient(client), [client]);
  const [open, setOpen] = useState(false), [refs, setRefs] = useState<DeviceArtifactReference[]>([]), [previews, setPreviews] = useState<Preview[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const active = useRef<AbortController | null>(null), epoch = useRef(0), urls = useRef(new Set<string>());
  const pending = useRef(false), visible = useRef<Preview[]>([]);
  function clear() {
    epoch.current++; active.current?.abort();
    for (const url of urls.current) URL.revokeObjectURL(url); urls.current.clear();
    visible.current = []; setPreviews([]); setRefs([]); setOpen(false); setBusy(false);
  }
  useEffect(() => {
    const hidden = () => { if (document.hidden) clear(); };
    const references = urls.current;
    document.addEventListener("visibilitychange", hidden);
    const timer = setInterval(() => { if (visible.current.some(p => p.ref.expiresAt <= Date.now())) clear(); }, 1000);
    const unsubscribe = client.onAuthorizationFailure(clear);
    return () => { unsubscribe(); epoch.current++; active.current?.abort(); for (const url of references) URL.revokeObjectURL(url); references.clear(); document.removeEventListener("visibilitychange", hidden); clearInterval(timer); };
  }, [client]);
  async function run(work: (signal: AbortSignal, valid: () => boolean) => Promise<void>) {
    if (pending.current) return; pending.current = true; setBusy(true); setError("");
    const controller = new AbortController(), ticket = ++epoch.current; active.current = controller;
    const valid = () => epoch.current === ticket && !controller.signal.aborted && !document.hidden;
    try { await work(controller.signal, valid); }
    catch (e) { if (valid()) { clear(); setError(e instanceof Error ? e.message : "成果未取得。"); } }
    finally { pending.current = false; if (valid()) setBusy(false); }
  }
  async function expand(ref: DeviceArtifactReference, compare: boolean) {
    await run(async (signal, valid) => {
      const blob = await api.content(ref, signal); if (!valid()) return;
      const isText = /^(text\/(plain|markdown|csv)|application\/json)(;|$)/i.test(ref.mimeType), isImage = /^(image\/(png|jpeg|webp))$/i.test(ref.mimeType);
      if (!isText && !isImage) throw new Error("此文件格式请在本人成果页查看。这里不会执行文件内容。");
      if (isText && blob.size > 1024 * 1024) throw new Error("长文超过当前画布的 1 MiB 展开上限，请在本人成果页查看全文。");
      const text = isText ? await blob.text() : null; if (!valid()) return;
      const image = isImage ? URL.createObjectURL(blob) : null; if (image) urls.current.add(image);
      const next = { ref, text, image };
      const old = visible.current;
      const chosen = compare && old.length === 1 && old[0]!.ref.artifactId === ref.artifactId && old[0]!.ref.versionId !== ref.versionId ? [old[0]!, next] : [next];
      for (const url of urls.current) if (!chosen.some(p => p.image === url)) { URL.revokeObjectURL(url); urls.current.delete(url); }
      visible.current = chosen; setPreviews(chosen);
    });
  }
  return <section className={`focus-canvas${open ? " is-open" : ""}`} aria-label="当前事项成果画布">
    <button className="btn" disabled={busy} onClick={() => {
      if (open) { clear(); return; }
      void run(async (signal, valid) => { const catalog = await api.catalog(signal); if (valid()) { setRefs(catalog.filter(r => r.spaceId === spaceId && r.caseId === caseId && r.expiresAt > Date.now())); setOpen(true); } });
    }}>{open ? "收起成果" : "展开这件事的成果"}</button>
    {open ? <><p>只展示另外授权给本设备的固定版本；不推断哪个版本最新。</p>
      {!refs.length ? <p>尚未取得这件事的成果读取许可。</p> : null}
      <div className="focus-artifact-options">{refs.map(ref => <div key={ref.grantId}><strong>{ref.title}</strong><small title={ref.versionId}>版本 {ref.versionId.slice(0, 8)} · {ref.byteLength} 字节</small>
        <button className="btn" disabled={busy} onClick={() => void expand(ref, false)}>查看这个版本</button>
        {previews.length === 1 && previews[0]!.ref.artifactId === ref.artifactId && previews[0]!.ref.versionId !== ref.versionId ? <button className="btn" disabled={busy} onClick={() => void expand(ref, true)}>与已打开版本比较</button> : null}</div>)}</div>
      <div className={`focus-artifact-versions${previews.length === 2 ? " comparing" : ""}`}>{previews.map(p => <article key={p.ref.versionId}>
        <h3>{p.ref.title}</h3><p title={p.ref.versionId}>固定版本 {p.ref.versionId.slice(0, 8)}</p><p>{p.ref.sourceKind === "agent_output" ? "Agent 产物" : "本人导入"} · 来源控制{p.ref.sourceControl === "verified" ? "已核实" : "未核实"}</p>
        {p.image ? <img src={p.image} alt={p.ref.title} /> : <pre>{p.text}</pre>}
        <details><summary>来源与校验</summary><p>原版本 {p.ref.versionId}</p><p>文件 {p.ref.fileName}</p><p>SHA256 {p.ref.sha256}</p><p>事项 {p.ref.caseId}</p><p>许可到期 {new Date(p.ref.expiresAt).toLocaleString()}</p></details>
      </article>)}</div></> : null}<p role="status">{busy ? "正在核对原版本与读取许可…" : ""}</p><p role="alert">{error}</p>
  </section>;
}
