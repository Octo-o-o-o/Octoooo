import {
  clearLocalIdentity,
  loadOrCreateDeviceId,
  storageKeys,
} from "./device-id.js";

/* ---------- DOM 工具 ---------- */

const $ = (selector) => document.querySelector(selector);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function fmtRelative(iso) {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return iso;
  const diff = Date.now() - then;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 172_800_000) return "昨天";
  return new Date(then).toLocaleDateString();
}

function fmtDay(iso) {
  const then = new Date(iso);
  const now = new Date();
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOf(now) - startOf(then)) / 86_400_000);
  if (diffDays <= 0) return "今天";
  if (diffDays === 1) return "昨天";
  return then.toLocaleDateString();
}

function fmtFull(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

let toastTimer = 0;
function toast(message, kind = "") {
  const node = $("#toast");
  node.textContent = message;
  node.className = `toast ${kind}`.trim();
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 3200);
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制", "ok");
  } catch {
    toast("复制失败，请手动选择复制", "bad");
  }
  if (button) button.blur();
}

/* ---------- 存储与外观 ---------- */

const prefKeys = {
  skin: "octoooo.skin",
  eink: "octoooo.eink",
  deviceLabel: "octoooo.deviceLabel",
  deskWidgets: "octoooo.deskWidgets",
};
const ownerSessionKey = "octoooo.ownerToken";

function applySkin(skin) {
  document.documentElement.dataset.skin = skin;
  localStorage.setItem(prefKeys.skin, skin);
  document.querySelectorAll(".skin-card").forEach((card) => {
    const on = card.dataset.skin === skin;
    card.classList.toggle("on", on);
    card.setAttribute("aria-checked", String(on));
  });
}

function applyEink(enabled) {
  document.documentElement.dataset.eink = enabled ? "true" : "false";
  localStorage.setItem(prefKeys.eink, enabled ? "1" : "0");
  const toggle = $("#eink-toggle");
  toggle.setAttribute("aria-pressed", String(enabled));
  toggle.setAttribute("aria-checked", String(enabled));
}

/* ---------- 状态 ---------- */

const state = {
  activities: new Map(),
  authed: false,
  lastError: "",
  reconnectAttempt: 0,
  socket: null,
  stopped: false,
  pingTimer: 0,
  view: "inbox",
  pendingView: null,
  pairingExpiry: 0,
  owner: {
    unlocked: false,
    token: "",
    context: "",
    devices: [],
    pairings: [],
    replies: [],
  },
};

function deviceId() {
  return loadOrCreateDeviceId(localStorage, globalThis.crypto);
}

function deviceHeaders() {
  const token = localStorage.getItem(storageKeys.token);
  return {
    Authorization: `Bearer ${token ?? ""}`,
    "X-Octo-Device-Id": deviceId(),
  };
}

function ownerHeaders() {
  return { Authorization: `Bearer ${state.owner.token}` };
}

async function fetchJson(url, options = {}, headers = {}) {
  const response = await fetch(url, { ...options, headers });
  if (!response.ok) {
    let message = `HTTP ${String(response.status)}`;
    try {
      const body = await response.json();
      if (body && typeof body.error === "string") message = body.error;
    } catch {
      // 保留 HTTP 状态
    }
    throw new Error(message);
  }
  return response.json();
}

/* ---------- WebSocket 连接层 ---------- */

function setConnection(label, mode) {
  const pill = $("#connection");
  pill.replaceChildren();
  pill.append(el("i"), document.createTextNode(label));
  pill.classList.toggle("online", mode === "online");
  pill.classList.toggle("offline", mode !== "online");
}

function setLastError(message) {
  state.lastError = message;
  const node = $("#last-error");
  if (node) node.textContent = message || "无";
}

/* 只回答「是否真正发出」；pairing / auth / ping 与重连路径照旧忽略返回值。 */
function send(message) {
  if (state.socket?.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify(message));
    return true;
  }
  return false;
}

const unsentMessage = "连接断开，操作未提交，重连后请重试";

function reportUnsent() {
  toast(unsentMessage, "bad");
  setLastError(unsentMessage);
}

function pairLabel() {
  const stored = localStorage.getItem(prefKeys.deviceLabel);
  if (stored) return stored.slice(0, 80);
  return navigator.userAgent.slice(0, 80);
}

function helloDeclaresUpgrade(message) {
  return (
    Array.isArray(message.capabilities) &&
    typeof message.activity_schema === "string" &&
    typeof message.event_schema === "string"
  );
}

function requestPairing() {
  send({
    type: "pair.request",
    device_id: deviceId(),
    label: pairLabel(),
  });
}

function sendAuth(token) {
  send({ type: "auth", device_id: deviceId(), token });
}

