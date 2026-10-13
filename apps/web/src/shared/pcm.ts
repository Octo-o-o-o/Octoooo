import { t } from "./i18n.js";
/** Average input frames into bounded 16 kHz mono PCM; recording never leaves browser storage. */
export function pcm16(frames: Float32Array[], inputRate: number): Uint8Array {
  const total = frames.reduce((sum, frame) => sum + frame.length, 0);
  if (!Number.isFinite(inputRate) || inputRate < 8000 || inputRate > 192000 || total > inputRate * 30) throw Error(t("shared.pcm.message001"));
  const input = new Float32Array(total); let offset = 0;
  for (const frame of frames) { input.set(frame, offset); offset += frame.length; }
  const count = Math.floor(total * 16000 / inputRate), result = new Uint8Array(count * 2), view = new DataView(result.buffer);
  for (let index = 0; index < count; index++) {
    const start = Math.floor(index * inputRate / 16000), end = Math.min(total, Math.max(start + 1, Math.floor((index + 1) * inputRate / 16000)));
    let sample = 0; for (let inputIndex = start; inputIndex < end; inputIndex++) sample += input[inputIndex]!;
    sample = Math.max(-1, Math.min(1, sample / (end - start)));
    view.setInt16(index * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return result;
}
