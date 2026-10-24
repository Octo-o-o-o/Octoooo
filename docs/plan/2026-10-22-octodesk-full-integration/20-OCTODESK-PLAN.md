# OctoDesk：完整原生控制、Loop、调度与 Memory 接入实施方案

日期：2026-10-22。状态：实施设计，不是已实现。执行仓库为 OctoDesk；本文件在 Anyvia 方案目录编制，交付时复制到 OctoDesk 同相对目录。唯一共同决策源为同目录 `00-INTEGRATION-CONTRACT.md` 与 `01-PROTOCOL-RESEARCH.md`；本文件细化本仓工作，不另设协议权威。源码调查见 `research-octodesk.md`，标准依据见 `research-standard-fit.md`。

## 1. 本仓完成后的实际行为

用户在 OctoDesk 设置中批准 Anyvia 连接，选择可用工作区、Agent、操作和 Memory 范围。Anyvia 经已有出站 Agent Host 和本机 socket 提交有认证的命令，OctoDesk 真实执行；双方看到同一会话、运行、计划、目标 Loop、审批、产物和终态。已有本机创建的任务也可按 scope 被发现/投影，不能仅展示桥创建的任务。

本仓拥有执行事实及目标 Loop 控制；Anyvia拥有跨设备入口与placement。每条schedule单一authority；每条Memory保原namespace与写入权威。桌面进程未开/未登录/模型未就绪时显示真实不可执行，不假设另有可用headless能力。完成本仓API、测试peer或UI一部分都不是整体接入完成，收到真实Anyvia候选后继续联合验收。

## 2. 必须复用与必须补齐的源码

| 工作包 | 起点 | 当前缺口及落地结果 |
| --- | --- | --- |
| O01 身份/本机控制 | `electron/services/cliControlPlane/server.ts`、`broker.ts`、`risk-classifier.ts`、`token.ts`、`packages/core/src/contracts/cli/` | socket当前只human-cli；新增真实认证的integration profile、逐能力grant/epoch、配对撤销，保原CLI兼容。原本机token不交Gateway、不作为设备业务授权 |
| O02 durable命令/事件 | `workbenchControlAdapter/index.ts`、`cliControlPlane/idempotency.ts`、`packages/core/src/runLedger/runService.ts` | 原LRU仅内存、成功unary缓存；增加持久inbox/outbox、operation/digest绑定、lease/fence、领域映射、查询/对账、snapshot/cursor/GC边界 |
| O03 原生任务/会话/计划 | `agentService.ts`、`workbenchControlAdapter/agentAdapter.ts`、`chatAdapter.ts`、`workAssistant/orchestratorService.ts` | agent.list空、原execute字段有限且默认flag关；真实目录、绑定会话、异步run、append/queued/steer能力、完整plan控制及任务发现 |
| O04 有界目标Loop | `packages/core/src/agent-loop/AgentLoop.ts`、`AgentOrchestrator.ts`、`packages/core/src/engine-loop/EngineToolLoop.ts`、`workAssistant/planRunner.ts` | 通用resume当前unsupported；补目标root/controller、安全checkpoint与真实暂停/续跑，不创建另一套工具执行内核、不复活退役Goal Mode |
| O05 调度 | `scheduler/{scheduledTaskService,scheduledTaskStore,scheduledTaskFireRunner,scheduledTaskHandlers,cronEngine,schedulerBootstrap}.ts`、`workAssistant/{scheduledPlan,stewardTriggerService}.ts` | B3范围grant、enabled/身份复验、ledger失败继续、内存overlap、补跑/编辑不足；本地完整语义、远端CRUD和唯一authority |
| O06 原生人机决定 | `actionLedger/stewardEffectService.ts`、`stewardFlowbackOutbox.ts`、`workAssistant/stewardInbox.ts`、既有confirmation/clarification服务 | 真实actor、exact digest/revision、远端和本地竞态、等待与恢复、未知效果对账；不把普通文本当审批 |
| O07 Memory联邦 | `memory/memoryService.ts`、`packages/core`的layered memory服务、`agentService.ts`实际采集/注入、`docs/features/memory/CONTRACT.md` | 受控namespace查询/packet、跨系统proposal、真实使用证据、revision冲突、撤权/forget传播及旧会话清洁续跑 |
| O08 产物/用量 | `runLedger/runService.ts`、`workAssistant/{artifactVerifier,artifactHostAccess,artifactPage}.ts`、现有export gate | opaque manifest/授权读取、完整性/分块恢复、版本及删除、实际usage与未知费用；生成和送达分事实 |
| O09 协议映射 | core contracts、上述领域service、`mcp/protocol/versionPolicy.ts`、`mcp/MCPManager.ts` | A2A标准对象映射和原生证明；MCP2026/Tasks缺口；所有入口同一operation账本；不新开公网listener |
| O10 Native UI/安装运维 | 现有Settings、Chat TaskPanel、WorkSteward、`src/activities/schedules/SchedulesTab.tsx`、MemorySettings及preload/platform clients | 配对范围/撤销/健康；来自Anyvia标识；完整Loop/Schedule/审批/Memory/产物；升级、drain、诊断、卸载/重启恢复 |

