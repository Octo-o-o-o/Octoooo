# 2026-09-02 · 外部会话 14 项发现的 triage（本会话代码复核）

> 来源：owner 转来另一 AI 在其他会话的观察（14 项）。本会话对每条关键断言用独立
> 命令重新核实后裁决去向；裁决已落 [docs/05](../05-open-questions-and-next.md)
> §3.1/§4/§5 与 [docs/16](../16-watch-surface-plan.md) §5，修复包实施交接为
> [docs/17](../17-w-fix-IMPL-PROMPT.md)。复核均为代码级证据；未做实机验证。
> 2026-09-02 Codex 交叉评审（R4）修正：初版 triage 对 #5/#11 裁决错误、#2/#9 断言
> 过度、#7 依赖判断不成立、#14 未完整裁决——本表为修正后版本，初版错误在 R4 节留痕。

| # | 断言 | 本会话复核 | 判定 | 去向 |
|---|---|---|---|---|
| 1 | `activity.status="acknowledged"` 与事件 `activity.acknowledged` 是死状态/死事件（契约/CHECK/固件都承认，src 无 producer；acknowledged 只在 delivery 层） | `src/types.ts` activityStatuses 含 acknowledged、eventTypes 含 activity.acknowledged；`src/activity-service.ts` 状态转换仅 unread→read/dismissed，acknowledged 仅 `upsertDelivery`（:160,:177）；固件 `octo_network.c` `activity_is_visible` 只排除 read/dismissed（为 acknowledged 保留显示） | **属实** | 正式收窄 vs 补 producer → 并入 docs/05 §3.1-2 维度契约立项（与 #6 同槽）；最小诚实化注记 → W-fix F3（只动 contracts/README.md，不动 schema JSON）；固件分支**维持现状**待契约裁决，不抢跑删除 |
| 2 | Tab5 行内时间恒 UTC（原表述「定长 HH:MM 截断」） | `octo_ui.c` `lv_label_set_text(time, items[index].created_at + 11)`，注释自认「网关 UTC ISO 字符串」。R4 修正：UTC 裸显属实；但传给 LVGL 的是第 11 字符起的**完整后缀**（由 LVGL 宽度截断显示），非代码级定长截断 | **部分属实**（UTC 核心属实） | W-fix F2（menuconfig 静态偏移 + 渲染换算，仅对尾随 `Z` 的时间换算、异常格式回退原串；实机 ⚠️ 待 Tab5） |
| 3 | Web 断线时用户操作静默丢弃（`send()` 仅 OPEN 时发、无 else、无反馈；原表述含「重连后卡片复活」） | `web/app.js` `send()` 确认无 else 分支。R4 修正：列表卡片无乐观删除，「复活」不成立；**真实附带丢失是 reply 输入框被无条件清空、详情浮层在动作后关闭**（提交路径 send 后不检查结果） | **属实**（核心成立，附带路径修正） | W-fix F1（不静默：可见失败反馈 + 按钮态 + **失败时保留 reply 文本与详情层**；覆盖列表/详情/独立 composer 三入口；不做离线队列） |
| 4 | Activity 无 `source` 字段（docs/14 demo 有「来源」kv，schema 没有） | `src/types.ts` Activity 与 activity.schema.json 均无 source；R4 补充：source 已存在于 `activity.created` **事件**（`activity-service.ts`），故立项须裁决「Activity 冗余字段 vs 事件投影」两种形态，不预设补字段 | **属实** | 并入 docs/05 §3.1-2 维度立项（存储形态待裁决） |
| 5 | 来源徽标未落地（demo 有、app.js 无） | **R4 独立复核不成立**：`web/app.js` `renderDeliveries` 已渲染 delivery surface/status 徽标；demo 的「web 已送达」同为 delivery 徽标，「来源」是单独 kv——真正缺的只是 origin 来源显示，即 #4 的 UI 下游 | **不成立**（初版误采信） | 并回 #4，不独立立条 |
| 6 | delivery 状态机无与 read 对应的终态（已读后 deliveries 仍挂 delivered/acknowledged） | `src/types.ts` deliveryStatuses = unknown/pending/delivered/acknowledged/failed，无 read 对应态 | **属实** | 与 #1 同槽并入维度契约立项 |
| 7 | `send` 默认 title = 正文前 80 字，通知标题正文同串 | `src/cli.ts` `option(args,"--title") ?? text.slice(0, 80)`。R4 修正依赖判断：`--title` 已存在、HTTP 侧 title 必填——**调整默认值是独立的 CLI UX 小修复，不依赖维度立项** | **属实**（依赖判断修正） | backlog（CLI UX 小项）；docs/16 §5 注记同步修正 |
| 8 | context 切换不回撤已发出的呈现；撤回走 routing.decided 快照，路径本身正确，但投递目标冻结于创建时刻 | 采信其自核（其亦确认撤回路径正确） | 设计内行为 | backlog 观察（维度立项的已知语义输入） |
| 9 | mac 回调通道 GET/POST 皆收，GET 有副作用；原表述称签名 URL 必进浏览器历史/访问日志 | `src/gateway.ts` GET 分支属实；R4 修正：当前 `mac-notifier` 实际执行 `curl --request POST`，无浏览器跳转路径——「必进历史/日志」过度断言，GET 是**未被现行客户端使用的多余面** | **部分属实** | backlog 安全观察（先确认无其他 GET 消费者再收窄为 POST-only） |
| 10 | mac-surface 默认 `device_id` 常量 `"mac-notification"`，多 Mac 相撞 | `src/adapters/mac-surface.ts` `process.env.OCTO_MAC_DEVICE_ID ?? "mac-notification"` | **属实** | backlog |
| 11 | 配对等待批准也有 pairingTtlMs 超时（4001），页面文案未提示 | **R4 独立复核不成立**：`web/app.js` 已有 `updatePairingExpiry` 倒计时且过期时提示「配对码已过期，正在等待新码」；仅 WS close reason/code 未展示 | **不成立**（初版误判） | 删除独立条目；「close code 未展示」并入 #13 错误码化条目 |
| 12 | Tab5 16 条容量丢弃旧行时服务端已记 delivered，超容量下 delivery 状态失真且无「还有更多」提示 | `src/gateway.ts` `syncDevice` 对未投递项直接 `recordDelivery` 后返回 | **属实** | backlog（并入 durable delivery 既有条目） |
| 13 | `web/app.js` 用中文文案精确匹配（「设备认证失败/已失效」）触发清 token 重配对，脆弱耦合 | `web/app.js` 精确字符串比较确认 | **属实** | backlog（错误码字段属协议兼容式新增，单独小立项，不并入 W-fix） |
| 14 | ntfy 无 priority/tags/click | 无 priority/tags/click 属实。R4 修正：docs/16 T7 只覆盖 **priority**；tags/click 初版未裁决 | **属实**（初版覆盖声明过宽） | priority 归 docs/16 T7；**tags/click 补记 backlog**（ntfy 呈现增强项，随 T5/T7 实测后评估） |

