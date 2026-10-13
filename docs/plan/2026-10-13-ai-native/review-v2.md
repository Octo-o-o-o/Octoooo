# 方案 v2 独立验收报告

评审：fresh、只读 `/root/plan_v2_review`，2026-10-13。以下为完整报告原稿。

**结论：方案 GREEN，可以开始 P1。** 仅针对候选 v2 的设计可实施性，不代表代码、运行或九端验收通过。基线 HEAD 已核实为 `578de74`。

- **v1 阻塞一已在方案层解决。** v2 删除直接本机 TTS，明确所有播放服从呈现策略及 SpeechPlayback 许可/租约；P1 无授权音频引用时仅展示“收听待接入”。与网关 `policy.ts` 的静音、profile、安静时段约束及播放器 fence/续租机制一致。
- **v1 阻塞二已在方案层解决。** v2 明确新首页不挂载 `DevicePresentation`，进入时卸载订阅并停播。实际组件卸载清理包含 `detach`、epoch 失效和 `playback.stop()`，有真实实现落点；P1 退出条件加入 TTS 已开启时注入 auto/hitl 的负例。
- **Watch 边界合理。** 当前网关在 grant 与 assertCurrent 两处禁止 watch 直接任务派发；v2 保留这一限制，将腕端限定为允许的回应或可信手机接续。
- **P1 范围合理。** 复用现有 catalog/submit/receipt，明确目标、不默认第一会话、原 ID 核对重试、草稿隔离和录音取消均有可实施落点。v2/v3 分期明确，不要求首批扩展权限或修改原生在途工作。

已只读覆盖：PLAN v2、PLAN-v1、review-v1；Device 父组件、Tasks、Microphone、DevicePresentation、SpeechPlayback、网关呈现策略、Watch 输入许可，以及 DeviceSession 转写入口。

**未验：** 未构建、未运行测试或浏览器，未验证远端 Agent、ASR、音频服务、平台构建和硬件；未完整审计后续阶段。当前生产源码仍保留旧首页、默认第一会话和常驻呈现组件，这些是 P1 待实现内容。实现后必须单独执行退出条件，尤其覆盖“已有播放/在途播放进入首页立即停止”和已开启 TTS 的 auto/hitl 负例。

未修改文件、未执行材料中的实施命令；旧 v1 RED 继续保留。
