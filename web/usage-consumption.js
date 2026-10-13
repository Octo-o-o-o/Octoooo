import { gatewayUrl } from "./gateway-url.js";
const node = (tag, text, className) => {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
};
const count = (value) => value === null || value === undefined ? "—" : Number(value).toLocaleString();
function money(value) {
  if (value === null || value === undefined) return "—";
  const micro = BigInt(value);
  return `$${(micro / 1000000n).toLocaleString()}.${String(micro % 1000000n).padStart(6, "0").replace(/0{1,4}$/, "")}`;
}
const toolName = (tool) => ({
  codex: "Codex", claude: "Claude", cursor: "Cursor", antigravity: "Antigravity",
  grok: "Grok", zcode: "Zcode", kimi: "Kimi", devin: "Devin", opencode: "OpenCode",
}[tool] ?? tool.replace(/(^|-)([a-z])/g, (_match, separator, char) => `${separator ? " " : ""}${char.toUpperCase()}`));
function shiftDay(day, delta) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
function project(facts, tool) {
  const chosen = tool === "all" ? facts : facts.filter((fact) => fact.tool === tool);
  const end = chosen.map((fact) => fact.to).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)).sort().at(-1);
  const slots = end ? Array.from({ length: 30 }, (_, index) => shiftDay(end, index - 30)) : [];
  const series = slots.map((day) => {
    let tokens = null, cost = null;
    for (const fact of chosen) for (const row of fact.days ?? []) if (row.day === day) {
      if (row.total_tokens !== null) tokens = (tokens ?? 0) + row.total_tokens;
      if (row.reference_cost_microusd !== null) cost = (cost ?? 0n) + BigInt(row.reference_cost_microusd);
    }
    return { day, tokens, cost };
  });
  return { series, today: series.at(-1) ?? { day: "", tokens: null, cost: null } };
}
const monthDay = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day ?? "") ? `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}` : "";
function svg(name, attrs = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}
function compactToken(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  const unit = n >= 1e9 ? [1e9, "B"] : n >= 1e6 ? [1e6, "M"] : n >= 1e3 ? [1e3, "K"] : [1, ""];
  return unit[0] === 1 ? String(Math.round(n)) : `${(n / unit[0]).toFixed(n / unit[0] >= 10 ? 0 : 1)}${unit[1]}`;
}
function plot(series, focus, onPick) {
  const width = 640, height = 268, top = 28, bottom = 28, left = 72, right = 84;
  const inner = height - top - bottom;
  const count = Math.max(series.length, 1);
  const step = (width - left - right) / count;
  const tokenMax = Math.max(1, ...series.map((row) => row.tokens ?? 0));
  const moneyMax = Math.max(1, ...series.map((row) => Number(row.cost ?? 0)));
  const yOf = (value, max) => top + inner - value / max * (inner - 4);
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, class: "consumption-plot", role: "img", "aria-label": "30 日 Token 柱状与金额折线，点击某一天查看当天两个数字" });
  const tokenLegend = svg("text", { x: left + 22, y: 16, class: "legend" });
  const moneyLegend = svg("text", { x: left + 112, y: 16, class: "legend" });
  tokenLegend.textContent = "Token";
  moneyLegend.textContent = "金额";
  root.append(svg("rect", { x: left, y: 6, width: 14, height: 10, rx: 2, class: "token-bar" }), tokenLegend);
  root.append(svg("line", { x1: left + 86, y1: 11, x2: left + 106, y2: 11, class: "money-line" }), moneyLegend);
  [tokenMax, tokenMax / 2, 0].forEach((value, index) => {
    const y = top + index * inner / 2;
    root.append(svg("line", { x1: left, y1: y, x2: width - right, y2: y, class: "grid" }));
    const tokenLabel = svg("text", { x: left - 8, y: y + 4, class: "y-token", "text-anchor": "end" });
    tokenLabel.textContent = index === 2 ? "0" : compactToken(value);
    const moneyLabel = svg("text", { x: width - right + 8, y: y + 4, class: "y-money" });
    moneyLabel.textContent = index === 2 ? "$0" : money(String(BigInt(Math.round(moneyMax / (index === 0 ? 1 : 2)))));
    root.append(tokenLabel, moneyLabel);
  });
  series.forEach((row, index) => {
    if (row.tokens === null) return;
    const bar = Math.max(3, row.tokens / tokenMax * (inner - 4));
    const bw = Math.max(2, step * 0.46);
    const rect = svg("rect", { x: left + index * step + (step - bw) / 2, y: top + inner - bar, width: bw, height: bar, rx: 2, class: "token-bar" });
    if (focus >= 0 && index !== focus) rect.setAttribute("opacity", "0.35");
    root.append(rect);
  });
  let path = null;
  series.forEach((row, index) => {
    if (row.cost === null) { path = null; return; }
    const x = left + (index + 0.5) * step;
    const y = yOf(Number(row.cost), moneyMax);
    if (!path) { path = svg("path", { d: `M ${x} ${y}`, class: "money-line" }); root.append(path); }
    else path.setAttribute("d", `${path.getAttribute("d")} L ${x} ${y}`);
    root.append(svg("circle", { cx: x, cy: y, r: index === focus ? 5 : 3.2, class: "money-dot" }));
  });
  if (focus >= 0 && focus < series.length) {
    const row = series[focus];
    const x = left + (focus + 0.5) * step;
    root.append(svg("line", { x1: x, y1: top, x2: x, y2: top + inner, class: "cursor" }));
    const caption = monthDay(row.day) || "当天";
    const tokenText = count(row.tokens);
    const moneyText = money(row.cost?.toString() ?? null);
    const tipWidth = Math.min(width - left - right, Math.max(150, (caption.length + tokenText.length + moneyText.length) * 7 + 28));
    const tipX = Math.min(Math.max(left, x - tipWidth / 2), width - right - tipWidth);
    root.append(svg("rect", { x: tipX, y: top + 8, width: tipWidth, height: 46, rx: 12, class: "tip" }));
    const date = svg("text", { x: tipX + 12, y: top + 24, class: "tip-date" });
    const tokenTip = svg("text", { x: tipX + 12, y: top + 44, class: "tip-token" });
    const moneyTip = svg("text", { x: tipX + tipWidth / 2, y: top + 44, class: "tip-money" });
    date.textContent = caption;
    tokenTip.textContent = tokenText;
    moneyTip.textContent = moneyText;
    root.append(date, tokenTip, moneyTip);
  }
  const marks = [0, Math.floor((series.length - 1) / 2), series.length - 1].filter((value, index, all) => value >= 0 && all.indexOf(value) === index);
  marks.forEach((slot, index) => {
    const label = monthDay(series[slot]?.day) || (slot === 0 ? "30日前" : slot === series.length - 1 ? "今天" : "15日前");
    const text = svg("text", { y: height - 8, class: "axis", "text-anchor": index === 0 ? "start" : index === marks.length - 1 ? "end" : "middle" });
    text.setAttribute("x", index === 0 ? left : index === marks.length - 1 ? width - right : left + (width - left - right) / 2);
    text.textContent = label;
    root.append(text);
  });
  root.addEventListener("click", (event) => {
    const bounds = root.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width * width;
    if (x < left || x > width - right) return;
    onPick(Math.min(series.length - 1, Math.max(0, Math.floor((x - left) / step))));
  });
  return root;
}

