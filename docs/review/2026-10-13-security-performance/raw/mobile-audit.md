# 移动端安全与性能审计原稿

日期：2026-10-13。候选：`578de7478fb8336ff016e688c6efff92e18f1372` 加当前工作区。此次检查时移动端没有列入 `git status --short` 的修改；仓内网站、Windows 和其他审计产物的在途修改未碰触。审计者：mobile 子代理。只读业务代码，仅写此报告。适用 review skill 的 audit 规则；高影响项尚待父代理安排的 fresh reviewer 独立证伪，不把本原稿视为 GREEN。

## 范围与证据级别

已读 `C:\WorkSpace\AGENTS.md`、根 README、surfaces/README、r6 profile、项目语音方案相关边界。Windows 无 Apple/Harmony 真机运行、签名或安装验收。本轮没有远程连接、真实网关请求、模型请求、真实秘密读取、依赖安装或业务改动。

覆盖按链路盘点，不声称所有 UI 文件逐行全审：

| 范围 | 实际检查 | 未验 |
|---|---|---|
| Apple iOS/iPadOS/Watch | Endpoint、CredentialVault、SurfaceStore 连接/鉴权/同步/推送/个人输入/成果的关键实现，完整 SyncCache、个人摘要/成果下载客户端、加密草稿、输入与媒体 outbox；App/Watch 生命周期、个人语音、成果展示、Watch handoff、Siri settings/runner/detail | 全量 Swift 编译、Keychain entitlement、后台/锁屏真实行为、APNs 到达、ImageIO/PDFKit 性能、其他 UI 分支 |
| Android companion/display/Wear | 完整 SurfaceClient、Endpoint、Identity、CredentialVault、SyncCache 同步部分、加密草稿、输入/媒体 outbox、PersonalNativeInputController 主要入口、成果 controller/preview、FCM/PushRegistration、manifest、MainActivity 相关生命周期、WearActivity | Gradle/instrumentation、Keystore/生物识别、真实摄像头/麦克风/FCM、设备耗电；未全量逐行读 DisplayMedia/PresentationSpeaker |
| HarmonyOS | 完整 SurfaceClient、CredentialVault、SyncCache 同步部分、VoiceCapture、GT3Bridge/GT3Protocol；Index 的生命周期、语音启动/取消/队列/项目发送/界面展示链路 | DevEco 构建（现存签名配置不触碰）、ArkUI/NetworkKit/AudioKit 真机时序；完整 DisplayLibrary/Presentation 未逐行审 |
| 共用/Gateway | 1.2.0 同步合同、resourceReadHttp、ConsistentSync；agent-input HTTP 入口/协议适配器 TLS guard；个人成果 HTTP 和 adapter 授权/下载/revoke | Gateway 全量安全由其他审计分支负责；未把 facade 当实际实现 |
| GT3 | Harmony 伴机桥、独立 child credential、分页摘要、租约与包限额 | Lite SDK/签名/实体通道；HuaWei_GT3 Python/JS 合成宿主未重新执行，不以其替代真实产品 |

## 发现

### M-01 / P1 / 可用性附带发现（非安全漏洞或性能瓶颈）：Android 新增媒体存储目录不在 allowlist，连纯文字草稿恢复也确定失败

