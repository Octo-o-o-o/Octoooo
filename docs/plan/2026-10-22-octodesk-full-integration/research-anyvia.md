# Anyvia 侧源码调查与完整接入初稿

日期：2026-10-22。调查对象：C:\WorkSpace\Octoooo，HEAD a65fa427a30db2ee1cbe73aeccf8351178062de1，加当前未提交工作区。产品代码只读；未运行模型、远程服务、部署或修改既有工作。本文区分事实和提案，不把已有测试文件当成本轮通过证明。仓库大量正在进行的 UI/桌面/身份修改，实施前必须重核基线并保全。

## 1. 已核实事实及缺口

| 能力 | 当前证据（仓库相对路径:行） | 缺口 |
|---|---|---|
| Source/Control Connector | packages/connector-api/src/sources.ts:5-18；index.ts:33-41 支持 create/inspect/resume/lookupTurn/append/steer；apps/gateway/src/adapters/source-connectors.ts:4-8 仅登记 claude-hooks、aindle-usage | 无 OctoDesk provider/decoder/控制实现；Source 注册不等于执行权限 |
| Durable host execution | packages/connector-api/src/execution.ts:4-17 要求 durable effects、native evidence、无透明副作用重试；protocol/src/host.ts:14-35 定义 ticket/receipt；apps/agent-host/src/main.ts:20,51-53 装配 Codex/ACP/OpenCode | 无 OctoDesk 配置、探测、manifest、连接器、审批适配；不能把外部 native accepted 误写为 completed |
| 队列调度/多节点 | apps/gateway/src/modules/execution/application/scheduler.ts:30-46,59-119；transactions.ts:63,147-160，支持依赖、资源、授权、节点心跳、fairness、固定或自动 placement | 是任务 placement，不是周期计划；需 OctoDesk 节点/项目/worktree/account/model 能力与占用投影 |
| 持续 Loop | tests/multi-device-loop.test.ts:8-9 是 TLS create/append/receipt “闭环”测试；personal-device-input.ts:10 明确不拥有 execution loop | 源码中未见持续目标 Goal/Loop 域。不能从测试名推断已支持；应投影/控制 OctoDesk 原生 Loop，Anyvia 不再自行发下一轮 |
| 周期计划 | 存在 backup-schedule.ts:15，仅备份 | 无通用任务 cron/schedule 域；需新增 Anyvia 计划调度，同时接入 OctoDesk 原有计划的远程 CRUD/状态，单计划唯一触发权威 |
| 个人模式与 execution | gateway/index.ts（实际 apps/gateway/src/index.ts）:9-16 将 --execution-config 与普通 Gateway 分开；execution-composition.ts:42,54-57 支持 SQLite，:65-70 要独立密钥/恢复锚/Passkey或OIDC | 不要求 PostgreSQL，但普通个人网关不会自动拥有 execution；需安装/身份/权限/路由/出站账本桥接 |
| 设备发任务 | apps/gateway/src/gateway/personal-device-input.ts:12,21-25 仅 Claude/OpenCode compiler；:40 状态 execution:not_attested | 设备 OctoDesk 提交、控制、状态、附件需完整路径；不能仅添加下拉框 |
| Human / mandate | packages/connector-api/src/native-human.ts:5；personal-human-runtime-composite.ts:5；personal-mandates.ts:18 默认 unsupported verifier；:49 动作为 answer_confirmed/choose_within_mandate/ask_followup/query_status | 需 OctoDesk native human request 精确绑定及取消/过期/已消费事件；现有 mandate 不是任意 loop/schedule 执行授权 |
| Memory | personal-vault.ts:628 来源生成 candidate；:714 contextPreview；:824 起 searchRecords；personal-data-access.ts:41 owner 搜索，:127 有逐记录/用途/版本/主体授权；:303 撤销 | 已有用户记忆与授权系统，但不能默认对 OctoDesk 开放，更不能把两库双向镜像 |
| MCP | personal-mcp-http.ts:100,113,118 三工具：anyvia_take_authorized_context、anyvia_report_context_use、anyvia_propose_memory_candidate；:102 明确无 vault 搜索/Agent 控制 | 如要运行时主动检索，需新增带范围/用途/预算/授权代次的检索与 context packet 流；不得假设当前 MCP 已具备 |
| UI/进度 | apps/web/src/execution/main.tsx:16-19,91-97 任务/历史/节点/审批/运行环境；owner 下有 personal-human、artifacts、memory、cases 等页面 | 缺原生 OctoDesk 项目/会话/goal/loop/schedule/memory 联合 UI、细粒度时间线与传输新鲜度/原生状态区分 |
| 恢复 | apps/agent-host/src/journal.ts:6-14 FULL/WAL receipt/cursor；supervisor.ts:100-102 query 原生证据；transport.ts:39-40,69-88 持久流/审批/回执 | 可复用，但 OctoDesk 需提供按 commandId 可靠查证与事件 replay，断线未知不得自动再创建 |
| 资源/费用真实性 | probe.ts:26 当前 native instances 声明 cost_enforceable:false；policy.ts:9-11 无资源 enforcement 时允许普通 owned runtime；transactions.ts:63 硬成本不可执行则拒绝 | OctoDesk 不可虚报硬隔离/硬费用上限；软预算 vs 硬能力清楚标明；Loop 长寿命不可借用单 task 最大两小时 deadline（policy.ts:18） |

