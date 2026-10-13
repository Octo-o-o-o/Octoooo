# 2026-09-20 r8 集成候选启动记录

> 本文件是本集成候选的启动基线记录，属实现侧记录，不是独立验收结论。

## 隔离坐标

- 候选目录：`/Users/wangyixiao/WorkSpace/Octoooo-r8-20260920-a17c3e`（Octoooo 仓 linked worktree）
- 候选分支：`codex/ai-monitor-r8-integration`，基点 `f02781fca7889a250bb5bcb68829490a7b3cbfe9`（main 头）
- 原仓 `/Users/wangyixiao/WorkSpace/Octoooo`：`feat/optional-management-console` @ `f02781f`，存在未提交的在途改动（管理面 + surfaces），本任务不覆盖
- 圆屏原仓 `round-agent-monitor`：记录坐标 `04ea2c3`；实际 HEAD 已前进到 `150ffae`（04ea2c3 为其祖先）且工作区 dirty（mini_settings/mini_theme 等新文件）——漂移登记，不覆盖；S4 使用既有隔离副本 `round-agent-monitor-r6-20260912-01a095b3`
- 既有隔离副本（S4 受控改动面）：`Aindle-r6-20260912-01a095b3`、`q10-lab-r6-20260912-01a095b3`、`round-agent-monitor-r6-20260912-01a095b3`、Tab5 原工程 `tab5_jinyong` 的既有副本链
- 运行中服务登记：本机 `:8787`（node）、`192.168.31.132:18787`（node）监听；OctoDesk-weekly-reconcile vitest 任务在跑——均属他务，不动

## CORE 候选重核（candidate-14 → 本候选）

- 证据包：`~/.octoworkflow/tasks/octoooo-core-daily-20260908/candidate-14/`（manifest.json、unstaged.diff、untracked/）
- 复现：`96d2605` + unstaged.diff + untracked → `candidate_fingerprint.py` 实测 `git-diff-v1 = 6d719b681a7ff02e56d4536fd05903db3887688e628411b17df341f5d48a0bd3`，与 manifest/final-delivery-result 一致（exit 0）
- 与 main 比对：untracked 64/69 文件 blob 已在 main；tracked 30 文件改动中绝大多数语义（journal prepare+事务、JSONL 尾部截断、`activityForPresentation→notificationForPresentation` 投影、quota:view 闸、`listOwner`）已在 main 演进版中存在；测试名覆盖 main 为超集
- 三方合并（base=96d2605, ours=f02781f, theirs=c14 树 `9d0d159`）：merge-tree `8b77e542`；20 个冲突文件全部裁 OURS（main 为同一修复的更新演进版）；自动并入 6 个带日期台账文档（docs/05、docs/11、docs/16、contracts/README、2×2026-09-05 watch-lite review 指针更新），保留为 CORE 轨迹
- 结论：候选净增量 = 6 个文档 dated 注记；CORE 代码/测试修复已由 main 承载，本候选不回退

## 工具链

- node v22.23.2，pnpm 11.20.0（packageManager 锁定），python3 3.12.14
- 面端统一入口：`surfaces/scripts/verify-surfaces.sh --platform apple|android|harmony|watches --mode mock`
- 候选不连真实来源/设备/推送；OCTO_HOME 与数据路径走测试隔离入口

## 软件门禁（本候选实测，日志 `/tmp/r8-gate-logs/`）

第一轮全量（01:03–01:09）与补跑（最终代码）：

- `pnpm lint` = 0；`pnpm typecheck` = 0；`pnpm test` = 0；`pnpm test:contracts` = 0（最终代码补跑）
- `pnpm test:browser:all` = 0；`pnpm e2e` = 0；`pnpm build` = 0（首轮，所依赖文件此后未再改）
- 途中修复：main 自带陈旧断言 `firmware-theme`（"Octoooo Tab5"→改名后应为 "Anyvia Tab5"，main 在 `1e49fca` 改品牌未同步测试）；Playwright 浏览器经 `.playwright-browsers` 符号链接复用原仓缓存
- 注意：以上为实现侧自检，不替代 C1 独立合同验收

## S1 用量合同扩展（本轮净改动）

- `metric` 扩为 `used_percent | used_tokens | spent_amount | balance_amount`；新增 `currency`（amount 类必填 `^[A-Z]{3}$`，percent/tokens 必须 null；tokens 值须安全整数）
- `usageKey`：currency 为 null 时保持旧 4 元组哈希（既有授权/存量行兼容，零迁移），非 null 追加第 5 元——不同币种不撞键
- `usage-view.schema.json`：metric/currency/条件约束同步；补 `aindle-snapshot` 入 observer 与 observers enum（既有运行时缺口）
- `POST /v2/aindle/usage`：`currency` 为可选输入（缺省 null，兼容旧发送端）
- 新测试：三类单位去重/币种分隔/无效形态负例（source-observations）、aindle 输入兼容与 400 负例（aindle-input）、usage-view schema 正反例（r6-contract）、usageKey 旧 4 元组哈希兼容钉死、source 观测 >5min 未来拒绝（后两条为 C1 证据不足项补测）
- 门禁结果同上表；用途边界：% 不跨账号相加、token/金额不折算额度（R6）

## C1 独立只读合同验收（2026-09-20，用户授权子代理通道）

- 方式：用户明确授权本会话派 fresh 只读子代理验收（非自检），逐项 file:line 取证
- 结果：S1 合同 12 项全部「通过」；红线 R2/R3/R5/R6/R8 抽查全过；门禁日志尾部与 exitcodes 一致；无合同级缺陷
- 验收时指出的证据不足项已补测关闭：source >5min 未来拒绝、usageKey 旧哈希兼容（见上）
- 已知非缺陷记录：`importLegacy`/内部调用方提供的 received_at 可信（入口路径均为服务端 now）；`artifacts/r6/C1-review-*.json` 为 r6 原仓历史引用，本 worktree 不含该目录，属历史叙事非悬空缺陷
- 效力：仅放行 S2–S4 依赖合同的施工，不代表全任务/实机 GREEN；最终独立验收仍在 C2/交付前必需

## 未授权事项（保留）

commit/push/发布/购买/刷机/全局配置改动均未授权；真实设备、证书、外网入口、七天试用为 C2/保留项。
