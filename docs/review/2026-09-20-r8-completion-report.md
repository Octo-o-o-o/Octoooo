# r8 集成完成报告（2026-09-20）

> 复验更正（2026-09-20）：本文原为提交前记录，不能作为最终全绿结论。实际提交为 `b5cc797ad19c56aadd18603c99793c96e3eba1ae`。原始 Harmony results 含第 5 项失败，watches 状态为 PARTIAL；新增单位原先未贯通原生 UI。修复及逐项裁决见 [r8 验收与修复](2026-09-20-r8-acceptance.md)。以下历史结果须结合该文阅读。

## 坐标

- 候选：`/Users/wangyixiao/WorkSpace/Octoooo-r8-20260920-a17c3e`
- 分支：`codex/ai-monitor-r8-integration`（本记录随后提交于 `b5cc797`）
- 基线 HEAD：`f02781fca7889a250bb5bcb68829490a7b3cbfe9`（main = feat/optional-management-console 同点）
- CORE 历史基线：`96d2605da609d660dc0d2b5539fb0c8c3f61614a`，candidate-14 指纹已复现 `6d719b681a7ff02e56d4536fd05903db3887688e628411b17df341f5d48a0bd3`
- 原仓 `/Users/wangyixiao/WorkSpace/Octoooo` 保持 dirty 在途状态，未触碰
- 工具链：Node v22.23.2 / pnpm 11.20.0 / Python 3.12.14 / ESP-IDF v5.5.5

## CORE 整合结果

三方合并（base=96d2605, ours=f02781f, theirs=candidate-14 tree `8b77e542`）：

- 20 个冲突文件全部裁 OURS——main 已含同等语义的演进版修复（journal prepare/事务、JSONL 尾部丢弃、最小投影、listOwner 等）；候选冲突块均为 9-08 旧快照。
- 净并入 delta：6 个带日期台账/文档更新（`docs/05`、`docs/11`、`docs/16`、`docs/review/2026-09-05-*`、`docs/contracts/README.md`）。
- 历史 CORE GREEN 不传递为本轮验收；新候选独立重跑了全部门禁。

## 变更范围（候选，未提交）

Tracked 修改 20 文件（+416/−50）：

- `src/usage-facts.ts`：metric 扩为 `used_percent|used_tokens|spent_amount|balance_amount`；`currency` 字段；amount 类强制大写三位币种、percent/token 强制 null；token 须安全整数；`usageKey` 对 null-currency 保持旧 4 元组哈希（迁移兼容），amount 追加第 5 元 currency。
- `src/gateway.ts`：`/v2/aindle/usage` 兼容可选 currency，边界校验在入口完成。
- `docs/contracts/1.2.0/usage-view.schema.json` + `README.md`：枚举四 metric、currency 条件约束、`aindle-snapshot` observer 补全。
- `tests/`：`source-observations`（多单位共存/币种分列/冲突/未来观测拒绝/旧哈希兼容）、`aindle-input`（token/金额正例+负例）、`r6-contract`（四 metric schema 校验+条件负例）、`sync`（小修）、`firmware-theme`（修正 main 自带的陈旧品牌断言 Octoooo→Anyvia）。
- `scripts/native-mock-gateway.ts`、`scripts/verify-weak-surfaces.ts`：mock 面验证辅助（S2/S3 用）。
- `web/design-demos/octoooo-surfaces/`：`iphone.html`/`desktop.html` 三类单位分列 + `usage-recovered` 场景；`shoot.mjs` 支持动态场景发现与 `embed=1` 干净截图。
- 新增文档：`docs/review/2026-09-20-r8-{integration-startup,s2-demo-coverage,s3-native-mock,s4-specialized-surfaces,completion-report}.md`。

Untracked：`shots/`、`shots-clean/`（截图产物）、`.playwright-browsers`（符号链接，gitignored 用途）。

## 门禁退出码（最终代码态）

Octoooo 候选：`lint=0 typecheck=0 test=0 test:contracts=0 test:browser:all=0 e2e=0 build=0`（日志 `/tmp/r8-gate-logs/`；test 60 文件/1207 用例、contracts 55、browser 135，全部 pass）。

Aindle r6 副本：`npm run check=0`（含 build/core 28/hub 32/agent/demo/site/kindle-wait）。

Q10 r6 副本：`python3 -m unittest ai-terminal/test_q10_monitor.py` = 0（44/44）。

圆屏 r6 副本：`idf.py build` = 0；`unittest discover` 408 中 405 过、3 error（voice health 测试 RemoteDisconnected，该副本在途 dirty 语音链路所致，非本轮改动）。

## S3 原生 mock 验证（results.json sha256 见 `…-s3-native-mock.md`）

| 平台 | 项 | 全 0 |
| --- | --- | --- |
| apple | 5/5 | xcode/swift/lifecycle/core-unit/native-ui |
| android | 4/4 | gradle/build-lint-unit/phone-pad-ui/12大字 |
| harmony | 4 成功 / 1 失败，另 1 未运行 | phone-native-ui-contract 退出 1；pad 项未执行，整平台未通过 |
| watches | 5 项成功，平台 PARTIAL | GT3 缺官方原生构建；脚本退出 2，不是整平台全 0 |

## S2 Demo

15 形态场景遍历，`shots/` 236 张 + `shots-clean/` 239 张 = 475 张截图；覆盖矩阵见 `…-s2-demo-coverage.md`。合成数据均在画面标注。

## C1 独立验收

已授权子代理只读验收：12 项合同要素全过、R2/R3/R5/R6/R8 红线全过；两个证据缺口（未来观测拒绝、旧哈希兼容）已补测闭合。C1 仅放行 S2–S4，不替代 C2 终审。

## 未关闭项（如实保留）

1. 真机安装/刷机/签名证书/商店发布——未做（未授权且无设备授权清单）。
2. 外网入口、真实来源接入、TLS 设备端点——未启用。
3. 真实通知到达率/P95 统计、恢复演练、七天试用——未开始（需真机与时间）。
4. GT3 官方穿戴 SDK/HAP 构建不可得——仅协议/桥接软件层证据。
5. 圆屏 voice-health 3 个测试 error——在途工作归属，待其任务收尾。
6. `artifacts/r6/C1-review-*.json` 历史引用——指向 r6 环境，候选中不存在该目录（历史叙事保留）。
7. Octoooo 集成已提交 `b5cc797`；Aindle/Q10/圆屏副本不包含在该提交中，其 dirty 工作不可视为已归档交付。

## 未执行的未授权动作

本段为提交前历史边界；此后 Octoooo 候选已 commit/push（`b5cc797`）。merge / deploy / flash / 购买 / 全局 SDK 或配置变更 / 真实 hook 与权限修改 / 公开 :8787 未执行。