当前调查没有 OctoDesk 适配器实现的证据。旧实现/评审报告只可作背景；本轮没有执行全量测试，不能声称现有全绿。

## 2. 建议权威划分和唯一执行链

Anyvia 管用户跨设备入口、授权、计划触发（authority=anyvia 的计划）、跨主机 placement、设备通知、投影。OctoDesk 管项目/原会话、原生 run、执行子进程、native approval、Loop 轮次/达成判断/预算、原生 memory，以及 authority=octodesk 的本地计划。任何目标实体只有一个命令消费者和一个触发者。这里 Loop 权威是拟议职责：OctoDesk 的现有 AgentLoop/EngineToolLoop 没有完整 pause/resume/checkpoint，Steward pause 会 abort 当前步骤再显式 runPlan；必须先新增持久安全控制，不能视为现成可接能力。

统一路线：Owner/设备操作 → Personal 原始 dispatch/控制意图 → Execution bridge 的持久映射/outbox → 现有 execution effect/ticket → Agent Host outbound WSS/HTTPS → 新 OctoDeskExecutionConnector → OctoDesk 现有本机 socket API → 原服务。收到 OctoDesk durable command receipt 与事件后逆向投影。不能另加“同机直接调用”第二条执行链；连接器查询可直接只读。

Personal 与 execution 当前是独立 DB/事务：桥必须是持久 saga，不能假设跨 DB 原子提交。保存 source intent id + authority epoch + target digest + deterministic execution effect id；入口只产生一份原始意图，outbox 幂等投递，下游 inbox 同 id 同 digest 返回原收据，异 digest 冲突；未知先查证。执行前 final admission 必须重核原 Personal revocation/限制/到期，不能只在 enqueue 时复核。建议复用原始授权快照签名和短期限 admission，保留既有个人权限真源，不复制一个可独立放行的权限库。

## 3. 个人使用可安装，而不是配置示例

建议在普通 Gateway 安装生命周期中管理一个 execution 子服务，复用 composeExecutionGateway 和 SQLite；不硬塞另一套数据库事务进普通 Store。启动、健康、关闭与升级由同一安装器管理，可同进程两个 listener，但业务库与权限边界保持明确。Owner UI 同源提供 execution 页面和严格代理/BFF，浏览器不用另开端口；host 通过独立 TLS1.3/mTLS endpoint 出站接入。是否同进程不是安全或协议契约，重用 composition 是目标。

身份桥建立 ownerId ↔ execution actor/tenant/device 的明确绑定。现有 Owner token 只允许发起安装/配对流程，不自动升级为 execution 强认证。首次连接用真实 Passkey/既有加强认证动作签发 audience/tenant/device/operation/expiry 受限会话；对敏感动作重认证，并联动设备撤销与 authority epoch。用户通过向导完成，证书/签名密钥/配置/SQLite migration/host service 安装由软件生成；不得让用户手写 execution.json 或粘贴私钥。

远程部署当前硬约束：execution-composition.ts:69 非 loopback bind 必须 RemoteRecoveryAnchor；local recovery-config.ts:9-13 明确 local_test_authority 只供 conformance，不能宣称生产独立保护。remote-recovery.ts:15-17 要业务备份不包含 authority 签名密钥/单调 head；:25-27 用 HTTPS mTLS /v1/recovery/read、append。搜索 apps/scripts 仅见客户端，未见可安装生产 anchor server。

