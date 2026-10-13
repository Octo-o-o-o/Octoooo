# 第九轮：解锁后的续验与真机故障修复（2026-09-23）

**整体验收仍 NOT_ACCEPTED；本轮发现的可复现缺陷已修复，并完成下列真实复测。** 当前宿主直接实施与自检，未 commit/push，不是独立 GREEN。HEAD 本次查询仍为 `251f7134dd29623b29090979e996958b108d069f`；工作区同时有消耗页等其他任务的改动，门禁数字不能全部归于 TTS。本节替代下方旧轮次的当前状态。

## 修复和验收结果

- **鸿蒙图片实际不可见**：此前布局树已有 Image，但原始沙箱路径无法显示。改用 `fileUri.getUriFromPath`，正常待机页、设置页截图已确认；同时把待机形象移到不会遮挡时钟的位置。`round9-harmony-final-layout.jpeg`、`round9-harmony-authority-final.jpeg` 已人工查看。
- **静态图误报嘴型能力**：Apple、Android、Harmony 忽略 `fallback=static` 的嘴型替代帧，静态包显示“静态形象”。Apple 增加回归并在物理 iPad 上通过；未将这次图标素材称为真实嘴型或 Live2D。
- **弱端假开关**：真实点击表明弱端被服务端 403 正确拒绝，但界面仍像能设置。bootstrap/preferences 新增 `preferences_writable`，三端据此禁用开关并显示“形象由主人端设置”；旧网关缺字段时也不伪装可写。可信设备仍能更改自己的偏好；弱端由 owner 管理，未放宽权限。鸿蒙与 Android 最终真机界面均已查看，Android 子文字节点 enabled=true，但父按钮 enabled=false，未把子节点当按钮状态。
- **鸿蒙正常前后台与独立偏好**：后台触发受控 HITL 未创建新作业；回前台后，形象关闭、朗读开启仍完成真实豆包作业。朗读关闭、形象开启时不创建新语音作业。不是全部生命周期/丢 ACK 矩阵已覆盖。最终原绑定恢复测试 8/8，原待机超时覆盖已撤销。
- **Tab5 停播回执丢失**：原实现停止音频时递增 epoch，随后终态 HTTP 也被同一停止判断拒绝。共享 HTTP 新增严格白名单的终态上报路径，只允许已有 job 的 `cancel` 或 `done/cancelled`，保留认证、设备归属和 TLS，独立 1500 ms 清理期限；不能借此创建、开始或续租作业。Tab5 与 Passport 共用。服务端对许可过期、未收回执的作业记为 `playback_unknown`，不冒充完成。
- **Tab5 真机故障注入**：第一次真实短句在许可到期前自然结束，取消断言失败，保留原证据且不计中断通过。之后用本地 12 秒 WAV 夹具验证：修复前板上确实停止，但网关无终态；修复后 owner 关闭朗读到 `cancelled` 回执 **3614 ms**，板上 `result=-1`，栈余量 **1864 字节**，随后恢复 48 kHz 音乐路径。符合当前最长 5 秒许可，不是 200 ms 即时远端停止；这项是本地夹具加真实板卡，不是真实云服务故障注入。
- **GM800 启动路径**：普通 `systemctl reboot` 实际回到 Android。通过现有 recovery 启动路径及临时 `TOUCH=0` 返回 Ubuntu，确认新 boot ID、Wi-Fi/以太网/显示服务自动启动、原 8788 网关连接。临时 menu.cfg 已删除，保留用户原双系统选择；未把普通重启算成默认无人干预进入 Linux，也未做物理断电和反复插拔网线。

## 最终检查与证据

证据根：`artifacts/tts-avatar-devices-20260923/`，失败日志全部保留。

| 检查 | 结果 | 入口 |
|---|---|---|
| 根 `pnpm gate` | exit 0；77 文件 / 1443 单测；2 文件 / 61 Chromium；lint/typecheck/e2e/build 通过 | `round9-final-gate.log/json` |
| iPad 原生播放器 | 6 项、0 失败，含静态替代帧回归；真实设备、本地网络夹具 | `round9-ipad-native-final.log` / `.xcresult` |
| Android display | 安装最终 APK；3 项原生测试通过；companion Kotlin 构建通过 | `round9-android-native-final.log`、`round9-android-final-build.log` |
| Harmony | 最终签名包安装；8/8；普通界面图片、静态说明、弱端禁用控件实测 | `round9-harmony-final-build.log`、`round9-harmony-ui-final.log` |
| 共享 C | `-Wall -Wextra -Werror -fsanitize=address,undefined` 编译、执行 exit 0 | `round9-shared-c.log`；`presentation_pull_test.c` |
| MCU 完整构建 | Tab5 正常/隔离版均 `0x774c70`；Passport `0x2e1eb0`，原 factory 余量 123216 字节 | `round9-mcu-receipt-final.*`、`round9-passport-receipt-final.*`、`round9-firmware.json` |
| Tab5 停播回执 | 修复后完整实机检查 exit 0；3614 ms，cancelled | `round9-tab5-local-final.log`、`round9-tab5-local-final-serial.log` |
| GM800 恢复 | recovery 返回 Ubuntu 后网络与服务正常；恢复脚本 exit 0 | `round9-gm-recover.log/json` |
| iPad 普通 App UI | **未执行到用例**：UI automation 初始化超时；设备查询已解锁、Developer Mode enabled | `round9-ipad-normal-ui.json`、对应失败 `.xcresult` |

本轮为完成 MCU 构建，顺手修复了并行消耗页代码的一处 misleading-indentation 编译错误；锁屏测试的布局断言限定到 `layout_timepiece`，避免把独立消耗页按钮算入时钟布局。Passport 字符串编译错误在并行工作中已被修复，本任务未覆盖它。未删除新消耗页、降低编译告警或测试阈值。

本轮新增 **2 次真实豆包请求**（鸿蒙正常前台、Tab5 短句自然结束），金额 unknown；本证据库累计 10 次云请求，另有 2 次本地 WAV 夹具请求。内部 `cost_calls` 也会记录本地夹具，不能拿总数 12 当云账单。详见 `round9-jobs-final.json`。本轮未收到真人测试语音，也未验证音质评价。

## 收尾状态及仍需完成

五台设备均已恢复原 endpoint；Tab5 仅写应用分区，保留 NVS、分区和 cardid；Android/Harmony 保留原安全凭据，iPad 原 HTTPS endpoint 已重新核验、Keychain 未改。修复版 APK/HAP/Tab5 固件保留在设备。隔离网关和本地音频服务已退出，18788/18789 已关闭。GM800 临时启动文件已删除。恢复记录在 `restore-status.json`。

**本任务没有重启或提升共享网关。** 但收尾观察到共享 8788 实际 PID 已是 21644，启动于 19:00:15，和上一轮记录 1459 不同；当前有并行工作，不能声称共享运行对象全程未变。`round9-restored-sockets.txt` 证明四个局域网设备回连；iPad 原 HTTPS 路径尚无普通 App 运行验收。

剩余：iPad 系统 UI 自动化授权/初始化与普通 App 网络旅程；真人麦克风输入→识别→回答→自动 TTS、听感评价；各设备完整录音打断/后台/断网/撤权/丢 ACK 矩阵；真实嘴型素材；物理网线插拔、断电冷启和长时间稳定性。当前鸿蒙展示端没有麦克风输入入口，不能把其 HITL 播放说成真人语音输入旅程。Passport/手表等未提供的硬件仍未验收。临时测试链路已收回，下一次真人语音测试需要先在本会话重新建立隔离链路，不能拿当前日常网关未配置的 TTS 结果代替候选验收。

---

# 第八轮：五台物理设备联调（2026-09-23）

**五台设备均完成真实豆包 HITL 作业播放；整体验收仍 NOT_ACCEPTED。** 当前会话直接修复并测试，未 commit/push，没有重启共享网关。设备安装的是当前未提交候选，工作区含其他任务改动；以下不是全仓或独立 GREEN。

证据目录：`artifacts/tts-avatar-devices-20260923/`。GM800、Android、鸿蒙、Tab5 通过正常客户端接收隔离网关分配的 HITL 作业；iPad 通过 app-hosted 测试的真实 SurfaceStore/PresentationRuntime、USB 转发、真实 AVAudioPlayer 完成，不能把它写成正常 App 全 UI 旅程已验收。

## 真机结果

| 设备 | 已取得证据 | 尚未证明 |
|---|---|---|
| GM800 | 板上 Qt 5.15.3 完整 ALSA 目标编译并安装；两次真实豆包作业 `done`，第二次在断网恢复后；授权静态形象的 fb0 截图。两轮 eth0 软件下线时 Wi-Fi 仍可访问网关，双网下线 8 秒后恢复，应用保持运行 | 实际物理反复拔插、冷启动及长时间运行；真人听感 |
| Android TB350XC | display APK 安装，3 项原生 MediaPlayer instrumentation 通过；真实 HITL `done`；形象在普通界面截图可见；companion 也编译通过 | companion 同等级真机 UI；完整真人语音输入→回答、后台/录音/丢 ACK 综合旅程 |
| Harmony MLR-AL10 | 签名 HAP 安装，7 项原生/合同测试通过；路由工具测试补验后为 8/8；真实 HITL `done` | 新增待机页形象已编译安装，但设备再次锁屏，最终截图未通过；还需解锁恢复原网关 |
| iPad Pro 11 英寸第三代 | 解锁后 5 项原生播放器测试通过；USB 连接真实隔离网关，授权形象加载、AVAudioPlayer 播放及网关 `done` 均通过，额外测试 1/1 | 正常 App 完整 UI、Wi-Fi/TLS 连接旅程；先前 LAN 测试两次失败，诊断 `Network is down`，不隐去失败 |
| Tab5 | 原 16 MiB 完整备份及分区表一致性检查；只写 0x10000 应用分区。真实 PCM 播放 `result=1`，网关 `done`，栈余量 2712 字节；授权 96×96 RGB565 形象在 LVGL top layer 截图中可见 | 无嘴型，只有静态图；录音打断/撤权延迟/长时间使用仍未逐项真机验收 |

