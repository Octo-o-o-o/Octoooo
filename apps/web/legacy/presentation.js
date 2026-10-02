import { gatewayUrl } from "./gateway-url.js";
import { storageKeys } from "./device-id.js";

const $ = (selector) => document.querySelector(selector);
const STATES = ["idle", "breathe", "blink", "mouth_closed", "mouth_half", "mouth_open"];
const STATE_LABELS = {
  idle: "静止",
  breathe: "呼吸",
  blink: "闭眼",
  mouth_closed: "闭嘴",
  mouth_half: "半张",
  mouth_open: "张嘴",
};

function headers(owner = false) {
  if (owner && location.pathname !== "/owner") throw new Error("请在独立 Owner 入口管理");
  const token = owner ? sessionStorage.getItem("octoooo.ownerToken") : localStorage.getItem(storageKeys.token);
  const deviceId = localStorage.getItem(storageKeys.deviceId);
  return {
    Authorization: `Bearer ${token ?? ""}`,
    ...(owner ? {} : { "x-octo-device-id": deviceId ?? "" }),
  };
}

async function request(path, options = {}) {
  const response = await fetch(gatewayUrl(path), { credentials: "omit", redirect: "error", cache: "no-store", signal: window.AbortSignal.timeout(8000), ...options });
  const type = response.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? response.statusText);
    return body;
  }
  if (!response.ok) throw new Error(response.statusText);
  return response;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function storeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const file of files) {
    const name = new TextEncoder().encode(file.name);
    const checksum = crc32(file.data);
    const local = new Uint8Array(30 + name.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint32(14, checksum, true);
    view.setUint32(18, file.data.length, true);
    view.setUint32(22, file.data.length, true);
    view.setUint16(26, name.length, true);
    local.set(name, 30);
    locals.push(local, file.data);
    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, file.data.length, true);
    centralView.setUint32(24, file.data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);
    offset += local.length + file.data.length;
  }
  const central = concat(centrals);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, central.length, true);
  endView.setUint32(16, offset, true);
  return concat([...locals, central, end]);
}

export function readStoredZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = [];
  let cursor = 0;
  while (cursor + 30 <= bytes.length && view.getUint32(cursor, true) === 0x04034b50) {
    const method = view.getUint16(cursor + 8, true);
    const size = view.getUint32(cursor + 22, true);
    const nameLen = view.getUint16(cursor + 26, true);
    const extra = view.getUint16(cursor + 28, true);
    const start = cursor + 30 + nameLen + extra;
    if (method !== 0 || start + size > bytes.length) throw new Error("只恢复未压缩的导出包");
    const name = new TextDecoder().decode(bytes.subarray(cursor + 30, cursor + 30 + nameLen));
    files.push({ name, data: bytes.subarray(start, start + size) });
    cursor = start + size;
  }
  return files;
}

function concat(parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

const studio = {
  images: {},
  tier: "phone",
  anchors: { eyes: [0.5, 0.4], mouth: [0.5, 0.72] },
  pan: { x: 0, y: 0 },
  drag: null,
  state: "idle",
  reduced: false,
  cropLocked: false,
};

let studioEpoch = 0;
let studioUpload = null;
export function invalidateAvatarStudio() {
  studioEpoch++;
  studioUpload?.abort();
  studioUpload = null;
  studio.packId = null;
}

const runtime = {
  images: {},
  manifest: null,
  state: "idle",
  bound: null,
};

function drawStudio(showAnchors = true) {
  const canvas = $("#avatar-canvas");
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const context = canvas.getContext("2d");
  if (context === null) return;
  const edge = studio.tier === "linuxfb" ? 512 : studio.tier === "mcu" ? 256 : studio.tier === "rich" ? 512 : 512;
  canvas.width = edge;
  canvas.height = edge;
  canvas.dataset.panX = String(studio.pan.x);
  canvas.dataset.panY = String(studio.pan.y);
  context.clearRect(0, 0, edge, edge);
  const source = studio.images[studio.state] ?? studio.images.idle;
  if (source instanceof HTMLImageElement) {
    const scale = Math.max(edge / source.width, edge / source.height);
    const width = source.width * scale;
    const height = source.height * scale;
    context.drawImage(source, (edge - width) / 2 + studio.pan.x, (edge - height) / 2 + studio.pan.y, width, height);
    if (showAnchors) {
    context.fillStyle = "#6ea8fe";
    context.fillRect(studio.anchors.eyes[0] * edge - 3, studio.anchors.eyes[1] * edge - 3, 6, 6);
    context.fillStyle = "#d9a13f";
    context.fillRect(studio.anchors.mouth[0] * edge - 4, studio.anchors.mouth[1] * edge - 2, 8, 4);
    }
  } else {
    context.fillStyle = "#1c2430";
    context.fillRect(0, 0, edge, edge);
  }
  if (!studio.images[studio.state] && studio.state.startsWith("mouth")) {
    context.strokeStyle = "#d9a13f";
    context.strokeRect(8, 8, edge - 16, edge - 16);
  }
  if (studio.state === "breathe" && !studio.reduced) canvas.dataset.breathe = "1";
  else delete canvas.dataset.breathe;
  canvas.dataset.pose = studio.state;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("图片无法读取")); };
    image.src = url;
  });
}

async function canvasPng(name) {
  const canvas = $("#avatar-canvas");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("没有画布");
  const previous = studio.state;
  studio.state = name === "poster.png" ? "idle" : name.replace(".png", "");
  drawStudio(false);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  studio.state = previous;
  drawStudio();
  if (!(blob instanceof Blob)) throw new Error("无法导出图片");
  return new Uint8Array(await blob.arrayBuffer());
}

