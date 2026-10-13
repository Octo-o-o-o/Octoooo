# Web 独立交叉复核

日期：2026-10-13。fresh 只读 reviewer；候选 HEAD `578de7478fb8336ff016e688c6efff92e18f1372` 加当前 dirty 工作区。核对 HEAD 一致，未修改业务代码或既有变更，仅新增本报告。读过 C:/WorkSpace/AGENTS.md 和 review 技能。未读 .env/真实数据，未调用真实服务或模型。

## 裁决

| 候选 | 裁决 | 严重度 | 结论边界 |
| --- | --- | --- | --- |
| W-01 | confirmed | P2 | 常规无 signal 的 JSON 请求无应用级期限；invalidate/stop 不取消传输。不能推断所有请求均无期限或浏览器永不超时。 |
| W-02 | confirmed | P2 | in-flight 期间唯一末尾更新通知被合并，完成后无尾随 delta。健康 WS、静默 inbox 可停留旧水位。 |
| W-03 | confirmed | P2，规模相关 | 每页重建 pending key Set 的二次累计工作量成立；未证明当前真实用户性能损害。服务端放大归后端合并，不新增编号。 |

## W-01：期限和取消

独立定位：`packages/client/src/client.ts:62` 等待 fetch、`:70` 等待 JSON，均只使用调用方可能传来的 signal；`:44` invalidate 只改代次/清缓存/清 pending。`:196` 返回既有同步 Promise。`packages/client/src/session.ts:83` stop 经 `:87` 调 invalidate，未维护 HTTP AbortController。`apps/web/src/device/device.tsx:46` 组件卸载调用 stop；`apps/web/src/device/main.tsx:11` 以 gateway 为 key 重挂载。换入口因此可恢复 UI/新请求，不能中断旧请求。

内存 fixture 实际 import 当前 `DeviceClient` 源码，注入 fetch 并分两次挂住 headers 与 JSON body，分别 invalidate，下一次事件循环观察：

```json
{"case":"W01","phase":"headers","signalPresent":false,"settledAfterInvalidate":false}
{"case":"W01","phase":"body","signalPresent":false,"settledAfterInvalidate":false}
```

随后主动释放 gate 结束夹具；没有以有限观察宣称无限等待。触发条件是 HTTP 请求/响应体长时间不结束，且没有能解除页面状态的 WS 断线/卸载。`apps/web/src/device/assistant.tsx:42` 和 `tasks.tsx:54`、`:63` 仅在 finally 清 busy；请求不 settle 时无法进入重试操作。失效代次能拒绝迟到结果，是数据隔离反证，不是请求取消反证。

反证与收窄：health/ quota/media 有期限；PresentationClient `packages/client/src/presentation.ts:7` 仅在未传 caller signal 时默认 8 秒，原稿“统一 8 秒”应修正为“默认 8 秒”。这些默认限时路径不计 W-01 主张。浏览器、OS、代理最终超时未验，也没有声称永久资源泄漏或越权。

建议限制：统一请求生命周期取消和覆盖 body 的总期限；合并 caller signal，不能覆盖它。提交超时仍保留同 request/turn ID 与结果未知语义，不能用新 ID 自动重试。验收应覆盖 headers/body 双挂起、身份更换/stop 后 transport abort、迟到结果隔离及写操作去重。

## W-02：尾随同步丢失

独立定位：`packages/client/src/client.ts:196` 对再次 sync 仅返回已有 Promise；`:214` 最后 delta 页立即返回，`:223` 起快照分页结束也不补 delta。`packages/client/src/session.ts:138` auth.ok 发起同步，`:145` 事件调用同一 synchronize，`:153` 每个调用分别注册完成回调，但没有 dirty/rerun 状态。

本次夹具比直接替换 request 更靠近入口：实际 DeviceClient + DeviceSession，内存 EventTarget 模拟 WebSocket；注入 fetch 返回真实 Response，通过正常响应契约校验；auth.ok 启动空快照，在响应 gate 释放之前送 activity.created 帧，再释放 watermark=1 快照。实际输出：

```json
{"case":"W02","requests":1,"callbacks":2,"cursor":"11111111-1111-4111-8111-111111111111"}
```

