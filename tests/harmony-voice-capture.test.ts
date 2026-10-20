import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { expect, it } from "vitest";

function fixture() {
  const allocation = deferred<unknown>();
  const audio = { AudioSamplingRate: { SAMPLE_RATE_16000: 16000 }, AudioChannel: { CHANNEL_1: 1 }, AudioSampleFormat: { SAMPLE_FORMAT_S16LE: 1 }, AudioEncodingType: { ENCODING_TYPE_RAW: 1 }, SourceType: { SOURCE_TYPE_MIC: 1 }, createAudioCapturer: () => allocation.promise };
  const source = readFileSync("surfaces/mobile/harmonyos/entry/src/main/ets/model/VoiceCapture.ets", "utf8").replace(/import[^\n]+\n/, "");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports: { VoiceCapture?: new () => { start(): Promise<boolean>; stop(): Promise<Uint8Array>; cancel(): Promise<void>; elapsedMs(): number; level: number; maxMs: number } } = {};
  vm.runInNewContext(compiled, { exports, audio, Uint8Array, Date, setTimeout, clearTimeout });
  const native = { start: deferred<void>(), release: 0, stop: 0, reads: undefined as ((data: ArrayBuffer) => void) | undefined };
  const publish = () => allocation.resolve({ on: (_name: string, handler: (data: ArrayBuffer) => void) => { native.reads = handler; }, start: () => native.start.promise, stop: async () => { native.stop++; }, release: async () => { native.release++; } });
  return { capture: new exports.VoiceCapture!(), native, publish };
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
it("cancel during native allocation never starts the late capturer", async () => {
  const f = fixture(), start = f.capture.start(); await f.capture.cancel(); f.publish();
  expect(await start).toBe(false); expect(f.native.release).toBe(1); expect(f.native.reads).toBeUndefined();
});
it("cancel during start releases the late success and ignores stale PCM", async () => {
  const f = fixture(), start = f.capture.start(); f.publish(); await Promise.resolve();
  await f.capture.cancel(); f.native.start.resolve(); expect(await start).toBe(false);
  f.native.reads?.(new Uint8Array(32000).buffer);
  expect((await f.capture.stop()).length).toBe(0); expect(f.native.release).toBeGreaterThan(0); expect(f.capture.level).toBe(0);
});
it("capture itself caps bytes even if the UI stop timer is delayed", async () => {
  const f = fixture(), start = f.capture.start(); f.publish(); await Promise.resolve(); f.native.start.resolve(); expect(await start).toBe(true);
  const input = new Uint8Array(f.capture.maxMs * 32 + 64000); input.fill(73); f.native.reads!(input.buffer);
  expect(f.capture.elapsedMs()).toBe(f.capture.maxMs);
  f.native.reads!(new Uint8Array(32000).buffer);
  const pcm = await f.capture.stop(); expect(pcm.length).toBe(f.capture.maxMs * 32); expect(pcm[0]).toBe(73); expect(f.native.release).toBeGreaterThan(0);
});
