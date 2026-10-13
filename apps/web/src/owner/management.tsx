import { t } from "../shared/i18n.js";
import { useEffect, useRef, useState } from "react";
import { deviceScopes } from "@anyvia/contracts/types";
import type { OwnerClient } from "./client.js";
interface Grant { source_ids: string[]; activity_ids: string[]; source_keys: string[]; include_history: boolean; all_capabilities?: boolean }
interface ManagedDevice {
  id: string; label: string; role: string; enabled: boolean; revoked_at: string | null; scopes: string[];
  authorization: { binding_id: string; generation: number; grant: Grant; parent_id: string | null };
}
interface Management {
  devices: ManagedDevice[]; providers: Array<{ id: string }>;
  sources: Array<{ key: string; identity: { source_id: string }; enabled: boolean }>;
  consumption_keys: Array<{ key: string; label?: string }>; usage_keys: Array<{ key: string; label?: string }>;
}
const scopeLabels: Record<string, string> = { "activity:view": t("owner.management.message001"), "activity:read": t("owner.management.message002"), "reply:create": t("owner.management.message003"), "event:create": t("owner.management.message004"), "quota:view": t("owner.management.message005"), "consumption:view": t("owner.management.message006"), "consumption:glance": t("owner.management.message007") };
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");
export function decodeManagement(value: unknown): Management {
  if (!record(value) || !Array.isArray(value.devices) || !Array.isArray(value.providers) || !Array.isArray(value.sources)
    || !Array.isArray(value.consumption_keys) || !Array.isArray(value.usage_keys)) throw Error(t("owner.management.message008"));
  for (const device of value.devices) {
    if (!record(device) || typeof device.id !== "string" || typeof device.label !== "string" || !["surface", "source", "observer"].includes(String(device.role)) || typeof device.enabled !== "boolean"
      || !(device.revoked_at === null || typeof device.revoked_at === "string") || !strings(device.scopes) || !record(device.authorization)) throw Error(t("owner.management.message009"));
    const auth = device.authorization, grant = auth.grant;
    if (typeof auth.binding_id !== "string" || !Number.isSafeInteger(auth.generation) || !record(grant)
      || !strings(grant.source_ids) || !strings(grant.activity_ids) || !strings(grant.source_keys) || typeof grant.include_history !== "boolean"
      || !(grant.all_capabilities === undefined || typeof grant.all_capabilities === "boolean")) throw Error(t("owner.management.message010"));
  }
  if (!value.providers.every(item => record(item) && typeof item.id === "string")
    || !value.sources.every(item => record(item) && typeof item.key === "string" && typeof item.enabled === "boolean" && record(item.identity) && typeof item.identity.source_id === "string")
    || ![...value.consumption_keys, ...value.usage_keys].every(item => record(item) && typeof item.key === "string")) throw Error(t("owner.management.message011"));
  return value as unknown as Management;
}
function DeviceGrant({ device, catalogue, busy, save }: { device: ManagedDevice; catalogue: Management; busy: boolean; save(body: object): void }) {
  const [scopes, setScopes] = useState(device.scopes), [grant, setGrant] = useState(structuredClone(device.authorization.grant));
  const [enabled, setEnabled] = useState(device.enabled);
  function toggle(key: "source_ids" | "source_keys" | "activity_ids", value: string, checked: boolean) {
    setGrant(current => ({ ...current, [key]: checked ? [...new Set([...current[key], value])] : current[key].filter(item => item !== value) }));
  }
  const keys = [...new Map([...catalogue.sources.map(item => ({ key: item.key, label: item.identity.source_id })), ...catalogue.consumption_keys, ...catalogue.usage_keys,
    ...grant.source_keys.map(key => ({ key, label: key }))].map(item => [item.key, item])).values()];
  const sources = [...new Set([...catalogue.providers.map(item => item.id), ...grant.source_ids])];
  return <details><summary>{device.label} · {device.id}</summary><form onSubmit={event => { event.preventDefault(); save({ enabled, scopes, grant, binding_id: device.authorization.binding_id, generation: device.authorization.generation }); }}>
    <fieldset disabled={busy || device.revoked_at !== null}><legend>{t("owner.management.message012")}</legend>
      {device.revoked_at ? <p>{t("owner.management.message013")}</p> : null}
      <label><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />{t("owner.management.message014")}</label>
      {device.authorization.parent_id ? <p>{t("owner.management.message015")}{device.authorization.parent_id}。</p> : null}
      <fieldset><legend>{t("owner.management.message016")}</legend>{deviceScopes.filter(scope => device.role === "source" ? scope === "event:create" : scope !== "event:create").map(scope => <label key={scope}><input type="checkbox" checked={scopes.includes(scope)} onChange={event => setScopes(current => event.target.checked ? [...current, scope] : current.filter(item => item !== scope))} />{scopeLabels[scope]}</label>)}</fieldset>
      <fieldset><legend>{t("owner.management.message017")}</legend><label><input type="checkbox" checked={grant.all_capabilities === true} onChange={event => setGrant(current => ({ ...current, all_capabilities: event.target.checked }))} />{t("owner.management.message018")}</label>
        <label><input type="checkbox" checked={grant.include_history} onChange={event => setGrant(current => ({ ...current, include_history: event.target.checked }))} />{t("owner.management.message019")}</label>
        <h3>{t("owner.management.message020")}</h3>{sources.map(id => <label key={id}><input type="checkbox" checked={grant.source_ids.includes(id)} onChange={event => toggle("source_ids", id, event.target.checked)} />{id}</label>)}
        <h3>{t("owner.management.message021")}</h3>{keys.map(item => <label key={item.key}><input type="checkbox" checked={grant.source_keys.includes(item.key)} onChange={event => toggle("source_keys", item.key, event.target.checked)} />{item.label || item.key}</label>)}
        {grant.activity_ids.length ? <><h3>{t("owner.management.message022")}</h3>{grant.activity_ids.map(id => <label key={id}><input type="checkbox" checked onChange={event => toggle("activity_ids", id, event.target.checked)} />{id}</label>)}</> : null}
      </fieldset><button className="btn primary">{t("owner.management.message023")}</button>
    </fieldset></form></details>;
}
export function Management({ client }: { client: OwnerClient }) {
  const [data, setData] = useState<Management | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const generation = useRef(0);
  async function refresh(epoch: number) { const result = decodeManagement(await client.request("/v2/owner/management")); if (epoch === generation.current) setData(result); }
  useEffect(() => { const epoch = ++generation.current; void refresh(epoch).catch(error => { if (epoch === generation.current) setError(error instanceof Error ? error.message : t("owner.management.message024")); }); return () => { generation.current++; }; }, [client]);
  async function update(path: string, body: object) {
    const epoch = ++generation.current; setBusy(true); setError("");
    try { await client.request(path, { method: "PUT", body: JSON.stringify(body) }); await refresh(epoch); }
    catch (error) { if (epoch === generation.current) { setData(null); setError(error instanceof Error ? error.message : t("owner.management.message025")); } }
    finally { if (epoch === generation.current) setBusy(false); }
  }
  return <section><h1>{t("owner.management.message026")}</h1><p>{t("owner.management.message027")}</p>
    <button className="btn" disabled={busy} onClick={() => { const epoch = ++generation.current; setData(null); setError(""); void refresh(epoch).catch(error => { if (epoch === generation.current) setError(error instanceof Error ? error.message : t("owner.management.message028")); }); }}>{t("owner.management.message029")}</button>
    <p role="alert">{error}</p>{data ? <><h2>{t("owner.management.message030")}</h2>{data.devices.map(device => <DeviceGrant key={`${device.id}:${device.authorization.binding_id}:${device.authorization.generation}:${device.enabled}`} device={device} catalogue={data} busy={busy} save={body => void update(`/v2/owner/management/device/${encodeURIComponent(device.id)}`, body)} />)}
      <h2>{t("owner.management.message031")}</h2>{[...new Map(data.sources.map(source => [source.identity.source_id, source])).values()].map(source => <p key={source.identity.source_id}>{source.identity.source_id} · {source.enabled ? t("owner.management.message032") : t("owner.management.message033")} <button className="btn" disabled={busy} onClick={() => void update(`/v2/owner/management/source/${encodeURIComponent(source.identity.source_id)}`, { enabled: !source.enabled })}>{source.enabled ? t("owner.management.message034") : t("owner.management.message035")}</button></p>)}</> : !error ? <p role="status">{t("owner.management.message036")}</p> : null}
  </section>;
}
