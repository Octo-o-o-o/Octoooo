# 17 · W-fix 缺陷修复包 · 实施交接 prompt（2026-09-02，R4 评审后修订）

> 地位：[docs/05 §3.1「缺陷修复包 W-fix」](05-open-questions-and-next.md) 的实施交接
> 文档。来源与裁决依据：[review/2026-09-02-external-findings-triage.md](review/2026-09-02-external-findings-triage.md)
> （含 R4 交叉评审修正）。本包与 docs/10 收口、手表 spike（docs/16）互不阻塞；范围
> 只含下方 F1/F2/F3 三个阶段，任何超出项一律记 docs/05 §5 backlog，不得自我扩权。
>
> **状态（2026-09-02）**：F1/F2/F3 已实施，focused 门禁与证据见 [review/w-fix-evidence.md](review/w-fix-evidence.md)；
> 独立零上下文语义评审首轮 RED（F2 回退分支未显示完整原串，已修并重建）、复审与唯一一次完整
> `pnpm gate` 见 [2026-09-02-docs-vs-implementation-readback.fable.md](review/2026-09-02-docs-vs-implementation-readback.fable.md)。实机项照旧 ⚠️ 待 Tab5 到货。本文不再是待派发合同。

```workflow-v2
{"policy_version":2,"policy_revision":"2.4.1","reviewers_per_candidate":1,"max_repair_rounds":3,"max_rereview_rounds":3,"max_semantic_children_per_parent":1,"second_red_action":"progress_gated_continue","full_gate_policy":"once_on_final_candidate_then_only_after_relevant_change","recursive_review_allowed":false,"p2_default_action":"record_and_defer_to_final_sweep","p2_immediate_fix_requires_owner":true,"max_final_p2_sweeps":1,"max_same_root_cause_repairs":2,"max_strategy_resets":1,"task_mode":"supervised_delivery","first_red_action":"auto_repair_once","rereview_context":"fresh_zero_context","full_gate_timing":"after_semantic_review_green","post_green_continue":"preaccepted_next_stage_only","reviewer_write_scope":"review_artifacts_only","review_manifest_validator_required":true}
```

## 1. 必读（实施前按序读完，不读不动工）

1. 本文件全文；
2. [docs/05](05-open-questions-and-next.md) §0（范围纪律）、§3.1（W-fix 段与维度立项边界）；
3. [review/2026-09-02-external-findings-triage.md](review/2026-09-02-external-findings-triage.md)（每项修复的证据、R4 修正与裁决）;
4. [docs/03](03-assessment.md) §6 安全不变量与硬红线（R5/R7）；
5. F1 涉及：[web/app.js](../web/app.js)（`send()`、三处动作入口、状态行渲染）、
   [tests/browser.test.ts](../tests/browser.test.ts)；
6. F2 涉及：[firmware/tab5/README.md](../firmware/tab5/README.md)、
   [firmware/tab5/main/octo_ui.c](../firmware/tab5/main/octo_ui.c)、
   [firmware/tab5/main/Kconfig.projbuild](../firmware/tab5/main/Kconfig.projbuild)。

## 2. 红线（违反任一条即停止并报告）

- **不动任何 schema JSON、不动 WS 协议语义**（协议 `1.0.0` 冻结；错误码/关闭码字段
  已裁决为独立立项，见 docs/05 §5，不得顺手做）；
- **不得改坏底层 `send()` 的既有职责**：它同时承担 pairing / auth / ping 心跳与重连
  路径——不得给它增加 `state.authed` 之类前置条件、不得改变握手与心跳时序；改动
  限于「返回是否真正发送」+ 调用方按返回值反馈；
- 不引入新依赖、新构建步骤；不做离线队列/重试持久化（durable delivery 属 backlog）；
- 不删固件的 acknowledged 显示分支（契约收窄未裁决，见 triage #1 去向）；
- 回程/测试数据规则照旧：reply 只进 `test-inbox`；不向真实 ntfy topic 发测试噪音
  （F1/F2 均不涉及 ntfy）；
- 最小 diff：每阶段只改列明文件；无关重构一律不做。

## 3. 开工基线（F3 门禁依赖，先做）

工作树可能含其他未提交改动，`git diff` 不可作为判定依据。开工时先记录：

```sh
shasum -a 256 docs/contracts/* > /tmp/w-fix-contracts-baseline.txt
python3 ~/.octoworkflow/candidate_fingerprint.py || true
```

基线文件路径写进汇报；F3 验收用它对比。

## 4. 阶段任务与验收（阶段门禁为 focused；唯一一次完整 `pnpm gate` 在
语义评审 GREEN 后执行，对齐 contract 的 `full_gate_timing`）

### F1 · Web 离线操作反馈（triage #3，R4 修正后范围）

