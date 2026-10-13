const node = (tag, text, className) => {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
};
const count = (value) => value === null ? "未知" : Number(value).toLocaleString();
function money(value) {
  if (value === null) return "未知";
  const micro = BigInt(value);
  return `$${(micro / 1000000n).toLocaleString()}.${String(micro % 1000000n).padStart(6, "0").replace(/0{1,4}$/, "")}`;
}

export function mountConsumption(access) {
  const status = document.querySelector("#consumption-status");
  const list = document.querySelector("#consumption-list");
  const range = document.querySelector("#consumption-days");
  let request = 0, controller = null;
  const clear = (message = "连接后可读取 AI 消耗") => {
    request++; controller?.abort(); controller = null;
    list.replaceChildren(); status.textContent = message;
  };
  function render(facts) {
    list.replaceChildren();
    for (const fact of facts) {
      const card = node("article", undefined, "setcard consumption-card");
      card.append(node("h3", fact.tool === "codex" ? "Codex" : "Claude Code"));
      card.append(node("p", `本机原生日志 · ${fact.from} 至 ${fact.to}（结束日不含） · ${fact.time_zone}`, "section-note"));
      if (fact.state === "initializing") card.append(node("p", "正在读取来源，尚无观测数据。", "section-note"));
      if (fact.failure) card.append(node("p", "来源读取失败，请检查网关中的采集配置；已有数据保留。", "consumption-warning"));
      if (fact.stale && fact.observed_at) card.append(node("p", "历史采样已过期，不能代表当前消耗。", "consumption-warning"));
      const metrics = node("dl", undefined, "consumption-metrics");
      for (const [label, value] of [["已观测 token", count(fact.summary.total_tokens)],
        ["输入（含缓存）", count(fact.summary.input_tokens)], ["输出", count(fact.summary.output_tokens)],
        ["USD 参考小计", money(fact.summary.reference_cost_microusd)]]) {
        const item = node("div"); item.append(node("dt", label), node("dd", value)); metrics.append(item);
      }
      card.append(metrics);
      const incomplete = fact.requested_range_coverage.cost !== "complete";
      card.append(node("p", incomplete
        ? "仅汇总已计价记录；所选日期的计价覆盖未完整确认。缺失日期与金额不按零计算。"
        : "按来源牌价估算；不是实际账单、订阅费用或剩余额度。", "section-note"));
      if (fact.source_coverage.cost === "partial") card.append(node("p", "来源历史中存在未计价或估算记录。", "section-note"));
      card.append(node("p", "历史完整性未知；金额不代表实际账单，输入缓存与输出推理不重复相加。", "section-note"));
      if (fact.observed_at) card.append(node("p", `来源采样：${new Date(fact.observed_at).toLocaleString()}；最近成功读取：${new Date(fact.last_success_at).toLocaleString()}`, "section-note"));
      const details = node("details", undefined, "consumption-daily");
      details.append(node("summary", `按日记录（${fact.days.length} 个有记录日）`));
      const table = node("table");
      table.append(node("caption", "已观测日统计；缺失日不代表零消耗。"));
      const head = node("tr");
      for (const label of ["日期", "Token", "日用量", "USD 参考小计"]) head.append(node("th", label));
      const thead = node("thead"); thead.append(head); table.append(thead);
      const tbody = node("tbody"); const max = Math.max(1, ...fact.days.map((day) => day.total_tokens ?? 0));
      for (const day of [...fact.days].reverse()) {
        const tr = node("tr"); tr.append(node("td", day.day), node("td", count(day.total_tokens)));
        const bar = node("td");
        if (day.total_tokens !== null) {
          const meter = node("meter"); meter.min = 0; meter.max = max; meter.value = day.total_tokens;
          meter.setAttribute("aria-label", `${day.day} ${count(day.total_tokens)} token`); bar.append(meter);
        }
        tr.append(bar, node("td", money(day.reference_cost_microusd))); tbody.append(tr);
      }
      table.append(tbody); details.append(table); card.append(details); list.append(card);
    }
  }
  async function refresh() {
    if (!access.visible()) return;
    if (!access.allowed()) { clear("此设备尚未获 AI 消耗授权。请在设备管理中配置消耗权限与来源范围。"); return; }
    const identity = access.identity();
    controller?.abort(); controller = new AbortController(); const sequence = ++request;
    const current = () => sequence === request && access.visible() && access.current(identity);
    status.textContent = "正在读取最近采样…";
    try {
      const response = await fetch(`/v2/consumption?days=${range.value}`, {
        headers: { ...access.headers(), "Octoooo-Consumption-Version": "1" }, cache: "no-store", signal: controller.signal,
      });
      if (!current()) return;
      if (!response.ok) { clear(response.status === 403 || response.status === 401 ? "当前授权已失效，请由 owner 核对设备与来源权限。" : "暂时无法读取 AI 消耗，请稍后刷新。"); return; }
      const data = await response.json();
      if (!current()) return;
      render(data.facts);
      status.textContent = !data.configured ? "尚未连接消耗来源。" : !data.facts.length ? "尚未授权消耗来源。" : "各来源分别展示，不相加；刷新只读取最近采样。";
    } catch {
      if (current()) clear("无法读取 AI 消耗，请检查连接后刷新。");
    }
  }
  range.addEventListener("change", () => { clear(); void refresh(); });
  document.querySelector("#consumption-refresh").addEventListener("click", () => void refresh());
  setInterval(() => { if (!document.hidden && access.visible()) void refresh(); }, 60_000);
  return { clear, refresh };
}
