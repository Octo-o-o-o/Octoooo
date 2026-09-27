# Siri / 快捷指令接入方案（2026-09-16）

> 2026-09-27 状态核对：下文“未实施”是 09-16 编写时的状态；P0/P1 已由 `d97c26d` 实施，后续用量入口也在主线。实机边界见 [Siri 执行记录](../review/2026-09-16-siri-execution.md)，本轮门禁见 [主线核对](../review/2026-09-27-main-reconciliation.md)。

> 状态：方案定稿（owner 2026-09-16 确认 D‑1 至 D‑6），未实施、未 commit。源码状态以 [docs/README.md](../README.md) 指向的现行核对为准；本文不把方案当成已实现功能。实施交接见 [IMPL-PROMPT](2026-09-16-siri-shortcuts-plan-IMPL-PROMPT.md)。

## 0. 结论

1. **Siri 接入不是独立系统，而是现有 iOS App（`surfaces/mobile/apple`）的一层 App Intents 扩展。** 它复用 App 已有的设备身份（配对凭据、scope、对象授权）、HTTPS 入口和 HITL 确认语义；Siri 只负责听写与朗读，不引入第二套 STT/TTS，也不在快捷指令里保存明文 token。
2. **网关侧只做增量：给助手加一个 HTTP 文本入口并放进设备入口白名单**，`audio.*` 仍不出局域网。这样局域网、蜂窝网络、异地 Wi‑Fi、HomePod 转发都走同一个 HTTPS 地址，行为一致。
3. **HomePod 走 Apple 的“个人请求”把 App Shortcuts 转发到已配对 iPhone 执行**，不需要网关额外做任何 HomePod 适配；需要满足的是 Apple 侧前提（同一 iCloud 账号、iPhone 与 HomePod 同一 Wi‑Fi、开启个人请求与语音识别）。
4. 一起覆盖：Apple Watch 抬腕 Siri、AirPods/CarPlay 免提、锁屏与后台执行、快捷指令自动化（定时/到家播报）、Spotlight 与 Siri 建议、iOS 18 控制中心/Action 按钮入口。Android/Gemini 与 Mac 单列为后续。

## 1. 目标、范围与验收

**目标**：用自然语言对 Siri 说话，得到 Anyvia 助手的语音回答，并能在口头确认后执行已读/忽略。

| 场景 | 必须 | 说明 |
|---|---|---|
| S1 iPhone Siri，手机在家庭局域网 | 是 | 与 S2 走同一 HTTPS 地址 |
| S2 iPhone Siri，蜂窝/异地 Wi‑Fi | 是 | 经 owner 控制的 HTTPS 入口（现为 Tailscale Funnel → 设备入口中继） |
| S3 HomePod Siri（局域网） | 是 | 个人请求转发到 iPhone，纯语音无屏 |
| S4 Apple Watch Siri | 是（只读） | Watch 目标已存在且为只读 store，只提供查询 |
| S5 AirPods / CarPlay 唤起 Siri | 是 | 本质是 S1/S2，只需保证纯语音可完成整个流程 |
| S6 手机锁屏时唤起 | 是 | 查询可锁屏执行；副作用操作默认要求解锁（可在 App 内放宽） |
| S7 快捷指令自动化：定时/到家/专注模式播报 | 是 | 依赖 Intent 返回可链式使用的文本 |
| S8 快捷指令 App 内组合：听写 → 问 Anyvia → 朗读 | 是 | 不依赖 Siri 短语，覆盖 Siri 识别 App 名失败的情况 |
| S9 Spotlight / Siri 建议 / 锁屏 “添加到 Siri” | 是 | App Shortcuts 自带 |
| S10 iOS 18 控制中心按钮 / Action 按钮 | 可选 | 控件不能朗读，落地为“打开 App 助手页”或触发播报通知 |
| S11 Mac 上运行 iPhone App 的 Siri | 后续 | 先不验收 |
| S12 Android / Gemini | 后续 | 另立方案 |

**验收（每条都需真实证据，不以模拟器代替 S1–S4）**：