- 定位：`surfaces/mobile/android/core/src/main/java/org/octoooo/r6/EncryptedInputDraftStore.kt:31`；`PersonalNativeInputController.kt:32`、`:34`、`:51`、`:86`。
- 触发：companion 已解锁，打开个人输入草稿。`open()` 成功读取文字后，无条件执行 `mediaStores()`；其第二个 store 使用 `anyvia-input-media-index-v1`，第三个使用 `anyvia-media-outbox-v1`。构造器只允许 drafts/outbox/media 三个旧目录，第二个即 `require` 失败。故没有图片的正常文字草稿也不能呈现恢复值；导入图片、另存图文、上传/核对亦被同一构造器阻断。
- 影响：正常用户被误导为“请完成本机解锁”，重复解锁不能恢复功能。旧文字在发布到 state 之前失败，UI 保持空文本；用户继续编辑时还可能把看到的空稿当成新稿（未证明自动覆盖，不声称自动数据损坏）。
- 已有防护/反证：目录 allowlist、noBackup、AEAD、CAS 均是正确安全目标；不存在该 controller 的替代 store 工厂或允许这两个目录的分支。现有 EncryptedInputMediaStore 单测覆盖存储抽象不能证明 Android 实际构造链成功。共享文字导入存在独立保存路径，不能据此说所有文字发送均失效；问题特指 open/restore 和所有 mediaStores 调用。
- 验证：从实际源码提取构造器 allowlist 与 factory 参数作集合差，输出 rejected 为 `["anyvia-input-media-index-v1","anyvia-media-outbox-v1"]`；非 Android 运行测试。源码路径确定，需 fresh 复核和设备/模拟器回归。
- 修复：统一受允许目录定义；保留 allowlist，加入正确 index/outbox 名称并检查容量、加密域隔离。错误不要一律归为解锁失败。
- 验收：真实 store factory 构造所有目录；无图片旧文字打开保持原文；图像保存→重启恢复→上传原请求状态核对；错误目录仍拒绝；不发模型请求即可验。
- 现在价值：高。阻断已接入的核心本机草稿恢复；应先于视觉和微性能优化修。

### M-02 / P2 / 安全：Harmony 麦克风启动没有取消代际，取消/离页后异步启动仍可成功

- 定位：`surfaces/mobile/harmonyos/entry/src/main/ets/model/VoiceCapture.ets:13`、`:35`、`:39`；`pages/Index.ets:179`、`:213`、`:1029`、`:1036`、`:1078`。
- 触发：`audio.createAudioCapturer()` 尚未完成时调用 `cancel()`，或申请麦克风权限/启动过程中用户离页。`capturer` 仅在 await start 完成后赋值；cancel 看到 null，无法取消待启动实例。Index 的 start promise 也没有页面/前台代际 guard。后台回调仅停播放和 SurfaceClient，没有 cancel capture。
- 影响：用户取消/离页之后麦克风仍可开始采集；重复点按启动还可存在多个 in-flight create。`readData` 累积无自身字节/时限硬上限，15 秒上限只由 UI timer 驱动，后台 timer 行为不能充当捕获层保证。未声称 OS 必定允许无限后台录音或录音已外传。
- 已有防护/反证：系统麦克风权限、界面 15 秒上限、aboutToDisappear 调 cancel、已建立 capturer 的 stop/release 有实现；这些均不能处理“cancel 早于 create resolve”。Apple PersonalVoiceDraftPane 有 generation/scenePhase 校验，不能替代 Harmony。
- 验证：将实际 VoiceCapture.ets 用仓内 TypeScript 转译，在 Node VM 注入延迟 create 的 mock AudioKit。执行 start → await cancel → resolve create → await start；结果 `result:true, startedAfterCancel:1, released:0, stillOwnsCapturer:true`。验证后再次 cancel 释放 mock。没有真实录音。
- 修复：捕获层保存启动 promise/代际，cancel 先使代际失效；每次 await 后校验，迟到实例立即 stop/release；后台/离页/权限回调共享取消状态；capture 层硬限字节/时间。
- 验收：权限弹窗期间取消、create/start 延迟期间离页/锁屏/后台、连续点按，均不留下活动采集；旧 promise 不改新页面状态；满限自动关闭。
- 现在价值：中高。隐私敏感链路，代码已存在且入口可达；Harmony 实机未验，不能声称发布环境已复现。

### M-03 / P2 / 安全与性能：Harmony 项目对话状态与队列轮询跨断线/清配对保留

