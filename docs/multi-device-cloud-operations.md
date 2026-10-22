# 多设备执行候选：运维与恢复

本轮基于 main a486527a55188cb7c5e98c7d1e3fdb5c9a70b741 的未提交候选（2026-10-19）。四拓扑各完成11000原任务、220000持久事件/ACK；两浏览器各11000原cohort native Paint齐全，两同步组全表收敛通过。主库组本地通过（工具总体仍为PARTIAL）；同步组五窗口延迟达标但3条提交前到达的心跳错误保留FAIL；单浏览器稳态3、组合组四窗口超标，完整SLO尚未完成。完整错误计数、原请求关联、诊断边界与大任务backfill已修复；完整门禁和合成provider不等于完整交付。 见[最新执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-19-补充实施证据修复与完整范围复验)。原ticket10秒、prepare5秒、排空、RLS、时钟与耐久门槛保持；旧E8过期失败仍保留。

## 运行边界与数据库

Gateway 的独立启动入口是 `node apps/gateway/dist/index.js --execution-config /absolute/private/config.json`。SQLite 配置只支持单写部署；同一专用目录的 writer.lock 不能替代排除未知旧 writer 的证明。PostgreSQL 使用 17.11、应用角色 FORCE RLS、同借用连接和同业务事务；应用角色不能是 owner/superuser/BYPASSRLS。生产配置要求同步副本，失去同步条件时停止新授权。

PG配置 `database.pool_max`（默认20，允许4–128）明确每副本池额度。历史 primary-only 本地负载通过的拓扑为四副本各32连接、总128连接，PG max_connections=180、shared_buffers=512MB、max_wal_size=4GB、checkpoint_completion_target=0.9；fsync/synchronous_commit/full_page_writes 均 on，导入后先做一次完整checkpoint。三次30秒稳态和故障峰值未放宽阈值。两副本的当前复验未全部达标，失败记录保留；不能将四副本结果归给两副本、默认20或同步备库生产部署。Gateway 副本连接池总数必须小于 DB 的可用连接额度，并为管理员、恢复和维护留余量。不能为多副本简单复制单副本的池上限。调度/Hub 只协调原链已提交事实；跨 Hub 的 host_prepares 仅传无副作用准备，不签执行票、不消费许可、不承载正文。通知丢失后依靠数据库事实收敛。

Host journal/inbox/outbox 使用 FULL 同步持久化。received 与 durable ACK 是运输事实；native accepted、执行完成、费用确认和清理完成各有独立证据。10 秒票据的终检位于实际 I/O 前，不能在终检后排队准备或透明重试。

PG 实时写事务先取得独占租户权威，再建立一致快照并采样数据库时钟。写入水位位于业务保存点之外；业务或延迟约束拒绝时回滚业务保存点并提交水位，成功结果、ACK 和票据均等最终 COMMIT。纯只读单例／批次取共享权威，先持久提交水位、释放 guard-row 写锁，再建立新 READ ONLY 快照；每次仍读原 session/device、guard 和 RLS，不缓存权限。单例按顺序同次发送水位 COMMIT 与新快照，结果仍等最终 COMMIT。原后台混合批次最多八个单元，可读同连接前序真实 SQL 写入，各自保存点／无写校验保持，所有结果等共享最终 COMMIT。COMMIT 回应丢失只返回原 request ID 的 COMMIT_UNKNOWN。已排队读取不能借用撤权前快照；纯 metadata hint 另走无正文、无写权限快照。关池先停止新准入，再排空已准入单元。

最新冻结负载含 10 秒实际流量预热，预热的 1000 tasks/20000 events 全部接纳并持久 ACK；测量为三次 30 秒稳态及 10 秒故障窗口，10000 tasks/200000 events 全部完成持久 ACK。导入及连接建立后的 VACUUM(ANALYZE)/CHECKPOINT 属于明确预热条件，未关闭 autovacuum 或持久化。实际故障由独立进程定时暂停本任务 PG 500ms 后恢复，不能把 Docker CLI/父事件循环延迟当作目标故障时长。receipt 计时从模拟 Host 终局 journal 提交前开始，包含 FULL fsync，到合法 Surface HTTP 投影解码结束；当前原生浏览器 Paint 和同步备库 full 负载均已实际运行，但最新组合仍 FAIL（不得沿用历史 PASS）。placement 从原请求到合法空闲 Host 首个 prepare 信封，不以仅提交 reservation 替代。

