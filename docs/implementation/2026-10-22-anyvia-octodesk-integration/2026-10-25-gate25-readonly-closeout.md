# gate25 与原连接只读链收口记录

> 2026-10-25 收拢公开投影：个人路径、实机地址及已知运行身份使用占位名。原始字节与原有哈希记录保留在同机受限恢复包；本投影不改变历史验收结论。继续执行前读取本机 `artifacts/local-consolidation-20261025/runtime-map.private.json`，禁止把占位名当真实授权对象。

事实日期：2026-10-25，Asia/Shanghai。本轮按用户要求仅收口 gate25 和同一连接的真实只读链，不新增 SDK45 / Source17 工程。总体仍为 `IN_PROGRESS`；J01–J22 / P01–P08 的完整验收均为 `NOT_RUN`，原生任务执行与模型调用均为 0，72h 为 `NOT_STARTED`。

本页后面的带时间记录保留其当时状态。唯一最新续做入口为 [一次有界真实任务 Prompt](2026-10-25-ONE-BOUNDED-TASK-CONTINUE.md)，历史缺口核查、失败日志和冻结候选均保留。

最终结果：**gate25 PASS；真实只读链 BLOCKED_NATIVE_APPROVAL_INVITE_EXPIRED。** 新 child 已有普通 Owner 原授权和实际 Host 补签，Native 原目录与邀请均核验过，但本机批准提交返回邀请到期，没有有效签名批准。signed probe / 激活尚未发生；没有为了继续推进而延期、重发或放宽检查。

## 已完成的本地完整门禁

gate25 于 2026-10-24 22:58:59–23:54:13 完整退出 0，`sourceDrift=[]`，没有在门禁期间改源码或交错重建。管理员桥审计 `7f4aedae4faf494aa7930f8926df0bae`，`TimedOut=false`，stderr 为空。使用项目固定 Node 22.23.4-anyvia-ipc2 / pnpm 11.20.0。

| 实际检查 | 结果 |
| --- | --- |
| Node | 556 文件 / 3557 PASS；原有 15 文件 / 30 条件 skip 保留 |
| tooling | 5 文件 / 333 PASS |
| smoke | 2 文件 / 7 PASS |
| native C | 8 文件 / 10 PASS |
| Chromium | 48 文件 / 199 PASS |
| test-inbox E2E | PASS，`side_effect_allowed=false` |

该结果是本仓本地完整检查，不是 OctoDesk 产品安装、真实联合调用、SLO 或 72h 验收。gate41 FAIL、gate44 混合源码中断、原管理员 wrapper 失败及既有完整 SLO FAIL 均保留，不改变分母、认证、阈值或未知状态。

证据根目录为 `artifacts/anyvia-octodesk-integration/baseline/2026-10-23T14-08-21.948Z/`，下文简称 B：

- `B/completion-sdk44-gate-full-25.log`：`f25eaef4b151be0e5ac4ddad695b96f96785bc8d52746d014512e161ba2bc162`。
- `B/completion-sdk44-gate-full-25-receipt.json`：`5de9992932e7dcf24f8b03c5afab09fbbafabe09029b1db29078f162a0570434`。
- `B/sdk44-gate25-admin-receipt.json`：`bcc72c4b5ee75980768c947d24d89f86db18adcdbbeaa1cc16f20db418f3ba95`。
- `B/sdk44-pairing-recovery-gate25-validation.json`：`29bb7555a6cf4fd94694792c2c3fd347ab005072802f1610884444cc4b8e98c2`。核对实际门禁、Mac 源包的全部 6204 文件与当前源码、构建日志和冻结 tar；没有封新 SDK。

## 原身份恢复修复及同机安装

实际发现并修复：正常重启后 Vault generation 前进，原身份和 Recovery 水位仍有效，但原邀请的签名封禁导入误用旧 generation；随后外层 Execution commit 中的嵌套身份读取也触发错误。当前恢复仅允许同 owner / tenant / actor / device / node / authority / restriction 的历史父记录，导入新的负事实使用当前边界。历史授权没有变成执行权；completion、最终 Original 授权检查、未知 child 保留及同一父记录唯一 child 约束不变。过期和未过期父授权、恢复后身份重链、未知结果及权限变化拒绝的实际回归覆盖在 gate25 内。

