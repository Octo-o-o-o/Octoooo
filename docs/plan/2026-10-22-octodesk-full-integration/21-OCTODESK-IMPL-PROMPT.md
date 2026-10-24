# 可直接粘贴到 OctoDesk 新会话的完整实施 Prompt

请在当前 **OctoDesk** 项目实际实施完整 Anyvia 接入，不只做研究、设计、接口骨架或第一阶段。目标是完成本仓全部原生能力并跟进到真实两仓联调；如果对端暂未就绪，继续完成本仓所有独立工作，准确标注等待联合验收，收到对端后继续，不宣称已完整完成。

## 权威资料与工作边界

先读当前工作区AGENTS及平台/领域说明，再完整读本仓相对目录 `docs/plan/2026-10-22-octodesk-full-integration/` 下：

- `00-INTEGRATION-CONTRACT.md`：共同行为、可靠性、安全、J01–J22与最终完成定义；
- `01-PROTOCOL-RESEARCH.md`：A2A1.0/MCP2026/ACPv1/Hostv2及P01–P08；
- `20-OCTODESK-PLAN.md`：本仓O01–O10全部工作和具体源码入口；
- `research-octodesk.md`、两份`review-by-*-agent.md`、`research-standard-fit.md`：证据与已识别问题，不能覆盖前两份共同权威。

若目录未随本Prompt复制，可只读查找用户提供的同名bundle（本机原编制路径为 `C:\WorkSpace\Octoooo\docs\plan\2026-10-22-octodesk-full-integration`），把计划资料复制到本仓同相对目录；不得改Anyvia仓库。跨平台路径按当前真实环境解析，不能硬用Windows路径。关键合同确实缺失时明确索取，仍完成不依赖其wire选择的独立工作。

只修改OctoDesk，可读Anyvia明确候选/接口产物，但不得跨仓改、共享依赖、操作其活动数据库或代替另一会话提交。保留已有dirty和暂存层，先固定相关文件/提交/变更指纹；不能reset/clean覆盖工作。根据当前实际状态选择安全分支/工作副本，不能仅从旧HEAD开副本丢掉必要现存修改。遵守当前runtime和native ABI要求，不照历史Node/迁移号施工。

本Prompt授权实现、测试、构建和本仓文档；真实模型/账号/外发/跨机器/费用/部署须核会话已有授权，不继承档案授权。遇真实外部条件不足，先准备可直接执行的验证入口并继续其余工程，再准确报告阻塞；不能用mock填PASS。无需公开发布即可完成授权设备私人接入。

## 共同架构不可变项

Anyvia拥有跨设备入口、身份与placement；经原Personal intent→Execution saga→Agent Host出站→OctoDesk本机socket唯一执行链。OctoDesk拥有原生会话/run/plan/Loop、审批与本仓Memory。任何标准入口或UI都落同一命令服务/账本，不再启动第二执行者。

共享机器schema由Anyvia `protocol/` 维护，采用 `anyvia.integration/1`、`anyvia.host/2`并保host/1兼容；A2A1.0标准facade在Anyvia既有Gateway，本仓提供标准对象↔领域映射和原生证明，不另开公网listener、不复活泛化federation A2A出站stub。MCP2026底座已在本仓，不重复重写；补Memory/Tasks/兼容差额。ACP v2仍Draft，不强制升级稳定native能力。

先获取Anyvia产出的schema包/生成快照、golden fixtures、manifest，核 `contractVersion/schemaDigest/fixturesDigest/packageVersion/tarball hash/source candidate`；锁定独立包或受控生成快照，禁止运行时依赖相邻Anyvia源码或手写第二套权威schema。缺包时先做独立领域工作和测试，临时peer不算正式接通。schema变更先形成版本化修改提案/向量交给Anyvia，再消费其新固定artifact；不通过宽松解析掩盖差异。记录精确peer候选，hash未生成前写待取得，不编造。

合同产物交换目录统一为各仓本地 `artifacts/anyvia-octodesk-integration/contract/<version>/`；manifest还要包含extension URI/specRevision、standard/SDK/native schema与binary pin以及N/N-1向量。本仓交付provider-build-manifest、conformance-results和启动/授权/停止指南。目录约定不代表产物已经生成；从对端明确候选取得后核摘要，不读取其活动数据库。

## 全部必须实现的内容

1. **真实集成身份和配对**。扩 `cliControlPlane` 当前human-cli-only握手，新增认证后派生的integration profile及独立scoped credential；绑定host/device/principal/tenant/installation/workspace/namespace/receiver/epochs。业务scope逐操作复验，不能自报actor、复制原本机token给Gateway或伪装local-user。完成设置向导、scope选择、健康、轮换/撤销、账号切换与Windows/Mac/Linux受支持存储/权限验证。

