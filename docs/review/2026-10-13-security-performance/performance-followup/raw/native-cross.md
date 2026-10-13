# Native 性能补充独立证伪复核

2026-10-13；fresh 只读 reviewer；候选为当前 Windows 工作区（HEAD 578de7478fb8336ff016e688c6efff92e18f1372，含在途改动）。读了 C:/WorkSpace/AGENTS.md、review skill/prompt/context、surfaces/README.md 和 native.md 后独立追踪源码；只新增本稿。未照跑原稿命令，未访问真实服务、设备、用户数据或远程机器，未构建或启动产品。**所有 native 真机/模拟器复现、CPU/电量/流量/FD 与崩溃测量均未验**。以下是源码独立核验结果，不是原生平台验收通过。

## N-01：保留 P2，源码成立

稳定且有效启用的 avatar，在周期刷新中没有资源版本命中复用。三端需要限定为 Apple iOS/iPadOS、Android companion/display、Harmony 手机/平板；不外推到所有手表、桌面和 Linux。

- Apple：`surfaces/mobile/apple/App/SurfaceView.swift:104-107` 在 connected 时 await reload 后睡10秒；`App/PresentationRuntime.swift:128-174` 每轮 bootstrap、manifest，再逐个请求非 rgb565 资源并创建 UIImage。保存的 avatarID/avatarVersion 未用于下一轮短路。应称“重新创建 UIImage”，不据此认定所有像素都立即在该调用同步解码。
- Android：`surfaces/mobile/android/app/src/main/java/org/octoooo/r6/MainActivity.kt:173-178`、`DisplayApp.kt:192-200` 在 IO 中刷新后 delay；`PresentationSpeaker.kt:315-356` 重新取 bootstrap、manifest 和非 rgb565 资源，decodeByteArray。manifest.version==bootstrap.version 只检查同轮一致性，并非与已加载版本比较。
- Harmony：`surfaces/mobile/harmonyos/entry/src/main/ets/pages/Index.ets:191-200,961-973` 定时调用；`model/Presentation.ets:267-315` 每轮下载并 CREATE|TRUNC 写资源。同一路径现存文件不构成命中；没有先读本地缓存。epoch 比较只能防旧结果应用，不能撤销已经发出的请求。持续很慢网络可使加载反复被后轮作废，但没有测量，不能升级为已发生无界并发。

证伪尝试：关闭或未授权形象会提前返回，故不是默认安装的全资产固定流量；断线重置与 epoch guards 确实存在；Apple/Android 单个循环请求完成后再睡，不能按准确每10秒或无限并发描述。HTTP 缓存也不能解释掉重复资源请求：`apps/gateway/src/gateway/presentation-http.ts:72-75` 返回 no-store；Apple `SurfaceStore.swift:554` reloadIgnoringLocalCacheData；Harmony `SurfaceClient.ets:262` usingCache=false。三端启用且成功的一轮为 2+N 次请求，资产 B 字节；原稿每小时360MiB（B=1MiB）只是忽略请求耗时的算术示例，不能作为实测。

建议保留轻量授权检查，在相同绑定/授权代际、id/version 下复用；不建议通过移除 no-store 来绕过授权资源生命周期。是否值得上线优先处理，需按真实资产体积与常亮使用量量化，但长期启用场景已有明确重复开销。

## N-02：保留 P2 稳定性问题，独立源码核验支持；设备后果未验

独立检查了入口、扫描合法性、播放状态与 AudioCoordinator，没有找到能在允许音乐且全部候选同步失败时限制重试的现有 guard。

