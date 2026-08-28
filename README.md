# Octoooo（工作名）

**单人尺度的设备 × AI 织网**：让任何设备成为输入口，让输出出现在当下最合适的那块屏上，
让一条事项在所有设备间共享唯一的权威状态（读没读，只记一次）。
用薄核心契约 + adapter 组合既有生态实现，不重新造轮子。第一块要点亮的屏：M5Stack Tab5。

> 当前状态：**完整织网 v1 收口**（2026-08-28）：薄网关、统一 Activity、Web/Mac/ntfy Surface、
> 可解释路由、Tab5 固件和部署运维包均已实现。自动门禁与 ntfy 手机真机链已通过；Tab5 尚未到货，
> 实机上屏/触摸仍为 ⚠️；Mac mini 的真实 launchd 注册仍等待 owner 选择部署窗口。
> 交接 prompt 见 docs/07（早先的 Spike→M0 分段计划已被此裁定取代，见 docs/05 §0 范围修订）。
> 不设上线预期，"慢而正"优先于"快而糙"，按完整工程标准建设、不设日历排期（docs/01 §6）。
> 是否开源未定，但仓库按可开源卫生标准维护：不入库凭据与本机路径，
> 真实环境信息集中于标注了私有层的文件与 gitignored 的 docs/private/。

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
cp .env.example .env
chmod 600 .env
pnpm dev
```

另一个终端执行：

```sh
curl --fail --silent http://127.0.0.1:8787/health
pnpm exec tsx src/cli.ts send "hello"
```

浏览器打开 `http://127.0.0.1:8787/`，核对六位码后运行
`pnpm exec tsx src/cli.ts pair approve <code>`。完整配置、Surface、备份、恢复和 launchd 步骤见
[运行手册](docs/08-runbook.md)。一条本地 CI 等价门禁为：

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
| [docs/08-runbook.md](docs/08-runbook.md) | 启动、配对、投递、Surface、备份、launchd、日志与恢复 | canonical · 运维手册 |
| [docs/contracts/](docs/contracts/README.md) | Provider inventory、Activity、事件信封三份 JSON Schema 与 validator profile | canonical · 机器契约 |
| [firmware/tab5/](firmware/tab5/README.md) | ESP32-P4 两阶段固件、ESP32-C6 配套固件与实机步骤 | 实现与硬件验收手册 |
| [docs/00-inputs/gpt-pcf-v1.1.md](docs/00-inputs/gpt-pcf-v1.1.md) | GPT "Personal Computing Fabric v1.1" 方案原文（参考输入，非定案） | 输入存档 |
| [docs/review/](docs/review/2026-08-28-codex-cross-review.md) | 外部对抗评审记录与 triage 裁决 | 评审档案 |
| docs/private/ | 具名边界 runbook 等真实环境映射 | 私有层（gitignored，永不入公开快照） |

## 三句话立场（详见 docs/03）

1. 值得做、时机对：MCP 已是 AI 工具/上下文接入层的广泛采用协议、OpenClaw 验证了
   个人网关模式、Espressif 官方已有 esp-openclaw-node 设备端组件——"不造轮子"的供给是够的。
2. GPT 方案当概念地图用，不当施工图用：九大自研核心砍到三个
   （Activity 统一已读、Provider 清单+规则路由、廉价 Decision Ledger），其余复用或后置。
3. 铁律：每个里程碑必须包含真实设备上肉眼可见的端到端行为，**并通过预先列明的门禁**——
   可见行为是必要条件，不是充分条件；死于脚手架，活于场景。
