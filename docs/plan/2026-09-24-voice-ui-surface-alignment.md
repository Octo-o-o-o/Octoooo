# Anyvia 语音输入 UI 多端对齐方案

> 2026-09-27 状态核对：本方案对应实现已由 `4f62fc5` 收入 main，`573869b` 修复 Apple 验收适配，`198604d` 修复走查问题；`afb0c67` 记录二轮真机边界。架构整合保留 companion/display 语音和最新版 UI；当前验证见 [主线核对](../review/2026-09-27-main-reconciliation.md)。

日期：2026-09-24。范围：各端**语音输入相关界面**向 `anyvia-voice-pad-demo`（单文件 HTML Demo + 5 张概念截图）对齐的**分阶段设计**，含三个已确认的扩展项（Android 伴随端、HarmonyOS 新增语音输入；项目模式扩到固件端）。本文是方案与验收入口，不代表已实施、不 commit。

## 0. 基线与裁决

### 0.1 两个基线材料的关系

| 材料 | 角色 | 冲突时 |
|---|---|---|
| `anyvia-voice-pad-demo/Anyvia_Voice_Pad_Demo.html` + `src/`（可运行、20 场景、有测试报告） | **交互与功能基线**：状态机、主操作位语义、目标选择器、阅读区、异常与负例 | 以此为准 |
| 5 张概念截图（问 Anyvia 页） | **视觉方向参考**：深蓝黑底、右下大主按钮、结构化回复、建议下一步 | 视觉氛围参考；与 Demo 冲突处以 Demo 为准 |

截图与 Demo 的三处可见差异，按 Demo「已收敛的交互」裁决：

1. 截图是「通用助手 / 指定项目」分段开关 +「未选择项目」下拉两步 → Demo 已收敛为**单一目标选择器**（通用助手 / 已授权项目 / 已绑定原会话）。各端按单选择器实现。
2. 截图的聆听态是整页大波形覆盖 → Demo 已收敛为**底部 composer 内录音面板**（红点 + 计时 + 波形 + 实时转写 + 取消），阅读区不丢上下文。各端按 composer 内嵌实现；无键盘端用同语义的录音面板。
3. 截图回复生成中显示「停止」主按钮 → Demo 与 `CODEX_PROMPT.md` 明确**不新增无实际含义的停止按钮**；等待态主按钮为禁用/忙碌态。各端不实现「停止生成」，只如实显示等待。

### 0.2 协议边界（本轮不动）

- 通用助手：本地 STT 端走 `POST /v1/assistant/turns`；网关音频端走 `audio.begin(conversation_id+turn_id)` 助手模式，识别后网关自动产生轮次，**客户端不得再发 `assistant.turn`**。
- 项目：`POST /v2/agent-input/requests`（`project_id+workspace_revision` 新会话 / `session_id` 续问）、`GET queue`、`POST actions`（`cancel`/`promote`/`steer`/`resume`）、pending 持久化与 `delivery_unknown` 冻结语义全部保留。
- `needs_confirmation` 业务确认与 `steer` 受控确认**保留**；只删除「语音识别后人工确认文字再发送」这一层。
- 不改 STT/TTS 服务、审批策略、配对、scope、shell 权限。

### 0.2.1 新增端的统一语音路径（已核实可行）

设备入口白名单（`src/device-ingress.ts`）已放行：`GET /v2/agent-input/catalog|queue|request`、`POST /v2/agent-input/requests|actions`，WS 帧含 `agent-input.audio.begin`、`audio.chunk/end/cancel`。网关把 `agent-input.audio.begin` 归一化为 `audio.begin` + `transcribeOnly`（`gateway.ts:1939`），识别后经 `audio.result` 只回文字、不产生助手轮次。（注：自 a700203 起实际实现位于 `apps/gateway/src/device-ingress.ts:22-31` 与 `apps/gateway/src/gateway/protocol-adapter.ts:503-509`。）

因此所有**新增语音输入的端统一采用「转写 → 自动提交文本」模型**：

```
录音(PCM 16kHz s16le mono) → agent-input.audio.begin/chunk/end (WS)
  → audio.result recognized → 本地得到最终文字
  → 通用助手: POST /v1/assistant/turns   |   项目: POST /v2/agent-input/requests
```

优点：与 Demo「识别后自动提交一次」语义完全一致；TLS 设备入口全程可用（助手模式 `audio.begin` 不在其 WS 白名单内）；天然规避网关音频自动轮次与文本提交叠加的双发风险。已有助手模式音频的端（Android 显示、Linux、固件通用助手）维持原路径不改。

### 0.3 各端盘点（语音输入能力矩阵）

