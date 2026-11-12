# 按需主动发起型客户端：设计与实施

日期：2026-11-12。基线：`ac80fcf2`，开始时工作树干净。状态：软件候选已实现，完整门禁仍有失败，真机未验；本文不是完整验收或刷机许可。用户授权本轮通用设计、源码实现、隔离模拟测试与只读设备枚举，不授权刷机、账户解绑、权限扩大或新增外部服务。

## 1. 产品与架构决策

按需主动发起是 **Surface 的交互/连接策略**，不是新 DeviceRole，也不是另一套 Agent、任务或记忆。用户可以主动新建、续问、查询、翻页和标为已读；可选通知不是基础依赖。持续在线 DeviceSession/Monitor 保持原行为。

复用链路：已配对 Device 身份 → DeviceClient HTTP → 现有 AgentInputService → owner 已登记并授权的 Connector/原生会话。新请求使用 `project_id + workspace_revision`；续问使用原 `session_id`；原请求回执使用 `request_id`。网关现有 worker 在 Surface 离线后继续工作。弱回发 `reply.submit` / `POST /v1/replies` 仍只进 test-inbox，不能因语音或设备型号绕过授权。

Capability First：现有 Provider `input/output/always_on` 与 Device 的 form_factor/mobility/presentation_cap/auth_class 保持权威；本轮增加客户端本地的交互配置，不扩握手闭集、不修改认证等级、不在核心判断 M5Stack 型号。输入（文本/PCM）、输出（屏幕/墨水屏/音频）、页容量、短结果长度、缓存租期是客户端预算，不产生权限。供电、睡眠、按键/触摸与联网由板级适配器实现，未知能力不得宣告可用。

AI proposes / Policy decides / Human controls：查询助手可解释意图，但不能赋予权限；Agent 只能走已有精确 grant，危险确认交回已有强认证原端；录音先转写草稿，用户核对接收方与正文后发送；不增加口头批准执行路径。

## 2. 首版最小闭环与边界

- SDK 增加组合式按需控制器与显式项目新建入口，HTTP-only 日常操作；不自动连接、轮询、重试写入或订阅任务推送。
- 持久化只保存未决请求元数据：绑定标记、请求编号、精确目标及发送阶段，不保存 token、录音或正文。必须在发送前保存成功；响应丢失/重启只核对原回执，404 不证明未执行，不生成替代请求。没有离线执行队列；用户重新发起必须先解决原未知请求。
- 查询使用 r6 page-only：每次最多 16 项、用户主动下一页，核对固定快照元数据；不拉全部历史、不保存末页 delta cursor。缓存只保留当前页与获取时间；重新刷新用新快照处理更新/删除。此模式与完整副本 delta 模式不同，不能把一页当完整副本。
- 本地租约到期隐藏可见缓存，不联网；获取失败和无变化分开。本地换身份或检测到授权失效时立即清除可见内容，未决操作元数据保留隔离；离线时不能即时获知远端撤权，仅靠本地租约限制旧内容停留，下一次请求由服务端拒绝；墨水屏物理留图无法远程即时擦除，硬件适配要在休眠前明确选择遮挡或低敏摘要。
- Web Device 增加显式 `?experience=on-demand` 模式，作为可运行参考客户端/墨伴交互模拟器；复用已有配对身份，不改变默认 Device/Owner。初次配对仍走现有短时批准流程。参考 UI 不冒称固件。
- 已实现语音短时连接：日常不维持 WS，使用设备 TLS 已允许的 `agent-input.audio.begin`，而非放开普通 `audio.begin`。只上传有界 PCM 并得到草稿，结束立即断开；取消/超时不重试。真实麦克风、STT、扬声器与墨伴驱动独立验收。
- 小屏只展示确定性截取的短结果，不调用新的摘要云服务；长内容提示原 Agent 会话。TTS 继续受既有 Presentation 权限/静音/用户设置约束，首版不自动播报。

## 3. 跨设备与状态语义

统一 Activity ID 与 unread/read/dismissed 沿用现有实现。拉取、缓存、渲染不标 read；只有用户明确标为已读并收到服务端成功回执才更新账号级状态。HTTP-only page-only 不发送需要 WS session 的 `sync/received`，也不冒称 delivery ACK。

区分：本地草稿 → 正在发送 → 网关已接纳 → Connector 已接纳 → 已完成；发送超时为接纳未知，不是发送失败后可随意重建。设备收到/显示是本地呈现事实，用户已阅读是 Activity 共享事实，用户批准工具操作是另一权限域。

**已证缺口**：AgentInput 的 messages/receipt 按 device_id+identity 隔离。同项目授权允许另一设备列出同一会话并自行续问，但不允许直接读取第一设备的原回执。首版不松绑该边界，不把 Execution 域 share 接口挪作替代。跨屏显示“请到电脑中的原 Agent 会话查看”，不能显示“已发到电脑”。正式跨屏交付需要单独的、有目标端授权及版本绑定的引用/交付合同；本轮通过负例契约测试保留这个缺口，而不是伪造端到端成功。

