# 多端待确认：现状根因、最小接入候选与 Pro 复核（09-24 增补）

日期：2026-09-24。范围：只读核查、运行态证据、配置/映射候选与研究裁决；**未改任何 hook/配置、未改产品源码、未部署、未 commit**。

> 后续裁决（2026-09-24）：本文保留研究时快照；§1 的“链路没坏/确定原因”和 §2 的全局 hook 数量已被后续核查限定、修正。最新当前事实、已实施候选与未验项目见 [canonical §11](2026-09-23-native-first-agent-attention.md#11-fable-增补裁决与首批实施2026-09-24)。本文原“未改源码”指研究阶段，不代表此后实施状态。

本文是 [Codex / Claude Code 多端待确认与交互方案（09-23 定稿）](2026-09-23-native-first-agent-attention.md) 的增补，不替代它。该方案已给出架构（观察与答复分离、三档主设备设置、A0→A1→B→C 阶段与必过验收），但把“现在各端为何不弹”留为“需运行态证据”，且未覆盖 Codex `request_user_input` 的 hook 可观测性。本文补这两段，并把用户本轮再次提出的四点要求逐条对回该方案。

标记：F = 官方文档或固定版本源码核实；L = 本机只读核实；I = 推论；R = 推荐；H = 待实测。

## 1. 结论

1. **提醒链路本身没坏，是“会触发提醒的事件”不再发生。**网关库里 `needs_attention` 最后一次到达：Claude Code 2026-09-16 06:32，Codex 2026-09-15 10:21；此后 8 天两者合计数千条 running/idle 观测，0 条 needs_attention。09-15/16 的 17 + 2 条当时正确生成 11 + 1 条“任务等待你处理”事项，说明 `bridgeAttention`→事项→广播这段可用。
2. 事件不再发生的三个确定原因（L）：
   - Claude 全局 `defaultMode = bypassPermissions`（09-14 备份已如此）：普通工具调用不产生 `PermissionRequest`，而 Gateway 只在 `PermissionRequest` 上挂了上报。
   - Claude 的 `AskUserQuestion`（bypass 模式下真正会等你的场景）**只发 `Notification`，且 `notification_type` 是 `permission_prompt`**（F，issue #74052，2.1.200 复现、09-13 closed not planned）；全局 `Notification` hook 没有 Gateway 上报。`claude-observer.ts` 早已支持该映射，只是没人调用。
   - Codex 全局 `approval_policy = "never"`（至少自 2026-08-10 备份起）：从不弹审批，`PermissionRequest` hook 从不触发；Codex 的 `request_user_input` 提问没有专门事件，现有映射把所有 `pretooluse` 都记为 running。
3. 用户四点要求在 09-23 方案里的落点：
   - “各端要弹” → A1。本文 §3 给出**不阻塞原机的最小接入候选**（配置 + 两处映射改动），作为 A0/A1 第一步。
   - “原始设备绝对不能被阻塞” → §4“Observer 无决策输出”、§9 不采用捷径。上次事故（PreToolUse/AskUserQuestion 代答）明确禁止；本文 §3 的 PreToolUse 只观察、不裁决、不等待。
   - “能直接交互最好，去特定设备也行” → 官方 Remote Control（Claude，终端与手机同时可答，F）/ ChatGPT Remote（Codex，桌面 app 配对，F）先交付；自有作答按 B 走。Pro 新增的“同一 Codex 运行时多客户端作答”列为 P3（§4）。
   - “主设备优先、超时回落，做成设置” → 09-23 §6 三档。本文 §5 补充“同步 PermissionRequest hook 有界等待”的实现形态、真实代价与文案；结论仍是 P5、默认关闭。

## 2. 运行态证据（L，2026-09-24 只读查询 `data/octoooo.sqlite`）

| 来源 | status | 条数 | 首次 | 最后 |
|---|---|---|---|---|
| claude-code | needs_attention | 17 | 2026-09-15 00:35 | **2026-09-16 06:32** |
| claude-code | running / idle / completed / unknown | 2216 / 3152 / 318 / 1081 | 09-14 | 2026-09-23 16:29 |
| codex | needs_attention | 2 | 2026-09-15 10:21 | **2026-09-15 10:21** |
| codex | running / idle / completed | 3956 / 2419 / 314 | 09-14 | 2026-09-23 16:29 |
| cursor | needs_attention | 0 | — | — |

`activities`：`Claude Code 任务等待你处理` 11 条（09-15 06:52 → 09-16 06:20），`Codex 任务等待你处理` 1 条（09-15 10:21），之后无新增。多来源同秒批量出现的 running/idle 来自会话扫描，不是 hook。

hook 侧现状（L）：

- `~/.claude/settings.json`：`PermissionRequest` 有 Gateway 上报（`async: true`, timeout 5）与状态岛桥接（timeout 86400，实测 84 ms 返回、stdout 空、exit 0）；`Notification` 无 Gateway 上报；`PreToolUse/AskUserQuestion` 只有用量记录。全局只挂了 `PermissionRequest` 与 `SessionEnd` 两个事件上报，`UserPromptSubmit/Stop/StopFailure` 未挂。
- `~/.codex/hooks.json`：`PermissionRequest/UserPromptSubmit/Stop/SessionEnd` 经 `scripts/observe-hook.sh` 读 stdin 后后台 node 上报（stdout/stderr 已重定向 `/dev/null`，不持有宿主管道）、立即 exit 0；`hooks.state` 已 trusted。`OCTO_OBSERVE_DIAG` 指向的诊断文件不存在：Codex hook 自 09-14 配置后**可能从未触发**，或诊断写入失败（H，两者本文不能区分）。
- `~/.codex/config.toml`：`approval_policy = "never"`，`approvals_reviewer = "user"`，`notify` 已被桌面 computer-use 客户端接管（`turn-ended`，链式转发用量脚本），`[tui]` 无 `notifications`。

## 3. 最小接入候选（R，未应用；对应 09-23 方案 A0→A1 第一步；经 Pro 第 1 轮修订）

原则：全部 hook 保持“读完 stdin、后台上报、立即 exit 0、stdout 空、不返回任何决策字段”。不改 permission mode，不改 `approval_policy`（Pro 与本文一致：观察能力不应悄悄改变执行安全策略）。

### 3.1 Claude Code

配置（全局 `~/.claude/settings.json`，追加；命令同现有 `observe claude-hook`）：

- `Notification` matcher `permission_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input`，`async: true`。
- `UserPromptSubmit`、`Stop`、`StopFailure` 各一条 `async: true` 上报（现映射已支持，只是没挂）。
- `idle_prompt` 若上报，映射为 idle，不建卡。

已知边界（F，2026-09-24 官方 hooks 文档原文）：

- `permission_prompt` 只在弹窗**等待约 6 秒且期间无键入**后触发，每次按键都会推迟；`elicitation_*`、`agent_needs_input` 同一 6 秒门槛。所以 Notification 镜像天然“迟约 6 秒”，且你在原机打字时不会来。要即时信号只能用 `PermissionRequest`，而它在 bypass 模式下基本不发生。
- `PermissionRequest` 输入**没有 `tool_use_id`**（只有 `tool_name`/`tool_input`/`prompt_id`…）；Notification 也无请求标识。因此 hook 观察到的 Claude 待处理卡片只能是“hook 观察到正在等待”类，不能与具体请求绑定，不能远端作答。
- `permission_prompt` 无法区分真权限弹窗与 AskUserQuestion；卡片文案用“Claude Code 需要你处理”，不断言是权限批准。
- `async: true` 的 hook 不能裁决（F），Claude 也不对其执行 `timeout`（F）：后台上报进程必须自带运行时限与资源上限，不能把配置里的 `timeout: 5` 当清理机制。`PermissionRequest` 上的 `async` 是否在 CLI/Desktop 都真正后台化，官方未给事件级保证（H），需 09-23 方案 A0 的时序探针（Pro 实验 A）。

### 3.2 Codex

配置：

```toml
[tui]
notifications = ["agent-turn-complete", "approval-requested", "plan-mode-prompt"]
```

F（rust-v0.153.3 `tui/src/chatwidget/notifications.rs`）：自定义列表按类型名精确匹配；`approval-requested` 同时覆盖审批与 MCP elicitation；`request_user_input` 在 TUI 里产生的是 `plan-mode-prompt`，漏写就会被过滤。这只是本机终端提示，不进 Gateway。

进 Gateway 的新入口（Pro 指出、本文核实为 F）：`RequestUserInputHandler` 实现 `CoreToolRuntime` 时只覆盖 `is_builtin_control_tool`，**没有**覆盖 `pre_tool_use_payload / post_tool_use_payload`，默认实现对 Function 工具生效；`registry.rs` 在调用 handler 前跑 PreToolUse、成功后跑 PostToolUse。因此：

- `~/.codex/hooks.json` 追加 `PreToolUse` 与 `PostToolUse`，matcher `^request_user_input$`，原生 `"async": true`（F，Codex 官方支持），纯观察。
- `src/adapters/agent-hooks.ts` 增加特例：`pretooluse` 且 `tool_name == request_user_input` → `needs_attention`（kind=question，仍属“hook 观察”类，记录 `tool_use_id`）；`posttooluse` 同一键（来源实例 + 会话 + `tool_use_id`，不是裸 id）→ 正常结束该观察；其余 `pretooluse` 仍为 running。F：`PostToolUse` 只在工具成功时运行，handler 可能因模式不支持/参数错误/取消而失败，所以**不能假定每个 pre 都有 post**——无 post 时由会话结束或过期转 `outcome_unknown`，不冒充已回答；两条异步上报不保证到达顺序，post 先到要保留终态阻止迟到的 pre 重建卡。H：实际 `tool_name` 字符串、hook 信任、取消/失败路径需 Pro 实验 C 实测；PreToolUse 只证明“工具即将调用”，不证明原生框已呈现。
- 根级 `notify` 保持原链不动（它只在回合结束触发，不能作为提问信号，F/I）。
- `approval_policy` 保持 `never` 时，Codex 侧仍没有权限审批事件；这是 owner 的安全策略选择，不因观察需求改动。

### 3.3 Gateway 侧两处必须同步的改动（否则只加 hook 仍不弹）

1. 映射：`claude-observer.ts` 补 `elicitation_dialog|elicitation_url_dialog|agent_needs_input → needs_attention`，`idle_prompt → idle`，`StopFailure` 已是 failed；`agent-hooks.ts` 补 `request_user_input` 特例。F：`agent_needs_input` 只覆盖 agent view 打开时的后台会话与 teammate 终端设置问题，不是前台 AskUserQuestion 的通用事件，不能据此宣称覆盖所有提问。Claude 观察卡在同会话后续活动到达后**退场**（“结果待确认”），这是观察卡的退场，不是把精确 InteractionRequest 标为已解决。
2. **不要用全局事件清卡**（Pro 否决了我最初的“UserPromptSubmit/PostToolUse/Stop 一到就清 needs_attention”）：并行任务 A 等批准时，任务 B 的 PostToolUse 不能清掉 A；UserPromptSubmit 可能是排队输入。只有能关联到同一请求的事件才能结束它（Codex 的 `tool_use_id` 可以；Claude 的 Notification 不能）。无关联证据时改为“状态待确认”，不宣称已处理。这与 09-23 方案 §5 “请求状态与来源状态正交”一致，需要专用 InteractionRequest 记录，不能只靠 `source_current` 的一个 status。
3. 09-23 方案 §2 已记的“观测提交后、事项创建前崩溃则不再提醒”的窗口，Pro 列为 P0：观察去重、请求/事项更新与提醒 Outbox 放同一 SQLite 事务（旁路消费者，不在原生关键路径）。

### 3.4 需要 owner 决定的两件事（不属于本文授权）

1. Claude 是否继续 `bypassPermissions`：保持则 Claude 侧“待确认”只有 AskUserQuestion/MCP 表单，§3.1 覆盖但有 6 秒门槛；改回 default 才有即时的 `PermissionRequest` 与 Remote Control 的手机批准。
2. Codex 是否离开 `never`：不离开就只有提问可观测（§3.2），没有审批可转发。

## 4. Codex 共享运行时：可直接作答的正规路线（Pro 新增，宿主核实为 F，列 P3）

F（rust-v0.153.3）：

- `app-server/src/outgoing_message.rs`：一次 server request 只生成一个 request id 和一个回调，可广播给多个连接；`replay_requests_to_connection_for_thread` 把线程未决请求重放给新连接（同 id）；`notify_client_response` 用 `remove_entry` 取走回调，**先到者生效，后到只记 warn**。错误响应、取消同样消费回调——所以“只读客户端”对 server request 自动回 `-32601`/拒绝，会先于本机用户吃掉请求。现有 `codex-read-transport.ts` 正是对带 id 的请求发 -32601（09-23 方案 §2 已记为风险），**必须改为不回复**再接到任何共享线程。
- `tui/src/lib.rs::app_server_target_for_launch`：TUI 只有在“允许隐式复用本地 daemon 且默认 socket 存在”时才连 LocalDaemon，否则 Embedded；本机当前 TUI 属于哪种未验证（H）。同一 thread id/同一历史文件 ≠ 同一个仍在执行的运行时；第二个 app-server 从磁盘恢复同名线程不等于接管第一个的待批准请求。
- TUI 对部分无法呈现的 MCP 表单/URL 请求会主动 `Decline`：多客户端能力必须按请求类型分别验收。

F（第 3 轮复核，宿主抽查 `current_time.rs`/`attestation.rs`/`connection_closed` 核实）：普通审批/问答只有一个共享回调，observer 沉默不会形成“等所有客户端”的屏障，也不拖住本机 TUI；但 (a) `connection_closed` 只清该连接的客户端请求上下文，不清 server-request 回调——只剩 observer 时未答请求持续待决，observer 掉线/退订不等于取消，Gateway 只能显示“无法确认是否仍待处理”，不得发取消或伪造答复；(b) `features.current_time_reminder.clock_source = external` 的线程要求恰好一个订阅者，两个直接报错、只剩不回复的 observer 则等 10 s 超时，实验 D 必须排除或另行处理，不得擅改宿主配置规避；(c) `attestation.rs` 会向声明了 attestation 能力的订阅连接定向发请求（100 ms 超时），observer 不得声明该能力。observer 的“收到但不消费”做法：在消息分流层识别 server request，复制到独立有界观察队列后立即继续读连接，不进客户端框架的默认作答处理器，不发 result/error/空对象/拒绝/取消；队列满允许丢观察并记缺口。

I：Gateway 协议客户端要有两种明确状态——observer（接收并镜像，对**所有** server request 不作协议级答复，不只是未知方法）与 authorized responder（认证 + 请求绑定 + 状态校验后提交一次）。本机 TUI 直接连宿主作答，**不经过** Gateway 的数据库/锁/队列，否则只是把 hook 阻塞换成网关阻塞。验收按 Pro 实验 D（本机先答/远端先答/相反答案/后加入重放/断线背压/未知请求不回复/取消/重启新 epoch/MCP 表单）。

## 5. 主设备设置：实现形态、代价与文案（对 09-23 方案 §6 第三档的补充，P5）

F：Claude `PermissionRequest` hook 在弹窗显示**之前**同步运行；返回 `decision: allow|deny` 则不弹；exit 0 无输出或超时则弹原生框；`exit 2` 无效；默认 timeout 600 s。Codex `PermissionRequest` 同样可 allow/deny/不裁决，但 `updatedInput/updatedPermissions/interrupt` 都 fail closed，官方示例用 `statusMessage`。

形态：`approval.mode = local-only(默认) | primary-device`；`primary_device_id`；`primary_timeout_s`（可配置，先用较短值验证，不预设 45 s 为默认）；presence 跳过（macOS `CGEventSource.secondsSinceLastEventType`、tmux `client_activity` 等只用于**缩短/跳过**远端等待，任何 presence 结果都不得自动 allow；自建 presence 文件要有 TTL 与权限检查）。期限是从 hook 启动起算的端到端绝对期限，重连/心跳不重置；Gateway 的回答截止早于 hook 退出期限。两个宿主各自独立序列化适配器，降级统一为“无输出 exit 0”，不共用一个 decision JSON。

真实代价（Pro 纠正了我“最多延迟几十秒”的说法）：远端在等待期内成功裁决时，**原机弹窗根本不会出现**；等待期内原机看不到、不能抢答。设置文案必须写明：

> 等待期间本机原生弹窗可能尚未显示。指定设备成功处理后，本机弹窗可能不再出现。连接失败或等待到期后，交回宿主正常处理；不会自动批准。

本机等待期提示不走 hook 的 stdout（`message/interrupt` 是拒绝语义，`systemMessage` 不是进度通道）；用独立菜单栏/系统通知显示“正在等待 iPhone”并提供“转回本机”——经本地 IPC 撤销远端资格、让 hook 无裁决退出，不注入按键、不抢 stdin。

不可回避的确认缺口：Gateway 已存 allow → hook 写出 allow → 进程崩溃，Gateway 无法确认宿主是否消费了 stdout。选择“最多一次远端交付 + 不确定状态 + 人工核验”，不自动重发 allow；重启后不凭库里旧 allow 重新交付。首版不开放 Always approve / acceptForSession / updatedPermissions / 离线或已读自动批准。

AskUserQuestion 没有同步决策事件，**不能**用 PreToolUse 代答（上次事故）；只镜像 + 引导 Remote Control。

## 6. 安全边界要点（Pro 第 1 轮，宿主采纳）

- 锁屏/弱端最小披露，但**批准页必须足够披露**：命令/参数、cwd、权限提升范围、文件与网络目标；只给“需要确认一个操作”却放批准按钮是盲批。脱敏只隐藏真正的秘密值并告知隐藏了什么；隐藏影响判断就不提供批准。转义终端控制序列/HTML/双向控制字符。
- `approval:respond` 绑定设备、宿主、项目与操作类别，与 `reply:create` 分离；语音查询的“确认执行”按钮不复用于宿主权限批准。答复绑定请求 nonce、epoch、版本、内容摘要、设备身份、有效期；撤权后未用按钮失效；高风险批准要求设备解锁/重认证；禁止 GET 链接批准；ntfy topic 名不是身份认证；飞书回调不能只信 payload 里的 device_id。
- “deny 不需要主设备特权”撤回：其他设备的拒绝是中断权限，需单独定义取消权限。
- 审批脚本、配置、授权库、凭证置于 agent 不可随意修改的信任边界内，否则 agent 可改 hook/scope/主设备绕过人工确认。

## 7. 业界做法核对（F/H，2026-09-24 网页核实，含 Pro 补充）

| 做法 | 机制 | 原机是否受阻 | 备注 |
|---|---|---|---|
| Claude Code Remote Control（官方） | 终端与 claude.ai/手机同时接会话；权限弹窗与 AskUserQuestion 转发并保持打开；`/config` 可开“Push when actions required” | 否 | issue #52084（Linux）closed not planned，需真机验证；每会话 URL 无公开获取接口（U），只能用宿主显示的 URL 或显式登记 |
| Codex ChatGPT Remote（官方） | ChatGPT 桌面 app 配对手机；可批准、答问 | 否 | 文档称不能从 CLI 发起；CLI 0.153 `codex remote-control` 为实验性，分开标注 |
| JetBrains Junie `/remote`、Amp Cross-Client Access、OpenCode TUI/server 分离 | 同一运行时、多个交互表面 | 否 | 冲突仲裁语义官方未写明（U）；OpenCode 架构最接近 Anyvia adapter |
| Gemini CLI Notification `ToolPermission`、Cursor hooks permission 返回 | 观察/裁决事件 | — | 适合镜像适配；Cursor Cloud Agent 是另一执行环境 |
| claude-remote-approver / Claude Push（社区） | 同步 `PermissionRequest` + ntfy action buttons，默认 120 s 后回落本地弹窗，含 Always Approve | **是（等待期）** | 即 §5 形态；回落示例用自造的 `ask`，须改为宿主认可的“不裁决” |
| Remodex / Happy / Omnara | 自连 app-server、包装 CLI 进程、托管执行平台 | 视实现 | 属自有受控会话路线，不证明既有 CLI 弹窗不变 |
| ACP permission request、MCP elicitation、ntfy action buttons | 结构化请求模型 / 表单与敏感流程分离 / 传输与导航 | — | 可直接借鉴为内部数据模型、表单语义、通知传输；都不是批准权威或多客户端仲裁 |

反模式（明确不做）：阻塞 hook 冒充镜像、以绕过审批替代远程审批、屏幕解析后自动按键、共享历史冒充共享运行时、未知请求自动拒绝、凭锁屏摘要盲批、数据库记录成功冒充宿主执行成功、`tmux send-keys y`。

## 8. 实施顺序（宿主采纳 Pro 版本，与 09-23 方案 A0/A1/B/C 对应）

| 优先级 | 内容 | 放行标准 |
|---|---|---|
| P0（A0） | 观察链路无干扰证明（实验 A/B/C）、观察-事项-Outbox 同事务、去掉全局事件清卡 | Gateway 停止、库锁、网络故障、辅助进程挂死时原机仍可完成原生操作；做不到就禁用该 hook |
| P1（A1） | §3 的 Claude Notification + Codex `request_user_input` 纯观察 + 通知配置 + 两处映射 | 权限、问题、MCP、闲置分别验证；原生不等 Gateway；同一请求不刷多卡 |
| P2 | 官方 Remote Control / ChatGPT Remote 导航（卡片放会话 URL/二维码，分开标注官方与实验性） | 本地先答、远端先答、离线恢复实测；URL 属正确会话 |
| P3（B） | Codex 共享运行时协议客户端（§4） | 实验 D 全部通过；按请求类型开放 |
| P4（B） | Anyvia 富设备一次性原生作答 | 请求详情足够审阅、强身份、即时撤权、版本绑定、单次提交、真实终态；弱端仅导航 |
| P5（C） | 显式开启的主设备阻塞 hook（§5） | 用户理解原生框可能不出现；端到端上限、转回本机入口、失败无裁决；不支持的宿主不开 |

最可能再次“吃掉原始设备”的五点（Pro，宿主同意）：观察 hook 名义后台实际同步或继承管道；跨宿主共用裁决对象误发 allow/interrupt；只读协议客户端自动回错误/拒绝先消费共享请求；为一致性把本机回答也接进 Gateway 事务/锁；远端裁决后本机弹窗被省略却仍宣称“原生弹窗绝不隐藏”。

## 9. 研究闭环

传输：Oracle 浏览器模式，账号 a，ChatGPT Project `Octoooo`；只发送脱敏 brief 与本机现状快照（`host-facts.md`），未发送仓库源码、日志或凭据。研究目录 `/Users/wangyixiao/.octoworkflow/local/research/2026-09-24-remote-approval/`。

第 1 轮（`remote approval design r1`，Pro 与 gpt-6-pro 证据 verified，思考 ~20 min，答复 48.7 KB，sha256 `cf0412f0…90c0`）宿主裁决：

| Pro 意见 | 裁决 | 依据 |
|---|---|---|
| Codex `request_user_input` 走通用 PreToolUse/PostToolUse | 采纳 | 宿主复核 0.153.3 `request_user_input.rs`/`registry.rs`，handler 未覆盖 payload |
| `[tui].notifications` 需含 `plan-mode-prompt` | 采纳 | 宿主复核 `chatwidget/notifications.rs` |
| 根级 `notify` 只在回合结束触发，不能当提问信号 | 采纳 | 与本文 F 一致 |
| app-server 请求广播、先消费回调生效；只读客户端不得自动回错/拒绝 | 采纳，列 P3 与 P0 隐患 | 宿主复核 `outgoing_message.rs`；现有 read-transport 发 -32601 需改 |
| TUI 不一定连共享 daemon | 采纳为 H | 宿主复核 `app_server_target_for_launch` |
| Claude `PermissionRequest` 无 `tool_use_id`；`permission_prompt` 有 6 秒门槛；async 不能裁决且不受 timeout | 采纳 | 宿主抓取官方 hooks.md 原文核对 |
| “全局事件到达即清卡”不通过 | 采纳 | 并行请求反例成立 |
| “deny 不需主设备特权”撤回；批准页不得最小披露 | 采纳 | 安全推理成立 |
| 主设备模式“原机弹窗可能根本不出现”的文案 | 采纳 | hook 语义决定 |
| 观察 hook 子进程继承管道风险 | 部分采纳 | 本机脚本已重定向 stdout/stderr（L）；仍纳入 A0 探针 |
| 不为制造事件而改 `bypassPermissions`/`never` | 采纳 | 与本文 §3.4 一致，由 owner 决定 |
| 业界对照与三类可采用模式 | 采纳进 §7 | 来源链接已在答复中 |

第 2 轮：`--followup` 在 Oracle 0.21.1 浏览器模式不可用（未提交、不计次）。第 3 轮以新对话发送自包含差异 brief 复核 §3–§5 与“observer 不回复是否导致请求挂起”问题；结果见 §10。

## 10. Pro 第 3 轮（差异复核）

`remote approval design r3`（新对话，Pro 与 gpt-6-pro 证据 verified，答复 8.9 KB，sha256 `7300a2f2…a1b8`）。Pro 明确“当前不能写无剩余实质问题”，指出三处需补条款，宿主已核对并全部补入正文：

| Pro 意见 | 裁决 | 落点 |
|---|---|---|
| Claude 新增 Notification 必须同步补映射；`agent_needs_input` 覆盖范围有限；观察卡退场 ≠ 请求已解决 | 采纳（F 官方文档） | §3.3-1 |
| Codex `PostToolUse` 只在成功时运行，pre 不一定有 post；异步乱序；匹配键含实例/会话 | 采纳（F `registry.rs`） | §3.2 |
| `[tui].notifications` 只是原机通知补强，不是 Gateway 通道 | 采纳 | §3.2 已如此表述 |
| observer 对所有 server request 不作答；只剩 observer 时请求持续待决；external clock 单订阅者约束；attestation 定向请求 | 采纳（宿主抽查 `outgoing_message.rs::connection_closed`、`current_time.rs` 10 s、`attestation.rs` 100 ms 均吻合） | §4 |
| 第 3、4 项（卡片三分法/状态机、P5 默认关闭）无新增实质问题 | 记录 | — |

Pro 提交合计 2 次（r1、r3；r2 未提交不计），额度内无第三次；本文按第 3 轮意见修订后**未再复核**，状态“已修改未复核”，剩余项均为实施期验证条款而非设计分歧。研究闭环文件：研究目录 `decision.md`。