async function buildPack() {
  if (!studio.images.idle) throw new Error("先选择一张图片");
  const id = crypto.randomUUID().replaceAll("-", "").slice(0, 32);
  const files = [{ name: "poster.png", data: await canvasPng("poster.png") }];
  for (const state of ["blink", "mouth_closed", "mouth_half", "mouth_open"]) {
    if (studio.images[state]) files.push({ name: `${state}.png`, data: await canvasPng(`${state}.png`) });
  }
  const manifest = {
    schema: "sprite-v1",
    id,
    version: 1,
    tier: studio.tier,
    poster: "poster.png",
    states: Object.fromEntries(STATES.map((state) => [state, studio.images[state] ? `${state === "idle" || state === "breathe" ? "poster" : state}.png` : ""])),
    anchors: studio.anchors,
    license: "user-owned",
  };
  manifest.states.idle = "poster.png";
  manifest.states.breathe = "poster.png";
  files.unshift({ name: "avatar.json", data: new TextEncoder().encode(JSON.stringify(manifest)) });
  return { id, bytes: storeZip(files), manifest };
}

let audioUrl = "";
let player = null;
let fenceTimer = 0;
let leaseTimer = 0;
let playbackEpoch = 0;

let activeSpeech = null;

function releaseAudio(reason = "cancelled") {
  const job = activeSpeech;
  activeSpeech = null;
  playbackEpoch += 1;
  if (player !== null) {
    player.pause();
    player.src = "";
  }
  if (audioUrl !== "") URL.revokeObjectURL(audioUrl);
  audioUrl = "";
  player = null;
  window.clearInterval(fenceTimer);
  window.clearInterval(leaseTimer);
  drawRuntime(runtime.manifest?.states?.mouth_closed?.fallback === "image" ? "mouth_closed" : "idle");
  if (job && (reason === "done" || reason === "cancelled" || reason === "playback_unknown")) {
    void request(`/v2/presentation/speech-jobs/${job.id}/${job.started ? "playback" : "cancel"}`, {
      method: "POST",
      headers: { ...job.headers, "content-type": "application/json" },
      body: JSON.stringify(job.started ? { state: reason } : {}),
    }).catch(() => undefined);
  }
}

function drawRuntime(state) {
  const canvas = $("#avatar-runtime");
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const manifest = runtime.manifest;
  if (manifest === null) {
    canvas.hidden = true;
    return;
  }
  canvas.hidden = false;
  const context = canvas.getContext("2d");
  if (context === null) return;
  const edge = Math.max(1, Number(manifest.canvas?.w) || 256);
  canvas.width = edge;
  canvas.height = edge;
  context.clearRect(0, 0, edge, edge);
  const chosen = manifest.states?.[state];
  const asset = chosen?.fallback === "image" ? chosen.asset : manifest.poster;
  const image = runtime.images[asset];
  if (image instanceof HTMLImageElement) context.drawImage(image, 0, 0, edge, edge);
  runtime.state = state;
  canvas.dataset.mouth = state;
  canvas.dataset.avatar = runtime.bound?.id ?? "";
  canvas.dataset.version = runtime.bound?.version ?? "";
}

let ownerDevices = [];

function deviceOptions(select, placeholder) {
  if (!(select instanceof HTMLSelectElement)) return;
  const current = select.value;
  select.replaceChildren();
  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = placeholder;
  select.append(empty);
  for (const device of ownerDevices) {
    const option = document.createElement("option");
    option.value = device.id;
    option.textContent = `${device.label || device.id} · generation ${device.generation}`;
    select.append(option);
  }
  if ([...select.options].some((option) => option.value === current)) select.value = current;
}

export async function refreshOwnerDevices() {
  if (!sessionStorage.getItem("octoooo.ownerToken")) return;
  const body = await request("/v2/owner/management", { headers: headers(true) });
  ownerDevices = (body.devices ?? []).filter((device) => device.revoked_at == null).map((device) => ({
    id: device.id,
    label: device.label || device.id,
    generation: device.authorization?.generation ?? 0,
  }));
  deviceOptions($("#grant-device"), "选择当前设备");
  deviceOptions($("#weak-device"), "选择弱端设备");
  deviceOptions($("#hitl-device"), "选择 HITL 设备");
  await fillGrantGeneration();
}

async function fillGrantGeneration() {
  const id = $("#grant-device")?.value ?? "";
  const device = ownerDevices.find((item) => item.id === id);
  const generation = $("#grant-generation");
  if (generation instanceof HTMLInputElement) generation.value = device ? String(device.generation) : "";
  const selected = $("#grant-device")?.value || $("#weak-device")?.value;
  if (selected && sessionStorage.getItem("octoooo.ownerToken")) {
    const prefs = await request(`/v2/owner/presentation/devices/${encodeURIComponent(selected)}/preferences`, { headers: headers(true) }).catch(() => null);
    const revision = $("#weak-revision");
    if (revision instanceof HTMLInputElement && prefs?.revision !== undefined) revision.value = String(prefs.revision);
  }
}

let speechBaseline = new Set();
let speechReady = false;
let speechConnectionEpoch = 0;
let speechQueue = [];

export function disarmSpeech() {
  invalidateAvatarStudio();
  speechConnectionEpoch += 1;
  speechReady = false;
  speechBaseline.clear();
  speechQueue = [];
  window.clearTimeout(baselineRetry);
  baselineRetry = 0;
  runtimeEpoch += 1;
  runtime.images = {};
  runtime.manifest = null;
  runtime.bound = null;
  releaseAudio("cancelled");
  drawRuntime("idle");
}