## 未知与排空

出现 COMMIT_UNKNOWN 时查原业务幂等 ID；出现 native unknown 时保留 effect、session、工作区和费用预留。lookup=null、历史截断、超时、重启以及用户愿意冒险都不是未执行证明。create 已成功而 append 未 L3 时可以继续原 queued 输入；append 已 L3 未核实则保留 dispatching/unknown，不回到普通重发。

先用 Host `drain` 停新准入，再用 `status` 核 unresolved/inflight。不要直接清 journal、删墓碑、删除 writer.lock 或接管日用 Agent。程序退出、服务停止和实际原生副作用停止不是同一事实。默认 owned-runtime 不签可信 not_executed；需要强证明必须有实际验证的 OS 身份、旧 writer 排除和 journal 连续性。

## SQLite、PG 与切回

查看 `pnpm exec tsx scripts/execution-migrate.ts --help`。私有输入使用绝对路径和 0600，明确 engine、源/目标、archive、tenant、受限应用/迁移角色、独立 authority key 和恢复/清理证明客户端。

1. 保存源码、制品、配置、数据库、journal 与恢复水位的校验和，记录需要保留的未知、费用和清理责任。
2. 停新授权并排除源写者。`freeze` 对 SQLite 先检查文件使用者，不杀 PID；PG 用 `application_roles` 明确全部受限角色；发现遗漏的 LOGIN/SET ROLE 写者则拒绝。再禁止显式角色新登录、退出源连接并核零活会话。工具的 DB writer 排除不自动证明所有旧 Host/issuer 已停。
3. `export-frozen` 在冻结条件下导出，或 `export` 取得一致备份。后一操作不证明冻结。逐表 JSONL/manifest 校验保持原 ID、金额、修订与未知；禁止把普通文件复制当作完整迁移证明。
4. `import-quarantined` 只进入新隔离目标。归档文件有界读取、拒绝 symlink/重复 key/错 hash/错 tenant；目标先保持隔离。
5. `activate` 要求新鲜独立 authority 签名，绑定 source/target、archive ID/hash、旧 issuer 排除声明、新主体和每项 cleanup incarnation/实际权限摘要。`handoff_probe` 的实时 nonce 签名证明须覆盖旧DB写者、issuer、未消费旧票据、IO写者与目标独占激活；证明缺失、过期或不匹配则拒绝。再从实时签名恢复锚点取得完整当前头，重放成员撤销与删除。任何缺口都保持隔离。
6. 清理责任必须由具备真实 Stop/Delete 能力的目标独占接管，不能只导入记录。只读 IAM 签名探针证明当前权限范围，不等于已实际停止或删卷；真实动作验收单列。
7. 激活禁用旧登录、设备、节点、grant、stream 与 vault 权限，要求新登记。不会抹去历史未知，也不会把旧 native 标为已停。
8. `cutback` 重复相同的新鲜独占交接条件，不恢复升级前数据库，不让两库并行控制同一原链。

当前本地 SQLite 冻结/导入/交接及 TLS 锚点协议已测；真实源 Host/issuer 排除、完整 PG 切换/切回、独立管理员不可回退权威和云责任移交的完整演练以执行记录中的未完成项为准。

## 独立恢复锚点与删除

本地 `local_test_authority` 使用业务目录之外的专用路径，只证明本地协议。它不是部署管理员无法回退的独立外部权威。公网绑定必须使用配置为 https_authority 的远端服务，mTLS、固定 Ed25519 公钥、新鲜 nonce、逐页当前头和连续水位均验证；不接受重定向、缺页或旧签名响应。

删除先撤可见性并保留稳定 deletion ID，再将同一意图写入独立锚点，确认后才标完成。恢复旧备份时先施加当前删除和成员撤销；新根、OIDC 登录与新 grant 不复活旧正文。恢复主体不自动得到私人内容密钥或管理员的通用读取权。

## Host 发行、撤销与回滚

运行 `scripts/build-agent-host.ts` 生成匹配本机 OS/CPU/Node ABI 的候选包、SBOM、逐文件摘要及本地测试签名。正式平台签名与发布未运行。生产安装器不能接受一个 manifest 的 verified 标签作证据：Mac 检验 codesign/TeamIdentifier/spctl，Windows 检验 Authenticode publisher，Linux 检验明确独立发行公钥的文件签名，Node executable 同时固定摘要。

