import type { ExecutionTable, StoredEntity } from "../modules/execution/ports/database.js";

export const EXECUTION_SCHEMA_VERSION = 6;
const effectImmutableFields=['ticket','signed_ticket','binding_digest','agent_message_id','personal_dispatch_id','action_id','operation','suboperation_index','integration_personal_reference'];
interface TableDefinition { columns?: Record<string, string>; unique?: string[][]; references?: Array<{ columns: string[]; table: ExecutionTable; target?: string[] }>; checks?: string[] }
const ref = (column: string, table: ExecutionTable) => ({ columns: [column], table });
export const executionTables: Record<ExecutionTable, TableDefinition> = {
  scheduler_workers: { columns: { expires_at: "BIGINT NOT NULL" } },
  integration_query_cursors:{columns:{node_id:'TEXT NOT NULL'},unique:[['node_id']],references:[ref('node_id','nodes')]},
  host_prepares: { columns: { node_id: "TEXT NOT NULL", state: "TEXT NOT NULL" }, references: [ref("node_id", "nodes")] },
  tenants: {}, memberships: { columns: { user_id: "TEXT NOT NULL", status: "TEXT NOT NULL" }, unique: [["user_id"]] },
  spaces: { columns: { owner_id: "TEXT NOT NULL" }, references: [ref("owner_id", "memberships")] },
  devices: { columns: { user_id: "TEXT NOT NULL", credential_generation: "BIGINT NOT NULL" }, references: [ref("user_id", "memberships")] },
  nodes: { columns: { owner_id: "TEXT NOT NULL", generation: "BIGINT NOT NULL", connection_epoch: "BIGINT NOT NULL", enrollment_key: "TEXT NOT NULL" }, unique: [["enrollment_key"]], references: [ref("owner_id", "memberships")] },
  instances: { unique: [["id", "node_id"]], columns: { node_id: "TEXT NOT NULL", account_owner: "TEXT NOT NULL", connector_revision: "TEXT NOT NULL" }, references: [ref("node_id", "nodes"), ref("account_owner", "memberships")] },
  checkouts: { unique: [["id", "node_id"]], columns: { node_id: "TEXT NOT NULL", space_id: "TEXT NOT NULL", generation: "BIGINT NOT NULL", active_attempt: "TEXT" }, references: [ref("node_id", "nodes"), ref("space_id", "spaces")] },
  profiles: { columns: { space_id: "TEXT NOT NULL" }, references: [ref("space_id", "spaces")] },
  grants: { columns: { actor_id: "TEXT NOT NULL", space_id: "TEXT NOT NULL", scope: "TEXT NOT NULL", effect_id: "TEXT" }, unique: [["id", "scope"]], references: [ref("actor_id", "memberships"), ref("space_id", "spaces")] },
  budgets: { columns: { owner_id: "TEXT NOT NULL", root_id: "TEXT", scope_kind: "TEXT", space_id: "TEXT" }, references: [ref("owner_id", "memberships"), ref("root_id", "tasks"), ref("space_id", "spaces")], checks: ["scope_kind IS NULL OR scope_kind IN ('tenant','space','actor','root')", "scope_kind <> 'tenant' OR id='scope:tenant'", "scope_kind <> 'space' OR (space_id IS NOT NULL AND id='scope:space:'||space_id)"] },
  tasks: { columns: { actor_id: "TEXT NOT NULL", device_id: "TEXT", space_id: "TEXT NOT NULL", client_request_id: "TEXT NOT NULL", root_id: "TEXT", session_root_id: "TEXT", state: "TEXT NOT NULL" }, unique: [["actor_id", "client_request_id"]], references: [ref("actor_id", "memberships"), ref("device_id", "devices"), ref("space_id", "spaces"), ref("root_id", "tasks"), ref("session_root_id", "tasks")] },
  attempts: { columns: { task_id: "TEXT NOT NULL", node_id: "TEXT NOT NULL", instance_id: "TEXT NOT NULL", checkout_id: "TEXT NOT NULL", ordinal: "BIGINT NOT NULL", unresolved: "INTEGER NOT NULL", fence: "BIGINT NOT NULL" }, unique: [["task_id", "ordinal"]], references: [ref("task_id", "tasks"), ref("node_id", "nodes"), ref("instance_id", "instances"), { columns: ["checkout_id", "node_id"], table: "checkouts", target: ["id", "node_id"] }, { columns: ["instance_id", "node_id"], table: "instances", target: ["id", "node_id"] }], checks: ["unresolved IN (0,1)"] },
  agent_messages: { columns: { task_id: "TEXT NOT NULL", actor_id: "TEXT NOT NULL", state: "TEXT NOT NULL", position: "BIGINT NOT NULL" }, unique: [["task_id", "position"]], references: [ref("task_id", "tasks"), ref("actor_id", "memberships")] },
  agent_actions: { unique: [["message_id", "operation"]], columns: { state: "TEXT NOT NULL", operation: "TEXT NOT NULL", message_id: "TEXT NOT NULL", actor_id: "TEXT NOT NULL" }, references: [ref("message_id", "agent_messages"), ref("actor_id", "memberships")] },
  personal_dispatches: { columns: { task_id: "TEXT NOT NULL", actor_id: "TEXT NOT NULL", state: "TEXT NOT NULL", vault_id: "TEXT" }, references: [ref("task_id", "tasks"), ref("actor_id", "memberships"), ref("vault_id", "vaults")] },
  effects: { columns: { agent_message_id: "TEXT", personal_dispatch_id: "TEXT", action_id: "TEXT", operation: "TEXT NOT NULL", suboperation_index: "BIGINT NOT NULL", target_kind: "TEXT NOT NULL", scope: "TEXT NOT NULL", node_id: "TEXT", instance_id: "TEXT", checkout_id: "TEXT", allocation_id: "TEXT", binding_digest: "TEXT NOT NULL", state: "TEXT NOT NULL" }, unique: [["id", "scope"], ["agent_message_id", "operation", "suboperation_index"], ["personal_dispatch_id", "operation", "suboperation_index"]], references: [ref("agent_message_id", "agent_messages"), ref("personal_dispatch_id", "personal_dispatches"), ref("action_id", "agent_actions"), ref("node_id", "nodes"), { columns: ["instance_id", "node_id"], table: "instances", target: ["id", "node_id"] }, { columns: ["checkout_id", "node_id"], table: "checkouts", target: ["id", "node_id"] }, ref("allocation_id", "allocations")], checks: ["(agent_message_id IS NULL) <> (personal_dispatch_id IS NULL)", "target_kind IN ('native','workspace','infrastructure')", "agent_message_id IS NULL OR target_kind='native'", "action_id IS NULL OR agent_message_id IS NOT NULL", "(target_kind='native' AND node_id IS NOT NULL AND instance_id IS NOT NULL AND checkout_id IS NOT NULL AND allocation_id IS NULL) OR (target_kind='workspace' AND node_id IS NOT NULL AND checkout_id IS NOT NULL AND instance_id IS NULL AND allocation_id IS NULL) OR (target_kind='infrastructure' AND allocation_id IS NOT NULL AND node_id IS NULL AND instance_id IS NULL AND checkout_id IS NULL)"] },
  effect_authorizations: { columns: { effect_id: "TEXT NOT NULL", grant_id: "TEXT NOT NULL", scope: "TEXT NOT NULL", slot: "INTEGER NOT NULL" }, unique: [["effect_id", "grant_id"], ["effect_id", "slot"]], references: [{ columns: ["effect_id", "scope"], table: "effects", target: ["id", "scope"] }, { columns: ["grant_id", "scope"], table: "grants", target: ["id", "scope"] }], checks: ["slot >= 0 AND slot < 4"] },
  deliveries: { columns: { effect_id: "TEXT NOT NULL", node_id: "TEXT NOT NULL", stream_id: "TEXT NOT NULL", position: "BIGINT NOT NULL", durable_ack: "INTEGER NOT NULL" }, unique: [["effect_id"], ["stream_id", "position"]], references: [ref("effect_id", "effects"), ref("node_id", "nodes"), ref("stream_id", "streams")], checks: ["durable_ack IN (0,1)"] },
  receipts: { columns: { effect_id: "TEXT NOT NULL", event_id: "TEXT NOT NULL", phase: "TEXT NOT NULL", outcome: "TEXT" }, unique: [["event_id"]], references: [ref("effect_id", "effects")] },
  integration_receipt_outbox:{columns:{effect_id:'TEXT NOT NULL',native_receipt_id:'TEXT NOT NULL',node_id:'TEXT NOT NULL',state:'TEXT NOT NULL'},unique:[['native_receipt_id']],references:[ref('effect_id','effects'),ref('native_receipt_id','receipts'),ref('node_id','nodes')],checks:["state IN ('pending','confirmed')"]},
  approvals: { columns: { task_id: "TEXT NOT NULL", node_id: "TEXT NOT NULL", native_request_id: "TEXT NOT NULL", state: "TEXT NOT NULL" }, references: [ref("task_id", "tasks"), ref("node_id", "nodes")] },
  sources: { columns: { owner_id: "TEXT NOT NULL", space_id: "TEXT NOT NULL", state: "TEXT NOT NULL" }, references: [ref("owner_id", "memberships"), ref("space_id", "spaces")] },
  artifacts: { columns: { task_id: "TEXT NOT NULL", state: "TEXT NOT NULL" }, references: [ref("task_id", "tasks")] },
  artifact_uploads: { columns: { task_id: "TEXT NOT NULL", owner_id: "TEXT NOT NULL", state: "TEXT NOT NULL" }, references: [ref("task_id", "tasks"), ref("owner_id", "memberships")] },
  allocations: { columns: { owner_id: "TEXT NOT NULL", service_principal: "TEXT NOT NULL", task_id: "TEXT NOT NULL", incarnation: "TEXT NOT NULL", resource_id: "TEXT", state: "TEXT NOT NULL" }, unique: [["incarnation"]], references: [ref("task_id", "tasks")] },
  cleanup_obligations: { columns: { allocation_id: "TEXT NOT NULL", service_principal: "TEXT NOT NULL", state: "TEXT NOT NULL" }, references: [ref("allocation_id", "allocations")] },
  streams: { columns: { principal_id: "TEXT NOT NULL", direction: "TEXT NOT NULL", generation: "BIGINT NOT NULL", position: "BIGINT NOT NULL" }, unique: [["principal_id", "direction", "generation"]] },
  events: { columns: { stream_id: "TEXT NOT NULL", position: "BIGINT NOT NULL", event_id: "TEXT NOT NULL" }, unique: [["stream_id", "position"], ["event_id"]], references: [ref("stream_id", "streams")] },
  snapshots: { columns: { principal_id: "TEXT NOT NULL", stream_id: "TEXT NOT NULL" }, references: [ref("stream_id", "streams")] },
  audit: { columns: { actor_id: "TEXT NOT NULL", operation: "TEXT NOT NULL" } },
  deletions: { columns: { object_id: "TEXT NOT NULL", state: "TEXT NOT NULL", position: "BIGINT NOT NULL" }, unique: [["object_id", "position"]] },
  vaults: { columns: { owner_id: "TEXT NOT NULL", authority_id: "TEXT NOT NULL", generation: "BIGINT NOT NULL" }, references: [ref("owner_id", "memberships")] },
  vault_objects: { columns: { vault_id: "TEXT NOT NULL", object_id: "TEXT NOT NULL" }, unique: [["vault_id", "object_id"]], references: [ref("vault_id", "vaults")] },
  fairness: { columns: { actor_id: "TEXT NOT NULL", space_id: "TEXT NOT NULL", key: "TEXT NOT NULL" }, unique: [["key"]], references: [ref("actor_id", "memberships"), ref("space_id", "spaces")] },
  identities: { columns: { issuer: "TEXT NOT NULL", subject: "TEXT NOT NULL", user_id: "TEXT NOT NULL" }, unique: [["issuer", "subject"]], references: [ref("user_id", "memberships")] },
  auth_sessions: { columns: { user_id: "TEXT NOT NULL", device_id: "TEXT NOT NULL", token_digest: "TEXT NOT NULL", state: "TEXT NOT NULL" }, unique: [["token_digest"]], references: [ref("user_id", "memberships"), ref("device_id", "devices")] },
  pairings: { columns: { device_code_digest: "TEXT NOT NULL", user_code_digest: "TEXT NOT NULL", state: "TEXT NOT NULL" }, unique: [["device_code_digest"], ["user_code_digest"]] },
  invitations: { columns: { issuer: "TEXT NOT NULL", subject: "TEXT NOT NULL", state: "TEXT NOT NULL" } },
  session_shares: { columns: { task_id: "TEXT NOT NULL", session_root_id: "TEXT", recipient_id: "TEXT NOT NULL", state: "TEXT NOT NULL" }, unique: [["task_id", "recipient_id"]], references: [ref("task_id", "tasks"), ref("session_root_id", "tasks"), ref("recipient_id", "memberships")] },
};
export const executionTableName = (table: ExecutionTable): string => `collaboration.${table}`;
export function entityColumns(table: ExecutionTable, value: StoredEntity): Record<string, string | number | null> {
  const result: Record<string, string | number | null> = {};
  const ticket = value.ticket as { target?: Record<string, unknown> } | undefined;
  const target = ticket?.target;
  for (const [name, type] of Object.entries(executionTables[table].columns ?? {})) {
    const v = value[name] ?? (table === "effects" ? name === "scope" ? target?.authorization_scope : target?.[name] : undefined); if (v === undefined || v === null) { if (type.includes("NOT NULL")) throw new Error(`Missing ${table}.${name}`); result[name] = null; }
    else if (table === "deliveries" && name === "durable_ack" && typeof v === "boolean") result[name] = v ? 1 : 0; else if (typeof v === "string" || typeof v === "number") result[name] = v; else throw new Error(`Invalid ${table}.${name}`);
  }
  return result;
}
export function executionSchema(engine: "sqlite" | "postgres"): string {
  const table = (name: ExecutionTable) => engine === "postgres" ? executionTableName(name) : `collaboration_${name}`;
  const tables = Object.entries(executionTables) as Array<[ExecutionTable, TableDefinition]>;
  const json = (path: string, row = "data") => engine === "postgres" ? `(${row}::jsonb #>> '{${path.split(".").join(",")}}')` : `json_extract(${row},'$.${path}')`;
  const creates = tables.map(([name, def]) => `CREATE TABLE ${table(name)} (tenant_id TEXT NOT NULL, id TEXT NOT NULL, revision BIGINT NOT NULL CHECK(revision>0), created_at BIGINT NOT NULL, data TEXT NOT NULL, ${Object.entries(def.columns ?? {}).map(([k, v]) => `${k} ${v}, `).join("")}PRIMARY KEY(tenant_id,id), CHECK(${json("id")}=id AND ${json("revision")}=CAST(revision AS TEXT))${(def.unique ?? []).map(cols => `, UNIQUE(tenant_id,${cols.join(",")})`).join("")}${(def.checks ?? []).map(c => `, CHECK(${c})`).join("")}${engine === "sqlite" ? (def.references ?? []).map(r => `, FOREIGN KEY(tenant_id,${r.columns.join(",")}) REFERENCES ${table(r.table)}(tenant_id,${(r.target ?? ["id"]).join(",")}) DEFERRABLE INITIALLY DEFERRED`).join("") : ""});`);
  if (engine === "postgres") {
    for (const [name, def] of tables) for (const r of def.references ?? []) creates.push(`ALTER TABLE ${table(name)} ADD FOREIGN KEY(tenant_id,${r.columns.join(",")}) REFERENCES ${table(r.table)}(tenant_id,${(r.target ?? ["id"]).join(",")}) DEFERRABLE INITIALLY DEFERRED;`);

  for (const [name] of tables) creates.push(`ALTER TABLE ${table(name)} ENABLE ROW LEVEL SECURITY; ALTER TABLE ${table(name)} FORCE ROW LEVEL SECURITY; CREATE POLICY tenant_scope ON ${table(name)} USING (tenant_id = current_setting('anyvia.tenant', true)) WITH CHECK (tenant_id = current_setting('anyvia.tenant', true));`);
  }
  const immutable: Partial<Record<ExecutionTable, string[]>> = {
    effects: effectImmutableFields,
    attempts: ["task_id", "node_id", "instance_id", "checkout_id", "ordinal", "fence", "resources", "cost_reservation", "budget_ids", "grant_budget_ids", "charge_identity"],
    effect_authorizations: ["effect_id", "grant_id", "scope", "slot"], receipts: ["effect_id", "event_id", "receipt", "amount_micros", "source_digest", "outcome", "phase"],integration_receipt_outbox:['effect_id','native_receipt_id','node_id','format'],
    audit: ["actor_id", "operation", "object_id", "at"], allocations: ["incarnation", "requests", "request_digest", "request", "service_principal"],
    integration_query_cursors:['node_id','format'],
  };
  for (const [name, fields] of Object.entries(immutable) as Array<[ExecutionTable, string[]]>) {
    const changed = fields.map(field => engine === "postgres" ? `(new_data -> '${field}') IS DISTINCT FROM (old_data -> '${field}')` : `${json(field, "NEW.data")} IS NOT ${json(field, "OLD.data")}`).join(" OR ");
    if (engine === "sqlite") creates.push(`CREATE TRIGGER ${name}_immutable BEFORE UPDATE ON ${table(name)} WHEN ${changed} BEGIN SELECT RAISE(ABORT,'immutable_execution_identity'); END; CREATE TRIGGER ${name}_retain BEFORE DELETE ON ${table(name)} BEGIN SELECT RAISE(ABORT,'execution_history_required'); END;`);
    else creates.push(`CREATE FUNCTION collaboration.${name}_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ DECLARE new_data jsonb; old_data jsonb; BEGIN IF TG_OP='DELETE' THEN RAISE EXCEPTION 'execution_history_required'; END IF; new_data := NEW.data::jsonb; old_data := OLD.data::jsonb; IF ${changed} THEN RAISE EXCEPTION 'immutable_execution_identity'; END IF; RETURN NEW; END $$; CREATE TRIGGER ${name}_immutable BEFORE UPDATE OR DELETE ON ${table(name)} FOR EACH ROW EXECUTE FUNCTION collaboration.${name}_immutable();`);
  }
  for (const name of ["nodes", "grants", "budgets"] as const) {
    const fields = name === "nodes" ? ["cpu_millis", "memory_bytes", "gpu_slots", "processes", "disk_bytes", "bandwidth_bytes"].flatMap(field => [`used.${field}`, `approved_capacity.${field}`]) : ["max_calls", "calls_reserved", "calls_settled", "max_cost_micros", "cost_reserved_micros", "cost_settled_micros"];
    // The same complete row is checked for every dimension. Parse PostgreSQL's
    // TEXT once per trigger invocation; all original bounds and null/missing
    // semantics still run against that row, including used <= capacity.
    const row = engine === "postgres" ? "parsed_data" : "NEW.data";
    const checks = fields.map(field => { const v = json(field, row); return engine === "postgres" ? `(${v} IS NULL OR (${v} ~ '^(0|[1-9][0-9]{0,18})$' AND ${v}::numeric<=9223372036854775807))` : `(${v} IS NULL OR (typeof(${v})='text' AND ${v} NOT GLOB '*[^0-9]*' AND length(${v}) BETWEEN 1 AND 19 AND (${v}='0' OR substr(${v},1,1)<>'0') AND (length(${v})<19 OR ${v}<='9223372036854775807')))`; });
    if (name === "nodes") for (const field of ["cpu_millis", "memory_bytes", "gpu_slots", "processes", "disk_bytes", "bandwidth_bytes"]) checks.push(`CAST(${json(`used.${field}`, row)} AS ${engine === "postgres" ? "numeric" : "INTEGER"}) <= CAST(${json(`approved_capacity.${field}`, row)} AS ${engine === "postgres" ? "numeric" : "INTEGER"})`);
    const invalid = `NOT (${checks.join(" AND ")})`;
    if (engine === "sqlite") for (const action of ["INSERT", "UPDATE"]) creates.push(`CREATE TRIGGER ${name}_bounds_${action.toLowerCase()} BEFORE ${action} ON ${table(name)} WHEN ${invalid} BEGIN SELECT RAISE(ABORT,'execution_bounds'); END;`);
    else creates.push(`CREATE FUNCTION collaboration.${name}_bounds() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ DECLARE parsed_data jsonb; BEGIN parsed_data := NEW.data::jsonb; IF ${invalid} THEN RAISE EXCEPTION 'execution_bounds'; END IF; RETURN NEW; END $$; CREATE TRIGGER ${name}_bounds BEFORE INSERT OR UPDATE ON ${table(name)} FOR EACH ROW EXECUTE FUNCTION collaboration.${name}_bounds();`);
  }
  // PG17's pg_stat_replication joins pg_stat_get_activity(NULL), reading every
  // backend on each original admission. Keep its sender/activity intersection
  // and all readiness conditions, but inspect only each WAL sender's PID.
  if (engine === "postgres") creates.push(`CREATE FUNCTION collaboration.synchronous_ready() RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT NOT pg_is_in_recovery() AND current_setting('synchronous_commit') IN ('on','remote_apply') AND EXISTS(SELECT 1 FROM pg_stat_get_wal_senders() w JOIN LATERAL pg_stat_get_activity(w.pid) a ON a.pid=w.pid WHERE w.state='streaming' AND w.sync_state IN ('sync','quorum') AND w.flush_lsn IS NOT NULL) $$; REVOKE ALL ON FUNCTION collaboration.synchronous_ready() FROM PUBLIC;`);
  if (engine === "postgres") creates.push(`CREATE FUNCTION collaboration.advance_clock(p_tenant text,p_scope text,p_observed bigint,p_sync boolean) RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$ DECLARE authority text; effective bigint; BEGIN
    PERFORM set_config('anyvia.tenant',p_tenant,true);
    IF p_observed < 0 THEN RAISE EXCEPTION 'invalid_clock'; END IF;
    IF p_sync AND NOT collaboration.synchronous_ready() THEN RAISE EXCEPTION 'sync_unavailable'; END IF;
    SELECT authority_id INTO authority FROM collaboration.tenant_guard WHERE tenant_id=p_tenant FOR UPDATE;
    IF authority IS NULL THEN RAISE EXCEPTION 'unknown_tenant'; END IF;
    INSERT INTO collaboration.clock_floor(tenant_id,clock_scope,authority_id,high_water) VALUES(p_tenant,p_scope,authority,p_observed)
      ON CONFLICT(tenant_id,clock_scope,authority_id) DO UPDATE SET high_water=EXCLUDED.high_water WHERE collaboration.clock_floor.high_water<EXCLUDED.high_water RETURNING high_water INTO effective;
    IF effective IS NULL THEN SELECT high_water INTO effective FROM collaboration.clock_floor WHERE tenant_id=p_tenant AND clock_scope=p_scope AND authority_id=authority; END IF;
    UPDATE collaboration.tenant_guard SET high_water=effective WHERE tenant_id=p_tenant AND high_water<effective;
    RETURN effective;
  END $$; REVOKE ALL ON FUNCTION collaboration.advance_clock(text,text,bigint,boolean) FROM PUBLIC;`);
  if (engine === "postgres") creates.push(`CREATE FUNCTION collaboration.acquire_authority(p_tenant text,p_scope text,p_read boolean,p_sync boolean) RETURNS TABLE(observed_at bigint,high_water bigint) LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$ BEGIN
    IF p_read THEN PERFORM pg_advisory_lock_shared(hashtextextended('anyvia.execution:'||p_tenant,0)); ELSE PERFORM pg_advisory_lock(hashtextextended('anyvia.execution:'||p_tenant,0)); END IF;
    observed_at := floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
    high_water := collaboration.advance_clock(p_tenant,p_scope,observed_at,p_sync);
    RETURN NEXT;
  END $$; REVOKE ALL ON FUNCTION collaboration.acquire_authority(text,text,boolean,boolean) FROM PUBLIC;`);
  if (engine === "postgres") creates.push(`CREATE FUNCTION collaboration.acquire_authority_batch(p_tenant text,p_scopes text[],p_read boolean,p_sync boolean) RETURNS TABLE(observed_at bigint,clock_scope text,high_water bigint) LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$ BEGIN
    IF cardinality(p_scopes)<1 OR cardinality(p_scopes)>8 THEN RAISE EXCEPTION 'invalid_clock_scopes'; END IF;
    IF p_read THEN PERFORM pg_advisory_lock_shared(hashtextextended('anyvia.execution:'||p_tenant,0)); ELSE PERFORM pg_advisory_lock(hashtextextended('anyvia.execution:'||p_tenant,0)); END IF;
    observed_at := floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
    FOREACH clock_scope IN ARRAY p_scopes LOOP high_water := collaboration.advance_clock(p_tenant,clock_scope,observed_at,p_sync); RETURN NEXT; END LOOP;
  END $$; REVOKE ALL ON FUNCTION collaboration.acquire_authority_batch(text,text[],boolean,boolean) FROM PUBLIC;`);
  creates.push(`CREATE UNIQUE INDEX one_unresolved_attempt ON ${table("attempts")}(tenant_id,task_id) WHERE unresolved=1;`);
  creates.push(`CREATE UNIQUE INDEX one_terminal_receipt ON ${table("receipts")}(tenant_id,effect_id) WHERE phase='terminal' AND outcome <> 'unknown';`);
  for (const [name, columns] of [["host_prepares", ["node_id", "state"]], ["tasks", ["state", "created_at"]], ["tasks", ["actor_id", "id"]], ["tasks", ["root_id", "id"]], ["budgets", ["owner_id", "root_id"]], ["grants", ["actor_id", "space_id"]], ["instances", ["node_id"]], ["checkouts", ["node_id", "space_id"]], ["effects", ["agent_message_id", "operation"]], ["effects", ["personal_dispatch_id", "operation"]], ["receipts", ["effect_id"]], ["deliveries", ["stream_id", "durable_ack", "position"]], ["agent_actions", ["state", "operation"]], ["snapshots", ["principal_id"]], ["session_shares", ["recipient_id", "state"]], ["session_shares", ["session_root_id", "state"]], ["tasks", ["session_root_id", "created_at"]], ["artifact_uploads", ["state", "id"]]] as Array<[ExecutionTable, string[]]>) creates.push(`CREATE INDEX ${name}_${columns.join("_")}_lookup ON ${table(name)}(tenant_id,${columns.join(",")});`);
  for (const [name] of tables) creates.push(`CREATE INDEX ${name}_tenant_time ON ${table(name)}(tenant_id,created_at,id);`);
  creates.push(`CREATE INDEX integration_receipt_outbox_pending ON ${table('integration_receipt_outbox')}(tenant_id,node_id,state,id);`);
  creates.push(`CREATE INDEX integration_effect_query_scan ON ${table('effects')}(tenant_id,node_id,state,id);`);
  const guard = engine === "postgres" ? "collaboration.tenant_guard" : "collaboration_tenant_guard";
  const metadata = engine === "postgres" ? "collaboration.schema_version" : "collaboration_schema_version";
  if (engine === "postgres") creates.push(`ALTER TABLE collaboration.tenant_guard ENABLE ROW LEVEL SECURITY; ALTER TABLE collaboration.tenant_guard FORCE ROW LEVEL SECURITY; CREATE POLICY tenant_scope ON collaboration.tenant_guard USING(tenant_id=current_setting('anyvia.tenant',true)) WITH CHECK(tenant_id=current_setting('anyvia.tenant',true)); ALTER TABLE collaboration.clock_floor ENABLE ROW LEVEL SECURITY; ALTER TABLE collaboration.clock_floor FORCE ROW LEVEL SECURITY; CREATE POLICY tenant_scope ON collaboration.clock_floor USING(tenant_id=current_setting('anyvia.tenant',true)) WITH CHECK(tenant_id=current_setting('anyvia.tenant',true));`);
  return `${engine === "postgres" ? "CREATE SCHEMA collaboration;" : ""}\nCREATE TABLE ${metadata}(version INTEGER NOT NULL); INSERT INTO ${metadata} VALUES(${EXECUTION_SCHEMA_VERSION});\nCREATE TABLE ${guard}(tenant_id TEXT PRIMARY KEY, high_water BIGINT NOT NULL DEFAULT 0, authority_id TEXT NOT NULL, quarantined INTEGER NOT NULL DEFAULT 1);\nCREATE TABLE ${engine === "postgres" ? "collaboration.clock_floor" : "collaboration_clock_floor"}(tenant_id TEXT NOT NULL,clock_scope TEXT NOT NULL,authority_id TEXT NOT NULL,high_water BIGINT NOT NULL,PRIMARY KEY(tenant_id,clock_scope,authority_id));\n${creates.join("\n")}`;
}

