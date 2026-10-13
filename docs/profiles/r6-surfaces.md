# r6 多设备运行与验收边界

本文件描述本次隔离候选；不把原仓库中旧安装记录当作 r6 实机通过。正式实现交接仍是 `docs/plan/2026-09-09-personal-multi-surface-integration-plan-IMPL-PROMPT.md`。所有真实来源、证书、设备、网络启用须完成 C2；本文件不自动授权安装。

## 共享语义与平台边界

| Surface | 身份 / 输入 | 呈现与交互 | 构建与恢复边界 |
|---|---|---|---|
| iPhone / iPad | SwiftUI，共用 SurfaceStore；每个安装独立 Keychain device token | 三页用量/事项/来源，显式 read/dismiss；后台停止缓存，前台恢复授权；APNs 手动启用 | 主仓 `surfaces/scripts/verify-surfaces.sh --platform apple`（2026-09-15 前为 AI_Monitor 候选）；模拟器临时签名不是实体设备签名 |
| Android 手机/平板/BOOX | Compose companion flavor，包名 `org.octoooo.r6.android`；Keystore 加密独立 token；Android 12+ | 三页用量/事项/来源；窗口适配、手动 E-Ink 刷新；read/dismiss；FCM 需 Google Play 服务 | `--platform android` 的 companion 制品；没有 GMS 的设备保留原生查询，不能报告 FCM 可用 |
| 安卓智慧屏（GM800） | 独立 display flavor，包名 `org.octoooo.r6.display`；device id `display-*`；`form_factor=ambient` `mobility=fixed` `auth_class=weak` | 待机/用量/事项/设置四页+语音；打开≠已读，屏上无批准/回发；常亮/BOOT/HOME；局域网 HTTP 仅 RFC1918；无 FCM | 与 companion 分开组装 `assembleDisplayDebug`；不改设备休眠/旋转/双启动；无 GMS 属预期 |
| Linux 智慧屏（GM800 Ubuntu） | 独立进程 `anyvia-display`；新 `display-*`；同一 profile；库存 `gm800-smart-display-linux` | 开机全屏、无普通桌面；Qt LinuxFB + 软件渲染；ALSA 直采；弱屏 scope 不含回发 | 方案 [2026-09-21-gm800-linux-display-plan.md](../plan/2026-09-21-gm800-linux-display-plan.md)；2026-09-21 真机 LinuxFB 探针已出图、网关可达；空闲 PCM 不是真人声；四页未做；不改双启动 |
| HarmonyOS 手机/平板 | ArkUI，HUKS 加密 token；Native PushKit | read/dismiss；系统权限后手动启用推送，通知只触发重新同步 | `--platform harmony`；当前 unsigned HAP 仅自有模拟器验证；真实签名与项目权限待 C2 |
| Apple Watch | 独立受限 Keychain 身份，SwiftUI | 只读、summary 上限，不能 read/dismiss/reply；手机通知镜像不代表表端独立投递 | `--platform watches` 的 watchOS；实体手表伴机与镜像另验 |
| Wear OS | 独立受限 Keystore 身份，Compose | 只读、授权分页；手机通知镜像 | `--platform watches` 的 Wear；真实 GMS/伴机设置另验 |
| 华为 GT3 | HarmonyOS 伴机 + 独立 weak child grant，官方 Wear Engine 通道 | Lite 协议摘要、分页、租约失效清屏，无已读/回复能力 | JS/Python/ArkTS 协议测试；官方 Lite SDK、签名、实体安装尚未完成，不称为可安装表端制品 |
| Aindle / Kindle | 新的 Octoooo 输出服务，凭独立 weak token 拉 Core 已授权快照 | `/eink.html`、`/dash.png`、`/projection.json`；完整分页，静态有效期明确，不能回写 | Aindle 候选 `npm run check`；现有 8787 不公开、不替换；Oasis 保留旧安装和恢复物 |
| Q10 | 受限 projection，`Q10_OCTOOOO_BINDING_FILE` 中保存准确 HTTPS URL/device_id/token，0600 | 文本三页、事项 offset 分页；未知不归零，过期拒绝；无读态操作 | `python3 -m unittest discover -s ai-terminal -p test_q10_monitor.py`；真机 QNX、CA 和 curl TLS 能力须单验 |
| 微雪 1.75C | 可信宿主 bridge 消费受限 projection，每板独立身份 | 466×466 圆屏、分页，保留 PTT/音频/USB 恢复，r6 投影不成为真审批 | `mini/gate-full.sh`；不把旧 voice/hook 权限扩展到 r6；板级、语音和刷机分别验 |
| Tab5 | ESP32-P4/C6 独立配对 token；相同 r6 SnapshotPage 元数据 | 每页最多 16 条，显式下一页/首页/历史；来源与用量观察卡，60 秒租约到期清屏 | `firmware/tab5` 的 IDF 构建、C parser test 与真实 LVGL 离屏渲染；保留音频/SD；Wi-Fi/NVS/原固件先备份后经 C2 刷写 |

