# P0＋P1 候选复核与修复记录

2026-09-22。结论：合同单源打包、仓外浏览器和 C host 的方向成立，未发现需要推翻架构或重写这一轮的理由。发现并修复两处浏览器参考实现缺陷及一处证据准确性问题，修复后专项与限并发全套检查通过。**默认 `pnpm gate` 本轮失败于既有浏览器清理 hook 超时，尚未关闭，不能宣称当前候选 required gate 全绿。** 可以准备下一阶段，不能据此合并或发布。

## 1. 审查坐标与覆盖

- 候选：`/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1`，`codex/architecture-p0-p1`。
- HEAD：`251f7134dd29623b29090979e996958b108d069f`。候选包含未提交文件，HEAD 本身不能代表交付物。
- 审查前原记录的 32 个文件逐项 SHA256 与原 patch 匹配；原 tgz hash 与实施记录匹配。不是只审读总结或只看 tracked diff。
- 通读本轮自有源码、脚本、配置变更、行为向量、说明与实施记录；核对 canonical validators/schema、SyncCache、原 C parser/host test、根测试和并行可靠性边界。第三方 cJSON 核验包内来源记录、LICENSE、hash 与编译执行；没有声称逐行安全审计第三方库或重新审计整个仓库。
- 本轮修改仅在候选：样例、验证脚本、测试向量和文档。主仓 1386 个已记录文件、候选生产相关 685 个已记录文件 hash 未变，见 [保护核对](../../artifacts/architecture-review/protection-result.json)。这是已记录文件集合的核对，不冒充所有 ignored/运行文件的全盘审计。
- 未 commit/push/merge/publish，未调用真实 Agent，未修改 AgentInput、原生工程或真实运行数据。P2–P8 未实施。

## 2. 发现、修复和实际回报

### R1：迟到 HTTP 响应跨场景污染当前缓存（已修复）

位置：`examples/architecture/browser/app.ts`。原实现 await 后使用可变的当前 cache/epoch；等待响应时切换场景，旧成功响应会进入新缓存，旧失败响应会清空新缓存。切走再切回同名场景时，只比较 scenario ID 也不能解决。

修复：派发前捕获 cache 实例、epoch、scenario 和 step，在 fetch 完成、JSON 解码完成、catch 三个边界检查 cache 实例仍为当前实例；失效请求不再更新缓存、步数或 UI。这样独立开发者复制示例时不会继承明显的异步状态串线缺陷。

证据：[修复前 UI 反例](../../artifacts/architecture-review/race-before.log)实际失败，旧响应使重置后页面显示旧投影数据。新增真实 Chromium 延迟响应测试，分别覆盖旧成功、旧失败与同 ID 切回的 ABA 情况。测试替身只控制 HTTP 时序，不是网关授权证明。

### R2：完整快照提交后，重复分页误清空有效副本（已修复）

位置：`examples/architecture/browser/cache.ts`。原样例将迟到的终页当成新快照第一页，offset 校验失败后 invalidate，53 项已提交内容被清空；与现有 SyncCache 忽略旧分页的行为不一致。

修复：已有 committed cursor 时忽略快照响应；需要重新同步时必须显式 invalidate。保留未提交阶段对重复/缺页的拒绝及代际校验。

证据：[修复前反例](../../artifacts/architecture-review/before.log)实际出现 `0 !== 53`；新增 `SYNC-19-late-page-after-commit` 三步向量，并在原 SyncCache oracle 中核对同一行为。最终仓外包通过，避免样例和生产参考行为分叉。

### R3：清理证据过早宣称成功（已修复）

位置：`scripts/test-architecture-package.ts`。原结果先记录 `temporaryDirectoryRemoved: true`，之后才删临时目录；若清理失败，保存的证据会误报。

修复：先停止子进程并删除目录，核实目录不存在后写结果；清理异常时也落失败结果。最终运行实际记录 removed=true；未额外注入操作系统拒绝删除故障，不宣称所有清理异常已动态验证。

### R4：候选文档有两个不存在的相对链接（已修复）

候选复制的总方案引用未复制的主仓 plan。改为明确的主仓历史文件说明，未修改架构结论或主仓原文；原实施记录添加本次后续状态入口，旧证据原样保留，避免继续使用已过时的包与指纹。

### R5：默认门禁浏览器清理超时（未关闭）

本轮 `pnpm gate` 在 `tests/browser-ui.test.ts:147` 的 afterAll/browser.close 清理超过 10 秒。68 文件中的 67 通过，1286 个测试断言通过，但 suite 失败，整体退出 1；后续 Chromium/e2e/build 未由该命令执行。

