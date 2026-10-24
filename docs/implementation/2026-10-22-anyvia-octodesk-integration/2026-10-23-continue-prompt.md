# 新会话续做 Prompt（唯一版本）

> 2026-10-25 收拢公开投影：个人路径、实机地址及已知运行身份使用占位名。原始字节与原有哈希记录保留在同机受限恢复包；本投影不改变历史验收结论。继续执行前读取本机 `artifacts/local-consolidation-20261025/runtime-map.private.json`，禁止把占位名当真实授权对象。

以下正文直接复制到新的 Anyvia 项目会话：

---

继续实施当前 Anyvia 仓库的完整 Anyvia↔OctoDesk 接入。上个会话按用户要求停止新增并交接；这是执行任务，不能只重新出方案、重复研究或做完一个helper就结束。

先完整读取当前适用 AGENTS/架构/CONTRIBUTING，并读：
1. `docs/plan/2026-10-22-octodesk-full-integration/00-INTEGRATION-CONTRACT.md`、`01-PROTOCOL-RESEARCH.md`、`10-ANYVIA-PLAN.md` 及其调查/peer合同；
2. `docs/implementation/2026-10-22-anyvia-octodesk-integration/2026-10-23-handoff-gap-audit.md`（最新缺口核查，优先于旧追加快照）；
3. 同目录 `2026-10-23-source10-pairing.md`、`2026-10-23-namespace-and-auth-recovery.md`、`review-closure.md`、`acceptance-ledger.json`；
4. `artifacts/anyvia-octodesk-integration/baseline/` 最新完整 manifest、原 `2026-10-22T05-50-19.916Z/pairing-*.log` 和 `peer/*/intake.json`；再读本仓白名单副本 `artifacts/anyvia-octodesk-integration/peer/handoff-20261023-final/NEXT-SESSION-PROMPT.md` 及 `peer/handoff-20261023-r135/manifest.json`。Native final Prompt仅用于理解对端交接和精确缺口，不是授权本会话修改Native仓库或代其执行。缺项先按本机实际路径只读寻找，不凭旧记忆发明合同。

实际起点：HEAD/main `a65fa427a30db2ee1cbe73aeccf8351178062de1`，大量已有dirty须全部保留，上轮检查暂存diff为空；重新核实并捕获新baseline，不能reset/clean/stash/覆盖候选或批量提交他人改动。只修改Anyvia，不改OctoDesk源码/DB/key，不共享node_modules/liveDB/native输出。固定项目Node22.23.4-anyvia-ipc2（`scripts/r6-isolated.py`选取）/pnpm11.20.0；SDK/native binary分别锁版，不全仓升级。源码、构建、安装、真机、模型、联合、长稳分列，不相互冒充。

当前整体仍 IN_PROGRESS：J01–J22/P01–P08全部30项NOT_RUN，本接入真实Native/模型调用0，72h未开始；本仓产品工程仍缺，不能报告IMPLEMENTED_PENDING_JOINT_ACCEPTANCE或INTEGRATION_ACCEPTED。已冻结合同1.19.0-candidate.1/SDK31实际tar不可覆盖；当前工作区新增Host公开文件/Owner API及Unicode修复还未封新tar。最新限定7文件24测试、根+示例+Web类型、lint通过，不是full gate/安装/联合通过。

立即从具体断点继续：
- Source10的Original pairing saga目前只有intent/proposed和prepare；Owner仅能准备/下载文件。Host已有本机补签、Native批准文件导入、公开locator读取和私有profile生成。补齐Owner completion导入、durable恢复列表/查询、原scope及双方签名复核、真实Host probe、目录approve/activateProfile与Original intents.register，保持同一connection/target/native IDs；各跨库步骤先持久intent、幂等调用、查询证据，再confirmed。不要把待验证profile或已接受回执显示成执行成功。
- 已批准Native回执可在invite到期后导入，必须验证Native签名approvedAt确在原invite有效期内，同时当前原grant/身份/恢复水位仍有效；不要延长invite或重发新operation规避unknown。
- opaque slash ID的P2已修。Unicode长度在builder与canonical helper已改为协议字符计数，129非BMP的两项原FAIL保留、作者回归通过，尚需有限独立复评；新Host文件/BFF/UI也未独立review。不要再把合法Native opaque ID当Host identifier。
- 修限定Windows检查脚本的PowerShell5 stderr收集：原普通symlink fixture EPERM已复现；管理员桥审计542f18a06b14446688f17636208535bb的首轮因NativeCommandError失去可靠结果。先读审计/日志，使用新日志名与真实退出码复验，不重装桥、不绕检查。当前没有遗留本任务测试进程。

