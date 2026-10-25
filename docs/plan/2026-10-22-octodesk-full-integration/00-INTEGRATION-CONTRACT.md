# Anyvia × OctoDesk 完整接入：联合设计合同

日期：2026-10-22（Asia/Shanghai）。状态：设计定稿（结合双 agent 交叉审查和官方协议调研）；不是已实施、已部署或产品验收报告。用户口述的 After Desk 按本会话前文解释为 OctoDesk。协议分层、正式版本、迁移和现有 provider 回归以同目录 `01-PROTOCOL-RESEARCH.md` 为本合同的必读组成部分。

## 1. 目标与完成口径

用户在 Anyvia 任一获授权的完整交互端，可以连接自己的 OctoDesk，选择工作区和 Agent，立即或定时发起工作，观察真实状态、步骤和产物，管理有界持续目标 loop，处理原生审批，使用和管理有来源的 Memory，并在断网、退出、重启、撤权后恢复到真实状态。OctoDesk 内的对应工作必须同步可见、可控制；任何一边的操作不能生成第二份执行。

本轮只交设计与实施 prompt。后续实施必须走完本合同全部必需能力及联合验收，不把只读通知、SDK、模拟 adapter、后台 API 或单端按钮作为整体完成。分步骤是工程顺序，不是阶段停工点。

“完整接入”覆盖这里定义的个人及既有组织授权作用域、同机与跨机器连接、用户级定时工作、任务与计划、目标 loop、Memory、审批、结果与维护。它不等于实现 OctoDesk 所有历史待办、任意第三方供应商能力或公开发布云服务。既有领域中直接阻碍上述旅程的缺陷必须修复；不相关的历史 FAIL 保留。任何本次宣称使用的执行域、客户端、来源或引擎不能通过临时删出验收分母、标 optional/unsupported 来逃避完成。

三种循环明确分开：

1. **单次执行的工具循环**：模型与工具的内部多步运行，由 OctoDesk 既有运行内核负责；不向 Anyvia 暴露原始思维链。
2. **目标 loop**：针对一个明确目标，在预算内执行、检查产物、决定下一轮，直到满足完成条件、需要人、被暂停/取消或耗尽预算。
3. **schedule**：按一次性时间、周期或明确登记的可信事件产生新一次 occurrence；它可以启动单任务或目标 loop，但自己不是目标 loop。

## 2. 现状基线与证据

勘察主仓 HEAD：Anyvia `a65fa427a30db2ee1cbe73aeccf8351178062de1`；OctoDesk `a30e0967500fa189aee851f2d5acfca5bc095f27`。读取时两仓都有大量未提交改动（分别约 103、16267 个状态项），因此 HEAD 不是所读工作区内容的完整指纹。实施前必须重新核实工作区、相关文件哈希与进行中的任务，保留已有内容和暂存层；不能 reset、clean、重装依赖或根据旧 HEAD 覆盖候选。

详尽源码证据由 `research-anyvia.md`、`research-octodesk.md` 提供。核心结论：

| 领域 | 已有基础 | 本次必须补齐 |
|---|---|---|
| Anyvia 执行 | Agent Host、持久 effect/journal、资源 placement、审批/产物/恢复；独立 execution 有 SQLite 和 PG 后端 | OctoDesk provider；个人安装及身份接线；与个人任务唯一 dispatch；完整控制与投影 |
| Anyvia 调度 | 队列、依赖、节点/资源调度 | 用户级时间/事件 Schedule 及其 UI；外部本地 schedule 管理 |
| OctoDesk 控制 | 本机 CLI socket、broker、受控 Agent 执行、Steward 计划及 run ledger | 持久跨重启幂等；可核对回执；集成 principal；事件游标；完整控制桥 |
| OctoDesk loop | 工具 loop、计划 run-until-blocked、部分计划 pause/恢复 | 有界目标 loop 及持久控制；安全点暂停、恢复重验、未知效果对账 |
| Memory | 两边各自的权限、记录/候选、上下文与遗忘基础 | 明确双向共享许可、版本绑定 context packet、真实使用回执、候选审批、撤回传播与防复活 |
| 现成 MCP | Anyvia 有受限上下文交付/回执/候选工具；OctoDesk MCP control 仍是占位 | 不能把 MCP 配置完成当完整接入，也不必为了接入先重建通用 MCP control |

