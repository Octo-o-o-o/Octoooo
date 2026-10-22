# 多设备／云执行完整补充实施 Prompt

检查日期：2026-10-18。目标仓库：`/Users/wangyixiao/WorkSpace/Octoooo`。

本文件是对原始任务、本会话保留的源码／执行记录／机器可读证据及当前 main 的补充检查和下一会话实施交接。本轮仅检查、编写本文件，没有重新运行压测或完整门禁，也不构成独立验收。下文由新会话执行；本文件没有把计划写成已实现。

## 1. 新会话任务与授权

请在上述仓库连续完成原始已授权的全部本地范围。先读本文件，再结合：

- `docs/plan/2026-10-13-multi-device-cloud-CONTINUE.md`：原始续做要求，过时环境事实以本次实查更新。
- `docs/plan/2026-10-12-multi-device-agent-cloud-IMPL-PROMPT.md`：I0–I8、全部本地实施、门禁、恢复及交付定义。
- `docs/plan/2026-10-11-multi-device-agent-cloud-architecture.md`：权威语义、不变量、§13 A01–A31及SLO正本。
- `docs/review/2026-10-12-multi-device-cloud-execution.md`：历史实施、失败、回退、最新E8证据位置；按章节日期和候选区分，不将旧结论视作当前通过。
- 当前 `AGENTS.md`、`CONTRIBUTING.md`、`package.json`、实际 workflows，以及 `docs/multi-device-cloud-operations.md` / `docs/multi-device-cloud-usage.md`。

优先修复证据判定和请求关联缺口，利用可复现对照定位完整负载剩余瓶颈，再做最小修复、复验四拓扑；同时补齐原任务其余本地缺口、完整适用门禁、当前制品和使用文档。不得把目标缩成只调SLO或只跑已有13项检查。

普通施工在当前会话直接完成，不外派，不建立额外监督流程账本，不逐阶段询问继续。保护用户及其他专项改动；禁止 reset/clean/stash 覆盖已有工作。**不提交、不推送、不合并远端PR、不部署、不触发远端Actions、不全局安装、不修改日用实例、不使用真实付费资源。** 过去“三轮后推送合并”的授权不是本次授权，以后续明确的暂不提交推送为准。只用本任务隔离本地基础设施、合成身份和合成provider。缺外部条件只阻断对应验收，继续其他本地工作。

## 2. 本次检查确认的基线与差异

开始检查时工作树干净，分支 `main`，HEAD 为 `a486527a55188cb7c5e98c7d1e3fdb5c9a70b741`，缓存 `origin/main` 相同；未实时访问远端确认。新会话重新检查 HEAD、dirty、进程和资源，保留后来新增工作，不为复现历史强行 checkout 到旧提交。本文件落盘后会新增一份未提交文档，必须保留。

`a486527a` 同时包含前序多设备改动、ACK顺序回归及另一专项的本地内存检索工作。不得整体回滚、重置lockfile或删除其他专项文件。历史E8的 `7fd9c37e` + dirty21 已整合，不能要求恢复成旧dirty状态。

已逐文件对照E8 `source-final.json` 的21项：当前18项SHA一致，变化为 `docs/README.md`、`scripts/multi-device-load-http-surface.ts`、`tests/multi-device-load-diagnostics.test.ts`。这仅证明清单内对应关系，不证明整个源码、锁文件、依赖、构建制品和环境未变。PG adapter当前仍匹配E8 SHA `cb6e42d2eed7dfbf07a2553fc42d503e64cd1bf2f5e859f4a8de943d34c458ca`。新增 `tests/multi-device-receipt-ack-order.test.ts` 证明业务终局与Host收到ACK有独立时序，不能冒充完整负载修复。

本机检查工具：Node22.23.2，Python3.12.14；仓库固定 pnpm11.20.0。路径见第8节，下一会话重新核验。提交消息中的“gate 2603通过/59跳过”不是本轮重验；不能覆盖E8全负载FAIL或当前完整门禁未验。

## 3. 已发现缺口与处理优先级

