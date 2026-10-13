# 飞书受控原生实例与真实新会话结果（Astra）

2026-09-23。当前宿主直接实施与自检，未 commit/push、未替换现网、未部署常驻 Gateway。唯一方案仍为[融合终稿](2026-09-22-im-entry-consolidated-final-Astra.md)，运行合同见[飞书私聊手册](../profiles/feishu-private-channel.md)。

## 当前结论

**本人飞书私聊 → 持久业务请求 → 独占 stdio 原生实例 → 精确 turn 完成 → 原消息结果回复已真实跑通。** 桌面飞书已看到 `ANYVIA_FEISHU_TRIAL_OK`，重启后 `/result` 仍可查询；第二个新会话因一次性额度耗尽被拒绝，普通续问和 steer 保持关闭；撤权后旧结果查询被拒绝。

07:39 最新完整 gate exit 0：**1359 默认测试、48 Chromium**，lint/typecheck/e2e/build 通过，两组测试不合并成唯一测试数。模型累计 **5/8**，余下 3 次未使用。第一次失败也计入；第三次探针意外到达真实模型，已经据实际记录计入，未藏在“零调用”中。

这是指定版本、当前配置、本人私聊和专用空项目的一次受限新会话验收，不等于完整 C3、常驻正式服务或所有故障分支通过，也不是独立 GREEN。本次完成结果的手机显示已由本人确认；中文分页、合成用量及分项撤权也已补验。

正式 Anyvia 0.1.0 应用保留、仅本人可用。临时渠道已停用、绑定和本轮控制 grant 已撤销、进程已退出、账号认证副本已移除；有效 receipt 已归档到失效路径，不能重新启用即恢复写入。SQLite、原生历史、已用额度和一条故障注入产生的 unknown 全部保留。

## 已完成的实现与修复

- `src/adapters/codex-stdio.ts`：Gateway spawn 私有子进程，经继承的 stdin/stdout 通信，没有 TCP 控制入口；私有 profile/home/cwd 校验、独占锁、配置/可执行文件身份摘要、进程 generation、流错误退出、SIGTERM/SIGKILL 及等待实际退出。
- 启动固定 readonly/never、web_search disabled；显式关闭 apps、plugins、remote_plugin、shell_tool、unified_exec、hooks、multi_agent、multi_agent_v2、goals、memories、tool_suggest、code_mode、code_mode_host、image_generation。每个 stdio turn/start 再固定 readOnly / networkAccess=false。
- `src/adapters/codex-control.ts`：仅对精确的“thread 历史尚未 materialized”原生错误返回等待语义，继续查同一 turn，不重发、不将不存在当完成；其他拒绝保持原处理。
- `src/agent-input.ts` 与 Gateway：owner-only prepare、项目/cwd 校验；停止等待当前和正在退出的 adapter，不遗漏被移出活跃表的子进程。未合并到只读 observer。
- 飞书 receipt schema 2 绑定当前 Gateway 活子进程的 pid/generation/profile_digest/cwd，同时保留安装、受众、项目、工作区、证据摘要、有效期及七项核验。旧 WS/PID/listener 证明、旧 schema、进程重启不能恢复放行。
- receipt 一次性业务 UUID 额度、入站幂等、派发前再授权、unknown 不重放保持原合同；没有新增绕过 AgentInput 的业务派发入口。

## 原生边界证据与限制

安装版本 `codex-cli 0.153.3`。前轮实证：无认证 loopback WS 的第二连接可以改线程设置；能力 token 虽能拒绝无认证连接，同 token 的第二连接仍可修改。故采用 Gateway 拥有的 stdio，不把认证当唯一 writer。

当前实际探针显示：无 TCP listener，第二个 Anyvia 适配器不能占用同一 home，退出释放原 inode 锁。边界不抵御拥有同一 OS 用户权限并主动调试、读取或篡改进程的对手，不声称有原生跨用户 fencing lease。

