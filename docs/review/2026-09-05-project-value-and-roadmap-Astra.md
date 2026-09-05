# Octoooo 项目价值、方案缺口与后续建议 · Astra

日期：2026-09-05。评估基线：`feat/contract-1.1.0`，`7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d`。

本文是建议文档，不是代码实施指令、阶段发布验收或新的决策状态源。已定方向仍以 `docs/05-open-questions-and-next.md` 为准。文中的“建议”尚未实施；其他会话之后的改动不在本基线内。

## 1. 结论

**项目有明确的个人使用价值，现有技术底座也值得保留。下一步最有价值的工作，是把跨设备注意力管理做成可以信赖的日常闭环，再扩大 Agent 控制和终端覆盖。**

Octoooo 的独特组合是：来自不同 Agent 的活动，在合适的设备上以合适的详细程度出现；人读过一次，系统有统一记录；需要处理时，可以回到正确的原会话。它尤其适合“桌面上有多个长任务，人会离开电脑，身边还有手机、手表或环境屏”的场景。

目前已经具备网关、Activity 状态、确定性路由、设备配对与撤销、Web/Mac/ntfy 适配、Tab5 固件、备份和契约协商等基础。但是，**可靠存储、实际可见、能够消费、确认处理，是四个不同的完成条件**。本次发现的主要问题恰好集中在它们之间：

1. **升级后旧消息可能仍在数据库，却从设备收件箱和历史中消失。** 已经用升级前后的正式网关路径复现。
2. **勿扰时的兜底消息没有对应的主动查阅出口。** 退出勿扰后，普通设备列表和历史仍找不到它。禁止自动重投是合理策略，但不能代替收件箱。
3. **默认高敏消息在默认弱认证设备上只显示摘要，缺少顺畅的受控全文消费路径。** 当前行为符合合同；缺的是产品闭环，不能靠普遍降低敏感等级解决。
4. **真正的原 Agent 会话接入仍未验证。** 现有准备工作和官方接口资料都不能证明本项目已经能够观察或控制日常会话。
5. **持续运行的边界还不完整。** 包括重复输入、发送确认、重连重复打断、全量同步、JSONL 随历史增长的扫描开销，以及带真实运行配置的恢复演练。

建议先解决前两项及相关启动迁移缺陷，补上安全的主动查看、稳定输入与有限容量同步；同时按已有 Q8 做手表最小实测。然后沿 `docs/11` 的 T0→T1→T2→T3 推进，先验证原会话，再开发双端原生终端和受控输入。不要把设备数量、协议字段数量或评审次数当成价值交付的替代指标。

## 2. 评估范围、证据与限制

### 2.1 基线与阅读方法

本次对当前 HEAD 的 210 个 tracked 文件进行了全仓盘点，文本共约 65,022 行：`src` 25 文件、`web` 17 文件、`firmware` 22 文件、`scripts` 13 文件、`tests` 48 文件、`docs` 64 文件，其余为根配置、示例和实验等。

重点详读了项目背景、当前决策、运行手册、Agent 终端方案、接入发现、前端、设备接入、手表、契约升级方案和施工合同的主链；沿源码核对了创建→路由→投递→呈现→已读／历史→回复→持久化／恢复。固件、实验、示例与测试按相关场景核对。历史评审、原始输入、设计样稿和长合同按主题检索与交叉核验；**不把全仓盘点表述为每一行均经逐行审计**。第三方依赖代码未逐行审计。

先检查了已有文档地图和 canonical，再新建本建议文档；没有修改原方案、产品源码或其他会话的评估文件。为避免并行开发影响取证，通过 `git archive` 建立了独立快照，测试和合成数据都在临时目录完成。

### 2.2 本次实际验证

| 项目 | 本次证据 | 可以得出的结论 |
| --- | --- | --- |
| 当前基线 | `git log` 返回上述完整 HEAD | 文中事实绑定这个版本 |
| 升级前基线 | `91abbe099988f81ae06805687503e47ff1b9cbc3` | 可用真实旧网关生成旧数据，再由新网关迁移 |
| 类型与定向测试 | `tsc --noEmit` 成功；5 个测试文件、179 项测试通过 | 所选路径的既有测试通过；不等于完整门禁通过 |
| 八组合成探测 | 作者七组，加独立 reviewer 的回复故障探测；正式 HTTP/WS 路径、真实 Store/EventJournal；输出见附录 A | 支持本文具体缺口，不代表生产故障统计 |
| 官方能力复核 | Codex app-server、Claude Remote Control、ntfy、Apple Watch、SQLite 官方资料 | 校正方案边界；不等于本项目端到端接通 |

未做完整 `pnpm gate`、浏览器三引擎全量回归、固件构建与刷写、真机通知、真实 Agent 会话接入、Mac mini 常驻安装或长期 soak。没有向真实 ntfy 服务发消息；标题案例使用合成内容和 mock transport。本文不能证明产品已达到发布、长稳或安全认证标准。

## 3. 项目的价值应该怎样判断

### 3.1 最值得保留的定位

项目最强的使用理由，是减少人在多个设备与多个 Agent 之间反复检查、重复阅读和寻找上下文的成本。Activity 负责“这件事是否值得我注意、我是否已经看过”；原 Agent 负责“任务如何执行、现在执行到哪里”。这个边界已经写入 `docs/01` 和 `docs/11`，应保持。

例如，桌面上两个 Agent 同时工作：一个需要用户澄清，一个只是完成了普通构建。用户离开桌面后，手表只提醒需要处理的那一件；回家后，环境屏能查到两件的最新状态；打开需要澄清的条目，可以回到具名原会话。项目的价值来自整条路径，而不只是把两条通知复制到更多屏幕。

