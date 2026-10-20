import { audio } from '@kit.AudioKit';

export class VoiceCapture {
  readonly maxMs: number = 180000;
  private capturer: audio.AudioCapturer | null = null;
  private chunks: Uint8Array[] = [];
  private size: number = 0;
  private startedAt: number = 0;
  private generation: number = 0;
  private starting: boolean = false;
  private capped: boolean = false;
  private limitTimer: number = -1;
  level: number = 0;
  elapsedMs(): number { return this.capped ? this.maxMs : this.startedAt === 0 ? 0 : Math.min(Date.now() - this.startedAt, this.maxMs); }
  private async release(capturer: audio.AudioCapturer): Promise<void> {
    try { await capturer.stop(); } catch (_) {}
    try { await capturer.release(); } catch (_) {}
  }
  private cap(generation: number): void {
    if (generation !== this.generation) return;
    this.capped = true; this.level = 0;
    const capturer = this.capturer; this.capturer = null;
    clearTimeout(this.limitTimer); this.limitTimer = -1;
    if (capturer !== null) this.release(capturer);
  }
  async start(): Promise<boolean> {
    if (this.capturer !== null || this.starting || this.capped) return false;
    const generation = ++this.generation; this.starting = true;
    let created: audio.AudioCapturer | null = null;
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
      created = capturer;
      if (generation !== this.generation) { await this.release(capturer); return false; }
      this.capturer = capturer;
      this.chunks = []; this.size = 0; this.level = 0;
      capturer.on('readData', (data: ArrayBuffer): void => {
        if (generation !== this.generation || this.capturer !== capturer || this.capped) return;
        const bytes = new Uint8Array(data);
        const available = this.maxMs * 32 - this.size;
        if (available <= 0) { this.cap(generation); return; }
        const owned = bytes.slice(0, Math.min(available, bytes.length) & ~1);
        this.chunks.push(owned); this.size += owned.length;
        let peak = 0;
        for (let i = 0; i + 1 < bytes.length; i += 2) {
          const sample = (bytes[i + 1] << 8 | bytes[i]) << 16 >> 16;
          if (Math.abs(sample) > peak) peak = Math.abs(sample);
        }
        this.level = Math.min(100, Math.round(180 * Math.sqrt(peak / 32768)));
        if (this.size >= this.maxMs * 32) this.cap(generation);
      });
      await capturer.start();
      if (generation !== this.generation || this.capped) { await this.release(capturer); return false; }
      this.startedAt = Date.now();
      this.limitTimer = setTimeout((): void => { this.cap(generation); }, this.maxMs);
      return true;
    } catch (_) {
      if (created !== null) await this.release(created);
      if (generation === this.generation) { this.capturer = null; this.chunks = []; this.size = 0; this.level = 0; }
      return false;
    } finally { if (generation === this.generation) this.starting = false; }
  }
  async stop(): Promise<Uint8Array> {
    ++this.generation; this.starting = false;
    clearTimeout(this.limitTimer); this.limitTimer = -1;
    const capturer = this.capturer; this.capturer = null; this.startedAt = 0; this.level = 0;
    // Detach the completed data before awaiting native cleanup. A later start
    // cannot be consumed or cleared by this generation's stop completion.
    const chunks = this.chunks; const size = this.size;
    this.chunks = []; this.size = 0; this.capped = false;
    if (capturer !== null) await this.release(capturer);
    const out = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; chunk.fill(0); }
    return out;
  }
  async cancel(): Promise<void> { await this.stop(); }
}
