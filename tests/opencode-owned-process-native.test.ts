import { nativeOpenCodeSupported } from "./helpers/native-provider-binaries.js";
import { expect, test } from "vitest";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OwnedOpenCodeProcesses, pinnedOpenCodeForHost } from "../apps/gateway/src/adapters/opencode-owned-process.js";
import { openCodeTestBinary } from "./helpers/native-provider-binaries.js";

test.skipIf(!nativeOpenCodeSupported)("official OpenCode diagnostic verifies the host binary and schema, then retires its child", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "anyvia-opencode-diagnostic-")));
  const runtime = new OwnedOpenCodeProcesses({ root, executable: openCodeTestBinary() });
  const identity = { nodeId: "test-node", connectionId: "test-connection", instanceId: "test-instance", accountBindingId: "test-account", hostId: "test-host", profileId: "test-profile" };
  try {
    const result = await runtime.diagnose(identity, AbortSignal.timeout(45_000));
    expect(result).toMatchObject({ ...pinnedOpenCodeForHost(), account: "unknown", healthObserved: true, denyConfigurationObserved: true, taskRoundtrip: "not_run", policy: { readOnly: null, toolsDisabled: null, networkDisabled: null } });
    expect(runtime.observe(identity.connectionId, identity.instanceId)).toBe("stopped");
    await expect(runtime.diagnose({ ...identity, instanceId: "cancelled-instance" }, AbortSignal.abort())).rejects.toThrow("cancelled");
    expect(runtime.observe(identity.connectionId, "cancelled-instance")).toBe("stopped");
    expect(() => pinnedOpenCodeForHost("darwin", "x64")).toThrow("not independently verified");
  } finally {
    await runtime.dispose();
    rmSync(root, { recursive: true, force: true });
  }
});
