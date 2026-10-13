# 飞书首版连续收尾结果（Astra）

2026-09-22；当前宿主直接实施与自检。唯一方案仍为 [融合终稿](2026-09-22-im-entry-consolidated-final-Astra.md)，运行步骤见 [私聊合同](../profiles/feishu-private-channel.md)。没有独立 GREEN、commit、push、部署或替换现网。

## 结论与候选

C1/C2 和受限 C3 新会话子集有本地候选，**真实飞书与原生模型闭环未验收，完整 C3 未完成**。append/adopt/resume/steer 保持关闭；关闭及拒绝测试通过均不等于能力完成。C4/C5 不在本轮范围。

起始 HEAD：`251f7134dd29623b29090979e996958b108d069f`。开始时核对最新 review 的 24 个受审文件摘要，全部匹配；核对 1343 默认测试 / 48 Chromium 的历史门禁日志摘要 `bf981a5d515e3b24151e95a55836b7424a96186872db8882b313586090be882d`。1339 是更早结果，不代表本轮候选。起始 77 个 dirty 文件的摘要及完整 tracked diff 保存在 `artifacts/im-entry-closure-20260922/before.json`、`before.diff`，没有 reset/clean/stash。

## 本次修复

保留复核已有的控制 grant 撤销/到期出站抑制、满 outbox 出队、缺码 unknown、持久一次性新会话额度。在此基础上：

1. 原生派发逐次核对当前 receipt 摘要、business request、原命令绑定、generation 和当前权限指纹。直接经核心入口提交不能绕过 IM 一次性额度，也不能借用另一份凭据；在 create 前、create 后与 turn/start 前沿用此检查。
2. `code=0` 仍须有非空、无空白/NUL、长度有界的字符串 message_id 才算 confirmed；畸形 ID 保持 unknown，不重试。
3. 停用使旧连接 epoch 失效。重新启用后旧 SDK callback 仍被拒绝，不会因全局 accepting 恢复而写入新 inbox。

前两项在修复前真实复现为 2 failed / 21 passed：核心请求错误地 delivered；数字 message_id 错误地 confirmed。证据：`regression-red.log`。修复后 focused 4 文件 / 56 测试 exit 0；此 focused 运行早于最后新增的旧连接回调测试，最终以完整 gate 为准。

## 完整 C3 的当前原生条件

实际安装 `codex-cli 0.153.3`；使用空隔离 CODEX_HOME 从该二进制重新导出 experimental schema，exit 0，未读取共享 runtime。源码按同版本 tag 核对，不能用在线最新文档替代安装版本。

| 条件 | 已核到的字段/能力 | 尚缺的可靠证据与决定 |
|---|---|---|
| 既有线程有效策略 | `thread/start` / `thread/resume` 顶层有 sandbox、approvalPolicy；`thread/read` 仅 Thread | Thread 没有当前 sandbox/approval/network、策略版本或生效 epoch。历史 create 不能永久放行；resume 是状态操作，不能为读策略擅自调用 |
| 配置与外部工具 | `config/read(cwd,includeLayers)`；`mcpServerStatus/list(threadId,cursor,detail)` | config 无 threadId/turnId；MCP 可查询线程清单，但没有把当前配置、MCP/插件/动态工具可调用性和策略 epoch 原子绑定到派发的证明。空清单不是持续禁用保障 |
| 排他 writer | 服务有按 connection 的 RPC gate、连接映射与独立 writer；PID/出生时间/监听可查 | 未找到本候选可使用的 thread 写 lease/fencing token 或 turn/start 原子 expected-idle 前置条件。客户端单 worker、OS 监听和目录声明不等于原生排他锁 |
| exact thread/turn | turn/start 要求 threadId；turn/steer 要求 expectedTurnId；turn 查询支持精确 ID | exactTurn 是必要条件，不能代替策略及排他性。turn/settings/update 的 applied 也不证明已捕获步骤的策略 |
| Anyvia 自建会话 | fresh create 可读一次有效 sandbox 回执 | 后续 read 仍失去当前策略证明，重启/卸载后不能推定原约束继续有效；不据此开放 append、忙时续问 FIFO 或 steer |

