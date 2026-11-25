# 2026-11-17 移动端装机接续与真机修复

状态：**四台移动设备的新包安装、启动及 Windows 网关连接完成；GT3 真机仍未验。**

接续 Antigravity 会话 `25361046-9eb8-4698-b32a-5312d1492160` 最后的移动端部署要求。源会话在 vivo USB 安装被系统取消后因额度耗尽停止。该会话先前的 GM800、Tab5、圆屏等结果属于原轮次，本记录不将它们升级为本轮重新验收。

## 候选与范围

- 基线 HEAD：`f8fe9159d7ed800322aab6191f7aa99cfbf32093`；工作区已有多设备设计和配色的未提交修改，HEAD 不代表本轮候选。
- 接续前 121 个非私有候选文件的 SHA256 见本机证据目录 `artifacts/2026-11-17-antigravity-continuation/candidate-start.json`；结束候选见同目录 `candidate-final.json`。
- 对照源会话的三个移动端归档：Android 194 个文件与接续前工作区相同；Apple 149 个文件相同；HarmonyOS 非私有源文件相同。Mac 构建目录与归档的差异为 Apple 签名工程配置和 HarmonyOS 签名配置，业务源文件一致。
- 本轮新增产品修复在 Android 的 `MainActivity.kt`、companion `PushPlatform.kt`、`DirectPushService.kt`，以及 Apple 的 `App/SurfaceTheme.swift`；另加 companion 专用的 `DirectPushServiceLifecycleTest.kt`。原有设计、配色和其他平台修改保留，未提交或推送。

## 实际发现与修复

vivo 已有“开启后台提醒”的设置。安装原候选后，冷启动先在 `onCreate` 恢复推送，当时前台标记还未更新，因此排队启动 `DirectPushService`；随后 `onStart` 立即停止服务。服务本身也可能在调用 `startForeground` 前因前台状态直接退出。真机日志反复出现 `ForegroundServiceDidNotStartInTimeException`，应用进程终止。

修复内容：

1. Activity 创建时先标记前台，再恢复推送设置。
2. 服务在 `onCreate` 先完成前台通知注册，再初始化传输和网络监听。
3. 前台切回和关闭提醒只停止已经进入前台的服务实例；仍在队列中的启动由服务读取最新状态后自行退出，避免提前取消触发系统计时异常。
4. 前台注册失败时记录错误类型并停止服务，不继续建立传输。

