import { connect, type Socket } from "node:net";
import { request } from "node:http";
import { writeSync } from "node:fs";
import { HostError } from "@anyvia/contracts/host";
import { strictSourceJson } from "@anyvia/contracts/source-delivery";
import { operationRequest, operationResponse, type Operation } from "@anyvia/contracts/opencode-control";

function decodedResponse(bytes: Buffer): { status: number; value: unknown } | null {
  const boundary = bytes.indexOf("\r\n\r\n"); if (boundary < 0) { if (bytes.length > 16384) throw new HostError("CAPACITY_EXHAUSTED"); return null; }
  if (boundary > 16384) throw new HostError("CAPACITY_EXHAUSTED");
  const lines = bytes.subarray(0, boundary).toString("latin1").split("\r\n"), status = /^HTTP\/1\.[01] ([0-9]{3}) [^\r\n]*$/.exec(lines.shift()!); if (!status) throw new HostError("DELIVERY_UNKNOWN");
  const headers = new Map<string, string>();
  for (const line of lines) { const match = /^([a-zA-Z0-9-]+):[ \t]*([^\r\n]*)$/.exec(line); if (!match || headers.has(match[1]!.toLowerCase())) throw new HostError("DELIVERY_UNKNOWN"); headers.set(match[1]!.toLowerCase(), match[2]!); }
  const body = bytes.subarray(boundary + 4); let content: Buffer;
  if (Number(status[1]) === 204) { if (body.length) throw new HostError("DELIVERY_UNKNOWN"); content = Buffer.alloc(0); }
  else if (headers.has("transfer-encoding")) {
    if (headers.has("content-length") || headers.get("transfer-encoding") !== "chunked") throw new HostError("DELIVERY_UNKNOWN");
    let offset = 0, total = 0; const chunks: Buffer[] = [];
    for (;;) { const line = body.indexOf("\r\n", offset); if (line < 0) return null; const size = body.subarray(offset, line).toString("ascii"); if (!/^[0-9a-fA-F]{1,8}$/.test(size)) throw new HostError("DELIVERY_UNKNOWN"); const count = Number.parseInt(size, 16); if ((total += count) > 1048576) throw new HostError("CAPACITY_EXHAUSTED"); if (body.length < line + 2 + count + 2) return null; if (body.subarray(line + 2 + count, line + 4 + count).toString() !== "\r\n") throw new HostError("DELIVERY_UNKNOWN"); if (!count) { if (line + 4 !== body.length) throw new HostError("DELIVERY_UNKNOWN"); break; } chunks.push(body.subarray(line + 2, line + 2 + count)); offset = line + 4 + count; }
    content = Buffer.concat(chunks);
  } else {
    const length = headers.get("content-length"); if (!length || !/^(0|[1-9][0-9]*)$/.test(length) || Number(length) > 1048576) throw new HostError("DELIVERY_UNKNOWN");
    if (body.length < Number(length)) return null; if (body.length !== Number(length)) throw new HostError("DELIVERY_UNKNOWN"); content = body;
  }
  return { status: Number(status[1]), value: content.length ? strictSourceJson(content) : null };
}

/** Already connected private endpoint. Side effects use a synchronous syscall
 * and repeat the ticket's final check before every OS write; never retry. */