`install` 到新 private root；`register-service` 使用安装器记录的唯一当前用户服务身份。`upgrade` 必须同可信根、兼容 schema、满足单调最低安全版本及撤销列表，并先 drain。`rollback` 只换兼容程序，不回滚数据、费用、effect 墓碑或权限水位。旧包被撤销/低于安全版本则拒绝。

`apply-release-policy` 校验签名、递增序号、到期和安全最低版本。`rotate-root` 校验旧/新根双签与摘要、版本门，并要求服务先停。若根文件已换而 installation 元数据未提交，启动保持隔离，`recover-root` 校验保留过渡记录后只向新根恢复；过渡已过期或记录不符时停止，取得新的有效授权，不伪造旧状态。程序的本地元数据不能单独证明外部根撤销水位不可回退。

`uninstall` 先排空并只注销记录中的本服务，保留 runtime、journal、配置、checkouts、当前及恢复包。未知任务、费用和活动清理责任不得按普通 TTL 删除。

## 云资源、费用与残留

Create/HardStop/Delete 具有不同稳定 operation ID；超时先用原 ID/incarnation 查询，不重复购买。止费、卷处理、凭据擦除分别确认。退出/锁 vault/执行预算耗尽仍保留受限 cleanup service 与独立调用预算；它不能读正文或任意删卷。

费用 final 证据必须绑定原 allocation/charge ID 和已止费事实。未知一直占用预留；迟到金额一次归并，同 ID 异值冲突保留现场。实际金额超过预留仍记录事实并标 overrun，后续预算准入拒绝，不以拒收账单制造零费。

清理仅针对本任务可核所有权的容器、卷、文件和进程。保留每个 runner 的 recovery.json、资源名、标签和日志。未知卷、恢复压缩包、其他任务镜像或日用实例不全局 prune；账本和删除水位不当作缓存。

## 可重复检查

执行记录包含每条完整 argv/cwd/env 名称、返回码和日志。工具均用唯一输出目录、seed、hard timeout；未知终态先恢复原调用，不重复启动。负载包括 100 tenant、10000 实际本地 TLS/WSS 连接、百万历史任务、100TPS/2000 持久 events、三次稳态及故障峰值；不得放宽阈值、丢 unknown 或换内存 ACK。

完整门禁仍是 Prompt 的 gate:full、architecture-package、delivery、workspace-packages、API index 和 diff，外加适用平台、Host 安装及新增行为测试。最终修改后重新冻结候选和检查；较早 PASS 不适用于不匹配的候选。真实 72 小时、月度 SLO、跨设备和收费账号的结果另列，不能由短 smoke 或构建制品抵扣。


## 当前候选的验收与恢复证据

当前实现增加了 PG 租户连接借用前准入、跨副本 scheduler 扫描租约、绑定原 attempt 的准备领取、提交后的定向通知和依赖读取合并。扫描租约不授予 native 或云端许可；通知丢失仍由周期读取收敛。旧 worker 返回后仍须通过原链 effect 槽、claim、fence、代际和最新授权。

PG 的读取合并在同一借用事务连接内执行；引用集合与同步解释器比较，不规则旧 JSON 回退到原解释器，不重复运行业务回调。租户撤权、scope 时钟与原链授权没有移到缓存。

证据根与候选身份以 `docs/review/2026-10-12-multi-device-cloud-execution.md` 为准。仓外 `acceptance-cases.json` 展开 283 个规范子场景，`entry-flow-map.json` 映射 69 个接口入口；相邻向量不会自动销项。完整压测的失败保留，禁止将小规模 smoke、单库模拟或某一指标达标写成整个 SLO 通过。

本地证据已经包含实际 PG 主备及 SQLite→PG→SQLite、遗漏 LOGIN/SET ROLE 写者时拒绝冻结、独立合成 TLS 迁移/清理证明和防回退水位、Linux UID/Landlock/seccomp/cgroup/tmpfs 与实际 CPU/RAM/pids/disk 压力、真实 broker 到合成 TLS 模型、macOS 唯一服务安装/升级/drain/卸载。它们各有明确范围，原失败全部保留。

仍须核实的强条件包括：三 OS 真实服务和任务身份、真实 provider 与完整资源强制、GPU/带宽及 VM 租赁隔离、实际 IaaS TTL/IAM、真实旧 Host issuer/IO writer 排除和独占清理接管、生产独立防回退通道、正式平台签名、真实审批/公网、同步备库完整负载、区域恢复和 72 小时/月度窗口。缺条件时拒绝相关硬保证或保持恢复隔离；不能凭合成签名、Owner 点击、模型文本或新根替代这些证明。


