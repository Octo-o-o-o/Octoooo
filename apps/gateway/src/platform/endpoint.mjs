import { isIP } from "node:net";

export const DEFAULT_LISTEN_HOST = "127.0.0.1";
export const DEFAULT_LISTEN_PORT = "8787";

function stripIpv6Brackets(host) {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

function ipv4FromMapped(canonical) {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/u.exec(canonical);
  if (dotted?.[1] !== undefined) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u.exec(canonical);
  if (hex?.[1] === undefined || hex[2] === undefined) return undefined;
  const high = Number.parseInt(hex[1], 16);
  const low = Number.parseInt(hex[2], 16);
  if (!Number.isInteger(high) || !Number.isInteger(low)) return undefined;
  return `${String((high >> 8) & 255)}.${String(high & 255)}.${String((low >> 8) & 255)}.${String(low & 255)}`;
}

export function canonicalListenHost(host) {
  const stripped = stripIpv6Brackets(host.trim()).toLowerCase();
  if (stripped === "localhost") return "127.0.0.1";
  if (isIP(stripped) === 6) {
    try {
      const canonical = stripIpv6Brackets(new URL(`http://[${stripped}]`).hostname).toLowerCase();
      // IPv4-mapped unspecified (::ffff:0.0.0.0 / ::ffff:0:0) binds as :: on Node/macOS.
      return ipv4FromMapped(canonical) === "0.0.0.0" ? "::" : canonical;
    } catch {
      return stripped;
    }
  }
  return stripped;
}

export function isCanonicalLoopbackHost(host) {
  const canonical = canonicalListenHost(host);
  if (canonical === "127.0.0.1" || canonical === "::1") return true;
  return ipv4FromMapped(canonical) === "127.0.0.1";
}

function isUnspecifiedListenHost(host) {
  const canonical = canonicalListenHost(host);
  return canonical === "0.0.0.0" || canonical === "::";
}

export function listenUrl(host, port) {
  const normalized = canonicalListenHost(host);
  const urlHost = normalized.includes(":") ? `[${normalized}]` : normalized;
  return `http://${urlHost}:${port}`;
}

function parsedListenPort(parsed) {
  if (parsed.port !== "") return parsed.port;
  return parsed.protocol === "https:" ? "443" : "80";
}

export function isCanonicalHttpOrigin(urlValue) {
  let parsed;
  try {
    parsed = new URL(urlValue);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "http:" &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.pathname === "/" &&
    parsed.search === "" &&
    parsed.hash === ""
  );
}

export function urlMatchesListen(urlValue, host, port) {
  let parsed;
  try {
    parsed = new URL(urlValue);
  } catch {
    return false;
  }
  return (
    isCanonicalHttpOrigin(urlValue) &&
    canonicalListenHost(parsed.hostname) === canonicalListenHost(host) &&
    parsedListenPort(parsed) === port
  );
}

export function listenPartsFromUrl(urlValue) {
  if (typeof urlValue !== "string" || urlValue.length === 0) return null;
  if (!isCanonicalHttpOrigin(urlValue)) return null;
  let parsed;
  try {
    parsed = new URL(urlValue);
  } catch {
    return null;
  }
  return {
    host: stripIpv6Brackets(parsed.hostname),
    port: parsedListenPort(parsed),
  };
}

export function parsePersistentPort(value, label = "OCTO_PORT") {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} 必须是 1-65535 的无前导零十进制整数`);
  }
  if (!/^[1-9]\d{0,4}$/.test(value)) {
    throw new Error(`${label} 必须是 1-65535 的无前导零十进制整数`);
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`${label} 必须是 1-65535 的无前导零十进制整数`);
  }
  return port;
}

export function assertListenHost(host, allowRemote = false) {
  const canonical = canonicalListenHost(host);
  if (isUnspecifiedListenHost(canonical) && allowRemote !== true) {
    throw new Error("监听所有网卡须显式设置 OCTO_ALLOW_REMOTE=true");
  }
  if (isIP(canonical) === 0) {
    throw new Error("OCTO_HOST 只接受 localhost 或明确 IP，避免意外公网解析");
  }
}

export function effectiveListenHost(env) {
  const host = env.OCTO_HOST ?? DEFAULT_LISTEN_HOST;
  assertListenHost(host, env.OCTO_ALLOW_REMOTE === "true");
  return canonicalListenHost(host);
}

export function effectiveListenPort(env) {
  return parsePersistentPort(env.OCTO_PORT ?? DEFAULT_LISTEN_PORT);
}

export function gatewayOrigin(env) {
  const host = effectiveListenHost(env);
  const port = String(effectiveListenPort(env));
  const url = env.OCTO_URL;
  if (url !== undefined && url.length > 0 && !urlMatchesListen(url, host, port)) {
    throw new Error("OCTO_URL 必须与 OCTO_HOST/OCTO_PORT 指向同一监听端点");
  }
  return new URL(listenUrl(host, port)).origin;
}

export function gatewayWebSocketUrl(env) {
  return gatewayOrigin(env).replace(/^http/u, "ws");
}

export function gatewayEventsUrl(env) {
  return `${gatewayOrigin(env)}/v1/events`;
}
