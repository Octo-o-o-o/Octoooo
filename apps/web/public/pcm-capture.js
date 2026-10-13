/* global AudioWorkletProcessor, registerProcessor */
class PcmCapture extends AudioWorkletProcessor {
  constructor() { super(); this.samples = new Float32Array(1024); this.used = 0; }
  process(inputs) {
    const channels = inputs[0];
    if (!channels?.length) return true;
    for (let frame = 0; frame < channels[0].length; frame++) {
      let value = 0;
      for (const channel of channels) value += channel[frame] ?? 0;
      this.samples[this.used++] = value / channels.length;
      if (this.used === this.samples.length) {
        this.port.postMessage(this.samples, [this.samples.buffer]);
        this.samples = new Float32Array(1024); this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor("anyvia-pcm-capture", PcmCapture);
