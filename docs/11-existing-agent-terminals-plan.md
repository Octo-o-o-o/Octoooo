# 11 · 既有 Agent 的多设备终端

> **地位**：本轮新产品规划的详细 canonical 文档（2026-08-31）。
> **不**复制第二份决策状态表；裁定状态仍以 [05-open-questions-and-next.md](05-open-questions-and-next.md) §1 为唯一源。
> **supersede 的仅是**旧产品假设：Android-first / iOS 后置、以 SayDo 为安装前提或唯一大脑、以及把本仓建成可替换用户原 Agent 的编排系统。
> **不 supersede** [10-no-tab5-readiness-IMPL-PROMPT.md](10-no-tab5-readiness-IMPL-PROMPT.md) 工程合同、安全红线、历史证据，以及 Tab5 / Web / Mac / ntfy 已有软件收口。
> 本文是方案，**不**授权新产品代码、真实 Agent 操作、读原会话、改 hook、买账号、签名或上架。
> 参考输入：[00-inputs/personal-ai-terminal-v0.1.md](00-inputs/personal-ai-terminal-v0.1.md)（非施工指令）。

下文把 **owner 已定** 与 **作者建议（待 T0，非 owner 指定）** 分开写。

## 0. 产品主轴与非目标

用户已经有长期在用、不愿重建的 Codex、Claude Code 或其他 Agent。本产品要解决的是：这些 Agent 的状态、待办和轻量输入被锁在发起它们的那块屏上。Octoooo 做的是**既有 Agent 的多设备交互与注意力分发**——在合适的设备上看见、标已读、在授权后把一句输入交回**同一个具名原会话**。

SayDo 是**可选**来源 / 执行端，不是安装前提，也不是唯一大脑。跨仓边界 ADR 仍为 05 Q5 缓议，本文不代替它。

明确不做：

- 自建 Agent reasoning / tool loop、任务规划调度器、模型自动替换；
- 自建 TaskStep / AgentRun 执行引擎，或通用 shell / SSH 执行平台；
- 要求用户重建原会话、配置、权限、MCP、技能，或重新购买模型 API；
- 另造网关、迁移后端，或让终端直接持有主机密钥。

保留并复用：Provider、Surface、Activity、规则路由、Decision Ledger、当前 TypeScript / Node + SQLite 薄网关。新增的只是贴近原 Agent 宿主的**薄 Host Bridge**：具名协议接入、事件归一化、受控输入转交。Bridge **不**决定任务怎么完成。

## 1. 先有满意的原 Agent，再有我们的终端

日常路径是：用户在 Mac 上用已经熟悉的 Codex / Claude Code 开会话；iPhone 级随身设备和餐桌 Android Pad 需要看见「它还在不在、在干什么、要不要我、刚做完什么」，并在前台用文字或按住说话补一句。澄清、工具、权限、MCP 仍由原 Agent 负责。对话可以是一种 View，不能变成我们自己的聊天产品。

原会话的身份必须由用户指定，且不得被偷偷替换：Agent 产品、运行模式、宿主机器、版本、项目 / cwd、原会话 ID、原厂登录与权限。SDK 新进程、新会话、新模型或新 API 账单不能冒充「还在刚才那个会话里」。某个 adapter 做不到时，UI 标明限制或跳转官方入口，不换一家 Agent 来「凑合可用」。

## 2. 当前代码事实（2026-08-31 回读）

> **2026-09-08 注记（不改下文历史回读）：** 下列对照 HEAD 与「`protocol_version` 为 `1.0.0`」
> 是 2026-08-31 的实现快照。契约已升至 1.1.0；Web 现按 hello 协商 1.0／1.1。T0 真实连接仍为
> `NOT_VERIFIED`。CORE 日用修复不授权 T1–T3。

对照 HEAD `7ab4349e538870bae1c116e9d782e125fff55b2d` 的实现，不是愿望：

- 事件类型只有 Activity / 配对 / 设备 / 回程 / 路由 / context，见 [src/types.ts](../src/types.ts) 与 [contracts/event-envelope.schema.json](contracts/event-envelope.schema.json)。没有 `task.*` / `turn.*` / `agent.*`。
- Activity 只覆盖 unread / read / acknowledged / dismissed；delivery 是各 Surface 自己的送达态。把 `activity.created` 包装成任务流，并不能得到源端执行状态。
- 设备 `role` 是 `surface | source | observer`，`target` 目前是 `web-surface | mac-notification`。这与下文 Terminal profile（Pocket / Desk）不是同一概念。
- 网关 WS `protocol_version` 为 `1.0.0`：`hello` → 配对 / `auth` → `sync` 当前 Activity 快照，回程 `reply.submit` 只进 `test-inbox`，`side_effect_allowed=false`（[src/gateway.ts](../src/gateway.ts)、[src/activity-service.ts](../src/activity-service.ts)）。
- 路由按 `home` / `away` / `dnd` 在 Web、Mac 通知、ntfy、收件箱之间选择（[src/routing.ts](../src/routing.ts)）。没有 Agent 会话投影，没有语音。
- Web 是未读事项 inbox（[web/index.html](../web/index.html)），不是 Agent 仪表盘。
- Claude Code 示例 hook 只在 `SessionEnd` 发标题和枚举退出原因，不读 transcript、cwd、session id 或正文（[examples/claude-code/hooks/session-end.mjs](../examples/claude-code/hooks/session-end.mjs)）。这是一次性观察，不是任务事件源。

