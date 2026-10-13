> 第十七轮：Devin 第十六轮已复核；修复 TX 拒绝分支所有权、补丁缺失检查和低栈余量，补验三次断线/录音取消/满缓冲丢弃；C6 RPC 确认为 1.4.1。USB 中断已完整重刷恢复。最终候选与未闭合边界见现行评审顶部。未 commit/push。

> 第十五轮：解锁后 iPad 普通 App 启动成功；Tab5 RX 按帧长分配补丁已构建、烧录并观察 5 分钟无分配失败，但 3.3% ping 丢包及 Wi-Fi Missing ACKs 仍开放。前端适配移出本任务。详见现行评审顶部。

> 第十四轮：根门禁恢复 1445/61，Apple 音频资源清理与 Tab5/Passport 共享快照栈修复完成。Tab5 最终已装栈修复版，RX 耗尽及长稳仍未通过；详见现行评审顶部。

> 第十三轮新增 Apple 语音 UI/导航候选已装 iPad；唯一 9 项回归分次通过，根门禁 2 项授权字段预期失败，非全端完成。以 [现行评审](2026-09-23-tts-avatar-code-review.md) 顶部为准。

> **现行状态：第十二轮。** 鸿蒙真人确认女声清晰，修复形象遮挡；GM800 本人确认断电重连，与恢复日志合并为一次冷启证据。已定位并修复 iPad 麦克风 Swift 6 回调崩溃，最终版连续两次真机启停通过；真人识别/回复待反馈。门禁1444/61。隔离网关已停、鸿蒙原绑定恢复；整体仍 NOT_ACCEPTED，未 commit/push。[现行评审](2026-09-23-tts-avatar-code-review.md)。

> **现行状态：第十一轮。** 已恢复 iPad 原 HTTPS 入口、更新旧设备中继呈现路由并修复 iPad 旋转/返回前台崩溃；普通界面真实问答及三方向恢复通过。门禁 1444/61，Android 3 项，GM800 板上 Qt 与软件网络切换通过。Tab5 DMA 候选已构建烧录并重连，分配失败未复现，但启动 RX pool 短暂耗尽检查失败、长稳仍开放；鸿蒙 USB 当前不可见，真人听写未反馈。整体验收仍 NOT_ACCEPTED，未 commit/push；详情见[现行评审](2026-09-23-tts-avatar-code-review.md)。

> **现行状态：第十轮 iPad 重试。** 重新接线解锁后，普通 App 真机 UI 1/1 通过，截图已查看；自动化初始化阻塞解除。普通联网仍未通过：原 HTTPS 地址超时，Mac Tailscale 为 Stopped、无 Serve 配置。未改网络配置、未触发 TTS；整体验收仍 NOT_ACCEPTED。详见[现行评审](2026-09-23-tts-avatar-code-review.md)。下方为历史记录。

> **现行状态：第九轮真机续验，仍 NOT_ACCEPTED。** 已修复鸿蒙实际图片显示、三端静态嘴型误判/弱端假开关、MCU 停播终态回执。最终 gate 1443/61，iPad 6、Android 3、Harmony 8 项通过；Tab5 本地长音频实机关闭后 3614 ms 回报 cancelled。五台原连接已恢复，隔离服务已退出。iPad 普通 UI 因自动化初始化超时未执行，真人输入与听感仍待反馈。未 commit/push；本任务未重启共享网关，但观察到其 PID 被其他运行更新，不能沿用旧进程声明。详见[第九轮评审](2026-09-23-tts-avatar-code-review.md)。

> **现行状态：第八轮物理设备联调。** 五台设备均完成真实豆包 HITL 作业播放（iPad 为 USB app-hosted 真机链路）；修复 Tab5 栈溢出、MCU 租约时钟与图片边界、HITL 漏发及原生形象刷新。根门禁 1427/58 通过。GM800/Android/iPad/Tab5 已恢复正常 endpoint，鸿蒙仍因锁屏等待恢复及最终截图。未 commit/push、未切共享网关，整体验收仍 NOT_ACCEPTED。证据和准确边界见[现行评审](2026-09-23-tts-avatar-code-review.md)。下方旧记录保留为历史。

