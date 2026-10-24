# 历史回执与跨库 saga 迁移（2026-10-23）

后续实现记录：当前开发源码的 Execution schema 为 **6**；本页下方 schema 4 / SDK20 是保留的历史候选证据。SDK25 的冻结制品仍独立保存，当前 Host 安装/注册变更尚未发布新 SDK，不把历史 tar 当作这些新源码的安装证据。

## schema 5 → 6 与绑定注册

schema 6 将新 `anyvia.host.enrollment/2` 的主体绑定作为写者兼容边界。升级只在同一数据库事务内将版本从 5 改为 6，不修改节点、配对、许可、预算、密文或已有操作；不会给旧记录补写“已验证”标记。schema 5 的实际旧适配器拒绝打开 schema 6，包含其 `migrate:true` 路径。

新注册在首次发包前保存原 operationId、主体/authority ID 与 epoch、canonical payloadDigest、客户端生成的 code 及原截止时间。相同输入只返回原收据，重试不续期。Owner 批准与证书提交仍重新检查当前原主体及 authority。已有 host/1 原行为保留；未带验证标记的旧 enrollment/2 草稿及未知 major 禁止新的连接/恢复准入，保留其 journal、最小清理及原收据。界面明确显示需要重新批准，不能静默将草稿变成已授权节点。

迁移前先用原生命周期停止并 fence 旧 Gateway/Host 写者，保全两份业务库、私有配置、journal 和对应版本清单。SQLite 的版本迁移使用原 `IMMEDIATE` 事务；中断回滚后由同一新版本重新打开。PG 的 `executionUpgrade5To6('postgres')` 必须由原迁移角色在排除全部旧写者后，与前置迁移顺序在事务中执行；本次尚无真实 PG 迁移证据。

不能手改 schema 版本回退，也不能删除绑定标记、pending/unknown 或旧幂等行来运行旧二进制。需要回滚时保留新格式 reader 和最小收据通道，先 drain 并核实所有 unknown。恢复旧业务备份仍须通过独立 Recovery Authority 的最新恢复/撤权/删除水位；schema 6 标记本身不能证明“旧二进制配旧备份”安全，也不替代该检查。

有限作者证据：`host-enrollment-10-tests.log` 为 13 文件 43 项通过，类型检查通过。迁移测试实际消费升级前保留的 schema 5 编译模块（manifest SHA256 `2b307e56b1be6b00794473b39b93a1d153faab4e058d992a6476e5bd506e3f72`），检查升级中断、字段原样保留、旧写者拒绝、旧草稿拒绝及 schema 5 archive 导入 schema 6 后隔离/unknown。它是本次保留的旧模块，不是已签名旧产品发行版。独立静态复核与完整仓库 gate 正在进行，真实 Native/PG/设备/备份矩阵仍未通过。

本页描述开发中的 Anyvia 候选，整体仍 `IN_PROGRESS`。wire 合同为 `1.12.2`，SDK `0.1.0-local.20` 已冻结为 `contract/1.12.2-candidate.4`，尚未安装到完整产品主链。本页不代表 Native 联合验收、物理 UV、PG 实迁或 72 小时运行通过。

## 历史读取与当前准入

`@anyvia/contracts/integration` 保留当前严格 decoder，旧命令不能通过它，也不能取得新 ticket。`@anyvia/contracts/integration-history` 单独读取已知历史记录，不转换版本、namespace、payload、operationId 或 native IDs。其历史类型不能直接作为当前准入命令。

归档位于 `protocol/compatibility/integration/`，保留原冻结 schema、黄金向量和来源摘要。构建分别编译旧校验器，验证实际归档字节；不在运行时导入相邻仓库或 ignored 制品目录。

| 原版本 | 原 schemaDigest | 归档 manifest SHA256 |
| --- | --- | --- |
| 1.11.1 | `sha256:142d5c17deba352750d7a4cd9fdb60c836ed947cff926a2e9fea10b952991f1c` | `e3bc1712a8e20f730c4c18e9f89fd4c8d8e970d815ef4b206aede40a46f62eae` |
| 1.12.1 | `sha256:fd125079d5feb3c1f955701acc9217a1102b13785d0b0aba971ea20b6d5fa4c5` | `c3d4bdaf9e3d9e6d83e1f0a314707896b42843c80a053f50f3e210d6541333b1` |

历史 schema 的保留仅支持原回执、查询和 drain。1.12.1 已知的 Memory proof key 时间问题仍保留 FAIL；历史 decoder 不会授权新的高级 Memory 操作。未知版本或摘要拒绝，不回退到其他 decoder。

