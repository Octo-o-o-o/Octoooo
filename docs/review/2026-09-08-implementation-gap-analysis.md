# Octoooo 实施缺口分析

检查日期：2026-09-08（Asia/Shanghai）。范围：当前 checkout 的计划、交接文档、源码、测试、固件、实验与未跟踪的设备设计资料。本文是检查结果和建议，不改变 `docs/05` 的决策，不授权任何后续施工。

## 1. 结论

基础注意力网关已实现，契约已升至 1.1.0，Web/Mac/ntfy/Tab5 的基础链路及 W-fix 两批修复已有代码。Watch Lite W0 也已有只读演示代码。项目当前最值得补的是 **CORE 已定义的消息可找回性和持久化正确性，以及手表从 Demo 到真实只读数据的 W1 合同**，不是继续扩大设备数量或重做架构。

优先顺序建议：先修状态与证据断链、解决当前 lint 阻塞；若推进核心日用，沿 docs/22 CORE 完成 S1→S2→S4；若沿最新 Watch Lite 方向推进，则先补 W1 有界实施合同。两条产品入口不默认串行、也不默认同时施工。Tab5 和原生双移动端不应成为只读手表的前置。

## 2. 基线、方法与验收边界

- 起始 HEAD：`96d2605da609d660dc0d2b5539fb0c8c3f61614a`。起始未跟踪目录：`docs/device-surface-kit/`、`docs/plan/`。不把这些已有文件算作本次成果，也不覆盖它们。
- 当前没有 `docs/README.md`；文档入口是根 README 的“文档地图”，决策源是 [docs/05](../05-open-questions-and-next.md)。本报告留在既有 `docs/review/`，不另造调度系统。
- 方法：计划→产物→实现→证据双向核对；实际运行现有检查；随后执行三轮有限自复核。自复核不等于独立 GREEN，也不承诺数学意义的“零遗漏”。
- 实际运行：`pnpm --config.verify-deps-before-run=false lint` **exit 1**；`typecheck` **exit 0**；`test` **exit 0，19 文件/902 测试**；`test:browser:all` **exit 0，6 文件/54 测试**；`e2e` **exit 0**。命令各自保存退出码，没有用串联末项冒充全部通过。
- e2e 是临时存储与本机两 WebSocket Surface 的软件链路。三浏览器通过不等于 Safari/iPad、手表或 Tab5 真机通过。本次未运行 build、完整 `pnpm gate`、固件构建、watchOS 构建或人工 UI 检查，不能宣称完整门禁 GREEN。
- 日志位于 gitignored 的 `docs/private/2026-09-08-gap-audit/`，`checks.json` 记录各退出码。没有读取真实消息正文、凭证或原 Agent 会话，没有修改运行库、部署服务、绑定 hook 或发送外部通知。旧报告里的设备数、端口占用、部署状态不当成本次实时结果。

优先级：P1＝当前工程阻塞或所选试用路径的正确性前置；P2＝阶段进入前需补或已有局部不足；P3＝按真实需求触发。P1 不等于发现安全事故，条件前置不等于立即全量立项。

## 3. 四类缺口总表

分类 A＝已有规划，但缺阶段文档或正式可执行合同；B＝已有方案/合同，尚未实施；C＝已有实现，仍有功能或验收缺口；D＝本次建议优先补充的文档/集成要求。部分条目有交叉，以下按主要落点列一次。

