import { t } from "../shared/i18n.js";
import { AgentMark } from "../shared/agent-mark.js";
import { useEffect, useRef, useState } from "react";
import type { DeviceClient, SyncItem } from "@anyvia/client";
import type { QuotaProjection, UsageView } from "@anyvia/contracts/resources";

function usageWindowText(fact: UsageView): string {
  if (fact.window.startsWith("money:balance:")) return "余额";
  if (fact.window.startsWith("money:today:")) return "今日费用";
  return t("device.usage.message022");
}

function usageValueText(fact: UsageView): string {
  if (fact.value === null) return t("device.usage.message023");
  if (fact.window.startsWith("money:")) {
    const symbol = fact.window.endsWith(":usd") ? "$" : "¥";
    return `${symbol}${fact.value.toFixed(2)}`;
  }
  return `${fact.value.toLocaleString()} token`;
}

function visibleAccount(account: string, label?: string): string {
  const named = label?.trim();
  if (named && !/^[0-9a-f]{64}$/iu.test(named) && named.toLowerCase() !== "default") return named;
  const raw = account.trim();
  if (!raw || raw.toLowerCase() === "default" || /^[0-9a-f]{64}$/iu.test(raw)) return "";
  return raw;
}

export function UsagePanel({ client, items, allowed }: { client: DeviceClient; items: SyncItem[]; allowed: boolean }) {
  const [quota, setQuota] = useState<QuotaProjection | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const live = useRef(true), flight = useRef(false);
  async function refresh() {
    if (!allowed || flight.current) return; flight.current = true; setBusy(true);
    try { const value = await client.quota(); if (live.current) { setQuota(value); setError(""); } }
    catch (error) { if (live.current) { setQuota(null); setError(error instanceof Error ? error.message : t("device.usage.message001")); } }
    finally { flight.current = false; if (live.current) setBusy(false); }
  }
  useEffect(() => { live.current = true; void refresh(); const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 60000); return () => { live.current = false; clearInterval(timer); }; }, [client, allowed]);
  const subscriptions = new Set(["antigravity", "kimi", "glm", "zai", "claude", "codex", "cursor", "grok", "devin"]);
  const tokens = items.filter(item => item.kind === "usage").map(item => item.value as UsageView).filter(fact => fact.metric === "token_count" && !subscriptions.has(fact.provider.toLowerCase()));
  return <section><h1>{t("device.usage.message002")}</h1><p>{t("device.usage.message003")}</p>{!allowed ? <p>{t("device.usage.message004")}</p> : null}<button className="btn" disabled={!allowed || busy} onClick={() => void refresh()}>{t("device.usage.message005")}</button>
    {quota ? <><p>{quota.sampler.configured ? t("device.usage.message006", { p0: Math.round(quota.sampler.interval_ms / 60000) }) : t("device.usage.message007")} · {quota.sampler.last_success_at ? t("device.usage.message008", { p0: new Date(quota.sampler.last_success_at).toLocaleString() }) : t("device.usage.message009")}</p>{quota.sampler.last_error ? <p role="status">{quota.sampler.last_error}</p> : null}
      {!quota.accounts.length ? <p>{t("device.usage.message010")}</p> : null}<ul className="usage-grid">{quota.accounts.map(account => { const acct = visibleAccount(account.account); const windows = account.windows.slice(0, 2); return <li className="usage-card" key={`${account.provider}:${account.account}`}><div className="usage-card-head"><AgentMark provider={account.provider} label={account.label} size={22} /><h2>{account.label}{acct ? ` · ${acct}` : ""}</h2></div><div className="usage-card-body">{windows.map(window => <section className="usage-window" key={window.key}><div className="usage-window-head"><h3>{window.title || window.key}</h3><strong>{window.used_percent === null ? t("device.usage.message011") : t("device.usage.message012", { p0: window.used_percent })}</strong></div><div className={`usage-meter${window.used_percent === null ? " is-empty" : ""}`} aria-hidden="true">{window.used_percent !== null ? <span style={{ width: `${Math.max(0, Math.min(100, window.used_percent))}%` }} /> : null}</div><p className="usage-stale-line">{window.stale || !quota.sampler.configured ? t("device.usage.message013") : "\u00a0"}</p><p>{window.window_minutes === null ? t("device.usage.message014") : t("device.usage.message015", { p0: window.window_minutes })}</p><p>{t("device.usage.message016")}{new Date(window.sampled_at).toLocaleString()}</p><p>{t("device.usage.message017")}{new Date(window.received_at).toLocaleString()}</p><p>{window.resets_at ? t("device.usage.message018", { p0: new Date(window.resets_at).toLocaleString() }) : t("device.usage.message019")}</p><p>{t("device.usage.message020")}{window.confidence ?? t("device.usage.message021")}</p></section>)}</div></li>; })}</ul></> : null}
    {tokens.length ? <ul className="usage-grid usage-grid-tokens">{tokens.map(fact => { const acct = visibleAccount(fact.account, fact.account_label); return <li className="usage-card usage-card-token" key={`${fact.provider}:${fact.account}:${fact.window}`}><div className="usage-card-head"><AgentMark provider={fact.provider} label={fact.provider} size={22} /><h2>{fact.provider}{acct ? ` · ${acct}` : ""}</h2></div><p>{usageWindowText(fact)}</p><p><strong>{usageValueText(fact)}</strong></p>{fact.conflict ? <p>{t("device.usage.message024")}</p> : null}{fact.stale ? <p>{t("device.usage.message025")}</p> : null}<p>{t("device.usage.message026")}{new Date(fact.observed_at).toLocaleString()}</p></li>; })}</ul> : null}<p role="alert">{error}</p>
  </section>;
}
