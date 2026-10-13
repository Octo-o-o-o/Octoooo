import { ClientError } from "../client-error.js";
import type { PresentationService } from "../modules/presentation/application/service.js";
import type { DeviceActor } from "../modules/presentation/domain/records.js";
import { FORBIDDEN, only } from "../modules/presentation/domain/input.js";
import { PREVIEW_PHRASE_ID, REAL_PROVIDER, DOUBAO_SAMPLE_RATE_PLACEMENT } from "../modules/presentation/domain/contract.js";
import { presentationRoute } from "../speech/routes.js";
export interface HandleInput {
  method: string;
  path: string;
  actor: { kind: "owner" } | { kind: "device"; device: DeviceActor };
  json: Record<string, unknown> | null;
  raw: Buffer | null;
  range?: string;
}

export async function presentationHttp(service: PresentationService, input: HandleInput): Promise<{ status: number; contentType: string; body: Buffer; headers: Record<string, string> }> {
    const route = presentationRoute(input.method, input.path);
    if (route === null) throw new ClientError("接口不存在", 404);
    if (route === "owner" && input.actor.kind !== "owner") throw new ClientError("接口不存在", 404);
    if (route === "device" && input.actor.kind !== "device") throw new ClientError("接口不存在", 404);
    const json = input.json;
    if (json !== null) only(json, Object.keys(json).filter((key) => !FORBIDDEN.has(key)));
    const device = input.actor.kind === "device" ? input.actor.device : null;
    if (input.method === "GET" && input.path === "/v2/presentation/bootstrap" && device) return jsonResult(200, service.bootstrap(device));
    if (input.method === "GET" && input.path === "/v2/presentation/preferences" && device) return jsonResult(200, service.publicPrefs(device));
    if ((input.method === "PATCH" || input.method === "POST") && input.path === "/v2/presentation/preferences" && device) {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, service.patchPreferences(device, json));
    }
    if (input.method === "GET" && input.path === "/v2/presentation/references" && device) return jsonResult(200, { references: service.references(device) });
    if (input.method === "POST" && input.path === "/v2/presentation/previews" && device) {
      if (json === null) throw new ClientError("请求必须是对象");
      only(json, ["phrase_id", "nonce", "client_generation"]);
      if (json.phrase_id !== PREVIEW_PHRASE_ID) throw new ClientError("试听句子无效");
      const job = await service.createFromRef(device, json, "preview");
      return jsonResult(202, service.publicJob(job));
    }
    if (input.method === "GET" && input.path === "/v2/presentation/speech-jobs" && device) return jsonResult(200, { jobs: service.openJobs(device) });
    if (input.method === "POST" && input.path === "/v2/presentation/speech-jobs" && device) {
      if (json === null) throw new ClientError("请求必须是对象");
      only(json, ["opaque_ref", "nonce", "client_generation", "intent"]);
      if (json.intent !== "auto" && json.intent !== "manual") throw new ClientError("意图无效");
      const job = await service.createFromRef(device, json, json.intent);
      return jsonResult(202, service.publicJob(job));
    }
    const jobMatch = /^\/v2\/presentation\/speech-jobs\/([0-9a-f]{32})(?:\/(start|renew|cancel|playback))?$/.exec(input.path);
    if (jobMatch && device) {
      const jobId = jobMatch[1] ?? "";
      const action = jobMatch[2];
      if (input.method === "GET" && action === undefined) return jsonResult(200, service.jobView(device, jobId));
      if (input.method === "POST" && action === "start") {
        const generation = Number(json?.client_generation ?? service.playbackGeneration(device.id, jobId));
        return jsonResult(200, service.start(device, jobId, generation));
      }
      if (input.method === "POST" && action === "renew") {
        if (typeof json?.fence_id !== "string") throw new ClientError("fence 无效");
        return jsonResult(200, service.renew(device, jobId, json.fence_id));
      }
      if (input.method === "POST" && action === "cancel") return jsonResult(200, service.cancel(device.id, jobId));
      if (input.method === "POST" && action === "playback") {
        if (typeof json?.state !== "string") throw new ClientError("播放状态无效");
        return jsonResult(200, service.reportPlayback(device.id, jobId, json.state));
      }
    }
    const audioMatch = /^\/v2\/presentation\/audio\/([0-9a-f]{32})$/.exec(input.path);
    if (input.method === "GET" && audioMatch && device) return presentationAudio(service, device.id, audioMatch[1] ?? "", input.range);
    const envelopeMatch = /^\/v2\/presentation\/envelopes\/([0-9a-f]{32})$/.exec(input.path);
    if (input.method === "GET" && envelopeMatch && device) return jsonResult(200, service.envelope(device.id, envelopeMatch[1] ?? ""));
    const manifestMatch = /^\/v2\/presentation\/avatars\/([0-9a-f]{32})\/manifest$/.exec(input.path);
    if (input.method === "GET" && manifestMatch && device) return jsonResult(200, service.manifest(device.id, manifestMatch[1] ?? ""));
    const assetMatch = /^\/v2\/presentation\/avatars\/([0-9a-f]{32})\/assets\/([A-Za-z0-9._-]{1,64})$/.exec(input.path);
    if (input.method === "GET" && assetMatch && device) {
      const body = service.avatarFile(device.id, assetMatch[1] ?? "", assetMatch[2] ?? "");
      const type = (assetMatch[2] ?? "").endsWith(".rgb565") ? "application/octet-stream" : (assetMatch[2] ?? "").endsWith(".webp") ? "image/webp" : "image/png";
      return { status: 200, contentType: type, body, headers: { "cache-control": "no-store" } };
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/profiles") {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, service.saveProfile(json));
    }
    if (input.actor.kind === "owner" && input.method === "GET" && input.path === "/v2/owner/presentation/profiles") {
      const rows = service.profiles();
      return jsonResult(200, { profiles: rows, real_service: REAL_PROVIDER, sample_rate_placement: DOUBAO_SAMPLE_RATE_PLACEMENT });
    }
    const profilePatch = /^\/v2\/owner\/presentation\/profiles\/([0-9a-f]{32})$/.exec(input.path);
    if (input.actor.kind === "owner" && input.method === "PATCH" && profilePatch) {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, service.updateProfile(profilePatch[1] ?? "", json));
    }
    const revokeMatch = /^\/v2\/owner\/presentation\/profiles\/([0-9a-f]{32})\/revoke$/.exec(input.path);
    if (input.actor.kind === "owner" && input.method === "POST" && revokeMatch) return jsonResult(200, service.revokeProfile(revokeMatch[1] ?? ""));
    const ownerPrefs = /^\/v2\/owner\/presentation\/devices\/([^/]+)\/preferences$/.exec(input.path);
    if (input.actor.kind === "owner" && input.method === "GET" && ownerPrefs) {
      const deviceId = decodeURIComponent(ownerPrefs[1] ?? "");
      return jsonResult(200, { revision: service.preferencesRevision(deviceId) });
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/preferences") {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, service.ownerPreferences(json));
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/avatars/publish") {
      if (typeof json?.id !== "string") throw new ClientError("形象无效");
      return jsonResult(200, service.publishAvatar(json.id));
    }
    const secretMatch = /^\/v2\/owner\/presentation\/profiles\/([0-9a-f]{32})\/secret$/.exec(input.path);
    if (input.actor.kind === "owner" && input.method === "POST" && secretMatch) {
      if (typeof json?.secret !== "string") throw new ClientError("凭据无效");
      return jsonResult(200, service.putSecret(secretMatch[1] ?? "", json.secret));
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/grants") {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, service.grant(json));
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/hitl") {
      if (json === null) throw new ClientError("请求必须是对象");
      return jsonResult(200, service.setHitl(json));
    }
    if (input.actor.kind === "owner" && input.method === "POST" && input.path === "/v2/owner/presentation/avatars") {
      if (input.raw === null) throw new ClientError("缺少形象包");
      return jsonResult(201, await service.importAvatar(input.raw));
    }
    const avatarGrant = /^\/v2\/owner\/presentation\/avatars\/([0-9a-f]{32})\/grants$/.exec(input.path);
    if (input.actor.kind === "owner" && input.method === "POST" && avatarGrant) {
      if (typeof json?.device_id !== "string") throw new ClientError("设备无效");
      return jsonResult(200, service.grantAvatar(avatarGrant[1] ?? "", json.device_id));
    }
    const ownerAvatar = /^\/v2\/owner\/presentation\/avatars\/([0-9a-f]{32})$/.exec(input.path);
    if (input.actor.kind === "owner" && input.method === "GET" && ownerAvatar) {
      return jsonResult(200, service.publishedAvatar(ownerAvatar[1] ?? ""));
    }
    throw new ClientError("接口不存在", 404);
  }


