import { createRequestId } from "@anyvia/client";
import { t } from "../shared/i18n.js";
import type { PresentationClient } from "@anyvia/client/presentation";
import type { SpeechJob } from "@anyvia/contracts/resources";
interface Playing {
  id?: string; generation: number; started: boolean; abort: AbortController;
  audio?: HTMLAudioElement; url?: string; lease?: ReturnType<typeof setInterval>; renew?: ReturnType<typeof setInterval>;
  expires: number; deadline: number;
}
/** Owns local media only. Stopping never cancels an Agent task. */
export class SpeechPlayback {
  private active: Playing | null = null;
  private generation = 0;
  constructor(private readonly api: PresentationClient, private readonly notice: (message: string) => void,
    private readonly time: (audio: HTMLAudioElement | null, job: string | null) => void = () => {}) {}
  stop(reason: "cancelled" | "done" | "playback_unknown" = "cancelled"): void {
    const active = this.active; this.active = null;
    if (!active) return;
    active.abort.abort(); clearInterval(active.lease); clearInterval(active.renew);
    if (active.audio) { active.audio.onended = null; active.audio.onerror = null; active.audio.pause(); active.audio.removeAttribute("src"); active.audio.load(); }
    if (active.url) URL.revokeObjectURL(active.url); this.time(null, null);
    if (active.id) void (active.started ? this.api.playback(active.id, reason) : this.api.cancel(active.id)).catch(() => undefined);
  }
  async preview(): Promise<void> {
    await this.begin(generation => this.api.preview(createRequestId().replaceAll("-", ""), generation, AbortSignal.timeout(25000)));
  }
  async reference(reference: string, intent: "manual" | "auto" = "manual", nonce = createRequestId().replaceAll("-", "")): Promise<void> {
    await this.begin(generation => this.api.create(reference, nonce, generation, intent, AbortSignal.timeout(25000)), intent === "auto" ? 1 : undefined);
  }
  async existing(job: string, generation: number): Promise<void> { await this.begin(() => this.api.job(job, AbortSignal.timeout(25000)), generation); }
  private async begin(create: (generation: number) => Promise<SpeechJob>, fixedGeneration?: number): Promise<void> {
    this.stop(); if (document.hidden) return;
    const active: Playing = { generation: fixedGeneration ?? ++this.generation, started: false, abort: new AbortController(), expires: 0, deadline: 0 };
    this.active = active; this.notice(t("presentation.playback.message001"));
    const current = () => this.active === active && !active.abort.signal.aborted && !document.hidden;
    try {
      const job = await create(active.generation); active.id = job.id;
      if (!current()) { await this.api.cancel(job.id).catch(() => undefined); return; }
      let state = job;
      for (let attempt = 0; state.state !== "ready"; attempt++) {
        if (!["queued", "submitting"].includes(state.state)) throw Error(state.error ?? state.state);
        if (attempt >= 60) throw Error(t("presentation.playback.message002"));
        await new Promise<void>((resolve, reject) => {
          const cancel = () => { clearTimeout(timer); reject(Error(t("presentation.playback.message003"))); };
          const timer = setTimeout(() => { active.abort.signal.removeEventListener("abort", cancel); resolve(); }, 400);
          active.abort.signal.addEventListener("abort", cancel, { once: true });
        });
        if (!current()) return;
        state = await this.api.job(job.id, active.abort.signal);
      }
      const blob = await this.api.audio(job.id, active.abort.signal); if (!current()) return;
      const marker = `anyvia.speech-start:${this.api.device.url("/")}:${job.id}:${active.generation}`;
      if (sessionStorage.getItem(marker)) throw Error(t("presentation.playback.message004"));
      sessionStorage.setItem(marker, "attempted");
      const permit = await this.api.start(job.id, active.generation);
      if (!current()) { await this.api.cancel(job.id).catch(() => undefined); return; }
      if (!permit.may_play || !permit.fence_id || permit.expires_at === null) throw Error(t("presentation.playback.message005"));
      active.started = true;
      const updateLease = (expires: number) => {
        active.expires = Math.min(expires, Date.now() + 5000);
        active.deadline = performance.now() + Math.max(0, Math.min(5000, active.expires - Date.now()));
      };
      updateLease(permit.expires_at);
      if (active.expires <= Date.now()) throw Error(t("presentation.playback.message006"));
      active.url = URL.createObjectURL(blob); const audio = new Audio(active.url); active.audio = audio;
      audio.onended = () => { if (current()) { this.stop("done"); this.notice(t("presentation.playback.message007")); } };
      audio.onerror = () => { if (current()) { this.stop("playback_unknown"); this.notice(t("presentation.playback.message008")); } };
      active.lease = setInterval(() => {
        if (this.active === active && (!current() || Date.now() >= active.expires || performance.now() >= active.deadline)) {
          this.stop("cancelled"); this.notice(t("presentation.playback.message009"));
        }
      }, 100);
      await audio.play(); if (!current()) return;
      this.notice(t("presentation.playback.message010")); this.time(audio, job.id);
      await this.api.playback(job.id, "playing"); if (!current()) return;
      let renewing = false;
      active.renew = setInterval(() => {
        if (renewing || !current()) return;
        renewing = true;
        void this.api.renew(job.id, permit.fence_id!).then(renewal => {
          if (!current()) return;
          if (renewal.fence_id !== permit.fence_id) throw Error(t("presentation.playback.message011"));
          updateLease(renewal.expires_at);
        }).catch(() => { if (current()) { this.stop("playback_unknown"); this.notice(t("presentation.playback.message012")); } }).finally(() => { renewing = false; });
      }, 2500);
    } catch (error) {
      if (this.active === active) { this.stop(active.started ? "playback_unknown" : "cancelled"); this.notice(error instanceof Error ? error.message : t("presentation.playback.message013")); }
    }
  }
}
