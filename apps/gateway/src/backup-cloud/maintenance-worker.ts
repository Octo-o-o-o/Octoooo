import { parentPort, workerData } from "node:worker_threads";
import { hashRegularFileNoFollow } from "../private-fs.js";
import { verifyBackup, prepareRestore } from "../backup.js";
import type { BackupMaintenance } from "./maintenance.js";

const operation = workerData as BackupMaintenance;
try {
  const value = operation.kind === "hash" ? hashRegularFileNoFollow(operation.path)
    : operation.kind === "verify" ? verifyBackup(operation.path)
    : prepareRestore(operation.path, operation.destination, operation.restrictionSequence);
  parentPort!.postMessage({ ok: true, value });
} catch { parentPort!.postMessage({ ok: false }); }
