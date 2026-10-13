import { parentPort, workerData } from "node:worker_threads";
import { ClientError } from "../client-error.js";
import { openSpritePack } from "./inspect-pack.js";

try {
  const opened = openSpritePack(Buffer.from(workerData as Uint8Array));
  parentPort?.postMessage({ ok: true, manifest: opened.manifest, files: opened.files });
} catch (error) {
  parentPort?.postMessage({ ok: false, message: error instanceof ClientError ? error.message : "解码失败" });
}