排序采纳：外部排序 #1→#3→#2 中，#3/#2 立为可立即施工的 W-fix（不动契约）；#1 拆两层
——最小诚实化进 W-fix F3，正式裁决并入维度契约立项（避免 schema 两次演进，与
docs/16 §5 范围纪律一致）。

## R4 交叉评审记录（2026-09-02，Codex gpt-5.6-sol/max，只读）

本 triage 初版 + docs/17 + docs/05/16 增量提交零上下文交叉评审，结论 **RED（无 P0、
5 P1、4 P2）**——RED 主因是**初版 triage 自身的错误裁决被写进 canonical**：#5/#11
经其独立复核不成立（Web 已渲染 delivery 徽标；配对页已有倒计时与过期提示）、#2/#9
断言过度、#7 依赖判断不成立、#14 覆盖声明过宽。上表已为修正后版本，docs/05/16 同步
机械修正。其余 P1 全部采纳修复于 docs/17：F1 范围补丢输入路径（reply 文本清空、详情
层关闭）与 `send()` 底层保护红线、授权 browser test 增补离线点击断言；F2 钉死构建与
manifest 同一目录并同步固件 README 的 UTC 表述、仅对尾随 `Z` 换算；F3 门禁改为
shasum 基线对比（`git diff` 在脏工作树下不可判定）；阶段门禁改 focused、唯一 full
`pnpm gate` 移至 semantic review GREEN 后（对齐 workflow-v2 `full_gate_timing`）。
P2：本文头部 §3.2 断链、`pnpm test` 误称契约测试（应为 `pnpm test:contracts`）、
F2 负偏移验收向量，均已修。**R4 后的修复未再经外部复审（本轮 owner 授权一次交叉
review 已用），经会话内逐条自查核验**；R4 原始报告全文见文末附录。

本 triage 未运行产品门禁；所有「属实」仅指代码证据成立，不含实机行为验证。

## 附：R4 Codex 原始报告全文

> 行号对应 R4 评审时（修正前）的文件状态。

结论：**RED**。14 项中，7 项成立、5 项部分成立、2 项不成立；另有 5 个 P1，当前 docs/17 不宜直接派发。

