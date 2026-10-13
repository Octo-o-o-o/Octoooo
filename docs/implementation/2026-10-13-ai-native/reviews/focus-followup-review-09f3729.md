# Linux / Tab5 / Passport 复评：RED / INCOMPLETE

日期：2026-10-13。固定候选 `09f3729d295568e6790ad9cc7c70a114cad5bd4b`；比较旧审候选 `5597d3bca2e5246a587669137cbb78c6d0632df3`。本 fresh accept 会话没有参与实施；按 review 技能入口、正文及运行约定核对。产品源码全部通过 `git show 09f3729:<path>` / 固定提交 diff 读取，没有审浮动工作树，没有修改产品或提交。只新增本报告。

结论：旧 F2/F3/F4 的对应源码缺口已修复，F5 增加了有限编辑和无麦克风文字入口；F1 的常驻失败页恢复已改善，但退出再进仍无法核对原请求。新增结果展示尚未满足撤权与目标切换边界。本增量为 RED / INCOMPLETE；旧完整 P1–P6 的 RED / INCOMPLETE 继续保留，不能称三端或九端 GREEN。

## 实际覆盖与证据边界

- 读取固定 PLAN `docs/plan/2026-10-13-ai-native/PLAN.md`，旧 `focus-devices-review-5597d3b.md` 和 `full-plan-gap-accept.md`。后两份是现存独立评审材料，不在候选 Git 树内；作为历史问题清单，不作为当前源码。
- 核对 Linux main/GatewaySession/新增测试，两固件 UI/network/头文件，以及共享 assistant client 的断连事件条件、Passport focus_check。核查范围包括草稿显式发送、冻结目标、GET/404 门禁、结果分页/滚动、连续提问、长短按、断连/撤权、持久化路径。
- 已报告运行证据：Linux `2afb4dd` 原生完整测试 PASS；两固件 `09f3729` ESP 构建 PASS；Passport `09f3729` 实际 LVGL `focus_check` PASS。此会话查看了固定测试源及本地执行脚本，但没有重跑或独立核验远端原始日志/制品 hash，因此这些记为上游报告通过，不能升级为本审独立运行通过。
- `focus_check.c:1–50` 使用实际 UI/LVGL、替代 network 函数，覆盖选目标、字符编辑、UTF-8 删除、长按后的 click 抑制、单次显式发送、mock 失败/成功与分页及续问绑定。它未调用真实 agent HTTP、未覆盖退出未知态后重入、撤权迟到 HTTP、结果期间换目标。测试名称里的 original receipt 不能证明真实 GET/404 网络闭环。
- 本次没有运行硬件、SSH、刷机、录音、物理按键、网络故障注入或 isolated state-machine executable。下面发现是固定源码可达路径及替代路径证伪，不冒充真机复现。没有证据证明当前候选已安装在用户三台设备，更没有完整九端验收。

## 旧五项问题处置

| 旧项 | 当前核对 |
|---|---|
| F1 Passport 未知回执丢原请求 | **部分关闭，仍阻塞。** `octo_network.c:1397–1422` 防止 pending 时创建新请求，UI failed 从 network 同步 pending；retry 先 GET，仅 404 放开下一次同 ID POST。但失败页退出再进失去恢复入口，见 R1；断电后 ID 也没有持久恢复。 |
| F2 Tab5 未查回执直接 POST | **源码关闭。** `octo_network.c:1693–1715,1758–1769` 首次 retry 进入 GET，404 之外保持 pending；明确 404 后下一次明确 retry 才 POST。200 必须匹配原 ID、非空 session、已知 state，已有 session 还必须相等。真实超时/重连/404 端到端待验。 |
| F3 Tab5 首次目录请求早于 queue | **源码关闭。** `octo_network.c:1075` 在 auth.ok 补 `octo_network_agent_catalog()`，提供网络启动后恢复请求路径。冷启动/配对后实际 UI 仍待设备验收。 |
| F4 Tab5 续问带 project+session | **源码关闭。** `octo_assistant_ui.c:667–669` 优先已有 session，仅 session 为空才复制 project；成功返回写入 `s_project_session`。 |
| F5 Linux/Passport 草稿不可编辑 | **有限能力已实现。** Linux begin_text_draft/edit_voice_draft + 屏幕字符键、物理键和粘贴；Passport 短按打开文字输入、长按下编辑/删 UTF-8 尾字符、长按确定回核对，另一次短按明确发送。Passport 只能尾部追加 ASCII 字符/删除，不能直接输入任意中文；Linux 新屏幕键盘也只有 ASCII，但物理输入/粘贴可补充。不能把这些称完整中文输入法或跨端草稿交接。 |