共享的是 Activity、SourceObservation、UsageFact、对象授权、呈现上限、分页一致性与过期语义；不共享各板驱动、字体坐标、OS 密钥库或 SDK。缓存水位只有完整快照/完整增量成功后前进。通知、ACK、页面打开、手机到手表镜像均不自动 read，也不改变来源任务状态。

## 设备入口与通知

`OCTO_DEVICE_TLS_ENABLED` 默认未启用。显式提供 host/port/证书/私钥后，Core 增加独立 HTTPS/WSS 监听；同时要求 owner/Agent 原 HTTP 监听仍在 loopback。无 TLS 降级、无 reverse proxy 信任头绕过。HTTP 提供设备同步/用量/来源/历史、read/dismiss、push 登记，以及文本助手 `POST /v1/assistant/turns` 与 `POST /v1/assistant/confirmations`，首先验证设备身份；WS 只允许 pair.request/auth/read/dismiss/ping。owner/source token 即使访问允许路径也不能使用设备入口。配对批准和 grant 修改仍由本机主人入口执行。reply/audio/事件写入/owner 控制面仍不在公网入口白名单。文本助手已放开，音频仍排除。

APNs、FCM、Harmony 推送密钥只有显式 ENABLED 才读取；通知固定为“有更新，打开应用查看”，没有事项内容、来源路径、动作参数。每次发送前重查当前设备、对象范围、绑定 fingerprint、呈现上限和通知策略；attempt 持久化去重，重启中断记 unknown，不补发历史。provider accepted 只证明提供商接收，不证明手机显示或手表镜像。

Aindle 新输出服务使用 `AINDLE_OCTOOOO_CORE=https://<设备入口>`，仅监听 loopback 8792。旧 8787 仍为内部数据服务，不能暴露。弱屏的独立 TLS 输出监听已实现，默认关闭，C2 选择证书与域名后才启用；配置和恢复说明位于 Aindle 候选 `docs/r6-output.md`。实测 PNG 使用 `AINDLE_CHROME` 指定 Chromium headless shell，系统 Google Chrome 的首次测试超时，不能据此声称默认 Chrome 已通过。

## 安装前与恢复

1. 固定所有候选的 HEAD + diff 指纹，保留旧制品、SHA256、安装版本与配置/NVS；只记录标识与路径，不把密钥或私有记录写入证据。
2. 按独立逻辑设备申请配对，主人选择准确来源/用量账户和呈现上限；手表与弱屏不沿用手机 full grant。验证撤销和重连后清屏，再启用任何推送。
3. Apple 明确 Team/bundle/entitlements/profile/APNs 环境；Android 明确包名、签名证书与公开 Firebase app 参数；Harmony 明确 AGC 项目、签名 profile、Push 权限/category；GT3 官方 Lite 工具链单列。不得以模拟器可安装代替上述条件。
4. 固件先确认 USB 序列号、板型、原 flash 分区/NVS 与恢复命令；仅对用户选定的准确设备操作。不得覆盖既有 Agent hook、P240 服务或其他板卡配置。
5. 恢复时停用本次新增的推送登记/TLS监听/常驻项，撤销本次 device grants；恢复保存的原制品与配置。只有本次确实创建且可归属的临时状态可清理，原服务、会话和来源历史保留。

## 打包能力核查（2026-09-15，并入主仓 `surfaces/` 后实测）

| 平台 | 能产出的制品 | 实测证据 | 缺口 |
|---|---|---|---|
| iPhone / iPad | Debug `.app`（`UIDeviceFamily` 1,2），Team 5CS6HUB4P2 开发签名 | `verify-surfaces.sh --platform apple` 全 PASS；`xcodebuild -sdk iphoneos` 真机签名构建成功（`artifacts/r6/device-build-check-20260915T152001Z`） | 开发 profile 限 8 台注册设备；无 Distribution/Ad Hoc profile 与 ExportOptions，不能出 TestFlight/App Store IPA；APNs 仅 development 且 Core 未配置 `OCTO_APNS_*` |
| Apple Watch | Debug `.app`（`org.octoooo.r6.watch`，通配开发 profile） | watchOS 真机签名构建成功；watchOS 模拟器 UI 已 PASS | Series 10 未被 Xcode 发现，未实装 |
| Android 手机 / 平板 / BOOX | `app-companion-debug.apk`（debug 签名） | `--platform android` 全 PASS（build/lint/unit、phone+pad UI、Android 12 大字体） | 无 release buildType 与签名 keystore，不能出可分发 APK/AAB；Firebase 四个 Gradle 属性默认空，FCM 未接线 |
| 安卓智慧屏 | `app-display-debug.apk`（`org.octoooo.r6.display`） | 与 companion 同一 Android 软件门禁里组装/lint；身份与 LAN HTTP 有 core 单测 | 真机日用、默认桌面、来源/用量对象授权另记；不宣称 FCM |
| Linux 智慧屏 | `surfaces/linux/display` 核心静态库与 `anyvia-display-tests` | 本机 C++ 单测（身份/地址/恢复/同步 staging/语音轮次） | Qt LinuxFB、触摸、ALSA、开机服务与真机均未验 |
| Wear OS | `wear-debug.apk` | 09-15 早 `--platform watches` PASS | 同上，无 release 签名 |
| HarmonyOS 手机 / 平板 | `entry-default-unsigned.hap` 与 `entry-ohosTest-unsigned.hap` | 主仓内 hvigor 两个模块 assembleHap 成功；`harmony-push-lifecycle-race` PASS | `build-profile.json5` 已剥离本机 DevEco 调试签名，命令行无签名 HAP；AGC 项目、发布证书/profile、Push 权限未配置；r6 专用模拟器实例 `OctooooR6Harmony{Phone,Pad}01a095b3` 被 09-14 磁盘清理删除，CLI 不接受 6.1.1 Beta1 镜像重建，模拟器合同 UI 步骤阻塞，需在 DevEco 设备管理器手动重建或借用现有 Pura 90 / MatePad Pro 13 |
| 华为 GT3 | 无可安装 HAP | 协议 node/unittest 通过 | 官方 Lite SDK、签名与伴机工程未提供，按既定暂缓 |