调整推进顺序，持续完成全部必要工程：先打通普通UI→原授权→Host补签→Native原用户批准→Gateway入账→真实signed probe→激活→原生ID一致的只读查询及有界真实任务/终态这条纵向链，再沿它补齐所有A包。真实workspace/agent/model IDs必须来自Native原对象，不以Memory-only profile或假对象替代。A2A façade和Schedules领域类虽存在，普通生产Runtime尚未组合；必须接真实HTTP/JSON-RPC、原鉴权/命令服务与运行worker。随后完成task/session/plan/loop全控制、Schedules全UI/transfer、原生审批handler/产物/费用、Memory双向全生命周期与实际engine注入/遗忘旧context、Source原审批和durable nonce/lossless compiler、14类敏感动作的双方强认证证据、scoped Memory与现代MCP Tasks、旧provider回归、Web/桌面/手机与安装升级/恢复/卸载。Native14保持默认拒绝直到真实能力完成，不改optional/unsupported来通过。阶段是顺序，不是停工点；等待peer时继续全部独立工程。

已有授权继续有效：可用本机和MacBookPro的既有DeepSeek、隔离workspace，Mini承载独立Recovery，观察窗口现在可开始；账号凭据从原授权会话安全取用，禁止写入仓库/日志。后续明确限制为两仓/联合/soak合计最多128模型尝试和1,000,000 input+output+thinking tokens，重试计入、unknown保留占用，使用同一durable额度账本，最终provider边界有证据后才调用。禁止真实收件人/购物和无界模型调用，不擅自安装守护。

已授权必要协作：Native已从原聊天`01a16226-f05c-7653-a875-7e5a2cc3cd9e`交接到新续做会话`NATIVE_CHAT_ID`，其主动通告工作位置仍为`C:\Users\LOCAL_USER\.codex\worktrees\anyvia-native-completion\OctoDesk`、r136/SDK31；provider聊天仍为`PROVIDER_CHAT_ID`。先查最新状态并协调文件与构建窗口；不要求已结束的旧Native会话恢复实施，也不在本会话写其worktree。保留provider私有Gateway/ingress/tunnel；旧PID17916/19432/59228必须核启动时间，不能盲停。Mini Recovery最后位置`https://RECOVERY_LAN_HOST:18445`，candidate9只有Source4旧实测，当前Source10须重新验证。远程前读本机机器互联指南。

Native最终交接已收齐并只读核验：本仓 `peer/handoff-20261023-final/NEXT-SESSION-PROMPT.md` SHA256为 `17788238a04cf3a41936ede9a288f13536bd61275d117b2954d8b274bbaa2104`，final manifest为 `6cc2eb255ff12298e346733476b824bc7bcb6d26c6594950a5587d0af8c49f01`；r135 manifest为 `c6a3f9f061240639f498e3279876da34507a122dcc284d7fd24c6e27fdb59f22`。这些路径的完整前缀为 `artifacts/anyvia-octodesk-integration/`。r135归档内旧Prompt不是Native最新入口。对端状态仍INCOMPLETE_ENGINEERING_HANDOFF_NOT_ACCEPTED；作者静态/限定测试不能替代安装/联合验收，实际GUI仍r125/build24，build26预算FAIL、r135尚未构建/真实GUI等限制必须保留。不要因收到最终交接就提升本仓或整体状态，也不要向已交接旧聊天发送无界继续实施要求。

把新增合同变化合并成可消费增量，正常生成/独立安装/向量/peer兼容后封新私有候选，manifest全部真实计算，不覆盖SDK31。不在完整gate期间改源或交错重建共享产物。保留gate41 FAIL、gate44混合源码中断、管理员wrapper失败、全部既有full SLO FAIL，查明对当前负载影响，不改阈值/缩分母。稳定候选执行全部required gates及真正官方A2A/MCP客户端到Native的联合runner。

最后满足3完整客户端、2Native节点、每workspace20启用schedules、8排队/运行任务和规定SLO，核健康/隔离/停止开关/费用资源阈值后跑可恢复的真实72h混合soak；假时钟和短测不能代替。条件不足时记录精确BLOCKED并完成其他所有工程，不编造时长。交付可安装制品、版本能力manifest、迁移恢复回滚手册、联调指南和证据矩阵；全部必需项关闭才INTEGRATION_ACCEPTED，本仓确已全实现而仅剩外部条件才IMPLEMENTED_PENDING_JOINT_ACCEPTANCE。现在重新核实当前状态，从上述断点执行，不从头重建已有成果。