async function beginBaseline(fresh) {
  if (fresh) disarmSpeech();
  const connection = speechConnectionEpoch;
  const identity = JSON.stringify(headers());
  let listed;
  try {
    listed = await request("/v2/presentation/speech-jobs", { headers: headers() });
  } catch {
    if (connection !== speechConnectionEpoch || identity !== JSON.stringify(headers())) return;
    window.clearTimeout(baselineRetry);
    baselineRetry = window.setTimeout(() => {
      if (connection === speechConnectionEpoch && !speechReady) void beginBaseline(false);
    }, 800);
    return;
  }
  if (connection !== speechConnectionEpoch || identity !== JSON.stringify(headers())) return;
  const pending = speechQueue.splice(0);
  const live = new Set(pending.map((message) => message.job_id).filter((id) => typeof id === "string" && id !== ""));
  speechBaseline = new Set((listed.jobs ?? []).map((job) => job.id).filter((id) => id && !live.has(id)));
  speechReady = true;
  window.clearTimeout(baselineRetry);
  baselineRetry = 0;
  for (const message of pending) {
    if (connection !== speechConnectionEpoch) return;
    if (message.job_id && speechBaseline.has(message.job_id)) continue;
    await onSocketSpeech(message);
  }
}

export async function armSpeechBaseline() {
  await beginBaseline(true);
}