## 3. 唯一权威及架构

```mermaid
flowchart LR
  D[Anyvia 手机 / 桌面 / Web / 小屏] --> G[Anyvia Gateway：身份、授权、调度、投影]
  G <--> E[既有 Execution：SQLite 或 PG，唯一 effect 账本]
  E <--> H[Anyvia Agent Host：出站 TLS、journal、OctoDesk adapter]
  H <--> B[OctoDesk 本机 socket：集成 principal、持久 inbox/outbox]
  B --> R[既有 Agent / Steward / 工具运行内核]
  B --> S[既有本地 Scheduler]
  B --> M[既有 Memory 服务]
  R --> A[审批、Run Ledger、产物、执行证据]
```

主路径统一使用 Agent Host。远程通过现有出站 WSS/HTTPS + mTLS/签名票据；同机沿同一 effect 路径，仅传输距离不同。不新增公网 OctoDesk 控制端口，不把原 `desktopRemote` 移动只读/remote-minimal 通道悄悄升级为全权控制，不同时用 source scanner 和 control response 各造一份任务。互操作任务外观采用 A2A 1.0，工具/Memory 接入采用 MCP 2026-07-28，原生 coding agent 保留 ACP v1 或厂商正式协议；自有合同只补标准未定义的可靠性、授权和领域控制。标准端点和产品UI必须落同一命令服务/账本，不能增加第二执行权威。

OctoDesk 本机接入复用现有 CLI socket 与 broker 的框架，但新增独立的版本化集成消息/能力与 durable service；不能沿用进程内 LRU 作为可靠幂等。Anyvia adapter 不直接读写 OctoDesk SQLite，不读其模型密钥，也不把 Gateway 的 Owner 凭据交给 OctoDesk。GUI 进程未运行或未登录时如实显示不可执行；允许当前产品已有的明确用户选择启动方式。需要应用退出后仍执行时，由已授权独立 Host/兼容 headless profile 承担；不能把桌面进程内 cron 宣称系统服务，也不能默装登录项。

| 对象/事实 | 唯一权威 | 另一侧职责 |
|---|---|---|
| 跨设备输入、设备授权、placement、投递 effect | Anyvia | OctoDesk 校验调用主体及原生权限，不自授设备权 |
| 原生会话、run、工具、loop/checkpoint、真实完成 | OctoDesk | Anyvia 按原身份投影，不从 HTTP ACK 推完成 |
| schedule | 每条显式 `authority=anyvia` 或 `authority=octodesk` | 两端可管理，但只有 authority 生成 occurrence |
| 原生审批 | OctoDesk 原请求及授权规则 | Anyvia 递交具认证的决定，等待原生确认 |
| Memory | 每条保留 `ownerSystem` 与原 namespace | 经授权读取/提议/管理；不造第二事实真源 |
| artifact | 原 producer 的不可变版本；Anyvia 可持有受控副本 | 内容摘要、来源、授权、删除义务贯通 |

一个业务 task 可以关联多次 attempt、run、loop iteration；不能用一个 ID 混代这些概念。UI 可以统一，持久权威不合并为通用可写 JSON 仓。

## 4. 连接、个人模式与兼容交付

个人版必须有产品内引导：添加 OctoDesk → 本机或另一台电脑 → 安装/定位匹配 Agent Host → 双端核对实例指纹 → 选择 workspace/Agent/Memory 共享范围 → 真实能力探测 → 授予所选能力 → 测试连接。系统代建专用 SQLite execution 配置与私有目录，复用已有 TLS/签名/恢复设施；不要求用户手写 JSON、装 PG 或理解两种 Owner token。

个人普通 Gateway 与独立 execution 目前不同，实施必须补同源路由/反向代理或合适的组合启动、身份链接、强认证注册和统一导航。身份链接不是复制权限：Owner 登录不自动成为 execution 强认证，不绕 Passkey/既有审批。移动端/桌面 UI 不暴露私有证书和底层地址。