| 编号 | 检查发现及证据 | 下一步完成标准 |
| --- | --- | --- |
| G01/P0 | `scripts/test-multi-device-load.ts` 的 `recordError` 只保存前200条，warmup/final依赖截断数组判断expected；存在尾部异常漏判风险，尚未证明实际误报PASS | 全量计数与有限样例分离；unexpected/unknown/overflow影响判定；撤权预期分类使用原身份和提交时间；补>200条及迟到异常测试 |
| G02/P0 | `scripts/multi-device-load-client.ts` 超时Error缺稳定code，失败IPC丢原client_request_id、tenant及时间；父进程仅记code | 从发起前固定原ID，贯通服务端／effect／终局；保留安全错误码、阶段、elapsed、时间和窗口；超时用原ID只读核对，绝不重发副作用 |
| G03/P0 | 当前 `diagnosticOnly` 仅由wait-profile和HTTP诊断决定；sql/resource诊断参数需审查，不能仅靠命令习惯区分 | 所有新增或既有诊断模式显式标记、排除正式验收；缺样、观察溢出、子进程失败和profile开启都有判定负例；不得把工具PARTIAL直接翻译成总体PASS |
| G04/P0 | 最新正式四组均FAIL；原链排队/客户端持锁已证明局部影响，主导瓶颈仍未闭合 | 对同输入、同限额、同候选的可复现对照给出排除链及最小修复；最终同候选四拓扑、五窗口全部达到原门槛 |
| G05/P0 | E8组合诊断7000任务处1条原effect过期，9个append ACK缺失，后续故障覆盖未执行 | 追完整issue→COMMIT→poll→apply→Host链；不能延长TTL或重签已消费effect；验证过期、unknown及安全恢复负例 |
| G06/P1 | 历史存在浏览器终局Paint缺样，最近正式全样本不证明竞态已消失 | stop/drain/冻结/迟到/重复/丢失Mark回归，同一原cohort全部核对；缺样仍FAIL，不追加强制paint或放宽排空时间 |
| G07/P1 | 原A01–A31有历史acceptance-map，E8的13检查未覆盖全部平台／安装／子场景当前证据 | 逐子场景核源码和有效证据，补可运行本地正负向量；真实外部矩阵单列，不把“有测试文件”当通过 |
| G08/P1 | 新main改变源码及依赖范围；E8源码/制品/门禁绑定是历史记录 | 冻结新候选完整指纹，最终适用门禁、制品、运行环境重新绑定；skip逐项解释，后续变更按影响重验 |
| G09/P1 | 关键分析/观察/压缩工具留在仓库外，含旧路径、旧计数/标签假设 | 复核后将必要的最小可复用诊断/分析入口纳入仓库并测试；保留有界输出、版本、输入校验、异常终态，不复制全部历史 |
| G10/P1 | 文档最新段仍沿用旧HEAD/未提交状态，原全范围收尾滞后 | 保留历史事实，更新当前入口与最新状态，补实际用户流程／unknown恢复／本地安装和限制，不能覆盖旧FAIL |

G01/G02是源码可见缺口；G03是需修正或证伪的验收边界风险；G04–G06由运行证据支持；G07/G08不意味着所有能力未实现，而是不能从旧测试数量推导当前完整验收。先核实再改，避免重复实现。

## 4. 必须承接的证据和已证实边界

E8证据根（实际存在，父目录本轮检查可写）：
`/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261017/wal-dominance-20261016T161249Z`

优先只读这些小文件：`evidence-summary.json`、`current-validation.json`、`source-final.json`、`artifact-final.json`、`required-final-results.json`、`formal-four-checks.json`及其results、`final-dominance-proof.json`、`final-terminal-chain-proof.json`、`retained-wal-journal-differential.json`、`stall-classification.json`、`resource-after-delivery.json`。四组原始 `current-*-full/results.json` / `environment.json` 是逐窗口结论来源；失败诊断在 `candidate-sync-browser-profile`。需要旧长停顿才读取E7根：
`/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261016/browser-backlog-20261016T134444Z`。

路径缺失则核现有索引和恢复材料，只恢复必要小证据；不重建清理过的历史checkout、node_modules、journals或容器。日期、目录名和业务时间戳存在差异，保留原始值，不按目录名推断真实先后。

### 4.1 最近正式结果：四组均FAIL

每组完成11000任务、220000持久事件/ACK和5窗口；两组浏览器各11000原cohort nativePaint，最终无丢失；两组同步全表及tenant_guard/clockfloor收敛通过。这些是覆盖/一致性结果，不能抵消SLO超标。下表取E8正式结果，单位ms；不是新HEAD重验结果。

| 拓扑 | 关键失败窗口 | L1 p95 / p99 | placement p95 | HTTP receipt p95 | nativePaint p95 |
| --- | --- | --- | --- | --- | --- |
| 主库 | 预热 | 497.65 / 607.55 | 1585.65 | 1923.36 | 不适用 |
| 同步备库 | 故障 | 2800.64 / 3207.79 | 3534.73 | 1179.65 | 不适用 |
| 单浏览器 | 预热 | 614.02 / 850.96 | 3225.09 | 2342.31 | 2579.85 |
| 单浏览器 | 稳态1 | 586.23 / 885.16 | 2589.94 | 3588.51 | 3649.05 |
| 组合 | 稳态1 | 2874.66 / 3840.03 | 24048.56 | 7879.55 | 7383.01 |
| 组合 | 故障 | 536.93 / 885.37 | 1861.75 | 2308.58 | 2357.03 |

同步组所有5窗口失败，浏览器组所有5窗口失败，组合仅预热通过，主库仅预热失败。新会话不能仅沿用用户更早提及的“同步稳态3”而忽略最新四组退化。逐窗口完整值读取原JSON。

### 4.2 已证明与仍未知