| ID | 类别/优先级 | 缺口与证据 | 最小可实施补法与验收 |
|---|---|---|---|
| G01 | D / P1 | **当前状态入口失真。** README 顶部及文档地图仍称 docs/21–22 尚未实施；docs/05 同时存在 W0 未实施、隔离施工和 supervisor `PROTOTYPE_READY` 的叙述。主线提交 `0f3dace` 已含 W0。docs/16 §5 仍说 ntfy priority 未设及旧 send 默认标题，实际 W-fix-2 已交付。runbook 顶部仍称 docs/10 为当前入口，并把已存在的 T0 准备探测笼统写为不存在；docs/06 的阶段术语也仍指向该旧入口。 | 在 README、docs/05、docs/16、docs/06 阶段术语及 runbook 顶部的当前状态处标明 W0 已实现、CORE 未实施、物理未验，历史段落保留日期。验收：从入口能唯一识别下一可选阶段，不会重复派发 W0 或契约升版。 |
| G02 | C / P1 | **当前工作树 lint 失败。** `docs/device-surface-kit/html/_kit.js` 报 11 个 `document no-undef`；`eslint.config.js` 浏览器 globals 只覆盖 `web/**/*.js`。这是新文档脚本的集成问题，不是 902 项测试失败。 | 明确 kit 是否随仓保留；若保留，对该路径配置浏览器环境，继续检查 JS，不整仓关闭规则。验收：现有 lint 通过，产品文件仍在检查范围。 |
| G03 | D / P2 | **W0 收口证据无法在本 checkout 追溯。** [实施 readback](2026-09-05-watch-lite-readback-Astra.md) 指向的 `docs/plan/octoooo-watch-lite/.../final-readback.md` 不存在；[P2 记录](2026-09-05-watch-lite-deferred-p2-Astra.md) 又指向 `owner-recovery-20260906-5/final.json`。docs/05 有 supervisor 通过声明，但当前仓不含对应最终证据。 | 从原交付位置恢复一份脱敏最终回执，写清候选版本、六项门禁结果、独立评审结论及证据所在私有位置；更新有效指针。不可重写历史结果或为了补链接重新跑无限复审。验收：另一个 checkout 能读懂状态；无法恢复时如实标“历史报告通过，证据未归档”。 |
| G04 | A / P1（选 W1 时） | **W1 有准备清单，缺正式实施合同。** [W1-preparation](../../experiments/watch-lite/W1-preparation.md) 已列源字段、只读鉴权、HTTPS、设备安装与退出；docs/22 可执行阶段只有 W0 和 CORE，未覆盖 W1。 | 不再写一份愿景：把一个来源/账号/主机、真实方向/窗口/采样时间、受限只读出口、撤销、断网及真机安装固化成一个 W1 合同。跨仓修改须在该合同明确 Aindle/Octoooo 各自范围。出口为真实只读数据与离线/撤销实测，不含审批或上架。 |
| G05 | A / P2 | **T0 真实接入验证与 T1–T3 缺阶段合同。** [docs/12](../12-agent-connection-t0-IMPL-PROMPT.md) 仅完成准备；[docs/13](../13-agent-connection-findings.md) 和矩阵仍是 `NOT_VERIFIED`；[docs/11 §10](../11-existing-agent-terminals-plan.md) 要求单独合同。 | 若转向原 Agent 终端，先定义一个指定运行模式、允许读取范围、连续性验证和退出条件的 T0；通过后再写 T1，只读投影先行。不要一次补四份未知依赖的施工合同。验收：区分 observe/official-handoff/live-control，并以真实目标会话证据定档。 |
| G06 | A / P2，受 Q9 阻塞 | **E1–E3 有设计，无可派发施工合同；join URI 规范未实体化。** [docs/15 §8–9](../15-device-enrollment-design.md) 明确前置，docs/05 Q9 仍待决。 | 先裁伪造网关防护、最小 role/target/scope、URI 编解码/长度/重复参数规范，再按 E1 ticket 单独成合同；E2/E3 之后再写。验收含消费票据/批准/审计原子性、撤销身份拒绝、限速及旧端兼容。无需现在新增发现协议。 |
| G07 | A / P2，选轻输入时 | **手表 v1.5a 快捷指令交付物缺失，v1.5b 尚缺端到端合同。** docs/16 §5 要求快捷指令模板说明与一次性配对命令；现有通用 `/v1/replies` 和 runbook 不能替代腕上安装/使用交付。actions schema 存在不等于 draft 生产者/消费链存在。 | v1.5a 最小补模板及安装撤销说明，并实测只进 test-inbox；v1.5b 同批定义 draft 持久化、短时效单次回调、owner 可见回执与兼容事件投影。依当前 R5 不转成真实批准，不以 schema 存在跳过接入验证。 |
| G08 | B / P1（CORE） | **旧消息兼容可见性未修。** `src/gateway.ts:1529` 的 sync、history 只检查 `device:<id>` 是否在旧 routing.targets；旧 channel target 不匹配。[docs/21 §5.1](../21-daily-use-convergence-plan-Astra.md) 已给最小方案。 | 统一 list/history/sync/update 可见资格解释，以历史投递与批准证据保留旧授权；无法证明时仅 owner 找回。验收必须有旧版本已可见正例、后加入同 target 设备拒绝、撤销设备拒绝，不能全拒绝当修复。 |
| G09 | B / P1（CORE） | **迁移 inventory 与实际配置可能不一致。** `src/store.ts:796` 从 `process.cwd()/devices.yaml` 读取 legacy 迁移 registry；Gateway 使用 `config.providerInventoryPath`。 | 按 docs/21 §5.1 传入真正生效的 inventory/registry；测试自定义 cwd、inventory、坏配置及恢复路径。没有证据表明备份实现本身错误，不顺带重构备份系统。 |
| G10 | B / P1（CORE） | **没有 owner 主动 Activity 收件箱，未路由消息缺 Web 找回口。** `/v1/activities` 仅 device scope，history 也按既有路由过滤；Web owner 面主要为管理及 test-inbox，不是全部 Activity 的受控详情。 | 按 docs/21 §5.2 增加 owner 查询/详情及独立内存/DOM 状态；不扩大普通 device sync。验收 dnd/no-target/旧资格不明均能由 owner 找回，锁定清理、no-store、弱端不额外收到内容；read/dismiss 仍按身份边界。 |
| G11 | B / P1（CORE） | **高敏摘要仍保留原始标题和动作标签。** `src/gateway.ts` 的 `activityForPresentation` / `eventForPresentation` 只替换 body；ntfy/Mac summary 使用 `activity.title`。这是 docs/21 §5.3 已定义但未实施的呈现策略改进，不倒推旧合同违规。 | 使用固定公开标题/摘要，检查嵌套 event、最终通知参数、DOM、action label；保留授权 full/owner 详情。不要默认全员 strong 或把数据改 low。 |
| G12 | B / P1（CORE） | **Reply 与 Event 仍分开提交。** `src/activity-service.ts:249` 先 `store.recordReply`，后 `journal.append`；`src/events.ts:119` 又依次 SQLite→JSONL。本次隔离触发器注入 Event INSERT 失败：调用抛错、Reply=1/Event=0；JSONL 写入前注入失败：调用抛错、Reply=1/Event=1。两类部分成功均已复现。 | 按 docs/21 §5.4 同一 SQLite transaction 写 Reply/Event，提交后导出失败单独诊断并按 event_id 恢复。验收预提交无半条、提交后事实不回滚、不吞数据库异常。不宣称已解决重发去重。 |
| G13 | B / P1（CORE S2） | **真实注意力信号示例未落地。** `examples/claude-code/` 只有 SessionEnd；docs/21 §6.2 的 permission_prompt 示例尚无产物。共享 `source=webhook` 是有意边界，不是自行加 header 即可修复的身份缺陷。 | 仅新增该事件的固定公开文案、输入/请求超时及安装卸载说明；真实 settings 绑定另走运行窗口；响应丢失记结果未知，不能用 correlation_id 去重，可靠 source 重试需以后另配稳定事件键/回执。验收真实事件触发、有界失败且不阻塞 Agent；不转发 transcript/cwd/正文，不新增自动重试。 |
| G14 | B / P2（CORE S2） | **Web 仍主动按 1.0 交互。** `web/app.js:194–210` pair/auth 没有 version/capability，hello 被明确忽略；现有来源 UI 因投影不能消费 1.1 字段。 | 按 docs/21 §6.3 做 hello 协商、旧设备升级认证、REST/WS 一致及旧服务器回落。不能只硬编码一个版本。验收新旧配对、重连、未知 capability、认证失败不降级绕过及三浏览器。旧合同允许降级，不算此前契约交付失败。 |
| G15 | C / P2，真实回发前 | **发送成功与本地接收确认未闭环。** Web 行内、composer、detail 在 socket send 成功后清空输入；W-fix-2 只保留重渲染草稿。服务端没有客户端请求去重协议。 | 沿 docs/21 §7 的 S3 后置范围统一处理客户端请求身份、接受回执与三处草稿；覆盖响应丢失/重连/重复提交。CORE 原子性修复只能部分缓解；在此之前不能承诺可靠回发，更不能自动重试。 |
| G16 | C / P2（试用出口） | **物理及运行验证未形成当前闭环证据。** docs/05/runbook 仍列 Tab5 触摸、目标宿主 launchd kill/reboot、iPad/Windows/Harmony、S9 镜像为待验；iPad2 实验的 24h/72h/7d soak 未回填。 | 使用已有设备证据模板与各自清单，不再设计一套验收框架；记录实际设备/系统/网络、可见行为及停用恢复。没有设备或运行窗口就保留未验，不把历史“未到货”写成今天一定未到货。iPad2 可决定暂停，不强制把实验转产品。 |
| G17 | C / P2（W1） | **W0 真实来源链缺失是有意范围，但 W1 不能省略。** `experiments/watch-lite/README.md` 明确无上游请求、凭证、网络；fresh 依赖合成方向/窗口/采样证据。 | 在 G04 合同下让数据沿源采集→受限投影→腕上真实呈现，验证陈旧/未知/撤销，不能换掉 fixture 后就称真实接入。W1-preparation 对 Aindle 的描述来自冻结参考，施工前重新核对目标仓，本文没有审计当前 Aindle。 |
| G18 | C / P2–P3 | **已有局部延期需带入对应下一阶段。** 契约 triage §7 的 rollback verifier 负例、复合负例拆分、1.1-only `decision.drafted` legacy 投影；W0 ledger 的 P2-002 日历时间校验、P2-003 长文本显示。本次实测 `parseIso("2026-02-31T12:00:00Z")` 原样返回非法日历日期；P2-003 仅回读既有记录及 Swift 的三行限制，没有重新做腕上视觉复现。 | 前两项在相关迁移/契约变更时补有意义回归；draft 投影在首次引入 producer 时变为前置；W0 两项随 W1 输入/真机 UI 同批验证。不重开历史 final sweep，不把这些低风险点排在真实数据链之前。 |
| G19 | D / P2 | **新设备场景文档的“缺口”尚未与 canonical 决策对账。** [scenarios §7](../device-surface-kit/octoooo.scenarios.md) 提出真批、公司/个人双境、多境未读、睡眠/藏窗及非 Apple 门铃；docs/05 当前单人、R5、T0 未验及手动 context 不自动支持这些承诺。 | 在采纳 kit 时给这八条加复用/依赖/后置/冲突裁决；工位“原会话+diff”归 T0/T1，真批归独立受控输入，多境不得悄悄引入新身份系统。验收不出现线框即承诺、跨仓设备即本仓交付。 |
| G20 | C / P1（Tab5 正式试用前） | **Tab5 容量与网关全量同步存在边界缺口。** `firmware/tab5/main/octo_network.c:29–31` 为 32 KiB 帧、16 行容量；gateway sync 是全量，已投递不等于第 17 条仍被展示。docs/21 §10 A07 已列为前置，不能只按性能后置。 | 在 Tab5 正式试用前验第 17 条、最大合法正文、32 KiB 边界和断线恢复；根据结果最小补“更多/无法完整同步”提示或有界读取，避免静默漏项。降低 summary 不能解决行数上限；不扩成通用队列项目。 |
| G21 | C / P2（通知端日用前） | **重连后的通知再打扰尚需验收。** `src/adapters/mac-surface.ts` 对 sync 中每项再次调用 present/notify；没有以已呈现身份区分恢复快照和新到事项。源码说明存在重放路径，未实测系统是否会合并提醒。 | 使用 Mac 通知端前验证断网/重开对旧未读的系统行为；若重复打扰，最小区分恢复与新到，保留未读状态，不新增自动 presence。未验前不把该端计为可靠提醒；沿 docs/21 A09。 |
| G22 | B / P1（CORE 运行前） | **S4/O1 精确运行准备未形成当前可执行交付。** docs/22 S4-03 要求清理对象、cutover、配置、hook 合并差异、备份/恢复/退出；通用 runbook 及旧数据库聚合不等于当前窗口清单。 | 在软件修复后，只读重核实际环境，生成精确对象及理由、备份恢复证据、责任/频率与停用步骤；积累不可替代数据前落实备份。授权运行时再核清单并执行，不按旧前缀批量 revoke，不强制先装定时服务。 |

