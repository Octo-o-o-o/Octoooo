# A01–A14 实施记录（2026-10-22）

范围为本仓完整接入候选，基线 HEAD `a65fa427a30db2ee1cbe73aeccf8351178062de1`，整体 `IN_PROGRESS`。下表区分已实现组件与尚未闭合的工作包，不构成联合通过。J01–J22、P01–P08 的唯一逐项账本仍为 [acceptance-ledger.json](acceptance-ledger.json)，独立复核见 [review-closure.md](review-closure.md)。

2026-10-23 交接入口：[最新缺口核查](2026-10-23-handoff-gap-audit.md) 与 [唯一续做 Prompt](2026-10-23-continue-prompt.md)。本页后续追加段落保留其当时事实，不能将旧状态直接当当前结论。Source10 prepare/Host文件/Owner准备表单已增量实现，完整配对批准导入/实际probe后激活仍缺；最新作者7文件24项、根/示例/Web类型与lint通过，全部30项真实J/P仍NOT_RUN，工程未完成。

| 工作包 | 已有实现与实际证据 | 未闭合工程 / 验收 |
|---|---|---|
| A01 基线、覆盖与版本清单 | 保存 HEAD、dirty 字节摘要、暂存层摘要、依赖/可执行文件清单和历史 FAIL；后续检查不重置已有候选 | 完成最终候选、双方平台/网络/模型清单及全部既有 provider 真实回归 |
| A02 共享 schema、Connector 合同与 Host v2 | 已封存1.19/SDK31实际tar、48schema、原100命令及33 Namespace/67拒绝向量，实际1.18 N−1归档；正常隔离安装/validator PASS，70项有限静态首末一致；Native已报告独立Mac消费，旧制品及FAIL全部保留 | Native原批准invite与票据/旋转新epoch绑定、实际ACL/Source/历史body及后续assurance wire仍必需；完整标准/安装产品与N−1真实联合未完成 |
| A03 标准 A2A 1.0 façade | HTTP/JSON-RPC binding、Task/Message/Artifact、终态不反转和 continuation 投影；独立官方 SDK 合成验证 | 普通 Gateway 实际认证/命令组合、官方独立客户端到真实 OctoDesk、断线历史/订阅及完整产品旅程 |
| A04 个人 SQLite 组合、BFF 与强认证 | 普通 Gateway私有SQLite/PKI、原Passkey/同源BFF、Owner显式身份链接；Source9原per-command UV/同库消费、旧key显式新UV+Recovery登记、未尝试原ID再认证；GC遗漏P2有效复现后29组件及16项有限静态CLOSED_STATIC，原失败保留 | Native14签名assurance、普通配对/任务控制UI、真实物理UV、桌面/手机主旅程及安装升级仍必需；组件/静态不代替安装与联合 |
| A05 可部署 Recovery Authority | Mini candidate.9 已独立原生构建、有限独立复审并真实升级，8项原配置/密钥/证书哈希保持；自有服务 AC 防空闲休眠断言随停服释放，未改全局 pmset；Source4 旧备份拒绝、停服准入关闭/重启签名 head7 均实测；既有配对/重复/轮换/旧凭据拒绝及升级证据保留 | 资料授权撤销的真实传播、产品恢复向导、物理故障、跨进程并发及各安装平台；旧引擎上下文遗忘另属 A11/J15 |
| A06 OctoDesk Host adapter 与受控连接 | 本机 profile probe、私有文件边界、实例/host/actor/device/workspace 绑定、scoped ticket、journal 与目录准入用例 | 普通用户连接/健康/轮换/撤销/drain UI，安装并接通实际节点及其 native IDs |
| A07 唯一 dispatch、持久 saga 与恢复投影 | 原 Personal grant、两库 saga/outbox/唯一 effect、回执费用核销和 unknown 保留、epoch/sequence/revision/snapshot 投影；独立故障用例 | 真实 native 重复副作用、进程崩溃/DB unknown、跨服务 ACK 和 cursor/snapshot 联合试验 |
| A08 时间/事件 Schedule 与权威迁移 | once/cron5/IANA/DST、misfire/overlap、稳定 occurrence/event 身份、可信模板、transfer fence/CAS 的领域/持久层与用例 | 实际 worker/原授权/可信事件源、完整 CRUD/history/missed/catch-up UI、双节点单 authority 联合试验 |
| A09 长目标 lease、计划与控制投影 | 共享 task/session/plan/loop 命令、独立 root/lease、预算与状态合同；原生 controller 权威属于 OctoDesk | 产品详情/控制、真实多轮/stepOnce/暂停安全点/恢复重验及断开策略联合验收 |
| A10 审批、产物与用量贯通 | 保留原 native request/revision/digest、真实 usage 与待核分开、artifact 合同和费用回执；已接收 clarification 原生 DTO | clarification 真实 UI/handler、双端争抢、分块/patch/人工变更产物路径和实际费用验证 |
| A11 Memory 联邦生命周期与现代 MCP Tasks | Source8/Use5当前持久status、原请求/同ID/原grant/额度/forget与Source9认证增量；历史Source7/6与实际旧migrator保留；SDK31 Native-only Namespace四元组/原parent为空workspace已交对端，Source/private原nonce与审批仍未解锁 | Source原审批/持久nonce、lossless原命令compiler/实际Gateway-Host-Native注入、遗忘旧context/反向Memory/候选UI及现代MCP Tasks未闭合；Nativev155/156公开事实不能提升真实联合 |
| A12 完整 UI、安装升级与诊断 | 原 Owner 安装/强认证/Recovery 配对入口和相关 React 校验已有 | 所有主旅程、多端控制/审批/Memory/artifact/诊断恢复、弱端跳转和各平台可安装制品 |
| A13 既有 provider 兼容与必要升级 | 记录现有 SDK/binary/协议 manifest，保留旧安全入口和精确依赖；未无差别升级 | 全部支持 provider 的实际语义与平台回归，真实消费账号单列，不拿 installed 代替反向任务控制 |
| A14 联合 runner、真实验收与交付 | 可恢复、有停止/费用/资源 guard 的 72h runner 独立 10/10；双方合同包及原生制品交叉交换 | 真实观测/场景 driver、3 完整客户端/2 节点/每工作区 20 schedule/8 任务负载、SLO、72h 和最终交叉 review；soak 为 `NOT_STARTED` |

