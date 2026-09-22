# 语音助手：新设备接入指南与验收清单

规范以 [设备语音助手契约](../contracts/voice-assistant.md) 为准；本页说明设备如何落地，以及每一层验收证明什么。

## 1. 分工

Siri / 快捷指令 / Watch Siri 是文本助手的新接入端，不另做 STT/TTS：App Intents 扩展复用已配对设备身份，经 `POST /v1/assistant/turns` 与 `POST /v1/assistant/confirmations` 走同一会话与 HITL。验收分层与诊断方式沿用本页；口语朗读用回复里的 `speech`，屏幕仍用 `text`。

| 网关负责 | 设备负责 |
|---|---|
| 设备认证、scope、对象授权与呈现策略 | 采集音频、控制缓冲与发送节奏 |
| STT 调用、过短/静音/超长判定、临时文件清理 | 按键或触屏交互、音量反馈、背景音乐与麦克风互斥 |
| 意图解析、真实数据查询、回复文本 | 展示阶段、分页或滚动显示回复 |
| 确认生成、执行前复核、幂等与过期 | 默认停在“取消”，用户明确选择后发送确认 |
| 会话隔离、迟到结果丢弃 | 按标识过滤迟到消息，退出/取消/重录时清除标识 |

设备不实现任务、事项或授权逻辑，也不拼装业务文案。

## 2. 接入步骤

1. **配对与认证**：沿用现有 `pair.request`/`auth`。助手查询音频（`audio.begin` 带 `conversation_id` 与 `turn_id`）需要 `activity:view` 或 `quota:view`，事项读态确认再加 `activity:read`，用量查询再加 `quota:view`。**不要**为助手语音补 `reply:create`。`reply:create` 只用于旧草稿/回发音频，弱屏日用不得授予。`permissions.voice_input` 按 `reply:create` 计算，不是助手语音总开关。
2. **协商**：每次 `auth.ok` 后发 `assistant.status` 并声明音频能力。按 `service`、`permissions`、`audio` 三个维度决定入口：不支持、未配置或无权限时明确显示原因，不显示可用入口。
3. **选择采集方式**：
   - 有 PSRAM 或足够 RAM：可录完分块上传（参考 Tab5，15 s × 32 KB/s = 480 KB）。
   - 小内存：边录边传，使用有界缓冲（参考 Passport，8 KB 静态 StreamBuffer，约 250 ms）；缓冲溢出即取消本轮。
   - 无 PSRAM 设备的静态缓冲直接挤占 Wi-Fi/TCP 发送所需的堆。Passport 首轮真机诊断中 16 KB 缓冲 + 4 KB 帧使空闲堆降到约 1 KB，TCP 写入失败并断线；接入前先测“语音进行中”的最低空闲堆与最大连续块，而不是只看待机值。
4. **分块大小**：整帧必须同时低于网关 32 KB 与设备 WS 客户端发送缓冲。ESP-IDF `esp_websocket_client` 默认 4096 字节缓冲时，Tab5 用 2880 字节 PCM（帧约 3.95 KB）；Passport 为减小单次写入占用用 1600 字节 PCM（帧约 2.2 KB）。两者都不产生分片帧。
5. **展示阶段**：已发送 → 已收到（`audio.accepted`）→ 已识别（`audio.result recognized`，显示原文）→ 正在处理 → 需要确认 / 已完成 / 失败。等待阶段不画虚构进度，超过 45 s 本地超时并取消。
6. **确认**：`needs_confirmation` 时展示网关给出的目标与选项，默认选中“取消”；只有用户明确选择确认才发 `assistant.confirm`，并以 `assistant.action_result` 为最终结果。
7. **取消与退出**：发送 `audio.cancel`（有音频）与 `assistant.cancel`（有未完成轮次），然后清除 `turn_id`、`audio_id`、`confirmation_id`；新会话再生成 `conversation_id`。
8. **断线与授权变化**：当前轮以“连接中断”失败，协商状态失效；重新认证后重新协商。网关正常重启会走 WebSocket CLOSE 握手：ESP-IDF `esp_websocket_client` 1.8 默认此时任务退出、永不重连，必须设 `.enable_close_reconnect = true`，并把 `WEBSOCKET_EVENT_CLOSED` 与 `DISCONNECTED` 同样处理（该路径只发 CLOSED）。验收时重启一次网关，确认设备自动回来。

## 3. C 设备适配接口

`firmware/shared/octo_assistant/octo_assistant_client.{h,c}` 不依赖 ESP-IDF、UI 或网络栈，只依赖 cJSON；`octo_assistant_types.h` 不依赖 cJSON，供 UI 使用。非线程安全，调用方用自己的互斥量保护。

