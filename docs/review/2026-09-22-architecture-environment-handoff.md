# Anyvia 下一步环境如何提供

2026-09-22，本机/仓库证据核对后的准备清单。目的在于关闭明确缺口；不需要一次购齐所有设备，也不需要把账号密码或签名材料粘进对话。

## 当前执行顺序：先模拟器，发布前再真机

按用户最新决定，开发、调试和架构整合阶段优先使用模拟器、合成 Gateway/Agent、合同消费者、host 测试及目标编译。**所有物理设备测试集中到对应平台正式发布前**；现在不要求提供/连接真机，不安装真机 App、不刷写、不操作目标板服务，也不采集真实麦克风。

缺少可用模拟器的平台，先完成 SDK/目标编译、协议/状态机与 host 测试；模拟器运行项如实标为未验，不能拿其他平台模拟器代替。ESP32、GT3 Lite、LinuxFB/ALSA 等没有等价完整模拟环境时，不为了补矩阵新造模拟器，也不虚报硬件通过。

真机延期不阻塞开发、模拟器调试、本地候选验收或架构整合；这些阶段仍执行其余适用门禁。正式发布前，对拟支持的设备型号/平台完成真实安装与升级/恢复、配对/撤权/重连、适用的音频/触摸/按键/推送/后台/资源与长驻验收。发现问题要修复并重验受影响项；未通过的平台不得标为已支持的正式产品，可从本次发行范围排除，不拖住无关平台。

模拟器通过、目标编译通过、真机待发布前验收分别记录。第二真实 Agent 的接口/账号验证与物理设备测试是不同事项：合成来源可先调试；真实来源的支持声明仍需对应接口验证和既有调用授权。许可证、远端 required CI、冻结整合与 commit/push/发布授权边界不因真机延期而取消。

## 优先顺序

1. **先提供主仓整合窗口**：这是架构候选回到主线最直接的条件，不依赖买设备。
2. 若优先多 Agent 产品闭环，提供 **Claude 专属合成项目、允许调用范围和预算**。
3. 若优先多端验证，先提供 **Wear 可启动模拟器、Harmony 可启动且被 hdc 识别的模拟器**。
4. 先完成 Linux 开发环境/虚拟机中的编译和可运行 UI、ESP32 目标编译与 host 测试；全部物理设备、真实音频/推送/后台与长驻集中到对应平台正式发布前。现在无需准备真机。

## 你需要提供什么

