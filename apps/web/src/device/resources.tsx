import { t } from "../shared/i18n.js";
import { useEffect, useRef, useState } from "react";
import type { DeviceClient } from "@anyvia/client";
import { validR6Contract } from "@anyvia/contracts/browser/r6";
import type { SyncItem } from "@anyvia/client";

import type { SourceObservation as Source, UsageView as Usage } from "@anyvia/contracts/resources";

const statuses: Record<string, string> = { running: t("device.resources.message001"), needs_attention: t("device.resources.message002"), idle: t("device.resources.message003"), completed: t("device.resources.message004"), failed: t("device.resources.message005"), unknown: t("device.resources.message006") };
function SourceCard({ source }: { source: Source }) { return <article><h2>{source.title || source.native_id}</h2><p>{source.availability === "healthy" ? statuses[source.status] ?? source.status : t("device.resources.message015")} · {source.availability}</p>{source.availability !== "healthy" ? <p>{t("device.resources.message016")}{statuses[source.status] ?? source.status}；{source.reason === "expired" ? t("device.resources.expired", { p0: source.status === "needs_attention" ? 30 : 5 }) : source.reason ?? t("device.resources.message017")}</p> : null}{source.parent_native_id ? <p>{t("device.resources.message018")}{source.parent_native_id}</p> : null}<p className="activity-meta">{source.source_id} · {source.instance_id} · {source.host_id}</p><p>{t("device.resources.message019")}<time dateTime={source.received_at}>{new Date(source.received_at).toLocaleString()}</time></p></article>; }
function sourceKey(source: Source, nativeId = source.native_id): string { return JSON.stringify([source.source_id, source.instance_id, source.host_id, nativeId]); }
function SourceGroups({ sources }: { sources: Source[] }) {
  const byKey = new Map(sources.map(source => [sourceKey(source), source])), groups = new Map<string, { parent: Source; children: Source[] }>();
  const rank = (source: Source) => source.availability !== "healthy" ? 3 : ({ needs_attention: 0, running: 1, completed: 2, failed: 3, idle: 3, unknown: 3 }[source.status] ?? 3);
  const sort = (a: Source, b: Source) => rank(a) - rank(b) || b.source_observed_at.localeCompare(a.source_observed_at);
  for (const source of sources) {
    let parent = source; const seen = new Set<string>();
    while (parent.parent_native_id) {
      const key = sourceKey(parent); if (seen.has(key)) { parent = source; break; } seen.add(key);
      const next = byKey.get(sourceKey(parent, parent.parent_native_id)); if (!next) break; parent = next;
    }
    const key = sourceKey(parent), group = groups.get(key) ?? { parent, children: [] };
    if (sourceKey(source) !== key) group.children.push(source); groups.set(key, group);
  }
  const ordered = [...groups.values()].map(group => ({ ...group, rank: Math.min(...[group.parent, ...group.children].map(rank)),
    observed: [group.parent, ...group.children].reduce((latest, source) => source.source_observed_at > latest ? source.source_observed_at : latest, group.parent.source_observed_at),
  })).sort((a, b) => a.rank - b.rank || b.observed.localeCompare(a.observed));
  return <><p>{t("device.resources.counts", { p0: sources.filter(row => row.availability === "healthy" && row.status === "running").length, p1: sources.filter(row => row.availability === "healthy" && row.status === "needs_attention").length, p2: sources.filter(row => row.availability !== "healthy").length })}</p>{!sources.length ? <p>{t("device.resources.message014")}</p> : <ul className="activity-list">{ordered.map(group => <li key={sourceKey(group.parent)}>{group.children.length ? <details><summary>{group.parent.title || group.parent.native_id} · {t("device.resources.children", { p0: group.children.length })}</summary><SourceCard source={group.parent} /><ul>{group.children.sort(sort).map(child => <li key={sourceKey(child)}><SourceCard source={child} /></li>)}</ul></details> : <SourceCard source={group.parent} />}</li>)}</ul>}</>;
}
export function Resources({ items, kind }: { items: SyncItem[]; kind: "source" | "usage" }) {
  const rows = items.filter(item => item.kind === kind);
  const schema = kind === "source" ? "source-observation" : "usage-view";
  if (!rows.every(item => validR6Contract(schema, item.value))) return <section><h1>{kind === "source" ? t("device.resources.message007") : t("device.resources.message008")}</h1><p role="alert">{t("device.resources.message009")}</p></section>;
  return <section><h1>{kind === "source" ? t("device.resources.message010") : t("device.resources.message011")}</h1><p>{kind === "source" ? t("device.resources.message012") : t("device.resources.message013")}</p>
    {kind === "source" ? <SourceGroups sources={rows.map(item => item.value as Source)} /> : !rows.length ? <p>{t("device.resources.message014")}</p> : <ul className="activity-list">{rows.map(item => {
      const usage = item.value as Usage;
      return <li key={item.id}><h2>{usage.provider} · {usage.account_label || usage.account}</h2><p>{usage.window}</p><strong>{usage.value === null ? t("device.resources.message020") : usage.window.startsWith("money:") ? `${usage.window.endsWith(":usd") ? "$" : "¥"}${usage.value.toFixed(2)}` : usage.metric === "token_count" ? `${usage.value.toLocaleString()} token` : t("device.resources.message021", { p0: usage.value })}</strong>
        {usage.stale ? <p>{t("device.resources.message022")}</p> : null}<p className="activity-meta">{t("device.resources.message023")}<time dateTime={usage.observed_at}>{new Date(usage.observed_at).toLocaleString()}</time></p><p>{usage.resets_at ? t("device.resources.message024", { p0: new Date(usage.resets_at).toLocaleString() }) : t("device.resources.message025")}</p></li>;
    })}</ul>}
  </section>;
}

export function SourcePanel({ client }: { client: DeviceClient }) {
  const [items, setItems] = useState<SyncItem[]>([]), [error, setError] = useState(""), [revision, setRevision] = useState(0), [granted, setGranted] = useState<boolean | null>(null);
  const epoch = useRef(0);
  useEffect(() => {
    const generation = ++epoch.current; let pending = false;
    const refresh = async () => {
      if (pending || document.hidden) return; pending = true;
      try { const response = await client.sources(); if (generation !== epoch.current) return;
        setGranted(response.granted); setItems(response.observations.map((value, index) => ({ kind: "source", id: String(index), value }))); setError("");
      } catch (error) { if (generation === epoch.current) { setItems([]); setError(error instanceof Error ? error.message : t("device.resources.message026")); } }
      finally { pending = false; }
    };
    void refresh(); const timer = setInterval(() => void refresh(), 60000); document.addEventListener("visibilitychange", refresh);
    return () => { epoch.current++; clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [client, revision]);
  return <><button className="btn" onClick={() => setRevision(value => value + 1)}>{t("device.resources.message027")}</button><p role="alert">{error}</p>{granted === false ? <p>{t("device.resources.ungranted")}</p> : null}<Resources items={items} kind="source" /></>;
}
