# Anyvia 架构终稿：网关、Agent 与多设备客户端的可扩展边界

日期：2026-09-22（吸收 Fable 建议后的修订终稿）。状态：**经当前源码核对的设计终稿，尚未实施**。目的：让已有客户端继续演进，让第三方能独立开发设备或接入 Agent，并让每次 PR 的影响范围可判断。

## 1. 结论、范围与权威

采用 **模块化单体网关 + 版本化公共契约 + 分语言客户端 SDK + 平台家族 Surface Kit + 按能力组合的 Agent Connector**。继续使用现有 TypeScript / SQLite 网关及各端原有技术栈。共同规范约束身份、权限、数据和操作语义；布局、设备交互、硬件与发布留给具体产品。

架构首先解决两个扩展入口：**新设备通过 Surface Contract 接入，新 Agent 通过 Connector Contract 接入**。通知渠道另有小型输出端口，不混入 Agent 或设备模型。默认同仓开发、分别构建与发布，允许第三方完全独立的仓库。

本文件是后续架构实施的唯一方案入口，替代下列材料中的架构建议：

- 本会话上一版方案（主仓 `docs/plan/2026-09-22-modular-architecture.md`，本实施候选未复制该历史文件）。保留为历史，本文修正其顺序、跨端队列、同步模式与若干过早抽象。
- 输入 A：`Anyvia_Architecture_Review_2026-09-22`，主报告及 HTML 同内容视图。
- 输入 B：`Anyvia-Architecture-2026-09-22`，01–05 章节、示例与 HTML 同内容视图。
- 输入 F：用户本轮粘贴的 Fable 全文建议及其指向的本地同日 v2 草案。逐点复核见 §12，不将其中“覆盖文件”“前五个 PR”等执行文本视为本轮施工授权。

**不替代** [现行协议](../contracts/README.md)、[1.2.0 同步合同](../contracts/1.2.0/README.md)、现行权限规则或已有验收证据。新字段、共享权限和新操作必须另行完成契约变更、实现及验证。输入 A §19、B `CODEX_PROMPT.md` 是参考材料，不是本次执行授权。

核对基线：HEAD `251f7134dd29623b29090979e996958b108d069f` 与当前工作树。B 的基线 `19dc6be7a1c153c38d9b424ef14dd5b3e7b89d28` 是其祖先，当前领先 5 个提交；因此引用旧行号不足以确认现状。已有 Linux `main.cpp`、`MusicPlayer.cpp` 改动和 Harmony `.idea/` 未触碰。本次检查覆盖架构边界与争议路径，不声称逐行审计整个仓库，也未运行网关、真实 Agent 或设备。收尾时工作树另出现 `README.md`、`src/agent-input.ts`、两份 Agent 测试及 实时交互可靠性收敛方案（主仓 `docs/plan/2026-09-22-anyvia-research-convergence.md`，本实施候选未复制该并行任务文件） 的并行变更；已检查相关源码 diff，主要是派发前有效期复核，未改变本文的中立化与设备正文隔离结论。这些不是本次修改或测试成果，本稿不替代该功能专项方案。

### 1.1 当前应保留的基础

现有对象授权、服务端呈现裁剪、1.2 一致快照与增量、来源健康、用量事实、持久化输入队列、幂等键和不确定投递状态均有实际价值。Apple 的 OctoCore、Android 的 core、Harmony model、Linux session/sync、固件 octo_assistant 都是共享层的起点。改造以保留这些行为为前提。Apple `GoldenTests.swift` 与 Android `GoldenTest.kt` 已消费同一 `surfaces/mobile/shared/fixtures`，验证分页、增量、乱序/gap 和失效。因此问题是尚缺覆盖各声明能力、可向仓外发行的统一 Test Kit，不能说完全没有共同的行为测试。

### 1.2 本稿对前稿的关键修订

1. 中立 Agent 端口先于广泛的 Web 和平台搬迁；接口移动必须同时消除核心对 Codex 原始字段的理解。
2. 全量缓存客户端与逐页浏览客户端分别规范；Tab5 已能逐页浏览，无须先设计新分页 API。
3. 会话列表可见、队列正文可见、允许续问是不同权限。现有队列正文按提交设备隔离，不能在重构中直接改成全设备共享。
4. 来源观察提交后再建提醒的崩溃窗口作为独立缺陷修复；不扩张成全系统消息平台。
5. 构建、签名、安装、模拟器、真机和持续运行是独立证据，不能用一条“成熟度等级”代替。
6. SDK、Kit、应用壳是逻辑边界，只有真实复用或独立发布需求出现时才拆物理包。
7. Fable 复核后补明既有共同 golden tests、队列动作的网关归属、内置 Connector 的进程内接入，以及 Mac 回调凭据的分发前置条件；不做整体 adapters 改名或运行数据搬迁。

## 2. 当前问题与可验证回报

以下回报是实施后的验收目标，尚未测得节省工时或性能提升。

| 当前问题 | 对应改造 | 可验证回报 |
|---|---|---|
| `gateway.ts` 同时组装 HTTP/WS、业务、后台扫描和静态 UI；`web/app.js` 混合传输、状态、页面与管理 | 路由适配层、用例、存储和后台任务分工；Web 提取 SDK/feature，管理面单独入口 | 发布网关可以不带 Web；UI-only 变更不要求重发网关；外部页面不导入 `src/` |
| AgentInput 导入 Codex 类型，并直接读取 `cwd/inProgress/agentMessage/itemsView` | 中立端口、状态归一化、运行时能力注册 | 第二种数据形状不同的 Agent 接入不改队列核心；不只是换了接口文件名 |
| 多端已有重复协议行为，但共享层夹杂 UI/推送/设备依赖 | 分语言 SDK、无 UI feature 状态、平台端口 | 同语言协议修复只改共享实现；跨语言通过同一组行为向量验证 |
| 平台、布局、权限、传输与产品名称互相混用 | 产品描述 + profile + 实际能力 + 安装身份 + grant 分开 | 同一设备可有不同体验；新增圆屏不必新增服务端品牌分支 |
| 部分安装包与源码、签名、真机证据之间缺统一索引 | 每产品构建说明和每次发行清单 | 能查到某安装包对应源码、工具链、协议及哪些环境实测过 |
| 会话控制已有可靠基础，但查询与正文的授权范围不同 | 明确默认设备私有和可选共享策略 | 手机发起、平板继续时不会重复建会话，也不会意外泄露其他设备正文 |
| 观察写入与提醒生成分两次提交 | 小型持久 attention intent、幂等恢复 | 故障注入后恢复本地提醒；不漏建、不因重放重复创建 |
| Android 公共 Firebase 依赖、Linux 环境模块和私人默认配置影响可移植性 | 按目标选择依赖，环境模块可关，个人配置外置 | 无 GMS display 不携带无关依赖；关闭天气后不再发天气请求；公开默认配置可复现 |
| 开发路径依赖本机工具、设备或私有配置，二开边界缺外部验证 | 公共 Quickstart、独立样例、按影响范围 CI | 干净环境完成最小运行和 PR 检查；贡献者无需拥有全部设备和签名凭据 |

## 3. 总体结构与依赖规则

```mermaid
flowchart TB
  Native[Agent 原生 API / SDK / Hook / 只读数据] --> Connectors[Connector 与可选 Host Bridge]
  Connectors <--> Gateway[模块化单体 Gateway / SQLite]
  Gateway --> Sink[通知输出端口]
  Gateway <--> DeviceAPI[版本化 Surface Contract]
  DeviceAPI <--> SDK[分语言 SDK + 可选 Surface Kit]
  SDK <--> Apps[Web / 原生 App / 固件]
  DeviceAPI <--> Independent[独立客户端 / 受限投影 Bridge]
  Owner[独立 Owner 管理入口] <--> Gateway
```

