# 可复制到 Anyvia 项目的实施 Prompt

以下正文可以直接粘贴到新的 Anyvia 项目聊天。正文中的路径均相对于该仓库。

---

请在当前 **Anyvia 仓库** 实施完整的 Anyvia↔OctoDesk 接入，不要只做方案或第一阶段。完整设计位于 `docs/plan/2026-10-22-octodesk-full-integration/`，先完整阅读：

1. `00-INTEGRATION-CONTRACT.md`（共同领域/授权/验收权威）；
2. `01-PROTOCOL-RESEARCH.md`（正式标准、迁移、现有 provider 回归权威）；
3. `10-ANYVIA-PLAN.md`（本仓 A01–A14 工作包）；
4. `research-anyvia.md`、`research-existing-protocols.md`、`review-by-anyvia-agent.md`（调查证据），并读 OctoDesk 方案/交接制品了解 peer 合同。

换机或资料目录缺失时，先只读查找用户提供的同名方案包并复制到本仓上述相对目录；路径按当前机器解析，不硬编码编制机位置。共同合同或版本制品确实缺失时明确索取缺项，仍推进不依赖 wire 选择的独立工程，不凭旧记忆另造合同。

这些文件是设计，不代表产品已经实现或测试通过。先读当前所有适用 AGENTS/架构规则，重新核实工作区与源码；研究日期的版本和行号不能代替实际情况。保留全部已有未提交修改和暂存层，不 reset/clean、不覆盖已有候选，不为方便重装依赖或全仓升级。记录 HEAD、相关 dirty 文件哈希、依赖和可执行文件 manifest、现有失败。用户已授权本次完整接入必需的代码、数据迁移、测试、安装制品、界面和有证据的旧协议升级；只修改 Anyvia 仓库，不修改 OctoDesk 源码，不共享 node_modules/live DB/原生构建输出。协议/SDK/native binary 分别锁版，禁止按本方案研究时的旧数字机械安装、无差别 update 或自动采用全局 alpha。

**完成要求**：执行 A01–A14 全部必要工程并持续跟进真实联合验收。分阶段只是顺序，不是停工点；不要以 SDK、reference-peer、mock、后台 API 或一个按钮作为完整接入。以 `00` 的 J01–J22、`01` 的 P01–P08 为逐项交付账本，保留 PASS/FAIL/BLOCKED/NOT_RUN 和证据。不要临时删验收分母、把必需能力改 optional/unsupported 或降低性能阈值来通过。

**先交付合同包并让两仓可以并行**：在 `protocol/` 维护 `@anyvia/contracts` 的 integration runtime schemas、全部命令/回执/事件/快照/能力和黄金向量。采用并行 `anyvia.host/2` 与原 host/1，保留旧严格 decoder，未知 major 拒绝。扩展 Connector 能力模型，区分 source 观察与执行，区分 native_resume/plan_resume/safe_checkpoint_continuation/queued_append/steer 和硬预算/上下文/审批保证。发布独立 artifact 到 `artifacts/anyvia-octodesk-integration/contract/<version>/`，含 tarball/schema、N/N-1 向量与验证器、reference-peer、manifest（contractVersion/schemaDigest/fixturesDigest/packageVersion/tarballSha256/sourceCommit+dirtyManifest/specRevision/扩展 URI/支持的 A2A、MCP、Host版本）。不要预造摘要或运行时 import 相邻仓源码。合同变更同步包、向量和 peer 兼容结果。

**统一执行路径**：UI、A2A、MCP 均落同一应用命令服务→原 Personal 授权→durable saga→Execution 唯一 effect→Agent Host→OctoDesk 新本机 integration profile。不得新建独立执行权威、绕原批准/dispatch、直接读写 OctoDesk DB 或复制其模型密钥。现有 human-cli token 不离开 Host，也不是新集成强认证。实现受控 pairing、实例指纹/host/actor/device/namespace/workspace canonical identity 绑定、scoped credential、能力探测、rotation/revoke/drain；真实 native IDs 贯穿两端。

**标准外观必须真实可用**：在 Gateway 实现 A2A 1.0 标准 HTTP/JSON-RPC binding，按授权生成 Agent Card；Task/Message/Artifact/订阅/取消、五类扩展 URI 与实际 schema一致。Host WebSocket 和 socket只是内部传输。Task/context/run/operation/loop ID 分别保存；终态 A2A Task 不反转，继续创建新 Task+continuationOf，安全暂停保持非终态和扩展真实状态。必需扩展未协商则拒绝高级操作，不能去约束降级执行。独立官方兼容客户端必须走真实 binding 到真实 OctoDesk；不接受仅自家 RPC 互测。