限定回归为 5 文件 / 37 PASS；Owner Chromium 为 11 PASS；根、示例、Web 类型及 lint 均通过。最初两轮回归 FAIL、lint 首轮 unused clock FAIL 和首轮浏览器路径缺失 FAIL 保留。有限独立静态复核未发现新增确定 P1/P2，不能替代独立动态验收。

Mac 代码目录：`/Users/LOCAL_USER/WorkSpace/Anyvia-integration-20261024-sdk44-pairing-recovery-r1`。正常 frozen install / build / types / 限定 5 文件 25 项分别退出 0，源码无漂移。公开构建摄入见 `B/mbp-sdk44-pairing-recovery-build-2/intake.json`，SHA `974a180df57a21056eb0489f342502f0ac00a1cc139840b058fcfe0566816b1f`。

gate25 后正常停止原 Gateway 66905 / Host 69546；核对其启动时间和 argv，不盲停旧 PID。三个数据库在 Mac 原目录停机备份、完整性检查均 ok，没有复制数据库、密钥、依赖或 native 输出到本仓。保持原 private home、Host 身份、证书、配置和密文，原 `personal_objects` 密文字节一致。

新 Gateway 63159 于 2026-10-24 23:56:40 前台 SSH 启动；新 Host 63526 的启动回执时间为 23:57:05。Source 实际版本 16、Owner HTTP 200；Host 仍为 setup-only，尚未凭未验证 profile 宣称已连接 Native。公开启动回执分别为 `B/mbp-sdk44-pairing-recovery-build-2/gateway-start.json`（`ad03fab6bda3671d4f45bd6311dd3e2dfd684919ac2f0c30b0af549f55552e68`）和 `host-start.json`（`b8f80f0320ce1159fe4a9bae297169796f29788362745e225e9052566d62c975`）。启动回执描述的是启动时刻，不能替代后续当前状态查询。

原私有 home 仍在 `/Users/LOCAL_USER/WorkSpace/Anyvia-integration-20261023-sdk32/artifacts/anyvia-octodesk-integration/` 下的 `ordinary-gateway-sdk32` 与 `ordinary-host-sdk32`，旧名字不能解释成实际版本仍为 SDK32。

## 00:05 普通 Owner 的实际恢复结果

用户完成原凭据登录、Vault 解锁及系统本人验证后，普通 Owner 页面刷新同一身份链接，Recovery 水位为 11。原敏感命令认证器 MBP-Test 保留，没有重建资料库、认证器或 Host。

先查询同一原记录，确认此前未知的封禁导入尚未入账，再导入原 Host 已核验的同一 Native 签名文件。UI 实际显示“原邀请已由 OctoDesk 封禁”，fence `PARENT_SIGNED_FENCE_ID`；旧授权、邀请有效期与历史均保留。公开导入文件 `B/host-disposition-b28075-r439-1.json` 的 SHA 为 `fc0121d551834dc5e74cbed59d6be50c2721db5e0a094c72d7d9f4b74da48d4e`。

同一原邀请 `PARENT_INVITE_ID`，连接 `CONNECTION_ID`，target/workspace `WORKSPACE_ID`，Native `NATIVE_INSTANCE_ID`，Host `HOST_ID`。以上没有更换 ID。

恢复模板实际为 `connection.probe`、`connection.health`、`connection.discovery`、`connection.modelRoute`、`operation.get`、`task.get`、`task.list`、`usage.get` 共 8 项，只读 1 小时 / 最多 16 次 / 费用 0，没有模型接收者、任务执行或 Source 权限。新授权尚未提交，已在页面范围就绪时请求用户具体确认。浏览器规则对创建新的安全访问要求当次确认；一般自主推进授权不能代替该确认。

截图 `B/owner-gate25-recovery-same-scope-confirmation-1.png` 的 SHA 为 `860618a2d4ffd8e12564f5b655be492d9f30578a30b1e70eb326bdbfc8abee85`。这证明负事实入账和待确认范围，不能当成 Native 批准、signed probe、激活或任务执行成功。

## 00:16–00:19 本人确认后的真实 child 与 Host 补签

