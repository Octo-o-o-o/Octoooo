export function pcmToWav(pcm: Buffer, sampleRate: number, channels = 1): Buffer {
  if (pcm.length % 2 !== 0) throw new Error("PCM 长度不是采样对齐");
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 48000) throw new Error("采样率无效");
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export interface WavView {
  pcm: Buffer;
  sampleRate: number;
  channels: number;
  bits: number;
}

/** 按 chunk 找 data，不固定跳过 44 字节。 */
export function readWav(bytes: Buffer): WavView {
  if (bytes.length < 12 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("不是 WAV");
  }
  if (bytes.readUInt32LE(4) !== bytes.length - 8) throw new Error("WAV 长度无效");
  let offset = 12;
  let format: { sampleRate: number; channels: number; bits: number } | null = null;
  let pcm: Buffer | null = null;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > bytes.length) throw new Error("WAV 块越界");
    if (id === "fmt ") {
      if (format !== null) throw new Error("WAV fmt 重复");
      if (size < 16) throw new Error("WAV fmt 过短");
      const audioFormat = bytes.readUInt16LE(start);
      const channels = bytes.readUInt16LE(start + 2);
      const sampleRate = bytes.readUInt32LE(start + 4);
      const bits = bytes.readUInt16LE(start + 14);
      if (audioFormat !== 1 || bits !== 16 || (channels !== 1 && channels !== 2)) throw new Error("WAV 格式不支持");
      if (sampleRate < 8000 || sampleRate > 48000 || bytes.readUInt16LE(start + 12) !== channels * 2 || bytes.readUInt32LE(start + 8) !== sampleRate * channels * 2) throw new Error("WAV 采样格式无效");
      format = { sampleRate, channels, bits };
    } else if (id === "data") {
      if (pcm !== null) throw new Error("WAV data 重复");
      pcm = bytes.subarray(start, start + size);
    }
    offset = start + size + (size % 2);
  }
  if (offset !== bytes.length || format === null || pcm === null || pcm.length < 2 || pcm.length % (2 * format.channels) !== 0) throw new Error("WAV 缺少可播放数据");
  return { pcm: Buffer.from(pcm), ...format };
}

export type { EnergyEnvelope } from "../modules/presentation/domain/records.js";
import type { EnergyEnvelope } from "../modules/presentation/domain/records.js";

export function energyEnvelope(pcm: Buffer, sampleRate: number, resourceSha256: string, hopMs = 20): EnergyEnvelope {
  const hop = Math.max(1, Math.round((sampleRate * hopMs) / 1000));
  const values: number[] = [];
  let smooth = 0;
  for (let index = 0; index + 1 < pcm.length; index += hop * 2) {
    let sum = 0;
    let count = 0;
    const end = Math.min(pcm.length, index + hop * 2);
    for (let cursor = index; cursor + 1 < end; cursor += 2) {
      const sample = pcm.readInt16LE(cursor) / 32768;
      sum += sample * sample;
      count += 1;
    }
    const rms = count === 0 ? 0 : Math.sqrt(sum / count);
    smooth = rms > smooth ? smooth * 0.4 + rms * 0.6 : smooth * 0.7 + rms * 0.3;
    values.push(Math.round(Math.min(1, smooth) * 1000) / 1000);
  }
  return {
    hop_ms: hopMs,
    sample_rate: sampleRate,
    start: 0,
    duration_ms: Math.round((pcm.length / 2 / sampleRate) * 1000),
    resource_sha256: resourceSha256,
    values,
  };
}
