# Anyvia 全端 TTS 与用户自制形象：源码核验融合终稿

日期：2026-09-23。本文为本主题唯一方案入口（SoT）。设计已进入实施，当前第八轮五台物理设备与真实豆包验证见[现行评审](2026-09-23-tts-avatar-code-review.md)；真机产品验收未完成。下文“未实施/只读”等描述保留为方案形成时的历史，不代表当前候选。

Supersedes：09-22 [原方案](../plan/2026-09-22-cross-surface-tts-avatar.md)、原 Pro 提问稿，以及两份 Pro 报告中的实施建议。报告原文作为输入保留，不成为执行指令；历史事实不被本文抹除。既有总架构、业务权限和 required gates 继续有效。

完整读取输入：[A：文件名带 (1)，898 行](../00-inputs/2026-09-23-tts-avatar/pro-A.md)、[B：不带 (1)，1064 行](../00-inputs/2026-09-23-tts-avatar/pro-B.md)。见同目录 [输入校验记录](../00-inputs/2026-09-23-tts-avatar/README.md)。A 的 F01–F20、B 的 F01–F18 共 38 个有编号发现逐项裁决见 §13；其余章节、工具、工作包与测试覆盖见 §14。

## 1. 最终建议与范围

**采纳两报告的主要修正，但不原样选择任一份当施工规格。** 先做“现有授权内容 → 明确允许外发 → 用户配置的服务 → 当前设备播放”的最小完整闭环，再扩大前端和动画。第一轮交付共享 TTS、Web/GM800 适配及用户上传图片的轻量角色；完整 Cubism 和 AI 制作保留明确后续路径。

两项独立、默认关闭，用户逐设备启用；保存服务配置不自动启用。TTS 支持豆包通用女声及一个严格限定字段的兼容 Speech API。用户已有自托管服务可接入，本期不安装、下载、部署、启动模型，也不扫描 LAN。角色先让普通用户从自己的一张图片制作可用形象，正式 Live2D 单独导入，AI 辅助是第三条路线。三者不能混称。

统一协议/配置/状态/测试语义，不统一所有 UI、播放器和渲染引擎；不新增多租户、消息集群、通用插件执行器或另一个 Agent 权限层。TTS 与 avatar 绝不替代确认、已读、任务停止、queue/steer 或审批逻辑。关 TTS 不关用户已有 STT；停音不停止 Agent。

本次用户要求更新方案与实施 Prompt，不是要求本轮开始实现。文末交接由用户发给实施会话才成为新的执行请求。未 commit/push，未改变设备或现网。

## 2. 本轮证据与硬矛盾仲裁

本机 `main` / HEAD 与 `git ls-remote origin refs/heads/main` 本次均为 `251f7134dd29623b29090979e996958b108d069f`。本机有并行任务未提交改动；此 SHA 不代表当前工作树完整内容。`19dc6be…` 与 HEAD 的 left/right count 为 `0 / 5`，管理面基线已包含，不再要求重复合并分支。本轮只读源码/文档、做 Git 查询与网页复核，没有运行产品 gate、付费合成或真机验收。

| 核验事实 | 当前证据（本机工作树行号） | 裁决与影响 |
|---|---|---|
| 助手没有通用 message_id | `src/assistant.ts:66` 的 Reply 与 `:82` ActionResult；`text/speech` 上限为 `:14–15` | 确认；按 reply/action_result/Agent结果/attention 分别引用 |
| Android fallback 与 Apple 不同 | Android `core/.../AssistantMessages.kt:33` 返回全文；Apple `AssistantModels.swift:30` fallback 截 300 UTF-8 bytes | 确认；显式 speech 两端也需长度防御，不能只修 fallback |
| 既有脱敏层存在 | `src/presentation.ts:10,17`；`src/authorization.ts:18,20` binding/generation | 确认；先投影再合成，不能拿 full 音频给 summary 端 |
| 项目消息另有身份/项目限制 | `src/agent-input.ts:12,116,122,233`；get 限 device、identity 和项目 grant | 确认；不能因项目相同就向另一设备分享结果 |
| 来源无稳定审批周期 ID | `src/source-observations.ts:9–24,30`；`src/gateway.ts:963,2254` 的 ingest/bridgeAttention | 确认；不能把 observation_id 或 activity_id 自动视为稳定上游 question ID |
| 网关已桥接 Activity | `bridgeAttention` 首次 needs_attention 也生成 Activity；ingest 后另行 await createAndDeliver | 两报告对此讲得不够；不能另写一个列表观察器形成双提醒，需同事务写最小持久意图，见 §6 |
| relay 10 秒 | `src/device-relay.ts:56` setTimeout | 是上游 socket 空闲超时，不是严格整请求绝对 10 秒预算；无数据同步合成仍会超时，采纳 async202，纠正原报告的绝对时限措辞 |
| 管理面已存在 | `src/gateway.ts:847` owner/management；`src/private-fs.ts` 私有文件设施 | 确认复用；private-fs 是安全文件设施，不是现成加密 vault，也不假定已有通用原子替换 secret API |
| GM800 本地直连存在 | `SpeechOutput.h:18,46,54`，文件未进入 Git 跟踪；总架构终稿也为本地文件 | Pro 的远端 404 正确，但“本地缺证据”在本会话可关闭到源码层；设备当前制品仍未复验 |
| 全局 pkill 确实仍在 | `MusicPlayer.cpp:304` | 确认 B-F07；需改为只终止自有进程句柄，不能仅新增 TTS 绕开 |
| Apple 两处 audio session | `App/VoiceSheet.swift:149`、`App/DisplayMedia.swift:298` | 确认；同一应用协调音频，不增加互不知情的第三套 session |
| Harmony 凭据实际用 AssetStoreKit | `.../model/CredentialVault.ets:1,11–12` | 确认 B/A 对历史 HUKS 描述的纠正 |
| Passport 音频切格式 | `firmware/ai-passport/components/bsp/include/bsp_audio.h:12–17` | 有 close/open 约束；有输出接口不等于新 TTS 已真机通过 |