| 函数 | 用途 |
|---|---|
| `oac_init`、`oac_new_conversation`、`oac_end_conversation` | 状态与会话生命周期 |
| `oac_begin_voice_turn`、`oac_begin_text_turn`、`oac_abandon_turn` | 开始/放弃一轮，放弃后迟到消息全部丢弃 |
| `oac_build_status` | 能力协商请求 |
| `oac_build_audio_begin` / `_chunk` / `_end` / `_cancel` | 上行音频帧，直接写入调用方缓冲，不经 cJSON 分配；`oac_chunk_frame_capacity` 给出所需缓冲 |
| `oac_build_turn`、`oac_build_confirm`、`oac_build_cancel` | 文本轮次、确认与取消 |
| `oac_handle_message` | 解析下行消息为有界事件；不属于当前轮的消息返回 false 并计入 `stale_dropped` |
| `oac_handle_error`、`oac_handle_disconnect` | 无标识 error 帧与断线归类 |
| `oac_uuid4`、`oac_base64_encode` | 平台提供 16 字节随机数即可生成 v4 UUID |

事件 `oac_event_t` 含 `kind`（`STATUS`、`ACCEPTED`、`RECOGNIZED`、`REPLY`、`CONFIRM`、`ACTION_RESULT`、`UNCONFIGURED`、`FAILED`、`CANCELLED`）、`phase`、`code`、≤ 1600 字节 `text` 与两个选项标签。事件较大，嵌入式设备应使用静态缓冲而不是任务栈。

## 4. 参考实现

| 设备 | 采集 | 关键文件 |
|---|---|---|
| AI Passport（ESP32-C3，无 PSRAM，240×320，三键） | 边录边传；长按确定开始、松开发送、长按上取消返回 | `main/octo_sound.c`（采集与有界缓冲）、`main/octo_network.c`（发送循环与事件）、`main/octo_voice.h`（UI/网络边界）、`main/octo_ui.c`（阶段、分页、确认） |
| M5Stack Tab5（ESP32-P4，PSRAM，1280×720 触屏） | 录完分块上传；一级页面“语音助手”入口，另保留事项回复页的草稿录音 | `main/octo_audio.c`（ES7210 录音）、`main/octo_network.c`（上传与事件）、`main/octo_assistant_ui.c`（全屏视图） |

TS 参考客户端可对任意网关验证协议（设备 token 只从环境变量读取）：

```sh
OCTO_VOICE_DEVICE_TOKEN=<token> pnpm exec tsx scripts/voice-reference-client.ts \
  --url http://127.0.0.1:8788 --device-id <device-id> --status --wav question.wav --realtime --chunk-bytes 2880
```

## 5. 状态转换

| 当前 | 事件 | 下一状态 |
|---|---|---|
| 待命 / 已完成 / 失败 | 用户开始 | 采集中（发 begin） |
| 采集中 | 用户结束 | 已发送（发 end） |
| 采集中 | 过短、缓冲溢出、发送失败、用户取消 | 失败或待命（发 cancel） |
| 已发送 | `audio.accepted` | 识别中 |
| 已发送 / 识别中 | `audio.result failed/unconfigured/cancelled` | 失败 / 待命 |
| 识别中 | `audio.result recognized` | 处理中（显示转写） |
| 处理中 | `assistant.reply completed` | 已完成 |
| 处理中 | `assistant.reply needs_confirmation` | 需要确认 |
| 需要确认 | 用户选择 | 提交中（发 confirm） |
| 提交中 | `assistant.action_result` | 已完成 / 失败 |
| 任意等待 | 断线、45 s 超时、退出 | 失败或离开（发 cancel，清标识） |

## 6. 配置与诊断

网关 `.env`（本机忽略文件，0600）配置识别命令，命令必须含 `{wav}`；服务商密钥只放在网关环境，不进固件：

```dotenv
OCTO_STT_COMMAND=/opt/homebrew/bin/whisper-cli -m /path/to/ggml-base.bin -l zh -nt -np --prompt 以下是普通话的句子，使用简体中文。常用词：已读、任务、事项、进行中、关闭、未读、标为、详细。 -f {wav}
OCTO_STT_TIMEOUT_MS=30000
```

提示词里的常用词能明显改善 base 模型把“已读”写成“语读/唯一读”这类问题。只放单个词并打乱顺序：网关把“整段输出恰好是提示词里的一截”判为回显，若写入完整指令或自然顺序（如“未读事项”），用户真说这句时会被当成没听清。