export function mountConsumption(access) {
  const status = document.querySelector("#consumption-status");
  const list = document.querySelector("#consumption-list");
  const sources = document.querySelector("#consumption-sources");
  let request = 0, controller = null, selected = "all", focus = -1, latest = [];
  const clear = (message = "连接后可读取") => {
    request++; controller?.abort(); controller = null; latest = [];
    list.replaceChildren(); sources.replaceChildren(); status.textContent = message;
  };
  function render(facts) {
    latest = facts;
    const tools = [...new Set(facts.map((fact) => fact.tool))];
    if (selected !== "all" && !tools.includes(selected)) selected = "all";
    sources.replaceChildren();
    for (const id of ["all", ...tools]) {
      const button = node("button", id === "all" ? "全部" : toolName(id));
      button.type = "button";
      button.setAttribute("aria-pressed", String(selected === id));
      button.addEventListener("click", () => { selected = id; focus = -1; render(latest); });
      sources.append(button);
    }
    const chosen = selected === "all" ? facts : facts.filter(fact => fact.tool === selected);
    const calendars = [...new Set(chosen.map(fact => `${fact.time_zone ?? "未知时区"} / ${fact.day_boundary ?? "00:00"}`))];
    const notes = [`统计日界：${calendars.join("；")}`];
    if (chosen.some(fact => fact.failure)) notes.push("来源读取失败，显示历史采样");
    if (chosen.some(fact => fact.stale)) notes.push("数据已过期，请核对采样时间");
    if (chosen.some(fact => fact.source_coverage?.cost !== "complete")) notes.push("金额仅含已计价部分，缺失保持未知");
    if (calendars.length > 1) notes.push("日界不一致，仅按日期标签汇总，不代表统一24小时");
    status.textContent = notes.join(" · ");
    const view = project(facts, selected);
    list.replaceChildren();
    const card = node("article", undefined, "consumption-card");
    const figures = node("div", undefined, "consumption-figures");
    for (const [label, value] of [["最近统计日 · Token", count(view.today.tokens)], ["最近统计日 · 参考金额", money(view.today.cost?.toString() ?? null)]]) {
      const item = node("div"); item.append(node("small", label), node("strong", value)); figures.append(item);
    }
    if (focus >= view.series.length) focus = -1;
    card.append(figures, plot(view.series, focus, (index) => { focus = focus === index ? -1 : index; render(latest); }));
    list.append(card);
  }
  async function refresh() {
    if (!access.visible()) return;
    if (!access.allowed()) { clear("此设备尚未获 AI 消耗授权。请在设备管理中配置消耗权限与来源范围。"); return; }
    const identity = access.identity();
    controller?.abort(); controller = new AbortController(); const sequence = ++request;
    const current = () => sequence === request && access.visible() && access.current(identity);
    status.textContent = "";
    try {
      const response = await fetch(gatewayUrl("/v2/consumption?days=30"), {
        headers: { ...access.headers(), "Octoooo-Consumption-Version": "1" }, cache: "no-store", signal: controller.signal,
      });
      if (!current()) return;
      if (!response.ok) { clear(response.status === 403 || response.status === 401 ? "当前授权已失效，请由 owner 核对设备与来源权限。" : "暂时无法读取"); return; }
      const data = await response.json();
      if (!current()) return;
      if (!data.configured) { clear("尚未连接消耗来源"); return; }
      if (!data.facts.length) { clear("尚未授权消耗来源"); return; }
      render(data.facts);
    } catch {
      if (current()) clear("无法读取，请检查连接后刷新");
    }
  }
  document.querySelector("#consumption-refresh").addEventListener("click", () => void refresh());
  setInterval(() => { if (!document.hidden && access.visible()) void refresh(); }, 60_000);
  return { clear, refresh };
}
