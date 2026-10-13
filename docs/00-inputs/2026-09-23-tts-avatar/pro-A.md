# Anyvia 全端可选 TTS 与用户自制虚拟形象
## 独立评审与可实施修订终稿

**评审日期：2026-09-22。结论：有条件采纳。**  
**远端审查基线：`Octo-o-o-o/Octoooo@251f7134dd29623b29090979e996958b108d069f`。**  
**交付性质：设计裁决与开发实施规格，不是功能完成报告，不是法律意见。**

原方案的产品方向成立：语音和形象独立、默认关闭；网关负责提供商接入；用户可以接入已运行的服务；轻量 2D 与正式 Cubism 分开。不过，它还不能原样进入全端施工。需要先补齐内容外发授权、真实业务对象引用、跨设备播放的不确定性处理、受限入口媒体传输和角色资产隔离，并更正远端与本地候选的混用。

**推荐发布主线：现有管理面增量扩展 → 授权短回复 TTS → Web / GM800 验证 → 原生平台分批接入；轻量角色与平台接入并行。正式 Cubism 单独经过权利方许可与平台验证；AI 制作仅作为可选进阶工作流。** 不以 Astra、StandRig、某个云服务或完整架构重组为基础功能的前置条件。

---

## 阅读导航

- A：裁决与证据边界。
- B：带源码定位的发现与原方案逐项裁决。
- C：完整前端与入口矩阵。
- D：外部研究、TTS 与角色制作选型、许可裁决。
- E：融合修订后的实施规格。
- F：开发工作包、测试、性能与回滚。
- G：待确认事项、阻塞关系、来源清单。

## A. 裁决、基线与证据边界

### A1. 五类证据不能混写

| 标记 | 本文含义 | 可以据此声称什么 |
|---|---|---|
| `R` 远端事实 | 本次通过已连接 GitHub 读取的指定提交源码或仓库文件 | 文件存在、具体代码行为、仓库记录的历史事实；历史验收仍须注明时间 |
| `L` 作者本地报告 | 用户附件提供的未提交候选及本地观察 | 作者报告存在，不能说已进入远端或本次已验证 |
| `V` 外部原始材料 | 官方文档、作者仓库、发布记录、公开问题报告 | 文档支持的功能、公开限制及报告；演示或 issue 不代表普遍质量 |
| `D` 本文设计判断 | 基于上述证据提出的裁决、合同和实现方式 | 待开发、待验证；不是已有功能 |
| `U` 未验证 / unavailable | 文件未读到、平台未跑、账号或许可未确认 | 明确缺口，不补造版本、源码行号或通过结果 |

本次按“先审查源码，再对照附件，再研究外部实现”的顺序进行。检查了网关身份、对象授权、设备入口与 relay、助手和项目控制对象、Web 设置入口、Apple / Android 数据模型、鸿蒙凭据存储、Linux 音频及固件 / 实验 / 外仓引用等关键路径。**不是逐行审计全仓，也没有重新运行全仓测试、真实 TTS、Cubism Editor、研究模型或真机。** 下文未把旧截图、编译结果、作者自报端到端测试混作本次实测。

### A2. 远端与作者基线对账

| 项目 | 本次读取结果 | 影响 |
|---|---|---|
| 远端 `main` | `251f7134dd29623b29090979e996958b108d069f` | 与附件的本机 HEAD 相同，但不包含未提交工作树这一结论不能反推 |
| 该提交时间 | `2026-09-22T06:32:10Z`；北京时间 2026-09-22 14:32:10 | 固定源码评审时点，后续实现前重新对账 |
| 提交说明 | 修复本机完整门禁：eslint 排除本地 artifacts、端点绑定测试避免全量并行卡在 10 秒 | 不能继续把 09-20 文档里的 lint 失败当作当前结论；提交说明也不等于本次测试通过 |
| `feat/optional-management-console` | `19dc6be7a1c153c38d9b424ef14dd5b3e7b89d28` | 与旧会话要求的分支一致，但本次以最新 main 为基线 |
| 两者 compare | main ahead 5，behind 0；merge base 为 `19dc6be…` | 可选管理面分支是已包含的祖先，不需先再合并一遍 |
| `codex/ai-monitor-r8-integration` | `b5cc797ad19c56aadd18603c99793c96e3eba1ae` | 原生整合记录存在，不能因此声称全部设备实测通过 |
| 其他可见分支 | `codex/watch-lite-prototype`、`feat/contract-1.1.0`、`feat/tab5-firmware` | 分支存在不等于当前维护 / 部署渠道 |

来源：[R01]、[R02]、[R03]。此处只记录读取时的快照，不承诺之后远端不会变化。

### A3. 必须保留的 unavailable 清单

| 文件 / 证据 | 状态 | 正确处理 |
|---|---|---|
| `surfaces/linux/display/src/audio/SpeechOutput.h` | 在锁定提交读取返回 404；Linux `audio/` 树也未列出 | 原方案“GM800 直接请求豆包”的实现属于 `L`；没有可引用的远端行号 |
| `docs/review/2026-09-22-architecture-consolidated-final.md` | 在锁定提交读取返回 404 | 不引用其 §5/9/10 为已实施架构；本文只保留可独立论证的解耦原则 |
| 根 `AGENTS.md` | 在锁定提交读取返回 404 | 不虚构额外执行规则；已读取的 package、合同、平台与评审记录中的门禁继续保留 |
| 作者未提交工作树、当前部署配置、设备上的云凭据 | 本次不可读取，也未索取 | GM800 切换前需由开发者在原环境做差异与行为对账，不把秘密复制进报告 |
| Aindle / Q10 / 微雪圆屏的当前外仓提交 | 本次主仓材料只有引用、部分本地路径和旧基线 | 外仓代码与当前构建状态标 `U`；不猜 URL，不宣布外仓不存在 |
| 官方 Editor 外部应用集成说明页 | 本次该页面读取失败；桥接作者材料可读 | 5.4 alpha2 / External API 1.1.0 的覆盖先按作者报告，正式集成前需以可获得的官方 SDK/API 文档复核 |

### A4. 最重要的三项裁决

**第一，保留“呈现能力”，拒绝把它变成新的 Agent 权限层。** TTS 只处理当前设备已获授权的内容投影；开口说话、播放完成、角色点头，都不能形成审批、已读、副作用或对 Agent 的继续执行。

**第二，首发承诺应该是“用户能做出自己可用的角色”，不是“自动生产专业 Live2D”。** 一个可信的图片导入、闭眼 / 张嘴变体、预览和低配发布流程，比把研究拆层、实验绑定、alpha Editor API 串起来后宣称全自动，更符合普通用户成功率。

**第三，全端统一的是语义、授权和状态，不是相同运行时和相同特效。** 电子墨水、手表、MCU、Qt LinuxFB 必须能合法选择静态、手动播放或不支持。能力声明不能提升权限，静态降级也不代表任意端可以获得完整模型资源。

## B. 发现清单与逐项裁决

### B1. 源码定位约定

以下 `file:line` 均指固定提交 `251f7134dd29623b29090979e996958b108d069f` 的源码行，而不是 GitHub 连接器返回 JSON 的包装行号。对只完成区间阅读的文件使用已读区间；未精确获取行号处明确注明。`D` 发现是原方案在实施时的风险，不是声称未实现功能已经产生了生产漏洞。

### B2. P0 / P1 / P2 清单

| ID / 级别 | 类型与源码证据 | 触发条件与用户后果 | 修订要求 |
|---|---|---|---|
| F01 / **P0** | `D`；`src/presentation.ts:1–35`、`src/authorization.ts:1–210` [R08][R09] | 仅凭设备能读消息就把正文送往云 TTS；将私密任务内容交给未获同意的第三方 | 增加 profile 使用许可和外发策略；先做对象鉴权及呈现脱敏，再选择允许的提供商。HITL 默认固定非私密句子 |
| F02 / **P0** | `D`；`src/device-ingress.ts:18–29`、`src/device-relay.ts` 已读全文 [R10][R11] | 把新接口做成任意 URL / 任意文本合成代理，或为播放开放 owner 路由；弱端获得更大网络或管理权限 | endpoint 仅 owner 登记；设备仅选获授权 profile；新增精确白名单、来源 / 设备 token 混用反例和资源鉴权，不放开通用代理 |
| F03 / **P0** | `D`；`src/agent-input.ts:40–100` 的持久化与 unknown 思路可复用 [R07] | 旧设备拿到整段音频后失联，网关把租约转给另一设备；双播、隐私泄露或重启补播 | 自动播报采用“至多一次启动”优先；消费记录、fencing、有限播放许可、未知结果不自动转移。不能承诺分区下严格恰好一次听见 |
| F04 / **P0（仅正式 Cubism 发布）** | `V+D`；没有可标的本仓实现行号；官方许可 [E10][E11] | 将“个人 / 小企业免费”“用户自己导入模型”理解为可直接发行 | 用户可导入无限模型与官方 Expandable 描述高度相关，发布前取得权利方书面分类及条件；不阻塞自主轻量角色 |
| F05 / **P1** | `R`；Android `AssistantMessages.kt:30–35` 与 Apple `AssistantModels.swift:28–33` [R05][R06] | speech 缺省时 Android 返回完整 text，Apple 截到 300 UTF-8 bytes；接入 TTS 后出现跨端读量、成本和隐私差异 | 服务端提供受限 spoken 投影；Android 加同语义防御截断，跨语言共享边界 fixture。不是把 300 bytes 改成 300 字 |
| F06 / **P1** | `R+D`；`src/assistant.ts:66–93` 对比 `src/agent-input.ts:9–20,40–65` [R04][R07] | 按原案统一 `message_id` 写 job：助手轮次无此字段，项目控制却有真实 message；可能关联错对象或绕过项目 grant | 使用有类型的 `speech_ref`，分别解析助手回复、Agent 结果、attention。不要新建一套万能会话系统 |
| F07 / **P1** | `R+D`；`src/device-relay.ts` 的 HTTP 10 秒超时逻辑，具体定位以全文检索 `timeout` 为准 [R11] | 同步 TTS 请求经过 relay 等待全部合成，超时后用户重试；多次收费且无法判断首次是否完成 | 创建 job 立即 202；短轮询 / 现有同步机制取状态；上游长操作脱离入口请求，不全局提高 relay 超时 |
| F08 / **P1** | `R+L`；GM800 `SpeechOutput.h` unavailable；`MusicPlayer.cpp:1–180`、`MusicPlayer.h` [R15] | 把本地候选当 main 已有功能，直接替换音频模块；录音抢占、灭屏、音量、用户音乐暂停意图回归 | 先获取本地差异和行为基线，再增加独立 SpeechPlayback 与音频占用原因；旧新合成管线互斥 |
| F09 / **P1** | `D`；固件音频合同 [R12][R16] | 把“短回复完整缓冲”解读为所有 MCU 都将整段 PCM 放 RAM；播放挤占录音和 UI | 网关完整收齐产物，弱端以有界环形缓冲读取已完成资源。24kHz / 16bit / mono 为 48,000 bytes/s，30 秒约 1.44MB，另算解码和图像内存 |
| F10 / **P1** | `V+D`；豆包官方接口与官方示例 [E01][E02] | SSE / JSON base64 当原始 MP3；新旧鉴权混发；声线 resource 当通用 model；坏事件被忽略 | 固定 `doubao-v3-sse` 协议和鉴权代际，完整验证事件终态、音频与上限；文档字段优先并以真实 probe 关闭差异 |
| F11 / **P1** | `D`；`web/app.js:65–170` [R13] | 为 `<audio src>` 附加 token 查询串，或把长期音频缓存到 SW；资源可被分享或撤权后继续取用 | 鉴权 fetch + 有界 Blob / 原生鉴权下载；资源 no-store，缓存按设备与授权代际隔离，无长期 bearer URL |
| F12 / **P1** | `D`；新角色导入模块尚不存在，行号不适用 | 限 ZIP 大小不限制解压、总纹理像素、引用、模型解析；预览与 owner 管理页同权限 | 安全解包、解码预算、固定 runtime、预览隔离；模型包不能带 JS、网络引用或插件。内容 hash 不是可信作者证明 |
| F13 / **P1** | `V`；StandRig `docs/RUNTIME_COMPATIBILITY.md`，已读全文；本仓行号不适用 [E07] | 将 0.3.0 未来兼容策略套在 0.2.0；现有模型被“补字段”后冒充安全可用 | 0.2.0 只实验、固定运行时 / 模型 hash；未来字段不能手工注入来伪造保证；等待真实发布及对应回归 |
| F14 / **P1** | `V+D`；Cubism API Bridge README / 已公布边界 [E08] | 把 export 通知当导出命令，或把编辑会话提交当保存 cmo3；任务显示成功却没有可播放产物 | 以真实导出文件、完整包校验、目标 runtime 渲染为成功；人工绑定、保存、导出步骤必须显式显示 |
| F15 / **P1** | `D`；原方案默认关闭与试听流程 | 为了探测服务，进入设置即合成；关闭仍读取 secret、下载 runtime，或用另一云兜底 | 关闭状态不产生该功能的外发 / 大资源加载；“测试并试听”单独一次性授权；保存不测试；不静默换提供商 |
| F16 / **P1** | `V+D`；autoplay、Android audio focus、鸿蒙 `CredentialVault.ets:1–26` [E16][E17][R14] | 页面没获用户手势、Android 后台不能取得焦点、鸿蒙锁屏凭据不可用，却标自动播报可用 | 设置与当前就绪分开；首次解锁播放；后台默认抑制；来电 / 耳机路由变化本地停止，不自动改用扬声器 |
| F17 / **P2** | `R`；`docs/05-open-questions-and-next.md:6–32`、源码与管理面方案 [R17][R18] | 依据旧“本地候选”或旧失败测试反复建设已入 main 模块 | 复用 OWNER 管理面、SQLite 开关和授权代际；部署 / 真机状态另记，历史文档不冒充当前可用状态 |
| F18 / **P2** | `R`；鸿蒙 `CredentialVault.ets:1–26` [R14] | 继续按旧文档声称直接使用 HUKS 并照此设计新密钥库 | 当前为 AssetStoreKit，且 DEVICE_UNLOCKED / SYNC_NEVER；更新证据。设备凭据库不等于已存在网关 TTS 密钥库 |
| F19 / **P2** | `R`；`experiments/watch-lite/README.md`、`experiments/ipad2-monitor/README.md` [R19][R20] | 把实验画面 / 模拟器 / 官网资产纳入正式全端支持 | Demo、实验、历史实机、源码实现、签名构建、真实服务验收分栏登记；不能一个“支持”覆盖全部 |
| F20 / **P2** | `D`；原方案性能目标，尚无本次测量 | 直接对外承诺 200ms 取消、30fps 或任意自托管低延迟 | 区分本地停止、远端撤权传播、提供商停止计费；先测 p50/p95 与最坏资源，再定各 profile SLO |