本轮真实提供商请求 **8 次**：6 条 `done`（GM800 两条，其余各一条）、Tab5 早期 1 条未开播、1 条取消。每条 `cost_calls=1`，金额均 `unknown`，不把失败或取消请求当作免费。使用普通女声 `zh_female_vv_uranus_bigtts`、`seed-tts-2.0`、豆包 SSE；只有固定的受控任务提醒，没有发送用户业务内容或调用外部 Agent。测试图片是仓库 App 图标，不是定制角色、嘴型素材或 Live2D。

## 真机发现并修复

- HITL 发事件依赖 `created_at === now()`，时钟跨毫秒会漏发。移除该比较并补时钟递增回归；同一提醒周期的去重保留。
- 原生端连接后只加载一次形象，后续授权/开关不能及时反映。Apple/Android/Harmony 增加周期刷新；Android 断线必须明确 `resetLink()`，不能因仍持有凭据跳过。补齐 Android companion 的事件消费与独立形象开关。Harmony 待机页增加授权形象入口。
- Tab5 的 12 KiB TTS worker 叠加约 5 KiB PCM 状态和 bootstrap 缓冲后发生真实栈溢出。共享 PCM 状态移至有界堆分配，分配失败不发新计费请求；实机复测不再崩溃。Passport 共用修复并重链。
- MCU 系统时间与网关有偏差，原来的“绝对 expires_at 距当前不超过 5 秒”会误拒有效许可。start/renew 增加 `issued_at`；MCU 使用单调时钟，以请求发出时间加 `expires_at-issued_at` 计算本地期限，扣除整个网络往返，不延长服务端租约。准备预算、HTTP 期限也使用单调时钟。新增时钟偏差、迟到响应不打开 codec、超长/畸形租约回归。新版 MCU 的完整功能应配合本轮网关候选部署，未把旧共享网关互操作算通过。
- MCU 最大 96×96 RGB565 下载缓冲未给 HTTP 读取器保留额外字节，正好达到尺寸上限时拒绝显示。补一字节并取得真实 top-layer 截图。新增按状态变化输出的板上形象诊断，避免只看到静默降级。
- Tab5 旧登记 `form_factor=computer` 不会得到 MCU 变体。本轮只在隔离数据库校正为 `iot`；Tab5/Passport 新配对源码明确申报 `iot`。现有生产绑定未重配，正式上线还需明确迁移现有弱端资料，不能把测试库修改当成生产已修复。
- Apple 原生测试曾污染记住的 endpoint，已补保存/恢复。iPad 最终确认为原 `https://macbook-pro.tail5fc6fc.ts.net:10000`，Keychain 绑定未改；USB 中转进程已退出。新增本地网络用途说明，不关闭 TLS 校验。

## 门禁与证据入口

- `gate-device-lease.log/json`：exit 0，76 个单测文件 / 1427 项，2 个 Chromium 文件 / 58 项，lint/typecheck/e2e/build 通过。数量包含当前工作区其他任务，不能全归为本轮新增。
- `shared-c-lease-final.log/json`：ASan/UBSan exit 0，含租约与原有取消、WAV、已分配作业回归。
- `ipad-native-unlocked.*`、`ipad-usb-xcode.log` / `ipad-usb.xcresult`：5 项原生测试及 1 项 USB 真实网关测试；`ipad-real*`、`ipad-lan*` 保留失败。
- `android-native-verified.log/json`：`OK (3 tests)`。初始 Lenovo 后台启动被系统阻止，先启动 App 后测试；最早 adb exit 0 但 instrumentation 崩溃未算通过。
- `harmony-route-final.log`：`Tests run: 8, Failure: 0, Error: 0, Pass: 8`。早期锁屏、缺 backup asset、ArkTS 编译失败保留；hdc exit 0 不等于用例通过。
- `tab5-lease-play.log`、`tab5-overlay.png`、`private/tab5-avatar-boot.log`：真实 PCM、实际 LVGL 图片及 `state=ready`。`tab5-speech-serial.log` 保留栈溢出，`tab5-stack-play.log` 保留取消；不覆盖为通过。
- `gm-build.log/json`、`gm-screen.png`、`gm-linkcheck-final.log`：板上构建、屏幕、网络恢复。最初检查脚本调用不存在的 ping，最终改用实际 TCP 连通性重验，不算前一次通过。
- `final-firmware.json`：最终 Tab5 `0x773220`；Passport `0x2e06f0`，原 factory `0x300000`，余量 129296 字节。Passport 未连接、未烧录，分区/cardid 未改变。

## 当前设备状态及待办

- GM800 已移除本次 `zz-tts-validation.conf`，保留新二进制并恢复连接 8788；Android 已通过测试工具恢复加密库中的原 endpoint，真实 socket 回到 8788；iPad 原 endpoint 已核验；Tab5 已烧录含修复、指向 8788 的正常候选，并观察到共享网关 TCP 连接。设备备份保留，未动 NVS/用户照片/原分区。
- **鸿蒙仍临时指向 18788**。原完整凭据在设备 AssetStore 别名 `octoooo-presentation-hardware-backup`，未输出；锁屏阻止读取恢复。解锁后运行同一测试 helper，参数 `presentationEndpoint=restore`，确认 8/8，再正常启动 App 并核对原连接。临时屏幕超时覆盖已恢复。
- 隔离网关 `device-gateway.ts`（本轮进程 9659，192.168.31.132:18788）已正常停止，端口监听和 iPad iproxy 中转均已清理。原共享进程 1459 / 8788 没有重启。鸿蒙恢复只需要 USB 及解锁态 AssetStore，不需要测试网关继续运行。访问密钥/凭据备份仅在本地私有目录，勿提交。
- 还不能宣称：五端正常 UI 全旅程与真人听感、真实语音输入后自动回答、所有故障注入、物理拔插/冷启动/长期使用、Watch/Wear/Passport/外仓端真机全部完成。尤其 iPad 本轮真实链路是 USB app-hosted 测试；Harmony 最新待机形象截图尚未完成。
- 本轮不需要交回 Cursor 或新开会话。解锁鸿蒙后，在当前会话继续恢复与截图；之后再进入上述余项及共享网关候选的正式整合/发布，不在混合 dirty 工作区直接宣布上线。

---

# 第七轮：非真机软件收尾与真实豆包验证（2026-09-23）

**本轮可执行的软件修复、根门禁、所列原生模拟器测试及一次真实豆包合成已完成；全端真机产品验收仍 NOT_ACCEPTED。** 当前会话直接实施，没有交回 Cursor；未 commit/push、未切共享网关、未部署或烧录设备。下方旧轮次按历史保留，现行状态以本节为准。源码候选包含其他任务 dirty，本节不是全仓或独立 GREEN。

## 本轮完成

- Qt：完整 Qt 5.15.8/ALSA 目标构建；真实 Qt HTTP/事件循环测试静态形象、许可期限、续租挂起、开始前取消、历史 HITL 不重放、迟到回调不终止新作业。GatewaySession 只转发认证后的作业；有界待播与历史基线；录音/用户取消清队列，完成后消费下一条。音频子进程为测试替身，尚未验证板上 ALSA。
- Android：有界顺序播放队列，取消会清除尚未开始的作业；补取消与排队竞争回归。Harmony：认证事件及连接代际、历史基线失败重试、有界顺序队列、后台/断线取消、录音阻止开始、AVPlayer 真实准备时再验许可、播放时钟嘴型及续租挂起期限。Apple 保留有界事件与原生播放器生命周期回归。
- MCU：共享播放器新增已分配作业消费，HITL 不再次创建计费作业；使用服务端 client_generation，结束上报 playback/cancel。实际 HTTP 适配器在取消后可能拒绝终态上报，此时依靠许可过期回收，未宣称 ACK 已达。Tab5 修复排队取消后 worker 复活，Passport/Tab5 均已重链。
- 静态形象补齐 Apple Watch、Wear、Tab5、Passport。手表有独立默认关闭开关，按自身身份下载授权 poster；MCU 由 owner 的逐设备偏好控制，每 10 秒刷新有界 RGB565 poster，最大 96×96，低内存清除形象。断线/重新绑定清除缓存，旧请求不能恢复形象。MCU 只有静态图片，不冒充嘴型或 Live2D。
- 服务端解码生成 MCU 专用 RGB565 变体，仍在总像素/字节预算内。富端跳过 raw 文件。macOS 改用本地 Docker cgroup 提供 256 MiB 硬内存上限、禁网、只读、非 root、无 capability；Linux 保留 bwrap/prlimit。缺环境时明确拒绝导入，不退回不受限进程。配置见 `tools/avatar-decoder/README.md`。本次安装的是隔离解码镜像，不是本地 TTS 模型。
- Web 用真实隔离网关走登录、图片制作、私有保存、发布、设备授权、运行显示、编辑工程重导入、关闭；修复 owner 会话在弱 Web 设备上切形象被 403 的实际缺口，仅管理当前设备偏好，不扩大权限。配置表单布局已修正并查看截图。
- 真实请求发现 `pinnedRequest` 的自定义 DNS 回调在现代 Node 默认自动选择地址族时签名不匹配，连接前报 `ERR_INVALID_IP_ADDRESS`。固定已批准地址族，保持 DNS pin、TLS 与禁止重定向；新增域名（非 IP 字面量）真实 HTTP 回归。

## 最终证据

证据根目录：`artifacts/tts-avatar-completion-20260923/`。下列命令均已取得真实退出码；没有把先前失败计为通过。

