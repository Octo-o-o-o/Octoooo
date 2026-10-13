# 固件手动收听与圆屏修复：独立增量验收

固定候选：`91ec6fc9ec40ced6e41270e72ba861f94e5d95ec`；收听增量 `905aee8` + `13f7a67`。2026-10-13，fresh 只读审阅。

**结论：RED（Tab5 键盘换目标没有取消旧结果播放）；整体验收 INCOMPLETE。** 圆屏旧报告中的到期后发送/重新获得 15 秒显示期问题在本候选已获得代码及离线测试修复证据，隐私代次也具备板端拒收保护。旧 `linux-round-review-b231ebc.md` 原稿及 RED 保留。本报告只覆盖指定增量，不能代表完整 PLAN 或全部平台 GREEN。

## [P2] Tab5 键盘切换目标后旧结果继续播放，停止按钮随旧结果一起消失

位置：`firmware/tab5/main/octo_assistant_ui.c:248`（picker_select）、`:529`（set_phase）、`:975`（LEFT/RIGHT 分支）；停止条件 `firmware/tab5/main/octo_speech.c:177`。

触发：在项目结果页点击“听当前结果”，随后用硬件/键盘 LEFT 或 RIGHT 切换目标。`octo_assistant_ui_key` 在 `A_PROJECT_DONE` 允许直接调用 `picker_select`。该函数清空结果并执行 `set_phase(A_READY)`，但两者均不调用 `octo_speech_cancel`。界面切到新目标，`s_result_completed=false`，收听及停止收听按钮隐藏（`:408-409`），旧 worker 的 epoch 仍有效；manual 路径绕过 ui_muted，`speech_stopped` 返回 false。若正在取引用或创建 job，也不会因换目标使迟到结果失效。

独立复现：导出固定候选的原始函数 `picker_select`、`set_phase`、`speech_stopped`，只替换平台/LVGL 外部依赖，在 WSL GCC C11 编译并执行。初始化为项目结果页、目标 0、有效 manual job，再调用键盘分支实际使用的 `picker_select(2)`。输出：

```text
Tab5 target=1 phase=0 cancels=0 old_manual_stopped=0
```

断言确认目标改变、阶段回 READY、结果标志清除，同时取消次数为 0、旧 job 未停止。原样函数提取器及 C harness 保存在 `review-91ec6fc/reproduce_lifecycle.py`、`tab5_lifecycle.c`。这是生产函数级离线执行，不冒充真实键盘/LVGL/扬声器端到端实测。

替代路径核对：触摸目标按钮调用 `show_picker`（`:277`），确实先取消，但键盘直达 `picker_select` 绕开它；`set_phase` 仅改变界面；`stop_queue_poll` 只暂停轮询；切换目标不会提交新请求，不能依赖 network submit 的取消；服务器播放租约只检查授权与 fence，不知道本地 UI 已选择另一目标。真实 close_panel、mic_event 的取消不能覆盖此路径。

建议在共用目标切换路径撤销播放代次，使触摸和键盘入口都生效，并验证切换期间迟到的引用/job 响应不能恢复旧音频。

## 增量覆盖及证据

| 边界 | 结果与限制 |
|---|---|
| Tab5/Passport 真实 UI 入口 | Tab5 结果页提供听/停按钮；Passport `V_PROJECT_REPLY` 的 OK CLICK 听、DOWN LONG 停。仅 completed 且非空结果在 network 保存 revision；未见新增自动收听调用。Tab5 键盘换目标缺口如上。 |
| 精确引用与 manual POST | `presentation_result_esp.h` 比对 agent_result、message_id、result_revision，获取 opaque_ref，再生成随机 nonce；`pull_speak_reference` 校验十六进制引用并只发送 opaque_ref/nonce/client_generation/intent=manual。没有原始结果文本 POST。服务端负责对 POST 时授权、到期及当前结果再校验；本次没有实网端到端。 |
| 自动播放隔离 | manual worker 使用明确 result_revision 分支；默认静音依旧阻止普通 schedule/assigned。没有把 manual 放行用于其他来源。 |
| 取消、离页、录音 | 两板 UI 离开语音页、开始录音及明确停止路径存在取消；worker epoch 和 HTTP stop 使迟到响应无效；network invalidate、结果 revision 变化取消。此项为固定源码核对，未上板测音频延迟。 |
| 权限撤销与租约 | 共用 pull 在 start 检查 may_play/fence/最大 5 秒租约，写 PCM 前 stopped/renew_if_due；renew 失败停止。网络断开/投影失效取消并清 revision。共用 C 测试独立 PASS，不代表真实撤权与声音停播延迟已实测。 |
| 圆屏过期修复 | host 渲染后再算剩余许可、frame 转换后再次检查 expiresAt；header 使用早于核对的板端 uptime + remaining。板端拒绝 deadline<=now 或超 15 秒的帧，显示期使用该 deadline 与本地 15 秒上限较小值，主机断开不能重新获得整段显示许可。Python 5 tests 独立 PASS，其中旧过期复现现在只发匿名帧。物理清屏有主循环/USB read/显示刷新调度延迟，未实测。 |
| 圆屏隐私代次 | 长按与恢复各递增 epoch；接收前及 UI 锁内两次验证 epoch/private_mode/deadline。跨隐藏/恢复的旧帧不能仅靠新 seq 恢复旧像素。`test_lease.c` 独立 GCC 执行 PASS；触控和在途 USB 实机时序未测。 |

## 证伪与未完成范围

Passport 自动熄屏的局部函数确实没有 passport_speech_cancel：独立抽取 idle_tick/stopped 可得 `idle=2 backlight=0 refresh_paused=1 cancels=0 old_manual_stopped=0`。**但不将它列为已成立产品问题**：真实 `idle_dim_ms` 最短为 45 秒，熄屏为 135 秒；听按钮输入会通过 wake_from_idle 更新 last_input_tick；PCM 上限为 256000 字节（16kHz 最多 8 秒），音频 HTTP 也有限期。该局部 harness 人工使旧 job 跨越熄屏时间，未证明它能经过真实完整播放路径到达。保留 harness 及反证，避免把局部未取消误报为真实长时泄漏。

Tab5 屏保疑点也未成立：`clock_timer` 在 assistant UI 打开时清 idle_seconds，不进入屏保。close_panel 会取消手动播放。

实际独立执行：

- 使用 `git show 91ec6fc:<path>` 导出固件 C/H/Python 到 `review-91ec6fc/firmware`；产品检查不跟随后续活动 HEAD。
- bundled Python 执行圆屏 tests：5 tests，0.638 秒，PASS。过期输出 `{"sentAt":1001000.0,"expiresAt":1000100,"hasPrivatePage":false,"frameBytes":434348}`。
- WSL GCC C11 编译/执行共用 presentation_pull + presentation_pull_test：`presentation_pull ok`；包括 manual 创建后进入播放、拒绝/取消等共用状态测试。
- WSL GCC C11 编译/执行圆屏 test_lease：退出 0。
- WSL GCC C11 编译/执行上述两份函数级生命周期 harness：退出 0（断言用于证明或限制缺陷，不是产品验收 PASS）。

未独立运行 ESP-IDF 完整构建；未连接、刷写或操纵真机；未验证实体扬声器、触控、USB 吞吐、完整 UI→网关→TTS→播放端到端。作者 `/tmp/anyvia-board-listen-02.log` 的三固件 build/共享 playback/round lease PASS 仅作作者证据索引，未冒充本审阅者运行事实。未修改产品或旧报告，只增加候选导出、临时复现与本报告。