SDK19 的独立消费发现当前 tag 配旧 schema pin 仍能通过 history 的当前分支。该候选与两条原 FAIL 保留；SDK20 先匹配当前原 schema 摘要再调用未改动的当前 decoder。源码有限独立复核覆盖 182 条仅改 tag 的历史命令、4 条历史回执及未知 pin，均拒绝；原历史/current 正例仍通过。冻结 SDK20 manifest SHA256 `d119f700236472ff8d8980a6ec2c1c09e61389ffdc73ec345b53451e73892494`，tar SHA256 `662077b158451f5dda75ada6b832997dc8a4650299f167398d59930c9544f8bb`；实际 tar 与 peer 复核另行记录，不用源码结果替代。

## 三处持久边界

| 存储 | 新格式 | 迁移行为 |
| --- | --- | --- |
| Host 原 journal SQLite | integration journal 2 | 保留原密文、phase、回执、ACK、query identity；安装持久 writer guard，旧二进制缺少该函数时写入失败。旧命令只能查询，不恢复 handoff 资格 |
| 原 Execution | schema 4 | 一次事务将迁移前的 `integration_pending` effect 改为 `integration_unknown`，保留 operation、target、密文、额度与历史。旧 schema 适配器拒绝新版本 |
| 原 Personal | integration index 2 | 保留加密 service objects 和原操作索引；旧 `staged` 索引提升为 `execution_attempted` 安全边界。已知 header 在原库解密后分类，持久 cursor 轮询未决项；保留原身份，禁止删除或换用同一 operation |

这些索引、cursor 和 guards 都不授予执行或资料权限。所有新准入仍检查原 Personal 许可，Execution 仍是唯一 effect 权威。

普通个人 Runtime 在私有 SQLite 上随正常启动迁移，并保持现有 writer lease。迁移前通过原产品生命周期停止旧 Gateway/Host 写者，保全两份业务库、私有配置及原 journals。不同机器各自构建依赖；不复制 live DB、node_modules 或原生构建输出。

schema 3 保留原 pending→unknown 语义迁移；schema 4 新增按 node 持久查询游标和索引，一批跨三个状态合计不超过 128 条，轮询和重开后均可覆盖历史尾部。游标只是扫描进度，未决记录和额度不删除。schema 2/3 备份按原表集合读取，导入新 schema 后保持 quarantine。

PG 的对应 SQL 由 `executionUpgrade2To3('postgres')` 与 `executionUpgrade3To4('postgres')` 生成；应用账号不会自动执行 DDL。必须先用原 exclusive-handoff/writer-exclusion 流程 drain 并 fence 全部旧写者，再由原迁移角色在一个事务内应用。当前 PG 实际迁移和多机故障验收为 `NOT_RUN`，不能用 SQLite 结果代替。

## 跨库提交与恢复

首次创建操作时，原 Personal 先持久化 operationId、canonical input digest、scope、target 和完整命令。`beginExecution` 在同库事务内把 `staged` 改为 `execution_attempted`，然后才能进行一次跨库 enqueue。成功返回后仍查询原 Execution 证据，再确认原 effect 映射。

重试时，同输入使用原命令和回执；异输入冲突，新的 RPC request ID 或 deadline 不改变业务身份。已经 attempted、已经确认 effect，或迁移前来源不明的操作都只查询。旧 Execution 备份缺失原 effect、查询返回 null、提交 ACK 丢失或数据库 outcome 不明，都不恢复 enqueue 资格，也不更换 operation 重跑。

未决项和额度保留到原权威证据可对账。观察客户端关闭、MCP Task TTL/删除、业务列表分页或 journal 正文压缩，都不能删除这些幂等和不可重放边界。

## 旧凭据最小查询

Host 可以用原受保护 scoped key 尝试 `queryOperation`，包括已到期凭据和已保存的旧 epoch。tenant、actor、device、host、instance、connection 和 workspace 仍须匹配，不能查询未来 epoch；业务请求仍是原六个字段。新的 nonce/request ID 不改变 operationId/payloadDigest。

这条路径不能 probe、订阅、读 snapshot、发 command 或取得新 ticket。旧版本、旧 epoch 或到期凭据的结果只返回原 minimal receipt，保留 resultDigest、native IDs、费用与证据身份，移除 result/reason。最终权限仍由原 Native broker 决定；客户端不会绕过拒绝。

2026-10-23 peer 已明确一个限制：其旧 typed result 目前先按当前 decoder 构造，再最小化，因此部分旧结果仍可能被拒绝。该项保留未决，不将客户端 decoder 的成功当作 Native N−1 通过。peer 已另修复 receipt-only 查询刷新在线状态的问题，不能用这种查询宣布节点可执行。

## 恢复与回滚

迁移中断在事务内回滚，重新打开由同一版本继续；未知未来格式失败关闭。Host journal 的完成迁移后，旧 writer 不具备写入资格；Execution schema 4 也不能由旧适配器静默打开。不能手改版本号、把 attempted 改回 staged，或删除 unknown 来运行旧代码。