export async function onSocketSpeech(message) {
  if (message?.type !== "presentation.speech") return;
  if (!speechReady) {
    if (speechQueue.length >= 64) speechQueue.shift();
    speechQueue.push(message);
    return;
  }
  const epoch = playbackEpoch;
  const connection = speechConnectionEpoch;
  const identity = JSON.stringify(headers());
  const boot = await request("/v2/presentation/bootstrap", { headers: headers() }).catch(() => null);
  if (epoch !== playbackEpoch || connection !== speechConnectionEpoch || identity !== JSON.stringify(headers()) || document.hidden) return;
  if (!boot || boot.tts?.desired_enabled !== true) return;
  if (boot.generation !== undefined && message.generation !== undefined && Number(message.generation) !== Number(boot.generation)) return;
  if (message.intent === "hitl" && message.job_id) {
    if (speechBaseline.has(message.job_id)) return;
    speechBaseline.add(message.job_id);
    await pollJob(message.job_id, message.client_generation ?? 0, epoch, connection, identity);
    return;
  }
  if (message.intent !== "auto" || !message.opaque_ref) return;
  if (connection !== speechConnectionEpoch || identity !== JSON.stringify(headers()) || document.hidden) return;
  const kind = message.origin?.result_kind === "action_result" ? "action_result" : "reply";
  const turn = String(message.origin?.turn ?? "").replaceAll("-", "");
  if (turn.length < 8) return;
  const nonce = `${kind === "action_result" ? "ax" : "ar"}${turn}`.slice(0, 80);
  const created = await request("/v2/presentation/speech-jobs", {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ opaque_ref: message.opaque_ref, nonce, client_generation: 1, intent: "auto" }),
  });
  if (epoch !== playbackEpoch || connection !== speechConnectionEpoch || identity !== JSON.stringify(headers()) || document.hidden) {
    if (created?.id) {
      void request(`/v2/presentation/speech-jobs/${created.id}/cancel`, { method: "POST", headers: { ...JSON.parse(identity), "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    }
    return;
  }
  await pollJob(created.id, 1, epoch, connection, identity);
}

async function playJob(jobId, generation, epoch) {
  const startedKey = `speech-start:${jobId}:${generation}`;
  if (epoch !== playbackEpoch || document.hidden || sessionStorage.getItem(startedKey)) {
    if (!sessionStorage.getItem(startedKey)) {
      void request(`/v2/presentation/speech-jobs/${jobId}/cancel`, { method: "POST", headers: { ...headers(), "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    }
    return;
  }
  if (activeSpeech !== null) {
    if (activeSpeech.id === jobId) return;
    releaseAudio();
    epoch = playbackEpoch;
  }
  const job = { id: jobId, headers: headers(), started: false };
  activeSpeech = job;
  const identity = JSON.stringify(job.headers);
  const current = () => activeSpeech === job && epoch === playbackEpoch && !document.hidden && identity === JSON.stringify(headers());
  try {
    const audio = await request(`/v2/presentation/audio/${jobId}`, { headers: job.headers });
    const blob = await audio.blob();
    if (!current()) return;
    audioUrl = URL.createObjectURL(blob);
    sessionStorage.setItem(startedKey, "seen");
    const start = await request(`/v2/presentation/speech-jobs/${jobId}/start`, {
      method: "POST", headers: { ...job.headers, "content-type": "application/json" },
      body: JSON.stringify({ client_generation: generation }),
    });
    if (!current()) return;
    if (start.may_play !== true) { releaseAudio(); return; }
    job.started = true;
    let expires = Math.min(Number(start.expires_at), Date.now() + 5000);
    if (!Number.isFinite(expires) || expires <= Date.now()) { releaseAudio(); return; }
    const audioPlayer = new Audio(audioUrl);
    player = audioPlayer;
    player.onended = () => { if (current()) releaseAudio("done"); };
    leaseTimer = window.setInterval(() => {
      if (activeSpeech === job && (!current() || Date.now() >= expires)) releaseAudio();
    }, 100);
    await audioPlayer.play();
    if (!current()) return;
    void trackMouth(audioPlayer, jobId, epoch);
    sessionStorage.setItem(startedKey, "played");
    let renewing = false;
    fenceTimer = window.setInterval(() => {
      if (renewing || !current()) return;
      renewing = true;
      void request(`/v2/presentation/speech-jobs/${jobId}/renew`, {
        method: "POST", headers: { ...job.headers, "content-type": "application/json" },
        body: JSON.stringify({ fence_id: start.fence_id }),
      }).then((permit) => {
        if (!current()) return;
        expires = Math.min(Number(permit.expires_at), Date.now() + 5000);
        if (!Number.isFinite(expires)) releaseAudio();
      }).catch(() => { if (current()) releaseAudio(); }).finally(() => { renewing = false; });
    }, 2500);
  } catch (error) {
    if (activeSpeech === job) releaseAudio(job.started ? "playback_unknown" : "cancelled");
    throw error;
  }
}

async function cancelCaptured(id, identity) {
  if (!id) return;
  await request(`/v2/presentation/speech-jobs/${id}/cancel`, {
    method: "POST",
    headers: { ...JSON.parse(identity), "content-type": "application/json" },
    body: "{}",
  }).catch(() => undefined);
}

async function pollJob(id, generation, epoch, connection = speechConnectionEpoch, identity = JSON.stringify(headers())) {
  let handed = false;
  const stale = () => epoch !== playbackEpoch || connection !== speechConnectionEpoch || identity !== JSON.stringify(headers()) || document.hidden;
  try {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (stale()) return;
      const job = await request(`/v2/presentation/speech-jobs/${id}`, { headers: JSON.parse(identity) });
      if (stale()) return;
      if (job.state === "ready") {
        handed = true;
        return await playJob(id, generation, epoch);
      }
      if (job.state !== "queued" && job.state !== "submitting") throw new Error(job.error ?? job.state);
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    throw new Error("合成尚未完成");
  } finally {
    if (!handed) await cancelCaptured(id, identity);
  }
}

function statusText(state) {
  if (!state) return "还没有读取";
  return `配置 ${state.configured ? "有" : "无"} · 想用 ${state.desired_enabled ? "开" : "关"} · 实际 ${state.effective_enabled ? "可播" : "不可播"} · ${state.reason}`;
}

function action(operation) {
  void operation().catch((error) => {
    releaseAudio();
    const note = $("#presentation-note");
    if (note) note.textContent = error instanceof Error ? error.message : "操作失败";
  });
}

export function mountPresentation() {
  const root = $("#presentation-root");
  if (root === null || root.dataset.ready === "1") return;
  root.dataset.ready = "1";
  root.innerHTML = `
    <div class="setcard" id="presentation-card">
      <h3>语音与形象</h3>
      <p class="meta">两项都默认关闭。保存配置不会联网，也不会关掉已有的语音识别。完整 Live2D 和 AI 制作未启用。</p>
      <div class="setrow"><div class="grow">朗读<small id="tts-status">尚未读取</small></div><button class="switch" id="tts-toggle" type="button" role="switch" aria-checked="false"></button></div>
      <div class="setrow"><div class="grow">形象<small id="avatar-status">尚未读取</small></div><button class="switch" id="avatar-toggle" type="button" role="switch" aria-checked="false"></button></div>
      <canvas id="avatar-runtime" width="256" height="256" aria-label="当前形象" hidden></canvas>
      <div class="setrow"><button class="btn" id="tts-preview" type="button">试听固定句</button><button class="btn" id="tts-latest" type="button">播放最近一条</button></div>
      <p class="meta" id="presentation-note"></p>
    </div>
    <div class="setcard" id="owner-speech-card">
      <h3>语音服务</h3>
      <p class="meta">密钥只提交给本机网关，页面不会回显。豆包采样字段尚未用真实账号关闭，不能把协议测试当成已经开通。</p>
      <p class="meta">合成请求从已配对网关发出，不从浏览器直接带密钥访问服务。</p>
      <form id="speech-profile-form" class="owner-form">
        <input id="speech-profile-id" aria-label="要更新的 profile" placeholder="留空则新建；填写则更新这一条" />
        <select id="speech-adapter" aria-label="服务类型"><option value="doubao-v3-sse">豆包</option><option value="openai-speech-binary-v1">兼容 Speech API</option></select>
        <select id="speech-auth" aria-label="鉴权"><option value="api-key">X-Api-Key</option><option value="bearer">Bearer</option><option value="none">已有服务，无鉴权</option></select>
        <input id="speech-endpoint" aria-label="服务地址" placeholder="固定路径。公网必须 HTTPS" />
        <label><input id="speech-lan" type="checkbox" /> 允许已登记的局域网地址</label>
        <label><input id="speech-loopback" type="checkbox" /> 允许已登记的本机地址</label>
        <input id="speech-voice" aria-label="声音" placeholder="声音" value="zh_female_vv_uranus_bigtts" />
        <input id="speech-model" aria-label="模型或资源" placeholder="model / resource" value="seed-tts-2.0" />
        <input id="speech-secret" type="password" aria-label="密钥" placeholder="留空表示不改密钥" autocomplete="off" />
        <button class="btn primary" type="submit">只保存配置</button>
        <button class="btn" id="speech-revoke" type="button">撤销这条配置</button>
      </form>
      <form id="speech-grant-form" class="owner-form">
        <p class="meta">外发许可单独保存。类别默认不勾选。每次新的手动朗读可能计费。</p>
        <select id="grant-device" aria-label="目标设备"><option value="">先解锁 owner 以列出当前设备</option></select>
        <input id="grant-generation" aria-label="授权代际" readonly />
        <input id="grant-calls" aria-label="调用次数上限" placeholder="调用次数上限" inputmode="numeric" />
        <input id="grant-bytes" aria-label="外发字节上限" placeholder="外发文本字节上限" inputmode="numeric" />
        <label><input class="grant-class" type="checkbox" value="assistant_reply" /> 助手回复</label>
        <label><input class="grant-class" type="checkbox" value="action_result" /> 动作结果</label>
        <label><input class="grant-class" type="checkbox" value="agent_result" /> 项目结果</label>
        <label><input class="grant-class" type="checkbox" value="attention" /> 需要处理</label>
        <button class="btn" type="submit">授予外发</button>
      </form>
      <form id="weak-prefs-form" class="owner-form">
        <p class="meta">弱端不能自己改这些开关。这里由 owner 指定。</p>
        <select id="weak-device" aria-label="弱端设备"><option value="">选择弱端设备</option></select>
        <input id="weak-revision" aria-label="偏好版本" readonly />
        <label><input id="weak-tts" type="checkbox" /> 朗读</label>
        <label><input id="weak-avatar" type="checkbox" /> 形象</label>
        <button class="btn" type="submit">保存弱端偏好</button>
        <select id="hitl-device" aria-label="通知设备"><option value="">选择 HITL 设备</option></select>
        <button class="btn" id="hitl-save" type="button">指定 HITL 设备</button>
      </form>
    </div>
    <div class="setcard" id="avatar-studio">
      <h3>从一张图做轻量形象</h3>
      <p class="meta">裁切、锚点和六态都在本机预览。没有嘴图就保持静止或描边，不会把整张脸拉成口型。上传只保存私有包，不会自动启用。</p>
      <input id="avatar-file" type="file" accept="image/png,image/webp" aria-label="角色图片" />
      <label>闭眼图 <input id="avatar-blink" type="file" accept="image/png,image/webp" /></label>
      <label>闭嘴 <input id="avatar-mouth-closed" type="file" accept="image/png,image/webp" /></label>
      <label>半张 <input id="avatar-mouth-half" type="file" accept="image/png,image/webp" /></label>
      <label>张嘴 <input id="avatar-mouth-open" type="file" accept="image/png,image/webp" /></label>
      <label>设备档 <select id="avatar-tier" aria-label="设备档"><option value="phone">手机</option><option value="rich">富端</option><option value="linuxfb">LinuxFB 512</option><option value="mcu">MCU</option></select></label>
      <canvas id="avatar-canvas" width="512" height="512" aria-label="形象预览"></canvas>
      <div id="avatar-states" class="seg"></div>
      <label>眼睛纵轴 <input id="anchor-eyes" type="range" min="0" max="100" value="40" /></label>
      <label>嘴纵轴 <input id="anchor-mouth" type="range" min="0" max="100" value="72" /></label>
      <div class="setrow"><button class="btn" id="avatar-export" type="button">导出展示包</button><button class="btn" id="avatar-project" type="button">导出编辑工程</button><button class="btn" id="avatar-save" type="button">私有保存</button><button class="btn" id="avatar-publish" type="button">发布当前草稿</button><label class="btn">重导入<input id="avatar-import" type="file" accept="application/zip,.zip" hidden /></label></div>
      <p class="meta" id="avatar-note"></p>
    </div>`;
  const states = $("#avatar-states");
  for (const state of STATES) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = STATE_LABELS[state];
    button.addEventListener("click", () => {
      studio.state = state;
      drawStudio();
    });
    states?.append(button);
  }
  $("#tts-toggle")?.addEventListener("click", () => action(() => toggle("desired_tts", "tts-toggle")));
  $("#avatar-toggle")?.addEventListener("click", () => action(() => toggle("desired_avatar", "avatar-toggle")));
  $("#tts-preview")?.addEventListener("click", () => action(preview));
  $("#tts-latest")?.addEventListener("click", () => action(playLatest));
  $("#speech-profile-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    action(saveProfile);
  });
  $("#speech-revoke")?.addEventListener("click", () => action(revokeProfile));
  $("#speech-grant-form")?.addEventListener("submit", (event) => { event.preventDefault(); action(saveGrant); });
  $("#weak-prefs-form")?.addEventListener("submit", (event) => { event.preventDefault(); action(saveWeakPrefs); });
  $("#hitl-save")?.addEventListener("click", () => action(saveHitl));
  $("#avatar-canvas")?.addEventListener("pointerdown", (event) => {
    if (studio.cropLocked) return;
    studio.drag = { x: event.clientX, y: event.clientY, panX: studio.pan.x, panY: studio.pan.y };
  });
  window.addEventListener("pointermove", (event) => {
    if (!studio.drag) return;
    studio.pan = { x: studio.drag.panX + event.clientX - studio.drag.x, y: studio.drag.panY + event.clientY - studio.drag.y };
    drawStudio();
  });
  window.addEventListener("pointerup", () => { studio.drag = null; });
  $("#avatar-publish")?.addEventListener("click", () => action(publishPack));
  $("#avatar-file")?.addEventListener("change", (event) => void assignImage("idle", event.target));
  for (const [id, state] of [["avatar-blink", "blink"], ["avatar-mouth-closed", "mouth_closed"], ["avatar-mouth-half", "mouth_half"], ["avatar-mouth-open", "mouth_open"]]) {
    $(`#${id}`)?.addEventListener("change", (event) => void assignImage(state, event.target));
  }
  $("#avatar-tier")?.addEventListener("change", (event) => {
    studio.tier = event.target.value;
    drawStudio();
  });
  $("#anchor-eyes")?.addEventListener("input", (event) => { studio.anchors.eyes = [0.5, Number(event.target.value) / 100]; drawStudio(); });
  $("#anchor-mouth")?.addEventListener("input", (event) => { studio.anchors.mouth = [0.5, Number(event.target.value) / 100]; drawStudio(); });
  $("#avatar-export")?.addEventListener("click", () => action(exportPack));
  $("#avatar-project")?.addEventListener("click", () => action(exportProject));
  $("#grant-device")?.addEventListener("change", () => { void fillGrantGeneration(); });
  $("#weak-device")?.addEventListener("change", () => { void fillGrantGeneration(); });
  $("#avatar-save")?.addEventListener("click", () => action(savePack));
  $("#avatar-import")?.addEventListener("change", (event) => action(() => importPack(event.target.files?.[0])));
  studio.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseAudio();
  });
  void refresh();
  void refreshOwnerDevices().catch(() => undefined);
}

export async function reloadPresentation() {
  await refresh();
}

async function refresh() {
  try {
    const body = await request("/v2/presentation/bootstrap", { headers: headers() });
    $("#tts-status").textContent = statusText(body.tts);
    $("#avatar-status").textContent = statusText(body.avatar);
    const tts = $("#tts-toggle");
    const avatar = $("#avatar-toggle");
    if (tts instanceof HTMLButtonElement) tts.setAttribute("aria-checked", String(body.tts?.desired_enabled === true));
    if (avatar instanceof HTMLButtonElement) avatar.setAttribute("aria-checked", String(body.avatar?.desired_enabled === true));
    $("#presentation-note").textContent = body.provider?.real_service === "pending_probe" ? "真实服务字段仍待固定句核对。手动朗读可能计费。" : "手动朗读可能计费。";
    await loadRuntime(body);
  } catch (error) {
    $("#presentation-note").textContent = error instanceof Error ? error.message : "暂时读不到呈现设置";
  }
}

let revision = 1;
async function toggle(field, id) {
  const button = $(`#${id}`);
  const next = button?.getAttribute("aria-checked") !== "true";
  if (field === "desired_tts" && !next) releaseAudio();
  const prefs = await request("/v2/presentation/preferences", { headers: headers() });
  revision = prefs.revision;
  const owner = Boolean(sessionStorage.getItem("octoooo.ownerToken"));
  await request(owner ? "/v2/owner/presentation/preferences" : "/v2/presentation/preferences", {
    method: owner ? "POST" : "PATCH",
    headers: owner ? ownerHeaders() : { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ expected_revision: revision, [field]: next,
      ...(owner ? { device_id: localStorage.getItem(storageKeys.deviceId) } : {}) }),
  });
  await refresh();
}

async function preview() {
  releaseAudio();
  const epoch = playbackEpoch;
  const note = $("#presentation-note");
  note.textContent = "试听可能计费，且不会打开自动朗读。";
  const created = await request("/v2/presentation/previews", {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ phrase_id: "preview", nonce: crypto.randomUUID().replaceAll("-", ""), client_generation: 1 }),
  });
  await pollJob(created.id, 1, epoch);
}

