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
| Activity | 一条面向人的事项，有**唯一权威生命周期状态**（如 unread / read / acknowledged / dismissed / resolved）。三份核心契约之一。 |
| read | Activity 的权威状态之一：人已阅读。`read` 是否导致某 Surface 上隐藏属 presentation policy，不属于 read 的定义。 |
| acknowledged | 收到显式交互信号（点击、action 回调）。**不得等同 read**；无回调时该 Surface 侧状态为 unknown。 |
| delivery / presentation 状态 | 每个 Surface 各自维护的送达/展示状态，区别于 Activity 的权威生命周期状态。 |
| Session | 可跨设备继续的交互上下文（v0 仅最简实现）。 |
| correlation_id | 贯穿 Intent→事件→呈现全链路的关联 id，Decision Ledger 的最小载体。 |
| Decision Ledger | 决策留痕：v0 = correlation_id + append-only 日志；可解释报告后置。 |
| Spike S0-S3 | 本项目当前阶段的四个技术实验（S1.5 为 S1 的子验收，不单独计数）。**与 SayDo 文档中的 S0-S3 风险分级无关**；引用后者一律写"SayDo 风险分级"，不裸写 S*。 |
| M0 / M1+ | M0 = 当前阶段唯一授权的里程碑；M1 及以后为非授权路线图示意，动工前逐个立项。 |
| v0 / v1 | 泛指"当前最小实现 / 第一个成型版本"，非排期编号；正式排产只认 S* 与 M*。 |
| integration_mode | Provider 的集成方式预判（native / official-api / bridge / automation / receiver-only / hack）。可靠度（reliability）维度待核心契约定稿再引入。 |
| integration_reliability | Provider 集成路径的证据化可靠度（high / medium / low / unverified / TBD）；与 integration_mode 正交。核心契约 v1 起启用。 |
| 证据四档 | `[存在]`（该项目/组件存在）→ `[上游声明支持]` → `[本项目实机构建通过]` → `[端到端通过]`。断言只能标注实际达到的档位。 |
| owner | 本项目唯一决策人（单人尺度）；数据结构预留字段名。 |
