# 唯一续做 Prompt：恢复原连接，再完成一次有界真实任务

以下正文复制到新的 **Anyvia 项目会话**。本文件替代此前的完整接入 Prompt；历史合同及失败证据继续有效。本轮保全/整合不等于联调验收。

---

继续 `C:\WorkSpace\Octoooo` 中 Anyvia↔OctoDesk 的原接入。本会话只完成一次可核验的有界真实任务：普通 Owner UI → 原授权 → 原 Host → Native 原 Agent/model → 同一原生 task/run 的终态、实际结果与用量。先恢复下面的原只读连接；仅补该闭环确实需要的最小生产接线，不扩 SDK45/Source17 或全面接入，不另造 helper 旅程，不重新研究整套方案。所有必要独立准备完成后，集中安排本人步骤。

## 先核实保全后的工作入口

2026-10-25 用户明确把本轮收口改为**仅整合开发源码、清理工作区，不发包**，允许延期打包、安装、签名及剩余发布验证。GitHub Actions也已获明确跳过授权；安全、预算、未知结果和全部联合验收分母继续保留。详见同目录 `2026-10-25-development-merge-closeout.md`；旧收拢报告是此前快照，不能覆盖此增量。

- Anyvia 实施入口改用 `main`，先核其包含源码基点 `1b9966cd73145dfe4fa70278cf52ddb4e1a596a5`；若当前本机 main 尚未同步，先查询远端，再从 `codex/local-main-candidate-20261025` 的该提交及后续文档提交恢复。最终 main 合并 SHA 见本机 `artifacts/local-merge-20261025/final.json`，不能只凭旧目录名判断版本。
- 原完整候选仍在 `codex/preserve-anyvia-primary-20261025@4326449ebdc4b6ec18604fc43443ffb283c67d2d`。主线包含其中源码及本轮已复核修复，不表示完整接入已实现或验收。
- PR9的单行私有目录忽略已合并，main merge为 `d4f54f8c10f7006ec750f3f08a4188d88c771c26`。原 Actions预算失败保留为历史事实，不再作为本轮源码整合的等待条件。
- 其他 Windows/Mac/Source17 候选均有各自保全分支，未自动混入主线。私有配置、原 index/stash/reflog、数据库和证据仍在同机受限恢复包；GitHub不承载私有状态。
- Native main仍为 `3c78e4a18a34ee9a7485eef55151322a61fe1e72`；接入保全候选 `codex/preserve-anyvia-native-r439-20261025@96cd4c2bacadf566ed26166863ab51a49909d464`，主仓保全 `codex/preserve-primary-working-20261025@30533b9f8b2e020d81dd1ee410654b053b0635af`，其他平台overlay `codex/preserve-other-platform-candidates-20261025@7fab0dc254366a9db2dbe30286265db7f8ad9755`。未通过的源码候选继续保全；Native生产构建40项失败和其他原测试失败保留，不套用Anyvia本轮源码接受结论。

先读本机适用 `C:\WorkSpace\AGENTS.md`、本仓 `AGENTS.md` / `AGENTS.local.md` / `CONTRIBUTING.md` / `docs/architecture-development.md` / `docs/architecture-delivery.md`，再读：

1. 同目录 `2026-10-25-consolidation-and-recovery.md`、`2026-10-25-gate25-readonly-closeout.md`、本文件、`acceptance-ledger.json`。
2. 同目录 `2026-10-24-owner-controls-and-plan-lease.md`、`2026-10-24-host-recovery-and-results.md`、`2026-10-23-pairing-completion.md`、`review-closure.md`。10-23 的 gap audit / Source10 / namespace 文件是历史背景，不能覆盖 10-25 的实际断点。
3. `docs/plan/2026-10-22-octodesk-full-integration/{00-INTEGRATION-CONTRACT.md,01-PROTOCOL-RESEARCH.md,10-ANYVIA-PLAN.md}` 及实际修改涉及的 peer 合同。
4. `artifacts/local-consolidation-20261025/` 的最终 manifest / baseline / 恢复及清理回执，以及下面列出的 gate、SDK、Mac、peer 证据。缺项先只读寻找；需要恢复时按受限恢复包的 `RECOVERY.md` 在新 staging 目录校验，不能覆盖原数据库、profile 或 key。

