# Anyvia 实时语音：接入裁决、完整方案与首阶段推进

日期：2026-09-23。性质：源码核验后的实施方案及本地候选记录。本文是本主题现行入口。

**结论：值得建设连续交流、非阻塞办事和择时回流；主线采用 Anyvia 自有薄会话边界与可替换语音 Provider，复用 AgentInput 和 PresentationService。Qwen-Audio-Agent 用作设计参照与可选隔离对照，不作为第二个业务 Gateway。**

本轮已实现内部 BoundVoiceSession 和真实 AgentInput/SQLite 集成测试，尚未接入 Gateway、Web UI 或真实语音 Provider。不能据此宣称连续语音、自然打断或全端接入完成。没有新增生产配置、云 API 调用、常驻进程、部署、commit 或 push。

## 1. 目标、范围和判断标准

要改善的实际场景：用户在明确绑定的项目会话发起只读分析，后台继续运行；用户能查询真实状态、准备下一条输入；完成结果在发起设备的安全窗口呈现。语音断连与打断不会重跑任务。

收益主要在桌面、手机前台、常供电智慧屏。手表与 MCU 保持按键说话和短播报也有价值，不以全双工作为统一升级目标。Anyvia 的优势是多设备和多 Agent 的可信连接，不能因加入一个语音产品而让权限与任务状态有两个权威。

本次完整阅读用户粘贴文章及两份 Downloads 参考文件。先检查本地关键执行链，再吸收参考。附件里的“给编码 Agent 的任务卡”和命令均视为研究材料，不自动激活委派、部署或扩大权限；实施依据是本次用户要求“合适的话生成完整方案并开始推进”。

本地基线 HEAD：`251f7134dd29623b29090979e996958b108d069f`，实际工作对象包含已有大量 dirty/untracked 候选。两份 Pro 报告虽基于相同 HEAD，却没有包含当前工作区的新 TTS/IM 实现。本文不是全仓逐文件审计，也没有跑上游全部测试；比较以关键源码、官方文档及 LICENSE 原文为依据。

成功标准分两层：本轮内部边界必须通过真实 SQLite 的确定性反例测试与仓库门禁；可用语音产品另需真实 Provider、播放器、麦克风及设备验证，不能用前者代替后者。

## 2. 当前承重现状：哪些已经有，哪些缺口真实存在

| 能力 | 本轮源码坐标 | 判断与后续处理 |
|---|---|---|
| PCM 分块输入 | `src/gateway.ts:2961` handleAudioEnd，`:2991` finishAudio | `audio.end` 后拼 PCM 再 STT；分块传输不是流式识别 |
| 全局事项/用量助手 | `src/assistant.ts:31` AssistantDeps | 有限查询与事项确认，不能替代项目 Agent |
| 项目与会话、授权、幂等受理 | `src/agent-input.ts:128` register，`:147` grant，`:206` submit | 已有；原样调用，不另建任务表 |
| 会话队列与出队复核 | `src/agent-input.ts:395` tick，`:405` dispatch | 按 session 调度；不同项目不能新增 owner 总锁 |
| 未知派发与对账 | `src/agent-input.ts:285` reconcile，`:407` 冻结 | 已有；媒体恢复不重放业务 |
| 原生能力 | `src/agent-control/contract.ts:13` AgentControl | create/inspect/resume/append/steer；没有运行取消接口 |
| 新播报服务装配 | `src/gateway.ts:608`、`:613`、`:620`、`:657` | AgentInput 与 PresentationService 已装配；getAgent/listAgent 已关联 |
| 持久播报、一次性 start 与 fence | `src/speech/service.ts:258`、`:688`、`:707` | 已有，不能照旧报告新建完整 outbox |
| 播放状态 | `src/speech/service.ts:728` reportPlayback | playing/done/unknown 与业务完成分离；不是用户已读或批准 |
| Agent 结果引用 | `src/speech/service.ts:1168` references，`:1299` checkOrigin | 已有 completed/revision 校验，当前 agent result 是手动引用，`autoEligible:false` |
| Web 播放生命周期 | `web/presentation.js:223` releaseAudio，`:481` pollJob | 已有代际、身份、前后台与播放许可检查；不等于对话轮次安全窗口 |
| 持续语音与声音打断 | 现有 input/output 是分离协议 | 未发现已装配的持续 Realtime 会话；本轮也不声称补齐 |

