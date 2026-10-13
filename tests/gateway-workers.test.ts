import { expect, it } from "vitest";
import { GatewayWorkers } from "../apps/gateway/src/gateway/workers.js";

it("drains every registered owner once after a partial start failure and permits explicit restart after drain", async () => {
  const events: string[] = [], failure = new Error("startup"), stopFailure = new Error("shutdown");
  let release!: () => void;
  const waiting = new Promise<void>(done => { release = done; });
  const registry = new GatewayWorkers([
    { name: "first", phase: "before-ready", start: () => { events.push("start-first"); }, stopOrder: 2, stop: () => { events.push("stop-first"); throw stopFailure; } },
    { name: "second", phase: "before-ready", start: () => { throw failure; }, stopOrder: 1, stop: async () => { events.push("stop-second"); await waiting; } },
    { name: "constructed", phase: "ready", start: () => { events.push("unexpected-start"); }, stopOrder: 3, stop: () => { events.push("stop-constructed"); } },
  ]);
  registry.begin(); await expect(registry.start("before-ready")).rejects.toBe(failure);
  const stopping = registry.stop(); expect(registry.stop()).toBe(stopping);
  expect(() => registry.begin()).toThrow("still draining"); await expect(registry.start("ready")).rejects.toThrow("stopping");
  release(); expect(await stopping).toEqual([stopFailure]);
  expect(events).toEqual(["start-first", "stop-second", "stop-first", "stop-constructed"]);
  registry.begin(); await registry.start("ready"); expect(events.at(-1)).toBe("unexpected-start");
});