所有工作包均在进行中。用户已明确可用本机与另一节点、既有 DeepSeek 路线及立即开始的观察窗口；这些授权无需重复索取。联调会话后续直接用户选择固定两仓合计最多128次模型调用、100万Token，重试计入；不得各仓重复领取上限，未知 usage 保留占用。真实模型调用仍为零。72 小时尚未开始的原因是完整产品、双方健康制品和真实混合场景尚未就绪。

2026-10-23 后续推进：普通 Gateway 已组合原 Personal permissions/intents 与 Execution 的 Original reference；Host status/list/start/restore、原配对审批、revision CAS drain/resume/revoke 和同源 Owner UI 已有。SDK25 实际 tar helper P2 已有限独立闭合，peer Mac 610项和validator99公开原件已验收。Host bootstrap 导出、前台私有安装向导、固定 operationId 的 enrollment/2 和 clientAuth 签发处于未封存作者候选；原三浏览器 Owner 流程通过仅覆盖软件认证/有限页面。Source/private2 实际 authorizer/engine compiler、lossless case、Native配对/目录、完整 Schedule/task/session/plan/loop/Memory/审批/产物 UI、可安装制品、完整既有 provider 和所有真实 J/P/72h 仍未完成；各有限修复和原失败见生命周期记录。

本轮 baseline 证据位于 ignored `artifacts/anyvia-octodesk-integration/baseline/`。`2026-10-22T14-24-16.218Z` 捕获 664 个 dirty 文件，摘要 `5e7db0da42a6a377ce0300b7510dada195f3da7bb86a93015abd366ad4cc8946`，暂存层文件摘要 `ecf13fd732e068ebae0b5f7ae1a05e5d28f296ca4d6976dc7dc22d9caff8e03e`；后续改动须另捕获，不把该清单当最终候选。

