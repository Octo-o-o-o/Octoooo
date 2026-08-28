import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { ActivityService } from "./activity-service.js";
import { NtfyAdapter } from "./adapters/ntfy.js";
import { verifyCallback, type CallbackChannel } from "./callbacks.js";
import type { GatewayConfig } from "./config.js";
import { EventJournal } from "./events.js";
import { ProviderRegistry } from "./providers.js";
import { RoutingService } from "./routing.js";
import {
  createPairingCode,
  hashToken,
  issueToken,
  parseScopes,
  secretsEqual,
  tokenMatchesHash,
} from "./security.js";
import { Store } from "./store.js";
import {
  deviceRoles,
  type Activity,
  type ContextMode,
  type Device,
  type DeviceRole,
  type DeviceScope,
  type EventEnvelope,
  contextModes,
} from "./types.js";

interface ClientSession {
  authenticated: boolean;
  deviceId?: string;
  pendingCode?: string;
  authTimer: NodeJS.Timeout;
}

interface ErrorBody {
  error: string;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface GatewayAddress {
  host: string;
  port: number;
  url: string;
}

export class Gateway {
  readonly store: Store;
  readonly activities: ActivityService;
  readonly routing: RoutingService;

  private readonly journal: EventJournal;
  private readonly providers: ProviderRegistry;
  private readonly server: Server;
  private readonly sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 32 * 1024,
  });
  private readonly sessions = new Map<WebSocket, ClientSession>();
  private readonly ntfy: NtfyAdapter | null;
  private started = false;

  constructor(
    private readonly config: GatewayConfig,
    dependencies: { fetch?: typeof fetch } = {},
  ) {
    this.store = new Store(config.databasePath);
    this.journal = new EventJournal(this.store, config.eventLogPath);
    this.activities = new ActivityService(this.store, this.journal);
    this.providers = ProviderRegistry.fromFile(config.providerInventoryPath);
    this.providers.requireAllowlisted("webhook");
    this.routing = new RoutingService(this.store, this.journal, this.providers);
    this.ntfy =
      config.ntfy === null
        ? null
        : new NtfyAdapter(config.ntfy, dependencies.fetch ?? fetch);
    this.server = createServer((request, response) => {
      void this.handleHttp(request, response);
    });
    this.server.on("upgrade", (request, socket, head) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      this.sockets.handleUpgrade(request, socket, head, (webSocket) => {
        this.sockets.emit("connection", webSocket, request);
      });
    });
    this.sockets.on("connection", (socket) => {
      this.acceptSocket(socket);
    });
  }

  async start(): Promise<GatewayAddress> {
    if (this.started) {
      return this.address();
    }
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => reject(error);
      this.server.once("error", onError);
      this.server.listen(this.config.port, this.config.host, () => {
        this.server.off("error", onError);
        this.started = true;
        resolve();
      });
    });
    return this.address();
  }

  async stop(): Promise<void> {
    for (const socket of this.sessions.keys()) {
      socket.close(1001, "gateway stopping");
    }
    this.sockets.close();
    if (this.started) {
      await new Promise<void>((resolve, reject) => {
        this.server.close((error) => {
          if (error === undefined) {
            resolve();
          } else {
            reject(error);
          }
        });
      });
      this.started = false;
    }
    this.store.close();
  }

  address(): GatewayAddress {
    const address = this.server.address();
    if (address === null || typeof address === "string") {
      throw new Error("网关尚未监听 TCP 端口");
    }
    const { address: host, port } = address as AddressInfo;
    const urlHost = host.includes(":") ? `[${host}]` : host;
    return { host, port, url: `http://${urlHost}:${port}` };
  }

  private async handleHttp(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Cache-Control", "no-store");

    try {
      const method = request.method ?? "GET";
      const url = new URL(request.url ?? "/", "http://localhost");

      if (method === "GET" && url.pathname === "/health") {
        this.sendJson(response, 200, { status: "ok", version: "1.0.0" });
        return;
      }

      const staticFile = this.staticFile(url.pathname);
      if (method === "GET" && staticFile !== null) {
        response.statusCode = 200;
        response.setHeader("Content-Type", staticFile.contentType);
        response.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' ws: wss:; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        );
        response.end(staticFile.content);
        return;
      }

      if (method === "POST" && url.pathname === "/v1/events") {
        this.requireStaticToken(request, this.config.sourceToken);
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["title", "body", "correlation_id"]);
        const title = this.requireText(body.title, "title", 200);
        const text = this.requireText(body.body, "body", 10_000);
        const correlationId = this.optionalUuid(body.correlation_id, "correlation_id");
        const result = this.activities.create({
          title,
          body: text,
          sourceId: "webhook",
          ...(correlationId === undefined ? {} : { correlationId }),
        });
        const routing = this.routing.decide(result.activity);
        let delivered = this.broadcastActivity(
          result.activity,
          result.event,
          routing.targets,
        );
        const warnings: string[] = [];
        if (this.ntfy !== null && routing.targets.includes("ntfy-mobile")) {
          try {
            await this.ntfy.publish(delivered);
            delivered = this.activities.recordDelivery(
              delivered.id,
              "ntfy-mobile",
            ).activity;
          } catch (error) {
            delivered = this.activities.recordDelivery(
              delivered.id,
              "ntfy-mobile",
              "failed",
            ).activity;
            warnings.push(
              error instanceof Error ? error.message : "ntfy publish failed",
            );
          }
        }
        this.sendJson(response, 201, {
          activity: delivered,
          event: result.event,
          routing: {
            context: routing.context,
            targets: routing.targets,
            reasons: routing.reasons,
            event_id: routing.event.event_id,
          },
          warnings,
        });
        return;
      }

      const callbackMatch = url.pathname.match(
        /^\/v1\/callbacks\/(ntfy|mac)\/([0-9a-f-]{36})\/([a-f0-9]{64})$/,
      );
      if (method === "OPTIONS" && callbackMatch !== null) {
        this.setCallbackCors(response, callbackMatch[1]);
        response.statusCode = 204;
        response.end();
        return;
      }
      if (
        callbackMatch !== null &&
        (method === "POST" || (method === "GET" && callbackMatch[1] === "mac"))
      ) {
        const channel = callbackMatch[1] as CallbackChannel;
        const activityId = callbackMatch[2];
        const signature = callbackMatch[3];
        if (
          activityId === undefined ||
          signature === undefined ||
          this.config.callback === null ||
          !verifyCallback(
            this.config.callback.secret,
            channel,
            activityId,
            signature,
          )
        ) {
          throw new HttpError(401, "回调签名无效");
        }
        const surfaceId = channel === "ntfy" ? "ntfy-mobile" : "mac-notification";
        const result = this.activities.acknowledgeDelivery(
          activityId,
          surfaceId,
        );
        this.broadcastForActivity(result.activity, {
          type: "activity.delivery.updated",
          activity: result.activity,
          event: result.event,
        });
        this.setCallbackCors(response, channel);
        this.sendJson(response, 200, {
          activity_id: activityId,
          delivery_status: "acknowledged",
          activity_status: result.activity.status,
        });
        return;
      }

      if (url.pathname === "/v1/context" && method === "GET") {
        this.requireStaticToken(request, this.config.ownerToken);
        this.sendJson(response, 200, this.routing.getContext());
        return;
      }

      if (url.pathname === "/v1/context" && method === "POST") {
        this.requireStaticToken(request, this.config.ownerToken);
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["context"]);
        const result = this.routing.setContext(this.parseContext(body.context));
        this.sendJson(response, 200, {
          context: result.state,
          event_id: result.event.event_id,
        });
        return;
      }

      const whyMatch = url.pathname.match(
        /^\/v1\/activities\/([0-9a-f-]{36})\/why$/,
      );
      if (method === "GET" && whyMatch !== null) {
        this.requireStaticToken(request, this.config.ownerToken);
        const activityId = whyMatch[1];
        if (activityId === undefined) {
          throw new HttpError(400, "Activity id 缺失");
        }
        const activity = this.requireActivity(activityId);
        const explanation = this.routing.why(activity);
        if (explanation === null) {
          throw new HttpError(404, "路由决策不存在");
        }
        this.sendJson(response, 200, explanation);
        return;
      }

      const approvalMatch = url.pathname.match(
        /^\/v1\/pairings\/([0-9]{6})\/approve$/,
      );
      if (method === "POST" && approvalMatch !== null) {
        this.requireStaticToken(request, this.config.ownerToken);
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["role", "scopes"]);
        const role = this.parseRole(body.role);
        const scopes = parseScopes(body.scopes);
        this.assertRoleScopes(role, scopes);
        const code = approvalMatch[1];
        if (code === undefined) {
          throw new HttpError(400, "配对码缺失");
        }
        const token = issueToken();
        const approvedAt = new Date().toISOString();
        const device = this.store.approvePairing(
          code,
          role,
          scopes,
          hashToken(token),
          approvedAt,
        );
        const event = this.journal.append({
          correlationId: randomUUID(),
          type: "pairing.approved",
          source: { id: "owner", kind: "owner" },
          subject: { kind: "device", id: device.id },
          security: {
            sourceTrust: "owner",
            actionRisk: "L2",
            sideEffectAllowed: true,
          },
          payload: {
            kind: "inline",
            content_type: "application/json",
            data: {
              device_id: device.id,
              role: device.role,
              scopes: device.scopes,
              approved_by: "owner",
            },
          },
          occurredAt: approvedAt,
        });
        this.notifyPairingApproved(code, device, token);
        this.sendJson(response, 200, {
          device_id: device.id,
          role: device.role,
          scopes: device.scopes,
          token,
          event_id: event.event_id,
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/activities") {
        const device = this.requireDevice(request, "activity:view");
        const activities = this.syncDevice(device.id);
        this.sendJson(response, 200, { activities });
        return;
      }

      const readMatch = url.pathname.match(
        /^\/v1\/activities\/([0-9a-f-]{36})\/read$/,
      );
      if (method === "POST" && readMatch !== null) {
        const device = this.requireDevice(request, "activity:read");
        const activityId = readMatch[1];
        if (activityId === undefined) {
          throw new HttpError(400, "Activity id 缺失");
        }
        const result = this.activities.markRead(activityId, device.id);
        this.broadcastForActivity(result.activity, {
          type: "activity.updated",
          activity: result.activity,
          event: result.event,
        });
        this.sendJson(response, 200, { activity: result.activity, event: result.event });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/replies") {
        const device = this.requireDevice(request, "reply:create");
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["text", "activity_id"]);
        const text = this.requireText(body.text, "text", 4_000);
        const activityId = this.optionalUuid(body.activity_id, "activity_id");
        const correlationId =
          activityId === undefined
            ? randomUUID()
            : this.requireActivity(activityId).correlation_id;
        const result = this.activities.recordReply({
          correlationId,
          deviceId: device.id,
          text,
          ...(activityId === undefined ? {} : { activityId }),
        });
        this.sendJson(response, 202, {
          reply: result.reply,
          event: result.event,
          destination: "test-inbox",
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/test-inbox") {
        this.requireStaticToken(request, this.config.ownerToken);
        this.sendJson(response, 200, { replies: this.activities.listReplies() });
        return;
      }

      throw new HttpError(404, "未找到接口");
    } catch (error) {
      if (error instanceof HttpError) {
        this.sendJson<ErrorBody>(response, error.status, { error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : "未知错误";
      const status = this.isClientError(message) ? 400 : 500;
      this.sendJson<ErrorBody>(response, status, {
        error: status === 500 ? "网关内部错误" : message,
      });
    }
  }

  private acceptSocket(socket: WebSocket): void {
    const authTimer = setTimeout(() => {
      socket.close(4001, "authentication timeout");
    }, 10_000);
    const session: ClientSession = { authenticated: false, authTimer };
    this.sessions.set(socket, session);
    socket.on("message", (data) => {
      this.handleSocketMessage(socket, data);
    });
    socket.on("close", () => {
      clearTimeout(session.authTimer);
      this.sessions.delete(socket);
    });
    socket.on("error", () => {
      socket.close();
    });
    this.sendSocket(socket, {
      type: "hello",
      protocol_version: "1.0.0",
      authentication: ["pair.request", "auth"],
    });
  }

  private handleSocketMessage(socket: WebSocket, data: RawData): void {
    try {
      const message = this.requireObject(JSON.parse(data.toString()) as unknown);
      const type = this.requireText(message.type, "type", 64);
      const session = this.sessions.get(socket);
      if (session === undefined) {
        socket.close(1011, "session missing");
        return;
      }

      if (!session.authenticated && type === "pair.request") {
        this.handlePairRequest(socket, session, message);
        return;
      }
      if (!session.authenticated && type === "auth") {
        this.handleSocketAuth(socket, session, message);
        return;
      }
      if (!session.authenticated || session.deviceId === undefined) {
        throw new HttpError(401, "设备尚未认证");
      }

      const device = this.store.getDevice(session.deviceId);
      if (device === null || device.revoked_at !== null) {
        throw new HttpError(401, "设备认证已失效");
      }

      if (type === "activity.read") {
        this.requireScope(device, "activity:read");
        const activityId = this.requireUuid(message.activity_id, "activity_id");
        const result = this.activities.markRead(activityId, device.id);
        this.broadcastForActivity(result.activity, {
          type: "activity.updated",
          activity: result.activity,
          event: result.event,
        });
        return;
      }
      if (type === "reply.submit") {
        this.requireScope(device, "reply:create");
        const text = this.requireText(message.text, "text", 4_000);
        const activityId = this.optionalUuid(message.activity_id, "activity_id");
        const correlationId =
          activityId === undefined
            ? randomUUID()
            : this.requireActivity(activityId).correlation_id;
        const result = this.activities.recordReply({
          correlationId,
          deviceId: device.id,
          text,
          ...(activityId === undefined ? {} : { activityId }),
        });
        this.sendSocket(socket, {
          type: "reply.accepted",
          reply: result.reply,
          event: result.event,
          destination: "test-inbox",
        });
        return;
      }
      if (type === "ping") {
        this.sendSocket(socket, { type: "pong", now: new Date().toISOString() });
        return;
      }
      throw new HttpError(400, "未知 WS 消息类型");
    } catch (error) {
      const message = error instanceof Error ? error.message : "消息格式错误";
      this.sendSocket(socket, { type: "error", error: message });
    }
  }

  private handlePairRequest(
    socket: WebSocket,
    session: ClientSession,
    message: Record<string, unknown>,
  ): void {
    this.assertOnlyKeys(message, ["type", "device_id", "label"]);
    const deviceId = this.requireDeviceId(message.device_id);
    const label = this.requireText(message.label, "label", 80);
    if (this.store.getDevice(deviceId) !== null) {
      throw new HttpError(409, "设备已配对，请使用已有 token 认证");
    }

    let code = "";
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = createPairingCode();
      if (this.store.getPairing(candidate) === null) {
        code = candidate;
        break;
      }
    }
    if (code.length === 0) {
      throw new Error("无法生成唯一配对码");
    }

    const requestedAt = new Date().toISOString();
    const expiresAt = new Date(
      Date.parse(requestedAt) + this.config.pairingTtlMs,
    ).toISOString();
    this.store.createPairing({
      code,
      device_id: deviceId,
      label,
      requested_at: requestedAt,
      expires_at: expiresAt,
      approved_at: null,
    });
    clearTimeout(session.authTimer);
    session.authTimer = setTimeout(() => {
      socket.close(4001, "pairing approval timeout");
    }, this.config.pairingTtlMs);
    session.pendingCode = code;
    const event = this.journal.append({
      correlationId: randomUUID(),
      type: "pairing.requested",
      source: { id: deviceId, kind: "surface" },
      subject: { kind: "device", id: deviceId },
      security: {
        sourceTrust: "untrusted",
        actionRisk: "L0",
        sideEffectAllowed: false,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: { device_id: deviceId, label, expires_at: expiresAt },
      },
      occurredAt: requestedAt,
    });
    this.sendSocket(socket, {
      type: "pairing.required",
      code,
      expires_at: expiresAt,
      event_id: event.event_id,
    });
  }

  private handleSocketAuth(
    socket: WebSocket,
    session: ClientSession,
    message: Record<string, unknown>,
  ): void {
    this.assertOnlyKeys(message, ["type", "device_id", "token"]);
    const deviceId = this.requireDeviceId(message.device_id);
    const token = this.requireText(message.token, "token", 256);
    const device = this.store.getDevice(deviceId);
    if (
      device === null ||
      device.revoked_at !== null ||
      !tokenMatchesHash(token, device.token_hash)
    ) {
      throw new HttpError(401, "设备认证失败");
    }
    this.requireScope(device, "activity:view");
    session.authenticated = true;
    session.deviceId = deviceId;
    delete session.pendingCode;
    clearTimeout(session.authTimer);
    this.sendSocket(socket, {
      type: "auth.ok",
      device: {
        id: device.id,
        label: device.label,
        role: device.role,
        scopes: device.scopes,
      },
    });
    this.sendSocket(socket, {
      type: "sync",
      activities: this.syncDevice(device.id),
      server_time: new Date().toISOString(),
    });
  }

  private notifyPairingApproved(code: string, device: Device, token: string): void {
    for (const [socket, session] of this.sessions) {
      if (session.pendingCode !== code || socket.readyState !== WebSocket.OPEN) {
        continue;
      }
      this.sendSocket(socket, {
        type: "pairing.approved",
        device_id: device.id,
        role: device.role,
        scopes: device.scopes,
        token,
      });
    }
  }

  private syncDevice(deviceId: string): Activity[] {
    const routeTarget = this.routeTargetForDevice(deviceId);
    return this.activities
      .list()
      .filter((activity) => {
        const explanation = this.routing.why(activity);
        return explanation !== null && explanation.targets.includes(routeTarget);
      })
      .map((activity) => {
        const delivery = activity.deliveries.find(
          (item) => item.surface_id === deviceId,
        );
        if (
          delivery?.status === "delivered" ||
          delivery?.status === "acknowledged"
        ) {
          return activity;
        }
        return this.activities.recordDelivery(activity.id, deviceId).activity;
      });
  }

  private broadcastActivity(
    activity: Activity,
    event: EventEnvelope,
    targets: string[],
  ): Activity {
    let current = activity;
    const deliveredDevices = new Set<string>();
    for (const [socket, session] of this.sessions) {
      if (
        socket.readyState !== WebSocket.OPEN ||
        !session.authenticated ||
        session.deviceId === undefined ||
        !targets.includes(this.routeTargetForDevice(session.deviceId))
      ) {
        continue;
      }
      const device = this.store.getDevice(session.deviceId);
      if (device === null || !device.scopes.includes("activity:view")) {
        continue;
      }
      if (!deliveredDevices.has(device.id)) {
        current = this.activities.recordDelivery(activity.id, device.id).activity;
        deliveredDevices.add(device.id);
      }
      this.sendSocket(socket, { type: "activity.created", activity: current, event });
    }
    return current;
  }

  private routeTargetForDevice(deviceId: string): string {
    return deviceId === "mac-notification" ? "mac-notification" : "web-surface";
  }

  private broadcastForActivity(activity: Activity, message: unknown): void {
    const targets = this.routing.why(activity)?.targets ?? [];
    for (const [socket, session] of this.sessions) {
      if (
        socket.readyState === WebSocket.OPEN &&
        session.authenticated &&
        session.deviceId !== undefined &&
        targets.includes(this.routeTargetForDevice(session.deviceId))
      ) {
        this.sendSocket(socket, message);
      }
    }
  }

  private requireStaticToken(request: IncomingMessage, expected: string): void {
    const token = this.bearerToken(request);
    if (token === null || !secretsEqual(token, expected)) {
      throw new HttpError(401, "认证失败");
    }
  }

  private requireDevice(request: IncomingMessage, scope: DeviceScope): Device {
    const token = this.bearerToken(request);
    const deviceId = request.headers["x-octo-device-id"];
    if (token === null || typeof deviceId !== "string") {
      throw new HttpError(401, "缺少设备认证");
    }
    const device = this.store.getDevice(deviceId);
    if (
      device === null ||
      device.revoked_at !== null ||
      !tokenMatchesHash(token, device.token_hash)
    ) {
      throw new HttpError(401, "设备认证失败");
    }
    this.requireScope(device, scope);
    return device;
  }

  private requireScope(device: Device, scope: DeviceScope): void {
    if (!device.scopes.includes(scope)) {
      throw new HttpError(403, `设备缺少 scope: ${scope}`);
    }
  }

  private assertRoleScopes(role: DeviceRole, scopes: DeviceScope[]): void {
    const allowed: Record<DeviceRole, ReadonlySet<DeviceScope>> = {
      surface: new Set(["activity:view", "activity:read", "reply:create"]),
      source: new Set(["event:create"]),
      observer: new Set(["activity:view"]),
    };
    if (scopes.some((scope) => !allowed[role].has(scope))) {
      throw new HttpError(400, `role ${role} 不允许请求给定 scopes`);
    }
  }

  private parseRole(value: unknown): DeviceRole {
    if (typeof value !== "string" || !deviceRoles.includes(value as DeviceRole)) {
      throw new HttpError(400, "role 无效");
    }
    return value as DeviceRole;
  }

  private parseContext(value: unknown): ContextMode {
    if (
      typeof value !== "string" ||
      !contextModes.includes(value as ContextMode)
    ) {
      throw new HttpError(400, "context 必须是 home、away 或 dnd");
    }
    return value as ContextMode;
  }

  private requireActivity(id: string): Activity {
    const activity = this.activities.get(id);
    if (activity === null) {
      throw new HttpError(404, "Activity 不存在");
    }
    return activity;
  }

  private bearerToken(request: IncomingMessage): string | null {
    const header = request.headers.authorization;
    if (header === undefined || !header.startsWith("Bearer ")) {
      return null;
    }
    const token = header.slice("Bearer ".length);
    return token.length === 0 ? null : token;
  }

  private async readJson(request: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > this.config.maxBodyBytes) {
        throw new HttpError(413, "请求体过大");
      }
      chunks.push(buffer);
    }
    if (chunks.length === 0) {
      throw new HttpError(400, "请求体不能为空");
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    } catch {
      throw new HttpError(400, "请求体不是合法 JSON");
    }
  }

  private requireObject(value: unknown): Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new HttpError(400, "消息必须是 JSON object");
    }
    return value as Record<string, unknown>;
  }

  private assertOnlyKeys(
    value: Record<string, unknown>,
    allowed: string[],
  ): void {
    const allowedSet = new Set(allowed);
    if (Object.keys(value).some((key) => !allowedSet.has(key))) {
      throw new HttpError(400, "消息含未知字段");
    }
  }

  private requireText(value: unknown, name: string, maxLength: number): string {
    if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
      throw new HttpError(400, `${name} 必须是 1-${maxLength} 字符文本`);
    }
    return value;
  }

  private requireDeviceId(value: unknown): string {
    const deviceId = this.requireText(value, "device_id", 63);
    if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(deviceId)) {
      throw new HttpError(400, "device_id 格式无效");
    }
    return deviceId;
  }

  private requireUuid(value: unknown, name: string): string {
    const result = this.optionalUuid(value, name);
    if (result === undefined) {
      throw new HttpError(400, `${name} 必填`);
    }
    return result;
  }

  private optionalUuid(value: unknown, name: string): string | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (
      typeof value !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value,
      )
    ) {
      throw new HttpError(400, `${name} 必须是 UUID`);
    }
    return value;
  }

  private sendSocket(socket: WebSocket, message: unknown): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }

  private staticFile(
    pathname: string,
  ): { contentType: string; content: Buffer } | null {
    const files: Record<string, { name: string; contentType: string }> = {
      "/": { name: "index.html", contentType: "text/html; charset=utf-8" },
      "/app.js": {
        name: "app.js",
        contentType: "text/javascript; charset=utf-8",
      },
      "/styles.css": {
        name: "styles.css",
        contentType: "text/css; charset=utf-8",
      },
    };
    const file = files[pathname];
    if (file === undefined) {
      return null;
    }
    return {
      contentType: file.contentType,
      content: readFileSync(new URL(`../web/${file.name}`, import.meta.url)),
    };
  }

  private sendJson<T>(response: ServerResponse, status: number, body: T): void {
    response.statusCode = status;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.end(JSON.stringify(body));
  }

  private setCallbackCors(
    response: ServerResponse,
    channel: string | undefined,
  ): void {
    if (channel !== "ntfy" || this.config.ntfy === null) return;
    response.setHeader(
      "Access-Control-Allow-Origin",
      new URL(this.config.ntfy.serverUrl).origin,
    );
    response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    response.setHeader("Vary", "Origin");
  }

  private isClientError(message: string): boolean {
    return /不存在|已使用|已过期|不能恢复|违反契约/.test(message);
  }
}
