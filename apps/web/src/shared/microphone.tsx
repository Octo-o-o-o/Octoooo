import { t } from "./i18n.js";
import { useEffect, useRef, useState } from "react";
import type { DeviceSession } from "@anyvia/client/session";
import { pcm16 } from "./pcm.js";

interface Capture {
  controller: AbortController;
  stream?: MediaStream;
  context?: AudioContext;
  source?: MediaStreamAudioSourceNode;
  node?: AudioWorkletNode;
  gain?: GainNode;
  timer?: ReturnType<typeof setTimeout>;
  feedback?: ReturnType<typeof setInterval>;
  level: number;
  sampledAt: number;
  frames: Float32Array[];
  samples: number;
  finishing: boolean;
}
function release(capture: Capture): void {
  clearTimeout(capture.timer); clearInterval(capture.feedback); capture.stream?.getTracks().forEach(track => track.stop());
  capture.source?.disconnect(); capture.node?.disconnect(); capture.gain?.disconnect();
  if (capture.node) { capture.node.port.onmessage = null; capture.node.port.close(); }
  if (capture.context && capture.context.state !== "closed") void capture.context.close().catch(() => undefined);
}
export function Microphone({ session, disabled, onText, onActiveChange, formatError }: { session: Pick<DeviceSession, "transcribe"> | null; disabled: boolean; onText(text: string): void; onActiveChange?(active: boolean): void; formatError?(error: unknown): string }) {
  const current = useRef<Capture | null>(null);
  const [state, setState] = useState("idle"), [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState({ level: 0, elapsed: 0 });
  function cancel() {
    const capture = current.current; current.current = null;
    if (capture) { capture.controller.abort(); release(capture); capture.frames.length = 0; }
  }
  useEffect(() => () => cancel(), []);
  useEffect(() => { onActiveChange?.(state !== "idle"); }, [state, onActiveChange]);
  useEffect(() => {
    const stop = () => { if (!current.current) return; cancel(); setState("idle"); setMessage(t("shared.microphone.message012")); };
    const hidden = () => { if (document.hidden) stop(); };
    window.addEventListener("blur", stop); window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("blur", stop); window.removeEventListener("pagehide", stop); document.removeEventListener("visibilitychange", hidden); };
  }, []);
  useEffect(() => { if (disabled) { cancel(); setState("idle"); } }, [disabled]);
  async function finish(capture: Capture) {
    if (current.current !== capture || capture.finishing) return;
    capture.finishing = true; release(capture); setState("transcribing"); setMessage(t("shared.microphone.message001"));
    try {
      if (!session || !capture.context) throw Error(t("shared.microphone.message002"));
      const pcm = pcm16(capture.frames, capture.context.sampleRate); capture.frames.length = 0;
      const text = await session.transcribe(pcm, { sampleRate: 16000, signal: capture.controller.signal });
      if (current.current !== capture) return;
      onText(text); setMessage(t("shared.microphone.message003"));
    } catch (error) {
      if (current.current === capture) setMessage(formatError?.(error) ?? (error instanceof Error ? error.message : t("shared.microphone.message004")));
    } finally { if (current.current === capture) { current.current = null; setState("idle"); } }
  }
  async function start() {
    if (current.current || disabled || !session) return;
    document.dispatchEvent(new Event("anyvia:microphone-start"));
    const capture: Capture = { controller: new AbortController(), frames: [], samples: 0, finishing: false, level: 0, sampledAt: 0 };
    setFeedback({ level: 0, elapsed: 0 });
    current.current = capture; setState("permission"); setMessage(t("shared.microphone.message005"));
    try {
      if (!navigator.mediaDevices?.getUserMedia || !globalThis.AudioWorkletNode) throw Error(t("shared.microphone.message006"));
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false });
      capture.stream = stream;
      if (current.current !== capture) { release(capture); return; }
      const context = new AudioContext(); capture.context = context;
      await context.audioWorklet.addModule(new URL("pcm-capture.js", document.baseURI));
      if (current.current !== capture) { release(capture); return; }
      const source = context.createMediaStreamSource(stream), node = new AudioWorkletNode(context, "anyvia-pcm-capture"), gain = context.createGain(); gain.gain.value = 0;
      capture.source = source; capture.node = node; capture.gain = gain;
      node.port.onmessage = event => {
        if (current.current !== capture || capture.finishing || !(event.data instanceof Float32Array)) return;
        const remaining = Math.max(0, Math.floor(context.sampleRate * 180) - capture.samples);
        const frame = event.data.slice(0, remaining); capture.frames.push(frame); capture.samples += frame.length;
        let energy = 0; for (const sample of frame) energy += sample * sample;
        const measured = frame.length ? Math.sqrt(energy / frame.length) : 0;
        const level = Math.min(100, 180 * Math.sqrt(measured));
        capture.level = level > capture.level ? level : capture.level * .65 + level * .35;
        capture.sampledAt = performance.now();
        if (capture.samples >= context.sampleRate * 180) void finish(capture);
      };
      source.connect(node).connect(gain).connect(context.destination); await context.resume();
      if (current.current !== capture) { release(capture); return; }
      setState("recording"); setMessage(t("shared.microphone.message007"));
      const started = performance.now();
      capture.feedback = setInterval(() => { if (current.current === capture && !capture.finishing) setFeedback({ level: performance.now() - capture.sampledAt > 300 ? 0 : capture.level, elapsed: Math.min(180000, performance.now() - started) }); }, 80);
      capture.timer = setTimeout(() => void finish(capture), 180000);
    } catch (error) {
      release(capture);
      if (current.current === capture) { current.current = null; setState("idle"); setMessage(formatError?.(error) ?? (error instanceof Error ? error.message : t("shared.microphone.message008"))); }
    }
  }
  return <section aria-label={t("shared.microphone.message009")}><div className="action-row">
    {state === "idle" ? <button className="btn" type="button" disabled={disabled || !session} onClick={() => void start()}>{t("shared.microphone.message010")}</button> : null}
    {state === "recording" ? <button className="btn primary" type="button" onClick={() => { if (current.current) void finish(current.current); }}>{t("shared.microphone.message011")}</button> : null}
    {state !== "idle" ? <button className="btn" type="button" onClick={() => { cancel(); setState("idle"); setMessage(t("shared.microphone.message012")); }}>{t("shared.microphone.message013")}</button> : null}
  </div>{state === "recording" && <div aria-label={t("shared.microphone.message014")}>
    <div role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(feedback.level)} aria-label={t("shared.microphone.message016")} style={{ display: "flex", alignItems: "center", gap: 4, height: 52 }}>
      {Array.from({ length: 13 }, (_, index) => <span key={index} style={{ width: 5, height: 4 + feedback.level * (7 - Math.abs(index - 6)) * .06, background: "currentColor", borderRadius: 2 }} />)}
    </div><output>{(feedback.elapsed / 1000).toFixed(1)} / 180 {t("shared.microphone.message015")}</output>
  </div>}<p role="status">{message}</p></section>;
}