官方产品正在覆盖单家 Agent 的跨设备使用。Claude Remote Control 已提供从手机或浏览器继续本地会话的官方路径；Codex app-server 也提供 thread/turn 集成接口。由此推断，Octoooo 更有价值的方向是跨来源的注意力策略、环境设备呈现、统一读态与可靠转交。是否形成独立商业需求，当前没有用户或市场数据支持，不宜宣称已被证明。[Claude 官方说明](https://code.claude.com/docs/en/remote-control)、[Codex 官方接口说明](https://learn.chatgpt.com/docs/app-server)

### 3.2 用少量使用证据判断是否值得继续投入

建议沿现有单人优先方向，先用真实日常任务记录以下结果，允许手工记录，不先做遥测平台：

| 结果 | 记录什么 | 解释边界 |
| --- | --- | --- |
| 找得到 | 已接收的代表性消息，能否在授权入口找到并读到允许的内容 | 数据库存在不算用户已可恢复 |
| 少打断 | 每个 Activity 实际触发了几次需要人注意的提醒 | 桌面角落被动展示与手腕震动分开记 |
| 能处理 | 从提醒进入正确原会话，需要几步；是否出现找错会话 | 单纯打开 Agent 首页不等于正确转交 |
| 状态可信 | 已读同步、断线后恢复、新鲜度是否符合约定 | 外部任务完成与 Activity 已读分别记录 |
| 维护可承受 | 为配对、恢复、检查通知、修兼容投入了多少人工 | 与节省的人工检查时间一起看 |

先覆盖已规划的 home、away、dnd、设备离线、网关重启和跨设备已读，再据实选择下一阶段。连续使用窗口和阈值应在该阶段合同中确定；本建议不凭空承诺可靠性百分比。手表方案已有 spike 门槛可以继续使用，但一次 spike 通过不能当成长稳 SLA。

### 3.3 当前应该继续保留的设计

- 单用户、本地优先、已有 Agent 优先；不增加多租户、计费或自建 reasoning loop。
- Activity、Provider 能力与 Decision Ledger 的薄核心；事件可解释，规则可复现。
- SQLite 为当前本地权威存储；不因有事件日志就引入分布式消息系统。
- 协议、设备权限与呈现等级分开；高敏内容默认保守，read 不等于 approve。
- 设备撤销、scope、私有文件权限、路径安全、恢复校验等已有边界。它们已经承载真实风险，不应因“单人项目”而删除。
- Web 三种皮肤、已有设备界面与适配层继续复用。当前缺口不需要重写前端框架或再造通用 UI 引擎。

## 4. 当前能力与真实成熟度

| 领域 | 当前基线已有 | 缺口或尚未验证 | 对下一步的含义 |
| --- | --- | --- | --- |
| Activity 与读态 | 创建、投递、读／dismiss、历史、协议下投影 | 旧路由与新设备可见性断层；兜底消息缺主动查看 | 先补可见性语义 |
| 路由与呈现 | 1.1 事属性、device/channel endpoint、逐目标呈现与动作策略 | 当前规则主要依赖静态能力和手工 context，不能证明实际少打断 | 先测提醒次数，再优化选择 |
| 设备接入 | E0 owner 批准、token、撤销；1.1 profile | E1 仍受 Q9 三问约束 | 不把自动接入当作现阶段前置 |
| Web/Mac/ntfy | 已有可用适配路径与 Web 界面 | 默认摘要的消费出口、回复确认、重连打断等 | 补闭环，减少重复造界面 |
| Tab5 | 网络、配对、列表／详情、读／dismiss 固件 | 容量与帧上限；当前基线真机和长稳未在本次验证 | 以有限消息集实测，不凭桌面测试报绿 |
| 手表 | v1 镜像、v1.5 轻输入方案；零手表代码路线 | 实际镜像、速记、腕上体验尚缺本次证据 | 按 Q8 先做小实测 |
| Agent 接入 | inspect 工具、七模式矩阵、脱敏发现、分档方案 | `NOT_VERIFIED`；没有具名原会话通过证据 | 优先验证一条真实只读路径 |
| 移动原生终端 | iOS／Android 同期的产品方案 | 原生应用及真机链路仍在后续阶段 | T0/T1 后按同期方向推进 |
| 持久化与恢复 | SQLite、JSONL 对账、私有文件安全、备份验证 | 扫描成本、配置路径一致性、恢复后的实际可见性 | 小改现有机制，并增加恢复场景 |

**不是本轮漏做的事项：** Web 合法继续协商 1.0；`decision.drafted` 仅进入 schema 而没有 producer；真实 Host Bridge、自动 presence、多动作执行、Web Push、E1、原生终端均不能仅因目录或字段不存在而判定契约升版失败。`/health` 中的 `version` 和事件 `payload_version` 也不能直接当作三份核心契约版本。依据是 `docs/contracts/README.md`、`docs/20` 的阶段合同及 `docs/05` 的后置清单。

## 5. 优先建议：先补正确性与消费闭环

以下编号便于后续施工合同引用，不另建一套产品状态机。“优先”表示建议的处理次序，不是宣告某个发布 cycle 的 P0/P1 裁决。

### A01 · 为旧路由补兼容的可见性语义

**性质：已复现的升级回归；建议作为下一批正确性修复的首项。**

旧版本生成的 `routing.decided.targets` 是 `web-surface`、`mac-notification` 等通道；新版本的收件箱和历史都要求包含 `device:<id>`。旧事件仍可被 `routing.why()` 读出，但与新过滤条件不匹配。用旧网关正常配对、创建消息并确认可见，停机后用新网关迁移，同一设备收件箱从 1 条变 0 条，历史也是 0 条，数据库仍保留 1 条未读。

证据：[设备同步过滤](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:1529)、[历史过滤](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:1552)，附录 A.1。

**最小建议：** 明确定义旧通道决策的兼容读取规则，或在迁移时形成有版本、可追溯的有效可见性结果。结合旧版本实际权限、原投递记录、设备绑定与当前撤销状态确定允许谁看；不能把旧通道简单解释成所有未来新设备。保留原始事件，不靠覆盖历史审计记录修正现象。

**验收：** 用升级前真实版本生成“未读、已读、dismissed、已撤销设备、多设备”样例；升级后，同一仍获授权设备能看到应看到的旧内容；未授权与新设备不获得额外内容；新消息仍按 1.1 规则路由。校验结果应覆盖 HTTP、WS 与历史入口，而不只是 migration SQL 和 schema validate。

### A02 · 让兜底收件箱成为一个实际可进入的产品入口

**性质：已复现的产品闭环缺口；与 A01 不同根因。**

`dnd` 明确仅持久化到 `channel:activity-inbox`，路由理由也写“等待 owner 主动查看”。但普通设备 `/v1/activities` 和 `scope=history` 都按设备目标过滤。退出勿扰后，该 Activity 仍未读，却不在这些入口中。`octo inbox` 查询的是无工具回复 `test-inbox`，不能作为 Activity 兜底收件箱的解决方案。

证据：[dnd 路由定义](/Users/wangyixiao/WorkSpace/Octoooo/src/routing.ts:88)、[无目标兜底](/Users/wangyixiao/WorkSpace/Octoooo/src/routing.ts:406)、[设备列表过滤](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:1529)，附录 A.2。

**最小建议：** 给 owner 一个明确授权的主动 Activity 收件箱入口，至少能查看“仅保存、未向当前设备推送”的条目、原因及允许的内容。把“是否打断这个设备”和“人主动打开时能否查阅”分成两项决策。先做受控查询加一个可见入口即可；无需新增桌面类型或把 dnd 消息自动广播一遍。

**验收：** dnd、无可用目标、设备离线分别创建消息；恢复后授权用户可主动找回、读或 dismiss，状态跨设备一致；全过程没有补发不应出现的提醒，弱设备没有获得高敏全文。只接入新查询 API 而界面没有入口，不算完成。

### A03 · 补上摘要到全文的受控消费路径，同时处理标题的敏感性

**性质：合同允许行为中的产品缺口，以及已确认的呈现策略风险；不是已经发生的真实泄密事件。**

默认 source 消息为 high，默认配对设备为 weak，普通设备收到的正文为“有更新”。1.0 下投影还会去掉 `source` 等新字段。本次合成消息的真实正文仍存在库内，但默认设备读不到。owner 已有 profile override 能力，可以将合适设备显式配置为更高认证档位；不能说系统完全没有全文配置路径。问题是当前常用消费流程缺少一个清楚、受控的“本人现在查看详情”动作，普通 Web 的 owner 解锁也不等于该设备自动提升认证等级。

另一个容易忽略的边界是标题。CLI `defaultSendTitle()` 从正文首句生成标题，而 ntfy `summary` 保留标题、去掉正文。合成案例中正文未发出，但 `PROJECT-ALPHA private finding.` 仍进入 title。当前 summary 契约允许这一行为，所以应把它作为策略完善，而不是声称 adapter 违反合同。

证据：[高敏降级规则](/Users/wangyixiao/WorkSpace/Octoooo/src/routing.ts:217)、[标题派生](/Users/wangyixiao/WorkSpace/Octoooo/src/cli.ts:37)、[ntfy 摘要](/Users/wangyixiao/WorkSpace/Octoooo/src/adapters/ntfy.ts:15)，附录 A.3、A.6。

**最小建议：** 与 A02 复用同一个主动查看入口，采用明确认证的只读详情授权；显示为什么当前只能看摘要，以及何处可以安全查看。高敏外部提醒使用固定公开文案，或使用经过明确声明可公开的标题。现有 `title` 不应默认为脱敏字段；需要变更投影语义时，更新合同和兼容 fixture。

**验收：** 同一条高敏消息在锁屏／weak Surface 中不暴露私密标题或正文；在授权详情入口中可读完整内容；查看并标记 read 不产生批准事件；撤销或认证失效后不能继续从在线查询拿到全文。客户端已接收数据无法通过后续撤销凭空收回，应据此控制本地缓存，不承诺远程擦除。

不建议通过把全部来源改成 low、把所有设备永久标为 strong，或增加 LLM 自动脱敏服务解决这个闭环。

### A04 · 使迁移使用真正生效的运行配置，并用恢复后的结果验收

**性质：启动路径缺陷已复现；备份配置一致性属于同类待补验证。**

`Store.assertLegacyActivitiesMigratable()` 从 `process.cwd()/devices.yaml` 加载 ProviderRegistry，而 Gateway 已有独立的 `providerInventoryPath`。本次给出确实存在的 inventory 绝对路径，把 cwd 改成独立数据目录后，旧数据迁移仍报“持久化文件不存在”。这会影响文档允许的自定义 inventory／运行目录组合。

证据：[硬编码路径](/Users/wangyixiao/WorkSpace/Octoooo/src/store.ts:796)，附录 A.5；`docs/08` 中的 `--devices-path` 与 `OCTO_DEVICES_PATH`。

**最小建议：** 让迁移接收已验证、实际生效的 inventory 或 registry，复用网关配置解析，保留 fail-closed 校验。顺带核对现有备份对 `devices.yaml` 的收集与真正运行文件是否一致；代码列出了固定相对文件，但本次没有独立复现“备份恢复用了错误 inventory”，不能直接按已确认缺陷落单。

恢复演练继续用现有备份方案：代码版本、三份契约、实际 inventory、数据库、日志和必要运行配置应能还原成可启动且可消费消息的一组。SQLite 一致快照与 JSONL 对账是不同保证，不能只用文件存在或 `integrity_check` 替代业务恢复验证。SQLite 官方提供一致快照能力，当前本仓采用的 `serialize()` 路径应按本仓实现检查，不误写成已经调用了官方 Backup API。[SQLite 官方备份说明](https://www.sqlite.org/backup.html)

**验收：** 覆盖 repo cwd、独立 cwd、自定义 inventory、旧数据升级、停机回滚；恢复后再次执行 A01/A02 的可见性检查。私有文件权限、token 与设备撤销状态也应符合原运行策略。练习先用可丢弃数据，真实数据恢复仍按现有 runbook 的救援副本与停机规则。

### A05 · 在引入自动重试和真实消息源之前，定义接收幂等与接受状态

**性质：重复创建已复现；当前 API 尚未承诺幂等，不视为违反既有接口保证。**

相同 `correlation_id`、相同内容连续调用 `/v1/events`，两次均返回 201，产生两个 Activity。`correlation_id` 是关联线索，可以贯穿多个事件，不能简单给它加唯一约束。SessionEnd 示例只有固定退出观察，不等于任务完成／审批等待事件源，也没有形成可靠重试协议。

**最小建议：** 在第一个可靠 source adapter 中加入明确的来源事件键，例如认证得到的 `source_id` 加该来源稳定的 `event_id`，重复请求返回同一接收结果；同键不同内容应有明确冲突语义。只有来源协议确实提供重试时才增加相应重试机制，不让每个 adapter 各自生成不稳定新键。

还应说明“接收成功”意味着什么。现有 `Activity + activity.created` 已在一个 SQLite transaction 中落库；之后写 JSONL，再由 HTTP 层计算并记录路由。故障可能发生在已接收与响应成功之间。需要能查询或重试获得同一结果，并对“已接收、待路由／待导出”的中间状态有恢复办法。

证据：[创建事务及后续日志](/Users/wangyixiao/WorkSpace/Octoooo/src/activity-service.ts:122)、[接收后路由](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:672)，附录 A.4。有关故障窗口的推断来自调用次序；本次未额外做全组合崩溃注入。

**验收：** 接收成功但响应丢失后，同一 source 重试只得到一个 Activity；不同来源或不同事件不被误合并；接收后重启可完成待处理状态；保留现有 SQLite 原子性与审计事件。先用 SQLite 中的接收记录／现有事件补偿即可，不需要外置队列或工作流引擎。

### A06 · 回复要有一次可靠接收的结果，草稿等确认后再清除

**性质：客户端确认缺口，以及正式回复入口已复现的服务端部分提交与重复接收；现有“离线时禁止发送”已经实现。**

Web 当前只有 `send()` 检查 socket 是否 OPEN；发送后立即清空输入。收到 `reply.accepted` 时只是全局 toast，没有与某次提交绑定。它能防止已知离线时清空草稿，但不能覆盖 send 后断线、服务端拒绝或确认丢失。

服务端也存在歧义失败：`recordReply()` 先写 reply，再写 SQLite event，随后追加 JSONL，接收记录与事件未被同一个 SQLite transaction 包住。JSONL 失败时，正式 `/v1/replies` 返回 500，但 reply 和 event 可能已经落库。独立 reviewer 经正式配对、授权与 HTTP 提交，在该位置注入故障并重试一次，得到 `statuses=[500,500]`、`replies=2`、`reply_events=2`、`jsonl_reply_events=0`。因此“收到错误”不能直接解释为“尚未接收”；单补客户端 ACK 也不能解决重复接收。

证据：[列表回复表单](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:427)、[接受处理](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:262)、[服务端回复落库顺序](/Users/wangyixiao/WorkSpace/Octoooo/src/activity-service.ts:249)、[HTTP 回复响应](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:1029)，附录 A.8。独立 composer 和详情页有相同的客户端模式。

**最小建议：** 客户端为一次逻辑提交生成稳定的 submission ID；以认证设备身份与该 ID 绑定接收结果，不能复用 `correlation_id` 充当幂等键。在一个 SQLite transaction 中建立或复用该提交的接收记录、reply 与 `reply.received` event；同键同内容返回同一接受结果，同键不同 `activity_id`／正文返回明确冲突。接收记录可以复用或小幅扩展现有 reply 表，不必另建 receipt 服务。

只有 durable SQLite commit 后才能发送 accepted。JSONL 保持可恢复的日志投影：提交后导出失败，重试仍复用同一 reply/event，并由现有或等价 reconcile 补齐日志；不能把错误响应变成新提交。协议字段需按现有协商和兼容约定增加，同时覆盖 HTTP／WS 入口；旧客户端没有稳定 ID 时，不宣称已经获得同等幂等保证。

界面区分 pending、accepted、rejected、unknown；只有对应的 accepted 才清除那次草稿。unknown 保留文字，显式重试沿用原提交 ID，不自动重发；编辑为新内容后才视作新提交。

**验收：** 覆盖 event 写入前失败、SQLite 提交后 JSONL 失败、响应丢失、断线重连和同次提交重试。事务提交前失败应不留下孤立 reply；已提交请求重放后应恰好一份 reply、一条对应 SQLite event，JSONL 可恢复为同一 event。三个输入入口还需验证延迟／重复确认、重复点击和旧 ACK 不清掉新草稿；不同设备不能借提交 ID 取回别人的接收内容。当前回发继续只到无工具 test-inbox；不能因改了 ACK 就获得 Agent 执行权限。

## 6. 持续运行：有限容量、状态可信与减少打断

### A07 · 给同步和历史一个端到端容量边界

**性质：源码确认的容量不匹配；未做本次固件运行复现。**

服务端列表查询使用全量 `.all()`，WS sync 返回该设备所有符合条件的活动。Tab5 的 Activity 容量是 16，总 WS payload 上限是 32 KiB；其 UI 也只承载 16 条。随着未读消息或正文增长，这些限制迟早会遇到。单纯扩充固件数组不能解决无界协议。

证据：[全量列表](/Users/wangyixiao/WorkSpace/Octoooo/src/store.ts:1415)、[全量 sync](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:1529)、[固件容量](/Users/wangyixiao/WorkSpace/Octoooo/firmware/tab5/main/octo_network.c:29)。

**最小建议：** 按现有端能力定义有界 snapshot：最多条数、最多字节、稳定顺序、剩余数量和后续获取方式。小屏可以只接摘要和“还有 N 条”，详情按需取；Web 历史使用游标分页即可。具体上限按现有帧限制与真实数据选择，不先造通用同步协议。

**验收：** 至少覆盖 17 条、累计超过 32 KiB、读态变化跨页、断线后重新同步、同时间戳记录稳定排序。旧 1.0 客户端也必须有明确兼容行为，不能静默截断后仍让用户以为已同步全部。对不支持翻页的端，显式告诉用户去哪里查看余下内容。

### A08 · 去掉 JSONL 热路径的重复全量扫描，明确日志与备份保留策略

**性质：源码与小规模合成实验共同确认的复杂度问题；不是生产容量预测。**

`writeJsonl()` 每写一条都重新读完整日志、逐行解析 event ID；`reconcileJsonl()` 遍历 SQLite 的所有事件，再逐条调用该函数。因此，持续追加和启动对账会随已有历史产生大量重复工作。本次 200／400／800 事件的总追加耗时为 65／184／601 ms，对账为 64／236／938 ms；这些数字只说明该环境下的增长趋势，不用于推算线上故障时间。

证据：[日志实现](/Users/wangyixiao/WorkSpace/Octoooo/src/events.ts:126)，附录 A.7。

**最小建议：** 一次 reconcile 只加载一次已有 ID 集合；追加路径复用受控进程内索引，或者使用明确的导出游标。选择前要说明单写者前提、崩溃后重建和日志轮转行为，保留文件安全检查及事件去重。先修最明显的重复扫描，再根据实测决定是否需要更多优化。

正文会进入 SQLite、事件日志和备份。持续日用前，明确保留多久、如何归档、哪些终端缓存正文、备份放到哪里；沿用现有私有目录，不把完整消息复制到公开报告或默认遥测。尚无用户确定的保留要求时，先写清现状与人工管理方式，不增加定时删除功能。

**验收：** 日志完整、缺少尾部事件、重复事件及正常重启对账后，SQLite 权威不丢、JSONL 不重复；用固定小负载比较扫描次数和耗时，并确认增长不再来自逐事件重扫全文件。若新增轮转，再增加对应恢复场景，不扩展到任意外部篡改语言的无限测试。

### A09 · 分清同步、可见与提醒，并标明状态新鲜度

**性质：现有规则的产品局限；是否足以困扰用户仍需使用实证。**

当前路由会为所有符合条件的设备生成目标；配对与静态 capability 不等于在线、人在附近或值得打断。urgency 对候选加权排序，也不自动意味着只选一个提醒端。Mac adapter 在收到 sync 时逐条 present，重连后未读活动有再次触发通知的路径。对通知风暴的担忧有代码基础，但本次没有测量真实桌面或腕上重复提醒次数。

证据：[设备目标展开](/Users/wangyixiao/WorkSpace/Octoooo/src/routing.ts:327)、[Mac sync 呈现](/Users/wangyixiao/WorkSpace/Octoooo/src/adapters/mac-surface.ts:110)。

**最小建议：** 先规定“同步恢复状态不自动等于重新打断”；按 Activity 与提醒端记录本地或网关侧最近一次呈现，区分主提醒与被动查阅。若实测多端提醒确实过多，再加入简单主提醒端偏好。连接状态先用当前连接和最后确认时间表示，超时显示 stale／offline；自动 presence 感知按已有后续计划处理。

现有 Provider 质量标签与设备能力应继续解释为配置声明；runtime health、上游会话状态和 projection 的更新时间要分别标注。未来 Agent 进度、用量、费用未知时显示未知或估算来源，不能用 0 或长亮绿点掩盖断线。

**验收：** 同一未读活动在单次断线重连后恢复列表，不重复产生未约定的提醒；新活动仍会提醒；read 与 delivered 不混同；手工 context 和 stale 状态可见。只在有真实误判样例时增加自动位置、焦点检测或复杂路由规则。

## 7. 原 Agent、手表与双端终端怎样继续

### A10 · 用一条具名原会话证明接入价值，再扩展桥接层

**性质：最重要的主链证据缺口；现有方案已正确识别，建议是执行它，而不是重写它。**

`docs/13` 和连接矩阵明确保留 `NOT_VERIFIED`，七种模式的 `confirmed_capability` 均未确认。当前 inspect 成功证明的是版本／帮助／schema 探测准备，并不证明具名 Desktop 或 TUI 会话能被观察。此状态应继续诚实保留。

Codex 官方 app-server 有 `thread/read`、`thread/resume`、`turn/start`、`turn/steer` 等接口，但接口存在不证明项目能接管已经打开的任意 Desktop 会话。官方资料还将 WebSocket transport 标为 experimental，并警示非 loopback 暴露与认证配置。具体版本、transport 和宿主绑定必须在 T0 当场验证。[官方接口及传输说明](https://learn.chatgpt.com/docs/app-server)

Claude 官方 Remote Control 可以提供官方转交路径，但其面向用户的能力不自动成为第三方控制 API。应继续按 observe／official-handoff／resume-idle／live-control／unavailable 五档记录，而非把 resume 新进程称为控制活跃原会话。[Claude 官方说明](https://code.claude.com/docs/en/remote-control)

**最小建议：** 在已有 T0 合同边界下，选择一个用户日常使用的产品、宿主和具名会话，验证只读观察与正确转交。两家 Agent 继续保留在矩阵中，不要求第一次就把七种模式全做成。复用已有 inspect、findings、脱敏证据方式；不要扫描全部历史、复制凭证或要求重建用户的 Agent 配置。

随后 T1 才把来源身份、会话标识、最新状态、更新时间及可用操作档位变成薄投影。当前 `/v1/events` 认证后固定使用 `sourceId: "webhook"`，不能让所有未来 Agent 继续以同一个无法辨别的来源显示；也不能允许客户端任意自报可信 source。优先复用已有 Provider、source 与 action contract，真实 adapter 只映射正式可观察事件。不要用 SessionEnd 猜测每轮完成或审批等待。

**验收：** 同一宿主、同一原会话的 ID 和观察事件可核验；关闭连接显示 stale；点击能到正确原会话或清楚显示 handoff 能力边界；不创建替代会话；从 observe 到写入的权限没有被自动提升。若上游不支持 live-control，仍可交付可信的只读＋官方转交价值。

### A11 · 尊重手表优先与双端同期，用真机证据控制投入

**性质：既定方向的交付建议，不改 owner 裁定。**

Q8 已定手表为最优先注意力面，v1 先复用通知镜像，v1.5 轻输入；Q7 已定 iOS 与 Android 同期首期。两者可以成立：手表小实测提前验证注意力价值，原生双端仍在 T0/T1 之后按同期合同交付，不能用 PWA 或 receiver-only 报 iOS 已完成。

Apple Watch 的通知通常在 iPhone 或手表一方出现，受解锁、连接、手表锁定等条件影响。系统级 dismiss 同步也不等于 Octoooo Activity 已读。验收应分别记录“网关接受、手机收到、腕上出现、项目读态变化”，不能把网关路由成功直接当作腕上提醒成功。[Apple 官方说明](https://support.apple.com/en-us/108369)

ntfy 官方现有能力包括通知动作及按序列更新／清除的机制；本仓 receiver-only 是否利用这些能力是另一回事。不要继续用“ntfy 永远不能撤回／同步”之类绝对判断解释当前局限；若后续要做权威读态映射，应针对实际服务端和客户端版本实测。[ntfy 官方发布文档](https://docs.ntfy.sh/publish/)

**最小建议：** 使用 `docs/16` 已有测试清单和阈值，先验证锁屏、解锁、离线恢复、勿扰、连续消息和语音速记保存。第一轮不写手表 App。v1.5a 速记仍到 test-inbox；多动作按钮和 v1.5b 裁决继续按 draft 处理。

双端原生开发则先复用同一投影协议与 golden fixtures，再各自实现合适交互。SwiftUI／Kotlin+Compose 仍是待技术验证的作者建议，不在本评估中升级成 owner 指定。系统权限、签名安装、后台通知和组网必须在真机验收中覆盖，桌面 WebKit 与 mock 不替代。

**验收：** 手表达到既有 spike 合同并留具名真机证据；iOS／Android 各自完成列表、详情、stale、跨端 read、正确 handoff 和安装路径。进入 T3 前，写入必须绑定会话、请求和有效期，并满足原合同强认证及审计要求。read、语音转写、draft 都不直接变成原 Agent 的批准。

## 8. 方案与执行文档本身需要校准

### A12 · 更新当前状态入口，减少重复状态而保留验收边界

**性质：本基线已确认的文档漂移；应在既有 canonical 最小更新。**

README 开头和文档地图仍写代码／`devices.yaml` 是 1.0、契约升版待派发；但本会话 `git log` 已看到 `d492d04` 的升版提交和当前 HEAD 的收口提交，源码及三份 live schema 已有 1.1 实现。`docs/05` 的升版候选状态也需要按实际实施记录核对。这容易造成重复派发、误读阶段状态，尤其是在多个会话并行时。

证据：[README 状态](/Users/wangyixiao/WorkSpace/Octoooo/README.md:15)、[交接地图](/Users/wangyixiao/WorkSpace/Octoooo/README.md:97)；附录 B 的实际 `git log`。这里仅确认“待施工”的叙述与已有代码不符，**不根据提交信息推定完整软件／物理门禁已通过**。

**最小建议：** 在 README 只保留“当前版本、当前阶段、去哪里看状态”；`docs/05` 继续作为唯一决策状态源，引用可核验的实施和验收记录。历史 IMPL-PROMPT 保留其当时合同，不为了看起来一致而重写历史。本文建议被采纳时，合并进对应 canonical 或下一阶段合同，避免再建平行路线图和第二份状态台账。

工程流程已有大量安全与评审经验，应保留其关键约束。进一步提高价值的方法，是给每一阶段一个有限的用户结果与 acceptance surface：实际能找到什么、在哪台设备读到什么、故障后恢复到什么；复用已有 schema/golden fixture，在最终候选跑规定门禁。不要用更多重复 prompt、全语言启发式检查或无关 P2 返工替代关键主链验证。

**验收：** 新会话只读 README→docs/05→当前合同，即可分清“代码已做、软件已验、真机未验、下一步尚未授权”；版本与状态不存在相互矛盾的当前陈述。文档 lint 只检查有限约定，不承诺从无限自然语言推断全部事实。

## 9. 建议推进顺序与阶段完成条件

以下是依赖顺序建议，不设日历排期，不改变已有 owner 授权范围。新施工仍需把实际选择写进对应阶段的可判定验收合同。

| 顺序 | 阶段结果 | 推荐内容 | 完成依据 |
| --- | --- | --- | --- |
| 1 | 当前版本不会把已接收内容变成找不到的内容 | A01、A02、A04；同步 A12 当前状态 | 旧→新、dnd、兜底、自定义路径的正式入口回归；恢复后可见 |
| 2 | 人能安全消费内容，文字输入不会失去确认 | A03、A06；接可靠 source 前补 A05 | 摘要／全文授权、标题边界、三处输入确认；原子接收、幂等重放与日志恢复 |
| 3 | 在既有设备上证明注意力闭环 | A07、A08 的必要边界；A09 的重连与状态；按 Q8 做 A11 手表 spike | 有限容量与重启恢复；真实提醒次数、腕上结果、读态证据 |
| 4 | 证明一条原 Agent 接入路径 | 按 docs/11 T0；满足原进入条件，完成 A10 | 具名原会话，只读或 official-handoff 能力确证 |
| 5 | 交付可持续使用的双端视图 | docs/11 T1→T2，iOS／Android 同期 | 真实 source 投影、新鲜度、双端真机与正确 handoff |
| 6 | 在实际需要时加入受控输入 | docs/11 T3、docs/16 v1.5b | 会话／请求／有效期绑定，draft 与 approve 分离，完整故障验证 |

这张表不是要求所有维护项结束后才能做 T0。若满足 `docs/11` 原有进入条件，owner 可选择先验证最不确定的接入路径；A01/A02 等正确性缺口也不应被新的 UI 工作长期掩盖。Q8 的小实测可以提前安排，但不要同时铺开多个新平台施工。

E1 自动 enrollment 在 Q9 三问有裁定之后才进入实施：网关身份验证、自动批默认授权／呈现档位、`octoooo://join` URI。E0 已足以开展当前单人闭环验证；只有配对摩擦成为实际阻碍时，再投入 mDNS／QR 等 E2 能力。Tab5 保持并列 Surface，继续按 docs/10 的物理门禁执行；iPad2 实验的假数据快照和 soak 不能用来证明真实源已接通。

## 10. 防止过度设计与遗漏

### 10.1 当前不建议增加的系统

多用户／企业 RBAC／计费；新的 Agent 执行器或调度器；通用 shell／SSH 控制入口；向量记忆／自动摘要平台；Kafka／Redis／Temporal；统一跨端 UI 引擎；完整语音助手和后台唤醒；自研手表 App；无限设备自动发现组合；全量生产遥测后台。

这些不是永久禁止清单。只有当前单人使用出现具体阻碍、现有能力无法小幅扩展解决，并且收益能单独验收时才重新立项。现有身份、权限、撤销、私有存储和输入审计属于基础边界，不在“精简掉”的范围内。

### 10.2 本文唯一 Deferred P2 ledger

本表只记录本轮较低优先的延伸建议；已有 `docs/05` backlog 仍是产品 canonical，采纳时合并，不长期双写。

| ID | 建议 | 触发条件与边界 |
| --- | --- | --- |
| DP2-01 | 对真实日用路径做一次键盘、焦点、触屏尺寸、对比度、减少动效检查 | 与下一次相关 UI 改动合并；本次未做完整可访问性审计，不声称已有违规 |
| DP2-02 | 提供简单运行摘要：网关、设备最后连接、source 最后事件、日志／磁盘异常 | 手工日志已不足定位真实故障时；不先接外部观测平台，不含消息正文 |
| DP2-03 | 外部通知更新／清除与权威读态的映射 | 在实际 ntfy／手机版本验证后，明确 delivered、dismiss、read 各自语义 |
| DP2-04 | 自动归档／清理及配置化保留期 | 已明确保留需求并备有恢复方案后；当前先记录策略，不自动删除 |
| DP2-05 | 继续环境屏／旧设备 soak 与续航体验优化 | 沿已有 Tab5、iPad2 实验门禁；不扩张成全硬件兼容计划 |

### 10.3 有限覆盖复核表

| 用户结果或关键风险 | 本文位置 | 尚需的证据 |
| --- | --- | --- |
| 项目为何值得做、如何衡量 | §3 | 实际使用收益与维护成本 |
| 升级与运行配置正确 | A01、A04 | 修复后正式入口及恢复回归 |
| 勿扰不丢可查性 | A02 | 授权查询与界面闭环 |
| 高敏内容能安全消费 | A03 | 全文授权、标题投影及终端缓存验证 |
| 来源与回复可靠接收 | A05、A06 | ACK、原子接收、同次提交重放、歧义错误与日志恢复 |
| 小设备与长期运行有界 | A07、A08 | 固件实测、固定负载及恢复结果 |
| 少打断、状态不误导 | A09 | 多端实际呈现次数与 stale 行为 |
| 原 Agent 连续性与权限边界 | A10 | 具名会话、能力分档与正确转交 |
| 手表及双端承诺 | A11 | 系统行为、签名安装、真机证据 |
| 自动接入与伪造网关 | §9 | 既有 Q9 裁定及后续 E1 合同 |
| 文档状态与并行协作 | A12 | canonical 与实际验收状态一致 |
| 保留期、诊断、可访问性 | A08、Deferred P2 ledger | 按触发条件补专项检查 |

覆盖表用于防止关键用户路径漏项，不是“绝无遗漏”的保证。本次也没有发现足以支持“必须推倒重构”的证据。

## 11. 独立文档复核记录

初稿由未继承作者分析上下文的独立 reviewer（`gpt-5.6-sol`，`max`）只读复核，初稿 SHA-256 为 `cc3e05bde291c7adca990918a760bebe22f94dd858aea2c97891b91c76e96187`。六项验收中事实、范围、既有决策、最小设计和诚实边界通过；覆盖项发现一项必须修正的问题：A06 未充分覆盖服务端部分提交与重复回复。没有新增 Deferred P2。

首轮结果为文档 RED；正式 `validate_review_manifest.py` 在绑定 HEAD、fingerprint、ordinal、冻结合同及对账后的 cycle-state 后返回 `status: valid`、`next_action: auto_repair_once`。据此仅修订 A06、关联验收表和附录证据，未修改产品代码。

**修订后的独立增量复核为 GREEN，未发现文档阻塞项，无新增 Deferred P2。** 有效复审由另一名全新零上下文 reviewer（同为 `gpt-5.6-sol`，`max`）执行，只读取受限资料包中的修订差异和相关源码。复审稿 SHA-256 为 `90c41e9c0632bf3ea975815006fc431c37e4deaeaf6aa961a677653fefeecdc1`，`git-diff-v1` fingerprint 为 `40308097eeae20169b2f19f397fe90c07d4a817cc0570411f1aa06aa0dc153e1`，review ordinal 为 2。正式 validator 的实际输出为：

```json
{"next_action":"full_gate","policy_mode":"policy","policy_revision":"2.4.2","policy_source":"policy:policy.frozen.json","rule_ids":[],"status":"valid"}
```

复审重新完成了服务层故障探测，exit code 为 0，结果仍为两份 reply、两条 SQLite event、零条 JSONL reply event。完整 Gateway 动态探测因受限资料包缺少 `scripts/redact-paths.mjs` 而以 exit code 1 结束，未冒充通过；HTTP／WS 错误传播以源码调用链核验，首轮正式 HTTP 入口的动态证据仍见 A.8。另一次复审曾因检索误读旧评审片段被停止，其结论未消费，也未当成有效复审。

独立复核后，冻结的 `document-links` 门禁实跑返回 `status: recorded`、`exit_code: 0`。本任务最终一次 P2 归并检查没有新增条目；DP2-01–DP2-05 保持有触发条件的 deferred 状态。最终交付版只在已复核正文之外补记本节结果、探测来源及并发提交说明，再做文件格式检查。这里的 GREEN 只针对建议文档，不是产品发布验收，也不保证不存在尚未观察到的问题。

并发协作说明：取证后，另一会话的 `e07d6bc54dfb127089e7b0e3fa77047d77736048` 提交收录了两份评估初稿；本会话 `git diff --name-only 7e02e1e HEAD` 确认当时仅新增这两份文档。本文的产品事实仍绑定页首代码基线，最终建议以当前文件修订内容为准。

## 附录 A：本次合成探测的可复核结果

所有样例使用临时数据库、随机测试 token 与合成正文。A.1–A.7 的作者探测命令在取证 HEAD 的 archive 快照中执行；A.8 单独记录独立 reviewer 的探测：

```sh
node --import tsx astra-evidence/probes.ts
```

进程 exit code：`0`。脚本使用项目实际 `Gateway`、`Store`、`EventJournal` 和 adapter；未修改产品源码。以下为输出摘录，保留关键原始字段。

### A.1 旧版本正式入口创建 → 当前版本迁移

步骤：旧 HEAD 启动 Gateway；WS 配对浏览器并由 owner 批准；HTTP 创建消息并查询列表；停旧网关；新 HEAD 打开同一数据库与日志；以原 token 和 device ID 查询列表及历史。

```json
{"created_status":201,"before_count":1,"after_count":0,"history_count":0,"stored_unread":1,"stored_route":["web-surface","mac-notification"]}
```

这证明该合法旧数据路径的升级可见性回归，未证明所有旧设备组合表现相同。

### A.2 dnd → 接收 → home → 列表／历史

```json
{"created_status":201,"targets":["channel:activity-inbox"],"stored_status":"unread","after_home_inbox_contains":false,"after_home_history_contains":false}
```

切 context 使用 owner API，消息使用 source API；查询使用已经批准的浏览器 token。

### A.3 默认呈现

```json
{"stored_sensitivity":"high","device_auth_class":"weak","body_displayed":"有更新","source_displayed":null,"body_stored":"Detailed result only in body"}
```

`source_displayed:null` 来自旧协议消费者的下投影，不表示数据库缺少 source。

### A.4 同关联 ID 重复提交

```json
{"statuses":[201,201],"same_activity_id":false,"count":2}
```

两次相同正文及 `correlation_id`，不同 Activity ID；这不意味着 correlation 原本应当唯一。

### A.5 显式 inventory 与独立 cwd

步骤：复制正常旧数据库与日志作为样例；使用存在的 inventory 绝对路径构造 Gateway；cwd 为不含默认 `devices.yaml` 的临时运行目录；启动新网关。

```json
{"started":false,"error":"持久化文件不存在","configured_inventory_exists":true,"cwd_has_default_inventory":false}
```

### A.6 默认标题 → ntfy summary

步骤：用 `defaultSendTitle()` 从合成正文首句产生 title，调用真实 `NtfyAdapter.publish(activity, "summary")`，通过 mock transport 记录 payload；未向外网发送。

```json
{"title":"PROJECT-ALPHA private finding.","message_present":false}
```

### A.7 日志规模样例

步骤：每组新建 Store 与空日志，连续调用真实 `EventJournal.append()`，之后对完整日志调用 `reconcileJsonl()`。

```json
[
  {"events":200,"append_ms":65,"reconcile_ms":64},
  {"events":400,"append_ms":184,"reconcile_ms":236},
  {"events":800,"append_ms":601,"reconcile_ms":938}
]
```

为单次合成样本，未做生产并发、固件性能或长稳基准。

### A.8 回复已落 SQLite、JSONL 失败后的显式重试

本组由首轮独立 reviewer 在临时目录运行。通过正式 WS 配对与 owner 批准，取得有 `reply:create` scope 的设备 token；向正式 `/v1/replies` 提交合成文字。在 `reply.received` 的 SQLite event 已写入、JSONL 写入前注入异常，收到 500 后再次提交同一文字。未改产品文件、真实数据或实际外部服务。

该探测进程 exit code 为 `0`；独立报告保留的原始输出为：

```text
{"level":"error","event":"gateway.internal","message":"review-injected-jsonl"}
{"level":"error","event":"gateway.internal","message":"review-injected-jsonl"}
{"approval_status":200,"statuses":[500,500],"replies":2,"reply_events":2,"jsonl_reply_events":0}
```

这是正式输入路径的故障注入证据，不是生产事故记录。现有启动 reconcile 能补出已落 SQLite 的 event，但不会把已产生的两份 reply 合成一次；修订建议因此同时覆盖事务、稳定提交身份、响应和日志恢复。

## 附录 B：版本、测试与失败记录

本会话运行 `git log` 得到：

```text
7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d chore: 契约 1.1.0 唯一 final P2 sweep 收口
d492d04 feat: 契约升版至 1.1.0（S0–S6 竖切实施）
91abbe099988f81ae06805687503e47ff1b9cbc3 docs: 同步 docs/19 定稿、D1/D2 裁决与 docs/20 待派发状态
```

环境：Node `v22.23.1`、pnpm `11.20.0`、Vitest `4.1.11`。快照复用了现有依赖目录，没有重装依赖。首次直接运行 pnpm 时遇到依赖检查错误：

```text
[ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY] Aborted removal of modules directory due to no TTY
```

该次 exit code 为 1，属于快照依赖目录检查，不能隐去。按现有合同允许的方式关闭该自动检查后受控重试：

```sh
env CI=true pnpm --config.verify-deps-before-run=false typecheck
env CI=true pnpm --config.verify-deps-before-run=false test tests/contracts.test.ts tests/routing.test.ts tests/gateway.test.ts tests/core.test.ts tests/adapters.test.ts
```

原始输出摘录：

```text
$ tsc --noEmit
$ vitest run tests/contracts.test.ts tests/routing.test.ts tests/gateway.test.ts tests/core.test.ts tests/adapters.test.ts
Test Files  5 passed (5)
     Tests  179 passed (179)
  Duration  8.50s
```

受控 runner 最终 `exit_code: 0`、`status: "completed"`。日志中的 `injected-jsonl`／SQLite audit 错误来自既有测试的故障注入，不是本次检测到的实际运行故障。以上证据只支持类型检查和这五个测试文件，不表示全部门禁、真机或产品评审 GREEN。
