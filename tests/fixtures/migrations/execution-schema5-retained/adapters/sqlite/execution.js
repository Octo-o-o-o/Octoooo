import { lstatSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { canonicalHost, decimal, HostError, identifier } from "@anyvia/contracts/host";
import { entityColumns, executionSchema, executionUpgrade1To2, executionUpgrade2To3, executionUpgrade3To4, executionUpgrade4To5, executionTables, EXECUTION_SCHEMA_VERSION } from "../execution-schema.js";
import { referencedIds } from "../execution-reads.js";
/** Dedicated collaboration database. Never opens or migrates the installed personal database. */
export class SqliteExecutionDatabase {
    db;
    options;
    engine = "sqlite";
    fileIdentity;
    constructor(db, options = {}) {
        this.db = db;
        this.options = options;
        const path = db.name === ":memory:" || !db.name ? null : resolve(db.name), stat = path ? lstatSync(path) : null;
        if (path && (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1 || realpathSync(path) !== path))
            throw new HostError("RESTORE_QUARANTINED");
        this.fileIdentity = path ? { path, dev: stat.dev, ino: stat.ino } : null;
        this.assertCurrent();
        db.pragma("foreign_keys=ON");
        db.pragma("journal_mode=WAL");
        db.pragma("synchronous=FULL");
        db.pragma("busy_timeout=5000");
        if (options.migrate && !db.prepare("SELECT 1 FROM sqlite_master WHERE name='collaboration_schema_version'").get())
            db.transaction(() => db.exec(executionSchema("sqlite"))).immediate();
        const versions = db.prepare("SELECT version FROM collaboration_schema_version").all();
        if (versions.length !== 1)
            throw new HostError('PROTOCOL_INCOMPATIBLE');
        if ([1, 2, 3, 4].includes(versions[0].version) && options.migrate)
            db.transaction(() => {
                this.assertCurrent();
                const current = db.prepare('SELECT version FROM collaboration_schema_version').all();
                if (current.length !== 1 || ![1, 2, 3, 4, EXECUTION_SCHEMA_VERSION].includes(current[0].version))
                    throw new HostError('PROTOCOL_INCOMPATIBLE');
                if (current[0].version === 1)
                    db.exec(executionUpgrade1To2('sqlite'));
                if (current[0].version <= 2)
                    db.exec(executionUpgrade2To3('sqlite'));
                if (current[0].version <= 3)
                    db.exec(executionUpgrade3To4('sqlite'));
                if (current[0].version <= 4)
                    db.exec(executionUpgrade4To5('sqlite'));
                this.assertCurrent();
            }).immediate();
        if (db.prepare("SELECT version FROM collaboration_schema_version").get().version !== EXECUTION_SCHEMA_VERSION)
            throw new HostError("PROTOCOL_INCOMPATIBLE");
    }
    assertCurrent() {
        if (this.fileIdentity) {
            try {
                const stat = lstatSync(this.fileIdentity.path);
                if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink !== 1 || stat.dev !== this.fileIdentity.dev || stat.ino !== this.fileIdentity.ino || realpathSync(this.fileIdentity.path) !== this.fileIdentity.path)
                    throw new Error("database_identity_changed");
            }
            catch {
                throw new HostError("RESTORE_QUARANTINED");
            }
        }
        this.options.writerGuard?.();
    }
    async transact(scope, plan) {
        this.assertCurrent();
        identifier(scope.tenant);
        identifier(scope.actor);
        identifier(scope.requestId);
        if (!Number.isSafeInteger(scope.observedAt) || scope.observedAt < 0 || this.db.inTransaction || plan.apply.constructor.name === "AsyncFunction")
            throw new HostError("INVALID_REQUEST");
        if (plan.metadataOnly && (!plan.readOnly || !scope.service || scope.session || scope.device || plan.reads.some(read => !["tenants", "memberships", "nodes", "profiles", "checkouts", "streams", "tasks", "fairness", "agent_actions", "approvals", "instances", "host_prepares", "attempts", "grants"].includes(read.table))))
            throw new HostError("AUTH_REVOKED");
        const clockScope = scope.vault ? `vault:${scope.vault}` : `actor:${scope.actor}`;
        const observed = this.db.transaction(() => {
            const guard = this.db.prepare("SELECT authority_id FROM collaboration_tenant_guard WHERE tenant_id=?").get(scope.tenant);
            if (!guard)
                throw new HostError("TENANT_MISMATCH");
            const row = this.db.prepare("SELECT high_water FROM collaboration_clock_floor WHERE tenant_id=? AND clock_scope=? AND authority_id=?").get(scope.tenant, clockScope, guard.authority_id);
            const observedAt = this.options.wallClock?.() ?? scope.observedAt;
            if (!Number.isSafeInteger(observedAt) || observedAt < 0)
                throw new HostError("INVALID_REQUEST");
            if (row && observedAt < row.high_water && !plan.readOnly)
                throw new HostError("AUTH_REVOKED");
            const effective = Math.max(observedAt, row?.high_water ?? 0);
            this.db.prepare("INSERT INTO collaboration_clock_floor VALUES(?,?,?,?) ON CONFLICT(tenant_id,clock_scope,authority_id) DO UPDATE SET high_water=excluded.high_water").run(scope.tenant, clockScope, guard.authority_id, effective);
            this.assertCurrent();
            return effective;
        }).immediate();
        return this.db.transaction(() => {
            this.assertCurrent();
            const guard = this.db.prepare("SELECT high_water,quarantined FROM collaboration_tenant_guard WHERE tenant_id=?").get(scope.tenant);
            if (!guard)
                throw new HostError("TENANT_MISMATCH");
            if (Number(guard.quarantined) !== 0 && !plan.readOnly && scope.recoveryAuthorization !== true)
                throw new HostError("RESTORE_QUARANTINED");
            if (scope.session) {
                const row = this.db.prepare("SELECT data FROM collaboration_auth_sessions WHERE tenant_id=? AND id=?").get(scope.tenant, scope.session.id);
                const session = row ? JSON.parse(row.data) : null;
                const deviceRow = this.db.prepare("SELECT data FROM collaboration_devices WHERE tenant_id=? AND id=?").get(scope.tenant, scope.device);
                const device = deviceRow ? JSON.parse(deviceRow.data) : null;
                if (!session || session.state !== "active" || session.user_id !== scope.actor || session.device_id !== scope.device || String(session.refresh_generation) !== scope.session.generation || Number(session.expires_at) <= observed || !device || device.revoked_at !== null || session.device_generation !== device.credential_generation)
                    throw new HostError("AUTH_REVOKED");
            }
            const time = observed;
            this.db.prepare("UPDATE collaboration_tenant_guard SET high_water=MAX(high_water,?) WHERE tenant_id=?").run(time, scope.tenant);
            const rows = new Map();
            for (const read of plan.reads) {
                if (!Object.hasOwn(executionTables, read.table) || rows.has(read.name))
                    throw new HostError("INVALID_REQUEST");
                const columns = new Set(["id", "created_at", "revision", ...Object.keys(executionTables[read.table].columns ?? {})]);
                const where = Object.entries(read.where ?? {});
                if (where.some(([key]) => !columns.has(key)))
                    throw new HostError("INVALID_REQUEST");
                const after = Object.entries(read.after ?? {});
                if (after.some(([key]) => !columns.has(key)))
                    throw new HostError("INVALID_REQUEST");
                const before = Object.entries(read.before ?? {});
                if (before.some(([key]) => !columns.has(key)))
                    throw new HostError("INVALID_REQUEST");
                const ids = referencedIds(read, rows), idColumn = read.idsFrom?.column ?? "id";
                if (!columns.has(idColumn))
                    throw new HostError("INVALID_REQUEST");
                const limit = read.limit ?? 10000;
                if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000)
                    throw new HostError("CAPACITY_EXHAUSTED");
                const order = read.order ?? "id";
                if (!columns.has(order))
                    throw new HostError("INVALID_REQUEST");
                if (read.seek && (order !== "created_at" || !read.descending || !Number.isSafeInteger(read.seek.at) || read.seek.at < 0))
                    throw new HostError("INVALID_REQUEST");
                if (read.seek)
                    identifier(read.seek.id);
                const found = this.db.prepare(`SELECT data FROM collaboration_${read.table} WHERE tenant_id=?${where.map(([key, v]) => ` AND ${key}${v === null ? " IS NULL" : "=?"}`).join("")}${after.map(([key]) => ` AND ${key}>?`).join("")}${before.map(([key]) => ` AND ${key}<?`).join("")}${ids === null ? "" : ids.length ? ` AND ${idColumn} IN (${ids.map(() => "?").join(",")})` : " AND 0=1"}${read.seek ? " AND (created_at,id)<(?,?)" : ""} ORDER BY ${order}${read.descending ? " DESC" : ""},id${read.descending ? " DESC" : ""} LIMIT ?`).all(scope.tenant, ...where.filter(([, v]) => v !== null).map(([, v]) => v), ...after.map(([, v]) => v), ...before.map(([, v]) => v), ...(ids ?? []), ...(read.seek ? [read.seek.at, read.seek.id] : []), limit + 1);
                if (found.length > limit && !read.truncate)
                    throw new HostError("CAPACITY_EXHAUSTED");
                rows.set(read.name, found.slice(0, limit).map(row => JSON.parse(row.data)));
            }
            const applied = plan.apply(rows, time);
            if (applied && typeof applied.then === "function")
                throw new HostError("INVALID_REQUEST");
            if (applied.result && typeof applied.result.then === "function")
                throw new HostError("INVALID_REQUEST");
            if (plan.readOnly && applied.writes.length)
                throw new HostError("AUTH_REVOKED");
            for (const write of applied.writes) {
                identifier(write.value.id);
                decimal(write.value.revision);
                const fields = entityColumns(write.table, write.value);
                const values = [canonicalHost(write.value), write.value.revision, ...Object.values(fields)];
                if (write.expectedRevision === null)
                    this.db.prepare(`INSERT INTO collaboration_${write.table}(tenant_id,id,created_at,data,revision${Object.keys(fields).map(k => `,${k}`).join("")}) VALUES(?,?,?${values.map(() => ",?").join("")})`).run(scope.tenant, write.value.id, time, ...values);
                else {
                    if (BigInt(write.value.revision) !== BigInt(write.expectedRevision) + 1n)
                        throw new HostError("IDEMPOTENCY_CONFLICT");
                    const result = this.db.prepare(`UPDATE collaboration_${write.table} SET data=?,revision=?${Object.keys(fields).map(k => `,${k}=?`).join("")} WHERE tenant_id=? AND id=? AND revision=?`).run(...values, scope.tenant, write.value.id, write.expectedRevision);
                    if (result.changes !== 1)
                        throw new HostError("IDEMPOTENCY_CONFLICT");
                }
            }
            this.assertCurrent();
            return applied.result;
        }).immediate();
    }
    async close() { this.db.close(); }
}
//# sourceMappingURL=execution.js.map