外仓只读定位得到当前本地 HEAD：Q10 `d11b2d1f204686c92704d744882e2c42b799a039`；圆屏 `150ffae10c369020e2182056a523b68734c84312`；r6 工作区 Aindle `0255ccb902b449f09bed3ed6627e08921b08d3f8`，与 B 的指定对象一致。Q10 README 为 Term49 文本界面，圆屏 README 明确 Mac 播报/板载喇叭未实现，Aindle README 有 mock 与 PNG/FBInk。它们是本地文件/报告事实，不是本轮真机或最新远端发行证明；不进入主仓首轮改动范围。

其他仲裁：

- A 提议 `/v2/presentation`，B 提议 `/v1/presentation`：统一选择 **`/v2/presentation` + `contract=anyvia.presentation/1`**；URL 版本不升级旧握手 schema。旧设备返回 unsupported，不能要求一起更新。
- A 的 attention=activity_id 不足以绑定来源权限，B 的完整来源 identity 更合适；保留源授权和周期，并可关联真实 Activity，但不由 activity:view 推导 source:view。
- A/B 都有“先下载再开播”和“下载需要 lease”的潜在循环：拆成 job 绑定的下载授权与单次 start 许可。下载不消费启动机会；start 不承担合成资格。
- A 忽略 Harmony Native 候选、B 主张官方列支持：本次官方平台表确有 HarmonyOS Native/OpenGL；采用 Native 与 ArkWeb 小样比较，不把表格当准确 SDK 包/ABI 已验。
- 原 GM800 使用无 `/sse` 的 HTTP chunked JSON 流；官方样例使用 `/sse`。两者是不同传输，不能仅改 URL 后沿用原 parser，也不能依据新样例否认旧候选曾可工作。

## 3. 用户体验与权限

“语音与形象”含两个独立开关。状态分 `configured / desired_enabled / effective_enabled / reason`；profile 改版使 probe 过期，不能凭旧试听保持 ready。新绑定默认关，已有 GM800 只保留其原明确同意，不传播到其他设备。

TTS 设置：服务位置 → 豆包或兼容预设 → endpoint/鉴权/model/voice → 显示请求从哪台网关发出、凭据由谁保管 → 用户主动固定句试听 → 选择允许设备、内容外发类别和触发策略 → 逐设备启用。普通用户只看到服务名、声音、位置、状态，不在主流程显示 SSE/header 等实现细节。保存只做本地校验；进入页面不探测、不合成。试听为一次明确点击授权，可在自动开关关闭时进行，说明可能计费，不增加每次播放弹窗。

可信 owner 管理面负责 endpoint/key/profile-use grant；普通设备只改自身被允许的偏好。弱端由 owner/伴机管理，新增设置不能给其通用写权限。密钥、endpoint 私密请求头和内部 credential_ref 不同步给设备。二维码不携带 owner token，不自动授权新能力。

许可取交集：有效设备/父绑定 ∩ 原对象权限 ∩ 呈现上限 ∩ profile 使用权 ∩ 内容外发目的/类别许可 ∩ 本次触发/预算/期限 ∩ 用户偏好。**可读不等于可外发，也不等于可以消费 owner 的 key。** 自托管也需目标与内容许可，不能根据 RFC1918 就推断数据不会离开用户机器。

自动回复仅在原语音发起设备；文本提问与历史默认手动播放。Siri/Shortcuts 由既有系统渠道输出，不再自动云合成一遍。HITL 默认关，另选一个通知设备，开启后默认固定句“有一项需要你处理”。详细标题不进首轮；媒体播放、角色点头均不触发 read/dismiss/confirm。

普通移动/Web 默认前台会话播放，锁屏/离开停止；公共智慧屏在自身前台且未息屏可播泛化提醒。安静时段明确 IANA 时区、周规则、跨午夜/DST；用户手动播放是否越过安静时间由显式设置决定，默认仍遵守。系统静音、音频焦点与路由约束优先，拔耳机不擅自转扬声器。

## 4. 服务位置、凭据与适配器

首期 Browser/native → 已配对网关 → provider。`localhost` 指网关主机；云网关不能自然访问用户电脑 localhost。支持准确登记的同机/LAN API 和用户已有安全可达入口；无链路提示执行位置不可达，不自动部署 tunnel/模型。浏览器→网关仍需 origin/HTTPS/浏览器权限；服务端→provider 不受浏览器 CORS 限制。保持现有部署拓扑，不为本功能绕过 TLS 或公开 owner 管理端。

`src/speech/` 新增紧凑 service/policy/profiles/jobs/providers/audio 模块；`src/avatars/` 另管资产。原 `src/presentation.ts` 保留业务脱敏职责；不新建同名呈现权限总管。不依赖全仓 monorepo 重组。

网关 credential store 首期复用 `private-fs` 能力实现最小受限 secret store；有现成 OS vault 可适配，没有则明确 0600/私有目录只是权限保护。写入采用同目录受控临时文件、完整写入/必要同步、原子替换与失败清理；基于现有 helper 真实语义补缺，不重写全部文件设施。拒绝链接/不安全 owner；不把秘密置入 SQLite 普通配置、日志、URL、诊断或未加密普通备份。云网关使用 key 时能接触明文，不宣传零知识。

Endpoint policy 在真实连接处生效：固定 scheme/host/port/base path，拒绝 userinfo、fragment、任意模板/headers、非 HTTP(S)、metadata 与未登记地址；LAN/loopback 需精确登记。解析 A/AAAA/映射地址后绑定批准的 IP 到拨号，同时保留 SNI/hostname 验证；禁止重定向和意外环境代理绕过。若部署确需代理，显式登记受信代理与最终目标校验，不把“禁代理”变成无法配置合法企业网络。网络变化使 probe 过期。限制实际响应 bytes/时长/并发/临时磁盘，不能只限制文字。

### 提供商合同