### 3.1 两组不同的边界

**调用方契约**：Device（设备查询与已授权动作）、Owner（管理）、Connector（事实输入与受控执行）。**权限类别**：Query、Agent Control、Admin。二者不是一一对应关系：Device 可以只读，也可以对某项目拥有有限控制权；Connector 可能仅提供用量；Owner 权限不能因“是 Web 页面”而授予。

三种调用方不是全局只有三把共享密钥，也不要求内置 Connector 经 HTTP 自调网关：内置适配器可按注册表走进程内端口；进程外/远端实例才需要实例级认证与受控传输。凭据按实际主体、安装和授权范围隔离并可撤销，沿用现有安全机制。

这不要求三个端口或服务。可以共用 HTTP 服务，以不同凭据、路由策略、对象授权和输入校验区分。保留现有 loopback 注册和控制约束，不为了“远程可接入”直接开放本地管理能力。

### 3.2 网关内部模块

- `identity/authorization`：设备安装、绑定代际、grant、父子设备、撤销与投影边界。
- `sources/usage`：Observation、SourceHealth、UsageFact；归并事实，不擅自推断原生成功。
- `sessions/commands`：逻辑会话绑定、输入持久化、队列、派发、回执、恢复与可用动作。
- `activities/routing/notifications`：提醒生命周期、路由决策、通知输出。
- `sync/presentation`：面向设备的授权快照、增量、裁剪与租约。
- `assistant`：文字/语音意图与已有查询、命令用例衔接；不绕过控制授权。
- `transport/storage/bootstrap`：HTTP/WS、SQLite repository、配置、定时任务及组合入口。

领域/用例不导入 HTTP、WS、Codex 原始结构或 UI。Connector 不直接写核心业务表，调用受校验的应用入口。UI 不读网关 DB 或 Agent 私有文件。存储抽象围绕实际事务和查询形成，不为每张表机械创建接口。现有 SQLite 服务仍可用临时数据库及适配器替身测试；“直接持有数据库就无法测试”不成立。只有模块边界或事务组合确实需要替换时才引入 repository port。

默认单进程、SQLite 与现有事件机制。当前不引入微服务、Redis、Kafka、通用工作流引擎、动态插件市场或强制进程外运行。进程隔离也不自动等于安全沙箱；第三方代码执行权限必须明确，首期以审阅并注册的内置/外部适配实现为主。

### 3.3 领域对象与权威

- **Product / DeviceInstallation / BindingGeneration**：分别回答“哪个客户端产品”“哪次安装”“哪次授权绑定”。不复用为 OS bundle ID、固件型号或用户账号。
- **Grant**：网关权威。产品 manifest 只能请求能力，不能授予权限；profile 也不能授予权限。
- **Observation / SourceHealth / Activity**：来源报告、采集健康与本地提醒分开。离线不表示任务完成；Activity 不是原生任务本身。
- **AgentDefinition / AgentInstance / AccountRef**：集成类型、具体宿主运行实例、账号维度分开。现有 ProviderRegistry 是来源/设备资源清单，保留兼容，不能直接充当可执行插件注册表。
- **WorkspaceRef / SessionBinding / NativeSessionRef**：目标环境、网关逻辑会话和原生 ID 分开。引用包含 host/instance，禁止凭会话标题猜原生任务。
- **Command / NativeTurn / UsageFact**：用户输入、原生轮次与用量事实分别建模；原生端权威负责执行状态，网关权威负责接纳和授权。

本地工作区仍由当前主机 `realpath`、已登记项目与指纹验证。当前 owner 的 exclusive runtime 声明也不是防第二控制器的协议锁，endpoint/路径指纹不等于账号或进程世代认证。真实远端/多用户控制必须先有可验证身份与失配冻结。未来远端/纯云 connector 使用自身目标引用与远端校验，不能让网关在本机解析远端目录，也不能把任意字符串当本地已授权路径。先在接口和测试中证明不强制 `cwd`；真实远端注册与传输按实际来源再实现。

## 4. 公共契约：稳定语义，允许独立发布

### 4.1 单一来源与公开范围

先从已有 `docs/contracts`、schema、语义验证与 fixtures 提取可发布的合同包。迁移期间指定唯一权威来源，其他位置生成或重导出，不能维护两份独立 schema。

公开内容至少包括：连接/配对/身份生命周期、授权错误、设备快照与变化、用量、任务与会话引用、命令提交及回执查询、能力发现、错误/恢复语义、扩展规则和行为测试。OpenAPI 可描述现有 HTTP 路由；WS/event 的 schema 与时序另行描述。DTO 自动生成只是辅助，不会生成授权、缓存替换、队列和重试正确性。

版本至少保留现有三个互不替代的协议轴：HTTP 路径 `/v1`/`/v2`、连接握手协商版本、资源 schema 版本。1.2 资源存在不代表旧 WS 握手支持 1.2。包版本另计；既有 schema `$id`、版本字段与路径不能随目录搬迁重命名。

现有闭集协议仍闭集；新增动作、字段或资源按当前版本协商规则处理，不在旧版本悄悄接受任意未知字段。协议版本、SDK 版本、应用/固件版本、Connector/native 兼容版本分别记录。为发行版本列出支持的网关/协议区间与已测组合，不承诺未经验证的无限向后兼容。

### 4.2 同步必须区分三种消费者

**完整副本客户端**：完成同一授权与快照代际的全部分页后，原子替换可见缓存，再推进 terminal cursor；断页、撤权、重配对或快照过期时丢弃不完整 staging。重连可增量恢复；cursor 失效走完整重建。禁止跨授权代际混合数据。

**逐页浏览客户端**：只保留当前页并明确显示范围/总数，不宣称拥有全部数据。现有 Tab5 `octo_page` 验证 snapshot、authorization、watermark、offset 连续性，terminal cursor 仅校验后丢弃；`octo_network` 替换显示页。它不需要获得完整副本再显示，也不应该用未缓存全量的 cursor 接增量。续页失败/代际失效返回首屏重取；保留有界租约与过期呈现。

**受限投影/旧协议客户端**：由服务端或已授权 bridge 输出有界摘要，不下发完整敏感数据再让弱端隐藏；身份/租约过期清理敏感呈现。Passport 等现有路径不能仅因同属 ESP32 就宣布已迁到 1.2 同步；各产品清单记录真实协议能力。

这三种模式复用已有机制，分别提供 conformance 子集。只有出现无法用现有快照完成的真实过滤/订阅需求，才提案新的 view/subscription 协议；本期不新增另一套分页 wire format。同步保证状态收敛，不是保证重放每一个历史 UI 事件，也不是完整审计流。

### 4.3 能力、权限与资源预算

有效动作 = 协议支持 ∩ connector 已实现/已配置能力 ∩ 设备实现能力 ∩ 当前对象授权 ∩ 原生状态。客户端可以使用自身 UI 隐藏不适用入口，但服务器每次执行仍验证全部条件。

能力结果区分 unsupported、unconfigured、unauthorized、offline、stale、unverified；对无权知道的项目不泄露存在性或连接详情。静态 manifest 与实际 probe 分开，探测失败不把上次能力当永久有效。

弱端的条目、字节、字体、音频、缓存和刷新预算按真实产品测量填写；示例中的 16/8 不是全设备规范。网关已有 WS payload 与发送缓冲上限、慢连接断开恢复逻辑，应保留后测量调整，不重复建设“从零背压系统”。新增预算必须有超限响应和恢复方法，不能静默截断成伪完整数据。

