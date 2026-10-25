import { openSync, closeSync, fstatSync, readSync, constants } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { hostFrames, HostFrameAssembler } from "@anyvia/contracts/host-frames";
import { request, Agent } from "node:https";
import { WebSocket } from "ws";
import { HttpsProxyAgent } from "https-proxy-agent";
import { HOST_LIMITS, HostError, type ExecutionTicket, type HostEnvelope, type HostHandshake, type Receipt, type NativeApproval } from "@anyvia/contracts/host";
import type { HostSupervisor } from "./supervisor.js";
import { DurableHostStream } from "./stream.js";

export interface HostTransportConfiguration { gateway: string; cert: string | Buffer; key: string | Buffer; ca: string | Buffer; proxy: string | null; hello: HostHandshake; allow_poll_fallback: boolean }
export class OutboundHostTransport {
  get connectionEpoch(): string { return this.epoch; }
  private socket: WebSocket | null = null;
  private running = false;
  private epoch = "0";
  private stream: DurableHostStream | null = null;
  private streamId = "";
  private cursor = "0";
  private telemetry = false;
  private controller = new AbortController();
  private live: Promise<void> | null = null;
  private readonly agent: Agent | HttpsProxyAgent<string>;
  constructor(private readonly config: HostTransportConfiguration, private readonly supervisor: HostSupervisor) {
    const url = new URL(config.gateway); if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new HostError("AUTH_REVOKED");
    this.agent = config.proxy ? new HttpsProxyAgent(config.proxy) : new Agent({ keepAlive: true, maxSockets: 4, minVersion: "TLSv1.3", ca: config.ca, cert: config.cert, key: config.key });
  }
  start(): void { if (this.running) return; this.running = true; this.controller = new AbortController(); this.live = this.run(); }
  private async run(): Promise<void> {
    let backoff = 1000;
    while (this.running) {
      try { await this.websocket(); backoff = 1000; }
      catch { if (!this.running) break; if (this.config.allow_poll_fallback) try { await this.polling(); backoff = 1000; } catch { /* remains offline */ } }
      this.supervisor.suspend(); if (this.running) { await this.pause(Math.floor(Math.random() * backoff)); backoff = Math.min(60000, backoff * 2); }
    }
  }
  private stats() { const cpu = process.cpuUsage(); return { format: "anyvia.host.stats/1", at: Date.now(), rss_bytes: process.memoryUsage().rss, uptime_ms: Math.floor(process.uptime() * 1000), cpu_user_micros: cpu.user, cpu_system_micros: cpu.system, ...this.supervisor.journal.stats(), inflight: this.supervisor.inflight() }; }
  private async welcome(value: { connection_epoch: string; server_time: number; stream_id: string; stream_generation: string; telemetry?: boolean }): Promise<void> {
    this.telemetry = this.config.hello.telemetry === true && value.telemetry === true;
    this.epoch = value.connection_epoch; this.streamId = value.stream_id; const stored = this.supervisor.journal.db.prepare("SELECT seq FROM cursor WHERE stream_id=?").get(this.streamId) as { seq: string } | undefined;
    this.cursor = stored?.seq ?? "0"; this.stream = new DurableHostStream(this.supervisor.journal, this.streamId, value.stream_generation, this.epoch); this.supervisor.synchronize(value.server_time);
    const abandoned = this.supervisor.journal.db.prepare("SELECT data FROM stream_frames WHERE stream_id=? AND CAST(seq AS INTEGER)<=CAST(? AS INTEGER) AND json_extract(data,'$.kind')='execute' AND json_extract(data,'$.effect_id') NOT IN(SELECT effect_id FROM inbox)").all(this.streamId, this.cursor) as Array<{ data: string }>;
    for (const row of abandoned) { const frame = JSON.parse(row.data) as HostEnvelope; this.supervisor.admit(frame.ticket!, frame.payload, true); await this.supervisor.execute(frame.ticket!, frame.payload); }
  }
  private async websocket(): Promise<void> {
    const url = new URL("/v1/execution/host/ws", this.config.gateway); url.protocol = "wss:";
    const socket = new WebSocket(url, { agent: this.agent, cert: this.config.cert, key: this.config.key, ca: this.config.ca, minVersion: "TLSv1.3", rejectUnauthorized: true, perMessageDeflate: false, maxPayload: HOST_LIMITS.frameBytes, handshakeTimeout: 10000, headers: { "x-anyvia-tenant": this.config.hello.tenant_id, "x-anyvia-node": this.config.hello.node_id } }); this.socket = socket;
    const assembler = new HostFrameAssembler(); let serial = Promise.resolve(); let heartbeat: NodeJS.Timeout | undefined;
    return new Promise((resolve, reject) => {
      const abort = () => socket.close(1001); this.controller.signal.addEventListener("abort", abort, { once: true });
      socket.once("open", () => this.send(this.config.hello)); socket.on("message", bytes => { serial = serial.then(async () => {
        const assembled = assembler.accept(Buffer.from(bytes.toString()), Date.now()); if (assembled === null) return; const value = assembled as Record<string, unknown>;
        if (value.kind === "welcome") { await this.welcome(value as never); const beat = () => { this.send({ kind: "heartbeat", connection_epoch: this.epoch, ...(this.telemetry ? { stats: this.stats() } : {}) }); void this.flushReceipts().catch(() => { /* Unacknowledged receipts remain durable for reconnect. */ }); }; heartbeat = setInterval(beat, HOST_LIMITS.heartbeatMs); beat(); await this.flushReceipts(); }
        else if (value.kind === "prepare") { const prepared = await this.supervisor.prepare(value.draft as ExecutionTicket); this.send({ kind: "prepare.result", request_id: value.request_id, connection_epoch: this.epoch, result: prepared }); }
        else if (value.kind === "approval.ack") this.supervisor.journal.acknowledgeNotification(String(value.id));
        else if (value.kind === "receipt.ack") this.supervisor.journal.acknowledge(String(value.journal_seq));
        else if (value.kind === "receipt.acks") { if (!Array.isArray(value.journal_seqs)) throw new HostError("INVALID_REQUEST"); this.supervisor.journal.acknowledgeMany(value.journal_seqs.map(String)); }
        else if (value.protocol === "anyvia.host/1") await this.envelope(value as unknown as HostEnvelope);
      }).catch(() => socket.close(4403, "message_rejected")); });
      socket.once("error", reject); socket.once("close", () => { clearInterval(heartbeat); this.controller.signal.removeEventListener("abort", abort); if (this.socket === socket) this.socket = null; this.supervisor.suspend(); resolve(); });
    });
  }
  private send(value: unknown): void { const socket = this.socket; if (!socket || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > HOST_LIMITS.bufferBytes) return; for (const frame of hostFrames(value, randomUUID())) socket.send(frame); }
  private async envelope(envelope: HostEnvelope): Promise<void> {
    const accepted = this.stream!.accept(envelope); this.cursor = accepted.cursor;
    for (const frame of accepted.ready) if (frame.kind === "execute") this.supervisor.admit(frame.ticket!, frame.payload);
    if (this.socket) this.send({ kind: "ack", connection_epoch: this.epoch, seq: accepted.cursor }); else await this.http("/v1/execution/host/ack", { stream: this.streamId, seq: accepted.cursor });
    for (const frame of accepted.ready) if (frame.kind === "execute") { void this.supervisor.execute(frame.ticket!, frame.payload).then(() => this.flushReceipts(), () => this.flushReceipts()).catch(() => { /* Stopping/offline transport does not acknowledge journal rows. */ }); }
  }
  async publishApprovalCleared(ticket: ExecutionTicket, approval: NativeApproval): Promise<void> { const value = { kind: "approval.cleared", task_id: ticket.task_id, effect_id: ticket.effect_id, cleared: { id: approval.id, request_revision: approval.binding.request_revision, parameter_digest: approval.binding.parameter_digest, options_digest: approval.binding.options_digest } }; this.supervisor.journal.queueNotification("clear:" + approval.id + ":" + approval.binding.request_revision, value); await this.flushReceipts(); }
  async flushReceipts(): Promise<void> {
    for (const notification of this.supervisor.journal.pendingNotifications()) { if (this.socket?.readyState === WebSocket.OPEN) this.send({ ...notification.value as Record<string, unknown>, connection_epoch: this.epoch }); else { await this.http((notification.value as { kind: string }).kind === "approval.cleared" ? "/v1/execution/host/approval-cleared" : "/v1/execution/host/approval", notification.value); this.supervisor.journal.acknowledgeNotification(notification.id); } }
    const pending = this.supervisor.journal.pendingReceipts();
    for (let index = 0; index < pending.length;) {
      const group: Receipt[] = []; const effect = pending[index]!.effect_id;
      while (index < pending.length && pending[index]!.effect_id === effect && group.length < 16) { const receipt = pending[index++]!; group.push(receipt); if (!["received", "handoff_intent"].includes(receipt.phase)) break; }
      if (this.socket?.readyState === WebSocket.OPEN) this.send({ kind: "receipt.batch", connection_epoch: this.epoch, receipts: group });
      else { await this.http("/v1/execution/host/receipts", group); this.supervisor.journal.acknowledgeMany(group.map(receipt => receipt.journal_seq)); }
    }
  }
  private async polling(): Promise<void> {
    await this.welcome(await this.http("/v1/execution/host/hello", this.config.hello) as never);
    while (this.running) { await this.flushReceipts(); const frames = await this.http(`/v1/execution/host/poll?stream=${encodeURIComponent(this.streamId)}&cursor=${encodeURIComponent(this.cursor)}`) as Array<HostEnvelope | { kind: "prepare"; request_id: string; draft: ExecutionTicket }>;
      for (const frame of frames) { if (frame.kind === "prepare") { const result = await this.supervisor.prepare(frame.draft); await this.http("/v1/execution/host/prepared", { request_id: frame.request_id, result }); } else await this.envelope(frame); }
    }
  }
  async publishApproval(ticket: ExecutionTicket, approval: unknown): Promise<void> { const id = String((approval as { id: string }).id); this.supervisor.journal.queueNotification(id, { kind: "approval", task_id: ticket.task_id, effect_id: ticket.effect_id, approval }); await this.flushReceipts(); }