### B3. 对原方案十二节的逐项处置

| 原节 | 裁决 | 融合后的改变 |
|---|---|---|
| §1 决策摘要 | 保留 | 两开关、用户已有服务、非统一渲染引擎；增加外发授权与分离发布许可 |
| §2 当前源码 | **需更正** | main SHA 可见；SpeechOutput / 架构终稿 unavailable；管理面已在 main；项目消息与助手回复分开 |
| §3 全端覆盖 | 扩充 | 单列 iOS Siri、watchOS 正式端 / watch-lite、两个 GM800、旧 iPad、Apple TV / 音箱未注册；明确外仓当前证据未知 |
| §4 设置归属 | 保留并收紧 | 首期可信 owner 管理入口；普通手机远程配置密钥不自动获得 owner 会话；存储开关 ≠ 当前可播放 |
| §5 拓扑与密钥 | 保留并具体化 | 分离 provider registry / device inventory；连接级 SSRF 校验；不自动冷启动下载模型；无静默兜底 |
| §6 播报合同 | **重点修订** | typed speech_ref、异步 202、内容投影授权、播放 fencing、unknown 与至多一次自动启动；弱端不用整段 RAM |
| §7 角色包 | 保留并加强 | 包大小之外增加总解码内存、运行时解析隔离、离线撤权边界与资产权利层级 |
| §8 用户制作 | 保留三路线，但顺序调整 | 首发本地轻量向导；合法标准模型导入单独许可门；AI 拆层 / 绑定不承担首发交付 |
| §9 调研裁决 | **更新** | Astra 当前官方工具可核验；StandRig 兼容政策未实施；Bridge 不具备完整导出；补官方分层插件与新工具反例 |
| §10 交付门 | 保留分阶段 | 小包可并行，不等待全仓重组；Cubism 法律 / 平台门不挡轻量与 TTS |
| §11 验收 | 加强 | 分区、计费未知、解码预算、云外发授权、旧设备和多账号换绑；门禁结果不虚报 |
| §12 待决 | 分拆阻塞 | 明确每个问题阻塞哪个包，不把全部研发一起冻结 |

## C. 完整前端与入口矩阵

### C1. 状态解释

“源码存在”不等于云 TTS 已播放，也不等于角色已运行。本次没有把任何一端标为新增 TTS / avatar 已验收。下表 runtime 是**推荐目标**，不是现有实现。正式状态登记沿用当前产品清单，并增加 `implementation_state / verification_evidence / presentation_capabilities`；不要另造一张无人维护的永久支持表。[R16][R17][R21][R23][R25]

| 产品 / 入口与真实路径 | 远端当前状态 | TTS 目标与播放实现 | 形象目标 / 降级 | 平台限制与缺失验收 |
|---|---|---|---|---|
| Web 桌面浏览器 / PWA：`web/` | 真实前端、设备身份与 OWNER 管理入口；本次未确认完整 PWA 安装 / 离线能力 | 鉴权 fetch，HTML media / Web Audio；不安装桌面框架 | sprite-v1；许可通过后固定 Cubism Web runtime；失败 poster | Safari / Firefox / Chromium 手势、后台、Blob 取消、WebGL context lost、SW 不缓存敏感资源 |
| Web 手机 / 平板：同 `web/` | 与原生是不同入口 | 手动首次解锁；前台自动回复；锁屏默认不补播 | 同格式、较小贴图；reduced motion 静态 | 移动浏览器与桌面浏览器分开真机验收，不能借桌面结果报绿 |
| iPhone 原生：`surfaces/mobile/apple/` | OctoCore、AssistantModels、原生工程已入仓；历史 Siri 证据不是本次 TTS | AVFoundation 播放；audio session / 路由 / 中断适配 | 轻量原生；Cubism Native 与受控 WKWebView 小样比较 | 配对更换、来电、耳机拔出、后台恢复、签名和真机；不把模拟器当麦克风 / 扬声器证据 |
| iPad 原生：同 Apple 工程 | 与 iPhone 共享模型，不代表同布局 / 生命周期都验证 | 同 Apple audio adapter，单独场景测试 | 轻量原生；支持的正式 Cubism 档 | 分屏 / Stage Manager / 横竖屏 / 音频路由与遮挡单测、实机 |
| Siri / Shortcuts：Apple App Intents 相关入口 | `channel` 与 `speech` 合同已存在；历史 iPhone Air 查询跑通 | **优先由系统完成该渠道对话输出，Anyvia 不再同时自动合成一遍**；应用内播放另需明确交接 | 不是自有角色画布；展示系统允许的结果 | 防止 Siri 和 App 双播；系统 TTS 是既有渠道行为，不是首期新增自托管模式 |
| Android 手机 / 平板：`surfaces/mobile/android/` companion，`core/.../AssistantMessages.kt` | 原生壳 / 共享模型存在；fallback 与 Apple 不一致 | 原生播放器 / AudioTrack 或平台媒体封装；明确 audio focus | Canvas / 原生 sprite；Cubism **Java、Native、受控 WebView** 三种小样比较 [E31] | Android 12+、target API 35+ 前台焦点约束、无 GMS、蓝牙 / 来电 / 进程回收；先修 300 bytes |
| BOOX：Android companion 的 e-ink profile | 仓库平台表涵盖该使用方式；非独立已验收角色产品 | 手动短播放，设备实际扬声器 / 耳机通过后开放 | 默认 poster / 文字，不连续嘴型；低频更新须 opt-in | 残影、全刷、触摸、声音硬件、Android 厂商后台行为未测 |
| Android GM800：Android `display`，包 `org.octoooo.r6.display` | 独立 ambient / fixed / weak 身份与 UI，不是 companion | 原生播放、公用空间固定提醒；profile 单独授权 | 轻量优先；Cubism 必须有 GPU / 预算证据 | BOOT/HOME/常亮只在本壳；音量、录音、灭屏、系统设置不回归；不接 FCM 的限制保留 |
| Linux GM800：`surfaces/linux/display/` | Qt / LinuxFB、ALSA capture、MusicPlayer、GatewaySession 等源码存在；SpeechOutput 候选不可读 | 网关合成 + 独立本地播放端口；保留 ALSA、音量和音乐意图 | 软件帧缓冲先静态 / 少量 sprite；不加载 Cubism Web | Linux ARM64 Core 目录存在实验标记 [E09]，且当前 LinuxFB 路径没有可直接复用的 GL 上下文；独立图形小样后再考虑，不能先换显示栈 |
| HarmonyOS 手机 / 平板：`surfaces/mobile/harmonyos/entry/src/main/ets/` | ArkUI、AssetStoreKit CredentialVault、SurfaceClient；原生工程与历史构建记录 | ArkTS 原生音频适配；首次前台短播放 | 原生 sprite；ArkWeb/WebGL/Cubism 为待验证候选 | 按真实 SDK/API Level 验证音频中断、锁屏凭据、HAP 签名；Android SDK 不代表 HarmonyOS 可用 |
| macOS 通知：`src/adapters/mac-surface.ts` | 真实通知工具，不是完整 macOS 图形 App | 初期保持通知语义；语音通过已配对 Web；后续本地声音需独立选择 | 无窗口渲染；角色走 Web | 不把 terminal notifier 改为默认朗读敏感标题，不借 callback secret 访问音频 |
| macOS 独立桌面 / Linux 通用桌面 | 本次主仓未定位其他完整独立窗口工程；不能否认外仓存在 | 先由 Web 覆盖；原生工程登记后接同合同 | Web / 可选原生，未登记先不宣称 | 待工程路径、维护者、制品和平台验收；GM800 Qt 不是通用桌面程序已交付 |
| Windows 原生 / 浏览器 | 浏览器可作为目标；主仓未定位独立原生桌面工程 | Web 先行；不为 TTS 单独新建 Electron / Tauri 壳 | Web sprite / WebGL；原生 pending | Windows 是 Agent 宿主或库存设备不等于已有客户端；实际浏览器 / 音频路由仍需测 |
| Apple Watch 正式端：Apple 工程内 watch target | 与 watch-lite 实验不同；历史平台边界为受限读取 | 默认无自动播放，手动且硬件 / 系统允许后开放；保留触觉提醒 | poster / 简单状态，不连续动画 | watchOS 后台、腕上状态、蜂窝 / 蓝牙、手机伴随解绑、扬声器许可与真机耗电 |
| Wear OS：Android wear 目标 | 原生模块存在，不能拿手机运行结果代替 | 默认无自动播放；手动短播放经验证开放 | 静态或极简状态 | 独立 identity / token、伴机不等于授权；表型扬声器、焦点和后台需实机 |
| 华为 GT3：`surfaces/HuaWei_GT3/` + `.../model/GT3Bridge.ets` | Lite 与伴机弱 child grant；官方 SDK / 签名 / 音频能力证据未闭合 | 首期 **unsupported**，伴机只管理获授权选择 | Lite 静态 / 状态；完整 Cubism unsupported | 不把 Harmony 手机等同手表；父设备撤权 / 过期清屏 / 子权限不得提升 |
| Tab5：`firmware/tab5/`、`firmware/shared/octo_assistant/` | P4+C6、LVGL、触摸 / 音频 / SD 媒体；有历史设备记录 | 已完成文件的有界 PCM/支持编码读取，录音优先 | 小图 sprite / poster；不运行 Cubism Web | PSRAM、解码峰值、30 秒播放与 PTT / UI 并发、断流和重启 |
| AI Passport：`firmware/ai-passport/` | C3、240×320、三按键；实际音频协议与历史刷写记录 | capability 增量协商；小缓冲输出仅在真实音频链验证后启用 | 静态或少帧，输入任务优先 | 可用堆与解码能力不能由“有麦克风”推导；音频输出 / 录音互斥、旧 r6 回退 |
| 微雪圆屏：外部 Round Agent Monitor | 主仓明确引用外仓 / 旧本地 `150ffae`；USB/LAN 画面、PTT 和 Claude 问题回程有历史说明 | 在原 bridge 适配，独立设备授权；不下发云密钥 | bridge 生成 / 发送小帧或静态 | 外仓当前代码 `U`；保留圆屏466×466、USB恢复、真实问题回程，不降级成 test-inbox |
| Aindle / Kindle：外仓投影 | `/eink.html`、`/dash.png`、`/projection.json` 等合同 / 引用；当前外仓未读 | 未验证音频则 unsupported；引导伴机 | 静态 / 文字，租约过期清屏；不持续嘴型 | 电子墨水刷新、私有投影租约、分页、断网；主仓 observer 不等于终端实现全部入仓 |
| BlackBerry Q10：外仓 `ai-terminal` 引用 | QNX / HTTP(S) 与 weak profile 历史材料；当前外仓代码 `U` | 首期 unsupported，不能假定浏览器媒体和 TLS 足够 | 静态 / 文字 | 真机 TLS、证书、输出接口、清缓存，旧协议兼容 |
| `experiments/ipad2-monitor/` | **临时实验**，ES5、合成快照、15秒轮询；README 明确不接真实 Octoooo/Agent | 不接本期真实 TTS | 静态实验图；不加载现代 bundle | 不给真实 token，不进入正式支持总数；旧 Safari 前台内存 / 长稳目标非既成成绩 |
| `experiments/watch-lite/` | **W0 Demo**，合成 Aindle 数据与 WatchLite/WidgetKit，无真实凭据 | 不自动产品化 | 合成 demo 状态，与正式 watch target 分开 | W1/W2/W3 需另立范围；模拟器不是 Apple Watch S9 真机 |
| IM / ntfy / 通知渠道：`src/adapters/` 中对应入口 | 通知通道，不是统一图形客户端 | 首期发提示 / 跳转已配对端；渠道音频消息后续独立授权 | 头像 / 卡片不是嵌入 Live2D | 不自动把业务音频上传 IM；渠道存储、过期、撤回能力另审 |
| Apple TV、智能音箱、其他 ESP32 / 可穿戴型号 | 库存 / 规划引用，未确认正式前端工程 | 未注册 / unsupported，不隐含 AirPlay 或第三方音箱直连 | 无对应运行时承诺 | 先产品登记，再能力 / 身份 / 授权设计；不能从设备名称推导软件支持 |
| 官网、设计 HTML、设备 mock、截图与素材 | 展示 / 设计资产，非运行时产品 | 不接真实提供商 | 可展示演示形象，明确 synthetic | 不计入全端验收，不夹带生产凭据或真实模型正文 |

