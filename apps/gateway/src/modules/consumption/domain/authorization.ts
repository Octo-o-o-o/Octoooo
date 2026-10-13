import type { Device } from "../../identity/domain/device.js";

export function consumptionEligible(device: Device, parentId: string | null): boolean {
  return device.role === "surface" && device.target === "web-surface" && device.auth_class === "strong" &&
    device.occasion === "work" && device.presentation_cap === "full" &&
    !["wearable", "ambient", "iot"].includes(device.form_factor) && parentId === null &&
    device.protocol_version === "1.1.0" && device.capabilities.includes("consumption_v1");
}

/** Feature projection also covers old 1.1 peers, not just the 1.0 envelope projection. */
export function withoutConsumption(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutConsumption);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "consumption_keys").map(([key, item]) => [key,
    ["scopes", "capabilities", "requested_capabilities"].includes(key) && Array.isArray(item)
      ? item.filter((entry) => entry !== "consumption:glance" && entry !== "consumption:view" && entry !== "consumption_v1") : withoutConsumption(item)]));
}

export function consumptionGlanceEligible(device: Device, parentId: string | null): boolean {
  return device.role === "surface" && device.target === "web-surface" && parentId === null &&
    device.presentation_cap !== "silent";
}
