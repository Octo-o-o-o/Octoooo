# AF00–AF08 模块化底座执行记录

> 2026-10-01：a700203 已合入 main；随后 a2cf8a3（B1/官方配额/会话活动时间/Mosaico 归档）与 Windows 桌面合并（47e1a8e）见 git log。

本记录对应[唯一方案](../plan/2026-09-29-modular-open-source-foundation.md)与[已采纳实施范围](../plan/2026-09-29-modular-open-source-foundation-IMPL-PROMPT.md)。状态：继续实施检查点已完成 Linux arm64 容器及 macOS x64/Rosetta 的新增验证；最新 arm64 全量回归和双架构 DMG 走查通过。整体验收仍缺真实 Provider、物理设备/签名、人工与权利条件；详见末节。当前宿主直接实施；不调用额外 Agent。用户于09-30新增授权：补齐可实施缺口、完整刷新UI并复查，通过后commit/push到现有私有GitHub；不公开发行或替换日用实例。

## 候选与恢复

- 启动 HEAD：`9defe0da9949c5a8b67e0b58d9fffae57a597754`。
- 启动包含既有 dirty 安装器、桌面、Gateway/Web、设备描述及文档；已保存全部 1695 个 tracked/untracked 非忽略源码文件，逐文件 SHA256 和 binary diff。恢复包保存在仓外私人 recovery 目录，不提交。
- 启动工具链：Node `22.23.2`、pnpm `11.20.0`；目标升级须另核官方资料及兼容性。
- 本地验证日志：`artifacts/modular-foundation/baseline/`。`results.json` 逐命令保存真实退出码、耗时和日志；无记录表示尚未完成，不表示通过。
- Git diff 不包含 untracked；最终身份必须另外覆盖内容清单。初始恢复哈希不得冒充最终候选。

## 阶段状态

| 阶段 | 当前实施状态 | 验证与剩余边界 |
|---|---|---|
| AF00 | 入口、领域写入、平台/合同/依赖台账和基线已建立 | 194入口、114HTTP/15WS收/20WS发；声明写表上界，不冒充每个授权分支执行证明。现有性能预算保留；制品冷启动通过，物理弱端资源门未关闭 |
| AF01-A | 五 workspace、exports、独立build/typecheck、AST禁边/循环反例和仓外消费已实施 | 干净源码导出3/3通过；最新 tarball/交付8/8通过 |
| AF01-B | TS7与构建解耦已实施；Node24按证据保留稳定回退 | Node22.23.2/SQLite12.11.1；Node24原生cleanup崩溃，SQLite13修复不能覆盖原Node22.13下限，不缩小支持范围 |
| AF02 | 唯一合同、SDK运行时解码、三种sync、API/consumer索引和兼容出口已实施 | 38canonical schemas；官方API元schema结构校验通过；完整操作索引不等于所有操作都有响应schema |
| AF03 | application/ports、存储与媒体/Connector adapters、组合根、worker生命周期已实施 | 事务/恢复/授权/迟到/unknown负例；最新完整门禁与性能影响重验通过 |
| AF04 | Fastify显式路由+raw保真hook已采用，Node fallback仍受对照测试约束 | 全注册HTTP未授权负例在两transport执行；每次仅一个生效写路径；最终性能重验通过 |
| AF05 | Device/Owner双React产品、SDK、媒体/Studio、旧SW/凭据/native桥迁移已实施 | 18真实Chromium产品场景、键盘/ARIA/200percent截图；最终交付/旧Gateway重验通过，人工读屏/物理音频未验 |
| AF06-A | 中立Connector注册、生命周期、control/observe/usage隔离及仓外host已实施 | 实例/来源/目标绑定、限制/超时/unknown合成证据；最终仓外门通过 |
| AF06-B | OpenCode真实adapter已实施；验收BLOCKED_EXTERNAL | 官方隔离服务create/inspect/accepted和失败lookup已实测；免费Provider403，缺真实completed及相应恢复闭环，不以mock代验 |
| AF07 | 各已定位平台的适用共享层与产品改动已实施 | Apple/Android模拟器、Harmony未签名build、GT3协议、Linux/Qt容器、三板型firmware证据分别登记；缺物理硬件/签名/后台/长稳/部分宿主 |
| AF08 | 治理、ADR、变更记录、许可候选/资产盘点、CI、本地NOTICE/SBOM/hash/provenance及新人入口已实施 | 最新制品重验通过；330未知权利资产、维护/支持承诺、签名、真实remote CI/公开发布未关闭 |

## 不可由本地合成检查关闭的边界

真实设备、真实第二 Agent、独立验收、签名、远端 required CI 与公开发行各自记录。历史 Mac 公证或历史测试不作为新候选通过依据。公开许可权利和长期支持承诺仍待 owner 决定，不阻塞已授权工程实施。

## 恢复与当前动作

最后一轮完整门禁与最新制品/性能重验按顺序执行；下方按时间保留初始状态、修复和旧 RED，不将历史段落的“下一步”当作当前任务。最终身份与 DoD 清单在末尾收束。先核调用终态，禁止重复启动。

## AF00 初始写入权威与入口核对

AST 清单 `artifacts/modular-foundation/baseline/source-inventory.json` 保存启动源码的 511 条 import/re-export、226 个 SQL 语句节点、142 个候选分支；其中嵌套/非入口条件不能算独立路由。仍须核对完整路由方法、actor 与副作用，不以正则命中数宣称 100% 覆盖。

| 领域 | 当前实际写入者 | 入口/actor | 表/副作用边界 |
|---|---|---|---|
| 身份/配对 | Store + Gateway 协议更新 | WS pair.request/auth；Owner approve/revoke/rotate；CLI 经 HTTP | devices/pairings/events；事务后通知、断开旧连接 |
| 授权 | QueryAuthorization + Gateway management | Owner query-grant/parent/management | query_authorizations、管理审计；指纹/代际失效；Gateway 直接 scopes SQL 待迁 |
| Activities | ActivityService/Store | source events；Device read/dismiss/reply；WS/assistant/IM 同用例 | activities/deliveries/test_inbox/events；提交后 JSONL/WS/ntfy/push |
| 路由/上下文 | RoutingService/Store | Owner context/why，CLI 代理 | context_state/events；策略变更通知 |
| 观察/提醒 | SourceObservations、AgentAttention | source observations、scanner/hook；Owner/Device 查询 | source_observations、来源健康、attention intent；通知，unknown 不重播 |
| Agent 输入 | InputRepository + AgentInputService | Owner agent-control；Device agent-input；语音/受限 IM | agent_projects/grants/sessions/messages/actions/restricted_devices；提交后 Connector 派发 |
| Usage | UsageFacts/Store | source Aindle、quota sampler；Owner/Device 查询 | usage facts/health、quota_windows/sampler_state；投影同步 |
| Consumption | ConsumptionService 内部 store | Owner/显式 grant Device 查询 | consumption 表；只读本地来源，microusd/partial 不改 |
| Sync | ConsistentSync | Device snapshot/delta、WS 重连 | sync epoch/revision/snapshot；三种客户端语义分别验证 |
| 语音/媒体/头像 | PresentationService + assistant 内存会话 | Owner presentation 配置；Device presentation/audio/assistant | speech/profile/grant/job/lease/avatar 表；隔离 decoder、STT/TTS、媒体推送 |
| Native push | NativePush | Device push 注册、Activity 提交后触发 | native push 注册/投递表；平台网络请求 |
| IM | FeishuChannel + FeishuStore | SDK 私聊安装/租户/actor/chat allowlist；Owner feishu | feishu inbox/outbox/bindings/actions/commands；核心队列经 AgentInput，消息未知不重发 |
| 备份恢复 | backup 隔离工具 | 本机显式 CLI | 数据库快照与校验；不能以旧 DB 回滚重放外部命令或复活授权 |

已核入口源：`gateway.ts` HTTP/WS、`gateway/agent-input-http.ts`、`speech/routes.ts`、`cli.ts`、`channels/feishu/channel.ts`。静态资源由 `gateway/static.ts` 白名单；TLS device ingress 的允许集合另由 `device-ingress.ts` 裁剪，不等同 Owner API。

已发现需要迁移的耦合：Gateway 直接更新 scopes/协议字段及查询 agent_messages；FeishuChannel 和 PresentationService 仍直接 SQL；application 的 AgentInputService 构造器依赖 better-sqlite3。初始扫描未证明安全缺陷，不能将目录搬迁当作关闭这些项。

## 技术试验冻结范围

| 试验 | 最小输入/成功门 | 失败回退 |
|---|---|---|
| Node24/TS7 | 官方 Node24.21.0、TS7.0.2；CLI 声明生成、eslint、合同仓外消费、SQLite ABI 与现有 gate | 原 Node22.23.2/TS5.9.3 稳定基线，记录具体 RED，不阻塞 workspace |
| Fastify | 一个真实查询和一个写用例，原始 body/Origin/错误/WS/停机对照及冻结负载 | 保留已模块化原 transport；必需迁移不得因试验失败被省略 |
| node:sqlite | 临时 DB：事务、嵌套提交、64位值、backup、锁与恢复；不触日用数据 | 保留 better-sqlite3 默认驱动 |
| Qt6 | GM800 产品工具链、CPU/libc、LinuxFB/输入/音频与许可；主机单元不代真机 | 保留 Qt5 板型路径与既有支持范围 |

每项至多两次有根因的试验修复，不限制必需功能修复。基线保留在线双端收敛和浏览器已有 2000ms 上限；新增 HTTP 测量脚本在首个产品改动前执行 50 warmup + 300 samples × 5，阈值待基线结果冻结，不能在候选 RED 后调松。健康查询基线不冒充音频/弱端/完整同步性能。

当前工具发现仅证明可执行入口：Swift/Xcode/Java/adb/DevEco hdc/hvigor/clang 已定位；cmake/qmake/idf.py 不在 PATH，须继续核项目工具链位置。现有设备和登录会话未被本任务占用或修改。

官方核验：Node 发布表 https://nodejs.org/en/about/previous-releases；TS7 与兼容别名说明 https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/；TS7 没有 Compiler API，需要先解除构建依赖。SQLite Current 文档不能代固定 Node24 patch 的验证。

## 基线终态与首候选前性能冻结

五项 required 本地基线全部 exit 0：gate 228.43s（1522 Node、62 Chromium）、合同包 44.39s（14 仓外步骤）、delivery 29.79s、边界 1.41s、diff 0.02s。selected=5/executed=5/retry=0/skip=0；不含尚未执行的平台、安装器、桌面和远端检查。

健康查询每轮 p95：[2.181541999999922, 1.9600839999998243, 1.7217920000002778, 1.7902079999998932, 1.9744580000001406] ms；冻结每轮 p95 上限 **3.101 ms**，为基线最大值加两倍轮间极差，覆盖本机观察到的噪声；候选沿用同机、Node22、50 warmup、300 样本、5轮、串行 loopback，任何一轮超限即 RED，先定位测量或产品回归，不放宽阈值。冷进程启动、完整 sync、音频、弱端预算仍需单独采集，现有2000ms收敛预算不改。RSS/启动/事件循环已记录原始值，仅作为健康查询进程的观察，不冒充独立产品SLA。

## AF01/AF02 当前迁移

- `protocol/src` 和 `protocol/docs/contracts` 成为 validator/schema 权威；原 `docs/contracts` 保持逐字节 mirror，build 默认拒绝漂移，显式 `--sync-mirrors` 才生成副本。原 public exports 包括 r6/browser/schemas/fixtures 保留。
- `packages/client/src`、`packages/connector-api/src` 独立编译，ConnectorError 使用中立 code，HTTP 映射保留原409/503。
- `apps/gateway/src` 为 Gateway 唯一源码；根 src 为短期导入/命令兼容 facade。原 dist 由 Gateway 编译输出生成，保持安装器与 CLI 路径。
- `apps/web/legacy` 是迁移期间 Web 唯一维护点；根 web 兼容制品仍需与其同步，当前未完成 React/双信任域，不能按 AF05 完成报告。
- 构建已移除 createProgram 和产品源码文本替换。单独 uncoupling 候选 typecheck、270项定向测试、14步合同包仓外检查与 delivery exit0；这些结果不冒充后续目录迁移候选的最终通过。
- 目录迁移发现并修复构建 cwd、shebang 首行及原 scripts 运行时依赖。endpoint/redaction/callback 运行库归 Gateway platform；根 scripts 仅保留命令与兼容出口。重新验证中。

## 在途检查与后续动作（实施中）

workspace-regression runner 已终止。两项路径回归已修复，定向13项exit0。TS7 alias 使用registry实际存在的6.0.2，根tsc已实测7.0.2；根typecheck和边界检查exit0，Node仍22，24尚在隔离验证。
AgentInput 已按application/domain/ports/sqlite分层，核心使用InputRepositoryPort和ApplicationError。首轮86项exit0；SpeakableResultQuery移除Gateway跨域SQL，新增撤权/重绑负例，presentation pump移至初始化提交并ready之后。第二轮测试日志agent-ports-tests-v2.log。边界扫描133文件541边，新增core禁止驱动/transport和层次反向依赖负例；尚不代表全部Gateway领域已迁完。

AF00 entry actor ledger still incomplete and health-only performance not whole required dimensions. AF02 SDK runtime decoding/full API catalogue pending. AF04 Fastify slice not begun, AF05 React full product split not begun, AF06 external host + real second adapter not begun. OpenCode official server docs accessed: https://opencode.ai/docs/server/, real model use requires isolated authorized provider, not mock/noReply control acceptance. AF07 native tool discovery done, tests not yet run. AF08 NOTICE misses copied native runtime packages; supplement final artifact closure SBOM/hash/provenance. Five packages exist but not completed acceptance. Do not stop merely because early phases pass. No commit/push/launch daily gateway.

### 目录迁移首轮回归（不是最终验收）