真实机器路径、身份和聊天 ID 的本机权威映射为 **`artifacts/local-consolidation-20261025/runtime-map.private.json`**，受限恢复包也有一份。公开文档中的 `LOCAL_USER`、`CHILD_INVITE_ID`、`NATIVE_CHAT_ID` 等均为占位名，**不得作为真实授权对象**。原字节及历史 SHA 保留在同机受限归档；公开投影不改变原协议/验收结果。不要把该映射、凭据或私有归档上传 GitHub。

只写 Anyvia。用户已明确授权必要的两仓协调：从本机映射取当前 `NATIVE_CHAT_ID`（续做会话 `01a16907…`），用会话工具查询状态并发送具体窗口/文件/最小修复请求；由它在自己的 OctoDesk 仓库实施。不需要用户再去 OctoDesk 项目获取另一份 Prompt。不要自动创建新用户聊天，不要求已交接旧 Native 聊天复活，不在本会话写其源码/DB/key/账号/额度库。provider 聊天取 `PROVIDER_CHAT_ID`，保留其私有 Gateway/ingress/tunnel。

禁止 reset / stash / clean / checkout 原工作树，禁止批量覆盖或提交其他候选。两份 Anyvia、五份 Native 的旧 managed worktree 曾被 app 拒绝跨任务归属操作，仍保留；不绕过该限制。没有必要不要恢复已清理的旧导出；其源码和证据均有可验证恢复副本。不同机器不共享 node_modules、live DB、native build 输出。

## 本轮新增本地源码证据与延期边界

源码基点 `1b9966cd` 已修复并独立复核：旧schema1恢复及outbox、Native opaque实例引用、迁移fixture脱离ignored artifacts、palette/wiring生成前只读检查及反例；另保全被Git换行破坏的两份历史manifest和原AuthGC源字节。Git暂存往返覆盖14份历史manifest及114项受控迁移输入，原SHA不变；回滚测试先以0600私有备份进入原witness拒绝断言。

Windows完整 `gate:full` 实际52分钟exit0/sourceDrift=[]：Node3563 PASS/原30skip，tooling333、smoke7、native10、Chromium199、test-inbox E2E；对应实际工作字节manifest `a196a524…`。随后最终增量9测试、lint/types通过。三类仓外消费者通过。Mac在相同最终源码字节下完整gate:full于2026-10-25 12:18:22–12:37:59+08 exit0/sourceDrift=[]，最终日志SHA `d7290a505897b0ea4393da230cc8d5dc515dae38405ce3227205264cb90b0c47`；需用beforeManifest `7873d5a6…`及pending delta绑定，不能误称原631 Git tree通过。Android七个构建/测试/lint入口、Swift core和Linux完整isolated流程分别通过，均是本地软件验证。

Windows打包曾因活动进程占用原生绑定失败；独立clone的品牌打包检查报原交接README.txt checksum mismatch。原用户已有正式Anyvia安装，安装脚本要求独立测试用户，Sandbox当前Disabled。以上和未完成Firefox/WebKit、签名/发布验证按用户本轮不发包决定延期，不是PASS，不在下一有界任务前继续补发包工程。不得将这个源码合并例外扩展为放宽认证、预算或真实任务准入。

新增日志/回执位于 `artifacts/local-merge-20261025/`，核心原始日志仍在下述B目录。必要证据另有本机受限恢复包。没有启动联调、刷新UV或调用真实模型。下一会话直接按下述原连接断点推进一次有界任务；发布类延期项留待实际发包前恢复。

## 已有证据与版本

项目 Node `22.23.4-anyvia-ipc2` 由 `scripts/r6-isolated.py` 选择，pnpm `11.20.0`；Mac 使用原 Node22.23.4。SDK / Native binary 分别锁版，不全仓升级。

