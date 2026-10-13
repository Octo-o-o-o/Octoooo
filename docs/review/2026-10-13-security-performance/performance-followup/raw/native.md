# Desktop / mobile 性能补充原稿

2026-10-13；当前工作区 HEAD 578de7478fb8336ff016e688c6efff92e18f1372 加在途改动。只读业务源码；仅写本稿。已读 C:/WorkSpace/AGENTS.md、surfaces/README.md、review skill/prompt/context、既有 desktop/mobile 原稿。未远程连接、调用真实服务、读取用户数据、构建、运行原生 App 或实测设备耗电。以下均为源码路径证据，文件定位相对仓根；不是平台运行验收。未重新报告 D-02、D-03、M-03/M-04/M-05。

## N-01 / P2 / 当前值得做：启用形象后，三端每轮刷新重复下载和处理未变资源

触发：已配对连接、授权并启用形象，维持前台；不需要恶意输入或更换形象。默认关闭形象时只走 bootstrap 后退出，不产生全资源下载，本项不能泛化到所有默认安装。

完整路径：
- Apple `surfaces/mobile/apple/App/SurfaceView.swift:104` 的 connected task 每次 reload 后睡 10 秒；`App/PresentationRuntime.swift:128` 每轮 bootstrap，`:147` manifest，`:155-165` 顺序下载全部非 rgb565 asset 并构造 UIImage。`:172-173` 保存 avatarID/avatarVersion，但下轮未比较它们以复用 images。连接建立的 onChange/onAppear 还可能额外发起 reload；epoch 避免旧结果覆盖，但不是共享请求。
- Android companion `surfaces/mobile/android/app/src/main/java/org/octoooo/r6/MainActivity.kt:173-178` 和 display `DisplayApp.kt:192-200` 在 IO dispatcher 上刷新后睡 10 秒。`PresentationSpeaker.kt:315-356` 每轮 bootstrap→manifest→全部非 rgb565 asset→BitmapFactory.decodeByteArray→替换 poster/mouths，无 ID/version 命中快路径。
- Harmony `surfaces/mobile/harmonyos/entry/src/main/ets/pages/Index.ets:191-200` 每秒 clock 的第 10 秒触发 reloadAvatar；`:961-973` 调用 `model/Presentation.ets:267-315` refresh。每轮依次下载 manifest/assets，`:295-298` 用 CREATE|TRUNC 重写 `cacheDir/avatar-ID-path`，没有同版本复用。固定 timer 不等上轮完成；epoch 丢弃旧结果，正在执行的请求仍需返回，因此慢网络可重复浪费当前请求，不主张队列无界。

缓存反证：`apps/gateway/src/gateway/presentation-http.ts:68-75` 资源响应明确 no-store；Apple `SurfaceStore.swift:550-560` reloadIgnoringLocalCacheData；Harmony `SurfaceClient.ets:252-269` usingCache=false。Android 同样接收服务端 no-store。因此不能用“系统 HTTP cache 应该自动缓存”排除。三端都有授权/bootstrap 检查和代际隔离；Apple/Android循环是完成后再睡，不是同一循环无限并发；断线会 reset/clear。gateway avatar 像素分层上限也存在（`apps/gateway/src/avatars/avatar-limits.mjs:2`），不应描述成任意尺寸图片解码漏洞。

规模：N 个非 rgb565 资源、总字节 B，每次未变刷新仍有 2+N 请求和 B 字节资源下载，Android再解码，Harmony再写B字节文件。若每轮耗时相对10秒很小，约每小时360轮；假设B=1MiB，则约360MiB/小时/设备仅资源载荷。这是参数化算术示例，不是现有资源大小或实测流量。Apple/Android实际周期为10秒加请求耗时，频率会更低。启用形象、长期展示时收益明确，优先于微小 UI 计时器清理。

建议：保留轻量授权/版本检查；同一 connection/authorization epoch、id、version 且 effective_enabled 为 true 时复用已验证资源。撤权/换端点/断线必须失效，不能只凭 id 永久复用；只取当前需要资产；single-flight/coalesce 防重复加载。Harmony缓存需按版本/授权清理，当前clear只清字符串而不删旧ID文件（`Presentation.ets:254-264`），多次换形象会留下缓存，但本轮未量化磁盘上限，不另起高优先级项。

验收：隔离假bootstrap/manifest和固定合成图片，各平台开形象后闲置60秒记录路径计数、下载字节、解码/写盘次数。首次加载后同版本资源不重取；仅bootstrap可周期检查。变版本、撤权、断线换配对及时失效；延迟一个asset超过10秒验证没有重复在途加载/旧图回填。真机CPU、能耗与UI流畅度另测。

## N-02 / P2 / 当前值得做：Android坏音频异常路径同步循环重试并遗漏局部播放器释放

定位均在 `surfaces/mobile/android/app/src/main/java/org/octoooo/r6/DisplayMedia.kt`：`:375-385` scanLibrary只按存在/非空/扩展名筛选，每专辑take(32)；`:280-308` startTrack 创建局部 MediaPlayer，在apply内部 setDataSource、prepare、start，成功后才赋给成员player；任何同步 Exception 时成员置null并直接advance。`:311-324` advance 在非空queue中取下一个索引并再次startTrack。`:334-341` stopPlayer仅能release已经赋到成员的播放器。

