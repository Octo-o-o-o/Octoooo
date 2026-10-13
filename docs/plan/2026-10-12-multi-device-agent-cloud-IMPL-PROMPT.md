# Anyvia 多设备 Agent 与云端完整实施交接 Prompt

日期：2026-10-12。**状态：仅完成实施交接，尚未开始本专项代码实施。** 本文基于[架构定稿](2026-10-11-multi-device-agent-cloud-architecture.md)及[两名 subagent 只读交叉评审](../review/2026-10-12-multi-device-cloud-cross-review.md)。它是一项完整终态任务，I0–I8只表示施工依赖，**不拆 MVP、产品版本或按版本延期能力**。

使用方法：在本仓库新会话明确要求“读取并执行本文件正文”，即可采纳下方本地实施授权；仅打开或引用文件不会启动实施。本次编写交接不代表已经授权或执行下方动作。先阅读最后一节的使用方式与预期产品流程。

---

## 1. 给实施者的目标与授权边界

你在 Anyvia 仓库实施完整多设备 Agent 调度与云端架构。我采纳配套定稿方案，要求你连续完成 I0–I8 涉及的代码、合同、迁移、测试、Host发行候选、产品界面、恢复工具和运维文档。不要只做第一段、重新给一份规划，或在每个阶段结束后询问是否继续。完成全部可执行范围；缺条件只暂停受影响工作并继续独立部分。

本地可逆实施包括隔离候选、项目局部依赖、合成账号/数据、测试专用进程和本机临时基础设施。不包含 commit、push、merge、发布、生产部署、真实数据迁移、修改日用实例、全局安装、改变远端权限或自动申请付费VM。真实外网/设备/provider/IaaS测试只能在当次明确授权的测试账号、设备、额度及目标上运行；不得把现有凭据可读视为消费或外发授权。缺条件时先做接口、工具、负例及隔离验证，最终将真实验收保留未完成。

普通施工由当前会话直接完成。此次两名subagent审的是方案，不是未来代码验收，不自动授权外部Pro研究或长期多Agent编排。若用户另外要求独立实现验收，应由非作者、fresh、只读reviewer验固定候选；作者自检不能标独立GREEN。已选监督交付时再遵守该模式的工具和有限预算，不为普通实施创建另一套流程账本。

不改变既有单仓模块化路线；不引入第三套派发权威、Kafka/Redis业务队列、Temporal、全量event sourcing、跨区域多主、默认Kubernetes、任意插件市场或自研虚拟化平台。所有完整目标均在范围内，设备缺失、上游能力不足和商业决定未完成不得包装成已完成。

## 2. 实际坐标、必读材料与候选保护

交接时仓库绝对路径为 `/Users/wangyixiao/WorkSpace/Octoooo`，HEAD为 `f7196890767e3fe377f2c90d6053d22583e8281c`。这不是干净候选或可盲用的固定旧版本；启动时重新核对 HEAD、当前分支、tracked/untracked及相关进程。两名reviewer核验的架构正文SHA256为 `f2da84af5c670b8446710f72cf0685d02a88aca29bb3280ae6d749d5abef95b3`；随后仅追加本次评审/交接导航元数据。若正文以后实质变化，按当前正本补核影响，不继承旧审查结论。

按顺序读取生效AGENTS、[docs入口](../README.md)、[架构正本](2026-10-11-multi-device-agent-cloud-architecture.md)、本Prompt、[评审记录](../review/2026-10-12-multi-device-cloud-cross-review.md)、[贡献约定](../../CONTRIBUTING.md)、[开发指南](../architecture-development.md)、[交付指南](../architecture-delivery.md)，然后按修改范围读协议及实现。09-22/09-29方案是继承的模块边界和历史证据，不把其中旧门禁/工具升级要求覆盖当前贡献约定。

本次已观察到其他任务正在修改 `surfaces/mobile/apple/App/DisplayMedia.swift`、`SettingsPane.swift`、`SurfaceView.swift`、Xcode工程，以及新增 `HomePhotoImport.swift` 和相关测试。`docs/README.md`与架构正本也有未提交内容。不得 reset、clean、stash、覆盖或擅自提交这些工作。优先使用隔离 worktree/checkout；从当前HEAD开始时须显式带入已定稿的未跟踪方案、交接与必要依赖，记录文件清单和哈希。不要机械把全部未知dirty内容复制进去，也不要用旧HEAD掩盖必要依赖；有冲突先保存双方版本并做最小整合。

