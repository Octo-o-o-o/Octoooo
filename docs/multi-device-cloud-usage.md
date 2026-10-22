# 多设备执行候选：使用与验证

本轮基于 main a486527a55188cb7c5e98c7d1e3fdb5c9a70b741 的未提交候选（2026-10-19）。四拓扑各完成11000原任务、220000持久事件/ACK；两浏览器各11000原cohort native Paint齐全，两同步组全表收敛通过。主库组本地通过（工具总体仍为PARTIAL）；同步组五窗口延迟达标但3条提交前到达的心跳错误保留FAIL；单浏览器稳态3、组合组四窗口超标，完整SLO尚未完成。完整错误计数、原请求关联、诊断边界与大任务backfill已修复；完整门禁和合成provider不等于完整交付。 见[最新执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-19-补充实施证据修复与完整范围复验)。真实设备/provider/IaaS/公网/长稳/签名与远端Actions分列；未提交、推送、部署或修改日用实例。

## 独立本地安装

源码根目录先执行 `pnpm install --frozen-lockfile` 与 `pnpm build`。新 Gateway 使用专用目录，不能指向旧个人数据库。运行 `pnpm exec tsx scripts/execution-admin.ts --help` 查看初始化入口；私有输入必须用绝对路径、权限 0600，指定新的 `home` 与独立 `authority_home`、tenant/actor/device、HTTPS localhost origin、Node/openssl 路径及已构建 `apps/web/dist/execution`。`init` 只创建新环境，不启动服务、不读取日用配置。

初始化返回私有 Gateway 配置和一次性 Surface 登记文件的位置。用 `node apps/gateway/dist/index.js --execution-config /absolute/private/config.json` 启动独立 TLS 服务；配置中的 `web_root` 指向构建结果。浏览器打开配置 origin 下的 `/execution/?tenant=<tenant-id>`，在本人设备登记通行密钥并登录。OIDC 部署需明确 issuer/client/audience/JWKS 配置；已有登录凭据可读不等于允许消费 Provider。

Node、平台原生依赖及制品须匹配 OS/CPU/ABI。查看 `node /absolute/host/dist/main.js --help` 与 [Host 说明](../apps/agent-host/README.md)。发行候选使用 `pnpm exec tsx scripts/build-agent-host.ts /absolute/new/output`，测试公钥签名只验证本地发行链。Windows/Linux 需要在对应 OS 构建和验证，不能复制 Mac 原生包宣称支持。

## 配对、探针与批准

Host 使用专用 private HOME、enrollment key、mTLS 客户端证书、可信 Gateway 签名公钥，和明确的实例控制域。使用 `pair` / `poll-pairing` 与 Surface 的配对页核对代码和指纹，取得节点 ID 和证书。Device、Host 与原有 Owner token 不混用。

在“节点与 Agent”开始该节点的能力探针，再在专用 Host 环境执行 `anyvia-host probe /absolute/private/config.json`。它校验固定原生 executable 摘要，初始化控制协议并通过节点证书上传报告，不提交模型任务。报告只声明当前实际实现的 `owned-runtime`；不以初始化成功证明 provider 账号、隐式来源追踪、金额硬上限或系统强隔离。探针应在接收业务任务前运行，不能接管用户日用实例。

检查报告中的 provider、账号控制主体、connector revision、checkout、文件摘要和支持操作，再明确批准。当前报告会给出 `manifest_digest`，Host `transport.hello.manifest_digest` 必须使用相同值。选定实例必须匹配报告中的 checkout；输入一个 `capability_verified` 字段不能替代 Host 报告。初始客户端字段改动、过期报告与旧 nonce 会拒绝。

通过安装器注册唯一当前用户服务前，检查 private config、固定 Node digest 与兼容 schema。安装/升级操作保留 runtime、journal 和工作区。`drain` 停止新准入；`status` 核对未知集合；`uninstall` 保留数据。不要删 writer.lock 来假定旧进程已退出。

## 提问、续问与队列

