# codex-remote-feishu 借鉴评估与 IM 入口方案（Anyvia）

> 对方 repo：`https://github.com/kxn/codex-remote-feishu`（本机浅克隆于会话 scratchpad，读后即弃）
> 对方版本：git `ca36799e6390cb8379e7649b78c3750e7757f86b`（2026-09-11，v1.9.0 之后）；Go 1.24，约 1,428 个 `.go` 文件，非测试代码约 16.8 万行，单一作者
> 对方 license：**仓库无 LICENSE 文件，README / go.mod 亦无许可声明**。按默认版权规则视为“保留所有权利”：本文只借设计与事实，不复制任何代码，不引入其 runtime，也不搬其文档原文
> 本产品基线：Anyvia `251f7134dd29623b29090979e996958b108d069f` 的当前工作树（含未提交的 `src/agent-input.ts`、Linux 智慧屏改动；本文只读）
> 既有评估：`docs/` 无对该项目的先前评估（全仓 grep 无命中）。本文是首次评估
> 权威关系：本文是**借鉴评估与方案草案**，不是 `docs/05` 决策，不替代 [架构终稿](../review/2026-09-22-architecture-consolidated-final.md)。IM 入口的实施授权、契约变更与阶段排期需另行采纳

## TL;DR

对方是一个成熟的“把 Codex / Claude Code 工作现场带到飞书”的单机 daemon：飞书长连接入站 → 每 surface FIFO lane → orchestrator 状态机 → 卡片投影，外加 Claude Code headless 驱动、审批回程、产物回传、授权临时链接、cron、安装升级与一整套 AI 协作工程纪律。

**它与 Anyvia 不是同一物，但高度互补。** Anyvia 已经有更严的服务端权威（设备配对、对象授权、持久化队列、幂等、`delivery_unknown` 冻结、830 个测试），缺的恰好是对方最强的四块：**IM 作为交互入口、审批/问题回程、产物回传与预览、Claude Code 受控写入**。反过来，对方缺 Anyvia 的多设备投影、用量事实、跨 Agent 会话发现与合同化的兼容边界。

裁决计数：**A×9 / B×24 / C×9**（共 42 项，见 §4；其中 B 含 6 项标注“延后 / 依赖 P7”）。

**第一刀**：把“飞书等 IM”定义为 **Surface 家族的一员**（profile：companion，同步模式：受限投影），在网关内以进程内 `im-bridge` 模块承载；每个 `(bot, chat scope)` 是一个 DeviceInstallation，IM 用户经现有六位配对码绑定，动作全部复用现有 assistant / agent-input / activities 用例。**首期只做私聊、只读 + 续问，不做审批回程、不做群聊、不做文件回传**。详见 §6。

## 1. 借鉴目标

只回答四个问题：

1. IM 能不能成为 Anyvia 的第 N 个入口，而不是第二个产品？
2. 对方的交互模型（队列 / steer / 卡片 / 过期 / 群聊）里，哪些是平台事实、哪些是可迁移的设计、哪些与 Anyvia 红线冲突？
3. 对方的 Claude Code headless 驱动是不是 Anyvia “第二个真实可写 Agent”（终稿 P7）的最短路径？
4. 对方的工程纪律里，哪些能补 Anyvia 当前缺的 CI / 文件长度 / 文档生命周期 / 状态机审计？

不评估：VS Code 接管、Windows/macOS 原生安装器、OpenCode/ACP、Web Admin UI 细节。

## 2. 对方是什么（读后事实）