清理服务的 `cleanup_budget_micros` 是总体额度，`cleanup_per_allocation_micros` 是每个 allocation 的独立预留；未指定后者时保守预留全部总体额度。`cleanup_reserved_micros` 与 `cleanup_settled_micros` 分开核对。未知清理费用不能因为 VM 已删除就释放；受认证 IaaS 桥返回每操作 `cleanup_cost` 后，按原 Stop/Delete request ID、incarnation 与已确认物理证据核对。该费用与 VM 总费用 `cost` 分列。保留卷仍会停止并删除 VM/清除凭据，`delete_volumes=false` 不授权删除卷。


## 控制域与 Linux 有界 runtime

`model_brokers` 由控制域读取独立0600 secret_file，固定HTTPS上游、路径、账号引用与调用/请求/响应上限。任务只获得opaque token；lease绑定原effect/handoff、tenant/space/actor/instance/checkout与签名business期限，不把10秒运输票据当执行时限。OpenCode支持Anthropic兼容受控路径，Codex支持Responses受控路径；ACP账号broker尚未核准时明确拒绝，不隐式透传真实密钥。初始化probe使用永不激活的broker，不调用模型。

Linux `instances[].linux_worker` 需控制UID0、独立非特权task_uid/gid、独占UID无旧进程、固定launcher摘要、真实cgroup v2有限CPU/内存/pids、有限tmpfs任务根、私有控制证据目录与Landlock ABI≥3。launcher清空附加组、控制环境和继承FD，降权后保留no_new_privs，拒绝io_uring绕过。可选network_bridge仅创建loopback namespace，固定Unix socket连接模型broker；缺SYS_ADMIN/NET_ADMIN或namespace前提时拒绝，不退回普通出网。任务无元数据/主机LAN/控制proc/控制文件权限。本机容器证明这些实际边界，不替代三OS服务、VM租赁隔离、GPU/完整流量/IO硬上限或可信not_executed；runtime_profile仍owned-runtime，旧writer证明不自动提高。资源报告需人工批准，L2和原AgentInput L3均拒绝不能容纳配置的声明。

## 独立 TTL 与发行水位

IaaS账户须明确native_expiry能力；否则Create在L3前拒绝。原Create effect绑定账号、区域、规格、最大费用、硬上限要求、Delete政策及不可延长止费期限/稳定Stop请求/责任generation。供应商须原子安装独立于Gateway/DB/Host的止费属性，并在mTLS观察中回传同incarnation证据。证据不完整记unknown并保留资源/费用责任，不重购；止费不冒充卷处理、凭据擦除或最终账单。真实IaaS仍须单列授权与实际核验。

正式Host安装需 `security_authority`：0600配置及proof_key/CA/client身份位于安装目录和runtime/task home之外，服务独立持久化每host最低版本、策略/根序列与累计撤销摘要。安装/升级/rollback/服务注册及服务每次run都读实时nonce签名水位。authority不可达、过期、错签名、完整旧备份回退均拒绝；根过渡须旧/新双签。政策先提高独立水位再写本地状态，崩溃后只允许有证据的向前恢复。正式platform-signing/authority运维未授权；本地test-key无authority路径保持弱级别。

## 本地夹具与恢复

`test:multi-device:crash` 实际对两个独立进程执行十个L1–L5 SIGKILL窗口；`test:multi-device:migration` 真实本机SQLite→PG→SQLite，独立issuer/IAM证明使用合成签名fixture；`test:multi-device:linux-worker`、`test:multi-device:linux-broker` 需已存在测试镜像，禁止自动pull；`test:multi-device:resources` 核正常/启动失败/他方引用拒绝与恢复。全部需要新私有output、seed和硬timeout，具体argv见各 `--help`。

PG临时资源现在用独占命名volume与anyvia.task label。recovery.json原子fsync记录container全ID/volume/启动意图，正常和超时都只移除身份一致的容器及无其他引用的自身卷，最后核不存在。未知结果先用 `recover-multi-device-postgres.ts --output /absolute/existing-private-directory` 恢复，不按旧名称/年龄/无引用猜匿名卷，不prune。历史匿名卷由其所有者另行核清。


## 最终本地负载与持续验证配置（2026-10-13）

