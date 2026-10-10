# SayDo 个人上下文业务 v2 候选

状态：双方候选实现已完成本地合同与服务核对；平台、完整门禁及独立验收另列。来源候选为 SayDo `8c0e067b3458369ce33a234c3879e309e5fee1fa`，隔离目录 `/Users/wangyixiao/WorkSpace/SayDo-anyvia-continuation-20261011`。

## 已验证事实

- v1 只实现 `operation/status`、`event/poll`、`event/ack`。加密握手并不证明个人资料读取、候选写入或回应权。
- SayDo 本机会话只接受一次 OS 端点连接；连接内最多 256 请求、每帧最多 64 KiB、最多 1024 帧、5 秒闲置、单请求绝对 30 秒。旧版本不支持其他效果。
- B1 在 `live/dialog.ts` 两处调用 `compileLivePack`；`voiceSessions.ts` 有三处普通转写持久化，编译失败存在降级路径。因此单独添加 `packText` 会违背输入和模型派生输出的保留限制。
- Anyvia `PersonalCandidatePermissions` 目前只允许真实 MCP 身份族。不能把 SayDo installation 字符串伪装成 MCP handle 以复用候选写入口。
- Anyvia 个人资料投递由 DataAccess 与唯一 Dispatch 持有；需要当前权威的最终 writer 不能由 SayDo 侧的可缓存签名票替代。

## 有界持续事件读取（兼容 v1）

本人启动一段同步后，在同一个已认证 OS 连接内使用既有严格 poll/ack，最多 100 次 poll、120 秒。poll 间隔 1 秒；每次请求仍固定 30 秒截止，窗口截止在请求 writer、回包后及下次 poll 前复核。每个事件先耐久保存原操作与接收回执，然后逐条 ACK；不存在原回执的 blocked_unknown 立即停止。正常窗口结束不重连，失败不重放效果，停用/删除/撤销取消原 lease。最大 200 个请求在既有 256 请求及 1024 帧限额内。

软件实现入口 `PersonalSaydoEvents.syncWindow`。旧 `syncOne` 不改返回语义。Windows 真实持续连接验收另列，软件替身不当作 OS 归属证明。

## v2 必须共同冻结的能力

新协议标识与 schema digest 必须由双方预先支持；Owner 描述明确选定 v2。旧 v1 不接受新信封、不能从新方法试探失败静默降级。能力按四效果独立声明，任一侧能力缺失时明确 unsupported。

### compile/request 与 B1

只引用 Anyvia 已冻结 `contextId`；固定双方安装/连接代次、Focus/session/anchor、Case/control/hardConstraints、水位、处理方、实际下游实例、用途、budget、expiry。

下游含个人片段的发送采用 Anyvia 持有的真实模型转发 writer：在唯一 Dispatch 中复核并消费资料投递权，实际下游目标与原上下文接收方必须相等。SayDo 不能将旧 ticket 用于直接网络发送；没有当前 Anyvia writer 时本轮拒绝依赖个人硬约束的执行。需要双方另行约定文本模型请求及输出结构、工具禁用或精确工具范围，不能转发任意 HTTP/URL。

SayDo 该轮必须在任何普通转写写入前标记个人上下文保留限制。用户轮、编译正文及模型派生输出只存受控内存；整个轮次关闭后清除。普通历史不得包含这轮文本，审计仅记录来源身份、原版本、摘要。普通 B1 编译失败降级分支不得接住个人硬约束失败继续派发。任何进入任务/工具持久对象的派生输出都需要对应保留授权，否则禁止此类工具效果。

### candidate/propose

SayDo 从当前真实 Focus 事务读取 sourceEventId/sourceDigest；原 permission、当前 record/baseRevision 与 Case 范围不能由正文覆盖。双方 durable operation journal 先记 unknown 再发送，摘要冲突拒绝，结果不明仅 status 原操作。

Anyvia 给已认证 SayDo 会话提供独立候选主体适配器；应复用现有候选业务写闸而非伪造 MCP token。落盘仍 candidate，保留 external_actor、原事件及资料基准；任何确认须走现有本人流程。SayDo `inference` 必须按双方明确的记录类别和 taint 存储，不能偷偷转换成“本人事实”。

### request/respond

只支持已有精确 native receipt 的请求类型；没有稳定原问题 ID 的 live interview 不支持。身份绑定原 receiptId/refDigest/session/kind、原 Focus snapshot/anchor 与真实请求状态。原端先答、过期、切换 Focus、主持代次变化均拒绝。

v2 仅接受 Source Owner 从真实 pending receipt 与原 permission/Focus 快照准备的 `source_suggestion`；Effect protocol 为 `anyvia-saydo-personal-business/2`，actor 只有 `kind` 与 `preparationDigest`。来源准备摘要不冒充 Owner proof，不生成 decisionId/challengeId/proofDigest；v1 原 Owner/representative 合同不变。Source 先 inspect、本人核对、prepare，再导出原样 `{handoff,responseEffect}`。同进程保留原 Effect；任何改写、未准备、清理、重启、过期或撤销都不能恢复正文或重新发送。

Anyvia 只提交这份来源建议，Source 返回 `awaiting_source_confirmation`，不调用审批写闸、不自动 approve。只有 SayDo 原生实际 `screen_authenticated` 或 `os_biometric` receipt 的原 decision 与已准备请求匹配时，现有 journal 才记录 `applied`。现有 owner-only 与 S3 屏幕约束不变，弱认证终态不能结算建议。新的精确 v2 schema digest 为 `sha256:a70250f8658c7d31cca3ba9b3b6a4278d83ffca9c23e92d282c46d1d6b589f9c`；旧候选 digest 拒绝，不能降级。

## 验收所需

1. 新旧协议双侧精确协商；旧版 unsupported；反射、跨实例、错摘要、超限、重放拒绝。
2. 真实 daemon 与 Gateway 的三类独立权限负例；网络失败 unknown、原状态查询、ACK 丢失；不得制造 applied。
3. B1 实际模型 writer 截获验证：授权匹配才有个人片段，撤销或离线零发送，硬约束失败不能降级；输入/输出/日志/快照全链保留检查。
4. native receipt 原端先答/过期/Focus 切走再切回/owner 与 representative/S3 拒绝，以及原协调器真消费证据。
5. Windows 真实双产品进程、受保护 pipe、当前安装签名与系统密钥；fixture 不替代 OS 和账号证据。