`workspace-regression/results.json`：gate exit1，1527 pass/2 fail（90文件，新增7个边界反例）；浏览器/e2e/build在该命令内因 fail-fast NOT_RUN。其余四项合同包、delivery、新workspace仓外包、diff均exit0。

两项失败根因：Mac Surface检查直接调用旧tsc单步，遗漏迁移后的platform资源；Feishu独占进程负例mock指向旧facade而非实际模块。保留原断言并更新为生产build入口和实际模块路径，定向重验中。没有放宽授权/验收校验。

TS7隔离试验：官方资料中的兼容API路线可用，但本机registry没有`@typescript/typescript6@6.0.3`（ETARGET）；实际发布列表为6.0.0/6.0.1/6.0.2，TS7.0.2存在。首次安装失败保留；第二次按官方已发布6.0.2桥接安装。日用Node未替换。

## AF01-B Node24 试验裁决

Node24.21.0/SQLite12.11.1 在任务隔离源码导出中 install/build/typecheck 成功，真实测试 worker 发生 `RemoveEnvironmentCleanupHook ... Assertion failed: (env) != nullptr` 原生崩溃；66/116测试完成，不能视作通过。日志 `toolchain/node24-native-and-contracts.log`。

第二次有根因修复：隔离副本 SQLite13.0.3 使用 Node-API；同一116项及 Gateway build exit0。但该版本绑定声明 `NAPI_VERSION=10`，Node官方支持矩阵从22.14.0才提供10，不能覆盖原>=22.13承诺；此外官方Linux ARM预编译的glibc下限须逐目标验证。裁决 **RETAINED_WITH_EVIDENCE**：当前候选保留 Node22.23.2 + SQLite12.11.1，`.node-version`锁定稳定基线；TS7.0.2继续验证采用。曾临时尝试13.0.3的根依赖已退回12.11.1，未替换日用运行实例。Node24导出目录及日志保留供后续兼容分发方案核验，不把最低版本提升藏在engines字符串中。
官方依据 https://nodejs.org/download/release/v22.23.0/docs/api/all.html 的 Node-API版本表；https://github.com/WiseLibs/better-sqlite3/issues/1509 的Linux ARM兼容问题。单独node:sqlite spike尚未完成。

## AF03/AF04与原生当前证据

AgentInput第二轮100项通过。Gateway现已没有直接SQL语句：scopes修改归QueryAuthorization+Store，来源历史状态归SourceObservations，跨域朗读查询归AgentInput。其余领域尚需完整端口拆分，不能称AF03已完成。
初始化commit失败测试验证无media pump；保留既有fail-closed回滚AggregateError与原文件，不删路径伪造回滚。Fastify5.12.5 raw adapter以测试注入开始，query/write/body/CORS/WS配对对照及生命周期共11项exit0，默认仍旧transport，尚未逐路由迁移或性能验收。
Swift core、Linux core、GT3 protocol/unit exit0。Android10条build/lint/unit命令exit0（原生日用设备未访问）。Harmony原目录preflight因签名声明exit1；本任务临时副本删除签名配置后preflight/build exit0，原配置保持。证据 `platform-builds/`；以上不代签名/真机/后台/长稳。

Fastify冻结性能候选：5轮p95分别1.603/2.386/1.594/2.481/2.387ms，全部低于原3.101ms；环境Node22，workload/warmup/样本数/重复次数未改，证据`fastify-performance.json`。默认HTTP、TLS和loopback已接入，保留raw body及原错误映射；内部业务路由仍需逐用例迁移。第一轮完整gate在lint发现残留TlsServer import，已移除；第二轮`fastify-full-gate-v2.log`在跑，未结束前不算pass。
Tab5独立空凭据build exit0（74.08s）；Passport/Mosaico构建在途，不访问串口。Harmony源签名材料未修改、临时unsigned制品未安装。

## AF05 视觉与实现约束

沿用已存在产品视觉：背景 #0b0c0e、面板 #121418、边界 #22262c、正文 #e8eaed、辅助 #9aa3ad、交互 #6ea8fe；字体继续系统/PingFang，paper 的衬线与 phosphor 独立皮肤保留。左对齐导航—主内容—状态布局，移动端流式堆叠；配对码是未配对状态的主视觉，真实事项和回执是连接后的主体。没有新增营销首屏或与任务无关的卡片。

审核：这不是新品牌设计，优先保持用户已有布局、控件名称、触控/键盘/缩放与无 inline-style CSP。React负责状态与渲染；Device网络只经公开SDK，Owner内部client另编译；双静态origin，不把路径拆分当安全边界。旧制品保留回退，完整功能迁移与浏览器验收后才能切默认。

补充证据：Connector/合同定向72项exit0；Mosaico fresh configured build exit0 84.96s，未刷写；CSP完整浏览器重验在途。

## AF05 首条实际切片证据

React19.3.0/Vite8.3.1分别编译device和owner，Owner内部client不进入Device SDK。独立静态Origin+真实隔离Gateway配对/读取/标读/撤权清屏/Owner存储隔离通过1条浏览器流程，截图`test-results/web-products/`。手机390px无横向溢出，焦点/触控样式延续现有皮肤；人工查看截图确认布局与内容可读，未宣称全功能a11y通过。首次测试错误地把event-envelope字段发给已有活动创建API，400保留，修正测试输入后通过；产品拒绝语义未改。

旧制品CSP全量Chromium62项exit0（`browser-csp-v3.log`），前一轮39个CSP失败已通过原覆盖复验。Gate仍需最新候选全量。复核发现Gateway末尾profile/protocol两处SQL此前漏计，现迁Store；此前“无直接SQL”的描述不作为事实证据。

AF05仍在实施：媒体/语音/历史/全部Owner功能/SW与桌面bridge迁移未完成，尚未切换默认旧Web。新DeviceSession负责连接代际/协商/撤权清屏；对应负例在验证。

## 后续实测进展（仍在实施）

- `react-full-gate-v1.log` exit0：1555/1555 Node测试、95文件；62/62 Chromium、2文件；e2e与build通过。此后AF06允许列表/host和NOTICE代码继续修改，需最后候选重验。
- AF06本机静态Connector允许列表接入生产composition，Owner不能从HTTP提交URL/token；外部host示例和公开HTTP API已提供。定向42项通过；仓外`workspace-packages-SZ593s`7步通过，含真实loopback HTTP+合成adapter。真实第二Agent仍未完成，绝不将合成adapter记作AF06-B。
- Apple两产品Simulator build-for-testing exit0。专用iPad：UI12通过/5跳过，presentation7通过/1跳过，共19执行通过、6原条件跳过；专用Watch2通过。详细`platform-builds/apple-ui`，两个新建simulator均shutdown/delete成功；未使用既有模拟器或真机。
- Qt6.4.2/Debian12/ARM64容器完整显示端build exit0。第一轮tts/presentation因缺QIODevice直接include编译失败；显式include后两项exit0，consumption/reconnect首轮exit0。宿主核心已通过；GM800 LinuxFB/ALSA/实体输入与现场安装未验，继续保留Qt5板型默认。
- node:sqlite Node24.21.0隔离试验6项通过：嵌套savepoint、int64、写锁、backup、unknown重开、旧backup复活queued风险展示。RETAINED_WITH_EVIDENCE保留现驱动；不将底层backup成功说成业务恢复安全。
- 制品回归发现并修复合同资源根负例指向旧模块、依赖目录级type-only package.json误识别、README许可文本漏扫。原失败日志保留在`artifact-regression*`；合同包新14步通过`architecture-package-u0zaZp`。abstract-logging发布包仅含许可证外链，按其固定gitHead README所指页面留NOTICE快照和hash，未将第三方资产改授Apache。delivery/installer/desktop继续验证。
- Android为当前任务创建四个全新AVD，状态置系统临时目录，UI runner新增可覆盖路径，原有AVD/home不改。模拟器验证在途，结果不是物理设备验收。

下一步：关闭打包实际失败，继续React全部功能迁移、其余领域ports/transport台账、外部真实control实现及全API合同索引；不是收尾或提前停止点。

### Continued verification: Android and OpenCode

- Android owned matrix: companion Phone 9 PASS, Tablet initial 7 PASS / 2 pairing-timeout FAIL; Display 1 PASS; Android 12 companion 9 PASS. Tablet diagnostic retry keeps the same 30-second assertions and passes 9/9 (`platform-builds/android-tablet-diagnostic-v1`). Initial intermittent failure remains recorded; root cause is not proven. Wear never reached tests: emulator logs report boot complete while ADB stayed offline. No daily AVD modified.
- Added external OpenCode control adapter against the owned 1.18.33 server's actual OpenAPI. Fixed instance/revision/directory/session ownership, explicit model, bounded responses/history, native accepted/completed/error distinction, no ambiguous resend, close fence, no invented OS policy; no steer capability. Four targeted unit tests pass (`spikes/opencode-unit-v1.log`).
- Actual owned OpenCode trial made one synthetic request on the official advertised zero-cost `mimo-v2.6-flash-free` route. Create/inspect and native accepted succeeded; lookup correctly returned native failed. Provider returned non-retryable 403 FreeTierError, cost 0; completed output is **BLOCKED_EXTERNAL**, not a pass. Evidence `spikes/opencode-control-trial.json` and `opencode-native-outcome.json`. No paid fallback or access-restriction bypass. Full AF06 integration/unknown reconciliation and other AF work remain in progress.

### Core transaction and module-boundary continuation

- Added internal UnitOfWork port and SQLite coordinator; Store transaction callers now reject async callbacks/thenables, preserve nested savepoint rollback, publish queued effects only after outer commit, and distinguish committed-write/effect failure. Activity acknowledgement/read/dismiss/reply JSONL publication now uses this boundary. Direct unmanaged outer transactions cannot schedule effects. Remaining direct driver consumers are not claimed migrated.
- Initial new integration fixture used non-inventory `codex` as Activity source and failed before behavior assertions; corrected to the existing `webhook` Provider. `uow-tests-v2.log` retains this RED. The in-flight `core-connector-full-gate-v1.log` also contains that failure and is not final-candidate acceptance; subsequent edits require a fresh gate.
- Workspace scanner now checks per-file import/re-export/type/dynamic-import graph cycles as well as package cycles; current 147 source files / 576 import edges pass (`module-cycles-v1.log`), with a real source-file cycle counterexample added.
- Wear owned ADB repair: separate task-owned server port avoids the prior offline connection, 1/1 instrumentation passes; runner stops only that server and its emulator. Screenshot `android-wear-owned-adb-v1/wear-screens/watch-readonly.png` visually inspected. Phone/Tablet/Android12/Display/Wear simulated lanes have passing runs, but Tablet's initial intermittent timeout remains unexplained. No physical acceptance inferred.
- CI candidate now reads `.node-version`, retains original gates and adds workspace tarball consumption, full boundaries, generated drift and artifact capture. Remote CI **NOT_RUN** (no push authorization).

- UoW corrected fixture: 14/14 targeted tests PASS. Combined endpoint/UoW/attention/boundaries 37/37 PASS (`core-connector-targeted-v2.log`). The other first-gate failure came from a temporary `.ts` Mac import fixture being interpreted as CJS against ESM-only connector exports; it is now explicitly `.mts`, preserving the import-without-side-effects assertion. Full v1 remains RED, browser/e2e/build remainder NOT_RUN.
- Added React Device source/usage views backed by authorized SyncCache. Source/usage HTTP rows now decode against canonical schemas; malformed rows invalidate cache. HTTP authorization failure also notifies DeviceSession immediately, hides projected content and closes/revalidates WS. Targeted SDK/session tests 20/20 PASS; two-origin React/source-resource prior slice 15/15 PASS. New full gate v2 is in progress, not yet accepted.

### Activity domain slice and current Web continuation

- ActivityService production composition now consumes `modules/activity/application/service.ts`, with explicit repository/journal ports and domain query filter. Public protocol value types moved to contracts `./types`; private Device token hashes and pairing-storage columns remain Gateway-internal. Old ActivityService entry is an error-shape compatibility adapter, not a second business implementation. Typecheck and dependency boundaries pass (153 files / 588 edges before subsequent Web changes).
- Delivery status + event insertion now share one SQLite transaction; injected event-write failure verifies both roll back without JSONL publication. Activity/core/reliability/attention/idempotency/routing selected 5 files, executed 88 tests, PASS (`activity-slice-tests-v1.log`). The compiler's explicit contract entry list initially omitted the new types entry; corrected, declarations now build. No skipped tests counted as pass.
- Added Owner management UI with separate scopes and query grants, pinned authorization binding/generation, revoked-device guard, source enable/disable and memory-only Owner client. Browser validation currently in progress. Remaining full AF05 flows are still not implemented and legacy remains default.
- Latest full gate v2 stopped at workspace dependency declaration: React resource view imported contracts without declaring its direct dependency. Added the explicit workspace dependency and refreshed lockfile; original boundary rule retained. v2 subsequent tests/browser/e2e/build are NOT_RUN, fresh full gate remains required.
- Qt5 after the shared QIODevice include: all four offscreen suites (tts/presentation/reconnect/consumption) exit0 in the owned Linux ARM64 container (`spikes/qt5-regression-results.json`). Qt6 remains an evaluated candidate; actual board/ALSA/LinuxFB acceptance unavailable. OpenCode owned container was stopped successfully after the failed free-route trial; its state is retained for diagnosis, no repeated model calls.

### Latest full regression checkpoint (not AF00–AF08 completion)

`python3 scripts/r6-isolated.py pnpm gate` (`core-connector-full-gate-v3.log`) exited 0: 98 Node files / 1577 tests, 2 Chromium files / 62 tests, e2e and build all passed. This includes Activity application/ports, UnitOfWork/journal rollback, Owner grants and Device resource views, HTTP-to-WS authorization clearing and the OpenCode adapter negatives. New asset inventory script/docs were added during this run; their standalone lint/check passed and still need inclusion in the final fixed-candidate gate. This is a checkpoint, not final acceptance.