### C2. 平台决策优先级

先判断“是否允许该设备得到该内容”，再判断“是否启用该呈现能力”，最后才判断“硬件能否播放 / 动画”。例如 weak display 即便 GPU 足够，也不能因此朗读原本只能展示 summary 的详情；Watch 无自动播报不意味着可以由手机替它自动播放敏感内容。

## D. 外部研究与明确选型

### D1. 研究口径

所有链接访问日期为 **2026-09-22**。有明确日期 / 版本的单列；未能固定 release 日期或复现硬件的，写“版本待固定 / 未实测”，不以搜索片段、star 数或路线图判生产可用。工具自身代码许可证与权重、生成资产、依赖和产品发行许可分开审查。

### D2. Astra、图像工具、MCP 与本地制作

官方当前 Astra 模型页可读：文本输入 / 输出、图像输入；Responses 的工具能力表列出 image generation、computer use、MCP。图像生成指南当前提供 `gpt-image-2.5-sunburst` 与 `gpt-image-2.5-flare`，由 Image API 或主模型调用 image_generation 使用。因此不能说“Astra 不能辅助制作”，也不能说“只调用 Astra 就直接得到 moc3”。[E03][E04]

| 层次 | 可核验范围 | 在 Anyvia 中的边界 |
|---|---|---|
| 模型本体 | 推理、视觉理解、生成工具调用等官方能力 | 做角色规格、检查截图、解释错误、规划修正，不充当专有格式导出器 |
| 图像工具 | 实际生成 / 编辑位图；参考图、多轮编辑与输出参数 | 产出立绘或变体；一致性、透明边缘、左右遮挡和嘴型变体仍需逐图检查 |
| Computer use / 编辑器桥 | 需要可执行环境和相应工具 | 操作用户已经运行并授权的编辑器；不能把模型能力等同读取本机文件或控制当前桌面的权限 |
| 本地 MCP | 用户已经配置的本地客户端 / 服务，或可用的连接链路 | 不自动启动工具，不执行包内指令，不继承 Anyvia Agent 控制权限 |
| 官方 Secure MCP Tunnel | 官方已有私有 MCP 连接方案，要求运行的 tunnel-client、相应认证及网络可达性 | 可以作为进阶制作的**既有连接**候选；不是“云端自然能访问 localhost”，也不是任意 HTTP TTS 的透明隧道 |
| ChatGPT 产品 | 工具是否出现在当前产品、账户、工作区和运行环境中需实际检查 | API 模型页不证明每个 ChatGPT 用户都获本地编辑器控制权；本次未读取用户套餐 / 管理员策略，不对其额度、发布权限作承诺 |
| 开发者 API | 需该 API 项目的权限、可用模型和计费配置 | Anyvia 使用显式配置的开发者服务，不能把 ChatGPT 会话中的可用工具当成可嵌入第三方产品的免费后端 |

主模型 / 图像模型的精确别名属于可变配置，不写进 TTS 或头像播放合同。制作阶段记录模型标识、工具版本和输入 / 输出 hash，以便复核；API 对外文档的可用性不等于本次已经完成调用或获得成品。[E03][E04][E05]

### D3. 角色工具与制作路线对比

| 工具 / 可见版本与日期 | 输入 → 真实输出 | API / 平台 / 许可证 | 人工剩余工作、反例与成熟度 | 选型 |
|---|---|---|---|---|
| **自主 sprite-v1**：本文设计 | PNG/WebP、可选眼 / 嘴变体 → 有界 JSON + 位图帧 | 产品内纯本地制作；固定播放器，无 Cubism 依赖；美术资产另有权利 | 单图不会自动获得转头 / 网格 / 物理；必须如实叫轻量 2D | **首发主线**，成功率最可控，弱端成本最低 |
| **Cubism Editor + SDK** | 合规分层 PSD → 人工 rig / cmo3 → moc3、model3.json、纹理、motion/physics等 | 官方编辑器与 Web / Native / Java SDK 分别许可；正式版与 alpha API 分开 | 需要网格、变形器、参数、遮挡和物理检查；PSD 不是可播放模型 | **专业正式主线**，先许可和平台门，非全端强制 |
| **官方 Material Separation Photoshop Plugin**：官网当前版本号未固定 | 图层素材 → 分离、颜色 / 透明补全后的 PSD 材料 | Photoshop + Cubism PRO / 官方允许的试用条件；Windows / Apple Silicon Mac；未确认通用自动化 API | 是半自动素材工序，不是自动绑定导出；用户仍检查分层和遮挡 | 有 Photoshop 的专业用户优先比较，避免 CUDA 研究环境成为唯一入口 [E12] |
| **See-through V3**：仓库列 23 类身体部件；2026-04-14 发布训练代码 | 动漫立绘 → 层、mask / 深度与 PSD 工作流 | Python/CUDA 脚本；代码 Apache-2.0，权重 / 依赖逐项核；作者给出约 8–16GB 不同配置显存范围 | 部件分离不等于美术所需完整拓扑；补全、层级、坐标、细碎饰品仍需人工；作者明确非 image-to-Live2D | **进阶拆层候选**，不用作者 demo SLA 作为生产承诺 [E06] |
| **Qwen-Image-Layered**：论文 2025-12-18、权重 12-19，模型卡 Apache-2.0 | 图像 → 多 RGBA 图层；Diffusers pipeline | 模型 / 代码要固定版本；研究推理配置不等于已存在可用 HTTP API | 分层个数与身体语义未必对应；公开 #29 报告产品 / 背景分不开，#30 报告长时间推理；这是反例，不是整体失败率 | **通用分层备选**，需同素材 A/B，不替代 rig [E13][E14] |
| **StandRig 0.2.0**：当前 README 自称 early developer | 多图层 PSD → 自有 rig / `.srig` 等格式、浏览器 / 嵌入运行时 | Apache-2.0；MCP/HTTP；作者主要 Windows/Node 验证，跨端需另测 | 不创建 / 转换 / 播放 moc3/cmo3；兼容策略目标 0.3.0 **尚未实施**；负目标 Blend Shape 缺陷修订提示模型语义迁移风险 | **实验候选**，`standrig-experimental` 独立，不能成为首发兼容承诺 [E07] |
| **Cubism API Bridge**：作者目标 Editor 5.4 alpha2 / External API 1.1.0 | 编辑器文档与参数请求 → 部分查询 / 修改 / 事务结果 | 非官方 MIT 桥；HTTP/Python，需用户已运行 Editor；StandRig 内桥接范围更窄 | 不覆盖 ArtMesh 顶点 / topology、完整 warp 编辑或任意保存 / 导出启动；export 通知不是导出命令 | **局部自动化辅助**，人工导出仍在流程内，不做“无人一键 moc3” [E08] |
| **PNGAL `ui-ver0.45.01e`**：访问日版本 | PNG/PSD → 表情变体、PSD、视频、spritesheet+JSON | Apache-2.0 主代码；Windows x64/NVIDIA、模型与依赖另核；安装流程会准备大量环境 / 模型 | README 表明不是实时麦克风 / 摄像头驱动；有用的是离线帧产物；并未验证端到端质量或正式安装制品 | **轻量帧外部制作备选**；Anyvia 只导入已生成素材，不调用自动安装 [E18] |
| **Anime2.5DRig**：访问日 main，未锁 release | 分层 PSD → 浏览器形变预览、姿态 PNG / 轻量 PSD / 设置 JSON | MIT 主代码、浏览器；需模型图层满足约定 | 设置 JSON **不包含纹理**；需要原 PSD；文档记录颈部 / 上衣等层切分导致撕裂，自动绑定非通用 | 可作为姿态素材工具，不直接成为正式跨端角色格式 [E19] |
| **StretchyStudio**：访问日 main，未锁 release | PSD/PNG/项目 → 自有编辑项目、作者声称的 Spine JSON 导出 | MIT 主代码、浏览器；导出格式和目标 runtime 许可另核 | 无本次实际 Spine 导出 / 重载一致性证据；作者营销速度不等于用户可用率 | 不进首发依赖；真实导出验收通过后再评估 [E20] |
| **Inochi2D**：访问日 SDK，未锁发行版本 | 自有 puppet 模型 → 分层网格 2D 播放 | SDK BSD-2-Clause，D / C FFI；编辑器、资产、硬件另核 | 不是 Cubism 二进制兼容；多端集成 / 制作生态需另外承担 | Cubism 商业条件不可接受时的架构备选，不是低成本直接替换 [E21] |

**淘汰的不是创新工具，而是不成立的交付假设。** See-through / Qwen 解的是图层问题，StandRig 解自己的建模与运行时问题，Bridge 解编辑器的一部分控制问题。三者串联不自动补齐模型拓扑、标准导出、发布许可和弱端播放器。

### D4. 为什么不推荐“AI 全自动制作”为主线

一张角色图里被头发挡住的耳朵、张嘴后的口腔、转头后的轮廓，本身不在输入里；拆层模型需要生成 / 推断，绑定工具还需决定变形范围。这些阶段的错误会累积。最终“能动”与“自然、不穿帮、可修改、可分发”是不同验收。

建议把一致性工作收敛为：固定画布、锚点、视角、线条与色板；由同一参考图局部编辑产生眼 / 嘴变体；只允许用户接受后的变体进入包。不要每种状态重新生成整张立绘。AI 重试只能写新的候选版本，不能覆盖已经人工修正的层或 rig。

普通用户首发不必经历 PSD：直接上传图片做轻量形象。专业用户的 PSD、cmo3、moc3 分别保留在“制作源 / 编辑工程 / 播放产物”三个层次，而不是互相替代。

### D5. TTS 选择与真实接口

**首发适配器只做两个协议家族：豆包 V3 SSE 与有明确字段子集的 OpenAI Speech Binary。** 不是只支持两家供应商；兼容适配器可以接用户已有服务，但每个服务要有实际验收版本。现有设备 `Provider` 盘点不承担 TTS 的提供商发现。

#### 豆包首个预设

预设 `speaker = zh_female_vv_uranus_bigtts`，`resource = seed-tts-2.0`。这来自官方样例和接口材料；账号资源开通 / 声线授权仍要实际试听确认。预设不是用户已开通服务的证明。[E01][E02]

- 明确选择新版 `X-Api-Key`，或按已有账号走旧版 `X-Api-App-Id + X-Api-Access-Key`；均使用对应 `X-Api-Resource-Id`。适配器配置记录 `auth_scheme`，不在失败后盲试两套鉴权。
- SSE 地址为 `https://openspeech.bytedance.com/api/v3/tts/unidirectional/sse`。HTTP chunked 与 WebSocket 接口是其他协议，不能混用解析器。
- 配置区分 `resource_id` 与真正的模型参数。首个标准声线不凭空填通用 `model` 字段；文本、speaker 与 `audio_params` 按该接口版本映射。
- 接收事件中的 base64 音频，校验错误码 / 完成状态 / 累积大小。HTTP 200 并不等于合成成功；不能忽略所有坏 JSON 后仍标 ready。
- 首选提供商 PCM 产物，网关校验后封装一次 WAV；直接使用支持的 MP3 也可以。不要把多个带 WAV header 的分块直接拼成“合法 WAV”。
- `speech_rate` 是提供商自己的范围和单位；适配器做转换与校验。字幕 / 时间信息不等于 viseme；首期不依赖这些扩展。

官方样例是参考，不是生产安全规范。例如响应收集必须补有界缓冲、取消、业务错误与计费未知；样例和接口文档的字段层级出现差异时不能盲拷，需以版本化合同与真实 probe 关闭。

#### OpenAI-compatible Speech 适配器

固定输入子集：`model / input / voice / response_format`，`speed` 仅在服务确认支持时启用；`instructions / stream_format / 时间戳 / 声音克隆` 都是分别协商的扩展。默认仅处理二进制音频响应，不把一个“兼容 OpenAI”标签理解为支持所有 OpenAI 音频能力。[E22]

| 用户已经运行的服务 | 可用价值与核验状态 | 推荐接入方式 / 限制 |
|---|---|---|
| **Kokoro-FastAPI** | 公开 releases 可见 `v0.9.0`，包含断开连接后关闭 writer/generator 的修正；这说明取消应纳入兼容验收，而不能只测成功请求 | 作为首个兼容样本候选，固定实际 tag / image digest；代码、Kokoro 模型、所选 voice 许可证分开核。中文姓名 / 英文缩写 / 数字现场测试后才谈质量优选 [E23] |
| **Speaches** | OpenAI-compatible 服务端，支持多模型 / 语音服务；主代码 MIT 不覆盖所有引擎和 voice | 已运行实例可以接；禁止向导触发模型下载 / 安装。模型不存在时显示“服务存在但模型未就绪”，不自动调用管理端点 [E24] |
| **Qwen3-TTS** | 作者 2026-01-22 发布系列，包含流式与不同规模 / 定制方向；官方模型仓库不等于每个现有服务都有同一 HTTP 协议 | 用户已有包装 API 且满足固定 speech 子集才接兼容适配器，否则另列专用 adapter；不为接入而部署模型，不默认允许克隆他人声音 [E25] |
| **OpenAI 官方 Speech API** | 官方 `/v1/audio/speech`、二进制格式与 PCM 24k/16bit 等定义明确 | 可作为兼容基准或用户另选云 profile；不做豆包失败时的静默兜底；账户权限 / 计费单独配置 [E22] |
| 其他自托管服务 | 只有“兼容”标签，尚无版本 / schema / 真实探测 | 进入 custom-compatible 待验证状态，不先标支持；不用万能脚本 / 任意请求模板补齐 |

