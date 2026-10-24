# OctoDesk 全量接入调查与设计输入

日期：2026-10-22。状态：只读源码调查和方案，未实施、未运行真实模型/远程机器/产品验收。调查对象为 C:\WorkSpace\OctoDesk 当前有大量改动的工作树，行号仅对应本轮读取；不能把本报告当某个已发布 commit 的能力认证。

用户随后要求深入互联网协议研究；标准选择的新增建议见同目录 `research-standard-fit.md`，正式执行以最终联合合同/分仓方案为唯一决策源。本稿是调查输入，不与最终合同形成第二协议权威。

本稿中的local/account/department/org是归属简写，不是OctoDesk原生枚举。源码 `packages/core/src/memory/contract.ts:20` 的ownerKind为local_user/account_user/department/organization；联合scope标签只在profile边界一对一映射，namespaceId原权威opaque标识不改。精确线值以最终冻结schema为准。

## 1. 结论

OctoDesk 必须开发。已有运行、计划、调度、记忆、审批和产物领域底座，但没有可供 Anyvia 完整且可靠调用的外部控制产品。补的是受治理的 integration 接口、持久命令/事件以及现有领域缺口；不另造 Agent 执行器，不复活退役 Goal Mode，不放宽原 mobile desktop-remote 的 remote-minimal 限制。

建议 Anyvia Agent Host 通过既有出站链路连接 Anyvia，并在 OctoDesk 同机通过 named pipe/Unix socket 调新 scoped integration 适配器。OctoDesk 不新增公网入站服务。跨机器由 Agent Host placement 选择，特定执行固定宿主。应用退出/休眠明确 offline，不声称 OS 常驻调度。

## 2. 已核源码事实和缺口

