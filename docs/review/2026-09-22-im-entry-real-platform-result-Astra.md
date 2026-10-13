# Anyvia 飞书真实平台配置与验收结果（Astra）

> 2026-09-23 最新：[stdio 受控实例及原生查询兼容修复](2026-09-23-im-entry-owned-runtime-result-Astra.md)已实施，最终 gate 1353 默认 / 48 Chromium exit 0。手机截图已确认部分消息呈现。模型尝试累计 1/2，首轮未取得完成结果；总上限增至 3 的询问尚待答复。旧文 0/2 和未实施隔离方案均为历史状态。后续先读最新结果与私有 model-budget.json，不重复消费或重置额度。

2026-09-22。当前宿主直接操作和核验，不是独立角色验收。唯一总体方案仍为 [融合终稿](2026-09-22-im-entry-consolidated-final-Astra.md)。

## 结论

正式企业自建应用 Anyvia 已创建并发布，范围限定为应用所有者本人。真实桌面飞书私聊的配对、空授权查询、精确事项授权、订阅提醒、read/dismiss、撤权拒绝及正常重启不重发已经观察到。不是全量 C1/C2 故障验收，更不是完整 C3 或日常 AI 控制交付。

原生安全探针发现具体阻塞：安装版本 `codex-cli 0.153.3` 的同一本机 WebSocket 实例允许第二个连接对第一个连接创建的会话成功调用 `thread/settings/update`。仅检查 PID、出生时间和 loopback 监听不能证明唯一写入者。没有生成放行 receipt，没有调用模型，没有为得到成功结果而绕过门禁。

用户已授权隔离实例最多 2 次真实模型调用，使用当前默认模型；已读取配置为 `gpt-6-astra`、`medium`、普通速度。**已用 0/2**，授权持续有效，后续不得再次索要相同授权或重置累计额度。该次数上限不是金额或 token 硬预算。

## 已完成的平台操作

| 项目 | 实际状态 |
|---|---|
| 应用 | Anyvia，`cli_aa382758f738dbc9`；企业 Octoooo；正式应用，不另建一次性测试 app |
| 发布 | 0.1.0，已发布、审核通过；仅汪义骁可用，未开放全员或外部用户 |
| 能力 | 机器人；长连接事件 `im.message.receive_v1` |
| 权限 | 仅 `im:message.p2p_msg:readonly`、`im:message:send_as_bot`；用户已明确确认 |
| 凭据 | `/Users/wangyixiao/.config/anyvia/feishu.env`；目录 0700、文件 0600；不进入仓库、聊天或报告正文 |
| 身份取得 | 已登录桌面飞书向 Anyvia 发一次性随机文本；有限时、仅匹配该文本的临时 SDK 接收器保存精确 app/tenant/open_id/p2p chat_id；没有通配受众、通讯录权限或业务动作 |
| 唯一消费者 | 临时身份接收器退出后才启动 Gateway；没有同时运行两个飞书消费者 |