保留 legacy `/v1/quota` 的历史 grant 兼容分支；整理时不能静默收紧旧设备或扩大新设备权限。新安装转显式 grant 是独立兼容迁移，需同时覆盖旧设备和新设备负向用例。现有配对方式及参考 bridge 先可用；HTTP-only 配对仅在独立客户端确有需求时单独设计。

## 5. 前端框架：五个职责，三条扩展路径

### 5.1 五个职责不是五套必建包

1. **SDK runtime**：DTO、传输、身份、同步、错误恢复、幂等请求和回执；通过 Transport、CredentialStore、Clock、CacheStore 平台端口工作。
2. **Headless features**：配对、用量、任务、会话、输入/队列、设置的状态和动作，无页面布局依赖。
3. **UI Kit**：该平台组件、设计 tokens、状态呈现、无障碍和自适应模式。
4. **App shell**：导航、页面组合、产品 feature 选择、生命周期与发布入口。
5. **Platform ports**：Keychain/Keystore、通知、后台、音频、文件、显示、触摸、按键、BSP。作为依赖注入，不反向污染 SDK。

对开发者仍可简述为 SDK → Kit → App 三层；五职责把 Kit 的状态/组件与平台适配分清，并非新增五个框架。设计 tokens 归属 UI Kit/设计资源，不放进设备 wire 协议权威源，换字体或颜色不能要求网关升级。

先在现有语言工程中明确职责；两个消费者确有共享部分时抽包。同语言尽量共享实现，跨语言共享语义和测试向量，不强制用 Rust/C++ FFI 统一所有运行时。SwiftUI、Compose、ArkUI、Qt、LVGL、Web 各保留自己的组件体系。ArkTS 不能默认直接运行面向 Node/浏览器的 TS SDK。

天气、音乐、相册、环境信息属于可选 feature，不进入核心 SDK。禁用必须停止定时器/请求/播放及资源占用；无个人配置时采用明确空态或标记的 demo。Linux 现有天气坐标、网络端点默认值改为产品配置，迁移保留用户明确配置，不在公共模板带私人值。

### 5.2 Profile 与扩展方式

体验 profile：workspace、companion、glance、ambient、projection。叠加屏幕形状、窗口尺寸、输入方式、网络拓扑与资源预算；不按 OS 自动授予控制或敏感信息权限。

开源开发者可选择：

- **外观二开**：tokens、皮肤、页面组合；沿用 features 与 SDK，协议无需改动。
- **功能/产品二开**：在 SDK 和平台端口上新增 feature 或 app shell。新模块声明依赖、能力与空态；不靠复制整个 App。
- **完全独立开发**：只消费公共契约、参考客户端与 Test Kit；可以用其他语言、其他 UI、其他仓库。通过所声明能力子集的验证即可，不要求使用官方 UI Kit。

扩展模块不默认下载任意远程代码执行。全新业务语义先提契约变更；单纯布局、设备型号或品牌不应迫使网关增加分支。

### 5.3 所有平台的归属与迁移边界

以下“现有”只指本次定位到的工程/实现；不证明最新安装包、设备或所有功能通过。用户已有但主仓未定位的桌面工程保留待登记，不判定为不存在。

| 产品 | 共享家族与主要职责 | 现有入口与本次建议 |
|---|---|---|
| Web | TS SDK + Web features/UI，workspace/companion | `web/` 渐进拆传输、状态、组件；可以独立静态托管，网关可选托管同一发行物 |
| iOS | Swift SDK + SwiftUI Kit，companion | `surfaces/mobile/apple/App`；从 OctoCore 分离协议与 UI，保留 Siri、Keychain、通知及录音端口 |
| iPadOS | 同 Apple 家族，companion/workspace | 同工程按窗口、多栏和输入自适应；无需为了平台名复制协议或另建 App |
| watchOS | Swift SDK 子集 + glance | `surfaces/mobile/apple/Watch`；独立身份与后台预算，表端直达和伴机镜像分别验 |
| Android 手机 | Kotlin SDK + Compose Kit，companion | `surfaces/mobile/android/app`；既有 core 分清同步与平台服务 |
| Android 平板 | 同 Android companion，自适应布局 | 按窗口布局复用手机 features；仅因屏幕大不必另一个 APK |
| Android 智慧屏 | Kotlin/Compose ambient，独立产品身份 | 现 display flavor；先移除其非必要 Firebase 公共依赖，产品发布/依赖确需独立时再拆 module |
| Wear OS | Kotlin SDK 子集 + 独立 glance UI | `surfaces/mobile/android/wear`；不照搬手机页面、后台策略和权限 |
| 鸿蒙手机/平板 | ArkTS SDK + ArkUI Kit | `surfaces/mobile/harmonyos/entry` 的 model 抽职责；HAP 工具链及平台服务独立 |
| 鸿蒙完整 wearable | 对应 OS/SDK 的 glance 产品 | 按具体型号核定；不能假设手机 HAP 可装，不能以 GT3 支持证明完整 wearable 支持 |
| 华为 GT3 / Lite | Lite 应用 + 伴机 bridge | `surfaces/HuaWei_GT3`；保留独立工具链/协议，child grant 与租约；不强并 ArkUI |
| Linux 智慧屏 | C++ session/sync + Qt ambient | `surfaces/linux/display`；保留现 Qt5/LinuxFB/ALSA，硬件端口在产品层；不顺带升级 Qt6/DRM |
| Linux 桌面 | 默认可用 Web/PWA；可选独立原生 | GM800 LinuxFB 应用不能当作通用 Linux 桌面客户端；新壳按通知/托盘/离线需要决定 |
| macOS | Web 或 Swift 产品；通知端另计 | `src/adapters/mac-surface.ts` 是设备侧通知消费者，不等于完整桌面窗口 App；`mac-notifier` 等系统通知适配按真实职责归位 |
| Windows | Web/PWA 或已有独立桌面产品 | 主仓未定位独立 App/安装工程；先登记已有源码、依赖与制品，不能强行重写为新桌面框架 |
| ESP32 圆形屏 | 外部固件/宿主 bridge，projection/glance | 保留 Round Agent Monitor 外部仓及 USB/LAN/BSP；已有 Claude 问题回程不能退化为只读 test-inbox |
| ESP32 AI Passport | C 协议子集 + LVGL 产品 | `firmware/ai-passport`；从共享 assistant 开始，按真实旧协议能力迁移；显示、按键、音频、电源独立 |
| ESP32 Tab5 | C 协议/分页 + LVGL 产品 | `firmware/tab5`；保留 page-only 同步与有界内存，P4/C6 网络、SD、BSP、IDF 锁定独立 |
| 其他独立端 | 公共契约或受限投影 | Aindle、Kindle、BOOX、Q10、旧 iPad 等可外仓；按真实能力子集及维护者登记，不默认官方维护 |

C 与 C++ 共享线格式和场景，不强行把 Qt runtime 与 ESP-IDF 合成库。不同固件产品不强行同一 IDF/BSP 版本。平台包里的 macOS target 声明也不等于已实现 macOS App。

## 6. Agent 接入与用量

### 6.1 能力接口与注册

四组核心能力：Observer（任务/状态/发现）、UsageProvider（用量事实）、SessionController（精确会话操作）、InteractionProvider（明确问题的回答/交互）。SessionReader 与 Handoff 可独立实现。只读集成是完整合法的贡献，不要求为了加入生态实现写入。

中立合同放在与 Codex 无关的模块。对外静态描述包括 connector ID、版本、原生兼容范围、提供能力、所需配置/权限、可选目标类型；实际注册表校验声明与 handler 一致，缺失 handler 的能力启动时报错或不宣告。来源优先级/可信策略由网关配置，不能信任插件自称“最高权威”。

