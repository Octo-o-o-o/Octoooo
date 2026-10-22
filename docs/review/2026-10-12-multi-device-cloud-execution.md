# 多设备 Agent / 云端实施记录

当前状态（2026-10-19 完整上下文成本复核）：SLO仍FAIL。本轮metadata发送、锁后收批、同预算Linux位置三候选均未过原门槛短窗，全部撤回；未晋级本轮正式四拓扑。PG kernel按本轮开工字节恢复。保留有界成本/全槽位等待观测、短窗口入口和全部失败证据，详见末节。没有提交、推送、部署或修改日用实例。

候选：`/Users/wangyixiao/.codex/worktrees/multi-device-agent-cloud-20261012/Octoooo`，基准 HEAD `f7196890767e3fe377f2c90d6053d22583e8281c`。
仓外证据：`/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261012/implementation-20261012T082042`。
输入与原工作树保护清单：`input-manifest.json`、`source-before-files.json`、`source-before.patch`。仅复制 docs 入口、架构、实施提示、方案评审；iOS 并行改动未复制、未修改。

Node 22.23.2、pnpm 11.20.0；Python 3.12。主机既有 PG16 和日用 Anyvia 不属于本任务。测试 HOME、依赖 store、浏览器均隔离到候选/证据目录。

基线：冻结 lockfile 安装、公共包构建、6 文件原链回归均通过，80 tests；逐条 argv/退出码见 `baseline-proxy-results.json`。之前直接 registry 访问失败；两次长调用清理回执异常，已核无本任务进程残留。没有把这些调用记为通过。通过现有 `127.0.0.1:7897` 系统代理完成依赖准备，未修改全局代理。

验收以正本 §13、实施提示 §6–7 为准；本文件是唯一进度/结果记录。源码自检与真实服务、平台安装、独立验收分别记账；未知结果保留，禁止将 fixture 折算成真实验收。

## 当前施工快照（2026-10-12 03:46 UTC）

本地已写入：共享 Host 合同/JWS/分帧、原链完整事务、SQLite/PG 17.11 适配及 RLS/FK、scope vault、资源预留/effect 槽、出站 WSS/HTTPS、持久 journal/supervisor、Codex/ACP 执行端口、精确人工决定、来源披露/产物、快照、受限 IaaS 清理，以及独立 execution Gateway/Web 模式。旧 AgentInput 的孤儿恢复与 create 原子固化也已改造。均是未提交源码，不能按文件存在计验收完成。

已运行的阶段自检（均早于最终冻结，后续按影响重验）：
- `baseline-proxy-results.json`：冻结安装/公共包构建/旧链 80 tests 通过。
- `legacy-transaction-regression.json`：旧链 80 tests 通过；之后 PersonalVault/Dispatch thenable guard 仍需最终回归。
- `pg-conformance/results.json`：本任务临时 PG 17.11，应用角色版本/RLS/pool/回滚/双 worker/缺同步保护 5 项通过，容器已清理；真实 HA 未运行。新增 SQL 不变量后须重跑。
- `core-resume.json` / `core-recovery.json`：6 文件 20 tests 通过，包含真实本地 TLS + 合成原生协议进程闭环。不是实际 provider、远程设备或独立 GREEN。
- `packages-resume.json`：公共包构建通过；`types-resume.json`：当时类型检查通过。新增 UI 后最近类型检查尚有待修项，`lint-recovery.json` 也有一项待修；不能沿用旧结果。
- POSIX workspace openat 负例在真实 macOS 内核下通过；不证明 Windows 句柄或云 VM 隔离。

当前补齐中的入口：`execution-admin.ts`（私有新安装初始化）、配对/证书轮换、WebAuthn 本地登录、授权/邀请管理、`execution-migrate.ts`（一致导出和隔离导入）、`agent-host-service.ts`（当前用户唯一服务、drain/卸载保留数据）。这些新入口仍需类型/运行/故障注入验证；目标切权工具、清理 API 能力证明、三 OS 服务及平台签名不可由隔离导入或 test-key 抵扣。

仍未完成的本地范围包括：产物 8 MiB 分块/孤儿清理及 Host 工作区原链闭环、完整恢复/HA/压力/长稳 runner、Host 包与真实 macOS 服务生命周期验证、UI 浏览器走查、完整门禁、展开 A01–A31 的每个子场景和支持矩阵，以及用户/运维文档。不得把这些项移到外部 BLOCKED 来掩盖尚可执行工作。

真实 provider/IaaS、其他物理 OS/设备、公网与企业代理、72 小时真实混合长稳/月度窗口、正式平台签名/发行及远端 CI 没有相应授权或条件，保持 NOT_RUN/BLOCKED。任务继续从同一候选和仓外证据目录施工；所有曾失败的日志继续保留。

### 更新（2026-10-12 04:24 UTC）

- `root-build-product.json`：完整本地构建通过（公共包、三种 Web 模式、Gateway、Agent Host）。此前 `root-build-preaccept` 因 API 索引未再生成失败，日志保留，已再生成后重验。该构建早于后续 vault/cache 修改，收尾须重跑。
- `browser-prepare.json`：当前 Chromium 1248 下载到候选 `.playwright-browsers` 成功；未全局安装。
- `ui-first-runner.json`：浏览器版本缺失且旧测试入口启动失败未及时关闭 fixture，硬超时结束；已核无该脚本/合成 native 子进程残留。`ui-second/results.json` 5 项通过：实际构建 UI 对实际隔离 TLS 后端提交/结果/共享/drain/移动布局，截图也在该目录。随后修复导航 hover 可读性、原生 dialog 焦点、迟到读取/撤权缓存，须对最终 UI 重验。
- `expanded-recovery.json`：8 文件 24 tests 通过，新增 OIDC/PKCE/nonce/刷新重放/撤销、SQLite 一致导出→隔离导入及独立撤权锚点恢复、WSS 阻断后 HTTPS 长轮询闭环。均为合成身份/数据，未算真实 IdP/provider/迁移切权。
- `types-expanded.json` 与 `lint-expanded.json`：当时类型与 lint 通过。之后增加 private vault 读取约束及 Gateway 单写者锁，仍待影响重验。

后续不能遗漏：最新 SQL/PG 复验及真实本机临时 HA；迁移档案目前只可隔离导入，实际独占切权/切回入口尚待补齐；产物分块/工作区 effect/托管前置资源回接；完整公平/负载/长稳入口；Host 包及当前用户临时服务 install/upgrade/drain/uninstall 验证；本地 passkey/配对/证书轮换纵向验证；弱 Surface 接入；A01–A31 子场景、SLO与平台/provider 矩阵；required 六门、平台适用门和最终候选 hashes。没有后台在途 runner，普通任务不另建流程账本或外派。

### 最新资源与验收补记（2026-10-12 04:31 UTC）

`pg-constraints` 失败后修正 PG JSON 数值表达式的括号，`pg-constraints-fixed/results.json` 五项重验通过。两次容器均已停止并删除。发现镜像默认匿名卷未随普通 `docker rm` 删除；根据 Docker mount 事件与本任务容器 ID 的实际关联，确认并删除两个卷（`docker-volume-audit.json`、`docker-volume-cleanup.json`）。最早一次测试的 mount 事件已不在 Docker 保留窗口，不能凭创建时间推断归属并删除，遗留归属核验保持 UNKNOWN。原 `pg-conformance/recovery.json` 的无残留记法不足以覆盖这个卷问题，不能据此声称所有卷已清理。后续 runner 已改为 `--rm`，应再核实际回执；禁止清理无归属证据的匿名卷。

最新 `types-expanded`、`lint-expanded` 均通过；之后的 vault 约束/Gateway writer lock/PG 表达式与 runner 清理修改还需按影响重验。当前无在途 runner、没有真实 provider/IaaS 支出、没有提交/推送/部署。保留所有失败及未知项，不在换上下文时注销它们。

### 工作区接入进行中（2026-10-12 04:51 UTC）

新增 `apps/agent-host/src/workspace-connector.ts`，固定 commit、关闭 Git hook/filter/submodule、在 prepare 完成只读准备后同步 spawn 唯一副作用入口，隔离 checkout/patch-only；Supervisor/Main 现已接类型化 workspace target。Gateway 的 PersonalDispatch workspace delivery/evidence 路径开始接入。尚未验证该新路径，当前 patch 回执只有 64 KiB 上限，必须接后续分块产物通道；工作区前置 intent/UI、托管 ready 回接、强 OS 隔离仍不能标完成。最新类型错误由 workspace/native union narrowing 引入，已补分支条件，须再运行。

后续审查要具体核：native request numeric/string 身份不能混同、stdin/HTTP 真 I/O 边界、approval 参数须进 scoped vault 且 Host 通知需持久 outbox、依赖 effect 终态、device generation、源时钟/vault 代际、late billing 的全部子 effect、完整 SQL 不变量/索引、迁移导入流式边界与实际独占切权、Host 安装器 CLI/当前用户服务、完整 SLO 及 72h/真实 provider/OS runner。不凭类型或 synthetic proof 宣称强隔离/真实原生通过。

### 最新验证（2026-10-12 06:07 UTC）

- `artifact-tests.json`：2 tests 通过，实际 8 MiB+17 字节分块对象合成、缺块/哈希/配额/重传/下载撤销、过期暂存清理。不是云对象存储验收。`sealed-approval-tests.json`：3 文件 11 tests 通过；审批原始参数已 scoped vault 封装，Host 增加持久通知 outbox，numeric/string native request 身份用类型+上下文摘要区别。
- `enrollment-localhost/results.json`：3 项通过，本地真实 TLS、Chromium 虚拟 WebAuthn 的密码学登记/login、强认证下指纹认领、CSR 证书交付与登记凭据重放拒绝。前几轮 TLS Ed25519/IP RP 域失败已修，未拿虚拟验证器当硬件/真实 IdP。
- `host-package-first`：独立当前 macOS/arm64/Node ABI 包、SBOM/哈希/test-key 签名与 standalone help 可运行。
- `host-install-socket-fixed/results.json`：4 项通过，实际当前用户唯一 launchd 服务 install/run/drain/同 schema upgrade/uninstall，保留 journal/config。前一失败暴露 macOS Unix socket 长路径截断及清理初始化竞态；已采用 /tmp 私有短路径，失败 label `com.anyvia.agent-host.28fef9b3-0e11-4041-8a6f-979bcf08833f` 已精确 bootout，记录进程已不存在才移除其 writer marker；其账本保留。截断 socket 核对精确路径前缀、当前 UID 和无 open handles 后移除。未用正式平台签名，Windows/Linux 实际服务未验。
- `ha-port-recovery/results.json`：5 项通过，实际本地 PG17.11 streaming 同步提交可在备库找到原意图、备库失效拒绝新授权、真实停旧主再 promote、原 ID 可找回、无同步副本时停止写授权。没有生产 HA/区域灾难 SLO；这次不是模拟 DB。过程中修正镜像实际 gosu、空卷权限、重启端口重解析和 idle pool error；所有失败日志保留。`ha-permissions-fixed` 异常结束残留资源已按 anyvia.task 标签逐一核验并清理；其日志中的合成密码已脱敏。其余 HA runner 的资源清理见各 recovery.json。

新增待验：Gateway single writer lock、完整 artifact HTTP/UI/Host 上传、Workspace 原链前置工作流与长 patch；billing 聚合全部子 effect；证书轮换/审批真实窗口；一致导出流式边界及完整切权；强 OS/凭据/Source 隔离；公平/100tenant+10000host+100万任务+三次稳态；72h可恢复入口；公共/平台门禁和最终 frozen candidate。当前无在途 runner，继续同一候选，不创建另一份进度账本。

### 持续施工更新（2026-10-12 08:56 UTC）

- 第一轮 `gate-full-first` 没有通过：在 `check:web-client` 检出过期生成文件。补生成后发现新 Host schema 被旧 browser 根入口带入，已从旧 browser 根入口移出并隔离 validator，`web/client.js` 和 legacy 镜像恢复到基准内容。此后新增代码仍须最终重跑整套 gate，不能将这次失败销成 PASS。
- 费用归并改为同一 attempt 下全部必需 create/resume/append effect 的确认费用总和；append 完成可以释放物理容量，但 create 的 unknown 费用继续保留 Actor/root/grant 风险占用。`billing-streaming-fixed` 两个测试文件 3 tests PASS，包含可信迟到费用、重复证据与金额冲突；完整阶段向量仍待最终复验。
- 迁移导入改为逐行/有界读取、无 symlink 文件句柄、UTF-8/重复 JSON key、行数/哈希与文件变化检查；不再把整个表文件读入内存。上一轮 ReadStream fd 双重关闭在 `billing-streaming-regression` 中 FAIL，已改为单个 fd 分块读取后重验 PASS。实际独占切权/切回仍未完成。
- Host 分块上传已接入独立 mTLS + 原 effect API；每一步重验节点代际、当前许可、成员、任务及来源范围。Workspace patch 开始改用私有暂存文件、8 MiB 分块产物与 durable evidence 查询。下载改为逐块授权/哈希，后台清理过期暂存及已提交分块已接 composition。这些新增路径不能沿用较早的单库/GUI PASS；`core-host-artifact` 当时 6 文件 17 tests PASS，之后还有来源与热查询修改。
- 正文重传新补来源删除/披露修订、设备代际和 vault 检查，失效只发非执行 gap。业务事务新补 session/refresh generation 同事务检查，阻断 authenticate 后退出/刷新竞态。恢复隔离的 guard 已在 SQLite/PG 写事务真正拒绝非恢复写者。
- 增加 `ExecutionSources` 明确文本上传/读取与披露范围、scoped vault 正文、原事务中的 source 内容物化和删除路径。`source-iaas-tests` 3 文件 7 tests PASS；`core-source-artifact` 曾为旧元数据-only source fixture FAIL（11 文件 29 tests 通过），已将旧 fixture 改为实际 encrypted source 创建，仍须最终全量复验。
- IaaS 改为先准备 TLS，再独立原 PersonalDispatch L3，在实际 socket 输出前同步核期限；去掉未准备 side-effect 端口。`iaas-http-shutdown-fixed` 1 test PASS，真实本地 TLS 一次写及 request→socket 窗口过期零写。上一轮 PASS assertion 但出现 native 初始化 early-close unhandled rejection 整体 FAIL，已修复并保留失败日志。所有 IaaS 均是合成接口，未触碰真实云账号。
- 热路径新增显式 ID/引用外键读、范围与索引；去掉原链 effect/Actor root budgets 随全历史扫描。为完整 100 万数据集准备，并不代表 SLO 已运行或通过。
- UI 增加有字段的 profile/grant/invitation/成员表单、来源管理/选择、一机多实例/checkout 选择、共享范围与撤销，以及主体/请求代际 guard。已读取并按 React skill 自检，最近 UI 类型检查仍在修复/验证；尚未做最终浏览器走查。

明确仍待本地实现/验证：完整 UI 节点 manifest 注册与 hosted/工作区前置入口、作用域 key/vault 生命周期；恢复锚点实际 wiring/稳定删除撤权 ID/独占迁移；调度真实 eligibility/大任务 backfill/批量 hub；完整压力/真实前提 runner/负例与 A01–A31 子场景展开；Host 发布信任根/平台校验与可验证强 runtime；六 required gate、平台 gate、最后冻结 hashes 与主工作树保护核验。不能把这些可执行项目标为外部 BLOCKED。

### 持续施工更新（2026-10-12 11:38 UTC）

- 私有 scoped key 文件、Actor vault 创建/锁定/解锁/轮换、预算表单 API、独立路径的 `local_test_authority` anchor 已接入。后者明确只证明本地恢复协议，不证明管理员无法回退的外部权威。`vault-snapshot-regression` 6 tests、`anchor-deletion-regression` 9 tests、`tests-scoped-fixed` 35 tests 当时通过，后续修改须重新验。
- 合成 Native + 本地真实 TLS/Chromium `ui-forms` 5 checks 通过；`pg-indexed` PG17.11/RLS/回滚/同原 ID/同步失效 5 checks 通过。签名根固定、最低安全版本单调、同 root 升级与异 root 拒绝的 `release-trust-tests` 通过；实际 launchd 升级仍需按新代码重跑。
- PG 现在在取得 authority advisory lock 后建立 repeatable-read 视图，避免并发 Host 用旧快照等待行锁；同借用连接、RLS 和事务范围保持。独立读按依赖层合并，行次序及范围仍验证，`pg-batched-order` 5 checks 通过。生产 SQLite/PG 使用取得时钟锁后的受信时钟；旧请求时间不误判为回退，实际回退仍拒绝，`clock-host-regression` 通过。
- 完整负载 `load-full-prewarm` 已真实创建 100 tenant、百万合成历史任务、10,000 TLS/WSS 连接，三次稳态及故障峰值实际运行，结果 FAIL：L1 p95 786ms/p99 1936ms、placement p95 280548ms、回执到授权 HTTP projection p95 418ms、重连 p95 38ms、撤权 p95 692ms。不能称 SLO PASS；HTTP projection 也不等同浏览器 paint、同步备库或真实 provider。
- 调度租户批量并发、批量空闲 Hub 检查、DRR 冻结时钟 2:1 权重和老化大任务预留已接入，实际测量仍有吞吐不足。`load-full-concurrent` 三次短稳态完成且原 ID 回执可归并，但故障注入在 Mac 大量 fd 下 spawn EBADF，整体 FAIL；唯一容器 `anyvia-md-load-543721b21d83` 已按标签核验后移除，恢复记录更新。故障控制改为预热前启动的独立测试进程，待重验。`load-smoke-bigint` 外层超时失败也保留，未静默覆盖。
- 回执批处理只允许同一 effect 的 received/handoff 观察与一个最终转换，每个事件仍先 fsync 并进入真实原事务；原生接受/终局不合并成伪 ACK，批内跨 effect/冲突/双转换拒绝，PG 批量 receipt INSERT 保留约束。新源约束记录 session_root 与累积来源，阻止私有续问绕过既有 append 共享及从旧轮次重新共享。`types-session-batch` PASS，`session-batch-local` 7 files/17 tests PASS（包含新来源攻击负例）。全规模、UI、PG 和 required gate 仍须最终重验。

继续执行剩余本地范围；此处是阶段证据，不是完整交付或独立验收。无 commit、push、部署或真实付费资源操作。


### 当前代码与真实验证补记（2026-10-12 15:25 UTC）

- gate-full-prepared：当时 357 Node 文件 / 2,489 tests PASS，59 tests SKIPPED；tooling 311、smoke 1、native 9、Chromium 170 tests PASS（4 SKIPPED），e2e PASS。六 required 门中 architecture、delivery、API、diff 通过；workspace 先网络 FAIL，workspace-proxy-required 仓外实际包消费重验 PASS。均早于最新 PG/共享/托管代码，不作为最终冻结通过。
- native-mac-prepared：8 个当前 Mac 官方原生 CLI + 受控本地模型接口文件 PASS。实际付费 provider/account 未运行；ACP append 不支持，不能算第二完整 control provider。host-install-current 4 项实际唯一 launchd install/run/drain/same-root upgrade/uninstall PASS，test-key 只证明本地发行链。
- swift-private-store 44 tests PASS；旧 swift-platform 44 tests / 1 FAIL。测试直接写真实 Keychain，已改为注入内存存储；之前没有 Keychain 前状态证据，不能声称旧调用未改变过它。desktop-platform 32 项实际 Mac ad-hoc app / DMG 安装和走查 PASS，正式 notarization 未运行。Android 四次依赖获取均网络/TLS FAIL；Linux display 两次 Docker apt 下载 FAIL，日志保留。
- 原生 RPC 增加 POSIX 同步 stdin I/O 终检、严格字节解析、同 read response/notification 顺序、私有 fsync evidence 及重启只读查证；主入口强制实例控制域，owned-runtime 拒绝跨账号强隔离承诺。Windows 同步 I/O 和强 OS/broker wiring 仍待。
- pg-batched-writes / pg-floor-batch 各 6 checks PASS。PG 写集同语句 CTE，独立持久 clock floor 在受信时钟取样前获得 authority lock；floor 不随业务拒绝回退。业务授权及 effect/vault/budget/audit/stream 保持同借用连接。
- load-full-floor-cte 实际 100 tenant、10,000 TLS/WSS、百万合成历史数据、三次 30s 稳态和故障峰值，9,996 accepted tasks / 199,920 durable ACK，整体 FAIL：L1 p95 442.56ms / p99 919.23ms，placement p95 48,133.5ms，terminal fsync→授权 HTTP projection p95 1,275.24ms，reconnect p95 315.62ms，revoke p95 2,052.71ms。不包含浏览器 paint、同步备库负载或真实 provider。未降低阈值或丢 unknown，之前 FAIL 保留。
- 调度改为独立租户有限并发，合并只读扫描与 prepare 定位，scheduler-rounds PASS。共享新增 future 授权、累积披露重验、明确续问接收范围与 DAG 字段；新增托管查询/核对/止费/指纹 readiness 接口与 UI，基础设施预留同时计 Actor/root/grant。collaboration-hosted-entry 因旧 grant fixture 缺预算字段 FAIL，9 tests PASS；修正后待重验。

仍待本地：workspace 前置纵向流程；第二完整 provider；强 runtime/凭据 broker；freeze/独占切权/切回及外部 recovery authority；release revocation/root rotation/rollback/platform 校验；受约束真实验收/72h runner；最终 A01–A31 子场景、支持/入口矩阵及运维/使用文档、适用门禁、资源核验和完整候选身份。真实云/设备/公网/付费 provider、正式发行均无授权。没有 commit、push、部署。


### 继续施工与实际回执（2026-10-12 18:03 UTC）

- Android `android-complete-platform`：本 Prompt 七条 Gradle task 全部 PASS（186 tasks），1869 次官方仓库只读获取与 SHA256 记录保留；没有设备安装。Linux Display HTTPS 镜像构建及 `linux-display-platform` 实际只读容器测试 PASS，唯一镜像 `anyvia-linux-display-tests:multi-device-https-resolved-20261013` 保留，容器已清理。旧依赖/TLS/apt 失败均保留。
- `release-migration-current` 三文件、`migrated-control-types` 与 `node-hints-workspace-types` 当时 PASS。独占迁移已有实际 SQLite 冻结/一致导出/隔离导入/签名交接与旧角色撤销本地向量；不代表真实旧 Host/issuer 已排除或真实云清理权限转移。新增远端签名恢复锚点和清理只读证明客户端仍须本地 TLS/异常验证。
- `opencode-v2-policy-ready` 与 `opencode-native-engine-debug` 两次实际 Mac 官方 OpenCode 1.18.35 + 新 Host + 原链 create/append + 本地模型文本闭环 PASS。此前 HTTP transport failures 保留；启动门新增 V2 agent 配置读取与默认 deny 验证，V1 health 就绪不再等同 V2 执行就绪。只使用合成 broker token / 本地模型 fixture，不是付费 provider 验收。debug 代码已移除，后续 final guard、questions 与当前冻结回归仍须验。
- `load-full-demand-notified` 实际 100 tenant、10000 TLS/WSS、百万历史任务、三次 30s 稳态及故障峰值：9997 accepted、199940 durable events/ACK 全部收敛；整体 FAIL，L1 p95 313.15ms/p99 414.97ms，placement p95 39641.53ms，授权 HTTP receipt projection p95 829.83ms，reconnect p95 305.06ms，revoke p95 681.58ms。4 次 FENCE_STALE 故障诊断保留；不包含 browser paint、同步备库压力、真实 Provider 或 72h。runner 已终止并清理唯一 PG 资源。
- 新增工作区原 PersonalDispatch 前置与 patch API/产品表单；placement 候选提示缩小事务读取，原事务仍重验所有资源与授权。尚未对这些最新代码进行实际 checkout/patch 全链、PG及完整 SLO 复验，不能标完成。

继续同一隔离候选，未 commit/push/部署/使用真实付费资源。剩余可执行本地范围及最终证据尚未完成。


### 本地闭环及边界补记（2026-10-12 18:36 UTC）

- `workspace-native-continuation-check` 实际 PASS：原 PersonalDispatch 前置、Host prepare、Git 隔离 worktree、原 create/append、分块 patch 产物以及合成源目录已有文件保全均走通。先前缺 prepare、提前连线和测试缓冲失败保留。`batched-heartbeat-local` 6 文件/23 tests PASS，包含再次工作区与官方 OpenCode 本地模型闭环。
- `scoped-quotas-negative` PASS：tenant/space/Actor/root 四层同 charge identity 预留，超额同事务拒绝、非 owner 无法提高 tenant 额度、未知仍保留；预算初始化和当前 bootstrap 已带入。`pg-heartbeat-ack-scopes` 实际 PostgreSQL 17.11 6 checks PASS，唯一容器已清理。
- `capability-probe-loop` 通过真实本地 TLS 和专用合成原生进程：用户先发 challenge，Host 以节点证书上报确定 manifest，再由用户明确批准；改 executable 摘要与重放报告拒绝。仅核验 owned-runtime 的控制协议就绪，不证明 provider 账号、系统强隔离或实际收费路由。新增 UI/CLI probe 入口尚未最终浏览器走查。
- `root-recovery-release` PASS：本地签名根固定、安全版本最低门、同根升级、账本保留回滚、双签根过渡及中断后的向前恢复。Node executable 摘要已固定；正式 Mac codesign/spctl、Windows Authenticode、Linux独立发行签名输入校验已实现，正式签名制品/匹配 OS 正例未获条件，NOT_RUN。`win-argument-platform-negative` 只证明 CreateProcess 参数编码，非真实 Windows FFI。
- `load-full-bounded-placement` 同完整规模三次稳态+故障仍 FAIL；每轮全部原 ID 回执收敛，placement p95 仍 30–40s。`load-full-heartbeat-ack` 在途，输入源码 hash 已保存：批量心跳和未确认 delivery 索引，仍未降低 100TPS/2000events/10k连接/百万数据/授权/fsync/SLO 门。终态未知先恢复此 runner cell 740；不得重复启动。
- 新真实 provider/审批/72h runner `scripts/test-multi-device-real.ts` 已落盘，help 可运行，实际真实路径未执行；需当次用户明确账号/设备/额度授权及私有会话、精确 target、可强制费用前提。72h runner 并不冒充外部观察及 Host 曲线齐全，当前仍有本地实现/验证项。

剩余可执行本地项：多副本 prepare 跨 hub 路由与性能根因测量，费用/受限清理独立 TTL 和责任转移，完整 migration/切回/旧 writer 与恢复，强 OS/broker 接线，界面最终走查、工具失败/恢复负例、A01–A31 每个子场景及入口映射、最终门禁/制品/候选哈希/原工作树保护和资源审计。不能将这些标成外部 BLOCKED，也不能称本地完成或完整交付。