因此完整方案必须补可安装的轻量 Recovery Authority 服务及配对向导，支持部署到用户另一台常在线个人机器/自托管节点，提供单调 append、签名分页、mTLS、ACL、备份隔离、恢复拒绝回滚、离线明确不可恢复/不可新增敏感授权。独立机器可提供更强故障域；仅另一个同机目录不等于此保证。不得通过绑定 loopback 再反向代理来规避远程模式的恢复约束。若产品另选 OS/外部安全存储实现等价生产锚，须显式设计、测试、评审后新增受支持类型，不能把 local_test_authority 改名。当前本地模式也须明确其安全等级；交付报告要区分个人单机运行与生产远程恢复保证。

## 4. Anyvia 必做工作包

1. **契约**：引入明确版本化 OctoDesk bridge contract，包含 capability manifest、project/workspace/account/model目录、command/receipt/event/snapshot、run、loop、schedule、approval、artifact、memory packet/proposal。现有 host/1 closedObject 解码要求精确 keys（protocol/src/host.ts:58-62），不能静默塞新字段。保留 v1，协商 host/2 或独立版本化扩展帧；旧端 read-only/unsupported，不能写成功降级。协议冻结后共享 schema/fixtures/compatibility tests 和 checksum 给另一仓。
2. **连接和Host**：新增 OctoDesk config union/probe/connector/manifest；复用现有本机 socket 传输，但新增受认证的 integration profile、scoped pairing credential、目标 pinning 和撤销机制。现有 socket 仅接受 human-cli，原文件 token 不能外发或假装已有设备级授权；绑定 installationId、epoch、project/workspace、account、provider、native session。源观察与执行权限分别登记。配对、撤销、重连、证书轮换、版本不兼容、OctoDesk未运行、升级及卸载 UI。
3. **个人桥**：上述 provisioning、身份桥、DB saga、authoritative revocation final check、断网恢复和原始 effect 映射；同机、两Mac/Windows/Linux host统一路线。个人SQLite为正常验收；PG仅额外规模/多网关模式，不能成为个人前提。
4. **调度与Loop**：Schedule CRUD、时区/DST、单次/周期、missed-fire policy、overlap(skip/queue限额)、截止/预算、nextRun/history；occurrenceId 稳定去重，禁止补跑风暴。Loop create/start/pause/resume/steer/stop、停止原因/轮次/检查点/目标达成证据/待人类输入投影；所有下一轮只由 OctoDesk 发起。Anyvia 调度只放置 Loop root，短命令票据与长目标 lease 分开，不拿 task 的两小时 deadline 假装长期循环。原生调度 schedule 可远程 CRUD，但 authority=octodesk 时 Anyvia不触发。
5. **状态进度**：独立 connection fresh/stale、desired/observed、command accepted/native accepted/running/terminal；run/turn/tool/subtask timeline、Loop iteration/progress、错误/成本/产物。未知百分比显示未知，不能从 token 数估算完成度。事件每对象 revision+cursor，snapshot/replay/压缩窗口+gap 重建；现有直接在OctoDesk启动的任务也可发现和投影，控制须单独授权。
6. **Human**：reuse human requests、mandates、加强认证，精确 native request/revision/参数摘要/options/expiry；同机与手机竞态仅一个答复消费。拒绝、过期、取消、native cleared、Loop等人必须闭环；不得用一般任务授权替代工具审批。已有 mandate 动作集不足处新增确定性 compiler，不开任意执行口。
7. **Memory 联邦**：Anyvia个人长期记忆、OctoDesk原 namespaceId 保持 opaque identity，各自权威；真实 ownerKind 为 local_user/account_user/department/organization，local/account/department/org 仅作联合 scope 标签映射；workspace/profile/agent/topic 是情境，session 是上下文/lineage，不擅自升级为项目记忆 ACL（OctoDesk projectId 仍保留给以后）。可统一目录/搜索结果但明确来源。按对象版本/用途/主体/字段/时效/预算创建 context packet，先检索后授权交付，host固定传给该run/loop iteration；将 used/received 与模型实际使用证据区分。回写只向来源库提 proposal、审阅/冲突/确认后成为新版本；撤销/删除停止未来检索与未消费包，清理桥缓存并给回执。未来恢复/重试还须检查 deletionEpoch 和 lineage，重建或拒绝含旧记忆的 conversation、summary、provider continuation；不能只清列表和未消费包。已发外部模型的历史内容不能声称追溯召回。MCP可作为受控 memory 工具，不作为任务控制中枢。
8. **UI/所有表面**：桌面/响应式Owner全能力；移动设备经权限可创建、续问、进度、控制Loop/Schedule、审批、产物/记忆引用；小屏展示摘要和有限操作，完整表单安全跳转同一任务。Anyvia个人首页、项目/会话、历史、attention与通知去重、deep-link至OctoDesk；不能只在独立/execution页加按钮。说明设备固有交互限制不等于后台能力缺失。
9. **交付**：数据库升级/旧配置兼容、插件/连接移除时停止未来调度并保留审计、可取消的安装、无秘密日志、文档/示例真实可跑、能力诊断导出。断线不等撤权；撤权/移除时默认阻止新调用和未来轮次，向可达执行端发送 stop，是否允许已在途效果完成由该操作既定策略决定。无法确认停止则显示 stop_unconfirmed 并保留对账身份，不写 stopped；原控制凭据撤销后仅允许被严格约束的收据/停止对账通道，不能继续一般控制。UI移除不能抹掉已经发生的效果或孤儿任务。

