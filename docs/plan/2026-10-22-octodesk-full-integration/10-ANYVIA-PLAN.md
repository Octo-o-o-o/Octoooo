# Anyvia 分仓实施方案

日期：2026-10-22。本文件是待实施方案，不是已完成报告。共同权威为 `00-INTEGRATION-CONTRACT.md` 与 `01-PROTOCOL-RESEARCH.md`；本方案将其分解为 Anyvia 可执行工作包，不能以本文件的摘要缩小共同验收范围。现状证据见 `research-anyvia.md`、`research-existing-protocols.md`，交叉审查见 `review-by-anyvia-agent.md`。

## 1. 实施边界与架构决策

只修改 Anyvia 仓库及其自有交付制品。可以只读 OctoDesk 源码、消费其独立构建制品并联调；不得在 Anyvia 实施任务中修 OctoDesk 源码、共享 node_modules、绕过其 broker/Memory/审批服务写数据库。Anyvia 负责合同、客户端、Host adapter、个人组合运行、调度、投影和联合验收；OctoDesk 负责原生控制、durable loop、原生 schedule/Memory 和执行证据。

主链为：现有产品 UI、标准 A2A façade、MCP 工具 → 同一应用命令服务 → 原 Personal 授权及持久 saga → Execution 唯一 effect → Host v2 出站通道 → OctoDesk 本机集成入口。既有 host/1 继续运行。统一 UI 不等于合并两边的权威或复制第三套任务状态。

个人安装自动建立 SQLite execution、私有配置/证书和组合生命周期，普通 Gateway 提供同源 BFF、身份链接及统一导航。Owner 登录不能自动获得 execution 强认证；首次设备/actor 绑定和敏感操作使用现有 Passkey/强认证。跨机器模式必须具备真实 Recovery Authority，部署在用户选择的独立故障域；不能用 loopback 反向代理、关检查或改名 local_test_authority 绕过。

目标 loop 是 OctoDesk 持久 controller 的原生对象。Anyvia 负责创建/控制、授予有界 lease、状态和预算投影；不在 Gateway 再实现一套迭代控制器。Schedule 每条唯一 authority，任何跨端操作都交给权威端。Memory 保持原 namespace 所有权，按需授权 packet 和 proposal，不做全库镜像。

## 2. 工作包

下述新增目录/模块名是建议落点，实施时服从本仓架构规则；已存在的领域入口应复用。不能为满足路径名复制领域内核。

### A01 基线、覆盖与版本清单

- **落点**：`protocol/`、`packages/connector-api/`、`apps/gateway/`、`apps/agent-host/`、相关 Surface 和本目录；补 `artifacts/anyvia-octodesk-integration/` 的制品生成脚本。
- **动作**：重新读取根/子目录规则、HEAD、status、相关 dirty 文件哈希、测试脚本与既有 FAIL；区分本次修改与已有工作，保护暂存层。记录当前实现范围、原生能力/保证等级、规范/SDK/schema/可执行文件独立版本。
- **交付**：可重建 baseline-manifest、能力矩阵、J01–J22/P01–P08 责任表和现有 FAIL 清单。版本数字以实施时实际 manifest 为准，不按研究中的历史数字执行升级。
- **门禁**：检测所有宣称支持的模式/平台/Surface 是否有后续验收项；禁止把暂未实现项悄悄改 optional。此项先于迁移和依赖修改。

### A02 共享 schema、Connector 合同与 Host v2

