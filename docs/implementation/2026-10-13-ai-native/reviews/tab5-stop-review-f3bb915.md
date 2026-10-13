# Tab5 目标切换取消：独立增量复核

固定候选：`f3bb91571c5884b96a864c4470cfdb7680785732`。2026-10-13，review accept，fresh 只读复核。只写本报告及隔离 harness；未修改产品、未提交、未上板。

**结论：指定 Tab5 阻塞项已消除；本次源码与函数级增量复核 PASS，无新增阻塞发现。不是完整 PLAN GREEN。** 原 `speech-round-review-91ec6fc.md` 的历史 RED 和覆盖限制保留。未独立运行 ESP-IDF 构建、完整 LVGL focus_check 或真机音频端到端；这些不能由本报告推定通过。

## 独立证据

通过 `git show` 分别从固定候选及其父提交导出函数，不随活动工作区修改。`review-f3bb915/verify.py` 提取实际 `picker_select`、`set_phase`、键盘 LEFT/RIGHT 分支、`octo_speech_cancel`、`speech_stopped`，编译为 C11 harness。取消和 epoch 判定使用真实生产函数；只替换平台/LVGL、音频硬件关闭依赖。外部依赖 scaffold 来自前次 reviewer 的隔离 harness，本次没有沿用旧结论或断言。WSL GCC 在独立 `/tmp/tab5-stop-review-f3bb915.fGkmWi` 目录编译运行，退出 0；存在未使用测试变量/参数及 scaffold 类型带来的 signedness warning，不影响断言。

原始结果：

```text
Tab5 LEFT target=-1 epoch=7 closes=0 stopped=0
Tab5 RIGHT target=1 epoch=7 closes=0 stopped=0
pending target change blocked
Tab5 LEFT target=-1 epoch=8 closes=1 stopped=1
Tab5 RIGHT target=1 epoch=8 closes=1 stopped=1
pending target change blocked
```

前两条为父提交，后两条为候选。初始化为 `A_PROJECT_DONE`、已有目标、完成结果和有效 manual job；左右键分别切到通用助手/下一项目，均验证目标改变、阶段回 READY、结果标志清除。候选在状态改写前递增 epoch 并调用硬件关闭边界。另验证 agent pending 时目标未变、未取消，符合函数已有禁用逻辑。模拟后续低层 begin 清除 `s_cancelled` 后，旧 job 仍由 epoch 不匹配保持 stopped，不能靠清除该标志恢复。

源码位置：`firmware/tab5/main/octo_assistant_ui.c:251` 新增取消；`:976` 左右键分支调用该共用选择函数。`firmware/tab5/main/octo_speech.c:109` 取消先递增 epoch，再关闭音频；`:177` 停止判定保留 manual 的 epoch 检查。引用 HTTP 返回后 `firmware/shared/presentation_result_esp.h:16` 再检查 stopped，创建/播放路径 `firmware/shared/presentation_pull.c:621`、`:660` 再检查 stopped，PCM `:449` 检查 stopped；因此新增 epoch 失效也覆盖迟到响应的后续处理。此为执行与源码组合证据，不声称做过真实网络竞争时序测试或测得扬声器停止延迟。

## 同批 Passport 增量

提取真实 `idle_tick`、`passport_speech_cancel`、`stopped`，外部时钟置 135001 ms、dim 阈值 45000 ms，独立函数执行结果：

```text
Passport sleep idle=2 epoch=7 cancels=0 stopped=0
Passport sleep idle=2 epoch=8 cancels=1 stopped=1
```

第一行为父提交，第二行为候选；候选 `firmware/ai-passport/main/octo_ui.c:475` 在熄屏时显式取消。验证同时进入 idle stage 2、关背光、暂停刷新。该合成老 job 只验证清理行为，不把修复前合成长时播放认定为可达产品泄漏；旧报告的 8 秒音频/135 秒熄屏反证仍成立。

另提取完整真实 `octo_ui_invalidate_projection`、真实 `passport_speech_set_ui_muted` 及取消/停止函数，以已为 muted 的有效 manual job 执行，结果：

```text
Passport invalidate already-muted epoch=8 cancels=1 stopped=1
```

新增 `firmware/ai-passport/main/octo_ui.c:1984` 使原本 `set_ui_muted(true)` 不发生状态变化的情况也明确递增 epoch。验证认证/在线/目标选择同时清空。锁实现、外设 PCM 关闭为 stub，未测试实际锁/音频线程竞争。

`firmware/ai-passport/tests/focus_check.c:54-59` 新断言在推进 LVGL tick 135001 ms 后验证 idle stage 2 及 speech_cancels 增加，并恢复刷新 timer；CMake 为目标启用 `-UNDEBUG`。`ui_check.c:39` 的取消是计数 stub，所以这条断言证明 UI 发起 cancel，单独不能证明生产 epoch/实际 PCM 已停；上面的真实函数 harness 补充 epoch 层证据。完整 focus_check 本次只审源码，未独立执行。

## 覆盖边界

仅核候选的三文件九行增量及必要调用链；无实质新发现。执行 harness 保存在 `review-f3bb915/`。没有将作者测试、历史测试或正在进行的其他 UI 修改计作本次通过证据。没有连接设备、刷写、启动服务或改动网络安全设置。
