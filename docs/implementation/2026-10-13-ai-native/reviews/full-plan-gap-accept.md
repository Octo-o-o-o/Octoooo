# 完整方案独立只读验收：RED / INCOMPLETE

日期：2026-10-13。固定源码候选：`2f7540d33bd91c21b16aec4109178a6890d0cd86`。范围：`docs/plan/2026-10-13-ai-native/PLAN.md` 的 P1–P6，以及用户要求的 Linux 智慧屏、Tab5、微雪 1.75C、AI Passport 新版本安装配对和完整界面/功能。实施上下文未参与本次判断；按 review skill 做源码及现存回执核对，不改产品，不操作硬件，不重跑全量门禁。

**结论：不能按“完整 AI Native 新版本已完成并安装”验收。** P1 有较完整的实现和浏览器夹具证据；P2/P3/P4/P5/P6 均存在功能或验收缺口。四台硬件没有一台具备本候选完整的“录音→转写核对→明确发送→原请求结果→授权收听→取消/离线→新 UI”闭环证据。Linux、Tab5、Passport 的当前项目语音路径还在识别后自动提交，直接不满足完整方案的明确发送合同。

本报告中的 RED 是已确认的功能合同不符合；INCOMPLETE 是未实现或未验收。**没有把这些功能缺口直接定性为权限绕过等安全漏洞。** 未测试项不算通过，旧实现存在某项能力也不等于新体验完成。

## 覆盖及证据边界

- 开始及完成源码读取时均核实 HEAD 为固定候选。写完报告后再次检查，其他工作已将 HEAD 推进至 `08bb72cd68ebfe57d55047413236ca5786d10cb4`，变化为 Linux main/GatewaySession/测试四文件；本报告不验该后续候选，本文行号/结论均针对原固定候选 `2f7540d3`。相对基线 `fca2ac36` 的原候选差异中，Tab5/Passport 产品源码没有变化；Tab5 仅抓屏工具变化。没有圆屏生产适配源码被纳入本次差异。
- 读取 PLAN 全文、相关 Web/Owner、Linux、Apple/Android、桌面与两套固件源码。DELIVERY.md 仅当索引，未把其中自述当作通过依据。结束时发现该文件由其他工作出现未提交修改，本报告不依赖该修改。
- `docs/implementation/2026-10-13-ai-native/browser-results-current.json` 记录 24 项 Chromium 155 React/音频夹具通过；它自身明确没有 live Agent/ASR/hardware 证明。本次未复跑，不把它提升为硬件实测。
- `test-results/ai-native-delivery/gm800-public-result.json` 的候选是 `23e370e`，证明公共页渲染、采样未打开录音设备及原服务恢复，不证明当前完整产品已安装。目录中的 `gm800-installed.png` 单帧也不能证明闭环。
- `device-install-20261013/*-layout.log` 是分区读取/设备识别记录，不能充当 app 写入、读回 hash、配对与业务验收回执。`COM8-recheck.log` 是旧 Passport 心跳；`small-device-recheck.json` 的 COM7 `roundReady:false`、被动读取 0 字节，不构成圆屏协议通过。

## P1–P6 覆盖矩阵