| 项目 | 结果和边界 | 证据 |
|---|---|---|
| `pnpm gate` | exit 0；74 文件 / 1388 单测，2 文件 / 58 Chromium；lint/typecheck/e2e/build 均通过 | `gate-release-candidate.log/json` |
| iOS Simulator | 5 个 app-hosted 原生播放器测试，0 失败；URLProtocol 本地夹具 | `ios-final.log/json`、`ios-final.xcresult` |
| Android | companion APK、display/Wear Kotlin、core 编译/单测成功；3 项 MediaPlayer instrumentation，通过 | `android-final.log/json`、`android-instrumentation.txt` |
| Harmony | 正式及测试 HAP 构建，Pura 90 模拟器 7 测试、0 failure/error/ignore | `harmony-final.log/json` |
| Apple Watch | watchOS 构建成功；模拟器独立形象开关 1 UI 测试，通过并查看截图；未验证真实授权图片在手表上的旅程 | `watch-ui.log/json`、`watch-ui.xcresult`、`watch-ui-images/` |
| Qt | 完整 ALSA 目标编译，QTest 6 passed（含 init/cleanup）、0 skipped/failed | `qt-final.log/json` |
| 共享 C | ASan/UBSan exit 0，已有作业/取消/终态回归 | `shared-c-final.log` |
| Tab5 | ESP-IDF 5.5.5 编译成功，镜像 `0x772f00`，应用分区余量 `0x28d100`；未烧录 | `tab5-hitl.log/json` |
| Passport | SIZE 配置完整 HTTP/PCM/HITL/形象固件 `0x2e04a0`，原 factory `0x300000`，余量 `0x1fb60`；备份哈希及 cardid 原布局检查通过，未烧录 | `passport-avatar-final.log/json`、`passport-image-check.log` |
| Passport 主机 UI | poster 拷贝/显示/清除、原有完整 LVGL/字体/音频资源测试 exit 0；前两次因 runner 相对资源路径错误失败，修正证据目录链接后通过 | `passport-ui-resources.log/json` |
| 隔离硬上限 | macOS Docker 超内存 exit 137 + OOMKilled；Linux prlimit 大分配 exit 42，禁网/文件自检、并发/存储回归亦覆盖 | `memory-negative.log`、`linux-memory-negative.log`、根 gate |
| Web 完整图片旅程 | 真实授权/隔离解码/发布/关闭，未开 TTS；截图已查看 | `web-avatar-journey-Chromium.png`、根 gate |
| 真实豆包 | 固定短句“这是一条试听。”；`zh_female_vv_uranus_bigtts`，SSE，75820 字节 WAV，24 kHz 为 `request_contract`，非独立采样率探测；实际费用 unknown | `real-provider-fixed-dns.json`、`doubao-female-preview.wav` |

真实合成测试有两次本地作业尝试：第一次 DNS 回调连接失败，服务把已预留的 cost_calls 记为 1、状态 upstream_unknown；不能根据该字段声称供应商收到或收费。修复后第二次作业 ready，成功音频的 cost_calls 为 1，账单金额仍 unknown。没有盲目自动重放；没有把用户会话正文发给供应商。凭据只读取开发环境文件，未打印、未复制进证据/源码；测试 store/secret 目录已清理。默认全局 `pending_probe` 描述仍是配置通用能力声明，单次本机结果不改成所有账号已验证。

## 剩余边界与真机接入

这不是“全前端只差烧录”的结论：Wear 只有构建，Watch 只验证独立开关；三族手机原生测试使用本地 HTTP/URLProtocol 夹具，并非完整网关授权图片与真实云音频旅程。真机阶段应逐端走真实网关完整流程，补外观、音质、后台恢复、锁屏、路由与资源峰值。GT3 项目未锁定 Lite Wearable SDK/签名构建，不以当前 Harmony 手机 SDK 代替；外仓 Aindle/圆屏没有本轮适配制品，Q10 保持文本能力，实验/通知/IM 端不强行播音。完整 Cubism、AI 自动制作、本地模型自动安装继续不在本次可靠范围。

1. GM800 接电和网线，Mac 与它处于可达局域网；提供当前 IP（或接好后允许发现）及 SSH 用户/密钥位置。若 host key 变化，通过设备本地终端/串口核对新指纹，不关闭校验。先在实际 Ubuntu/Qt 版本编译，再部署可回滚制品。
2. iPhone/iPad 用数据线连接此 Mac，解锁并“信任此电脑”，启用开发者模式；Android 开 USB 调试并确认 RSA 授权；Harmony 真机开开发者选项/HDC 调试并允许此 Mac，必要时在 DevEco 完成个人签名/设备授权。不要在聊天中贴私钥或账号密码。
3. Tab5、Passport 用可传数据的 USB 线接 Mac，先一次一块并标明型号；先读芯片/flash/分区/备份，再依据校验结果刷对应镜像。Passport 保留原 partition/cardid，现有备份也需与实际板核对。
4. Apple Watch 通过已信任 iPhone 配对并开开发者模式；Wear 可用 USB 或无线 ADB，提供配对地址/设备确认。GT3 另需确定设备固件与 Lite Wearable SDK、签名配置后才能给出有效制品。
5. 保持 Mac 唤醒、设备供电；先逐台做“开关→真实语音回复/HITL→嘴型/静态→取消/录音/后台/断网→重连/撤权”。GM800 再做反复插拔网线、Wi-Fi 回退、重启恢复；MCU 记录最小空闲堆、最大分配、播放期间操作与取消延迟。音质和角色观感由用户评价，不能由测试替代。

无需一次提供全部设备。优先 GM800，然后常用手机，再 Tab5/Passport。连接后在当前会话说明“设备已接好 + 型号”，即可继续发现和真实验收。

---

# 第六轮：Codex 接手评审与直接实施（2026-09-23）

**当前仍 NOT_ACCEPTED：软件实现和平台运行证据明显推进，但全端产品验收未完成。** 用户已要求当前宿主接手，不再建议把旧 Prompt 交回 Cursor。以下替代下方历史轮次的现行状态，历史记录保留。范围是 TTS/形象相关改动，不宣称全仓独立验收；保留其他任务的 dirty，未 commit/push。

## 本轮修复与核验

| 范围 | 发现、修复及当前证据 |
|---|---|
| Apple | Inbox 全部取出后仍可能连续启动并互相停播；改为运行时单一有界串行队列。HITL、播放和连接代际贯穿 await，取消清队列；播放结束改用 AVAudioPlayerDelegate。iPhone 17 Pro 模拟器真实 AVAudioPlayer + URLProtocol 网关夹具覆盖挂起包络、挂起续租到期停播、过期许可不播放、旧请求不打断新播放、poster/播放时钟嘴型；5 项通过。静音 WAV 不是音质验收，也不是真实网关旅程。 |
| Android | HITL baseline/作业映射补连接代际与锁保护，错误 JSON 可重试，AudioCoordinator 跨线程状态同步。隔离 API36 模拟器实际 MediaPlayer + loopback HTTP，挂起包络取消、挂起续租到期停止 2 项 instrumentation 通过。companion 与 display 编译、core 单测通过。 |
| Qt | HTTPS Debian 源保留签名校验，安装到任务容器；Qt5.15.8 arm64 完整 anyvia-display.pro（含 SpeechOutput/ALSA）编译通过。断线清形象，定期更新授权，捕获 endpoint，版本切换清旧帧，metadata/image 分别限制256KiB/4MiB。不是 GM800 Qt5.15.3 板上制品，未验证 ALSA 实际播放。 |
| Linux 隔离 | bwrap 缺 /lib ELF loader、旧 closed-port 自检不能区分隔离与无监听，均修复。以真实 parent loopback listener 验证网络不可达，合法静态包实际解码，第三个并发返回429。prlimit 提供1GiB地址空间限制，V8堆64MiB；不是512MB RSS硬限制。默认 Docker 禁止嵌套 namespace 时失败关闭，专用测试容器才开放对应 capability/seccomp。macOS 仍只有 RSS 采样，未宣称硬总内存上限。 |
| Passport | 超限原因之一是旧 DEBUG 优化，不能据此要求改分区。新增 build-presentation.sh 隔离复制配置并切 SIZE，不动已有 build-device 配置、分区/cardid/断言。当前 reply/action_result 已接完整共享 HTTP/PCM 下载播放 worker、取消、录音互斥及低堆降级；pending 作业保留入队 epoch，取消后不能被 worker 当成新代际复活。完整路径已链接到原 factory，最终镜像0x2df5d0（3,012,048字节），余量133,680字节，镜像边界与原厂备份检查通过。HITL 尚未接入，未烧录。 |
| Web / Tab5 | 修正裁切测试严格类型错误；浏览器裁切导出重导入通过。Tab5 当前 ESP transport 重新链接成功；未烧录。 |

## 证据入口

本地证据目录：`artifacts/tts-avatar-takeover-20260923/`。每个长命令保留 log 和 runner JSON（包括初次失败，不隐藏）。最终候选见该目录 candidate.json；包含其他任务 diff，不代表本轮独占归属。

- `gate-final.log/json`：`pnpm gate` exit0，74文件/1386单元测试、2文件/57 Chromium 测试，lint/typecheck/e2e/build通过。
- `ios-final-confirmed.log/json` 与 xcresult：exit0，5 项 app-hosted 原生播放器测试；显式确认挂起 envelope/renew HTTP 已进入，避免弱引用释放导致假通过。`swift-final.log/json`：7项相关 Swift 测试。前次 `ios-final-inflight` 的5项断言通过但 xcodebuild 收尾超时，保留为失败记录；关闭自动诊断收集后最终重试正常退出。
- `android-final.log/json`、`android-instrumentation.txt`：实际 AndroidJUnitRunner `OK (2 tests)`；离线 Gradle UTP 缺包，使用 adb 安装已编 APK 并运行原 instrumentation runner。`android-display-core.log/json`：display/core 检查。
- `qt-bounded.log/json`：完整 Qt 构建；`linux-sandbox-limit.log/json`：真实 bwrap 解码/并发；`isolation-tests.log/json`：相关服务测试。
- `passport-epoch.log/json`：完整 Passport 最终链接；`passport-image-check.json`：最终镜像尺寸、hash、factory/cardid 边界。`tab5.log/json`：Tab5 编译。

## 仍需实施与验收（按顺序）

1. Harmony 的模拟器运行与挂起续租/取消/后台故障注入；补 Apple/Android 连续事件和真实网关作业发现的整条旅程。现有原生测试不能替代后台、录音焦点和丢 ACK 的全覆盖。iOS 测试日志还提示主线程同步 AVAudioSession 激活的卡顿风险，后续需验证生命周期与异步化兼容性。
2. Qt runtime/HITL/解绑/终态、实际 UI 可见性；Web 从图制作→发布→设备授权→原生呈现→重导入的一次完整用户旅程与截图。
3. Passport HITL 接线及宿主调度回归；Watch/Wear/GT3/Tab5/Passport 等尚无新增海报呈现，外仓端按实际能力核对，不能用 capability 常量替代实现。Passport worker/codec 的峰值内存、取消延迟和录音互斥仍需板上证明。
4. macOS 解码的操作系统硬资源限制、Linux 超限负向验证。RSS 采样不能当作完成。
5. 上述软件闭合后，再做真实豆包小额调用、参数/采样率/通用女声音质、GM800兼容构建与部署、弱端烧录/音频、网线反复切换与长期使用。真实 provider 调用0次；本轮未切共享网关、未修改 known_hosts、未部署设备。

