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

export interface SpeechActivityDep {
  id: string;
  updated_at: string;
  presentation: string;
}

export interface SpeechSourceDep {
  key: string;
  observed_at: string;
  status: string;
}

export interface SpeechUsageDep {
  id: string;
  observed_at: string;
}

export type SpeechOrigin =
  | {
      kind: "assistant_reply";
      conversation: string;
      turn: string;
      result_kind: "reply" | "action_result";
      revision: number;
      bound: boolean;
      confirmation_id?: string;
      confirmation_phase?: "pending" | "settled";
      confirmation_expires_at?: number;
      activity_ids?: string[];
      activities?: SpeechActivityDep[];
      sources?: SpeechSourceDep[];
      usages?: SpeechUsageDep[];
    }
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
  audio: "wired" | "static" | "unsupported" | "bounded";
  avatar: "sprite" | "static" | "unsupported" | "none";
  note: string;
}

/** 终稿 §7 的产品登记。这里只记代码里真实入口能走到的能力，不把文案或编译当成出声。 */
export const PRODUCTS: ProductRow[] = [
  { id: "web", path: "web/", audio: "wired", avatar: "sprite", note: "浏览器从已授权 manifest 画角色，嘴型跟播放时钟；没有扬声器验收" },
  { id: "iphone-ipad", path: "surfaces/mobile/apple/", audio: "wired", avatar: "sprite", note: "自动语音轮和 HITL 走 presentation.speech；手动朗读仍是单独按钮。形象用已授权 poster，嘴型跟 AVAudioPlayer.currentTime。模拟器原生播放器故障注入通过，未做设备音质验收" },
  { id: "siri", path: "surfaces/mobile/apple/Intents/", audio: "unsupported", avatar: "none", note: "系统渠道输出，不双播" },
  { id: "android-companion", path: "surfaces/mobile/android/app/", audio: "wired", avatar: "sprite", note: "语音回复按 turn 和 result_kind 自动作业；HITL 只收 presentation.speech。形象画在页面流里，嘴型跟 MediaPlayer.currentPosition。未装机" },
  { id: "android-display", path: "surfaces/mobile/android/app/src/display/", audio: "wired", avatar: "sprite", note: "与 companion 共用播放器和形象。未装机" },
  { id: "linux-gm800", path: "surfaces/linux/display/", audio: "wired", avatar: "static", note: "认证后按版本画已授权 poster，不跟 ffmpeg 墙钟做嘴型。Linux Qt 5.15.8/ALSA 完整目标已编译，未部署 GM800" },
  { id: "harmony", path: "surfaces/mobile/harmonyos/", audio: "wired", avatar: "sprite", note: "只消费 presentation.speech。形象文件来自已授权素材，嘴型跟 AVPlayer.currentTime。模拟器原生播放器故障注入通过，未做真机验收" },
  { id: "apple-watch", path: "surfaces/mobile/apple/Watch/", audio: "unsupported", avatar: "static", note: "独立关闭的形象开关；按授权下载静态 poster，watchOS 已编译，未做手表运行验收；无本机云播音" },
  { id: "wear-os", path: "surfaces/mobile/android/wear/", audio: "unsupported", avatar: "static", note: "独立身份及默认关闭的形象开关；授权静态 poster，Wear 已编译，未做手表运行验收；不播云音频" },
  { id: "gt3", path: "surfaces/HuaWei_GT3/", audio: "unsupported", avatar: "none", note: "无本机音频，也没有形象渲染器" },
  { id: "mac-notify", path: "src/adapters/mac-surface.ts", audio: "unsupported", avatar: "none", note: "保持通知" },
  { id: "desktop-shell", path: "web/", audio: "wired", avatar: "sprite", note: "没有独立桌面工程，只覆盖 Web" },
  { id: "tab5", path: "firmware/tab5/", audio: "bounded", avatar: "static", note: "当前回复及已分配 HITL 作业拉 PCM；有界 RGB565 静态形象，内存不足降级；固件已编译，未上板" },
  { id: "passport", path: "firmware/ai-passport/", audio: "bounded", avatar: "static", note: "SIZE 构建包含当前回复及 HITL HTTP/PCM、有界 RGB565 静态形象并装入原 factory；未上板" },
  { id: "round", path: "external:round-agent-monitor", audio: "unsupported", avatar: "none", note: "播报在 Mac；板载喇叭未实现，外仓未改" },
  { id: "aindle", path: "external:Aindle", audio: "unsupported", avatar: "none", note: "外仓未改；不能把未接入的 PNG 说明写成已显示" },
  { id: "q10", path: "external:q10-lab", audio: "unsupported", avatar: "unsupported", note: "Term49 文本；不新增 GUI" },
  { id: "watch-lite", path: "experiments/watch-lite/", audio: "unsupported", avatar: "none", note: "实验端不接真实 token，没有形象渲染器" },
  { id: "im", path: "src/channels/feishu/", audio: "unsupported", avatar: "none", note: "不上传 TTS 音频" },
];

export const CUBISM_ENABLED = false;
export const AI_STUDIO_ENABLED = false;