### 双副本与操作指南补记（2026-10-12 19:16 UTC）

- `cross-hub-first` 两个真实本地 TLS Hub + SQLite 协议向量 3 tests PASS；`bounded-cross-hub-local` 3 files/3 tests PASS；`pg-cross-hub-current` 真实 PostgreSQL 17.11 双连接 prepare relay/RLS/回滚 7 checks PASS。host_prepares 仅无副作用准备，不创建 effect/签票/消费许可/承载正文，生产只在 PG composition 打开。
- `hosted-late-fee-loop` 当前合成 IaaS/TLS 两文件 PASS：迟到 final 费用归并 Actor/root/space/tenant 与原 grant，一次入账，同 ID 异金额拒绝；受限清理调用数完成后归并。未验真实 IAM/独立 TTL/实际云清理。
- `load-smoke-two-replicas` 两个独立 Gateway 进程，76 accepted/1520 durable ACK，SMOKE_PASS。不能抵扣完整规模。`load-full-two-replicas` FAIL：9962 accepted/50753 durable/50752 ACK，171 次 PG 53300、29 次暂不可用；每副本128连接超过总额度，唯一容器已清理。已缩小为共享总池预算80/replicas，不增 DB/资源上限。
- `load-full-two-bounded-pools` 在途（runner cell 768），同 100tenant/10k/百万/100TPS/2000events/3x30s+故障。期间只读统计发现并发旧 scheduler 在 create 已完成后多发 resume 的状态准入缺口（19个原resume effect）；补原 AgentInput 的严格 reserved→create/resume、session_created→append 和 resume 必须原session绑定。局部回归 `stale-scheduler-resume-guard` 在途；该改动晚于本轮启动，结果不能作为最终候选 SLO。保留原19个效果事实，不删 unknown/预算来消项。
- 使用指南与运维/恢复指南已新增，含实际 --execution-config、probe、workspace、迁移、发行最低门/双签根中断恢复、残留与真实验收边界。尚未最终浏览器走查和文档/API索引门。真实 runner help 与 types 已通过；未执行真实/付费路径。

仍需连续完成剩余本地行为、完整子场景映射、六 required 及适用平台/Host门、当前发行制品、最终候选和主工作树保全核验。整体未完整验收，未提交/推送/部署/使用真实付费资源。


### 在途终态与下一测量（2026-10-12 19:23 UTC）

- `load-full-two-bounded-pools` 已结束 FAIL：9996 offered/9978 accepted/199749 durable events与ACK；L1 p95 292.09ms/p99 897.70ms，placement p95 24066.98ms，receipt授权HTTP projection p95 626.23ms，reconnect p95 216.48ms，revoke p95 779.79ms。第3稳态仍有18个L1拒绝，不能以总p95达标覆盖该轮与placement失败。唯一PG资源清理见 recovery.json。该轮晚于启动的 resume guard 不属于其冻结代码。
- `stale-scheduler-resume-guard` 5files/10tests PASS；`approval-cleared-local` 3files当前局部回归通过（以对应json/log为准）：原生请求结束有 durable cleared通知、精确revision/digest、旧人类卡片拒绝，状态不冒充原生执行未发生。新增路径仍须当前全门与实际浏览器复验。
- 新增无secret PG事务耗时聚合，用于区分pool/authority-lock/clock/context/reads/apply/encode/write/commit。不是权限优化或门禁豁免，不改业务结果。下一负载测量应先收这些真实阶段数据，避免继续盲调。

当前无完整验收结论；仍连续完成本地范围，未commit/push/部署/付费操作。


### 阶段诊断与定向唤醒（2026-10-12 19:34 UTC）

- `load-profile-two-replicas` 完整 100tenant/10k/百万数据、3x10s 短稳态及故障峰值诊断已结束 FAIL；仅用于定位，不能替代冻结的 3x30s 性能门。`gateway-metrics.json` 最后两个完整累计快照分别属于两个副本；早先 revoke 回复重复携带累计快照，不能把整个数组简单相加。实际主要时间在 hint:nodes+streams、hint:pending、heartbeat 与 pool 等待，领域 apply 约0.2ms；未据此放宽门。
- PG 增加事务提交才生效的 pg_notify（仅tenant/node唤醒），LISTEN独立连接在原池额度内；关闭订阅后周期读取仍可收敛。Hub按特定节点重新读原授权 delivery/prepare，空闲连接每1s复核代际/撤权，仍不以通知作授权。`directed-notify-types`、`notify-periodic-local` 3files/11tests、`pg-notify-current` 真实PG7checks PASS。
- `load-profile-directed-wake` 在途（runner cell 795），同完整数据/连接/100TPS/2000events、3x10s诊断，先恢复原调用再看结果，不重复启动。没有其他已知长 runner。
- UI fixture 已接真实本地 Management 与 private scoped vault key store；`ui-backed-fixture-types` PASS。新增UI/SDK/指南均待build、生成API索引与真实Chromium走查。

剩余范围仍包括强runtime/broker、独立TTL/清理权限、完整migration/旧writer/切回、全部子场景、平台/六门/最终发行/候选与原工作树保护，不能提前标本地完成。


### 当前候选更新（2026-10-12 21:13 UTC）

- 原工作区保护核对：启动记录的 11 个文件 SHA256 全部一致，原工作区与候选 HEAD 均为 f7196890767e3fe377f2c90d6053d22583e8281c；见 source-protection-current.json。该时点本任务无存活容器，8 个日用容器未动。
- UI 预算异步加载覆盖输入已修复，ui-expanded-ready 7 项 PASS；接口注册/库存同步与 9 项 lint 已修复，inventory-repaired-packages PASS。后来修改仍按影响重验。
- 原生审批结束通知核对 effect/任务/实例/checkout，锁 vault 后不需解密正文即可收敛；多个待决请求不提前改 running。对应 locked-sibling、native-rpc 与本地 TLS 回归通过。
- 新 conformance runner 与 CI 配置在源码中，未触发远端 CI。conformance-current：49 条合成向量、8 项真实本机 PG 检查 PASS。随后增加依赖读取等价向量，pg-graph-equivalence-vector 为 9 项 PASS；它不是三 OS/真实 provider 验收。
- A01–A31 展开 283 个规范子场景与 69 条实际源码入口，保存在仓外 acceptance-cases.json / entry-flow-map.json。尚未逐项实测的子场景保留 NOT_RUN/BLOCKED，不能根据测试文件存在标 PASS。
- 当前 full load 仍 FAIL：load-full-read-graph 接纳 9996/9996，199920 条合成持久回执全部 ACK；L1 p95 474.59ms，事务 placement p95 16039ms，首信封 placement p95 16819.87ms，receipt p95 1621.85ms，撤权 p95 839.84ms。保持 100tenant/10000 TLS WSS/100万历史任务/100TPS/2000事件目标、三次 30s 稳态与故障窗口；未降低门限。独立 CPU/宿主负载与下一步热点仍需定位，不能据此声明本地候选完成。
- 未运行真实账户/付费云资源、外网设备、正式签名、远端 CI 与 72 小时长稳。强 OS/真实 broker、独立 TTL/迁移权威排除/防回退等必要证明和完整逐场景门仍未完整，I0–I8 整体继续实施中。


### 当前验收与清理预算更新（2026-10-12 22:56 UTC）

- gate-full-latest-context 与 latest-context-required-remaining 全部 PASS；随后清理预算代码又有修改，因此这轮通过不能作为后续代码的最终冻结门禁。
- installer-device-history-current 完整走查 PASS。修正旧测试的首次设置/设备历史路径，并恢复桌面 Owner 侧栏滚动；此前所有失败保留。desktop-proxy-post-installer 实际 DMG/app 走查 PASS（进程级 NODE_USE_ENV_PROXY=1，TLS/官方 SHA 保持核对）。Host-install-post-gates-2135 的 4 项独立当前用户服务验证 PASS；正式签名未运行。
- swift-current-2153 44 tests PASS；linux-display-current-2153 本任务唯一镜像只读容器 PASS；Android 的七任务结果保留于 android-complete-platform（共享旧合同输入未再变动，非设备安装）。macos-native-current 三组 public-checks 命令共 30 tests PASS，没有跳过；真实 provider 账户未运行。
- ha-current-context-batch 实际本机 PG 主备 5 项 PASS；pg-context-batch-vector 10 项 PASS，含只读共享锁不会放行独占写者。最新 full load load-full-context-batched 仍 FAIL：9996/9996、199920 ACK；L1 p95 547.95ms、事务 placement 16272ms/首信封16899.75ms、receipt1504.54ms、撤权1416.24ms。4副本也 FAIL，未隐去。宿主清理负载后的内存45G/48G、压缩15G只是环境观察，不作为失败豁免。
- conformance-latest-context JSON 显示49/49 PASS但子进程退出1，保留为FAIL/退出原因未核实。增加default+JSON报告后 conformance-default-and-json 实际退出0；没有将报告更改冒称根因修复。
- 新增独立清理额度原子预留/已确认费用分列。保留卷仍清除VM与凭据，payload绑定delete_volumes；Stop/Delete各一个原槽。未知清理费用不释放，分别收到可信费用与已确认物理证据后只结算一次。cleanup-late-fees-bound-vectors 通过；仍不是实际IaaS TTL/IAM/隔离证明。
- I0–I8 整体仍未完成，完整SLO、强OS/真实broker、独立TTL/IAM与权威排除、防回退、正式签名/三OS/真实审批公网/72h等不可抵扣。原工作区、未知副作用/费用、恢复与归档证据继续保留。


### 固定源码验收快照（2026-10-12 23:23 UTC）

状态仍为 **PARTIAL／全范围未完成**，不能写本地候选完成或完整产品交付。原工作区保护最终核对11/11一致，HEAD未变；本任务无存活容器，8个日用容器未动。没有commit/push/merge/部署/发布或真实付费账户/VM操作。

- gate-full-frozen-charge 和 frozen-charge-required-remaining 全部 PASS。Node2499/59 skipped、tooling311、smoke1、native9、Chromium170/4 skipped及e2e按回执分别记录；跳过项不是通过。
- 新Hosted费用保护的cleanup-controller-late-fee-reconcile与cleanup-charge-identity-final-vectors PASS；独立预算预留、两个操作的charge ID分开、未知费用保留、旧证据查回后幂等结算，不重放已删除资源。资源证据和费用分别收敛，若费用记录提交未知仍按原ID核对。
- 最新完整负载仍是 load-full-context-batched 的 FAIL（六项源码门禁不能抵扣）。主机观察不是豁免，不把2000事件目标、100TPS输入或持久ACK数量说成实际稳态吞吐达标。
- REPORT.md、candidate-frozen.json、candidate-untracked.json、candidate-frozen.patch、artifact-manifest.json、acceptance-cases.json与entry-flow-map.json位于仓外证据根；候选身份以这些hash定位，HEAD本身不充分。
- 还没有完成的本地/核心范围：完整SLO与逐场景映射；强OS/凭据broker的实际组成与证明；实际独立TTL/IAM托管闭环；PG完整迁移切回/旧writer和issuer排除；独立防回退水位；完整真实测试工具与72h曲线。必要的外部设备/账户/签名/独立通道另外保留NOT_RUN/BLOCKED。本次固定快照不是这些缺口的豁免，也不是独立GREEN。


### 2026-10-13 placement 续作（仍在执行）

沿用原隔离候选及证据根，无提交、推送、部署、付费资源或外部设备调用。恢复完整 100 tenants / 10,000 TLS-WSS / 100 TPS / 1m 历史任务 / 3×30s + fault 负载，新增 pool/admission、进程 CPU/event-loop、PG wait 和 scheduler queue 诊断。`load-full-diagnostic-queues` FAIL：waiting_placement 峰值 2045，Gateway CPU 约 0.5 core，pool 持续等待；不得以环境负载豁免原阈值。

发现并修复候选节点 hint 未核 checkout 占用导致前四台繁忙节点掩盖空闲节点；新增 `tests/multi-device-scheduler-placement.test.ts`（前四占用、第五空闲）通过，reservation 仍由原事务授权且 effect=0。合并扫描并避免 pending prepare 独占 placement 轮次；hint 不适用时由原 reservation 全池复核。prepare 通知先查 metadata window，有真实 envelope 时再走原授权正文事务；不把 hint 当授权。

`load-full-authoritative-admission` 完整负载仍 FAIL：placement COMMIT p50=925ms / p95=3310ms，原首次 envelope p95=21501ms，L1 p95=773ms，撤权 p95=6538ms，并有非预期 prepare.result FENCE，全部保留。未完成 SLO。后续施工将 prepare 在途上限从 64 调至 256（每租户 4 不变），将纯扫描租约隔离为无 effect/grant/budget/clock-floor 写权限的技术协调端口；原授权事务保留同连接、持久时钟、RLS/锁和 COMMIT 约束。时钟 floor 相同/较旧值不再重复生成 WAL，业务 guard 锁定但不重复更新相同水位。`pg-preserved-clock-floor`、`pg-technical-scan-lease` 真实 PG 向量通过；完整门禁及本轮全负载待验。


### 2026-10-13 03:55 UTC 原门槛下的 placement 迭代（未结束）

新增真实 PG 向量：原幂等请求在同租户合并 COMMIT 中仍只生成一次；单项写失败用保存点回滚；COMMIT 被真实 DB trigger/advisory barrier 阻塞时无成功返回且其他连接不可见；floor 在业务回滚后保留；同一连接/预备查询在两个租户间交替 20 次无串租户；单事务 reservation 返回未授权 prepare 草稿，后续撤权仍阻断原 L3 且 effect=0。相应 `pg-*-vector/boundaries/isolation/draft` 日志均在原证据根，作者自检不标独立 GREEN。

SQL profile 证伪 JIT（jit_functions=0），热点读取图规划约 6–11ms/次。复用有界 prepared shapes，不缓存授权或数据；原授权仍新查同连接事务及 RLS。纯 hint 的 repeatable-read 快照一次读取并 COMMIT，禁止正文/写/授权；嵌套引用不等价时丢弃首快照，在新一致快照按原解释器复核。hint 并发限 16 给原事务留连接。技术租约无 effect/grant/budget/clock-floor 权限。曾尝试跨副本 try-lock+release NOTIFY，但额外提交没有收益，已经撤回；不保留失败实验的执行路径。

`load-scale-prepared-resources` 是 3×10s 诊断：placement p95=859ms、L1=267ms、receipt=926ms、3997 tasks/79940 durable ACK、非预期错误=0；不抵扣 3×30s 验收。`load-full-prepared-original` 原完整窗口仍 FAIL：placement p95=1052ms、L1=312ms、receipt=1393ms，9996 tasks/199920 ACK、非预期错误=0；前两次稳态各自也未达标。原门槛未放宽。现加强 runner 判定要求每次稳态分别过阈值、等待全部 Surface 读取，并核足量 reconnect/revocation 样本。后续从原 reservation 事务生成 prepare-only 草稿，消除首次 prepare 的重复 claim 事务；有效既有 claim 不反复续租。当前完整负载待重新验。最新源码/制品快照与六门禁尚待最终重冻结，旧 REPORT 仍是未完成历史状态。


### 完整 placement 与本地边界补记（2026-10-13 06:18 UTC）

- `load-full-atomic-prepare` 原完整规模/两副本/三次30秒稳态+故障窗口本地 SLO 已 PASS：9997/9997接纳、199940 durable事件与ACK；L1 p95 132.47ms、首prepare到达 placement p95 336.60ms、receipt授权HTTP投影398.98ms、重连200.82ms、撤权989.75ms。每轮单独满足原门，未降低规模/期限/fsync/授权。整体证据仍PARTIAL，browser paint、同步备库负载、真实provider/72h/月度未运行。其后源码有修改，最终候选仍需受影响复验。
- 原候选查询先遇到忙 checkout 截断、准备重复扫租户、锁/连接排队等根因已分别修复。PG prepared reads与单位savepoint在同借用连接/原链事务中执行，业务结果仍等group COMMIT；SQLite语义、每actor/vault不可回退的独立clock floor、L3全部原许可重验未移到缓存。`pg-atomic-reservation-draft-fixed`及`pg-owned-volume-lifecycle`等实际PG向量PASS。
- `opencode-real-host-broker-loop` 官方OpenCode+实际Host+原create/append+本地TLS模型及有界opaque token闭环PASS；模型vendor secret只留控制域。原生账号、付费模型未测试。新的Codex broker与Linux策略随后有改动，需当前回归。
- `native-ttl-bound-vectors`实际独立provider进程及本地TLS向量PASS：Create payload绑定原期限与稳定Stop ID；关闭原业务DB/Host连接后独立原生expiry仍止费；没有此能力的配置在L3前拒绝。仍不是实际IaaS验收，卷/secret/最终费用分别留未核。
- `security-floor-vectors`PASS：独立持久安全水位与nonce签名TLS响应；旧installation/policy/root整体恢复仍在注册/启动前拒绝，水位不可达/过期/重放/错签名拒绝。正式发行需配置安装目录/任务home之外的独立authority；本地test-key无anchor配置准确保持弱级别。
- `migration-roundtrip-current`实际SQLite→PG17.11→SQLite三项PASS，密文/ID/unknown及checkout风险保留、旧owner/grant不复活；遗漏LOGIN/NOINHERIT SET ROLE写者时不改变已知角色，完整显式列表NOLOGIN与零活会话确认后可冻结。实时旧issuer/ticket/IO写者排除及IAM独占证明端口已加，真实事实仍NOT_RUN。
- `linux-kernel-verified`六项真实内核向量PASS；其后增加network namespace，旧内核结果须按影响复验。`linux-native-bridge`实际NativeRpcConnector/JWS+独立UID/Landlock/cgroup/tmpfs+无直接出网namespace+Unix HostModelBroker/TLS合成模型闭环PASS，journal/credential/proc读取与metadata路由拒绝、task CapEff空；这是Linux容器内实际边界，真实provider/三OS服务/VM租赁隔离仍NOT_RUN。
- PG夹具改为明确命名、label验证的卷和原子fsync恢复记录；`owned-postgres-resource-vectors`正常/启动失败/外国引用拒绝与恢复PASS。历史匿名卷未动；当前新夹具均核清自身容器和卷，不能据此声称历史磁盘资源已清理。

当前仍连续完成本地缺口、精确逐场景映射、当前全部门禁/平台与发行制品/原工作区保护/最终证据；不称完整交付，未commit/push/部署或使用真实付费资源。

### 2026-10-13 13:18 UTC 当前隔离候选的结果

沿用同一候选、HEAD 与仓外证据根。没有降低验收阈值，没有提交、推送、部署、正式签名或真实付费使用。整体仍为 **PARTIAL**，作者自检不称独立 GREEN。

- `frozen-full-load` 在完整 100 tenant / 10000 TLS-WSS / 100TPS / 2000 durable events/s / 百万历史任务、四副本各32连接、明确实际10秒预热、3×30秒稳态与10秒故障窗口通过全部已测门槛。预热1000/20000和测量10000/200000分别100%接纳及持久ACK，总11000 tasks/220000 events。三次稳态与故障窗口分别过门，非预期错误为0。L1 p95=150.93ms/p99=327.32ms，placement 首信封 p95=507.93ms（原 reservation COMMIT=506ms），合法 HTTP receipt 投影 p95=453.38ms，100次重连 p95=270.48ms，100次活连接撤权清退 p95=889.97ms。故障窗口 placement=693.63ms、L1=245.46ms。总体证据文件 PARTIAL 是因为 browser paint、同步备库负载、真实 provider、72小时及月度窗口仍 NOT_RUN。
- placement 的本轮实现保留原链完整事务、RLS、同一连接、业务同步回调、原幂等ID、FULL/fsync和未知风险。即时交互不跟随后台组等待COMMIT；后台保存点隔离单项失败；授权锁在快照之前取得，实时水位与业务保存点分层，响应等外层提交。连接准入、交互/后台有界排队、技术扫描租约及metadata hint均不成为新授权或native入口。
- `frozen-local-conformance` 实际 **76/76** 协议/领域向量及 **22/22** 本机 PG 向量 PASS。新增包括权威锁后时钟、拒绝后水位、延迟约束回滚、真实COMMIT响应丢失按原ID查回、撤权后排队读取、跨tenant FK；真实CONNECT代理/WSS与HTTPS回退/TLS1.2拒绝；SQLite文件身份/数据库绑定写者lease；DAG环/深度16/64项/128边/并发8/root预算/unknown前驱/来源披露；实际冷SQLite journal快照保留终局墓碑或未知，恢复后0次native重放。
- `current-final-linux-resources` **8项PASS**：实际独立UID/Landlock/seccomp控制域拒绝；约2秒CPU压力消耗999889微秒、pids达到限额后EAGAIN、8MiB tmpfs写16MiB时ENOSPC、128MiB cgroup内512MiB压力发生OOMKilled/137。超配参数在启动前拒绝的负例另外保留，不与运行中强制混同。首次进程测试受到只读/dev/null与测试程序条件影响，后续使用独立静态测试程序和管道复验；所有旧失败保留。GPU/全网带宽/VM租赁隔离及强未执行证明没有因此通过。
- `current-final-linux-broker` 实际JWS/NativeRpcConnector/UID/namespace/Unix HostModelBroker/合成TLS模型闭环PASS，任务不能读控制journal/credential/proc或连接metadata。实际probe只初始化未激活broker、不消费模型额度，报告仍是局部资源强制、未批准manifest。不是实际provider账户或VM验收。
- `current-final-pg-ha` 实际本机同步主备5项PASS；停旧主再promote，已确认原记录可查回，失去同步保护拒绝新写。`current-final-migration`实际SQLite→PG→SQLite及遗漏LOGIN/NOINHERIT SET ROLE写者拒绝、完整写者NOLOGIN/零会话3项PASS；未知、密文、ID、预算/修订及原checkout风险保留。真实issuer/IAM/IO写者与清理接管证明仍NOT_RUN。
- `current-final-crash` 十个实际Gateway/Host L1–L5 SIGKILL窗口PASS，原effect/成功create/unknown及费用风险保留；原生为fsynced合成控制进程。`current-final-ui` 8项实际HTTPS/Chromium走查PASS，含原session续问、明确金额和六资源字段。
- `current-final-host-package`为当前Mac arm64 test-key发行候选，SBOM/notice/完整文件摘要保留。`current-final-host-install`四项实际唯一launchd服务安装/run/drain/升级/卸载PASS并保留journal/config；`current-final-desktop`和`current-final-installer`当前包走查PASS。正式三OS发行/签名与真机仍未验。
- 原六required门已经通过 `current-final-gate-full-fixed` 及 `current-final-*`，其后新增测试和结果文案按影响复验；最终整门回执另追加，不把早期结果作为不匹配源码的固定验收。Apple44、Android原七项离线强制执行186任务、Linux Display及macOS原生provider三组结果按实际平台范围保留，真实账号和设备未运行。
- 本轮将新增PG/Host/资源测试与fixture路径接入候选CI配置，远端CI未触发。283子场景、69入口及当前hash/精确局部断言在仓外catalog更新；未获得完整真实证据的项不因文件或相邻向量存在而销项。缺真实设备/账户/公网/生产独立权威/IAM/签名/观察窗口只暂停对应验收。

`receipt_surface_endpoint`的旧文字“fsynced…to”补充为从终局journal提交前开始，包含FULL fsync；仅更正结果标签，没有改计时计算、采样或阈值。`frozen-load-source-before-label.ts`保留运行时原源码，最终验证只允许此精确标签替换，其余负载输入hash须一致。

最终回执：`frozen-required-full`、`frozen-required-architecture-package`、`frozen-required-delivery`、`frozen-required-workspace-packages`、`frozen-required-api-index`、`frozen-required-diff`均退出0。新增76个向量已包含在最终源码检查；具体Node/Chromium跳过数按原log列示，跳过不称PASS。最终精确候选与制品hash、283子场景、逐条argv/退出码、原工作区11文件与HEAD保护、残留资源见仓外`REPORT.md`及其JSON引用。70份已记录基础设施恢复文件核清自身容器/卷，本任务当前无存活容器/已记录遗留卷；其他11容器及未知历史匿名卷未动。

本地代码/合同、可运行工具、已测本地行为、未提交发行候选与用户文档已保留；完整规范A01–A31仍PARTIAL，尤其三OS真实服务/跨设备/两个真实provider和审批、公网、真实IaaS/IAM/TTL、生产旧writer与独占清理接管、防回退独立通道、正式签名、同步备库完整负载/浏览器绘制/区域恢复、真实72小时和月度窗口。普通owned-runtime、局部Linux资源和合成签名均不升级为这些硬保证。继续相应验收时须提供确切设备、测试主体、目标/费用上限或正式签名/独立权威条件；本次到未提交本地候选及明确局部证据结束。

### 2026-10-13 用户授权本地提交、整合与清理

用户因磁盘压力明确授权完整本地提交、将本项目所有本地分支/worktree/clone整合到main后清理，并要求新会话续作prompt。这替代了之前的“不提交”边界；仍未授权push、部署或真实付费资源。现有主工作区iOS/HomePhotoImport及其他本地候选同时保全后整合。

最新事实必须覆盖旧通过记录：新增A12拒绝审计已实现，同原事务只提交主体/操作/原request ID/拒绝码/时间，丢弃所有被拒绝业务写，提交前不返回拒绝成功；不保存正文或模型置信度，不产生effect或native I/O。`denial-audit-types`、`denial-audit-lint`、`denial-audit-conformance`实际退出0，79个本地向量及23个真实PG向量通过，含viewer/node伪控制、真实mTLS Host自授权拒绝审计、伪造同意confidence0/0.99/1及审计不可写的负例。

**最新完整负载 `denial-full-load` 是 FAIL，不能以之前两次PASS称已解决当前候选。** 11000/11000 tasks和220000 events/ACK全部核完；测量10000样本：L1 p95=547.25ms/p99=1429.86ms，placement p95=4861.09ms（COMMIT4808ms），合法HTTP receipt p95=2976.52ms；重连365.29ms和撤权966.85ms通过。三次稳态及故障窗口有失败，根因尚未核实，不臆称由审计修改或环境导致。继续实施第一优先仍是完整负载稳定达标，保持原阈值。

`denial-required-full`在用户请求清理时由本任务有界runner收到SIGTERM，退出143；标INTERRUPTED，不能写PASS，也不重启占用磁盘。其他queued检查未启动。先前`frozen-required-*`六门PASS只对应审计修复前源码。整合后的main必须重新进行受影响及最终required门验收；当前local提交为续作保存，不代表合并后的完整产品验收或独立GREEN。

本轮清理将保留源码/规范/必要机器结果和续作状态，淘汰可再生成的构建/依赖/旧临时制品；完整大体积原始日志或图像的删除须在清理记录中明确，不把压缩摘要当原始全量证据。新会话从main和新的清理/续作文件恢复，原隔离路径可能已清理。