> **现行状态：第七轮非真机收尾。** 根门禁 1388/58、Apple/Android/Harmony/Qt 运行回归及 Watch 开关 UI 通过；Passport 完整功能已装入原 factory，Tab5 已重链。修复 Node 域名传输后真实豆包短句成功；费用 unknown。仍未部署/烧录、未 commit/push，全端真机验收仍 NOT_ACCEPTED。详细证据、边界与设备接入见[现行评审](2026-09-23-tts-avatar-code-review.md)。下方旧阻塞与数字仅为历史。

> **现行状态：第六轮接手实施。** Qt完整目标、Linux bwrap、Passport完整HTTP/PCM已构建或实跑；Apple 5项原生播放器测试、Android 2项 instrumentation、根门禁1386/57通过。仍 NOT_ACCEPTED，未 commit/push/部署，真实TTS 0次。当前工作已由 Codex 接手；下方“继续 Cursor”及旧尺寸/工具链阻塞仅为历史。完整结果、证据和待办见[第六轮评审](2026-09-23-tts-avatar-code-review.md)。

> **第五轮评审更新（2026-09-23）**：本页下方保留 Cursor D1–D7 的原始记录与旧 hash，不代表最终候选。评审者已直接修复 Apple/Android 播放包络与焦点竞争、三族迟到形象响应、Harmony ready 前包络、MCU late start 预算和浏览器测试类型。最终根 gate 1385/56 通过；Apple/Android/Harmony/Tab5 构建通过；Qt 容器尝试两次被 Debian 502 阻断，未编译。当前仍 NOT_ACCEPTED；剩余 E1–E6 见[第五轮评审](2026-09-23-tts-avatar-code-review.md)，继续当前 Cursor 会话执行[最新 Prompt](2026-09-23-tts-avatar-REMEDIATION-PROMPT.md)。真实服务/真机未做，未 commit/push。最终候选记录在 `artifacts/tts-avatar-review-round5-20260923/candidate.json`。

# 全端 TTS / 轻量形象：第五轮 E1–E6 续做记录

日期：2026-09-23。当前工作区续做，不是独立验收。HEAD 仍是 `251f7134dd29623b29090979e996958b108d069f`。未 commit、未 push、未切共享网关、未发真实 TTS、未连 GM800。五轮评审者的修复没有整文件回退。真实 provider 调用 0 次。

## E1–E6