三个平台的推送均需 Core 侧显式 `OCTO_APNS_* / OCTO_FCM_* / OCTO_HARMONY_PUSH_*` 与各平台控制台配置，当前全部未启用。

## r7 设备矩阵（2026-09-15 实测）

证据级别分开记录：软件门禁、owner 自有模拟器、真机。模拟器与编译成功不代表真机。

| Surface | 软件 / 模拟器 | 真机 | 未完成 |
|---|---|---|---|
| Web | 主仓完整门禁通过 | 新 Web 身份配对（含 `quota:view`）与显式 grant；详情不自动读、显式已读跨端收敛、dnd 主动打开可见、来源任务页“进行中/等待处理/无法确认”、用量页真实账号窗口与历史标记 | — |
| Tab5 | 既有固件构建 | 在线、显式 grant；已读收敛与 dnd 主动打开由 owner 目视确认 | 本轮未刷写 |
| AI Passport | 既有固件构建 | 在线、显式 grant；已读收敛由 owner 目视确认 | 本轮未刷写 |
| iPhone（`surfaces/mobile/apple`） | Apple 模拟器门禁 PASS | 签名 Debug 1.0.3 已安装（iOS 27.0）；经 HTTPS 设备入口中继配对为独立设备（无回发 scope）并显式 grant；事项、来源任务、用量三页由 owner 目视确认正常；现网 HTTP 已能问用量，Siri 短语待 owner 解锁打开 App 后自测 | 撤销后清屏、重新配对已验；APNs 未启用 |
| Apple Watch（Series 10） | watchOS 模拟器 PASS | 未被 Xcode 发现（配对手机为另一台 iPhone，疑本机代理 TUN 影响局域网发现） | 开发者模式、安装、独立受限身份 |
| Android 手机/平板/Android 12 大字体 | 模拟器 PASS | 未做 | — |
| 安卓智慧屏（GM800） | display 制品与身份单测 | 设备已在网；独立身份待装 display APK 后重配 | 默认桌面、对象授权、七天日用 |
| Linux 智慧屏（GM800 Ubuntu） | 核心单测 | 未做 | 能力门、最小闭环、四页、语音、设备化 |
| Wear OS | 模拟器 PASS | 未做 | — |
| HarmonyOS 手机/平板 | owner 自有 DevEco 模拟器实例 PASS（unsigned HAP，合同 5/5） | 未做 | 签名 HAP |
| GT3 | 暂缓 | 暂缓 | 官方 Lite SDK/签名 |
| Aindle Oasis/Scribe | `npm run check` 通过 | 未做 | 真实投影需 HTTPS 设备入口 |
| Q10 | 单测 44/44 | 未做 | — |
| 微雪 1.75C | `mini/gate-full.sh` 通过（排除旧构建缓存的副本） | 未做 | — |

HTTPS 入口：owner 控制的 HTTPS 入口指向本机设备入口中继（`src/device-relay.ts`），只转发与设备 TLS 入口相同的设备 HTTP 白名单（含文本助手 turns/confirmations）、ntfy 签名回调，以及 `pair.request`/`auth`/`activity.read`/`activity.dismiss`/`ping` 这几类 WebSocket 消息（文本帧与二进制帧都解析）；经该入口访问 owner/source/test-inbox/事件写入/配对批准均 404，WS 助手与音频消息仍被拒。网关自带的设备 TLS 入口（`OCTO_DEVICE_TLS_ENABLED`）未启用：它要求 owner 监听只绑 loopback，会切断 Tab5/Passport 现有局域网连接。只需回调时可用 `scripts/callback-proxy.mjs`。

## 实机与七天记录

软件门禁和独立验收通过后才能进入 C2。每设备记录：制品 hash、实际设备/OS、安装与恢复、前后台/进程终止/重启、授权变化、离线过期、三轮内外网切换、通知组 100 事件到达率/P95/重复、拒绝权限/勿扰组结果。手机到腕上的 P95 ≤10 秒及正常组 ≥99% 是目标，不是本次软件测试测得的结果。七天记录须有真实开始/结束时间与逐日故障修复；未开始时明确 pending，不预填通过。
