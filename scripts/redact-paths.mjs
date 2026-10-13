import { isCanonicalLoopbackHost } from "./endpoint.mjs";

const PRIVATE_IPV4 =
  /\b(?:127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2})\b/g;
const CREDENTIAL_LIKE = /\b[A-Za-z0-9_-]{40,}\b/g;

function isLoopbackToken(token) {
  try {
    return isCanonicalLoopbackHost(token);
  } catch {
    return false;
  }
}

export function redactPrivateAddresses(text) {
  let result = String(text);
  result = result.replace(/\[[0-9a-fA-F:.]+\]/gi, (full) => {
    const inner = full.slice(1, -1);
    return isLoopbackToken(inner) ? "[addr]" : full;
  });
  result = result.replace(/(?<![A-Za-z0-9-])localhost(?![A-Za-z0-9-])/gi, "[addr]");
  result = result.replace(/[0-9a-fA-F:.]+/gi, (token) =>
    token.includes(":") && isLoopbackToken(token) ? "[addr]" : token,
  );
  return result.replace(PRIVATE_IPV4, "[addr]");
}

export function redactPaths(text) {
  let result = String(text).replaceAll("\r\n", "\n");
  result = result.replace(/^\s*at\s+[^\n]+$/gm, " at [stack]");
  result = result.replace(
    /file:\/\/[^\s/<>]*(?:\/+[A-Za-z]:)?(?:\/+[^/\n<>]+)+/g,
    "[path]",
  );
  result = result.replace(/\\\\[^\\/\n]+(?:[\\/][^\\/\n]+)+/g, "[path]");
  result = result.replace(/(?<!:)\/\/[^\\/\n]+(?:[\\/][^\\/\n]+)+/g, "[path]");
  result = result.replace(
    /(?<![A-Za-z0-9])[A-Za-z]:\\(?:[^\\\n]+\\)*[^\\\n]+/g,
    "[path]",
  );
  result = result.replace(
    /(?<![A-Za-z0-9])[A-Za-z]:\/(?:[^/\n]+\/)*[^/\n]+/g,
    "[path]",
  );
  result = result.replace(
    /(^|[^A-Za-z0-9_./])(\/(?:bin|[^/\n\\]+)(?:\/[^/\n\\]+)*)/g,
    "$1[path]",
  );
  result = result.replace(
    /(?:src|tests|scripts|web|dist|node_modules)\/[\w./-]+\.(?:ts|js|mjs|cjs|mts):\d+(?::\d+)?/g,
    "[stack]",
  );
  return result;
}

export function redactExactSecrets(text, secrets = []) {
  let result = String(text);
  const unique = [];
  const seen = new Set();
  for (const secret of secrets) {
    if (typeof secret !== "string" || secret.length === 0 || seen.has(secret)) {
      continue;
    }
    seen.add(secret);
    unique.push(secret);
  }
  unique.sort((left, right) => right.length - left.length);
  for (const secret of unique) {
    result = result.split(secret).join("[redacted]");
  }
  return result;
}

export function redactSensitiveText(text, secrets = []) {
  return redactPrivateAddresses(
    redactPaths(redactExactSecrets(text, secrets)),
  ).replace(CREDENTIAL_LIKE, "[redacted]");
}

export function redactErrorMessage(error, fallback = "未知错误", secrets = []) {
  const raw = error instanceof Error ? error.message : fallback;
  return redactSensitiveText(String(raw).replaceAll(/\s+/g, " ").trim(), secrets);
}
