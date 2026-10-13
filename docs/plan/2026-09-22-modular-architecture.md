# Anyvia 多 Agent、多设备模块化架构设计

> 历史方案：已由 [2026-09-22 架构合并终稿](../review/2026-09-22-architecture-consolidated-final.md) 替代。后续实施以终稿为准；本页保留原始提案，不作为当前状态证明。

日期：2026-09-22（同日第二稿，重组第一稿并补设备矩阵、路径映射、接口草图与贡献流程）。状态：**架构设计，未实施，未替换现行契约**。

检查基线：主仓 HEAD `251f7134dd29623b29090979e996958b108d069f` 的本地工作树。开始时已有未提交改动 `surfaces/linux/display/src/app/main.cpp`、`surfaces/linux/display/src/audio/MusicPlayer.cpp` 与未跟踪 `surfaces/mobile/harmonyos/.idea/`，均不属本次。本次没有运行网关、Agent、构建、门禁或设备操作；所有"已验/未验"沿用已有文档记录。

## 0. 一页结论

**形态**：模块化单体网关 + 独立版本的协议包 + 每种语言一个 SDK + 每个平台家族一个 Surface Kit + 可独立发布的 App/固件 + 按职责拆分的 Agent Connector。不拆微服务，不换 UI 引擎，不重写任何已能用的设备。

**四条边界规则**（后面所有设计都是这四条的展开）：

1. **协议是产品，不是源码副产物。** 网关、SDK、第三方客户端都只依赖 `protocol/` 发布物和 conformance 测试；不导入网关源码。
2. **网关只认三种调用方：Device、Owner、Connector。** 每种一个 API 面、一种凭据、一套授权投影；业务模块通过 port 接口工作，不知道 WebSocket、SQLite、Codex 或某块板。
3. **前端分三层：SDK（协议行为）→ Kit（同家族可复用的功能与组件）→ App/固件（体验与硬件）。** 同一语言的 SDK 只有一份；跨语言的多份实现共用同一组行为场景测试。
4. **Agent 按能力子集接入。** 只读用量、只读任务、精确会话续问是三条独立能力线；新增一个来源只加 connector 目录和 fixtures，不改网关路由、不改客户端。

**用户列出的每个平台都有去向**，见 §5.3 矩阵。归属只有三类：官方 Kit 上的 App、官方 Kit 上的固件产品、只实现协议的独立工程（含桥接）。

## 1. 现状诊断（源码证据）

### 1.1 已做对、必须保留的基础

- [协议目录](../contracts/README.md)：Draft 2020-12 JSON Schema、`1.0.0/1.1.0` 闭集与 `1.2.0` 增量合同、语义校验（`uniqueBy`、`keysetEqualsTargets`）、跨平台 golden fixtures（`surfaces/mobile/shared/fixtures`）。
- 服务端权威已经成形：[authorization.ts](../../src/authorization.ts) 对象授权、[presentation.ts](../../src/presentation.ts) 呈现裁剪、[sync.ts](../../src/sync.ts) 一致快照/增量/水位/游标失效、[source-observations.ts](../../src/source-observations.ts) 来源事实与健康分离、[usage-facts.ts](../../src/usage-facts.ts) 的 unknown/stale/conflict 语义、[agent-input.ts](../../src/agent-input.ts) 的持久化队列、幂等与原生会话绑定。
- 各端已有可抽取的"协议层雏形"：Swift `OctoCore`（Endpoint/Credentials/SyncCache/UsageBoard/DisplayAmbient/Assistant）、Android `:core`（SurfaceClient/SyncCache/CredentialVault/DeviceEndpoint/AssistantTransport）、ArkTS `model/`（SurfaceClient/SyncCache/CredentialVault/GT3Bridge）、Linux C++ `session/` + `sync/`（GatewaySession/Recovery/StagingStore/UsageBoard）、C `firmware/shared/octo_assistant`。
- 已有证据分级习惯（软件门禁 / 自有模拟器 / 真机分开记录）。这是开源后最有价值的规范之一，应制度化而不是丢掉。

### 1.2 混乱的六个来源

| # | 现象 | 证据 | 后果 |
|---|---|---|---|
| 1 | 网关入口即业务装配 | `src/gateway.ts` 3,897 行：HTTP/WS 路由、身份、服务装配（约 593–624 行 new AgentInput/Assistant/UsageFacts/ConsistentSync/NativePush）、语音、配额、来源扫描、控制请求、静态托管 `../web/`（约 3370–3415 行） | 改任何一端都要读整个文件；gateway-only 部署仍依赖 Web 目录 |
| 2 | 领域服务直接持有数据库 | `store.ts` 1,991 行；AgentInput、SourceObservations、UsageFacts、ConsistentSync 各自建表/直连 `store.database` | 无法给单个模块做测试替身；迁移和事务边界靠约定 |
| 3 | 来源支持是中心化的 if/else | `adapters/session-scan.ts` 1,203 行扫描 Claude/Codex/Cursor/Kimi/GLM/Grok/DSH/CodeBuddy/WorkBuddy/OpenCode/Qwen/Qoder；通用 `AgentControl` 接口定义在 `adapters/codex-control.ts`；`AgentInput` 默认工厂创建 `CodexControl` | 新增 Agent 要改中心代码；"能扫描"和"能续问"被混为一谈 |
| 4 | `adapters/` 同时装来源、输出端和通知 | `codex-*`、`claude-observer`、`session-*`（来源）与 `mac-surface`、`mac-notifier`、`ntfy`（输出端/通知）并列 | 方向相反的东西共用一个概念名 |
| 5 | 客户端协议行为与应用状态揉在一起 | `web/app.js` 2,660 行单文件；Apple `App/SurfaceStore.swift` 472 行兼身份/网络/同步/输入/UI 状态；Android `Display*.kt` 12 个文件都放在 `:app` 主源码集靠 flavor 分开 | 同家族第二个 App 只能复制；跨端行为不一致无法用测试发现 |
| 6 | 仓库形态未给制品留位置 | 根目录 `build-device/`（320 MB，Tab5 产物）、`artifacts/`（2 GB）、`backups/` 386 MB、`data/` 149 MB 与源码并列（均 gitignored）；`surfaces/HuaWei_GT3` 与 `surfaces/linux/display` 层级不一；`docs/` 编号文件 01–22 与 `plan/`、`review/` 并存；`experiments/` 含 ipad2-monitor、watch-lite；无根级 `LICENSE`、`CONTRIBUTING.md`、`.github/` | 贡献者不知道从哪进；清理时容易误删有用制品 |