| 领域 | 当前证据 | 接入缺口 |
| --- | --- | --- |
| CLI 受管运行 | `electron/services/workbenchControlAdapter/agentAdapter.ts:37` list 返回空；`:42` execute 经 flag、`:61` 需要窗口，`:83` 调 executeAgentWithGovernance | 真实助手目录、workspace/会话/身份绑定、异步命令和持久运行控制尚缺。原接口只 agentId/prompt/files，不能直接充当全量产品 API |
| broker | `electron/services/cliControlPlane/broker.ts:226` capability，`:254` 执行入口，`:195` cancel；`idempotency.ts:41` LRU | 进程缓存不能承诺重启/并发幂等；须 principal+operation+payloadHash+requestId 绑定、事务 claim、持久结果、重试查询，不能未知副作用重放 |
| MCP | `electron/services/mcp-control/server.ts:9` 明确 PLACEHOLDER/UNAVAILABLE；`docs/features/cli/README.md` control serve/install 拒绝 | 本次不把它列接入依赖。直接本机受控协议已足够；若产品另承诺 MCP 才需额外 SDK/stdin/stdout 接线 |
| Remote | `packages/core/src/contracts/desktop-remote.ts:32` 写能力仅具名例外；`electron/services/desktopRemoteHost/remote-service-adapter/realAgentRunner.ts:398` 强制 remote-minimal；`:151` 工具 deny 构造 | 不可在这个既有通道开放通用写、Memory、调度，破坏移动合同；需要独立 integration principal、能力及本机适配 |
| 单轮 Agent loop | `packages/core/src/agent-loop/AgentLoop.ts:223` 只有 cancel；`AgentOrchestrator.ts:279` 转发 cancel；`packages/core/src/contracts/agent-runtime.ts:16` resume=unsupported | 没有可声称跨重启 checkpoint resume 的完整 Agent 控制。必须补持久受治理 loop controller/checkpoint，或清楚分配到现有计划续跑，不能把重新发 prompt 叫恢复 |
| 工具迭代 | `packages/core/src/engine-loop/EngineToolLoop.ts:318` iteration，`:428` 重复签名、`:527` 连续错误护栏；`electron/services/engines/DirectEngine.ts:1117` maxIterations、`:1262` 真实使用核心 loop | 可复用执行护栏；需要 runtime control hooks、安全检查点、预算更新和持久进度投影。原源码没有 pause/resume/checkpoint 接口 |
| Steward loop | `electron/services/workAssistant/planRunner.ts:71` run-until-blocked，`:80` pending effects 阻完成，`:210` pause，`:233` abortActiveSteps；`orchestratorService.ts:2049` runPlan，`:2219` pausePlanRun | 有计划级续跑基础但 pause 会 abort 当前步骤，并非序列化工具循环；新增外部控制要区分 safe pause / pause requested / unknown effect，不能提前返回 paused |
| 重启恢复 | `electron/services/workAssistant/orchestratorService.ts:2225` 孤儿 executing 计划暂停，步骤 waiting_confirm，需人核实 | 安全行为已存在，应延伸到新控制面；禁止统一自动重放。新控制面需实际恢复记录、reconcile 入口和可见说明 |
| 状态账本 | `packages/core/src/runLedger/runService.ts:437` RunService，`:629` appendArtifact、`:780` stale reconciliation、`:798` get、`:802` detail | 有领域账本，不等持久事件订阅。需要 outbox+cursor+snapshot，稳定 eventId、resource revision、终态不可逆、重连补投；审计不是逐 token event store |
| 调度 | `electron/services/scheduler/scheduledTaskFireRunner.ts:108` inFlight Set；`:157` 只核 agent 是否存在；`:181` 尝试建 Run，失败 catch 后继续；`docs/features/schedules/README.md` 记录 B3 未完 | 目录 grant、fire 前 enabled/identity/scope 复验、ledger 原子入队、持久 occurrence 去重、补跑/时区/DST/重叠规则、编辑与远程 CRUD 都须完成，不能仅包现有 create/setEnabled |
| 审批 | `electron/services/actionLedger/stewardEffectService.ts:209` approve、`:223` binding、`:309` payload preview、`:336` 执行、`:356` 本地主体、`:386` reject、`:462` pending list | 可复用 exact digest/失效/TTL/flowback；需要真实远端 actor 与 grant、审批摘要完整投影、expected revision、原子争抢、撤权与完成回执；不能伪装 local-user |
| Memory | `electron/services/memory/memoryService.ts:90` 服务面，`:139` 唯一 packet、`:696` 手工 CAS upsert、`:719` deep forget；`agentService.ts:639` remote-minimal 跳过采集 | 底座完整度较高但没有 Anyvia federation adapter；IPC trusted sender 不能代多主体授权。需 scope+namespace+source+egress 全链、packet/receipt、proposal、revision、forget/tombstone 传播 |
| Memory 规则 | `docs/features/memory/CONTRACT.md:95` remote-minimal 不入队，`:128` 外部 Agent 最小只读 packet，`:134` 本机不自动上云，`:147` 深遗忘 | 新入口以明确 integration 运行授权启用 Memory，不能简单删除 remote-minimal 判断。Anyvia 数据是外部来源，不允许写 active 或篡改 provenance |
| 产物 | `electron/services/workAssistant/artifactVerifier.ts:35` 注册文件读取、`:53` 验证；`artifactHostAccess.ts:24` 受控依赖读取；RunService appendArtifact | 需授权 opaque ref、metadata/分页下载、过期/撤权/删除、内容 hash/大小/MIME、最终产物和投递状态分离，不能外发本地路径 |

上述缺口只用于本次全量接入需求，不把其它冻结子项目、所有外部代理或历史功能未完成全部重新立项。

## 3. OctoDesk 必改设计

### 3.1 Integration 身份和协议

复用本机 socket transport/broker，新增独立 capability profile `anyvia-integration` 与领域 DTO。配对时桌面显式授予给具体 Anyvia host/device 的能力、workspace、agent、Memory namespace、出口目标；撤销/换账号令 grant epoch 失效。socket 原 token 仅连接凭据，不能一张 token 自动拥有全部个人内容。新的封装由真实调用者认证产生 principal；不信任请求自己填写 actorId、tenantId 或路径。

`electron/services/cliControlPlane/server.ts:19` 明确当前只接受 human-cli；新增 profile 需要实际 hello/auth 接线和绑定凭据，不能只改 capability 表。客户端自报 host/device/profile 不构成认证。

协议必须有版本握手、hostInstanceId、capability availability（supported/enabled/authorized/ready 及原因）、schema hash、稳定错误码、分页和限额。先设计运行态能力，不以静态注册表声称功能可用。传输无网络时保持产品既有本地工作。

推荐 Anyvia 放跨仓 vendor-neutral 合同源、JSON Schema/TS 生成包及 conformance fixtures；OctoDesk 以固定版本+hash消费，只把 OctoDesk 私有领域适配留自己 core。两仓禁止各自手写同名协议。两份实施 prompt 必须写同一合同版本、变更流程和准确依赖 artifact；若选择 OctoDesk 作为 SoT 也可，但只能有一个。