| ID | 结果 | 证据 | 未完成 |
|---|---|---|---|
| E1 | Apple 连续 `presentation.speech` 进入有界 `SpeechInbox`，界面一次 `onChange` 会把队列全部取走，避免 SwiftUI 合并 serial 丢掉中间事件。HITL baseline 失败会重试，失败期间不把队列标成就绪。Android 断线调用 `resetLink`，清掉 hitlReady/seen/pending，并带连接世代；baseline 失败睡眠重试。播放前核对 bootstrap `generation` | iPhone 17 Pro 模拟器 UI 测试 `testVoiceSheetShowsIndependentAvatarSwitch` **TEST SUCCEEDED**（约 9 秒）。语音页出现「形象关/形象开」。xcresult：`~/Library/Developer/Xcode/DerivedData/OctooooSurfaces-gkolrsvafjovxzfespgydzsqaeiz/Logs/Test/Test-Octoooo-2026.09.23_15-11-08-+0800.xcresult`。OctoCore inbox 测试和 Android `HitlAdmission` 单测通过 | 这次模拟器跑的是合成场景，没有接隔离网关、没有授权 sprite 包、没有本地 WAV 播放和嘴型轨迹。没有注入续租悬挂、丢失 ACK、后台、录音和音乐恢复。没有 Android/Harmony 模拟器 |
| E2 | 形象加载改用独立 `avatar_epoch_` 和捕获的 token/device，不再看 `speech_allowed()`，也不占用语音 `reply_`。版本或 id 变化会清空 frames。画面只保留 poster，不用 ffmpeg 启动墙钟冒充嘴型 | 源码 `SpeechOutput.h`。本机 `docker run ubuntu:22.04` TLS handshake timeout，exit 125。改用已有 `node:22-bookworm-slim` 后 `apt-get` 在 `deb.debian.org` 返回 502，exit 100。没有关签名校验，没有改共享容器 | `anyvia-display.pro` 仍未编。容器里的 Debian Qt 5.15.8 arm64 即使装上，也不是 GM800 Ubuntu 22.04 的 Qt 5.15.3 板上制品 |
| E3 | ESP 在 write、读响应头、每次 read 之前按剩余期限重设 `esp_http_client_set_timeout_ms`。取消关 codec 改为等到写锁，而不是 200ms 放弃 | `presentation_http_esp.c`、`octo_speech.c`。主机 `presentation_pull_test` 仍 exit 0 | 没有重链 Tab5，没有板上峰值。单次阻塞调用仍可能用到刚设下的剩余时间，不能把这写成实时性已通过 |
| E4 | 完整下载播放路径没有再链。上一轮 init 探针已经是 `0x301190`，超出 factory `0x1190`。map 里 websocket 客户端已链入，`libesp_http_client.a` 只在 LOAD 列表、没有成员。完整 HTTP 音频只会比 init 更大 | `/tmp/passport-http-probe` 的既有失败日志 | 没有分区迁移方案被采纳。默认固件仍不调用探针。这不是硬件不支持的结论，是当前 factory 放不下，需要你决定是否做布局迁移 |
| E5 | 本机没有 bwrap。容器里安装 bubblewrap 和 Qt 同一批 apt 被 502 打断 | 同上容器日志 | Linux bwrap 自检没跑。既有 macOS sandbox-exec 和 32MB 存储打满回归还在，RSS 采样仍不是生产硬上限 |
| E6 | 浏览器里从一张图拖动裁切、导出编辑工程、再导入后画布 `data-pan-x` 与导出前一致，文案为可以继续编辑 | Chromium `drags the crop, exports the edit project, and imports it for more editing` 通过 | 没有把发布、授权设备和原生播放接进同一次操作。Watch/Wear/GT3/Tab5/Passport/Q10/Aindle/圆屏仍没有新增静态海报视图 |

## 这次跑过的命令

| 命令 | 结果 |
|---|---|
| `swift test` inbox 用例 | 通过 |
| Android `:core:testDebugUnitTest --tests AvatarPoseTest` 与 companion/display Kotlin | BUILD SUCCESSFUL |
| `presentation_pull_test` ASan/UBSan | exit 0 |
| iOS `xcodebuild build` iPhone 17 Pro Simulator | BUILD SUCCEEDED |
| iOS `xcodebuild test` `testVoiceSheetShowsIndependentAvatarSwitch` | **TEST SUCCEEDED**，exit 0 |
| Chromium 裁切导出再导入 | 1 passed |
| `docker run ubuntu:22.04` | exit 125，Docker Hub TLS timeout |
| `docker run node:22-bookworm-slim` 安装 Qt/bwrap | exit 100，Debian 502 |

没有跑根 `pnpm gate`。没有真实 TTS。

下方是第四轮及更早记录。

---

# 全端 TTS / 轻量形象：第四轮 D1–D7 续做记录

日期：2026-09-23。这是当前工作区上的续做记录，不是独立验收。HEAD 仍是 `251f7134dd29623b29090979e996958b108d069f`。未 commit、未 push、未切共享网关、未发真实 TTS、未连 GM800。`git diff --check` exit 0。`git diff HEAD` 的 SHA-256 是 `86e8e8c24e115b969a65aa7a7b344e58487a1c4e501955b1dd1677079e639996`（496101 字节，算法 SHA-256）。这份 tracked diff 含其他任务，不能当成这一轮独占候选。