### 1.3 与用户清单核对后的两个空档

- **Windows**：主仓没有独立 Windows 工程。`~/WorkSpace/OctoDesk*` 是 Electron 产品但属另一项目，不并入。本方案把 Windows 归为 workspace profile，先由 Web/PWA 承担；若已有其他目录的 Windows 源码，登记后再归类（见 §10）。
- **macOS**：主仓有 [mac-surface.ts](../../src/adapters/mac-surface.ts) 通知客户端和 Web；`Package.swift` 声明支持 macOS 13 但没有 macOS App target。方案将通知客户端移出网关成为独立 App，并给 Swift 家族预留 macOS target。

## 2. 目标架构总图

```text
 Codex · Claude Code · Cursor · Kimi/GLM/Qwen/… 本机会话 · CodexBar · 自建/云端 Agent
        │ 官方 API / hook / 受控原生协议 / 本地文件观察 / webhook
 ┌──────┴──────────────────────────────────────────────────────────────┐
 │ connectors/*          每个来源一个目录：manifest + 能力子集 + fixtures │
 │ bridges/host-runner   跨机器时从 Agent 所在机器出站连接网关            │
 └──────┬──────────────────────────────────────────────────────────────┘
        │ Connector API（connector 凭据；上报事实 / 领取命令 / 回执）
 ┌──────┴──────────────────────────────────────────────────────────────┐
 │ gateway/  模块化单体，一个进程、一个 SQLite 目录                       │
 │   identity+grants · sources+sessions · usage · activities+routing     │
 │   commands+receipts · sync · assistant · notifications · ops          │
 │   ports ← storage(sqlite) · notifiers(apns/fcm/harmony/ntfy) · clock  │
 └──────┬───────────────────────────────┬──────────────────────────────┘
        │ Device API（设备凭据）          │ Owner API（loopback / 强认证）
 ┌──────┴───────────────┐        ┌──────┴────────────┐
 │ protocol/  schema · OpenAPI · WS 目录 · fixtures · conformance       │
 └──────┬───────────────────────────────────────────────────────────────┘
        │
 sdks/  typescript · swift · kotlin · arkts · c · cpp     （协议行为，无 UI）
        │
 surface-kits/  web · apple · android · harmony · qt · lvgl （同家族功能与组件）
        │
 apps/ + firmware/products/           独立协议实现 / bridge
 Web · Owner Console · iOS · iPadOS · watchOS · macOS   GT3 Lite · 圆屏 bridge
 Android 手机/平板 · 智慧屏 · Wear OS · Harmony 手机/平板   Aindle/Kindle/Q10/BOOX
 Linux 智慧屏 · Tab5 · AI Passport                          第三方设备
```

### 2.1 权威归属（谁说了算）

| 事实 | 权威 | 其他方能做什么 |
|---|---|---|
| 原生会话、轮次、执行结果、工具与原生审批 | Agent 原生宿主 | Connector 翻译并保留 native ID；网关与客户端只展示 |
| 设备身份、可见对象范围、项目控制授权、Activity 读态、待发队列、已知回执 | 网关 | 客户端提交意图；Connector 报告结果 |
| 来源能力与健康 | Connector 声明、网关记录 | 客户端按能力交集禁用动作，不能自行推断 |
| 本地草稿、显示偏好、交互状态、受限缓存 | 客户端 | 不能把"打开页面"当已读、"点击"当已执行 |

概念不合并：`Activity` 是注意力事项；`SourceObservation` 是源端事实；`Session` 是原生上下文映射；`Turn` 是源端轮次；`Command` 是用户意图与投递过程。允许增加展示用 `TaskView` 投影，但它不是执行引擎。

### 2.2 依赖规则（可被 lint/CI 检查）

```text
protocol      → 不依赖任何产品代码
sdks/*        → protocol
surface-kits/*→ 同语言 sdk + 平台 UI 框架
apps/*, firmware/products/* → kit（或直接 sdk）；不能被 sdk/kit 反向依赖
gateway 领域模块 → 自己声明的 ports；不依赖 ws/http/sqlite/厂商 connector/板型
connectors/*  → protocol 的 Connector 合同；无 DB 直访
bridges/*     → sdk + connector 合同
firmware BSP  → 不依赖业务；产品入口装配 BSP + 协议 + 渲染器
```