### 3.2 命令、事件、快照

外部命令先持久接受再异步执行，响应 `{commandId,status:accepted}` 不等成功。command key 绑定 principal+service+method+canonical payload hash；同 key 同 payload 返回同 receipt，不同 payload 冲突。事务内唯一约束防并发；lease+fencing 阻旧 worker。请求到达后断链不取消已授权长任务，取消是显式命令。

事件为 at-least-once，resource revision 和 eventId 去重；同DB且可参与同一事务的持久状态变化及 outbox 同事务。跨DB/外部副作用使用持久saga、原effect ID与领域回执查询，不为追求原子性绕治理服务直接写库。snapshot watermark 后接 events，旧 cursor 超 retention 时返回 resetRequired 和新快照，不静默漏事件。正文/内部 reasoning 不进入状态事件；安全展示摘要、工具阶段、真实单位进度、耗时/预算、审批、产物、终态供投影。runId/executionId/conversationId/planId/loopId 各自含义明确，保 origin 和 parent IDs。

最少方法族：capabilities/status；agents/workspaces/sessions list/get；tasks/turns create/get/list/control；runs snapshot/events/reconcile；plans get/revise/run/pause/cancel；loops create/get/list/pause/resume/stop/updateBudget/resolve；schedules list/get/create/update/enable/disable/delete/runNow/missed/reconcile；approvals list/get/decide；artifacts list/get/fetch；memory namespaces/search/get/proposals/list/decide/explicitEdit/forget/receipts/changefeed。含需要用户决定的边界时返回结构化 pending/actionRequired，而不是静默降级成功。

### 3.3 Loop 完整语义

区分三个层次：引擎一次运行的工具迭代、Steward 多步骤计划推进、用户的长期目标迭代。前两者已有局部底座，第三者不能凭 `multi-device-loop` 测试名或已退役 `agent goal` 声称现成。

对外 loop 统一控制记录由 OctoDesk 持有，复用现有 AgentLoop/EngineToolLoop 和 Steward；持久 goal、计划/任务 binding、约束、停止条件、budget、iteration、lastSafeCheckpoint、effect receipts 和执行 lease。定义 draft/queued/running/pause_requested/paused/waiting_approval/waiting_input/recovering/stopping/stopped/succeeded/failed 等状态及合法转移，内部原枚举做显式映射，不伪造统一成功。

补安全边界 checkpoint：仅在模型/工具调用配对完成、实际副作用回执可确定的位置持久化。pause_requested 阻新工具，等待在途完成；取消协作取消并等待确认，未知则 stop_unconfirmed/needs_reconciliation。恢复只从合法 checkpoint，并检查 authority epoch、source revision、记忆 deletion epoch、预算和宿主 lease；未知外部效果由用户复核，不能盲重放。厂商不支持 native resume 时诚实使用已有稳定会话上下文/计划级续跑，记录新 execution 和 continuationOf，不声称恢复原进程栈。可更改目标/预算需 expectedRevision，扩大权限或工具范围重新授权。

checkpoint 只保存结构化领域状态和允许的上下文引用，不保存浏览器 cookie/凭据、任意工具内存、完整进程快照；不冻结进程或复刻另一个计划状态机。已存在的计划人工 pause 不因事件或审批解决偷偷自动唤醒。

长期 loop 一次调度只创建一个 loop/run；内部每轮不被 Anyvia 再次周期派发。停止条件应是可验证结果/人工验收，模型自称 done 不是唯一判据。无进展、工具错误、预算、超时、等待审批都可见且有恢复动作。Anyvia 只发送控制意图，不能拥有另一个执行循环或强行修改最终事实。

Anyvia当前单task最长两小时；短命令deadline、单attempt时长、长期loop lease与总寿命独立。manifest区分native_resume、plan_resume、checkpoint_continuation、queued_append与steer。撤权/卸载阻止新轮次并向在途发停止请求，确认前保stop_unconfirmed与查询对账；断链不证明停止，已发生副作用及必要审计保留。

### 3.4 调度单一权威

每个 schedule 持久 `authority=anyvia|octodesk`。Anyvia 类型由 Anyvia 计算 occurrence、placement、deadline/补跑，OctoDesk 只执行有去重 ID 的 occurrence；OctoDesk 类型通过新接口管理现有本地 cron，Anyvia 只投影，不再计算并触发第二份。authority 切换需停旧触发、保存水位并对账，禁止双跑。

