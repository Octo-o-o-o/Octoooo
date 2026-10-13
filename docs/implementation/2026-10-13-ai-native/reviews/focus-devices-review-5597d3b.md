# Linux / Tab5 / Passport 增量独立验收：RED / INCOMPLETE

日期：2026-10-13。固定候选 `5597d3bca2e5246a587669137cbb78c6d0632df3`；比较基线 `11d5fe2`。开始及最后一次产品源码读取均核实 HEAD 为此候选、产品工作区无修改。写完报告后核查发现并行工作已修改两固件的 UI/network/voice.h 五个文件；HEAD 仍相同，本报告不验这些后续未提交修改。fresh 独立只读 accept；按 review skill 及其 prompt 阅读 PLAN、旧 full-plan-gap-accept.md，再逐路径核对源码及现有证据。只写本报告，没有修改产品、提交、SSH、操作硬件或重跑构建。

结论：当前增量不能 GREEN。项目/会话语音已新增显式草稿确认，这是实质进展；但 Passport 未知请求会丢失原请求绑定，Tab5 未知请求直接重发，Tab5 首次默认入口取不到授权目录。另有继续同一项目与草稿编辑缺口。旧完整 P1–P6 RED / INCOMPLETE 保留，本报告不重新验收完整方案、不作安装完成声明。

## 已核证据与边界

- 差异共 10 个文件，覆盖 Linux main/GatewaySession/测试、Tab5 assistant UI/默认入口、Passport UI/布局；固件网络层未在本次差异修改，但它是新增入口实际依赖的交互合同，纳入调用链核对。
- WSL `/tmp/anyvia-linux-focus-final-01.log` 记录 checkout `5597d3bc` 和 Linux Qt 构建；同名 JSON 为 `status: completed`、`exit_code: 0`、182.049 秒、日志 SHA256 `57212c9f957ba40b30029aed8d4f06ca87c830589b2862700331f483c1745c08`。日志包括 ReconnectTest 10 passed、SpeechOutputTest 10 passed、TtsTest 8 passed 及 motion handlers 通过。SpeechOutputTest 包含原请求/会话绑定拒绝与转写不自动发送测试。
- 实际查看 `test-results/ai-native-delivery/linux-focus-home.png`：1280×800 首页未选目标、大字、主要动作与公共待机入口可见，没有初始页明显裁切。它只证明离屏绘制状态，不能证明触摸、物理录音或长正文界面。
- Mac 两块固件编译退出 0 为委派上下文提供的证据，本审未在本地发现并核验完整原始构建日志/制品绑定，因此记为“已报告编译通过”，不升级为独立构建验证，更不等于刷写、真机或业务通过。
- 本次未运行隔离状态机测试；以下缺陷由固定源码的可达调用链与反证建立，不声称设备复现或权限绕过。

## 发现

### F1 / P1 — Passport 丢回执后会改用新 request_id，旧请求无法先核对

路径：新草稿短按确定在 `firmware/ai-passport/main/octo_ui.c:1311` 进入 V_SEND，调用网络 submit。网络若已送达服务端但响应丢失，`firmware/ai-passport/main/octo_network.c:1251` 调用 failed，`octo_ui.c:2164` 只改 V_FAILED。`agent_pending_live` 全文件仅初始化及赋 false（声明 :357、:1280、:2152），没有赋 true；所以 `:1326` 的同 ID 重试分支不可达，下一次长按确定实际走 `:1330` 的 voice_begin。用户按失败提示再说并确认时，网络 `octo_network.c:1381–1385` 覆盖正文并生成新的 UUID，旧 ID 被覆盖。

后果：先前请求可能已经执行，而设备以“没有完成/再说”引导新请求；重新说同一操作会成为第二个请求，不能由服务端“同 ID 幂等”消除。这违反原请求未知态保留及先核对合同。

替代路径证伪：存在 `agent_queue_poll` GET receipt，但 UI `octo_ui.c:1367` 只在 V_QUEUED 轮询，失败路径没有进入；网络确实保留 pending，但 UI 从未同步为 true；即便简单启用 retry，网络 `:1282` 仍直接 POST、没有先 404 门禁。建议统一 UI/网络 pending 状态，保留原 ID 与正文，在未知态先取得可靠回执，再决定是否允许同 ID 重试。

### F2 / P1 — Tab5 的未知提交仍直接重发，没有先 receipt/404 门禁

路径：`firmware/tab5/main/octo_network.c:1668–1678` 将响应丢失、网络错误及非 202 全部送到 project_failed；UI `octo_assistant_ui.c:737–742` 标 A_FAILED 和 pending，并在 `:525` 显示“重试提交”。点击后 `:648–652` 调用 agent_retry；网络 `octo_network.c:1741–1743` 将 RETRY 与首次 SUBMIT 合流，直接执行 POST。

后果：未知结果被呈现为失败并可直接重发，不符合“先查原 request receipt；仅明确 404 才允许同 ID 重试”。这是合同缺口，未将同 ID POST 本身夸大为必然重复执行。

替代路径证伪：网络确有 `agent_queue_poll` GET 原 ID，但 `octo_assistant_ui.c:726–733` 仅成功 202 后启动轮询；失败按钮不会调用它。重启恢复提示 `:605–608` 也只提供重试。建议让失败/超时成为 unknown，查询结果有效且绑定原 ID/目标后恢复状态；404 之外保持原请求不可重发。

### F3 / P1 — Tab5 新默认入口在网络队列创建前打开，首次授权目录请求必然丢弃

