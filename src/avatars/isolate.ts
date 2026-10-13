import { Worker } from "node:worker_threads";
import { ClientError } from "../client-error.js";
import { inspectSpritePack, type SpriteManifest } from "./inspect-pack.js";

export interface IsolatedPack {
  manifest: SpriteManifest;
  files: Array<{ name: string; data: Buffer }>;
}

export function isolationWorkerOptions(): { env: Record<string, never>; resourceLimits: { maxOldGenerationSizeMb: number } } {
  return { env: {}, resourceLimits: { maxOldGenerationSizeMb: 96 } };
}

export function inspectIsolated(bytes: Buffer): Promise<IsolatedPack> {
  const options = isolationWorkerOptions();
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./inspect-worker.ts", import.meta.url), {
      workerData: bytes,
      env: options.env,
      resourceLimits: options.resourceLimits,
      execArgv: ["--import", "tsx"],
    });
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new ClientError("解码超时"));
    }, 2000);
    worker.once("message", (message: { ok: boolean; manifest?: SpriteManifest; files?: Array<{ name: string; data: Uint8Array }>; message?: string }) => {
      clearTimeout(timer);
      void worker.terminate();
      if (message.ok && message.manifest && message.files) {
        resolve({
          manifest: message.manifest,
          files: message.files.map((file) => ({ name: file.name, data: Buffer.from(file.data) })),
        });
      } else reject(new ClientError(message.message ?? "解码失败"));
    });
    worker.once("error", () => {
      clearTimeout(timer);
      reject(new ClientError("解码进程失败"));
    });
  });
}

export function inspectInProcess(bytes: Buffer): SpriteManifest {
  return inspectSpritePack(bytes);
}