function handleSocketMessage(message) {
  if (message.type === "hello") {
    // 本轮合法降级：即使 hello 已升版也只发 1.0 pair/auth 键，不发 profile。
    void helloDeclaresUpgrade(message);
    const token = localStorage.getItem(storageKeys.token);
    if (token) {
      sendAuth(token);
    } else {
      requestPairing();
    }
    return;
  }
  if (message.type === "pairing.required") {
    state.pairingExpiry = Date.parse(message.expires_at);
    showView("pairing");
    $("#pairing").hidden = false;
    $("#pairing-code").textContent = message.code;
    $("#pair-command").textContent = `octo pair approve ${String(message.code)} --target web-surface`;
    updatePairingExpiry();
    setConnection("等待 owner 批准", "offline");
    return;
  }
  if (message.type === "pairing.approved") {
    localStorage.setItem(storageKeys.token, message.token);
    $("#pairing").hidden = true;
    sendAuth(message.token);
    return;
  }
  if (message.type === "auth.ok") {
    state.reconnectAttempt = 0;
    state.authed = true;
    $("#pairing").hidden = true;
    setConnection("已连接", "online");
    setLastError("");
    if (state.view === "pairing") {
      const next = state.pendingView;
      state.pendingView = null;
      showView(next !== null && views.includes(next) && next !== "pairing" ? next : "inbox");
    }
    return;
  }
  if (message.type === "sync") {
    state.activities = new Map(
      message.activities.map((activity) => [activity.id, activity]),
    );
    renderInbox();
    return;
  }
  if (
    message.type === "activity.created" ||
    message.type === "activity.updated" ||
    message.type === "activity.delivery.updated"
  ) {
    upsertActivity(message.activity);
    return;
  }
  if (message.type === "reply.accepted") {
    toast("已回发到无工具测试端", "ok");
    return;
  }
  if (message.type === "error") {
    setConnection(message.error, "offline");
    setLastError(message.error);
    if (message.code === "auth_failed" || message.code === "device_revoked") {
      state.authed = false;
      localStorage.removeItem(storageKeys.token);
    }
  }
}

function upsertActivity(activity) {
  if (activity == null || typeof activity !== "object") return;
  const id = activity.id;
  const status = activity.status;
  if (typeof id !== "string") return;
  if (status === "read" || status === "dismissed") {
    state.activities.delete(id);
  } else {
    state.activities.set(id, activity);
  }
  renderInbox();
  if (state.view === "desk") deskRefreshDynamic();
}

function connect() {
  if (state.stopped) return;
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${location.host}/ws`);
  state.socket = socket;
  setConnection("连接中", "offline");
  socket.addEventListener("message", (event) => {
    try {
      handleSocketMessage(JSON.parse(event.data));
    } catch {
      setLastError("消息解析失败");
    }
  });
  socket.addEventListener("open", () => {
    clearInterval(state.pingTimer);
    state.pingTimer = setInterval(() => send({ type: "ping" }), 25_000);
  });
  socket.addEventListener("close", (event) => {
    state.authed = false;
    clearInterval(state.pingTimer);
    if (state.stopped) return;
    const reason =
      typeof event.reason === "string" && event.reason.length > 0 ? event.reason : "";
    setConnection(reason || "已断开，正在重连", "offline");
    setLastError(reason || "连接已断开");
    const delay = Math.min(1000 * 2 ** state.reconnectAttempt, 10_000);
    state.reconnectAttempt += 1;
    setTimeout(connect, delay);
  });
  socket.addEventListener("error", () => {
    setLastError("WebSocket 连接失败");
    socket.close();
  });
}

/* ---------- 路由 ---------- */

const views = ["inbox", "desk", "history", "replies", "devices", "settings", "pairing"];

function showView(name) {
  if (!state.authed && name !== "pairing") {
    // 认证前只能停在配对页；记住深链接 / PWA 快捷方式的目标视图，auth.ok 后恢复。
    state.pendingView = name;
    name = "pairing";
  }
  if ((name === "replies" || name === "devices") && !state.owner.unlocked) {
    name = "settings";
  }
  state.view = name;
  for (const view of views) {
    $(`#view-${view}`).hidden = view !== name;
  }
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("on", btn.dataset.nav === name);
  });
  if (name === "history") void renderHistory();
  if (name === "desk") startDesk();
  else stopDesk();
  if (name === "replies") void renderReplies();
  if (name === "devices") void renderDevices();
  if (name === "settings") renderSettings();
  if (location.hash !== `#/${name}`) {
    history.replaceState(null, "", `#/${name}`);
  }
}