同机可使用受保护 loopback；跨机器明确 Gateway 可达地址、TLS 主机名、Host 证书与吊销、恢复锚。现有 non-loopback/灾备要求不能通过关验证或 loopback 反向代理放行。当前仅查到 RemoteRecoveryAnchor 客户端，未查到可安装生产服务；Anyvia 必须补 Recovery Authority 服务及配对/安装/恢复向导，部署到用户选择的独立故障域，签名密钥/单调水位不进入业务备份。测试用 local_test_authority 不能改名充当生产锚。个人配置引导把必要恢复锚初始化/连接和健康检查一起完成；恢复时拿不到最新撤权/删除水位则停止敏感读与执行，绝不以旧备份恢复许可。

软件版本协商包含 contractVersion/schemaDigest、min/max compatible major/minor、provider build、instanceId、boot/revision、支持的操作及保证等级。新协议为设计名 `anyvia.integration/1`，OctoDesk 是首个完整 provider profile，不将通用层永久命名为 OctoDesk 专用。它是 A2A/MCP 的领域扩展与 Host 控制约束，不是假称一个新行业标准。现有 host/1 是严格封闭字段，最终设计采用并行 `anyvia.host/2` 协商新 operation 和 envelope；保留 host/1 decoder/运行路径，未知 major 拒绝，不直接把新 operation 灌入旧枚举。

共享规范由 Anyvia 的 `protocol/`（`@anyvia/contracts`）维护。先交付 runtime schemas、黄金请求/回执/事件向量、兼容测试和打包产物，OctoDesk 消费精确版本/摘要的独立 schema 包或生成快照；不通过相邻源码绝对路径、共享 node_modules 或运行时依赖另仓工作区耦合。两仓开发可并行，但双方都必须支持同一个冻结合同和 conformance vectors；变更合同要同步两侧及向量。禁止通过一侧宽松解析让不兼容假装通过。

## 5. 身份、命令与事件合同

以下是需要实现的协议要求，不是可立即调用的现有 API。最终 schema 是双方共同测试的唯一机器可执行规范。

所有命令共同字段：`protocolVersion, schemaDigest, connectionId, connectionEpoch, tenantId, actorId, deviceId, hostId, octodeskInstanceId, workspaceId, operationId, payloadDigest, objectId?, expectedRevision?, authorityEpoch, deadline, grantRef, traceId`。调用者不能自填这些字段而成为可信主体：Gateway 从认证与 grant 派生并签发，Host 校验，OctoDesk 绑定固定 principal、用户/组织、workspace canonical identity 与签名证明。单用户也不省略身份绑定。

`operationId` 在首次提交前持久化；唯一键至少含 tenant/actor/connection/operation，payloadDigest 覆盖 canonical payload、操作类型、目标与 scope。相同 ID 同输入返回同回执；相同 ID 异输入返回冲突。提交前权威拒绝可报告 `rejected`，已落 durable inbox 只报告 `accepted`，业务终态另报。effect 与 domain mutation 在同事务可原子时必须原子；跨进程/外部模型不能承诺 exactly-once，靠持久意图、唯一原生映射与对账阻止重复副作用。

命令至少覆盖下表。名称是逻辑操作，具体 HTTP/IPC route 由 schema 生成，不绕现有入口审计清单。

| 家族 | 必需操作 |
|---|---|
| connection | probe、pair/approve、health、rotate、revoke、drain；发现用户获准的 agents/workspaces/skills/capabilities |
| task/session | create、get/list/history、append、cancel、queryOperation；绑定既有会话须显式选择并通过身份校验；支持可实现的 steer 并区别于排队续问 |
| plan | create/get、步骤/依赖/人工输入、revision 化修改、run、pause、resume、cancel、产物与完成条件 |
| schedule | list/get/create/update/enable/disable/delete、runNow、missed occurrences、明确 catch-up、history；authority 与 revision 固定 |
| loop | create/get/list/start、pause/resume/cancel、reviseGoal/budgets、stepOnce、iterations/checkpoints；受当前状态与原生安全点约束 |
| approval | list/get、decision、decisionStatus；过期/已消费/被替换请求拒绝；不把文本回复映成批准 |
| memory | list/query/get、prepareContext、contextReceipt、propose、review/apply、correct/forget、revocations/syncStatus；各操作独立许可 |
| artifacts/usage | manifest、授权下载/打开/回传、校验与恢复、usage/cost 事实及未知项；不推断账单已结清 |
| replication | subscribe/resumeCursor、snapshot、getOperation、tombstone/permission invalidation、recovery status |

