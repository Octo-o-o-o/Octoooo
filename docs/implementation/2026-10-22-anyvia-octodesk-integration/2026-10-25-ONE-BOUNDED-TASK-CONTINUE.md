# 新会话续做 Prompt：只完成一次有界真实任务

> 2026-10-25 收拢公开投影：个人路径、实机地址及已知运行身份使用占位名。原始字节与原有哈希记录保留在同机受限恢复包；本投影不改变历史验收结论。继续执行前读取本机 `artifacts/local-consolidation-20261025/runtime-map.private.json`，禁止把占位名当真实授权对象。

以下正文直接复制到新的 Anyvia 项目会话。这是唯一最新续做入口；旧完整接入 Prompt 和历史调查用于合同背景，不恢复本轮暂停的全面扩面。

---

继续 `C:\WorkSpace\Octoooo` 中 Anyvia↔OctoDesk 的原接入，**本会话目标是让普通 Anyvia Owner 发出一次有界真实任务，经原授权、真实 Host、Native 原 Agent/模型，回到同一原生 task/run 的终态和实际结果。** 先查询并补完下面的原连接只读断点；不重新研究整套方案、不另造 helper 路径、不扩展 SDK45/Source17/全套产品能力。只补这一次真实任务确实需要的最小生产接线。若硬条件无法满足，完成所有独立前置工程，交付精确阻断及集中本人步骤，不能伪造执行。

先读本机适用 `C:\WorkSpace\AGENTS.md`、本仓 `AGENTS.md` / `AGENTS.local.md` / `CONTRIBUTING.md` / `docs/architecture-development.md` / `docs/architecture-delivery.md`，再读：

1. `docs/implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-gate25-readonly-closeout.md`、本文件、`acceptance-ledger.json`。这份 10-25 收口事实优先于 10-23 的旧缺口快照。
2. 同目录 `2026-10-24-owner-controls-and-plan-lease.md`、`2026-10-24-host-recovery-and-results.md`、`2026-10-23-pairing-completion.md`、`review-closure.md`；原 `2026-10-23-handoff-gap-audit.md` / Source10 / namespace 文档保留历史语义。
3. `docs/plan/2026-10-22-octodesk-full-integration/{00-INTEGRATION-CONTRACT.md,01-PROTOCOL-RESEARCH.md,10-ANYVIA-PLAN.md}` 及本次实际修改涉及的 peer 合同；不要把全量最终验收分母缩掉。
4. 最新完整 baseline `artifacts/anyvia-octodesk-integration/baseline/2026-10-25-gate25-readonly-closeout-2/baseline-manifest.json`，及下文列出的真实 gate / Mac / peer 证据。`closeout-1`是收口后收到下述Native到期展示缺口前的完整快照，保留不覆盖。缺项先只读寻找，不发明合同或把旧结果当当前。

HEAD/main 仍应为 `a65fa427a30db2ee1cbe73aeccf8351178062de1`，大量在途 dirty 全部保留，暂存区原为空；先重新核实并捕获新 baseline。不得 reset / clean / stash / checkout 工作树、覆盖候选或批量提交他人改动。**只写 Anyvia，绝不修改 Native worktree、DB、key、账号或预算库。** 不跨机共享 node_modules、live DB、native 输出。必要协作的 Native 当前聊天 `NATIVE_CHAT_ID`（原旧聊天已交接，不要求复活）；provider 聊天 `PROVIDER_CHAT_ID`。用户此前已授权本任务必要协调，可向当前 Native 聊天发送具体文件/构建窗口信息。不要自动创建其他用户聊天。

## 已有确定结果，不重做或升级为联合通过

本仓固定 Node `22.23.4-anyvia-ipc2`（`scripts/r6-isolated.py` 选取）/ pnpm `11.20.0`。Mac 本机 Node `22.23.4`。SDK / native binary 分别锁版，不全仓升级。

gate25 于 **2026-10-24 22:58:59–23:54:13+08** 完整 exit0 / `sourceDrift=[]`，管理员审计 `7f4aedae4faf494aa7930f8926df0bae`、未超时、stderr 空。Node 556 文件 / 3557 PASS，原有 15 文件 / 30 skip；tooling333、smoke7、native C10、Chromium199、test-inbox E2E PASS。门禁期间未改源码。后续仅收口文档/证据，不能说文档更新后的新 baseline 另跑过 full gate。