Owner management's first UI attempt correctly rejected missing consumption_keys: version 1 negotiation was absent. Added explicit consumption header rather than accepting absent data; two-origin grant update/read-scope removal/revocation flow now passes (`owner-management-ui-v2.log`, 1 browser test plus 5 OpenCode unit tests). Journal fault-injection fixtures initially failed schema checks (payload/UUID), corrected before behavior verification; `journal-uow-tests-v3.log` executes 65/65 passing tests across 3 files.

Asset inventory enumerates 330 regular repository assets across its explicit extensions, with SHA256 and nearby notice candidates. It is not a complete source-license/history audit. All rights remain UNVERIFIED; local candidate validation does not approve redistribution. CI adds the deterministic inventory drift check. `CONTRIBUTING.md` and architecture-development paths now point to actual workspaces and accurately retain legacy Web as default.

### Performance coverage extension against the preserved original source

The health workload remains frozen at p95 <=3.101ms; latest five Fastify rounds 1.630/1.527/1.642/1.676/1.674ms pass (`activity-performance-verdict.json`). This does not cover sync/audio/cold-process or physical weak devices.

To close part of the missing workload coverage, restored the pre-change 1695-file source archive into a new task-owned temporary export. No daily runtime/data is copied. The seven original direct runtime dependency lock versions match the current dependency installation; closure comparison is still required. `sync-performance.mts` measures original-source full snapshot traversal (100 authorized synthetic ~1000-byte activities, page limit25) and one-change delta HTTP/JSON, each 10 warmup +30 measured samples, five repeats. This is a late baseline-coverage repair, not a claim that these budgets were fixed before implementation began. Candidate sync measurements have not run.

Before measuring the candidate, freeze each added workload limit as `max(original round p95) + max(20% of that maximum, 3 * MAD of round p95, 0.5ms)` using only original-source measurements. No threshold relaxation after candidate results. Preserve raw samples, original snapshot and environment evidence. Real weak-device performance remains dependent on authorized hardware; host loopback numbers cannot stand in for it.

### Sync workload and bounded statement reuse

Original locked runtime dependency closure comparison found two installer-only differences (`prebuild-install` and `node-abi`); the initial mismatch is retained, not asserted identical. Both source versions use the same measured Node/native SQLite binary. Reviewed closure evidence is `original-baseline-dependency-closure-reviewed.json`. The late-added budget was frozen before measuring this workload's candidate, not before the overall implementation.

Original five-round snapshot p95 maximum 61.507ms and delta maximum16.778ms fixed limits at73.80855ms and20.1340992ms. First candidate snapshot round5 was RED (98.982ms); cause of that spike remains unproven. Diagnostic repeat passed, but did not close the RED by itself. Instrumentation found7600 SQL prepares/20 SQL strings per100-item/four-page snapshot. Added a bounded64-entry compiled-statement LRU, with busy-iterator fallback, no row/result/authorization cache. Every authorization query continues to read current SQLite state. Prepare calls fell to18 (15 strings); rollback/live-grant/schema-change tests cover reuse.

`sync-statements-tests-v1.log`:75/75 tests across5 files pass; typecheck/lint exit0. Optimized identical workload five snapshot p95 values21.452/21.324/22.958/23.697/30.167ms; delta4.860/6.002/6.783/4.406/5.050ms. All unchanged frozen limits pass (`sync-performance-optimized-verdict.json`, benchmark exit0). This is host HTTP/JSON sync evidence; it does not cover physical weak devices, audio or cold process startup. Full current-candidate regression remains required after protocol resource types and statement changes.

### Restore quarantine and neutral source registry

`sync-core-full-gate-v1.log` exit0:99 Node files/1580 tests,62 Chromium tests,e2e/build. Restore and registry edits below occurred afterward and are not covered by that checkpoint.

`prepare-restore` now isolates all older nonterminal command/media/notification/channel work. It retains IDs, native bindings, results, original unknown states and audit payloads; queued/dispatching/delivered Agent messages become delivery_unknown, old sessions pause, media leases invalidate without claiming playback completion, pending attention becomes uncertain, IM is disabled and inbound work quarantined. Credentials/grants/cursors require fresh pairing and authorization. Original backup remains hash-identical. The restore report contains counts/hash, no payload or credentials. First test fixture used14 placeholders for13 columns and failed before assertions; corrected original schema/behavior retained. `restore-complete-tests-v1.log`:108/108 tests across3 files pass, including actual SQLite reopen, dispatcher zero native calls, old cursor denial, IM receipt/payload retention and media no replay. Typecheck exit0. Docs include offline restore and native reconciliation procedure; this does not prove reconciliation of real external effects.

Source observation/usage decoder registration moved into public `@anyvia/connector-api/sources`, using canonical public resource types and neutral errors. The Gateway path is a compatibility re-export; registration freezes declared handlers/capabilities so later caller mutation cannot add control. External HTTP source polling/lifecycle integration is still incomplete; this decoder API does not replace that requirement. Workspace tarball and targeted registry checks are in progress.

### Additional core slices and React flows (in progress)

Attention application now owns freshness/coalescing/request transitions and Activity creation through explicit repository ports; SQLite adapter owns existing attention tables, tombstones and outbox SQL. Production Gateway injects the adapter; old constructor is only a compatibility facade. Source identity/hash functions moved to one domain authority. Existing insert-conflict behavior retained (only legacy adoption uses INSERT OR IGNORE). Typecheck/boundaries/lint exit0;109/109 tests across4 files pass (`attention-ports-tests-v1.log`).

Usage application/domain now own normalized timestamps, observer priority/conflicts, subscription exclusions, latest-window compaction and privacy projection. SQLite repository owns observations/health and controlled legacy quota queries; authorization is a narrow read port. Original tables/sync triggers unchanged. Typecheck/boundaries/lint exit0;119/119 tests across5 files pass (`usage-ports-tests-v1.log`). Other core modules remain to be split.

Public source registry checks39/39 tests pass. Latest outside-repository pack/install/export/HTTP-host/OpenCode-import/declarations all8 steps pass (`workspace-packages-yIb9IY`, `workspace-packages-resources-v1.log`); OpenCode import is not native completed acceptance.

React Device adds authorized history and idempotent text replies; Owner adds paginated/status-filtered history, reply inbox, routing context and immediate unmount/credential clearing on401/403. Initial SDK rejected the existing null event on duplicate reply; corrected to the existing wire contract and verified same reply ID/no second record (16 SDK tests pass). First browser expectation incorrectly assumed existing authorized delivered history was empty, corrected to actual legacy behavior. Owner status selector's implicit label included option text; changed to a separate explicit label. Browser verification remains in progress.

Both React products now retire known legacy root SW/cache and old Owner storage before rendering. Device public-shell SW is generated from the Vite output; API/authenticated responses are excluded, Owner registers no SW. Actual old SW migration/offline browser tests are in progress. First typecheck required the actual vite/client declarations; added without suppressing errors. Browser contract assetUrl no longer triggers bundler enumeration of package README/manifest assets when unused; public asset URL behavior retained and package regression remains required. Legacy Gateway Web is still default pending all AF05 flows and final validation.

Actual old SW migration plus two-Origin product flow and SDK checks pass18/18 (`origin-ui-tests-v1.log`). Test installs the real legacy worker in owned browser contexts, clears the known shell/Owner key, preserves unrelated cache, checks no API URLs cached, and reloads Device while offline. Owner has no registered worker. Device mobile and expanded Owner management screenshots inspected; no390px horizontal overflow. This is not full AF05 accessibility/voice/avatar/desktop acceptance. Browser asset lookup change passes all14 Node/browser/C package steps (`architecture-package-OrYWxF`, `origin-contract-package-v1.log`).

Source observation validation/projection/health/acceptance now uses application/domain with explicit SQLite repository and authorization ports; accept hook remains inside the observation transaction, legacy attention insert and sync-change ordering preserved. Compatibility constructor retains original callers; production composition injects the repository. Typecheck/boundaries/lint pass;55 tests across4 existing files pass (`source-ports-tests-v1.log`). The requested nonexistent `tests/agent-hooks.test.ts` selector was not an executed file; actual `observe-agent-hooks.test.ts`, CLI and source REST checks are being run separately. No claim that all core domains are migrated.

Source adapter regression found a real migration consumer gap: CLI hook diagnostics checked only legacy ClientError, so neutral validation errors lost the redacted field-name diagnostic. Original test failed (`source-ports-adapter-tests-v1.log`,40pass/1fail); CLI now recognizes ApplicationError (including legacy subtype). Source ingestion health classification and IM change polling also recognize corresponding neutral forbidden/not_found errors. Adapter retest41/41 across4 actual files passes (`source-ports-adapter-tests-v2.log`); the nonexistent feishu.test.ts selector was not executed, so the three actual Feishu suites are running separately. The concurrently started source-web full gate loaded the earlier CLI and contains the same RED; it is not current-candidate acceptance and its fail-fast remainder must remain NOT_RUN.

`source-web-full-gate-v1.log` exited1:100 Node files,1584pass/2fail. Failures: the pre-fix CLI diagnostic check above and private-fs missing-env Gateway startup exceeding the unchanged10s test limit. Startup timeout cause is not yet proven; no timeout increase. Browser/e2e/build were NOT_RUN due fail-fast. No task child Gateway remains; pre-existing daily dist/index.js process was observed and left untouched. The complete private-fs file is running alone before a fresh full gate. Feishu follow-up29/29 tests across3 actual files pass (`source-error-feishu-tests-v1.log`).

### Entry ledger and routing core checkpoint

Private-fs isolated full-file retry exits0:162/162 tests, original10s per-test limit unchanged (`source-private-fs-tests-v1.log`). This does not establish why full gate startup timed out; original RED retained and whole gate remains required.

`docs/api-entrypoints.json` records188 entries (108HTTP,15WS,44CLI,21IM), actors, application authorities, domain write upper bounds and effects. It is an initial audit ledger, not yet a claim of complete per-branch write coverage. Corrected OpenCode CLI hook to actual `opencode-event`. First ledger test incorrectly included outbound event type comparisons and omitted required consumption version header; corrected test inputs, retained logs. All indexed protected HTTP routes reject anonymous valid-version requests in the real isolated Gateway; WS inbound branch and authority checks pass2/2 (`entry-ledger-tests-v2.log`).

Routing policy and provider value types now live in domain; application depends only on repository/journal/provider ports, production injects SQLite adapter. Legacy constructors remain facades. Context state and its journal event now share one transaction, including rollback on actual SQLite event trigger failure. Initial broader tests84/84 across3 files pass; new atomic-failure test plus routing regression21/21 pass. Boundary first run found a Store/adapter type cycle; narrowed adapter storage interface instead of relaxing rules. Boundary retry passes180files/679edges (`routing-ports-boundaries-v2.log`). Earlier typecheck/lint exit0; post-fix full regression pending.

React consumption migration is in progress: canonical public resource types and version1 response schema, Device SDK negotiated decoding, independent Device/Owner read views with nullable microusd/partial/stale semantics and keyboard-readable daily table. Build/tests not yet acceptance.

Consumption core split now separates domain values/range/microusd rules, application sampling/coalescing/shutdown, reader/supplement/repository ports, and SQLite persistence. Production injects pinned reader and source-root verification adapters; original import paths remain facades. Abort/revalidation/ledger merge order and unknown semantics are unchanged. Typecheck/boundaries exit0 (186files/702edges),59/59 tests across4 actual files pass (`consumption-core-tests-v1.log`). Typecheck first caught a missing local ConsumptionTool type import after re-export; corrected, no suppression.

New canonical consumption/1 response schema and public types are decoded by both Device SDK and Owner client. React Device/Owner add separate consumption pages; unauthorized Device page does not probe/retry, invalidation returns to inbox before reconnect to prevent automatic forbidden-page loops. Exact integer microusd stays BigInt through display; source calendar labels, partial/stale/unknown warnings and daily keyboard table remain. Browser3/3 tests pass (`consumption-ui-tests-v1.log`) including a real isolated Gateway with synthetic reader, actual 390px page, keyboard daily selection, no horizontal overflow, and removal of private figures after source authorization removal. `consumption-mobile.png` inspected. This is not real-account billing evidence. Full gate for routing+consumption candidate is running; additional AF implementation still remains.

`routing-consumption-full-gate-v1.log` exits0:101 Node files/1590 tests plus Chromium, e2e and complete package/Gateway/compatibility build. This closes that checkpoint's full local gate, not the remaining AF implementation or independent acceptance. Platform catalogue now links actual earlier unsigned/core/simulator build evidence as checkpoints requiring final revalidation; maintenance owners remain UNCONFIRMED and physical/background/soak states unchanged.

Push application now owns registration eligibility, binding/fingerprint rechecks, durable attempt deduplication, timeout/unknown and shutdown. SQLite adapter owns registrations/attempts; APNs/FCM/Harmony transport and private key access are adapters. Production injects explicit ports, original facade retains callers. Typecheck/boundaries exit0,7/7 tests including protected entry ledger pass (`push-core-*`).

Supplemental fresh-process source startup workload: saved pre-change source, same Node/tsx/native runtime,5 repeats each1 warmup+10 measured fresh processes, each50warmup+300health requests. Original measurements and frozen allowances are in `baseline/runtime-source-performance*.json`; this is a late supplemental freeze, not an initial complete AF00 freeze or release-runtime cold startup. First current candidate cold-source p95 exceeds455.2405ms in2/5 rounds (494.8045/463.6368); RSS/event loop/all unchanged health limits pass. RED retained in `runtime-source-candidate-v1-verdict.json`.

Node schema runtime now being changed to the existing build-time standalone validators. Diagnostic import+first validation changed71.32→27.59ms (single diagnostic, not acceptance). First package gate failed its existing missing-history resource counterexample: precompiled code alone no longer read the schema asset. Added startup SHA256 verification of every packaged schema, retaining ENOENT/wrong-root/asset integrity failures without runtime Ajv compilation. Concurrent targeted tests raced the package rebuild and executed no tests; preserved RED log and will run sequentially after build. Nonexistent selector `r6-contracts.test.ts` was not executed; correct selector is `r6-contract.test.ts`. No gate removed or relaxed.

