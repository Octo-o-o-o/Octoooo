# r6 C1 可执行合同候选

这是已通过有限范围 C1 独立只读验收的 1.2.0 增量合同。没有改变旧 1.0/1.1 握手版本集合；旧 `/v1` 全量同步继续存在。`/v2/sync/*` 明确返回 `Octoooo-Protocol-Version: 1.2.0`，其余新增来源/用量资源的封装结构见下表，尚不作为旧 WS 握手版本提供。

## 入口与所有权

|入口|调用方与返回|实现与门禁|
|---|---|---|
|GET/PUT `/v1/owner/devices/:id/query-grant`|owner；完整替换四字段 grant，不是追加|`authorization.ts`、`query-authorization.test.ts`|
|PUT `/v1/owner/devices/:id/parent`|owner；`parent_id` 指定已绑定父设备|独立子身份、只读 scope 子集、父绑定撤销或替换后失效|
|POST `/v2/source-observations`|source token；`{changed,observation[,attention]}`；新当前事实 201，重复/旧观测 200|严格 input schema、持久 journal、乱序不覆盖。成为当前事实（`changed:true`）的上报同时把该 source/instance/host 的实例健康写为 `healthy`，水位取 `source_observed_at`，与 adapter 入库口径一致；重复、迟到与非法上报不推进水位（2026-09-15，此前 hook 经 REST 上报的来源健康恒为 unknown）。健康只推进水位、状态不变时不写同步变更。注意力桥接（2026-09-15）：当前事实从非 `needs_attention`（或首次出现）变为 `needs_attention` 时，创建恰好一条 `urgency:high`、`sensitivity:low`、`source.id=webhook` 的 Activity 并走既有路由/通知路径，响应带 `attention.activity_id`；重复、乱序（`changed:false`）或持续 `needs_attention` 不再创建；离开后再次进入视为新问题再创建一条。事项标题为通用“<来源> 任务等待你处理”，线程名与主机只在正文（summary 呈现不携带）。事项 read/dismiss 不改变来源观测；观测与 attention intent 在同一 SQLite 事务提交；Activity、event 与 intent 关联在下一可组合事务提交，重启恢复 pending intent，不重复建事项。JSONL/通知只在外层提交后发生；外部发送中失去回执记 uncertain，不保证外部 exactly-once，不自动重发。历史扫描默认不登记 intent。|
|GET `/v2/source-observations`|device `activity:view`＋source key grant；`{observations,granted}`|观测新鲜期（2026-09-15/21）：`needs_attention` 30 分钟，进行中/空闲 5 分钟，`completed`/`failed` 不因年龄过期但超过 3 天不再列出；超过或时间超前时 `availability:"stale"`、`reason:"expired"`，保留最后状态。等待批准常持续较久而 hook 无心跳，故单独放宽。任务标题保留来源上报的任务名与会话名；同会话子会话带可选 `parent_native_id`（Codex `parent_thread_id`、Claude/Kimi/GLM `agent-*`/`isSidechain`+`sessionId`、Cursor `agent-transcripts/*/subagents`），列表挂在主会话下默认折叠；只查已授权 source identity；`granted:false` 表示该设备没有任何来源 key 授权，空列表不等于没有任务（2026-09-15 增补，与语音助手 `task_sources` 口径一致）。2026-09-21 起网关默认同机扫描近 3 天 Claude/Codex/Cursor/Grok/Kimi/GLM 及官方 Kimi Code、ZCode、DeepSeek Harness、CodeBuddy、WorkBuddy、OpenCode、Qwen、Qoder 会话元数据并写入本入口，不读 prompt/transcript；hook 仍可覆盖更新的现场状态|
|GET `/v2/owner/source-observations`|owner；增加 `health`|健康状态与最后事实分离|
|GET `/v2/usage`|device `quota:view`＋account/window key grant；`{facts,health:[]}`|弱端账号散列；旧 `/v1/quota` 对 explicit grant 同样过滤；legacy 兼容例外见下文|
|GET `/v2/owner/usage`|owner；`{facts,health}`|按账号/窗口/metric 去重，不相加百分比|
|GET `/v2/sync/snapshot?limit=50[&page=…]`|device `activity:view`；`snapshot-page`|SQLite 一致事务固定投影集合与 watermark|
|GET `/v2/sync/delta?cursor=…[&limit=50]`|同上；`delta-page`|持久变更序列、授权过滤、remove 与显式重新同步|