终态用 GetTask 查询，Subscribe不替代历史事件账本；JSON-RPC request ID可随重连改变，业务operationId必须保持。MCP Task TTL或删除不能删除业务幂等收据、unknown对账和不可重放边界；标准Task与长期loop root独立保留生命周期。

**个人安装与 Recovery Authority 要做成产品**：普通 Gateway 自动组合 SQLite execution、私有配置/证书/目录和生命周期；提供同源 BFF、Owner→execution actor/device 显式链接、强认证注册与统一导航，无需 PG、手写 JSON 或让用户理解底层令牌。Owner 登录不能自动变为 execution 强认证。跨机器继续遵守 non-loopback 检查，并实现当前缺失的可安装生产 Recovery Authority 服务：现有 remote anchor read/append 合同、mTLS、fresh nonce、签名及单调 head/CAS、持久存储、健康/配对/轮换/恢复向导，部署于用户选择的独立故障域，密钥/水位不随业务备份回退。不能改名 local_test_authority 或用 loopback proxy 绕检查。无最新恢复/撤权/删除水位时 fail closed。

**可靠性与迁移**：首次提交前持久 operationId/canonical payloadDigest/target/scope；同 ID 同输入返回原回执，异输入冲突。跨 Personal/Execution 两库用持久 saga/outbox/唯一映射，final admission仍核原 Personal 许可；不创造可独立授予的 permission DB。同库变更与 outbox 原子，跨服务按 intent→幂等调用→查询证据→confirmed event。接受不等于执行成功，unknown只能核对不能换 operation重跑。Host durable journal、Gateway持久后ACK、stream epoch/sequence/revision去重、完整 snapshot+watermark、删除/tombstone 优先、GC不可恢复历史副作用执行资格。迁移须版本化、中断恢复、旧版兼容/drain和不能静默回退的数据说明。

**Schedules 全做**：新增用户级时间/可信事件调度领域，不把现有资源 placement叫 cron。once/cron5/IANA时区、DST、misfire(skip/latest/bounded_all)、overlap(forbid/有界queue)、TTL/预算/目标/Memory/审批、CRUD/启停/runNow/history/missed/catch-up 都有 UI。每条唯一 authority；OctoDesk本地 schedule经原端修改，导入仅引用。跨端 transfer registry 用持久 transferId/epoch、原端drain/fence+watermark、unknown对账、CAS与新端激活，失联不双开。occurrence身份不含可重放revision；事件去重source+stable ruleId+eventId，编辑watermark，显式replayIntentId重新授权，去抖/TTL/速率/因果上限。禁用agent、scope撤销、离线等每次准入重验，不偷换账号/设备/provider。

**任务、计划和目标 loop 全控制**：接通合同列出的task/session/plan/loop操作与同一原生对象，持续状态、安全步骤摘要、产物和历史。OctoDesk实现唯一durable loop controller，Anyvia只做命令、许可和投影；不要再造工具执行内核。独立长期root/lease不能靠延长现有两小时task或短票据实现；控制用短命令，lease有范围/期限/预算/offlinePolicy、每轮/副作用重验，默认断开不新起轮次。暂停等待真实安全点，取消ACK不是停止，不可中断副作用保留pausing/reconciling；恢复重验原revision、环境/授权/Memory/审批/预算，未知不重放。手动暂停不自动唤醒；stepOnce只一轮；模型自称完成不当条件验证。

**审批/产物/费用**：保留原生request ID、payload digest、revision、expiry及handler能力，双端争抢由原生唯一确认；本次宣称支持的工具必须接真实handler，本机限定请求安全跳转，不能冒充local-user。产物manifest/hash/授权/分块恢复/路径与符号链接边界、原人工改动与patch策略齐全。真实费用、估计、待核分开，无硬保证证据就拒绝硬预算请求。

**Memory 双向全生命周期**：实现Anyvia→OctoDesk实际engine注入；OctoDesk→Anyvia scoped查询/展示/任务使用；结果proposal→原权威审核；两端纠错/遗忘/传播状态。保留原ownerSystem/namespace；OctoDesk真实ownerKind为local_user/account_user/department/organization，namespaceId保原权威opaque identity；local/account/department/org仅为联合scope标签映射，workspace/profile/agent/topic是context、session是lineage，不发明Project ACL。query/read/传机器/发模型/capture/review/forget分权，无权不能泄漏标题/计数。packet固定record revision/digest/recipient/purpose/location/expiry/deletionEpoch；prepared不是used，used需实际engine注入证据且不承诺模型因果采纳。候选CAS/重复去重/拒绝suppression，不能私写远端真源。撤回覆盖packet/cache/index、Memory派生summary/compact/artifact、旧会话/重试/provider continuation，无法移除就重建受控上下文或拒绝；旧备份离线fail closed。已发第三方内容不能声称召回；Forget不自动删除原业务文件/邮件，也不能通过自动重读绕过。