下文 B = `artifacts/anyvia-octodesk-integration/baseline/2026-10-23T14-08-21.948Z/`：

- `B/sdk44-pairing-recovery-gate25-validation.json` SHA `29bb7555a6cf4fd94694792c2c3fd347ab005072802f1610884444cc4b8e98c2`。
- gate25 log SHA `f25eaef4b151be0e5ac4ddad695b96f96785bc8d52746d014512e161ba2bc162`，receipt SHA `5de9992932e7dcf24f8b03c5afab09fbbafabe09029b1db29078f162a0570434`。完整其他 hash 见收口记录。
- Mac 原目录升级的精确 6204 源文件已与 gate25 候选匹配；源码 archive `B/sdk44-source16-pairing-recovery-runtime-2.tar.gz` SHA `730a71b19fef3b7cb9a353b54053fdbeb3a83d1a602a66d4b4af7edc4aaeb52d`，manifest SHA `8236cba4c1f884ea81658ea94dd5f183aedb3c9b2b26bfa796ffff061a11ee66`。Mac 正常 frozen install / build / types / 5 文件25项分别 exit0，无漂移；公开 intake 在 `B/mbp-sdk44-pairing-recovery-build-2/intake.json`，SHA `974a180df57a21056eb0489f342502f0ac00a1cc139840b058fcfe0566816b1f`。
- 冻结 SDK44 `artifacts/anyvia-octodesk-integration/contract/1.24.0-sdk44-candidate.1/manifest.json` SHA `656fdbdbf4d9cdb77b8036779d5b0e224214e8bc2cc9857c54bd99782815e630`，tar SHA `88bdae36242e32d7902b2da6561af2c6d12535ac301a83881502a5f3d1494b15`，wire1.24 / 66 schemas /104 ops；Native 已正常独立消费。SDK31/42/43/44 不覆盖；实际 N−1 为 SDK42/wire1.23。没有封 SDK45。

保留 gate41 FAIL、gate44 混合源码中断、管理员 wrapper 失败和全部既有完整 SLO FAIL。Native 普通 build 仍 **FAIL40**（22个既有 chunk 增长及18个新 chunk 未批准预算，不能一概说成数值超标），不改阈值或绕检查。组件 PASS、诊断 App、正式安装、真实服务、联合、长稳分列。

## 原运行实例与已发生的恢复

远程前读 `C:\Users\LOCAL_USER\Documents\MachineInterconnect\机器互联与远程CLI记忆.md` 及其引用指南，保留 strict host checking / 原钥匙。MacBook Pro `mbp-lan` / `MBP_LAN_HOST`、Mini `mini-lan` / `RECOVERY_LAN_HOST`；Mini Recovery `https://RECOVERY_LAN_HOST:18445`。不碰 provider 私有 Gateway / ingress / tunnel。旧 PID17916/19432/59228 若确需处理必须核启动时间，不盲停。

Anyvia Mac 当前代码：
`/Users/LOCAL_USER/WorkSpace/Anyvia-integration-20261024-sdk44-pairing-recovery-r1`

原私有 home（旧名字正确，不能新建替代）：
`/Users/LOCAL_USER/WorkSpace/Anyvia-integration-20261023-sdk32/artifacts/anyvia-octodesk-integration/ordinary-gateway-sdk32`
及同级 `ordinary-host-sdk32`。

原 Gateway66905 / Host69546 已核启动信息后正常停止、同机停机备份三库并验证 integrity。新 Gateway **63159 / 2026-10-24 23:56:40**，新 Host **63526 / 回执23:57:05**，均为前台 SSH，无守护。Root unified exec 会话分别11997 /82755；它们是旧聊天句柄，续做时用实际 PID/启动时间/argv 查询，不能假定仍有效。原 key/证书/Host ID/env/config 和 personal_objects 密文字节保留，实际 Source16、OwnerHTTP200。公开 startup receipts 在 B 的 Mac build intake 目录；备份/私钥/私有日志留 Mac，不复制。

用户随后亲自使用原凭据解锁并完成系统 UV；Owner 原身份链接已刷新，Recovery **水位11**。原敏感命令认证器 **MBP-Test** 已登记。不要再创建资料库、登记认证器或重批 Host。正常重启会再次清空内存解密密钥；非必要不重启 Gateway，必要升级先完成所有独立准备再集中让本人解锁。

