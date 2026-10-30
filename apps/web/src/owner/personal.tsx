import {usePersonalWorkspace} from "./personal-workspace.js";
import {PersonalKeyRotation} from "./personal-key-rotation.js";
import {PersonalDataOwner} from "./personal-data-owner.js";
import { PersonalRecordDrafts, type PersonalEditorDraft } from "./personal-record-drafts.js";
import type { DraftTarget } from "../shared/encrypted-drafts.js";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PersonalRecord, PersonalRecordKind, PersonalRecordSearchResult, PersonalRecordSearchSnapshot, PersonalSpace, PersonalVaultStatus, PersonalRecordHistory, PersonalRecordVersion, PersonalWriteBoundary } from "@anyvia/contracts/types";
import type { OwnerClient } from "./client.js";
import { t } from "../shared/i18n.js";
import { PersonalImportPanel } from "./personal-import.js";
import { PersonalHistory } from "./personal-history.js";
import { PersonalAttachments } from "./personal-attachments.js";
import { PersonalLocalUnlock } from "./personal-local-unlock.js";
import { PersonalExportPanel } from "./personal-export.js";
import "./personal.css";

const api = "/v3/owner/personal/";
const kinds: PersonalRecordKind[] = ["fact", "preference", "direction", "observation", "context", "case_requirement"];
const kindLabels = { fact: "事实", preference: "明确偏好", direction: "长期方向", observation: "行为观察", context: "短期情境", case_requirement: "事项要求" };
const stateLabels = { confirmed: "已确认", candidate: "候选，尚未用于上下文", conflicted: "存在冲突，尚未用于上下文", deleted: "已删除" };
const actorLabels = { owner: "本人", external_agent: "外部来源（含导入文件）", representative: "代表", model: "模型" };
const emptyDraft = () => ({ kind: "fact" as PersonalRecordKind, semanticKey: "", text: "", purposes: "", validUntil: "", caseId: "" });
type Draft = ReturnType<typeof emptyDraft>;

