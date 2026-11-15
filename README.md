# Anyvia（原工作名 Octoooo）

2026-09-16 起产品显示名为 **Anyvia**（via any device：经由任何设备触达你已有的 Agent），中文名 **手边**（只用于中文文案与商店中文名，App 显示名仍为 Anyvia）。`octo` CLI、`OCTO_*` 环境变量、`Octoooo-Protocol-Version` 协议头、`org.octoooo.*` bundle id 与仓库路径保持不变；带日期的历史文档沿用当时的名字。

**单人尺度的设备 × AI 织网**：让任何设备成为输入口，让输出出现在当下最合适的那块屏上，
让一条事项在所有设备间共享唯一的权威状态（读没读，只记一次）。
用薄核心契约 + adapter 组合既有生态实现，不重新造轮子。第一块要点亮的屏：M5Stack Tab5。

当前主线包含 v1/1.1 网关、CORE 日用修复、r6 对象授权与一致同步、来源/用量事实、独立设备 TLS 与原生推送服务，以及 Tab5 和 AI Passport 固件（ESP-Mosaico 固件因设备退货已归档至 artifacts/mosaico-firmware/）。r6 的 `/v2/sync/*` 使用 1.2.0 增量合同，旧 REST/WS 握手仍支持 1.0.0/1.1.0。两种版本维度不能混为一谈。

2026-09-27 已将本地架构 worktree 和会话扫描候选整合至 main，并完成近两周文档与 commit 双向核对和缺陷修复（该轮记录见 [09-27 主线整合](docs/review/2026-09-27-main-reconciliation.md)，现为历史）；当前验收与提交状态入口见 [09-29 模块化底座执行记录](docs/review/2026-09-29-modular-foundation-execution.md)，文档入口见 [docs/README.md](docs/README.md)。历史阶段的未到货、未实施或门禁结果仅描述当时状态，不能覆盖当前记录。

Tab5 和 Passport 已有各自历史实机记录；本轮构建与软件测试不等于重新刷机验收。r6 手机、手表与专用屏的软件候选分属相应项目，GT3 按既有裁决暂缓；真实来源、签名安装、推送到达、恢复及七天使用仍未完整验收。原生推送和设备 TLS 默认关闭。Watch Lite W0 是合成只读实验，CORE 已并入主线。旧设备回复仍只进入 test-inbox；另有 owner 显式登记专属 Codex 实例、项目及设备控制 grant 后启用的项目提问／同会话续问路径，支持 queue、promote 与另行授权的 steer。它不是任意外部 Desktop/TUI 会话接管，也不提供远程工具审批；当前条件与实测边界见[语音项目会话方案](docs/plan/2026-09-21-voice-project-conversations.md)，最新可靠性收敛见[研究与实施方案](docs/plan/2026-09-22-anyvia-research-convergence.md)。

`pnpm gate` 是日常 Node 门禁；`pnpm gate:full` 包含 Chromium 和原生 C 检查，`pnpm test:browser:all` 包含 Chromium、Firefox 和 WebKit。WebKit 兼容测试不是 Safari/iPad 真机验收。真实配置与凭据保留在 gitignored 的私有层。

## 关联项目与当前交付

