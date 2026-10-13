# Web 安全与性能只读审计原稿

日期：2026-10-13。候选：HEAD `578de7478fb8336ff016e688c6efff92e18f1372` 加当时 dirty 工作区。当前官网 `anyvia-site/index.html` 已修改，相关 JS/CSS/guide/_headers 多为 untracked，均按当前文件而非仅 HEAD 判断。没有覆盖任何既有改动。

结论：3 项 P2 候选（连接稳定性 1、同步正确性 1、规模性能 1），没有在本次实际覆盖内确认可利用的越权或 XSS。此稿是首轮发现与反证，不是 fresh 独立复核结论，也不是全仓逐行审计。高影响判断仍交由主审安排的 fresh 只读会话核验。

## 范围与证据档位

已读 C:/WorkSpace/AGENTS.md、README.md、CONTRIBUTING.md、review skill 及其正文/运行位置约定。没有进入 WSL、启动网关或真实 Agent、读取 .env/真实数据、访问真实服务、运行真实模型、改业务代码。

真正深读：
- packages/client/src/client.ts、session.ts、cache.ts、presentation.ts：认证请求、响应绑定、失效代次、同步分页、WS 生命周期、音频及媒体预算。
- apps/web/src/device/main.tsx、device.tsx、tasks.tsx、inbox.tsx、assistant.tsx、resources.tsx：入口、授权变化后清空、写入不确定态、刷新机制。
- apps/web/src/shared/origin.tsx、endpoint.ts、device-identity.ts、desktop.ts、activity.tsx、microphone.tsx、pcm.ts、encrypted-drafts.ts：凭据迁移、网关绑定、麦克风释放、加密草稿作用域/AAD/事务/锁。
- apps/web/src/offline/main.tsx、apps/web/draft-offline-plugin.ts、apps/web/vite.config.ts：离线安装、缓存白名单、worker 范围与升级。
- apps/web/src/presentation/device.tsx、playback.ts、zip.ts：资源校验、停止/租约/去重、ZIP 边界。
- apps/gateway/src/modules/sync/application/service.ts、modules/activity/application/device-query.ts、gateway/activity-http.ts；store.ts 中 listActivities/getActivity；protocol-adapter.ts 中 ping 与静态 CSP 相关路径。
- 官网 app.js/site.js/device-links.js/appearance.js/_headers；index.html 当前入口和脚本引用；guide.html 的脚本/innerHTML/外链路径抽查。

检索/部分阅读：device dashboard/usage、现有 tests/device-client.test.ts 与 tests/web-products.test.ts 的相关测试名称/部分上下文、官网样式资源引用。没有将它们标为逐行深读。

未验：真实 Chromium/Firefox/WebKit 运行、浏览器离线冷启动/升级、真实数据规模、真实慢网/代理、GPU/低端设备画像、线上官网响应头/CDN配置、Owner 全部业务面、网关全部鉴权实现、所有 native bridge 平台。未跑全门禁；仅运行下述纯内存 Node/tsx 夹具。legacy 仅核对现行迁移/缓存清退边界，未作为现行 React 主产品重复审计。

## W-01 — 常规 JSON 请求没有截止时间，使同步或提交长时间卡住

- 严重度：P2，稳定性/资源生命周期；不是已确认的信息泄露或鉴权绕过。
- 位置：packages/client/src/client.ts:58、62、44、195–203；packages/client/src/session.ts:96、148–159；apps/web/src/device/assistant.tsx 的 execute/finally；apps/web/src/device/tasks.tsx 的 send/refresh。
- 前提：API 请求已经开始，但响应头或 body 持续不结束；WS 可继续健康（例如不同代理路径/流出现故障），因此没有 close 事件解锁。
- 路径：sync 调用 request 时未提供 signal；request 直接 fetch 并 await response.json。syncPending 在 promise 结束前一直保留，后续 WS 更新与 refresh 只拿同一 promise。Assistant/Tasks 的 busy 同样只在 finally 解除。invalidate/stop 改代次而不 abort 原请求；代次检查只有 fetch/json 返回后才能运行。
- 影响：界面可能仍显示已连接而同步不再推进；用户提交长期处于忙状态，无法进入已有的“结果未知/用相同ID恢复”流程。重新连接能创建新请求，但旧连接资源仍依赖浏览器/网络自行结束。
- 反证：health 有 5 秒、quota 有 8 秒、media 有 10 秒限制；PresentationClient 统一提供 8 秒请求期限，所以不把这些 API 计入此发现。WS close/error 的重连可解除 syncPending；但不是 HTTP 专属挂起的可靠恢复。浏览器/OS最终网络超时可能结束请求，但源码没有应用级上界。
- 纯内存实测：以注入 fetch 返回永不完成的 Promise，调用两次实际 DeviceClient.sync，输出：
  `{"case":"hanging-request","calls":1,"signalPresent":false,"samePromise":true}`
  随后 invalidate 输出 `{"case":"invalidate","signalPresent":false,"calls":1}`。没有访问 fixture.invalid，fetch 被替换；没有等待或宣称观察了无限时间。证据确认缺少 signal 和共用挂起请求；真实浏览器最终超时未测。