- 定位：`surfaces/mobile/harmonyos/entry/src/main/ets/pages/Index.ets:172`、`:179`、`:1002`、`:1085`、`:1124`、`:1146`；`model/SurfaceClient.ets:236`（request）、`:119`（disconnect）。
- 触发：曾通过有效设备授权取得项目会话/回复后，连接失效、设备撤销或用户清配对；Index 的 state 回调只清 speech/avatar，`voiceLines`、`voiceProjects`、`voiceSessions`、`voiceSession` 不清。voiceLines 的 ForEach 仍无 connected 条件；catalog 只要旧数组非空便直接 return。后台回调没有清 queueTimer，stop 保留 credentials；request 只查 credentials 不查连接/前台。
- 影响：旧授权会话文本留在语音页面；换绑定后旧目录妨碍加载新目录。已启动 queueTimer 在 JS 未被 OS 挂起时每 2 秒继续请求；15 秒 read timeout 下无单飞约束，可以重叠多个请求。失效响应也没有 UI 代际检查，晚到结果可写回旧会话数据。
- 已有防护/反证：Gateway 对每次 agent-input 请求做 TLS/loopback 与设备/项目授权校验（`apps/gateway/src/gateway/protocol-adapter.ts:451`，agent-input-http），所以这不是绕过服务端授权或任意控制远程会话。clear 配对将 credentials=null 后新轮询会失败；但已存 voiceLines 不消失。aboutToDisappear 会 clear timer，普通 onBackground 并不等价于销毁组件。产品方案的 Harmony 项目写入口属于未完成平台范围，因此影响前提必须是该功能确已被授权使用，不能列为现有真机验收失败。
- 修复：连接 epoch/绑定 identity 统一驱动清空所有远端派生文字、目录、queue 与 pending UI；停止/后台时取消 timer 和在途请求；前台显式重读；轮询改为 await 完成再延迟且校验原 epoch/session。
- 验收：载入合成会话后 revoke/disconnect/re-pair/background，屏幕和 state 均无旧远端内容；旧响应不可复活；后台无请求，慢响应仅一个 in flight。
- 现在价值：中。先隔离当前可达旧链路，正式扩展 Harmony 项目能力前必须修；不借此扩大 GT3/弱屏控制权限。

### M-04 / P2 / 性能：三端快照每页重建所有前页 key，长历史同步为二次增长

- 定位：Apple `Sources/OctoCore/SyncCache.swift:103`；Android `core/src/main/java/org/octoooo/r6/SyncCache.kt:40`；Harmony `entry/src/main/ets/model/SyncCache.ets:71`。各入口默认每页 50。Gateway `apps/gateway/src/modules/sync/application/service.ts:57`、`:94` 返回整个可见集合，客户端合同没有 total 上限。
- 触发：首次配对、回到前台 stop/restore 后、授权变化/游标失效的大快照。每页执行 `Set(staged.map(key))`，重复遍历前面所有页；N 项、50/page，共约 N²/100 次旧 key 计算与分配。合成大量 activity 就能触发，不需要恶意服务端。
- 影响：三端 UI 执行线程上额外 CPU/分配；手机耗电、前台卡顿和长恢复。日常小集合影响低。
- 已有防护/反证：快照完整性、重复键、expiry/epoch 保护是正确的；不能删重复检查。服务器 limit 只限制单页，未限制总历史。通常增量同步减轻频率，但生命周期 stop 清 cursor，所以不是永远只有一次。
- 验证：实际 Harmony SyncCache.ets 转译到 Node VM，用合法 50 条分页合成数据：1000 项 9ms/9500 次旧 key；10000 项 363ms/995000 次；20000 项 1473ms/3990000 次。是 Windows Node 算法证据，绝非手机 benchmark；Swift/Kotlin 未执行。
- 修复：快照期维护增量 key Set，与 staged 同时失效/提交；必要时分页解析/构建移 worker，保持原子发布。
- 验收：1k/10k/20k 合成分页总 key 插入近线性；跨页重复仍失败并清缓存；主线程响应性和真机能耗另测。
- 现在价值：中高。低风险算法修复，覆盖所有移动端与长历史日用场景。