function routeFromHash() {
  const name = location.hash.replace(/^#\//, "");
  showView(views.includes(name) ? name : "inbox");
}

/* ---------- 收件箱 ---------- */

function inboxReplyDrafts() {
  const drafts = new Map();
  for (const article of document.querySelectorAll("#activities article.activity")) {
    const id = article.dataset.activityId;
    const input = article.querySelector("form.reply input");
    if (typeof id === "string" && id.length > 0 && input && typeof input.value === "string") {
      drafts.set(id, input.value);
    }
  }
  return drafts;
}

function renderInbox() {
  const drafts = inboxReplyDrafts();
  const list = [...state.activities.values()].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const container = $("#activities");
  container.replaceChildren(
    ...list.map((activity) => activityCard(activity, drafts.get(activity.id) ?? "")),
  );
  $("#count").textContent = String(list.length);
  $("#empty").hidden = list.length > 0;
  const badge = $("#nav-inbox-count");
  badge.hidden = list.length === 0;
  badge.textContent = String(list.length);
  document.title = list.length > 0 ? `Octoooo (${String(list.length)})` : "Octoooo";
}

function activityCard(activity, replyDraft = "") {
  const article = el("article", "activity");
  article.dataset.activityId = activity.id;

  const head = el("div", "activity-head");
  head.append(el("span", "unread-dot"));
  const title = el("h3", "", activity.title);
  title.addEventListener("click", () => openDetail(activity.id));
  head.append(title, el("time", "", fmtRelative(activity.created_at)));

  const body = el("p", "activity-body", activity.body);

  const foot = el("div", "activity-foot");
  const readButton = el("button", "btn small primary", "标为已读");
  readButton.type = "button";
  readButton.addEventListener("click", () => {
    if (!send({ type: "activity.read", activity_id: activity.id })) reportUnsent();
  });
  const dismissButton = el("button", "btn small danger", "关闭");
  dismissButton.type = "button";
  dismissButton.title = "不再显示此事项";
  dismissButton.addEventListener("click", () => {
    if (!send({ type: "activity.dismiss", activity_id: activity.id })) reportUnsent();
  });

  const reply = el("form", "reply");
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 4000;
  input.placeholder = "回发到无工具测试端";
  input.setAttribute("aria-label", "测试回发文本");
  input.value = replyDraft;
  const submit = el("button", "btn small", "回发");
  submit.type = "submit";
  reply.append(input, submit);
  reply.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!input.value) return;
    if (!send({ type: "reply.submit", activity_id: activity.id, text: input.value })) {
      reportUnsent();
      return;
    }
    input.value = "";
  });

  foot.append(readButton, dismissButton, reply);
  article.append(head, body, foot);
  return article;
}

/* ---------- 详情浮层 ---------- */

let detailOpenId = "";

function openDetail(id) {
  const activity = state.activities.get(id);
  if (!activity) return;
  detailOpenId = id;
  $("#detail-title").textContent = activity.title;
  $("#detail-time").textContent = `${fmtFull(activity.created_at)} · Activity ${activity.id.slice(0, 8)}…`;
  $("#detail-body").textContent = activity.body;
  const meta = $("#detail-meta");
  meta.replaceChildren();
  const dtId = el("dt", "", "correlation_id");
  const ddId = el("dd", "", activity.correlation_id);
  const dtStatus = el("dt", "", "状态");
  const ddStatus = el("dd", "", activity.status);
  meta.append(dtId, ddId, dtStatus, ddStatus);
  const source = activity.source;
  if (
    source != null &&
    typeof source === "object" &&
    typeof source.id === "string" &&
    source.id.length > 0
  ) {
    meta.append(el("dt", "", "来源"), el("dd", "", source.id));
  }
  renderDeliveries(activity);
  $("#detail-why").hidden = !state.owner.unlocked;
  $("#detail-why-box").hidden = true;
  $("#detail").hidden = false;
}

function renderDeliveries(activity) {
  const container = $("#detail-deliveries");
  container.replaceChildren();
  if (!activity.deliveries || activity.deliveries.length === 0) return;
  const wrap = el("div", "detail-deliveries");
  for (const delivery of activity.deliveries) {
    const kind =
      delivery.status === "acknowledged"
        ? "ok"
        : delivery.status === "failed"
          ? "bad"
          : delivery.status === "delivered"
            ? "acc"
            : "";
    const label = `${delivery.surface_id}: ${delivery.status}`;
    wrap.append(el("span", `badge ${kind}`.trim(), label));
  }
  container.append(wrap);
}

function closeDetail() {
  detailOpenId = "";
  $("#detail").hidden = true;
}

/* ---------- 仪表盘（Desk）与 Widget 系统 ---------- */

