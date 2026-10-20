import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { writePrivateFileExclusive } from "../src/private-fs.js";
import { backupMaintenance } from "../apps/gateway/src/backup-cloud/maintenance.js";

it("closed backup maintenance keeps the caller responsive and cancellation preserves its source", async () => {
  const root = mkdtempSync(join(tmpdir(), "backup-maintenance-")), path = join(root, "synthetic");
  const bytes = Buffer.alloc(8 * 1024 * 1024, 37); writePrivateFileExclusive(path, bytes);
  let ticks = 0; const timer = setInterval(() => { ticks++; }, 2);
  try {
    const result = await backupMaintenance<{ bytes: number; sha256: string }>({ kind: "hash", path }, AbortSignal.timeout(10000));
    expect(result).toEqual({ bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    expect(ticks).toBeGreaterThan(0);
    const abort = new AbortController();
    const interrupted = backupMaintenance({ kind: "hash", path }, abort.signal);
    const rejected = expect(interrupted).rejects.toThrow("cancelled"); abort.abort(); await rejected;
    expect(await backupMaintenance({ kind: "hash", path }, AbortSignal.timeout(10000))).toEqual(result);
  } finally { clearInterval(timer); rmSync(root, { recursive: true, force: true }); }
});