async function playLatest() {
  releaseAudio();
  const epoch = playbackEpoch;
  const listed = await request("/v2/presentation/references", { headers: headers() });
  const ref = listed.references?.[0]?.opaque_ref;
  if (!ref) throw new Error("没有可朗读的授权引用");
  const created = await request("/v2/presentation/speech-jobs", {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ opaque_ref: ref, nonce: crypto.randomUUID().replaceAll("-", ""), client_generation: 2, intent: "manual" }),
  });
  await pollJob(created.id, 2, epoch);
}

function ownerHeaders() {
  return { ...headers(true), "content-type": "application/json" };
}

async function saveProfile() {
  if (!sessionStorage.getItem("octoooo.ownerToken")) {
    $("#presentation-note").textContent = "先在下方解锁 owner，再保存服务。保存本身不联网到语音服务，也不授予外发。";
    return;
  }
  const adapter = $("#speech-adapter").value;
  const auth = $("#speech-auth").value;
  const endpoint = $("#speech-endpoint").value || (adapter === "doubao-v3-sse"
    ? "https://openspeech.bytedance.com/api/v3/tts/unidirectional/sse"
    : "");
  const body = {
    endpoint,
    auth_mode: adapter === "doubao-v3-sse" ? "api-key" : auth,
    voice: $("#speech-voice").value,
    model: $("#speech-model").value,
    allow_lan: $("#speech-lan").checked,
    allow_loopback: $("#speech-loopback").checked,
  };
  const existing = $("#speech-profile-id").value.trim();
  const saved = existing
    ? await request(`/v2/owner/presentation/profiles/${existing}`, { method: "PATCH", headers: ownerHeaders(), body: JSON.stringify(body) })
    : await request("/v2/owner/presentation/profiles", { method: "POST", headers: ownerHeaders(), body: JSON.stringify({ adapter, ...body }) });
  $("#speech-profile-id").value = saved.id;
  const secret = $("#speech-secret").value;
  if (secret) {
    await request(`/v2/owner/presentation/profiles/${saved.id}/secret`, { method: "POST", headers: ownerHeaders(), body: JSON.stringify({ secret }) });
    $("#speech-secret").value = "";
  }
  $("#presentation-note").textContent = "配置已保存，还没有外发许可。自动朗读仍是关的。手动朗读可能计费。";
}