| 端 | 语音输入路径 | 现状交互 | 与基线差距 | 本轮定位 |
|---|---|---|---|---|
| iOS / iPad `surfaces/mobile/apple/App/VoiceSheet.swift`（`VoiceSheet`+`SpeechCapture`+`ProjectQuestionView`） | 本地 STT → draft → 手动发送 | 中央大圆麦按钮；录音结束「请确认文字」；问项目是独立导航页；每轮单 `Text` | 布局骨架、主操作位、自动提交、目标选择、连续阅读区全量差异 | **主目标，改动最大** |
| Android SMART_DISPLAY `DisplayVoice.kt`（`GlobalVoicePane`）+ `ProjectVoicePane.kt` + `DisplayRecorder.kt` | 通用：助手模式音频（已自动）；项目：`agent-input.audio.begin` 转写 → 填文字 → 手动发送 | 全屏 overlay、相位状态机、波形、顶部三 TextButton | 项目转写自动提交、单选择器、排队条、视觉 token、阅读区 | 对齐 |
| Android 伴随端（`SurfaceApp`，手机/平板） | **本轮新增**（已确认） | 仅语音播报 | 需新建：录音+转写+提交+完整页面 | 新增并对齐 |
| Linux 智慧屏 GM800 `surfaces/linux/display/src/app/main.cpp`（`draw_voice`/`hit_voice`）+ `session/GatewaySession.*`（`VoiceUi`/`project_draft_`）+ `assistant/RoundState.*` | 通用：助手模式音频；项目：转写 → `project_draft_`「核对后发送」→ 手动发送 | 全屏自绘 overlay、「问 Anyvia/问项目」pill、波形、「说完了，发送」 | 项目转写自动提交、相位文案、视觉 token、排队表达 | 对齐 |
| Tab5 固件 `firmware/tab5/main/octo_assistant_ui.c` | 录完分块上传（助手模式音频，已自动）；**本轮扩展项目模式**（已确认） | LVGL 相位屏 `A_*` 九态 | 文案对齐 + 项目选择/提交/队列视图新建 | 对齐 + 项目扩展 |
| AI Passport 固件 `firmware/ai-passport/main/octo_ui.c`（+`octo_voice.h`/`passport_speech.c`） | 边录边传（助手模式音频，已自动）；**本轮扩展项目模式**（已确认） | 按键 `V_*` 相位屏、长按说话、V_CHOICE 澄清 | 文案对齐 + 极简项目选择/提交/状态（物理键约束） | 对齐 + 项目扩展 |
| HarmonyOS `entry/.../pages/Index.ets` + `model/SurfaceClient.ets` | **本轮新增**（已确认） | 语音播报、用量 | 需新建：麦克风采集+转写+提交+页面 | 新增并对齐 |
| Apple Watch `Watch/OctooooWatch.swift`（19 行壳） | 无 App 内语音输入（`watch-siri` 走系统 Siri） | — | 无此能力 | 不动 |
| Android Wear `wear/WearActivity.kt` | 无语音输入 | — | 无此能力 | 不动 |
| 华为 GT3 `surfaces/HuaWei_GT3/watch` | 无语音输入 | — | 无此能力 | 不动 |
| Web `web/app.js`/`presentation.js` | 无语音输入（presentation 是播报/管理面） | — | 无此能力 | 生产页不动；`web/design-demos/` 存 Demo 作验收材料 |

## 1. 统一对齐规格（各端共用）

先抽象一份规格，各端映射到自有技术栈与尺寸体系，**不照搬 CSS px**。

### 1.1 布局骨架（有屏端）

```
┌ 顶栏：返回（回来源页） · 问 Anyvia · 设置
├ 目标栏：[目标选择器] 范围说明 ····· 连接/队列状态 · 新对话
├ 阅读区：连续 transcript，可滚动，最大阅读宽按端适配
│   ├ 用户消息气泡（右）+ 来源标记（语音/文字 · 目标 · 排队态）
│   └ 助手消息：头像+名称+状态 tag；正文 Markdown；
│     完成时操作行（朗读/复制/更多）+ followup chips
├ 队列条（仅项目有待派发项时）：N 条已排队 · 查看队列
└ Composer（固定底部）：
    ├ 录音面板（录音/识别时替换输入行）：红点+正在聆听+计时 · 取消
    │   波形 · 实时转写/「请说出你的问题…」
    ├ 输入行：[✎ 输入框]  [唯一主操作位]
    └ 脚注：状态相关操作提示（松开自动发送 · 上滑取消 / 文字需点击发送 …）
```

无键盘端（智慧屏、固件）省略输入框，主操作位与录音面板语义保留。

### 1.2 唯一主操作位状态表（核心语义，各端必须一致）

| 状态 | 主操作位 | 可点性 | 含义 |
|---|---|---|---|
| 空闲无草稿 | 按住说话（或「开始说话」，点按模式端） | 可按住/可点 | 未提交 |
| 录音中(hold) | 松开发送（上滑变「松开取消」） | 松开触发 | 未提交 |
| 录音中(tap/按键) | 结束说话 | 可点结束 | 未提交 |
| 识别中 | 正在识别 | 禁用 | 等最终转写 |
| 有文字草稿 | 发送（项目忙时「发送并排队」） | 可点 | 文字不自动提交 |
| 通用助手等待回复 | 等待回复 | 禁用忙碌 | HTTP 等待，不宣称可停任务 |
| 项目执行中 | 语音/发送并排队 | 可继续提问 | 入队不中断 |
| needs_confirmation | 请先处理上方动作 | 禁用 | 业务确认≠转写确认 |
| delivery_unknown | 送达待核对 | 禁用 | 不自动重发 |
| 无人声/失败 | 再说一次 / 文字输入 | 可用 | 未发送 |