| 阶段/验收目标 | 实际代码覆盖 | 缺口与判定 |
|---|---|---|
| P1 Device 当前首页；目标、草稿、原请求、录音取消、静音、旧页可达 | `apps/web/src/device/device.tsx:29,35,82,84` 通过开关进入 now，now 不挂载 DevicePresentation。`tasks.tsx:32,62,87,99,102,105` 有空目标、原 ID 核对、分会话草稿、收听待接入、明确发送。`shared/microphone.tsx:27,34,47` 有取消和转写。上述 24 项夹具覆盖主要交互。 | P1 实现和夹具有据；不证明真实节点、ASR 和硬件。按本次只读范围不重新宣布全部门禁 GREEN。收听待接入是 P1 合同允许的状态。 |
| P2 统一个人入口、FocusContext/CapabilityProjection、v3 精确事项/连接/模型/预算授权、加密 outbox、身份与草稿边界 | `owner/personal-focus.tsx:21–27` 读取 vault/cases 并核对 lifetime；`:33–39` 只有过滤、选择及跳转。原生既有精确输入路径仍在 Apple `SurfaceView.swift:440–455` / Android `MainActivity.kt:394`。 | **未完成。** Web 新个人首页本质上是只读事项选择与旧页跳转；没有在当前事项上下文中提供新的 v3 说/写→精确授权→派发闭环。检索生产范围未找到 FocusContext/CapabilityProjection 抽象；名称缺失本身不是问题，实际跨入口统一状态/草稿交接也未见本候选完成证据。既有 native client 不能替代 Web 适配。 |
| P3 对象画布、固定版本、引用反馈、授权音频/字幕段位、可见对象语言检索、真实 Agent 样本 | `owner/personal-artifact-compare.tsx:14–25,29–35` 实现显式双版本、字节校验与每版 ≤1 MiB 文本并排；已有成果页可继续进入。`personal-focus.tsx:32` 仅本地已读原话 substring 过滤。 | **未完成。** 新当前对象与成果/简报上下文未贯通；固定文本比较是局部交付，不能当完整画布/引用反馈/音频段位交付。`device/tasks.tsx:99` 明确音频未接入。未取得真实 Agent 产物→授权播放→撤租约/打断→字幕/段位接续证据。 |
| P4 手机/平板 Apple、Android、HarmonyOS 原生与实体交互 | Apple `SurfaceView.swift:191–243` 增可选 focus 首页，`:432–455` 复用草稿和显式提交。Android `MainActivity.kt:160,229–248,372–452` 同样可选入口并复用 PersonalInputPane、本机语音草稿。 | **部分实现 / 实体验收 INCOMPLETE。** 不是从零缺少输入能力，但新当前成果/授权收听连续体验未齐。横竖/窄分屏、键盘/锁屏/来电/耳机/权限拒绝、实际 ASR 未在本轮核验。HarmonyOS 未见本候选新界面改动或 unsigned 交互验证。手机、平板实测延期应单列，不能计通过。 |
| P5 桌面热键、小窗、Watch、Tab5、Passport、圆屏新能力 | Windows `OwnerPanel.cs:12,53`、macOS `OwnerPanel.swift:54,72,198` 有 focus owner 小窗和失焦关闭；复用 P2 尚未完成的页面。两套固件仍原有多页/语音助手。 | **未完成。** 桌面原生交互/音频冲突尚未验；Watch/GT3 未见新体验实现差异。Tab5、Passport、圆屏具体缺口见下表。不得增加 Watch 派发/批准权限来补功能。 |
| P6 Linux 公共隐私、新当前意图界面、能力开关、回退、目标屏验收和发布 | `surfaces/linux/display/src/app/main.cpp:337–344` 开关和静音；`:554–583` 清理/退出与进入；`:432–468` 公共页后复用旧绘制；`:582` 直接进入旧 Inbox。 | **未完成且存在明确合同不符合。** 公共 curtain 是已实现子功能；个人模式仍旧页面/自动提交语音，收听全禁用。目标 Linux 触摸、实体键、录音、断线重连、长期隐私、旧客户端回归和 UI-only 回退未形成当前候选完整证据。安装局部隐私功能不能退出 P6。 |

## 四台物理设备闭环矩阵

符号：有 = 源码存在相关旧能力，未代表真机验收；缺 = 确认新合同缺口；未验 = 本次无完整物理证据。

| 设备 | 新 UI / 当前对象 | 录音→转写核对→明确发送 | 结果/原请求未知态 | 授权播放 | 取消/离线 | 安装配对/物理证据与结论 |
|---|---|---|---|---|---|---|
| Linux 智慧屏 GM800 | 仅新公共页；进入后 `main.cpp:582` 为旧 Inbox，`:468` 旧 draw_page | 录音有；**缺核对和明确发送**：`GatewaySession.cpp:434–438` 识别后直接 submit_project；`:700` 明示自动提交。`main.cpp:2763` UI 亦告知自动处理 | `GatewaySession.cpp:871` 在提交局部创建 UUID；`:892–896` 网络不确定显示 VoiceUi::Failed；未见保存原 payload/receipt 核对入口。不能照 P1 规则处理未知 | `main.cpp:343–344` focus 全局 mute；未提供主动且有许可的播放入口。禁播可满足隐私子目标，不能满足完整“听后接续” | `main.cpp:554–572` 公共退出有取消清理；`:2839` 语音取消。实际按键、离线未知态与重连未验 | 有旧候选公共页运行回执，无完整闭环回执。**RED / INCOMPLETE** |
| ESP32 Tab5 | 多页/时钟/用量/助手仍旧 UI；固件产品无本候选改动 | 存在旧回复草稿编辑再发送路径 `octo_ui.c:2412–2443`、网络 `octo_network.c:1881–1892` submit:false；**但项目/会话任务入口不同**，`octo_assistant_ui.c:750–771` 识别后自动 agent_submit。前者不能替代后者 | `octo_assistant_ui.c:763–770` 有保留原请求 ID 的设计；完整新请求绑定当前对象/结果与错误恢复未验 | `octo_speech.c:218–223` 有旧 bootstrap / pull_play_job，不能证明新当前对象的明确收听入口与完整租约场景通过 | 有旧取消/失败状态；录音上限、RAM、断网及恢复实测未验新候选 | COM5 抓屏/诊断证明板上可运行，不证明新 UI；分区读取非安装。**RED / INCOMPLETE** |
| AI Passport | 仍旧单列多页/按住语音；没有本候选的新对象接续 UI | `octo_ui.c:1200,1238` 松开即发送；`:2050–2060` 识别立即 octo_voice_agent_submit；**缺核对与独立确认发送**。既有 assistant.confirm 是执行确认，不等于转写草稿确认 | 旧排队/状态显示存在（`:1193,2128,2141`）；固定原 ID、精确目标、unknown 核对的新合同闭环未验 | `passport_speech.c:88,120` 有旧授权拉取/调度；新 UI 主动收听及撤销/停止行为未验 | `octo_ui.c:1116` 连接前置判断、`:1272–1284` 取消、`:1329` 超时；三键长短按互斥/离线“不误报发送”物理验收未完成 | COM8 心跳只说明旧固件存活及当时 heap；分区读取不是新固件容量、刷入和配对。**RED / INCOMPLETE** |
| 微雪 1.75C | 固定候选未纳入对应生产适配。归档恢复源码位于 test-results，不属于本候选产品交付 | 新协议、录音链路、核对、明确发送均未验 | 未验 | 未验 | 圆内可点区、实体键/长标题分页、取消/离线未验 | COM7 设备识别和分区读取不等于旧协议握手/新版本运行。恢复 A/B 源码 hash 不证明选定适配、构建安装成功。**INCOMPLETE** |

