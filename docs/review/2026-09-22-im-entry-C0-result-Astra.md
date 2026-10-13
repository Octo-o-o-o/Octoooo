# Anyvia IM 入口 C0 实施结果

日期：2026-09-22。**C0 核查、必要修复及本地软件自检完成；交付未提交候选。可以另行开始 C1，只读飞书入口尚未实施，C3 写能力仍不具备开放条件。** 本记录承接[唯一方案](2026-09-22-im-entry-consolidated-final-Astra.md)和[C0 实施说明](2026-09-22-im-entry-IMPL-PROMPT-Astra.md)，不启动后续阶段，也不是独立验收。

## 候选与保护

- 实际分支 `main`，HEAD `251f7134dd29623b29090979e996958b108d069f`，未 commit/push/merge。
- 开工前保存 30 个既有修改/未跟踪文件的 SHA-256 及 tracked diff；收尾比较表明，本次编辑范围外的既有文件均未变化。原有 AgentInput 到期检查、对应负例、CodexControl 反向请求测试均保留；Linux、Harmony 及其他方案没有改动。
- 本次代码修改仅 `src/gateway.ts`、`src/agent-input.ts`、`src/adapters/codex-read-transport.ts`；追加 `tests/agent-input.test.ts`，新增 `tests/agent-input-gateway.test.ts`、`tests/codex-protocol-lifecycle.test.ts`、`tests/helpers/codex-runtime.ts`。另有本记录与文档索引。
- 证据目录：[artifacts/im-entry-c0-20260922](../../artifacts/im-entry-c0-20260922/)。它是本机 ignored 验证产物，不是待提交源文件或可携带凭据的发行物。基线保护记录为 `before-sha256.json`、`before.diff`；最终验证日志与导出 schema 保留在同目录。

## 复现、反证与修复

| 核查点 | 当前证据与处理 |
|---|---|
| Gateway 漏接 AgentInput 启动 | **证伪**。真实 Gateway、临时 SQLite、真实 WS 连接至有状态 fixture：第一条 delivered、第二条 queued 后关闭设备 WS；之后不调用 Gateway 查询或 tick，只把 fixture 第一轮置为 completed，第二条由 2 秒 worker 自主送达，第一条结果落库。没有为这个疑点改启动接线。 |
| 重复 AgentInput.start | **复现并修复**。修复前虚拟时钟观察到 2 个 interval；增加 start 幂等保护、清理 timer 引用，stop 后 start 明确拒绝。测试单独覆盖这一局部缺陷，不宣称正常 Gateway 曾经重复启动 worker。 |
| 同 Gateway 对象 stop 后 restart | **复现并修复**。旧实现第二次 start 返回地址，但已关闭的 WebSocketServer 对新连接返回 503。明确 stop 为终态，必须新建 Gateway；不重造 WS 服务来发明热重启契约。并发 start/stop 共享在途操作；stop 与初始化交叠时等待自身初始化结束并关闭资源。运行中重复 start 返回原地址，重复 stop 无害。 |
| 初始化失败与资源顺序 | 已有 afterStore 回滚测试继续通过；新增既有数据库失败后 retry、worker 已启动后异常、初始化途中 stop。失败清理补 stop AgentInput，保证清理定时器在关闭持久化之前。尚未 stop 的启动失败对象可 retry；调用 stop 后须新实例。 |
| 停机时未决 RPC | WS fixture 挂起 turn/start，Gateway.stop 关闭 adapter、拒绝未决 RPC、等待 dispatcher 落为 delivery_unknown 后关闭 SQLite；重新打开数据库验证。控制层还覆盖 initialize/turn/start 未决时重复 close，关闭对象不能自动重连。 |
| queued / dispatching 恢复 | 关闭旧 Gateway 后，新建对象读取同一临时数据库：只剩 queued 待处理时自动继续；注入持久 dispatching 崩溃边界时变为 delivery_unknown/restart_during_dispatch，经过一个以上 worker 周期不重发。后者是持久状态故障注入，不冒充 OS 强杀实测。 |
| 只读 transport 的反向请求 | **复现并修复**。与客户端查询相同数字 ID 的 server request 被误消费成响应，查询得到 undefined。现在先按 method 分流：通知忽略，数字/字符串 ID 的反向请求回 -32601，不消费 pending；随后正常 response 才完成查询。不自动批准，也不调用控制方法。 |
| 控制协议与分页 | 独立编写有状态 fixture，区分 initialize/initialized、response、notification、server request；负例拒绝未初始化调用、重复初始化、项目禁止的全历史读取。覆盖三页查询、full/summary、循环 cursor、无效页、七种方法的错误阶段、关闭未决 RPC。原有控制侧反向请求测试复用通过，未修改 CodexControl 或添加全历史 fallback。 |
| 原有安全不变量 | 复用幂等/不同正文冲突、busy FIFO、promote 不打断、精确 steer、创建中撤权、await 中到期、unknown 不重放、reconcile 无证据拒绝、绑定防串线测试；新增 steer 独立 grant/revision、两设备正文隔离、同设备重绑再授权仍不可见旧正文负例。保留 device_id + identity 过滤。 |

主要测试入口：[Gateway 行为](../../tests/agent-input-gateway.test.ts)、[协议与停机](../../tests/codex-protocol-lifecycle.test.ts)、[有状态 fixture](../../tests/helpers/codex-runtime.ts)、[AgentInput](../../tests/agent-input.test.ts)。fixture 只模拟生产适配器实际消费的协议子集；其附加闭集/只读策略是本项目测试约束，不宣称目标 CLI 禁止所有其他合法字段，也不代表真实模型执行。

## 实际 CLI 与策略边界

