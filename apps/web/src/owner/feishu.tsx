import { t } from "../shared/i18n.js";
import { useEffect, useRef, useState } from "react";
import type { OwnerClient } from "./client.js";
import { decodeManagement } from "./management.js";
interface Binding { id: string; actor: string; chat: string; device: string; state: string; subscribed: number }
interface Channel {
  configured: boolean; enabled: boolean; failure: string | null;
  app_id?: string; tenant?: string; connection?: string;
  bindings: Binding[]; pending_pairings: Array<{ binding: string; code: string }>;
  recovery: { outbox: Array<{ id: string; state: string }>; inbox: Array<{ id: string; message: string }> };
  faults: unknown[]; outbox: Array<{ state: string; count: number }>;
}
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
function rows(value: unknown, fields: string[]): Array<Record<string, unknown>> {
  if (!Array.isArray(value) || !value.every(item => record(item) && fields.every(key => typeof item[key] === "string"))) throw Error(t("owner.feishu.message001")); return value;
}
function decode(value: unknown): Channel {
  if (!record(value) || typeof value.configured !== "boolean" || typeof value.enabled !== "boolean" || !(value.failure === null || typeof value.failure === "string")) throw Error(t("owner.feishu.message002"));
  if (!value.configured) return { configured: false, enabled: false, failure: value.failure, bindings: [], pending_pairings: [], recovery: { outbox: [], inbox: [] }, faults: [], outbox: [] };
  if (![value.app_id, value.tenant, value.connection].every(item => typeof item === "string") || !record(value.recovery) || !Array.isArray(value.faults)) throw Error(t("owner.feishu.message003"));
  const bindings = rows(value.bindings, ["id", "actor", "chat", "device", "state"]);
  if (bindings.some(item => !Number.isInteger(item.subscribed))) throw Error(t("owner.feishu.message004"));
  rows(value.pending_pairings, ["binding", "code"]); rows(value.recovery.outbox, ["id", "state"]); rows(value.recovery.inbox, ["id", "message"]);
  if (rows(value.outbox, ["state"]).some(item => !Number.isSafeInteger(item.count) || Number(item.count) < 0)) throw Error(t("owner.feishu.message005"));
  return value as unknown as Channel;
}
interface Choice { key: string; label: string }
function Approval({ binding, code, choices, busy, approve }: { binding: Binding; code: string; choices: Choice[]; busy: boolean; approve(body: object): void }) {
  const [webhook, setWebhook] = useState(false), [history, setHistory] = useState(false), [keys, setKeys] = useState<string[]>([]);
  return <form onSubmit={event => { event.preventDefault(); approve({ action: "approve", binding: binding.id, code, grant: { source_ids: webhook ? ["webhook"] : [], activity_ids: [], source_keys: keys, include_history: history } }); }}>
    <fieldset disabled={busy}><legend>{t("owner.feishu.message006")}</legend><p>{t("owner.feishu.message007")}{code}{t("owner.feishu.message008")}</p>
      <label><input type="checkbox" checked={webhook} onChange={event => setWebhook(event.target.checked)} />{t("owner.feishu.message009")}</label>
      {choices.map(choice => <label key={choice.key}><input type="checkbox" checked={keys.includes(choice.key)} onChange={event => setKeys(current => event.target.checked ? [...current, choice.key] : current.filter(key => key !== choice.key))} />{choice.label}</label>)}
      <label><input type="checkbox" checked={history} onChange={event => setHistory(event.target.checked)} />{t("owner.feishu.message010")}</label><button className="btn primary">{t("owner.feishu.message011")}</button>
    </fieldset></form>;
}
export function Feishu({ client }: { client: OwnerClient }) {
  const [channel, setChannel] = useState<Channel | null>(null), [choices, setChoices] = useState<Choice[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [recovery, setRecovery] = useState<{ text: string; body: object } | null>(null);
  const epoch = useRef(0), flight = useRef(false);
  async function refresh(current: number) {
    const result = decode(await client.request("/v2/owner/feishu"));
    let options: Choice[] = [];
    if (result.configured) {
      const catalogue = decodeManagement(await client.request("/v2/owner/management"));
      options = [...catalogue.sources.map(row => ({ key: row.key, label: t("owner.feishu.message012", { p0: row.identity.source_id }) })), ...catalogue.usage_keys.map(row => ({ key: row.key, label: t("owner.feishu.message013", { p0: row.label ?? row.key }) }))];
    }
    if (current === epoch.current) { setChannel(result); setChoices(options); }
  }
  useEffect(() => { const current = ++epoch.current; void refresh(current).catch(error => { if (current === epoch.current) setError(error instanceof Error ? error.message : t("owner.feishu.message014")); }); return () => { epoch.current++; }; }, [client]);
  async function mutate(body: object) {
    if (flight.current) return;
    flight.current = true; const current = epoch.current; setBusy(true); setError(""); setRecovery(null);
    try { await client.request("/v2/owner/feishu", { method: "POST", body: JSON.stringify(body) }); await refresh(current); }
    catch (error) { if (current === epoch.current) { setChannel(null); setChoices([]); setError(error instanceof Error ? error.message : t("owner.feishu.message015")); } }
    finally { if (current === epoch.current) setBusy(false); flight.current = false; }
  }
  return <section><h1>{t("owner.feishu.message016")}</h1><button className="btn" disabled={busy} onClick={() => { const current = ++epoch.current; setChannel(null); setError(""); setRecovery(null); void refresh(current).catch(error => { if (current === epoch.current) setError(error instanceof Error ? error.message : t("owner.feishu.message017")); }); }}>{t("owner.feishu.message018")}</button><p role="alert">{error}</p>
    {!channel ? !error ? <p role="status">{t("owner.feishu.message019")}</p> : null : !channel.configured ? <p>{channel.failure ? t("owner.feishu.message020") : t("owner.feishu.message021")}{t("owner.feishu.message022")}</p> : <>
      <p>{t("owner.feishu.message023")}{channel.app_id} {t("owner.feishu.message024")}{channel.tenant} · {channel.connection}{channel.failure ? ` · ${channel.failure}` : ""}</p><p>{t("owner.feishu.message025")}</p>
      <button className="btn" disabled={busy} onClick={() => void mutate({ action: "enable", enabled: !channel.enabled })}>{channel.enabled ? t("owner.feishu.message026") : t("owner.feishu.message027")}</button>
      <ul className="activity-list">{channel.bindings.map(binding => { const pairing = channel.pending_pairings.find(row => row.binding === binding.id); return <li key={binding.id}><h2>{t("owner.feishu.message028")}{binding.actor}</h2><p>{t("owner.feishu.message029")}{binding.chat} {t("owner.feishu.message030")}{binding.device}</p><p>{t("owner.feishu.message031")}{binding.state} {t("owner.feishu.message032")}{binding.subscribed ? t("owner.feishu.message033") : t("owner.feishu.message034")}</p>{binding.state === "active" ? <button className="btn" disabled={busy} onClick={() => void mutate({ action: "revoke", binding: binding.id })}>{t("owner.feishu.message035")}</button> : pairing ? <Approval key={pairing.code} binding={binding} code={pairing.code} choices={choices} busy={busy} approve={body => void mutate(body)} /> : null}</li>; })}</ul>
      {!channel.enabled ? <section><h2>{t("owner.feishu.message036")}</h2>{channel.recovery.outbox.map(row => <p key={row.id}><button className="btn" disabled={busy} onClick={() => setRecovery({ text: t("owner.feishu.message037", { p0: row.id }), body: { action: "abandon_outbox", id: row.id } })}>{t("owner.feishu.message038")}{row.id}（{row.state}）</button></p>)}{channel.recovery.inbox.map(row => <p key={row.id}><button className="btn" disabled={busy} onClick={() => setRecovery({ text: t("owner.feishu.message039", { p0: row.message }), body: { action: "discard_inbox", id: row.id } })}>{t("owner.feishu.message040")}{row.message}</button></p>)}{channel.faults.length ? <button className="btn" disabled={busy} onClick={() => setRecovery({ text: t("owner.feishu.message041"), body: { action: "acknowledge_gap" } })}>{t("owner.feishu.message042")}</button> : null}</section> : null}
      {recovery ? <section aria-label={t("owner.feishu.message043")}><p>{recovery.text}</p><button className="btn primary" disabled={busy} onClick={() => void mutate(recovery.body)}>{t("owner.feishu.message044")}</button><button className="btn" onClick={() => setRecovery(null)}>{t("owner.feishu.message045")}</button></section> : null}
      <p>{t("owner.feishu.message046")}{channel.outbox.map(row => `${row.state} ${row.count}`).join(" · ") || t("owner.feishu.message047")}{t("owner.feishu.message048")}</p>
    </>}
  </section>;
}