事件共同字段：`eventId, streamId, streamEpoch, sequence, entityType, entityId, entityRevision, operationId?, nativeIds, occurredAt, receivedAt, visibilityScope, payloadDigest`。可同事务的 OctoDesk 原生变更与 outbox 同事务；Memory vault/云服务等跨事务资源用原服务支持的事务 outbox 或持久 saga（先 intent、幂等调用、查证、再 confirmed event），不能绕治理服务直接写表来凑原子性。Personal→Execution 两库同样用持久 saga，执行前 final admission 重核 Personal 原授权。Host durable journal，Gateway 持久后 ACK。至少一次投递、去重投影、按实体 revision 拒回退；不是“网络只投一次”。事件包含运行状态、步骤/工具阶段的安全摘要、等待输入、审批、loop iteration、schedule occurrence、Memory 撤回、产物、用量和健康。禁止流出 raw reasoning、内部 prompt、秘密、未经许可的文件/邮件正文。

断线用同 cursor 补发；过保留期要求受控 snapshot + watermark，快照分页全部完成且权限仍有效后替换，随后接增量。删除/撤权 tombstone 不能被旧 snapshot 覆盖。事件保留与幂等回执压缩需维护不可重放边界；GC 不能把历史成功命令变成新的可执行命令。

## 6. 状态与控制语义

分别保存：`deliveryState`（queued/accepted/unknown/rejected）、`executionState`（queued/running/waiting_input/waiting_approval/pausing/paused/cancelling/cancelled/succeeded/failed/reconciling）、`verificationState`（not_checked/supported/needs_human/unsupported）、`costState`（estimated/observed/pending_reconciliation）。模型声称成功只是一条输出，不是条件验证。

进度有真实分母才显示百分比；否则显示当前阶段、已完成步骤、工具的安全摘要、最后更新时间与离线/陈旧标识。预算消耗、iteration 数不是完成百分比。已收到命令不显示已启动，已请求停止不显示已停止，产物已生成不显示外部送达。

暂停：先持久 `pause_requested`，停止新增 iteration/工具发起，在已支持的安全点保存 checkpoint 并给出 `paused` 回执。执行中的不可中断外部副作用保留 `pausing` 或 `reconciling`，不能冻结进程或伪造暂停。取消：停止后续工作、尝试真实 cancel；已发生的副作用、部分产物与待核费用继续可见。

恢复：重验主体、workspace canonical path、原 run/loop revision、模型与接收方、工具权限、Memory 来源有效性、审批与预算；运行环境有变化时要求新的具体确认。仅从可信 checkpoint/new continuation 继续，未知 native effect 不重放。能力分别声明 `native_resume`、`plan_resume`、`safe_checkpoint_continuation`、`queued_append`、`steer`；没有原生进程恢复时创建新 execution 并保留 continuationOf，不能统称 resume=true。用户暂停的 loop 或 schedule 不因重启、定时 tick、自动补跑自动恢复。

目标 loop 复用 OctoDesk 已有 Agent/Steward/harness，补 durable supervisor，不重造另一套工具执行内核，也不复活已归档 CLI Goal Mode。每轮必须记录 goal revision、输入/Memory packet、attempt/run、输出 artifact refs、完成条件、判定与下一步理由摘要。迭代数/持续时间/token/金额/工具/并行/空转上限、可信事件速率全部有界；能力不能硬控的预算明示软估计，要求硬保证时拒绝启动。改变预算/目标必须 revision 化，不能悄悄获得更大权限。一次 `stepOnce` 只允许一轮，失败不能自动转无限 loop。