**核心只能看到归一化结构**：SessionRef（host/instance/target/native ID）、会话是否载入、是否忙碌、是否需要交互、可追加条件、TurnRef、原生运行结果。保留必要 opaque 原生引用给 adapter，不能继续在核心读取 Codex `status.type`、`activeFlags` 或 `agentMessage`。

`enqueue_tail`、`promote_next` 和取消未派发项属于网关自己的持久队列策略，不要求 Agent 原生支持同名动作。Connector 只声明真实原生能力（创建/读取/追加/steer/interrupt/回答等）；网关据此组合对用户可用动作。配置注册或新增依赖允许改 composition/注册清单；“新增来源不改核心”是避免改通用业务和已有客户端，不是承诺绝对零注册改动。

各操作有不同返回值，不复用一个模糊 DeliveryReceipt：

- `createSession` → 原生 SessionRef；不表示首条输入已送达。
- `inspect/resumeSession` → 可用性及状态；恢复不表示开启新轮次。
- `append/steer` → 原生接纳回执/TurnRef 或明确拒绝/不确定。
- `readTurn/reconcile` → 运行状态与结果；必须有查询或事件恢复路径，不能只给一次性 ACK。
- 可选 `interrupt` → 中断请求回执，再查终态；不等于立即中断成功。
- 问题回答 → 指定 question ID、过期与权限核验；不能等同全局批准原生工具。

`AbortSignal` 只取消本地等待时，不能报告已撤回远端副作用。操作超时区分 effect 前的明确失败与 effect 后的 delivery_unknown。错误模型保持可恢复性、来源码与脱敏诊断。

### 6.2 现有接入的迁移

- Codex observer/read/control 进入同一 connector 家族，但只读与控制仍有独立配置与授权。当前控制仅接受专用 loopback endpoint，创建配置 read-only/approval never，原生请求被拒绝；重构不静默提升原生执行权限。既有显式 adopt 会话沿用原生权限；新建的 read-only 文件沙箱也不能证明外部 MCP/工具没有副作用。不能把所有控制输入宣传为只读。
- Claude hooks 和本地会话扫描保留 observer 角色；圆屏的受支持问题回程作为明确 interaction 能力接入。完整原生会话续问需单独验证 SDK/原生会话兼容性。
- `session-scan/session-local/session-tokens` 抽出公共发现与规范化流程，品牌解析器保留独立 fixtures、格式版本和异常健康状态，避免一个品牌损坏整批来源。
- CodexBar、Aindle 用量是 UsageProvider；generic webhook 是来源输入；`ntfy` 是通知输出，不因为都在 adapters 目录就归为同一种插件。
- 先以 Codex + 数据形状不同且无本地 cwd 的测试 connector 验证接口，再接一个真实非 Codex 来源证明实际互操作。测试替身不能代表第二真实 Agent 已可用。

优先使用官方 API/SDK/hook，其次稳定原生协议，最后只读日志/数据库解析。ACP、A2A、MCP 是可选适配通道，不是任意 Agent 续问的保证。本稿不同时建设全部通道。