- **落点**：`protocol/src/host.ts` 及新增 integration schema/fixtures；`packages/connector-api/src/index.ts`、`execution.ts`、`sources.ts`；Host/Gateway transport decoder。
- **数据**：类型化命令/回执/事件/快照、身份与 epoch、operationId/digest/revision、原生 IDs、能力/保证、状态、所有操作家族；A2A 扩展 URI 与机器规范。来源观察权和执行权仍分开。
- **兼容**：并行实现 `anyvia.host/2`，保留 host/1 严格 decoder；握手协商合同和能力，未知 major 拒绝。Connector 能力细分 native_resume、plan_resume、safe_checkpoint_continuation、queued_append、steer，以及 budget/context/approval 保证；不以单个 resume=true 掩盖差异。
- **交付**：`artifacts/anyvia-octodesk-integration/contract/<version>/` 包含独立 tarball/schema、黄金向量、N/N-1 验证器、reference-peer、manifest。manifest 至少记录 contractVersion、schemaDigest、fixturesDigest、packageVersion、tarballSha256、sourceCommit+dirtyManifest、specRevision、extension URIs、支持的 A2A/MCP/Host 版本；不预造 digest。
- **门禁/依赖**：畸形输入、错主体/版本/摘要、未知操作、N/N-1、host1/2 混合及包独立安装。首先冻结最小可执行合同包交给 OctoDesk，之后变更同时更新向量和两边兼容矩阵。

### A03 标准 A2A 1.0 façade

- **落点**：`apps/gateway/src/adapters/` 下新标准 transport 与现有 HTTP 路由登记；命令逻辑置于应用服务，不能藏在 transport 中。
- **动作**：实际 HTTP/JSON-RPC binding、按授权生成 Agent Card、Task/Message/Artifact、状态/订阅/取消与扩展协商。注册 durable-control、execution-control、schedules、memory-provenance、event-recovery 的稳定 URI，文档与 schema 一致。
- **数据/安全**：Task/context/run/operation/loop 分别映射；终态 Task 不反转，继续创建新 Task 并携 continuationOf；paused 保持真实非终态及扩展字段。认证后从服务器派生 actor/scope，不能相信客户端字段。需要扩展的高级操作不降级执行。
- **门禁**：独立官方兼容客户端经过真实 binding 和真实 OctoDesk；与 UI/MCP 共用同一 operation/effect，拒版本/extension/权限不符。不把 Host WebSocket 或本机 socket 宣称标准 A2A transport。
- **生命周期边界**：终态通过 GetTask 查询；Subscribe 不是历史账本。JSON-RPC request ID 可以随重连改变，业务 operationId 不变。MCP Task TTL/删除只改变标准 handle 保留期，不删除业务幂等收据、unknown 对账或不可重放边界；长期 loop root 的寿命独立。

### A04 个人 SQLite 组合、BFF 与强认证

- **落点**：`apps/gateway/src/index.ts`、`gateway/execution-composition.ts`、个人 connections/dispatch/data-access/human 模块、安装启动脚本及现有 Web/desktop/mobile 设置入口。
- **动作**：安装向导建立 SQLite execution 私有目录、生成并保管 TLS/签名材料、组合启动/停止及健康检查。同源 BFF 连接普通 Owner UI 与 execution；明确已有 Owner→actor/device 的绑定、强认证注册/升级、退出与撤权行为。可以同进程不同 listener 或受管理子服务，但生命周期可诊断、崩溃可恢复，不能假设跨库事务。
- **数据/迁移**：版本化 installation/connection/actor binding，只存凭据引用，私钥不进入浏览器、日志或普通业务导出；旧安装默认无新增授权。迁移可中断恢复，旧配置仍能启动；敏感迁移不能静默降级。
- **门禁**：干净个人安装无需 PG 或手写 JSON；本机和跨机、证书主机名、错误绑定、Owner token 冒充强认证、锁定/切账号/撤权负例；完整 UI 能到达同一任务对象。

### A05 可部署 Recovery Authority

- **落点**：复用 `adapters/host-transport/remote-recovery.ts` 与 `recovery-config.ts` 的生产客户端合同；新增独立服务入口、存储/密钥适配、安装/配对/恢复与诊断脚本。
- **动作/数据**：实现经过 mTLS 的 read/append、签名 fresh nonce、单调 head/CAS 和持久化；按当前客户端实际 schema 校验。签名密钥、单调水位及服务恢复方案在业务备份之外，向导明确用户选择的独立故障域及可达性。支持授权设备上的私人部署，无需公开发布。
- **生命周期**：配对/轮换/撤销、health、备份恢复、崩溃提交未知、恢复锚不可达的清晰阻塞。删除/撤权水位不能回退；恢复旧业务备份时在线核验，失败则停止敏感读与执行。
- **门禁**：不能复用 local_test_authority 作为生产服务；错误证书、replay nonce、旧 head、并发 append、停电恢复、恢复旧业务库全部负测。没有独立部署条件时完成可安装制品与本地 conformance，并将真实跨机验收列具体 BLOCKED，不能宣称通过。

