import { DeviceClient } from "./client.js";

const configuredGateway = document.querySelector('meta[name="anyvia-gateway"]')?.content;
const gateway = configuredGateway ? new DeviceClient({ baseUrl: configuredGateway }) : null;

export function gatewayUrl(path) {
  return gateway ? gateway.url(path) : path;
}
