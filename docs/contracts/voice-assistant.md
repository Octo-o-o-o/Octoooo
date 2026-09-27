# 设备语音助手契约（octoooo-assistant/1）

本文件是设备语音输入与助手回复的规范性契约。它叠加在既有 WS 1.0/1.1 会话之上，不修改握手闭集、不新增 `hello`/`auth` 字段；从不发送 `assistant.*` 与 `conversation_id` 的旧设备行为不变。接入步骤与验收清单见 [新设备接入指南](../profiles/voice-assistant-onboarding.md)。

| 层 | 实现 | 自动化 |
|---|---|---|
| 网关音频与助手 | `src/gateway.ts`、`src/assistant.ts`、`src/assistant-intent.ts`、`src/stt.ts` | `tests/voice-assistant.test.ts`、`tests/audio.test.ts`、`tests/r6-audio-binding.test.ts`、`tests/assistant-intent.test.ts` |
| 设备协议适配器（C） | `firmware/shared/octo_assistant/` | `tests/firmware-assistant-client.test.ts`（C 自检 + 真实网关跨语言回放） |
| 参考客户端（TS） | `src/voice-reference-client.ts`、`scripts/voice-reference-client.ts` | `tests/voice-reference-client.test.ts` |

语音识别与业务执行分开建模：`audio.*` 只负责把音频变成文字；`assistant.turn` 接受文字（来自识别或文本入口）并产生回复；`assistant.confirm` 才可能产生副作用。三者通过 `conversation_id`、`turn_id`、`audio_id`、`confirmation_id` 关联。

## 1. 能力、服务与权限分开协商

认证成功后，设备发送 `assistant.status`（字段 allowlist：`type`、`request_id`、`audio`）：

```json
{"type":"assistant.status","request_id":"<uuid>","audio":{"codecs":["pcm-s16le"],"sample_rates":[16000],"channels":[1],"streaming":true,"max_duration_ms":15000}}
```

网关回复同名消息，三个维度互不混用：

```json
{"type":"assistant.status","request_id":"<uuid>","protocol":"octoooo-assistant/1",
 "service":{"stt":{"state":"configured","last_success_at":"…","last_failure_at":null,"last_failure_code":null},
            "assistant":{"state":"ready","max_reply_bytes":1500}},
 "permissions":{"voice_input":true,"assistant_query":true,"activity_actions":true,"task_sources":"not_granted"},
 "audio":{"compatible":true,"selected":{"codec":"pcm-s16le","sample_rate":16000,"channels":1,"max_duration_ms":15000},
          "codec":"pcm-s16le","sample_rate_range":[8000,48000],"channels":[1,2],"modes":["buffered","streaming"],
          "min_duration_ms":300,"max_duration_ms":30000,"max_chunk_bytes":24000,"max_total_bytes":1048576,
          "session_ttl_ms":120000,"idle_timeout_ms":15000}}
```

- **设备能力**：`audio` 声明设备可采集的格式；不兼容时 `compatible:false` 与 `reason`（`codec`、`sample_rate`、`channels`）。
- **服务可用**：`service.stt.state` 只表示已配置识别命令；是否真的可用看 `last_success_at` 与 `last_failure_code`，或运行诊断。
- **设备权限**：`voice_input` 对应 `reply:create`；`assistant_query` 对应 `activity:view`；`activity_actions` 对应 `activity:read`；`task_sources` 表示 owner 是否为该设备设置了含 `source_keys` 的显式 query grant。
- 旧网关对 `assistant.status` 回 `{"type":"error","error":"未知 WS 消息类型"}`：设备应视为不支持并隐藏或禁用入口，不得显示可用。
- 同一信息可通过 `GET /v1/assistant/status` 读取：设备 Bearer token + `x-octo-device-id`（需 `activity:view`）返回设备视角；owner token 返回识别命令的可执行文件名、占位符检查、超时与最近成败，不返回命令参数、模型路径或密钥。

TLS 设备入口（`OCTO_DEVICE_TLS_ENABLED`）与设备入口中继共用白名单：HTTP 已放开 `POST /v1/assistant/turns` 与 `POST /v1/assistant/confirmations`；WS 仅额外允许受控项目录音 `agent-input.audio.begin`、后续 `audio.chunk/end/cancel` 和 `assistant.cancel`；普通 `audio.begin`、`assistant.turn/status/confirm` 仍不开放，文本助手走上述 HTTP。