Grant 精确格式：`{source_ids:string[], activity_ids:string[], source_keys:string[], include_history:boolean}`。每数组最多 128 项；拒绝未知字段、空身份、空白和通配符，去重排序。`source_ids` 授权 Activity 来源；`activity_ids` 精确授权 Activity；`source_keys` 授权归一化来源身份或用量 key。显示名称不参与任何身份匹配。来源任务可用单任务 key（`[source_id, instance_id, host_id, native_id]` 的 SHA-256），或来源身份 key（同一数组但 `native_id` 为空串），后者覆盖该来源之后出现的任务；子设备仍需父设备同样允许（2026-09-14 实现对齐，此前只匹配单任务 key）。`include_history:false` 的来源继承从本次授权的单调 Activity 创建序号开始，删除不会复用序号。

旧 `/v1/quota` 的独立 legacy 设备保留历史兼容行为：具有 `quota:view` 即可读取旧用量投影，不按 explicit source/account key 过滤。需要精确账号限制时，owner 必须显式设置 query grant；不能把 legacy 配对等同最小对象授权。`/v2/usage` 仍按事实的 source/window grant 过滤。

旧设备以 routing 决定的既有对象集迁移，不能因去掉 DND 过滤而突然获得所有历史事项。迁入后的兼容模式持续记录路由允许对象；owner 显式替换后转为独立 query grant。通知创建仍要求路由与对象授权同时允许；读态广播用于同步，不执行上游任务，也不把收到消息算已读。

所有设备 Activity 列表、详情/历史、REST/WS read/dismiss/reply、audio.begin、STT 异步完成、通知适配器、快照及增量都重用对象授权/呈现入口。summary 使用白名单字段，敏感标题为“有敏感事项”，正文为“有更新”，actions 为空，嵌套事件不携带路径/任意扩展字段。手表与子设备强制受限。owner 明文查阅不会使其当前设备自动获得对象操作权。

## 来源模式与局限