未进行同机、同文本、同采样率实测，所以本文不宣称某个本地模型在中文音质、速度或内存上“当前最优”。这里选择的是可维护的接入边界，而不是替用户强行更换已有引擎。

#### Discovery 应如何实现

内置静态 registry 保存适配器版本、鉴权方式、格式、字段限制及经验证的声线预设。服务提供 voice / model list 时只请求已登记的固定路径，解析白名单字段；没有 list API 就允许用户输入声线 ID，并显示“未验证”。`/v1/models` 不能自动推导出可用 voice、情绪或精确口型。

探测分为：离线配置校验、用户主动的只读服务能力检查、明确的一次固定句子试听。前两项也不得调用会自动安装模型的管理接口；第三项提示可能产生费用。未知费用显示未知，连接成功与合成成功分别显示。

### D6. 浏览器与本地 API 拓扑

首期不做前端直连提供商：浏览器 → Anyvia 网关 → 已登记 API。上游 server-to-server 请求不受浏览器 CORS 限制，但浏览器访问网关这一跳仍需处理 HTTPS、origin、身份与平台限制。

云网关上的 `127.0.0.1` 指云主机，不是用户手机或 Mac。云网关访问家中 API 必须有用户已具备且明确授权的安全连接；没有这条链路时应提示“执行位置无法到达”，不能不断提示改 API key。官方 Secure MCP Tunnel 可以用于符合其协议的既有 MCP 制作工具，不自动解决任意 TTS HTTP 服务拓扑。[E05]

不能笼统写“HTTPS 网页永远不能访问 HTTP 私网”，也不能写“设置 CORS 就都能访问”。Chrome 官方 LNA 文章有 2025-09-29 更新，写明 Chrome 142 的权限发布安排，并定义部分私网请求的 mixed-content 豁免；它不代表 Safari / Firefox 或所有传输已相同行为。实际浏览器矩阵应独立测试，不使用仍标未来的段落当已实现能力。[E15]

### D7. Live2D 许可必须拆为五层

| 层 | 权利方材料 | 对本项目的裁决 |
|---|---|---|
| **Cubism Core / MotionSync Core** | Live2D Proprietary Software License Agreement，读取版本 2.1 / 2025-02-03 [E26] | 二进制核心不是普通 MIT 依赖；使用 / 再分发按其条件与应用发布许可核验 |
| **Framework / 样例代码** | Live2D Open Software License Agreement [E27] | 源码可见不代表 Apache/MIT，也不覆盖 Core、模型、美术与应用发行许可 |
| **Cubism Editor** | Editor Software License Agreement、FREE/PRO与插件条件 [E28][E12] | 拥有 PRO 席位不是获得 Anyvia 的 SDK 发行许可；编辑器自动化还要核实版本、席位和外部 API 范围 |
| **第三方模型 / 用户图片** | 原作者合同 / 授权书；每个包登记作者、来源、允许用途 | 用户能导入不等于有权公开分享、商业使用或发给云端生成工具；manifest 声明不是权利鉴定 |
| **官方示例角色 / 免费素材** | Sample Data Terms 与 Free Material EULA [E29][E30] | 示例素材需要逐个角色适用条款，不默认作为 Anyvia 可编辑模板 / 市场素材再分发 |

官方 Expandable 页面明确要求此类应用发布前审查与特别协议，并说明通常享有豁免的一般用户 / 小企业也在适用范围内。关键原文是：

> “every Expandable Application needs to be reviewed for approval and enter into a special Publication License Agreement”

Anyvia 允许用户导入、替换无限角色，与该页面所举“通过增加文件产生不定数量模型”的模式高度接近。**这是需要权利方确认的适用性判断，不是本文自行作出的法律定论。** 应提交真实产品流程、开源 / 免费 / 企业版模式、云端存储和平台清单，请其确认分类、收费基数、各端范围及所需标识。不要把“完全免费”设计为规避方案；官方页面也对免费应用设置了审查条件。[E10][E11]

自主 sprite-v1 不使用 Cubism 代码、Core 或其受许可素材时，应按自己的代码与资产链路评估，不应把正式 Cubism 的集成审批强行设为整个轻量方案的前置门。角色美术、字体、音频、AI 服务条款仍需正常核对。

## E. 融合修订后的完整实施规格

> 本节全部为 `D`：建议实施的合同与行为，不是当前仓库已有 API。字段与路径进入合同评审后再落 schema。以下示例不能代替运行时校验、错误合同和负向 fixture。

### E1. 范围与不做事项

本期新增独立 TTS / avatar 偏好、可信管理配置、两个提供商协议适配器、短回复播报作业、平台播放端口、轻量图片角色的导入 / 制作 / 预览 / 分发。正式 Cubism 与 AI 制作可以设计接口，但发行分别受门控。

明确不做：自动安装 / 启动 / 下载本地模型；替用户申请云账号；任意代码执行式 provider；摄像头驱动数字人；自动声音克隆；新建跨组织多租户；重写所有前端；为角色更换 GM800 显示系统；复制完整 Cubism Editor；为播报扩展原审批权限；把普通消息状态变化全部转成音频。

### E2. 最小架构与现有模块复用

```text
原业务层（保持）
  assistant.reply / assistant.action_result
  AgentInput 授权结果 / activity attention
                │
                ▼
内容引用解析 + 现有对象授权 + 当前呈现投影
                │
                ▼
呈现策略（设备同意、外发许可、profile许可、静音、有效期）
                │
                ▼
SpeechJob / 去重 / 原子预算预留 / 有限播放许可
                │
       ┌────────┴─────────┐
       ▼                  ▼
Doubao V3 adapter   OpenAI Speech adapter
       │                  │
       └────────┬─────────┘
                ▼
有界音频产物 + 内容校验 + 可选能量包络
                │ 设备鉴权 / 过期 / 撤权
                ▼
平台 PlaybackPort ──实际播放时钟──► AvatarPort
                │                         │
                └────关闭/中断即停─────────┘
```

现有 `src/presentation.ts` 继续负责业务内容呈现脱敏；不要再造一个相同名字、不同权限语义的渲染总管。`src/authorization.ts` 的对象绑定 / generation、`AgentInput` 的持久化未知结果处理、`device-ingress` / relay 的精确入口控制、现有 OWNER Web 都是可复用基础。[R07]—[R13]

建议先新增少量模块：`src/speech-profiles.ts`、`src/speech-jobs.ts`、`src/speech-policy.ts`、`src/tts/`、`src/avatar-pack.ts`。这些均为**拟新增路径**，不是已存在事实。若实施者发现远端已合入同职责候选，先合并职责，不能照本文再复制一套。

首版仍是一套 owner / 安装边界、一台逻辑网关、现有 SQLite。无需引入消息队列集群、跨区域锁、通用 Agent SDK、插件市场或全生态渲染框架。未来真正有多网关同时调度同一设备时再设计共享所有权，不能现在用本地 SQLite 假装已有跨网关一致性。

### E3. 两开关、四组合与实际就绪状态

| TTS | Avatar | 必须呈现的行为 |
|---|---|---|
| 关 | 关 | 文本主流程正常；不读取该功能的 provider secret、不合成、不加载角色大包 / Cubism runtime、没有角色常驻动画循环 |
| 开 | 关 | 仅符合策略的短音频；不加载头像资源，不要求摄像头或额外麦克风权限 |
| 关 | 开 | 显示轻量状态 / 静态角色；不请求 TTS、不凭空做 speaking 嘴型；真实输入状态不因此获得录音权限 |
| 开 | 开 | 音频与形象独立失败 / 降级；嘴型由实际播放驱动，形象错误不阻塞任务或音频 |

**“关闭时零外部调用”限定为本功能新增外发。** 不能宣称关闭角色就使 Anyvia 的原有 Agent、消息同步或用户其他工具都断网。进入设置、保存偏好、查看本地 capability 不产生合成 / 生成调用。用户在关闭状态主动点“本次试听 / 本次云生成”时，弹出一次性授权并单独记为 preview，不偷偷打开自动播报。

UI 同时显示：`configured`（配置存在）、`enabled`（用户选择开启）、`ready_now`（此时网络 / 权限 / 音频环境可用）、`reason`。例如开关已开但浏览器未解锁时显示“已设置，点按后可播放”，而不是谎报已听见。

新设备和重新配对身份默认两项关闭。既有 GM800 用户已明确启用的本地候选设置，迁移时只保留该设备的同意，不传播给其他设备。

### E4. 用户流程

#### 1. Owner 配置 TTS profile

可信管理入口打开“语音与形象 → 语音服务”。先选择“云服务”或“已运行的自托管 API”，展示**实际发出请求的网关位置**、目标主机和预计外发内容类型。用户选适配器，填 endpoint / 凭据 / 声线与该适配器支持的参数。

离线保存只验证格式。需要测试时用户点“测试连接并试听”：先说明固定非私密测试句子会发送到所选主机、可能收费；成功后显示网络、鉴权、资源、合成、播放各阶段结果。无 key 的自托管服务允许 `auth_scheme=none`，但仍受目标登记和网络策略约束。

后续选择允许哪些设备使用、可发送哪些类别内容、HITL 是否只读固定提示、静音时间和自动播报策略。保存 profile 不自动把任何设备开关置为开。

首期通过既有可信 owner Web / 本机管理路径配置。普通设备 Web 不能凭已配对 token 编辑密钥。将来手机远程管理如确有需求，应另外建立短时、可撤销且只含 `speech-profile:manage` 的管理授权；不把 owner 长期 token 下发给手机或弱屏，也不为此把 OWNER 路由加入设备 relay。

#### 2. 普通设备启用

设备设置显示 owner 已授予的 profile 名称、位置、可用性，不含 key、私密请求头或可编辑任意 URL。用户选择 profile 后主动试听，选择“仅语音提问后的回复 / 手动播放”，默认不自动朗读文本提问和历史列表。

HITL 提醒单独开关并指定一个通知端，默认不与所有已配对设备联动。安静时段用明确时区（IANA ID）和设备 / 安装边界策略，显示执行时区，不把某一台手机当前时区无提示地当作所有设备的时区。

#### 3. 自制轻量角色

上传有权使用的 PNG / WebP → 裁切并确定固定画布 / 锚点 → 选择仅静态或轻微呼吸 → 可选加入闭眼、闭嘴、半开嘴、张嘴变体 → 预览六状态与本地模拟嘴型 → 选择合适资源档 → 保存私有角色 → 逐设备启用。

预览嘴型可使用内置、权利明确的非私密测试音频，不必访问云。另点“用我的 TTS 试听”才产生明确请求。没有张嘴变体时显示静态或柔和状态高亮，不把整张图缩放包装成完整口型。

#### 4. 导入现成 Cubism

许可门通过后，导入标准包 → 无执行解包检查 → 引用和 Core 兼容检查 → 隔离预览 → 提出常见参数映射候选 → 用户验证极值 / 转头 / 眨眼 / physics → 生成 poster → 发布到获授权且支持的设备。缺少必要文件时明确拒绝，不偷偷安装转换器。

#### 5. AI 辅助制作

每个步骤单独显示输入、提供商 / 已运行工具、实际执行位置、外发范围、费用未知或估算、取消与已有产物。先让用户审定立绘，再拆层，再人工修正，再绑定，最后真实导出和播放。流程可在任一步导出中间文件退出，不要求用户一次完成全部。

### E5. 配置、凭据与所有权

建议对象拆分如下。公开对象中的 credential reference 也不必向普通设备暴露；只有服务器内部对象保存它。

```typescript
// 合同草案；不是现有源码。
type ProviderKind = 'doubao-v3-sse' | 'openai-speech-binary-v1';

type SpeechProfileServer = {
  id: string;
  installation_id: string;
  revision: number;
  adapter: ProviderKind;
  adapter_revision: string;
  endpoint_ref: string;
  credential_ref: string | null;
  auth_scheme: 'doubao-api-key' | 'doubao-legacy' | 'bearer' | 'none';
  settings: Record<string, unknown>; // 最终必须由 adapter 专用 schema 校验
  enabled: boolean;
  permitted_device_bindings: string[];
  permitted_content_classes: string[];
  external_processing_allowed: boolean;
};

type DevicePresentationPreferences = {
  revision: number;
  tts_enabled: boolean;
  avatar_enabled: boolean;
  profile_id: string | null;
  avatar_id: string | null;
  reply_policy: 'manual' | 'voice-origin-only';
  attention_policy: 'off' | 'generic';
  quiet_hours: { timezone: string; start: string; end: string } | null;
};
```

