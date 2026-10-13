# S1 前置收敛与 S2 / P2 实施记录

> 后续 review 已发现并修复会话引用、重复绑定及摘要结果问题；最新候选、门禁和证据见 [P2 复核](2026-09-22-architecture-p2-review.md)。以下保留实施时历史结果。

2026-09-22，当前 worktree `/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1`，分支 `codex/architecture-p0-p1`，HEAD `251f7134dd29623b29090979e996958b108d069f`。S1、S2 已完成本地候选及规定验证。交付为未提交候选；本会话直接实施与自检，无外派。P3–P8 未开展，未调用真实 Agent、账号、生产网关或设备，未 commit/push/发布/部署。

## S1：前置收敛

开始按 [前轮候选清单](../../artifacts/architecture-review/candidate-reviewed.json) 核对 34 个文件，全部 SHA256 一致。保留旧响应隔离、已提交快照迟到页处理和准确清理终态的修复，未覆盖前轮日志/制品。当前文档入口已更新，历史结论保留。

从主仓当前 diff 仅提取 `src/agent-input.ts`、`tests/agent-input.test.ts`、`tests/codex-control.test.ts`，以 `git apply --check` 后应用差分，没有复制整文件或混入 README/Linux/Harmony。来源 [原始 TTL patch](../../artifacts/architecture-p2/predecessor-ttl.patch)、[基线](../../artifacts/architecture-p2/baseline.json)。无应用冲突。创建前后、历史查询后、最终 target 核对后的 TTL/授权复核保留；已经创建的 thread 保留 native binding。先验 [26 项测试](../../artifacts/architecture-p2/ttl-baseline.log)退出 0，之后才改变架构。这些 TTL 和反向 RPC 测试归属前序修复。

默认 gate 的收敛方式是明确修改 `package.json` 的 `test` 为 `vitest run --maxWorkers=2`。清理代码逐项关闭 context、gateway、临时目录，afterAll 再关闭 browser，异常仍上报；未发现可据此删除的泄漏资源。前轮 [原默认并发失败](../../artifacts/architecture-review/gate-corrected.log)在 browser.close 超过 10 秒，1286 项断言通过但 suite 退出 1（Node 阶段 57.88 秒）；同轮 [限并发全集](../../artifacts/architecture-review/bounded-final.log)退出 0（Node 阶段 89.66 秒）。据此采用有限 worker 的稳定资源策略，而非声称已证明 Chromium 内部根因。没有调大超时、删除测试、改测试发现或吞异常。墙钟时间可能增加；以上历史时长不是受控性能基准。最终验证的是新生效的默认 gate，不冒称旧并发命令通过。

## S2：中立端口与职责

- `port.ts`：明确 TargetRef/SessionRef/TurnRef、会话可用性/busy/interaction/appendable、运行结果和 accepted 回执；能力只含真实原生操作。注册表核验声明/handler 一致性，未知或不支持能力明确拒绝，不回落 Codex。回执必须匹配 session/host/instance/target，ACK 仅转 delivered。
- `codex-connector.ts`：将原始 status.type、activeFlags、agentMessage/itemsView 转换为归一化事实。原有 owner 核对诊断通过 opaque 输出保持，核心不解释原生字段。关闭连接不能重开旧实例。`codex-target.ts` 持有 realpath、inode/branch 指纹、专用 loopback 和 owner exclusive 声明的原校验。
- `commands.ts`：冻结字段校验、正文限制、幂等摘要与设备视图；`repository.ts`：全部 SQLite 读写、事务、provisional/native binding、启动 dispatching→unknown；`dispatcher.ts`：FIFO 派发、TTL/授权末端检查、结果收敛；`service.ts`：授权与用例、会话互斥、人工核对、队列动作。没有数据库或 wire 迁移。
- `src/agent-input.ts` 保留旧出口和构造器，显式装配 Codex。原 `AgentControl`/Native 类型与 `NativeRejected` 导入仍兼容；旧 native transport 没有第二写路径。互斥在进入异步派发之前建立，重入 tick 不能启动第二 writer。同步 target 检查后的 steer 授权也再次核验。
- Ticket 测试 connector 使用 key/phase/jobs/done/answer，不含 cwd；测试 composition 仅把空 cwd 写入旧存储投影以避免迁移，端口不需要文件系统字段，不改变公开 ControlProject schema。查看/续问/恢复/回执核对及拒绝能力共用同一 service。它是测试替身，不是第二真实 Agent 或远端生产控制。