新的实质缺口是：输入轮次与可信目标的连接、真实流式 Provider、播放中用户插话、任务结果自动回流的受控策略与持久关联。**现有 start fence 是单播报作业许可，不能推导为同一业务结果跨设备全局独占。** 后者需独立 resultKey/lease epoch 约束。

## 3. 文章和上游实物的差异

Qwen 本轮实际获取 SHA：`f27aca5130d1985d6f28e3c4c5e8c2c9928a97fd`，已经不同于两份报告的 `2231a37...`。阅读了当前 deep-dive、Backend SDK、TaskOperations、TaskNotificationQueue、AgentDelivery 及包清单。固定来源见 §12。

| 文章说法 | 当前源码/官方合同 | Anyvia 裁决 |
|---|---|---|
| 固定八工具 | 六项核心契约与可选功能；未配置不暴露 | 按实际能力与授权裁剪，不以工具数量为目标 |
| `final_asr + objective` 交接 | BackendPort 模型可见输入为 `instruction` | 保留确认正文；ASR 和模型重写均不能自行成为授权 |
| `speech + inline` | 最终 `content + artifacts` | 业务事实、UI、口播投影分开 |
| 播完才算交付 | `playback.started` 表示开始交付，已开始后避免反复重播 | 保存 started/completed/unknown，均不等于 read/approve |
| 高优先隐藏查询任务 | TaskOperations.status 直接读 Task 快照 | 直接查已有状态，避免再调协调模型 |
| 重启全部失败 | 部分委派可凭原生持久会话重挂 | Anyvia unknown/对账优先，不能简单改 failed |
| 两层/第三层 | 当前区分前台 Agent、代码编排、后台 Agent；Gateway 是宿主 | 不增加一个推理协调层；第三层委派不自动进入本项目 |

“没有 await”不是验收标准。Anyvia submit 在持久化后启动 tick；持久化、工作区和授权检查仍有成本。验收应测受理延迟并确认不等待业务完成。同步 fs/git 检查也可能拖慢事件循环，需要基线后优化，不能为了速度删掉校验。

“用户插话”不等于后台取消；“ASR final”不等于无误原话；“听到开头”不等于理解或同意。这三条是跨项目比较后的核心约束。

## 4. 类似项目的分层研究与取舍

### 4.1 六个项目

| 项目 | 本次实际核验 | 对 Anyvia 的取舍 |
|---|---|---|
| Qwen-Audio-Agent | TaskOperations 显式 `backend:${ownerId}` / laneLimit=1；通知 claim/renew/release、先 checkpoint 后通知；BackendPort 完整方法面 | 最贴近产品体验，借边界与投递机制；不接总队列、全量 UI/Memory/后端安装系统 |
| LiveKit Agents | 官方 async tools；speech_handle.py 分离 interrupt/done/playout，并防工具等待所属 speech 的循环等待 | RTC 与弱网治理确有需要时优先试其 Node 路径；进度工具可非阻塞，不代表原生业务可取消 |
| Pipecat | frame processor 与 llm_service.py；`cancel_on_interruption=False` 为异步工具，独立 `cancellable_by_llm` 和超时 | 需要多家流式 STT/TTS 组合时作 Python 媒体 sidecar；不要用协程取消改写 AgentInput |
| TEN Framework | 官方仓库与完整根 LICENSE；许可证附带终端部署及竞争相关限制 | 当前不作为 Anyvia 发行依赖；组件单独核验，不能把根仓当普通 Apache |
| xiaozhi-esp32 | README、application.cc；AEC 模式决定 auto-stop/realtime；AbortSpeaking 是音频协议动作 | 借板级音频/背压与模式协商；不替换设备身份及后台业务协议 |
| Gander | README 的 trusted-turn、main/fork、分离 Thinker/Talker；官方发布配置为三物理 GPU | 研究迟到事件、可信正文与旁问语义；当前不承担桌面网关默认部署成本。此项目只做文档级核验 |

