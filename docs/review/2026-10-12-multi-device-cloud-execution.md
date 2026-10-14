# 多设备 Agent / 云端实施记录

当前状态（2026-10-14 追加三轮）：三轮继续完善已完成，保留手动刷新重复读取的修复；查询通用计划和浏览器堆上限实验因完整负载失败已回退。按用户新授权完成提交、整合远程 main 及推送；实际终态见文末与本轮回执，远程无打开 PR。浏览器组合 SLO 仍 FAIL，远程 Actions 作业未执行步骤并有预算阻断，不能称完整本地交付或 I0–I8 / A01–A31 完成。当前工作区 `/Users/wangyixiao/WorkSpace/Octoooo`，续作起点 HEAD `2b55f24517420be7da450483e2635eab7d1536b7`。历史“未提交/未推送”只描述当时状态；部署、日用实例、真实付费资源的禁止范围继续有效。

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
