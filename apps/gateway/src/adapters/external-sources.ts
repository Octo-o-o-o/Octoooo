import { readFileSync, lstatSync } from "node:fs";
import { httpSource, type SourceInstance, type SourceBatch } from "@anyvia/connector-api/source-http";
import { controlObject, controlText } from "../modules/agent-input/domain/commands.js";

interface SourcePin { instance: SourceInstance; endpoint: string; token: string; intervalMs: number }
export interface SourceSink {
  enabled(id: string): boolean;
  revision(id: string): number;
  accept(instance: SourceInstance, batch: SourceBatch): void;
  failed(instance: SourceInstance): void;
}
/** Startup allowlist; no Owner/device payload may add a remote URL, secret, or data namespace. */
export class ExternalSources {
  readonly #pins: SourcePin[] = [];
  constructor(value: unknown, env: NodeJS.ProcessEnv) {
    if (!Array.isArray(value) || value.length > 32) throw new Error("Source allowlist must contain at most 32 entries");
    for (const raw of value) {
      const row = controlObject(raw, ["instance", "endpoint", "tokenEnv", "intervalMs"]);
      const endpoint = controlText(row.endpoint, 2048), tokenEnv = controlText(row.tokenEnv, 128);
      const token = env[tokenEnv], intervalMs = row.intervalMs ?? 30_000;
      if (!/^ANYVIA_SOURCE_[A-Z0-9_]+_TOKEN$/.test(tokenEnv) || !token || token.length < 32
        || [env.OCTO_OWNER_TOKEN, env.OCTO_SOURCE_TOKEN, ...this.#pins.map(pin => pin.token)].includes(token)
        || typeof intervalMs !== "number" || !Number.isSafeInteger(intervalMs) || intervalMs < 1000 || intervalMs > 300_000) throw new Error("Invalid source pin credential or interval");
      const instance = structuredClone(row.instance) as SourceInstance;
      const probe = httpSource(instance, { endpoint, token }); void probe.stop();
      if (this.#pins.some(pin => pin.instance.id === instance.id || JSON.stringify(pin.instance.identity) === JSON.stringify(instance.identity))) throw new Error("Duplicate source pin");
      this.#pins.push({ instance, endpoint, token, intervalMs });
    }
  }
  static fromFile(path: string | undefined, env: NodeJS.ProcessEnv): ExternalSources | undefined {
    if (!path) return undefined;
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 65536 || (info.mode & 0o022) !== 0) throw new Error("Source allowlist must be a bounded private configuration file");
    return new ExternalSources(JSON.parse(readFileSync(path, "utf8")), env);
  }
  start(sink: SourceSink): { stop(): Promise<void> } {
    let stopped = false;
    const workers = this.#pins.map(pin => {
      const client = httpSource(pin.instance, { endpoint: pin.endpoint, token: pin.token });
      let timer: ReturnType<typeof setTimeout> | undefined;
      let flight: Promise<void> | undefined;
      const tick = async (): Promise<void> => {
        const revision = sink.revision(pin.instance.identity.source_id);
        try {
          if (!sink.enabled(pin.instance.identity.source_id)) return;
          const batch = await client.sample();
          if (!stopped && sink.enabled(pin.instance.identity.source_id) && revision === sink.revision(pin.instance.identity.source_id)) sink.accept(pin.instance, batch);
        } catch { if (!stopped && sink.enabled(pin.instance.identity.source_id) && revision === sink.revision(pin.instance.identity.source_id)) sink.failed(pin.instance); }
        finally { if (!stopped) { timer = setTimeout(run, pin.intervalMs); timer.unref(); } }
      };
      const run = () => { flight = tick(); }; run();
      return { async stop() { clearTimeout(timer); await client.stop(); await flight; } };
    });
    return { async stop() { stopped = true; await Promise.all(workers.map(worker => worker.stop())); } };
  }
  toJSON(): object { return { registrations: this.#pins.length }; }
}