Precompiled Node validators with exact schema SHA256 startup checks pass all14 package steps (`architecture-package-BxTNyL`, `node-standalone-contract-tests-v2.log`) including missing-history/missing-r6/wrong-root counterexamples, and77 tests across4 actual files pass sequentially (`node-standalone-tests-v2.log`). Fresh-process workload rerun exits0 with all original frozen limits passing (`runtime-source-candidate-v2-verdict.json`): cold-source p95376.346/325.077/373.227/365.041/340.314ms; RSS maximum141787136bytes; event-loop maximum11.108351ms. All50 per-process health p95 remain <=3.101ms. Initial RED remains. This covers source-process startup and host resources; release artifact startup, audio/queue latency and physical weak-end heap remain separate unfinished dimensions.

Authorization now separates grant parsing/projection/visibility domain, binding/generation/parent intersection application, and SQLite authorization/audit/legacy migration repository. Internal device credential hash type remains Gateway-only; listDevices deliberately stays public/redacted. First typecheck caught a too-wide secret-bearing listDevices port; narrowed it to PublicDevice instead of exposing token_hash. Sync application now uses repository/source/usage/authorization ports; SQLite owns cursor/snapshot/change retention and triggers. Original TTL/MAX_DELTA/full-page consistency/reset reasons preserved; prepared statement cache still used. Existing authorization/HTTP/sync/SDK tests98/98 across5 files pass (`sync-authorization-tests-v1.log`), typecheck/lint/boundaries pass202files/755edges. Core unauthorized errors map explicitly to the original401 response; SyncReset still maps409+resync_required. Final performance and all-consumer regression remain required after these changes.

Assistant core now lives behind domain intent/conversation records and query/action/clock ports; Gateway supplies the same late authorization and action callbacks. Initial extraction omitted the unboundEvidence import, producing51pass/16fail (`assistant-core-tests-v1.log`); fixed import, unchanged tests67/67 pass (`assistant-core-tests-v2.log`), typecheck passes. Wire assistant reply/confirmation schemas and React text flow are in progress, not accepted yet.

Delivery SDK now compiles every canonical entrypoint, preserves canonical exports, vendors exact contracts/runtime dependency closure, and packs an offline-consumable dependency bundle. `sdk-canonical-delivery-v1.log` exits0 (`architecture-delivery-KC7Bwf`): existing delivery/Gateway/legacy-browser/native-synthetic workflow plus new outside-repo npm offline pack/install, DeviceSession/SyncCache imports and strict TypeScript declaration consumer all pass. This addresses the prior declaration dependency gap; it predates the new assistant SDK methods and needs final revalidation. React Web products are still not the default delivery pending full AF05 migration.

## 助手合同 / React HITL 与异步外部来源 checkpoint

- Assistant wire types 迁到 protocol resources，增加 reply/action-result schema（canonical 与受控镜像）。SDK 校验响应及 conversation/turn/confirmation 绑定；React 文本查询、明确确认/取消、过期、未知结果原请求核对已接入。没有把文本助手当作麦克风/TTS验收。
- 首次 schema build 因 Ajv strictRequired 拒绝 then.required 无局部 properties 而 RED；补局部 properties，仍由根 schema 验证结构。`assistant-contract-build-v2.log` exit0；`assistant-web-typecheck-v2.log` exit0；`assistant-sdk-tests-v1.log`18/18；`assistant-legacy-build-v1.log`与`assistant-react-build-v1.log`exit0；`assistant-browser-tests-v1.log`3/3真实 Chromium+隔离Gateway。包含确认前 unread、确认后 read、重复确认原回执、错绑/缺确认拒绝。
- `@anyvia/connector-api/source-http` 提供只读异步 observe/usage host/client。实例revision、source身份、usage provider/account/observer由启动允许列表固定；上限200+200项、1MiB、15s，单飞、停机取消、无控制能力；所有数据经过canonical validator和现有应用服务。Gateway一个事务入库，接收时间由Gateway设定；来源停用/重新启用通过持久化management_audit revision丢弃旧采样。
- `OCTO_SOURCE_CONNECTORS_FILE` 与独立 `ANYVIA_SOURCE_*_TOKEN` 连接异步host；不接受Owner/Device传入URL或secret。`examples/source-host/server.mjs`支持认证、拒绝浏览器Origin、请求超时、最大32活采样及超时停机；OS隔离须由部署环境提供，不宣称进程本身是沙箱。
- `source-host-tests-v1.log`7/7、typecheck与boundary exit0；初次lint因旧助手unused import与新示例AbortController global声明缺失RED，修复保留原日志。加强授权代际后的v2日志另列；`source-host-packages-v1.log`exit0，仓外artifact `artifacts/workspace-packages-XADtR8`9/9步骤，包含离线tarball安装及真实loopback异步host调用（合成数据，不是实际Provider验收）。

异步来源加强版 `source-host-tests-v2.log`16/16（3文件）、`source-host-typecheck-v2.log`、`source-host-lint-v2.log`均exit0。新增management审计索引用于revision读取，没有改旧审计语义。剩余AF06真实第二Agent completed/unknown原生闭环仍是既有外部Provider缺口，未因合成host通过而关闭。

## Avatar 用例切片 checkpoint

`modules/avatar` 拆出领域pack/档位、应用用例与仓储/decoder端口；SQLite adapter独占7张avatar表及旧候选migration。Presentation保留旧API兼容委托，隔离decoder/尺寸像素CPU预算路径保留。授权时选择偏好与写grant现在同一事务；发布/入库/回收不跨表半完成；shutdown等待自有decode并丢弃迟到结果后才关DB。

初次回归42pass/1fail，失败为旧调用者要求413 status；已在兼容入口把中立too_large转换为原413，不改断言/容量预算。`avatar-core-tests-v2.log`43/43、`avatar-core-typecheck-v1.log`、`avatar-core-boundaries-v1.log`、`avatar-core-lint-v1.log`exit0。新增`avatar-core-atomic-tests-v1.log`使用真实SQLite故障trigger验证grant与偏好回滚；decoder桩只用于可控迟到，不能替代既有真实隔离decoder测试。该切片不代表整个Presentation/voice已完成分层。

## Presentation / media / HTTP 完整用例边界 checkpoint

- Presentation策略/状态/输入约束归`modules/presentation/domain`，应用服务只依赖领域、仓储、媒体和上下文端口；SQLite schema/migration与具名查询归`adapters/sqlite/presentation.ts`，TTS请求/凭据/DNS pin/响应解码归`adapters/media/presentation.ts`。原speech入口保留构造器兼容facade，生产Gateway经composition直接注入应用服务与adapter。
- 全部presentation路由搬至`gateway/presentation-http.ts`，原路径/actor/字段拒绝/Range/错误状态保留，不保留并行写路径。旧DeviceActor/服务类型仍兼容导出。
- 共享数据库由WeakMap统一UnitOfWork；source外层事务中的媒体事件只能在外层commit后发出，回滚丢弃，发出前重验绑定/generation/授权key。grant/偏好/音频与预算释放用例使用原子事务；avatar授权/发布同样采用共享协调器。
- `presentation-repo-tests-v1.log`45/45 exit0。首次应用切片遗漏bootstrap仍使用的常量import，`presentation-application-typecheck-v1.log`RED，测试54pass/3fail；恢复import并清理unused类型，不改断言。`presentation-application-tests-v2.log`62/62 exit0。端口类型精化首轮遗漏多行upsert参数重命名（TS2304），修正为实际grant；v2 typecheck exit0。
- `presentation-atomic-tests-v1.log`64/64（5文件）、`presentation-atomic-typecheck-v1.log`exit0。包含真实SQLite outer rollback不发媒体通知、commit后发出且DB不在transaction中、授权代际变化丢弃、实际grant trigger失败回滚profile选择。隔离decoder原测试仍执行；本地Provider桩不作为真实云TTS验收。
- `presentation-application-boundaries-v1.log`226文件/834边，exit0；`presentation-application-lint-v2.log`exit0。后续共享事务改动须由当前候选全量gate覆盖；此处不是最终全阶段验收。

`presentation-source-full-gate-v1.log`最终exit0：1601 Node测试/103文件、62 Chromium测试/2文件、e2e与完整build全部执行。canonical schema16、镜像与shared fixtures matched。随后继续Owner React迁移，故该完整gate属于此检查点而非后续最终候选。

## Owner React 设备 / 飞书流程 checkpoint

- 配对恢复原Web目标allowlist（web-surface/mac-notification）与可选quota:view；设备轮换明确显示旧token失效，确认后仅内存回显新token，锁定/离开页面销毁，未写浏览器存储。
- 飞书管理迁至React：配置/连接诊断、启停、默认空查询grant的显式绑定批准、撤销、停用后的unknown outbox放弃/inbox丢弃/历史缺口确认。恢复先展示具体影响，二次明确点击才调用，未知投递不自动重发。新组件采用OwnerClient，不把Owner凭据放公共SDK。
- `owner-devices-browser-v1.log`4/4；`owner-feishu-browser-v1.log`5/5真实Chromium+隔离Gateway，包含target/quota持久状态、新旧token实际HTTP鉴权、存储不落token、锁定清除、飞书空grant/未知投递恢复不重发/撤销。飞书传输为合成测试adapter，未联系真实收件人，不能代真实平台验收。
- `owner-devices-typecheck-v1.log`、`owner-devices-build-v1.log`、`owner-feishu-typecheck-v1.log`/v2、`owner-feishu-build-v1.log`、`owner-feishu-lint-v1.log`均exit0。AF05仍未完成全流程；媒体/Studio/语音/语言/桌面bridge等继续实施。

## IM channel / voice 应用边界 checkpoint

飞书业务、授权代际、配对/确认/恢复与投递状态机迁入`modules/channel/application`；领域消息/记录及传输和仓储端口独立，应用无SQLite/HTTP/Provider SDK依赖。具名SQL归`adapters/sqlite/channel.ts`，身份profile更新回到Store身份权威，跨用例事务加入共享UOW。密钥保留在构造适配器闭包，应用仅接app/tenant/显式受众身份。旧channel入口为兼容composition facade，无双写实现。

首次端口生成截断结构类型导致typecheck RED；修正具体返回类型并把原内部PairingChallenge类型移入identity domain，未放公共协议。`channel-core-typecheck-v3.log`、`channel-core-lint-v1.log`、`channel-core-boundaries-v1.log`exit0；`channel-core-tests-v1.log`29/29（3文件）exit0，包含旧rollback/unknown/recovery行为。

Owner 390px截图`test-results/web-products/owner-rotation-mobile.png`和`owner-feishu-mobile.png`已查看；窄屏字段集/长标识符/恢复按钮换行，token输入保持遮挡。`owner-mobile-browser-v1.log`5/5真实Chromium测试exit0，宽度溢出断言通过；`owner-mobile-build-v1.log`exit0。这不是全站200%缩放/读屏验收。

Voice上传、PCM预算/静音/分片、识别与草稿/回复路由迁入`modules/voice`，STT命令执行与私有临时文件归media adapter；Gateway保留连接认证/协议入口。新增owned-work停机等待，abort并等待识别/助手回调归结后才关闭SQLite；失败启动可在清理后重新开启语音服务。原容量、间隔、总时限和授权迟到拒绝规则保留。

首轮typecheck发现ReplyEventResult.event可null及SttFailureCode遗漏import，已修复。首轮语音回归76pass/2fail：在授权变更时新增主动中断导致原“STT完整结束再验证迟到不发布”的fixture无法写done。恢复原授权变更时的完整识别+迟到拒绝语义，不改测试；停止/取消仍主动abort。第二轮及新增owned-work生命周期测试结果后续补录。

Voice第二轮`voice-core-tests-v2.log`78/78（8文件）exit0；新增`voice-lifecycle-tests-v1.log`8/8（2文件）exit0，包含可控不响应abort的识别Promise：stop先abort但必须等其归结，不发布迟到文本，清理完成后失败启动可重新start。该桩只验证生命周期，不是实际识别质量。`voice-core-typecheck-v2.log`exit0，边界/lint检查亦通过。

## React microphone / Device SDK draft audio checkpoint

新增canonical `audio/result` schema与公共类型（17 schemas）；Node/browser同源validator。SDK DeviceSession单段有界PCM草稿上传，固定audio_id与分片次序，接收时绑定当前socket/ID且运行时解码；取消/断线/撤权/120秒超时拒绝原Promise，不自动重传、不提交reply。识别为recognized但缺text的响应fail-closed。

React通过静态AudioWorklet采集、单声道有界重采样，最长30秒；permission迟到、组件离开、目标对话切换、取消均释放stream/context。文字草稿需再次明确发送。worklet同源静态构建并列入公共离线壳，不缓存私有录音/转写/接口。

首次schema构建因then.text.minLength缺局部type被strictTypes拒绝，补type不放松Ajv（`voice-sdk-build-v1.log`RED，v2exit0）。`voice-sdk-tests-v1.log`10/10exit0（2文件），包含错ID不消费、取消断线无重传、缺text关闭连接。`voice-ui-typecheck-v1.log`exit0；首次lint为timer仅赋值一次，改const后`voice-ui-lint-v2.log`exit0；`voice-ui-boundaries-v1.log`exit0。

`voice-ui-browser-v1.log`5pass/1fail：麦克风真实浏览器到隔离Gateway转写成功，但新增测试误查不存在的replies表；改用实际Store.listReplies权威后`voice-ui-browser-v2.log`6/6exit0。合成WAV注入Chromium fake microphone、本地Node固定转写桩，不使用真实麦克风/云STT。实际验证AudioWorklet、PCM上传、草稿、取消、明确发送；`voice-draft-mobile.png`已查看。`voice-sdk-build-v3.log`/`voice-ui-build-v3.log`exit0。