恢复修复已进入 gate25：Vault generation 前进后，同原身份/authority/restriction 的历史父记录可导入签名负事实，当前边界保存新恢复元数据；不能把历史授权当执行权。嵌套 Execution 当前身份读取问题已修。原授权/未知 child/唯一 child/双签与最终 Original 检查均保留。相关限定5文件37PASS、Owner Chromium11PASS，早期 FAIL 保留。

## 当前精确断点：新 child 已补签，Native 原批准返回 INVITE_EXPIRED

普通浏览器 `http://localhost:18790/owner#o-connections` 已在“继续已有配对”查询原记录，再成功导入原 Host 核验的 Native 签名封禁文件：
`B/host-disposition-b28075-r439-1.json` SHA `fc0121d551834dc5e74cbed59d6be50c2721db5e0a094c72d7d9f4b74da48d4e`。

**原封禁已入账，随后本人已明确确认新只读范围并完成系统验证。** 普通 Owner UI 于00:16真实创建唯一 child **CHILD_INVITE_ID**，grant **READONLY_GRANT_ID**；Owner文件 `B/owner-setup-302e381b-gate25-1.json` SHA `7d5c369fe1b91149049e05fafa4f546d47b05fb7c9bbc3345e43ade80d2ae60b`。同 connection/target/Native/Host 均保留，新 grant到期 **2026-10-25 01:16:08**，invite到期 **00:26:11**。原Host产品mode1真实exit0补签，`B/host-invite-302e381b-gate25-1.json` SHA `c27c1919c8b00f1a410cb254d51178969700256ba9660fa72ae0238b2bbd4b4b`。

Native随后真实打开原目录选择、本人已选目录，fresh public manifest全部解析字段与原Host已验manifest相等（JSON键序导致rawSHA不同如实保留），原canonical digest仍 `sha256:e1b9f792f1016151cdbc4bc761d336baa41d7ac9d782385531557a33e3d0ea73`。Native原UI核验同invite成功。本人后来回复“Native已批准，Owner已验证”，Owner原UV确已刷新，但实际Native原UI于 **00:27:38** 查询到 **INVITE_EXPIRED**：批准/connection/acceptedPairingOperations/本机ownerConfirmations/providerAttempts 全0，无有效签名approval。不能以本人操作答复代替真实回执，也不能把晚导出与晚批准混为一谈。

本轮已按明确阻断收口：**BLOCKED_NATIVE_APPROVAL_INVITE_EXPIRED**，signed probe / activation均NOT_RUN、任务/模型0。原Host mode2停在approval路径输入，随后Ctrl-C退出1，无approval/profile/credential/probe生成。Gateway63159与setup-only Host63526仍按原前台方式运行；没有fence新child、重发/延期/新operation。Native原UI有“恢复上次配对结果”的pending UUID，必须先查同一记录，不能当不存在。**下一步先恢复这个302e child的原结果；若确无批准，必须由Native原产品出具其签名封禁负事实，再按现有唯一child链恢复。不能再次从已关联child的b28075父记录造旁支。** 原grant在01:16:08前仍可能active；按原scope/state处理，不为绕门禁改DB或偷偷撤销。

完整8payload公开证据已本仓逐SHA摄入 `artifacts/anyvia-octodesk-integration/peer/native-linked-readonly-r439-final-v1/`；manifest SHA `410c95634a3e5b54c176feb30e52eb1d73d64753e11cbde5b2f0c7a9bc540df0`，本仓intake SHA `f496158e956a8d898966121ec497fbb399210ee91ad04c0f581f13654c56962f`。包含真实目录、原picker和verify结果、到期/本人答复后两份metadata、原签invite和source/index保全。它们不是signed approval或signed socket probe。5分钟Owner UV及fresh目录上下文 **NATIVE_SELECTION_CONTEXT_ID / 00:30:52到期** 均不得当作下一会话仍有效。

**下一次本人窗口前的最小UX修复（Native聊天报告，Root尚未独立复核/未修）：** NativePairingPreview已有 `expiresAt`（Native `core/contracts/integration.ts:56`），但原 `AnyviaIntegrationSection.tsx:230` 仅显示 `maxGrantExpiresAt` 为“此邀请最多可授权至…”，233–235的批准按钮没有短邀请到期解释/禁用，实际提交由后端拒绝。页面可显示01:16授权上限，而真正批准截止是00:26。请让Native当前聊天在自己仓库用既有 `expiresAt` 清楚显示**邀请批准截止**、到期后解释禁用及保留原恢复入口，补实际UI验证，再安排下一组本人操作。保持原后端拒绝、5分钟UV、10分钟context和1小时grant，不延期、不改合同来掩盖此缺口。本轮仅记录，未实施或声称通过。

