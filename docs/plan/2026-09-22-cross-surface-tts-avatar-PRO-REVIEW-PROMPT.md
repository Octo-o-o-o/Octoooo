> 历史提问稿（2026-09-23）：两份 Pro 回复已融合。后续实施请使用 [新实施 Prompt](../review/2026-09-23-tts-avatar-IMPL-PROMPT.md)，方案以 [融合终稿](../review/2026-09-23-tts-avatar-consolidated-final.md) 为准。下文保留当时发送材料。

请使用已连接的 GitHub 仓库和互联网深度研究，独立评审下面的 Anyvia 全端可选 TTS / 虚拟形象方案，并形成一份可以实施的修订终稿。请用简体中文回答。不要直接改代码、创建 PR、部署、安装工具或索取任何 API key。

## 我的目标与明确边界

仓库：https://github.com/Octo-o-o-o/Octoooo ，产品显示名 Anyvia。
我希望所有前端都有统一的可选语音和虚拟形象体验，而不只是 GM800：用户自行选择是否启用，两项独立；TTS 可配置云服务或用户已经运行的本地/自托管 API；本期不做本地模型自动安装部署。豆包通用女声是首个预设，不能成为唯一硬编码提供商。语音应支持用户发语音后的回复和 HITL 提醒，但不能改变审批权限或自动批准。形象应让普通用户能自己制作、导入、预览和配置，完整 Live2D 与轻量 2D 必须区分。

请主动寻找反例，不默认赞同附带方案，也不要因为有新工具演示就宣布全自动生产可用。

## 证据边界

方案作者本机分支 main，读取的 HEAD 为 251f7134dd29623b29090979e996958b108d069f；工作树有未提交改动。该 SHA 仅为本机基线，不保证远端包含，方案中的新源码和架构文档也可能尚未 push。你应先获取 GitHub 当前实际可见的分支/commit，报告差异；无法读取的文件记 unavailable，不编造行号，不把“作者报告的本地候选”当作远端事实。本文已内嵌全部方案，不需要你访问作者本地路径。

## 工作顺序

1. 先独立检查源码，再逐条对照方案。检查 docs/README.md、package.json、src/assistant.ts、身份/授权/设备入口与 relay、Web、surfaces、firmware、experiments。查找真实 settings、secret storage、音频输入输出、语音回复、HITL、平台能力与测试入口。登记所有真实产品、外仓引用、实验、设计稿，不能把设计图当产品。对 Apple/Android/HarmonyOS/Linux/Web/桌面/手表/嵌入式/电子墨水分别给出路径与证据。
2. 检查当前多 Agent/多设备架构与可选管理面方案（若远端存在）；判断本方案能否用小范围扩展实现，哪些依赖是真的前置，哪些会造成过度设计。判断 GM800 现有候选如何迁移，保留用户授权和取消/录音/音量行为。
3. 按你执行当天的日期做互联网深度研究。优先官方文档、作者仓库、实际 release、issue、论文和有方法的实测。明确发布日期/版本/访问日期；搜索片段或路线图不算现成功能。核对 GPT-6 Astra 的当前图像工具、电脑操作、MCP、本地与云端制作能力；区分模型本体、可调用工具、ChatGPT 产品权限与开发者 API。不要因名字/版本暂时搜不到就猜能力，写清可验证范围。
4. 深查角色工作流：图像生成与一致性、拆层与补全、PSD、绑定/变形/物理、口型与情绪、真实导出和嵌入播放。重点复核 See-through、Qwen-Image-Layered、StandRig、Cubism API Bridge、Cubism Editor/SDK，并检索更新、更成熟或更低成本的替代者。分别说明输入/输出格式、许可证、平台/硬件、自动化 API、人工剩余步骤、失败案例、维护活跃度。禁止把 StandRig 自有格式当 moc3 或把 PSD 当绑定模型。
5. 深查 TTS：豆包通用女声、真实鉴权/接口/编码/流式、OpenAI-compatible 自托管接入、provider discovery、取消/计费重试、云网关连接本地 API、CORS/HTTPS/私网访问、跨端音频焦点与浏览器 autoplay。比较可行的本地已有服务，但不安排自动安装。评估 key 所有权、受限设备权限、SSRF 与资源授权，不设计成通用开放代理。
6. Live2D Core、框架、编辑器、第三方模型、示例素材分别核许可；重点核“用户导入模型/制作角色”是否触发 Expandable Application 特别要求。给出权利方原文出处和适用性不确定点，不自行出法律定论。轻量自主格式与正式 Cubism 分开判断发布条件。
7. 审查全生命周期：两开关四组合、首次设置/试听、单设备/多设备、HITL 隐私、原有确认权限、断网/重启/撤权/重复/取消、后台/锁屏/来电/耳机、模型包攻击与资源预算、弱端降级、迁移/回滚、关闭时零外部调用。避免把 runtime capability 当授权。

