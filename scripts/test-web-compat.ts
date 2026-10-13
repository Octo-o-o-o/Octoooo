import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { testReactDelivery } from "./test-delivery-react.js";

const root = resolve(import.meta.dirname, "..");
assert(process.argv[2], "Usage: tsx scripts/test-web-compat.ts <supported-gateway-source-checkout> [evidence-directory]");
const previous = resolve(process.argv[2]), evidence = resolve(process.argv[3] ?? join(root, "artifacts/web-compat"));
assert(previous !== root, "Compatibility requires a separate previous Gateway source checkout");
const gatewayEntry = join(previous, "src/gateway.ts"), inventory = join(previous, "devices.yaml");
const gatewayHash = createHash("sha256").update(readFileSync(gatewayEntry)).digest("hex");
const directory = mkdtempSync(join(tmpdir(), "anyvia-owned-web-compat-"));
mkdirSync(evidence, { recursive: true });
let passed = false;
try {
  symlinkSync(join(root, "apps/web/dist"), join(directory, "web"), "dir");
  await testReactDelivery(directory, evidence, { gatewayEntry, inventory });
  passed = true;
} finally {
  writeFileSync(join(evidence, "compatibility.json"), JSON.stringify({ passed, gatewaySource: previous, gatewayEntrySha256: gatewayHash,
    web: "current independently built Device Web and Owner Console", nativeAgent: "owned loopback protocol fixture", realProvider: false }, null, 2) + "\n");
  rmSync(directory, { recursive: true, force: true });
}
