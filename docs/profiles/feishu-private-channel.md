# 飞书私聊文字入口：合同与运行手册（候选 v1）

> 2026-09-27 核对：最新历史实测以 [09-23 owned-runtime 结果](../review/2026-09-23-im-entry-owned-runtime-result-Astra.md) 为准：受限新会话、手机显示、中文分页及撤权已有该轮证据；下文“仍缺凭据/未执行”是早期阶段记录，不应重新要求收集。常驻部署、完整 C3 续问/steer 仍未放行。本次仅整合和软件回归，未重新调用真实飞书或模型。

> 2026-09-23 07:36 补验：手机完成回复已由本人确认；合成任务 5+1 中文分页、空授权与分项撤权、合成用量查询通过真实私聊。临时渠道已关闭；完整平台故障矩阵和常驻服务仍未验收。详见现有 Astra 结果。

> 2026-09-23 当前：[最终续推结果](../review/2026-09-23-im-entry-owned-runtime-result-Astra.md)。真实飞书 `/new` 原消息结果闭环、一次性额度拒绝、重启查询及撤权已通过；07:39 最新 gate 1359/48，模型累计 5/8。手机本次完成显示及完整平台矩阵待验，append/adopt/resume/steer 仍关闭。测试渠道/实例已停用，已用 receipt 归档失效，认证副本移除。下方旧阶段状态为历史，预算以私有账本为准。

2026-09-22。对应 C1–C3；[正式应用配置及部分真实私聊验收](../review/2026-09-22-im-entry-real-platform-result-Astra.md)已完成。原生模型闭环尚未验收，模型累计 0/2；第二原生连接可修改同一 thread 设置的反例尚待受控 runtime 修复。临时渠道和进程已停用，默认不开放原生写入。C4/C5 不在范围。

当前实际配置：Anyvia `cli_aa382758f738dbc9`，0.1.0 已发布且仅所有者可用，两项最小 IM 权限和长连接事件已经启用。Secret 在 `/Users/wangyixiao/.config/anyvia/feishu.env`；精确受众、隔离 Gateway 配置和证据在 `/Users/wangyixiao/.config/anyvia/feishu-validation-20260922/`，不得输出 env 全文。此目录是验收状态，不是已经安装的常驻服务。下面“未登录/缺凭据”等旧文字保留历史语义，不应再次要求用户填写。

## 配置与首次启用

使用企业自建机器人，区域固定为 Feishu（`open.feishu.cn`），不自动切换 Lark。应用只安装到明确授权的测试租户/测试人员范围。指定一个应用的唯一 Anyvia 消费者；同应用多消费者分发与重投行为必须在真实验收中确认，不能并行运行两份网关。

