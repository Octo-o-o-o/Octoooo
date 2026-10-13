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
  const token = owner ? sessionStorage.getItem("octoooo.ownerToken") : localStorage.getItem(storageKeys.token);
  const deviceId = localStorage.getItem(storageKeys.deviceId);
  return {
    Authorization: `Bearer ${token ?? ""}`,
    ...(owner ? {} : { "x-octo-device-id": deviceId ?? "" }),
  };
}

async function request(path, options = {}) {
  const response = await fetch(path, { cache: "no-store", ...options });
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

function storeZip(files) {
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
  state: "idle",
  reduced: false,
};

function drawStudio() {
  const canvas = $("#avatar-canvas");
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const context = canvas.getContext("2d");
  if (context === null) return;
  const edge = studio.tier === "linuxfb" ? 512 : studio.tier === "mcu" ? 256 : studio.tier === "rich" ? 512 : 512;
  canvas.width = edge;
  canvas.height = edge;
  context.clearRect(0, 0, edge, edge);
  const source = studio.images[studio.state] ?? studio.images.idle;
  if (source instanceof HTMLImageElement) {
    const scale = Math.max(edge / source.width, edge / source.height);
    const width = source.width * scale;
    const height = source.height * scale;
    context.drawImage(source, (edge - width) / 2, (edge - height) / 2, width, height);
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
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("图片无法读取"));
    image.src = URL.createObjectURL(file);
  });
}

async function canvasPng(name) {
  const canvas = $("#avatar-canvas");
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("没有画布");
  const previous = studio.state;
  studio.state = name === "poster.png" ? "idle" : name.replace(".png", "");
  drawStudio();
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

function releaseAudio() {
  if (player !== null) {
    player.pause();
    player.src = "";
  }
  if (audioUrl !== "") URL.revokeObjectURL(audioUrl);
  audioUrl = "";
  window.clearInterval(fenceTimer);
}

async function playJob(jobId, generation) {
  const startedKey = `speech-start:${jobId}:${generation}`;
  if (sessionStorage.getItem(startedKey) === "played") return;
  const audio = await request(`/v2/presentation/audio/${jobId}`, { headers: headers() });
  const blob = await audio.blob();
  releaseAudio();
  audioUrl = URL.createObjectURL(blob);
  const start = await request(`/v2/presentation/speech-jobs/${jobId}/start`, {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ client_generation: generation }),
  });
  sessionStorage.setItem(startedKey, "seen");
  if (start.may_play !== true) return;
  if (sessionStorage.getItem(startedKey) === "played") return;
  player = new Audio(audioUrl);
  player.onended = releaseAudio;
  await player.play();
  sessionStorage.setItem(startedKey, "played");
  fenceTimer = window.setInterval(() => {
    void request(`/v2/presentation/speech-jobs/${jobId}/renew`, {
      method: "POST",
      headers: { ...headers(), "content-type": "application/json" },
      body: JSON.stringify({ fence_id: start.fence_id }),
    }).catch(() => {
      player?.pause();
      releaseAudio();
    });
  }, 3000);
}

async function pollJob(id, generation) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const job = await request(`/v2/presentation/speech-jobs/${id}`, { headers: headers() });
    if (job.state === "ready") return playJob(id, generation);
    if (job.state !== "queued" && job.state !== "submitting") throw new Error(job.error ?? job.state);
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error("合成尚未完成");
}

function statusText(state) {
  if (!state) return "还没有读取";
  return `配置 ${state.configured ? "有" : "无"} · 想用 ${state.desired_enabled ? "开" : "关"} · 实际 ${state.effective_enabled ? "可播" : "不可播"} · ${state.reason}`;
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
      <div class="setrow"><button class="btn" id="tts-preview" type="button">试听固定句</button><button class="btn" id="tts-latest" type="button">播放最近一条</button></div>
      <p class="meta" id="presentation-note"></p>
    </div>
    <div class="setcard" id="owner-speech-card">
      <h3>语音服务</h3>
      <p class="meta">密钥只提交给本机网关，页面不会回显。豆包采样字段尚未用真实账号关闭，不能把协议测试当成已经开通。</p>
      <form id="speech-profile-form" class="owner-form">
        <select id="speech-adapter" aria-label="服务类型"><option value="doubao-v3-sse">豆包</option><option value="openai-speech-binary-v1">兼容 Speech API</option></select>
        <input id="speech-endpoint" aria-label="服务地址" placeholder="固定路径的 HTTPS 地址" />
        <input id="speech-voice" aria-label="声音" placeholder="声音" value="zh_female_vv_uranus_bigtts" />
        <input id="speech-model" aria-label="模型或资源" placeholder="model / resource" value="seed-tts-2.0" />
        <input id="speech-secret" type="password" aria-label="密钥" placeholder="密钥，留空表示不修改" autocomplete="off" />
        <button class="btn primary" type="submit">保存到网关</button>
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
      <div class="setrow"><button class="btn" id="avatar-export" type="button">导出</button><button class="btn" id="avatar-save" type="button">私有保存</button><label class="btn">重导入<input id="avatar-import" type="file" accept="application/zip,.zip" hidden /></label></div>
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
  $("#tts-toggle")?.addEventListener("click", () => void toggle("desired_tts", "tts-toggle"));
  $("#avatar-toggle")?.addEventListener("click", () => void toggle("desired_avatar", "avatar-toggle"));
  $("#tts-preview")?.addEventListener("click", () => void preview());
  $("#tts-latest")?.addEventListener("click", () => void playLatest());
  $("#speech-profile-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveProfile();
  });
  $("#avatar-file")?.addEventListener("change", (event) => void assignImage("idle", event.target));
  for (const [id, state] of [["avatar-blink", "blink"], ["avatar-mouth-closed", "mouth_closed"], ["avatar-mouth-half", "mouth_half"], ["avatar-mouth-open", "mouth_open"]]) {
    $(`#${id}`)?.addEventListener("change", (event) => void assignImage(state, event.target));
  }
  $("#avatar-tier")?.addEventListener("change", (event) => {
    studio.tier = event.target.value;
    drawStudio();
  });
  $("#avatar-export")?.addEventListener("click", () => void exportPack());
  $("#avatar-save")?.addEventListener("click", () => void savePack());
  $("#avatar-import")?.addEventListener("change", (event) => void importPack(event.target.files?.[0]));
  studio.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseAudio();
  });
  void refresh();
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
    $("#presentation-note").textContent = body.provider?.real_service === "pending_probe" ? "真实服务字段仍待固定句核对。" : "";
  } catch (error) {
    $("#presentation-note").textContent = error instanceof Error ? error.message : "暂时读不到呈现设置";
  }
}