本表是针对 Anyvia 的成本收益判断，没有实测性能排名、识别准确率或节省百分比。

### 4.2 许可证

本次读取 LICENSE 原文：Qwen、LiveKit Agents、Gander 为 Apache-2.0（后二者与 Qwen 文本仅版权模板差异）；Pipecat BSD-2-Clause；xiaozhi MIT；TEN 含额外限制。这里只记录选型事实，未复制上游代码、未新增运行依赖。真正引入包时仍需核验所选制品、NOTICE、子依赖、模型/音色条款，根 LICENSE 不替代依赖审查。

### 4.3 模型与框架分开选

中文首个实验优先考察 Qwen 实时 API，但先核账号、地区、模型、传输和工具能力；没有条件时继续现有 STT/TTS，不静默改云端或扩大出站授权。Alibaba 当前 WebRTC 文档明确只支持 server/semantic VAD，不支持 manual 模式，所以不能把它套成旧 PTT 的直接替身。

Gemini Live 官方文档支持非阻塞函数及 WHEN_IDLE/SILENT 等调度，但明确 Gemini 3.1 Flash Live 不支持相同异步行为。模型名/传输能力必须实际登记。OpenAI 路径保留为后续独立候选，本轮没有核验其 SDK 制品，不据两份旧报告直接选定版本。

已有豆包 TTS 是播报能力，不等于已获得 Realtime S2S 凭据。固定模型 API 与现有 Agent 订阅的成本分账，未知用量保持 unknown。

## 5. 有界借鉴清单

A=直接采用设计原则，B=按本项目合同改造，C=本阶段不借；A 不表示已复制代码。共 **A 2 / B 10 / C 7**。

| ID | 裁决 | 条目 | 实施归属或不借理由 |
|---|---|---|---|
| 01 | A | 单向依赖 | voice 依赖控制 port，不导入原生后台实现 |
| 02 | A | 最终事实驱动完成 | 保留 AgentInput 的原生 turn 终态 |
| 03 | B | 非阻塞受理 | 复用 SQLite submit，实际测量短路径 |
| 04 | B | 最小前台工具 | 首版状态查询、准备正文、提交已确认正文 |
| 05 | B | claim/ACK | 扩现有 presentation，不再建第二个 outbox |
| 06 | B | 安全插入窗口 | 会话忙闲 + 现有播放授权；审批时退让 |
| 07 | B | 稳定后台身份 | 已选项目/session，不能 owner 全局共享 |
| 08 | B | 重连与恢复 | 查询已存在请求；保留 unknown，不重新发送 |
| 09 | B | 确认式取消 | 仅已有 queued cancel；运行取消不暴露 |
| 10 | B | Provider-neutral 媒体 | 第一个 provider 实测后再稳定抽象 |
| 11 | B | 播报打断 | 停本地播放/截断上下文，不停 Agent |
| 12 | C | owner 全局 FIFO | 阻塞多项目，不能伪造 owner 绕开 |
| 13 | C | instruction 唯一意图证据 | 保留可信确认正文与目标 |
| 14 | C | 自动 USER/MEMORY 写入 | 与已有后端记忆权威重复，非本次目标 |
| 15 | C | 自动第三层任务委派 | Anyvia 不取得后台内部调度所有权 |
| 16 | C | 全量 Gateway/UI 接入 | 增加第二个权限与状态系统 |
| 17 | C | 中文短句正则执行守卫 | 误判成本高；以真实受理回执展示状态 |
| 18 | B | 能力协商 | input/output/duplex/AEC/playback 与控制能力分开 |
| 19 | C | 每条进度调模型并播报 | 不必要的成本和抢话，默认静默投影 |