- **形态**：单一 Go 二进制三角色（daemon / wrapper / install）。daemon 同进程内含 relay WS server、orchestrator、飞书 gateway、admin API、本地 MCP tool listener（`127.0.0.1:9502`）、cron、external access。
- **三层边界**：wrapper 只做协议翻译（Codex app-server JSON-RPC / Claude stream-json / ACP）；orchestrator 是唯一产品状态中心；飞书 projector 只消费 `UIEvent`，不理解原生协议（`docs/general/architecture.md` §5）。
- **canonical 协议**：34 种 Event、18 种 Command、9 维 Capabilities（`internal/core/agentproto/types.go:38-72,202-219`；`wire.go:23-33`）。
- **飞书接入**：长连接订阅 6 类事件；轻解析同步 ACK，重活进 per-surface FIFO lane，30s 超时，失败回红卡（`internal/adapter/feishu/gateway/inbound_lane.go:236-339,613-626`）。
- **交互巧思**：reply 正在跑的消息即 steer；对 queued 消息点 👍 升级为 steer；图片暂存到下一条文本；最终回复回到触发消息下；旧卡片双层 freshness（daemon lifecycle id + bot identity generation + request revision）。
- **审批回程**：`request.started → 卡片 → request.respond`，decision ∈ accept / acceptForSession / decline / revise；缺 `permissionSuggestions` 时 fail-closed 不伪造会话授权（`docs/general/relay-protocol-spec.md:356-362,823-831`）。
- **Claude 驱动**：`claude --print --input-format stream-json --output-format stream-json --permission-prompt-tool stdio ...`，initialize 握手 15s 超时，`--settings` overlay 写进自家 state dir（0600、按内容 hash 命名），resume 前校验 transcript cwd 与工作区一致否则 fail-closed，换 thread 需重启子进程（`internal/app/wrapper/app_child_session_claude.go:71-110`；`app_child_settings_claude.go:18-76`；`backend_runtime.go:884-912`）。
- **持久化**：12 个 durable JSON store 共用泛型 statestore，载入失败进入 read-only degraded，不造空 store、不 materialize 假状态（`internal/app/daemon/app_persisted_state.go:21-52`）。
- **工程**：pre-commit 十道检查 + tree-hash 凭证；safe-push 仅在真 rebase 后重跑测试；Go 文件 ≤1000 行 gate；文档五目录生命周期 + `Type/Updated/Summary` 头；两个状态机 guardrail skill；CI 三平台矩阵；release track（production/beta/alpha/dev-latest）由 tracker issue 关单触发。
- **刻意不做**：公共控制面 HTTP API、block update/replace、远端 `turn.steer` 之外的流式卡、多 agent 统一插件系统、跨机 threadID（单机单 relayd 是产品前提）。

一处文档与代码不一致：`docs/general/adding-new-ai-backend.md` 说 Claude 不支持 TurnSteer，代码里 `backend.go:56` 为 `TurnSteer: true`，实现是“往活跃 turn 追加一条 user 消息”。借鉴其 Claude steer 语义时以代码为准并单独验证。

## 3. 承重现状（本产品已有什么，避免误当缺口）

| 领域 | 现状 | 证据 |
|---|---|---|
| 输入队列 / 续问 | **已有且更严**：`submit`（project_new / session_append）、`promote` / `cancel` / `steer` / `resume`、`reconcile`；`request_id` + `request_hash` 幂等，不同正文 409；重启 `dispatching → delivery_unknown` 并冻结会话；每设备 64 / 每会话 32 条上限 | `src/agent-input.ts:57,84,163-192,204-264`；`tests/agent-input.test.ts` 26 例 |
| 原生控制 | **仅 Codex**：app-server JSON-RPC，强制 loopback、`sandbox: read-only`、`approvalPolicy: never`，主动拒绝原生反向审批 | `src/adapters/codex-control.ts:26-45,99,104-124` |
| Claude Code | **只观察**：hook 上行 + JSONL 扫描，`AskUserQuestion` 未配对即 `needs_attention`；无写入、无回程 | `src/adapters/claude-observer.ts:6-23`；`src/adapters/session-scan.ts:311-333`；`examples/claude-code/README.md:11-14` |
| 会话发现 | **已有且覆盖更广**：Claude / Codex / Cursor / Kimi / GLM / DSH / WorkBuddy / OpenCode / Qwen / Qoder / CodeBuddy | `src/adapters/session-scan.ts:88-110,478,710,752,847` |
| 文本助手入口 | **已有，且已是传输无关的“文本命令入口”**：确定性意图集合、确认卡片、`usage.overview`；HTTP 与 WS 双入口 | `src/assistant-intent.ts:6-19,85-126`；`src/assistant.ts:358,551-568,686-690`；`src/gateway.ts:1438,1472,1501,1730-1744` |
| 通知渠道 | APNs / FCM / HarmonyPush / ntfy / macOS 本地；推送去重 `sha256(eventId+device+fingerprint)`；**无任何 IM 或出站 webhook** | `src/native-push.ts:9-17,133-140`；`src/callbacks.ts:3,16-27` |
| 审批 / 问题回答 | **无回程**：设备 `POST /v1/replies` 只落 `test-inbox` | `src/gateway.ts:1350-1375`；终稿 §6.1 已列为设计目标 |
| 身份与授权 | **已有强设备模型**：六位配对码、token 只存 hash、scope 闭集、对象级 query grant、`agent_grants` 含独立 `steer` 权限与 ≤30 天有效期、派发前复核身份漂移；**主体只有 `device_id`** | `src/security.ts:6-56`；`src/types.ts:138-144`；`src/agent-input.ts:52,117-126,321-323` |
| 远程访问 | 设备 TLS 入口（默认关）、入口白名单、Tailscale Funnel；**无授权临时链接、无文件预览** | `src/device-ingress.ts:5-28`；`docs/08-runbook.md:334-358` |
| 文件 / 图片投递 | **没有**：Activity 只有文本，无上传下载端点，Web 无 md/html 预览 | `src/types.ts:51-67`；`src/gateway.ts` 无 upload 路由 |
| 定时任务 | 只有内部 `setInterval`（派发 tick 2s、用量采样、扫描、音频清扫）；无用户级 cron | `src/agent-input.ts:59`；`src/quota.ts:374-377` |
| 运维 | launchd 自启、备份保留 14 组、preflight；**无 CI、无 release track、无文件长度 gate** | `package.json:13-33`；`src/backup.ts:198,458`；`eslint.config.js:25-32` |
| 测试 | 68 个测试文件、830 个 `it()`、`pnpm gate` 六段；Apple / Android golden tests 共享 fixtures | `vitest.config.ts`；终稿 §1.1 |
| IM 相关既有决策 | 飞书 / Slack / Telegram / 企微 / 钉钉全仓零命中；唯一相邻是入站 generic webhook 作为来源 | `docs/05-open-questions-and-next.md:417` |