### 2026-10-13 本地整合与磁盘清理完成，续作以 main 为准

用户随后因磁盘紧张，另行授权本地完整提交、整合和清理。原 main 的 iOS dirty 工作、AI-native 76 个提交、device-delivery 副本、旧 stash 与多设备云候选均已保存并整合进本地 main；原候选/worktree/clone 与大体积临时产物已删除或归档，只有主工作区/main 活跃。过去“当前未提交隔离候选”、旧 HEAD 和原仓外证据绝对路径均属于历史状态。当前源码不是完整验收通过：最新 denial-full-load 保持 FAIL，denial-required-full 保持 INTERRUPTED，后续排队检查 NOT_STARTED；整合后的 full required gate 与完整负载尚未运行。

清理移除 215 项约 81.56 GiB 逻辑数据，另删除两个已合入历史的 worktree；APFS 实际可用空间约 264 GiB，同期有其他清理，不能把全部空间增长归因于本次。主仓库日用 data/backups 与现有服务保留；唯一私人配置/恢复数据/历史源文件和外项目 bundle 的压缩去重副本保留于仓外私人目录并核对解压字节哈希。原始大体积 journal、测试 key、缓存和多数旧原始输出不再保留，不以摘要冒充完整原始证据。精确状态、当前证据、依赖与循环引用缺口见[本地整合记录](2026-10-13-local-consolidation/README.md)。

[新会话一个完整续作 Prompt](../plan/2026-10-13-multi-device-cloud-CONTINUE.md)已保存。此次本地 commit/merge/清理授权执行到交接为止；续作仍不得未经另行授权 commit、push、部署或使用真实付费资源。完整性能验收阈值、原链耐久性与真实外部验收门槛不降低。

### 2026-10-14 当前 main 本地续作：公共门禁通过，完整组合性能仍 FAIL

本轮从整合 main `2b55f24517420be7da450483e2635eab7d1536b7` 施工，HEAD 未改变。唯一私有证据根是 `/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261013/continuation-20261013T151027Z`。本地实施和自检已有下列结果；**仍未完成全部已授权本地验收**，100 浏览器参与的两组完整负载保持 FAIL。旧候选、旧 PASS 和被回退的实验均不覆盖该失败。没有提交、推送、部署、修改日用实例、全局安装、读取私人恢复档案或使用真实付费资源，也没有代码独立验收 GREEN。

#### 依赖、原链和产品修复

按当前 pnpm 11.20.0 / Node 22.23.2 冻结锁文件恢复依赖，供应链检查保留；根锁 SHA256 为 `37ff75c81e9b371c722df59111d5a7a1dc4dcfdfe78103d43fd4f9aa7a9ae92f`。从整合源码重新生成合同、公包、Web client 与 API 索引，移除 personal-input / personal-artifacts 对 Client 的循环类型回引。升级追踪门只恢复 requirements.json 必需的 21 个规范输入，约 191 KiB，逐文件与可达 Git 历史及当前要求的 SHA 一致，未重建已清理的历史 worktree、clone 或大产物。

定位到进入原链事务的 PostgreSQL NOTIFY 提交串行后，把有界、可丢失的提示移至原业务 COMMIT 和权威解锁之后。提示与无权威扫描租约仍等待本机 WAL fsync，但不等待同步副本；不拥有正文、许可、时钟水位、预算、placement 或执行权。原业务、时钟水位、拒绝审计与 durable receipt 的同步耐久要求保留。PG 回滚不发提示，提示失败不改变原结果或重发 effect。连接准入保留协调容量，关闭时先拒绝新准入，再排空已准入单元。

后台批次最多 8 个原单元，各自保存点和原 scope/RLS/会话终检；下一读取可在前一真实 SQL 写入后同连接执行，前一约束先校验，下一 SQL 错误只回退下一保存点。所有结果仍等待最终 COMMIT；丢失 COMMIT 回执按各自原请求 ID 核对。只读批次最多 4 个，原 guard、读取与纯回调分别保留。同步就绪查询保留 WAL sender 与对应活动进程的相交检查，避免遍历全部无关后端；未移除同步提交、fsync、full_page_writes、autovacuum、恢复隔离或实时水位。

跨机器 prepare 的新鲜性归一到服务器签发 draft 的 issued_at，不采用另一机器的墙钟，也未延长 5 秒准备窗口或 10 秒原票据。等待项绑定 tenant/node/epoch/attempt/摘要；已知过期或重复的匹配回复被明确丢弃，不能复活准备或 effect，未知、跨租户和 fenced 回复仍拒绝。heartbeat 用最多 4 个工作者有界排空，保留全部节点见证和等待者，真实授权及事务没有改成内存状态。

`GET /v1/execution/view` 在一次原只读事务中合并目录、本人审批、来源元数据及可选增量，复用原授权和剔除正文/秘密规则。自动任务列表只请求 profiles，选择固定目标、节点/运维或详情时重新读取完整目录；旧完整目录入口兼容。满 100 条增量页有界连续读取 8 页，每页重新授权，权限/账号代际改变时重建快照。历史估算缺失保持 null/unknown，未伪造零费或重写历史。列表保留全部投影状态，以可滚动窗口限制 DOM，新增任务置前；移动布局、末项可达、全列表展开、固定节点切换和真实详情均有实际浏览器检查。

其他修复包括上传/收集后选中新不可变产物版本、响应合同正负向量、cross-Hub 测试等真实 journal ACK、新安装先创建 0600 SQLite 并核 sidecar、从实际 Docker Unix context 恢复独立暂停 worker。没有放宽私有文件、授权或原生 I/O 边界。

#### 当前公共、平台与发行检查

`required-final-checks-results.json` 中 gate:full、API-index、architecture-package、delivery、workspace-packages 都实际退出 0；`topology-final-checks-results.json` 的当前 conformance/HA 也退出 0。full gate 为 Node **2543 PASS / 59 SKIP**、tooling 311 PASS、smoke 1 PASS、native 9 PASS、Chromium **171 PASS / 4 SKIP**，实际本地原链 E2E PASS。63 个 SKIP 保持未运行，不计 PASS。当前专项为 **85 个 Node 向量 + 33 个实际 PostgreSQL 向量**；额外的列表窗口浏览器检查 4 项通过。这些都是作者自检。

本轮还实际完成 Apple 核心 44 项、Android 七个 CI 任务/186 个实际执行任务、独立 Linux Display 全部套件、本地 Linux UID/Landlock/seccomp/cgroup/tmpfs 8 项及原生 Unix broker/合成 TLS model、SQLite→PG→SQLite 3 项、10 个真实 Gateway/Host SIGKILL 窗口、自有资源正常/启动失败/外部引用拒删与恢复 3 项、产品 UI 8 项、虚拟 WebAuthn 密码学/配对/证书 3 项、macOS 专用 Host 服务 install/run/drain/upgrade/uninstall 4 项、通用临时 prefix 安装器、macOS DMG 挂载/无系统 Node 运行/移除保留资料 32 项。当前主备 HA 5 项证明同步副本失效拒绝授权、旧主停止后提升、原 ID 恢复及无同步副本拒写；不证明生产或区域恢复。Android 使用现有 Java17/SDK 和独立 Gradle HOME，原缓存只读；日用服务和未知 Docker 资源未修改。

`packages-final-checks-results.json` 为当前 Host、安装器、桌面候选均退出 0。保留当前 Host 包 `host-release-final-local/anyvia-host-darwin-arm64.tgz`，当前安装器 `artifacts/architecture-delivery-iOnYap`，DMG `artifacts/architecture-delivery-ZsXR4Y/Anyvia-0.1.0-local-arm64.dmg`，当前 delivery/contracts/workspace 消费证据。它们是 test-key/ad-hoc 本地候选，正式签名、公证、发布未运行。

原生依赖只补固定测试夹具 OpenCode 1.18.35 / OpenClaw 2026.9.9；OpenClaw 使用独立固定 Node 26.8.2，项目仍为 Node22。固定归档/二进制 SHA、独立冻结 npm lock、489 个签名与 139 个 attestation 已核验，其他依赖脚本未开启。npm audit 保留 **5 个漏洞（2 moderate / 3 high）**，见 `openclaw-fixture-audit.log`；未获升级授权，没有把签名核验当漏洞修复或称供应链零风险。

#### 当前完整负载：两组通过，两组失败

每组保持原 full 输入：100 tenants、10000 实际本机 TLS/WSS、百万原分布历史行、100 TPS / 2000 durable events/s、4×32 Gateway pools、PG17.11、512MB buffers、4GB WAL、0.9 checkpoint、原链耐久设置 ON；实际 10 秒/1000 tasks 预热、3×30 秒稳态、10 秒故障窗口及独立实际 500ms PG 暂停。receipt 从 Host 终局 FULL journal COMMIT 前开始，包含 fsync。所有四组均为 **11000 tasks / 220000 durable events / 220000 ACK**，测量 10000 tasks，100 次重连/撤权；每个窗口分别判定，unknown 不剔除，未换成内存 ACK。

| 当前证据目录 | 本地 SLO | L1 p95/p99 ms | placement p95 ms | HTTP receipt p95 ms | browser Paint p95 ms | 重连/撤权 p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| `primary-full-final-local` | PASS | 53.77 / 142.37 | 236.11 | 168.53 | NOT_RUN | 97.15 / 560.06 |
| `sync-only-full-final-local` | PASS | 122.01 / 277.03 | 441.97 | 476.89 | NOT_RUN | 120.95 / 1380.08 |
| `paint-primary-full-final-local` | **FAIL** | 509.20 / 850.47 | 2189.57 | 2892.00 | 2858.23 | 474.19 / 826.80 |
| `sync-paint-full-coalesced-heartbeat` | **FAIL** | 784.31 / 1486.66 | 7658.54 | 4332.03 | 4212.48 | 488.55 / 1139.12 |

基础与同步备库两个 PASS 均覆盖三次稳态及故障窗口；工具总体仍 PARTIAL，因为真实外部验收未完成。原 standalone sync 的较早 FAIL 已有此更晚相同规模复验通过，**不覆盖浏览器组合失败**。同步两组均在全部四个 Gateway 停止、WAL 回放到位后比较全部原表、tenant_guard、clock_floor 的完整行数与 SHA，收敛 PASS。

两组浏览器均使用当前编译产品、100 个独立合成 owner 上下文、准确 TLS SPKI 钉扎、真实 DOM 可见区域及原生 Chrome Paint；每组全部 11000（含预热）都取得 Paint，覆盖 PASS，但延迟 SLO 仍 FAIL。Chrome 夹具固定每 renderer 64 MiB JS old-space；不通过减少任务、账号、连接或抽样达标。

诊断确认秒级延迟累积在原链准入/事务等待；Host journal fsync p95 约 2.44ms。失败窗口没有额外 checkpoint，查询 JIT 未启用；这些局部观察不证明唯一根因。`paint-primary-authority-diagnostic` 的 121 次阻塞链观察看到持有租户权威的 SQL 写后等待客户端下一命令，也看到实际写入/WAL/锁等待；该诊断额外有一个只读观察连接和阻塞查询，不能当无扰动基线。它在 7000 tasks 后因过期合成 effect 失败，139980 ACK，后续窗口未运行，原始失败不删除。

随后尝试把单个最终 SQL 写/约束检查/COMMIT 合成一往返：85+35 向量和 lint/types PASS，但 `paint-primary-full-singleton-wire` 仍 FAIL，7000 tasks、137054 ACK、6790 Paint，第三稳态与故障未运行。**这一实验已精确回退**；当前 PG 适配器与 PG 测试的 SHA 分别恢复为 `9086a1d26bbd9b1e7e91a4d89a3e70c43b1d22ad12550a6bcf8ca92526eb4ac7` / `d57f01a2aeeaa5456963416b725b3931be38d2e2e57b36cd7d0b6fd3288bce12`，与此前当前候选一致，35 个实验向量不计当前 33 个向量。实验全 diff 和处置见 `singleton-wire-experiment-disposition.json`。诊断时宿主 swap 使用约 11.2 GiB 只作为当时环境事实；未以此断言根因、修改日用实例或申请资源扩额。

#### 保留、清理与未完成项

`acceptance-map.json` 保留 A01–A31 规范输入、完整预期、当前向量和实际入口，所有总体仍 PARTIAL；逐项子场景映射不冒充真实全矩阵完成。剩余本地明确 FAIL 是浏览器及同步+浏览器完整 SLO，根因未充分证实，不能降阈值或称完整本地交付。真实三 OS/跨设备、至少两种真实 provider/审批、公网 NAT/企业代理、IaaS/IAM/incarnation/native TTL/VM/GPU/完整带宽/止费移交、独立不可回退恢复 authority、正式签名/公证、远端 CI、区域灾难、真实 72 小时和月度窗口继续 NOT_RUN/BLOCKED。

`cleanup-manifest.json` 对本任务已结束的旧合成 journal、重复包/产物和独立可重建 Gradle 缓存，逐文件 SHA 后清理 52 个对象，合计 **8080675064 字节逻辑量（约 7.53 GiB）**；APFS 实际可回收量未测量，不能等同逻辑量。最新两组 PASS、两组 FAIL 的原始 journal/Paint、必要诊断现场、全部摘要/失败/runner 回执、当前发行候选和专用卸载后 ledger 保留。当前源身份、制品哈希及资源最终核对见 `source-final.json` / `resource-final-after-cleanup.json`；只处理本任务确切自有资源，不全局 prune、不删除其他项目或未知数据。


### 2026-10-14 追加三轮与授权 Git 整合

用户要求继续三轮，若继续投入回报较低，提交并推送完整更新，保留本地与远程 main/PR 的全部工作。证据在前述唯一根的 `three-rounds-20261014T021856Z`；普通施工仍由当前会话执行，没有外派或新增监督账本。

1. **第一轮：只读 prepared query 的通用计划。** 事务内仅复用 SQL 计划，未缓存权限/结果，也未变更原写入/水位/同步耐久。85 个本地向量、33 个实际 PG 向量及 lint/types 通过；同原规模同步备库+100独立浏览器在预热失败：1000 接纳任务，17997 durable events/ACK，852 Paint，过期 effect 与绘制覆盖缺口，未开始稳态/故障验收。实验已精确回退，原 PG 适配器 SHA 恢复不变。
2. **第二轮：实际产品请求与详情核对。** 验证详情已随实时投影更新。复现手动刷新先读增量再建完整快照的重复读取，去除多余增量请求：一次操作仍有完整重新授权快照及新元数据。实际浏览器前置计数为 2 个 view 请求，修复后为 1，快照仍为 1；1000条任务完整性/移动窗口/固定目标切换/打开排队详情后原链完成等6项及原8项产品流程通过，build/lint/types通过。保留这一修复和回归，未声称它解决完整负载 SLO。
3. **第三轮：客户端资源约束与完整负载。** 100独立浏览器、原任务/连接/事件/池/PG耐久与所有SLO阈值不变，仅尝试 renderer old-space 64→32 MiB，并采集无原文的 Heap 与宿主资源曲线。完整模式失败：4000 接纳任务，78383 durable events/ACK，3901 Paint；过期 effect 与缺覆盖，后续稳态/故障未运行。实际 JS 堆100页合计416.3/418.2 MiB、每页最大约5.0/4.7 MiB，未证明64 MiB上限是瓶颈。实验和观测代码均恢复原64 MiB夹具，诊断现场保留。

当前直接源码施工能稳定保留的收益是第二轮产品修复；其余性能猜测没有形成通过证据。在现有共享宿主条件下继续同类试探的边际回报已低，依用户新授权进入提交/整合/推送，不降低门槛、不把最近不完整运行覆盖为早先完整 PASS。原始基础及同步备库完整负载的 PASS 保持其候选范围；浏览器性能仍未验收完成。

远程核对时 `origin/main=edaacfea`，本地/远程独有99/7提交，打开PR为0。远程新增设计/硬件文档及USB桥修复、合同向量和公包类型边界工作须与本地原链/云能力并存。只整合实际远程 main 和打开PR，不将其他历史分支或已关闭PR自行复活。提交前保全完整 diff/必需文件哈希，推送前验证最终 Git 候选、required gate、供应链与自有资源终态；不发布制品、不部署、不重启日用实例或消费真实付费服务。

推送范围历史凭据扫描有203项重复匹配，逐项归并后为7种已存在于远程main的相同合成拒绝向量或localStorage标识（5个文件）；精确行 SHA、脱敏上下文和指纹核对保留，未添加宽泛仓库豁免。新工作及合并候选另做暂存/最终范围扫描。实际提交、合并、推送与最终门禁回执在同轮证据记录，只有成功工具回执才算完成。


#### 合并候选最终本地验证

本地更新提交 `4e6bb389405e3d2403f988914d1d80ebfe7d60b8` 已保存，远程 `edaacfea` 的7项独有提交已整合进工作区；原99项独有历史保留，没有重写或丢弃分支内容。四个冲突按上述方式解决，合同响应向量为32项，远程共享 `DeviceTransport` 同时取代本地重复端口，运行时业务体保持；索引/Web client 从最终来源重新生成。远程新增硬件/设计材料保留，只清除一处多余EOF空行。

合并候选实际结果：`merged-gate-full`、API-index、85本地+33实际PG向量 PASS；完整公共门禁仍为Node2543 PASS/59 SKIP、tooling311、smoke1、native9、Chromium171 PASS/4 SKIP、实际本地原链E2E通过。`merged-sync-browser-smoke` 为**SMOKE_PASS**，100 tasks/2000 durable ACK、全部100原生Paint、实际主备全表收敛；仅为两个租户的小规模真实闭环，**不抵扣完整SLO的FAIL**。额外UI窗口6项、原产品流程8项均通过。

architecture-package14项、delivery、workspace-package9项、临时prefix安装器、macOS桌面32项及Host当前本地包通过。当前桌面位于 `artifacts/architecture-delivery-3DJmT6`、安装器 `architecture-delivery-PVJXxo`、delivery `architecture-delivery-SlceyB`、contracts `architecture-package-061o98`、包消费 `workspace-packages-a2IFem`，Host包在本轮证据的 `merged-host-release`。仍为test-key/ad-hoc候选，未正式签名、公证或发布。

补查远程USB桥时先发现Pillow缺失，按组件原锁定版本Pillow12.3.0/pyserial3.5在私有venv安装官方wheel，核PyPI HTTPS元数据SHA后以require-hashes离线安装，未全局安装或升级版本。负例夹具的Windows字体路径在Mac不存在，补字体加载替身，保持真实frame转换、500ms时钟推进和过期帧禁止私有写入断言；最终4 PASS/1平台字体SKIP。该替身不冒充真实字体渲染或物理USB设备验收。包消费首次npm超时、桌面首次官方Node校验和请求ECONNRESET均保留失败；确认终态后用本任务缓存和原校验条件各复验一次通过，没有跳过SHA或放宽检查。

本节验证是作者本地自检；63个公共SKIP与1个额外USB字体SKIP、完整浏览器SLO失败、真实设备/provider/IaaS/公网/72小时/签名/远端CI未验仍分别保留。按新授权完成Git整合和推送，不等于I0–I8/A01–A31完整产品验收。最终远程OID、与本地/跟踪main相等、无打开PR、自有资源零残留与制品/源哈希，以 `three-rounds-20261014T021856Z` 内最终回执为准。

#### Git 推送、远端门禁与资源收尾

整合提交 `c24d39764511909d542d2f291153993c5777ec63` 已成功推送到远程 main，两个父提交分别为本地更新 `4e6bb389` 和远程 main `edaacfea`。2026-10-14 03:54 UTC 的 GitHub 已认证 git-ref API 读回与本地 HEAD、origin/main 完全一致，工作区干净，开放 PR 为0，因此没有额外 PR 可合并；未复活历史分支或关闭的 PR。Git HTTPS 读回曾超时，精确清理该调用两个 helper 的进程链后有界重试 API 成功，原失败回执保留。

推送触发的 Linux display、Public contribution checks、Android surfaces、Windows desktop candidate、Apple core 五个 Actions 均为 failure；所含6个作业的步骤数均为0。已成功读取的 Android 及两个公共门禁作业注释明确为 Actions 预算阻止使用（原文：`The job was not started because an Actions budget is preventing further use.`）；另3个作业的注释读取网络失败，不能虚构其独立原因。远程 CI 记为未执行/受阻，不能折算成代码测试通过，也未调整账户预算、启用付费资源或绕过门禁。具体运行及注释分别保存在 `remote-ci-diagnosis.json`、`remote-ci-annotations.json`。

`resource-final-post-integration.json` 核对本次连续工作的119份自有 PG 资源记录全部 cleaned；将实际 Docker 清单与记录中的完整容器/卷/网络 ID 比较，残留为0，活动自有进程为0。只读取其他对象清单，没有全局清理或修改日用实例。

`post-integration-cleanup-manifest.json` 在逐文件 SHA、原 producer log、最新替代通过结果及 Git 双父恢复证据核对后，清理5份上一候选包目录、1份失败包消费夹具和2份临时 binary diff，共8个确切自有对象、1231685792字节逻辑量（约1.15 GiB）；实际APFS可回收量未测量。保留当前五类制品及Host包、16项制品哈希、所有失败/门禁摘要、两份早先完整浏览器FAIL和本轮两份失败现场；不重建已清理历史副本。整合源码357项哈希及未变更root lock SHA保存在 `source-post-integration.json`。

本次收尾提交仅补充这一记录，产品源码与上述已验证整合提交一致。最终远程 main 身份及文档提交与产品提交的关系另以本轮 `final-main-verification.json` 为准；完整浏览器SLO、真实外部条件和远端CI的未完成状态继续保留。


### 2026-10-15 最新 main 的 SLO 根因排查与本地复验

