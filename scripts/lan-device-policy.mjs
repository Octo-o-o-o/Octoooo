// HTTP-only compatibility bridge for devices still using the LAN TLS helper.
// These routes remain authenticated by the Gateway; no Owner route is exposed.
export function lanDeviceAllowed(method, target) {
  const path = (target ?? "/").split("?")[0];
  if (method === "GET" && [
    "/v2/agent-input/catalog", "/v2/agent-input/queue", "/v2/agent-input/request",
    "/v3/device/personal/catalog", "/v3/device/personal/summary", "/v3/device/personal/artifacts",
    "/v2/presentation/bootstrap", "/v2/presentation/preferences", "/v2/presentation/references",
    "/v2/presentation/speech-jobs",
  ].includes(path)) return true;
  if (method === "POST" && [
    "/v2/agent-input/requests", "/v2/agent-input/actions", "/v3/device/personal/input",
    "/v2/presentation/speech-jobs", "/v2/presentation/preferences",
  ].includes(path)) return true;
  if (method === "GET" && /^\/v2\/presentation\/(speech-jobs|audio|envelopes)\/[0-9a-f]{32}$/.test(path)) return true;
  return method === "POST" && /^\/v2\/presentation\/speech-jobs\/[0-9a-f]{32}\/(start|renew|cancel|playback)$/.test(path);
}