## 4. 覆盖矩阵：避免把未实施都判成缺陷

| 计划/材料 | 当前证据与剩余落点 |
|---|---|
| docs/01–06 | 背景、清单、红线、术语和决策存在；Q4 开源待决、Q5 SayDo ADR 缓议是明确后置，不催生成许可或跨仓 ADR。状态问题见 G01。 |
| docs/07 完整 v1；docs/09→10 | Gateway、Store、路由、CLI、adapters、固件、运维工具及测试存在；docs/09 已 superseded，不重派。实机、容量及部署准备见 G16/G20/G22。 |
| docs/11–13 Agent 终端 | T0 准备工具和七模式矩阵存在；真实连接 NOT_VERIFIED，Host Bridge/投影/双端 App/语音/审批不算已交付，见 G05。 |
| docs/14 前端；docs/17–18 W-fix | Web/PWA 与对应回归存在，本次三引擎通过。不能重复报“无 delivery 徽标、无配对倒计时、无离线反馈”。发送接受回执仍缺，见 G15。 |
| docs/15 enrollment | E0 Web/CLI 批准已存在，E1–E3 有规划但未施工，见 G06；BLE/NFC/声波等留口不是当前必做。 |
| docs/16 watch | priority 开关已实现；镜像真机/快捷指令/draft 回调仍分阶段，见 G01/G07/G16。W0 不替代镜像验收。 |
| docs/19–20 契约升版 | 三份 schema、历史 schema、迁移、profile/呈现与测试已存在；本次相关单元测试通过。下游 Web、CORE 及历史局部延期见 G08–14/G18，不再报“没有 source/urgency/actions”。 |
| docs/21–22 日用/Watch Lite | S0 的 worktree 排除已在主线，不能重复报未修；CORE S1/S2/S4 未整体交付（G08–G14/G22），S3 明确后置；W0 代码已进入主线，W1 尚缺合同。 |
| experiments/watch-lite | 只读投影、fixture、SwiftUI、WidgetKit、Xcode 工程及 W1 清单存在；当前单元回归通过；native 历史证据断链与 W1 缺口见 G03/G17。 |
| experiments/ipad2-monitor | ES5 假数据服务及页面存在；独立 spike，不接核心、不进主 gate；soak 未回填见 G16。 |
| device-surface-kit | 五份 MD（含 README）与 L01–L48 HTML 是设计资料；不是 48 个已实现 Surface。未跟踪且 lint 未融合，见 G02/G19。不对所有设备逐一要求开发。 |
| docs/plan/soc-agent 评估 | 当前结论“不借”；没有缺失的借鉴实施任务。本文不复核外部产品实时能力，也不把 OTA/模型网关塞回 backlog。 |
| 运维/后置 backlog | 备份、恢复、预检、revoke/rotate、端点工具已存在；定时备份、日志增长、分页、重投按实际日用负载/风险触发，复用 docs/21 §10，不为一次检查提前建队列、云中继或 CI 平台。 |