本轮文档工作未运行 `pnpm gate`、未做真机、未连接真实 Agent。docs/10 的物理验收不因本文变绿。

## 3. 从参考输入里吸收什么、拒绝什么

参考输入把闲置屏写成 Agent 的物理 UI，有价值的部分收进现有架构，而不是另起一套后端。

吸收：

- **Pocket / Desk 两种 Terminal profile**：随身单手、PTT 优先；餐桌常亮、状态密度更高。这是呈现与输入布局，不是新的 DeviceRole。
- **状态与语音同等重要**：不讲话时仪表盘仍有价值；语音方便，但不能退化成对讲机。
- **设备是界面不是智能**：终端做输入、输出、传输；推理与工具留在原 Agent 宿主。
- **异步**：宿主可休眠，终端显示 stale，回前台拉权威快照。
- **多终端同一份源端状态**：状态权威在原 Agent，设备只是 View。
- **信息优先级**：当前会话状态 → 当前回合 → 待批准 → 主输入 → 告警 → 用量（若已知）→ 最近结果。
- **Chat 只是 View**；原 Agent 负责澄清。
- 终端 token 低权限、可撤销，不保存 SSH / 云密钥。

拒绝（否则会变成重建 Agent）：

- 自建 Orchestrator、Capability Router 去执行 shell / docker / SSH；
- 把 Task / TaskStep / AgentRun 做成我们的执行域；没有源端进度时**不发明百分比**；
- Android-first、MVP 不做 iOS、用 PWA / receiver-only / 桌面 WebKit 顶替 iOS 首期；
- 先做一个 Mock Agent 再换用户已经在用的会话；
- 通用 UI 引擎（一套 Flutter / RN 打所有端）作为首期前提。

TV / 专用硬件 / 后台唤醒词 / Launcher / 本地大模型：后续，不进 T0–T3。Tab5 保持并列 Surface，走 docs/10，不并进本规划的施工范围。

## 4. 对象分层：注意力 ≠ 执行

三套名字必须分开：

| 名称 | 权威在哪 | 本仓存什么 | 不是什么 |
|---|---|---|---|
| Activity | 本仓 | 人要不要看、已读、已点 | 外部任务是否跑完 |
| AgentSession 投影 | 原 Agent | 具名会话的投影 + `source_occurred_at` | DeviceRole、SayDo 会话、本仓 chat id |
| Terminal profile | 本仓（呈现） | Pocket / Desk 的布局与输入策略 | `deviceRoles` 里的 surface/source/observer |
| DeviceRole / scopes | 本仓 | 配对设备能看 / 能标已读 / 能回草稿 | 用户身份、Face ID、原厂审批 |

外部 Session / Task / Turn 的执行态只来自源端。本仓存投影、来源时间和 stale，不把投影写回成「我们的任务完成了」。数字用量、费用、进度、剩余额度必须标 **来源 / 估算 / 未知**；未知不填 0，不伪造进度。未来 metering 只做展示聚合，不自建计费。

## 5. Agent 接入合同

官方接口存在 ≠ 本项目接通。每个单元格按 **产品 × 运行模式 × 宿主 × 版本 × 账号接入方式** 单独验证。完整闭环必须有**具名原会话**的真实证据；验证不成立就记阻塞，不扩大承诺。

五档能力（不可混用）：

| 档 | 含义 | 禁止冒充 |
|---|---|---|
| `observe` | 只消费官方 hook / 只读接口，不向该会话发输入 | 当成已能遥控 |
| `official-handoff` | 跳转官方 App / 网页继续同一会话 | 当成内嵌控制 |
| `resume-idle` | 原进程已退出，按官方 resume 打开**同一会话 ID 的新进程** | 当成接管当时仍活跃的 TUI |
| `live-control` | 官方协议允许对**仍在跑的原进程**发输入 / 转向 / 中断 | 用 resume/fork 或新 SDK 进程冒充 |
| `unavailable` | 本项目不支持；UI 说明原因并给官方入口 | 换 Agent 或静默降级为新会话 |

首期必须进入矩阵的两家（核查日期 2026-08-31；档位见 §12）：

