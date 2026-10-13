# Anyvia 全端可选 TTS 与用户自制虚拟形象
## 独立评审与可实施修订终稿

**评审日期：2026-09-22｜产品：Anyvia｜仓库：Octo-o-o-o/Octoooo**  
**裁决：有条件采纳。** 保留两个独立开关、网关合成、原生端播放、轻量角色优先、Cubism 单独准入的主线；必须修订身份关联、凭据消费授权、音频传输、跨端互斥和发行许可，不能把附件原稿直接当作已验证的实施合同。

本报告基于已连接 GitHub 的只读读取、附件原文和当日公开一手资料。没有修改仓库、创建 PR、部署、安装工具/模型、调用收费合成、取得用户密钥、启动第三方制作软件或进行真机测试。文中所有新 API、目录、预算和验收指标都是**修订建议**，不表示代码已存在或测试已通过。

---

## 阅读索引

| 对应交付 | 本文位置 |
|---|---|
| A. 裁决与证据分类 | §1—2 |
| B. 带 commit / file:line 的发现清单 | §3 |
| C. 完整前端矩阵 | §4 |
| D. 架构、TTS、角色制作路线取舍 | §5—7 |
| E. 融合实施方案 | §8—13 |
| F. 可交给开发者的小工作包与门禁 | §14—16 |
| G. 待确认事项与独立推进边界 | §17 |
| 对附件逐节裁决、证据和直接链接 | §18—19 |

## 1. 为什么是“有条件采纳”，而不是原样采纳

### 1.1 可以保留的产品方向

**Anyvia 应增加可选呈现能力，而不是再造语音 Agent 或角色制作引擎。** TTS 只朗读已有授权结果，角色只呈现实际业务/播放状态。两者不接管 Agent 控制、不改变事项已读状态、不成为任何审批依据。全端统一的是语义、权限和状态，而不是 UI 框架、音频驱动或渲染引擎。

推荐主线为：

> **现有身份与对象授权 → 明确的 profile 使用授权 → 网关短句合成 → 单一输出仲裁 → 平台原生播放 → 可选轻量角色。**

“用户自制角色”的第一条成功路径应是上传自有图片、配置少量状态图并发布到自己的设备。它不依赖 Astra、GPU、PSD、Cubism、摄像头或额外 AI 订阅。正式 Cubism 导入是另一条、受许可和平台门禁约束的路径。AI 拆层和绑定是第三条进阶路径，不应阻塞前两条。

### 1.2 原稿不能直接施工的关键原因

| 关键问题 | 修订结论 |
|---|---|
| SHA 相同不等于脏工作树相同 | 远端 `main` 与附件 SHA 一致，但 `SpeechOutput.h` 和 09-22 架构终稿在此提交下读取为 404；它们只能列为作者本地报告。 |
| 现有数据对象不统一 | `assistant.reply` 没有通用 `message_id`；新的 `AgentInput` 有独立消息、项目授权和不确定投递状态；来源观测没有现成 `attention_epoch`。新合同必须分别接入，不能只写一个笼统 message 引用。 |
| 能看结果不等于能消费别人的 TTS key | 除内容授权外，需要绑定设备当前身份的 profile 使用授权、触发策略和预算；不能让普通配对设备拿共享 key 做任意合成。 |
| 多设备租约不能保证物理“精确一次播放” | 网络分区、播放完成 ACK 丢失、设备离线撤权均有不可消除的观察盲区。默认选择“至多一个自动播放尝试，结果未知不自动转移补播”。 |
| 全缓冲没有区分服务端和弱端 | 网关可等完整短句生成完；ESP32 仍须有界接收/解码，不能要求整段音频常驻 RAM。 |
| 普通用户制作与正式 Live2D 发行不是同一问题 | PSD 不等于绑定模型；StandRig JSON 不等于 `.moc3`；Cubism 外部 API 不提供完整自动导出。Live2D 用户导入功能还涉及 Expandable Application 特别审查。 |

以上源码依据见 [R01]、[R03]、[R04]、[R08]；工具与许可依据见 [E08]—[E15]。本报告把安全缺口视为**拟议扩展的施工/发布阻断项**，不把尚未实现的接口描述成现网已存在的漏洞。

### 1.3 证据标签

| 标签 | 含义 | 使用规则 |
|---|---|---|
| **R：远端事实** | 在固定 commit 读取的源码、配置、目录 | 支持“代码存在/如何处理”，不自动支持“真机通过”。 |
| **D：仓库中的报告** | README、计划、历史验收记录 | 保留原日期和证据层次；与当前源码冲突时不能压过源码。 |
| **U：作者本地报告** | 附件明确报告但远端不可读的候选 | 不补源码、不编造行号，不默认为已部署。 |
| **E：外部证据** | 官方文档、作者仓库、release、研究者原始分析 | 功能声明不等于本轮实测；发布日期、版本、访问日分开。 |
| **Rcmd：修订建议** | 本报告的设计选择、风险推断、目标 | 不伪装成既有规范、实现或测量结果。 |
| **Unknown：未验证** | 账号开通、特定 SDK 包、真机、性能、自动制作成功率 | 明确对应验证门，不用“应该支持”替代。 |

## 2. 实际源码基线及差异

### 2.1 固定快照

本轮初始读取到：

```text
main = 251f7134dd29623b29090979e996958b108d069f
feat/optional-management-console = 19dc6be7a1c153c38d9b424ef14dd5b3e7b89d28
main 相对上述管理面提交：ahead 5 / behind 0
附件作者本机 HEAD = 251f7134dd29623b29090979e996958b108d069f
附件作者工作树 = 有未提交改动，内容不能由 HEAD 推导
```

此后本文主仓源码结论均锁定 `251f7134dd29623b29090979e996958b108d069f`，简称 **M**，不是随时浮动的 `main`。这里的“当前”指评审开始时的已固定快照，不承诺交付瞬间远端没有新提交。[R01]

还可见 `codex/ai-monitor-r8-integration`、`codex/watch-lite-prototype`、`feat/contract-1.1.0`、`feat/tab5-firmware` 等分支。本专题无需为了“统一”把所有分支合并。可选管理面提交已是 M 的祖先，不是必须先独立迁入的前置项目。

### 2.2 需要纠正的源码/文档混淆

| 材料/路径 | 此次结果 | 本报告如何使用 |
|---|---|---|
| `docs/README.md`、`package.json`、`src/assistant.ts` | 可读 | 文档入口、现行 gate、助手对象与字节上限。 |
| `src/authorization.ts`、`src/surface-read-grant.ts`、`src/presentation.ts` | 可读 | 复用绑定身份、授权代数、呈现裁剪，不再造授权体系。 |
| `src/device-ingress.ts`、`src/device-relay.ts` | 可读 | 新设备 API 必须同步本地/TLS/relay；不可只开本地 HTTP。 |
| `src/agent-input.ts` | 可读；已经有真实项目控制代码 | 当前支持范围是代码中的专用 Codex 控制实例及独立项目授权，不等于所有 Agent 都可控制。 |
| `surfaces/linux/display/src/audio/MusicPlayer.cpp` | 可读 | 已有录音/灭屏抑制、播放意图、音量路径。不能据此推导已有网关 TTS。 |
| `surfaces/linux/display/src/audio/SpeechOutput.h` | **unavailable：M 下读取 404** | 不使用附件的本地行号，不判断其实际 key 存储和取消实现。 |
| `docs/review/2026-09-22-architecture-consolidated-final.md` | **unavailable：M 下读取 404** | “符合该架构 §5/9/10”只能算附件自述，不构成远端规范依据。 |
| Apple / Android 的 `AssistantModels` / `AssistantMessages` | 可读 | 两端已有 `speech` DTO；Android 回退未做同等字节限制，见 F05。 |
| Harmony `CredentialVault.ets` | 可读 | 实际为 `AssetStoreKit`，不能沿用历史文档的“HUKS 实现”措辞。 |
| `experiments/`、`web/design-demos/` | 实验/设计入口可定位 | 不登记成正式支持产品，不让 mock 截图充当运行证据。 |

源码优先级示例：历史 README 仍有“没有把回复接入真实 Agent”的表述，但 M 已加入 `AgentInput` 专用控制路径；这**不意味着所有旧弱设备的 `test-inbox` 自动升级**。同样，历史语音合同中的设备入口白名单描述不能覆盖 M 的 `deviceSocketAllowed` 中新增的受限项目音频消息。[R02] [R04] [R05]

### 2.3 外仓不是空白，也不能假设已经统一接入

| 外仓 | 本轮固定远端 commit | 实际读到的范围 |
|---|---|---|
| `Octo-o-o-o/aindle` | `0255ccb902b449f09bed3ed6627e08921b08d3f8` | Aindle hub、HTML/PNG 和 Kindle/FBInk 路线；README 明确 mock 与只读。 |
| `Octo-o-o-o/q10-lab` | `d11b2d1f204686c92704d744882e2c42b799a039` | 单台 Q10 实验室、`ai-terminal/q10_monitor.py`、Term49 文本界面。 |
| `Octo-o-o-o/round-agent-monitor` | `150ffae10c369020e2182056a523b68734c84312` | 圆屏、host bridge、受支持 Claude 问题回程；**播报在 Mac，板载喇叭播报尚未实现**。 |

三者均实际通过 GitHub 连接读取，不是因主仓没有目录就判断不存在。本次未对外仓做完整安全审计，也没有把主仓文档中的本地 r6 候选默认为这些远端已经具备。[R23] [R24] [R25]

## 3. 发现清单：P0 / P1 / P2

**严重级别说明：** P0＝相关功能开放前必须消除的权限、泄密、资源执行或发行阻断；P1＝应在该阶段验收前解决的正确性/可靠性问题；P2＝产品化与维护问题。`新增风险` 表示对候选设计的条件性判断，不表示现有线上已被证实可利用。

表内主仓 `file:line` 均为 M。链接跳到原始文件真实范围，不使用连接器 JSON 包装层行号冒充源码行号。

| ID / 级别 / 类型 | 证据位置 | 触发条件与用户后果 | 修订与验收要求 |
|---|---|---|---|
| **F01 P0 新增风险**：内容授权与 key 使用权混同 | `src/authorization.ts:8–26,60–109`；`src/agent-input.ts:84–96` [R06][R04] | 普通设备可读某结果，却能任意选 owner 的 profile 反复合成；造成费用或第三方数据外发。 | 增加绑定 `binding_id + authorization_generation` 的 profile-use grant；还要检查对象、触发类型、同意和预算。拒绝设备传任意 URL/正文/鉴权头。 |
| **F02 P0 新增风险**：音频/角色资源绕过裁剪 | `src/presentation.ts:9–32`；`src/surface-read-grant.ts:1–35` [R07][R09] | 高敏全文先生成音频，再把同一 URL 发给 summary 设备；UI 虽脱敏但声音泄密。 | **先按目标设备裁剪，再合成**；音频缓存不跨不同呈现授权复用；取资源重新校验身份、对象与有效期。HITL 默认固定泛化句。 |
| **F03 P0 新增风险**：自托管地址变开放代理 | `src/device-ingress.ts:18–29`；`src/private-fs.ts:24–43` 为接入/私有持久化复用入口，SSRF 新逻辑尚不存在 [R05][R10] | 设备提交目标 URL、重定向或 DNS 变更使网关访问 metadata/内网后台，或向第三方转发 key。 | owner 准确登记 endpoint；解析/拨号目标一致；阻断 metadata、用户信息段、未登记端口、跨域重定向；不继承系统代理环境，不开放任意 headers。 |
| **F04 P0 发布阻断**：用户导入 Cubism 的许可分类未关闭 | 外部官方条款，**无主仓源码行号** [E13][E14][E15] | 将“个人/免费”误当无限导入模型应用豁免；公开分发时许可条件不成立。 | 向 Live2D 提交产品范围，取得书面分类/适用条件；未通过不公开发布 Cubism 功能。纯自主 sprite 不被此项整体阻塞。 |
| **F05 P1 现有不一致**：Android 回退读全文 | Apple `AssistantModels.swift:28–33`；Android `AssistantMessages.kt:32–34`；`src/assistant.ts:14–15` [R11][R12][R03] | `speech` 缺失时，Apple 截到 300 UTF-8 bytes，Android 直接返回 text；接云 TTS 后时长、费用、朗读范围不同。 | 网关统一生成有界口语文本；两端用同一 UTF-8 fixtures；保留省略提示，不宣称全文已读。 |
| **F06 P1 合同缺口**：混用三类来源 ID | `src/assistant.ts:65–101`；`src/agent-input.ts:9–20,45–57`；`src/source-observations.ts:8–36` [R03][R04][R08] | 把 conversation/turn 当永久 message；把 observation_id 当提醒周期；会造成错读、越权或每次轮询重复提醒。 | 定义 discriminated union：assistant_reply / agent_message / attention；由网关签发短期 opaque ref，分别走原业务授权。 |
| **F07 P1 现有冲突点**：全局杀 `aplay` | `surfaces/linux/display/src/audio/MusicPlayer.cpp:184–211` [R13] | 音乐恢复执行 `pkill -x aplay`，可能杀新 TTS 或非 Anyvia 音频。 | 只管理本程序拥有的播放器句柄/PID；统一录音/TTS/音乐仲裁，不能保留全局进程名终止。 |
| **F08 P1 传输缺口**：relay 超时与鉴权播放未落实 | `src/device-relay.ts:33–65`；`web/app.js:68–150` [R14][R15] | 同步等待外部合成超过 relay 的 10 秒请求超时；或 `<audio src>` 无法带设备 Authorization，开发者转而把 token 放 URL。 | 合成创建立即返回 202；轮询短请求；Web 认证 fetch 有界 Blob 后播放并撤销 Blob URL。无长期带密钥 URL。 |
| **F09 P1 新增风险**：“抢到租约”被说成精确一次 | `src/agent-input.ts:45–57` 的重启不确定态可借鉴；播报租约未实现 [R04] | A 已播但 ACK 丢失，B 接管重播；撤权时 A 离线仍握有已下载声音。 | 自动尝试持久化、fencing/期限、unknown 不自动补播；承认离线/已交付字节不能远程瞬时追回。 |
| **F10 P1 证据缺口**：GM800 按未推送实现迁移 | `SpeechOutput.h` **unavailable，无可引用行号**；已读 `MusicPlayer.cpp:138–154` [R13] | 将不存在于 M 的设备直连实现删掉/替换，或给所有设备继承其授权。 | 远端版本走新增；只有确实部署本机候选的准确设备走迁移。用户同意仅绑定原设备，切换时互斥。 |
| **F11 P1 资源预算**：弱端完整缓冲 | `firmware/ai-passport/components/bsp/include/bsp_audio.h:10–27`；`firmware/README.md:5–9` [R16][R17] | 24kHz/16bit/mono 30 秒约 1.44 MB，叠加纹理解码可能压垮设备；切采样率错误会变调。 | 服务端完整合成、设备有界拉取；格式切换 close/open；按实际空闲堆和任务余量设 ring/纹理上限。 |
| **F12 P0 新增风险**：模型包与 owner Web 同源执行 | `web/app.js:74,127–150`；新 importer 尚未实现 [R15] | 模型携带脚本/外链/解压炸弹；或恶意模型触发 native decoder，触及管理凭据或拖垮网关。 | 限定格式、拒绝脚本/外链、隔离解码、解析预算、固定 runtime；不把“SHA256 一致”当可信内容。 |
| **F13 P1 外部成熟度**：绑定/导出链路被高估 | StandRig/Bridge 当前 README 与兼容策略，**非主仓行号** [E08][E09][E10] | PSD 能打开就被标记成成品；Bridge commit 被当 save/export；旧 StandRig 模型切 runtime 变形。 | 显示真实产物类型；导出→重导入→目标 runtime 回放为强制关；StandRig 仅实验且固定 evaluator。 |
| **F14 P1 生命周期**：平台媒体会话竞争 | Apple `App/VoiceSheet.swift` / `DisplayMedia.swift` 的音频会话调用已检索；此项不伪造未逐段编号的行号 [R18] | 独立创建录音/音乐/TTS 三个 session 管理器，导致来电后误恢复、录音打断失灵。 | 每安装一个 audio coordinator，所有播放/录音通过它；丢焦点、拔耳机、锁屏按策略终止，不自行扩后台权限。 |
| **F15 P2 事实维护**：历史支持表滞后 | `surfaces/README.md:1–33`；`CredentialVault.ets:1–25`；外仓 README [R19][R20][R23] [R24] [R25] | 把 Harmony 写成当前 HUKS，把 Mac 通知当桌面 App，把圆屏 host 播报当板载音频，把图稿当原生产品。 | 单一产品登记包含代码、维护级别、构建/模拟器/真机证据，不重复维护第二套“已支持”列表。 |
| **F16 P1 语义冲突**：“关闭零调用”与主动试听 | 附件 §4/§11 的设计条件，**非已实现源码** | 默认关闭时用户无法测试，或保存配置偷偷触发收费探测；avatar-off 又被解释成整个网关不联网。 | 区分后台运行与明确的一次性试听/制作授权；关闭时该功能零后台外调，不阻断原本启用的 STT/业务同步。 |
| **F17 P1 产品权限**：模型能力被当成 ChatGPT 权限 | OpenAI 模型页与 ChatGPT MCP 说明 [E01][E03] | 推断 Pro + Astra 能直接操作本机 Cubism/stdio MCP，工作台路线实际上无法执行。 | 按宿主可调用工具、账号权限、网络可达性分别检测；保留人工文件流和已有本地 CLI/MCP 客户端路线。 |