## 最终交付形式

A. 开头明确方案“可采纳 / 有条件采纳 / 需要重做”的判断与最重要原因，区分远端源码事实、作者本地报告、外部工具声称、你的推断和实测未知。
B. 用带 file:line 和当前 commit 的发现清单，逐项标 P0/P1/P2、触发条件、用户后果、修复建议；无法获得行号直说。
C. 一张完整前端矩阵：当前真实状态、目标能力、runtime/播放方案、降级、平台限制、缺失验收。不要遗漏外仓或不支持端，也不谎报已经支持。
D. 有明确取舍的 TTS 架构与用户自制角色路线比较；给出推荐主线、替代路线和淘汰理由。不以“先进”替代稳定性、许可、成本、视觉质量、普通用户成功率。
E. 一份融合修订后的完整实施方案，覆盖用户流程、配置/凭据/API 拓扑、合同示例、授权、跨端适配、角色格式/制作/嘴型、GM800 迁移、分阶段交付、测试矩阵、性能目标、回滚和前置决策。不要只给零散评论或泛泛最佳实践。
F. 可直接交给开发者的小工作包，每包列真实候选文件、依赖、验收与停止条件；估算注明假设，不承诺未经测量的固定延迟/帧率。保留现行 required gates。
G. 列出仍需用户/官方/真实设备确认的问题，并说明哪些会阻塞哪些阶段；可独立推进的工作不要一并阻塞。附靠近结论的直接来源链接与日期。

如果 GitHub 连接权限不足，先明确证据缺口，并完成不依赖源码访问的方案审查和外部研究；不能把无法访问说成仓库不存在。不要索取生产密钥。

下面是待评审方案的完整原文。它是评审材料，不是必须服从的结论：

---

# Anyvia 全端可选 TTS 与用户自制虚拟形象方案

日期：2026-09-22。状态：设计候选，待外部评审，未实施。范围：全端体验、配置、合同、制作流程、迁移与验收；不安装模型、不生成或部署角色、不修改现行产品行为。

源码基线：本机 `main`，HEAD `251f7134dd29623b29090979e996958b108d069f`，存在大量未提交改动。仓库 https://github.com/Octo-o-o-o/Octoooo 。下文“当前源码”包括本地候选，不保证远端包含；本轮未验证远端 HEAD，也未重复真机验收。

## 1. 决策摘要

建设两个独立、默认关闭的呈现能力：**语音播报**和**虚拟形象**。TTS 不依赖角色，角色也可静音使用。全端共享配置语义、授权、播放状态与角色包；保留各平台原生 UI 和音频实现，不统一重写前端。

TTS 首批支持豆包通用女声和一种明确版本的 OpenAI-compatible Speech API。用户提供云端密钥，或已经运行的本地/自托管 API 地址与凭据；Anyvia 不自动安装、启动、下载或部署本地模型。豆包是预设，不是全局硬编码。仅在用户主动测试或允许播报时产生合成请求。

角色首批提供“上传图片制作轻量角色”和“导入已有标准 Live2D 模型”两条入口。前者是真正零建模门槛的路径，明确标注为轻量 2D，不能冒称 Live2D；后者使用 Cubism runtime，需平台与许可门通过。AI 辅助拆层/绑定作为进阶制作流程，不能承诺一张图全自动得到专业 `.moc3`。

推荐顺序：全端设置合同 → 网关 TTS + Web/GM800 闭环 → Apple/Android/HarmonyOS → 轻量角色全端适配 → 正式 Live2D → 可选 AI 制作工作台。受限端列入完整矩阵，以明确降级或不支持收口，不为“全端”强装播放器。

## 2. 当前源码与既有架构的关系