数据库和 native binding 是回滚边界。停掉唯一 worker 后可切回旧 adapter/旧候选，保留相同 pending/unknown 数据，禁止清库或自动重放；当前单进程互斥不是多网关分布式锁，exclusive 声明也不是原生实例世代认证。

## 验证与证据

最终代码上的完整命令均退出 0，日志在 `artifacts/architecture-p2/`，各 runner 独立记录退出码、时长和日志 hash。完整门禁后仅补本文证据与指纹，未再改生产代码或测试。

| 检查 | 最终实际结果 |
|---|---|
| `python3 scripts/r6-isolated.py pnpm gate` | 退出 0，191.625 秒；[runner](../../artifacts/architecture-p2/gate-final.json)、[完整日志](../../artifacts/architecture-p2/gate-final.log) |
| lint / typecheck | gate 中均通过，包括新模块、新测试、MJS 和合同样例 |
| Node 默认测试全集 | 70 文件、1308 项通过，0 failed、0 skipped；`--maxWorkers=2`，105.50 秒 |
| Chromium | 2 文件、47 项通过，0 skipped；其中 browser-ui 的 26 项也在 Node 集合，不重复累计 |
| 合成 e2e / build | gate 中均退出 0；source→gateway→two WS→test-inbox，非真实 Agent |
| `python3 scripts/r6-isolated.py pnpm test:architecture-package` | 退出 0，14 子步骤均通过；[runner](../../artifacts/architecture-p2/package-final.json)、[完整日志](../../artifacts/architecture-p2/package-final.log) |
| 仓外浏览器 / C host | [结果目录](../../artifacts/architecture-package-pJvzXd/result.json)，临时目录已实际移除；浏览器截图已查看，C 编译/运行含 sanitizer；不等于真机 |
| `git diff --check` | 退出 0；[收尾结果](../../artifacts/architecture-p2/closeout.json) |

本次包 SHA256 仍为 `59f846491a17e0d1fe45458071688d32f9216f0c33ca7a5436de674e1a922fcb`，与 review 修复后的包一致；[本次 tgz](../../artifacts/architecture-package-pJvzXd/anyvia-contracts-0.1.0-local.1.tgz)。

中间自检：26 项前序先验通过；第一次归一化 36 项通过；职责提取后 focused lint/typecheck 与 42 项通过。末次新增关闭连接回归已纳入上述最终全集，不以中间计数冒充最终数。

失败记录：局部 ESLint 一次退出 1，原因是组合层使用了规则禁止的 inline `import()` 类型注解；改为 `import type` 后 focused lint 退出 0。一次 shell 工具因 workdir 漏写前导 `/` 未启动进程，无代码执行；修正路径后执行。前轮默认 gate 失败和所有原日志继续保留。

未执行：独立验收、真实第二 Agent、原生编译/真机、Firefox/WebKit、远端 PR/CI required checks、发布、部署与持续运行。当前证据仅为本地候选自检。

## 完整候选与保护核对

[完整 patch](../../artifacts/architecture-p2/candidate.patch)包含 tracked diff 和排序后的全部非忽略新文件；[候选清单](../../artifacts/architecture-p2/candidate.json)记录实际 HEAD、每个文件 SHA256、patch hash 和 `git-diff-v1` 定义。起始指纹为 `0865d3a43f9cee8041910843d071e4eed96a81366fbf217448557bb2982002d2`，当前指纹以清单为准，不能仅用 HEAD 代表此未提交候选。

[保护核对](../../artifacts/architecture-p2/preservation.json)：主仓指定三个文件 hash 与开始一致；前轮 34 文件中的 31 个逐字节不变，只对 docs/README、architecture-development 和 package.json 做上述授权更新。原生、固件、Web、wire 合同没有 tracked 变化。此结论限定已核对范围，不宣称全盘 ignored 数据审计。本轮新代码和前序 TTL diff 分别可查。

S1 的旧并发失败历史未删除；新默认 gate 已关闭本次清理门禁阻塞。S2 的本地 P2 验证完成，剩余边界是上文未运行项，不把本地自检升级为独立 GREEN 或产品/部署完成。授权范围到此停止。