候选身份至少包括实际HEAD、二进制diff及其哈希、所需untracked文件哈希清单；只有HEAD不能定位本地候选。保存迁移前数据和制品的校验和及恢复位置，避免把含秘密数据写进仓库。隔离副本不能遗漏未提交文档，也不得接管用户正在使用的Agent。

本机已经创建并验证可写的仓外证据根：`/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261012`。实施新建其下唯一 `implementation-<时间戳>` 子目录；其他机器在候选外选等价可写目录并记录实际绝对路径。不覆盖现有review证据。普通实现进度只维护一份 `docs/review/2026-10-12-multi-device-cloud-execution.md`（待实施时创建），引用该目录，避免多份相互矛盾的“完成”台账。

## 3. 工具、运行环境与启动检查

本次在macOS核实的工具：

| 工具 | 实际路径／版本 | 使用规则 |
| --- | --- | --- |
| Node | `/opt/homebrew/opt/node@22/bin/node`，22.23.2 | 与当前`.node-version`一致；实施不顺带升级主版本 |
| pnpm | `/Users/wangyixiao/.local/bin/pnpm`，11.20.0 | 使用当前lockfile和workspace |
| Python | `/opt/homebrew/opt/python@3.12/libexec/bin/python3` | 已核实可执行；运行仓库隔离入口 |
| Git | `/opt/homebrew/bin/git` | 记录实际候选，不擅自提交 |

这些是本机事实，不是其他OS的安装命令。启动时查实际路径和版本；依赖准备执行 `pnpm install --frozen-lockfile`。先读 `scripts/r6-isolated.py`：它清除部分继承运行设置并进入该脚本所在候选根目录，**不是文件系统/网络沙箱，也不会自动创建私有测试HOME**。不得用此名字推断可安全连接真实provider；真实配置、数据库和凭据另行隔离。不要运行 `env:init` 或复制个人`.env`作为测试准备。

macOS候选中使用实际解释器运行隔离入口，PATH必须解析到所选Node/pnpm。其他机器重解析工具，不照搬Mac路径。长构建/测试/72小时运行交给有硬超时、日志、进程组清理和恢复标识的runner；关闭stdin或给定输入文件。已启动调用终态未知先恢复该调用，不能重复启动。不得让模型按秒轮询。清理只针对有本任务身份与使用权的临时进程、容器、卷和文件。

I0先运行适用现有基线，记录已有失败与本次回归；不要以历史58项局部通过抵扣当前基线。新增PG、对象存储、Host服务和故障注入入口目前不应假定存在，必须在施工中交付后再执行，详见§7。

## 4. 不可退化的实施合同

以下是实现审查的硬条件；具体参数、schema和31项结果以架构正本为准。

1. **原链唯一。** AgentInput承载提问及其create/resume/append/actions，PersonalDispatch承载其原业务及有界基础设施/工作区动作。task/attempt、scheduler、hub、journal、allocation只编排或存证据，不获得直接native执行权。类型化native/workspace/infrastructure目标、effect唯一槽和组合许可固定摘要必须进数据库约束。
2. **完整事务。** SQLite内部同步事务，不允许thenable；PG同一借用连接覆盖授权、vault、预算、审计、effect与事件水位的同一业务事务。不能只让新task表用PG，而原链仍写SQLite；不能把同步最终write回调简单换成网络await。通知和对象存储不是授权数据库。
3. **分开状态。** create成功固化原session，append未L3才queued；append已L3保持dispatching/unknown核对。匹配append的native turn才delivered/completed。effect、原消息/action、task、费用分别归并；received ACK不等于原生接受，执行完成不等于费用已齐。
4. **真实I/O边界。** handoff_intent持久化后，在唯一原生I/O入口重验期限、实例、fence与撤销；终检后不排队准备，禁SDK透明副作用重试。L3后无法保证召回，10秒票据不是工具执行时限。重传保留原effect、摘要、期限，不重新consume。
5. **unknown不重放。** 无原生可靠证据、日志连续性或旧writer排除证明，不能标not_executed、释放风险占用或换机重试。已成功create不会被append未执行抹除；会话粘性、费用和工作区责任分别保留。
6. **隔离与最小授权。** tenant、space、actor、device、node、instance、vault及账号作用域不得混同；PG RLS/FK、私有vault密钥/AAD、请求时间上下文、Host控制域与任务OS身份均需真实负例。Device/Owner/Host凭据分离，原本本机解锁及loopback接口不能直接公网化。
7. **真实审批与披露。** 人的决定绑定同一原生request/revision及参数选项，记录决定和原生确认分开。来源读取权不等于共享披露权；结果/回调/产物/DAG使用来源披露交集，无法追踪的隐式上下文保守处理，不凭模型脱敏扩权。
8. **资源引导与清理。** 尚无VM/checkout时先waiting_prerequisite及原链前置预留，再生成完整native attempt。Create/HardStop/Delete各有稳定独立effect；Create时建立受限清理义务、独立服务主体和预算。锁vault/退出/执行预算耗尽仍能止费，清理不授权读取正文或任意删数据；责任迁移须取得实际IaaS操作能力。
9. **同步与恢复。** 唯一stream身份、可见域投影序号、一致快照正文/base_seq、分页逐页授权及全页原子替换；非执行补洞标记不冒充终局。旧备份必须重放独立成员撤销/删除水位，不以新登录、新根或新grant复活内容。
10. **工作区强保全。** 默认隔离checkout/显式快照；回写无真实排他或共同原子比较写协议时只交patch。原目录共享写明确尽力且不能满足无损硬约束。云端只收明确上传的内容。