触发：智慧屏音乐库包含合法扩展名但损坏/不支持/播放时消失的文件，使setDataSource或prepare同步抛异常；用户播放该专辑，或持久化wantPlay为true后刷新。若当前队列只有这一首或全部都同步失败，索引取模回到同一组，startTrack→catch→advance→startTrack永不返回，没有本轮最多尝试队列长度、失败跳过集合、退避或切暂停。坏播放器在赋值前抛出，catch拿不到局部next，因此没有显式release；不能靠下一轮stopPlayer释放未存入成员的实例。

已有保护/反证：空队列直接停止；wantPlay=false或recording=true不会继续startTrack；有效下一首可结束同步失败链；每专辑32首限制不限制循环轮数；普通完成事件advance是合理循环，但不能作为错误路径无限重试的依据。音频协调器对recording/interruption拒绝claim，也可中止；本项条件明确为用户允许音乐、未占用且队列全部失败。onError listener也调用advance，但是否同步回调依设备实现，**本项不依赖该回调时序**。不声称仓内自带音乐已损坏、不声称所有播放都会崩溃。

后果：条件成立时，源码存在无界同步调用栈和播放器创建尝试；可能最终栈溢出或原生资源压力。DisplayApp.kt:224-230 在Compose LaunchedEffect启动/刷新音乐；正常启动路径也可能把这条失败链带入UI协程。没有Android运行环境实测，不写确定ANR秒数、栈深或已发生崩溃。本项稳定性影响需fresh独立源码复核，最终平台复现待验。

建议：每次播放操作最多尝试当前队列各一遍；失败实例立即release，全部失败时暂停并给可恢复错误；异步有界跳曲避免同步递归，保留手动重试。验收使用隔离应用目录、一个非空假mp3与一组坏文件，记录创建/释放次数上限，UI仍可退出；坏+好混合能跳过坏曲播放好曲；录音中断和正常连续播放不回归。

## 当前价值较低或尚待平台验证的观察

1. **macOS idle菜单重建（低优先级）**：`surfaces/desktop/macos/AnyviaApp.swift:29` 每秒重建整个菜单，`:48-63` 每轮新建NSMenu及约8项，即状态完全不变、菜单关闭也约3600次/小时；终止会invalidate（:41）。可改host状态变化/菜单即将打开时更新。没有泄漏证据，旧菜单可释放，不能称内存持续增长。Windows 1秒timer `Program.cs:62` 只CheckChild，不能类推同样重建；macOS每3秒身份probe有安全目的，不建议直接删除。
2. **Android display天气任务生命周期（低优先级、条件项）**：`DisplayMedia.kt:98-114` 独立SupervisorJob/IO scope，start只防重复，没有stop；DisplayApp.kt:224调用后天气任务不随composition销毁取消，成功每15分钟/失败每2分钟访问。智慧屏常驻可能是有意设计；后台实际调度由系统限制，不声称固定后台耗电。Apple DisplayMedia也初始化天气task（:67-72）而非仅待机页显示时启动，仍属于次级优化。
3. **Harmony音乐文件句柄待核**：`model/DisplayLibrary.ets:183-185` 每次换曲fileIo.open，将fd传给player.url后不保存/close；只有seed写文件有close；Index.aboutToDisappear :211-226未dispose library。源码缺显式拥有者清理，但未查Harmony该API句柄转移/终结语义、未测fd计数，不能直接作为已确认线性FD泄漏。建议目标设备多次换曲、离页测fd与播放器数量；与N-02分开。
4. **桌面包可减少native依赖源码（低优先级）**：`scripts/build-delivery.ts:36-37` 对runtimePackages每个完整目录递归拷贝；`scripts/native-runtime.ts:11-20` 从better-sqlite3/ws及dependencies闭包收集。本地better-sqlite3/deps读取文件长度合计10,249,160字节（10个文件），build下单个binding 1,918,976字节。deps里的SQLite编译源码是包体候选，不是运行时必需绑定；整个workspace/node_modules并未被盲拷，不能报“把全部开发依赖装进安装包”。建议精确运行时allowlist并跑安装包真实import/SQL验证，保留license。未测最终压缩包增量（源码可高压缩），不以10MB源码字节冒充安装包收益。固定staging污染仍归既有D-03。

## 覆盖边界与已排除

追踪了桌面host/menu/tool打包、移动端scene/background连接清理、头像刷新、display音乐/天气/图片入口、Harmony缓存写入。Apple正式App后台 `OctooooApp.swift:19` store.stop；Android companion `MainActivity.kt:117` onStop停client、WearActivity.kt:80亦停止；Harmony SurfaceLifecycle.background停client。因此不报“三端后台永远保持主同步连接”。smart display有独立常驻意图，不把它等同手机后台漏洞。Android封面已有inJustDecodeBounds/inSampleSize/RGB_565（DisplayMedia.kt:68-78）；不复述Apple成果原图M-05。未深入逐个PDF渲染器/所有媒体页，不宣称PDF性能审计完成。没有运行fixture或产品测试，未实测请求次数/FD/包体/CPU/内存；上述数值为源码频率算术及本地依赖文件大小读取。