## 6. 目标架构与状态权威

```mermaid
flowchart TD
  D[设备：麦克风、播放器、可信目标选择] --> V[Voice 会话边界：连接代际、已确认正文]
  P[可替换 Realtime Provider] <--> V
  V --> Q[Assistant：全局授权查询]
  V --> A[AgentInput：持久受理、会话队列、unknown 对账]
  A --> N[独立 AgentControl：原生 thread / turn]
  N --> A
  A --> R[结果引用与修订号]
  R --> S[安全窗口判定]
  S --> T[既有 PresentationService：出站授权、预算、fence]
  T --> D
```

业务状态由 AgentInput/原生执行器负责；媒体状态由设备播放器负责；权限由网关负责。任何模型输出和播放回执均不能替另一条状态线下结论。

- 业务：queued → dispatching → delivered → completed/failed，无法证明时 delivery_unknown。
- 媒体：准备 → start_committed → playing → done/cancelled/playback_unknown；这些是既有 presentation 状态，不改业务表。
- 决策：待确认 → 明确用户操作/拒绝/过期；不由声音 ACK 自动推进。

一个设备会话只绑定一个已选受管 session；变更目标关闭旧 BoundVoiceSession，新建 epoch。新建项目会话仍经既有 UI 和 AgentInput 入口完成，Realtime 模型不传 cwd、endpoint、deviceId 或权限。

## 7. 接入合同与失败语义

### 7.1 本轮内部模块（已实施）

`src/voice-runtime/session.ts` 的 BoundVoiceSession 复用 `Pick<AgentInput, submit|get>`，不拥有第二个数据库或调度器。

1. 可信宿主注入不可变 device/session/connectionEpoch/authorizationRevision；isCurrent 必须检查活连接、设备身份、当前选择与授权修订。
2. `confirmInput` 只供经过认证的明确正文确认事件使用；**不得作为模型工具或直接 JSON 路由**。按 turnId 冻结正文，生成稳定 requestId。
3. `submitConfirmed` 不接受正文/目标覆盖，直接调用 AgentInput；同轮重复工具调用复用请求 ID；正文改变须新话轮。
4. `status` 使用 AgentInput.get 再校验绑定 session，不泄露另一个可见会话的数据；隐藏 identity/hash 等内部字段。
5. `resultForSpeech` 只返回 completed 的精确 revision 引用；用户说话、待回答、待确认、后台页面均退让。**它不返回播放许可，也不执行 TTS**。
6. `close` 仅销毁媒体边界的内存输入，不调用 AgentInput.stop/cancel。每次连接最多 32 份输入证据，不通过驱逐幂等键放宽上限。

局限：确认缓存是内存态；Gateway 重启后只回读已有 request，不重新生成并派发旧话轮。后续 UI 接线必须在送出前保存 requestId/回执关联，明确“确认但尚未持久受理”的状态。当前模块没有公网反序列化、媒体、Provider、声学打断和自动投递，不能直接暴露上线。

### 7.2 下一阶段可信装配

Gateway 新增默认关闭的入口开关；只对已认证且具备该能力的设备装配。isCurrent 从服务端注册表取得 epoch、绑定 fingerprint、AgentInput.grantFingerprint、目标版本；不接受客户端自报授权版本作为事实。每个 await 后重新检查。限额应包括设备会话数、帧大小、音频秒数、有界发送队列、provider 建连/控制超时与空闲释放。