| 产品 / 模式 | 官方资料 | 本项目现状 | 预期验证焦点 |
|---|---|---|---|
| Codex CLI `exec` | 作业自动化 | 未接 | 新跑一次 ≠ 延续 Desktop/TUI 会话；默认最多 `observe` 或明确的新任务，不得标 `live-control` |
| Codex app-server / Desktop 深集成 | [app-server](https://learn.chatgpt.com/docs/app-server)：`thread/read`、`thread/resume`、`turn/start`、`turn/steer`（需 expectedTurnId）、`turn/interrupt`、approval；可生成该版本 schema | 未接 | **实验性，官方写明不支持生产负载**；WS 非 loopback 默认可无认证。禁止把裸 RPC 暴露到公网。能生成 schema ≠ 生产可用。与 Desktop/TUI **同时**控制未验证 |
| Claude Code CLI + 本仓 SessionEnd 示例 | [Hooks](https://code.claude.com/docs/en/hooks)：SessionEnd ≠ 每回合 Stop | 仅标题/退出原因 | `observe`；要回合事件须另针版本验证 Stop 等，且仍不得抓历史正文 |
| Claude Agent SDK resume / fork | [Sessions](https://code.claude.com/docs/en/agent-sdk/sessions) | 未接 | resume 续持久会话、fork 开新会话；**不**证明能安全控制当前 TUI 进程。SDK 与 interactive CLI 不同 |
| Claude 官方 Remote Control | [Remote Control](https://code.claude.com/docs/en/remote-control)：本机继续执行，官方 Web / iOS / Android 为窗口 | 未接 | 这是官方多设备能力，不是第三方接管 API。本项目首期按 `official-handoff`（或观察其会话列表若官方允许）。资格：订阅、`claude.ai` 登录、非 Bedrock/Foundry、非自定义 `ANTHROPIC_BASE_URL` 等，T0 当场核对，不预判用户环境一定可用 |

并发写入、控制权、重复发送、网络超时、旧审批、权限继承、宿主休眠 / 进程退出：每档都要有 Fail 行为（见 §7、§10）。`resume-idle` 成功时 UI 必须写「已唤醒空闲会话」，不得写「已接管刚才那个正在跑的窗口」。

### 登录与凭据（不得片面下结论）

须同时读 Claude [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) 的 *Can customers offer Claude Code in their products?* 与 *Authentication and credential use*，以及 [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)：

- **路径 A**：未修改官方 binary，由用户走官方流程自行登录（含官方 Remote Control）。这是用户继续用自己的订阅 / 账号。
- **路径 B**：第三方产品用 Agent SDK / API key 建自己的 agent。官方写明第三方开发者不得在自家应用提供 claude.ai 登录，也不得代收、代存、代路由 Free/Pro/Max 凭据或 session token。
- 不得从「路径 A 在条件下存在」推出本项目可以收集 token；也不得从「路径 B 被限制」推出用户在自己机器上使用未修改 CLI 一概禁止。
- 不得承诺「拿到本机 token 就能代用」。不得抓取非公开协议或全量历史会话。
- Codex / Claude 的适用条款以当时官方文本为准；T0 只记录本项目走哪条路径，不在本文做律师结论。

## 6. 薄 Host Bridge 与版本化协议

Host Bridge 跑在**原 Agent 同一宿主**（典型为 Mac mini / 当前 MacBook），作为 source adapter 连回现有网关。它只做：发现用户选中的具名会话、把官方事件收成投影、在 owner 授权后把一条输入转交回去。不规划、不选模型、不执行工具。

现有三份契约（[contracts/README.md](contracts/README.md)）是注意力平面，**不**直接表达 AgentSession / Turn / 上游审批。禁止把这些塞进 `activity.created` 的正文里冒充任务流。

作者建议的演进（待立项，**拟新增**，今日不存在）：

1. **冻结** envelope / Activity / Provider `1.0.0`，旧客户端继续只走注意力平面。
2. **另增** `agent-projection` 契约（拟新增路径名，立项时再定），自带 `schema_version`。一条 snapshot 至少含：用户选中的 `agent_product`、`host_provider_id`、`source_session_id`、`project_hint`、`liveness`、`available_mode`、`source_occurred_at`、最近 `turn_projection[]`（id、状态、短摘要、是否等批准）、`usage_projection`（值 + `origin: source|estimate|unknown`）、`stale`。
3. 网关 WS 在 `hello` 里协商版本。`1.0.0` 客户端不订阅投影；订阅方使用拟新增的 `projection.snapshot` / `projection.delta`（带 cursor）。未知消息类型必须忽略而不是断连。
4. 同步：**snapshot + 游标增量**。按序应用，`event_id` 去重；缺口则重新拉 snapshot；离线恢复后以服务端快照为准，本地草稿不得自动发送。
5. `source_occurred_at` 与网关 `occurred_at` 并存。超过阈值或宿主不可达则标 **stale**，不把最后一帧当成仍在跑。
6. 每个新版本保留旧客户端兼容测试；不兼容必须升版本。Host Bridge 把官方事件**归一化**为上述字段，丢掉本仓不需要的原文；需要批准时只投影「有一条上游审批 + 官方入口」，不转发可重放的批准令牌。

注意力仍用 Activity：例如「Codex 等待批准」「Claude 会话已结束」。执行态只出现在投影里。路由继续复用 `home` / `away` / `dnd` 与 allowlist；Pocket / Desk 是新的 Surface target（拟扩展 `deviceTargets` 与 [devices.yaml](../devices.yaml)），不是第二套路由器。

## 7. 配对、输入授权、共享桌、隐私

设备配对只证明「这台设备」，不证明「当前是 owner」。弱终端（Pocket、餐桌 Pad、Tab5）的输入默认是 **draft** 或显式 allowlist 的无工具查询，**不得**直接注入带工具的原会话。

强操作需要服务端可验证的 owner 授权（已有 owner token / 已批准的强设备），不能只信客户端 Face ID / 生物识别成功布尔值。每一次转发绑定：目标产品、宿主、会话 ID、请求 ID、有效期；防重放；过期或目标不一致则拒绝。原厂安全审批若无法由本协议回传，终端只展示「请到官方界面批准」并走 `official-handoff`。

共享餐桌 Pad：**默认低敏展示**，访客不可授权、不可发送、不可看高敏正文。owner 临时解锁必须在服务端留下有效期，离开后恢复访客。

离线待发请求在恢复网络后**不得自动执行**，必须再次确认。通知默认最小信息（「有更新」而不是 prompt 正文）；**点击不是已读，read 不是 approve**。推送不能保证必达；通知关闭或被系统抑制时，用户仍能主动打开 App 拉快照。

永久排除的 trust domain：所有 adapter 默认拒绝，与 03 硬红线一致。禁止为了「接得更全」去读排除域。

重复发送用客户端 `request_id` 幂等。超时只标失败 / stale，不在后台重放带工具输入。宿主休眠：投影变 stale，提示「宿主目前不可达」，不假装 Agent 仍在跑。

## 8. iOS 与 Android 同期终端

**owner 已定**：iOS 与 Android 都是第一期产品交付与验收目标。PWA、receiver-only、桌面 WebKit **不能**取代 iOS 首期。Web 仍是 docs/10 的现有 Surface，也可作协议预演，但不是 iPhone 交付物。

**作者建议（待 T0，非 owner 指定框架）**：iOS 用 SwiftUI；Android 用 Kotlin + Jetpack Compose。共用 **协议、投影 schema、golden fixture**，不强求通用 UI 引擎。最低系统版本、是否支持旧机，等真实设备确认后再写进验收，不在本文臆造。

### 两个首期场景

| 场景 | 举例 | 日常路径 |
|---|---|---|
| Pocket | iPhone 13 mini **仅为尺寸与单手交互举例**，不表示已持有或已测试 | 解锁 → 看所选会话是否 live/stale → 待批准 → 前台按住 PTT 或打字 → STT 草稿可改 → 确认发送 → 看状态/结果 → 可选摘要 TTS → 标已读 |
| Desk | 一台 Android Pad 放在餐桌，型号 TBD | 常亮仪表盘（不是 Launcher）：会话、回合、待批准、最近结果、用量（已知才显示）→ 底部 PTT / 键盘 → 与 Pocket 看同一投影 |

两端共用同一条状态机，只是 Pocket 把 PTT 放在拇指位、Desk 把仪表盘铺开：

1. **打开 / 回前台**：拉 projection snapshot；若 `stale` 或宿主不可达，首页第一行就是这件事，而不是假装仍在跑。
2. **信息优先级**：所选 AgentSession 的 live/idle/stale → 当前回合摘要（源端有什么就显示什么）→ 待上游批准 → 主输入（文字 / PTT）→ 告警 → 用量（未知就写未知）→ 最近结果（Activity）。
3. **前台文字**：草稿箱本地可改；确认发送后才进入 §7 授权。无 `live-control` 时按钮变为「在官方应用中打开」或「存为待确认草稿」。
4. **前台 PTT**：按下录音、松开出转写；用户必须看到文本并点发送。识别失败可重录或改打字。麦克风拒绝则只留键盘，不绕过系统权限。
5. **摘要 TTS**：默认只读短摘要（可静音 / 全文）；TTS 失败不影响看屏幕。
6. **状态与结果**：执行态只来自投影；完成/失败另写一条 Activity 供已读收敛。没有源端进度就不画百分比。
7. **跨端已读**：Pocket 标已读后 Desk 按现有 Activity 权威态收敛；通知点击仍只是 `acknowledged`。
8. **离线缓存**：可看最后快照与本地草稿；禁止自动发送。缓存不含排除域、不含高敏全文（Desk 访客模式尤其如此）。
9. **重连**：先 snapshot 再 cursor；去重后以服务端为准。本地未确认草稿仍待用户点发送。
10. **撤销**：发送前可丢弃草稿；已转交的输入若源端支持 interrupt 就走官方中断，否则标明「已送出，无法从本终端撤回」。

前台语音：默认 **PTT**，松手后出转写，用户修正并确认才发送，**不自动发送识别结果**。iOS **不承诺**后台常驻 WS、常开麦克风、静音音频保活（见 [Background execution](https://developer.apple.com/documentation/uikit/extending-your-app-s-background-execution-time)）。Android 遵守前台服务与麦克风 while-in-use 限制（见 [FGS restrictions](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start)）。默认：前台 PTT，后台通知提示，回前台拉权威快照。

STT / TTS 是可替换 I/O，**不能**假设原 Agent 订阅覆盖语音费用。音频上传必须显式选择服务与隐私边界；默认不保留原始音频。

真机证据：Pocket 场景与一台 Android Pad 都需要真实设备，模拟器 / 桌面浏览器只是预演。具体持有情况、OS、开发者账号、签名 / 推送凭据、组网、最低支持版本均为 **待确认**。Tab5 并列；TV / 专用硬件 / 唤醒词后续。

## 9. 安装、签名、升级

iOS 首期验收必须包含：能在目标机型类安装、签名身份、更新通道、过期后如何继续用。**TestFlight 构建最长 90 天**（[TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview)），不是长期分发承诺。若长期只靠 TestFlight，须在产品里写明到期失效，不能假装已有商店分发。不自动购买 Apple Developer / Google Play 账号，不自动上架。上架条款届时按实际形态核对 [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)（后台用途、录音明示、推送不得作为唯一使用前提且不得发敏感内容），本文不预判通过或拒绝。

Android 验收：在实际 Pad 上安装、记录目标 OS、耗电与前后台行为；不把「能编过」当成已安装。Web Push 仅说明 iOS 16.4+ 主屏幕 web app 在用户手势后可申请推送（[WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)），这不是普通 Safari tab 常驻，也不是必须用 PWA。

## 10. 阶段：先 docs/10，再 T0–T3

在正式 `live-control` 可行性及许可未确认前，**不得**凭 mock 宣称方案可全量实施。下一步可执行工作只应是**边界受控的 T0 验证立项**；本文不授权开跑。正式施工前须把该阶段命令实体化，并生成**单独有效**的 workflow-v2 合同。不得并行额外语义子会话，也不得因新 fingerprint 重置预算。

### 先：docs/10 软件收口

- **目标**：现有网关 / Activity / Web / Mac / ntfy / Tab5 构建按已有合同收口。
- **范围**：见 docs/10。非目标：本文的 Host Bridge、原会话、原生 App。
- **交付位置**：现有 `src/`、`web/`、`firmware/tab5/`、docs/08。
- **进入**：已在途。**退出**：其自身合同，不由本文报绿。
- **现有门禁**：`pnpm gate`、`pnpm test:browser:all`、固件构建（均已存在，本轮文档任务**不跑**）。

### T0 · 接入可行性与原会话连续性

- **目标**：对 §5 矩阵填出可判定档位，证明「连的是用户指出的那一个会话」。
- **范围**：只读官方文档接口与用户**另行授权**的一次性探测会话。非目标：写入用户日常会话、改 hook、启用远程服务、装 App。
- **交付位置**：拟新增探测记录模板与矩阵回填（例如 `docs/review/` 下独立证据，路径立项时再定）。不改产品代码，除非发现现有文档错误。
- **进入**：docs/10 软件收口完成，或 owner 对「仅 T0 探测」的显式 waiver。仍须单独 workflow-v2。
- **可见行为**：每个单元格给出产品、版本、宿主、登录方式、会话 ID（经用户同意）、档位、失败原因。
- **Pass**：两家 Agent 的主要模式都有四档证据之一；无具名原会话证据的单元格不得标 `live-control`；resume 不得写成接管活跃原窗口。
- **Fail / 停止**：需要非公开协议、会替换用户会话、条款无法为所选路径提供依据、触及排除域。
- **现有命令**：T0 准备阶段已新增退出即结束的
  `node scripts/agent-connection-probe.mjs inspect --agent <codex|claude> --output <私有新文件>`
  与 `node scripts/agent-connection-probe.mjs check --matrix docs/agent-connection-matrix.json`；
  inspect 只调用固定版本/帮助/schema 命令，不把命令成功写成 Agent 接入成功。
- **证据**：官方文档摘录（短）、CLI 版本、脱敏 inspect 引用和矩阵；真实会话 ID 仅在获准后记录，
  不写入公开文件。当前实现与结论见 [docs/13-agent-connection-findings.md](13-agent-connection-findings.md)
  和 [agent-connection-matrix.json](agent-connection-matrix.json)。
- **后续**：只有标为 `observe` / `official-handoff` / 经证的 `resume-idle` 或 `live-control` 的单元格才能进入 T1。

### T1 · 协议与只读投影

- **目标**：版本化投影契约 + Host Bridge 只读 + Activity 注意力卡片；Web / Mac 能看见投影，旧客户端仍只看见 Activity。
- **范围**：snapshot + cursor、去重、stale、兼容测试。非目标：终端发工具输入、原生 App、计费。
- **交付位置**：拟新增契约与 adapter；现有 `src/gateway.ts` 扩展协商与投影订阅（extend）；Activity / pairing **reuse**。
- **进入**：T0 至少一条只读路径 Pass。
- **可见行为**：选中具名会话后，Web 显示 live/idle/stale 与最近摘要；断开宿主后出现 stale，重连后与源端一致。
- **Pass**：旧 `protocol_version=1.0.0` 客户端不被新事件踢下线；缺口触发 snapshot；未知用量显示「未知」。
- **门禁**：现有 `pnpm test:contracts`；拟新增投影 fixture 测试（未存在）。
- **停止**：发现只能靠抓非公开协议才能投影。
- **后续**：T2。

### T2 · iOS + Android 双端交互

- **目标**：Pocket 与 Desk 原生 App 显示同一投影，跨端已读，前台文字 / PTT 草稿，离线缓存。
- **范围**：安装到真实 iPhone 类设备与一台 Android Pad（持有确认后）。非目标：后台听写、唤醒词、商店正式发布、TV。
- **交付位置**：拟新增 `apps/ios`、`apps/android`（名称立项时定）；共用 fixture。
- **进入**：T1 Pass；签名 / 推送 / 设备清单不再是「未知到无法安装」。缺账号则停，不自动购买。
- **可见行为**：§8 两条日常路径在真机上可走完；通知被关时仍能打开 App 恢复；Desk 访客不能发送。
- **Pass**：两端都是原生安装，而不是 PWA 截图；安装 / 升级 / iOS 过期策略有记录；Android 有耗电与前后台记录。
- **门禁**：拟新增原生构建与 fixture；**现有** `pnpm test:browser*` **不是** iOS 真机门禁。
- **停止**：只能交出 PWA 或模拟器。
- **后续**：T3。

### T3 · 受控输入、审批、通知与日常验收

- **目标**：owner 授权后的受控转交；上游审批；最小通知；日常可依赖。
- **范围**：draft → 强授权 → 转交；幂等；过期拒绝；官方审批回传或 handoff。非目标：弱设备直接操生产工具。
- **交付位置**：extend Host Bridge 与 owner 授权 API；reuse 设备 revoke/rotate。
- **进入**：T2 Pass，且该会话档位不是纯 `observe`。若只有 `official-handoff`，T3 的「发送」Pass 标准改为成功打开官方界面，而不是假装内嵌发送。
- **可见行为**：Pocket 确认发送 → 强设备或 owner 授权 → 原会话出现那句话；Pad 同步状态；离线草稿不自动发出。
- **Pass**：绑定目标 / 请求 / 有效期的证据；过期审批被拒；通知点击未误标已读。
- **门禁**：拟新增端到端证据模板；可扩展现有 `pnpm evidence:devices`（现有命令）但必须新增原生项，不能把浏览器矩阵改写成已做过 iPhone。
- **停止**：live-control 在 T0/T1 仍为 unavailable，却用 mock 宣称日常可用。

## 11. 需求 × 验收 × 阶段落点

公开释义（本轮文档验收合同的短名；不替代 `docs/05` 裁定表）：

- **A1** 定位：既有 Agent 的多设备交互与注意力分发；SayDo 可选；不自建执行脑；保留现有网关，只加薄 Host Bridge。
- **A2** canonical：`docs/11` 为产品规划；最小对齐既有公开文档；参考输入存档；不覆盖 docs/10 与红线。
- **A3** 接入合同：按产品/模式/宿主/版本/账号验证；五档能力；原会话不被替换。
- **A4** 数据与安全：注意力与执行态分离；版本化投影；配对≠认证；弱输入草稿；隐私与用量诚实。
- **A5** 双端终端：iOS 与 Android 同期原生；Pocket / Desk 日常路径；安装与真机；Tab5 并列。
- **A6** 阶段：先 docs/10，再 T0→T3；本表把需求落到 A/T 与模块。
- **A7** 证据：上游四档、当前代码回读、不把文档门禁写成产品/设备已通过。

阶段取值：`本轮文档`（只改公开方案，不施工）、`docs/10`（现有软件收口）、`T0`–`T3`（§10）、`后置`、`不做`。处置：`reuse` / `extend` / `new` / `defer` / `不做`。拟新增路径均未存在，不得当成已可运行。

| 需求 | A | 阶段 | 模块落点 | 处置 |
|---|---|---|---|---|
| 既有 Agent 多设备交互与注意力分发 | A1 | T1 投影，T2 呈现，T3 受控输入 | 注意力走现有 `src/activity-service.ts`、`src/routing.ts`；终端与 Bridge 拟新增 | reuse + new |
| SayDo 可选来源/执行端，非安装前提或唯一大脑 | A1 | 后置 | `docs/01-background.md`、`docs/05` Q5；不在 T0–T3 做跨仓 ADR | defer |
| 不自建 reasoning/tool loop、调度器、模型替换、TaskStep/AgentRun、通用 shell/SSH | A1 | 不做 | — | 不做 |
| 不要求重建原会话、配置、权限、MCP、技能或模型 API | A1 | T0 | 拟新增 Host Bridge 探测：只绑定用户指出的产品/会话/宿主 | new |
| 保留 Provider、Surface、Activity、规则路由、Ledger、TS/Node+SQLite；不另造网关、不迁后端 | A1 | docs/10 | `src/providers.ts`、`src/gateway.ts`、`src/routing.ts`、`docs/contracts/` | reuse |
| 薄 Host Bridge：具名协议接入、事件归一化、受控转交，不决定如何完成任务 | A1 | T0 可行性，T1 只读，T3 转交 | 拟新增宿主 adapter（与现网关并列的 source，不是第二套 gateway） | new |
| `docs/11` 为产品 canonical；不复制第二份决策表；不 supersede docs/10、红线、历史证据 | A2 | 本轮文档 | `docs/11`、`docs/05` §1、`docs/03` 范围更新、`docs/10` | extend |
| 最小对齐 README / 01 / 02 / 03 / 05 / 06 / 08；03 不重写原文 | A2 | 本轮文档 | 上列公开文档 | extend |
| Personal AI Terminal 原文存档；§50/§51 非运行指令 | A2 | 本轮文档 | `docs/00-inputs/personal-ai-terminal-v0.1.md` | new |
| Codex CLI / Desktop·app-server 与 Claude CLI / 官方 Remote Control 分格验证 | A3 | T0 | `docs/11` §5；拟新增探测记录（非现有 `pnpm` 脚本） | new |
| 五档 observe / official-handoff / resume-idle / live-control / unavailable；resume≠接管活跃原窗口 | A3 | T0 定档，T2 UI 标明限制或官方入口 | `docs/06-glossary.md`；拟新增终端能力徽章 | extend + new |
| 用户自选产品、会话 ID、宿主、项目、原厂登录不被替换；SDK 新进程不得冒充延续 | A3 | T0 验证，T1 投影字段 | 拟新增投影字段 `agent_product` / `host_provider_id` / `source_session_id` | new |
| 进程退出或休眠、并发写入、控制权、重复发送、超时、旧审批、权限继承 | A3 | T0 列 Fail 行为，T3 实施绑定 | 拟新增 Host Bridge：`request_id` 幂等、过期拒绝、stale | new |
| 未修改官方 binary + 用户官方登录，与 SDK 代收订阅凭据分开；不抓非公开协议或全历史 | A3 | T0 | `docs/11` §5（条款短述）；探测实现不得代存 token | reuse 文档；T0 核路径 |
| Codex app-server 实验性与生产限制；不因 schema 报生产可用；裸 RPC 不进公网 | A3 | T0 | Host Bridge 仅本机或 SSH 转发；禁止非 loopback 无认证 listen | new |
| 两家 Agent 都进矩阵；无具名原会话证据不标 live-control，不扩大承诺 | A3 | T0 | 矩阵回填；失败单元格记阻塞 | new |
| SessionEnd 标题/退出原因观察（非任务事件源） | A3 | docs/10 现有；T0 可作 observe | `examples/claude-code/hooks/session-end.mjs` | reuse |
| Activity（已读/注意力）与外部 Session/Task/Turn 执行态分开 | A4 | T1 | `src/activity-service.ts`、`docs/contracts/activity.schema.json` reuse；执行态进拟新增投影存储 | reuse + new |
| Agent 产品 / AgentSession / Terminal profile 不与 DeviceRole 混名 | A4 | 本轮文档 + T1 | `docs/06-glossary.md`；`src/types.ts` 扩展 target/profile 时保持独立字段 | extend |
| 现有三份契约不直接表达新领域事件；snapshot+cursor、去重、有序、离线恢复、stale、旧客户端兼容 | A4 | T1 | 冻结 `docs/contracts/` 1.0.0；拟新增 projection 契约；`src/gateway.ts` WS 版本协商 | extend + new |
| 禁止把 `activity.created` 包装成任务流 | A4 | T1 约束 | `src/types.ts` `eventTypes`、`docs/contracts/event-envelope.schema.json` | reuse（不滥用） |
| 配对≠用户认证；弱终端 draft/无工具查询；强操作要服务端可验证 owner 授权，不信客户端生物识别布尔值 | A4 | T2 草稿，T3 授权 | 现有配对 `src/gateway.ts` reuse；owner token / 强设备授权 extend | reuse + extend |
| 上游审批绑定目标/请求/有效期、防重放；不能回传则 official-handoff | A4 | T3 | 拟新增 Host Bridge 审批投影与官方入口跳转 | new |
| 共享 Desk 默认低敏、访客不可授权 | A4 | T2 | 拟新增 Android Desk 访客模式 | new |
| 离线待发恢复后不自动执行；通知最小信息；点击≠已读，read≠approve | A4 | T2 缓存与通知，T3 确认发送 | Activity `acknowledged` reuse；拟新增终端通知策略 | extend + new |
| 永久排除 trust domain 默认拒绝 | A4 | 全程 | 现有 03 红线；一切 adapter 默认拒绝 | reuse |
| 用量/费用/进度/额度标来源·估算·未知；未知不填 0；不自建计费 | A4 | T1 字段，T2 展示；计费不做 | 拟新增 `usage_projection`；无独立 billing 模块 | new；计费不做 |
| iOS 与 Android 同期原生；PWA / receiver-only / 桌面 WebKit 不顶替 iOS | A5 | T2 | 拟新增 iOS/Android 应用目录；`web/index.html` 只作现有 Surface 与协议预演 | new；web reuse 不替代 |
| SwiftUI + Kotlin/Compose 为作者建议，待 T0，非 owner 指定框架 | A5 | T0 技术验证 → 通过后才 T2 | 拟新增应用（框架在 T0 前不冻结进施工合同） | new（T0 后） |
| 共用协议与 fixture，不强求通用 UI 引擎 | A5 | T1 契约/fixture，T2 两端各自 UI | 拟新增 golden fixture；不新增跨端 UI 引擎 | new |
| Pocket / Desk 日常路径：信息优先级、文字/PTT、STT 修正与确认、摘要 TTS、状态结果、跨端已读、离线、权限拒绝、重连、撤销 | A5 | T2 交互，T3 发送 | 拟新增两端 UI；已读仍走 Activity | new + reuse 已读 |
| 对话可作为 View；澄清由原 Agent 做 | A5 | T2 | 终端 View；不自建对话引擎 | new（View）；引擎不做 |
| iOS 不承诺后台常驻 WS/常开麦/静音保活；Android 遵守 FGS 与麦克风限制；前台 PTT、回前台拉快照 | A5 | T2 | 拟新增原生生命周期与推送；不新增保活 hack | new |
| iOS 安装/签名/升级/过期；TestFlight 90 天非长期分发；不自动买账号或上架；Android 实装、目标 OS、耗电与前后台 | A5 | T2 进入条件与 Pass | 拟新增分发与耗电记录（流程，非现有脚本） | new |
| iPhone 13 mini 仅为场景举例；与一台 Android Pad 都要真机证据；持有/OS/账号/签名/推送/组网/最低版本 TBD；模拟器只预演 | A5 | T2 / T3 | `docs/02-inventory.md`；拟扩展 `docs/device-evidence-template.json` | extend |
| Tab5 并列 Surface，不替代 iOS 首期 | A5 | docs/10 | `firmware/tab5/`、现有 Web/Mac/ntfy | reuse |
| TV / 专用硬件 / 后台唤醒词 / Launcher | A5 | 后置 | — | defer |
| STT/TTS 可替换 I/O；原 Agent 订阅不覆盖语音费；默认不留原音频；不自动发送识别结果 | A5 | T2 I/O，T3 点发送 | 拟新增可替换 I/O 插件 | new |
| 先完成 docs/10 收口，再 T0 接入连续性 → T1 只读投影 → T2 双端 → T3 受控输入；无 live-control 许可不得凭 mock 宣称可全量 | A6 | docs/10 → T0–T3 | `docs/10`、`docs/11` §10、`docs/05` | reuse + extend |
| 每阶段目标、范围/非目标、交付位置、进入、可见行为、Pass/Fail、门禁、证据、停止、依赖；现有命令与拟新增命令分开 | A6 | 本轮文档 | `docs/11` §10 | extend |
| 下一步仅边界受控 T0 立项；不隐式授权读真实会话、改 hook、开远程服务、买账号、签名发布或新产品施工；须单独 workflow-v2 | A6 | T0 立项前停止 | `docs/05` Q7、`docs/08-runbook.md`、`docs/11` §10 | extend |
| 需求→A/T→src/docs/web/firmware/拟新增模块（本表） | A6 | 本轮文档 | 本节 | extend |
| 截至 2026-08-31 的上游结论四档分开，短述官方链接，不长段搬运 | A7 | 本轮文档；T0 才升「原会话验证」档 | `docs/11` §12 | extend |
| 当前事实回读网关与 Web/hook；仅有 SessionEnd 标题/原因与 `test-inbox`，不是任务源或真实控制 | A7 | 本轮文档 | `src/types.ts`、`src/gateway.ts`、`src/activity-service.ts`、`src/providers.ts`、`src/routing.ts`、`web/index.html`、`examples/claude-code/hooks/session-end.mjs` | reuse |
| 不声称本轮跑过 `pnpm gate` 或设备验证；文档门禁不替代 docs/10 | A7 | 本轮文档 + docs/10 现有 | `docs/11` §13、`docs/08-runbook.md`、`docs/10` | reuse |
| 本仓自建 Session 引擎（05 backlog「Session / Continuity」） | A1 | 后置 | 产品需求改走外部 AgentSession 投影（T1），不在 `src/` 造 Session 引擎 | defer |
| Durable delivery 全套（确认/重放/通用任务队列） | A4 | 后置 | T1 只做投影 cursor；通用队列仍 05 backlog | defer |

## 12. 上游事实分档（核查日期 2026-08-31）

四档：[存在] → [上游声明支持] → [本项目实机构建通过] → [端到端通过]。本轮**新增**的 Agent 接入与 iOS/Android 终端能力未做本项目实测，故这些格子达不到后两档。当前基础注意力链路本轮只做源码回读；其历史构建与物理证据仍由 docs/10 管理，不因本轮文档门禁升级档位。

| 条目 | 档 | 依据（短述，不搬运原文） |
|---|---|---|
| Codex app-server 协议与 schema 工具 | [上游声明支持] | 官方文档；本轮只读资料，未连真实 thread |
| 其 WS / 生产限制 / 实验性 | [上游声明支持] | 同一页写明 experimental、非生产 |
| Claude Remote Control | [上游声明支持] | 官方多设备窗口，不是本仓接口 |
| Claude SDK resume/fork | [上游声明支持] | 持久会话 API；非 TUI 接管证明 |
| Claude 官方登录 vs SDK 凭据边界 | [上游声明支持] | 须同时读产品内嵌条件与 credential 条款 |
| SessionEnd ≠ Stop | [上游声明支持] + 本仓示例仅标题/原因 | 示例不是完整事件源 |
| iOS 后台挂起 | [上游声明支持] | 转后台后挂起，延时任务有限 |
| Android FGS / 麦克风 | [上游声明支持] | 后台启动与 while-in-use 受限 |
| TestFlight 90 天 | [上游声明支持] | 官方 beta 说明 |
| 本仓网关 / Activity / test-inbox | [存在]（本轮源码回读） | 本轮未重跑产品构建或实机；也不是 Agent 控制 |

## 13. 本轮未验证（不得写成已具备）

已完成本轮 T0 的只读探测准备和离线矩阵约束；未做：真实 Codex / Claude 会话接入、与 Desktop/TUI 并发、Remote Control 资格、iPhone / Android Pad 真机、签名与推送、STT/TTS 供应商与费用、组网、docs/10 物理项、`pnpm gate`。未确认：设备持有、OS、开发者账号。T0 若需要读真实会话，必须另开合同；本文不是那份合同。当前 `t0_connection_status` 仍为 `NOT_VERIFIED`。