## 阻塞发现

### R1 / P1 — Passport 退出未知回执页后，原请求核对入口不可达

触发：提交到达服务端但回执未知，`octo_ui_agent_failed` 在 `firmware/ai-passport/main/octo_ui.c:2206–2214` 将 `agent_pending_live` 同步为 true，显示 V_FAILED。用户按界面提供的长按上返回，`voice_exit` 的 `:1308–1314` 无条件将 phase 改为 V_READY，保留 pending。之后长按确定从普通页返回 VOICE（同文件 `page = VOICE; voice_key(key)` 分支），仍处于 V_READY。

后果：长按确定进入 `voice_begin`，在 `:1274` 因 pending 直接返回；短按写字入口 `:1358` 也要求 `!agent_pending_live`。唯一 retry 分支 `:1370–1373` 要求 V_FAILED，而轮询 `:1411` 只允许 V_QUEUED/V_PROJECT_REPLY。因此离开再进后既不能核对原请求也不能新提问。界面没有恢复 pending 的 open 初始化。

替代路径证伪：目录回调 `:2171–2190` 只更新目录，不恢复 V_FAILED 或触发 GET；上下换目标不清 pending；network `octo_voice_cancel()` 走助手取消而非 agent receipt。重启不是有效恢复：该端 request_id/text/pending 仅是 `octo_network.c:122–127` 的 static RAM 字段，提交处 `:1407–1414` 没有持久保存，重启会丢失原请求核对绑定。常驻失败页 retry 的 GET/404 修复是真实的，但不能覆盖这条日常返回路径。

### R2 / P1 — 两固件新项目正文没有加入撤权清理和迟到 HTTP 回调边界

触发 A（已显示结果/草稿）：项目转写后共享客户端进入 OAC_PHASE_DONE（`firmware/shared/octo_assistant/octo_assistant_client.c:362`）。断连处理 `:467–479` 只有 capturing/confirming/waiting 才发 FAILED，DONE 返回 false。Tab5 `octo_network.c:736–757,1417–1426` 清除活动/配额并调用该断连处理，没有清项目草稿、reply、目标或 s_project_session；Passport `octo_ui_invalidate_projection:1967–1983` 只清活动/配额/detail，没有清 voice_reply/transcript、项目目录或 voice_active_session，也没有退出 VOICE。故撤权/断连后，已显示的新草稿/项目结果可以继续留在屏幕及内存中。

触发 B（迟到回调）：两端 `agent_http_json`（Tab5 `octo_network.c:1540`；Passport `:1123`）只在函数入口检查 authenticated，随后同步 HTTP 可等待 15/12 秒。期间 WS 可执行授权失效清理。HTTP 返回后没有捕获/比对身份或 projection epoch，没有再次核对 authenticated；匹配原 ID 的迟到 202/200 仍进入 Tab5 `:1681–1684,1700–1707` / Passport `:1262–1264,1280–1285`，调用 UI done/state。UI 回调也只检查页面或锁，没有身份世代检查，可重新填充刚失效的页面/会话绑定。

后果是旧授权内容持续显示或在失效后重新显示，违反 PLAN 的身份/草稿边界与旧响应不串视图约束；本报告不声称服务端授权绕过。即使断连恰好触发 OAC_FAILED，迟到 POST 的 done 仍会重新推进到项目结果态，因此 FAILED 不是完整防护。

替代路径证伪：Tab5 已有 s_projection_epoch 用于其他投影 HTTP，但 agent_http_json 及它的 UI 发布未使用；Passport 的 action queue reset 只能清尚未取出的动作，不能取消在途 HTTP；speech cancel 只停播；服务器拒绝新请求不能撤回已返回/在途的旧正文。Linux 本次对照存在 personal_view_generation/epoch 检查与 clear_personal_view 清正文，未将相同问题泛化到 Linux。

