# Codex / Claude Code 多端待确认与交互方案

研究开始：2026-09-23；设计定稿与增量实施：2026-09-24。用户采纳 Fable 增补并授权继续推进后，已形成 A0/A1 首批本地源码候选；全局 hook 未切换，未安装到设备、未部署（状态更新：A0/A1 代码已于 2026-09-30 随 a700203 提交入库）。原设计 3 次 Pro 征询保持原结论；本次实现仅宿主自检，不是独立验收。最新裁决、范围和证据见 §11。

标记：F = 本次核实的官方事实；L = 本次读取的本地事实；U = 用户要求；I = 设计推论；R = 推荐；H = 待实测。官方网页是滚动文档，不能替代安装版本与实际宿主的能力验证。

## 1. 决策

**默认采用“原机立即可操作 + 多端异步提醒”；只有正式答复通道通过能力与竞争验收，才在自有前端开放原生答复。**

用户提出的主设备优先可以做成设置，但必须拆成三个层次：

1. **优先提醒设备**：该设备先响铃/弹卡，原机原生确认从第一刻就可操作。超时扩大提醒范围。建议作为常规功能。
2. **远端答复优先权**：短时间只允许指定远端设备回答，其他远端只读；原机始终直接可答，不申请租约，也不需要先点击接管。超时撤销远端优先权，回到本机处理或普通并行模式。正式答复能力通过后可选。
3. **独占操作并延迟本机 UI**：短时间只在主设备提供操作，随后移交本机。只有运行时控制权明确且本机回退经过故障验证的受控会话才开放；默认关闭。普通既有 Codex Desktop / Claude Code 终端不承诺支持延迟原生弹窗。

“原机从第一刻可操作”与“原机在远端超时后才可操作”是两种互斥体验，不能用同一开关同时承诺。允许延迟也不等于允许无限等待，更不等于到期自动批准。

Agent 因业务问题等待用户回答本身是正常行为；本方案消除的是外接系统增加的等待和原生界面被遮断。普通自然语言结尾“你觉得呢”不一定产生结构化等待事件；只能标为疑似需回复，不能以 LLM 分类结果授予批准/答复能力。

优先路线顺序：A 可靠提醒 → 官方 Remote 跳转 → B 自有前端正式交互 → C 可选的独占窗口。C 不应成为 A/B 的前置条件。

## 2. 当前实现核查

以下为最初设计时的只读快照，保留追溯；不代表 §11 实施后的候选源码。工作区已有大量在途改动，本次只增量修改相关部分。

| L：实际读取位置 | 发现 | 设计影响 |
| --- | --- | --- |
| `src/adapters/claude-observer.ts` | `PermissionRequest` 与 `Notification/permission_prompt` → `needs_attention`；任意 `PreToolUse` → `running` | 普通问题没有专门映射，不能只加一个 AskUserQuestion matcher 而不改解释器 |
| `src/adapters/agent-hooks.ts` | Codex `permissionrequest` → `needs_attention`；未单列提问工具 | 权限确认与问题表单须分别覆盖 |
| `src/adapters/session-scan.ts` | 扫描 AskUserQuestion / Codex 等待事件；默认 60s，最低 30s；尾部扫描与时间窗 | 仅适合补偿与降级，不满足即时提醒，不保证请求完整性 |
| `src/adapters/codex-observer.ts` | 能识别 `waitingOnApproval` / `waitingOnUserInput` | 状态识别不携带正式答复所需的完整 pending request |
| `scripts/observe-hook.sh` | 同步读完 stdin 后后台 Node CLI 上报，exit 0；注释声称 Codex 没有异步选项 | 注释与当前官方文档不符；后台子进程不等于启动、读输入、进程资源全都无阻塞 |
| 当前用户级 hook 配置 | Claude 的本项目上报使用 async；本项目 Notification 未完整配置；Codex 使用 shell 后台上报，未配置原生 async | 只能说明配置文件内容，不能证明运行实例已加载/信任它、路径与制品一致 |
| `src/gateway.ts` 的 `bridgeAttention` | needs_attention 状态进入时创建高优先级普通 Activity，正文明确“回到原工具”；连续相同状态不再创建 | 目前设计本来就是提醒；多个连续问题不能靠一个布尔状态可靠区分 |
| `src/source-observations.ts` + `src/gateway.ts` | 观测事务完成后才调用异步桥接；本次搜索未见调用 `setAcceptHook` 的绑定 | 存在持久观测后、事项创建前的故障窗口；待施工时以最新候选复核，不能引用旧候选报告判定已修复 |
| `src/adapters/codex-read-transport.ts` | 收到带 id 的服务器请求会发 -32601 错误 | 名为只读不等于完全无协议副作用；必须核查请求路由/连接所有权，不能直接接到原生控制连接上 |
| `src/adapters/codex-control.ts` | 当前对服务器请求返回错误；受控实例受原有 read-only/never 等限制 | 不能借本方案直接拓宽既有控制策略，也不能视为现成 approval adapter |
| `surfaces/mobile/apple/App/PushDelegate.swift` | 前台 `willPresent` 刷新后返回空展示选项；点击推送只刷新 | 即使推送到达也不会显示前台系统横幅，需独立前台呈现协调器 |
| `surfaces/mobile/apple/App/SurfaceView.swift` | 已有事项/待处理入口，但已读代码未见统一的原生请求自动弹卡 | 列表、语音提示不能替代待确认交互卡片 |
| `src/native-push.ts` | 已有 APNs/FCM/Harmony 通用刷新通知，TTL 60s | 可复用基础设施，不应新建另一套推送；provider 接受不等于设备展示 |
| 本次读取的 `.env` / `.env.ai-passport` | 均未显式设置 APNs/FCM/Harmony push enable 开关 | 不能据此认定运行进程一定关闭，但后台弹出必须核实真实进程环境和注册，不是改前端就能完成 |
| Android `FirebasePushService.kt`、`web/sw.js` | 前者已读类仅注册 token；后者是应用壳缓存，没有 push 处理 | 分别补查前台消息呈现、Web Push；不可宣称所有端后台推送已完成 |

本机 CLI 查询结果：Claude Code `2.1.280`，Codex CLI `0.153.3`。这不代表 Codex Desktop 内嵌 runtime 的版本或功能。当前问题的实际端到端根因仍需运行态证据；以上是确定的代码缺口/限制，不冒充已复现所有设备故障。