async function revokeProfile() {
  const id = $("#speech-profile-id").value.trim();
  if (!id) return;
  await request(`/v2/owner/presentation/profiles/${id}/revoke`, { method: "POST", headers: ownerHeaders(), body: "{}" });
  $("#presentation-note").textContent = "这条配置已撤销。";
}

async function saveGrant() {
  const classes = [...document.querySelectorAll(".grant-class:checked")].map((item) => item.value);
  await request("/v2/owner/presentation/grants", {
    method: "POST",
    headers: ownerHeaders(),
    body: JSON.stringify({
      profile_id: $("#speech-profile-id").value.trim(),
      device_id: $("#grant-device").value.trim(),
      generation: Number($("#grant-generation").value),
      classes,
      max_calls: Number($("#grant-calls").value),
      max_bytes: Number($("#grant-bytes").value),
    }),
  });
  $("#presentation-note").textContent = "外发许可已单独保存，朗读开关没有被打开。";
}

async function saveWeakPrefs() {
  await request("/v2/owner/presentation/preferences", {
    method: "POST",
    headers: ownerHeaders(),
    body: JSON.stringify({
      device_id: $("#weak-device").value.trim(),
      expected_revision: Number($("#weak-revision").value),
      desired_tts: $("#weak-tts").checked,
      desired_avatar: $("#weak-avatar").checked,
      ...( $("#speech-profile-id").value.trim() ? { profile_id: $("#speech-profile-id").value.trim() } : {}),
    }),
  });
  $("#presentation-note").textContent = "弱端偏好已由 owner 保存。";
}

