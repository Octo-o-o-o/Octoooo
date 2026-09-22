# Watch Lite W0 实施 readback（Astra / Grok 实施会话）

> 对象：独立 clone `Octoooo-watch-lite-prototype`，分支 `codex/watch-lite-prototype`。
> 起始 HEAD（本会话 `git rev-parse HEAD`）：`b623f7c8a9b0c9f28eb976fecab860c76811b6c3`。
> 产品变更**未提交**。本文件是**实施阶段记录**，**不是**独立评审，**不宣称 GREEN**，**不宣称 `PROTOTYPE_READY`**。
> Canonical 路径保持 `docs/review/2026-09-05-watch-lite-readback-Astra.md`。首次实施落盘日期 2026-09-05；repair-1 至 repair-6 与唯一 final P2 sweep 实际操作日期 **2026-09-06**。不为日期另建第二份 readback。
> Repair-3 结束后曾 stopped 等待复审；review ordinal 4/5/6 RED 后 owner 授权续修。独立 review-7 已对修前 candidate 判语义 GREEN。本轮为整个任务**唯一** final P2 sweep（cycle `owner-recovery-20260906-2`），**不宣称 GREEN / `PROTOTYPE_READY`**。
> 最终 review / native UI / 完整六项门禁的收口由 supervisor 写到 [`docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/final-readback.md`](../plan/octoooo-watch-lite/owner-recovery-20260906-2/final-readback.md)（完成门禁后填写）。历史指针 [`docs/plan/octoooo-watch-lite/final-readback.md`](../plan/octoooo-watch-lite/final-readback.md) 在本 checkout 缺失。
> **2026-09-08 有效指针：** 脱敏最终回执已只读拷贝到任务目录 `w0-history/`，公开摘要见
> [2026-09-08-watch-lite-w0-history-archive-Astra.md](2026-09-08-watch-lite-w0-history-archive-Astra.md)。
> 不能把旧 GREEN 当新 CORE 证据。本文不代替那份收口，也不重开 W0。

## 方法边界

- 已读 docs/05、16、21 §13、22 W0、`docs/plan/octoooo-watch-lite/acceptance-contract.md`、`coverage-matrix.json`、固化 Aindle 参考及 manifest。
- 未改 acceptance、coverage、frozen policy、cycle-state、gate 脚本、三份核心 schema、Device scope、gateway/Web 运行代码。
- 未运行 Aindle collector / Hub / OAuth / 全仓 lint/build/e2e/browser。
- 未 commit / push / 改分支。不派 subagent。不自判 GREEN。
- Repair-1 focused 命令：投影 vitest、`pnpm typecheck`、合同内 `xcodebuild`。未跑 native-ui，未重做模拟器 install/launch。
- Repair-2 focused 命令：投影 vitest、`pnpm typecheck`。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Repair-3 focused 命令：投影 vitest、`pnpm typecheck`。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Repair-4 focused 命令：投影 vitest、`pnpm typecheck`、合同内 `xcodebuild`（Swift lastValid 显示与共用模型有改）。未跑 native-ui，未重做模拟器 install/launch。
- Repair-5 focused 命令：投影 vitest、`pnpm typecheck`。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Repair-6 focused 命令：投影 vitest、`pnpm typecheck`。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Final P2 sweep focused 命令：合同内 `xcodebuild`（矩形标题绑定共享 `freshnessCopy`）。未跑投影 vitest / typecheck（TS/fixtures 未改），未跑 native-ui / 模拟器 / 完整六项门禁。
- Repair-8 focused 命令：投影 vitest、`pnpm typecheck`。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Repair-9 focused 命令：投影 vitest、`pnpm typecheck`、合同 `pnpm lint`（`eslint .`）。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Repair-10 focused 命令：投影 vitest、`pnpm typecheck`、合同 `pnpm lint`（`eslint .`）。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Repair-11 focused 命令：投影 vitest、`pnpm typecheck`、合同 `pnpm lint`（`eslint .`）。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Repair-12 focused 命令：投影 vitest、`pnpm typecheck`、合同 `pnpm lint`（`eslint .`）。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Repair-13 focused 命令：投影 vitest、`pnpm typecheck`、合同 `pnpm lint`（`eslint .`）。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。
- Repair-14 focused 命令：投影 vitest、`pnpm typecheck`、合同 `pnpm lint`（`eslint .`）。Swift/native 资源未改，**未**重跑 `xcodebuild` / native-ui / 模拟器。

## Repair-1（2026-09-06，review ordinal 1 RED → 范围内 4 个 P1）

针对独立评审可复现项，未换框架、未改 provider：

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B1 | W0-02 | `projectQuota` 只在 `previous.quota.opaqueId` 等于当前订阅不透明 ID 时保留 lastValid* | `W0-B1-negative` / `W0-B1-positive` |
| W0-B2 | W0-05 | 解析 `hostId` 与 `freshness.staleHosts`；`countsAre` 只来自显式 `kind:"task-source"` 合成证据，不用额度采样时间或 `lastActivityAt`；current 计数排除 stale host | `W0-B2-negative` ×2 / `W0-B2-positive` |
| W0-B3 | W0-02 | 额度证据必须唯一绑定窗口（`windowKey` 或 duration→label 对 `windows[].key`；多窗口无法唯一对应则未知）。单窗口仍可用证据时长显示真实单位（90m 不改写成 5h） | `W0-B3-positive` / `W0-B3-negative` |
| W0-B4 | W0-03 | `previous` 当不可信 JSON 缓存，经 `parsePreviousCache` 字段白名单重建；别名只保留固定枚举或 `demo-*`；额外字段不转发 | `W0-B4-negative` ×2 / `W0-B4-positive` |

P2-001 **未修**，机械记入唯一 P2 ledger，状态 deferred。

## Repair-2（2026-09-06，review ordinal 2 RED → 仅 W0-B1）

第二次产品修复，同根因最后一次常规修复。未改时效/窗口/缓存白名单边界，未改 B2/B3/B4 路径，未改 Swift/native。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B1 | W0-02 | `pickSubscription` 在显式 `selectedSourceId` 下不再回退到别的账号；当前 snapshot 找不到该订阅时，`projectQuota` 仍按该身份投影。同账号合规 previous 的 lastValidPct/At/Confidence 保留为历史/未知（pct 为 null，不称 live/fresh）；无 previous 则该身份未知；previous 属另一账号则丢弃，不借缓存串用。未显式选择时仍走原默认（有证据的首个或第一个订阅；空数组且未选择则 quota 为 null） | `W0-B1-negative: dual-account…` / `empty subscriptions…` / `no previous…` / `previous belonging to another…` / `current same-account…`；既有 B1 positive/negative 保留 |

P2-001 **仍 deferred**，未提前修；只把本轮核验 fingerprint 更新到唯一 ledger。

## Repair-3（2026-09-06，review ordinal 3 RED → W0-B3 + W0-B5）