1. 固定只读group的持锁：四对交叉顺序真实同步PG对照，将已完成SQL响应人为延迟500ms，旧writer等524–532ms，修复后6.83–8.88ms、reader回调尚未完成时writer已提交；读快照仍revision1，writer为2，独立tenant进展、全表收敛成立。保留仅全readOnly、无idsFrom的group同wire COMMIT+unlock，SQL失败rollback后原savepoint回退，失联CommitUnknown保原ID并弃连接；禁止推广成所有业务final-write或依赖图同wire。
2. WAL方法四对对照没有稳定收益，负载约1.1CPU且重复可压缩payload，不能代表完整8–10.5CPU负载；不采用open_datasync，不用空闲pg_test_fsync宣称修复。
3. E7旧长停顿：36.64s采样间隔中108次WAL sync累计30.925s，随后10.862s中94次累计10.297s；同段Host SQLite FULL提交毫秒级，checkpoint计数无增。旧PG原生CPU采样缺失，因此I/O长等待与CPU调度停顿仍不能可靠区分。
4. E8组合诊断：7000任务中6999终局、139991 ACK，1 effect维持dispatching/authorized。原effect `359d9307-831b-4f1e-bcfd-341427b3b453`，issue→授权返回2257ms，返回→第一次poll4001ms，poll→apply3957ms，之后返回/Host约42/1ms；首次PG业务时钟已超过原10秒ticket期限116ms。不可把它写成“Host journal慢”或靠延长TTL修复。
5. 上述新失败10.258s范围有62原生帧、33backend，约10.491CPU核占用，无throttle/OOM，943次WAL sync累计4.646s、write2.444s，最长PG采样空档1.796s。它与旧30秒WAL停顿不是同一已证明根因。CPU累计/等待采样不是某条请求耗时分解，多backend重叠不能直接相加。
6. Profile前后波动很大：诊断单浏览器曾五窗口满足阈值，随后正式仍失败。相邻before/after、pool waiting=0、单个p95改善都不是充分因果证明。

保留已验证的CHECK解析优化、固定只读singleton/group收尾、原scope时钟、Host有界pump、post-COMMIT wake、prepared plan及冷PREPARE失败弃连接。历史失败试验包括任意dependent-read提前解锁、业务final-write同wire、扩大Hub pump、减少authority/metadata/background额度、commit_delay1000us等；先读处置，新证据不足不重复盲调。

## 5. 连续实施顺序及验收

### S0：恢复当前事实和工具

记录本轮实际HEAD/分支/dirty及涉及文件SHA、lockfile、工具版本、现有活动runner及资源、磁盘可用量。不得从其他会话的“已结束”推断现在无进程。未知终态先接回原runner，不重复启动。仓库外创建唯一0700证据根，资源标签绑定该根；不得覆盖E8输出。

依赖已具备就复用；缺项按锁文件恢复、生成合同/编译，再跑受影响的最小前提检查。不要反复离线安装导致Corepack联网重试；不改锁文件来迁就环境。隔离合成配置，拒绝继承日用.env及provider密钥，不运行env:init。`r6-isolated.py`只过滤部分环境，不是完整凭据沙箱，要核对实际env allowlist。需要本地OpenCode/OpenClaw测试fixture时按CONTRIBUTING现有prepare脚本，OpenClaw独立运行时不替换项目Node。

### S1：先让失败证据可靠

- 修G01/G02并补行为测试：200条expected之后unexpected、迟到撤权分类、未知错误、子进程退出/IPC丢失、超时后原请求已经提交、缺终局样本、记录溢出、诊断模式误用。总量/分类不能靠有限示例数组；限制原始例子大小，计数完整。不能通过把未知异常归expected变绿。
- 请求从offered前固定原client_request_id，记录tenant/window/seq/计划到达时间/实际发起/完成/稳定错误码。服务端原请求关联task/placement/effect/receipt，验证1:1及重复；不记录正文、cookie、签名票据或secret。
- 所有阈值/完整性判定保存机器可读状态；区分FAIL、NOT_RUN、BLOCKED、DIAGNOSTIC_COMPLETE、局部PASS。formal运行启用任何诊断标志必须拒绝或明确诊断，不得获得正式验收结论。
- offered、accepted、unknown、rejected、原ID只读查证数量闭合；查证迟到成功不能从L1延迟/失败统计中删除，也不新增ID重试。warmup和后续原cohort保留。

### S2：可复现地拆分主导关系

先写小型假设表（同一证据报告内，不新建流程账本）：假设、已有证据、反例、需测的原请求阶段、对照因素、停止/采信条件。优先解决组合ticket耗尽及单浏览器预热积压，同时观察主库/同步组退化。

对代表性慢请求以原ID重建：客户端计划到达→实际发起→服务端接收→准入等待→pool借出→跨副本tenant/advisory等待→SQL执行→同步提交/WAL→COMMIT响应→客户端解码/事件循环→scheduler通知或扫描→首prepare→原授权issue/COMMIT→Host poll/业务apply→journal FULL→原ACK→HTTP投影/nativePaint。标出同机单调时钟与墙钟的转换和误差，不把不同epoch时间直接相减。缺阶段明确unknown，别用总p95差作阶段耗时。

