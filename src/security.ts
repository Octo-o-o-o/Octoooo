import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { deviceScopes, type DeviceScope } from "./types.js";

const weakSecretPatterns = [/^change/i, /^replace/i, /^<.*>$/];

export function issueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function secretsEqual(actual: string, expected: string): boolean {
  const actualHash = Buffer.from(hashToken(actual), "hex");
  const expectedHash = Buffer.from(hashToken(expected), "hex");
  return timingSafeEqual(actualHash, expectedHash);
}

export function tokenMatchesHash(token: string, expectedHash: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(expectedHash)) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(hashToken(token), "hex"),
    Buffer.from(expectedHash, "hex"),
  );
}

export function assertStrongSecret(name: string, value: string | undefined): string {
  if (
    value === undefined ||
    value.length < 24 ||
    weakSecretPatterns.some((pattern) => pattern.test(value))
  ) {
    throw new Error(`${name} 必须设置为至少 24 字符的非示例值`);
  }
  return value;
}

export function assertDistinctSecrets(
  sourceToken: string,
  ownerToken: string,
  callbackSecret?: string,
): void {
  const secrets =
    callbackSecret === undefined
      ? [sourceToken, ownerToken]
      : [sourceToken, ownerToken, callbackSecret];
  if (new Set(secrets).size !== secrets.length) {
    throw new Error("OCTO_SOURCE_TOKEN / OCTO_OWNER_TOKEN / OCTO_CALLBACK_SECRET 不得复用");
  }
}

export function createPairingCode(): string {
  return randomInt(100_000, 1_000_000).toString();
}

export function parseScopes(value: unknown): DeviceScope[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("scopes 必须是非空数组");
  }

  const validScopes = new Set<string>(deviceScopes);
  const scopes = [...new Set(value)];
  if (
    scopes.some(
      (scope): boolean => typeof scope !== "string" || !validScopes.has(scope),
    )
  ) {
    throw new Error("scopes 含未知权限");
  }

  return scopes as DeviceScope[];
}