存储层优先使用**网关主机**已有的 OS 安全存储。Apple / Android / Harmony 的设备身份库是客户端 token 的库，不能因为客户端存在 Keychain / Keystore / AssetStoreKit 就宣布 Linux 网关已经有 TTS 凭据库。

无可用 OS 密钥库时可以落独立权限受限 secret 文件：父目录受限、文件 0600、拒绝符号链接和不安全 owner、原子更新、错误不输出内容。必须明示这是权限保护，不称为加密。普通 SQLite / 设置导出只存引用。

云网关保存用户 key，意味着该受信网关在合成时能使用甚至接触明文；磁盘加密不改变这一事实。向导须展示凭据保管方。用户不接受时选择自己的本地网关 / 已有受信服务，不谎称“云网关零知识代理”。

默认日志、备份、配置导出不带 key 和合成正文；诊断只保留脱敏 endpoint 标识、adapter、请求阶段、错误类别、耗时、字节和未知费用。显式备份 secrets 是独立 owner 行为，应有独立保护和保留策略，不能为了“回滚”永久留多个失效明文 key。

### E6. 授权计算：增加外发决策，但不另造业务权限

每次生成的有效许可为下列条件的交集：

```text
有效设备身份 / 当前 binding
∩ 原业务对象读取权限（按真实对象类型）
∩ 该设备现行 presentation tier / sensitivity 投影
∩ profile 使用授权
∩ 该内容类别允许交给此提供商处理
∩ 该设备播报同意 / 本次显式试听许可
∩ 当前偏好、时段、轮次与有效期
```

读取 `quota` 的助手回复不能无端要求 `activity` 写权限；反之 `activity:view` 不能读未授予的项目控制结果。`runtime_capability=can_play_audio` 只用于决定输出编码和 UI 是否可用。

HITL 固定短句采用“有一项需要你处理”。source_key / attention_epoch 只用于授权和去重，不拼接为公开正文。详情朗读属于未来独立 opt-in，仍要经过 weak/full 投影；工具参数、prompt、凭据不进入 TTS。不得把模型生成的“请确认”解释为本产品授权。

| 用户 / 系统动作 | 允许的副作用 | 明确禁止 |
|---|---|---|
| 点播放 / 自动播报 | 创建受限 SpeechJob、合成与播放 | 自动已读、自动确认、Agent approve / continue |
| 音频播完 / 角色点头 | 更新呈现状态、终止嘴型 | 发送 assistant.confirm 或工具审批 |
| 停止播报 / 关闭形象 | 停止本地呈现、取消对应语音作业 | 自动取消正在运行的 Agent 任务 |
| 用户开始录音 | 本地停止语音输出以免回灌；按原有录音行为处理输入 | TTS 模块替代既有录音 / 业务取消语义 |
| 原有确认按钮 | 完整执行原确认权限和当前 confirmation 校验 | 因为已经朗读过而省略权限 / 期限检查 |

### E7. 正确的业务对象引用

原方案 `message_id` 可以用于 AgentInput 的持久化消息，却不能直接套在当前 `AssistantReply` 上。新增的是一个统一**引用外壳**，不是统一改写业务存储。

```typescript
// 提案中的语义分类；客户端可收到不含正文的 opaque_ref，而非自行构造查询条件。
type SpeechOrigin =
  | { kind: 'assistant_reply'; conversation_id: string; turn_id: string;
      reply_revision: string; reply_type: 'reply' | 'action_result' }
  | { kind: 'agent_result'; message_id: string; result_revision: number }
  | { kind: 'attention'; activity_id: string; attention_epoch: string }
  | { kind: 'preview'; phrase_id: 'anyvia-tts-check-v1' };
```

服务端在形成合法助手回复时生成 `opaque_ref`，关联当前设备 binding、内容 hash、依赖的授权范围、原对象版本和短 TTL。助手回复当前在内存中的特点允许采用短期引用注册表；网关重启后旧引用失效，设备不能拿缓存全文重新合成冒充新回复。

项目结果引用解析回 `agent_messages`，按当前项目 grant、identity、会话关系和 result revision 重新判断。不要仅验证 message 存在，也不要把最初请求正文误作返回结果朗读。正文为空、结果仍在执行、`delivery_unknown` 或来源结果不是可展示文本时，不自动朗读。

助手 `needs_confirmation` 的当前回复可以朗读确认问题，但“该呈现内容已固定”不等于业务已终结；确认本身仍待用户操作。相同轮次 replay 只能恢复 UI，不自动产生第二次播报。

### E8. API 合同与入口拓扑

以下使用 `/v2/presentation/` 表示增量路由族；落地前应确认与现有路由无冲突。**不修改旧握手闭集，不要求全部 r6 客户端同时升级。** 支持通过认证后的 status / extension 返回；旧网关未知路由时客户端禁用功能。

| 路由提案 | 谁可调用 | 输入 / 行为 |
|---|---|---|
| `GET /v2/presentation/status` | 设备身份 | 当前授权、capability、已授予 profile 的脱敏选项；不是 secret discovery |
| `GET/PATCH /v2/presentation/preferences` | 当前设备或既有受信 owner 管理入口 | PATCH 带 expected_revision；设备只改自身允许的偏好 |
| `POST /v2/presentation/speech-jobs` | 设备身份 | opaque_ref / profile_id / intent_id；不接受任意 text、endpoint、device_id 冒充身份 |
| `GET /v2/presentation/speech-jobs/:id` | 该设备和当前授权对象 | 状态 / 脱敏失败原因 / 限时产物引用；越权不暴露对象存在性 |
| `POST /v2/presentation/speech-jobs/:id/start` | 该设备 | 原子消费自动启动机会并获取播放许可；重复请求幂等 |
| `POST /v2/presentation/speech-jobs/:id/cancel` | 作业设备或可信 owner | 取消呈现，不取消 Agent；尽力中止提供商 |
| `GET /v2/presentation/audio/:id` | 当前设备，绑定对应 job 与 grant | no-store、有界响应、受控 Range；没有可分享的永久 URL |
| `GET /v2/presentation/avatars/:id/<固定资源路由>` | 获授权且所选资源档支持的设备 | 仅分发该档需要的 poster / 帧 / 固定模型资源 |
| OWNER profile / credential 管理路由 | 原可信管理边界 | 单独 require owner，不加入设备入口白名单 |

创建示例：

```http
POST /v2/presentation/speech-jobs
Authorization: Bearer <当前设备令牌>
X-Octo-Device-Id: <当前设备ID>
Content-Type: application/json
Idempotency-Key: <本次呈现意图的随机ID>
```

```json
{
  "schema": "anyvia-presentation/1",
  "speech_ref": "opaque-current-reply-reference",
  "profile_id": "sp_owner_selected",
  "mode": "auto_voice_reply",
  "preferences_revision": 8
}
```

成功只代表受理：

```json
{
  "job_id": "sj_random_id",
  "state": "queued",
  "expires_at": "2026-09-22T16:00:30Z",
  "poll_after_ms": 750,
  "cost_state": "unknown"
}
```

这里返回 **202**；示例时间不是默认固定有效期。网关立即归还 HTTP 请求，让上游合成独立运行；轮询有退避和总时限，不能把 relay 连接长时间占满。

ready 后提供的 AudioDescriptor 至少包括 `job_id / artifact_id / codec / sample_rate / channels / total_bytes / duration_ms / sha256 / expires_at / envelope_ref?`。进入 ready 时已完整生成，时长应由验证后实际产物得到；无法验证则失败，不用声明值绕过资源预算。

Web 以已授权 fetch 得到 Blob，播放结束 / 取消后释放 object URL。原生下载携带既有设备鉴权。资源服务禁止跨域转发 owner / provider token；音频 URL 不含这类 token。

MCU 若不能安全使用 HTTP 鉴权资源，可在后续受限端包中定义认证后的固定媒体分块扩展：固定 artifact/job、递增 seq、原始块例如不超过 16KB、累积上限和取消。不增加通用 URL fetch，不放大所有 WS 帧上限，也不把未实现分块直接宣称已兼容固件。

### E9. 作业、租约、去重与计费

作业状态建议：

```text
queued → submitted → ready → start_committed → playing → done
  └───────────── cancelled / failed / expired ───────────┘
submitted + 上游结果不明 → upstream_unknown
start_committed + 客户端结果不明 → playback_unknown
```

持久化少量元数据：job ID、绑定身份、引用类型与授权依赖、profile revision、偏好 revision、资源 ID、去重键、状态与期限。临时合成正文和音频只在有界生命周期内存在，不为重连补播永久保留。去重键可用安装级 HMAC 包住对象引用和事件周期，避免公开可猜的私密正文 hash。

**先去重与原子预算预留，再调用 provider。** 相同 intent 重试返回已有 job；不每次 POST 都收费。服务端并发 / 单设备配额 / 总输出时长、累计字节和超时有硬上限。首版可从每设备最多一个合成 / 播放意图、每安装有限并发起步；具体数字随真实资源测试配置，不当性能保证。

“自动播报只发起设备播放”在语音回复时直接路由到原设备。HITL 指向用户选定的一个通知设备。对同一对象 / 周期自动争抢采用持久化原子决策；不把多个设备同时请求解释成多个付费副本。

播放开始前再次检查身份、对象 grant、外发 policy 的相关 revision、TTL 与本地 capability。用递增 `play_generation` / fencing 拒绝迟到 start。自动启动机会在服务器确认 start 时消费，之后 ACK 丢失不再自动转给第二台设备。用户手动再次点播放是新的显式意图，允许解释并重放有效缓存或重新合成，而不是偷偷自动重播。

必须区分四种代际：业务内容 revision、设备 binding / 授权 generation、profile / prefs revision、客户端播放 generation。任何一个变化都不能靠另一个相等来绕过验证。

**网络分区下不能同时保证“绝不漏播”与“绝不重复听见”。** 本方案选择隐私优先：自动播报至多一次启动，未知结果不补播。客户端定期获得短期有效播放许可；失联时不续期并停止。远端撤权停止的最坏时间由许可有效期、时钟容忍和本地停止开销决定，不能写成无条件 200ms。高隐私环境可要求持续在线，否则只显示文字。

取消只表示 Anyvia 停止等待 / 传输 / 播放并尽力 abort；不保证供应商停止内部计算、撤回已发送文本或免收费用。已发送后失去结果不得自动重新合成；429 等错误也必须区分供应商明确拒收与已经接受的情况，受限重试仅在确实安全时进行。

### E10. Endpoint 安全与错误合同

owner 登记的是标准化、受约束的目标：协议、主机、端口、固定 base path、鉴权方式、是否属于有意登记的 LAN / loopback。默认云目标 HTTPS；本机 / LAN HTTP 是明确例外，不要求所有私网一刀切封禁，也不允许借“本地服务”访问 metadata。

校验既发生于配置时，也发生于每次真正连接时：规范化 IPv4 / IPv6 / IPv4-mapped IPv6，检查解析结果和实际连接 peer，绑定本次解析而非让 HTTP 库再次无约束解析；默认拒绝重定向，确需重定向的特定 adapter 重新验目标且不跨主机转发凭据。禁止 URL userinfo、任意 header 模板、任意路径模板、file/gopher 等 scheme、云 metadata、未登记内网和非预期端口。TLS 保持 hostname / SNI 校验。

建议稳定错误类别：`not_configured`、`endpoint_unreachable`、`tls_failed`、`auth_failed`、`resource_unavailable`、`model_not_ready`、`unsupported_format`、`upstream_rejected`、`upstream_unknown`、`invalid_audio`、`too_large`、`expired`、`revoked`、`autoplay_blocked`、`audio_focus_unavailable`、`capability_unsupported`。用户文案不要输出 key、原始上游 HTML、完整内网拓扑或堆栈。

密钥轮换后 profile revision 更新，未提交的旧 job 取消；已提交任务保留“可能已收费”的状态而不迁移到新 key 重试。撤销设备后取消其 job 和取资源许可，不因此改动原任务内容。

### E11. 音频与跨端播放

网关首期完成提供商音频后再发布产物，但**不要求所有客户端整段缓冲到 RAM**。基线编码为经过验证的 24kHz、16-bit little-endian、mono PCM / 单一 WAV 容器；部分服务 / 设备选择 MP3 或其他实测支持编码。输入文本长度之外还必须限制输出实际时长，防止异常供应商无限响应。

提供商已有兼容 PCM/WAV 时不必引入 FFmpeg。确实需要转码的平台，另做可选受限转码实现与资源门，不自动安装工具，不执行来自模型包的命令。没有可用转码能力就返回格式不支持，不能装作所有端都解码 Opus。

每个平台实现同一小接口：`prepare / play / stop / onPosition / onState / onInterruption / currentRoute`。具体库遵从各平台，不把协议 Client 与播放器耦合成一个不可测试的大类。

默认本地优先级：**系统通话 / 用户新录音 / 用户停止 > 本次语音输出 > 音乐恢复**。本地静音不等待网关确认。系统音量、耳机路由、浏览器手势与权限拒绝优先于 Anyvia 自动播报配置。语音停止后是否恢复音乐由“原用户仍希望播放”且“没有其他抑制原因”决定。

对 Apple，使用明确的 audio session、中断和路由策略，不用为了后台播报而偷偷启用持久后台音频。Siri / Shortcuts 返回结果时避免系统和 App 再播一遍。对 Android，明确语音内容类型与焦点生命周期；target API 35+ 的前台 / foreground service 限制需要真实目标 SDK 下验证，不能简单 requestAudioFocus 就宣称后台可播。[E17]