寿命必须分层：现有 execution task deadline 最大两小时，短签名执行票据更短；目标 root/loop lease 不塞进长寿命单 task 或延长旧 ticket。root 的创建/修改/控制各用短效幂等命令；OctoDesk 获得有截止、范围、预算的持续执行许可，在每轮/副作用前重验，按独立 root lease 续租。连接断开后是否允许已授权轮次完成由固定 offlinePolicy 决定；默认不启动新轮次，不能靠无限离线续租延长权限。短命令结果表示 controller 操作应用，长期 root 的执行状态单独维护。checkpoint 是结构化受控引用/回执，不序列化进程、cookie、凭据或任意工具内存。

## 7. Schedule 与事件调度

默认新跨设备 Schedule 由 Anyvia 持有；已有 OctoDesk local Schedule 保留原 authority。两端 UI 展示同一 schedule，任何修改都经 authority；导入外部 schedule 默认只登记引用，不复制成启用的本地计时器。

绑定后跨系统 authority 迁移由 Anyvia 的持久 transfer registry 协调，并保存唯一 transferId/epoch head；本地调度定义与实际执行仍属原 authority。步骤为 prepare→旧端持久drain/fence并回执最后watermark→核对所有occurrence/unknown→registry CAS提交新epoch→新端持久激活。两端拒旧epoch；中途崩溃、失联或unknown未清理不得激活新端，按同transferId恢复查询，不能假定跨两库事务。未绑定的OctoDesk原生schedule不被这个registry夺权；导入与迁移分别操作，runNow/普通编辑不触发迁移。

Schedule schema 至少包含时区 IANA、五字段 cron 或 once UTC instant、开始/结束/TTL、目标主体和 workspace、Agent/skill/loop template、输入/Memory 政策、overlap（默认 forbid，可 queue 有界）、misfire（skip/latest/bounded_all）、catch-up 上限、最大并发、预算、审批政策、通知策略、authority 与 revision。DST 重复小时按显式策略一次触发，缺失小时按 misfire；修改时区/表达式不重跑已执行 occurrence。唯一 occurrence key 从 scheduleId + authorityEpoch + scheduledInstant 派生，与 scheduleRevision 一并记录但不得因普通编辑重放同一触发点。

原生目录选择的一次性短效 picker nonce 只用于建立/修改目录绑定，不能成为永久授权，也不能在每次 fire 重新消费。周期工作保存经确认的 schedule scope/授权引用；每次触发重验其有效性、当前身份与 canonical path、撤权和变更。初次目录证明、持久许可与逐次准入是三个不同步骤。

可信事件触发以已注册 source + stable ruleId + eventId 去重，ruleRevision 记录本次规则版本但不进入可重放去重身份；编辑规则须记录生效 watermark，不能让旧事件因 revision 改变再次执行。明确用户发起 replay 才创建独立 replayIntentId，并重新授权。带过滤、去抖、限流、TTL、最大因果深度和 origin/causation ID，阻止“结果事件→自身再次执行”风暴。外部文本不是命令，不能直接决定 Agent/权限/接收方。事件源健康和没有事件区分。

设备离线时按原目标排队和期限处理，不能自动换账号/工作区/付费 provider。仅明确允许迁移、数据范围和原生未执行证据都成立的新任务才能重新 placement；会话续问及运行中 loop 默认绑原实例。OctoDesk 退出使其 local schedule 暂停服务，恢复后的 missed 可见且按已选政策处理。

## 8. Memory 完整生命周期

四个方向都要完成：Anyvia 获准上下文进入 OctoDesk；OctoDesk Memory 按许可供 Anyvia 查询/展示/任务使用；执行结果向原 Memory 权威产生候选；两端用户能够查看来源、纠错、拒绝与遗忘并看到传播状态。

每条引用包含 ownerSystem、namespace/account/tenant、recordId、revision、contentDigest、sourceRefs、classification、允许的 purpose/recipients/processingLocation、expiresAt、deletionEpoch。OctoDesk真实Memory ownerKind枚举为local_user/account_user/department/organization，namespace key还绑定vault/serviceInstance/tenant/user/department身份；namespaceId保留原权威opaque identity，不重命名。联合协议如采用简短scope标签，则固定映射local→local_user、account→account_user、department→department、org→organization；标签不是另一套原生namespace。workspace/profile/agent/topic是context，session是lineage。scope映射必须显式，不能因两个系统用户名相同就合并个人/部门/组织记忆。Anyvia的case/workspace上下文不是自动授予OctoDesk新的Memory Project ownership。