结论：**IM 入口不是补一个“远程控制系统”，而是给已有用例接一条新传输与一套新身份来源。** 队列、幂等、授权、推送去重、意图解析都可直接复用。

## 4. 能力登记表

裁决：A 直接借（设计可原样迁移）；B 改造借（要按 Anyvia 的权威与红线改写）；C 不借（重复 / 红线 / 成本 / 飞书专属）。所有 A/B 均为**设计借鉴，自行实现**，不复制对方代码。

### 4.1 IM 入站与交互模型

| # | 能力 | 对方位置 | 本产品现状 | 裁决 | 理由 / 改造点 |
|---|---|---|---|---|---|
| 1 | 两段式入站：轻解析同步 ACK，重活进 per-surface FIFO lane，超时回红卡而非静默丢弃 | `feishu/gateway/inbound_lane.go:236-339,613-626`；`gateway/support.go:14` | 无 IM；WS 设备入口是同步处理 | **B** | IM 平台要求 3s 内 ACK，且事件可能乱序重投。lane 按 surface 串行，保证“文本还在排队而 reaction 先到”不会发生。Anyvia 的 `im-bridge` 必须有同样的 lane |
| 2 | 事件去重：`event_id` 回退 `request_id`，10 分钟窗口 | `inbound_lane.go:19,131-138,216-227` | 命令层有 `request_id` 幂等；传输层无 | **B** | 去重在 bridge 层做，命令层幂等继续保留；两层不能合并 |
| 3 | reply 正在跑的消息 = steer；条件是 binding.TurnID 与实例活跃 turn 精确一致、非 compact、状态 running | `orchestrator/service_reply_auto_steer.go:26-80,127-155` | 已有 `steer_active` 需 `expectedTurnId` 与独立 `steer` 授权（`agent-input.ts:117-126`） | **B** | 映射为“reply → 生成 steer 确认卡 → 用户确认 → `steer(expectedTurnId)`”。语音方案已规定 steer 必须展示待补充正文并确认，IM 不能绕过 |
| 4 | 对 queued 消息点 👍 升级为 steer；`/steerall` 合并整队 | `service_surface_actions.go:492-518` | 已有 `promote`（只调整未派发顺序）与 `steer` | **B** | 改为：👍 = `promote_next`；`/steerall` 不借（一次并入多条与“显示待补充正文并确认”冲突） |
| 5 | 图片暂存到下一条文本；撤回 → cancelled，stop/detach → discarded | `service_surface_actions.go:383-403` | `agent-input` 只接受文本；无附件合同 | **B（延后）** | 前提是先给命令合同增加附件字段与存储；首期 IM 收到图片回复“暂不支持” |
| 6 | 最终回复回到触发消息下；长卡拆主卡 + 续卡，切分保序并对 fenced code 做围栏重开 | `projector.go:428-439`；`projector_final_split.go:18-48,133-165` | 无 | **B** | 结果正文当前截 64KB（`agent-input.ts:312-316`）；IM 侧按平台上限二次切分，续卡 append-only |
| 7 | 旧卡片双层 freshness：`daemon_lifecycle_id` + bot identity generation + `request_revision`；route 变化时主动把旧 owner 卡 patch 成“已失效” | `feishu-card-ui-state-machine.md:756-836` | 队列有 `revision`；Activity 有 read 态；无卡片代次 | **A** | 每张可操作卡片带 `(bridge_generation, surface, object_revision)`；回调不匹配即拒绝并回“已过期，请重发”。这是防止旧按钮改状态的核心 |
| 8 | 卡片回调 surface 解析 fail-closed：先查 `message_id → surface` 映射，才信 payload；gateway、operator、chat 必须全部匹配 | `gateway_runtime_support.go:95-128` | 无 | **A** | 直接作为 bridge 规则 |
| 9 | verbose 四级（quiet / normal / verbose / chatty） | `state/types.go:66-84` | 呈现层已有 summary / full 与敏感标题替换（`presentation.ts:10-15`） | **B** | 首期只做 quiet / normal（过程通知是否推送到 IM）；不引入 reasoning 明细 |
| 10 | 需要用户回来看时 @ 挂在锚点卡而非单发消息；notice 合并进当前卡 | `projector.go:440-453`；`feishu-card-interaction-model.md:270-330` | 无 | **B** | IM 推送 Activity 时合并同一来源的连续 notice，不刷屏 |
| 11 | 菜单 key 带参数（`model_gpt-5.5`），归一化只留字母数字 | `control/feishu_commands_parse.go:61-112` | 无 | **A** | 便宜，且减少手机端打字 |
| 12 | 群聊：@ gate（拿不到 bot open_id 直接不处理）、无 @ 时只由 chat 的 primary gateway 承接、多 bot 共群共享 room workspace | `gateway/support.go:74-115`；`service_routing_claims.go:119-131` | 无群聊概念 | **B（延后）** | 首期私聊；群聊阶段照此设计 gate，primary 由 owner 指定而非自动抢 |
| 13 | 引用/回复的被引内容不在 content 里，必须用 `root_id` / `parent_id` 回查；图文混发在机器人侧是单条 `post` | `feishu-im-message-research.md:51-64,242-250` | 无 | **A** | 平台事实，实现时必须照做 |
| 14 | “只 @ 机器人不说话” = 打开 primary | `inbound_lane.go:481-497` | 无 | **C** | 隐式动作与 Anyvia “不隐式创建 / 不隐式切换”原则冲突 |

