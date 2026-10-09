import { useEffect, useRef, useState } from "react";
import type { PersonalRecord, PersonalRecordKind, PersonalSpace, PersonalVaultStatus } from "@anyvia/contracts/types";
import type { OwnerClient } from "./client.js";
import { t } from "../shared/i18n.js";
import { PersonalImportPanel } from "./personal-import.js";
import { PersonalHistory } from "./personal-history.js";
import "./personal.css";

const api = "/v3/owner/personal/";
const kinds: PersonalRecordKind[] = ["fact", "preference", "direction", "observation", "context", "case_requirement"];
const kindLabels = { fact: "事实", preference: "明确偏好", direction: "长期方向", observation: "行为观察", context: "短期情境", case_requirement: "事项要求" };
const stateLabels = { confirmed: "已确认", candidate: "候选，尚未用于上下文", conflicted: "存在冲突，尚未用于上下文", deleted: "已删除" };
const actorLabels = { owner: "本人", external_agent: "外部来源（含导入文件）", representative: "代表", model: "模型" };
const emptyDraft = () => ({ kind: "fact" as PersonalRecordKind, semanticKey: "", text: "", purposes: "", validUntil: "", caseId: "" });
type Draft = ReturnType<typeof emptyDraft>;

export function Personal({ client }: { client: OwnerClient }) {
  const [vault, setVault] = useState<PersonalVaultStatus | null>(null);
  const [spaces, setSpaces] = useState<PersonalSpace[]>([]), [spaceId, setSpaceId] = useState("");
  const [records, setRecords] = useState<PersonalRecord[]>([]), [preview, setPreview] = useState<PersonalRecord[] | null>(null);
  const [passphrase, setPassphrase] = useState(""), [confirmation, setConfirmation] = useState("");
  const [spaceName, setSpaceName] = useState(""), [query, setQuery] = useState("");
  const [purpose, setPurpose] = useState(""), [previewCase, setPreviewCase] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft), [editing, setEditing] = useState<PersonalRecord | null>(null);
  const [deleting, setDeleting] = useState<PersonalRecord | null>(null), [exportConsent, setExportConsent] = useState(false);
  const [historyRecord, setHistoryRecord] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const draftEvent = useRef(crypto.randomUUID());
  const observedVault = useRef<PersonalVaultStatus | null>(null);
  const generation = useRef(0), activeSpace = useRef(""), exportUrl = useRef<string | null>(null), operationActive = useRef(false);
  const post = <T,>(path: string, body: unknown) => client.request<T>(api + path, { method: "POST", body: JSON.stringify(body) });

  function revokeExport() { if (exportUrl.current) { URL.revokeObjectURL(exportUrl.current); exportUrl.current = null; } }
  function clearSensitive() {
    setRecords([]); setPreview(null); setSpaces([]); setSpaceId(""); activeSpace.current = "";
    setPassphrase(""); setConfirmation(""); setSpaceName(""); setQuery(""); setPurpose(""); setPreviewCase("");
    draftEvent.current = crypto.randomUUID();
    setDraft(emptyDraft()); setEditing(null); setDeleting(null); setExportConsent(false); revokeExport();
    setHistoryRecord(null);
  }
  function receiveStatus(status: PersonalVaultStatus): boolean {
    const previous = observedVault.current;
    const changed = !!previous && (previous.nodeId !== status.nodeId || previous.vaultGeneration !== status.vaultGeneration ||
      previous.authorityEpoch !== status.authorityEpoch || previous.restrictionSequence !== status.restrictionSequence);
    if (changed || status.state !== "unlocked") clearSensitive();
    observedVault.current = status;
    setVault(status);
    return changed;
  }
  async function load(epoch: number, selected = activeSpace.current, search = "") {
    const status = await client.request<PersonalVaultStatus>(api + "vault");
    if (epoch !== generation.current) return;
    if (receiveStatus(status)) search = "";
    if (status.state !== "unlocked") return;
    const result = await client.request<{ spaces: PersonalSpace[] }>(api + "spaces");
    if (epoch !== generation.current) return;
    const next = result.spaces.some(space => space.id === selected) ? selected : result.spaces[0]?.id ?? "";
    const list = next ? await client.request<{ records: PersonalRecord[] }>(`${api}records?${new URLSearchParams({ spaceId: next, query: search })}`) : { records: [] };
    if (epoch !== generation.current) return;
    setSpaces(result.spaces); setSpaceId(next); activeSpace.current = next; setRecords(list.records);
  }
  async function run(action: (epoch: number) => Promise<void>) {
    const epoch = ++generation.current; operationActive.current = true; setBusy(true); setMessage(""); setPreview(null); revokeExport();
    try { await action(epoch); }
    catch (error) {
      if (epoch !== generation.current) return;
      setRecords([]); setPreview(null); setMessage(error instanceof Error ? error.message : t("owner.personal.failed"));
      // Never keep stale plaintext after a rejected response (including remote lock).
      try {
        const status = await client.request<PersonalVaultStatus>(api + "vault");
        if (epoch === generation.current) receiveStatus(status);
      } catch { if (epoch === generation.current) { clearSensitive(); setVault(null); } }
    } finally { if (epoch === generation.current) { operationActive.current = false; setBusy(false); } }
  }
  useEffect(() => {
    void run(epoch => load(epoch));
    const stop = client.onInvalidated(() => { generation.current++; operationActive.current = false; clearSensitive(); setVault(null); setBusy(false); });
    const visibility = () => {
      if (document.hidden) { generation.current++; operationActive.current = false; clearSensitive(); setVault(null); setBusy(false); }
      else void run(epoch => load(epoch));
    };
    document.addEventListener("visibilitychange", visibility);
    // Remote lock detection; this interval never unlocks or submits business actions.
    const timer = window.setInterval(() => {
      if (document.hidden || operationActive.current) return;
      const epoch = generation.current;
      void client.request<PersonalVaultStatus>(api + "vault").then(status => {
        if (epoch !== generation.current) return;
        const selected = activeSpace.current;
        const changed = receiveStatus(status);
        if (status.state !== "unlocked") { generation.current++; setBusy(false); }
        else if (changed) {
          void run(next => load(next, selected));
        }
      }).catch(() => { if (epoch === generation.current) { generation.current++; clearSensitive(); setVault(null); setBusy(false); } });
    }, 8000);
    return () => { generation.current++; stop(); window.clearInterval(timer); document.removeEventListener("visibilitychange", visibility); revokeExport(); };
  }, [client]);

  function lock() {
    generation.current++; clearSensitive(); setVault(current => current ? { ...current, state: "locking" } : current);
    void run(async epoch => {
      const result = await post<PersonalVaultStatus>("vault", { action: "lock" });
      if (epoch === generation.current) { setVault(result); setMessage(t("owner.personal.locked")); }
    });
  }
  function selectSpace(id: string) {
    generation.current++; clearSensitive(); activeSpace.current = id;
    void run(epoch => load(epoch, id));
  }
  function edit(record: PersonalRecord) {
    draftEvent.current = crypto.randomUUID();
    setEditing(record); setDeleting(null);
    setDraft({ kind: record.kind, semanticKey: record.semanticKey, text: record.text, purposes: record.purposes.join(", "),
      validUntil: record.validUntil === null ? "" : new Date(record.validUntil - new Date(record.validUntil).getTimezoneOffset() * 60000).toISOString().slice(0, 16), caseId: record.caseId ?? "" });
  }
  async function save(epoch: number) {
    const result = await post<PersonalRecord>("records", { record: { spaceId, kind: draft.kind, semanticKey: draft.semanticKey.trim(), text: draft.text,
      purposes: [...new Set(draft.purposes.split(/[,，]/).map(value => value.trim()).filter(Boolean))],
      validUntil: draft.validUntil ? new Date(draft.validUntil).getTime() : null, caseId: draft.caseId.trim() || null,
      source: { namespace: "owner-console", eventId: draftEvent.current, revision: 1, actor: "owner", derivedFrom: [] } },
      ...(editing ? { edit: { id: editing.id, revision: editing.revision } } : {}) });
    if (epoch !== generation.current) return;
    draftEvent.current = crypto.randomUUID();
    setDraft(emptyDraft()); setEditing(null); await load(epoch, spaceId, query);
    if (epoch === generation.current) setMessage(result.state === "conflicted" ? t("owner.personal.conflict") : t("owner.personal.saved"));
  }
  async function recordAction(epoch: number, record: PersonalRecord, action: "delete" | "confirm") {
    await post("record-actions", { action, spaceId: record.spaceId, id: record.id, revision: record.revision });
    if (epoch !== generation.current) return;
    setDeleting(null); setEditing(null); setDraft(emptyDraft()); await load(epoch, spaceId, query);
    if (epoch === generation.current) setMessage(action === "delete" ? t("owner.personal.deleted") : t("owner.personal.confirmed"));
  }
  async function download(epoch: number) {
    const data = await client.request(api + "export?" + new URLSearchParams({ spaceId }));
    if (epoch !== generation.current) return;
    exportUrl.current = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a"); anchor.href = exportUrl.current; anchor.download = "anyvia-personal-export.json";
    document.body.append(anchor); anchor.click(); anchor.remove();
    window.setTimeout(revokeExport, 1000); setExportConsent(false); setMessage(t("owner.personal.exported"));
  }
  const unlocked = vault?.state === "unlocked";
  if (unlocked && spaceId && historyRecord) return <PersonalHistory client={client} spaceId={spaceId} recordId={historyRecord} onClose={() => setHistoryRecord(null)} />;
  return <section className="personal-page" aria-labelledby="personal-title">
    <header className="personal-heading"><div><p className="personal-eyebrow">ANYVIA · PERSONAL</p><h1 id="personal-title">{t("owner.personal.title")}</h1></div>
      <div className="personal-actions"><button className="btn" disabled={busy} onClick={() => void run(epoch => load(epoch, spaceId, query))}>{t("owner.personal.refresh")}</button>
        {vault?.initialized ? <button className="btn" onClick={lock}>{t("owner.personal.lock")}</button> : null}</div></header>
    <p className="personal-notice">{t("owner.personal.boundary")}</p>
    <details><summary>当前资料节点</summary><p>连接地址：{client.base}</p><p>节点标识：{vault?.nodeId ?? "尚未创建资料库"}</p><p>资料保存在这个网关节点；此处不代表已启用跨设备同步或异地备份。</p></details>
    <p>未保存内容仅在当前页面内存中。切到后台、锁定或离开页面会清除，请先保存；保存结果不确定时可保留原内容重试。</p>
    <p role="status" aria-live="polite">{busy ? t("owner.personal.loading") : message}</p>
    {!vault ? <p>{t("owner.personal.unavailable")}</p> : !unlocked ? <section className="personal-card"><h2>{vault.initialized ? t("owner.personal.unlock") : t("owner.personal.initialize")}</h2>
      <p>{t("owner.personal.recovery")}</p><form onSubmit={event => { event.preventDefault(); const secret = passphrase; const action = vault.initialized ? "unlock" : "initialize"; setPassphrase(""); setConfirmation(""); void run(async epoch => { const result = await post<PersonalVaultStatus>("vault", { action, passphrase: secret }); if (epoch !== generation.current) return; setVault(result); await load(epoch); }); }}>
        <fieldset disabled={busy}><label htmlFor="personal-passphrase">{t("owner.personal.passphrase")}</label><input id="personal-passphrase" type="password" minLength={12} maxLength={1024} required autoComplete="off" value={passphrase} onChange={event => setPassphrase(event.target.value)} />
          {!vault.initialized ? <><label htmlFor="personal-confirmation">{t("owner.personal.repeat")}</label><input id="personal-confirmation" type="password" minLength={12} required autoComplete="off" value={confirmation} onChange={event => setConfirmation(event.target.value)} /></> : null}
          <button className="btn primary" disabled={!passphrase || (!vault.initialized && confirmation !== passphrase)}>{vault.initialized ? t("owner.personal.unlock") : t("owner.personal.initialize")}</button></fieldset></form></section>
      : <>
        {vault.restoreQuarantined ? <p role="alert">{t("owner.personal.quarantined")}</p> : null}
        <section className="personal-card"><h2>{t("owner.personal.space")}</h2><label htmlFor="personal-space">{t("owner.personal.currentSpace")}</label><select id="personal-space" value={spaceId} disabled={busy} onChange={event => selectSpace(event.target.value)}>{spaces.map(space => <option key={space.id} value={space.id}>{space.name}</option>)}</select>
          <details><summary>{t("owner.personal.newSpace")}</summary><form onSubmit={event => { event.preventDefault(); void run(async epoch => { const result = await post<PersonalSpace>("spaces", { name: spaceName }); if (epoch !== generation.current) return; clearSensitive(); await load(epoch, result.id); }); }}><label htmlFor="personal-space-name">{t("owner.personal.spaceName")}</label><input id="personal-space-name" required maxLength={100} value={spaceName} onChange={event => setSpaceName(event.target.value)} /><button className="btn" disabled={busy}>{t("owner.personal.createSpace")}</button></form></details></section>
        {spaceId ? <PersonalImportPanel key={`${spaceId}:${vault.vaultGeneration}`} client={client} spaceId={spaceId} onCommitted={() => void run(epoch => load(epoch, spaceId, query))} /> : <p>正在读取个人空间…</p>}
        <div className="personal-columns"><section className="personal-card"><h2>{editing ? t("owner.personal.edit") : t("owner.personal.newRecord")}</h2>
          <form onSubmit={event => { event.preventDefault(); void run(save); }}><fieldset disabled={busy || !spaceId}>
            <label htmlFor="personal-kind">{t("owner.personal.kind")}</label><select id="personal-kind" value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value as PersonalRecordKind })}>{kinds.map(kind => <option key={kind} value={kind}>{kindLabels[kind]}</option>)}</select>
            <label htmlFor="personal-key">{t("owner.personal.key")}</label><input id="personal-key" required maxLength={200} value={draft.semanticKey} onChange={event => setDraft({ ...draft, semanticKey: event.target.value })} />
            <label htmlFor="personal-text">{t("owner.personal.text")}</label><textarea id="personal-text" required rows={5} value={draft.text} onChange={event => setDraft({ ...draft, text: event.target.value })} />
            <label htmlFor="personal-purposes">{t("owner.personal.purposes")}</label><input id="personal-purposes" required value={draft.purposes} onChange={event => setDraft({ ...draft, purposes: event.target.value })} />
            <label htmlFor="personal-expiry">{t("owner.personal.expiry")}</label><input id="personal-expiry" type="datetime-local" required={draft.kind === "context"} value={draft.validUntil} onChange={event => setDraft({ ...draft, validUntil: event.target.value })} />
            <label htmlFor="personal-case">{t("owner.personal.case")}</label><input id="personal-case" maxLength={200} required={draft.kind === "case_requirement"} value={draft.caseId} onChange={event => setDraft({ ...draft, caseId: event.target.value })} />
            <p>{t("owner.personal.ownerSource")}</p><div className="personal-actions"><button className="btn primary">{t("owner.personal.save")}</button>{editing ? <button className="btn" type="button" onClick={() => { setEditing(null); setDraft(emptyDraft()); }}>{t("owner.personal.cancelEdit")}</button> : null}</div>
          </fieldset></form></section>
          <section className="personal-card"><h2>{t("owner.personal.records")}</h2><form className="personal-search" onSubmit={event => { event.preventDefault(); void run(epoch => load(epoch, spaceId, query)); }}><label htmlFor="personal-query">{t("owner.personal.search")}</label><input id="personal-query" maxLength={200} value={query} onChange={event => setQuery(event.target.value)} /><button className="btn" disabled={busy}>{t("owner.personal.searchButton")}</button></form>
            {!records.length ? <p>{t("owner.personal.empty")}</p> : <ul className="personal-records">{records.map(record => <li key={`${record.id}:${record.revision}`}><article><h3>{record.semanticKey}</h3><p className="personal-badge">{kindLabels[record.kind]} · {stateLabels[record.state]}{record.validUntil !== null && record.validUntil <= Date.now() ? " · 已过期" : ""}</p><p className="personal-body">{record.text}</p><p>{t("owner.personal.allowedFor")} {record.purposes.join("、")}</p><details><summary>{t("owner.personal.provenance")}</summary><dl><dt>来源</dt><dd>{actorLabels[record.source.actor]} · {record.source.namespace} / {record.source.eventId}</dd><dt>版本</dt><dd>{record.revision}</dd><dt>事项范围</dt><dd>{record.caseId ?? "当前空间"}</dd><dt>有效期</dt><dd>{record.validUntil === null ? "未设置" : new Date(record.validUntil).toLocaleString()}</dd><dt>派生来源</dt><dd>{record.source.derivedFrom.join("、") || "无"}</dd></dl></details>
              {record.state === "conflicted" ? <p>{t("owner.personal.conflict")}</p> : null}
              <div className="personal-actions"><button className="btn" disabled={busy} onClick={() => edit(record)}>{t("owner.personal.edit")}</button><button className="btn" disabled={busy} onClick={() => { setDraft(emptyDraft()); setEditing(null); setDeleting(null); setPreview(null); setExportConsent(false); revokeExport(); setHistoryRecord(record.id); }}>版本历史</button>{record.state !== "confirmed" ? <button className="btn" disabled={busy} onClick={() => void run(epoch => recordAction(epoch, record, "confirm"))}>{t("owner.personal.confirm")}</button> : null}<button className="btn" disabled={busy} onClick={() => setDeleting(record)}>{t("owner.personal.delete")}</button></div>
              {deleting?.id === record.id ? <div role="group" aria-label={t("owner.personal.deleteConfirm")}><p>{t("owner.personal.deleteNotice")}</p><button className="btn" disabled={busy} onClick={() => void run(epoch => recordAction(epoch, record, "delete"))}>{t("owner.personal.deleteConfirm")}</button><button className="btn" disabled={busy} onClick={() => setDeleting(null)}>{t("owner.personal.cancel")}</button></div> : null}
            </article></li>)}</ul>}</section></div>
        <section className="personal-card"><h2>{t("owner.personal.preview")}</h2><p>{t("owner.personal.previewNotice")}</p><form onSubmit={event => { event.preventDefault(); void run(async epoch => { const data = await client.request<{ records: PersonalRecord[]; disclosure: false }>(api + "context-preview?" + new URLSearchParams({ spaceId, purpose, ...(previewCase ? { caseId: previewCase } : {}) })); if (epoch === generation.current) setPreview(data.records); }); }}><label htmlFor="personal-purpose">{t("owner.personal.previewPurpose")}</label><input id="personal-purpose" required maxLength={100} value={purpose} onChange={event => setPurpose(event.target.value)} /><label htmlFor="personal-preview-case">{t("owner.personal.previewCase")}</label><input id="personal-preview-case" maxLength={200} value={previewCase} onChange={event => setPreviewCase(event.target.value)} /><button className="btn" disabled={busy || !spaceId}>{t("owner.personal.previewButton")}</button></form>
          {preview !== null ? <div data-testid="personal-preview">{preview.length ? preview.map(record => <p key={record.id}>{record.semanticKey}：{record.text}</p>) : <p>{t("owner.personal.noContext")}</p>}</div> : null}</section>
        <section className="personal-card"><h2>{t("owner.personal.export")}</h2><p>{t("owner.personal.exportNotice")}</p><label><input type="checkbox" checked={exportConsent} onChange={event => setExportConsent(event.target.checked)} />{t("owner.personal.exportConsent")}</label><button className="btn" disabled={busy || !spaceId || !exportConsent} onClick={() => void run(download)}>{t("owner.personal.exportButton")}</button></section>
      </>}
  </section>;
}
