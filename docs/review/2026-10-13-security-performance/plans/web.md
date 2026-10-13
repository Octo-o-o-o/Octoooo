# Web 端实施方案

实施入口：[对应 prompt](../prompts/web.md)。证据：[初审](../raw/web-audit.md)、[交叉复核](../raw/web-cross-review.md)。最终裁决以[合并清单](../02-findings-and-decisions.md)为准。

## W-01：请求期限与身份生命周期取消（P2）

`packages/client/src/client.ts` 的普通 JSON request 没有默认期限，会话 stop/invalidate 只增加 generation 而不取消旧传输。HTTP 挂起但 WS 仍健康时，syncPending 和提交 busy 可以长期不结束。媒体、health、quota 等已有各自期限，不把它们算作同样缺失。

合并 caller signal、按操作定义的总 deadline 与身份代次 abort，覆盖 fetch 等响应头和读取 JSON body 两阶段。bind/stop/撤权中止旧请求，同时保留现有迟到响应代次检查。超时并不证明写操作未执行；Agent 请求必须保留原 request/turn ID，进入既有未知结果查询流程，不能自动生成新 ID 重发。

定向测试：头部不返回、body 不结束、调用者取消、超时与撤权同时发生、旧请求迟到、重连后新请求成功。计时采用可控时钟，不等待真实网络长超时。确认 busy 有终态、旧 signal 被 abort，且没有重复业务提交。

## W-02：保留同步过程中的尾随更新（P2）

单飞合并请求是正确方向，但当前同步中收到更新只返回旧 promise，缺少“这一轮结束后再查一次”的标记。固定快照水位之后发生的一次新事件可能先到 WS，再被旧 snapshot 覆盖/遗漏；默认 inbox 没有一分钟兜底刷新。

实现有界 dirty/rerun 调度：同步中若有新更新，当前轮结束后从权威 cursor 再读取一次 delta；持续高频更新合并成有限串行轮次，适当让出事件循环。所有轮次服从同一身份/连接代次，中止后不能自发重启。避免用每个消息并发拉一次快照或给所有页面加高频轮询掩盖丢信号。

测试须暂停已捕获 watermark 的 snapshot 响应，注入唯一一条创建/已读通知后不再发其他事件，然后释放响应，最终必须补 delta 收敛。再测 delta 最后一页窗口、事件风暴、stop、换身份及错误重置。Web 与桌面内嵌 Device 都消费此 SDK，需同时验证。

## W-03：快照去重索引增量维护（P2）

`packages/client/src/cache.ts` 每页从所有 pending.items 重建 key Set，页大小固定时重复工作近似 O(N²/P)。把 key Set 纳入 pending snapshot，与 items 同代次维护，逐页插入并检测重复；失败/失效/提交时一起释放。不能取消跨页重复 ID 校验或把未完整快照提前作为权威缓存。

用 1k/5k/10k 合成对象比较 key 访问次数及峰值内存，目标是累计 O(N)，毫秒只作为对应环境实测附录。覆盖同页/跨页重复键、错误 offset、空中间页、失效和重新开始。服务端 snapshot 的关联重复全扫描由[后端方案](backend.md)独占修复，保留对象授权变化检测。

## 交付边界

实现权威在 `packages/client/src` 和 `apps/web/src`，不手改 `web/client.js` 或兼容 facade。修改 SDK 后执行受影响包构建、生成浏览器制品与漂移检查；按实际影响执行定向 Node/浏览器测试，shared contract 改动按贡献指南扩大验证。

官网 `anyvia-site` 没有本轮证实的越权/XSS，因此当前 prompt 不重写官网，也不覆盖正在进行的设计改动。本轮未跑三引擎、真实慢网或低端设备基准；实现交付必须分开说明这些结果。W-01/W-02 同文件相邻，建议同一实施者串行做，W-03 独立小变更验证后整合。