完整负载使用独立HTTP发压进程、同步fsync的合成Host进程及四个Gateway进程；100租户、10000真实TLS/WSS连接、100万历史任务、100任务/秒、2000持久事件/秒均保留。placement计时从请求发送到第一次prepare信封到达合法空闲Host，另外记录原reservePlacement COMMIT；跨进程使用同一内核单调时钟。Surface计时到实时授权HTTP投影解码；当前100租户实际浏览器绘制已测，覆盖完整但SLO仍FAIL，具体值见文末引用。

PG在借连接前对租户和总并发准入，为元数据协调保留容量；当前后台每组最多8个原请求、只读最多4个，各自savepoint和同步领域回调。结果必须等整组COMMIT。生产时钟路径把独立时钟水位的COMMIT与原业务BEGIN/读取放在同一次网络请求中，水位不会随业务拒绝回退。单请求写入使用数据库计数断言确保陈旧revision整体回滚后再COMMIT；网络未知仍按原request ID核对。WSS临时发送窗口只减少ACK前重复读取，1秒后未ACK的原信封仍会重传，窗口不成为持久ACK或执行许可。

Host通过hello/welcome协商的统计包含实际RSS、CPU、journal大小、未决项、待确认回执和inflight。`test-multi-device-real.ts`把曲线fsync追加到独立文件，并保留runner锁、原请求ID及按scope冻结的恢复记录；缺三OS/第二provider/金额强制/新鲜曲线或当次授权时拒绝开始。72小时实际观察、人工断网/睡眠/轮换的签名证据与月度99.9%窗口各自验收。

相关CI源码增加PG/HA/切换切回/强制退出/资源清理及macOS Host生命周期门；本地等价入口已有执行证据。远端CI尚未触发，不据本地结果假定托管runner的服务权限或结果。

## 2026-10-14 续作入口与证据边界

新使用界面每秒读取当前任务增量与 `/v1/execution/view`，后者在原只读事务内合并所需目录、本人原生审批和本人来源元数据，不改变权限过滤或秘密字段剔除。自动任务列表只取profiles；固定目标、详情、节点和运维重新读完整目录。所有投影状态保留，列表可滚动至末项或展开全部；显示窗口有实际1000行/移动布局/固定目标走查。满增量页有界继续读取，权限／账号变化重建快照；每页仍经当前授权。旧独立读取入口保留兼容。

原链写入／拒绝时钟水位／拒绝审计／durable receipt 仍保留原同步复制与 fsync；提交后的可丢失通知及无权威扫描租约只等待本机 WAL fsync。它们不能签票、决定业务存在、消费预算或提供权限缓存。通知回滚／失败仅触发既有数据库事实收敛，不产生 effect 重发。原指令的 PostgreSQL 固定配置和 full 门槛未降低。

完整负载工具新增 `--synchronous-replica --browser-paint`；浏览器使用当前编译产物、每租户独立合成账号上下文、准确 TLS SPKI 钉扎、原生 Paint 和每项可见区域检查。主备所有表在全部四 Gateway 停止后比较完整 SHA 与行数。原生绘制未知／缺覆盖、异常／expired、ACK 不齐或任一窗口超标都判 FAIL。每轮使用新的私有 `--output`，不得覆盖旧失败。恢复入口 `scripts/recover-multi-device-postgres.ts` 核对主、备、网络的实际自有 IDs 和标签；拒绝未知／外部引用资源，禁止全局 prune。

2026-10-15 历史复验：同步提交／准入四对控制及固定图只读修复保留，原 PG 角色、guard／RLS、持久时钟和写入语义保持。该轮 SLO／组合缺覆盖是历史结果，当前以文首 10-16 复验为准，原记录不覆写。前轮 schema parse-once 保留，本轮未升级已有日用实例函数。

`--browser-paint` 在每个独立合成租户的实际页面完成 1000 项初始投影后才开始原 10 秒实际预热，继续要求每项任务的原生 Paint 和全部原 SLO。`--surface-http-diagnostic` 使用同一产品 projection loader 做不含 Chromium 的 HTTP 对照，只返回 `DIAGNOSTIC_COMPLETE`；`diagnostic_thresholds_met` 也不代表浏览器验收，且该选项与 `--browser-paint` 互斥。每轮独立 output、失败、未运行窗口和恢复标识不得覆盖。