本人已回复“确认创建这份只读授权”，随后完成原系统本人验证并留在连接页。本轮不再重复询问只读范围。普通 UI 已提交同范围恢复、持久化唯一 child `CHILD_INVITE_ID`，新 grant `READONLY_GRANT_ID`，仍关联原 b28075 记录且保留同 connection/target/Native/Host。grant 到期 2026-10-25 01:16:08，invite 到期 00:26:11；8 操作 /16次 /费用0 /receivers=[] 不变。

实际下载 `B/owner-setup-302e381b-gate25-1.json`，2734 bytes，SHA `7d5c369fe1b91149049e05fafa4f546d47b05fb7c9bbc3345e43ade80d2ae60b`；截图为 `B/owner-gate25-child-grant-created-1.png`。Owner 此时显示“等待 Native 批准”，不表示已经激活。

原 Host 产品 `connect-octodesk` mode1 首轮输入的是带 `health/publicHandshake/sourceManifestSha256` 的公开导出封套，严格 8 字段 decoder 在产生 invitation 前拒绝，exit1 保留。重新启动同产品查询列表仍只有原 fenced 记录，未出现该 child 的半成品。将同一已摄入 Native 导出内完整 8 字段 health 按原值投影为公开输入（没有改值/源码/校验），`B/native-health-r439-host-input-1.json` SHA `cfcc4cd59bcfd783bd69664d498df51a86cb8afa7ffba244a6e67a77769de346`；其原封套 SHA 仍为 `802ba840144d449cacd02011b9e1439f4cfdf13388635eca67f2260c44a7551d`。

同一 child 和 Owner 文件再次输入后实际 Host wizard exit0，生成原 Host 双签 invitation：`B/host-invite-302e381b-gate25-1.json` SHA `c27c1919c8b00f1a410cb254d51178969700256ba9660fa72ae0238b2bbd4b4b`。Mac 原公开路径为 `<Hosthome>/integration-pairings/0d74ad2eac91a3ed0543982cb7b4482e553454ea1e9eb79dfe6bce2650daa904/invite.json`。已通知当前 Native 聊天在新邀请就绪后才触发 fresh picker；尚未收到实际 Native approval，不先生成或宣称成功 profile/probe。

## 00:27 本轮确定阻断与收口

Native 于00:19:42通过原按钮打开一次 fresh picker，本人实际选择原目录；新 context `NATIVE_SELECTION_CONTEXT_ID` 到00:30:52有效。Native 导出原 manifest 后核验同一邀请成功。新 manifest raw SHA `039974d5154599202fa252541950df3aa1999c887d7b091d2d6b343ed1f820cf` 与旧 raw 不同，原因是 JSON 键序；双方分别核对全部解析字段相等，原协议 canonical digest仍 `sha256:e1b9f792f1016151cdbc4bc761d336baa41d7ac9d782385531557a33e3d0ea73`。没有改 canonical、放松协议或删掉首轮 raw 比较差异。

本人随后回复“Native已批准，Owner已验证”，Owner 原系统验证确已刷新。但不能用操作答复替代原生回执：Native 于 **2026-10-25 00:27:38** 原 UI / 原记录实查，原批准调用明确返回 **`INVITE_EXPIRED`**；指纹复选框已经勾选，页面有“恢复上次配对结果”。Native approvals / connections / acceptedPairingOperations / integration_pair ownerConfirmations / providerAttempts全部 **0**，无可导出的签名approval。00:27:06的到期后观察同样为0；没有已在有效期内批准、仅导出稍晚的回执。

上述两份公开 JSON 分别 SHA `d2decdb77a1402b359bb5f182e21a5d6b0c3c39679442833ddea0654c4e8ade3` 和 `be9a1e315d47cb2afa51d3c90970c55e2df3fa55d55b90197d44bfffe6a39e98`，已逐字节摄入 `peer/native-readonly-expired-302e381b-r439-v1/`，本仓 manifest `ade8460c5756e0b5ac2f364006a9f1e29fa06e2dca2a4afb7084c8946e653456`、intake `c8a92135ba42097c02a78dfa86f17b939808f854fbad44091026ae9826375608`。