### 新设备场景八项的逐条裁决

这些条目来自未跟踪的设计资料，不能直接升级为 canonical 缺陷：

| scenarios §7 | 本次裁决 |
|---|---|
| 1 工位 Web 要原会话/permission_prompt/diff | 原会话投影归 T0/T1；当前 inbox 是既定实现，不是页面做错。CORE 只新增提示示例，不包含 diff 或真实批准。 |
| 2 未读/ack/批准 | 当前 1.1 已区分 Activity read、delivery acknowledged 和 draft，且有回归；“未钉死”不能全盘成立。跨真实设备仍需验，一境一份未读属于新提议。 |
| 3 非 Apple 门铃 | 缺 Windows/Linux 本机通知 adapter 属成立的覆盖差距；仅当该宿主加入首批试用才立项。不能因设备清单包含它就扩大当前承诺。 |
| 4 离开连不上 | loopback 是既定安全默认；Web 已有断线状态。具体远程失败体验未真机复现，先测现有配置/提示，不凭场景句子断言“一直装活着”。 |
| 5 draft 有去无回 | owner test-inbox 列表已存在，不能报“所有回发不可见”；原请求绑定、decision.drafted 生产/消费确实未成链，归 G07/G15 与 T0/T3 边界。 |
| 6 嘴禁时只点选/事后 | 是新交互约束；当前没交付语音入口，不能报已有语音实现缺陷。随轻输入设计考虑，不先造场景识别系统。 |
| 7 dnd/藏窗/睡眠 | dnd 已禁止新消息外部路由，不要重新开发；藏窗与睡眠策略是新增能力，优先复用 G11 高敏最小呈现，真正共享屏幕/夜间试用后再决定一键隐藏。 |
| 8 公司/个人分境 | 当前没有这个维度，但也没有已采纳的实施承诺；需先明确与单人、来源、权限、未读唯一状态的关系。后置，不新增另一套账本。 |