### 3.1 真正前置与不必要的前置

**真正前置：** 固定基线；补清上述授权/对象关联；能在现有 owner 入口保存 profile；播放器能带认证获取资源；Web/GM800 有真实取消闭环；发布正式 Cubism 前有许可与目标 SDK 包证据。

**不需要前置：** 重组整个 monorepo、统一所有 UI 引擎、把所有 Agent 变成同一执行后端、新建账户/组织多租户、先接全部手机推送、先完成所有弱端、自动安装模型、先搭建通用 AI 制作平台。S3 的本地图片制作也不依赖 TTS 真实服务可用。

## 4. 全端矩阵：当前状态与目标必须分列

**全表约定：** 当前的“代码/历史记录存在”不等于本次端到端通过。TTS/头像目标尚未因本报告而成为 supported。证据等级为 code / build-report / simulator-report / device-report / unknown；发布状态另为 supported / limited / unsupported / pending / experimental。

| 产品/入口与真实路径 | 当前真实状态、证据 | TTS 目标与 runtime | 形象目标与降级 | 平台限制与缺失验收 |
|---|---|---|---|---|
| **Web** `web/app.js`,`web/index.html` | 真实配对/设备视图/owner 管理入口；不是全部设计稿页面 [R15] | 认证 fetch→Blob→HTML media / Web Audio；先前台短句 | sprite-v1；许可通过后固定版本 Cubism Web；失败静态 | 首次手势、拒播 UI、切标签/页面卸载、三引擎；PWA 安装能力不能仅从网页存在推导。 |
| **桌面浏览器 Windows/macOS/Linux** 同 `web/` | 可作为网页访问入口；不等于原生桌面安装包 | 同 Web；系统混音/耳机路径另测 | 同 Web；后台不保持续动画 | 每 OS 主流浏览器实机；不要把同一 Web gate 重复统计成三套 native 完成。 |
| **iPhone** `surfaces/mobile/apple/App/`、`Sources/OctoCore/Assistant/` | SwiftUI、speech DTO、VoiceSheet/媒体代码；历史签名/设备记录需按制品读 [R11][R18][R19] | AVAudioSession + 原生播放器；复用统一 audio coordinator | SwiftUI/原生 sprite；Cubism Native 小样优先，再比较隔离 WebView | 中断、锁屏、静音键预期、蓝牙、路由变化；不得把 Siri 自带播报与 Anyvia 云 TTS 双播。 |
| **iPad** 同 Apple 工程 | 共用核心，独立布局/使用场景 | 同 Apple；本期默认前台 | 自适应区域 sprite；Cubism 同一平台线 | 分屏、窗口调整、后台恢复和触摸遮挡；不拿 iPhone 通过代替 iPad。 |
| **Apple Watch** Apple 工程独立 watch target | 正式端代码与历史模拟器记录；不同于 watch-lite；受限身份 [R19][R21] | 默认不自动播；前台明确点播放后按型号/OS 验证 | poster / 极简状态，不做持续 Cubism | 独立配对、真实 speaker/蓝牙、腕降/后台、无回发扩权；手机通知镜像不是 watch 独立 TTS。 |
| **Android 手机** `surfaces/mobile/android/app/` + `core/` | Compose companion，speech DTO，语音/项目提问候选 [R12][R19] | 原生播放器 + AudioFocus；统一采集/播放协调器 | Compose sprite；Cubism Native/Java 平台小样，避免先嵌全屏 WebView | Android 15+ target 的焦点条件；无 GMS 不影响前台 HTTP 播放，但 FCM 另论。[E21] |
| **Android 平板** 同 companion | 同工程不同窗口 profile | 同 Android | sprite / 有证据后 Cubism | 大屏/旋转/分屏/焦点；不能沿用手机坐标。 |
| **BOOX 等 Android 电子墨水** companion | 代码有 e-ink 场景，是否特定板型可用须实机 [R21] | 可用音频硬件时手动优先；不把 e-ink 等于无声 | 默认静态；显式低频状态切换，不持续嘴型 | 残影/刷新/耗电、厂商后台杀进程；音频能力按型号判定。 |
| **GM800 Android 智慧屏** Android `display` flavor | 独立包 `org.octoooo.r6.display`、weak ambient 身份；不是 companion [R19][R21] | 原生播放；公共空间默认泛化 HITL；与录音/音乐互斥 | display 专属 sprite；GPU/内存验证后可选 Cubism | 屏幕息灭与系统锁屏分开；不更改双启动、Device Owner 或系统旋转设置。 |
| **HarmonyOS 手机** `surfaces/mobile/harmonyos/entry/src/main/ets/` | ArkUI/SurfaceClient；实际 vault 为 AssetStoreKit [R20] | ArkTS AVPlayer/AudioRenderer 适配候选；生命周期独立实现 | 轻量原生；官方平台表列有 HarmonyOS Native，应先核精确 SDK/ABI，再比较 ArkWeb [E16] | 不把 Android SDK 当 Harmony；签名、媒体权限、锁屏资产访问、设备实播 pending。 |
| **HarmonyOS 平板** 同 Harmony 工程 | 已有平板区分与媒体/页面代码 | 同 Harmony，前台优先 | 原生 sprite、原生/ArkWeb 小样二选一 | 平板窗口/内存/触摸、后台终止；需单独真机证据。 |
| **华为 GT3** `surfaces/HuaWei_GT3/` + Harmony `GT3Bridge.ets` | Lite JS/协议/伴机桥代码；官方 Lite SDK/可安装制品未完整证实 [R19][R21] | 本期 **unsupported**；伴机设置并引导手机听 | 仅已验证静态/状态能力，完整 Live2D 不承诺 | 保留 weak child grant；未知表端音频 API 不能靠 companion 播放冒称完成。 |
| **Wear OS** `surfaces/mobile/android/wear/` | 独立 Wear 工程、受限身份；构建/真机区分 [R19] | 默认无自动播，手动可用性待具体表验证 | poster / 极简状态 | 真机音频焦点、伴机离线、后台和耗电；不开放 read/dismiss/reply。 |
| **GM800 Linux** `surfaces/linux/display/` | Qt/ALSA/LinuxFB 软件路径及 MusicPlayer 存在；本地 SpeechOutput 不可读 [R13][R21] | 网关生成，Qt 控制有界音频播放器；保留音量/录音意图 | 先静态/少量 sprite；**不默认完整 Cubism** | Linux ARM64 Core 路径在 experimental 下；LinuxFB 不是 EGL/GLES。[E17] 禁止为头像直接更换显示栈。 |
| **Mac 通知 Surface** `src/adapters/mac-surface.ts` | 可信通知适配器，无独立角色窗口 [R22] | 不自动把通知工具改成系统 TTS daemon；本期 Web 播放，native 输出另包 | 图形走 Web，不给通知横幅嵌 Cubism | owner/设备身份独立；将来原生壳须登记工程、签名与生命周期。 |
| **独立 Windows / Linux / macOS 桌面 App** | 本轮主仓未定位独立完整桌面窗口工程；“桌面设计页”不是产品 | 本期明确以 Web 覆盖；外部原生工程需补准确 ref | 同 Web；原生壳 pending | 不断言用户没有外仓，也不虚构 Electron/Tauri/Flutter 已存在。 |
| **M5Stack Tab5** `firmware/tab5/` | ESP32-P4/C6、LVGL、采集/SD/媒体基础；有历史制品记录 [R17][R26] | negotiated PCM 有界下载/写驱动；录音高优先 | LVGL 低档 sprite/poster | 驱动互斥、PSRAM/堆峰值、Wi-Fi 断流、UI/输入不饿死、原固件恢复。 |
| **AI Passport** `firmware/ai-passport/` | ESP32-C3、BSP audio write/read/set_format；不假设额外内存 [R16][R17] | 低采样率可选，PCM ring；不强加新解码器 | 小图片/预转 RGB565/极少帧，资源不够纯状态 | 切频必须实测；按键/录音任务优先；禁止将 Tab5 的 RAM 假设复制到本机。 |
| **微雪圆屏** 外仓 `round-agent-monitor/mini/host`、`mini/firmware` | 真正外仓；目前 **Mac 播报，设备喇叭未实现**；完整 Anyvia 配对未完成 [R25] | 第一阶段明确标“在伴机播放”；后续板端音频独立授权、验收 | host 烘焙/下发低档帧或静态，不跑 Cubism Web | 不丢失现有受支持 Claude 问题回程、USB 恢复、PTT、历史；新播报不扩其审批边界。 |
| **Aindle / Kindle** 外仓 `aindle`、`kindle/oasis1/` | 独立 hub、HTML/PNG、FBInk；README 的预览是 mock [R23] | Kindle 音频本期 unsupported，可信伴机可播放但须显示实际位置 | 静态可选；不持续动画，不把版面更新当重新播报 | 受限投影身份、完整分页、租约到期清屏；不能复用旧 hub 服务暴露任意私密内容。 |
| **Q10** 外仓 `q10-lab/ai-terminal/q10_monitor.py` | QNX / Term49 单设备实验，文本，不是 e-ink/Android [R24] | 本期 unsupported | **纯文本**；没有图像 viewer 不能承诺 poster 已可显示 | 老 TLS/CA、Python3.2、USB/LAN/mailbox 恢复；GUI/音频是另项目，不借本专题强行产品化。 |
| **旧 iPad2 实验** `experiments/ipad2-monitor/` | 明确不接真实 Anyvia/Agent，ES5 合成轮询 [R27] | 不接真实 TTS | 静态实验图可用，不加载现代 bundle | 不下发真实 token；不加入支持列表或 root gate 产品验收统计。 |
| **Watch Lite W0 实验** `experiments/watch-lite/` | 合成只读 Watch/Widget 原型，无上游请求 [R28] | 不接真实 TTS | 保持实验 | 不与现行 Apple Watch 工程合并成“已支持”。 |
| **ntfy / IM / 通知渠道** `src/adapters/`、既有通知链 | 接收器/通知不是完整图形 Surface；未核实的 IM 不能列 installed | 首期不自动发送 TTS 媒体，引导到已授权设备 | 卡片/头像不等于可运行角色 | 渠道媒体鉴权/隐私/计费分别立项，通知到达不等于播放或已读。 |
| **Apple TV / 无屏音箱 / 其他 ESP32** 库存或计划 | 尚无本轮核实的相应产品实现 [R29] | planned / unsupported | TV/新屏待工程；无屏设备 avatar 不适用 | 需要正式输入/输出 API、身份与验收；不因库存有设备就成为已接入。 |
| **设计稿/官网/示意** `web/design-demos/`、文档设计输入 | 设计资产，非独立软件制品 [R02] | 无运行支持声明 | 仅视觉规范 | 不能用截图、mock、HTML 场景页替代正式入口接线。 |

**矩阵维护方式：** 在现有产品登记体系增加 `presentation_support` 和证据引用；不要把本表长期复制成另一套手工白名单。每个正式支持条目必须指到源码 ref、制品 hash、测试记录、硬件/OS、维护者和 fallback。Rcmd 的目标只有拿到该证据后才能改为 supported。

## 5. TTS 与整体架构的最终选型

### 5.1 采用什么，不采用什么

**采用：一个网关内的紧凑 SpeechService，两个明确协议适配器，端侧独立播放器。** 将授权/任务/缓存放在当前 Node + SQLite 网关，不引入消息队列集群、统一媒体服务器、多租户计费系统或通用 provider 插件执行器。角色库是独立组件，与语音只通过播放状态/包络相连。

```text
既有 Assistant / AgentInput / 来源观测
          │  已授权的短期 source_ref；不是任意原始正文
          ▼
SpeechService
  policy ─ profile-use grant ─ object authorization ─ output arbitration
          │
          ├── DoubaoV3SseAdapter
          └── OpenAISpeechV1Adapter
          │  完整、校验后的短音频 + 可选 envelope
          ▼
受鉴权、限时、绑定设备/代际的 AudioResource
          ▼
Web / Apple / Android / Harmony / Qt / firmware 的 AudioOutput
          │  真正播放器时钟与状态
          └── AvatarRenderer（sprite-v1；后续合法 Cubism）
```

这是设计示意，不是声称当前已经存在这些类。网关已经装配 AgentInput、授权、呈现和 STT 等现有模块；这为小范围扩展提供集成位置，但不说明现有名为 ProviderRegistry 的接口就是 TTS 适配协议。[R35] 新目录建议 `src/speech/`、`src/avatars/`；原有 `src/presentation.ts` 继续负责已有呈现裁剪，不为命名漂亮迁移全仓。凭据封装可单独新增 `src/credentials/`，不要求先把所有历史密钥迁入。[R07][R10]

**淘汰/暂缓：** 每端各接豆包；设备任意 URL 的 `/tts-proxy`；浏览器先直连本地 API；以 Unity 统一全端头像；把完整 Cubism 编辑器重做在 Anyvia；首期无界流式；自动安装自托管模型；让 LLM 根据任务内容重新生成一次所谓“更适合朗读的全文”。这些选择分别增大密钥面、跨端成本、授权面、网络歧义或审批语义风险。

### 5.2 提供商与已有本地服务比较