gate25 于 **2026-10-24 22:58:59–23:54:13+08** 完整 exit0、`sourceDrift=[]`；管理员审计 `7f4aedae4faf494aa7930f8926df0bae`。Node3557 PASS / 原有30 skip，tooling333、smoke7、native C10、Chromium199、test-inbox E2E PASS。保全后的文档/公开投影没有另跑 full gate；gate25 也不代表全部外部消费者、多引擎或真实联合验收。

令 B = `artifacts/anyvia-octodesk-integration/baseline/2026-10-23T14-08-21.948Z/`：

- gate25 validation `B/sdk44-pairing-recovery-gate25-validation.json` SHA `29bb7555a6cf4fd94694792c2c3fd347ab005072802f1610884444cc4b8e98c2`；log SHA `f25eaef4b151be0e5ac4ddad695b96f96785bc8d52746d014512e161ba2bc162`。
- Mac 的6204源文件曾与 gate25 候选匹配，正常 frozen install / build / types / 5文件25项分别 exit0。其 intake `B/mbp-sdk44-pairing-recovery-build-2/intake.json` SHA `974a180df57a21056eb0489f342502f0ac00a1cc139840b058fcfe0566816b1f`。
- SDK44 `artifacts/anyvia-octodesk-integration/contract/1.24.0-sdk44-candidate.1/manifest.json` SHA `656fdbdbf4d9cdb77b8036779d5b0e224214e8bc2cc9857c54bd99782815e630`，tar SHA `88bdae36242e32d7902b2da6561af2c6d12535ac301a83881502a5f3d1494b15`。wire1.24 /66 schemas /104 ops，Native 已正常独立消费；实际 N−1 为 SDK42/wire1.23。SDK31/42/43/44 冻结产物不覆盖。
- Source17/SDK45 是未接受草稿，单独保全状态及分支见 `source17-draft-publication.json` 与收拢记录。没有封 SDK45，不把草稿覆盖到当前源码或假定通过安装/兼容。下一任务不扩面应用它。

保留 gate41 FAIL、gate44 混合源码中断、管理员 wrapper 失败、全部历史 full SLO FAIL。Native 普通生产 build 仍 FAIL40（22个既有 chunk 增长、18个新 chunk 未批准预算）；不改阈值，不把组件通过、诊断 App、构建、安装、真机、模型、联合或长稳相互冒充。

## 服务与私有状态：已正常停止，原锚点保留

远程前读本机 MachineInterconnect 的 `机器互联与远程CLI记忆.md` 及引用指南，保留原钥匙及 strict host checking。实机地址取本机映射，Mini Recovery 原端口18445。旧 PID17916/19432/59228 必须核启动时间，不能盲停。

新增已核对源码目录为 `/Users/LOCAL_USER/WorkSpace/Anyvia-local-merge-631-20261025`；目录名631只是历史名字，必须核其Git包含源码基点1b9966cd。它保留本地完整检查所用同机依赖。原launcher所指的已停止运行源仍为：
`/Users/LOCAL_USER/WorkSpace/Anyvia-integration-20261024-sdk44-pairing-recovery-r1`

原私有 home（旧名字正确）仍原路径、原 dev/inode 和内容保留：
`/Users/LOCAL_USER/WorkSpace/Anyvia-integration-20261023-sdk32/artifacts/anyvia-octodesk-integration/ordinary-gateway-sdk32`
及同级 `ordinary-host-sdk32`。旧 sdk32 源导出已薄化为这些锚点及 `devices.yaml`，不再是开发 clone；不要在该旧根执行构建或创建新 home。固定 Node/Host launcher 所在 `.anyvia-runtime-20261023-sdk32` 保留。

Anyvia Gateway63159（2026-10-24 23:56:40）、Host63526（23:57:05）已在核 PID/启动信息后**正常停止**，同机冷备141文件实际解包/hash一致，25个 SQLite 用项目 Node/SQLite quick_check通过。内存解密会话已失效；不要沿用旧 SSH exec 句柄、UV 或浏览器状态。原 key/证书/Host ID/env/密文均保留；恢复口令解锁未作为保全测试代填。