## 3. 网关：模块化单体

### 3.1 模块划分与现有代码归位

| 模块 | 职责 | 现有代码 | 主要 port |
|---|---|---|---|
| `identity` | 设备/owner/connector 身份、配对、token、撤销、父子绑定 | `store.ts` 设备部分、`security.ts`、`surface-read-grant.ts`、`device-relay.ts` | `IdentityRepo`, `Clock` |
| `grants` | query grant、scope、呈现上限、对象授权投影 | `authorization.ts`、`presentation.ts`、`visibility.ts` | `GrantRepo` |
| `sources` | 来源实例、健康、SourceObservation、Session/Turn 映射 | `source-observations.ts`、`adapters/source-ingestion.ts` | `SourceRepo`, `ConnectorRegistry` |
| `usage` | UsageFact 去重、冲突、新鲜度、窗口语义 | `usage-facts.ts`、`quota.ts` | `UsageRepo` |
| `activities` | Activity 生命周期、路由、读态、注意力桥接 | `activity-service.ts`、`routing.ts`、`events.ts`、`callbacks.ts` | `ActivityRepo`, `EventJournal` |
| `commands` | 用户输入命令、队列、幂等、投递状态、回执、reconcile | `agent-input.ts`、`adapters/codex-control.ts` 的通用接口部分 | `CommandOutbox`, `ConnectorRegistry` |
| `sync` | 一致快照/增量、cursor、裁剪 | `sync.ts`、`sync-cache.ts`（后者应迁到 TS SDK） | `SyncRepo` |
| `assistant` | 文本/语音助手、意图、确认 | `assistant*.ts`、`stt.ts`、`voice-reference-client.ts` | `LlmPort`, `SttPort` |
| `notifications` | 推送尝试、去重、策略 | `native-push.ts`、`adapters/ntfy.ts`、`adapters/mac-notifier.ts`（后者改为独立 App） | `PushSender` |
| `ops` | 备份、preflight、配置、日志脱敏、本地环境 | `backup.ts`、`preflight.ts`、`config.ts`、`redact.ts`、`local-env.ts`、`private-fs.ts` | — |
| `api/` | 解析、认证、调用模块、输出；分 device/owner/connector 三组路由 | 从 `gateway.ts` 拆出 | — |
| `composition/` | 装配 SQLite、connectors、notifiers、clock，启动监听 | `index.ts` + `gateway.ts` 构造段 | — |

原则：先抽 `api/` 路由与 `composition/`，再逐模块引入 repository port；SQLite 保持单 writer、单文件，但表按模块归属并各自迁移。跨模块写入用 unit-of-work 一次提交，不为抽象牺牲现有 Activity/Event/Sync 的原子更新。

### 3.2 三个 API 面

| 面 | 调用方 | 内容 | 暴露 |
|---|---|---|---|
| Device API | 设备凭据 | 配对请求、授权投影、`/v2/sync/*`、`/v2/usage`、`/v2/source-observations` 读、能力查询、受权命令（agent-input）、助手 | 可公网（TLS 后） |
| Owner API | owner 凭据 | 配对批准、grant、来源配置、诊断、备份恢复、管理面 | loopback 或强认证 |
| Connector API | connector 凭据（绑定 connector/host/instance） | 事实上报、心跳、命令领取、回执 | loopback / bridge 出站 |

现有 `/v1`、`/v2` 路径与 `1.0/1.1/1.2` 版本轴**原样保留**；新面只是把已有路由按调用方归组，并补一个经认证的能力查询。握手版本、资源 schema 版本、HTTP 路径版本是三个轴，不合并。

### 3.3 两种安装形态

- `gateway-only`：不含 Web，可在干净目录启动、服务、升级；schema 与配置模板打进包内，不从源码 `docs/` 相对读取。
- `gateway + official web bundle`：同源托管官方 Web，可选。

独立 Web 部署要有显式 gateway URL、允许来源、WS Origin 校验与静态版本管理；owner 管理面是独立入口，普通 Surface 不持 owner token。

## 4. Agent Connector：按能力子集接入

### 4.1 合同草图（放在 `protocol/connector/`，TS 只是参考实现）

```ts
interface ConnectorManifest {
  id: string;                      // "codex", "claude-code", "local-sessions.kimi"
  version: string;
  provides: Array<"discovery"|"tasks"|"usage"|"sessions"|"input"|"handoff"|"question">;
  identity: { source_id: string; host_id: string; instance_id: string; account_ref?: string };
  formats?: { native_versions: string[] };   // 声明兼容的原生版本/文件格式
}
interface Discovery   { probe(): Promise<{ health: SourceHealth; native_version?: string }> }
interface TaskReader  { list(): Promise<ObservationInput[]>; watch?(cb): Unsubscribe }
interface UsageReader { read(): Promise<UsageFactInput[]> }
interface SessionReader { listSessions(): Promise<NativeSessionRef[]>; readTurns(ref, opts): Promise<NativeTurn[]> }
interface InputWriter {
  capabilities(ref): Promise<Set<"project_new"|"session_append"|"enqueue_tail"|"promote_next"|"steer_active">>;
  send(cmd: Command): Promise<Receipt>;      // 返回原生 turn/receipt，不推断成功
}
interface Handoff     { url(ref): string | null }
interface QuestionResponder { answer(questionRef, answer): Promise<Receipt> }   // 圆屏已有 Claude 问题回程
```

