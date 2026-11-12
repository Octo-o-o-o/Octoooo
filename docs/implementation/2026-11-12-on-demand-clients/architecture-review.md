# 按需客户端：架构与最小安全范围审查

日期：2026-11-12。范围：当前工作树中的 Gateway、`packages/client`、协议及相关测试源码；非持续 Monitor 的主动输入/查看入口。状态：**源码审查结论，不是运行或真实服务验收**。

本轮先读取 [AGENTS.md](../../../AGENTS.md#L23-L59)、[CONTRIBUTING.md](../../../CONTRIBUTING.md#L9-L35) 与 [协议入口](../../../protocol/README.md#L5-L13)。未读取 `.env`、`data/`、`docs/private/`、`artifacts/` 或真实凭据；未启动服务、未运行测试、未修改代码。原只读研究完成后，按主会话追加要求仅新增本文。本文描述审查时既有实现；主会话后续 SDK/Web 改动须另行验证，不能引用本文代替新实现证据。

## 1. 裁决摘要

1. **已配对身份的 HTTP-only 按需客户端可行。** 复用 `DeviceClient` 的认证、请求限制、响应验证及 epoch 取消机制，新增组合层而不是改变持续 `DeviceSession`。没有必要新建任务引擎或绕过 Gateway。
2. **新项目会话已有服务端 API，旧 SDK 封装不足。** 服务端接受 `project_id + workspace_revision` 或 `session_id` 二选一；旧 `submit` 类型只提供后者。可补类型和绑定验证，不需新后端任务表。
3. **16 项 page-only 可基于现有 snapshot HTTP 实现。** 不使用完整副本 `sync()`，不保存末页 delta cursor，不声称已完成全量副本/实时同步。无 WS 时不具备现有分页 delivery acknowledgement。
4. **语音可另做有界短 WS 草稿通道，但不能直接复用旧 `DeviceSession.transcribe`。** TLS 设备入口只允许专用 `agent-input.audio.begin`，旧 SDK 发出的 `audio.begin` 被明确禁止。初版文字入口或明确标注的模拟转写可先交付。
5. **“同会话续问”不等于“跨设备读取原请求”。** 两设备获同项目授权可以看同会话目录，但原消息、回执和 Presentation 引用仍绑定发起设备及身份。现有 Device API 没有通用跨屏消息交付授权；链接只能是定位提示，不是投递回执。
6. **弱认证 reply 永远只到 `test-inbox`。** 不改变此通道，不将其接到 AgentInput，不放宽 TLS 白名单或项目授权。

## 2. 已核实的复用面

| 需求 | 已有实现与证据 | 最小复用方式 / 限制 |
|---|---|---|
| 已配对身份与 HTTP | [DeviceClient](../../../packages/client/src/client.ts#L18-L95)：HTTPS 或 loopback、同源路径、Bearer + device ID、`credentials:omit`、`no-store`、`redirect:error`、超时、身份 generation；401/403/423 清投影并通知 | 组合并注入 `fetch`；持久身份仍由宿主管理，不把 owner credential 放客户端 |
| 初次配对 | [DeviceSession](../../../packages/client/src/session.ts#L125-L149)；[配对批准](../../../apps/gateway/src/gateway/identity-http.ts#L47-L89) 检查仍有配对连接；[凭据仅发原 socket](../../../apps/gateway/src/gateway/protocol-adapter.ts#L901-L908) | 新模式无身份时跳现有配对流程；不可编造 HTTP pairing 接口，也不可假定关闭配对 socket 后仍能领取凭据 |
| 项目/会话目录 | [SDK catalog/queue](../../../packages/client/src/client.ts#L203-L208)、[HTTP 路由](../../../apps/gateway/src/gateway/agent-input-http.ts#L7-L20)、[目录过滤](../../../apps/gateway/src/modules/agent-input/application/service.ts#L98-L108) | 显式选择项目或会话；标题只是展示，不是身份；无目录授权不能把 SourceObservation 当可控会话 |
| 新建/续问 | [服务 submit](../../../apps/gateway/src/modules/agent-input/application/service.ts#L177-L199)：目标二选一、项目 revision、能力检查、先入库；[旧 SDK](../../../packages/client/src/client.ts#L214-L221) 仅 session 型 | SDK 新增互斥 target union；新建响应要绑定原 request ID，并把返回 session 作为后续上下文；不默认选择首个项目 |
| 查询原提交 | [SDK receipt](../../../packages/client/src/client.ts#L209-L212)、[服务 get](../../../apps/gateway/src/modules/agent-input/application/service.ts#L217-L222) | 用户点击核对时只 GET 原 request；202/queued 不代表原生完成 |
| 队列动作 | [HTTP actions](../../../apps/gateway/src/gateway/agent-input-http.ts#L15-L19)、[action](../../../apps/gateway/src/modules/agent-input/application/service.ts#L224-L250)：action ID、revision、状态和 steer 单独授权 | 初版不必提供；不能把取消录音等同 cancel/steer Agent |
| Activity 已读 | [HTTP read/dismiss](../../../apps/gateway/src/gateway/activity-http.ts#L24-L43)、[对象授权](../../../apps/gateway/src/modules/activity/application/device-commands.ts#L27-L38)、[权威状态变更](../../../apps/gateway/src/modules/activity/application/service.ts#L363-L393) | 显式操作；读取/翻页/送达/播放均不自动 read。其他设备下次查询收敛同一 Activity 权威状态 |
| r6 snapshot/delta | [资源路由](../../../apps/gateway/src/gateway/resources-http.ts#L25-L31)、[快照](../../../apps/gateway/src/modules/sync/application/service.ts#L67-L107) | page-only 每次 `limit=16`、主动翻页；不调用全量 `sync()` |
| Presentation | [SDK](../../../packages/client/src/presentation.ts#L5-L32)：bootstrap/preferences/references/jobs/create/start/renew/playback；[HTTP](../../../apps/gateway/src/gateway/presentation-http.ts#L24-L68) | 已授权的同设备手动朗读可按需查询；使用 opaque reference，不传任意文字/URL/凭据。播放许可/租约独立于 UI 是否持续连接 |
| v3 精确许可输入 | [PersonalInputClient](../../../packages/client/src/personal-input.ts#L36-L64)、[v3 HTTP](../../../apps/gateway/src/gateway/personal-device-input-http.ts#L19-L26) | 已有 permission/boundary/draft/status 模型，但与 v2 项目授权不同；不能将 v2 grant 当 v3 permission，初版不混域 |

另有 [ExecutionClient](../../../packages/client/src/execution.ts#L3-L24) 提供 execution task/share，但它要求另一 transport，且 `/v1/execution/*` 不在 [DeviceClient 路径许可](../../../packages/client/src/client.ts#L75-L84) 内；不能因为包中存在 `share()` 就声称旧 AgentInput 已可安全跨设备分享。

## 3. HTTP-only 与 page-only 的精确边界

### 3.1 哪些已有能力不要求活 WS

[设备入口白名单](../../../apps/gateway/src/device-ingress.ts#L19-L36) 已开放 AgentInput catalog/queue/request/requests/actions、r6 snapshot/delta、Activity read/dismiss 及 Presentation 的设备路由。AgentInput HTTP 还要求 TLS 或 loopback，[入口检查](../../../apps/gateway/src/gateway/protocol-adapter.ts#L490-L497)；它不以 WS 在线状态作为提交前提。

[Gateway worker 生命周期测试](../../../tests/agent-input-gateway.test.ts#L56-L93) 已定义“所有客户端关闭后继续派发”和“重启时 dispatching 转 delivery_unknown，不盲重放”的合成场景。此处仅阅读测试，没有执行。

### 3.2 不应复用持续会话当成按需包装

[DeviceSession](../../../packages/client/src/session.ts#L75-L112) 的 `start()` 建立 WS，25 秒 ping，断开自动重连；`stop()` 清缓存。[refresh](../../../packages/client/src/session.ts#L157-L169) 也要求 ready socket。因此按需模式应有独立生命周期；现有模式维持原状。`?experience=on-demand` 可作为显式产品选择，但必须在构造持续会话之前分支，避免页面“看起来按需”却仍有后台 socket、轮询或同步。

### 3.3 page-only 不是 SyncCache 截断

[SyncCache](../../../packages/client/src/cache.ts#L18-L43) 仅在全量终页提交；[DeviceClient.sync](../../../packages/client/src/client.ts#L223-L270) 自动取完全部快照并继续 delta。因此只截取 `cache.list().slice(0,16)` 不满足资源边界。

建议独立 page-only 状态机：

- 首次显式加载 `GET /v2/sync/snapshot?limit=16`；下一页只使用上一页返回的 `next_page`，仍带 `limit=16`；不自动遍历空的 Activity 页面——wire 一页是最多 16 个 `activity/source/usage` 混合条目，不保证 16 条 Activity。
- 校验 schema 后，再核固定 `snapshot_id / authorization / watermark / total`、连续 `offset`、条目数量、`complete / next_page / cursor` 关系与过期时间；仅当前页可见，不将多页拼成未经完整提交的副本。
- 上一页/首页若需支持，明确是重新请求还是有限 token 导航，不无限保留正文或 token 历史；首版“首页/下一页”最简单。
- 末页 `cursor` 可在 wire 校验时存在，但不存入状态/持久化，不调用 delta。`SyncCache` 支持的是全副本，这个新状态机应命名为 page-only 而非同步缓存完成。
- 身份、Gateway origin、授权 epoch 变化，401/403/423、409 resync、页面离开、旧请求晚到，都清除可见投影并取消在途请求；不得让已解绑的响应恢复页面。
- 快照 `expires_at` 是服务器快照租约，不是实时撤权推送。无 WS 时无法即时得知撤权，应采取短的本地显示租约（例如最多 60 秒且不超过服务端 expires_at），失效清屏/要求主动刷新。单次本地失效 timer 不等于定时网络刷新；只在点击时检查会留下已经过期但仍展示的正文。
- read/dismiss 成功后以验证过的操作回执更新当前项或使页面失效；不要继续把原冻结快照的旧 unread 当新权威状态。重新查询旧 snapshot token 仍可能返回冻结旧状态，[快照创建与分页语义](../../../apps/gateway/src/modules/sync/application/service.ts#L79-L107) 已固定集合。

### 3.4 无 WS 的 delivery ack 缺口不可隐藏

当前 `Octoooo-Sync-Session` 只由 [WS auth](../../../apps/gateway/src/gateway/protocol-adapter.ts#L849-L885) 生成。[`requireSyncSession`](../../../apps/gateway/src/gateway/protocol-adapter.ts#L1522-L1539) 要求仍 OPEN 且 fingerprint 一致；[`POST /v2/sync/received`](../../../apps/gateway/src/gateway/protocol-adapter.ts#L332-L346) 在读 body 前后均核活连接，然后事务记录 delivery。

所以 HTTP-only 能读取页，**不能凭读取成功声称现有 delivery 已确认**，也不能自行伪造 sync session/receipt。若未来需要纯 HTTP delivery，需要独立评审有界、绑定设备/授权/快照的会话票据合同，不应本轮放宽现有检查。已有负例：[分页回执测试](../../../tests/paged-sync-delivery.test.ts#L14-L51)，包括关闭 WS 后迟到回执返回 409。

## 4. 未知提交、去重与客户端持久化

### 4.1 服务端已有真实去重，不是客户端乐观锁

[submit](../../../apps/gateway/src/modules/agent-input/application/service.ts#L177-L199) 先查全局 request ID，核当前项目权限、原设备/identity 与请求内容 hash；同 ID 异内容冲突。hash 覆盖 project/session/workspace revision/text。[enqueue](../../../apps/gateway/src/adapters/sqlite/agent-input.ts#L109-L124) 在事务中创建逻辑 session/message。新 request ID 不是旧未知请求的安全重试。

[恢复代码](../../../apps/gateway/src/adapters/sqlite/agent-input.ts#L25-L30) 把失主 dispatching 冻结为 delivery_unknown；[blocked](../../../apps/gateway/src/adapters/sqlite/agent-input.ts#L57-L72) 保持 lane 冻结。原生未知核实是 [owner 控制面](../../../apps/gateway/src/gateway/agent-input-http.ts#L24-L34)，不是 Device 通过换 ID 自行解除。

### 4.2 metadata-only unknown journal 是可接受的收窄

原 Web [Tasks](../../../apps/web/src/device/tasks.tsx#L15-L20) 在 sessionStorage 保存含正文 pending；[发送前落盘](../../../apps/web/src/device/tasks.tsx#L56-L79)，[404 后显式原请求重试](../../../apps/web/src/device/tasks.tsx#L35-L46)。新模式若只持久元数据，应明确不同能力：

- 网络发送前先持久 `gateway origin + device/binding marker + request_id + target kind/id + workspace_revision(新建时) + 本地状态/时间`；marker 不保存原 token，日志不输出凭据。存储失败则不发。
- 生命周期至少区分“准备/发送已尝试/网关已受理/原生结果未知”；请求失败、超时、用户取消、错误成功回执都不能变成“肯定未提交”。
- 原文仅留内存可以减少落盘披露，但刷新/关闭后不再有精确 payload，**此时只能查询原 ID，不能提供原请求重发**。不要从当前 textarea 拼回旧 request ID，也不要自动替换成新 ID。
- 404 仅表示当前查询未找到/不可见，不是原生未执行证明；401/403/授权变化也不能删除 unknown 记录。可隐藏旧身份记录正文/目标细节，将其保留为隔离待核对元数据；重新配对不能复活原授权。
- GET receipt 本身可能返回 `delivery_unknown`：代表网关知道该原请求，不代表它执行失败或可安全再试。UI 可解除“未收到网关 ACK”的状态，但须保留未知任务提示和原 ID。
- 同设备并发标签页/双击/快捷入口需防重复新建操作：组件 `flight` 只防当前实例，不是跨入口幂等。不要宣传 exactly-once 用户意图；服务端只对同一 request ID 去重。
- [旧 SDK submit](../../../packages/client/src/client.ts#L214-L220) 核 ID 与 session，不核返回 text 是否等于原文；新封装可补精确正文/目标绑定负例。project 新建只得到返回 session，必须确保请求 ID、正文及后续目录/queue 关联一致，不把任意响应 session 自动当已选择目标。

已有测试位置：[AgentInput 去重/未知](../../../tests/agent-input.test.ts#L128-L140)、[SDK 绑定错误与不自动重试](../../../tests/device-client.test.ts#L135-L167)、[进程恢复](../../../tests/agent-input-gateway.test.ts#L70-L93)。这些为现有测试定义，不是本轮 PASS。

## 5. 跨屏：能复用什么，缺少什么

### 5.1 既有安全行为

- Activity 对象授权 + 权威 read/dismiss + r6 投影已可跨设备收敛；每台设备仍须自己的对象授权，打开不等于已读。
- AgentInput 项目 grant 是 device + identity + expiry，见 [授权检查](../../../apps/gateway/src/modules/agent-input/application/service.ts#L68-L100)；identity 实际绑定 token hash 与对象授权 fingerprint，见 [装配](../../../apps/gateway/src/gateway/composition.ts#L126-L130)。项目读取授权不是 source 观察授权，二者不能替代。
- 同项目会话目录可被项目被授权设备看到，但 [deviceMessages/deviceMessage](../../../apps/gateway/src/adapters/sqlite/agent-input.ts#L105-L107) 过滤提交设备，service 再核身份。[明确负例](../../../tests/agent-input.test.ts#L52-L67)：另一设备同项目 grant 后，queue 空、原 message 不可见；换 binding 后也不可见。
- Presentation [references](../../../apps/gateway/src/modules/presentation/application/service.ts#L696-L713) 只为当前 device 的完成结果建 ref，agent_result `autoEligible:false`；[读取/播放前核原消息](../../../apps/gateway/src/modules/presentation/application/service.ts#L831-L848)，ref/job 也绑定 device 与当前 authority。它不是跨设备结果广播或通用 handoff。

### 5.2 首版安全跨屏范围

可以生成“不含正文、token、可执行命令”的本地定位链接/复制入口，带稳定对象标识。目标端用自己的身份重新读取目录与授权，用户显式选择/确认后操作。返回措辞应是：**“定位链接已生成/已复制，尚未发送到另一屏；目标端仍需打开并核验权限”**。

不可将 URI 创建、系统分享面板打开、clipboard 写入、导航成功称为“已交给另一屏”“已收到”“已读”或“原请求已继续”。链接中收到的 request ID 也不能授权目标端读取/提交原请求。

若确需“手机发起、桌面看原 Agent 结果”，现有 v2 Device 合同缺少显式 recipient grant/handoff receipt。最小新增合同应由网关持有：发送者原消息/绑定、目标设备当前绑定、披露范围（仅状态/摘要/正文）、短有效期、撤销和精确使用目的；目标端独立领取再核对象和投影上限，领取、展示、已读分离。不能取消 SQL 的 device/identity 条件；不能共享设备 token；不能复用 `test-inbox` 承担交付。

其他域虽有 execution share、个人事项主持交接或集成 schedule transfer，不等于旧 AgentInput 的消息分享权；本轮不引入这些较大域。

## 6. 语音草稿：短 WS 可行，现 SDK 不能原样套用

[DeviceSession.transcribe](../../../packages/client/src/session.ts#L33-L63) 需要常驻 ready socket 与 reply:create，发送 `audio.begin`、`submit:false`，有 PCM 大小/时长限制和取消；它不自动 submit。相应 [测试](../../../tests/device-session.test.ts#L68-L99) 约束草稿、取消与迟到结果。

然而 [TLS allowlist](../../../apps/gateway/src/device-ingress.ts#L35-L36) 仅允许 `agent-input.audio.begin`，测试还明确 [禁止 audio.begin](../../../tests/device-ingress.test.ts#L14-L33)。[专用 handler](../../../apps/gateway/src/gateway/protocol-adapter.ts#L625-L632) 要求 conversation_id、turn_id、有项目 grant，并调用 `transcribeOnly`。因此：

1. 不通过放开通用 audio.begin/reply.submit 修复；不把弱 reply 接到项目控制。
2. 专用短 WS 只在显式录音/转写动作时连接；完成 hello/auth 后发专用 begin，随后 chunk/end；结束、取消、超时、身份变化都关闭，不重连、不重发音频。
3. 使用独立的 audio ID、conversation/turn ID、目标选择 epoch；结果仅填当前目标的草稿，目标切换后丢弃旧转写。不能让识别文本决定项目/权限。
4. UI 必须再次展示接收项目/会话和全文，按钮明确“确认并发送”。录音结束、STT 成功和回车快捷键均不可绕过确认。
5. 原 WS auth 还要求 activity:view，见 [认证](../../../apps/gateway/src/gateway/protocol-adapter.ts#L834-L835)；短 WS 不是只拿 project grant 就通用可用。缺权限时提供文字，不静默扩大 scope。
6. 首版若只做“模拟转写”，应明确为演示文本，不能声称已经采集/识别真实声音、调用真实 STT 或完成短 WS 联调。

## 7. 权限与安全红线

- [弱 reply 的事件](../../../apps/gateway/src/modules/activity/application/service.ts#L313-L332) 固定 untrusted/L0/sideEffectAllowed:false/destination:test-inbox；[HTTP](../../../apps/gateway/src/gateway/activity-http.ts#L36-L43) 和 [SDK 回执检查](../../../packages/client/src/client.ts#L191-L199) 一致。此路径不变。
- v2 AgentInput 有显式 owner project grant，不要误说仅凭配对或 activity:view 就可发项目问题。其当前 identity 装配本身没有统一的 auth_class===strong 条件；如果产品只允许强认证设备主动发起，需明确新增准入评审，而非声称源码已自动保证。
- read/dismiss 需 scope + 对象权，不允许前端以 owner 查询结果充当 device 操作授权。
- 任意 cwd、shell、模型、权限参数不应进入客户端项目请求；服务器 [submit](../../../apps/gateway/src/modules/agent-input/application/service.ts#L177-L180) 是精确字段集。
- Presentation 不允许客户端提交任意合成 text/url/headers/key；[禁止字段](../../../apps/gateway/src/modules/presentation/domain/input.ts#L2) 与 [HTTP](../../../apps/gateway/src/gateway/presentation-http.ts#L16-L23) 保留。弱/IoT/wearable [不可修改偏好](../../../apps/gateway/src/modules/presentation/application/service.ts#L732-L739)。
- 本地投影离线保留不是永久授权。不要把从旧缓存复制的内容当仍可向另一设备披露，清屏与未知请求保留应分两个存储域。

## 8. 文档与实际实现差异

1. [r6 多端文档](../../profiles/r6-surfaces.md#L24-L26)、[中继描述](../../profiles/r6-surfaces.md#L76) 仍写 WS 仅 pair/auth/read/dismiss/ping、音频全部排除；实际 [device-ingress](../../../apps/gateway/src/device-ingress.ts#L19-L36) 已添加 AgentInput HTTP、专用 agent-input.audio.begin/chunk/end/cancel、Presentation、v3 路由。旧文档不可直接作为当前白名单表。
2. [2026-09-21 项目方案](../../plan/2026-09-21-voice-project-conversations.md#L76-L89) 要求项目新会话/任务续问和先存原目标原文；服务端已有，但审查时 [旧 SDK submit](../../../packages/client/src/client.ts#L214-L221) 与 [Web Tasks](../../../apps/web/src/device/tasks.tsx#L90-L113) 仍主要是已授权会话入口。UI 甚至明确“收听待接入授权音频”“个人事项和成果画布将分步接入”，不能把方案愿景当现成完整客户端。
3. [r6 合同指南](../../contracts/1.2.0/README.md#L44-L50) 准确描述完整 activity/source/usage 副本与 token 租约，但未描述后来分页 delivery 的活 WS session/receipt 依赖。实际见 [protocol-adapter](../../../apps/gateway/src/gateway/protocol-adapter.ts#L332-L346)。
4. [协议入口](../../../protocol/README.md#L35-L37) 区分 full-replica 与最多16条 page-only、租约及无 terminal cursor；[SDK README](../../../packages/client/README.md#L3-L5) 明说 SyncCache 不是 page-only。新增按需组件必须保持此区分。
5. [AGENTS 快照](../../../AGENTS.md#L95-L100) 是 10-22 导航/状态，不是本次代码测试结果。未复跑门禁，不能沿用旧红/绿状态给新功能作验收。
6. HTTP `/v1`/`/v2`、WS 1.0.0/1.1.0、r6 资源1.2.0 是三个轴，[协议说明](../../../protocol/README.md#L13)；新客户端不能发 WS 1.2.0 握手。

## 9. 最小新增测试清单与既有落点

所有条目为建议；本轮 **NOT_RUN**。

| 增量测试 | 既有参考位置 |
|---|---|
| HTTP-only 模式构造/挂载/切换不建 WS、不注册网络轮询；显式按钮才查询；退出取消旧响应 | [device-session.test.ts](../../../tests/device-session.test.ts#L23-L66)、[DeviceClient 测试](../../../tests/device-client.test.ts#L35-L77) |
| project/session target 互斥；缺 revision、过期 revision、未授权、same ID different text/target、错误 ACK session/id/text | [agent-input.test.ts](../../../tests/agent-input.test.ts#L119-L164)、[device-client.test.ts](../../../tests/device-client.test.ts#L135-L167) |
| metadata 先持久后 POST；存储失败不发；超时/断网/刷新保留 unknown；404不自动重发；换身份隔离、不删除未知；双击和多入口竞争 | [Web pending 现行为](../../../apps/web/src/device/tasks.tsx#L35-L79)、[重启未知测试](../../../tests/agent-input-gateway.test.ts#L70-L93) |
| page-only 最多16项；不自动下一页、不存终页cursor、不delta；错页、重复、错误generation、过期租约、401/403/409、目标切换晚响应清屏 | [sync.test.ts](../../../tests/sync.test.ts#L105-L156)、[分页 delivery](../../../tests/paged-sync-delivery.test.ts#L14-L51) |
| 翻页/打开/复制链接不read；显式read后其他设备下一次主动查询收敛；本页不被冻结旧snapshot恢复unread | [Activity 权威实现](../../../apps/gateway/src/modules/activity/application/service.ts#L363-L393)、[SDK activity receipt](../../../tests/device-client.test.ts#L170-L192) |
| 跨设备同项目授权不能读原message；换绑定不能读；链接不携带token/正文、不触发自动submit，不虚构已投递状态 | [既有跨设备负例](../../../tests/agent-input.test.ts#L52-L67) |
| 短WS仅专用begin；TLS拒通用audio.begin保持；录音cancel不取消任务；迟到/错audio ID/切目标结果不能入草稿；全文确认才提交 | [device-ingress.test.ts](../../../tests/device-ingress.test.ts#L14-L33)、[device-session.test.ts](../../../tests/device-session.test.ts#L68-L99) |
| Presentation 同设备手动引用、撤权/原对象变化拒绝；不跨设备复用ref/job；播放start失败未知不自动新建 | [presentation-gateway.test.ts](../../../tests/presentation-gateway.test.ts#L78-L146)、[Presentation SDK](../../../tests/presentation-sdk.test.ts) |
| 完整产品隔离身份与模式切换、旧持续模式不回归、Owner面不泄露 | [贡献指南仓外验证入口](../../../CONTRIBUTING.md#L9-L13)、[门禁与公共消费面要求](../../../CONTRIBUTING.md#L29-L35) |

## 10. 最小实施顺序

1. 新 `OnDemandClient` 组合 DeviceClient：显式目录/原回执/提交/Activity 操作；新增 project target；保持旧 exports 可用。
2. 单独 page-only 状态机与非网络失效租约；不改变 SyncCache/DeviceSession 语义，不伪造 delivery。
3. Web opt-in 在创建持续 session 前分支，复用安全身份存取；无身份进入已有配对，HTTP模式不后台连接。
4. 实现 metadata-only unknown journal 和严格错误状态，先完成文字新建/续问闭环。
5. 跨屏仅提供诚实的定位入口与明确的权限缺口，原message跨设备披露另立合同；语音可先不接或显式模拟，专用短WS另行测试。
6. 主会话跑适用 SDK、协议、浏览器及仓外消费门禁并作独立复核；构建、安装、真实模型/语音/设备验证仍分列。没有实际运行结果前保持 NOT_RUN。