本节是 `slo-root-cause-20261015T063120Z` 的历史候选快照；下述四组 FAIL 保留。随后同日的触发器修复、最新四拓扑和门禁见[后续记录](#2026-10-15-触发器重复解析对照与四拓扑复验)。

本轮在 `/Users/wangyixiao/WorkSpace/Octoooo` 直接施工。06:31 UTC 实际 fetch 后，HEAD、main 与 origin/main 均为 `7fd9c37e021af733ff7cc9a378a21e1a317419aa`，起始工作区干净。没有 checkout/reset/stash，也没有重建已清理的 worktree、clone 或历史副本。证据根是 `/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261015/slo-root-cause-20261015T063120Z`，0700 私有；所有下述相对证据名均属于该根。原有工作完整保留；本轮没有 commit、push、部署、日用服务变更、全局安装、真实账号调用或真实付费资源。

#### 已证实的问题与当前保留修复

1. 原实时单例读取进入独占租户权威，并把水位的 guard-row 写锁保留到业务读取结束；批量纯读取却使用共享权威。实际 PG `pg_locks` 前置回归观察到 ExclusiveLock 并失败；当前单例为 ShareLock。纯读取先持久提交原 scope 水位，再建立新一致快照；保留共享 session lock，另一副本读取可推进，原写者／撤权仍必须等待。每次重新验证原 session/device、guard、tenant/RLS；拒绝回调不执行，拒绝后的水位仍持久存在。
2. 分离水位后的只读业务阶段仍对 session/device `FOR SHARE`，取得写 XID。实际见证由 `transaction_read_only=off`、非空 XID 改为 `on`、XID null。当前纯单例／批次使用数据库 READ ONLY，读取原会话数据时不再加多余行写锁。混合后台批次保持原事务语义，单元的 readOnly 无业务写入校验与保存点仍保留；没有以“纯读”标签放行写入。
3. 共享只读初版对同一已预编译读取需要三个数据库往返。前置回归实际记录 3 并失败；当前将原水位 COMMIT 和后续新 READ ONLY 快照按顺序放在同次发送，实际为两次往返，结果仍等待最终 COMMIT。真实延迟约束触发器阻塞水位 COMMIT 时，原水位尚不可见、业务回调和响应均为零；释放后才读取。最终 COMMIT 回应丢失按原 request ID 返回 COMMIT_UNKNOWN，原链 effect 为零，随后原读取仍正确。
4. 浏览器夹具原来只等待页面壳和发送按钮，不能证明历史投影已加载。现在全体 100 个独立上下文分别等待实际产品的 1000 项完整初始投影，再开始原定 10 秒／1000 任务预热。视口、64 MiB renderer 上限、独立账号、TLS SPKI、每任务原生 Paint、任务／事件／连接／池额度与全部 SLO 阈值未降低。

最终 PG 适配器 SHA256 为 `4af0a8c0be5681030da58534ff2a2752084f0086def2168e1560fff0cffbeb27`，PG 向量为 `5b75352eb05a888d657aa9fab58dfa79cc574f0f23314ddee11f7584633e9f01`。全部生产／夹具输入哈希见 `final-load-source.json`；root lock 仍为 `37ff75c81e9b371c722df59111d5a7a1dc4dcfdfe78103d43fd4f9aa7a9ae92f`。项目依赖已经恢复且实际解析，最终完整构建从当前源码生成合同包；本轮没有升级版本或绕过供应链检查。

#### 对照、失败与回退

当天原 main 的无浏览器完整对照 `main-primary-control` 也 FAIL，11000 tasks／220000 ACK 齐全，L1 p95 518.97ms、placement p95 2474.52ms、HTTP receipt p95 1326.87ms。它在约 130 秒采样中有 67422 次 WAL 同步、约 74889ms 累计同步时间，测量期没有新增 requested checkpoint。pool waiting 为零及事件循环局部观测不能证明整体没有排队；这些数据不足以把宿主 swap、Chromium 或磁盘确定为唯一根因。

`--surface-http-diagnostic` 使用实际产品 projection loader、真实本机 HTTP/TLS 和逐次服务端授权，去掉 Chromium 仍有秒级超标；它只报告 DIAGNOSTIC_COMPLETE，不产生浏览器 PASS，相关互斥参数负例在创建资源前拒绝。该对照证明 Chromium 开销不是全部解释，不证明 DOM／内存没有影响。

所有以下 full 失败均保留原日志、统计和 runner 终态；不足完整任务／Paint 的运行，其后续窗口是 NOT_RUN。failure.json 为含预热累计值，HTTP 诊断 results.json 的 timings 为其测量窗口；不能把这些百分位与最终完整测量 10000 样本直接当作配对改善率。

| 证据目录 | 工具状态 | 接纳 tasks / ACK / Paint | placement p95 ms（各原统计范围） |
| --- | --- | --- | --- |
| `browser-primary-before` | FAIL | 4000 / 76075 / 3724 | 18646.60 |
| `browser-primary-shared-reader` | FAIL | 4000 / 79673 / 3982 | 11259.11 |
| `http-surface-full` | DIAGNOSTIC_COMPLETE | 11000 / 216276 / 0 | 11752.64 |
| `browser-primary-parallel-reads` | FAIL | 996 / 19911 / 995 | 31109.76 |
| `browser-primary-readonly-ready` | FAIL | 1000 / 3473 / 73 | 69106.04 |
| `browser-primary-coalesced-reads` | FAIL | 4000 / 79484 / 3972 | 8535.03 |
| `browser-primary-read-lanes` | FAIL | 4000 / 78765 / 3930 | 9947.69 |
| `browser-primary-read-boundary` | FAIL | 4000 / 76208 / 3762 | 35894.42 |
| `browser-primary-two-wire-read` | FAIL | 4000 / 78607 / 3910 | 24308.85 |

`browser-primary-before` 使用原 main PG 适配器精确 SHA，之后恢复本轮候选。初次资源采样器因 PATH 中找不到 sysctl 在负载启动前退出，其失败也保留；仅修复私有采样器的绝对路径后运行上述对照。

跨租户合并水位虽降低局部只读执行时间，完整浏览器仍失败，新增单通道还被实际 PG 回归证实可阻塞无关租户；有界多通道也没有完整收益证据。该整组实验已精确回退，源码、向量、失败与处置在 `coalesced-reader-experiment-disposition.json` 及对应快照。更早的直接并发读取旁路在预热出现 503，已回退。强制切开混合读写批次是本轮额外假设：原合同允许其读取前序真实 SQL 并共享最终 COMMIT；额外拆批增加持久提交，已恢复原最多八单元语义，纯读取最多四单元、交互写入独立 COMMIT、原准入／FIFO／保存点／耐久条件均保留。其失败和更正见 `mixed-boundary-experiment-disposition.json`。这些回退没有删除原验收条件，实验向量不计入当前 39 项。

#### 最终固定候选的四种完整拓扑

统一输入不变：100 tenants、10000 实际本地 TLS/WSS、百万历史行、100 TPS、每任务 20 durable events、四 Gateway／总 128 PG pool、PG17.11、512MB buffers／4GB WAL／0.9 checkpoint；fsync、synchronous_commit、full_page_writes、autovacuum 均 ON。原 10 秒实际预热，三次 30 秒稳态、10 秒故障峰值、独立 500ms 暂停；receipt 从 Host 终局 FULL fsync COMMIT 前开始。每个窗口独立判定，任何缺覆盖、expired、异常或超阈值都不通过。

| 最终证据 | SLO | tasks / durable ACK | L1 p95 / p99 ms | placement p95 ms | HTTP receipt p95 ms | Paint p95 ms |
| --- | --- | --- | --- | --- | --- | --- |
| `final-primary-full` | **FAIL** | 11000 / 220000 | 796.12 / 1164.12 | 3198.92 | 2611.22 | NOT_RUN |
| `final-sync-full` | **FAIL** | 11000 / 220000 | 347.61 / 665.38 | 1220.88 | 1666.04 | NOT_RUN |
| `final-browser-full` | **FAIL** | 11000 / 220000 | 925.69 / 1326.69 | 12734.06 | 5962.45 | 5866.08 |
| `final-sync-browser-full` | **FAIL** | 4000 / 79559 | 1658.38 / 2258.63 | 31276.95 | 10697.53 | 10131.46 |

前三行百分位为完整测量 10000 项，均完成三个稳态和故障窗口；同步基础组全部原表、tenant_guard、clock_floor 完整行数／SHA 收敛 PASS，不能抵扣延迟 FAIL。普通浏览器原生 Paint 为全部 11000（含预热），100 页各有实际 1000 项投影就绪见证；覆盖通过，延迟失败。同步加浏览器组统计只含已运行的 4000 项（含预热），3973 Paint，存在过期合成 effect，后续两个稳态、故障、重连／撤权和全表收敛未运行，不能称完整运行或用已观测 Paint 的局部证明抵扣缺失。

这些是当前固定源码的最新失败，早先基础／同步完整 PASS 仅保留历史身份。读取序列化、纯读写 XID 和往返成本有直接证据，但仍有秒级原链准入／事务积压，**尚未证实并消除全部根因**。完整性能仍是可执行本地 FAIL；不能改成外部 BLOCKED，不能称全部本地交付完成。

#### 当前门禁、分发和外部边界

`final-required-checks-results.json` 的 PG conformance 为 **86 个 Node 向量 + 39 个实际 PG 向量**；HA 5 项、SQLite→PG→SQLite 3 项、两个真实进程十个 L1–L5 SIGKILL 窗口、资源正常／启动失败／他方引用拒绝与恢复 3 项、原产品 UI 8 项、1000 行窗口与刷新 6 项、虚拟 WebAuthn／配对／证书 3 项、API-index、architecture-package、delivery 和 workspace-package 消费均实际退出 0。都属于作者本地自检，合成 native/provider、虚拟认证器和 test-key 不冒充真实验收。

`final-gate-full` 在 Node 阶段有一项既有 `tests/codex-human-requests.test.ts` 的合成 stdio 启动观察超时：2543 PASS／59 SKIP／1 FAIL，其后 tooling／smoke／native／Chromium／E2E 未运行。该失败原样保留，未改测试或超时；同源码原条件 `final-stdio-focused` 七项通过。随后仅一次相同完整入口 `final-gate-full-recheck` 于 10:08 UTC 实际退出 0：Node **2544 PASS／59 SKIP**、tooling 311、smoke 1、native 9、Chromium **171 PASS／4 SKIP**，实际本地原链 E2E PASS。63 个 SKIP 保持未运行；stdio 首次超时的唯一原因未确认，不宣称修复了该连接器。最终公共门禁通过不覆盖四组 SLO FAIL。

当前合同分发为 `artifacts/architecture-package-5q0xSY`（14 项）、分发候选为 `artifacts/architecture-delivery-Zj7qq8`，包消费为 `artifacts/workspace-packages-xxaCMs`（9 项）；它们是当前代码的本地构建／消费证据，不是正式发布，不自动替代旧 Host／DMG 的真实安装验收。分发日志、清单和源哈希留存；旧五类制品和私人恢复材料没有重建或删除。

Actions 预算与本地问题分别记：上轮推送 main 的已读注释明确预算阻断，未启动的作业／步骤不是代码测试失败或通过；本轮没有再次推送或启用预算。真实三 OS／跨设备、两个真实 provider／审批、公网 NAT／企业代理、IaaS/IAM/incarnation/native TTL／强资源与费用止费、独立不可回退 authority、正式签名／公证、远端 CI、区域恢复、真实 72 小时和月度窗口继续 NOT_RUN/BLOCKED。本地 HA／短负载／局部门禁不能抵扣这些条件。

可复制入口的 cwd 是本仓根；Node `/opt/homebrew/opt/node@22/bin/node`，pnpm `/Users/wangyixiao/.local/bin/pnpm`，Python `/opt/homebrew/opt/python@3.12/libexec/bin/python3`。使用私有 HOME/USERPROFILE、项目 Chromium 目录、清除真实 provider/cloud/runtime 变量，按现有回环代理访问必要公有依赖。长调用由有硬超时、关闭 stdin、进程组清理的 runner 持有，完整 argv 在 `final-load-checks.json` / `final-required-checks.json`。负载原入口如下，四种拓扑仅分别追加无选项、`--synchronous-replica`、`--browser-paint`、两者同时，output 必须各自新建：

```sh
/opt/homebrew/opt/node@22/bin/node node_modules/tsx/dist/cli.mjs scripts/test-multi-device-load.ts --output /absolute/new/private-evidence --seed 20261013 --timeout-seconds 900 --mode full --steady-seconds 30 --replicas 4 --pool-connections 128 --warmup-seconds 10
```

`resource-final.json` 于 10:09 UTC 核对本轮 42 份及此前 119 份、共 161 份结构化自有 PG 记录全部 cleaned，并纳入 6 份本机 HA、45 份同步网络恢复记录；按全部已记录容器全 ID／确切名称、卷名、网络全 ID／名称对照实际 Docker 清单，容器／卷／网络残留为零，自有负载／Chromium 进程为零。其余 12 个 Docker 容器只读列名，未停止或修改。当前新证据根约 2.2 GiB，保留所有本轮失败与最终四拓扑原始现场，不重建旧历史副本，不声称 APFS 物理回收量。最终 source／compiled artifact 哈希、diff 和文档链接结果见 `source-final.json`、`artifact-final.json`、`documentation-final.json`。本轮所有结果仍属作者自检；完整 SLO 与真实外部验收没有关闭。


## 2026-10-15 触发器重复解析对照与四拓扑复验

本节记录触发器修复时的未提交候选；当前状态以后续“同步提交与准入分离对照及只读往返修复”一节为准。开工记录 `starting-source.json`／`starting-source.patch` 和两份原 untracked 文件副本完整保护原 11 项工作。HEAD 未变，前轮共享只读／持久水位／新快照顺序修复的 PG 适配器保持原 SHA `4af0a8c0be5681030da58534ff2a2752084f0086def2168e1560fff0cffbeb27`；原阈值、准入、FIFO、鉴权、原始身份和耐久边界未调整。

本轮私有证据根：`/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261015/slo-bottleneck-20261015T101547Z`（下称 E）。源快照分别为 `starting-source.*`、`diagnostic-source.*`、`source-before-four.*`、`source-verified-four.*`，每次长调用有唯一日志、硬超时及 runner 终态，无未知在途调用重复启动。

### 先证伪字段裁减，再确认重复解析

SQL 诊断保留原完整浏览器负载，仅在显式 `--sql-profile` 时增加嵌套统计、I/O 时间和脱敏的持锁命令分类。第一组首个 4000 tasks 的元数据两类查询累计返回约 280 万行，伴随大传输量、共享／独占权威锁等待；pool waiting 为零不足以证明没有准入积压。嵌套统计不可相加当作独立 CPU 时间，profile 也有自身开销。

只裁减 hint 无用字段的第一次试验，确实从 4000 tasks／79441 ACK／浏览器缺覆盖推进到 11000／220000 完成，但同输入重放不支持稳定收益：对照 `profile-browser-control-replay` 完整 placement p95 为 1633.13ms，裁减组 `profile-browser-projected-replay` 为 4941.32ms（两者均含预热统计）；SQL 投影把重复 JSON 解析移到服务器，数据库 CPU 反而上升。该试验 **REJECTED_AND_REVERTED**：七份输入按 `before-hint-*` 逐项 SHA 精确恢复，ReadSet 字段投影 API、SQLite／PG 投影分支和负载注入均未保留。试验、原始失败和处置见 `projection-experiment-disposition.json`；不以第一组偶然改善决定修复。

转而在同一隔离 PG、同一实际非 owner 应用角色及 FORCE RLS、相同 500 行、每轮回滚下交替原函数和只解析一次函数：每类 8 轮，即四次 A/B。bounds 对照 24 条观测，immutable 对照 32 条观测；未关闭任何 CHECK、触发器或外键。随后用冻结的原 SQL／优化 SQL 在新隔离 PG 重放，结果可重复：

| 触发器 | 首轮耗时下降 | 冻结 SQL 重放耗时下降 |
| --- | --- | --- |
| nodes bounds | 93.89% | 93.71% |
| grants bounds | 91.21% | 91.37% |
| budgets bounds | 88.33% | 89.02% |
| effects immutable | 85.81% | 86.05% |
| attempts immutable | 91.05% | 91.52% |
| receipts immutable | 88.74% | 88.41% |
| audit immutable | 76.63% | 75.70% |

这里是每批 500 行的实际触发器时间中位数，**不是端到端 SLO 改善率**。最小产品修改仅在 `apps/gateway/src/adapters/execution-schema.ts`：三个 bounds 函数每次解析 NEW 一次，六个 immutable 函数每次各解析 NEW／OLD 一次。所有原字段、十进制／int64／容量边界、JSONB `IS DISTINCT FROM` 的 null／缺失语义和 DELETE 禁止逐项执行；未缓存鉴权／数据，未跳过审计、水位、fsync 或同步复制。

`trigger-control.ts`、`immutable-control.ts` 现在读取各自 `*-control-fixed/function-{control,once}.sql` 的冻结输入，因此不随当前源码改为优化版而丢失原 A 组。`*-control-executed-source.ts` 保留首次实际执行的源；`*-control-replay` 再次验证 SQL 文件字节相同。结果及 SQL SHA 汇总于 `trigger-cost-summary.json`。从本仓 cwd 用 Node/tsx 运行两份脚本并传一个新的绝对 output 目录即可重放，仍须通过现有有界 runner；不复用旧目录。诊断脚本的两次夹具错误、初次类型推断错误及各自修正日志保留，未当作通过。

该优化作用于生成的新 PG schema。本轮只操作新建隔离测试 PG，没有为已有实例自动替换函数；既有部署的受控函数升级、真实安装和生产效果未验，不据本地新库证明其已生效。

### 当前固定候选四拓扑：两项通过、两项失败

输入仍为 100 tenants、10000 实际 TLS/WSS、100 万历史任务、100 TPS、20 durable events/task、四 Gateway 各 32／合计 128 PG pool，PG17.11／512MB buffers／4GB WAL／0.9 checkpoint；fsync、synchronous_commit、full_page_writes、autovacuum 全 ON。实际 10 秒／1000 任务预热、三次 30 秒稳态及 10 秒故障分别过门。独立 Docker Unix HTTP 进程定时暂停 PG 500ms，实测四次为 525.52、532.12、551.68、531.45ms，不拿目标值代替实测。HTTP receipt 包含 Host 终局 FULL journal COMMIT 的 fsync；Paint 是实际产品原生 Chrome Paint。

最新四次为 `verified-*-full`，均 **11000/11000 tasks、220000 durable events 和 ACK**，每个窗口完整。下表列**预热／三个稳态／故障中最差窗口的各项 p95**，便于核对逐窗口门槛；不同列的最差值可能来自不同窗口，不以总体平均或总体百分位遮盖失败。

| 证据 | 本地 SLO | L1 p95 ms（≤300） | placement p95 ms（≤1000） | HTTP receipt p95 ms（≤2000） | Paint p95 ms（≤2000） |
| --- | --- | --- | --- | --- | --- |
| `verified-primary-full` | PASS | 174.67 | 485.49 | 324.92 | NOT_RUN |
| `verified-sync-full` | **FAIL** | **320.45** | 593.96 | 503.11 | NOT_RUN |
| `verified-browser-full` | PASS | 235.75 | 716.31 | 600.22 | 1261.14 |
| `verified-sync-browser-full` | **FAIL** | **424.32** | **1495.51** | **2538.42** | **2610.59** |

L1 p99 的最差窗口分别 461.84／500.10／508.82／608.86ms，均低于 1000ms；四组都各完成 100 次重连与 100 次活连接撤权清退并满足原阈值。两组同步负载的全部原表、tenant_guard、clock_floor 行数／SHA 收敛通过；两组浏览器都逐项核完 11000 Paint、无 trace overflow 或缺样。两项本地 SLO 通过的工具总状态仍为 PARTIAL，因为真实 provider、72小时和月度等未运行，并非完整产品 PASS。

`verified-sync-full` 的完整测量总体 L1 p95 仅 61.13ms，但**故障窗口 320.45ms 仍必须判 FAIL**，不能沿用仅 bounds 修复时 `final-sync-full` 的 PASS。组合组第一个稳态 L1 424.32ms／placement 1495.51ms／receipt 2538.42ms／Paint 2610.59ms，第三稳态 L1 319.29ms／Paint 2018.07ms，故障 L1 400.13ms／placement 1070.85ms，仍是可执行本地失败。中间四拓扑 `final-*-full` 的两 PASS／两 FAIL 全部保留，不充作最新验收。

触发器重复解析的因果开销已经确认并修复，**剩余同步复制与完整浏览器组合的延迟根因尚未全部闭合**。不得从微观对照推出整条链路已解决，也不将本地 FAIL 归为 Actions 预算或外部 BLOCKED。下一诊断点是对齐故障前后可信水位／原链 COMMIT、跨副本锁持有和等待、standby flush 及原请求时间，区分同步提交等待与准入积压；不直接放宽故障时延或缩短负载。

### 当前门禁、证据体积与边界

`required-checks-results.json` 的 13 项全部实际退出 0：完整 `pnpm gate:full`、API-index、86 个本地 Node 向量和 **43 个实际 PG 向量**、本地流复制 HA 5 项、SQLite→PG→SQLite 3 项、两个进程的 10 个 L1–L5 SIGKILL 窗口、资源生命周期 3 项、原产品 UI 8 项、1000 行窗口／刷新 6 项、虚拟认证／配对／证书 3 项、architecture-package 14 项、delivery 及 workspace-package 消费 9 项。

完整公共门禁本次一次运行通过：Node **2544 PASS／59 SKIP**、tooling 311、smoke 1、native 9、Chromium **171 PASS／4 SKIP**，原链 E2E PASS；63 个 SKIP 继续单列，不能称全平台全量通过。新增 PG 向量逐个拒绝 126 个非法数值／过容量案例，保留 66 个 null／缺字段／int64 上界兼容案例；六类不可变身份拒绝 84 个篡改／null 缺失差异／DELETE 案例，保留 12 个等价 JSON／仅 revision 更新案例，每个案例回滚后原行字节未变。DELETE 权限仅为本机夹具临时授予并回收，以实际触发保护，而非用权限错误冒充触发器证据。

当前本地生成／消费证据为 `artifacts/architecture-package-KqwyKz`、`artifacts/architecture-delivery-uuOKH6`、`artifacts/workspace-packages-70TYUo`。代码与测试哈希分别为 schema `5c6b74c61cab21f016ec21c78ca5bb266239485a13a10b952f541eeaf71e8b72`、PG 向量 `7d0a11137c9965a0f9e0967204943fe423a8562de9296f6d367f4ddb0c2a17bd`；root lock 保持 `37ff75c81e9b371c722df59111d5a7a1dc4dcfdfe78103d43fd4f9aa7a9ae92f`。最终完整 source／compiled artifact SHA 和文档核对另见 E 的 `source-final.json`、`artifact-final.json`、`documentation-final.json`。

资源收尾 `resource-final.json` 核对本轮 30 份及前轮 161 份，共 **191 份自有 PG 记录全部 cleaned**；包含 49 份同步网络和 7 份 HA 记录，确切容器／卷／网络残留为零，自有负载／Chromium 进程为零。其余 Docker 对象仅只读核对，没有全局 prune 或修改日用实例。

只对本轮 12 份确切自有且已关闭的 journal 做无损 gzip：逐份核 SQLite quick_check、receipts／ACK／inbox 行数、源 inode/mtime 和完整解压 SHA，验证后移除未压缩副本。原约 3.20GB journal 转为约 0.46GB，逻辑减少 2738218141 字节；结果、失败、trace、SQL 与 source 快照全保留，当前 E 约 664MiB。凭 `journal-compression.json` 可逐份恢复到原 SHA；没有声称 APFS 物理释放量，也未删除／重建以前的历史副本。

Actions 继续单列：此前已读作业注释明确预算阻止启动，本轮未推送、未触发新 Actions，也没有修改预算或使用付费资源；远端未执行不是本地代码门禁通过。真实跨设备／三个 OS 服务、两个 provider、IaaS/IAM／原 writer 排除、正式签名／公证、区域恢复、独立恢复 authority、72小时及月度窗口均保持原 NOT_RUN／BLOCKED 边界。当前所有通过均为作者本地自检，整体 SLO 和完整交付仍未完成。


## 2026-10-15 同步提交与准入分离对照及只读往返修复

本节记录上一轮未提交候选的历史事实；当前结果以文末「2026-10-16 浏览器等待分解与完整负载复验」为准。起点仍是 main `7fd9c37e021af733ff7cc9a378a21e1a317419aa`；保护开工 13 项已有 tracked/untracked 工作，未 reset、stash、提交、推送、部署或修改日用实例。前轮触发器 parse-once 修复和共享只读／持久时钟／新快照顺序保留。当前所有证据均为作者本机自检，尚未完成全部 SLO 或完整产品验收。

私有证据根为 `/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261015/sync-admission-20261015T125417Z`（下称 E2）。`starting-source.json/patch`、两份原 untracked 副本、各候选快照和所有失败均保留；`evidence-summary.json` 绑定当前源码 SHA、逐窗口判定和对照结果。没有重建已清理的历史副本。长调用仍由唯一有硬时限、关闭 stdin 的 runner 持有，先恢复已知终态再推进。

### 四轮对照区分等待发生的位置

`calibration/results.json` 使用同一实际同步 PG、原应用角色与 RLS、原业务 COMMIT 和耐久设置，交替四对控制：

| 控制 | 准入等待范围 ms | 原事务执行范围 ms | 实际 SyncRep 后端 | 本地槽位等待者 |
| --- | --- | --- | --- | --- |
| 独立进程暂停 standby 500ms | 0.02–0.04 | 509.70–514.32 | 每次 1 | 每次 0 |
| 两个租户 authority 持锁占满本地业务额度，第三租户排队 | 510.11–515.95 | 4.91–8.18 | 每次 0 | 每次 1 |

因此同样约 500ms 的端到端停顿可以明确发生在不同位置，不能全部归因于同步备库。原完整负载的 `observed-sync-full`／`observed-sync-browser-full` 增加显式 `--wait-profile` 后，采集 PG wait/replication 与 100ms 客户端队列快照：组合组原链平均准入约 192–259ms，多类原链 COMMIT 响应均值约 10–16ms，非故障时 standby flush lag 的采样 p95 约 11ms。pool waiting 全程为零，仍有明显本地准入积压。采样占用不等于精确等待时长，COMMIT 响应时间也不全是远端等待；profile 结果一律 **DIAGNOSTIC_COMPLETE**，不得提供正式验收。

`--wait-profile` 仅观察现有连接、脱敏命令分类、LSN／lag 和有界队列，不输出原 SQL／内容／凭据；无该选项时不启用这些采样。原负载、权限、fsync、复制和授权路径没有因诊断变更。

### 撤回两项槽位试验，保留较小的只读往返修复

固定 metadata 上限从 8 降到 4 的同库对照可以让更多业务进入数据库，但四拓扑没有稳定收益，正式浏览器组还缺覆盖。随后共享 28 个非保留槽位，确实在四对控制中消除了“4 个业务排队但 4 个槽位闲置”，并能恢复原 8 路 metadata 并发；完整负载仍有同步预热超限和两组浏览器退化。两项试验均 **REJECTED_AND_REVERTED**，生产源码已恢复原 metadata 8／authority 20／额外四槽保留及原 FIFO，未增加总 pool。处置分别见 `static-slot-disposition.json`、`dynamic-slot-disposition.json`；各轮 `final-*`／`dynamic-*` FAIL 留存，不计为当前修复或通过。

PG 等待采样还显示客户端 `ClientRead` 间隙中原 authority 仍被持有。`read-wire-control/results.json` 在同一同步 PG 中进行四对交替控制：只在客户端边界扣留已完成 SQL 的响应，原两次往返读会阻止下一写者；候选的一次往返读让写者在响应尚被扣留时完成，四次均保留读者原快照 revision。该证据直接确认锁寿命和往返差异，不把微观结果当作完整 SLO 改善率。

最小产品修改位于 `apps/gateway/src/adapters/postgres/execution.ts`：只对没有 `idsFrom` 的固定图只读请求，把原“持久 floor COMMIT → 新 REPEATABLE READ READ ONLY 快照／原 guard／session／RLS／读取 → COMMIT／shared unlock”按顺序放在一次实际 PG 调用。业务回调仍是同步纯读，原 guard 校验完成前不返回结果；没有原业务写入可被提前提交。依赖图仍保留原事务内解释器 fallback 和两次往返路径；所有写入、交互原 COMMIT、背景最多 8 单元／纯读最多 4 单元、原始身份、拒绝后持久 floor 和不确定结果语义保持。网络响应丢失继续携带原 request ID 报 CommitUnknown。

真实 PG 回归增加到 47 项：用实际 restrictive SELECT policy 验证固定图业务读取为 READ ONLY 且无 write XID；扣留 SQL 响应时验证写者进展与读者原快照；验证错误 session 不进入回调、拒绝 floor 持久化、伪只读回调无法写入；固定图和依赖图分别注入真实 floor COMMIT 阻塞及最终响应丢失。原共享 authority、写者排除和不规则依赖 fallback 向量继续覆盖其对应路径，未删除原验收条件。

额外 `wal-group-control/results.json` 四对真实同步 PG 控制，只在新建隔离数据库改变 commit_delay：1000 个原 audit/clock 单元每秒、100 tenants、每轮 5000 个 5.5KiB 记录全部提交。1000μs 延迟减少了 fsync 次数，但每对 p95 都比 0μs 更差，p99 也无稳定改善。该调参没有采用；fsync／synchronous_commit／full_page_writes 始终 ON，日用或现有实例未修改。

### 五窗口门禁修正及最新四拓扑

此前 runner 已要求预热任务／ACK 收敛，但 `observedThresholdsPass` 没有包含预热时延，与既定逐窗口验收及文档不一致。`scripts/multi-device-load-thresholds.ts` 现在明确校验**预热、三个稳态、故障共五个窗口**；缺窗口、未知 Paint 或任一失败都不能被总体／后来 PASS 覆盖。五项回归覆盖这一边界，原 HTTP-only 诊断与 Paint 验收互斥测试保留。该改动补齐原门槛，没有降低或排除预热。历史 `balanced-observed-sync-full` 即使工具字段为 true，按其原始预热 346.87ms／placement 1339ms 仍为 FAIL，原文件不覆写。

四组 `read-wire-*-full` 为当前源码的最新正式复验，均关闭 wait/sql/resource profile 和 HTTP-only 诊断。输入仍为 100 tenants、10000 实际 TLS/WSS、百万历史行、100 TPS／20 events、四 Gateway 各 32 pool；PG17.11／512MB／4GB／0.9，全部耐久与 autovacuum ON；10 秒实际预热、3×30 秒稳态及 10 秒故障峰值独立判定。下列各列取**已观测窗口的最差 p95**，不同列可来自不同窗口；缺失窗口不补值或推断通过。

| 最新证据 | 本地 SLO | tasks／ACK／Paint | L1 p95 ms（≤300） | placement p95 ms（≤1000） | HTTP receipt p95 ms（≤2000） | Paint p95 ms（≤2000） |
| --- | --- | --- | --- | --- | --- | --- |
| `read-wire-primary-full` | PASS | 11000／220000／NOT_RUN | 156.37 | 508.77 | 304.30 | NOT_RUN |
| `read-wire-sync-full` | PASS | 11000／220000／NOT_RUN | 173.93 | 642.31 | 774.92 | NOT_RUN |
| `read-wire-browser-full` | **FAIL** | 11000／220000／11000 | **548.90** | **3214.16** | **3536.53** | **3633.32** |
| `read-wire-sync-browser-full` | **FAIL，缺完整覆盖** | 10000／199396／9961 | **2330.58** | **15480.10** | **7585.28** | **7066.51** |

普通／同步备库五窗口均完整，最差 L1 p99 为 487.60／481.85ms；两组均完成 100 次重连和 100 次撤权清退，同步组全部原表、tenant_guard、clock_floor 行数／SHA 收敛 PASS。其工具总状态仍为 PARTIAL，真实外部验收没有因此通过。同步故障窗口 L1 p95 **105.53ms**／placement **399.50ms**，本次不再是剩余失败窗口；该结果不能保证任意宿主负载下都稳定通过。

普通浏览器完整五窗口与 11000 原生 Paint 已覆盖，延迟失败；组合组仅完成预热和三个稳态，存在 expired synthetic effect 和缺少 39 个终态 Paint，故障、重连／撤权、全表收敛为 **NOT_RUN**。不能把已观测 9961 Paint 的局部原生证明抵扣缺样，也不能沿用前轮浏览器 PASS。当前普通／组合浏览器分别有 **36／91 次 prepare_expired_in_queue**；组合原链平均准入约 102–196ms，而多类原事务执行约 41–114ms，仍有尾部长等待超过 5s。准入及持锁放大已确认存在，**完整浏览器剩余根因和稳定修复尚未闭合**。本地 FAIL 不属于 Actions 预算或外部 BLOCKED。

### 当前门禁、资源与外部边界

本轮 `required-checks-results.json` 的 **13 项全部实际退出 0**：完整 `pnpm gate:full`、API-index、**91 个本地 Node／47 个真实 PG 向量**、HA 5 项、迁移 3 项、L1–L5 十个真实进程 SIGKILL 窗口、资源生命周期 3 项、产品 UI 8 项、1000 行窗口／刷新 6 项、虚拟认证／配对／证书 3 项、architecture-package 14 项、delivery 及 workspace 消费 9 项。公共全门禁本次一次通过：Node **2549 PASS／59 SKIP**、tooling 311、smoke 1、native 9、Chromium **171 PASS／4 SKIP**，原链 E2E 实际 PASS。63 个跳过仍为未运行。所有 PASS 均为作者本地自检，不覆盖两组浏览器 SLO FAIL。

Actions 预算继续单列：此前已读作业注释显示预算阻断，本轮未推送／触发或重跑 Actions，未修改预算，未使用真实付费资源。真实三 OS／跨设备／两个 provider／公网／云 IAM／旧 IO writer 排除／独立安全 authority／正式签名与公证／区域恢复／72 小时及月度窗口继续按原 NOT_RUN／BLOCKED 条件记录。旧真实条件未满足不能抵扣，本次局部修复和公共门禁也不代表完整交付。

当前本地合同／分发／消费证据为 `artifacts/architecture-package-iMkqyS`、`artifacts/architecture-delivery-EkyOv2`、`artifacts/workspace-packages-xBiY26`；没有正式发布。`current-validation.json` 确认正式四拓扑冻结的八个代码／测试／lock SHA 在门禁后没有变化；本机 HEAD 与缓存 origin/main 一致；本次只读远端查询未取得可核 SHA，未据此声称实时远端未变化，也未 fetch／pull 或改动工作区。完整源码、制品与文档指纹见 E2 的 `source-final.json`、`artifact-final.json`、`documentation-final.json`。

`resource-final.json` 核对本轮 **46** 份及此前 191 份，共 **237** 份确切自有 PG 记录全部 cleaned，65 份同步网络／8 份 HA 记录均核实际无自有容器、卷、网络或负载／Chromium 进程残留；其余 11 个容器未改动。只对本轮 16 份确切且已关闭 journal 无损 gzip，逐份核 SQLite quick_check、receipts／ACK／inbox 计数、inode/mtime 与完整解压 SHA 后移除未压缩副本；4,451,278,848 字节变为 639,402,657 字节，逻辑减少 **3,811,876,191** 字节。结果／失败／trace／SQL／候选源快照均保留，E2 约 1.0GiB；旧历史副本未重建或删除，不宣称 APFS 物理释放量。


## 2026-10-16 浏览器等待分解与完整负载复验

本节为上一轮历史记录；当前以后文“2026-10-16 PG CPU 与 fsync 主导关系复验”为准。旧同步组 PASS 和完整浏览器覆盖不代表本轮结果。

**当前仍未完整验收。** 四种拓扑均完成五个窗口、11000 tasks／220000 ACK，两组浏览器各完成 11000 原生 Paint，组合组此前缺失的故障、重连、撤权和同步全表收敛覆盖已补齐；最新仅同步备库组的本地 SLO 通过，普通主库故障窗口及两组浏览器仍 FAIL。旧 PASS、局部对照通过和完整公共门禁均不覆盖这些最新失败。

起点和结束 HEAD 均为本地 main `7fd9c37e021af733ff7cc9a378a21e1a317419aa`。开工 16 项已有 tracked/untracked 工作受到保护；本轮三个性能试验均在完整负载反证后撤回，PG 业务适配器、schema 和 Host server 恢复到开工的确切字节，前轮 parse-once／固定图只读修复保留。当前保留显式诊断、同 PG 时钟测试参照和验收收尾时序修正，未提交、推送、部署、修改日用实例或使用真实付费资源。普通施工由当前会话执行，没有监督派工或独立 GREEN。

本轮私有证据根为 `/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261015/browser-components-20261015T152414Z`（E3）。`starting-source.json/patch` 和 `starting-files/` 仅保护本轮开工文件；`final-candidate-v2.json` 冻结最终源码，`evidence-summary.json` 汇总逐窗口判定、等待分项、反证与资源终态。没有重建清理过的历史副本。所有原始 FAIL、首次类型／夹具错误和一次误调帮助页的 NOT_STARTED 均保留，不能依据运行器帮助页的 exit 0 形成测试通过。

### 四轮三组对照，把等待分开

`component-controls/` 与 `component-calibration-proof.json` 在同一真实同步 PG、应用角色、RLS、原时钟和耐久 COMMIT 下，四轮重复三个独立控制，共 12 例：

| 控制 | 实际等待位置 | 四轮目标分项 ms | 无关分项最大 ms |
| --- | --- | --- | --- |
| 扣留已完成固定图只读响应，随后同副本同租户写入 | 本地租户队列；PG 无持锁后端 | 510.45–523.42 | 0.006 |
| 扣留依赖读响应，另一副本同租户写入 | PG shared authority 仍持有，写者 advisory 等待 | 523.78–525.65 | 0.005 |
| 两个受锁租户占满原业务额度，第三租户写入 | 全局准入；尚未借 pool | 517.93–522.75 | 0.282 |

各例独立租户／副本仍进展，pool waiting 均为零。约 500ms 的表面停顿可以来自三个不同位置，不能全部归为同步提交或连接池不足。`scripts/multi-device-load-components.ts` 仅在 `--wait-profile` 下记录真实槽位请求／进入、原 SQL 调用、server-end 标记及 open-transaction ready-for-query 后的客户端间隙；`multi-device-load-waits.ts` 加入脱敏 blocking PIDs。直方图分位是上界，采样边数不等于精确持续时间；不输出原 SQL 内容或凭据。

两组原完整浏览器诊断 `diagnostic-browser-full`／`diagnostic-sync-browser-full` 均完成 11000 tasks／220000 ACK／11000 Paint，状态只为 **DIAGNOSTIC_COMPLETE**，阈值均未通过。原 Surface `read:profiles+approvals+sources+stream+events` 的租户准入／全局准入／原事务均值分别为 **58.44／74.86／51.30ms** 和 **34.42／40.91／41.27ms**；准入发生在借连接之前，pool waiting 全程为零。

在 PG advisory 阻塞采样边中，根持有者为 `idle in transaction / ClientRead` 的占用分别为 **7254／4772**；其中原 write 已执行后的客户端间隙占 **4914／3074**。客户端 ready-for-query 后到下一原 write 的实际代码间隙均值仅 **0.65／0.55ms**，到最终 COMMIT 仅 **0.07／0.06ms**；server-end 到客户端接收的多类均值约 **13–17／10–12ms**，包含传输、解码和事件循环，不能称为纯应用计算。最快 5% PG 采样的时钟中点偏移范围为 **−3.0..+1.5／−2.5..+1.0ms**，不宣称跨 macOS／VM 全程完全同钟或精确拆出单一网络时延。

新增 `baseline-resource-sync-browser-full` 和 `baseline-sql-sync-browser-full` 仍用原完整组合负载，仅作为诊断。前者 PG CPU 平均 **6.59 核**、p95 **12.37 核**、峰值 **16.92 核**，不是先前只看 Gateway CPU 所能排除的压力；同段宿主有大量压缩／解压计数，但这些系统级计数不能单独归因给产品。SQL 累计耗时靠前仍是原 authority 锁等待，计算查询、fsync 和客户端响应也有占用；它们相互放大的主导顺序及唯一剩余根因**尚未闭合**，不能用“环境原因”代替本地失败。

### 三项最小试验均被完整负载否决

| 试验 | 可复现局部控制 | 正式完整负载结论 | 处置 |
| --- | --- | --- | --- |
| 原 singleton final-write／约束／COMMIT／unlock 合为一次调用 | 四对同库控制使下一读者在写响应扣留期间进展；拒绝 floor、丢响应原 ID 与实际同步收敛均保留 | `combined-*-full` 四组均 FAIL，浏览器有缺样 | `combined-write-disposition.json`：撤回 |
| 定向 Host wake 从全 fleet pump 的慢租户等待中分离，最多 8 条租户通道，同 socket 合并 poll | 四对真实 PG 控制，原实现阻塞无关定向窗口；候选在慢 PG 扫描仍受锁时约 6–8ms 完成目标 | `pump-*-full` 两浏览器虽完整，但延迟大幅退化；同步组也有预热失败 | `pump-disposition.json`：撤回 |
| 依赖图纯读也在 server-end COMMIT／解锁，异常图重新授权后走原解释器 | 四对真实 PG 控制保存旧快照并释放跨副本写者；50 个 PG 回归通过 | `dependent-*-full` 四组均 FAIL，组合组只到 4000 tasks／78443 ACK／3893 Paint | `dependent-disposition.json`：撤回 |

三项试验各自源快照、控制和全量反例留存，新增的试验专用产品代码／测试也已撤回；不能直接恢复它们或只引微观 PASS。当前没有声称本轮获得已验收的产品性能修复。

### 保留的验收修正

真实 PG 回归原先用 macOS `Date.now()` 校验 PG floor。一次水位断言失败后保留原记录；30 次同 PG 对照均满足 PG 请求前下界，同段旧宿主下界也恰好通过，**不能据此声称精确复现了首次失败的唯一原因**。四个拒绝水位测试改用同一实际 PG 时钟的请求前下界，并去掉原 −1ms 容差；不重置 floor、不放宽阈值，原时钟回拨拒绝继续保留。

`baseline-final-sync-full/results.json` 的两条 heartbeat `FENCE_STALE` 在各自实际撤权 COMMIT 后 **1919／1883ms** 才到达最终收尾；原分类循环早于 `surfaceReads`／浏览器／Gateway drain，晚到条目漏标。现将原来的“确切 tenant/node、提交后时间、heartbeat、FENCE_STALE 或 AUTH_REVOKED”判定移动到所有异步观测结束、同步构造 verdict 之前。新增三项回归覆盖晚到、提交前／缺时间／错误身份／非 heartbeat／未知错误及保留已证实 expected；没有扩大预期拒绝条件，也没有改写旧 FAIL 或忽略未知错误。

### 最终四拓扑，原五窗口门槛不变

`final-*-full` 是最终源码的正式复验，关闭所有 wait/sql/resource profile 与 HTTP-only 诊断。100 tenants、10000 实际 TLS/WSS、百万历史任务、100 TPS／20 durable events、四 Gateway×32 pool，PG17.11／512MB／4GB／0.9、fsync／synchronous_commit／full_page_writes／autovacuum ON；10 秒实际流量预热、3×30 秒稳态及 10 秒故障峰值全部保留。以下是**五窗口中的最差值**，不同列可能来自不同窗口；L1 为 p95／p99，其他为 p95，单位 ms。

| 正式证据 | 本地 SLO | tasks／ACK／Paint | L1（≤300／1000） | placement（≤1000） | HTTP receipt（≤2000） | Paint（≤2000） |
| --- | --- | --- | --- | --- | --- | --- |
| `final-primary-full` | **FAIL，故障窗口** | 11000／220000／NOT_RUN | **3103.10／3511.36** | **5697.97** | **2184.65** | NOT_RUN |
| `final-sync-full` | **PASS，本地限定** | 11000／220000／NOT_RUN | 145.63／487.20 | 480.09 | 469.26 | NOT_RUN |
| `final-browser-full` | **FAIL** | 11000／220000／11000 | **2007.62／2685.63** | **5173.67** | **2583.03** | **2546.48** |
| `final-sync-browser-full` | **FAIL** | 11000／220000／11000 | **779.21／1424.90** | **3549.74** | **4135.23** | **4108.58** |

两浏览器逐窗口如下；每一列仍须分别过门，没有用总体、平均或后来 PASS 覆盖失败。

| 组／窗口 | L1 p95／p99 | placement p95 | HTTP receipt p95 | Paint p95 |
| --- | --- | --- | --- | --- |
| 浏览器／预热 | 204.26／272.43 | 742.18 | 902.62 | 1474.77 |
| 浏览器／稳态 1 | 207.06／379.28 | 756.02 | 831.00 | 1391.54 |
| 浏览器／稳态 2 | 75.21／118.70 | 304.22 | 251.86 | 1057.76 |
| 浏览器／稳态 3 | **2007.62／2685.63** | **5173.67** | **2323.29** | **2546.48** |
| 浏览器／故障 | **628.77**／884.09 | **1834.61** | **2583.03** | **2534.42** |
| 同步＋浏览器／预热 | **530.73**／717.38 | **1348.26** | 1666.80 | 1945.20 |
| 同步＋浏览器／稳态 1 | **779.21／1424.90** | **2724.10** | **3410.61** | **3317.25** |
| 同步＋浏览器／稳态 2 | **614.40**／938.94 | **3363.49** | **3302.11** | **3260.60** |
| 同步＋浏览器／稳态 3 | **593.50**／805.87 | **3549.74** | **4135.23** | **4108.58** |
| 同步＋浏览器／故障 | **629.28**／802.85 | **1880.53** | **2484.38** | **2471.85** |

四组各完成 100 次重连、100 次撤权清退，均满足对应 ≤75000ms／≤2000ms 门槛。两组浏览器各 100 个实际编译产品页、1000 行初始投影全部就绪，所有 11000 样本均有原生 Chrome Paint，缺样为零；浏览器覆盖 PASS 不等于延迟 PASS。两个同步组原表、tenant_guard 和 clock_floor 的完整行数／SHA 收敛通过。主库／同步／浏览器／组合的实际独立故障时长分别为 **525.86／530.96／537.14／542.16ms**；普通主库故障后的数秒积压不能改称故障定时器多暂停数秒。当前普通主库旧 PASS 也不能沿用。

### 门禁、资源与外部边界

`required-final-results.json` 绑定最终候选的 13 项本地检查：完整 `pnpm gate:full`、API-index、**94 Node／47 真实 PG 向量**、HA 5、迁移 3、真实 SIGKILL 崩溃窗口 10、资源生命周期 3、产品 UI 8、配对／虚拟认证／证书 3、UI 窗口／刷新 6、architecture-package 14、delivery 与 workspace 消费 9。首次完整 gate 因新增“缺时间”测试夹具违反 exactOptionalPropertyTypes 而失败，已保留；只将显式 undefined 改为省略字段后，完整 gate 复验退出 0：Node **2552 PASS／59 SKIP**、tooling 311、smoke 1、native 9、Chromium **171 PASS／4 SKIP**、原链 E2E PASS。63 个跳过仍未运行，所有通过均是作者本机自检。测试夹具的独立修正不影响其余 12 个已通过门禁；最终正式四拓扑运行后非文档源码 SHA 仍与 `final-candidate-v2.json` 相同。

本轮最新本地分发／消费候选的实际目录、源码指纹及制品 SHA 固定在 E3 `artifact-final.json`。文档收尾后重新构建并验证 delivery，保留门禁时的旧分发候选和结果，避免把旧 manifest 绑定到更新后的源码／文档；没有正式发布。完整门禁通过不抵扣三组最新 SLO FAIL，当前不能称完整本地交付。

`resource-final.json` 按实际确切 ID／名称核对本轮 **59** 份及旧轮 237 份，共 **296** 份自有 PG 记录全部 cleaned；84 份同步网络／9 份 HA 记录核实际无自有容器、卷、网络或负载／Chromium 进程残留。其余 11 个容器未改动，未全局 prune。本轮 24 份确切已关闭 journal 在核 lsof、SQLite quick_check、receipts／ACK／inbox 计数、inode/mtime 及完整解压 SHA 后无损压缩：**6,364,237,824 → 914,126,561 字节**，逻辑减少 **5,450,111,263 字节**；E3 约 1.4GiB，全部失败结果、SQL／wait／trace、候选源和恢复计数保留。不声称 APFS 物理回收量，也未删除旧轮证据或重建历史副本。

**Actions 预算独立记录。** 预算阻断依据此前已读取的作业注释，本轮未触发／重跑 Actions、修改预算或使用真实付费资源；本地复现的 SLO FAIL 不归入该阻断。真实三 OS 服务／跨设备／两个 Provider／公网／云 IAM／旧 IO writer 排除／独立安全 authority／正式签名与公证／区域恢复／72 小时／月度窗口仍按原 NOT_RUN／BLOCKED 保留。本轮未重新核得实时远端 main SHA；本地和缓存引用不冒充实时远端事实。


## 2026-10-16 PG CPU 与 fsync 主导关系复验

本节为 E4 历史轮次；当前状态见文末 E5 终局缺样与定向投递复验，不以本节结果覆盖新证据。

**当前四拓扑全部 FAIL，尚无本轮可保留的产品性能修复。** 从整合 main 7fd9c37e021af733ff7cc9a378a21e1a317419aa 和已有 17 项 dirty 工作继续。两项产品候选未建立完整负载收益，已撤回；schema、PG 适配器和 PG 回归脚本按开工 SHA 精确恢复，前轮产品及验收修正保留。本轮只新增显式 --wait-profile 下的有界慢调用 PID／dispatch／server-end／receive 观测，正式负载关闭开关，不保留业务内容或真实凭据。

私有证据根为 /Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261016/dominance-20261016T005447Z（E4）。starting-source.json/patch、starting-files/ 保护原 17 项；restored-candidate.json 冻结当前正式输入，只有诊断模块与开工代码不同。dominance-proof.json 可由同目录 analyze-dominance.py 从原始 PID／cgroup、PG wait、原窗口和 Gateway 分项重新推导；输出不覆盖原证据。

### CPU、fsync、锁与准入的证据强度

observe-full.ts 只按确切自有容器全 ID／标签读取 /proc/<pid>/stat、实际 CLK_TCK=100、cgroup CPU／pressure 及 PG backend／WAL 状态，PID 与 start ticks 绑定身份。CPU 采样每 100ms，PG 状态每 200ms，采样器无错误或自身截断。observed-primary-full／observed-browser-full 完成 11000 tasks／220000 ACK，诊断阈值失败；observed-sync-browser-full 在 4000 tasks／78824 ACK 处浏览器缺样，后续窗口 NOT_RUN。全部 profile 不能提供正式验收。

- 主库诊断五窗口 CPU 均值约 **8.80／8.25／6.24／6.65／5.97 核**，对应 L1 p95 **254.38／713.93／72.29／95.65／195.82ms**；浏览器约 **8.05／7.88／8.12／8.38／8.36 核**，对应 **353.82／644.97／911.38／1536.53／774.32ms**。相近 CPU 总量对应不同延迟，不能直接判定单一 CPU 饱和阈值。
- 整个观测期可关联的进程 CPU 中，约 **90%／83%／90%** 属于四个 anyvia_app / load-gateway-* 后端；autovacuum、checkpointer、walwriter 占比小，JIT 统计为零。种子、连接准备和未关联区间均保留，不能把全部 CPU 都归入测量流量，或按易变 query phase 精确分摊 CPU。
- 同窗口 WAL fsync 均值：主库 **0.64–1.64ms**，浏览器 **1.64–2.99ms**，组合已运行窗口 **1.42–1.92ms**。这是实际计数／耗时之比，不是 p95 或完整 COMMIT 时间；同步、WALWrite 排队和客户端持锁仍可能在关键路径。
- 递归追踪 advisory blocking PIDs，排除等待中的软阻塞中间者后，主库／浏览器／组合有 **2022／7938／3985** 个采样根关联，其中 idle in transaction / ClientRead 为 **1451／5566／2237**，原 write 后 ClientRead 为 **946／3777／1462**。组合 SyncRep／WALWrite 根关联为 **301／272**。这是采样占用，不是逐事务精确等待时间，也不能与嵌套 SQL 累计耗时相加当 CPU。
- 浏览器 Surface 读的租户准入／全局准入／原事务均值约 **83.43／94.38／86.11ms**，组合为 **92.27／102.52／64.61ms**；pool waiting 全程为零，不能排除借连接前积压。原 write 的 server-end 到客户端均值 **20.07／14.98ms**，ready-for-query 后到下一 COMMIT 的实际代码间隙仅 **0.09／0.06ms**；传输、解码、事件循环不能拆称纯网络或纯应用计算。

窗口边界由原 repeat 文件时间和实测 duration 推定；WAL 统计刷新有延迟，PG 与 macOS 也未证明全程严格同钟，不能声称 100ms 内唯一因果先后。浏览器每副本慢调用明细达到 30000 上限，明确 slow_call_overflow=true；完整直方图、PG 和队列采样仍在，明细不能代表全程无截断。结论是**客户端持锁、跨副本排队与准入形成明显放大链；CPU／fsync 参与压力，但唯一主导关系和安全端到端修复尚未闭合**。本地 FAIL 不改称外部环境阻断。

### 两项最小试验及撤回

1. **准入 20 → 8／Gateway，pool 仍各 32。** admission-control-fixed/ 在同一真实同步 PG、四 worker、100 tenants／10000 node-stream 行／百万历史行、实际 500ms 暂停下做四对交替顺序。每例全部 8000 原 durable audit units、800 授权 Surface reads、3200 原 delivery windows 均计数及同步收敛；此微观控制不是完整 TLS／浏览器验收，普通对照收益不稳定。完整组合 cap8-observed-sync-browser-full 首个稳态前 35 秒 CPU **9.75 → 6.98 核**、对应整窗口 fsync 均值 **1.42 → 0.93ms**，仍在 **4000 tasks／78927 ACK／3937 Paint** 失败。cap8-full-disposition.json 记录未采用及原准入精确恢复。首次私有 worker CJS 顶层 await 错误在发压前发生，原日志保留；核无残留后仅一次修正，不算负载 PASS。
2. **身份 CHECK 的 TEXT → JSONB 一次解析。** identity-check-control/ 和反转顺序的 identity-check-counterbalanced/ 各四对：同库、应用角色／RLS、同 500 行原链 effects／attempts／receipts／audit、原外键／触发器及逐轮回滚，null／缺失／标量／数值与原三值 CHECK 一致。前三类非触发器执行段中位耗时下降约 **11%–31%**，只证明局部开销。候选类型、lint、49 个真实 PG 向量通过，但 final-*-full 四组正式负载均 FAIL：主库 11000／220000；同步 11000／216619 且有 expired；浏览器 10000／199325／9958 Paint；组合 7000／139261／6957 Paint。identity-full-disposition.json 与 rejected-identity-candidate/ 保留试验／反例，schema 和额外两项试验向量已撤回。不能认定 helper 单独造成全部退化，也不能以微观 PASS 接受产品修复。

当前 schema SHA 为 5c6b74c61cab21f016ec21c78ca5bb266239485a13a10b952f541eeaf71e8b72，PG 适配器为 ca4eccd69826650fd4a7ab7c42125a4b27ee3fda3ca0052abebee34ed6083ee6，均与开工字节相同。没有恢复前轮已否决的写入合并、依赖读提前解锁或 Hub pump。

### 恢复后的当前正式四拓扑

restored-*-full 为当前正式复验，关闭 wait/sql/resource/profile 和 HTTP-only 诊断。100 tenants、10000 实际 TLS/WSS、百万历史行、100 TPS／20 durable events/task、四 Gateway 各 32 pool／总 128、PG17.11／512MB／4GB／0.9，fsync／synchronous_commit／full_page_writes／autovacuum ON。实际 10 秒预热、3×30 秒稳态、10 秒故障、原五窗口阈值和 FULL Host journal 计时起点保持。缺覆盖直接失败，不延长 TTL／drain／超时，不删 expired／unknown。以下为已运行窗口最差值，L1 为 p95／p99，其余 p95，单位 ms。

| 当前正式证据 | SLO | tasks／ACK／Paint | 窗口数 | L1（≤300／1000） | placement（≤1000） | HTTP receipt（≤2000） | Paint（≤2000） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| restored-primary-full | **FAIL** | 11000／220000／NOT_RUN | 5／5 | 1312.64／1932.69 | 5434.97 | 4463.56 | NOT_RUN |
| restored-sync-full | **FAIL** | 11000／220000／NOT_RUN | 5／5 | 698.06／1143.06 | 4016.75 | 3336.39 | NOT_RUN |
| restored-browser-full | **FAIL** | 11000／219991／10999 | 5／5 | 1726.15／2188.75 | 26054.06 | 7379.82 | 7231.14 |
| restored-sync-browser-full | **FAIL** | 4000／79121／3939 | 2／5 | 2994.50／4094.87 | 22701.50 | 8798.58 | 8514.98 |

主库本次故障窗口 L1 **107.39／488.46ms**、placement **410.73ms**、receipt **237.22ms** 通过，但预热／三次稳态失败，不能覆盖整组 FAIL 或抹去旧故障失败。同步组全部任务／ACK 及原全表／guard／floor SHA 收敛完成，五窗口仍 FAIL；主库／同步各 100 次重连和撤权完整，最大重连 **148.13／437.47ms**、最大撤权 **920.00／1113.16ms**。本轮同步组旧 PASS 已失效。

浏览器故障窗口仅 **19991／20000 ACK、999／1000 Paint**，累计 **10999／11000 Paint**，一条 Expired synthetic effect，撤权阶段 NOT_RUN。组合仅预热和稳态 1，累计 **3939／4000 Paint**，稳态 2／3、故障、重连、撤权、同步全表收敛 NOT_RUN。两浏览器各 100 个实际产品页和 1000 行初始投影就绪；native proof 的 PASS 只指已观察样本都有原生 Paint（缺 native mark=0），**不代表完整任务／Paint 覆盖 PASS**。上一轮各 11000 Paint 不能补齐本轮缺样。

主库／同步／浏览器实际故障分别 **522.19／541.02／582.84ms**，组合未到故障，NOT_RUN；目标 500ms 不代替实测。各组原窗口、counts、错误、native proof 与 child verdict 全部保留，runner exit 0 或局部 proof PASS 不覆盖组 FAIL。

### 当前门禁、资源和外部边界

本轮当前源码的 13 项 required 已通过，最终绑定见 E4 required-final-results.json：完整 gate、API-index、94 Node／47 真实 PG、HA 5、迁移 3、真实 SIGKILL 崩溃窗口 10、资源生命周期 3、产品 UI 8、配对／虚拟认证／证书 3、UI 窗口 6、architecture-package 14、delivery、workspace 消费 9。完整 gate 为 Node 2552 PASS／59 SKIP、tooling 311、smoke 1、native 9、Chromium 171 PASS／4 SKIP、本地 E2E PASS；63 个跳过仍未运行，全部仅作者本机自检。CHECK 候选的 49 PG PASS 不属于当前源码。workspace 首次 npm install 在隔离 HOME 超时，保留原 FAIL；只从前轮保留的测试缓存恢复六个必要依赖的 12 个 metadata／tar 条目（1,801,410 字节），前后完整性核验，原命令／原 120 秒超时复验通过，不改测试、锁文件或日用缓存。网络慢请求与缓存缺失已有证据，首次超时的唯一网络原因未确认。

当前源码／文档与本地未签名、未发布制品绑定见 source-final.json、artifact-final.json、documentation-final.json；资源终态见 resource-final.json。仅压缩本轮确切关闭 journal，核 lsof、SQLite quick_check、receipts／ACK／inbox、inode／mtime 及完整解压 SHA 后才移除对应未压缩副本，见 journal-compression.json。失败、控制输入、恢复记录和必要源快照保留，不重建历史目录，不全局 prune。

资源终态：本轮 **31** 份和旧轮 296 份，共 **327** 份自有 PG 记录全部 cleaned；92 份同步网络和 10 份 HA 记录按确切 ID／名称核对，自有容器、卷、网络及负载／Chromium 进程残留为零。其余 11 个容器未修改。12 份关闭 journal 已无损压缩 **2,700,951,552 → 386,958,825 字节**，逻辑减少 **2,313,992,727 字节**；不声称 APFS 物理回收量。

**Actions 预算单列。** 本轮沿用先前作业预算阻断证据，未触发 Actions、修改额度或使用真实付费资源；本地 SLO FAIL 不归为预算阻断。真实三 OS／跨设备／两个 Provider／公网／云 IAM／独立旧 writer 排除／正式签名与公证／区域恢复／72 小时及月度窗口仍 NOT_RUN／BLOCKED。实时远端 main SHA 本轮未重核，本地／缓存引用不冒充远端事实。未提交、推送、部署或修改日用实例。

## 2026-10-16 终局缺样与定向投递复验

本节为 E5 历史轮次；当前事实以文末 E6 单浏览器覆盖与通知往返复验为准，旧失败和缺样证据保持。

**本轮已修复一项导致组合组终局缺样的串行投递放大点，整体 SLO 尚未闭合。** 从 main 7fd9c37e021af733ff7cc9a378a21e1a317419aa 和原 17 项 dirty 工作继续，未拉取或变更提交。E5 证据根为 /Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261016/terminal-gaps-20261016T031753Z。starting-source.json／patch／starting-files 保存原输入，final-four-source.json 冻结正式四拓扑源码；先前失败、私有工具错误和候选证据均保留。

### 先解释 4000 任务处的终局缺样

terminal-ledger-proof.json 对 E4 组合组原 journal 压缩件逐 ID 核对：3970 个任务取得 create 终局、3939 个取得 append 终局，Paint 的 3939 个 ID 与后者完全相同。其余 30 个无 create 终局、31 个只有 create；879 个缺失 event 正好为 30×20＋31×9，不能把它们归为纯浏览器漏报。旧 fixture 未保存前 30 个任务 ID，明确保留该缺口，不推造 ID。只在内存解压原件，先核完整 SHA，再在 RAM 规范化 SQLite WAL 页头后 quick_check／计数，不在磁盘重建已清理的历史数据库。

新增显式 --wait-profile 诊断，仅记录原授权 apply／COMMIT 返回、原 delivery 请求／PG clock／apply／返回和 Host 首次收到／终检／FULL journal 完成时间、原 task/effect ID。正式运行关闭该开关。结束后从已停止流量的自有 PG 做只读终态快照；诊断条目均有硬上限，不记录正文、签名票据或真实凭据，不生成额外 SQL 来替代原业务。analyze-terminal-chain.py 可从原文件复算 terminal-chain-proof.json，analyze-dominance.py 可复算 dominance-proof.json；指定新的绝对输出，禁止覆盖旧证据。

原链完整规模诊断 chain-baseline-sync-browser-full 在 7000 tasks／138350 ACK 停止，6857 completed／143 dispatching，143 个 effect 没有任何原 Host durable event。按第一次实际投递和第一次 Host 观察关联：131 个在首次 PG clock 已过期，11 个到 poll 返回时已过期，1 个在返回至 Host 终检间过期。这批缺失 effect 的授权返回→首次 poll 中位等待 **15666ms**，而 poll 返回→首次 Host 观察中位 **22ms**。全部 13967 个 effect 的这两段 p95 分别 **4652ms／282ms**。负差值原样保留：投递请求可早于授权返回，但等原 PG 锁／提交后才读取；这些段不是互不重叠的精确 CPU 分解。chain-baseline-failures.json 首次分析错误使用最后一个重复信封，已标无效，正确结果为 chain-baseline-missing-effects.json 和 terminal-chain-proof.json。

### 可重复控制、最小修复和剩余压力

ExecutionServer 定向唤醒分支原先在同一租户逐节点 await delivery.poll 及其返回；一个慢响应会挡住其后所有已就绪节点。wake-node-control-fixed 以真实同步 PG／RLS／原 HostDeliveryReader、四个原节点做四对交替顺序控制：第一个原 PG 读已完成并释放锁后，只将它的响应延后 500ms。原版其余三节点均不能推进，候选三节点均能推进；采样 advisory lock=0、pool waiting=0，八次控制的 32 个原读取完整结束。该控制隔离了客户端等待和调度串行，不能冒充 10000 WSS／浏览器完整验收。初次控制的八次观察完成后，私有工具重复关池导致 cleanup 失败；精确恢复原两 PG／网络后修正私有清理，再次完整控制 exit 0，原失败保留。

修复只将**既有单一 pump 内定向分支**改为每批最多四个节点并行，取各自原窗口／游标、原 poll、原 sent-window 和原错误关闭语义；不新建 pump lanes，不更改租户 FIFO、20 个准入槽、8 个后台单元、4 个只读单元、pool128、共享／独占权威、业务 SQL、COMMIT、票据 10 秒或超时／drain。E3 曾撤回的独立 pump lanes 与本修复不同，不恢复原否决代码。新增 wake-window 回归覆盖慢节点、四个并发上限、后续批次和单节点拒绝隔离，原 Hub window／cross-Hub 同跑通过。

同规模 wake-chain-sync-browser-full 诊断完成 11000 tasks／220000 ACK／22000 terminal effect／11000 completed；授权返回→首次 poll 的 p95 **2565ms**、最大 **6495ms**，Host 返回段 p95 **232ms**。基线仅完成部分负载，两次不能作为严格配对的整组延迟收益百分比；四对控制证明串行因果，后续无诊断正式组证明该候选本次完整终局覆盖，不能保证剩余拓扑稳定。

CPU／fsync 未因补齐终局而消失。基线已运行三窗口 PG CPU **9.83／8.49／8.78 核**，WAL sync 均值 **2.43／2.05／3.03ms**；候选五窗口 **9.69／8.76／9.24／9.88／9.53 核**，WAL sync 均值 **2.60／1.93／2.97／4.24／3.90ms**。WAL 数为计数比值，非 p95 或整个 COMMIT。基线／候选根 blocker 采样关联 **8866／13714**，其中 idle in transaction / ClientRead **4709／7643**，原 write 后占 **3214／5182**，SyncRep **615／880**，WALWrite **621／1065**。这是占用采样，不能按不同完成量累计相减当修复收益。候选等待单元均值 **97.10**、最大 **298**，pool waiting 仍为零；Surface 租户／全局准入均值 **129.41／175.10ms**，原事务 **114.85ms**；原 write server-end→client **33.14ms**，ready-for-query 后到 COMMIT 的应用间隙仅 **0.12ms**。客户端持锁／跨副本与准入是仍在的放大链，CPU／fsync 参与，但唯一剩余主导关系尚未证实。慢调用明细达到上限，完整聚合、PG/PID 与队列采样无自身截断；不可据明细称全程无截断。

### 原生 Paint 证据与正式四拓扑

诊断候选终局全齐，但尾段 654 个样本缺原生 trace mark，仍判 FAIL。原采集器只检查 JS Paint 数量上限，未读 Chrome tracingComplete.dataLossOccurred。现使用固定 512MiB 临时 trace buffer，记录峰值与协议丢失标志，缓存满、协议丢失、任一样本缺 mark／区间内无原生 Paint 均失败；仍保留原 DOM→第二 rAF 端点，未强制额外绘制或改验收。真实 Chrome 协议 smoke 为 20 对 mark／40 Paint，非产品验收。正式组合全 11000 样本原生 proof PASS，峰值约 41.05%，无协议丢失；单浏览器失败退出期间晚到回调仍有 69 个缺 mark（68 start／1 end），峰值约 39.37%、无协议丢失，**不能断言所有缺 mark 都由总缓存耗尽导致**。browser-runtime 写于停止初始，Paint proof 还包含随后回调，两者采集边界不同，不用较早 runtime 数替代最终 proof。

final-*-full 全部关闭 wait/sql/resource/profile 及 HTTP-only 诊断，原 100 tenants／10000 实际 TLS/WSS／百万历史行／100TPS／20 durable events、四副本总 pool128、PG17.11、持久化／autovacuum ON、10秒预热＋3×30秒稳态＋10秒故障、原 FULL journal 计时与五窗口门槛保持。下表为已运行窗口最差值，L1 为 p95／p99，其余 p95，单位 ms。

| 最新正式证据 | 本地 SLO | tasks／ACK／最终 Paint | 窗口 | L1（≤300／1000） | placement（≤1000） | HTTP receipt（≤2000） | Paint（≤2000） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| final-primary-full | PASS-local | 11000／220000／NOT_RUN | 5／5 | 229.22／495.15 | 968.65 | 1088.26 | NOT_RUN |
| final-sync-full | FAIL | 11000／220000／NOT_RUN | 5／5 | 1152.87／1530.96 | 6837.11 | 4387.64 | NOT_RUN |
| final-browser-full | FAIL | 9998／196836／9799 | 4／5 | 4003.32／4834.94 | 87171.76 | 12452.97 | 11414.46 |
| final-sync-browser-full | FAIL | 11000／220000／11000 | 5／5 | 2700.73／3430.61 | 46126.47 | 10714.88 | 10296.16 |

主库全部完成、五窗口均过门槛，原结果 status=PARTIAL／exit0 只代表适用本地负载，不是产品全面 PASS；故障 L1 **163.98／495.15ms**、placement **542.06ms**、receipt **400.13ms**。同步组五窗口 FAIL，但完整原全表／guard／floor SHA 收敛通过。主库／同步／组合均完成各 100 次重连和撤权；撤权 p95 **981.85／825.72／583.11ms**，组合最大 **1213.91ms**。实际 PG 暂停分别 **534.83／536.78／539.01ms**。组合所有五窗口覆盖与原生 proof 通过，延迟全部 FAIL；旧 E4 的 4000 缺样已在本候选补齐，不冒充全 SLO 通过。

单浏览器第 3 稳态 offered=3000、accepted=2998，窗口即时 ACK=56186／预期60000、Paint=2662／预期3000；最终停止前后仍有完成推进，PG 终态 9799 completed／199 未完成，最终 journal、ACK 与 proof 数分列，不互相替代。存在 AUTH_REVOKED／TARGET_CHANGED 拒绝，保留原 10 秒票据和权限防护；故障、重连、撤权 NOT_RUN。原始 failure.json 没有总 results，不能从局部数量补写虚构 PASS。旧主库／同步／浏览器／组合 PASS／FAIL 均不覆盖这组新结果。

### 本轮门禁、资源和验收边界

本轮当前源码的 13 项 required 全部通过，独立 argv／日志见 E5 required-checks-results.json：完整 gate、API-index、95 Node／47 真实 PG、HA 5、迁移 3、实际 SIGKILL 崩溃窗口 10、资源生命周期 3、产品 UI 8、配对／虚拟认证／证书 3、UI 窗口 6、architecture-package 14、delivery、workspace 消费 9。完整 gate 为 Node 2553 PASS／59 SKIP、tooling 311、smoke 1、native 9、Chromium 171 PASS／4 SKIP、本地 E2E PASS；63 个跳过仍为 NOT_RUN，均仅作者本地自检，不是 hosted Actions 或独立 GREEN。物理认证器／真实 IdP 未运行。隔离测试 HOME 从前轮保留缓存仅恢复六个必要 registry 依赖的 12 个完整性校验条目，未改版本、锁文件、测试、120 秒安装超时或日用缓存，本轮 workspace 原命令首跑通过。

本轮源码／文档／未签名未发布本地制品的最终绑定见 source-final.json、artifact-final.json、documentation-final.json，门禁与当前四组结论见 current-validation.json／evidence-summary.json。最终文档更新后另跑原 delivery 检查，并校验当前全部源码与制品 manifest。PG schema、适配器及其回归脚本与本轮开工字节相同，新增投递修复及诊断与正式负载输入逐 SHA 核对。原有 17 项未提交工作均保留，没有重置、清理或覆盖其他施工。

资源终态见 resource-final.json：本轮 21 份加旧轮 327 份，共 348 份自有 PG 记录均 cleaned；99 份同步网络和 11 份 HA 记录按确切 ID／名称核对，自有容器、卷、网络及负载／Chromium 进程残留为零，其他 11 个容器未修改。只对本轮七份确切已关闭 journal，在 lsof、SQLite quick_check、receipts／ACK／inbox 和 inode／mtime 核对后无损压缩，完整解压 SHA 一致才移除对应未压缩件。journal-compression.json 记录 1,560,965,120 → 223,479,543 字节，逻辑减少 1,337,485,577 字节；不声称 APFS 物理回收量。没有全局 prune、删除失败证据或重建历史副本。

剩余本地问题明确保留：同步备库及两浏览器 SLO FAIL；单浏览器第 3 稳态终局／准入超时与 AUTH_REVOKED／TARGET_CHANGED 的原 ID 时序、故障及后续覆盖缺失；失败停止阶段的晚到浏览器回调与原生 trace mark 缺口；准入、客户端持锁、跨副本与 PG CPU/fsync 的剩余主导关系未闭合。不能以组合终局补齐或主库本次 PASS 宣称全部修复，也不把本地失败归为外部预算阻断。

Actions 预算继续单列：沿用先前预算阻断证据，本轮未触发 Actions、修改额度或消费真实付费资源。上述本地 SLO 失败仍为本地 FAIL。真实三 OS／跨设备／两个 Provider／公网／云 IAM／独立旧 writer 排除／正式签名公证／区域恢复／72 小时和月度窗口仍 NOT_RUN／BLOCKED。没有独立 reviewer 验收；本轮普通施工当前会话直接完成，未提交、推送、部署或修改日用实例。缓存 origin/main 与本地 HEAD 不等于本轮实时核验的远端 main。

## 2026-10-16 单浏览器覆盖与通知往返复验

本节为 E6 历史范围；最新以后文“2026-10-16 租约规划与浏览器积压复验”为准，不能沿用本节的同步 PASS 或完整覆盖替代新失败。

**单浏览器终局和故障覆盖本轮已补齐，完整 SLO 仍有两组 FAIL。** 起止 main 均为 7fd9c37e021af733ff7cc9a378a21e1a317419aa，开工 21 项 dirty 与 E5 最终指纹完全一致，未重建旧候选。私有证据 E6 为 /Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261016/browser-terminal-20261016T073939Z；starting-source.json／patch／starting-files 保护原文件，final-four-source.json 冻结本轮正式输入。原定向投递每批四节点、原固定图只读及触发器修复保留。

### 从原缺样到当前可复现控制

E5 单浏览器终态 9799 completed／199 未完成，不能只解释为浏览器漏报；原 18 reserved、104 session_created、77 dispatching 和拒绝记录继续有效。新增显式 --wait-profile 下的有界原 apply 拒绝标量记录，保留原 task／attempt ID、状态、期限、PG 时钟及 code；只保存白名单字段，不保存输入、签名票据或异常正文。补充原 SQL 结果的 clock regression 观察，原结果／错误／事务不替换。终态只读快照增加原 deadline，仍在流量停止后运行。新增回归证明原错误对象只传播一次、私有正文／票据／异常正文不进入证据。

未改产品的 baseline-browser-profile 完成 11000 tasks／220000 ACK／11000 原生 Paint，但五窗口延迟均 FAIL，只为 DIAGNOSTIC_COMPLETE。252 次 authorizeAndRecordDelivery 的准备结果在授权队列中超过原 5 秒有效期；另有旧任务 revision 拒绝。没有记录到时钟倒退或非预期负载控制错误。此基线未复现 E5 的 199 个终局缺口，不能以一次完整覆盖宣布间歇问题已根除。

在当前候选重新执行原控制源码，见 current-control-proof.json／current-control-latency-proof.json：同一真实同步 PG、原 RLS／业务事务／耐久要求，四轮三类共 12 例，另四对同步提交与准入共 8 例。

| 控制 | 被隔离的等待 | 当前四轮目标分项范围 ms | 实际区分证据 |
| --- | --- | --- | --- |
| 扣留已完成固定图读响应，同副本同租户写入 | 租户准入 | 511.36–514.86 | PG 已无活跃持锁者，无关租户仍进展 |
| 扣留依赖图读响应，另一副本同租户写入 | 跨副本 shared authority／客户端返回 | 535.08–558.40 | 写者 advisory 等待，有真实 blocker PID |
| 两个被锁租户占满控制池原槽位，第三租户写入 | 全局准入 | 524.65–529.41 | 第三租户借连接前排队，pool waiting=0 |
| 独立进程暂停自有 standby 500ms | 原同步 COMMIT | 506.56–513.00 | SyncRep backend=1，准入约 0.02–0.04ms |
| 对照只阻塞准入，standby 正常 | 准入而非同步提交 | 510.81–518.31 | SyncRep=0，原事务仅约 4.8–5.4ms |

前 12 例分项上界来自对应写入分项的原最大值，不用混入无关请求的均值替代。控制池 max8／原两槽只用于分类控制，不是冻结完整负载。fsync／synchronous_commit／full_page_writes 均 ON。控制证明这些等待可独立出现，不能直接把某个控制的 500ms 当作完整负载中 CPU/fsync 的占比或唯一主因。

### 最小修复：已提交唤醒提示的一次发送

原 PG drainWake 对每批最多 32 条已提交提示，顺序 await BEGIN／SET、NOTIFY、COMMIT 三次返回；没有业务锁也会因客户端等待挡住后续通知。只把同一个提示事务按原顺序一次发送，继续 local fsync、原 1000ms statement／250ms lock timeout、同批次上限、原失败丢提示及周期收敛。所有提示仍在原业务耐久 COMMIT 和解锁之后产生，不变更业务 SQL、同步提交、权限、预算、FIFO、20 个权威槽、pool128、10 秒执行票据或 5 秒准备期限。提示只传原 ID／状态，不获得派发权威。这与已撤回的业务 final-write 合并候选不同，未恢复其代码。

wake-hint-control-fixed 在同一真实同步 PG 中四对交替顺序：每例 96 条不同原提示 ID，分别扣留每个已完成 SQL 的客户端响应 100ms。原版 3 批共 9 次调用，候选共 3 次；原最后通知约 825–828ms、排空 926–938ms，候选最后通知约 212–221ms、排空 317–324ms。八例全部 768 条通知 ID／node 对应一致、advisory lock 峰值为零、pool waiting 为零，主备收敛通过。这是提示队列因果控制，不是业务全负载验收。原 47 项真实 PG 向量包含回滚不发通知、通知失败不回滚已提交业务、拒绝与 COMMIT_UNKNOWN，候选通过。

原生 Paint 采集另做收尾修正：所有产品页冻结且 tracingComplete 后，同一个 finalSamples 快照用于 runtime、native proof 和 stopped 计数，避免失败退出期间的晚到回调使三个文件采样边界不同。原 DOM→第二 rAF 端点、真实 Paint、512MiB trace 上限、丢失即失败及完整覆盖要求保持。E5 的旧 69 个缺 mark 不改写为 PASS；当前两正式浏览器各 11000 样本的 runtime、原生证据和任务覆盖一致。

### 当前等待与 CPU/fsync：证据强度

baseline-browser-profile 与恢复后候选 wake-hint-browser-profile-resumed 均为原完整规模诊断、各 11000／220000／11000，阈值仍失败。两次隔数小时且中间有用户中断，**不是严格配对的整负载因果收益**；不把两次分布差直接归给通知修复。可从原 PID／cgroup、PG blocking PIDs、WAL 计数和原窗口复算 dominance-proof.json；analyze-terminal-chain.py 指定新的绝对输出复算 terminal-chain-current-proof.json，禁止覆盖原证据。

- 原／候选五窗口 PG CPU 约 8.79／8.05／8.41／7.95／8.90 核，与 8.59／7.72／7.82／7.14／9.58 核；WAL sync 均值约 2.54／2.74／2.43／2.78／3.14ms，与 1.63／1.41／1.33／1.93／2.48ms。该值是实际累计时间／次数，非 p95、COMMIT 或 CPU 时间。
- 原／候选 blocker 根采样关联 11359／6448，其中 idle in transaction / ClientRead 为 7945／4258，原 write 后为 5383／2912；两者为主库浏览器，SyncRep 根为零，仍有 SLO FAIL。采样占用不能作为精确逐事务时间，也不能据此否认 PG CPU/fsync 压力。
- 候选等待单元均值 74.82、最大 269，Surface 租户／全局准入均值 65.55／93.46ms、原事务 57.99ms；原 write server-end→client 为 16.53ms，ready-for-query 后到原 COMMIT 的应用间隙仅 0.07ms。通知待发峰值 23、均值约 0.76；pool waiting 仍为零。已核到的客户端返回、跨副本持锁和准入放大链仍在，不能把它称为纯应用计算或纯连接池问题。
- 全部 22000 个 effect 的授权返回→首次 poll p95 为 2368／1317ms，poll 返回→首次 Host 为 149／49ms；负差值保持原样，因为 poll 可以在提交返回前请求并等待原锁。候选最大首次 poll 等待仍 8267ms，不能只引 p95 忽略长尾。慢 SQL 明细达到 30000／Gateway 上限，完整聚合、队列、chain、PG/PID 采样无自身截断，明细不是全量。

候选诊断 12 次 taskPreparation AUTH_REVOKED 均保留原状态、claim、期限等标量；原任务最终全部完成、无时钟倒退、无非预期负载控制错误，未放宽拒绝语义或把这些观察分类成负载 PASS。当前确认一个独立客户端通知串行点；**两个浏览器组剩余 CPU/fsync 与准入／持锁的唯一主导关系仍未闭合**。

### 最新正式四拓扑与覆盖

final-*-full 全关 wait/sql/resource/profile 和 HTTP-only 诊断。100 tenants、10000 实际 TLS/WSS、百万历史行、100 TPS／20 durable events、四 Gateway 各32／总pool128、PG17.11／512MB／4GB／0.9、fsync／synchronous_commit／full_page_writes／autovacuum ON、10秒预热＋3×30秒稳态＋10秒故障保持。原 FULL journal 计时起点、所有样本及阈值未改。以下为已运行五窗口最差值，L1 为 p95／p99，其余 p95，单位 ms。

| 当前正式证据 | 本地 SLO | tasks／ACK／Paint | L1（≤300／1000） | placement（≤1000） | HTTP receipt（≤2000） | Paint（≤2000） |
| --- | --- | --- | --- | --- | --- | --- |
| final-primary-full | PASS-local | 11000／220000／NOT_RUN | 140.08／486.10 | 487.83 | 309.12 | NOT_RUN |
| final-sync-full | PASS-local | 11000／220000／NOT_RUN | 170.64／500.35 | 560.89 | 522.38 | NOT_RUN |
| final-browser-full | FAIL | 11000／220000／11000 | 915.61／1146.21 | 5748.88 | 3406.96 | 3317.14 |
| final-sync-browser-full | FAIL | 11000／220000／11000 | 670.38／1061.83 | 5918.14 | 3381.69 | 3398.38 |

四组全部任务终态 completed，20 个 durable event/task 和 ACK 齐，两浏览器各 100 个实际编译产品页、1000 行完整初始投影、11000 原生 Paint，缺 native 为零，trace loss=false。两组同步原表／guard／floor 全表 SHA 收敛通过。全部四组各 100 次重连、100 次撤权清退，最大重连均不足 557ms，最大撤权均不足 1288ms，适用门槛通过；实际 PG 暂停为主库 520.88、同步 522.90、浏览器 528.86、组合 535.14ms。

单浏览器预热及稳态1全部主要时序超标，稳态3 L1／placement 超标；稳态2和故障窗口全部过门槛。此前缺失的故障覆盖已补齐，不能以该窗口 PASS 抹去本组 FAIL。组合预热／稳态2通过，稳态1／稳态3失败；故障只有 L1 p95 341.60ms 超过300，placement 974.07、receipt 1213.92、Paint 1605.88ms 通过。主库／同步五窗口均通过，脚本 status=PARTIAL／exit0 只代表适用本地负载，不是整个产品验收。旧 E5 的同步 FAIL 和单浏览器缺样与新事实各有固定输入，旧 PASS 不覆盖当前两个浏览器 FAIL。

### 失败、中断、门禁及资源

首次 typecheck 因隔离 HOME 中 Corepack 获取固定 pnpm11.20.0 超时而未执行类型检查；原失败保留，随后同版本在隔离缓存成功，原命令复验通过，没有跳过供应链校验或全局安装。一次错误 runner argv 只打印帮助，NOT_STARTED；首次私有通知控制遗漏 pg Pool 非枚举密码，发压前失败，精确自有 PG 清理后只修私有连接构造，再完整控制通过。以上不算产品／负载 PASS。

第一次 wake-hint-browser-profile 在用户中断时 child exit143，外层摘要缺失；恢复先证无相关进程，再按确切 PG ID／标签／卷核剩余自有容器。只读保存 4000 个 DB 持久任务的原状态：3743 completed、162 dispatching、63 session_created、27 reserved、5 running；客户端样本不全，不能作 SLO 判定或把中断未完成算已修复。原 journal WAL-aware 只读恢复、quick_check 及 backup 计数为 76649 receipts／76525 ACK／7755 inbox；不修改任务、不重放 effect。随后按原恢复记录清理该容器和卷，原中断证据保留，使用新资源／输出进行完整 resumed 诊断。DB／WAL 原字节 SHA 保持，SHM 只读读者元数据变化独立记录；恢复副本只针对本轮中断现场，不重建历史清理副本。

本轮 13 项本地 required 全通过，逐项见 required-checks-results.json，最终文档收尾后另跑原 delivery 并绑定 required-final-results.json。完整 gate 为 Node 2554 PASS／59 SKIP、tooling311、smoke1、native9、Chromium171 PASS／4 SKIP、本地 E2E PASS；专项96 Node／47真实PG、HA5、迁移3、实际SIGKILL崩溃10、生命周期3、产品UI8、配对／虚拟认证／证书3、UI窗口6、architecture-package14、delivery、workspace消费9。63个跳过仍为NOT_RUN，物理认证器／真实IdP未运行，均仅作者本地自检。制品／源码／文档绑定见 source-final.json、artifact-final.json、documentation-final.json、current-validation.json；未签名、未发布。

资源终态 resource-final.json：本轮23份加旧348份，共371份自有PG记录均cleaned；105份同步网络及12份HA记录按确切身份核对，无自有容器／卷／网络或负载／Chromium进程残留，其他11个容器未修改。七份已关闭数据库（含本轮中断的WAL-aware恢复件）及中断DB／WAL／SHM三个原输入，核lsof、quick_check／计数、inode／mtime、完整解压SHA后才移除对应未压缩件。journal-compression.json 记录合计1,888,842,456→271,517,346字节；逻辑减少1,617,325,110字节，不声称APFS物理回收。失败、原source、通知对照、恢复索引和所有新旧窗口均保留，没有全局prune。

Actions预算继续单列：沿用之前预算阻断证据，本轮未触发Actions或变更额度，本地浏览器FAIL仍为本地FAIL。真实三OS／跨设备／两个Provider／公网／云IAM／独立旧writer排除／正式签名公证／区域恢复／72小时与月度窗口仍NOT_RUN／BLOCKED。两个浏览器组的预热／稳态积压及组合故障L1仍需继续定位，唯一剩余主导关系未闭合；不声称完整本地交付或独立GREEN。未提交、推送、部署、修改日用实例或使用真实付费资源，实时远端main本轮未核验。

## 2026-10-16 租约规划与浏览器积压复验

本节为E7历史范围；最新以文末“2026-10-17 WAL 停顿与固定只读组持锁复验”为准，不能继承本节主库PASS覆盖新FAIL。

**当前主库 PASS-local，同步备库及两组浏览器 FAIL，尚未完整交付。** 起止 main 为 7fd9c37e021af733ff7cc9a378a21e1a317419aa，原 21 项 dirty 与 E6 source-final.json 逐项 SHA 相同。E7 私有证据根为 /Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261016/browser-backlog-20261016T134444Z；starting-source.json／patch／starting-files 保护原文件。原触发器解析、固定图只读、定向四节点投递和提交后提示一次发送保持；本轮最终产品只改 PG 租约提示适配器，其余产品代码原字节保留。

### 可复现对照与保留的最小修复

完整组合基线 baseline-sync-browser-profile 和租约候选 lease-sync-browser-profile 各完成 11000 tasks／220000 ACK／11000 Paint，均 DIAGNOSTIC_COMPLETE 且阈值失败。原租约提示 35665 calls／35665 plans、累计规划 57916.23ms；候选 35986 calls／1264 plans、规划 824.57ms。它们是相邻完整诊断观察，不是交替顺序的全负载因果收益。

current-lease-control/results.json 才是当前最终源码的四对同库、交替顺序控制：同一个真实同步 PG、应用角色、100 tenants／四 worker，独立原后端 PID＋start ticks。每例仍有 2000 个原提示事务 COMMIT，原版 2000 次规划，候选 6 次；原后端 CPU 为48–60 ticks，候选25–30 ticks。每次 RLS／tenant_guard quarantine／PG 时钟／8秒租约更新／原 revision／local fsync 保持，全部原行计数和主备收敛通过。该 CPU 数只属于所测后端，不是整个 PG、客户端或正式 SLO 的百分比。

最小产品修复只复用同连接参数化的 scheduler lease SQL 计划，不缓存租约返回、成员、权限、水位或业务数据。每次仍设置原租户／actor，读取当前 quarantine 和服务器时钟，续租并等待原 local COMMIT；提示不获得 native、预算或派发权威。原 pool128／metadata8／authority20／额外四槽、FIFO、交互独立 COMMIT、背景上限8、只读上限4及所有时间门槛保持。

发现并修正本轮新缓存的冷连接恢复边界：PREPARE 成功后若后续原语句失败，服务器计划可能存在，而客户端尚未标记成功。current-cold-control/results.json 在同一同步 PG 四对交替控制，实际插入 SELECT 1/0 于 PREPARE 之后、EXECUTE 之前；未修候选首错22012后复用同连接，后续原续租全部遇42P05；最终候选丢弃该冷连接，下一次同 worker 原提示正常提交 revision1，全部主备收敛。它是租约提示恢复修复，不证明旧完整负载的首次失败由此引起。新增真实 PG 向量覆盖实际 SQL 故障、冷连接清退、重连原续租，以及计划复用后的交替租户／quarantine／过期租约／原 revision／无正文水位写入。

current-components 的12例和 current-sync-admission 的8例重新以最终源码执行：扣留已完成固定读返回，同副本写者约513–516ms租户准入且PG无持锁者；扣留依赖读返回，跨副本写者约534–539ms原事务、存在真实 advisory blocker；两个租户占满原控制槽后，第三租户约525–530ms全局准入、pool waiting=0。独立暂停自有 standby500ms，原 COMMIT 等约510–512ms且SyncRep=1，准入约0.02–0.04ms；只阻塞准入的对照则准入510–514ms、SyncRep=0、原事务约3.5–5.9ms。控制池max8只用于分类，不抵扣四副本／总128正式负载。

### 背景批次试验：局部成立，完整负载否决

batch-control/results.json 四对真实同步 PG 控制保留相同八个原 FIFO 背景业务写入，每个已完成写 SQL 响应扣留100ms。原批次8让跨副本读者等待约827–831ms，批次2约207–211ms；读者分别读取真实已提交前缀8／2，全部八个原写入最终提交，无关租户继续进展，pool waiting=0，主备收敛通过。这确认客户端等待在一段跨副本 authority 持有中累加，不能称为应用计算时间。

batch2-sync-browser-profile 在完整诊断中观察到平均等待单元约115→74、Surface租户／全局准入约115／166→60／49ms，但故障仍FAIL；正式 final-*-full 四组全部FAIL。batch-bound-disposition.json 记录 REJECTED_AND_REVERTED，最终源码精确恢复原批次8，只保留租约计划及冷连接恢复；不会以局部PASS抵扣完整负载，也不能把四组退化唯一归因于批次参数。

### 单浏览器突发停顿：保留原失败与证据限制

恢复批次8后的中间正式 restored-browser-full 在第三稳态只接纳8427／已提供10000，ACK185343，终局 accepted cohort 为7768 completed／230 dispatching／409 session_created／15 reserved／5 running；不能把未收到成功响应的原请求重新发一遍。100个产品页记录8810 JS Paint，原生缺327；runtime与proof使用同一个8810收尾快照，traceCompleted=true、dataLoss=false、buffer峰值约23.12%，不能沿用E6的边界修复断言缺mark已根除。故障窗口、重连和撤权未运行。原200条诊断达到上限且均只保留Error，旧采集器未保存总溢出计数／请求时间，不能精确还原全部超时原因或总数。

browser-stall-observation.json 从原 database-runtime 和 Gateway／client runtime 可复算：14:52:37.683–14:53:14.323 UTC 的数据库观测间隔为36.64秒，108次新增WAL sync累计30924.669ms；随后10.862秒间隔新增94次、累计10296.858ms。同期checkpoint次数、累计write/sync/buffers均无变化，Gateway／负载客户端仍约每两秒采样一次，最大间隔约2.13秒。此段确认存在显著 WAL 同步等待，不能只用本地准入或Gateway事件循环解释；但累计WAL耗时不是逐次p95，也无法区分缺采样段中的底层物理I/O与CPU调度，不能宣称fsync是所有窗口的唯一主因。没有关闭fsync、调低同步耐久、改checkpoint配置或修改日用实例。

三个完整 profile 的 PID／cgroup、PG blocker、WAL、原分项与链可由 analyze-dominance.py／analyze-terminal-chain.py 生成 final-dominance-proof.json／final-terminal-chain-proof.json。原版／租约／批次2各22000个effect均有原Host durable evidence；原write后的ClientRead根持有、WALWrite与SyncRep、借连接前准入均有占用。慢调用明细达到原上限，完整聚合及队列、PG/PID采样无自身截断；不把明细称全量，也不把这三个非交替全负载观察差当作修复因果百分比。

### 最终当前四拓扑：旧PASS不覆盖最新FAIL

current-*-full 绑定 current-frozen-source.json，全部关闭 wait/sql/resource/profile 和 HTTP-only 诊断。原100 tenants／10000实际TLS-WSS／百万历史行／100TPS／20durable events，四Gateway各32／总pool128，PG17.11／512MB／4GB／0.9，fsync／synchronous_commit／full_page_writes／autovacuum ON；10秒实际预热＋3×30秒稳态＋10秒故障均保持。receipt仍从原Host终局FULL journal COMMIT前起算，包含fsync。下表为五窗口最差值，L1为p95／p99，其余为p95，单位ms。

| 当前正式证据 | 本地SLO | tasks／ACK／Paint | L1（≤300／1000） | placement（≤1000） | HTTP receipt（≤2000） | Paint（≤2000） |
| --- | --- | --- | --- | --- | --- | --- |
| current-primary-full | PASS-local | 11000／220000／NOT_RUN | 159.60／464.63 | 496.89 | 299.86 | NOT_RUN |
| current-sync-full | FAIL | 11000／220000／NOT_RUN | 417.62／634.93 | 1393.50 | 1939.25 | NOT_RUN |
| current-browser-full | FAIL | 11000／220000／11000 | 331.72／591.11 | 1098.11 | 1677.96 | 1881.98 |
| current-sync-browser-full | FAIL | 11000／220000／11000 | 559.65／686.46 | 2270.93 | 2839.54 | 2740.64 |

单浏览器当前预热L1／placement为331.72／1098.11ms、稳态1为308.68／1022.74ms，均FAIL；其receipt／Paint及其余三个窗口通过。同步备库稳态3 L1／placement为417.62／1393.50ms超标，其余窗口通过；旧E6与本轮restored-sync-full的PASS均不覆盖这一最新FAIL。组合预热、稳态2／3失败；稳态1通过；故障L1／placement为306.04／1022.53ms，仍超过原300／1000，不以接近阈值当PASS，receipt／Paint1053.14／1558.78ms通过。

最终四组原任务终态全部completed11000、原20事件/task与220000 ACK齐；两浏览器各100个编译产品页、1000行初始投影／页、11000原生Paint、无缺样或trace loss。当前四组各100次重连／100次撤权、最大重连不足416ms、最大撤权不足1029ms；主库／同步／浏览器／组合实际PG暂停分别519.99／539.06／543.81／540.21ms。两同步组所有原表／tenant_guard／clock_floor SHA收敛通过。当前重新取得覆盖不消除中间失败；主库脚本PARTIAL／exit0仅为适用本地SLO，不是整个产品通过。

### 门禁、失败与资源收尾

最终13项 required 全部作者本地通过：完整gate Node2554 PASS／59 SKIP、tooling311、smoke1、native9、Chromium171 PASS／4 SKIP、本地E2E；专项96 Node／49真实PG、HA5、迁移3、实际SIGKILL崩溃10、生命周期3、产品UI8、配对／虚拟认证／证书3、UI窗口6、architecture-package14、delivery及workspace9。63项跳过仍NOT_RUN，物理认证器／真实IdP未运行。文档收尾后重建delivery，source-final.json／artifact-final.json／documentation-final.json绑定当前源码、合同与制品；门禁不抵扣三个SLO FAIL，也不是独立GREEN。

前三次PG回归失败保留：新批次向量误用2030年的旧fixture floor，修为独立当前时钟租户，不改产品clock guard；原pipeline要求至少七次实际下一读保留，新增八次原计数事务并验证9..16，未降低计数要求；原撤权向量得到TARGET_CHANGED而非AUTH_REVOKED，首次具体分支未被记录，不能证明唯一原因。该向量现用同一原PG draft issued_at准备时间，保留精确AUTH_REVOKED，并新增未来issued_at+60000必须TARGET_CHANGED。原5秒新鲜度、未来时间拒绝及原门槛不变。三次失败时正式负载均NOT_STARTED；不冒充通过。

resource-final.json按确切身份核本轮53份加旧371份PG记录，共424份均cleaned；120份同步网络与14份HA记录均无自有容器／卷／网络或负载／Chromium进程残留，其他12个容器未修改。15份本轮已关闭journal先核lsof、quick_check、计数与inode／mtime，再gzip并完整解压SHA一致后才移除原未压缩文件；九份journal-compression-*.json合计4,180,660,224→600,479,057字节，逻辑减少3,580,181,167字节，不声称APFS物理回收。未恢复或重建历史已清理副本，原失败、源码、全部窗口及诊断均保留。

Actions预算继续单列沿用之前阻断证据，本轮未触发或扩额；本地SLO FAIL不归入Actions阻断。真实三OS／跨设备／两个Provider／公网／云IAM／独立旧writer排除／正式签名公证／区域恢复／72小时／月度窗口仍NOT_RUN／BLOCKED。剩余可执行本地问题是同步稳态3、单浏览器预热／稳态1及组合预热／稳态2／3／故障的积压和时序，间歇WAL停顿／缺mark亦需继续定位；CPU／客户端持锁／准入／fsync的全窗口唯一主导关系未闭合。未提交、推送、部署、修改日用实例或使用真实付费资源，实时远端main本轮未核验，整体仍未完整验收。


## 2026-10-17 WAL 停顿与固定只读组持锁复验

**最新四拓扑均FAIL，终局和故障覆盖齐全，尚未完整交付。** 起止整合main为7fd9c37e021af733ff7cc9a378a21e1a317419aa，开工21项dirty逐项匹配E7 source-final.json。E8私有证据根为 /Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261017/wal-dominance-20261016T161249Z；starting-files／starting-source.json／starting-source.patch保护原工作，candidate-frozen-source.json固定正式输入。只恢复12个完整性校验的必要npm缓存条目及原固定pnpm11.20.0运行缓存，未改锁文件、依赖版本或全局安装，未恢复历史数据库或整个旧目录。

### 两种不同的停顿现场

retained-wal-journal-differential.json直接读取E7保留的JSON：旧单浏览器14:52:37.683–14:53:14.323 UTC的36.64秒PG观测空窗，新增108次WAL sync累计30924.669ms，checkpoint计数／累计时间／buffers无变化。同一时间Host FULL journal有14个实际提交采样，p50约4.919ms、p95／max11.338ms；后续10.862秒PG窗口的WAL sync累计10296.858ms，同期Host18个样本p50约2.633ms、p95／max32.866ms。Host日志全程27048个样本，未达到100000上限，最大485.699ms，覆盖原失败尾段。因此不能把旧PG WAL停顿直接称为整机物理磁盘停顿。两条持久化路径不同，旧空窗没有原生CPU／I/O压力采样，底层I/O与CPU调度仍未区分，未用新完整覆盖改写旧FAIL。

新组合candidate-sync-browser-profile在稳态2出现6999／7000任务完成、139991／预期140000 ACK，少一个append终局。final-terminal-chain-proof.json按**原始首次**authorization／delivery／Host证据关联，无trace溢出：原effect 359d9307-831b-4f1e-bcfd-341427b3b453签发至授权返回2257ms、返回至首次poll请求4001ms、poll请求至apply3957ms、apply至返回42ms、到Host1ms。原PG business clock在首次poll时已经超过原10秒票据到期116ms，Host收到gap且receipt_events=0；原任务停在dispatching／authorized。没有重发未知请求、续票或放宽5秒准备有效期／10秒执行期限；稳态3、故障、重连、撤权在该诊断失败中NOT_RUN。

stall-classification.json及classify-stalls.py保留上述原ID的证据输入SHA。新profile最长PG后端观测间隔1795.808ms，未重现旧30秒空窗。原ticket约10.258秒区间内有62帧原生采样、33帧PG状态；原生首末跨度9.71秒，PG cgroup CPU累计101.870秒、平均10.491核，CPU pressure some／full为3.749／0.339秒，I/O pressure some／full为0.175／0.094秒；CPU quota throttled和OOM计数增量均0。对应PG计数新增943次WAL sync累计4646.077ms、WAL write累计2444.489ms，checkpoint计数／耗时／buffers无增量。ClientRead、advisory、WALWrite及SyncRep占用共同存在。这支持该积压现场有显著CPU调度压力及客户端／锁放大，不能声称它就是旧WAL长停顿，或按采样占用／累计WAL时间推导逐次fsync p95、唯一主因。原生帧内部不是原子快照，仅报告较长区间首末累计，不使用不可靠的相邻瞬时CPU比值。

### 可复现对照与最小修复

先在单独自有PG17.11、同卷目录执行官方pg_test_fsync诊断，1×8KiB的open_datasync约61µs、fdatasync约63µs。wal-method-control/results.json再用同一个真实同步PG、100租户／四原应用角色适配器，四对交替顺序，每例5000个原audit事务、1000/s，保留全部原COMMIT和40400条最终audit。fdatasync p95为5.54–6.21ms，open_datasync为5.67–7.03ms；后者p99最高105.72ms，未有稳定改善，旧长停顿未重现。CPU仅约1.1核，不能抵扣完整负载的8–10核现场；合成audit的逻辑正文可压缩，不能冒充全产品WAL量。open_datasync把耐久I/O转入write统计，wal_sync=0不等于没有fsync代价。所有fsync／synchronous_commit／full_page_writes／autovacuum保持ON，全表／guard／floor主备SHA一致。该GUC仅在自有诊断PG切换，未采纳为正式配置；官方基准也不能预测真实吞吐，不依据微基准调参。

read-group-control/results.json的四对交替控制才是本轮修复的因果证据：同一个真实同步PG，原四个固定图只读单元、同租户／同快照／独立原scope，扣住已经执行完的原SQL客户端响应500ms，再从另一副本执行原业务写。原实现writer约524.01–532.00ms，实际pg_stat_activity见reader idle in transaction／ClientRead及writer advisory blocker；候选约6.83–8.88ms，响应释放前writer已提交、四个读回调仍0次。释放后四个原读都返回旧revision，writer为新revision；无关租户进展、pool waiting=0。实际限制性RLS策略在原业务快照内验证transaction_read_only=on且无write XID，最终全表／guard／clock_floor同步收敛。

最小产品修改只扩展已有单固定只读的结束方式：只读组中所有read都无idsFrom时，将同一组原只读COMMIT和共享advisory unlock附在原guard／session／RLS／read SQL之后，由PG完成后再返回响应；已耐久的clock floor保持原顺序。回调和原guard检查仍在任何调用结果之前；SQL确定性失败先ROLLBACK，再走原逐单元savepoint路径；响应丢失则丢弃连接，对每个原requestId返回CommitUnknown，不自动重放。带依赖图的SQL回退仍在原锁／快照内；回调不能写业务状态，拒绝按原单元隔离。没有改任何业务写COMMIT、背景上限8、只读上限4、authority20＋四预留槽、metadata8、pool128、FIFO、安全权限、计时端点、负载、超时或验收门槛。

真实PG新增3个向量：四个原快照／无write XID及扣留响应时另一副本进展；原SQL22012后的逐单元回退与durable floor；丢失响应后四个原ID均CommitUnknown、无回调、连接清退及新原读恢复。原成员拒绝、只读禁止业务写、依赖读、实际原COMMIT／丢响应等旧向量仍通过，合计52个真实PG向量。

### 完整诊断和正式四拓扑分列

修复前后各跑单浏览器及组合完整诊断，均原100TPS与所有适用规模，关闭SQL profile，仅显式wait profile和独立原生CPU采样。两基线均完成11000任务但阈值FAIL；候选单浏览器11000／220000／11000原生Paint，五窗口延迟阈值均满足，仍只记DIAGNOSTIC_COMPLETE。其平均waiting_units约65.48→19.02、global_waiters约8.78→2.25，pool waiters均0；这些是相邻非交替完整负载观察，不是全负载因果百分比。候选组合发生上文缺样，不能用单浏览器诊断通过掩盖失败。后续正式单浏览器仍FAIL，诊断收益尚不稳定。

最新current-*-full全部关闭wait/sql/resource/profile及HTTP-only诊断；保持100租户、10000实际TLS/WSS、百万历史行、100TPS／2000原耐久事件每秒、四Gateway各32总pool128，PG17.11／512MB／4GB／checkpoint0.9和全部耐久开关ON。10秒原预热、3×30秒稳态、10秒故障五窗口独立验收。L1 p95≤300／p99≤1000、placement p95≤1000、合法HTTP receipt及原生Paint p95≤2000ms；receipt仍从Host终局FULL journal COMMIT之前起算。以下为各窗口p95及L1 p99，单位ms；预热0、稳态1–3、故障4，FAIL不因接近阈值或样本齐全变PASS。

| 拓扑／窗口 | L1 p95／p99 | placement | HTTP receipt | 原生Paint | 判定 |
| --- | --- | --- | --- | --- | --- |
| 主库／0 | 497.65／607.55 | 1585.65 | 1923.36 | NOT_RUN | FAIL |
| 主库／1 | 114.90／238.48 | 429.88 | 472.82 | NOT_RUN | PASS |
| 主库／2 | 71.74／126.26 | 282.33 | 244.09 | NOT_RUN | PASS |
| 主库／3 | 72.70／143.91 | 286.56 | 270.38 | NOT_RUN | PASS |
| 主库／4 | 143.39／494.38 | 561.29 | 294.18 | NOT_RUN | PASS |
| 同步备库／0 | 325.79／405.80 | 1165.28 | 1502.85 | NOT_RUN | FAIL |
| 同步备库／1 | 374.01／604.63 | 1205.26 | 1856.08 | NOT_RUN | FAIL |
| 同步备库／2 | 460.27／1062.84 | 1417.91 | 1416.42 | NOT_RUN | FAIL |
| 同步备库／3 | 334.83／720.95 | 1269.86 | 773.96 | NOT_RUN | FAIL |
| 同步备库／4 | 2800.64／3207.79 | 3534.73 | 1179.65 | NOT_RUN | FAIL |
| 单浏览器／0 | 614.02／850.96 | 3225.09 | 2342.31 | 2579.85 | FAIL |
| 单浏览器／1 | 586.23／885.16 | 2589.94 | 3588.51 | 3649.05 | FAIL |
| 单浏览器／2 | 315.13／464.23 | 1134.11 | 1963.12 | 2107.44 | FAIL |
| 单浏览器／3 | 499.83／732.11 | 2571.03 | 2994.15 | 2898.48 | FAIL |
| 单浏览器／4 | 444.90／664.69 | 1617.42 | 1663.41 | 1827.78 | FAIL |
| 组合／0 | 260.84／349.79 | 933.91 | 1463.09 | 1849.73 | PASS |
| 组合／1 | 2874.66／3840.03 | 24048.56 | 7879.55 | 7383.01 | FAIL |
| 组合／2 | 1392.65／2032.79 | 17364.26 | 6261.44 | 6071.53 | FAIL |
| 组合／3 | 654.65／969.31 | 3795.04 | 3858.62 | 3597.84 | FAIL |
| 组合／4 | 536.93／885.37 | 1861.75 | 2308.58 | 2357.03 | FAIL |

四组各11000原任务最终completed、220000原事件／ACK，五窗口均覆盖；两浏览器各100个编译产品页、1000行初始投影／页、11000同收尾快照原生Paint，缺样0、traceCompleted=true、dataLoss=false。四组各100次重连／100次撤权，最大重连不足892ms、最大撤权不足1303ms；原阈值75秒／2秒均满足。主库／同步／单浏览器／组合实际PG暂停518.50／519.18／527.88／538.95ms；两同步组所有原表／tenant_guard／clock_floor完整SHA收敛通过。故障覆盖齐全不代表故障延迟过门槛；同步故障L1 p95 2800.64ms远超过实际暂停。E7主库PASS及E8单浏览器诊断阈值满足均不覆盖上述最新四组FAIL。

### 本地门禁、资源与边界

13项required全部作者本地通过，逐项见required-checks-results.json，文档收尾后再跑原delivery并绑定required-final-results.json。完整gate：Node2554 PASS／59 SKIP、tooling311、smoke1、native9、Chromium171 PASS／4 SKIP、本地E2E PASS；专项96 Node／52真实PG、HA5、迁移3、实际SIGKILL崩溃10、生命周期3、产品UI8、配对／虚拟认证／证书3、UI窗口6、architecture-package14、delivery、workspace消费9。63项跳过仍NOT_RUN，物理认证器／真实IdP未运行；不是hosted Actions或独立GREEN，也不抵扣四组本地SLO FAIL。源码、文档和最终合同／制品绑定见source-final.json、artifact-final.json、documentation-final.json、current-validation.json。

resource-final.json按确切ID／名称核本轮23份加旧424份，共447份PG记录全部cleaned；126份同步网络、15份HA记录均无本任务容器／卷／网络或负载／Chromium进程残留。只对本轮8份确切已关闭journal在lsof、quick_check、行数、inode／mtime及完整解压SHA验证后无损压缩，原失败JSON／trace／原ID均保留；未重建旧历史数据库，未全局prune。journal-final.json记录精确体积及继承私有压缩helper轮次标签的更正，原8份回执字节保留。未改其他容器或日用服务。

本轮保留固定只读组的一个已证实持锁点修复；**完整负载尚无稳定修复，最新四组FAIL均未关闭**。旧WAL长停顿的物理I/O与调度分解、同步故障恢复后积压、两浏览器稳态的CPU／ClientRead／advisory／WAL等待主导关系仍需继续定位；不能用没有重现长停顿或后来终局齐全宣布间歇问题根除。没有增加ticket有效期、延长drain、降低样本数、关闭耐久或重试至绿。

Actions预算单列：沿用已有预算阻断，本轮未触发Actions、调整额度或消费真实付费资源。真实三OS／跨设备／两个Provider／公网／IAM／旧writer排除／正式签名公证／区域恢复／72小时及月度仍NOT_RUN／BLOCKED。普通施工在当前会话完成；无独立reviewer，不提交、推送、部署或修改日用实例。当前HEAD／缓存origin一致不等于实时核验远端main，整体仍未完整验收。

## 2026-10-19 补充实施：证据修复与完整范围复验

从 /Users/wangyixiao/WorkSpace/Octoooo 的main a486527a55188cb7c5e98c7d1e3fdb5c9a70b741开始，仅原补充Prompt文档未跟踪，SHA保全。没有回退整合main、检索专项或lockfile，没有commit/push/merge/deploy、远端Actions、全局安装、真实账号或收费资源。本轮唯一0700仓外证据根：

`/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261018/supplement-20261018T154909Z-c9f7de`

### 实施与原链约束

完整错误总数/code/unknown/overflow与有限样例分离；原tenant/node/帧到达时间分类。offered前固定原请求ID，IPC贯通原身份、稳定超时码及同ID只读核对。迟到提交保留失败/延迟；子进程失联、缺端点、溢出和核对不完整都FAIL。所有profile显式排除正式验收，--formal在创建资源前拒绝。分析器保留SHA及PARTIAL/FAIL，终局Paint绑定同冻结cohort，缺Mark/重复/trace loss失败，不强制补Paint或延长排空。真实TLS超时已提交后只查原ID，POST仍1次；>200条expected后的异常、丢IPC/worker SIGKILL都有行为反例。ACK顺序回归保留。

A16在原资源预留及实际scheduler复现：当前占用节点被eligibleNodes提前滤掉，已老化大任务被漏判，12小任务继续backfill。只在老化保护判定忽略瞬时资源/checkout占用，批准池、grant、账号、能力、依赖、期限仍检查；placement原子事务不变。修改前失败保留，修复后SQLite/实际PG五场景通过，not-aged/over-capacity/expired/unapproved-pool不阻塞小任务。另验hot/cold长slot与持续高优先级下的一分钟老化。

补齐pending、L3前后、received、native accepted撤权边界：旧证据仍可核，无新effect，预算/checkout风险不误释。透明重试capability拒绝；429/402合成native失败保unknown cost，只写1次。部分帧缺失/过期/冲突/乱序、null lookup不重放、同名session不跨tenant/effect取证均有当前向量。A20实际Git patch上传间人工编辑保留；压缩媒体拒绝或作为有界opaque字节保存，不展开工作区。A21 compose后DB失败不发布，同upload恢复仅一个artifact，孤儿清理不删已提交对象。A28实际旧归档应用当前删除水位，完整水位清正文/密文、缺水位隔离，新grant不复活旧正文。

### 有界机制对照与尚未闭合的主导关系

s2-plan-control-v2/results.json：实际scheduler两种SQL图，四对倒序交叉，100tenant/100万历史；auto p95 14.27–20.33ms，force_generic_plan 95.35–126.01ms，plans2064→64/96但执行明显变慢，拒绝生产采用。第一对照仅每tenant一节点，范围明确。s2-specialization-control补100节点/tenant，只改固定metadata常量/limit自动规划；plans2064→384，但原p95 87.82–97.65ms、替代84.72–103.15ms，无稳定收益，亦拒绝。生产默认仍原SQL。局部控制没有原offered曲线，不作性能通过。

组合完整诊断22000原effect均在到期前到Host检查；最慢原effect f0c5bf99-96d7-4ed1-bb62-52393f0f9a1b的issue→授权返回762ms、返回→首poll3044ms、poll→apply3273ms、apply→返回84ms、Host23ms，总7186ms，余2814ms。原client_request_id/tenant/task及同机壁钟端点在final-dominance-assessment.json。逐原call admission/pool/SQL/WAL完整分段仍unknown；父performance.now与子hrtime不混减，最终列表扫描不是实时receipt端点。

诊断native474样本、2 unavailable，四GW slow-call明细均溢出，所以诊断FAIL。全区间PG CPU约7.10核，无throttle/OOM增量；非原子采样不是物理瞬时峰值。WAL sync累计174.87s、write17.76s覆盖多backend/全区间，Host FULL journal p95约4.41ms，不能相加或直接归因于最慢请求。observer收集p95约563ms、最大空档1402ms；与后续profile-off漂移不构成配对成本证明。

E8原过期effect 359d9307-831b-4f1e-bcfd-341427b3b453、缺9ACK与未跑故障仍是历史FAIL，没有重签/加长ticket。本轮未再过期不证明间歇风险根除。CPU/调度、ClientRead/权威等待、WAL和同步等待并存，尚无唯一主导因果或稳定全负载修复；A16等5分钟才生效，短窗口变化不能归给它。停止无新信息的同类重跑；下一有效观测须把原call ID绑定admission/SQL完成/COMMIT返回/Hub等待，并在不丢明细、同限额下配对observer成本，不恢复已被历史完整负载反证的盲目并行/超时/资源调大。

### 最终同候选四拓扑

冻结source_fingerprint为2880900c895c167e1c50d41a760ee3a3863b249b731d97e508133cbefbcf6d20，9220源文件/2066构建文件；四组before/after SHA相同，profile全关。--formal固定100tenant/10000TLS-WSS/100万历史/100TPS/20事件、四GW各pool32、PG17.11耐久on及真实同步standby。后续测试、安装验收脚本、help文案和文档变化的影响绑定见final-candidate-binding.json，未宣称整个最终工作树字节与该历史冻结SHA相同。

每格为L1 p95 / placement p95 / receipt p95 / nativePaint p95，ms；p99、总量及更强max门槛留在原JSON。

| 拓扑 | 预热 | 稳态1 | 稳态2 | 稳态3 | 故障 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| final-browser-full | 236.06 / 836.82 / 1035.13 / 1523.15 | 180.32 / 753.02 / 900.73 / 1359.88 | 112.39 / 410.18 / 385.8 / 1137.07 | 383.59 / 2539.02 / 1978.37 / 2088.77 | 289.89 / 966.75 / 1103.88 / 1470.41 | 稳态3超标且1条unexpected，FAIL |
| final-sync-browser-full | 286.86 / 998.55 / 1461.07 / 1770.13 | 408.85 / 1299.73 / 2339.25 / 2517.74 | 452.54 / 1702.64 / 2594.65 / 2591.18 | 516.3 / 2160.4 / 3046.97 / 2914.93 | 431.37 / 1305.14 / 1535.6 / 1881.46 | 4窗超标且2条unexpected，FAIL |
| final-sync-full | 139.22 / 536.44 / 526.58 | 191.91 / 683.25 / 742.93 | 57.09 / 234.92 / 181.61 | 65.03 / 253.18 / 192.58 | 162.99 / 434.34 / 365.71 | 延迟5窗PASS，3条unexpected，FAIL |
| final-primary-full | 73.48 / 322.81 / 223.52 | 43.1 / 179.08 / 134.72 | 43.64 / 190.71 / 146.27 | 35.71 / 159.04 / 109.67 | 142.22 / 494.44 / 316.67 | 本地PASS/总体PARTIAL |

四组各11000/11000原ID一对一核对，pending/unknown/overflow均0，220000事件/ACK。两浏览器各11000原cohort Paint，traceCompleted=true且无缺/重复Mark或trace loss。两sync组所有原表/guard/clockfloor SHA收敛。各组100重连/100撤权p95及max满足75s/2s；实际PG暂停见各database-fault-timing.json。同步组虽延迟达标，原帧先于撤权COMMIT的错误不能按晚callback洗成expected，仍FAIL。

### 当前门禁、制品、完整矩阵与未完成项

最终13项本地required及Host/安装器见closing-required-checks-results.json，先前final-required13项亦通过。最后新增向量后再次完整gate和专项，数量以实际回执为准：Node2638 PASS/59 SKIP、tooling311、smoke1、native9、Chromium171 PASS/4 SKIP及本地E2E；专项132 Node/57实际PG。63项skip逐测试解释见current-skip-explanations.json：1GiB资源原测试另行通过，59项依赖真实Windows或Windows+SayDo源码，3项需固定授权SayDo外部fixture；原gate的SKIP不改写为PASS。资源测试1024分块、2048保留frame lease和下载摘要通过，lease不等于实际OS fd数。

当前macOS test-key Host运行闭包/唯一服务5项（含确切PID零TCP监听）及Gateway新tar私有prefix安装验证分别通过。Apple core44项；Android core/三应用assemble/三lint有186实际执行tasks；Linux display与实际UID/cgroup/Landlock/namespace+broker通过，源码/合同/制品按影响绑定。容器不代验systemd或Windows服务。DMG在官方Node SHASUMS256.txt TLS下载ECONNRESET；Node/curl/IPv4及替代只读路由未取得可信文件，本地无可用代理。桌面BLOCKED；不关TLS校验、假造checksum或用旧DMG代验，正式签名/公证/发布未授权。

acceptance-map.json逐A01–A31保留完整输入/期望、74子场景、实现SHA、当前命名测试/runner、输入/实得及条件，不按有文件/历史PASS验收。最终资源、原工作保全、源码/合同/lockfile/制品SHA见resource-final.json、final-candidate-binding.json、source-final.json和artifact-final.json。旧失败、对照、原ID和关闭journal原件保留，未全局prune或重建历史数据库。

仍未完成：浏览器完整SLO与同步组提交前心跳错误边界的因果定位；真实三OS两两跨机/第二provider/审批、公网NAT/企业代理、VM/GPU/完整带宽/IAM止费/incarnation、独立不可回退authority/旧非参与writer排除、区域灾难、真实72小时/月度、Windows/Linux系统服务、可信桌面构建和正式签名/公证/发布。Actions沿用先前预算阻断，当前未查/触发/扩额。无独立reviewer，本轮为作者本地验证；不称完整本地交付或全部验收通过。

<a id="local-continuation-20261019"></a>

## 2026-10-19 本地续作：心跳与桌面闭合，SLO仍失败

**本次本地目标未全部完成。** 保护原dirty与未跟踪Prompt，main/HEAD a486527a55188cb7c5e98c7d1e3fdb5c9a70b741保持，无commit/push/deploy/日用实例修改/全局安装/真实付费资源。证据根：`/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/local-fix-20261019T005358Z-06152a`，总报告`REPORT.md`，机器总览`current-validation.json`。本轮为作者本地验证，无独立reviewer。

### 保留修复与被撤回的试验

实际数据库屏障复现：撤销前到达的WSS心跳，在100ms合并/四worker排队后读取已撤销节点，旧实现省略该节点，Hub报无上下文FENCE_STALE。现`heartbeatBatch`从同一原事务返回accepted/retired，只有当前epoch严格大于旧已认证连接epoch才可关闭旧socket。保留原帧到达、当前epoch、撤销/决策/确认时间；不续租、不创effect、不把未知异常改expected。缺失节点、未来epoch、跨tenant和无证明异常仍拒绝。最终两非浏览器组有14个有效退休证明，其中1帧先于撤销COMMIT返回；两组控制错误均0。见`heartbeat-before-tests.json`、`heartbeat-after-fixed-tests.json`、`heartbeat-final-proof.json`。

诊断新增声明4租户的逐单位/group/原request/PID/SQL区间绑定，其他请求仍全量直方图；调度器复用request ID时用独立unit_id避免覆写，真实PG8单位负例通过。新的诊断明细没有overflow，PG wait观察没有unavailable；因过期/覆盖失败，诊断仍FAIL。原请求f854540e-a539-472d-8256-9f1c4661eedb的本地排队约1754ms，PG PID142再等约1337ms，blocking_pids指向另一GW的PID118；该持有者混合组含6个Host投递读取，客户端往返形成放大链。尚未闭合全局唯一主导因果。

500ms屏障下，分开读写组使跨GW写入509.68→13.02ms，依赖图完成使510.24→3.16ms；后者曾通过61项真实PG安全/事务回归。但完整负载未稳定改善，**两项产品性能改动均撤回**，PG kernel SHA与本轮开工相同。`rejected-performance.patch`和`rejected-experiment-source`保留实现，原失败和对照不覆写。恢复原批次后单因素对照retained-batch-browser完成11000任务/220000ACK/11000Paint、0控制错误，仍五窗超标；不能拿它覆盖最终候选失败。

### 同候选四拓扑与当前门禁

冻结源SHA为`4ac1ec7242512b047049379bbbc8a8fa6ebc0f8a0de71c266fae712c1f8f6f84`（9222源文件/2066构建文件），四组before/after全部一致，所有profile关闭。后续说明文档单独绑定，运行代码/构建不变。保持100租户/10000TLS-WSS/百万历史/100TPS/20事件、四GW总pool128、PG17.11与原耐久配置，预热10秒+3×30秒稳态+10秒故障、10秒票据/5秒prepare/原排空限制与全部原SLO。每格为L1/placement/receipt/可用时nativePaint p95，ms；p99、原样本及完整阈值见`kept-final-four-summary.json`。

| 拓扑 | 预热 | 稳态1 | 稳态2 | 稳态3 | 故障 | 结果 |
| --- | --- | --- | --- | --- | --- | --- |
| kept-final-browser-full | 360.69 / 1366.06 / 2139.02 / 2353.11 | 1097.46 / 10621.26 / 5193.86 / 4975.21 | 2843.29 / 39582.96 / 10206.86 / 9673.78 | NOT_RUN | NOT_RUN | FAIL |
| kept-final-sync-browser-full | 906.99 / 8898.95 / 5939.66 / 6102.41 | 4209.66 / 54202.38 / 14451.54 / 13667.84 | NOT_RUN | NOT_RUN | NOT_RUN | FAIL |
| kept-final-sync-full | 585.73 / 1967.06 / 2933.53 | 1004.4 / 7065.21 / 3915.5 | 628.51 / 3978.82 / 3082.62 | 622.47 / 4178.7 / 3536.54 | 320.6 / 956.67 / 1085.3 | FAIL |
| kept-final-primary-full | 618.93 / 4078.12 / 4873.48 | 1312.11 / 11161.69 / 4493.96 | 628.4 / 4765.36 / 3216.37 | 1669.27 / 8636.67 / 4686.58 | 555.19 / 2411.57 / 2012.16 | FAIL |

非浏览器两组各11000任务、220000事件/ACK，100 reconnect/revoke及同步全表收敛有原回执，但SLO失败。浏览器分别7000任务/139971 ACK和4000任务/79174 ACK后终局缺样，后续未执行窗口、故障/重连/撤销/组合收敛明确NOT_RUN。浏览器2条effect过期和3条UNKNOWN_ERROR、组合12条effect过期均保留FAIL；不删outlier或补造Paint，不重放原副作用。

最终14项required全部通过（`kept-final-required-checks-results.json`）：完整gate含Node2640通过/59跳过、tooling311、smoke1、native9、Chromium171通过/4跳过及E2E；当前实际PG58项通过。先前npm网络失败保留，现有代理取得公开输入后按原断言验证，最终包消费者用任务缓存离线通过；锁文件、版本、超时和断言未改。跳过项仍单列，不冒充性能或外部验收。

桌面阻断已解除：通过既有127.0.0.1:7897代理和正常HTTPS取得Node官网校验清单，匹配缓存Node22.23.2 tar的实际SHA，使用本机支持的--use-env-proxy。最终新DMG`artifacts/architecture-delivery-n1Qp3q/Anyvia-0.1.0-local-arm64.dmg`通过32项隔离走查（只读挂载/复制/detach/无Node PATH启动/删应用保留状态）；官网校验、DMG实际SHA、元数据和走查见`desktop-final.json`。仅本地ad-hoc，正式签名/公证/发布未执行。

Docker仍18vCPU/16743587840字节；开工/收尾14容器、48卷、7网络的ID集合一致。本任务42份精确恢复记录对应资源均实际消失。15个已关闭journal共3470745600字节，quick_check和完整SHA均已核，原件保留。未清理其他任务或恢复资产。见`resource-preservation.json`、`journal-final.json`。

SLO主导因果及稳定修复仍未完成。下一有效证据需将同一原单位/PID的准入、权威持有者、server CPU/调度、WAL flush和客户端返回间隙分开，并配对观察器成本/宿主压力；不继续同类无新增信息的重跑。真实三OS/第二provider/公网/IaaS/不可回退authority/72小时/月度/正式发布等仍未由本轮执行；Actions先前预算阻断、本轮未查询或触发。不能称完整本地交付。

## 2026-10-19 等待链续作：两条放大路径已修，SLO仍未闭合

本轮证据根`/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/slo-chain-20261019T034439Z-743d46`，主分支/HEAD保持`a486527a55188cb7c5e98c7d1e3fdb5c9a70b741`，先保存38项dirty/未跟踪文件再修改。运行候选源指纹`1d35643b215586a3629fdd2c58f923531431c145af2d97b5e7badaaf71646955`（9226源文件/2066构建文件）；四组前后与完整门后运行源/制品一致，说明文档收尾另绑定。未提交、推送、部署、扩大资源或修改日用实例。

逐请求细节只采声明4租户，160+40条原请求、199条绑定提交unit，1条原unknown未猜配；全量错误/原ID/SLO计数不抽样。基线该cohort提交返回→reserve请求p95约61.8秒；scheduler实际所有权等待p95约1851ms，局部租约排队p95达28。真实PG四副本100租户对照，在50ms响应间隙下原400次续租2670ms，修复后28次wire约224ms。每原提示RLS/guard/8秒租期/local fsync均保留，2个槽不增。丢COMMIT响应弃连接、隔离tenant只拒绝自己、关闭排空和34单位两槽容量检查通过。完整配对诊断所有权等待p95降至476ms，但L1/覆盖仍失败，不把局部改善写成全部SLO修复。

旧Hub全局Promise屏障使慢租户阻止另一租户新唤醒；屏障回归修复前FAIL。改为每租户一个pump并合并重叠全扫/唤醒；修复后跨租户进展及40重复wake不重叠/不丢失通过，原ACK/重传/撤销/迟prepare等24项相关回归通过。该改动保留原fresh windows/poll授权，沿用唤醒路径的四单位读取批次；不能将其外推为完整负载必过。

| 同候选正式拓扑 | offered/accepted | durable/ACK | 五窗口状态 | 结论 |
| --- | --- | --- | --- | --- |
| 普通浏览器 | 4000/4000 | 78558/78558 | FAIL、FAIL、NOT_RUN、NOT_RUN、NOT_RUN | FAIL，23原effect过期，82未终局 |
| 同步浏览器 | 4000/4000 | 79960/79960 | FAIL、FAIL、NOT_RUN、NOT_RUN、NOT_RUN | FAIL，2未终局/缺Paint，0控制错误 |
| 同步非浏览器 | 11000/11000 | 220000/220000 | 五窗FAIL | FAIL；原ID、100重连/撤销及同步收敛完成仍不抵扣时延 |
| 普通非浏览器 | 11000/11000 | 220000/220000 | PASS、FAIL、FAIL、FAIL、FAIL | FAIL；原ID与恢复计数完成 |

五窗p95/p99/样本见`formal-four-summary.json`，不以snapshot failure中的lookup NOT_RUN掩盖收尾完成的原ID查询。同步浏览器后续故障/重连/撤销/全表收敛未执行。完整gate Node2642 PASS/59 SKIP、tooling311、smoke1、native9、Chromium171 PASS/4 SKIP及E2E通过，实际PG58项通过；14必需门全exit0。当前ad-hoc桌面DMG隔离32项通过，正式签名/公证/发布未执行。

仍缺主导根因闭合：完整压力下observer p95约354ms、最慢4.14秒；PID关联CPU/runqueue/WAL状态、server-end到client间隙仍不能作互斥精确时间分解，原ACK/HTTP客户端解码/Paint的单请求全链终点也有明确unknown。旧失败和本轮两诊断/四正式完整保留，不再同类盲跑。Docker18vCPU/16743587840B、14容器/48卷/7网络ID集合完全相同；本轮22份PG恢复对象实际消失，6份journal共887267328B已关闭、quick_check/SHA完成。真实外部/Actions预算边界继续单列，不继承为本轮PASS。

[完整报告与下一种有效实验](/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/slo-chain-20261019T034439Z-743d46/REPORT.md)。

## 2026-10-19 整链容量预算与逐请求等待链

本轮授权范围是原阈值／资源下的容量分析、关键等待、最小修复与同候选四拓扑，另修桌面构建。主证据根：/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/capacity-20261019T052611Z-d0a4a0。详细结果见该目录 REPORT.md 与 capacity-and-chain-proof.json；全部属于作者本地施工／诊断，未获得独立验收 GREEN。

原每任务至少13权威单元，20 events为三个native apply批次，不能算成20独立COMMIT。80权威槽仅覆盖1300单元/s时，平均摊销占用须≤61.54ms；加100页每秒授权读则约57.14ms，尚未计心跳／重试。400个Hub周期快照/s、200个scheduler轻量快照/s等还竞争PG资源。这是筛查预算，非硬件绝对上限。

基线1000原ID完整；声明四租户40个原任务的L1→reservation调用p95约9.09s，reservation自身p95约1.61s，不用两分布相减。1100对相邻同组同PID的server间隙均值37.39ms／p95 95.49ms，而客户端receive→next-dispatch均值0.40ms／p95 1ms。唯一SQL comment ID采样把原调用与PID重用分开，44个匹配样本涉及39个调用；10条真实advisory blocker链中6条持有者为idle in transaction／ClientRead，同时存在WAL／同步复制／active CPU状态。只证明这些实际等待链，偏向长尾的采样不当作全局耗时占比。

50TPS同步＋100浏览器准备p95仍8.53s；同50TPS保留授权HTTP投影、去掉Chromium后2.88s，仍超1s。发流量至最后L1区间的宿主压缩／解压约1977／1860与456／434MiB/s；并行他项目测试未被停止。不能只归罪浏览器／硬件，也没有证明所有保持语义的实现都无法在原资源达标。相同arm64 Node22.23.2原事务的四对host／VM位置对照没有稳定收益，未为此跑全量；先前x64比较作废保留。

业务写／COMMIT合并与已知waiting省一次扫描在完整上下文中均未改善，撤回。集合INSERT局部CPU下降、60PG向量通过、预热1000完整且准备p95约6.48s，但同fd47f94425d37b262fbf45a35fce91f79d8c81eb13079f7a4e37a3e750d9b1be源指纹／2066编译文件的四正式组均FAIL，也撤回。主库／同步各11000任务220000ACK齐全，最大窗口准备p95约13.51／20.50s；两浏览器各4000任务，原快照ACK70044／66935，关停核对666／933未完成；后续三窗口NOT_RUN，不能用终局补齐掩盖延迟。

两浏览器failure.json的lookup NOT_RUN是第一失败时刻；最终original-request-evidence.json已核原4000ID，不能称全数数据库缺失。旧失败关停Paint cohort为空，原文件保留；用保存的原marks／Paint和4000ID离线复算，回调3334／3067、真正native对应3194／2914，仍FAIL。未来失败关停发送原cohort，新诊断缺标记／采样失败均不能作为完整观测。

当前只保留证据采集和桌面构建修复：desktop-node22.json固定本轮核对的官方arm64／x64摘要，已缓存归档逐字节核验且无需联网；缺失才下载，错误摘要不回退。包消费者初次空缓存失败留存，复用已验证scoped缓存后通过。最终源码／当前制品／适用门禁在证据根的safety-final.json和desktop-final.json绑定。PG kernel／scheduler按开工字节恢复，PG回归仅将就绪检查改为显式TCP，断言未修改，没有给原实现重复跑无信息四组。完整SLO仍FAIL，具体后续结构必须同时证明原批次密度、提交、权威锁及unknown不重放条件，不能再以微观PASS直接采纳。

本轮最终完整门禁：Node2646通过／59跳过、tooling311、smoke1、native9、Chromium171／4跳过及E2E通过；原63个skip仍单列。14项适用门禁及附加installer通过，原PG58向量在conformance和显式TCP就绪复验通过。附加PG运行曾Connection terminated unexpectedly，首个失败保留；官方缓存镜像entrypoint确认临时初始化服务仅监听Unix socket，fixture健康检查现改为127.0.0.1 TCP，超时与断言不变，不能反推首个连接中断的唯一原因。最终桌面制品另冻并完成32项隔离走查；这些通过不抵扣SLO FAIL或真实外部／签名发布未验。

### 2026-10-19 完整上下文固定成本、全槽位等待与短窗否决

本轮证据根：`/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/control-budget-20261019T090710Z-de04da`。完整报告在`REPORT.md`，机器结果在`outcome.json`；均保留输入/源码身份和原失败，不把诊断完成当SLO通过。

同一原100tenant/10000TLS-WSS/百万历史/100浏览器/同步PG/4Gateway/pool128上下文，业务前后各30秒控制面，原100TPS/1000任务短窗和原排空。完整边界测得控制面主库1.80–1.92核，权威6.24–8.50/80槽；发流量主库7.97核、权威76.14/80、metadata31.04/32。不是单请求互斥分解或资源绝对下界。第一轮只覆盖Gateway0的边界单列PARTIAL；修复四副本广播并检查文件后才取得完整统计。

仅加原SQL注释ID的全借用槽位观察得到业务段17848条后端状态、3000条严格slot/调用匹配；其中1399条authority/ClientRead、866条advisory。匹配仍偏长调用，剩余unknown，不能当全局耗时百分比。观察查询自身CPU括号约0.381s，wall p95约407ms；未完成同等宿主压力下整负载观察开关对照。主库容器发流量8.24核中，已识别Gateway后台按原生计数估算约7.95核，非原观察查询独自解释；CPU/调度/返回/WAL/同步的唯一主导因果仍未闭合。

三个新候选小对照各有机制证据，两个内核候选分别通过原PG58向量；原门槛短窗分别prepare p95 22.35/20.40/33.02s。metadata候选13原任务未完成/9过期；锁后收批1000完成/20000ACK/1000Paint无控制错误但延迟失败，实际2651个late group；Linux同预算位置42未完成/20过期。全部撤回，PG kernel SHA保持本轮开工6cb5c4e…，不恢复既往失败优化。Linux首轮0业务的映射origin初始化失败也保留；原会话/CSRF投影小检查通过后仅补一次有效短窗。临时VM入口及私有origin更改从工作区撤下，源码/制品身份留在rejected-vm-placement。

本轮四拓扑NOT_RUN，因为无候选过原短窗；历史四拓扑FAIL不变，不给恢复原内核重复跑四组。保留--control-cost-profile/--population-cost-profile诊断与--short-window筛选，原完整上下文/阈值不变，新标志均由--formal在创建资源前拒绝；单窗通过不替代原五窗。最终源码检查、journal保留和实际资源回收见证据根对应回执；不冒充SLO修复完成或硬件绝对无解。无提交/推送/部署/日用实例操作/全局安装/扩额。
