# Anyvia 实时交互与 Agent 接入：当前项目收敛方案

日期：2026-09-22。范围：用户提供的 09-18 资料包中 Anyvia 相关内容、当前 Anyvia 源码、公开一手资料。本文是一份自包含的研究裁决、实施方案与验证记录；不替代核心协议、既有语音会话方案或另一项目的决策。

## 1. 结论

**先把现有“设备 → 具名项目／会话 → 原生回答”做可靠，再评价免手／双工前台。** 当前已有独立 `CodexControl`、持久队列、同会话续问、promote、steer 和 unknown 核对，09-18 附件的“新增受管实验”已经部分实现，不应再建第二套。

本次先推进一批本地可验证的可靠性修复：普通 FIFO 在异步原生检查后重新校验有效期，补对应反例；对实际核实的协议缺陷再做最小修复。保持当前 UI、原生权限与部署方式。随后以一个真实设备完成同会话连续问答、排队与恢复验收；不以模型更换代替这个出口。

Gander 学前后台分寿命、有限上下文、请求分流和拒绝未知审批；Paseo／Happy 学明确宿主与接续体验。现在不安装这些框架，不同时建设 Python helper、ACP 和第二个语音运行时。当前最缺的不是候选技术数量，而是有证据的持续用户旅程。

## 2. 范围、授权与阅读完整性

- 工作区 `/Users/wangyixiao/WorkSpace/Octoooo`，分支 `main`，起始 HEAD `251f7134dd29623b29090979e996958b108d069f`。
- 起始已有修改：`docs/README.md`、Linux `main.cpp`／`MusicPlayer.cpp`，未跟踪的模块化架构方案与 Harmony `.idea/`。保留这些工作，不重构或覆盖。
- 已完整阅读 Anyvia 目录 12 份 Markdown（Prompt、README、8 份背景、完整 v2、模板），总包 2 份说明，以及历史目录 4 份文件中的旧结论与上下文。SayDo 独立目录不是本次实施范围；共享 v2 中相关章节已读，只用于责任边界。
- 总包 `SHA256SUMS.txt` 列出的 31 个文件全部校验匹配；这是文件完整性，不是其事实正确性。原始阅读范围共 18 份 Markdown。原文保留在用户 Downloads 目录，不复制私有资料包入仓。
- 附件内“只研究”“生成六份报告”“不要执行后续 Prompt”属于历史任务文本。本轮遵循用户最新要求：一份方案、两个 subagent 交叉 review、继续本地实施。附件中的旧授权、实机操作说明不构成本轮生产操作授权。
- 本轮可做源码修复、本地测试、隔离且无模型调用的协议探测；不据此启动付费任务、接管既有会话、改真实设备 grant、重启生产网关、安装／刷机、commit、push 或发布。

本地事实来自本轮读取；历史测试仅标“仓库记录”，不复用为本轮通过。源码、协议替身、真实协议、模型、真机、生产运行分别记账。

## 3. 当前事实与附件差异

