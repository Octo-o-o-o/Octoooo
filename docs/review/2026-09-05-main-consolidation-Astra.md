# 2026-09-05 · 本地分支 / worktree 整合说明 · Astra

日期：2026-09-05。本文是本轮整合的边界说明，不是完整门禁回执，也不是新的决策状态源。
裁定仍以 [docs/05](../05-open-questions-and-next.md) 为准。本文不实施
[docs/22](../22-daily-use-convergence-IMPL-PROMPT-Astra.md) 的 W0 或 CORE。

**开发代码可以整合，不等于生产就绪或项目全部完成。**

本轮允许改动只覆盖 `vitest.config.ts`、`eslint.config.js`、`README.md`、
`docs/05-open-questions-and-next.md` 与本文。`src/`、`web/`、`firmware/` 与业务 tests
相较契约 1.1.0 产品基线未改。完整整合门禁由 supervisor 在干净 post-commit candidate
上执行，并提供单独真实回执；本文不写未实际运行的新 gate 结果，也不写未来 main hash。

## 1. 本地四个原分支

本会话 `git rev-parse` / `git log`：

| 分支 | 当前 hash | 相对共同祖先 `91abbe099988f81ae06805687503e47ff1b9cbc3` |
| --- | --- | --- |
| `main`（`origin/main`） | `91abbe099988f81ae06805687503e47ff1b9cbc3` | 无独有提交 |
| `feat/tab5-firmware`（`origin/feat/tab5-firmware`） | `91abbe099988f81ae06805687503e47ff1b9cbc3` | 无独有提交 |
| `claude/friendly-mccarthy-c5cb1f`（`origin/claude/friendly-mccarthy-c5cb1f`） | `91abbe099988f81ae06805687503e47ff1b9cbc3` | 无独有提交 |
| `feat/contract-1.1.0` | `5d34376ab5c55ea217d0f0ec5524974e17e6a665` | 升版与评估文档 |

`main` / `feat/tab5-firmware` / `claude/friendly-mccarthy-c5cb1f` 都停在旧共同祖先，
无独有提交。产品升版与后续文档在 `feat/contract-1.1.0`。

控制目录 `docs/private/plan/main-consolidation/baseline.json` 记录整合开始时
`feat/contract-1.1.0` 为 `3befa9ec11966d3a16da8deac74df772e2d89ae7`。其后父提交
`5d34376ab5c55ea217d0f0ec5524974e17e6a665` 只改
`docs/21-daily-use-convergence-plan-Astra.md` 与
`docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md`（本会话 `git show --stat 5d34376`）。
主工作区原 dirty 只这两份 Astra 文件，已纳入该提交。`baseline.json` 同时记录
`old_worktree_clean: true`、`stash_empty: true`。

本轮提交前，隔离 clone 分支 `codex/main-consolidation-20260905` 与 `feat/contract-1.1.0`
同为 `5d34376ab5c55ea217d0f0ec5524974e17e6a665`。docs/21、22 的 r3 已在该父提交保存，
本轮只读保留。

## 2. 契约 1.1.0 已落盘；产品代码保持

本会话 `git log --format='%H %s'`：

- `d492d04b7e8206811ddbe08705dca6dba2f90098` `feat: 契约升版至 1.1.0（S0–S6 竖切实施）`
- `7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d` `chore: 契约 1.1.0 唯一 final P2 sweep 收口`

`git diff --stat 7e02e1e HEAD -- src web firmware tests devices.yaml docs/contracts`
为空。1.1 产品代码与合法测试保持不变；本轮不删文件、不 revert 分支成果。

canonical schema 已是 1.1.0，例如 `docs/contracts/activity.schema.json` 的
`$id` / `schema_version` const，以及根目录 `devices.yaml` 的 `schema_version: 1.1.0`。

历史 sweep 记录在
[2026-09-02-routing-presentation-dimensions-review-triage.fable.md §7](2026-09-02-routing-presentation-dimensions-review-triage.fable.md)。
契约升版旧 P2 sweep 已做，仍 deferred 三项：`S0-P2-1`、`S1-P2-1`、`S2-P2-1`。
不能开第二次 sweep。该历史 GREEN / sweep 只称历史，不是本整合轮新门禁通过。
`baseline.json` 的 `legacy_validation` 摘录：旧 review 产物若用当前 validator 重放会因
`missing_control_binding` 被拒，不得改写历史 artifact，也不得当作本轮 GREEN。

