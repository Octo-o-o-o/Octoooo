import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";
import { ClientError } from "../client-error.js";
import { ADAPTER_PATH, type SpeechAdapter } from "./contract.js";

const denied = new BlockList();
denied.addSubnet("0.0.0.0", 8);
denied.addSubnet("169.254.0.0", 16);
denied.addSubnet("100.64.0.0", 10);
denied.addSubnet("224.0.0.0", 4);
denied.addSubnet("240.0.0.0", 4);
denied.addSubnet("fe80::", 10, "ipv6");
denied.addSubnet("ff00::", 8, "ipv6");
denied.addAddress("fd00:ec2::254", "ipv6");

const loopback = new BlockList();
loopback.addSubnet("127.0.0.0", 8);
loopback.addAddress("::1", "ipv6");

const lan = new BlockList();
lan.addSubnet("10.0.0.0", 8);
lan.addSubnet("172.16.0.0", 12);
lan.addSubnet("192.168.0.0", 16);
lan.addSubnet("fc00::", 7, "ipv6");

const blockedNames = new Set(["metadata.google.internal", "metadata.google.internal."]);

export type AddressFamily = 4 | 6;
export interface ResolvedAddress { address: string; family: AddressFamily }
export type DnsLookup = (hostname: string) => Promise<ResolvedAddress[]>;

export interface RegisteredEndpoint {
  adapter: SpeechAdapter;
  endpoint: string;
  allowLan: boolean;
  allowLoopback: boolean;
}

export interface PinnedEndpoint {
  protocol: "http:" | "https:";
  hostname: string;
  port: number;
  path: string;
  address: string;
  family: AddressFamily;
}

export function normalizeIp(address: string): string {
  const mapped = address.toLowerCase().startsWith("::ffff:") ? address.slice(7) : address;
  return mapped;
}

export function addressClass(address: string): "denied" | "loopback" | "lan" | "public" {
  const ip = normalizeIp(address);
  if (ip === "::" || ip === "0.0.0.0") return "denied";
  const family = isIP(ip);
  if (family === 0) return "denied";
  const type = family === 6 ? "ipv6" : "ipv4";
  if (denied.check(ip, type) || ip === "169.254.169.254" || ip === "100.100.100.200") return "denied";
  if (loopback.check(ip, type)) return "loopback";
  if (lan.check(ip, type)) return "lan";
  return "public";
}

export function validateRegistration(input: RegisteredEndpoint): URL {
  let url: URL;
  try {
    url = new URL(input.endpoint);
  } catch {
    throw new ClientError("endpoint 无效");
  }
  if (url.username !== "" || url.password !== "" || url.hash !== "" || url.search !== "") {
    throw new ClientError("endpoint 不能带用户信息、查询或片段");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new ClientError("endpoint 只接受 HTTP(S)");
  if (blockedNames.has(url.hostname.toLowerCase())) throw new ClientError("endpoint 指向元数据地址");
  const expected = ADAPTER_PATH[input.adapter];
  if (url.pathname.replace(/\/$/, "") !== expected) throw new ClientError("endpoint 路径必须是固定 adapter 路径");
  const literal = isIP(url.hostname);
  const kind = literal === 0 ? null : addressClass(url.hostname);
  if (kind === "denied") throw new ClientError("endpoint 指向拒绝地址");
  if (kind === "loopback" && !input.allowLoopback) throw new ClientError("loopback 必须显式登记");
  if (kind === "lan" && !input.allowLan) throw new ClientError("局域网地址必须显式登记");
  if ((kind === "lan" || kind === "loopback") && url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ClientError("endpoint 协议无效");
  }
  if ((kind === null || kind === "public") && url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new ClientError("公网 endpoint 必须使用 HTTPS");
  }
  if (url.hostname === "localhost" && !input.allowLoopback) throw new ClientError("loopback 必须显式登记");
  return url;
}

export async function pinEndpoint(input: RegisteredEndpoint, lookup: DnsLookup): Promise<PinnedEndpoint> {
  const url = validateRegistration(input);
  const literal = isIP(url.hostname);
  const answers = literal === 0 ? await lookup(url.hostname) : [{ address: url.hostname, family: literal as AddressFamily }];
  if (answers.length === 0) throw new ClientError("endpoint 没有地址");
  const classes = answers.map((item) => addressClass(item.address));
  if (classes.some((item) => item === "denied")) throw new ClientError("解析结果被拒绝");
  const hostKind = literal === 0 ? (url.hostname === "localhost" ? "loopback" : "public") : addressClass(url.hostname);
  if (hostKind === "public" && classes.some((item) => item !== "public")) throw new ClientError("公网名称不能解析到内网或环回");
  if (hostKind === "loopback" && classes.some((item) => item !== "loopback")) throw new ClientError("环回名称解析结果不一致");
  if (hostKind === "lan" && classes.some((item) => item !== "lan")) throw new ClientError("局域网目标解析结果不一致");
  const chosen = answers[0];
  if (chosen === undefined) throw new ClientError("endpoint 没有地址");
  const port = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port);
  return {
    protocol: url.protocol as "http:" | "https:",
    hostname: url.hostname,
    port,
    path: url.pathname,
    address: normalizeIp(chosen.address),
    family: chosen.family,
  };
}

export async function pinnedRequest(pinned: PinnedEndpoint, init: {
  method: "POST";
  headers: Record<string, string>;
  body: Buffer;
  timeoutMs: number;
  maxBytes: number;
  signal?: AbortSignal;
}): Promise<{ status: number; headers: Record<string, string>; body: Buffer }> {
  const request = pinned.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    if (init.signal?.aborted) { reject(new ClientError("已取消", 409)); return; }
    const req = request({
      protocol: pinned.protocol,
      hostname: pinned.hostname,
      family: pinned.family,
      port: pinned.port,
      path: pinned.path,
      method: init.method,
      headers: { ...init.headers, host: pinned.port === 80 || pinned.port === 443 ? pinned.hostname : `${pinned.hostname}:${pinned.port}` },
      servername: pinned.hostname,
      lookup: (_hostname, _options, callback) => {
        callback(null, pinned.address, pinned.family);
      },
      timeout: init.timeoutMs,
    }, (response) => {
      const remote = normalizeIp(response.socket.remoteAddress ?? "");
      if (remote !== pinned.address) {
        response.destroy();
        reject(new ClientError("连接地址与批准结果不一致"));
        return;
      }
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400) {
        response.destroy();
        reject(new ClientError("拒绝重定向"));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > init.maxBytes) {
          response.destroy();
          reject(new ClientError("响应超过字节上限"));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => {
        const headers: Record<string, string> = {};
        for (const [key, value] of Object.entries(response.headers)) {
          if (typeof value === "string") headers[key.toLowerCase()] = value;
        }
        resolve({ status, headers, body: Buffer.concat(chunks) });
      });
      response.on("error", () => reject(new ClientError("读取响应失败")));
    });
    const abort = (): void => {
      req.destroy();
      reject(new ClientError("已取消", 409));
    };
    const deadline = setTimeout(() => {
      req.destroy(new ClientError("上游超时"));
    }, init.timeoutMs);
    req.once("close", () => {
      clearTimeout(deadline);
      init.signal?.removeEventListener("abort", abort);
    });
    init.signal?.addEventListener("abort", abort, { once: true });
    req.on("timeout", () => {
      req.destroy();
      reject(new ClientError("上游超时"));
    });
    req.on("error", () => reject(new ClientError("连接失败")));
    req.end(init.body);
  });
}