同seed、同连接/任务/历史数据/安全参数/PG镜像/限额/构建制品做有界配对对照，一次仅变一个因素，必要时倒序交叉以排除热身和系统漂移。保留基线失败与修复候选；完整负载对照必须保留相同offered曲线，不能只比较平均吞吐。记录宿主压力、Docker分配、PG进程CPU/调度、WAL sync/write计数及耗时、checkpoint、主备同步等待、Node事件循环和SQLite FULL时间。有权限能力时增加有界本地原生采样；缺该能力只标未知，不安装全局工具或扩额。

观察器必须限频、限量、注明丢样，验证observer开/关扰动。HTTP-only Surface只能分离浏览器成本，微基准只能证局部机制，均不替代正式浏览器验收。辨别：排队是先因还是PG变慢后的放大；ClientRead持锁发生在SQL已完成还是业务回调；WAL壁钟包含多少未调度时间；长期停顿是否checkpoint、设备fsync或同步备库，而不是只看CPU占用推论。

每个对照产出参数、源码/制品指纹、实际argv/env、逐窗口计数/阈值、原ID示例和排除依据。连续重跑不能增加信息时停止同一种试验，改做缺失观测或其他本地缺口，不能“多跑到绿”。

### S3：最小修复及语义回归

只有对照支持后才修改主导路径，优先减少安全边界内多余往返/持锁/工作量，或修正调度公平及唤醒，不先调大pool、超时、票据或资源。每个修复需前失败后改善及反例。保留原RLS、同步提交、时钟floor、事务原子性、只读快照、original ID、预算、checkout、fence、unknown不重放。

重点核ticket issue早于可用交付的长等待：避免无效积压需发生在仍允许的原链阶段，不将L3后effect退回queued、不自动重签或复用槽。已过期/交付不明仍按原证据核对，可靠not_executed只能终结对应effect，后续必须符合当前授权和原session粘性。产品UI要如实显示卡住/unknown及可用恢复动作，不能用“重试”按钮绕过原链。

保留ACK顺序回归；补真正覆盖修复的跨副本、丢COMMIT响应、SQL失败回退、tenant并发隔离、只读拒写、撤权/过期、准备新鲜性、终局Paint drain等负例。测试不能只镜像实现或断言新参数。

### S4：同候选正式四拓扑

先完成受影响回归与一次完整build，固定候选指纹后串行运行第8节四拓扑。诊断profile全部关闭；观察结果逐窗口记录，旧PASS不覆盖新FAIL。每组完整覆盖warmup/3稳态/故障，100 reconnect、100 revoke，browser real nativePaint原cohort，sync逐表收敛；某组失败保留并继续其余安全可运行组。不得因为早期退出省略后续NOT_RUN；需要补故障覆盖可以单独诊断，但不能替代完整同链正式复验。

本地全负载通过只表示此候选此环境下原门槛通过，不等于真实provider、生产、区域恢复或月度SLO。所有组通过之前，不称SLO已完成。

### S5：补完整范围、最终门禁与制品

依第6节逐子场景映射实际实现和证据，补齐本地可执行项，不被SLO循环无限挤占。对确实不可本地执行的真实OS/provider/IaaS、签名、公网及长稳条件逐项列出缺什么、已完成什么、恢复验收入口，不能整类笼统跳过可测负例。

最终按第8节运行一次完整适用门禁；影响相关阶段的后续改动重跑对应项并更新指纹。用当前源码构建受影响Host/安装器/桌面候选及合同，验证消费者兼容、隔离安装/升级/drain/卸载与保留ledger。更新当前文档入口、操作说明及原执行记录的追加章节，保留全部历史FAIL和局部PASS。结果必须拆源码、制品、实际本地运行、真实设备/provider、远端CI、签名/发布；不能将63个旧skip复制为当前已解释。

## 6. 全范围补齐矩阵

以下直接承接正本A01–A31，不能以摘要删掉子条件。新会话对每个子场景建证据映射（可用单个acceptance-map.json，不是流程账本）：规范锚点、实现文件、实际测试入口/参数、候选SHA、输入/预期/实得、证据链接、状态和外部前提。不能一行只有“已有test”。先查旧映射再增补，避免重做已覆盖代码。

