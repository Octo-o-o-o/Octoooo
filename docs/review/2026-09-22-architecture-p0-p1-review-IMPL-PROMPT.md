# Anyvia 下一轮实施交接：收敛前置问题＋P2

请执行本交接限定工作，交付未提交候选。不是重写总体方案，不实施 P3–P8。建议新会话承接，但必须复用下面的实际工作树。阶段数 2；中途独立 review 检查点数 0；先验回归是实施内部依赖，不触发外派。

## 坐标与必读材料

工作目录：`/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1`。
分支：`codex/architecture-p0-p1`；本次核验 HEAD：`251f7134dd29623b29090979e996958b108d069f`。
这里包含 P0/P1 和后续审查修复的未提交代码。**禁止只从 HEAD 新建工作树导致遗漏候选；禁止 reset、clean 或覆盖已有文件。** 开始先读 AGENTS.md、git status/diff 和以下文件；若用户有并行会话正写此目录，应先明确唯一写入者，不按旧快照覆盖新改动。

1. 当前目录 `docs/README.md`、`docs/review/2026-09-22-architecture-p0-p1-review.md`：审查结论、三处代码修复、尚未关闭的默认 gate 超时和本轮最终证据。
2. `docs/review/2026-09-22-architecture-consolidated-final.md`：完整既定方向，重点 §6/§7/§10 P2。
3. `docs/review/2026-09-22-architecture-p0-p1-execution.md`、`docs/architecture-development.md`、`protocol/README.md`：P0/P1 边界，不重复实施；新版包以 review 为准。
4. `src/agent-input.ts`、`src/adapters/codex-control.ts` 及其直接调用方、`tests/agent-input.test.ts`、`tests/codex-control.test.ts`：当前真实行为。
5. 主仓 `/Users/wangyixiao/WorkSpace/Octoooo/docs/plan/2026-09-22-anyvia-research-convergence.md` 及主仓下 `src/agent-input.ts`、`tests/agent-input.test.ts`、`tests/codex-control.test.ts` 的当前 diff：并行 TTL 修复。主仓只读，文档里的其他授权不自动生效。
6. `package.json`、`vitest.config.ts`、`tests/browser-ui.test.ts`、`src/test-support/browser-diagnostics.ts`、`scripts/r6-isolated.py`：required gate 和环境清理的实际实现。

路径相对上述候选，只有第 5 项使用主仓。先确认路径存在和当前 SHA，不 reset 回旧 SHA。候选与主仓只读核验后如有新改动，明确记录差异并合并必要行为，不能机械复制整文件。

## S1：收敛前置条件

1. 保留 review 修复：旧 HTTP 响应隔离、已提交快照忽略迟到页、准确的清理终态；先用新版候选清单核对，更新 README 中已过时的完成状态，不覆盖历史证据。
2. 收敛默认 `pnpm gate` 的 browser-ui afterAll 超时。原失败在 browser.close，1286 断言通过但 suite 失败；限并发全套检查通过，不等于默认 gate 已通过。先定位测试清理、存活资源与并发差异，做最小有依据的修复。不得删除测试、吞异常、凭空增大超时。若证据支持固定有限 worker 数，可以明确修改项目 gate 的执行参数/说明并记录其性能取舍，保留全部用例与断言；不能暗改命令后冒称旧命令通过。无新原因不反复重试。仍未收敛就如实保留 gate 未关闭，不声称交付全绿。
3. 从主仓当前 diff 提取上述 3 个文件中与末端 TTL/授权复核及 Codex 回归直接相关的修改到候选，保持语义并归属为前序修复，不捎带 Linux、README、Harmony、配置或其他差异。目标包括创建前后、历史读取后、最终 workspace 检查后的有效期复核，过期不 append、不多做 resume；已经创建的 thread 保留绑定。先跑原相关测试和四类 await 期间过期反例，再改架构。若新变动不可明确归属或前序行为本身冲突，保留已完成独立工作，报告具体阻塞。

## S2：完整实施 P2

以当前模块化单体为基础，新增小而明确的中立能力端口、注册/装配和 Codex adapter，保持公开行为。

