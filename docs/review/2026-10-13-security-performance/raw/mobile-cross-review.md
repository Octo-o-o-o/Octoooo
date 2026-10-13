# 移动端原稿独立交叉裁决

日期：2026-10-13。独立 reviewer：cross_mobile。候选 HEAD `578de7478fb8336ff016e688c6efff92e18f1372` + dirty 工作区；复核时 `git status --short -- surfaces/mobile` 无输出。只读核源代码，仅写本报告，原稿保留。已读工作区 AGENTS、surfaces/README 和 review 技能。未读真实秘密/数据库，未远程、联网请求、调用模型、签名、部署或运行移动 SDK。Windows Node 内存夹具不是 Android/Harmony/iOS 运行证据。

## 裁决摘要

| 项 | 裁决 | 级别与价值 |
|---|---|---|
| M-01 | confirmed，严格限定 open/restore 与 mediaStores 调用链 | P1 可用性；优先修 |
| M-02 | narrowed：启动取消竞态成立；普通 UI 取消入口与后台录音效果须分开 | P2 隐私/生命周期；中高 |
| M-03 | narrowed：陈旧页面状态及后台新轮询成立；已有请求在 stop 被销毁 | P2；中 |
| M-04 | confirmed 算法复杂度；移动端耗时未验 | P2 性能；中高 |
| M-05 | narrowed：缺少预览像素预算成立；未证明 iOS OOM | P2 条件性能加固；中 |
| M-06 | narrowed：429清凭据逻辑成立，默认网关触发未证实 | P3 条件 backlog；低至中 |

## M-01

`surfaces/mobile/android/core/src/main/java/org/octoooo/r6/EncryptedInputDraftStore.kt:31` 只接受 drafts/outbox/media 三个目录。`PersonalNativeInputController.kt:34` 的 media-index 和 media-outbox 两个名称都不在其中；第一个非法参数即同步 require 失败。`:49` 读取旧文字，`:51` 无条件调用 mediaStores，`:53` 才把旧文字发布到 state，`:54` 捕获为解锁错误。因此在非 readonly、容量等前置检查通过且调用未取消时，文字旧稿也无法正常恢复。没有自动损坏证据。

反证边界：`:56` edit 使用合法 stores 保存，`:67` importSharedText 使用合法 stores，`:139` send 在无 media 时不调用 mediaStores；不能说所有文字编辑/发送失败。mediaStores 的确定性拒绝是静态语言语义证据，未执行 Android Keystore/构造器。修复需统一允许名称并测试实际工厂，不应移除目录约束；错误分类也需保留真实存储故障。真实解锁后纯文字恢复和图文重启恢复是必要验收。

## M-02

`surfaces/mobile/harmonyos/entry/src/main/ets/model/VoiceCapture.ets:14` await create、`:34` await start，直到 `:35` 才保存 capturer；`:40` stop 只处理已保存引用，`:50` cancel 没有代际。独立读取实际 .ets，以 TypeScript transpileModule 转成 CommonJS，在 Node VM 注入延迟 createAudioCapturer；start → await cancel → resolve create → await start 得到：

```json
{"test":"independent deferred create cancel","startResult":true,"starts":1,"releases":0,"ownsCapturer":true}
{"cleanupReleases":1}
```

fixture 已释放模拟对象，没有真实录音。`pages/Index.ets:213` 离组件直接 cancel，`:1034` 权限完成后未检查页面/前台有效性，`:1036` 迟到 start 成功仍进入 recording。`:179` background 没有调用 capture cancel。隐私前提是已授予麦克风权限、该异步窗口存在且 OS 允许完成启动；不声称锁屏/后台必然录音、无限录音或外传。

进一步收窄：`:1079` UI voiceCancel 在 recording 前直接 return；`:1055` 手势抬起同样在 recording 前 return。故原稿的“启动中用户取消”不等于已执行底层 cancel；底层竞态用离组件 cleanup 可达，普通手势启动窗口另表现为松手后迟到开始。`:1039` 在启动成功后重设取消状态，已有 attempt guard 只保护后续识别，未覆盖启动。修复需覆盖权限、create、start 三个 await 边界及失败释放；仅给 cancel 加 stop 不足。捕获层硬时限/字节上限有价值，但不能据此声称后台无限持续已复现。

## M-03

`pages/Index.ets:172` 断连回调只清 speech/avatar；`:142`–`:150` 的项目目录、会话和 voiceLines 未清，`:1002` 旧目录/提示非空就拒绝刷新，`:1279` 展示 voiceLines 没有 connected guard。换绑前旧页面内容残留可静态确认；它包含用户输入和已取得的回复，不能统称全部是服务端授权机密。