可选助手组件为 [Anyvia Assistant](https://github.com/Octo-o-o-o/Anyvia-Assistant)，基于 SayDo 延续开发，独立持有任务与审批状态。历史 Source/SayDo 名称、双仓职责与源码/Release 边界见[项目关系](docs/project-relationship.md)。Windows 拉取两仓测试见[交接 prompt](docs/windows-two-repositories-test-prompt.md)。

当前 Mac 候选验收与日常切换见[2026-10-11 收口记录](docs/implementation/2026-10-11/final-acceptance/README.md)；下述带日期材料保留其历史范围。

## v1 已具备的链路

- 鉴权 webhook/CLI → Node/TypeScript gateway → SQLite Activity 与 append-only JSONL；
- 首连六位配对码、owner 批准、device role/scope 与 token hash；
- WebSocket 实时呈现、跨 Surface 权威已读收敛、断线重连同步；
- Web、Mac 通知、ntfy receiver-only 与 ESP32-P4 Tab5 Surface；
- `home` / `away` / `dnd` 手动 context、约束过滤→偏好排序、`octo why` 决策解释；
- Mac launchd 部署模板、在线 SQLite/WAL + JSONL 备份、Claude Code `SessionEnd` source hook 示例。

安全不变量：弱认证 Surface 的回发只能写入内置 `test-inbox`，`side_effect_allowed=false`；没有
任何把这条回程接入 shell、文件、网络工具或真实 agent 会话的路径。

## 本地快速开始

普通 Mac 用户首选[菜单栏 App / DMG 与首次引导](docs/architecture-delivery.md#mac-用户从安装到日常使用)：自带 Node 和网关，点击打开完整管理面板。当前 Apple Silicon DMG 已通过 Developer ID 签名与 Apple 公证，尚未公开发布；干净机器/真实登录周期验收边界见说明。开发者/无桌面主机可用同页的离线 npm 包；下列命令是源码开发方式。

```sh
pnpm install --frozen-lockfile
pnpm env:init -- --env-file .env
pnpm dev
```

`.env.example` 只作键名参考。已有 `.env` 时用 `env:init` 补缺键，不要 `cp .env.example .env` 覆盖。

另一个终端执行：

```sh
curl --fail --silent http://127.0.0.1:8787/health
pnpm exec tsx src/cli.ts send "hello"
```

浏览器打开 `http://127.0.0.1:8787/`，核对六位码后运行
`pnpm exec tsx src/cli.ts pair approve <code> --target web-surface --scopes activity:view,activity:read,reply:create,quota:view`。
完整配置、Surface、备份、
Web 设备入口为 `/`；管理入口为 `/owner`，仅在管理入口解锁 OWNER。

恢复、设备 list/revoke/rotate 和 launchd 步骤见 [运行手册](docs/08-runbook.md)。跨设备验收记录用
`pnpm evidence:devices -- --input docs/device-evidence-template.json --output docs/private/device-evidence`，
模板见 [docs/device-evidence-template.json](docs/device-evidence-template.json)。模板示例默认是
skipped/warning，不表示本轮已跑过；物理项保持 ⚠️，helper 不会自动标成 ✅。
日常使用 `pnpm gate`；完整核心门禁包含制品 smoke、原生 C 和 Chromium，三引擎用 `pnpm test:browser:all`。测试分层与按需打包检查见 [贡献指南](CONTRIBUTING.md)。完整核心门禁：

```sh
python3 scripts/r6-isolated.py pnpm gate:full
```

## 配额/用量投影

网关默认向本机官方客户端读额度，不再用 CodexBar 的自动网页或浏览器 cookie。认证后向持有
`quota:view` 的 Surface 发送 `quota.sync`，采样成功或失败时广播 `quota.updated`，并提供
`GET /v1/quota`（设备 token + `quota:view`，或 owner token）。

- Codex：只读启动 `codex app-server`，调用 `account/rateLimits/read`。登录仍由 Codex 自己保管。
- Claude：只读本机 Claude Code 钥匙串或 `~/.claude/.credentials.json` 里的 `claudeAiOauth`，请求官方
  `GET /api/oauth/usage`。不刷新 token，不读浏览器 cookie，也不定期拉起 `claude`。没有这份登录态时，才退回已经在跑的状态栏快照
  （`OCTO_CLAUDE_USAGE_FILE`，超过 15 分钟视为没有会话）。状态栏快照由 `scripts/claude-usage-statusline.mjs`
  产生（作为 Claude Code statusLine 命令运行，支持 `OCTO_STATUSLINE_NEXT` 透传）。
- Antigravity：在检测到 `~/.gemini/{antigravity,antigravity-cli,antigravity-ide}` 本地状态且已安装官方 `agy` CLI（或设置 `OCTO_ANTIGRAVITY_CLI`）时，只读调用 `agy --print /usage --output-format json` 采样 Gemini 与 Claude/GPT 的 5 小时 / 7 天配额窗口。不读浏览器 cookie，也不保存凭据；可选的实时任务与提问提醒 Hook 见 [examples/antigravity/README.md](examples/antigravity/README.md)。
- DeepSeek Harness：用官方 API key 读余额。DeepSeek Harness 自己保存的平台登录若仍然有效，再读当天消费金额。官方余额接口没有按天消费。
- Kimi Code：`KIMI_CODE_API_KEY`，或只读官方 CLI 尚未过期的 access token。不读浏览器 cookie，也不刷新 token。
- Grok Build：先问 `grok agent stdio` 的 `x.ai/billing`。这个方法不存在时，改用官方 CLI 登录态调用它自己的 billing 接口，不读浏览器 cookie。
- Cursor 与 Grok Bot：只读 Cursor 应用自己的本地会话，向 `cursor.com` 的用量接口查询。Grok Bot 是 Cursor 账号上的附加窗口，不是 Grok Build。
- GLM / ZCode：`Z_AI_API_KEY`，或智谱 `BIGMODEL_API_KEY` / `ZHIPU_API_KEY` / `ZHIPUAI_API_KEY` / `GLM_API_KEY`，以及本机已有的一行 key 文件。这是编码套餐额度，不是 ZCode 会话里的 token 计数。
- Devin 以及任何仍要靠浏览器 cookie 的来源不再主动抓取。旧窗口留着，并标成历史采样。

`OCTO_QUOTA_OFFICIAL=0` 才改回 `OCTO_QUOTA_COMMAND`。那条命令不会在官方读数开启时执行。

- `OCTO_QUOTA_INTERVAL_MS`：采样间隔，默认 300000，下限 60000。
- `OCTO_QUOTA_TIMEOUT_MS`：单次采样超时，默认 90000。
- `OCTO_QUOTA_STALE_MS`：超过该时长未更新则窗口标 `stale:true`，默认 max(3×interval, 900000)。
- `OCTO_CLAUDE_USAGE_FILE`：Claude 状态栏快照路径。

`used_percent` 原样透传（可超过 100；null 表示来源未知）；采样失败只更新 sampler 状态，
历史窗口行保留。缺少有效 `usage.updatedAt` 的来源不导入，接收时刻不能冒充采样时刻；旧采样不覆盖
同一 provider/account/window 的新值。全部来源无有效窗口时不更新成功时间，部分失败显示摘要，
命令行、stderr 与旧错误原文不进入投影。关闭网关时先取消并等待活采样，再关闭数据库。
投影 schema 见 [docs/contracts/quota.schema.json](docs/contracts/quota.schema.json)。

Web 的「用量」页直接读取该接口并接收 WS 更新；打开页面时刷新，此后可见期间每分钟重读，
「刷新视图」不强制运行采样命令。各账号窗口分别展示原始百分比、未知、历史采样、来源时间与接收时间，
没有总余额或合成趋势。数据仅保存在连接内存中，断线/撤销即清除，REST 响应为 `no-store`。
Web owner 批准配对时可明确勾选「允许查看账号用量」，默认不选；既有设备仍须重新批准。

资料包逐项裁决、已完成与待完成边界见
[2026-09-12 资料包实施对应](docs/review/2026-09-12-knowledge-pack-reconciliation.md)。

## 语音输入（可选）

设置 `OCTO_STT_COMMAND` 后，持有 `reply:create` scope 的 Surface 可经 WS
`audio.begin` / `audio.chunk` / `audio.end` 上传 PCM（pcm-s16le）语音，网关把音频
包成临时 WAV 交给该命令识别，stdout 作为识别文本走与 `reply.submit` 完全相同的
`recordReply` 路径进入 `test-inbox`（`reply.received` 信封、`side_effect_allowed=false`）。
未设置命令时音频直接丢弃，`audio.result` 如实报告 `status:"unconfigured"`。
`audio.begin` 支持可选 `submit:false` 草稿模式：识别文本只回给设备形成可编辑草稿，
不写 `test-inbox`；用户确认后由 `reply.submit` 走同一边界发送（Tab5 固件的统一回复页
即采用此模式）。
环境键（见 `.env.example`）：

- `OCTO_STT_COMMAND`：命令行模板，必须含 `{wav}` 占位符，支持单双引号拆分，例如
  `/usr/local/bin/whisper-cli -m /models/ggml-base.bin -f {wav} --no-timestamps -l auto`。
- `OCTO_STT_TIMEOUT_MS`：单次识别子进程超时，默认 60000。

音频只保存在内存（单片 PCM ≤24,000 字节、Base64 字段 ≤32,768 字符、累计 ≤6 MiB）；当前单声道 16 kHz／16-bit 录音最长 180 秒，音频会话自创建起 240 秒过期，分片间空闲上限 15 秒。WAV 只写入 OS 临时目录
（`mkdtemp octo-stt-*`，0600），识别结束无论成败都删除，绝不落库或进 Git。
上述普通回复音频的安全边界不变：提交回程只能进 `test-inbox`，不接 shell、文件、网络工具或真实 agent 会话。独立的项目提问入口先转写为草稿，用户编辑并明确发送后，才按项目控制 grant 投递到绑定的原生会话；新建使用 read-only 文件沙箱，已有显式绑定会话沿用原生权限。文件沙箱不保证外部 MCP 等工具没有副作用。iOS 项目听写使用 Apple Speech，Android 使用网关 STT，两端须分别验收。

**既有设备 token 的升级路径（再批准）**：scope 只在配对批准时写入，已批准设备保持旧 scope——
收不到 quota 推送、`GET /v1/quota` 返回 403，但不会崩溃。要获得 `quota:view`：owner 先
`devices revoke <device-id>`，再用新默认 scopes 重新配对（Tab5 固件须先擦除 NVS 分区再配对，
见 [firmware/tab5/README.md](firmware/tab5/README.md)）。scope 扩张必须走 owner 确认的批准流
并留下 pairing 事件，不做静默迁移。

## 文档地图

| 文档 | 内容 | 规范地位 |
|---|---|---|
| [docs/01-background.md](docs/01-background.md) | 缘起、owner 画像、两步走、单人边界、基调、与 SayDo 的关系 | canonical |
| [docs/02-inventory.md](docs/02-inventory.md) | 设备与 AI 服务清单（薄字段模型 + 盘点投影，含 TBD） | canonical · 人读投影（非 schema）· 含私有层信息 |
| [docs/03-assessment.md](docs/03-assessment.md) | Claude 对 GPT 方案的评估：三问三答、分块裁决、三大分歧、风险与红线 | 评审意见（owner 采纳部分以 05 为规范记录） |
| [docs/04-landscape.md](docs/04-landscape.md) | 生态调研：OpenClaw（参考架构）、esp-openclaw-node / ESP-Claw、Tab5 硬件、MCP/HA 等 | canonical · 断言带证据档位 |
| [docs/05-open-questions-and-next.md](docs/05-open-questions-and-next.md) | **决策状态表（全仓唯一裁定状态源）**、当前阶段与流程分级、Spike 验收规格、路线草案、Backlog | canonical · 调度与决策记录 |
| [docs/06-glossary.md](docs/06-glossary.md) | 术语表（全仓用词唯一口径） | canonical |
| [docs/07-IMPL-PROMPT-full-v1.md](docs/07-IMPL-PROMPT-full-v1.md) | 完整织网 v1 一次性实施 prompt（Codex 执行版；交付物 D1-D9 + 阶段 P1-P7 + 总验收 9 项） | 交接文档（实施完成后归档） |
| [docs/08-runbook.md](docs/08-runbook.md) | 启动、配对、投递、Surface、备份、现有设备矩阵、隔离 rehearsal profile、launchd、日志与恢复 | canonical · 运维手册 |
| [docs/09-cross-device-hardening-IMPL-PROMPT.md](docs/09-cross-device-hardening-IMPL-PROMPT.md) | 跨设备加固历史实施 prompt | 历史记录（已被 docs/10 supersede，不再派发） |
| [docs/10-no-tab5-readiness-IMPL-PROMPT.md](docs/10-no-tab5-readiness-IMPL-PROMPT.md) | Tab5 到货前软件收口与现有设备预演 | 历史执行入口（软件出口已达；不作为本整合轮新门禁） |
| [docs/11-existing-agent-terminals-plan.md](docs/11-existing-agent-terminals-plan.md) | 既有 Agent 的 iOS/Android 同期终端：主轴、接入合同、协议演进、分阶段验收 | canonical · 产品规划（不替代 docs/10，不授权本轮施工） |
| [docs/12-agent-connection-t0-IMPL-PROMPT.md](docs/12-agent-connection-t0-IMPL-PROMPT.md) | Agent 接入 T0 只读探测准备的实施交接（A0 WebKit 补绿、探测脚本、矩阵、findings） | 交接文档（2026-08-31 已交付并关闭，不再派发） |
| [docs/agent-connection-matrix.json](docs/agent-connection-matrix.json) | Codex / Claude 七种运行模式的能力与证据矩阵 | T0 只读准备 · 未验证原会话 |
| [docs/13-agent-connection-findings.md](docs/13-agent-connection-findings.md) | T0 探测结果、真实会话验证清单与一次性授权边界 | T0 准备记录 · 不等于接入通过 |
| [docs/14-frontend-surface-redesign.md](docs/14-frontend-surface-redesign.md) | Web Surface 重设计：三皮肤、仪表盘 Widget、多端形态、PWA、后端扩展 | canonical · 本轮前端方案记录 |
| [docs/15-device-enrollment-design.md](docs/15-device-enrollment-design.md) | 设备接入方式全景：发现×传递×批准三维抽象、信道裁定矩阵、enrollment payload 与协议扩展口 | canonical · 设计记录（非施工授权） |
| [docs/16-watch-surface-plan.md](docs/16-watch-surface-plan.md) | 手表优先方案：v1 通知镜像面 + v1.5 轻输入面（腕上语音速记 / draft 裁决按钮）、S9 实测清单、跨平台矩阵 | canonical · Q8 裁定方案 |
| [docs/17-w-fix-IMPL-PROMPT.md](docs/17-w-fix-IMPL-PROMPT.md) | W-fix 缺陷修复包实施交接：Web 离线操作反馈、Tab5 时间本地化、契约诚实化注记 | 交接文档（2026-09-02 已实施，证据 [review/w-fix-evidence.md](docs/review/w-fix-evidence.md)；Tab5 实机 ⚠️） |
| [docs/18-w-fix-2-IMPL-PROMPT.md](docs/18-w-fix-2-IMPL-PROMPT.md) | W-fix-2 backlog 小合同：send 默认 title、Mac callback POST-only、mac-surface 默认 device id、WS 稳定错误码、ntfy priority 配置开关、列表行内草稿保留、Tab5 read/dismiss 失败恢复 | 交接文档（已实施），证据 [review/w-fix-2-evidence.md](docs/review/w-fix-2-evidence.md) |
| [docs/19-routing-presentation-dimensions-plan.md](docs/19-routing-presentation-dimensions-plan.md) | 路由与呈现维度扩展契约方案（事×端×时；source / acknowledged 两组 owner choice） | 契约方案（c3 有效 GREEN 定稿；§9 已裁 D1=S1 / D2=A） |
| [docs/20-contract-upgrade-IMPL-PROMPT.md](docs/20-contract-upgrade-IMPL-PROMPT.md) | 三份核心契约 1.1.0 一次性升版施工合同（S0–S6 竖切、阶段版本矩阵、两种互斥 rollback、红线） | 交接文档（S3 c2 有效 GREEN；已实施于 `d492d04` / `7e02e1e`；历史 P2 sweep 见 [triage §7](docs/review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md)） |
| [docs/21-daily-use-convergence-plan-Astra.md](docs/21-daily-use-convergence-plan-Astra.md) | 日用闭环与 Watch Lite 方案（r3） | 历史方案（W0 原型已提交，CORE 修复已并入；现行范围见 docs/README） |
| [docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md](docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md) | 日用闭环 / Watch Lite 施工合同（r3） | 历史交接（W0/CORE 后续已分别实施；不重复派发，真实腕上 / 审批 / 上架不由原型证明） |
| [个人多端接入方案](docs/plan/2026-09-09-personal-multi-surface-integration-plan.md) | r6：复用已有实现，核心授权/来源/同步先行，完整15目标；[图集](docs/image2code/20260909-2202-octoooo-first-wave/README.md)；[完整实施prompt](docs/plan/2026-09-09-personal-multi-surface-integration-plan-IMPL-PROMPT.md) | r6 核心软件已并入主线，跨仓候选及未完成的 C2 边界见 docs/profiles/r6-surfaces.md |
| [docs/review/2026-09-05-main-consolidation-Astra.md](docs/review/2026-09-05-main-consolidation-Astra.md) | 2026-09-05 本地分支 / worktree 整合说明 | 整合边界（开发代码可整合 ≠ 生产就绪） |
| [docs/contracts/](docs/contracts/README.md) | Provider inventory、Activity、事件信封三份 JSON Schema 与 validator profile | canonical · 机器契约 |
| [firmware/tab5/](firmware/tab5/README.md) | ESP32-P4 两阶段固件、ESP32-C6 配套固件与实机步骤 | 实现与硬件验收手册 |
| [全局前端录音规范](docs/brand/design-translation.md#跨端录音统一规范2026-10-19) | 默认最长 180 秒、真实音量动效、清晰反馈与跨端验收要求 | canonical · 跨端前端要求；适配状态另记 |
| [surfaces/](surfaces/README.md) | Apple / Android / HarmonyOS / Wear / GT3 原生 Surface 工程与各平台模拟器门禁（2026-09-15 自 AI_Monitor r6 候选并入） | 实现；模拟器级证据，真机签名/推送/GT3 SDK 见 docs/profiles/r6-surfaces.md |
| [experiments/ipad2-monitor/](experiments/ipad2-monitor/README.md) | iPad 2 / iOS 9 旧设备作弱显示终端的独立实验：ES5 页面 + 15 s 快照轮询、假数据；不接网关、不进 `pnpm gate` | 实验（spike，soak 结论待回填 docs/05） |
| [docs/00-inputs/gpt-pcf-v1.1.md](docs/00-inputs/gpt-pcf-v1.1.md) | GPT "Personal Computing Fabric v1.1" 方案原文（参考输入，非定案） | 输入存档 |
| [docs/00-inputs/personal-ai-terminal-v0.1.md](docs/00-inputs/personal-ai-terminal-v0.1.md) | Personal AI Terminal v0.1 原文（参考输入，非施工授权；§50/§51 不是本仓指令） | 输入存档 |
| [docs/review/](docs/review/2026-08-28-codex-cross-review.md) | 外部对抗评审记录与 triage 裁决 | 评审档案 |
| docs/private/ | 具名边界 runbook 等真实环境映射 | 私有层（gitignored，永不入公开快照） |

## 三句话立场（详见 docs/03）

1. 值得做、时机对：MCP 已是 AI 工具/上下文接入层的广泛采用协议、OpenClaw 验证了
   个人网关模式、Espressif 官方已有 esp-openclaw-node 设备端组件——"不造轮子"的供给是够的。
2. GPT 方案当概念地图用，不当施工图用：九大自研核心砍到三个
   （Activity 统一已读、Provider 清单+规则路由、廉价 Decision Ledger），其余复用或后置。
3. 铁律：每个里程碑必须包含真实设备上肉眼可见的端到端行为，**并通过预先列明的门禁**——
   可见行为是必要条件，不是充分条件；死于脚手架，活于场景。

最近一次一周源码整合、双向追踪、修复与验证见[10月4日核对报告](docs/review/2026-10-04-week-reconciliation.md)。历史方案/设备/发布状态保持其各自证据边界。