云端识别与意图模型（均可选，密钥只在网关环境）：推荐 `OCTO_STT_COMMAND=node <repo>/scripts/stt-cloud.mjs --provider volcengine --hotwords 未读,已读,标为已读,进行中,任务,事项 {wav}`，走豆包流式语音识别模型 2.0 的流式输入模式（`bigmodel_nostream`，发完整段录音后返回整句）。需在豆包语音新版控制台开通“流式语音识别模型 2.0”并创建 API Key，写入 `VOLCENGINE_SPEECH_API_KEY`；资源 ID 默认小时版 `volc.seedasr.sauc.duration`，并发版用 `VOLCENGINE_SPEECH_RESOURCE_ID` 覆盖。也可选 `volcengine-flash`（录音文件识别极速版，模型 1.0）、`siliconflow`（SenseVoiceSmall）或 `dashscope`（qwen3-asr-flash）。`OCTO_STT_FALLBACK_COMMAND` 可设为上面的本机 whisper 命令：主命令失败或超时才改用它，主引擎判定无人声时不兜底；`voice.audio` 日志的 `stt_engine` / `stt_primary_code` 标明实际引擎与主命令失败码。`OCTO_ASSISTANT_LLM_API_KEY` 启用 DeepSeek 意图理解。密钥在本机终端运行 `scripts/set-env-secret.sh <env 文件> <变量名>` 隐藏输入，不经聊天、命令参数或 shell 历史；改完重启网关。

```sh
DOTENV_CONFIG_PATH=.env pnpm exec tsx src/cli.ts voice doctor --wav sample.wav   # 本机识别命令实测，不打印参数
DOTENV_CONFIG_PATH=.env pnpm exec tsx src/cli.ts voice status                     # 运行中网关的配置与最近成败
```

“进行中的任务”只来自来源任务观测。网关默认扫描本机近 3 天会话元数据（Claude Code / Codex / Cursor / Grok / Kimi / GLM；不读 prompt、工具参数或 transcript）。hook 仍用于更及时的进行中/等待处理状态。安装 hook 属于全局配置，由 owner 决定；先 `pnpm build`，避免每次 hook 启动 tsx 的延迟：

```json
{"hooks":{
  "UserPromptSubmit":[{"hooks":[{"type":"command","async":true,"timeout":5,"command":"cd /path/to/Octoooo && DOTENV_CONFIG_PATH=.env OCTO_OBSERVE_HOST=<固定主机名> /path/to/node dist/cli.js observe claude-hook"}]}],
  "PermissionRequest":[{"hooks":[{"type":"command","async":true,"timeout":5,"command":"…同上…"}]}],
  "Stop":[{"hooks":[{"type":"command","async":true,"timeout":5,"command":"…同上…"}]}],
  "StopFailure":[{"hooks":[{"type":"command","async":true,"timeout":5,"command":"…同上…"}]}],
  "SessionEnd":[{"hooks":[{"type":"command","async":true,"timeout":5,"command":"…同上…"}]}]
}}
```

`async:true` 让 hook 在后台运行：同步 hook 会让 PermissionRequest 的权限框等到 hook 返回，网关不可达时一直卡到超时。追加到已有 hooks 数组，不要替换其他工具的条目；只对新开的 Claude Code 会话生效。按以上事件配置时，超过 5 分钟没有新事件的进行中会话会显示为“无法确认”，批准权限后到本轮结束前仍显示“等你处理”；需要更及时可再加 `PostToolUse`，代价是每次工具调用多一次进程启动并新增一条观测记录（当前没有自动清理）。`OCTO_OBSERVE_HOST` 与 `--instance` 决定来源身份，改动后需重新授权；在命令里固定主机名，避免 `hostname` 随网络变化导致授权 key 对不上。

Codex 与 Cursor 用同一套观测（`octo observe codex-hook` / `cursor-hook`，来源 id `codex` / `cursor`）。两者的 hook 没有异步选项，命令改走 `scripts/observe-hook.sh <adapter>`：读完 stdin 后在后台上报并立即返回。

- Codex：追加到 `~/.codex/hooks.json` 的 `UserPromptSubmit`、`PermissionRequest`、`Stop`、`SessionEnd`；新条目要在 Codex 中用 `/hooks` 确认信任后才会执行。
- Cursor：追加到 `~/.cursor/hooks.json` 的 `beforeSubmitPrompt`、`stop`（`stop.status=error` 记失败）。
- 各工具 stdin 字段名以真实触发为准：设 `OCTO_OBSERVE_DIAG=<文件>` 后，不支持或缺会话标识的输入只记录事件名和顶层字段名，不记录值。

随后 owner 查到来源身份 key 并为设备授权。grant 是完整替换：legacy 设备替换后只看到列出的事项来源与事项，仍要可见的事项需同时用 `--source-id`/`--activity-id` 列出；预览会显示当前授权：