export function Personal({client,initialRecordId=""}:{client:OwnerClient;initialRecordId?:string}){
 const workspace=usePersonalWorkspace();
 const lastSpace=useRef("");
 if(workspace?.spaceId)lastSpace.current=workspace.spaceId;
 if(!workspace)return <PersonalBody client={client}/>;
 // Resolve the initial shared space before mounting editable forms. Otherwise
 // the first space selection changes their key and discards freshly chosen files.
 if(!workspace.status||(workspace.status.state==="unlocked"&&workspace.loading&&!workspace.spaceId&&!lastSpace.current))return <section><h1>我的资料</h1><p>正在读取资料库状态…</p><button type="button" onClick={()=>void workspace.refresh()}>重新读取</button></section>;
 const select=(id:string)=>{if(id===workspace.spaceId)return;if(workspace.spaces.some(space=>space.id===id))workspace.selectSpace(id);else void workspace.refresh(id);};
 return <PersonalBody key={JSON.stringify([workspace.status.nodeId,workspace.status.ownerId,workspace.spaceId||lastSpace.current,initialRecordId])} client={client} initialSpaceId={workspace.spaceId} initialRecordId={initialRecordId} onSpaceSelected={select}/>;
}
function PersonalBody({client,initialSpaceId="",initialRecordId="",onSpaceSelected}:{client:OwnerClient;initialSpaceId?:string;initialRecordId?:string;onSpaceSelected?:(id:string)=>void}) {
  const [dataOwner,setDataOwner]=useState(false);
  const [draftBusy,setDraftBusy]=useState(false);
  const [restoredTarget,setRestoredTarget]=useState<Extract<DraftTarget,{kind:"none"|"record"}>|null>(null);
  const [recoveryReview,setRecoveryReview]=useState<{message:string;current:PersonalRecord|null}|null>(null);
  const [vault, setVault] = useState<PersonalVaultStatus | null>(null);
  const [spaces, setSpaces] = useState<PersonalSpace[]>([]), [spaceId, setSpaceId] = useState("");
  const [records, setRecords] = useState<PersonalRecord[]>([]), [preview, setPreview] = useState<PersonalRecord[] | null>(null);
  const [passphrase, setPassphrase] = useState(""), [confirmation, setConfirmation] = useState("");
  const [spaceName, setSpaceName] = useState(""), [query, setQuery] = useState("");
  const [purpose, setPurpose] = useState(""), [previewCase, setPreviewCase] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft), [editing, setEditing] = useState<PersonalRecord | null>(null);
  const [deleting, setDeleting] = useState<PersonalRecord | null>(null);
  const [historyRecord, setHistoryRecord] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<PersonalRecordSearchResult | null>(null), [pollPaused, setPollPaused] = useState(false);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const draftEvent = useRef(crypto.randomUUID());
  const observedVault = useRef<PersonalVaultStatus | null>(null);
  const generation = useRef(0), activeSpace = useRef(""), operationActive = useRef(false);
  const statusRequest = useRef<AbortController | null>(null);
  const [searching, setSearching] = useState(false);
  const searchRequest = useRef<AbortController | null>(null), searchTimer = useRef<number | null>(null), searchTimeout = useRef<number | null>(null);
  const searchAttempts = useRef(0), appliedQuery = useRef(""), searchSnapshot = useRef<PersonalRecordSearchSnapshot | null>(null);
  const post = <T,>(path: string, body: unknown) => client.request<T>(api + path, { method: "POST", body: JSON.stringify(body) });

  function cancelSearch() {
    searchRequest.current?.abort(); searchRequest.current = null;
    if (searchTimer.current !== null) window.clearTimeout(searchTimer.current);
    if (searchTimeout.current !== null) window.clearTimeout(searchTimeout.current);
    searchTimer.current = null; searchTimeout.current = null;
  }
  function clearSearch() { cancelSearch(); setSearchResult(null); searchSnapshot.current = null; appliedQuery.current = ""; searchAttempts.current = 0; setPollPaused(false); setRecords([]); }
  function clearSensitive() {
    statusRequest.current?.abort(); statusRequest.current = null; setSearching(false);
    setDataOwner(false);
    setDraftBusy(false);setRestoredTarget(null);setRecoveryReview(null);
    clearSearch();
    setRecords([]); setPreview(null); setSpaces([]); setSpaceId(""); activeSpace.current = "";
    setPassphrase(""); setConfirmation(""); setSpaceName(""); setQuery(""); setPurpose(""); setPreviewCase("");
    draftEvent.current = crypto.randomUUID();
    setDraft(emptyDraft()); setEditing(null); setDeleting(null);
    setHistoryRecord(null);
  }
  function receiveStatus(status: PersonalVaultStatus): boolean {
    const previous = observedVault.current;
    const changed = !!previous && (previous.nodeId !== status.nodeId || previous.ownerId !== status.ownerId || previous.vaultGeneration !== status.vaultGeneration ||
      previous.authorityEpoch !== status.authorityEpoch || previous.restrictionSequence !== status.restrictionSequence);
    // A repeated locked observation must not erase the recovery phrase the
    // owner is entering. Clear on identity/authority changes or entry into a
    // non-unlocked state, and remember successful local transitions as well.
    if (changed || (!!previous && previous.state !== status.state && status.state !== "unlocked")) clearSensitive();
    observedVault.current = status;
    setVault(status);
    return changed;
  }
  function acceptSearch(epoch: number, selected: string, search: string, result: PersonalRecordSearchResult, append: boolean) {
    if (epoch !== generation.current || activeSpace.current !== selected) return;
    if (result.spaceId !== selected) throw new Error("搜索返回的空间不一致，请刷新资料。");
    appliedQuery.current = search;
    if (result.state === "ready") {
      const status = observedVault.current;
      if (!status || result.snapshot.nodeId !== status.nodeId || result.snapshot.vaultGeneration !== status.vaultGeneration || result.snapshot.restrictionSequence !== status.restrictionSequence ||
        (append && (!searchSnapshot.current || (Object.keys(result.snapshot) as Array<keyof PersonalRecordSearchSnapshot>).some(key => searchSnapshot.current![key] !== result.snapshot[key])))) {
        clearSearch(); throw new Error("搜索快照已失效，请刷新资料后重新搜索。");
      }
      searchSnapshot.current = result.snapshot; setSearchResult(result); setPollPaused(false);
      setRecords(previous => append ? [...previous, ...result.records] : result.records);
      return;
    }
    setRecords([]); searchSnapshot.current = null; setSearchResult(result);
    if (result.reason === "building" && searchAttempts.current < 30) {
      searchAttempts.current++;
      searchTimer.current = window.setTimeout(() => {
        searchTimer.current = null;
        if (epoch !== generation.current || activeSpace.current !== selected || document.hidden) return;
        void run(next => searchPage(next, selected, search));
      }, Math.min(2500, 100 * 2 ** Math.min(searchAttempts.current - 1, 5)));
    } else if (result.reason === "building") setPollPaused(true);
  }
  async function searchPage(epoch: number, selected: string, search: string, cursor?: string) {
    const controller = new AbortController(); searchRequest.current = controller;
    const timeout = window.setTimeout(() => controller.abort(new Error("搜索响应超时，请刷新资料。")), 15000); searchTimeout.current = timeout;
    try {
      const result = await client.request<PersonalRecordSearchResult>(api + "record-search?" + new URLSearchParams({ spaceId: selected, query: search, limit: "20", includeInactive: "true", ...(cursor ? { cursor } : {}) }), { signal: controller.signal });
      acceptSearch(epoch, selected, search, result, !!cursor);
    } catch (error) {
      if (epoch !== generation.current) return;
      setRecords([]); setSearchResult(null); searchSnapshot.current = null;
      if (cursor) throw new Error(`分页读取已失效或未完成，请刷新资料重新搜索。${error instanceof Error ? error.message : ""}`, { cause: error });
      throw error;
    } finally {
      window.clearTimeout(timeout); if (searchTimeout.current === timeout) searchTimeout.current = null;
      if (searchRequest.current === controller) searchRequest.current = null;
    }
  }
  async function load(epoch: number, selected = activeSpace.current||initialSpaceId, search = "") {
    clearSearch();
    const status = await client.request<PersonalVaultStatus>(api + "vault");
    if (epoch !== generation.current) return;
    if (receiveStatus(status)) search = "";
    if (status.state !== "unlocked") return;
    const result = await client.request<{ spaces: PersonalSpace[] }>(api + "spaces");
    if (epoch !== generation.current) return;
    const next = result.spaces.some(space => space.id === selected) ? selected : result.spaces[0]?.id ?? "";
    setSpaces(result.spaces); setSpaceId(next); activeSpace.current = next;if(next)onSpaceSelected?.(next);
    if (next) await searchPage(epoch, next, search);
  }
  async function search(epoch: number) {
    const selected = activeSpace.current, needle = query;
    setSearching(true); searchAttempts.current = 0; setPollPaused(false);
    try {
      const status = await client.request<PersonalVaultStatus>(api + "vault");
      if (epoch !== generation.current) return;
      const changed = receiveStatus(status);
      if (status.state !== "unlocked") return;
      if (changed || !selected || activeSpace.current !== selected) { await load(epoch, selected); return; }
      // Retain only the displayed, same-scope result while replacing this query.
      // Snapshot and authorization checks in acceptSearch still apply to the response.
      await searchPage(epoch, selected, needle);
    } finally { if (epoch === generation.current) setSearching(false); }
  }
  async function run(action: (epoch: number) => Promise<void>) {
    statusRequest.current?.abort(); statusRequest.current = null;
    const epoch = ++generation.current; cancelSearch(); operationActive.current = true; setBusy(true); setMessage(""); setPreview(null);
    try { await action(epoch); }
    catch (error) {
      if (epoch !== generation.current) return;
      clearSearch(); setPreview(null); setMessage(error instanceof Error ? error.message : t("owner.personal.failed"));
      // Never keep stale plaintext after a rejected response (including remote lock).
      try {
        const status = await client.request<PersonalVaultStatus>(api + "vault");
        if (epoch === generation.current) {
          const selected = activeSpace.current;
          const changed = receiveStatus(status);
          // A new authority snapshot clears the old space and all sensitive
          // selections. Rebuild the projection instead of leaving an unlocked
          // page permanently waiting for a space that no later poll will reload.
          if (status.state === "unlocked" && (changed || !activeSpace.current)) await load(epoch, selected);
        }
      } catch { if (epoch === generation.current) { clearSensitive(); setVault(null); } }
    } finally { if (epoch === generation.current) { operationActive.current = false; setBusy(false); } }
  }
  useEffect(() => {
    void run(async epoch => {await load(epoch);if(epoch===generation.current&&initialRecordId)setHistoryRecord(initialRecordId);});
    const stop = client.onInvalidated(() => { generation.current++; operationActive.current = false; clearSensitive(); setVault(null); setBusy(false); });
    const visibility = () => {
      if (document.hidden) { generation.current++; operationActive.current = false; clearSensitive(); setVault(null); setBusy(false); }
      else void run(epoch => load(epoch));
    };
    document.addEventListener("visibilitychange", visibility);
    // Remote lock detection; this interval never unlocks or submits business actions.
    const timer = window.setInterval(() => {
      if (document.hidden || operationActive.current || statusRequest.current) return;
      const epoch = generation.current, controller = new AbortController(); statusRequest.current = controller;
      const current = () => epoch === generation.current && !controller.signal.aborted;
      void client.request<PersonalVaultStatus>(api + "vault", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) }).then(status => {
        if (!current()) return;
        const selected = activeSpace.current;
        const changed = receiveStatus(status);
        if (status.state !== "unlocked") { generation.current++; setBusy(false); }
        else if (changed || !activeSpace.current) {
          void run(next => load(next, selected));
        }
      }).catch(() => { if (current()) { generation.current++; clearSensitive(); setVault(null); setBusy(false); } })
        .finally(() => { if (statusRequest.current === controller) statusRequest.current = null; });
    }, 8000);
    return () => { generation.current++; statusRequest.current?.abort(); statusRequest.current = null; cancelSearch(); stop(); window.clearInterval(timer); document.removeEventListener("visibilitychange", visibility); };
  }, [client]);

  function lock() {
    generation.current++; clearSensitive(); setVault(current => current ? { ...current, state: "locking" } : current);
    void run(async epoch => {
      const result = await post<PersonalVaultStatus>("vault", { action: "lock" });
      if (epoch === generation.current) { receiveStatus(result); setMessage(t("owner.personal.locked")); }
    });
  }
  function selectSpace(id: string) {
    generation.current++; clearSensitive(); activeSpace.current = id;onSpaceSelected?.(id);
    void run(epoch => load(epoch, id));
  }
  function edit(record: PersonalRecord) {
    setRestoredTarget(null);setRecoveryReview(null);
    draftEvent.current = crypto.randomUUID();
    setEditing(record); setDeleting(null);
    setDraft({ kind: record.kind, semanticKey: record.semanticKey, text: record.text, purposes: record.purposes.join(", "),
      validUntil: record.validUntil === null ? "" : new Date(record.validUntil - new Date(record.validUntil).getTimezoneOffset() * 60000).toISOString().slice(0, 16), caseId: record.caseId ?? "" });
  }
  function captureRecordBoundary(selected: string): PersonalWriteBoundary {
    const rendered = vault, observed = observedVault.current;
    if (!rendered || !observed || rendered.state !== "unlocked" || observed.state !== "unlocked" || !rendered.nodeId ||
      selected !== spaceId || selected !== activeSpace.current || rendered.nodeId !== observed.nodeId || rendered.ownerId !== observed.ownerId ||
      rendered.authorityEpoch !== observed.authorityEpoch || rendered.vaultGeneration !== observed.vaultGeneration ||
      rendered.restrictionSequence !== observed.restrictionSequence) throw new Error("资料范围或权限已变化，请刷新后重新核对。");
    return { nodeId: rendered.nodeId, authorityEpoch: rendered.authorityEpoch, vaultGeneration: rendered.vaultGeneration, restrictionSequence: rendered.restrictionSequence };
  }
  async function save(epoch: number) {
    if(draftBusy||recoveryReview)throw new Error("恢复草稿仍需核对，尚未提交资料。");
    const expected = captureRecordBoundary(spaceId);
    const result = await post<PersonalRecord>("records", { expected, record: { spaceId, kind: draft.kind, semanticKey: draft.semanticKey.trim(), text: draft.text,
      purposes: [...new Set(draft.purposes.split(/[,，]/).map(value => value.trim()).filter(Boolean))],
      validUntil: draft.validUntil ? new Date(draft.validUntil).getTime() : null, caseId: draft.caseId.trim() || null,
      source: { namespace: "owner-console", eventId: draftEvent.current, revision: 1, actor: "owner", derivedFrom: [] } },
      ...(editing ? { edit: { id: editing.id, revision: editing.revision } } : {}) });
    if (epoch !== generation.current) return;
    draftEvent.current = crypto.randomUUID();
    setRestoredTarget(null);setRecoveryReview(null);setDraft(emptyDraft()); setEditing(null); await load(epoch, spaceId, query);
    if (epoch === generation.current) setMessage(result.state === "conflicted" ? t("owner.personal.conflict") : t("owner.personal.saved"));
  }
  async function recordAction(epoch: number, record: PersonalRecord, action: "delete" | "confirm") {
    const expected = captureRecordBoundary(record.spaceId);
    await post("record-actions", { expected, action, spaceId: record.spaceId, id: record.id, revision: record.revision });
    if (epoch !== generation.current) return;
    setRestoredTarget(null);setRecoveryReview(null);setDeleting(null); setEditing(null); setDraft(emptyDraft()); await load(epoch, spaceId, query);
    if (epoch === generation.current) setMessage(action === "delete" ? t("owner.personal.deleted") : t("owner.personal.confirmed"));
  }
  const draftTarget=useMemo<Extract<DraftTarget,{kind:"none"|"record"}>>(()=>restoredTarget??(editing?{kind:"record",recordId:editing.id,recordRevision:editing.revision}:{kind:"none"}),[restoredTarget,editing?.id,editing?.revision]);
  async function restoreLocalDraft(value:PersonalEditorDraft,target:Extract<DraftTarget,{kind:"none"|"record"}>,signal:AbortSignal):Promise<boolean>{
    const epoch=generation.current,selectedSpace=spaceId,expected=observedVault.current;
    if(!expected?.nodeId||!expected.ownerId||expected.state!=="unlocked")return false;
    const identity=(status:PersonalVaultStatus)=>JSON.stringify([status.nodeId,status.ownerId,status.vaultGeneration,status.authorityEpoch,status.restrictionSequence,status.state,status.restoreQuarantined]);
    const valid=()=>!signal.aborted&&epoch===generation.current&&selectedSpace===activeSpace.current&&!document.hidden;
    const before=await client.request<PersonalVaultStatus>(api+"vault",{signal});if(!valid())return false;
    if(identity(before)!==identity(expected)){clearSensitive();throw new Error("资料库保护状态已变化，没有恢复明文。");}
    let current:PersonalRecord|null=null,review:string|null=expected.restoreQuarantined?"此节点处于恢复隔离；草稿只供本地核对。":null;
    if(target.kind==="record"){
      try{
        const query=new URLSearchParams({spaceId:selectedSpace,id:target.recordId,limit:"1"});
        const history=await client.request<PersonalRecordHistory>(api+"record-history?"+query,{signal});if(!valid())return false;
        const version=await client.request<PersonalRecordVersion>(api+"record-version?"+new URLSearchParams({spaceId:selectedSpace,id:target.recordId,revision:String(history.currentRevision)}),{signal});if(!valid())return false;
        const latest=await client.request<PersonalRecordHistory>(api+"record-history?"+query,{signal});if(!valid())return false;
        if(latest.currentRevision!==history.currentRevision||version.record.revision!==history.currentRevision||version.record.id!==target.recordId||version.record.spaceId!==selectedSpace)throw new Error("资料在核对期间变化。");
        current=version.record;if(current.revision!==target.recordRevision)review="原资料已被修改。下面保留当前资料与恢复内容，尚未选择覆盖版本。";
      }catch(error){if(!valid())return false;review=error instanceof Error?`原资料目前无法核实（可能已删除或离线）：${error.message}`:"原资料目前无法核实。";current=null;}
    }
    const after=await client.request<PersonalVaultStatus>(api+"vault",{signal});if(!valid())return false;
    if(identity(after)!==identity(expected)){clearSensitive();throw new Error("核对期间身份或锁态变化，没有恢复明文。");}
    setDraft({...value});setRestoredTarget(target);setEditing(!review&&target.kind==="record"?current:null);
    setRecoveryReview(review?{message:review,current}:null);draftEvent.current=crypto.randomUUID();
    setMessage("已恢复本机草稿到编辑器；没有发送或保存为正式资料。");return true;
  }
  const unlocked = vault?.state === "unlocked";
  if(dataOwner&&unlocked&&spaceId&&vault)return <PersonalDataOwner key={[vault.nodeId,spaceId].join(":")} client={client} spaceId={spaceId} status={vault} onBack={()=>setDataOwner(false)} invalidate={()=>{setDataOwner(false);if(!document.hidden)void run(async epoch=>{await load(epoch);if(epoch===generation.current)setMessage("权限已变化，旧授权页面已清除；请重新进入核对，不会恢复旧选择。");});}}/>;
  if (unlocked && spaceId && historyRecord) return <PersonalHistory client={client} spaceId={spaceId} recordId={historyRecord} onClose={() => setHistoryRecord(null)} />;
  return <section className="personal-page" aria-labelledby="personal-title">
    <header className="personal-heading"><div><p className="personal-eyebrow">ANYVIA · PERSONAL</p><h1 id="personal-title">{t("owner.personal.title")}</h1></div>
      <div className="personal-actions"><button className="btn" disabled={busy} onClick={() => void run(epoch => load(epoch, spaceId, query))}>{t("owner.personal.refresh")}</button>
        {vault?.initialized ? <button className="btn" onClick={lock}>{t("owner.personal.lock")}</button> : null}</div></header>
    {unlocked&&spaceId&&<button className="btn" disabled={busy||draftBusy} onClick={()=>setDataOwner(true)}>管理资料读取与披露授权</button>}
    <p className="personal-notice">{t("owner.personal.boundary")}</p>
    <details><summary>当前资料节点</summary><p>连接地址：{client.base}</p><p>节点标识：{vault?.nodeId ?? "尚未创建资料库"}</p><p>资料保存在这个网关节点；此处不代表已启用跨设备同步或异地备份。</p></details>
    <p>默认草稿仅在页面内存。可明确启用本浏览器加密草稿并等待保存完成；后台、锁定或离开页面会清除明文。正式资料保存仍需另行点击。</p>
    <p role="status" aria-live="polite">{busy ? t("owner.personal.loading") : message}</p>
    {!vault ? <p>{t("owner.personal.unavailable")}</p> : !unlocked ? <section className="personal-card"><h2>{vault.initialized ? t("owner.personal.unlock") : t("owner.personal.initialize")}</h2>
      <p>{t("owner.personal.recovery")}</p><form onSubmit={event => { event.preventDefault(); const secret = passphrase; const action = vault.initialized ? "unlock" : "initialize"; setPassphrase(""); setConfirmation(""); void run(async epoch => { const result = await post<PersonalVaultStatus>("vault", { action, passphrase: secret }); if (epoch !== generation.current) return; receiveStatus(result); await load(epoch); }); }}>
        <fieldset disabled={busy}><label htmlFor="personal-passphrase">{t("owner.personal.passphrase")}</label><input id="personal-passphrase" type="password" minLength={12} maxLength={1024} required autoComplete="off" value={passphrase} onChange={event => setPassphrase(event.target.value)} />
          {!vault.initialized ? <><label htmlFor="personal-confirmation">{t("owner.personal.repeat")}</label><input id="personal-confirmation" type="password" minLength={12} required autoComplete="off" value={confirmation} onChange={event => setConfirmation(event.target.value)} /></> : null}
          <button className="btn primary" disabled={!passphrase || (!vault.initialized && confirmation !== passphrase)}>{vault.initialized ? t("owner.personal.unlock") : t("owner.personal.initialize")}</button></fieldset></form></section>
      : <>
        {vault.restoreQuarantined ? <section className="personal-card" aria-label="接管恢复资料"><p role="alert">{t("owner.personal.quarantined")}</p><p>核对资料后，可在此节点开始使用。旧连接、执行授权和待发任务仍保持隔离；首次设置将重新开始。备份不能证明原节点在备份之后的删除或撤权情况。</p><form onSubmit={event=>{event.preventDefault();const secret=passphrase;setPassphrase("");const expected={nodeId:vault.nodeId!,authorityEpoch:vault.authorityEpoch,vaultGeneration:vault.vaultGeneration,restrictionSequence:vault.restrictionSequence};void run(async epoch=>{const result=await post<PersonalVaultStatus>("vault",{action:"accept-restore",passphrase:secret,expected});if(epoch!==generation.current)return;receiveStatus(result);await load(epoch);});}}><label htmlFor="restore-source-phrase">再次验证资料库口令（与备份文件口令不同）</label><input id="restore-source-phrase" type="password" autoComplete="off" required minLength={12} maxLength={1024} value={passphrase} onChange={event=>setPassphrase(event.target.value)}/><button className="btn" disabled={busy||passphrase.length<12}>验证并在此节点开始使用</button></form></section> : null}
        <section className="personal-card"><h2>{t("owner.personal.space")}</h2><label htmlFor="personal-space">{t("owner.personal.currentSpace")}</label><select id="personal-space" value={spaceId} disabled={busy} onChange={event => selectSpace(event.target.value)}>{spaces.map(space => <option key={space.id} value={space.id}>{space.name}</option>)}</select>
          <details><summary>{t("owner.personal.newSpace")}</summary><form onSubmit={event => { event.preventDefault(); void run(async epoch => { const result = await post<PersonalSpace>("spaces", { name: spaceName, expected: captureRecordBoundary(spaceId) }); if (epoch !== generation.current) return; clearSensitive(); await load(epoch, result.id); }); }}><label htmlFor="personal-space-name">{t("owner.personal.spaceName")}</label><input id="personal-space-name" required maxLength={100} value={spaceName} onChange={event => setSpaceName(event.target.value)} /><button className="btn" disabled={busy}>{t("owner.personal.createSpace")}</button></form></details></section>
        {spaceId ? <PersonalAttachments key={`attachments:${spaceId}:${vault.nodeId}:${vault.authorityEpoch}:${vault.vaultGeneration}:${vault.restrictionSequence}`} client={client} spaceId={spaceId} boundary={{ nodeId: vault.nodeId!, authorityEpoch: vault.authorityEpoch, vaultGeneration: vault.vaultGeneration, restrictionSequence: vault.restrictionSequence }} /> : null}
        {spaceId ? <PersonalImportPanel key={`${spaceId}:${vault.vaultGeneration}`} client={client} spaceId={spaceId} onCommitted={() => void run(epoch => load(epoch, spaceId, query))} /> : <p>正在读取个人空间…</p>}
        <div className="personal-columns"><section className="personal-card"><h2>{editing ? t("owner.personal.edit") : t("owner.personal.newRecord")}</h2>
          {vault.nodeId&&vault.ownerId&&spaceId?<PersonalRecordDrafts key={JSON.stringify([vault.nodeId,vault.ownerId,vault.vaultGeneration,vault.authorityEpoch,vault.restrictionSequence,vault.restoreQuarantined,spaceId])} scope={{nodeId:vault.nodeId,ownerId:vault.ownerId}} spaceId={spaceId} value={draft} target={draftTarget} onBusy={setDraftBusy} onRestore={restoreLocalDraft} onClear={()=>{setDraft(emptyDraft());setEditing(null);setRestoredTarget(null);setRecoveryReview(null);draftEvent.current=crypto.randomUUID();}}/>:null}
          {recoveryReview&&<section aria-label="恢复资料待核对"><p role="alert">{recoveryReview.message}</p>{recoveryReview.current&&<><h3>当前节点资料 v{recoveryReview.current.revision}</h3><p className="personal-body">{recoveryReview.current.text}</p><p>用途：{recoveryReview.current.purposes.join("、")}</p></>}<p>下方编辑器保留恢复内容。需手动选择后再单独保存；不会自动覆盖当前资料。</p>{recoveryReview.current&&!vault.restoreQuarantined&&<button className="btn" disabled={busy||draftBusy} onClick={()=>{setEditing(recoveryReview.current);setRestoredTarget(null);setRecoveryReview(null);draftEvent.current=crypto.randomUUID();}}>我已核对，以当前版本继续编辑</button>}<button className="btn" disabled={busy||draftBusy||vault.restoreQuarantined} onClick={()=>{setEditing(null);setRestoredTarget(null);setRecoveryReview(null);draftEvent.current=crypto.randomUUID();}}>将恢复内容改为一条新资料草稿</button></section>}
          <form onSubmit={event => { event.preventDefault(); void run(save); }}><fieldset disabled={busy || draftBusy || !spaceId}>
            <label htmlFor="personal-kind">{t("owner.personal.kind")}</label><select id="personal-kind" value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value as PersonalRecordKind })}>{kinds.map(kind => <option key={kind} value={kind}>{kindLabels[kind]}</option>)}</select>
            <label htmlFor="personal-key">{t("owner.personal.key")}</label><input id="personal-key" required maxLength={200} value={draft.semanticKey} onChange={event => setDraft({ ...draft, semanticKey: event.target.value })} />
            <label htmlFor="personal-text">{t("owner.personal.text")}</label><textarea id="personal-text" required rows={5} value={draft.text} onChange={event => setDraft({ ...draft, text: event.target.value })} />
            <label htmlFor="personal-purposes">{t("owner.personal.purposes")}</label><input id="personal-purposes" required value={draft.purposes} onChange={event => setDraft({ ...draft, purposes: event.target.value })} />
            <label htmlFor="personal-expiry">{t("owner.personal.expiry")}</label><input id="personal-expiry" type="datetime-local" required={draft.kind === "context"} value={draft.validUntil} onChange={event => setDraft({ ...draft, validUntil: event.target.value })} />
            <label htmlFor="personal-case">{t("owner.personal.case")}</label><input id="personal-case" maxLength={200} required={draft.kind === "case_requirement"} value={draft.caseId} onChange={event => setDraft({ ...draft, caseId: event.target.value })} />
            <p>{t("owner.personal.ownerSource")}</p><div className="personal-actions"><button className="btn primary" disabled={!!recoveryReview}>{t("owner.personal.save")}</button>{editing ? <button className="btn" type="button" onClick={() => { setRestoredTarget(null);setRecoveryReview(null);setEditing(null); setDraft(emptyDraft()); }}>{t("owner.personal.cancelEdit")}</button> : null}</div>
          </fieldset></form></section>
          <section className="personal-card"><h2>{t("owner.personal.records")}</h2><form className="personal-search" onSubmit={event => { event.preventDefault(); void run(search); }}><label htmlFor="personal-query">{t("owner.personal.search")}</label><input id="personal-query" maxLength={200} value={query} disabled={busy} onChange={event => setQuery(event.target.value)} /><button className="btn" disabled={busy}>{t("owner.personal.searchButton")}</button></form>
            <div className="personal-actions"><button className="btn" disabled={busy || !spaceId} onClick={() => void run(async epoch => {
              clearSearch();
              const result = await post<PersonalRecordSearchResult>("search-index", { action: "rebuild", spaceId });
              if (epoch !== generation.current) return;
              if (result.state === "ready") await searchPage(epoch, spaceId, query);
              else acceptSearch(epoch, spaceId, query, result, false);
            })}>重建当前空间搜索索引</button></div>
            {searching && <p role="status">正在搜索…{records.length ? "仍显示上次结果，搜索完成后更新。" : ""}</p>}
            {searchResult?.state === "not_ready" ? <div role="status" data-testid="personal-search-progress">
              <p>{searchResult.reason === "building" ? "正在建立本节点内存搜索索引，资料尚未加载。" : searchResult.reason === "budget_limited" ? "当前空间索引达到资源预算，暂时无法搜索。资料未被删除，也不会改用无界全库扫描。" : searchResult.reason === "stale" ? "搜索索引已失效，请刷新资料或明确重建索引。" : "搜索索引建立失败，请检查节点后明确重建索引。"}</p>
              {searchResult.progress ? <p>已索引 {searchResult.progress.indexed} / {searchResult.progress.total} 条</p> : <p>节点未提供可确认的进度。</p>}
              {pollPaused ? <p>本次自动检查已暂停。索引可能仍在后台建立，请点击“刷新资料”重新检查。</p> : null}
            </div> : null}
            {searchResult?.state === "ready" ? <p>当前展示：{appliedQuery.current || "当前空间全部资料"}；已加载 {records.length} 条，每页最多 20 条。候选、冲突与过期资料保留状态标识，不表示可用于上下文。</p> : null}
            {searchResult?.state === "ready" && !records.length ? <p>{t("owner.personal.empty")}</p> : records.length ? <ul className="personal-records">{records.map(record => <li key={`${record.id}:${record.revision}`}><article><h3>{record.semanticKey}</h3><p className="personal-badge">{kindLabels[record.kind]} · {stateLabels[record.state]}{record.validUntil !== null && record.validUntil <= Date.now() ? " · 已过期" : ""}</p><p className="personal-body">{record.text}</p><p>{t("owner.personal.allowedFor")} {record.purposes.join("、")}</p><details><summary>{t("owner.personal.provenance")}</summary><dl><dt>来源</dt><dd>{actorLabels[record.source.actor]} · {record.source.namespace} / {record.source.eventId}</dd><dt>版本</dt><dd>{record.revision}</dd><dt>事项范围</dt><dd>{record.caseId ?? "当前空间"}</dd><dt>有效期</dt><dd>{record.validUntil === null ? "未设置" : new Date(record.validUntil).toLocaleString()}</dd><dt>派生来源</dt><dd>{record.source.derivedFrom.join("、") || "无"}</dd></dl></details>
              {record.state === "conflicted" ? <p>{t("owner.personal.conflict")}</p> : null}
              <div className="personal-actions"><button className="btn" disabled={busy || draftBusy} onClick={() => edit(record)}>{t("owner.personal.edit")}</button><button className="btn" disabled={busy || draftBusy} onClick={() => { setRestoredTarget(null);setRecoveryReview(null);setDraft(emptyDraft()); setEditing(null); setDeleting(null); setPreview(null); cancelSearch(); setHistoryRecord(record.id); }}>版本历史</button>{record.state !== "confirmed" ? <button className="btn" disabled={busy} onClick={() => void run(epoch => recordAction(epoch, record, "confirm"))}>{t("owner.personal.confirm")}</button> : null}<button className="btn" disabled={busy} onClick={() => setDeleting(record)}>{t("owner.personal.delete")}</button></div>
              {deleting?.id === record.id ? <div role="group" aria-label={t("owner.personal.deleteConfirm")}><p>{t("owner.personal.deleteNotice")}</p><button className="btn" disabled={busy} onClick={() => void run(epoch => recordAction(epoch, record, "delete"))}>{t("owner.personal.deleteConfirm")}</button><button className="btn" disabled={busy} onClick={() => setDeleting(null)}>{t("owner.personal.cancel")}</button></div> : null}
            </article></li>)}</ul> : null}
            {searchResult?.state === "ready" && searchResult.nextCursor ? <button className="btn" disabled={busy} onClick={() => void run(epoch => searchPage(epoch, spaceId, appliedQuery.current, searchResult.nextCursor!))}>加载更多资料</button> : null}</section></div>
        <section className="personal-card"><h2>{t("owner.personal.preview")}</h2><p>{t("owner.personal.previewNotice")}</p><form onSubmit={event => { event.preventDefault(); void run(async epoch => { const data = await client.request<{ records: PersonalRecord[]; disclosure: false }>(api + "context-preview?" + new URLSearchParams({ spaceId, purpose, ...(previewCase ? { caseId: previewCase } : {}) })); if (epoch === generation.current) setPreview(data.records); }); }}><label htmlFor="personal-purpose">{t("owner.personal.previewPurpose")}</label><input id="personal-purpose" required maxLength={100} value={purpose} onChange={event => setPurpose(event.target.value)} /><label htmlFor="personal-preview-case">{t("owner.personal.previewCase")}</label><input id="personal-preview-case" maxLength={200} value={previewCase} onChange={event => setPreviewCase(event.target.value)} /><button className="btn" disabled={busy || !spaceId}>{t("owner.personal.previewButton")}</button></form>
          {preview !== null ? <div data-testid="personal-preview">{preview.length ? preview.map(record => <p key={record.id}>{record.semanticKey}：{record.text}</p>) : <p>{t("owner.personal.noContext")}</p>}</div> : null}</section>
        {spaceId ? <PersonalExportPanel key={`export:${vault.nodeId}:${vault.vaultGeneration}:${vault.authorityEpoch}:${vault.restrictionSequence}:${spaceId}`} client={client} spaceId={spaceId} /> : null}
      </>}
    {vault?.nodeId&&vault.ownerId?<PersonalKeyRotation key={`key-rotation:${vault.nodeId}:${vault.ownerId}:${vault.vaultGeneration}:${vault.state}:${vault.authorityEpoch}:${vault.restrictionSequence}:${spaceId}`} client={client} vault={vault} blockedByEditor={draftBusy||!!recoveryReview||!!editing||!!(draft.semanticKey||draft.text||draft.purposes||draft.validUntil||draft.caseId)} onChanged={()=>void run(epoch=>load(epoch,spaceId,query))}/>:null}
    {vault ? <PersonalLocalUnlock key={`local-unlock:${vault.nodeId}:${vault.vaultGeneration}:${vault.state}:${vault.restoreQuarantined}:${vault.authorityEpoch}:${vault.restrictionSequence}`} client={client} vault={vault} onChanged={() => void run(epoch => load(epoch, spaceId, query))} /> : null}
  </section>;
}