真实 provider 调用 0 次。下面的浏览器和网关测试使用本机 SSE fixture。

## 前端入口和调用链

| 端 | 入口 | 形象 | 播放时钟 |
|---|---|---|---|
| Apple iPhone/iPad | `SurfaceStore` 收到 `presentation.speech` 后，`PresentationRuntime.consume` 走 auto 或 HITL。文字回复仍要点「朗读回复（可能计费）」，走 manual 和新 nonce | 设置里的形象开关只改 `desired_avatar`。有效授权后画 poster；没有嘴图保持静态 | `AVAudioPlayer.currentTime` 配 envelope。焦点在 start 之前申请，失败则 cancel |
| Android companion/display | 语音回复仍按 turn + `result_kind` 调 `playTurn`。HITL 只从 `presentation.speech` 进入，冷启动 baseline 不补播旧 job | 页面流里 64px `Image`，不盖在按钮上。开关独立于朗读 | `MediaPlayer.currentPosition`。终态上报区分 attempted / acknowledged / unknown |
| Harmony | 仍然只消费 `presentation.speech` | 顶栏和设置里的 `Image`，开关独立 | `AVPlayer.currentTime`。fd 在 finally 里关闭 |
| Qt GM800 | 认证成功发 `authenticated`，此时建立 HITL baseline。空的 `ANYVIA_SPEECH_SOURCE` 不再因为残留 key 选 direct | `SpeechOutput.avatar_frame()` 在音量 HUD 之外画 64px | `MusicPlayer` 在 ffmpeg 进程启动时记时钟。本机没有 qmake，未编译 |
| Web | 已有自动/HITL/手动入口保留 | 加载失败或版本不符会清掉 runtime 图 | 既有 NativeAudio `currentTime` |

Watch、Wear、GT3、Q10、Tab5、Passport 没有新增可播放形象。GT3 仍是手机桥上的文字；手表没有本机扬声器。这是能力边界，不是用 `capability=none` 代替手机端。

## D1–D7