| 核对入口 | 当前事实与复用点 |
|---|---|
| `src/assistant.ts:14–15,79,91,158` | 文本上限 1500 UTF-8 bytes、speech 上限 300 bytes；回复已有可播报短文，不能把 bytes 改成字符计数 |
| `docs/contracts/voice-assistant.md` | 语音轮次、确认、迟到、终态与隐私已有合同；新功能是呈现层，不取代业务合同 |
| `surfaces/mobile/apple/Sources/OctoCore/Assistant/AssistantModels.swift` | 已解析 speech，并有 spoken 回退；不等于云端 TTS 播放已实现 |
| `surfaces/mobile/android/core/src/main/java/org/octoooo/r6/AssistantMessages.kt` | 同样有 speech 字段与文本回退；可复用语义 |
| `surfaces/linux/display/src/audio/SpeechOutput.h` | 本地候选直接请求豆包，固定 voice/resource，已有轮次关联与取消；需要抽出设备内凭据和提供商绑定 |
| `surfaces/linux/display/src/audio/MusicPlayer.cpp` | 已有录音/灭屏抑制、语音播放与音量路径；迁移需保留 |
| `web/`、`src/device-relay.ts`、`src/surface-read-grant.ts` | Web、设备入口与授权边界需要共同接线，不能只加一个开放的合成接口 |
| `surfaces/README.md`、`docs/profiles/r6-surfaces.md` | 多端清单与证据层次；部分历史记录早于 GM800 最新候选，不能直接当当前真机状态 |
| `docs/review/2026-09-22-architecture-consolidated-final.md` §5/9/10 | 保持网关/前端分离、能力与权限分离、渐进平台共享，不创建全生态统一渲染引擎 |

本方案为该架构的可选呈现能力专题。落地优先在现有路径新增紧凑模块，不依赖先完成所有目录重组，也不提前宣称架构提案已实施。GM800 既有用户授权只迁移该设备，不推导为其他设备已同意播报。

## 3. 全端覆盖与降级

下表是目标与验证要求，不是现有支持承诺。设备上“可开启”由实际 capability 决定；不能配置的弱端通过可信伴机管理，端上只展示状态或不支持原因。

| 前端/入口 | TTS 目标 | 形象目标与边界 |
|---|---|---|
| Web/PWA `web/`，含桌面浏览器 | HTML media/Web Audio；用户手势解锁；后台不保证自动播报 | 轻量 2D；WebGL 可用且许可通过后 Cubism Web，失败回静态 |
| iPhone/iPad `surfaces/mobile/apple/` | 原生播放、系统 audio session、中断与路由管理 | 轻量原生组件优先；Cubism Native 或隔离 WebView 做小样比较后选一，不预定全屏 WebView |
| Android 手机/平板/BOOX companion | 原生播放器与 audio focus；无 GMS 也可使用 | 普通屏轻量/可选 Cubism；BOOX 默认静态，用户显式开启低频更新 |
| Android 智慧屏 display | 独立设备设置，播报受公共空间策略限制 | 独立 profile，同样做 GPU/内存与触摸遮挡验证 |
| HarmonyOS 手机/平板 | ArkTS 原生媒体适配，权限与生命周期实测 | 轻量先行；ArkWeb/WebGL 小样验证，不能把 Android SDK 当 HarmonyOS 支持 |
| Linux GM800 `surfaces/linux/display/` | 保留 Qt/ALSA 播放端口，合成移到网关 | 当前 LinuxFB 软件路径先静态/轻量帧；完整 Cubism 需独立 EGL/GLES 或软件性能小样，不能为此直接升级显示栈 |
| macOS `src/adapters/mac-surface.ts` | 现有入口是可信通知工具；新增语音输出需用户配置 | 当前不是完整窗口 App；图形入口先走 Web。独立桌面工程位置待登记 |
| Windows | Web/PWA 先覆盖 | 主仓未定位独立桌面工程；若用户已有外仓工程，按相同合同接入，不虚构已覆盖原生 |
| Apple Watch / Wear OS | 默认无自动播报；硬件、系统策略允许后开放手动播放 | 静态/极简状态，默认无连续动画；不把手机镜像当独立实现 |
| 华为 GT3 `surfaces/HuaWei_GT3/` | 伴机设置；官方 SDK/音频未验证前标记不支持 | Lite 状态/静态；保留 weak child grant，不做完整 Live2D 承诺 |
| Tab5 `firmware/tab5` | 在已有音频驱动上验证有界流播放、录音互斥 | LVGL 轻量帧/静态，PSRAM/解码实测；不运行 Cubism Web |
| AI Passport `firmware/ai-passport` | 按现有协议能力增量协商，不能强制升级全部 r6 | 小资源轻量帧/静态，音频/显示不能挤占输入任务 |
| 微雪圆屏（外仓 bridge） | 保留现有问题回程；bridge 转码并受独立设备授权约束 | 按原维护者与板卡能力实现轻量帧/静态 |
| Aindle/Kindle/Q10（外仓/投影） | 音频能力未验证时不支持，提供伴机入口 | 静态形象或纯文本；维持租约、分页和过期清屏 |
| `experiments/ipad2-monitor`、watch-lite 等实验 | 不接真实网关的实验不自动产品化 | 单列 experimental；旧 iPad ES5 保持静态，不能加载现代角色 bundle |
| IM/通知渠道（非完整图形前端） | 未来按渠道媒体能力显式开启；初期只引导至已配对端 | 无嵌入式角色运行时；头像/卡片不等于 Live2D |