| ID | 场景／注入 | 必须达到的结果 |
| --- | --- | --- |
| A01 | Mac、Windows、Linux各真实安装Host，包含原生路径／服务／权限差异 | 出站配对、升级、drain、卸载恢复分别通过；不能用Linux容器代验Windows或Mac |
| A02 | 三种OS两两跨节点，至少两个不同真实控制provider | create、append、真实输出、lookup与失败核对成功；同品牌多实例及mock不能代替第二provider |
| A03 | 公网/NAT、HTTP CONNECT、WSS被阻断后长轮询 | 同一任务／授权／receipt语义；边缘无公网监听；TLS不降级 |
| A04 | 断网、Wi-Fi切换、睡眠、唤醒、重启 | 旧会话原节点粘性；断网不新授权；恢复不重复handoff |
| A05 | 重复、乱序、ACK丢失、部分帧、旧socket迟到 | 同effect只进入一次本地handoff；cursor不跳洞；旧socket无控制权 |
| A06 | 在L1–L5每一窗口强制退出Gateway／Host | 按§7表收敛，无法证明则unknown；预算与锁不错误释放 增加fsync阻塞跨越10秒期限、SDK透明重试注入；过期不得进入真实I/O。 |
| A07 | create成功但回执丢失、native历史截断、lookup=null | create接受但回执丢失时，不重建会话、不跨机重跑，不把空查询当作未执行证明。create已可靠落库且append尚未取得L3授权时，输入保持queued并等待独立授权；append已取得L3但未核实交付时，按dispatching／unknown及相应恢复规则核对，不退回queued重发。可靠not_executed只终结该effect，后续由原链按当前授权决定，不复用已消费槽，仍受原session粘性约束。 |
| A08 | 两个scheduler／双hub／旧worker失联后返回 | placement、预算、checkout、effect唯一；fence拒绝新旧重复执行 |
| A09 | 新旧Gateway二进制同时启动、旧非参与writer、SQLite文件替换 | 启动／切权被拒或保持隔离，不能仅凭新锁可取得宣布安全 |
| A10 | pending、L3前后、received、native accepted各时刻撤权 | L3前拒绝；之后如已交付准确显示边界；无新许可，历史证据仍能核对 正文禁止重传时发非执行空洞标记；不得当作终局或释放依据。 |
| A11 | 真实原生审批、两设备相反决定、旧卡片、过期、已取消请求 | 精确请求匹配、一次CAS；allow_once不升为永久允许；记录与native确认分列 |
| A12 | Agent伪造“用户已同意”、observer冒充control、node自授权限 | 全部拒绝，保留审计；不因模型置信度改变 |
| A13 | 跨tenant IDs、sourceIdentity混淆、同名native session | 查询／写入／订阅／产物／错误响应均不泄漏或越权 |
| A14 | PG连接池重复复用、回滚、缺tenant、应用角色绕RLS尝试 | 无租户串数据；角色无owner/BYPASSRLS；FK同tenant |
| A15 | 本人多设备续问及团队共享／撤销 | 新授权下正确可见；历史device-private不自动公开；迟到结果不复活缓存 覆盖私有来源进入共享回调及事后扩大共享；读取权不代替披露同意。 |
| A16 | 热门租户洪峰、长任务、大资源任务、持续高优先级输入 | DRR与老化生效，backfill有界；审批／receipt不饿死；不超配 |
| A17 | CPU/RAM/GPU/进程/磁盘/带宽超限，Host和VM控制器故障 | 实际强制边界有效，含runtime开销；不可强制的profile拒绝相应硬约束 任务UID尝试读改Host journal/密钥、ptrace及控制旧writer均被拒。 |
| A18 | 价格缺失、usage迟到、内部调用不受控、429／余额不足 | unknown/partial正确；不伪造零费、不越硬预算、不擅自付费fallback |
| A19 | DAG有环、越深／越宽、子任务无限生成、前驱unknown | 超限准入失败；后继blocked；root调用／预算不被分拆绕过 前驱产物的来源披露范围约束后继收件人及执行信任域。 |
| A20 | dirty checkout、并发人工编辑、symlink/junction/hardlink/解压炸弹 | 强保全模式须保全原改动；注入复核与实际write之间的人工编辑，无可靠排他或全部参与者共同的原子比较写协议时，只交付patch、不自动回写。原目录共享写须明确标为尽力模式，并拒绝无损并发保全硬约束，不得将其记录为强保全通过。两种模式分别验证授权root边界、路径逃逸防护及适用的内容完整性要求。 |
| A21 | 产物分块丢失／哈希错误／权限撤销／对象写成而DB失败 | 不发布残缺内容；孤儿可清理；撤权后下载拒绝 混合私有来源的产物提交和下载重新核披露交集，不凭LLM脱敏扩权。 |
| A22 | journal满、增量cursor过期、墓碑冷存、旧请求重放 | 停止新准入或重建投影；不得删去重记录后重执行 |
| A23 | DB主故障、同步备库失效、双主、通知全部丢失 | 单写主、已提交意图可找回、通知不决定业务存在；unsafe模式停止授权 |
| A24 | 恢复撤权前备份、缺恢复锚点、旧issuer仍可签名 | 执行保持隔离；旧grant/permit不复活；换根也不伪称旧native已停 锚点在但成员移除历史缺失、被移除owner新OIDC登录时仍不能恢复旧角色。 |
| A25 | SQLite↔PG迁移／迁出后故障切回 | 同一时期仅一写权威，原ID／unknown／预算／修订不丢、不重复派发 目标无原云账号清理权限时，不能仅凭导入义务记录完成切权。 |
| A26 | 托管VM创建响应丢失、Agent逃逸尝试、超时回收、跨租户卷 | 不重复创建收费资源；隔离成立；卷／凭据不复用泄漏；停止证据准确 覆盖首次尚无Host的置备、分操作幂等、退出/锁vault/预算耗尽后的受限清理及资源ID重用。 |
| A27 | 签名错误／被撤销旧包／不兼容schema升级／回滚 | 拒绝不可信制品；保留账本，不杀用户无关进程 |
| A28 | 内容删除、备份过期、导出再导入、用户注销 | 访问及时撤销；数据生命周期可核对；旧pending／grant不恢复执行 删除后恢复旧备份并签发新grant，旧内容仍不可见；删除水位缺失则隔离。 |
| A29 | 两tenant/vault并发解锁、时钟作用域、旧owner迁移、密钥轮换 | 解锁/密钥/搜索缓存不串租户；旧AEAD可验证；所有者不能只改标签转移 |
| A30 | 邀请冒用、刷新令牌重放、退出组织、旧本机Owner接口从公网访问 | 身份绑定正确；撤销生效；不存在全租户Owner token或本机解锁接口公网旁路 恢复主体独立于旧owner/部署管理员，不自动取得正文访问。 |
| A31 | PG序号先分配后乱序提交、跨权限cursor、通知丢失 | 连续游标不漏事件；授权变化后快照重建；通知丢失不丢业务 快照正文/水位间并发提交、分页期间撤权、双节点同类型stream及不可见事件均不漏/串流。 |