ACP 需要按实际协商判断能力：当前官方会话规范中 `session/load` 受 `loadSession` 控制，`session/resume` 有单独的 `sessionCapabilities.resume`；二者语义不同，不能由品牌推断。适配实现要锁定兼容版本。[ACP 会话规范](https://agentclientprotocol.com/protocol/v1/session-setup)

### 6.3 用量独立建模

保留当前正式指标 `used_percent`、`token_count`，以及 provider/account/window/metric、来源时间、采集时间、有效期、actual/estimate/unknown/stale/conflict 语义中实际已有的字段和对应表达。尚未有的区分先作为新契约提案，不向旧 DTO 塞字段。

账号订阅百分比不能按任务或设备相加；来源不返回 token/金额时不能填 0。金额、价格换算和任务归因不是此次重构默认新增功能。多来源重复事实遵循网关去重与优先级策略，保留来源，不用最后写入掩盖冲突。现有 source/account 标识可能参与 grant，抽象品牌目录不能无迁移地改变键。

前端可以自动显示已知 metric、状态和允许操作；新增业务语义仍需契约与 UI 支持，不承诺“任意新能力完全零前端改动”。

## 7. 继续提问、跨设备与恢复

### 7.1 完整链路

1. 用户选已授权项目新建会话，或选已绑定的原会话继续。查询项目或查看任务本身不创建会话。
2. 客户端保存草稿与稳定 request_id；文字与语音确认后共用同一命令用例。上传成功/转写成功不是命令送达。
3. 网关校验当前安装绑定、项目/会话授权、能力、内容和幂等键，持久化命令。相同 ID 不同正文拒绝。
4. 新会话先有稳定的网关 session ID；native ID 尚未生成时保持 provisional 状态，后续输入仍进入同一逻辑会话，不重复走 project_new。
5. 每会话单一 dispatcher 派发，出队重新校验授权、绑定、目标与原生轮次。重配对/撤权后，排队命令不能沿用旧授权。
6. adapter 返回投递事实；网关用事件或查询更新原生执行结果。客户端断线后查持久状态恢复，不能以本地超时重新提交另一条请求。

操作区别：project_new 创建；session_append 原会话追加；enqueue_tail 忙时排队；promote_next 仅调整未派发项；steer_active 需额外能力/授权并匹配活跃 turn；interrupt_then_send 是未来可选组合，当前未实现 interrupt 不能宣告支持。取消录音、取消未派发命令和请求中断原生执行是三个操作。

投递状态与执行状态逻辑分开：前者含 accepted/queued/dispatching/delivered/rejected/cancelled/expired/delivery_unknown；后者含 running/completed/failed/interrupted/unknown。首轮重构保留现有公开 state 和存储兼容，用内部映射实现；外部拆字段另行版本化，不能顺手改旧客户端行为。

### 7.2 跨设备连续性不是默认共享所有内容

当前 `agent-input.ts` 的 session 列表按项目授权，`messages/get` 进一步按 device_id 与当前 identity 过滤命令。这意味着“同项目下可见会话”不等于“可读其他设备的输入正文和完整结果”。前稿的跨端共享描述在此收紧。

**第一期保留默认设备私有语义**，明确提示能看到哪些任务、会话和命令。若要完整手机→平板连续对话，作为单独功能增加会话范围权限，区分：读取摘要、读取正文/结果、提交续问、调整队列、steer/interrupt。共享权限可通过项目策略统一授予，但不能隐含在现有项目 control grant 中；迁移默认不扩大历史正文可见性。

命令保留提交设备与作者；所有读取和 mutation 都做对象级校验。撤权后清理客户端缓存，弱端只接收授权摘要。队列显示 revision/更新时间以避免旧端错误调序。读取原生完整会话历史与读取 Anyvia 已提交命令是两种来源能力，不能用最近 100 条命令假扮完整原生历史。

验收必须包含两设备允许共享、未授权设备拒绝、设备重配对、撤权、同会话双设备同时提交、provisional 会话连续提交、unknown 阻塞及恢复。并发排序规则在契约中确定，不能由各端本地时间决定。

### 7.3 不确定副作用与迁移纪律

现有启动时 dispatching→delivery_unknown 的恢复保护保留。没有原生幂等/回执查询证据时不重发；通过原生状态核对或明确人工处置释放会话队列。保留现有限额和过期语义，新增约束须独立说明。

迁移允许新旧**只读**结果对比；新旧 dispatcher 绝不能同时发同一条命令。按当前单进程部署明确唯一 worker 启停和交接，停止旧 worker 后才启用新路径。当前不因此建设分布式租约系统。回滚不能清空 pending/unknown 队列或改变 native session 绑定。

## 8. 持久化、提醒与运行边界

### 8.1 已确认的提醒崩溃窗口

`source-observations.ts` 提交 Observation 后，`gateway.ts` 才调用 `bridgeAttention` 建 Activity。若此时崩溃，重放 Observation 被去重，changed=false，不再触发提醒。现行合同文档也记录此窗口。这是静态控制流确认的可靠性缺口，本轮没有实测制造崩溃。

定向修复方案：在同一 SQLite 事务内保存 Observation 和符合当前提醒策略的 attention intent，按来源对象及本次进入 needs_attention 的稳定转换标识去重；后续 worker 将 intent 转为 Activity。Activity、对应 SQLite event 和 intent 消费状态在可组合的同一事务提交；提交后才执行 JSONL 和通知等外部副作用，并保留恢复机制。

不能简单套外层事务调用当前 `activity.create()`：它含 `afterSqliteCommit`、JSONL 写入等提交后行为，需要先明确 Unit of Work 的真实外层提交边界。不要让文件/通知先于 DB 真提交。首次进入、重复观察、离开再进入分别有正确的转换标识。只覆盖目前会触发提醒的 ingress/策略，不让历史导入或所有 observers 突然发送通知；保持原有来源、敏感度、目标授权和呈现裁剪。

验收故障点：观察提交前、观察+intent 提交后、Activity 提交前后、通知请求后未收回执、worker 重启与重复拉取。能保证本地 Activity 按转换幂等；外部通知按渠道能力记录结果/不确定性，不许宣称全链路 exactly-once。

### 8.2 运行与隐私

保留现有备份、事件恢复、同步失效与健康机制；新增表跟随现有 migration/backup 流程。只记录诊断所需的 request/session/connector 标识及阶段，不默认记录全部输入正文、令牌和音频。配对令牌、Owner 凭据和 Agent 凭据不下发给一般设备；安装包签名身份不替代运行时设备授权。

记录 connector 健康/最后成功时间、队列年龄和 unknown 数、intent 积压、同步重建原因、慢连接断开与设备版本。这些指标用于定位边界失败，首期不搭建独立观测平台。数据保留遵循现有策略；unknown 命令、未处理 intent 不能被普通清理任务无声删除，处理结论应留存。

## 9. 源码、构建与开源贡献

### 9.1 最小目录演进

先沿用 `src/`、`web/`、`surfaces/`、`firmware/`，按职责建立模块与依赖检查。发布包可以通过 package exports/build 输出形成，不要求先搬仓。最终可逐步形成：

```text
protocol/               # 唯一合同源或其受控发布包
src/                    # 网关用例/领域/存储/传输/组合
connectors/             # 提取成熟后迁入，初期可仍在 src/adapters
sdks/{ts,swift,...}/     # 只有已有消费者的语言包
kits/{web,apple,...}/    # 只有实际共享 UI/features 的家族包
apps/                   # 已完成独立构建的产品；其他仍可留 surfaces
firmware/               # 各产品 + 已提取的共享组件
examples/               # 可导出主仓之外的最小客户端/connector
```

以上是归属规则，不是要求一次创建全部空目录。旧路径、脚本、导入和文档有兼容出口，纯移动与行为修复分 PR。`package.json` 的开发/构建路径逐步消除本机绝对路径及未声明私有工具依赖；本机设备门禁保留在明确可选的受控环境中，不冒充开源公共入口。

**Mac 迁移特例**：`mac-surface.ts` 是设备连接应用，`mac-notification-session.ts` 管理本地通知生命周期，`mac-notifier.ts` 是 OS 输出适配器。当前应用明确读取 `OCTO_CALLBACK_SECRET` 并本地签发回调 URL，不能靠移动文件成为仅持设备凭据的公共客户端。独立分发前应改用现有设备授权 action（若适用），或网关签发的受限、可撤销操作凭据，并验证撤权与过期；该功能迁移完成前保留可信宿主工具定位，不下发共享签名 secret。现有普通 read/dismiss/reply 语义不能被改成原生 Agent 审批。

**制品和数据**：`build-device/`、`artifacts/`、`backups/`、`data/` 均被忽略且含不同生命周期的内容；体积大不是目录错误或可删除的证据。首期只登记生产者、引用、备份和恢复路径，既不清理也不合并到 `~/.anyvia`。以后仅迁移实际需要的产品输出，以兼容配置、内容核对和恢复验证收口。实验、旧编号文档与圆屏外仓先保留链接和维护状态，不为目录整齐迁走恢复证据。

### 9.2 产品清单与发行清单

每个实际产品只维护一个紧凑产品描述：ID、维护者、维护级别、源码入口、工具链、构建/运行命令、feature/profile、协议范围、直连/bridge、平台权限、验证方式。公开官网/设备索引从此生成，避免同时维护三份大矩阵。

每次发行另生成不可变记录：源码版本、依赖/工具链、artifact 名称和 SHA256、协议/SDK/connector 兼容、签名状态、升级/恢复说明、验证证据链接。实际发布应来自可追踪 release 候选；本地脏工作树构建要标明，不能借用 HEAD 冒称完全相同源码。

维护级别（core/community/reference/experimental）是责任；能力声明是功能；build/sign/install/simulator/device/runtime/soak 是独立证据。unsigned HAP、编译成功固件、模拟器通过都不能改写为真机通过。失败、跳过、未运行分别记录，第三方包不自动成为官方发布。

开源前确认项目许可、依赖/素材许可和分发权限，完善 CONTRIBUTING、支持策略及责任人。许可选择由所有者决定，未决定前不假定代码已有可再分发授权。

### 9.3 最小 Test Kit 与 PR 门禁

复用已有 shared fixtures 及 Apple/Android golden tests，不重复重建同一测试集。按行为 ID、适用协议版本、同步模式与预期结果给现有场景编目；仅补缺失的负向场景。首期发布包内的三类场景不等于三个完整 SDK。

逐步发布三个独立样例：一个浏览器客户端、一个 C host 编译的受限消费者、一个不依赖本地 cwd 的 connector。复制/导出到仓库外，使用已打包合同/SDK和 fixture server，不能偷偷 symlink `src/` 或依赖私人网关、目录、签名。测试替身是协议开发工具，真实 Agent/设备验证单列。

场景覆盖身份绑定/撤销、对象授权、旧协议兼容、完整快照失败、page-only 翻页失效、重复/乱序更新、unknown/stale/conflict、幂等冲突、provisional 会话、重启恢复、capability 不匹配、有限内存与过期清理。按 capability 和同步模式选择适用集，不要求显示屏实现写控制。

公共 PR 按影响范围运行合同检查、依赖边界、相关单元/集成与可获得的平台构建；协议变化必须覆盖所有受影响消费者。平台渲染/交互、硬件与签名门禁在受控环境单独执行，缺环境明确 pending，不伪造 pass。现行 required gates 不因调整 CI 而消失。fork PR 不获得生产签名和私有 runner 凭据；不得让贡献者必须安装私人全局工具才能做 UI PR。

## 10. 实施顺序、验收与回滚

以下是可实施工作包，不是本次已执行事项。每包可以按真实 diff 再拆小 PR；优先完成前四包的扩展边界。不得以“完整架构”为由一次重写所有设备。

### P0：基线与可复现入口

范围：文档索引、现有产品/协议/制品登记、根构建与测试入口。补登记 Windows/macOS 已有源码位置、实际维护者与支持范围，不重命名所有目录。

验收：干净临时目录能按说明构建最小网关和测试样例；未具备的设备门禁明确列出。回滚：纯描述/脚本变化可撤回，不影响运行时或用户配置。

### P1：合同发布物与最小 Test Kit

范围：现有 schema/语义验证/fixtures 的单一来源和打包；完整副本、逐页、投影三类行为向量；仓外浏览器最小消费者与 C host 消费者。先保持 wire 与 grant 语义。第一批以 `docs/contracts` 为 schema 权威，`protocol/` 作为包入口，资源从权威源确定性复制并检查差异；暂不移动全部原生引用，不把旧拷贝改成跨平台脆弱 symlink。无 cwd 的 connector 样例由 P2 完成，不阻塞 P1，也不提前声称完成。

验收：仓外消费发布物，不导入网关源码；旧端 fixtures 与非法/越权输入通过；page-only 不获得错误增量语义。回滚：保留旧导入出口和旧协议实现，不破坏已发客户端。

### P2：中立 Agent 端口与归一化 Codex adapter

范围：`src/agent-input.ts`、`src/adapters/codex-control.ts`、新的中立类型/注册/适配层。先衔接并保留并行可靠性修复中的末端 TTL/授权复核及反例。先移动与归一化，再将命令校验、repository、队列和派发按职责拆出；不同时改公开 command state。

验收：核心没有 Codex 原始状态解析；Codex 回归 + 无 cwd/不同字段形状测试 connector；重启 unknown、幂等、撤权和回执核对保持。新旧写派发唯一路径可证实。回滚：使用原 adapter，但保留同一持久命令记录及不确定状态。

### P3：网关与 Web 独立交付

范围：`src/gateway.ts` 的组合/路由/静态资源，`web/app.js` 的 SDK、features、组件，Owner 入口凭据隔离。提取一条“任务查看→续问→回执”完整切片验证分层，再扩展其他页面。

验收：gateway-only 从发行目录运行；Web 从独立静态站接入；origin/auth/HTTPS/WSS 配置有显式策略；普通页面拿不到 Owner 凭据；UI-only 可独立发版。回滚：旧 Web 发行物与旧静态托管选项仍可使用，协议不变。

### P4：提醒崩溃窗口修复（独立行为 PR）

范围：观察写入、attention intent、Activity/event 的事务组合和恢复。可在 P1 后独立推进，不与大规模文件搬迁混做。

验收：§8 故障注入矩阵；重复事件不多建 Activity，进入新 attention 周期仍会新建；外部投递状态不伪成功。回滚：先停 worker 并保存待处理 intent；兼容旧读写的 migration 不随回滚删数据，必要时向前修复。

### P5：首批平台共享层与产品依赖

范围：Apple/Android 已有双消费者，Swift/Kotlin SDK 边界；Android Firebase 按产品选择；tokens/features 与平台端口。先保留 native UI 和产品标识，不改签名身份。

验收：同家族两个真实消费者使用共享实现，协议回归、关键 UI 行为、目标构建分别验证；无 GMS display 依赖清单可核查。回滚：锁回上一个共享包/产品版本，保留凭据与缓存兼容。

### P6：剩余产品按需迁移

范围：ArkTS、Linux C++、C 固件及圆屏/GT3 bridge；先共享协议行为，再共享有价值组件。Linux 私人配置和可选环境功能独立小改动，不动用户在途改动。

验收：每端声明模式与预算、对应 conformance、实际工具链构建；设备/官方签名缺失项保持 pending。圆屏问答回程不丢，Tab5 内存有界，Passport 不被假装升级协议。回滚：各产品独立锁版本/恢复制品；不要求整生态同步回滚。

### P7：第二个真实 Agent 与可选跨端共享

两个独立功能 PR：先完成非 Codex 的真实任务/用量读取，再按原生能力实现精确续问；会话共享按 §7.2 单独设计授权迁移。来源未能提供控制就保留 observer/handoff，不造假完整支持。

验收：新 connector 无需改核心队列或普通任务 UI；真实原会话追加、重复请求、超时/恢复有证据。共享功能需两设备权限正反用例及旧设备隔离。缺第二来源凭据不阻塞 P3–P6，但“多 Agent 写入已验”保持未完成。回滚：关闭新 connector/共享策略，不删除已存在会话和命令。

### P8：公开发行与贡献入口闭环

范围：贡献说明、许可决定、按影响 CI、产品/发行清单、仓外示例安装与升级。文档/公共测试从 P0 开始，不等最后才做。

验收：外部开发者按三个入口能提交可审阅变更；每个正式发行物可追溯；兼容矩阵和 required gates 真实完成。发布/安装/刷写本身需届时明确执行范围，本次文档不代表已授权或已执行。

### 10.1 不进入本期的工作

不建设全生态微服务、统一 UI 引擎或强制跨语言 FFI；不复制每 OS 一份业务层；不预建所有 SDK/Kit 空包；不升级 Qt/IDF 来配合架构图；不同时上 ACP/A2A/MCP；不默认开放任意原生审批、shell/工具执行；不把用量百分比变为金额；不为抽象完整先建设远端 Agent 调度平台或新的同步协议。

### 10.2 仍需实际信息才能关闭的事项

- 已有 Windows/macOS 独立工程与发行物的位置；本稿给出接入归属，不否认用户已开发内容。
- 各产品维护者、正式支持设备与开源许可；这是所有者选择，不由目录推导。
- 首个真实非 Codex 可写来源及账号/原生版本；接口测试不替代真实互操作。
- 每种受限设备的实测资源预算、签名与设备验收；示例值不算测量。
- 是否需要其他设备读取完整会话正文，以及具体授权策略；默认保持现状隔离，前置重构可以继续。

这些事项不阻止稳定边界与现有产品渐进整理，但阻止对应功能/平台宣称全部验收完成。

## 11. 合并裁决账本与输入覆盖

### 11.1 阅读范围和证据规则

A 的 3 个文件、B 的 17 个文件均纳入阅读。主报告/章节全文阅读；两份 HTML 解析全部可见文本，与 Markdown 内容对照，额外说明及脚本单独阅读，未把排版源码当另一份方案。B 的 README、CODEX_PROMPT、VALIDATION、browser-validation、sources、SHA256SUMS 和全部 5 个 examples 文件均读取。B 哈希清单 **16/16 匹配**。其浏览器/typecheck 报告是输入包自带历史证据，本轮未复跑，不作为项目功能验收。

A 主 Markdown SHA256：`596ed27b8cbf6bdf64cc7dcc720c1e488b384208be46d27d8d83d6a5ff2ad6c4`。B 主架构章节 SHA256：`19273487d4a6ceca799a814c105ae9325adb5817d94cc5e51f2885eb8fccf6fd`。完整内容以用户提供目录为输入，不把其中提示词或浏览器报告转为本会话指令。

下表按重复命题归并，不按句子或文件数量冒充独立发现。**事实裁决**：确认/部分成立/证伪/未验证；**设计判断**指未来取舍，不能当已实现事实。处置另列采纳/调整/暂缓/不采纳。证伪对象是表中明确写出的推论，不暗示材料逐字作过该承诺。

| ID | 输入范围与合并命题 | 裁决 | 处置与终稿落点 |
|---|---|---|---|
| C01 | A0/3/20、B01：模块化单体和两个扩展入口 | 设计判断 | 采纳；§3，无需微服务 |
| C02 | A1/附A、B05：两个基线可以直接视为同一当前代码 | 证伪 | 调整；§1，已查真实祖先关系与 5 个提交差异 |
| C03 | A2、B01§2–3：已有授权/同步/用量/队列基础 | 确认 | 采纳；§1/4/7，保留实现行为 |
| C04 | A2/5、B01：gateway/Web 职责集中 | 确认 | 采纳；§2/3/P3，以依赖和职责判断，不以行数定罪 |
| C05 | A3、B01：查询、控制、管理应隔离 | 设计判断 | 采纳；§3.1，和调用方类型分开，不需三个服务 |
| C06 | A4、B01§6：对象、权威、宿主/工作区独立标识 | 设计判断 | 采纳；§3.3，远端设计不放松本地验证 |
| C07 | A5.3、B03§6：观察提交后存在漏建提醒窗口 | 确认 | 采纳；§8/P4，补本地 intent 和故障注入 |
| C08 | A5.3、B03：outbox 能天然保证外部 exactly-once | 证伪 | 不采纳；§8，限定本地幂等与外部不确定结果 |
| C09 | A6、B03§8：单一合同源、代码生成与版本区分 | 设计判断 | 采纳；§4，行为实现不能由 DTO 生成替代 |
| C10 | A6/B02：任何设备必须保存完整分页后才显示 | 证伪 | 调整；§4.2，Tab5 是逐页消费者 |
| C11 | B02§4：为弱端优先新增 filtered/paged-view 协议 | 设计判断 | 暂缓；现有快照分页先规范，真实需求再新增 |
| C12 | A6.5/B02：弱端预算与服务端裁剪 | 部分成立 | 调整；已有裁剪/限制，预算仍需实测，不照抄示例数值 |
| C13 | A7、B02：五层职责与三条二开路径 | 设计判断 | 采纳；§5，逻辑职责不等于五个必建包 |
| C14 | A7.2/B02：分语言实现、共享行为向量 | 设计判断 | 采纳；§5，不强制共享运行时 |
| C15 | A7/B02：manifest/profile 直接决定权限 | 证伪 | 不采纳；§4/5，声明不能授权 |
| C16 | A8、B02：Apple/Android/Harmony/Linux/固件可按家族归属 | 部分成立 | 调整；§5.3，家族共享不等于全部工具链兼容 |
| C17 | A8.2/B02：桌面产品用 Web 或薄壳，并统一重写 | 部分成立 | 调整；先登记现有工程，仅缺产品时按需求选壳 |
| C18 | A8.3/B02：圆屏保留独立 bridge 与问题回程 | 设计判断 | 采纳；§5/6，不能退化为只读示例 |
| C19 | A8.4/B02：完整 wearable 与 GT3 Lite 分开 | 确认 | 采纳；§5.3，现有工程/工具链边界不同 |
| C20 | A9、B01§4.2：代码/运行/发行解耦需分别证明 | 设计判断 | 采纳；P1/P3/P8，仓外与发行目录验证 |
| C21 | A10、B03：Observer/Usage/Control/Interaction 组合 | 设计判断 | 采纳；§6，补 handler 注册一致性与查询恢复 |
| C22 | A10.2/B05：ProviderRegistry 不是执行插件注册表 | 确认 | 采纳；§3/6，保留资源清单兼容 |
| C23 | A10.3、B03：移动 AgentControl 接口即可完成中立化 | 部分成立 | 调整；§6/P2，还需清除核心对 Codex 字段的解析 |
| C24 | A10.4/B examples：插件自报优先级可作为可信排序 | 设计判断 | 不采纳；§6，优先级/信任由网关政策决定 |
| C25 | A10.5：外部进程等于安全沙箱 | 证伪 | 不采纳；§3，隔离能力与运行方式分开 |
| C26 | A11/B03§4：ACP/A2A/MCP/原生 SDK 可作适配方式 | 设计判断 | 调整；§6，仅实际协商和验证的子集，不同时建设 |
| C27 | A12、B03§7：当前用量为百分比/token，不应补零或金额 | 确认 | 采纳；§6.3，维持现行口径与键兼容 |
| C28 | A13/B03：持久化幂等、队列、原生绑定和 unknown 已有 | 确认 | 采纳；§7/P2，保持恢复保护 |
| C29 | B03§5.2：provisional session 必须保持逻辑 ID | 确认 | 采纳；§7，源代码允许 native_id 暂空，客户端不能重复新建 |
| C30 | A13/B03：所有授权设备天然共享队列正文 | 部分成立 | 调整；§7.2，当前按提交设备过滤，新共享另提 grant |
| C31 | A13/B03：promote/steer/interrupt/语音取消相互独立 | 设计判断 | 采纳；§7，不宣告当前未有 interrupt |
| C32 | B examples：一个通用 receipt 足以表达 create/resume/send/cancel | 设计判断 | 调整；§6.1，按操作定义返回与 effect certainty |
| C33 | A14/附A、B05：legacy quota 有授权兼容例外 | 确认 | 采纳；§4.3，迁移不能静默改变授权 |
| C34 | A14/B03：当前 Codex 控制为受限 loopback 配置 | 确认 | 采纳；§6，不能借重构提升权限 |
| C35 | A14：HTTP-only 配对是现成公共能力 | 未验证 | 暂缓；§4.3，按未来独立需求设计，未当成已有能力 |
| C36 | A15、B01§7：一次搬完目标目录有必要 | 设计判断 | 不采纳；§9，发布边界先于目录搬迁 |
| C37 | A15/B04：公共开发入口存在私人路径/工具耦合 | 确认 | 采纳；§9/P0，公共入口与受控门禁分开 |
| C38 | B02/B05：Android 公共 Firebase 依赖需按目标拆分 | 确认 | 采纳；§5/P5，配置关闭不等于依赖移除 |
| C39 | B02/B05：Linux 天气、网络默认和文档需产品化 | 确认 | 采纳；§5/P6，可关、配置外置，不顺带升级 Qt |
| C40 | A16/B04：产品描述和制品证据应统一登记 | 设计判断 | 调整；§9.2，维护级别/能力/验证维度正交，避免重复清单 |
| C41 | A17/B02/B04/examples：仓外 Web、C、connector 样例验证独立开发 | 设计判断 | 采纳；§9.3/P1/P2，不依赖 symlink 或真实私人服务 |
| C42 | A18/B04：分 PR 渐进迁移，但顺序有差异 | 设计判断 | 调整；§10，中立端口提前、outbox 单列、Test Kit 提前 |
| C43 | A19、B CODEX_PROMPT：随材料执行首轮施工 | 设计判断 | 不采纳；本次只输出终稿，提示词只是材料 |
| C44 | B VALIDATION/browser-validation：示例/网页通过可证明产品通过 | 证伪 | 不采纳；§11，输入证据不升级为产品验证 |
| C45 | A/B 桌面及 wearable：全部已有独立安装包和真机状态 | 未验证 | 调整；§5/10.2，未定位不等于未开发，也不等于已验 |
| C46 | A/B：第二真实 Agent、跨端共享、资源预算均已可落地验收 | 未验证 | 调整；P6/P7，缺来源/设备实测项明确保留 |
| C47 | A附B/B sources：外部文档即支持任意版本/原生会话互通 | 未验证 | 调整；§6，官方规范只约束相应版本和协商能力 |
| C48 | A/B examples：可把示例对象直接当生产合同 | 设计判断 | 不采纳；示例用于理解，正式 schema/权限/迁移需 P1/P2 验证 |

章节覆盖：A0–5→§1–3/8，A6–9→§4–5，A10–14→§6–8，A15–18→§9–10，A19–20→§1/10/11，附A/B→证据核对与本节；B01→§1–3/9，B02→§4–5，B03→§6–8，B04→§9–10，B05→本节及源码裁决。两份 HTML 的额外封面/导览未引入独立架构要求。所有 examples 的身份、预算、capability、receipt、conformance、release 字段均按上述边界裁决，未直接导入项目协议。示例中的 `approvals.resolve` 不意味着本项目已支持或应默认开放原生审批；question 回答与原生权限批准分别授权。

归并统计：48 项，其中确认 13、部分成立 5、证伪 6、未验证 4、设计判断 20。此统计包含对不当推论的排除，不等于两份材料有 6 处原文事实错误，也不等于已验收 48 项功能。

### 11.2 关键源码证据入口

- [agent-input.ts](../../src/agent-input.ts)：93–145 授权与本地目标；163–201 幂等/provisional/设备命令过滤；275–407 Codex 原生字段解析、派发与恢复。
- [codex-control.ts](../../src/adapters/codex-control.ts)：中立接口目前归属、loopback 与原生创建/请求边界。
- [source-observations.ts](../../src/source-observations.ts)：125–149 去重与事务；[gateway.ts](../../src/gateway.ts)：900–909、2188–2206、2341–2349 观察与 attention；[activity-service.ts](../../src/activity-service.ts)：80–145 DB 提交与提交后动作；[events.ts](../../src/events.ts)：事件与 JSONL。
- [authorization.ts](../../src/authorization.ts)：272–276 legacy quota 分支；[providers.ts](../../src/providers.ts) 与 [types.ts](../../src/types.ts)：资源目录和设备 target 不是运行时 connector 注册。
- [Tab5 page](../../firmware/tab5/main/octo_page.c)、[page header](../../firmware/tab5/main/octo_page.h)、[network](../../firmware/tab5/main/octo_network.c)：逐页一致性、丢弃 terminal cursor 和有界页面呈现。
- [Android app](../../surfaces/mobile/android/app/build.gradle.kts)、[Linux 入口](../../surfaces/linux/display/src/app/main.cpp)：产品依赖、天气启动与产品配置；Linux 文件含用户未提交修改，本次只读。

这些行号定位本次快照，后续以符号与控制流复查。设计、源码结论、测试结果、制品和真实运行证据分别记录；本次文档完成不代表架构已落地。


## 12. Fable 复核与最终实施入口

### 12.1 取舍与证据

完整阅读用户粘贴内容和其指向的本地 v2 文件（本轮读取为 418 行，含后加的历史替代提示）。Fable 所报“416 行”是交付时的描述，行数不是新方案或独立源码复核的证明；本轮以实际文件为材料。v2 的核心结论、设备矩阵、路径映射、接口草图、贡献步骤及十类场景已包含在本文对应章节。以下只对会影响实施的主张作专项裁决，不再次复制同一套架构。

| ID | Fable 主张/建议 | 裁决 | 最终处理 |
|---|---|---|---|
| F01 | 核心架构、五个 profile 与能力子集方向 | 确认 | 与本文主张一致；作为目标设计保留，不代表已实现 |
| F02 | 草案已有设备矩阵、路径映射、接口和贡献者步骤 | 确认 | 本轮全文可见；§5/6/9 保留必要内容，目录名仍为建议 |
| F03 | 网关、存储、扫描器集中，需拆职责 | 部分成立 | 集中属实，但行数只定位；按边界和验证切片拆，不机械逐表建 port |
| F04 | 各端没有共同的行为测试 | 证伪 | Apple/Android 的 golden tests 已共享分页/增量/撤销/gap fixtures；补发行和覆盖，不从零重造 |
| F05 | 数据库直连导致单模块无法使用测试替身 | 证伪 | 已有临时 DB 和依赖注入测试；repository 是边界工具，不是可测试性的唯一前提 |
| F06 | adapters 混合来源与通知输出 | 确认 | 按角色分类；不把整个目录改为 connectors |
| F07 | 每类调用方一种凭据、Connector 全部经过 API | 部分成立 | 按主体隔离，不用共享类密钥；内置进程内端口无需强制 HTTP |
| F08 | 新来源只加目录与 fixtures，其他零改动 | 部分成立 | 限于既有公共语义；允许 composition/注册/依赖变更；新语义要改合同 |
| F09 | InputWriter capabilities 含 enqueue/promote | 部分成立 | 排队与调序归网关，原生写能力归 connector，最终 UI 动作由网关组合 |
| F10 | Android display 位于同 app flavor，应立即独立 module | 部分成立 | 当前目录属实；先按目标分依赖，发布/复用需要成立后才拆 module |
| F11 | mac-* 可直接搬为独立普通设备 App | 部分成立 | 需先处理共享 callback secret；应用、通知会话和系统适配仍分职责 |
| F12 | build-device 320 MB、artifacts 2 GB；无根 LICENSE/CONTRIBUTING/.github | 确认 | 本轮只读命令确认；大小是当时快照，不是清理授权 |
| F13 | build-device 是放错目录；制品/备份/数据应统一迁移 | 未验证 | 缺少生产者/引用/恢复全量依据；不纳入首轮，绝不删除或顺手迁移 |
| F14 | 全平台归属和 Mac/Windows 空档 | 部分成立 | 用已定位/待登记表达；官方 Kit、维护责任和 OS 能力不能相互推断 |
| F15 | 现行三个协议版本轴应保留 | 确认 | §4.1 明示 HTTP、握手、schema，另记录包和产品版本 |
| F16 | 前五 PR 顺序和六个待决项均不阻塞 A–C | 部分成立 | 合同/独立消费提前；Mac 普通分发受凭据迁移限制；第二真实来源影响控制验收。许可不阻塞本地候选，但阻塞正式公开发行 |

Fable 专项 16 项：确认 5、部分成立 8、证伪 2、未验证 1。两项证伪均有当前测试源码反例。它的设备矩阵、路径说明与贡献步骤有价值；上述修订主要消除过宽承诺和不必要搬迁，未新增一套框架。

当前反例入口：[Apple GoldenTests](../../surfaces/mobile/apple/Tests/OctoCoreTests/GoldenTests.swift)、[Android GoldenTest](../../surfaces/mobile/android/core/src/test/java/org/octoooo/r6/GoldenTest.kt)、[r6 HTTP/WS 测试](../../tests/r6-contract.test.ts)、[AgentInput 测试](../../tests/agent-input.test.ts)、[Mac Surface](../../src/adapters/mac-surface.ts)、[Mac Notifier](../../src/adapters/mac-notifier.ts)。测试存在及内容已经读取，本轮不把它们记为运行通过。

### 12.2 首轮如何实施

推荐在新会话执行 **P0＋P1**，以“合同可打包、外部消费者可验证”为首个完整交付边界。它不依赖先修改当前正在做可靠性收敛的 `agent-input.ts`。不要将整个 P0–P8 一次性交给单次无边界重构，也不要停在只建文件夹/写接口。

新会话按 [首轮实施交接](2026-09-22-architecture-consolidated-final-IMPL-PROMPT.md) 完成两个连续阶段：

1. 固定当前基线、合同权威和测试入口；用隔离候选保留主仓并行工作。
2. 交付合同包、可仓外使用的行为向量/验证器、浏览器及 C host 最小消费者和相关完整门禁。

中途独立 review 检查点为 0；完成有限范围后停止实施线，交付实际 diff、检查结果和下一阶段前置条件。本次未启动新的会话、Agent 或实施调用。P2 衔接可靠性候选后再开始，P4 为独立缺陷修复，其他工作按 §10 的条件推进。未确认的设备、许可和真实非 Codex 账号不拿猜测填补。

模型建议：首轮使用 **GPT-6 Astra，High 推理**。当前宿主列有该模型与该档位；官方文档将 Astra 定位为适合软件工程与多步骤工作流。选择 High 是针对本项目“兼容边界＋真实打包验证”的工程建议，未做本项目不同模型的效果/成本对比，不声称优于 Fable 的实测结果。[OpenAI 模型指南](https://developers.openai.com/api/docs/guides/latest-model)

后续进入 P2/P4 时可继续用同模型；复杂性本身不触发多 Agent 或监督交付。若以后明确选择独立 review，按当时有效工作流配置安排，本稿不预授权外派。