原生夹具准备：`python3 scripts/prepare-opencode-tests.py`；`python3 scripts/prepare-openclaw-tests.py`。按项目锁定版本和独立供应链校验准备，仅供合成本机模型入口。OpenClaw 2026.9.9 用固定 Node26 夹具，项目仍为 Node22；固定树有 5 个审计漏洞（2 moderate/3 high），不擅自更新，不将夹具验证当安全漏洞已修复。

2026-10-16 历史轮次（E3）：三项局部性能试验经完整负载反证后撤回；保留等待分项诊断、同 PG 时钟测试参照及撤权观测收尾修正。当前四组均 11000 tasks／220000 ACK，两浏览器各 11000 原生 Paint，组合故障／重连／撤权／同步全表收敛已覆盖，但仅同步组本地 SLO 通过，普通主库故障及两浏览器仍 FAIL。完整公共 gate、94 Node／47 PG 等本地检查通过；Actions 预算及真实外部验收独立记录。详细逐窗口结果见[最新执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-16-浏览器等待分解与完整负载复验)。本轮没有提交、推送、部署或修改日用服务。

## 2026-10-19 负载证据与有界诊断

以下为单浏览器组；另三组分别去掉browser flag、加synchronous flag，每组串行使用全新绝对输出目录。先完成对应源码构建和环境allowlist隔离，不读取日用.env/provider凭据。

```sh
pnpm exec tsx scripts/test-multi-device-load.ts --output /absolute/new/browser-evidence --seed 20261013 --timeout-seconds 900 --mode full --steady-seconds 30 --replicas 4 --pool-connections 128 --warmup-seconds 10 --formal --browser-paint
pnpm exec tsx scripts/analyze-multi-device-load.ts --input /absolute/existing/load-evidence --output /absolute/new/load-analysis
```

完整错误总数/code/unknown/overflow独立于前200个示例。撤权expected只按原tenant/node/原帧到达时间对照已提交撤权；晚到callback不能把提交前帧改成expected。无法识别code、丢IPC、子进程退出、观察溢出、缺窗口/端点样本都失败。original-request-evidence.json保留offered前原ID、计划/实际到达、窗口/seq、稳定错误、耗时与只读DB核对，不含正文或签名票据。迟到提交保留unknown/超时，不重放副作用。

一起核对results.json、error-evidence.json、original-request-evidence.json、五窗口、environment.json和browser-paint-proof.json。分析器保存输入SHA；正式本地PASS仍对应总体PARTIAL。浏览器必须同一冻结原cohort、traceCompleted、无缺/重复Mark及trace loss。最终任务列表扫描不是实时receipt端点，HTTP-only或强制额外Paint不能代验。

wait-profile、sql-profile、resource-profile、native-profile、profile和surface-http-diagnostic全部是诊断。--formal在创建资源前拒绝这些开关；只有cohort与观察完整才可DIAGNOSTIC_COMPLETE，缺样/溢出仍FAIL。native-profile对本任务PG做500ms非重叠、限量Linux计数读取，包含Docker子进程成本；内部非原子。相邻比值不是物理瞬时CPU峰值，各backend/WAL累计等待不能相加成某条请求耗时。

```sh
pnpm exec tsx scripts/test-multi-device-plan-control.ts --output /absolute/new/plan-control --seed 20261013 --timeout-seconds 600
pnpm exec tsx scripts/test-multi-device-plan-control.ts --output /absolute/new/constant-control --seed 20261013 --timeout-seconds 600 --specialization-control
```

两入口仅对实际scheduler只读SQL做四对倒序交叉，没有Host/native/IaaS副作用，不代替完整流量。当前两方案均拒绝生产采用：generic plan明显变慢，固定metadata常量没有稳定p95收益；生产仍使用原auto planning。

中断后先读输出目录recovery.json与原runner终态，按确切ID核容器/卷/网络与所有权，不重复启动未知终态、不全局prune或重建旧数据库。journal压缩前须确认关闭、quick_check、行数、完整SHA和解压回验；本轮保留关闭journal原件。Actions仍为先前预算阻断、当前未重新查询，未触发或扩额。

## 2026-10-19 心跳退休证明、逐单位诊断与桌面复验

心跳批次保留原帧到达时间；原事务返回accepted及retired权威证明。仅当前epoch严格大于旧已认证epoch时，Hub关闭旧连接并记录`gateway-<replica>-retirements.json`，包含tenant/node、原epoch、当前epoch、原帧到达、撤销业务时间、决策及确认时间。它不是expected错误分类，不建立租约或新授权。原tenant/node/COMMIT边界错误规则、未知码、>200示例后的异常与overflow失败条件不变；撤销前到达且没有权威退休证明的错误仍FAIL。

