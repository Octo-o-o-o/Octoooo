/**
 * 助手回复前的身份有效性判定：与传输（WS socket / HTTP 响应）解耦。
 * 等待模型期间设备可能被撤销、换绑或收缩 scope，写回前必须再用此函数复核。
 */
export function assistantIdentityStillValid(input: {
  ready: boolean;
  current: { token_hash: string; revoked_at: string | null; scopes: readonly string[] } | null;
  expectedTokenHash: string;
  authorizationActive: boolean;
  requiredScopes?: readonly string[];
}): boolean {
  const required = input.requiredScopes ?? ["activity:view"];
  return input.ready
    && input.current !== null
    && input.current.token_hash === input.expectedTokenHash
    && input.current.revoked_at === null
    && input.authorizationActive
    && required.some((scope) => input.current!.scopes.includes(scope));
}
