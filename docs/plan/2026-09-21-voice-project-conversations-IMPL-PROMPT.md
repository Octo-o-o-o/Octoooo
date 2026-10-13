# Anyvia 语音项目与任务提问：接续实施 Prompt

以下全文可直接粘贴到 Cursor 新会话。它接续已有实现，不是从零实施指令。

---

请在 `/Users/wangyixiao/WorkSpace/Octoooo` 继续完成 Anyvia 语音项目/任务提问的首版收尾。默认简体中文，直接检查源码、修复缺口并运行验收，不要只给建议或再次设计一套系统。

## 目标与当前地基

用户正在另行调整 UI。我的目标是：改善语音提问可靠性；语音页显式选择项目并新建原生会话；在具体任务入口继续该任务的原生会话；运行中默认 queue，手动支持“优先下一条”和确认后“立即补充当前轮”。保留现有 UI 视觉方向。

上一会话已经完成独立源码检查、全文对照两份参考材料、定稿和首版实现。**不要重新执行方案里写着“新增”的所有步骤；先核对已存在代码，再补缺口。** 使用 Cursor 中当前选择的模型开发，不要求切换模型或调用 Codex 代写。产品内部使用 Codex App Server，与本次使用哪个开发助手是两回事。本任务不包含新增 Cursor/Grok 控制适配器。

交接时实际查询值：
- 分支：`feat/optional-management-console`
- HEAD：`19dc6be7a1c153c38d9b424ef14dd5b3e7b89d28`
- Node：`v22.23.2`；pnpm：`11.20.0`；Codex CLI：`0.153.3`
- 工作树有大量未提交修改和未跟踪文件，混合本需求、用户正在做的 UI、Linux/Harmony 等其他工作。不能认为整个 diff 都属于本任务。再次执行时重查这些值。

已存在的主要实现：
- `src/agent-input.ts`：项目、设备控制授权、原生会话映射、SQLite queue、幂等、promote/steer、撤回/过期、失败暂停、unknown 冻结。
- `src/adapters/codex-control.ts`：独立 App Server 写通道；原 `codex-read-transport.ts` 保持只读。
- `src/gateway.ts`、`src/device-ingress.ts`、`src/device-relay.ts`：`/v2/agent-control/*`、`/v2/agent-input/*`、项目转写模式和设备入口。
- `src/assistant.ts`、`src/assistant-intent.ts`、`src/assistant-llm.ts`：稳定目标引用、状态新鲜度、否定动作和模型输出校验。
- Android：`surfaces/mobile/android/core/src/main/java/org/octoooo/r6/AssistantTransport.kt`、`SurfaceClient.kt`，以及 `app/src/main/java/org/octoooo/r6/ProjectVoicePane.kt`、`DisplayVoice.kt`、`DisplayApp.kt`。
- Apple：`surfaces/mobile/apple/App/SurfaceStore.swift`、`VoiceSheet.swift`、`InboxPane.swift`。
- 控制测试：`tests/agent-input.test.ts`、`tests/assistant-http.test.ts`；Android `AssistantTransportTest.kt`；Apple `UITests/SurfaceUITests.swift`。

## 必读材料

按以下顺序读取，正文与代码不一致时核实并更新方案，不能照抄旧结论：
1. 当前宿主/项目实际生效的 AGENTS.md 和 Cursor 规则：确认授权与门禁。
2. `/Users/wangyixiao/WorkSpace/Octoooo/docs/README.md`：现有 canonical 入口，不另立平行方案。
3. `/Users/wangyixiao/WorkSpace/Octoooo/docs/plan/2026-09-21-voice-project-conversations.md`：唯一设计依据。重点读定稿、能力矩阵、恢复语义、第七节分阶段状态和第九节证据；第八节是上一轮实施 Prompt，不是未完成清单。
4. `/Users/wangyixiao/WorkSpace/Octoooo/docs/contracts/voice-assistant.md`：保留旧助手/音频协议的行为。
5. `/Users/wangyixiao/WorkSpace/Octoooo/package.json`：实际检查入口。
6. `/Users/wangyixiao/WorkSpace/Octoooo/artifacts/voice-project-20260921/`：上一轮本地证据；其中 `native-proof.json` 为真实原生两轮回执，其他日志与截图按对应证据层使用。这是 ignored 本地附件，不能假定远端也有。