| 方案 | 当日可验证的输入/输出与版本 | 平台/许可/维护信息 | Anyvia 取舍 |
|---|---|---|---|
| **豆包 V3 SSE** | 首方样例为 `/api/v3/tts/unidirectional/sse`；JSON 请求；SSE 的 JSON `data` 字段承载 base64 音频；默认声线 `zh_female_vv_uranus_bigtts`、资源 `seed-tts-2.0` [E25] | 样例 Apache-2.0 不等于服务免费。大陆控制台 key/资源授权、声线与实际账号需 probe；新版服务文档页面本轮正文读取不完整 [E26] | **首个云预设**；首期只支持经 fixture/probe 确认的鉴权和音频格式。不混淆旧接口、Ark key、BytePlus key。 |
| **OpenAI-compatible Speech API** | 本报告定义适配合同 `openai-speech-v1`：明确支持 `/v1/audio/speech`、输入字段、鉴权和二进制编码，不泛指所有 OpenAI 兼容 API [E27] | 兼容标签不是认证；voices、时间戳、流式、取消、SSML 各自协商 | **第二个协议适配器**；可接已有服务，不捆绑某一个本地模型。 |
| **Kokoro-FastAPI** | 当前正式 release **v0.9.0，2026-09-10**；支持 Speech API；该版修复客户端断连时 audio writer/generator 清理 [E28][E29] | 项目提供 CPU/CUDA 等路径，README 有 Apple MPS 说明；包装代码 Apache-2.0，具体权重/声音文件仍核各自条款；本轮未跑这些平台 | **首个兼容服务验收候选**：固定 v0.9.0 与模型/voice，测试中文短句及取消；不是要求用户安装。README 的速度不能当 Anyvia SLO。 |
| **已有 Xinference + CosyVoice 等** | 官方 audio 能力文档存在 speech 路线；不同模型的 voice/prompt_speech 要求不同 [E30] | 管理器、模型、checkpoint 各自许可；2026-04-22 原始安全分析确认 PyPI 2.6.0/2.6.1/2.6.2 曾被投毒并撤回 [E31] | 用户已运行且来源/版本可证时接入；不因为平台支持音频就自动判为“预设女声可用”。受影响版本不进入验收基线。 |
| **Qwen3-TTS 已有服务** | 作者 2026-01-22 发布 0.6B/1.7B 系列；Python 与部署示例、固定声音/设计/克隆能力属于不同用法 [E32] | 作者仓库 Apache-2.0；实际服务包装、模型和参考音频权限另核；未复现硬件、中文质量或延迟 | 较新候选，但只有用户提供的已运行服务确实符合契约才接；首期不为克隆/声音设计增加表单和部署链。 |
| **原生系统 TTS** | 不依赖远端 API 的另一类播放/合成实现；声音受系统安装与权限影响 | 需要逐平台适配和离线/声音可用性验证 | 有价值的后续独立 provider_kind；**不是首期“本地 API”偷偷变系统发声**，也不在云失败时静默启用。 |

大陆优先用用户已有豆包账号和可访问端点；全球部署通过相同兼容适配器接用户可合法使用的服务。不要把大陆与国际控制台的 token、resource、账单归属当同一产品，也不承诺绕过地区可用性。首期不报价：成本未知显示未知，试听明示可能计费。

### 5.3 豆包接线必须具体到协议，而非“发 POST 就能播”

首方样例中可直接核对的请求形态如下。**这是协议示意，不含真实凭据，也不是本轮已成功调用的请求。** [E25]

```http
POST /api/v3/tts/unidirectional/sse HTTP/1.1
Host: openspeech.bytedance.com
Content-Type: application/json
X-Api-Key: <仅网关凭据库注入>
X-Api-Resource-Id: seed-tts-2.0
X-Api-Request-Id: <本次 provider attempt UUID>
```

```json
{
  "user": { "uid": "anyvia-opaque-install-id" },
  "req_params": {
    "text": "这是一段语音试听。",
    "speaker": "zh_female_vv_uranus_bigtts",
    "sample_rate": 24000,
    "audio_params": { "format": "pcm", "speech_rate": 0, "loudness_rate": 0 }
  }
}
```

上述 `sample_rate` 位置沿用本轮读取的官方样例；不能不经验证就根据另一个版本文档挪字段。启用前以固定 fixture 和实际账号 probe 关闭文档/样例差异。若账号只支持其他鉴权方式，返回 `auth_mode_unsupported`，不是自动把另一种 key 试到所有接口。

SSE 与 TCP chunk 不存在一一对应关系。适配器须处理跨块 UTF-8、行边界、CRLF、事件拼接、base64 校验、错误码、终态和总字节上限。官方演示代码会跳过部分解析异常；生产实现不能据此把损坏/被截断的回答当成功音频。不能将 SSE 原文直接交给 PCM/MP3 播放器，也不能把 WebSocket 二进制协议当同一 parser。

`X-Api-Request-Id` 只按可核实的请求追踪语义使用，不擅自视为幂等/免二次收费保障。停止 HTTP 接收也不等于供应商已停止计算或退款；账单状态要允许 `submitted_unknown`。

### 5.4 兼容 API 的最低契约与 discovery

最低请求为 `model / input / voice / response_format`，`speed` 只有适配器确认后发送。响应必须是所声明的音频二进制或该版本明确支持的流，不能按 `Content-Type` 名字就相信其内容有效。鉴权明确为 bearer 或 none；无鉴权本地服务不强迫填一个假 key。

Provider discovery 采用 **产品内置适配器目录 → owner 明确注册 endpoint → 一次性主动 probe → 保存验证结果**。不扫描 LAN，不遍历常见端口，不在保存时试遍所有 model/voice。

`GET /v1/models` 只能说明该服务提供某些模型信息，不能证明 `/v1/audio/speech` 存在；Kokoro 的 `/v1/audio/voices` 是它的扩展，不应对所有兼容服务强行调用。`voice_catalog` 可为 static / explicit-extension / manual 三种，未知时让用户准确输入，不假造下拉列表。[E27][E28]

Probe 记录 endpoint/adapter/model/voice/config revision、支持编码、测试时间和结果；它不能永久保证未来可用。更新 profile 后旧 probe 不再支撑“可用”状态。轮换 key 不暴露旧值、不静默重试私密正文。

## 6. 用户自制角色：外部研究与路线裁决

### 6.1 Astra、图像模型、工具和 ChatGPT 权限是四层

当日官方 `gpt-6-astra` 模型页可访问：模型模态列图像输入，工具列表另列 image generation、computer use 和 MCP。**这不等于 Astra 的文本输出可以直接成为 PSD/绑定模型。** 图像指南中的具体图像工具/模型独立配置；当前文档列有 GPT Image 2.5 Sunburst / Flare，其常规输出是图像，不是 Cubism 文件。本轮没有验证任何账号的实际额度、模型调用或生成质量。[E01][E02]

| 层 | 可确认范围 | 不可推导的事情 |
|---|---|---|
| 模型本体 | 按官方页处理输入、规划、给出工具调用与检查建议 | 不凭名称推导直接生成 `.moc3`，也不把 API 页面音频导航当该模型原生音频输出。 |
| 图像工具 | 创建/编辑角色立绘、部件参考、表情候选 | 身份一致性、遮挡后结构、精准分层和可绑定性仍需验收。 |
| 电脑操作/MCP 工具 | 有执行宿主和授权时调用编辑器/作业服务 | 不能自动获得用户 Mac 的桌面、文件、stdio MCP 或编辑器许可证。 |
| ChatGPT 产品权限 | 当日帮助页对 Pro、完整 MCP、agent mode、Deep research 有不同限制 | 不因为模型支持 MCP 就承诺网页 Pro 能执行本地编辑/导出。 |

尤其是官方帮助页当前写明：Pro 开发者模式为 read/fetch 范围；完整 MCP beta 的适用产品另列 Business/Enterprise/Edu；agent mode 不使用 custom apps；Deep research 对 custom apps 只做读取。实际账户以后可能变化，实施时应检测/核对而不是固化这些计划名。[E03]

Secure MCP Tunnel 是一种官方私网连接选择，但仍要求本地有运行中的连接组件与相应组织/产品授权；它不是“无需宿主、网页自动读 localhost”，也不是离线工作。可用于 S5 用户已有授权环境；不得在本期替用户安装，或变成所有 TTS 用户的必需依赖。ChatGPT 订阅与开发者 API 账单也必须分别显示。[E04][E05]

**修订后的 Astra 定位：可更换的制作助手，而非产品前置大脑。** Anyvia 只记录作业和产物、提供人工检查与恢复；用户可用现有本地 MCP 客户端、其他云作业服务，或完全手工完成文件流。

### 6.2 逐工具核对：输入、输出、许可、人工步骤与失败边界

所有项目均于 **2026-09-22 访问**。下面“支持”指官方/作者资料的范围，不是本轮复现结果。

| 工具/版本或证据日期 | 实际输入 → 输出 | 许可/平台/自动化 | 剩余人工与失败边界；本报告裁决 |
|---|---|---|---|
| **See-through**；作者 V3 2026-04-14，SIGGRAPH 2026 [E06] | 单张动漫图 → 语义部件、遮挡补全等中间图层 → PSD；作者列 23 部件层 | 代码 Apache-2.0；底层权重、样例与依赖单独核；Python/PyTorch GPU 环境。作者给出低显存模式，不等于 Apple/GM800 已可跑 | 检查遮挡补全、层序、细发/眼镜、左右分件。它不绑定骨骼、不产 moc3；环境依赖已有 issue 记录，不能把研究 UI 当免维护服务。[E07] **S5 拆层候选**。 |
| **Qwen-Image-Layered**；2025-12-19 发布 [E11] | 图像 → 多张 RGBA 层；官方 UI 可导出 PSD/ZIP/PPTX | Apache-2.0 声明；Diffusers/Python GPU 示例；可通过已有服务 API 调用 | 文档明确不能用 prompt 精确控制每层语义；多层场景分解不必然是“眼白/眼皮/嘴内”等绑定层。需重新整理坐标/命名/遮挡。**通用拆层备选，不替代绑定**。 |
| **StandRig 0.2.0** [E08] | 至少两张有效图像层的 PSD → 自有模型 JSON / 内嵌图像 JSON、动作 JSON → browser runtime | Apache-2.0；Node 22.12+/24，作者本地验证以 Windows 为主；HTTP/stdio MCP、dry-run/QA/commit/checkpoint | 不支持直接 PNG、PSB、自动拆件；不创建/转换/播放 cmo3/moc3。截图中的专业角色未作为样例模型提供。**可作为独立实验制作/播放，不进首期发布矩阵**。 |
| **StandRig runtime 兼容策略**；当前文档 [E09] | 规划 schema/runtime compatibility 与旧模型采纳流程 | 明写尚未实施；目标下一公开 0.3.0，不可称已发布 API | 负目标 Blend Shape 方向修复会改变结果；必须固定模型/evaluator/hash 后看极值图。不许给当前模型补一个未来字段就声称兼容。 |
| **Cubism API Bridge**；验证目标 Editor 5.4 alpha2 / External API 1.1.0 [E10] | 当前 Editor 文档/参数 → 查询、临时姿态、部分编辑事务；导出通知 | MIT；Node/Python/local HTTP；非官方、源代码实验项目；尚非 npm/PyPI 产品 | 56 项登记不等于全组合验收；没有通用 ArtMesh 顶点/拓扑、Warp 控制点、文件保存或启动导出。commit≠保存；StandRig 连接子集比独立 HTTP API 更窄。**S5 辅助，不是一键生产链**。 |
| **Cubism Editor + SDK Native**；NativeSamples 正式 release 5-r.5 / 2026-04-02 [E12] | 分层 PSD → Editor 人工/半自动网格、参数、变形、物理 → `.moc3` + `.model3.json` + 资源 → SDK | Editor、Core、框架、素材分项许可；Native/Web 平台线不同 [E13] [E14] [E15] [E16] [E17] [E18] [E19] | 这是正式 Cubism 主线；真实导出/重导入验证不可跳过。所读 Native release 不是所有 SDK/Editor 的统一版本号。 |
| **Live2D 官方 Material Separation Photoshop Plugin**；当日官方页 [E35] | Photoshop 素材选择 → 半自动抠取/颜色填充/透明补全 → 制作图层 | Windows、Apple M 系列 macOS；需 Photoshop 环境和已认证 Cubism PRO；本轮页面未给出可核实的具体最新版本号/自动化 API | 不是一键绑定工具；优点是贴合人工修图工作流，无须先搭研究 GPU 栈。**已有这些工具的用户优先考虑**；不替用户安装、不声称比研究模型质量一定更高。 |
| **Anime2.5DRig**；当前作者仓库 [E33] | 分层 PSD（包括 See-through 风格）→ browser 2.5D 控制；姿态 PNG/轻量 PSD；参数 JSON 不包含原 PSD 图像 | MIT，浏览器；部分跟踪依赖有 CDN/独立许可 | 自动网格/表情为作者声明；不产 moc3。可外部辅助做 sprite 状态图，先验输出再导入；**不为它再加一个正式全端 runtime**。 |
| **StretchyStudio**；当前作者仓库 [E34] | PSD/图层 → 网格、变形与时间线编辑 | 作者 MIT 浏览器工具；本轮未复现发布包/完整导出互通 | 作为对照研究，不宣称当前导出能在 Cubism 或 Anyvia 直接播放。只有通过标准产物回放关才提升为制作入口。 |
| **人工图片 / 已有合法成品模型** | PNG/WebP → sprite 包；或完整标准 Cubism 包 → 导入预览 | 图片/模型授权分别核实；前者不依赖 Cubism runtime | **最可靠的首期用户成功路径**。高级绑定工作可以委托有工具与权利的创作者，而不是普通用户必须学习所有研究工具。 |

**没有采用的替代者边界：** 本轮对 Inochi2D 的公开页面两次读取失败，未获得足够当前源码/版本证据，故不对其当前许可、导出格式或成熟度作具体排名，也不把它判为不存在。部分“自动安装整套 ComfyUI/模型”的集成工具只获得检索线索，未达到可核实成品链的证据门，未纳入首期选型。

### 6.3 推荐三条路线与最低交付标准

**A｜轻量 2D 主线：** 自有 PNG/WebP → 本地裁切与背景 → 默认图 + 可选闭眼/张嘴状态图 → 六态预览 → 生成设备低档资源 → 导入/导出 Anyvia 包 → 选设备。没有嘴图就只做呼吸/高亮，不声称有自然口型；用户也可彻底静态显示。

**B｜正式 Cubism：** 已有合法 `.model3.json/.moc3` 模型 → 结构/许可/预算检查 → 正常参数与范围发现 → 人工确认嘴/眼映射 → 真实 SDK 预览 → 合法发布。标准缺失、版本不明或只有 `.cmo3`/PSD 时显示“制作源文件，不是可播放模型”。

**C｜AI 辅助制作：** 角色设定与 reference → 图像生成 → 拆层 → 人工整理/补全 → 选择一个绑定工具 → 极值/组合姿态/物理检查 → 工具真实导出 → 全新工作区重导入 → 对应 runtime 实播。每一步留 checkpoint；失败不覆盖用户修过的层。

C 的输出只能进入**其真实格式对应的播放器**。StandRig 结果不能送进 Cubism；PSD 不得伪装 `.moc3`；录好的 MP4/GIF 是动画资产，不是互动绑定模型。首期 C 只交付可执行指引、文件检查与任务状态，不重做 Editor。

### 6.4 视觉质量、成本和成功率怎样验证

不以 stars、宣传“全自动”或一段演示视频选赢家。准备一组权利清楚、公开可重复的 12 张样本，覆盖细发、眼镜、非对称配饰、闭眼、张嘴、手遮脸、复杂服装、半透明、非标准比例等；分别记录原图/模型 hash、工具版本、硬件、云费用、人工编辑时间与最终格式。

比较的不是“能否打开图片”，而是：角色一致性、遮挡后是否露洞、层坐标漂移、嘴眼极值、组合姿态、发饰物理、可取消恢复、真实导出重导入、低档视觉和外部网络调用。另请 5—8 位不写代码的用户完成 A；记录完成率、卡点和返回修正次数。**样本数是试验设计建议，不是本轮已有实测数据。** 在这组证据出现前，不宣布 See-through/StandRig/任何模型是生产最优方案。

