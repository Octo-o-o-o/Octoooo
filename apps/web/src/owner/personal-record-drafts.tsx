import "./personal-record-drafts.css";
import { useEffect, useId, useRef, useState } from "react";
import { EncryptedDrafts, type DraftScope, type DraftSummary, type DraftTarget } from "../shared/encrypted-drafts.js";

export type PersonalEditorDraft = { kind: "fact" | "preference" | "direction" | "observation" | "context" | "case_requirement"; semanticKey: string; text: string; purposes: string; validUntil: string; caseId: string };
export function validPersonalDraft(value: unknown): value is PersonalEditorDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).sort().join() === ["kind", "semanticKey", "text", "purposes", "validUntil", "caseId"].sort().join()
    && typeof record.kind === "string" && ["fact", "preference", "direction", "observation", "context", "case_requirement"].includes(record.kind)
    && ["semanticKey", "text", "purposes", "validUntil", "caseId"].every(key => typeof record[key] === "string" && new TextEncoder().encode(record[key] as string).length <= (key === "text" ? 128 * 1024 : 4096));
}
/** DRAFT: mount key must include node / owner / space / vault generation / restriction sequence. Target changes use a fresh draft identity without remounting this panel.
 * onRestore must preserve a differing current editor as a separate local draft before replacing it,
 * and explicitly check authoritative record revision before allowing a later Gateway submission.
 * This panel never invokes a Gateway operation or sends a recovered draft.
 */