- 最小修复：在 SDK 常规 request 合并 caller signal、按请求用途的总期限与会话生命周期 abort；失效时取消旧代次传输。超时写操作保留原 request/turn ID 及“不确定”语义，不能自动以新 ID 重发。
- 验收：挂住响应头、挂住 JSON body 两种夹具；期限后 busy 可解除，sync可恢复；stop/换身份中止旧请求；迟到响应不能回写；提交超时继续同 ID 查询/恢复，不产生重复派发。
- 现在价值：多端远程访问和设备网络波动属于现有主路径；修复集中于 SDK，可同时改善多个 UI。

## W-02 — 同步中的更新信号被合并后没有尾随同步，收件箱可停在旧水位

- 严重度：P2，同步正确性/可见状态；没有证明权限泄露。
- 位置：packages/client/src/client.ts:195–203、206–230；packages/client/src/session.ts:140、145、153；apps/web/src/device/device.tsx:55–58；关联服务端 apps/gateway/src/modules/sync/application/service.ts:67–101。
- 前提：首个 snapshot 在服务端已经捕获 watermark，HTTP响应尚未在浏览器结束时发生新 activity/read/dismiss 变化，其 WS 更新帧先抵达。
- 路径：新 WS 帧调用 synchronize，但 syncPending 已存在，返回旧 promise；snapshot 完成后 SDK直接结束，不用其 cursor 再取 delta；也没有 dirty/rerun 位。两个调用最终都通知同一份旧缓存。
- 影响：新事项暂不出现或别处已读仍为未读；若之后没有任何相关事件，停在 inbox 的设备不会自行收敛。更大快照/慢网络扩大竞争窗口。
- 反证：服务端 snapshot 水位是明确的一致快照，后续 delta 能正确补齐，所以不是服务端漏写。后续 WS事件、重连、用户 read/dismiss 操作和 source/desk/usage 的60秒刷新可能补回；默认 inbox 不在这个周期刷新名单。不能以“最终另有事件会来”否定静默尾部遗漏。delta最后一页的HTTP返回窗口也有类似竞争。
- 纯内存实测：真实 DeviceClient，替换 request 为可手动释放的 Promise；sync启动后再次sync模拟WS帧；释放水位1的完整空快照。结果：
  `{"case":"event-during-snapshot","requests":1,"synchronizedCallbacks":2,"cursor":"cursor-at-1","pending":null}`
  没有第二次 delta 请求。夹具验证 SDK 合并行为；服务端捕获水位的真实顺序来自上述源码，未在浏览器网络中重演。
- 最小修复：将 in-flight 期间的同步请求记为需再同步，当前批结束后至少再执行一次 delta；持续事件用有界 coalescing 循环和代次栅栏。避免给每帧排一份全量快照。
- 验收：捕获快照后注入一次创建/已读事件、停止其他事件、再释放响应，必须从旧cursor补delta并收敛；再覆盖delta最后页窗口、换身份、撤权和停止；保证无无界并发同步。
- 现在价值：不需要攻击者或大数据就能触发，影响产品核心“跨屏状态一致”。

## W-03 — 客户端每页重扫此前快照项，长历史冷启动产生二次增长的工作量

