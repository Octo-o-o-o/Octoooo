import { mountConsumption } from "./usage-consumption.js";
import { DeviceClient } from "./client.js";
import { taskPanel } from "./tasks.js";
const ownerMode = location.pathname === "/owner";
const desktopMode = ownerMode && window.__ANYVIA_DESKTOP__ === true;
const configuredGateway = document.querySelector('meta[name="anyvia-gateway"]')?.content;
const client = new DeviceClient({ baseUrl: configuredGateway || location.origin });
const tasks = taskPanel(client, document.querySelector("#task-panel"));
function bindClient() {
  const token = localStorage.getItem(storageKeys.token);
  client.bind(token ? { id: deviceId(), token } : null);
}
import {
  clearLocalIdentity,
  loadOrCreateDeviceId,
  storageKeys,
} from "./device-id.js";
import { invalidateAvatarStudio, armSpeechBaseline, bindPresentationSpeak, disarmSpeech, mountPresentation, onSocketSpeech, refreshOwnerDevices, reloadPresentation, setSpeechActivity } from "./presentation.js";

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
const attentionSeen = new Set();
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
  fontStep: "octoooo.fontStep",
  deviceLabel: "octoooo.deviceLabel",
  deskWidgets: "octoooo.deskWidgets",
  pages: "octoooo.pages",
};

// 页面注册表：声明顺序即导航默认顺序；新增页面（<section> + nav-btn + 本表一行）自动进入设置「页面」。
const PAGE_DEFS = [
  { id: "inbox", title: "收件箱", canHide: true },
  { id: "desk", title: "仪表盘", canHide: true },
  { id: "sources", title: "来源任务", canHide: true },
  { id: "usage", title: "用量", canHide: true },
  { id: "history", title: "历史", canHide: true },
  { id: "replies", title: "回发记录", canHide: true },
  { id: "devices", title: "设备", canHide: true },
  { id: "consumption", title: "消耗", canHide: true },
  { id: "settings", title: "设置", canHide: false },
];

function loadPagesConfig() {
  try {
    const raw = localStorage.getItem(prefKeys.pages);
    if (raw === null) return { order: [], hidden: [] };
    const cfg = JSON.parse(raw);
    return {
      order: Array.isArray(cfg.order) ? cfg.order : [],
      hidden: Array.isArray(cfg.hidden) ? cfg.hidden : [],
    };
  } catch {
    return { order: [], hidden: [] };
  }
}

function savePagesConfig(cfg) {
  localStorage.setItem(prefKeys.pages, JSON.stringify(cfg));
}

// 生效顺序 = 已存顺序中的合法项在前 + 注册表新增页按声明序补尾。
function effectivePages() {
  const cfg = loadPagesConfig();
  const out = [];
  for (const id of cfg.order) {
    if (PAGE_DEFS.some((def) => def.id === id) && !out.includes(id)) out.push(id);
  }
  for (const def of PAGE_DEFS) if (!out.includes(def.id)) out.push(def.id);
  return out;
}

function hiddenPageIds() {
  return new Set(
    loadPagesConfig().hidden.filter((id) => {
      const def = PAGE_DEFS.find((item) => item.id === id);
      return def !== undefined && def.canHide;
    }),
  );
}

function pageVisible(id) {
  const def = PAGE_DEFS.find((item) => item.id === id);
  if (def === undefined) return true; // 未注册页（如 pairing）不受开关控制
  return !def.canHide || !hiddenPageIds().has(id);
}

function firstVisiblePage() {
  return effectivePages().find((id) => pageVisible(id)) ?? "settings";
}

// 按生效顺序重排导航按钮并重算显隐（owner 锁定的页同时受 data-owner 门控）。
function applyPageNav() {
  const nav = document.querySelector(".appnav");
  if (nav === null) return;
  const hidden = hiddenPageIds();
  const buttons = new Map(
    [...nav.querySelectorAll(".nav-btn")].map((btn) => [btn.dataset.nav, btn]),
  );
  for (const id of effectivePages()) {
    const btn = buttons.get(id);
    if (btn) nav.append(btn);
  }
  nav.querySelectorAll(".nav-btn").forEach((btn) => {
    const ownerGated = btn.hasAttribute("data-owner") && !state.owner.unlocked;
    btn.hidden = hidden.has(btn.dataset.nav) || ownerGated;
  });
}

function setPageHidden(id, hidden) {
  const def = PAGE_DEFS.find((item) => item.id === id);
  if (def === undefined || !def.canHide) return;
  const cfg = loadPagesConfig();
  cfg.hidden = hidden
    ? [...new Set([...cfg.hidden, id])]
    : cfg.hidden.filter((item) => item !== id);
  savePagesConfig(cfg);
  applyPageNav();
  if (!pageVisible(state.view)) showView(firstVisiblePage());
}

function movePage(id, delta) {
  const ids = effectivePages();
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return;
  [ids[from], ids[to]] = [ids[to], ids[from]];
  const cfg = loadPagesConfig();
  cfg.order = ids;
  savePagesConfig(cfg);
  applyPageNav();
}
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

const fontSteps = ["-1", "0", "1", "2", "3"];

function applyFontStep(step) {
  const value = fontSteps.includes(step) ? step : "0";
  document.documentElement.dataset.fontstep = value;
  localStorage.setItem(prefKeys.fontStep, value);
  document.querySelectorAll("#fontstep-seg button").forEach((button) => {
    const on = button.dataset.fontstep === value;
    button.classList.toggle("on", on);
    button.setAttribute("aria-checked", String(on));
  });
}

/* ---------- 状态 ---------- */

const HELLO_CAPABILITIES = ["device_profile", "presentation_tiers", "consumption_v1"];
const HELLO_AUTHENTICATION = ["pair.request", "auth"];

const state = {
  activities: new Map(),
  quota: null,
  quotaError: "",
  quotaRequest: 0,
  tokenFacts: [],
  sources: null,
  sourcesGranted: false,
  sourcesError: "",
  sourcesRequest: 0,
  sourcesPending: false,
  authed: false,
  lastError: "",
  reconnectAttempt: 0,
  socket: null,
  stopped: false,
  pingTimer: 0,
  view: "inbox",
  pendingView: null,
  pairingExpiry: 0,
  protocol: "1.0.0",
  capabilities: [],
  deviceScopes: [],
  helloRejected: false,
  inboxScope: "device",
  owner: {
    unlocked: false,
    token: "",
    context: "",
    devices: [],
    pairings: [],
    replies: [],
    activities: new Map(),
    nextCursor: null,
    listError: "",
    identityEpoch: 0,
    listGen: 0,
    detailGen: 0,
    writeSeq: 0,
    actionSeqById: new Map(),
    appliedSeqById: new Map(),
    abort: null,
  },
};

const inboxDraftsByScope = {
  device: new Map(),
  owner: new Map(),
};

function deviceId() {
  return loadOrCreateDeviceId(localStorage, globalThis.crypto);
}

function protocolHeaders() {
  if (state.protocol !== "1.1.0") return {};
  return { "Octoooo-Protocol-Version": "1.1.0", "Octoooo-Consumption-Version": "1" };
}

function deviceHeaders() {
  const token = localStorage.getItem(storageKeys.token);
  return {
    Authorization: `Bearer ${token ?? ""}`,
    "X-Octo-Device-Id": deviceId(),
    ...protocolHeaders(),
  };
}

function deviceRequestIdentity() {
  return { epoch: state.deviceEpoch || 0, token: localStorage.getItem(storageKeys.token), id: deviceId() };
}

function deviceRequestCurrent(identity) {
  return state.authed && identity.epoch === (state.deviceEpoch || 0) &&
    identity.token === localStorage.getItem(storageKeys.token) && identity.id === deviceId();
}

function ownerHeaders() {
  return { Authorization: `Bearer ${state.owner.token}`, ...protocolHeaders() };
}

function stringList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;
}

function selectSharedProtocol(message) {
  if (message == null || typeof message !== "object") {
    return { ok: false, reason: "hello 不是对象" };
  }
  const auth = stringList(message.authentication);
  if (auth === null || !HELLO_AUTHENTICATION.every((name) => auth.includes(name))) {
    return { ok: false, reason: "hello authentication 不受支持" };
  }
  const advertised = message.protocol_version;
  if (advertised === "1.1.0") {
    const caps = stringList(message.capabilities);
    if (caps === null) return { ok: false, reason: "hello capabilities 缺失或无效" };
    if (caps.some((name) => !HELLO_CAPABILITIES.includes(name))) {
      return { ok: false, reason: "hello 含未知 capability" };
    }
    if (message.activity_schema !== "1.1.0" || message.event_schema !== "1.1.0") {
      return { ok: false, reason: "hello schema 与 1.1.0 不一致" };
    }
    return {
      ok: true,
      protocol: "1.1.0",
      capabilities: HELLO_CAPABILITIES.filter((name) => caps.includes(name)),
    };
  }
  if (advertised === "1.0.0") {
    if (Object.prototype.hasOwnProperty.call(message, "capabilities")) {
      const caps = stringList(message.capabilities);
      if (caps === null || caps.length > 0) {
        return { ok: false, reason: "1.0 hello capabilities 不一致" };
      }
    }
    if (
      Object.prototype.hasOwnProperty.call(message, "activity_schema") &&
      message.activity_schema !== "1.0.0"
    ) {
      return { ok: false, reason: "1.0 hello schema 不一致" };
    }
    if (
      Object.prototype.hasOwnProperty.call(message, "event_schema") &&
      message.event_schema !== "1.0.0"
    ) {
      return { ok: false, reason: "1.0 hello schema 不一致" };
    }
    return { ok: true, protocol: "1.0.0", capabilities: [] };
  }
  return { ok: false, reason: "hello 协议不受支持" };
}

function deviceHasScope(scope) {
  // 缓存 scopes：临时断线可编辑草稿；无 scope / 撤销后保持 disabled。
  return state.deviceScopes.includes(scope);
}

function deviceConnectionLive() {
  return Boolean(state.authed && state.socket?.readyState === WebSocket.OPEN);
}

function syncComposerAccess() {
  const canReply = deviceHasScope("reply:create");
  const noActTitle = "当前设备无权操作，仅可查阅";
  const input = $("#composer-input");
  const submit = $("#composer-form button[type=submit]");
  if (input) input.disabled = !canReply;
  if (submit) {
    submit.disabled = !canReply;
    submit.title = canReply ? "" : noActTitle;
  }
}

// Owner 异步不变量（有限代次，互不顶替）：
// identityEpoch：解锁/锁定/401/换 token → 丢弃全部特权结果。
// listGen：列表请求顺序；旧列表响应不得覆盖新列表。
// writeSeq + actionSeqById：每 activity 动作回读顺序；同 id 旧动作响应不得覆盖较新，其它 id 互不影响。
// writeSeq + appliedSeqById：已写入列表/详情的请求序号。写入方：
//   初始 openDetail GET、动作 readback、分页/reset 列表、WS 触发的列表刷新。
//   同 id 旧响应不得倒退较新结果。openDetail 取 writeSeq 但不写 actionSeqById，
//   因此动作失败不会让初始读永远失效；若旧响应被舍弃，则呈现已应用的权威记录。
// detailGen：仅当前详情选择与身份；关闭/切换可阻止覆盖详情，不得取消列表回读。
function ownerIdentityCurrent(epoch, token) {
  return (
    epoch === state.owner.identityEpoch &&
    state.owner.unlocked &&
    state.owner.token === token &&
    token.length > 0
  );
}

