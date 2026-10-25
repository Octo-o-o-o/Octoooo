import { HostError, identifier } from "@anyvia/contracts/host";
import { integrationOpaqueToken } from "@anyvia/contracts/integration-digest";
import type { ReadSet, StoredEntity } from "../modules/execution/ports/database.js";

export function referencedIds(read: ReadSet, rows: ReadonlyMap<string, StoredEntity[]>): string[] | null {
  if (!read.idsFrom && !read.ids) return null;
  const source = read.idsFrom ? (Array.isArray(read.idsFrom.read) ? read.idsFrom.read : [read.idsFrom.read]).flatMap(name => { const values = rows.get(name); if (!values) throw new HostError("INVALID_REQUEST"); return values; }) : [];
  const paths = read.idsFrom ? Array.isArray(read.idsFrom.field) ? read.idsFrom.field : [read.idsFrom.field] : [];
  if (paths.some(path => !/^[a-z_]+(?:\.[a-z_]+)*$/.test(path))) throw new HostError("INVALID_REQUEST");
  function select(value: unknown, fields: string[]): unknown[] { if (Array.isArray(value)) return value.flatMap(item => select(item, fields)); if (!fields.length) return [value]; if (!value || typeof value !== "object") return []; const [key, ...rest] = fields; return select((value as Record<string, unknown>)[key!], rest); }
  const ids = [...new Set([...(read.ids ?? []), ...source.flatMap(row => paths.flatMap(path => select(row, path.split(".")))).filter((v): v is string => typeof v === "string").map(v => `${read.idsFrom?.prefix ?? ""}${v}`)])];
  if (ids.length > 4096) throw new HostError("CAPACITY_EXHAUSTED");
  // Instance primary keys include externally assigned Native opaque IDs. A
  // foreign-key selection such as instances.node_id remains in the Host domain.
  const validate = read.table === "instances" && (read.idsFrom?.column ?? "id") === "id" ? integrationOpaqueToken : identifier;
  ids.forEach(validate); return ids;
}