路径是调查入口，实施前重新定位现有后继，不照旧文件布局复制平行服务。现存未提交修改和暂存层必须保留；检查本仓AGENTS、领域合同、runtime/ABI/设计规范后按实际包命令实施。

## 3. 协议、授权与持久边界

共享协议由Anyvia `protocol/`维护，锁 `anyvia.integration/1` provider profile、`anyvia.host/2`、A2A1.0及现代MCP2026。先取得可安装schema包/生成快照、golden vectors和manifest，核版本/hash；不能手写一套相似协议或直接import相邻Anyvia源码。合同未产出时仍做明确领域修复、UI/迁移设计和本仓测试；wire schema冻结前不把临时DTO当正式互操作保证。

交换目录约定：各仓本地 `artifacts/anyvia-octodesk-integration/contract/<version>/` 保存取得的合同包；manifest记录contractVersion、schemaDigest、fixturesDigest、packageVersion、tarballSha256、sourceCommit/dirtyManifest、extension URI/specRevision、标准/SDK/native schema与binary版本、N/N-1向量。OctoDesk另交provider-build-manifest、conformance-results与真实启动/授权/停止指南；这些是实施要生成的产物，当前不虚填摘要或宣称包已存在。

新增 `integration` 领域适配层（最终目录遵当前项目惯例），所有操作复用原服务治理。连接记录绑定OctoDesk installation/user/vault/tenant、Anyvia host/device、配对公钥或等价凭据、allowed operations、workspace canonical identity、Memory namespaces、接收方及expiry/epochs。新profile由认证后的连接映射派生，不接受caller任意自报；需威胁测试同用户其他CLI、跨设备、过期、替换host、跨tenant、重放和未授权scope。沿现有安全存储实现新凭据保护，核Windows ACL/安全存储及Mac/Linux等价行为，不以0600注释当Windows隔离证明。

每命令先持久intent/inbox再返回accepted；唯一键绑定principal/connection/operation，digest含operation类型、target和canonical payload。并发claim单胜；同ID异payload冲突；失败/取消/unknown也可查询。执行权和展示能力分别判断，supported/enabled/authorized/ready可区分，flag/许可/模型缺失不得返回空列表冒正常。

先列真实事务资源图：同库领域状态+outbox原子写；跨Memory云库/外部模型/文件邮件使用持久saga+原effect ID+领域回执查询。不得绕原治理入口写领域表凑事务。所有native ID映射在可恢复状态机里推进，ack丢失不重建run。启动reconcile没有controller的运行，保unknown/待人复核，不猜失败或成功。outbox事件要安全投影，禁止raw reasoning、内部prompt、模型密钥与未获准正文。

支持cursor+stream epoch、事件去重、实体revision、bounded replay、snapshot watermark及全分页完成。撤权/tombstone优先于迟到事件，GC保不可重放边界。drain拒新工作、处理在途；revoke立即阻新命令/新轮次/触发并持久stop意图，未证停止显示stop_unconfirmed。撤销凭据后只保绑定旧operation的最小查证/清理权限，不能恢复普通业务。卸载不删unknown、必要审计或删除水位。

## 4. 原生运行与目标Loop

