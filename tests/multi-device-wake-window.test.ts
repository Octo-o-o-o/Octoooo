import { test, expect } from "vitest";
import { ExecutionServer } from "../apps/gateway/src/adapters/host-transport/server.js";

test("a held targeted node response allows its siblings to progress, with four polls per tenant and isolated failures", async () => {
  let release!: () => void, fastReady!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; }), ready = new Promise<void>(resolve => { fastReady = resolve; });
  const requested: string[] = [], closed: string[] = []; let active = 0, maximum = 0, fast = 0;
  const dependencies = {
    delivery: {
      windows: async (_scope: unknown, connections: unknown[]) => connections.map(() => ({ active: true, pending: true, prepares: [] })),
      poll: async (_scope: unknown, node: string) => {
        requested.push(node); active++; maximum = Math.max(maximum, active);
        try {
          if (node === "node-0") await held;
          else { await Promise.resolve(); if (node === "node-3") throw new Error("one node read rejected"); }
          return [];
        } finally { active--; if (["node-1", "node-2", "node-3"].includes(node) && ++fast === 3) fastReady(); }
      },
    },
  } as unknown as ConstructorParameters<typeof ExecutionServer>[1];
  const server = new ExecutionServer({} as ConstructorParameters<typeof ExecutionServer>[0], dependencies);
  const state = server as unknown as { connections: Map<string, unknown>; nodeWakeups: Map<string, Set<string>>; nextConnectionScan: number; pump(): Promise<void> };
  const nodes = Array.from({ length: 6 }, (_, index) => `node-${index}`);
  for (const node of nodes) state.connections.set(`tenant-a:${node}`, { identity: { tenant: "tenant-a", node }, epoch: "1", stream: `stream-${node}`, cursor: "0", socket: { bufferedAmount: 0, send: () => { throw new Error("No effect body expected"); }, close: () => { closed.push(node); } } });
  state.nodeWakeups.set("tenant-a", new Set(nodes)); state.nextConnectionScan = Infinity;
  const pumping = state.pump(); let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([ready, new Promise<void>((_, reject) => { deadline = setTimeout(() => reject(new Error("Other nodes waited behind the held response")), 5000); })]);
    expect(requested).toEqual(nodes.slice(0, 4));
    expect(closed).toEqual(["node-3"]);
    expect(maximum).toBe(4);
    release(); await pumping;
    expect(requested).toEqual(nodes);
    expect(maximum).toBe(4);
    expect(active).toBe(0);
  } finally { clearTimeout(deadline); release(); await pumping; await server.stop(); }
}, 10000);