- A1 S1/S2/S3/S4 各完成一次“进行中任务”查询，Siri 朗读的内容与 Web 事项页一致；记录网关 `voice.turn` 日志（含 `channel`）与手机侧录屏/录音。
- A2 S3 完成一次“把第 1 条标为已读 → 是”的口头确认，Web 端事项状态随即变化；网关 `voice.confirm`/`voice.action` 日志可归属到 iPhone 设备身份。
- A3 从 Siri 触发到开始朗读，S1/S2 P50 ≤ 4 s、P95 ≤ 8 s（含 LLM 意图理解）；超出预算时网关按规则意图回复而不是超时。
- A4 撤销 iPhone 设备后，Siri 回答“尚未配对或授权已撤销”，不泄露任何事项内容；重新配对后无需重装即可恢复。
- A5 锁屏状态下：查询可直接完成；已读/忽略在默认设置下提示解锁，开启放宽后可锁屏完成。
- A6 全部现有门禁绿：eslint、`tsc --noEmit`、vitest、契约校验（`scripts/verify-r6.py`）、Apple 模拟器门禁；新增测试覆盖 HTTP 助手端点、白名单、`speech` 字段、幂等与限流。
- A7 混淆测试：同一部 iPhone 同时安装 Anyvia 与 SayDo，分别用“阿尼娅”“手边”“说到”各念 10 次固定短语，记录 Siri 派发到的 App；“阿尼娅”派发正确率须 100%，“手边”低于 90% 则移出 Siri 别名。（2026-09-16 晚：产品中文名由“隧道”改为“手边”。）

## 2. 与 iOS App 的关系

采用 **App Intents Extension + 共享 Keychain**，而不是纯快捷指令或独立 App：

| 选项 | 结论 | 理由 |
|---|---|---|
| 纯快捷指令（“获取 URL 内容”直连网关） | 只作为高级用法说明，不作为产品路径 | token 明文存于快捷指令且随 iCloud 同步；无 HITL；无法用设备身份撤销；HomePod 转发下也无法做确认对话 |
| 独立 Siri App | 否 | 需要再配对一个设备身份，两套凭据、两套撤销；违背“已有设备优先” |
| 现有 App 主目标内实现 Intent | 备选 | 简单，但 Siri 调用会拉起 App 进程并触发现有 `scenePhase` 的 WS 停止/恢复逻辑；启动慢 |
| **App Intents Extension（推荐）** | 采用 | 独立轻进程，Siri/HomePod 调用无需拉起 App；与 App 共用 `OctoCore` 和 Keychain 访问组；Apple 推荐的后台执行形态 |

复用 App 的能力：

- **设备身份与授权**：`CredentialVault` 中的 endpoint/device_id/token 就是 Siri 用的身份；网关看到的是同一台 iPhone，scope（`activity:view`、`activity:read`）与对象授权自然生效，撤销一处即全部失效。
- **配对与设置 UI**：配对、显示 “添加到 Siri” 提示、锁屏放宽开关、HomePod 提示都在 App 里做；Extension 不做任何配置界面。
- **Watch**：Watch 目标有独立配对与只读 store，Siri 查询 Intent 同样以 Watch 身份执行，不经 iPhone 转发。

需要改动 App 的两处基础设施（见 §5.2）：Keychain 项加入访问组，并把可访问性从 `WhenUnlockedThisDeviceOnly` 放宽到 `AfterFirstUnlockThisDeviceOnly`，否则 HomePod 转发到锁屏中的 iPhone 时读不到凭据。

## 3. 网络路径

### 3.1 统一 HTTPS 地址（阶段一）

现状：原生 App 只接受 `https` 地址；iPhone 已经通过 owner 的 HTTPS 入口（Tailscale Funnel）→ 本机设备入口中继（`src/device-relay.ts`）→ 网关完成配对与日用。方案沿用这条路：

```
Siri/HomePod → iPhone App Intents Extension → https://<owner 入口>/v1/assistant/... → 中继（白名单）→ 网关 8788
```

- 局域网与异地使用同一 URL，行为、日志、撤销一致；局域网内会经 Funnel 绕一圈，实测延迟通常在几百毫秒量级，在 A3 预算内。
- 不启用网关自带 `OCTO_DEVICE_TLS_ENABLED`（会切断 Tab5/Passport 的局域网 HTTP，r7 已裁定）。

### 3.2 私网优先（阶段二，可选）