1. **真实入口**：`surfaces/mobile/android/app/src/main/java/org/octoooo/r6/MainActivity.kt:120-135` 的 SMART_DISPLAY 分支进入 DisplayApp；`DisplayApp.kt:224-230` 的 LaunchedEffect 调用 DisplayHub.start 并周期 refresh。`DisplayMedia.kt:45-48,159-183` attach 加载首选项后 refresh，再 ensurePlaying。`DisplayTheme.kt:114,131` 的 wantPlay 默认 true，因此首次启动已有坏库也可能触发，不仅是手动按播放后。
2. **可被合法扫描接纳**：`DisplayMedia.kt:375-389` 只检验目录名、文件存在/非空和扩展名。`core/src/main/java/org/octoooo/r6/DisplayAmbient.kt:33-48` 允许诸如目录 album、文件 broken.mp3；任意非空内容并不会被读取验证。用户自有 app external files 的 music/album/broken.mp3 足以符合扫描结构，不依赖越权路径。是否该具体损坏样本在某设备同步失败，仍须实测；另有扫描后文件消失的合法 I/O 失败路径。
3. **同步异常可到达**：`DisplayMedia.kt:284-300` 的局部 MediaPlayer 在 apply 中 setDataSource/prepare/start；`:302` 完成后才赋成员。Android 官方 API 将 setDataSource(String) 的 IOException、SecurityException 等列为异常；同步失败不是必须等 onError callback 才发生。参见 [MediaPlayer 官方 API](https://developer.android.com/reference/android/media/MediaPlayer#setDataSource(java.lang.String))。本结论不依赖特定坏文件全部都同步抛错，不依赖 onError 的回调线程/时机。
4. **状态 guard 不能终止该条件**：`:304-307` catch 置 player=null 后 advance；`:311-324` queue 非空时取模索引，wantPlay && !recording 则重入 startTrack。`core/src/main/java/org/octoooo/r6/AudioCoordinator.kt:16-24` 仅 RECORDING/INTERRUPTION 阻止 claim；第一次成功把 occupant 设 MUSIC，第二次 MUSIC→MUSIC 仍返回 true。占用状态本身不充当次数限制。claim 和 stopPlayer 均不修改 wantPlay 为 false；stopPlayer 也不把失败歌曲从队列移除。
5. **释放遗漏成立但不夸大**：同步失败时局部 next 未赋到成员，catch/下一轮 stopPlayer 只能看到 null，不能显式 release 该实例。官方要求实例不再需要时调用 release，参见 [MediaPlayer.release](https://developer.android.com/reference/android/media/MediaPlayer#release())。不能据此说 GC 永远不会回收或保证每轮固定泄漏多少 native 内存。

在单首或全坏队列、wantPlay=true、无录音/中断条件保持时，同步失败链没有应用级有限出口，调用栈与创建尝试持续增长；最终可能 StackOverflowError/资源压力。默认入口在 UI LaunchedEffect 内，没有在播放失败链中 suspend；不能依赖同一 UI 上的暂停按钮或后续30秒 refresh 打破它。其他线程后来改变录音/占用状态理论上可停止，但不是健壮的错误恢复。由于未运行 Android，不声明已见崩溃/ANR、固定耗时或资源增长曲线。

反例确实有效：空库不触发；wantPlay=false 不进入；recording/interruption 可拒绝 claim；不 shuffle 且后续有好曲时同步链会结束；异步错误后转到好曲也可能正常。上述反例收窄触发条件，并不证伪全坏循环。单专辑 take(32) 只限制集合大小，不限制循环次数。

后续最小验收应在隔离 Android app 目录放合成坏文件及一首合成可播文件，分别测单坏/全坏/坏好混合、暂停/录音占用；记录创建和释放次数及 UI 可退出。需要有界遍历与失败实例 finally release；不应以更长超时掩盖递归。

## 其余观察的裁定

- macOS 菜单：独立确认 `surfaces/desktop/macos/AnyviaApp.swift:29,48-63` 每秒创建菜单与8项（含separator），`:41` invalidate。保留低优先级分配开销；没有持久泄漏证据，不升级。
- Android 天气：`DisplayMedia.kt:98-114` 的 singleton 独立 SupervisorJob/IO scope 无 stop，DisplayApp 调 start。保留生命周期观察，常驻 display 意图与系统后台限制足以阻止“固定后台耗电”的肯定表述。Apple `DisplayMedia.swift:67-77` 有初始化天气 task 与 deinit cancel，不能写成所有端都没有释放。
- Harmony 音乐 fd：`model/DisplayLibrary.ets:167-185` 创建播放器，open 后 fd:// 赋 url；Index `aboutToDisappear:211-226` 没有 library dispose。未查清该平台 fd 所有权语义或测量，继续标待核，不能列入确认的线性 FD 泄漏。
- native 包体：`scripts/build-delivery.ts:36-37` 递归复制 runtimePackages 返回的目录；`scripts/native-runtime.ts:11-20` 仅从 better-sqlite3/ws 及 dependencies 收集。支持精准裁剪候选，不支持“所有开发依赖装包”。本复核没有重新测量10,249,160字节或最终安装包，原稿本地文件大小观测保留为作者证据，不能当独立实测收益。低优先级，裁剪需真实 native import/SQL 验证。

总体：N-01、N-02 可进入确认的源码发现（均 P2，含前提），N-02 已完成 fresh 独立源码证伪复核；目标平台运行验收仍 INCOMPLETE。其余低优先级/待核边界合理，无依据升级。