Agent/会话目录必须真实且scope过滤，原任务/新任务用稳定native IDs汇合。会话续问保原workspace/身份/Agent，不静默新建另一会话；新execution保continuationOf/retryOf。manifest分别声明native_resume、conversation_continuation、plan_resume、checkpoint_continuation、queued_append、steer及已核证据，不用一个resume布尔掩盖能力。未支持的供应商原生能力诚实拒绝，但本次OctoDesk自身必需流程不得通过删能力逃避开发。

目标Loop是持久root、约束和controller，复用AgentLoop/EngineToolLoop/Steward。保存goal revision、完成条件、迭代/空转/时间/token/费用/并行上限、allowed tools/receivers、lease、offlinePolicy、计划/run/产物关联及检查点。每轮有输入与Memory packet、run结果、可验证产物/判据、继续/停止/需人原因，模型自称完成不是唯一验收。

短command ticket与单attempt deadline不能当长Loop授权：Anyvia当前task最大两小时，root用独立有界lease，每轮/副作用前重验scope、revocation、budget；默认断线不启动新轮次。没有硬费用强制能力就明示估算，要求hard cap时拒绝，不能假报可强制。

暂停先pause_requested，阻新iteration/新工具，在工具配对和效果确定的安全点保存结构化checkpoint；不可中断在途保pausing/reconciling。现Steward pause会abort active，不自动成为可序列化resume，需要接通安全暂停与原生确认。恢复复查workspace realpath、身份、工具/模型/receiver、Memory deletion epoch/lineage、审批版本和预算。checkpoint不存cookie/密钥/任意工具内存，不冻结进程。未知外部效果必须真实查证或人工处置后继续。stepOnce只跑一轮，人工pause不能因审批解决、重启或tick自动唤醒。

原单轮工具护栏仍生效；不能因新Loop无限重复失败step、扩大工具或用其它Agent自动替代。目标修订用CAS并失效相关旧approval/effect binding；完成后新输入创建新attempt/任务，终态不回转。

## 5. Scheduler完整化

补B3真实原生目录授权：创建/更改scope时复用 `scopeFolderGuard.ts` 的realpath/vault/home/根目录规则及sender绑定、10分钟TTL、一次消费picker grant；消费后形成持久schedule scope授权引用。远端只能选择已授opaque workspace scope，裸path不能授权。存储、service、IPC、preload、平台client和UI全部贯通；每fire复验持久授权、路径仍canonical、Agent enabled、创建者/身份与output目标，不重复消费picker nonce。拒新skipConfirmation=true，旧true按现行合同禁用待复核，不把持久布尔作授权。

10分钟一次消费grant是创建/更改schedule scope时的picker授权证明；消费后持久保存该次批准形成的scope引用、canonical身份、主体和授权版本。每fire重验该持久授权仍有效，不重新消费旧nonce，也不能因短期picker grant到期让所有周期任务第二次失败。授权生命周期/撤销/目录变化按当前领域合同补齐，不能把一次性证明无限当新scope授权。

创建run/occurrence及last_run水位必须同库事务；目前createRun catch后继续必须改为未落账零executor/零投递。inFlight Set只能优化，持久occurrence/lease/fence才抗重启重叠。fresh/extend保稳定conversationId，原会话删除时失败并停用，不默换新会话。

实现once/五字段cron/IANA timezone/DST、enabled/CRUD/runNow、misfire skip/latest/bounded_all、grace、overlap forbid/bounded queue、nextRun/history与可见失败。继续每workspace20启用上限，除非领域合同另有已批准新值。authority=Anyvia的计划不注册本地cron；authority=OctoDesk本地唯一触发者，Anyvia只投影和送修改意图。

绑定后迁移由Anyvia持久transfer registry保存唯一transferId/epoch head；未绑定本地schedule仍独立，两仓无分布式事务。迁移执行prepare→旧authority drain/fence/watermark/unknown核对→registry CAS新epoch→新authority激活，两端拒旧epoch；任一失联不接管。普通编辑不重放已发生instant。事件按stable ruleId+source identity+eventId去重，ruleRevision只是绑定；历史replay单独授权，限制因果深度/频率/TTL，保既有Steward模板域限制，不扩冻结采集后台。

