export const PRESENTATION_CONTRACT = "anyvia.presentation/1";
export const PREVIEW_PHRASE_ID = "preview";
export const PREVIEW_PHRASE = "这是一条试听。";
export const HITL_PHRASE = "有一项需要你处理";
export const SUMMARY_SPOKEN = "有更新";
export const FENCE_MS = 5_000;
export const FENCE_MAX_MS = 120_000;
export const REF_TTL_MS = 10 * 60_000;
export const JOB_FRESH_MS = 60_000;
export const PROVIDER_TIMEOUT_MS = 20_000;
export const PROVIDER_MAX_BYTES = 4 * 1024 * 1024;
export const PCM_SAMPLE_RATE = 24_000;

export const ADAPTERS = ["doubao-v3-sse", "openai-speech-binary-v1"] as const;
export type SpeechAdapter = (typeof ADAPTERS)[number];

export const ADAPTER_PATH: Record<SpeechAdapter, string> = {
  "doubao-v3-sse": "/api/v3/tts/unidirectional/sse",
  "openai-speech-binary-v1": "/v1/audio/speech",
};

/** 官方样例与旧 chunked 候选的 sample_rate 层级未用真实固定句关闭。 */
export const DOUBAO_SAMPLE_RATE_PLACEMENT = "req_params.audio_params.sample_rate";
export const REAL_PROVIDER = "pending_probe" as const;

export const DOUBAO_RESOURCE = "seed-tts-2.0";
export const DOUBAO_VOICE = "zh_female_vv_uranus_bigtts";

export type SpeechOrigin =
  | { kind: "assistant_reply"; conversation: string; turn: string; result_kind: "reply" | "action_result"; revision: number; confirmation_id?: string }
  | { kind: "agent_result"; message_id: string; result_revision: number }
  | { kind: "attention"; source_identity_key: string; episode_id: string; activity_id?: string }
  | { kind: "preview"; phrase_id: typeof PREVIEW_PHRASE_ID };

export type ContentClass = "assistant_reply" | "action_result" | "agent_result" | "attention" | "preview";

export function originClass(origin: SpeechOrigin): ContentClass {
  if (origin.kind === "assistant_reply") return origin.result_kind === "action_result" ? "action_result" : "assistant_reply";
  if (origin.kind === "agent_result") return "agent_result";
  if (origin.kind === "attention") return "attention";
  return "preview";
}

export function originAutoMaterial(origin: SpeechOrigin): string | null {
  if (origin.kind === "assistant_reply") return `assistant:${origin.result_kind}:${origin.conversation}:${origin.turn}`;
  if (origin.kind === "agent_result") return `agent:${origin.message_id}:${origin.result_revision}`;
  if (origin.kind === "attention") return `attention:${origin.source_identity_key}:${origin.episode_id}`;
  return null;
}

export const SYSTEM_CHANNELS = new Set(["siri", "shortcuts", "watch-siri"]);

export interface ProductRow {
  id: string;
  path: string;
  audio: "implemented" | "static" | "unsupported" | "bounded";
  avatar: "sprite" | "static" | "unsupported" | "none";
  note: string;
}

/** 终稿 §7 的产品登记。验证状态由实施结果另记，这里只表达代码能力。 */
export const PRODUCTS: ProductRow[] = [
  { id: "web", path: "web/", audio: "implemented", avatar: "sprite", note: "auth fetch + Blob；不是原生端验收" },
  { id: "iphone-ipad", path: "surfaces/mobile/apple/", audio: "implemented", avatar: "sprite", note: "共享 audio coordinator；Siri 不云合成" },
  { id: "siri", path: "surfaces/mobile/apple/Intents/", audio: "unsupported", avatar: "none", note: "系统渠道输出，不双播" },
  { id: "android-companion", path: "surfaces/mobile/android/app/", audio: "implemented", avatar: "sprite", note: "手机/平板/BOOX 同一安装族，墨水默认静态" },
  { id: "android-display", path: "surfaces/mobile/android/app/src/display/", audio: "implemented", avatar: "sprite", note: "独立弱安装身份，公共空间只播泛化句" },
  { id: "linux-gm800", path: "surfaces/linux/display/", audio: "implemented", avatar: "sprite", note: "网关或旧直连二选一；保留 LinuxFB" },
  { id: "harmony", path: "surfaces/mobile/harmonyos/", audio: "implemented", avatar: "static", note: "AVPlayer 源码；真机与签名未在本环境关闭" },
  { id: "apple-watch", path: "surfaces/mobile/apple/Watch/", audio: "unsupported", avatar: "static", note: "默认静态；不借手机通过" },
  { id: "wear-os", path: "surfaces/mobile/android/wear/", audio: "unsupported", avatar: "static", note: "独立身份；手动音频待型号" },
  { id: "gt3", path: "surfaces/HuaWei_GT3/", audio: "unsupported", avatar: "static", note: "无本机音频证据" },
  { id: "mac-notify", path: "src/adapters/mac-surface.ts", audio: "unsupported", avatar: "none", note: "保持通知；图形与语音用 Web" },
  { id: "desktop-shell", path: "web/", audio: "implemented", avatar: "sprite", note: "本仓无独立 Electron/Tauri 工程" },
  { id: "tab5", path: "firmware/tab5/", audio: "bounded", avatar: "static", note: "有界分块播放；未上板" },
  { id: "passport", path: "firmware/ai-passport/", audio: "bounded", avatar: "static", note: "close/open 换采样；堆不足则不播" },
  { id: "round", path: "external:round-agent-monitor", audio: "unsupported", avatar: "static", note: "播报在 Mac；板载喇叭未实现" },
  { id: "aindle", path: "external:Aindle", audio: "unsupported", avatar: "static", note: "PNG 静态与租约；未改外仓权限" },
  { id: "q10", path: "external:q10-lab", audio: "unsupported", avatar: "unsupported", note: "Term49 文本；不新增 GUI" },
  { id: "watch-lite", path: "experiments/watch-lite/", audio: "unsupported", avatar: "static", note: "实验端不接真实 token" },
  { id: "im", path: "src/channels/feishu/", audio: "unsupported", avatar: "none", note: "不上传 TTS 音频" },
];

export const CUBISM_ENABLED = false;
export const AI_STUDIO_ENABLED = false;