### A06 OctoDesk Host adapter 与受控连接

- **落点**：`apps/agent-host/src/main.ts`、`probe.ts`、connector 配置/工厂及新增 OctoDesk adapter；Gateway source/control connector 注册。
- **动作**：复用现有本机 socket 框架连接 OctoDesk 新 integration profile；原 human-cli token 不离开 Host、不当跨机身份。完成双端实例指纹核对、scoped pairing credential、workspace canonical identity、agent/skill/capability discovery、轮换/撤权。
- **数据**：持久 connection/instance/boot/epoch、grantRef、native task/session/run/plan/loop IDs；由授权上下文派生身份，不接受调用方自称 local-user。每个操作只调用冻结的类型化入口，禁止任意 RPC/URL 透传。
- **门禁/依赖**：真实 OctoDesk 新 profile 是前置；reference-peer 只做协议开发。测试错实例/作用域、目录身份变化、应用退出/重启、socket ACL、旧凭据、仅观察能力与执行能力区别；不直接读 OctoDesk DB/模型密钥。

### A07 唯一 dispatch、持久 saga 与恢复投影

- **落点**：个人 `personal-dispatch.ts`、execution application/transactions/storage、Host `journal.ts`/supervisor、source/control 关联和查询投影。
- **数据/迁移**：新增 durable saga/outbox/inbox、原 Personal intent→唯一 execution effect→原生 operation 映射；先持久 operationId+canonical digest，再提交。相同 ID 同输入返回原结果，异输入冲突；final admission 重核原 Personal permit，不复制一份可独立授予的 permission DB。
- **事件**：Host durable ACK、Gateway 持久后 ACK；stream epoch/sequence/entity revision、gap/snapshot watermark、全部分页完成后切换、删除 tombstone 优先、GC 保留不可重放边界。观察 source 与 command receipt 共用 native identity，不能各造 task。
- **门禁**：每个提交/持久/ACK 边界 crash 注入、超时/DB unknown、乱序/重复/过期 cursor；只能查询/对账 unknown，不能重建新 operation 重试。两库用 saga，不跨服务直接写原生治理表。

### A08 时间/事件 Schedule 与权威迁移

- **落点**：新增 Gateway schedule 领域模块与 SQLite/PG migration；现有 execution scheduler 仅接收 occurrences；Web/desktop/mobile schedule 视图。
- **数据**：once UTC/cron5、IANA timezone、DST/misfire/overlap 有界策略、目标 workspace/agent、Memory/预算/审批/通知、authority/epoch/revision；durable occurrences、trusted event rules、transfer registry。
- **动作**：CRUD/enable/disable/delete/runNow/history/missed/catch-up；OctoDesk 本地 schedule 作为原 authority 投影和代理操作，导入不复制定时器。迁移 prepare→原端 drain/fence+watermark→unknown 对账→registry CAS epoch→新端激活；失败按原 transferId 恢复。
- **去重**：occurrence key=scheduleId+authorityEpoch+scheduledInstant；普通 revision 不重放。事件 key=source+stable ruleId+eventId，edit watermark；显式 replayIntentId 重新授权。去抖、TTL、速率/因果深度、源健康可见。
- **门禁**：DST/时区编辑、错 clock、离线/唤醒、禁用 agent、scope 失效、两端并发编辑/迁移崩溃、可信事件风暴和回环。每次发起重验授权，不自动切账号/付费 provider。

### A09 长目标 lease、计划与控制投影