- 严重度：P2（规模相关；不升 P1），性能。
- 位置：packages/client/src/cache.ts:31–35；packages/client/src/client.ts:222–230。关联服务端：apps/gateway/src/modules/sync/application/service.ts:55、67、85–94；apps/gateway/src/store.ts:1119–1125。
- 前提：设备有较长的可见历史且发生冷启动/重连导致快照重建。服务端 listActivities(true)包括终态历史，没有 SQL LIMIT；默认同步页大小50。未查看用户真实数据，不断言当前用户已达到特定规模。
- 路径：acceptSnapshot 每页用 pending.items.map 建立新的完整 Set，只为检测下一页重复ID。N项、页宽P下重复遍历约 N²/(2P)，产生重复字符串与Set垃圾；所有快照仍驻留内存。每页服务端还JSON.parse全量快照并遍历全量activity重新校验授权，属于关联放大，交主审与后端稿合并。
- 纯内存实测：直接调用实际 SyncCache.acceptSnapshot，50项/页，synthetic title，完整合法的缓存层分页语义，最终 list长度正确：
  | 项数 | 页数 | 重复映射已有项次数 | 本机单次耗时 |
  | --- | --- | --- | --- |
  | 1,000 | 20 | 9,500 | 6 ms |
  | 5,000 | 100 | 247,500 | 47 ms |
  | 10,000 | 200 | 995,000 | 160 ms |
  次数按每页真实 pending 长度求和；毫秒是一次 Node22/Windows本机执行，不是浏览器基准，不含网络、JSON schema、React渲染与数据库。没有据此外推真实设备卡顿秒数。
- 反证：分页限制每个响应大小但不限制累计快照，也不消除跨页重复扫描。小数据下成本很小；Set重复检查本身是必要校验，问题在每页重建。
- 最小修复：pending快照维护增量 key Set，在accept/失效时一起维护/丢弃，使重复检查O(N)。服务端另行优化快照存储/授权版本栅栏，不能为性能删除对象撤权检查。
- 验收：重复ID跨页仍拒绝、异常页/代次切换清理Set；用1k/5k/10k/更大synthetic快照确认累计key访问接近线性；服务端优化须保留分页间授权变化拒绝。
- 现在价值：SDK修改小且可独立验证；长历史成长后不再给每次重连增加二次处理成本。

## 排除与暂不列入

- React activity/title/body等经文本渲染。官网 app.js的innerHTML来自硬编码示例事实；guide抽查的innerHTML来自本地固定字典/data属性，没有发现URL/网络/用户输入到这些sink的路径。缺CSP本身不充作XSS证据。
- DeviceClient限制HTTPS或loopback、拒绝跨origin路径、redirect:error、credentials:omit；仅允许device API前缀。UI隐藏按钮不替代授权，activity-http实际authorize及query投影已有后端检查；此覆盖不表示所有网关鉴权已验。
- identity按gateway绑定，legacy凭据仅同origin且有embedded meta时迁移；未把普通localStorage设备token直接等同于已成立漏洞。Owner桥限制127.0.0.1、/owner和顶层frame；各原生宿主实现由其他审计负责。
- Device SW精确静态URL白名单、跳过Authorization；Owner离线SW不缓存API或Owner HTML，独立离线scope。未发现缓存私人响应路径。设备SW缓存版本只hash文件名可能漏pcm-capture.js独立更新，当前网络优先会取新资源、后续离线资源更新语义需浏览器验证，未列正式发现。
- 草稿采用独立口令PBKDF2/AES-GCM、随机IV、对象/用途/身份AAD，明文不进入SW；显式开启、严格事务、代次/删除版本检查、隐藏页锁定。没有声明密码学证明或浏览器所有实现均已通过。
- 图片manifest限制像素/边长，PNG校验IHDR与hash后才decode；音频/图片读取有字节与时间预算，释放bitmap/blob URL等清理可见。不把所有媒体统一当成无界解码。
- ZIP有16MiB/32文件和文件名/CRC检查；未完整校验中央目录，但当前局部读取如何造成高影响安全后果未证实，因此不列ZIP漏洞。
- 官网在线托管、响应头、第三方资源权属不是本轮实测；任何线上发布结论均未作出。
- 现有测试含断线重连、撤权迟到响应、离线缓存和媒体场景；名称检索不是本轮运行通过，也没有找到可反证上述特定挂起/尾随竞争夹具的测试证据。

## 复核入口

主审应优先让 fresh reviewer 对 W-01/W-02 用独立延迟响应夹具证伪。W-03的客户端算法计数已直接验证，服务端放大与后端稿归并；勿将两份稿重复计为两个独立性能问题。

