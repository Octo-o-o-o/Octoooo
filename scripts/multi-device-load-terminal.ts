import { writeFileSync } from "node:fs";
import type { Pool, PoolClient } from "pg";
import type { LoadRequest } from "./multi-device-load-evidence.js";

/** Original-ID lookup only. Never submit a replacement or consume an effect. */
export async function lookupLoadRequests(pool: Pool, requests: readonly LoadRequest[]) {
  if (requests.length > 50000) throw new Error("Original request lookup bound exceeded");
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY; SET LOCAL statement_timeout='10000'");
    const rows = (await client.query("WITH original AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(tenant text,client_request_id text)) SELECT t.tenant_id AS tenant,t.client_request_id,t.id,t.state FROM original r JOIN collaboration.tasks t ON t.tenant_id=r.tenant AND t.client_request_id=r.client_request_id AND t.actor_id='alice' ORDER BY t.tenant_id,t.client_request_id", [JSON.stringify(requests.map(({ tenant, client_request_id }) => ({ tenant, client_request_id })))])).rows as Array<{ tenant: string; client_request_id: string; id: string; state: string }>;
    await client.query("COMMIT"); return rows;
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
  finally { client.release(); }
}

/** After traffic and Gateway shutdown only; no workload, authority or verdict changes. */
export async function recordLoadTerminalState(pool: Pool, output: string, accepted: Array<{ tenant: string; id: string }>): Promise<void> {
  if (accepted.length > 50000) throw new Error("Terminal evidence bound exceeded");
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query("BEGIN READ ONLY; SET LOCAL statement_timeout='10000'");
    const observed = (await client.query("SELECT extract(epoch FROM clock_timestamp())*1000 AS at_ms")).rows[0];
    const tasks = (await client.query("WITH accepted AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS a(tenant text,id text)), detail AS MATERIALIZED (SELECT t.tenant_id,t.id,t.created_at,t.state,t.data::jsonb AS d FROM accepted a JOIN collaboration.tasks t ON t.tenant_id=a.tenant AND t.id=a.id) SELECT tenant_id,id,created_at::text,state,d->>'execution' AS execution,d->>'reason' AS reason,d->>'deadline' AS deadline,d->>'attempt_id' AS attempt_id,d->>'native_session_id' AS native_session_id FROM detail ORDER BY tenant_id,id", [JSON.stringify(accepted)])).rows;
    const tenants = [...new Set(accepted.map(row => row.tenant))];
    const effects = (await client.query("WITH detail AS MATERIALIZED (SELECT tenant_id,id,created_at,state,operation,data::jsonb AS d FROM collaboration.effects WHERE tenant_id=ANY($1::text[]) LIMIT 120001) SELECT tenant_id,id,created_at::text,state,operation,d#>>'{ticket,task_id}' AS task_id,d#>>'{ticket,issued_at}' AS issued_at,d#>>'{ticket,expires_at}' AS expires_at FROM detail ORDER BY tenant_id,id", [tenants])).rows;
    const deliveries = (await client.query("SELECT tenant_id,id,effect_id,node_id,stream_id,position::text,durable_ack,created_at::text FROM collaboration.deliveries WHERE tenant_id=ANY($1::text[]) ORDER BY tenant_id,id LIMIT 120001", [tenants])).rows;
    await client.query("COMMIT");
    writeFileSync(output, JSON.stringify({ status: effects.length > 120000 || deliveries.length > 120000 ? "TRUNCATED" : "COMPLETE", scope: "Read-only actual owned synthetic PG after traffic/Gateway shutdown; original IDs and state only, no bodies, tickets, credentials or acceptance substitution", observed, accepted_tasks: accepted.length, tasks, effects, deliveries }), { mode: 0o600, flag: "wx" });
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => {});
    writeFileSync(output, JSON.stringify({ status: "UNAVAILABLE", code: String((error as { code?: string }).code ?? "observation_failed"), scope: "Post-traffic evidence only; original failure/verdict preserved" }), { mode: 0o600, flag: "wx" });
  } finally { client?.release(); }
}