第三次产品修复，也是本 cycle 最后一次 repair，并消耗唯一 strategy reset。未改 B1 选中账号缺失路径、未改 B2 任务源时效、未改 B4 缓存白名单，未改 Swift/native。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B3 | W0-02 | 当前窗口已绑定时，`lastValid*` 只在 prior 与当前账号+`windowMs`/`windowLabel`+方向一致时复用。5h used 62 不再套到同账号 7d/error 或 remaining 对象；真实分钟窗口换成 5h 也不复用。同窗口 error 仍保留该身份的 lastValid。选中账号缺失、当前窗口未绑定时仍走原 B1 同账号历史值，不静默换账号。无多窗口缓存 | `W0-B3-negative: same-account 5h…7d` / `used…remaining` / `90m…5h`；`W0-B3-positive: same-window error…`；既有 B3 当前快照窗口选择测试保留 |
| W0-B5 | W0-05 | `parseRunsCollection` 区分合法数组（含 `[]`）与缺失/`null`/非数组/坏条目。坏集合 `runsTrusted=false`，即使有 fresh `task-source` evidence 也将 `countsAre` 置 `unknown`、计数为 null，不当作当前 0。合法 `[]` 仍可以是可信 current 0 | `W0-B5-negative` ×4（`null` / 缺失 / 字符串 / 坏条目）/ `W0-B5-positive: legal empty runs array` |

P2-001 **仍 deferred**，未提前修、未做最终 sweep。

## Repair-4（2026-09-06，review ordinal 4 RED → 剩余 W0-B3 + W0-B5；owner 解除预算停止后续修）

第四次产品修复。Repair-3 的 stopped 仅为历史；本轮 owner 明确授权继续，不改 B1 账号切换保护、不改 B2 任务源时效、不改 B4 缓存白名单。P2-001 仍 deferred，未做唯一 final sweep。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B3 | W0-02 | 新增 `lastValidDirection` / `lastValidWindowLabel` / `lastValidWindowMs`。缺当前 quota evidence 时当前 pct/方向/窗口仍为未知，但保留历史样本自身的账号+窗口+方向+时间+confidence。App `lastValidLine` 显示「已用/剩余 pct% · 窗口 @ 时间」；旧缓存没有完整语义时显示「无完整窗口/方向」，不显示裸百分比。沿 previous→missing evidence→previous（再 missing / offline / 同窗 error / 恢复证据）验证，不只补一次分支。不同账号仍不复用；5h used 不混到 7d 或 remaining | `W0-B3-positive: missing evidence keeps lastValid identity…` / `W0-B3-negative: missing-evidence lastValid identity is not mixed…` / `W0-B3-negative: incomplete lastValid cache…`；既有 B1 同账号保护与 B3 当前绑定窗口测试保留 |
| W0-B5 | W0-05 | `parseRun` 按固化 Aindle Run 必填字段校验（id/hostId/tool/title/state/initiator/initiatorConfidence/stateConfidence，wait 还需 direct + `needs_input`）。`{id:"run-malformed",state:"wait"}` 及缺字段/错误类型的有限 JSON 组合使集合 untrusted，fresh task-source 下计数为 unknown 而非 current 0。合法 `[]` 仍是 current 0；完整合法 wait 仍是 current。tool/title 只用于完整性，不写入投影 | `W0-B5-negative: id-only wait run…` / `missing required Aindle run fields…` / `one malformed run untrusts…` / `W0-B5-positive: schema-complete wait run…`；既有 null/缺失/非数组/空数组测试保留 |

P2-001 **仍 deferred**，未提前修、未做最终 sweep。

## Repair-5（2026-09-06，review ordinal 5 RED → W0-B1 + W0-B2 + W0-B3；owner 授权继续）

第五次产品修复。W0-B5 保持关闭，不回退必填 run 校验与合法空任务 current 0。P2-001 仍 deferred，未做唯一 final sweep。控制面 / 合同 / gates / coverage 未改。Swift 消费已核：`quotaLine` / `lastValidLine` / `complicationPercentText` 已按 evidenceMissing 与完整 lastValid 元数据显示，本轮不改 native。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B1 | W0-02 | 正式入口先解析 `selectedSourceId`。offline / invalid / error 早返回经同一条 `quotaForRequestIdentity`：只绑定请求账号的 previous；选中 B 而 previous 是 A 时返回 B 未知，不复用 A 的 quota/62/alias，也不把 A 的 `sourceSampledAt` 写成 B 的源采样。未选中账号时仍回放上一份身份 | `W0-B1-negative: offline or invalid fallback does not reuse another account`；`W0-B1/B3 matrix: selected A/B/none × fresh → missing-evidence → offline/invalid`；既有 B1 同账号保护保留 |
| W0-B3 | W0-02 | 历史样本只整份绑定方向/窗口/时间/confidence。`bindQuotaFields` 不再把 `lastValidPct` 升成缺方向/窗口的当前 `pct`。完整 current 样本（offline 回放上一份 live 投影）仍可显示 pct+方向+窗口并降 confidence；缺证据后的 offline/invalid 保持 `pct/direction/window=null`，旧值只在 `lastValid*` | 收紧既有 `missing evidence keeps lastValid identity…` 的 offline 断言；同一矩阵覆盖 missing-evidence → offline/invalid |
| W0-B2 | W0-05 | 按 snapshot.v2 schema 有限校验 `freshness.oldestHostMs`+`staleHosts` 数组与 Host 必填字段。缺失/`null`/坏类型/坏条目使 freshness 或 hosts 不可信，`countsAre=unknown`、计数 null，不能假当前。合法 `[]` 仍表示无陈旧 host；current 且 hosts 可信时，不在 `hosts` 中的 run 不计入当前 | `W0-B2-negative: untrusted freshness/staleHosts…` / `missing or malformed hosts…` / `W0-B2-positive: legal empty staleHosts…`；既有 stale-host 与 B5 空 runs 测试保留 |

P2-001 **仍 deferred**，未提前修、未做最终 sweep。

## Repair-6（2026-09-06，cycle `owner-recovery-20260906-2`；有效 reviewer W0-B2 + W0-B3）

第六次产品修复。owner 明确要求继续且不改验收。不回退 B1 离线账号隔离、B3 缺证据历史样本整份身份、B5 畸形 run、B4 缓存白名单。P2-001 仍 deferred，未做唯一 final sweep。Swift/native 未改。控制面 / 合同 / gates / coverage 未改。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B2 | W0-05 | `parseHostsCollection` 保留 `Host.status`；与 `freshness.staleHosts` 取并集。空 `staleHosts` 不能覆盖 `status=stale`。current 过滤后若任务全落在陈旧主机上则 `countsAre=historical`，不报假 current 0。合法空 `runs` 仍可 current 0。schema 外的 host `error`/`offline` 仍使 hosts 不可信→unknown。`parseTaskSourceSampledAt` 对相同 sampledAt 去重，不同时间降为未知，不按数组首项在 current/historical 间翻转 | 修正原 `legalEmptyWithStaleStatus` 错误 current 期望；`host status stale is not overridden…` / `excluded from current even when staleHosts is empty` / `explicit host error/offline…` / `legal empty runs stay current zero…` / `opposite task-source sample times…` / `exact duplicate task-source…`；既有 staleHosts 与 B5 空 runs 测试保留 |
| W0-B3 | W0-02 | `resolveQuotaEvidence` 按 source+绑定窗口+方向+sampledAt 唯一化：完全相同重复保留；同身份方向/窗口/时间冲突则当前额度未知（不 first-wins）；不同 source 按 `selectedSourceId` 各取各的。合法单条仍显示有证据的百分比。不引入多窗口选择框架 | `opposite quota directions…` / `opposite quota sample times…` / `5h and 7d evidence…` / `exact duplicate quota…` / `different sources keep their own quota identity…` / `legal single quota sample…`；既有 7d 绑定、缺证据 lastValid、账号隔离测试保留 |

P2-001 **仍 deferred**，未提前修、未做最终 sweep。

## Final P2 sweep（2026-09-06，cycle `owner-recovery-20260906-2`；唯一一次）