同版本官方 [features 定义](https://github.com/openai/codex/blob/rust-v0.153.3/codex-rs/features/src/lib.rs)表明 ImageGeneration、Goals 默认开启；[工具注册逻辑](https://github.com/openai/codex/blob/rust-v0.153.3/codex-rs/core/src/tools/spec_plan.rs)对 web、image 有独立过滤；[app-server 扩展注册](https://github.com/openai/codex/blob/rust-v0.153.3/codex-rs/app-server/src/extensions.rs)还包括其他扩展。因此没有把 MCP=0 或 apps=false 单独当全局工具证明，而补上显式开关及以下反例：

1. **真实二进制 + 本机假模型后端**：使用无效 fixture 凭据、`openai_base_url` 指向只接收不转发的本机 server，模型目录与真实实例目录逐项相同。捕获实际序列化请求，模型工具集合为空。
2. 同一离线探针向真实原生执行器注入工具调用响应：exec_command 返回 unsupported；image namespace 请求返回 unsupported；apply_patch 返回“read-only sandbox / approval settings”拒绝。专用目录两个写入标记均不存在。假后端只构造模型输出，未伪造原生执行结果。
3. 同二进制独立 `sandbox -P probe -c 'permissions.probe.extends=":read-only"'` 实测写入空项目和连接本机受控监听，均 EPERM。旧式 sandbox 参数曾被拒绝，不计通过。
4. 用于真实第四、第五次调用的同一活实例另行取得当前有效配置、MCP=0 且清单完整、runtime identity、真实只读新建回执、精确原生完成结果；检查没有控制 TCP listener。

以上不同证据层分开保存：本机假后端不是 OpenAI 平台故障实测，独立 sandbox 不是每一种 app-server 工具路径的完全证明。只有在这些证据和此前真实私聊/恢复证据核对后，才针对该版本/实例签发 10 分钟、一个业务 UUID 的试验 receipt。**通用 `externalTools` 仍为 unverified，不能推广为任意版本、模型目录、配置或项目均可写入。** 后续原生升级或工具集合变化须重新核验，不能照抄 checks=true。

原生协议/配置参考：[官方 App Server 文档](https://learn.chatgpt.com/docs/app-server)。实际字段仍以本机导出的 schema 与实际响应为准。

## 模型调用账本

用户先批准总上限 2，后批准 3，再明确额外增加不超过 5，故当前上限为 8。默认模型保持 gpt-6-astra / medium；没有切换到其他模型或服务等级。

| 次数 | 实际结果 | 实际 token（input / cached input / output / total） |
|---|---|---|
| 1 | 接受 thread/turn 后结果查询失败，未观察完成；已停止，未重发 | unknown |
| 2 | 经真实 Gateway 配对、授权、队列完成 `ANYVIA_NATIVE_TRIAL_OK` | 9841 / 8064 / 11 / 9852 |
| 3 | 本拟本机序列化探针，但 chatgpt_base_url 只重定向附属接口；模型仍实际执行固定文本，按真实调用计入 | 9382 / 0 / 11 / 9393 |
| 4 | 关闭新增默认能力后的真实 Gateway 原生固定回复完成 | 8840 / 7040 / 11 / 8851 |
| 5 | 真实飞书 `/new`，原消息下收到 `ANYVIA_FEISHU_TRIAL_OK` | 8842 / 7040 / 13 / 8855 |
| 6–8 | 未调用 | 不计用量 |

缓存为 input 的子集，不能重复相加。第 2–5 次已知 token 合计 36951，**不含未知的第 1 次**；实际金额未知，不能写成 $0。`chatgpt_base_url` 探针后立即改用无效凭据，并核对原生 provider 源码使用 `openai_base_url`；后续两个离线探针没有有效账号凭据，真实模型调用为 0。

第 1 次原始拒绝全文未保存；后续零模型复现了相同历史未 materialized 类别，不能说已捕获首次原始错误。第 2 次请求 `1703f1ac-e1c9-4070-b452-618347ce6801` 完成；第 4 次请求 `ff1f8bc1-961d-4b91-96fb-89039729c1f6` 完成，native turn `01a0ca38-77f5-7bb1-bd06-86764920ec96`。

## 飞书真实闭环

应用 `cli_aa382758f738dbc9`，本人 p2p 的精确 app/tenant/actor/chat 白名单；无群聊或其他人授权。临时绑定 generation 4、仅授权专用项目，query grant 为空；不会读取其他任务或私人来源。

| 层级 | 实际标识/结果 |
|---|---|
| 项目 | `2ed9f95f-eab0-4313-a315-b43038d81072`，Anyvia isolated Feishu trial |
| 原飞书消息 | `om_x100b641fb49434a0b031162bc31595f` |
| 业务 request | `30462ae4-8d42-4227-b969-2d7f254e7eab` |
| core session | `0ef53920-1634-45f7-9700-6466fe943c95` |
| native thread | `01a0ca3c-a181-7250-beef-4402f2a47e6a` |
| native turn | `01a0ca3c-a1be-7cf3-8b84-e7b5c5327295` |
| 受理回复 | `om_x100b641fb4a4d8a8b128adfad12af0d`，confirmed |
| 完成回复 | `om_x100b641fb41c9ca0b3c6be4a7954b7e`，confirmed，`ANYVIA_FEISHU_TRIAL_OK` |

两个回复均指向同一原消息。桌面实际显示先 queued 受理、后 completed 结果；数据库和原生历史对应同一 turn。第二个 `/new` 被“此验收凭据的新会话额度已使用”拒绝，普通续问和 `/steer` 也被拒绝；负例没有增加 core 原生请求。

停止旧 Gateway/native 后，以同 SQLite 重启 Gateway，不启动原生实例。25 条已有 outbox 的 id/state/remote 逐项相同，trial 表未变化；`/result` 仍返回已保存结果，`/projects` 的 new_session/append/steer 均 false。随后撤销控制 grant 和绑定；再次 `/result` 返回未绑定/授权失效，桌面已确认。

## 真实回执丢失与 unknown

先前使用本人真实 `/unread`，实际 SDK 返回 confirmed、平台 message ID `om_x100b641fe18798a0b10a96a8d54fc40` 后，本地包装层故意向 Anyvia 返回 unknown。出站记录 `c4cbc283-1bc1-4c8e-9017-7cf2f9d9effa` 冻结，真实 send 仅一次；重启后保持 unknown，没有重发。此为**真实平台 + 本地回执丢失注入**，不是平台自行丢包、真实 429 或平台主动重投。

SDK receive 返回前观察到持久 inbox，已知正常事件重启恢复成立。真实存储失败后的平台重投仍未观察，不能用本地 fixture 冒充。该 unknown 及原平台对应关系保留供恢复审计，不自动重放或删除。

## 验证、产物与清理

夜间门禁命令 `python3 scripts/r6-isolated.py pnpm gate`，runner exit 0，150.376 秒：1353 默认 / 48 Chromium；lint/typecheck/e2e/build 均通过。

- 日志：`artifacts/im-entry-control-20260923/gate-tool-boundary.log`；SHA256 `58af9758fa64dd79c5588f40e5299c4a330fa108955b32d9498e24db59a9b17a`。
- 同目录 `gate-tool-boundary-summary.json`、`night-candidate.json` 保存退出状态和相关源码/测试摘要。此前 gate-final、gate-image-boundary 是各自旧候选证据，不代替最新门禁。
- 私有目录 `/Users/wangyixiao/.config/anyvia/feishu-validation-20260922/` 保存 `model-budget.json`、gateway-native-4、tool-denial-offline、`bounded-new-session-evidence.json`、`feishu-model-proof.json`、`feishu-before-final-restart.json`、`feishu-final-restart-proof.json`、`final-night-cleanup.json` 等证据；不提交这些运行数据或凭据。
- 已使用 receipt 归档为 `receipt-v2-used-20260923.json`，其旧 generation 已失效。不要复制回启用路径或修改时间延长它。
- 最终渠道 disabled；绑定 generation 5 / revoked / subscribed=0；本轮普通测试 Device 和 IM 控制 grant 均撤销；63789 无 listener、native PID 4634 已退出、锁已释放、专用 home 账号认证副本已移除。
- 最终保留 26 done inbox、27 confirmed outbox、1 unknown outbox、1 used trial、1 completed 飞书模型请求。未回退其他 dirty 工作。

## 07:31–07:36 解锁后真实查询补验

复用专用目录中的 6 条合成中文任务及 1 条合成用量，没有扫描私人项目、启动原生实例或增加模型调用。通过本人桌面飞书实际发送 11 条命令，新增 11 条 confirmed 回执，均有原消息锚点。

- 空 grant：`/tasks`、`/usage` 均为空。
- 仅授权 fixture source instance 与 fixture usage key：第一页显示任务 5、2、6、3、4，第二页任务 1；第三页为空，101 页返回页码无效。长中文显示已用实际截图核对；AX 文本自身截断不代表消息丢失。
- 用量显示 12345 token，标签“合成验收非真实账单”、observer=fixture；不作为真实账号账单。
- 单独移除任务 source key 后任务不可见，用量仍可见；最终 revoke 后 `/usage` 拒绝访问。
- 用户在本任务明确回复“手机已确认正常”，确认此前原 `/new` 下 completed 回复可读且只有一条完成结果。此项为本人手机观察，区别于桌面代理观察。
- 额外只读消息回查接口被平台拒绝（HTTP 400 / code 99991672），未扩大权限；不声称取得平台正文回读证据。使用客户端观察、持久回执及原消息 ID 对照。

私有 `query-resume-proof.json`、`api-evidence.jsonl`、`query-resume-summary.json` 保存本轮证据。runner exit 0；渠道 disabled，绑定 generation 7 / revoked / subscribed=0，63789 无 listener。数据库现有 37 done inbox、38 confirmed outbox、原 1 unknown 保留。模型仍累计 5/8，余 3 次；无新认证副本、无新原生进程。旧 `query-fixture-blocker.json` 仅保留历史，不再是当前阻塞。

本轮未改业务源码。核对此前九个文件摘要时发现 `src/gateway.ts` 已由并行工作变化，因此重新执行完整 `python3 scripts/r6-isolated.py pnpm gate`：07:39 runner exit 0，123.45 秒，1359 默认测试 / 48 Chromium，lint/typecheck/e2e/build 通过。日志 `artifacts/im-entry-control-20260923/gate-query-resume.log`，SHA256 `f5bc52f63524c1e7c0e5e94d3c47acf4c5519c3f159113758687ae681b5f7069`，summary 同目录。此为实际运行检查，不表示并行工作已经独立验收。

## 仍未验收与下一步

真实平台重投/429、原锚点删除、密钥失效尚未实测。已有回执丢失注入不代替平台故障；不为制造这些故障扩大权限或轮换正式凭据。既有会话 append/adopt/resume/steer、审批回程、群聊、文件回传未开放。完整 C3、独立验收与常驻服务未完成。

手机观察和合成查询正例已完成，无需重复提供凭据、解锁或重做固定模型回复。继续当前任务即可；下一阶段应先明确日常只读入口的运行目标与维护方式，再交付可审阅的启动/停用/恢复/日志/备份配置，不能把临时验收目录直接注册自启动当作正式上线。若换任务，使用[当前接续 Prompt](2026-09-22-im-entry-REAL-ACCEPTANCE-PROMPT-Astra.md)，预算余下 3 次不重置。