---

# 第五轮复审：原生形象已接入，运行闭环仍未验收

日期：2026-09-23。**NOT_ACCEPTED（全端产品验收未完成）；本轮直接修复后的根门禁、Apple/Android/Harmony 构建、Tab5 链接通过。** 当前工作区 `/Users/wangyixiao/WorkSpace/Octoooo`；HEAD `251f7134dd29623b29090979e996958b108d069f`，未提交候选含其他任务改动。本节替代下方第四轮的现行判断，历史不删除。

本轮完整阅读 D1–D7 实施记录，沿入口核对 Apple、Android、Harmony、Qt、Web、共享 C/ESP transport、素材隔离与新测试。这里是针对 TTS/形象变更的源码评审与修复自检，不是整个仓库所有功能、所有设备或独立 GREEN。

## 认可和纠正

- Apple、Android、Harmony 的 poster/mouth renderer 和实际播放器时间读取已经存在，Apple 自动/HITL 与手动入口分离。旧结论“原生 renderer 尚未实现”不再成立；构建不能证明页面可见、嘴型体验或生命周期正确。
- Web baseline 失败重试、快照期间新 HITL 排队、关闭时迟到响应隔离有实现与浏览器回归，本轮完整 gate 已覆盖。完整制作→发布→授权→播放→导出重导入仍缺同一旅程证据。
- Harmony preferences 的 POST 是合法兼容路径：`src/speech/routes.ts` 与 `service.ts` 同时接受 POST/PATCH。评审中曾误判并尝试 PATCH，ArkTS SDK 没有该枚举；核对路由后已撤销本轮这项错误修改。不能把它列为产品缺陷。
- RSS 是采样，512MB 测试断言不是操作系统硬上限。实际存储打满回归有进展；Linux bwrap 仍未实跑。
- Passport 的 HTTP init 探针超限是有效负证据，但它不是完整下载/播放路径的体积。4496 字节超限也不等于已经证明硬件无法支持；需 map 驱动优化或运输复用评估。

## 本轮发现并直接修复

| 级别 | 缺陷与修复 | 实际验证边界 |
|---|---|---|
| P1 | Apple start 后同步等待 envelope，随后先 `player.play()` 才判断取消，可能在迟到/过期许可下短暂出声。改为播放前检查当前代和有效期限；包络异步加载，与 watchdog/renew 分离，迟到结果丢弃，停播取消包络任务 | iOS Simulator 目标编译通过；未做原生悬挂包络的运行注入 |
| P1 | Android 在 playback lock 内下载 envelope，阻塞 stop，且期限检查发生在下载之前。将包络移到 start/focus 之前、网络不持有 playback lock；播放器读状态与 release 同步，watchdog 先查期限再画嘴，异常停播；renew 更新归属加锁 | core 测试任务和 companion/display Kotlin 编译通过；不称模拟器验证 |
| P1 | 形象迟到响应可能复活旧图或清除新图。Apple bootstrap 增加 avatar epoch 检查；Android 下载局部缓存、提交/清理/主线程回调核对 epoch、并发 mouths 访问同步；Harmony 旧 manifest 回调不再清理新代，失败只清理本代 | 三族编译通过；关闭/重绑定故障注入仍待做 |
| P1 | Apple 取消后的旧 start/clip 失败路径释放全局 speech focus，可能释放新轮焦点。只允许仍有效的请求释放；PlayGate 读写加锁。Android claim 与代检查同步，避免 stop 后旧线程重新 claim | 同上；完整焦点所有权/录音音乐恢复仍需运行验证 |
| P1 | Harmony 在 job ready 前取 envelope，可能拿到 404 后一直静嘴。移至 ready/audio 之后、start 之前，并让迟到包络核对 speech/形象代。Apple 捕获 cue 后再进入异步消费，并让旧 HITL baseline 不跨 resetLink 生效 | Harmony/iOS 编译通过。SwiftUI 合并连续事件等队列语义仍待系统验证 |
| P1 | MCU 只在请求前看准备预算；start 响应拖过 8 秒但返回新的有效 fence 时仍开 codec。开 codec 前重新检查总准备预算 | 新 ASan/UBSan 回归在移除修复的源码上 2 项失败，最终 exit 0；Tab5 完整重链 exit 0 |
| P2 | 新 baseline 浏览器测试 `page.evaluate` 返回 unknown，根门禁 typecheck 实际失败 | 补返回类型，不放宽断言；最终完整 gate exit 0 |

## 仍需实施与验证：E1–E6

| ID | 优先级与具体缺口 |
|---|---|
| E1 | P1，原生运行闭环。启动可用模拟器/平台测试，实际加载已授权角色和本地合成 WAV，验证自动回复/HITL/手动，嘴型跟播放时钟、结束闭嘴、独立开关；注入 envelope/renew 悬挂、start ACK 丢失、取消、后台、录音、音乐恢复与身份切换。不能再只交 Kotlin/Swift helper 单测和 build。检查 Apple SwiftUI speechSerial 的连续事件是否合并丢失；Android HITL 基线失败无重试，且 clearAvatar 不重置 hitlReady/seen/pending，连接世代还没有完整隔离。队列必须有界且能区分历史与新事件 |
| E2 | P1，Qt 完整目标与生命周期。源码 `refresh_avatar()` 使用 speech 的 `live(epoch)` 和 `speech_allowed()`，形象受朗读/录音状态牵连；frames_ 未在切换包/授权时整体清空，相同路径可复用旧图，版本未核对。authenticated 新请求可能与旧 speech 请求共用 reply_；仍需捕获 binding、独立 avatar epoch、取消/终态处理。ffmpeg 进程启动后的墙钟不是实际音频播放时钟。此轮容器构建两次被 Debian 502 阻断，未到 qmake。必须实际编包含 SpeechOutput 的 ALSA 目标，再做无硬件行为检查；不是补一条板上命令 |
| E3 | P1，MCU 实时边界。本轮只修 late start 越过准备预算。ESP HTTP 的 timeout 仅在 open_client 计算，write/headers/read 仍复用它；检查之间仍可能超时，不能声称“整笔绝不超过 8 秒”。codec 写入持锁、取消等待、PTT 与音乐竞争及独立 deadline 仍需验证。主机 C 测试不等于 ESP transport/板上资源证明 |
| E4 | P1，Passport 产品路径。现有探针只 init HTTP，默认不调用；需测完整调用者、真实链接增量，按 map 做不删现有产品功能的优化。禁止盲扩 factory/cardid。若可靠范围确实不能满足，给可比较的传输复用/布局迁移方案与证据，再由用户决定范围变化 |
| E5 | P1，隔离。Linux bwrap 真正启动/自检/清理，Node 支持与可执行文件/动态依赖路径需实测；RSS 采样与测试阈值不是生产硬限制。需要明确总内存策略及无法满足时 fail closed，不能降级成主进程解码 |
| E6 | P2，产品旅程与能力矩阵。把从单图制作到原生/Web 使用与重导入收成可审阅的完整流程。对 watch/Wear/GT3/Tab5/Passport/Q10/Aindle/圆屏分别核原方案承诺和实际能力；没有扬声器不能推导没有静态形象能力，也不能以 none 配置替代已承诺功能。保存配置/试听不得打开自动朗读或关闭 STT。最后才进入真实 provider、共享网关与真机 |

## 本轮验证

证据目录：`artifacts/tts-avatar-review-round5-20260923/`。

- `gate.log/json`：初次 exit 2（上述 TypeScript 错误），不是通过；`gate-final.log/json`：exit 0，74 文件/1385 测试，Chromium 2 文件/56 测试，lint/typecheck/e2e/build 通过。
- `ios-final.log/json`：generic iOS Simulator 目标 xcodebuild exit 0；`android-final.log/json`：core 单测任务、companion/display Kotlin exit 0；`harmony-final.log/json`：HAP exit 0。保留早期误用 PATCH 的编译失败日志；最终已恢复受支持 POST。
- `swift.log/json`：AssistantClientTests 5 项通过。原生应用未启动模拟器，未出声、未截图；新增异步修复仍需 E1 运行注入。
- `c-regression.json`：before exit 1/2 项失败，after ASan/UBSan exit 0；`tab5.log/json`：完整链接 exit 0，未烧录。Linux 核心测试 `compile-tests.sh` exit 0，不能代替 Qt。
- `qt.log/json`、`qt-retry.log/json`：两次容器依赖安装 exit 100（Debian 502），尚未进入 qmake；未生成 Qt 制品。只用本轮命名临时容器，无共享容器重启，失败容器已清理，未关闭 apt 签名校验。
- 最后 C 与原生收尾只影响各自平台，分别重跑 C/Tab5/Apple/Android；根 gate 不覆盖它们，未为此重复根门禁。真实 TTS 0 次，未 SSH、未修改 known_hosts、未切共享网关、未部署真机，未 commit/push。
- `candidate.json` 记录当前 HEAD、`git diff --binary HEAD` 的 SHA-256 方法和本轮相关文件 hashes（包括 untracked）。tracked diff 含其他任务，不代表本轮独占。

## 下一会话

**这次建议继续刚才的 Cursor 会话。** 它已经补出了三族 renderer，下一步以运行证据和剩余工程缺口为主，无须再次从头设计。读[更新后的 Prompt](2026-09-23-tts-avatar-REMEDIATION-PROMPT.md)并执行；若原会话不可用，新会话使用同一份完整 Prompt、同一 dirty 工作区，不能从 HEAD 重建丢失候选。

---

# 第四轮复审：局部进展成立，全端功能仍未完成

日期：2026-09-23。**NOT_ACCEPTED（全端产品尚未完成验收），本轮修复后的根门禁和受影响原生构建通过。** 当前目录 `/Users/wangyixiao/WorkSpace/Octoooo`，HEAD `251f7134dd29623b29090979e996958b108d069f`。本轮完整阅读最新实施报告，核对了共享服务/素材隔离、Web 新队列/播放/角色加载、移动取消上报、Qt 和 MCU 实现及测试。保留所有并行未提交工作；以下为最新裁决，后面的前三轮为历史。