若局域网延迟或 Funnel 可用性成为问题，再加第二地址：`tailscale serve` 提供的 tailnet 私有 HTTPS，Extension 先试私网（1.5 s 超时）再回落 Funnel。前提是 iPhone 装 Tailscale 并开 On‑Demand VPN；这会把“同一地址”变成“两地址择优”，需要 owner 决定（D‑4）。

### 3.3 HomePod 的网络前提

HomePod 不直接访问网关。Apple 个人请求要求 HomePod 的主用户 iPhone 与 HomePod 在同一 Wi‑Fi 且已开启“个人请求”和“识别我的声音”（多人家庭）。因此 S3 在网络上等价于 S1，只是执行者从人变成 HomePod 转发。以上前提以验收时的 Apple 支持文档与实测为准。

## 4. 网关增量（协议 octoooo-assistant/1 的增量修订）

### 4.1 HTTP 文本入口

新增两条设备鉴权路由，语义与 WS 消息一一对应，字段不变：

```
POST /v1/assistant/turns          {conversation_id, turn_id, text, channel?}
  → 200 assistant.reply（同 WS 结构，新增可选 speech）
POST /v1/assistant/confirmations  {conversation_id, turn_id, confirmation_id, option}
  → 200 assistant.action_result
GET  /v1/assistant/status         （已存在，不变）
```

- 鉴权同其余设备 HTTP：`Authorization: Bearer`、`x-octo-device-id`、`Octoooo-Protocol-Version`；turns 需 `activity:view`，confirmations 需对应意图所需 scope（现有 `AssistantService.confirm` 已判定）。
- `channel` 为可选枚举 `siri | shortcuts | watch-siri | device`，只进 `voice.*` 日志，不影响业务；缺省按 `device`。
- 幂等、会话键 `(device_id, conversation_id)`、10 分钟过期、4 会话/32 轮限制全部沿用；HTTP 与 WS 共用同一会话表，Tab5 上开始的会话理论上可在 Siri 继续（不作为验收项）。
- 新增每设备限流：turns 30 次/分钟，超出 429 `rate_limited`（复用现有错误码）。
- `sendAssistantReply` 中“等待模型期间身份仍有效”的判定需从 socket 解耦为“设备仍有效”的纯函数，HTTP 路径在写响应前做同一判定。

### 4.2 `speech` 字段

`assistant.reply` 与 `assistant.action_result` 新增可选 `speech`：≤ 300 UTF‑8 字节的口语化一句话，例如“当前有 3 项任务进行中：A、B 和 C，还有 2 项没念。”。`text` 仍是屏幕用的完整文案。规则：

- 列表类意图最多念 3 项，余数用“还有 N 项”收尾；详情类念标题与一句状态；确认类念问题本身。
- 由 `src/assistant.ts` 的格式化层统一生成，WS 也返回该字段（增量、可选），Tab5/Passport 忽略未知字段即可。
- 契约 §8 记录为增量变更，`tests/voice-assistant.test.ts` 与契约校验补覆盖。

### 4.3 设备入口白名单

`src/device-ingress.ts` 的 `deviceHttpAllowed` 加入上述两条 POST。中继与设备 TLS 入口共用该函数，因此同时生效。**这是一次有意的安全姿态变化**：现行文档写明“助手与音频均不经此入口”。放开的理由与边界：

- 只放文本助手，不放 `audio.*`；文本 ≤ 现有 `AUDIO_MAX_TEXT_LENGTH`，有限流。
- 助手可产生的副作用只有已读/忽略，而 `/v1/activities/{id}/read|dismiss` 本来就在白名单中，权限面没有扩大。
- owner/source/test-inbox/事件写入/配对批准仍 404。
- 需要 owner 明确采纳（D‑1），并同步更新 `docs/profiles/r6-surfaces.md`、`08-runbook.md` 中的白名单描述与公网探针步骤。

### 4.4 延迟预算

Siri 期望 Intent 在约 10 s 内完成。网关侧：LLM 意图理解超时收紧到 2.5 s（`assistantLlm.timeoutMs`），超时按规则意图回复；HTTP 请求整体在 6 s 内返回。Extension 侧 URLSession 超时 7 s，超时后 Siri 回答“网关没有及时响应，请稍后再试”。

## 5. iOS 侧设计

### 5.1 目标与文件