单个集成实现其中任意子集即可合并；observe-only 是合法贡献。网关 `ConnectorRegistry` 按 manifest 注册，`commands` 模块按 `capabilities()` 交集决定可用动作，客户端只显示网关给出的动作集合。

### 4.2 现有来源代码的归位

| 现有 | 目标 | 能力子集 |
|---|---|---|
| `adapters/codex-observer.ts` + `codex-read-transport.ts` + `codex-control.ts` | `connectors/codex/` | discovery, tasks, sessions, input |
| `adapters/claude-observer.ts` + `examples/claude-code/hooks` | `connectors/claude-code/` | tasks（hook）；question 待圆屏 bridge 迁入后补 |
| `adapters/session-scan.ts` + `session-local.ts` + `session-tokens.ts` | `connectors/local-sessions/` 公共框架 + `providers/{claude,codex,cursor,kimi,glm,grok,dsh,codebuddy,workbuddy,opencode,qwen,qoder}/` 各一个解析器与 fixtures | tasks, usage(token_count) |
| CodexBar CLI 读取（`quota.ts` 内） | `connectors/codexbar-usage/` | usage(used_percent) |
| `adapters/agent-hooks.ts`、`/v2/source-observations` 写入 | `connectors/generic-webhook/` | tasks |
| Aindle `/v2/aindle/usage` | `connectors/aindle-usage/` | usage |
| `adapters/mac-surface.ts`、`mac-notifier.ts`、`mac-notification-session.ts` | `apps/mac-notifier/`（独立客户端，走 Device API） | 不是 connector |
| `adapters/ntfy.ts` | `gateway/notifications/ntfy` 或 `notifiers/ntfy` | 通知渠道，不是 Surface |

**通用 `AgentControl` 接口从 `codex-control.ts` 移到中立模块**是解耦 Codex 的第一刀；`AgentInput` 默认工厂改为按 registry 解析。

### 4.3 三条能力线的最小接入要求

| 能力线 | 用户看到 | connector 至少实现 | 网关保证 |
|---|---|---|---|
| 用量 | 订阅百分比 / 滚动 token | `UsageReader` + manifest 里的 window/metric 语义 | 主键 provider/account/window/metric，冲突标记不相加，stale/unknown 不归零 |
| 任务查看 | 来源任务列表、状态、父子会话 | `TaskReader`（hook、扫描或 API 任一） | 新鲜期、健康与最后状态分离、对象授权过滤 |
| 继续提问 | 在精确会话上 append/queue/promote/steer，或跳转官方入口 | `SessionReader` + `InputWriter`（或仅 `Handoff`） | 幂等、outbox、投递状态与原生状态分离、授权/绑定 revision 出队复查 |

继续提问链路保持第一稿定义：任务页选精确会话 → 查绑定允许动作 → 本地草稿+request_id → 网关校验身份/项目/binding revision/幂等 → 持久化 command → 会话队列 → 出队复查 → Connector 转交 → 记录原生 turn/receipt → 各端显示同一回执。投递状态 `accepted/queued/dispatching/delivered/rejected/cancelled/expired/delivery_unknown` 与原生运行状态 `running/completed/failed/interrupted/unknown` 分开保存。现有只读的 Codex 新会话配置不在整理中静默变可写。

### 4.4 接入策略顺序

官方 API/SDK/hook → 受控原生会话协议 → 本地日志/SQLite 只读解析（标记格式兼容范围与健康）。MCP、A2A 作为 connector 的实现方式，不替代设备授权与命令回执。跨机器用 `bridges/host-runner` 出站连接，bridge 身份与 Surface 身份分开授权。

## 5. 前端框架：协议一致、家族共享、产品自主

### 5.1 三层

| 层 | 负责 | 不负责 | 每种语言 |
|---|---|---|---|
| SDK | DTO、认证请求、协商、分页同步与水位、失效清理、命令回执与幂等、错误模型；通过 `Transport/CredentialStore/Clock/CacheStore` 端口工作 | 布局、导航、读网关 DB、碰 Agent 私有文件 | 一份，跨平台共用（Swift 同时服务 iOS/iPadOS/watchOS/macOS） |
| Surface Kit | 用量列表、来源任务、会话详情、输入区、队列、配对、设置等 feature 状态与组件；统一 unknown/stale/denied 表达；design tokens 落地 | 页面组合、硬件 | 按 UI 框架一份（SwiftUI、Compose、ArkUI、Qt、LVGL、Web） |
| App / 固件产品 | 页面组合、生命周期、触摸/按键/旋钮、麦克风、通知、媒体、打包签名 | 重写协议行为 | 每个产品一个 |

天气、相册、音乐、锁屏媒体属于可选环境模块（`kit/extras`），不进入 SDK，也不成为所有设备必装依赖。

### 5.2 五个体验 profile（布局配置，不是权限）

`workspace`（桌面/Web）、`companion`（手机/平板）、`glance`（手表/极小屏）、`ambient`（智慧屏/桌面终端）、`projection`（墨水屏、旧设备、图片屏、外部 bridge）。profile 再叠加输入（touch/buttons/crown/PTT）、形状（圆/方、逻辑宽度、字体缩放）、资源（内存、后台、直连/bridge）。权限由网关 grant 决定，不由屏幕大小或 OS 推断；同一硬件可跑不同 profile 并用不同身份。