export class OpenCodeHostHttp {
  constructor(private readonly port: number, private readonly authorization: string, private readonly current: () => void) { if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^Basic [A-Za-z0-9+/=]+$/.test(authorization)) throw new HostError("INVALID_REQUEST"); }
  read(operation: Operation, parameters: Record<string, string | number> = {}) {
    this.current(); const command = operationRequest(operation, parameters); if (command.method !== "GET") throw new HostError("INVALID_REQUEST");
    return new Promise<{ ok: boolean; value: unknown }>((resolve, reject) => { const req = request({ hostname: "127.0.0.1", port: this.port, method: "GET", path: command.path, agent: false, timeout: 10000, headers: { authorization: this.authorization } }, response => { const chunks: Buffer[] = []; let total = 0; response.on("data", (bytes: Buffer) => { if ((total += bytes.length) > 1048576) response.destroy(new HostError("CAPACITY_EXHAUSTED")); else chunks.push(bytes); }); response.once("error", () => reject(new HostError("DELIVERY_UNKNOWN"))); response.once("end", () => { try { this.current(); resolve(operationResponse(operation, response.statusCode!, total ? strictSourceJson(Buffer.concat(chunks)) : null)); } catch { reject(new HostError("DELIVERY_UNKNOWN")); } }); }); req.once("timeout", () => req.destroy()); req.once("error", () => reject(new HostError("DELIVERY_UNKNOWN"))); req.end(); });
  }
  async prepare() {
    if (process.platform === "win32") throw new HostError("CAPABILITY_UNVERIFIED");
    this.current(); const socket = connect({ host: "127.0.0.1", port: this.port }); const failed = () => {};
    socket.on("error", failed);
    await new Promise<void>((resolve, reject) => { const timer = setTimeout(() => { socket.destroy(); reject(new HostError("NODE_UNAVAILABLE")); }, 5000); socket.once("connect", () => { clearTimeout(timer); resolve(); }); socket.once("error", () => { clearTimeout(timer); reject(new HostError("NODE_UNAVAILABLE")); }); });
    this.current(); let used = false;
    return { discard: () => socket.destroy(), writeNow: (operation: Operation, parameters: Record<string, string | number>, body: unknown, finalCheck?: () => void): Promise<{ ok: boolean; value: unknown }> => {
      if (used || socket.destroyed || socket.connecting || socket.writableLength || socket.remoteAddress !== "127.0.0.1") throw new HostError("NODE_UNAVAILABLE"); used = true; this.current();
      const command = operationRequest(operation, parameters, body);
      return this.exchange(socket, command.operation, command.method, command.path, command.body, finalCheck);
    } };
  }
  private exchange(socket: Socket, operation: Operation, method: string, path: string, body: string | undefined, finalCheck?: () => void): Promise<{ ok: boolean; value: unknown }> {
    return new Promise((resolve, reject) => {
      let received = Buffer.alloc(0), settled = false; const finish = (error?: unknown, value?: { ok: boolean; value: unknown }) => { if (settled) return; settled = true; clearTimeout(timer); socket.destroy(); if (error) reject(error); else resolve(value!); };
      const timer = setTimeout(() => finish(new HostError("DELIVERY_UNKNOWN")), 10000);
      socket.on("data", (bytes: Buffer) => { try { received = Buffer.concat([received, bytes]); if (received.length > 1064960) throw new HostError("CAPACITY_EXHAUSTED"); const decoded = decodedResponse(received); if (decoded) { this.current(); finish(undefined, operationResponse(operation, decoded.status, decoded.value)); } } catch (error) { finish(error); } });
      socket.once("error", () => finish(new HostError("DELIVERY_UNKNOWN"))); socket.once("end", () => { if (!settled) finish(new HostError("DELIVERY_UNKNOWN")); });
      try {
        const fd = (socket as unknown as { _handle?: { fd?: number } })._handle?.fd; if (!Number.isInteger(fd) || fd! < 0) throw new HostError("CAPABILITY_UNVERIFIED");
        const data = Buffer.from(body ?? ""), header = Buffer.from(method + " " + path + " HTTP/1.1\r\nHost: 127.0.0.1:" + this.port + "\r\nAuthorization: " + this.authorization + "\r\nContent-Type: application/json\r\nContent-Length: " + data.length + "\r\nConnection: close\r\n\r\n"); const bytes = Buffer.concat([header, data]); let offset = 0;
        while (offset < bytes.length) { this.current(); finalCheck?.(); const count = writeSync(fd!, bytes, offset, bytes.length - offset); if (!count) throw new HostError("DELIVERY_UNKNOWN"); offset += count; }
      } catch (error) { finish(error); }
    });
  }
}