Native 原 r439 / schema178 / SDK44 的 PID61136 同样已由 Native 正常停止。其14个原 profile 和原 workspace保留物理路径/inode/DB hash；其他旧源码/构建输出已归档后薄化。不能引用已清理目录里的旧 public-health 路径为当前活证据；本仓 peer intake 是历史公开副本。重开时由 Native 会话使用同原 schema178/profile/key/account/fence 正常启动，**不重跑177→178一次性 wrapper，不复用旧 attempt 名**。

原 Native profile锚点仍是 `/Users/LOCAL_USER/WorkSpace/OctoDesk-anyvia-native-20261022/artifacts/anyvia-native-build/followup-20261023-2120/gui-diagnostic-sdk30-r2/owned-fresh-user-data`；原 workspace仍是该旧根下 `artifacts/anyvia-joint-workspace`。由 Native 会话核最新恢复映射和原对象；本会话只使用产品公开locator，不读其 DB/token/key。

**Native旧根只有私有profile/workspace/evidence薄锚，没有`.git/scripts/node_modules/dist/dist-electron`，不能在旧根直接执行原pnpm/node启动命令。先按Native最终恢复映射准备独立源码checkout（96cd保全头）及同机依赖/可核对诊断构建，再从原profile路径消费；不覆盖、重建或迁移原profile。既有production FAIL40不得写成已通过。**

Mini 独立 Recovery candidate9 **保持运行**，另有同机 SQLite 在线一致性恢复备份，4816文件真实解包/hash和 quick_check通过；没有改变水位或轮换凭据。Anyvia 原水位最后为11。原执行 Passkey及敏感命令认证器 `MBP-Test` 已登记，不重新登记、创建身份或重批 Host。

## 精确断点：只读 child 在 Native 批准时已过期

Owner 已导入原 Host 核验的父邀请签名封禁：`B/host-disposition-b28075-r439-1.json` SHA `fc0121d551834dc5e74cbed59d6be50c2721db5e0a094c72d7d9f4b74da48d4e`。本人随后明确确认同范围只读授权；普通 UI于00:16创建唯一 `CHILD_INVITE_ID`（302e381b…）、`READONLY_GRANT_ID`，原 Host mode1 已真实 exit0补签。

- Owner文件 `B/owner-setup-302e381b-gate25-1.json` SHA `7d5c369fe1b91149049e05fafa4f546d47b05fb7c9bbc3345e43ade80d2ae60b`。
- Host邀请 `B/host-invite-302e381b-gate25-1.json` SHA `c27c1919c8b00f1a410cb254d51178969700256ba9660fa72ae0238b2bbd4b4b`。
- 同一 connection `b8ddf223…`、workspace `93f39751…`；完整 IDs 从本机映射及签名文件核对。Host指纹 `sha256:95b123d6859f00d7fcce7a9e5b24b88cbb3a19a2ecc25d1409905dc544a23a81`，Native指纹 `sha256:ef7718f2e1af53e1ce4cf73a08667d5df23954d05a67ae3f807dca35363a5bd5`。
- 原 invite 在2026-10-25 **00:26:11** 到期，grant在 **01:16:08** 到期，当前均不能执行。Native fresh picker/manifest/verify曾成功，canonical digest `sha256:e1b9f792f1016151cdbc4bc761d336baa41d7ac9d782385531557a33e3d0ea73`。
- 本人回复“Native已批准，Owner已验证”后，实际 Native 原 UI于00:27:38返回 **INVITE_EXPIRED**。批准、connection、acceptedPairingOperations、ownerConfirmation、providerAttempts均0，没有有效签名 approval。不能用操作答复代替真实回执。Host mode2随后 Ctrl-C退出1，未生成 approval/profile/credential/probe。

收口状态仍 **BLOCKED_NATIVE_APPROVAL_INVITE_EXPIRED**；signed probe / activation NOT_RUN、真实任务/模型0。公开8payload已逐SHA摄入 `peer/native-linked-readonly-r439-final-v1/`，manifest SHA `410c95634a3e5b54c176feb30e52eb1d73d64753e11cbde5b2f0c7a9bc540df0`，intake SHA `f496158e956a8d898966121ec497fbb399210ee91ad04c0f581f13654c56962f`。这不是批准或 signed socket probe。所有旧 UV/fresh picker context 已过期。