### 1.3 录音协调（只提交一次）

- UI 层建立**独立录音尝试 ID**（不借用 `SpeechCapture.captureGeneration` 等内部清理代次）。
- 录音开始即锁定：attemptID + 目标快照 + 设备身份代次。
- 最终转写回调只允许「同 attemptID、同目标、未取消、未提交」进入统一提交方法 `submitRecognizedText`。
- 不用「写 draft 再 onChange 监听」触发发送；显式调用，防部分转写/重复 final/视图重建二次提交。
- 取消（上滑、系统中断、退后台、切目标、离页）：丢弃结果，不提交。
- 无人声/识别失败/时长过短：提示并可重说，不调用提问接口。

### 1.4 阅读区规则

- 连续正文；短回答不套大卡片；长文自然纵向滚动，**不限高、不缩字号**。
- 代码/Diff：等宽块、保留缩进、块内横滑、独立复制。
- 表格：表头完整，仅表格内横滑，不撑宽页面。
- 更新中：跟随最新；用户上滑阅读或选中文字时**不抢滚动**，显示「有新内容 · 回到最新」。
- 通用回复显示 `text`（非 `speech` 摘要）；项目回复显示真实 `result`；没有增量就显示等待，不伪造分段进度。

### 1.5 目标选择器

一个入口承载三类目标：通用助手（事项/用量，仅已授权范围）/ 已授权项目（catalog，显示 name · provider · host）/ 已绑定原会话（`source_key` 绑定，忙时排队）。录音开始锁定目标；pending/delivery_unknown 时禁止换目标与正文。不从界面提供项目授权入口。

### 1.6 相位文案表（统一术语）

`待命/正在聆听/正在识别/正在发送/等待回复/项目执行中/需要你确认/送达待核对/已排队/没有完成`。各端现有相位枚举（`VoicePhase`、`VoiceUi`、`A_*`、`V_*`）映射到同一套文案与语义，可保留自有枚举名。

### 1.7 视觉 token 映射

| Demo token | 值（深色） | 各端落点 |
|---|---|---|
| `--bg/--surface/--surface-2` | `#090f19 / #101a28 / #172335` | iOS `SurfaceTheme`、Android `DisplaySkin`、Linux `DisplaySkin`、固件 skin 表 |
| `--text/--secondary/--muted` | `#eef3fa / #bdc9da / #94a4b9` | 同上 |
| `--blue→--blue-deep` 主按钮 | `#437cff→#2661e8` | 主操作位唯一主色；录音态 `#b4494d`，取消态 `#84343e`，忙碌态 surface-3 |
| `--copper` | `#d99270` | Anyvia mark 短笔画（沿用 `anyvia-site/assets/anyvia-mark.svg` 几何） |
| 主操作位 | 212×70（小横屏 188×62） | 按端换算；保持「右下、最大、唯一」语义 |
| 正文 | 20px/1.85，三档 18/20/23 | 各端动态字号映射；iOS 用现有 `FontScale` |
| 阅读宽 | 900px | Pad 与横屏；小屏端减两侧留白而非整屏缩小 |

## 2. 阶段划分

```
阶段0 基线存档与规格（本轮可立即做，无风险）
阶段1 iOS / iPad 主目标（改动最大，独立验收）
阶段2 Android SMART_DISPLAY 对齐
阶段3 Linux GM800 智慧屏对齐
阶段4 Android 伴随端新增语音输入（新能力）
阶段5 HarmonyOS 新增语音输入（新能力）
阶段6 固件 Tab5 + AI Passport：文案对齐 + 项目模式扩展（新能力）
阶段7 明确不做的端
阶段8 跨端联合验收
```

依赖关系：阶段 1–6 互相独立，可并行；都依赖阶段 0 的规格。建议顺序：先做对齐类（1→2→3）吃透交互语义，再做新增类（4→5→6）——新增端全部复用 §0.2.1 的「转写 → 自动提交文本」路径与同一套 UI 规格。阶段 4 可与 2 共享 Android core 基建，适合相邻实施。

### 阶段 0 · 基线存档与规格

- [ ] 把 `Anyvia_Voice_Pad_Demo.html` 复制为 `web/design-demos/anyvia-voice-pad/index.html`（单文件、离线、不注入 sw.js 主入口；`web/design-demos/` 已有此用途先例）。不同步加载 `src/` 两套脚本。
- [ ] 本方案即「统一对齐规格」canonical；后续各端实施 Prompt 引用 §1。
- [ ] `git status` 核对当前工作分支未提交改动；各端实施前再核对一次，不覆盖在途工作。
- 验收：浏览器打开设计 Demo 可跑 20 场景；不进入生产路由与 service worker 缓存清单。