/** Apply only while all prior writers are drained. DDL, legacy receipt indexing
 * and the version CAS share one database transaction; callers must not split it.
 * Schema 1 binaries reject the resulting version instead of silently ignoring
 * unfinished cross-authority accounting. This table conveys no permission. */
export function executionUpgrade1To2(engine:'sqlite'|'postgres'):string{
  const table=(name:string)=>engine==='sqlite'?'collaboration_'+name:'collaboration.'+name;
  const out=table('integration_receipt_outbox'),receipts=table('receipts'),effects=table('effects');
  const value=(row:string,key:string)=>engine==='sqlite'?`json_extract(${row},'$.${key}')`:`(${row}::jsonb ->> '${key}')`;
  const fields=['effect_id','native_receipt_id','node_id','format'];
  const changed=fields.map(key=>engine==='sqlite'?`${value('NEW.data',key)} IS NOT ${value('OLD.data',key)}`:`(NEW.data::jsonb -> '${key}') IS DISTINCT FROM (OLD.data::jsonb -> '${key}')`).join(' OR ');
  const statements=[`CREATE TABLE ${out}(tenant_id TEXT NOT NULL,id TEXT NOT NULL,revision BIGINT NOT NULL CHECK(revision>0),created_at BIGINT NOT NULL,data TEXT NOT NULL,effect_id TEXT NOT NULL,native_receipt_id TEXT NOT NULL,node_id TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('pending','confirmed')),PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,native_receipt_id),CHECK(${value('data','id')}=id AND ${value('data','revision')}=CAST(revision AS TEXT)),FOREIGN KEY(tenant_id,effect_id) REFERENCES ${effects}(tenant_id,id) DEFERRABLE INITIALLY DEFERRED,FOREIGN KEY(tenant_id,native_receipt_id) REFERENCES ${receipts}(tenant_id,id) DEFERRABLE INITIALLY DEFERRED,FOREIGN KEY(tenant_id,node_id) REFERENCES ${table('nodes')}(tenant_id,id) DEFERRABLE INITIALLY DEFERRED);`];
  if(engine==='postgres')statements.push(`ALTER TABLE ${out} ENABLE ROW LEVEL SECURITY;ALTER TABLE ${out} FORCE ROW LEVEL SECURITY;CREATE POLICY tenant_scope ON ${out} USING(tenant_id=current_setting('anyvia.tenant',true)) WITH CHECK(tenant_id=current_setting('anyvia.tenant',true));CREATE FUNCTION collaboration.integration_receipt_outbox_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN IF TG_OP='DELETE' THEN RAISE EXCEPTION 'execution_history_required';END IF;IF ${changed} THEN RAISE EXCEPTION 'immutable_execution_identity';END IF;RETURN NEW;END $$;CREATE TRIGGER integration_receipt_outbox_immutable BEFORE UPDATE OR DELETE ON ${out} FOR EACH ROW EXECUTE FUNCTION collaboration.integration_receipt_outbox_immutable();`);
  else statements.push(`CREATE TRIGGER integration_receipt_outbox_immutable BEFORE UPDATE ON ${out} WHEN ${changed} BEGIN SELECT RAISE(ABORT,'immutable_execution_identity');END;CREATE TRIGGER integration_receipt_outbox_retain BEFORE DELETE ON ${out} BEGIN SELECT RAISE(ABORT,'execution_history_required');END;`);
  statements.push(executionIndexLegacyIntegrationReceipts(engine),
  `CREATE INDEX integration_receipt_outbox_pending ON ${out}(tenant_id,node_id,state,id);CREATE INDEX integration_receipt_outbox_tenant_time ON ${out}(tenant_id,created_at,id);UPDATE ${table('schema_version')} SET version=2 WHERE version=1;`);
  return statements.join('\n');
}

