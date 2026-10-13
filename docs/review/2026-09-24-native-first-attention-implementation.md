# 多端 Agent 待处理：首批本地实施记录

日期：2026-09-24。用户采纳 Fable 增补并授权继续推进。canonical：[方案 §11](../plan/2026-09-23-native-first-agent-attention.md#11-fable-增补裁决与首批实施2026-09-24)。本记录是宿主自检；没有新的 Pro/独立验收，不是上线完成。

## 裁决

默认原机即时操作 + 异步观察；不改变 bypassPermissions/never，不返回原生决策。同步主设备等待属于另一个高级模式，仍关闭。历史观测消失只能定位捕获缺口，不能断言所有下游正常。当前 Claude 已有五类生命周期上报，不能按 Fable 旧快照重复安装三条。

官方依据继续使用 [Claude hooks](https://code.claude.com/docs/en/hooks)、[Codex hooks](https://learn.chatgpt.com/docs/hooks)；固定版本源码与原生协议证据沿用 canonical 和 Fable 增补所列记录。滚动文档及生成 schema 不代替真实运行对象验收。

## 本次修改范围

- `src/adapters/codex-read-transport.ts`：只读连接不回答 server requests；测试保留同 ID 双向消息的匹配检查。受控 CodexControl 未拓权。
- `src/adapters/agent-hooks.ts`、`claude-observer.ts`、`src/source-observations.ts` 与两个 1.2.0 观测 schema：最小提问观测元数据；不传题目、答案、命令或上下文。
- `src/agent-attention.ts`：观察请求与通知 outbox、乱序 tombstone、提交后恢复、同一 Activity 幂等物化；超期 outcome_unknown。不提供答复 API。
- `src/gateway.ts`、`src/activity-service.ts`：组合既有事务 acceptHook 与 PresentationService，不覆盖语音观察；事务内不写 JSONL/不发网络，提交后 worker 用现有路由投递。worker 5 秒周期、单次最多 64 条；投递可重复，不代表用户已看到；失败记录 `source.attention_retry`。初始观察入库失败仍走现有 HTTP 错误通道。
- `src/adapters/ntfy.ts`：可选 AbortSignal；新 attention 路径设 5 秒期限，防止网络悬挂阻塞 worker/关闭。旧调用保持合同。
- `scripts/observe-hook-v2.sh`、`observe-hook-worker.py`：新增候选入口，未替换当前入口。输入 64 KiB、监督总时限 5 秒、独立进程组、无 stdout/stderr、无裁决。
- Web、Apple、Android：前台高优先级提醒；Apple 前台系统 banner，Android FCM 前台消息处理。提示去未读事项/原工具，未增加批准/拒绝/代答按钮。已有推送和系统权限开关保持不变。重复提示做有限内存去重，跨 WS/push 统一去重尚未完成。
- 测试：新增 `agent-attention.test.ts`、`observe-hook-launcher.test.ts`，更新协议生命周期和浏览器交互测试。

## 验证

证据目录：[artifacts/agent-attention/2026-09-24](../../artifacts/agent-attention/2026-09-24)。测试跑在保留其他在途修改的当前工作区；通过不表示这些修改已整合发布。

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `pnpm lint` | 最终退出 0；首轮新增未使用参数已修正 | `final-lint.log` |
| `pnpm typecheck` | 退出 0 | `final-typecheck.log` |
| `pnpm test` | 80 文件 / 1458 项通过 | `final-tests.log` |
| `pnpm test:browser` | Chromium 2 文件 / 62 项通过，含新提醒可见用例 | `browser-and-lint.log` |
| `pnpm e2e` | 退出 0，来源→网关→两个 WebSocket 端与离线恢复通过 | `final-e2e.log` |
| `pnpm exec tsc -p tsconfig.build.json --outDir /tmp/anyvia-attention-20260924/dist` | 退出 0，隔离编译 | `final-isolated-ts-build.log` |
| iOS Simulator `xcodebuild ... CODE_SIGNING_ALLOWED=NO build` | BUILD SUCCEEDED | `apple-build.log` |
| Android `:core:testDebugUnitTest :app:assembleCompanionDebug :app:assembleDisplayDebug` | BUILD SUCCESSFUL | `android-build.log` |
| `git diff --check` | 退出 0 | 本轮命令 |

默认测试与 browser 命令存在重叠，不把两个数量相加成独立覆盖。Android 包含增量缓存，不能称为全部 clean rebuild。

新增故障用例覆盖：pre/post 乱序、并行问题、跨会话 ID 隔离、数据库提交前回滚、提交后重建 worker、外部发布失败沿用同一 Activity、数据库暂时不可用不形成未处理 Promise rejection、子进程挂死时 launcher 限时返回且 supervisor 杀死子进程。协议模拟器证明 observer 不发错误/拒绝，不证明真实 Desktop 共享 runtime 接入已验。浏览器自动化观察到了前台提示；Apple/Android 只有编译与 core 测试，尚无该新 UI 真机证据。

## 尚未放行

- 实际 Claude/Codex 配置加载、hook 信任、原机弹窗 A/B 故障与延迟矩阵（canonical §8 要求）。没有这条证据不切换全局 hook。
- 没有部署常驻 Gateway、没有覆写运行中 hook 所用的生产 dist、没有改全局配置、没有安装到设备、没有 commit/push。普通发行 `pnpm build` 和发行全门禁未跑，不能宣称发布 GREEN。
- Web Push、新 Harmony/Linux/嵌入式主动弹卡、watchOS 新 UI 构建/设备验收、系统后台/锁屏推送均未完成。无法保证 OS 后台送达，需按端验证权限、制品、provider 与注册状态。
- 无匿名 Claude 精确请求结束证据；观察提醒合并不等于每道题都被捕获。现有事项保留观察时间并提醒状态可能变化，不把其他任务活动当成回答。
- 无官方 Remote 链接自动登记、Anyvia 原生答复、主设备优先设置；B/C 继续关闭。

下一步是隔离原生会话探针、一个真实强端灰度和授权/推送核验；通过后才将验证过的候选制品与 async hook 配置一起启用，避免新 schema 先于网关上线。回滚时停用新增 hook/worker 并保留 outbox；不删历史、不清全局 hooks、不更改审批策略。


## 第二次全来源检查与直接修补（2026-09-24）

完整来源矩阵、官方合同引用和未完成边界见 canonical §12。新增 compatible-hooks、OpenCode event 解析、13 来源 CLI 能力报告；扩展失败/会话结束元数据合同。修复并行问题被 running 覆盖、乱序结束重现、网络等待中旧 outbox 继续发布、匿名合并长达 30 分钟、扫描刷新等待时间、WorkBuddy 子串误判。没有安装 hook、切换运行制品、回复用户问题或更改原生权限策略。

最终复查证据：`artifacts/agent-attention/2026-09-24/coverage/`，含各检查完整日志、runner 终态和本次文件校验和（文件快照，不是干净 release HEAD）。两轮检查均完成，不将重跑次数计作独立验收。

| 最终检查 | 结果 |
| --- | --- |
| lint | 退出 0 |
| 全量测试 | 81 文件 / 1470 项通过 |
| Chromium 浏览器测试 | 2 文件 / 62 项通过，与默认测试存在重叠 |
| e2e | 退出 0 |
| 生产源码隔离 TypeScript 构建 | 退出 0 |
| 全仓 typecheck | 退出 2；tests/consumption.test.ts:140 与 tests/helpers/consumption.ts:23 把 string 传给 codex/claude 联合类型，未修改这两处其他工作范围文件 |
| 本轮原生设备/推送/原始 Agent 实测 | NOT_RUN；上一轮 Apple/Android 编译不充当本轮真实设备证据 |

新增 10 项表驱动/回归用例覆盖六类 snake_case 来源工具名与隐私过滤、OpenCode 问题/权限同 ID 隔离、并行等待投影、排队提醒失效、失败与 SessionEnd 乱序、能力表不冒充安装/作答能力。其他并行工作也在变更测试总数，因此只报告当前检查真实总数，不将总数差值全部归于本轮。

结论是部分本地候选通过，非全仓 GREEN，更非全部来源/设备已上线。Cursor/Grok/DSH/Devin 的原生 HITL、WorkBuddy 请求级事件、ZCode 官方实例仍未闭环；已实现的解析器也需真实版本触发与原机不受阻验证后启用。剩余问题不能靠猜测事件、终端按键注入或同步拦截补齐。
