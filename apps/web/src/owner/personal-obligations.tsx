import { useEffect, useId, useRef, useState } from "react";
import type { PersonalCase, PersonalCaseConclusionInput, PersonalClosureWitness, PersonalObligation, PersonalObligationHistory, PersonalObligationInput, PersonalObligationList, PersonalObligationVersion, PersonalVaultStatus, PersonalWriteBoundary } from "@anyvia/contracts/types";
import type { OwnerClient } from "./client.js";

const base = "/v3/owner/personal/";
const boundary = (value: PersonalVaultStatus) => JSON.stringify([value.nodeId, value.ownerId, value.authorityEpoch, value.vaultGeneration, value.restrictionSequence, value.state]);
const states = { waiting_other: "待对方", waiting_acceptance: "待本人验收", resolved: "已解决（本人裁决）", deferred: "已延期", abandoned: "已放弃", disputed: "存在争议" };
const kinds = { question: "未答问题", promise: "承诺", acceptance: "本人验收", external_wait: "等待外部" };
const time = (value: number | null) => value === null ? "未设置" : new Date(value).toLocaleString();
type BusinessAction = "resolve" | "defer" | "abandon" | "dispute" | "reopen";
const actionLabels: Record<BusinessAction, string> = { resolve: "本人判定已解决", defer: "明确延期", abandon: "明确放弃", dispute: "提出争议", reopen: "重开责任" };
type Change = { kind: "read" } | { kind: "later"; until: number } | { kind: BusinessAction; reason: string; dueAt?: number | null };
type ClosureInput = Omit<PersonalCaseConclusionInput, "caseId"> & { id: string };
type Prepared = { witness: PersonalClosureWitness; input: ClosureInput; deadline: number };
const empty = () => ({ clientId: crypto.randomUUID(), kind: "question" as PersonalObligation["kind"], statement: "", sourceText: "", responsibleKind: "external" as "owner" | "external", responsibleLabel: "", dueAt: "" });

function ObligationBody({ item }: { item: PersonalObligation }) {
  return <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
    <h3>{kinds[item.kind]} · {states[item.state]}</h3><p>{item.statement}</p>
    <dl><dt>责任方</dt><dd>{item.responsible.kind === "owner" ? "本人" : "外部"} · {item.responsible.label}</dd><dt>业务期限</dt><dd>{time(item.dueAt)}</dd>
      <dt>阅读状态</dt><dd>{item.attention.readAt === null ? "未读" : `已读：${time(item.attention.readAt)}`}</dd><dt>稍后提醒</dt><dd>{time(item.attention.laterUntil)}（不改变业务期限或责任状态）</dd></dl>
    <h4>原始来源</h4><p>本人转述 · 外部来源未核验。以下文字不是外部系统已受理或完成的证据。</p><p>{item.source.text}</p>
    <details><summary>来源版本与记录信息</summary><p>来源事件：{item.source.eventId} · v{item.source.revision}</p><p>创建：{time(item.createdAt)}；更新：{time(item.updatedAt)}；责任版本：{item.revision}</p></details>
    <h4>最近本人裁决</h4>{item.resolution ? <><p>{item.resolution.text}</p><p>本人判断，依据来源版本 {item.resolution.sourceRevision}；时间：{time(item.resolution.at)}。不表示外部执行结果。</p></> : <p>尚无裁决</p>}
  </div>;
}