### M-05 / P2 / 性能（平台复现待验）：Apple 成果图片绕过导入侧像素限额，UI直接解码原文件

- 定位：`surfaces/mobile/apple/App/PersonalArtifactsPane.swift:23`、`:24`、`:26`；`Sources/OctoCore/PersonalArtifactClient.swift:8`；对照 `App/PersonalImagePreparation.swift:12` 和 Android `PersonalArtifactsPane.kt:47`。
- 触发：本人明确共享精确成果版本后，在 iOS 打开压缩体积不超过16MiB、像素维度极大的图像。成果元数据只校验压缩字节长度和 SHA；UIImage(data:) 在 SwiftUI body 中原尺寸创建，frame 高度480仅布局。PDFDocument/thumbnail 也在 body 每次求值重新创建。
- 影响：高像素解码可产生远高于16MiB的像素缓冲，导致内存峰值/卡顿；编辑反馈、翻页等重绘重复构造 PDF。未在 iOS 测得 jetsam，不宣称实际 OOM 已复现。
- 已有防护/反证：明确成果授权、精确长度/hash、网络流式字节上限、禁脚本和寿命清除均有效；不能限制解压后的像素。Apple 本地导入已限制40MP并缩略，Android 成果预览已有40MP和采样，但远端成果不会经过 Apple import normalize。
- 修复：展示前读取 ImageIO 头和尺寸，限定像素并创建缩略图；在 worker 解析/缓存当前成果的静态预览，按版本/page/授权代际清除；保持原文件hash校验语义。
- 验收：高压缩大尺寸 PNG/JPEG、异常尺寸、长 PDF、多次反馈输入，峰值内存与主线程耗时有界；正常原文件展示不改字节/hash。
- 现在价值：中。文件查看新增面向用户入口值得在跨设备发布前做，但低于 M-01。

### M-06 / P2 / 可用性附带发现（条件项，非安全漏洞）：Android 同步 429 被当撤权永久清除配对

- 定位：`surfaces/mobile/android/core/src/main/java/org/octoooo/r6/SurfaceClient.kt:259`、`:365`。
- 触发：snapshot/delta 从授权 HTTPS 入口收到429（例如用户设置的前置限流代理）。request 将429包装 HttpFailure；refreshNow 对“HttpFailure 且不是409”执行 stop/credentials=null/vault.clear。
- 影响：暂时拥塞导致必须主人重新批准配对；companion/display/Wear共用客户端均受影响。没有身份被盗的证据。
- 已有防护/反证：当前 Gateway ConsistentSync 源码没有主动返回429的限流分支，不能把这条算作本仓默认部署必然发生；Apple/Harmony 对未知非200只清同步内容，不删除凭据。401/403清配对、409重置缓存的处理不应被改变为无限重试。
- 修复：只对确认认证失效状态删除凭据；429保留绑定并遵守有界 Retry-After/退避。
- 验收：合成429→200仍用原binding恢复；401/403走预期撤权清理；409重快照；无用户自动重新配对。
- 现在价值：低至中，几行逻辑即可加固，但需按实际代理使用情况排优先级。

## 已证伪、排除及待跟进观察

