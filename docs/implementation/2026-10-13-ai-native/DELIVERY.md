# AI Native 全量实施记录

2026-10-13；用户已授权完整实施、验收、推送、合并。基线 origin/main fca2ac36；分支 codex/ai-native-delivery。本记录不是完整交付声明。

## 已实施

- Device Web `?experience=focus`：明确选择、独立草稿、固定请求核对、取消录音、新首页不自动播放；旧页面可达。
- Owner 当前个人事项入口与固定双版本文字比较；版本刷新、分页、隐藏和资料库生命周期隔离。入口当前仍为真实事项读取，不宣称已实现通用 LLM 派发。
- Apple/Android 可选当前意图首页，保留原 UI，沿用既有加密草稿和精确输入授权；Android 主要语音按钮更明显。
- Windows/macOS 可选热键与当前意图小窗。窗口互斥、Windows 身份保存串行化、关闭等待保存、失败后重读恢复。独立源码复评确认两条旧保存问题已修；实际原生窗口故障注入仍未验。
- Linux 可选公共匿名待机 `ANYVIA_FOCUS_EXPERIENCE=1`，明确进入已授权内容、失效/超时退回公共页、清理个人投影及迟到响应。公共页静音，包括 BGM；新体验暂不开放无授权播放入口。
- 修复 Tab5 真机抓屏工具对混入串口日志的帧头识别和重试预算分配。

## 已运行的验证

| 范围 | 结果与边界 |
|---|---|
| Web | 24 组 Chromium 155 真实 React 页面/组件夹具通过；Device/Owner 生产构建、lint、类型检查及仓库静态边界检查通过。夹具不证明真实 Agent/ASR。 |
| Windows | de163c5 原生桌面构建通过；原生文件权限模块从当前源码构建通过。专项在普通权限下遇到符号链接权限错误；经用户已配置的管理员桥接重跑，161 passed / 1 skipped。没有修改系统安全设置。 |
| macOS | 46e67e6 桌面编译通过；后续修改仅 Windows/Linux/脚本。 |
| Apple | iOS/Watch 构建通过；d270470 iOS 新首页入口/语音按钮/旧页可达 UI 测试通过。Swift 单测旧一项 Keychain 相关失败仍保留，未证实根因；误用应用工程 scheme 的复跑未执行测试，不计通过。 |
| Android | 6945956 Core 单测、Companion/Display/Wear 构建和 lint 通过。 |
| Linux | 23e370e 源码在独立 Linux 工作区完成 Qt 构建及完整 display 隔离回归，包含公共静音、授权失效、迟到事件和 BGM。 |
| GM800 真机 | 23e370e 在目标 arm64/Qt 5.15 原生构建；短时运行实际公共页并抓到 framebuffer，采样未打开录音设备。结束后恢复原服务，原二进制 hash 不变。触摸、实体键、录音和长期待机仍未完整验收。 |
| Tab5 真机 | COM5 诊断及当前帧抓屏通过；目前板上仍为原时钟/用量 UI，新 AI Native 固件未部署。 |
| AI Passport | COM8 序列号匹配；被动读取到 passport_ui 心跳，free=47536 / largest=28672。仅证明当前固件运行，不证明新 UI。 |
| 圆屏 | 用户确认 COM7 为微雪 1.75C。已从 MacBook Pro 归档恢复 A/B 两份源码，各 147/146 文件 SHA-256 校验通过；当前设备 USB 标识 Remote USB S3，未取得旧 round-ui-1 协议握手，不计设备协议通过。 |

## 本地总检查失败保留

GitHub Actions 无额度，用户授权采用本地验证。该豁免不等于测试通过。

首次 `pnpm gate` 失败于新增验收脚本的 ESLint 浏览器全局声明；已修。随后构建、lint、类型及静态检查通过，测试因独立工作区缺 Windows 原生模块失败。补齐本地模块后普通权限回归为 **324 文件通过、13 失败、14 跳过；2376 测试通过、106 失败、27 跳过**。失败包含符号链接权限、缺少 OpenSSL/连接器开发制品及待定位项，不能把全部失败都视为环境误报。文件权限专项已另行通过，其他失败尚未收口。

完整日志留本地 `test-results/ai-native-delivery` 和 WSL `/tmp/anyvia-*.log`；公开回执只保存脱敏统计、hash 与边界。旧 RED 报告和修复复评一并保留于 reviews。

## 尚未完成

P2 浏览器 v3 精确派发、加密 outbox 迁移及统一上下文；P3 授权成果音频/字幕段位/真实 Agent 链路；P4 原生完整交互；P5 Watch/Tab5/Passport 新 UI 与圆屏适配；P6 真机完整交互。手机、平板、手表的实体测试按用户要求稍后进行。

Passport 4,048 bytes 余量是 9 月 14 日旧版证据；9 月 24 日文档记录 WARN 构建余量约 4%。下一候选仍需实际镜像容量检查，不能沿用任一历史值。刷写前必须备份当前设备，保持 app-only 和 cardid 边界。

当前不满足完整方案的合并验收。旧 A/B/C 和 D/E/F 原型保留；原 Windows 工作区及 MacBook 未提交改动未纳入本分支。