证据适用范围：

- I0/I1：当前依赖、合同/身份、生成产物、兼容与迁移约束；不能依靠旧构建目录。
- I2–I5：真实本地SQLite/PG、RLS、Host journal、TLS/WSS、故障注入、HA、调度和原链是本地可执行；实际OS差异及公网网络另列。
- I6：公平/DAG/协作/审批匹配/文件/托管生命周期的本地逻辑与产品UI必须完善；真实provider批准/输出与云API效果需要单独条件。没有真实资源不能删掉本地拒绝/unknown/清理义务负例。
- I7：四拓扑SLO、恢复/迁移、本地安全边界需当前证据；真实三OS两两跨机、两个不同provider、真实审批、公网/企业代理、真实GPU/带宽/IaaS/incarnation/止费权限、独立不可回退authority、区域灾难、真实72小时及月度窗口继续按证据标NOT_RUN/BLOCKED。不要为这份prompt擅自启用外部资源。
- I8：退役旧写入口、当前合同消费、文档/发行候选和隔离安装验收可本地继续；正式签名/公证/发布分别未授权。Mac本地test-key服务验证不等于全OS正式安装通过。

Actions预算限制单列为外部CI阻断，不触发重跑、不增加预算、不以本地PASS改写远端FAIL/未运行。若没有新查询，保留“先前预算阻断，当前未重新核验”，不能声称实时状态。

## 7. 冻结性能与安全合同

- 100tenant、10000实际本地TLS/WSS连接、100万历史任务、100任务/秒、20持久事件/任务（2000/s）。不能用纯内存模拟替代原事务。
- 4 Gateway，各pool32、合计128；PG17.11、max_connections180、shared_buffers512MB、max_wal_size4GB、checkpoint_completion_target0.9。fsync、synchronous_commit、full_page_writes、autovacuum开启。同步模式保持真实streaming standby和同步持久性。
- warmup10s=1000任务/20000事件；3×30s稳态各3000/60000；故障10s=1000/20000。总11000/220000，5窗口各自判断，包含预热；原工具还有更强的总量/最大值检查一并保留。
- 每窗口L1 p95≤300ms/p99≤1000ms，首次prepare到合法Host的placement p95≤1000ms，receipt p95≤2000ms；browser同时要求nativePaint p95≤2000ms。不得把placement COMMIT替换首次prepare端点。
- receipt起点保留在Host终局journal FULL提交之前，含fsync；不是只量HTTP GET。browser为100个实际编译产品tab、每tenant1000初始投影，最终11000原任务nativePaint完整无丢失；不得以HTTP-only替代。
- 100重连p95≤75s，100活连接撤权清退p95≤2s，原工具更强max检查不删。独立Docker Unix暂停原PG约500ms，保存实际持续时间。同步各表/tenant_guard/clockfloor原记录完整收敛。
- 不增ticket10s/prepare5s、不增排空限制掩盖终局缺样、不延长窗口摊薄尖峰、不删unknown/outlier、不减连接/任务/历史量、不关闭耐久性、不重试副作用刷成功、不新增真实付费或擅扩资源。

## 8. 实际命令与环境

以下cwd均为 `/Users/wangyixiao/WorkSpace/Octoooo`（平台项另注）。新会话先核路径和版本，不要求照抄不存在工具。命令逐项由有界runner执行并保存日志/exit/child结果，**不把整段复制成一个无恢复的长shell**。

```sh
export PATH="/opt/homebrew/opt/node@22/bin:/Users/wangyixiao/.local/bin:$PATH"
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers"
export CI=true
# MD_EVIDENCE由本轮创建的唯一0700仓库外绝对目录提供，不能指向旧证据根。
# 不设置/复用HOME、CODEX_HOME；测试自己的home使用其专用参数或专用变量。
```