L：随后以本机 `codex app-server generate-ts --out /tmp/anyvia-attention-schema-20260924-01a0cef1` 成功生成协议声明（退出码 0，没有启动模型会话）。该 CLI 的 `ToolRequestUserInputParams` 已有 `isBlocking`，`autoResolutionMs` 标为 deprecated；问题结构有 id/isOther/isSecret/options，没有 Claude 的 multiSelect；原生 RequestId 为 string | number。这是本机生成声明证据，仍不等于 Desktop 实际 RPC、取消或并发行为通过。

## 3. 官方能力与边界

### Claude Code

- F：同步 hook 位于执行路径上；`async: true` 的 command hook 不能返回有效决策来控制原操作。普通 async 进入后台后不由 Claude 强制执行 timeout，因此脚本/worker 自己必须有终止与资源边界；不能只依赖配置中的 timeout。版本差异必须实测。
- F：`PermissionRequest` 是权限提示即将发生时的信号；`Notification/permission_prompt` 有约 6 秒与用户活动相关的延迟，覆盖范围也不同，不能用后者承诺“立即”。
- F：`elicitation_dialog` 是 MCP 表单，不能把它当成普通 AskUserQuestion 的通用事件；`agent_needs_input` 也有特定宿主条件。
- F：Agent SDK 可经 `canUseTool` 收集 AskUserQuestion 答案；官方 Remote Control 可在手机/网页延续本地会话。
- R：观察普通问题，优先版本验证后的精准异步 `PreToolUse/AskUserQuestion`，并标为 request_candidate；结合执行/取消/结果信号确认生命周期。它只是镜像，绝不在 hook 里等手机回答。Notification 补充覆盖，扫描只负责补偿。

