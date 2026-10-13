# Watch Lite W0 · Deferred P2 ledger（唯一）

任务 `octoooo-watch-lite` / 阶段 W0 / cycle `initial-20260905`，最终一次 P2 sweep 在 cycle `owner-recovery-20260906-2`。
本文件是 **Watch Lite W0** 任务唯一 P2 ledger。CORE 日用修复使用另一份
[2026-09-08-core-daily-deferred-p2-Astra.md](2026-09-08-core-daily-deferred-p2-Astra.md)，
不重开本任务 final sweep。控制面 sweep 记账仍由当时 supervisor 处理。
**2026-09-08 有效指针：** 最终回执脱敏副本见任务 `w0-history/` 与
[W0 档案摘要](2026-09-08-watch-lite-w0-history-archive-Astra.md)。
Canonical 路径保持 `2026-09-05`；repair-1 至 repair-6 与本次唯一 final P2 sweep 实际操作日期 **2026-09-06**。本任务只做这一次 P2 sweep。

## 独立评审增量

来源：review ordinal 1（candidate HEAD `b623f7c8a9b0c9f28eb976fecab860c76811b6c3`，fingerprint `c1e12e884f72f05ecbbd2c3f877a882bf8d70eff00c022ef7f6602549bc966ec`）。
下列历史条目在 repair-1 至 repair-6 **未修**、未提前 sweep、未提升严重度；记录保留。

| ID | 来源 | 摘要 | 状态 |
| --- | --- | --- | --- |
| P2-001 | review-1 | Widget provider 固定使用 `.fresh` 场景名但采用 real clock；矩形 complication 标题可能与过期语义不符 | absorbed（实施已吸收；review-8 至 review-14 独立确认） |
| P2-002 | review-14 | `parseIso` 严格 ISO-8601 正则接受格式匹配但日历无效的日期（如 `2026-02-30T12:00:00Z`），正式投影原样保留；超出 Aindle datetime grammar、不能携带自由文本 | deferred（V2.4.2 defense-in-depth；不开第二次 sweep） |
| P2-003 | supervisor native-ui（2026-09-06） | App 额度段“上次有效 … @ <ISO 时间戳>”受 `lineLimit(3)` 限制，时间戳末尾以省略号截断（fresh/stale 均出现），数值/方向/窗口仍可读 | deferred（仅记账） |

- first_seen_candidate：`c1e12e884f72f05ecbbd2c3f877a882bf8d70eff00c022ef7f6602549bc966ec`
- location：`experiments/watch-lite/native/WatchLiteWidget/WatchLiteWidget.swift:20-22`（标题文案约 L63–71）
- evidence：provider 硬编码 scenario `fresh` + real clock，而打包样例会按真实时钟老化
- impact：共享 freshness 计算仍可能得到 stale，但矩形标题仍可能显示「新鲜」
- last_validated_candidate（修前，独立 review-7 GREEN，非本会话自计算）：`086245aeff50a6108ebf0075d32b23b2ad0f58a4cb6269088bd5fccf992c952c`（HEAD `b623f7c8a9b0c9f28eb976fecab860c76811b6c3`）。本 sweep 之后的工作树 fingerprint 未当作独立验证。
- resolution：矩形标题改为 `WatchLiteDisplay.freshnessCopy`（由当前 `kind` 复用既有 `DemoScenario.title`：新鲜/过期/离线/未知），保留 `DEMO`；不改 provider 数据 clock、不刷新静态采样。独立复审仍待。
- repair-2：未修、未提升；review ordinal 2 仍见此条。本轮未改 Swift/native。
- repair-3：未修、未提升、未做最终 sweep；review ordinal 3 仍见此条且无新增 P2。本轮未改 Swift/native。`last_validated_candidate` 为本会话 `python3 ~/.octoworkflow/candidate_fingerprint.py` 在写入本字段前的 `git-diff-v1` 值。
- repair-4：未修、未提升、未做最终 sweep。本轮改了 Swift 共用模型的 lastValid 窗口/方向字段与 App 历史值文案；P2-001 仍是 Widget provider 固定 `.fresh` 场景名问题，不在本轮范围。无新增 P2。
- repair-5：未修、未提升、未做最终 sweep。本轮只改 TypeScript 投影身份/回退与 freshness 结构可信性，未改 Widget provider。无新增 P2。`last_validated_candidate` 为本会话 `python3 ~/.octoworkflow/candidate_fingerprint.py` 在写入该字段前的 `git-diff-v1` 值。
- repair-6：未修、未提升、未做最终 sweep。本轮只改 TypeScript 投影的 host.status 并集与 evidence 唯一身份，未改 Widget provider。无新增 P2。`last_validated_candidate` 为本会话 `python3 ~/.octoworkflow/candidate_fingerprint.py` 在写入该字段前的 `git-diff-v1` 值。
- final P2 sweep（唯一一次，2026-09-06，cycle `owner-recovery-20260906-2`）：实施吸收 P2-001。矩形标题绑定共享 `WatchLiteDisplay.freshnessCopy`。focused `xcodebuild` 见 `docs/plan/octoooo-watch-lite/owner-recovery-20260906-2/repair-7-evidence/native-build.log`（`** BUILD SUCCEEDED **`，`NATIVE_BUILD_EXIT:0`）。未改 TS/fixtures、未新建调度或框架、未跑 native-ui / 完整六项门禁。独立复审仍待。不再做第二次 sweep。

- P2-002：first_seen_candidate `a7d694404ef4dc4a549fc4633819dd0021c1639f53774dba2f360521ad52f645`；location `experiments/watch-lite/src/parse.ts:12`；resolution：未来合同可增加日历合法性校验使其返回 null；控制面记录 `docs/plan/octoooo-watch-lite/owner-recovery-20260906-5/p2-002-deferred.json`。
- P2-003：first_seen_candidate `a7d694404ef4dc4a549fc4633819dd0021c1639f53774dba2f360521ad52f645`；location `experiments/watch-lite/native/WatchLite/ContentView.swift:76`；evidence：`docs/plan/octoooo-watch-lite/screenshots/fresh-scrolled-quota.png`、`stale-scrolled-mid-2-quota.png`（控制面）；resolution：可改为允许换行或缩短时间显示，待下一次产品变更；控制面记录 `owner-recovery-20260906-5/p2-003-candidate.json`。
- supervisor 收口（2026-09-06）：唯一 final P2 sweep 仍只有 1 次（P2-001）；P2-002/P2-003 按 policy 只记账不修；本任务 W0 已在 `owner-recovery-20260906-5/final.json` 收口为 PROTOTYPE_READY（真机 NOT_TESTED）。

## 实施会话自记（非正式 P2，供 supervisor 决定是否纳入 sweep）

无新增。repair-8 无新增 P2。repair-9 无新增 P2。repair-10 无新增 P2。repair-11 无新增 P2。repair-12 无新增 P2。repair-13 无新增 P2。repair-14 无新增 P2。native-ui、真机、完整六项门禁、独立复审仍属合同内待 supervisor 的 required gate / 后置范围，不是本 ledger 的新增 P2 条目。


## 2026-09-13 主线核对增量

本次用户授权逐项修复历史不足：P2-002 增加日历合法性判断并覆盖闰年/世纪年、二月溢出与24时负例；P2-003 的“上次有效”文字取消三行截断，保留垂直自适应。新验收见主线核对记录；不改写2026-09-06的历史sweep次数或独立结论。