`--wait-profile`只对声明的4个租户保存逐单位明细，其余仍记录全量直方图，正式负载和错误计数不抽样。每个单位有独立unit_id，同时保留原request ID；调度器复用request ID不会覆盖旧单位。SQL区间关联group/unit和PG PID；group开销不能伪归给一个单位。观察器代码保留原SQL、事务、guard、COMMIT和错误；任何profile仍不能提供正式验收。

两项局部锁等待改进（读写分组、依赖只读图完成）均未获稳定完整SLO收益，已撤回。原PG kernel和批处理方式保持。最新四组仍FAIL，两浏览器后续窗口NOT_RUN；不得继续相同无新信息的重跑或以更改门槛/资源交付通过。

桌面构建的官网校验文件可经已存在的本地代理取得。先在任务allowlist环境核对代理可用性，只为该命令设置代理；本次实际入口如下，Node仍正常校验TLS和官方SHA，未改全局代理：

```sh
HTTPS_PROXY=http://127.0.0.1:7897 HTTP_PROXY=http://127.0.0.1:7897 NO_PROXY=127.0.0.1,localhost node --use-env-proxy --import tsx scripts/test-desktop.ts
```

最终新DMG与32项walkthrough、Node官网校验和实际DMG SHA共同绑定；仅本地ad-hoc，不代表Developer ID、公证、发布或日用安装。最新候选与资源回执见[执行记录](review/2026-10-12-multi-device-cloud-execution.md#local-continuation-20261019)。

### 2026-10-19 等待链与同候选复验

诊断仍只通过显式`--wait-profile`启用，正式`--formal`继续在创建资源前拒绝全部profile。`gateway-*-components.json`保留声明的50–53号租户所有SQL调用、原request/独立unit/group、实际slot边界、PID、socket字节/解析/ReadyForQuery；`gateway-*-path.json`记录原HTTP scope、scheduler所有权/操作、Hub唤醒与每租户pump，`gateway-*-chain.json`将原提交/授权与unit关联。PG观察仅由测试admin读取实际backend schedstat及等待/阻塞，不给产品角色额外权限，不保存SQL正文/票据/内容。

调度租约最多16个原提示共享一次local fsync COMMIT，保留每次RLS/隔离检查/服务器时钟/8秒租期与2个租约槽；它不写业务表或授予执行权。Hub每租户至多一个pump，重叠全扫描/唤醒合并，原windows/poll授权与ACK/重传保留。

本轮200条声明原请求中199条可绑定到原提交单位，1条原unknown保留未猜配。观察成本在完整压力下p95达到约354ms，不能以小型对照成本替代它；采样占用不能算精确单请求CPU/WAL时间，原HTTP客户端解码/ACK/Paint终点仍不是完整单条记录。当前四拓扑全部FAIL，后续原窗口未执行须NOT_RUN。参见[本轮报告](/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/slo-chain-20261019T034439Z-743d46/REPORT.md)和同目录`formal-four-summary.json`、`critical-blocker-chain.json`、`request-chain-summary.json`。没有扩pool/限额、延长票据或排空、削减cohort或重放effect。

### 有界容量诊断

在原完整负载argv（保留output／seed／timeout等参数）末尾增加 `--wait-profile --capacity-profile`，只执行原10秒预热cohort，不能作为四拓扑验收；输出包括逐原ID端点、声明租户的SQL/PID/CPU/调度计数，以及最多每200ms观察四条超过200ms调用的targeted-waits.json。只在自有PG建立读取自身PID计数的探针，使用已有管理连接池，不改变生产权限／资源。SQL唯一comment只用于该显式诊断；仅call_id_matched=true的样本能归给原调用，blocker的last_call_id可能指已返回但仍持锁的语句。采样占用不是精确时长或全局比例，observer_ms包含排队／返回／调度。extended protocol只有标识与等待证据，没有伪造CPU分项。缺样／溢出／采集失败如实失败。

失败时first failure、最终原ID lookup、native trace和关停cohort分别保留；原失败Paint不因离线重核变成通过。正式`--formal`拒绝capacity／wait等诊断标志。当前容量与三项撤回候选结论见执行记录2026-10-19“整链容量预算与逐请求等待链”；没有因SLO失败放宽票据、准备期限或降低输入。
