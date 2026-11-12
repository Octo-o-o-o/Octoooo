# 按需主动发起型客户端

Anyvia 的一种 **Surface 交互模式**：随身发起、随手追问、按需查看。不是新的 Agent、DeviceRole、用户身份或任务系统；也不等同“只能创建任务”的单向输入器。主动查询、显式刷新与可选通知都符合此模式，但即时推送不是默认依赖。

源码入口：[SDK](../../packages/client/src/on-demand.ts)、[短时音频](../../packages/client/src/on-demand-audio.ts)、[Web 参考客户端](../../apps/web/src/device/on-demand.tsx)。本轮实施证据及硬件限制见 [2026-11-12 实施记录](../implementation/2026-11-12-on-demand-clients/README.md)。源码存在不代表部署、固件构建或真机验收。

## 与现有模型的关系

| 维度 | 表示与边界 |
|---|---|
| 身份/权限 | 沿用配对 Device、token、scope、对象 query grant、独立 Agent 项目 grant。客户端本地配置不能授予权限；auth_class 不能由录音方式/外壳型号推导。 |
| 能力 | 沿用 Provider 的 input/output/always_on 与 Device 的 form_factor/mobility/presentation_cap；不添加握手未知字段。显示预算是本地 profile，不是服务端能力承诺。 |
| 网络 | 配对之后日常文本/查询使用 HTTP；无后台心跳、轮询和重发。语音按需短 WS；首次配对仍使用现有待批准连接。 |
| 输入 | 文本或有界 PCM 草稿；触摸/按钮把具体动作映射成显式操作，板级驱动不进入业务核心。没有声学输入的设备不能声明真实录音；没有离线 STT 的设备不能把缓存录音当已转写。 |
| 输出 | 适合屏幕的原文短节选；短节选不是模型总结。墨水屏低频刷新与残影、LCD动画、音频播放及隐私遮挡由具体 Surface 处理。 |
| 电源 | 电池/外接电源、关模组/睡眠/唤醒由板级能力决定。未知读数显示未知；USB连接不证明正在充电。按需策略不等于已验证省电。 |
| 后台执行 | 已接纳任务由既有 Gateway worker + Connector + 原 Agent 继续；设备离线不取消它，也不需在线等到完成。 |

`pocketProfile` 默认 pageSize=16、summaryCharacters=160、displayLeaseMs=60000。它只限制参考客户端内存、可见内容和显示时间；不硬编码 176×264 或 M5Stack。其他设备可在允许范围内选择更小预算，未来大屏持续模式继续使用现有 DeviceSession 与完整同步，不强制迁移。

## 主流程

### 新请求与追问

1. 用户主动读取获准项目/会话目录，明确选择接收方。
2. 输入文本，或录音结束后经既有 STT 得到可核对草稿。录音、上传/识别、待核对、正在发送为不同状态。
3. 用户核对完整文字与接收方。新会话：`project_id + workspace_revision`；追问：原 `session_id`。不同目标之间不携带已确认的草稿或旧结果。
4. 原子保存 metadata-only journal，然后只 POST 一次。网关确认 `request_id`、正文及目标关联之后才显示已取得回执；queued 不等于 Agent 已执行，更不等于完成。
5. 用户可以离线；后续仅主动查询原回执/所选会话最近回执。原生 `delivery_unknown` 保持未知，不推断失败后安全重建。

语音使用 `agent-input.audio.begin`（项目 grant）及 `audio.chunk/end/cancel`；不是把普通 weak reply 升级成执行。最长180秒、最多6MiB PCM；上传/识别限时120秒。取消或失败不自动重试；录音180秒是能力上限而非设备保证，实际内存/网络/音频链路需各平台验证。录音时目录显示租约可能过期，此时草稿仍须重新核对有效目录再发送。真实幅度反馈复用现有采样控件，墨水屏可低频展示。

### 按需查询与缓存

参考客户端选择 **page-only** 而非完整副本：每次最多16个混合 activity/source/usage 投影，只有用户点下一页才继续。不保存终页delta cursor，不把单页当完整缓存。固定快照校验snapshot_id、authorization、watermark、total、offset、expires_at与邻页重复；不额外缓存全部历史ID。服务端仍是对象授权权威。