独立 review-7 已对修前 fingerprint `086245aeff50a6108ebf0075d32b23b2ad0f58a4cb6269088bd5fccf992c952c`（HEAD `b623f7c8a9b0c9f28eb976fecab860c76811b6c3`）判语义 GREEN。本会话只吸收 ledger P2-001，不再做第二次 sweep。未改数据 clock、未把静态采样刷新为当前、未新建调度或框架、未改 TS/fixtures。控制面 / 合同 / gates / coverage 未改。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| P2-001 | W0-04 矩形标题 | 矩形 complication 标题从打包 `scenario.title` 改为共享 `WatchLiteDisplay.freshnessCopy`（由当前 `kind` 复用既有 `DemoScenario.title`：新鲜/过期/离线/未知）。保留 `DEMO`，标题 `minimumScaleFactor(0.7)`。provider 仍为 `.fresh` + real clock | 未新造镜像测试。focused `xcodebuild` 编译 `WatchLiteWidget.swift` 与 `WatchLiteProjection.swift` |

独立复审仍待。native-ui、complication 实机点击、完整六项门禁仍待 supervisor。

## Repair-8（2026-09-06，cycle owner-recovery-20260906-2；有效 reviewer W0-B3 重复订阅身份）

第八次产品修复。`diagnose_and_repair_fresh`：从根因唯一化订阅身份，不在 `pickSubscription` 上再叠首项特判。不回退 B1 离线账号隔离、B2 host.status/staleHosts 与 task-source 冲突、B3 缺证据 lastValid 与 used/remaining 窗口冲突、B4 缓存白名单、B5 坏 runs。P2-001 保持 absorbed，本轮无新增 P2、不做第二次 sweep。Swift/native 未改。控制面 / 合同 / gates / coverage 未改。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B3 | W0-02 | 同一 snapshot 内相同 `subscription.id` 先按窗口集合+confidence 唯一化再绑定：完全相同重复去重后正常显示；pct/resetsAt/窗口集合/confidence 冲突则当前 pct/direction/window 为 null（走既有 `quotaForRequestIdentity`），与数组顺序无关，不把冲突值写成新 lastValid。未显式选择时不同 id 的既有回退不变，但被选中的那个 id 若冲突同样降未知。同订阅同 `windows[].key`：完全相同重复可绑定，pct/resetsAt 冲突则该窗口未知。不同账号互不污染 | `duplicate subscription ids with conflicting pct…` / `exact duplicate subscription records…` / `conflicting duplicates of A do not change selected B` / `conflicting duplicates of B do not change selected A` / `identical duplicate windows…` / `same-key windows with conflicting pct or resetsAt…` / `conflicting current subscription sample is not promoted on replay`；既有 62 项投影测试保留 |

P2-001 **保持 absorbed**，本轮无新增 P2，未做第二次 sweep。

## Repair-9（2026-09-06，cycle owner-recovery-20260906-3；lint 门禁）

第九次产品修复。冻结 lint 门禁 `CI=true pnpm --config.verify-deps-before-run=false lint`（即 `eslint .`）原先 exit 1：候选产品代码 `countableRuns` 无用初值，以及 gitignore 内 Aindle 只读参考副本被 `eslint .` 扫到。不改 repair-8 订阅身份唯一化、不改 Swift/native、不改参考副本与 manifest。P2-001 保持 absorbed，本轮无新增 P2、不做第二次 sweep。控制面 / 合同 / gates / coverage 未改。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| lint | W0-01 / W0-08 | `project.ts` 去掉 `countableRuns` 无用初值，三分支仍分别赋 `[]` / 过滤后 currentRuns（全陈旧且 runs 非空则 historical 取全部 runs）/ 全部 runs。`eslint.config.js` 顶部 ignores 最小追加 `docs/plan/octoooo-watch-lite/aindle-reference/**`（eslint 不读 `.gitignore`；该目录为 W0 固化只读参考副本、非产品代码）。未改参考文件、未加 eslint-disable。 | 既有 69 项投影测试全部继续通过；lint `LINT_EXIT:0`；扫描范围见 `repair-9-evidence/lint-scope.log` |

P2-001 **保持 absorbed**，本轮无新增 P2，未做第二次 sweep。

## Repair-10（2026-09-06，cycle owner-recovery-20260906-3；有效 reviewer W0-B6 重复 run 身份）

第十次产品修复。不回退 B1 离线账号隔离、B2 host.status/staleHosts 与 task-source 冲突、B3 订阅身份唯一化与 quota 证据唯一样本、B4 缓存白名单、B5 坏 runs / 合法空数组 current 0。P2-001 保持 absorbed，本轮无新增 P2、不做第二次 sweep。Swift/native 未改。控制面 / 合同 / gates / coverage 未改。未改 subscriptions 唯一化、quota evidence、lint 排除或 native 文件。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B6 | W0-05（交叉 W0-03） | `parseRunsCollection` 在逐条 `parseRun` 通过后按 `run.id` 唯一化：完全相同重复（id、hostId、tool、title、state、initiator、initiatorConfidence、stateConfidence、waitReason、lastActivityAt）去重为一条，集合仍可信；任一上述字段冲突则沿 B5「一条不可信记录使整个 runs 集合不可信」——`runsTrusted=false`，`countsAre=unknown`、计数 null、tasks 空，不按数组顺序挑选或双计。不改变 `parseRun` 必填字段校验；合法 `[]` 仍是可信 current 0；不同 id 互不影响。投影 `tasks[].opaqueId` 由此在同一 snapshot 内唯一 | `exact duplicate run records keep one current task…` / `same run id with conflicting state/hostId/lastActivityAt…` / `exact duplicate runs on a stale host stay historical once` / `conflicting same-id runs on a stale host untrust the collection`；既有 69 项投影测试保留 |

P2-001 **保持 absorbed**，本轮无新增 P2，未做第二次 sweep。

## Repair-11（2026-09-06，cycle owner-recovery-20260906-3；有效 reviewer W0-B6 旧缓存任务身份；diagnose_and_repair_fresh 集合边界全量诊断）