## 对实施总结的裁决

| 项目 | 认可与限制 |
|---|---|
| C1 | 排队、运行画布和 gateway→页面路径存在。但原嘴型测试替换 play()，把 currentTime 固定在 0.05；这是模拟时钟证据，不是原生播放时钟验收。本轮已改成真正 NativeAudio，检查 playing 和自然结束闭嘴。仍不是设备扬声器/音质验收 |
| C2 | 原生 renderer、Apple 自动语音轮/HITL 入口仍未实现。none 登记诚实，但不能关闭功能需求；这是下一实施轮第一优先级，不是外部阻塞 |
| C3 | 已加终态上报，但新增 Android 共享 job 状态与同步网络、Web 等待 start 时取消、Harmony 完成判定存在缺陷。本轮修复见下。各原生平台仍无运行态故障注入证据 |
| C4 | 引用扫描已变成递归结构解析，有进展；但许可/状态/截止时间仍 substring，非法 boolean、嵌套字段、重复字段和整数溢出可误判。本轮补结构化顶层取值与严格语法边界 |
| C5 | advanced IPC 保留 Buffer 与并发拒绝生效。macOS 实际隔离测试通过；64MB V8 堆并非 RSS 限制，Linux bwrap 未跑的边界仍需保留，不升格全平台隔离验收 |
| C6 | 旧 Passport map/bin 的解读已纠正；HTTP 功能尚未实际接入或增量链接，仍 pending。不能把“能放入原余量才允许接入”当硬约束：可在保留产品行为的前提下做有依据的体积优化，再测完整镜像 |
| C7 | 仅列出板上 qmake 命令不是复现证据；本轮也未 SSH/编 Qt。Qt first HITL baseline 仅在新 attention 触发时读取，因此首次真正的新提醒可能被当历史丢弃。后续必须补实际构建及行为测试 |

## 本轮直接修复

1. **Web 作业归属与迟到回执（P1）**：下载前绑定当前作业及原认证头，start 前取消走 cancel，已取得许可才走 playback；迟到响应不创建播放器。重叠播放器先停止旧实例，旧续租回调不关新播放器；取消后迟到 create 返回也按旧身份取消。基线未就绪队列上限 64，避免无限积累。未因此宣称整个多作业队列策略完结。
2. **Android 取消竞争与 UI 阻塞（P1）**：旧 create 响应不再写入当前作业；每个作业捕获 endpoint/凭据，旧作业单独取消；取消/完成检查与 generation 同步。上报移出播放锁和主线程，使用有限队列后台执行，不让网络阻塞本地停播。上报仍 best effort，离线/队列满不能伪称服务端已收终态。
3. **Harmony 错报 done（P1）**：只有原生 completed 事件才作为自然完成依据，超时/异常/取消不再因为 epoch 未变就报 done；watchdog 在等待 createAVPlayer 之前建立，防止等待准备时越过许可；下载后、start 前重验取消。
4. **Apple 放弃作业使用错误身份（P1，部分修复）**：poll 解码失败清理作业，start 失败/取消使用创建时捕获的 endpoint/凭据执行 abandon，不用可能已变化的当前身份上报。播放后的 renew/report 仍需完整身份快照与交接保护，见剩余清单。
5. **MCU 合同解析（P1）**：bootstrap、job id/state、may_play、expires_at 改为完整 JSON 验证后取明确对象字段；拒绝重复目标字段、嵌套替代、trueX、截断、非法数字/转义和溢出；接受合法空白。引用先完整验证。当前 Unicode 转义采取保守匹配，不把此小解析器宣传成通用 JSON 库。
6. **ESP HTTP（P2）**：open 后、发送正文前再查停止；短写不误报完整 POST；非法输出容量在开连接前拒绝；探测剩余数据的负错误不当成功。1 秒 socket timeout 仍不是整笔请求的绝对 deadline，未宣称可随时跨线程打断。
7. **测试有效性**：旧“bootstrap 迟到”回归返回 JSON 但没有 Content-Type，生产 request 把它当 Response，可能没有到达预期逻辑。本轮补正确响应头；新增迟到 start 回执取消；嘴型测试去掉固定 clock/play mock，实际 Audio 播放（静音以避免测试出声）并自然结束闭嘴。

## 剩余实施清单（D1–D7，后续优先按此执行）

| ID | 范围、具体要求 |
|---|---|
| D1 / C2，P1 | 首先实现 Apple/Android/Harmony/Qt 可靠范围内的角色 renderer：已授权 poster/assets、独立开关、无嘴图静态、有嘴图用实际播放时钟、关闭/撤权清理。Apple 自动语音轮和指定 HITL 也要有真实入口。按终稿核对其他前端，不能以 capability=none 代替本来承诺的功能。无需等 qmake 才写其他三族 |
| D2 / C3，P1 | 原生取消/续租/身份切换/录音/音乐恢复的运行故障注入。Android 新后台上报仍无持久化确认，必须区分 attempted/acknowledged/unknown；Apple clip 交给播放器前 claim 失败仍可能遗留 start_committed，播放后 renew/report 读取当前凭据；Harmony fd 写入/准备失败清理与错误事件须验证。UI/build 不证明上述行为 |
| D3 / C1，P1 | Web baseline GET 失败无恢复；发生于 GET 期间的新 HITL 若同时进入 snapshot，队列按 id 排除会丢新提醒；应通过明确顺序/水位区分旧与新并测试边界。poll 阶段取消/异常仍需作业归属清理。补整个图片制作→发布授权→真实运行→导出重导入旅程；角色 fetch 失败/撤权不能长期显示旧图。此次 NativeAudio 回归覆盖限定旅程，不等于上述全部关闭 |
| D4 / C4，P1 | MCU 独立停播/绝对期限、跨线程 codec 状态与有界峰值。1 秒 HTTP timeout 是每次阻塞上限，不保证 open+write+headers+读循环整体不超过许可。完整引用解析进步不替代麦克风/扬声器互斥和板上验收 |
| D5 / C5，P1 | 实际内存上界、Linux bwrap 启动/自检、Node 支持版本和无隔离时产品提示。并发 429、32MB 常量不能替代存储打满/失败原子保留旧版、进程 RSS 的行为证据 |
| D6 / C6，P1 | Passport 实际增量链接、HTTP 产品调用者与功能不回退的体积优化；原分区及 cardid 继续保留。外部硬件不阻止先完成本地 map/链接实验。确需布局迁移时给完整兼容、备份、回滚方案，不能盲扩 factory |
| D7 / C7，P1 | 实际 Qt 构建环境与播放器行为测试。不能将板上命令文档标为可复现通过。初始化/重连时建立 HITL baseline，而非首次 attention 才 baselining；reference GET 未走统一 auth 的 timeout/redirect 设置；所有在途响应绑定身份/epoch、限额与终态。旧 direct key 自动选 direct 的默认行为须与可选开关及迁移规则一起核对。真正切换/设备播放放最后 |

范围完成要求没有缩小。本轮仍有软件未实施项，不能把“真实 provider/真机最后”当成提前收尾的理由。

## 本轮证据

目录 `artifacts/tts-avatar-review-round4-20260923/`：

- `gate-final.log/json`：exit 0；74 文件、1383 测试；Chromium 2 文件、55 测试；lint/typecheck/e2e/build 通过。
- `browser-focused.log/json`：4 项相关回归通过，其余未选中；全量结果以上条为准。包括真实 NativeAudio 跟时钟画嘴/自然闭嘴与 start 回执迟到取消，provider 为本地 SSE fixture。
- `android-final.log/json`、`harmony-final.log/json`：最后两处移动端收尾修改后重编 exit 0。root gate 不包含这两族，因此不为仅原生收尾重复根门禁。
- `ios.log/json`：generic iOS Simulator 目标 xcodebuild exit 0；未启动模拟器。
- `tab5.log/json`：完整链接 exit 0，镜像 `0x771ad0`，app 剩 `0x28e530`；未烧录。
- `c-regressions.json`：本轮新测试针对旧 C 源码出现 9 项失败；最终 C 在 ASan/UBSan 下通过。避免把“新增测试存在”直接当保护有效。
- Qt 未编译、Passport 未重链，原生模拟器故障注入未运行。provider 0 次，未 SSH/改 known_hosts、未切共享网关、未部署真机。未 commit/push。本轮修改后是自检，不称独立 GREEN。
- 最终 `candidate.json` 记录 HEAD、tracked diff SHA-256 方法、相关修改文件 hashes；tracked diff 包含其他任务，不代表本轮独占变更。

## 会话建议

**建议新开一个 Cursor 会话，仍打开同一个当前工作区。** 几轮续做补了不少边界，但原生形象和 Apple 自动入口持续未动，下一轮应把未实现功能放到施工首位。换会话不是从 HEAD 重来，也不是抹掉失败记录；完整接力信息已写入[更新后的实施 Prompt](2026-09-23-tts-avatar-REMEDIATION-PROMPT.md)。如果继续原会话，也必须执行同一份新优先级，不再以增量测试数作为交付终点。

---

# 第三轮复审：不能把剩余工作缩成查找 qmake

日期：2026-09-23。**NOT_ACCEPTED（全端完成尚未验收）；本轮修复后的软件根门禁通过。** 本次读取了 Cursor 最新完整实施记录，而不只依据用户贴出的 qmake 摘要；核对共享协议/服务/来源依赖、素材解码/变体、Web 和移动/Qt/MCU 调用路径、平台配置与测试。没有执行外部模型研究，也未审计本目标之外的整个仓库。

HEAD 仍为 `251f7134dd29623b29090979e996958b108d069f`，当前工作区 `/Users/wangyixiao/WorkSpace/Octoooo`。大量并行 tracked/untracked 改动保留，未 commit/push/部署。下方第二轮、第一轮作为历史保留，**本节为现行裁决**。

## 认可的进展

- B1 已从 Assistant 保存对象证据，并通过真实本地 gateway 的同 binding 撤权/确认失效反例。本轮重跑通过；本地 SSE fixture 不算豆包服务验收。不是还必须先切共享网关才可认可源码与本地授权路径。
- Web 已加入 presentation.speech 事件、独立 runtime canvas、编辑工程导入、设备选择；版本 grant 与分档变体也已进入服务实现。不能再复述“完全没有接线”，但真实自动/HITL/嘴型产品流程仍需验收。
- 解码已从 Worker 改子进程并设网络边界，进展成立；原文件权限和解压资源边界仍有漏洞，本轮见下。
- Apple 已用 JSONDecoder；Android/Harmony 已有播放器接线。原生形象 renderer 仍缺失，改为 none 是如实报告，不等于已交付用户要求。

