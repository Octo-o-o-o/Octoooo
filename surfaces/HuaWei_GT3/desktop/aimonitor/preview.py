"""466 圆屏预览页。走同一套 /v1 接口。"""

from __future__ import annotations

HTML = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AI Monitor · GT3 只读预览</title>
<style>
  :root {
    --bg: #070807;
    --ink: #f3f6f3;
    --muted: #8d938c;
    --cyan: #3ee0c5;
    --amber: #e6b84d;
    --red: #e25c5c;
    --card: #141814;
    --line: #2a312c;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #111411; color: var(--ink); font-family: "SF Pro Display", "PingFang SC", sans-serif; }
  body { min-height: 100vh; display: flex; flex-direction: column; align-items: center; padding: 28px 16px 48px; }
  h1 { font-size: 18px; font-weight: 560; margin: 0 0 8px; letter-spacing: 0.02em; }
  .banner { max-width: 720px; color: var(--muted); font-size: 13px; line-height: 1.55; text-align: center; margin-bottom: 18px; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; margin-bottom: 18px; }
  select, button, input {
    background: #1b1f1c; color: var(--ink); border: 1px solid var(--line);
    border-radius: 999px; padding: 7px 12px; font: inherit;
  }
  button { cursor: pointer; }
  button:hover { border-color: var(--cyan); }
  .stage { width: 466px; height: 466px; border-radius: 50%; background: #000; box-shadow: 0 0 0 10px #0c0f0c, 0 18px 50px rgba(0,0,0,.45); overflow: hidden; position: relative; }
  .safe { position: absolute; inset: 36px; display: flex; flex-direction: column; align-items: center; text-align: center; }
  .kicker { color: var(--cyan); font-size: 12px; letter-spacing: 0.16em; text-transform: uppercase; }
  .count { font-size: 54px; font-weight: 620; line-height: 1; margin: 8px 0 4px; }
  .title { font-size: 20px; line-height: 1.3; max-width: 320px; }
  .meta, .fresh { color: var(--muted); font-size: 13px; margin-top: 6px; }
  .fresh.stale { color: var(--amber); }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; margin-top: 16px; }
  .cell { background: var(--card); border-radius: 18px; padding: 10px 8px; font-size: 13px; border: 1px solid var(--line); }
  .cell b { display: block; font-size: 15px; margin-bottom: 2px; }
  .list { width: 100%; overflow: auto; flex: 1; }
  .item { background: var(--card); border-radius: 16px; padding: 10px 12px; margin-bottom: 8px; text-align: left; border: 1px solid var(--line); }
  .item .t { font-size: 15px; }
  .item .s { color: var(--muted); font-size: 12px; margin-top: 3px; }
  .chip { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; border: 1px solid var(--line); }
  .chip.need { color: var(--amber); border-color: #6a5420; }
  .chip.live { color: var(--cyan); }
  .chip.bad { color: var(--red); }
  .ring-wrap { width: 168px; height: 168px; position: relative; margin: 6px auto 8px; }
  .ring-wrap svg { transform: rotate(-90deg); }
  .ring-wrap .pct { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 36px; font-weight: 620; }
  .back { position: absolute; top: 18px; left: 50%; transform: translateX(-50%); color: var(--muted); font-size: 12px; cursor: pointer; }
  .hint { margin-top: 18px; color: var(--muted); font-size: 12px; }
</style>
</head>
<body>
  <h1>AI Monitor 只读预览</h1>
  <p class="banner">合成数据，走 <code>/v1</code> 合同。这不是 GT3 真机，也不是 G0 证据。M1 不能从手表回复。</p>
  <div class="row">
    <select id="scenario"></select>
    <button id="reload">刷新</button>
    <button data-go="home">首页</button>
    <button data-go="inbox">待处理</button>
    <button data-go="tasks">任务</button>
    <button data-go="quota">用量</button>
    <button data-go="history">历史</button>
  </div>
  <div class="stage" id="stage"></div>
  <p class="hint" id="status"></p>
<script>
const $ = (id) => document.getElementById(id);
let page = "home";
let detail = null;
let cursor = null;

async function api(path) {
  const res = await fetch(path, { headers: { "Accept": "application/json" } });
  const data = await res.json();
  if (data.type === "error") throw new Error(data.payload.message || data.payload.code);
  return data;
}

function chip(state, label) {
  const cls = state === "waiting_user" || state === "OPEN" ? "need" : (state === "failed" || state === "unavailable" ? "bad" : "live");
  return `<span class="chip ${cls}">${label || state}</span>`;
}

function ring(pct, status) {
  const shown = (pct === null || pct === undefined) ? null : pct;
  const dash = shown === null ? 0 : Math.round(2 * Math.PI * 70 * shown / 100);
  const color = status === "unknown" || status === "unavailable" || status === "empty" ? "#5c615c" : "#3ee0c5";
  const text = shown === null ? "—" : shown + "%";
  return `<div class="ring-wrap"><svg width="168" height="168" viewBox="0 0 168 168">
    <circle cx="84" cy="84" r="70" fill="none" stroke="#222" stroke-width="10"/>
    <circle cx="84" cy="84" r="70" fill="none" stroke="${color}" stroke-width="10" stroke-dasharray="${dash} 999" stroke-linecap="round"/>
  </svg><div class="pct">${text}</div></div>`;
}

function renderHome(env) {
  const p = env.payload;
  const f = p.freshness || {};
  const c = p.connection || {};
  $("stage").innerHTML = `<div class="safe">
    <div class="kicker">待处理</div>
    <div class="count">${p.pending_count}</div>
    <div class="title">${p.headline.title}</div>
    <div class="meta">${p.headline.project_label || c.desktop_label}</div>
    <div class="fresh ${f.stale ? "stale" : ""}">${c.desktop_label} · ${c.source_label} · ${f.age_label}</div>
    <div class="grid">
      <div class="cell" data-go="inbox"><b>待处理</b>${p.pending_count} 项</div>
      <div class="cell" data-go="tasks"><b>任务</b>${p.task_count} 项</div>
      <div class="cell" data-go="quota"><b>用量</b>${p.quota_hint ? (p.quota_hint.used_pct === null ? "—" : p.quota_hint.used_pct + "%") : "无"}</div>
      <div class="cell" data-go="history"><b>历史</b>只读</div>
    </div>
  </div>`;
}

function renderList(title, items, empty, onOpen, next) {
  const rows = items.map((it, i) => `<div class="item" data-i="${i}">
    <div class="t">${it.title}</div>
    <div class="s">${chip(it.state, it.state_label || it.reason || it.status_label)} ${it.project_label || it.account_label || ""} · ${it.age_label || it.source_label || ""}</div>
  </div>`).join("");
  const more = next ? `<div class="item" id="more"><div class="t">更多</div></div>` : "";
  $("stage").innerHTML = `<div class="back" data-go="home">返回</div><div class="safe">
    <div class="kicker">${title}</div>
    <div class="list">${items.length ? rows + more : `<div class="meta">${empty}</div>`}</div>
  </div>`;
  $("stage").querySelectorAll(".item").forEach((el) => {
    if (el.id === "more") {
      el.onclick = () => { cursor = next; load(); };
      return;
    }
    el.onclick = () => onOpen(items[+el.dataset.i]);
  });
}

function renderQuota(env) {
  const p = env.payload;
  const sel = p.selected;
  const head = sel ? `${ring(sel.used_pct, sel.status)}<div class="title">${sel.account_label}</div>
    <div class="meta">${sel.window_id} · 重置 ${sel.reset_label} · ${sel.status_label}</div>` : `<div class="meta">没有可画的额度环</div>`;
  const rows = (p.items || []).map((it) => `<div class="item">
    <div class="t">${it.account_label} · ${it.window_id} · ${it.pct_text}</div>
    <div class="s">${it.status_label} · ${it.age_label}${it.note ? " · " + it.note : ""}</div>
  </div>`).join("");
  const more = p.next_cursor ? `<div class="item" id="more"><div class="t">更多</div></div>` : "";
  $("stage").innerHTML = `<div class="back" data-go="home">返回</div><div class="safe">
    <div class="kicker">用量</div>${head}<div class="list">${rows}${more}</div>
  </div>`;
  const moreEl = $("stage").querySelector("#more");
  if (moreEl) moreEl.onclick = () => { cursor = p.next_cursor; load(); };
}

function renderDetail(kind, p) {
  const extra = (p.options || []).map((o) => `<div class="item"><div class="t">${o}</div></div>`).join("");
  const warn = p.computer_only || p.can_act === false ? `<div class="meta">${p.reason || "只读，请回电脑处理。历史没有执行按钮。"}</div>` : "";
  $("stage").innerHTML = `<div class="back" data-go="${kind === "history" ? "history" : kind}">返回</div><div class="safe">
    <div class="kicker">${p.source_label || p.state_label || ""}</div>
    <div class="title">${p.title || p.text}</div>
    <div class="meta">${p.full_project || p.project_label || ""}</div>
    <div class="meta">${p.state_label || p.reason || ""} · ${p.age_label || ""}</div>
    ${p.note ? `<div class="meta">${p.note}</div>` : ""}
    ${warn}
    <div class="list">${extra}</div>
  </div>`;
}

async function load() {
  try {
    const q = cursor ? ("?cursor=" + encodeURIComponent(cursor)) : "";
    if (page === "home") { cursor = null; renderHome(await api("/v1/home")); }
    else if (page === "inbox") {
      const env = await api("/v1/inbox" + q);
      renderList("待处理", env.payload.items, "暂无待处理", async (it) => {
        page = "detail"; detail = ["inbox", it.id];
        renderDetail("inbox", (await api("/v1/inbox/" + encodeURIComponent(it.id))).payload);
      }, env.payload.next_cursor);
    } else if (page === "tasks") {
      const env = await api("/v1/tasks" + q);
      renderList("任务", env.payload.items, "暂无任务", async (it) => {
        page = "detail"; detail = ["tasks", it.id];
        renderDetail("tasks", (await api("/v1/tasks/" + encodeURIComponent(it.id))).payload);
      }, env.payload.next_cursor);
    } else if (page === "quota") renderQuota(await api("/v1/quotas" + q));
    else if (page === "history") {
      const env = await api("/v1/history" + q);
      renderList("历史", env.payload.items, "暂无记录", async (it) => {
        page = "detail"; detail = ["history", it.id];
        renderDetail("history", (await api("/v1/history/" + encodeURIComponent(it.id))).payload);
      }, env.payload.next_cursor);
    }
    const h = await api("/v1/health");
    $("status").textContent = `scenario=${h.payload.scenario} · protocol=${h.payload.protocol} · 只读 · 非 G0`;
  } catch (err) {
    $("stage").innerHTML = `<div class="safe"><div class="title">电脑未连接</div><div class="meta">${err.message}</div></div>`;
    $("status").textContent = err.message;
  }
}

$("reload").onclick = load;
document.body.addEventListener("click", (ev) => {
  const go = ev.target.closest("[data-go]");
  if (!go) return;
  page = go.getAttribute("data-go");
  cursor = null;
  load();
});
$("scenario").onchange = async () => {
  await fetch("/admin/scenario?name=" + encodeURIComponent($("scenario").value), { method: "POST" });
  page = "home";
  cursor = null;
  load();
};
api("/v1/health").then((env) => {
  for (const name of env.payload.scenarios) {
    const opt = document.createElement("option");
    opt.value = name; opt.textContent = name;
    if (name === env.payload.scenario) opt.selected = true;
    $("scenario").appendChild(opt);
  }
  load();
}).catch(load);
</script>
</body>
</html>
"""