| adapter | 首轮行为 | 明确限制 |
|---|---|---|
| `doubao-v3-sse` | 固定 `/api/v3/tts/unidirectional/sse`；首轮 X-Api-Key、resource `seed-tts-2.0`、voice `zh_female_vv_uranus_bigtts`；字段映射固定版本 | 旧 App-ID/Access-Key 单独后续 adapter/auth mode，不自动尝试；resource 不是通用 model |
| `openai-speech-binary-v1` | `/v1/audio/speech`，`model/input/voice/response_format`；auth bearer/none；speed 仅明确支持后启用 | 不从 /models 推导 voices、streaming、visemes；不发送模型下载/管理请求 |

豆包 SSE 严格处理 UTF-8 跨块、CRLF、多 data 行、错误码/base64/大小和完成终态，不能坏 JSON 直接跳过仍报 ready；HTTP200 不代表成功。`X-Api-Request-Id` 只作追踪，不承诺幂等免计费。官方样例将 sample_rate 放 req_params，现有 chunked 候选放 audio_params；本轮官方完整接口页抓取失败，**精确请求字段需接口版本+真实固定句 probe 定版**。不同时往两层乱填，不在失败后盲试并多次计费。服务未实测只报 adapter fixture 通过。

网关先获得完整、合法、有界音频再 ready。首选验证过的 PCM s16le 24k mono → 一次 WAV 封装；不拼多个 WAV 头，不永远假定 44-byte header。二进制 compatible 验 MIME 与真实容器/尺寸；raw PCM 的采样率没有自描述信息，要靠固定请求合同和真实服务验收，不能声称从 raw bytes 证明采样率。首轮不自动装 ffmpeg；已有压缩格式只在 decoder/时长校验具备后开启。

Kokoro/Speaches/Qwen3-TTS/Xinference 都是用户已有服务的潜在来源，不指定一个必须安装，也不基于报告内 release/供应链说法宣布当前用户环境安全或受感染。具体兼容版本、模型与声线权利到联调包核验；API 包装代码许可不覆盖权重和声音。

## 5. 引用、API 与持久化

不让设备传任意 text/URL/key。网关为已授权结果签发短期 opaque ref，内部保存类型、原对象 identity/revision、设备 binding、授权依赖、投影与 hash、过期；opaque_ref 是定位符，不是独立 bearer 权限。每次创建/取音频/start/续许可均重验当前权限。

```typescript
// 设计合同，尚非已有源码。
type Origin =
 | { kind: 'assistant_reply'; conversation: string; turn: string;
     result_kind: 'reply' | 'action_result'; revision: number; confirmation_id?: string }
 | { kind: 'agent_result'; message_id: string; result_revision: number }
 | { kind: 'attention'; source_identity_key: string; episode_id: string; activity_id?: string };
```

Assistant 采用短期引用注册表，重启后旧 ref 失效，不为了 TTS 建永久聊天库。确认问题可读但 ref 不超过 confirmation 截止时间；action_result 和 reply 分开去重。Agent 结果必须复用 `AgentInput.get(device,id)` 等原对象检查，读 result 而非请求 text；不能只按项目授权跨设备读消息。不播 queued/running/delivery_unknown 为“完成”。现有 source 结果能显示不证明具备自然语言正文；没有安全短文则不合成，不额外调用 LLM 编一段。

兼容旧协议：不向封闭旧握手/回复 schema 无条件加字段。新客户端通过认证的 `/v2/presentation/bootstrap` 协商，再用短期 `references` 查询其当前 turn/已获授权 result 的 opaque refs，或已协商扩展通道获取；所有查询仍重新鉴权。只有合同测试证明旧客户端接受可选字段，才能简化内联传递。错误路由404时禁用新功能，旧任务照常。

| 路由族（定稿选择） | 身份与副作用 |
|---|---|
| `/v2/owner/presentation/...` profiles/endpoints/grants/avatar管理 | 仅已有可信 owner；不进 device relay；保存不联网 |
| `GET /v2/presentation/bootstrap`、`GET/PATCH .../preferences` | 设备安全投影；PATCH仅允许的本机字段+expected_revision，冲突409；弱端无通用写权限 |
| `GET .../references` | 设备当前授权对象的短期引用，带数量/年龄上限；不泄漏他人是否存在 |
| `POST .../previews` | 固定 phrase_id、获准profile、主动意图/预算；不接受任意正文 |
| `POST .../speech-jobs`、`GET .../speech-jobs/:id` | origin_ref、nonce、client_generation；profile从已保存偏好读取；立即202受理，短轮询退避 |
| `GET .../audio/:id`、`GET .../envelopes/:id` | job绑定下载授权、no-store、有效期、有限Range；不要求尚未签发的start许可 |
| `POST .../speech-jobs/:id/start`、`.../renew`、`.../cancel`、`.../playback` | start原子消费启动机会；renew只延续原fence；cancel只停呈现；报告播放不修改业务 |
| `GET .../avatars/:id/manifest`、固定asset路由 | 按绑定、asset grant和选定variant分发；不开放整个目录或任意路径 |

精确注册方法+路径+ID格式，同步本地/TLS/relay鉴权与负向测试，不允许prefix通配。Web鉴权 fetch 后有界 Blob/objectURL，取消/结束释放；SW 明确排除媒体/包，不用 token 查询串或持久公共URL。MCU 后续可对已完成文件顺序读取/有界Range，不将长流塞入现有32KiB WS上限，也不提前加入泛用 WS 媒体通道。

首轮 SQLite 表只存必要 metadata：profiles及revision、profile_use_grants、device prefs、speech_jobs（唯一自动意图key+nonce冲突指纹）、attention episode/cursor、短期asset索引。secret外置；原始正文/音频有有限TTL与清理，不因去重永久存。自动key按安装内 HMAC(origin语义identity、结果类型/周期)，不包含profile变更或重连号；nonce是网络请求幂等，不替代业务去重。同nonce不同body返回409。关闭后不删除去重记录导致补播；保留时间至少覆盖最大ref有效期+重放窗口，过期ref永不复活。

## 6. 可靠性、HITL 周期与取消