const WIDGETS = [
  {
    id: "clock",
    name: "时钟",
    desc: "本地时间大字显示",
    interval: 1000,
    render(body) {
      const now = new Date();
      const eink = document.documentElement.dataset.eink === "true";
      const hh = String(now.getHours()).padStart(2, "0");
      const mm = String(now.getMinutes()).padStart(2, "0");
      const ss = String(now.getSeconds()).padStart(2, "0");
      body.replaceChildren();
      const time = el("div", "widget-clock-time", `${hh}:${mm}`);
      const sub = el("div", "widget-clock-sub", eink ? "" : ss);
      body.append(time, sub);
    },
  },
  {
    id: "date",
    name: "日期",
    desc: "年月日与星期",
    interval: 60_000,
    render(body) {
      const now = new Date();
      const week = ["日", "一", "二", "三", "四", "五", "六"][now.getDay()];
      body.replaceChildren();
      body.append(
        el("div", "widget-big", now.toLocaleDateString()),
        el("div", "widget-sub", `星期${week}`),
      );
    },
  },
  {
    id: "inbox",
    name: "未读摘要",
    desc: "未读计数与最新事项",
    interval: 0,
    render(body) {
      const list = [...state.activities.values()].sort((a, b) =>
        b.created_at.localeCompare(a.created_at),
      );
      body.replaceChildren();
      body.append(el("div", "widget-big", String(list.length)));
      body.append(el("div", "widget-sub", list.length === 0 ? "全部处理完毕" : "条未读"));
      const latest = el("ul", "widget-list");
      for (const activity of list.slice(0, 3)) {
        latest.append(el("li", "", activity.title));
      }
      body.append(latest);
    },
  },
  {
    id: "status",
    name: "网关状态",
    desc: "健康、连接与设备",
    interval: 30_000,
    async render(body) {
      let health;
      try {
        const result = await fetchJson("/health");
        health = `${result.status} · v${result.version}`;
      } catch {
        health = "不可达";
      }
      const conn = $("#connection")?.textContent ?? "未知";
      body.replaceChildren();
      const rows = el("dl", "kv");
      const add = (k, v) => rows.append(el("dt", "", k), el("dd", "", v));
      add("网关", health);
      add("连接", conn);
      add("设备", deviceId().slice(0, 14));
      if (state.owner.unlocked && state.owner.context) add("context", state.owner.context);
      body.append(rows);
    },
  },
  {
    id: "today",
    name: "今日动态",
    desc: "今日收到/已读/关闭统计",
    interval: 60_000,
    async render(body) {
      let received = 0;
      let read = 0;
      let dismissed = 0;
      try {
        const data = await fetchJson("/v1/activities?scope=history", {}, deviceHeaders());
        const today = new Date().toDateString();
        for (const activity of data.activities) {
          if (new Date(activity.created_at).toDateString() === today) {
            received += 1;
            if (activity.status === "read") read += 1;
            if (activity.status === "dismissed") dismissed += 1;
          }
        }
      } catch {
        body.replaceChildren(el("div", "widget-sub", "历史接口不可用（未配对？）"));
        return;
      }
      body.replaceChildren();
      const grid = el("div", "widget-stats");
      grid.append(
        statBox(String(received), "收到"),
        statBox(String(read), "已读"),
        statBox(String(dismissed), "关闭"),
      );
      body.append(grid);
    },
  },
];

function statBox(value, label) {
  const box = el("div", "widget-stat");
  box.append(el("b", "", value), el("span", "", label));
  return box;
}

function enabledWidgets() {
  // 区分「从未保存」（用默认组合）与「已保存空数组」（用户逐个关到空，必须尊重）。
  const raw = localStorage.getItem(prefKeys.deskWidgets);
  if (raw !== null) {
    try {
      const stored = JSON.parse(raw);
      if (Array.isArray(stored)) {
        return WIDGETS.filter((widget) => stored.includes(widget.id));
      }
    } catch {
      // 损坏的偏好落到默认
    }
  }
  return WIDGETS.filter((widget) => widget.id !== "date");
}

let deskTimers = [];

function startDesk() {
  stopDesk();
  const grid = $("#desk-grid");
  grid.replaceChildren();
  for (const widget of enabledWidgets()) {
    const card = el("div", `desk-widget desk-widget-${widget.id}`);
    card.append(el("h3", "desk-widget-title", widget.name));
    const body = el("div", "desk-widget-body");
    card.append(body);
    if (widget.id === "clock") card.classList.add("desk-widget-wide");
    grid.append(card);
    const run = () => {
      Promise.resolve(widget.render(body)).catch(() => {
        body.replaceChildren(el("div", "widget-sub", "数据不可用"));
      });
    };
    run();
    if (widget.interval > 0) {
      deskTimers.push(setInterval(run, widget.interval));
    }
  }
}

function stopDesk() {
  for (const timer of deskTimers) clearInterval(timer);
  deskTimers = [];
}

function deskRefreshDynamic() {
  if (state.view !== "desk") return;
  for (const widget of enabledWidgets()) {
    if (widget.interval === 0) {
      const body = document.querySelector(`.desk-widget-${widget.id} .desk-widget-body`);
      if (body) {
        Promise.resolve(widget.render(body)).catch(() => {});
      }
    }
  }
}

