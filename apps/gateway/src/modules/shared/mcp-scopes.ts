/** OAuth transport scopes are separate from exact per-subject domain grants. */
export const mcpScopes = ["data:read", "memory:propose", "receipt:write", "product:respond", "events:subscribe"] as const;
export type McpScope = typeof mcpScopes[number];
export function canonicalMcpScopes(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 128 || !/^[a-z:]+(?: [a-z:]+)*$/.test(input)) return null;
  const values = input.split(" ");
  if (!values.includes("data:read") || new Set(values).size !== values.length ||
    values.some(value => !(mcpScopes as readonly string[]).includes(value))) return null;
  return values.sort().join(" ");
}
