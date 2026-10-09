/** Synthetic benchmark only. Never opens user-selected paths, production data or .env. */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, statfsSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import type { PersonalRecord, PersonalRecordInput } from "@anyvia/contracts/types";
import { Gateway } from "../apps/gateway/src/gateway.js";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { ensurePrivateDirectory } from "../apps/gateway/src/private-fs.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const artifactRoot = join(root, "artifacts", "complete-upgrade-search-benchmark");
const count = 100_000, spaces = 20, timestamp = Date.parse("2026-10-09T00:00:00Z");
// Public, synthetic fixture credentials; never use these outside a loopback benchmark.
const phrase = "synthetic search benchmark public fixture recovery phrase";
const owner = "synthetic-search-owner-token-0123456789abcdef";
const source = "synthetic-search-source-token-0123456789abcdef";

function json(path: string, value: unknown) { writeFileSync(path, JSON.stringify(value, null, 2) + "\n"); }
function hostProfile() {
  const disk = statfsSync(artifactRoot);
  return { platform: process.platform, arch: process.arch, runtime: process.versions,
    memoryBytes: totalmem(), reference8GiBValidated: false, cpu: cpus()[0]?.model, logicalProcessors: cpus().length,
    diskAvailableBytes: Number(disk.bavail) * Number(disk.bsize) };
}
function plan() {
  return { schemaVersion: 1, syntheticFixture: true, generator: "personal-search-v2-rich-text", seed: "anyvia-search-20261009-v2",
    logicalCurrentRecords: count, spaces, currentRecordsPerSpace: 5000, chinese: 50000, english: 50000,
    textBytesPerRecord: 1024, totalCurrentTextBytes: 102400000,
    textConstruction: "Deterministic rotating bilingual topic sentences, varied record references, explicit negation/correction/synonym pairs; UTF-8 codepoint-safe cut, at most two ASCII digits for final byte alignment; no whitespace padding",
    specialDisjoint: { historical: 4000, expired: 3000, conflicted: 3000 }, extraHistoricalVersions: 4000,
    legacyActivityEvents: 10000, caseEvents: { state: "not_run", reason: "new Case event domain is not wired" },
    attachments: { targetBytes: 10 * 1024 ** 3, actualBytes: 0, state: "not_run", reason: "attachment lifecycle not wired; arbitrary files do not satisfy the contract" },
    load: { concurrentReaders: 10, activeAuthenticatedDeviceSockets: 3, providerConnections: { state: "not_run" },
      warmupPerRound: 100, measuredPerRound: 2000, rounds: 3, coldProcessRuns: 5 },
    budgets: { localApiP95Ms: 300, contextP95Ms: 1000, coldUnlockAllRequiredPartitionsMs: 30000, indexAndCacheBytes: 1024 ** 3 },
    limitations: ["host is not the frozen 8 GiB reference", "device sockets are not provider sessions", "Activity is not the new Case event domain", "contextPreview is not the complete W05 compiler"],
    state: "prepared_plan_not_acceptance", host: hostProfile() };
}
function textFor(index: number, historical = false): string {
  const chinese = index % 2 === 0;
  const head = `BENCH_PRIVATE_SENTINEL_${String(index).padStart(6, "0")} ${historical ? "prior" : "current"} `;
  const topics = chinese ? ["生日", "预算", "旅行", "日程", "采购", "写作", "照片", "代码", "研究", "家庭", "阅读", "邮件", "会议", "语言", "备份", "花园", "音乐", "健康", "学习", "食谱"]
    : ["birthday", "budget", "travel", "calendar", "purchase", "writing", "photograph", "code", "research", "family", "reading", "message", "meeting", "language", "backup", "garden", "music", "health", "learning", "recipe"];
  let text = head, turn = 0;
  while (Buffer.byteLength(text) < 1024) {
    const topic = topics[(Math.floor(index / 2) + turn * 7) % topics.length]!;
    const reference = (index * 7919 + turn * 104729) % 1000003;
    const sentences = chinese ? [
      `${topic}方案编号${reference}包含核对来源、说明不确定性和保留原文的要求。`,
      `不要自动批准${topic}支出；须本人核对金额、接收方及授权期限。`,
      `更正：${topic}时间以前说周二，当前确认周四；旧版本仅供追溯。`,
      `${topic}检索同义表达使用车辆和汽车、费用和成本，但否定词不能丢失。`,
      `项目${reference}分为准备、讨论、修改、检查、交付；中文短词和长句共同保留。`,
      `观察不等于事实，${topic}偏好尚需确认，跨空间共享必须另获许可。`,
    ] : [
      `The ${topic} proposal reference ${reference} preserves sources, original wording, and uncertainty. `,
      `Never approve ${topic} spending automatically; the owner verifies amount, recipient, and expiry. `,
      `Correction: the earlier ${topic} appointment was Tuesday; the current date is Thursday. `,
      `Synonym examples include car and automobile, cost and expense; negation must remain explicit. `,
      `Project ${reference} includes preparation, discussion, revision, review, and delivery of the ${topic} plan. `,
      `An observation is not a confirmed fact; ${topic} preferences and sharing require separate consent. `,
    ];
    for (const char of sentences[turn % sentences.length]!) {
      if (Buffer.byteLength(text) + Buffer.byteLength(char) > 1024) return text + "7".repeat(1024 - Buffer.byteLength(text));
      text += char;
      if (Buffer.byteLength(text) === 1024) return text;
    }
    turn++;
  }
  return text;
}
type Sealed = { algorithm: "A256GCM"; nonce: string; ciphertext: string; tag: string };
function seal(key: Buffer, bytes: Buffer, aad: string): Sealed {
  const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(aad));
  return { algorithm: "A256GCM", nonce: nonce.toString("base64"),
    ciphertext: Buffer.concat([cipher.update(bytes), cipher.final()]).toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}