[平台发布记录](https://open.feishu.cn/app/cli_aa382758f738dbc9/version/7688378601238154203)。测试后继续保留同一个正式应用及已有最小权限。

## 实际运行与证据

私有运行目录：`/Users/wangyixiao/.config/anyvia/feishu-validation-20260922/`。Gateway 仅监听 `127.0.0.1:63789`，独立数据库、独立随机 owner/source 凭据、`OCTO_SESSION_SCAN=false`，未载入真实项目、私人任务、用量或模型凭据。未替换现网。

| 验收项 | 实际观察与边界 |
|---|---|
| 配对 | `/pair` 入库并收到平台 message_id；桌面客户端实际显示原消息回复及配对码；owner API 批准空 QueryGrant |
| 空授权 | 已存在合成事项 A 时，`/unread` 不显示它；`/tasks`、`/attention`、`/usage` 均显示授权范围内无记录。后三者未导入正例任务/用量，因此只证明该次空结果，不能单独证明所有真实源隔离 |
| 精确授权 | 仅授予 A 的 activity_id 后，`/unread` 显示对应 ID；标题被弱认证投影为“有敏感事项”，这是既有隐私策略，不是正文丢失 |
| 订阅 | `/subscribe on` 后，将查询范围限于隔离库的合成 webhook 来源，创建 B；客户端收到带 B ID 的主动提醒；未回补 A 的历史通知 |
| 明确处理 | `/read B` 后数据库为 read；`/dismiss B` 后为 dismissed；两次均有真实原消息回复。收到提醒自身不等于已读 |
| 重启 | 保存 11 条 done inbox、12 条 confirmed outbox 后正常关闭 Gateway；同库重启恢复 connected、active binding、subscribed；出站记录的 ID/anchor/remote/state/reason 全部一致，没有新增出站或重发 |
| 重启后查询 | 新 `/unread` 产生新的真实回复；历史范围仍受 include_history=false 约束 |
| 撤权 | `/subscribe off` 后 owner 撤销 binding；新的 `/unread` 和 `/read A` 均回复“尚未绑定或授权已失效”；A 仍为 unread，未因旧 ID 被改写 |
| 原生负例 | `/new synthetic` 因缺正文被拒绝；`/steer synthetic` 因请求不存在/不可见被拒绝。这两项不是对合法项目的真实控制门禁验收，不能冒充该证据 |
| 收尾 | 最终 15 条 done inbox、16 条 confirmed outbox、0 unknown、0 trial；binding revoked、订阅关闭、渠道 disabled；Gateway 和两个原生探针均已退出，相关端口无监听 |

SDK confirmed 表示平台返回有效 message_id；客户端显示另外经 UI 核对。这里没有将平台受理等同于手机已读。UI 由代理在用户已登录的桌面 Feishu 中操作，不宣称用户亲自操作或手机实测。

首次 Gateway 启动因隔离目录缺 `devices.yaml` 失败、exit 1；复制仓库现有 inventory 后第二次启动成功。这是准备错误，已保留失败记录，没有计为通过或改动产品源码。正常退出和重启验收的 runner 均 exit 0。

## 原生零调用探针

两次探针均使用新建私有 HOME/CODEX_HOME 和空项目，不复制登录凭据，不调用 `turn/start`，模型调用均为零。显式配置只读、never、web_search disabled，并关闭 apps/plugins/remote_plugin/shell_tool/unified_exec/hooks/multi_agent/code_mode/code_mode_host；`--strict-config` 启动及 `config/read` 成功，返回 MCP 和插件配置空集合。

1. 第一条连接创建空 thread，收到 `readOnly` / `never` 新建回执；第二条连接成功 initialize。第二条连接的 resume 失败，原因是空 thread 尚无持久 rollout，**不是权限拒绝**，也不能据此判断排他成立。
2. 第二次探针对新空 thread，从第二条连接调用 `thread/settings/update` 将 effort 改为 low，返回 `{result:{}}`，证明该设置写入没有被连接身份阻止。没有更改模型、放宽沙箱或启动 turn。随后 resume 仍因无 rollout 失败。

该实验直接推翻“配置了单个端口且知道 PID 就足以证明独占写入”的假设；并不声称已复现恶意模型执行。配置的关闭值也不等于已经证明所有运行期工具及网络边界。官方 [App Server 文档](https://learn.chatgpt.com/docs/app-server) 描述会话和逐轮设置接口；本次裁决以安装版本实际响应为准。

下一步需要在现有工程中落地受控 runtime：优先评估私有 stdio/Unix 通道，或有受控凭据与唯一 writer 约束的代理；必须阻止未授权第二连接修改同一线程，并在派发时固定有效策略和工具边界。不能只在适配器填 `externalTools=disabled`、只加 PID 检查、只改 receipt 布尔值或把 loopback 当认证。选择实现前对照现有 canonical 的控制生命周期，避免临时脚本成为产品的第二条派发路径。

## 未完成与用户操作

- 平台真实重投、落库失败不 ACK、429、发送后回执丢失及 unknown 恢复没有在真实平台制造或观察；原有 fixture 证据继续单列，真实验收不得将这些条件写为 true。
- 任务/用量正例、长中文分页、原锚点删除、手机呈现、真实模型精确 turn 和原消息结果闭环未验。完整 C3 续问/adopt/resume/steer 仍关闭。
- 平台 ID、Secret、本机端口、隔离目录及模型额度已经取得，不再要求用户手工提供同样信息。账号目前已登录，无需重新扫码。
- 用户可在手机飞书搜索 Anyvia，打开与其私聊，核对 23:31–23:35 的配对回复、合成事项提醒和撤权提示是否正常显示。现在渠道已停用，勿把再发命令无回复理解为发送失败。手机实测结论须由用户提供或在已授权手机工具可用时取得。
- 原生阻塞属于工程实现，不是要求用户手工修改权限。应在当前任务继续该受控 runtime 子目标，不必重建飞书应用。若换任务，使用已更新的[交接 Prompt](2026-09-22-im-entry-REAL-ACCEPTANCE-PROMPT-Astra.md)。

## 证据保留与验证口径

脱敏摘要：`artifacts/im-entry-real-20260922/summary.json`。其记录私有证据路径和 SHA256；精确 tenant/actor/chat、收发 ID 对照及数据库留在私有运行目录，不复制到公开文档。

关键私有文件：`identity.json`、`api-evidence.jsonl`、`before-restart.json`、`restart-proof.json`、`final-proof.json`、`native-boundary-2/proof.json`，以及各 runner summary/log。`gateway.env` 含凭据，不打印；`model-budget.json` 保存 0/2 累计状态。

本轮没有改生产代码、没有重跑完整 gate；历史 1347 默认测试 / 48 Chromium 仍只是对应候选的既有结果，本轮新增的是上述真实平台和零调用运行证据。没有 commit/push，未安装常驻服务，未替换生产 Gateway。后续源码改变须重跑相关测试与完整 required gate。