服务端合成状态：`queued → submitting → ready / failed / cancelled / expired / upstream_unknown`。播放单独：`not_started → start_committed → playing → done / playback_unknown / cancelled / expired`。提交前持久化预算预留和attempt；未知费用保留调用次数/bytes，金额unknown不写0。进程重启遇submitting不重发；provider接收后断流不自动换云/重试。取消只尽力断网络，不能追回外发文本或保证免账单。

自动意图在**调用提供商之前**原子获胜，一对象/周期只指向原语音端或明确HITL端。start前下载/解码并检查焦点，start事务消费一次机会，回包丢失后不自动再开播；客户端保留已消费start本地去重，页面/进程重启不恢复自动播放。相同start请求只能拿到同一fence状态，不授予第二次启动权。用户明确手动重播建立新意图，可复用权限/投影完全一致的尚有效产物，不默认再次收费。

首轮不跨设备缓存/复用私密音频；即使内容hash一样，绑定、投影、授权代际不同也不共享descriptor。profile rev、prefs rev、content rev、binding/grant generation、客户端play generation分别校验，不能用一个generation代替其他。

合规客户端短期播放许可例如5秒、提前2秒续期（初始可调测试参数，非实测SLO），本地用单调时钟执行相对剩余期限并留网络裕量；本轮 start/renew 增加 `issued_at`，MCU 从请求发出时的单调时钟加 `expires_at-issued_at` 得到期限（有效时长最多 5000ms），扣除完整往返耗时，不用设备与网关的绝对时钟差延长许可；续期只延续同一fence，失败到期停止，不转给别的设备。撤权传播上界取许可期限+容忍+本地停止开销，不是无条件200ms。已下载音频无法从恶意/离线客户端绝对追回；这是合作客户端控制，不是DRM或物理恰好一次保证。

### HITL 只为呈现新增最小周期

复用完整 `source_id/instance_id/host_id/native_id`，不能用裸native_id或变动的observation_id作为episode。上游有可靠question_id时优先其语义；否则只推断观测周期：首次加载旧needs_attention不自动播；已知、健康非attention→健康attention开新周期；连续attention/重复/乱序不新开；unknown/stale中断再恢复同attention不新开。去除/过期后重新加载先基线化，不将旧待办当新审批。承认轮询可能漏掉短周期。

当前 `ingest → bridgeAttention → createAndDeliver` 存在跨步骤崩溃窗口，不能根据成功回调再写speech episode。最小接法：在实际接受当前source观测的同一SQLite事务，写presentation cursor与唯一episode/intent；事务外worker处理。既有Activity桥接仍按原业务行为，speech不再监听Activity列表另起一个独立判断器；有Activity关联可挂入ref，但source权限仍必验。如果总架构的attention outbox已在并行任务完成，直接复用其稳定intent，不重复建设。首轮只补语音所需事务边界，不顺手重构通知全栈。

通知端离线/勿扰/未就绪则抑制当前自动意图并保留视觉状态，不积队列到几小时后。重启只恢复新鲜未提交且仍被允许的工作；旧基线/已提交unknown/已消费start永不补播。

音频优先级：系统通话/用户新录音/用户停止 > TTS > 音乐。统一coordinator记录真实占用原因与用户音乐意图，不假设speech等于recording。GM800去掉全局pkill，只停自有QProcess及自己创建的管道子进程；音乐恢复须仍want_play且无其他抑制。原音量/亮度顶部HUD、键位模式、PTT、取消、屏幕控制层级不变。

## 7. 全端产品矩阵

均为目标，新增全端功能本次未实现。共享contract/fixtures，每族薄播放器与renderer；原生、构建、模拟器、真机、持续使用分别记录。实际维护状态沿用产品清单，不复制第二套长期“已支持”白名单。

| 产品/真实入口 | 音频与形象目标 | 验收/限制 |
|---|---|---|
| Web桌面/移动 `web/` | auth fetch+Blob；轻量sprite；许可后Cubism Web | 三浏览器、移动/桌面分别测手势/后台/释放；PWA不凭manifest即报验收 |
| iPhone / iPad `surfaces/mobile/apple/` | 原生AudioOutput+共享coordinator；原生sprite | iPad分屏/横竖屏另测；来电、耳机、录音/音乐；Cubism Native与受控WKWebView小样再选 |
| Siri / Shortcuts | 系统原有输出，不再云双播 | 无自有角色画布；交接应用内播放须显式 |
| Android手机/平板 companion | 原生focus/player+sprite | 先修300-byte；API35+焦点、无GMS、平板窗口；Cubism Java/Native/WebView候选 |
| BOOX companion | 支持音频的型号手动播；默认静态 | 不把电子墨水等于无声；残影/耗电/厂商后台另测 |
| Android GM800 display | 独立weak安装身份；音频coordinator+sprite | 公共空间泛化提醒；不改双启动/HOME系统配置；Cubism另测 |
| Linux GM800 `surfaces/linux/display/` | Qt/ALSA播放+512或更小sprite | 保留LinuxFB；不因ARM64库存在就启用Cubism；显示栈/GLES小样后另评 |
| Harmony手机/平板 `surfaces/mobile/harmonyos/` | 原生媒体+sprite | AssetStore锁屏与签名、平台中断；Native/OpenGL官方支持声明需精确包/ABI实证，与ArkWeb比较 |
| Apple Watch正式target | 默认静态/触觉，手动声音按硬件验证 | 不是watch-lite；腕降/后台/独立身份，不能借手机通过 |
| Wear OS `.../android/wear/` | 静态/极简，手动音频待型号验证 | 独立token/焦点，不扩read/dismiss/reply |
| GT3 `surfaces/HuaWei_GT3/` | TTS首期unsupported；Lite静态/状态 | 官方SDK/签名未闭合；伴机不等于本机音频通过 |
| Mac通知 `src/adapters/mac-surface.ts` | 保持通知；图形/语音首期Web | 不是完整窗口App，不扩callback secret用途 |
| Windows/macOS/Linux独立桌面 | 本仓未定位完整独立工程；Web可覆盖 | 外仓待登记，不虚构Electron/Tauri工程或否认用户已有软件 |
| Tab5 `firmware/tab5/` | 已完成PCM有界ring+LVGL轻量 | 不全RAM缓冲；PSRAM/DMA/UI/PTT/断流真板测 |
| Passport `firmware/ai-passport/` | 能力协商PCM/低档资源 | 实际可用堆、close/open采样；不足纯状态，不复制Tab5预算 |
| 圆屏外仓 | 当前README称Mac播报；host低档帧候选 | 输出位置显式；保持Claude问题回程、USB/PTT；新配对另包 |
| Aindle/Kindle外仓 | PNG/FBInk静态；音频首期unsupported | 独立投影grant、租约、分页；mock不等于设备实测 |
| Q10外仓 | Term49纯文本；audio/avatar unsupported | 不承诺poster；本专题不扩GUI/音频项目 |
| 旧iPad2/watch-lite实验 | 保持synthetic/experimental | 不接真实token/服务，不加入正式支持数 |
| IM/ntfy | 提醒/跳转已授权端；不上传TTS音频 | 卡片头像不是Live2D；媒体渠道后续单独许可 |
| AppleTV/音箱/其他库存、官网设计图 | 未登记产品/不适用/设计资产 | 不凭设备库存或截图推导运行支持 |