两种类型都必须定义五字段 cron/一次性、IANA timezone/DST、启停/编辑 revision、overlap、missed grace/catchup latest/all/skip（有界）、宿主离线/退出/休眠、最大并发和截止时间。事件触发只开放用户明确选择并授权的来源，过滤、去抖、dedupe、来源信任与频控；不扩建 OctoReport 冻结后台。任何触发都不是新的工具授权。

补现有 B3 scope grant 的原生选择/一次消费/TTL/realpath/sender 绑定；Anyvia 选择只能指向桌面已授的 opaque workspace grant，不能递交裸路径假授权。fire 前复验 agent enabled、创建者、scope/consent、输出去向。schedule occurrence、run 创建与水位同事务；账本失败零执行。应用关闭不运行的现行为仍保留，由 Anyvia 表达 offline/missed；不自动加系统服务。

### 3.5 Memory 联邦及人审

OctoDesk 的本机/账号/部门/组织 Memory 保持原权威，Anyvia 自己的设备/个人上下文保持自己的权威。建立版本化引用 `(provider,principal/namespace,recordId,revision,sourceRefs)`，联邦检索按请求 scope 单次授权返回最小记录/packet，无自动全库镜像。跨边界由 source 权限 AND egress/接收方授权控制，Anyvia 网关可保存的数据类别要明确。

OctoDesk task 使用 memory=true 时通过唯一 composePacketInjection 及真实 provider-send receipt；capture 只在用户选择的 consent 下运行。Anyvia 资料进入外部来源 snapshot/receipt，AI 只能 proposal；用户显式“记住”走手工快路但仍确认准确 namespace/内容。远端修改/删除有 revision CAS；共享发布仍原审阅流程。五开关相互独立。

forget 与撤权变化以 durable changefeed 通知另一端清理 packet/cache/index/候选及阻断未来上下文；离线端重新连接先同步删除代次再使用旧缓存。旧 conversation/retry/provider continuation 中的受控记忆也须通过 lineage 校验；不能仅删列表行。明确已发给外部模型的历史数据无法承诺追溯删除，但未来注入必须阻断。

### 3.6 审批、澄清与产物

保留 OctoDesk 作为执行授权裁决者，Anyvia 承载经授 scope 的代理审批界面。待批 payload 由 OctoDesk 生成完整可审阅摘要/diff/对象/接收方/副作用/digest/expiry；Anyvia 不能用自己的总结替代 exact approval。超长可分页但最终完整 digest 相同，批准传 expectedRevision+digest，身份/设备撤权、对象变化、过期、重复点击、两个端同时批准均在 OctoDesk 原子复验。没有可安全远端批准的工具则显示“回桌面审批”，若全量承诺包含该工具，必须补真正远端 handler 后才算完成。

当前 Steward 只实接 email_send/calendar_create/file_move/file_copy 四类物化适配器，headless destructive/delete 不物化，bash/browser/MCP 不进其执行面（`docs/features/work-steward/README.md` 的“物化动作、审批与恢复”）。本次需要逐条能力矩阵，不能因 schema 有九个 effectKind 宣称九种 handler 已有；不自动扩展既有禁止工具。UNKNOWN 的邮件/日历 query 当前还是进程内 Map，不是持久 provider 反查，需真实 action 身份和可审计 reconciliation 才能跨重启恢复。

clarification 和 approval 不混，回答澄清不能授扩大范围。产物返回经 export gate 的 opaque handle，下载逐次授权及大小/hash验证；URL/路径不可作为任意读盘入口。完成结果、产物生成、投递成功三种事实分别记录。产物删除、链接过期和权限变化有明确 UI，不用一条 completed 遮盖失败。

## 4. 验收闭环（两仓共享）