在执行配置表单明确成员、节点池、provider、执行信任域与计费路线，再授予具体 `agent.invoke`、`node.use`、`workspace.write`、需要时的 `session.append` / `account.delegate`。默认工作区是隔离 checkout；当前普通配置不能强制原生内部金额上限，勾选硬金额要求会拒绝。

新任务可指定节点/实例/checkout，或让确定性调度器选址。`waiting_prerequisite` 表示尚未准备工作区或 VM，没有完整 native attempt；`session_created` 表示 create 已有证据，append 仍须独立授权；`running` 表示匹配原生 turn 已接受。执行完成和费用确认分开。未知结果保留原 ID、会话、费用风险及工作区责任，不显示普通“重试”按钮。

续问保留原节点、实例、checkout 和 session；本轮费用上限和六项资源声明在提交前明确填写，待发送内容冻结到原请求ID。节点睡眠时等待原节点恢复。明确本轮收件人，包含当前会话的必要控制成员；私有来源必须允许向这些成员及执行域披露。读取权和披露权分别检查，历史设备私有内容不会因新登录自动公开。

任务树用 root ID 与 predecessor IDs 建立依赖。默认上限为 64 项、128 条边、深度 16、并行 fan-out 8；前驱 unknown 不推进后继，来源披露范围继续约束后继。Actor、space、tenant、root 与原 grant 都是限额约束，同一 charge identity 只计一次实际费用。

## 审批、共享和产物

审批页展示真实原生 request/revision、参数、选项和期限。只有对应本人当前强认证会话可决定；文字“我已同意”不会成为批准。永久选项不可提升一次许可。“决定已记录”与“原生已确认”分别展示。原生请求取消或变更后，旧卡片应停止生效。

共享需选择历史、产物、追加与未来轮次。后续输入和结果仍受累积来源范围约束；撤销会使旧投影失效并重新建立快照。当前列表有界展示最近 1000 项，历史页继续按稳定 cursor 分页。快照必须在所有授权页完整后替换，分页期间撤权会拒绝后续页。

“恢复与运维”提供来源许可、vault 锁定/解锁/轮换、本人及已授权组织/空间额度、托管资源和工作区操作。准备 checkout 与导出 patch 都保留原 PersonalDispatch 身份。patch 先暂存、按块校验、再提交为产物；没有可靠排他协议时不会自动回写原目录。

## 托管、恢复与真实验收

托管账户仅列出已配置且有当前创建许可的账号。用户明确 region/specification、期限、费用预留与独立 cleanup service；Create、HardStop、Delete 各保留独立 ID。readiness 需要 VM observation、配对指纹、当前 manifest 和隔离 checkout，不把云 API accepted 当作已就绪或已止费。

退出、锁 vault 或执行额度耗尽，不取消受限清理义务。停止、卷处理、凭据清理和费用核对分别记录。迟到费用保持原 charge ID，一次入账；缺费用证据仍显示待核。真实 IAM、独立 TTL、资源故障与实际云清理验收以执行记录中的未完成项为准。

恢复、迁移、切回和发行回滚见 [运维与恢复指南](multi-device-cloud-operations.md)。旧备份必须取得当前独立撤权/删除水位；新登录、根或 grant 不能复活旧内容或原生副作用。

真实验证入口为 `scripts/test-multi-device-real.ts --help`。需要当次明确的真实账号、设备、目标及付费额度授权和私有测试会话，不能把示例或本地 fixture 当作授权。当前真实路径未运行，72 小时与月度可用性没有观察证据；脚本不会自动选账号、刷新真实会话或替用户决定原生审批。


## 当前候选的实际支持范围

下表区分代码入口与已取得的证据。本候选尚未完整验收，不能据此直接上生产。