实际 CLI `/Users/wangyixiao/.local/bin/codex`，版本 `codex-cli 0.153.3`。在临时 CODEX_HOME 分别导出 stable/experimental JSON schema，两个命令退出码均为 0，产物分别是 `schema-stable/`、`schema-experimental/`。

本轮新做的是 **真实 CLI、隔离 WebSocket 握手**：仅发送 initialize、initialized、thread/turns/list，目标均为随机不存在 UUID；省略与声明 experimentalApi 的两组 initialize 都成功，随后都是 `-32600 / thread not loaded`。因此没有依据强行开启全部实验能力。自有 CLI 子进程已正常回收（exit 0）；未读取私人线程、未创建真实 thread、未发真实 turn、未调用模型。

另用生产 CodexControl 对受控 fixture 发出七类请求，逐个以导出的 stable 参数 schema 做 Ajv 校验：initialize、thread/start、thread/read、thread/resume、thread/turns/list、turn/start、turn/steer 全部通过。校验器关闭非标准 format 校验，本次参数不依赖这些 format；JSON 类型、必需字段与枚举仍校验。这只证明请求参数兼容，不把精简 fixture 响应当成完整原生响应 conformance。具体版本、请求 schema SHA-256、探针响应和策略字段见[protocol-probe.json](../../artifacts/im-entry-c0-20260922/protocol-probe.json)，本机复验脚本为同目录 `probe.ts`。

**C3 策略门禁仍关闭：** create 请求显式设置 read-only / approvalPolicy never；adopt 仅核查 thread/read 的目标、cwd、idle；resume 请求只有 threadId，沿用原生策略。实际 schema 的 ThreadReadResponse.thread 没有 sandbox/approval 策略字段；ThreadStartResponse 和 ThreadResumeResponse 顶层有必需 sandbox、approvalPolicy、approvalsReviewer，但当前 adapter 只提取 thread，未保留或校验有效策略。不能从 create 默认推断已绑定旧会话安全。本轮不自动 resume 私人线程、不改旧策略、不伪造 runtime 身份。

开放 C3 前须在专用实例完成 create/adopt/resume 的原生有效权限证据、策略不兼容时拒绝的合同与负例，以及真实精确线程/轮次的写入验收。exclusive_runtime 是 owner 声明，不是实例认证或外部 writer fencing；文件 read-only 也不能证明外部 MCP/工具无副作用。上述缺口不能靠本轮软件测试通过来豁免。

## 命令、结果与未验项

环境：Node `v22.23.2`，pnpm `11.20.0`，项目要求 Node >=20。没有安装全局依赖或修改用户配置。完整门禁使用现有 `scripts/r6-isolated.py` 去掉继承的 OCTO_/DOTENV_ 运行配置、设置 CI，并沿用本仓库 Playwright 浏览器路径；没有跳过 required 项。

| 命令 / 证据 | 退出结果 |
|---|---|
| 修复前复现：`pnpm exec vitest run tests/agent-input.test.ts -t 'starts one timer'` | 1；2 timers，见 `baseline-worker-timer.log`。23 项未选择/跳过，不计通过。 |
| 修复前 Gateway WS 重启探针 | 1；预期 101、实际 503，见 `baseline-restart-ws.log`。该临时探针已替换为明确终态合同测试；其余 6 项未选择。 |
| 修复前 `pnpm exec vitest run tests/codex-protocol-lifecycle.test.ts` | 1；12 passed、1 failed，失败为 observer 相同 ID 误消费，见 `baseline-protocol.log`。 |
| 初始 lifecycle fixture 调整 | 最初断言原始 afterStore 错误文本，但项目按既有规则包装为“网关启动回滚失败”；改为验证失败、监听回收、无 worker 与已有 DB 可重试，未把错误文案差异算生产缺陷。 |
| `pnpm exec tsx artifacts/im-entry-c0-20260922/probe.ts` | 最初因 InitializeParams 在 v1 子目录定位错误退出 1；更正后退出 0，7 类请求校验通过、两组真实 WS 探针完成。两次均回收子进程。 |
| 最终定向：`python3 scripts/r6-isolated.py pnpm exec vitest run tests/agent-input.test.ts tests/codex-control.test.ts tests/codex-protocol-lifecycle.test.ts tests/agent-input-gateway.test.ts tests/gateway.test.ts tests/assistant-http.test.ts tests/query-authorization.test.ts tests/presentation.test.ts` | 0；8 files / 133 tests passed，见 `focused-final.log`。 |
| `pnpm lint && pnpm typecheck` | 0。 |
| `python3 scripts/r6-isolated.py pnpm gate`（受限时 runner 执行） | **0**；lint、typecheck、Vitest 69 files / 1311 tests、Chromium 2 files / 47 tests、e2e、build 全部成功。见 [gate-summary.json](../../artifacts/im-entry-c0-20260922/gate-summary.json)、[gate.log](../../artifacts/im-entry-c0-20260922/gate.log)。耗时 96.323 秒。 |
| `git diff --check` | 0。 |

测试阶段有重叠，不把 133、1311、47 相加冒充唯一测试数。最终两次 Vitest 汇总均无失败、skip 或 todo；默认 gate 的选择范围仍排除 surfaces 与部分独立平台检查，不称全平台验收。e2e 为临时 Gateway、两个 WS surface 与假 STT；不是飞书或真实设备结果。

未运行：`scripts/voice-project-native-proof.ts`、真实模型/账户完整轮次、真实飞书 ACK/重投/授权/私聊闭环、真机、生产网关部署、独立 review。没有外派、全局安装、私人配置更改或向任何人发送消息。

下一批可按原方案另行实施 C1“私聊绑定→显式授权查询→撤销”，包含禁用开关、durable inbox/outbox、SDK ACK 核验与健康诊断；本轮没有开始 C1–C5，也没有解除 C3 原生策略与真实写入验收门禁。
