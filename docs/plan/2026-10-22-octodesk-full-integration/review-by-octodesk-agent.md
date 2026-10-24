# OctoDesk 调查 agent 对联合设计和 Anyvia 初稿的交叉评审

日期：2026-10-22。评审范围：`research-anyvia.md` 初稿及其作者回报修订、`00-INTEGRATION-CONTRACT.md` 本轮候选。仅方案规范一致性与可实施性，不是代码独立验收、真实运行或安全认证。本人完成 OctoDesk 只读源码调查；没有修改产品代码。

## 结论

整体架构可进入最终方案。统一 Agent Host→本机受控 socket、领域权威不合并、OctoDesk 唯一 loop controller、schedule 单一 authority、Memory 联邦、真实联合验收方向成立。以下边界须在最终合同/分仓 prompt 明文补齐；未修订前不作规范已收口结论。

## 仍需修订项

| ID/级别 | 位置与证据 | 问题及具体修正 |
| --- | --- | --- |
| R-O-01 / P1 | 合同§5“OctoDesk 原生变更与 outbox 同事务”；OctoDesk RunLedger、计划、Action Ledger通过各自service，Anyvia Personal/execution是不同数据库；合同§5前文已部分承认外部不能exactly-once | 同事务仅适用同DB/同连接可参与事务的领域写；须逐领域列事务边界。跨DB、外部模型、文件/邮件副作用必须 durable saga、effect ID、领域回执查询与reconciliation。禁止为追求同事务绕原治理service直接写其库，或用另一个平行账本覆盖原事实。Anyvia作者同样提出此项。 |
| R-O-02 / P1 | 合同§7 authority切换“原子提升 authorityEpoch”；两种authority可能在失联进程和不同数据库 | 指定迁移协调者/epoch真源与切换状态机，先持久prepare/drain，旧authority确认fence和unknown清理，CAS切换epoch，再激活新authority；两端必须拒绝旧epoch，任一步断线不激活新端。不能暗示跨仓原子事务已经可用。ordinary edit/runNow不得等同handoff。 |
| R-O-03 / P1 | 合同§6长期loop；Anyvia `apps/gateway/src/modules/execution/domain/policy.ts:18` 当前任务最大两小时；OctoDesk `packages/core/src/contracts/agent-runtime.ts:16` resume unsupported | 明确短命令ticket deadline、单attempt最大执行时长、long-lived loop租约/总寿命分离，父loop不借单task无限续命。capability分native_resume、plan_resume、safe_checkpoint_continuation、queued_append/steer，不能统一resume=true。没有native恢复时新execution+continuationOf保持原计划/目标身份，未知效果不自动续。 |
| R-O-04 / P1 | 合同§8 forget清理“derived records/派生artifact”、§10 J15；OctoDesk Memory合同要求撤销未来注入，但独立原件仍各归其资源生命周期 | 说明 forget默认删除/失效Memory及桥所持副本/索引/packet和受控lineage，撤销未来引用/检索/发送；不得自动删除用户原文件、原生工作产物、第三方内容或法定/必要审计。需要物理删除原件应单独显式scope确认。旧conversation/summary/retry/provider continuation必须重建或拒绝，不能仅清未消费packet。 |
| R-O-05 / P1 | 合同§4 revoke、§9 drain/卸载、§10 J17；OctoDesk暂停/取消均协作执行，不能保证即停 | 为 connection revoke/device revoke/logout/drain/uninstall分别定义：阻新命令/iteration/触发、暂停或取消已运行工作、仍允许查询/停止的受限通道、等待原生确认；失联保stop_unconfirmed/reconciling，永不把断链当已停。已独立获用户授权的原生任务是否保留运行应有明确产品选择，不能一律后台继续或静默杀掉。 |
| R-O-06 / P2 | 合同§8 requested→prepared→sent→used；Anyvia现MCP used可由receiver报告，OctoDesk有finalizePacketUsage sent/failed | 定义received/actual_injected/provider_sent/receiver_reported/failed/unknown不同证据等级。真实provider-send hook可证明记录版本进入请求，不能客观证明模型阅读/采信/改变回答。UI用“已注入本次请求”等可证明词；不得把receiver自报used当真实执行证明。 |
| R-O-07 / P2 | 合同§10 J20强制72小时、3客户端/2节点/20schedule/8任务、固定p95阈值 | 这些是本轮新增设计验收目标，无现成SLA证据。已明确是新增目标是正确的；分仓prompt还需写自动化soak入口、隔离工作负载/预算/停止阈值、真实时长证据与必要设备/授权，防实施者为过门禁自主真实发信、无界费用或后台跑72小时。不以fake clock代soak，缺外部条件如实BLOCKED但完成独立工程。 |

## 已发现并已由作者修订的 Anyvia 初稿项

1. OctoDesk 的 Memory 归属不是“项目/会话记忆”；Project明确reserved，实际local/account/department/org namespace，workspace/profile/agent/topic仅context。联合合同§8已避免Project ownership升级；Anyvia作者回报已修。
2. native loop/pause/resume不是现成完整能力。联合合同§2、§6已明说新增durable supervisor复用harness；Anyvia作者回报已修。
3. CLI socket当前只接受human-cli，新profile与scoped credential是真正工作，不可假称已有pinning。作者回报已修；联合合同及prompt须保明确实现步骤。
4. Memory forget需覆盖旧会话续轮/重试而非只未消费packet。联合合同已有compact/summary要求，仍请按R-O-04补provider continuation具体处理。
5. 连接移除对已运行loop/task不能只写停未来schedule；按R-O-05补。

## 已核无重大分歧的范围