| ID | 结果 | 证据 | 未验 |
|---|---|---|---|
| D1 | Apple、Android、Harmony 已接已授权 poster/assets 和独立形象开关。无嘴图走静态 pose。Apple 自动轮和 HITL 有 socket 入口，手动朗读仍单独计费提示 | iOS generic Simulator `xcodebuild` BUILD SUCCEEDED。Android `:app:compileCompanionDebugKotlin` 与 `:app:compileDisplayDebugKotlin` BUILD SUCCESSFUL。Harmony `hvigorw assembleHap` BUILD SUCCESSFUL。OctoCore `AssistantClientTests` 5 项通过，含嘴型时钟和 cue。Android `AvatarPoseTest` 随 `:core:testDebugUnitTest` 通过 | 没有启动模拟器，没有出声，没有界面截图。Qt 形象代码未编译 |
| D2 | Apple 在 start 前 claim，失败走 cancel。续租和终态使用作业捕获的 binding。Android 队列满是 unknown，HTTP 2xx 才是 acknowledged。Harmony 写文件失败也会关 fd。录音占着焦点时不能开朗读，松开后音乐标记可恢复 | `SpeechHandoff` 与 `TerminalReport`、`AudioCoordinator` 单测。没有放宽断言 | 没有在模拟器里注入续租悬挂、丢失 ACK、后台和录音打断。Android 上报仍不持久化 |
| D3 | baseline GET 失败后 800ms 重试，不把失败当成空历史。GET 期间进入队列的新 HITL 不因同时出现在 snapshot 里被丢掉。冷启动 snapshot 里的旧 id 不播。poll 未交给播放器就 cancel。形象加载失败清图 | Chromium：`retries a failed speech baseline and keeps a HITL that arrives during the snapshot`、`does not revive speech`、`cancels the captured job when start acknowledgement arrives after disarm` 通过。provider 是页面内 fetch fixture，不是豆包 | 没有把裁切拖动、发布、播放、导出编辑工程、再导入收成同一次浏览器操作 |
| D4 | 整段准备超过起点 + 8 秒就不再 POST job、不开 codec。ESP 每次 exchange 的阻塞超时是剩余期限，上限 1 秒，整笔不超过 8 秒。codec 开关和写入共用 mutex | `/tmp/presentation-pull-test`：`presentation_pull ok`，ASan/UBSan，exit 0。含 `setup budget stops the exchange` | 没有上板测峰值、PTT 和音乐互斥。阻塞中的 `esp_http_client_open` 只能靠缩短后的 timeout 返回 |
| D5 | 解码子进程采样了 RSS，并断言低于 512MB。这不是 64MB 堆等于 RSS。存储额度用真实 32MB 填满，失败后已授权版本还在；再发布新版本也不会改已授予的 version，关掉形象开关后 manifest 拒绝 | `decodes through the killable sandbox` 与 `keeps the granted avatar when a later import hits the real storage cap` 通过。本机没有 `/usr/bin/bwrap`，隔离仍是 macOS `sandbox-exec` | 没有 Linux bwrap 启动证据。没有把 RSS 做成操作系统硬限制 |
| D6 | 独立目录 `/tmp/passport-http-probe` 打开 `OCTO_PASSPORT_HTTP_PROBE` 后链入 `esp_http_client_init`。镜像 `0x301190`，factory `0x300000`，超出 `0x1190`（4496 字节）。相对现有 `0x2ff2a0` 增量 7920 字节。没有改 `partitions.csv`，没有动 cardid，默认固件不调用探针 | idf.py exit 2，`app partition is too small`。探针源码留在 flag 后，便于复测 | HTTP 产品路径仍 pending。没有为了塞进分区去删现有功能 |
| D7 | 空 source 即使有 key 也走 gateway；direct 必须显式且有 key。认证时 baseline，第一次新 attention 不再被当成历史。references GET 走 8 秒超时、手动重定向和 256KB 上限 | `surfaces/linux/display/compile-tests.sh` exit 0，`all passed`，含 mode 和嘴型选择。`command -v qmake` / `qmake6` 为空，`/opt/homebrew/opt/qt@5` 不存在 | `SpeechOutput` 和带 ALSA 的目标没有编译。没有替换板上服务 |

## 这次实际跑过的命令

| 命令 | 结果 |
|---|---|
| `cc -fsanitize=address,undefined` `presentation_pull_test` | exit 0，`presentation_pull ok` |
| `sh surfaces/linux/display/compile-tests.sh` | exit 0，`all passed` |
| `swift test --filter AssistantClientTests` | 5 通过 |
| `xcodebuild` generic iOS Simulator，`CODE_SIGNING_ALLOWED=NO` | BUILD SUCCEEDED。未启动模拟器 |
| Android `:core:testDebugUnitTest`，随后 companion/display Kotlin | 单测任务未失败；最终 Kotlin BUILD SUCCESSFUL。未装模拟器 |
| Harmony `hvigorw assembleHap` | 第一次 ArkTS any 失败；改显式类型后 BUILD SUCCESSFUL。未进模拟器 |
| `pnpm exec vitest run` 上述 5 个用例 | 5 passed，58 skipped |
| Passport `idf.py -B /tmp/passport-http-probe -DOCTO_PASSPORT_HTTP_PROBE=1 build` | exit 2，镜像超出 factory |
| `command -v qmake`、`qmake6`、`bwrap` | 都没有 |

没有跑根 `pnpm gate`。上面的 focused tests 不能代替它。真实 TTS、共享网关和真机没有开始。

## 相关文件 SHA-256