当前集成 Node 检查为 24 文件 76 项通过，根类型与边界检查通过，仅覆盖相应候选字节。此前完整 gate 缺失文档目标的 FAIL 保留；目标补齐后 gate 已通过文档、合同、账本和完整构建，但停于三个 lint 错误。已按实际语义修正原异常 cause、测试闭包和站点浏览器 API 限定，定向 lint 与 Recovery 三文件 9 项通过，完整检查继续。未有可比基线的项不标成无关。旧四拓扑完整 SLO FAIL 不删除、不降低阈值。后续新增测试和合同修补仍须重跑受影响检查，不能把本页当最终测试报告。

2026-10-23 后续：历史/迁移/saga独立review-2（61/61，三项P2闭合），作者9文件23项及仓外9个消费步骤通过。SDK19后续又发现 current tag/old schema pin 的P2，原215 PASS/2 FAIL保留；SDK20源码有限复核闭合，新tar已冻结并交peer复测。完整gate第4轮完成，10文件97失败、435文件2800通过、15文件30跳过；原始日志和全部失败清单保留。87项为普通Windows进程创建symlink的EPERM；管理员桥定向复测解决，余下preflight嵌套CLI路径重定向也已定位并以同摘要真实路径重测50/50。6项OpenCode缺失精确测试binary，按现有锁定脚本校验官方1.18.35与SRI后准备隔离fixture，3文件17项重测通过。另两项为测试期间DataAccess缓存跨代，两项为ledger形状/新增Recovery摘要的精确断言，均修复并定向重测。此轮不是稳定最终候选全gate PASS，完整检查仍需重跑。

peer Mac独立安装/双ABI及类型/Vite编译通过，但postbuild37项FAIL；早期构建原launcher又发现打包SDK的import.meta.url重定位导致schema ENOENT，peer在独占worktree修复，未交合格安装候选。两版preflight和13源文件指南已只读核验保全。J/P与旧full SLO FAIL保持，未启动真实模型或soak。

后续有限进展：A07 原 Personal→Execution 不可变技术引用及 schema5 迁移独立闭合，但普通 Runtime 尚未组合该 Original port；通用 grants 仍零、预算不抬高。A02 新 1.15 私有 source profile 作者候选正在做实际 tar/peer 验证，SDK23/N−1 原字节保留。A14 两项 model route/receiver guard P2 有限闭合，真实 Native catalogue collector 仍缺；默认 CLI 拒绝新模型调用，soak 未启动。所有 A 包继续进行，不以这些组件结果关闭整体。


2026-10-23 后续组件快照（SDK29 / Source8 作者候选）：合同1.17包0.1.0-local.29已封存到contract/1.17.0-candidate.3，manifest SHA256868b05169d7975f2742b769a71ea416764f49d3800fdb1a36b54a55ff3ead489，tar SHA256c4bfb6bc21b3904bc121396f0a75aaec6a5959fe734e11b044d076fba5624abd；47schema/99commands，schema/fixture与SDK28一致。SDK28修复类型依赖环，Source端HTTP/Host2内部binding索引已反映实际代码。实际正常隔离安装的tar validator99通过。12步当前Client/Connector/Web三入口/Gateway/Host/legacy作者构建通过，结果SHA256e5ce0eb72793ed969ace7d610cd891f76ba1df5b963e1c19a8d61ab9e9ec4f04；pnpm元数据预检FAIL保留，不能称完整gate或安装/真机通过。

普通PersonalExecutionRuntime已从同一Original PersonalDataAccess组合Source registry/key/use/policy/authorizer。Host真实mTLS POST /v1/execution/host/integration/memory-source逐次检查Host2/profile、证书与epoch、实际Execution actor/device/membership，并在最后同步写边界复核Original链接/授权/Recovery。Host原SQLite增加加密durable Source inbox、整页cursor事务、同ID冲突、ACK后私有体清除、expiry和tombstone优先；独立worker使用原mTLS会话，未知保留原ID，不用缓存证明越过一次失败的新检查。真实TLS/SQLite组件、合成Native/RA端口与原MCP4回归合计14文件44项通过；不是Native最终engine注入或完整Memory产品。