HarmonyOS 按实际 SDK 的原生音频 API 与 AssetStore 解锁条件设计；本次未完成可用 SDK / 真机播放证明。所有平台默认锁屏 / 离开当前会话不开始新的私密播报。已在播放的状态是否继续，应按用户明确选择与平台能力交付；首期采用保守停止，后续独立开放后台模式。

### E12. 角色包、隔离与资源预算

最小外层结构：

```text
avatar-package/
  avatar.json
  poster.png
  sprite/              # 轻量包，或者
  cubism/              # 正式 Cubism 包；二者不能混称
  LICENSE.txt
  provenance.json      # 来源 / 制作记录；不含密钥、私密 prompt
```

```json
{
  "schema_version": 1,
  "runtime_kind": "sprite-v1",
  "id": "user-character-01",
  "version": "1.0.0",
  "name": "我的形象",
  "poster": "poster.png",
  "entry": "sprite/scene.json",
  "canvas": {"width": 512, "height": 512},
  "minimum_runtime": "sprite-player/1",
  "rights": {"author": "user-declared", "license_file": "LICENSE.txt"},
  "assets": [
    {"path": "poster.png", "sha256": "<完整SHA256>", "width": 512, "height": 512}
  ]
}
```

示例只演示字段关系，SHA 占位符使其**不是可直接导入的有效包**。最终 schema 必须验证全部引用、资源摘要和预算。`runtime_kind` 与 schema / 模型版本各自独立；不能把 StandRig 的 `.srig` 标记为 cubism，也不把 PSD/cmo3 放进运行时当可播模型。

安全导入流水线为：隔离临时目录 → 检查目录项 → 有界解压 → 只读内容检查 / 解码预算 → 受控预览 → 生成资源索引 → 原子入库。拒绝绝对路径、`..`、符号 / 硬链接、重复标准化路径、大小写 / Unicode 冲突、ZIP 炸弹、外部 URL、脚本、SVG 等首版不支持的主动内容。未知格式直接拒绝。

`100MB 压缩 / 250MB 解压 / 单边 2048` 只能是富端导入候选上限，不能当全端预算。单张 2048×2048 RGBA 未压缩就约 16MiB，多张纹理还会增加 CPU/GPU 副本；必须限制总解码像素、并存纹理数、纹理内存、模型数量、motions / physics 规模和解码临时空间。弱端单独预算，资源包小不代表解码 RAM 小。

普通设备只下载自己选择档位的资源。需要静态的 Kindle / GT3 不应得到整个 moc3 包；手机管理预览与弱端显示分别授权。头像也可能属于私人资产，删除 / 撤权后不能声称已瞬间擦除离线设备上拿到的文件；客户端按有限缓存许可过期清除 / 停用，严格要求时采用在线展示策略。

Cubism Core 或其他二进制模型解析器的安全性不能靠 try/catch 保证。导入检查、官方一致性检查、版本锁定、资源限制是必要但非充分条件。Web 预览使用独立受限 origin / sandbox 与固定 runtime，不能接触 owner token 或执行模型带入的 JS；原生平台比较专用内容进程 / 受控 WebView 与 Native 方案的隔离能力。不能实现合理隔离或遇到可重复崩溃的包，停止该平台动态模型发布，保留 poster。

### E13. 状态、嘴型与无障碍

显示状态只映射真实业务：idle、listening、thinking、speaking、attention、error。listening 必须来自实际用户录音，thinking 必须来自当前仍有效的业务处理，speaking 只在播放器真实前进时出现；不能用随机“开心 / 生气”冒充业务判断。

首版嘴型用实际 PCM 能量包络的平滑值加迟滞阈值映射闭 / 半开 / 开嘴；没有 PCM 访问的平台由网关附带有界 envelope，按播放器位置而不是网络收到时间取样。包络只有振幅含义，不承诺音素精确同步。波形缓存也受资源授权，不把正文拼进去。

停止、取消、超时和音频焦点失去时立即闭嘴；缓冲中不继续重复张嘴。贴图 / 动画的 tick 在后台、息屏、reduced motion、低电量档停止。用户可隐藏头像而保持语音，或静音语音而保留状态。

形象不能遮挡原确认选项、PTT、返回、音量 / 亮度控件。控件命中区域、VoiceOver / TalkBack / 鸿蒙读屏文字、键盘顺序、对比度与焦点保留。头像不承担唯一状态表达，所有关键状态有文字 / 可访问标签。

### E14. GM800 迁移与回滚规格

由于远端无 `SpeechOutput.h`，不能提交一个假设字段存在的自动迁移脚本。先由原环境实施者记录当前制品 / commit / dirty diff、两项偏好是否存在、旧 TTS endpoint / 声线的非秘密配置，以及实际音频行为。报告不读取或复刻生产 key。

迁移步骤：

1. **对账与备份**：只在原环境保留可恢复制品和必要配置，记录秘密存放位置而不复制入普通包；确认用户已启用的是哪一个 `display-*` 身份。
2. **隔离新链路**：新网关 profile 由有权用户配置；新播放器先使用固定非私密样例验证音量、停止、录音互斥、灭屏和音乐恢复。旧新 pipeline 不同时自动监听回复。
3. **显式切换**：用户选择此设备的新来源；仅迁移此设备已有同意。角色开关保持原值或默认关闭，不能因迁移 TTS 自动开启。
4. **真实闭环**：短回复、确认问题但不批准、HITL 固定提醒、录音打断、迟到包、网关重启、断网和撤权。上下控件层级和原系统设置不变。
5. **收敛秘密**：验证通过后停用设备上的云请求路径，按约定处理旧 key；不能为了回滚长期保留设备双 key / 双 provider。删除前先确认回滚方式不依赖复活已撤销凭据。

音频占用建议使用 `suppression_reasons={recording, screen_blank, speech, system_interruption}`，不要用把 `recording=true` 当“正在播语音”的快捷方式；否则恢复逻辑和 UI 会说谎。MusicPlayer 的 `want_play` 继续体现用户意图，用户手动暂停后语音结束不能擅自恢复。

回滚只切换该产品制品 / 对应特性配置：停止新 job 创建、取消现有播放、撤销资源许可，保留用户角色源文件与偏好；不能删除对话 / 项目 / 设备身份。旧版本恢复不得重新激活已经撤销的设备授权和 key。旧版本不认识新 schema 时保持功能禁用或只读已知字段，不破坏新配置。

## F. 工作包、验收、性能与实施顺序

### F1. 阶段编排

```text
S0 源码对账 + typed引用 / 权限 / capability合同
 ├─ S1 TTS配置、秘密与两个adapter → job/播放许可 → Web
 │                                         └→ GM800（取得本地差异后）
 ├─ S2 Apple / Android / Harmony 平台包（各自独立验收）
 ├─ S3 轻量角色导入 / 制作 / 分发 → 已完成平台的sprite适配
 └─ S4 Cubism许可研究（从S0开始）→ 获许可后做平台POC / 标准导入
                                      └─ S5 可选AI制作连接与恢复
```

S3 的本地图片向导不需要等待所有原生 TTS。S4 许可未完成不阻塞 S1/S2/S3。外仓或手表未知只阻塞对应端，不把所有平台冻在同一个“大一统验收”。

### F2. 可直接交给开发者的小工作包

以下“已有文件”已在本次源码 / 清单中确认；“新文件”是建议路径。估算为**单个熟悉代码的工程师、工具链已具备的净工程人日范围**，只用于拆分任务；不含许可等待、设备采购、研究模型部署、签名账号办理和外部团队排期。它不是交付日期或工具性能承诺。较大包应按合同 / 实现 / 平台再次拆 PR。

| 包 | 内容与真实候选文件 | 依赖 / 净工作量假设 | 验收与停止条件 |
|---|---|---|---|
| W00 基线与产品登记 | 已有 `docs/README.md`、`docs/05-open-questions-and-next.md`、`docs/profiles/r6-surfaces.md`、`surfaces/README.md`、`firmware/README.md` | 无；1–2 人日 | 每产品标代码 / 历史测试 / 本次缺口；取得新 main 后重比；发现本地候选冲突时停止自动迁移，不停止无关文档 |
| W01 合同 / 对象引用 | 已有 `src/assistant.ts`、`src/agent-input.ts`、`src/authorization.ts`、`src/presentation.ts`、`docs/contracts/voice-assistant.md`、`docs/contracts/1.2.0/`；拟新增扩展 schema / fixtures | W00；3–5 人日 | 三类业务 ref 分别鉴权，quota-only、weak、replay、旧客户端兼容；不能证明来源授权则不进入 adapter |
| W02 Profiles / secret / endpoint | 已有 `src/config.ts`、`web/app.js`、owner gateway 注册入口；拟新增 `speech-profiles.ts`、受限 secret store、adapter registry | W01；3–5 人日 | 保存零网络、device 无权改 endpoint/key、DNS/redirect/私网反例、导出脱敏；没有明确保管方 / 可信存储策略不接生产 key |
| W03a 豆包 adapter | 拟新增 `src/tts/doubao-v3-sse.ts` 与 fixture；不把逻辑塞进 GM800 | W02；2–4 人日 | 固定鉴权代际、base64/错误终态/截断/取消/限额；真实服务测试由有账号者在其环境执行；未试听不标服务已可用 |
| W03b Speech-compatible adapter | 拟新增 `src/tts/openai-speech.ts`、按服务版本的兼容样例 | W02；2–4 人日 | 固定字段子集、二进制 MIME/容器/上限、无 key 服务、disconnect；未核验版本列 pending，不靠名字放行 |
| W04 Job / 授权 / 播放许可 | 已有 `src/agent-input.ts` 的持久化模式供参考；拟新增 `speech-jobs.ts`、`speech-policy.ts`、音频资源存储与测试 | W01–03；4–7 人日 | 去重先于收费、unknown 不自动重试、多端并发/重启/撤权/许可过期；若需全局分布式锁说明范围已扩大，先停止并重新评审 |
| W05 入口 / relay / Web | 已有 `src/device-ingress.ts`、`src/device-relay.ts`、`web/app.js`；拟新增 Web presentation 模块 | W04；3–5 人日 | 202、精确白名单、source/owner/device 反例、受限 Blob、autoplay手动回退、两开关四组合；不能为了音频临时开放任意路由 |
| W06 GM800 播放与迁移 | 已有 `surfaces/linux/display/src/audio/MusicPlayer.{h,cpp}`、`AlsaCapture.*`、`assistant/RoundState.*`、`session/GatewaySession.*`、`app/main.cpp`；拟新增 SpeechPlayback | W04，且取得实际本地候选；3–6 人日的源码工作，实机耗时另记 | PTT/音量/灭屏/手动暂停/取消迟到/原控件不回归；dirty diff不可得只停迁移，不猜 SpeechOutput 字段 |
| W07 Apple | 已有 Apple工程、`AssistantModels.swift`；拟新增平台 PlaybackPort、轻量 AvatarPort | W04–05；每 phone/pad 共享核心 3–6 人日，watch另包 | 真实音频中断/路由、Siri双播、权限与锁屏；签名/真机缺失标 pending，不借模拟器报绿 |
| W08 Android | 已有 `core/.../AssistantMessages.kt`、companion/display/wear目标；拟新增播放器与 sprite | W01/W04；核心 3–6 人日，display/wear分别增量 | 先修fallback；无GMS、API35焦点、record、BT、不同包identity；拒绝把display授权复制到companion |
| W09 Harmony | 已有 `.../model/CredentialVault.ets`、`SurfaceClient.ets`、`DisplayBoard.ets`、`GT3Bridge.ets` | W04；4–8 人日，假设可用SDK和设备 | 锁屏资产库、音频中断、真机签名；SDK/设备不可得可交mock合同，不宣称原生播放完成 |
| W10 轻量角色向导 / 包 | 拟新增 `src/avatar-pack.ts`、Web导入/预览编辑页、有限sprite schema；复用现有Web身份 | W01–02，可与W07–09并行；5–9 人日 | 非技术用户上传→预览→保存→指定设备→撤回；恶意ZIP/总纹理预算/原子回滚；不允许任意脚本化模板 |
| W11 弱端与外仓 | 已有 `firmware/tab5/`、`firmware/ai-passport/`、shared assistant；外仓仅有引用路径，须原维护者确认 | W04/W10；每已具备工具链的端 2–5 人日小样，外仓不估总代价 | 有界音频、输入优先、资源档、不支持说明；外仓当前commit和真实回程未确认则不替换其链路 |
| W12 Cubism 许可 / 平台小样 | 拟新增ADR、SBOM、受限模型预览；平台入口来自C矩阵，不预设WebView一定胜出 | 许可研究可立即开始；各候选平台3–6人日POC，不含许可时间 | 权利方条件、实际模型播放、CPU/GPU/崩溃隔离、标准导入；任何一项不达标就只发布poster/sprite |
| W13 AI 制作连接 | 拟新增进阶制作说明、阶段工件/恢复合同；首期不新增安装器 | W10；先文档/导入流程1–2人日，工具集成另立5–10人日试验包 | 每阶段真实产物可重开、人工修改不覆盖、工具cancel/unknown；无法输出目标runtime可播包不得标“完成角色” |

### F3. 不可删减的现行门禁

当前 `package.json` 的 `gate` 是：

