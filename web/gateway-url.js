import { DeviceClient } from "./client.js";

export function gatewayUrl(path) {
  const configured = document.querySelector('meta[name="anyvia-gateway"]')?.content;
  return configured ? new DeviceClient({ baseUrl: configured }).url(path) : path;
}