## 7. 许可：必须拆开检查的六本账

这是基于权利方文本的发布风险识别，**不是法律定论**。需由 Live2D/相关权利方及适当法律人员确认实际适用范围。

| 项目 | 已核实的权利来源 | Anyvia 应执行的准入 |
|---|---|---|
| **Live2D Core** | Proprietary Software License Agreement，适用软件列 Cubism Core / MotionSync Core；页面版本 2.1、修订 2025-02-03 [E14] | 记录下载包、Core 版本/二进制 hash、可再分发范围；不能把 Core 当 MIT 库复制进开源包。 |
| **SDK 框架/样例代码** | Live2D Open Software License Agreement 另有许可及派生/发布定义 [E15] | 逐 SDK 读取对应 LICENSE/RedistributableFiles/NOTICE；“源码公开”不等于无条件 OSI 式授权。 |
| **Editor 与自动化** | Editor 独立 EULA，用户/席位/输出用途各有要求；§5.1.7 为 Service Bureau 限制 [E36] | 用户自用既有 Editor 与 Anyvia 云端代运行 Editor 是不同拓扑。**云端制作服务还要专门确认 Editor 服务化许可，不仅是 SDK 的 S4 许可。** |
| **用户导入/制作无限角色的应用** | 官方 Expandable Application 说明 [E13] | 原文要求 “every Expandable Application needs to be reviewed for approval”。普通个人/小规模豁免不能直接套用；Anyvia 允许用户增加模型，具有需核分类的明显特征。 |
| **第三方角色/示例素材/商标** | 模型作者合同；Live2D 官方样例分原创、联名、外部等不同条件 [E19] | 获取修改、转换、云存储、多设备复制、商用和是否公开分发的权利。预览截图也不自动可当默认头像。默认素材用自有或明确许可资源。 |
| **自定义 sprite / AI 工具与模型权重** | 自有代码授权、输入图片权利；各工具代码、checkpoint、依赖和素材许可证 | 自主有限格式不引入 Cubism SDK，但仍须有图片和衍生资产权利；Apache/MIT 的工具代码不替训练权重或输出素材作普遍授权。 |

**新增发现 F18｜P0（仅 S5 云端 Editor 服务化）**：Editor §5.1.7 明确限制向第三方提供以编辑器自身功能为实际价值的 Service Bureau，并区分创作者受托制作作品；是否落入该定义由权利方保留判断权。Anyvia 不能默认“用户点一下，平台共享一个 Editor 席位自动导出”可以发布。文件：[官方 Editor EULA][E36]，外部条款，无主仓行号。修复：向权利方给出实际工作流确认；未关闭前，保留用户自己的本地 Editor / 人工交付文件路线，不开放云端共享编辑器服务。

Expandable 官方页面还提示完全免费的产品一般不属于常规批准条件，但存在特定例外；因此“做成开源免费”本身不是解决许可问题。不要在未说明实际收入/平台/分发结构时直接套收费表计算成本。[E13]

**S4 发布包必须包含：** 适用协议与书面回复记录、使用平台清单、准确 SDK/Core 版本、需保留的声明、默认素材许可、用户模型权利提示、更新撤回办法。单纯“不随包放模型，让用户自己导入”不能被当作已解决 SDK/应用分类。

**不被一并阻塞的事项：** 所有 TTS、纯自主 sprite、图片裁切、静态预览、合同/鉴权测试可独立推进。Cubism 小样/测试也需先遵守适用开发条款，不能把“未公开”一概理解为无约束。

## 8. 修订后的用户流程、设置归属与网络拓扑

### 8.1 两个开关，四种组合

| 语音播报 | 虚拟形象 | 行为 |
|---|---|---|
| 关 | 关 | 原有文字/任务 UI；没有这两个功能新增的后台合成、资源下载或渲染循环。 |
| 开 | 关 | 符合策略的结果可播；不加载角色包/角色 runtime；播放器保留暂停/停止/音量及文字。 |
| 关 | 开 | 角色可静态或呈现 listening/thinking/attention；不调用 TTS，不凭文本凭空持续做“正在说话”的口型。 |
| 开 | 开 | 真正播放时才驱动嘴型；TTS 出错仍保留静态/文本；头像故障不影响播报/主任务。 |

**“关闭零调用”的准确含义：** 正常后台/业务运行不产生该功能的外部调用。保存偏好不试听、不发现远端 voice、不下载大 runtime。用户明确点击一次性试听、上传或云端制作，是另一次有范围的操作授权，必须说明数据流与可能费用，不隐式打开任何设备的自动播报开关。原有已经授权的语音输入 STT、Agent 交互和业务同步不因 TTS-off 被全部关闭。

### 8.2 首次设置流程

可信管理页先展示两个独立区块。TTS 向导按以下顺序完成，不要求普通用户理解 SSE 或鉴权头。

1. **选择服务位置**：云服务 / 已运行的自托管 API。显示“合成请求从：某台已配置网关发出”，而不是含糊地写“本地”。
2. **选择预设**：豆包通用女声，或明确版本的兼容 Speech API。豆包默认 speaker/resource 可见且可在适配器允许范围内调整；不跨提供商静默兜底。
3. **配置服务**：地址、鉴权模式/凭据、model/voice、允许格式。仅管理会话写入秘密。用户贴入地址后先本地校验，不自动联网探测。
4. **点击“测试连接并试听”**：明确请求位置、固定非私密句子、可能计费。已配对非管理端只能对获授权 profile 做固定试听，不得临时改 endpoint 或测试任意长正文。
5. **分别选择自动回复与 HITL**：回复默认仅本次发起语音的设备；HITL 另选唯一默认输出设备，默认泛化内容。显示公共空间、安静时段、锁屏/耳机策略。
6. **确认当前设备启用**：新设备保持关闭。服务测试成功不等于全部设备同意；保存共享 profile 也不是广播启用。

头像向导独立：选图片/合法模型 → 标记轻量或 Cubism → 预览/调整不遮挡控制 → 保存私有版本 → 对所选设备启用。弱端只通过可信伴机配置，二维码只携带受限配对/操作定位，不携带 owner token、服务 key 或可扩权的 bearer URL。

### 8.3 配置层级与状态

当前只使用**现有 owner / 网关安装边界**，不创造组织、租户或账号共享规则。

- owner 管理共享 SpeechProfile / AvatarAsset 及允许哪些设备使用；共享仅代表配置复用，不代表自动声音输出。
- 普通完整客户端只能切换本设备获授权的 profile/角色、自动播报偏好；受限 child 设备不通过新增设置 API 获得通用写权限，管理动作由已授权伴机/owner 完成。
- 会话静音是临时覆盖，优先于设备偏好；不能持久改变别的设备。

推荐存储 `desired_enabled` 与投影的 `effective_enabled/reason`：用户曾开启但 profile 撤销、接口不可达或设备无法播放时，显示“已暂停：服务不可用”，不能仍显示“已开启且可用”。新的 profile revision 使上次测试状态过期；不会自动解除用户静音。

安静时段存 IANA 时区、周内规则、起止时间和手动播放是否允许越过；跨午夜、夏令时、设备时区变化都有明确规则。服务端裁定自动播报是否允许；客户端保留更严格的系统静音/音量/焦点限制。

### 8.4 网络拓扑的四种情况

| 拓扑 | 首期支持条件 | 向用户解释 |
|---|---|---|
| 本机网关 → 同机 API | 准确登记 loopback 地址/端口、鉴权与格式 | `127.0.0.1` 是网关所在机器，不是浏览器/手机。 |
| 本地网关 → 同 LAN API | owner 允许准确目标，验证 DNS/IP/端口、允许的私网 HTTP 风险 | 局域网本身不等于可信；必要时使用用户已有 HTTPS/认证服务。 |
| 云网关 → 可安全访问的自托管入口 | 用户已有安全网络/隧道/HTTPS；网关有明确 egress allowlist | 服务在用户电脑上，也不意味着云能直接访问。不能把连不上报成“key 错误”。 |
| 云网关 → 用户电脑只有 localhost | **首期不支持直接到达** | 保持文本；提供已有本地网关/既有隧道说明，不自动安装连接器或打开公网端口。 |

**浏览器到网关**与**网关到 TTS**是两段不同链路。服务端 HTTP 不受浏览器 CORS 约束，但网页从公网 origin 访问本地网关仍可能遇到跨源、HTTPS/混合内容和浏览器本地网络权限。Chrome 的当前 Local Network Access 路线不能被旧 PNA 响应头配方替代；也不能泛化到 Safari/Firefox。[E22][E23]

首期保持现有同源 Web/受限设备 relay，前端不直连 provider。以后做用户手动运行的本地连接器，须另立执行身份、出站连接、撤权与 endpoint 约束合同；不能因为已有 MCP Tunnel 就向任意私网服务开放转发。

### 8.5 凭据所有权与保存

秘密属于当前安装的 owner；所有设备只拿到自己获授权 profile 的安全投影。网关可优先使用可用的 OS 秘密存储；无适配时使用私有目录/独立 secret 文件，复用 `private-fs.ts` 的权限、nofollow 和原子写保护。**0600 不是加密。** 尚未实现的 OS keystore 后端不得宣传为已具备。[R10]

普通设置仅保存 `credential_ref`，设备投影连该内部 ref 也无须公开。日志、错误体、配置导出、诊断包不输出 key/完整请求/音频正文。默认普通备份不包含凭据；用户主动选择的加密秘密备份是单独授权流程，不能在迁移时擅自删除已有备份。

删除 profile：撤销使用 grant、取消未终结 job、停止新读取、发失效事件、清除未消费音频。轮换 key：新 revision，仅新请求用新凭据；旧在途默认取消，结果不确定不自动再发。关闭设备 TTS 不等于删除共享 profile；撤销设备不能影响仍获授权的其他设备配置。

### 8.5.1 已有端侧秘密存储：只复用设备身份，不下发 provider key

本轮又直接读取了两份真实实现：Apple `Sources/OctoCore/Credentials.swift:13–59` 使用 Security/Keychain，保存时指定 `AfterFirstUnlockThisDeviceOnly` 并支持配置的 access group；Android `core/.../CredentialVault.kt:14–39` 使用 AndroidKeyStore 的 AES-GCM 密钥，将密文与 IV 保存到私有 SharedPreferences。Harmony 的 AssetStoreKit 已见 §2。它们保存的是网关 endpoint/device ID/token，**不是现成的跨平台云 TTS 凭据库**。[R33][R34][R20]

这些差异也意味着不同端的锁屏/备份/重新安装行为不能统一假定。新 TTS 继续通过现有设备身份访问网关，而不是为了沿用端侧 vault 就把供应商 key 同步到所有设备。

### 8.6 精确 egress 策略

注册 endpoint 时拒绝 userinfo、片段、异常地址编码和未支持协议；服务路径由适配器在已登记 base 下生成，不让设备选择任意路径。首期禁止重定向最简单；确需重定向的特定 provider 单独允许固定目的地，仍不得跨域转发密钥。

HTTPS 校验证书/主机名，不建议 `rejectUnauthorized:false`。连接前校验解析结果并把批准的 IP 绑定到实际拨号，处理 A/AAAA、IPv4-mapped IPv6、重解析和多 IP；不做“先安全校验、再用另一次 DNS 连接”的分离。metadata 地址/名字、link-local 特殊服务和未登记目标始终拒绝。私网 API 只允许明确登记的目标/必要地址集合，而不是放行整个 RFC1918。网络变化时要求重新验证。

每 profile 和安装级限制并发、请求次数/输入字节、服务端响应字节/时长、超时和临时存储。对报价未知的 provider，预算显示 calls/bytes 上限和未知费用，不把它折算成伪精确金额。保护网关的可用性比把任何用户接口都接通优先。

## 9. 合同示例与数据/API 设计

**本节全部是待实现的 draft contract，不是 M 中已有字段或端点。** 应放入 `docs/contracts` 单一来源并由现有 schema/fixtures 测试验证，保留旧协议版本维度。不要把新枚举直接塞进仍按封闭 schema 校验的 r6 handshake。

### 9.1 最少对象

| 对象 | 必需语义 |
|---|---|
| SpeechProfile（仅管理完整对象） | `id, installation_id, adapter_id, adapter_contract, endpoint_ref, credential_ref, auth_mode, model, voice, supported_formats, revision, probe_status`。原始 key 不在对象内。 |
| ProfileUseGrant | `profile_id, device_binding_id, authorization_generation, allowed_triggers, expires_at, request_budget`；child 还检查 parent 状态；不和运行时 capability 混为一体。 |
| DevicePresentationPreferences | `device_id, desired_tts_enabled, avatar_enabled, profile_id, avatar_id, reply_policy, attention_policy, quiet_hours, revision`；设备身份来自认证上下文而不是请求体决定。 |
| PresentationOrigin | assistant_reply / agent_message / attention 三种引用；绑定各自读权限、真实有效期和 payload revision。 |
| SpeechJob | `job_id, origin_ref, device_binding_id, authorization_generation, profile_revision, automatic_attempt_key, generation, expires_at, state, billing_state`；终态不能随重连回到排队。 |
| AudioDescriptor | 音频资源 ID/hash、container/codec/sample_rate/channels/字节/时长、过期、授权 job、可选 envelope；不是可长期分享的 provider URL。 |
| PlaybackLease | `lease_id, job_id, fence, binding_id, expires_at`；播放前复核，播放中遵守期限，撤销不靠模型猜测。 |
| AvatarAsset / AvatarState | 不含业务动作；只对展示状态、包版本、资源及来源/权利作声明。 |

### 9.2 正确的来源联合类型

```ts
// 设计示例：不是 M 已有的 TypeScript 声明。
type PresentationOrigin =
  | {
      kind: "assistant_reply";
      conversation_id: string;
      turn_id: string;
      reply_revision: number; // 如现有对象没有，签发引用时由服务记录
    }
  | {
      kind: "agent_message";
      message_id: string;     // 对应 AgentInput 的真实消息 ID
      message_revision: number;
    }
  | {
      kind: "attention";
      source_identity_key: string; // 完整 source/instance/host/native 元组
      episode_id: string;          // 本次扩展新增、持久化的呈现周期
    };
```

客户端实际提交服务端签发的 opaque `origin_ref`。服务器自行解析上述类型，重新走 Assistant 绑定、AgentInput 项目 grant 或来源对象 grant；客户端填了一个合法 UUID 不构成授权。Assistant 内存会话失效后不补建永久聊天库，旧 ref 直接过期。AgentInput 的 `delivery_unknown` 不能朗读为“完成”；queued/running 状态也不能伪装最终 Agent 答复。[R03][R04]

来源观测的 `previous` 和 current 可作为注意周期入口：只有同一完整任务身份从已知非 needs_attention 状态进入 needs_attention 才开新 episode；同状态更新/轮询不新开。冷启动首次加载既有待办默认仅显示，不立刻外放。暂时 unknown、陈旧数据和恢复不自动开第二周期。观测轮询可能错过短暂离开再进入，不能承诺识别所有物理审批周期；若日后上游提供稳定 question ID，再以其真实语义替代推断周期。[R08]

### 9.3 设备请求示意

```http
POST /v1/presentation/speech-jobs
Authorization: Bearer <当前设备 token>
X-Octo-Device-Id: <当前设备 id>
Octoooo-Protocol-Version: <已支持的现行握手版本>
Content-Type: application/json
```

```json
{
  "contract": "anyvia.presentation/1",
  "origin_ref": "opaque-server-issued-reference",
  "trigger": "voice_reply_auto",
  "request_nonce": "client-generated-unique-nonce",
  "client_generation": 8,
  "playback_ready": true,
  "accepted_formats": [
    { "container": "wav", "codec": "pcm_s16le", "sample_rate": 24000, "channels": 1 }
  ]
}
```