### 阶段 1 · iOS / iPad（主目标）

文件：`surfaces/mobile/apple/App/VoiceSheet.swift`（主体重写）、`SurfaceStore.swift`（增保留完整回复的读取）、按需 `FontScale.swift`/`SurfaceTheme.swift`；UITests 同步。

- [ ] 1.1 页结构：`NavigationStack` 保留，但主层改为「目标栏 + transcript + composer」三段式（§1.1）。删除 `voiceControl` 中央大按钮布局；`VoiceDestination.projects` 导航页由目标选择器取代（`voiceTaskKey` 入口仍直接绑定目标=原会话）。
- [ ] 1.2 目标选择器：新增 `VoiceTarget`（`.general` / `.project(id)` / `.session(id)`）；sheet 列出通用助手 + `agentRequest("catalog")` 的 projects/sessions + `voiceTaskKey` 绑定会话；显示 provider/host/revision 摘要；录音/提交中/确认中/送达未知时禁用。
- [ ] 1.3 Composer：左 `TextField(axis:.vertical)`，右唯一主操作位（§1.2 状态表）；`DragGesture` 实现按住-松开-上滑取消（阈值 ~65pt），另提供点按模式可访问性兜底；录音中输入行替换为录音面板（红点+计时+`liveTranscript`+取消）。
- [ ] 1.4 录音协调：新增 UI attemptID + targetSnapshot + identity epoch；`recognizer.finish()` 返回后显式 `submitRecognizedText`；取消/退后台/切目标/离页丢弃结果；**不写 draft 触发发送**。`SpeechCapture` 本体不动。
- [ ] 1.5 删除转写确认：去掉「听写后由你确认发送」与 `status="听写已结束，请确认文字"` 路径；最终转写成功即提交一次。保留 `needs_confirmation`（确认/取消按钮）与项目 `steer` 确认。
- [ ] 1.6 回复模型：`VoiceOutcome.text(String)` 丢弃 `items/speech/confirmation` 结构 → 新增（不改旧签名）`SurfaceStore.askReply(...) -> AssistantReply` 或扩展 outcome 携带完整对象；**先核对调用方**——`store.ask` 现仅 VoiceSheet 使用；Intents 走 `AssistantIntentRunner.ask`（已是 `AssistantReply`），不受影响。
- [ ] 1.7 阅读区：turns 列表渲染。用户气泡（右）+ 语音/文字来源标记；助手头像（`anyvia-mark` 几何）+ 名称 + 状态 tag。正文用安全 Markdown 渲染：现有 `Text` 不支持表格/代码横滑 → 新增轻量 block 渲染（段落/标题/列表/引用/代码块/表格），先转义、链接受限；表格与代码块各自 `ScrollView(.horizontal)`。可选择文字、跟随最新 vs 保留阅读位置 + 「回到最新」pill。
- [ ] 1.8 项目会话并入同页：target=project/session 时 transcript 渲染 `messages[]`（text/result/stateLabel）；队列条显示待派发数与「查看队列」；queued 项提供撤回/优先下一条/（授权且有待执行轮时）steer；`pending`/`delivery_unknown` 冻结语义与 `agentPendingKey/saveAgentRequest` 复用原逻辑。
- [ ] 1.9 操作行与朗读：完成回复下「朗读/停止朗读/复制/更多」；`stage.speakManual`/`stage.stop` 复用；不把朗读按钮画成停止任务。
- [ ] 1.10 测试标识映射（保留旧标识语义）:`voice-text`→输入框、`voice-mic`→主操作位、`voice-send`→发送态同位、`voice-cancel`→返回、`project-choice`→目标项、`project-question`→项目态输入框、`project-send`→项目发送态、`project-promote`、`project-pending-retained`；新增 `voice-primary-action` 表达当前语义。同步更新 `UITests/SurfaceUITests.swift`、`ProjectVoiceLiveUITests.swift` 断言（如「选择项目，核对文字后发送。」改为新文案）。
- [ ] 1.11 负例自查（编译+UI 测试+真机）：正常结束只提交一次；迟到 final 不重发；取消/无人声/识别失败/切身份/离页不发送；`audio.result` 路径（如后续接入网关音频）不叠加 `assistant.turn`；`project_id+workspace_revision` vs `session_id` 互斥；pending 重试复用原 ID 原内容；长文可读、代码/表格横滑、上滑不抢滚动；业务确认不自动批准。
- 验收：Xcode 编译、相关 UITest、iPad 真机（横竖屏/键盘/分屏/VoiceOver/动态字号）；不能跑的列为未验证，不用浏览器测试替代。

### 阶段 2 · Android SMART_DISPLAY

文件：`DisplayVoice.kt`、`ProjectVoicePane.kt`、（视觉）`DisplaySkin.kt`、`DisplayApp.kt` 接线；`SurfaceUiTest`/`ProjectVoiceLiveTest` 更新。