## 3. 扫描隔离（I1）

正式发现集合由仓库配置排除 `.claude/worktrees/**`，不是单次命令行 `--exclude`，
也不靠删除旧 worktree 遮掩：

- `vitest.config.ts`：在 `configDefaults.exclude` 与原 `**/dist/**` 之上追加
  `.claude/worktrees/**`；`tests/browser.test.ts` 仍仅在 argv 请求该文件时纳入，
  默认走 `vitest.browser.config.ts` 专项入口。
- `eslint.config.js`：同一全局 `ignores` 项 `.claude/worktrees/**`。

验证入口是控制目录只读脚本 `docs/private/plan/main-consolidation/discovery.py`
（嵌套哨兵排除，根哨兵及现有合法测试保留；嵌套坏 TS 不 lint，根坏 TS 仍失败）。
不固定测试总数，不删合法测试。

## 4. 真实 cutover 与未验证项

以下摘自本任务控制目录 `docs/private/plan/main-consolidation/baseline.json`，
是上一任务材料的范围摘录，不是本轮产品 GREEN。本轮不读取另一任务私有目录，
不覆盖旧 ledger 或私有运行记录。

- 真实 cutover S2：blocker `S2-C7-B1-evidence-note-overclaim`。三门禁 exit 0，但
  `evidence_note` 声称 owner 确认全部并发工作结束且无日志支撑；RED 仍在，无
  `final.json`。不得声称真实运行全部验收通过。
- 真实 cutover S3：三份 readiness 门禁 exit 0 且已 `finalized`；无 install /
  实际 ntfy / browser 声称。
- 真实库测试数据、Mac mini install、实际 ntfy / 设备 / 原 Agent 连接继续未验。
  不因本次合并执行清理或安装。
- `baseline.json` 的 `planned_work`：docs/21 CORE 正确性修复与 Watch Lite 都未实施。
  本轮也不实施。

物理项（Tab5 实机、launchd 真实注册、正式系统激活、Safari/iPad 真机、S9 手表实测）
保持既有 ⚠️。T0 `t0_connection_status` 仍为 `NOT_VERIFIED`。

## 5. 下一入口（I5）

[docs/22](../22-daily-use-convergence-IMPL-PROMPT-Astra.md) r3 prompt 保持原样，
策略合同仍有效。新会话未明确执行前不得开工。默认入口是 W0 只读原型：无需部署整套核心，
也不以先完成 CORE / 完整 T1/T2 / E1 为前置。真实腕上、审批、上架不在 W0。
CORE 须明确选择。W1/W2/W3 与 CORE 的 S3 都不是默认预接受阶段。

本会话实测当前主机工具链（SDK 存在 ≠ 构建通过，本轮未做 watchOS 构建）：

```text
$ xcodebuild -version
Xcode 27.0
Build version 27A5194q

$ xcrun --sdk watchsimulator --show-sdk-version
27.0

$ xcrun --sdk watchsimulator --show-sdk-path
.../WatchSimulator.platform/Developer/SDKs/WatchSimulator27.0.sdk

$ xcrun simctl list runtimes
watchOS 26.5 (26.5 - 23T570) - com.apple.CoreSimulator.SimRuntime.watchOS-26-5

$ xcrun simctl list devices available
-- watchOS 26.5 --
（该 runtime 下当前无设备实例）
```

新 W0 可创建模拟设备。不能把 SDK / runtime 存在称为构建通过、真人腕上验收或可上架。

## 6. Q4 / Q7 / Q8 / Q9

原裁定保留，仅增加方案引用，不改为新功能已授权：

- Q4 开源与许可：仍待决。
- Q7 既有 Agent × 双移动端：仍为先有满意原 Agent、iOS 与 Android 同期、不自建 loop；
  本整合不授权 T1–T3 代码。
- Q8 手表优先：既有 v1 通知镜像 + v1.5 轻输入、零手表端代码的裁定不变。Watch Lite
  是 docs/21 §13 / docs/22 另立实验入口，默认仅 W0 只读原型，尚未授权实施。
- Q9 E1 前置三问：仍待决，继续阻塞 docs/15 E1。W0 不要求先决 Q9，也不授权 E1。