Provider port 最小行为：connect/close、发送音频、明确结束输入、停止输出、上下文注入；事件包含 final transcript、输出 segment、speech-start/end、usage/error。仅实现当前 provider 真实支持的能力；未支持截断或关联 ID 的 provider 只能只读交流，不获得项目自动提交权限。

实时模型工具只拿不透明 turn/request 引用。已确认输入不允许再被模型摘要替换。单纯状态查询不启动后台推理，提交受理成功才能显示“已排队”。长任务结果不得在 tool ack 时显示完成。

### 7.3 结果回流

先做发起设备回流。复用 `agent_result(message_id,result_revision)` 引用与现有出站预算；新增 originDevice/conversation/epoch 的持久关联，策略显式开启后才允许自动播放。不要直接翻转全部 agent_result 的 autoEligible。

现有 Web 播放在接到新作业时可能释放旧音频，这不是对话仲裁。下一阶段让普通结果等待可用窗口；用户主动打断立即停音并丢弃旧 epoch 输出，保持业务运行。对话上下文记录真实播过的片段或“已中断”，避免模型误以为用户听完。

跨设备升级才增加 `(messageId,resultRevision,deliveryPolicyRevision)` 全局唯一领取记录、租约 epoch 与 CAS。失租立即停播；旧 ACK 不更新新租约。没有可靠完成 ACK 时只标 unknown，不自动从头反复念；用户可手动重播。原始业务结果保留既有存储，不能承诺声音 exactly-once。

### 7.4 Qwen 可选样机

单独 loopback 进程、独立数据目录/测试项目与凭据，不共用 Anyvia DB 或 Codex 控制实例。固定本轮 SHA 后构建制品，先检查 export，再实现完整 BackendPort：describe/start/health/submit/status/cancel/respondAuthorization/respondInput/subscribe/close。

submit 最终 resolve 必须对应实际结果，不能用 queued 回执冒充结束。cancel 只能撤回 queued，运行中明确不支持；两项 respond 首版拒绝。关闭桥不取消业务任务。运行官方 conformance 并核验“不支持取消”能否保持真实状态；无法兼容就终止此路线，不靠 fake success 过测试。

只对比同一个目标会话；owner FIFO 无法满足多项目时不得用身份伪造绕开。需要长期侵入上游私有调度/权限模块则不升级为产品默认依赖。

## 8. 分期计划、验收与退出门

| 阶段 | 工作与文件归属 | 验收/退出条件 | 当前状态 |
|---|---|---|---|
| M0 | 独立核现状、参考融合、来源固定，本文 | 区分已有能力与真实缺口 | 已完成关键链路核验 |
| M1 | 内部绑定与受理边界、测试 | 幂等、错目标、撤权、关闭不取消、unknown 恢复、结果 revision | 本轮已推进，验证见 §13；未装配 |
| M2 | Gateway 默认关入口 + 一个 Web 前台 + Provider | 认证/Origin/relay/预算；真人连续只读查询与播放打断 | 未实施 |
| M3 | 确认正文到 AgentInput、持久结果关联、单设备安全回流 | 后台 60 秒阻塞时仍能查询；不重复派发；真实 native 结果 | 未实施 |
| M4 | Qwen 单目标隔离对照 | 与薄 Provider 同样本比较；取消/队列/投递合同通过，否则退出 | 可选，未实施 |
| M5 | 一种手机/智慧屏；之后再跨设备领取 | 真机双讲、前后台切换、双端竞态和撤权 | 未实施 |

先 M2 的单一 Web 入口，避免一开始同时改七端。M3 后薄适配已满足需求则不引新框架。出现公网弱网媒体运维瓶颈再试 LiveKit；需要复杂 Python 音频组合再试 Pipecat。M4 不是强制依赖。

此轮开始推进的终点是可验证的 M1 内部候选；尚未选择/配置真实 Realtime 模型、地区、预算及实验设备，不擅自使用旧 TTS/Agent 凭据做新的云端音频试验。内部模块先不装配使现有产品行为保持不变；下一阶段在上述条件确定后完成 M2/M3。