## 本轮直接修复

| 缺陷 | 修复和依据 |
|---|---|
| P1：解码允许 --allow-fs-read=*，macOS 只禁 /Users，可读其他目录；固定临时目录有覆盖/同名风险；子进程无结果正常退出会清定时器却不 settle | Node 读权限仅随机私有 staging 目录，close/error/stdin 错误均收敛、清理目录；自检同时检查仓库文件和 /etc/hosts，不把挡住 /Users 当整个 FS 隔离。实际隔离解码成功，网络/文件自检通过。仍不宣称 native RSS 或 Linux 部署完成 |
| P1：PNG 到 decode 后才验档位，恶意 IHDR 可先导致大解压/分配 | 在 IHDR 立即限制 2048 边长、拒绝重复/非法 IHDR 与不支持的压缩/滤波方法，先拒绝再 inflate。新增 decode 回归 |
| P1：多帧 phone 包生成 MCU 变体时每帧按 256 缩小，整包超过 65536 像素后直接拒绝；普通两帧 256 图片就失败 | 按全部素材数量分配总像素预算后缩放。两帧实际子进程 probe 生成 MCU 181×181×2，且保留 phone/linuxfb 变体 |
| P1：Web 先 await bootstrap 后才记录播放 epoch，断线/取消后可继续创建收费作业；baseline 请求失败被当空列表成功 | epoch/身份在 await 前捕获，连接代际阻断旧响应；断线/撤权/reset 立即 disarm。baseline 失败保持未就绪，不默认空历史。新增浏览器迟到 bootstrap 不 POST 作业回归 |
| P2：iPhone 每次显式手动朗读都复用 turn nonce，已消费的 start 导致第二次点击无声 | 每个手动用户意图用新 UUID；自动去重规则不变。手动仍明确可能计费。iOS 目标构建通过，未运行模拟器 |
| 根门禁：字体缩小导致触摸目标低于 44px；GT3 单元测试直接加载设备 @system.storage | --touch-min 保留字号比例但不低于 44px；测试注入设备存储替身，不改生产存储、不降低断言。全量门禁通过 |
| Tab5 根目录配置有 LARGE=y，但构建树配置仍关闭 | CMakeCache 实际 SDKCONFIG 指向 build-device/sdkconfig；已对该构建配置开启 CONFIG_LV_FONT_FMT_TXT_LARGE，整包成功。根 sdkconfig.defaults 已有该设置，不重复改源码字体/不删除大字体。构建树配置不是自动随 Git 交付，后续环境须复验真实 SDKCONFIG |

## 当前剩余项（C1–C7）

| ID | 尚未关闭的事实与下一步 |
|---|---|
| C1，P1 | Web 的新自动/HITL 事件没有贯通到真实浏览器播放及角色时钟验证。baseline await 期间事件直接丢弃，需定义排队或重同步，既不播历史，也不漏连接期间的新 job。runtime 异步加载须隔离身份/版本变化，撤权清空旧素材。补真实 gateway→WS→页面→Audio/runtime 的 fixture 集成，不能仅 import 工程后断言 canvas 隐藏 |
| C2，P1 | Apple/Android/Harmony/Qt 等仍无用户配置的角色 renderer；Apple 主要手动朗读，不等于自动语音回复/HITL 全部闭合；Harmony 同时接 assistant.* 和 presentation.speech，需要证明同一 turn 不重复抢占/发起。完成本轮可靠范围内的实际各端入口、静态降级、播放时钟嘴型，不能以 none 表格替代实现 |
| C3，P1 | 原生生命周期只有源码/构建证据。Apple 请求缺任务取消/重绑定贯穿检查；Harmony 首次 await 后到创建作业前 epoch 检查不足，取消后仍可能提交计费请求；三族音乐/录音焦点、后台与迟到回调须有运行反例。Web/native 完成或停止时应同步作业终态，不能只停止本机而长留 start_committed |
| C4，P1 | MCU 仍是手写字符串/对象扫描，不是完整 JSON 合同解析；HTTP timeout 8 秒超过许可窗口，循环检查取消不等于阻塞期间可停播；Tab5 codec 全局状态跨线程取消仍待证明。类型化/结构化解析、有界 IO 与独立停止机制及回归在上板前完成 |
| C5，P1 | 当前隔离降低风险但没有 OS 总 RSS 约束，Linux bwrap 路径与自检缺运行证据；--unshare-net 不等于 connect 必然 EPERM，自检可能拒绝安全环境。Node --permission 与项目 Node>=20 的支持边界需显式检测。保持 fail closed，补实际支持矩阵/内存峰值和失败清理；不得删自检换绿灯 |
| C6，P1 | Passport HTTP 未交付。磁盘已有 firmware/ai-passport/build-device/octoooo_ai_passport.map，不能再笼统写没有 map；旧报告拿 libesp_http_client.a 的磁盘长度当链接增量不成立。基于现有 map、--gc-sections 和实际增量链接分析/复用/裁剪，不盲扩 factory、不碰后续 cardid。若需布局迁移，给出数据兼容和恢复方案再按授权处理 |
| C7，P1 | Qt SpeechOutput 仍未编译；当前 tests/tts.pro 只编 DoubaoResponse，不覆盖播放器。限定一次已知路径/已有构建环境检查后，应使用可复现 Linux Qt 构建环境或所需目标工具链，不能无限搜索主目录；macOS qmake 本身也不能完成依赖 ALSA 的 Linux 产品构建。编译完成后仍须播放网络/取消故障测试 |

上述是本轮尚未关闭的实施/验收清单，不将其全部归为外部设备阻塞。来源授权与分版本素材已进步的部分，保留并持续回归，不要求机械重做。

## 本轮验证与边界

证据目录 `artifacts/tts-avatar-review-round3-20260923/`：

- `gate-final.log/json`：pnpm gate 退出 0；74 文件、1380 测试；Chromium 2 文件、53 测试；lint/typecheck/e2e/build 全通过。
- `gate.log/json` 保留第一次失败：新浏览器测试动态 import 被 Vitest 转换（已改为浏览器内字符串执行），以及与原生并行构建期间其他测试超时/时序失败。没有放宽这些断言，最终单独全量 gate 通过；不把第一次失败删掉。
- `ios-final.log/json`：iOS Simulator 目标 xcodebuild 退出 0；先前 fontStep 构建失败在当前工程已不复现，非本轮重写字体逻辑。
- `tab5-final.log/json`：ESP-IDF 5.5.5 完整固件退出 0；`tab5.log/json` 保留修复实际构建配置前的大字体编译失败。
- `decoder.log/json` + `decoder-probe.ts`：真实子进程、自检、双帧三档输出通过。不是全攻击面或 Linux 运行验收。
- `local-checks.json`：Linux 纯 C++ 合同与共享 C ASan/UBSan 通过；它们不覆盖 Qt 网络播放器。`native-artifacts.json` 记录现有 Passport map/bin 与本轮 Tab5 bin/实际 SDKCONFIG hashes。
- Android/Harmony 本轮未改，未重复其构建；Cursor 的成功是实施方证据，不升级成本轮独立重跑。所有移动平台本轮未运行模拟器。Qt 未编译，Passport 未重新链接。
- provider 0 次、未 SSH、未改 known_hosts、未切共享网关、未烧录/部署、未搜索/回显密钥。未 commit/push。修复后为本轮自检，不称独立 GREEN。

## 接力决定

**继续刚才的 Cursor 会话**，先让它重读本节和更新后的[实施 Prompt](2026-09-23-tts-avatar-REMEDIATION-PROMPT.md)。这次的中断是工具链搜索，不是必须丢弃会话的原因。其实现有实际进展，继续可保留上下文；不要继续无限查找 qmake，也不要将其作为其余 C1–C6 的前置条件。只有原会话不可恢复或目录错误才新开，并携带当前 tracked/untracked 候选。真实 TTS/共享网关/真机依然最后做。

---

# 全端 TTS / 轻量形象：第二轮复审

日期：2026-09-23。**结论仍为 NOT_ACCEPTED：软件缺口尚未闭合，真实服务与真机继续最后做。** 本轮核查 Cursor 第二份总结及当前工作区，不将旧总结、测试数量或编译成功当产品验收。工作目录 `/Users/wangyixiao/WorkSpace/Octoooo`，HEAD `251f7134dd29623b29090979e996958b108d069f`；候选包含大量 tracked/untracked 并行变更，未 commit、未 push。

## 第二轮已直接修复

| 问题 | 修复与验证边界 |
|---|---|
| P1：实际浏览器 CSP 禁止 Blob 图片和音频，旧假播放器测试未发现 | `src/gateway.ts` 仅增加 img/media 的 blob 许可；增加真实图片 canvas 和 NativeAudio playing 回归。不是扬声器音质验收 |
| P1：Web 保存草稿时提前 grant 未发布包，404 阻断发布 | `web/presentation.js` 草稿只保存，发布后才授权；重导入更新目标 id；导出不烧入锚点辅助线；Blob URL 与错误处理补齐 |
| P1：原生续租 HTTP 悬挂可越过本地播放许可；旧回调污染新播放 | Android、Apple、Harmony 增加独立到期 watchdog、epoch 和有界许可；Android 修复 ready 后仍轮询及下载/资源清理；Qt 增加独立 deadline 与旧 epoch 隔离。移动三族编译通过；Qt 本轮未编译 |
| P1：iPhone 文字提交后自动走收费的 manual 合成 | 改为明确点击“朗读回复（可能计费）”；生成/录音/退出取消，claim 成功才播放 |
| P1：Tab5 用 uptime 比较服务端 Unix 到期时间 | `octo_speech.c` 改 gettimeofday，结束释放音频占用；现有 SNTP 可定位。构建通过，实际对时/音频打断尚未上板验证 |
| P1：MCU 截断 WAV 仍报成功；过期许可仍开 codec；字符串指针越界 | `presentation_pull.c` 校验完整数据长度、PCM fmt、开播和续租期限，修复指针运算；新增反例在旧源码失败、修复后 ASan/UBSan 通过 |
| P2：素材串行队列无限持有输入 | `src/avatars/isolate.ts` 最多两个待处理，超额拒绝；这不等于进程/文件/网络隔离 |