```
surfaces/mobile/apple/
  Sources/OctoCore/Assistant/AssistantClient.swift     # HTTP 客户端：turns/confirmations，超时与错误映射
  Sources/OctoCore/Assistant/AssistantModels.swift     # reply/action_result 解码，speech 兜底为 text 截断
  Intents/                                             # 新 target OctooooIntents（App Intents Extension）
    AskAnyviaIntent.swift            # 自由文本：“问 Anyvia …”
    BriefingIntent.swift             # 枚举查询：进行中 / 待处理 / 未读 / 概览 / 历史
    ItemDetailIntent.swift           # 第 N 条详情
    MarkReadIntent.swift / DismissIntent.swift   # 带确认的副作用
    ConversationContext.swift        # 在 App Group 中保存 conversation_id 与最近列表（10 分钟）
    AnyviaShortcuts.swift            # AppShortcutsProvider：中英文短语
  App/Credentials.swift              # 加入访问组、AfterFirstUnlock
  App/SurfaceView.swift              # 现有“连接设置”sheet 内新增“Siri 与快捷指令”Section：ShortcutsLink、锁屏放宽开关、HomePod 说明
  project.yml                        # 新增 target、App Group、Keychain 访问组、INAlternativeAppNames
```

Watch 目标引用同一批查询 Intent 源文件（不含副作用 Intent）。

### 5.2 凭据与锁屏

- entitlements 增加 `keychain-access-groups: $(AppIdentifierPrefix)org.octoooo.r6.shared` 与 `com.apple.security.application-groups: group.org.octoooo.r6`，App 与 Extension 同时声明。
- `CredentialVault` 改为按访问组读写，可访问性 `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`；首次升级时迁移旧项。
- Intent 的 `authenticationPolicy`：查询类 `.alwaysAllowed`；已读/忽略默认 `.requiresAuthentication`，App 设置里可切为 `.alwaysAllowed`（供 HomePod 场景）。开关值存 App Group `UserDefaults`，Extension 启动时读取。

### 5.3 Intent 行为

- `perform()`：读取凭据 → 若无则返回“Anyvia 尚未配对，请先在 App 内完成配对” → 组装 `conversation_id`（复用 10 分钟内上下文，否则新建）与新 `turn_id` → POST turns → 按 `status` 处理：
  - `completed`：`.result(value: text, dialog: IntentDialog(full: speech, supporting: text))`，同时提供 `ShowsSnippetView` 渲染 `items`（有屏时显示列表，HomePod 只念 `full`）。
  - `needs_confirmation`：`try await requestConfirmation(result: .result(dialog: speech))`，用户说“是”后 POST confirmations 并朗读 `action_result.speech`；取消则发送 `option: cancel`。
  - `failed`：按 `error.code` 映射为中文短句（`forbidden` → 授权不足；`not_found`/`ambiguous_target` → 让用户说清第几条）。
- 序数参数用 `Int` 参数并设置 `requestValueDialog("第几条？")`；短语中不能内嵌 Int，因此“标为已读”短语触发后由 Siri 追问序数。
- 自由文本 Intent 的 `query: String` 同样用追问对话获取，HomePod 上表现为“你想问 Anyvia 什么？”。
- 所有 Intent `openAppWhenRun = false`，保证 HomePod/锁屏/Watch 可执行；只有失败需要用户去 App 处理时，附带一个 `OpensIntent` 供有屏设备点击。

### 5.4 短语与 App 名

- App 显示名保持英文 `Anyvia`；产品中文名为“手边”（2026-09-16 晚由“隧道”改定，见 docs/brand/strategy），只用于文案与商店中文名，不改 bundle id、CLI、协议头。
- Siri 备用名（Info.plist `INAlternativeAppNames`）按 owner 决定登记：**主别名“阿尼娅”**及其两种听写变体“安妮娅”“阿妮亚”；**次别名“手边”**（installd 别名上限 3，实际仅登记前三个，见 review/2026-09-16-siri-execution）。四个词都触发同一批短语，识别取并集。
- `AppShortcutsProvider` 短语以 `${applicationName}` 占位，中文为主、英文兜底：“问 ${applicationName}”“${applicationName} 播报”“用 ${applicationName} 查看待处理”“让 ${applicationName} 标记已读”。示例文案与设置页提示统一用“阿尼娅”作为称呼，例如“试试对 Siri 说：问阿尼娅有什么待处理”。
- “手边”（shǒu biān）与 owner 另一产品 SayDo 的中文名“说到”（shuō dào）读音差异明显；P2 验收仍含混淆测试（A7）；若串音，从 Siri 别名中移除“手边”，产品中文名不受影响。
- S8 的组合快捷指令作为兜底：App 内提供一键“添加到快捷指令”的模板（听写文本 → 问 Anyvia → 朗读文本）。