两次 synchronized 回调没有带来第二次 HTTP 请求。服务器 `apps/gateway/src/modules/sync/application/service.ts:81` 在事务里固定快照水位，`:97` 继续返回该水位，`:100` 最终 cursor 也使用 snapshot.watermark；因此事务完成到 HTTP 浏览器消费结束间的新事件不在已捕获快照中。服务端不是在 HTTP 发送完成后重定水位。

反证搜索：`apps/web/src/device/device.tsx:55` 的 60 秒/visibility 刷新仅限 source/desk/usage，默认 inbox (`:32`) 不在其中。`apps/gateway/src/gateway/protocol-adapter.ts:633` ping 只回 pong；Session 不用 pong 启动同步。用户动作 (`device.tsx:63`)、新的相关 WS 事件、重连会恢复，不保证静默尾部自动收敛。初稿关于 delta 最后页的同类窗口由 `client.ts:214` 和服务端 `service.ts:109` 固定 high 支持；本轮动态夹具只测 snapshot 窗口，没有将 delta 窗口称实测。

影响范围：跨设备创建/已读/撤销事件在请求窗口内发生且后续静默时，收件箱遗漏或保留旧状态；不是权限泄漏。P2 成立，不升级 P1。修复需在 in-flight 收到请求时标 dirty，完成后有界串行追一次 delta；保留代次校验，勿按每帧创建全量快照或并发同步。须再测 delta 尾页、授权变化和停止条件。

## W-03：快照重复扫描

独立定位：`packages/client/src/cache.ts:31` 每页从所有 pending.items 重建 key Set；`:35` 再追加 clone；最终 `:39` 另一次完整建 Map 是必要线性提交。默认 50 项分页 (`apps/gateway/src/modules/sync/application/service.ts:67`) 且客户端 `client.ts:223` 不改 limit。N 为 50 的倍数时，重复扫描已有项数为 `N²/100 - N/2`。

本次直接 import 当前 SyncCache，50 项一页，synthetic item.value 空对象（满足缓存层校验），在已进入 pending 的项上装只计数的 id getter，实测真实后续 map 读取；不替换算法。最终列表数量正确：

| N | 观测 id getter 读取 | 去除最后提交 Map 的 N-50 次读取 | 预期重复扫描 |
| --- | --- | --- | --- |
| 1000 | 10450 | 9500 | 9500 |
| 5000 | 252450 | 247500 | 247500 |
| 10000 | 1004950 | 995000 | 995000 |

最后一页 50 个对象在提交前没有装 getter，故最终 Map 贡献 N-50；此前各页 id 读取来自第31行。计数确认二次工作量，不拿 getter 夹具耗时作为生产性能基准。没有跑浏览器/真实规模、没有预测卡顿时长。

反证：分页确实限制单页传输，不能限制累计 pending 长度；正常小历史成本很小。长可见历史才使性能影响实质化。`apps/gateway/src/store.ts:1119` includeTerminal=true 查询无 LIMIT，但授权 project 仍筛可见项，不能将全部数据库记录数等同设备最终 N。

服务端关联证据：`service.ts:85` 每页 JSON.parse 全快照，`:87` 全量遍历 activity 检查当前授权；这是另一个放大来源，按要求交后端条目合并，不在本报告生成新编号或重复计发现。不能为性能去掉撤权检查。

客户端建议：pending 保存增量 key Set，begin/fail/commit 一起清理；继续拒绝同页/跨页重复 ID。验收必须包含异常分页、重复 key、代次变更，操作计数近线性。无需以本轮未测的真实设备时延作为修复门槛。

## 运行与未验

实际运行：一次 `node --import tsx --input-type=module`，PowerShell 单引号 here-string 输入自建内存脚本；exit 0，Node v22.23.2。无临时业务文件，fetch 全部替换，无 DNS/真实服务访问；WS 为内存 EventTarget，结束调用 stop，无持久任务。夹具使用当前 client/cache/session TS 源码，contracts 经现有本地包导入，未重新构建制品。

未运行：仓库全门禁、浏览器与真实网络、真实网关并发写入、平台原生宿主、真实用户历史规模。结论是三项特定机制独立成立，不是 Web 全产品安全/性能通过声明。