本次核对本机 Codex CLI 0.153.3、Claude Code 2.1.259，以及 Codex CLI 生成的 app-server JSON schema。官方依据：[Codex app-server](https://learn.chatgpt.com/docs/app-server)、[Claude Code hooks](https://code.claude.com/docs/en/hooks)。版本、协议样例不是实际私有来源接入证明。

- Codex：`codex-read-transport.ts` 连接调用方明确提供的既有 app-server WebSocket；只做 initialize/initialized 与 `thread/read(includeTurns:false)`。不 spawn 服务、不 resume/start thread、不启动新 turn。notLoaded 保持 unknown，不把磁盘上的会话推断为正在运行。未提供既有受支持服务时不能连接活会话；本轮仅 fixture/合成 transport 验证。
- Claude Code：`claude-observer.ts` 解析明确输入的官方 hook payload；从 session_id 建身份，拒绝未知事件，忽略 transcript_path、prompt、tool_input、错误正文。同时支持明确提供的有界 stream-json 导出；需要调用方提供可信 observed_at/event_id；本轮没有安装真实 hook、扫描 transcript 或读取 Cookie。
- `source-ingestion.ts` 将两类 adapter 的结果/失败写入同一事实与健康层。Codex stop 关闭 transport，超时/迟到结果不能再写入。健康错误不会擦掉最近任务状态。实例健康 updated_at 是健康观测水位，仅更晚观测可更新；迟到/重复 hook 不更新健康，任务失败保持 task status=failed 但观测连接仍 healthy，不污染其他任务。Codex 同线程请求用独立请求世代拒绝被新请求替换的成功/失败响应，不同线程并发互不替换；任务观测和健康均以请求开始时间排序，stop 后不再写健康。能力等级不等同通知可达或 live-control。

可离线重放：

```sh
python3 scripts/r6-isolated.py pnpm exec tsx scripts/replay-source-fixture.ts tests/fixtures/r6/codex-thread-read.json
python3 scripts/r6-isolated.py pnpm exec tsx scripts/replay-source-fixture.ts tests/fixtures/r6/claude-hook.json
```

用量主键是 provider/account/window/metric。`used_percent` 仍是订阅窗（CodexBar / provider-api）；Kimi / GLM 只投影订阅百分比，不写本机 `token_count`。没有订阅百分比的本机 agent（如 DeepSeek Harness、CodeBuddy、OpenCode、Qwen、Qoder）写滚动 `token_count` 窗口 `token:24h` / `token:7d`（1440/10080 分钟，`resets_at` 为空）。同一 agent 内多个模型厂商记在 `account`（如 OpenCode×Anthropic 与 OpenCode×DeepSeek），agent 产品本身是 `provider`（`dsh` 不与 CodexBar `deepseek` API 余额混用）。`token_count` 由 `session-scan` 写入，CodexBar `forgetExcept` 不得删除。先选新鲜来源，再按 provider-api > codexbar-cli > session-scan > fixture，最后按观测时间选取。不同来源同一时刻冲突会标记 conflict；同一 observer 同一时间的不同事实拒绝 409，保留旧事实。显著未来观测拒绝；当前时间早于观测时标 stale。超过 5 分钟标 stale，reset 时间不把值自动清零，unknown 保留 null，132% 可表达超限。健康接口记录未配置/认证失败/部分失败/不可达；当前 CodexBar CLI 通用错误只能归为不可达，不能凭错误字符串断定认证失败。没有实现 provider-api 的真实账号读取。

## 一致同步与缓存

快照物化授权后的 activity/source/usage 投影，在同一事务中固定 watermark。snapshot/page token 15 分钟有效，delta cursor 7 天有效，均绑定 device、binding、generation、scope/profile/父绑定指纹。页面新增/删除不改变旧快照集合；完整全量后 delta 收敛。敏感度或对象来源在分页期间变化时拒绝旧投影。

增量默认 50 项，范围 1–200；超过 10,000 个待追变更、序号缺口、过期、跨设备、旧授权返回 409 `resync_required`。remove 只携带该 cursor 之前见过的对象 ID，未授权 ID 不以 tombstone 泄露。source/usage 投影摘要在同一事务持久化比较；请求时发现时间推进造成过期或优先观测切换，也写入增量序列。重复读取未变化的投影不增加序列，重启保持该比较状态。它是当前状态收敛流，不是每个历史事件的完整重放。变更日志自 2026-09-15 起在每次 snapshot/delta 请求时自动裁剪：先删除已过期的快照与 cursor，再删除序号不超过“最旧未过期 delta cursor 位置与最旧未过期快照水位”中最小值的变更；没有任何存活 cursor/快照时清空到当前水位。序号由 `sqlite_sequence` 单调保持，裁剪不会让存活 cursor 出现缺口；已过期 cursor 本来就以 `expired`/`cursor_invalid` 拒绝并要求全量重取。因此日志最多保留 7 天（cursor 有效期）的变更，运维不需要也不应手工删除该表。

`sync-cache.ts` 在 staging 收完全量前不提交 cursor；中断、错序、重复页或旧 epoch 不覆盖当前缓存。新授权清旧缓存。旧 Web 收到 `authorization_changed` 清投影/详情/草稿并保留有效 token 重连；真正 revoke/auth failure 清 token。旧 socket 和迟到动作响应不能恢复旧投影。Mac 通知客户端在授权/连接失效时取消待处理子进程并清理可移除通知，每次 fallback 前重新取当前允许投影；查询 sync 只同步/清理通知缓存，只有已路由的 activity.created 可创建通知，context 切换的 notification.policy.changed 取消待处理通知；已由系统呈现的 osascript 通知无法保证撤回，不能把取消称为系统通知撤回证明。r6 原生消费者已并入本仓 surfaces/ 的对应平台工程，分别实现平台缓存与生命周期处理；不是复用此 TypeScript reducer，也不代表真实来源/设备已验收。

## 独立验收入口

`tests/query-authorization.test.ts`、`tests/presentation.test.ts`、`tests/source-observations.test.ts`、`tests/sync.test.ts`、`tests/r6-contract.test.ts` 与已有 CORE/quota/audio/idempotency/browser 测试共同覆盖。独立验收应逐出口核源码和负例，不能只因测试通过批准。前五轮独立 verdict 均为 RED，原始结论见 artifacts/r6/C1-review-1.json 、C1-review-2.json 、C1-review-3.json 、C1-review-4.json 与 C1-review-5.json。第六轮独立 verdict 为 GREEN（artifacts/r6/C1-review-6.json），固定候选见 C1-candidate-6.json；仅放行 S2–S4 依赖施工，不代表全产品或实机通过。