- [ ] 2.1 `ProjectVoicePane` 转写后自动提交：`transcribeProject` 返回 `recognized` 后不再填 `text` 等确认，直接走 `submit()` 同一路径（同 request_id 策略、pending 冻结、目标锁定一致）。保留无人声/失败回到可重说状态。
- [ ] 2.2 交互模型对齐：去掉「请核对文字后发送」中间态；文字输入可选保留（智慧屏无键盘场景下可省）。
- [ ] 2.3 主操作位：底部唯一主操作（§1.2 表），录音中「结束说话」红、识别中禁用；`VoicePill` 收敛为一个主操作 + 取消链接，不再并列多个同级按钮。
- [ ] 2.4 目标选择器：顶部「问 Anyvia / 问项目」两个 TextButton + 项目 OutlinedButton 列表 → 单选择器（dialog/下拉），数据源仍是 catalog projects/sessions/sourceKey 绑定；录音开始锁定。
- [ ] 2.5 阅读区：reply 从单 `Text(28sp)` 改连续 transcript（用户气泡+助手正文+状态 tag）；项目 `messages[]` 同渲染；长文滚动、代码/表格横滑（Compose `horizontalScroll`）；排队条 + 队列操作（撤回/优先/steer 确认弹窗）保留。
- [ ] 2.6 视觉 token：`DisplaySkin` 增加/对齐深蓝黑 palette 与主按钮样式；`VoiceWave` 保留作为录音面板波形。
- [ ] 2.7 负例：录音 <MIN_MS 不发送；取消/离页（DisposableEffect 已 cancel）不发送；`turnId` 代次匹配防迟到回包；项目 pending 重试复用原 body；`delivery_unknown` 冻结。
- 验收：Gradle 编译、`SurfaceUiTest`/`ProjectVoiceLiveTest`、SMART_DISPLAY 真机/模拟器按键（F11/CALL/VOICE_ASSIST 热键链路与 `DisplayHotkey` 不回归）。

### 阶段 3 · Linux 智慧屏（GM800）

文件：`src/app/main.cpp`（`draw_voice`/`hit_voice`/`finish_talk`）、`src/session/GatewaySession.{h,cpp}`（`VoiceUi`/`project_draft_`）、`tests/test_core.cpp` 等。

- [ ] 3.1 项目转写自动提交：`audio.result recognized` 分支目前置 `project_draft_=true`+「核对后发送」→ 改为直接走项目发送路径（复用现有 `send`/pending 逻辑）；`project_draft_` 状态可保留作内部标记但不再停靠用户确认。
- [ ] 3.2 主操作位与相位文案对齐 §1.2/§1.6：talk 按钮状态表（先选项目→按住/开始说话→结束说话→正在识别→等待→发送并排队）；`voice_phase_label` 文案统一。
- [ ] 3.3 布局对齐：overlay 内「问 Anyvia/问项目」pill 改单选择器语义；阅读区按 §1.4（转写/回复连续展示、长文滚动）；排队条表达。
- [ ] 3.4 视觉：`DisplaySkin` 对齐深蓝黑 palette；`draw_voice_wave` 保留；主按钮右下、唯一、最大。
- [ ] 3.5 负例：`VoiceRound` 的 generation/conversation/turn/audio 匹配不变；取消（`capture_.cancel`/`cancel_voice`）不发送；按键/触屏路径一致。
- 验收：`tests/` 现有用例 + 真机 LinuxFB（已知能力门未整体通过，单列未验证项）。

### 阶段 4 · Android 伴随端新增语音输入（SurfaceApp）

新文件 `CompanionVoicePane.kt`（可复用 `core` 模块的 `DisplayRecorder`/`VoiceMeter`/`AssistantTransport`）；`MainActivity`/`SurfaceApp` 接线。伴随端有键盘，是除 iPad 外最接近 Demo 完整布局的端。

- [ ] 4.1 语音链路：录音 `DisplayRecorder` → `client.transcribeProject(pcm, …)`（`agent-input.audio.begin` 转写）→ 文字。通用助手：`POST /v1/assistant/turns`——`SurfaceClient` 现有 `request()` 私有 helper/`agentRequest` 模式上加一个 `assistantTurn` HTTP 方法；项目：沿用 `agentRequest("requests")` 与 pending 持久化（SharedPreferences `anyvia-agent-input`，与 `ProjectVoicePane` 同一 key 规则）。
- [ ] 4.2 页面：按 §1.1 骨架做单页 `VoiceSheet` 式页面（非全屏 overlay）：目标选择器 + transcript 阅读区 + 底部 composer（输入框 + 唯一主操作位 + 录音面板）；`MainActivity` 已有 `micPermission` 申请管线，复用 `micCallback`。
- [ ] 4.3 交互：§1.2 主操作位状态表全量实现（按住说话/结束说话/正在识别/发送/等待回复/发送并排队/请先处理上方动作/送达待核对）；长按手势 + 上滑取消；转写成功自动提交一次（attemptID + 目标快照）。
- [ ] 4.4 回复模型：`assistant.reply` 完整对象渲染（text/items/confirmation），`needs_confirmation` 走 `assistantConfirm`；项目 `messages[]` 渲染与队列操作（撤回/优先/steer 确认）。
- [ ] 4.5 入口：使用量页加语音入口按钮（对齐 iOS `voice-fab` 语义）；导航返回确认未发送草稿。
- [ ] 4.6 负例：同 §3 表；录音权限拒绝显示可重试说明，不进入提交。
- 验收：Gradle 编译、新增 `SurfaceUiTest` 场景（mock 网关或 scenario fixture）、真机（手机+平板）。