Owner语音配置/密钥/有界外发grant/弱端偏好/HITL界面继续实施。首轮browser在服务类型选择器等候超时：隐式select标签把选项文案并入label，改显式aria-label；测试未走到后续保存，不记该路径通过。后续还要完整gate及全部剩余AF项。

Owner语音定向修复`owner-speech-browser-v2.log`exit0：1executed/1pass、6未选中skip；凭据输入清空且无浏览器存储、配置/grant/偏好/撤销期间真实loopback Provider计数保持0。390px截图`owner-speech-mobile.png`已查看；窄屏无横向溢出。

`voice-owner-full-gate-v1.log`经`python3 scripts/r6-isolated.py pnpm gate`最终exit0：1609 Node测试/104文件、62 Chromium测试/2文件、e2e、完整Gateway/compatibility build均执行通过。17 canonical schemas、镜像及shared fixtures matched。该检查点包含channel/voice抽离、SDK草稿音频、React麦克风、Owner语音设置及7项产品浏览器测试；后续仍继续媒体/Studio等适用AF实施，不能称最终AF00–AF08验收。


## Presentation SDK / React playback / Avatar Studio checkpoint

Canonical presentation schemas added (26 total), public Device SDK validates bootstrap/preferences/references/jobs/permits and bounded binary media. The open-jobs list carries origin/client_generation beyond single-job receipts; original strict schema RED was corrected against the actual server representation. First SDK fixture incorrectly read nested generation and assumed default weak devices could edit preferences; corrected to actual strong profile + separate Owner service selection/grant, without changing authorization.

React playback uses one start attempt, 5s bounded wall/monotonic lease, no replay after reload/unknown, failed renewal stops, and media stop never invokes Agent cancellation. Browser `presentation-studio-browser-v3.log` contains playback pass and Studio decoder failure (1pass/1fail/7unselected); playback uses actual Chromium Audio with loopback synthetic PCM, not physical speakers/cloud service. Earlier browser RED revealed missing PATCH in cross-Origin preflight; added PATCH with existing Origin/header allowlist unchanged and both-transport negative tests.

Avatar Studio now supports local PNG/WebP image editing, crop/anchors/six poses, bounded stored-ZIP project/original restoration versus crop-locked display pack, private save/publish/device grant separately, and validated Device image rendering/revocation. Sharing tier limits initially broke sandbox decoder because its isolated directory cannot resolve workspace packages; now `avatar-limits.mjs` is generated from canonical resources, checked by package build and copied into the unchanged sandbox, Gateway and delivery artifact. No permission expansion.

`avatar-studio-browser-v2.log`exit0 (1executed/pass,8unselected) verifies actual local decoder, restore, upload, publish, grant, enable, image pixels and revoke. `presentation-media-tests-v1.log`exit0:44/44 in6files, including malformed dimensions/checksum/ZIP and Node/Fastify preflight parity. `studio-typecheck-v1.log`, `studio-lint-v1.log`exit0 before final screenshot accessibility adjustment. Studio/runtime390px screenshots inspected; negative-top skip link leaked into full-page screenshots, replaced with clipped unfocused style and explicit canvas image roles. Full gate after these adjustments pending; AF00–AF08 work continues.


Full-gate v1 stopped at the new media test's Uint8Array<ArrayBufferLike> Response typing (fixed with an owned ArrayBuffer copy). Full-gate v2 ran1615 Node tests:1614pass/1fail, then stopped before Chromium/e2e/finalbuild. Revocation browser failed because new DevicePresentation and the conditionally rendered History/Assistant/Tasks were sibling elements with the identical binding token key. Server revoke returned200 and WS delivered device_revoked; React orphaned prior DOM across navigation. Fixed with a presentation-specific key; added explicit old-view removal assertions. Original RED and frame/DOM diagnostic retained; retry results follow.

## 2026-09-30 navigation and desktop/default-product migration in progress

Duplicate-key repair verified by `presentation-revoke-browser-v4.log` (1 pass/8 unselected) and `presentation-products-browser-v5.log` (9/9), exit0. New dashboard, persistent preferences, navigation visibility/order, quick search, Activity detail/associated reply, quota window/sampler UI and 200% zoom test added. `navigation-browser-v1.log`:9pass/1fail; speech test incorrectly expected inbox after reload despite new page restoration. Fixed to wait for restored settings and ready presentation controls, retaining synth/start counts and failed renewal assertions. `navigation-lint-v1.log`, `navigation-typecheck-v2.log`, `navigation-build-v1.log` exit0; not final acceptance.

Source observations have no push frame: explicit Source SDK read on entry/manual/60s visible interval, cleared on errors/unmount; session refresh remains generation-fenced. Device component separated from entrypoint for native Owner embedding. Native verified bootstrap now transfers Owner credential once through a closure, never Web Storage; identity/preferences remain private native persisted data. Device pairing approval remains explicit and limited to original three scopes; reset does not silently reapprove. Owner/native and Device hash namespaces avoid view collisions.

Default Gateway/installer candidate now targets distinct React Device and Owner artifacts; old Web retained explicitly under artifact `web/legacy`. Delivery gathers actual Vite module inputs for NOTICE/SBOM. Standalone launcher selects one product per server, defaults Device; Owner uses separate Origin. Legacy service worker retirement route removes old public shell cache. Existing full legacy artifact regression remains and new default-product/native/installer tests are being migrated, not removed. `desktop-sdk-build-v1.log`, `desktop-web-typecheck-v1.log`, `default-web-typecheck-v1.log`, `default-web-build-v2.log` exit0. Browser/default route and packaged/native tests pending; no claim new installed-runtime acceptance yet.

Default browser checkpoint `default-web-browser-v1.log`:70pass/1fail across Gateway61 + React10; sole failure was a legacy device-id.js path assertion, updated to inspect the actual React entry and cryptographic UUID implementation. All10 React product tests passed at this checkpoint.

Native migration `react-desktop-v1.log`/v2 RED at sample-message title. v2 diagnostic proves message arrived as sensitive redaction (`desktop-failure-ui.txt`), not lost delivery. Kept weak Device profile/three scopes; walkthrough now asserts Device redaction then separately authorized Owner full content. Also kept the Device session alive across Owner navigation and released its visible media components. `react-desktop-v3.log`exit0:31 real native checks; artifact `artifacts/architecture-delivery-eAPL8D`, `desktop-walkthrough.json`, DMG plus ad-hoc signed app, no Developer ID/notarization/publication. `desktop-panel.png` inspected. This checkpoint predates subsequent source grouping; not final candidate acceptance.

Identity pairing validation/profile resolution, approval/revoke/rotate transaction rules moved to core identity application/domain; typed repository has named SQLite operations, existing Store calls are facades sharing UnitOfWork. ClientError moved into core shared with root compatibility export (same class identity/status). Initial typecheck exposed internal Device/PairingChallenge types are not public contracts; imports corrected to existing private identity domain types. `identity-core-typecheck-v2.log`exit0. Quota parsing/projection/sampler moved into usage core, process execution/partial stdout recovery to bounded command adapter; existing configuration and facade preserved. Abort bypasses health/error writes and drains owned sampling.

`identity-default-web-gate-v1.log` failed at controlled SDK mirror drift; generated mirrors refreshed (`default-web-mirror-v1.log`exit0). v2 was deliberately interrupted (owned process group only, exit143) after discovering original legacy browser-ui tests targeting new default React routes with obsolete selectors; no final counts or downstream browser/e2e/build pass claimed. Both original browser suites now explicitly use the preserved legacy root, retaining every assertion. New React tests remain separate and must establish corresponding feature coverage. A new settings test also timed out once in v2; isolated `settings-browser-diagnostic-v1.log`1pass/9unselected exit0, unchanged timeout/assertions, cause not proven and broad retest required.

636 initial stable Chinese message IDs extracted into source catalog; only zh-CN declared, source content/protocol identifiers unchanged. `quota-i18n-typecheck-v2.log` and `quota-i18n-lint-v1.log`exit0. 200%-zoom preferences screenshot inspected. Source grouping/explicit refresh and cross-host parent isolation added afterward, with browser checks in progress. Overall AF00–AF08 remains in progress.

## 2026-09-30 source/UI, shutdown and Agent response checkpoint

Source grouping fixture initially used a future observation time; corrected to current time, preserving stale/unconfirmed policy. `i18n-source-browser-diagnostic-v1.log`1pass/1fail/9unselected: actual consumption body had an extra JSX/catalog space, data unchanged. Removed duplicate space; `source-dashboard-products-v1.log`11/11 React browser tests exit0. Dashboard now reads bounded source projection on entry/30s visible/visibility restore so TTL cannot remain frozen in sync cache. Restored pending Agent requests are queried once, never automatically resent.

Gateway cleanup now continues through independent owned services, sockets, listeners, HTTP transports and database, aggregating failures. Startup rollback shares service drain and includes previously omitted Feishu/native push/attention cleanup; first attention pump is inside startup rollback boundary. `lifecycle-identity-tests-v1.log`62/62 exit0 includes injected stop failure, concurrent stop exactly once, store close and listener rejection. Pairing approval plus SQLite audit now commits atomically; JSONL export failure preserves committed token delivery and remains reconcilable. `agent-contract-identity-tests-v1.log`82/82 across Gateway63 and SDK19 exit0 includes approval audit rollback and successful JSONL-failure delivery.

Canonical Agent catalog/queue/message schemas and public response types added; Device SDK decodes them and verifies receipt/queue binding, rejecting leaked private fields and malformed responses without retry. Build v1/v2 failed because newly added compatibility schema mirrors were absent; explicit `--sync-mirrors` regenerated controlled mirrors, then `agent-contract-build-v3.log`exit0:29 schemas/96 outputs, mirrored/shared fixtures matched. `agent-contract-typecheck-v1.log`exit0. Browser rebuilt with these SDK changes and full required gates remain pending; no final AF acceptance claimed.

Resource read transport now owns nine source/usage/consumption/sync routes through typed application services; no SQLite/HTTP request objects enter core. Device management authorization expansion/parent/scope checks moved into identity application with named repository operations; scope validation has one domain authority and compatibility reexport. A return-type mismatch revealed ConsumptionStore query widened token_quality; explicit canonical ConsumptionView annotation fixes the adapter contract without casts. `resource-transport-typecheck-v2.log`, `management-core-typecheck-v1.log`, `management-core-lint-v1.log`exit0; resource/transport/consumption/sync/authorization35 tests across5 files pass (`resource-transport-tests-v1.log`). New SDK React11/11 pass (`agent-contract-products-v1.log`).

`resource-core-full-gate-v1.log` via original isolated runner exited0:1620 Node tests/106 files +62 Chromium/2 files +e2e+complete build, 29 schema mirrors and dependency boundaries passed. This is a checkpoint before remaining Owner action, credential migration and delivery work, not final AF00–AF08 acceptance.

## Owner action, legacy identity and packaged React continuation

Owner Console now has an explicit separately paired operation Device. Its read/dismiss calls use Device SDK/scopes/grants, never Owner credentials; full Owner detail is re-read after mutation. Per-activity request generations reject late pre-action detail responses; failed readback reports unknown outcome without optimistic success/replay. Native and independent Console keep the Device session alive while visiting management. Legacy identity adoption is restricted to same-origin embedded Gateway; valid pending request migrates with its original ID and is queried only. Revocation/reset removes this identity's pending state, and old unbound credential keys are removed after successful adoption.

`owner-actions-typecheck-v1.log` failed on missing comma in newly appended message keys; v2/v3 and `react-delivery-typecheck-v1.log`exit0. `owner-actions-migration-browser-v1.log`1pass/1fail/11unselected: Owner race passed; migration test used a nonexistent reset button label. Corrected locator to actual label, preserving reset assertion. `owner-actions-products-v2.log`13/13 browser tests exit0; `owner-actions-lint-v1.log`exit0. Later callback cleanup uses in-memory identity token rather than parsing mutable storage on revoke.

Added `scripts/test-delivery-react.ts` to required delivery gate while retaining complete legacy regression. It serves both React artifacts on separate origins outside repo cwd, imports packaged Gateway, pairs via actual Owner UI, drives loopback native protocol fixture through dropped ACK / explicit same-ID retry / delivery_unknown / project revoke, verifies no Owner credentials in Device requests or Web Storage. `react-delivery-full-v1.log`exit1 before browser launch because bare command omitted managed Playwright browser environment. Retried through original isolated runner: `react-delivery-full-v2.log`exit0, artifact `artifacts/architecture-delivery-uJsLtv`, both `smoke.json` and `react-smoke.json`pass; React fixture nativeSubmissions=3, realAgent=false. `react-web-task.png` inspected: two completed receipts and one unknown, not auto-replayed. Installer retest is running separately.

`react-installer-v1.log` via original isolated runner exit0: artifact `artifacts/architecture-delivery-I7IBC6`, offline temporary-prefix npm install/init/config preservation/start/actual React Owner+Device UI/sample message/restart/upgrade/uninstall-data-retention passed. This is a local Node/SQLite arm64 installer candidate; no global installation or daily-instance replacement. Desktop v4 running against latest Owner changes.


## Transport ownership and identity application continuation

`react-owner-desktop-v4.log`exit0:31 native checks, artifact `artifacts/architecture-delivery-9iR7wx`; real DMG/copy/detach/native pairing, redacted Device versus full Owner, picker/download/identity restore/revoke/reset/crash recovery passed, local ad-hoc only. This predates subsequent core transport changes.

Management and Agent control HTTP handlers moved into named typed adapters. Existing-session adoption delegates source validation to the selected Connector composition: external source pin is the complete `sourceIdentity` tuple (`source_id`, `instance_id`, `host_id`), included in startup configuration revision; display provider is not authorization. Missing pin and different source/host reject. `neutral-adopt-transport-tests-v1.log`100pass before full tuple; `neutral-source-pin-tests-v2.log`36/36 across external-connectors/agent-input exit0 after tuple. These are real loopback Connector fixture calls, not real second-provider acceptance. `management-transport-typecheck-v1.log`exit0.