## 当前仍须关闭的软件项

下面 B1–B8 是当前检查清单，取代下方第一轮 R 表中的过时事实；第一轮产品要求没有被取消。

| ID | 优先级与当前证据 | 验收要求 |
|---|---|---|
| B1 | P1：`gateway.ts:rememberSpeech` 只从 confirmation/speechAnchor 取得活动依赖；普通事项列表、详情、源任务回复可能依赖为空，`service.ts:checkOrigin` 遍历空集合即跳过源对象检查。speechAnchor 未完整覆盖 superseded/settled。Agent 已改精确 get，认可该修复 | 从真实 Assistant→gateway 路径保存最小原对象/revision/投影依赖，在外发、取音频、start/renew 重验；同 binding 下撤销原对象、更新投影、确认过期/被替代必须失效。手工给 service 注入依赖的测试不够 |
| B2 | P1：Web noteAssistant 只存 ref，没有 auto job 创建；consumeAssigned 仅 refresh 设置时调用且只取一个作业，缺新回复/HITL 到达驱动。若恢复时消费旧 ready job，可能播旧内容。多个 native/MCU 选择只匹配 turn/kind，未匹配 result_kind | 真正连接当前语音 turn、result_kind、设备身份与 generation；冷启动 baseline、重连去旧、HITL episode 去重；nonce 区分结果类型，取消后不得复活 |
| B3 | P1：Web 嘴型画的是编辑器 studio.images，没有加载已分配 manifest/assets 的独立 runtime；原生静态说明不是角色显示。裁切导出丢弃原图，不能完整恢复编辑源。设备授权界面仍依赖手填 id/generation | 从图制作→保存发布→选择真实设备→打开呈现→实际角色显示→播放时钟嘴型→导出重导入继续编辑闭环。明确可交换展示包与可恢复编辑工程的边界；能力不足明确静态或 unsupported |
| B4 | P1：Worker 与主进程同权限，空 env/96MB V8 堆不约束 FS、网络、Buffer/native 内存；staging/version 总存储额度未闭合 | 真实可终止受限解码与资源预算，无法安全开放的输入格式关闭；失败保留旧版。队列限制不能代替安全边界 |
| B5 | P1：发布覆盖相同 avatar id，grant 未固定版本；tier 检查不等于每设备生成/交付对应 variant | staging→预览→原子发布；设备授权固定 version/variant，升级显式生效，撤销/缓存清理，弱端不得下载富端整包 |
| B6 | P1：移动端虽已接线但缺运行态故障验证；Apple transport 仍字符串拆 JSON；Harmony 靠设置按钮消费；Android 音频协调常量不证明音乐/录音互斥；MCU substring JSON、阻塞 IO/codec 的本地 fence、跨线程取消仍待验证 | 类型化合同解析；模拟器/隔离运行覆盖取消、迟到回调、续租悬挂、重绑定、后台、录音、音乐恢复；MCU 结构解析与 bounded IO，并发状态安全。Qt 本轮修复须补真实编译 |
| B7 | P1（Passport 功能缺失）：当前二进制实际大小 0x2ff2a0，factory 0x300000，仅余 0xd60；HTTP 没有留在固件。此前超出 0x7e60 是实施方报告，本轮未重现 | 查 link map，优先复用下载栈/降低代码体积；不得直接放大分区覆盖后续 imgstore/image/cardid。若需迁移，先给完整布局/数据兼容和回滚方案，再按授权实施。不是硬件天然不支持 |
| B8 | P2：报告将上述范围缩成嘴型/外部环境；旧 artifact “不存在”的描述与本轮磁盘事实不符；PRODUCTS 的 static/sprite 必须有实际 renderer 支撑 | 逐前端入口、调用链、构建、运行、真机分开记录；密钥只可称在已搜索位置未找到，不能推出整个环境不存在。当前日志不能替代后续候选验收 |

## 第二轮真实验证

证据目录：`artifacts/tts-avatar-review-round2-20260923/`。最终 `candidate.json` 记录 HEAD、完整 tracked diff hash 和本轮相关文件 SHA-256；tracked diff 包含其他任务，不代表本轮独占归属。

- `gate-final.log/json`：`pnpm gate` 退出 0；73 个文件、1374 项单元测试、2 个 Chromium 文件/51 项测试、lint/typecheck/e2e/build 通过。
- `gate.log/json` 保留第一次失败：新增真实图片流程暴露 CSP，修复后最终 gate 通过，不掩盖失败。
- `android.log/json`：companion/display Kotlin 编译退出 0。
- `ios.log/json`：generic iOS Simulator 目标 xcodebuild 退出 0，未启动模拟器。
- `harmony.log/json`：第一次 SDK 环境失败；`harmony-sdk.log/json`：指定现有 DevEco SDK 后 HAP 构建退出 0，未运行模拟器。
- `tab5.log/json`：ESP-IDF 5.5.5 build-device 退出 0，未烧录。
- `c-before.log/json` 旧源码反例失败；`c-final.log/json` 最终共享 C 使用 ASan/UBSan 通过。
- Qt qmake/qmake6 本轮未找到；`SpeechOutput.h` 修改仅源码检查，不能列为 Qt 编译通过。Passport 本轮未改/未构建，仅核对已有产物大小。
- 未做真实 provider 请求、SSH、共享网关重启、真机部署、模拟器出声、主观音质评价。未读取/回显真实 key。当前修复为评审者直接修复后的自检，不能宣称另一位 reviewer 的独立 GREEN。

## 下一步

**建议新开 Cursor 会话，在同一个当前工作区继续。** 两轮摘要都低估了产品调用链缺口；新会话应按 B1–B8 和完整用户流程建立验收事实，而非承接“只剩嘴型和真机”的结论。不要重新 checkout HEAD、丢弃 untracked 文件或覆盖本轮修复。

使用更新后的[完整实施 Prompt](2026-09-23-tts-avatar-REMEDIATION-PROMPT.md)。软件闭合与模拟器/构建在前，真实服务和 GM800 联调在最后。没有要求再开 Pro 研究或自动外派 reviewer。

---

# 第一轮历史记录（以下“本轮”均指第一轮；当前结论以上方第二轮为准）

# 全端 TTS / 轻量形象：源码评审与直接修复

日期：2026-09-23。**结论：NOT_ACCEPTED（全端产品完成验收不通过）。** 当前候选可以继续施工，但不能直接进入全端部署。问题不只是外部设备与密钥；共享授权、Web 产品闭环、原生接入和素材处理还有实现缺口。

本轮以[融合终稿](2026-09-23-tts-avatar-consolidated-final.md)为基准，核对了 Cursor [实施报告](2026-09-23-tts-avatar-implementation-result.md)、共享服务/网关入口、Web、Qt、移动端/固件接线与测试。报告是待核实的材料，不是完成证明。本轮未重新执行两份 Pro 报告中的外部调研，也未审计与本目标无关的 IM/Agent 控制改动。

评审初始 HEAD：`251f7134dd29623b29090979e996958b108d069f`；目录 `/Users/wangyixiao/WorkSpace/Octoooo`。工作区原有大量并行未提交变更，本轮未 reset/stash/提交/推送。当前 HEAD 不能单独代表候选。

## 本轮已直接修复

| 原问题 | 修复与边界 |
|---|---|
| P1：旧 full 引用在权限/投影变化后仍能外发；下载与续租只按 device_id 查行 | 新增当前设备 resolver；ref/job 绑定 binding、generation、呈现档和网关递归授权 fingerprint。创建、提交、上游返回、作业读取、音频/包络、start/renew 重验。Agent result 重查现有设备结果访问；attention 重查 source 与 episode。Assistant 原对象依赖仍见 R1，不能宣称所有权限闭合 |
| P1：同 device_id 新绑定继承旧开关与 grant | prefs 和 TTS/avatar grant 记录 binding。新绑定默认关；旧候选无绑定证据的数据不自动补授权。部署迁移后需要显式重新配置旧 grant，不应为保持开关而跳过校验 |
| P1：关停/配置变化后的现成音频仍能 start/renew | 重验 prefs/profile revision、TTL 和当前策略；凭据每次轮换都增加 profile revision；取消/完成不能通过上报 playing 复活 |
| P1：renew 每次累加旧 expires，短时间多次请求可透支未来许可 | 改为 now + 5 秒，禁止过期或已结束许可续租；保留总时限 |
| P1：202 实际等待完整上游请求，relay 可能先超时 | 创建持久化作业后即返回；后台 pump 共享同一 Promise，循环处理队列。服务停止先取消在途请求并等待结束再关闭数据库 |
| P1：手动缓存只匹配 profile revision，可能复用另一 profile 的音频，并延长旧产物生命 | 移除不安全复用分支。当前每次新的手动意图可能计费；恢复复用须完整匹配授权/原对象/profile/TTL，并明确提示，不得退回旧查询 |
| P1：max_bytes 从未参与预算 | 按外发短文 UTF-8 bytes 原子预留，提交时记账，未提交取消/过期释放；金额仍 unknown。这里明确为文本外发预算，音频另受 provider 响应上限限制，不将二者混称 |
| P1：正文、refs、音频永久留存 | 重启清除 refs；定期 sweep 与创建入口清理十分钟过期正文/音频/包络，保留去重 metadata。先释放排队预算再清理文本。SQLite 逻辑删除不承诺物理介质/备份安全擦除 |
| P1：公网 IP literal 可绕过 HTTPS 限制 | 拒绝公网明文 HTTP；增加上游绝对请求期限，清理 AbortSignal 监听；endpoint 的 LAN/loopback 许可跟随选定 profile，不能按 URL 任取另一 profile |
| P2：WAV/PCM 与包络不一致 | 校验 RIFF 总长、fmt/data 重复、采样率、block align、byte rate、帧对齐；拒绝当作小端 PCM 的 audio/l16。包络 hash 改为实际交付 WAV 的 hash |
| P1：Web 续租悬挂时可以一直播放；旧请求可能在取消后开播 | 增加请求期限、本地 lease 到期停播、播放 epoch、身份变化检查；start 请求前保留消费记录；关闭开关/隐藏页面停止本地播放器。增加 Chromium 行为回归；不代表完整音频焦点协调已完成 |
| P1：详情页“朗读”播放最近一条，与当前事项无关 | 暂停该按钮并显示原因；保留设置中的明确“播放最近一条”。需补 typed origin 后再启用，不可偷偷用最近一条代替 |
| P1：构建后仍寻找 inspect-worker.ts，并依赖开发期 tsx | 按 source/dist 选择 worker.ts/js；实际运行 dist worker 静态包 probe 成功。只修运行路径，未将 worker 升格为安全沙箱 |
| P2：install-key 读取任意失败都会重置去重密钥 | 仅在文件不存在时创建；已存在但不安全/不可读时失败，不静默更换去重 key |

