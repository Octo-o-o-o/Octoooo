"""466 圆屏预览页（Wrist Horology 待机表盘 + 无外框圆形业务界面）。走同一套 /v1 接口。"""

from __future__ import annotations

HTML = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Anyvia · AI Monitor GT3 只读预览</title>
<style>
  :root, :root[data-theme="dark"] {
    --bg-glance: #262321;
    --bg-aod: #000000;
    --ink: #F0EDE8;
    --muted: #ADA7A0;
    --copper: #E5AD91;
    --copper-solid: #D99A7C;
    --copper-wash: #3A2C26;
    --amber: #F4B96B;
    --red: #EE9A99;
    --surface: #2F2C2A;
    --surface-soft: #2F2C2A;
    --track: #373330;
    --page-bg: #1B1917;
  }
  :root[data-theme="light"] {
    --bg-glance: #FAF9F6;
    --bg-aod: #000000;
    --ink: #202320;
    --muted: #5E625D;
    --copper: #92482F;
    --copper-solid: #A65336;
    --copper-wash: #F4E8E1;
    --amber: #8F5E14;
    --red: #A93938;
    --surface: #FFFFFF;
    --surface-soft: #FFFFFF;
    --track: #F4F2ED;
    --page-bg: #F4F2ED;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    background: var(--page-bg);
    color: var(--ink);
    font-family: "SF Pro Display", "HarmonyOS Sans SC", "PingFang SC", sans-serif;
  }
  body {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 28px 16px 48px;
  }
  h1 { font-size: 18px; font-weight: 560; margin: 0 0 8px; letter-spacing: 0.02em; }
  .banner { max-width: 720px; color: var(--muted); font-size: 13px; line-height: 1.55; text-align: center; margin-bottom: 18px; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; margin-bottom: 18px; }
  select, button, input {
    background: var(--surface);
    color: var(--ink);
    border: none;
    border-radius: 999px;
    padding: 8px 14px;
    font: inherit;
    font-size: 13px;
  }
  button { cursor: pointer; }
  button.active, button:hover { background: var(--copper-wash); color: var(--copper); }
  .stage {
    width: 466px;
    height: 466px;
    border-radius: 50%;
    background: var(--bg-glance);
    box-shadow: 0 0 0 10px #090B09, 0 22px 54px rgba(0, 0, 0, 0.55);
    overflow: hidden;
    position: relative;
    user-select: none;
  }
  .stage.aod { background: var(--bg-aod); cursor: pointer; }
  .rim-svg { position: absolute; inset: 0; pointer-events: none; }
  .safe {
    position: absolute;
    inset: 36px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }
  .dial-safe {
    position: absolute;
    inset: 36px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    align-items: center;
    text-align: center;
    padding: 16px 0 14px;
  }
  .north-cue {
    max-width: 210px;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 14px;
    color: var(--ink);
    cursor: pointer;
  }
  .north-cue.warn { color: var(--amber); }
  .north-cue.muted { color: var(--muted); }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--muted); display: inline-block; }
  .dot.warn { background: var(--amber); }
  .dot.copper { background: var(--copper); }
  .dial-clock {
    font-size: 82px;
    font-weight: 300;
    line-height: 1;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    cursor: pointer;
  }
  .dial-date {
    margin-top: 8px;
    font-size: 19px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .south-pill {
    max-width: 216px;
    padding: 8px 18px;
    border-radius: 999px;
    font-size: 15px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .south-pill.copper { background: var(--copper-wash); color: var(--copper); }
  .south-pill.warn { color: var(--amber); }
  .south-pill.quiet { color: var(--muted); font-size: 13px; }
  .aod-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  .aod-beacon {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--copper);
    margin-bottom: 32px;
  }
  .aod-beacon.off { background: transparent; }
  .aod-clock {
    font-size: 80px;
    font-weight: 260;
    line-height: 1;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }
  .kicker { color: var(--copper); font-size: 13px; letter-spacing: 0.12em; max-width: 220px; }
  .count { font-size: 52px; font-weight: 380; line-height: 1.05; margin: 6px 0 4px; font-variant-numeric: tabular-nums; cursor: pointer; }
  .title { font-size: 19px; line-height: 1.32; max-width: 320px; color: var(--ink); }
  .meta, .fresh { color: var(--muted); font-size: 13px; margin-top: 5px; max-width: 312px; }
  .fresh.stale { color: var(--amber); }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 336px; margin-top: 14px; }
  .cell {
    background: var(--surface);
    border-radius: 999px;
    padding: 11px 10px;
    font-size: 13px;
    color: var(--muted);
    cursor: pointer;
  }
  .cell b { display: block; font-size: 15px; font-weight: 520; color: var(--ink); margin-bottom: 2px; }
  .list { width: 344px; overflow: auto; flex: 1; margin-top: 8px; }
  .item {
    background: var(--surface-soft);
    border-radius: 24px;
    padding: 11px 16px;
    margin-bottom: 8px;
    text-align: left;
    cursor: pointer;
  }
  .item .t { font-size: 15px; color: var(--ink); }
  .item .s { color: var(--muted); font-size: 12px; margin-top: 4px; }
  .chip { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; background: var(--track); color: var(--muted); }
  .chip.need { background: var(--copper-wash); color: var(--copper); }
  .chip.live { color: var(--ink); }
  .chip.bad { background: #443533; color: var(--red); }
  .ring-wrap { width: 156px; height: 156px; position: relative; margin: 6px auto 8px; }
  .ring-wrap svg { transform: rotate(-90deg); }
  .ring-wrap .pct {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 36px;
    font-weight: 380;
    font-variant-numeric: tabular-nums;
  }
  .back {
    position: absolute;
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    color: var(--muted);
    font-size: 13px;
    cursor: pointer;
    z-index: 2;
  }
  .hint { margin-top: 18px; color: var(--muted); font-size: 12px; }
</style>
</head>
<body>
  <h1>Anyvia · AI Monitor 只读预览</h1>
  <p class="banner">合成数据，走 <code>/v1</code> 合同。这不是 GT3 真机，也不是 G0 证据。M1 不能从手表回复；AOD 首触仅唤醒表盘。</p>
  <div class="row">
    <select id="scenario"></select>
    <button id="reload">刷新</button>
    <button data-go="standby">表盘待机</button>
    <button data-go="aod">黑曜石 AOD</button>
    <button data-go="home">概览</button>
    <button data-go="inbox">待处理</button>
    <button data-go="tasks">任务</button>
    <button data-go="quota">用量</button>
    <button data-go="history">历史</button>
  </div>
  <div class="stage" id="stage"></div>
  <p class="hint" id="status"></p>
<script>
const $ = (id) => document.getElementById(id);
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const ORBIT = [[0, -3], [2, -2], [3, 0], [2, 2], [0, 3], [-2, 2], [-3, 0], [-2, -2]];
let page = "standby";
let detail = null;
let cursor = null;

async function api(path) {
  const res = await fetch(path, { headers: { "Accept": "application/json" } });
  const data = await res.json();
  if (data.type === "error") throw new Error(data.payload.message || data.payload.code);
  return data;
}

function nowClockParts() {
  const d = new Date();
  if (isNaN(d.getTime()) || d.getFullYear() < 2025) {
    return { clock: "--:--", dateLine: "等待校时", ox: 0, oy: 0 };
  }
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const pair = ORBIT[(d.getHours() * 60 + d.getMinutes()) % ORBIT.length];
  return {
    clock: `${hh}:${mm}`,
    dateLine: `${d.getMonth() + 1}月${d.getDate()}日 周${WEEKDAYS[d.getDay()]}`,
    ox: pair[0],
    oy: pair[1]
  };
}

function rimArc(pct, staleOrOffline) {
  const r = 221;
  const startDeg = -120;
  const spanDeg = 60;
  const rad = (deg) => (deg * Math.PI) / 180;
  const pt = (deg) => [233 + r * Math.cos(rad(deg)), 233 + r * Math.sin(rad(deg))];
  const [x1, y1] = pt(startDeg);
  const [x2, y2] = pt(startDeg + spanDeg);
  const trackD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  if (staleOrOffline) {
    return `<svg class="rim-svg" width="466" height="466" viewBox="0 0 466 466">
      <path d="${trackD}" fill="none" stroke="#8D938C" stroke-opacity="0.55" stroke-width="3" stroke-dasharray="5 6" stroke-linecap="round"/>
    </svg>`;
  }
  const hasVal = pct !== null && pct !== undefined;
  let fg = "";
  if (hasVal && pct > 0) {
    const endDeg = startDeg + spanDeg * Math.min(1, Math.max(0.04, pct / 100));
    const [fx, fy] = pt(endDeg);
    const stroke = pct >= 90 ? "#E8BD70" : "#EAE8E1";
    fg = `<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${fx.toFixed(1)} ${fy.toFixed(1)}" fill="none" stroke="${stroke}" stroke-opacity="0.82" stroke-width="3.2" stroke-linecap="round"/>`;
  }
  return `<svg class="rim-svg" width="466" height="466" viewBox="0 0 466 466">
    <path d="${trackD}" fill="none" stroke="#262B26" stroke-width="3" stroke-linecap="round"/>
    ${fg}
  </svg>`;
}

function chip(state, label) {
  const cls = state === "waiting_user" || state === "OPEN" ? "need" : (state === "failed" || state === "unavailable" ? "bad" : "live");
  return `<span class="chip ${cls}">${label || state}</span>`;
}

function ring(pct, status) {
  const unknown = pct === null || pct === undefined || status === "unknown" || status === "unavailable" || status === "empty";
  const shown = unknown ? null : pct;
  const dash = shown === null ? 0 : Math.round(2 * Math.PI * 64 * shown / 100);
  const color = unknown || status === "stale" ? "#8D938C" : (shown >= 90 ? "#E8BD70" : "#D99A7C");
  const text = shown === null ? "—" : shown + "%";
  return `<div class="ring-wrap"><svg width="156" height="156" viewBox="0 0 156 156">
    <circle cx="78" cy="78" r="64" fill="none" stroke="#262B26" stroke-width="8"/>
    <circle cx="78" cy="78" r="64" fill="none" stroke="${color}" stroke-width="8" stroke-dasharray="${dash} 999" stroke-linecap="round"/>
  </svg><div class="pct" style="color:${shown !== null && shown >= 90 ? "#E8BD70" : "#EAE8E1"}">${text}</div></div>`;
}

function renderStandby(env, aodMode) {
  const p = env.payload || {};
  const f = p.freshness || {};
  const c = p.connection || {};
  const t = nowClockParts();
  const collision = p.scenario === "identity_collision" || p.revoked === true;
  const offline = c.desktop === "offline" || c.source === "offline" || c.source === "unavailable";
  const stale = Boolean(f.stale || f.status === "stale");
  const pending = !collision && typeof p.pending_count === "number" && p.pending_count > 0 ? p.pending_count : 0;

  if (aodMode) {
    $("stage").className = "stage aod";
    $("stage").innerHTML = `<div class="aod-center" style="transform:translate(${t.ox}px, ${t.oy}px)">
      <div class="aod-beacon ${pending > 0 ? "" : "off"}"></div>
      <div class="aod-clock">${t.clock}</div>
    </div>`;
    $("stage").onclick = (ev) => {
      ev.stopPropagation();
      page = "standby";
      load();
    };
    return;
  }

  $("stage").className = "stage";
  $("stage").onclick = null;
  const q = !collision ? p.quota_hint : null;
  const shortAcct = q && q.account_label ? q.account_label.split("·")[0].trim() : "额度";
  const qUnknown = !q || q.used_pct === null || q.used_pct === undefined || ["unknown", "unavailable", "empty"].includes(q.status);
  const qText = collision ? "" : (q ? (qUnknown ? `${shortAcct} —` : `${shortAcct} ${q.used_pct}%`) : "额度 —");
  const qCls = q && !qUnknown && !stale && !offline && q.used_pct >= 90 ? "warn" : (qUnknown || stale || offline ? "muted" : "");

  let southHtml = `<div class="south-pill quiet" data-go="home">轻点进入概览</div>`;
  if (collision) {
    southHtml = `<div class="south-pill quiet">身份待核对</div>`;
  } else if (offline) {
    southHtml = `<div class="south-pill warn" ${pending > 0 ? 'data-go="inbox"' : 'data-go="home"'}>${pending > 0 ? `● ${pending} 待确认 · 离线` : "离线 · 旧采样"}</div>`;
  } else if (stale) {
    southHtml = `<div class="south-pill ${pending > 0 ? "copper" : "warn"}" ${pending > 0 ? 'data-go="inbox"' : 'data-go="home"'}>${pending > 0 ? `● ${pending} 待确认 · 旧采样` : "旧采样"}</div>`;
  } else if (pending > 0) {
    southHtml = `<div class="south-pill copper" data-go="inbox">● ${pending} 待确认</div>`;
  }

  $("stage").innerHTML = `
    ${rimArc(qUnknown ? null : q.used_pct, offline || stale || collision)}
    <div class="dial-safe">
      <div class="north-cue ${qCls}" data-go="quota">
        <span class="dot ${offline || stale ? "warn" : ""}"></span>
        <span>${qText}</span>
      </div>
      <div data-go="home">
        <div class="dial-clock">${t.clock}</div>
        <div class="dial-date">${t.dateLine}</div>
      </div>
      ${southHtml}
    </div>`;
}

function renderHome(env) {
  $("stage").className = "stage";
  $("stage").onclick = null;
  const p = env.payload;
  const f = p.freshness || {};
  const c = p.connection || {};
  $("stage").innerHTML = `<div class="back" data-go="standby">表盘</div><div class="safe" style="padding-top:20px">
    <div class="kicker">待处理</div>
    <div class="count" data-go="inbox">${p.pending_count}</div>
    <div class="title">${p.headline.title}</div>
    <div class="meta">${p.headline.project_label || c.desktop_label}</div>
    <div class="fresh ${f.stale ? "stale" : ""}">${c.desktop_label} · ${c.source_label} · ${f.age_label}</div>
    <div class="grid">
      <div class="cell" data-go="inbox"><b>待处理</b>${p.pending_count} 项</div>
      <div class="cell" data-go="tasks"><b>任务</b>${p.task_count} 项</div>
      <div class="cell" data-go="quota"><b>用量</b>${p.quota_hint ? (p.quota_hint.used_pct === null ? "—" : p.quota_hint.used_pct + "%") : "—"}</div>
      <div class="cell" data-go="history"><b>历史</b>只读</div>
    </div>
  </div>`;
}

function renderList(title, items, empty, onOpen, next) {
  $("stage").className = "stage";
  $("stage").onclick = null;
  const rows = items.map((it, i) => `<div class="item" data-i="${i}">
    <div class="t">${it.title}</div>
    <div class="s">${chip(it.state, it.state_label || it.reason || it.status_label)} ${it.project_label || it.account_label || ""} · ${it.age_label || it.source_label || ""}</div>
  </div>`).join("");
  const more = next ? `<div class="item" id="more"><div class="t">更多</div></div>` : "";
  $("stage").innerHTML = `<div class="back" data-go="home">返回</div><div class="safe" style="padding-top:20px">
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
  $("stage").className = "stage";
  $("stage").onclick = null;
  const p = env.payload;
  const sel = p.selected;
  const head = sel ? `${ring(sel.used_pct, sel.status)}<div class="title">${sel.account_label}</div>
    <div class="meta">${sel.window_id} · 重置 ${sel.reset_label} · ${sel.status_label}</div>` : `<div class="meta">没有可画的额度环</div>`;
  const rows = (p.items || []).map((it) => `<div class="item">
    <div class="t">${it.account_label} · ${it.window_id} · ${it.pct_text}</div>
    <div class="s">${it.status_label} · ${it.age_label}${it.note ? " · " + it.note : ""}</div>
  </div>`).join("");
  const more = p.next_cursor ? `<div class="item" id="more"><div class="t">更多</div></div>` : "";
  $("stage").innerHTML = `<div class="back" data-go="home">返回</div><div class="safe" style="padding-top:20px">
    <div class="kicker">用量</div>${head}<div class="list">${rows}${more}</div>
  </div>`;
  const moreEl = $("stage").querySelector("#more");
  if (moreEl) moreEl.onclick = () => { cursor = p.next_cursor; load(); };
}

function renderDetail(kind, p) {
  $("stage").className = "stage";
  $("stage").onclick = null;
  const extra = (p.options || []).map((o) => `<div class="item"><div class="t">${o}</div></div>`).join("");
  const warn = p.computer_only || p.can_act === false ? `<div class="meta">${p.reason || "只读，请回电脑处理。历史没有执行按钮。"}</div>` : "";
  $("stage").innerHTML = `<div class="back" data-go="${kind === "history" ? "history" : kind}">返回</div><div class="safe" style="padding-top:20px">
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
  document.querySelectorAll("button[data-go]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-go") === page);
  });
  try {
    const q = cursor ? ("?cursor=" + encodeURIComponent(cursor)) : "";
    if (page === "standby") { cursor = null; renderStandby(await api("/v1/home"), false); }
    else if (page === "aod") { cursor = null; renderStandby(await api("/v1/home"), true); }
    else if (page === "home") { cursor = null; renderHome(await api("/v1/home")); }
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
    $("stage").className = "stage";
    $("stage").innerHTML = `<div class="safe" style="justify-content:center"><div class="title">电脑未连接</div><div class="meta">${err.message}</div></div>`;
    $("status").textContent = err.message;
  }
}

$("reload").onclick = load;
document.body.addEventListener("click", (ev) => {
  if (page === "aod" && ev.target.closest("#stage")) return;
  const go = ev.target.closest("[data-go]");
  if (!go) return;
  page = go.getAttribute("data-go");
  cursor = null;
  load();
});
$("scenario").onchange = async () => {
  await fetch("/admin/scenario?name=" + encodeURIComponent($("scenario").value), { method: "POST" });
  if (page === "detail") page = "standby";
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