### 4.2 出站渲染与平台约束

| # | 能力 | 对方位置 | 本产品现状 | 裁决 | 理由 / 改造点 |
|---|---|---|---|---|---|
| 15 | 卡片 30KB 上限按**真实 envelope**测（同时序列化 create / reply / patch 取最严）；单卡 ≤5 table（实测 `ErrCode 11310`）；兜底按 block 反向丢弃 | `cardtransport/transport.go:14,32-73`；`final_card_markdown.go:9,55-81`；`gateway_runtime.go:421-454` | 无 | **A** | 平台事实与测量方法都借；预算值必须由 Anyvia 自己实测（终稿 §4.3：示例值不算测量） |
| 16 | API 超时纪律：统一 client 构造带默认超时，高风险链路派生更短预算 | `client_timeout.go:10-30` | `native-push` 有超时；无统一构造 | **B** | 作为 `im-transport` 的构造约束 |
| 17 | call broker：按 class + resource 双桶令牌；仅对限流重试；权限缺失按 scope 缓存 3 分钟黑名单 | `callbroker.go:15-26,186-214,274-299` | 无 | **B** | 推送渠道端口（PushSender）层面实现；黑名单命中要在 owner console 可见 |
| 18 | 有 `MessageID` 自动转 patch；回调可同步 inline replace；delete / reaction 对“消息不存在”幂等吞掉 | `projector_operation_builder.go:65-69`；`gateway_runtime.go:125-140,323-378` | 无 | **B** | 队列卡、确认卡用 patch；Activity 推送卡 append-only |
| 19 | second-chance patch：预览重写超时先发 final，后台补 patch 链接 | `turn-diff-frozen-preview-design.md:206-224` | 无 | **C（本期）** | 依赖文件预览能力，先不做 |
| 20 | 流式卡与用户交互不兼容、CardKit 实体 14 天 / 只发一次 | `feishu-card-api-constraints.md:121-149,188-198` | 无 | **A** | 平台事实：Anyvia 首期不用流式卡 |

### 4.3 控制面与 Agent 后端