| 文件 | SHA-256 |
|---|---|
| `surfaces/mobile/apple/App/PresentationRuntime.swift` | `943acea791a95b31d8fc6ff7d75b50c724ed75d64d73970dbe36ad45173deb17` |
| `surfaces/mobile/android/app/src/main/java/org/octoooo/r6/PresentationSpeaker.kt` | `4dbfc49d45d42d58e558b3b4ad88c14f294fa19068855b57b98bd5ac11c458f8` |
| `surfaces/mobile/harmonyos/entry/src/main/ets/model/Presentation.ets` | `b7b31eae2f68a880777398bcc8218b3b35d62622a5dd4a1b1f0c136a154543c3` |
| `web/presentation.js` | `26f5282c66b9a883fb2d54c37d2e9d4bcdbc41d2ac0b0e68230e6c3a8ef34fdc` |
| `firmware/shared/presentation_pull.c` | `07dfb9bf041075987a72baf602994b6486bd32b69215a1594feddffdb3ab89ef` |
| `firmware/ai-passport/main/passport_http_probe.c` | `e1e770cf8035c5b0ca653fed22c08ea209d8f49d07fad21a0407c70f1c45da28` |
| `surfaces/linux/display/src/audio/SpeechOutput.h` | `393b108033cc9b105aa7c5049a098d797682d320badb6b8ee1eb168bd43bc336` |

下方是第三轮历史记录。第四轮评审者的直接修复没有回退。

---

# 全端 TTS / 轻量形象：第三轮 C1–C7 续做记录

> 第四轮复审提示：下面保留实施方交回的历史记录；评审者之后已直接修复源码。最新根 gate 为 1383/55，Android/Harmony/iOS/Tab5 构建通过，旧固定时钟嘴型测试已改为 NativeAudio。现行缺口为 [第四轮评审 D1–D7](2026-09-23-tts-avatar-code-review.md)，证据在 `artifacts/tts-avatar-review-round4-20260923/`；下方 hash 不代表最新候选。

日期：2026-09-23。这是当前工作区上的续做记录，不是独立验收，也不是产品完成。第三轮评审里的直接修复还在；旧的 iOS `fontStep` 失败、Tab5 字库链接失败、根 gate 两处失败和“静态库文件长度就是链接增量”都不再当作现状。

HEAD：`251f7134dd29623b29090979e996958b108d069f`。未 commit、未 push、未切换共享网关、未做真实 TTS、未连 GM800。`git diff --check` 无输出，exit 0。`git diff HEAD` 的 SHA-256 是 `a4c3823790267c8ff42170d7fdc7cc5c5b8b938ba9d693fe92e2eb45a6942287`（467924 字节）。这份 tracked diff 含其他任务的未提交改动，不能当成这一轮独占候选。

这一轮改过的文件：`web/presentation.js`、`src/avatars/isolate.ts`、`src/avatars/decode-pack.mjs`、`eslint.config.js`、`tests/browser-ui.test.ts`、`tests/presentation.test.ts`、`firmware/shared/presentation_pull.c`、`firmware/shared/presentation_pull_test.c`、`firmware/shared/presentation_http_esp.c`、`surfaces/linux/display/src/audio/SpeechOutput.h`、`surfaces/mobile/android/app/src/main/java/org/octoooo/r6/PresentationSpeaker.kt`、`surfaces/mobile/harmonyos/entry/src/main/ets/model/Presentation.ets`、`surfaces/mobile/apple/App/SurfaceStore.swift`、`surfaces/mobile/apple/App/VoiceSheet.swift`、本记录和 `docs/README.md`。评审者已经写入的解码目录限制、PNG 先校验尺寸、多帧像素预算、Web 在 await 前记下 epoch、iPhone 手动新 nonce、44px 触摸目标和 GT3 存储替身都没有回退。Tab5 的 `firmware/tab5/build-device/sdkconfig` 仍是 `CONFIG_LV_FONT_FMT_TXT_LARGE=y`，没有改字体文件。

新增未跟踪文件 SHA-256：

