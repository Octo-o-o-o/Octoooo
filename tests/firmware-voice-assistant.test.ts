import { describe, expect, it } from "vitest";
import { deviceSocketAllowed } from "../src/device-ingress.js";

describe("固件语音入口授权", () => {
  it("TLS 入口保留旧音频开启限制，仅开放授权项目转写分帧", () => {
    for (const type of ["agent-input.audio.begin", "audio.chunk", "audio.end", "audio.cancel", "assistant.cancel"]) expect(deviceSocketAllowed(type)).toBe(true);
    for (const type of ["audio.begin", "assistant.status", "assistant.turn", "assistant.confirm"]) {
      expect(deviceSocketAllowed(type)).toBe(false);
    }
  });
});