/** Full-page local responsibilities; no external approval, dispatch or native success is inferred. */
export function PersonalObligations({ client, caseItem, expectedStatus, onBack, onCaseChanged, invalidate }: {
  client: OwnerClient; caseItem: PersonalCase; expectedStatus: PersonalVaultStatus;
  onBack(): void; onCaseChanged(value: PersonalCase): void; invalidate(): void;
}) {
  const ids = useId(), expected = boundary(expectedStatus);
  const binding: PersonalWriteBoundary = { nodeId: expectedStatus.nodeId!, authorityEpoch: expectedStatus.authorityEpoch, vaultGeneration: expectedStatus.vaultGeneration, restrictionSequence: expectedStatus.restrictionSequence };
  const [currentCase, setCurrentCase] = useState(caseItem), [view, setView] = useState<"list" | "detail" | "history" | "closure">("list");
  const [page, setPage] = useState<PersonalObligationList | null>(null), [previous, setPrevious] = useState<Array<string | undefined>>([]), [cursor, setCursor] = useState<string | undefined>();
  const [selected, setSelected] = useState<PersonalObligation | null>(null), [history, setHistory] = useState<PersonalObligationHistory | null>(null), [historical, setHistorical] = useState<PersonalObligationVersion | null>(null);
  const [draft, setDraft] = useState(empty), [action, setAction] = useState<BusinessAction>("resolve"), [reason, setReason] = useState(""), [deferDate, setDeferDate] = useState(""), [noDeadline, setNoDeadline] = useState(false), [laterDate, setLaterDate] = useState("");
  const [review, setReview] = useState<"none" | "reload" | "compare" | "confirmed">("none"), [busy, setBusy] = useState(true), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [closureReason, setClosureReason] = useState(""), [acceptance, setAcceptance] = useState(""), [exceptions, setExceptions] = useState<Record<string, PersonalObligation>>({});
  const [prepared, setPrepared] = useState<Prepared | null>(null), [consent, setConsent] = useState(false), [remaining, setRemaining] = useState(0), [reopenReason, setReopenReason] = useState("");
  const lifetime = useRef(new AbortController()), live = useRef(false), running = useRef(false), currentSequence = useRef<number | null>(null), proof = useRef<Prepared | null>(null), confirmed = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const navigation = useRef({ scope: crypto.randomUUID(), index: 0, entries: new Map<number, { view: "list" | "detail" | "history" | "closure"; selected: PersonalObligation | null }>() });
  function navigate(next: "list" | "detail" | "history" | "closure", item = selected) {
    clearProof(); const nav = navigation.current; nav.index++; nav.entries.set(nav.index, { view: next, selected: item });
    // Only a random ephemeral marker enters browser history. No identity, text or credentials.
    if (nav.entries.size > 64) nav.entries.delete(nav.entries.keys().next().value!);
    window.history.pushState({ anyviaObligationView: nav.scope, index: nav.index }, ""); setView(next);
  }
  const needsReview = review === "reload" || review === "compare", terminal = currentCase.state === "closed" || currentCase.state === "abandoned";
  const query = (values: Record<string, string> = {}) => new URLSearchParams({ spaceId: caseItem.spaceId, caseId: caseItem.id, ...values }).toString();
  function clearProof() { proof.current = null; confirmed.current = false; setPrepared(null); setConsent(false); setRemaining(0); }
  async function request<T>(path: string, body?: object, preparing = false): Promise<T> {
    const controller = lifetime.current, signal = AbortSignal.any([controller.signal, AbortSignal.timeout(preparing ? 35000 : 15000)]);
    const check = () => { if (!live.current || controller !== lifetime.current || signal.aborted || document.hidden) throw new Error("页面请求已取消"); };
    const before = await client.request<PersonalVaultStatus>(base + "vault", { signal }); check();
    if (boundary(before) !== expected) { invalidate(); throw new Error("节点身份或权限状态已变化，页面已清理。"); }
    const result = await client.request<T>(base + path, { signal, ...(body ? { method: "POST", body: JSON.stringify({ ...body, expected: binding }) } : {}) });
    const after = await client.request<PersonalVaultStatus>(base + "vault", { signal }); check();
    if (boundary(after) !== expected) { invalidate(); throw new Error("读取期间节点身份或权限状态变化，页面已清理。"); }
    return result;
  }
  async function run(work: () => Promise<void>, mutation = false) {
    if (running.current) return; const controller = lifetime.current; running.current = true; setBusy(true); setError(""); setNotice("");
    try { await work(); }
    catch (failure) { if (live.current && controller === lifetime.current && !controller.signal.aborted) { clearProof(); setError(`${failure instanceof Error ? failure.message : "操作未完成"}${mutation ? "；结果需核对，不会自动重发。填写内容已保留。" : ""}`); if (selected) setReview("reload"); } }
    finally { if (live.current && controller === lifetime.current) { running.current = false; setBusy(false); } }
  }
  async function load(next?: string) {
    const result = await request<PersonalObligationList>("case-obligations?" + query({ limit: "20", ...(next ? { cursor: next } : {}) }));
    if (result.caseId !== caseItem.id || result.spaceId !== caseItem.spaceId) throw new Error("责任列表不属于当前事项空间。");
    if (currentSequence.current !== null && currentSequence.current !== result.sequence) { clearProof(); setExceptions({}); }
    currentSequence.current = result.sequence; setPage(result); setCursor(next);
  }
  async function refresh() {
    clearProof(); const c = await request<PersonalCase>("cases?" + new URLSearchParams({ spaceId: caseItem.spaceId, id: caseItem.id }));
    setCurrentCase(c); onCaseChanged(c); setPrevious([]); await load();
  }
  useEffect(() => {
    live.current = true; lifetime.current = new AbortController(); running.current = false;
    const hidden = () => { if (document.hidden) { lifetime.current.abort(); clearProof(); invalidate(); } };
    const nav = navigation.current;
    if (window.history.state?.anyviaObligationView !== nav.scope) { nav.entries.set(0, { view: "list", selected: null }); window.history.pushState({ anyviaObligationView: nav.scope, index: 0 }, ""); }
    const back = () => {
      lifetime.current.abort(); lifetime.current = new AbortController(); running.current = false; setBusy(false); clearProof(); setHistorical(null); setHistory(null);
      const state = window.history.state, target = state?.anyviaObligationView === nav.scope ? nav.entries.get(state.index) : undefined;
      if (!target) { onBack(); return; }
      setSelected(target.selected); setReview(target.selected ? "reload" : "none");
      // Historical body is never restored from a navigation marker; reread through the detail page.
      setView(target.view === "history" ? "detail" : target.view); setNotice("返回后请重新核对当前版本；已取消页面请求，不会自动重发。");
    };
    window.addEventListener("popstate", back);
    const unsubscribe = client.onInvalidated(() => { lifetime.current.abort(); invalidate(); }); document.addEventListener("visibilitychange", hidden);
    void run(() => load());
    return () => { live.current = false; lifetime.current.abort(); proof.current = null; confirmed.current = false; unsubscribe(); window.removeEventListener("popstate", back); document.removeEventListener("visibilitychange", hidden); };
  }, []);
  useEffect(() => { heading.current?.focus(); }, [view]);
  useEffect(() => {
    if (!prepared) return;
    const tick = () => { const left = Math.max(0, Math.ceil((prepared.deadline - performance.now()) / 1000)); setRemaining(left); if (!left) { clearProof(); setNotice("验收准备已过期，请重新准备并再次确认。"); } };
    tick(); const timer = window.setInterval(tick, 250); return () => window.clearInterval(timer);
  }, [prepared]);
  function choose(item: PersonalObligation) { setSelected(item); setReview("none"); setReason(""); setDeferDate(""); setLaterDate(""); setNoDeadline(false); setHistory(null); setHistorical(null); navigate("detail", item); }
  async function change(change: Change) {
    if (!selected || needsReview) return; clearProof();
    const result = await request<PersonalObligation>("case-obligation-actions", { spaceId: caseItem.spaceId, caseId: caseItem.id, id: selected.id, revision: selected.revision, action: change });
    setSelected(result); setReview("none"); setHistory(null); setHistorical(null); setPrevious([]); await load();
    setNotice(change.kind === "read" || change.kind === "later" ? "只更新了注意状态；责任状态与业务期限没有改变。" : "本人裁决已保存在本节点；外部执行状态仍未核实。");
  }
  function date(value: string, future = true) { const result = Date.parse(value); if (!Number.isSafeInteger(result) || (future && result <= Date.now())) throw new Error(future ? "请选择未来时间。" : "请选择有效时间。"); return result; }
  const pageControls = <div><button disabled={busy || !previous.length} onClick={() => void run(async () => { const stack = [...previous], target = stack.pop(); await load(target); setPrevious(stack); })}>上一页责任</button><button disabled={busy || !page?.nextCursor} onClick={() => void run(async () => { const next = page!.nextCursor!; await load(next); setPrevious([...previous, cursor]); })}>下一页责任</button></div>;
  const list = <><p>当前页 {page?.obligations.length ?? 0} 项。分页不会隐藏未结责任；关闭准备会由节点核验整个事项。</p><ul aria-label="责任列表">{page?.obligations.map(item => <li key={item.id}>
    <button disabled={busy} onClick={() => void run(async () => choose(await request<PersonalObligation>("case-obligations?" + query({ id: item.id }))))}>{kinds[item.kind]} · {item.statement} · {states[item.state]}</button>
    <p>{item.attention.readAt === null ? "未读" : "已读"} · 业务期限：{time(item.dueAt)}</p>
    {view === "closure" && (item.state === "deferred" || item.state === "abandoned") && <label><input type="checkbox" disabled={busy} checked={!!exceptions[item.id]} onChange={event => { clearProof(); setExceptions(current => { const next = { ...current }; if (event.target.checked) next[item.id] = item; else delete next[item.id]; return next; }); }} />本人逐项接受此{item.state === "deferred" ? "延期" : "放弃"}，用于本次关闭：{item.statement}（v{item.revision}）</label>}
  </li>)}</ul>{pageControls}</>;
  return <section aria-label="事项责任完整页面" style={{ maxWidth: 900, overflowWrap: "anywhere" }}>
    <button disabled={busy} onClick={() => { clearProof(); if (view === "list") onBack(); else navigate(view === "history" ? "detail" : "list"); }}>{view === "list" ? "返回事项详情" : view === "history" ? "返回责任详情" : "返回责任列表"}</button>
    <h2 ref={heading} tabIndex={-1}>{view === "list" ? "事项责任" : view === "detail" ? "责任详情" : view === "history" ? "完整责任历史" : "本人验收与关闭"}</h2>
    <p>{currentCase.rawStatement} · 事项 v{currentCase.revision} · {currentCase.state}</p><p>本地责任、本人是否满意和外部执行真相分开记录。这里没有外部批准或派发动作。</p>
    {error && <p role="alert">{error}</p>}<p role="status">{busy ? "正在核对节点状态…" : notice}</p>
    {view === "list" && <>
      <button disabled={busy} onClick={() => void run(refresh)}>重新读取事项与责任</button>{list}
      {!terminal && <button disabled={busy || !page} onClick={() => { clearProof(); navigate("closure"); }}>进入本人验收与关闭</button>}
      {terminal && <form onSubmit={event => { event.preventDefault(); void run(async () => { const c = await request<PersonalCase>("case-actions", { action: "reopen", spaceId: caseItem.spaceId, id: caseItem.id, revision: currentCase.revision, reason: reopenReason }); setCurrentCase(c); onCaseChanged(c); setReopenReason(""); await load(); setNotice("事项已重开；没有恢复旧授权或外部执行。"); }, true); }}><label htmlFor={ids + "reopen"}>重开事项理由</label><textarea style={{display:"block",width:"100%",boxSizing:"border-box"}} id={ids + "reopen"} disabled={busy} required value={reopenReason} onChange={event => setReopenReason(event.target.value)} /><button disabled={busy}>本人重开事项</button></form>}
      <form onSubmit={event => { event.preventDefault(); void run(async () => {
        const input: PersonalObligationInput = { clientId: draft.clientId, caseId: caseItem.id, spaceId: caseItem.spaceId, caseRevision: currentCase.revision, kind: draft.kind, statement: draft.statement, sourceText: draft.sourceText, responsible: { kind: draft.responsibleKind, label: draft.responsibleLabel }, dueAt: draft.dueAt ? date(draft.dueAt, false) : null };
        const created = await request<PersonalObligation>("case-obligations", { input }); setDraft(empty()); await load(); choose(created);
      }, true); }}><fieldset style={{minWidth:0}} disabled={busy || terminal}><legend>记下一项责任</legend>
        <label htmlFor={ids + "kind"}>责任类型</label><select id={ids + "kind"} value={draft.kind} onChange={event => setDraft({ ...draft, clientId: crypto.randomUUID(), kind: event.target.value as PersonalObligation["kind"] })}>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        {([['statement', '责任原话'], ['sourceText', '本人转述的来源原文'], ['responsibleLabel', '责任方名称']] as const).map(([key, label]) => <div key={key}><label htmlFor={ids + key}>{label}</label><textarea style={{display:"block",width:"100%",boxSizing:"border-box"}} id={ids + key} required value={draft[key]} onChange={event => setDraft({ ...draft, clientId: crypto.randomUUID(), [key]: event.target.value })} /></div>)}
        <label htmlFor={ids + "responsible"}>由谁负责</label><select id={ids + "responsible"} value={draft.responsibleKind} onChange={event => setDraft({ ...draft, clientId: crypto.randomUUID(), responsibleKind: event.target.value as "owner" | "external" })}><option value="external">外部工作方</option><option value="owner">本人验收</option></select>
        <label htmlFor={ids + "due"}>业务期限（可不设置）</label><input style={{maxWidth:"100%",boxSizing:"border-box"}} id={ids + "due"} type="datetime-local" value={draft.dueAt} onChange={event => setDraft({ ...draft, clientId: crypto.randomUUID(), dueAt: event.target.value })} /><p>此处记录本人转述，来源仍标为未核验。保存不等于外部已经接受这项责任。</p><button>保存责任</button>
      </fieldset></form>
    </>}
    {view === "detail" && selected && <><ObligationBody item={selected} />
      {review !== "none" && <section aria-label="责任修改待核对"><p>填写内容已保留。请重读责任版本并核对后，再手动提交。</p><button disabled={busy} onClick={() => void run(async () => { setSelected(await request<PersonalObligation>("case-obligations?" + query({ id: selected.id }))); setReview("compare"); })}>重读责任并核对</button>{review !== "reload" && <label><input type="checkbox" checked={review === "confirmed"} onChange={event => setReview(event.target.checked ? "confirmed" : "compare")} />我已核对责任当前版本和保留的修改</label>}</section>}
      <fieldset style={{minWidth:0}} disabled={busy || needsReview}><legend>注意状态</legend><button onClick={() => void run(() => change({ kind: "read" }), true)}>仅标为已读</button><label htmlFor={ids + "later"}>稍后提醒时间</label><input style={{maxWidth:"100%",boxSizing:"border-box"}} id={ids + "later"} type="datetime-local" value={laterDate} onChange={event => setLaterDate(event.target.value)} /><button disabled={!laterDate} onClick={() => void run(() => change({ kind: "later", until: date(laterDate) }), true)}>仅设置稍后提醒</button><p>已读和稍后不会解决责任，也不会延长业务期限。</p></fieldset>
      <form onSubmit={event => { event.preventDefault(); void run(() => change({ kind: action, reason, ...(action === "defer" ? { dueAt: noDeadline ? null : date(deferDate) } : {}) }), true); }}><fieldset style={{minWidth:0}} disabled={busy || terminal || needsReview}><legend>本人责任裁决</legend>
        <label htmlFor={ids + "action"}>责任操作</label><select id={ids + "action"} value={action} onChange={event => setAction(event.target.value as BusinessAction)}>{Object.entries(actionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        <label htmlFor={ids + "reason"}>裁决理由与依据</label><textarea style={{display:"block",width:"100%",boxSizing:"border-box"}} id={ids + "reason"} required value={reason} onChange={event => setReason(event.target.value)} />
        {action === "defer" && <><label><input type="checkbox" checked={noDeadline} onChange={event => setNoDeadline(event.target.checked)} />本人明确延期但不设置新期限</label><label htmlFor={ids + "defer"}>延期后的业务期限</label><input style={{maxWidth:"100%",boxSizing:"border-box"}} id={ids + "defer"} disabled={noDeadline} required={!noDeadline} type="datetime-local" value={deferDate} onChange={event => setDeferDate(event.target.value)} /></>}
        <p>这是本人针对所示来源版本作出的判断，不会把未核验来源改写为外部完成证据。</p><button>提交本人裁决</button>
      </fieldset></form>{terminal && <p>事项已关闭；需先明确重开事项，才能改变责任裁决。</p>}
      <button disabled={busy} onClick={() => void run(async () => { setHistory(await request<PersonalObligationHistory>("case-obligation-history?" + query({ id: selected.id, limit: "20" }))); setHistorical(null); navigate("history"); })}>查看完整责任历史</button>
    </>}
    {view === "history" && selected && history && <><p>只读历史不恢复责任、授权或执行；各版本完整原文可逐项读取。</p>{history.entries.map(entry => <button key={entry.revision} disabled={busy} onClick={() => void run(async () => setHistorical(await request<PersonalObligationVersion>("case-obligation-version?" + query({ id: selected.id, revision: String(entry.revision) }))))}>查看责任版本 v{entry.revision}</button>)}{history.nextCursor && <button disabled={busy} onClick={() => void run(async () => { setHistory(await request<PersonalObligationHistory>("case-obligation-history?" + query({ id: selected.id, limit: "20", cursor: history.nextCursor! }))); setHistorical(null); })}>更早责任历史</button>}{historical && <section aria-label="历史责任全文"><h3>历史版本 v{historical.obligation.revision}</h3><ObligationBody item={historical.obligation} /></section>}</>}
    {view === "closure" && <>
      <p>只有全部责任已解决，或本人逐项接受明确延期/放弃，才可关闭。未答、待验收或争议不能通过关闭按钮清掉。</p>{list}
      <label htmlFor={ids + "closureReason"}>关闭事项理由</label><textarea style={{display:"block",width:"100%",boxSizing:"border-box"}} id={ids + "closureReason"} disabled={busy} value={closureReason} onChange={event => { clearProof(); setClosureReason(event.target.value); }} />
      <label htmlFor={ids + "acceptance"}>本人验收说明</label><textarea style={{display:"block",width:"100%",boxSizing:"border-box"}} id={ids + "acceptance"} disabled={busy} value={acceptance} onChange={event => { clearProof(); setAcceptance(event.target.value); }} />
      <p>已逐项选择 {Object.keys(exceptions).length} 项延期/放弃；最多 1000 项。未选择的例外会使节点拒绝关闭准备。</p>
      <button disabled={busy || terminal || !page || !closureReason.trim() || !acceptance.trim() || Object.keys(exceptions).length > 1000} onClick={() => void run(async () => {
        clearProof(); const input: ClosureInput = { id: caseItem.id, spaceId: caseItem.spaceId, revision: currentCase.revision, reason: closureReason, acceptanceText: acceptance, obligationSequence: page!.sequence, acceptedExceptions: Object.values(exceptions).map(item => ({ obligationId: item.id, revision: item.revision })) };
        const witness = await request<PersonalClosureWitness>("case-actions", { action: "prepareClose", ...input }, true);
        if (witness.caseId !== caseItem.id || witness.spaceId !== caseItem.spaceId || witness.caseRevision !== input.revision || witness.obligationSequence !== input.obligationSequence) throw new Error("验收准备不属于当前版本。");
        const value = { witness, input: structuredClone(input), deadline: performance.now() + Math.max(0, Math.min(30000, witness.expiresAt - Date.now())) }; proof.current = value; setPrepared(value);
      }, true)}>核验全部责任并准备关闭</button>
      {prepared && <section aria-label="关闭事项最终确认"><h3>本人最终确认</h3><p>节点已核验 {prepared.witness.checked} 项责任；准备剩余 {remaining} 秒。这里只是准备，事项尚未关闭。</p><p>理由：{prepared.input.reason}</p><p>本人验收：{prepared.input.acceptanceText}</p><ul>{Object.values(exceptions).map(item => <li key={item.id}>{item.statement} · {states[item.state]} · v{item.revision} · 业务期限：{time(item.dueAt)} · 裁决：{item.resolution?.text ?? "无"}</li>)}</ul>
        <label><input type="checkbox" disabled={busy || !remaining} checked={consent} onChange={event => { confirmed.current = event.target.checked; setConsent(event.target.checked); }} />我确认所示本人验收和逐项例外，关闭本地事项；外部状态仍未知</label>
        <button disabled={busy || !consent || !remaining} onClick={() => void run(async () => { const value = proof.current; if (!value || !confirmed.current || performance.now() >= value.deadline) { clearProof(); throw new Error("验收准备已过期或未确认。"); } clearProof(); const c = await request<PersonalCase>("case-actions", { action: "close", ...value.input, witnessId: value.witness.id }); setCurrentCase(c); onCaseChanged(c); navigate("list", null); await load(); setNotice("本地事项已关闭；外部执行仍未知。旧授权不会恢复。"); }, true)}>本人确认关闭事项</button>
      </section>}
    </>}
  </section>;
}