## 5. I0–I8 完整施工顺序

每步都有可观察出口，不能仅创建目录或改TODO即标完成。可并行处理无依赖部分，但下游真实执行不可绕过前置门；阶段失败修根因后重验，不降低阈值或改变产品范围。

| 步骤 | 施工内容与产物 | 必须满足的出口 |
| --- | --- | --- |
| I0 事实冻结 | 记录候选/dirty/工具/运行服务；逐用例列入口→actor→授权→事务→写表→副作用；补读完整vault、审批、repository、组合根；建立provider×OS×能力和A01–A31证据映射，冻结性能环境 | 每项有实际源码入口、依赖与验收方式；历史失败、环境缺口和基线日志明确；不猜当前路径/能力 |
| I1 身份与合同 | tenant/user/membership/space/device/node/instance、OIDC/PKCE及配对；Host anyvia.host/1及旧connector协商；类型化目标、effect/receipt、审批、stream/snapshot、vault作用域；SQL约束/迁移和旧消费者向量 | 合同解码拒绝负例、跨tenant引用、原身份兼容通过；无第三派发权威；UI/API/API索引使用同一合同源 |
| I2 事务及SQLite等价改造 | 完整任务级事务端口与纯领域规则；同步SQLite内部实现；原链授权/permit/预算/审计/vault/sync纳入同一TxContext；消除全表启动unknown、MAX/COUNT竞争和隐式时钟作用域 | SQLite回归及故障注入证明原语义保留；afterCommit失败/commit未知按原ID核对；不得提前引入公网副作用 |
| I3 effect与Host执行核心 | 稳定子effect、依赖聚合、信封及receipt；Host持久inbox/journal/supervisor；真实I/O终检、旧writer排除、凭据broker和各OS信任profile；扩展connector执行证据端口 | L1–L5窗口、create/append恢复、fsync跨期、SDK重试、日志回退/满盘、同ID异值均验证；弱profile准确拒绝硬保证 |
| I4 出站连接与固定节点闭环 | 配对/证书轮换/WSS、同语义HTTPS长轮询；epoch、ACK/流控/补洞/快照；指定节点提问、续问、真实审批及回执到Surface | 固定目标纵向闭环成立；断网/睡眠/旧socket不重发；真实provider验证单列，不用mock代替；第三方testkit仓外消费 |
| I5 PG、HA与调度 | PostgreSQL17锁定受支持补丁，所有受影响原链PG适配；RLS、连接池上下文、同一事务锁序、stream计数器、一致快照；task/attempt、资源原子预留、固定/自动选址、同步复制与旧主隔离 | 双数据库同一合同向量；多scheduler/hub与重启无超配/重复执行；仅PG支撑多副本；DB故障/通知全丢仍收敛 |
| I6 完整协作与托管产品 | DRR/老化/backfill/DAG/root预算；账号代理授权、团队/多设备可见性、审批、来源披露、工作区/产物；IaaS前置置备/受限清理/费用证据；完整节点/任务/审批/共享/运维UI | 所有终态流程具有可操作入口、拒绝原因和恢复路径；A15–A21/A26等验证；无伪成功或管理员自动读私有内容；云账号权限缺失时保留真实项未完成 |
| I7 全范围验收及恢复 | 执行A01–A31、SQLite↔PG及旧备份/权限/删除演练、真实三OS/第二provider/审批/公网代理、完整SLO负载和72小时长稳；当前候选全门禁 | 每项明确PASS/FAIL/NOT_RUN/BLOCKED/有依据N/A，证据指向最终候选；跨设备、真实服务、模拟和制品不混记 |
| I8 兼容退役与本地发行候选 | 仅在兼容验证后退役旧写入口；Host三OS安装/升级/drain/卸载、签名验证与回滚机制，SBOM/清单/哈希；补运维/迁移/使用指南和恢复演练；准备本地发行制品 | 没有双写旁路；保留恢复账本和用户工作区；安装与卸载在专用环境验证；未授权发布/签名/真实迁移保持单列未完成 |

