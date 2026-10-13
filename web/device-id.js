export const storageKeys = {
  deviceId: "octoooo.deviceId",
  token: "octoooo.deviceToken",
};

export const DEVICE_ID_UNAVAILABLE =
  "当前环境缺少可用的 Web Crypto，无法生成本机设备 ID";

const RANDOM_BYTES = 12;

function bytesToHex(bytes) {
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

export function createDeviceId(cryptoImpl) {
  if (typeof cryptoImpl?.randomUUID === "function") {
    return `web-${cryptoImpl.randomUUID()}`;
  }
  if (typeof cryptoImpl?.getRandomValues === "function") {
    const bytes = new Uint8Array(RANDOM_BYTES);
    cryptoImpl.getRandomValues(bytes);
    return `web-${bytesToHex(bytes)}`;
  }
  throw new Error(DEVICE_ID_UNAVAILABLE);
}

export function loadOrCreateDeviceId(storage, cryptoImpl) {
  const existing = storage.getItem(storageKeys.deviceId);
  if (existing) return existing;
  const created = createDeviceId(cryptoImpl);
  storage.setItem(storageKeys.deviceId, created);
  return created;
}

export function clearLocalIdentity(storage) {
  storage.removeItem(storageKeys.deviceId);
  storage.removeItem(storageKeys.token);
}