IdentityAdministration now owns approve/profile/rebind/audit transaction and revoke/rotate audit composition. Typed identity HTTP adapter handles owner authorization, parsing and post-commit notifications. ActivityDelivery application owns create/route/broadcast/push/ntfy ordering; HTTP event validation remains in activity-create-http. Owner history/context handlers moved to owner-http. `identity-admin-tests-v1.log`71/71 pass. Typecheck and lint extraction failures (unused imports; a test fixture UUID inferred too narrowly) were corrected; `activity-delivery-typecheck-v2.log` and `transport-app-lint-v2.log`exit0 before final owner adapter extraction.

Fastify now registers each method/path with its use-case identity using `gateway/http-routes.ts`, including hashed product assets; raw per-route hooks preserve protocol/body validation. Extended parity v2 exposed a real fallback regression: unsupported DELETE with empty JSON body returned framework400 instead of application405. Added raw wildcard rejection adapter after explicit routes; v3 retains invalid URL/oversized param/CORS/body/method tests and passes72/72 across3 files (`registered-routes-tests-v3.log`). Earlier v2 1fail/64pass retained. Matching inventory entries and runtime registry checked exactly once; this registry is not a claim all application extraction or branch-effect coverage is complete.

SDK submit now verifies request and session binding; mismatched valid ACK remains unknown without implicit retry. `submit-binding-tests-v1.log`19pass/1fail used stale compiled workspace SDK; after explicit package build v2 20/20 exit0. Source group priority/time now includes children, preserving legacy ordering while keeping full source-instance-host grouping. Required full gate against these latest changes remains pending.


## Registered transport full gate, performance RED, indices and previous-Gateway compatibility

`registered-transport-full-gate-v1.log`exit1 at `check:web-client`: the rebuilt SDK changed the controlled legacy browser bundle. No tests downstream were run. Explicit `build:web-client` refreshed both controlled outputs; v2 through the original isolated runner exits0:1626 tests/106 files,62 Chromium tests/2files,e2e,complete build. Includes13 React product cases at that checkpoint. This predates grouped route initialization, API indices and worker registration.

Listener rollback now covers main/loopback bind as well as TLS; independent listener closes use allSettled so one failure cannot leave another listener open. `listener-rollback-tests-v1.log`65pass; `listener-rollback-tls-tests-v2.log`3pass including real occupied TLS port, zero new persistence, closed main listener and explicit same-instance retry.

Frozen fresh-source workload v3 exits0 but verdict is RED: cold p95[317.818,343.912,373.299,472.860,387.225]ms against unchanged455.240502ms. All RSS/event-loop/50health budgets pass. Diagnostic9processes (1warmup+8measured, not an acceptance workload) shows import and constructor variation, including constructor121.81ms. Runtime route methods were grouped per path to reuse hook/context setup;5 transport/TLS tests pass, but full frozen v4 remains RED at cold[510.140,407.814,522.689,425.445,437.155]ms. Other budgets pass. Original REDs and thresholds retained in v3/v4-verdict.json. Observed concurrent unrelated high-CPU processes; attribution is unproven and no user process was adjusted. Cold performance is still an open gate, not closed by the refactor or a retry.

OpenAPI3.1.1 / AsyncAPI3.0.0 operation indices plus canonical schema-ID/hash/direct-payload mappings generated from the checked registry/entry ledger. Exported through contracts package; build rejects drift and check:boundaries includes check:api-index. Canonical JSONSchema2020-12 refs retained; AsyncAPI explicitly marks this custom schema format rather than silently treating it as Draft07. Operations without response schema remain explicitly incomplete wire coverage. Typecheck and3 index/transport tests pass (`api-index-typecheck-v1.log`, `api-index-tests-v1.log`). Package build `api-index-package-build-v1.log`exit0:29schemas99files. No claim full request/response/fixture/consumer matrix yet.

`scripts/test-web-compat.ts` runs current independent Device+Owner assets with a separately supplied old Gateway checkout. Original recovered pre-change source passed `old-gateway-react-v1.log`exit0 with `old-gateway-react-v1/compatibility.json` and `react-smoke.json`: UI pairing, dropped ACK readback after reload, explicit same-ID retry, unknown without replay and revoke clearing;35 network requests,3 loopback native submissions,0 page errors. Screenshot inspected. Original Gateway entry hash recorded; realProvider=false, no external account or existing native Agent controlled. This proves the named cross-version flow, not every old-Gateway feature combination.

Cross-origin legacy credential negative v1 failed before test collection (no tests ran): I mistakenly overlapped protocol generation with a test importing its generated exports. Preserved error; package build completed before the sequential v2 retry. Do not overlap package generation with tests consuming generated files.

GatewayWorkers now registers named before-ready/ready starts and ordered stop/drain callbacks. Constructed-but-not-started resources drain after partial bootstrap failures; stop is single-flight and explicit new start cannot overlap draining. Gateway stop requested during startup cannot reopen readiness or create persistence afterward. `registered-workers-typecheck-v1.log`exit0 and `registered-workers-tests-v1.log`68/68 across3files pass before the final deferred drain and explicit voice/Agent start registration cleanup. Further tests/full gate required for latest worker source.

## Protocol, worker drain and atomic source observation checkpoint

Latest worker cleanup plus pure protocol negotiation and Assistant HTTP extraction passed `protocol-source-workers-tests-v1.log`:103/103 across7files, exit0. Source live/hook observation, hook watermark and healthy status now share one UnitOfWork; injected health-write failure leaves no observation, current projection or health row, and retry accepts exactly once. Scanner uses the same live ingestion application path; external Connector batch keeps its existing transaction.

Feishu/push management and signed callback HTTP moved to typed adapters. `http-entry-matrix-tests-v1.log`exit0:44/44 across4files, including every registered non-static HTTP operation unauthenticated on both Node and Fastify, with no device/event writes. This is complete registered unauthenticated-entry coverage, not all authorized branches/effects. `integration-http-typecheck-v1.log`exit0; API generated index refreshed v3 for the actual handler ownership.

Cross-Origin credential migration negative v2 exits0:1pass/13unselected. Real independent Device origin retains unbound legacy data locally, initiates a new pairing and does not send the legacy Authorization credential or display the old private pending text. It does not claim complete WS frame inspection. Platform catalogue Web rows now name the verified flows and retain partial acceptance.

Device Activity query extraction continues: application-level authorization/projection and delivery recording are shared by HTTP/WS/Assistant, with Assistant unread queries preserving their no-delivery-write semantics. Typecheck v1 exit0; targeted regressions running. No final fixed candidate yet.

## Device query and HTTP response contracts continuation

Device Activity query application now owns authorized inbox/history/sync projection and delivery effects; transport keeps envelope formatting. `device-query-typecheck-v1.log` and `device-query-lint-v1.log`exit0. `device-query-tests-v1.log`85/85 across4 existing files pass (one supplied filename, assistant.test.ts, does not exist and did not execute). Added a real Gateway regression proving Assistant unread does not write delivery/audit while HTTP inbox records delivery once. Added React quota parity for unknown/>100/stale/DND, narrow viewport, no private account storage, and delayed-response revocation. Both selected cases pass `query-quota-browser-v1.log`:2pass/25unselected.

Nine additive Device HTTP envelope/receipt schemas bring the canonical set to38; existing1.0/1.1/1.2 schema bytes remain unchanged by this addition. Public SDK validates wrapper keysets, mutation receipt activity/event identity, and presentation receipts/envelope. API index corrected preferences update to revision-only receipt. `http-contract-packages-v2.log` failed on an explicit validated-body cast; root typecheck additionally caught optional test release callback. Fixed both without weakening validation; v3 package build and `http-wrapper-tests-v1.log`25/25 across3files exit0. Follow-up review retained canonical Activity/Event semantic checks (duplicate action IDs etc.) in addition to wrapper schema checks; semantic negative added.

`http-wrapper-full-gate-v1.log`exit1:1633pass/2fail across108files (1635tests). Subsequent standalone Chromium/e2e/finalbuild NOT_RUN. Lifecycle failure exposed a changed original start-Promise contract when stop occurred during initialization; restored normal completion of the in-flight start while readiness stays false and stop drains resources, preserving the original test. The newer pre-persistence stop case now checks the same resolved address, no DB creation and closed listener. `lifecycle-wrapper-sw-tests-v1.log`:3pass/1fail/106unselected; lifecycle and SDK regressions pass, legacy-service-worker migration still fails. Replaced indefinite serviceWorker.ready wait with a bounded exact-controller check; failure is now localized to replacement worker activation, with diagnostics in progress. Do not treat this UI gate as passed.

SW diagnostic v2 shows no replacement registration after successful legacy retirement. Root cause is the existing endpoint test invoking the full build inside Vitest's NODE_ENV=test; Vite emitted development React and removed import.meta.env.PROD, so the test build overwrote production artifacts without Device SW registration. Added cross-platform `scripts/build-react-web.mjs` to explicitly set production for build subprocesses. Deliberate `NODE_ENV=test` build exits0 and real migration/offline test passes `sw-migration-production-v3.log`:1pass/14unselected; original RED retained. Bounded controller checks now require the exact new worker script rather than merely any controller.

`http-lifecycle-tests-v2.log`96/96 across4files pass, including unchanged original stop-during-initialization test, no-persistence stop regression, duplicate action semantic rejection, and18 portable HTTP schema vectors on Node/browser. Fixed missing agent-input validators in the public ./browser/r6 export. Contract index now maps all38 schemas to consumer/fixture/test source pointers; these are not independent execution evidence.

`http-wrapper-full-gate-v2.log` through original isolated runner exits0:1636tests/109files,62Chromium/2files,e2e,complete Gateway/Web build,mirrors and dependency boundaries. Later documentation updates clarify current default React versus explicit legacy rollback and reproducible production build environment. This checkpoint does not close the still-open cold startup performance gate or all AF00–AF08 acceptance.

Supplemental media workload prepared before candidate measurement:5repeats,5warmup+20measured per repeat,4800PCM bytes from an owned loopback SSE fixture; preview creation to first fetched audio bytes, start-permit RTT and explicit media-cancel RTT. Same2ms ready polling and25single provider submissions per repeat; no paid/real provider, physical playback or Agent cancellation. Original saved source is measured first. Freeze added budgets as max original round p95 + max(20% of max,3*MAD,0.5ms), matching the previously recorded supplemental workload policy. This is a late baseline-coverage repair, not an initial all-dimensions freeze.

Latest source performance checkpoint v5 exits0 and all unchanged budgets pass: cold p95[327.310,322.410,348.258,327.689,357.119]ms; max RSS146767872B; max event-loop p9511.042815ms; all50health p95<=2.189458ms. Original v1/v3/v4 REDs remain and their host-scheduling attribution is still unproven. No unrelated processes were stopped; diagnostic process observation saved separately. Latest daily Gateway PID44243 remains the pre-existing Node process.

Media original/candidate benchmark commands and verdict exit0,125single synthetic SSE calls each. Frozen limits: first audio bytes11.290667ms/start permit5.255850ms/cancel2.516792ms; candidate max round p95 respectively7.626500/2.473875/2.468542ms. Queue original/candidate commands and verdict exit0:5repeats,2warmup+10samples,authorized HTTP enqueue behind an active owned protocol turn, Device WS closed,5ms SQLite observation with no API query/manual tick driving dispatch. Frozen limits33.345551ms enqueue/22.636900ms autonomous dispatch; candidate maxima29.161084/20.195791ms. Provider=false and physical audio/Agent=false boundaries are preserved.

Latest sync workload command/verdict exit0: snapshot p95[20.920,21.555,21.653,21.186,21.338]ms and delta[3.982,4.297,4.376,4.207,4.241]ms under unchanged73.80855/20.1340992ms limits. These are source/host workloads; release-artifact startup and physical weak-device heap remain separate.

Portable Node and browser newcomer examples now also execute all18 new HTTP response positive/forbidden-property vectors from the packed contracts artifact. Root full gate predates this example-only change; upcoming tarball/typecheck gates verify its actual exported execution.


## Local delivery and native conformance checkpoint

`local-delivery-checkpoint-v1/results.json`: all8 selected commands executed, exit0; contracts tarball14steps (`artifacts/architecture-package-LyzgMb`), workspace consumption, dual Web delivery, temporary installer lifecycle, desktop31nativechecks (`artifacts/architecture-delivery-AJd25K`), typecheck, asset inventory and diff whitespace. New18HTTP vectors execute from actual Node/browser tarball exports. No signed public release or daily runtime replacement.

`native-conformance-checkpoint-v1/results.json`: all5 selected commands executed, exit0: Swift package tests, Linux display core, GT3 Node and Python tests, Android core tests plus Companion/Display/Wear assemblies and three lint variants. Six shared1.2.0schemas retain original exact hashes (`shared-contract-final-comparison.json`). Platform physical/signing/background/soak acceptance remains separate.

Authorization application now owns quota grant filtering and restricted account projection; all existing Gateway HTTP/WS consumers delegate to that authority. This is subsequent source work and requires impact revalidation.


## Application authority and transport separation continuation

Quota grant/redaction moved to QueryAuthorization;36selected regressions passed. GatewayProtocolAdapter now owns HTTP/WS state and protocol handling behind a typed context; its device repository port has no database handle. SQLite/ChannelStore assembly stays in the composition root. Activity read/dismiss/reply commands share application authorization and exactly-once publish behavior across HTTP/WS/Assistant/IM. Channel query/projection moved into channel application. Pairing creation and audit now use one transaction; rollback fault regression added.

`protocol-adapter-typecheck-v1/v2.log`exit0. Lint v1 found this-alias policy violation; changed composition capture to an explicit runtime accessor. `protocol-adapter-tests-v1.log`96pass/5files; two supplied nonexistent names(device-profile.test.ts,feishu.test.ts) did not run; actual Feishu suites selected for v2. This was before pairing transaction and channel-query extraction; final checks pending. API indices refreshed for the new handler path. Platform catalogue now records actual named build checkpoints and separate external boundaries instead of stale blanket NOT_RUN build fields; no signing/device/maintenance promise inferred.