### R3 / P2 — 切换接收方后，旧项目结果仍会显示成当前回应

Tab5：`firmware/tab5/main/octo_assistant_ui.c:290–295` 在 A_PROJECT_DONE 允许选择目标；`picker_select:245–260` 只改变目标/session/按钮标签，不清 s_reply、s_project_has_result，不停止轮询或改变 phase。网络仍按上一 request_id 查询；`queue_state:747–760` 只要求页面处于 A_PROJECT_DONE，将旧请求 result 写入当前大正文。旧结果已完成时无需任何网络竞争：选 B 后原 A 正文仍在 B 标签下面。原轮询未结束时，A 的新返回还会覆盖当前正文。

Passport：`octo_ui.c:1384–1388` 在 V_QUEUED 允许换目标；`voice_target_cycle:1109–1118` 虽清 reply/active_session，却不清原请求或停原 poll。`voice_tick:1411–1414` 继续轮询 A，`agent_state:2241–2250` 只凭 V_QUEUED/V_PROJECT_REPLY 显示 A result，而 `voice_note` 取已切成 B 的 voice_target_name。A 的 result 可以被标成 B 的“当前回应”。

替代路径证伪：network 的 request_id 匹配保护了 HTTP 回执不属于别的原请求，但这里需要的是“当前 UI 对象仍为该原请求”的绑定；两个 UI callback 都没有 request_id/session 参数可验证。下一次录音会正确冻结新目标，并不能补救此前旧结果的归属显示。没有推断这些路径必然向错误目标派发。

## 正文保护、持久化与其他未验

- Tab5 的 `agent_pending_save`（`firmware/tab5/main/octo_network.c:486–510`）直接将正文 `agent_txt`、request_id 和目标写 NVS，并忽略逐个 set/commit 错误；load `:512–533` 仅检查正文/ID 存在与目标互斥。候选默认分区没有 nvs_keys，sdkconfig.defaults 未显式启用 NVS/flash encryption。可确认产品源码没有应用层正文加密或身份世代绑定，**不能据此声称现场芯片一定未启用其他硬件保护**；现场加密配置、断电原子性、旧 pending 清理、换身份恢复尚无证据，不能给“正文安全持久化”通过。
- Passport pending 全为 RAM，未知请求跨重启无法恢复；Linux 新草稿和 pending 亦非完整加密 outbox。Linux 公共退出清正文并只保留 opaque receipt 是不同生命周期的明确处理，不能混同持久草稿完成。
- Linux 新增结果分页与清理路径按固定源码成立，begin_text_draft 要求唯一目标/项目 revision，edit 限 UTF-8 4000 字节；有明确 send，没有从编辑直接 dispatch。新增 Qt 测试验证编辑不发请求、公共清理后不能晚编辑，但没有完整故障注入 UI 往返。未测具体真机 IME、物理录音、长结果分页触摸与公共隐私长期状态。
- Passport long_keys 抑制 LONG 后 CLICK，focus_check 对同一长按尾随 click 不发送给出合成事件覆盖；仍需设备实际 press/release/click 顺序及短/长按误触验收。源代码有限 ASCII 编辑不是中文输入法验收。
- Tab5 新项目 result 显示真实 result 字段，布局允许滚动；物理键滚动分支只在 A_REPLY，而项目结果保持 A_PROJECT_DONE，项目长正文的键盘翻页未见实现。触摸滚动可作为现有可达路径，但不能宣称两种输入均已验证。
- PLAN 的授权收听、完整成果引用/版本、v3 精确授权、两份草稿交接、圆屏与其他设备、灰度/回退全部不在本增量已通过范围内。未刷机不等于安装完成，构建/模拟 UI 不等于真实网络或硬件闭环。

复评退出条件：先关闭 R1–R3 的可达路径，补固定候选的真实网络/身份失效/目标切换及重入测试证据；持久正文的保护模式应有明确产品决策和制品/现场证据。随后进行用户要求的目标设备验收。本文仅给发现与验收边界，不提供可直接执行的生产修改命令。