```text
pnpm lint
&& pnpm typecheck
&& pnpm test
&& pnpm test:browser
&& pnpm e2e
&& pnpm build
```

此外存在 `test:contracts`、`test:browser:all` 等入口；按影响范围补运行。原生 / 固件继续使用其平台脚本，例如 `surfaces/scripts/verify-surfaces.sh --platform <平台> --mode mock` 及各固件已有构建 / 测试，真实设备与签名验收另记。[R22][R21]

不要改为只运行新增 TTS 测试来取代 required gates；不要删除旧授权、relay、voice、项目控制测试来让新实现过关。也不因只改评审文档而虚报已经跑完平台全套。根 `AGENTS.md` 本次 unavailable，不据此编造额外门禁或推翻现有规则。

旧文档中的本机门禁失败需结合当前 HEAD 修复判断，不能照搬。**本次审查没有执行上述命令，故没有任何“本次 N 项全通过”的数字。**

### F4. 完整测试矩阵与可判定结果

| 组 / 最少用例 | 必须断言 | 证据层次 |
|---|---|---|
| 开关四组合 | 干净安装 / 新绑定均关；关闭无本功能secret读取、外发、runtime下载和渲染循环；头像失败不阻断文本 | 单元 + 集成 + 各端UI；通过网络拦截 / mock provider计数证明零调用 |
| 首次设置 / 试听 | 保存无请求；固定非私密句子需用户动作；失效voice、未开资源、空key自托管、不可达执行位置分别提示 | adapter fixture + 有账号者真实服务一次，不索取生产key |
| 内容外发授权 | 本地允许 / 云端禁止、weak/full、高敏、profile未授予、quota-only reply、项目grant缺失 | 授权单元 + 真实网关集成；不得只在UI隐藏 |
| 身份 / 撤权 | source/owner不能冒充设备；跨device、旧binding、profile轮换、取音频中撤权、旧Range重放被拒 | 直接入口、TLS入口、relay三条路径正反例 |
| 对象引用 | assistant.reply/action_result、Agent result、HITL epoch分开；确认问题可读但不可批准；replay不再合成 | fixture + 业务集成；比对原消息 / 原确认未被修改 |
| 提供商协议 | 200业务错误、坏SSE、base64坏数据、缺终态、重复终态、未知字段、超大/超长音频、声明与实际编码不符 | adapter parser测试，禁止仅“能听到一句” |
| 费用 / 网络 | 请求发送前失败、安全拒收、发送后断流unknown、429、超时、取消、同id幂等、并发预算 | 持久化状态与上游调用次数；unknown不当0元或自动重试 |
| SSRF | DNS变化、IPv4-mapped IPv6、redirect跨域、metadata、userinfo、奇异端口 / 路径、注册私网精确放行 | 模拟解析 / 连接级验证；禁用外部真实扫描 |
| 跨设备 | 原设备与另一台同时请求、选定HITL端离线、start ACK丢失、进程crash、许可过期 | 至少一次两真实设备并发；未知不自动转移 / 不补播旧隐私 |
| 取消 / 录音 | 请求/缓冲/播放每阶段取消；新录音先停扬声器；迟到音频与generation不符丢弃 | mock播放器时钟 + 每个正式支持端真机 |
| 生命周期 | 锁屏、后台、来电、耳机拔出、蓝牙切换、音频焦点丢失、用户音乐暂停、恢复、安静时段跨午夜 | 平台特定测试；不擅自切扬声器 / 不擅自恢复用户暂停的音乐 |
| 弱端资源 | PCM/WAV/已支持编码、环形缓冲溢出、磁盘不足、PSRAM/堆峰值、PTT/UI响应 | 真板测量；固定最大产物，不让输入任务饿死 |
| 角色导入攻击 | 路径穿越、symlink/hardlink、重名、ZIP炸弹、巨幅图、总纹理超额、外部URL/JS、模型解析崩溃 | 隔离导入测试 + 安全预览；损坏包不能调用owner接口 |
| 状态与嘴型 | 延迟音频、暂停seek、取消闭嘴、缓冲不张嘴、后台停帧、没有变体静态、参数极值 | 播放时钟记录 + 录屏复核；不以随机动嘴冒充同步 |
| 无障碍 / 工作场景 | 无图也看懂状态、读屏、键盘、reduced motion、控件遮挡、弱屏私密标题不出现 | 人工辅助技术验收 + UI回归 |
| 迁移 / 回滚 | 当前GM800单设备同意保留、其他设备仍关、双管线互斥、旧制品不复活撤权 / key | 原环境迁移演练；secret不进入普通备份 |
| 全端登记 | C矩阵每行有 supported/limited/unsupported/pending与证据；设计/实验/外仓不漏报 | 发布清单检查；缺硬件不可统一标supported |
| 制作成功率 | 非技术用户从图到可用轻量包；合法moc3包导入；导出→删除缓存→重导入仍可播 | 用户任务观察与产物hash；不是开发者写JSON后代替用户验收 |

### F5. 性能与可靠性目标

所有数值均为起始目标或测试参数，**不是本次测量成绩**。

- **关闭开销**：无该功能新增网络请求、无新增常驻动画循环。播放器 / runtime 延迟加载；已启用其他功能的原网络连接不计作违规。
- **本地停止**：以用户点击停止 / 本机新录音事件到实际音频停止及闭嘴的时间测量；200ms 可作为富端候选目标，逐设备测 p50/p95/最大值后决定。远端撤权传播不是这个指标。
- **音频延迟**：分别记录排队、连接、提供商完成、资源下载、解码、首次实际播放；区分冷 / 热服务和失败 / 被抑制。先测再决定 SLO，不承诺所有用户已有 API 都快。
- **动画**：普通设备可试 30fps；弱端试 10–15fps 或更低，电子墨水静态。CPU/GPU峰值、帧耗时、录音丢失、耗电与温升比平均fps更重要。
- **长稳**：GM800 轻量先做至少30分钟播放 / 录音交错资源检查，再做更长前后台、重启 / 重连日用；30分钟不等于七天可靠性验收。
- **资源**：以总解码纹理、播放器缓冲、峰值临时文件和模型解析预算验收。设单设备与安装级限额；低配端不能只复用富端 ZIP 上限。
- **口型**：记录音频播放时钟和包络采样误差，先验证时间轴无持续漂移，再由用户评估自然度。能量嘴型不以音素级准确率宣传。

### F6. 同素材、可复核的工具比较实验

在决定把 AI 工具接入正式制作 UI 前，准备一组拥有测试权利的相同素材：至少含简单正面、头发遮眼 / 饰品、手臂交叉、复杂衣服、非典型角色和一般非动漫图。不是只挑最适合 demo 的一张。固定目标档位与输出格式，不用不同分辨率偷偷比较速度。

每条路线记录：工具 / 权重 / runtime精确版本、硬件、输入与各阶段输出hash、是否触发下载、峰值显存 / 内存、失败原因、人工修正步骤和耗时、付费请求次数、导出 / 重导入结果。明确区分“作者曾报告成功”与“本团队在这个输入上复现”。

验收从最终产物倒推：sprite路线必须在目标轻量播放器中工作；Cubism路线必须有真实moc3/model3及纹理，在目标SDK播放；StandRig路线必须用其匹配运行时重新加载。仅有PSD、编辑器截图、参数JSON、视频或一段成功工具调用，不算相应角色路线交付。

## G. 待确认事项、阻塞关系与证据来源

### G1. 需要谁确认、具体阻塞什么

| 待确认项 | 确认方 / 需要的事实 | 阻塞范围 | 不应被一并阻塞的工作 |
|---|---|---|---|
| Cubism 应用分类和发布条件 | Live2D 权利方；说明用户导入、设备端分发、Web预览、免费开源 / 企业版、平台数量与云服务模式 | W12 正式 Cubism 发行；若其开发试用条件也有限制，相关试验须遵守 | W01–11的独立TTS与自有sprite |
| GM800 dirty候选 | 原环境开发者；非秘密diff、当前制品、旧TTS行为与授权记录 | W06正式迁移切换 | 网关、Web、其他原生、轻量角色 |
| 云profile的保管与外发政策 | 产品owner；运行位置、哪些内容可外发、用户能否接受网关持有key | 生产profile启用；实现可用虚拟凭据和fixture先推进 | 合同、界面、模拟provider、资源导入 |
| 豆包账号的声线、资源与鉴权 | 有该账号权限的人在自己的环境测试，不提交生产key给评审者 | 豆包真实可用验收 | compatible adapter、协议parser和错误fixture |
| 已有自托管服务真实版本 | 用户 / 维护者；服务版本、API schema、模型已就绪、格式、网络可达、许可 | 对该服务宣称supported | 不同已验证服务、网关通用授权 |
| Watch / GT3 / Harmony / 弱端设备与签名 | 平台维护者和实际设备拥有者 | 对应端实机发布；GT3音频未证实则维持unsupported | 其他平台和有限静态方案 |
| 外仓准确URL / commit / 维护者 | Aindle、Q10、圆屏维护者 | W11外仓具体代码修改与迁移 | 主仓profile、标准接口与弱端合同 |
| macOS / Windows独立桌面工程 | 用户或维护者指出准确仓库、工程及现有安装包来源 | 原生桌面支持承诺 | Web桌面覆盖，不需要新建壳 |
| 后台 / 锁屏 / 公共空间播报偏好 | 产品owner与真实用户；回复是否要离开页面继续、选定哪台提醒端 | 超出保守前台方案的行为 | 默认前台 / 手动 / 固定HITL提示 |
| 自有示例资产权利 | 美术作者 / 权利文件；可否再编辑、再分发、商业用途 | 随安装包发布示例素材或未来市场 | 用户本地私有导入机制本身（仍做声明与限制） |
| Editor外部API稳定版本 | 官方可用API文档 / 实际Editor版本，与桥的矩阵对照 | W13自动化持久编辑 / 导出相关能力 | 手工编辑导出、标准模型导入、sprite制作 |

上述问题可以由各负责方在各包实施时确认，无需先提交任何生产密钥。本轮不请求修改仓库或执行部署。

### G2. 开发者开始前必须保留的决策

首期每个安装边界采用一台逻辑网关和现有owner管理权限；不提前做多租户。自动播报优先隐私，选择至多一次启动而非断网补播。只有原语音发起设备自动播当前短回复，HITL单独指定设备。回复最大300 UTF-8 bytes继续保留；全文朗读不混进本期。

首发默认只保证实际通过验收的端，不把“全端规划完成”写成“全端上线完成”。在界面给受限设备清楚的静态 / 手动 / 不支持原因，是这次全端体验的一部分，不是失败占位。

**合入之前的停止条件：新路径一旦要求放宽原审批权限、把任意URL放进设备请求、跳过当前required gates、为了角色安装模型或无条件替换显示栈，就停止该包并重新评审范围。**

### G3. 对原方案的最终裁决

原方案不是需要推倒重来的错误方向，但需要由“理念正确的设计候选”收敛为“与当前源码对象、授权、平台和发行条件匹配的规格”。最大的增量不在增加更多角色工具，而在补上：

**可授权的内容引用 → 可解释的外发决策 → 可取消且计费不确定性明确的语音作业 → 不扩大权限的跨端播放 → 普通用户可完成且可回滚的角色制作。**

做到这条链后，再加 Cubism 或更先进的拆层 / 绑定工具，才是可持续扩展；先拼演示流水线再补安全和平台边界，会把后续维护成本转嫁给每个前端。

### G4. 远端证据索引

以下链接全部固定本次源码SHA，只有分支列表 / compare属于读取时快照。除明确区间外，本次对大文件是定向阅读，不代表逐行完整审计。连接器JSON包装行号未作为源码定位使用。