| 能力 | macOS | Linux | Windows |
| --- | --- | --- | --- |
| Host 出站控制、持久 journal、原链 create/append | 本地 TLS + 合成进程通过 | 实际Linux内核+合成Codex协议/Unix broker通过；系统服务及真实账号待验 | 源码入口；真实 Host 待验 |
| 原生 Codex 控制 | 本地官方 CLI/合成协议证据；真实账号未验 | 实际隔离进程+协议fixture通过，真实CLI/账号待验 | 未运行 |
| 原生 OpenCode 1.18.35 控制 | 本地官方 CLI + 本地合成模型通过；真实账号未验 | 未运行 | 未运行 |
| ACP | 合同及合成端口；不支持 append 的端口明确拒绝 | 未运行 | 未运行 |
| 当前用户 Host 安装、drain、升级与卸载 | 最终候选独立launchd服务四项已通过 | 专用 systemd 宿主未验 | 专用 Windows 宿主未验 |
| 平台签名/公证 | 验证代码；正式签名未运行 | 验证代码；正式发行未运行 | 验证代码；正式 Authenticode 未运行 |
| 任务 UID、CPU/RAM/GPU/磁盘/带宽强制隔离 | 尚无强隔离证明；owned-runtime 不满足硬保证 | 本地Linux容器已验UID、CPU/RAM/pids、有限任务盘、Landlock及namespace+Unix broker；真实VM/GPU/完整带宽/旧writer证明未验 | 尚无专用 Host 证明 |
| native 费用硬上限 | 缺真实内部调用与费用强制证据时拒绝 | 同左 | 同左 |
| Chromium Web 产品流程 | 本机 HTTPS 走查证据 | 浏览器适配源码 | 浏览器适配源码 |

`probe` 与 `run` 共用同一 `writer.lock`，须先停止并核对本安装的 Host 服务，再做探测。探测只进行初始化及能力读取，不发模型任务。遗留锁不能只凭 PID 不存在自行删除；保全 journal 与旧 runtime 证据后按恢复指南核对。

本地等价回归入口：

```sh
pnpm build:packages
pnpm test:multi-device --output /absolute/new/evidence --seed 20261013 --timeout-seconds 600 --postgres
```

该入口只运行合成协议/领域与本机 PG 的明确向量。它不会将真实账号、三 OS 服务、公网、IaaS、完整 SLO 或 72 小时长稳记为通过。完整负载另用 `scripts/test-multi-device-load.ts --help`；真实测试的授权、范围、稳定原请求与中断恢复见 `scripts/test-multi-device-real.ts --help`。

任务表单的“任务资源声明”可填写CPU、内存、GPU、进程、磁盘和网络声明；固定Linux runtime需能容纳其已批准配置。资源不兼容会在placement与原L3明确拒绝。金额预留、OS局部边界、完整硬资源与外部费用证据分别展示，不能把个人运行目录当完整强隔离。

## 2026-10-14 当前本地候选

任务列表保留全部任务，可滚动或展开完整列表；新任务显示在列表前面。选择固定目标、节点或详情时核对完整节点目录，自动任务列表读取所需配置、本人审批和本人来源元数据。上传／收集个人产物后选中新提交版本，仍可手动核对旧不可变版本。未知费用保持待核，不把旧记录缺失估算当零费。账号或权限变化时重新核对投影和来源，尚无完整验收时不会显示发布／正式签名成功。

当前 main 已通过公共完整门禁和适用本地平台、安装、迁移、HA 与合成产品流程检查；基础及实际同步备库完整负载已通过；100浏览器参与的两组完整负载性能仍失败，不能称完整本地交付。真实三 OS／第二 provider／公网／IaaS／72 小时和正式发布均不由本地模拟抵扣。精确结果和当前候选限制见[同一执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-14-当前-main-本地续作公共门禁通过完整组合性能仍-fail)。

2026-10-15 历史复验：固定图只读往返修复和 47 个真实 PG 向量通过；该轮两浏览器仍 FAIL，组合覆盖不足。该轮数值不作为本轮结论，原始结果仍保留在[执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-15-同步提交与准入分离对照及只读往返修复)。