以下 ID 必须保留并与实际记录核对：

| 对象 | 原 ID / 指纹 |
| --- | --- |
| 原 setup / invite | `PARENT_INVITE_ID` |
| 已到期的唯一 child / grant | `CHILD_INVITE_ID` / `READONLY_GRANT_ID` |
| connection | `CONNECTION_ID` |
| target/workspace | `WORKSPACE_ID` |
| Native | `NATIVE_INSTANCE_ID` / `sha256:ef7718f2e1af53e1ce4cf73a08667d5df23954d05a67ae3f807dca35363a5bd5` |
| Host | `HOST_ID` / `sha256:95b123d6859f00d7fcce7a9e5b24b88cbb3a19a2ecc25d1409905dc544a23a81` |
| 原 checkout / profile | `CHECKOUT_ID` / `PROFILE_ID` |
| 原 grant / operation | `PARENT_GRANT_ID` / `PARENT_OPERATION_ID` |
| Native signed fence | `PARENT_SIGNED_FENCE_ID` revision1 |
| owner / device | `OWNER_ID` / `DEVICE_ID` |

当前只读模板仅 `connection.probe/health/discovery/modelRoute`、`operation.get`、`task.get/list`、`usage.get`，1小时 /16次 /费用0，模型接收者空、没有任务或 Source 执行权限。**只读恢复不能扩大范围；不得用它直接执行下一阶段任务。** 旧 invite/grant 不延期、不重放；只有验证过的 Native 封禁事实才能走现有唯一 child 恢复。已批准回执晚于 invite 到期导入的情况仍须检验签名 approvedAt 在原有效期内，且当前原 grant /身份/Recovery 有效。

## 完成真实只读链的现成产品路径

使用实际普通 UI 和 Host 产品 wizard，不写裸 API/DB/socket helper 代替用户旅程。

1. 先恢复同302e child及Native原pending UUID的结果；有有效签名approvedAt在原invite有效期内的approval才可直接继续。已观察到INVITE_EXPIRED/全部0但尚未创建该child的signed disposition；若仍无批准，由Native原产品完成确切负事实，Owner导入原Host核验文件后才能沿唯一恢复链进入下一child。新授权具体范围与原身份有效后再提交，记录原operation；任何未知只查同一对象。不要自动再问旧的已收到的范围确认；后续真正新grant依工具规则在具体范围就绪时一次确认。
2. 原 Mac 现成的 Host launcher：`/Users/LOCAL_USER/WorkSpace/.anyvia-runtime-20261023-sdk32/mbp-host-sdk44-pairing-cli-2.py`，SHA `5930d850dd52e4401a4755e1916d57d2fceaa21a3f06ff42d4f84f80a9bb37ad`。本仓 B 有同字节副本，已经实际成功使用。用 `ssh -tt mbp-lan python3 <该路径>` 的前台 TTY 调实际 `connect-octodesk <原Hosthome>`，mode1输入新 Owner公开文件、实际Native的**严格8字段health数据包**及独立全指纹。首轮误用带health/handshake的外层封套被decoder拒绝、exit1保留；不得改decoder放宽。原r439严格packet在 Mac runtime目录 `native-health-r439-host-input-1.json`，SHA `cfcc4cd59bcfd783bd69664d498df51a86cb8afa7ffba244a6e67a77769de346`。重开Native窗口后重新核当前health，不沿用过期状态。不要把 config 文件路径当 home。保留同 connection/target/Native ID，记录新 childinviteID 和文件 SHA。
3. 创建新的10分钟invite前先把正式文件、严格health packet、Host TTY和Native原窗口准备完，并安排本人可以连续完成目录选择/指纹确认/本机批准这一组操作。Native当前聊天收到**完整Host补签邀请**之后才触发fresh OS picker；本人选择原workspace后立即从原对象导出目录、核canonical digest，再导入新邀请（picker会清除此前UI invite，所以不能倒置），在同一组本人操作中及时完成原批准并导出签名文件。不能再次边排障边消耗TTL，也不延长TTL或跳过原确认。
4. 原 Host wizard mode2 输入同 childinviteID、实际 Native 公共 approval、原 Native data/profile 目录；产品 discover 只读 `cli-control.handshake.json`。它保存私有 profile、输出公开 `gateway-approval.json`。在 wizard 的 probe 提示处等待，先用原 Owner child记录导入公开完成文件，UI 显示等待本机探测后再输入 `probe`，由产品执行真实 signed probe并入账。然后 Owner 原对象继续批准/activateProfile/Original intents.register，各跨库步骤持久 intent→幂等调用→查询证据→confirmed。
5. 当前常驻 Host 是 setup-only，不会自动热载新 profile。真正激活后只正常停止原 Host、核 PID启动信息、用生成的原私有 config前台重启 Host；保持 Gateway运行。不得把未验证 profile或已接受回执显示为成功。再从普通Owner执行同 Native ID只读观察，记录原operation/task/usage原回执，严格16次上限和0模型调用。任一步未知只查询原对象。

