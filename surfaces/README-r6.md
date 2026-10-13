# Octoooo r6 原生候选

此目录是从原 AI_Monitor 保全后建立的隔离候选，原目录不是 Git 仓库，故用完整源码文件 SHA256 清单固定候选，不伪造 HEAD。旧 HuaWei_GT3 页面保留；新增三原生家族与受限手表协议。

统一软件入口：`bash scripts/verify-surfaces.sh --platform apple|android|harmony|watches --mode mock`（每次选择一个 platform）。这些是实际 Xcode/Gradle/hvigor 编译、单元与本任务模拟器 UI 测试；共用测试端口 19341/19342，因此平台顺序运行。只使用隔离合成 Core，不读取真实来源、安装真机或启用真实通知。每条内部命令及退出码位于 `artifacts/r6/verify-*/results.json`；任何失败都返回非零；当前 watches 组返回 PARTIAL / exit 2，明确缺少 GT3 原生 HAP，不返回全通过。GT3 Lite SDK/签名缺口不会因为桥接协议测试通过而被消除。

Apple 工程为 `mobile/apple/OctooooSurfaces.xcodeproj`，scheme `Octoooo` / `OctooooWatch`，Swift 核心测试用 `swift test`。模拟器签名为临时 ad-hoc；APNs entitlement 默认 development，真实 iPhone/iPad 必须重新核对 Team、bundle、profile 与 Core APNs topic/environment。App 设置中先验证 Core 已配置再请求系统通知权限。当前平台源码包括缓存失效、独立 Keychain 身份、前后台重新授权、显式 read/dismiss。

Android 工程为 `mobile/android`，wrapper 与 `:core`/`:app`/`:wear` 模块锁定；target SDK 与依赖见工程文件，支持 minSdk 26，实际目标 Android12 已在专用模拟器跑大字体场景。FCM 公开 app 配置来自 Gradle 属性 `octoooo.firebaseAppId`、`octoooo.firebaseProjectId`、`octoooo.firebaseApiKey`、`octoooo.firebaseSenderId`；默认均空。服务账号私钥只能放 Core，不能放 APK。FCM 必须有 GMS；BOOX 不能因原生查询通过而宣称收到通知。Keystore 加密凭据不随 APK 导出。

Harmony 工程为 `mobile/harmonyos`，module `entry@default` / `entry@ohosTest`。PushKit 与 NotificationKit 为原生实现；手动启用后登记系统 token，通知不包含事项正文，点击打开后重新验证当前绑定。unsigned HAP 只在本任务模拟器验证；AGC 项目、应用签名、Push category/权限均待 C2。

表端：Watch/Wear 独立 weak 设备凭据只读，不能 read/dismiss/reply；手机通知镜像单独验。GT3 前台 Lite 页面与 `GT3Bridge.ets` 共用受限分页/租约/回执合同，不把 ack 变为已读。`scripts/prepare-gt3-sdk.py` 只在用户提供官方 Lite SDK 和准确伴机签名信息后，向新的 staging 目录准备工程；本次未运行，不包含可安装 GT3 HAP。

安装/恢复的共用矩阵在 Octoooo 候选 `docs/profiles/r6-surfaces.md`。恢复须先保留原版本/签名与对应恢复制品，撤销本次授权/推送登记，再按准确目标卸载/恢复；不得删除系统账号、其他应用或原 Agent 会话。真实远程、后台送达、腕上镜像和七天体验尚未通过。
