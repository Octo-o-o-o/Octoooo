# 原生旅程与精确成果版本读取：软件实施证据

日期：2026-10-11（Asia/Taipei）。本分支软件工作，无真机安装、签名发布、生产 Keychain 读取、真实账户调用或日用切换。

## 已接线的软件行为

- Android 的 Photo Picker 与前台 Camera2 相机进入相同的有界图片准备流程。仅 JPEG/PNG，修正方向、移除 EXIF/位置、加密保存、展示真实转换预览。相机不写公共相册或明文临时文件；后台关闭相机，权限拒绝保留文字稿。
- Android 完整接入图片上传原操作 journal、明确 upload policy、只读恢复/对账、原 media context 查询与图片+文字派发；未知结果不建立新请求身份。原 context 的 permission/draft/revision/recipient/instance/expiry 全部检查。
- iOS 新增明确相机许可与拍摄流程，现有导入图片增加实际预览与恢复。先拍照再补文字或最终语音转写，会明确另存新的图文稿；原稿与未知请求保持不变，新稿重新核对上传、目标和外发授权。
- 新建独立的设备精确成果版本 grant、Owner grant/list/revoke UI、设备 catalog/metadata/受控 bytes stream；共享摘要/配对不等于附件读取。每次 chunk 写出前重新核对 grant、设备绑定、原版本/hash、期限和 vault 边界。恢复 quarantine 拒绝旧授权；成果/事项删除同时擦除授权密文，包括丢失投影的残留。
- iPhone/iPad 和 Android 查看精确 hash 验证的图片、分页静态 PDF、文本；Office 等文档允许用户明确交给系统查看应用。Android 使用不落地的只读 ProxyFileDescriptor，精确 URI 临时 grant，最多4个描述符、2个文件、5分钟到期；未知可执行格式不自动打开。
- 成果反馈另存带 artifact/version/SHA256/case 标识的本机草稿。用户仍须选择原事项/工作方的独立输入许可，成果读取不授予修改、验收或外发权限。
- Apple App Intents：本机、语音、相机、待回应入口均解锁后打开 UI，不从系统入口直接录音、上传或批准。Android 增加语音/相机/待回应静态快捷入口和用户自行添加的 Quick Settings 语音草稿 Tile。
- 通知点击导航到共享摘要并重读当前目录/授权，不展开草稿、不执行业务动作；iPad 允许分屏，紧凑宽度使用手机布局。
- 保留现有独立 `OctooooWatch` target 和 bundle ID；新增嵌入 iOS 的 `OctooooWatchCompanion`。Watch 系统键盘听写文字先核对、加密保存，再明确向 OS 配对手机接续；没有 Owner token、账号、endpoint、事项权限或批准能力。新草稿为未绑定空间，不能静默混入另一事项。
- Watch→phone 接续持久化原 UUID、原话与24小时期限；同ID重复收件不重复建草稿。系统排队、手机加密收到、用户另存手机草稿分开。离线不宣称到达；失败保留原稿。手机明确接收创建新草稿，不覆盖现有草稿，不自动派发。

## 已完成验证

- iOS Simulator 构建：PASS；构建包含新的配对 Watch companion。`anyvia-native-ios-final2.json`。
- 原独立 watchOS Simulator 构建：PASS。`anyvia-native-watch-standalone.json`。
- Android companion 与 display Kotlin 构建：PASS；core 52项测试 PASS，0 skipped。`anyvia-native-android-final2.json`、`android-test-counts.json`。
- Swift 仅运行 `PersonalArtifactAndWatchTests` 4项纯值测试：PASS。没有运行整个 Swift suite，不读取生产 preferences/Keychain。`anyvia-native-swift-pure.json`。
- `tests/personal-device-artifacts.test.ts`：6/6 PASS，覆盖真实加密文件/哈希、未授权及手表拒绝、设备换绑、撤销、锁定、chunk之间撤销、孤儿密文擦除、恢复隔离、撤销审计失败回滚。
- 新 gateway/Owner组件及测试文件独立 ESLint：PASS。

## 真实运行边界

这里的 PASS 是编译、纯值/存储合同和真实本地网关单元证据。相机/麦克风权限与真实传感器、系统听写语言、锁屏、后台/重启、Watch实际配对传输、真推送、Office系统查看器、VoiceOver/TalkBack和设备视觉验收未在此 lane 执行。不能将 simulator 编译当成这些旅程已经在真机通过；主会话统一协调设备验证和独立审查。