let revision = 1;
async function toggle(field, id) {
  const button = $(`#${id}`);
  const next = button?.getAttribute("aria-checked") !== "true";
  const prefs = await request("/v2/presentation/preferences", { headers: headers() });
  revision = prefs.revision;
  await request("/v2/presentation/preferences", {
    method: "PATCH",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ expected_revision: revision, [field]: next }),
  });
  await refresh();
}

async function preview() {
  const note = $("#presentation-note");
  note.textContent = "试听可能计费，且不会打开自动朗读。";
  const created = await request("/v2/presentation/previews", {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ phrase_id: "preview", nonce: crypto.randomUUID().replaceAll("-", ""), client_generation: 1 }),
  });
  await pollJob(created.id, 1);
}

async function playLatest() {
  const listed = await request("/v2/presentation/references", { headers: headers() });
  const ref = listed.references?.[0]?.opaque_ref;
  if (!ref) throw new Error("没有可朗读的授权引用");
  const created = await request("/v2/presentation/speech-jobs", {
    method: "POST",
    headers: { ...headers(), "content-type": "application/json" },
    body: JSON.stringify({ opaque_ref: ref, nonce: crypto.randomUUID().replaceAll("-", ""), client_generation: 2, intent: "manual" }),
  });
  await pollJob(created.id, 2);
}

async function saveProfile() {
  const owner = sessionStorage.getItem("octoooo.ownerToken");
  if (!owner) {
    $("#presentation-note").textContent = "先在下方解锁 owner，再保存服务。";
    return;
  }
  const adapter = $("#speech-adapter").value;
  const endpoint = adapter === "doubao-v3-sse"
    ? "https://openspeech.bytedance.com/api/v3/tts/unidirectional/sse"
    : $("#speech-endpoint").value;
  const saved = await request("/v2/owner/presentation/profiles", {
    method: "POST",
    headers: { ...headers(true), "content-type": "application/json" },
    body: JSON.stringify({
      adapter,
      endpoint: $("#speech-endpoint").value || endpoint,
      auth_mode: adapter === "doubao-v3-sse" ? "api-key" : "bearer",
      voice: $("#speech-voice").value,
      model: $("#speech-model").value,
      allow_lan: false,
      allow_loopback: false,
    }),
  });
  const secret = $("#speech-secret").value;
  if (secret) {
    await request(`/v2/owner/presentation/profiles/${saved.id}/secret`, {
      method: "POST",
      headers: { ...headers(true), "content-type": "application/json" },
      body: JSON.stringify({ secret }),
    });
    $("#speech-secret").value = "";
  }
  const deviceId = localStorage.getItem(storageKeys.deviceId);
  if (deviceId) {
    await request("/v2/owner/presentation/grants", {
      method: "POST",
      headers: { ...headers(true), "content-type": "application/json" },
      body: JSON.stringify({ profile_id: saved.id, device_id: deviceId, classes: ["assistant_reply", "action_result", "attention", "agent_result"], max_calls: 20, max_bytes: 4000000, generation: 1 }),
    });
  }
  $("#presentation-note").textContent = "已保存。自动朗读仍是关的。";
}

async function assignImage(state, input) {
  const file = input.files?.[0];
  if (!file) return;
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
  const pack = await buildPack();
  const saved = await request("/v2/owner/presentation/avatars", {
    method: "POST",
    headers: { ...headers(true), "content-type": "application/octet-stream" },
    body: pack.bytes,
  });
  const deviceId = localStorage.getItem(storageKeys.deviceId);
  if (deviceId) {
    await request(`/v2/owner/presentation/avatars/${saved.id}/grants`, {
      method: "POST",
      headers: { ...headers(true), "content-type": "application/json" },
      body: JSON.stringify({ device_id: deviceId }),
    });
  }
  $("#avatar-note").textContent = "已私有保存。形象开关仍然默认关闭。";
}

async function importPack(file) {
  if (!file) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const saved = await request("/v2/owner/presentation/avatars", {
    method: "POST",
    headers: { ...headers(true), "content-type": "application/octet-stream" },
    body: bytes,
  });
  $("#avatar-note").textContent = `已重新导入 ${saved.id.slice(0, 8)}。`;
}

export function bindPresentationSpeak(button) {
  button?.addEventListener("click", () => {
    void playLatest().catch((error) => {
      $("#presentation-note").textContent = error instanceof Error ? error.message : "无法朗读";
    });
  });
}