## 5. 共享协议必须冻结的语义

每个命令：protocol/version、commandId、idempotencyKey、payloadDigest、actor/device/installation与epoch、authority/权限代次、target（host/project/workspace/native session/run/goal/loop/schedule）、expectedRevision、issuedAt/expiresAt、causalRoot/parent、grantRefs。每个收据：received/accepted/rejected/applied/unknown、native对象ID、revision、审计ref、不可伪装的terminal evidence。命令状态与工作状态分离；取消请求和已停止分离。相同ID相同payload只返回原结果，不重做。

Schedule authority 默认创建后不可直接改字段移交；转移采用 pause旧authority→确认无未决发生项/保留watermark→新epoch接管，失联不能双启。Loop controller=octodesk；Anyvia错误重发/重复按钮不得发第二轮。模型/provider能力缺失是明示 unsupported，执行端不得静默换模型/账号/host。

Memory身份固定 origin+principal+namespace+id+revision，Anyvia space 与 OctoDesk 实际 namespace 需显式映射，不把 workspace/project 当新增 ACL；不能裸字符串“memory”。Artifact使用digest/size/mime/授权下载令牌及到期，禁止远端本地路径作为下载地址。Telemetry与原生收据须来源认证，外部自然语言或文件内容不得声明能力或命令授权。

## 6. 完成定义与依赖

应先双方共同冻结协议及互相验收fixture，然后 OctoDesk 原生服务/持久command/event/loop/memory API和Anyvia连接器/个人桥并行，最后共同真实联调；mock完成只计开发阶段，不能宣告用户接入完成。两个独立实施prompt必须都含相同contract版本/路径/checksum、另一仓候选commit和等待依赖状态，依赖缺失时仍完成本仓全部可做事项并明确尚未验收，不能交付假绿。

验收至少：个人SQLite全新安装→配对→真实项目任务→进度→原会话续问/steer→产物；手机审批与本机竞争；Anyvia周期计划和OctoDesk周期计划分别真触发且不重复；Loop多轮、暂停恢复、停止、断线和重启恢复；双向memory检索/授权packet/候选回写/冲突/撤销删除；原生创建任务发现；服务崩溃在accept前/后、断网/乱序/重复/游标过期、升级/证书轮换/恢复旧备份不重复副作用；未知保留与主动查证；非支持能力/权限边界/错目标负例；Windows、macOS、Linux各自真实候选commit/架构/命令/结果及未测状态。

正向真实运行允许先使用隔离测试项目和可确定的本地provider验证协议，但至少一个用户实际可用原生agent must run，不能把fixture/subprocess stub当模型/项目执行通过。不要自动付费/部署；若实施时必须新增账户或费用需实测授权证据，报告明确剩余外部动作，继续其它不依赖任务。

优先验证现有 pnpm build/typecheck/check:boundaries/check:api-index、相关 node/browser/host conformance；新增有意义的跨仓 conformance+故障注入测试，再用真实安装产物/UI验收。记录既有失败与此次新增失败，绝不修改测试期待来吞掉未知/不支持。