`protocol-adapter-tests-v2.log`106/106 across6files exit0, including actual Feishu suites and pairing audit rollback. Lint v2 exit0. Added public `createRequestId` using Web Crypto UUIDv4 when randomUUID is absent; all new Web request identities and SDK audio use it. Real-browser UUID fallback test passes1/1(15unselected). No weak random source introduced.

React parity v1 failed two guessed text locators; corrected to actual product messages. v2:1pass/2fail(15unselected). Accessibility passed; Avatar assertion sampled a transparent top pixel after vertical dragging, so v3 verifies both dragged coordinates survive export/import and explicitly restores the original crop before retaining the original opacity assertion. Offline convergence exposed a real React regression: unfiltered full sync cache kept read/dismissed items in the inbox. Inbox now filters unread without altering cache/history; successful new actions clear earlier network errors. Earlier React-only test incorrectly expected read rows in inbox; it now checks history and creates a separate unread object for scope/revoke assertions, preserving the legacy contract. v3:4pass/14unselected exit0 (independent origins, Studio drag/restore/render, HTTP failure/same-ID reply/offline convergence, keyboard/ARIA/200percent). Accessibility tree and both screenshots were captured; Device screenshot inspected. Human screen-reader evaluation remains distinct.

`protocol-ui-full-gate-v1.log`exit1:1639pass/1fail out of1640 Node tests. Failure is the WS ledger source scanner still reading bootstrap after transport extraction; scanner now reads the real protocol adapter, without changing expected branch coverage. Standalone Chromium/e2e/finalbuild were NOT_RUN in v1. Added a reproducible clean-source export verifier; next complete gate includes current source and tests.


`protocol-ui-full-gate-v2.log`exit1:1639pass/1fail(1640tests/110files); the WS ledger scanner now passes. Remaining failure is immediate focus restoration after modal Escape under full-suite load. Dialog focus lifecycle now uses useLayoutEffect so opening/cleanup restore focus before paint; the original focus assertion is retained. `dialog-focus-browser-v1.log`2pass/16unselected exit0. Chromium/e2e/finalbuild remained NOT_RUN in v2; full v3 is still required.

Official OpenAPI3.1 and AsyncAPI3.0 meta-schemas downloaded with URL/SHA256 in `api-metaschema-v1/sources.json`. Initial AJV trial failed on a duplicated built-in Draft07 ID; second trial validated AsyncAPI but misresolved OpenAPI dynamic anchors in parameter schemas. Unmodified official schemas and generated documents pass Python jsonschema4.25.1(Draft202012/Draft7 + FormatChecker) in a temporary uv environment: `python-results-v1.json`, command exit0. This validates document structure/common formats, not missing operation payload coverage or external service behavior.


## Clean source and accessible layout checkpoint

`clean-source-v1/results.json`: all3 selected/executed commands exit0: offline frozen-lock installation, complete build, all workspace typechecks. Export includes the current tracked/untracked source and hashes, no Git metadata or prebuilt node_modules; only the dependency cache is reused. This does not claim a clean physical machine or signed release HEAD. Both Device and Owner 200percent screenshots have now been visually inspected: narrow layouts reflow, settings remain reachable; automated keyboard/ARIA evidence does not substitute for human screen-reader evaluation. Full gate v3 is running against the focus lifecycle fix.