## 5. 建议下一步与不做项

1. **一个小范围文档/集成收口**：G01–G03，明确现行入口、W0 证据和 kit lint 范围；G03 是可追溯性 P2，不因此阻塞所有功能开发。这不等于授权部署。
2. **产品路径二选一**：沿手表目标优先 G04/G17 的 W1 合同；若目标是核心日用则沿现有 docs/22 CORE 修 G08–G14。CORE 的正确性问题应在核心试用前解决，但不自动阻挡隔离 W1。
3. **把真实验收跟随所选路径**：W1 验腕上数据、时效和撤销；CORE 验一条真实输入、两个读态端及可找回详情。不要以固定天数或测试总数代替价值判断。
4. G05–G07、G15、G18、G20–G22 在相关依赖成立时推进；G19 先裁定，不直接施工。Q4/Q5/Q9 不由本报告替 owner 决定。

不建议：新增第二网关、模型/计费平台、全套重放队列、统一 48 屏渲染框架、一次铺开 iOS/Android/所有手表、为了报告好看消灭全部 P2、凭未跟踪线框把公司/个人多境与真实审批写入当前承诺。既有路由/呈现 schema 能表达的先复用；没有第二个真实需求不提前抽象。

## 6. 三轮复核记录

### 第一轮：事实与反证（已完成）