2. **Durable inbox/outbox和native映射**。operationId在首次提交前稳定，principal+operation+payloadDigest幂等，异payload冲突；原进程LRU不足，必须跨重启/并发claim、lease/fencing、失败/取消/unknown可查询。同库state+outbox原子；跨库/模型/文件邮件用saga和真实effect receipt，绝不绕治理直接写库。accept不等run成功；断链不自动cancel，不确定副作用先reconcile，不重新创建run。持久event cursor/snapshot watermark/tombstone/revision/retention/GC不可重放边界完整实现。

3. **原生目录/任务/会话/计划全链**。替换空agent.list，scope过滤真实workspaces/agents/skills/capabilities；既有本机任务也可发现。create/get/list/history/append/queued continuation/实际支持steer/cancel/queryOperation及plan create/revise/step依赖/人工输入/run/pause/resume/cancel全部接真实服务、存储、UI。稳定conversationId/runId/executionId，原会话消失不默换。native_resume/plan_resume/checkpoint_continuation/queued_append/steer分别描述，准确终态和进度，不泄CoT。

4. **有界目标Loop全功能**。复用AgentLoop、EngineToolLoop、Steward，新增持久目标controller而非另造工具内核/复活Goal stub。实现create/get/list/start/pause/resume/cancel/stepOnce/reviseGoal/budgets/iterations/checkpoints；有目标与验证条件、每轮真实run/产物/Memory packet、无进展与错误护栏、预算/lease/offlinePolicy。短command ticket/单task两小时上限/长期root lease独立，默认离线不新开轮次，每轮/副作用前重验。pause_requested→安全点→paused，不能abort就声称可恢复；未确认停止保stop_unconfirmed/reconciling。checkpoint只结构化引用/回执，不存cookie/秘密/进程现场；resume重验权限、路径、模型/接收方、审批、Memory lineage/删除代次。人工暂停不自动唤醒，unknown不盲重放。硬预算不能强制就拒绝硬保证，不假报。

5. **Scheduler/B3及双authority闭环**。创建/修改scope时校验并一次消费10分钟TTL/sender绑定的原生picker grant，生成持久schedule scope授权引用；每fire重验该持久授权、Agent enabled/创建者/canonical路径/输出，不重复消费picker nonce。全字段持久与UI编辑贯通；拒新skipConfirmation=true并按合同处理旧行。当前ledger create失败后仍继续要修成未落账零执行，occurrence/run/水位事务化，内存overlap升级持久去重。完成once/cron/IANA/DST/misfire/有界catchup/overlap/runNow/历史/启停删除；extend会话消失失败暂停。Anyvia authority不注册本地cron；OctoDesk authority才本地触发。authority迁移按协调者prepare→旧端drain/fence/unknown核对→epoch CAS→新端激活，失联不接管。事件stable ruleId+source+eventId去重，revision不使旧事件重跑；历史replay另授权，限因果/频率/TTL，保冻结后台和现模板边界。

6. **审批、澄清、人工步骤**。原生request/revision/exact digest/expiry/完整preview/options映射；同机与Anyvia答复竞争仅一次消费，变更/过期/撤权拒绝，真实结果/flowback两端收敛。审批与澄清分开，文本不授权；不把传输认证当工具批准。保现物化handler限制，不能仅effectKind枚举冒充支持；需要桌面处理的动作明确待人且可恢复，不静默丢弃。UNKNOWN补持久action证据/人工处置，不拿进程Map当跨重启provider核实。

7. **Memory双向联邦全生命周期**。保原权威opaque namespaceId及真实ownerKind=local_user/account_user/department/organization，workspace/profile/agent/topic是context、session是lineage，Project仍reserved。原remote-minimal保护不改；新integration在明确授权下复用唯一Memory服务/composePacketInjection。完成scope内query/list/get、Anyvia→OctoDesk packet、OctoDesk→Anyvia授权使用、真实engine注入/发送receipt、proposal→review/apply、手工correct CAS、拒绝suppression、来源/冲突、forget/revocation/changefeed状态。来源ACL/purpose/receiver/egress/expiry/预算全部校验，无权零标题/命中数。AI不能写active/假manual。forget清桥控副本并阻未来注入，旧session/compact/retry/provider continuation必须重建或拒绝；不自动删原文件/邮件/独立产物，旧备份不能复活。