function fixtureKey(db: Database.Database): Buffer {
  const row = db.prepare("SELECT node_id,salt,wrapped_key FROM personal_vault").get() as { node_id: string; salt: string; wrapped_key: string };
  const wrapping = scryptSync(phrase, Buffer.from(row.salt, "base64"), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  try {
    const value = JSON.parse(row.wrapped_key) as Sealed;
    const decipher = createDecipheriv("aes-256-gcm", wrapping, Buffer.from(value.nonce, "base64"));
    decipher.setAAD(Buffer.from(`${row.node_id}:owner:vault-v1`)); decipher.setAuthTag(Buffer.from(value.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64")), decipher.final()]);
  } finally { wrapping.fill(0); }
}
function envelope(key: Buffer, nodeId: string, record: PersonalRecord): string {
  const dataKey = randomBytes(32), bytes = Buffer.from(JSON.stringify(record));
  const aad = JSON.stringify(["anyvia-personal-v1", nodeId, "owner", "record", record.id, record.spaceId, record.revision]);
  try { return JSON.stringify({ version: 1, keyId: "vault-v1", wrappedKey: seal(key, dataKey, `${aad}:key`), payload: seal(dataKey, bytes, aad) }); }
  finally { dataKey.fill(0); bytes.fill(0); }
}
async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256"); for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer); return hash.digest("hex");
}
async function prepare(directory: string): Promise<void> {
  const manifest = plan(), startedAt = new Date().toISOString(), databasePath = join(directory, "fixture.sqlite");
  if (manifest.host.diskAvailableBytes < 16 * 1024 ** 3) throw new Error("Insufficient task-directory disk headroom; fixture not started");
  if (existsSync(databasePath)) throw new Error("Refusing to overwrite an existing benchmark fixture");
  json(join(directory, "manifest.json"), { ...manifest, startedAt, state: "building", stage: "gateway-schema" });
  const gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath, eventLogPath: join(directory, "activity-events.jsonl"),
    providerInventoryPath: join(root, "devices.yaml"), sourceToken: source, ownerToken: owner, pairingTtlMs: 60000,
    maxBodyBytes: 32768, callback: null, ntfy: null });
  try {
    const address = await gateway.start();
    const response = await fetch(`${address.url}/v3/owner/personal/vault`, { method: "POST", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "initialize", passphrase: phrase }) });
    if (!response.ok) throw new Error(`Fixture vault initialization failed: ${response.status}`);
    // Real production event ingress; these are explicitly synthetic legacy Activities, not Case/provider events.
    let nextEvent = 0;
    await Promise.all(Array.from({ length: 10 }, async () => {
      while (nextEvent < 10000) {
        const index = nextEvent++;
        const result = await fetch(`${address.url}/v1/events`, { method: "POST", headers: { Authorization: `Bearer ${source}`, "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" },
          body: JSON.stringify({ title: `Synthetic benchmark activity ${index}`, body: "Synthetic local load; not a real external event", sensitivity: "low" }) });
        if (result.status !== 201) throw new Error(`Activity ${index} rejected: ${result.status}`);
        await result.arrayBuffer();
      }
    }));
  } finally { await gateway.stop(); }
  const db = new Database(databasePath), vault = new PersonalVault(db);
  let key: Buffer | undefined;
  try {
    // Refuse to seed the final fixture before the production search schema has landed.
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_search_state'").get()) throw new Error("Search schema not ready; final seeding deferred");
    await vault.unlock(phrase); const scopeIds = ["unified"];
    for (let index = 1; index < spaces; index++) scopeIds.push(vault.createSpace(`Synthetic scope ${index}`).id);
    key = fixtureKey(db); const nodeId = vault.status().nodeId!;
    const history = db.prepare("INSERT INTO personal_record_versions(record_id,revision,space_id,envelope,recorded_at,first_revision,evidence_kind) VALUES(?,?,?,?,?,1,'observed_write')");
    const current = db.prepare("INSERT INTO personal_objects(id,kind,space_id,revision,state,envelope,created_at,updated_at) VALUES(?,'record',?,?,?,?,?,?)");
    const sourceRow = db.prepare("INSERT INTO personal_sources(digest,record_id,suppressed) VALUES(?,?,0)");
    const logicalHash = createHash("sha256");
    const batch = db.transaction((start: number) => {
      for (let index = start; index < Math.min(count, start + 500); index++) {
        const category = index % 100, hasHistory = category < 4;
        const record: PersonalRecord = { ...({ spaceId: scopeIds[Math.floor(index / 5000)]!, kind: "fact", semanticKey: `fixture-${index}`,
          text: textFor(index), purposes: ["reply", index % 3 === 0 ? "delivery" : "planning"],
          source: { namespace: "synthetic-benchmark-v1", eventId: `fixture-${index}`, revision: hasHistory ? 2 : 1, actor: "owner", derivedFrom: [] },
          validUntil: category >= 4 && category < 7 ? timestamp - 1 : null, caseId: null } satisfies PersonalRecordInput),
          id: `benchmark-record-${String(index).padStart(6, "0")}`, revision: hasHistory ? 2 : 1,
          state: category >= 7 && category < 10 ? "conflicted" : "confirmed", createdAt: timestamp - 1000, updatedAt: timestamp };
        logicalHash.update(JSON.stringify(record));
        if (hasHistory) {
          const older = { ...record, revision: 1, source: { ...record.source, revision: 1 }, text: textFor(index, true), updatedAt: timestamp - 1000 };
          history.run(record.id, 1, record.spaceId, envelope(key!, nodeId, older), older.updatedAt);
        }
        const encoded = envelope(key!, nodeId, record);
        history.run(record.id, record.revision, record.spaceId, encoded, record.updatedAt);
        current.run(record.id, record.spaceId, record.revision, record.state, encoded, record.createdAt, record.updatedAt);
        const digest = createHmac("sha256", key!).update(JSON.stringify([record.source.namespace, record.source.eventId])).digest("hex");
        sourceRow.run(digest, record.id);
      }
    });
    for (let start = 0; start < count; start += 500) {
      batch(start);
      if (start % 10000 === 0) json(join(directory, "progress.json"), { phase: "encrypted-seed", indexed: start + 500, total: count, at: new Date().toISOString() });
    }
    // Sample all spaces, both languages and all special categories through the real production decryption path.
    for (let space = 0; space < spaces; space++) for (let offset = 0; offset < 10; offset++) {
      const index = space * 5000 + offset, result = vault.recordVersion(scopeIds[space]!, `benchmark-record-${String(index).padStart(6, "0")}`, offset < 4 ? 2 : 1);
      if (result.record.text !== textFor(index) || Buffer.byteLength(result.record.text) !== 1024) throw new Error("Production fixture decryption validation failed");
    }
    json(join(directory, "fixture-validation.json"), { sampleCount: 200, productionMethod: "PersonalVault.recordVersion", result: "pass",
      current: db.prepare("SELECT COUNT(*) n FROM personal_objects WHERE kind='record'").get(),
      history: db.prepare("SELECT COUNT(*) n FROM personal_record_versions").get(),
      logicalRecordSha256: logicalHash.digest("hex"), scopeIds });
    vault.dispose(); db.pragma("wal_checkpoint(TRUNCATE)"); db.close();
    json(join(directory, "manifest.json"), { ...manifest, startedAt, endedAt: new Date().toISOString(), state: "fixture_built_not_benchmark_pass",
      databaseSha256: await sha256(databasePath), scriptSha256: await sha256(fileURLToPath(import.meta.url)), scopeIds });
  } finally { key?.fill(0); if (db.open) { vault.dispose(); db.close(); } }
}

mkdirSync(artifactRoot, { recursive: true });
const mode = process.argv[2] ?? "--plan";
if (mode === "--plan") { json(join(artifactRoot, "benchmark-plan.json"), plan()); console.log(JSON.stringify(plan(), null, 2)); }
else if (mode === "--prepare") {
  const directory = join(artifactRoot, new Date().toISOString().replace(/[:.]/g, "-")); ensurePrivateDirectory(directory);
  try { await prepare(directory); console.log(JSON.stringify({ directory, state: "fixture_built_not_benchmark_pass" })); }
  catch (error) { json(join(directory, "failure.json"), { at: new Date().toISOString(), error: String(error) }); throw error; }
} else throw new Error("Supported modes: --plan, --prepare. Measurement is pending production search endpoint freeze.");