目录优先复用 `protocol/`、`packages/client/`、`packages/connector-api/`、`apps/gateway/src/modules/agent-input/`及现有SQLite适配。按正本§12新增 `apps/agent-host/`、`modules/execution/`、`adapters/postgres/`、`adapters/host-transport/`、`adapters/hosted-execution/`及中立execution扩展；不可先另建一套核心再迁回。更新实际composition、生命周期、打包和消费者，而非只实现孤立library。

交互规格必须覆盖正本§15.1：节点/实例目录、新任务的指定与自动选择、任务详情及排队/unknown/费用状态、真实审批、会话共享与撤销、运维恢复。UI要实际走查，弱端按可信能力呈现，不将不支持按钮做成可点击的假成功。现有Surface都保留兼容；新增能力不迫使弱端具备通用代码执行能力。

## 6. 验收清单与完成判定

[正本§13](2026-10-11-multi-device-agent-cloud-architecture.md#13-完整验收矩阵与slo目标)的 **A01–A31完整预期结果**是规范，本表只分派责任，不替换或缩减子场景。实施时将每一子场景展开成输入、注入位置、精确期望、实际输出和证据。

| 必须覆盖的ID | 主阶段 | 不可省略的证据 |
| --- | --- | --- |
| A01、A02、A03、A04 | I3/I4/I7/I8 | Mac/Windows/Linux真实Host安装与网络；两种真实control provider及真实输出；代理/WSS阻断、断网睡眠恢复 |
| A05、A06、A07、A08、A09、A10 | I2–I5/I7 | 持久ACK及乱序、L1–L5逐窗口强制退出、fsync跨期、子effect分层、双worker、旧writer、撤权和补洞 |
| A11、A12、A13、A14 | I1–I6 | 同一真实原生审批闭环；模型伪同意、跨tenant/身份、PG pool/RLS负例；不是纯schema检查 |
| A15、A16、A17、A18、A19 | I5/I6/I7 | 团队分享/披露撤销、公平压力、真实资源/OS隔离、费用unknown及拒绝越预算、DAG上限/依赖与来源限制 |
| A20、A21、A22 | I3/I4/I6/I7 | 并发编辑TOCTOU、路径逃逸、patch-only；对象/DB故障及下载撤权；journal满盘/cursor过期和墓碑 |
| A23、A24、A25、A26 | I5–I8 | 真实PG主切换/同步失效、恢复锚点与旧owner、新旧权威排除、IaaS首次置备/清理权限/资源ID复用及费用核对 |
| A27、A28、A29、A30、A31 | I1/I2/I5/I7/I8 | 包签名/升级、删除后旧备份+新grant、vault/密钥/时钟隔离、身份撤销、本机接口拒绝公网、stream及一致快照并发 |

冻结并执行正本§13.2的100tenant、10,000模拟Host、100任务/秒、2,000事件/秒、100万任务数据集，三次稳态重复及故障峰值；记录机器/DB/网络/provider模式、预热、时窗、样本和测量端点。逐项核L1 p95≤300ms/p99≤1s、合法空闲placement p95≤1s、receipt呈现p95≤2s、重连p95≤75s、活连接撤权清退p95≤2s，以及DB/区域恢复目标。不得通过删除unknown、放宽安全参数或把durable ACK换内存ACK达标。

真实72小时混合长稳由可恢复runner承担，保存开始/结束、断网睡眠/轮换注入、内存/journal/队列曲线。月度99.9%可用性必须有完整统计窗口的在线证据；本地压测或72小时测试不能宣称月度SLO已达成。可以交付监控与目标配置，但实际服务SLO未获得证据时明确未验证，不偷偷从完整验收中删除。

同一provider不同账号/实例不算第二provider；模拟器不代替真机；测试fixture不代替真实provider或云API。原生无能力记unsupported并显示拒绝，支持却未测试记NOT_RUN；核心目标缺任一必需证据，整体只能是部分完成/验收受阻。N/A必须说明产品范围与事实依据，不能为通过而改支持承诺。

## 7. 可复制门禁与必须新增的工具

以下现有argv已对照当前`package.json`、CONTRIBUTING和`.github/workflows`确认。本次交接没有运行它们。cwd均为**实际实施候选根目录**，不要从主工作树运行另一个候选的脚本。其他OS用已核实的Python/Node/pnpm等价路径。

macOS已确认工具可用时，逐条执行并立即记录该条退出码和独立日志：

```sh
python3 scripts/r6-isolated.py pnpm gate:full
python3 scripts/r6-isolated.py pnpm test:architecture-package
python3 scripts/r6-isolated.py pnpm test:delivery
python3 scripts/r6-isolated.py pnpm test:workspace-packages
python3 scripts/r6-isolated.py pnpm check:api-index
git diff --check
```

`gate:full`已包含gate/build/lint/typecheck、Node、tooling、smoke、native、Chromium和e2e，不再为凑检查重复跑整套gate。改动迭代时可运行受影响的现有测试，例如以下**只是初始局部回归**，不能替代上方全门禁或新增验收：

```sh
python3 scripts/r6-isolated.py pnpm test tests/agent-input.test.ts tests/agent-input-gateway.test.ts tests/personal-dispatch.test.ts tests/personal-dispatch-gateway.test.ts tests/connector-http.test.ts tests/external-connectors.test.ts
```

前提：依赖已准备，Chromium安装在候选 `.playwright-browsers`，C11编译器及真实平台decoder sandbox可用。浏览器准备命令是 `env PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers" pnpm exec playwright install chromium`；Linux系统依赖安装需所在环境授权。Linux公共CI还执行 `python3 scripts/docker/build.py avatar-decoder --tag anyvia-avatar-decoder:ci`，并设置 `ANYVIA_AVATAR_DECODER_IMAGE=anyvia-avatar-decoder:ci`；这是Linux CI事实，不代替Mac sandbox验证，不覆盖未知已有镜像。需要时在本任务隔离基础设施中构建唯一标签并记录实际env。

涉及共享合同，本专项应运行所有公共检查及适用平台检查。平台真实入口：

| cwd / 环境 | 当前argv | 覆盖及限制 |
| --- | --- | --- |
| 候选`surfaces/mobile/apple`，macOS Swift工具链 | `swift test` | Apple共享核心；不证明Host服务安装、GUI或真机 |
| 候选`surfaces/mobile/android`，Java17/Android SDK | `./gradlew --no-daemon :core:testDebugUnitTest :app:assembleCompanionDebug :app:assembleDisplayDebug :wear:assembleDebug :app:lintCompanionDebug :app:lintDisplayDebug :wear:lintDebug` | 现有Android CI入口；SDK按当前workflow冻结，设备交互另验 |
| 候选根，Linux专用Docker测试环境 | `python3 scripts/docker/build.py linux-display-tests --tag anyvia-multidevice-linux-tests`，随后 `docker run --rm --mount type=bind,src="$PWD",dst=/repo,readonly anyvia-multidevice-linux-tests` | 使用本任务唯一镜像标签；仅Linux Display现有测试，不是新Linux Host验收 |
| 候选根，Windows专用测试宿主 | `pwsh -File scripts/build-windows.ps1`；构建成功后 `pnpm exec tsx scripts/test-windows-private-fs.ts`、`pnpm exec tsx scripts/test-windows-decoder.ts`、`pwsh -File scripts/test-windows.ps1`、`pwsh -File scripts/test-windows-gate.ps1`、`pwsh -File scripts/test-windows-architecture.ps1`、`pwsh -File scripts/test-windows-architecture.ps1 -Firmware`、`pnpm test:delivery` | 各条单独记录；按当前Windows workflow准备依赖/Chromium/provider测试fixture；不能从Mac代验 |
| 候选根，对应安装器平台 | `python3 scripts/r6-isolated.py pnpm test:installer` / `python3 scripts/r6-isolated.py pnpm test:desktop` | 受影响现有包必验；新Host的安装/升级/卸载门必须另实现 |

仓库现有public-checks还包含macOS native-provider任务。若改其运行链，逐条执行当前workflow对应命令并保存证据；不要拿上述六文件回归替代。远端CI只有在另获push/触发授权后才能运行，缺少授权时记录未运行，不自动触发。

**新增验收工具是交付物，目前没有可诚实复制为现成命令的入口。** I0–I1定义并在对应阶段实现以下可重复runner：双存储conformance、Host故障注入、PG/RLS/HA、source disclosure/恢复水位、三OS安装、真实provider/审批、IaaS生命周期、负载及72小时长稳。每个runner必须有`--help`、确定输入/seed、hard timeout、专属资源标识、无secret日志、机器可读结果、恢复/清理规则和fail-closed缺前提行为。生成后把**实际存在的完整argv、cwd/env、门禁对应A编号**追加同一执行记录，再对固定候选运行；不允许以“计划有这个测试”销项。新的PG/Host测试应成为相关CI门，未获远端授权时至少验证本地等价入口。

## 8. 迁移、失败与恢复边界

恢复必须先保全现场再核对；用户数据、原生副作用和账务不是可随代码回滚的临时状态。

| 失败／中断点 | 可以执行的恢复 | 禁止及恢复前条件 |
| --- | --- | --- |
| 源码施工中断/上下文切换 | 从同一执行记录读取候选、未完成项、live runner、证据目录；先查原调用终态再继续 | 不重启未知终态调用，不覆盖并发dirty，不把未跟踪文档丢掉 |
| L1–L3/COMMIT结果不明 | 用原业务幂等ID查持久状态；L3前无提交证明才可按规则继续 | 不用新ID掩盖未知，不在DB重试内重复native或云API |
| handoff/原生回执丢失 | 保留原effect/session，恢复journal和可信原生证据；证据不足保持unknown | 不因超时、重启、lookup为空或用户愿冒险改写未执行；不得无条件释放checkout/费用 |
| Host旧writer或journal不连续 | 隔离新handoff，核全部写入口及旧进程；保全日志和原生状态 | 未证明排他前不能新建写者或签发not_executed |
| 应用升级失败 | 停新准入/drain，保留兼容旧制品；只有旧二进制兼容当前schema/身份/账本才回滚程序 | 程序回滚不回滚DB，不删effect墓碑或撤销记录；优先前向修复 |
| SQLite↔PG切换/切回失败 | 停写导出→校验清单/金额/ID/未知/授权→目标只读→排除旧writer→单权威切换；切回重复同等交接 | 不能两库分别控制原链；不能简单恢复升级前DB；存在未转交清理义务先完成清理或真实独占接管 |
| PG主故障/同步复制丢失 | 停新授权，隔离旧主后恢复单写主并核已提交记录 | 不悄悄切异步同时声称RPO0；未知COMMIT按原ID查 |
| 旧备份/恢复锚点不完整 | 隔离恢复；取独立authority与成员撤销/删除水位；缺史旧角色未激活、旧内容隔离；必要时新根重配对 | 新登录/密钥/grant不复活旧权限或删除内容；旧Host未停不能宣称已停止；恢复主体不获通用正文读取权 |
| VM创建/停止/删除API超时 | 同allocation、同操作ID核查；保留费用和清理义务，按incarnation操作 | 不重复购买，不将accepted当已止费；Create/HardStop/Delete不复用同槽；止费不等于任意删卷 |
| 产物提交失败/撤权 | 暂存对象核哈希；DB未提交不公开；仅清理本任务可确认孤儿 | 不旁路授权下载，不把对象存在当业务提交；保留未核清证据 |
| 用户原目录并发写/迁移冲突 | 保存双方内容，停止自动回写，交patch或显式冲突 | 无排他不能保证强保全；不reset/stash/clean用户工作 |

对每次真实/演练恢复记录前置状态、命令、开始/结束、停止和费用证据、遗留资源及恢复判据。凭据、删除水位和恢复锚点必须实证独立于会回退的业务备份；普通文件复制不足以证明独立性。新根不会取消已经发生的外部动作。

## 9. 执行记录、交付结果与停止条件

证据目录的REPORT记录：实际HEAD/候选哈希/dirty清单，工具与环境，逐条argv/cwd/env名称（无secret）、退出码及日志，制品hash，A01–A31每个子场景的状态，SLO样本与计时，真实OS/provider/IaaS矩阵，偏离、授权豁免、NOT_RUN与恢复条件，以及残留进程/卷/VM/费用责任。聊天摘要不能代替这些证据。

完成必须同时满足：I0–I8所有适用行为实现；现有required门禁及新增验收在最后固定候选通过；用户流程实际可用；迁移/恢复可复现；必要制品和使用文档齐全。源代码、构建制品、实际安装、真机服务、远端CI、签名和发布分别给结论。后续修改按影响重验，不能沿用不匹配hash的通过记录。

缺账号/设备/云API权限/预算/长期观察窗口/签名/独立通道时，把相应项记BLOCKED或NOT_RUN并给最短恢复步骤；继续所有无依赖实施，最终明确整体未完整验收。可以交付“本地候选完成、真实验收受阻”，不能将它改称完整产品交付。只有剩余工作确实全被必要外部条件阻断，或继续会破坏未知数据/扩大授权时才暂停并集中提出必要选择。

收尾更新架构正本的实际实施状态、执行记录、docs索引、用户操作与运维指南。保留未知副作用/费用/恢复证据，不清理他人副本。没有相应授权时到本地未提交候选结束，明确未commit/push/merge/部署/发布。

## 10. 用户如何使用本交接，以及实现后的使用流程

**现在使用交接：**保留完整正本、交叉评审与本文件，放在同一仓库。新会话可发送：

> 请读取并执行 docs/plan/2026-10-12-multi-device-agent-cloud-IMPL-PROMPT.md，基于其引用的架构定稿连续完成I0–I8，不拆MVP或版本。先核当前HEAD与已有改动，在隔离候选中施工；授权终点为完整本地实现及验收结果。未获另行授权前，不commit/push、部署或使用真实付费资源。缺外部验收条件时继续其余工作并明确未完成项。

如果暂时仍只想评估，不发送“执行”，而是要求“仅阅读并解释交接，不实施”。当前这轮始终停在文档交接，不会因正文包含施工授权自行开工。

**中断后继续：**将同一Prompt及实施时生成的执行记录交给新会话，要求先恢复原候选和在途runner，不另起实现、不删除旧失败和费用责任。更换机器时先重解析仓库、证据和工具路径，再核资料完整性。

**实现并验收后的预期产品用法（当前尚未具备，不是现在可运行的CLI）：**

1. 选择本地SQLite个人部署，或PG团队/云端部署并创建租户；登录后在电脑安装独立Agent Host，使用配对码与指纹认领节点。Surface与Host身份分开。
2. 在节点登记实际Agent实例、账号归属和工作区，批准manifest并授予所需操作；观察到会话不等于可控制。需要强保全时用隔离checkout。
3. 在新任务选择固定电脑/Agent，或授权执行profile进行自动调度；确认节点池、工作区、数据是否上传、计费路线、预算和期限后提交。
4. 手机/其他Surface登录同一主体并取得会话权限后查看和续问；已开始的会话保留原节点。原电脑睡眠显示等待，不暗中换机。
5. 遇到原生审批查看真实请求和期限，作出决定后分别观察“已记录”和“原生已确认”；unknown进入核对，不点伪装成普通重试的按钮。
6. 团队共享时显式选择历史/产物及追加权限；私有资料另授权披露。管理员不自动读取私人正文。
7. 使用托管工作区前选已批准的供应商、区域、规格和账单来源；结束后分别确认任务终态、产物、资源停止/卷处理、凭据清理及费用核对。导出或迁出前确保清理义务已经完成或由具备真实权限的目标独占接管。

实施者必须把这些流程落实成可用界面及实测用户指南，公布实际入口/安装命令和支持矩阵；不在尚未实现时编造CLI或宣称可立即使用。