1. 新用户真实 UI 配对→选择已有 workspace/agent/scopes→Anyvia 发现→创建真实任务→OctoDesk 真实执行→流式进度→可用产物→同会话续问；CLI only/fixture 不替 UI。
2. Anyvia 权威 schedule 与 OctoDesk 权威 schedule 分别 CRUD/手动触发/定时触发/暂停/改时区/错过补跑，断网和重启不重复，关闭 OctoDesk 明确 offline，重新上线按既定策略补。
3. 多步 loop：暂停安全点、审批等待、修改预算、恢复、停止、达到验收条件；崩溃恰在工具 dispatch 后但 ack 前进入 reconciliation，零自动未知副作用重放。
4. 主机重启/连接重连/事件乱序重复/超 retention/cursor reset，最终状态与 OctoDesk 账本一致；同时两个设备控制同资源只能一个 revision 生效。
5. 执行拒绝、许可/flag/模型未就绪、账号切换、撤销设备/namespace、删除会话/agent/workspace 均不可误执行或显示成功。
6. OctoDesk Memory 实际注入一次真实受控模型请求并有provider-send receipt及可核记录版本；此证据不等于证明模型采信或改变输出。Anyvia 记忆经 scope 进入 OctoDesk 受控 packet；双向 proposal 审批、revision 冲突、forget 后任何新注入/重试都不含已忘内容；外部内容不能伪造手工 provenance。
7. 审批 exact payload/digest 的批准/拒绝/过期/并发/变化，远端实际影响 OctoDesk 而不是本地卡片置绿；artifact 真实下载 hash 与本地相符，越权/路径穿越/过期拒绝。
8. Windows named pipe、Mac Unix socket、Linux 对应受支持宿主至少对部署声明的平台各取证；未测平台明确 NOT_RUN，不把 WSL 当 Linux 目标设备验收。若当前环境只 Windows，交付必须保平台阻塞列表，不宣称全平台完整。
9. 记录两仓精确 commit（未提交候选加受控 diff/hash）、协议版本/hash、真实 host/device、命令、UI证据、run/command/occurrence IDs、模型调用/费用范围；使用临时工作区与无敏感 fixture 资料，但真实服务/真实 executor，不 mock 两边接口。

## 5. 自足实施 Prompt 必备要求

提示必须包含：本报告与最终主方案的固定路径/复制方式；另一仓准确接口合同 artifact；不继承历史运行/发布授权；只改 OctoDesk；当前工作树保护；先更新合同再实现全部消费者；功能覆盖清单；真实 UI/核心/异常/两仓 E2E 完成定义；不得以完成接口骨架、mock、首阶段、文档或隐藏按钮作为结束。

另一仓尚不可用时，应完成所有能独立完成的生产功能和 conformance、产出可安装候选及启动/联调指南，并明确状态“WAITING_FOR_PEER，不是完成”。第二仓必须消费固定对端候选并真正联调；联调发现对端缺陷必须形成精确可执行回补 prompt，不能偷偷跨仓修改。两份实施会话不可能在对端未实现时各自诚实证明跨仓完成，因此计划应规定协议先行、OctoDesk provider先交候选、Anyvia consumer后集成、必要双方回补后同一对候选总验收。不得把此物理依赖包装成两个完全独立一次执行必然 GREEN 的任务。

## 6. 对 Anyvia 初稿的交叉评审

评审对象：同目录 research-anyvia.md 首稿；已把以下具体修正交给其作者及主主持，并要求在最终方案吸收。总体单链路、持久 saga、唯一 schedule authority、OctoDesk loop controller 划分成立。

| 级别 | 发现 | 必须修订 |
| --- | --- | --- |
| P1 | 将 OctoDesk Memory 称“项目/会话记忆”，身份含 project；实际 CONTRACT:21,46-49 明确 Project 延后、projectId reserved | 使用真实 local/account/department/org namespace + workspace/profile/agent/topic context；session只 lineage，不创建虚构 Project ACL |
| P1 | 原生 Loop 字样可让实施误判已有 pause/resume | 明说 durable loop controller/safe checkpoint 是 OctoDesk 必开发；不可当原生 API 已存在 |
| P1 | forget 只说未来检索和未消费packet不够 | 已发送数据不承诺追溯撤回，但旧conversation/retry/provider continuation未来再次携带必须重建/拒绝并校验 deletionEpoch |
| P1 | “现有 socket pinning 与受控 token”可能虚报已有多设备身份 | 现 socket仅human-cli、token文件；新profile、scoped配对凭据、撤销和真实认证接线必须实做，原token不出host |
| P2 | 删除连接只说停止未来调度 | 每类撤权/卸载明确已运行task/loop动作（停止请求/保留观察/未知对账），不能把断链当cancel成功；保留已发生效果和审计 |

Anyvia 提出的生产 Recovery Authority 若其远程 execution 入口确为强制依赖，必须作为安装/引导/恢复/负例验收的实际交付项，不能留“配置示例”后宣告个人远程场景完整。不得以改名 local_test_authority 或 loopback 反代规避。
