# Linux 手动收听与圆屏增量独立验收

候选：`b231ebc137a5b8f41f9a572ab9c341382a6d6a33`。Linux 基线：`9ce4747`。日期：2026-10-13。

结论：**RED（圆屏授权过期边界有一条已复现问题）；整体运行验收 INCOMPLETE**。Linux 本次增量未发现确定阻塞缺陷，但本审阅者未独立运行 Linux Qt 构建、播放或真实桌面隐藏测试。ESP-IDF 编译、物理屏幕、触控与 USB 吞吐未由本审阅者运行；未连接或写入硬件。不能据此宣称九端 GREEN。

## 已复现发现

### [P1] 圆屏个人帧没有携带授权剩余期限，过期后仍可发送并获得新的 15 秒显示期

固定源码：`firmware/round-175c/host/companion.py:179-184`；协议构造 `:127-133`；接收端 `firmware/round-175c/main/main.c:16`、`:81-85`、`:95-104`。

触发：个人摘要在本轮过期检查时尚有效，但在字体绘制、RGB565 转换或 USB 传输期间到期；或者发送后主机被挂起/断开，授权在固件的 15 秒帧租约之前到期。主机只在生成帧之前比较 expiresAt，像素帧只含尺寸、序号与 CRC，没有授权剩余期限。固件接收后把 last_frame 设置为当前时间，统一保留 15 秒，因此接收端无法执行摘要授权的真实截止时间。

独立复现：从 `git show b231ebc:firmware/round-175c/host/companion.py` 导出的未改动生产 `main()`，使用 mock USB、无网络的合成摘要和可控时钟运行。真实 `frame()` 完成 RGB565 编码；仅模拟该阶段耗时 500ms。摘要许可在检查后 100ms 到期。结果：

```json
{"sentAt":1000500.0,"expiresAt":1000100,"hasPrivatePage":true,"frameBytes":434336}
```

复现脚本：`test-results/ai-native-delivery/review-b231ebc/reproduce_expired_frame.py`。使用 bundled Python 3 + Pillow 12.3.0 执行，退出 0，断言确认发送时已过期。此复现证明真实主机循环的 TOCTOU；“固件随后保留 15 秒”来自固定源码核对，并非物理板卡实测。

替代路径证伪：Gateway 的 pages() 检查发生在读摘要时，不能覆盖随后的帧生成/传输；主机下一循环清屏只能在主机继续调度且 USB 可写时生效；CRC/递增 seq 验证不含授权时间；15 秒无新帧清屏虽限制最长滞留，却没有把期限裁剪到 expiresAt。即便补一次发送前检查，主机随后断开场景仍需接收端按剩余授权期限失效。

建议：在协议中带受限的帧有效期/代次，固件以接收端单调时钟限定显示寿命，取连接租约和授权剩余期限的较小值；主机生成后再次检查授权，对已到期内容只发匿名画面。实现还应明确传输延迟和时钟预算。

## 实际覆盖

| 范围 | 独立核验结果与边界 |
|---|---|
| Linux 精确结果引用 | SpeechOutput.h:130-135 同时比对 agent_result、message_id、result_revision、有效期及 opaque_ref 形状；GatewaySession.cpp:1053-1077 按活动 request/session 查找结果；与 Gateway 的 agent_result origin 生成字段一致。 |
| Linux 手动/自动隔离 | post_job(ref,true) 写 intent=manual；ui_muted_ 保持 true。自动 speech_requested、assigned、HITL 队列及 avatar 路径仍受静音门控。 |
| Linux 公共、换目标、录音、屏幕熄灭 | return_to_public 同时 blank music、重复 set_ui_muted(true) 取消；open_focus_voice、选择目标、open_text_draft、start_talk 显式取消；session 更新结果版本发 speech_cancelled。源码核对通过。原生窗口最小化/隐藏与实际音频停止未实测。 |
| Linux 播放租约 | start 校验 may_play/fence/deadline，arm_deadline 独立定时器最多 5 秒；renew 失败/到期取消；epoch 使迟到 callback 无效。源码核对通过。 |
| 圆屏 USB 协议 | 帧固定 466×466、434312 字节像素，CRC 覆盖 header+payload；parser 校验版本/尺寸/容量并限制写入边界，main 按 seq 接受更新。现有 host 帧 CRC/尺寸测试独立通过。未实测硬件流控、传输速率及字节序显示。 |
| 圆屏触控与隐藏 | LVGL 长按本地清像素、隐藏 picture 并设置 atomic private_mode；接收帧在 UI 锁内再次检查 private_mode。恢复需点击。未实测触控事件时序及在途帧跨隐藏/恢复；不将这一未复现假设列为成立缺陷。 |
| 圆屏凭据与主机 | HTTPS/loopback 限制、禁止重定向、4 秒读超时、128KiB JSON 上限；只读 catalog/summary 路径；配对脚本使用 ws pairing.request，不持 Owner token，不打印 device token，wx 防覆写。Windows identity ACL 是 README 明确部署前提，未声称 mode 0600 等价于 Windows ACL。 |
| 圆屏过期 | Gateway schema/过期拒绝测试通过；帧发送及固件显示期限边界失败，见上述发现。 |

## 实际执行与未执行

- 独立读取 skill、prompt、工作区规则；所有产品源码以 `git show` 固定读取，未读取活动工作树代替候选。
- 导出圆屏 host/companion.py 与 tests/test_companion.py 到独立 review-b231ebc 目录，使用 bundled Python/Pillow 执行：4 tests，全部通过，0.403 秒。测试包括只读摘要/到期拒绝、origin 限制、CRC/尺寸、完整标签分页与圆内绘制。
- 独立过期复现脚本成功，未使用真实凭据、网络或串口。
- 作者提供的 `/tmp/anyvia-linux-listen-02.log` 与 `/tmp/anyvia-round-build-04.log` 仅作为索引，本审阅者未用它们替代独立执行，亦未将其记作自己的 PASS。
- Linux 新 manual 测试只断言请求内容及取消：fixture 的 POST /speech-jobs 仍回 jobs 列表而非 id，所以该测试不能证明 manual 路径从创建 job 到 /start 到可听播放成功。现有独立 poll/lease 测试不能填补此端到端覆盖边界。本条是未验范围，不作为产品缺陷重复计数。
- 未修改产品文件、未刷写板卡、未连接串口；只写独立复现及本报告。保留所有原稿与候选导出供复查。
