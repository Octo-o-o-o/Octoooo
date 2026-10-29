import { createHash } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import type { UsageFact, UsageView, SourceHealth } from "@anyvia/contracts/resources";
import type { QuotaWindowRow } from "../domain/quota.js";
import type { UsageRepository, UsageAuthorization } from "../ports/repository.js";
import type { MoneyAmount } from "../domain/official-quota.js";
import { priority, METRICS, subscriptionUsageProvider, usageKey, displayAccountLabel, latestByProviderStamp, opaqueAccountText } from "../domain/facts.js";
export class UsageFacts {
  constructor(private readonly repository: UsageRepository) {}
  health(observer: string, status: SourceHealth): void {
    if (!Object.hasOwn(priority, observer)) throw new ApplicationError("用量来源不受支持");
    this.repository.setHealth(observer, status, new Date().toISOString());
  }
  healthStatus(): Array<{ observer: string; status: SourceHealth; updated_at: string }> { return this.repository.health(); }
  ingest(fact: UsageFact): void {
    if (fact.metric === "token_count" && subscriptionUsageProvider(fact.provider)) return;
    if (!Object.hasOwn(priority, fact.observer) || !METRICS.has(fact.metric) ||
        [fact.provider, fact.account, fact.window].some((value) => typeof value !== "string" || value.length < 1 || value.length > 512) ||
        !Number.isFinite(Date.parse(fact.observed_at)) || !Number.isFinite(Date.parse(fact.received_at)) ||
        !(fact.value === null || (Number.isFinite(fact.value) && fact.value >= 0))) throw new ApplicationError("用量事实无效");
    const normalized = { ...fact, observed_at: new Date(fact.observed_at).toISOString(), received_at: new Date(fact.received_at).toISOString() };
    if (Date.parse(normalized.observed_at) > Date.parse(normalized.received_at) + 60000) throw new ApplicationError("用量观测时间来自未来");
    const previous = this.repository.sameObservation(usageKey(fact), fact.observer, normalized.observed_at);
    if (previous) {
      const old = previous;
      if (old.value !== fact.value || old.resets_at !== fact.resets_at || old.window_minutes !== fact.window_minutes) {
        throw new ApplicationError("同一用量观测冲突", "conflict");
      }
    }
    this.repository.ingest(usageKey(fact), normalized);
  }
  importLegacy(rows: QuotaWindowRow[], observer: "codexbar-cli" | "provider-api" = "codexbar-cli"): void {
    this.repository.transaction(() => { for (const row of rows) {
      const account_label = displayAccountLabel(row.account, row.provider, row.label);
      const fact: UsageFact & { title?: string } = { provider: row.provider, account: row.account,
      window: row.window_key, metric: "used_percent", observer, observed_at: row.sampled_at,
      received_at: row.received_at, value: row.used_percent, resets_at: row.resets_at, window_minutes: row.window_minutes,
      ...(account_label ? { account_label } : {}) };
      if (row.provider === "claude" && row.title) fact.title = row.title;
      this.ingest(fact);
    } });
  }
  forgetExcept(rows: QuotaWindowRow[]): void {
    if (rows.length === 0) return;
    const providers = new Set(rows.map((row) => row.provider));
    const keep = new Set(rows.map((row) => usageKey({
      provider: row.provider, account: row.account, window: row.window_key, metric: "used_percent",
    })));
    const existing = this.repository.rows();
    for (const row of existing) {
      const fact = row.fact;
      if (fact.metric === "token_count") continue;
      if (providers.has(fact.provider) && !keep.has(row.key)) this.repository.delete(row.key);
    }
  }
  replaceAmounts(providers: readonly string[], amounts: readonly MoneyAmount[], observedAt: string): void {
    const refresh = new Set(providers);
    for (const row of this.repository.rows()) {
      const fact = row.fact;
      if (refresh.has(fact.provider) && fact.window.startsWith("money:")) this.repository.delete(row.key);
    }
    for (const amount of amounts) {
      const fact: UsageFact & { title?: string } = {
        provider: amount.provider, account: amount.account, window: amount.window, metric: "token_count",
        observer: "provider-api", observed_at: observedAt, received_at: observedAt, value: amount.value,
        resets_at: null, window_minutes: amount.windowMinutes, account_label: amount.label, title: amount.title,
      };
      this.ingest(fact);
    }
  }
  forgetSubscriptionTokens(): void {
    const existing = this.repository.rows();
    for (const row of existing) {
      const fact = row.fact;
      if (fact.metric === "token_count" && subscriptionUsageProvider(fact.provider)) this.repository.delete(row.key);
    }
  }
  compactToLatestSample(): void {
    this.repository.transaction(() => {
      const windows = latestByProviderStamp(
        this.repository.quotaWindows(),
        (row) => `${row.provider}\0${row.account}`,
        (row) => row.sampled_at,
      );
      const keepWindows = new Set(windows.map((row) => `${row.provider}\0${row.account}\0${row.window_key}`));
      for (const row of this.repository.quotaWindows()) {
        if (!keepWindows.has(`${row.provider}\0${row.account}\0${row.window_key}`)) {
          this.repository.deleteQuotaWindow(row.provider, row.account, row.window_key);
        }
      }
      const keepKeys = new Set(this.list().map((view) => usageKey(view)));
      const keys = this.repository.rows();
      for (const row of keys) {
        if (!keepKeys.has(row.key)) this.repository.delete(row.key);
      }
    });
  }
  forDevice(deviceId: string, authorization: UsageAuthorization, now = Date.now()): Array<{ id: string; value: UsageView }> {
    if (!authorization.active(deviceId)) return [];
    const device = this.repository.device(deviceId)!;
    const restricted = device.presentation_cap !== "full" || device.auth_class !== "strong" || device.occasion !== "work" ||
      device.form_factor === "wearable" || authorization.description(deviceId).parent_id !== null;
    const quotaLabels = new Map(
      this.repository.quotaWindows().map((row) => [`${row.provider}\0${row.account}`, row.label] as const),
    );
    return this.list(now).flatMap((value) => {
      const id = usageKey(value);
      if (!authorization.quotaAllowed(deviceId, id)) return [];
      const quotaLabel = quotaLabels.get(`${value.provider}\0${value.account}`) ?? "";
      const derived = displayAccountLabel(value.account, value.provider, quotaLabel);
      const stored = value.account_label && !opaqueAccountText(value.account_label) && !opaqueAccountText(value.account)
        ? value.account_label : "";
      const account_label = derived || stored;
      const payload: UsageView = restricted
        ? { ...value, account: createHash("sha256").update(`${value.provider}:${value.account}`).digest("hex") }
        : { ...value };
      if (account_label) payload.account_label = account_label;
      else delete payload.account_label;
      return [{ id, value: payload }];
    });
  }
  list(now = Date.now()): UsageView[] {
    const rows = this.repository.rows();
    const groups = new Map<string, UsageFact[]>();
    for (const row of rows) {
      const facts = groups.get(row.key) ?? [];
      facts.push(row.fact);
      groups.set(row.key, facts);
    }
    const moneyProviders = new Set<string>();
    for (const facts of groups.values()) {
      if (facts.some((fact) => fact.window.startsWith("money:"))) moneyProviders.add(facts[0]!.provider);
    }
    for (const [key, facts] of groups) {
      if (facts.some((fact) => moneyProviders.has(fact.provider) && (fact.window === "token:24h" || fact.window === "token:7d"))) groups.delete(key);
    }
    const fresh = (fact: UsageFact): boolean => {
      const observedAt = Date.parse(fact.observed_at);
      if (!(now >= observedAt && now - observedAt <= 300000)) return false;
      if (fact.resets_at === null) return true;
      const resetsAt = Date.parse(fact.resets_at);
      return !(observedAt < resetsAt && now >= resetsAt);
    };
    const merged = [...groups.values()].map((facts) => {
      facts.sort((a, b) => {
        const aFresh = fresh(a);
        const bFresh = fresh(b);
        return Number(bFresh) - Number(aFresh)
          || (priority[b.observer]! - priority[a.observer]!)
          || b.observed_at.localeCompare(a.observed_at)
          || a.observer.localeCompare(b.observer);
      });
      const selected = facts[0]!;
      return { ...selected, stale: !fresh(selected),
        conflict: facts.some((fact) => fact.observed_at === selected.observed_at && fact.value !== selected.value),
        observers: facts.map((fact) => fact.observer).sort() };
    });
    return latestByProviderStamp(merged, (view) => `${view.provider}\0${view.account}\0${view.metric}`, (view) => view.observed_at)
      .filter((view) => view.metric !== "token_count" || !subscriptionUsageProvider(view.provider));
  }
}