Native 实际 r439 public health：
`/Users/LOCAL_USER/WorkSpace/OctoDesk-anyvia-native-20261022/artifacts/anyvia-native-build/followup-20261023-2120/native-joint-pairing-r439-sdk44-capture-metadata-r1/public-health.json`
SHA `802ba840144d449cacd02011b9e1439f4cfdf13388635eca67f2260c44a7551d`，931bytes。本仓独立摄入 `artifacts/anyvia-octodesk-integration/peer/native-health-r439-v1/`；当前 metadata 在 `peer/native-current-state-r439-v1/`，不把观察器当 signed probe。

Native 原 data/profile 目录（SDK30旧名正确，不重建）：
`/Users/LOCAL_USER/WorkSpace/OctoDesk-anyvia-native-20261022/artifacts/anyvia-native-build/followup-20261023-2120/gui-diagnostic-sdk30-r2/owned-fresh-user-data`
只有产品读取公开 locator 获准，不读取 Native DB / token / key。

Native 原目录选择路径：
`/Users/LOCAL_USER/WorkSpace/OctoDesk-anyvia-native-20261022/artifacts/anyvia-joint-workspace`

最后 Native 窗口 r439 / schema178 / SDK44 / PID61136，boot `NATIVE_BOOT_ID`，保留到 **2026-10-25 03:53:06+08**。过期后让当前 Native 聊天正常收集终态并开唯一新窗口，仍用原 schema178/profile/key/account/fence，**不能重跑一次性的177→178 wrapper / prepare-native-joint-window-m178.py 或旧 attempt 名**。真实 picker/DB 变化可能令旧静态 continuity runner FAIL，保留失败并另录真实结果，不放松断言。

## 一次真实任务的必要护栏与已知阻断

只读完成后，准备一份最小任务范围的正式原授权及 Native 原批准，使用实际已有 Agent **NATIVE_AGENT_ID**、云端 DeepSeek flash model **NATIVE_MODEL_ID**；必须从原 Native对象重新核对，不造 Memory-only profile或替代模型。实际 account `acct:octodesk-cloud|default-org|NATIVE_ACCOUNT_ID`，tenant `TENANT_ID`。模型真实存在，不能再笼统要求本人新增API key。

单次任务选隔离 workspace 内可核验的小任务，固定 prompt、单一 Agent/model、**默认只允许1个模型尝试，不自动重试/回退**；token和费用上界须由实际最终请求/原设置与正式授权证明，不能凭估计替代。若最小任务仍需要更多尝试，先停在具体范围审批，不自行扩展。任务执行、终态、结果披露与账本分别取原证据；没有文件产物就如实记录实际文本结果，不造打开产物记录。

全接入两仓 /联合 /soak共享硬上限仍为 **128次模型尝试、1,000,000 input+output+thinking tokens**；重试计数、unknown继续占用，必须同一 durable 额度账本。在最终provider边界证据成立前禁止调用。真实收件人、购物、无界调用和擅装守护均禁止。凭据只从既有安全配置入口读取，不进仓库/日志/聊天。

已知下一阶段硬缺口（必须找当前 Native 聊天核实并由其在自己的范围完成，本会话不写其仓库）：

