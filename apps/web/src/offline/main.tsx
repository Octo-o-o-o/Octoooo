import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { EncryptedDrafts, type DraftCatalogEntry, type DraftTarget } from "../shared/encrypted-drafts.js";
import { PersonalRecordDrafts, type PersonalEditorDraft } from "../owner/personal-record-drafts.js";
import "./offline.css";
const empty = (): PersonalEditorDraft => ({ kind: "fact", semanticKey: "", text: "", purposes: "", validUntil: "", caseId: "" });

function OfflineEditor({ profile, spaceId }: { profile: DraftCatalogEntry; spaceId: string }) {
  const [value, setValue] = useState(empty), [target, setTarget] = useState<Extract<DraftTarget, { kind: "none" | "record" }>>({ kind: "none" });
  const [busy, setBusy] = useState(false), [unlocked, setUnlocked] = useState(false);
  return <>
    <PersonalRecordDrafts allowInitialize={false} scope={profile.scope} spaceId={spaceId} value={value} target={target} onBusy={setBusy} onUnlocked={setUnlocked}
      onClear={() => { setValue(empty()); setTarget({ kind: "none" }); setUnlocked(false); }}
      onRestore={async (draft, binding, signal) => { if (signal.aborted || document.hidden) return false; setValue({ ...draft }); setTarget(binding); return true; }} />
    <p>此处只读写本浏览器的加密草稿。没有连接、上传或派发能力；原资料是否已改变、删除或撤权，需回到联网资料页由本人重新核对。</p>
    {target.kind === "record" && <p>正在编辑一份既有资料的本机副本。保留原目标，尚未核对节点当前版本。</p>}
    <fieldset disabled={busy || !unlocked}><legend>本机资料草稿内容</legend>
      <label htmlFor="offline-kind">资料类型</label><select id="offline-kind" value={value.kind} onChange={event => setValue({ ...value, kind: event.target.value as PersonalEditorDraft["kind"] })}>
        <option value="fact">事实</option><option value="preference">偏好</option><option value="direction">方向</option><option value="observation">观察</option><option value="context">情境</option><option value="case_requirement">事项要求</option>
      </select>
      {([['semanticKey', '主题'], ['text', '草稿正文'], ['purposes', '用途'], ['validUntil', '有效期'], ['caseId', '事项引用']] as const).map(([key, label]) => <div key={key}>
        <label htmlFor={`offline-${key}`}>{label}</label><textarea id={`offline-${key}`} rows={key === "text" ? 8 : 2} value={value[key]} onChange={event => setValue({ ...value, [key]: event.target.value })} />
      </div>)}
    </fieldset>
  </>;
}
function OfflineDrafts() {
  const [profiles, setProfiles] = useState<DraftCatalogEntry[]>([]), [selected, setSelected] = useState(""), [space, setSpace] = useState("");
  const [error, setError] = useState(""), [prepared, setPrepared] = useState(false), [preparing, setPreparing] = useState(false);
  const workerError = useRef<string|null>(null);
  const profile = profiles.find(item => item.profileId === selected), spaces = profile?.spaceIds.length ? profile.spaceIds : ["unified"];
  useEffect(() => { let live = true;
    void EncryptedDrafts.catalog().then(entries => { if (!live) return; setProfiles(entries); if (entries.length === 1) { setSelected(entries[0]!.profileId); setSpace(entries[0]!.spaceIds.includes("unified") ? "unified" : entries[0]!.spaceIds[0] ?? "unified"); } }).catch(reason => { if (live) setError(reason instanceof Error ? reason.message : "无法读取本机草稿目录。"); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const message = (event: MessageEvent) => {
      if (!event.source || !("scriptURL" in event.source) || event.source.scriptURL !== new URL("./drafts-sw.js", location.href).href || !event.data || event.data.kind !== "anyvia-draft-install-error" || typeof event.data.reason !== "string") return;
      workerError.current = "离线资源安装失败：" + event.data.reason.slice(0,240); setError(workerError.current);
    };
    navigator.serviceWorker.addEventListener("message", message); return () => navigator.serviceWorker.removeEventListener("message", message);
  }, []);
  async function prepare() {
    if (preparing) return; setPreparing(true); workerError.current = null; setError("");
    try {
      if (!("serviceWorker" in navigator)) throw new Error("当前浏览器不支持离线入口，不能承诺离线冷启动。");
      const scope = new URL("./", location.href).href;
      const registration = await navigator.serviceWorker.register("./drafts-sw.js", { scope: "./" });
      await new Promise<void>((resolve, reject) => {
        const worker = registration.installing ?? registration.waiting ?? registration.active;
        if (!worker) { reject(new Error("离线入口安装未启动。")); return; }
        const timeout = window.setTimeout(() => finish(new Error("离线入口安装未确认完成，请联网重试。")), 20000);
        const change = () => { if (worker.state === "activated") finish(); else if (worker.state === "redundant") finish(new Error("离线资源安装失败。")); };
        const finish = (failure?: Error) => { clearTimeout(timeout); worker.removeEventListener("statechange", change); if (failure) reject(failure); else resolve(); };
        worker.addEventListener("statechange", change); change();
      });
      if (registration.scope !== scope) throw new Error("离线入口范围不一致。");
      setPrepared(true);
    } catch (reason) { setError(workerError.current ?? (reason instanceof Error ? reason.message : "准备离线入口失败。")); }
    finally { setPreparing(false); }
  }
  return <main><h1>本设备草稿</h1><p>这是之前明确启用的本机副本。节点与个人身份来自当时的注册记录，当前离线页面无法重新认证它们。</p>
    <button disabled={preparing} onClick={() => void prepare()}>准备此设备的离线入口</button>
    {prepared && <p role="status">离线入口已准备。只缓存程序资源；草稿仍需独立口令解锁。</p>}{error && <p role="alert">{error}</p>}
    {!profiles.length ? <p>此浏览器尚无可恢复的加密草稿。请先在联网的“我的资料”中明确启用本机草稿；这里不会建立未经认证的新身份。</p> : <>
      {profiles.length > 1 && <><label htmlFor="offline-profile">选择本机副本</label><select id="offline-profile" value={selected} onChange={event => { const next = profiles.find(item => item.profileId === event.target.value); setSelected(event.target.value); setSpace(next?.spaceIds.includes("unified") ? "unified" : next?.spaceIds[0] ?? "unified"); }}><option value="">请选择</option>{profiles.map((item, index) => <option key={item.profileId} value={item.profileId}>本机副本 {index + 1}</option>)}</select></>}
      {profile && <><details><summary>核对这份副本的来源</summary><p>节点：{profile.scope.nodeId}</p><p>节点内本人身份：{profile.scope.ownerId}</p><p>仅供辨别旧副本，不证明当前仍有节点权限。</p></details>
        <label htmlFor="offline-space">个人空间</label><select id="offline-space" value={space} onChange={event => setSpace(event.target.value)}>{spaces.map((id, index) => <option key={id} value={id}>{id === "unified" ? "统一空间" : `空间副本 ${index + 1}`}</option>)}</select>
        {spaces.length > 1 && <details><summary>核对空间来源</summary><p>{space}</p><p>没有在普通缓存中保存私人空间名称。</p></details>}
        {space && <OfflineEditor key={`${profile.profileId}:${space}`} profile={profile} spaceId={space} />}
      </>}
    </>}
  </main>;
}
createRoot(document.getElementById("root")!).render(<OfflineDrafts />);
