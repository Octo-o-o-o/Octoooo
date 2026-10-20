import { createHash, createPrivateKey, timingSafeEqual, X509Certificate } from "node:crypto";
import { existsSync } from "node:fs";
import { request } from "node:https";
import { join } from "node:path";
import { checkServerIdentity } from "node:tls";
import { readPrivateFileSync, writePrivateFileExclusive } from "./private-fs.js";

export interface DesktopTls { cert: string; key: string; sha256: string }
const fileName = "windows-instance-tls.json";

/** Installation identity is local to the private home, never a backup credential
 * or a system trust anchor. An invalid existing identity must not be replaced. */
export function parseDesktopTls(value: unknown): DesktopTls {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("本机 TLS 身份无效");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(k => !["cert", "key"].includes(k)) || typeof input.cert !== "string" || typeof input.key !== "string" || input.cert.length > 16384 || input.key.length > 16384) throw new Error("本机 TLS 身份无效");
  const cert = new X509Certificate(input.cert), key = createPrivateKey(input.key);
  if (!cert.checkPrivateKey(key) || !cert.verify(cert.publicKey) || !cert.checkIP("127.0.0.1") || cert.ca ||
    Date.parse(cert.validFrom) > Date.now() || Date.parse(cert.validTo) <= Date.now() ||
    !["rsa", "ec"].includes(key.asymmetricKeyType ?? "") ||
    key.asymmetricKeyType === "rsa" && (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw new Error("本机 TLS 证书与私钥不匹配、已过期或不适用于 loopback");
  return { cert: input.cert, key: input.key, sha256: createHash("sha256").update(cert.raw).digest("hex") };
}
export function loadDesktopTls(home: string): DesktopTls | undefined {
  const file = join(home, fileName);
  return existsSync(file) ? parseDesktopTls(JSON.parse(readPrivateFileSync(file))) : undefined;
}
export function installDesktopTls(home: string, input: unknown): DesktopTls {
  const tls = parseDesktopTls(input);
  // Exclusive creation preserves the first installation's identity, including
  // two hosts racing on first launch. The loser reloads the selected identity.
  try { writePrivateFileExclusive(join(home, fileName), JSON.stringify({ cert: tls.cert, key: tls.key })); }
  catch (error) { const selected = loadDesktopTls(home); if (selected) return selected; throw error; }
  return tls;
}

/** No redirects, proxy, connection pool or process-wide TLS trust changes.
 * TLS validation finishes before the HTTP headers/body can leave the process. */
export async function desktopRequest(origin: string, tls: DesktopTls | undefined, path: string, init: RequestInit = {}): Promise<Response> {
  const url = new URL(path, origin);
  if (url.origin !== origin || url.username || url.password) throw new Error("本机请求越过实例边界");
  if (!tls) return fetch(url, { ...init, redirect: "error", signal: init.signal ?? AbortSignal.timeout(5000) });
  if (url.protocol !== "https:" || url.hostname !== "127.0.0.1") throw new Error("本机 TLS 只允许 IPv4 loopback");
  const body = init.body;
  if (body !== undefined && body !== null && typeof body !== "string" && !(body instanceof Uint8Array)) throw new Error("本机请求正文格式无效");
  return new Promise((resolve, reject) => {
    const req = request(url, { method: init.method ?? "GET", headers: Object.fromEntries(new Headers(init.headers)),
      ca: tls.cert, agent: false, minVersion: "TLSv1.2", signal: init.signal ?? AbortSignal.timeout(5000),
      checkServerIdentity(host, peer) {
        const standard = checkServerIdentity(host, peer); if (standard) return standard;
        const actual = createHash("sha256").update(peer.raw).digest();
        return timingSafeEqual(actual, Buffer.from(tls.sha256, "hex")) ? undefined : new Error("本机 TLS 实例身份不匹配");
      },
    }, response => {
      const chunks: Buffer[] = []; let bytes = 0;
      response.on("data", (chunk: Buffer) => { bytes += chunk.length; if (bytes > 4 * 1024 * 1024) req.destroy(new Error("本机响应过大")); else chunks.push(chunk); });
      response.on("error", reject);
      response.on("end", () => {
        const status = response.statusCode ?? 500;
        if (status >= 300 && status < 400) { reject(new Error("本机请求不允许重定向")); return; }
        const headers = new Headers(); for (const [k, v] of Object.entries(response.headers)) if (v !== undefined) for (const part of Array.isArray(v) ? v : [v]) headers.append(k, part);
        resolve(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers }));
      });
    });
    req.on("error", reject); req.end(body);
  });
}
