import { audio } from '@kit.AudioKit';

export class VoiceCapture {
  readonly maxMs: number = 15000;
  private capturer: audio.AudioCapturer | null = null;
  private chunks: Uint8Array[] = [];
  private size: number = 0;
  private startedAt: number = 0;
  level: number = 0;
  elapsedMs(): number { return this.startedAt === 0 ? 0 : Math.min(Date.now() - this.startedAt, this.maxMs); }
  async start(): Promise<boolean> {
    if (this.capturer !== null) return false;
    try {
      const capturer = await audio.createAudioCapturer({
        streamInfo: {
          samplingRate: audio.AudioSamplingRate.SAMPLE_RATE_16000,
          channels: audio.AudioChannel.CHANNEL_1,
          sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE,
          encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW,
        },
        capturerInfo: { source: audio.SourceType.SOURCE_TYPE_MIC, capturerFlags: 0 },
      });
      this.chunks = []; this.size = 0; this.level = 0;
      capturer.on('readData', (data: ArrayBuffer): void => {
        const bytes = new Uint8Array(data);
        this.chunks.push(bytes); this.size += bytes.length;
        let peak = 0;
        for (let i = 0; i + 1 < bytes.length; i += 2) {
          const sample = (bytes[i + 1] << 8 | bytes[i]) << 16 >> 16;
          if (Math.abs(sample) > peak) peak = Math.abs(sample);
        }
        this.level = Math.min(100, Math.round(peak / 327));
      });
      await capturer.start();
      this.capturer = capturer; this.startedAt = Date.now();
      return true;
    } catch (_) { return false; }
  }
  async stop(): Promise<Uint8Array> {
    const capturer = this.capturer; this.capturer = null; this.startedAt = 0; this.level = 0;
    if (capturer !== null) {
      try { await capturer.stop(); } catch (_) {}
      try { await capturer.release(); } catch (_) {}
    }
    const out = new Uint8Array(this.size); let offset = 0;
    for (const chunk of this.chunks) { out.set(chunk, offset); offset += chunk.length; }
    this.chunks = []; this.size = 0;
    return out;
  }
  async cancel(): Promise<void> { await this.stop(); }
}