async function saveHitl() {
  await request("/v2/owner/presentation/hitl", {
    method: "POST",
    headers: ownerHeaders(),
    body: JSON.stringify({ enabled: true, device_id: $("#hitl-device").value.trim() }),
  });
  $("#presentation-note").textContent = "HITL 只指向这一台设备，使用固定短句。";
}

async function assignImage(state, input) {
  const file = input.files?.[0];
  if (!file) return;
  studio.cropLocked = false;
  studio.images[state] = await loadImage(file);
  if (state !== "idle") studio.state = state;
  drawStudio();
}

async function exportPack() {
  const pack = await buildPack();
  const blob = new Blob([pack.bytes], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "avatar-sprite.zip";
  link.click();
  URL.revokeObjectURL(url);
  $("#avatar-note").textContent = "已导出。重新导入会再做一次安全检查。";
}

async function savePack() {
  invalidateAvatarStudio();
  const epoch = studioEpoch, url = gatewayUrl("/v2/owner/presentation/avatars"), identity = headers(true);
  const current = () => epoch === studioEpoch && url === gatewayUrl("/v2/owner/presentation/avatars") && identity.Authorization === headers(true).Authorization;
  const pack = await buildPack();
  if (!current()) return;
  const abort = new AbortController();
  studioUpload?.abort();
  studioUpload = abort;
  try {
    const saved = await request("/v2/owner/presentation/avatars", {
      method: "POST",
      headers: { ...identity, "content-type": "application/octet-stream" },
      body: pack.bytes,
      signal: window.AbortSignal.any([abort.signal, window.AbortSignal.timeout(30000)]),
    });
    if (!current() || abort.signal.aborted) return;
    studio.packId = saved.id;
    $("#avatar-note").textContent = "草稿已私有保存，尚未发布，也没有打开形象。";
  } catch (error) { if (current() && !abort.signal.aborted) throw error; }
  finally { if (studioUpload === abort) studioUpload = null; }
}

async function sourcePng(image) {
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth || image.width;
  canvas.height = image.naturalHeight || image.height;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("无法导出原图");
  context.drawImage(image, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!(blob instanceof Blob)) throw new Error("无法导出原图");
  return new Uint8Array(await blob.arrayBuffer());
}

async function exportProject() {
  if (!studio.images.idle) throw new Error("先选择一张图片");
  const files = [{
    name: "project.json",
    data: new TextEncoder().encode(JSON.stringify({
      schema: "sprite-project-v1",
      tier: studio.tier,
      anchors: studio.anchors,
      pan: studio.pan,
      sources: Object.fromEntries(STATES.filter((state) => studio.images[state]).map((state) => [state, `source-${state}.png`])),
    })),
  }];
  for (const state of STATES) {
    const image = studio.images[state];
    if (image instanceof HTMLImageElement) files.push({ name: `source-${state}.png`, data: await sourcePng(image) });
  }
  const blob = new Blob([storeZip(files)], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "avatar-project.zip";
  link.click();
  URL.revokeObjectURL(url);
  $("#avatar-note").textContent = "编辑工程含未裁切原图和裁切参数。展示包不能替代它。";
}

async function importPack(file) {
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const packed = readStoredZip(bytes);
  const projectFile = packed.find((item) => item.name === "project.json");
  if (projectFile) {
    const project = JSON.parse(new TextDecoder().decode(projectFile.data));
    if (project.schema !== "sprite-project-v1") throw new Error("不是可恢复的编辑工程");
    studio.images = {};
    studio.packId = null;
    studio.cropLocked = false;
    studio.anchors = project.anchors ?? studio.anchors;
    studio.pan = project.pan ?? { x: 0, y: 0 };
    studio.tier = project.tier ?? studio.tier;
    for (const state of STATES) {
      const name = project.sources?.[state];
      const item = packed.find((entry) => entry.name === name);
      if (!item) continue;
      studio.images[state] = await loadImage(new Blob([item.data], { type: "image/png" }));
    }
    studio.state = "idle";
    drawStudio();
    $("#avatar-note").textContent = "已恢复未裁切原图和裁切参数，可以继续编辑。这不是展示包。";
    return;
  }
  const manifestFile = packed.find((item) => item.name === "avatar.json");
  if (!manifestFile) throw new Error("包里没有编辑工程或 avatar.json");
  const manifest = JSON.parse(new TextDecoder().decode(manifestFile.data));
  if (manifest.schema !== "sprite-v1") throw new Error("不是轻量形象包");
  studio.images = {};
  studio.packId = null;
  studio.cropLocked = true;
  studio.pan = { x: 0, y: 0 };
  studio.anchors = manifest.anchors ?? studio.anchors;
  studio.tier = manifest.tier ?? studio.tier;
  for (const item of packed) {
    if (!item.name.endsWith(".png")) continue;
    const state = item.name === "poster.png" ? "idle" : item.name.replace(".png", "");
    if (!STATES.includes(state)) continue;
    studio.images[state] = await loadImage(new Blob([item.data], { type: "image/png" }));
    if (state === "idle") studio.images.breathe = studio.images.idle;
  }
  studio.state = "idle";
  drawStudio();
  $("#avatar-note").textContent = "这是展示包，没有未裁切原图，不能继续调整裁切。要继续编辑请导入编辑工程。";
}

let runtimeEpoch = 0;
let baselineRetry = 0;

async function loadRuntime(body) {
  const epoch = ++runtimeEpoch;
  const identity = JSON.stringify(headers());
  const avatar = body?.avatar ?? {};
  if (avatar.effective_enabled !== true || typeof avatar.id !== "string" || avatar.id === "" || Number(avatar.version) < 1) {
    if (epoch === runtimeEpoch) {
      runtime.images = {};
      runtime.manifest = null;
      runtime.bound = null;
      drawRuntime("idle");
    }
    return;
  }
  let manifest;
  try {
    manifest = await request(`/v2/presentation/avatars/${avatar.id}/manifest`, { headers: headers() });
  } catch {
    if (epoch === runtimeEpoch) {
      runtime.images = {};
      runtime.manifest = null;
      runtime.bound = null;
      drawRuntime("idle");
    }
    return;
  }
  if (epoch !== runtimeEpoch || identity !== JSON.stringify(headers())) return;
  if (Number(manifest.version) !== Number(avatar.version)) {
    if (epoch === runtimeEpoch) {
      runtime.images = {};
      runtime.manifest = null;
      runtime.bound = null;
      drawRuntime("idle");
    }
    return;
  }
  const images = {};
  try {
    for (const asset of manifest.assets ?? []) {
      if (typeof asset.path !== "string" || asset.path.endsWith(".rgb565")) continue;
      if (epoch !== runtimeEpoch || identity !== JSON.stringify(headers())) return;
      const response = await request(`/v2/presentation/avatars/${avatar.id}/assets/${asset.path}`, { headers: headers() });
      if (epoch !== runtimeEpoch || identity !== JSON.stringify(headers())) return;
      images[asset.path] = await loadImage(await response.blob());
    }
  } catch {
    if (epoch === runtimeEpoch) {
      runtime.images = {};
      runtime.manifest = null;
      runtime.bound = null;
      drawRuntime("idle");
    }
    return;
  }
  if (epoch !== runtimeEpoch || identity !== JSON.stringify(headers())) return;
  runtime.images = images;
  runtime.manifest = manifest;
  runtime.bound = { id: avatar.id, version: String(avatar.version), variant: avatar.variant ?? "" };
  drawRuntime("idle");
}

let detailActivity = "";

export function setSpeechActivity(activityId) {
  detailActivity = activityId ?? "";
  const button = $("#detail-speak");
  if (!button) return;
  button.disabled = true;
  button.title = "当前事项尚无可朗读的授权引用";
  if (!detailActivity) return;
  void request("/v2/presentation/references", { headers: headers() }).then((listed) => {
    const match = (listed.references ?? []).find((item) => (item.origin?.activity_ids ?? []).includes(detailActivity) || (item.origin?.activities ?? []).some((activity) => activity.id === detailActivity) || item.origin?.activity_id === detailActivity);
    if (!match || button.dataset.activity !== detailActivity) return;
    button.disabled = false;
    button.title = "朗读这条事项对应的授权结果。可能计费。";
    button.onclick = () => action(() => playRef(match.opaque_ref));
  }).catch(() => undefined);
  button.dataset.activity = detailActivity;
}

async function playRef(ref) {
  releaseAudio();
  const epoch = playbackEpoch;
  const created = await request("/v2/presentation/speech-jobs", {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ opaque_ref: ref, nonce: crypto.randomUUID().replaceAll("-", ""), client_generation: 3, intent: "manual" }),
  });
  await pollJob(created.id, 3, epoch);
}