function renderWidgetToggles() {
  const container = $("#desk-widget-toggles");
  container.replaceChildren();
  const enabled = new Set(enabledWidgets().map((widget) => widget.id));
  const wrap = el("div", "widget-toggles");
  for (const widget of WIDGETS) {
    const row = el("div", "widget-toggle-row");
    const label = el("span", "", widget.name);
    const button = el("button", "switch");
    button.type = "button";
    button.setAttribute("aria-pressed", String(enabled.has(widget.id)));
    button.setAttribute("aria-checked", String(enabled.has(widget.id)));
    button.setAttribute("aria-label", `显示${widget.name}组件`);
    button.addEventListener("click", () => {
      const current = new Set(enabledWidgets().map((item) => item.id));
      if (current.has(widget.id)) current.delete(widget.id);
      else current.add(widget.id);
      localStorage.setItem(prefKeys.deskWidgets, JSON.stringify([...current]));
      renderWidgetToggles();
      if (state.view === "desk") startDesk();
    });
    row.append(label, button);
    wrap.append(row);
  }
  container.append(wrap);
}

/* ---------- 历史 ---------- */

async function renderHistory() {
  const container = $("#history-list");
  container.replaceChildren(el("p", "section-note", "加载中…"));
  let activities;
  try {
    const data = await fetchJson("/v1/activities?scope=history", {}, deviceHeaders());
    // 端点返回该设备路由内的全部状态（仪表盘「今日动态」需要计数未读）；历史视图只呈现已读 / 已关闭。
    activities = data.activities.filter((activity) => activity.status !== "unread");
  } catch (error) {
    container.replaceChildren(
      el("p", "section-note", `历史不可用：${error instanceof Error ? error.message : "未知错误"}`),
    );
    return;
  }
  container.replaceChildren();
  if (activities.length === 0) {
    container.append(el("p", "section-note", "还没有已读或已关闭的记录。"));
    return;
  }
  let lastDay = "";
  let group = null;
  for (const activity of activities) {
    const day = fmtDay(activity.created_at);
    if (day !== lastDay) {
      lastDay = day;
      container.append(el("h3", "day-label", day));
      group = el("div", "rows");
      container.append(group);
    }
    const row = el("div", `row ${activity.status === "unread" ? "" : "read"}`.trim());
    const text = el("div", "t");
    text.append(el("b", "", activity.title));
    const note =
      activity.status === "dismissed" ? `已关闭 · ${activity.body}` : activity.body;
    text.append(el("p", "", note));
    const meta = el("div", "meta");
    meta.append(el("time", "", fmtRelative(activity.created_at)));
    if (activity.status === "dismissed") meta.append(el("span", "badge", "已关闭"));
    row.append(text, meta);
    group?.append(row);
  }
}

/* ---------- owner：回发记录 / 设备 / 配对 / context ---------- */

async function renderReplies() {
  const container = $("#replies-list");
  container.replaceChildren(el("p", "section-note", "加载中…"));
  try {
    const data = await fetchJson("/v1/test-inbox", {}, ownerHeaders());
    state.owner.replies = data.replies;
  } catch (error) {
    container.replaceChildren(
      el("p", "section-note", `加载失败：${error instanceof Error ? error.message : "未知"}`),
    );
    return;
  }
  container.replaceChildren();
  if (state.owner.replies.length === 0) {
    container.append(el("p", "section-note", "test-inbox 为空。"));
    return;
  }
  const rows = el("div", "rows");
  for (const reply of [...state.owner.replies].reverse()) {
    const row = el("div", "row");
    const text = el("div", "t");
    text.append(el("b", "", reply.text));
    const from = reply.activity_id === null ? "独立回发" : `关联 ${reply.activity_id.slice(0, 8)}…`;
    text.append(el("p", "", `来自 ${reply.device_id} · ${from}`));
    const meta = el("div", "meta");
    meta.append(el("time", "", fmtRelative(reply.created_at)));
    row.append(text, meta);
    rows.append(row);
  }
  container.append(rows);
}