记录实际allowlist env名称和值（secret不输出）；排除个人服务配置/provider凭据。项目锁定运行时和包管理器以当前文件为准。必要的依赖恢复是 `pnpm install --frozen-lockfile`；生成/编译为 `pnpm build`。已有依赖/浏览器不重装；确实缺Chromium才按CONTRIBUTING用项目私有browser目录准备，不装全局依赖。

### 8.1 当前13项本地门禁

下列argv由保留 `required-checks.json` 核实；用r6隔离包装，每条输出到新证据子目录。timeout指父runner硬上限秒，不是允许放宽内部SLO。一般项输出日志由runner重定向到证据根。

| 名称 | 父timeout(s) | 实际命令 |
| --- | --- | --- |
| current-required-gate-full | 2700 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /Users/wangyixiao/.local/bin/pnpm gate:full` |
| current-required-api-index | 120 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /Users/wangyixiao/.local/bin/pnpm check:api-index` |
| current-required-conformance | 480 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-conformance.ts --output "${MD_EVIDENCE}/current-required-conformance" --seed 20261015 --timeout-seconds 420 --postgres` |
| current-required-ha | 360 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-ha.ts --output "${MD_EVIDENCE}/current-required-ha" --seed 20261015 --timeout-seconds 300` |
| current-required-migration | 300 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-migration.ts --output "${MD_EVIDENCE}/current-required-migration" --seed 20261015 --timeout-seconds 240` |
| current-required-crash | 300 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-crash.ts --output "${MD_EVIDENCE}/current-required-crash" --seed 20261015 --timeout-seconds 240` |
| current-required-resources | 240 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-resource-lifecycle.ts --output "${MD_EVIDENCE}/current-required-resources" --seed 20261015 --timeout-seconds 180` |
| current-required-ui | 240 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-ui.ts --output "${MD_EVIDENCE}/current-required-ui" --seed 20261015 --timeout-seconds 180` |
| current-required-enrollment | 240 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-enrollment.ts --output "${MD_EVIDENCE}/current-required-enrollment" --seed 20261015 --timeout-seconds 180` |
| current-required-ui-window | 180 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-ui-window.ts --output "${MD_EVIDENCE}/current-required-ui-window" --timeout-seconds 120` |
| current-required-architecture-package | 180 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /Users/wangyixiao/.local/bin/pnpm test:architecture-package` |
| current-required-delivery | 300 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /Users/wangyixiao/.local/bin/pnpm test:delivery` |
| current-required-workspace-packages | 360 | `/opt/homebrew/opt/python@3.12/libexec/bin/python3 scripts/r6-isolated.py /Users/wangyixiao/.local/bin/pnpm test:workspace-packages` |

另执行 `git diff --check`。gate:full已含build/lint/typecheck/Node/tooling/smoke/native/Chromium/e2e，不为数量重复整套。PG52或Node2603等是历史计数，当前以子结果为准；测试增长不能代替A子场景覆盖。

### 8.2 四拓扑正式argv

每条父硬上限1100s，内部900s；四条串行、每条唯一新目录。可用上述r6包装与环境执行：

```sh
/opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-load.ts --output "${MD_EVIDENCE}/current-browser-full" --seed 20261013 --timeout-seconds 900 --mode full --steady-seconds 30 --replicas 4 --pool-connections 128 --warmup-seconds 10 --browser-paint

/opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-load.ts --output "${MD_EVIDENCE}/current-sync-browser-full" --seed 20261013 --timeout-seconds 900 --mode full --steady-seconds 30 --replicas 4 --pool-connections 128 --warmup-seconds 10 --synchronous-replica --browser-paint

/opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-load.ts --output "${MD_EVIDENCE}/current-sync-full" --seed 20261013 --timeout-seconds 900 --mode full --steady-seconds 30 --replicas 4 --pool-connections 128 --warmup-seconds 10 --synchronous-replica

/opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-load.ts --output "${MD_EVIDENCE}/current-primary-full" --seed 20261013 --timeout-seconds 900 --mode full --steady-seconds 30 --replicas 4 --pool-connections 128 --warmup-seconds 10

```

不得附加wait/sql/resource/HTTP诊断标志。每组读取最终results和failure、environment、终局cohort、浏览器trace、sync proof；不能只看外层exit=0。若当前runner把本地全部阈值满足标为PARTIAL（保留真实外部未验），报告清楚“本地通过、总体部分”，不改名伪装完整交付。

### 8.3 其他适用本地门，不得被13项遗漏

先根据本轮影响/共享合同和现有产物核准备条件，使用当前实际包路径与已有镜像ID（不是凭空造名）。下列是已有入口，不是本轮运行结果：