独立review/source7use5-sdk28-c4c57b46有限773项首末一致，summary SHA2568732bb0eb49a830718f89e79468071d5fca1dce04e78409e10016d66e7d48757，独立动态NOT_RUN。发现原Source最终guard漏Owner链接的P2；作者保留3个有效失败后补同步Original链接/Owner/原scope快照，并补Execution最终事务的3个有效竞态、Host删除优先的1个有效失败。新修复尚待独立复核，不把作者通过冒充P2独立闭合。

继续核实发现Owner链接撤销未入Recovery历史，实际Original SQLite旧备份可通过保留历史检查，原1 FAIL已保存。Source8/Use5前向迁移新增原链接的加密摘要伴随对象与既有immutable metadata事件，在同一Original事务提交；它不是独立许可。link/revoke提交后确认最新独立Recovery，未知保留原revision/待核水位。旧未锚定链接与密文/修订均保留，必须强认证显式重新关联，迁移不补造批准、不增加全局permission epoch。原Source7精确schema模块10文件已捕获，manifest SHA2562d8213dfed11e3808fde0b39e717265aa84d5412f86c34623d6f4e65f5f52e55；旧reader拒绝Source8。当前7文件32项、根类型有限通过，新增迁移/未知ACK边界仍在验证；升级、独立复核和真实远端检查尚未闭合。

Native公开事实已另行校验归档：native-sdk27-memory-v1共81文件5551783字节；native-compiler-original-v1共47文件4081667字节，后者intake SHA256662954fdd363190779a9a3900571afa5841a921fdeebfee1d931bafb36d3d7f0。原Native UI memory_operation与独立compiler有实际源事实；compilerGet1.18仍为双方草案，bodyless本地capture真实reservation仍在对端实现，不能预填schema/ID/revision或用cloud对象代替。完整lossless命令compiler、反向Memory/候选/遗忘UI、实际注入/旧context撤回与J/P仍未完成。模型0、联合0、soak NOT_STARTED；整体IN_PROGRESS。

2026-10-23 Source8 最后提交边界的有限闭合：source8-carrier-d61d3c97独立793项首末一致，summary SHA256fd5c2ac99bfb598bb523cd96fc9ee8fbbce9e1b764d09ea76a293b610795e14a。旧Owner链接P2 CLOSED_STATIC，并新发现末次Execution只读事务的Promise返回窗口与首离线carrier阻塞健康节点两项P2。作者在真实隔离SQLite/TLS中保留5个有效FAIL，再补原Execution同步readCurrent；与原async transact共用相同execute/domain sourcePlan，只允许readOnly，HTTP最后await后实际重验，再写原Source响应。缺少、async或thenable的同步保证拒绝输出。Host将单carrier identity/poll离线隔离，保留原请求ID/unknown；共享transport和SQLite完整性错误仍中止。作者4文件25项、后续3文件22项通过，不是Native实际授权或注入。

source8-final-fix-1a1f47d5独立30项首末一致、0 drift，summary SHA256a96fa9ee1196643df22d95d82d245829e5bd34c154e6c1f4020dc58ac0a41fce，report SHA256d0f7349814dce0dac8765c38e55fe4ff382221b0772defbecf38401afc07ce25；上述两P2均CLOSED_STATIC，无新确定P1/P2，独立动态全部NOT_RUN。此范围是SDK29/1.17的Source/Host有限边界，不包括Native最终writer、物理Recovery、整体验收或随后1.18。

Source8迁移作者2文件9项补测通过，原Source7精确10模块归档和旧链接强认证重关联规则保持。完整lint先4FAIL（控制字符检查、Node global2处、inline type）再修复通过，原失败保留，未禁规则或放宽输入。1.17实际SDK29的47schema/golden已按原tar复制成N−1归档，manifest SHA2566702e2154192fce402b1f8780c2a3fe16677e49bc48df673f7e77cba3879e8e9。

当前1.18 compilerGet/0.1.0-local.30仅作者源码：新增原Native签名compiler-state、真实compiler/Source/receiver修订、Source-own持久nonce前置、active/revoked严格边界及保守wall/monotonic验证；原1.17 decoder保持。为保留同checkout另一用户已授权真实Grok OAuth/工具流程，尚未重建共享protocol/generated或封SDK30 tar。Source新/已生成旧两代的预生成types FAIL明确保留，不能宣称完整types/gate通过。新compiler观察reader已写，Source原审批/持久challenge与完整产品接线、Native真实bodyless Capture共同wire仍未闭合；对端已报告原metadata-only reservation实际ID/revision/最终proposal事务，待公开事实包后核实，不以聊天草案预填对象。全部30个J/P仍NOT_RUN，模型0、联合0、72h未开始、整体IN_PROGRESS。