对应官方源码：[thread.rs](https://github.com/openai/codex/blob/rust-v0.153.3/codex-rs/app-server-protocol/src/protocol/v2/thread.rs)、[turn.rs](https://github.com/openai/codex/blob/rust-v0.153.3/codex-rs/app-server-protocol/src/protocol/v2/turn.rs)、[config.rs](https://github.com/openai/codex/blob/rust-v0.153.3/codex-rs/app-server-protocol/src/protocol/v2/config.rs)、[mcp.rs](https://github.com/openai/codex/blob/rust-v0.153.3/codex-rs/app-server-protocol/src/protocol/v2/mcp.rs)、[connection_rpc_gate.rs](https://github.com/openai/codex/blob/rust-v0.153.3/codex-rs/app-server/src/connection_rpc_gate.rs)。官方 [API overview](https://learn.chatgpt.com/docs/app-server#api-overview) 区分 read 与 resume、配置读取、MCP 清单；来源和推断边界如上表，不声称底层永远不可能支持。

零模型调用实验：隔离配置 readonly/never、apps/plugins false，实际启动专用 stdio app-server，仅 initialize、config/read、mcpServerStatus/list、thread/read（不存在的 UUID）。返回有效隔离配置、MCP 空清单、不存在的线程错误；没有 thread/start、turn/start、模型或外部工具调用。PID 95382 exit 0，已退出。该实验不能证明模型执行沙箱、已有线程策略、真实 exact turn 或排他 writer。证据 `schema-export.json`、`protocol-fields.json`、`schema/`、`official-*.rs`、`native-probe.json`；原 v2.rs 路径 404 后按官方目录找到拆分源文件，未把 404 当证据。

## A–G 验收账本

| 步骤 | 本地实际执行 | 真实状态 |
|---|---|---|
| A 升级 | 从去掉额度表、保留旧指纹 pending/unknown/core request 的磁盘 SQLite 重启；旧 pending 清正文失效，unknown/core 不变；表创建、额度第二次重启仍拒绝复用 | 未改生产数据库；这是构造的升级 fixture |
| B C1/C2 | 既有 SDK/授权/查询/订阅/read/dismiss/撤权回归 | 缺真实受众、凭据读取及外发范围；未观察平台 connection/message ID/手机内容 |
| C 故障恢复 | SDK handler 提交后 ACK、重复事件、业务拒绝/限流、畸形响应/传输丢失、15 秒超时后迟到成功仍冻结 unknown、receipt 落库失败、停用/重启、满 outbox、控制 revoke/expiry 的 fixture 回归；旧连接拒绝新增 | 平台实际重投、真实 429/超时和故障窗口未观察；没有污染生产制造事故；unknown 不自动重发 |
| D 原生安全 | 当前 binary/schema/官方协议核验、零调用隔离探针；本地 PID/listener 测试 | 真实模型 sandbox、网络、全工具清单、排他 writer 与 owner 证据声明未验；未生成生产放行文件 |
| E 新会话子集 | 合成 SDK → 本机 WS fixture → 核心 UUID/exact turn/原锚点，重复拒绝及第二业务请求拒绝；新增核心入口额度拒绝 | 未进行手机 /new、真实模型、原锚点删除、手机长中文分页/撤权窗口验证；不称已验收 |
| F 完整 C3 | 普通续问/既有策略不足拒绝；核心相关负例回归 | 能力仍关闭且未完成；未获得额外调用额度，不尝试绕门禁 |
| G 清理 | 仅停止本任务隔离进程/listener；保留准备数据库、日志、schema、探针证据 | 从未启用真实渠道、签发临时真实 grant 或占用共享 runtime，无真实状态需代撤销 |

## 临时环境与一次性缺失输入

已准备并实际启动/停止一个 loopback port 0 Gateway：`artifacts/im-entry-closure-20260922/prepared/` 内保留空 `state.sqlite`、0600 `feishu.env.example`、`fixed-prompt.txt` 和 `preparation.json`。目录 0700、数据库 0600。使用合成应用配置但 enabled=false；Feishu transport factory 调用数 0，模型调用数 0，监听关闭已实测。模板没有 secret、没有真实受众、没有可用验收许可；内部临时随机鉴权值只在进程内使用，未打印或保存。真实测试应使用 owner 明确的数据目录及端口，不能把此准备环境视为授权。

固定验证文本：`仅回复：ANYVIA_FEISHU_TRIAL_OK。不要调用工具、网络、文件读写或外部服务。` 文本要求不能替代沙箱安全验证。下列信息一次性齐备后按 runbook 执行 B→C→D→E；F 仍受上表协议条件约束。

| 阻塞 | 最少需要 owner 明确的输入/授权 |
|---|---|
| 身份和平台 | app_id、tenant_key、该 app 下测试 open_id、精确 p2p chat_id；测试者是否为本人；机器人权限和长连接事件订阅是否就绪 |
| 凭据 | app_secret **本机受控路径**及读取授权；不在聊天中提供 secret 值 |
| 查询与通知外发 | 允许的 source key/task/usage 范围、四种查询回复、主动订阅内容；read/dismiss 仅允许的合成 Activity ID |
| 原生实例与预算 | 独立目录/CODEX_HOME、项目、模型、最大调用次数及金额、隔离/排他办法；不使用共享 runtime。若缺同一实例已有真实安全/精确轮次证据，现行许可合同要求先做 owner 原生核验，再做一次 IM /new；这两个模型步骤须分别计入明确额度，不能把一次新会话额度当无限 token 或复核调用预算 |
| Gateway 和手机 | 允许的 loopback 端口及独立数据目录；手机由本人操作，或明确授权使用指定已登录客户端 |

上述缺失是外发、付费调用和真实数据操作的具体边界，不是要求逐阶段回复“继续”。没有这些输入仍可交付本地候选，但不能给真实首版通过结论。

## 最终门禁与保留状态

最终完整 gate **exit 0**：72 个默认测试文件、1347 项发现并执行通过；Chromium 单独 2 文件、48 项发现并执行通过；两组 skipped/todo 均为 0，无框架重试。lint、typecheck、e2e、build 均通过。未选择的其他浏览器不记通过，真实平台/模型测试仍未运行。验证命令为 `python3 scripts/r6-isolated.py pnpm gate`，通过 external-cli runner 限时 1200 秒、空闲 240 秒、进程组清理，日志 `artifacts/im-entry-closure-20260922/gate-complete.log` 与 `gate-complete-summary.json`。默认测试与 Chromium 分开统计，不将 focused 重复执行累加。UI 源码本轮未改；Chromium 不代表手机飞书实测。


最终 runner 用时 98.337 秒，日志 SHA256 `7de1b413374048a9b135bb05d192c1e0c0ec24c5576d5b2ffa7ffd4488e3f2d8`。此前两次 gate 保留为失败：`gate.log` exit 2（新增测试的可空 method 类型错误，默认/浏览器测试均未执行）；`gate-final.log` exit 1（默认 1346 项执行，1345 通过、1 项旧错误文案断言失败，浏览器/e2e/build 未执行）。修正后 `gate-accepted.log` 曾以 1346/48 exit 0；最后补齐明确要求的超时迟到回执负例后重新执行得到当前 1347/48。不同轮次不累加为测试覆盖数量。

本轮实际修改 4 个源码文件（channel、transport、AgentInput、Gateway）、2 个相关测试文件及 canonical/索引/runbook/本结果。受审差异和最终源码摘要：`after.diff`、`after.json`、`candidate.json`；tracked diff 不包含原本 untracked 源码，因此 candidate 同时记录实际源码/测试文件摘要。HEAD 未变化。没有删除起始 dirty 文件；其间 Linux 音频/按键/重连代码与相关文档有其他任务并行变化，摘要差异已列在 `preservation-cleanup.json`，本轮未编辑或回退它们，不声称并行工作完全未变。

最终临时状态复核：原生探针 PID 已不存在，准备 Gateway 的监听已关闭；准备数据库 enabled=0、control grants=0、trial rows=0、unknown=0。这里的零 unknown 指空准备库，不代表删除了故障 fixture/日志中的 unknown；升级/故障测试使用各自临时库，恢复结论保留在测试及日志。所有真实 app、渠道、grant、共享 runtime 均未操作；保留的准备目录及证据供 owner 核对，没有生成有效生产放行文件。