| 项目 | 当前情况 | 具体准备/提供方式 | 验收入口与边界 |
|---|---|---|---|
| 冻结整合 | 主仓正在并行修改飞书、AgentInput/Gateway、Web、Linux 等；旧 1356/47 快照已落后 | 告诉相关任务在保存点暂时停写，回复“主仓和架构候选可冻结”，并说明主线目标分支/哪些任务仍在写。无需你手动复制或 commit | 代理保存双边完整快照和哈希，在新临时副本整合/测试；默认不写主仓、不 commit/merge。需要落回主仓时另明确该动作 |
| Wear OS | 当前 SDK `/Users/wangyixiao/Library/Android/sdk` 只有普通 Android 36 ARM64 image；wear minSdk=30 | 在 Android Studio 的 Device Manager 新建 **Wear OS** AVD，选择与 Apple Silicon 主机兼容的官方 ARM64 镜像（API≥30且支持目标应用）。启动到手表桌面。回复 AVD 名称、OS/API、SDK 根目录；或明确允许代理在任务范围下载哪一个已确认存在的镜像及占用上限 | 可先在任务专属实例安装 debug APK 跑只读用量/分页/撤权。普通手机 image 不能冒充 Wear。镜像不存在/主机不支持时，保留模拟器运行未验，继续编译/core 检查；实体手表延期到发布前，不猜包名循环下载 |
| Harmony 手机/平板 | `/Applications/DevEco-Studio.app` 已安装；工程 compatible/target 为 6.1.1(API24)，deviceTypes 仅 phone/tablet；本地镜像文件存在但 CLI 找不到 | 在 DevEco Studio 的设备管理界面确认 SDK/镜像路径，创建一个与工程匹配的独立模拟器并启动到桌面。回复 IDE 版本、镜像/API、实例名、SDK 根目录与本机 hdc 路径。无需复制整个 SDK | 先执行该 SDK 自带 `hdc list targets` 核验目标可见，再做安装能力核验。文件在磁盘或 CLI exit 0 不等于可用。若 unsigned HAP 被拒绝，记录签名要求；未授权前不使用个人签名/自动签名 |
| Harmony 手表 / GT3 Lite | 当前 phone/tablet HAP 不是完整 Harmony watch；GT3 又是独立 Lite 产品 | 提供准确商用型号、系统版本、应用类型（完整 Harmony 应用还是 Lite）、官方可用 SDK/工程模板路径及可用模拟器；当前无需提供物理设备 | 先确认可构建目标再实施；不能用手机 HAP、Wear APK 或 GT3 互相替代 |
| Linux 智慧屏 | 本机没有 qmake；项目 `.pro` 要求 Qt GUI/Network/WebSockets/SVG + ALSA，现有产品方向是 Qt5/LinuxFB | 提供可访问的 **Linux 开发环境/虚拟机**：CPU/系统/Qt 版本、现有 SSH alias、独立工作目录、可用 toolchain/sysroot 路径；可只给离线 toolchain/sysroot 包。凭据留本机 SSH/密钥链，不贴密码。当前仅用于编译和隔离软件运行，不连接目标板或切换其服务 | 先核对 `qmake -v`、平台插件、依赖库、交叉编译目标；本地 GUI 编译和目标 LinuxFB/ALSA/触摸是两层。仅装 macOS Qt 不能关闭板端运行；禁止为测试自动停已有显示服务 |
| Claude 第二真实 Agent | 前序只读记录显示 CLI 2.1.259 已登录，但本轮未调用/确认额度；Agent SDK 未安装 | 自己在本机完成登录；给出 **专属空项目绝对路径**、可用合成会话 ID 或允许创建新测试会话、使用的模型/预算上限（金额或次数）、允许安装的 SDK 版本/是否允许局部依赖安装。明确只读文件还是允许在该目录改文件、允不允许 tools/MCP、禁止哪些动作 | 代理先核实版本和官方 resume 接口，再固定依赖；仅操作该合成会话，核对原生回执和断线不重发。默认不读取私人历史、不发真实推理；登录状态不算调用授权。预算是停止上限，不能保证 provider 精确在阈值截断 |
| ESP32 C3/P4/圆屏（真机发布前） | 已有 IDF 5.5.5 与编译成功；缺物理运行证据；圆屏外仓 dirty | 当前只提供源码/外仓路径、板卡目标及编译配置；不需要 USB 连接。发布前再提供串口、板卡版本、当前固件与备份，并明确指定镜像的刷写范围 | 先核板号、分区和恢复方案，再执行被批准的操作。Tab5 P4/C6 分开授权；不全片擦除，不拿 Passport/Tab5 构建替代圆屏。Wi-Fi 凭据用本机私有配置 |
| 手机/手表真机、推送、音频（发布前） | 模拟器不证明 APNs/FCM/真实麦克风、锁屏后台或长驻 | 现在不需要提供。发布前再提供型号/OS/连接方式；本人开启开发者模式、信任/配对。说明允许安装的 bundle/application ID、debug 签名范围、是否允许麦克风/通知、允许测试时段与持续时长。APNs/FCM 给本机受限配置路径或账号能力，不发密钥正文 | 先列将安装/改动的对象；不改变现有权限默认值。真机实时操作、推送账号、后台驻留分别留证据；未经批准不安装/录音 |
| Windows/macOS 独立客户端 | 已定位 Web/PWA；通用独立桌面产品工程未定位 | 若已有工程，给绝对路径/仓库与现有构建入口、目标 OS/CPU 和可用本地或虚拟机测试环境；如果只有 PWA，明确本阶段以 PWA 为桌面交付 | 不为凑平台数新造壳；darwin/arm64 的 SQLite 发行包不能宣称 Linux/Windows 通用 |
| 公开与远端 CI | 未选择许可证/公开素材范围；未 push，所以 remote required CI 未运行 | 明确公开仓库/维护者、选择的许可证和公开范围；标出私有适配器、字体/图片/第三方素材是否保留。若要执行远端 CI，明确目标分支和 commit/push 授权 | 仓库本地准备可先做；正式发布、签名、部署是后续动作。不要上传 `.env`、设备配置、ignored artifacts 或个人签名材料 |