### 5.3 设备归属矩阵

| 平台 | 家族 / 语言 | 归属方式 | profile | 共享层 | 现有位置 | 目标位置 | 现状（沿用已有记录） |
|---|---|---|---|---|---|---|---|
| Web | TS / DOM | 官方 App | workspace（响应式可 companion） | sdk-ts + kit-web | `web/` | `apps/web/`；owner 管理面拆 `apps/owner-console/` | 已用；单文件 2,660 行待拆 |
| iOS | Swift / SwiftUI | 官方 App | companion | sdk-swift + kit-apple | `surfaces/mobile/apple/App` | `apps/apple/` iPhone target | 真机安装 1.0.3，Siri 已验 |
| iPadOS | Swift / SwiftUI | 同 iOS 工程 | companion / workspace 多栏 | 同上 | 同上 | 同 target 或独立 target 由签名/分发决定 | 与 iOS 共 SurfaceStore |
| watchOS | Swift / SwiftUI | 官方 App，独立受限身份 | glance | sdk-swift（精简）+ kit-apple/glance | `surfaces/mobile/apple/Watch` | `apps/apple/` Watch target | 只读；实体伴机另验 |
| macOS | Swift（预留） / 现为 TS 通知客户端 | 官方 App | workspace | sdk-swift 或 sdk-ts | `src/adapters/mac-surface.ts` | `apps/mac-notifier/` 先独立；Swift macOS target 按需 | 通知客户端可用；无原生窗口 App |
| Windows | Web/PWA（现） | 官方 App（workspace） | workspace | sdk-ts + kit-web | 未定位 | `apps/web/` 承担；托盘/安装器需求出现时评估桌面壳 | 待登记源码位置（§10） |
| Android 手机 | Kotlin / Compose | 官方 App | companion | sdk-kotlin + kit-android | `surfaces/mobile/android/app` companion flavor | `apps/android/companion/` | 已有 |
| Android 平板 | 同上 | 同 companion App，自适应布局 | companion / workspace | 同上 | 同上 | 同 module，adaptive layouts | 不另出 APK |
| Android 智慧屏 | Kotlin / Compose | 官方 App，独立包名与身份 | ambient | sdk-kotlin + kit-android/ambient | `app` display flavor（`Display*.kt` 12 个文件） | `apps/android/display/` 独立 Gradle module | 已有；GM800 无 GMS |
| Wear OS | Kotlin / Compose | 官方 App，独立受限身份 | glance | sdk-kotlin + kit-android/glance | `surfaces/mobile/android/wear` | `apps/android/wear/` | 只读 |
| 鸿蒙手机 / 平板 | ArkTS / ArkUI | 官方 App | companion | sdk-arkts + kit-harmony | `surfaces/mobile/harmonyos/entry` | `apps/harmony/` + `sdks/arkts/`（从 `model/` 抽） | unsigned HAP，自有模拟器 |
| 鸿蒙手表（完整 wearable OS） | ArkTS | 官方 App | glance | sdk-arkts | 无 | `apps/harmony/` wearable target | 未开始，按实际机型立项 |
| 华为 GT3 / Lite | JS Lite + 伴机 ArkTS | 独立协议实现 + bridge | projection / glance | 自有 `protocol/`，改为消费 protocol 发布物 | `surfaces/HuaWei_GT3` | `bridges/gt3-companion/` + `apps/gt3-lite/` | Lite SDK 与签名未完成 |
| Linux 智慧屏（GM800） | C++ / Qt LinuxFB | 官方产品 | ambient | sdk-cpp + kit-qt | `surfaces/linux/display` | `apps/linux-display/`，`session/` `sync/` 抽到 `sdks/cpp/` | 真机 fb 出图，能力门未过 |
| Linux 桌面 | Web/PWA | — | workspace | sdk-ts | — | `apps/web/` | 不把 GM800 UI 当桌面 |
| ESP32 Tab5 | C / ESP-IDF / LVGL | 官方固件产品 | ambient | sdk-c + kit-lvgl | `firmware/tab5` | `firmware/products/tab5/` | 已刷入 |
| ESP32 AI Passport | C / ESP-IDF / LVGL | 官方固件产品 | glance / ambient | sdk-c + kit-lvgl（子集） | `firmware/ai-passport` | `firmware/products/ai-passport/` | 已刷入配对 |
| ESP32 圆屏 1.75C | Python bridge + C 板级 | 外部独立仓，bridge 接入 | ambient / glance | 消费 sdk-ts/py 的 projection；question 能力经 connector | `~/WorkSpace/esp32/…/round-agent-monitor` | 保留外部仓；`examples/bridge-round-display/` 放接入样例 | 有 Claude 问题回程，不可丢 |
| Aindle / Kindle / Q10 / BOOX / 旧 iPad | 各自 | 独立协议实现（projection） | projection | 仅 protocol + conformance | Aindle 外部仓、`experiments/ipad2-monitor` | `examples/` 或外部仓 | 各自记录 |

**三种归属的判断标准**：能跑官方 Kit 的语言与 UI 框架 → 官方 App；ESP-IDF 产品 → 固件产品；其余（外部仓、Lite OS、只读投影）→ 独立协议实现，用同一套 conformance 进生态。

### 5.4 各家族目标模块图