| 对象 | 当前证据 | 对附件的裁决 |
|---|---|---|
| 只读观察 | `src/adapters/codex-read-transport.ts` 只允许 `thread/read(includeTurns:false)`；`codex-observer.ts` 检查 native ID、读取世代、notLoaded → unknown | 保留，只读不扩权 |
| 控制适配 | `src/adapters/codex-control.ts` 独立连接 owner 登记的 loopback WS，支持 create／inspect／resume／append／steer／分页读取；不自动启动 Agent | “尚未实现受管控制”已过期，但不等于任意 Desktop/TUI 可接管 |
| 队列 | `src/agent-input.ts` 的 agent_projects／grants／sessions／messages／actions 已持久化，request hash 防同 ID 换正文，单 session 串行 | 复用，不新增通用任务引擎、状态库或 queue 框架 |
| 设备权限 | `gateway.ts` 分 owner `/v2/agent-control/*` 与设备 `/v2/agent-input/*`；token hash + 查询授权 fingerprint 绑定 grant；出队重新验权限 | 项目控制 grant 与只读可见性分开；配对或已读不授权控制 |
| 旧回复 | `reply.submit`／普通提交音频仍走 `recordReply` → test-inbox | 绝不改成执行目的地 |
| 项目语音 | `agent-input.audio.begin` 只转写；用户编辑并明确发送后走项目请求。iOS Apple Speech 与 Android 网关 STT 是两条实现 | 不把一端 ASR 配置或结果推广到另一端 |
| 会话连续性 | 新建受管、显式 adopt 空闲同 cwd 会话、已绑定 notLoaded 的 resume 已有代码；steer 绑定 expectedTurnId | 单独列出支持条件；同 ID 不证明同一个外部活进程的控制权 |
| 原生审批 | 反向请求统一返回不支持；没有设备批准工具的产品链 | 保持关闭；“回原生入口”只是提示，不保证每个请求仍可被另一个客户端补答 |
| 权限上限 | create 显式 read-only/never；既有 adopt 会话沿用原生权限（09-21 方案已明示） | read-only 不是无网络／无 MCP 副作用。不得宣传所有受管输入均无副作用 |
| 未知恢复 | 发出但无回执即 delivery_unknown，冻结；bind／inspect／apply／abandon 已有，不盲重发 | 保留，不能用内容相似度补造原生回执 |
| 真实使用 | 09-21 方案后续记录：隔离 iPad 首条 hello 收到原生回答；续问／queue／steer／听写仍缺完整真机出口 | 是历史局部证据，当前不得称整条旅程已验收 |
| 文档漂移 | 起始根 README 笼统写“没有真实 Agent 回程”；新控制链已经存在 | 修正文案为“旧弱回程仍受限，独立显式授权控制为条件能力” |
| 模块化方案 | 并行会话的 `docs/review/2026-09-22-architecture-consolidated-final.md` 收敛网关模块边界、平台 Kit、Connector | 与本方案兼容；本批不搬目录、不提前抽 SDK，避免同时改行为与结构 |

### 已确认的局部缺口

起始代码的普通 dispatch 在开始时检查 `expires_at`，之后可能 await create、inspect、历史分页和 resume，最后 append 前只复核权限及工作区，未再复核 TTL。等待期间已过期的消息可能仍发出。steer 已有末端 TTL 检查，普通 FIFO 应遵守同一原则。本批覆盖创建、已有会话检查、恢复、历史分页四类等待，而非只测试 sweep 前已经过期；修复结果见第 10 节。

### 一个被现场证据推翻的修复假设

官方在线文档仍将 `thread/turns/list` 标为 experimental；但本机 `codex-cli 0.153.3` 的非 experimental schema 已包含此方法。在临时空 CODEX_HOME 的 stdio 实例中，不声明 experimentalApi，查询不存在的固定 UUID，返回 `thread not loaded`，并非能力门错误。探测没有创建 thread、发送 turn、读取用户历史或调用模型，子进程已终止。

因此**本批不增加 experimentalApi=true，也不降级成全历史读取**。这证明本机方法可被路由，不证明真实分页、回答或版本普适兼容。升级时重新导出目标版本 schema，并对实际使用方法做兼容验证，不能以网页或旧测试替代运行时事实。

## 4. 外部独立核验与选型

访问日期均为 2026-09-22。在线 main／文档是本日快照，未称锁定 release 或全仓审计；任何实际引入前须固定具体版本、依赖和许可。没有运行候选模型或做横向性能测量；自报指标不能合成排名。