- Apple，cwd `surfaces/mobile/apple`：`swift test`。
- Android，cwd `surfaces/mobile/android`，Java17/SDK、专用GRADLE_USER_HOME：`./gradlew --no-daemon :core:testDebugUnitTest :app:assembleCompanionDebug :app:assembleDisplayDebug :wear:assembleDebug :app:lintCompanionDebug :app:lintDisplayDebug :wear:lintDebug`。
- Linux worker：`pnpm exec tsx scripts/test-multi-device-linux-worker.ts --output "$MD_EVIDENCE/linux-worker" --image "$MD_LINUX_IMAGE" --seed 20261015 --timeout-seconds 180`。
- Linux native broker：`pnpm exec tsx scripts/test-multi-device-linux-broker.ts --output "$MD_EVIDENCE/linux-broker" --image "$MD_LINUX_IMAGE" --host-package "$MD_HOST_PACKAGE" --seed 20261015 --timeout-seconds 180`。两者只用实查已有本任务可用镜像/current包，不pull、不改全局Docker。需要构建则先读现有build入口、标签唯一、限额不增。
- 当前OS独立Host安装：`pnpm exec tsx scripts/test-agent-host-install.ts --output "$MD_EVIDENCE/host-install" --seed 20261015 --timeout-seconds 600`。先核runner只创建唯一当前用户测试服务、test key和专属home，卸载后保留资料；不得碰日用service。
- 安装器/桌面：`python3 scripts/r6-isolated.py pnpm test:installer`；`python3 scripts/r6-isolated.py pnpm test:desktop`。按现有package/build入口生成本轮当前候选并绑定SHA；不要复用旧DMG冒充新源码。
- Linux Display：原IMPL §7已有 `python3 scripts/docker/build.py linux-display-tests --tag <本任务唯一标签>` 及 `docker run --rm --mount type=bind,src="$PWD",dst=/repo,readonly <该标签>`；复用已有适合镜像或唯一构建，不覆盖他人标签。
- Windows真实门、受影响native-provider workflow、其他平台按原IMPL §7及当前workflow逐项列全。Mac无法代验Windows，不擅自SSH到其他机器或全局准备运行时。平台条件缺失只标该项BLOCKED/NOT_RUN，已具备本地条件的项继续。
- 新增诊断/判定/语义回归列出其真实命令、seed、超时与失败负例。不要执行 `test-multi-device-real.ts` 的外部路径，除非未来用户另行明确授权并具备条件。

### 8.4 长调用与资源控制

执行长命令前读 `$external-cli-orchestrator` 的当前SKILL，使用其有界可恢复runner、状态文件和持有调用的cell；没有必要启动另一个Codex线程。等待按工具指引与用户约定，分钟级等待用clock.sleep或一个有界长单元，不1秒轮询，不因界面超时重复启动。阶段状态看child最终回执。

同时最多一组完整PG拓扑，避免对照互相争资源。每组前后记录free disk、证据尺寸、专属进程/container/volume/network和其他资源只读清单；沿用现有限额，不自行扩额。只清理能证明本任务自有且已结束的资源，不全局prune，不触碰未知容器/卷或其他13个历史受保留资源。资源实际数量须重查，不能复制旧“0残留”。

日志/采样有界但计数不截断；保留首个失败、最新正式4组、关键对照及恢复材料。journal仅在关闭并验证quick_check、完整SHA和记录数后压缩，记录可验证的恢复方法，不能只存派生摘要后删原失败。E8约1.2GB及8个压缩journal作为既有证据复用，禁止为本轮复制整套历史。每轮资源耗用和峰值进入报告，空间不足先停止受影响压测，继续小型本地检查，不能擅删用户数据。

## 9. 交付与诚实停止条件

交付实际源码/测试、必要可复用诊断入口、当前适用制品、使用/恢复文档，以及一份总报告和机器可读证据索引。报告至少含：

1. 起始/最终HEAD和dirty，保全清单，源码/lock/生成合同/制品SHA，实际工具/env/argv/退出码。
2. G01–G10及I0–I8/A01–A31各子场景的完成、失败、未运行与阻断；每个PASS指向当前适用证据，旧失败保持历史且不被最新局部PASS抹掉。
3. 瓶颈假设、可复现配对/反例、主导贡献及无法确定部分；最小修复和未采用方案。不能将相关性写成唯一根因。
4. 四拓扑×五窗口全部指标与样本数、原ID/cohort完整性、故障实际时间、reconnect/revoke、Paint丢样、主备收敛和最终判定。
5. 本地门禁每项及skip逐条依据；真实OS/provider/付费IaaS/公网/不可回退authority/72h/月度/签名发布与Actions预算独立列表，不冒充通过。
6. 当前资源/证据体积、已清理对象的归属和验证、剩余进程/卷/恢复责任；没有commit/push/deploy/日用实例变更的说明。

同候选四拓扑或required gate有FAIL/缺证时，不称“全部本地完成”；整体A矩阵含必需真实外部未验时，不称“完整产品验收通过”。本地可执行缺口继续做到授权终点；缺必要外部条件只暂停相关项。若无法在现有资源下证明SLO达标，保留失败和排除结果、明确最小缺证/下一种有效实验，不能靠降低门槛、扩额或反复重跑交付虚假PASS。