function ownerListCurrent(listGen, epoch, token) {
  return ownerIdentityCurrent(epoch, token) && listGen === state.owner.listGen;
}

function ownerDetailCurrent(detailGen, epoch, token) {
  return ownerIdentityCurrent(epoch, token) && detailGen === state.owner.detailGen;
}

function ownerActionCurrent(id, seq, epoch, token) {
  return ownerIdentityCurrent(epoch, token) && state.owner.actionSeqById.get(id) === seq;
}

function presentOwnerDetailIfCurrent(activity, detailGen, epoch, token, openId) {
  if (
    activity == null ||
    typeof activity !== "object" ||
    typeof activity.id !== "string" ||
    !ownerDetailCurrent(detailGen, epoch, token) ||
    openId !== activity.id ||
    detailOpenId !== activity.id
  ) {
    return;
  }
  fillDetail(activity);
}

function applyOwnerFetchedActivity(activity, seq, options) {
  const epoch = options.epoch;
  const token = options.token;
  const fillDetailIfCurrent = Boolean(options.fillDetailIfCurrent);
  const detailGen = options.detailGen;
  const openId = options.openId;
  if (!ownerIdentityCurrent(epoch, token)) return false;
  if (activity == null || typeof activity !== "object" || typeof activity.id !== "string") {
    return false;
  }
  const id = activity.id;
  const applied = state.owner.appliedSeqById.get(id) ?? 0;
  if (applied <= seq) {
    state.owner.appliedSeqById.set(id, seq);
    state.owner.activities.set(id, activity);
    if (state.inboxScope === "owner") renderInbox();
    if (fillDetailIfCurrent) presentOwnerDetailIfCurrent(activity, detailGen, epoch, token, openId);
    return true;
  }
  if (fillDetailIfCurrent) {
    const current = state.owner.activities.get(id);
    if (current) presentOwnerDetailIfCurrent(current, detailGen, epoch, token, openId);
  }
  return false;
}

