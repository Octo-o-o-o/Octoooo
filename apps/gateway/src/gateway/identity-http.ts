import type { Device, PairingChallenge, ProtocolVersion, EventEnvelope } from "../types.js";
import type { IdentityRepository } from "../modules/identity/ports/repository.js";
import type { IdentityAdministration, OwnerProfile } from "../modules/identity/application/administration.js";
import type { QueryAuthorization } from "../modules/authorization/application/service.js";
import { parseQueryGrant } from "../modules/authorization/domain/grant.js";
import { assertRoleScopes, parseScopes } from "../modules/identity/domain/scopes.js";
import { hashToken, issueToken } from "../security.js";
import { HttpError, requireObject, assertOnlyKeys, parseRole, parseTarget, requireText } from "./validation.js";
import type { PairingAttention } from "../adapters/sqlite/pairing-attention.js";
interface IdentityHttpContext {
  attention: PairingAttention;
  owner(): void;
  readJson(allowEmpty: boolean): Promise<unknown>;
  parseProfile(value: unknown): OwnerProfile;
  channelOwnsPairing(code: string): boolean;
  pairingHasOwner(code: string): boolean;
  administration: IdentityAdministration;
  devices: Pick<IdentityRepository, "listDevices" | "listPendingPairings" | "getPairing">;
  authorization: QueryAuthorization;
  protocol: ProtocolVersion;
  persistJournal(event: EventEnvelope): void;
  notifyApproved(code: string, device: Device, token: string): void;
  deviceProfile(device: Device): unknown;
  pairing11View(pairing: PairingChallenge): unknown;
  invalidate(id: string, reason: string): void;
  reply(status: number, body: unknown): void;
}
export async function identityHttp(method: string, url: URL, context: IdentityHttpContext): Promise<boolean> {
  const live = () => context.devices.listPendingPairings(new Date().toISOString())
    .filter(pairing => context.pairingHasOwner(pairing.code) && !context.channelOwnsPairing(pairing.code));
  const ignoreMatch = url.pathname.match(/^\/v1\/pairings\/([0-9]{6})\/ignore$/);
  if ((method === "GET" && url.pathname === "/v1/pairing-attention") ||
      (method === "POST" && (ignoreMatch || url.pathname === "/v1/pairing-attention/clear-ignored"))) {
    context.owner();
    if (url.search) throw new HttpError(400, "不支持查询参数");
    if (method === "POST") {
      assertOnlyKeys(requireObject(await context.readJson(true)), []);
      if (ignoreMatch) {
        const pairing = live().find(row => row.code === ignoreMatch[1]);
        if (!pairing) throw new HttpError(409, "设备请求已失效，请刷新后重试");
        context.attention.ignore(pairing.device_id);
      } else context.attention.clear();
    }
    context.reply(200, context.attention.snapshot(live()));
    return true;
  }
  const approvalMatch = url.pathname.match(
    /^\/v1\/pairings\/([0-9]{6})\/approve$/,
  );
  if (method === "POST" && approvalMatch !== null) {
    context.owner();
    const body = requireObject(await context.readJson(false));
    assertOnlyKeys(body, ["role", "scopes", "target", "profile"]);
    const role = parseRole(body.role);
    const scopes = parseScopes(body.scopes);
    assertRoleScopes(role, scopes);
    const target = parseTarget(body.target);
    const ownerProfile = Object.prototype.hasOwnProperty.call(body, "profile")
      ? context.parseProfile(body.profile)
      : null;
    const code = approvalMatch[1];
    if (code === undefined) {
      throw new HttpError(400, "配对码缺失");
    }
    if (context.channelOwnsPairing(code)) throw new HttpError(409, "飞书绑定须在飞书管理入口核对受众并显式授权");
    const challenge = context.devices.getPairing(code);
    if (challenge && challenge.approved_at === null && challenge.expires_at > new Date().toISOString() && !context.pairingHasOwner(code)) throw new HttpError(409, "配对连接已关闭，请在设备上重新获取配对码");
    const token = issueToken();
    const approvedAt = new Date().toISOString();
    const { device, event } = context.administration.approve({
      code, role, target, scopes, tokenHash: hashToken(token), at: approvedAt, profile: ownerProfile,
    });
    context.persistJournal(event);
    context.notifyApproved(code, device, token);
    const approvalBody: Record<string, unknown> = {
      device_id: device.id,
      role: device.role,
      target: device.target,
      scopes: device.scopes,
      token,
      event_id: event.event_id,
    };
    if (context.protocol === "1.1.0") {
      approvalBody.protocol_version = device.protocol_version;
      approvalBody.capabilities = device.capabilities;
      approvalBody.profile = context.deviceProfile(device);
      approvalBody.profile_source = device.profile_source;
    }
    context.reply(200, approvalBody);
    return true;
  }

  if (method === "GET" && url.pathname === "/v1/pairings") {
    context.owner();
    const pending = context.devices.listPendingPairings(new Date().toISOString())
      .filter(pairing => context.pairingHasOwner(pairing.code) || context.channelOwnsPairing(pairing.code));
    context.reply(200, {
      pairings:
        context.protocol === "1.1.0"
          ? pending.map((pairing) => ({ ...context.pairing11View(pairing) as object, ignored: context.attention.state(pairing.device_id).ignored === 1 }))
          : pending.map(pairing => ({...pairing, ignored: context.attention.state(pairing.device_id).ignored === 1})),
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/v1/devices") {
    context.owner();
    context.reply(200, {
      devices: context.devices.listDevices(),
    });
    return true;
  }

  const deviceActionMatch = url.pathname.match(
    /^\/v1\/devices\/([a-z0-9][a-z0-9-]{1,62})\/(revoke|rotate)$/,
  );
  if (method === "POST" && deviceActionMatch !== null) {
    context.owner();
    const deviceId = deviceActionMatch[1];
    const action = deviceActionMatch[2];
    if (deviceId === undefined || action === undefined) {
      throw new HttpError(400, "设备 id 缺失");
    }
    const body = requireObject(await context.readJson(true));
    assertOnlyKeys(body, []);
    const token = action === "rotate" ? issueToken() : null;
    const { device, event } = context.administration
      .change(deviceId, action as "revoke" | "rotate", new Date().toISOString(), token === null ? "" : hashToken(token));
    context.invalidate(device.id, "设备认证已失效");
    context.persistJournal(event);
    context.reply(200, { device, ...(token === null ? {} : { token }), event_id: event.event_id });
    return true;
  }

  const grantMatch = url.pathname.match(/^\/v1\/owner\/devices\/([^/]+)\/query-grant$/);
  if (grantMatch !== null && (method === "PUT" || method === "GET")) {
    context.owner();
    const id = decodeURIComponent(grantMatch[1]!);
    if (method === "PUT") {
      const before = context.authorization.description(id);
      const grant = parseQueryGrant(await context.readJson(false));
      const current = context.authorization.description(id);
      if (before.binding_id !== current.binding_id || before.generation !== current.generation) throw new HttpError(409, "授权已变化，请刷新后重试");
      context.authorization.replace(id, grant);
      context.invalidate(id, "设备认证已失效");
    }

    context.reply(200, { authorization: context.authorization.description(id) });
    return true;
  }
  const bridgeMatch = url.pathname.match(/^\/v1\/owner\/devices\/([^/]+)\/parent$/);
  if (bridgeMatch !== null && method === "PUT") {
    context.owner();
    const body = requireObject(await context.readJson(false));
    assertOnlyKeys(body, ["parent_id"]);
    const id = decodeURIComponent(bridgeMatch[1]!);
    context.authorization.bindChild(id, requireText(body.parent_id, "parent_id", 256));
    context.invalidate(id, "设备认证已失效");
    context.reply(200, { authorization: context.authorization.description(id) });
    return true;
  }

  return false;
}
