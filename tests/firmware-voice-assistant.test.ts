import { existsSync, readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deviceSocketAllowed } from "../src/device-ingress.js";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("Passport 与 Tab5 共用语音助手适配器的接线", () => {
  it("两台设备编译同一份协议适配器，UI 只依赖无 cJSON 的类型头，帧只由适配器构造", () => {
    expect(read("firmware/ai-passport/main/CMakeLists.txt")).toContain("../../shared/octo_assistant/octo_assistant_client.c");
    expect(read("firmware/tab5/main/CMakeLists.txt")).toContain("../../shared/octo_assistant/octo_assistant_client.c");
    expect(read("firmware/ai-passport/main/octo_voice.h")).toContain('#include "octo_assistant_types.h"');
    expect(read("firmware/tab5/main/octo_assistant_ui.h")).toContain('#include "octo_assistant_types.h"');
    for (const path of ["firmware/ai-passport/main/octo_network.c", "firmware/tab5/main/octo_network.c"]) {
      const source = read(path);
      for (const call of ["oac_handle_message(", "oac_handle_error(", "oac_handle_disconnect(", "oac_build_status(", "oac_build_audio_chunk(", "oac_build_confirm("]) {
        expect(source).toContain(call);
      }
      expect(source).not.toMatch(/"assistant\.(turn|confirm|cancel)"/);
      // 网关正常关闭（重启）后必须重连，CLOSED 与 DISCONNECTED 同样清理认证、投影与语音轮次
      expect(source).toMatch(/\.enable_close_reconnect = true/);
      expect(source).toMatch(/case WEBSOCKET_EVENT_DISCONNECTED:\s*case WEBSOCKET_EVENT_CLOSED:/);
    }
  });

  it("Passport 边录边传：静态有界缓冲、没有整段 PCM/base64 缓冲，诊断文字只在 SELFTEST 构建", () => {
    const network = read("firmware/ai-passport/main/octo_network.c");
    const sound = read("firmware/ai-passport/main/octo_sound.c");
    const ui = read("firmware/ai-passport/main/octo_ui.c");
    expect(network).not.toMatch(/s_audio_base64|OCTO_AUDIO_BASE64_CAPACITY|octo_audio_last_buffer/);
    expect(network).toMatch(/#define OCTO_VOICE_CHUNK_BYTES 1600/);
    expect(network).toMatch(/static char s_voice_frame\[2400\];/);
    expect(read("firmware/ai-passport/main/octo_sound.h")).toMatch(/#define OCTO_SOUND_STREAM_BYTES 8000/);
    // 8KB 缓冲只够约 250ms：边录边传期间关 Wi-Fi 省电，避免 ACK 被攒到信标导致发送阻塞溢出，传完恢复
    expect(network).toMatch(/\(void\)esp_wifi_set_ps\(WIFI_PS_NONE\);\s+voice_stream\([^;]*\);\s+\(void\)esp_wifi_set_ps\(WIFI_PS_MIN_MODEM\);/);
    expect(read("firmware/ai-passport/main/CMakeLists.txt")).toMatch(/OCTO_QUOTA_MAX_ACCOUNTS=8/);
    expect(read("firmware/ai-passport/tests/CMakeLists.txt")).toMatch(/OCTO_QUOTA_MAX_ACCOUNTS=8/);
    expect(read("firmware/tab5/main/octo_ui.h")).toMatch(/#ifndef OCTO_QUOTA_MAX_ACCOUNTS\s+#define OCTO_QUOTA_MAX_ACCOUNTS 16/);
    expect(network).toMatch(/#ifdef OCTO_PASSPORT_SELFTEST[\s\S]{0,400}voice text=/);
    expect(sound).toMatch(/xStreamBufferCreateStatic/);
    expect(sound).toMatch(/mic_overflow/);
    expect(read("firmware/ai-passport/main/octo_sound.h")).toMatch(/#define OCTO_SOUND_MIC_SETTLE_BLOCKS 4/);
    expect(sound).toMatch(/if\(settle>0\)\{--settle;continue;\}[\s\S]{0,200}xStreamBufferSend/);
    expect(existsSync(join(root, "firmware/ai-passport/main/octo_audio_unavailable.c"))).toBe(false);
    expect(ui).not.toMatch(/voice_samples|voice_replies|全部进行中/);
    expect(ui).toMatch(/voice_choice = 1; \/\* 默认停在“取消”/);
    expect(read("firmware/ai-passport/tests/device_exercise.c")).not.toMatch(/octo_voice_confirm|OCTO_UI_ACTION_READ|OCTO_UI_ACTION_DISMISS/);
  });

  it("Tab5 录音按 esp_codec_dev 状态码读取，草稿结果按 audio_id 与发起事项关联，助手入口挂在一级页面", () => {
    const audio = read("firmware/tab5/main/octo_audio.c");
    expect(audio).toMatch(/ret == ESP_CODEC_DEV_OK\) \{\s*s_length \+= \(size_t\)want;/);
    expect(audio).not.toMatch(/got > 0/);
    // 开麦建立瞬态先读出丢弃，不计入上传的 PCM
    expect(audio).toMatch(/for \(size_t settle = OCTO_AUDIO_SETTLE_BYTES;[\s\S]{0,200}esp_codec_dev_read\(s_mic, s_buffer, want\)[\s\S]*while \(err == ESP_OK && !s_stop_requested && s_length < OCTO_AUDIO_CAPACITY\)/);
    // 新一轮录音清掉上一轮回复，失败时不会挨着旧答案；V3 不再造空的「回复」占位
    const assistantUi = read("firmware/tab5/main/octo_assistant_ui.c");
    expect(assistantUi).toContain("正在听……");
    expect(assistantUi).toMatch(/新一轮开始即清掉上一轮回复[\s\S]{0,240}lv_label_set_text\(s_reply, ""\);/);
    expect(assistantUi).toContain("继续提问");
    expect(assistantUi).toContain("想了解哪项任务？");
    expect(assistantUi).toMatch(/hidden\(s_mic, !mic\)/);
    expect(assistantUi).toMatch(/提交已发出后返回只关页面/);
    expect(assistantUi).not.toContain("回复会显示在这里。");
    const network = read("firmware/tab5/main/octo_network.c");
    // 快照页解析含来源/用量条目时 6144 栈溢出（真机复位循环），动作任务至少 12288
    expect(network).toMatch(/xTaskCreate\(action_task, "octo_actions", 12288,/);
    expect(network).toMatch(/strlcpy\(s_audio_id, audio_id, sizeof\(s_audio_id\)\)/);
    expect(network).toMatch(/strcmp\(audio_id, s_audio_id\) == 0/);
    const ui = read("firmware/tab5/main/octo_ui.c");
    expect(ui).toMatch(/strcmp\(s_voice_detail_id, s_detail_id\) != 0/);
    expect(ui).toMatch(/octo_assistant_ui_set_root\(is_root\)/);
    expect(ui).toMatch(/octo_assistant_ui_is_open\(\)/);
    expect(ui).toMatch(/view != OCTO_VIEW_INPUT && octo_audio_is_recording\(\)\) \{\s*octo_audio_cancel\(\);/);
  });

  it("TLS 入口保留旧音频开启限制，仅开放授权项目转写分帧", () => {
    for (const type of ["agent-input.audio.begin", "audio.chunk", "audio.end", "audio.cancel", "assistant.cancel"]) expect(deviceSocketAllowed(type)).toBe(true);
    for (const type of ["audio.begin", "assistant.status", "assistant.turn", "assistant.confirm"]) {
      expect(deviceSocketAllowed(type)).toBe(false);
    }
  });
});