**先查询同302e child及 Native 原 pending UUID 的结果。** 尚无该 child 的签名负事实；若确无有效批准，由 Native 原产品出具该 child 的签名封禁文件，Host核验、Owner导入后，才能沿原唯一 child 恢复链进入下一授权。不能再次从已关联 child 的 b28075 父记录造旁支，不能新 operation 绕 unknown，不能延期 invite/grant。晚导入已批准回执时，必须核签名 approvedAt 确在原有效期内，且当前原 grant/身份/Recovery有效。

## 下一本人窗口前先做的最小工程

Native 曾报告实际 UX 缺口：preview已有 `expiresAt`，但 `AnyviaIntegrationSection.tsx` 当时只显示 `maxGrantExpiresAt` 的1小时上限，批准按钮未解释/禁用10分钟邀请过期。让当前 Native 会话先核最新源，再以现有字段清楚显示邀请批准截止、过期原因和原结果恢复入口，保持后端原拒绝及全部TTL。补实际 UI验证；本轮保全没有实施该修复。不得先反复索取5分钟UV再排障。

现成只读链必须继续用普通 UI及 Host 产品 wizard：

1. 恢复/核同 child原结果与签名负事实，保持同 connection/target/Native/Host。每个跨库步骤先持久 intent→幂等调用→查询原证据→confirmed，unknown只查询。
2. 原 launcher `.anyvia-runtime-20261023-sdk32/mbp-host-sdk44-pairing-cli-2.py` SHA `5930d850dd52e4401a4755e1916d57d2fceaa21a3f06ff42d4f84f80a9bb37ad`。前台 `ssh -tt` 调实际 `connect-octodesk <原Hosthome>`，不把 config 路径当 home。mode1输入正式 Owner文件、当前 Native**严格8字段health包**及独立全指纹；外层 health/handshake封套首轮被拒的失败保留，不放宽 decoder。
3. 所有文件、当前 health、Host TTY、Native 原窗口准备完，才创建10分钟 invite；完整 Host补签邀请就绪后 Native才触发 fresh OS picker。本人连续完成原workspace选择→指纹/范围核对→Native原批准。picker会清除旧UI invite，不能倒置或边排障边耗TTL。
4. Host mode2读取同 invite的 Native approval及原 profile公开locator，生成私有 profile和公开 gateway-approval。先由 Owner 原对象导入完成文件，等待本机探测，再让 Host产品执行真实 signed probe入账；之后目录approve / activateProfile / Original intents.register。待验证 profile或仅已接受回执不能显示执行成功。
5. 真实激活后，常驻 setup-only Host需用原生成配置正常前台重启。保持 Gateway运行；新启动 Gateway须先完成独立准备，再集中本人原解锁。从普通 Owner观察同 Native IDs、原 operation/task/usage。

原只读模板仅 `connection.probe/health/discovery/modelRoute`、`operation.get`、`task.get/list`、`usage.get`，1小时/16次/费用0，模型接收者空，没有 task或Source执行权限。只读恢复不能扩大权限，也不能用它直接执行真实任务。

## 一次真实任务：硬护栏和待核的最终 provider 边界

只读完成后，为同连接准备最小任务权限的正式原授权及 Native原批准。实际 Agent、云端 DeepSeek flash model、cloud account和tenant从原 Native对象及本机映射重新核对；模型已存在，不再笼统要求用户新增 API Key，不造 Memory-only profile或替代模型。

选原隔离 workspace内一个可核验的小任务，固定 prompt、单一 Agent/model，**默认只允许1个模型尝试，不自动重试/回退**。请求的 token/费用上界须由最终body、原设置和正式授权证明。若必须增加尝试，先停在具体范围，不自行扩展。终态、文本或真实文件结果、披露、用量与账本分别取原证据，不造文件产物。