async function renderDevices() {
  const devicesContainer = $("#devices-list");
  const pairingsContainer = $("#pairings-list");
  devicesContainer.replaceChildren(el("p", "section-note", "加载中…"));
  pairingsContainer.replaceChildren();
  try {
    const [devicesData, pairingsData] = await Promise.all([
      fetchJson("/v1/devices", {}, ownerHeaders()),
      fetchJson("/v1/pairings", {}, ownerHeaders()),
    ]);
    state.owner.devices = devicesData.devices;
    state.owner.pairings = pairingsData.pairings;
  } catch (error) {
    devicesContainer.replaceChildren(
      el("p", "section-note", `加载失败：${error instanceof Error ? error.message : "未知"}`),
    );
    return;
  }
  devicesContainer.replaceChildren();
  if (state.owner.devices.length === 0) {
    devicesContainer.append(el("p", "section-note", "尚无已配对设备。"));
  }
  for (const device of state.owner.devices) {
    devicesContainer.append(deviceCard(device));
  }
  pairingsContainer.replaceChildren();
  if (state.owner.pairings.length === 0) {
    pairingsContainer.append(el("p", "section-note", "没有待批准的配对。"));
    return;
  }
  for (const pairing of state.owner.pairings) {
    const row = el("div", "row");
    const text = el("div", "t");
    text.append(el("b", "", pairing.label || pairing.device_id));
    text.append(
      el("p", "", `${pairing.device_id} · 申请于 ${fmtFull(pairing.requested_at)}`),
    );
    const meta = el("div", "meta");
    const target = pairingTargetSelect();
    const approve = el("button", "btn small primary", "批准");
    approve.type = "button";
    approve.addEventListener("click", () => {
      void approvePairingCode(pairing.code, approve, target.value);
    });
    meta.append(el("time", "", fmtRelative(pairing.requested_at)), target, approve);
    row.append(text, meta);
    pairingsContainer.append(row);
  }
  renderPendingApprovals();
}

function deviceCard(device) {
  const card = el("div", `dev-card${device.revoked_at ? " revoked" : ""}`);
  const title = el("h4", "", device.label);
  title.append(el("span", "tg", device.target));
  const info = el(
    "p",
    "",
    `${device.role} · ${device.scopes.join("/")}\n` +
      `批准于 ${fmtFull(device.approved_at)}${device.revoked_at ? ` · 撤销于 ${fmtFull(device.revoked_at)}` : ""}`,
  );
  card.append(title, info);
  if (!device.revoked_at) {
    const actions = el("div", "overlay-actions");
    const rotate = el("button", "btn small", "轮换 token");
    rotate.type = "button";
    rotate.addEventListener("click", () => {
      void rotateDevice(device, card);
    });
    const revoke = el("button", "btn small danger", "撤销");
    revoke.type = "button";
    revoke.addEventListener("click", () => {
      void revokeDevice(device);
    });
    actions.append(rotate, revoke);
    card.append(actions);
  }
  return card;
}

async function rotateDevice(device, card) {
  if (!confirm(`确定轮换「${device.label}」的 token？旧 token 立即失效。`)) return;
  try {
    const data = await fetchJson(
      `/v1/devices/${device.id}/rotate`,
      { method: "POST" },
      ownerHeaders(),
    );
    const reveal = el("div", "token-reveal");
    reveal.append(el("p", "", "新 token 只显示这一次，请立即保存到该设备的本地配置："));
    reveal.append(el("code", "", data.token));
    const copyButton = el("button", "btn small", "复制 token");
    copyButton.type = "button";
    copyButton.addEventListener("click", () => void copyText(data.token, copyButton));
    reveal.append(copyButton);
    card.append(reveal);
  } catch (error) {
    toast(`轮换失败：${error instanceof Error ? error.message : "未知"}`, "bad");
  }
}

async function revokeDevice(device) {
  if (!confirm(`确定撤销「${device.label}」？该设备会立即掉线并需要重新配对。`)) return;
  try {
    await fetchJson(`/v1/devices/${device.id}/revoke`, { method: "POST" }, ownerHeaders());
    toast("已撤销", "ok");
    await renderDevices();
  } catch (error) {
    toast(`撤销失败：${error instanceof Error ? error.message : "未知"}`, "bad");
  }
}

// 批准后的逻辑目标只能由 owner 在固定 allowlist 内选择（与 CLI `--target` 同集合），客户端不能自报。
const pairingTargets = ["web-surface", "mac-notification"];

function pairingTargetSelect() {
  const select = el("select", "pair-target");
  select.setAttribute("aria-label", "批准后的逻辑目标");
  for (const target of pairingTargets) {
    const option = el("option", "", target);
    option.value = target;
    select.append(option);
  }
  return select;
}

async function approvePairingCode(code, button, target = "web-surface") {
  button.disabled = true;
  try {
    await fetchJson(
      `/v1/pairings/${code}/approve`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "surface",
          scopes: ["activity:view", "activity:read", "reply:create"],
          target: pairingTargets.includes(target) ? target : "web-surface",
        }),
      },
      ownerHeaders(),
    );
    toast("已批准", "ok");
    await renderDevices();
  } catch (error) {
    toast(`批准失败：${error instanceof Error ? error.message : "未知"}`, "bad");
    button.disabled = false;
  }
}