/** Schema1 archives have no outbox. Rebuild only the index of their retained
 * receipts, in the import/upgrade transaction; this never confirms a receipt or
 * creates execution permission. Tenant-bound imports cannot touch other rows. */
export function executionIndexLegacyIntegrationReceipts(engine:'sqlite'|'postgres',tenantBound=false):string{
  const table=(name:string)=>engine==='sqlite'?'collaboration_'+name:'collaboration.'+name;
  const object=engine==='sqlite'?'json_object':'json_build_object';
  return`INSERT INTO ${table('integration_receipt_outbox')}(tenant_id,id,revision,created_at,data,effect_id,native_receipt_id,node_id,state) SELECT r.tenant_id,'io:'||r.id,1,r.created_at,CAST(${object}('id','io:'||r.id,'revision','1','format','anyvia.integration.personal-receipt-outbox/1','effect_id',r.effect_id,'native_receipt_id',r.id,'node_id',e.node_id,'state','pending') AS TEXT),r.effect_id,r.id,e.node_id,'pending' FROM ${table('receipts')} r JOIN ${table('effects')} e ON e.tenant_id=r.tenant_id AND e.id=r.effect_id WHERE r.phase='integration'${tenantBound?' AND r.tenant_id='+(engine==='sqlite'?'?':'$1'):''};`;
}