- **落点**：execution domain/application、个人 case/human/task 命令服务与统一详情 UI；不在 Gateway 实现 OctoDesk 工具内核。
- **数据**：独立 goal root/lease/revision、状态与 iteration/checkpoint refs；短效幂等控制命令仍遵守两小时 task 和现有短 ticket 限制。允许持续执行的 lease 有范围、期限、预算、offlinePolicy，每轮/副作用前由原生重验，不能无限离线续租。
- **动作**：task/session/plan/loop 全部合同操作；pause_requested→pausing→原生安全点回执才 paused；cancel ACK 不等于 stopped；native_resume 与新 continuation 分明，手动暂停不自动唤醒。stepOnce 只一轮。
- **门禁/依赖**：OctoDesk durable controller、可信 checkpoint、完成验证是原生前置。验证超过单 task 窗口的 root、lease 到期/撤权、活动工具不可中断、环境变更再确认、预算/空转耗尽、可信完成证据；未知原生效果绝不重放。

### A10 审批、产物与用量贯通

- **落点**：现有 human/approval、artifacts/workspace、execution usage/budget 与设备强认证交接模块。
- **动作/数据**：审批原 native request ID、payload digest、revision、scope、expiry 和 handler capability；本机/远端竞争决定只原生确认一次。完整支持本次任务链所声明的 handler；安全上只能本机处理的请求给明确跳转，不冒充 local-user。
- **产物/费用**：不可变 manifest、哈希、来源、作用域、分块恢复、权限变更、路径/符号链接边界、写回 patch 和已有人工变更保护。费用估计/观测/待对账分开，硬上限不可执行就拒绝要求硬保证的工作。
- **门禁**：审批替换/超时/撤权/弱端/双端竞态，产物中断/穿越，费用 unknown/重复事件；不得把已产出理解成已外部送达。

### A11 Memory 联邦生命周期与现代 MCP Tasks

- **落点**：`personal-vault.ts`、`personal-data-access.ts`、`personal-mcp-http.ts`、`mcp-stdio.ts`、Memory 应用服务/存储迁移与 UI。
- **动作**：四向完整：Anyvia 授权 packet→OctoDesk 实际注入；OctoDesk 受控查询/读取→Anyvia 展示及任务使用；结果 candidate→原权威审核；双方纠错/遗忘/传播状态。保留 OctoDesk 原 namespaceId（opaque identity）及 ownerKind=local_user/account_user/department/organization；local/account/department/org 仅为联合 scope 标签显式映射；workspace/profile/agent/topic 是 context、session 是 lineage，无现成 Project ACL。
- **授权/证据**：query/read/传 Host/发模型/capture/review/forget 分权，零元数据泄漏。packet 固定 record revision/digest/recipient/purpose/location/expiry/deletionEpoch；requested/prepared/sent/used 各自证据，used 只证明实际 engine 注入，不证明模型因果采纳。
- **撤回**：tombstone 贯穿 cache/index/packet/待发任务及 memory 派生摘要/compact/artifact、旧会话 continuation/retry。无法剔除则重建受控上下文或拒绝；原业务文件/邮件不因 Memory Forget 自动删除，不能以自动重读绕过遗忘。旧备份恢复核最新水位，离线 fail closed。
- **MCP**：复用已有 2026-07-28 逐请求/发现及原三工具，新增按范围工具与现代 Tasks；显式协商、durable handle、get/update/cancel、MRTR、人等/长查询。legacy 用 actionRequired/安全 operation 查询，不给未协商 Task、不依赖 Last-Event-ID、不因断观察重做工作。OAuth issuer/resource/audience/PKCE 及实际 CIMD/DCR兼容保留。
- **门禁**：双向真实 engine 记录、跨租户/组织/recipient 负例、proposal CAS/拒绝 suppression、忘记后旧 summary/continuation/备份不复活；现代/legacy 官方兼容客户端并发消费及撤权回归。

### A12 完整 UI、安装升级与诊断