## 4. 墨伴适配与交互

官方对应候选为 Xiaozhi Card Kit / K146；真机仅枚举到 COM7 的 Espressif USB JTAG/serial (`303A:1001`)，未打开串口，不能仅凭 VID/PID 确认板型。硬件与源码详见 [硬件证据](hardware.md)。

首屏一件事：Anyvia；右上电源/网络读数（无实测用未知）；当前项目/会话；短摘要；“上次获取时间 / 非实时”；底部主动作“发起 / 追问 / 查进展 / 待处理”。任务切换必须明确选择，草稿不跨任务错投。新请求先选已有授权项目，追问显示原会话。等待确认事项只列摘要并提示原端处理，不做拥挤聊天流。

墨水屏黑白、不用渐变阴影和循环动画；映射既有标题/正文/辅助文字角色，屏幕物理字号需真机确认。长内容分页或截短并明示；翻页不标已读。录音可低频显示真实采样音量、计时与停止控件，不伪造实时波形。局刷/全刷和残影阈值由驱动实测决定，不能直接沿用 LCD 100ms 刷新。休眠前静态“已离线 / 内容时间”，隐私模式改为遮挡页；完全没电或意外断电仍可能留图。

按键/触摸动作须先核对固件和硬件；不预设长按/双击可安全复用。底座/USB 模式也默认按需，可由用户选择较长显示租期；电池模式优先及时结束音频/网络后休眠。未取得电量采样时不画满电；插 USB 不等于正在充电。

## 5. 网络、认证、隐私与恢复

首版优先使用已允许的 Wi-Fi/HTTPS 设备入口。附送 SIM 是小智定向流量，不能作为 Anyvia 自有服务连通前提。没有新增中转云。保留现有配对、对象/项目 grant、token 撤销和凭据存储策略；参考客户端不获得 owner token。实际固件凭据需受保护 NVS/配对方案与丢失撤权验证，不能只因编译通过宣称安全存储。

完全断网休眠不保证即时推送。可选通知需要常驻连接、周期轮询或伴机中继，分别增加电耗/延迟/依赖；本轮不默认启用。唤醒、Wi-Fi 入网、TLS、STT、Agent 与墨水刷新分别计时；目前不报告响应或续航数字。墨水屏保留画面不等于整机零功耗。

原厂云复用、修改官方固件端点、独立 Anyvia 固件是不同路径。解绑原厂账号只可能影响原厂云路径，不是独立 Anyvia 的普遍前提。未经额外授权不刷机、不擦除/读出 Flash、不改变下载模式或启动配置。未来操作前须确认板型/Flash容量/加密与Secure Boot、受限私有备份、校验及可验证恢复；读 Flash 也可能需要 ROM 下载重启且含凭据，不能称无影响。详见硬件文档的恢复前置。

## 6. 实施与验收计划

1. SDK：项目新建、按需状态机、有限分页缓存、明确读态、未知提交恢复；单测含迟到/并发/撤权/过期。
2. 参考 UI：独立按需模式、草稿/目标切换/短结果/缓存标签/隐私清屏；中文与小屏几何测试。
3. 音频：短连接专用草稿协议与合成 PCM/STT 契约；真实语音单列。
4. 集成：隔离真实 Gateway + 合成 Codex 对端验证后台继续、查询/追问、同 ID 去重和跨设备 Activity 收敛。不是实付模型/真实 Agent 联调。
5. 共享 SDK 改动运行完整适用检查与外部消费者检查；失败逐项记录，不放宽门禁。独立上下文审查代码与安全边界。
6. 真机验收停在枚举；后续需要重启/刷机或权限变更的步骤单独确认。所有代码/构建/模拟/真机/真实服务结果分别登记。

## 7. 开始时环境证据

- 2026-11-12：基线干净，HEAD ac80fcf2；旧 AGENTS.local.md 中未提交数量和红项仅为10-22历史。
- COM7：USB JTAG/serial，VID303A/PID1001；COM4 是另一 VID413C/PID8204 接口，不把它当墨伴。未开串口、未读固件版本。
- `python3 scripts/r6-isolated.py pnpm gate`：Windows PowerShell 5.1 默认脚本策略阻断，测试未开始；未改策略。
- 直接固定 Node22/pnpm 入口运行 gate：嵌套命令找不到 pnpm，测试未开始。pnpm自动进行已有依赖/供应链检查，无源码变化；网络告警不冒称产品失败。
- 项目 IPC 修复运行时二进制 SHA256 与 runtime-sources.json 的声明一致。后续使用仅本轮进程 PATH 的已有工具入口；不安装陌生工具，不修改全局环境。

## 8. 已实现源码与复现入口

通用策略定稿见 [按需客户端](../../profiles/on-demand-clients.md)。实现不修改Gateway路由/角色或现有弱回发权限，不引入第二个任务库。