- 核对真实 HEAD、T0 矩阵、示例文件清单、Store/Journal 写入顺序、W0 时间解析及 Swift 显示代码。
- 在临时目录与内存数据库运行两种回复故障注入，G12 从源码判断升级为可复现实证；合法存储资源在结束后关闭清理。结果保存在 `docs/private/2026-09-08-gap-audit/probes.json`。
- G18 的日历问题已动态复现；长文本显示改为“历史记录+源码，未新做视觉复现”，避免把旧截图当新验证。
- 检查初稿 19 个唯一缺口 ID 和 10 个 Markdown 本地链接：全部目标存在。G03 的缺失证据路径用正文明确标记，不创建假文件。
- 已剔除旧评估中“Vitest 未排除 worktree”“尚无 1.1 schema”“ntfy priority 未实现”“source 头即可证明身份”等不再成立或未经采纳的建议。

### 第二轮：完整性与依赖复核（已完成）

- 枚举 docs/01–22 共 22 份编号文档、当前 Git 跟踪的实现/测试/固件文件，以及 kit 的 5 份 MD 与 48 张布局 HTML，形成 `coverage-inventory.json`；矩阵逐工作包对账，并不声称逐行审核全部代码或逐屏看完 48 张线框。
- 重新对照 docs/21 的全部 Fable 26 项处置与 Astra A01–A12，发现初稿把 Tab5 容量混在普通物理验收里，漏掉其正式试用前置：新增 G20；补入 Mac 重连提醒 G21 与精确运行准备 G22。
- G13 增补 source 响应未知及幂等边界；G01 补 runbook 的过期入口说明。没有把文档完备当作运行清单已经完成。
- 确认 W1 同时缺合同和真实链路，G04/G17 是同一工作包两个观察面，不应报价/排期两次；CORE 主动查询同时解决 G08 的资格不明找回、G10 和失败投递可见，也应合并实现。

### 第三轮：价值、过度设计与终稿复核（已完成）

- 逐条核对“最小动作→触发条件→验收”，将 G03 从通用 P1 降为可追溯性 P2：缺最终附件不证明原型代码失败，不应阻塞无关开发。
- 对 kit 的八项场景缺口逐条裁决，纠正“现有无 dnd”“未读语义完全未定义”“test-inbox 无显示口”的过度概括；原会话/diff、真批准及多境留在对应依赖之后。
- 保留 G20 的条件 P1：正式用 Tab5 时容量是正确性前置；G21 只称源码存在重放路径，不宣称已经观察到系统重复弹窗。
- 没有把 W1 源字段候选、快捷指令、上架账号、外部 Agent API 可用性当成当前已验证事实；没有提出新来源身份 header、自动重试、自动 strong、全端重构或固定日用天数。
- 终稿共 22 个唯一缺口 ID：A 4 项、B 8 项、C 7 项、D 3 项。它们是发现维度，不是 22 个互相独立的开发项目。编号文档、实验、固件、未跟踪设计资料及历史延期均有覆盖落点。
- 三轮均由当前会话自复核，未调用独立评审者；不将自检描述成独立验收。终稿机械核验：22 行 ID 全部唯一，分类计数与正文一致；10 个本地 Markdown 链接全部存在，缺失历史证据以正文标明；表格行连续，无尾随空白。工作树无跟踪文件修改，只新增本报告；起始两个未跟踪目录保持原状。私有检查脚本/日志不进入提交。未 commit、未 push。

## 7. 未覆盖的实证范围

本报告覆盖仓库计划及主要实现面，不是逐行安全审计。没有核验外部 Agent 最新 API/服务条款、当前 Aindle 源实现、真实数据库与部署状态、所有真机或每张线框的视觉细节。文中指向这些面的结论是“证据缺口/进入条件”，不是断言线上已经故障。检查中发现的缺口都有最小动作与验收；没有发现“所有已定计划都缺文档”这种整体性断档。