- **落点**：`apps/web/` 现有个人 connections/cases/human/memory/artifacts/attention，desktop/mobile/其他已支持 Surface；现有 execution UI 复用为统一导航详情，不新增平行 Task 产品。
- **动作**：连接能力健康；任务/会话/plan/loop 真实阶段、历史、安全摘要、审批和产物；Schedules 全管理；Memory 来源/收据/候选/遗忘；诊断/恢复。真实分母才显示百分比，陈旧/unknown/stop_unconfirmed 明示；弱端敏感操作跳强端并返回原对象。
- **生命周期**：drain 不等于 cancel；观察端退出不杀独立授权工作；连接撤权阻新调用/轮次并持久 stop 意图，原有别人的原生工作不被误杀；卸载处理托管对象、unknown 和必要 journal，不能 UI 删除掩盖孤儿。撤权后只留原 operation 的最小收据/清理通道。
- **门禁**：完整 Web/桌面/移动主旅程、弱端诚实状态；同机/跨机安装、升级中断/恢复、N/N-1、drain/rollback/uninstall、隐私诊断；无数据库/底层证书人工操作才算个人安装完成。

### A13 既有 provider 兼容与必要升级

- **落点**：现有 Codex/Claude/ACP/OpenCode/OpenClaw adapters、schemas/pins、product connection profiles、包/lockfile与相应测试。
- **动作**：从实际安装产物提取 schema/capabilities；按证据升级本次必需差异，候选锁版验证后切换，保留既有保证。Codex PATH alpha 与 pin 不一致必须显式处理，stable/experimental 分开，不能自动跟随全局 executable。Claude SDK/binary/流消息/原生审批整体核对；ACP 稳定 v1，各 provider 分别声明实际能力；裸 agent 不当 Cursor。
- **边界**：Anyvia MCP 已现代，补差额不重写；Grok Build≠Grok Bot，Muse消费产品≠Muse Code。消费入站 profiles 的 installed 不等于 outbound-ready；缺真实账号保持未验，不以别的产品代测。Muse Code 独立槽位/路线，不成为本次新增完整 provider 前置。不强推 ACP2Draft、AG-UI 或通用 federation stub。
- **门禁**：P04–P08 及现有相关 gates；pin/schema升级前后、旧 Host/Surface、native approval/cancel/Memory 隔离；只在版本差异确实阻碍本次目标时改依赖，禁止全仓 update。

### A14 联合 runner、真实验收与交付

- **落点**：现有测试/脚本框架下新增 joint conformance、crash/recovery、平台 smoke、可恢复 soak runner 与证据汇总。
- **依赖**：OctoDesk 交付 provider-build-manifest、conformance-results、可运行制品及启动/授权/停止指南。两仓都消费同一合同包，真实联调不能用 reference-peer PASS 代替。
- **门禁**：完整执行共同合同 J01–J22 和协议 P01–P08，逐项记录 PASS/FAIL/BLOCKED/NOT_RUN、双方 commit+dirty manifest、schema/build hashes、native IDs、平台/DB/网络/模型与证据路径。没有真实模型/设备/时长不写 PASS，保留并分析既有 full SLO FAIL，不缩分母。
- **负载/长稳**：最低 3 完整客户端、2 OctoDesk 节点、20 schedules/工作区、8 排队/运行任务；实际并行按容量。LAN 投影 p95≤2s、操作入账≤1s、可达重连≤10s，报告样本/硬件/最坏值；不降低更严格旧 SLO。至少 72 小时真实混合观察，假时钟仅测语义。
- **soak 开始条件**：两边实装且健康、隔离 workspace、确定性无敏感/无收件人工作负载、可用设备与明确观察窗口、停止开关/费用资源失败阈值已验证；真实模型只用用户明确可用账号/路线及有限预算。不能无界模型循环、擅自安装后台守护或外发消息凑时长。缺条件标明确 BLOCKED，完成其它工程和可重启 runner。
- **交付**：安装与恢复手册、协议/制品 manifest、迁移/回滚说明、完整能力矩阵、测试证据、交叉 review 及问题闭合。正式签名/公开发布/生产部署另取具体授权，不影响授权私人设备验收。

## 3. 依赖顺序和跨仓交付