| # | 能力 | 对方位置 | 本产品现状 | 裁决 | 理由 / 改造点 |
|---|---|---|---|---|---|
| 21 | 审批 / 问题回程：`request.started → 卡 → request.respond`；decision 四值；`request_revision` 防重放；缺 `permissionSuggestions` 时 fail-closed；request gate 期间冻结 `/use` 与自动重绑 | `service_request.go:18-97`；`relay-protocol-spec.md:356-362,823-831`；`remote-surface-state-machine.md:1380-1385` | 无回程；Codex 控制显式拒绝原生审批；终稿 §6.1 定义了 question 回答需指定 question ID、过期与权限核验 | **B（依赖 P7）** | 借“四值 decision、revision 防重放、缺依据不伪造会话授权、gate 期间冻结路由”四条规则。**不借** `acceptForSession` 的默认补全与 `--allow-dangerously-skip-permissions`。首期 IM 不开审批；只推送 needs_attention 并给官方入口链接 |
| 22 | Claude Code headless 驱动：stream-json 双向、`--permission-prompt-tool stdio`、initialize 握手 15s 超时、`--settings` overlay 写自家 state dir、resume 前 cwd fail-closed、换 thread 重启进程、两段式交互工具（assistant `tool_use` + `control_request`）、`result.subtype=error_during_execution` 与 `is_error` 不一致等 8 条黑盒坑 | `app_child_session_claude.go:71-110`；`app_child_settings_claude.go:18-76`；`backend_runtime.go:761-830,884-912`；`docs/draft/claude-cli-blackbox-findings-2026-04-28.md` | Claude 只观察；终稿 P7 要求“第二个真实可写 Agent” | **B** | 这是 P7 最短路径。改造：用 TS 自行实现、默认 permission mode 而非 bypass、只在 owner 登记的专属实例上运行、resume cwd 校验与现有 `workspace_revision` 合并、CLI 版本锁定并重跑协议测试（同语音方案对 codex-cli 的纪律） |
| 23 | Capabilities 九维：`threadsRefresh / turnSteer / threadShellCommand / requestRespond / sessionCatalog / modelCatalog / resumeByThreadID / requiresCWDForResume / vscodeMode`；hello 声明优先，能力只加不减 | `agentproto/wire.go:23-33`；`backend.go:50-111` | 终稿 §4.3 有“有效动作 = 五个交集”与 unsupported/unconfigured/… 六态；无维度命名 | **B** | 把 `resumeByThreadID` / `requiresCWDForResume` / `turnSteer` / `requestRespond` 纳入 connector manifest 的原生能力声明；不借 `vscodeMode` / `threadShellCommand` |
| 24 | queue item 入队即冻结执行参数（dispatch plan、override、plan mode、route mode） | `state/types.go:788-814`；`config-state-storage-guidelines.md` §2.3 | `agent_messages` 冻结 `workspace_revision` 与正文，不冻结模型 / 权限 override | **A** | 命令记录增加冻结的执行参数快照；后续配置变更不影响已排队命令 |
| 25 | pendingRemote / activeRemote 归属顺序固定 `CommandID → initiator → thread`；blank initiator 视为 unknown 不得绕过 | `service_queue_binding.go:332-342` | `native_turn` 绑定 + `lookupTurn` 分页查证（`codex-control.ts:104-124`） | **B** | 已有等价机制；补“空 initiator = unknown”的显式规则到 reconcile |
| 26 | 本地优先 / handoff：观察到本地 UI 在说话就暂停远端队列，本地 turn 完成后 800ms handoff，两态都有 watchdog | `service_dispatch_core.go:99-137`；`service.go:234-235` | 语音方案明确只用 owner 专属实例，不接管外部在途会话；共享实例需“原子 idle-start 或跨进程协调器” | **B（延后）** | `local.interaction.observed` 正是那个协调信号。仅在决定支持共享实例时借；当前 C 语义 |
| 27 | autowhip（模型未说收工口令就自动推它继续） | `remote-surface-state-machine.md:1474-1502` | 红线：不自建 tool loop、不代答 | **C** | 与红线冲突 |
| 28 | transport degraded：队列溢出不丢事件而断链降级；保留 attachment / selected thread / queued item，fail 当前 running item，发单条结构化 notice；overload 断链不误 detach | `relay-backpressure-hardening-design.md` §7.3 | 已有 WS payload / 发送缓冲上限与慢连接断开恢复（终稿 §4.3） | **B** | 补一条规则：慢连接断开只清连接态，不清授权、队列与绑定 |
| 29 | durable store 载入失败进入 read-only degraded；不造空 store、不 materialize 假状态、修复后重启退出 | `app_persisted_state.go:21-52` | SQLite + preflight 完整性检查 + 备份验证（`preflight.ts:405-460`；`backup.ts:458`） | **C** | 已有更完整的机制；原则一致，无增量 |
| 30 | 本地 MCP tool listener：agent 执行中主动把文件 / 图片 / 视频发回 IM；loopback + bearer（0600 随机 token）+ `caller_instance_id` 反推当前 turn 的 surface；**agent 不能指定收件人** | `tool_service.go:21-27,114-139,419-471` | 无文件投递、无产物回传 | **B（延后）** | 需要先有“附件 / 产物”契约（存储、大小、TTL、授权）。借三条边界：只 loopback、收件人由网关按发起 turn 反推、扩展名白名单。同时可服务手机 App，不只 IM |
| 31 | managed headless pool：min-idle 预热、复用时 retarget cwd、闲置不回收而保活刷新 catalog | `app_headless_pool.go:56-205` | 专属实例由 owner 登记，网关不拉起进程 | **C（本期）** | 与“网关不自动启动生产实例”边界冲突；P7 后若网关托管 Claude 进程再议 |
| 32 | Claude 会话目录：cwd 逐字符非字母数字替 `-`、超 80 字符截断加 hash；标题只读文件头尾各 64KB | `claudesessionstore/store.go:18,272-296,309-341` | `session-scan.ts` 已解析 Claude JSONL 与标题 | **C** | 已覆盖；仅作为核对项：确认本产品扫描器对超长 cwd 目录名的处理与官方一致 |

