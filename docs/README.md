# Octoooo 文档入口

现行实现与运维从本页进入。带日期的评审、交接和原始输入保留其历史语义，不把旧状态当成当前状态，也不把方案当成已实现功能。

| 入口 | 用途 |
|---|---|
| [主线整合与双向核对](review/2026-09-13-main-reconciliation.md) | 当前核对范围、缺陷裁决、门禁、review 和发布状态 |
| [决策与时间线](05-open-questions-and-next.md) | 已定方向及后续修订，以最新日期为准 |
| [运行手册](08-runbook.md) | 本机启动、配对、授权、备份与恢复 |
| [核心协议](contracts/README.md) | 1.0/1.1 兼容和语音/用量边界 |
| [r6 增量协议](contracts/1.2.0/README.md) | 1.2 资源、对象授权、快照和增量 |
| [多端边界](profiles/r6-surfaces.md) | 各项目客户端、TLS、推送与 C2 未验事项 |
| [固件](../firmware/README.md) | Tab5 与 Passport 独立构建及历史真机记录 |
| [个人多端方案](plan/2026-09-09-personal-multi-surface-integration-plan.md) | r6 产品方向与范围；源码状态以当前核对为准 |
| [P240 可行性](P240_FEASIBILITY.md) | 音频、按键实测与尚不支持的功能 |

`00-inputs/` 是参考输入；`review/` 是带日期的历史证据与新审查；`device-surface-kit/` 和 `image2code/` 是合成设计材料。设计图不能证明原生实现、物理设备或真实来源完成。旧报告中的控制面绝对路径和 ignored artifact 只在当时本机有效，源码仓库不公开私有证据或凭据。
