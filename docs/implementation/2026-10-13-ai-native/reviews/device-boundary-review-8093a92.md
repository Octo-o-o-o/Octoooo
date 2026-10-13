# Device boundary 增量验收：RED / INCOMPLETE

日期：2026-10-13。固定候选 `8093a92c95a429bac0f15f184720a696ef76fb9f`。本 fresh 只读 reviewer 未参与实施；产品代码均通过 `git show 8093a92:<path>` 和固定 `09f3729..8093a92` diff 核对，没有审随后 HEAD `0cf1e8b` 的产品改动，没有修改产品或进行远程写操作。只新增此完整原稿。

范围仅为 `focus-followup-review-09f3729.md` 的 R1/R2/R3 及新首页自动语音静音、保留授权门禁。旧报告位于磁盘、不在候选 Git 树内，仅作为验收清单。按 review SKILL.md、review 正文和 V4 运行约定读取；doctor 返回 runtime_ready=true。显式 Windows 候选保持为 Windows Git 对象，没有将其自动映射为 WSL checkout。

结论：R1 指定的“先收到 unknown，再退出重入”主路径已修复；R2 增加了实际 UI 清理和覆盖在途 agent HTTP 的 generation/锁保护；R3 一般顺序操作的旧结果解绑已改善。但 Passport unknown 页仍存在按方向键后丢失当前重试入口的 P2 残余，见 D1。不能给本增量无条件 GREEN；真实网络竞争与物理设备验收仍 INCOMPLETE，也不能据此给整个 PLAN 绿色。

## 已核对的源码路径

| 项目 | 当前候选判断与证据 |
| --- | --- |
| R1 原指定退出重入 | `firmware/ai-passport/main/octo_ui.c:1314–1318` 的 voice_exit 现在依据 agent_pending_live 保留 V_FAILED。重新进入 VOICE 后长按确定走 `:1377–1379` retry；`octo_network.c:1323–1325` 先走 GET，明确 404 放开的下一次 retry 才 POST。原 ID/text 留在网络 RAM，不因关闭页重新生成。主路径源码关闭；方向键残余见 D1。 |
| R2 断连/撤权清理 | Passport network `:385–397` 在 projection mutex 内递增 epoch、清认证、停止共享助手、reset 队列并调用 UI invalidate。UI `:1973–2000` 清目录、目标、冻结目标、会话、reply/transcript，停止轮询，并保留未知回执的恢复状态。Tab5 network `:738–769` 的 disconnected 分支调用新增 assistant UI invalidate；UI `:755–768` 清目标、目录、冻结接收方、会话及三块正文并停止轮询。核对两端 WS disconnect/closed/error 和 authorization_changed/device_revoked/auth_failed 都进入相应失效路径。 |
| R2 迟到 agent HTTP | 两端 catalog、submit、poll 捕获 atomic agent epoch，在 HTTP 完成后持 projection mutex 复核 epoch 和 authenticated，并在同一临界区调用 UI。Tab5 withdraw 同样处理。故旧 HTTP 在失效先持锁时被拒绝；HTTP 先持锁时可先发布，但随后失效获取同一锁并清理，避免原“先清理再被旧 HTTP 填回”窗口。代码没有因拿到任意 200/202 就跳过原 request/session receipt 匹配。 |
| R3 切换目标 | Tab5 `octo_assistant_ui.c:247–264` 拒绝 pending 时切换，停止 timer、清 reply、切 A_READY，再更新目标/session；Passport `octo_ui.c:1111–1123` 拒绝 pending，停止原 poll、切 V_READY、清 session/reply。旧 queue_state 正常在新 READY 下不显示旧 result，后续新提交仍经网络 receipt 匹配。原“已完成旧正文直接留在 B 标签下”顺序路径关闭。 |
| 新首页静音 | 两端 speech 模块的 atomic muted 默认 true；打开 Tab5 assistant panel、Passport VOICE 页时 mute；schedule 入口与 generation 更新后复查，播放 stopped 回调也检查 muted，切入 mute 调 cancel。Passport focus_check 新增了首页 muted 断言。Tab5 关闭面板恢复自动语音是该代码的实际行为，未将静音夸大为整个固件永久禁播。 |
| 未绕过授权 | mute 是新增拒绝条件。现有 presentation token prepare、assigned bootstrap generation/desired_enabled 判断保留；共享 `firmware/shared/presentation_pull.c` 的 pull_speak 仍 GET bootstrap 并要求 tts.desired_enabled，再走既有播放协议。新增代码未自行制造 grant/token 或绕过 bootstrap。此项是源码核对，不是服务端完整权限测试。 |