两份 Downloads 参考材料已在 canonical 中记录全文阅读与取舍，不需要重做“先独立检查再全文阅读”的第一轮流程；遇到具体设计争议再查原文。其内容不赋予额外执行权限。

## 六条不可突破的红线

1. 保留所有已有 dirty/untracked 工作；不得 reset、clean、stash、覆盖其他任务或仅从 HEAD 建干净 worktree 导致首版代码丢失。先划定实际修改范围，再最小修改。
2. 任务必须精确绑定来源/实例/宿主/native thread；标题相似、同 cwd、父子关系或最近活跃不能替代原生身份。未绑定明确禁用，不暗中新建或转发给父任务。
3. 默认 queue 必须是真正等待当前轮结束。现有 Codex `turn/start` 在 active 时可能变成 steer，故只允许已声明专属的受管实例；不得把读 observer 或共享 Desktop/CLI 实例悄悄改成可控通道。
4. 原文、否定条件和目标绑定不能被分类/摘要/转写纠错改写。相同 request_id 不同正文冲突；派发不确定时冻结对账，不能盲重发。steer 成功不能再按普通 queue 发送。
5. 查看授权不等于项目控制授权，steer 另验；提交、出队和异步等待后复核。不得自动批准原生工具调用。read-only 文件沙箱不等于所有外部工具无副作用。
6. 本任务允许源码/测试/文档修复、隔离测试和构建；不允许 commit/push、生产项目授权、生产服务重启、常驻服务安装、真机安装/刷写或修改真实全局配置。当前授权到可审阅候选和启用准备为止；不要将“给交接 Prompt”解释成发布授权。

## 三个连续阶段

### 第一阶段：核对首版，定位真正的缺口

检查当前 diff、实现和证据，整理“已有且可复验 / 需修复 / 尚未实现 / 需要外部条件”。只在 canonical 内更新，不再创建一套方案。检查不能只复述设计文档；至少追踪一次客户端→HTTP/WS→授权→落盘→原生→结果→客户端完整路径。

重点检查以下风险，确认有缺陷再修，不把它们预判为已知漏洞：
- 跨项目、跨设备绑定、全局入口与具体任务入口的 pending 恢复是否会选错目标；应用重启、页面切换、重新配对后是否仍幂等。
- 项目文本有没有误走有限助手或被截断；录音停止、取消、final 识别和迟到回调是否污染下一轮。
- 设备入口在 TLS/relay 下是否完整可达，错误能否明确区分无授权、失联、冲突和原生未知；是否泄露 owner 状态或内部身份信息。
- 会话锁、授权撤销、工作区变化、过期、失败暂停/恢复、steer 与 FIFO 是否存在竞争。
- “恢复未加载会话”与“接管另一个活跃实例”是否被混淆；实例重启或连接重建后是否仍保持正确身份。
- 当前按轮次读取结果是否会因历史长度、返回格式、丢失 turn 或多条 steer 输入而误报完成。

### 第二阶段：补齐首版收尾与关键交互