### 阶段 5 · HarmonyOS 新增语音输入

文件：`entry/src/main/ets/pages/Index.ets`（新语音页或独立 page）、`model/SurfaceClient.ets`（新增方法）、`module.json5`（`ohos.permission.MICROPHONE`）。

- [ ] 5.1 采集：`@kit.AudioKit` `AudioCapturer` 采集 PCM 16kHz s16le mono；Ability 权限申请与拒绝态文案。
- [ ] 5.2 传输：`SurfaceClient.ets` 新增——WS 发送 `agent-input.audio.begin`/`audio.chunk`/`audio.end`/`audio.cancel`（`socket.send` 已有先例），解析 `audio.accepted`/`audio.result`（按 `audio_id` 代次匹配，丢弃迟到消息）；HTTP 侧 `request(path, post, data)` 已具备设备头，直接支持 `/v1/assistant/turns|confirmations` 与 `/v2/agent-input/*`——封装 `transcribe`/`assistantTurn`/`agentRequest` 薄方法。
- [ ] 5.3 页面：按 §1.1 骨架（ArkUI，复用 `fs()` 字号与 `ink/meta` 色板）：目标选择器 + transcript + 底部 composer；主操作位状态表全量；录音面板波形可用等宽条模拟（参考 `DisplayVoice` 波形语义，不追求像素级）。
- [ ] 5.4 项目模式：catalog 列表/原会话绑定、pending 持久化（Preferences 或 AppStorage）、队列轮询（2s 与 iOS/Android 一致）、actions（撤回/优先；steer 按 canSteer 授权显式提供）。
- [ ] 5.5 负例：同 §3 表；TLS 入口与主网关两路径均按 §0.2.1 走，不发助手模式 `audio.begin`。
- 验收：hvigor 构建、ohosTest、平板真机/模拟器。

### 阶段 6 · 固件 Tab5 + AI Passport：文案对齐 + 项目模式扩展

文件：`firmware/shared/octo_assistant/octo_assistant_client.{h,c}`、`firmware/tab5/main/octo_assistant_ui.c`（+`octo_network.c`）、`firmware/ai-passport/main/octo_ui.c`（+`passport_speech.c`）、按需共享 HTTP helper（`presentation_http_esp.c` 模式）。

- [ ] 6.1 相位文案统一为 §1.6 术语（`PHASE_TEXT`/`voice_render`：「正在聆听」「结束后识别并自动发送」等）；确认无「确认文字再发」残余文案；V_SHORT/too_short、silent、stt_busy 失败态保持「未发送」语义。
- [ ] 6.2 协议客户端扩展：`octo_assistant_client` 新增 `agent-input.audio.begin` 帧构造（复用现有手写帧拼装，不经 cJSON 分配）与 transcribeOnly 事件区分；`audio.result` 的文字进入项目提交路径而非助手回复路径。
- [ ] 6.3 HTTP 扩展：两端已有带 Bearer/`x-octo-device-id`/`Octoooo-Protocol-Version` 头的 `esp_http_client` 先例；新增 `GET /v2/agent-input/catalog`、`POST /v2/agent-input/requests`、`GET /v2/agent-input/queue`（Tab5 可加 `POST actions` 撤回）。响应解析有界：catalog 仅取前 N 项（Tab5 ≤8，Passport ≤4）与 name/id/revision/session 字段，超长截断为「更多项目请在其他端操作」。
- [ ] 6.4 Tab5 项目模式 UI：`octo_assistant_ui` 新增项目入口（相位屏内的模式切换）→ 项目选择列表 → 长按/按住说话 → 转写 → **自动提交**（新会话 `project_id+workspace_revision` / 续问 `session_id`）→ 队列/状态标签视图（queued/delivered/completed/delivery_unknown）；提供撤回键，优先/steer 可后置。pending 落 flash 持久化（现有 NVS/pending 机制复用或新增最小 key）。
- [ ] 6.5 Passport 项目模式 UI（强约束）：按键「上下选择项目 → 长按确定说话 → 自动提交」；状态仅显示相位标签（已排队/原生已接收/已完成/送达未知）；v1 不提供 promote/steer；catalog 仅显示短项目名。列表为空/无控制授权时如实显示「尚无项目提问授权」。
- [ ] 6.6 不新增：固件端不做文字输入、不做长文阅读（结果分页已有）；项目回复 `result` 按现有分页展示。
- 验收：`tests/firmware-voice-assistant.test.ts`、`tests/firmware/tab5-render`、shared client `client_check.c` 扩展用例；真机验证单列（Tab5 项目模式全链路、Passport 选择与提交）。