`playback_ready` 和 formats 只是客户端能力/就绪声明，不授予权限。服务器从已保存的设备设置取 profile；不得允许此请求夹带 endpoint、API key、任意文本、shell、目标设备 ID 或增加 source scope。

返回立即确认受理，而不是等提供商：

```json
{
  "contract": "anyvia.presentation/1",
  "job_id": "job-opaque-id",
  "state": "accepted",
  "expires_at": "2026-09-22T18:00:30Z",
  "poll_after_ms": 800
}
```

这里时间是数据格式示例，不是调度请求。有效期由 origin、确认截止时间、设备/profile grant 和最大播报年龄共同取最严格值。

### 9.4 音频就绪描述

```json
{
  "job_id": "job-opaque-id",
  "state": "ready",
  "audio": {
    "resource_id": "audio-opaque-id",
    "sha256": "<网关对实际音频计算的 SHA256>",
    "container": "wav",
    "codec": "pcm_s16le",
    "sample_rate": 24000,
    "channels": 1,
    "byte_length": 192044,
    "duration_ms": 4000,
    "requires_device_authorization": true
  },
  "mouth": {
    "kind": "energy_envelope_v1",
    "frame_hop_ms": 40,
    "time_origin": "decoded_audio_start",
    "resource_id": "envelope-opaque-id"
  }
}
```

数值仅演示：24,000×2×4=192,000 PCM 字节，加典型 44-byte WAV 头。实际 WAV 头可能含其他 chunk，播放器必须按支持的容器解析，不能永远跳过 44 字节。Mouth 不可用时为 null，不能把随机波形当真实语音口型。

### 9.5 路由与授权面

以下路由名是候选，实施前按当前网关注册习惯定版；禁止直接开放整个 prefix 到 relay。

| API 族（候选） | 身份与权限 | 约束 |
|---|---|---|
| 管理 profile / endpoint / key / profile-use grant | 现有可信 owner 会话；必要时再授权 | 不进入设备 TLS/relay allowlist；创建不能触发真实合成。 |
| `GET /v1/presentation/bootstrap` | 当前设备 | 只返回本设备可用功能、获授权 profile 安全投影、不支持原因。 |
| `GET/PATCH /v1/presentation/preferences` | owner 或获明确允许修改自身偏好的完整设备 | 仅白名单设置字段；不能修改其他设备，不能创建 grant。受限端走伴机。 |
| `POST/GET /v1/presentation/speech-jobs[/:id]` | 当前设备 + profile-use + origin 授权 | nonce 幂等、自动尝试去重、预算；固定试听使用独立路由和一次性授权。 |
| `POST .../speech-jobs/:id/playback-lease` | job 绑定设备 | 下载/解码后、真正开播前再检查；只发当前 fence。 |
| `POST .../speech-jobs/:id/cancel`、playback 状态 | job 绑定设备，owner 另有撤销入口 | 重复取消安全；playback done 不改变业务状态。 |
| `GET /v1/presentation/audio/:id` / envelope | 当前绑定 + job + lease/期限策略 | `no-store`；仅授权内容；限速/次数/范围；禁止通过 URL 查询参数传长期 token。 |
| avatar 管理/import/delete | owner 或明确授权的制作会话 | 文件处理和业务控制完全分开；不能越权分发到其他设备。 |
| avatar manifest/资源 | 当前设备 + asset grant | 不支持档不下载；禁止匿名公共对象 URL。 |

同步更新 `device-ingress.ts`、`device-relay.ts`、网关路由和负向测试。relay 的请求时长上限不应用来约束整个外部合成耗时：让每次创建/查询短而有界，provider 在 job worker 中执行。二期真流式需另核反向代理缓冲、断连与传输限制，不能直接复用一期假设。[R05][R14]

## 10. 作业、仲裁、隐私与取消的完整生命周期

### 10.1 一次普通语音回复

1. 保留现有录音/STT/Assistant 或项目提问流程；TTS 不自动开启麦克风，也不改变 queue/steer/confirm 逻辑。
2. 终态回复可用后，服务器给发起设备短期 origin_ref；确认问题只在确认有效期内可作为提示读出。
3. 客户端先判断自身 TTS 开关、音量/耳机/前台/焦点和浏览器解锁状态；不能播放就给“点按播放”，不先消耗 provider 费用。
4. 服务端在事务中核验内容权限、profile-use grant、安静策略、预算、nonce，抢占这个 origin 的**自动尝试资格**，持久化后才调用 provider。
5. Worker 最多进行一次已提交的自动 provider attempt；生成完整有界音频并校验；失败留下可读文字及精确状态。
6. 获胜设备认证获取资源、检查 generation/hash/期限、解码，申请开播 lease，复核当前开关和焦点后才播放。
7. 角色订阅该播放器的真实时钟/状态；done 只结束呈现 job，不读回任何审批结果。
8. 清理临时音频、Blob、解码 buffer；保留不含正文的必要去重终态与诊断。

如果现有来源没有可安全朗读的终态文本，不启动另一个 LLM 去凑答案。`speech` 优先，缺失时使用确定性的 UTF-8 截短/敏感裁剪策略；所有端遵守现行 300-byte speech 上限，全文朗读留待另一个显式功能。[R03][R11][R12]

### 10.2 HITL：提醒不是审批

默认音频仅“有一项需要你处理”。来源标题只有用户额外允许且目标设备具备相应呈现权限才可读；公共智慧屏、手表和旁人可听的设备保持更严限制。不要朗读工具参数、密钥、完整 prompt、代码或隐藏选项。

每个 attention episode 只能在已配置的通知输出设备产生一个自动尝试。点击通知、打开详情、听完、看到角色 attention 动画、识别到声音“嗯”都**不等于确认**。原有正式按钮/选择/确认授权仍是唯一通路；不能以 TTS 便利性降低弱端的回发限制。

默认设备不可用时只显示通知，不自动在另一间房的屏幕播放私密内容。选择其他设备属于新的明确操作；不能凭 presence、runtime capability 或在线状态推导用户同意。

### 10.3 两个状态机，而不是一个含糊的“完成”

```text
服务端：accepted → authorized/reserved → submitting → synthesizing → ready
            └──────────────→ cancelled / failed / expired
                                      └→ submitted_unknown（提交结果不明）

客户端：idle → requesting → fetching → decoded → claiming → playing → done
          └─────────────────────→ cancelled / failed / expired / blocked
```

`submitted_unknown` 是计费/提交不确定状态，不是成功，也不是允许自动重试的失败。`playback_unknown` 表示已可能播放但未确认，不能自动转给另一设备。网络重连只能同步状态，不能把旧终态重置为 accepted。

Job generation、设备绑定 generation、profile revision 是三个不同维度。切会话/重新录音推进客户端 generation；撤权/换绑推进授权代际；改模型/声音推进 profile revision。迟到数据任一不匹配即丢弃。音频回调不能只比较 turn_id。

### 10.4 去重与租约具体规则

使用现有 SQLite 单网关 worker 即可。自动尝试键由稳定 origin 身份 + 提醒/回复类型构成，**不因切 profile 或设备重连自动变新**。客户端 nonce 处理同一请求的 HTTP 重试；手动重播使用新的明确 intent，但可以复用尚有效且授权一致的音频，不必强制重新收费。

在跨 provider 边界前写入 `submitting` 和 provider attempt ID；重启见 submitting/synthesizing 不直接重发，进入 unknown/expired 并保留文本。可借鉴 AgentInput 已有对不确定投递的处理，但不能让新语音数据库动作去修改 AgentInput 控制状态。[R04]

输出租约是防并发机制，不是物理世界“精确一次”证明。lease 带 fence 和期限；旧持有者不续租就停止，服务端不立即把不确定的播放重新自动分配。短音频播完 ACK 丢失，默认宁可少播一次也不多端重复外放。用户可明确手动重播，并看到“上次播放结果未知”。

### 10.5 取消分四层，承诺也分四层

| 层 | 取消动作 | 能承诺/不能承诺 |
|---|---|---|
| 本地播放器/角色 | 停音、清队列、闭嘴、丢晚到回调 | 可测本地停止延迟；受系统调度影响，不能未测就承诺所有硬件 200ms。 |
| 网关 job | 标 cancelled，停止后续资源读取、撤销 lease、清临时对象 | 能禁止新访问；不等于已下载字节可从离线设备追回。 |
| provider 网络 | AbortSignal / 关闭流；有真实 cancel API 才调用对应取消 | best-effort；不能由客户端断开推断供应商没有继续计算或计费。 |
| 业务流程 | **不执行自动取消/确认/批准 Agent 操作** | 用户停播只停呈现。停止 Agent 任务仍用现有显式控制与权限。 |

新录音、用户停止、离开当前会话、取消配对、授权失效、开关关闭、音频焦点丢失都会取消相应呈现。系统来电/耳机拔出默认停止不改外放；更换路由需重新确认播放条件。断网/重启不补播旧 HITL/已过期回复。已下载数据离线撤回不能绝对保证，因此自动外放采用短期限，重连后重新检查且不补播。

### 10.6 错误分类与预算

用户错误类别至少包括：unconfigured、profile_not_authorized、endpoint_unreachable、local_service_not_reachable_from_gateway、authentication_failed、voice_unavailable、unsupported_format、autoplay_blocked、audio_focus_denied、rate_limited、provider_failed、submitted_unknown、expired、cancelled。

完整 provider 错误只在脱敏后的服务端诊断，设备显示类别及可操作说明。禁止“失败后偷偷换另一个云”。网络发送前就失败可在用户许可的有限策略下重试；发送后未知不自动重复；429 只有适配器能证明未受理且策略允许时才延后一次，不形成无限循环。profile-use 的请求预算必须在调用前原子扣/预占，并记录 unknown，不以请求最终失败自动假定零费用。

## 11. 各端音频、资源预算与嘴型实现

### 11.1 一期编码策略

首期优先 **provider PCM → 网关 WAV 包装/包络 → 普通端播放**；设备确实支持 raw PCM 时可用独立 descriptor 的 raw 资源。24kHz/16bit/mono 是默认候选，不是所有硬件必须采用的唯一格式。8/16kHz 等只能在 provider 和目标驱动均已验证时协商，不能只改 descriptor 不改真实采样。

WAV 包装和 PCM 能量计算可在有界 worker 中完成，无须为了短回复把 ffmpeg 安装进所有网关。需要压缩格式的端，优先使用 provider 已支持、设备已有 decoder 的编码；若必须转码，单独选择明确维护的运行依赖，限制并发/CPU/文件，并作为该部署方式前置。不在运行时自动安装系统工具。

服务器全缓冲的含义是先得到完整合法短句资源，**不是所有客户端全缓冲**。MCU 可以顺序读取这一已完成资源，ring 满时背压，耗尽时报 underrun 并停止，不读无限重试音频。仅需头部 metadata/已支持 WAV chunk 解析，不把复杂多媒体容器解析器无条件塞入小板。

### 11.2 每端 AudioOutput 的最小接口

```ts
// 概念接口；Swift/Kotlin/ArkTS/C++/C 各自实现，不共享这一份 TS runtime。
interface AudioOutput {
  capabilities(): AudioCapabilities;
  prepare(descriptor: AudioDescriptor): Promise<void>;
  play(lease: PlaybackLease): Promise<void>;
  stop(reason: StopReason): Promise<void>;
  release(): Promise<void>;
  // 回调只报告本地事实：position / started / finished / blocked / failed。
}
```

**Apple：** 原有 VoiceSheet 会请求录音 session，DisplayMedia 会请求播放 session；新增 TTS 不能做第三个无协调的 session 管理器。引入同一个 coordinator，监听 interruption/route/lifecycle，保存“用户是否仍希望音乐播放”的独立意图。来电结束不因为系统允许恢复就自动播完私密回复。[R18][E24]

**Android：** 请求并处理 AudioFocus，区分 transient/permanent loss。Android 15+ target 下，后台焦点并非自由可得；一期默认前台播报，后台显示通知/手动入口，不为抢播擅自启动长期 foreground service。设备无 GMS 不影响该前台播放路径，但后台推送可用性不能随之承诺。[E21]

**Harmony：** 在实际 SDK 中选择 AVPlayer 或 AudioRenderer 做短音频，以目标设备的中断、路由、权限为准；AssetStoreKit 的 DEVICE_UNLOCKED 保存条件意味着锁屏凭据访问有边界。拿不到 key/设备绑定时保持静默，不读取别处明文备份来“修复”。本轮未进行 ArkTS 媒体 API 真机编译，须单列验证。[R20]

**Web：** `play()` 拒绝时进入 blocked，保留文本和播放按钮；自动开关无法绕过浏览器限制。认证 fetch 后播放 Blob，销毁时取消 fetch、停音、revokeObjectURL、清 AudioContext/节点和晚到回调。Service Worker 不缓存私密音频；不通过公共 CDN 分发用户声音。[E22]

**GM800 Linux：** 沿用现有 Qt/ALSA/显示路径；一个 coordinator 管理录音、TTS、音乐，记录 owned process handle。停止 TTS 不杀任意进程名；用户手动暂停音乐后永远不擅自恢复。亮度/音量控制条、录音按钮和手势层级高于形象。[R13]

**手表与弱屏：** 默认不用常驻播放服务。不支持的输出明确显示“本设备不支持，在已授权伴机播放”，实际输出位置应可见；不能把音频在别的机器响了记作本机通过。

### 11.3 分层预算：这些是待压测的初始产品上限

| 档位 | 起步策略（Rcmd，非实测） | 必须测量的额外项 |
|---|---|---|
| 桌面/普通网页 | 单角色；纹理边长优先 ≤2048；尽量复用少量状态图；停用零渲染循环 | 解码副本、GPU texture/mipmap、跨页面释放、长时内存增长。 |
| 普通手机/平板 | 先生成 ≤1024 的轻量档；控制状态图数量；不直接加载整个高档 Cubism 包 | UI/RAM、后台压力回收、旋转重建、GPU context loss。 |
| LinuxFB 智慧屏 | 512 或更小轻量档；优先静态/少帧；帧率由录音与交互余量决定 | 软件缩放拷贝、framebuffer 带宽、触摸响应和 ALSA underrun。 |
| MCU / Passport / 圆屏 | 先 128/256 像素静态或极少帧；必要时预转支持的 RGB565；只保留可承受的一帧/小 ring | 可用堆而非芯片总 RAM、堆碎片、DMA/I2S buffer、解码栈、输入任务延迟。不足时退纯状态。 |
| 电子墨水 | poster 或纯文本，默认无持续 mouth/呼吸动画 | 残影/耗电/刷新次数、翻页响应、过期清屏。 |

计算示例：2048×2048×4 的**一张** RGBA 解码图约 16 MiB，尚未包含 GPU 副本/mipmap/蒙版；256×256×2 的 RGB565 一帧约 128 KiB。压缩包只有几 MB，不代表运行内存只有几 MB。具体部署不能把这张建议表直接当已测设备能力。

对 owner 导入门可保留原稿 Cubism 的 100 MB 压缩 / 250 MB 展开作为实验起点，但 **不是移动设备可下载预算**。Sprite 首期建议限制 32 个文件、16 MiB 压缩、64 MiB 展开，并设置图片总解码像素/帧数上限；具体阈值在样本集验证后固定到合同。无界的可配置上限不是安全上限。

### 11.4 嘴型与状态映射

一期采用实际 PCM 的 RMS/峰值包络，经门限、攻击/释放平滑映射到口型强度。它表示音量能量，不是音素识别；明示“能量驱动口型”，不写“精准 lip sync”。