| 文件 | SHA-256 |
|---|---|
| `src/avatars/inspect-pack.mjs` | `250027fa5d5554194adbb41ca82147ef87ccbd016d5a583adb65f0692e3a712f` |
| `src/avatars/decode-pack.mjs` | `ecda97f32e1c9ce35fbb0cfb6109d719a64aae15f64985af79deb1bb1535c425` |
| `src/avatars/inspect-pack.d.mts` | `404e2af3012ff98082654df2245096b3d7c96905c2eaf0e51ece80022aaed13f` |
| `scripts/copy-avatar-decoder.mjs` | `5f6c8e9a9f6c42c8235d09e944bda2d5564a4ef03c0d0f1b593fc5fde769356e` |
| `tests/presentation-gateway.test.ts` | `3ab0d248a5324dd50dfb65595b2fb9ce961710464fdbd44afd87bcaae9ce2d4f` |

真实 provider 调用 0 次。浏览器和网关测试里的本地 loopback SSE 是夹具，不是豆包。第三阶段没有开始。

## C1–C7

| ID | 这次的结果 | 证据 | 还没完成 |
|---|---|---|---|
| C1 | 基线 GET 挂起时，后到的 `presentation.speech` 进入队列；基线成功后不播放快照里的旧 job，并播放这次 live 回复。运行时画布按 `currentTime` 选 `mouth_open`。编辑画布 `data-pose` 不是嘴型。断线后迟到的 bootstrap 不创建作业。撤销/换身份会 `disarmSpeech` 并清掉运行时图。 | Chromium `queues a live voice reply during baseline and plays it on the real page` 通过。夹具是本机 SSE，PCM 为 24 kHz 满幅，播放器 `currentTime` 固定 0.05 秒。`does not revive speech when bootstrap returns after disconnect` 通过。`pnpm gate` 里 Chromium 54 通过。 | 没有把裁切、发布、播放、再导入收成同一次浏览器操作。没有扬声器验收 |
| C2 | Web 运行时形象已画出。Harmony 只消费 `presentation.speech`，不再从 `assistant.*` 再交一份作业。Apple 手动按钮仍是新 nonce，文案仍写可能计费。`PRODUCTS` 里没有渲染器的端仍是 `none`。 | 源码：`web/presentation.js`、`Index.ets`、`VoiceSheet.swift`、`src/speech/contract.ts`。 | Apple、Android、Harmony、Qt 没有形象渲染器。Apple 自动语音轮和 HITL 仍不是播放入口。Watch、Wear、GT3、round、Aindle、Q10、Tab5、Passport 没有新增画布 |
| C3 | 取消发生在开作业之前时，MCU 不 POST speech-jobs，也不 `begin` codec。Web 用 `done`/`cancelled`/`playback_unknown` 上报终态。Android、Harmony、Apple 在 start 前取消作业，start 后上报 playback，避免停在 `start_committed`。Apple 手动路径在 POST 前检查 `stillCurrent`。Siri/Shortcuts 没有调用 `presentationAudio`。 | `/tmp/presentation-pull-test`：`presentation_pull ok`，ASan/UBSan，exit 0。Android Kotlin、Harmony HAP、iOS Simulator 构建都是 exit 0。 | 没有模拟器注入续租挂住、丢失 start ACK、迟到回调、后台、录音打断和音乐恢复。没有证明原生资源释放不依赖下一次播放的运行轨迹 |
| C4 | `pull_ref_for_turn` 改为有界结构解析：截断、`result_kind` 数字、字符串里的假 turn、嵌套对象里的假 turn 都不命中；真实 origin 仍取出 32 字节引用。ESP HTTP 在 `open` 前和 `fetch_headers` 前检查停止，读循环继续检查。超时是 1000ms。 | 同上宿主测试。Tab5 重编了 `presentation_pull.c.obj` 和 `presentation_http_esp.c.obj` 并链接成功。 | `esp_http_client_open` 仍是一次阻塞调用，不能从另一线程中途打断。没有板上峰值，也没有音频中断 |
| C5 | Node 22.23.2 使用 `--permission`，`--allow-fs-read` 只给随机暂存目录，堆参数 `--max-old-space-size=64`。子进程 IPC 使用 advanced serialization，图片字节回到 Buffer。自检把 `ECONNREFUSED` 当成网络仍可用并失败关闭；不可达才接受 `EPERM`、`ERR_ACCESS_DENIED`、`EACCES`、`ENETUNREACH`、`EHOSTUNREACH`、`ENETDOWN`、`EADDRNOTAVAIL`。同时只允许 2 个解码，第 3 个是 429。没有 sandbox-exec 且没有 bwrap 时拒绝导入。 | `decodes through the killable sandbox and refuses a third concurrent pack` 通过。本机是 macOS `sandbox-exec`。存储上限常量是 32MB。 | 没有用 32MB 实物把存储上限打满。本机没有 bwrap，Linux `--unshare-net` 没有跑。没有单独测量子进程 RSS |
| C6 | Passport 现有镜像 `firmware/ai-passport/build-device/octoooo_ai_passport.bin` 是 3142304 字节（`0x2ff2a0`）。factory 到 `0x310000`，余量 3424 字节（`0xd60`）。map 里 `libesp_http_client.a` 出现在链接输入，但没有任何 `.a(` 成员被纳入；`esp_websocket_client_init` 在 `0x4206806e`，TLS/transport 已随 websocket 链入。没有改 `partitions.csv`，没有动 cardid。 | 2026-09-23 10:27 的 bin 与 map。 | 没有为了测量 HTTP 客户端增量而重新链接 Passport。HTTP 仍未接入。这不是“硬件不支持” |
| C7 | 本机 `qmake`、`qmake6` 都不在 PATH。`brew --prefix qt@5` 打印 `/opt/homebrew/opt/qt@5`，该目录不存在。可复现的 Linux/ALSA 路径仍是 GM800 Ubuntu 22.04 上的 Qt 5.15.3：在 `surfaces/linux/display` 执行 `qmake anyvia-display.pro && make`。该工程编译 `SpeechOutput.h` 并链接 `-lasound`。`tests/tts.pro` 只编 `DoubaoResponse`，不能代替播放器。 | 有界命令检查，没有搜索 home。`SpeechOutput.h` 已写上 8 秒传输超时、手动重定向、4MB 上限和 HITL 首包只记 episode。 | 这些 Qt 改动没有在本机或 GM800 上编译。没有 SSH，没有替换板上 binary |