2026-10-16 历史轮次（E3）：三项局部性能试验经完整负载反证后撤回；保留等待分项诊断、同 PG 时钟测试参照及撤权观测收尾修正。当前四组均 11000 tasks／220000 ACK，两浏览器各 11000 原生 Paint，组合故障／重连／撤权／同步全表收敛已覆盖，但仅同步组本地 SLO 通过，普通主库故障及两浏览器仍 FAIL。完整公共 gate、94 Node／47 PG 等本地检查通过；Actions 预算及真实外部验收独立记录。详细逐窗口结果见[最新执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-16-浏览器等待分解与完整负载复验)。本轮没有提交、推送、部署或修改日用服务。

## 2026-10-19 原请求、调度与当前本地流程

提交前固定client_request_id、tenant与本轮输入；超时、断开或COMMIT_UNKNOWN时保留原值。用授权范围内的任务详情/原ID映射只读核对，继续显示原失败、耗时与费用风险。迟到提交不能抹去原超时，不创建新ID重发create、append或云资源操作。native unknown仍保留session、checkout、fence与费用预留；lookup=null不是未执行证明。

大任务等待满五分钟后，按当前批准池、账号、能力、grant、deadline与依赖判断其能否在空闲节点运行，再保护backfill。当前资源/checkout占用不能把该任务漏出保护集合；未老化、超容量、已过期或未批准的目标不阻塞小任务。实际placement仍由原子资源/预算/checkout事务决定。

实际Git patch产出和上传之间插入的tracked/untracked人工修改已验证保留。没有所有写者共同的原子排他协议时只交付patch；共享原目录的硬无损并发要求明确拒绝。产物按有界分块与原摘要保存，不自动解压到工作区。对象写成但DB失败时不可见，原upload可恢复为唯一artifact，过期孤儿单独清理。

本轮macOS test-key Host包、唯一当前用户服务实际安装、零TCP listener、drain、升级/卸载保留数据已测；Apple core、Android构建/测试/lint与实际Linux内核边界各有本地证据。桌面DMG先前因官方Node校验文件TLS下载失败阻断；10-19续作通过现有代理和正常HTTPS校验重建，新本地ad-hoc包的32项隔离安装走查通过。Windows/Linux系统服务、正式签名仍需对应专用宿主与授权。

复现/证据读取见[运维指南](multi-device-cloud-operations.md#2026-10-19-负载证据与有界诊断)。完整A01–A31子场景、当前制品绑定与限制均链接在[同一执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-19-补充实施证据修复与完整范围复验)；测试数量不代表真实外部条件通过。

## 2026-10-19 本地续作终态

当前已修复排队WSS心跳在撤销后校验时的无上下文错误；只凭原事务确认的新epoch退休旧连接，不续租、不重发effect。缺失节点、未来epoch与未知错误仍失败。两非浏览器正式拓扑控制错误0；各11000原任务和220000持久ACK齐，但SLO仍超标。两浏览器提前终止，未执行的后续窗口仍NOT_RUN；完整本地目标未完成。

新本地DMG已从官网校验Node包，并完成只读挂载、复制、脱离挂载、无Node PATH启动和删除应用保留状态的32项走查。仅本地ad-hoc签名；正式签名、公证和发布未执行。原资源和阈值保持，没有提交、推送、部署或修改日用实例。

当前证据、实际制品和逐窗口失败见[执行记录](review/2026-10-12-multi-device-cloud-execution.md#local-continuation-20261019)。旧日期的通过与旧完整Paint不覆盖当前失败。

### 2026-10-19 当前本地状态

心跳退休和可信本地桌面构建保持通过；新增局部修复减少调度租约往返并移除Hub跨租户投递屏障。当前冻结候选四拓扑仍FAIL，两浏览器在首稳态后因覆盖不足退出；这些改进尚不构成完整SLO交付。完整14项本地门、当前桌面包32项隔离验证通过，未更新日用安装、未提交/推送/部署。[本轮证据与限制](/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/slo-chain-20261019T034439Z-743d46/REPORT.md)。
