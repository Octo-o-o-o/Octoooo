# Anyvia（手边）

> **单人尺度的设备 × AI 织网** —— 经由你手边的任何设备触达已有的 AI Agent，让输入来自当下最近的屏幕或麦克风，让输出落到最合适的终端，让一条事项在所有设备间共享唯一的权威已读状态（读没读，只记一次）。

- 官网与连接指南：[anyvia.octoooo.com](https://anyvia.octoooo.com/) · [部署与连接指南](https://anyvia.octoooo.com/guide)
- 完整文档导航：[docs/README.md](docs/README.md) · [运维手册](docs/08-runbook.md) · [贡献与测试](CONTRIBUTING.md) · [安全说明](SECURITY.md)

---

## 核心理念与定位

- **不是多人 SaaS，也不是另一个套壳聊天软件**：Owner 只有你自己，网关默认仅监听本机回环（`127.0.0.1:8787`），状态保留在自有设备的 SQLite（WAL）与 append-only JSONL 事件日志中，真实凭据留在被 `.gitignore` 忽略的私有层。
- **保留你已有的 AI Agent**：不强行替代 Codex、Claude Code、Antigravity、OpenCode 等工具，而是通过薄核心契约与适配器把它们接入同一张个人设备网。
- **按能力与信任分级，显式授权**：每台设备拥有独立配对身份、Token Hash 与最小权限 scope；支持 `home` / `away` / `dnd` 上下文路由与 `octo why` 决策解释。
- **诚实记录验证边界**：源码存在 ≠ 构建通过 ≠ 签名安装 ≠ 真机实测 ≠ 真实服务验收。各平台与硬件的详细状态分别记录在 [docs/platform-catalogue.json](docs/platform-catalogue.json) 与 [docs/profiles/r6-surfaces.md](docs/profiles/r6-surfaces.md)。

> **命名说明**：2026-09-16 起产品对外显示名由原工作名 `Octoooo` 改为 **Anyvia**（中文名「手边」）。为保持兼容性，仓库名 `Octoooo`、`octo` CLI、`OCTO_*` 环境变量、`Octoooo-Protocol-Version` 协议头、`org.octoooo.*` 包名与带日期的历史文档保持原有命名。

---

## 支持的平台、硬件与 AI Agent

### 运行宿主与软件终端

| 类别 | 平台 / 入口 | 源码路径 | 当前范围与状态 |
|---|---|---|---|
| **核心网关 / 宿主** | macOS / Linux / Windows（Node 22 + TypeScript + SQLite） | [apps/gateway](apps/gateway)、[apps/agent-host](apps/agent-host) | 本地运行与自动化门禁覆盖 macOS arm64/x64(Rosetta)、Linux arm64、Windows x64。 |
| **桌面应用** | macOS 菜单栏 App、Windows 托盘 App、macOS 本机通知宿主 | [surfaces/desktop](surfaces/desktop) | 自带网关托管与首次引导；macOS Apple Silicon DMG 有公证验证记录，Windows 托盘候选已实测配对，尚未公开发布正式安装器。 |
| **Web 端** | 设备入口 `/`（含 `?experience=on-demand` 按需模式）、管理入口 `/owner` | [apps/web](apps/web) | React 独立双产品，含 Chromium / Firefox / WebKit 浏览器回归（WebKit 回归不替代 Safari/iPad 真机验收）。 |
| **移动与穿戴** | iOS / iPadOS / watchOS、Android（手机/平板/折叠屏/BOOX）/ Wear OS、HarmonyOS | [surfaces/mobile](surfaces/mobile) | iPhone、Android 折叠屏有 Debug 真机测试记录；watchOS、Wear OS、HarmonyOS 为构建/模拟器级候选；华为 GT3（[surfaces/HuaWei_GT3](surfaces/HuaWei_GT3)）因缺官方 Lite SDK 暂缓。 |
| **消息与推送** | 飞书私聊（受限文字入口）、ntfy（`receiver-only`）、APNs / FCM / Harmony PushKit | [feishu-private-channel.md](docs/profiles/feishu-private-channel.md) | 原生系统推送与独立设备 TLS 入口默认关闭；推送仅发无正文提醒。 |

### 专用硬件与固件

| 硬件 | 芯片 / 形态 | 路径 | 当前范围与状态 |
|---|---|---|---|
| **M5Stack Tab5** | ESP32-P4 + C6，5″ 触摸屏 + 双麦/扬声器 | [firmware/tab5](firmware/tab5/README.md) | 首个核心专用硬件；ESP-IDF 5.5.5 + LVGL，Wi-Fi 直连网关，支持待机、语音草稿、提醒、摘要与用量，已有实机刷写记录。 |
| **国美云 GM800 智慧屏** | RK3566，8″ 固定桌面屏（Ubuntu / Android 双系统） | [surfaces/linux/display](surfaces/linux/display)、[surfaces/mobile/android](surfaces/mobile/android) | Ubuntu Qt LinuxFB 客户端已有目标板安装与界面实测；Android 智慧屏为独立 `display` flavor 候选。 |
| **FoloToy AI Passport** | ESP32-C3，240×320 屏 + 三物理按键 | [firmware/ai-passport](firmware/ai-passport/README.md) | 口袋用量与事项终端，已有实机刷写与用量同步记录；无 PSRAM，当前未适配语音。 |
| **Waveshare 1.75C 圆屏** | ESP32-S3，466×466 AMOLED 触摸圆屏 + 麦克风 | [firmware/round-175c](firmware/round-175c/README.md) | 当前为 USB 陪伴模式（主机 Python 传帧与收音）；电池 + 无线配网独立模式仍在设计阶段。 |
| **调研 / 归档 / 实验** | 小智墨伴（K146）、ESP-Mosaico、iPad 2 监控页 | [firmware/README.md](firmware/README.md)、[on-demand-clients.md](docs/profiles/on-demand-clients.md) | 小智墨伴仅完成按需客户端协议与 Web 模拟器（未写板级固件）；ESP-Mosaico 因退货已归档；iPad 2 为不接网关的 ES5 独立实验。 |

### 已接入的 AI Agent 与协议

- **受控提问 / 续问 / 审批（需 Owner 显式登记专属实例与项目授权）**：Codex、Claude Code、OpenCode、OpenClaw、Grok Build、ACP 标准协议（含 Antigravity CLI / Gemini CLI / Cursor CLI / Hermes / Grok Build profile）、自定义外部 HTTP Connector（[examples/connector-host](examples/connector-host/README.md)），以及面向消费级产品的 MCP 问答桥接（个人 Grok Bot、ChatGPT dot 已实测回流；Team Grok / Meta Muse / Claude Duet 为离线/条件候选）。
- **状态观测与待确认提醒（只读）**：本机会话扫描与生命周期 Hook 支持 Claude Code、Codex、Antigravity（[examples/antigravity](examples/antigravity/README.md)）、Cursor、OpenCode、Grok、Kimi / Kimi Code、GLM、Devin，以及 CodeBuddy / Qoder / Qwen 兼容方言。
- **官方用量 / 配额投影**：详见下方「配额/用量投影」。

---

## 安全与信任边界

- **本地优先**：网关默认仅绑定 `127.0.0.1`；远程/局域网设备入口（独立 TLS 监听）默认关闭，且严格隔离 Owner 管理接口。
- **弱认证端隔离不变量**：弱认证 Surface 的普通回复只能写入内置 `test-inbox`（`side_effect_allowed=false`），不存在把这条回程接到 shell、文件、网络工具或任意外部 Agent 会话的路径。
- **项目控制最小授权**：通过设备向真实 Agent 发起提问或同会话续问，必须先由 Owner 显式登记专属运行实例、项目路径与精确设备控制 grant，并在发送前核对草稿；不接管任意外部桌面/TUI 会话，也不提供语音口头批准工具执行。
- **凭据不入库**：`.env`、`data/`、`backups/`、`docs/private/`、`*.local.*` 均被 `.gitignore` 忽略；提交前可用 `pnpm check:secrets --staged` 扫描高置信度凭据模式。详见 [SECURITY.md](SECURITY.md)。

---

## 本地快速开始

前置环境：Node 版本见 `.node-version`（当前 `22.23.4`，最低运行要求 `>=22.13`）、`pnpm`（版本见 `package.json#packageManager`）、Python 3。macOS 桌面安装包与离线 npm 交付方式见 [docs/architecture-delivery.md](docs/architecture-delivery.md#mac-用户从安装到日常使用)。

### 1. 安装依赖并启动网关

```sh
pnpm install --frozen-lockfile
pnpm env:init -- --env-file .env
pnpm dev
```

> `.env.example` 仅作键名参考；已有 `.env` 时使用 `pnpm env:init` 补缺键，不要直接覆盖。

### 2. 发送测试事项并配对 Web 端

在另一个终端中执行：

```sh
curl --fail --silent http://127.0.0.1:8787/health
pnpm exec tsx src/cli.ts send "hello"
```

1. 浏览器打开 `http://127.0.0.1:8787/`（设备入口），记录页面显示的六位配对码。
2. 在终端批准配对（按需授予 scope）：

```sh
pnpm exec tsx src/cli.ts pair approve <code> --target web-surface --scopes activity:view,activity:read,reply:create,quota:view
```

3. 管理控制台入口为 `http://127.0.0.1:8787/owner`，仅在管理入口解锁 Owner 权限（配对审批、设备撤销/轮换、对象授权、来源与备份管理见 [docs/08-runbook.md](docs/08-runbook.md)）。

---

## 配额 / 用量投影

网关默认通过本机官方客户端或官方 API 只读采样额度，不读取浏览器 Cookie。设备认证后向持有 `quota:view` 的 Surface 推送 `quota.sync` / `quota.updated`，并提供 `GET /v1/quota`（`Cache-Control: no-store`，仅保存在连接内存中）：

- **Codex**：只读调用 `codex app-server` 的 `account/rateLimits/read`。
- **Claude**：只读本机钥匙串或 `~/.claude/.credentials.json` 中的 `claudeAiOauth` 请求官方 `/api/oauth/usage`（不刷新 token）；无登录态时回退到 Claude Code 状态栏快照（`OCTO_CLAUDE_USAGE_FILE`，由 `scripts/claude-usage-statusline.mjs` 生成）。
- **Antigravity**：检测到 `~/.gemini/{antigravity,antigravity-cli,antigravity-ide}` 且本机有官方 `agy` CLI（或设置 `OCTO_ANTIGRAVITY_CLI`）时，只读调用 `agy --print /usage --output-format json`。
- **DeepSeek Harness**：通过官方 API Key 读取余额（有效平台登录态下附带当天消费）。
- **Kimi Code**：通过 `KIMI_CODE_API_KEY` 或只读官方 CLI 未过期 token 查询。
- **Grok Build**：优先查询 `grok agent stdio` 的 `x.ai/billing`，回退到官方 CLI 登录态 billing 接口。
- **Cursor 与 Grok Bot**：只读 Cursor 本地会话向 `cursor.com` 用量接口查询。
- **GLM / ZCode**：通过 `Z_AI_API_KEY` / `BIGMODEL_API_KEY` / `ZHIPU_API_KEY` / `ZHIPUAI_API_KEY` / `GLM_API_KEY` 读取编码套餐额度。
- **Devin 等仅依赖浏览器 Cookie 的来源**：不再主动抓取，历史窗口保留并标注为历史采样。

相关环境变量（详见 `.env.example`）：`OCTO_QUOTA_OFFICIAL=0`（改用 `OCTO_QUOTA_COMMAND`）、`OCTO_QUOTA_INTERVAL_MS`（默认 `300000`，下限 `60000`）、`OCTO_QUOTA_TIMEOUT_MS`（默认 `90000`）、`OCTO_QUOTA_STALE_MS`、`OCTO_CLAUDE_USAGE_FILE`。`used_percent` 原样透传（`null` 表示未知，不伪造为 0），投影契约见 [docs/contracts/quota.schema.json](docs/contracts/quota.schema.json)。

> **既有设备追加 `quota:view`**：scope 仅在配对批准时写入，不做静默扩张。需先 `devices revoke <device-id>` 后重新配对批准（Tab5 固件需先擦除 NVS 分区，见 [firmware/tab5/README.md](firmware/tab5/README.md)）。

---

## 语音输入（可选 STT）

配置 `OCTO_STT_COMMAND`（含 `{wav}` 占位符）后，持有 `reply:create` 的 Surface 可通过 WebSocket `audio.begin` / `audio.chunk` / `audio.end` 上传单声道 16 kHz / 16-bit PCM 音频（默认最长 180 秒，单片 ≤24,000 字节、累计 ≤6 MiB）。临时 WAV 仅写入 OS 临时目录（`0600`）并在识别结束后立即删除，不落库、不入 Git。

- 普通回复走 `test-inbox` 边界（`side_effect_allowed=false`）；支持 `submit:false` 草稿模式，由用户核对文本后再显式发送。
- 独立项目提问入口同样先转写草稿，经用户确认后才按项目控制 grant 投递到绑定的原生会话。
- iOS 项目听写使用 Apple Speech，Android / 嵌入式硬件使用网关 STT；统一录音交互规范见 [docs/brand/design-translation.md](docs/brand/design-translation.md)。

---

## 开发、测试与门禁

日常门禁与完整验证分层说明见 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [docs/architecture-development.md](docs/architecture-development.md)：

```sh
pnpm gate                                 # 日常门禁：策略/文档/构建/lint/typecheck/边界/Node 测试
python3 scripts/r6-isolated.py pnpm gate:full  # 隔离本机环境变量后运行完整核心门禁（含 smoke/native C/Chromium/e2e）
pnpm test:browser:all                     # Chromium + Firefox + WebKit 浏览器兼容检查
```

- 跨设备验收证据模板：[docs/device-evidence-template.json](docs/device-evidence-template.json)（通过 `pnpm evidence:devices` 生成至私有目录）。
- 协议版本区分：`/v2/sync/*` 增量同步使用资源 schema `1.2.0`，旧 REST/WS 握手兼容 `1.0.0` / `1.1.0`，两种版本维度各自独立。

---

## 文档地图

全仓完整索引与按日期排列的实施方案/评审记录见 [docs/README.md](docs/README.md)。常用核心入口如下：

| 文档 | 说明 |
|---|---|
| [docs/README.md](docs/README.md) | 全仓文档总入口与最新进展索引 |
| [docs/01-background.md](docs/01-background.md) | 项目缘起、单人尺度边界与核心立场 |
| [docs/05-open-questions-and-next.md](docs/05-open-questions-and-next.md) | 全仓唯一的决策裁定状态表 |
| [docs/06-glossary.md](docs/06-glossary.md) | 全仓统一术语表 |
| [docs/08-runbook.md](docs/08-runbook.md) | 启动、配对、授权、备份、launchd 与恢复手册 |
| [docs/architecture-development.md](docs/architecture-development.md) | 模块化开发与合同二开指南 |
| [docs/architecture-delivery.md](docs/architecture-delivery.md) | 桌面端安装、npm 离线交付与回滚说明 |
| [docs/platform-catalogue.json](docs/platform-catalogue.json) | 各平台/硬件源码位置与构建验收台账 |
| [docs/profiles/r6-surfaces.md](docs/profiles/r6-surfaces.md) | 多端 Surface 运行与真机验收边界 |
| [docs/profiles/on-demand-clients.md](docs/profiles/on-demand-clients.md) | 按需主动发起型客户端通用策略 |
| [protocol/README.md](protocol/README.md) · [docs/contracts/README.md](docs/contracts/README.md) | 协议 JSON Schema 与 OpenAPI / AsyncAPI 契约 |
| [surfaces/README.md](surfaces/README.md) · [firmware/README.md](firmware/README.md) | 原生客户端工程与嵌入式硬件固件入口 |
| [examples/claude-code/README.md](examples/claude-code/README.md) · [examples/antigravity/README.md](examples/antigravity/README.md) | Claude Code 与 Antigravity 观测 Hook 示例 |
| [AGENTS.md](AGENTS.md) | 面向 AI 编码 Agent 的仓库权威位置、红线与命令速查 |

---

## 关联项目与许可状态

- **可选助手组件**：[Anyvia Assistant](https://github.com/Octo-o-o-o/Anyvia-Assistant)（基于 SayDo 延续开发，独立持有任务与审批状态；双仓边界见 [docs/project-relationship.md](docs/project-relationship.md)）。
- **许可证与治理**：本仓库源码采用 [Apache License 2.0](LICENSE) 开源（见 [GOVERNANCE.md](GOVERNANCE.md) 与 [SECURITY.md](SECURITY.md)）。第三方依赖、固件字库与媒体素材各自遵循原许可证；当前 `firmware/tab5/main/lv_font_octo_*.c` 仍待替换为 OFL 开源字体（如 Noto）重新生成，第三方素材核查清单见 [docs/asset-rights-inventory.json](docs/asset-rights-inventory.json)。