| 候选／层 | 本轮一手证据与对当前项目的意义 | 裁决、代价与进入条件 |
|---|---|---|
| Gander／前后台协调 | [官方仓库](https://github.com/Omni-Interaction-Gander/Omni-Interaction-Agent) 的参考服务包含 Thinker/Talker/ASR 三 GPU 分工；与轻量 Surface 网关不同层 | 借机制，不引入 runtime。当前没有它优于现有中文任务旅程的本机证据；部署和媒体处理成本显著 |
| Paseo／多端客户端 | [官方仓库](https://github.com/getpaseo/paseo) 明确 daemon 管理 Agent，客户端连接该 daemon，提供 SDK；Apache-2.0 标注 | 学宿主选择、配对与恢复；不是任意进程 attach 证明。整体替换会重复 Anyvia 授权／设备投入 |
| Happy／移动接续 | [官方仓库](https://github.com/slopus/happy) 明确从其 wrapper 启动，并描述远程模式重启／恢复；MIT 标注 | 学明确模式切换与加密中继。不以其宣传推导原生进程无侵入接管，不自造密码协议 |
| App Server／原生控制 | [官方文档](https://learn.chatgpt.com/docs/app-server) 有双向请求、原生会话／轮次；命令及 WS 仍有实验／生产警告 | 当前唯一控制实现继续局部演进；loopback 只减网络暴露，不升级稳定等级。具体方法服从本机 schema 及协议实测 |
| SDK／客户端实现 | [官方 SDK 文档](https://learn.chatgpt.com/docs/codex-sdk) 确认 Python JSON-RPC 驱动 App Server，发布包固定 CLI runtime | TS 网关已有窄适配，不额外引 Python IPC。另查 [TS SDK 当前源码](https://github.com/openai/codex/blob/main/sdk/typescript/src/exec.ts)，仍 spawn `exec --experimental-json`；不能从 Python SDK 推导其双向审批能力，未来替换须逐项映射 |
| ACP／跨 Agent 兼容 | [codex-acp](https://github.com/agentclientprotocol/codex-acp) 明确启动 App Server 并做 ACP 映射 | 延期到第二个具名 Agent 出现可验证需求；届时比较输入、取消、审批、恢复降级，保留原生深度接口 |
| Claude 官方交接 | [Remote Control](https://code.claude.com/docs/en/remote-control) 是官方客户端继续本机会话的路径 | 可作为用户官方路径；不是 Anyvia 第三方写 API。账号资格和实际入口仍需具名实测 |
| Smart Turn + VAD／端点检测 | [Smart Turn](https://github.com/pipecat-ai/smart-turn) 声明中文等 23 语言、轻量 CPU 量化、与 VAD 协作，BSD-2-Clause 标注；[TEN VAD](https://github.com/TEN-framework/ten-vad) 是语音活动检测 | Anyvia 当前先保留 PTT／编辑确认；仅出现免手端点误切证据时 A/B。附件中优先替换 EnergyVad 是 SayDo 的问题，不能搬为本仓第一优先级 |
| MiniCPM-o 4.5／本地双工 | [模型卡](https://huggingface.co/openbmb/MiniCPM-o-4_5) 分半双工与全模态双工，Mac 资源条件不同 | 本地双工的后续单候选；先核实际 Mac 型号／资源和所选代码及权重许可，设备仅采集播放，不让 Tab5 跑大模型 |
| GPT-Live／云端前台 | [delegation 文档](https://developers.openai.com/api/docs/guides/live-delegation) 明确 created 事件不含任务全文，需转写与应用状态 | 后续云端对照；候选文本仍须明确提交。凭据留宿主，费用／地区／账号可用性当前未知；不默认常开音频或视频 |
| LiveKit／媒体 | [轮次文档](https://docs.livekit.io/agents/logic/turns/) 覆盖媒体轮次与打断 | 出现 WebRTC／回声／多端媒体需求才评估；不为本地 FIFO 缺陷换通信栈 |
| Unmute／流式级联 | [官方仓库](https://github.com/kyutai-labs/unmute) 展示文本 LLM 外接听说层 | 借模块化；不接受“级联必然完全串行”的原文前提，不承诺 Mac 即装即用 |
| PersonaPlex／双工模型 | [官方模型卡](https://huggingface.co/nvidia/personaplex-7b-v1) 有独立模型许可和语言范围 | 暂不作为中文项目任务默认；代码许可不能代替权重许可 |
| Realtime-Venus／研究 | [论文](https://arxiv.org/html/2609.13814v1) 讨论异步委托 | 作为研究背景；本轮未证明完整可部署制品和本机收益，不列交付依赖 |
| Qwen3-Omni、Gemini Live、Grok Voice | [Qwen 模型卡](https://huggingface.co/Qwen/Qwen3-Omni-30B-A3B-Instruct)、[Gemini Live](https://ai.google.dev/gemini-api/docs/live-api)、[Grok 语音](https://docs.x.ai/developers/model-capabilities/audio/speech-to-speech) | 保留能力／成本对照，不再增加三个并行集成。streaming、duplex、任务控制分别验收；未测不排名 |

本轮还直接读取 Gander 的 [JSON-RPC 客户端](https://github.com/Omni-Interaction-Gander/Omni-Interaction-Agent/blob/main/gander_runtime/gander_runtime/app_server.py) 全文及 [Codex provider](https://github.com/Omni-Interaction-Gander/Omni-Interaction-Agent/blob/main/gander_runtime/gander_runtime/providers/codex.py) 的配置、主任务、旁问和反向请求路径：前者按请求／通知／反向请求分流，进程退出使 pending 失败，未交给 supervision 的审批拒绝；后者限制旁问工具并绑定主任务与交互请求。Anyvia 已有 pending 关联、断线失败和反向拒绝，故复用其机制思想即可，不复制运行时。Gander 的 task_scoped/full 配置与旁问限制并不相同，不能仅凭只读 Prompt 认定所有路径隔离。

本地获取文件的 SHA-256：`app_server.py` 为 `78ad8969329dd1ef9e6f8226fd8897ca5e1eae81ab2eb891b4d2e1a31f4adeb0`；`providers/codex.py` 为 `c17bb4590a02df8ec07ca8c821fa3990feb711d65e38243a13277158627eb97d`。它们是内容校验，不是 Git commit 或 release；原文件只保存在 ignored evidence。

Gander 当前 README 的 Dataset 仍为 Coming soon；不能把训练脚本／样例当完整训练数据。附件的 100% 轮次指标与 Pass@1 不作为本方案选型依据，也不与其他基准拼排名。代码、模型、数据、依赖分别审查，不能笼统声称“全部开源所以可复现训练／免费商用”。

## 5. 最小目标架构与责任

```text
设备：选择明确目标 → 录音／文字 → 编辑 → 明确发送
                     ↓
Anyvia：设备绑定 + 项目 grant → 持久 request → 单会话 FIFO
                     ↓
独立具名 CodexControl → owner 管理的专属原生实例 → thread / turn
                     ↓
来源结果／错误／unknown → 原请求状态 → 已授权设备展示

外部原生会话 → observer → 来源事实／官方继续入口
SayDo 拥有的任务 → 未来 SayDo 自身接口（待双方确认），不并行直连 Codex
```

不引入新的 reasoning/tool loop、worktree 管理、交付验收、统一 Agent OS 或永久媒体时间轴。Anyvia 队列只调度用户已提交的输入。外部任务完成是否合格由原任务系统／用户判定，`completed` 在此仅表示对应原生 turn 完成。

### 五条用户路径必须分别呈现

1. 已有来源观察：显示状态和新鲜性，不显示未证实控制按钮。
2. 项目新问：owner 登记项目和专属实例，设备获得独立控制 grant，创建新原生会话。
3. 原会话续问：精确 session/thread；已有 adopt 要求同工作区、已加载 idle 且确属专属实例。不能从标题或目录扫描自动 adopt。
4. 原生官方继续：让用户到具名官方客户端继续；没有可靠深链时说明需手动打开，不假造跳转成功。
5. 活动轮补充：默认排队；promote 只变下一条顺序，steer 另授权并冻结 expected turn。原生 interrupt、fork 旁问、远程审批本批均不开放。

### 必须保留的控制与媒体语义

- received／queued／delivered／completed／failed／delivery_unknown 分别表达；202、RPC ACK、设备显示、用户听完不可混用。
- 停止录音／播放不取消 Agent；撤回只对未派发消息成立；中断 turn 不保证外部效果回滚。
- 转写“嗯／好／不要提交”不自动消费批准请求；read/dismiss 也不是 approve。
- 已提交的输入冻结正文、目标、request ID；网络不明只查原 ID，不换 ID 重发。切换设备不移植另一设备的 pending 身份。
- 短音频内存／临时 WAV 生命周期沿用现有上限、超时和清理；不新增永久原始音频记录。需要测量时只记阶段耗时、状态与匿名样本号。
- 反向请求未知就拒绝；观察类未知事实保留 unknown。拒绝本身不能被写成“用户已拒绝”或“任务已取消”。

### 部署前仍有的约束

`exclusive_runtime=true` 是 owner 声明，不是防第二控制器的协议锁；endpoint + cwd + workspace 指纹也不是账户或进程世代认证。当前只适合单网关、专属本地实例的受控试用。开放远程或多用户前，必须提供实际宿主／账户／运行时身份绑定及失配冻结证据；上游若无可靠标识，保持限制，不新增一张看似完整却无法验证的身份表。

既有 adopt 权限继承是已定行为，本批不擅自改为 read-only 或扩权。具名部署要核对有效原生权限、MCP／工具配置、账号和控制者。单靠 sandbox 字段不足以保证外部工具无副作用。

## 6. 分批实施、验收与退出

### 批次 A：本次本地可靠性收敛

目标：不让等待期间失效的普通排队输入跨越原生发送边界；澄清当前产品能力，保持 observer 与原生控制分离。

- 修改 `src/agent-input.ts` 的异步操作边界检查：原生创建返回、inspect／resume 返回后，调用 append 前再次验证有效期；过期记 expired/queue_expired，不 append，不重新创建替代会话。已经创建的空 thread 如实保留绑定，不删除原生历史。
- 在 `tests/agent-input.test.ts` 构造可控 await 与时钟的反例；覆盖创建、检查、恢复、历史分页期间过期，和未过期对照；权限撤销、unknown、幂等现有测试继续通过。最终 TTL 检查置于同步但可能耗时的工作区核对之后。
- `tests/codex-control.test.ts` 只为确认的协议问题增加行为断言；不因文档漂移打开整个 experimental 面。
- 修正根 README 的控制能力描述，保留旧 test-inbox 不变量；本文记录最终变更、review 裁决与门禁，不生成第二份平行方案。
- 先证明失败反例，再修复。最终执行相关测试、lint、typecheck、完整 Node 测试、Chromium、合成 e2e 与 build。原生端未改不重跑全部 Android／iOS 编译；不能把未跑的平台当通过。
- 本批不改数据库 schema、授权默认值、原生会话策略、设备工程、生产配置及外部运行状态。遇到范围外缺陷记录确切触发条件，不顺手重构。

### 批次 B：一个真实设备的同会话闭环

前置：批次 A 本地门禁、两个 review 的必修项关闭；明确选择实际设备、测试项目、专属 runtime、有效期、允许的工具与额度边界。沿用 09-21 方案的会话协议与 UI，不重新设计。

验收顺序：新建问答 → 第二轮引用第一轮内容 → busy 时提交两条验证 FIFO → promote → 正确 steer 与旧 turn 拒绝 → 断网重连保留原请求 → 撤权后新输入拒绝 → 明确错误／unknown 提示。每项保留设备操作与服务端 request/thread/turn 关联；至少一次真人听写，核对否定与中英标识符。iPad 历史 hello 只能抵达首条，不抵扣后续。

现有 `scripts/voice-project-native-proof.ts` 会调用真实模型且继承运行环境；不能直接把它当无账号无副作用的 smoke。本批只在指定的隔离环境运行获准的测试。Xcode 进程异常退出即进程门未过，即使日志显示用例通过也不升级为完整通过。

### 批次 C：测量后决定是否加免手前台

仅当 B 可用且用户明确需要持续对话时推进。先测当前项目链的采集结束→文本就绪、确认发送→原生接受、接受→首个可用文本回答。项目回答当前没有自动 TTS，TTS→设备播放记 N/A；它仅适用于既有轻助手音频链的独立测量，或将来明确增加朗读功能之后。跨设备钟未对齐不直接相减。报告 P50/P95、失败／超时分母与资源消耗，不只统计成功轮。

用相同样本和后端，一次只换一个环节：端点确实误切时先 VAD + Smart Turn；确需持续双工且有适合硬件时，再选 MiniCPM 或 GPT-Live 中一个。首轮覆盖中文长停顿、自我修正、否定、中英标识符、附和、背景人声、外放回声、设备切换与超时后续说。阈值在实验前依据基线和用户容忍度确定，不承诺无测量依据的“<300ms”。未证明收益就保留 PTT。

### 验收矩阵与未完成的处理

| 场景 | 本地验证位置／后续方法 | 通过判据 |
|---|---|---|
| observer 只读、错 thread、notLoaded | `tests/source-observations.test.ts` 及 observer 相关覆盖 | 不产生写调用、不串来源，不把 unknown 变 idle |
| 控制权限、跨设备、撤权 | `tests/agent-input.test.ts`、`tests/assistant-http.test.ts`、device ingress/relay | 无 grant 拒绝，撤权后不发送，owner API 不从设备入口开放 |
| 过期／幂等／unknown | agent-input 新旧反例 | 过期无 append，原 ID 唯一，未知冻结无自动重放 |
| 协议关联／分页／反向请求 | `tests/codex-control.test.ts` + 本机 schema | 响应按 ID 匹配，循环 cursor 拒绝，未加载正文不伪完成；未知审批不放行 |
| 双设备竞争／旧 turn | agent-input + 原生隔离试验 | 相同请求不能重复消费，steer 只针对已确认 turn；现有单 session 进程内串行不是多网关锁 |
| 音频修订／停播／清理 | `tests/audio.test.ts`、`tests/voice-assistant.test.ts` + 具名设备 | 草稿不执行、停播不假称任务停止、旧音频不串会话、临时文件清理 |
| 原生退出／连接丢失 | 本地异常替身 + 隔离真实实例 | 不伪造成功；有已知 turn 才能核对，无回执不盲重发 |
| SayDo 路由 | 仅待审接口提案 | 双方未确认就不启用；不以 fixture 称联调 |
| 真实语音与持续使用 | 批次 B/C 和后续日用记录 | 记录全部失败、用户实际操作及来源回执；未执行写未执行 |

回滚：仅撤回本批补丁，不动用户原有修改。部署阶段若关闭控制或撤 grant，拒绝新输入，保留已知在途状态和 unknown；不得自动删除审计、将 unknown 置成功或重发。关闭网关连接不保证原生任务已停，更不撤销已发生效果。

## 7. SayDo 接口提案（未互认，不实施）

Anyvia 可独立保证：设备身份和 grant、目标选择、幂等请求、可靠展示、输入提交与已读分离。期待 SayDo 提供：其拥有的 task/session ID、受理回执与后续状态、审批请求有效性、控制归属、取消的实际终态、只读核对入口。

双方需要确认：ID 的映射、请求来源与 TTL、同 ID 异内容冲突、单次消费、撤权与在途处理、progress/turn 完成/任务验收区别、可路由字段与隐私。字段名称优先复用已有合同，对方未公开接口不发明 REST 路径。

对方不提供可靠控制时，只观察与官方交接；Anyvia 不另起 App Server 恢复 SayDo 的 thread，不复制 readiness／verify／settle，不恢复 Hopper。本轮没有检查 SayDo 当前代码，附件中其后端与排产只视为历史信息。

## 8. 反方裁决

| 反对理由 | 裁决 |
|---|---|
| 只修局部没有全双工演示吸引力 | 接受演示收益，但当前主要缺口是问答持续性与可信恢复；先交付可测价值 |
| 已有 FIFO 足够，测试是重复建设 | 只加能使现有实现失败的异步过期反例；不围绕每行代码造测试 |
| 全部改用官方 SDK 更标准 | SDK 不能消除设备身份、重复投递和所有权责任；当前增量不足以抵消新 IPC／依赖 |
| 一次抽出 Connector/SDK 可减少以后工作 | 与模块化路线兼容，但不同时搬迁目录和修控制行为；待第二个真实调用方证明抽象边界 |
| 永远不开放审批会限制产品 | 同意长期需求；本批没有可靠效果级批准合同与真机证据，不能用语音“好”代替它 |
| 专属 runtime 依赖 owner 声明仍弱 | 接受，明确是受限试用边界。身份可验证之前不宣传通用接管；不以伪造字段消除 UNKNOWN |

## 9. 两个 subagent 的交叉 review 与最终裁决

已调用两个 subagent：`review_correctness` 独立检查源码／协议／权限／恢复，`review_value` 独立检查价值／完整性／既有方案和外部证据；两者直接交换发现、作交叉挑战。review 为只读，未运行付费模型、生产服务或设备操作。

| 发现／挑战 | 最终裁决 |
|---|---|
| P1：异步 TTL 缺口，三反例已复现；分页等待也会跨越 TTL | 采纳，补齐四类等待，恢复前及最终工作区检查后再核有效期 |
| P2：现有 codex-control 测试没有反向请求拒绝断言 | 采纳，增加窄 wire 测试：反向请求与客户端请求同数字 ID 仍不混淆，拒绝而不成功消费 |
| 项目问答尚无自动 TTS，不能把播放列为现有路径 | 采纳，文本为当前出口，TTS 指标条件化/N/A，两端 ASR 分开 |
| notLoaded 是否导致历史读取永久失败、是否应提前 resume | 未确认该缺陷；上游实现允许从持久存储读历史，不存在 UUID 的报错不足以推导。撤回猜测，不改变恢复顺序 |
| 是否应引入新的双工 runtime／SDK／统一契约层 | 两位均支持局部收敛，无新增依赖的必要证据；延期项保留具体进入条件 |

主会话按上述结论完成批次 A，两位 reviewer 再次读取最终 diff、方案和验证结果，均未发现剩余必修项。两位没有重复执行整套门禁或真机测试；本次独立代码／方案 review 不等于产品独立验收，候选和实际运行仍分别核查。

## 10. 本轮推进与验证记录

- 资料完整性：31/31 checksum 匹配。
- 本机 CLI：0.153.3；stable／experimental schema 导出均退出 0。
- 无模型协议探测：initialize 成功；turns/list 返回不存在的线程错误而非 experimental gate；未触发真实任务。证据：`artifacts/anyvia-research-20260922/`（ignored）。

### 已实施的最小变更

- `src/agent-input.ts`：在创建前后、历史核对后及最终工作区核对后复核权限与 TTL；过期转为 `expired/queue_expired`，不继续 append，也不为过期请求多做 resume。已经创建的 thread 保留真实绑定。
- `tests/agent-input.test.ts`：增加四类 await 期间过期反例。修复前 22 项中 4 失败、18 通过；前三类实际错误发送，第四类在历史返回后仍调用 resume、落入 runtime_state_unknown，不能把四类都描述成已发送。修复后相关测试通过。
- `tests/codex-control.test.ts`：增加反向审批／未知权限请求拒绝及双向相同 request ID 的 wire 测试。生产 `codex-control.ts` 未改，不扩大 experimental 能力。
- `README.md`：修正“没有真实 Agent 回程”的过时总述，说明旧 test-inbox 与显式授权项目控制的区别、权限继承和两端转写差异。
- 本文件是唯一新增方案 Markdown。并行架构方案、文档索引、Linux 和 Harmony 既有改动未由本任务改写。

### 本轮执行结果

| 检查 | 实际结果／范围 |
|---|---|
| TTL 修复前反例 | 22 项中 4 失败、18 通过，退出 1；保留 `ttl-before.log` |
| 最终相关测试 | 26/26 通过，退出 0；是全量测试的子集，不重复累计 |
| `pnpm lint` | 退出 0；最后仅修改测试返回类型后，对涉及的三个 TS 文件再次 ESLint，退出 0 |
| `pnpm typecheck` | 首次退出 2：新增测试 Runtime.create 的推断类型过窄；补显式 `Promise<NativeThread>` 后复跑退出 0 |
| `pnpm exec vitest run --maxWorkers=2` | 67 文件、1288 项通过，退出 0；明确限制并行度，没有执行默认并行参数版本 |
| `pnpm test:browser` | Chromium 2 文件、47 项通过，退出 0；Firefox/WebKit 未运行 |
| `pnpm e2e` | 退出 0；合成 source→gateway→双 WS→test-inbox，不是真实 Agent 或设备链 |
| `pnpm build` | 退出 0 |
| 本批文件 `git diff --check` | 退出 0 |

完整检查 runner 首次终态仍保留退出 1，因为包含那次 typecheck 失败；不把它改写为一次全绿运行。其余门禁通过后，仅改变测试方法的返回类型标注，重新执行 typecheck、相关 26 项和局部 lint；生产代码未再变化，没有无理由重跑全套。运行记录在 ignored 的 `artifacts/anyvia-research-20260922/`，包括 `checks.json`、`gate-runner-summary.json`、失败日志与 `*-final.log`。

### 尚未执行与下一步

已完成本批本地候选，未 commit、push、部署或修改真实设备 grant；未运行真实模型、原生客户端编译、真人语音或持续日用验收。下一步是批次 B 的单设备闭环，执行前必须落实具名设备、隔离测试项目、专属 runtime 及工具／额度边界；不能把当前未知的这些条件当成授权或已具备。批次 C 的新语音模型与基础设施保持条件性延期。

- 整体产品状态：仍需批次 B 真机闭环与部署前置；本报告不声明任意外部原生会话可控制或产品整体 GREEN。