**MCP 与旧provider必须回归**：Anyvia已支持MCP2026-07-28，不做虚构全迁移；保留原三工具/legacy安全行为，补本次scoped Memory工具、现代Tasks显式能力与durable handle、get/update/cancel、MRTR/等待人、逐请求version/metadata/server-discover。取消ACK不当原生停止，SSE断开不重做已接受任务，不使用Last-Event-ID假重放；legacy返回明确actionRequired/安全operation查询，未协商Task不返回Task结果。逐请求OAuth issuer/resource/audience/PKCE、实际CIMD/DCR兼容不变成领域授权。Codex实际schema/pin/全局alpha漂移、stable/experimental；Claude SDK/binary/stream/审批；ACP稳定v1各provider真实能力；Grok Build/OpenCode/OpenClaw原生语义全部回归，必要差异有依据才升级。Muse消费产品/Grok Bot/ChatGPT入站profile保持身份隔离与诚实能力；installed不等于反向任务可控，缺真实账号不冒PASS且不以另一产品代测。Muse Code独立槽位，不成为本次新provider前置；不强推ACP2Draft、AG-UI重写或OctoDesk federation stub。

**UI与维护不遗漏**：沿现有导航完成连接/能力健康、task/session/plan/loop详情与控制、Schedules、审批、Memory来源/使用/候选/遗忘、artifact、诊断/恢复；完整Web/桌面/手机均可走主旅程。弱端敏感操作交强端并回原对象。没有真实分母不显示百分比，陈旧/unknown/stop_unconfirmed明确。观察客户端退出不杀独立授权工作；撤权按依赖阻新操作/轮次并持久stop意图，不能误杀仅观察的本地工作；drain不等于cancel；卸载处理托管对象/unknown并保必要journal，不能删除UI就掩盖孤儿。撤权后仅保原operation最小收据/清理通道。

**真实验收与可持续交付**：完成共同合同全部J01–J22及P01–P08适用必要门禁，并保存双仓commit+dirty、合同/构建摘要、native IDs、平台/数据库/网络/模型、操作步骤与证据。包含崩溃/DBunknown/重复副作用、cursor/snapshot、schedule双authority、真实多轮loop、审批竞态、Memory实际注入和遗忘旧context、各受支持端与平台。已有full SLO FAIL必须保留、定位对本次影响，不能通过改阈值/缩分母消失。最低负载为3完整客户端、2OctoDesk节点、每工作区20启用schedules、8排队/运行任务，实际并行遵循容量；LAN投影p95≤2s、入账≤1s、可达重连≤10s，记录样本/硬件/最坏值，不降低更严格旧SLO。

编写可恢复且有停止开关的72小时真实混合soak runner，假时钟不能代替长稳。开始条件：两仓真实制品健康、隔离workspace、无敏感/无真实收件人的确定性负载、可用设备与明确观察窗口、费用/资源/失败阈值验证；真实模型只用用户明确可用账号/路线和有限预算。禁止为凑时长无界调用模型、发真实消息/购物或擅自装后台守护。条件缺失时完成runner/其它所有工程，明确记BLOCKED条件及可直接执行入口，不编造时间证据。

与OctoDesk任务交换本合同包和其provider-build-manifest/conformance-results/启动授权停止指南。可并行开发；只有reference-peer时继续全部独立工作，不能以mock验收整体，也不能因等待peer停止其余实现。拿到真制品后跑联合runner；对方缺陷交精确复现，不跨仓改代码，保留跟进直到双方各自缺陷闭合。若必须串行，先交Anyvia合同与consumer，OctoDesk完成后回到本聊天继续真实验收；不能把一次交接当永久收工。

全部必需项关闭才报告 `INTEGRATION_ACCEPTED`。本仓工程已完成但peer/真实设备/明确外部授权/观察窗口不足，报告 `IMPLEMENTED_PENDING_JOINT_ACCEPTANCE` 和具体BLOCKED，明确整体尚未完成，并把可做工作全部完成；第三方历史未验消费账号独立报告，不能悄悄变成OctoDesk主链前置。最终交付可安装制品、版本/能力manifest、迁移恢复/回滚手册、联调指南、证据矩阵和交叉review闭合。公开发布/生产部署/正式签名按具体授权执行，无需公开发布即可完成获准私人设备接入。

现在开始执行，不要再次只复述计划，不要在第一项成功后结束。