```text
apple/                                android/                       harmony/
  Package.swift                          settings.gradle.kts             sdks/arkts/   (SurfaceClient, SyncCache,
    AnyviaSDK      ← OctoCore 协议部分     :sdk        ← :core            CredentialVault 抽出)
    AnyviaKit      (SwiftUI features)      :kit        (Compose features) apps/harmony/entry  (手机/平板)
    AnyviaKitGlance                        :kit-glance                    apps/harmony/wearable (按机型)
  apps: iOS(+iPad) / watchOS / macOS      :app-companion / :app-display  bridges/gt3-companion (GT3Bridge.ets)
                                          / :app-wear

linux-display/                        firmware/                      web/
  sdks/cpp/   (GatewaySession, Recovery,  components/anyvia_proto (C: 解析、  packages/sdk-ts (无 DOM：endpoint,
              StagingStore, UsageBoard)     同步、命令、octo_assistant)        sync-cache, commands, errors)
  kit-qt/     (ambient 页面、DisplaySkin)   components/anyvia_lvgl (widget 子集) packages/kit-web (features, tokens)
  app         (LinuxFB, ALSA, KeyPad,      products/tab5, products/ai-passport  apps/web, apps/owner-console
               TouchMap, systemd 打包)      各自锁 IDF/BSP 版本
```

抽取顺序遵守"从两个已有消费者中抽共同代码"：Android 先从 companion 与 display 抽，Apple 先从 iPhone 与 Watch 抽，C 先从 Tab5 与 Passport 抽。不先写覆盖所有平台的万能 SDK。

### 5.5 独立开发者路径与 Surface 声明

不用官方 Kit 的客户端只需：读 `protocol/` 发布物 → 实现配对、协商、同步、失效 → 跑 `tooling/conformance` 场景 → 提交一份 Surface manifest。声明只用于发现、兼容与测试选择，**不推导权限**：

```json
{
  "id": "community.round-display",
  "kind": "surface",
  "runtime": "bridge",
  "profiles": ["ambient", "projection"],
  "transport": ["https", "bridge-usb"],
  "features": ["usage.read", "tasks.read", "question.answer"],
  "limits": { "max_items_per_page": 8 },
  "protocol_range": ">=1.1.0 <2.0.0",
  "distribution": "external-repository"
}
```

最终可用动作 = 协议实现能力 ∩ Connector 能力 ∩ 设备实现能力 ∩ 当前授权 ∩ 当前会话状态。未知可选显示字段忽略；未知安全字段、必需能力或命令种类拒绝。

design tokens（语义色、字号等级、间距、状态图标、文案、无障碍）作为 `protocol/design-tokens` 或 `surface-kits/tokens` 单独版本化，生成各平台资源；不是把像素坐标表翻译成 Swift/Kotlin/C。

## 6. 仓库目标形态与迁移映射

### 6.1 目标目录

```text
protocol/          schema · openapi · ws-catalog · connector 合同 · fixtures · CHANGELOG · 兼容矩阵
gateway/           api/ composition/ modules/{identity,grants,sources,usage,activities,commands,sync,assistant,notifications,ops} storage/
connectors/        codex/ claude-code/ local-sessions/{providers/*} codexbar-usage/ generic-webhook/ aindle-usage/
bridges/           host-runner/ gt3-companion/
sdks/              typescript/ swift/ kotlin/ arkts/ c/ cpp/
surface-kits/      web/ apple/ android/ harmony/ qt/ lvgl/ tokens/
apps/              web/ owner-console/ mac-notifier/ apple/ android/{companion,display,wear} harmony/ linux-display/
firmware/          components/{anyvia_proto,anyvia_lvgl} boards/ products/{tab5,ai-passport}
examples/          minimal-surface/ minimal-connector/ bridge-round-display/ claude-code-hooks/
tooling/           codegen/ conformance/ doctor/ release/ verify-*（现 surfaces/scripts）
docs/              architecture/ adr/ guides/ contracts→protocol 的生成文档 · plan/ review/（历史）
.github/ LICENSE CONTRIBUTING.md CODEOWNERS
```

### 6.2 现有路径 → 目标路径

