import { parseQueryGrant, type QueryGrant } from "./authorization.js";
import { sourceInstanceKey, type SourceIdentity } from "./source-observations.js";
import { usageKey, type UsageFact } from "./usage-facts.js";

const GRANT_LIST_LIMIT = 128;

function uniqueKeys(values: readonly string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))];
}

/** 智慧屏/弱面只读查询授权：来源身份 key + 用量 key + 事项来源，覆盖锁屏/事项/用量/语音查询。不抄历史 activity id 或单任务 key。 */
export function composeSurfaceReadGrant(input: {
  identityKeys?: readonly string[];
  identities?: readonly SourceIdentity[];
  observations?: readonly SourceIdentity[];
  usageFacts?: readonly Pick<UsageFact, "provider" | "account" | "window" | "metric">[];
  usageKeys?: readonly string[];
  sourceIds?: readonly string[];
}): QueryGrant {
  const identityKeys = uniqueKeys([
    ...(input.identityKeys ?? []),
    ...(input.identities ?? []).map((item) => sourceInstanceKey(item)),
    ...(input.observations ?? []).map((item) => sourceInstanceKey(item)),
  ]);
  const usageKeys = uniqueKeys([
    ...(input.usageKeys ?? []),
    ...(input.usageFacts ?? []).map((item) => usageKey(item)),
  ]).filter((key) => !identityKeys.includes(key));
  return parseQueryGrant({
    source_ids: uniqueKeys(input.sourceIds ?? []).slice(0, GRANT_LIST_LIMIT),
    activity_ids: [],
    source_keys: [...identityKeys, ...usageKeys].slice(0, GRANT_LIST_LIMIT),
    include_history: true,
  });
}
