import { useEffect, useRef, useState } from "react";
import type { PersonalLocalUnlockStatus, PersonalVaultStatus } from "@anyvia/contracts/types";
import type { OwnerClient } from "./client.js";

const endpoint = "/v3/owner/personal/local-unlock";

export function PersonalLocalUnlock({ client, vault, onChanged }: {
  client: OwnerClient; vault: PersonalVaultStatus; onChanged(): void;
}) {
  const [status, setStatus] = useState<PersonalLocalUnlockStatus | null>(null);
  const [consent, setConsent] = useState(false), [confirmRevoke, setConfirmRevoke] = useState(false);
  const [busy, setBusy] = useState(false), [verified, setVerified] = useState(false), [message, setMessage] = useState("");
  const sequence = useRef(0), active = useRef<AbortController | null>(null), changed = useRef(onChanged);
  changed.current = onChanged;
  const identity = `${vault.nodeId}:${vault.vaultGeneration}:${vault.state}:${vault.restoreQuarantined}:${vault.authorityEpoch}:${vault.restrictionSequence}`;

  function clear() {
    sequence.current++; active.current?.abort(); active.current = null;
    setStatus(null); setConsent(false); setConfirmRevoke(false); setBusy(false); setVerified(false); setMessage("");
  }
  async function read(epoch: number, signal: AbortSignal) {
    const result = await client.request<PersonalLocalUnlockStatus>(endpoint, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
    if (epoch !== sequence.current || signal.aborted || document.hidden) return;
    if (result.nodeId !== vault.nodeId) throw new Error("资料节点已改变，请刷新资料后重试。");
    setStatus(result); setVerified(true);
  }
  async function refresh() {
    const epoch = ++sequence.current; active.current?.abort();
    const controller = new AbortController(); active.current = controller;
    setConsent(false); setConfirmRevoke(false); setBusy(true); setVerified(false); setMessage("");
    try { await read(epoch, controller.signal); }
    catch (error) { if (epoch === sequence.current) setMessage(error instanceof Error ? error.message : "无法读取本节点解锁设置。"); }
    finally { if (epoch === sequence.current) { setBusy(false); active.current = null; } }
  }
  useEffect(() => {
    clear(); if (!document.hidden) void refresh();
    const stop = client.onInvalidated(clear);
    const visibility = () => { clear(); if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", visibility);
    return () => { sequence.current++; active.current?.abort(); stop(); document.removeEventListener("visibilitychange", visibility); };
  }, [client, identity]);

  async function act(action: "enable" | "use" | "revoke") {
    if (!status || !verified || busy || active.current || document.hidden) return;
    if (action === "enable" && (!consent || vault.state !== "unlocked" || vault.restoreQuarantined || status.enabled || status.availability !== "available")) return;
    if (action === "use" && (vault.state !== "locked" || vault.restoreQuarantined || !status.enabled || status.availability !== "available")) return;
    if (action === "revoke" && (!confirmRevoke || !status.enabled)) return;
    const epoch = ++sequence.current, controller = new AbortController(); active.current = controller;
    setBusy(true); setMessage(""); setConsent(false); setConfirmRevoke(false);
    try {
      const result = await client.request<PersonalLocalUnlockStatus>(endpoint, { method: "POST", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        body: JSON.stringify({ action, expectedNodeId: status.nodeId, expectedRevision: status.revision, expectedVaultGeneration: vault.vaultGeneration }) });
      if (epoch !== sequence.current || controller.signal.aborted || document.hidden) return;
      if (result.nodeId !== vault.nodeId) throw new Error("资料节点已改变，请刷新资料后重试。");
      setStatus(result); setVerified(true);
      setMessage(action === "enable" ? "已启用本节点便利解锁。节点重启后仍保持锁定。" : action === "use" ? "本节点资料库已解锁。" : "已撤销便利解锁并锁定资料库。");
      changed.current();
    } catch (error) {
      if (epoch !== sequence.current || controller.signal.aborted) return;
      // A lost reply may follow a committed action. Read the real state, never retry a mutation.
      setVerified(false);
      const reason = error instanceof Error ? error.message : "请求未完成";
      setMessage(`操作结果需核对：${reason}。不会自动重试，请刷新资料并确认当前状态后再操作。`);
      try { await read(epoch, controller.signal); }
      catch { /* Retain the last observed status, clearly marked unverified. */ }
    } finally { if (epoch === sequence.current) { setBusy(false); active.current = null; } }
  }

  const usable = verified && !busy && status?.availability === "available" && !vault.restoreQuarantined;
  return <section className="personal-card personal-local-unlock" aria-labelledby="personal-local-unlock-title" aria-busy={busy}>
    <h2 id="personal-local-unlock-title">本节点便利解锁</h2>
    <p>设置作用于连接的 Gateway 资料节点，不是当前浏览器所在的设备。</p>
    <p>Windows 运行账户保护解锁材料；这不是每次 Windows Hello 或本人在场确认。持有此节点 Owner 管理凭据的人可调用此功能解锁节点资料库。</p>
    <p>恢复仍需独立恢复口令。本机解锁材料不随备份迁移，节点启动后不会自动解锁。</p>
    <p>节点标识：{vault.nodeId ?? "尚未创建资料库"}</p>
    <p role="status" aria-live="polite">{busy ? "正在核对本节点解锁设置…" : message}</p>
    {!verified && status ? <p role="alert">当前状态尚未重新核实，以下为上次读取结果。请先刷新；未确认已撤销。</p> : null}
    {status ? <>
      <p>本节点便利解锁：{status.enabled ? "已启用" : "未启用"}</p>
      {status.retentionState === "unknown" ? <p role="alert">无法核实本节点受管目录中的解锁材料留存情况。不能据此认定材料已删除。</p> : status.retentionState === "retained" ? <p role="alert">本节点受管目录当前可见 {status.retainedMaterialCount ?? "未知数量的"} 份解锁材料留存。停用状态不代表磁盘副本已全部清除。</p> : <p>本节点受管目录当前未见遗留解锁材料；这不能证明离线旧副本已被擦除。</p>}
      {status.availability === "unavailable" ? <p>当前节点不可使用便利解锁。网关需显式开放此功能，并具备已验证的 Windows DPAPI 支持；其他平台尚未接通。可继续使用恢复口令。</p> : null}
      {vault.restoreQuarantined ? <p role="alert">此节点处于恢复隔离，不能启用或使用便利解锁。保留恢复口令；撤销已有设置仍可进行。</p> : null}
      {!vault.initialized ? <p>请先创建资料库并保存独立恢复口令。</p> : null}
      {!status.enabled && vault.initialized ? <>
        {vault.state !== "unlocked" ? <p>启用前需先由本人使用恢复口令解锁资料库。</p> : null}
        <label><input type="checkbox" checked={consent} disabled={!usable || vault.state !== "unlocked"} onChange={event => setConsent(event.target.checked)} />我理解 Owner 凭据持有者可通过 Windows 账户材料解锁这个 Gateway 节点，并已保存独立恢复口令。</label>
        <button className="btn" disabled={!usable || vault.state !== "unlocked" || !consent} onClick={() => void act("enable")}>启用本节点便利解锁</button>
      </> : null}
      {status.enabled && vault.state === "locked" ? <button className="btn primary" disabled={!usable} onClick={() => void act("use")}>使用本节点便利解锁</button> : null}
      {status.enabled ? <>
        <button className="btn" disabled={busy || !verified} onClick={() => setConfirmRevoke(true)}>撤销本节点便利解锁</button>
        {confirmRevoke ? <fieldset disabled={busy || !verified}><legend>确认撤销便利解锁</legend><p>此节点将立即锁定，今后使用恢复口令解锁。无法保证远端或离线旧副本已被删除。</p>
          <button className="btn" onClick={() => void act("revoke")}>确认撤销并锁定</button><button className="btn" onClick={() => setConfirmRevoke(false)}>保留当前设置</button>
        </fieldset> : null}
      </> : null}
    </> : <p>尚未读取本节点解锁设置。</p>}
    <button className="btn" disabled={busy} onClick={() => { changed.current(); void refresh(); }}>刷新本节点解锁设置</button>
  </section>;
}