第十一次产品修复。`diagnose_and_repair_fresh`：同一根因已在订阅、runs、旧缓存任务三处被发现，本轮先枚举适配器消费的全部集合边界，再一次性收口 `previous.tasks` 身份唯一化，不回退 repair-8 订阅唯一化或 repair-10 runs 唯一化。不回退 B1 离线账号隔离、B2 host.status/staleHosts 与 task-source 冲突、B3 订阅身份与 quota 证据唯一化、B4 缓存白名单、B5 坏 runs / 合法空数组 current 0。P2-001 保持 absorbed，本轮无新增 P2、不做第二次 sweep。Swift/native 未改。控制面 / 合同 / gates / coverage 未改。未改 fixtures/projections/*.json。

集合边界诊断（消费侧）：

| 集合边界 | 身份键 | 唯一化 / 冲突规则 | 状态 |
| --- | --- | --- | --- |
| `snapshot.subscriptions` | `id` | 完全相同重复去重；窗口集合/confidence 冲突则该身份当前样本未知 | 已实现（repair-8） |
| `subscription.windows` | `key` | 完全相同重复可绑定；pct/resetsAt 冲突则该窗口未知 | 已实现（repair-8） |
| `snapshot.runs` | `id` | 完全相同重复去重且集合可信；任一身份字段冲突则整个 runs 集合不可信 | 已实现（repair-10） |
| `snapshot.hosts` | `id` | 任一记录非 ok 即并入 stale；`knownHostIds` 用 Set。不按 id 冲突整集不可信：hosts 不进入 counts，ok+stale 并集比 first-wins 更保守。`hostSeenAt` 取首个合法 `seenAt`，但 `hostSeenIsNotSourceFresh` 恒为 true，不参与 source freshness 或计数 | 确认无需本轮显式去重 |
| `freshness.staleHosts` | host id | 解析后经 Set 使用，重复 id 不双计 | 已实现 |
| `request.evidence` quota | source+绑定窗口+方向+sampledAt | 完全相同重复保留；冲突则当前额度未知 | 已实现（repair-6） |
| `request.evidence` task-source | `sampledAt` | 相同去重；不同时间则任务计数未知 | 已实现（repair-6） |
| `request.publicAliases` | 对象键 | JSON 对象键天然唯一 | 确认无需处理 |
| `previous.tasks` | `opaqueId` | sanitize 白名单字段后，完全相同重复去重；同 id 任一保留字段冲突则该缓存任务集合不可信（tasks 空、`countsAre=unknown`、计数 null），不伪装 0 或历史值 | 本轮 |
| `previous.quota` | 单对象 | 非数组，无首项/双计路径 | 确认无需处理 |

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B6 | W0-05（交叉 W0-03） | `parsePreviousCache` 在 `sanitizeTask` 之后按 `opaqueId` 唯一化：完全相同重复（sanitize 保留的全部字段一致）去重为一条，集合仍可信；同 opaqueId 冲突则 `tasksTrusted=false`，offline / invalid 回退经 `emptyProjection` 输出 tasks 空、`countsAre=unknown`、active/waitingInput null，即使 `taskSourceSampledAt` 仍在也不从它推出 historical/current 0。与数组顺序无关。B4 白名单/别名/字段剔除仍先于唯一化。投影输出 `tasks[].opaqueId` 在正式 snapshot 路径与回退路径均唯一 | `exact duplicate cached wait task stays unique on offline fallback…` / `…on invalid fallback…` / `cached same opaqueId with conflicting state or lastActivityAt untrusts tasks on offline fallback…` / `…on invalid fallback…` / `tasks opaqueId stays unique across four fixtures and fresh→offline replay`；既有 73 项投影测试保留 |

P2-001 **保持 absorbed**，本轮无新增 P2，未做第二次 sweep。

## Repair-12（2026-09-06，cycle owner-recovery-20260906-4；有效 reviewer W0-B6 hosts 身份与 hostSeenAt 顺序相关）

第十二次产品修复。上一轮集合边界诊断把 `snapshot.hosts` 判为「无需显式去重」，理由是 `hostSeenIsNotSourceFresh` 恒为 true，但忽略了 `hostSeenAt` 本身是投影/缓存输出字段且取值顺序相关。本轮纠正该判断：hosts 按 `id` 唯一化，并从唯一化后的集合做顺序无关的 `hostSeenAt` 派生；同时全量核对数组首项/短路选择。不回退 B1 离线账号隔离、B2 host.status/staleHosts 与 task-source 冲突、B3 订阅身份与 quota 证据唯一化、B4 缓存白名单、B5 坏 runs / 合法空数组 current 0、B6 runs 与 previous.tasks 唯一化。P2-001 保持 absorbed，本轮无新增 P2、不做第二次 sweep。Swift/native 未改。控制面 / 合同 / gates / coverage 未改。未改 fixtures/projections/*.json。

集合边界诊断（消费侧）：

| 集合边界 | 身份键 | 唯一化 / 冲突规则 | 状态 |
| --- | --- | --- | --- |
| `snapshot.subscriptions` | `id` | 完全相同重复去重；窗口集合/confidence 冲突则该身份当前样本未知 | 已实现（repair-8） |
| `subscription.windows` | `key` | 完全相同重复可绑定；pct/resetsAt 冲突则该窗口未知 | 已实现（repair-8） |
| `snapshot.runs` | `id` | 完全相同重复去重且集合可信；任一身份字段冲突则整个 runs 集合不可信 | 已实现（repair-10） |
| `snapshot.hosts` | `id` | 完全相同重复（label、os、seenAt、status 一致）去重且集合可信；同 id 任一上述字段冲突则整个 hosts 集合不可信（`countsAre=unknown`、计数 null）。去重后任一非 ok 仍并入 stale；`knownHostIds` 来自唯一化后的集合。`hostSeenAt` 只在集合可信时取 max `seenAt`，不可信或空为 null | **本轮**。上一轮误判「无需显式去重」：`hostSeenIsNotSourceFresh` 虽恒为 true，但 `hostSeenAt` 输出值仍随原始数组首项合法 `seenAt` 翻转 |
| `freshness.staleHosts` | host id | 解析后经 Set 使用，重复 id 不双计 | 已实现 |
| `request.evidence` quota | source+绑定窗口+方向+sampledAt | 完全相同重复保留；冲突则当前额度未知 | 已实现（repair-6） |
| `request.evidence` task-source | `sampledAt` | 相同去重；不同时间则任务计数未知 | 已实现（repair-6） |
| `request.publicAliases` | 对象键 | JSON 对象键天然唯一 | 确认无需处理 |
| `previous.tasks` | `opaqueId` | sanitize 白名单字段后，完全相同重复去重；同 id 任一保留字段冲突则该缓存任务集合不可信 | 已实现（repair-11） |
| `previous.quota` | 单对象 | 非数组，无首项/双计路径 | 确认无需处理 |

顺序相关选择审计（命令 `grep -n "\[0\]\|\.find(\|break;\|\.some(\|\.every(" experiments/watch-lite/src/*.ts`，原始输出见 `repair-12-evidence/order-audit.log`）：

| 位置 | 选择 | 结论 |
| --- | --- | --- |
| `parse.ts` 原首个合法 `seenAt` + `break` | 原始 `hosts` 数组首项 | **本轮修正**（grep 已不再命中）：改为可信唯一化集合的 max `seenAt` |
| `project.ts:177` `uniqueWindowSample` `windows[0]` | 同 key 组的代表窗口 | 与顺序无关：全量 `sameWindowSample` 才返回该值，否则 null |
| `project.ts:208–209` `uniqueConfidence` `[0]` + `.every` | 同 id 组 confidence | 与顺序无关：全部相同才取该值，否则 `unknown` |
| `project.ts:230` `uniqueSubscriptionIdentities` `group[0]` | 同 id 组代表记录 | 已身份唯一化：无冲突时各条 identity 相同；有冲突则 `identityConflict`，当前样本走未知，不按首项取值 |
| `project.ts:236` `group.some` | 同 id 组是否冲突 | 与顺序无关：全量断言 |
| `project.ts:407` `pickSubscription` `.find` | 显式 `selectedSourceId` | 已身份唯一化：每个 `sourceId` 至多一条，查找结果与顺序无关 |
| `project.ts:411` `evidenced[0]` | 未显式选择且恰好一条有证据 | **本轮修正**：单元素，与顺序无关 |
| `project.ts:413` `subscriptions[0]` | 未显式选择、无证据且恰好一条订阅 | **本轮修正**：单元素；多个有证据或多个无证据订阅均不选（`quota` 为 null），不再取「有证据的首个，否则第一个」 |

四场景 fixture 与既有测试均使用显式 `selectedSourceId`，或只有一个订阅（`stale.json` / `unknown.json`）。`pickSubscription` 默认路径修改不改变 `fixtures/projections/*.json`。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B6 | W0-05（交叉 W0-03） | `parseHostsCollection` 逐条校验后按 `host.id` 唯一化：完全相同重复去重且集合仍可信；同 id 冲突则 `hostsTrusted=false`，`countsAre=unknown`、计数 null、`hostSeenAt=null`。`hostSeenAt` 不再从原始数组取首项，只在集合可信时取唯一化后 max `seenAt`。`hostSeenIsNotSourceFresh` 保持恒 true，不参与 `freshness.kind` 或计数。去重后非 ok 仍并入 stale；`knownHostIds` 来自唯一化集合 | `exact duplicate host records keep hostSeenAt and current counts…` / `same host id with conflicting seenAt or status untrusts hosts…` / `distinct host ids keep the max seenAt…` / `four demo fixtures and offline replay keep frozen hostSeenAt`；既有 78 项投影测试保留 |
| 默认订阅选择 | W0-02 | `pickSubscription` 未显式选择时：恰好一个有证据的订阅→选它；多个有证据→不选；没有证据且恰好一个订阅→选它；多个→不选 | `multiple evidenced subscriptions without selection stay null in either order`；四场景 fixture 输出不变 |

P2-001 **保持 absorbed**，本轮无新增 P2，未做第二次 sweep。

## Repair-13（2026-09-06，cycle owner-recovery-20260906-4；有效 reviewer W0-B6 任务列表输出顺序；diagnose_and_repair_fresh）

第十三次产品修复。此前已把 subscriptions/windows、runs、previous.tasks、hosts 的**取值**做成与顺序无关；本轮剩余路径是投影 `tasks` 数组的**输出顺序**。独立诊断：正式路径 `projectTasks` 对 `runs.map` 沿用输入顺序；缓存路径 `uniqueCachedTasks` 保留首次出现顺序。除 `tasks` 外，`WatchLiteProjection` 没有其他数组输出。不回退 B1–B5 及 B6 取值唯一化。P2-001 保持 absorbed，本轮无新增 P2、不做第二次 sweep。Swift/native / fixtures 未改。控制面 / 合同 / gates / coverage 未改。

输出字段自查（`WatchLiteProjection` 全部字段类型）：

| 字段 | 类型 | 是否数组输出 |
| --- | --- | --- |
| `schema` | `typeof PROJECTION_SCHEMA_V1`（字符串常量） | 否 |
| `demo` | `true` | 否 |
| `clockMode` | `ClockMode` | 否 |
| `evaluatedAt` | `string` | 否 |
| `availability` | `Connectivity` | 否 |
| `input` | `{ accepted, version, error, usedPrevious }` | 否 |
| `freshness` | `{ kind, sourceSampledAt, taskSourceSampledAt, generatedAt, hostSeenAt, lastValidAt, generatedAtIsNotSourceFresh, hostSeenIsNotSourceFresh }` | 否 |
| `quota` | `WatchLiteQuota \| null`（全标量） | 否 |
| `tasks` | `WatchLiteTask[]`（元素全标量） | **是，唯一数组输出** |
| `counts` | `{ active, waitingInput, countsAre }` | 否 |

`serializeProjection` 为 `JSON.stringify(projection)`。键序由 `emptyProjection` 与 `projectWatchLite` 的对象字面量插入顺序固定，与输入数组排列无关。内部集合（subscriptions / runs / hosts / windows / evidence / staleHosts）仍按既有唯一化取值，不出现在最终投影数组里。

fixture sha256（`shasum -a 256 experiments/watch-lite/fixtures/projections/*.json`）：

| 文件 | before | after |
| --- | --- | --- |
| fresh.json | `9727ea0e869ef2d89e620255a64ca4ed2fa3c49eda585c9acb427da8cc0ce3b5` | 相同 |
| offline.json | `2b049900d20e9ee8b926d2a6aa7a14fdb4f69fe2809167fa93276f4e1d0ca940` | 相同 |
| stale.json | `269d2d2b04c32c0f6d66130445736c4aa92ebaba9fbb7599d1f40750ba22231b` | 相同 |
| unknown.json | `169740d4553ae1c60203fe7fc5c22ef2468237eb252cb333f8875476c4bb5e95` | 相同 |

fresh/offline 的 tasks 已是 lastActivityAt 降序（active 11:57 → wait 11:55 → idle 10:00）；stale/unknown 单条。规范化后逐字节不变，未改 fixtures。

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B6 | W0-05（交叉 W0-03） | 共享 `orderProjectedTasks`：唯一化之后、输出之前，按 `lastActivityAt` 降序（null 最后）、`opaqueId` 升序。正式路径 `projectTasks` 与缓存路径 `uniqueCachedTasks` 使用同一函数。同一合法输入的排列（含完全相同重复项位于首/中/尾）`serializeProjection` 逐字节相等 | `serialized snapshot projection is byte-identical across run permutations…` / `serialized fallback projection is byte-identical across cached task permutations…`（offline 与 invalid）；既有 83 项投影测试保留，本轮共 85 |

P2-001 **保持 absorbed**，本轮无新增 P2，未做第二次 sweep。

## Repair-14（2026-09-06，cycle owner-recovery-20260906-5；有效 reviewer W0-B4 回归：时间字段宽松解析透传）

第十四次产品修复。`parseIso` 原先只用 `Date.parse` 判断可解析性并原样返回输入，JavaScript 会接受 RFC 2822 与带括号注释的自由文本，时间字段因此可以把任意字符串写进最终投影。本轮改为单一共享函数：只接受与固化 Aindle schema `z.string().datetime({ offset: true })` 等价的严格 ISO-8601（`YYYY-MM-DDTHH:mm:ss`，可选 1–9 位小数，必须带 `Z` 或 `±HH:mm`），并且 `Date.parse` 结果有限；匹配则原样返回，否则 null。不回退 B1–B6。P2-001 保持 absorbed，本轮无新增 P2、不做第二次 sweep。Swift/native / fixtures 未改。控制面 / 合同 / gates / coverage 未改。

字符串输出透传审计（`WatchLiteProjection` 每一个 `string` / `string | null`）：

| 字段 | 来源 | 校验 |
| --- | --- | --- |
| `schema` | 固定常量 `PROJECTION_SCHEMA_V1` | 固定常量 |
| `clockMode` | `request.clockMode` | 封闭：`=== "demo"` → `demo`，否则 `real` |
| `evaluatedAt` | `request.now`，缺/非法则 `new Date().toISOString()` | 严格 ISO（`parseIso`）；回退值本身为 `toISOString()` |
| `availability` | `request.connectivity` | 封闭枚举 `online` / `offline` / `unknown`，其余 `unknown` |
| `input.version` | snapshot `schema` 比对结果 | 派生封闭：`aindle.snapshot.v2` / `invalid` / `unknown`，不回显输入字符串 |
| `input.error` | 解析失败原因 | 派生封闭：`invalid_version` / `malformed` / `not_object` / `null` |
| `freshness.kind` | `evaluateFreshnessKind` | 派生封闭枚举 |
| `freshness.sourceSampledAt` | 正式路径 `quota.lastValidAt`；缓存 `previous.freshness.sourceSampledAt` | 严格 ISO |
| `freshness.taskSourceSampledAt` | `evidence.kind=task-source` 或缓存 | 严格 ISO |
| `freshness.generatedAt` | snapshot / 缓存 `generatedAt` | 严格 ISO |
| `freshness.hostSeenAt` | 可信 hosts 的 max `seenAt`，或缓存 | 严格 ISO |
| `freshness.lastValidAt` | `quota.lastValidAt` 或缓存 freshness | 严格 ISO |
| `quota.opaqueId` | snapshot：`opaqueId("sub", sourceId)`；缓存：原字段 | 生成 `wl-sub-[a-f0-9]{16}`；缓存 `^wl-sub-[a-f0-9]{16}$` |
| `quota.publicAlias` | `publicAliases` 或固定回退 / 缓存 | 白名单 `FIXED_PUBLIC_ALIASES` 或 `^demo-[a-z0-9]+(?:-[a-z0-9]+)*$` |
| `quota.direction` / `lastValidDirection` | evidence 或缓存 | 封闭枚举 `used` / `remaining` / `null` |
| `quota.windowLabel` / `lastValidWindowLabel` | snapshot：`windowLabelFromMs`；缓存：原字段 | 生成 `\d+[smhd]`；缓存 `^\d+[smhd]$` |
| `quota.resetsAt` | snapshot windows 或缓存 | 严格 ISO |
| `quota.confidence` / `lastValidConfidence` | snapshot / 缓存 | 封闭枚举 |
| `quota.lastValidAt` | evidence `sampledAt` 或缓存 | 严格 ISO |
| `tasks[].opaqueId` | snapshot：`opaqueId("run", sourceId)`；缓存：原字段 | 生成 `wl-run-[a-f0-9]{16}`；缓存 `^wl-run-[a-f0-9]{16}$` |
| `tasks[].publicAlias` | `publicAliases` 或 `task-${state}` | 白名单 / `demo-*` 正则 / `task-`+封闭状态 |
| `tasks[].state` / `stateConfidence` / `waitReason` | snapshot 或缓存 | 封闭枚举 |
| `tasks[].lastActivityAt` | snapshot runs 或缓存 | 严格 ISO |
| `counts.countsAre` | freshness / runs / hosts 可信性 | 派生封闭枚举 |
| `selectedSourceId` | 请求输入 | **不输出**；只作 `opaqueId` 哈希输入 |

`selectedSourceId` 与 snapshot 的 id/title/label 等自由文本仍不进入投影。本轮补上的封闭校验是时间字段严格 ISO，以及 `availability` 运行时枚举（原先只靠 TypeScript 联合类型）。

fixture sha256（`shasum -a 256 experiments/watch-lite/fixtures/projections/*.json`）：

| 文件 | before | after |
| --- | --- | --- |
| fresh.json | `9727ea0e869ef2d89e620255a64ca4ed2fa3c49eda585c9acb427da8cc0ce3b5` | 相同 |
| offline.json | `2b049900d20e9ee8b926d2a6aa7a14fdb4f69fe2809167fa93276f4e1d0ca940` | 相同 |
| stale.json | `269d2d2b04c32c0f6d66130445736c4aa92ebaba9fbb7599d1f40750ba22231b` | 相同 |
| unknown.json | `169740d4553ae1c60203fe7fc5c22ef2468237eb252cb333f8875476c4bb5e95` | 相同 |

| ID | 验收项 | 本轮实际改动 | 对应测试 |
| --- | --- | --- | --- |
| W0-B4 回归 | W0-03（交叉 W0-05） | 共享 `parseIso`：严格 ISO-8601 datetime（offset 必有）；缓存路径与 snapshot 路径全部时间字段走同一函数。RFC 2822 / 括号注释 / 仅日期 / 无偏移等返回 null，序列化不含合成 marker | `synthetic secret in cached time fields…offline` / `…invalid fallback` / `synthetic secret in snapshot time fields…` / `strict ISO-8601 without milliseconds or with offset is kept verbatim` / `non-strict datetime forms are dropped…`；既有 85 项投影测试保留，本轮共 90 |

P2-001 **保持 absorbed**，本轮无新增 P2，未做第二次 sweep。

## W0-01–08

| ID | 实施状态 | 证据 | 未完成 / 待他人 |
| --- | --- | --- | --- |
| W0-01 | 已交付软件 | `experiments/watch-lite/src/project.ts` 白名单投影；合成 fixture 在 `fixtures/`；引用与 MIT：`experiments/watch-lite/AINDLE-REFERENCE.md`（repair-12 把 hosts 纳入「集合身份唯一化规则」：按 `id` 完全相同重复去重、冲突则集合不可信，并明确 `hostSeenAt` 为已知主机最近一次被看到的时间、不是源采样时间。repair-13 追加：tasks 输出顺序规范化，唯一化后按 lastActivityAt 降序、opaqueId 升序，与输入顺序无关。repair-14 追加：时间字段只接受与 Aindle `datetime({ offset: true })` 等价的严格 ISO-8601，其余为 null，不经 `Date.parse` 宽松解析）。测试 `tests/watch-lite.test.ts` 覆盖 v2 白名单与 unknown version。无生产服务、无 collector 复制。repair-9：`eslint.config.js` 最小排除 `docs/plan/octoooo-watch-lite/aindle-reference/**`（W0 固化 Aindle 只读参考副本、非产品代码、gitignore 内；eslint 不读 `.gitignore`），产品路径仍在扫描范围内。 | 独立 reviewer 逐条核验 |
| W0-02 | 实施已按 repair-8 唯一化订阅身份；待复审 | 有合成证据且窗口唯一绑定才显示当前 pct/方向/实际窗口；同 source 同窗口方向或时间冲突则当前额度未知，完全相同重复去重，不同 source 不串用；同一 snapshot 内相同 subscription.id 先唯一化再绑定，完全相同重复去重，冲突则当前样本未知且与数组顺序无关，不把冲突值写成 lastValid 或升成当前值。缺证据时当前值为未知，lastValid 保留该历史样本的窗口/方向/时间/confidence；offline/invalid 早返回先绑定请求账号，不把 A 的额度回给 B。90m 不改写成 5h/7d；generatedAt 与 host.seenAt 不能当源 fresh。repair-12：未显式 `selectedSourceId` 时不再取「有证据的首个订阅，否则第一个订阅」；恰好一个有证据则选它，多个有证据或多个无证据订阅则 `quota` 为 null。四场景 fixture 因显式选择或单订阅不受影响。 | 独立 reviewer 复验 B3 重复订阅身份 |
| W0-03 | 实施已按 repair-14 严格校验；待复审 | direct/derived 保留；wait 固定 `waitIsPermissionApproval: false`；idle 固定 `idleIsSuccess: false`；无进度字段；自由文本不透传；secret fixture 全序列化不含 `SECRET_*`；畸形输入与畸形 previous 不崩溃、不输出原对象；离线缓存不再 spread 额外字段或未白名单别名。正式 snapshot 路径与 offline/invalid 回退路径的 `tasks[].opaqueId` 均唯一：snapshot.runs 同 id 完全相同重复去重、冲突则 tasks 空；previous.tasks 按 opaqueId 同样处理。hosts 同 id 冲突时集合不可信，计数 unknown，不按数组顺序挑选主机身份。`tasks` 输出顺序在两条路径均按 lastActivityAt 降序、opaqueId 升序，与输入排列及重复项位置无关。时间字段（`evaluatedAt` / `resetsAt` / `lastValidAt` / `sourceSampledAt` / `taskSourceSampledAt` / `generatedAt` / `hostSeenAt` / `lastActivityAt`）只接受严格 ISO-8601 datetime（offset 必有），RFC 2822 与括号注释等宽松形式为 null，序列化不含合成 marker。 | 独立 reviewer 复验 B4 时间字段严格校验、opaqueId 唯一、hosts 身份与 tasks 输出顺序 |
| W0-04 | 原生工程可构建；P2 sweep 重跑 focused native-build，未跑模拟器可视 | `experiments/watch-lite/native/WatchLite.xcodeproj` scheme `WatchLite`；bundle `com.octoooo.watchlite.demo`。矩形标题现绑定 `WatchLiteDisplay.freshnessCopy`。共用模型的 lastValid 窗口/方向字段与 `lastValidLine` 仍按完整身份显示历史值。 | **native-ui 未做**：四场景截图、文字截断/滚动肉眼、**真实表盘 complication 点击**、`native-ui-observations.json` 均待 supervisor。S9 **真机未测**。 |
| W0-05 | 实施已按 repair-14 严格校验；待复审 | fixture 采样时间写死；`--demo-now` 相同时投影相等；默认真实时钟。注入的 `now` 与缓存/snapshot 时间字段均走严格 ISO；非法时钟回退 `toISOString()`，不把宽松日期写进 `evaluatedAt`。App 与 Widget 共用 `Shared/` 与 `fixtures/projections/*.json`。任务计数不再继承额度 fresh；v2 无任务源采样或 task-source 时间冲突时 `countsAre` 为 unknown；current 不计 stale host（`staleHosts` 或 `status=stale`），空 `staleHosts` 不能覆盖 host 自身 stale。过期计数 `countsAre=historical`。`runs` 为 null/缺失/非数组/或缺 Aindle 必填字段的条目时计数为 unknown；合法 `[]` 才是可信当前 0。同一 snapshot 内相同 `run.id`：完全相同重复去重后只计一次；字段冲突则整个 runs 集合不可信。重开旧缓存 `previous.tasks` 按 `opaqueId` 同样唯一化：完全相同重复只计一次且 `countsAre` 仍可为 historical；同 id 字段冲突则任务集合不可信（`countsAre=unknown`、计数 null、tasks 空），不把冲突缓存伪装成 0 或历史值。同一 snapshot 内相同 `host.id`：完全相同重复去重后集合仍可信；字段冲突则 hosts 不可信（`countsAre=unknown`、计数 null、`hostSeenAt=null`）。`hostSeenAt` 只在 hosts 可信时取唯一化后最新 `seenAt`，不是源采样时间，不参与 `freshness.kind` 或计数。四场景与 offline 回放的 `hostSeenAt` 仍为 `2026-09-05T11:59:50.000Z`。投影 `tasks` 在正式路径与 offline/invalid 回退路径均按 lastActivityAt 降序、opaqueId 升序输出，与输入顺序无关；四场景 fixture 字节不变。无 URLSession、无后台模式。 | 重开旧样例的**可视**确认、complication 与 App 同屏语义待 supervisor |
| W0-06 | 已写清单 | `experiments/watch-lite/W1-preparation.md` §1–4、§10 | 清单正确性待评审；W1 未授权 |
| W0-07 | 已写清单 | 同文件 §5–7：设备矩阵、S9 真机未测、华为型号待定、原请求候选与会话连续性未验证、R5 | 同上 |
| W0-08 | 本 readback + P2 ledger + focused 门禁 | 本文；`docs/review/2026-09-05-watch-lite-deferred-p2-Astra.md`（P2-001 已实施吸收，repair-8/repair-9/repair-10/repair-11/repair-12/repair-13/repair-14 无新增 P2）；docs/05 §0 / docs/16 §8 仅增补隔离实验状态（含 repair-14）。Q4/Q7/Q8/Q9 表未改。repair-14 focused vitest `VITEST_EXIT:0`、typecheck `TYPECHECK_EXIT:0`、lint `LINT_EXIT:0`，日志见 `docs/plan/octoooo-watch-lite/owner-recovery-20260906-5/repair-14-evidence/`。 | **不宣称 PROTOTYPE_READY**。完整 lint/typecheck/build/projection/native-build/native-ui 六项待 supervisor。最终收口见 [`docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/final-readback.md`](../plan/octoooo-watch-lite/owner-recovery-20260906-2/final-readback.md)。 |

## Focused 命令（repair-1，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  24 passed (24)
   Start at  01:16:05
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/repair-1-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/repair-1-evidence/typecheck.log`。

原生构建（合同命令，`CODE_SIGNING_ALLOWED=NO`，derivedData 在控制目录）：

```
** BUILD SUCCEEDED **
```

exit 0。Widget 被 Copy 到 `WatchLite.app/PlugIns/WatchLiteWidget.appex`。日志：`docs/plan/octoooo-watch-lite/repair-1-evidence/native-build.log`。

未跑：`pnpm lint`、`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl 重装。

首次实施（2026-09-05）的 focused 日志仍在 `docs/plan/octoooo-watch-lite/impl-evidence/`，不覆盖。

## Focused 命令（repair-2，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  29 passed (29)
   Start at  01:43:31
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/repair-2-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/repair-2-evidence/typecheck.log`。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/repair-2-evidence/native-build-skipped.log`。

未跑：`pnpm lint`、`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-3，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  38 passed (38)
   Start at  02:12:47
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/repair-3-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/repair-3-evidence/typecheck.log`。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/repair-3-evidence/native-build-skipped.log`。

未跑：`pnpm lint`、`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-4，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  45 passed (45)
   Start at  09:09:28
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906/repair-4-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906/repair-4-evidence/typecheck.log`。

原生构建（合同命令，`CODE_SIGNING_ALLOWED=NO`，derivedData 在控制目录）：

```
** BUILD SUCCEEDED **
```

exit 0。Widget 被 Copy 到 `WatchLite.app/PlugIns/WatchLiteWidget.appex`。日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906/repair-4-evidence/native-build.log`。

未跑：`pnpm lint`、`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-5，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  50 passed (50)
   Start at  09:44:37
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906/repair-5-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

`--listFiles` 含 `experiments/watch-lite/src/{types,freshness,opaque-id,parse,previous-cache,project,index}.ts` 与 `tests/watch-lite.test.ts`。日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906/repair-5-evidence/typecheck.log`。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906/repair-5-evidence/native-build-skipped.log`。

未跑：`pnpm lint`、`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-6，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  62 passed (62)
   Start at  10:20:46
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/repair-6-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

`--listFiles` 含 `experiments/watch-lite/src/{types,freshness,opaque-id,parse,previous-cache,project,index}.ts` 与 `tests/watch-lite.test.ts`。日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/repair-6-evidence/typecheck.log`。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/repair-6-evidence/native-build-skipped.log`。

未跑：`pnpm lint`、`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（final P2 sweep，2026-09-06）

投影 / typecheck：**未跑**（本轮未改 TypeScript / fixtures）。

原生构建（合同命令，`CODE_SIGNING_ALLOWED=NO`，derivedData 在 `docs/plan/octoooo-watch-lite/derived-data`）：

```
xcodebuild -project experiments/watch-lite/native/WatchLite.xcodeproj -scheme WatchLite -sdk watchsimulator -destination 'generic/platform=watchOS Simulator' -derivedDataPath docs/plan/octoooo-watch-lite/derived-data CODE_SIGNING_ALLOWED=NO build
```

日志摘录：

```
SwiftCompile ... WatchLiteWidget.swift ... (in target 'WatchLiteWidget')
SwiftCompile ... WatchLiteProjection.swift ... (in target 'WatchLiteWidget')
** BUILD SUCCEEDED **
NATIVE_BUILD_EXIT:0
```

exit 0。Widget 被 Copy 到 `WatchLite.app/PlugIns/WatchLiteWidget.appex`。原始日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/repair-7-evidence/native-build.log`。

未跑：`pnpm lint`、`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-8，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  69 passed (69)
   Start at  11:33:08
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/repair-8-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/repair-8-evidence/typecheck.log`。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/repair-8-evidence/native-build-skipped.log`。

未跑：`pnpm lint`、`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-9，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  69 passed (69)
   Start at  11:45:49
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-9-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-9-evidence/typecheck.log`。

lint（`CI=true pnpm --config.verify-deps-before-run=false lint`，即 `eslint .`）：

```
$ eslint .
LINT_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-9-evidence/lint.log`。

扫描范围（`CI=true pnpm --config.verify-deps-before-run=false exec eslint . --format json`）：`experiments/watch-lite/src/*.ts`（7 个文件）与 `tests/watch-lite.test.ts` 在范围内；`docs/plan/octoooo-watch-lite/aindle-reference/` 命中 0。证明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-9-evidence/lint-scope.log`；原始 JSON：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-9-evidence/lint-scope.json`。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-9-evidence/native-build-skipped.log`。

未跑：`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-10，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  73 passed (73)
   Start at  12:24:03
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-10-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-10-evidence/typecheck.log`。

lint（`CI=true pnpm --config.verify-deps-before-run=false lint`，即 `eslint .`）：

```
$ eslint .
LINT_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-10-evidence/lint.log`。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-10-evidence/native-build-skipped.log`。

未跑：`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-11，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  78 passed (78)
   Start at  12:55:17
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-11-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-11-evidence/typecheck.log`。

lint（`CI=true pnpm --config.verify-deps-before-run=false lint`，即 `eslint .`）：

```
$ eslint .
LINT_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-11-evidence/lint.log`。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-3/repair-11-evidence/native-build-skipped.log`。

未跑：`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-12，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  83 passed (83)
   Start at  13:28:00
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-12-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-12-evidence/typecheck.log`。

lint（`CI=true pnpm --config.verify-deps-before-run=false lint`，即 `eslint .`）：

```
$ eslint .
LINT_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-12-evidence/lint.log`。

顺序相关选择审计（`grep -n "\[0\]\|\.find(\|break;\|\.some(\|\.every(" experiments/watch-lite/src/*.ts`）：原始输出见 `docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-12-evidence/order-audit.log`。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-12-evidence/native-build-skipped.log`。

未跑：`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-13，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  85 passed (85)
   Start at  14:09:19
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-13-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-13-evidence/typecheck.log`。

lint（`CI=true pnpm --config.verify-deps-before-run=false lint`，即 `eslint .`）：

```
$ eslint .
LINT_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-13-evidence/lint.log`。

fixture sha256 before/after：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-13-evidence/fixtures-sha256-before.txt` 与 `fixtures-sha256-after.txt`，四文件哈希相同。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-4/repair-13-evidence/native-build-skipped.log`。

未跑：`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## Focused 命令（repair-14，2026-09-06）

投影（`CI=true pnpm --config.verify-deps-before-run=false exec vitest run tests/watch-lite.test.ts`）：

```
 Test Files  1 passed (1)
      Tests  90 passed (90)
   Start at  14:45:37
VITEST_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-5/repair-14-evidence/vitest.log`。

typecheck（`CI=true pnpm --config.verify-deps-before-run=false typecheck`）：

```
$ tsc --noEmit
TYPECHECK_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-5/repair-14-evidence/typecheck.log`。

lint（`CI=true pnpm --config.verify-deps-before-run=false lint`，即 `eslint .`）：

```
$ eslint .
LINT_EXIT:0
```

日志：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-5/repair-14-evidence/lint.log`。

fixture sha256 before/after：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-5/repair-14-evidence/fixtures-sha256-before.txt` 与 `fixtures-sha256-after.txt`，四文件哈希相同。

原生构建：**跳过**。Swift / xcodeproj / Widget 资源 / 共享 native fixture 本轮未改。说明：`docs/plan/octoooo-watch-lite/owner-recovery-20260906-5/repair-14-evidence/native-build-skipped.log`。

未跑：`pnpm build`、全仓 test、browser、e2e、Aindle gate、native-ui、simctl、合同六项完整门禁。

## 未验证项（不得写成通过）

- Apple Watch S9 真机、蓝牙、蜂窝、耗电、腕上通知
- 真实 Aindle Hub / 上游限额 / 原 Agent 会话
- 四场景 Demo 的 supervisor 肉眼验收与 complication 实机点击
- 完整六项合同门禁
- 本 P2 改动的独立语义复审（review-7 GREEN 针对修前 fingerprint `086245aeff50a6108ebf0075d32b23b2ad0f58a4cb6269088bd5fccf992c952c`；本实施会话不自判 GREEN）
- repair-8 重复订阅身份唯一化的独立语义复审（本实施会话不自判 GREEN）
- repair-9 lint 门禁修复的独立语义复审（本实施会话不自判 GREEN）
- repair-10 重复 run 身份唯一化的独立语义复审（本实施会话不自判 GREEN）
- repair-11 旧缓存任务身份唯一化与集合边界收口的独立语义复审（本实施会话不自判 GREEN）
- repair-12 hosts 集合身份、`hostSeenAt` 派生与默认订阅选择的独立语义复审（本实施会话不自判 GREEN）
- repair-13 任务列表输出顺序规范化的独立语义复审（本实施会话不自判 GREEN）
- repair-14 时间字段严格 ISO-8601 校验的独立语义复审（本实施会话不自判 GREEN）
- W1/W2/W3、CORE
- native-ui 与最终收口：已由 supervisor 完成，见 [`docs/plan/octoooo-watch-lite/owner-recovery-20260906-5/final-readback.md`](../plan/octoooo-watch-lite/owner-recovery-20260906-5/final-readback.md)（历史指针 `owner-recovery-20260906-2/final-readback.md` 保留）

## 下一步（不自动开工）

repair-14 产品改动已落在未提交工作树。等待 supervisor 对时间字段严格 ISO-8601 校验的独立复审与完整六项门禁。W1 仍须单独授权。focused lint/投影绿 ≠ 日用、≠ 上架、≠ `PROTOTYPE_READY`。本实施会话**不宣称 GREEN / READY**。

## 最终状态（实施会话）

实施会话最后一轮（repair-14）记录：共享 `parseIso` 改为与 Aindle `datetime({ offset: true })` 等价的严格 ISO-8601；缓存与 snapshot 时间字段不再经 `Date.parse` 宽松透传；四场景 fixture sha256 不变；focused vitest 90 passed、typecheck 0、lint 0。实施会话不自判 GREEN。

## 最终状态（supervisor 收口，2026-09-06）

**PROTOTYPE_READY（W0 软件原型）。** 独立零上下文 review-14（Codex gpt-5.6-sol/max，cycle `owner-recovery-20260906-5`，候选 fingerprint `a7d694404ef4dc4a549fc4633819dd0021c1639f53774dba2f360521ad52f645`）判语义 GREEN；六项冻结门禁 projection / lint / typecheck / build / native-build / native-ui 经 `cycle_control.py --record-gate` 全部 exit 0；`--finalize` 生成 [`docs/plan/octoooo-watch-lite/owner-recovery-20260906-5/final.json`](../plan/octoooo-watch-lite/owner-recovery-20260906-5/final.json)。native-ui 在 Octoooo W0 S9 41mm（watchOS 26.5）模拟器上实际完成：四场景与重开截图、真实时钟下打包样例显示过期、系统表盘 Watch Lite complication 由 owner 在 Xcode 27 Device Hub 中真实点击并冷启动 App、fresh/stale 两场景滚动到底可读（唯一瑕疵 P2-003：上次有效时间戳末尾省略号）。收口报告与截图 hash：[`owner-recovery-20260906-5/final-readback.md`](../plan/octoooo-watch-lite/owner-recovery-20260906-5/final-readback.md)。累计产品修复 14 次、独立评审 14 次。

仍未验证／后置：Apple Watch S9 真机、蓝牙/蜂窝/耗电、真实 Aindle 来源、审批、上架、W1/W2/W3、CORE。