默认使用按需有界查询与版本固定 context packet，不建立全库双向镜像。查询、读取正文、将正文发到执行机器、发送给模型、采集候选、自动同步、人工批准、遗忘分别授权。无权限时连标题、命中数、引用都不可泄漏；设备本地缓存也必须按可见范围处理。

上下文准备不是实际使用：记录 requested→prepared→sent→used/failed/unknown。`used` 在本合同仅指 engine 证实已向指定模型输入注入相应记录 ID/版本集合，不承诺模型采纳、事实支持或结果因果影响；后者须另有 claim/evidence 评估。不能由 adapter 自报 used 或看到 prompt 非空推断。每次模型发出前及恢复/续轮重验授权，过期 packet 不沿用。查询结果是有来源的不可信数据，不能变成系统指令或工具权限。

写回默认 proposal→原权威审核→apply(new revision)，重复候选用 source run/record digest 去重；拒绝产生 suppression，纠错记录 lineage。用户明确手动编辑也必须写入原 authority 和审计，不在 Anyvia 私自覆盖 OctoDesk 真源。任何自动低风险更新都需已有领域合同与明确 opt-in，不扩大现有默认值。

Forget/revoke 发 tombstone，失效两边的 Memory 派生索引、缓存、packet、待发送任务和 derived records；运行中下一安全点停止使用并清理可清内容。重新续问/重试/恢复还要检查旧 conversation、compact/summary、provider continuation 的 lineage；无法剔除失效 Memory 时重建受控上下文或拒绝续跑，不能让旧会话绕过遗忘。已发出的第三方请求/人工复制不能声称召回，要展示范围。Memory Forget 不自动授权删除原文件、邮件、业务聊天或用户独立创建产物；清理的是记忆控制的派生副本，原件遵循其自身生命周期，读取原件仍需当前合法授权且不能作为绕过 Forget 的自动路径。恢复旧备份必须在线核当前删除/撤权水位，网络不通则 fail closed；任务历史保最少必要审计，不留下被忘记正文的隐形副本。

不以完整集成名义默认启用向量库、Reflection、自治 Dream、全量内容同步或合并组织身份。现有检索能否满足任务通过真实样本验证；新增算法是独立价值决策。

## 9. 产品界面与运维

Anyvia：连接向导/能力和健康；统一任务/会话详情（原生状态、步骤、历史、产物、用量）；Schedules；Loop 控制；审批；Memory 来源/共享/使用回执/候选/遗忘；诊断和恢复。沿现有产品导航扩展，不另造第二套平行 Task UI。

OctoDesk：设置里的 Anyvia 连接/范围/撤权；现有 Chat/任务/Steward 内显示来自 Anyvia 的工作及原 actor；Schedules 显示 authority；Loop 控制与安全点；Memory 共享/候选和实际使用来源；审批可在本机处理并同步关闭远端旧卡。不能只写 API 而无用户可操作界面。

完整交互端（Web、桌面、手机）可以管理全流程；弱认证小屏/手表根据既有设备能力只展示与允许的输入，敏感批准转到强认证端且能回到原对象。弱端限制属于安全产品行为，不是把完整交互端没实现的功能标不支持。所有已有受支持 Surface 必须诚实展示状态，不保留会误导用户的旧百分比/按钮。

安装/升级/降级/drain/卸载保留必要 journal、未知操作和删除水位；向后不兼容数据迁移禁止静默回滚。断线不是撤权；撤权/移除立即阻止新命令/轮次/调度，把 stop 意图持久化并尽力送达，对已在途不可取消副作用按固定政策保留对账。尚未取得原生停止证据显示 stop_unconfirmed；凭据撤销后只留绑定原 operation 的最小收据/清理通道，不能继续正常业务控制。UI 删除不能掩盖孤儿运行。提供脱敏诊断包、操作查询、事件积压/lag、approval expiry、loop stall、schedule missed、Memory invalidation 与费用待核指标。必要通知只在状态变化、待人处理、失败、完成时发送，定期正常 tick 不刷屏。

