import { test, expect } from "vitest";
import { SchedulerCoordinator } from "../apps/gateway/src/modules/execution/application/scheduler-coordinator.js";
import { executionFixture, fixtureTime } from "./multi-device-fixture.js";

test("A08 live scheduler scan leases elect one worker and expire without authorizing any original effect", async () => {
  const f = await executionFixture(); let now = fixtureTime;
  const first = new SchedulerCoordinator(f.database, "worker-one", () => now), second = new SchedulerCoordinator(f.database, "worker-two", () => now);
  try {
    await first.owns("tenant-a"); await second.owns("tenant-a"); now += 2001;
    const elected = await Promise.all([first.owns("tenant-a"), second.owns("tenant-a")]); expect(elected.filter(Boolean)).toHaveLength(1);
    const survivor = elected[0] ? second : first; now += 8001; expect(await survivor.owns("tenant-a")).toBe(true);
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_attempts").get()).toEqual({ n: 0 });
  } finally { await first.stop(); await second.stop(); await f.close(); }
});