### 4.4 远程访问、运维与工程纪律

| # | 能力 | 对方位置 | 本产品现状 | 裁决 | 理由 / 改造点 |
|---|---|---|---|---|---|
| 33 | 授权临时链接：`/g/<grantID>/?t=<token>` 首访换 HttpOnly / SameSite / 路径限定 cookie 后 302 去 token；**不做 first-GET 烧 token**（IM 与浏览器会预取）；link 600s / session 1800s / listener idle 12h 三层 TTL；反代目标必须 loopback 且路径 allowlist | `externalaccess/service.go:186,295,359-381`；`authenticated-external-access-foundation-design.md` §1.1 | 无临时链接 | **B（延后）** | 与 #30 同期；借链接与 cookie 交换设计。隧道走已有 Tailscale |
| 34 | 内嵌 cloudflared quick tunnel | `externalaccess/cloudflaredembed/` | Tailscale Funnel 已用 | **C** | 09-07 评估已定：不新造隧道产品 |
| 35 | cron 用飞书多维表格当配置表；owner-bound；并发上限直接 skipped 不补跑；写回目标启动时冻结 | `cronruntime/model.go`；`cron-bitable-scheduler-design.md` | 无用户级 cron，需求未立项 | **C** | 飞书专属配置面；若立项用网关自有表 + owner console。只记一条设计原则：达到并发上限记 skipped 不排队 |
| 36 | release track（production / beta / alpha / dev-latest 滚动）；tracker issue 关单触发发布；checksums 合并后重算并回查；installer first-install / upgrade 双 fixture smoke | `release-roadmap-workflow.md:70-150`；`release-readiness.sh:158-191`；`release.yml:221-399` | 无 CI、无 track；终稿 §9.2 要求不可变发行记录 | **B** | 进 P8：track 语义、发行记录、checksum 回查、安装 / 升级 lifecycle smoke。不借 GitHub Issue tracker 触发 |
| 37 | self-upgrade：helper shim 独立进程 stop → 替换 → start → 健康观察 → 自动回滚；备份 live binary + config | `local-self-upgrade-flow.md` | launchd + pnpm 部署 | **C（本期）** | 单机 daemon 二进制升级不是当前产品面 |
| 38 | 保留凭据的安装迁移：重跑 install 只回填未指定项，空值不覆盖既有 AppID / Secret；install-state 剥掉可派生字段 | `install/service.go:184,279,333`；`install/state.go:56-76` | `pnpm env:init` 与 `.env` | **A** | 原则直接进 runbook / preflight：任何配置写入不得清空既有凭据；状态文件不存可派生路径 |
| 39 | 状态机 guardrail：canonical doc + 按“逻辑载体”触发 + dead / half-dead 审计清单 + `待讨论取舍` 固定末节 + “attach 成功但无有效下一步不得提交”的 validation floor | `.codex/skills/remote-state-machine-guardrail/SKILL.md:12-74` | 无；IM 卡片状态机正需要 | **A** | 作为 IM 入口 canonical doc 的固定结构与提交前审计清单；不引入其 skill 文件 |
| 40 | 任务分级 tiny / state-light / full；输出防爆阈值制；截断后不原样重试 | `AGENTS.md:16-25,91-128` | 全局 CLAUDE.md 已有大部分纪律 | **B** | 只把“state-light：触碰状态机载体但不改持久化 / 协议时的最小必做清单”作为项目规则候选；其余重复 |
| 41 | 文档生命周期五目录 + `Type / Updated / Summary` 头 + obsoleted 必须 `Superseded By` + 脚本校验 | `docs/README.md:36-70`；`scripts/check/docs-conventions.sh` | `docs/README.md` 已区分现行 / 历史，无头信息与脚本 | **B** | 只加头信息与一条校验脚本；不搬目录 |
| 42 | 文件长度 gate（业务 ≤1000 行）+ 拆分质量审计（识别“为过线最小挪动”） | `scripts/check/go-file-length.sh:27-43`；`file-length-split-audit-2026-04.md` | 无；`gateway.ts` 3,897 行、`web/app.js` 2,660 行 | **B** | 配合终稿 P3 拆分：先对新文件启用 `max-lines`，存量按拆分计划豁免并记录 |

未登记但已核过、判为 C 的项：Issue 单一持久化 / `issuectl` / verifier / doc-sync（与 OctoWorkFlow 的 plan / review / 验收流程重复，且绑定 GitHub Issue）；pre-commit tree-hash 凭证 + safe-push（OctoWorkFlow 已有 HEAD + `git-diff-v1` 指纹门禁）；VS Code managed shim；扫码建应用与权限导入 JSON（首期手填 App ID / Secret；owner console 阶段再评估）；singleturn 视觉辅助；OpenCode / ACP。

## 5. 红线（评估与实施均不得越过）