本轮新行 `firmware/tab5/main/octo_ui.c:4143` 在 octo_ui_start 内直接 open。`app_main.c:31` 调 UI start，直到 `:47` 才调 network_start；后者 `octo_network.c:2122` 才创建 s_action_queue。open 的 `octo_assistant_ui.c:601–603` 会请求新会话/状态/catalog，`octo_network.c:1789` 见 NULL 队列仅记录 not queued，丢弃请求。

后果：首次启动新首页没有任何项目/会话，选择器只有通用助手，无法完成新当前事项的录音草稿流程。恢复网络/成功认证不自动补 catalog。

替代路径证伪：auth.ok 在 `octo_network.c:1070–1073` 补请求分页和 assistant status，但没有 catalog；show_picker `octo_assistant_ui.c:266` 只读取本地数组。退出“更多功能”后再次进入会重新请求目录（s_catalog_loaded 仍 false），因此不是永久不可恢复，但正常首次进入路径失败。建议使新首页目录加载与网络就绪/认证生命周期衔接，并核验冷启动、配对后和断线恢复。

### F4 / P2 — Tab5 以项目创建会话成功后，直接继续提问会同时携带 project 与 session，提交被本地拒绝

首次明确选择项目，成功回执 `firmware/tab5/main/octo_assistant_ui.c:729` 将返回的会话写入 s_project_session，但不把 s_target 从项目选择迁移为会话。下一次点击继续录音，新增 `:666–667` 同时复制 s_project_session 并复制原项目到 s_record_project。确认草稿 `:642–644` 将两个非空目标一并传下；`firmware/tab5/main/octo_network.c:1824–1826` 因 has_project == has_session 拒绝为“提问目标无效”。

替代路径证伪：用户重新选一次项目会在 picker_select 清空 s_project_session，或明选会话可只带会话；但首页“继续”不会走选择器，故该替代不能让正常路径成立。此组合问题在旧自动提交调用链亦可发生，本轮新增冻结目标路径仍未解决。建议将当前对象明确定义为返回的会话，并保证提交目标互斥且显示与绑定一致。

### F5 / P2 — Linux / Passport 的“草稿”只能核对，不能编辑或走文字输入

PLAN 的“说”合同要求可编辑草稿并保留无语音路径。Linux `surfaces/linux/display/src/app/main.cpp:2783–2807` 仅绘制分页正文及取消/上一页/确认发送，`:3023–3030` 只有翻页/发送；GatewaySession `:744–751` 直接发送 transcript。Passport `octo_ui.c:1309–1321` 的草稿键只有翻页、最后页发送，长按上仅取消。两端均没有编辑入口。Tab5 新 textarea/keyboard 则确实实现了编辑。

后果：ASR 误字只能全部放弃重新录音，不能修正后明确发送；麦克风不可用时本入口没有文字替代。建议补适合设备的编辑/文本或可信接续路径；若本批只交付“只读核对”，须明确变更阶段合同，不称完成原可编辑草稿合同。

## 合同覆盖及未验

| 核对项 | 结论 |
|---|---|
| Linux 当前首页和旧功能可达 | 新 draw_focus、目标选择与更多功能存在；Qt 初始截图通过。物理键初始选择、目标选择/长结果/草稿各状态未实测。 |
| Linux 目标固定、显式发送 | 录音开始捕获目标 ID/revision/session；draft 独立确认；未见该新 focus 项目路径识别即派发。readonly 草稿不足见 F5。 |
| Linux 原请求 unknown | 保存 pending body/ID/session；网络未知保留；GET 明确 404 才启用同 ID retry；验证 ID/session/state；结果队列按原 ID 过滤。源码合同明显改善。新增单测只测局部方法，未覆盖完整网络超时→GET→404→重试 UI 往返。 |
| Linux 公共隐私 | return_to_public 取消采集、取消待返回音频，清结果/目标/草稿，世代检查丢晚到回调；仅留 opaque pending 标识，清正文与重试资格。全局 focus mute 与 SpeechOutput 负例有证据，无本机 TTS 旁路发现。隐藏/失焦、目标屏后台与长时间隐私行为未实测；源码没有本轮对应 window hide/focus 事件验证。 |
| Tab5 当前入口/冻结目标 | 新入口、颜色/大字和 textarea 存在；录音时拷贝目标，draft/busy 禁止触摸换目标/目录重排，转写需显式确认。冷启动见 F3，继续同项目见 F4，未知态见 F2。 |
| Passport 当前入口/按键 | 安全连接后进入 VOICE、先选目标；录音捕获项目/会话、草稿期间拒绝目录覆盖；释放只上传，V_DRAFT 只短按最终页确认才派发，长按上取消。未知态见 F1。 |
| Passport 240×320 布局 | 标题 y20、目标 y47、正文 y84..270、页脚 y279；正文按字形分页，源代码未发现普通草稿布局压页脚。无当前候选截图或真机长正文/长短按互斥回执，不能宣布实体验收通过。 |
| 授权听/成果与 v3 | 本轮未完成；Linux 明示待授权音频且静音可作为阶段限制。固件继续依赖已有授权 speech 管线，本审未发现新增 TTS 旁路，但未证明新当前对象主动收听、撤销/打断闭环。 |

退出边界：至少解决 F1–F3 与声明范围内 F4/F5，补固定候选的状态机/请求夹具和硬件交互证据后复评。编译通过和上述源代码部分通过不等于三台设备可用，更不覆盖圆屏及完整 P1–P6。本文建议仅描述问题及验收方向，不提供作者可直接执行的修改命令。