1. A01→A02 首份可执行合同包；OctoDesk 可同步补领域底座，收到包后接真实入口。
2. A04/A05 与 A06/A07 并行推进；先跑真实单任务/回执，不能以单任务作为停止点。
3. A03、A08–A11 基于同一命令/身份/恢复骨架完成；A12 随领域垂直接入，不等后台全完再堆 UI。
4. A13 贯穿变更；A14 从最早真链持续运行，最终覆盖所有必需项和长稳。
5. 优先双仓同时实施。若串行，Anyvia 先交合同/consumer，OctoDesk 实施并交制品，回到 Anyvia 跑真实联合验收；两会话均保留直到各自缺陷闭合。发现对仓缺陷交精确复现、合同与原生 IDs，不跨仓偷偷修。

只有全部必需能力/验收关闭才能记 `INTEGRATION_ACCEPTED`。本仓工程完成而真实 peer/平台/授权/观察窗口未到位，记 `IMPLEMENTED_PENDING_JOINT_ACCEPTANCE` 和具体阻塞；这不是用户要求的整体完成。继续做所有不依赖阻塞的工作，不能把“等对方”作为停掉独立工程的理由。

## 4. 逐项责任与外部条件

Anyvia 对联合 runner 与证据汇总主责；下表不转移 OctoDesk 对原生证据/缺陷的责任。

| 门禁 | Anyvia 工作包 | OctoDesk 必需协作/真实外部条件 |
|---|---|---|
| J01 | A04–A06、A12 | 原生配对；干净安装环境、第二机器及独立恢复锚 |
| J02 | A06–A07、A10、A12 | 真实 run/产物；授权模型/Agent |
| J03 | A06–A07、A09、A12 | 原会话续问/取消原生证明 |
| J04 | A07、A09、A12 | 安全步骤事件；多客户端观察 |
| J05 | A07 | inbox/native dispatch/commit故障注入 |
| J06 | A07 | 原生snapshot/cursor/outbox/tombstone |
| J07 | A08、A12 | 本地schedule语义、agent/grant复验 |
| J08 | A08 | 双端authority/transfer/drain/fence |
| J09 | A08 | 实际可信源、规则和因果链 |
| J10 | A09 | 多轮真实controller与完成判据；有限模型预算 |
| J11 | A09 | 工具安全点/checkpoint/未知效果证据 |
| J12 | A10、A12 | 原生approval handler、强认证设备 |
| J13 | A11 | 双向实际engine发送/注入证据 |
| J14 | A11 | 原namespace权限、proposal/CAS/suppression |
| J15 | A05、A07、A11 | 原生旧context/summary/备份删除水位 |
| J16 | A10 | 原生artifact producer及真实文件边界 |
| J17 | A04–A07、A09、A12 | 真设备睡眠/锁定/应用退出与原生停止证据 |
| J18 | A09–A10 | 原生用量/预算保证，缺真实账单保unknown |
| J19 | A12、A14 | 授权Windows/macOS/Linux目标和各受支持Surface |
| J20 | A14（其余包修缺陷） | 双仓真候选、设备、72h窗口、隔离负载和限额 |
| J21 | A02、A04–A07、A12 | peer N/N-1制品、真实安装/恢复 |
| J22 | A01、A13–A14 | 两仓原required gates、既有FAIL和目标负载 |
| P01 | A02–A03、A06–A07 | 独立标准client与真实OctoDesk |
| P02 | A03、A07、A11 | peer同一operation证据 |
| P03 | A11 | 现代/legacy客户端与原生Task结果 |
| P04 | A13 | Codex固定可执行文件/schema；真实调用需现有授权 |
| P05 | A13 | 各已声明provider候选/账号；OctoDesk配合涉其行为 |
| P06 | A11、A13 | 真实消费产品账号不足单列未验，不隐增主链前置 |
| P07 | A02、A04、A06–A07、A12 | host1/2、peer旧新制品与故障窗口 |
| P08 | A01–A03、A13–A14 | 双仓独立包及N/N-1固定向量 |

没有上表某项真实条件时，应交完整独立实现、可直接执行的测试入口与精确所缺条件，不能将环境缺失混成代码不做，也不能用另一产品/模拟器/WSL冒充指定目标。