export function bindPresentationSpeak(button) {
  if (!button) return;
  button.disabled = true;
  button.title = "当前事项尚无可朗读的授权引用";
}

async function trackMouth(audio, jobId, epoch) {
  const mouth = runtime.manifest?.states?.mouth_open;
  if (!mouth || mouth.fallback !== "image" || !(runtime.images[mouth.asset] instanceof HTMLImageElement)) {
    drawRuntime("idle");
    return;
  }
  const envelope = await request(`/v2/presentation/envelopes/${jobId}`, { headers: headers() }).catch(() => null);
  if (!envelope?.values || epoch !== playbackEpoch) return;
  const hop = Number(envelope.hop_ms) || 20;
  const tick = () => {
    if (epoch !== playbackEpoch || !audio || audio.paused) {
      drawRuntime("mouth_closed");
      return;
    }
    const index = Math.min(envelope.values.length - 1, Math.floor((audio.currentTime * 1000) / hop));
    const energy = envelope.values[index] ?? 0;
    const state = energy > 0.18 ? "mouth_open" : energy > 0.06 ? "mouth_half" : "mouth_closed";
    const frame = runtime.manifest?.states?.[state];
    drawRuntime(frame?.fallback === "image" ? state : "idle");
    window.requestAnimationFrame(tick);
  };
  window.requestAnimationFrame(tick);
}

async function publishPack() {
  const id = studio.packId;
  if (!id) throw new Error("先私有保存草稿");
  const epoch = studioEpoch, identity = ownerHeaders(), url = gatewayUrl("/v2/owner/presentation/avatars/publish");
  const current = () => epoch === studioEpoch && url === gatewayUrl("/v2/owner/presentation/avatars/publish") && identity.Authorization === ownerHeaders().Authorization;
  await request("/v2/owner/presentation/avatars/publish", { method: "POST", headers: identity, body: JSON.stringify({ id }) });
  if (!current()) return;
  const deviceId = $("#grant-device").value.trim() || localStorage.getItem(storageKeys.deviceId);
  if (deviceId) {
    await request(`/v2/owner/presentation/avatars/${id}/grants`, { method: "POST", headers: identity, body: JSON.stringify({ device_id: deviceId }) });
  }
  if (!current()) return;
  $("#avatar-note").textContent = "草稿已发布。形象开关仍然要单独打开。";
}
