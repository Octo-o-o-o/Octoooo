# Anyvia × OctoDesk：完整接入方案与双仓实施入口

日期：2026-10-22。交付类型：源码调查、官方协议调研、两个子 agent 交叉审查后的设计和实施交接。**本轮没有改产品代码，没有宣称两仓已经接通。**

## 结论

可以接入，但两仓都需要开发。Anyvia 已有设备入口、Agent Host、执行账本和多种 Agent 接入；OctoDesk 已有原生运行、Steward、调度和 Memory。缺口集中在持久外部控制、用户级调度、长期目标 Loop、双端状态与审批、Memory 全生命周期，以及个人安装和真实联调。只添加一个 MCP 服务器或只读状态接口无法完成这次目标。

完整产品体验：在 Anyvia 配对 OctoDesk，选择工作区与 Agent，立即/定时/按事件启动任务或有界目标 Loop；两端查看同一运行进度、审批、产物和用量，暂停/续跑/停止；按授权双向使用 Memory、审核候选、纠错与遗忘；断网、重启、撤权后仍可核实真实状态。

## 两个项目分别使用哪份方案和 Prompt

| 在哪个项目开会话 | 本仓方案 | 直接粘贴的完整实施 Prompt |
|---|---|---|
| Anyvia（当前目录名 Octoooo） | [Anyvia 实施方案](10-ANYVIA-PLAN.md) | [Anyvia 实施 Prompt](11-ANYVIA-IMPL-PROMPT.md) |
| OctoDesk | [OctoDesk 实施方案](20-OCTODESK-PLAN.md) | [OctoDesk 实施 Prompt](21-OCTODESK-IMPL-PROMPT.md) |

整个资料包同时放到两个仓库的 `docs/plan/2026-10-22-octodesk-full-integration/`。请复制对应 Prompt 的正文到对应项目的新会话；不要只复制工作包标题。Prompt 会要求读取同仓完整资料，因此换机器时也要带上整个目录。本轮不替用户新建或发送项目会话。

可以并行开始。Anyvia 先产出共同 schema/兼容向量包，OctoDesk 同时补原生领域缺口；随后交换固定版本制品，跑真实两仓联调。若串行，按 **Anyvia → OctoDesk → 返回 Anyvia 原会话联调**，并保留 OctoDesk 会话修复本仓联调问题。两仓互相依赖，不能承诺各自尚未拿到真实对端时，单次独立会话就已完成整体验收。

## 协议决定及旧接入处理

采用 A2A 1.0 的标准任务接口，MCP 2026-07-28 的工具/上下文能力，ACP v1 或各厂商原生运行时，再以 Host v2 和最小领域扩展补可靠控制。所有入口共用同一命令与执行账本，不新增第二套执行者。[官方来源、现有版本、兼容矩阵与迁移裁决](01-PROTOCOL-RESEARCH.md)均已写入完整研究。

- Codex 保留 app-server；Claude Code 保留 Agent SDK；Grok Build 和适用 coding agents 保留 ACP v1。版本/schema 漂移要核实并修复，不盲目升级全局 alpha。
- 两仓已经支持 MCP 2026-07-28；本次补 Tasks、Memory 和兼容缺口，避免重复重写。
- Muse 消费产品与 Muse Code、Grok Bot 与 Grok Build 分开建模。消费产品的入站工具连接不能冒充 Anyvia 可反向控制其聊天。
- A2A/MCP 没有涵盖的 Loop、调度权威、审批绑定、Memory 遗忘和恢复语义明确写入版本化扩展；ACP v2 Draft 不作为稳定前置。

## 两仓职责和完整范围

| Anyvia 主责 | OctoDesk 主责 |
|---|---|
| 共同协议包、A2A 标准 Gateway、Host v2/provider adapter | 认证的本机 integration 入口、持久 inbox/outbox、原生映射 |
| 个人 SQLite 组合安装、强身份、跨机恢复锚服务 | 原生任务/会话/计划、真实控制与审批处理 |
| 用户级定时/事件调度、唯一 dispatch、状态投影 | 有界目标 Loop、安全点、checkpoint、恢复与预算 |
| 全交互端的任务/Loop/Schedule/Memory/审批界面 | 本地 Scheduler 缺陷修复、authority 协调与原生 UI |
| Memory 授权出口/回执/候选/遗忘传播 | Memory 原服务授权查询/注入/候选/遗忘与旧会话处理 |
| 既有 provider 回归、联合 runner、整体证据汇总 | 原生 conformance、安装候选、目标平台与执行证据 |

共同合同涵盖连接、身份、持久幂等、事件重放、调度迁移、目标 Loop、审批、Memory、产物、费用、UI、安装、升级、撤权、恢复和卸载。各方案提供源码入口、工作包、依赖和验证要求。细节冲突时，以[联合合同](00-INTEGRATION-CONTRACT.md)和[协议裁决](01-PROTOCOL-RESEARCH.md)为准；源码调查中的历史建议不是另一份规范。

## 完成标准

联合合同列出 **J01–J22** 场景，协议文件列出 **P01–P08**。必须有真实两仓候选、真实执行、可打开产物、用户界面、异常恢复和目标平台证据；包括有边界的 72 小时长稳。测试 peer、模拟时钟和只通过单仓单元测试都不能替代真实联调。72 小时是本次提出的验收目标，并非已验证结果；使用可停止的隔离负载，不能为凑时长无界收费或真实外发。

单仓已实现但真实对端或必要环境未就绪，标记 `IMPLEMENTED_PENDING_JOINT_ACCEPTANCE` 或具体 `BLOCKED`，继续所有不依赖阻塞的工程。只有全部必需能力及适用联合门禁关闭才标 `INTEGRATION_ACCEPTED`。历史第三方消费账号未验证要单列，不能冒称通过，也不能成为无关 OctoDesk 主链的隐藏前提。

## 调查与交叉审查资料

- [Anyvia 源码调查](research-anyvia.md)、[现有厂商接入协议调查](research-existing-protocols.md)。
- [OctoDesk 源码调查](research-octodesk.md)、[标准适配调查](research-standard-fit.md)。
- [Anyvia agent 交叉评审](review-by-anyvia-agent.md)、[OctoDesk agent 交叉评审](review-by-octodesk-agent.md)。
- [问题闭合与最终设计审查](90-CROSS-REVIEW.md)。

两仓勘察时均有大量现存未提交改动；实施 Prompt 明确保护这些内容，不 reset/clean，不把旧 HEAD 当现有工作区全部内容。此目录是新增设计交付，产品实施、真实测试、部署及发布状态均未因此改变。