- OctoDesk MCP control占位不作为依赖；不放宽原desktopRemote remote-minimal；本机token不出宿主。
- Anyvia控制使用现有execution effect和durable host链，不加同机旁路；跨Personal/execution桥用saga且final admission复核撤权。
- schedule authority固定且发生项去重；现有本地cron与Anyvia计划均有完整CRUD、missed/overlap、时区、助手/目录失效验收。
- 手工暂停不自动唤醒；pause请求不同于paused，cancel请求不同于cancelled；unknown效果需人/领域证据对账。
- 两仓Memory各自权威，按需packet与proposal，来源信任、版本、出口、五开关/作用域不合并成单许可。
- 原生审批的exact digest、revision、TTL、并发和本机/远端关闭联动；权限投影不代实际handler。
- 真实联调取两仓固定候选与协议hash，fixture只开发期使用；未完成对端不假绿。
- §11顺序可执行：Anyvia先给共享schema包；两仓独立实现；交换可运行候选；Anyvia联合runner；跨仓缺陷回各自会话修复。两份prompt自足且需明确附带合同/制品路径与版本；单仓IMPLEMENTED_PENDING_JOINT_ACCEPTANCE不是用户完整目标完成。
- 不将全面集成膨胀为复活冻结后台、全部供应商或公开发布。

## 复核要求

主主持修订合同及两份实施prompt后，逐条对照R-O-01至R-O-07复核。规范关闭只能证明设计已处理已知分歧，不能改称产品独立GREEN；实际代码与J01–J22还需实施后另验。

## 最终候选复核与关闭记录（2026-10-22）

已完整复读最终 `00-INTEGRATION-CONTRACT.md`、`01-PROTOCOL-RESEARCH.md`、`10-ANYVIA-PLAN.md`、`11-ANYVIA-IMPL-PROMPT.md`，并核对本仓 `20-OCTODESK-PLAN.md`、`21-OCTODESK-IMPL-PROMPT.md`。结论：本轮已识别问题在方案层全部关闭，无新增 P1；可以冻结设计资料包并进入后续分仓实施。这不是产品验收通过，也没有执行 J/P 测试或实际账号联调。

| 评审项 | 最终处理及关闭依据 |
| --- | --- |
| R-O-01 | 同一数据库可参与事务的变更与 outbox 同事务；跨数据库/原生 service/外部副作用明确采用 saga、原 effect ID、领域回执及查询。禁止绕治理入口直接写库。 |
| R-O-02 | Anyvia 持久 transfer registry 是已绑定 schedule 的迁移 epoch 协调真源；prepare→旧端 drain/fence/watermark→unknown 对账→registry CAS→新端激活。普通编辑/runNow 不改变 authority；失联不启新端。 |
| R-O-03 | 命令 deadline、单 attempt 时限与长期 loop 生命周期分别建模；native_resume、plan_resume、safe_checkpoint_continuation 分开公布；标准 Task 终态不代表长期 loop root 终态。 |
| R-O-04 | Forget 覆盖旧上下文、summary、retry、provider continuation 和受控派生副本；不能证明失效时重建或拒绝继续。用户原件、原生产物和必要审计按各自生命周期，不自动删除。 |
| R-O-05 | 撤权/卸载阻新动作并停止或排空在途任务，保留最小旧操作查询/停止通道；原生停止未证实时为 stop_unconfirmed/reconciling，断链不等于 stopped。 |
| R-O-06 | delivery、receiver 自报、actual_injected、provider_sent 等证据分级；真实调用验证注入与 provider-send 回执，不声称能客观证明模型采信或输出因果。 |
| R-O-07 | 72h soak 定义为新增验收目标，配套隔离、预算、停止阈值和真实时长证据；缺外部设备/账号/授权如实 blocked，继续完成独立工程，不能 mock 代真。 |

最终交叉复核还关闭了以下一致性问题：

- `00` §8、两仓 plan/prompt 使用真实 `ownerKind=local_user/account_user/department/organization`，`namespaceId` 是不透明原生标识；`local/account/department/org` 仅为明确映射的公共 scope 标签，不能另造线协议枚举或把 Project 当 Memory ACL。`research-octodesk.md` 已加准确说明；本报告上文初稿简写仅保留历史评审语境。
- OctoDesk schedule 绑定/修改时消费 10 分钟一次性 picker nonce，随后保存由该授权形成的持久 scope grant 引用。每次 fire 重验有效授权、身份、路径和输出范围，不再次消费原 nonce；合法周期任务不会因第一次 fire 已消费 nonce 而全部失效。`20` §5 与 `21` 第 5 点已直接修正。
- A2A façade 留在 Anyvia 现有 gateway，原生命令走唯一 Host→socket 通道；RPC request ID 与 business operationId 分离，终态通过 GetTask 查询，订阅不是持久历史账本。现代 MCP Tasks 的 get/update/cancel 与无 list/result 结论严格限定于 2026-07-28；旧实验版须独立适配。Task TTL 不得删除业务幂等/unknown 回执。
- `10` §4 已逐项映射 J01–J22、P01–P08 的责任与真实外部条件；消费者账号 profile 的 blocked_external 不能伪造为已接通，也不能成为无关 OctoDesk 主链路的假依赖。
- 两份 prompt 固定共同合同制品目录、manifest/digest、N/N-1 向量和对端可运行候选；缺 bundle 时先查找用户交付资料并只询问真正缺失的合同，不自造 schema。仅修改各自仓库、保护 dirty，交换真实候选后继续闭环。IMPLEMENTED_PENDING_JOINT_ACCEPTANCE 不能当用户完整目标完成。

本报告及本人负责的研究、方案、prompt 文档现可冻结；后续若合同 schema 或真实实施事实改变，应以明确的新候选重新评审，不能沿用此次文档结论宣称代码合格。