## 这次实际跑过的命令

| 命令 | 结果 |
|---|---|
| `pnpm gate` | exit 0。lint、tsc、74 个测试文件 / 1382 个测试、Chromium 2 个文件 / 54 个测试、e2e、build 都通过。耗时约 115 秒 |
| Chromium 语音队列与嘴型、断线不复活 | 通过。夹具不是豆包，也不是扬声器 |
| `cc -fsanitize=address,undefined` 的 `presentation_pull_test` | exit 0，`presentation_pull ok` |
| Android `./gradlew :app:compileCompanionDebugKotlin :app:compileDisplayDebugKotlin --offline` | exit 0。未装模拟器 |
| Harmony `hvigorw assembleHap` | exit 0，`BUILD SUCCESSFUL`。未进模拟器 |
| iOS `xcodebuild` generic Simulator，`CODE_SIGNING_ALLOWED=NO` | exit 0，`BUILD SUCCEEDED`。未启动模拟器里的播放 |
| Tab5 `idf.py -B build-device build`（ESP-IDF 5.5.5，Python 3.12） | exit 0。重编了本次的 pull 与 HTTP 对象。`octoooo_tab5.bin` 为 `0x771870`，分区余量 `0x28e790`。未烧录 |

## 还没做的最小下一步

先在 GM800 上用 Qt 5.15.3 编译 `anyvia-display.pro`，再补 SpeechOutput 的超时、身份 epoch 和 HITL 冷启动运行。Apple、Android、Harmony 仍要有真正的 poster/嘴型渲染器；没有嘴图就保持静态。Passport HTTP 只有在测出能放进 3424 字节的链接增量，或先写好分区、备份和恢复之后才能接。这三件事未收口之前，不切换共享网关，也不发真实 TTS。
