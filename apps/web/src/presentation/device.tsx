import { t } from "../shared/i18n.js";
import { useEffect, useRef, useState } from "react";
import type { DeviceClient } from "@anyvia/client";
import type { DeviceSession } from "@anyvia/client/session";
import { PresentationClient } from "@anyvia/client/presentation";
import type { PresentationBootstrap, PresentationSpeech, SpriteManifest } from "@anyvia/contracts/resources";
import { SpeechPlayback } from "./playback.js";

function Avatar({ api, boot, playing }: { api: PresentationClient; boot: PresentationBootstrap; playing: { audio: HTMLAudioElement; job: string } | null }) {
  const canvas = useRef<HTMLCanvasElement>(null), [loaded, setLoaded] = useState<{ manifest: SpriteManifest; images: Map<string, ImageBitmap> } | null>(null), [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController(), images = new Map<string, ImageBitmap>(); let live = true; setLoaded(null); setError("");
    async function load() {
      if (!boot.avatar.effective_enabled || !boot.avatar.id) return;
      const manifest = await api.manifest(boot.avatar.id, abort.signal);
      if (manifest.id !== boot.avatar.id || manifest.version !== boot.avatar.version) throw Error(t("presentation.device.message001"));
      for (const asset of manifest.assets) {
        if (!/\.(png|webp)$/.test(asset.path)) continue;
        const blob = await api.image(boot.avatar.id, asset, abort.signal);
        const image = await createImageBitmap(blob);
        if (!live) { image.close(); return; }
        if (image.width !== asset.w || image.height !== asset.h) { image.close(); throw Error(t("presentation.device.message002")); }
        images.set(asset.path, image);
      }
      if (live) setLoaded({ manifest, images });
    }
    void load().catch(error => { if (live) { setError(error instanceof Error ? error.message : t("presentation.device.message003")); for (const image of images.values()) image.close(); images.clear(); } });
    return () => { live = false; abort.abort(); for (const image of images.values()) image.close(); images.clear(); };
  }, [api, boot.avatar.id, boot.avatar.version, boot.avatar.effective_enabled]);
  useEffect(() => {
    let live = true, frame = 0, envelope: { hop_ms: number; values: number[] } | null = null;
    if (playing) void api.envelope(playing.job).then(value => { if (live) envelope = value; }).catch(() => undefined);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    function draw() {
      const target = canvas.current, context = target?.getContext("2d");
      if (!live || !target || !context || !loaded) return;
      const { manifest, images } = loaded; let state = "idle";
      if (playing && !playing.audio.paused && envelope && !reduced.matches) {
        const energy = envelope.values[Math.min(envelope.values.length - 1, Math.floor(playing.audio.currentTime * 1000 / envelope.hop_ms))] ?? 0;
        state = energy > .18 ? "mouth_open" : energy > .06 ? "mouth_half" : "mouth_closed";
      }
      const pose = manifest.states[state], path = pose?.fallback === "image" ? pose.asset : manifest.poster;
      context.clearRect(0, 0, target.width, target.height);
      const image = images.get(path); if (image) context.drawImage(image, 0, 0, target.width, target.height);
      target.dataset.pose = state;
      if (playing) frame = requestAnimationFrame(draw);
    }
    draw(); return () => { live = false; cancelAnimationFrame(frame); };
  }, [api, loaded, playing]);
  return <section aria-label={t("presentation.device.message004")}>{loaded ? <canvas role="img" ref={canvas} width={loaded.manifest.canvas.w} height={loaded.manifest.canvas.h} className="presentation-avatar" aria-label={t("presentation.device.message005")} /> : null}<p role="status">{error}</p></section>;
}
const reason: Record<string, string> = { ready: t("presentation.device.message006"), disabled: t("presentation.device.message007"), not_configured: t("presentation.device.message008"), device_inactive: t("presentation.device.message009"), presentation_silent: t("presentation.device.message010"), profile_use_denied: t("presentation.device.message011"), egress_denied: t("presentation.device.message012"), budget_exhausted: t("presentation.device.message013"), platform_blocked: t("presentation.device.message014"), quiet_hours: t("presentation.device.message015") };
export function DevicePresentation({ client, session, settings }: { client: DeviceClient; session: DeviceSession | null; settings: boolean }) {
  const [api] = useState(() => new PresentationClient(client));
  const [boot, setBoot] = useState<PresentationBootstrap | null>(null), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false), [refreshKey, setRefreshKey] = useState(0);
  const [pending, setPending] = useState<{ field: string; value: boolean } | null>(null);
  const [playing, setPlaying] = useState<{ audio: HTMLAudioElement; job: string } | null>(null);
  const [playback] = useState(() => new SpeechPlayback(api, setNotice, (audio, job) => setPlaying(audio && job ? { audio, job } : null)));
  const epoch = useRef(0), flight = useRef(false);
  useEffect(() => {
    let live = true, initialized = false; const queue: PresentationSpeech[] = [], baseline = new Set<string>(), seen = new Set<string>();
    const generation = epoch.current;
    const stop = () => { if (document.hidden) playback.stop(); };
    const bargeIn = () => playback.stop();
    const speakActivity = (event: Event) => {
      const id: unknown = (event as CustomEvent<{ id?: unknown }>).detail?.id; if (typeof id !== "string") return;
      void api.references().then(async refs => {
        if (!live || epoch.current !== generation) return;
        const selected = refs.find(ref => ref.origin.kind === "attention" ? ref.origin.activity_id === id : ref.origin.kind === "assistant_reply" && (ref.origin.activity_ids?.includes(id) || ref.origin.activities?.some(activity => activity.id === id)));
        if (!selected) throw Error(t("presentation.device.message016")); await playback.reference(selected.opaque_ref);
      }).catch(error => { if (live) setNotice(error instanceof Error ? error.message : t("presentation.device.message017")); });
    };
    document.addEventListener("anyvia:speak-activity", speakActivity);
    document.addEventListener("visibilitychange", stop); document.addEventListener("anyvia:microphone-start", bargeIn);
    async function incoming(message: PresentationSpeech) {
      if (!live || document.hidden) return;
      if (!initialized) { if (queue.length < 64) queue.push(message); return; }
      const current = await api.bootstrap();
      if (!live || epoch.current !== generation || document.hidden || !current.tts.desired_enabled || message.generation !== current.generation) return;
      setBoot(current);
      if (message.intent === "hitl") {
        if (baseline.has(message.job_id)) return;
        baseline.add(message.job_id); await playback.existing(message.job_id, message.client_generation);
      } else {
        const key = `${message.origin.conversation}:${message.origin.turn}:${message.origin.result_kind}`;
        if (seen.has(key)) return; seen.add(key);
        const nonce = `${message.origin.result_kind === "action_result" ? "ax" : "ar"}${message.origin.turn.replaceAll("-", "")}`.slice(0, 80);
        await playback.reference(message.opaque_ref, "auto", nonce);
      }
    }
    const detach = session?.onPresentation(message => { void incoming(message).catch(error => { if (live) setNotice(error instanceof Error ? error.message : t("presentation.device.message018")); }); });
    void Promise.all([api.bootstrap(), api.jobs()]).then(async ([current, jobs]) => {
      if (!live) return;
      setBoot(current); const pending = new Set(queue.filter(message => message.intent === "hitl").map(message => message.job_id));
      for (const job of jobs) if (!pending.has(job.id)) baseline.add(job.id);
      initialized = true;
      for (const message of queue.splice(0)) { if (live) await incoming(message); }
    }).catch(error => { if (live) { setBoot(null); setNotice(error instanceof Error ? error.message : t("presentation.device.message019")); } });
    return () => { live = false; epoch.current++; detach?.(); document.removeEventListener("anyvia:speak-activity", speakActivity); document.removeEventListener("visibilitychange", stop); document.removeEventListener("anyvia:microphone-start", bargeIn); playback.stop(); };
  }, [api, session, playback, refreshKey]);
  async function toggle(field: "desired_tts" | "desired_avatar", value: boolean) {
    if (flight.current) return;
    flight.current = true; setBusy(true); setPending({ field, value }); const generation = epoch.current;
    if (field === "desired_tts" && !value) playback.stop();
    try {
      const prefs = await api.preferences(); if (generation !== epoch.current) return;
      await api.patchPreferences({ expected_revision: prefs.revision, [field]: value });
      const current = await api.bootstrap(); if (generation === epoch.current) setBoot(current);
    } catch (error) { if (generation === epoch.current) setNotice(error instanceof Error ? error.message : t("presentation.device.message020")); }
    finally { if (generation === epoch.current) { flight.current = false; setBusy(false); setPending(null); } }
  }
  async function latest() {
    const generation = epoch.current;
    try { const refs = await api.references(); if (generation !== epoch.current) return; if (!refs[0]) throw Error(t("presentation.device.message021")); await playback.reference(refs[0].opaque_ref); }
    catch (error) { if (generation === epoch.current) setNotice(error instanceof Error ? error.message : t("presentation.device.message022")); }
  }
  return <section aria-label={t("presentation.device.message023")}>
    {settings ? <><h2>{t("presentation.device.message024")}</h2><p>{t("presentation.device.message025")}</p>
      <button className="btn" disabled={busy} onClick={() => { playback.stop(); setRefreshKey(value => value + 1); }}>{t("presentation.device.message026")}</button>
      {boot ? <><p>{t("presentation.device.message027")}{reason[boot.tts.reason] ?? boot.tts.reason}{t("presentation.device.message028")}{reason[boot.avatar.reason] ?? boot.avatar.reason}</p>
        <label><input type="checkbox" checked={pending?.field === "desired_tts" ? pending.value : boot.tts.desired_enabled} disabled={busy || !boot.preferences_writable} onChange={event => void toggle("desired_tts", event.target.checked)} />{t("presentation.device.message029")}</label>
        <label><input type="checkbox" checked={pending?.field === "desired_avatar" ? pending.value : boot.avatar.desired_enabled} disabled={busy || !boot.preferences_writable} onChange={event => void toggle("desired_avatar", event.target.checked)} />{t("presentation.device.message030")}</label>
        {!boot.preferences_writable ? <p>{t("presentation.device.message031")}</p> : null}
        <div className="action-row"><button className="btn" disabled={!boot.tts.configured} onClick={() => void playback.preview()}>{t("presentation.device.message032")}</button><button className="btn" disabled={!boot.tts.effective_enabled} onClick={() => void latest()}>{t("presentation.device.message033")}</button></div></> : null}</> : null}
    {boot?.avatar.effective_enabled ? <Avatar api={api} boot={boot} playing={playing} /> : null}
    {notice ? <p role="status">{notice}</p> : null}{playing || notice.includes(t("presentation.device.message034")) ? <button className="btn" onClick={() => { playback.stop(); setNotice(t("presentation.device.message035")); }}>{t("presentation.device.message036")}</button> : null}
  </section>;
}