来源：[Hooks reference](https://code.claude.com/docs/en/hooks)、[SDK user input](https://code.claude.com/docs/en/agent-sdk/user-input)、[Remote Control](https://code.claude.com/docs/en/remote-control)。

### Codex

- F：当前官方 Hooks 文档支持 command `async: true`；后台输出不能控制触发它的操作，SessionEnd 有特殊同步行为。现有脚本注释不能再作为设计依据。
- F：App Server 提供命令、文件、权限、问题、MCP elicitation 等服务器请求与 `serverRequest/resolved`；resolved 也可能表示清除，不必然表示用户批准。
- F：官方 Remote 支持从手机关注任务及批准操作，实际可用性受账户、workspace 和 rollout 限制。
- H：既有 Desktop/CLI 会话是否允许第三方连接收到并回答同一个 pending request、是否可靠仲裁、原生 UI 如何消失，必须逐宿主验证。读取 thread 或共享 SQLite 不证明答复权限。
- R：观察侧采用经过能力验证的异步 hook / 正式事件订阅；若本版 `request_user_input` 等本地工具 hook 可用，做精准匹配，未验证则仅用状态/扫描降级。不可凭通用“支持 local tools”声明列出未经实测的稳定 matcher。
- R：受控 Codex runtime 的答复由唯一 Host Adapter 持有 App Server 通道；不向设备直接暴露 app-server。官方文档对 WebSocket 存在实验性限制，不能作为现成生产承诺。

来源：[Hooks](https://learn.chatgpt.com/docs/hooks)、[App Server](https://learn.chatgpt.com/docs/app-server)、[Remote](https://learn.chatgpt.com/docs/remote)。

### 兼容矩阵

| 场景 | 自有多端提醒 | 自有前端原生答复 | 延迟原生弹窗 |
| --- | --- | --- | --- |
| 现有 Claude Code 交互终端 | R 异步精确 hook + 补偿 | 默认不开；可跳官方 Remote；hook 决策为单独实验方案 | 默认不支持 |
| 现有 Codex Desktop / CLI | R 版本核实的观察通道 | H 既有请求所有权未验前禁用；可跳官方 Remote | 默认不支持 |
| 自有 Claude Agent SDK 会话 | R 正式 callback | R 能力、授权和状态验收后支持 | 仅可延迟自有本机 UI；不能称恢复原版 CLI 弹窗 |
| 自有 Codex App Server 会话 | R 正式事件 | R 协议与客户端仲裁验收后支持 | 仅在本机独立回退 UI 和控制协议可靠时支持 |
| 日志扫描/状态轮询得到的历史线索 | 降级提醒，显示新鲜度 | 禁止 | 禁止 |
| URL 登录、系统 TCC、硬件触摸等特殊交互 | 通知并指向明确设备/官方界面 | 依正式支持情况；不通用代理 | 禁止假装可以转交 |

## 4. 架构：观察与答复分离

```mermaid
flowchart LR
  A[原生 Agent / 原生确认界面] -->|异步观测| O[本机 Observer]
  O --> Q[有界本地队列 / 失败计数]
  Q --> G[网关 Request Store + Outbox]
  G --> P[前台弹卡 / 后台推送 / 小屏摘要]
  P -->|仅能力已验时提交| R[Reply API]
  R --> H[本机 Host Adapter / 仲裁与授权]
  H -->|同一个正式 pending request| A
```

两条路径分别验收：观察失败不能影响 A；答复失败不能伪装为成功。已有通用 Activity 作为通知投影继续复用；真正的请求状态新增专用记录，不能塞进 read/dismiss/reply 文本里猜语义。

Observer 默认无决策输出、stdout 空、错误不写回 Agent 上下文。不返回 allow/deny/defer/continue:false，不自动改工具输入，不启用 asyncRewake。不会为了提醒而改变 permission mode。

优先使用宿主原生 async；旧版本兼容 shim 只做有界输入、最小本地入队或非阻塞 IPC，不做 DNS/HTTP/等待锁/等设备。脚本缺失与启动失败仍需版本实测；没有任何 hook 的绝对零开销承诺。若不能满足不干扰门禁，则禁用该接入 hook，使用外部观察器并明确降低实时性。

不能为可靠性而在原生关键路径同步 fsync。异步 worker 用有界磁盘 spool；磁盘满、权限错误、worker 不在时立即结束观察操作并记录外部健康指标。可靠补偿来自正式 pending 状态或支持的增量日志，不能把不可恢复的缺失写成“保证必达”。

原生路径也不等待本系统数据库落盘、队列腾空、锁释放或远端提交完成。Request/Outbox 在旁路持久化；资源不足允许丢失观察并记录缺口，绝不反压原机。原机答复不等待远端持有的锁；本机仲裁仅做短小原子状态转换，不在其临界区执行网络或远端持久化等待。

新接口名称仅为拟议本地合同，不是厂商已有 API：

- `GET /v2/interaction-requests?state=pending`：对象授权后的快照与游标。
- `POST /v2/interaction-requests/:id/responses`：答案、expected_revision、idempotency_key；返回 submitting / resolved / conflict / stale / unsupported。
- `POST .../:id/take-over`：本机接管/受控租约变更，区别于提交答案。
- 事件 `interaction.requested/updated/resolved`；每次变化带 revision。

入口中继、设备 TLS 入口与各端能力协商需要一起更新；当前白名单不能被通配放开。设备不得获得 owner/source 凭据。

## 5. 请求模型与一致性

最少持久字段：

```text
interaction_id, source_id, instance_id, host_id
native_session_id, native_turn_id?, native_request_id?, tool_use_id?
runtime_epoch, connection_epoch, revision, observation_quality
lease_epoch, auth_epoch, blocks_execution: true | false | unknown
kind: permission | question | mcp_form | url_action | native_only
schema + schema_hash, allowed_actions, origin_label, verified_open_target?
capabilities: notify | open_origin | answer | claim | local_fallback
state, created_at, source_deadline?, lease_deadline?, freshness_deadline
policy_snapshot, policy_version, answer_authority
```

没有稳定原生 request id 的观测只产生不可操作的 attention；不得通过哈希标题/命令获得“答复身份”。本地 interaction_id 也不能替代 RPC id。哈希用于内容版本与去重辅助，不能证明请求仍待处理。避免不同来源 observer 和 hook 为同一会话生成两张可操作卡。

原生 RequestId 保留 string/number 类型区别。逻辑请求身份与连接绑定分离：同一活 runtime 的正式重放若经验证，保留 interaction_id、更新 connection/binding epoch 并撤销旧按钮；runtime 重启则使旧资格失效，不能按相同数字 id 重绑。厂商内部 replay 函数不是本产品可任意调用的公共接口，按安装版本的实际连接流程验收。

执行状态与待答状态正交。`isBlocking:false` 的问题显示“运行中，有待答问题”，不把 Agent 宣称为停滞；字段不明确则写“有待处理，是否阻塞未知”。处理一个请求后从其余活请求和最新来源状态聚合，不能直接把整个会话改成 running/idle。autoResolutionMs 不用作主设备租约、原生期限或弹窗恢复承诺。

请求状态：`observed → pending → submitting → resolved`；旁路为 `cancelled / expired / superseded / delivery_unknown`。其中 resolved 必须带明确 reason，如 answered/cleared/denied；操作执行成功是另一层事实。TTL 到期只使本系统卡片过期，除非原生确认，不能宣称原生任务取消。

通知状态独立：`queued / provider_accepted / device_received / presented / acknowledged / dismissed`。不是所有渠道都有每一层回执；缺失记 unknown。看见、点开、已读、关闭都不是批准。

处理链：

1. 观察记录、Request 变化与 Outbox intent 在同一个数据库事务提交；worker 幂等物化 Activity 与各端通知。崩溃后从 Outbox 恢复，不依赖新的 needs_attention 边沿。
2. 多问题并存，按原生 request id 区分；question schema 改变则 revision 增加。只用 running/needs_attention 无法满足这一要求。
3. 设备提交时核验：设备身份、当前用户认证、对象读/答复授权、请求 revision、schema hash、runtime/connection epoch、原生等待状态及允许的答案范围。异步边界后再检授权与截止时间。
4. 本机 Host Adapter 是最后仲裁点。网关 CAS 只能避免网关内双写，不能单独解决原生 UI 与远端的竞争；必须由拥有原生请求的同一裁决器或经过验证的厂商机制处理双方。
5. 只能在正式回复被确认且 pending 请求状态吻合后显示“Agent 已收到”。`serverRequest/resolved` 单独不能区分外部取消与本次答案生效；按厂商证据强度展示，未知保持未知。
6. 发送后断线进入 delivery_unknown。不得换连接重发，不得发送普通聊天“同意”补偿，不得启动第二个 turn。先从原生查询/事件对账；无法对账则禁远端重试并指向原机。
7. 原机处理后全端撤销按钮、停止重复提示；旧 push 点击先拉最新状态，显示“已在原设备处理”。离线答案不排队到重连后盲发。

**提醒 Outbox 与原生答复提交日志必须分离。**提醒可以幂等重试；原生答案不能使用通用 Outbox 的自动重放策略。远端提交在尝试写原生之前先持久记录不可变的提交意图及动作 id；记录失败就停止本次远端提交，原机仍正常可答。恢复时，任何无法证明尚未发送的意图都进入 delivery_unknown，包括“原生已收到，但桥接器在记录发送结果前崩溃”的窗口。只允许原生对账，不能重发批准、重新续问或重演工具。此举不承诺跨进程 exactly-once；原机参与的状态转换不得被远端意图落盘阻塞。

读授权与答复授权独立。弱屏/共享屏保持当前项目红线：可看授权摘要、知道去哪里处理、可表达低敏草稿，但不能批准工具或把文字直接注入有工具的 Agent。授权能力不能因设置“主设备”而升级。

请求的来源身份必须跟随 Activity 投影、push 目标和深链授权，不能因为投影成通用 `webhook` 事项就失去原 session/workspace 的访问限制。锁屏默认不暴露目录、命令、问题正文和项目名；已授权强端解锁后才取详情。浏览器答复入口验证 Origin/CSRF，按钮仅携带请求引用，不把长期 token 放入 URL。语音“嗯/好的”不直接映射批准；语音可填草稿，明确复核动作后再提交。

## 6. 主设备设置与回退

建议 UI：设置 → 待确认与提问。

```text
处理方式：原设备即时可操作（默认）
其他设备：提醒并打开原设备/官方远程入口
在本应用回答：仅对已验证的来源会话开放

优先提醒设备：无 / iPhone / iPad / ...
未处理后扩大提醒：15 秒 / 30 秒（默认）/ 60 秒
原设备始终可以立即处理

高级：指定远端优先回答（不影响原机）
其他远端：优先窗口内只读；超时恢复所选普通模式

高级：主设备优先操作（默认关闭，仅支持的受控会话显示）
主设备：具备当前用户认证和答复能力的设备
独占窗口：15 秒 / 30 秒（默认）/ 60 秒
本机始终显示“手机优先处理，立即接管”
```

推荐数值属于待验产品参数，不是厂商保证。计时从本机正式产生请求开始；送达、点开、输入中和心跳都不无限续租。设置变更默认只应用新请求；取消主设备、撤权、退出独占模式立即释放当前租约。

以下独占本机 UI 的高级模式必须满足全部前置条件（不适用于仅限制其他远端的优先权；后者原机不需要点击接管）：

- 本机可在网关/手机离线时独立呈现并提交同一请求；仅有一个新建的替代会话不算。
- 主设备已授权且能力匹配；独占开始前获得在线握手，超时未握手则直接本机。在线不等于已弹出，后续不能用“在线”无限保持独占。
- 使用本机单调时钟、fencing epoch 和有界租约；远端给的时钟不参与授权。重启后旧租约失效，系统休眠恢复时先判定过期，再接受答案。
- watchdog 与远端网络等待隔离，不能依赖同一个可能阻塞的事件循环；每次提交仍检查期限，不能只相信 timer 已按时执行。
- 本机接管有最高打断能力：原子增加 epoch、使旧远端按钮失效，再开放/聚焦本机表单；已经正式被原生接受的答案不能撤回，只能显示终态。
- 网关崩溃、主设备撤权/不可用、租约到期、host adapter 恢复，都应转本机。已经发往原生而结果未知时优先对账，不能在未知状态制造第二次答复。

独占回退不是设置一个云端 setTimeout 就完成。只有本机 watchdog 和原生 runtime/UI 的连接生存期可控，才有回退承诺；本机断电或 Agent 本身退出时，明确显示不可用。SDK/app-server 子进程随 owner 断开而退出的场景要先解决，不能承诺热恢复。

可研究但不推荐首版：同步 PermissionRequest 或 AskUserQuestion hook 短等远端、到期无决策退出。它确实可能延迟原弹窗，且 launcher 故障、stdout 协议、超时语义、hook 并发会影响回退。若未来提供，必须独立标“实验性延迟原机确认”，仅新会话显式开启、绑定精确事件、经真实故障注入验收；不能混入默认观察 hook。

## 7. 各端呈现

| 端 | 默认提醒体验 | 可操作条件 |
| --- | --- | --- |
| iPhone / Android 手机 | 前台横幅 + 待处理卡，点击展开；后台系统通知 | 强认证、完整请求、正式 adapter 可用；敏感批准先解锁并看详情 |
| iPad / 桌面 / Web | 工作区侧卡/非阻塞弹层，不抢当前输入；角标保留 | 同上，支持完整多题/多选/文本 |
| HarmonyOS | 前台应用内事件卡；后台走本应用已获准的通知能力 | 逐设备/SDK 单独验，不从 Android 或其它鸿蒙设备推断 |
| Apple Watch / Wear / GT3 | 简短摘要、震动（设备能力允许）、“在手机/主机处理” | 现有弱端策略优先；不能把手表已读当批准 |
| Linux 智慧屏 / Tab5 / Passport | 顶层有界提示/角标/按需提示音，不盖住关键控制；显示目标设备 | 共享/弱认证设备只显示或提交草稿，权限确认回强认证端 |

卡片最少显示：哪个 Agent、哪个原始设备、等待类型、请求摘要/详情授权状态、新鲜度、当前能在哪处理。不能用“确认”一词混淆标记已读与授权执行。只读卡按钮为“前往处理 / 稍后提醒 / 关闭提醒”；正式可答卡才显示原生允许的批准范围或问题选项。

支持多题分页与多选，保持原题顺序，不截断关键命令/权限范围；小屏不够则只显示摘要并转移到强端。URL/login/secret 输入不进入通用表单同步；密码、验证码等留在正式原生流程。未知 HTML/选项预览不直接执行。

这里的多选是产品的可选能力，不能直接套到所有厂商：Claude 按 multiSelect 渲染；本机 Codex schema 没有同名字段，答案数组也不能证明多选含义，未确认时不画复选框。各 Adapter 按原生 question id/答案编码转换，不能把 Claude 按题目文本的答案映射直接复制给 Codex。

前台由每端 Presentation Coordinator 处理去重、焦点保护、队列、倒计时与终态收起；它接 Request 状态而非 TTS 完成回调。通知与语音互为增强，不相互依赖。离线/未知时禁用答复按钮并说清原因。

后台 push 只带最少标识/通用摘要，打开后用已配对的认证通道取最新对象；推送 token 不是答复凭据。APNs/FCM/Harmony 的接入凭据留服务端。设置中分别展示“前台连接”“后台通知权限”“推送服务已配置”“最近送达/展示证据”，不能用一个绿色在线点代表全部。

F：Apple 官方明确推送不保证送达；FCM 接受消息不意味着设备已收到；系统权限、Focus/Doze、网络和厂商限制均影响结果。R：有限 TTL、请求级合并键、重连快照补偿；一张请求的取消/更新不能折叠掉另一张请求。后台撤回尽力而为，点击再校验是最终防线。

来源：[Apple User Notifications](https://developer.apple.com/documentation/usernotifications)、[Actionable notifications](https://developer.apple.com/documentation/usernotifications/handling-notifications-and-notification-related-actions)、[FCM lifespan](https://firebase.google.com/docs/cloud-messaging/customize-messages/setting-message-lifespan)、[Android notifications](https://developer.android.com/social-and-messaging/guides/communication/notifications-conversations)、[Huawei Push Kit](https://developer.huawei.com/consumer/en/hms/huawei-pushkit)。

## 8. 实施阶段与门禁（A0/A1 部分本地实施，见 §11）

### A0：复现与版本能力清单

确定每一个实际运行对象的版本、配置来源、hook 信任/加载状态、制品路径、host identity、目标网关与端设备。做权限、普通提问、多选、MCP 表单四类隔离探针；每条记录原机是否弹出、捕获事件、Request、路由目标、WS/push 接受、设备收到、设备展示。不能只看 CLI 配置或只看 dist 存在。

### A1：默认无干扰提醒

精准异步观察、持久请求/Outbox、清理与补偿、前台统一弹卡、现有 push 整合、诊断页。只读不受答复能力缺失阻塞。各端用明确通知能力降级，先实现用户最重要的“能知道需要处理，原机不被挡”。

### B：正式远程交互

先一个受控 runtime + 一个强端的单问题闭环，再权限/多选/表单，再多端竞争与本机先答。原生会话接入独立验证；不扩大现有飞书/语音 read-only 运行合同。正式回复通道未通过时按钮不出现。

### C：主设备优先

先做提醒优先；独占窗口等 B 与独立本机 fallback 通过后再启用。若厂商不支持恢复原生 UI，则仅提供“自有受控会话的本机备用界面”，清楚命名，不把它包装成原版弹窗。

### 必过验收

| 场景 | 必须观察到的结果 |
| --- | --- |
| Observer 停止/文件缺失/Node 不存在/异常退出/错误 JSON | 默认模式原机仍可立即确认；如宿主不满足则该 hook 不发布 |
| 网络黑洞、DNS/TLS 故障、网关离线 | 原机不等远端，不自动批准；观察侧有限退出 |
| stdin 异常、输入超大、spool 满/锁住、事件风暴 | 无原生持久阻塞，无无限后台进程，诊断可见丢失/降级 |
| 观测提交后、Activity 创建前崩溃 | 重启可幂等补齐，不丢不重复 |
| 同一会话连续两题、并行多题、乱序重复事件 | 每个真实请求各自有效，状态不互相覆盖 |
| 非阻塞问题、原生 id 的字符串/数字差异、无多选字段 | 运行与待答并存；身份不串；不编造可选动作或复选框 |
| 手机与原机同时提交、双击、旧 push 点击 | 同一个原生裁决，另一端冲突/终态，工具不执行两次 |
| 已发送答案后断线/重启 | delivery_unknown，不盲重试；按原生事实对账 |
| 原生已收答案、发送结果尚未落盘时桥接器崩溃 | 恢复后的提交意图为 unknown，答复日志不自动重放；提醒 Outbox 仍可独立重试 |
| 授权撤销、workspace 改变、会话重启、schema 变化 | 旧请求/旧按钮无法生效 |
| iOS 前台/后台/锁屏、Android Doze/权限关闭、Harmony 真机 | 分别记录展示与能力，不把 provider accepted 算通过 |
| 小屏、手表、共享屏 | 可理解去哪个设备处理；不越过弱端授权边界 |
| 主设备不响应、只点开/输入中、断网、撤权 | 到期转本机，不被阅读/心跳无限延期 |
| 网关故障、host adapter 崩溃、机器睡眠恢复 | 本机兜底按能力合同生效；做不到则高级模式不开放 |
| 原生超时、取消、新 turn 清掉问题 | 远端旧卡不可回答，状态原因正确 |

建议测量（R，门槛在实施前锁定）：默认原生 UI 相对无观察器基线的额外 p95 延迟目标 ≤50ms、正常环境单次额外延迟目标 ≤200ms；网络等待在原生关键路径上为 0。正常连接下即时信号到前台卡片目标 p95 ≤1s。Notification 自带等待、扫描补偿、后台 push 分开报告，不拿它们满足 1s 指标。至少 100 次匹配请求与故障矩阵实测；它是回归门禁而非绝对零失败证明。

真实 Agent、真机端、后台系统推送、重启恢复分别保存结果。mock/协议探针只证明各自层级。验收不得修改审批策略、用自动 allow 或缩小故障集换绿。

施工落点：适配器与脚本负责版本能力及捕获；`source-observations` 保留观察语义，新 interaction store 管请求；gateway 与持久 outbox 管授权投影；native-push 管后台唤醒；各 Surface 的 Presentation Coordinator 管弹出；Host Adapter 独立管理正式答复。不要把原生答复挂到现有通用 Activity 文本回程上。

诊断页按 `捕获 → 持久化 → 目标授权 → 路由 → 传输 → 呈现 → 答复确认` 展示最后一次事实和故障原因。记录匿名化请求 id、版本、延迟、错误类及计数，不默认存完整问题/命令。可分别关闭某来源观察、某端声音、远程答复、独占窗口；退出远程答复设置须作废旧答复票据，但保留请求和原机处理入口。回滚不删除历史、凭据或其它插件 hook，不全局 disableAllHooks。

## 9. 不采用的捷径

- 全量同步 PreToolUse 等设备；通过超长 timeout 伪装可靠。
- 从日志拿标题后直接发送“同意”、续问、steer 或模拟按 Enter。
- 修改 Agent 会话 SQLite/JSONL 伪造工具结果。
- 默认接管未知 app-server 的服务器请求，或声称发 -32601 就一定无副作用。
- 把 read/dismiss/通知 action、TTS 播完、主设备在线等同原生问题已解决。
- 为提醒禁用原生安全确认、扩大审批范围或把共享小屏升级为批准设备。
- 云端超时自动批准、无限等待主设备、无对账重放答案。

## 10. 研究闭环

已读取官方页面与当前候选源码。Pro 第 1 轮经现有 Chrome 发送脱敏问题，UI 显示 `6 Pro` 且思考强度 `Pro`；会话：<https://chatgpt.com/c/6ab3f555-b358-83ea-8711-b8b33b1ef4a7>。已看到完整答复、回复操作按钮且停止回答按钮消失；页面显示思考 16m39s。Chrome 的 content export 不受支持，已通过页面可见 DOM 读取全文，没有把导出失败称为文件已保存。

宿主首轮裁决：

| Pro 意见 | 裁决与依据 |
| --- | --- |
| A 默认，B 必须逐会话/请求验证，既有原生会话不延迟弹窗 | 采纳；与本机源码边界和本轮官方资料吻合 |
| 主设备再拆出“只限制其他远端，原机不受限” | 采纳并补入设置；无需额外牺牲原机可用性 |
| 非阻塞问题、Codex question schema 与 Claude 不同 | 采纳；用本机 0.153.3 生成声明直接核实，不依赖 Pro 查询的 0.156.1 来推断安装能力 |
| 0.156.1 内部 pending replay 与一次性 callback | 仅作为后续验证线索；本轮不将其采纳为已安装产品能力或公共 API，继续保留 H |
| 普通 async timeout 差异、FD/后台进程风险 | 采纳；官方文档已核实，默认观察仍须有界 |
| 手表可开放低风险交互 | 部分采纳；本项目现行弱端授权红线更严格，权限与有工具 Agent 输入仍不开放 |

第 2 轮已完成，UI 显示思考 2m54s。Pro 确认总体裁决成立，要求明确旁路持久化不反压原机，以及“原生已收到、发送结果尚未记录即崩溃”的答复恢复边界。宿主采纳：已分别补入第 4、5、8 节，提醒 Outbox 与不可盲重放的答复意图日志分离。

第 3 轮已完成，UI 显示思考 38s，回复完成。Pro 确认两处缺口已消除，在本次差异与既定证据边界内无剩余实质问题，可作为设计定稿。三次额度已用完，无第四次提交；最终宿主裁决同意，未再修改技术合同。

文档结构与引用源码路径已检查，保存的 5 份本机协议声明校验和一致。裁决与声明证据：`/Users/wangyixiao/.octoworkflow/research/20260923-anyvia-attention/decision.md`、同目录 `schema/` 与 `schema-evidence.json`。本轮仅新增研究文档/证据，未改产品源码、hook 配置或部署，未 commit。产品运行、真机弹出、远程批准和本机回退验收均 NOT_RUN。


## 11. Fable 增补裁决与首批实施（2026-09-24）

已完整阅读 [09-24 增补](2026-09-24-agent-attention-root-cause-and-config.md) §1–§10 与对应 `decision.md`，本轮直接核对源码、全局配置和官方 hooks 文档；未追加 Pro 调用、未修改研究预算或记忆。

### 11.1 采纳与修正

- 采纳：Claude Notification 四种待处理类型、Codex `request_user_input` 通用 hook、只读连接对全部 server request 保持沉默、原机直连不经过网关仲裁、通知事务与答复事务分开、同步主设备模式真实延迟文案。
- 修正根因强度：历史库记录只能证明当时收到了观测并生成 Activity，不能证明当前广播、授权、OS 推送或实际展示正常。“没有入库事件”不等于“原生没有发事件”。两项全局审批策略早于观测中断，缺少前后对照，不能单独认定为中断的充分原因。
- 配置复查：本轮读到 Claude 根级 `defaultMode=bypassPermissions`，`PermissionRequest / SessionEnd / UserPromptSubmit / Stop / StopFailure` 已有本项目 async 上报，缺 Notification；Fable §2 中“只挂两个事件”不再适用于当前文件。Codex 全局 `never` 保持不变；全局不等于每个实际会话的有效策略。
- AskUserQuestion 的“只发 Notification”应限定为材料所引版本/通知机制，不能外推为所有版本没有通用工具 hook。首版选择文档明确的通知观察，不依赖 PreToolUse 代答。
- Claude 匿名提醒没有请求级 ID：同会话 30 分钟内合并观察提醒，不因其他事件就标为已回答；因此不宣称捕获每一道连续题目。Codex 成功 PostToolUse 只结束匹配观察；不证明用户选择了批准，也不作为原生应答凭证。

### 11.2 本地候选已实现

1. `codex-read-transport` 收到任何原生 server request 不发 result/error/reject，保留客户端 RPC 的响应匹配。已有 `codex-control` 的受控实例合同未扩大。
2. Claude 新增 `elicitation_dialog / elicitation_url_dialog / agent_needs_input` 映射和 idle 区分；Codex 精确工具名 `request_user_input` 的 pre/post 带最小观察元数据，不收集题目、答案、prompt 或工具参数。
3. `agent_attention_requests` 独立于会话运行状态；键覆盖 source/instance/host/session/tool_use_id，post 先到保留 tombstone。30 分钟无结束证据转 `outcome_unknown`，不是“已回答”。匿名观察只合并提醒，不伪造原生 RequestId。
4. 观测与提醒意图同事务提交；worker 将 Activity、事件与 outbox 引用同事务物化。网关重启/失败重试沿用原 Activity/event，通知允许至少一次投递；设备“已展示”仍需独立证据。沿用现有路由、授权投影、WS、NativePush、ntfy，不新增批准入口。
5. Web 新高优先级事项前台 toast；Apple 前台系统横幅与应用内提示；Android companion/display 前台提示和 FCM 前台通知处理。均引导打开未读事项/返回原工具；关闭提醒不等于回答、拒绝或批准。
6. 新候选 `scripts/observe-hook-v2.sh` + Python supervisor：launcher 不等待网关，stdout/stderr 分离，输入上限 64 KiB，监督进程总期限 5 秒，异常杀死独立子进程组。旧全局 hook 仍指向原入口，**没有偷偷激活候选**。运行依赖 Python 3；缺失时失去观察，不输出裁决。

### 11.3 启用候选与前置门禁

验证后追加而不覆盖其他 hooks：Claude `Notification` matcher 为 `permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input`；Codex `PreToolUse/PostToolUse` matcher 为 `^request_user_input$`。command 指向经过验证的 v2 launcher 与对应 adapter，使用当前宿主既有 `.env`、host/instance identity；两者均配置原生 `async: true`，不设 asyncRewake，不修改 notify 链、approval policy 或 permission mode。Codex hook 内容变动后的信任机制必须按官方流程核验，不能伪造 trusted hash。

TUI notifications 的 `plan-mode-prompt` 仅是原机补强：目前未设置时不擅自用自定义列表替换默认行为。若用户已有过滤列表，合并所需类型而非覆盖。后台推送沿用既有用户开关，不静默索取或开启系统权限。

**发布前仍需 A0 原生 UI 对照与故障矩阵。** 本地 launcher 故障测试不是实际 Claude/Codex UI 无干扰证明，因此本次不把新 hook 安装进正在使用的全局配置，不更新生产 dist 或重启常驻 Gateway；此为 §8 既定验收门禁，不是重新索取已授权的代码修改许可。下一阶段依次：隔离原生会话验证 → 启用单来源灰度 → 一个真实强端前后台/锁屏验证 → 逐端扩大。

### 11.4 证据与未完成

本轮 `pnpm test`：80 个文件、1458 项通过（含新增故障用例）；`pnpm test:browser`：62 项通过；typecheck、E2E、隔离 TypeScript 编译通过。lint 首轮一个未使用参数错误已修复，复跑通过。Apple iOS Simulator 构建、Android core 单元测试及 companion/display debug 构建通过。日志与具体命令见 [实施记录](../review/2026-09-24-native-first-attention-implementation.md)。浏览器测试与默认测试有覆盖重叠，不相加为独立覆盖数。

未完成：真实 Agent 弹窗延迟/故障探针、全局 hook 信任和加载证明、原生前台实际操作、系统推送后台/锁屏真机、Harmony/Linux/嵌入式主动弹卡、统一通知去重与诊断页。Apple/Android 此次只有构建证据，不冒充 UI/真机通过。官方 Remote URL 自动登记、Anyvia 原生答复、主设备优先设置均未实现；保持 B/C 关闭。普通 `pnpm build` 会覆写当前 hooks 使用的 dist，因此本次用独立 outDir 编译，未运行发行打包全门禁；不宣称发布通过或问题已在线修复。


## 12. 2026-09-24 第二次全来源覆盖审查（未发布候选）

结论：13 个来源可出现在任务中，不等于 13 个来源的所有 HITL 已打通。观察提醒与原生答复仍是两条独立能力。本轮补齐可按公开事件合同实现的解析器和状态保护；不得把剩余不明确事件映射为“已支持”。

| 来源 | 当前候选可识别的人工介入事件 | 实际边界 |
| --- | --- | --- |
| Claude Code | PermissionRequest、四种等待 Notification、AskUserQuestion、ExitPlanMode、Elicitation/Result | 原生安装/提示不阻塞验证未完成；无 ID 提醒无法精确关联结束 |
| Codex | PermissionRequest、request_user_input 前/后/失败 | CLI 和 Desktop 分开验收；无任意审批/提问全覆盖保证 |
| Kimi | 官方 snake_case hooks 的权限、AskUserQuestion、ExitPlanMode；旧 Claude 包装另有 adapter | hooks 未安装；缺少请求 ID 时按匿名观察处理 |
| GLM | 仅 Claude 包装实例的上述事件 | 官方 ZCode 仍为会话扫描，不能继承包装实例能力 |
| CodeBuddy | CLI 兼容 hooks：权限、Notification、提问、计划、Elicitation | Beta 与版本差异；事件实际触发尚未验证 |
| Qoder | CLI 兼容 hooks：权限、Notification、提问、计划 | IDE 与 CLI 分开；SDK user-input 不证明现有 CLI 捕获 |
| Qwen | 权限、Notification、ask_user_question、exit_plan_mode | 使用 Qwen 工具名；逐宿主配置未启用 |
| OpenCode | permission.asked/replied、question.asked/replied/rejected | 事件解析器已实现；仍需同一运行时事件订阅/插件 |
| Cursor | 生命周期 | 原生 askQuestion/审批未接入；ACP 是后续正规入口 |
| Grok | 会话扫描 | 官方 camelCase hook 不能套用 Claude；计划审批/通知子类型合同待补 |
| DSH | 会话扫描 | 插件桥接运行时不同，等待事件合同待核实 |
| WorkBuddy | 明确等待状态降级观察 | 无请求级事件；不再用 wait/approv/block/need 子串猜测 |
| Devin | 本地 CLI 会话/进程 | 不把云 API 能力套到本地 CLI |

`octo observe capabilities` 可输出相同来源能力，`installed=unknown`、`native_verified=false`、`remote_reply=false` 是有意保留的真实状态。不是运行时自动探测结果。新增 adapter 都是观察器，未增加答复或权限裁决。

状态修复：精确请求有独立 ID，OpenCode question 与 permission 同 ID 不冲突；结束先到保留 tombstone，失败进入 outcome_unknown；SessionEnd 以时间水位使已观察请求失效而不标为已回答；网络等待期间再次核对 outbox，跳过已结束的后续排队提醒；并行问题未结束时普通 running 不覆盖需要处理状态。匿名通知只短时合并（30 秒），无法保证每题精确投递；不要由全局 Stop/UserPromptSubmit 推断所有请求已回答。历史事项仍是带时间的观察记录，关闭事项不发送原生答复。

扫描修复：Kimi/GLM 的 Claude 包装日志使用已有 AskUserQuestion 识别；等待状态保留文件真实观测时间，不再由扫描不断刷新为新问题。扫描仍是有限日志窗口的降级观测，不能代替原生事件流，也不能保证每道并行题生成独立事项。

### 公开合同依据

- [Claude hooks](https://code.claude.com/docs/en/hooks)：Notification、Elicitation、工具生命周期，默认保持原生控制权。
- [Kimi hooks](https://www.kimi.com/code/docs/en/kimi-code-cli/customization/hooks.html)、[Kimi tools](https://www.kimi.com/code/docs/en/kimi-code-cli/reference/tools.html)：官方事件字段与工具名。
- [Qwen hooks](https://qwenlm.github.io/qwen-code-docs/en/users/features/hooks/)、[Qoder hooks](https://docs.qoder.com/cli/hooks)、[CodeBuddy hooks](https://www.codebuddy.ai/docs/cli/hooks)：各自事件合同与版本边界。
- [OpenCode plugins](https://opencode.ai/docs/plugins/)、[question schema](https://github.com/anomalyco/opencode/blob/dev/packages/schema/src/v1/question.ts)、[permission schema](https://github.com/anomalyco/opencode/blob/dev/packages/schema/src/v1/permission.ts)：按 request ID 关联事件，发布前锁定目标版本。
- [Grok hooks](https://docs.x.ai/build/features/hooks)、[Grok plan mode](https://docs.x.ai/build/features/plan-mode)、[Cursor ACP](https://prod.cursor.com/docs/cli/acp)：不能借用另一宿主的格式冒充支持。

### 尚未解决的完整性边界

来源适配、hook 安装、网关启用、前端消费、系统权限、锁屏后台送达、原生答复、主设备策略必须分别验收。本轮只推进适配和网关候选。缺失上游合同的四类来源和 Cursor 不伪造等待事件；远程交互走官方同一会话渠道。Web/Apple/Android 的前台候选沿用 §11；Harmony/Linux/嵌入式主动弹窗、系统推送与真实设备证据仍未完成。主设备独占有界等待默认关闭，不能以完善通知之名默认启用同步拦截。

## 13. 会话活动时间与 attention 组合候选（2026-10-01，未启用）

本轮授权终点为本地固定候选，供 A2 串行接续；不实施 B1 新协议，不安装全局配置、不部署、不重启日用网关、不操作真实设备、不 commit/push。**required gates 未全部通过，不能称为已验收或在线修复。** 当前主线源码权威已迁到 `apps/gateway/src`，根 `src` 为 facade。证据与精确候选身份见 [本轮记录](../../artifacts/session-activity-attention/2026-10-01/README.md)及同目录 `candidate-final.json`。

### 修改和归属

开工保留既有 dirty，包括 `session-scan.ts` 的 DSH 标题全量读取、`tests/session-scan.test.ts` 的 DSH v4 fixture、`gateway.ts` 的 quota 默认值和其他 quota/平台工作。本轮未取得这些切片的负责人记录；owner 后续明确允许保留既有切片，只修改独立逻辑。全部继承 diff 的新增/删除行均保留；不重做已有 Stop 修复，不修改 attention 状态机或新建通知协议。

临时 transcript 复现：真实活动已一小时前结束，只追加 custom-title/mode/last-prompt（包括元数据自己的 timestamp）就使 mtime 前移，扫描误报 running。修复以有时间戳的 Claude user/assistant/tool 记录、Codex response_item/执行 event_msg 计算活动时间；标题、模式、last-prompt、session_meta/turn_context 不作为执行活动。缺少窗口内可识别活动时间时显示 unknown，不凭 mtime 制造 running。mtime 仅用于发现/历史窗口。Claude 兼容包装 Kimi/GLM 沿用此解析。

扫描与 hook 使用同 source/instance/host/session 的持久水位：无真实活动时间或活动不晚于 hook 时，不覆盖不同的权威 hook 状态；真实新输入可以立即接管，不再被 Claude/Codex 旧 30 秒 bookkeeping 宽限挡住。其他来源保留原 30 秒规则。Stop 仍映射 idle。扫描不结束精确 attention 请求；重新输入也不证明正在等待的另一请求已经回答。

活动解析复用头 16 KiB + 尾 64 KiB 有界读取，不做全量 transcript 读取。新增 8 MiB transcript 回归核对实际 readSync 读取量不超过 160 KiB。若活动落在被跳过的中段，窗口可能只能得到旧活动或 unknown，这是降级扫描的完整性边界。既有 DSH dirty 的全量读取未改动，此处不声称所有来源均已消除该性能风险。

### 已验证和未验

- 6 文件、42 项定向回归通过；覆盖三类 metadata 误写、缺时间记录、Codex metadata、读取上限、旧 Stop 回归、精确请求关联/并行/重复/迟到、跨 session、无 ID 合并和不误清、重新输入、SQLite 关闭重开、SessionEnd 和迟到 pre。定向 lint 和隔离 build 通过。
- 编译制品实际进程探针：v2 shell launcher → Python supervisor → 编译 CLI → 临时 loopback HTTP Gateway → SQLite/Activity；重复提问只生成一条 Activity、重启保留、匹配 post 结束、metadata 不覆盖 Stop。单次 launcher 返回 17 ms，stdout/stderr 为空。这是 fixture hook 输入的真实进程链路，不是原生 UI/100 次 p95 或故障矩阵验收。探针首轮错误选择根 gateway facade、次轮误用明文匹配哈希 source_key；修正探针后第三次退出 0，失败日志保留，不算产品通过。
- Codex CLI：当前查询版本 0.153.3；当前本项目全局 hook 仍为旧 launcher，未配置原生 async 或 request_user_input matcher。未启用候选，也未验证真实提问 UI、信任/加载或原机故障矩阵。
- Codex Desktop：不从 CLI 版本推断 Desktop 内嵌 runtime。未获取该实际运行对象版本及候选加载证据，原生提问/清除/重新输入/重启链路 NOT_RUN。
- Claude：owner 表示账号不可用；本轮不尝试登录或真实模型调用。真实 Claude 链路 NOT_RUN，fixture 不替代。历史 §11 的全局配置快照不作为当前安装事实。
- required gates 的完整结果见记录：quota dirty 的 lint、typecheck、模块边界、E2E 失败，以及缺 avatar decoder 环境导致的测试/交付失败，均保留。未为门禁修改其他人的候选或安装全局环境；不得把 runner 自身退出 0 当作子检查全部成功。

### 配置差异与回滚

同目录 `codex-hooks-additions.json` / `claude-hooks-additions.json` 是未应用的合并片段：分别追加精确 request_user_input PreToolUse/PostToolUse/PostToolUseFailure（失败只转 unknown），及 Claude 四类等待 Notification。保留已有事件和其他插件的 hooks，不整文件覆盖。`/ABS_VERIFIED_INSTALL` 必须替换为通过原生门禁的持久制品根，不能指向未编译的源码或把临时路径当安装方案。环境需匹配目标 Gateway 的 OCTO_HOST/OCTO_PORT/OCTO_URL、来源凭据、OCTO_OBSERVE_HOST/INSTANCE，并具备 Node/Python 3；凭据不写入本记录/配置片段。CLI 本地 notifications 尚无自定义过滤列表，本轮不替换默认；已有过滤列表才合并 plan-mode-prompt 等所需类型。不改 approval_policy/permission mode，不伪造信任 hash。

原生加载、原机可操作性和 §8 故障/延迟矩阵未通过之前不应用上述片段。源码回滚用 `task-code.patch` 的 reverse-check 后逆向应用，仅撤销本轮代码/测试，不使用 git restore/reset 整文件，不删除库、pending intent、tombstone、历史 Activity 或其他 dirty。已在独立目录实测逆向应用，四个修改文件逐字节恢复到开工 dirty 状态，新测试被移除。实际工作区若继续变化需再次 reverse-check，冲突时停止，不强行覆盖。配置未应用，当前无配置回滚动作；未来回退只撤销本次新增条目，恢复本次确实替换的 command，保留其他 hooks 和通知设置。

B1 后续可参考 `modules/attention/application/service.ts` 的请求级幂等/物化/重试、`adapters/sqlite/attention.ts` 的事务 intent/tombstone/恢复、`modules/activity/application/service.ts:createInTransaction` 的 Activity+Event 创建，以及 `gateway.ts` 的提交后发布装配。attention outbox 是待处理观察的责任，不自动构成普通 Activity 的持久路由责任；B1 的来源隔离、受理查询和“Activity 已提交、路由前崩溃”的恢复须独立实现与验收。本轮没有更改 B1 协议。

2026-10-01 后续：B1 required-quota 轮已在隔离固定候选完整 gate 通过（1723 通过/2 既有跳过，含 A1/attention 定向 162/162），证据见 `artifacts/b1-provider/2026-10-01/required-quota/gate-v3.log`。