- 不报告“所有手机允许 HTTP”：Apple release Endpoint HTTPS-only；Android companion/Wear HTTPS-only，display 才是显式 weak+LAN HTTP。Harmony 当前明确自报 weak、允许LAN HTTP，UI也这样说明；此处属于既有平台边界，与trusted强手机能力不能混同。Gateway 项目提问另有TLS/loopback guard，不能因Harmony agentPost客户端无HTTPS检查就断言公网授权绕过。
- Android DeviceEndpoint 的 allowedHttp 分支不验证 scheme==http，异常 scheme 在特许 host 可通过构造，但 OkHttp URL 构造拒绝非HTTP(S)；暂未证实可把凭据送往非HTTP协议，不列漏洞。
- Apple WS lost 看似未清个人摘要，实际上 `connected` didSet 清摘要/草稿，成果 Pane 也在断连时清理；该疑点被反证。
- Android lost 未直接 clearPersonalSummaries，UI过滤expiry但没在 connected=false 清空；自动重连的下一次 stop 通常0.8–12s内清理。属于短暂残留观察，没有上升为无限撤权保留结论。
- Apple/Android 已下载成果仅按过期/离页/断连清理，个人成果grant单独revoke可能不能立即抹掉已下载预览；服务器逐chunk guard只能保护未来读取。是否要求立即清空既有内存需核产品离线/导出语义；主动“系统应用查看”已明确告知外部可能留副本。未把不可撤回的明确导出当漏洞。
- 三端同步检查 epoch、授权指纹、水位、跨页快照一致、过期与重复key；未发现已证明的普通晚到快照跨绑定回填。对恶意授权服务器的无限delta/超大HTTP响应缺乏全局限额是防御纵深问题，当前网关正常分页有进度，不列高等级漏洞。
- PersonalSummary 两端限定32 grants/cases、64KiB、HTTPS、禁redirect/cache/cookie，UI定时读取与expiry过滤。个人成果16MiB流式长度/hash、草稿AEAD/CAS/锁定/不备份、outbox先落状态再发送且unknown不自动重发，都有实质防护；不能凭有本地草稿就说凭据明文。
- 推送固定无内容提示，Android register/delete经同步锁；Apple/Harmony有顺序tail。没有真机到达/退订竞态证据，不宣称推送通道已验。
- Harmony lost 清timer/内容并增加generation，但没有持续退避重连；前台切换/手动restore可恢复。属于稳定性改进项（普通弱网后留在断开，通知refresh也受connected guard），未追加独立高优先级发现。
- Watch只读独立身份，WatchConnectivity只传有期限的本地草稿、不带endpoint/token/grant，不自动生成任务。GT3三条分页、2KiB包限额、30s展示租约与child vault均存在；SDK真机限制保留。
- Apple本地图片normalize在@MainActor任务内同步执行，且Data(contentsOf:)同步读取；有16MiB/40MP/1024像素缩略限制，性能改善可另测后做，不凭静态代码捏造耗时。

## 验证原始输出与限制

本轮仅执行三项无网络、无平台权限的隔离检查；业务文件无修改：

```json
{"test":"source-extracted constructor allowlist","allowed":["anyvia-input-drafts-v1","anyvia-input-outbox-v1","anyvia-input-media-v1"],"requested":["anyvia-input-media-v1","anyvia-input-media-index-v1","anyvia-media-outbox-v1"],"rejected":["anyvia-input-media-index-v1","anyvia-media-outbox-v1"]}
{"test":"actual VoiceCapture cancel while createAudioCapturer pending","result":true,"startedAfterCancel":1,"released":0,"stillOwnsCapturer":true}
{"test":"actual Harmony SyncCache synthetic snapshot","items":1000,"ms":9,"priorKeysRebuilt":9500}
{"test":"actual Harmony SyncCache synthetic snapshot","items":10000,"ms":363,"priorKeysRebuilt":995000}
{"test":"actual Harmony SyncCache synthetic snapshot","items":20000,"ms":1473,"priorKeysRebuilt":3990000}
```

VoiceCapture 与 SyncCache 直接读取 .ets，经仓内 typescript.transpileModule(CommonJS,ES2022)，VM只注入mock音频/标准内存对象；不是ArkTS编译或AudioKit运行。存储检查是从源码提取参数集，不是假装运行Android构造器。后续复核应保留这些证据档位差异。M-01/M-02/M-03请fresh reviewer优先独立核验；M-05平台效果、M-06实际入口触发前提未验。没有出具总体通过结论。