每次成功查询完全替换之前的可见投影，并建立最长60秒新本地租约；不同资源的旧内容不能因另一次查询被续期。显示获取时间和“非实时”。一次性本地timer只清屏、不联网；同步检查墙钟和单调时间防止挂起后在timer执行前使用过期投影。隐藏、切身份、检测到撤权和隐私操作清屏；请求journal不随清屏丢失。没有常驻连接时无法即时获知远端撤权，本地租约限制旧内容停留，下一次联网由服务端重新鉴权；不宣称离线远程擦屏。

- 空页：本页没有获准事项，不等于全系统没有任务。
- 内容相同：此次读取未变化，不等于任务已完成。
- 断网/超时：保留原操作状态，明确不可达；不显示成功。
- 已显示旧内容：明确旧获取时间；租约到期清除，不伪称在线。
- 长期离线或快照过期：用户主动重取首页，不携带失效页继续。新首页收敛更新/删除。

不要求所有平台都只能缓存60秒；这是当前敏感 Web 参考面的保守预算。真实墨水屏若需要休眠留图，必须另外定义低敏摘要/用户同意/遮挡策略。休眠期间没有CPU擦屏能力、意外断电也可能留图，不能把本地逻辑清缓存说成远程擦除物理屏幕。

### 读态与跨屏

统一 Activity 权威只有 unread/read/dismissed。拉取、缓存、播放、墨水留图不表示阅读。参考面只在用户明确点“标为已读”且收到有效HTTP回执后接受读态；清掉旧固定页，下一次重新查询。另一设备须拥有该对象授权，再通过原Activity ID读取到同一状态。

无WS的page-only模式不发送要求sync_session的 `/v2/sync/received`，不伪造“设备已送达”回执。设备收到、显示、用户阅读、用户批准外部动作分别处理；现有 acknowledged 也不等同 read。

AgentInput 的原消息/回执仍按发起设备及credential binding隔离。同项目另一设备可见会话目录并在明确授权下续问，但不因此获得原设备正文。当前提供“在原 Agent 会话查看”的定位提示，**不宣称跨屏消息已经投递**。正式跨屏发送/目标端显示需要额外的目标对象授权、披露上限、版本绑定与交付回执合同；不可拿客户端链接生成或Execution其他域的share冒充。

### 原请求恢复与并发

Journal仅包含version、binding摘要、requestId、互斥target、phase、storageVersion、receiptRevision、resolvedSessionId、createdAt。不新增存token/正文/结果/音频；宿主自身已有的配对凭据存储策略不因此改变。Web使用IndexedDB readwrite事务完整CAS；读取-比较-写入必须同事务，不能用跨tab无原子性的localStorage拼凑。

先保存再发包；存储失败不发送。网络丢ACK、重启、404或撤权都不证明未接纳，只能保留元数据并查询原ID。旧binding日志隔离保存，不能换身份自动重放。服务端回执revision不能倒退；本地storageVersion跨请求单调递增，旧queued不能覆盖较新的未知回执。同目标草稿修改是新意图，不能拿同requestId悄悄换正文。

首版没有离线队列、自动恢复录音、后台重试或“取消未知请求”按钮。已有网关queue取消/promote/steer仍由原权限和原界面处理；未决操作需要原端核实，不通过删除journal强行解锁。

## 并存与扩展

持续DeviceSession/Monitor继续实时订阅；按需Surface共享同一Activity、来源投影、Agent会话与grant，只选择不同获取策略。通知如启用需说明常驻连接/轮询/伴机中继之一及代价；默认无推送不等于永远禁止通知。

其他按需客户端可以复用同一SDK；非TS固件按相同wire契约移植状态机，复用测试向量与授权负例，而不是复制Agent路由逻辑。板级适配只负责：唤醒、采样、输入动作、持久journal事务、HTTPS/WSS、有限内存显示和睡眠；业务仍由Anyvia与原Agent持有。

## 安全与验收

弱回发依旧只到test-inbox且side_effect_allowed=false；项目提问依赖owner已授权项目；录音不提供额外执行许可。高风险工具确认留在已有强认证/原Agent端。本轮不启用新云、不变更持久凭据、不注册真实控制实例。

必须分别验收：类型/构建、单元与真实网关+合成对端、浏览器、真实模型/STT、板级构建/刷入、实际显示/触控/音频、断电恢复、入网延迟和功耗。不能拿浏览器预览代替墨伴固件，也不能把厂商续航作为Anyvia实测。