- Native campaign `owner-anyvia-20261022-128-1000000` 旧 principal 仍为 `vault:68544d21…`，实际cloud account如上；上一原观察 reserved0、reservations0。需要原 Native 用户明确确认的 UnusedOwner 主体迁移，不能直接改表或悄悄重绑；旧 unknown不能退款后重试。
- Native本地 `nativeExecutionModelFetch` 已产生实际 `{url,method,body}` 并与同SQLite permit关联，但 cloud Organization route、ProxyEngine、server/api/proxy.ts 的 effective prompt/Memory/attachments→fallback→`server/agents/native-executor.ts` 最终 `chat.completions.create` 及 SDK retry/fallback 尚未完成同账本/Source/recipient许可接线。客户端 token估计或静态codec测试不是最后 body/重试边界证明。保持 Native14/hardBudget默认拒绝，不能降 optional/unsupported过门禁。
- 只读 grant没有任务/model/Source权限。若现有同 connection权限升级的产品路径不足，仅补齐最小原授权/reapproval机制；不得旁路再造一个authority或用恢复API扩大scope。
- Native原UI还有实际DeepSeek接收方仅登记于平台身份目录、组织/桌面保护标准条款审查未完成的警告。它不等于模型不存在，也没有让本轮readonly调用模型；后续任务必须核当前真实recipient/Source批准和最终body，不能因为cloud模型已显示就跳过该准入。
- 已有 deepseek-recipe0.2.0 离线7例仅4encode/3deny参考，providerApiParity未建立、productionBinding未实现，首轮aliasFAIL保留。peer报告公开 manifest `C:/WorkSpace/OctoDesk/artifacts/anyvia-octodesk-integration/native-deepseek-reference-v1/manifest.json` SHA `15ebc968cede4668b393f35f8a185a1fc7cea73df494794be57c77c92bf76bc7` 尚未本仓摄入，不能引用成已独立核验。

共享协议/包/导出面有改动必须正常生成→独立安装→当前/N−1向量→peer兼容→新私有候选及完整required gates；不覆盖SDK44。稳定完整gate期间不改源或交错重建。只需产品内部修复也要适用测试/独立复核与必要完整门禁；不重复无关研究或通过缩分母节省成本。

## 本人步骤集中安排

先完成所有可独立的文件、构建、校验和确切范围，随后按实际需要集中列这一组：

1. 若当前页已锁：原OwnerToken登录、原恢复口令解锁；文件就绪时才刷新原系统本人验证并停留连接页，不重新登记任何凭据。
2. 已收到的302e只读范围确认和本人原UV事实保留，不重复确认旧记录。后续真正新grant需要在具体范围就绪时按工具规则一次确认；任务权限同样须具体原授权，不能从只读确认推导。先完成原302e恢复/签名负事实，不索取过期invite批准。
3. Host签名invite就绪后，在Native原窗口用⌘⇧G选择上面原workspace，再核指纹/范围并完成Native原批准。由Native聊天统一引导，其他聊天不重复催选。
4. 真实任务前若仍需campaign主体迁移，在原Native设置中明确确认该同一未使用campaign迁移；费用/次数/token最小范围就绪后再确认原任务授权。

新认证凭据、恢复口令及系统生物/安全密钥步骤必须本人操作；不索取秘密。由于工具要求必须本人确认的步骤不能自行代点，但等待时继续所有不依赖它的最小工程。不要反复先索取5分钟UV再排障，亦不把授权到期当作重建对象的理由。

## 最终交付及全量边界

交付这一次真实任务的可复核矩阵：普通UI→原intent→Host→同Native对象→最终provider额度/许可→原run/task→终态结果/实际用量；保留每个unknown及查询结果。最小任务成功也不关闭未完整运行的J项。工程做了什么、构建/安装/真机/模型/联合/长稳分别写。

整体仍 `IN_PROGRESS`；全部30项完整J/P仍NOT_RUN，原生任务执行/模型调用目前0，72h未开始。不得写 `IMPLEMENTED_PENDING_JOINT_ACCEPTANCE` 或 `INTEGRATION_ACCEPTED`。

全面后续仍有真实A2A HTTP/JSONRPC生产组合、Schedules完整UI/transfer/replay事件、Memory真实engine注入/forget旧context、Source原审批/持久nonce/lossless compiler、现代MCP Tasks/scopedMemory、14敏感动作双方证据、多平台安装恢复卸载、旧provider回归、3完整客户端/2Native节点/每workspace20启用schedules/8排队运行任务/SLO/可恢复真实72h。**Schedules worker已接普通runtime，A2A credential prepare/list/revoke及Memory部分源/registry/relay也已接，不要重复把它们说成全缺。** SDK45/Source17仅在 B 的 `sdk45-source-lifecycle-draft/` ignored草稿，未应用/封包/安装；本次不扩面处理它。保持所有全量要求，先把这一次真实闭环做成。

---