本轮修改的产品/测试文件：`src/speech/{service,endpoint,sse,wav}.ts`、`src/avatars/isolate.ts`、`src/gateway.ts`、`web/presentation.js`、`tests/{presentation,browser-ui}.test.ts`。共享文件包含其他任务变更，不能按整文件回滚。本轮修复做了自检，**修复后的候选未经过另一位独立 reviewer 验收**。

## 仍须施工的阻塞项

这些是当前代码问题，不应写成“只缺真机”。优先级 P1 表示在本功能验收/切换前必须关闭。

| ID | 优先级、证据 | 必须达到的结果 |
|---|---|---|
| R1 | P1，`src/gateway.ts:rememberSpeech` 与 `src/speech/service.ts:checkOrigin`：Assistant 只记录短文/turn，未保存原活动依赖与确认截止；同 binding 的源对象撤销、确认过期仍缺对象级检查。Agent 使用最近20条列表代替按 id 精确 get，也会误拒仍有效旧结果 | 保存最小授权依赖和原对象 revision/有效期，复用现有访问检查；confirmation ref 不越过 deadline。Agent 逐对象 get，而不是把 list 截断当授权状态；补同 binding 下撤对象权限回归 |
| R2 | P1，`web/presentation.js:saveProfile`：保存自动授予四类外发、硬编码 generation=1、预算20/4MB；没有设备选择/显式类别与预算授权。LAN、loopback、无鉴权已有本地服务选项不能从 UI 配置；每次保存新增 profile，留空密钥不是更新旧凭据 | 保存与授权分开，复用 owner 当前设备身份/generation；用户选择目标、类别、预算及触发；明确服务执行位置；可编辑/轮换/撤销，不默认扩大外发范围 |
| R3 | P1，弱端 patchPreferences 被拒绝，但 owner 路由没有对应偏好管理。HITL 只有服务 API，没有可完成的 owner 设置流程 | 由 owner/获准伴机设置弱设备独立开关、profile、quiet、HITL指定端；绝不能放宽弱端 owner 权限来“解决” |
| R4 | P1，Web 只有 preview/manual；没有语音回复 auto 触发或 HITL job 消费。GM `SpeechOutput.h` 有调用链，但 pending 只等约3.6秒，client_generation固定1，无续租/本地deadline；延迟poll可能在取消后复活。服务端 HITL job 的 generation=0 与 GM 固定1不匹配；HITL 客户端还依靠自己扫描 attention | 自动只消费当前语音 turn 的正确 result_kind；HITL 消费已创建的当前 episode/job，不另造一套业务去重。设计明确 job discovery/客户端代际协议。Qt 全部回调/定时器受epoch与身份保护，等待覆盖上游期限，实际播放器受permit约束；重新检查音乐与录音焦点 |
| R5 | P1，Apple 仅静态说明/能力常量与 coordinator；Android 主要 coordinator；Harmony PresentationPlayback 未被页面实例化调用。三族源代码搜索不到 `/v2/presentation` transport。Tab5/Passport PCM begin 只有声明/定义、没有产品调用者 | 真正接入配置、引用/作业协议、播放器生命周期和 renderer。MCU 补有界HTTP下载、格式协商、取消/录音互斥、内存不足降级。helper能编译不等于产品接线完成 |
| R6 | P1，`web/presentation.js:buildPack/importPack`：只有中心缩放裁切、固定锚点；没有用户拖动裁切/锚点；重导入只上传服务器，不还原编辑；没有目标设备选择和运行时manifest/asset/envelope渲染调用。各原生端也没有形象runtime | 用户从图→裁切/锚点→可选眼嘴→预览→设备选择→私有保存→打开呈现→导出重导入完整走通；默认关闭。无嘴图静态；嘴型用实际播放时钟。保留非AI、非Cubism边界 |
| R7 | P1，`src/avatars/isolate.ts` 是同进程 Worker，空env并不限制进程文件/网络访问，96MB V8堆不等于 Buffer/解码总内存。`inspect-pack.ts:webpSize` 仅读头；未完成真实WebP解码验证，也没有跨asset总像素预算/并发额度 | 受限可终止解码进程、无秘密/无网络/最小文件访问和内存/并发/总像素限额；达不到的格式关闭。严格解码再生成安全变体，失败原子保留旧版。不能仅改文案称“隔离解码进程” |
| R8 | P1，avatar grants只绑定设备/选中avatar，本轮补了binding，但manifest返回整包；tier没有按设备授权限制，版本覆盖会立即影响已授权设备，缺用户预览后的原子发布流程 | 每设备授权variant/版本，低能力端不下载整套富端素材；先staging/预览再发布，失败不污染当前版本；明确撤回和缓存清理 |
| R9 | P1，`src/speech/contract.ts:PRODUCTS` 把 Apple/Android/GM 等标 implemented/sprite，超出实际调用链；实施报告声称“每次取音频和start都重验”在原候选不成立 | 重写产品矩阵和报告，按未接线/已接线/已构建/模拟器/真机分栏；平台 unsupported 只用于真实能力限制，不用于规避可做的实现 |
| R10 | P2，quiet跨午夜只按当前星期判断；默认设置对人工播放/preview的“desired/effective/reason”有混淆；没有有界持久化数据总量策略。HTTP Range可返回整个有界provider产物，不能据此声称MCU已有环形缓冲 | 补按规则起始日解释的跨午夜测试、状态一致性和资源总额度；MCU独立验证实际峰值，不能借服务端上限替代 |
| R11 | P1，现有测试主要验证函数/通用页面，未覆盖上述实际产品链；“无工具链”没有探测充分证据 | root gate之外补真实gateway鉴权/撤权集成、Web自动/手动/HITL/取消/角色制作行为，以及各平台源码构建。工具链、SDK、签名、模拟器、硬件分别探测，不混为一项 |

R1–R11 是本轮定位出的剩余工作；并非保证不存在其他缺陷。续做者仍需检查相邻路径，不能只使已列测试变绿。

## 按方案验收，不按文件数量验收

| 范围 | 当前裁决 |
|---|---|
| I0 基线/保护已有修改 | 已保留；最终接力必须带未跟踪文件与本轮修复，不能仅checkout HEAD |
| I1–I3 合同、授权、adapter、job | 有实现，本轮修复多项边界；R1–R4/R10仍阻断完整闭环 |
| I4 Web | 手动/试听部分可用；自动与制作/呈现未完成 |
| I5 GM800 | 有候选网关TTS代码，未满足permit/取消协议；既有直连与设备状态本轮未改 |
| I6 自制轻量形象 | 有制作预览/包雏形；用户闭环、renderer、隔离与发布未完成 |
| I7 Apple/Android/Harmony | 主要基础类，不是仅欠真机验证的完整源码 |
| I8 受限端/外仓 | MCU helper未接入；手表/GT3静态描述不等于实际静态资源接入；外仓仍需保留身份与能力边界逐项核对。无关dirty不是自动免做的理由，可隔离必要变更 |
| I9/I10 Cubism/AI | 继续不启用，不扩大本次范围 |

本机验证到 Xcode 选中路径 `/Applications/Xcode.app/Contents/Developer`，`swift/xcodebuild/java` 可定位；`/Applications/DevEco-Studio.app` 存在。这只能推翻笼统“无工具链”，不证明所有SDK/签名可用。本轮未编移动工程，不把工具可定位写成构建通过。

## 本轮证据

- 最终 `pnpm gate` 退出码0：lint、typecheck、73文件/1370单元测试、2文件/49 Chromium测试、e2e、build通过。日志：`artifacts/tts-avatar-review-20260923/gate-final.log`，runner摘要同目录 `gate-final.json`。
- `tests/presentation.test.ts` 当前22项，包含本轮新增的真实行为边界；新 Chromium 测试验证本地lease到期停播、试听不打开自动开关、详情错误播放入口禁用。上游/播放器采用fixture，不是实际音质验证。
- `sh surfaces/linux/display/compile-tests.sh ...` 退出码0，all passed；日志同目录 `linux-core.log/json`。这是纯C++合同，不覆盖Qt网络/真实扬声器。
- build产物 `dist/avatars/isolate.js` 接收合法静态包probe成功；`dist-probe.json`。不证明恶意素材隔离。
- `git diff --check` 通过。最终候选信息见 `artifacts/tts-avatar-review-20260923/candidate.json`：包含HEAD、tracked diff指纹、相关文件hash。tracked diff涵盖并行修改，不能解释为本轮独占归属；artifact目录为本地证据，不假称已在GitHub可见。
- 真实provider调用0次；未读取/输出真实TTS key；未调SSH/未改known_hosts；未重启共享网关；未安装/部署/修改任何真机。
- 未运行：移动平台构建/模拟器/真机、MCU交叉编译/上板、Qt全程序、真实TTS计费请求、用户音质与制作体验评价。原报告的这些缺口没有被本轮root gate覆盖。

## 接力决定

**继续刚才实施的 Cursor 会话。** 它掌握并行dirty与原生修改上下文；本轮源码已改变，必须重新读取当前文件和本评审，不能照旧摘要重放或覆盖。无需先开新会话或再做一轮Pro方案研究。只有原会话不可恢复/项目目录错误时，才用同一份完整Prompt新开会话，并带齐本地候选。

续做入口：[评审后连续实施 Prompt](2026-09-23-tts-avatar-REMEDIATION-PROMPT.md)。顺序明确：**补齐软件 → 软件/构建/模拟器验收 → 最后真实服务与真机联调**。修复证据未关闭前，不切当前共享网关或GM800。不因“真机最后”提前中断其余可做的软件工作。