- 现状坐标：[web/app.js](../web/app.js) `send()` 仅在 `readyState === OPEN` 时发送、
  无 else；三处用户动作入口——**列表卡片按钮、详情浮层按钮、独立回发 composer**——
  离线时静默丢弃，且 reply 输入框被无条件清空、详情浮层被关闭。
- 任务：`send()` 返回布尔（是否真正发送）；**三处入口**在未发送时给出可见失败反馈
  （复用现有状态行/错误区样式，文案指明「连接断开，操作未提交，重连后请重试」），
  并且：卡片状态不变、**reply 输入文本保留**、**详情浮层保持打开**；连接断开时可
  （择一）禁用动作按钮或点击后提示。**不做**：操作排队、自动重放、协议改动。
- 验收：
  1. **授权修改 [tests/browser.test.ts](../tests/browser.test.ts)**：新增离线点击
     断言——分别覆盖三入口，断言（a）失败反馈出现（b）DOM 卡片未变（c）reply
     输入值保留（d）详情层未关闭；现有离线用例（服务端离线变更后 sync）保持通过；
  2. focused 门禁：`pnpm lint && pnpm typecheck && pnpm test:browser` 全绿；
  3. 手测录屏/截图（三入口各一次：断网关 → 点动作 → 反馈与状态保持 → 重启网关
     重连 → 重试成功、另一 surface 收敛）。证据落 `docs/review/w-fix-evidence.md`
     （新建；原始图含 token/私网地址的落 gitignored `docs/private/`，可提交文件只留
     脱敏摘要——纪律同 docs/16 §4）。

### F2 · Tab5 行内时间本地化（triage #2，R4 修正后方案）

- 现状坐标：[octo_ui.c](../firmware/tab5/main/octo_ui.c) 行内时间
  `lv_label_set_text(time, items[index].created_at + 11)` 直接渲染 UTC 后缀。
- 任务：`Kconfig.projbuild` 新增 `OCTO_TZ_OFFSET_MINUTES`（int，默认 480，范围
  −720..840，帮助文案说明「本地显示偏移，不改变存储与协议中的 UTC」）；渲染处
  **仅当 `created_at` 满足「`T` 在第 11 位且以 `Z` 结尾」时**解析 HH:MM 并按偏移
  换算（schema 允许 `±HH:MM` 后缀，但网关现产出恒为 `Z`——非 `Z` 后缀或格式异常
  一律回退显示原串，不越界、不猜测时区）；换算须正确处理跨日与负值回绕
  （验收向量至少含：`23:30`+480→`07:30`；`03:00`−480→`19:00`；`00:10`−30→`23:40`）；
  详情页完整时间保持 ISO 原文并在文案标注 `UTC`。
- **同步修改 [firmware/tab5/README.md](../firmware/tab5/README.md)**：§3.5 的
  「UTC HH:MM」表述改为「按 `OCTO_TZ_OFFSET_MINUTES` 换算的本地 HH:MM（默认 +480）」，
  消除 canonical 矛盾。
- 验收：**构建目录与 manifest 目录必须完全同一**——本阶段钉死为
  `build-stage1-wfix` 与 `build-stage2-wfix` 两个目录：按 README 命令形态以这两个
  目录名真实构建通过，然后分别
  `pnpm firmware:manifest --stage p4-stage1 --build-dir firmware/tab5/build-stage1-wfix`、
  `--stage p4-stage2 --build-dir firmware/tab5/build-stage2-wfix` 生成 manifest
  （杜绝「新代码构建 A、manifest 读旧目录 B」）；换算函数附上述验收向量的自测输出。
  **实机上屏照旧 ⚠️ 待 Tab5 到货，不得报成端到端通过**。

### F3 · 契约文档诚实化注记（triage #1/#6 最小动作）

- 任务：仅编辑 [docs/contracts/README.md](contracts/README.md)，新增「实现现状注记
  （2026-09-02）」小节：①`activity.status="acknowledged"` 与事件
  `activity.acknowledged` 当前实现**不产生**（acknowledged 语义只存在于 delivery 层，
  见 `src/activity-service.ts`）；②delivery 状态机无与 read 对应的终态；③正式收窄
  或补 producer 的裁决归 docs/05 §3.1-2 维度契约立项。**不改任何 `.json` 文件**。
- 验收：`shasum -a 256 docs/contracts/*` 与 §3 基线对比，**除 README.md 外全部
  hash 一致**；`pnpm test:contracts` 保持绿。

## 5. 完成定义与诚实汇报

- 三阶段 focused 验收全过 → 独立零上下文语义评审 GREEN → **唯一一次完整
  `pnpm gate` 全绿** = 本包完成；任何一步失败按 workflow-v2 预算修复，超预算停下
  报告；
- 汇报必须逐阶段给出：真实命令 + 原始输出摘录（或 file:line 证据）+ §3 基线文件
  路径；实机未验证项明确标 ⚠️；没做的明确说没做；不得用「应该/预计」替代实测。