## 6. Memory、审批与产物完整化

Memory领域真实ownerKind为local_user/account_user/department/organization，见 `packages/core/src/memory/contract.ts:20`；联合合同简写scope标签local/account/department/org若进入wire schema，则仅在profile边界映射 local→local_user、account→account_user、department→department、org→organization。namespaceId保持原权威opaque标识（本仓owner key还含vault/serviceInstance/tenant/user/dept），不重写ID或引入第二套wire枚举；最终线值只消费冻结schema。workspace/profile/agent/topic是情境，session是lineage，Project仍reserved。本机Memory不自动上云，既有remote-minimal仍不注入/采集。新integration run在独立明确grant下通过唯一Memory服务和composePacketInjection启用受控使用，不能删除全局remote-minimal保护。

四向闭环：Anyvia授权packet进入run；OctoDesk Memory获准查询/展示/使用；执行结果向原权威提proposal；两端人工审阅/纠错/拒绝/suppression/forget及传播回执。逐record/revision/source ACL+purpose+receiver+egress+预算过滤，查询前过滤避免标题/命中数泄漏。外部资料保untrusted，不能篡改manual provenance或直接写active。显式用户编辑走原权威CAS和审计，不模拟模型提案接受。

使用回执分别记received、prepared、actual_injected/provider_sent、receiver_reported、failed/unknown，只有实际engine发送点能证实注入；不证明模型采信。forget/revoke使桥缓存、packet、FTS/派生Memory、未发任务失效，旧conversation/compact/summary/retry/provider continuation重验；无法去除就重建干净上下文或拒绝续跑。删除原文件/邮件/独立产物不是Memory forget的隐含许可。离线恢复/旧备份须核最新删除代次，不能复活。

审批复用Action Ledger exact payload/digest和原binding；新增远端actor/grant，不伪装local-user。完整可审阅preview、revision、expiry、并发一次消费、对象/范围变更失效、批准/拒绝/过期/撤权/完成flowback都回两端。现物化仅email_send/calendar_create/file_move/file_copy，headless delete不物化、bash/browser/MCP不进Steward面；能力表照真实边界，不凭effectKind枚举虚报handler，必要回桌面操作在Anyvia有明确待人状态和恢复。UNKNOWN不以进程Map假装provider独立确认，补持久action证据和人工处置。

产物返回opaque ref、hash/size/MIME、immutable版本和授权download；分块续传重新核权限，阻路径穿越/任意URL/越范围读取，不能给远端本地绝对路径当URL。生成、验证、投递分别记录；真实费用缺失显示unknown，别将token估计当结账。

## 7. A2A/MCP/原生兼容

A2A真实标准HTTP/JSON-RPC入口由Anyvia现有Gateway负责，OctoDesk交付Task/Message/Artifact/context与native IDs稳定映射、标准状态和扩展detail、取消/审批/终态原生证明。socket只是内部传输，不叫A2A标准binding；不新增OctoDesk公网listener，不复活现federation A2A出站stub。A2A终态不复活；paused保非终态+扩展；基础SendMessage无强幂等保证，本集成业务operation与receipt补强。SSE重连不能代内部cursor replay。

OctoDesk MCP已支持2026-07-28；保现versionPolicy/显式pin/legacy兼容，按真实缺口补Memory工具与现代Tasks。Tasks限已协商调用，稳定handle对应同一domain operation；2026-07-28扩展的tasks/get/update/cancel与MRTR真实接线，该现代版本没有tasks/list/result；旧2025实验接口如需兼容应独立版本适配，不混用或一概禁止。cancel空ACK不代native停止；断流用新RPC ID但保持业务operation，不能重复副作用。若本仓为MCP客户端，receipt同样绑定实际run/issuer/audience，未知不可自动重发写工具。

A2A/MCP Task不是长期Loop root；轮次/操作与root各自保持生命周期。终态A2A Task用GetTask恢复事实，不能靠SubscribeToTask重放历史。MCP Task TTL到期或被清理只影响标准handle可查询性，不删除业务幂等收据/unknown对账及不可重放边界。