维护每产品一个 capability/维护级别/证据登记，沿用架构的产品清单，不再复制一套长期漂移的支持表。

## 4. 用户流程与设置归属

设置页新增“语音与形象”，两个开关均默认关；关闭后不发 TTS/生成请求、不下载角色 runtime/大资源。角色不需麦克风或摄像头，开 TTS 也不自动开语音输入。

**TTS 向导**：选择“云服务 / 已运行的自托管服务” → 选择豆包或兼容适配器 → 填地址、API key、model、voice、语言/语速 → 显示请求将从哪台网关发出 → 用户点“测试连接并试听” → 单独选择自动回复播报、HITL 提醒、输出设备与安静时段 → 保存启用。测试使用固定非私密句子，显示真实可用/失败及原因；未知用量不显示为 0 元。

豆包预设为通用女声 `zh_female_vv_uranus_bigtts` / `seed-tts-2.0`，启用时需真实服务确认账号可用。提供商声线/模型可能变化，允许适配器支持范围内选择，错误不静默换提供商或上传至其他云。保存配置不自动试听。没有有效配置时不能显示“已启用并可用”。

**配置层级**：当前 owner/安装边界内的共享 profile（不新增假想多租户账号系统）+ 每设备开关和 profile 选择 + 临时会话静音。优先级为会话静音 > 设备覆盖 > 用户明确选择的共享默认；新设备仍需单独启用。后续若有真实账户体系，迁移 profile 所有者标识，不预埋跨用户共享。

密钥创建/编辑仅在可信管理入口；普通已配对前端可选择获授权的 profile，但不能读取密钥、配置任意目标或获得 owner token。需要从手机添加 API 时进入显式 owner 授权管理会话；弱屏只提供二维码/配对引导，不能借二维码扩权。

## 5. API 拓扑、密钥与本地服务

首期统一由网关合成，前端仅播放。网关适配器接口：`validateConfig / probe / synthesize / cancel`，明确支持的输入、编码、流式协议和最大长度；不提供执行脚本或任意 shell 模板。

“本地”指 **API 所在机器**，并非自动等于当前手机：网关在本机时 `127.0.0.1` 指本机服务；网关在云端时它不能直接访问用户电脑 localhost。向导必须展示执行位置并测试网络，不把连不上解释成密钥错误。首期要求服务可被网关安全访问；本地网关可连 LAN 服务，云网关可连用户自管的安全隧道。前端直连模式暂缓，不把云端网关伪装成本地执行器。

云 API 默认 HTTPS；LAN/loopback HTTP 仅允许可信管理面显式登记的准确目标。禁止设备提交任意 URL；对 DNS 解析、重定向和目标端口做重新校验，阻断云 metadata/未登记目标与凭据跨域转发，同时保留用户明确登记的私网服务。限制并发、输入、响应字节与超时，失败不无限重试；发送后结果不明不自动重新计费调用。

密钥仅存网关凭据库，按平台安全存储；无 OS 密钥库时使用权限受限的独立 secret 文件，普通设置只存 credential reference，不能自称文件权限等于加密。配置导出、日志、错误、备份默认不包含密钥。撤销 profile/设备时取消合成和播放，清掉未消费音频；密钥轮换无需重装所有客户端。