8. **产物、费用、标准协议映射**。artifact opaque ref+hash/size/MIME/immutable revision/授权分块恢复，防路径越权；产物生成、验证、送达分别记录。真实usage/cost unknown不伪造。A2A1.0 Task/Message/Artifact/context IDs与native映射，标准终态不回转；pause/reconciling用规范允许的非终态+扩展，强幂等/事件replay仍本项目保证。现代MCP Tasks get/update/cancel/MRTR接真实domain handle，无协商不返回task；cancel ACK不等停止，断流新RPC ID保原operation；保legacy按实际版本兼容。所有入口重试不能三次执行。

9. **Native UI、安装迁移、恢复**。在既有Settings/Chat TaskPanel/WorkSteward/Schedules/Memory界面贯穿来源、actor、Loop控制、审批、版本/使用回执、forget传播和产物；不另造平行Task UI、不只API。严格IPC/preload/platform schema和可信sender，遵守设计/i18n/a11y。迁移核当前编号，不覆盖已有迁移；测试中断/重入/旧数据/降级拒写。drain/revoke/卸载阻未来工作、持久stop意图并保unknown对账；最小旧operation查证权限不能继续正常控制。桌面未运行即offline，不默装服务/登录项。

标准Task与长期Loop root严格分离：A2A终态Task用GetTask查询，Subscribe不保证历史replay；MCP Task TTL/删除不删除业务幂等收据或unknown对账。RPC request ID变化与业务operationId不混用，协议handle失效不能变成重复执行许可。

目录picker的10分钟一次消费grant用于创建/更改schedule scope的授权握手；消费后持久化形成的scope引用/canonical身份/主体/授权版本。每fire重验持久授权仍有效，不重新消费旧nonce，不因picker TTL到期让合法周期任务下次必失败；新scope仍须新授权。

Memory两层名称不要混淆：本仓真实ownerKind在 `packages/core/src/memory/contract.ts` 为local_user/account_user/department/organization；联合scope简写local/account/department/org在profile边界对应映射，namespaceId仍原权威opaque ID，不重建身份或自造第二套wire值。最终线值以Anyvia冻结schema包为准。MCP无tasks/list/result只指2026-07-28现代Tasks；需要旧2025实验兼容时独立版本处理，不把两版方法混在同一能力声明。

## 执行、联调、验收和报告

建立O01–O10完成表和J01–J22/P01–P08证据映射，分步骤实施但不在阶段末提前交差。选择当前实际package scripts跑必要typecheck/lint/test/core/electron/server及UI设计门禁，新增有意义的集成/故障测试；不要改期待值或阈值吞掉unknown/unsupported。作者检查不叫独立产品GREEN。

provider conformance可用reference peer帮助开发，但最终必须真实Anyvia候选→真实Host→真实OctoDesk执行器→真实UI/产物/原生回执。提供本仓可安装build、协议/fixture/制品hash、commit+dirty manifest、支持平台/SDK/executable pins、启动配对/停止恢复指南。对端未完成时继续全部本仓可独立事项并给精确接口缺口/复现/回补prompt；不跨仓改，收到对端候选后继续真实联合runner并修本仓缺陷。

关键验收至少包括：创建与原会话续问；两端取消/并发控制；多轮Loop暂停/恢复/stepOnce/预算与unknown；两种authority schedule实际触发和DST/补跑/编辑/迁移；双向Memory真实注入、提案/纠错/forget后旧会话；exact审批竞态；artifact授权；crash at accept/native dispatch/commit/ack、断线/乱序/cursor过期；撤权在途与旧备份；A2A独立client真实标准binding、终态GetTask恢复；MCP2026断流/Tasks空cancel ACK/legacy；host1/2共存及版本拒绝。

按合同提供Windows/Mac/Linux受支持目标的真实候选证据和J20实际72小时长稳、既定负载/延迟。先准备自动化soak、隔离资料、预算/停止阈值及故障恢复；缺设备/费用授权/时长运行条件如实BLOCKED并继续不依赖工程，不能用时钟快进或模拟任务算长稳。Anyvia主责P04/P06外部provider验收按实际关联协作，不把不相关消费产品账号历史阻塞虚增为本仓前提。

最终交付文件应含变更与行为、候选/协议/平台指纹、全部测试真实结果、J/P证据索引、迁移/运维/恢复、peer候选及未闭项。只要有必需能力或联合门禁未完成，状态只能是具体BLOCKED或IMPLEMENTED_PENDING_JOINT_ACCEPTANCE，不能写“完整接入已完成”。收到所需peer/环境继续同一任务闭环；全部适用必需项真实通过后才报告INTEGRATION_ACCEPTED。不要以“建议下一阶段再做Loop/Memory/UI”结束。
