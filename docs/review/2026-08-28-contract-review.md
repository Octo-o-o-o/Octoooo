# 核心契约零上下文对抗评审与修复回执

> 评审：独立 `gpt-5.6-sol` 只读会话；范围为三份核心 schema 对照安全红线与术语表。
> 原始结论：无 P0，3 项 P1，4 项 P2。本文记录实施会话逐项核实后的修复，不替代最终 readback。

## Triage

| 项目 | 原级别 | 核实 | 处置 |
|---|---:|---|---|
| Surface 可伪报 owner trust / 高权限事件 | P1 | 成立 | Surface 强制 untrusted + L0/L1 + 无副作用 + event type allowlist；有副作用事件强制 owner |
| Provider / delivery 逻辑 ID 可重复 | P1 | 成立 | reference validator 增加 `uniqueBy` 语义门禁；source id 使用 Provider ID pattern，网关不接受客户端自报 source id |
| event type 与 payload 脱钩 | P1 | 成立 | 增加 subject、payload 独立版本与逐 event type 判别约束；reference validator 校验 subject/payload id 一致 |
| Activity 状态与时间戳可矛盾 | P2 | 成立 | schema 编码 lifecycle 与 acknowledged 时间戳真值表，时间字段改为必填 nullable |
| HTTPS reference 暴露 SSRF 面 | P2 | 成立 | 仅允许带 SHA-256 的不透明 URN；核心不提供 resolver |
| schema 与 Glossary 枚举不一致 | P2 | 成立 | 增加 human/unknown/activity.acknowledged；integration 字段与术语统一为 mode + reliability |
| format 依赖消费者插件 | P2 | 成立 | 增加 validator profile、UUID/时间 pattern 和负例测试；项目 reference validator 强制 format assertion |

## 回归门禁

`tests/contracts.test.ts` 覆盖评审给出的攻击样例与状态矛盾负例。修复后仍须运行全量
`pnpm lint && pnpm typecheck && pnpm test`，确保网关生成的全部事件继续满足收紧后的契约。

本轮 schema 尚未公开发布或打 release tag，因此在内部预发布阶段原地修正 `1.0.0`；首次公开发布后
遵守 `docs/contracts/README.md` 的版本纪律。