export function presentationAudio(service: PresentationService, deviceId: string, jobId: string, range?: string) {
  return { contentType: "audio/wav", ...ranged(service.audioBytes(deviceId, jobId), range) };
}
function jsonResult(status: number, body: unknown): { status: number; contentType: string; body: Buffer; headers: Record<string, string> } {
  return { status, contentType: "application/json; charset=utf-8", body: Buffer.from(JSON.stringify(body)), headers: { "cache-control": "no-store" } };
}

function ranged(body: Buffer, header?: string): { status: number; body: Buffer; headers: Record<string, string> } {
  const headers: Record<string, string> = { "cache-control": "no-store", "accept-ranges": "bytes" };
  if (header === undefined || header === "") {
    headers["content-length"] = String(body.length);
    return { status: 200, body, headers };
  }
  const match = /^bytes=(\d+)-(\d*)$/.exec(header);
  const start = match === null ? -1 : Number(match[1]);
  const end = match === null || match[2] === "" ? body.length - 1 : Number(match[2]);
  if (match === null || start > end || start >= body.length || end >= body.length) {
    headers["content-range"] = `bytes */${body.length}`;
    return { status: 416, body: Buffer.alloc(0), headers };
  }
  const slice = body.subarray(start, end + 1);
  headers["content-range"] = `bytes ${start}-${end}/${body.length}`;
  headers["content-length"] = String(slice.length);
  return { status: 206, body: slice, headers };
}