function renderPendingApprovals() {
  const box = $("#pending-approvals");
  if (state.view === "pairing" && state.owner.unlocked && state.owner.pairings.length > 0) {
    box.hidden = false;
    box.replaceChildren(el("h3", "day-label", "待批准配对（owner）"));
    for (const pairing of state.owner.pairings) {
      const row = el("div", "row");
      const text = el("div", "t");
      text.append(el("b", "", pairing.label || pairing.device_id));
      text.append(el("p", "", pairing.device_id));
      const target = pairingTargetSelect();
      const approve = el("button", "btn small primary", "批准");
      approve.type = "button";
      approve.addEventListener("click", () => {
        void approvePairingCode(pairing.code, approve, target.value);
      });
      row.append(text, target, approve);
      box.append(row);
    }
  } else {
    box.hidden = true;
    box.replaceChildren();
  }
}

async function refreshContext() {
  if (!state.owner.unlocked) return;
  try {
    const data = await fetchJson("/v1/context", {}, ownerHeaders());
    state.owner.context = data.context;
  } catch {
    state.owner.context = "";
  }
  updateContextUI();
}

function updateContextUI() {
  document.querySelectorAll("#context-seg button").forEach((button) => {
    button.classList.toggle("on", button.dataset.context === state.owner.context);
  });
  const chip = $("#context-chip");
  if (state.owner.unlocked && state.owner.context) {
    chip.hidden = false;
    chip.replaceChildren();
    chip.append(document.createTextNode("context "), el("b", "", state.owner.context));
  } else {
    chip.hidden = true;
  }
}

async function setContext(context) {
  try {
    await fetchJson(
      "/v1/context",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context }),
      },
      ownerHeaders(),
    );
    state.owner.context = context;
    updateContextUI();
    toast(`context 已切换为 ${context}`, "ok");
  } catch (error) {
    toast(`切换失败：${error instanceof Error ? error.message : "未知"}`, "bad");
  }
}

function updateOwnerUI() {
  $("#owner-panel").hidden = !state.owner.unlocked;
  $("#owner-lock-row").hidden = state.owner.unlocked;
  document.querySelectorAll(".nav-btn[data-owner]").forEach((btn) => {
    btn.hidden = !state.owner.unlocked;
  });
  updateContextUI();
  if (state.view === "pairing") renderPendingApprovals();
}

async function unlockOwner(token) {
  state.owner.token = token;
  try {
    await fetchJson("/v1/context", {}, ownerHeaders());
  } catch (error) {
    state.owner.token = "";
    toast(`解锁失败：${error instanceof Error ? error.message : "未知"}`, "bad");
    return;
  }
  state.owner.unlocked = true;
  sessionStorage.setItem(ownerSessionKey, token);
  updateOwnerUI();
  await refreshContext();
  toast("管理面已解锁（仅本会话）", "ok");
}

function lockOwner() {
  state.owner.unlocked = false;
  state.owner.token = "";
  state.owner.context = "";
  sessionStorage.removeItem(ownerSessionKey);
  updateOwnerUI();
  if (state.view === "replies" || state.view === "devices") showView("inbox");
}

/* ---------- 设置 ---------- */

function renderSettings() {
  const storedId = localStorage.getItem(storageKeys.deviceId);
  $("#device-id").textContent = storedId ?? "未生成";
  const pairId = $("#pair-device-id");
  if (pairId) pairId.textContent = storedId ?? "未生成";
  $("#secure-context").textContent = globalThis.isSecureContext ? "是" : "否";
  $("#last-error").textContent = state.lastError || "无";
  void fetchJson("/health")
    .then((result) => {
      $("#gateway-health").textContent = `${result.status} · v${result.version}`;
    })
    .catch(() => {
      $("#gateway-health").textContent = "不可达";
    });
  renderWidgetToggles();
  updateOwnerUI();
}

/* ---------- 配对 ---------- */

let expiryTimer = 0;
function updatePairingExpiry() {
  clearInterval(expiryTimer);
  expiryTimer = setInterval(() => {
    const remain = state.pairingExpiry - Date.now();
    const node = $("#pairing-expiry");
    if (node === null) return;
    if (remain <= 0) {
      node.textContent = "配对码已过期，正在等待新码…";
      clearInterval(expiryTimer);
      return;
    }
    const mm = String(Math.floor(remain / 60_000)).padStart(2, "0");
    const ss = String(Math.floor((remain % 60_000) / 1000)).padStart(2, "0");
    node.textContent = `${mm}:${ss} 后过期 · 等待 owner 批准`;
  }, 500);
}

/* ---------- 事件绑定与启动 ---------- */

function resetIdentity() {
  if (!confirm("将删除本机设备 ID 与登录令牌，并重新配对。确定继续？")) return;
  state.stopped = true;
  clearInterval(state.pingTimer);
  clearInterval(expiryTimer);
  if (state.socket !== null) {
    state.socket.close();
    state.socket = null;
  }
  closeDetail();
  clearLocalIdentity(localStorage);
  location.reload();
}