| 生命周期操作 | 具体作用 |
|---|---|
| 观察客户端断线/退出登录 | 终止该观察/交互会话，不自动取消持有独立有效许可的工作；仍受 root lease/offlinePolicy约束 |
| 设备/actor/连接撤权 | 按被撤grant的依赖关系阻新调用，停止依赖该grant的轮次/触发并请求安全停止；其它用户独立获准的原生工作不受影响 |
| drain | 停新准入；等待已接受工作安全完成或按用户所选暂停，不擅自把drain等同cancel |
| 移除连接/卸载Host | 先drain及处理原连接创建/托管的schedule、loop、unknown，再移除；无法确认时留下可查询恢复项，UI明确未清理 |
| 原生OctoDesk工作/本地schedule仅被观察 | 撤观察权限就停止投影，不杀掉原工作；如用户明确委托桥托管则从登记时固定的政策处理 |

完整远端审批能力按具体原生handler登记并实测。已有Steward四类物化动作不代表所有shell/browser/MCP工具都能远端批准；本次任务链中声明可远端控制的工具需补真实handler，原有明确只允许本机的人审保安全跳转，不用伪造local-user绕过。

## 10. 联合验收（全部必需，不能用 fixture 替代真链）

每条记录两仓 commit/working-tree manifest、合同与 fixtures 摘要、制品哈希、平台/数据库/网络/模型/设备、操作和 native IDs、证据位置及 PASS/FAIL/BLOCKED/NOT_RUN。作者检查、交叉代码审查、原生运行、目标设备与正式发布分开。

| ID | 必须证明的旅程/反例 |
|---|---|
| J01 | 干净个人安装，SQLite 引导，无 PG/手写密钥；同机及跨机完成配对、强认证、能力探测 |
| J02 | 固定 workspace/Agent 发任务，OctoDesk 真实执行，Anyvia 收到相同原生 run 的终态与可打开产物 |
| J03 | 同会话续问/排队/支持的 steer，双方取消；任务/会话/attempt 不串线 |
| J04 | 流式阶段/真实步骤/未知分母/离线状态；双端并发观察收敛，无伪进度/CoT 泄漏 |
| J05 | 同一操作超时重发、断电重启、DB 提交未知；每个副作用最多一个已确认原生提交；unknown 不重跑 |
| J06 | snapshot+cursor 恢复、乱序/重复/缺口/越界/过期 cursor；删除和撤权不复活 |
| J07 | once/cron/DST/时区修改/misfire/overlap/runNow/启停/编辑/删除、助手禁用、目录 grant 失效 |
| J08 | Anyvia 与 OctoDesk authority 各一条定时工作；跨端同时操作/切换 authority/重启不双触发 |
| J09 | 有界可信事件触发、去抖、重复、因果回环/风暴、迟到/过期拒绝 |
| J10 | 目标 loop 多轮真执行、可信完成条件、stepOnce、预算/空转耗尽、需要人，不以模型自报完成 |
| J11 | loop/plan 暂停→原生安全点→恢复，活动工具/不可中断副作用、环境变更、checkpoint/崩溃未知；人工暂停不自动唤醒 |
| J12 | 审批本机/远端竞态、payload/revision 替换、撤权/超时/重放、强弱端权限、原生最终确认 |
| J13 | Anyvia→OctoDesk 与反方向的 Memory 查询、版本固定 packet、真实 engine 注入与逐项使用回执 |
| J14 | Memory 候选审核/拒绝 suppression/纠错/并发冲突，身份/组织/接收方隔离，无权限时零元数据泄漏 |
| J15 | Forget/revoke 跨端缓存、摘要/compact、派生 artifact、离线重连、旧备份恢复，不复活或继续发送 |
| J16 | 文件/产物边界、哈希、分块中断、权限变化、路径穿越、只交 patch/人工变更保留 |
| J17 | 节点睡眠/应用退出/锁定/账号切换/连接撤销/升级/drain；固定任务不偷换执行实例 |
| J18 | 预算/用量/真实费用未知；声明硬保证但无证据时拒绝；断连后不默选付费兜底 |
| J19 | Web、Windows/macOS 桌面、移动完整交互端可走主旅程，受支持弱端状态与强认证交接正确；各目标平台分别构建/运行 |
| J20 | 连续至少 72 小时混合真实运行覆盖 schedule/loop/重连/撤权/恢复；无重复副作用、丢终态、未授权读写；用户可见延迟实测 |
| J21 | 旧版本/不兼容合同拒绝、N/N-1 兼容、迁移中断/恢复、完整安装制品、卸载保留账本与必要恢复信息 |
| J22 | 现有相关 required gates 及本次性能基线无回退；Anyvia 既有 full SLO FAIL 保留并定位是否阻碍本次目标负载，不改阈值/缩分母冒充通过 |