随后保留全部测试和原超时，以 `vitest run --maxWorkers=2` 完成根测试，并执行其余全部 gate 步骤，整体退出 0。现象与默认并发相关，但尚无足够证据把根因断言为资源竞争。没有改大 timeout、删除 browser-ui 或更改生产逻辑。下一阶段先收敛此项：定位清理/测试进程问题，或者形成有依据、明确记录的门禁并发配置；不能把限并发结果冒称默认命令已通过。此项阻止 required gate 全绿声明，不证明合同包本身失败。

## 3. 最终验证

最终统一运行：[bounded-final.json](../../artifacts/architecture-review/bounded-final.json)、[完整日志](../../artifacts/architecture-review/bounded-final.log)、[实际命令脚本](../../artifacts/architecture-review/verify-bounded.sh)。由 `python3 scripts/r6-isolated.py sh artifacts/architecture-review/verify-bounded.sh` 启动；普通 HOME，隔离脚本清理项目运行环境变量。没有改 Vitest timeout 或测试集合。

| 检查 | 本次实际结果 |
|---|---|
| lint / typecheck | 均退出 0，包含 MJS checkJs |
| Node：`pnpm exec vitest run --maxWorkers=2` | 68 文件、1286 项通过，无 skip |
| `pnpm test:browser` | Chromium 2 文件、47 项通过 |
| `pnpm e2e` / `pnpm build` | 均退出 0；e2e 为合成服务，非真实 Agent |
| `pnpm test:architecture-package` | 14 个子步骤均退出 0，确定性重建、pack、仓外安装、Node 资源/语义反例、浏览器与 C 均通过 |
| 仓外浏览器 | 20 个行为向量＋2 个 HTTP 竞态场景，共 22 场景、49 记录步骤；无外部请求 |
| C host | 15 场景；ASan/UBSan；4540 bytes 当前页 state、capacity 16；不代表固件整机内存 |
| 保护核对 / diff | 记录范围 hash 未变；git diff --check 通过 |

Chromium 47 项中含 Node 集合也运行的 browser-ui 26 项，不能相加充当独立用例数。原实施报告 1284 passed＋2 skipped 与本次 1286 passed 的差别涉及本机固件依赖条件，不是新增两个测试。本次增加的反例也有并入已有 test 的断言，不按根测试总数计算覆盖价值。

最终消费制品：[anyvia-contracts-0.1.0-local.1.tgz](../../artifacts/architecture-package-We5ghY/anyvia-contracts-0.1.0-local.1.tgz)。SHA256：`59f846491a17e0d1fe45458071688d32f9216f0c33ca7a5436de674e1a922fcb`。同版本本地候选已重建，按路径和 hash 区分，不应继续使用旧 TZm4NU 路径的包。

[包结果](../../artifacts/architecture-package-We5ghY/result.json)、[浏览器结果](../../artifacts/architecture-package-We5ghY/browser-results.json)、[浏览器截图](../../artifacts/architecture-package-We5ghY/browser-snapshot.png)、[C 输出](../../artifacts/architecture-package-We5ghY/c-consumer.log)。截图已查看。新版整体候选见 [完整 patch](../../artifacts/architecture-review/candidate-reviewed.patch) 与 [指纹清单](../../artifacts/architecture-review/candidate-reviewed.json)。

失败历史保留：初次新增竞态测试漏用 globalThis 导致 lint 失败，修复后通过；早期类型标注失败后修正；默认 gate 清理超时未改写；focused 反例用过本地依赖链接，**不**用它证明仓外独立消费。最终包验收使用 tgz 和仓外 npm ci。

## 4. 架构裁决与剩余范围

保留这轮合同单源生成、runtime 分入口、fixture 负例及 C 有界分页的做法。不要现在把样例升级成统一大 SDK，也不必为两个 bug 改 wire schema、SDK 版本策略或网关职责。C host 是现有分页 parser 的参考消费，不具备完整 JSON Schema 验证器语义；浏览器 projection 使用预裁剪合成数据，不证明真实权限服务。公共包仍是本地 private 候选，许可证选择、公开发布、完整原生 Kit 和真实第二 Agent 接入均未完成。

建议**新会话，继续使用同一 worktree**。原会话留存 P0/P1 历史即可，避免两个实施会话同时写同一候选。新会话先完成门禁问题收敛与并行 TTL 候选衔接，再实施 P2 中立端口和 Codex 归一化；不能只搬 AgentControl 类型就称完成。详见 [下一轮完整实施 prompt](2026-09-22-architecture-p0-p1-review-IMPL-PROMPT.md)。本次对原提交材料做了复核；本次自行修复后的证据属于自检，没有另派独立 reviewer，也不声称独立 GREEN。
