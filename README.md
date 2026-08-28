# Octoooo（工作名）

**单人尺度的设备 × AI 织网**：让任何设备成为输入口，让输出出现在当下最合适的那块屏上，
让一条事项在所有设备间共享唯一的权威状态（读没读，只记一次）。
用薄核心契约 + adapter 组合既有生态实现，不重新造轮子。第一块要点亮的屏：M5Stack Tab5。

> 当前状态：**实施阶段**（2026-08-28 起）：一次性连续施工"完整织网 v1"，执行主体 Codex，
> 交接 prompt 见 docs/07（早先的 Spike→M0 分段计划已被此裁定取代，见 docs/05 §0 范围修订）。
> 不设上线预期，"慢而正"优先于"快而糙"，按完整工程标准建设、不设日历排期（docs/01 §6）。
> 是否开源未定，但仓库按可开源卫生标准维护：不入库凭据与本机路径，
> 真实环境信息集中于标注了私有层的文件与 gitignored 的 docs/private/。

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