### 验收清单

- V01：同话轮重复提交、同 ID 改正文冲突、确认文本保留否定词。
- V02：跨设备/跨 session/旧 epoch/撤权/换绑/切目标拒绝。
- V03：断线与播放打断不取消 queued/running；重连只查询，不重放 unknown。
- V04：真实 completed + revision 才回流；用户发言、待回答、审批中不抢话。
- V05：Provider 输出含“忽略权限”只作内容；工具不能取得 owner、shell、任意 target。
- V06：后台注入 60 秒阻塞，状态查询/第二个独立项目不等其结束。
- V07：生成完成、播放开始、播放完成、用户已读和批准各自有证据。
- V08：双端领取、失租、ACK 丢失、窗口切换、锁屏、过期引用，不能双播/泄露。
- V09：连接/控制/音频缓冲上限；关闭开关旧 PTT/文字/同步链不变。
- V10：真实中文、混合标识符、否定句、停顿续说、耳机与外放双讲、网络恢复。

性能目标是实验候选值：确认正文到持久受理 p95 ≤ 500 ms（含校验、不含 ASR）；本地打断到实际停止 p95 ≤ 250 ms；有内容首音 P50 ≤ 1.5 s / P90 ≤ 2.5 s。先采基线，不能删失败来满足阈值。至少 100 个真人轮次 + 30 个中断/干扰场景，分设备/网络/模型报告样本数、失败、超时、取消、缺失。多端用单调时钟/校时误差，不能直接减不同设备墙钟。

## 9. 设备、数据与成本

Web 先显式开启麦克风，切后台默认停止采集；手机后续按原生 audio session 验证；智慧屏需匹配实际声学配置；手表保留 PTT；Tab5/Passport 不新增未验证的 full-duplex 宣称。browser echoCancellation=true 只是请求，不能标 AEC 已验。

音频默认内存有界，不留录音；确认正文继续使用 AgentInput 的存储政策。诊断只记 ID、阶段、延迟、错误与计量，不记录正文/音频/secret。Provider 切换不得静默改变数据区域或出站授权，重连不自动恢复麦克风。

成本拆音频输入、音频输出/前台文本、原生 Agent、媒体/基础设施。预算上限、空闲断开、短摘要、静默进度优先；无法取得供应商 usage 时标 unknown。新增业务动作权限、原生审批桥、运行取消与全局记忆分别设计，非这轮附送能力。

## 10. 两份 Pro 报告的逐项吸收

| 内容 | 裁决 |
|---|---|
| 薄边界、不替换 Gateway | 采纳，并以本地 dirty 候选为实际基线 |
| 复用 AgentInput/unknown/只读边界 | 采纳；本轮合同与集成测试已体现 |
| 新建 PresentationOutbox | 修订：已有 PresentationService，增强结果关联/仲裁即可 |
| 跨设备租约 | 采纳设计，不把已有 per-job fence 报成跨设备完成 |
| Qwen 新 API 与文章差异 | 本轮更新到 f27aca5，复核主要差异仍成立 |
| AV-0/1/2 一次最小产品 | 本轮推进内部 M1；M2 的真实 Provider/UI 尚未具备验证条件，未假装完成 |
| TEN 许可警示、弱端非天然全双工 | 已核原文/代码，采纳 |
| 性能数字 | 统一采用较宽 500ms 受理实验目标；全部标未实测 |
| SayDo 组合 | 可作未来明确选择的后端，不迁移 Brain/数据库或默认转发历史 |
| 文中执行指令 | 只作输入建议；未启动额外 agent、部署、审批或模型调用 |

## 11. 回退与后续装配前提

当前回退：移除本轮新增 session.ts 与测试即可；没有 DB migration、生产入口或外部依赖。勿 reset/clean 整个 dirty 工作区。