```sh
DOTENV_CONFIG_PATH=.env pnpm exec tsx src/cli.ts sources list                                              # 来源身份、健康、各状态任务数、identity_key
DOTENV_CONFIG_PATH=.env pnpm exec tsx src/cli.ts devices query-grant <device-id> --source-key <identity_key>          # 只预览
DOTENV_CONFIG_PATH=.env pnpm exec tsx src/cli.ts devices query-grant <device-id> --source-key <identity_key> --apply  # 替换授权，设备重连后生效
```

显式授权同时过滤用量：legacy 设备有 `quota:view` 即可看全部用量，替换后只显示 grant 中的用量 key。要继续显示用量，需把每个窗口的 `sha256(JSON.stringify([provider, account, window, metric]))` 一并写入 `--source-key`（订阅窗 metric 为 `used_percent`，本机 token 窗为 `token_count`）；之后新增的账号或窗口要再授权。智慧屏不要复制另一台设备的历史 grant，用 `--preset weak-display` 或 `octo devices query-grant <id> --live --apply` 一次写入当前来源身份 key 与用量 key，用量、任务和语音查询共用。

| 现象 / code | 阶段 | 排查 |
|---|---|---|
| `assistant.status` 回“未知 WS 消息类型” | 协商 | 网关版本过旧 |
| 设备约每 12 秒重连一次，网关侧连接在 10 秒时被关闭 | 认证 | 设备未发 `auth`：常见是 NVS 里没有 token，发 `pair.request` 被 409“设备已配对”拒绝后停在原地；确认设备身份后撤销旧凭据，让设备重新配对并由 owner 批准，再重设 query grant |
| `service.stt.state=unconfigured` / `unconfigured` | 服务 | 配置 `OCTO_STT_COMMAND` 后重启网关 |
| `silent` | 采集 | 麦克风无输入、增益或距离；设备日志看电平 |
| `empty_transcript` | 识别 | 听不清或只有噪声时 whisper 回显提示词/输出括号标注，被网关拦截；先确认说话距离和音量，再检查是否丢弃了开麦瞬态（见契约“设备适配层负责丢弃 codec 打开后的建立瞬态”） |
| `too_short` | 采集 | 按住时间不足或采集启动延迟 |
| `sequence_gap`、`session_missing` | 上传 | 丢块、超过 15 s 未发块或会话过期 |
| `stt_timeout`、`stt_failed`、`empty_transcript` | 识别 | `voice doctor --wav` 复现；网关日志 `voice.audio` 的 `stt_ms` |
| 回复“没有获授权查看来源任务” | 授权 | `octo sources list` 取 `identity_key`，`octo devices query-grant … --apply` |
| 回复“授权的来源还没有上报过任务状态” | 来源 | hook 未安装或未触发、`OCTO_SOURCE_TOKEN` 不对、来源身份与授权 key 不一致；`octo sources list` 核对 |
| 回复“此设备没有查看用量的权限” | 授权 | 设备缺 `quota:view` |
| 回复“授权范围内暂无用量采样” | 用量 | 尚无观测，或 explicit grant 未写入用量 key；空 grant 与无观测说同一句 |
| `action_result failed authorization_changed` | 执行 | 设备授权或 token 在确认期间变化，需重新发起 |

## 7. 验收清单

每一层证明的内容不同，不能互相替代：

- [ ] **协议**：`pnpm exec vitest run tests/voice-assistant.test.ts tests/audio.test.ts tests/r6-audio-binding.test.ts tests/assistant-intent.test.ts tests/assistant-http.test.ts tests/assistant-identity.test.ts tests/firmware-assistant-client.test.ts tests/voice-reference-client.test.ts tests/firmware-voice-assistant.test.ts`。测试替身 STT 只用于自动化。
- [ ] **服务**：目标网关 `voice doctor --wav` 成功；参考客户端用真实语音 WAV 得到正确转写与回复，并与服务端数据对照。
- [ ] **界面**：设备主机渲染覆盖各阶段、长回复分页或滚动、确认、失败与不可用状态，文字不越界。
- [ ] **硬件**：真机麦克风非静音采集、上传完成、识别正确；开麦建立瞬态已丢弃（诊断时抓取一次上传 PCM，开头 100ms 不应接近满幅，分析后删除）；取消、重录、断线与迟到结果；确认与取消的服务端结果；堆/缓冲峰值、连续多轮后资源释放，无 watchdog 或复位；音乐与休眠回归。
- [ ] **真人体验**：本人说出验收问题并确认手感、听感与可读性。

参考客户端或其他设备通过，只证明协议兼容，不代表新硬件的采集、按键或屏幕已经支持。
