/** Explicitly opted-in, device-local encrypted drafts. No network, credentials or dispatch operations. */
export type DraftKind = "personal-record" | "input" | "response" | "quick-voice" | "handoff";
export type DraftTarget = { kind: "none" } | { kind: "record"; recordId: string; recordRevision: number }
  | { kind: "agent"; connectionId: string; accountId: string; agentInstanceId: string; workspaceId: string | null; nativeThreadId: string | null; bindingRevision: number }
  | { kind: "response"; requestId: string; requestRevision: number; sourceConnectionId: string; nativeThreadId: string };
export type DraftScope = Readonly<{ nodeId: string; ownerId: string; deviceBindingId?: never } | { nodeId: string; deviceBindingId: string; ownerId?: never }>;
export type DraftInput = { id: string; expectedRevision: number; spaceId: string; kind: DraftKind; target: DraftTarget; payload: unknown };
export type DraftSummary = { id: string; revision: number; spaceId: string; kind: DraftKind; updatedAt: number; branchOf: string | null; baseRevision: number | null };
export type OpenDraft = DraftSummary & { target: DraftTarget; payload: unknown };
export type DraftSaveResult = { state: "saved" | "conflict"; draft: DraftSummary; observedRevision: number };
export type DraftCatalogEntry = { scope: DraftScope; profileId: string; spaceIds: string[] };
type Bytes = Uint8Array<ArrayBuffer>;
type Box = { iv: ArrayBuffer; ciphertext: ArrayBuffer };
type Profile = DraftScope & { profileId: string; registrationId: string; version: 1; origin: string; lockEpoch: number; salt: ArrayBuffer; iterations: 600000; root: Box; liveCount: number; rowCount: number; bytes: number };
type Row = DraftSummary & { profileId: string; registrationId: string; deleted: boolean; bytes: number; key?: Box; header?: Box; body?: Box };
type Lease = { generation: number; key: CryptoKey; profile: Profile };
const purpose: Record<DraftKind, string> = { "personal-record": "edit-personal-record", input: "compose-input", response: "compose-response", "quick-voice": "quick-voice-input", handoff: "handoff-import" };
const maxBody = 256 * 1024, maxProfile = 64 * 1024 ** 2, maxLive = 200, maxRows = 5000;
const utf8 = new TextEncoder(), dbName = "anyvia-explicit-private-drafts-v1";
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200;
const revision = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
function checkedScope(value: unknown): DraftScope {
  if (!object(value) || !text(value.nodeId)) throw new Error("需先确认稳定的节点和草稿身份。");
  if (text(value.ownerId) && value.deviceBindingId === undefined) return Object.freeze({ nodeId: value.nodeId, ownerId: value.ownerId });
  if (value.ownerId === undefined && typeof value.deviceBindingId === "string" && /^[a-f0-9]{64}$/.test(value.deviceBindingId))
    return Object.freeze({ nodeId: value.nodeId, deviceBindingId: value.deviceBindingId });
  throw new Error("本人身份与设备绑定必须分别保存，不能混用。");
}
// Preserve the original Owner AAD byte-for-byte; device bindings occupy a distinct namespace.
function principal(scope: DraftScope): string | string[] { return scope.ownerId ?? ["paired-device", scope.deviceBindingId]; }
function targetValid(value: unknown): value is DraftTarget {
  if (!object(value)) return false;
  const exact = (...keys: string[]) => Object.keys(value).sort().join() === keys.sort().join();
  if (value.kind === "none") return exact("kind");
  if (value.kind === "record") return exact("kind", "recordId", "recordRevision") && text(value.recordId) && revision(value.recordRevision) && value.recordRevision > 0;
  if (value.kind === "response") return exact("kind", "requestId", "requestRevision", "sourceConnectionId", "nativeThreadId") && text(value.requestId) && revision(value.requestRevision) && value.requestRevision > 0 && text(value.sourceConnectionId) && text(value.nativeThreadId);
  return value.kind === "agent" && exact("kind", "connectionId", "accountId", "agentInstanceId", "workspaceId", "nativeThreadId", "bindingRevision") && text(value.connectionId) && text(value.accountId) && text(value.agentInstanceId) && (value.workspaceId === null || text(value.workspaceId)) && (value.nativeThreadId === null || text(value.nativeThreadId)) && revision(value.bindingRevision) && value.bindingRevision > 0;
}
function compatible(kind: DraftKind, target: DraftTarget) {
  return kind === "personal-record" ? ["none", "record"].includes(target.kind) : kind === "response" ? target.kind === "response" : kind === "handoff" || ["none", "agent"].includes(target.kind);
}
function targetTuple(value: DraftTarget): unknown[] {
  if (value.kind === "none") return ["none"];
  if (value.kind === "record") return ["record", value.recordId, value.recordRevision];
  if (value.kind === "response") return ["response", value.requestId, value.requestRevision, value.sourceConnectionId, value.nativeThreadId];
  return ["agent", value.connectionId, value.accountId, value.agentInstanceId, value.workspaceId, value.nativeThreadId, value.bindingRevision];
}
function checkedBox(value: unknown, max: number): Box {
  if (!object(value) || !(value.iv instanceof ArrayBuffer) || value.iv.byteLength !== 12 || !(value.ciphertext instanceof ArrayBuffer) || value.ciphertext.byteLength < 16 || value.ciphertext.byteLength > max) throw new Error("本机草稿密文无效；未恢复内容。");
  return value as Box;
}
function encoded(value: unknown, max = maxBody): Bytes {
  const json = JSON.stringify(value); if (json === undefined) throw new Error("草稿内容不是可保存的数据。");
  const bytes = utf8.encode(json); if (bytes.length > max) { bytes.fill(0); throw new Error("草稿超出本机保存大小限制。"); } return bytes;
}
async function seal(key: CryptoKey, bytes: Bytes, aad: Bytes): Promise<Box> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  try { return { iv: iv.buffer, ciphertext: await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, key, bytes) }; } finally { aad.fill(0); }
}
async function open(key: CryptoKey, box: Box, aad: Bytes): Promise<Bytes> {
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.iv, additionalData: aad, tagLength: 128 }, key, box.ciphertext)); } finally { aad.fill(0); }
}
async function passwordKey(passphrase: string, salt: ArrayBuffer): Promise<CryptoKey> {
  const bytes = utf8.encode(passphrase);
  if (bytes.length < 16 || bytes.length > 1024) { bytes.fill(0); throw new Error("本机草稿口令需为 16 至 1024 字节；请与节点恢复口令分开。"); }
  try {
    const material = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally { bytes.fill(0); }
}
function summary(row: Row): DraftSummary { return { id: row.id, revision: row.revision, spaceId: row.spaceId, kind: row.kind, updatedAt: row.updatedAt, branchOf: row.branchOf, baseRevision: row.baseRevision }; }

export class EncryptedDrafts {
  private key: CryptoKey | null = null;
  private profile: Profile | null = null;
  private generation = 0;
  private disposed = false;
  private readonly active = new Set<IDBTransaction>();
  private readonly listeners = new Set<() => void>();
  private readonly channel: BroadcastChannel;
  private readonly hidden = () => { if (document.hidden) void this.lock().catch(() => undefined); };
  private constructor(private readonly db: IDBDatabase, readonly scope: DraftScope, readonly profileId: string) {
    this.channel = new BroadcastChannel("anyvia-explicit-drafts-lock-v1");
    this.channel.onmessage = event => { if (object(event.data) && event.data.profileId === this.profileId) this.clearKey(); };
    document.addEventListener("visibilitychange", this.hidden);
    db.onversionchange = () => this.dispose();
  }
  static available() { return globalThis.isSecureContext && !!crypto?.subtle && typeof indexedDB !== "undefined" && typeof BroadcastChannel !== "undefined"; }
  /** Explicit offline picker: public identity/scope metadata only, never decrypted bodies or keys. */
  static async catalog(kind: "owner" | "device" = "owner"): Promise<DraftCatalogEntry[]> {
    if (!this.available()) throw new Error("此浏览器不支持加密离线草稿。");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1); let rejected = false;
      request.onupgradeneeded = () => {
        request.result.createObjectStore("profiles", { keyPath: "profileId" });
        const rows = request.result.createObjectStore("drafts", { keyPath: ["profileId", "id"] });
        rows.createIndex("scope", ["profileId", "spaceId", "kind"]); rows.createIndex("profile", "profileId");
      };
      request.onsuccess = () => { if (rejected) request.result.close(); else resolve(request.result); };
      request.onerror = () => reject(new Error("无法读取本机草稿目录。"));
      request.onblocked = () => { rejected = true; reject(new Error("本机草稿目录正被旧页面占用。")); };
    });
    try {
      const entries = await new Promise<DraftCatalogEntry[]>((resolve, reject) => {
        const tx = db.transaction(["profiles", "drafts"]), result: DraftCatalogEntry[] = [];
        const profiles = tx.objectStore("profiles").openCursor(); let failure: Error | null = null;
        const fail = (message: string) => { failure = new Error(message); tx.abort(); };
        tx.onabort = () => reject(failure ?? new Error("读取本机草稿目录未完成。")); tx.oncomplete = () => resolve(result);
        profiles.onsuccess = () => {
          const cursor = profiles.result; if (!cursor) return;
          const p: unknown = cursor.value;
          if (!object(p) || p.version !== 1 || p.origin !== location.origin || !text(p.profileId)) { fail("本机草稿身份目录损坏；没有删除密文。"); return; }
          let scope: DraftScope;
          try { scope = checkedScope(p); } catch { fail("本机草稿身份目录损坏；没有删除密文。"); return; }
          if ((kind === "owner") !== (scope.ownerId !== undefined)) { cursor.continue(); return; }
          if (result.length >= 64) { fail("本机草稿身份目录过大，请先在已知身份中整理。"); return; }
          const entry: DraftCatalogEntry = { scope, profileId: p.profileId, spaceIds: [] };
          result.push(entry); const spaces = new Set<string>(); let count = 0;
          // Keys only: catalog must not hydrate up to 64 MiB of ciphertext per profile.
          // Arrays sort after string keys, giving an exact compound-key profile prefix.
          // Tombstoned spaces may remain discoverable; their deleted drafts never return in list().
          const rows = tx.objectStore("drafts").index("scope").openKeyCursor(IDBKeyRange.bound([p.profileId], [p.profileId, []], false, true));
          rows.onsuccess = () => {
            const row = rows.result;
            if (!row) { entry.spaceIds = [...spaces].sort(); cursor.continue(); return; }
            const key = row.key;
            if (++count > maxRows || !Array.isArray(key) || key.length !== 3 || key[0] !== p.profileId || !text(key[1]) || typeof key[2] !== "string" || !Object.hasOwn(purpose, key[2])) { fail("本机草稿空间目录损坏；没有删除密文。"); return; }
            spaces.add(key[1]); row.continue();
          };
        };
      });
      // Validate the public identity mapping after the transaction; async crypto must not
      // yield inside a live IDB cursor transaction. Metadata never authenticates an Owner.
      for (const entry of entries) {
        const digest = await crypto.subtle.digest("SHA-256", encoded([location.origin, entry.scope.nodeId, principal(entry.scope)]));
        const expected = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
        if (entry.profileId !== expected) throw new Error("本机草稿身份目录不匹配；没有删除密文。");
      }
      return entries;
    } finally { db.close(); }
  }
  static async connect(scope: DraftScope): Promise<EncryptedDrafts> {
    if (!this.available()) throw new Error("此浏览器环境不能提供加密离线草稿；不会改用明文存储。");
    const identity = checkedScope(scope);
    const digest = await crypto.subtle.digest("SHA-256", encoded([location.origin, identity.nodeId, principal(identity)]));
    const profileId = [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, "0")).join("");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1); let rejected = false;
      request.onupgradeneeded = () => {
        const database = request.result;
        database.createObjectStore("profiles", { keyPath: "profileId" });
        const drafts = database.createObjectStore("drafts", { keyPath: ["profileId", "id"] });
        drafts.createIndex("scope", ["profileId", "spaceId", "kind"]);
        drafts.createIndex("profile", "profileId");
      };
      request.onsuccess = () => { if (rejected) request.result.close(); else resolve(request.result); };
      request.onerror = () => reject(new Error("无法打开本机加密草稿存储。", { cause: request.error }));
      request.onblocked = () => { rejected = true; reject(new Error("本机草稿存储升级被其他页面占用，请先关闭旧页面。")); };
    });
    return new EncryptedDrafts(db, identity, profileId);
  }
  onLocked(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private clearKey(notify = true) {
    this.generation++; this.key = null; this.profile = null;
    for (const transaction of this.active) { try { transaction.abort(); } catch { /* already complete */ } }
    this.active.clear(); if (notify) for (const listener of this.listeners) {
      // A view callback must not prevent persistent peer invalidation or disposal.
      try { listener(); } catch { /* Continue clearing every listener and the storage lifecycle. */ }
    }
  }
  private transaction<T>(stores: string[], mode: IDBTransactionMode, action: (tx: IDBTransaction, result: (value: T) => void, fail: (error: Error) => void) => void): Promise<T> {
    if (this.disposed) return Promise.reject(new Error("本机草稿会话已关闭。"));
    return new Promise<T>((resolve, reject) => {
      const tx = this.db.transaction(stores, mode, mode === "readwrite" ? { durability: "strict" } : undefined);
      if (mode === "readwrite" && tx.durability !== "strict") { tx.abort(); reject(new Error("此浏览器不能确认严格持久事务；没有启用不可靠的草稿保存。")); return; }
      this.active.add(tx); let value: T, hasValue = false, failure: Error | null = null;
      tx.oncomplete = () => { this.active.delete(tx); if (hasValue) resolve(value); else reject(new Error("本机草稿事务没有完成结果。")); };
      tx.onabort = () => { this.active.delete(tx); reject(failure ?? new Error("本机草稿未保存；存储被中断或额度不足。", { cause: tx.error })); };
      tx.onerror = () => { /* IndexedDB abort owns the rejection. */ };
      const fail = (error: Error) => { failure = error; try { tx.abort(); } catch { reject(error); } };
      try { action(tx, next => { value = next; hasValue = true; }, fail); } catch (error) { fail(error instanceof Error ? error : new Error("本机草稿事务失败。")); }
    });
  }
  private checkedProfile(value: unknown): Profile | null {
    if (value === undefined) return null;
    if (!object(value) || value.profileId !== this.profileId || value.nodeId !== this.scope.nodeId || value.ownerId !== this.scope.ownerId || value.deviceBindingId !== this.scope.deviceBindingId || value.origin !== location.origin || value.version !== 1 || !text(value.registrationId) || !revision(value.lockEpoch) || !(value.salt instanceof ArrayBuffer) || value.salt.byteLength !== 32 || value.iterations !== 600000 || !revision(value.liveCount) || value.liveCount > maxLive || !revision(value.rowCount) || value.rowCount > maxRows || !revision(value.bytes) || value.bytes > maxProfile) throw new Error("本机草稿保护配置已损坏或身份不匹配。");
    checkedBox(value.root, 48); return value as Profile;
  }
  private rootAAD(profile: Profile) { return encoded(["anyvia-local-drafts-v1", profile.origin, profile.nodeId, principal(profile), profile.profileId, profile.registrationId, "root-wrap", "PBKDF2-SHA256", profile.iterations]); }
  private readProfile() {
    return this.transaction<Profile | null>(["profiles"], "readonly", (tx, result, fail) => {
      const query = tx.objectStore("profiles").get(this.profileId);
      query.onsuccess = () => { try { result(this.checkedProfile(query.result)); } catch (error) { fail(error as Error); } };
    });
  }
  async status() { const profile = await this.readProfile(); if (this.key && (!profile || profile.registrationId !== this.profile?.registrationId || profile.lockEpoch !== this.profile?.lockEpoch)) this.clearKey(); return { configured: !!profile, unlocked: !!this.key, liveCount: profile?.liveCount ?? 0, storage: "this-browser" as const, automaticSend: false as const }; }
  async initialize(passphrase: string, consent: { explicitOfflineStorage: true }): Promise<void> {
    if (consent?.explicitOfflineStorage !== true) throw new Error("启用本机离线草稿需要本人明确同意。");
    if (document.hidden) throw new Error("请在前台启用本机草稿。");
    this.clearKey(!!this.key); const generation = this.generation;
    const profile: Profile = { profileId: this.profileId, registrationId: crypto.randomUUID(), version: 1, ...this.scope, origin: location.origin, lockEpoch: 0, salt: crypto.getRandomValues(new Uint8Array(32)).buffer, iterations: 600000,
      root: { iv: new ArrayBuffer(0), ciphertext: new ArrayBuffer(0) }, liveCount: 0, rowCount: 0, bytes: 0 };
    const raw = crypto.getRandomValues(new Uint8Array(32));
    try {
      const wrapping = await passwordKey(passphrase, profile.salt); profile.root = await seal(wrapping, raw, this.rootAAD(profile));
      const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
      this.current(generation);
      await this.transaction<void>(["profiles"], "readwrite", (tx, result, fail) => {
        const store = tx.objectStore("profiles"), query = store.get(this.profileId);
        query.onsuccess = () => { if (query.result !== undefined) { fail(new Error("此身份已有本机草稿保护，请解锁而非覆盖。")); return; } store.add(profile); result(); };
      });
      this.current(generation); this.key = key; this.profile = profile;
    } finally { raw.fill(0); }
  }
  async unlock(passphrase: string): Promise<void> {
    this.clearKey(!!this.key); const generation = this.generation;
    const profile = await this.readProfile(); if (!profile) throw new Error("尚未启用此身份的本机草稿保护。");
    let raw: Bytes | null = null;
    try {
      const wrapping = await passwordKey(passphrase, profile.salt); raw = await open(wrapping, profile.root, this.rootAAD(profile));
      if (raw.length !== 32) throw new Error("本机草稿密钥长度无效。");
      const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
      this.current(generation); const latest = await this.readProfile(); this.current(generation);
      if (!latest || latest.registrationId !== profile.registrationId || latest.lockEpoch !== profile.lockEpoch) throw new Error("本机草稿保护状态已变化，请重新解锁。");
      this.key = key; this.profile = latest;
    } finally { raw?.fill(0); }
  }
  private current(generation: number) { if (this.disposed || this.generation !== generation || document.hidden) throw new Error("本机草稿已锁定或操作已失效。"); }
  private lease(): Lease { this.current(this.generation); if (!this.key || !this.profile) throw new Error("请先解锁本机草稿。"); return { generation: this.generation, key: this.key, profile: this.profile }; }
  private same(profile: Profile | null, lease: Lease) { this.current(lease.generation); if (!profile || profile.registrationId !== lease.profile.registrationId || profile.lockEpoch !== lease.profile.lockEpoch) throw new Error("本机草稿保护状态已变化。"); }
  async lock(): Promise<void> {
    this.clearKey(); this.channel.postMessage({ profileId: this.profileId });
    await this.transaction<void>(["profiles"], "readwrite", (tx, result, fail) => {
      const store = tx.objectStore("profiles"), query = store.get(this.profileId);
      query.onsuccess = () => { try { const profile = this.checkedProfile(query.result); if (profile) { if (profile.lockEpoch >= Number.MAX_SAFE_INTEGER) throw new Error("本机草稿代次耗尽。"); store.put({ ...profile, lockEpoch: profile.lockEpoch + 1 }); } result(); } catch (error) { fail(error as Error); } };
    });
  }
  private checkedRow(value: unknown, lease: Lease): Row {
    if (!object(value) || value.profileId !== this.profileId || value.registrationId !== lease.profile.registrationId || !text(value.id) || !text(value.spaceId) || typeof value.kind !== "string" || !Object.hasOwn(purpose, value.kind) || !revision(value.revision) || value.revision < 1 || !revision(value.updatedAt) || typeof value.deleted !== "boolean" || !revision(value.bytes) || value.bytes > maxBody + 16384 || !(value.branchOf === null || text(value.branchOf)) || !(value.baseRevision === null || revision(value.baseRevision))) throw new Error("本机草稿记录无效。");
    if (!value.deleted) {
      const key = checkedBox(value.key, 48), header = checkedBox(value.header, 8192), body = checkedBox(value.body, maxBody + 16);
      if (key.ciphertext.byteLength !== 48 || value.bytes !== key.ciphertext.byteLength + header.ciphertext.byteLength + body.ciphertext.byteLength + 36) throw new Error("本机草稿密文大小不一致。");
    } else if (value.bytes !== 0) throw new Error("本机草稿删除状态无效。");
    return value as Row;
  }
  private aad(row: Row, suffix: string, target?: DraftTarget) { return encoded(["anyvia-local-drafts-v1", location.origin, this.scope.nodeId, principal(this.scope), row.profileId, row.registrationId, row.spaceId, row.id, row.kind, row.revision, row.updatedAt, purpose[row.kind], row.branchOf, row.baseRevision, suffix, ...(target ? [targetTuple(target)] : [])]); }
  private async sealedRow(input: DraftInput, lease: Lease, id: string, rev: number, branchOf: string | null): Promise<Row> {
    const row: Row = { profileId: this.profileId, registrationId: lease.profile.registrationId, id, revision: rev, spaceId: input.spaceId, kind: input.kind, updatedAt: Date.now(), deleted: false, branchOf, baseRevision: branchOf ? input.expectedRevision : null, bytes: 0 };
    const raw = crypto.getRandomValues(new Uint8Array(32)); let header: Bytes | null = null, payload: Bytes | null = null;
    try {
      header = encoded({ purpose: purpose[input.kind], target: input.target }, 8176); payload = encoded(input.payload);
      const dataKey = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
      row.key = await seal(lease.key, raw, this.aad(row, "object-key"));
      row.header = await seal(dataKey, header, this.aad(row, "binding"));
      row.body = await seal(dataKey, payload, this.aad(row, "content", input.target));
      row.bytes = row.key.ciphertext.byteLength + row.header.ciphertext.byteLength + row.body.ciphertext.byteLength + 36; return row;
    } finally { raw.fill(0); header?.fill(0); payload?.fill(0); }
  }
  async save(input: DraftInput): Promise<DraftSaveResult> {
    if (!text(input.id) || !text(input.spaceId) || !revision(input.expectedRevision) || input.expectedRevision >= Number.MAX_SAFE_INTEGER || !Object.hasOwn(purpose, input.kind) || !targetValid(input.target) || !compatible(input.kind, input.target)) throw new Error("草稿身份、类型、用途或目标无效。");
    // Snapshot all caller-owned values before crypto yields; a later UI edit must not retarget an in-flight save.
    const snapshot = JSON.parse(JSON.stringify(input)) as DraftInput, lease = this.lease();
    if (!object(snapshot) || !text(snapshot.id) || !text(snapshot.spaceId) || !revision(snapshot.expectedRevision) || snapshot.expectedRevision >= Number.MAX_SAFE_INTEGER || !Object.hasOwn(purpose, snapshot.kind) || !targetValid(snapshot.target) || !compatible(snapshot.kind, snapshot.target)) throw new Error("草稿快照身份、类型、用途或目标无效。");
    const proposed = await this.sealedRow(snapshot, lease, snapshot.id, snapshot.expectedRevision + 1, null);
    const branch = await this.sealedRow(snapshot, lease, crypto.randomUUID(), 1, snapshot.id); this.current(lease.generation);
    const saved = await this.transaction<DraftSaveResult>(["profiles", "drafts"], "readwrite", (tx, result, fail) => {
      const profiles = tx.objectStore("profiles"), drafts = tx.objectStore("drafts"), p = profiles.get(this.profileId), r = drafts.get([this.profileId, snapshot.id]);
      let gotP = false, gotR = false;
      const complete = () => {
        if (!gotP || !gotR) return;
        try {
          const profile = this.checkedProfile(p.result); this.same(profile, lease);
          const previous = r.result === undefined ? null : this.checkedRow(r.result, lease);
          if (previous?.deleted) throw new Error("此草稿已删除，旧写入不会将它恢复。");
          if (previous && (previous.spaceId !== snapshot.spaceId || previous.kind !== snapshot.kind)) throw new Error("草稿空间或类型不匹配。");
          const conflict = (previous?.revision ?? 0) !== snapshot.expectedRevision;
          const row = conflict ? branch : proposed, adding = conflict || !previous;
          const next = { ...profile!, liveCount: profile!.liveCount + Number(adding), rowCount: profile!.rowCount + Number(adding), bytes: profile!.bytes + row.bytes - (adding ? 0 : previous!.bytes) };
          if (next.liveCount > maxLive || next.rowCount > maxRows || next.bytes > maxProfile) throw new Error("本机草稿存储达到限额，请先整理；未覆盖现有内容。");
          drafts.put(row); profiles.put(next); result({ state: conflict ? "conflict" : "saved", draft: summary(row), observedRevision: previous?.revision ?? 0 });
        } catch (error) { fail(error as Error); }
      };
      p.onsuccess = () => { gotP = true; complete(); }; r.onsuccess = () => { gotR = true; complete(); };
    });
    this.current(lease.generation); return saved;
  }
  async list(spaceId: string, kind: DraftKind): Promise<DraftSummary[]> {
    if (!text(spaceId) || !Object.hasOwn(purpose, kind)) throw new Error("草稿空间或类型无效。");
    const lease = this.lease(); this.same(await this.readProfile(), lease);
    const rows = await this.transaction<DraftSummary[]>(["drafts"], "readonly", (tx, result, fail) => {
      const entries: DraftSummary[] = [], query = tx.objectStore("drafts").index("scope").openCursor(IDBKeyRange.only([this.profileId, spaceId, kind]));
      query.onsuccess = () => { try { const cursor = query.result; if (!cursor) { result(entries); return; } const row = this.checkedRow(cursor.value, lease); if (!row.deleted) entries.push(summary(row)); if (entries.length > maxLive) throw new Error("草稿数量无效。"); cursor.continue(); } catch (error) { fail(error as Error); } };
    });
    this.same(await this.readProfile(), lease); return rows;
  }
  async read(id: string, spaceId: string, kind: DraftKind): Promise<OpenDraft> {
    if (!text(id) || !text(spaceId) || !Object.hasOwn(purpose, kind)) throw new Error("草稿标识无效。");
    const lease = this.lease(); this.same(await this.readProfile(), lease);
    const value = await this.transaction<unknown>(["drafts"], "readonly", (tx, result) => { const query = tx.objectStore("drafts").get([this.profileId, id]); query.onsuccess = () => result(query.result); });
    const row = this.checkedRow(value, lease);
    if (row.deleted || row.id !== id || row.spaceId !== spaceId || row.kind !== kind) throw new Error("草稿不存在或不属于当前空间/类型。");
    let raw: Bytes | null = null, header: Bytes | null = null, payload: Bytes | null = null;
    try {
      raw = await open(lease.key, row.key!, this.aad(row, "object-key"));
      if (raw.length !== 32) throw new Error("草稿对象密钥无效。");
      const dataKey = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
      header = await open(dataKey, row.header!, this.aad(row, "binding"));
      const binding: unknown = JSON.parse(new TextDecoder().decode(header));
      if (!object(binding) || binding.purpose !== purpose[kind] || !targetValid(binding.target) || !compatible(kind, binding.target)) throw new Error("草稿目标或用途校验失败。");
      payload = await open(dataKey, row.body!, this.aad(row, "content", binding.target));
      const body: unknown = JSON.parse(new TextDecoder().decode(payload));
      this.same(await this.readProfile(), lease);
      // A concurrent delete or edit must not publish an old decrypted body.
      await this.transaction<void>(["profiles", "drafts"], "readonly", (tx, result, fail) => {
        const p = tx.objectStore("profiles").get(this.profileId), r = tx.objectStore("drafts").get([this.profileId, id]); let gotP = false, gotR = false;
        const complete = () => { if (!gotP || !gotR) return; try { this.same(this.checkedProfile(p.result), lease); const latest = this.checkedRow(r.result, lease); if (latest.deleted || latest.revision !== row.revision) throw new Error("草稿在读取期间已变化，请重新选择。"); result(); } catch (error) { fail(error as Error); } };
        p.onsuccess = () => { gotP = true; complete(); }; r.onsuccess = () => { gotR = true; complete(); };
      });
      this.current(lease.generation);
      return { ...summary(row), target: binding.target, payload: body };
    } finally { raw?.fill(0); header?.fill(0); payload?.fill(0); }
  }
  async remove(id: string, expectedRevision: number): Promise<void> {
    if (!text(id) || !revision(expectedRevision)) throw new Error("草稿标识无效。");
    const lease = this.lease();
    await this.transaction<void>(["profiles", "drafts"], "readwrite", (tx, result, fail) => {
      const profiles = tx.objectStore("profiles"), drafts = tx.objectStore("drafts"), p = profiles.get(this.profileId), r = drafts.get([this.profileId, id]); let gotP = false, gotR = false;
      const complete = () => { if (!gotP || !gotR) return; try {
        const profile = this.checkedProfile(p.result); this.same(profile, lease); const row = this.checkedRow(r.result, lease);
        if (row.deleted || row.revision !== expectedRevision || row.revision >= Number.MAX_SAFE_INTEGER) throw new Error("草稿版本已变化，请刷新后再删除。");
        drafts.put({ ...summary(row), profileId: this.profileId, registrationId: profile!.registrationId, revision: row.revision + 1, updatedAt: Date.now(), deleted: true, bytes: 0 });
        profiles.put({ ...profile!, liveCount: profile!.liveCount - 1, bytes: profile!.bytes - row.bytes }); result();
      } catch (error) { fail(error as Error); } };
      p.onsuccess = () => { gotP = true; complete(); }; r.onsuccess = () => { gotR = true; complete(); };
    });
  }
  async forget(consent: { deleteThisProfile: true }): Promise<void> {
    if (consent?.deleteThisProfile !== true) throw new Error("删除本机草稿需要明确确认。");
    const expected = await this.readProfile();
    this.clearKey(); this.channel.postMessage({ profileId: this.profileId });
    await this.transaction<void>(["profiles", "drafts"], "readwrite", (tx, result, fail) => {
      const profiles = tx.objectStore("profiles"), query = profiles.get(this.profileId);
      query.onsuccess = () => { try {
        const current = this.checkedProfile(query.result);
        if (current?.registrationId !== expected?.registrationId) throw new Error("本机草稿保护已重新建立，请重新确认删除。");
        profiles.delete(this.profileId);
        const cursor = tx.objectStore("drafts").index("profile").openCursor(IDBKeyRange.only(this.profileId));
        cursor.onsuccess = () => { if (cursor.result) { cursor.result.delete(); cursor.result.continue(); } else result(); };
      } catch (error) { fail(error as Error); } };
    });
  }
  dispose() { if (this.disposed) return; this.clearKey(); this.disposed = true; this.channel.close(); document.removeEventListener("visibilitychange", this.hidden); this.db.close(); }
}