交付前固定个人目标负载及阈值：最低 3 个完整交互客户端、2 个 OctoDesk 节点、20 个启用 schedules/工作区、8 个排队/运行任务（实际并行按资源限制），包含稳定、重连、撤权、故障窗口。局域网 durable 状态投影 p95≤2s、操作入账 p95≤1s（不含模型/人等待），断线后可达恢复 p95≤10s；测量负载/硬件、样本数和最坏值一起交付。此为本集成的新增验收目标，不覆盖/降低既有更严格的容量 SLO；未满足须修复或由用户明确改变目标，不能自行降标。72 小时是真实观察时间，快进时钟只覆盖定时语义，不代长稳。

必须交付可恢复的soak runner及停止开关，使用隔离项目、无敏感内容、无真实收件人的可确定工作负载；真实模型样例仅使用用户明确可用的账号/路线及有限预算。runner记录开始/结束、进程中断与有效观察时段，持续费用/失败/资源阈值达到即安全停止并保留证据。不得为了凑72小时无界调用模型、自动发信/购物或擅自后台守护；长稳开始条件在两个prompt明示，缺条件记BLOCKED并完成其它工作。

J19 平台验收需记录真实支持矩阵：本机 Windows、用户已有 macOS、Linux Host；移动与小屏按产品现有支持范围逐端验证。无法取得的设备/真实模型/网络/时长是具体外部阻塞，全部可做工程仍继续。不得称“完整接入已完成”再把 J01–J22 留给用户。

## 11. 双仓协作与真实终点

Anyvia 任务负责共同 schema/向量、consumer/Host adapter、个人组合运行、设备/UI 和联合 runner；OctoDesk 任务负责 producer/native 控制、loop/schedule/Memory 实现、native UI、provider conformance 和原生证据。双方维护同一 ID 的验收条目，各自可读对方制品/源码但只修改自己的仓库。

推荐同时在两个项目开始：Anyvia 首先输出合同包与 reference peer，OctoDesk 同时完成领域缺口和桥的骨架，接收合同后用真实 provider 替换 peer；双方持续跑兼容与联合测试。一边缺实现时另一边完成所有独立工作，并生成精确的缺口/测试复现/合同版本交接，不能用 mock 将整体标完成，也不能在“等对方”时不做仍可做工作。

两边都收到对方可运行制品后，Anyvia 跑联合 runner；发现 OctoDesk 缺陷交回 OctoDesk，同理反向修复。不是各仓只做一次并永久收工：两个 prompt 都要求跟进到各自必需项和联合门禁关闭。若只能串行，先运行 Anyvia prompt 交出合同和 consumer，再运行 OctoDesk prompt，最后回到 Anyvia 原会话完成真实联调；OctoDesk 会话保留直到其联合缺陷闭合。完整交付存在真实依赖，不能承诺彼此尚未实现时单仓已完整验收。

最终状态仅在全部必需能力已接通、J01–J22 适用场景及 `01-PROTOCOL-RESEARCH.md` 的P01–P08必要升级/兼容门禁有真实证据且无阻塞时为 `INTEGRATION_ACCEPTED`。原本就未验的第三方消费产品账号不隐性成为OctoDesk接入前置，但其协议代码/权限负例回归不得省略，账号实测状态独立列出。单仓工程完成可记 `IMPLEMENTED_PENDING_JOINT_ACCEPTANCE`，它明确不是本次目标完成。授权不足/环境缺失记具体 BLOCKED，给出已备妥的测试入口和待提供条件；不要将不可取得的外部条件伪装为代码已验证。正式签名、公开发布、生产部署另按用户具体授权；无需公开发布即可在授权设备完成完整私人接入验收。
