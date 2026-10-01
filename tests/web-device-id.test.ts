import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  DEVICE_ID_UNAVAILABLE,
  clearLocalIdentity,
  createDeviceId,
  loadOrCreateDeviceId,
  storageKeys,
} from "../web/device-id.js";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe("Web device ID", () => {
  it("优先使用完整 crypto.randomUUID，至少 96 bit", () => {
    const uuid = "12345678-1234-4234-8234-123456789abc";
    const id = createDeviceId({
      randomUUID: () => uuid,
    });
    expect(id).toBe(`web-${uuid}`);
    expect(id.slice(4).replaceAll("-", "").length * 4).toBeGreaterThanOrEqual(96);
  });

  it("randomUUID 不可用时用 getRandomValues 生成至少 96 bit", () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      expect(bytes.length).toBeGreaterThanOrEqual(12);
      bytes.fill(0xab);
      return bytes;
    });
    const id = createDeviceId({ getRandomValues });
    expect(getRandomValues).toHaveBeenCalledOnce();
    expect(id).toMatch(/^web-[0-9a-f]{24}$/);
    expect(id).toBe(`web-${"ab".repeat(12)}`);
  });

  it("localStorage 已有 ID 时复用且不调用 Crypto", () => {
    const storage = memoryStorage({
      [storageKeys.deviceId]: "web-existing-id",
    });
    const cryptoImpl = {
      randomUUID: vi.fn(() => "ffffffff-ffff-4fff-8fff-ffffffffffff"),
      getRandomValues: vi.fn(),
    };
    expect(loadOrCreateDeviceId(storage, cryptoImpl)).toBe("web-existing-id");
    expect(cryptoImpl.randomUUID).not.toHaveBeenCalled();
    expect(cryptoImpl.getRandomValues).not.toHaveBeenCalled();
  });

  it("无 Crypto 时抛出明确错误且不写入", () => {
    const storage = memoryStorage();
    expect(() => loadOrCreateDeviceId(storage, {})).toThrow(DEVICE_ID_UNAVAILABLE);
    expect(storage.getItem(storageKeys.deviceId)).toBeNull();
  });

  it("重置本机身份删除 device ID 与 token", () => {
    const storage = memoryStorage({
      [storageKeys.deviceId]: "web-existing-id",
      [storageKeys.token]: "must-not-remain",
    });
    clearLocalIdentity(storage);
    expect(storage.getItem(storageKeys.deviceId)).toBeNull();
    expect(storage.getItem(storageKeys.token)).toBeNull();
  });

  it("页面脚本使用安全 DOM API，且保持旧 localStorage key", () => {
    const sources = ["app.js", "device-id.js", "index.html"].map((name) =>
      readFileSync(join(process.cwd(), "web", name), "utf8"),
    );
    for (const source of sources) {
      expect(source).not.toMatch(/\binnerHTML\b/);
      expect(source).not.toMatch(/\bouterHTML\b/);
      expect(source).not.toMatch(/\binsertAdjacentHTML\b/);
      expect(source).not.toMatch(/\bdocument\.write\b/);
    }
    const deviceIdSource = sources[1] ?? "";
    expect(deviceIdSource).toContain('deviceId: "octoooo.deviceId"');
    expect(deviceIdSource).toContain('token: "octoooo.deviceToken"');
  });
});