## 优先实施阻塞项（功能，不是安全漏洞结论）

1. **P1 优先级：先冻结并实现四端一致的当前对象/目标与输入状态机。** Linux `GatewaySession.cpp:438`、Tab5 `octo_assistant_ui.c:768`、Passport `octo_ui.c:2056` 都在识别事件处理函数中直接提交，用户无法核对错误转写。必须分离 capturing / transcribing / editable draft / explicitly sending / unknown / receipt，并显示精确目标；不要把旧助手执行确认框当作转写核对。Tab5 已有回复页草稿模式可参考，但必须接入项目/会话输入的真实路径。
2. **P1 优先级：完成 P2 的真实统一个人入口。** `personal-focus.tsx:37–39` 目前是事项与旧页导航；桌面 `OwnerPanel.cs:12` 又直接承载此页。先补精确事项/连接/模型/预算许可、加密草稿、身份/会话切换及双草稿交接，再让四端复用明确能力投影。否则换首页标题无法获得完整个人 Agent 体验。
3. **P1 优先级：Linux 新 UI 与未知请求恢复同时完成。** `main.cpp:582` 的 Inbox 后仍旧页面；`GatewaySession.cpp:871,892–896` 没有 Web P1 那样的原请求 receipt 处理。应有新的当前意图主视图、大字结果、明确录音/发送、其他功能入口和 unknown 核对。不能把 curtain 安装成功作为完整新界面成功。
4. **P1 优先级：四端接入 P3 授权简报/成果合同。** 当前 Linux 用全局 mute、Web 用“收听待接入”，小屏用旧语音播放管线。应绑定 object/revision/source/ref 及授权音频，明确点击播放、无音频显示字幕、新录音/隐藏/离开/换对象停播、撤销租约验证；不得加本机 TTS 旁路来绕过授权缺口。
5. **P1 优先级：圆屏选定可构建源码并纳入候选，Tab5/Passport 实施本次新 UI 后再构建安装。** 圆屏恢复 A/B 是取证/准备工作，不是方案实施；三台设备的现有容量/分区信息应当作为后续构建和保留 cardid 边界依据。每台交付须记录源码 commit、固件 hash、写入读回、配对状态、屏幕/按键与真实一次请求；不要把 serial 活跃、旧固件截图、分区读取算安装完成。
6. **P2 优先级：补齐跨平台与门禁未验项。** P4 原生完整交互、HarmonyOS unsigned 验证、Watch 受限回应/手机接续、桌面失焦音频冲突、四硬件 RAM/断线/重连及回退。未运行/失败/豁免分别列明；当前本地总门禁的遗留失败也不能由局部验收抹除。

## 合理替代路径核对

- 旧 Tab5 回复编辑页确有转写草稿及显式发送，所以不是“所有 Tab5 语音都自动派发”；问题限定为新产品应承载的项目/会话任务入口。
- Apple/Android 已有原生精确授权和草稿流程，不能说 P4 完全没做；缺口在整套新体验和设备验收，且不替 Web 的 P2 缺口。
- 旧 firmware presentation 拉取带授权管线，不据此声称绕过租约；现有代码能力不等同于新当前对象主动收听交付。
- Linux 公共 curtain 的隐私功能有实质价值，且当前源码的清理/静音存在；它确实只是 P6 子目标。自动提交属于旧路径在新入口仍沿用而违反完整交互合同，不代表本轮新引入底层安全漏洞。
- 圆屏归档源码位于本地且有恢复索引，但未进入固定候选、未完成本候选协议适配与设备握手；不能据“源码已找回”判断功能通过。

**退出条件：** 以上阻塞实现于新的固定候选，再提供四设备逐项闭环运行证据及 P1–P6 required 验收。可明确交付阶段性能力，但不能对当前候选作完整方案 GREEN 或完整安装完成声明。