function bindEvents() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.dataset.nav));
  });
  window.addEventListener("hashchange", routeFromHash);

  document.querySelectorAll(".skin-card").forEach((card) => {
    card.addEventListener("click", () => applySkin(card.dataset.skin));
  });
  $("#eink-toggle").addEventListener("click", () => {
    applyEink(document.documentElement.dataset.eink !== "true");
  });

  $("#composer-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = $("#composer-input");
    if (!input.value) return;
    if (!send({ type: "reply.submit", text: input.value })) {
      reportUnsent();
      return;
    }
    input.value = "";
  });

  $("#reset-identity").addEventListener("click", resetIdentity);

  $("#owner-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = $("#owner-token");
    const token = input.value.trim();
    if (!token) return;
    input.value = "";
    void unlockOwner(token);
  });
  $("#owner-lock").addEventListener("click", lockOwner);
  document.querySelectorAll("#context-seg button").forEach((button) => {
    button.addEventListener("click", () => void setContext(button.dataset.context));
  });

  $("#replies-refresh").addEventListener("click", () => void renderReplies());
  $("#devices-refresh").addEventListener("click", () => void renderDevices());

  $("#detail-close").addEventListener("click", closeDetail);
  $("#detail").addEventListener("click", (event) => {
    if (event.target === $("#detail")) closeDetail();
  });
  $("#detail-read").addEventListener("click", () => {
    if (detailOpenId && !send({ type: "activity.read", activity_id: detailOpenId })) {
      reportUnsent();
      return;
    }
    closeDetail();
  });
  $("#detail-dismiss").addEventListener("click", () => {
    if (detailOpenId && !send({ type: "activity.dismiss", activity_id: detailOpenId })) {
      reportUnsent();
      return;
    }
    closeDetail();
  });
  $("#detail-copy-id").addEventListener("click", (event) => {
    const activity = state.activities.get(detailOpenId);
    if (activity) void copyText(activity.correlation_id, event.currentTarget);
  });
  $("#detail-reply-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = $("#detail-reply-input");
    if (!input.value || !detailOpenId) return;
    if (!send({ type: "reply.submit", activity_id: detailOpenId, text: input.value })) {
      reportUnsent();
      return;
    }
    input.value = "";
  });
  $("#detail-why-btn").addEventListener("click", async () => {
    const box = $("#detail-why-box");
    if (!detailOpenId) return;
    try {
      const why = await fetchJson(
        `/v1/activities/${detailOpenId}/why`,
        {},
        ownerHeaders(),
      );
      box.replaceChildren();
      const heading = el("h4", "", "为什么推给我 · DECISION LEDGER");
      const list = document.createElement("ul");
      for (const target of why.targets) {
        list.append(el("li", "", `目标：${target}`));
      }
      for (const reason of why.reasons) {
        const item = el("li");
        item.append(el("b", "", `${reason.kind ?? "理由"}：`));
        item.append(document.createTextNode(reason.detail ?? String(reason)));
        list.append(item);
      }
      list.append(el("li", "", `decided_at：${why.decided_at}`));
      box.append(heading, list);
      box.hidden = false;
    } catch (error) {
      toast(`解释不可用：${error instanceof Error ? error.message : "未知"}`, "bad");
    }
  });

  const labelInput = $("#device-label");
  labelInput.value = localStorage.getItem(prefKeys.deviceLabel) ?? "";
  labelInput.addEventListener("change", () => {
    localStorage.setItem(prefKeys.deviceLabel, labelInput.value.trim().slice(0, 80));
  });
  $("#pair-command-copy").addEventListener("click", (event) => {
    void copyText($("#pair-command").textContent ?? "", event.currentTarget);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void refreshContext();
      if (state.view === "desk") startDesk();
    } else {
      stopDesk();
    }
  });
}

function boot() {
  applySkin(localStorage.getItem(prefKeys.skin) ?? "console");
  applyEink(localStorage.getItem(prefKeys.eink) === "1");

  const sessionToken = sessionStorage.getItem(ownerSessionKey);
  if (sessionToken) {
    state.owner.token = sessionToken;
    state.owner.unlocked = true;
  }

  bindEvents();

  try {
    deviceId();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "无法生成本机设备 ID";
    setConnection("无法生成本机身份", "offline");
    setLastError(message);
    renderSettings();
    showView("settings");
    return;
  }

  renderSettings();
  updateOwnerUI();
  renderInbox();
  routeFromHash();
  void refreshContext();
  connect();
  registerServiceWorker();
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  if (location.protocol !== "http:" && location.protocol !== "https:") return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // SW 注册失败不影响主功能；离屏通知也不依赖它
    });
  });
}

boot();
