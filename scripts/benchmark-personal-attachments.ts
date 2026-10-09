/** Synthetic, opt-in large workload. Never reads .env or accepts arbitrary database paths. */
import { createCipheriv, createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, renameSync, statfsSync, statSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setImmediate as yieldImmediate } from "node:timers/promises";
import Database from "better-sqlite3";
import { Gateway } from "../apps/gateway/src/gateway.js";
import { createBackup, prepareRestore, verifyBackup } from "../apps/gateway/src/backup.js";
import { assertSafeWritableFile, copyRegularFileNoFollow, ensurePrivateDirectory, finalizeNewPrivateFile, writePrivateFileExclusive } from "../apps/gateway/src/private-fs.js";
import type { PersonalAttachment, PersonalWriteBoundary } from "@anyvia/contracts/types";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const artifactRoot = join(root, "artifacts", "complete-upgrade-attachment-benchmark");
const searchRoot = join(root, "artifacts", "complete-upgrade-search-benchmark");
const GiB = 1024 ** 3, FILES = 10, BYTES = GiB, BLOCK = 64 * 1024;
const owner = "synthetic-attachment-owner-token-0123456789abcdef", source = "synthetic-attachment-source-token-0123456789abcdef";
const phrase = "synthetic search benchmark public fixture recovery phrase";
const api = "/v3/owner/personal/", generatorVersion = "attachment-aes-ctr-public-fixture-v1";
type State = { schemaVersion: 1; syntheticFixture: true; generator: string; searchFixture: string; oracle: string[]; attachments: Array<PersonalAttachment | null>; backup?: string; restored?: string };
type UploadInit = RequestInit & { duplex: "half" };
function check(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
function save(path: string, value: unknown) { writePrivateFileExclusive(path + ".tmp", JSON.stringify(value, null, 2) + "\n"); renameSync(path + ".tmp", path); }
async function prepareFiles(db: Database.Database, from: string, target: string) {
  const database = join(target, "fixture.sqlite");
  check(!existsSync(database), "Prepare never overwrites an existing database");
  writePrivateFileExclusive(database, "");
  await db.backup(database); finalizeNewPrivateFile(database);
  copyRegularFileNoFollow(join(from, "activity-events.jsonl"), join(target, "activity-events.jsonl"));
  writePrivateFileExclusive(join(target, ".env"), "\n");
}
function available(path: string) { const disk = statfsSync(path); return Number(disk.bavail) * Number(disk.bsize); }
function requireDisk(path: string, minimum: number) { check(available(path) >= minimum, `Insufficient free disk: need ${minimum} bytes; no workload started`); }
function directory(base: string, name: string): string {
  check(/^[A-Za-z0-9_-]{1,100}$/.test(name), "Use a fixture directory name, never a path");
  const path = join(base, name); check(existsSync(path), "Fixture directory does not exist"); check(lstatSync(path).isDirectory() && !lstatSync(path).isSymbolicLink(), "Fixture directory must not be a link"); return path;
}
function readState(path: string): State {
  const state = JSON.parse(readFileSync(join(path, "attachment-state.json"), "utf8")) as State;
  check(state.syntheticFixture === true && state.generator === generatorVersion && state.attachments.length === FILES, "Wrong synthetic fixture"); return state;
}
function key(index: number) { return createHash("sha256").update(`${generatorVersion}:public-seed:${index}`).digest(); }
// Upload and oracle generate the same deterministic incompressible stream using different block sizes.
async function* generated(index: number, bytes = BYTES, block = BLOCK, signal?: AbortSignal): AsyncGenerator<Buffer> {
  const cipher = createCipheriv("aes-256-ctr", key(index), Buffer.alloc(16)), zeros = Buffer.alloc(block);
  for (let offset = 0; offset < bytes; offset += block) {
    if (signal?.aborted) throw new Error("Synthetic upload cancelled");
    yield cipher.update(zeros.subarray(0, Math.min(block, bytes - offset))); await yieldImmediate();
  }
  check(cipher.final().length === 0, "Unexpected generator trailer");
}
async function oracle(index: number) {
  const digest = createHash("sha256"); let count = 0;
  for await (const chunk of generated(index, BYTES, 1024 * 1024)) { digest.update(chunk); count += chunk.length; }
  check(count === BYTES, "Oracle byte count mismatch"); return digest.digest("hex");
}
async function consume(response: Response, expected: string, expectedBytes = BYTES) {
  check(response.status === 200 && response.body, `Download returned ${response.status}`);
  check(response.headers.get("content-type") === "application/octet-stream", "Unexpected download MIME");
  check(response.headers.get("cache-control")?.includes("no-store"), "Sensitive download cache policy missing");
  const hash = createHash("sha256"), reader = response.body.getReader(); let bytes = 0;
  try { for (;;) { const value = await reader.read(); if (value.done) break; hash.update(value.value); bytes += value.value.byteLength; } }
  finally { reader.releaseLock(); }
  check(bytes === expectedBytes && hash.digest("hex") === expected, "Independent SHA or byte-count mismatch"); return bytes;
}
async function withGateway<T>(path: string, action: (url: string, request: (path: string, method?: string, body?: unknown) => Promise<Response>, expected: PersonalWriteBoundary) => Promise<T>, restored = false): Promise<T> {
  const gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(path, restored ? "octoooo.sqlite" : "fixture.sqlite"),
    eventLogPath: join(path, restored ? "events.jsonl" : "activity-events.jsonl"), providerInventoryPath: join(root, "devices.yaml"), ownerToken: owner, sourceToken: source,
    pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null });
  try {
    const address = await gateway.start();
    const request = (route: string, method = "GET", body?: unknown) => fetch(address.url + api + route, { method, headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const unlocked = await request("vault", "POST", { action: "unlock", passphrase: phrase }); check(unlocked.ok, `Unlock failed ${unlocked.status}`);
    if (restored) check((await unlocked.json() as { restoreQuarantined: boolean }).restoreQuarantined, "Restored node lost quarantine");
    else await unlocked.arrayBuffer();
    const status = await (await request("vault")).json() as PersonalWriteBoundary;
    const expected: PersonalWriteBoundary = { nodeId: status.nodeId, authorityEpoch: status.authorityEpoch, vaultGeneration: status.vaultGeneration, restrictionSequence: status.restrictionSequence };
    return await action(address.url, request, expected);
  } finally { await gateway.stop(); }
}
function location(item: PersonalAttachment) { return "attachment-content?" + new URLSearchParams({ spaceId: item.spaceId, id: item.id, revision: String(item.revision) }); }
function raw(url: string, item: PersonalAttachment, body?: AsyncIterable<Buffer>, signal?: AbortSignal, expected?: PersonalWriteBoundary): Promise<Response> {
  if(body&&!expected)throw new Error("Benchmark upload requires its captured original boundary");
  return fetch(url + api + location(item), { method: body ? "PUT" : "GET", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "Octoooo-Protocol-Version": "1.1.0", ...(body ? { "X-Anyvia-Personal-Boundary": JSON.stringify(expected) } : {}) }, signal,
    ...(body ? { body: body as unknown as BodyInit, duplex: "half" } : {}) } as UploadInit);
}
function diskUsage(path: string): { files: number; logicalBytes: number; allocatedBytes: number | null } {
  let files = 0, logicalBytes = 0, allocatedBytes = 0, known = true;
  for (const item of readdirSync(path, { withFileTypes: true })) {
    check(!item.isSymbolicLink(), "Unexpected benchmark symlink"); const child = join(path, item.name);
    if (item.isDirectory()) { const nested = diskUsage(child); files += nested.files; logicalBytes += nested.logicalBytes; if (nested.allocatedBytes === null) known = false; else allocatedBytes += nested.allocatedBytes; }
    else { const stat = statSync(child); files++; logicalBytes += stat.size; if (typeof stat.blocks === "number" && stat.blocks > 0) allocatedBytes += stat.blocks * 512; else known = false; }
  }
  return { files, logicalBytes, allocatedBytes: known ? allocatedBytes : null };
}
async function main() {
  const [phase = "--plan", name] = process.argv.slice(2); ensurePrivateDirectory(artifactRoot);
  if (phase === "--prepare-acl-check") {
    const testRoot = join(artifactRoot, `acl-check-${Date.now()}`), from = join(testRoot, "source"), target = join(testRoot, "target");
    ensurePrivateDirectory(from); ensurePrivateDirectory(target);
    writePrivateFileExclusive(join(from, "activity-events.jsonl"), "");
    const db = new Database(":memory:");
    try { db.exec("CREATE TABLE synthetic_test(id INTEGER PRIMARY KEY); INSERT INTO synthetic_test VALUES(1)"); await prepareFiles(db, from, target); } finally { db.close(); }
    save(join(target, "attachment-state.json"), { syntheticFixture: true, aclCheckOnly: true });
    save(join(target, "attachment-state.json"), { syntheticFixture: true, aclCheckOnly: true, replaced: true });
    for (const file of ["fixture.sqlite", "activity-events.jsonl", ".env", "attachment-state.json"]) assertSafeWritableFile(join(target, file));
    console.log(JSON.stringify({ state: "small_prepare_acl_check_only", path: target, privateFiles: 4, tenGiBExecuted: false })); return;
  }
  if (phase === "--self-check") {
    const hashes: string[] = [];
    for (const block of [BLOCK, 1024 * 1024]) { const digest = createHash("sha256"); let bytes = 0; for await (const value of generated(3, 3 * 1024 * 1024 + 7, block)) { digest.update(value); bytes += value.length; } check(bytes === 3 * 1024 * 1024 + 7, "Bounded generator self-check length failed"); hashes.push(digest.digest("hex")); }
    check(hashes[0] === hashes[1], "Oracle/upload block sizes generated different bytes"); console.log(JSON.stringify({ state: "small_generator_self_check_only", bytes: 3 * 1024 * 1024 + 7, sha256: hashes[0], tenGiBExecuted: false })); return;
  }
  if (phase === "--plan") {
    save(join(artifactRoot, "plan.json"), { state: "not_run", generatorVersion, files: FILES, fileBytes: BYTES, plaintextBytes: FILES * BYTES,
      uploadConcurrency: 2, producerBlockBytes: BLOCK, oracleBlockBytes: 1024 * 1024, minimumPrepareFreeBytes: 60 * GiB,
      expectedCiphertextExpansion: "JSON/base64 AEAD frames approximately 4/3, measured not assumed", noPlaintextTemporaryFiles: true,
      host: { platform: process.platform, arch: process.arch, runtime: process.versions, memoryBytes: totalmem(), cpu: cpus()[0]?.model, freeDiskBytes: available(artifactRoot) },
      limitations: ["not the validated 8GiB reference host", "separate workload from 10-reader/3-connection search measurement", "does not validate provider/account/remote-backup behavior"],
      phases: ["prepare", "oracle", "upload", "verify", "faults", "backup", "restore"] }); return;
  }
  check(name, "Explicit fixture directory name is required");
  if (phase === "--prepare") {
    requireDisk(artifactRoot, 60 * GiB); const from = directory(searchRoot, name);
    const manifest = JSON.parse(readFileSync(join(from, "manifest.json"), "utf8")) as { syntheticFixture?: boolean; logicalCurrentRecords?: number; spaces?: number };
    check(manifest.syntheticFixture && manifest.logicalCurrentRecords === 100000 && manifest.spaces === 20, "Full synthetic search fixture required");
    const target = join(artifactRoot, new Date().toISOString().replace(/[:.]/g, "-")); ensurePrivateDirectory(target);
    const db = new Database(join(from, "fixture.sqlite"), { readonly: true, fileMustExist: true });
    try {
      check((db.prepare("SELECT count(*) AS n FROM personal_objects WHERE kind='record' AND state!='deleted'").get() as { n: number }).n === 100000, "Fixture is not 100k current records");
      check((db.prepare("SELECT count(DISTINCT space_id) AS n FROM personal_objects WHERE kind='record' AND state!='deleted'").get() as { n: number }).n === 20, "Fixture is not 20 record scopes");
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='personal_attachments'").get()) check((db.prepare("SELECT count(*) AS n FROM personal_attachments").get() as { n: number }).n === 0, "Source fixture already has attachments; refuse implicit omission");
      await prepareFiles(db, from, target);
    } finally { db.close(); }
    save(join(target, "attachment-state.json"), { schemaVersion: 1, syntheticFixture: true, generator: generatorVersion, searchFixture: name, oracle: [], attachments: Array.from({ length: FILES }, () => null) } satisfies State);
    console.log(JSON.stringify({ prepared: target, dataGeneratedBytes: 0 })); return;
  }
  const path = directory(artifactRoot, name), state = readState(path), started = performance.now();
  const samples: unknown[] = [], peak = { rss: 0, heapUsed: 0, external: 0 };
  const timer = setInterval(() => { const m = process.memoryUsage(); peak.rss = Math.max(peak.rss, m.rss); peak.heapUsed = Math.max(peak.heapUsed, m.heapUsed); peak.external = Math.max(peak.external, m.external); }, 100);
  const report = (sample: unknown) => { samples.push(sample); console.log(JSON.stringify(sample)); };
  let status = "failed", failure: string | undefined;
  try {
    if (phase === "--oracle") {
      for (let index = 0; index < FILES; index++) { const start = performance.now(); state.oracle[index] = await oracle(index); save(join(path, "attachment-state.json"), state); report({ index, independentlyGeneratedBytes: BYTES, oracleSha256: state.oracle[index], elapsedMs: performance.now() - start }); }
    } else if (phase === "--upload") {
      check(state.oracle.length === FILES, "Run the separate oracle phase first"); requireDisk(path, 24 * GiB);
      await withGateway(path, async (url, request, expected) => {
        let next = 0;
        await Promise.all(Array.from({ length: 2 }, async () => { while (next < FILES) {
          const index = next++, start = performance.now(); requireDisk(path, 4 * GiB);
          const prepared = await request("attachments", "POST", { expected, spaceId: "unified", fileName: `synthetic-${index}.bin`, mimeType: "application/octet-stream", byteLength: BYTES, uploadId: `attachment-benchmark-${index}` });
          check(prepared.ok, `Prepare ${index} failed ${prepared.status}`); let item = await prepared.json() as PersonalAttachment; const resumed = item.state === "ready";
          if (!resumed) {
            const body = (async function* () { let produced = 0; for await (const chunk of generated(index)) { produced += chunk.length; yield chunk; if (produced % (64 * 1024 * 1024) === 0) report({ index, producedBytesNotYetAcknowledged: produced }); } })();
            const uploaded = await raw(url, item, body, AbortSignal.timeout(60 * 60 * 1000), expected); check(uploaded.status === 200, `Upload ${index} failed ${uploaded.status}`); item = await uploaded.json() as PersonalAttachment;
          }
          check(item.state === "ready" && item.byteLength === BYTES && item.sha256 === state.oracle[index], `Upload ${index} differs from independent oracle`);
          state.attachments[index] = item; save(join(path, "attachment-state.json"), state); report({ index, plaintextBytes: BYTES, elapsedMs: performance.now() - start, resumedReady: resumed });
        } }));
      });
    } else if (phase === "--verify" || phase === "--restore") {
      check(state.attachments.every(Boolean) && state.oracle.length === FILES, "Ten completed attachments and oracle required");
      let node = path;
      if (phase === "--restore") { check(state.backup, "Run backup first"); requireDisk(path, 24 * GiB); node = join(path, "restored-node"); const restored = prepareRestore(state.backup, node); check(restored.status === "prepared", "Restore preparation failed"); state.restored = node; save(join(path, "attachment-state.json"), state); }
      await withGateway(node, async (url) => { for (let index = 0; index < FILES; index++) { const start = performance.now(); const bytes = await consume(await raw(url, state.attachments[index]!), state.oracle[index]!); report({ index, verifiedBytes: bytes, elapsedMs: performance.now() - start, restored: phase === "--restore" }); } }, phase === "--restore");
    } else if (phase === "--backup") {
      check(state.attachments.every(Boolean), "Ten completed attachments required"); requireDisk(path, 24 * GiB);
      const backup = await createBackup({ DOTENV_CONFIG_PATH: join(path, ".env"), OCTO_DB_PATH: join(path, "fixture.sqlite"), OCTO_EVENT_LOG: join(path, "activity-events.jsonl"), OCTO_BACKUP_DIR: join(path, "backups") }, root);
      check(verifyBackup(backup.backup).status === "verified", "Backup verification failed"); state.backup = backup.backup; save(join(path, "attachment-state.json"), state); report({ backup: backup.backup, verified: true });
    } else if (phase === "--faults") {
      check(state.attachments[0], "Upload dataset before running fault phase");
      await withGateway(path, async (url, request, expected) => {
        const pending: PersonalAttachment[] = []; const controllers = [new AbortController(), new AbortController()]; let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        for (let i = 0; i < 3; i++) { const response = await request("attachments", "POST", { expected, spaceId: "unified", fileName: `fault-${i}.bin`, mimeType: "application/octet-stream", byteLength: 2 * BLOCK, uploadId: `fault-${Date.now()}-${i}` }); check(response.ok, "Fault prepare failed"); pending.push(await response.json() as PersonalAttachment); }
        const producerClosed = [false, false];
        const held = controllers.map((controller, index) => raw(url, pending[index]!, (async function* () { try { yield Buffer.alloc(BLOCK, index); await gate; if (!controller.signal.aborted) yield Buffer.alloc(BLOCK, index); } finally { producerClosed[index] = true; } })(), controller.signal, expected).then(async response => { await response.arrayBuffer(); return response.status; }).catch(() => "transport_aborted"));
        try {
          const observer = new Database(join(path, "fixture.sqlite"), { readonly: true, fileMustExist: true });
          try { const deadline = Date.now() + 10000; while ((observer.prepare("SELECT count(*) AS n FROM personal_attachments WHERE id IN (?,?) AND blob_id IS NOT NULL").get(pending[0]!.id, pending[1]!.id) as { n: number }).n !== 2) { check(Date.now() < deadline, "Two real uploads did not start"); await new Promise(resolve => setTimeout(resolve, 20)); } } finally { observer.close(); }
          const third = await raw(url, pending[2]!, generated(100, 2 * BLOCK), undefined, expected); check(third.status === 429, `Third upload was not rejected: ${third.status}`); await third.arrayBuffer();
          const locked = await request("vault", "POST", { action: "lock" }); check(locked.ok, "Fault lock failed");
          controllers.forEach(controller => controller.abort()); release(); const outcomes = await Promise.all(held); check(outcomes.every(value => value !== 200), "Locked upload completed");
          const deadline = Date.now() + 5000; while (!producerClosed.every(Boolean)) { check(Date.now() < deadline, "Cancelled upload producer was not released"); await new Promise(resolve => setTimeout(resolve, 20)); }
          report({ fault: "two_uploads_third_rejected_then_lock_cancel", outcomes, thirdStatus: 429, producerClosed, serverStalledSocketClosure: "covered separately by Node/Fastify regression; client abort is not proof" });
        } finally { controllers.forEach(controller => controller.abort()); release(); await Promise.all(held); }
        await new Promise(resolve => setTimeout(resolve, 1100)); check((await request("vault", "POST", { action: "unlock", passphrase: phrase })).ok, "Fault unlock failed");
        const response = await raw(url, state.attachments[0]!); check(response.ok && response.body, "Fault download start failed");
        const reader = response.body.getReader(); let received = (await reader.read()).value?.byteLength ?? 0, interrupted = false;
        check((await request("vault", "POST", { action: "lock" })).ok, "Download lock failed");
        try { for (;;) { const part = await reader.read(); if (part.done) break; received += part.value.byteLength; } } catch { interrupted = true; } finally { reader.releaseLock(); }
        check(interrupted && received < BYTES, "Locked download was not interrupted before completion"); report({ fault: "lock_download", bytesAlreadyDelivered: received, interrupted });
      });
    } else throw new Error("Unknown phase");
    status = "passed_stage_only";
  } catch (error) { failure = String(error); throw error; }
  finally {
    clearInterval(timer); save(join(path, `${phase.slice(2)}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`), { phase, status, failure, elapsedMs: performance.now() - started, peak,
      memoryLimitClaim: "observed whole-process values, not a hard allocation guarantee", resourceUsage: process.resourceUsage(), samples, disk: diskUsage(path), fixturePlaintextTargetBytes: FILES * BYTES,
      reference8GiBValidated: false, jointSearchLoadValidated: false, fullW03Acceptance: false });
  }
}
await main();
