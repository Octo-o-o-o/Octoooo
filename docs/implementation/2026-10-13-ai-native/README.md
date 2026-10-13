# AI Native 重构：方案与第一批实施

2026-10-13。基线 HEAD `578de74`，未提交、未部署。用户要求“根据当前内容设计完整方案，review方案并开始实施”。

## 已确定的完整方案

[完整方案 v2](../../plan/2026-10-13-ai-native/PLAN.md) 覆盖九类设备、统一交互合同、真实能力限制、代码落点、P1–P6 依赖及平台验收条件。D 持续对话作为入口、E 成果画布按当前对象展开、F 简报作为受权收听方式，避免常驻功能导航。手机先说后看，桌面/平板并排查看当前成果，小屏只承载其具备权限和输入能力的动作。

[v1 独立评审](../../plan/2026-10-13-ai-native/review-v1.md) 为 RED：直接本机 TTS 会绕过呈现策略，旧组件又可能在新首页自动播报。修订后 [v2 fresh 独立评审](../../plan/2026-10-13-ai-native/review-v2.md) 为方案 GREEN、允许开始 P1。原 RED 与固定 v1 均保留。该 GREEN 不代表实现、远端服务或九端硬件已经验收。

## 本轮真正实施的部分

- 设备 Web 增加显式体验入口：现有设备页面 URL 加 `?experience=focus`；“现在”页集中展示目标、当前回执与下一句话。原默认收件箱、Owner 默认记录页及全部原型保持可用。当前是 P1 已授权 v2 会话体验，还不是完整个人 v3 Agent 首页。
- 复用实际 DeviceClient 的 catalog、queue、submit、receipt，不能把有限的旧 Assistant 冒充任意 Agent。首次进入不默认选择第一会话，展示真实接收方，可展开工作区版本和原生会话编号。
- 手机说话区在回执之前，桌面并排；收起旧导航，通过“其他功能”弹层或现有搜索进入旧功能。已做实际截图检查和首屏录音按钮检查。
- 各会话的未发送文字独立；录音识别追加到原文字，不自动派发。失焦、隐藏、离开及切换会话取消录音/在途识别；晚到麦克风授权取得的流也会释放。
- 同步请求锁阻止连击重复派发；未知结果先查询原编号，明确不存在后才能手动使用同 ID、同正文、同目标重试。沿用原有 v2 sessionStorage 未决请求格式以支持刷新恢复；本批没有声称将其升级成加密 outbox。P2 迁移必须专门处理旧记录及撤权清理。
- 新首页卸载 DevicePresentation，停止已有播放/订阅；没有直接 TTS 旁路。当前结果尚无授权音频引用，界面明确“收听待接入授权音频”，没有虚假可用按钮。
- 独立代码检查发现“核对回执未刷新暂停状态”，已合并 queue 的最新 session 状态并补双向测试；[原 RED](../../plan/2026-10-13-ai-native/implementation-review-v1.md) 与 [fresh 修复复核](../../plan/2026-10-13-ai-native/implementation-review-v2.md) 分别保留。

主要源码：`apps/web/src/device/device.tsx`、`tasks.tsx`、`focus.css`、`apps/web/src/shared/microphone.tsx`。没有改动网站或 Windows 原生端的在途文件。

## 实际验证

Windows x64 / Node 24.21.0 / Chrome 155.0.8059.40。

| 检查 | 结果与证明范围 |
|---|---|
| Web 全部源码类型检查 | 通过；TypeScript 6.0.3，原 strict 配置、隔离路径映射 |
| Device + Owner Vite 生产构建 | 通过；Vite 8.3.1，复制原配置与源码到隔离目录，使用现存依赖别名，包含原静态/离线插件。构建有大 chunk 提示；未部署 |
| 真实 Chromium React 交互 | 18 组通过，0 page errors，确定性传输与采集夹具 |
| 布局 | 320/390/820/1440 宽及 200% 字号不横向溢出；390×844 录音按钮首屏可见 |
| 请求 | 无默认目标、双击一次、unknown 原编号核对/重试、刷新后不自动重发、晚到队列不串会话 |
| 录音与草稿 | 原文字追加、会话草稿隔离、失焦释放、迟到授权释放、切换会话取消转写、卸载取消 |
| 播放 | 实际 Device/DevicePresentation/SpeechPlayback 组件配夹具：已有播放进入新首页停止；在途音频不启动；TTS 已开启的 auto/hitl 无订阅不播放 |
| 暂停 | 原端暂停→恢复→暂停的 queue 响应更新按钮可用性 |
| 兼容 | 无体验参数仍为原收件箱；弹层 Escape 与焦点返回。旧入口全部功能回归未运行 |

证据入口：[browser-results.json](browser-results.json)、[依赖版本](dependencies.json)、[生产构建位置](production-build.json)、[手机截图](focus-390.png)、[桌面截图](focus-1440.png)。完整生成物、日志和隔离候选在 `test-results/ai-native-focus/`；可复跑脚本为 `scripts/verify-ai-native-focus.mjs`（build/typecheck/production/browser）。浏览器运行可设置 `ANYVIA_PLAYWRIGHT_PATH` 和 `ANYVIA_CHROME_PATH` 指向现有安装，不要求全局安装或修改依赖。

最初构建探针缺少 contracts 子路径别名，补齐后通过；一次播放测试把 hash 导航误当重新加载，沿用了上一场景播放计数，改为独立 URL 后通过。原失败记录仍留在 test-results；这些是验证配置/夹具问题，不能当产品缺陷或抹掉失败。

## 下一批与未验

本轮完成方案、独立评审以及 P1 软件增量；P1 不声明完整运行 GREEN。真实 Gateway/Agent/ASR、物理麦克风、源端授权与播放服务、完整旧入口回归尚未验，浏览器夹具不替代这些证据。

下一批为 P2：以个人 v3 事项/精确连接/预算为目标接入同一入口，梳理加密草稿与旧 v2 未决请求迁移；P3 再接成果版本画布与授权收听，随后优先手机和平板原生。Windows/macOS/iOS/Android/HarmonyOS/Watch、ESP32、圆屏、Passport 与目标 Linux 真机仍须各自构建和运行验收。本次没有发布、换日用数据或安装到硬件。