需要回退时先 drain 当前写者，保留当前新格式 reader 与最小收据通道。恢复业务备份后仍须验证独立 Recovery Authority 的最新撤权/删除 head；旧备份或离线状态不能重新获得执行资格。原 Personal 删除传播及旧业务库 head 拒绝的真实组件结果见 [复核闭合记录](review-closure.md)，不代表引擎旧上下文遗忘已完成。

## 当前证据与未完成项

作者定向检查为 8 文件 20 项、根类型与有限 lint 通过；包括原归档解码、真实 SQLite 重连、迁移中断、旧来源/缺失 Execution 行不重新 enqueue、旧 epoch/到期 key 只读查询。独立候选清单 `integration-history-review-1.json` SHA256 为 `22afa90bf1963d1ac0555f4e073519364f0f09636cae6af89b835305f707c22a`，59 文件。独立 review-1 复现三项 P2：撤权 staged 令整批 cursor 回滚、Execution 固定前 128 条导致尾部饥饿、历史最小 read 回执令 A2A 一直 working。原反例与 FAIL 保留；修复后的 review-2 独立闭合，61/61 始末匹配，清单 SHA256 `9b756ef1772d57d42b8b7cee197befd7b1a29b825a6eaecd61eaf324d2ea3696`。独立7文件15项、另A2A过滤1项通过，涵盖129条公平查询/并发CAS/实际重开及schema2/3/4归档；作者9文件23项与仓外SDK/Connector消费通过。原首次FAIL保留。

完整 gate、仓外 SDK/Connector/安装制品、PG、真实 Native N−1 和产品恢复旅程仍需完成。J01–J22/P01–P08 保持原分母和逐项状态，既有 full SLO FAIL 保留；真实 soak 仍 `NOT_STARTED`。

## Source6 / Use4 原始请求日志（13:10 组件快照）

私有 Source/2 原始 Native 签名请求保存为可撤销缓存，业务身份增加明确的 Source authority。不同 authority 可为一个 Native use 分别保留自己的原授权投影；旧 unscoped 收据仍阻止同一业务身份族重新准入。状态挑战只从原日志取得已接受请求与响应，不能接受调用者补交历史请求。

前向迁移只更换版本 fence，保留原 SQL 额度、context 链、密文和 recovery outbox 字节。旧 minimal 收据缺失原请求时保持缺失；只能最小查询及 unknown 对账，不补造请求、不退款、不续期。原资料撤销/遗忘在同一事务清除请求和响应缓存，保留 digest、业务身份与已占额度。Source5 及更早运行时不能打开 Source6，需 drain 当前写者并保留匹配 reader，不能手改版本回退。

捕获的原 Source5/Use3 schema 模块 manifest SHA256 为 `73c28cbdf483a22f36efa8ae8b46b4d1f48ab5838690e15e2d32699e2cc75a86`，位置为 `tests/fixtures/migrations/original-memory-source5-use3/`；这不是旧完整产品。作者 `memory-source6-3-tests.log` 8文件35项和 `memory-source6-4-types.log` 通过，包括中断回滚、重复、实际旧 migrator 拒绝新版本、半迁移/未知版本/弱 guard 拒绝及已有业务字节保持。首轮非法 challenge 测试夹具失败保留。独立静态复核范围46文件、scope SHA256 `9c0810b56aa6882457c482ff7e95f2912ec425e4ca98cc9a7c009a294c705286` 正在复核；生产 Source 服务、完整 compiler、Native writer 和联合验收均未完成。

## Source7 / Use5 状态挑战日志与前向 fence（2026-10-23 组件候选）

原 use 密文对象保存每次 fresh status 的原始 Native 请求、原签名响应和最小 digest 收据；同一 request ID 异输入冲突，同输入返回原响应，不续期、不再次扣资料额度。原 context 撤销/遗忘在同一事务清除主请求、主响应及全部嵌套 status/proof 缓存，保留不可重放身份、digest 和未知额度。Source request ID 不能经换 useOperationId 取得第二次准入。

Source6/Use4 的精确旧 schema 模块保存在 tests/fixtures/migrations/original-memory-source6-use4/，manifest SHA256245514c015cd61676d8fff7bb467e8d0bd2036dec37460becdb15bd4cf22a8b2；仅为原schema模块，不是旧完整产品。升级以同一外事务把Source6/Use4推进到Source7/Use5，不重写原密文、accounting、context链、recovery outbox或unknown收据。中断整体回滚后重复进入原迁移；半fence、未知版本、弱化retain guard保持失败，不补造数据。原Source6运行时拒绝Source7；必须drain旧写者、保留当前journal及匹配reader，不能手改version降级。历史已重复的请求身份保持原收据并fail closed，须按原Native/Source证据核对，不能换业务ID重跑或删除未知边界。

作者memory-source7-6-tests-fixed.log为13文件62项有限通过，包含捕获的真实旧migrator拒绝新版本；不是物理断电、生产数据库升级或联合通过。新Source服务与迁移尚待单独独立复核；旧Source6静态报告只保留历史范围。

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