评审基线：`feat/tab5-firmware`，HEAD `7ab4349e538870bae1c116e9d782e125fff55b2d`。工作树含大量未提交内容，本结论仅针对当前文件状态。

## A. 14 项逐项 verdict

| # | Verdict | 独立核验与去向 |
|---|---|---|
| 1 | 成立 | Activity/event 枚举含 acknowledged，但 producer 只有 read/dismiss；回调只更新 delivery：[src/types.ts:1](/Users/wangyixiao/WorkSpace/Octoooo/src/types.ts:1)、[src/activity-service.ts:83](/Users/wangyixiao/WorkSpace/Octoooo/src/activity-service.ts:83)、[src/activity-service.ts:157](/Users/wangyixiao/WorkSpace/Octoooo/src/activity-service.ts:157)。固件仍接受并显示 acknowledged：[octo_network.c:214](/Users/wangyixiao/WorkSpace/Octoooo/firmware/tab5/main/octo_network.c:214)。F3 先诚实注记、正式裁决留到契约立项、固件不抢跑，去向正确。 |
| 2 | 部分成立 | UTC、不换算成立；但 `created_at + 11` 传给 LVGL 的是完整时间后缀，并非代码级“定长 HH:MM 截断”：[octo_ui.c:175](/Users/wangyixiao/WorkSpace/Octoooo/firmware/tab5/main/octo_ui.c:175)。F2 方向正确，应修正文案。 |
| 3 | 部分成立 | `send()` 静默丢弃成立：[web/app.js:163](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:163)。但列表卡片没有乐观删除，不存在原表所称“重连后卡片复活”；真实附带问题是 reply 文本仍被清空、详情层仍被关闭：[web/app.js:351](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:351)、[web/app.js:373](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:373)、[web/app.js:1049](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:1049)。W-fix 去向对，但范围漏项。 |
| 4 | 成立 | Activity 无 `source`：[src/types.ts:35](/Users/wangyixiao/WorkSpace/Octoooo/src/types.ts:35)。不过 source 已存在于 `activity.created` 事件：[src/activity-service.ts:55](/Users/wangyixiao/WorkSpace/Octoooo/src/activity-service.ts:55)。维度立项应裁决“Activity 冗余字段还是事件投影”，不宜预设只有补字段一种答案。 |
| 5 | 不成立 | 当前 Web 已渲染 delivery surface/status 徽标：[web/app.js:409](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:409)。demo 的“web 已送达”也是 delivery 徽标，而“来源”是单独 kv：[direction-a-console.html:287](/Users/wangyixiao/WorkSpace/Octoooo/web/design-demos/direction-a-console.html:287)。若指来源 origin，则只是 #4 的 UI 下游，不是独立“徽标未落地”证据。 |
| 6 | 成立 | delivery 枚举无 read 终态：[src/types.ts:10](/Users/wangyixiao/WorkSpace/Octoooo/src/types.ts:10)；Activity read 不修改 delivery：[src/store.ts:715](/Users/wangyixiao/WorkSpace/Octoooo/src/store.ts:715)。留给契约评审决定“新增还是保持正交”正确。 |
| 7 | 部分成立 | 默认 title 的代码事实成立：[src/cli.ts:63](/Users/wangyixiao/WorkSpace/Octoooo/src/cli.ts:63)。但 docs/16 称“根治依赖 source/呈现档位”不成立：CLI 已有独立 `--title`，HTTP 也要求 title；调整默认值可作为独立 CLI UX 修复。[docs/16:173](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:173) |
| 8 | 成立 | context 切换只写新状态；创建时的 `routing.decided` 固化 targets，后续更新仍按该快照广播：[src/routing.ts:147](/Users/wangyixiao/WorkSpace/Octoooo/src/routing.ts:147)、[src/routing.ts:171](/Users/wangyixiao/WorkSpace/Octoooo/src/routing.ts:171)、[src/gateway.ts:1147](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:1147)。设计内行为、留观察项合理。 |
| 9 | 部分成立 | 网关确实允许 mac GET 产生副作用：[src/gateway.ts:409](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:409)。但当前 Mac notifier 明确执行 `curl --request POST`，没有浏览器跳转：[mac-notifier.ts:51](/Users/wangyixiao/WorkSpace/Octoooo/src/adapters/mac-notifier.ts:51)；“必进浏览器历史/访问日志”未被当前路径支持。先调查再收窄 GET，去向合理。 |
| 10 | 成立 | 默认 ID 为常量：[mac-surface.ts:22](/Users/wangyixiao/WorkSpace/Octoooo/src/adapters/mac-surface.ts:22)。多 Mac 冲突属实，backlog 合理。 |
| 11 | 不成立 | 网关确实按同一 TTL 关闭等待会话：[src/gateway.ts:929](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:929)；但页面已经显示倒计时，并明确提示“配对码已过期，正在等待新码”：[web/app.js:193](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:193)、[web/app.js:973](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:973)。应删除 backlog，或仅收窄为“未展示 WS close reason/code”。 |
| 12 | 成立 | `syncDevice()` 在返回整个数组前逐项记 delivered：[src/gateway.ts:1026](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:1026)；Tab5 满 16 条后直接覆盖最旧槽位：[octo_network.c:195](/Users/wangyixiao/WorkSpace/Octoooo/firmware/tab5/main/octo_network.c:195)。并入 durable delivery 正确。 |
| 13 | 成立 | 客户端精确比较中文错误文案：[web/app.js:237](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:237)。可靠修复涉及稳定错误码/关闭码及网关测试，不并入禁止协议变更的 W-fix 是正确的。 |
| 14 | 部分成立 | ntfy payload 确实没有 priority/tags/click：[ntfy.ts:37](/Users/wangyixiao/WorkSpace/Octoooo/src/adapters/ntfy.ts:37)。但 docs/16 只覆盖 priority/T7：[docs/16:149](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:149)、[docs/16:163](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:163)。tags/click 尚未 triage，不能写“已覆盖、无需动作”。 |