| 现有 | 目标 | 阶段 |
|---|---|---|
| `docs/contracts/**`、`surfaces/mobile/shared/{contracts,fixtures}`、`surfaces/HuaWei_GT3/protocol` | `protocol/`（旧路径保留兼容入口一段时间） | B |
| `src/gateway.ts` | `gateway/api/{device,owner,connector}` + `gateway/composition` | B |
| `src/{store,authorization,presentation,sync,usage-facts,source-observations,agent-input,activity-service,routing,assistant*}.ts` | `gateway/modules/*` | B–C |
| `src/adapters/{codex-*,claude-observer,session-*,agent-hooks,source-ingestion}.ts` | `connectors/*` | C |
| `src/adapters/{mac-surface,mac-notifier,mac-notification-session}.ts` | `apps/mac-notifier/` | C |
| `src/adapters/ntfy.ts`、`src/native-push.ts` | `gateway/modules/notifications` | B |
| `src/sync-cache.ts`、`web/device-id.js`、`web/app.js` 的协议部分 | `sdks/typescript/` | B |
| `web/` 其余 | `apps/web/`，owner 页面拆 `apps/owner-console/` | B |
| `surfaces/mobile/apple/Sources/OctoCore` | `sdks/swift/AnyviaSDK` + `surface-kits/apple` | D |
| `surfaces/mobile/apple/{App,Watch,Intents}` | `apps/apple/` | D |
| `surfaces/mobile/android/core` | `sdks/kotlin`（`:sdk`）+ `surface-kits/android`（`:kit`） | D |
| `surfaces/mobile/android/app`（两个 flavor）、`wear` | `apps/android/{companion,display,wear}` | D |
| `surfaces/mobile/harmonyos/entry/src/main/ets/model` | `sdks/arkts/` | D |
| `surfaces/mobile/harmonyos` 其余 | `apps/harmony/` | D |
| `surfaces/HuaWei_GT3/{watch,desktop}` | `apps/gt3-lite/`、`bridges/gt3-companion/` | D |
| `surfaces/linux/display/src/{session,sync,identity}` | `sdks/cpp/` | D |
| `surfaces/linux/display` 其余 | `apps/linux-display/` | D |
| `firmware/shared/octo_assistant` | `firmware/components/anyvia_proto` | D |
| `firmware/{tab5,ai-passport}` | `firmware/products/*` | D |
| `surfaces/scripts/*`、`scripts/*` | `tooling/` | B–E |
| `examples/claude-code` | `examples/claude-code-hooks` | E |
| `docs/01–22-*.md` | 仍为当前契约的进 `docs/architecture` 或 `docs/guides`；其余进 `docs/history/` | A |
| `experiments/{ipad2-monitor,watch-lite}` | 有维护意愿的进 `examples/`，否则 `docs/history/` 引用后归档 | A |

移动目录、抽象调整、行为改变分不同 PR；旧入口先委托新模块，确认兼容后再删。bundle ID、applicationId、NVS key、Keychain namespace、持久化 schema、`OCTO_*` 环境变量保留兼容期。

### 6.3 制品与杂物

- 根目录 `build-device/`（Tab5 产物落错位置）、`artifacts/`、`backups/`、`data/`、`logs/`、`test-results/` 统一约定到 `.local/` 或仓外 `~/.anyvia/`，`.gitignore` 相应收敛。先核对 `build-device/` 是否仍被某脚本引用，再迁移，不直接删除。
- `surfaces/artifacts` 符号链接指向 12 GB 外部制品，保留但在 `tooling/doctor` 中检查存在性。
- 每个可发布目标一份 release descriptor（产品 ID、平台/架构、App 版本、协议兼容范围、源码版本、工具链、构建命令、制品路径、checksum、签名状态、安装/升级/恢复、验收层级）。根版本、协议版本、SDK 版本、App 版本、固件版本独立演进，用兼容矩阵关联。

## 7. 开源协作设计

### 7.1 三条入门路径

| 我想… | 步骤 | 不需要理解 |
|---|---|---|
| 新增一个设备/UI | 选直连或 bridge → 选 profile → 选 SDK 或独立实现 → 实现平台端口（凭据、传输、时钟、缓存）→ 组合 features → 跑 conformance + 本端关键交互 → 写 release descriptor → PR | 网关数据库、任何 Agent 私有格式 |
| 新增一个 Agent | 选 tasks/usage/sessions/input 子集 → 写 manifest 与 `probe()` → 映射稳定来源身份 → 脱敏真实结构 fixtures → 过 connector conformance → PR | 客户端、路由、其他 connector |
| 新主题/新功能 | 只改 tokens 或某平台 kit feature；语义不变不碰协议；需要新公共语义先发 ADR | 网关 |

### 7.2 贡献者工具

- 不要求付费 Agent 账号的 Quickstart：`tooling/demo` 起合成数据网关，演示开关不进生产默认配置。
- `examples/minimal-surface`、`examples/minimal-connector`（observe-only）、一个受控 command connector 示例。
- `tooling/conformance`：同一组场景（§9）可用 CLI 或本地 fixture server 运行；外部仓也能跑。
- capability/status matrix：功能实现、软件测试、模拟器、真机、支持版本分列（把现在 `docs/profiles/r6-surfaces.md` 的表制度化并机器生成）。
- `CONTRIBUTING`、CODEOWNERS（按 §6.1 目录）、PR 模板、安全问题入口、许可证与第三方素材/字体/BSP 清单。许可证由项目所有者决定。

### 7.3 CI 分层

| 变更 | 必跑 |
|---|---|
| `protocol/` | schema diff、生成物一致性、所有声称兼容的 SDK + 代表客户端 conformance |
| `gateway/` | 单元/集成、迁移与恢复、API 合同；跨端行为变化加客户端合同测试 |
| 某平台 `apps/` `surface-kits/` | 该平台 build、关键 UI/交互、必要无障碍；其他平台不重跑 |
| `firmware/` | C host tests、目标 IDF build、离屏渲染 |
| 发布 | 该产品完整 required gate；外部 PR 不获签名密钥或真实账号；模拟通过不标注为真实设备通过 |

CI 用 manifest 与依赖图决定范围，不只按路径。

### 7.4 文档结构

`docs/architecture`（当前已实现边界）、`docs/adr`（被采纳的决定）、`docs/guides`（开发者）、`docs/plan` `docs/review`（带日期的历史）。接口文档与兼容矩阵由 `protocol/` 与 manifest 生成；真机状态由带日期记录补充。本文件在实施前一直是 plan，不改写"当前架构"。

## 8. 分阶段路线与验收