### 阶段 7 · 明确不做的端

- 不动：Apple Watch（系统 Siri 通道已覆盖）、Android Wear、GT3、Web 生产页（`presentation.js` 是播报/管理面）。
- `web/design-demos/anyvia-voice-pad/` 仅作设计验收材料，不进生产路由与 sw.js 缓存清单。

### 阶段 8 · 跨端联合验收

- [ ] 同一用例矩阵跑各端：自动发送一次、取消不发送、无人声不发送、项目忙排队、pending 复用原 ID、delivery_unknown 冻结、needs_confirmation 不自动批准、长文/代码/表格阅读。
- [ ] 相位文案一致性截图核对（每端 welcome/录音中/识别中/等待/回复/确认/排队/未知 8 态）。
- [ ] 回归：各端既有测试套件 + 仓库完整门禁（HEAD + `git-diff-v1` 指纹）。
- [ ] 更新 `docs/README.md` 入口表与本方案状态。

## 3. 全局负例清单（每端标注适用）

Android-D=智慧屏、Android-C=伴随端、Linux-D=GM800、Harmony=HarmonyOS。

| 负例 | iOS | Android-D | Android-C | HarmonyOS | Linux-D | 固件 |
|---|---|---|---|---|---|---|
| 录音正常结束只提交一次；迟到 final 不重发 | ✔ | ✔(turnId 代次) | ✔ | ✔(audio_id 代次) | ✔(VoiceRound) | ✔(audio_id 匹配) |
| 取消/上滑/退后台/离页不发送 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔(按键取消) |
| 无人声/silent/too_short 不发送 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| 本地 STT 自动提交不与网关音频轮次叠加 | ✔(若引入) | n/a(网关音频) | ✔(转写+HTTP 天然隔离) | ✔(同上) | n/a | n/a(通用) ✔(项目转写) |
| 项目新会话 project_id+revision / 续问 session_id 互斥 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔(阶段6 扩展后) |
| pending 重试复用原 request_id+原文 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔(Tab5 落 flash；Passport 内存级、断电按未送达显示) |
| delivery_unknown 冻结不自动重发 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔(Tab5)；Passport 仅如实显示 |
| needs_confirmation/steer 不自动批准 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔(V_CHOICE) |
| 长文/代码/表格阅读不截不缩 | ✔ | ✔ | ✔ | ✔ | ✔ | 受限(分页) |
| 切换目标不携带他项目历史 | ✔ | ✔ | ✔ | ✔ | ✔ | ✔(阶段6 扩展后) |
| 录音权限被拒不进入提交 | ✔ | ✔ | ✔ | ✔ | n/a(系统采集) | n/a(板级采集) |

## 4. 风险与注意

- iOS `SpeechCapture.finish()` 的 1500ms 收口与 `captureGeneration` 递增是内部清理语义，不当 UI 一致性条件（用独立 attemptID）。
- `SurfaceStore.ask` 目前仅 VoiceSheet 消费，扩模型安全；但 `DisplayMedia`/`SurfaceView` 的音频与入口生命周期需在当前分支继续核对（交付包未完整审阅）。
- Android/Linux/固件的「自动提交」差异本质不同：通用助手是网关侧自动轮次（协议已有），**要改的只有项目转写路径**；不要为统一而给通用助手重发 `assistant.turn`。新增端（伴随端/HarmonyOS/固件项目模式）按 §0.2.1 走转写→文本提交，天然无此叠加风险。
- 固件项目模式的规模假设：catalog 解析有界（Tab5 ≤8 / Passport ≤4 项），真实 catalog 更大时按「更多项目请在其他端操作」如实截断；Passport pending 持久化按内存级处理，断电重启按「送达状态未知」显示而非声称已发送。
- HarmonyOS 麦克风权限与 AudioCapturer 真机行为需在阶段 5 真机核验；模拟器采集能力有限时明确标未验证。
- Demo 的分段更新/图示/公式/附件是能力样例，非既有 API；生产端只按真实增量或队列快照渲染。
- 截图「停止」按钮、分段+下拉双选择、整页波形为已淘汰方案，不实施。

## 5. 实施与验收记录（2026-09-24 实施完毕，已由 4f62fc5 提交）

各阶段已实施，以下为真实证据与未验证项。

