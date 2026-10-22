import { HostError, identifier } from "@anyvia/contracts/host";
import { escapeLiteral } from "pg";
import type { ReadSet } from "../../modules/execution/ports/database.js";
import { executionTables, executionTableName } from "../execution-schema.js";

/** Only generated read-query parameters are rendered. Never accept caller SQL. */
export function postgresParameterLiteral(value: unknown): string {
    if (value === null) return "NULL";
    if (typeof value === "string" && !value.includes("\0")) return escapeLiteral(value);
    if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
    if (Array.isArray(value) && value.every(item => typeof item === "string" && !item.includes("\0"))) return `ARRAY[${value.map(item => escapeLiteral(item)).join(",")}]::text[]`;
    throw new HostError("INVALID_REQUEST");
}
export function inlinePostgresReads(query: { sql: string; values: unknown[] }): string {
  return query.sql.replace(/\$(\d+)/g, (_, index: string) => { const at = Number(index) - 1; if (at < 0 || at >= query.values.length) throw new HostError("INVALID_REQUEST"); return postgresParameterLiteral(query.values[at]); });
}

/** A complete dependency graph is read in one statement on the already borrowed
 * transaction connection. Each source retains the same ordering/truncation and
 * reference bound as the synchronous SQLite adapter. No authorization is cached.
 * specializeMetadata is used only by the explicit plan-control diagnostic;
 * production callers retain the original parameterized query and auto plans. */
export function postgresReads(tenant: string, reads: ReadSet[], specializeMetadata = false): { sql: string; values: unknown[] } {
  identifier(tenant); if (new Set(reads.map(read => read.name)).size !== reads.length) throw new HostError("INVALID_REQUEST");
  const values: unknown[] = [tenant], definitions: string[] = [], outputs: string[] = [], resolved = new Map<string, { name: string; limit: number }>();
  const parameter = (value: unknown) => { values.push(value); return `$${values.length}`; }, pending = [...reads];
  while (pending.length) {
    const ready = pending.filter(read => !read.idsFrom || (Array.isArray(read.idsFrom.read) ? read.idsFrom.read : [read.idsFrom.read]).every(name => resolved.has(name)));
    if (!ready.length) throw new HostError("INVALID_REQUEST");
    for (const read of ready) {
      if (!Object.hasOwn(executionTables, read.table)) throw new HostError("INVALID_REQUEST");
      const columns = new Set(["id", "created_at", "revision", ...Object.keys(executionTables[read.table].columns ?? {})]), limit = read.limit ?? 10000, order = read.order ?? "id", idColumn = read.idsFrom?.column ?? "id";
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000) throw new HostError("CAPACITY_EXHAUSTED");
      if (!columns.has(order) || !columns.has(idColumn) || [...Object.keys(read.where ?? {}), ...Object.keys(read.after ?? {}), ...Object.keys(read.before ?? {})].some(key => !columns.has(key))) throw new HostError("INVALID_REQUEST");
      if (read.seek && (order !== "created_at" || !read.descending || !Number.isSafeInteger(read.seek.at) || read.seek.at < 0)) throw new HostError("INVALID_REQUEST"); if (read.seek) identifier(read.seek.id);
      const name = "r" + resolved.size, conditions = ["tenant_id=$1"], referenceQueries: string[] = [];
      if (read.ids) { if (read.ids.length > 4096) throw new HostError("CAPACITY_EXHAUSTED"); read.ids.forEach(identifier); referenceQueries.push(`SELECT unnest(${parameter(read.ids)}::text[]) AS value`); }
      if (read.idsFrom) {
        const fields = Array.isArray(read.idsFrom.field) ? read.idsFrom.field : [read.idsFrom.field], sources = Array.isArray(read.idsFrom.read) ? read.idsFrom.read : [read.idsFrom.read], prefix = read.idsFrom.prefix ?? "";
        if (typeof prefix !== "string" || prefix.length > 128 || fields.some(field => !/^[a-z_]+(?:\.[a-z_]+)*$/u.test(field))) throw new HostError("INVALID_REQUEST");
        for (const source of sources) for (const field of fields) { const from = resolved.get(source)!; referenceQueries.push(`SELECT ${parameter(prefix)}::text || (item.value #>> '{}') AS value FROM (SELECT data FROM ${from.name} ORDER BY read_order LIMIT ${from.limit}) source CROSS JOIN LATERAL jsonb_path_query(source.data::jsonb,${parameter("lax $." + field + "[*]")}::jsonpath) item(value) WHERE jsonb_typeof(item.value)='string'`); }
      }
      const references = read.ids !== undefined || read.idsFrom !== undefined;
      if (references) { definitions.push(`${name}_refs AS MATERIALIZED (SELECT DISTINCT value FROM (${referenceQueries.length ? referenceQueries.join(" UNION ALL ") : "SELECT NULL::text AS value WHERE false"}) gathered LIMIT 4097)`); conditions.push(`${idColumn} IN (SELECT value FROM ${name}_refs)`); }
      for (const [column, value] of Object.entries(read.where ?? {})) conditions.push(value === null ? `${column} IS NULL` : `${column}=${specializeMetadata && ["state", "operation", "direction"].includes(column) && typeof value === "string" && value.length <= 128 ? postgresParameterLiteral(value) : parameter(value)}`);
      for (const [column, value] of Object.entries(read.after ?? {})) conditions.push(`${column}>${parameter(value)}`);
      for (const [column, value] of Object.entries(read.before ?? {})) conditions.push(`${column}<${parameter(value)}`);
      if (read.seek) conditions.push(`(created_at,id)<(${parameter(read.seek.at)}::bigint,${parameter(read.seek.id)}::text)`);
      const ordering = order === "position" ? "CAST(position AS BIGINT),id" : order === "created_at" ? `created_at ${read.descending ? "DESC" : "ASC"},id ${read.descending ? "DESC" : "ASC"}` : `${order},id`;
      definitions.push(`${name} AS MATERIALIZED (SELECT data,row_number() OVER(ORDER BY ${ordering}) AS read_order FROM ${executionTableName(read.table)} WHERE ${conditions.join(" AND ")} ORDER BY ${ordering} LIMIT ${specializeMetadata ? limit + 1 : parameter(limit + 1)})`);
      const label = parameter(read.name);
      outputs.push(`SELECT ${label}::text AS read_name,data,read_order,NULL::text[] AS reference_ids FROM ${name}`);
      outputs.push(`SELECT ${label}::text AS read_name,NULL::text AS data,-1::bigint AS read_order,${references ? `ARRAY(SELECT value FROM ${name}_refs)` : "NULL::text[]"} AS reference_ids`);
      resolved.set(read.name, { name, limit }); pending.splice(pending.indexOf(read), 1);
    }
  }
  return { sql: definitions.length ? `WITH ${definitions.join(",")} SELECT * FROM (${outputs.join(" UNION ALL ")}) requested ORDER BY read_name,read_order` : "SELECT NULL::text AS read_name,NULL::text AS data,0::bigint AS read_order,NULL::text[] AS reference_ids WHERE false", values: definitions.length ? values : [] };
}
