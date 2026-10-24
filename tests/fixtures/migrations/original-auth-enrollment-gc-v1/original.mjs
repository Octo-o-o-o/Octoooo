import { performance } from "node:perf_hooks";
const grace = 7 * 24 * 60 * 60 * 1e3;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
class PersonalAuthMaintenance {
  constructor(db, vault) {
    this.db = db;
    this.vault = vault;
    if (!vault.usesDatabase(db)) throw new Error("Authentication maintenance must share vault database");
  }
  db;
  vault;
  timer;
  stopped = true;
  seq() {
    return this.db.prepare("SELECT sequence FROM personal_auth_gc_sequence WHERE singleton=1").get().sequence;
  }
  boundary() {
    const s = this.vault.status();
    if (s.state !== "unlocked" || s.restoreQuarantined) return null;
    return JSON.stringify([s.nodeId, s.ownerId, s.authorityEpoch, s.vaultGeneration, s.restrictionSequence]);
  }
  status() {
    return this.db.prepare("SELECT phase,sequence,boundary,cutoff,cursor,erased,error FROM personal_auth_gc_state WHERE singleton=1").get();
  }
  seal(s) {
    const graph = this.db.prepare("SELECT graph_sequence FROM personal_auth_gc_sequence WHERE singleton=1").get().graph_sequence;
    return this.vault.attachmentCursor(JSON.stringify([s.phase, s.sequence, s.boundary, s.cutoff, s.cursor, s.erased, s.error, graph]));
  }
  save(s) {
    this.db.prepare("UPDATE personal_auth_gc_state SET phase=?,sequence=?,boundary=?,cutoff=?,cursor=?,erased=?,error=?,seal=? WHERE singleton=1").run(s.phase, s.sequence, s.boundary, s.cutoff, s.cursor, s.erased, s.error, this.seal(s));
  }
  node(id, marked = false) {
    this.db.prepare("INSERT INTO personal_auth_gc_nodes(id,marked) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET marked=max(marked,excluded.marked)").run(id, +marked);
  }
  edge(source, prefix, id) {
    if (id === null || id === void 0 || id === "") return;
    if (typeof id !== "string" || !uuid.test(id)) throw new Error("gc_reference_identity");
    const target = prefix + id;
    this.node(target);
    this.db.prepare("INSERT OR IGNORE INTO personal_auth_gc_edges VALUES(?,?)").run(source, target);
  }
  root(prefix, id) {
    if (typeof id !== "string" || !uuid.test(id)) throw new Error("gc_root_identity");
    this.node(prefix + id, true);
  }
  body(row) {
    const item = this.vault.readCaseObject(row.space_id, row.id);
    if (!item || item.revision !== row.revision) throw new Error("gc_ciphertext_identity");
    return item.value;
  }
  candidate(row, kind, expires, cutoff) {
    if (typeof expires !== "number" || !Number.isSafeInteger(expires) || expires < 0) throw new Error("gc_expiry_identity");
    this.db.prepare("INSERT INTO personal_auth_gc_nodes(id,space_id,kind,revision,expires_at,marked) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET space_id=excluded.space_id,kind=excluded.kind,revision=excluded.revision,expires_at=excluded.expires_at,marked=max(marked,excluded.marked)").run(row.id, row.space_id, kind, row.revision, expires, +(expires > cutoff));
  }
  inspect(row, cutoff) {
    if (row.state === "deleted" && row.envelope === "") return;
    if (row.kind === "dispatch_grant") {
      const g = this.vault.readServiceObject("dispatch_grant", row.id);
      if (!g || g.revision !== row.revision) throw new Error("gc_grant_identity");
      if (g.value.humanBinding) this.root("human-challenge:", g.value.humanBinding.challengeId);
      return;
    }
    if (row.kind !== "case") return;
    const kind = /^(human-session|human-auth|human-challenge|case-revision:human-presentation|mandate-challenge):([a-f0-9-]+)$/.exec(row.id);
    if (!kind && ["human-session:", "human-auth:", "human-challenge:", "case-revision:human-presentation:", "mandate-challenge:"].some((prefix) => row.id.startsWith(prefix))) throw new Error("gc_object_name");
    if (kind) {
      const name = kind[1], id = kind[2];
      if (!uuid.test(id)) throw new Error("gc_object_identity");
      const v = this.body(row);
      if (name !== "mandate-challenge" && v.id !== id) throw new Error("gc_object_identity");
      if (name === "human-session") {
        if (row.space_id !== "unified") throw new Error("gc_session_scope");
        this.candidate(row, "session", v.expiresAt, cutoff);
        return;
      }
      if (name === "human-auth") {
        if (row.space_id !== "unified" || !["registration", "decision", "operation"].includes(v.kind ?? "")) throw new Error("gc_auth_scope");
        this.candidate(row, "auth", v.expiresAt, cutoff);
        this.edge(row.id, "human-session:", v.sessionId);
        if (v.kind === "decision") this.edge(row.id, "human-challenge:", v.target?.challenge?.id);
        if (v.kind === "operation") {
          if (!v.operationTarget || !["human_response", "mandate_activation", "integration_command"].includes(v.operationTarget.kind ?? "")) throw new Error("gc_operation_kind");
          if (v.operationTarget.kind === "integration_command") {
            if (v.operationTarget.caseId !== null) throw new Error("gc_integration_case_identity");
          } else this.edge(row.id, v.operationTarget.kind === "human_response" ? "human-challenge:" : "mandate-challenge:", v.operationTarget.id);
        }
        return;
      }
      if (name === "case-revision:human-presentation") {
        if (v.spaceId !== row.space_id) throw new Error("gc_presentation_scope");
        this.candidate(row, "presentation", v.expiresAt, cutoff);
        return;
      }
      if (name === "human-challenge") {
        this.candidate(row, "challenge", v.expiresAt, cutoff);
        if (typeof v.consumed !== "boolean") throw new Error("gc_challenge_state");
        const meta = this.db.prepare("SELECT consumed,object_id FROM personal_human_challenges WHERE id=?").get(id);
        if (meta && (meta.object_id !== row.id || !!meta.consumed !== v.consumed)) throw new Error("gc_challenge_metadata");
        if (v.consumed) this.node(row.id, true);
        this.edge(row.id, "human-session:", v.sessionId);
        this.edge(row.id, "human-auth:", v.proofRef);
        this.edge(row.id, "case-revision:human-presentation:", v.presentationId);
        return;
      }
      const t = v.target;
      if (!t || t.id !== id || t.spaceId !== row.space_id || t.kind !== "mandate_activation" || typeof v.consumed !== "boolean") throw new Error("gc_mandate_identity");
      if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_mandate_challenges'").get()) {
        const meta = this.db.prepare("SELECT consumed,object_id FROM personal_mandate_challenges WHERE id=?").get(id);
        if (meta && (meta.object_id !== row.id || !!meta.consumed !== v.consumed)) throw new Error("gc_mandate_metadata");
      }
      this.candidate(row, "mandate", t.expiresAt, cutoff);
      if (v.consumed) this.node(row.id, true);
      this.edge(row.id, "human-session:", t.sessionId);
      this.edge(row.id, "human-auth:", v.operationProofRef);
      return;
    }
    if (row.id.startsWith("human:") || row.id.startsWith("case-revision:human:")) {
      const v = this.body(row);
      if (v.spaceId !== row.space_id) throw new Error("gc_history_scope");
      if (v.localDecision) {
        this.root("human-challenge:", v.localDecision.id);
        this.root("case-revision:human-presentation:", v.localDecision.presentationId);
      }
      return;
    }
    if (row.id.startsWith("case-revision:mandate-activation:")) {
      const v = this.body(row);
      if (v.operationEvidence) {
        this.root("human-auth:", v.operationEvidence.proofRef);
        this.root("mandate-challenge:", v.operationEvidence.challengeId);
      } else throw new Error("gc_legacy_activation_requires_retention");
    }
  }
  erase(n, time) {
    const row = this.db.prepare("SELECT id,space_id,kind,revision,state,envelope FROM personal_objects WHERE id=?").get(n.id);
    if (!row || row.space_id !== n.space_id || row.revision !== n.revision) throw new Error("gc_sweep_identity");
    this.body(row);
    if (n.kind === "session") this.db.prepare("DELETE FROM personal_decision_sessions WHERE object_id=? AND expires_at<=?").run(n.id, time - grace);
    if (n.kind === "auth") this.db.prepare("UPDATE personal_auth_ceremonies SET state='quarantined' WHERE object_id=?").run(n.id);
    if (n.kind === "challenge") this.db.prepare("UPDATE personal_human_challenges SET quarantined=1 WHERE object_id=? AND consumed=0").run(n.id);
    if (n.kind === "mandate" && this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='personal_mandate_challenges'").get()) this.db.prepare("UPDATE personal_mandate_challenges SET quarantined=1 WHERE object_id=? AND consumed=0").run(n.id);
    this.vault.eraseCaseObject(n.space_id, n.id);
    this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('auth.retention_erased',?,?,?)").run(n.id, n.revision, time);
  }
  /** One bounded synchronous transaction. Caller yields before invoking the next batch. */
  step() {
    const boundary = this.boundary();
    if (!boundary) return this.status();
    let snapshot = this.status();
    try {
      return this.vault.withObservedTime((time) => this.db.transaction(() => {
        const s = this.status(), seq = this.seq(), started = performance.now();
        if (s.phase !== "reset" && (s.sequence !== seq || s.boundary !== boundary || s.phase === "idle" && time - grace - s.cutoff >= 3e4)) {
          s.phase = "reset";
          s.cursor = "";
          s.error = null;
        } else if (s.phase !== "reset" && this.db.prepare("SELECT seal FROM personal_auth_gc_state WHERE singleton=1").get().seal !== this.seal(s)) throw new Error("gc_graph_integrity");
        if (s.phase === "idle" || s.phase === "failed") return s;
        if (s.phase === "reset") {
          let left = 32;
          const e = this.db.prepare("DELETE FROM personal_auth_gc_edges WHERE rowid IN(SELECT rowid FROM personal_auth_gc_edges LIMIT ?)").run(left).changes;
          left -= e;
          if (left) this.db.prepare("DELETE FROM personal_auth_gc_nodes WHERE id IN(SELECT id FROM personal_auth_gc_nodes LIMIT ?)").run(left);
          if (!this.db.prepare("SELECT 1 FROM personal_auth_gc_edges LIMIT 1").get() && !this.db.prepare("SELECT 1 FROM personal_auth_gc_nodes LIMIT 1").get()) {
            s.phase = "scan";
            s.sequence = seq;
            s.boundary = boundary;
            s.cutoff = time - grace;
            s.cursor = "";
            s.error = null;
          }
          this.save(s);
          return s;
        }
        if (s.phase === "scan") {
          const rows = this.db.prepare("SELECT id,space_id,kind,revision,state,envelope FROM personal_objects WHERE id>? ORDER BY id LIMIT 32").all(s.cursor);
          for (const r of rows) {
            this.inspect(r, s.cutoff);
            s.cursor = r.id;
            if (performance.now() - started >= 8) break;
          }
          if (!rows.length) {
            s.phase = "trace";
            s.cursor = "";
          }
        } else if (s.phase === "trace") {
          const rows = this.db.prepare("SELECT id FROM personal_auth_gc_nodes WHERE marked=1 AND processed=0 ORDER BY id LIMIT 32").all();
          for (const n of rows) {
            this.db.prepare("UPDATE personal_auth_gc_nodes SET marked=1 WHERE id IN(SELECT target FROM personal_auth_gc_edges WHERE source=?)").run(n.id);
            this.db.prepare("UPDATE personal_auth_gc_nodes SET processed=1 WHERE id=?").run(n.id);
            if (performance.now() - started >= 8) break;
          }
          if (!rows.length) {
            s.phase = "sweep";
            s.cursor = "";
          }
        } else if (s.phase === "sweep") {
          const rows = this.db.prepare("SELECT * FROM personal_auth_gc_nodes WHERE id>? ORDER BY id LIMIT 32").all(s.cursor);
          for (const n of rows) {
            if (n.kind !== null && n.marked === 0 && n.expires_at !== null && n.expires_at <= s.cutoff) {
              this.erase(n, time);
              s.erased++;
            }
            s.cursor = n.id;
            if (performance.now() - started >= 8) break;
          }
          if (!rows.length) s.phase = "idle";
          s.sequence = this.seq();
        }
        this.save(s);
        return s;
      }).immediate());
    } catch {
      snapshot = this.status();
      this.db.transaction(() => {
        snapshot.phase = "failed";
        snapshot.error = "authentication_retention_failed_closed";
        snapshot.sequence = this.seq();
        snapshot.boundary = boundary;
        this.save(snapshot);
      }).immediate();
      return snapshot;
    }
  }
  start() {
    if (!this.stopped) return;
    this.stopped = false;
    const tick = () => {
      if (this.stopped) return;
      const result = this.step();
      this.timer = setTimeout(tick, ["idle", "failed"].includes(result.phase) || !this.boundary() ? 3e4 : 0);
      this.timer.unref();
    };
    this.timer = setTimeout(tick, 0);
    this.timer.unref();
  }
  dispose() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = void 0;
  }
}
export {
  PersonalAuthMaintenance
};