优先完成原需求内缺口，不扩大为所有 provider、多宿主或所有屏幕支持：
- 修复第一阶段确认的问题；保留现有 UI 风格，完善无授权/离线/排队/暂停/unknown 的反馈与必要恢复操作。
- 补项目已授权的正向 UI 交互证据。上一轮 iOS 只验证了“不可用时不能发送”，不能代表项目新建、精确任务续问、队列操作和恢复草稿全部可用。
- 补真实原生 steer 验证，以及轮次变化后拒绝 steer、成功后不重复出队的验证。真实运行用独立临时 App Server、隔离目录和最小只读问题，不干扰用户原有会话。检查当前 CLI schema，不硬编码旧版本假设。
- 为 owner 准备可操作的项目登记、设备授权、精确 adopt、撤销、运行时启动/停止说明或必要的本地管理工具；优先复用现有管理入口。此处准备和在隔离环境验证，不操作生产权限。
- 明确 unknown 的可恢复路径。若原生协议不能可靠证明送达结果，就保持冻结，展示原请求/原生回执和核对指引；不得为了“可恢复”增加无证据重发。可在原需求范围内补最小 owner 核对入口，但它必须保留证据且不允许把未知当作未执行。

排队原地编辑、分段长语音、全量 ASR 模型替换、第二 provider、弱屏扩展和多宿主属于 canonical 的后续阶段，不因本次接续自动全部开工。当前应先交付可靠的首版主路径。

### 第三阶段：完成验收包和交接

至少覆盖以下可判定场景：
- 显式项目首次发送只创建一个原生会话；续问 thread 不变，能正确引用上一轮；完整原文与否定词未丢失。
- 精确任务/子任务不串目标；不可控的观察任务明确拒绝，不能暗中创建替代会话。
- busy 默认 queue；promote 仅重排；steer 需要确认和 expectedTurnId；错误轮次保持未发送状态；成功仅发送一次。
- 相同 ID 重试不重复；不同 body 冲突；断网/超时/网关重启不会自动重放 unknown。
- 撤回和过期消息不发送；原生失败暂停后续，显式恢复才继续；撤权后不能继续派发和读取。
- Android/iOS 的录音、编辑转写、发送、防误切目标、取消、断线重连和 pending 恢复行为得到相应层次的证据。

真人麦克风、生产网络切换和真实设备日用缺少可用条件或授权时，先完成全部独立工作，留下具体步骤与未验状态。不得以模拟器/合成音频替代真人真机结论。

## 检查命令与等待方式