普通端能访问解码 PCM 就本地计算；只能系统播放的端可取网关 envelope。包络绑定实际资源 hash、sample rate、解码起点、hop、时长。Web/原生播放器位置为时钟；暂停、缓冲、拖动、速度变化、取消须同步，不使用网络收包时间。压缩编码的 encoder delay/padding 未校正时，不承诺跨编码口型完全一致。

Cubism 参数发现仅提供候选映射；读取真实 min/default/max 并 clamp，不假定所有模型 MouthOpen 为 0..1 或所有眨眼参数相同。Sprite 使用用户选择的张/闭嘴图，没有对应图时只展示 speaking 状态，不拉伸整张脸冒充绑定。

状态仅来自真实事件：麦克风实际工作才 listening；业务已接收并等待才 thinking；真实播放才 speaking；合法待处理事件才 attention。关闭、取消、音量政策不允许发声或丢焦点时结束 mouth。情绪由用户配置的有限动画/明确业务语义决定，不让随机开心/生气冒充系统对任务的判断。

## 12. 角色格式、制作工作台和资产安全

### 12.1 有限格式，而不是可执行插件包

```json
{
  "schema_version": "1.0",
  "runtime_kind": "sprite-v1",
  "id": "avatar-local-id",
  "version": "1.0.0",
  "name": "我的角色",
  "poster": "assets/poster.png",
  "entry": "sprite.json",
  "min_runtime": "sprite-v1",
  "assets": [
    { "path": "assets/poster.png", "sha256": "<actual-hash>", "width": 512, "height": 512 }
  ],
  "variants": [
    { "id": "static-low", "entry": "variants/static-low.json" }
  ],
  "rights": {
    "author": "用户填写",
    "source": "self-created",
    "license": "private-use",
    "public_redistribution": false
  }
}
```

这是 manifest 示意；不会因为用户填写 `license` 就自动证明其拥有权利。实际 schema 还须固定文件名规范、帧时长、布局坐标、状态映射、资源限制和不支持原因。

`runtime_kind` 只开放 `sprite-v1`，S4 满足许可/平台门后开放 `cubism`。`standrig-experimental` 可在研究分支留独立接口，**不在正式客户端先接收任何未知模型**。外层 schema、模型格式和 evaluator 语义版本独立，不用产品版本猜运行兼容性。

Cubism 内层保留标准 model3/moc3/纹理/motion/expression/physics 引用，不复制一份平行的绑定语义。PSD/CMO3 只作为受权限保护的制作源保存，不发给没有编辑需求的弱设备。

### 12.2 上传、校验、预览、发布的事务

**上传不是启用。** 管理入口先写 staging → 校验归档与文件 → 隔离解析/必要的低档转换 → 预览 → 用户确认目标设备 → 原子发布 active version。失败保持旧版本；取消保留用户主动选择保留的草稿，不覆盖其人工编辑。

包处理拒绝绝对路径、`..`、符号链接/硬链接、大小写/Unicode 归一化冲突、重复覆盖文件、未知/嵌套归档、外部 URL、任意 JavaScript/HTML/动态插件；首期 sprite 不接受 SVG、脚本、动画图片的无限帧或自动调用转换命令。检查声明尺寸与真实尺寸一致，并限制解压比、文件数、总展开字节、总像素、解析时间和资源数量。

仅校验 JSON 和 hash 不够。二进制 moc3/图片 decoder 仍是攻击面；使用可核实修复状态的 Core/decoder，按其提供的 consistency 检查配合边界测试。官方曾专门提供 moc3 consistency 工具，不能把“扩展名合法”视为可安全加载。[E20]

解码/转换放到可终止、无网关秘密、无任意网络的受限 worker/进程；它只访问本次 staging 与输出目录。浏览器预览不能执行包内 JS，也不把 owner bearer 交给模型运行环境。需要 Cubism Web 隔离时使用固定 runtime、严格 CSP/网络策略和有限消息协议，不提供通用管理 API 的 postMessage 转发。

### 12.3 低档分发、撤权、删除与回滚

设备只获取被选择的 variant；不支持的端获取 poster 或不取资源。选择 profile/asset 不授予源 PSD 和全包下载权。缓存按 asset revision/hash/设备授权隔离；模型更新验证通过后原子切换，保留上一可用版本供 owner 回滚。

撤权停止新获取并发送清除事件；客户端重连时验证清单，删失效缓存。已经离线保存到用户设备的资产不具备绝对 DRM 回收能力，界面和隐私说明不能保证“远端删除后所有副本立即消失”。删除用户角色与清理临时合成音频是不同操作；不误删原图/创作草稿。

### 12.4 普通用户工作台应做到哪里

**首期完整交付 A，不只做一个上传按钮。** 用户能裁切、锚定、选择背景/占位区域、配置默认/闭眼/张嘴图、预览六态、检查文字与按钮遮挡、切换轻量档、查看目标设备是否支持、导出并重新导入相同包。提供“只显示静态”且不惩罚不会画变体的用户。

在 B 中把“能解析”与“视觉验收”分开：正常姿态、参数极值、两参数组合、眨眼、嘴形、透明边缘、纹理缺失、physics 稳定、缩放后控制区可读性均需可操作检查。模型不能因为常见参数名匹配就默认验收通过。

在 C 中用制作阶段状态图，不承诺万能一键：每个节点记录输入/输出 hash、所用服务/版本、上传范围、费用未知/估算、用户修正和选择版本。调用已有本地工具与调用云服务的 consent 分开；重试产生新候选而非覆盖人工层。用户随时可导出当前文件转人工完成。

**停止条件：** 没有实际导出文件、只能看到工具截图、模型必须保留未知私有服务才能播放、无法重新导入、权利不明、SDK 不支持、普通用户要手改代码才能完成——都不能标记“角色制作成功”。

## 13. GM800 迁移与回滚：必须按真实安装分流

### 13.1 路径 A：仅运行本次可读远端版本

此时只能确认 MusicPlayer/采集/Qt 基础存在，不能执行“删除 SpeechOutput 直连豆包”的操作，因为该文件在 M 不存在。新增网关 profile、带鉴权的 AudioOutput 和单一音频仲裁；按新功能默认关闭，由该设备的用户主动启用。

先改掉全局 `pkill aplay`，保留 `want_play`、recording、blanked 和音量语义。重构应紧贴现有类，不将主 UI 整体重写成另一个框架。主控条和录音/取消行为优先，角色是可移除的独立层。[R13]

### 13.2 路径 B：用户确实已部署附件所述本机候选

只有收到可读候选 diff/制品证据并确认准确设备后，才认定设备有旧 direct-provider 管线。接收代码/制品用于评审即可，不需要用户把生产 key 放进聊天。

迁移事务为：记录设备绑定与原设置 → 用户授权在可信管理入口配置新网关 profile → 固定测试句试听 → 验证录音/取消/音量/灭屏 → **原子切换该设备的唯一合成来源** → 连续真实流程通过 → 用户确认是否移除旧密钥。

同一轮绝不能同时跑旧 direct 和新 gateway 管线，也不在新链失败时静默重新向另一提供商上传。原已授权的该设备不在成功迁移时被无故改为关；其他设备仍是关。若无法安全迁移旧 key，由用户在正常管理页重建，而不是复制到广播设置或仓库。

### 13.3 回滚规则

回滚锁定上一可用前端/网关制品与兼容 schema；停止新 job、取消未消费音频，但不删除对话、Agent 任务、设备身份、原始角色和用户草稿。旧客户端看不懂 presentation 字段时继续原业务；不能通过 schema 降级绕过授权。

在旧设备 key 尚受保护且用户允许的短暂迁移窗口，可恢复旧已授权管线；旧 key 已明确删除后，回滚不得凭空恢复秘密或重新启用不安全明文路径，退回文字并解释需要重新配置。恢复旧版图片/模型不意味着自动采纳其新 runtime；模型回滚与应用回滚分别记录。

## 14. 分阶段交付与工作包

### 14.1 阶段依赖

```text
S0 基线/产品登记/合同/授权/许可咨询
 ├─ S1 网关 TTS + Web + GM800（两种 adapter 的短句闭环）
 │   └─ S2 原生端和弱端按产品独立推进
 └─ S3 用户轻量角色、校验/预览/分发（可与 S1/S2 交错）
      ├─ S4 Cubism：许可 + SDK/ABI + 真实模型/平台证据过关后发布
      └─ S5 AI 制作：已有外部服务/工具 + 实际导出验证；云 Editor 另核许可
```

S0 不要等所有官方答复结束才交付合同；S4/S5 不通过不影响 S1/S3。S2 的 iOS 签名问题也不应阻塞 Android、Web、Linux 或固件纯单元测试。

### 14.2 小工作包

**估算口径：** 下列为需求拆分后的初步工程工作量区间，单位人日；假设开发者熟悉仓库、工具链已由用户准备、评审响应正常、有相应设备，包含局部单测但不包含签名/许可等待、所有兼容机型或本地候选抢救。不构成日历工期承诺，更不代表 AI 在本次会话的执行时间。S0 核对后应按 diff 重新估算。

| 包 / 估算 | 实际候选文件；拟新增明确标 NEW | 依赖 / 交付 | 验收 / 停止条件 |
|---|---|---|---|
| **W01 基线与登记，1–2** | `docs/README.md`,`docs/02-inventory.md`,`surfaces/README.md`,`docs/profiles/r6-surfaces.md` | 无；固定 M、各产品/外仓 commit、unavailable 清单 | 每产品证据级别、维护者、降级和未知有位置；不将设计稿改成 supported。没有本机候选就不评其实现。 |
| **W02 语义与 schema，2–4** | `docs/contracts/voice-assistant.md`,`docs/contracts/`；NEW presentation schema/fixtures | W01；三个 origin、prefs、job/audio/lease 错误合同 | 旧 fixtures 不变；新未知字段/版本明确拒绝或协商；不为 TTS 放宽 weak 控制。 |
| **W03 授权与身份绑定，3–5** | `src/authorization.ts`,`src/surface-read-grant.ts`,`src/presentation.ts`,`src/agent-input.ts`；NEW `src/speech/authorization.ts` | W02；提供只读 origin resolver、profile-use grant | 跨设备/代际/父设备/profile/项目拒绝；需要 owner token 才能让普通设备工作即停止重审。 |
| **W04 凭据与 endpoint，3–5** | `src/private-fs.ts`,`src/gateway.ts`；NEW credentials/endpoint policy | W02；管理注册、secret ref、SSRF/日志保护 | 假密钥/本地 HTTP fixtures、DNS/redirect 负例；若需任意代理/shell 模板则停止，不绕过。 |
| **W05 豆包适配器，2–4** | NEW `src/speech/providers/doubao-v3-sse.ts` + 测试 | W04；严格 SSE parser、固定 voice/resource preset | mock 碎片/错误/截断先过；已有账号固定句 probe 才可标可用；无真实账号只标 integration pending。 |
| **W06 兼容适配器，2–3** | NEW `src/speech/providers/openai-speech-v1.ts` + fixtures | W04；明确字段/格式/auth none/bearer；Kokoro v0.9.0 为首验候选 | 不强制 models/voices；格式错误拒绝；用户没有运行服务不安装、不伪造成功。 |
| **W07 job/仲裁/资源，4–6** | `src/gateway.ts`,`src/source-observations.ts`；NEW `src/speech/service.ts`,`jobs.ts`,`audio-resources.ts` | W03/05/06；SQLite 幂等、episode、async202、有限 worker | ACK 丢失、崩溃、撤权、两设备竞争、unknown 不重发；必须引入新大规模事件总线才能做则停下缩范围。 |
| **W08 ingress/relay 闭环，1–3** | `src/device-ingress.ts`,`src/device-relay.ts`；NEW `tests/presentation-ingress.test.ts`、`tests/presentation-relay.test.ts` | W07；精确 route 白名单和认证流 | owner/source/任意URL负例仍拒绝；不加通配 `/v1/*`；不靠延长 relay 无限超时解决同步设计。 |
| **W09 Web 设置/播放，3–5** | `web/app.js`,`web/index.html`；NEW 固定播放/设置模块（按现有构建方式） | W07/08；四组合、试听、Blob、拒播 UI | Chromium/Firefox/WebKit 生命周期与 off 零调用；不得把 owner bearer 放模型 iframe 或音频 URL。 |
| **W10 GM800 AudioCoordinator，3–6** | `surfaces/linux/display/src/audio/MusicPlayer.cpp`、同目录 `AlsaCapture.cpp`、现有 Linux display 工程；NEW AudioCoordinator/SpeechAudioOutput 及测试 | W07/08；录音/音乐/TTS 仲裁、认证拉取、显示层 | 取消/灭屏/恢复意图/音量真机；仍用全局 pkill 即不通过。未取得本机候选不得声称已完成旧 TTS 迁移。 |
| **W11 Apple，3–6** | `App/VoiceSheet.swift`,`App/DisplayMedia.swift`,`App/SettingsPane.swift`,`Sources/OctoCore/Assistant/AssistantModels.swift`；NEW AudioCoordinator | W02/07/08；iPhone/iPad先，watch另子包 | 两次录音夹播、来电/耳机/后台；仅 mock/模拟器通过不能上调真机支持状态。 |
| **W12 Android，3–6** | `surfaces/mobile/android/core/src/main/java/org/octoooo/r6/AssistantMessages.kt`、同目录 `CredentialVault.kt`、现有 `app/` 工程；NEW audio output/coordinator | W02/07/08；修 byte 回退、phone/tablet/display 分 profile | API35+焦点、无GMS前台、三安装身份分别验证；wear 不被 phone 通过顺带标绿。 |
| **W13 Harmony，先 spike 1–2，再2–5** | `entry/src/main/ets/model/SurfaceClient.ets`,`CredentialVault.ets`,`DisplayBoard.ets`,`pages/Index.ets`；NEW AudioOutput | W02/07/08；SDK/媒体/生命周期小样 | 无官方工具链/签名/设备时停在 pending；不转调 Android 代码假充原生支持。 |
| **W14 固件，有界音频每产品2–5** | `firmware/tab5/main/octo_audio.{h,c}`；`firmware/ai-passport/components/bsp/include/bsp_audio.h`及实现；共享协议目录 | W02/07/08；不同板分别小包、格式协商/ring/取消 | 内存/音调/PTT/断流/输入任务实测；资源不足就 static/text/伴机降级，不强塞播放器。 |
| **W15 sprite 制作与分发，4–7** | `web/`、现有管理入口；NEW `src/avatars/manifest.ts`,`import.ts`,`assets.ts`、可终止解析 worker | W02/03/04；A完整流程、有限格式/低档资源 | 初学者不写代码完成；坏包攻击、导出重导入、撤销、旧版回滚通过；需任意JS/云生成才可创建即重审。 |
| **W16 各端 sprite renderer，普通端每族1–3，弱端另测** | Apple/Android/Harmony 现有页面；Linux UI；firmware LVGL；NEW 极薄 renderer | W15；poster/mouth/state/无障碍 | Off 无循环；不遮挡控制；每正式支持端记录 decoded memory 和真实效果。 |
| **W17 外仓接线，每外仓先1–2勘察** | round `mini/host/bridge.py`,`mini/firmware/`；Aindle `kindle/oasis1/`；Q10 `ai-terminal/q10_monitor.py` | W01/02；先确认维护者与独立身份，后拆实际 diff | 保持现有回程/租约/实验红线；未实现完整配对时不能直接授予主仓权限；Q10 音频/GUI不纳入首期。 |
| **W18 Cubism 许可/平台小样，技术2–4/候选平台** | NEW 独立可选 runtime module；具体 Core/Framework 锁定文件；既有平台工程 | W15；书面许可先行，选一组实际模型、目标ABI | 无合法发布范围/准确包/真实回放则停止S4；不开启全体设备，不替换GM800显示栈。许可等待不估人日。 |
| **W19 AI 制作工作流，勘察2–4后再估实现** | NEW `docs/`制作指南、可选工作台 job contracts；不修改Agent控制层 | A/B稳定后；外部已有服务能力检测、checkpoint、人工回退 | 每阶段真实产物与回放证据；Bridge不能导出则人工导出；云Editor许可未关不开放服务。 |