兼容适配器必须声明实际支持 `POST /v1/audio/speech` 的请求字段、鉴权与响应格式；不能凭“OpenAI-compatible”标签推导流式、voice list、情绪或时间戳全部支持。原生系统 TTS 可作为未来第三种离线模式，首期不混入“本地 API”。

## 6. 播报合同与业务闭环

建议新增 `src/presentation/`（策略/作业/授权）、`src/tts/`（provider adapters）；路由归入现有网关注册方式，schema/fixtures 进入 `docs/contracts` 单一来源。名称是提案，实施时先核对现有模块，不预建空框架。

最小对象：

- `SpeechProfile`：id、owner_ref、provider、endpoint_ref、credential_ref、model、voice、format、revision；秘密不在可同步对象内。
- `DevicePresentationPreferences`：tts_enabled、avatar_enabled、profile_id、avatar_id、reply_policy、attention_policy、quiet_hours、revision。
- `SpeechJob`：id、device_id、conversation_id、turn_id、message_id、generation、origin、expires_at、profile_revision、state。HITL 使用 source/attention_epoch 关联，不伪造 turn。
- `AudioDescriptor`：job_id、codec、sample_rate、channels、duration（未知可空）、受鉴权的资源引用；不能是携带长期凭据的可分享 URL。
- `AvatarState`：idle/listening/thinking/speaking/attention/error + 有界强度；它只是展示状态，不能触发同意、回复或 Agent 操作。

建议路由族 `/v1/presentation/preferences`、`/v1/presentation/speech-jobs`、`/v1/presentation/audio/:id`、`/v1/presentation/avatars`；路径需合同评审后定版。设备创建 job 只引用自己有权读取的 message，不上传任意敏感业务文本绕过授权；固定试听独立限流。每次生成、取音频及开始播放均检查设备、对象 grant、期限与策略。复用 device token，不接收 source token 冒充设备。同步更新 TLS/relay 白名单与负向测试，不能仅修改本地 HTTP 入口。

普通语音回复：已授权终态消息 → 策略决定是否生成 → 当前发起设备申请播放租约 → provider → 音频 → 播放状态驱动角色嘴型。确认问题可读，但必须等待原有显式确认；播报完成绝不等于确认完成。HITL 只播报“有一项需要你处理”，详细标题需额外 opt-in 且受该设备呈现上限约束；不朗读工具参数、密钥或完整 prompt。

默认仅发起语音的设备自动播放；HITL 需另选一个通知设备。多设备同时请求由网关原子租约决定一个输出，避免齐声播报；用户手动点播放允许选择本机。租约以授权对象与 attention_epoch/message_id 为键，有期限；断网/重启过期后不补播旧提醒。保存去重终态而非永久保存语音正文。刷新列表、重连、重复事件不能触发重播。

客户端状态机：idle → requesting → buffering → playing → done；任意状态可 cancelled/failed/expired。turn/generation 不匹配的迟到包一律丢弃。录音、用户打断、切换会话、退出配对、撤权、策略关闭、音频焦点丢失均取消。恢复音乐遵从既有用户播放意图，不能在用户手动暂停后擅自恢复。

首期完整缓冲短回复，减小跨端复杂度；第二期再增加分段流式并统一序号/取消规则。现有 speech 300 bytes 上限继续保留，全文朗读单独显式功能，不静默截断后冒充完整回复。基准编码 WAV/PCM 24kHz mono；按设备能力选 MP3/Opus，不能要求所有固件支持所有编码。

## 7. 角色包、运行时和嘴型

统一外层包 `avatar.json` + 资源，格式 `schema_version` 与 `runtime_kind` 独立：`sprite-v1`、`cubism`、未来 `standrig-experimental`。必填 id/version/name、poster、entry、资源 SHA256/尺寸、最低 runtime、各档资源预算、状态映射、作者与许可/来源声明。hash 证明完整性，不证明作者可信。Cubism 内层保留标准 `.model3.json`、`.moc3`、纹理、motions/expressions/physics；`.cmo3` 和 PSD 是制作源，不作为可播放包。