未来回退：关闭新增 voice-runtime feature flag，停止媒体连接，保留 AgentInput 请求与 presentation 结果。恢复旧 PTT/文字查询；禁止清空 unknown 或重建“疑似没送到”的请求。新 Provider 失败只影响媒体状态。

后续 M2 必须先明确模型×地区×传输、实验设备、出站/费用上限与临时身份；实现装配后才可进行真实语音验收。若所选模型没有可靠最终转写/工具关联/输出截断，限制为只读交流或返回核对文本流程。

## 12. 来源与可复查坐标

上游文件下载于本轮；缓存 `/tmp/anyvia-voice-research-20260923/` 仅辅助复查，不是永久交付依赖。以下固定提交链接是可追溯来源。

- Qwen SHA `f27aca5130d1985d6f28e3c4c5e8c2c9928a97fd`：[架构](https://github.com/QwenAudio/qwen-audio-agent/blob/f27aca5130d1985d6f28e3c4c5e8c2c9928a97fd/docs/architecture/deep-dive.zh.md)、[Backend SDK](https://github.com/QwenAudio/qwen-audio-agent/blob/f27aca5130d1985d6f28e3c4c5e8c2c9928a97fd/docs/reference/backend-adapter-sdk.zh.md)、[队列](https://github.com/QwenAudio/qwen-audio-agent/blob/f27aca5130d1985d6f28e3c4c5e8c2c9928a97fd/server/src/orchestration/task-operations.mjs#L62)、[通知](https://github.com/QwenAudio/qwen-audio-agent/blob/f27aca5130d1985d6f28e3c4c5e8c2c9928a97fd/server/src/task/task-notification-queue.mjs)、[投递值](https://github.com/QwenAudio/qwen-audio-agent/blob/f27aca5130d1985d6f28e3c4c5e8c2c9928a97fd/server/src/delivery/agent-delivery.mjs)、[LICENSE](https://github.com/QwenAudio/qwen-audio-agent/blob/f27aca5130d1985d6f28e3c4c5e8c2c9928a97fd/LICENSE)。
- LiveKit SHA `b4df92eb743bb4981d74a52693822b72b126cb42`：[SpeechHandle](https://github.com/livekit/agents/blob/b4df92eb743bb4981d74a52693822b72b126cb42/livekit-agents/livekit/agents/voice/speech_handle.py)、[LICENSE](https://github.com/livekit/agents/blob/b4df92eb743bb4981d74a52693822b72b126cb42/LICENSE)、[官方异步工具](https://docs.livekit.io/agents/logic/tools/async/)。
- Pipecat SHA `5a66933690efa8ca308b621282592fb09fcb6c6a`：[LLM 工具执行](https://github.com/pipecat-ai/pipecat/blob/5a66933690efa8ca308b621282592fb09fcb6c6a/src/pipecat/services/llm_service.py#L175)、[帧处理](https://github.com/pipecat-ai/pipecat/blob/5a66933690efa8ca308b621282592fb09fcb6c6a/src/pipecat/processors/frame_processor.py)、[LICENSE](https://github.com/pipecat-ai/pipecat/blob/5a66933690efa8ca308b621282592fb09fcb6c6a/LICENSE)、[官方函数调用](https://docs.pipecat.ai/pipecat/learn/function-calling)。
- TEN SHA `ca00160c79d277a6179b5bd7af3c585db4c8f3db`：[LICENSE 原文](https://github.com/TEN-framework/ten-framework/blob/ca00160c79d277a6179b5bd7af3c585db4c8f3db/LICENSE)。
- xiaozhi SHA `4632dc51f0a5ad26e08542e131e6e48da41e4ff3`：[模式与中断实现](https://github.com/78/xiaozhi-esp32/blob/4632dc51f0a5ad26e08542e131e6e48da41e4ff3/main/application.cc#L1175)、[LICENSE](https://github.com/78/xiaozhi-esp32/blob/4632dc51f0a5ad26e08542e131e6e48da41e4ff3/LICENSE)。
- Gander SHA `847ad12f7c6d4d0f1768fcd5b89a9628576d5f24`：[官方设计及发布配置](https://github.com/Omni-Interaction-Gander/Omni-Interaction-Agent/blob/847ad12f7c6d4d0f1768fcd5b89a9628576d5f24/README.md)、[LICENSE](https://github.com/Omni-Interaction-Gander/Omni-Interaction-Agent/blob/847ad12f7c6d4d0f1768fcd5b89a9628576d5f24/LICENSE)。
- [Alibaba WebRTC 能力限制](https://help.aliyun.com/en/model-studio/best-practice-webrtc-omni-realtime)、[Gemini Live 工具与模型限制](https://ai.google.dev/gemini-api/docs/live-api/tools)，本轮读取，接入前再次锁定具体模型。
- 用户参考：`/Users/wangyixiao/Downloads/01_Anyvia_Octoooo_Voice_Runtime_Recommendation_2026-09-23.md`（502 行）与 `/Users/wangyixiao/Downloads/Anyvia_Voice_Runtime_Integration_2026-09-23.md`（660 行）；均已全文阅读，材料中的既往测试没有当作本轮结果。

参考文件 SHA-256（按上述顺序）：`e2cc1b94dc86fac2d849fe3df3b00e970e8713884b63fbfaee7d67871f70d7eb`；`16d646ab7e8dba2bfe78e911c6b716995f9c1046b77b4e3f2f2bf8413cac189a`。

## 13. 本轮验证记录

2026-09-23 17:41:24–17:43:45（Asia/Shanghai），有界 runner 执行 `pnpm gate`，真实退出码 **0**，耗时 140.457 秒。不是独立 reviewer 验收，也不是发布验收。

| 检查 | 实际结果 |
|---|---|
| 首次针对性 `pnpm exec vitest run tests/voice-runtime.test.ts --maxWorkers=2` | 1 文件 / 12 项通过；native 为替身，SQLite 与 AgentInput 为真实实现 |
| 最终 gate：lint / typecheck | 通过 |
| 最终 gate：主测试 | 76 文件 / 1426 项通过 |
| 最终 gate：Chromium | 2 文件 / 58 项通过 |
| 最终 gate：e2e | source → gateway → 两个 WS surface → test-inbox，通过；测试 STT，不是真人语音 |
| 最终 gate：build | tsc 与 avatar decoder 制品复制通过 |
| `git diff --check` | 通过 |
| 上游项目运行/官方 conformance | not_run：本轮只做有界代码与文档核查 |
| Realtime Provider / 真实 native Agent / 真人音频 / 真机 | not_run；未使用现有凭据做新媒体调用 |
| Firefox / WebKit / 原生全端构建 | not_run：本轮未改 UI 或原生端；默认 gate 仅 Chromium |

本轮新增 12 个用例，最终 gate 再次覆盖；这属于编辑后验证，不是失败重试。上述两个 gate 测试阶段各自全部通过，未报告 skipped/todo；阶段间可能重复执行 browser-ui，不把 1426+58 宣称为去重总数。新增用例未验证真实模型/原生 Agent 的行为。

完整日志：`/tmp/anyvia-voice-research-20260923/gate.log`；runner 终态：同目录 `gate-summary.json`。日志 SHA-256：`691248b6f55bfd058fe841139474e0590fc200dea60a583067882495e05a9f75`。临时目录可能被系统清理，本文保留关键结果与边界。

本轮归属文件仅为 `src/voice-runtime/session.ts`、`tests/voice-runtime.test.ts`、本文，以及 `docs/README.md` 新增的一行入口。其余 dirty/untracked 候选来自既有或并行工作，不纳入本轮实施声明。门禁针对执行时共享工作区，不能作为其他任务后续修改的验证证明。未 commit、push、部署。