export function PersonalRecordDrafts({ scope, spaceId, value, target, onRestore, onClear, onBusy, onUnlocked, allowInitialize = true }: {
  allowInitialize?: boolean; scope: DraftScope; spaceId: string; value: PersonalEditorDraft; target: Extract<DraftTarget, { kind: "none" | "record" }>;
  onRestore: (value: PersonalEditorDraft, target: Extract<DraftTarget, { kind: "none" | "record" }>, signal: AbortSignal) => Promise<boolean>;
  onClear: () => void; onBusy?: (busy: boolean) => void; onUnlocked?: (unlocked: boolean) => void;
}) {
  const ids = useId(), mounted = useRef(false), operation = useRef<symbol | null>(null), restoreController = useRef<AbortController | null>(null);
  const [store, setStore] = useState<EncryptedDrafts | null>(null), [configured, setConfigured] = useState(false), [unlocked, setUnlocked] = useState(false);
  const [consent, setConsent] = useState(false), [phrase, setPhrase] = useState(""), [confirmation, setConfirmation] = useState("");
  const [armed, setArmed] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [entries, setEntries] = useState<DraftSummary[]>([]);
  const forgetting = useRef(false);
  const [deleting, setDeleting] = useState<DraftSummary | null>(null), [forgettingPrompt, setForgettingPrompt] = useState(false), [forgetConsent, setForgetConsent] = useState(false);
  const session = useRef(0), selected = useRef<{ id: string; revision: number }>({ id: crypto.randomUUID(), revision: 0 }), chain = useRef<Promise<void>>(Promise.resolve());
  const clear = useRef(onClear); clear.current = onClear; const busyCallback = useRef(onBusy); busyCallback.current = onBusy;
  const unlockedCallback = useRef(onUnlocked); unlockedCallback.current = onUnlocked;
  const targetIdentity = useRef(JSON.stringify(target));
  const editVersion = useRef({ fingerprint: "", sequence: 0 });
  const fingerprint = JSON.stringify({ value, target });
  if (editVersion.current.fingerprint !== fingerprint) editVersion.current = { fingerprint, sequence: editVersion.current.sequence + 1 };
  const active = useRef(false), stopped = useRef(true), latest = useRef({ value, target }); latest.current = { value, target };
  useEffect(() => {
    mounted.current = true; let live = true; const registration = ++session.current; let local: EncryptedDrafts | null = null, unsubscribe: (() => void) | null = null;
    void EncryptedDrafts.connect(scope).then(async next => {
      if (!live || !mounted.current || registration !== session.current) { next.dispose(); return; } local = next;
      unsubscribe = next.onLocked(() => { restoreController.current?.abort(); if (!forgetting.current) { operation.current = null; active.current = false; busyCallback.current?.(false); setBusy(false); } setDeleting(null); unlockedCallback.current?.(false); session.current++; stopped.current = true; setArmed(false); setUnlocked(false); setEntries([]); setPhrase(""); setConfirmation(""); setMessage(""); clear.current(); });
      const status = await next.status(); if (live && mounted.current && registration === session.current) { setConfigured(status.configured); setStore(next); }
    }).catch(error => { local?.dispose(); if (live && mounted.current && registration === session.current) { clear.current(); setMessage(error instanceof Error ? error.message : "本机加密草稿不可用。"); } });
    return () => { live = false; mounted.current = false; restoreController.current?.abort(); operation.current = null; active.current = false; busyCallback.current?.(false); unlockedCallback.current?.(false); session.current++; stopped.current = true; unsubscribe?.(); local?.dispose(); clear.current(); };
  }, [scope.nodeId, scope.ownerId, spaceId]);
  async function action(work: (epoch: number) => Promise<void>) {
    if (active.current || !store || !mounted.current) return; const token = Symbol(); operation.current = token; active.current = true; setBusy(true); busyCallback.current?.(true); setMessage(""); const epoch = session.current;
    try { await work(epoch); } catch (error) { if (epoch === session.current) setMessage(error instanceof Error ? error.message : "本机草稿操作未完成。"); }
    finally { if (operation.current === token) { operation.current = null; active.current = false; if (mounted.current) { setBusy(false); busyCallback.current?.(false); } } }
  }
  function queueSave() {
    if (!store || stopped.current || active.current) return;
    const epoch = session.current, snapshot = structuredClone(latest.current), identity = selected.current.id, editSequence = editVersion.current.sequence;
    chain.current = chain.current.catch(() => undefined).then(async () => {
      if (epoch !== session.current || stopped.current || selected.current.id !== identity) return;
      try {
        if (!validPersonalDraft(snapshot.value)) throw new Error("草稿格式或内容大小无效；仍未保存。");
        const result = await store.save({ id: selected.current.id, expectedRevision: selected.current.revision, spaceId, kind: "personal-record", target: snapshot.target, payload: snapshot.value });
        if (epoch !== session.current) return;
        selected.current = { id: result.draft.id, revision: result.draft.revision };
        if (result.state === "conflict") { stopped.current = true; setArmed(false); setMessage("另一页面已修改草稿。当前内容已另存为冲突分支；请选择后继续，没有覆盖原稿。"); }
        else setMessage(editSequence === editVersion.current.sequence ? "此版本已加密保存到本浏览器。尚未保存为正式资料。" : "此前版本已加密保存；当前还有新改动尚未完成本机保存。");
        const items = await store.list(spaceId, "personal-record"); if (epoch === session.current) setEntries(items);
      } catch (error) { if (epoch === session.current) { stopped.current = true; setArmed(false); setMessage(error instanceof Error ? error.message : "本机草稿保存未完成。"); try { const status = await store.status(); if (!status.unlocked) clear.current(); } catch { await store.lock().catch(() => undefined); if (mounted.current) setMessage("本机保护状态无法核实，已清理明文；既有密文没有删除。"); } } }
    });
  }
  useEffect(() => {
    if (!armed || !unlocked) return;
    setMessage("有新改动，尚未完成本机保存。"); const timer = window.setTimeout(queueSave, 350);
    return () => window.clearTimeout(timer);
  }, [value, target, armed, unlocked, store, spaceId]);
  useEffect(() => {
    const identity = JSON.stringify(target); if (identity === targetIdentity.current) return;
    targetIdentity.current = identity; session.current++; restoreController.current?.abort(); stopped.current = true;
    selected.current = { id: crypto.randomUUID(), revision: 0 }; setArmed(false); setMessage("已切换编辑目标；请明确启用此目标的本机草稿保存。");
  }, [target]);
  async function lockLocal() {
    if (!store) return;
    try { await store.lock(); if (mounted.current) setMessage("本机草稿已锁定。"); }
    catch { if (mounted.current) setMessage("本页明文已清理，但跨页面锁定未确认写入；请关闭其他草稿页后重新核实。"); }
  }
  async function deleteSelected(entry: DraftSummary) {
    await action(async epoch => {
      stopped.current = true; setArmed(false); await chain.current;
      await store!.remove(entry.id, entry.revision);
      if (epoch !== session.current) return;
      const items = await store!.list(spaceId, "personal-record"); if (epoch !== session.current) return;
      if (selected.current.id === entry.id) { selected.current = { id: crypto.randomUUID(), revision: 0 }; clear.current(); }
      setDeleting(null);
      if (mounted.current) { setEntries(items); setMessage("已删除这条本机加密草稿。未删除节点资料，也不能证明浏览器备份中的旧副本已擦除。"); }
    });
  }
  async function forgetProfile() {
    if (active.current || !store || !mounted.current || !forgetConsent) return;
    active.current = true; forgetting.current = true; setBusy(true); busyCallback.current?.(true); stopped.current = true; setArmed(false);
    restoreController.current?.abort();
    try {
      await chain.current;
      await store.forget({ deleteThisProfile: true });
      if (!mounted.current) return;
      selected.current = { id: crypto.randomUUID(), revision: 0 }; setConfigured(false); setUnlocked(false); setEntries([]); setConsent(false); setPhrase(""); setConfirmation(""); clear.current();
      setForgettingPrompt(false); setForgetConsent(false); setDeleting(null); setMessage("此身份在本浏览器的草稿副本已清除。其他身份副本、节点资料及外部备份没有删除；不承诺物理擦除。");
    } catch (error) { if (mounted.current) setMessage(error instanceof Error ? error.message : "清除未完成；不能确认本机副本已经删除。"); }
    finally { forgetting.current = false; active.current = false; if (mounted.current) { setBusy(false); busyCallback.current?.(false); } }
  }
  return <section className="personal-drafts" aria-label="本浏览器加密草稿">
    <h3>本浏览器加密草稿</h3>
    <p><a href={new URL(location.pathname.includes("/offline/") ? "./" : "./offline/", location.href).href} target="_blank" rel="noreferrer">打开本设备离线草稿入口</a></p>
    <p>独立口令保护离线草稿；口令不会上传。浏览器清理数据会丢失草稿，忘记此口令无法恢复。解锁期间同源页面可读取内容。</p>
    <p>离开页面前请确认“已加密保存”；隐藏页面会锁定，未完成的保存不算成功。恢复不会自动发送或保存为正式资料。</p>
    {!unlocked && <>
      {!configured && !allowInitialize && <p role="alert">此本机副本的注册未能核实。离线入口不会新建身份，请回到已认证的资料页核对。</p>}
      {!configured && allowInitialize && <label><input type="checkbox" disabled={busy} checked={consent} onChange={event => setConsent(event.target.checked)} /><span>我同意在当前浏览器保存加密离线草稿，使用独立口令。</span></label>}
      <label htmlFor={ids+"phrase"}>本机草稿独立口令</label><input id={ids+"phrase"} disabled={busy} type="password" autoComplete="off" value={phrase} onChange={event => setPhrase(event.target.value)} />
      {!configured && <><label htmlFor={ids+"confirmation"}>再次输入本机草稿口令</label><input id={ids+"confirmation"} disabled={busy} type="password" autoComplete="off" value={confirmation} onChange={event => setConfirmation(event.target.value)} /></>}
      <button disabled={!store || busy || !phrase || (!configured && (!allowInitialize || !consent || phrase !== confirmation))} onClick={() => {
        const password = phrase; setPhrase(""); setConfirmation("");
        // initialize/unlock clears any old session synchronously. Capture the new epoch only afterwards.
        void action(async () => { if (configured) await store!.unlock(password); else { if (!allowInitialize) throw new Error("离线入口不能新建身份。"); await store!.initialize(password, { explicitOfflineStorage: true }); }
          const epoch = session.current; const items = await store!.list(spaceId, "personal-record"); if (epoch !== session.current) return;
          setConfigured(true); setConsent(false); setUnlocked(true); unlockedCallback.current?.(true); setEntries(items); setBusy(false);
        });
      }}>{configured ? "解锁本机草稿" : "启用本机加密草稿"}</button>
    </>}
    {unlocked && <>
      <label><input type="checkbox" disabled={busy} checked={armed} onChange={event => { stopped.current = !event.target.checked; setArmed(event.target.checked); }} /><span>自动保存当前编辑器的草稿到本浏览器</span></label>
      <button disabled={!armed || busy} onClick={queueSave}>立即保存草稿</button>
      <button disabled={busy} onClick={() => void lockLocal()}>锁定本机草稿</button>
      <button disabled={busy} onClick={() => void action(async epoch => { const items = await store!.list(spaceId, "personal-record"); if (epoch === session.current) { setEntries(items); setDeleting(null); setMessage("已重新读取草稿列表；请核对版本后重新选择操作。"); } })}>重新读取草稿列表</button>
      {deleting && <section aria-label="确认删除本机草稿"><p>仅删除所选第 {deleting.revision} 版。本稿若正在编辑，确认后也会清空编辑器并停止自动保存；请先另存需要保留的修改。</p><button disabled={busy} onClick={() => void deleteSelected(deleting)}>确认删除这条本机草稿</button><button disabled={busy} onClick={() => setDeleting(null)}>取消删除草稿</button></section>}
      <ul>{entries.map((entry, index) => <li key={entry.id} data-testid="local-encrypted-draft" data-draft-id={entry.id}>
        <span>草稿 {index + 1} · {new Date(entry.updatedAt).toLocaleString()} · 第 {entry.revision} 版{entry.branchOf ? " · 冲突分支" : ""}</span>
        <button disabled={busy} onClick={() => { stopped.current = true; setArmed(false); setDeleting(entry); }}>删除此草稿</button>
        <button disabled={busy} onClick={() => void action(async epoch => {
          stopped.current = true; setArmed(false); await chain.current;
          const controller = new AbortController(); restoreController.current = controller;
          let recovered;
          try { recovered = await store!.read(entry.id, spaceId, "personal-record"); }
          catch (error) { await store!.lock().catch(() => undefined); if (mounted.current) setMessage("读取未通过校验，明文已清理；没有删除加密原稿。"); throw error; }
          if (epoch !== session.current) return;
          if (!validPersonalDraft(recovered.payload) || !["none", "record"].includes(recovered.target.kind)) throw new Error("个人资料草稿格式不匹配。");
          const current = structuredClone(latest.current);
          if (Object.entries(current.value).some(([key, value]) => key !== "kind" && value !== "") && JSON.stringify(current) !== JSON.stringify({ value: recovered.payload, target: recovered.target })) {
            if (!validPersonalDraft(current.value)) throw new Error("当前编辑内容过大或无效，请先整理；没有替换当前编辑器。");
            await store!.save({ id: crypto.randomUUID(), expectedRevision: 0, spaceId, kind: "personal-record", target: current.target, payload: current.value });
          }
          if (epoch !== session.current || controller.signal.aborted) return;
          const previousIdentity = targetIdentity.current; targetIdentity.current = JSON.stringify(recovered.target);
          let accepted = false;
          try { accepted = await onRestore(recovered.payload, recovered.target as Extract<DraftTarget, { kind: "none" | "record" }>, controller.signal); }
          finally { if (!accepted && epoch === session.current && targetIdentity.current === JSON.stringify(recovered.target)) targetIdentity.current = previousIdentity; }
          if (!accepted) return;
          if (epoch !== session.current) return;
          selected.current = { id: recovered.id, revision: recovered.revision }; const entries = await store!.list(spaceId, "personal-record"); if (epoch !== session.current) return; setEntries(entries); setMessage("草稿已放入编辑器，尚未发送或提交；请检查当前资料版本。");
        })}>恢复此草稿</button>
      </li>)}</ul>
    </>}
    {configured && <><button disabled={busy} onClick={() => { stopped.current = true; setArmed(false); setForgettingPrompt(true); setForgetConsent(false); }}>清除此身份的本机草稿副本</button>
      {forgettingPrompt && <section aria-label="确认清除本机身份副本"><p>将锁定并清空编辑器，删除这个节点及本人身份在本浏览器所有空间的草稿与本地解锁材料。忘记口令时也可清除；其他身份副本不受影响。此操作不能撤销，不能证明浏览器备份或磁盘旧数据已物理擦除。</p>
      <label><input type="checkbox" disabled={busy} checked={forgetConsent} onChange={event => setForgetConsent(event.target.checked)} /><span>我确认清除此身份的所有本机草稿，已另行保留所需内容。</span></label>
      <button disabled={busy || !forgetConsent} onClick={() => void forgetProfile()}>确认清除此身份副本</button><button disabled={busy} onClick={() => { setForgettingPrompt(false); setForgetConsent(false); }}>取消清除副本</button></section>}</>}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