1. **不复制对方代码、不引其 runtime、不搬其文档原文。** 对方无 license。
2. **IM 不是新的调用方类型。** 只有 Device / Owner / Connector 三种契约（终稿 §3.1）；IM 用户是 Device，bot 配置是 Owner 操作，IM 不能持 owner token，也不能成为 Connector。
3. **不代答审批、不自建 tool loop、不隐式创建或切换会话。** `approvalPolicy: never` 与拒绝原生反向审批不因 IM 入口放松；autowhip、“只 @ 就切 primary”不借。
4. **服务端每次重验。** 卡片按钮、reaction、reply 都只是意图；grant、绑定代际、`expectedTurnId`、幂等键在网关重验，客户端隐藏入口不算授权。
5. **默认设备私有语义不变。** IM surface 只能看到自己提交的命令正文与授权范围内的任务；跨端共享正文按终稿 §7.2 另提 grant。
6. **不把 IM 弱认证当强认证。** 弱认证回发仍只进 `test-inbox`；IM 用户必须走配对码绑定成设备身份才能续问。
7. **不新造隧道、不代存订阅凭据、不为 IM 单独起模型网关**（沿用 09-07 评估红线）。
8. **平台预算必须实测**，对方的 30KB / 5 table / 50ms 只是起点。

## 6. 第一刀：IM 作为 Surface 家族的一员

### 6.1 定位

- **家族**：`im`，首个实现 `im.feishu`；profile 为 companion（手机上继续工作），同步模式为**受限投影**（服务端裁剪摘要，不下发完整敏感数据）。
- **运行位置**：网关进程内的 `im-bridge` 模块（内置 Surface bridge），不是独立 App，也不是 Connector。它在网关侧代表一个远端设备，因此走 Device API 语义，但通过进程内端口调用用例，不自调 HTTP（终稿 §3.1 允许内置适配器走进程内端口）。
- **身份**：每个 `(bot app_id, chat scope)` 是一个 DeviceInstallation（product `im.feishu`，surface id `feishu:<bot>:<user|chat>:<scope_id>`）。IM 用户首次私聊得到“请在 owner console 批准配对码”提示，走现有六位配对码与 token hash；grant 由 owner 按项目授予，含独立 `steer`。
- **不做**：owner 操作（配对批准、grant、来源配置）不进 IM；群聊、审批回程、文件回传、图片输入首期不做。

### 6.2 分层

```text
im-transport/feishu   SDK 边界：长连接订阅、事件解析、出站（超时纪律、call broker、幂等删除/reaction）
im-bridge             surface 身份与代际、去重、per-surface FIFO lane、Action 映射、卡片 freshness、投影裁剪
用例（已有）          assistant（tasks/usage/activities/confirm）· agent-input（catalog/submit/promote/cancel/steer）· activities（read/dismiss）
通知输出端口（已有）  PushSender 新增 channel `im`，去重复用 notification_id 表
```

`im-transport` 只知道飞书；`im-bridge` 只知道 Surface 合同与 Action；用例不知道 IM。换 Slack / 企微 / Telegram 只加一个 transport。

### 6.3 动作映射（首期）

| IM 动作 | 映射到已有用例 | 备注 |
|---|---|---|
| 私聊纯文本（非命令） | 当前已绑定会话 → `submit(session_append)`；未绑定 → 回“先 /use 选会话” | 不隐式新建 |
| `/tasks` `/attention` `/history` `/usage` `/unread` | assistant 意图 `tasks.*` / `usage.overview` / `activities.unread` | 文本回复或简卡 |
| `/projects` `/use` | `agent-input catalog` → 选择卡 → 绑定 surface 到会话 | 选择卡带 `picker_revision`，过期即拒 |
| `/new <project>` | `submit(project_new)`，provisional 会话 ID 立即绑定 | 同语音方案 |
| `/queue` | 会话队列卡（每项：撤回、优先） | 只显示本设备提交的命令 |
| 👍 queued 消息 | `promote_next` | 与对方“👍=steer”不同，按 Anyvia 语义 |
| reply 正在跑的消息 | 生成 steer 确认卡（展示待补充正文）→ 确认 → `steer(expectedTurnId)` | 需 `steer` grant |
| 撤回自己的消息 | `cancel` 对应 queued 命令 | 已派发则提示不可撤 |
| `/stop` | 回“未支持”（interrupt 未实现，终稿 §7.1） | 不伪造 |
| Activity 推送卡按钮 | `activity.mark_read` / `dismiss` | `reply:create` 仍只进 test-inbox |
| needs_attention（含 Claude 问题 / 审批） | 推送卡 + 官方入口 handoff 链接 | 不回答、不批准 |

### 6.4 阶段与验收