| 编号 | 来源与已读范围 / 用途 |
|---|---|
| R01 | [分支列表](https://api.github.com/repos/Octo-o-o-o/Octoooo/branches?per_page=100)：本次main与可见分支 |
| R02 | [锁定提交](https://github.com/Octo-o-o-o/Octoooo/commit/251f7134dd29623b29090979e996958b108d069f)：时间与门禁修复说明 |
| R03 | [optional-management → main compare](https://github.com/Octo-o-o-o/Octoooo/compare/19dc6be7a1c153c38d9b424ef14dd5b3e7b89d28...251f7134dd29623b29090979e996958b108d069f)：ahead5/behind0 |
| R04 | [src/assistant.ts:1–230](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/assistant.ts#L1-L230)：1500/300 bytes、回复结构与短文 |
| R05 | [Android AssistantMessages.kt:30–35](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/android/core/src/main/java/org/octoooo/r6/AssistantMessages.kt#L30-L35)：已再次精确读取fallback |
| R06 | [Apple AssistantModels.swift](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/apple/Sources/OctoCore/Assistant/AssistantModels.swift#L28-L33)：spoken与UTF8回退 |
| R07 | [src/agent-input.ts:1–130](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/agent-input.ts#L1-L130)：持久化message、project grant、unknown、CodexControl |
| R08 | [src/presentation.ts](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/presentation.ts)：已有敏感内容投影 |
| R09 | [src/authorization.ts:1–210](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/authorization.ts#L1-L210)：binding/generation、child grant、管理开关 |
| R10 | [src/device-ingress.ts:18–29](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/device-ingress.ts#L18-L29)：HTTP/WS精确白名单 |
| R11 | [src/device-relay.ts](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/device-relay.ts)：设备relay、10秒转发、消息上限 |
| R12 | [docs/contracts/voice-assistant.md](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/contracts/voice-assistant.md)：已读1–200，语音/确认/取消/隐私/测试入口 |
| R13 | [web/app.js:1–170](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/web/app.js#L1-L170)：设置与客户端认证基础 |
| R14 | [Harmony CredentialVault.ets](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/harmonyos/entry/src/main/ets/model/CredentialVault.ets)：AssetStoreKit / DEVICE_UNLOCKED / SYNC_NEVER |
| R15 | [MusicPlayer.cpp:1–180](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/linux/display/src/audio/MusicPlayer.cpp#L1-L180) 与 [MusicPlayer.h](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/linux/display/src/audio/MusicPlayer.h)：录音/灭屏抑制和音乐意图 |
| R16 | [firmware/README.md](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/firmware/README.md)：Tab5/Passport/圆屏外仓边界 |
| R17 | [docs/05-open-questions-and-next.md:1–65](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/05-open-questions-and-next.md#L1-L65)：多来源观察、管理面、GM800及历史状态 |
| R18 | [optional-management-console方案](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/plan/2026-09-20-optional-management-console.md)：增量管理边界；另读取到gateway的owner路由搜索结果，未编造其精确行号 |
| R19 | [experiments/watch-lite/README.md](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/experiments/watch-lite/README.md)：W0 Demo与真机缺口 |
| R20 | [experiments/ipad2-monitor/README.md](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/experiments/ipad2-monitor/README.md)：ES5合成实验，不接真实网关 |
| R21 | [surfaces/README.md](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/README.md)：原生目录、共享合同、构建/验证入口 |
| R22 | [package.json](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/package.json)：原gate与依赖/脚本 |
| R23 | [docs/profiles/r6-surfaces.md](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/profiles/r6-surfaces.md)：平台矩阵/外仓引用/历史运行证据，内容新旧混合按日期判断 |
| R24 | [src/config.ts:1–160](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/config.ts#L1-L160) 与 [surface-read-grant.ts](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/surface-read-grant.ts)：配置 / 读取授权边界 |
| R25 | [src/adapters/mac-surface.ts:1–110](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/adapters/mac-surface.ts#L1-L110)：Mac通知入口，不是完整窗口应用 |
| R26 | [docs/README.md](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/README.md) 与 [docs/02-inventory.md](https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/02-inventory.md)：文档入口、品牌、库存与规划区别 |

### G5. 外部原始来源与版本 / 日期

全部访问于 **2026-09-22**。表中“未固定”表示不能将当前main页面直接作为未来构建的可复现版本；实施时必须记录实际release/tag/hash。没有在此补造未验证发布日期。

| 编号 | 直接原始来源 | 日期 / 版本与证据限制 |
|---|---|---|
| E01 | [豆包 V3 HTTP Chunked / SSE 官方接口](https://docs.volcengine.com/docs/6561/1598757?lang=zh) | 当前文档；读取到新旧鉴权、resource、audio_params、编码和流式定义；未调用账号 |
| E02 | [ByteDance 官方 TTS 样例](https://github.com/bytedance/agentkit-samples/blob/main/skills/byted-text-to-speech/scripts/text_to_speech.py) | 访问日main；预设声线 / resource / SSE；样例不是生产安全或账户可用证明 |
| E03 | [GPT-6 Astra 官方模型页](https://developers.openai.com/api/docs/models/gpt-6-astra) | 当前模型工具表；只核验其官方可见能力，不替用户确认账户权限 |
| E04 | [OpenAI Image generation](https://developers.openai.com/api/docs/guides/image-generation) | 当前指南列Sunburst/Flare；未运行出图或角色一致性实验 |
| E05 | [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) | 当前官方连接方案；需要已运行客户端、认证、私有MCP可达；非任意HTTP万能代理 |
| E06 | [See-through作者仓库](https://github.com/shitagaki-lab/see-through) | V3；2026-04-14训练代码增量、04-02内存优化记录；硬件数字为作者说明而非本次测量 |
| E07 | [StandRig仓库](https://github.com/sayaka-aiart/StandRig) 与 [Runtime compatibility](https://github.com/sayaka-aiart/StandRig/blob/main/docs/RUNTIME_COMPATIBILITY.md) | 当前0.2.0；后续0.3.0兼容政策明确未实施；不能把作者自报模型E2E当本次复现 |
| E08 | [Cubism API Bridge](https://github.com/sayaka-aiart/cubism-api-bridge) | 作者目标Editor5.4 alpha2/API1.1.0；桥非官方、覆盖有限，外部官方说明页本次unavailable |
| E09 | [Cubism Native Core平台目录](https://github.com/Live2D/CubismNativeSamples/blob/develop/Core/README.md) | 访问日develop；Linux ARM64位于experimental路径，二进制目录不等于LinuxFB图形栈可用 |
| E10 | [Live2D SDK发行许可](https://www.live2d.com/en/sdk/license/) | 当前权利方条件；一般豁免与特殊应用必须区分 |
| E11 | [Expandable Applications](https://www.live2d.com/en/sdk/license/expandable/) | 当前分类与特别审查 / 协议要求；具体适用及商业条件待书面确认 |
| E12 | [官方Material Separation Photoshop Plugin](https://www.live2d.com/en/cubism/download/material-separation-ps-plugin/) | 当前页面；版本号未固定；Photoshop/Cubism PRO与平台条件，非全自动绑定 |
| E13 | [Qwen-Image-Layered](https://github.com/QwenLM/Qwen-Image-Layered) 与 [模型卡](https://huggingface.co/Qwen/Qwen-Image-Layered) | 论文2025-12-18，权重12-19；Apache-2.0模型卡，未复现 |
| E14 | [分层问题#29](https://github.com/QwenLM/Qwen-Image-Layered/issues/29)、[推理问题#30](https://github.com/QwenLM/Qwen-Image-Layered/issues/30) | 分别2026-03-23、2026-05-27用户报告；仅证明存在反例，不据此估算失败率 |
| E15 | [Chrome Local Network Access](https://developer.chrome.com/blog/local-network-access) | 原发2025-06-09；正文有2025-09-29 / Chrome142更新，同时保留早期未来段落，不能混读 |
| E16 | [MDN Autoplay](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay) | 访问日内容；用户手势 / promise失败 / 浏览器差异 |
| E17 | [Android audio focus](https://developer.android.com/media/optimize/audio-focus) | 读取页更新2026-09-16；target API35+限制及speech焦点处理 |
| E18 | [PNGAL](https://github.com/1mm-module/PNGAL) | `ui-ver0.45.01e`；依赖和模型许可分开；本次未安装或复现 |
| E19 | [Anime2.5DRig](https://github.com/852wa/Anime2.5DRig) | 访问日main，未固定release；纹理不在设置JSON、层结构限制来自作者说明 |
| E20 | [StretchyStudio](https://github.com/MangoLion/stretchystudio) | 访问日main，未验证目标导出；MIT主代码不替其他runtime授予许可 |
| E21 | [Inochi2D SDK](https://github.com/Inochi2D/inochi2d) | BSD-2-Clause SDK；编辑器 / 资产 / 所需平台另核，未集成 |
| E22 | [OpenAI Text to speech](https://developers.openai.com/api/docs/guides/text-to-speech) | 当前Speech API及二进制编码；兼容服务不自动继承所有扩展 |
| E23 | [Kokoro-FastAPI releases](https://github.com/remsky/Kokoro-FastAPI/releases) 与 [仓库](https://github.com/remsky/Kokoro-FastAPI) | 可见v0.9.0取消/断连修正；本次没有固定所选部署镜像digest、权重及voice许可，发布验收须补齐 |
| E24 | [Speaches作者仓库](https://github.com/speaches-ai/speaches) | 当前main，精确部署版本待用户服务确认；MIT服务器不覆盖全部模型/voice |
| E25 | [Qwen3-TTS作者仓库](https://github.com/QwenLM/Qwen3-TTS) | 2026-01-22发布记录；模型能力不等于既有包装API能力 |
| E26 | [Live2D Proprietary Software EULA](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html) | 读取版本2.1，2025-02-03；Core/MotionSync Core |
| E27 | [Live2D Open Software EULA](https://www.live2d.com/eula/live2d-open-software-license-agreement_en.html) | 当前文本；Framework等适用范围与Core分开 |
| E28 | [Editor Software License Agreement](https://www.live2d.com/eula/live2D-editor-software-license-agreement_en.html) | 当前文本；编辑器席位不等于应用发行权 |
| E29 | [Sample Data Terms](https://www.live2d.com/en/learn/sample/model-terms/) | 当前条款；逐角色适用，不默认再分发 |
| E30 | [Free Material EULA](https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html) | 当前条款；素材与软件许可分开 |
| E31 | [Cubism Java Samples](https://github.com/Live2D/CubismJavaSamples) | 当前5.3兼容线说明；Android可比较Java SDK，不只Native/WebView两选一 |
| E32 | [官方Editor下载页](https://www.live2d.com/en/cubism/download/editor/) | 页面可读取，但本次未固定生产用最新稳定制品及hash；不把Bridge要求的alpha当生产默认版本 |

### G6. 仍未做的验证

没有重跑仓库 required gates；没有云TTS付费请求、真实音频编码兼容测试、跨设备播放测试、GM800迁移演练、原生签名 / 真机焦点测试、模型导入安全测试、研究模型运行、Cubism绑定 / 导出实验，也没有取得Live2D对Anyvia的书面许可结论。

本次的完成项是：远端基线与关键代码事实对账、外部原始材料核对、反例审查、架构裁决、全端登记、完整修订规格、开发包及可判定验收。外部工具的真实版本 / 效果与具体用户服务可用性必须由对应阶段的实测关闭，不能由这份文档替代。

---

[R01]: https://api.github.com/repos/Octo-o-o-o/Octoooo/branches?per_page=100
[R02]: https://github.com/Octo-o-o-o/Octoooo/commit/251f7134dd29623b29090979e996958b108d069f
[R03]: https://github.com/Octo-o-o-o/Octoooo/compare/19dc6be7a1c153c38d9b424ef14dd5b3e7b89d28...251f7134dd29623b29090979e996958b108d069f
[R04]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/assistant.ts
[R05]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/android/core/src/main/java/org/octoooo/r6/AssistantMessages.kt#L30-L35
[R06]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/apple/Sources/OctoCore/Assistant/AssistantModels.swift
[R07]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/agent-input.ts
[R08]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/presentation.ts
[R09]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/authorization.ts
[R10]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/device-ingress.ts
[R11]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/device-relay.ts
[R12]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/contracts/voice-assistant.md
[R13]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/web/app.js
[R14]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/harmonyos/entry/src/main/ets/model/CredentialVault.ets
[R15]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/linux/display/src/audio/MusicPlayer.cpp
[R16]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/firmware/README.md
[R17]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/05-open-questions-and-next.md
[R18]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/plan/2026-09-20-optional-management-console.md
[R19]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/experiments/watch-lite/README.md
[R20]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/experiments/ipad2-monitor/README.md
[R21]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/README.md
[R22]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/package.json
[R23]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/profiles/r6-surfaces.md
[R24]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/config.ts
[R25]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/adapters/mac-surface.ts
[R26]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/README.md
[E01]: https://docs.volcengine.com/docs/6561/1598757?lang=zh
[E02]: https://github.com/bytedance/agentkit-samples/blob/main/skills/byted-text-to-speech/scripts/text_to_speech.py
[E03]: https://developers.openai.com/api/docs/models/gpt-6-astra
[E04]: https://developers.openai.com/api/docs/guides/image-generation
[E05]: https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
[E06]: https://github.com/shitagaki-lab/see-through
[E07]: https://github.com/sayaka-aiart/StandRig/blob/main/docs/RUNTIME_COMPATIBILITY.md
[E08]: https://github.com/sayaka-aiart/cubism-api-bridge
[E09]: https://github.com/Live2D/CubismNativeSamples/blob/develop/Core/README.md
[E10]: https://www.live2d.com/en/sdk/license/
[E11]: https://www.live2d.com/en/sdk/license/expandable/
[E12]: https://www.live2d.com/en/cubism/download/material-separation-ps-plugin/
[E13]: https://huggingface.co/Qwen/Qwen-Image-Layered
[E14]: https://github.com/QwenLM/Qwen-Image-Layered/issues
[E15]: https://developer.chrome.com/blog/local-network-access
[E16]: https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay
[E17]: https://developer.android.com/media/optimize/audio-focus
[E18]: https://github.com/1mm-module/PNGAL
[E19]: https://github.com/852wa/Anime2.5DRig
[E20]: https://github.com/MangoLion/stretchystudio
[E21]: https://github.com/Inochi2D/inochi2d
[E22]: https://developers.openai.com/api/docs/guides/text-to-speech
[E23]: https://github.com/remsky/Kokoro-FastAPI/releases
[E24]: https://github.com/speaches-ai/speaches
[E25]: https://github.com/QwenLM/Qwen3-TTS
[E26]: https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html
[E27]: https://www.live2d.com/eula/live2d-open-software-license-agreement_en.html
[E28]: https://www.live2d.com/eula/live2D-editor-software-license-agreement_en.html
[E29]: https://www.live2d.com/en/learn/sample/model-terms/
[E30]: https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html
[E31]: https://github.com/Live2D/CubismJavaSamples
[E32]: https://www.live2d.com/en/cubism/download/editor/
