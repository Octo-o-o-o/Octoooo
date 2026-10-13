const ID = "[0-9a-f]{32}";
const ASSET = "[A-Za-z0-9._-]{1,64}";

const deviceRoutes: Array<{ method: string; pattern: RegExp }> = [
  { method: "GET", pattern: /^\/v2\/presentation\/bootstrap$/ },
  { method: "GET", pattern: /^\/v2\/presentation\/preferences$/ },
  { method: "PATCH", pattern: /^\/v2\/presentation\/preferences$/ },
  { method: "POST", pattern: /^\/v2\/presentation\/preferences$/ },
  { method: "GET", pattern: /^\/v2\/presentation\/references$/ },
  { method: "POST", pattern: /^\/v2\/presentation\/previews$/ },
  { method: "POST", pattern: /^\/v2\/presentation\/speech-jobs$/ },
  { method: "GET", pattern: /^\/v2\/presentation\/speech-jobs$/ },
  { method: "GET", pattern: new RegExp(`^\\/v2\\/presentation\\/speech-jobs\\/${ID}$`) },
  { method: "GET", pattern: new RegExp(`^\\/v2\\/presentation\\/audio\\/${ID}$`) },
  { method: "GET", pattern: new RegExp(`^\\/v2\\/presentation\\/envelopes\\/${ID}$`) },
  { method: "POST", pattern: new RegExp(`^\\/v2\\/presentation\\/speech-jobs\\/${ID}\\/(start|renew|cancel|playback)$`) },
  { method: "GET", pattern: new RegExp(`^\\/v2\\/presentation\\/avatars\\/${ID}\\/manifest$`) },
  { method: "GET", pattern: new RegExp(`^\\/v2\\/presentation\\/avatars\\/${ID}\\/assets\\/${ASSET}$`) },
];

const ownerRoutes: Array<{ method: string; pattern: RegExp }> = [
  { method: "GET", pattern: /^\/v2\/owner\/presentation\/profiles$/ },
  { method: "POST", pattern: /^\/v2\/owner\/presentation\/profiles$/ },
  { method: "POST", pattern: new RegExp(`^\\/v2\\/owner\\/presentation\\/profiles\\/${ID}\\/secret$`) },
  { method: "PATCH", pattern: new RegExp(`^\\/v2\\/owner\\/presentation\\/profiles\\/${ID}$`) },
  { method: "POST", pattern: new RegExp(`^\\/v2\\/owner\\/presentation\\/profiles\\/${ID}\\/revoke$`) },
  { method: "POST", pattern: /^\/v2\/owner\/presentation\/preferences$/ },
  { method: "GET", pattern: /^\/v2\/owner\/presentation\/devices\/[^/]+\/preferences$/ },
  { method: "POST", pattern: /^\/v2\/owner\/presentation\/avatars\/publish$/ },
  { method: "POST", pattern: /^\/v2\/owner\/presentation\/grants$/ },
  { method: "POST", pattern: /^\/v2\/owner\/presentation\/hitl$/ },
  { method: "POST", pattern: /^\/v2\/owner\/presentation\/avatars$/ },
  { method: "GET", pattern: new RegExp(`^\\/v2\\/owner\\/presentation\\/avatars\\/${ID}$`) },
  { method: "POST", pattern: new RegExp(`^\\/v2\\/owner\\/presentation\\/avatars\\/${ID}\\/grants$`) },
];

function hit(table: Array<{ method: string; pattern: RegExp }>, method: string, path: string): boolean {
  return table.some((route) => route.method === method && route.pattern.test(path));
}

export function presentationDeviceAllowed(method: string, path: string): boolean {
  return hit(deviceRoutes, method, path);
}

export function presentationOwnerAllowed(method: string, path: string): boolean {
  return hit(ownerRoutes, method, path);
}

export function presentationRoute(method: string, path: string): "device" | "owner" | null {
  if (presentationOwnerAllowed(method, path)) return "owner";
  if (presentationDeviceAllowed(method, path)) return "device";
  return null;
}