可以选择“授权代理准备某项环境”，不必自己安装。请给出具体项目、允许下载/安装到的位置、网络/磁盘上限；涉及开发者许可、账号登录和系统确认时由本人完成。不要给一个含混的“所有权限”来代替目标范围。

## 一次回复模板

只填准备推进的项，其余写“延期”，不是全选表单。

```text
优先目标：整合 / 第二 Agent 合成调试 / 指定平台模拟器验收
真机：统一延期到对应平台正式发布前，本阶段不操作物理设备
冻结：主仓可停写的时间或“已停写”；目标分支；仍在写的任务/路径
允许操作：仅临时整合验证 / 允许写回主仓（是否 commit/push 请单列）
Wear：AVD 名、OS/API、SDK 路径；或允许下载的镜像与目录
Harmony：IDE/SDK/镜像版本、实例名、hdc 路径；允许模拟器安装=是/否；签名=不允许/明确范围
Linux：开发环境/虚拟机的 CPU/系统、toolchain/sysroot 路径、独立目录；允许编译/隔离软件运行范围
Claude：合成项目路径、会话 ID 或允许新建、模型、预算、SDK 安装范围、工具/文件操作范围
ESP32：本阶段仅源码/板卡目标/构建配置；串口、刷写、音频和备份信息发布前再提供
外仓/桌面工程：路径、冻结状态、构建入口、修改范围
公开：许可证决定、代码/素材范围、远端仓库与允许动作（未决定可延期）
```

## 依据与不确定性

本机路径和缺口来自本次目录/源码及前序可核验日志；未安装缺失工具或更改环境。Android 的设备/镜像选择、下载及 AVD 启动流程以 [官方 Device Manager 文档](https://developer.android.com/studio/run/managing-avds) 为准；Wear 可使用模拟器或实体手表，硬件体验仍需真机，见 [官方 Wear 调试文档](https://developer.android.com/training/wearables/get-started/debugging)。上述 API≥30 来自本项目 wear minSdk，不要求把 compileSdk37 降级。

Harmony 官方入口：[DevEco Studio](https://developer.huawei.com/consumer/cn/deveco-studio/) 与 [模拟器创建文档](https://developer.huawei.com/consumer/cn/doc/doccenter-deveco-studio/ide-emulator-create)。该动态文档本次无法提取正文，因此不宣称已核实每个版本的菜单名称或 unsigned 安装能力；以 IDE 实际可启动实例和 hdc 发现为验收条件。

Claude 精确原会话接入核对 [官方 Sessions 文档](https://code.claude.com/docs/en/agent-sdk/sessions)，不把“目录最近会话”当指定 session ID。Linux 依赖要求直接来自 `surfaces/linux/display/anyvia-display.pro`，不会因为发现 Qt6 文档就建议升级现有 Qt5 产品。


## 本次 Prompt 末尾可复用的已准备项（2026-09-22 续作）

- 已授权：当前宿主原 worktree 的本地候选与合成/unsigned 验证；全部真机验收延期到对应平台正式发布前。未授予主仓写回、commit/push、真实 Agent、远端 CI、发布或安装权限。
- 已准备并有原日志：iPhone 17 Pro / iOS 26.5 合成环境；Android 36 ARM64 平板/companion/display；IDF 5.5.5 的 C3/P4 编译。当前源码一致，本轮复用，不新建模拟器、不重复构建。
- 本轮新增可复用证据：DevEco Hvigor 6.24.1 的独立 unsigned API24 phone/tablet 副本；已先写入并回读 inspection hook，得到 30 节点精确闭包并在任务执行前停止，再完成 PackageHap。新副本和产物在 `artifacts/architecture-simulator-continuation/harmony-unsigned/`；这不是可运行 Harmony emulator，也不授权签名安装。
- 仍未提供：双方冻结窗口/目标分支、Wear image、能被工具识别的 Harmony emulator、Linux Qt 开发环境、GT3 官方目标、真实 Claude 专属项目/会话/预算。没有环境变化，不重复查询已知失败项。Windows/macOS 的 PWA 产品边界仍待选择。
- 当前主线整合只需要先给冻结保存点；物理设备不在本阶段环境输入字段中。许可证/素材公开范围、真实 Agent、远端 CI、发布签名单列决定。