Native 又封了完整8payload公开包，本仓独立逐SHA摄入 `artifacts/anyvia-octodesk-integration/peer/native-linked-readonly-r439-final-v1/`，manifest **`410c95634a3e5b54c176feb30e52eb1d73d64753e11cbde5b2f0c7a9bc540df0`**、intake **`f496158e956a8d898966121ec497fbb399210ee91ad04c0f581f13654c56962f`**。包含 fresh manifest、原picker/邀请核验控制结果、Host签invite、两份到期与本人操作后观察、source/index保全和说明。Root还独立核新 manifest 全部解析字段等于原 Host 已验 `publicManifest`。只证明公开文件摄入、实际原 UI 核验/到期阻断；不是签名批准或签名socket探测。

Host mode2已在公开approval路径输入提示处Ctrl-C退出，实际exit1（中断被产品统一失败包装捕获），没有导入approval或创建profile/credential，没有Native探测或任务。最后按PID/启动时间核验 Gateway63159/23:56:40、setup-only Host63526/23:57:05仍运行。没有新模型调用，没有遗留本任务的配对测试/向导进程；原前台服务按原授权保留。

收口后Native作者补报一项具体UX缺口：预览对象已有expiresAt，原Native页面只展示maxGrantExpiresAt，批准按钮没有短邀请到期的解释/禁用。因此1小时授权上限与10分钟邀请批准期限容易混淆。该报告来自对端源码核查，Root尚未独立复核，本轮未修改Native；已列入唯一Prompt的下一次本人窗口前最小修复。应区分并展示这两个期限，保留原后端到期拒绝及原恢复记录；不调整安全TTL来补偿页面缺口。

当前child302e、父b28075、所有connection/target/Native/Host ID与Native原UI pending UUID全部保留。该child的signed disposition **尚未生成**。下次先查原恢复结果；若仍确无批准，须Native原产品对该child出具签名封禁负事实，才能沿现有唯一child链恢复，不从已关联的父记录造旁支，也不能用新operation规避unknown。grant到01:16:08前可能仍active，按原规则处理；不为重发而改库、暗中撤销或延长期限。

本轮限定目标已得到真实结果或确定阻断，故停止继续新增。推荐换新会话按唯一Prompt专门完成一次有界任务；只读恢复是它的必要前置。完整接入仍IN_PROGRESS，30项完整J/P仍NOT_RUN，真实任务/模型0、72h NOT_STARTED。

## 后续所需的人操作与工程边界

本轮所需本人答复已经收到，**现在无需继续操作已到期邀请或刷新UV**。下一会话仅在全部前置准备完成后集中安排：必要时原Token登录/原口令解锁；确切新grant提交前的范围确认；新Host补签邀请就绪后的原Native目录选择、指纹核对和本机批准；待公开批准文件就绪后才刷新一次Owner登录用于导入。不得重新登记资料库/认证器或重批原Host。真实任务若还需未使用campaign主体迁移及任务权限确认，放在任务文件和范围就绪后集中列明。

协作流程调整为先准备严格health packet、全部窗口/文件/命令并确认本人可以连续完成这一组步骤，随后才创建10分钟invite；创建后只做目录核对→Native原批准→签名回执。保持原认证TTL，不用延长或降级来补偿协作等待。

拿到实际 Native 批准后才可按顺序执行：Host 公共 locator 定位及双签复核、原 Owner completion 入账、同 socket 的真实 signed probe、原目录批准 / activateProfile / Original register、同 Native ID 的只读查询。待验证 profile 和已收回执都不能显示为已执行。

Native 实际窗口为 r439 / schema178 / SDK44，PID61136，原 profile 与 key/account/fence 不变；原窗口截至 2026-10-25 03:53:06。不能重跑旧 177→178 的一次性启动 wrapper。Native 普通 build FAIL40 保留；其组件通过与实际联合结果分别记录。后续一次有界任务还需要当前任务范围原授权、Native 原批准，以及最终 provider body / retry / fallback 与同一 durable 预算账本的真实接线证据。只读 grant 不授予任务或模型调用权限。

整个接入两仓 / 联合 / soak 合计最多 128 次模型尝试、1,000,000 input+output+thinking tokens；重试计入、unknown 保留占用。Native 当前 campaign 主体迁移和 cloud 最终调用边界尚有缺口，保持 Native14 默认拒绝。禁止真实收件人、购物、无界调用及擅装守护。下一会话仅打通一次有界真实任务所需的最小路径，不恢复全面扩面。