/** Prior writers must be drained before this semantic migration. Existing
 * pending integration effects become query-only; IDs, encrypted inputs,
 * reservations, unknowns and receipt history remain intact. Older adapters
 * reject schema 3, so rolling back code cannot restore handoff eligibility. */
export function executionUpgrade2To3(engine:'sqlite'|'postgres'):string{
  const table=(name:string)=>engine==='sqlite'?'collaboration_'+name:'collaboration.'+name;
  return executionDrainPendingIntegration(engine)+`\nUPDATE ${table('schema_version')} SET version=3 WHERE version=2;`;
}
/** Only scan position is new. No permission, operation eligibility, reservation
 * or unknown receipt changes. Apply under the same exclusive writer fence. */
export function executionUpgrade3To4(engine:'sqlite'|'postgres'):string{
  const table=engine==='sqlite'?'collaboration_integration_query_cursors':'collaboration.integration_query_cursors';
  const node=engine==='sqlite'?'collaboration_nodes':'collaboration.nodes';
  const value=(row:string,key:string)=>engine==='sqlite'?`json_extract(${row},'$.${key}')`:`(${row}::jsonb ->> '${key}')`;
  const changed=['node_id','format'].map(key=>engine==='sqlite'?`${value('NEW.data',key)} IS NOT ${value('OLD.data',key)}`:`(NEW.data::jsonb -> '${key}') IS DISTINCT FROM (OLD.data::jsonb -> '${key}')`).join(' OR ');
  const statements=[`CREATE TABLE ${table}(tenant_id TEXT NOT NULL,id TEXT NOT NULL,revision BIGINT NOT NULL CHECK(revision>0),created_at BIGINT NOT NULL,data TEXT NOT NULL,node_id TEXT NOT NULL,PRIMARY KEY(tenant_id,id),UNIQUE(tenant_id,node_id),CHECK(${value('data','id')}=id AND ${value('data','revision')}=CAST(revision AS TEXT)),FOREIGN KEY(tenant_id,node_id) REFERENCES ${node}(tenant_id,id) DEFERRABLE INITIALLY DEFERRED);`];
  if(engine==='sqlite')statements.push(`CREATE TRIGGER integration_query_cursors_immutable BEFORE UPDATE ON ${table} WHEN ${changed} BEGIN SELECT RAISE(ABORT,'immutable_execution_identity');END;CREATE TRIGGER integration_query_cursors_retain BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'execution_history_required');END;`);
  else statements.push(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;CREATE POLICY tenant_scope ON ${table} USING(tenant_id=current_setting('anyvia.tenant',true)) WITH CHECK(tenant_id=current_setting('anyvia.tenant',true));CREATE FUNCTION collaboration.integration_query_cursors_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN IF TG_OP='DELETE' THEN RAISE EXCEPTION 'execution_history_required';END IF;IF ${changed} THEN RAISE EXCEPTION 'immutable_execution_identity';END IF;RETURN NEW;END $$;CREATE TRIGGER integration_query_cursors_immutable BEFORE UPDATE OR DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION collaboration.integration_query_cursors_immutable();`);
  statements.push(`CREATE INDEX integration_query_cursors_tenant_time ON ${table}(tenant_id,created_at,id);CREATE INDEX integration_effect_query_scan ON ${engine==='sqlite'?'collaboration_effects':'collaboration.effects'}(tenant_id,node_id,state,id);UPDATE ${engine==='sqlite'?'collaboration_schema_version':'collaboration.schema_version'} SET version=4 WHERE version=3;`);
  return statements.join('\n');
}
/** Semantic version fence: old runtimes must reject original-Personal effects
 * instead of treating an empty legacy grant list as generic authorization.
 * No new permissions, budgets or eligibility are created/backfilled. Existing
 * effects and retained accounting bytes stay exact; apply with prior writers
 * drained, under one exclusive migration transaction. */
export function executionUpgrade4To5(engine:'sqlite'|'postgres'):string{
  const changed=effectImmutableFields.map(field=>engine==='sqlite'
    ?`json_extract(NEW.data,'$.${field}') IS NOT json_extract(OLD.data,'$.${field}')`
    :`(NEW.data::jsonb -> '${field}') IS DISTINCT FROM (OLD.data::jsonb -> '${field}')`).join(' OR ');
  const trigger=engine==='sqlite'
    ?`DROP TRIGGER effects_immutable;CREATE TRIGGER effects_immutable BEFORE UPDATE ON collaboration_effects WHEN ${changed} BEGIN SELECT RAISE(ABORT,'immutable_execution_identity');END;`
    :`CREATE OR REPLACE FUNCTION collaboration.effects_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN IF TG_OP='DELETE' THEN RAISE EXCEPTION 'execution_history_required';END IF;IF ${changed} THEN RAISE EXCEPTION 'immutable_execution_identity';END IF;RETURN NEW;END $$;`;
  return trigger+`\nUPDATE ${engine==='sqlite'?'collaboration_schema_version':'collaboration.schema_version'} SET version=5 WHERE version=4;`;
}
/** Semantic writer barrier for Original-bound enrollment/2. No permission,
 * receipt, key, budget or historical eligibility is backfilled. Pre-barrier
 * experimental enrollment/2 rows without their enforcement tag stay closed;
 * published legacy host/1 credentials retain their existing behavior. */
export function executionUpgrade5To6(engine:'sqlite'|'postgres'):string{
  return`UPDATE ${engine==='sqlite'?'collaboration_schema_version':'collaboration.schema_version'} SET version=6 WHERE version=5;`;
}
/** A tenant-bound import uses a SQL parameter, never interpolated identity. */
export function executionDrainPendingIntegration(engine:'sqlite'|'postgres',tenantBound=false):string{
  const table=(name:string)=>engine==='sqlite'?'collaboration_'+name:'collaboration.'+name;
  const data=engine==='sqlite'
    ?"json_set(data,'$.state','integration_unknown','$.reason','contract_upgrade_drain_only','$.revision',CAST(revision+1 AS TEXT))"
    :"CAST(data::jsonb || jsonb_build_object('state','integration_unknown','reason','contract_upgrade_drain_only','revision',CAST(revision+1 AS TEXT)) AS TEXT)";
  return`UPDATE ${table('effects')} SET state='integration_unknown',data=${data},revision=revision+1 WHERE state='integration_pending' AND operation LIKE 'integration:%'${tenantBound?' AND tenant_id='+(engine==='sqlite'?'?':'$1'):''};`;
}