## B. docs/17 可实施性

### B1：部分成立

F2/F3 主坐标正确，F1 的核心静默失败也正确；范围红线总体明确。但 F1 没有枚举列表、详情、独立 composer 的全部入口，也没要求失败时保留 reply 文本和详情层。

此外，`send()` 同时承担 pairing/auth/ping：[web/app.js:175](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:175)、[web/app.js:271](/Users/wangyixiao/WorkSpace/Octoooo/web/app.js:271)。红线应明确不得给底层 `send()` 增加 `state.authed` 前置或破坏握手、心跳、重连。

### B2：命令存在成立，验收可判定不成立

- `pnpm gate` 真实存在，内容为 lint → typecheck → unit test → Chromium browser → e2e → build：[package.json:30](/Users/wangyixiao/WorkSpace/Octoooo/package.json:30)。
- `firmware:manifest` 存在，且必须带 `--stage`、`--build-dir`：[package.json:20](/Users/wangyixiao/WorkSpace/Octoooo/package.json:20)、[firmware-manifest.mjs:23](/Users/wangyixiao/WorkSpace/Octoooo/scripts/firmware-manifest.mjs:23)。
- 但 README 的 manifest 路径是 `build-stage*-verified`，真实构建命令却写入 `build-stage1`、`build-device`：[firmware README:36](/Users/wangyixiao/WorkSpace/Octoooo/firmware/tab5/README.md:36)、[firmware README:58](/Users/wangyixiao/WorkSpace/Octoooo/firmware/tab5/README.md:58)、[firmware README:101](/Users/wangyixiao/WorkSpace/Octoooo/firmware/tab5/README.md:101)。这允许“新代码构建 A、manifest 却读取旧目录 B”。
- F1 手测只覆盖一次列表“标为已读”，没有覆盖 dismiss/reply、详情入口和 composer：[docs/17:43](/Users/wangyixiao/WorkSpace/Octoooo/docs/17-w-fix-IMPL-PROMPT.md:43)。现有 browser offline 测试验证的是服务端离线变更后的 sync，不验证离线点击：[tests/browser.test.ts:283](/Users/wangyixiao/WorkSpace/Octoooo/tests/browser.test.ts:283)。
- F3 的 `git diff --stat` 不是可靠门禁：默认不含 staged/untracked，而且当前已有 `docs/contracts/event-envelope.schema.json` 修改。当前直接派发时，该断言天然失败。

### B3：部分成立

静态分钟偏移、范围 `-720..840`、仅显示层、跨日回绕的总体方案可行。需要补两点：

- Activity schema 接受 `Z` 和 `±HH:MM`：[activity.schema.json:98](/Users/wangyixiao/WorkSpace/Octoooo/docs/contracts/activity.schema.json:98)。当前网关确实总产出 `toISOString()`，但 F2 要么只接受尾随 `Z`，否则应先解析源时区，不能把任何合法 ISO 时间都当 UTC。
- 固件 README 仍承诺“UTC HH:MM”：[firmware README:154](/Users/wangyixiao/WorkSpace/Octoooo/firmware/tab5/README.md:154)。F2 未明确要求同步修改，会在实现完成后留下 canonical 文档矛盾。