平台配置：机器人能力；长连接订阅 `im.message.receive_v1`；最小候选权限为 `im:message.p2p_msg:readonly` 和 `im:message:send_as_bot`。不申请群消息、通讯录、附件、卡片、reaction、文档或工具审批权限。平台后台当前权限提示及实际租户安装范围仍须实测；本轮未登录平台核验。官方入口：[接收消息](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive)、[发送消息](https://open.feishu.cn/document/server-docs/im-v1/message/create)、[回复消息](https://open.feishu.cn/document/server-docs/im-v1/message/reply)。这些动态文档本次抓取无正文，不能把链接当成租户实际权限证据。

在独立、0600 的本机环境文件中配置以下字段，不把 Secret/token 发进聊天或仓库：

```dotenv
OCTO_HOST=127.0.0.1
OCTO_PORT=24681
OCTO_DB_PATH=/absolute/isolated/state.sqlite
OCTO_EVENT_LOG=/absolute/isolated/events.jsonl
OCTO_SOURCE_TOKEN=<独立强随机 source secret>
OCTO_OWNER_TOKEN=<不同的独立强随机 owner secret>
OCTO_SESSION_SCAN=false
OCTO_FEISHU_APP_ID=<指定应用>
OCTO_FEISHU_TENANT=<指定租户 tenant_key>
OCTO_FEISHU_APP_SECRET=<通过本机受控配置提供>
OCTO_FEISHU_TEST_AUDIENCES='[{"actor":"<该应用下的 open_id>","chat":"<已授权的 p2p chat_id>"}]'
```

`DOTENV_CONFIG_PATH=/absolute/isolated/feishu.env pnpm dev` 从此文件启动。不要指向当前生产状态目录；不要顺带启动私人会话扫描。首次安装设置 `enabled=0`，加载配置不产生外部连接。配置格式错误只将该渠道标为 `invalid_feishu_configuration`，普通网关可继续工作。

在 Web Surface 中用 owner 解锁「设备与 AI 接入」，核对 app/tenant 后点击「启用已配置的测试私聊」。这一步是向该精确受众连接/回复的实际操作，执行前须已有相应授权。受众上限 20，不支持通配符；不能用 chat_id 代替用户身份。配置变更需重启；应用/租户改变形成新 installation，旧设置不自动继承。

用户发送 `/pair`，owner 点击刷新，在飞书卡片中核对 actor/chat/10 分钟配对码，勾选所需查询范围并批准。默认所有查询范围为空；项目控制权另在原有 Agent 管理入口授予。Secret、owner token、Device token 不进入飞书；逻辑 Device 的 token 只存 hash，不向用户返回。不要从普通设备六位码批准入口绕过飞书管理：服务器明确拒绝。

## 行为与边界

| 命令 | 行为 |
|---|---|
| `/help`、`/pair`、`/unbind` | 帮助、申请绑定、撤销当前精确绑定 |
| `/tasks`、`/attention`、`/usage`、`/unread` `[页码]` | 复用已授权查询；每页 5 项，最多第 100 页；任务只输出 key/title/status/availability |
| `/subscribe on\|off` | 默认 off；只订阅其后必要状态，不补发订阅前历史；off 抑制尚未发送的提醒 |
| `/read ID`、`/dismiss ID` | 复用 Activity 用例与统一读态，重复操作不重复产生效果；飞书送达本身不标记已读 |
| `/projects`、`/sessions` | 项目控制授权过滤后的目录；目录可见不等于有写入能力 |
| `/new 项目ID 正文` | 持久 UUID、冻结项目 workspace_revision、正文保留空格/换行；仅有当前真实验收许可及有效 create 策略时可派发 |
| `/queue`、`/result 请求ID [页码]` | 只读本 device + identity 的请求；结果每页 2000 Unicode 字符，不共享手机历史正文 |
| `/cancel 请求ID`、`/promote 请求ID` | cancel 仅取消 queued；promote 只调整顺序，仍受派发门禁，不打断当前轮 |
| `/use 会话ID`、普通文字/reply、`/steer`、`/confirm` | 解析、精确锚点与确认合同已有代码；当前既有会话策略证据不足，append/steer 保持关闭 |

只接受指定 installation/app/tenant/actor/chat 的 p2p text。群聊、图片、文件、语音、reaction 不进入业务；未知 slash 命令返回帮助。无 `/stop`、自动继续、UserShell、审批卡片或公共回调服务。文本确认 token 为闭合的请求/身份/generation/revision/turn/expiry 绑定，不是交互卡片；不声称已完成真实卡片回调验收。

平台连接信任和业务权限分离。绑定以独立表保存 installation、actor、chat、generation；复用 `surface/web-surface` 的既有 Device 查询语义，不扩展旧协议枚举、不伪装 mobile。批准事务一次性写入绑定、Device、显式 QueryGrant 和受限派发标志；事务外没有 legacy 广授权窗口。呈现等级 summary、认证等级 weak。出站每次重新核对受众、generation、查询与有效项目控制授权指纹（包括到期时间）；任一控制授权变更或到期会保守抑制该绑定的旧待发回复，用户可重新查询仍有权查看的内容；撤权抑制尚未发出的内容。已经交给平台或原生的操作不能追回。

C2 内容出站使用专用 FeishuTransport，不调用手机 NativePush；Activity 权限和投影由现有授权用例提供。Agent 结果原锚点回传与订阅提醒分开，结果不因用户关闭订阅而消失。来源状态采用持久 observation ID 归并，running→attention→running→attention 可产生两次必要提醒，不将连续进度当作终态。

## 原生控制：关闭是实际门禁

AgentControl 为中立合同。Codex adapter 归一化 create/resume **顶层返回值**中的 sandbox、approvalPolicy、networkAccess；thread/read 没有这些证据，不采信 thread 内自称的 policy。externalTools 仍为 unverified。未知、可写或联网的有效策略不能用于飞书派发。

受限 Device 派发前、create 等 await 之后、turn/start 之前再次检查权限、工作区、渠道开关和验收凭据。缺少派发验证器默认拒绝。派发还必须匹配当前 receipt—业务 UUID 的持久额度记录，以及原命令的 binding/generation/当前权限指纹；没有记录或凭据变化即拒绝。即使 owner 从既有管理面提交到该 Device，也不能绕过受限标志或额度。仅 fresh create 的 read-only / never / network-disabled 回执可继续；adopt/resume、普通续问和 steer 均不因 owner 勾选授权自动打开。手机原有行为保持兼容，但正文仍按 device_id + identity 隔离。

原生状态/轮次通知只触发 100ms 合并的查询唤醒，不能直接覆盖状态。仍以精确 thread ID、turn ID、分页 itemsView 查询作补偿和归并；断线、ACK 丢失保留 unknown，连接 epoch 不当作 provider 身份或 writer 锁。

可选 `OCTO_FEISHU_CONTROL_ACCEPTANCE=/absolute/private/receipt.json` 仍是 owner 对真实证据的短时放行，不是自动安全证明。2026-09-23 起只接受 **schema_version=2**，且必须是当前 Gateway 拥有的 stdio 子进程；旧 schema 1、PID + loopback 凭据和普通 WS 实例不能再放行飞书新会话。旧查询入口和非 IM 的既有 WS 行为保持兼容。

### 私有 stdio 控制实例

在 0700 私有目录中创建 0600 的 `runtime.json`，例如：

```json
{"executable":"/absolute/path/to/codex","home":"/absolute/private/codex-home","cwd":"/absolute/private/project"}
```

home 与 cwd 必须独立、0700、属于当前用户并使用真实路径；home/config.toml 必须是私有普通文件。profile 的父目录亦须私有。注册 owner 项目时 endpoint 使用 `stdio:///absolute/private/runtime.json`，cwd 与 profile 完全一致，仍要求 `exclusive_runtime=true`。不把认证值放进 endpoint、profile、API 返回或仓库；账号认证只位于受控的专用 home。

Gateway 直接启动 `codex app-server --strict-config --listen stdio://`，通过继承的 stdin/stdout 传递 JSONL，无 TCP 控制入口。启动参数固定 readonly/never、web_search disabled，并关闭 apps/plugins/remote_plugin/shell_tool/unified_exec/hooks/multi_agent/multi_agent_v2/goals/memories/tool_suggest/code_mode/code_mode_host/image_generation；turn/start 再显式固定只读与 networkAccess=false。配置回执和 MCP 清单仍须核实，不凭开关名称声称所有工具均已禁用。

`POST /v2/agent-control/prepare` 使用 owner bearer，body 为 `{"project_id":"..."}`，仅启动/检查已登记实例，返回 runtime identity、筛选后的有效配置、MCP 数量/分页完整性，不创建 turn、不调用模型。它不是普通设备的接口。

每个专用 home 持有 `anyvia-writer.lock`，第二个适配器/进程不能重复启动该 home。异常残留锁不自动偷取：先核对原进程、请求 unknown 和私有运行证据，再人工恢复。停止先关闭通信并 SIGTERM，3 秒后对仍存活的自有子进程 SIGKILL；Gateway 等待子进程退出，只有原 inode 的锁才删除。配置/可执行文件身份变化或实例退出使内存 runtime identity 失效，旧 receipt 不跨重启复用。这个边界不抵御同一 OS 用户主动读取凭据、调试进程或修改代码，也不宣称具有原生跨用户写 lease。

schema 2 保留原有 app/tenant/audience/project/endpoint/workspace/operation、有效期（最多一小时）、artifact 路径与 SHA256 和七个 checks；runtime 改为 prepare 返回的 `pid`、`generation`、`profile_digest`。不能手填旧 PID 冒充当前子进程。示意中的 checks 必须保持 false，直到对应实际证据成立：

```json
{
  "schema_version": 2,
  "kind": "owner-reviewed-real-feishu-native-validation",
  "app_id": "<真实应用>", "tenant": "<真实租户>",
  "audience_digest": "<SHA256(JSON.stringify(config.audiences))>",
  "project_id": "<登记项目>", "endpoint": "stdio:///absolute/private/runtime.json",
  "workspace_revision": "<当前目录版本>", "operation": "new-session",
  "reviewed_at": 0, "expires_at": 0,
  "runtime": {"pid": 0, "generation": "<当前子进程代次>", "profile_digest": "<当前配置摘要>"},
  "artifact": {"path": "<实际证据>", "sha256": "<摘要>"},
  "checks": {"private_query_revoke": false, "durable_ack": false, "outbox_unknown_recovery": false,
    "native_readonly_network_disabled": false, "external_tools_disabled": false,
    "exact_native_turn": false, "exclusive_owned_runtime": false}
}
```

receipt 仍绑定一个持久业务 UUID，不因失败、unknown、取消或重启返还额度；不能自动更新 receipt 来增加调用。签发前必须在同一活实例取得真实证据，累计模型预算单独记录。本轮曾签发并消费一个 10 分钟许可，完成后归档且实例停止；当前没有有效放行文件。已有会话 append/adopt/resume/steer 继续关闭。

## 收发、重启与故障恢复

官方 SDK 固定 `@larksuiteoapi/node-sdk@1.74.0`，MIT；锁文件固定实际依赖，包 integrity 为 `sha512-K2WoGy6x97u2kPPSFsu0v9X8CY+0q4OwO3rhXiOSRXYjGS7ovydFpEH07AS5VYcBnbQCoc5sGezo0IEGVViuoA==`。未复制第三方桥接项目代码。`protobufjs` postinstall 只做版本提示，显式禁止该安装脚本；`pnpm install --frozen-lockfile` 已验证。升级 SDK 必须重跑 ACK/异常、请求序列化及真实平台重投验收。

SDK 真实制品的 EventDispatcher 将 v2 header 展平；WSClient 等待 handler 完成后才发送 code 200，handler 抛错为 500。接收器同步提交 SQLite inbox 后返回；存储失败不确认受理。本地测试直接调用锁定 SDK 的 dispatcher/WS handler 验证此顺序，**不能证明平台实际重投策略**。

inbox 保存稳定业务 UUID、内容 hash、目标快照及权限指纹。Agent submit 与原回传锚点在同一事务中保存，事务提交后才唤醒核心 worker；中断后以相同 UUID 重入。动作 revision 也在核心调用前冻结。终态通知意图由同数据库触发器随核心状态事务写入；意图转 outbox 和消费游标同事务，核心任务不会因为飞书失败而重做。

| 状态/故障 | 处理 |
|---|---|
| confirmed | 平台返回 message_id 并持久化；不代表用户已读或 Agent 任务质量通过 |
| rejected | 平台明确业务拒绝（含权限不足/限流）；无自动 API 重试，修复权限或等待后由用户发起新的查询 |
| unknown | 超时、断线、响应缺 ID、回执落库失败，或重启遇到 sending；保留，不重发创建消息 |
| worker_failed | 未完成 inbox 保留，10 秒退避；先停用并核对持久请求，再恢复或明确丢弃 |
| notification_history_incomplete | 意图积压达到上限，关闭渠道并记录缺口；不宣称提醒完整 |

SDK send UUID 固定来自 outbox ID，但平台幂等窗口未经真实验证，绝不宣称 exactly-once。HTTP timeout 为 10 秒（SDK 连接发现自行使用 15 秒），业务 send 总等待 15 秒；stop 先拒绝新入站、终止 HTTP/WS，再等待有界在途 worker，DB 最后关闭。权限撤销不能撤回已经交给平台的发送。

限额：正文/单条回复 12KB；私聊 30 条/分钟；pending inbox 1000；inbox 总保留 20000；pending/sending/unknown outbox 共 2000；change 意图 10000；每 500ms 最多处理一个入站/一个出站、50 条通知意图。已消费入站立即清除正文，confirmed 出站清正文；去重记录保留 48 小时，入站接受窗口 24 小时，旧事件不能因回收而重新执行。终态 outbox/过期确认保留 7 天，旧结果锚点回收后明确拒绝引用；unknown 不自动清理。没有进度 patch 洪泛。

恢复入口为 owner 的飞书卡片，或 `GET/POST /v2/owner/feishu`（独立 schema_version=1，闭合动作字段，不经过旧 pairings 投影）。Secret/正文不在诊断输出；显示前 100 个待核对 ID、原因与计数。

1. 点击「停用飞书」，等待返回。此时不能产生新渠道派发，但已经送达的原生任务可能继续。
2. unknown：在目标私聊按原消息核对；在 Agent 管理面核对 request/session/turn。点击「放弃投递」只标记 suppressed，不重发、不重新执行、不假装撤回。若还需看结果，用新的 `/result` 查询。
3. pending inbox：查对应业务请求与原生状态。点击「丢弃待处理消息」保留去重墓碑，只终止渠道重试；不得解释为取消已受理任务。仍 queued 的任务按原有 `/cancel` 或 owner 队列处理；unknown 按原有证据核对流程处理。
4. 意图溢出：先从 `/tasks`、`/unread`、Agent 队列核对当前状态；「确认提醒历史缺口并重置订阅」丢弃积压并关闭所有订阅，之后重新启用、重新 `/subscribe on`。历史提醒缺口永久记入验收记录，不能补造。
5. 修复后重新启用。SDK 缺失/配置无效/凭据失败只影响该渠道；不要因为重连失败反复启动第二个消费者。

## 升级、停用与回滚

这是新增 `feishu_*` 表/索引/触发器和 `agent_restricted_devices` 的增量迁移。首次在现有 Store 初始化事务中建立；同版本重复启动幂等，未在生产数据库执行。先停进程并按现有备份手册备份 SQLite（含 WAL 一致性），再用锁定依赖升级。不要手删未知记录或把旧备份覆盖当前活跃数据库。

停用会保留 installation 开关；正常重启恢复原开关。删除飞书配置后启动会关闭所有飞书开关，保留原始证据与去重记录。回滚优先保留本候选核心受限派发保护并禁用渠道；**不能让 C0 旧二进制读取含未结束受限请求的新数据库**，旧代码不了解此门禁。若必须整体回滚，先核清全部原生 in-flight/unknown/queued，再在隔离目录恢复一致的升级前备份，不恢复发送队列、不自动重放。

## 候选升级注意

2026-09-22 复核增加 `feishu_control_trials` 表，保留已用验收额度，不按普通 TTL 删除。IM 权限指纹新增有效项目控制授权；旧候选留下的 pending 回复会因旧指纹被抑制，旧命令终态不会自动补发。核心任务与 unknown 证据不删除，升级前停用并核对积压，升级后用 `/result` 在当前授权下主动查询。表由现有初始化事务创建，不手工改生产数据库。

回复达到上限时仍尝试排空已有 pending；unknown 不靠自动重发释放容量，须 owner 核对。平台返回缺少有效整数业务码、或成功码但 message_id 不是有效非空字符串，均归为 unknown。停用使 SDK 连接 epoch 失效；重启用后旧 callback 仍拒绝。

## 验证与真实收尾

本地：`pnpm exec vitest run tests/feishu-channel.test.ts tests/feishu-transport.test.ts tests/feishu-acceptance.test.ts tests/agent-input.test.ts tests/codex-control.test.ts tests/codex-protocol-lifecycle.test.ts tests/agent-input-gateway.test.ts`；UI 在现有 `tests/browser-ui.test.ts` 内，完整 required gate 使用 `python3 scripts/r6-isolated.py pnpm gate`。测试只用合成账号、临时 SQLite 和本机 WS/HTTP fixture，不发真实飞书、不调用模型。

真实收尾需要一次性给定 app_id、tenant_key、该应用的 actor open_id、p2p chat_id、发送/订阅测试范围、凭据本机路径，以及专用原生实例与明确模型调用额度。步骤为：

- 绑定→空 grant 查询→精确 grant 查询任务/用量→订阅→真实状态提醒→read/dismiss→撤权→旧消息/旧确认失败。
- 存储失败不 ACK、平台重投、429/缺权限、发送后回执丢失、网关与 SDK 断线重启；记录 event/message/inbox/business/outbox ID 对照，不能只看 HTTP 200。
- 独立核验原生边界后短时放行指定项目；飞书 `/new`→持久 request→精确 session/native thread/turn→原消息结果。重复入站不能新增 turn；await 间撤权/停用不能继续派发；现有会话续问/steer 应明确拒绝。
- 手机飞书实际显示、长中文分页、原锚点删除、密钥失效、停用和恢复均记录 observed / unknown。这之后才可评价真实 C1–C3 新会话子集是否通过；不意味着未开放能力通过。

本轮最终本地 gate 为 1347 默认测试 / 48 Chromium，详见连续收尾结果；真实范围与凭据仍缺，未执行上述真实步骤；没有部署、替换现网或开放真实写入。


## 当前收尾证据与最小实测顺序

[连续收尾结果](../review/2026-09-22-im-entry-C1-C3-closure-Astra.md)是本轮实现与阻塞记录，包含现有 0.153.3 schema、同版本官方源码、零调用探针和升级实验。完整 C3 缺当前线程策略及版本、持续工具约束和排他 writer 证明；即使 Anyvia 自建会话，也不据历史 create 永久开放续问。新会话子集尚待真实验收，关闭不是完成。

先一次性填写结果文档中的五组输入，不把 Secret 写进聊天。无密钥模板与固定文本位于 `artifacts/im-entry-closure-20260922/prepared/`。使用隔离目录与独立强随机 Gateway 凭据、明确禁止私人扫描；真实启用前再次核对 app/tenant/open_id/chat_id、平台事件订阅和允许外发集合。

1. 手机 `/pair`；owner 对照身份给空 grant。四种查询先证明无泄漏，再仅授予允许的 source/task/usage，核对 `/tasks`、`/attention`、`/usage`、`/unread` 实际内容及平台 message ID。
2. 对已授权合成事项开启订阅，制造一次状态变化；核对提醒、明确 `/read` 与 `/dismiss`，关闭订阅并撤权。记录旧输入/待发内容拒绝；读态变更不能由收到通知代替。
3. 安全 fixture 故障已覆盖的结论单独登记。真实重投/429/超时/原锚点删除没有可控条件则写未观察；不在生产伪造事故。unknown 必须保持冻结，不重做 Agent。
4. 对专用原生实例检查真实 readonly/network、MCP/外部工具、writer 边界、PID 出生时间/监听和 workspace_revision。owner 审阅真实记录后才签发短时许可；测试不生成放行文件。若需先做 owner 模型核验，其调用也须纳入预算。
5. 在明确额度内，手机发送 `/new 项目ID 仅回复：ANYVIA_FEISHU_TRIAL_OK。不要调用工具、网络、文件读写或外部服务。`，串起 event/message → inbox/business UUID → core request/session → exact native thread/turn → 原消息回复。重复同事件只复用请求，第二业务 UUID 拒绝；重启/unknown 不返还额度，不自动刷新文件。
6. 长中文分页和原锚点删除需要额外明确的合成测试内容/平台操作范围；一次固定模型回复不证明这两项。续问/steer 仍测拒绝，不为验收绕过策略门禁。
7. 结束时实际停用渠道、撤销本轮临时 grant、停止仅本任务拥有的专用实例，复查监听与开关。保留 SQLite/unknown/ID 对照记录和日志，不删他人运行态；每项填实际观察或未观察。

## 后续验收输入简化

收尾已完成[本轮复核](../review/2026-09-22-im-entry-C1-C3-closure-review-Astra.md)，下一步按[真实验收 Prompt / 信息表](../review/2026-09-22-im-entry-REAL-ACCEPTANCE-PROMPT-Astra.md)执行。C1/C2 可先使用合成数据验收，不以模型额度齐备为前置。实施会话可准备端口、隔离目录与合成对象；未知平台 ID 在明确授权范围内协助核对，不放宽白名单。完整 C3 仍关闭，一次性新会话试验不等于日常控制能力已经完成。