  async publishReceipt(receipt: Receipt): Promise<void> { void receipt; await this.flushReceipts(); }
  async uploadArtifact(ticket: ExecutionTicket, path: string, id: string): Promise<{ id: string; digest: string; bytes: string }> {
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const before = fstatSync(fd); if (!before.isFile() || before.nlink !== 1 || before.size > 1073741824) throw new HostError("WORKSPACE_CHANGED");
      const hash = createHash("sha256"), buffer = Buffer.alloc(8388608); let position = 0;
      while (position < before.size) { const size = readSync(fd, buffer, 0, Math.min(buffer.length, before.size - position), position); if (!size) throw new HostError("WORKSPACE_CHANGED"); hash.update(buffer.subarray(0, size)); position += size; }
      const digest = `sha256:${hash.digest("hex")}`;
      const upload = await this.http("/v1/execution/host/artifact-uploads", { id, task_id: ticket.task_id, bytes: String(before.size), digest, media_type: "text/x-diff" }, { effect: ticket.effect_id }) as { state: string };
      if (["committed", "sealed"].includes(upload.state)) return await this.http(`/v1/execution/host/artifact-uploads/${encodeURIComponent(id)}/commit`, {}, { effect: ticket.effect_id }) as { id: string; digest: string; bytes: string };
      for (let index = 0; index < Math.ceil(before.size / buffer.length); index++) { const size = Math.min(buffer.length, before.size - index * buffer.length); let count = 0; while (count < size) { const read = readSync(fd, buffer, count, size - count, index * buffer.length + count); if (!read) throw new HostError("WORKSPACE_CHANGED"); count += read; } const chunk = buffer.subarray(0, size); await this.http(`/v1/execution/host/artifact-uploads/${encodeURIComponent(id)}/chunks/${index}`, undefined, { effect: ticket.effect_id, bytes: chunk, digest: `sha256:${createHash("sha256").update(chunk).digest("hex")}` }); }
      const after = fstatSync(fd); if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) throw new HostError("WORKSPACE_CHANGED");
      return await this.http(`/v1/execution/host/artifact-uploads/${encodeURIComponent(id)}/commit`, {}, { effect: ticket.effect_id }) as { id: string; digest: string; bytes: string };
    } finally { closeSync(fd); }
  }
  private http(path: string, body?: unknown, artifact?: { effect: string; bytes?: Uint8Array; digest?: string }): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const req = request(new URL(path, this.config.gateway), { method: body === undefined && !artifact ? "GET" : "POST", agent: this.agent, ca: this.config.ca, key: this.config.key, cert: this.config.cert, minVersion: "TLSv1.3", rejectUnauthorized: true, signal: this.controller.signal, timeout: HOST_LIMITS.pollMs + 10000, headers: { ...(path.startsWith("/v1/execution/host/poll") && this.telemetry ? { "x-anyvia-stats": Buffer.from(JSON.stringify(this.stats())).toString("base64url") } : {}), "x-anyvia-tenant": this.config.hello.tenant_id, "x-anyvia-node": this.config.hello.node_id, "x-anyvia-epoch": this.epoch, ...(artifact ? { "x-anyvia-effect": artifact.effect } : {}), ...(artifact?.bytes ? { "content-type": "application/octet-stream", "content-length": artifact.bytes.byteLength, "x-anyvia-digest": artifact.digest! } : body === undefined ? {} : { "content-type": "application/json" }) } }, res => { const chunks: Buffer[] = []; let size = 0; res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 16 * HOST_LIMITS.messageBytes) { req.destroy(new HostError("CAPACITY_EXHAUSTED")); return; } chunks.push(chunk); }); res.once("end", () => { if (res.statusCode !== 200) { reject(new HostError("NODE_UNAVAILABLE")); return; } try { const bytes = Buffer.concat(chunks); resolve(JSON.parse(bytes.toString("utf8")) as unknown); } catch { reject(new HostError("INVALID_REQUEST")); } }); }); req.once("error", reject); req.once("timeout", () => req.destroy(new HostError("NODE_UNAVAILABLE"))); if (artifact?.bytes) req.write(artifact.bytes); else if (body !== undefined) req.write(JSON.stringify(body)); req.end();
    });
  }
  private pause(ms: number): Promise<void> { return new Promise(resolve => { const timer = setTimeout(resolve, ms); this.controller.signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true }); }); }
  async stop(): Promise<void> { this.running = false; this.controller.abort(); this.socket?.close(1001); await this.live; this.agent.destroy(); }
}