这些包不必对应预定数量 PR。应按实际 diff 切：例如 W07 的 SQLite 幂等、HITL episode、audio resource 可拆三个独立可测试补丁。已有 `src/gateway.ts` 为集成位置，不应把所有实现继续堆进这个入口文件。

## 15. 保留现行 required gates，并增加有判定性的测试

### 15.1 不降低现有门禁

本轮 `package.json` 的 root `gate` 为：

```text
pnpm lint
pnpm typecheck
pnpm test
pnpm test:browser
pnpm e2e
pnpm build
```

实际由脚本串联执行，保留原顺序/语义。还存在 contracts、全浏览器等入口；原生工程须按其 `surfaces/scripts/verify-surfaces.sh` 和各平台工程测试构建，不拿 Node gate 替代 native。外仓圆屏沿用 `mini/gate-voice.sh` 等自己的门禁。[R30][R19][R25]

本轮没有跑 gate，也未将历史文档的通过/失败当今天的执行结果。仓库 CI/受保护分支若有额外 required checks，实施时同样保留；本文的新增测试不构成删除旧 gate 的授权。文档-only 变更不必无差别构建所有平台，但可执行改动合并必须满足影响范围的现行 required gates。

### 15.2 最低回归矩阵

| 编号/组 | 测试输入 | 必须可观察的结果 |
|---|---|---|
| T01 默认 | 干净安装、新配对、旧客户端升级 | 两开关关；无 provider secret 读取、合成/头像资源后台请求、动画时钟。 |
| T02 四组合 | 四种设置依次切换 | 无交叉依赖；关闭一项不能关掉另一项；旧录音/业务照常。 |
| T03 显式试听 | 两项都关，主动点固定句试听 | 有一次性授权、明确位置/费用；只一次请求；保存不自动重测。 |
| T04 配置 | 错 key、不可用 voice、auth none、自托管无 voices/models | 错误类别准确；不发无意义 discovery、不静默改 provider。 |
| T05 网络拓扑 | 云网关+localhost、本机网关+LAN、公网网页+本地网关 | 定位是哪一段不可达；不让用户关闭 TLS 安全检查。 |
| T06 SSRF | metadata、重定向、私网DNS回绑、IPv6映射、异常端口、user-info | 请求在 egress 层被拒绝；秘密不转发；准确登记的本地合法目标仍可用。 |
| T07 字节合同 | 中文、emoji、组合字符、300/301与1500字节边界 | 各端相同有效 UTF-8；不切半个码点；不可读全文伪装为短 speech。 |
| T08 源对象 | Assistant turn、AgentInput message/revision、来源 attention | 正确 resolver；queued/unknown 不称完成；越权引用返回拒绝。 |
| T09 授权代际 | 重新绑定同 device_id、撤销父设备、换 profile | 老 job/资源不能继续取；新 capability 声明不恢复权限。 |
| T10 资源裁剪 | full 与 summary 两设备读同一事项 | summary 不获得全文音频、标题或 envelope 附带正文；不共用错误缓存。 |
| T11 非设备 token | source token、owner token 用在设备播放入口 | 不冒充设备；管理接口不进入 relay。 |
| T12 重复事件 | nonce重复、刷新列表、HITL同状态连续观测、重连 | 不新开 provider attempt，不重复自动外放。 |
| T13 多端竞态 | 两设备同刻申请；获胜端播放后ACK丢失 | 原子一个自动尝试；未知不自动转移；手动重播有明确意图。 |
| T14 重启 | worker提交前/提交后/ready/playing期间重启 | 未提交可安全恢复；已提交未知不重发；过期数据不补播。 |
| T15 SSE 健壮性 | 字符/行跨chunk、CRLF、多data、坏base64、错误码、异常EOF | 精确组包/终态；损坏不播放；字节/时长超限及时取消。 |
| T16 二进制响应 | 错Content-Type、损坏WAV、实际采样与descriptor不符 | 拒绝或明确适配，不能高速/低速变调播放。 |
| T17 成本 | 429、连接失败、发送后超时、provider取消未知 | 有界尝试、账单unknown、无自动换云；上限在并发前生效。 |
| T18 浏览器 | 未手势/拒绝autoplay、切页、刷新、后台 | blocked有手动入口；fetch/Blob/context释放；不能缓存私密音频。 |
| T19 移动音频 | 来电、闹钟/焦点丢失、耳机拔插、蓝牙路由改变 | 停/暂停符合明确政策，不改成外放；不擅自恢复音乐/敏感回复。 |
| T20 录音优先 | 播报中再次按住录音；录音结束有迟到音频 | 立即停止旧声音/嘴型；旧generation回调丢弃；采集不被污染。 |
| T21 锁屏/息屏 | 手机锁屏、Linux blank、腕降、普通视图隐藏 | 与设定一致；不能将界面空闲锁屏等同OS授权继续有效。 |
| T22 Quiet/privacy | 跨午夜、夏令时、HITL标题未opt-in、公共空间 | 不自动外放细节；播放不是 read/dismiss/approval。 |
| T23 开关撤销 | 请求中/下载中/解码后/播放中关闭TTS或撤权 | 各层取消；明确离线已交付数据残余风险，不能假装远程瞬时抹除。 |
| T24 GM800音乐 | 音乐被录音暂停、用户又手动暂停、随后TTS结束 | 不擅自恢复；只停own PID，无全局pkill；音量控制保留。 |
| T25 固件 | 峰值内存、采样切换、断流、Wi-Fi重连、按键/触摸 | 有界ring、输入任务可用、无堆增长/变调；失败回文字。 |
| T26 包攻击 | ZIP穿越/链接/炸弹/重名、巨图/无限帧、未知runtime、外部JS/URL | staging拒绝，不触及ownerkey，不加载外链，资源回收。 |
| T27 Cubism二进制 | 缺纹理、不支持版本、极值/组合、损坏moc3 | 拒绝或明确降级；进程隔离/consistency与目标SDK证据。 |
| T28 嘴型 | 开始/缓冲/暂停/取消/切速、包络错hash | 用播放时钟；停播闭嘴；不以网络到达时间驱动。 |
| T29 无障碍 | reduced motion、读屏、字号、按钮可达、大/小窗口 | 形象可隐藏；审批/录音/停止/音量永远不被遮挡。 |
| T30 制作A | 非技术用户只有一张自有图 | 不写代码完成静态/轻量角色、预览、选设备、导出/重导入。 |
| T31 制作B/C | 只有PSD、损坏模型、AI取消、人工修正后重试 | PSD不误标成模型；人工修正保留；真实导出且重导入后才完成。 |
| T32 外仓/实验 | 圆屏host播报、Kindle租约、Q10/旧iPad/watch-lite | 报实际输出位置；受限投影到期清除；实验不接生产数据。 |

### 15.3 减少无意义的测试膨胀

共享合同采用小规模、覆盖语义边界的 golden fixtures；UTF-8、授权代际、去重状态机用表驱动/性质测试，不为每个平台复制成千上万条文本变体。平台测试只覆盖真正不同的音频/生命周期/资源行为。

Fake provider/假时钟/mock authorization 放在单元和集成层；真实 key/实播只进入隔离的人工授权验收环境，不进入公共 CI 和截图。每个正式支持产品至少一条跨设备竞争、一次取消/撤权、一次前后台/重启/路由变化实机链路。没有硬件的条目保持 pending，不用“编译成功”抵扣音质和可靠性。

## 16. 性能与持续验证：指标必须能被测量

以下均为 **初始目标**，不是本次实测，也不是任意 API 的保证。

| 指标 | 初始约束/目标 | 测量口径与停止条件 |
|---|---|---|
| Off 成本 | 无新增常驻动画循环、无功能后台外部调用 | 网络拦截+secret读取spy+任务计数；正常业务原有调用分开统计。 |
| 本地取消 | 普通端争取 p95 ≤200ms 的声学停止/嘴型停止 | 时间从本地取消输入到播放器停止确认/可观察输出；逐真机测。达不到就记录实际值并修复或降低支持级别，不伪造目标达成。 |
| 首音延迟 | 先建基线，再定每provider/profile的SLO | 分网络/队列/提供商/校验/下载/解码/设备开播的 p50/p95；一期完整缓冲应叫“可播时间”，不套provider首包数字。 |
| 普通端动画 | 目标30fps，上限可降；静态始终可选 | 固定模型、窗口/OS、前台功耗；不只测空白几何示例。 |
| 弱端动画 | 优先静态；只有余量足够才尝试10–15fps | PTT、触摸/按键、音频和内存优先；不达标直接降级，不升级图形栈硬撑。 |
| GM800持续性 | 至少30分钟初筛，后续多轮/长时验证 | 观察内存趋势、进程残留、温度、输入丢失与录音稳定；30分钟无问题不是长期稳定性证明。 |
| 音频/模型资源 | 每部署有限并发/临时存储/解码预算 | 必须统计峰值而非平均；超预算可拒绝，不影响主业务。 |
| 创建成功率 | A非技术用户无需代码完成；B真实回放 | 分开计“生成图片、成功导入、成功绑定、成功导出、各端可播、用户认为可用”，不合并成一个成功数。 |

发布证据建议每产品一份 JSON/Markdown 记录：commit、制品SHA256、硬件与OS、SDK/Core或provider adapter版本、配置revision（无密钥）、测试时段、上述用例结果、音频输出位置、已知限制、失败与回滚记录。不得上传秘密、真实提示词或录音作为公共证据。

## 17. 仍需确认的事项及阻塞范围

| 待确认项 | 向谁确认 / 所需证据 | 阻塞哪些阶段 | 不阻塞什么 |
|---|---|---|---|
| GM800是否真正运行未提交SpeechOutput候选 | 用户/维护者提供无秘密diff、制品hash、准确设备身份及原同意范围 | 仅旧管线迁移和该设备最终回滚验收 | 远端新增链、Web、合同、sprite。 |
| Live2D应用分类与开源/免费分发条件 | 权利方书面答复；说明用户导入、Web/原生多平台、商业模式 | S4对外发布 | TTS、纯自主sprite、用户图片制作。 |
| 云端代运行Cubism Editor是否获许可 | 权利方确认Service Bureau/席位/执行拓扑 | S5云Editor服务 | 用户自有本地Editor、人工导入、其他非Cubism工具。 |
| Harmony Native包与目标ABI到底可得吗 | Live2D/开发者具体下载包、版本、文档/示例、真机编译 | Harmony完整Cubism | Harmony轻量、其他端Cubism研究。 |
| GM800的实际EGL/GLES、内存/CPU余量 | 目标设备驱动/运行证据 | GM800完整Cubism | Qt静态/轻量与语音。 |
| Apple/Android选Native还是受控WebView | 同一模型、同设备的维护/启动/内存/触摸/恢复比较 | 相应端S4最终runtime选型 | 原生轻量和TTS。默认先Native小样，不先全屏WebView。 |
| 豆包账号资源、通用女声、实际计费/取消语义 | 用户在可信配置页主动probe；供应商文档/答复 | 豆包真实联调与公开可用声明 | fake-provider开发、兼容API及sprite。无需向聊天交key。 |
| 用户是否已有可访问的本地服务/隧道 | 地址拓扑及脱敏健康结果；确认调用从哪台网关发出 | 该用户profile生效 | 其他provider与离线制作；不为此自动安装。 |
| 独立桌面外仓/安装包确切位置 | 用户/维护者提供仓库、ref、产品标识 | 原生桌面适配 | 桌面Web覆盖。不能推断工程不存在。 |
| 各手表/固件/BOOX具体硬件支持 | 真实型号、OS、音频驱动/权限、运行记录 | 对应条目从pending升supported | 已验证普通端；不强制发布弱端播放器。 |
| 第三方角色和默认素材权利 | 创作者许可、来源与允许修改/复制/展示范围 | 相关素材发布/共享 | 用户自有图片；不用该素材也可交付基础功能。 |
| ChatGPT/MCP实际执行权限 | 当前宿主实际工具列表、账号授权、网络路径 | S5具体自动操作路线 | 人工文件流、已有本地MCP客户端、TTS/头像运行。 |
| 自动播报策略：个人/公共设备/锁屏/安静时段 | 用户产品决定；默认本文的保守策略 | 默认策略最终验收 | schema、安全和播放基本能力。 |

**可立即独立推进的最小集合：W01—W04、严格的两种 provider mock、来源引用/UTF-8 fixtures、Web 原型播放、sprite 导入安全与本地制作。** 不应把所有产品开发挂在 Live2D 许可或某一台手表签名上。

## 18. 对附件十二节逐条裁决

| 附件章节 | 裁决 | 本终稿中的实质修订 |
|---|---|---|
| §1 决策摘要 | 保留方向 | 明确普通用户成功路径与发布条件分离；增加profile-use授权、AI宿主权限核验。 |
| §2 当前源码/架构 | 必须修订事实层 | 远端SHA相同但脏文件不可读；管理面祖先已合入；AgentInput已存在；不引用unavailable行号。 |
| §3 全端覆盖 | 扩充/纠正 | 分清Android/Linux GM800；补AppleTV/无屏计划；圆屏Mac输出；Q10文本实验；Harmony官方Native支持声明与包证据差异。 |
| §4 用户流程 | 保留并补齐 | 一次性试听与off分开；状态区分desired/effective；弱端偏好不能扩权；公共空间与quiet明确。 |
| §5 拓扑/密钥 | 保留并具体化 | 真正endpoint allowlist/DNS拨号绑定；分清浏览器→网关/网关→provider；补当前LNA；存储权限不等于加密。 |
| §6 合同/闭环 | 较大修订后采用 | 三类origin、异步202、不同nonce/自动尝试键、profile消费授权、音频鉴权、unknown不补播。 |
| §7 角色包/嘴型 | 保留并补强 | 完整解码预算、受限解析、固定runtime、MOC3攻击面、播放时钟/编码延迟、离线缓存不可绝对追回。 |
| §8 三条制作路径 | 保留分类，调整承诺 | A必须完整产品化；B真实导出/重导入；C先半自动文件流；不依赖网页Pro能写本地MCP。 |
| §9 调研裁决 | 更新证据 | 新增官方拆分插件、Kokoro v0.9.0取消修复、StandRig兼容未实现、Bridge导出边界、Editor Service Bureau。 |
| §10 阶段/回滚 | 保留并拆小包 | 远端新增与本机迁移双路径；profile/key删除与回滚分开；S4/S5门禁不阻塞S3。 |
| §11 验收/性能 | 保留目标并更可判定 | 服务端完整缓冲不等于MCU全缓冲；物理精确一次不可承诺；增加测试层次、实际输出位置与unknown。 |
| §12 待确认事项 | 保留并细分阻塞 | 增加云Editor服务许可、Astra宿主权限、现有本地候选证据与各端独立推进。 |

## 19. 来源、版本与阅读范围

### 19.1 源码证据登记

主仓下面所有链接固定到 M；阅读范围为相关入口的全文或定向片段，**不是全仓每行安全审计**。目录和检索结果只支持路径/代码出现，不冒充完整实现审计。两份 unavailable 文档不进入事实依据。平台历史验收文件没有在本轮重新执行。