| 阶段 | 内容 | 验收（可判定） |
|---|---|---|
| A 固定边界 | 登记所有 HTTP/WS、schema、权限、回执、版本轴；登记全部客户端、connector、外部仓与制品；导出行为场景；补 Windows/macOS 源码信息；核查当前 Linux 未提交改动归属；文档冲突以源码裁决 | 用户清单每个平台有归属或"外部/未定位"；每个公共接口有所属模块、授权、错误说明；不改目录 |
| B 协议包 + Web 独立 + 网关拆 API/装配 | 抽 `protocol/` 与 TS SDK；Web 独立构建；静态托管可选；拆 `api/` `composition/`；引入第一批 repository port | 干净目录 `gateway-only` 可运行且不依赖 `web/`、`docs/`；官方 Web 同源与独立部署都能配对/查询/失效；旧客户端回放兼容；现有 required gate 不减少 |
| C Connector 抽取 | `AgentControl` 移中立模块；Codex、Claude hook、本机扫描、CodexBar、webhook 归位 `connectors/`；registry 与能力交集 | 新增示例 connector 不改网关核心与客户端；observe-only 来源显示正确不可写原因；Codex 绑定/队列/unknown 行为不退化 |
| D 逐家族 Kit | 顺序 Swift/Kotlin → ArkTS/C++ → C；Android display 独立 module；圆屏先 bridge | 新主题/布局不改网关；同家族新增参考 Surface 只写端口与组合；所有现有目标逐项构建与合同测试；缺设备项保留未验 |
| E 公开协作 | quickstart、examples、CI、CODEOWNERS、release descriptors、签名与恢复文档、许可证 | 不含个人目录的干净 checkout 跑通 demo 与最小客户端；外部示例仓只依赖发布物；制品可追溯 |

优先级：B、C 先行（协议独立与 Agent 可扩展），再 D、E。不以先重做所有 UI 作为后端解耦的前置条件。不设无依据的天数。

**建议的前五个 PR**（每个只围绕一个可检查边界）：

1. `AgentControl` 接口移出 `codex-control.ts`；`AgentInput` 改为接收 registry（行为不变，测试原样通过）。
2. `gateway.ts` 拆出 `api/routes-{device,owner,connector}.ts` 与 `composition.ts`（纯搬移）。
3. `protocol/` 目录建立，`docs/contracts` 与 `surfaces/mobile/shared/contracts` 改为指向它；schema 打包进 dist。
4. `web/app.js` 抽出无 DOM 的 `sdk-ts`（endpoint、sync-cache、commands、errors）并加行为测试。
5. `adapters/mac-*` 移为 `apps/mac-notifier`；`adapters/` 改名 `connectors/`。

## 9. 横向行为场景（conformance 的内容）

1. 旧客户端连新网关、新客户端连受支持旧网关，未知能力准确降级。
2. 账号/设备/父子 bridge 之间对象不串读；授权缩减后缓存与推送收敛。
3. 多页快照/增量遇断线、乱序、重复、过期、gap 时不展示半份数据、不推进错误水位。
4. 用量 unknown/旧样本/窗口重置/多观察源冲突不显示为零、不重复累计。
5. observe-only 任务可看不可发；原生 binding 变化不静默换会话。
6. project_new / session_append / enqueue_tail / promote_next / steer_active 各自验证；超时/断线/重启不重复创建或提交。
7. 撤回草稿、取消待发、取消语音、停止原生任务反馈各自准确。
8. 运行中撤权、到期、原生等待批准时，出队与回执查询维持边界。
9. 圆屏/Passport/Tab5/腕表在小内存、大字体、分页、失去可信连接时保持可读与失效规则。
10. 打包产物脱离仓库运行；升级不丢身份/配置；恢复方案可在临时环境验证。

完成定义：**新增 Agent 不改核心业务，新增 Surface 不碰 Agent 私有接口，新增布局不改协议，网关与客户端能独立构建发布，旧设备有明确兼容期，贡献者能在干净环境跑通本领域必要验证。**

## 10. 需要所有者决定的事项

1. Windows / macOS 是否存在主仓之外的已开发源码或制品；若有，登记位置后归入 §5.3（默认按 Web/PWA 承担 workspace）。
2. 开源许可证与正式分发渠道。
3. 第一批"正式支持"设备与各自维护者；哪些设备允许输入、哪些仅展示。
4. 首个非 Codex 的真实可写 connector（决定 C 阶段第二个验证对象）。
5. 圆屏外部仓是否搬入主仓（仅由共同维护需求决定，不影响架构）。
6. `experiments/` 两项与 `docs/01–22` 编号文档各自去留。

这些不阻塞 A–C 阶段。

## 11. 参考

- [OpenAPI 规范](https://spec.openapis.org/oas/)、[MCP 架构](https://modelcontextprotocol.io/specification/2025-11-25/architecture)、[A2A 规范](https://a2a-protocol.org/latest/specification/)、[Android adaptive apps](https://developer.android.com/develop/ui/compose/layouts/adaptive/get-started-with-adaptive-apps)、[ESP-IDF build system](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/build-system.html)。用于校准边界，不要求项目采用特定栈。
- 仓内：[核心协议](../contracts/README.md)、[1.2 增量合同](../contracts/1.2.0/README.md)、[多端边界](../profiles/r6-surfaces.md)、[surfaces 目录说明](../../surfaces/README.md)、[固件说明](../../firmware/README.md)。
