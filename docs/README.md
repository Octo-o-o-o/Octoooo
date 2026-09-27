# Anyvia 文档入口

> 2026-09-16 显示名由 Octoooo 改为 Anyvia。CLI、环境变量、协议头、bundle id 与目录名未改；历史文档中的 Octoooo 指同一项目。

现行实现与运维从本页进入。带日期的评审、交接和原始输入保留其历史语义，不把旧状态当成当前状态，也不把方案当成已实现功能。

本轮架构首轮的公共入口见 [合同二开与本地检查](architecture-development.md)、[本地合同包](../protocol/README.md) 和 [实施记录](review/2026-09-22-architecture-p0-p1-execution.md)。P0/P1 后续见 [复核与修复记录](review/2026-09-22-architecture-p0-p1-review.md)；本轮收敛前置问题与 P2 的当前状态见 [P2 实施记录](review/2026-09-22-architecture-p2-execution.md)，范围依据 [P2 实施交接](review/2026-09-22-architecture-p0-p1-review-IMPL-PROMPT.md)。P2 修复后的当前候选见 [P2 复核](review/2026-09-22-architecture-p2-review.md)，后续范围见 [一次连续实施交接](review/2026-09-22-architecture-p2-review-IMPL-PROMPT.md)。

连续实施的原始结果见 [可靠性、独立交付与平台边界执行记录](review/2026-09-22-architecture-continuation-execution.md)；当前修复后候选见 [连续实施复核](review/2026-09-22-architecture-continuation-review.md)，下一步见 [剩余验收与整合准备](review/2026-09-22-architecture-continuation-review-IMPL-PROMPT.md)。剩余验收后的最新候选见 [验收与整合复核](review/2026-09-22-architecture-acceptance-review.md)，准备方式见 [环境清单](review/2026-09-22-architecture-environment-handoff.md)，后续使用 [最新交接 Prompt](review/2026-09-22-architecture-acceptance-review-IMPL-PROMPT.md)。贡献入口见 [CONTRIBUTING](../CONTRIBUTING.md)，仓外运行与回滚见 [本地发行说明](architecture-delivery.md)。

当前执行策略：先完成模拟器/合成环境调试、目标编译与架构整合，全部物理设备验收集中到对应平台正式发布前。真机待验不阻塞当前开发/整合，也不等于该平台已通过正式发布验收；详见上方环境清单和最新交接 Prompt。

| 入口 | 用途 |
|---|---|
| [主线整合与双向核对](review/2026-09-13-main-reconciliation.md) | 当前核对范围、缺陷裁决、门禁、review 和发布状态 |
| [r8 验收记录（09-20）](review/2026-09-20-r8-acceptance.md) | 历史记录。当时的三类金额单位没有进入现行合同；现行用量是 `used_percent` 与 `token_count`。该轮 Harmony 运行时、弱端和专用屏边界未关闭 |
| [资料包对照（09-12）](review/2026-09-12-knowledge-pack-reconciliation.md) · [r6 后复核（09-15）](review/2026-09-15-knowledge-pack-followup.md) | ChatGPT 资料包 24 环节与 Demo 的逐项裁决；09-15 记录 r6 之后仍成立的缺口、本次实施与未采纳项 |
| [决策与时间线](05-open-questions-and-next.md) | 已定方向及后续修订，以最新日期为准 |
| [运行手册](08-runbook.md) | 本机启动、配对、授权、备份与恢复 |
| [可选管理面补齐](plan/2026-09-20-optional-management-console.md) | 设备与 AI 接入清单、暂停/恢复、权限编辑及本轮验收范围；本地候选，未部署 |
| [GM800 Linux 智慧屏方案](plan/2026-09-21-gm800-linux-display-plan.md) | 已定稿：独立弱屏 + Qt LinuxFB。2026-09-21 真机 LinuxFB 出图、网关可达；能力门未整体通过 |
| [核心协议](contracts/README.md) | 1.0/1.1 兼容和语音/用量边界 |
| [语音项目与任务会话方案＋实施 Prompt](plan/2026-09-21-voice-project-conversations.md) | 独立检查、双参考对照、项目新会话/原会话续问、queue/steer；本地候选，隔离原生与 iOS 模拟器已验，未部署 |
| [设备语音助手契约](contracts/voice-assistant.md) | 能力协商、audio 上传与终态、助手查询、确认执行、迟到与隐私 |
| [语音助手设备接入](profiles/voice-assistant-onboarding.md) | 新设备适配接口、参考实现、诊断与分层验收清单 |
| [r6 增量协议](contracts/1.2.0/README.md) | 1.2 资源、对象授权、快照和增量 |
| [多端边界](profiles/r6-surfaces.md) | 各项目客户端、TLS、推送与 C2 未验事项 |
| [固件](../firmware/README.md) | Tab5 与 Passport 独立构建及历史真机记录 |
| [个人多端方案](plan/2026-09-09-personal-multi-surface-integration-plan.md) | r6 产品方向与范围；源码状态以当前核对为准 |
| [r7 真实闭环方案](plan/2026-09-15-real-loop-r7-plan.md) · [交接 prompt](plan/2026-09-15-real-loop-r7-plan-IMPL-PROMPT.md) · [执行记录](review/2026-09-15-r7-execution.md) | 从软件全绿到真实来源/设备/通知/恢复/七天日用；D1–D11 完成定义与 2026-09-15 逐项状态、仍待完成项 |
| [Siri / 快捷指令接入方案](plan/2026-09-16-siri-shortcuts-plan.md) · [交接 prompt](plan/2026-09-16-siri-shortcuts-plan-IMPL-PROMPT.md) · [执行记录](review/2026-09-16-siri-execution.md) | 已实施：设备入口 HTTP 文本助手、iOS App Shortcuts 与中文别名；P2 已在 iPhone Air 上跑通语音查询 |
| [助手用量查询](plan/2026-09-16-assistant-usage-plan.md) · [执行记录](review/2026-09-16-assistant-usage-execution.md) | 文本助手增加只读 `usage.overview`；现网已重启，iPhone Air 已装 1.0.3，HTTP 用量查询已验。2026-09-20 起 CodexBar `devin`、`grok`（Grok Build）与 `zai`（GLM）进入用量投影。2026-09-21 起网关扫描官方 Kimi Code / ZCode 及 DSH、CodeBuddy、OpenCode、Qwen、Qoder 等本机会话；Kimi / GLM 只投影订阅百分比，无订阅的 agent 投影 24h/7d token，同一 agent 内多 Provider 分账户展示 |
| [P240 可行性](P240_FEASIBILITY.md) | 音频、按键实测与尚不支持的功能 |

`00-inputs/` 是参考输入；`review/` 是带日期的历史证据与新审查；`device-surface-kit/` 和 `image2code/` 是合成设计材料。设计图不能证明原生实现、物理设备或真实来源完成。旧报告中的控制面绝对路径和 ignored artifact 只在当时本机有效，源码仓库不公开私有证据或凭据。最新架构剩余验收与整合准备：见 [连续实施记录追加段](review/2026-09-22-architecture-continuation-execution.md#剩余验收与整合准备2026-09-22-追加)，历史整合候选在 `artifacts/architecture-acceptance-integration/`；代码验收基线在 `artifacts/architecture-acceptance-review/`，包含后续文档与本次 Harmony 顺序补验的最新完整候选在 `artifacts/architecture-simulator-continuation/`。