| 编号 | 直接来源 | 用途 |
|---|---|---|
| R01 | [分支快照接口][R01]；[管理面→M比较](https://api.github.com/repos/Octo-o-o-o/Octoooo/compare/19dc6be7a1c153c38d9b424ef14dd5b3e7b89d28...251f7134dd29623b29090979e996958b108d069f) | 本轮读取main与附件SHA一致、ahead5。接口将来会变化，本文记录固定结果。 |
| R02 | [docs/README.md][R02] | 文档证据层级、品牌/内部标识、设计稿与历史事实。 |
| R03 | [src/assistant.ts][R03]，重点1–230 | speech/text bytes、会话/turn/绑定、回复结构。 |
| R04 | [src/agent-input.ts][R04]，重点1–130 | 真实控制消息、独立项目授权、重启unknown。 |
| R05 | [src/device-ingress.ts][R05] | 实际HTTP/WS白名单与TLS入口边界。 |
| R06 | [src/authorization.ts][R06]，重点1–190 | 设备绑定、grant、呈现cap、已有管理表。 |
| R07 | [src/presentation.ts][R07] | 既有内容裁剪，不应被音频旁路。 |
| R08 | [src/source-observations.ts][R08]，重点1–150 | 完整来源身份、状态变化，未含attention_epoch。 |
| R09 | [src/surface-read-grant.ts][R09] | 只读grant入口，不是控制授权。 |
| R10 | [src/private-fs.ts][R10]，重点1–140 | 私有文件系统保护，不是通用加密key vault。 |
| R11 | [Apple AssistantModels.swift][R11] | speech回退限制。 |
| R12 | [Android AssistantMessages.kt][R12] | 未同样截短的回退。 |
| R13 | [GM800 MusicPlayer.cpp][R13]；重点138–211 | 录音/灭屏/意图/全局pkill。 |
| R14 | [src/device-relay.ts][R14] | 有限设备转发、短请求超时。 |
| R15 | [web/app.js][R15]，重点1–150 | 当前Web绑定、偏好、管理会话与连接。 |
| R16 | [Passport bsp_audio.h][R16] | 音频write/read及切频注意。 |
| R17 | [firmware/README.md][R17] | 不同板型、共享合同与外仓边界。 |
| R18 | [Apple App目录][R18]，VoiceSheet.swift / DisplayMedia.swift | 已检索实际AVAudioSession录音/播放调用；不提供未核准的精确局部行号。 |
| R19 | [surfaces/README.md][R19] | 真实平台工程与verify入口。 |
| R20 | [Harmony CredentialVault.ets][R20]；同目录SurfaceClient.ets | AssetStoreKit、设备代际/清理与child路径。 |
| R21 | [r6-surfaces.md][R21] | 产品/弱端/历史验收与原协议边界；不覆盖更新代码。 |
| R22 | [mac-surface.ts][R22]，重点1–120 | 可信通知适配器而非图形桌面App。 |
| R23 | [Aindle README，固定外仓commit][R23] | Kindle/HTML/PNG、mock和只读边界。 |
| R24 | [Q10 Lab README，固定外仓commit][R24] | 单设备Term49文本实验，不是e-ink/nativeGUI。 |
| R25 | [Round Agent Monitor README，固定外仓commit][R25] | Mac播报、板端未实现、Claude受限回程、外仓gate。 |
| R26 | [Tab5 octo_audio.h][R26]及octo_audio.c检索入口 | 有界采集与播放器扩展候选，不宣称现成TTS。 |
| R27 | [ipad2-monitor README][R27] | 隔离实验不连真实网关。 |
| R28 | [watch-lite README][R28] | W0 mock与正式watch端分离。 |
| R29 | [docs/02-inventory.md][R29] | 库存/计划与产品实现分离。 |
| R30 | [package.json][R30] | 当前required gate脚本与独立测试入口。 |
| R31 | [可选管理面计划][R31] | 与实际代码/分支祖先交叉核对。 |
| R32 | [voice-assistant合同][R32] | 确认/取消/迟到/语音请求既有语义。 |
| R33 | [Apple Credentials.swift][R33] | 已读完整 Keychain 实现；不是 provider key vault。 |
| R34 | [Android CredentialVault.kt][R34] | 已读完整 AndroidKeyStore / AES-GCM 实现。 |
| R35 | [src/gateway.ts][R35]，重点1–65 | 已有 AgentInput、授权、呈现、STT、registry 等装配关系；新服务的集成入口。 |

### 19.2 外部证据登记

**所有外部来源访问日：2026-09-22。** 页面未给出可核验发布日期就写未标注，不用抓取时间当发布日期；作者 main 分支不是固定 release，也不把计划当已发布功能。下列直接链接方便实施者重新锁定具体版本。

| 编号 | 来源与版本/日期 | 证据边界 |
|---|---|---|
| E01 | [OpenAI GPT-6 Astra模型页][E01]；页面快照，发布日期未单列 | 模态/可调用工具；未检查用户账号实际权限/配额。 |
| E02 | [OpenAI Image generation指南][E02]；当前列GPT Image2.5系列 | 模型与工具分离、图像输出；没有PSD/moc3输出保证。 |
| E03 | [ChatGPT Developer mode / MCP说明][E03]；动态帮助页 | 产品计划与read/fetch/write/agent模式差别。 |
| E04 | [Secure MCP Tunnels官方指南][E04] | 已有本地组件+授权连接方案；不是自动到达localhost。 |
| E05 | [ChatGPT与API账单说明][E05] | 订阅与API账单分开。 |
| E06 | [See-through作者仓库][E06]；V3 2026-04-14 | 研究实现与作者环境要求；paper DOI10.1145/3799902.3811209。 |
| E07 | [See-through issue36][E07]；2026-08-21报告 | 环境依赖问题的原始报告，不宣称当前版本仍必然失败。 |
| E08 | [StandRig英文README][E08]、[LICENSE](https://github.com/sayaka-aiart/StandRig/blob/main/LICENSE)；0.2.0 | own JSON/browser runtime与输入限制；未复现作者生产角色E2E。 |
| E09 | [StandRig RUNTIME_COMPATIBILITY][E09] | 明确写尚未实施；0.3.0目标不是当前发布。 |
| E10 | [Cubism API Bridge英文README][E10]；Editor5.4alpha2/API1.1.0目标 | 实验API覆盖/不能保存导出等边界；真实Editor全组合未验证。 |
| E11 | [Qwen-Image-Layered仓库][E11]；2025-12-19发布 | RGBA/PSD等与per-layer prompt限制；非绑定。 |
| E12 | [CubismNativeSamples正式release5-r.5][E12]；2026-04-02 | 本轮GitHub latest接口返回的NativeSamples正式版本，不泛化所有SDK。 |
| E13 | [Live2D Expandable Applications][E13] | 单独审批/特别发布协议；适用性需权利方判断。 |
| E14 | [Live2D Proprietary Software许可][E14]；v2.1/2025-02-03 | Core与MotionSync Core，不是开源框架许可。 |
| E15 | [Live2D Open Software许可][E15] | 框架/衍生/发布定义；与Core/Editor分开。 |
| E16 | [SDK平台表][E16]；页面更新标记2024-12-19 | 列HarmonyOS等支持声明，但旧表不能代替准确包/ABI/真机。 |
| E17 | [Native Core平台库README][E17]；develop快照 | LinuxARM64位于experimental路径；有库不等于LinuxFB可渲染。 |
| E18 | [Live2D SDK发行许可总览][E18] | 正常豁免与Expandable例外。 |
| E19 | [Live2D样例模型使用条件][E19] | 原创/联名/外部素材不能一概授权。 |
| E20 | [官方moc3 consistency工具页][E20] | 模型二进制安全的官方依据；不把历史版本号当最新修复版。 |
| E21 | [Android audio focus官方文档][E21] | API35+焦点资格与平台中断；仍需应用协调。 |
| E22 | [MDN Autoplay指南][E22] | 用户手势/拒播处理；Web配置不绕过浏览器策略。 |
| E23 | [Chrome Local Network Access][E23]；2025-06-09发布、2025-09-29更新 | 与旧PNA预检路线的区别；其他浏览器另测。 |
| E24 | [Apple Handling audio interruptions][E24] | 平台官方入口；动态正文读取有限，具体实现需SDK/真机验证。 |
| E25 | [ByteDance首方TTS脚本][E25]；读取blob SHA `09777a499fc4f4cd2032fd73e4a375a684554aa2` | X-Api-Key/SSE/preset/实际body；blob SHA不是commit，不能把示例当生产probe。 |
| E26 | [豆包新HTTP单向流式文档][E26]；检索显示2026-09-14更新 | 本轮动态正文不可完整取得；不以片段独自认证接口；与首方样例及真实probe交叉核。 |
| E27 | [OpenAI Speech API参考][E27] | 兼容基线字段；第三方实现必须单独probe，不继承全部特性。 |
| E28 | [Kokoro-FastAPI作者仓库][E28] | Speech API、编码与部署路线作者声明，不当性能测量。 |
| E29 | [Kokoro-FastAPI v0.9.0 release][E29]；2026-09-10 | 断连清理修复等实际release记录，未在Anyvia复现。 |
| E30 | [Xinference audio能力文档][E30] | 不同模型/voice/参考音频要求，不能笼统兼容。 |
| E31 | [JFrog原始安全分析][E31]；2026-04-22 | 明确受影响2.6.0–2.6.2；不判断用户环境已受影响，也不推断所有后续版安全。 |
| E32 | [Qwen3-TTS作者仓库][E32]；2026-01-22模型发布 | 0.6B/1.7B与不同语音能力；97ms等作者指标不进入Anyvia承诺。 |
| E33 | [Anime2.5DRig作者仓库][E33] | browser/PSD/JSON/PNG等声明；无本轮全链复现。 |
| E34 | [StretchyStudio作者仓库][E34] | 外部制作研究候选；完整导出互通未知。 |
| E35 | [Live2D官方Photoshop拆分插件][E35]；具体最新版本未由页面取得 | 半自动拆分、Windows/Apple M、PRO要求；未核自动化API。 |
| E36 | [Cubism Editor软件许可][E36]，尤其§5.1.7 | Service Bureau限制与受托创作区分；云端服务适用性待官方。 |

---

## 最终执行裁决

**先把“谁可以把哪句话、用谁的服务、在哪台设备上、什么时候说出来”做成可验证的小闭环，再扩大设备和角色表现。**

建议启动 S0、S1 与纯轻量 S3；原生端按独立证据逐一推进。正式 Cubism 和云端 AI Editor 服务分别设许可/平台门；StandRig/研究拆层工具保持可替换的进阶路线。接受无法播放的端明确降级，但不接受把伴机播放、构建成功、设计图或研究演示包装成全端已经生产可用。


<!-- 参考链接定义：保留在同一文件，便于离线阅读和后续锁版本 -->
[R01]: https://api.github.com/repos/Octo-o-o-o/Octoooo/branches?per_page=100
[R02]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/README.md
[R03]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/assistant.ts#L1-L230
[R04]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/agent-input.ts#L1-L130
[R05]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/device-ingress.ts#L1-L29
[R06]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/authorization.ts#L1-L190
[R07]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/presentation.ts
[R08]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/source-observations.ts#L1-L150
[R09]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/surface-read-grant.ts
[R10]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/private-fs.ts#L1-L140
[R11]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/apple/Sources/OctoCore/Assistant/AssistantModels.swift
[R12]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/android/core/src/main/java/org/octoooo/r6/AssistantMessages.kt
[R13]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/linux/display/src/audio/MusicPlayer.cpp#L125-L211
[R14]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/device-relay.ts
[R15]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/web/app.js#L1-L150
[R16]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/firmware/ai-passport/components/bsp/include/bsp_audio.h
[R17]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/firmware/README.md
[R18]: https://github.com/Octo-o-o-o/Octoooo/tree/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/apple/App
[R19]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/README.md
[R20]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/harmonyos/entry/src/main/ets/model/CredentialVault.ets
[R21]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/profiles/r6-surfaces.md
[R22]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/adapters/mac-surface.ts#L1-L120
[R23]: https://github.com/Octo-o-o-o/aindle/blob/0255ccb902b449f09bed3ed6627e08921b08d3f8/README.md
[R24]: https://github.com/Octo-o-o-o/q10-lab/blob/d11b2d1f204686c92704d744882e2c42b799a039/README.md
[R25]: https://github.com/Octo-o-o-o/round-agent-monitor/blob/150ffae10c369020e2182056a523b68734c84312/README.md
[R26]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/firmware/tab5/main/octo_audio.h
[R27]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/experiments/ipad2-monitor/README.md
[R28]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/experiments/watch-lite/README.md
[R29]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/02-inventory.md
[R30]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/package.json
[R31]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/plan/2026-09-20-optional-management-console.md
[R32]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/docs/contracts/voice-assistant.md
[R33]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/apple/Sources/OctoCore/Credentials.swift
[R34]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/surfaces/mobile/android/core/src/main/java/org/octoooo/r6/CredentialVault.kt
[R35]: https://github.com/Octo-o-o-o/Octoooo/blob/251f7134dd29623b29090979e996958b108d069f/src/gateway.ts#L1-L65
[E01]: https://developers.openai.com/api/docs/models/gpt-6-astra
[E02]: https://developers.openai.com/api/docs/guides/image-generation
[E03]: https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt-beta
[E04]: https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
[E05]: https://help.openai.com/en/articles/9039756
[E06]: https://github.com/shitagaki-lab/see-through
[E07]: https://github.com/shitagaki-lab/see-through/issues/36
[E08]: https://github.com/sayaka-aiart/StandRig/blob/main/README.en.md
[E09]: https://github.com/sayaka-aiart/StandRig/blob/main/docs/RUNTIME_COMPATIBILITY.md
[E10]: https://github.com/sayaka-aiart/cubism-api-bridge/blob/main/README.en.md
[E11]: https://github.com/QwenLM/Qwen-Image-Layered
[E12]: https://github.com/Live2D/CubismNativeSamples/releases/tag/5-r.5
[E13]: https://www.live2d.com/en/sdk/license/expandable/
[E14]: https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html
[E15]: https://www.live2d.com/eula/live2d-open-software-license-agreement_en.html
[E16]: https://docs.live2d.com/en/cubism-sdk-manual/platform/
[E17]: https://github.com/Live2D/CubismNativeSamples/blob/develop/Core/README.md
[E18]: https://www.live2d.com/en/sdk/license/
[E19]: https://www.live2d.com/en/learn/sample/model-terms/
[E20]: https://www.live2d.com/en/cubism/download/moc3/
[E21]: https://developer.android.com/media/optimize/audio-focus
[E22]: https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay
[E23]: https://developer.chrome.com/blog/local-network-access
[E24]: https://developer.apple.com/documentation/avfaudio/handling-audio-interruptions
[E25]: https://github.com/bytedance/agentkit-samples/blob/main/skills/byted-text-to-speech/scripts/text_to_speech.py
[E26]: https://www.volcengine.com/docs/DoubaoVoice/unidirectional-streaming-text-to-speech-http
[E27]: https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create
[E28]: https://github.com/remsky/Kokoro-FastAPI
[E29]: https://github.com/remsky/Kokoro-FastAPI/releases/tag/v0.9.0
[E30]: https://inference.readthedocs.io/en/latest/models/model_abilities/audio.html
[E31]: https://research.jfrog.com/post/xinference-compromise/
[E32]: https://github.com/QwenLM/Qwen3-TTS
[E33]: https://github.com/852wa/Anime2.5DRig
[E34]: https://github.com/MangoLion/stretchystudio
[E35]: https://www.live2d.com/en/cubism/download/material-separation-ps-plugin/
[E36]: https://www.live2d.com/eula/live2D-editor-software-license-agreement_en.html