源码修复没有改变配对协议、通知授权、设备 scope、网关认证或弱 Surface 回发边界。Android 对该异常的要求见[官方前台服务排错文档](https://developer.android.com/develop/background-work/services/fgs/troubleshooting)。

iPhone Air 真机另发现页头品牌被系统工具栏压进圆形背景，文字裁切。Apple 修复让品牌内容按固有宽度排布，并在 iOS 26 及以上通过 [`sharedBackgroundVisibility`](https://developer.apple.com/documentation/swiftui/toolbarcontent/sharedbackgroundvisibility(_:)) 隐藏该非交互标题的共享背景；保留旧系统分支。重建、签名和覆盖安装后，真机截图确认完整显示品牌，iPad 侧栏保持正常。

## 软件验证

构建与测试在 MacBook Pro 的既有独立临时 Android 构建目录执行。回归模拟器使用已有 Phone AVD 的 `-read-only -no-snapshot -no-window` 实例，运行完毕仅关闭本轮实例，未写回日常 AVD 数据。

| 检查 | 本轮结果 | 边界 |
| --- | --- | --- |
| `:core:testDebugUnitTest` | PASS；13 份 XML、57 测试、0 失败/错误/跳过 | Gradle 使用有效的既有测试缓存；core 源码本轮未改 |
| `:app:assembleCompanionDebug` | PASS | 修复版 APK 可生成 |
| `:app:assembleCompanionDebugAndroidTest` | PASS | 新回归用例已编入测试 APK |
| `:app:lintCompanionDebug` | PASS | 保留既有警告，未加 suppression 或改门禁 |
| `:app:assembleDisplayDebug` | PASS | 覆盖公共 `MainActivity` 的 display 构建分支 |
| 旧 APK + 新竞态回归用例 | **FAIL，复现原问题** | `Process crashed`，同一前台服务超时异常；原始失败保留 |
| 修复 APK + 同一回归用例 | **PASS，1/1** | 等待 12 秒后进程存活，服务退出且前台通知已移除 |
| vivo 修复版冷启动与快速前后台切换 | **PASS** | 冷启动超过 12 秒；随后 5 次 Home/恢复加 12 秒观察，同一应用进程存活，无新增崩溃或前台服务超时 |
| Apple 真机 Debug 构建 | PASS | 在 Mac 已登录桌面会话中完成签名；SSH 会话的失败日志保留 |
| Apple `codesign --verify --deep --strict` | PASS | 签名包及持久保存副本均通过 |
| Apple 页头修复版构建、签名与真机截图 | PASS | 两台设备覆盖安装、启动成功；iPhone 裁切消失 |
| 两台 Apple 的 Windows 配对恢复 | PASS | 各自核对真机六位码后批准；不带端点参数正常重启，特定 Windows 绑定的最近验证时间更新，页面显示实际用量 |

竞态回归用例不清除或改写 `CredentialVault`，不发送事项、调用模型或改写已读状态。真机切换脚本第一次包名写错，未有效执行，保留为 `INVALID` 驱动记录；纠正为实际 companion 包名后的有效结果单独保存。未重跑全仓 Node gate、全部原生 UI 用例、旧 iOS 外观、真实 FCM、推送送达或长稳测试；Apple 待机、所有字体/深色组合和 vivo 内外屏物理切换也不在本轮已验范围。

## 安装和真机状态

以下状态在 2026-11-17 18:55（Asia/Shanghai）核对，原始设备信息和截图只放在 gitignored 本机证据目录，不将地址、凭据或真实事项内容写入本记录。18:24 的待解锁快照与失败安装记录保留，后续成功不覆盖原始失败证据。

| 设备 | 本轮安装 | 启动 / 页面验证 | 剩余事项 |
| --- | --- | --- | --- |
| MatePad Mini | **PASS**，原签名 HAP 覆盖安装成功 | **PASS**，原绑定恢复、实时用量与画廊待机画面已截图核对；设置页端点与既有 Windows 中继一致 | 深色模式、完整交互与长稳未重测 |
| iPhone Air | **PASS**，最终页头修复签名包已安装 | **PASS**，Windows 配对、正常重启恢复、实时用量与品牌页头已验 | 使用现有 Tailscale HTTPS 入口；网络和 Tailscale 须保持可达 |
| iPad Pro | **PASS**，解锁后完成开发镜像挂载及安装；最终页头修复包覆盖成功 | **PASS**，Windows 配对、正常重启恢复、实时用量与平板布局已验 | 使用现有 Tailscale HTTPS 入口；网络和 Tailscale 须保持可达 |
| vivo X Fold 6 | **PASS**，修复包覆盖成功且已装 APK 哈希一致 | **PASS**，冷启动、快速前后台切换、原绑定恢复及 Windows 实时用量已验 | 沿用源会话的 USB 转发；拔线/ADB 会话重建后可能需恢复转发，未作为无线独立运行验收 |
| HUAWEI WATCH GT 3 | **NOT_RUN** | 现有源码/预览不构成真机安装证据 | 仍需 Lite Wearable 签名工程与实际手机/手表通道；Wear OS APK 不能代替 GT3 包 |

保留现有应用数据、草稿和系统权限设置，没有卸载重装或清除真机数据。Android/HarmonyOS 保留原绑定；Apple 根据源会话“连接当前 Windows 网关”的要求完成新配对，成功保存后再正常重启核对，未撤销旧 Mac 网关上的设备记录。没有通过更改系统安全设置绕过安装确认、锁屏或钥匙串。

连接核对与恢复：

- vivo 重插后丢失原 `adb reverse` 映射。先核对源会话的映射和当前中继，再恢复设备端 `18788` 到 Mac 端 `18790`，既有 SSH 通道与设备中继指向 Windows 桌面网关；不新增认证绕过或开放管理路由。
- MatePad 继续通过既有 Mac 局域网中继连接同一 Windows 桌面网关，设置页显示已连接。
- Apple 原绑定指向 Mac 网关，不能拿旧 Mac 数据冒充 Windows 验收。复用 Windows 已存在的 Tailscale HTTPS 入口；用户连接 Tailscale 后，通过现有 owner API 核对每台真机的配对码，仅授予标准 Surface 范围 `activity:view,activity:read,reply:create,quota:view`。本轮没有改动 Tailscale Serve/Funnel、DNS、代理、防火墙或网关认证配置。
- Windows 同时有另一个开发网关进程；通过桌面宿主的身份挑战验证，确认本轮批准和设备入口落在源会话使用的桌面网关，未混用实例。

## 制品与接续入口

| 制品 | SHA256 |
| --- | --- |
| 原 Android APK（用于失败复现，已由修复包替换） | `1f69184e1d505fb398f6b5bc8dd576ec230282e563ef258db094599cdecf5ee8` |
| 修复 Android APK | `a94ec7162131afb23f3bc1ee92bbe40be3888990450337cb8622e3330e5c77c6` |
| MatePad 签名 HAP | `1ba50b8844c198d4f56e175c7b0ddda4f8516fe52970aa9f3cbf096c805fd39a` |
| Apple 首次签名包可执行文件（保留） | `4b54e6490b4bc43e954ae249c24cf7aef4c45d09b41fb6551eda6d78a3e318bc` |
| Apple 最终页头修复包 `Octoooo.app/Octoooo` 可执行文件 | `95ed0e5eac35c5225c49f9a97a05d0aa2719b22ed889f440c3fdc36451efbe2b` |

修复 APK 的 Windows 本机副本为 `artifacts/2026-11-17-antigravity-continuation/Anyvia-companion-debug-push-fix.apk`。Mac Downloads 已保存 `Anyvia-companion-debug-20261117-push-fix.apk`，并将 `Anyvia-companion-debug-latest.apk` 更新为同一修复包；旧包保留在本轮远端证据目录。Apple 最终签名包持久保存在 Mac Downloads 的 `Anyvia-iOS-Signed-20261117-ui-fix/Octoooo.app`，首次签名副本仍在 `Anyvia-iOS-Signed-20261117/Octoooo.app`。

本轮四台设备无需再重复安装或配对。后续如验证无线独立运行、推送送达、完整交互或长稳，应另记录相应证据；GT3 保持独立未验状态。

本机证据目录还包含：来源比较 `provenance.json`、18:24 快照 `device-state.json`、最终状态 `device-state-final.json`、原真机崩溃 `vivo-app-crash.log`、新旧 APK 回归日志、`vivo-lifecycle-regression.json`、构建/签名/安装记录、Apple 配对与恢复记录 `apple-windows-verification.json`，以及各设备实际页面截图。完整源码候选仍未提交，本文不构成合并或发布通过。