- 核心 AgentInput 不再导入 Codex 私有类型或解析 `status.type`、`activeFlags`、`agentMessage`；这些转换属于 Codex adapter。核心接收归一化 SessionRef/TurnRef、可用性、busy/interaction 状态、派发回执和执行结果。
- 本地工作区校验属于本地 adapter/target 的职责，中立端口不强制所有 connector 提供文件系统 cwd。现有 Codex 控制仍严格执行实际本地路径、专用 loopback、权限和目标绑定校验，不能为测试 connector 绕开生产约束。
- 能力声明必须对应实际 handler。队列、插队、取消未派发项属于网关，不伪装成 Agent 原生能力。无能力的调用明确拒绝，不隐式回落到 Codex。
- create、inspect/resume、append/steer、reconcile 返回明确的不同事实；ACK 不代表运行完成，取消等待不代表取消副作用。保留旧公开 state/错误/持久记录，内部归一化不强制数据库/wire 迁移。
- 保留每会话唯一 dispatcher、幂等 ID、同 ID 异正文拒绝、provisional 绑定、权限/TTL 末端校验、unknown 阻塞与恢复。任何 effect 不确定都不能自动重发，旧新实现不能双写派发。
- 归一化稳定后，以真实职责提取命令校验、repository、队列/派发；不按行数机械拆分、不引入微服务/动态插件加载/跨进程队列。
- 新增无 cwd、原始字段形状不同的测试 connector，证明查看、续问、回执查询/恢复和不支持能力走中立用例。它可以在测试中注册且不对外开放；不得为通过样例改变当前公开 ControlProject schema。明确标为测试替身，不声称真实第二 Agent 已接通。
- 保持旧导入出口必要兼容。原 adapter 回滚仍使用同一持久命令和 native binding；禁止清库回滚。

允许改候选 `src/agent-input.ts`、Codex control adapter、新中立模块及必要直接调用/装配处、相应测试/fixtures/文档；为解决已定位 gate 问题可最小改测试清理或明确的并发配置。协议、原生与其他业务不在范围。

## 八条红线

1. 主仓只读；保留全部未提交候选与证据，不 reset/stash/clean，不删除历史、制品、数据、备份或实验。
2. 不 commit/push/merge/publish，不部署、刷机、安装全局配置、不启动真实 Agent/生产网关、不访问真实账号；允许候选内项目依赖和临时合成测试进程。
3. 不改变 `/v1`/`/v2`、握手、wire schema 版本/闭集、公开 command state、授权含义或既有配置默认值。
4. 不扩大设备正文可见性，不改变安装绑定、grant、NVS/Keychain、bundle/application ID；不增加跨设备正文共享。
5. 不把 ACK 当完成、unknown 当失败重试，不新增 interrupt 或原生审批，不放松 Codex loopback/workspace 检查。
6. 不修改原生 App、固件产品、真实文件/数据/用户配置，不迁移目录或混入 P3 网关/Web 拆分、P4 提醒事务修复。
7. 不削弱 required checks、不将 skip/未运行/旧证据写成通过；并发调整必须明示，失败原始日志保留。
8. 本会话直接实施与自检，不派 subagent/reviewer，不创建任务/自动化；完成授权范围后停止。本地通过不是独立验收、真机或发布完成。

## 验收与完整命令

全部在上述候选执行；检查环境脚本后使用它清理项目运行变量，不借真实账号验证。focused 先验：

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1
python3 scripts/r6-isolated.py pnpm exec vitest run tests/agent-input.test.ts tests/codex-control.test.ts --maxWorkers=2
```

新增中立端口测试必须纳入默认测试发现与 lint/typecheck。负例至少覆盖：未知/缺 handler 能力拒绝；无 cwd 非 Codex 流程；不同原始状态映射；同 request ID 异正文；provisional 连续提交不重复创建；撤权/重配对/TTL 跨 await；steer 活跃 turn 不符；副作用后断连进入 unknown；重启不自动重发；回执核对后队列恢复；唯一写派发。

最终候选完整门禁：

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1
python3 scripts/r6-isolated.py pnpm gate
python3 scripts/r6-isolated.py pnpm test:architecture-package
git diff --check
```

每个命令单独记录实际退出码，不让后续成功遮蔽失败。最终 gate 必须包含 lint/typecheck/全部 Node tests/Chromium/e2e/build；如 S1 调整并发策略，明示生效参数且保持测试全集。全套一次在最终代码上完成，只有后续相关修改或新失败才补跑。长命令用带超时/进程组清理的 runner，不能模型层频繁轮询；无远端 PR/CI，远端 required checks 未验证、不伪称已通过。

交付：实际 diff（含新文件）、基线与候选指纹、阶段完成/部分/未做、行为变化、所有失败与最终日志、剩余限制。记录前序 TTL 引入来源及冲突解决，区分本轮新增代码。未授权 commit，停在可审阅候选；不要将未来 P3–P8 当成已完成。
