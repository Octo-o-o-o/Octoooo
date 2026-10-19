export const AUDIO_SESSION_TTL_MS = 240_000;
export const AUDIO_SWEEP_INTERVAL_MS = 30_000;
export const AUDIO_MAX_TOTAL_BYTES = 6 * 1024 * 1024;
export const AUDIO_MAX_CHUNK_DATA_CHARS = 32_768;
export const AUDIO_MAX_TEXT_LENGTH = 4_000;
// 流式上传两次分片之间的最长静默；缓冲上传同样适用
export const AUDIO_IDLE_TIMEOUT_MS = 15_000;
export const AUDIO_MIN_DURATION_MS = 300;
export const AUDIO_MAX_DURATION_MS = 180_000;
export const AUDIO_DURATION_SLACK_MS = 500;
export const AUDIO_MAX_CHUNK_BYTES = 24_000;
export const AUDIO_MAX_CONCURRENT_STT = 2;
// 峰值与均方根同时低于阈值才判静音，避免把静音交给 STT 产生幻觉转写
export const AUDIO_SILENCE_PEAK = 300;
export const AUDIO_SILENCE_RMS = 50;


export interface AudioSession {
  deviceId: string;
  tokenHash: string;
  authorizationFingerprint: string;
  activityId?: string;
  requestId?: string;
  conversationId?: string;
  turnId?: string;
  submit: boolean;
  transcribeOnly?: boolean;
  sampleRate: number;
  channels: number;
  durationMs: number;
  chunks: Buffer[];
  nextSeq: number;
  totalBytes: number;
  createdAtMs: number;
  lastActivityMs: number;
}


export function pcmIsSilent(pcm: Buffer): boolean {
  const samples = Math.floor(pcm.length / 2);
  if (samples === 0) return true;
  let peak = 0;
  let squares = 0;
  for (let index = 0; index < samples; index += 1) {
    const value = pcm.readInt16LE(index * 2);
    const magnitude = Math.abs(value);
    if (magnitude > peak) peak = magnitude;
    squares += value * value;
  }
  return peak < AUDIO_SILENCE_PEAK && Math.sqrt(squares / samples) < AUDIO_SILENCE_RMS;
}
