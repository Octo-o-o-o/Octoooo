import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { PairingRequests } from "../apps/gateway/src/modules/identity/application/pairing-request.js";
import { Store } from "../src/store.js";
import { EventJournal } from "../src/events.js";

it("pairing and its audit commit together; failed audit can be retried without an orphan challenge", () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-pairing-transaction-"));
  const store = new Store(join(directory, "gateway.sqlite"));
  try {
    const journal = new EventJournal(store, join(directory, "events.jsonl"));
    const pairing = new PairingRequests(store, journal, () => "123456", 60_000);
    const input = { device_id: "transaction-device", label: "Pairing transaction", requested_protocol_version: null, requested_capabilities: null, requested_profile: null };
    const append = vi.spyOn(store, "appendEvent").mockImplementationOnce(() => { throw new Error("injected audit failure"); });
    expect(() => pairing.create(input)).toThrow("injected audit failure");
    expect(store.getPairing("123456")).toBeNull();
    expect(store.listEvents()).toHaveLength(0);
    append.mockRestore();
    const result = pairing.create(input);
    expect(store.getPairing("123456")).toEqual(result.challenge);
    expect(store.listEvents()).toHaveLength(1);
    expect(readFileSync(join(directory, "events.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line).event_id)).toEqual([result.event.event_id]);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});
