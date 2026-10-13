import type { PresentationCap } from "@anyvia/contracts/types";
import { ApplicationError } from "../../shared/error.js";
export interface QueryGrant {
  source_ids: string[];
  activity_ids: string[];
  source_keys: string[];
  include_history: boolean;
  /** 一次授权覆盖当前与之后出现的来源、用量、消耗和事项，不再按条登记。 */
  all_capabilities?: boolean;
}

export interface AuthorizationRow {
  device_id: string;
  binding_id: string;
  authorization_started_at: string;
  generation: number;
  mode: "legacy" | "explicit";
  grant_json: string;
  since_activity_sequence: number;
  parent_id: string | null;
  parent_binding_id: string | null;
}

export const emptyGrant: QueryGrant = {
  source_ids: [], activity_ids: [], source_keys: [], include_history: false,
};
const ranks: Record<PresentationCap, number> = { silent: 0, summary: 1, full: 2 };
export function minimum(a: PresentationCap, b: PresentationCap): PresentationCap {
  return ranks[a] < ranks[b] ? a : b;
}

export function parseQueryGrant(value: unknown): QueryGrant {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ApplicationError("查询授权格式无效");
  }
  const record = value as Record<string, unknown>;
  const allowed = [...Object.keys(emptyGrant), "all_capabilities"];
  if (Object.keys(record).some((key) => !allowed.includes(key)) || typeof record.include_history !== "boolean" ||
      (record.all_capabilities !== undefined && typeof record.all_capabilities !== "boolean")) {
    throw new ApplicationError("查询授权字段无效");
  }
  const lists = ["source_ids", "activity_ids", "source_keys"] as const;
  const result: QueryGrant = { ...emptyGrant, include_history: record.include_history, all_capabilities: record.all_capabilities === true };
  for (const key of lists) {
    const list = record[key];
    if (!Array.isArray(list) || list.length > 128 || list.some((id) =>
      typeof id !== "string" || id.length < 1 || id.length > 256 || /[\s*]/.test(id) || [...id].some((char) => char.charCodeAt(0) < 32))) {
      throw new ApplicationError("查询授权身份列表无效");
    }
    result[key] = [...new Set(list as string[])].sort();
  }
  return result;
}