## 2. 音频上传

```json
{"type":"audio.begin","audio_id":"<uuid>","codec":"pcm-s16le","sample_rate":16000,"channels":1,"duration_ms":15000,"conversation_id":"<uuid>","turn_id":"<uuid>"}
{"type":"audio.chunk","audio_id":"<uuid>","seq":0,"data":"<base64>"}
{"type":"audio.end","audio_id":"<uuid>"}
{"type":"audio.cancel","audio_id":"<uuid>"}
```

- `conversation_id` 与 `turn_id` 必须同时出现，出现即为助手模式；助手模式禁止 `submit:true`、`activity_id`、`request_id`。不带这两个字段时保留原草稿/test-inbox 语义（见 [核心协议](README.md#语音输入audio)）。
- 草稿/提交音频需要 `reply:create`。助手模式（同时带 `conversation_id` 与 `turn_id`）只需 `activity:view` 或 `quota:view`，不因此获得回发。

| 限制 | 值 | 违反时 |
|---|---|---|
| 编码 | `pcm-s16le`，`sample_rate` 8000–48000，`channels` 1/2，推荐 16 kHz 单声道 | begin 走 `error` 帧 |
| `duration_ms` | 1–30000；缓冲上传填实际时长，流式上传填本轮上限 | begin 走 `error` 帧；实际超过声明 +500 ms 为 `too_long` |
| 分块 | `seq` 从 0 连续；`data` ≤ 32768 个 base64 字符（建议 ≤ 24000 字节）；整帧 ≤ 32 KB | `sequence_gap` / `invalid_chunk` |
| 累计 | ≤ 1 MiB | `too_large` |
| 最短 | 300 ms | `too_short`（不调用 STT） |
| 静音 | 峰值 < 300 且 RMS < 50 | `silent`（不调用 STT） |
| 会话 | 创建后 120 s 过期；两块间隔 ≤ 15 s；每台设备同时 1 个上传会话与 1 个识别中请求；全网关识别并发 2 | `session_missing` / `stt_busy` |

**录完分块上传**（Tab5）：设备先把整段 PCM 存在本地（Tab5 为 PSRAM），录音结束后连续发送 begin/chunk/end，begin 声明实际时长。**边录边传**（Passport）：按下即发 begin（声明上限），采集时每满一块立即发送，松开后发送剩余块与 end。两者对网关完全等价；识别都在 `audio.end` 之后开始，边录边传降低设备内存占用，不缩短识别等待。

背压：WS 基于 TCP，发送阻塞即背压。设备必须用有界缓冲；缓冲溢出、发送失败或超时时应停止采集、发送 `audio.cancel` 并提示重试，不能上传缺块的音频。网关按块校验 `seq`，有缺口立即以 `sequence_gap` 终止。

## 3. 识别终态

`audio.end` 通过组装校验后，网关先回 `{"type":"audio.accepted","audio_id","bytes"}`（助手模式附 `conversation_id`、`turn_id`），随后在授权仍有效时发出唯一终态 `audio.result`：

| `status` | 附加字段 | 含义 |
|---|---|---|
| `recognized` | `text`；助手模式附 `conversation_id`、`turn_id`，并紧跟 `assistant.reply` | 真实识别文本（展示原文，不改写） |
| `unconfigured` | — | 网关未配置 STT，音频丢弃 |
| `failed` | `error`（可展示），`code` | 见下表 |
| `cancelled` | `code`：`cancelled` / `superseded` / `not_found` | 设备取消，或同设备新 begin 取代了仍在识别的助手音频 |

`failed.code`：`session_missing`、`invalid_chunk`、`sequence_gap`、`too_large`、`no_audio`、`invalid_audio`、`too_short`、`too_long`、`silent`、`stt_busy`、`stt_timeout`、`stt_failed`、`stt_invalid_command`、`empty_transcript`、`transcript_too_long`、`reply_rejected`（草稿/提交模式写入冲突）。

识别命令输出为空，或只是 `--prompt` 提示词片段的回显、已知字幕署名与空白标记（whisper 在静音、噪声或远场听不清时的常见幻觉）时，按 `empty_transcript` 失败，不展示为转写、不进入助手。该判定是保守启发式：多段各自是提示词里至少 4 个字的片段，或整段输出恰好是提示词里的连续一截（至少 2 个字，含静音时只回显一个常用词），才按回显处理；整段只有括号声音标注（如 `(拍攝)`、`[BLANK_AUDIO]`）也按此处理。意图解析容忍“标为已读”的常见同音误写，动作仍须设备确认。

网关可另配 `OCTO_STT_FALLBACK_COMMAND`：主识别命令以 `stt_failed` / `stt_timeout` / `stt_invalid_command` 失败时，用兜底命令再识别同一段音频（同样做回显判定）；`empty_transcript` 与取消不兜底。兜底也失败时 `failed.code` 取兜底命令的失败码。设备协议不变，实际引擎只记在网关 `voice.audio` 日志。

设备适配层负责丢弃 codec 打开后的建立瞬态再上传：网关的静音判定按整段峰值计算，开头一次近满幅爆音会让真正的静音绕过 `silent`，交给识别后产生幻觉。AI Passport（ES8311）实测瞬态约 80ms，固件丢弃前 128ms。

撤销、换绑、scope 或对象授权变化、网关停止后，迟到的识别结果被丢弃，不向失效身份承诺终态。设备必须只接受 `audio_id` 与当前轮一致的消息。

## 4. 助手轮次

文本入口与识别后的自动轮次使用同一处理。WebSocket 仍用 `assistant.turn`；设备入口另提供等价 HTTP：

```
POST /v1/assistant/turns          {conversation_id, turn_id, text, channel?}
POST /v1/assistant/confirmations  {conversation_id, turn_id, confirmation_id, option, channel?}
```

鉴权同其余设备 HTTP：`Authorization: Bearer`、`x-octo-device-id`、`Octoooo-Protocol-Version`。turns 与 confirmations 均需设备身份；无凭据 401，turns 无 `activity:view` 且无 `quota:view` 为 403 `forbidden`，confirmations 仍要 `activity:view`，owner/source token 不能使用。`channel` 为可选枚举 `siri | shortcuts | watch-siri | device`，缺省 `device`，只进 `voice.*` 日志；非法值 400。turns 超出每设备每分钟 30 次时 HTTP 回 429 且 `error.code = rate_limited`。

```json
{"type":"assistant.turn","conversation_id":"<uuid>","turn_id":"<uuid>","text":"请你帮我查看当前正在进行中的任务有哪些。"}
```

```json
{"type":"assistant.reply","conversation_id":"…","turn_id":"…","status":"completed","intent":"tasks.in_progress",
 "text":"当前有 1 项任务正在进行：…","speech":"当前有 1 项任务进行中：Inbox scan。",
 "scope":{"task_sources":"granted","unread_activities":58,"reporting_sources":["Claude Code"]},
 "counts":{"in_progress":1,"in_progress_stale":1,"needs_attention":1,"history":1,"unread":58},
 "items":[{"ref":1,"kind":"task","title":"Inbox scan · Octoooo","status":"running","source":"claude-code","at":"…"}]}
```

- `status` ∈ `completed`、`needs_confirmation`、`failed`、`cancelled`；`failed` 附 `error.code`：`forbidden`、`turn_conflict`、`rate_limited`、`no_context`、`ambiguous_target`、`not_found`、`unsupported_target`。
- `text` 是已格式化的中文回复，≤ 1500 UTF-8 字节，设备按自身屏幕分页展示，不在设备侧拼业务文案；`items` 供更大屏幕做结构化展示。
- `speech` 是可选口语化一句，≤ 300 UTF-8 字节：列表类最多念 3 项，余数用“还有 N 项”收尾；详情类念标题与一句状态；确认类念问题本身。旧设备可忽略未知字段。
- 回复只来自网关实时查询，不含预设列表。

### 查询口径

| 意图 | 数据 | 说明 |
|---|---|---|
| `tasks.in_progress` | 来源任务观测 `status=running` 且 `availability=healthy` | 最后一次为 running 但观测过期的单列为“无法确认”，不计入进行中 |
| `tasks.needs_attention` | `status=needs_attention` 且 `availability=healthy` | 需要在电脑上的对应会话处理；设备端只读。新鲜期 30 分钟（进行中 5 分钟；空闲/未知/已完成/失败不因年龄标过期，2026-09-21），过期同样单列“无法确认” |
| `tasks.history` | `completed`、`failed`、`idle`，按观测时间倒序 | 任何状态只保留近 3 天 |
| `tasks.overview` | 以上计数 | — |
| `usage.overview` | 设备 `quota:view` 且用量 key 授权内的 `used_percent` 与 `token_count` | 只读；百分比说已用%；token 窗说 24 小时/7 天数量；`value=null` 说未知；`stale` 标明旧采样；弱认证账号不念原文。话语中的 Codex/Claude/Cursor/OpenAI/Devin/Grok/DeepSeek/OpenCode/Qwen 只过滤，不放宽授权。空 grant 与无观测说同一句「暂无用量采样」 |
| `activities.unread` | 设备对象授权内 `status=unread` 的 Activity | 事项不是任务，回复中明确区分 |

范围：只含该设备当前对象授权可见的数据；任务标题保留来源上报的任务名与会话名，hook 通用标题不会覆盖已有的具体名称。查询本身不改变读态或投递状态。回复区分三种情况，不能互相替代：

| 情况 | 回复 | `scope` / `counts` |
|---|---|---|
| 未授权来源任务 | 说明未授权，附未读事项数 | `task_sources:"not_granted"`，`counts` 只有 `unread` |
| 已授权，但授权来源从未上报 | 说明现在无法确认，提示检查电脑上的任务观测 | `reporting_sources:[]`，`counts` 只有 `unread`（未知不给 0） |
| 已授权且有上报 | 按上表分类；没有进行中任务时如实回答没有 | `reporting_sources` 为已上报来源名，`counts` 含各分类 |

来源授权：owner 在 query grant 的 `source_keys` 中写入**来源身份 key**（`sha256(JSON.stringify([source_id, instance_id, host_id, ""]))`，覆盖该来源之后出现的全部任务）或单个任务 key（最后一项为任务 `native_id`，只覆盖该任务）。Claude Code 每个会话都是新任务，设备查询“进行中的任务”应授权来源身份 key。`octo sources list` 输出各来源的 `identity_key`，`octo devices query-grant` 先预览再 `--apply`。

意图解析是确定性的有限匹配（`src/assistant-intent.ts`），转写与文本均按不可信输入处理，不读取其中的授权声明。无法识别的请求返回帮助说明，不猜测执行。

网关配置 `OCTO_ASSISTANT_LLM_API_KEY` 后，先用意图模型（`src/assistant-llm.ts`，OpenAI 兼容，默认 DeepSeek `deepseek-flash`，关闭思考、JSON 输出、温度 0）把转写归到上表意图并提取序数：输出只接受固定意图与 1–99/-1 序数，其余视为不合规；模型超时（默认 2500 ms，`OCTO_ASSISTANT_LLM_TIMEOUT_MS`）、报错、不合规或给出 `unknown` 时回落规则。模型不带工具、不执行动作，确认与执行前授权复核不变；每台设备每分钟最多 20 次模型请求。启用后转写文本会发送到所配置的模型服务。`assistant.status.service.assistant.intent` 为 `llm` 或 `rules`；`voice.turn` 日志记录 `intent_source`（`llm`/`rules`/`rules_fallback`）、`llm_reason`、`llm_ms` 与 `channel`，不记原话、`speech` 或凭据。HTTP 文本入口在写响应前做与 WS 相同的“设备仍有效”判定。

## 5. 确认与执行（HITL）

只有会修改事项的意图需要确认：`activity.mark_read`（“把第一条标为已读”）与 `activity.dismiss`（“关闭第二条事项”）。它们引用本会话上一次列表中的序号。

```json
{"type":"assistant.reply","status":"needs_confirmation","intent":"activity.mark_read","text":"要把这条事项标为已读吗？…",
 "confirmation":{"id":"<uuid>","action":"activity.read","target":{"kind":"activity","id":"<uuid>","title":"…"},
   "prompt":"要把这条事项标为已读吗？","options":[{"id":"confirm","label":"确认标为已读"},{"id":"cancel","label":"取消"}],
   "expires_at":"…"}}
{"type":"assistant.confirm","conversation_id":"…","turn_id":"…","confirmation_id":"<uuid>","option":"confirm"}
{"type":"assistant.action_result","conversation_id":"…","turn_id":"…","confirmation_id":"<uuid>","status":"executed","text":"已标为已读：「…」","speech":"已标为已读：「…」"}
```

- `action_result.status`：`executed`、`already_done`（服务端状态已不是未读，未重复修改）、`cancelled`、`expired`（`code`：`expired` 60 s 超时、`superseded` 已开始新一轮、`confirmation_missing`）、`failed`（`code`：`authorization_changed`、`forbidden`、`not_found`、`turn_mismatch`）。
- 执行前网关重新校验：设备未撤销、token 与授权指纹与创建确认时一致、仍有 `activity:read`、对象仍在授权内。执行成功时向所有有权设备广播 `activity.updated`。结果文本来自服务端状态，客户端点击不等于成功。
- 同一 `confirmation_id` 只执行一次；重复确认返回首次结果并带 `duplicate:true`。
- 口头说“确认”不会执行，只提示在设备上选择；设备 UI 应默认停在“取消”。
- 来源任务（Codex、Claude Code）只观测，不能由设备确认或执行。

## 6. 会话、幂等与迟到

- 会话键为 `(device_id, conversation_id)`，不同设备使用相同 `conversation_id` 互不可见。10 分钟无活动过期；每台设备最多 4 个会话、每会话记录 32 轮；token 或授权指纹变化后旧上下文与确认一并作废。
- `turn_id` 幂等：同文本重放返回原回复并带 `replayed:true`，不同文本返回 `failed/turn_conflict`。录音重试必须生成新的 `turn_id` 与 `audio_id`。
- 新一轮开始会作废同会话中未完成的确认；每台设备每分钟最多 30 轮。HTTP turns 超出时回 429 `rate_limited`，WS 仍回 `assistant.reply` `failed/rate_limited`。
- `assistant.cancel {conversation_id, turn_id?}`：中止该轮仍在上传或识别的音频（发出 `audio.result cancelled`），取消未完成确认，并回 `assistant.reply status:"cancelled"`。
- 设备侧必须按 `audio_id`、`turn_id`、`confirmation_id` 过滤；退出界面、取消、重录或断线后清除标识，之后到达的旧消息一律丢弃。`firmware/shared/octo_assistant` 的 `oac_handle_message` 实现了该规则。
- 网关 `error` 帧没有关联标识；设备只在有等待中的请求时把它归到当前轮。

## 7. 隐私与日志

- 音频只驻留网关内存；临时 WAV 位于 `$TMPDIR/octo-stt-*`（0600），识别结束即删除；不写数据库、不写仓库。
- 网关日志只记录 `voice.audio`、`voice.turn`、`voice.confirm`、`voice.action` 的阶段、标识、字节数、耗时、错误码与 `channel`，不记录音频、转写、回复文本、`speech` 或凭据。
- 设备正式固件同样不记录转写与回复；Passport 仅在显式 `OCTO_PASSPORT_SELFTEST` 诊断构建中打印文字以便验收。

## 8. 兼容与变更记录

- 新增可选字段与消息均为增量：`audio.begin.conversation_id/turn_id`、`audio.cancel`、`audio.result.code`、`audio.accepted` 的助手模式标识、`assistant.*`、`GET /v1/assistant/status`、`POST /v1/assistant/turns`、`POST /v1/assistant/confirmations`、`assistant.reply.speech`、`assistant.action_result.speech`。
- 2026-09-16：新增只读 `usage.overview`；HTTP turns 允许 `activity:view` 或 `quota:view`，确认仍要 `activity:view`；用量查询不改变采样。
- 2026-09-16：设备入口放开文本助手两条 POST（`audio.*` 仍排除）；`speech` 为可选口语字段；turns 限流 30 次/分钟；意图模型默认超时 2500 ms；`voice.*` 日志增加 `channel`。
- 2026-09-14：`assistant.reply.scope.reporting_sources` 为新增可选字段；`source_keys` 按来源身份 key 匹配（此前实现只匹配单任务 key，新会话永远不在授权内），已有单任务 key 授权行为不变，用量 key 仍精确匹配。
- 行为收紧：所有模式下短于 300 ms 或静音的音频不再调用 STT，而是 `failed` 并带 `code`；此前会把静音交给识别命令产生幻觉文本。旧固件按普通失败展示 `error`。
- 同设备新 `audio.begin` 会中止仍在识别的旧音频；助手模式旧音频收到 `cancelled/superseded`，草稿模式保持静默丢弃。
