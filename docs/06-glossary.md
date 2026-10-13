# 06 · 术语表

> 全仓术语的唯一口径（依 2026-08-28 Codex 交叉评审 C1 建立）。文档间用词冲突时以本表为准。

| 术语 | 定义 |
|---|---|
| Provider | 向系统提供一种或多种能力的实体（设备/计算节点/AI 服务/人）。 |
| Capability | Provider 声明的一项能力（显示、音频、输入、计算等）。 |
| Surface | 面向人的呈现端（一块屏 / 一个喇叭 / 一条通知通道）。 |
| source adapter | 把某个来源（AI 会话、任务系统等）的事件接入网关的适配器。 |
| surface adapter | 把网关事件渲染到某个 Surface 的适配器。 |
| 事件信封（envelope） | 网关内统一的事件外层结构（id、correlation_id、类型、时间、source、subject、安全元数据、独立版本载荷）。三份核心契约之一。 |
| Activity | 一条面向人的事项，有**唯一权威生命周期状态**（unread / read / dismissed）。三份核心契约之一。权威状态不含 `acknowledged`，也不含 `resolved`。当前契约版本 `1.1.0`；`1.0.0` 仅为历史只读（`docs/contracts/history/`）。 |
| Activity.source | 1.1 冗余字段 `{id, kind:"source"}`，与同一事务写入的 `activity.created` 信封 `source` 双写；`id` 必须是当前 allowlisted Provider。客户端自报 `source` 无授权效力。 |
| read | Activity 的权威状态之一：人已阅读。`read` 是否导致某 Surface 上隐藏属 presentation policy，不属于 read 的定义。 |
| acknowledged | delivery / Surface 的显式点击或 action 回调。**不得等同** Activity 权威状态 `read`，也不是 Activity 权威生命周期的一员。无回调不把 delivery 钉成单一状态；正式路径在成功发送后可为 `delivered`。 |
| delivery / presentation 状态 | 每个 Surface 各自维护的送达/展示状态，区别于 Activity 的权威生命周期状态。1.1 delivery 增加吸收终态 `read` / `dismissed`。 |
| Session | 可跨设备继续的交互上下文。当前 **deferred**（docs/05 backlog），不是 v0 已交付的最简实现。docs/11 规划的是外部 AgentSession 投影，不是自建 Session 引擎。 |
| AgentSession 投影 | 用户选中的原 Agent 会话在本仓的只读/受控镜像（产品、宿主、源端会话 ID、liveness、来源时间、stale）。执行权威在原 Agent。 |
| Terminal profile | Pocket / Desk 等呈现与输入布局。**不是** DeviceRole（surface/source/observer），也不是 Agent 产品名。 |
| 安卓智慧屏 | 插电固定、带屏的桌面电器（Nest Hub / 带屏音箱一类），`form_factor=ambient` 且 `mobility=fixed`。仓库 id `gm800-smart-display`，包名 `org.octoooo.r6.display`。**不是** Android 手机、平板或 `android-tbd`。同机 Ubuntu 面是 `gm800-smart-display-linux`，另配身份，不是这个 APK。 |
| Host Bridge | 跑在原 Agent 宿主上的薄适配：具名协议接入、事件归一化、受控输入转交。不规划任务、不执行工具、不另造网关。 |
| observe / official-handoff / resume-idle / live-control / unavailable | 接入能力五档。resume/fork 不得冒充接管活跃原会话；官方接口存在不代表本项目接通。见 docs/11。 |
| T0–T3 | docs/11 的产品阶段（接入验证 → 只读投影 → 双端交互 → 受控输入）。**不是**当前授权施工闸；当前软件/实体边界见 docs/README.md，docs/10 已是历史。 |
| correlation_id | 贯穿 Intent→事件→呈现全链路的关联 id，Decision Ledger 的最小载体。 |
| Decision Ledger | 决策留痕：correlation_id + append-only 日志；CLI `octo why` 可解释单条路由。完整报告 UI 仍后置（docs/05 backlog），不要把 CLI why 写成尚未交付，也不要把报告 UI 写成已实现。 |
| Spike S0-S3 | 历史阶段的四个技术实验（S1.5 为 S1 的子验收，不单独计数）。**与 SayDo 文档中的 S0-S3 风险分级无关**；引用后者一律写"SayDo 风险分级"，不裸写 S*。当前状态见 docs/README.md，不把这些 spike 当成进行中的授权施工。 |
| M0 / M1+ | 历史排期用语。当前阶段以 docs/README.md 和 docs/05 最新增量为准，旧 docs/10 阶段已结束；M1 及以后仍为非授权路线图示意，动工前逐个立项。 |
| v0 / v1 | 泛指"当前最小实现 / 第一个成型版本"，非排期编号；现行状态以 docs/README.md 为准，不把 S*/M* 当成当前授权闸。 |
| Playwright WebKit | Playwright 自带的 WebKit 构建，用于浏览器兼容预演；**不是** Safari 或 iPad 真机。 |
| integration_mode | Provider 的集成方式预判（native / official-api / bridge / automation / receiver-only / hack）。与 `integration_reliability` 正交；可靠度已在核心契约与 `devices.yaml` 启用，不是待定稿项。 |
| integration_reliability | Provider 集成路径的证据化可靠度（high / medium / low / unverified / TBD）；与 integration_mode 正交。核心契约 v1 已启用。 |
| 证据四档 | `[存在]`（该项目/组件存在）→ `[上游声明支持]` → `[本项目实机构建通过]` → `[端到端通过]`。断言只能标注实际达到的档位。 |
| owner | 本项目唯一决策人（单人尺度）；数据结构预留字段名。 |