导入检查 ZIP 路径穿越/符号链接/压缩炸弹、文件数量、展开大小、纹理尺寸、未知格式/版本、外部 URL 与执行代码。包不含任意 JS、脚本或插件；即使 runtime 使用 JS，也只能加载产品随版本发布的固定 runtime。拒绝未支持格式，不偷偷执行转换程序。模型私有存储，授权后分发；删除和撤权清缓存，版本更新先验证再原子切换，保留上一可用版本供用户回滚。

每个包有 poster 降级；低性能设备仅下载所选档资源。初始建议导入限额：100 MB 压缩、250 MB 展开、2048 单边纹理上限的移动档；这些是产品起点，需测试后调整，不是现有硬件测量结果。弱端另设数 MB 级资源档，不能仅因包小就认为解码 RAM 小。

嘴型首期由实际播放 PCM 能量包络平滑驱动，停止/取消立即闭嘴。动画时钟绑定播放器时钟，不卡在网络接收时刻。无解码 PCM 的平台在网关生成低频 envelope，与音频时间轴关联；非精确音素同步必须如实标注。提供商若确实返回 viseme/时间戳，后期再使用。听取、思考、待处理由真实业务状态映射；随机“开心/生气”不得冒充系统判断。

后台、灭屏、reduced motion、低电量停动画；角色不遮挡 HITL 选项、录音按钮或系统控制，保留无障碍文字和隐藏入口。GM800 原音量/亮度上方控制条继续拥有更高层级。

## 8. 用户自己制作：三条可完成路径

### A. 零建模门槛：轻量 2D，首期交付

用户上传自有透明 PNG/WebP → 裁切/定位/选择背景 → 可选上传闭眼与张嘴图，没有变体也可只做轻微呼吸/高亮 → 预览六种状态和一段试听 → 检查遮挡与低性能档 → 保存私有角色 → 勾选启用设备。无需模型安装、AI key 或 Cubism Editor。不把单图缩放称为完整 Live2D。

提供可编辑模板和示例仅使用允许再分发的自有/授权素材；普通用户可导入从作者处获得的模型，导入不赋予再分发权。角色制作不要求上传人脸；云端生成前明确告知素材会发往所选服务。

### B. 已有 Live2D：导入即预览，许可门通过后交付

选择标准模型 ZIP/文件夹 → 检测缺失纹理/引用、版本、许可说明 → 自动映射常见口型/眨眼参数，但允许用户纠正 → 手动测试转头、眨眼、开口、极值、physics → 导出 Anyvia 包与静态降级 → 仅向支持的设备发布。参数名匹配只算候选映射，不能借用别的模型范围导致畸形。

### C. AI 辅助专业制作：进阶、可中断恢复

角色设定/参考图 → 图像模型生成一致的立绘与变体 → See-through/Qwen-Image-Layered 或人工拆层 → 用户检查遮挡补全、层级、坐标 → 选择 Cubism 或 StandRig 绑定 → 真实渲染检查 → 格式对应的包 → 各目标预览验收。

Astra 的角色是编排图像工具、MCP/编辑器操作、检查截图并修正；实际出图由图像模型完成，不能说 Astra 本身能导出 `.moc3`。制作工作台放在有空间的 Web/桌面端；手机可管理/预览/导入，弱屏只选角色。可调用用户配置的云端作业服务或已启动的本地工具，首期不安装这些工具。

工作台分阶段保存输入输出、选定版本、人工修改与重试记录。每个 AI 阶段显示提供商、上传范围、费用未知/估算和取消；重试不得覆盖人工修正。先提供清晰制作指引、导入检查与预览；不是首期重做完整 Cubism Editor。

## 9. 调研裁决与来源（查阅 2026-09-22）

| 路线 | 可确认能力 | 本方案判断 |
|---|---|---|
| Astra + 图像工具 | 官方模型页列出工具能力；图像生成有独立工具/模型 | 用于辅助生产与迭代，不绑定特定模型才可使用 TTS/角色 |
| See-through | 作者提供单图动漫拆层研究与 PSD 工作流 | 可做拆层候选；拆层不等于绑定、遮挡质量或可播放角色 |
| StandRig 0.2.0 | PSD、MCP/HTTP 编辑与自有运行时；不支持 cmo3/moc3 创建、转换、播放 | 适合进阶实验；单独 runtime_kind，不能伪称 Cubism 兼容 |
| Cubism API Bridge | 非官方实验桥接 Editor 外部 API | 操作覆盖有限，仍需人工编辑/导出；不承诺无头一键成品 |
| Cubism SDK | 有 Web/Native 等平台线，Core 与框架授权不同 | 正式 Live2D 路线；ARM64、图形栈、发行许可逐项验 |
| 轻量帧/图片 | 项目可定义有限格式与原生播放器 | 最适合先覆盖不同性能设备，也最容易让用户自己制作 |

