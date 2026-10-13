import { createRequestId } from "@anyvia/client";
import type { DeviceIdentity } from "@anyvia/client";

export function loadDeviceIdentity(base: string): { id: string; identity: DeviceIdentity | null } {
  const key = `anyvia.device.v1:${base}`;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null") as { id?: unknown; token?: unknown } | null;
    if (saved && typeof saved.id === "string") return { id: saved.id, identity: typeof saved.token === "string" ? { id: saved.id, token: saved.token } : null };
  } catch { /* Corrupt identity cannot authorize requests. */ }
  // Legacy credentials lack a Gateway binding; only the same-origin embedded product can adopt them.
  if (base === location.origin && document.querySelector('meta[name="anyvia-embedded-gateway"]')) {
    const id = localStorage.getItem("octoooo.deviceId"), token = localStorage.getItem("octoooo.deviceToken");
    if (id && token) {
      localStorage.setItem(key, JSON.stringify({ id, token }));
      try {
        const pending = JSON.parse(sessionStorage.getItem("octoooo.pendingAgentRequest") ?? "null") as { binding?: unknown; input?: Record<string, unknown> } | null;
        if (pending?.binding === token && pending.input && ["request_id", "session_id", "text"].every(name => typeof pending.input![name] === "string")) {
          sessionStorage.setItem("anyvia.pendingAgentRequest.v1", JSON.stringify({ binding: `${base}:${token}`, input: pending.input }));
          sessionStorage.removeItem("octoooo.pendingAgentRequest");
        }
      } catch { /* Invalid pending data cannot cause a submission. */ }
      localStorage.removeItem("octoooo.deviceId"); localStorage.removeItem("octoooo.deviceToken");
      return { id, identity: { id, token } };
    }
  }
  const id = `web-${createRequestId()}`;
  localStorage.setItem(key, JSON.stringify({ id }));
  return { id, identity: null };
}

export function clearPendingIdentity(base: string, token: string | undefined): void {
  if (!token) return;
  try {
    const value = JSON.parse(sessionStorage.getItem("anyvia.pendingAgentRequest.v1") ?? "null") as { binding?: unknown } | null;
    if (value?.binding === `${base}:${token}`) sessionStorage.removeItem("anyvia.pendingAgentRequest.v1");
  } catch { /* Unrelated or malformed pending state is never sent. */ }
}
