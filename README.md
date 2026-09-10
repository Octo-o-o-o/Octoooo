# Octoooo（工作名）

**单人尺度的设备 × AI 织网**：让任何设备成为输入口，让输出出现在当下最合适的那块屏上，
让一条事项在所有设备间共享唯一的权威状态（读没读，只记一次）。
用薄核心契约 + adapter 组合既有生态实现，不重新造轮子。第一块要点亮的屏：M5Stack Tab5。

> 当前状态：**契约 1.1.0 升版已有提交**
> `d492d04b7e8206811ddbe08705dca6dba2f90098`（S0–S6 实施）与
> `7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d`（唯一 final P2 sweep 收口）；历史 sweep
> 台账见 [triage §7](docs/review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md)。
> 开发代码可以整合，不等于生产就绪或项目全部完成；边界见
> [2026-09-05 整合说明](docs/review/2026-09-05-main-consolidation-Astra.md)。
> [docs/21](docs/21-daily-use-convergence-plan-Astra.md) /
> [docs/22](docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md) 为 r3 方案与施工合同，
> **尚未实施**；默认 W0 只读原型，CORE 须明确选择。docs/10 软件出口、2026-09-02 文档 ↔ 实施
> 对账、W-fix-2、docs/19 D1=S1 / D2=A 与 docs/20 施工合同评审 GREEN 是**历史阶段**；
> 其测试与门禁只称历史，不宣称是此次整合的新门禁通过。
> [docs/10](docs/10-no-tab5-readiness-IMPL-PROMPT.md) 的软件门禁为历史 `LOCAL_GREEN`（2026-08-31 三引擎补绿）；
> 跨设备加固、Web Surface 重设计与 PWA、Tab5 列表式 UI、W-fix 与 W-fix-2 均已实施
> （W-fix-2 证据 [w-fix-2-evidence](docs/review/w-fix-2-evidence.md)）；历史文档 ↔ 实施
> 双向对账、零上下文 Codex 交叉评审与门禁记录见 [对账 readback](docs/review/2026-09-02-docs-vs-implementation-readback.fable.md)。
> [docs/19](docs/19-routing-presentation-dimensions-plan.md) 契约方案经 c3 有效 GREEN 定稿，
> owner 已裁 D1=S1 / D2=A（§9）；[docs/20](docs/20-contract-upgrade-IMPL-PROMPT.md) 是其施工合同
> （S3 c2 有效 GREEN，`validate_handoff.py` valid），升版已落盘。三份 schema、
> `devices.yaml` 与代码已为 1.1.0。其余候选（docs/11 T0、docs/15 E1、docs/22 W0/CORE）仍按
> [docs/05 §3.1](docs/05-open-questions-and-next.md) 由 owner 裁决，不因本整合写成已授权；
> [docs/09](docs/09-cross-device-hardening-IMPL-PROMPT.md) 只作历史记录，已被 docs/10 supersede。
> 编译或门禁不等于 Mac mini / iPad / Windows / Harmony / Tab5 实机端到端交付。
> `pnpm test:browser` 默认 Playwright Chromium；`pnpm test:browser:all` 另跑 Firefox 与 WebKit。
> WebKit 是兼容预演，不是 Safari/iPad 真机。Tab5 未到货，上屏/触摸仍为 ⚠️；launchd 真实注册、
> 正式系统激活与真实 ntfy 推送尚未执行。
> 不设上线预期，"慢而正"优先于"快而糙"，按完整工程标准建设、不设日历排期（docs/01 §6）。
> 是否开源未定，但仓库按可开源卫生标准维护：不入库凭据与本机路径，
> 真实环境信息集中于标注了私有层的文件与 gitignored 的 docs/private/。
> 2026-08-31 起另有新产品规划 [docs/11](docs/11-existing-agent-terminals-plan.md)：在用户已有的
> Codex / Claude Code 等 Agent 上做 iOS 与 Android 同期终端。它**不**自动承接代码实施，
> 也不能把 docs/10 未完成的物理验收报绿。
> 当前 T0 只完成只读探测准备；[docs/13](docs/13-agent-connection-findings.md) 与
> [Agent 接入矩阵](docs/agent-connection-matrix.json) 的 `t0_connection_status` 保持
> `NOT_VERIFIED`，不代表真实会话已接入。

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
`pnpm exec tsx src/cli.ts pair approve <code> --target web-surface`。完整配置、Surface、备份、
恢复、设备 list/revoke/rotate 和 launchd 步骤见 [运行手册](docs/08-runbook.md)。跨设备验收记录用
`pnpm evidence:devices -- --input docs/device-evidence-template.json --output docs/private/device-evidence`，
模板见 [docs/device-evidence-template.json](docs/device-evidence-template.json)。模板示例默认是
skipped/warning，不表示本轮已跑过；物理项保持 ⚠️，helper 不会自动标成 ✅。
`pnpm gate` 含 Chromium smoke；三引擎用 `pnpm test:browser:all`。一条本地 CI 等价门禁为：

```sh
pnpm gate
```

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
| [docs/21-daily-use-convergence-plan-Astra.md](docs/21-daily-use-convergence-plan-Astra.md) | 日用闭环与 Watch Lite 方案（r3） | 方案（尚未实施；默认 W0 只读原型，CORE 须明确选择） |
| [docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md](docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md) | 日用闭环 / Watch Lite 施工合同（r3） | 交接文档（尚未派发实施；策略合同仍有效；默认 W0，不部署整套核心；真实腕上 / 审批 / 上架不在 W0） |
| [个人多端接入方案](docs/plan/2026-09-09-personal-multi-surface-integration-plan.md) | r5：任务＋用量常驻、15目标形态；[图集](docs/image2code/20260909-2202-octoooo-first-wave/README.md)；[完整实施prompt](docs/plan/2026-09-09-personal-multi-surface-integration-plan-IMPL-PROMPT.md) | 视觉方向已认可，待新会话采用交接实施；既有CORE/W0历史不变 |
| [docs/review/2026-09-05-main-consolidation-Astra.md](docs/review/2026-09-05-main-consolidation-Astra.md) | 2026-09-05 本地分支 / worktree 整合说明 | 整合边界（开发代码可整合 ≠ 生产就绪） |
| [docs/contracts/](docs/contracts/README.md) | Provider inventory、Activity、事件信封三份 JSON Schema 与 validator profile | canonical · 机器契约 |
| [firmware/tab5/](firmware/tab5/README.md) | ESP32-P4 两阶段固件、ESP32-C6 配套固件与实机步骤 | 实现与硬件验收手册 |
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