2026-10-23 SDK30/1.18后续快照：共享窗口协调后受控生成230schema/640outputs，原1.17独立严格archive保持；48个integration schema/100commands。正常隔离npm安装的1.18.0-candidate.1包0.1.0-local.30已封存，manifest SHA256a12162b4a77e9ccae10e0c6a31724a003dcf74ea8396bb5dc92f6f37d0747be2，tar SHA2569dc7a2470872b1d8fed2933feb0171c7b3c08254999883dc234793e8c7cc97d6，schema sha256:3b19deafd69d0b0d56aa7ecfac3255676f7e6a2017e06bd38dd5e2702da05256，fixtures sha256:d51b48a6a2b74b133df2be9e79c6401dac7c09c3da592d78d9cc10b227387467。实际tar validator100通过，已交Native独立消费；不含尚待事实编制的bodyless Capture wire。封包dirtyManifest是当时快照，最后两测试后续扩展有差额，不覆盖旧manifest冒充最新整体。根types、10文件64项有限组件及12步完整应用作者构建通过；后者result SHA2561ad8e29c28c7f9f9baaed34f8746c3bcc117a4f3eae01d1a7dddeb82e1b025c8，pnpm依赖元数据预检FAIL保留，不能称完整gate或可安装/平台/真实联合验收。

普通task最终写出补Original Owner链接/当前认证指纹检查，放在原Personal短事务内；缺少/async/thenable同步身份保证拒绝。原3FAIL和首次4FAIL均保留；4文件31项补测覆盖观察login退出后独立授权工作继续、链接撤销停止新写与迁移未知边界。新独立sdk30-original-identity-57d3eefd静态69项0drift（summary7e10597a435a0137a52f961911187f86f69a67e823f60cc75f9065434a8f75a2）又发现compiler返回可变state可延长expiry、operation最后existing await后漏Original身份重验两P2。作者分别保留2FAIL/3PASS和实际Original SQLite完整回执4FAIL，再捕获原stateDigest/expiry并在enqueue/existing/advance/submit/outbox返回边界重验同一原身份；7文件45项通过。有限sdk30-final-fix-711a8ebf静态23项0drift，summary SHA25660843447ea82684bceb21f5cd829b0237786cf8815755cb1971627da6558118d，两P2 CLOSED_STATIC，独立动态全部NOT_RUN，未扩大为Source/Native/整体授权闭合。

Native bodyless Capture原始公开包43文件5294423字节已验收，intake SHA256cf87de3a1d57df4b72464e295b67f54a90351e7941e89fcc28c1df11dd5a4e9a；真实reservation UUID/revision1/reserved与reservedProposalId不是已存在proposal，最终原SQLite事务消费revision2后才插pending proposal。未写对仓源码/DB、未共享依赖或原生产物；Source SDK接线仍未完成。Source8/Use5实际6个migrator12文件已另封，manifest dc1af6c36c5e002be38648211247f96ac624f40299a3cda2eab4503c94b26e9c，后续新schema不得静默回退。

联合核实敏感动作原来仅要求strongAuthRef非空，任意字符串可创建session.bind Original intent/Execution effect，1个有效FAIL已保留。Anyvia为全部14种类型要求的敏感动作补同步Original强认证端口、先于staging/effect/quota的默认拒绝，4文件13项有限通过；这只是临时fail-closed保护，不是完成WebAuthn逐命令主体/设备/用途/payload/expiry/一次消费，不把这些必需能力降级optional。Native也已保留真实缺项；后续必须接现有Original Personal WebAuthn、原Dispatch事务和真实Native handler后再解锁。完整Source compiler审批/持久nonce、lossless Memory、所有产品主旅程/平台/完整provider回归与全部30个J/P仍未完成。模型0、联合0、72h NOT_STARTED；整体IN_PROGRESS。