| 阶段 | 内容 | 可判定验收 | 与终稿 P 序关系 |
|---|---|---|---|
| I0 合同 | IM Surface manifest（能力子集：`activity.view` `quota.view` `tasks.read` `sessions.read` `input.submit` `input.promote/cancel/steer`）；Action 映射；卡片代际与回调 fail-closed 规则；去重与 lane 语义；canonical doc 采用 #39 的结构 | 文档过状态机审计清单：每个阻塞态有逃生口，无“绑定成功却无有效下一步” | P1 后即可，不改 AgentInput |
| I1 私聊只读 | transport + bridge；配对；`/tasks` `/usage` `/unread`；Activity 推送 channel `im`；卡片 read / dismiss | 未配对用户只能看到配对提示；推送去重与撤权收敛；旧卡片按钮被拒；限流与权限缺失可见 | 与 P3 并行 |
| I2 续问 | catalog / use / new / submit / queue / promote / cancel / steer 确认卡 | 幂等重放、provisional 会话连续提交、`delivery_unknown` 冻结时 IM 显示原因且不能重发、撤权后队列不沿用旧授权、`expectedTurnId` 变化保持队列 | **P2 之后**（否则 bridge 又绑 Codex 字段） |
| I3 产物与预览 | 附件 / 产物契约；本地 MCP 回传（#30）；授权临时链接（#33） | 收件人只能由发起 turn 反推；链接 TTL 与 cookie 交换负例；预取不烧 token | 新契约变更，独立提案 |
| I4 群聊与多 bot | @ gate、primary 由 owner 指定、room workspace 独占 | 两个 bot 同群不抢工作区；无 @ 只 primary 承接；bot open_id 不可得时不处理 | I1 稳定后 |
| I5 审批回程 | 四值 decision、revision 防重放、gate 期间冻结路由 | 依赖 Claude 受控写入（P7）与 question 契约 | P7 之后 |

每阶段的负向用例与终稿 §9.3 场景合并，不另建测试集。IM mock 按对方原则做：mock 是状态机、用真实 SDK 类型 + 注入函数打桩，不写静态脚本。

### 6.5 技术选型与待核对

- 飞书 SDK 拟用官方 Node SDK（`@larksuiteoapi/node-sdk`，长连接模式）。**版本与许可证本轮未核对**，实施前必须核对并锁定。
- 首期 bot 凭据由 owner 在 `.env` / owner console 手填；扫码建应用与权限只读检查列为 I4 之后的候选。
- 卡片 JSON 版本、30KB 上限、table 上限、频控颗粒度以实施时实测为准。

## 7. 对 P7（Claude 受控写入）的补充建议

不属于 IM 入口，但对方是最接近的参考：

1. 驱动方式：`--print` + stream-json 双向 + `--permission-prompt-tool stdio` + initialize 握手超时；**不用** `--allow-dangerously-skip-permissions`。
2. 隔离：profile 与 settings overlay 写进网关自己的 state 目录（0600、内容 hash 命名），启动前清空注入 env；不写 `~/.claude`。
3. resume：以 transcript 记录的 cwd 与本产品 `workspace_revision` 双重校验，不一致 fail-closed；换会话 = 重启子进程。
4. 事件映射：交互工具是两段式（assistant `tool_use` 先到，`control_request` 后到）；`ExitPlanMode` 的 plan 正文不在 control bridge 里；`result` 终态不能只看一位；工具真实结果在 `user.tool_result`。
5. 版本纪律：锁定 CLI 版本，升级重跑协议测试（同语音方案对 `codex-cli 0.153.3` 的做法）。
6. 首期能力声明：`sessions.read`、`input.append`、`requestRespond=false`、`turnSteer` 待单独验证（对方文档与代码不一致）。

## 8. 不借清单

autowhip；“只 @ 即切 primary”；`/steerall`；`acceptForSession` 默认补全与 bypass permissions；内嵌 cloudflared；飞书 bitable cron；self-upgrade shim；managed headless pool（本期）；VS Code managed shim；扫码建应用（本期）；GitHub Issue 单一持久化与 `issuectl` / verifier / doc-sync；tree-hash 凭证 safe-push；Claude 会话目录扫描（已有）；durable JSON store（已有 SQLite + preflight）；OpenCode / ACP；singleturn 视觉辅助；second-chance patch（本期）。

## 9. 本次评估的边界

- 对方仓库读取覆盖：架构 / 开发者 / 用户手册 / 文档索引全文；飞书适配、核心状态机与协议、后端适配、daemon 与运维、工程化五个模块由子代理按目标模块深读并给出 file:line；未逐行审计 16.8 万行。
- 本产品现状由子代理对当前工作树读取，行号对应本次快照；`src/agent-input.ts` 含未提交改动，后续以符号复查。
- 未运行对方二进制、未接真实飞书应用、未运行本产品网关；所有平台数值均为对方记录，不是本产品实测。
- 本文不激活任何实施授权；I0–I5 与 P7 补充需按终稿与当次授权另行采纳。