全接入两仓/联合/soak合计硬上限仍是 **128次模型尝试、1,000,000 input+output+thinking tokens**，重试计入、unknown继续占用，使用同一 durable额度账本。最终provider边界证据成立前禁止调用。禁止真实收件人、购物、无界调用、擅装守护；凭据只用既有安全入口，不进仓库/日志/聊天。

先向 Native会话核这几项，由其在自己仓库完成最小必要部分：

- `owner-anyvia-20261022-128-1000000` campaign旧 principal为 vault主体，实际模型是 cloud account；最后 reserved0 / reservations0。需要 Native原用户明确确认的 UnusedOwner主体迁移，不能改表/悄悄重绑，unknown不退款重试。
- 本地 `nativeExecutionModelFetch` 的 `{url,method,body}` 与 SQLite permit已有实现，但 cloud Organization route、ProxyEngine、`server/api/proxy.ts` 的 effective prompt/Memory/attachments→fallback→`server/agents/native-executor.ts` 最终 `chat.completions.create` 及 SDK retry/fallback 的同账本/Source/recipient接线仍需核。客户端估计、静态codec不是最终请求边界证明。
- Native14/hardBudget保持默认拒绝，不能降 optional/unsupported。现有只读 grant不能直接执行任务；若权限升级原产品路径不足，只补最小原授权/reapproval，不另造 authority。
- DeepSeek接收方原条款审查警告需核真实recipient/Source与最终body。它不等于模型不存在，也不能因页面显示模型就跳过准入。离线 deepseek-recipe0.2.0七例只属参考，providerApiParity/productionBinding未建立；peer报告不等于本仓摄入复核。

共享合同/包/导出面若改动，须正常生成→独立安装→当前/N−1向量→peer兼容→新私有候选及完整适用门禁，不覆盖SDK44。完整gate期间不改源或交错重建共享输出。普通内部修复同样完成适用测试与必要独立复核；保全分支不代表 merge接受。

## 本人步骤只在准备好后集中安排

1. 如页面锁定：原 Owner Token登录、原恢复口令解锁。文件全部就绪才刷新系统本人验证，并留在连接页；不重新登记凭据、建资料库或重批Host。
2. 原302e只读确认事实保留，不重复审批过期记录。真正下一 child/grant与任务范围在原结果恢复后具体列明，依工具要求一次确认；不从只读确认推导任务授权。
3. 完整 Host邀请就绪，Native会话统一引导本人在原窗口用⌘⇧G选映射中的原 workspace，再核指纹/范围并完成原批准；其他聊天不重复催选。
4. 若仍需UnusedOwner campaign主体迁移，由本人在原Native设置明确确认；最小任务次数/token/费用范围就绪后一起确认。

恢复口令、新认证凭据及系统生物/安全密钥须本人操作，不索取秘密。等待本人时继续所有不依赖它的最小工程。当前保全收拢不要求用户现在重新解锁或刷新UV。

## 交付与全量边界

交付这一次真实任务的证据矩阵：普通UI→原intent→Host→同Native对象→最终provider额度/许可→原run/task→终态结果/实际用量，保留每个unknown与查询结果。若硬条件不满足，给精确阻断与已完成的独立工程，不假造调用或时长。

整体仍 **IN_PROGRESS**；全部30项完整 J01–J22/P01–P08仍NOT_RUN，真实Native工作/模型调用0，72h未开始。不得写 IMPLEMENTED_PENDING_JOINT_ACCEPTANCE / INTEGRATION_ACCEPTED。一次任务成功也不关闭未完整运行的J/P。

全面后续仍有真实 A2A HTTP/JSONRPC生产组合、Schedules完整UI/transfer/replay、Memory真实engine注入及遗忘旧context、Source原审批/durable nonce/lossless compiler、现代MCP Tasks/scopedMemory、14敏感动作双方证据、跨平台安装恢复卸载、旧provider回归和3完整客户端/2Native节点/每workspace20启用schedules/8排队运行任务/SLO/可恢复真实72h。Schedules worker已接普通runtime，A2A credential prepare/list/revoke及Memory部分source/registry/relay也已接，不能重复说成全缺。保持全量分母，当前只完成上述一次真实闭环。

---