| 范围 | 权威文件 | 本轮变化 |
|---|---|---|
| SDK HTTP | [client.ts](../../../packages/client/src/client.ts) | 项目/会话互斥提交目标、回执正文/会话绑定；项目回执额外核对目录；统一身份/授权失效通知 |
| 本地按需策略 | [on-demand.ts](../../../packages/client/src/on-demand.ts) | HTTP-only显式操作；一页16项；单视图60秒租约；完整metadata CAS；未知只查询原ID |
| 短时语音 | [on-demand-audio.ts](../../../packages/client/src/on-demand-audio.ts) | 有界PCM、专用项目草稿协议、识别后断开、撤权联动；无任务提交/重连 |
| Web入口/界面 | [main.tsx](../../../apps/web/src/device/main.tsx)、[on-demand.tsx](../../../apps/web/src/device/on-demand.tsx) | 显式opt-in；不构造持续DeviceSession；四意图、176×264预览、全文确认、隐私/hidden清屏 |
| 本地journal | [on-demand-journal.ts](../../../apps/web/src/device/on-demand-journal.ts) | IndexedDB同事务CAS；binding为gateway/id/token的SHA256摘要；版本单调；无新正文或token持久化 |
| 显示/录音复用 | [on-demand.css](../../../apps/web/src/device/on-demand.css)、[microphone.tsx](../../../apps/web/src/shared/microphone.tsx)、[中文文案](../../../apps/web/src/shared/messages.zh-CN.ts) | 既有设计tokens与真实采样控件；适配只需transcribe方法；全尺寸44px控件，墨伴预览无假按钮 |
| 测试 | [SDK](../../../tests/on-demand-client.test.ts)、[音频](../../../tests/on-demand-audio.test.ts)、[浏览器](../../../tests/on-demand-ui.test.ts)、[包消费者](../../../scripts/test-workspace-packages.ts) | 隔离真实网关/合成Agent、PCM/STT，浏览器真实IDB与离仓安装包导出验证；不能替代真实服务 |

源码审查先发现并修正：身份在journal await期间变化导致旧意图错用新凭据、同ID晚回执覆盖新未知状态、project ACK目标关联不足、未知提示被普通idle覆盖、挂起后timer未执行仍使用过期投影、邻页重复、调用方可变target、音频取消吞掉撤权错误、当前目标混显上次任务结果。第二轮显示策略统一为“每次成功响应替换旧投影并新建租约”，避免旧页面续期，也避免显式刷新后只剩一秒显示期。修复是否通过以测试日志为准，独立代码审查不算运行证据。

### 运行前提

- 使用仓库锁定Node22/pnpm，先构建；不要把PATH的Node24误用为项目运行时。无需新增服务或安装工具才能阅读源码。
- Web访问你已部署的Device产品URL，添加 `?experience=on-demand`（已有query则用`&experience=on-demand`）。本轮仅构建与隔离测试，**没有部署或启动日用网关**。
- 浏览器先在原Device模式完成既有配对；本模式不会自动发起配对，也不读取owner token。项目须已有owner授权。没grant显示空目录，不帮用户扩权。
- 打开页面只读本地身份和journal，点击“读取已授权目录”才联网。选择项目/会话，填写或录音得到草稿，核对全文和接收方，勾选确认再发送。
- 看进度必须点击；隐私/休眠或隐藏页面只清显示和取消在途请求，不取消后台Agent任务。需要恢复就点击“只查询原请求回执”；404保持未知。
- IndexedDB不可用时不允许发送。清理站点数据可能丢失恢复定位，不应作为处理未知任务的方法。此首版没有安全删除journal/用户强行放弃原请求的功能。
- 关闭本模式只需回到原Device入口（删除experience参数）；不撤销或重放现有请求。回退源代码也不能靠删除journal清除服务端未知状态。

### 测试命令

```sh
pnpm gate:full
pnpm test:workspace-packages
pnpm test tests/on-demand-client.test.ts tests/on-demand-audio.test.ts tests/device-client.test.ts tests/device-session.test.ts
pnpm test:browser tests/on-demand-ui.test.ts
# 其他引擎须已在本机具备，注册不代表已执行
pnpm exec vitest run --config vitest.browser.config.ts tests/on-demand-ui.test.ts
```

本机因原隔离脚本受Windows PowerShell5.1执行策略阻断，使用本轮artifact目录中的pnpm.cmd入口与已校验的项目IPC运行时，**仅设置启动测试进程的PATH**，并清除继承的OCTO_*/DOTENV_*/NODE_OPTIONS/ANYVIA_HOME；未修改系统执行策略或全局PATH。浏览器使用现有LOCALAPPDATA/ms-playwright。所有服务测试使用临时目录、随机本机端口与合成凭据；未读真实配置、未使用真实账户/Agent或新增云转发。

执行结果、失败归因与日志见 [验证记录](validation.md)，独立审查与修复见 [合并前审查](review.md)。最终串行Node全仓3992通过/91失败/31跳过，按需与相关六文件79项全部通过；Chromium全集222项通过（含按需10项），仓库外消费者9阶段与离仓交付通过，最终静态检查通过。完整门禁、native与独立架构包仍有红项。2026-11-13 owner明确允许保留这些FAIL/NOT_RUN、作为软件候选合入main，不是发布或真机验收。