| 阶段 | 状态 | 证据 |
|---|---|---|
| 0 Demo 存档 | 完成 | `web/design-demos/anyvia-voice-pad/` 单文件自包含存档 |
| 1 iOS/iPad | 完成 | `App/VoiceSheet.swift` 重写（目标选择器+内联 transcript+composer 自动提交），新增 `App/VoiceBlocks.swift`；xcodegen+xcodebuild 通过；5 个 UITest 全过（iPad Pro M5 模拟器，112.8s） |
| 2 Android 智慧屏 | 完成 | `DisplayVoice.kt`/`ProjectVoicePane.kt`：单目标选择器、项目转写自动提交、相位文案对齐；`:app:compileDisplayDebugKotlin` 通过；androidTest 编译通过，`ProjectVoiceLiveTest` 导航已对齐新交互（opt-in，无设备未跑） |
| 3 Linux GM800 | 完成（真机中断） | `GatewaySession.cpp`/`main.cpp`：去 `project_draft_` 核对步、单目标选择器、自动提交；板上编译部署成功；evdev 注入走查验证聆听/静默检测/项目 chip 选中。设备后续掉线（Tailscale 不可达），队列态真机走查待恢复后补 |
| 4 Android 伴随端 | 完成 | 新增 `CompanionVoicePane.kt`（选择器+transcript+composer+按住说话+队列），`MainActivity` 加 Voice tab；两 flavor 编译通过 |
| 5 HarmonyOS | 完成（无真机） | `SurfaceClient.ets` 加 `transcribeAudio`/`assistantTurn`/`agentCatalog`/`agentQueue`/`agentPost`/`cancelVoice`+`audio.result` 路由；新增 `model/VoiceCapture.ets`（AudioCapturer 16kHz PCM16）；`module.json5` 声明麦克风权限；`Index.ets` 新增语音页；hvigor hap 构建通过 |
| 6 固件 | 完成 | 共享 `octo_assistant_client` 新增 `oac_begin_transcribe_turn`/`OAC_EVENT_TRANSCRIBED`（`client_check.c` 转写断言过，ASan/UBSan+Werror）；Tab5 项目模式全链路+13 态截图走查全过（见下）；AI Passport 项目模式+三键交互，`octoooo_ai_passport.bin` 0x2e2580 进 0x300000 分区（余 4%） |

固件证据细节：

- Tab5 真机（/dev/cu.usbmodem143101）：`octo shot assistant` 13/13 截图全收（`artifacts/tab5-screenshots/`）。其中 submitting→submit-failed 走的是真实 POST 路径，网关如实返回 403「项目提问需要设备 TLS 入口」并渲染重试态——证明转写→提交→失败→重试链路与错误透传真实可用，非静态 mock。目标切换、队列轮询、delivery_unknown、撤回按钮均已截图。pending 已落 NVS（重启可原 ID 重试），排队态提供 `POST /v2/agent-input/actions` 撤回键。
- AI Passport：本机未接实物，仅有编译/分区证据。`LOG_DEFAULT_LEVEL` 降为 WARN 才压进分区（INFO 日志字符串约 190KB），代价是调试期看不到 INFO 日志，已在 `firmware/ai-passport/README.md` 记录。
- 共享客户端测试：`firmware/shared/octo_assistant/tests/` 真网关集成用例全过。

未验证/受限项（2026-09-25 二轮真机后更新）：

- ~~GM800 队列态真机走查~~ **已完成**：串口/LAN（root@192.168.31.240）恢复后，借新增的 `ANYVIA_MIC_FILE` 馈送做了完整端到端——F11 开语音层→新选择器 chips→选 Octoooo 项目→真实 PCM 转写「帮我查看一下这个项目的最新任务进度，谢谢」→POST 202→「问题已保存，正在排队交给项目」→队列轮询「项目已接收(delivered)」→「未完成(failed)」。通用助手轮次同样真实走通（转写→回复渲染）。截图在 `artifacts/gm800-screenshots/`。馈送为 env 门控调试路径，走查后已还原服务。
- Android SMART_DISPLAY（TB350XC adb）：新选择器/相位 UI 渲染验证；真实麦克风录音→ASR→助手回复整条链路实机走通（收音到环境人声并完成回复）；项目目录在 HTTP 配对下如实显示「项目列表不可用」（agentRequest 要求 HTTPS 入口，LAN TLS 入口为自签仅转发 agent-input，智慧屏走 HTTP 属预期拒绝）。
- Android 伴随端（同机 companion 变体）：新「语音」tab 渲染验证（选择器/composer/按住说话提示）；走查暴露并已修复两个缺口——manifest 缺 `RECORD_AUDIO`、未配对时可触发录音冒裸「Check failed.」（已加 live 门控）。完整 E2E 需 HTTPS 配对（LAN 无受信证书），本机不可达，标记为环境受限。
- HarmonyOS（5KLBB25B07200565 hdc）：hap 已安装（org.octoooo.r6.harmony，已有配对记录 harmony-65595d82），但设备锁屏且黑屏，`aa start` 与注入手势均无法远程解锁，**需人工解锁后补走查**。
- AI Passport：USB 未枚举（预期 SN `<redacted-passport-serial>` 未出现，现有 usbmodem 口分别是 Tab5/GM800/Dell 声卡），编译证据保留，**需确认数据线/供电**。
- Passport pending 仅内存级（断电按送达未知如实显示，方案已允许）；
- Tab5 截图传输为 USB-JTAG 无流控，偶发单行丢失，脚本跨次补齐机制兜底。
