import { matchesFocusTarget, type FocusTarget } from "../shared/focus-context.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { DeviceClient, PersonalInputClient, type PersonalInputPermission } from "@anyvia/client";
import type { DeviceSession } from "@anyvia/client/session";
import { EncryptedDrafts, type DraftSummary, type DraftCatalogEntry } from "../shared/encrypted-drafts.js";
import { Microphone } from "../shared/microphone.js";
import { PersonalOutbox, deviceDraftBinding, type PersonalOutboxDraft } from "./personal-outbox.js";
import { PersonalCanvas } from "./personal-canvas.js";
import "./focus.css";

const message = (error: unknown) => error instanceof Error ? error.message : "操作未完成，请保留原请求。";
const receiptLabels = { prepared: "已准备", pending: "等待受理", admitted: "已受理", acknowledged: "已确认接收", unknown: "结果未知", cancelled: "已取消", failed: "请求失败" };

export function PersonalFocus({ client, binding, session, voiceAllowed, legacy, target }: {
  client: DeviceClient; binding: string; session: DeviceSession | null; voiceAllowed: boolean; legacy(): void; target?: FocusTarget | undefined;
}) {
  const input = useMemo(() => new PersonalInputClient(client), [client]);
  const [permissions, setPermissions] = useState<PersonalInputPermission[]>([]), [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState(""), [loading, setLoading] = useState(true);
  const [localProfiles, setLocalProfiles] = useState<DraftCatalogEntry[]>([]), [recovery, setRecovery] = useState<DraftCatalogEntry | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void input.catalog(controller.signal).then(value => { if (!controller.signal.aborted) setPermissions(value.filter(p => matchesFocusTarget(p, target))); })
      .catch(e => { if (!controller.signal.aborted) setError(message(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [input, target]);
  const permission = permissions.find(p => p.id === selected);
  async function recover() { try { const digest = await deviceDraftBinding(binding); const profiles = await EncryptedDrafts.catalog("device"); setLocalProfiles(profiles.filter(p => p.scope.deviceBindingId === digest)); setError(profiles.some(p => p.scope.deviceBindingId === digest) ? "" : "此设备绑定没有已保存的本机草稿。"); } catch (e) { setError(message(e)); } }
  return <section className={`intent-focus personal-device-focus${permission || recovery ? " has-current" : ""}`}>
    <header className="focus-heading"><p className="focus-eyebrow">ANYVIA / 现在</p><h1>接着这一件事。</h1><p>选择已授权事项，然后说出下一句话。</p></header>
    {!permission && !recovery ? <section className="focus-destination" aria-label="选择个人事项">
      {loading ? <p role="status">正在读取你的个人输入许可…</p> : null}
      {!loading && !permissions.length ? <p>{target ? "所选事项的这个版本没有匹配许可。请回本人端核对原事项和许可，不会改选其他事项。" : "尚无可用事项许可。请在本人端授权具体事项、Agent 和预算。"}</p> : null}
      {permissions.map(p => <button className="btn focus-permission" key={p.id} onClick={() => setSelected(p.id)}><strong>{p.label}</strong><small>{p.target.provider} · {p.target.connectionId}</small></button>)}
      <button className="btn" onClick={() => void recover()}>恢复本机草稿或原请求</button>
      {localProfiles.map(profile => <button className="btn focus-permission" key={profile.profileId} onClick={() => setRecovery(profile)}>恢复节点 {profile.scope.nodeId} 的本机草稿</button>)}
      <p role="alert">{error}</p><button className="btn" onClick={legacy}>打开已授权原生会话</button>
    </section> : <PersonalComposer key={`${binding}:${permission?.id ?? recovery?.profileId}`} client={client} input={input} permission={permission ?? null} recovery={recovery} binding={binding} session={session} voiceAllowed={voiceAllowed} back={() => { setSelected(null); setRecovery(null); }} />}
  </section>;
}

function PersonalComposer({ client, input, permission: initialPermission, recovery, binding, session, voiceAllowed, back }: {
  client: DeviceClient; input: PersonalInputClient; permission: PersonalInputPermission | null; recovery: DraftCatalogEntry | null; binding: string; session: DeviceSession | null; voiceAllowed: boolean; back(): void;
}) {
  const [permission, setPermission] = useState(initialPermission);
  const nodeId = initialPermission?.expected.nodeId ?? recovery!.scope.nodeId;
  const spaces = useMemo(() => initialPermission ? [initialPermission.spaceId] : recovery!.spaceIds, [initialPermission, recovery]);
  const [outbox, setOutbox] = useState<PersonalOutbox | null>(null), [configured, setConfigured] = useState(false), [unlocked, setUnlocked] = useState(false);
  const [phrase, setPhrase] = useState(""), [text, setText] = useState(""), [row, setRow] = useState<PersonalOutboxDraft | null>(null);
  const [rows, setRows] = useState<DraftSummary[]>([]), [error, setError] = useState(""), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false), [recording, setRecording] = useState(false);
  const guard = useRef<AbortController | null>(null), generation = useRef(0);
  const dirty = text !== (row?.payload.text ?? ""), frozen = !!row && row.payload.state !== "draft";
  useEffect(() => {
    let disposed = false, store: EncryptedDrafts | undefined, unsubscribe: (() => void) | undefined;
    const clear = () => { generation.current++; guard.current?.abort(); guard.current = null; setBusy(false); setUnlocked(false); setText(""); setPhrase(""); setRow(null); setRows([]); setNote(""); };
    void deviceDraftBinding(binding).then(digest => EncryptedDrafts.connect({ nodeId, deviceBindingId: digest })).then(async value => {
      store = value; if (disposed) { value.dispose(); return; }
      unsubscribe = value.onLocked(clear);
      const status = await value.status(); if (!disposed) { setConfigured(status.configured); setOutbox(new PersonalOutbox(value, input)); }
    }).catch(e => { if (!disposed) setError(message(e)); });
    return () => { disposed = true; generation.current++; guard.current?.abort(); guard.current = null; unsubscribe?.(); store?.dispose(); };
  }, [binding, input, nodeId]);
  async function act(work: (valid: () => boolean, signal: AbortSignal) => Promise<void>) {
    if (guard.current) return; const controller = new AbortController(); guard.current = controller; setBusy(true); setError(""); const epoch = generation.current;
    try { await work(() => generation.current === epoch && !controller.signal.aborted, controller.signal); }
    catch (e) { if (generation.current === epoch) setError(message(e)); }
    finally { if (guard.current === controller) guard.current = null; if (generation.current === epoch) setBusy(false); }
  }
  async function refresh(valid: () => boolean) {
    if (!outbox) return;
    const list = (await Promise.all(spaces.map(space => outbox.store.list(space, "input")))).flat(); if (valid()) setRows(list);
  }
  async function save(valid: () => boolean): Promise<PersonalOutboxDraft | null> {
    if (!outbox || !permission) return null;
    const result = await outbox.save(row?.id ?? crypto.randomUUID(), row?.revision ?? 0, text, permission);
    const saved = await outbox.read(result.draft.id, permission.spaceId);
    if (!valid()) return null;
    setRow(saved); setNote(result.state === "conflict" ? "两份草稿都已保留。冲突副本不能直接发送，请比较后另存新草稿。" : "已加密保存在这台设备。");
    await refresh(valid); return result.state === "saved" ? saved : null;
  }
  function leave() { if (!dirty || window.confirm("这段修改尚未保存，离开会清除。仍要离开吗？")) back(); }
  return <>
    <section className="focus-destination"><div className="action-row"><h2>{permission?.label ?? "本机草稿与原请求"}</h2><button className="btn" disabled={busy || recording} onClick={leave}>换一件事</button></div>
      {permission ? <details><summary>接收方与许可</summary><p>{permission.target.provider} · {permission.target.connectionId}</p><p>事项 {permission.caseScope.caseId} · 版本 {permission.caseScope.caseRevision}</p>
        <p>每次最多 {permission.perSubmission.maxRequests} 个请求 · {permission.perSubmission.maxCostMicros} 微单位 / {permission.perSubmission.costUnit}</p>
        <p>许可到期 {new Date(permission.expiresAt).toLocaleString()}</p><p>{permission.target.modelTarget ? `模型 ${permission.target.modelTarget.providerId} / ${permission.target.modelTarget.modelId}` : "模型由当前许可约束"}</p></details> : null}
    </section>
    {!unlocked ? <section className="focus-compose"><h2>{configured ? "解锁这台设备的草稿" : "保留你的下一句话"}</h2><p>原请求与草稿只在本机加密保存；隐藏页面即锁定，不会自动发送。口令至少 16 字节，遗失后无法恢复。</p>
      <form onSubmit={event => { event.preventDefault(); void act(async valid => { if (!outbox) return; const password = phrase; setPhrase("");
        if (configured) await outbox.store.unlock(password); else await outbox.store.initialize(password, { explicitOfflineStorage: true });
        if (!valid()) return; setConfigured(true); setUnlocked(true); setBusy(false); await refresh(valid);
      }); }}><label>本机草稿口令<input type="password" autoComplete={configured ? "current-password" : "new-password"} value={phrase} onChange={e => setPhrase(e.target.value)} /></label>
        <button className="btn primary" disabled={!outbox || busy || !phrase}>{configured ? "解锁" : "同意本机加密保存并启用"}</button></form>
    </section> : <div className="focus-workspace"><section className="focus-compose">
      {!frozen ? <><Microphone session={session} disabled={busy || frozen || !permission || !voiceAllowed || !!row?.branchOf} onActiveChange={setRecording} onText={value => setText(previous => previous ? `${previous}\n${value}` : value)} />
      <label>下一句话<textarea value={text} readOnly={frozen || busy || recording || !permission || !!row?.branchOf} onChange={e => setText(e.target.value)} /></label>
      <div className="action-row"><button className="btn" disabled={busy || recording || frozen || !permission || !!row?.branchOf} onClick={() => void act(async valid => { await save(valid); })}>保存草稿</button>
        <button className="btn primary" disabled={busy || recording || frozen || !permission || !text.trim() || !!row?.branchOf} onClick={() => void act(async (valid, signal) => {
          const saved = dirty || !row ? await save(valid) : row; if (!outbox || !saved || !valid()) return;
          try { const sent = await outbox.submit(saved, signal); if (valid()) { setRow(sent); setNote("仅发送一次；回执不等于 Agent 已完成。"); } }
          finally { if (valid()) { const persisted = await outbox.read(saved.id, saved.spaceId); if (valid()) setRow(persisted); await refresh(valid); } }
        })}>确认发送</button></div></> : <p className="focus-caption">原话已固定保留。核对回执不会重新发送。</p>}
      <button className={frozen ? "btn primary focus-next" : "btn"} disabled={busy || recording} onClick={() => { if (!dirty || window.confirm("放弃当前未保存修改并写下一句？")) { setRow(null); setText(""); setPermission(initialPermission); setNote(initialPermission ? "新草稿；原请求仍保留在本机列表。" : "请返回选择当前有效许可；历史请求仍保留在本机。"); } }}>写下一句</button>
      {row?.branchOf ? <button className="btn" disabled={busy || recording} onClick={() => { setRow(null); setNote("冲突原件保留，当前内容另存为新草稿；发送前请确认没有重复意图。"); }}>以这份内容另存</button> : null}
      <button className="btn" onClick={() => void outbox?.store.lock().catch(e => setError(message(e)))}>锁定</button>
    </section><section className="focus-response"><h2>{frozen ? "原请求的状态" : "你想接着做什么？"}</h2>
      {frozen ? <><p className="focus-response-text">{row.payload.text}</p><p role="status">{row.payload.receipt ? receiptLabels[row.payload.receipt.state] : "结果未知，请核对原回执"} · 尚无执行完成证明</p>
        <button className="btn" disabled={busy} onClick={() => void act(async (valid, signal) => { if (!outbox) return; const updated = await outbox.reconcile(row, signal); if (valid()) { setRow(updated); setNote("已核对原请求，未重新派发。"); } })}>核对原回执</button></> : <p>说完后可以修改，确认发送才交给 Agent。</p>}
      {permission ? <PersonalCanvas key={permission.caseScope.caseId} client={client} spaceId={permission.spaceId} caseId={permission.caseScope.caseId} /> : null}
      <p className="focus-caption">收听待接入授权音频；当前保留文字。</p>
      <details className="focus-history"><summary>本机草稿与原请求（{rows.length}）</summary>{rows.map(saved => <button className="btn focus-permission" key={saved.id} disabled={busy || recording} onClick={() => {
        if (dirty && !window.confirm("当前修改尚未保存，是否放弃修改并打开这份草稿？")) return;
        void act(async valid => { if (!outbox) return; const restored = await outbox.read(saved.id, saved.spaceId); if (valid()) { setPermission(restored.payload.permission); setRow(restored); setText(restored.payload.text); setNote(saved.branchOf ? "这是冲突副本，两份内容均已保留。" : "已恢复，未发送。"); } });
      }}>{saved.branchOf ? "冲突副本" : "草稿 / 原请求"} · {new Date(saved.updatedAt).toLocaleString()}</button>)}</details>
    </section></div>}
    <p role="status">{note}</p><p role="alert">{error}</p>
  </>;
}