### B4：成立

[docs/17:8](/Users/wangyixiao/WorkSpace/Octoooo/docs/17-w-fix-IMPL-PROMPT.md:8) 中存在且仅存在一个 `workflow-v2` block。

实际执行：

`python3 ~/.octoworkflow/validate_handoff.py docs/17-w-fix-IMPL-PROMPT.md`

退出码为 `0`，结果 `status: valid`。

但 prose 与合同存在语义冲突：JSON 要求 full gate 在 semantic review GREEN 后执行，[docs/17:44](/Users/wangyixiao/WorkSpace/Octoooo/docs/17-w-fix-IMPL-PROMPT.md:44) 却要求 F1 前后各跑一次 `pnpm gate`，[docs/17:77](/Users/wangyixiao/WorkSpace/Octoooo/docs/17-w-fix-IMPL-PROMPT.md:77) 又要求最终一次。

## C. docs/05、docs/16、README 一致性

- W-fix 与 docs/10、手表 spike 的非替代/非阻塞关系成立：[docs/05:195](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:195)、[docs/05:230](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:230)。README 仍将 docs/10 标为当前入口、docs/17 标为待派发，也一致：[README:78](/Users/wangyixiao/WorkSpace/Octoooo/README.md:78)、[README:85](/Users/wangyixiao/WorkSpace/Octoooo/README.md:85)。
- 维度立项有 owner choice gate、契约评审和“不重复演进”约束，范围膨胀基本可控：[docs/05:197](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:197)、[docs/05:209](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:209)。但 `source` 的存储形态应保留为待裁决问题。
- §4 回执不成立：它声称 12 项均经代码复核属实，[docs/05:335](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:335)；triage 自己却承认 #5/#8 只是“采信”，且本次独立复核证明 #5/#11 不成立。
- Backlog 与原 triage 机械一致，但不与代码事实一致：#11 应删/收窄，#5 应并回 #4，#14 应拆分，#7 不应被虚假绑定到维度立项。
- README 新增 docs/17 行本身成立，文件目标和状态描述均正确。

## 新发现分级

P0：无。

P1：

1. triage 含错误事实并传播到 canonical docs/05：#5、#11 错误，#14 未完整裁决，#7 的依赖判断不成立。建议先修 triage，再机械同步 docs/05/16。
2. F1 可以“验收绿但仍丢用户输入”：reply 失败后文本被清空、详情 read/dismiss 失败仍关闭浮层；全部入口和测试未覆盖。应授权修改 browser test，逐入口断言反馈、DOM、输入值和详情状态。
3. F2 构建目录与 manifest 目录不一致，可给旧 binary 生成新 manifest。应钉死两组唯一目录，并要求 build 与 manifest 使用完全相同的路径；同步更新 firmware README。
4. F3 的 `git diff --stat` 门禁不可靠，且与当前已有 schema diff 冲突。应冻结 W-fix baseline/candidate fingerprint，用 `git diff <baseline> -- docs/contracts`、`git status --short` 与完整 candidate 校验。
5. workflow prose 与 `full_gate_timing`/`full_gate_policy` 冲突。应把阶段门禁换成 focused gate，把唯一 full `pnpm gate` 放到 semantic GREEN 后。

P2 ledger delta：

- 修正 #2 的“定长 HH:MM 截断”和 #9 的“必进日志/历史”过度断言。
- triage 顶部引用不存在的 docs/05 `§3.2`：[triage:5](/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-09-02-external-findings-triage.md:5)；docs/05 实际从 §3.1 直接进入 §4。
- [docs/17:72](/Users/wangyixiao/WorkSpace/Octoooo/docs/17-w-fix-IMPL-PROMPT.md:72) 把 `pnpm test` 称作“契约测试”，但真正契约专用命令是 `pnpm test:contracts`：[package.json:26](/Users/wangyixiao/WorkSpace/Octoooo/package.json:26)。
- F2 应明确仅接受 `Z` 或正确解析合法 ISO offset，并把负偏移 modulo 正规化写进验收向量。

## 总体 verdict

**RED**。不是因为 W-fix 方向错误，而是 triage 已包含可复现的错误裁决，docs/05 又把它们写入 canonical 回执/backlog；同时 docs/17 的 F1/F2/F3 门禁分别存在漏验、旧产物误验和基线不可判定问题，且 prose 与 workflow gate 时序冲突。修正上述 P1 后，#1 的两层拆分及 #13 不并入 W-fix 均可保留。

本次未运行 `pnpm gate` 或固件构建；只进行了只读代码/文档核验、链接目标扫描和 handoff validator。