`protocol-ui-full-gate-v3.log`exit1:3237 tests passed,220 suites passed/2 failed out of222. Fresh-source pnpm11 installation retained a project snapshot under the existing ignored .pnpm-store; Vitest recursively discovered duplicate suites there, including a Node-test-runner-only GT3 file, and duplicated build tests raced generated contract exports. Root suite collection now excludes only .pnpm-store/**, consistent with dependency-cache lint exclusion; no original test or assertion removed. V4 reruns the full original selection plus additions. V3 standalone Chromium/e2e/finalbuild NOT_RUN.

`protocol-ui-full-gate-v4.log`exit0:110 Node suites/1640 tests,62 standalone Chromium tests,synthetic e2e and complete final build. Root product scenarios include18 real Chromium tests. Dependency-cache exclusion removed only duplicated snapshot discovery; original test scope/assertions/time limits remain. Vite500kB chunk warnings persist (about1.6MB JS), not suppressed or represented as a passed bundle-size budget. Latest eight-command delivery runner v2 is running sequentially.

Latest `local-delivery-checkpoint-v2/results.json`: selected8/executed8/pass8/retry0/skip0; all exit0. Dual Web/Gateway artifact `artifacts/architecture-delivery-pIPcZK`; temporary offline installer `artifacts/architecture-delivery-npwZPJ`; actual Mac DMG/native31 checks `artifacts/architecture-delivery-9sjEsy`. Package/typecheck/assets/diff all pass. These are unsigned/ad-hoc local artifacts, not public publication or new Developer ID notarization. Latest source+sync+media+queue frozen workloads and original/current packaged startup now run sequentially.

Final source/performance runner `final-performance-results-v1.json` executes6 commands, all exit0; verdicts all PASS. Source cold max330.031ms/RSS144719872B/eventloop11.075583ms/health1.569542ms; full snapshot21.832042ms/delta4.622834ms; media first-byte8.01325ms/start2.140833ms/cancel1.882375ms; queue enqueue27.660375ms/autonomous dispatch20.500542ms. All original frozen thresholds unchanged. Original artifact163manifest hashes verified; new packaged-startup budget frozen before current measurement:292.591601ms/RSS140628787B/eventloop11.594956ms/health3.101ms. Latest artifact maxima204.235417ms/135217152B/11.067391ms/2.103167ms pass. Late supplemental baseline timing remains explicit; physical weak-device/audio/provider acceptance is not inferred.

`old-gateway-react-v2.log`exit0: latest Web against the preserved original Gateway passes the actual separate-origin pairing/request/unknown/revoke flow. Latest Mac native panel screenshot inspected. Final documentation audit filled the previously missing ADR/change log and contribution templates; action revision pinning is being verified from upstream refs, not invented.

CI audit:16 references across5 jobs now pin40-hex upstream commits, retaining the previously selected action major versions and contents:read permission. Five upstream tag lookups passed; checkout lookup stalled, was stopped with its owned HTTPS child, and its commit was resolved by GitHub API. Sources saved in `action-revisions.json`/`checkout-action-ref.json`. YAML parses and all16 pins/permissions validate; remote execution remains NOT_RUN. Contribution templates and ADR/change log added. No global settings or remote permissions changed.


## 最终本地交付与 DoD（2026-09-30）

结论：当前宿主直接完成了授权范围内可执行的 AF00–AF08 代码、工程、文档与本地制品候选；所有下列具名本地最终检查通过。**整体完整实施验收仍未完成**，因为真实第二控制源成功闭环、各平台正式设备/签名/持续运行、人工读屏、权利/维护承诺和远端发行条件尚未齐备。没有独立 reviewer，本地自检不称独立 GREEN。未 commit、push、merge、公开发布、改全局配置或替换日用实例。

以下是当前状态；上文所有按时间追加的 IN_PROGRESS、旧失败和待办是历史证据，不覆盖本节。

| Canonical DoD | 已实施并验证 | 仍未关闭 |
|---|---|---|
| 1 独立构建/版本化 | 五 workspace、独立 Gateway/双 Web/公开包；最新旧 Gateway 兼容流程通过 | 公开 registry/Web 发行未授权；未虚构稳定 N/N-1 发行历史 |
| 2 核心边界/写入权威 | application/ports + adapter/组合根，AST禁边/循环负例、事务和worker门通过；入口/领域映射齐备 | 台账写表是上界，不是全部授权分支的动态效果证明 |
| 3 仓外设备/Connector消费 | architecture-package14步骤，workspace tarball9步骤，Node/browser/C和HTTP host实际仓外执行 | 合成 Connector 不是真实第二Provider |
| 4 兼容与不可退化语义 | 原协议、三种sync、grant/撤权/TTL/重复/unknown/媒体绑定/恢复负例纳入完整1640测试与62浏览器；旧1.2schema字节保持 | 所有外部系统/物理设备组合并非穷举 |
| 5 AF06-A / B | A注册/生命周期/实例权限和仓外host通过；B OpenCode adapter及实际失败lookup已验证 | B完成结果及相应真实恢复闭环因Provider403受阻 |
| 6 平台产品 | 28行catalogue，实际Apple/Android模拟器、Harmony未签名build、GT3、Linux/Qt和firmware证据；Mac31项原生制品走查 | Windows/Intel/物理设备/权限后台/断网长稳/签名按各平台保留NOT_RUN，维护归属未确认 |
| 7 公开工程/来源追踪 | 治理/安全/行为/贡献/ADR/变更/模板、许可候选、资产盘点、固定Action提交、NOTICE/CycloneDX/源码及制品hash已提供 | 330未知权利资产、历史公开范围、维护与支持承诺、新签名/远端required CI/正式公开发行未关闭 |
| 8 新人路径/恢复说明 | 客户端、Connector、C平台三入口实际仓外运行；干净导出、临时安装/升级/卸载/隔离恢复；说明不依赖本聊天 | 人员培训/人工评测不能由自动测试替代 |

### 最终具名验证与制品

- `protocol-ui-full-gate-v4.log`: exit0，110 Node文件/1640测试，62独立Chromium测试，E2E和完整build。18个React真实浏览器场景包含在前者中，不另加到总数；原62测试保持。前v1/v2/v3的RED和fail-fast未运行项保留。
- `local-delivery-checkpoint-v2/results.json`: selected8/executed8/pass8/retry0/skip0。合同包14子步骤、workspace包9子步骤、双Web/Gateway交付、临时offline安装生命周期、Mac31原生检查、typecheck、资产一致性、diff检查均exit0。
- `native-conformance-checkpoint-v1/results.json`: selected5/executed5/pass5；Swift core、Linux core、GT3 Node/Python、Android core + 三产品build/lint。详细平台build/simulator日志与跳过/先前失败在catalogue和上文；不将模拟器计为真机。
- `clean-source-v2/results.json`: 最新源码在无Git元数据/无预编译输出的新目录，offline frozen-lock install、complete build、全部workspace typecheck3/3通过。复用依赖缓存，不是新的物理电脑或干净release HEAD。
- `old-gateway-react-v2/compatibility.json`: 新双Web连接保留的原始Gateway，配对/请求、ACK丢失/同ID显式重试/unknown不重播/撤权通过；真实Provider=false。
- `final-performance-results-v1.json`及各`*-verdict.json`:6个测量命令均exit0，源码/同步/媒体/队列/原始与当前制品启动全通过；原预算不变，补充基线时间如实记录。弱端heap/物理播放不在本机结果内。
- `api-metaschema-v1/python-results-v1.json`: 官方OpenAPI/AsyncAPI未修改元schema和生成文档结构校验通过；未绑定payload的操作仍显式表示覆盖缺口。

最新交付目录：`artifacts/architecture-delivery-pIPcZK`（Gateway、双Web、client、Connector、manifest/NOTICE/SBOM）；`artifacts/architecture-delivery-npwZPJ/npm/anyvia-gateway-local-0.1.0-local.1.tgz`；`artifacts/architecture-delivery-9sjEsy/Anyvia-0.1.0-local-arm64.dmg`。Mac为ad-hoc、notarized=false、published=false。历史Developer ID包不可作为本次字节的签名证据。

最终身份在 `artifacts/modular-foundation/final-candidate.json`，使用实际HEAD + 宿主git-diff-v1算法；`final-untracked-files.json`单独覆盖untracked内容/模式，`final-source-files.json`覆盖全部非忽略源码。身份文件不写回候选避免自引用。`final-artifact-verification.json`逐个验证三个最新制品manifest全部列出的文件，并比较制品构建后的源码差异；后续仅文档/贡献与CI配置变更，不冒充完全相同的全文件候选。新增CI配置经过解析/pin/最小权限检查，未远端运行。`final-checks.json`保存收尾退出码。

### 已实施但验收受阻：恢复条件

1. **AF06-B真实服务**：提供明确授权的可用Provider/model与本任务专属OpenCode1.18.33实例，按`examples/connector-host/README.md`固定目录、实例revision和target。重做实际create/inspect/append/完成lookup、丢回执unknown核对、断线/重启与撤权；保留旧403记录，不启用付费回落或控制已有工作会话。
2. **平台与人工验收**：按`docs/platform-catalogue.json`提供指定OS/CPU/SDK和本任务专属设备/签名条件；在原有用例下执行物理麦克风/播放/后台/权限/断网/恢复/长稳与弱端资源测量。Windows需先协调独立回传候选源码、ACL/native生命周期修复和真实Windows环境；Intel需独立宿主。人工读屏需真实VoiceOver/读屏使用验收，ARIA快照不替代。
3. **权利与支持**：owner核定330未知资产及将公开Git历史范围、许可证、维护者/备份reviewer和OS/设备承诺。根LICENSE/CODEOWNERS未臆造授权或责任；Apache候选与第三方NOTICE保留。确认后才处理公开范围，不自动改写历史。
4. **独立/发行门**：需要独立验收时另行授权通道；正式发行需授权clean commit、全required远端CI、对应制品签名/公证与正常安全策略干净机器安装。保留Windows回传后统一公开发行的既定边界；本任务没有执行发布。

### 未实施或未采用的部分

- Node24默认切换未采用：SQLite12隔离原生崩溃；SQLite13修复依赖更高Node-API，不能覆盖原Node22.13下限。按已授权回退保留Node22.23.2，TS7已采用。node:sqlite及Qt6没有替换默认驱动/板型，独立spike证据支持保留现状。
- 未为没有可核实现存消费者/维护者的U类产品新造SDK或声称支持；未将独立在途Windows/外仓设备工作强行并入此候选。缺实际实现和构建入口的项目在catalogue保持明确空值和未验状态。
- 未实施公开许可证生效、维护者任命、全球配置/日用迁移、正式远端发布；这些分别缺权利决定/确认或不在本次授权终点内。其恢复和发布流程已准备。

复现与迁移/回退操作以 `docs/architecture-development.md`、`docs/architecture-delivery.md`、`CONTRIBUTING.md` 和 `docs/adr/0001-modular-foundation.md` 为准。旧业务账本、unknown、已撤授权和cursor不能通过数据库回滚复活。

证据收尾v1因内部目录symlink被清单脚本误判为nested repository而退出1；未改产品，清单按原始link文本与mode计hash后重验，原`finalize-evidence.log`保留。首次CI汇总追加因前一步未生成final-checks而ENOENT；YAML/pin校验本身已执行，通过记录独立保存。最终结果以v2与final-checks为准。


## 继续实施：Linux / x64 和剩余工程核验（2026-09-30）

用户要求继续完整实施。上一节最终身份/制品是保留的前一检查点；本轮以`artifacts/modular-foundation/continuation-20260930`保存新增证据，不覆盖旧预算/RED。发现本机具备Linux容器与Rosetta x64可执行条件，不能把这些全部归为缺物理宿主而停止。Windows已有独立dirty-free checkout，先只读核验，不覆盖/接管其工作。

Linux v1固定Node22.23.2、pnpm11.20.0、Playwright1.62.1镜像，非root执行；install与真实SQLite启动通过。完整gate exit1：1628pass/8fail/4原平台skip（110文件）。三个旧迁移测试因浅导出缺91abbe Git对象/宿主bind ownership；build/preflight另有bind权限干扰。下一轮用容器原生文件系统与所需旧对象，保留原负例，不添加全局safe.directory。实际CI contracts job也补fetch-depth:0，旧迁移用例不能在默认浅clone运行。

IPv4-mapped unspecified的Node原始listen地址在Linux保持::ffff:0.0.0.0，macOS返回::；测试改核canonicalListenHost(probed.address)==::，实际Gateway授权前拒绝、授权后明确绑定::的断言保持。两项Web时序：Escape断言先等待原对话框hidden再核原焦点；撤权会取消请求，不能只等已取消请求的response事件。迟到quota测试改为等待实际撤权后的连接界面，断言132%已清除，再释放已获取响应并等fulfill尝试完成，最后继续核无缓存复活；原60秒预算不变。


### 继续实施最终检查点（2026-09-30）

本节取代上一节“最终本地交付”的当前状态，旧身份、旧制品和失败日志均保留。没有新增 Agent 或真实付费 Provider 调用；日用实例未替换。

- 修复 `useNavigation` 延迟主区 focus 抢走后续焦点的问题：只有焦点仍在原触发元素或body且没有打开dialog时，才执行导航focus；原键盘详情关闭回焦断言保持。
- quota测试修正前一次DND刷新与下一次拦截之间的竞态：先等真实响应完成及按钮恢复，再开始迟到响应场景。撤权明确呈现“连接设备”，未增加原60秒上限。Linux定向v3 focus通过/quota超时，v4仅快照内阶段诊断两项通过，v5正式源码两项通过；最终Linux/macOS全量中也均通过。
- SDK仓外安装脚本从强制offline改prefer-offline。v6在干净Linux npm缓存缺AJV时真实失败，v7允许正常获取依赖后9项仓外验证通过；这不是离线安装测试降级，独立的产品offline installer原测试保持并通过。
- CI真实需要旧迁移Git对象，contracts job `fetch-depth: 0`；Linux原始mapped IPv4地址按既有canonical函数比较，Gateway实际绑定和授权拒绝原断言不变。远端CI未运行。

| 环境/选择 | 最新结果 | 证据（相对 `artifacts/modular-foundation/continuation-20260930`） |
|---|---|---|
| Linux arm64 Node22.23.2容器 | 完整gate exit0：109文件通过/1原平台skip，1636测试通过/4原平台skip；62 Chromium、E2E、完整build通过；合同包通过 | `linux-v6/results.json`、`linux-v6/3.log`、`linux-v6/4.log` |
| Linux仓外SDK/交付/安装 | 4命令选择/执行/通过，包括安装依赖；SDK9子步骤、交付浏览器、offline临时安装升级卸载均exit0 | `linux-delivery-v7/results.json` |
| macOS x64 Rosetta | 官方Node校验和、实际x64 SQLite启动通过；SDK/交付/installer/desktop四命令exit0，DMG31原生检查通过 | `mac-x64-v1/results.json`、`mac-x64-v2/results.json` |
| macOS arm64 | 完整gate exit0：110文件/1640测试+62 Chromium/E2E/build；SDK和最新desktop exit0、DMG31项通过 | `mac-arm64-v1/results.json`、`mac-arm64-v1/1.log` |

Linux为带SYS_ADMIN及隔离seccomp配置的任务容器，以非root运行，允许真实nested bubblewrap；不宣称默认无特权容器兼容。只停并删除本任务容器。x64初次因临时导出未指向已安装Playwright浏览器而delivery失败；补任务级浏览器路径后通过，未安装全局配置。浏览器UI在本机arm64 Chromium运行，Gateway/SQLite/原生desktop实际x64；不是Intel真机或x64 Chromium验收。

新增制品：Linux交付 `linux-delivery-v7/artifacts/architecture-delivery-qjUqQE`，安装器 `linux-delivery-v7/artifacts/architecture-delivery-SPq6RY`；x64 DMG `mac-x64-source/artifacts/architecture-delivery-HS0TZc/Anyvia-0.1.0-local-x64.dmg`；arm64 DMG `artifacts/architecture-delivery-g4puD1/Anyvia-0.1.0-local-arm64.dmg`（此路径相对仓根）。两个Mac制品都是ad-hoc、未公证、未公开。各manifest全部文件hash和两个DMG校验和由本轮`final-artifact-verification.json`记录。

本轮未改Gateway性能路径、原生协议或原性能负载，上一检查点冻结性能证据继续适用于未改代码；新UI焦点与SDK安装脚本通过上述影响范围重验，不把旧性能测试称作新运行。最新身份为本轮目录的`final-candidate.json`及source/untracked清单。后续仅文档差异单列，不伪装源码全文件完全相同。

Windows独立工作树 `desktop-release-9303/Octoooo` 当前clean，HEAD `b087bbb50f0207d4b3b779b818ecc9bcce41c89e`；源码包含Windows11 x64/.NET10/WebView2、NTFS和LPAC模块。本任务只读核实其入口/依赖，不将另一候选冒充已整合。缺真实Windows环境及该候选交接验收，继续按原回传边界保留未完成。原330项资产仍无逐项再分发授权，盘点不能替owner断言权利。

剩余条件集中为：可用且获授权的任务专属OpenCode Provider/model；物理设备/Windows/Intel与正常安全策略安装、签名/后台/断网长稳；人工读屏；330项资产/历史公开范围及维护责任决定；独立验收与正式发行授权及required远端CI。授权终点仍是本地候选，未commit/push/merge或公开发布；整体完整验收未完成。


## 缺口复核、UI规范刷新与GitHub提交（2026-09-30）

用户追加范围：完整检查未实施项，先补缺口再完整刷新当前UI，对齐/边距/间距/状态和真实交互复查通过后提交GitHub。原先no-commit终点被本次明确授权更新；仓库实时确认仍为private，不将push当公开发行。2152文件与旧候选身份比对无漂移，新增恢复包位于仓外`anyvia-gap-ui-20260930`。原预算、历史RED与设备/Provider限制不变。

当前复核发现并补齐中的实际缺口：OwnerClient大部分成功响应缺集中契约校验；路由解释页面把实际string[] reasons误当对象数组，导致合法说明无法呈现。新增owner schemas及请求-回执身份校验，异常成功回执锁定管理端且提示先核对、不自动重发；保留Device/Owner身份隔离。协议索引同步补原漏绑的activity查询/已读及Owner使用操作，未将索引范围冒充全量wire-schema覆盖。

UI第一轮源码核查：React沿用整份legacy styles，顶层容器/nav/main宽度与留白尺度不一致；独立label/input及内嵌label表单混合，checkbox/相邻按钮/fieldset缺一致组间距。将按现有品牌P2/P3/P4/P5建立统一tokens和布局规则，完整覆盖Device9页、Owner11页及配对/登录/弹窗/空态/错误态；实际截图和几何检查保存到`artifacts/modular-foundation/gap-ui-20260930`。

### UI 刷新设计约束（2026-09-30）

沿用四主题与现有信息架构，将现代产品样式从 legacy 全局规则隔离。桌面使用稳定侧栏，窄屏使用单行可滚动导航；搜索放入公共页头。统一 4/8/12/16/24/32px 间距、44px 操作目标、表单标签与按钮组；设置排序采用同一行对齐，正文保留全文。验收覆盖 Device / Owner 页面、对话框、窄屏、字号与主题，并复跑真实浏览器交互和项目门禁。

### 本轮缺口修复与 UI 结果

- Owner 成功回执新增 25 类 JSON Schema 与公共定义；校验方法、路径和回执身份，非法成功体或 JSON 解析失败清空当前管理凭据且不自动重放，旧请求不能清空后来绑定的凭据。路由解释修复真实 string[] 原因无法显示的问题。
- Owner 校验器通过 `./owner`、`./browser/owner` 专用出口分离；Device SDK 禁止导入这些出口。Node 核心也不预加载 Owner 校验器，保留对应 schema 的哈希核验。Device 脚本约 1.59 MB，Owner 约 1.86 MB；Vite 大块提示仍保留，未调高警告阈值。
- 四主题保留；现代 UI 从 legacy 全局 CSS 分离。桌面侧栏、窄屏单行滚动导航、当前项自动可见、页头搜索与返回、统一 44px 操作目标及 8/16/24/32px 主要间距、表单双栏、Studio 与设置列表、对话框标题/关闭操作对齐；详情正文不再受旧两行截断影响。
- 真浏览器核验 19 个独立页面 × 4 个宽度（1440/768/390/320），另验 Owner 嵌入 Device、四主题、墨水屏、搜索弹窗和 200% 字号。矩阵几何记录检查页面横向溢出、操作目标高度、排序行和侧栏对齐；截图人工复查。真实语音供应商、读屏体验仍不是此矩阵的结论。
- CI 干净 checkout 的 installer/desktop job 补公共包构建前置步骤，避免仅在本地已有 generated 目录时可运行。

历史失败保留：`mac-arm64-v1` 在 legacy 客户端生成漂移处停止，生成同步后 `v2` 全过；`mac-arm64-v3` 单个 CLI 子进程遭遇生成模块短时缺失，未定位来源，原目录后续文件已存在，独立 `mac-arm64-v4` 全量 1648 + 62 及制品通过。该次 RED 不伪装成成功，也未通过删断言或串行化全部测试规避。

性能 `performance-verdict-v1.json` 的源码 RSS/启动与制品启动超原预算。随后拆分 Node Owner 预加载；`performance-verdict-v2.json` 的源码、制品、同步、媒体与队列全部通过原冻结阈值，原 RED 与样本保留。媒体/队列沿用受控本地 fixture，不表示真实 Provider 完成。

### 本轮最终本地验证与提交范围

本轮证据根为 `artifacts/modular-foundation/gap-ui-20260930/`（本地、不提交产物）。

| 范围 | 最终结果 | 证据 |
|---|---|---|
| Mac ARM64 完整 gate | 111 文件、1648 Node 测试；62 Chromium 测试；e2e、lint、typecheck、边界、生成同步与构建通过 | `mac-arm64-v5/gate.log` |
| Linux ARM64 完整 gate | 110 文件通过/1 文件跳过；1644 测试通过/4 原平台限定跳过；62 Chromium、e2e、构建通过 | `linux-v2/results.json`、`3.log` |
| 最终 UI 修正 | Mac、Linux 各19个真实浏览器场景通过；76页面/尺寸组合、四主题悬停对比度≥4.5、墨水屏/200%字号/弹窗/嵌入设备；92张截图 | `ui-final-regression.log`、`linux-ui-final/5.log`、`test-results/web-layout/` |
| 双架构 Mac 制品 | ARM64、Rosetta x64 各31项原生走查，DMG内容、签名结构、隔离安装/升级/卸载与恢复检查通过；仍为ad-hoc签名 | `ui-artifacts-final/results.json` |
| Linux 仓外制品 | 公共合同包、Device/Connector SDK、交付、安装均通过，实际Linux Node/SQLite | `linux-ui-final/results.json` |
| 旧 Gateway 兼容 | 从原恢复包重建完整旧源码，Gateway入口hash与原基线一致；新Device/Owner Web实测通过 | `old-gateway-final-v2/compatibility.json` |
| 性能 | 源码/制品启动与RSS、health、eventloop、同步、媒体、队列全部满足原冻结预算 | `performance-verdict-v2.json` |

最后截图复查补了一处浅色主题选中按钮悬停时低对比度，新增四主题断言。此后按影响重跑19项产品浏览器、62项Chromium、lint/typecheck，以及双架构Mac和Linux安装制品；没有把此前全量结果冒充未改动后的新一次全量执行。

GitHub提交范围为完整模块化底座、契约/SDK、平台适配、UI、工具链、文档和CI源码；保留在原私有仓库的 `codex/modular-foundation-ui` 分支，PR供审阅，不自动合并、不发布、不替换日用实例。启动前已有的 `s31_start.html` 是 ESP-IDF 网页下载副本，内容未改且与本轮实现无关，保留本地未跟踪，不混入提交。

**尚未关闭的外部条件**：真实第二Provider成功完成态（原免费模型403，未获新配置）；Windows独立在途工作及物理Intel/设备、正常系统策略下签名/公证、后台/长稳/人工读屏；330项资产权利及维护支持归属；独立代码验收与远端CI。已完成的本地检查不替代这些条件，整体AF00–AF08完整验收仍未完成。远端CI须在push后读取实际结果，不在本地记录中预记GREEN。