## D1 / P2：Passport pending 时方向键把失败页改为不可重试的 READY

固定位置：`firmware/ai-passport/main/octo_ui.c:1393–1394`（与新增 `:1113` guard 组合）。

可达步骤：正常项目提交产生未知回执，`octo_ui_agent_failed` 设置 agent_pending_live=true、voice_phase=V_FAILED；用户短按上或下。`voice_key` 的条件允许 V_FAILED，且 voice_target_total 至少含通用助手；进入 voice_target_cycle 后因 pending 立即返回，随后调用者仍执行 `if (voice_phase==V_FAILED) voice_phase=V_READY`。界面现在显示 READY，却继续持有 pending。

后果：页面中的长按确定不再命中要求 V_FAILED 的原请求 retry 分支；voice_begin 在 `:1280` 被 pending 拒绝，短按编辑也要求 !pending（`:1364`），因此常规页面操作无反馈、无法继续提问或核对。改动本意是 pending 不允许换目标，但不应同时移除 pending 页的恢复入口。

合理替代路径已经核对：**不是永久卡死。** 用户再次长按上退出，新的 voice_exit 会重新恢复 V_FAILED，再长按确定重入即可 retry。因此不沿用旧 R1 的 P1 或声称必须重启；这是仍需修复的 P2 交互/恢复缺陷。目录回调不会自动恢复该 READY 的 retry 状态；常驻 READY 也不轮询。已核对原 focus_check 没有覆盖“unknown 后短按方向键”序列。本审没有把这条源码推导伪称真实设备复现。

## 原始运行证据核验

只读读取本机 WSL `/tmp/anyvia-focus-boundaries-01.json` 和 `.log`，并独立计算 log SHA-256，结果为 `5aee22e780301a0f1c705884c511824d34b473be265f0d7fabe3696e3bf79999`，与 summary 相同。

- summary：status=completed，exit_code=0，duration_seconds=103.031，2026-10-13 08:54:20–08:56:03 UTC。
- log 明示检出 HEAD `8093a92c`，随后报告 Tab5 与 ai-passport 的 ESP 构建 exitCode=0、各自 build-device-install-20261013 输出目录。
- log 显示 Passport focus_check 在实际 LVGL 编译目标上重新编译、链接并输出 PASS。编译有 ui_check.c 非 void 函数不全路径返回与重复静态库警告，未伪写成无警告构建。
- 此审独立核验的是作者运行日志及摘要一致性，**没有重跑** 两固件构建或 focus_check，也没有取得每个 ESP 构建完整日志或最终固件 hash。因此不能把这些记录提升为独立重建/制品逐字节验收。

固定 `firmware/ai-passport/tests/focus_check.c` 使用实际 UI/LVGL，但 network/speech 是 ui_check 提供的替身。新增覆盖确实包含 unknown→退出→重入→retry、显式单次发送、分页结果、续问会话绑定、invalidate 后正文/会话/目标清空以及 muted 标记；它不验证真实 HTTP 404/200/202，不验证 auth 失效与 HTTP 同时返回，不验证物理扬声器已静音，不覆盖 D1。也没有 Tab5 等价交互运行证据。

## 未验与边界

- 尚未刷入目标设备；没有物理按键、麦克风、扬声器、真实配对/撤权/重连、长请求并发失效、换目标期间迟到 HTTP 故障注入验收。上述 required 设备行为保持 INCOMPLETE。
- Tab5 queue_state 在获得 display lock 前检查 s_phase_id（`:773`），目标切换与 UI callback 之间尚未有运行级并发证据。正常 READY 下不显示旧 result 已按布局证伪；本报告不把未执行的竞争猜测作为额外 P1。两端也没有以 callback 参数携带 UI request generation，不能宣称所有并发排列均已穷尽验证。
- Tab5 invalidate 的 display lock 有 1000ms 超时并直接 return；本次未制造锁饥饿，不能将静态新增 clear 视为所有高负载条件下必达的动态证明。
- 本次处理的是投影 UI 生命周期及在途 HTTP，不是加密持久 outbox。Tab5 旧 NVS 正文保护与身份恢复问题、Passport RAM pending 跨断电丢失、完整 P2/P3、圆屏和其他设备、完整授权收听、灰度/回退不在本增量完成范围内。
- 未发现可由当前增量证据成立的新授权绕过；也未据此认可完整 PLAN。旧完整审计的 RED / INCOMPLETE 保留。

退出条件：修复 D1 的 pending 状态回退并补相应 UI 回归；随后以固定新候选完成原要求的设备与真实网络边界测试。此文仅为发现、证据和验收边界，不授权或执行产品修复/生产操作。