全端意味着每个现有产品都有明确能力/设置路径/降级/证据，不意味着第一轮所有设备都装Cubism。各端新增feature无法运行要显示原因，不出现看似可用的假开关。

## 8. 用户自制形象与资产格式

### A：首期完整轻量制作

自有PNG/WebP → 本地裁切/固定画布锚点/背景 → 静态或轻微呼吸 → 可选闭眼/闭嘴/半开/开嘴图 → 六状态预览/遮挡检查 → 选择设备资源档 → 私有保存 → 逐设备启用 → 导出和重新导入。无变体仍能完成静态作品；没有嘴图不拉伸整张脸冒充口型。预览用自有固定测试音频或本地模拟状态，点“用我的TTS试听”才外发。上传不等于发布/启用。

### B：正式Cubism成品导入

许可门通过后接 `.model3.json/.moc3` 与纹理/motion/expression/physics。PSD、cmo3是制作源，不是可播放模型。校验引用/版本→隔离预览→依据真实参数min/default/max建议眼嘴映射→用户看常态/极值/组合/透明边缘/physics→生成poster→支持设备发布。Native/Web/Java具体版本分别锁定，Standard格式不意味着任意Core都可播放。

### C：可替换的AI辅助工作流

角色设定/reference → 图像工具生成一致立绘/变体 → 拆层与补遮挡 → 人工检查PSD/层坐标 → 选择绑定工具 → 极值/组合姿态修正 → 真实保存/导出 → 新工作区重导入与目标runtime播放。每步checkpoint、上传范围、执行位置、工具版本、费用unknown/估算、取消与人工修正可保留；重试新候选不覆盖人工层。

Astra是可替换的制作助手，图像生成由图像工具承担，不能把文本模型输出当moc3导出。Anyvia首期不内置完整Editor、不自动安装制作工具；用户可手工文件流或连接已有授权本地/云工具。每种输出进入自身runtime，StandRig不是Cubism转换器，视频也不是交互模型。

### 包与隔离

统一 `avatar.json` schema v1，runtime只先开放`sprite-v1`，含id/version、poster/entry、canvas、assets(path/hash/尺寸)、variant、有限状态/帧时长/坐标、最低runtime、作者/来源/权利声明。后续cubism保留原标准内层；standrig-experimental不进入正式默认白名单。hash不证明作者可信，用户填license不自动授予权利。

staging→有限解包→无秘密/无网络/可终止进程解码与生成低档→隔离预览→用户选设备→原子发布，失败保留旧版。拒绝路径穿越、链接、归一化重名、嵌套包、外链、JS/HTML/SVG、未知格式/无限帧；检查真实尺寸/总像素/并发解码/时间/磁盘。子进程本身不是沙箱，需真实去环境秘密、最小文件访问和平台资源限制；若不能达到所需隔离，暂停该解析格式，不假称try/catch安全。

初始限额（待实测调参）：sprite32文件、16MiB压缩、64MiB展开；富端纹理边长2048、手机1024、LinuxFB512、MCU128/256或静态。还必须每档规定同时驻留总解码像素/内存；2048²RGBA一张16MiB、256²RGB565一帧128KiB，文件压缩大小不能替代RAM预算。Cubism100MB/250MB仅导入实验上限，不给弱端下载整包。

预览不与owner凭据共权限，固定runtime/严格CSP/受限消息接口；不能给iframe通用管理postMessage桥。静态设备只拿自己的variant，不拿源PSD/完整moc3。更新验证后切换，保留上一可用版；撤权禁止新获取并使合作客户端缓存许可到期停用，不承诺离线副本绝对擦除。

嘴型使用实际PCM能量平滑/迟滞，不声称音素精准；网关envelope绑定资源hash/采样率/起点/hop与duration，播放器时钟驱动。缓冲/暂停/取消立即闭嘴，不能用网络到达时间。reduced motion/后台/息屏停tick，形象不遮HITL/PTT/停止/顶部HUD，关键状态保留读屏文字。资产失败独立回poster，不能阻塞任务或TTS。

## 9. 外部研究裁决与许可边界

下列关键承重项本轮复核；未重现任何第三方制作链。次要工具/版本声明保持来源报告性质，不将引用数量转为验证数量。