ACP稳定v1及现有vendor native面保持；ACP v2 Draft不作稳定前置。所涉外部Agent当前schema/cancel/permissions/Memory入口按真实capability回归；不对不相关所有供应商重做全栈。协议/SDK/executable版本分别manifest，不能全仓update或强吃全局alpha。

## 8. Native UI、迁移和交付

设置增加Anyvia连接指纹/授权范围/健康/重连/撤销/diagnostic；任务/Chat/Steward复用现导航显示原actor、Anyvia来源、同会话、多attempt、真实progress和待人动作。Schedules有编辑/同名Agent区分/加载重试/grant过期重选/authority与missed处置。Loop有start/pause/resume/stepOnce/stop、预算/目标修订、安全点、完成证据和unknown对账。Memory显示来源/共享/实际注入/提案/冲突/forget传播。审批在本机处理后远端旧卡及时关闭；可访问性/i18n/弱端跳转保持既有设计标准。

迁移前核当前编号，不能覆盖旧v123等已占用号；新表名/索引以当前核心DB规范为准。连接/inbox/outbox/native mappings/loop root-iteration-checkpoint/schedule occurrence-authority/Memory federation references都必须有schema版本、迁移重入/中断、旧数据兼容和降级拒写。状态/权限/删除代次不安全回滚。导出诊断去敏，秘密不进log/prompt/普通artifact。

按runtime-support和native ABI矩阵构建安装候选，Windows named pipe及Mac/Linux Unix socket分别验；没有桌面就offline，不安装未授权服务或登录项。提供真实启动/配对/停止/卸载/恢复手册和可执行诊断。主仓历史dirty不当基线全绿；交付scope、diff及候选指纹明确。提交/推送/发布依当前用户授权，不继承旧Prompt。

## 9. 执行顺序、证据与不许早停

1. 固定本仓真实候选/dirty清单、领域合同、测试入口；建立O01–O10和J/P映射台账。
2. 取得Anyvia协议包与manifest；其缺失时独立推进原生Loop/Scheduler/Memory/审批/迁移及测试，但不制造第二份wire SoT。
3. 按依赖完成身份→durable服务→所有领域→UI/协议映射/迁移，步骤完成不结束任务。
4. provider conformance及故障注入完成，产本仓可安装候选、manifest、runner/指南，通知对端精确版本；reference peer只用于开发。
5. 交换真实两仓候选，Anyvia联合runner运行，本仓提供native证据/修复本仓缺陷；对端缺陷给复现及可粘贴回补prompt，绝不偷偷跨仓改。
6. 修复后固定同一对候选，跑全部适用J01–J22、P01–P08。正式产品完成只能来自联合真实证据。

本仓重点负责J02–J18原生链、J01/J19/J21安装平台、J20长稳、J22本仓门禁以及P01–P03/P05/P07/P08适用映射。P04/P06以Anyvia主责的标准/原生兼容结果供联合证据，本仓配合所涉行为；不因第三方消费账号历史blocked阻碍无关OctoDesk主链，不假报已验证。

测试必须包含：双端并发/重复命令、DB失败、accept前后崩溃、stream断连、cursor过期、lease竞争、撤权中的在途、scope symlink变更、Agent disabled、未知副作用、长Loop短ticket、schedule编辑事件重放、Memory忘记后旧session续问、审批digest换版、产物越权和legacy兼容。真实E2E至少真实可用Agent+真实UI+真实产物；模拟provider不能冒充实测。

J20需实际72小时、合同负载与p95阈值；先做可运行soak harness、隔离数据、预算/上限/异常停机与恢复脚本。没有持续运行/真实账号/费用/目标设备授权时先完成全部可独立工作，报告具体外部条件并保持BLOCKED或IMPLEMENTED_PENDING_JOINT_ACCEPTANCE；不自主发信/发布或无界调用来凑证据，不fake clock替代真实长稳。用户给出条件后继续本会话闭环。

最终交付本仓build manifest（commit+dirty manifest/平台/制品hash/协议与fixtures digest/SDK及执行程序pin）、conformance结果、J/P证据索引、迁移/恢复手册、peer依赖与剩余项。不得只给“下一阶段建议”。所有必需功能及联合门禁关闭才可报告INTEGRATION_ACCEPTED。