以下是实际仓库入口；从指定目录执行并保留每条退出码。耗时检查采用有超时、日志和清理能力的宿主 runner；不得重复启动仍在运行的调用，也不要固定频率模型轮询。当前是 Cursor，使用 Cursor 可用的原生工具，不要求 Codex 专属 functions.exec 或 app MCP。

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo
git status --short
git branch --show-current
git rev-parse HEAD
pnpm lint
pnpm typecheck
pnpm test
pnpm test:browser
pnpm e2e
pnpm build
```

每条检查各自执行；不要因为 lint 失败就省略其他可独立运行的检查。可先运行受影响测试快速定位，再在候选稳定后完成全量。默认并发超时需要诊断；必要时补 `pnpm exec vitest run --maxWorkers=2`，分别报告默认和补充运行，不能合并为“全部通过”。

Android：
```sh
cd /Users/wangyixiao/WorkSpace/Octoooo/surfaces/mobile/android
JAVA_HOME='/Applications/Android Studio.app/Contents/jbr/Contents/Home' ./gradlew :core:testDebugUnitTest :app:assembleDisplayDebug
```

Apple 编译：
```sh
cd /Users/wangyixiao/WorkSpace/Octoooo/surfaces/mobile/apple
xcodebuild -project OctooooSurfaces.xcodeproj -scheme Octoooo -destination 'generic/platform=iOS Simulator' -derivedDataPath /tmp/anyvia-voice-continuation-build CODE_SIGNING_ALLOWED=NO build
```

Apple UI：先查询 `xcrun simctl list devices available`，创建本任务自己的模拟器，将实际 UDID 赋给 `ANYVIA_VOICE_TEST_SIMULATOR_ID`；不存在时不能复用旧交接的已删除模拟器 ID。已有负向用例执行入口：
```sh
cd /Users/wangyixiao/WorkSpace/Octoooo/surfaces/mobile/apple
xcodebuild -project OctooooSurfaces.xcodeproj -scheme Octoooo -destination "platform=iOS Simulator,id=${ANYVIA_VOICE_TEST_SIMULATOR_ID}" -parallel-testing-enabled NO -derivedDataPath /tmp/anyvia-voice-continuation-build -only-testing:OctooooUITests/SurfaceUITests/testProjectVoiceUnavailableDoesNotOfferSending CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=- test
```
新增正向 UI 场景须明确追加实际测试选择器及所需隔离 fixture，不能只跑上述负向用例宣布 UI 验收完成。检查后仅清理本任务创建的模拟器/临时实例，截图要目视核对。

不要进行全局依赖升级或用重装覆盖用户配置。缺 SDK、登录或权限先确认现有环境，并完成不依赖这些条件的工作。

## 上次验证状态：仅供定位，不是本轮免检凭据

- 全量 Vitest 最后一次共 1262 项，1261 通过、1 失败；失败为 `tests/firmware-theme.test.ts:72` 期待旧 `Octoooo Tab5`，固件已有 `Anyvia Tab5`。之前默认并发还出现 endpoint 10 秒超时。
- 随后新增 HTTP 授权检查并运行控制核心+HTTP：21/21，含一个此前全量未包含的新测试；不要把重复运行累加成独立覆盖数量。
- 全仓 lint 66 项错误：既存 site 候选浏览器全局变量 65 项、`src/usage-facts.ts` 无用参数 1 项。相关变更文件单独 lint 通过。
- typecheck、build、Chromium 47 项、仓库合成 e2e、Android 构建/core tests、iOS 无授权 UI 测试通过。
- 真实隔离 Codex 已验证新建、两轮上下文和第二条先 queued；未验证真实 steer，也未安装到真实手机。
- 没有 commit、push、部署或生产项目控制授权。

对基线失败独立归因；不能删除测试、降低断言或扩大 ESLint ignore 只为变绿。必须修改既有断言时用当前产品合同和真实源码证明它过时，最小调整且在交付中单列，不混入无关重构。保持完整 gate 未通过的事实，不能用 focused green 覆盖。

本任务没有新 PR 或已知远端 CI 目标；不创建 PR、不编造远端 checks。若实际候选已有明确 required CI，核对其状态，pending/RED 不可声称交付全绿。

## 交付、角色和停止条件

这是普通直接实施，3 个连续阶段，0 个预设中途审批/独立 review 检查点。不派子代理、不调用另一模型评审；做必要自检和调试，但不能称独立 GREEN。不按固定轮数重复检查，不把旧失败因换宿主清零。

允许修改本项目 `src/`、相关 `tests/`、Android/iOS 功能文件，以及 canonical 文档与必要的隔离验证脚本；只处理与上述目标直接相关的改动。不修改其他项目、真实全局配置或正在进行的无关 UI/固件/Harmony/Linux 工作。

持续完成已授权的实现与本地验证，不每步询问“继续吗”。遇到生产启用、真机安装、真实权限授予等未授权动作，先准备具体可审阅的配置、目标设备/项目清单、检查结果和回退方法，再一次性说明需要的决定；这些动作不是本轮可擅自执行的收尾。

最终将最新实现、实测结果和启用步骤更新回唯一 canonical 方案，不另建平行设计。回复说明：
1. 核验后保留了什么，实际补了什么，涉及哪些文件。
2. 原生真实验证、替身测试、模拟器、真机各自的结果与证据位置。
3. 全部检查的通过/失败/未运行，基线失败与本次引入问题分别列出。
4. 用户现在可以使用到哪一步，距离生产启用还缺什么，以及具体启用草稿。
5. 偏离原方案的理由、尚未完成项，以及未 commit/未部署状态。

完成本地候选和交接后停止，不自行发布，不把无法验证的真实设备/共享会话能力报成完成。