| 路线/争议 | 终审与来源 |
|---|---|
| StandRig兼容 | [官方作者文档](https://github.com/sayaka-aiart/StandRig/blob/main/docs/RUNTIME_COMPATIBILITY.md)明确下一0.3.0政策尚未实施；0.2实验固定evaluator/hash，不补字段冒充兼容 |
| Bridge保存导出 | [作者README](https://github.com/sayaka-aiart/cubism-api-bridge/blob/main/README.en.md)为5.4alpha2/API1.1.0实验；编辑commit不是保存，无完整文件导出能力，人工步骤保留 |
| Harmony Native | [官方平台表](https://docs.live2d.com/en/cubism-sdk-manual/platform/)列Native/OpenGL；纠正只考虑ArkWeb，不推导已拿到可用包 |
| 豆包SSE | [首方样例](https://github.com/bytedance/agentkit-samples/blob/main/skills/byted-text-to-speech/scripts/text_to_speech.py)能核endpoint/voice/auth/字段；完整动态接口文档本轮抓取失败，账号probe未做 |
| ChatGPT Pro可否代操作Editor | [当前官方说明](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt-beta)区分Pro read/fetch与其他产品完整MCP、Deep research只读；不把模型能力当当前宿主可写本地权限。实施时重新检测实际工具，套餐名不硬编码产品逻辑 |
| SDK发行 | [Expandable](https://www.live2d.com/en/sdk/license/expandable/)对这类应用有特别审查/协议；用户可导入模型与其分类相关，正式发布前需权利方确认具体适用，不自行下法律定论 |
| 云端Editor | [Editor EULA](https://www.live2d.com/eula/live2D-editor-software-license-agreement_en.html)§5.1.7限制Service Bureau并区分受托创作；平台共享Editor席位自动导出不能默认为获准。与SDK发行是两道不同门 |

作者工具候选：See-through/Qwen-Image-Layered用于拆层，官方Photoshop Material Separation用于有现成工具的人工流程；都不等于完成绑定。PNGAL/Anime2.5DRig可研究离线状态帧，StretchyStudio/Inochi2D只作后续替代评估，不增首期正式runtime。A读到Inochi2D而B读取失败不构成“项目不存在”或成熟度反证；这些非选中路线本轮未逐仓跑代码/锁release，不决定当前实施依赖。两报告的Kokoro版本/速度、Xinference历史投毒范围、Qwen硬件指标也不作为本次选型已验证事实；接用户实际服务时再查原始版本/许可/安全公告，不强制Kokoro。

Core、Framework、Editor席位/服务化、SDK应用发行、第三方模型、默认素材/字体、AI权重/输入输出各自核权利。Editor导出资产用于其他竞争runtime的条款也应核适用，不默认“烘成sprite就绕过全部许可”。自主图片sprite不用Cubism代码/素材时可独立推进；不为此等待SDK发行答复。产品若公开分发，保留准确SDK/Core版本、NOTICE、模型权利与官方回复记录；用户自用试验仍遵守相应开发条款。

高级工具比较放后续：同一组授权素材覆盖简单正面/遮眼/饰品/手遮脸/复杂衣服/半透明/非典型，固定画布与目标档，记录每阶段产物hash、人工修改时间、成本、峰值资源、失败和导出重导入。B建议12图与5–8位非技术用户是可用研究设计，不是先写TTS必须完成的门；至少一名真实用户完整轻量制作是首轮使用验收，不冒充总体成功率统计。

## 10. 实施分期与可执行边界

不照抄两份报告不同W编号或机械相加人日；统一以下工作包。每包按实际diff收口，不启动额外角色；需要独立验收时依现行项目门，不把本会话自检称独立GREEN。

| 包 | 文件与交付 | 依赖与完成门 |
|---|---|---|
| I0 基线 | Git/dirty对账、已有TTS/架构/IM改动、产品登记；必要时隔离候选 | 不覆盖并行修改；候选说明包含相关未提交文件；干净HEAD工作树不会自动带入SpeechOutput |
| I1 合同/授权 | `docs/contracts` fixtures；`src/speech` origin/policy；复用assistant/AgentInput/authorization/presentation | 300-byte含显式speech；typed ref、off/preview、profile-use/egress，跨device/代际拒绝；旧握手不改 |
| I2 配置/adapter | owner管理UI、private secret store、endpoint policy、两种provider解析 | 保存零网络；坏流/截断/预算/SSRF反例；sample_rate歧义以固定句probe关闭后才真服务ready |
| I3 Job/transport | SQLite intent/job、attention事务入口、资源/start/renew、device-ingress/relay | async202、自动key与nonce分离、unknown不重发、下载/start无循环、撤权/重启/ACK丢失 |
| I4 Web纵切 | 设置、短回复/手动/泛化HITL、Blob播放器、四组合 | 三引擎+实际操作；autoplay阻止时有手动入口，off零后台调用，不泄漏key |
| I5 GM800候选 | MusicPlayer/SpeechOutput/GatewaySession/Qt工程；owned进程与coordinator、新网关播放 | 保留原按键/顶部HUD/录音/音乐意图；旧新管线互斥；源码构建与真机部署验收分开 |
| I6 轻量制作 | `src/avatars`、受限解码、Web制作与导入/导出、variant分发；Web/Qt renderer | 一张图不写代码完成A；安全/遮挡/关闭停tick/重导入；无需云图像或Cubism |
| I7 Apple/Android/Harmony | 各现有family核心、小播放器/协调器/sprite；设置共享语义 | I1–I6接口稳定后逐族；phone/pad/display分别证据，Siri不双播；签名/真机缺失单列 |
| I8 固件/表/外仓 | Tab5/Passport有界流；Watch/Wear静态/手动；GT3/Q10等明确降级 | 独立维护者/工具链/设备边界；不为统一改外仓权限或刷写所有板 |
| I9 Cubism | 许可适用、SDK/ABI、隔离预览、标准包导入与各端小样 | 许可与性能/隔离门通过才发布；不因LinuxARM64实验库换GM显示栈 |
| I10 AI制作 | 人工文件流程→已有外部服务接线→checkpoint/恢复 | A稳定后；真实导出/重导入；云Editor单独许可，不自动安装模型 |

**2026-09-23 用户修订：一次性完成 I0–I8 中可靠范围，再统一 review。** 工作包作为内部依赖顺序，不作为要求用户逐轮继续的停止点；不能只交Web/GM800而把可实现的原生端留到后续。完成共享TTS、用户轻量制作、各现有前端适配/真实降级与可获得的验证。I9正式Cubism、I10实验AI制作不进入本次运行依赖。

完整执行边界以 [更新的实施 Prompt](2026-09-23-tts-avatar-IMPL-PROMPT.md) 为准：保留未提交候选供用户回来review，允许现有授权内有限真实TTS联调和GM800可逆迁移；不自动公开发行、commit/push、刷其他设备或捎带发布其他任务未验改动。缺外部环境只阻塞对应验证/动作，继续完成独立工作；不能用“缺真机”代替所有可安全实现的原生源码适配。全端清单每项必须登记实现与验证状态，不以mock冒充实播，不以“可靠”为由随意缩小范围。

最终统一提供实施结果与review入口，含实际候选目录/源码标识、相关diff和新增文件、测试/设备/部署证据、明确未完成及回滚。用户回来评审前仍需完成本阶段required gates及必要自检，不自动引入额外角色。使用已有服务，不临时安装模型充数。

### GM800迁移专门规则

本机已能读取旧候选，实施者自己核对，不要求用户再提供已经可读取的diff。执行已授权设备迁移前核实际SSH/设备身份/运行binaryhash/服务配置与已授权同意。准备新网关profile与隔离固定句，确认音量/停止/PTT/息屏/音乐恢复，然后原子选择唯一来源；新故障不静默回旧云。既有设备同意保留，其他关。保留可恢复制品，秘密不进普通artifact；旧key移除与回滚独立决定，已撤销key绝不复活。只回滚本次变更，不改网络/双启动/其他线程业务。

## 11. 测试、性能与停止条件

所有以下为待跑门，没有本轮测试通过数字。根现行gate仍是lint→typecheck→test→test:browser→e2e→build；合并/发布保留required checks，各平台按现有verify脚本，不能用Node测试替代native。开发先做高价值小测试，再在固定候选运行该阶段所需完整gate；无新改动/失败不重复无意义全跑。文档本轮只查路径/覆盖/校验，不跑产品gate。

| 验收组 | 精确必验 |
|---|---|
| 配置/四组合 | 新绑定默认关；保存零网络；off主动preview一次不改自动开关；reason可信；avatar故障不阻断text/audio |
| 授权/外发 | summary不能拿full音频；source/owner token不得冒设备；quota-only无需activity写权；Agent结果仍按原device/project identity；profileuse独立 |
| UTF-8 | 中文/emoji/组合字符300边界，显式speech与fallback均有界；不切码点，不称已朗读全文 |
| HTTP/relay | 创建202与轮询短请求；固定路由；下载在start前可完成；认证Range过期拒绝；音频/envelope no-store无URLsecret |
| 幂等/崩溃 | nonce重复/冲突、两个设备、profile变更、提交前/后重启、start回包丢失；unknown不再收费/补播 |
| attention | cold needs_attention、healthy进入、连续/重复/乱序、unknown→恢复、离开再进入、入库后崩溃；只一个语音意图，不另造Activity |
| provider/预算 | SSE跨块/CRLF/multidata/坏JSON/base64/EOF/终态；binary容器与上限；429/发送后超时不盲重试；预算先预留 |
| egress/secret | 准确LAN允许、metadata/DNS重绑/IPv6/redirect拒绝、环境proxy不可绕过；日志/导出/worker无key |
| 播放/生命周期 | 各阶段取消/新录音、旧generation、锁屏/后台/来电/耳机/BT；不擅自外放/恢复音乐，Siri不双播 |
| 资源/安全 | ZIP穿越/链接/重名/炸弹/巨图/主动内容拒绝；总解码而非仅文件预算；坏包不伤owner/主服务 |
| 角色体验 | 六态真实、嘴型按音频时钟、暂停闭嘴、背景停tick、读屏/reduced motion/控制区可达、导出重导入 |
| GM/弱端 | no global pkill；PTT/顶部HUD/音量不回归；驱动变采样close/open；ring/DMA/可用堆峰值、断流停止 |
| 迁移/回滚 | 单设备同意、旧新互斥、旧版不复活撤权key、avatar/应用版本独立回滚、源文件不误删 |
| 使用/全端 | 用户独立完成A；每正式产品真实输出位置/硬件/制品与证据；mock/build/simulator/device/soak分开 |

性能目标不是已有成绩：普通端本地stop p95≤200ms作为候选；远端撤权另按播放许可计。完整缓冲测“可播时间”，拆queue/provider/download/decode，不能拿provider首包时间宣传。30fps富端目标、弱端优先静态；GM800至少30分钟播放/录音交错初筛后再长稳，不能等同7天。资源采用实际峰值和有界上限，缺设备时不填0或PASS。

停止对应包的情形：需要扩大审批权、允许设备任意代理、绕过必需门禁、下载部署模型、替换显示系统、使用未经许可Cubism分发/云Editor、覆盖无法归属的dirty修改。只停止依赖该条件的工作，继续其他已授权项。未有问题不人为增加固定轮数/审核角色/流程文件。

## 12. 未验证事项与阻塞范围

- 豆包完整文档/样例字段差异和当前key资源、compatible真实实例：阻塞对应real-provider声明，不挡解析/授权/图片制作。
- 设备当前制品、音频焦点/路由/嘴型自然度/性能：阻塞对应设备实播/日用声明，不挡源码候选。
- Cubism分类、各平台包与Editor Service Bureau：分别阻塞正式发行、平台集成或云制作；不挡sprite/TTS。
- 外仓dirty/部署/维护授权：只读定位已完成，不等于授权替它们施工；I8再核定具体范围。
- 独立桌面App源码未定位、GT3工具链/设备、Harmony/Apple签名：相应产品保持pending；Web不是原生替代验收。
- AI工具质量/费用/产物互通与用户成功率：未复现，不给“最先进已验证”排名，不作为首轮前置。

## 13. 38项编号发现逐项裁决

“确认”含经源码确认的问题和可成立的设计风险，不表示生产漏洞已发生；“部分成立”需按本终稿收紧；“未验证”不作施工事实。每个编号只登记一次。

| 来源编号 | 裁决 | 采纳/更正及落点 |
|---|---|---|
| A-F01 | 确认 | 内容读取与外发授权分离，§3/5 |
| A-F02 | 确认 | 精确endpoint/profile/入口，§4/5 |
| A-F03 | 部分成立 | 至多一次自动意图+start；ACK丢失不复播，合作客户端非DRM，§6 |
| A-F04 | 确认 | Cubism独立发行门，§9 |
| A-F05 | 确认 | Android全文fallback；补显式speech防御，§2/11 |
| A-F06 | 确认 | typed origin而非万能message_id；Agent同设备限制，§5 |
| A-F07 | 部分成立 | 10秒是socket空闲超时；采用202不提高全局阈值，§2/5 |
| A-F08 | 确认 | 原音频意图保留；本会话已能读dirty候选，§2/10 |
| A-F09 | 确认 | 服务端完整不等于MCU全RAM，§4/7 |
| A-F10 | 部分成立 | 固定SSE；首轮只新key，采样字段仍需probe，§4 |
| A-F11 | 确认 | auth fetch/no-store/释放Blob，§5 |
| A-F12 | 确认 | 解码预算与预览隔离，§8 |
| A-F13 | 确认 | StandRig兼容未实施，不提前接正式，§9 |
| A-F14 | 确认 | commit/export通知不等于保存导出，§8/9 |
| A-F15 | 确认 | off零后台调用与主动preview分开，§3 |
| A-F16 | 确认 | ready与配置分离，平台约束优先，§3/7 |
| A-F17 | 确认 | 管理面祖先已包含，复用，§2/4 |
| A-F18 | 确认 | AssetStoreKit而非旧HUKS措辞，§2 |
| A-F19 | 确认 | 实验/产品/图稿证据分开，§7 |
| A-F20 | 确认 | 性能初始目标非成绩，§11 |
| B-F01 | 确认 | profile-use绑定代际/触发/预算，§3/5 |
| B-F02 | 确认 | 先投影再合成，首期不跨设备共享缓存，§5/6 |
| B-F03 | 部分成立 | 准确egress，显式受信代理例外需同等校验，§4 |
| B-F04 | 确认 | 同A-F04，§9 |
| B-F05 | 确认 | 同A-F05并扩显式speech边界，§2/11 |
| B-F06 | 确认 | source identity+新增episode，不拿observation_id当周期，§5/6 |
| B-F07 | 确认 | 本地MusicPlayer:304仍pkill，I5必须修 |
| B-F08 | 部分成立 | async202正确，10秒含义与A-F07同修正；下载/start分开 |
| B-F09 | 部分成立 | 不精确一次；播放许可要续期/本地去重，不能靠fence撤回字节，§6 |
| B-F10 | 确认 | 远端新增与旧设备迁移分开；本地候选可核，§10 |
| B-F11 | 确认 | ring/格式切换实证约束，§2/7/11 |
| B-F12 | 确认 | active content与owner隔离，§8 |
| B-F13 | 确认 | 真实产物/重导入才完成，§8/9 |
| B-F14 | 确认 | Apple现有两audio session，统一协调，§2/7 |
| B-F15 | 部分成立 | vault/圆屏/Q10读源码文档确认；不把历史README升真机现态，§2/7 |
| B-F16 | 确认 | off与preview分离，不关旧STT，§3 |
| B-F17 | 确认 | Pro权限/模型工具不同层，不能靠评审连接器实施，§9 |
| B-F18 | 确认 | 云Editor Service Bureau独立门，§9 |

## 14. 其他章节覆盖、证伪与后续入口

| 材料范围 | 终稿处理 |
|---|---|
| A-A、B-1/2 基线/证据 | §2实时Git/本地候选/外仓对账；远端看不到不等于本机不存在 |
| A-B3、B-18 原稿十二节逐条 | §1–12完整替代；原稿保留历史跳转，不叠补丁维持冲突规格 |
| A-C、B-4 平台矩阵 | §7覆盖正式/实验/外仓/计划；Q10纯文本、HarmonyNative候选、Siri另列 |
| A-D、B-5/6 工具/提供商研究 | §4/8/9主线采纳；额外工具/版本/速度未验证，不首发依赖 |
| A-D7、B-7 许可 | §9分SDK发行与Editor服务化，保留资产/权重/平台独立账 |
| A-E1–E6、B-8 架构/流程/凭据 | §1/3/4；profile-use与外发分开，owner不下发，秘密无加密夸大 |
| A-E7–E10、B-9/10 引用/API/状态 | §5/6定一个route族、两阶段许可、事务episode；拒绝几套互相矛盾示例同时实施 |
| A-E11–E13、B-11/12 播放/包/嘴型 | §7/8/11；首轮有限sprite完整用户流、解码预算、时钟口型 |
| A-E14、B-13 迁移 | §10部署轮单列，本地候选不用再向用户索取 |
| A-F1/F2、B-14 工作包/人日 | §10统一I0–I10，不机械加总不同假设的人日、不自动多agent |
| A-F3–F6、B-15/16 测试/研究样本 | §11映射全组；共享fixture去重，使用试验与大样本研究区分 |
| A-G1/G2/G6、B-17 待确认 | §12按阻塞范围分离，不冻结无关实现 |
| A-G3–G5、B-19 总裁决/引用 | §2/9复核承重来源；其余链接作为原报告索引，不冒称本轮全部网页实测 |

**证伪/不采纳的推论**：当前本机不存在SpeechOutput；Harmony只能ArkWeb；observation_id天然等于提醒周期；所有Agent同项目结果可向所有设备读；relay是整请求绝对10秒；下载和start共享一个互相等待的许可；lease/fence可保证物理恰好一次或追回离线文件；PSD/StandRig JSON可直接当moc3；只要个人免费就可分发无限导入Live2D；关闭功能必须禁止主动试听；首轮必须装Kokoro或让ChatGPT Pro直接操作本地Editor。这些并非两报告都明说，包含需要阻断的实现误读。

未验证不等于证伪：精确provider字段、第三方新版本/指标、具体SDK包/ABI、未来工具策略和真实设备效果保持§12状态。

实施入口：[一次性实施 Prompt](2026-09-23-tts-avatar-IMPL-PROMPT.md)。用户在本地Codex/Cursor工作区使用；若交云端，需要提供本文和相关未提交候选，单靠GitHub当前main无法看到它们。