### 5.5 S7/S10 附加入口

- 快捷指令自动化：因 Intent 有返回值，用户可自建“每天 9:00 运行 播报 → 朗读文本”“到家时运行 待处理”等自动化；App 内提供两条模板链接。
- iOS 18 控制中心 / Action 按钮：`ControlWidget` 绑定一个打开 App 助手页的 Intent；控件无法朗读，因此不承诺语音输出，只保证一键进入。

## 6. 安全与隐私

- 身份：始终是已配对的 iPhone/Watch 设备身份；不新增 token 类型；撤销即失效（A4）。
- 边界：公网入口只多了文本助手两条 POST；音频、owner、source、事件写入、配对批准不变。
- 锁屏：默认查询可锁屏、副作用需解锁；HomePod 场景由 Apple 的“识别我的声音”做说话人区分，App 内开关由 owner 显式打开。
- 日志：`voice.turn`/`voice.confirm`/`voice.action` 仍不记录文本内容，新增 `channel` 字段。
- 听写内容经 Apple Siri 处理，网关只收到文本；不在 Extension 内缓存回复文本超过会话上下文所需（10 分钟、仅 ordinal 映射）。

## 7. 实施阶段

| 阶段 | 内容 | 依赖 | 证据 |
|---|---|---|---|
| P0 网关 | HTTP turns/confirmations、`speech`、白名单、限流、LLM 超时收紧、契约与 runbook 更新 | 无设备 | vitest、契约校验、中继测试；curl 经中继探针 |
| P1 iOS | Extension target、共享 Keychain、Intent 五件、App Shortcuts、设置分区、Watch 查询 Intent | Team 与 provisioning（Extension 与 App Group 需真实签名） | 模拟器门禁；Extension 单测用 URLProtocol 桩 |
| P2 实机 | iPhone 局域网/蜂窝、HomePod、Watch、锁屏、撤销恢复、延迟测量 | owner 在场；CP‑B 一次性确认安装 | 录屏/录音 + 网关日志对照，写入 review |
| P3 附加 | 私网优先双地址、控制中心、自动化模板、Mac | 视 P2 结果 | 同上 |

P0 与 P1 可并行；P1 在 P0 未合入前用桩网关开发。

## 8. owner 决定（2026-09-16 已确认）

| 编号 | 决定 | 结论 |
|---|---|---|
| D‑1 | 文本助手经设备入口白名单出公网 | 允许；`audio.*` 保持排除（§4.3） |
| D‑2 | Keychain 放宽到 AfterFirstUnlock 以支持锁屏/HomePod | 允许 |
| D‑3 | 副作用 Intent 默认是否要求解锁 | 默认要求解锁，App 内开关可放宽 |
| D‑4 | 单一 Funnel 地址 vs 私网优先双地址 | 先单一地址；P2 测延迟后再定双地址 |
| D‑5 | Extension 与 App Group 签名所用 Team | 沿用 r7 安装 iPhone 时的 Team |
| D‑6 | Siri 备用 App 名 | 主别名“阿尼娅”（含变体“安妮娅”“阿妮亚”），次别名“手边”（未登记，别名上限 3）；产品中文名“手边”（原“隧道”），显示名仍为 Anyvia；含与“说到”的混淆测试 A7 |

以上决定只授权本仓代码、测试、文档与模拟器验证。iPhone/Watch 安装、启用新公网路由、修改网关 `.env` 与重启网关属于实体动作，按 r7 的 CP‑B 规则由 owner 在对应阶段一次性确认。

## 9. 已知限制

- HomePod 个人请求依赖 iPhone 在家且与 HomePod 同网，iPhone 离家时 HomePod 无法调用。
- Siri 中文识别 “Anyvia” 的稳定性未知，靠别名与 S8 兜底。
- Watch 只读，不能在 Watch 上标已读。
- 意图集合以现有 12 类为限，超出范围由 LLM 分类兜底为 `unknown` 并请用户换个说法。