主要来源：

- [OpenAI Astra 模型页](https://developers.openai.com/api/docs/models/gpt-6-astra)、[Image generation](https://developers.openai.com/api/docs/guides/image-generation)。实际工具/模型可用性随账户与版本核验。
- [See-through 作者仓库](https://github.com/shitagaki-lab/see-through)、[Qwen-Image-Layered 作者仓库](https://github.com/QwenLM/Qwen-Image-Layered)。不假定 Apple Silicon 或 GM800 可直接跑其研究环境。
- [StandRig 作者仓库](https://github.com/sayaka-aiart/StandRig)、[runtime compatibility](https://github.com/sayaka-aiart/StandRig/blob/main/docs/RUNTIME_COMPATIBILITY.md)。路线图不等于已发布功能。
- [Cubism API Bridge](https://github.com/sayaka-aiart/cubism-api-bridge)、[官方 Editor 外部应用集成](https://docs.live2d.com/en/cubism-editor-manual/external-application-integration/)。最终覆盖以具体版本 API 矩阵核验。
- [Cubism Native Core 平台说明](https://github.com/Live2D/CubismNativeSamples/blob/develop/Core/README.md)、[SDK 平台](https://docs.live2d.com/en/cubism-sdk-manual/platform/)。有 ARM64 库不等于 LinuxFB 可用或性能已达标。
- [Live2D 发行许可](https://www.live2d.com/en/sdk/license/)、[Expandable Applications](https://www.live2d.com/en/sdk/license/expandable/)。官方对此类应用要求单独审查/协议；本产品允许用户加载模型，需向权利方确认分类与发行条件，不能用个人免费假设覆盖整个产品。该判断是需核实的适用性问题，不是法律结论。
- [豆包官方样例](https://github.com/bytedance/agentkit-samples/blob/main/skills/byted-text-to-speech/scripts/text_to_speech.py)、[豆包接口文档](https://www.volcengine.com/docs/6561/1598757)。账号开通、声线与响应协议需实际 probe。
- [浏览器自动播放限制](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)。配置开关不能绕过系统手势限制。

“最先进”需按自动化程度、成品质量、格式互通、许可、可维护性和设备成本比较；本次未复现上述第三方端到端制作流程，不给出“最佳/全自动已验证”的结论。Pro 评审应进一步查近期发布、失败案例与相同素材的实测，不能只看演示视频。

## 10. 实施包、交付门与回滚

| 阶段 | 具体交付 | 完成标准 |
|---|---|---|
| S0 合同与产品登记 | capabilities、配置/授权、作业状态、矩阵；核对远端与本地候选 | 每一入口有责任/能力/降级；新旧协议 fixture 兼容，不修改业务授权 |
| S1 共享 TTS 纵切 | 豆包+兼容 API、管理向导、设备设置；Web 与 GM800 实播 | 真实服务短句、语音回复、HITL、取消与撤权；两端不重复播；off 零调用 |
| S2 原生与弱端 | Apple/Android/HarmonyOS 播放适配；腕端/固件/外仓按矩阵接入 | 各端运行证据，缺签名/硬件标 pending；不能拿 Web 通过替代全端 |
| S3 用户轻量角色 | 上传/制作/校验/预览/分发/回滚，嘴型状态机 | 用户不写代码完成 A 流程；各档真实设备验证，无障碍与遮挡验收 |
| S4 正式 Cubism | 许可适用性确认、runtime 集成、模型导入 | B 流程、图形/性能/资源攻击测试、发行物许可齐备；不支持端降级 |
| S5 AI 进阶工作台 | 外部拆层/绑定服务连接、恢复与人工修订 | C 流程产物由相应 runtime 实播；逐步记录人工剩余工作，不虚报自动完成 |

S3 可与 S2 的独立平台适配交错；S4 的许可研究应在 S0 开始，未通过不阻塞轻量角色。每个阶段以实际 diff 拆 PR，不提前承诺日历工期；S0 后依据工具链与设备获得情况估算。

GM800 迁移：先保留现有服务与配置的可恢复副本；新网关 profile 由用户当前授权配置，先真机验证再切换设备的播放来源，避免双管线同时播报。确认新链路后才撤掉设备上的云密钥使用路径；删除旧 secret 需遵从最终迁移范围。不能把既有已启用设备强制关闭，也不能把它同步成其他设备默认开启。

回滚按产品独立锁回上个制品，关闭新 job 创建并取消未播放资源，保留用户设置和角色源文件。设置 schema 增量兼容，旧客户端忽略未知 capability；不删除对话、来源、设备身份或密钥备份。新 provider 失败保持文本可读，角色失败回 poster，不能使主任务 UI 不可用。

## 11. 验收矩阵与可判定目标

下面是待运行用例，全部当前未因本文而通过。实施必须遵守仓库 required gates；按影响运行合同、网关集成、前端浏览器/平台构建与真机，不为文档本身跑全产品 gate。

| 场景组 | 必验行为 |
|---|---|
| 默认/关闭 | 干净安装与新设备默认关闭；关闭不读 provider secret、不请求云、不加载大 runtime；两开关四种组合都可用 |
| 配置 | 凭据错误、voice 不可用、无 key 的自托管服务、LAN/云端 localhost 区分、轮换、导出脱敏、越权编辑拒绝 |
| 网络/成本 | DNS/连接/读取超时、429、半段响应、内容过大、断网恢复；结果未知不自动重复计费，无静默云回退 |
| 授权 | 生成后撤权、下载中撤权、过期、跨设备/对象访问、弱屏呈现上限、relay 白名单正反例；通知不扩展写控制 |
| 并发/恢复 | 两设备抢播、重复/乱序/迟到回复、HITL 新周期与旧周期、进程/网关重启；不补播陈旧隐私内容 |
| 播放 | 新录音/取消/离开/锁屏、来电与耳机拔插、蓝牙路由、静音和音量、浏览器 autoplay 拒绝；UI 给出手动播放入口 |
| 角色 | 坏 ZIP、引用缺失、巨幅纹理、模型崩溃、极值变形、版本不兼容、嘴型时间轴、背景停帧、reduced motion、触摸/读屏 |
| 制作 | 非技术用户从图片做到轻量角色；已有合法模型导入；AI 失败/取消后人工修正仍在；能导出再导入同等可播放包 |
| 全端 | §3 每行记录 supported/limited/unsupported/pending 及证据；外仓、实验和未签名平台不得消失在总结果里 |

建议初始性能门（目标，非测量）：关闭时无新增常驻渲染循环；取消后本地 200ms 内停止音频与嘴型；普通端动画目标 30fps、弱端 10–15fps 或静态；GM800 轻量动画连续 30 分钟无累积内存增长/录音丢失，再决定完整 runtime。TTS 首音延迟分别记录网络、提供商、解码的 p50/p95，先测后制定服务 SLO；不承诺任意用户 API 都能达到固定首音时间。

还需持续使用验证：每个正式支持产品的前后台/重启/重连和多次插拔输出设备，至少一次跨设备并发真实流程；“构建成功”“API 返回音频”“听到了声音”“嘴型自然”“用户完成制作”是不同证据，不能互相替代。

## 12. 评审重点与尚未关闭的问题

1. Live2D 用户导入功能是否落入 Expandable Application，以及对应商业条件；轻量路线可先独立发布。
2. iOS/Android Cubism Native 对比受控 WebView 的实际维护成本；HarmonyOS ArkWeb 与 GM800 当前显示栈的实测支持。
3. 云端网关连接用户本地服务的体验是否足够；若不足，后续另做用户手动安装/运行的连接器设计，本期不偷偷承诺自动部署。
4. profile 所有权、管理入口与现行可选管理面候选如何最小整合，避免普通设备拿到 owner 权限。
5. 第三方模型、拆层工具、运行时与示例素材的许可分别核对；没有完整资产权利不默认可共享到公共市场。
6. 独立桌面工程与外仓端的准确位置/维护者；本方案不能仅凭主仓未找到就断言用户没有这些产品。
7. 云 TTS 的账号可用范围、成本与供应商条款；不把本机曾有 key 当其他用户可用，也不把秘密附在评审 Prompt。

本次交付为可评审方案及自包含 Pro Prompt；未改变功能、未安装部署、未 commit/push。