async function fetchJson(url, options = {}, headers = {}) {
  const response = await fetch(client.url(url), {
    ...options,
    headers: { ...(options.headers ?? {}), ...headers },
  });
  if (!response.ok) {
    let message = `HTTP ${String(response.status)}`;
    try {
      const body = await response.json();
      if (body && typeof body.error === "string") message = body.error;
    } catch {
      // 保留 HTTP 状态
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function isOwnerUnauthorized(error) {
  return Boolean(error) && error.status === 401;
}

async function ownerFetchJson(url, options = {}) {
  if (!ownerMode) throw new Error("请在独立 Owner 入口管理");
  try {
    return await fetchJson(url, options, ownerHeaders());
  } catch (error) {
    if (isOwnerUnauthorized(error)) lockOwner();
    throw error;
  }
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

/* request_id → 提交中的回发；收到匹配的 reply.accepted 才清空输入，
   断线/服务端报错时恢复可重试状态（文本始终保留到确认为止）。 */
const pendingReplies = new Map();

function submitReply({ input, button, activityId }) {
  const text = input.value;
  if (!text) return;
  const requestId = crypto.randomUUID();
  const message = { type: "reply.submit", text, request_id: requestId };
  if (activityId) message.activity_id = activityId;
  if (!send(message)) {
    reportUnsent();
    return;
  }
  pendingReplies.set(requestId, { input, button });
  if (button) button.disabled = true;
}

function confirmReply(requestId) {
  const pending = typeof requestId === "string" ? pendingReplies.get(requestId) : undefined;
  if (pending === undefined) return;
  pendingReplies.delete(requestId);
  pending.input.value = "";
  if (pending.button) pending.button.disabled = false;
}

function failPendingReplies() {
  if (pendingReplies.size === 0) return;
  for (const pending of pendingReplies.values()) {
    if (pending.button) pending.button.disabled = false;
  }
  pendingReplies.clear();
  toast("回发未确认，请重试", "bad");
}

function pairLabel() {
  const stored = localStorage.getItem(prefKeys.deviceLabel);
  if (stored) return stored.slice(0, 80);
  return navigator.userAgent.slice(0, 80);
}

function requestPairing() {
  send(client.pairingMessage(deviceId(), pairLabel(), state.protocol, state.capabilities));
}

function sendAuth(token) {
  client.bind({ id: deviceId(), token });
  send(client.authMessage(state.protocol, state.capabilities));
}

function handleSocketMessage(message) {
  if (message.type === "hello") {
    const selected = selectSharedProtocol(message);
    if (!selected.ok) {
      state.helloRejected = true;
      setConnection("协议不受支持", "offline");
      setLastError(selected.reason);
      return;
    }
    state.helloRejected = false;
    state.protocol = selected.protocol;
    state.capabilities = selected.capabilities;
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
    if (!(ownerMode && state.view === "settings")) showView("pairing");
    $("#pairing").hidden = false;
    $("#pairing-code").textContent = message.code;
    updateDesktopOnboarding();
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
    updateDesktopOnboarding();
    const device = message.device;
    state.deviceScopes =
      device != null && typeof device === "object" && Array.isArray(device.scopes)
        ? device.scopes.filter((scope) => typeof scope === "string")
        : [];
    bindClient();
    syncComposerAccess();
    void consumptionPanel.refresh();
    $("#pairing").hidden = true;
    setConnection("已连接", "online");
    setLastError("");
    // 来源任务没有 WS 推送帧；重新认证后按当前视图重新读取，并解除断线时的禁用状态。
    state.sourcesError = "";
    renderSources();
    if (state.view === "sources") void refreshSources();
    void armSpeechBaseline().catch(() => undefined);
    void reloadPresentation();
    void refreshOwnerDevices().catch(() => undefined);
    if (state.view === "pairing" || (ownerMode && state.view === "settings" && !state.owner.unlocked)) {
      const next = state.pendingView;
      state.pendingView = null;
      showView(next !== null && views.includes(next) && next !== "pairing" ? next : "inbox");
    }
    if (desktopMode && state.owner.unlocked) {
      showView("inbox");
      void setInboxScope("owner");
    }
    return;
  }
  if (["sync", "quota.sync", "quota.updated", "activity.created", "activity.updated", "activity.delivery.updated"].includes(message.type) && !state.authed) return;
  if (message.type === "sync") {
    state.activities = new Map(
      message.activities.map((activity) => [activity.id, activity]),
    );
    renderInbox();
    return;
  }
  if (message.type === "quota.sync" || message.type === "quota.updated") {
    acceptQuota(message.quota);
    return;
  }
  if (
    message.type === "activity.created" ||
    message.type === "activity.updated" ||
    message.type === "activity.delivery.updated"
  ) {
    const activity = message.activity;
    if (message.type === "activity.created" && activity.urgency === "high" && activity.status === "unread" && !attentionSeen.has(activity.id)) {
      attentionSeen.add(activity.id);
      if (attentionSeen.size > 256) attentionSeen.delete(attentionSeen.values().next().value);
      toast("有事项需要你查看，请打开未读事项。Agent 操作请回到原工具处理。", "attention");
    }
    upsertActivity(activity);
    return;
  }
  if (message.type === "reply.accepted") {
    confirmReply(message.request_id ?? message.reply?.request_id);
    toast("已回发到无工具测试端", "ok");
    return;
  }
  if (message.type === "presentation.speech") {
    void onSocketSpeech(message).catch(() => undefined);
    return;
  }
  if (message.type === "error") {
    failPendingReplies();
    setConnection(message.error, "offline");
    setLastError(message.error);
    if (["auth_failed", "device_revoked", "authorization_changed"].includes(message.code)) {
      disarmSpeech();
      state.deviceEpoch = (state.deviceEpoch || 0) + 1;
      client.invalidate();
      state.activities.clear();
      state.historyRequest = (state.historyRequest || 0) + 1;
      $("#history-list").replaceChildren();
      inboxDraftsByScope.device.clear();
      closeDetail();
      stopDesk();
      renderInbox();
      state.authed = false;
      state.deviceScopes = [];
      if (message.code !== "authorization_changed") localStorage.removeItem(storageKeys.token);
      bindClient(); tasks.clear();
      const note = message.code === "authorization_changed" ? "授权已变化或接入暂停，等待重新同步" : "设备授权已失效，请重新配对";
      clearQuota(note);
      consumptionPanel.clear(note);
      clearSources(note);
      syncComposerAccess();
      if (desktopMode) {
        $("#pairing-code").textContent = "";
        showView("settings"); updateDesktopOnboarding();
      }
    }
    // 认证失败不降协议重试绕过；下一轮 hello 再协商。
  }
}

function applyDeviceActivityUpdate(activity) {
  if (activity == null || typeof activity !== "object") return;
  const id = activity.id;
  const status = activity.status;
  if (typeof id !== "string") return;
  if (status === "read" || status === "dismissed") {
    state.activities.delete(id);
  } else {
    state.activities.set(id, activity);
  }
}

function upsertActivity(activity) {
  applyDeviceActivityUpdate(activity);
  if (state.inboxScope === "owner" && state.owner.unlocked) {
    void loadOwnerActivities({ reset: true });
    return;
  }
  renderInbox();
  if (state.view === "desk") deskRefreshDynamic();
}

function activityActionPath(action) {
  return action === "dismiss" ? "dismiss" : "read";
}

async function refreshOwnerActivity(id) {
  if (!state.owner.unlocked) return;
  const seq = ++state.owner.writeSeq;
  state.owner.actionSeqById.set(id, seq);
  const epoch = state.owner.identityEpoch;
  const token = state.owner.token;
  const openId = detailOpenId;
  const detailGen = state.owner.detailGen;
  try {
    const data = await ownerFetchJson(`/v1/owner/activities/${id}`);
    if (!ownerActionCurrent(id, seq, epoch, token)) return;
    applyOwnerFetchedActivity(data.activity, seq, {
      epoch,
      token,
      fillDetailIfCurrent: true,
      detailGen,
      openId,
    });
  } catch (error) {
    if (!ownerActionCurrent(id, seq, epoch, token)) return;
    toast(`状态回读失败：${error instanceof Error ? error.message : "未知"}`, "bad");
    if (state.inboxScope === "owner") renderInbox();
    const current = state.owner.activities.get(id);
    if (current) presentOwnerDetailIfCurrent(current, detailGen, epoch, token, openId);
  }
}

async function submitActivityAction(activityId, action) {
  // 断线只清 authed、保留 scopes；撤销才清空 scopes。无权限静默，断线须提示未发送。
  if (!deviceHasScope("activity:read")) return;
  if (!deviceConnectionLive()) {
    reportUnsent();
    return;
  }
  try {
    const epoch = state.deviceEpoch || 0;
    const result = await fetchJson(
      `/v1/activities/${activityId}/${activityActionPath(action)}`,
      { method: "POST" },
      deviceHeaders(),
    );
    if (!state.authed || (state.deviceEpoch || 0) !== epoch) return;
    const projected =
      result && typeof result === "object" && result.activity && typeof result.activity === "object"
        ? result.activity
        : null;
    if (projected) applyDeviceActivityUpdate(projected);
    else {
      applyDeviceActivityUpdate({
        id: activityId,
        status: action === "dismiss" ? "dismissed" : "read",
      });
    }
    if (state.inboxScope !== "owner") {
      renderInbox();
      if (state.view === "desk") deskRefreshDynamic();
      if (detailOpenId === activityId) closeDetail();
    }
    if (state.owner.unlocked) await refreshOwnerActivity(activityId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知";
    toast(`操作失败：${message}`, "bad");
    setLastError(message);
  }
}

function connect() {
  if (state.stopped) return;
  const socketUrl = new URL(client.socketUrl());
  socketUrl.searchParams.set("consumption", "1");
  const socket = new WebSocket(socketUrl);
  state.socket = socket;
  setConnection("连接中", "offline");
  socket.addEventListener("message", (event) => {
    if (state.socket !== socket) return;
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
    if (state.socket !== socket) return;
    state.deviceEpoch = (state.deviceEpoch || 0) + 1;
    client.invalidate();
    state.authed = false;
    disarmSpeech();
    clearQuota("连接已断开，重连后重新读取用量");
    consumptionPanel.clear("连接已断开，重连后重新读取消耗");
    clearInterval(state.pingTimer);
    failPendingReplies();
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

const views = ["inbox", "desk", "sources", "usage", "history", "replies", "devices", "consumption", "settings", "pairing"];

function showView(name) {
  const ownerView = ownerMode && (name === "settings" || (state.owner.unlocked && ["devices", "replies"].includes(name)));
  if (!state.authed && name !== "pairing" && !ownerView) {
    // 认证前只能停在配对页；记住深链接 / PWA 快捷方式的目标视图，auth.ok 后恢复。
    state.pendingView = name;
    name = "pairing";
  }
  if ((name === "replies" || name === "devices") && !state.owner.unlocked) {
    name = "settings";
  }
  if (!pageVisible(name)) name = firstVisiblePage();
  state.view = name;
  for (const view of views) {
    $(`#view-${view}`).hidden = view !== name;
  }
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("on", btn.dataset.nav === name);
  });
  if (name === "history") void renderHistory();
  if (name === "sources") void refreshSources();
  if (name === "usage") void refreshQuota();
  if (name === "consumption") void consumptionPanel.refresh();
  else consumptionPanel.clear();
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
  showView(views.includes(name) ? name : ownerMode ? "settings" : "inbox");
}

/* ---------- 收件箱 ---------- */

function collectInboxDrafts(scope) {
  const drafts = new Map(inboxDraftsByScope[scope] ?? []);
  for (const article of document.querySelectorAll("#activities article.activity")) {
    if (article.dataset.inboxScope !== scope) continue;
    const id = article.dataset.activityId;
    const input = article.querySelector("form.reply input");
    if (typeof id === "string" && id.length > 0 && input && typeof input.value === "string") {
      drafts.set(id, input.value);
    }
  }
  inboxDraftsByScope[scope] = drafts;
  return drafts;
}

function rememberInboxDrafts() {
  collectInboxDrafts(state.inboxScope);
}

function inboxActivities() {
  if (state.inboxScope === "owner") {
    return [...state.owner.activities.values()].sort((a, b) =>
      b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id),
    );
  }
  return [...state.activities.values()].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
}

function updateInboxScopeUI() {
  const deviceBtn = $("#inbox-scope-device");
  const ownerBtn = $("#inbox-scope-owner");
  if (deviceBtn) deviceBtn.classList.toggle("on", state.inboxScope === "device");
  if (ownerBtn) ownerBtn.classList.toggle("on", state.inboxScope === "owner");
  const title = $("#inbox-title");
  if (title) title.textContent = state.inboxScope === "owner" ? "全部事项" : "未读事项";
}

function renderInbox() {
  updateInboxScopeUI();
  const drafts = collectInboxDrafts(state.inboxScope);
  const list = inboxActivities();
  const container = $("#activities");
  container.replaceChildren(
    ...list.map((activity) => activityCard(activity, drafts.get(activity.id) ?? "")),
  );
  $("#count").textContent = String(list.length);
  const empty = $("#empty");
  const emptyTitle = $("#empty-title");
  const emptyCopy = $("#empty-copy");
  if (state.inboxScope === "owner") {
    if (emptyTitle) emptyTitle.textContent = "没有可查阅事项";
    if (emptyCopy) emptyCopy.textContent = "dnd、无目标、失败投递和历史均可在此找回。";
  } else {
    if (emptyTitle) emptyTitle.textContent = "没有未读事项";
    if (emptyCopy) emptyCopy.textContent = "来自任何设备的消息会实时出现在这里。";
  }
  empty.hidden = list.length > 0 || Boolean(state.owner.listError);
  const status = $("#owner-inbox-status");
  if (status) {
    if (state.inboxScope === "owner" && state.owner.listError) {
      status.hidden = false;
      status.textContent = state.owner.listError;
    } else {
      status.hidden = true;
      status.textContent = "";
    }
  }
  const more = $("#owner-more");
  if (more) {
    more.hidden = state.inboxScope !== "owner" || state.owner.nextCursor === null;
  }
  const badge = $("#nav-inbox-count");
  const deviceCount = state.activities.size;
  badge.hidden = deviceCount === 0;
  badge.textContent = String(deviceCount);
  document.title = deviceCount > 0 ? `Anyvia (${String(deviceCount)})` : "Anyvia";
}

function activityCard(activity, replyDraft = "") {
  const ownerList = state.inboxScope === "owner";
  const article = el("article", "activity");
  article.dataset.activityId = activity.id;
  article.dataset.inboxScope = ownerList ? "owner" : "device";
  if (ownerList && typeof activity.status === "string") {
    article.dataset.activityStatus = activity.status;
  }

  const head = el("div", "activity-head");
  if (ownerList) {
    head.append(el("span", "badge", activity.status ?? ""));
  } else {
    head.append(el("span", "unread-dot"));
  }
  const title = el("h3", "", activity.title);
  title.addEventListener("click", () => openDetail(activity.id));
  head.append(title, el("time", "", fmtRelative(activity.created_at)));

  const body = el("p", "activity-body", activity.body);
  const marks = el("div", "activity-marks");
  if (ownerList) {
    const deliveries = Array.isArray(activity.deliveries) ? activity.deliveries : [];
    const failed = deliveries.filter((item) => item.status === "failed");
    for (const delivery of failed) {
      marks.append(el("span", "badge bad", `${delivery.surface_id}: failed`));
    }
  }

  const foot = el("div", "activity-foot");
  const canRead = deviceHasScope("activity:read");
  const canReply = deviceHasScope("reply:create");
  const noActTitle = "当前设备无权操作，仅可查阅";
  const readButton = el("button", "btn small primary", "标为已读");
  readButton.type = "button";
  if (!canRead) {
    readButton.disabled = true;
    readButton.title = noActTitle;
  } else {
    readButton.addEventListener("click", () => {
      void submitActivityAction(activity.id, "read");
    });
  }
  const dismissButton = el("button", "btn small danger", "关闭");
  dismissButton.type = "button";
  dismissButton.title = canRead ? "不再显示此事项" : noActTitle;
  if (!canRead) {
    dismissButton.disabled = true;
  } else {
    dismissButton.addEventListener("click", () => {
      void submitActivityAction(activity.id, "dismiss");
    });
  }

  const reply = el("form", "reply");
  const input = document.createElement("input");
  input.type = "text";
  input.maxLength = 4000;
  input.placeholder = "回发到无工具测试端";
  input.setAttribute("aria-label", "测试回发文本");
  input.value = replyDraft;
  const submit = el("button", "btn small", "回发");
  submit.type = "submit";
  if (!canReply) {
    input.disabled = true;
    submit.disabled = true;
    submit.title = noActTitle;
  }
  reply.append(input, submit);
  reply.addEventListener("submit", (event) => {
    event.preventDefault();
    submitReply({ input, button: submit, activityId: activity.id });
  });

  foot.append(readButton, dismissButton, reply);
  article.append(head, body);
  if (ownerList && marks.childNodes.length > 0) article.append(marks);
  article.append(foot);
  return article;
}

/* ---------- 详情浮层 ---------- */

let detailOpenId = "";

function fillDetail(activity) {
  detailOpenId = activity.id;
  const overlay = $("#detail");
  if (overlay) {
    overlay.dataset.activityStatus = typeof activity.status === "string" ? activity.status : "";
  }
  $("#detail-title").textContent = activity.title;
  $("#detail-time").textContent = `${fmtFull(activity.created_at)} · Activity ${activity.id.slice(0, 8)}…`;
  $("#detail-body").textContent = activity.body;
  const meta = $("#detail-meta");
  meta.replaceChildren();
  const dtId = el("dt", "", "correlation_id");
  const ddId = el("dd", "", activity.correlation_id);
  const dtStatus = el("dt", "", "状态");
  const ddStatus = el("dd", "", activity.status);
  ddStatus.id = "detail-status";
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
  if (typeof activity.urgency === "string" && activity.urgency.length > 0) {
    meta.append(el("dt", "", "紧急度"), el("dd", "", activity.urgency));
  }
  if (typeof activity.sensitivity === "string" && activity.sensitivity.length > 0) {
    meta.append(el("dt", "", "敏感度"), el("dd", "", activity.sensitivity));
  }
  renderDeliveries(activity);
  const canRead = deviceHasScope("activity:read");
  const canReply = deviceHasScope("reply:create");
  const noActTitle = "当前设备无权操作，仅可查阅";
  const readBtn = $("#detail-read");
  const dismissBtn = $("#detail-dismiss");
  if (readBtn) {
    readBtn.disabled = !canRead;
    readBtn.title = canRead ? "" : noActTitle;
  }
  if (dismissBtn) {
    dismissBtn.disabled = !canRead;
    dismissBtn.title = canRead ? "" : noActTitle;
  }
  const replyInput = $("#detail-reply-input");
  const replySubmit = $("#detail-reply-form button[type=submit]");
  if (replyInput) replyInput.disabled = !canReply;
  if (replySubmit) {
    replySubmit.disabled = !canReply;
    replySubmit.title = canReply ? "" : noActTitle;
  }
  $("#detail-why").hidden = !state.owner.unlocked;
  $("#detail-why-box").hidden = true;
  $("#detail").hidden = false;
  setSpeechActivity(activity.id);
}

function openDetail(id) {
  state.owner.detailGen += 1;
  if (state.inboxScope === "owner" && state.owner.unlocked) {
    const seq = ++state.owner.writeSeq;
    const detailGen = state.owner.detailGen;
    const epoch = state.owner.identityEpoch;
    const token = state.owner.token;
    detailOpenId = id;
    void ownerFetchJson(`/v1/owner/activities/${id}`)
      .then((data) => {
        applyOwnerFetchedActivity(data.activity, seq, {
          epoch,
          token,
          fillDetailIfCurrent: true,
          detailGen,
          openId: id,
        });
      })
      .catch((error) => {
        if (!ownerDetailCurrent(detailGen, epoch, token) || detailOpenId !== id) return;
        const current = state.owner.activities.get(id);
        if (current) {
          fillDetail(current);
          return;
        }
        toast(`详情不可用：${error instanceof Error ? error.message : "未知"}`, "bad");
      });
    return;
  }
  const activity = state.activities.get(id);
  if (!activity) return;
  fillDetail(activity);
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
  state.owner.detailGen += 1;
  detailOpenId = "";
  const title = $("#detail-title");
  if (title) title.textContent = "";
  const time = $("#detail-time");
  if (time) time.textContent = "";
  const body = $("#detail-body");
  if (body) body.textContent = "";
  const meta = $("#detail-meta");
  if (meta) meta.replaceChildren();
  const deliveries = $("#detail-deliveries");
  if (deliveries) deliveries.replaceChildren();
  const whyBox = $("#detail-why-box");
  if (whyBox) {
    whyBox.replaceChildren();
    whyBox.hidden = true;
  }
  const why = $("#detail-why");
  if (why) why.hidden = true;
  const replyInput = $("#detail-reply-input");
  if (replyInput) {
    replyInput.value = "";
    replyInput.disabled = false;
  }
  const replySubmit = $("#detail-reply-form button[type=submit]");
  if (replySubmit) {
    replySubmit.disabled = false;
    replySubmit.title = "";
  }
  const overlay = $("#detail");
  if (overlay) {
    overlay.hidden = true;
    delete overlay.dataset.activityStatus;
  }
  const readBtn = $("#detail-read");
  const dismissBtn = $("#detail-dismiss");
  if (readBtn) {
    readBtn.disabled = false;
    readBtn.title = "";
  }
  if (dismissBtn) {
    dismissBtn.disabled = false;
    dismissBtn.title = "";
  }
}

function clearContextPrivilegedDom() {
  const chip = $("#context-chip");
  if (chip) {
    chip.replaceChildren();
    chip.textContent = "";
    chip.hidden = true;
    delete chip.dataset.context;
  }
  document.querySelectorAll("#context-seg button").forEach((button) => {
    button.classList.remove("on");
  });
}

function clearOwnerDom() {
  state.owner.management = null;
  for (const id of ["#managed-sources", "#managed-providers"]) $(id)?.replaceChildren();
  const replies = $("#replies-list");
  if (replies) replies.replaceChildren();
  const devices = $("#devices-list");
  if (devices) devices.replaceChildren();
  const pairings = $("#pairings-list");
  if (pairings) pairings.replaceChildren();
  const pending = $("#pending-approvals");
  if (pending) {
    pending.hidden = true;
    pending.replaceChildren();
  }
  const desk = $("#desk-grid");
  if (desk) desk.replaceChildren();
  const status = $("#owner-inbox-status");
  if (status) {
    status.hidden = true;
    status.textContent = "";
  }
  const more = $("#owner-more");
  if (more) more.hidden = true;
  document.querySelectorAll("#activities article.activity[data-inbox-scope='owner']").forEach((article) => {
    article.replaceChildren();
    delete article.dataset.activityStatus;
  });
  clearContextPrivilegedDom();
}

function ownerPrivilegedSnapshot() {
  return {
    unlocked: state.owner.unlocked,
    hasToken: Boolean(state.owner.token),
    activityCount: state.owner.activities.size,
    replyCount: state.owner.replies.length,
    deviceCount: state.owner.devices.length,
    pairingCount: state.owner.pairings.length,
    context: state.owner.context,
    listError: state.owner.listError,
    inboxScope: state.inboxScope,
    ownerDraftCount: inboxDraftsByScope.owner.size,
    detailId: detailOpenId,
    detailBody: $("#detail-body")?.textContent ?? "",
    detailTitle: $("#detail-title")?.textContent ?? "",
    repliesText: $("#replies-list")?.textContent ?? "",
    devicesText: $("#devices-list")?.textContent ?? "",
    pairingsText: $("#pairings-list")?.textContent ?? "",
    pendingText: $("#pending-approvals")?.textContent ?? "",
    deskText: $("#desk-grid")?.textContent ?? "",
    contextChipText: $("#context-chip")?.textContent ?? "",
    contextChipAttr: $("#context-chip")?.dataset.context ?? "",
    contextSegOn: [...document.querySelectorAll("#context-seg button.on")].map(
      (button) => button.dataset.context ?? "",
    ),
    activityDrafts: [...document.querySelectorAll("#activities article.activity")].map((article) => ({
      id: article.dataset.activityId ?? "",
      scope: article.dataset.inboxScope ?? "",
      status: article.dataset.activityStatus ?? "",
      draft: article.querySelector("form.reply input")?.value ?? "",
    })),
  };
}

if (typeof window !== "undefined") {
  window.__octoOwnerSnapshot = ownerPrivilegedSnapshot;
}

/* ---------- ⌘K 全局搜索 ---------- */

const PALETTE_PAGES = [
  { view: "inbox", label: "收件箱" },
  { view: "desk", label: "仪表盘" },
  { view: "sources", label: "来源任务" },
  { view: "usage", label: "用量" },
  { view: "history", label: "历史" },
  { view: "consumption", label: "消耗" },
  { view: "settings", label: "设置" },
];

let paletteIndex = 0;
let paletteItems = [];

function paletteOpen() {
  return !$("#palette").hidden;
}

function openPalette() {
  $("#palette").hidden = false;
  const input = $("#palette-input");
  input.value = "";
  renderPalette("");
  input.focus();
}

function closePalette() {
  $("#palette").hidden = true;
}

function renderPalette(query) {
  const q = query.trim().toLowerCase();
  const items = [];
  for (const page of PALETTE_PAGES) {
    if (pageVisible(page.view) && (!q || page.label.toLowerCase().includes(q))) {
      items.push({ kind: "页面", label: page.label, view: page.view });
    }
  }
  if (q) {
    const matches = [...state.activities.values()]
      .filter((activity) =>
        `${activity.title}\n${activity.body}`.toLowerCase().includes(q),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 8);
    for (const activity of matches) {
      items.push({ kind: "事项", label: activity.title, activityId: activity.id });
    }
  }
  paletteItems = items;
  paletteIndex = 0;
  const results = $("#palette-results");
  results.replaceChildren();
  if (items.length === 0) {
    results.append(el("p", "palette-empty", "没有匹配的事项或页面"));
    return;
  }
  items.forEach((item, index) => {
    const button = el("button", "palette-item");
    button.type = "button";
    button.setAttribute("role", "option");
    button.append(el("span", "kind", item.kind), el("span", "label", item.label));
    button.classList.toggle("on", index === paletteIndex);
    button.addEventListener("click", () => activatePaletteItem(item));
    results.append(button);
  });
}

function movePalette(delta) {
  if (paletteItems.length === 0) return;
  paletteIndex = (paletteIndex + delta + paletteItems.length) % paletteItems.length;
  document.querySelectorAll("#palette-results .palette-item").forEach((node, index) => {
    node.classList.toggle("on", index === paletteIndex);
  });
}

function activatePaletteItem(item) {
  closePalette();
  if (item.activityId) {
    if (state.view !== "inbox") showView("inbox");
    openDetail(item.activityId);
  } else if (item.view) {
    showView(item.view);
  }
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
    id: "sources",
    name: "来源任务",
    desc: "进行中 / 等待处理 / 无法确认",
    interval: 0,
    render(body) {
      body.replaceChildren();
      if (state.sources === null) {
        body.append(el("div", "widget-sub", state.sourcesError || "尚未读取来源任务"));
        if (!state.sourcesError && state.authed && !state.sourcesPending) void refreshSources();
        return;
      }
      if (!state.sourcesGranted) {
        body.append(el("div", "widget-sub", "此设备未获来源任务授权；未授权不代表没有任务"));
        return;
      }
      if (state.sources.length === 0) {
        body.append(el("div", "widget-sub", "来源尚未上报，现在无法确认"));
        return;
      }
      const counts = sourceTaskCounts(state.sources);
      const grid = el("div", "widget-stats");
      grid.append(
        statBox(String(counts.running), "进行中"),
        statBox(String(counts.needs_attention), "等待处理"),
        statBox(String(counts.unconfirmed), "无法确认"),
      );
      body.append(grid);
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
      const identity = deviceRequestIdentity();
      let received = 0;
      let read = 0;
      let dismissed = 0;
      try {
        const data = await fetchJson("/v1/activities?scope=history", {}, deviceHeaders());
        if (!deviceRequestCurrent(identity) || !body.isConnected) return;
        const today = new Date().toDateString();
        for (const activity of data.activities) {
          if (new Date(activity.created_at).toDateString() === today) {
            received += 1;
            if (activity.status === "read") read += 1;
            if (activity.status === "dismissed") dismissed += 1;
          }
        }
      } catch {
        if (!deviceRequestCurrent(identity) || !body.isConnected) return;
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
  const grid = $("#desk-grid");
  if (grid) grid.replaceChildren();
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

/* ---------- 账号用量（只保存当前连接内的投影） ---------- */

function clearQuota(message) {
  state.quotaRequest += 1;
  state.quota = null;
  state.tokenFacts = [];
  state.quotaError = message;
  renderQuota();
}

function acceptQuota(quota) {
  if (!state.authed) return;
  if (state.quota && Date.parse(quota.generated_at) < Date.parse(state.quota.generated_at)) return;
  state.quota = quota;
  state.quotaError = "";
  renderQuota();
}

function formatUsageValue(metric, value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "用量未知";
  if (metric === "token_count") {
    if (value >= 10000) {
      const wan = value / 10000;
      const text = wan >= 100 ? String(Math.round(wan)) : wan.toFixed(1).replace(/\.0$/, "");
      return `${text} 万 token`;
    }
    return `${Math.round(value)} token`;
  }
  return `已用 ${value}%`;
}

function tokenWindowName(window) {
  if (window === "token:24h") return "24 小时";
  if (window === "token:7d") return "7 天";
  return window;
}

function usageProviderName(provider) {
  return ({
    dsh: "DeepSeek Harness",
    codebuddy: "CodeBuddy",
    workbuddy: "WorkBuddy",
    opencode: "OpenCode",
    qwen: "Qwen",
    qoder: "Qoder",
    glm: "GLM",
    zai: "GLM",
    kimi: "Kimi",
  })[String(provider || "").toLowerCase()] || provider;
}

function renderQuota() {
  const container = $("#usage-accounts");
  container.replaceChildren();
  $("#usage-refresh").disabled = !state.authed;
  const status = $("#usage-status");
  if (state.quotaError) {
    status.textContent = state.quotaError;
    return;
  }
  const quota = state.quota;
  if (!quota) {
    status.textContent = "尚未读取用量";
    return;
  }
  const sampler = quota.sampler;
  status.textContent = [
    sampler.configured ? `网关每 ${Math.round(sampler.interval_ms / 60_000)} 分钟采样` : "网关未配置用量采样",
    sampler.last_success_at ? `最近取得有效窗口：${fmtFull(sampler.last_success_at)}` : "尚无成功采样",
    sampler.last_error,
  ].filter(Boolean).join(" · ");
  if (quota.accounts.length === 0) {
    container.append(el("p", "section-note", "暂无用量数据；未知不代表零用量或可用余额。"));
  }
  for (const account of quota.accounts) {
    const card = el("article", "setcard quota-account");
    card.append(el("h3", "", account.label), el("p", "section-note", `${account.provider} · ${account.account}`));
    for (const window of account.windows) {
      const row = el("div", "quota-window");
      const name = window.title || ({ primary: "主要窗口", secondary: "第二窗口", tertiary: "第三窗口" }[window.key] ?? window.key);
      row.append(el("b", "", name));
      const known = typeof window.used_percent === "number" && Number.isFinite(window.used_percent);
      row.append(el("strong", "quota-value", known ? `已用 ${window.used_percent}%` : "用量未知"));
      if (window.stale || !sampler.configured) row.append(el("span", "badge", "历史采样 · 不代表当前可用额度"));
      const metadata = el("div", "section-note quota-metadata");
      for (const text of [
        window.window_minutes === null ? "窗口时长未知" : `${window.window_minutes} 分钟窗口`,
        `来源采样：${fmtFull(window.sampled_at)}`,
        `网关接收：${fmtFull(window.received_at)}`,
        window.resets_at ? `重置时间：${fmtFull(window.resets_at)}` : "重置时间未知",
        `可信度：${window.confidence ?? "未知"}`,
      ]) metadata.append(el("div", "", text));
      row.append(metadata);
      card.append(row);
    }
    container.append(card);
  }
  const subscriptionProviders = new Set(["antigravity", "kimi", "glm", "zai", "claude", "codex", "cursor", "grok", "devin"]);
  const tokens = (state.tokenFacts || []).filter((fact) => fact.metric === "token_count" && !subscriptionProviders.has(String(fact.provider || "").toLowerCase()));
  const groups = new Map();
  for (const fact of tokens) {
    const key = `${fact.provider}\0${fact.account}`;
    const list = groups.get(key) ?? [];
    list.push(fact);
    groups.set(key, list);
  }
  for (const facts of groups.values()) {
    const first = facts[0];
    const card = el("article", "setcard quota-account");
    const inner = first.account_label && first.account_label.toLowerCase() !== String(first.provider).toLowerCase()
      ? ` · ${first.account_label}` : "";
    card.append(el("h3", "", `${usageProviderName(first.provider)}${inner}`), el("p", "section-note", "本机会话 token · 滚动窗口，不是订阅百分比"));
    for (const fact of facts.sort((a, b) => String(a.window).localeCompare(String(b.window)))) {
      const row = el("div", "quota-window");
      row.append(el("b", "", tokenWindowName(fact.window)));
      row.append(el("strong", "quota-value", formatUsageValue(fact.metric, fact.value)));
      if (fact.stale) row.append(el("span", "badge", "历史采样 · 不代表当前可用额度"));
      const metadata = el("div", "section-note quota-metadata");
      for (const text of [
        fact.window_minutes == null ? "窗口时长未知" : `${fact.window_minutes} 分钟窗口`,
        `来源采样：${fmtFull(fact.observed_at)}`,
        "重置：滚动窗口，无固定重置时刻",
      ]) metadata.append(el("div", "", text));
      row.append(metadata);
      card.append(row);
    }
    container.append(card);
  }
}

async function refreshQuota() {
  if (!state.authed) {
    clearQuota("连接后才能读取用量");
    return;
  }
  const request = ++state.quotaRequest;
  try {
    const response = await fetch(client.url("/v1/quota"), { headers: deviceHeaders(), cache: "no-store" });
    if (request !== state.quotaRequest || !state.authed) return;
    if (!response.ok) {
      clearQuota(response.status === 403
        ? "此设备未获用量查看权限。由 owner 重新批准 quota:view 后可查看。"
        : "用量暂不可用，请检查连接或设备授权后重试。");
      return;
    }
    const data = await response.json();
    if (request === state.quotaRequest && state.authed) acceptQuota(data.quota);
    try {
      const usage = await fetch(client.url("/v2/usage"), { headers: deviceHeaders(), cache: "no-store" });
      if (request !== state.quotaRequest || !state.authed) return;
      if (usage.ok) {
        const body = await usage.json();
        state.tokenFacts = Array.isArray(body.facts) ? body.facts.filter((fact) => fact.metric === "token_count") : [];
        renderQuota();
      }
    } catch { /* 订阅窗已展示，本机 token 失败不覆盖 */ }
  } catch {
    if (request === state.quotaRequest) clearQuota("无法读取用量，请检查连接后重试。");
  }
}

const consumptionPanel = mountConsumption({
  visible: () => state.view === "consumption" && state.authed,
  allowed: () => state.authed && state.deviceScopes.includes("consumption:view"),
  headers: deviceHeaders, identity: deviceRequestIdentity, current: deviceRequestCurrent,
});

$("#usage-refresh").addEventListener("click", () => void refreshQuota());
setInterval(() => {
  if (state.view === "usage" && state.authed && !document.hidden) void refreshQuota();
}, 60_000);

/* ---------- 来源任务（只读观测投影，只保存当前连接内的数据） ---------- */

const SOURCE_STATUS_LABEL = {
  running: "进行中",
  needs_attention: "等待处理",
  idle: "空闲",
  completed: "已完成",
  failed: "失败",
  unknown: "未知",
};
const SOURCE_STATUS_BADGE = {
  running: "acc",
  needs_attention: "warn",
  idle: "",
  completed: "ok",
  failed: "bad",
  unknown: "",
};
const SOURCE_REASON_LABEL = {
  expired: "观测超过有效期未更新",
  unreachable: "来源不可达",
  auth_failed: "来源认证失败",
  not_configured: "来源未配置",
  partial: "来源部分失败",
  source_failure: "来源报告失败",
};

// 与语音助手查询口径一致：只有 availability=healthy 的观测才按 status 计数；
// 过期或失联的观测单列为“无法确认”，不计入进行中，也不推断为已停止。
function sourceTaskState(observation) {
  const status = SOURCE_STATUS_LABEL[observation.status] ? observation.status : "unknown";
  if (observation.availability !== "healthy") {
    return {
      key: "unconfirmed",
      label: "无法确认",
      badge: "warn",
      // 新鲜期与网关一致：等待处理 30 分钟，其余 5 分钟。
      note: `最后一次观测为“${SOURCE_STATUS_LABEL[status]}”，${observation.reason === "expired"
        ? `观测超过 ${status === "needs_attention" ? 30 : 5} 分钟未更新`
        : SOURCE_REASON_LABEL[observation.reason] ?? "来源状态不可用"}`,
    };
  }
  return {
    key: status,
    label: SOURCE_STATUS_LABEL[status],
    badge: SOURCE_STATUS_BADGE[status],
    note: status === "failed" && observation.reason ? SOURCE_REASON_LABEL[observation.reason] ?? "" : "",
  };
}

function sourceTaskCounts(observations) {
  const counts = { running: 0, needs_attention: 0, unconfirmed: 0, other: 0 };
  for (const observation of observations) {
    const key = sourceTaskState(observation).key;
    if (key in counts) counts[key] += 1;
    else counts.other += 1;
  }
  return counts;
}

// 统一排序：待处理 > 进行中 > 已完成 > 其他（含无法确认/空闲/失败/未知），同级按最后观测时间降序。
const SOURCE_ORDER = { needs_attention: 0, running: 1, completed: 2 };

function sourceTaskRank(observation) {
  return SOURCE_ORDER[sourceTaskState(observation).key] ?? 3;
}

function sortedSourceTasks(observations) {
  return [...observations].sort((a, b) => {
    const rank = sourceTaskRank(a) - sourceTaskRank(b);
    return rank !== 0 ? rank : b.source_observed_at.localeCompare(a.source_observed_at);
  });
}

function clearSources(message) {
  state.sourcesRequest += 1;
  state.sources = null;
  state.sourcesGranted = false;
  state.sourcesError = message;
  renderSources();
  deskRefreshDynamic();
}

function acceptSources(data) {
  if (!state.authed) return;
  state.sources = Array.isArray(data.observations) ? data.observations : [];
  state.sourcesGranted = data.granted === true;
  state.sourcesError = "";
  renderSources();
  deskRefreshDynamic();
}

function sourceTaskCard(observation) {
  const view = sourceTaskState(observation);
  const card = el("article", `setcard source-task source-task-${view.key}`);
  const head = el("div", "source-task-head");
  head.append(el("h3", "", observation.title));
  const badge = el("span", `badge ${view.badge}`.trim());
  badge.append(el("i"), document.createTextNode(view.label));
  head.append(badge);
  card.append(head);
  card.append(el("p", "section-note", `${observation.source_id} · ${observation.host_id}`));
  const metadata = el("div", "section-note source-task-metadata");
  for (const text of [
    view.note,
    `来源观测：${fmtFull(observation.source_observed_at)}`,
    `网关接收：${fmtFull(observation.received_at)}`,
  ]) if (text) metadata.append(el("div", "", text));
  card.append(metadata);
  return card;
}

function nestSourceTasks(observations) {
  const keys = new Map(observations.map((item) => [`${item.source_id}:${item.native_id}`, item]));
  const children = new Map();
  const nested = new Set();
  for (const item of observations) {
    const parentKey = item.parent_native_id ? `${item.source_id}:${item.parent_native_id}` : "";
    if (!parentKey || !keys.has(parentKey)) continue;
    nested.add(`${item.source_id}:${item.native_id}`);
    const list = children.get(parentKey) ?? [];
    list.push(item);
    children.set(parentKey, list);
  }
  const groups = observations.filter((item) => !nested.has(`${item.source_id}:${item.native_id}`)).map((parent) => {
    const kids = sortedSourceTasks(children.get(`${parent.source_id}:${parent.native_id}`) ?? []);
    const observed = [parent, ...kids].reduce((latest, item) => item.source_observed_at > latest ? item.source_observed_at : latest, parent.source_observed_at);
    const rank = Math.min(...[parent, ...kids].map((item) => sourceTaskRank(item)));
    return { parent: observed === parent.source_observed_at ? parent : { ...parent, source_observed_at: observed }, children: kids, rank };
  });
  return groups.sort((a, b) => a.rank - b.rank
    || b.parent.source_observed_at.localeCompare(a.parent.source_observed_at));
}

function sourceTaskGroup(parent, children) {
  if (children.length === 0) return sourceTaskCard(parent);
  const wrap = el("details", "source-task-group");
  const summary = el("summary", "source-task-summary");
  summary.append(sourceTaskCard(parent));
  const hint = el("p", "section-note source-task-child-hint", `${children.length} 个子会话`);
  summary.append(hint);
  wrap.append(summary);
  const nest = el("div", "source-task-children");
  for (const child of children) nest.append(sourceTaskCard(child));
  wrap.append(nest);
  return wrap;
}

function renderSources() {
  const container = $("#sources-list");
  const stats = $("#sources-stats");
  container.replaceChildren();
  stats.replaceChildren();
  stats.hidden = true;
  $("#sources-refresh").disabled = !state.authed;
  const status = $("#sources-status");
  if (state.sourcesError) {
    status.textContent = state.sourcesError;
    return;
  }
  if (state.sources === null) {
    status.textContent = "尚未读取来源任务";
    return;
  }
  if (!state.sourcesGranted) {
    status.textContent = "此设备未获来源任务授权。由 owner 用 octo devices query-grant 授权来源身份 key 后可查看；未授权不代表没有任务。";
    return;
  }
  if (state.sources.length === 0) {
    status.textContent = "已授权的来源尚未上报任何任务观测，现在无法确认是否有任务在运行。";
    return;
  }
  const counts = sourceTaskCounts(state.sources);
  status.textContent = `共 ${state.sources.length} 条来源任务观测 · 计数只依据来源状态，不受已读或关闭事项影响`;
  stats.hidden = false;
  stats.append(
    statBox(String(counts.running), "进行中"),
    statBox(String(counts.needs_attention), "等待处理"),
    statBox(String(counts.unconfirmed), "无法确认"),
  );
  for (const group of nestSourceTasks(state.sources)) container.append(sourceTaskGroup(group.parent, group.children));
}

async function refreshSources() {
  bindClient(); void tasks.load();
  if (!state.authed) {
    clearSources("连接后才能读取来源任务");
    return;
  }
  const request = ++state.sourcesRequest;
  state.sourcesPending = true;
  try {
    const response = await fetch(client.url("/v2/source-observations"), { headers: deviceHeaders(), cache: "no-store" });
    if (request !== state.sourcesRequest || !state.authed) return;
    if (!response.ok) {
      clearSources(response.status === 403
        ? "此设备缺少 activity:view 权限，无法读取来源任务。"
        : "来源任务暂不可用，请检查连接或设备授权后重试。");
      return;
    }
    const data = await response.json();
    if (request === state.sourcesRequest && state.authed) acceptSources(data);
  } catch {
    if (request === state.sourcesRequest) clearSources("无法读取来源任务，请检查连接后重试。");
  } finally {
    if (request === state.sourcesRequest) state.sourcesPending = false;
  }
}

$("#sources-refresh").addEventListener("click", () => void refreshSources());
setInterval(() => {
  if (state.view === "sources" && state.authed && !document.hidden) void refreshSources();
}, 60_000);

/* ---------- 历史 ---------- */

async function renderHistory() {
  const container = $("#history-list");
  container.replaceChildren(el("p", "section-note", "加载中…"));
  const identity = deviceRequestIdentity();
  const request = state.historyRequest = (state.historyRequest || 0) + 1;
  const current = () => deviceRequestCurrent(identity) && request === state.historyRequest;
  if (!state.authed) { container.replaceChildren(); return; }
  let activities;
  try {
    const data = await fetchJson("/v1/activities?scope=history", {}, deviceHeaders());
    if (!current()) return;
    // 历史只呈现当前设备授权范围内的已读 / 已关闭事项。
    activities = data.activities.filter((activity) => activity.status !== "unread");
  } catch (error) {
    if (!current()) return;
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
  const epoch = state.owner.identityEpoch;
  const token = state.owner.token;
  const container = $("#replies-list");
  container.replaceChildren(el("p", "section-note", "加载中…"));
  try {
    const data = await ownerFetchJson("/v1/test-inbox");
    if (!ownerIdentityCurrent(epoch, token)) return;
    state.owner.replies = data.replies;
  } catch (error) {
    if (!ownerIdentityCurrent(epoch, token)) return;
    container.replaceChildren(
      el("p", "section-note", `加载失败：${error instanceof Error ? error.message : "未知"}`),
    );
    return;
  }
  if (!ownerIdentityCurrent(epoch, token)) return;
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
  const epoch = state.owner.identityEpoch;
  const token = state.owner.token;
  const devicesContainer = $("#devices-list");
  const pairingsContainer = $("#pairings-list");
  devicesContainer.replaceChildren(el("p", "section-note", "加载中…"));
  pairingsContainer.replaceChildren();
  try {
    const [devicesData, pairingsData] = await Promise.all([
      ownerFetchJson("/v2/owner/management"),
      ownerFetchJson("/v1/pairings"),
    ]);
    if (!ownerIdentityCurrent(epoch, token)) return;
    state.owner.devices = devicesData.devices;
    state.owner.management = devicesData;
    state.owner.pairings = pairingsData.pairings;
  } catch (error) {
    if (!ownerIdentityCurrent(epoch, token)) return;
    devicesContainer.replaceChildren(
      el("p", "section-note", `加载失败：${error instanceof Error ? error.message : "未知"}`),
    );
    return;
  }
  if (!ownerIdentityCurrent(epoch, token)) return;
  devicesContainer.replaceChildren();
  if (state.owner.devices.length === 0) {
    devicesContainer.append(el("p", "section-note", "尚无已配对设备。"));
  }
  for (const device of state.owner.devices) {
    devicesContainer.append(deviceCard(device));
  }
  renderManagedSources(state.owner.management);
  void renderFeishuManagement(epoch, token);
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
    const quotaAccess = quotaPermissionChoice();
    const approve = el("button", "btn small primary", "批准");
    approve.type = "button";
    approve.addEventListener("click", () => {
      void approvePairingCode(pairing.code, approve, target.value, quotaAccess.input.checked);
    });
    meta.append(el("time", "", fmtRelative(pairing.requested_at)), target, quotaAccess.label, approve);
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
  const status = device.revoked_at ? "已撤销" : !device.enabled ? "已暂停" : !device.active ? "授权受父设备限制" : "已启用";
  card.append(el("p", "section-note", `${status} · ${device.connected ? "实时连接中" : "无实时连接（不代表设备离线）"}`));
  if (!device.revoked_at) {
    const actions = el("div", "overlay-actions");
    const toggle = el("button", "btn small", device.enabled ? "暂停接入" : "恢复接入");
    toggle.type = "button";
    toggle.addEventListener("click", () => {
      if (!device.enabled || confirm(`暂停「${device.label}」及依赖它授权的子设备？保留凭据，恢复后可重新连接。`)) {
        void saveDeviceManagement(device, { enabled: !device.enabled });
      }
    });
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
    actions.append(toggle, rotate, revoke);
    card.append(actions);
    card.append(devicePermissionEditor(device));
  }
  return card;
}

async function saveDeviceManagement(device, change) {
  try {
    await ownerFetchJson(`/v2/owner/management/device/${encodeURIComponent(device.id)}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...change, binding_id: device.authorization.binding_id, generation: device.authorization.generation }),
    });
    toast("已保存，设备将按新授权重新同步", "ok");
    await renderDevices();
  } catch (error) { toast(`保存失败：${error.message}`, "bad"); }
}

function managementCheckbox(parent, labelText, checked) {
  const label = el("label", "management-choice");
  const input = el("input"); input.type = "checkbox"; input.checked = checked;
  label.append(input, document.createTextNode(labelText)); parent.append(label);
  return input;
}

function devicePermissionEditor(device) {
  const details = el("details", "management-permissions");
  details.append(el("summary", "", "配置权限"));
  const form = el("form", "management-form");
  const scopeNames = { "consumption:glance": "公开屏消耗概览（7日token与参考美元，无账号/会话）", "activity:view": "查看事项", "activity:read": "标记已读 / 关闭", "reply:create": "文本回发", "quota:view": "查看账号用量", "consumption:view": "查看 AI token 与参考成本（最近90日）", "event:create": "投递事件" };
  const allowed = device.role === "surface" ? ["activity:view", "activity:read", "reply:create", "quota:view"] : device.role === "observer" ? ["activity:view"] : ["event:create"];
  if (device.role === "surface" && device.target === "web-surface" && device.auth_class === "strong" && device.occasion === "work" && device.presentation_cap === "full" &&
      !["wearable", "ambient", "iot"].includes(device.form_factor) && !device.authorization.parent_id && device.capabilities?.includes("consumption_v1")) allowed.push("consumption:view");
  if (device.role === "surface" && device.target === "web-surface" && device.presentation_cap !== "silent" && !device.authorization.parent_id) allowed.push("consumption:glance");
  const scopes = new Map(allowed.map((scope) => [scope, managementCheckbox(form, scopeNames[scope], device.scopes.includes(scope))]));
  const preset = el("button", "btn small", "使用只读权限模板"); preset.type = "button";
  preset.addEventListener("click", () => { for (const [scope, input] of scopes) input.checked = scope === "activity:view"; });
  form.append(preset);
  const auth = device.authorization;
  form.append(el("p", "section-note", auth.mode === "legacy" ? "当前沿用配对后的默认可见范围。勾选自定义后，仅允许选中的内容；不选则不会改变当前范围。" : "当前使用明确授权。未选中的来源不可查询；用量还需上方查看账号用量权限。"));
  const customize = managementCheckbox(form, "自定义可见范围", auth.mode === "explicit");
  const grants = el("fieldset", "management-grants");
  grants.append(el("legend", "", "允许查看的内容"));
  const catalog = state.owner.management;
  const sourceIds = new Map(auth.grant.source_ids.map((id) => [id, `事项来源：${id}`]));
  sourceIds.set("webhook", "事项来源：webhook");
  for (const source of catalog.sources) sourceIds.set(source.identity.source_id, `事项来源：${source.identity.source_id}`);
  const keys = new Map(auth.grant.source_keys.map((key) => [key, `已有授权 key：${key}`]));
  for (const source of catalog.sources) keys.set(source.key, `任务：${source.identity.source_id} / ${source.identity.host_id} / ${source.identity.instance_id}`);
  for (const usage of catalog.usage_keys) keys.set(usage.key, `用量：${usage.label}`);
  for (const source of catalog.consumption_keys ?? []) keys.set(source.key, `AI 消耗（最近90日）：${source.label}`);
  const sourceChoices = [...sourceIds].map(([id, label]) => [id, managementCheckbox(grants, label, auth.grant.source_ids.includes(id))]);
  const keyChoices = [...keys].map(([key, label]) => [key, managementCheckbox(grants, label, auth.grant.source_keys.includes(key))]);
  const activityChoices = auth.grant.activity_ids.map((id) => [id, managementCheckbox(grants, `单项授权：${id}`, true)]);
  const history = managementCheckbox(grants, "包括所选事项来源的历史记录", auth.grant.include_history);
  grants.disabled = !customize.checked;
  customize.addEventListener("change", () => { grants.disabled = !customize.checked; });
  if (auth.mode === "explicit") customize.disabled = true;
  if (auth.parent_id) form.append(el("p", "section-note", `同时受父设备 ${auth.parent_id} 的授权限制。`));
  form.append(grants);
  const save = el("button", "btn small primary", "保存权限"); save.type = "submit"; form.append(save);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!confirm(`保存「${device.label}」的权限？旧会话将立即重新同步。`)) return;
    const selected = (choices) => choices.filter(([, input]) => input.checked).map(([key]) => key);
    save.disabled = true;
    await saveDeviceManagement(device, {
      scopes: selected([...scopes]),
      ...(customize.checked ? { grant: { source_ids: selected(sourceChoices), source_keys: selected(keyChoices), activity_ids: selected(activityChoices), include_history: history.checked } } : {}),
    });
    save.disabled = false;
  });
  details.append(form); return details;
}

function renderManagedSources(catalog) {
  const sources = $("#managed-sources"); sources.replaceChildren();
  if (!catalog.sources.length) sources.append(el("p", "section-note", "尚无来源观测；配置中的 AI 不等于已经接入。"));
  for (const source of catalog.sources) {
    const { source_id, host_id, instance_id } = source.identity;
    const card = el("div", "setcard");
    card.append(el("h4", "", source_id), el("p", "section-note", `${host_id} / ${instance_id}`));
    const stale = Date.now() - Date.parse(source.updated_at) > 5 * 60_000;
    card.append(el("p", "section-note", `${source.enabled ? "允许接入" : "已暂停接入"} · 最近健康报告：${source.status}${stale ? "（已过期，当前无法确认）" : ""} · ${fmtFull(source.updated_at)}`));
    const toggle = el("button", "btn small", source.enabled ? "暂停该来源" : "恢复该来源"); toggle.type = "button";
    toggle.addEventListener("click", async () => {
      if (!confirm(`${source.enabled ? "暂停" : "恢复"} ${source_id} 的全部实例接入？不会停止外部 AI 或修改历史。`)) return;
      try {
        await ownerFetchJson(`/v2/owner/management/source/${encodeURIComponent(source_id)}`, {
          method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !source.enabled }),
        });
        await renderDevices();
      } catch (error) { toast(`保存失败：${error.message}`, "bad"); }
    });
    card.append(toggle); sources.append(card);
  }
  const providers = $("#managed-providers"); providers.replaceChildren();
  for (const provider of catalog.providers) {
    const row = el("div", "row");
    row.append(el("b", "", provider.id), el("span", "section-note", `${provider.kind} · ${provider.allowlisted ? "配置允许" : "配置未授权"} · ${provider.integration_mode}`));
    providers.append(row);
  }
}

async function rotateDevice(device, card) {
  if (!confirm(`确定轮换「${device.label}」的 token？旧 token 立即失效。`)) return;
  try {
    const data = await ownerFetchJson(`/v1/devices/${device.id}/rotate`, { method: "POST" });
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
    await ownerFetchJson(`/v1/devices/${device.id}/revoke`, { method: "POST" });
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

function quotaPermissionChoice() {
  const label = el("label", "quota-permission");
  const input = el("input");
  input.type = "checkbox";
  label.append(input, document.createTextNode("允许查看账号用量"));
  return { label, input };
}

async function approvePairingCode(code, button, target = "web-surface", quotaAccess = false) {
  button.disabled = true;
  try {
    await fetchJson(
      `/v1/pairings/${code}/approve`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "surface",
          scopes: ["activity:view", "activity:read", "reply:create", ...(quotaAccess ? ["quota:view"] : [])],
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
      const quotaAccess = quotaPermissionChoice();
      const approve = el("button", "btn small primary", "批准");
      approve.type = "button";
      approve.addEventListener("click", () => {
        void approvePairingCode(pairing.code, approve, target.value, quotaAccess.input.checked);
      });
      row.append(text, target, quotaAccess.label, approve);
      box.append(row);
    }
  } else {
    box.hidden = true;
    box.replaceChildren();
  }
}

async function refreshContext() {
  if (!state.owner.unlocked) return;
  const epoch = state.owner.identityEpoch;
  const token = state.owner.token;
  try {
    const data = await ownerFetchJson("/v1/context");
    if (!ownerIdentityCurrent(epoch, token)) return;
    state.owner.context = data.context;
  } catch {
    if (!ownerIdentityCurrent(epoch, token)) return;
    state.owner.context = "";
  }
  if (!ownerIdentityCurrent(epoch, token)) return;
  updateContextUI();
}

function updateContextUI() {
  document.querySelectorAll("#context-seg button").forEach((button) => {
    const on =
      state.owner.unlocked &&
      Boolean(state.owner.context) &&
      button.dataset.context === state.owner.context;
    button.classList.toggle("on", on);
  });
  const chip = $("#context-chip");
  if (!chip) return;
  chip.replaceChildren();
  delete chip.dataset.context;
  if (state.owner.unlocked && state.owner.context) {
    chip.hidden = false;
    chip.dataset.context = state.owner.context;
    chip.append(document.createTextNode("context "), el("b", "", state.owner.context));
  } else {
    chip.hidden = true;
    chip.textContent = "";
  }
}

async function setContext(context) {
  const epoch = state.owner.identityEpoch;
  const token = state.owner.token;
  try {
    await ownerFetchJson("/v1/context", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ context }),
    });
    if (!ownerIdentityCurrent(epoch, token)) return;
    state.owner.context = context;
    updateContextUI();
    toast(`context 已切换为 ${context}`, "ok");
  } catch (error) {
    if (!ownerIdentityCurrent(epoch, token)) return;
    toast(`切换失败：${error instanceof Error ? error.message : "未知"}`, "bad");
  }
}

function updateOwnerUI() {
  $("#owner-panel").hidden = !state.owner.unlocked;
  $("#owner-lock-row").hidden = !ownerMode || state.owner.unlocked;
  applyPageNav();
  updateContextUI();
  if (state.view === "pairing") renderPendingApprovals();
  updateDesktopOnboarding();
}

function updateDesktopOnboarding() {
  const card = $("#desktop-onboarding");
  card.hidden = !desktopMode || !state.owner.unlocked || state.authed;
  const ready = /^[0-9]{6}$/u.test($("#pairing-code").textContent ?? "");
  $("#desktop-connect").disabled = !ready;
  $("#desktop-connect-status").textContent = ready ? "点击后授予本面板事项查看、已读与测试回发权限。不会授予 Agent 控制或工具审批。" : "正在准备本机连接…";
}

function clearOwnerPrivilegedState() {
  invalidateAvatarStudio();
  state.owner.identityEpoch += 1;
  if (state.owner.abort) {
    state.owner.abort.abort();
    state.owner.abort = null;
  }
  state.owner.activities = new Map();
  state.owner.actionSeqById = new Map();
  state.owner.appliedSeqById = new Map();
  state.owner.nextCursor = null;
  state.owner.listError = "";
  state.owner.replies = [];
  state.owner.devices = [];
  state.owner.pairings = [];
  state.owner.context = "";
}

async function loadOwnerActivities({ reset = true } = {}) {
  if (!state.owner.unlocked) return;
  const seq = ++state.owner.writeSeq;
  state.owner.listGen = seq;
  const epoch = state.owner.identityEpoch;
  const token = state.owner.token;
  if (state.owner.abort) state.owner.abort.abort();
  const abort = new AbortController();
  state.owner.abort = abort;
  const params = new URLSearchParams({ status: "all", limit: "50" });
  if (!reset && state.owner.nextCursor) params.set("cursor", state.owner.nextCursor);
  try {
    const data = await ownerFetchJson(`/v1/owner/activities?${params.toString()}`, {
      signal: abort.signal,
    });
    if (!ownerListCurrent(seq, epoch, token)) return;
    const incoming = Array.isArray(data.activities) ? data.activities : [];
    const existing = state.owner.activities;
    const next = new Map();
    if (!reset) {
      for (const [id, activity] of existing) next.set(id, activity);
    } else {
      for (const [id, activity] of existing) {
        if ((state.owner.appliedSeqById.get(id) ?? 0) > seq) next.set(id, activity);
      }
    }
    for (const activity of incoming) {
      if (activity && typeof activity.id === "string") {
        if ((state.owner.appliedSeqById.get(activity.id) ?? 0) > seq) continue;
        next.set(activity.id, activity);
        state.owner.appliedSeqById.set(activity.id, seq);
      }
    }
    state.owner.activities = next;
    state.owner.nextCursor = typeof data.next_cursor === "string" ? data.next_cursor : null;
    state.owner.listError = "";
  } catch (error) {
    if (abort.signal.aborted || !ownerListCurrent(seq, epoch, token)) return;
    state.owner.listError = `加载失败：${error instanceof Error ? error.message : "未知"}`;
  }
  if (!ownerListCurrent(seq, epoch, token)) return;
  renderInbox();
}

async function setInboxScope(scope) {
  rememberInboxDrafts();
  if (scope === "owner") {
    if (!state.owner.unlocked) {
      toast("全部事项需要先解锁 owner", "bad");
      showView("settings");
      return;
    }
    state.inboxScope = "owner";
    renderInbox();
    await loadOwnerActivities({ reset: true });
    return;
  }
  state.inboxScope = "device";
  renderInbox();
}

async function unlockOwner(token) {
  if (!ownerMode) return;
  rememberInboxDrafts();
  inboxDraftsByScope.owner = new Map();
  clearOwnerPrivilegedState();
  closeDetail();
  stopDesk();
  clearOwnerDom();
  state.owner.token = token;
  const epoch = state.owner.identityEpoch;
  try {
    await ownerFetchJson("/v1/context");
  } catch (error) {
    if (epoch === state.owner.identityEpoch) {
      state.owner.token = "";
      state.owner.unlocked = false;
    }
    toast(`解锁失败：${error instanceof Error ? error.message : "未知"}`, "bad");
    if (state.view === "desk") startDesk();
    return;
  }
  if (epoch !== state.owner.identityEpoch || state.owner.token !== token) return;
  state.owner.unlocked = true;
  sessionStorage.setItem(ownerSessionKey, token);
  updateOwnerUI();
  await refreshContext();
  if (epoch !== state.owner.identityEpoch) return;
  if (state.view === "desk") startDesk();
  toast("管理面已解锁（仅本会话）", "ok");
  void refreshOwnerDevices().catch(() => undefined);
}

function lockOwner() {
  rememberInboxDrafts();
  inboxDraftsByScope.owner = new Map();
  clearOwnerPrivilegedState();
  state.owner.unlocked = false;
  state.owner.token = "";
  if (ownerMode) sessionStorage.removeItem(ownerSessionKey);
  if (state.inboxScope === "owner") state.inboxScope = "device";
  closeDetail();
  stopDesk();
  clearOwnerDom();
  updateOwnerUI();
  renderInbox();
  if (state.view === "desk") startDesk();
  else if (state.view === "replies" || state.view === "devices") showView("inbox");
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
  renderPageToggles();
  updateOwnerUI();
  mountPresentation();
}

// 设置「页面」卡：开关显隐 + 上移/下移排序，与导航和路由共用同一注册表。
function renderPageToggles() {
  const container = $("#page-toggles");
  if (container === null) return;
  const order = effectivePages();
  const hidden = hiddenPageIds();
  const wrap = el("div", "widget-toggles");
  order.forEach((id, index) => {
    const def = PAGE_DEFS.find((item) => item.id === id);
    if (def === undefined) return;
    const row = el("div", "widget-toggle-row");
    const up = el("button", "btn small", "↑");
    up.type = "button";
    up.disabled = index === 0;
    up.setAttribute("aria-label", `上移${def.title}`);
    up.addEventListener("click", () => {
      movePage(id, -1);
      renderPageToggles();
    });
    const down = el("button", "btn small", "↓");
    down.type = "button";
    down.disabled = index === order.length - 1;
    down.setAttribute("aria-label", `下移${def.title}`);
    down.addEventListener("click", () => {
      movePage(id, 1);
      renderPageToggles();
    });
    const label = el("span", "", `${index + 1}. ${def.title}`);
    label.className = hidden.has(id) ? "page-off" : "";
    row.append(label);
    if (def.canHide) {
      const toggle = el("button", "switch");
      toggle.type = "button";
      const on = !hidden.has(id);
      toggle.setAttribute("aria-pressed", String(on));
      toggle.setAttribute("aria-checked", String(on));
      toggle.setAttribute("aria-label", `显示${def.title}`);
      toggle.addEventListener("click", () => {
        setPageHidden(id, on);
        renderPageToggles();
      });
      row.append(toggle);
    } else {
      row.append(el("span", "sub", "常驻"));
    }
    row.append(up, down);
    wrap.append(row);
  });
  container.replaceChildren(wrap);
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
  if (desktopMode) {
    window.webkit.messageHandlers.anyviaReset.postMessage({ action: "reset" });
    return;
  }
  state.stopped = true;
  disarmSpeech();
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
  $("#desktop-connect").addEventListener("click", () => {
    if (!desktopMode || !state.owner.unlocked || state.authed) return;
    const code = $("#pairing-code").textContent ?? "";
    if (/^[0-9]{6}$/u.test(code)) void approvePairingCode(code, $("#desktop-connect"), "web-surface", false);
  });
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
  document.querySelectorAll("#fontstep-seg button").forEach((button) => {
    button.addEventListener("click", () => applyFontStep(button.dataset.fontstep));
  });

  $("#composer-form").addEventListener("submit", (event) => {
    event.preventDefault();
    submitReply({
      input: $("#composer-input"),
      button: $("#composer-form button[type=submit]"),
    });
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
  document.querySelectorAll("#inbox-scope-seg button").forEach((button) => {
    button.addEventListener("click", () => {
      void setInboxScope(button.dataset.inboxScope);
    });
  });
  $("#owner-more").addEventListener("click", () => {
    void loadOwnerActivities({ reset: false });
  });
  document.querySelectorAll("#context-seg button").forEach((button) => {
    button.addEventListener("click", () => void setContext(button.dataset.context));
  });

  $("#replies-refresh").addEventListener("click", () => void renderReplies());
  $("#devices-refresh").addEventListener("click", () => void renderDevices());

  $("#detail-close").addEventListener("click", closeDetail);
  bindPresentationSpeak($("#detail-speak"));
  $("#detail").addEventListener("click", (event) => {
    if (event.target === $("#detail")) closeDetail();
  });

  $("#palette-input").addEventListener("input", (event) => {
    renderPalette(event.currentTarget.value);
  });
  $("#palette-input").addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      movePalette(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      movePalette(-1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = paletteItems[paletteIndex];
      if (item) activatePaletteItem(item);
    }
  });
  $("#palette").addEventListener("click", (event) => {
    if (event.target === $("#palette")) closePalette();
  });
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (paletteOpen()) closePalette();
      else openPalette();
      return;
    }
    if (event.key === "Escape") {
      if (paletteOpen()) closePalette();
      else if (detailOpenId) closeDetail();
    }
  });
  $("#detail-read").addEventListener("click", () => {
    if (!detailOpenId) return;
    void submitActivityAction(detailOpenId, "read");
  });
  $("#detail-dismiss").addEventListener("click", () => {
    if (!detailOpenId) return;
    void submitActivityAction(detailOpenId, "dismiss");
  });
  $("#detail-copy-id").addEventListener("click", (event) => {
    const activity = state.inboxScope === "owner" && state.owner.unlocked
      ? state.owner.activities.get(detailOpenId)
      : state.activities.get(detailOpenId);
    if (activity) void copyText(activity.correlation_id, event.currentTarget);
  });
  $("#detail-reply-form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!detailOpenId) return;
    submitReply({
      input: $("#detail-reply-input"),
      button: $("#detail-reply-form button[type=submit]"),
      activityId: detailOpenId,
    });
  });
  $("#detail-why-btn").addEventListener("click", async () => {
    const box = $("#detail-why-box");
    if (!detailOpenId) return;
    const epoch = state.owner.identityEpoch;
    const token = state.owner.token;
    const openId = detailOpenId;
    try {
      const why = await ownerFetchJson(`/v1/activities/${openId}/why`);
      if (!ownerIdentityCurrent(epoch, token) || detailOpenId !== openId) return;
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
      if (!ownerIdentityCurrent(epoch, token) || detailOpenId !== openId) return;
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
  applyFontStep(localStorage.getItem(prefKeys.fontStep) ?? "0");
  applyPageNav();

  const sessionToken = ownerMode ? sessionStorage.getItem(ownerSessionKey) : null;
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
  syncComposerAccess();
  routeFromHash();
  void refreshContext();
  connect();
  registerServiceWorker();
}

function registerServiceWorker() {
  if (desktopMode) return;
  if (!("serviceWorker" in navigator)) return;
  if (location.protocol !== "http:" && location.protocol !== "https:") return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // SW 注册失败不影响主功能；离屏通知也不依赖它
    });
  });
}

boot();


async function renderFeishuManagement(epoch, token) {
  const container = $("#feishu-management");
  try {
    const channel = await ownerFetchJson("/v2/owner/feishu");
    if (!ownerIdentityCurrent(epoch, token)) return;
    container.replaceChildren();
    if (!channel.configured) {
      container.append(el("p", "section-note", `${channel.failure ? "飞书配置无效，渠道保持关闭。" : "飞书尚未配置。"}请按飞书运行手册在本机配置应用、租户及已授权测试私聊；不要在聊天中发送密钥。`));
      return;
    }
    container.append(el("p", "section-note", `应用 ${channel.app_id} · 租户 ${channel.tenant} · ${channel.connection}${channel.failure ? ` · ${channel.failure}` : ""}`));
    container.append(el("p", "section-note", "真实渠道与原生控制验收分开。未完成原生策略与真实写入验收时，提问能力保持关闭。"));
    const mutate = async (body) => {
      if (!ownerIdentityCurrent(epoch, token)) return;
      await ownerFetchJson("/v2/owner/feishu", { method: "POST", body: JSON.stringify(body) });
      if (ownerIdentityCurrent(epoch, token)) await renderDevices();
    };
    const toggle = el("button", "btn small", channel.enabled ? "停用飞书" : "启用已配置的测试私聊");
    toggle.type = "button";
    toggle.addEventListener("click", () => { void mutate({ action: "enable", enabled: !channel.enabled }).catch((error) => toast(error.message)); });
    container.append(toggle);
    for (const binding of channel.bindings) {
      const card = el("div", "setcard");
      card.append(el("p", "", `操作者 ${binding.actor} · 私聊 ${binding.chat}`));
      card.append(el("p", "section-note", `状态 ${binding.state} · 提醒 ${binding.subscribed ? "已订阅" : "未订阅"} · 安装 ${binding.device}`));
      if (binding.state === "active") {
        const revoke = el("button", "btn small danger", "撤销此绑定"); revoke.type = "button";
        revoke.addEventListener("click", () => { void mutate({action:"revoke",binding:binding.id}).catch((error) => toast(error.message)); });
        card.append(revoke);
      } else {
        const pairing = channel.pending_pairings.find((item) => item.binding === binding.id);
        if (pairing) {
          const form = el("form", "management-form");
          form.append(el("p", "section-note", `配对码 ${pairing.code}。核对上述操作者与私聊后，选择允许查看的内容。默认无权限，不授予项目控制权。`));
          const sourceChoices = [["webhook", managementCheckbox(form, "事项：webhook", false)]];
          const keyChoices = [];
          for (const source of state.owner.management.sources) keyChoices.push([source.key, managementCheckbox(form, `任务：${source.identity.source_id} / ${source.identity.host_id}`, false)]);
          for (const usage of state.owner.management.usage_keys) keyChoices.push([usage.key, managementCheckbox(form, `用量：${usage.label}`, false)]);
          const history = managementCheckbox(form, "包括所选事项来源的历史记录", false);
          const approve = el("button", "btn small", "核对并批准查询绑定"); approve.type = "submit"; form.append(approve);
          form.addEventListener("submit", (event) => {
            event.preventDefault();
            void mutate({action:"approve",binding:binding.id,code:pairing.code,grant:{ source_ids:sourceChoices.filter(([,input]) => input.checked).map(([id]) => id), activity_ids:[], source_keys:keyChoices.filter(([,input]) => input.checked).map(([id]) => id), include_history:history.checked }}).catch((error) => toast(error.message));
          }); card.append(form);
        }
      }
      container.append(card);
    }
    if (!channel.enabled) {
      for (const row of channel.recovery.outbox) {
        const button = el("button", "btn small", `放弃投递 ${row.id}（${row.state}）`);
        button.addEventListener("click", () => { if (confirm("已核对目标私聊？放弃仅清除待核对投递，不撤回已送达消息，也不重新执行任务。")) void mutate({action:"abandon_outbox",id:row.id}).catch((error)=>toast(error.message)); });
        container.append(button);
      }
      for (const row of channel.recovery.inbox) {
        const button = el("button", "btn small", `丢弃待处理消息 ${row.message}`);
        button.addEventListener("click", () => { if (confirm("已核对 Agent 队列？丢弃只终止渠道重试，不能撤销可能已经受理的任务。")) void mutate({action:"discard_inbox",id:row.id}).catch((error)=>toast(error.message)); });
        container.append(button);
      }
      if (channel.faults.length) {
        const button = el("button", "btn small danger", "确认提醒历史缺口并重置订阅");
        button.addEventListener("click", () => { if (confirm("已通过任务、未读事项与 Agent 队列核对当前状态？此操作丢弃提醒积压，要求用户重新订阅，不补发历史提醒。")) void mutate({action:"acknowledge_gap"}).catch((error)=>toast(error.message)); });
        container.append(button);
      }
    }
    container.append(el("p", "section-note", `投递状态：${channel.outbox.map((item) => `${item.state} ${item.count}`).join(" · ") || "暂无投递"}。unknown 不会自动重发。`));
  } catch (error) {
    if (ownerIdentityCurrent(epoch, token)) container.replaceChildren(el("p", "section-note", `飞书诊断失败：${error.message}`));
  }
}