关键反证：`model/SurfaceClient.ets:116` stop 会 destroy 全部已登记 HTTP 请求，`:114` 增 generation，`:117` 清标准同步缓存。因此否定“stop 完全不取消在途 HTTP”的扩大解释。仍成立的是 `Index.ets:179` background 未清 queueTimer，`:1148` 每2秒新发请求；SurfaceClient `:238` 只要求 credentials，而 stop 保留 credentials。若系统继续调度 JS，新的 poll 能绕过这次 stop 的请求销毁。`:119` disconnect 清 credentials 后，新轮询只会本地失败，不会继续带失效 token 请求。

`:211`–`:215` aboutToDisappear 确实清 timer，不能把后台自动等同于组件销毁，也不能断言所有后台场景都持续请求。`:1151` promise 回调无绑定/session epoch；恰已完成或稍后新建的请求仍需防止陈旧写回，但不声称被 destroy 的每个请求均会成功。服务端逐请求授权不受影响，不是授权绕过。修复应同时清远端派生 UI、停止队列 timer、保护迟到回调；必要真机前后台/重配对验收尚未执行。

## M-04

三端实际语句分别是 `surfaces/mobile/apple/Sources/OctoCore/SyncCache.swift:103`、`surfaces/mobile/android/core/src/main/java/org/octoooo/r6/SyncCache.kt:40`、`surfaces/mobile/harmonyos/entry/src/main/ets/model/SyncCache.ets:71`：每页对 staged 的全部旧元素重建 set。固定 B=50，N可整除B时旧key遍历为 B*m*(m-1)/2 = N²/(2B)-N/2。独立内存计数为 N=1000→9500、10000→995000、20000→3990000；这次没有重复原稿毫秒 benchmark，也未把操作计数包装成实际 SyncCache 平台运行。

`apps/gateway/src/modules/sync/application/service.ts:55` 收集可见集合，`:67` snapshot 默认50，分页后返回总量，无此处总条数硬帽。大集合前提合理，但真实日常历史规模未测，移动耗电/掉帧未测。增量同步和小集合是减轻因素，无法改变快照算法。维护随 staged 失效的 key set 可线性去重；必须保留重复键拒绝、失败整体失效、原子发布。

## M-05

`surfaces/mobile/apple/App/PersonalArtifactsPane.swift:23` body 中 UIImage(data:)，`:24` PDFDocument(data:)，`:26` PDF缩略图。`Sources/OctoCore/PersonalArtifactClient.swift:8` 有16MiB字节及来源标签限制但没有像素预算。不能把 UIImage 构造即称为立即完整像素解码，更不能从代码推断必然 OOM；图片显示阶段的峰值取决于 UIKit/ImageIO，实现和真机效果未验。

服务端反证检查没有推翻可达性：`apps/gateway/src/adapters/sqlite/personal-artifacts.ts:39` 允许 owner_import/unverified，`:54`–`:60` 从 ready attachment 取 MIME/长度/hash；不只可信 agent producer。`personal-device-artifacts.ts:23` 的授权检查限定精确版本和16MiB，未限制像素。`personal-attachments.ts:135` 检查名称、MIME格式和字节数，`:159` 的 media guards 参数可选；普通 owner/agent 成果不必经过设备图片上传净化。因此“可信 producer 必然排除大像素图片”反证不成立。

保留为需本人导入/共享精确版本的性能加固，不包装成匿名攻击或已复现安全漏洞。服务器接受不代表高维图片在 iOS 一定被完整解码；像素头校验和有界缩略图能降低预算，PDF复杂度还需独立测试，不能靠图片限额解决所有 PDF 成本。实际价值中，优先级低于确定阻断项。

## M-06

`surfaces/mobile/android/core/src/main/java/org/octoooo/r6/SurfaceClient.kt:259` 把429提升为 HttpFailure；`:365` 对非409 HttpFailure stop/credentials=null/vault.clear；`:350` 与`:357` 是 snapshot/delta 请求，逻辑条件成立。generation变化或取消可让 catch 提前退出（`:363`），不能说所有429都必然清配对。

搜索 gateway/sync 的429来源，仅看到 assistant、MCP、runtime容量等其他路由；不能拿这些证明同步路由会429。默认 ConsistentSync 无已证实429产生路径，外部代理/自定义实例需另有部署证据；本轮未读取配置秘密或访问真实入口。故从一般 P2 收窄为 P3 条件 backlog，尚不应与默认部署确定故障同优先级。429应保留绑定并有界退避，401/403仍清失效身份，409仍重新快照；需模拟429→200检验原 binding 保留。未执行 Android HTTP/Keystore fixture，不宣称运行复现。

## 完成边界

六项均已独立查原代码及替代清理路径；仅 M-02 运行了实际源码转译的 mock，M-04 运行了独立复杂度计数。没有平台构建/真机性能/生命周期保证，亦无总体 GREEN。业务文件无修改，未改原稿。

