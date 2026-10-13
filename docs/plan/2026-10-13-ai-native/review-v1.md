# 方案 v1 独立验收报告

评审：fresh、只读 `/root/plan_review`，2026-10-13。以下为完整报告原稿；v1 后续修订不会覆盖此 RED。

**结论：RED。** 产品方向、v2/v3 权限分离及分期总体成立；P1 的收听设计存在两项必须先修订的重要缺口。本结论仅针对 `docs/plan/2026-10-13-ai-native/PLAN.md` 候选 v1、源码基线 `578de74`，不是实现或运行验收。主持口头提出的 v2 修订未计入本次结论。

## 发现

### 1. [P1] 本机 TTS 绕开现有呈现权限，不能作为首批默认替代路径

位置：`C:/WorkSpace/Octoooo/docs/plan/2026-10-13-ai-native/PLAN.md:24`，同文件第 47 行。

触发路径：设备获得 v2 会话结果读取权限，但呈现模式为 `silent`、语音 profile grant 不存在或已撤销；用户在新首页点击“本机收听”。v1 仅要求本机中文 voice 可用，并把 SpeechPlayback 授权与租约放到后续服务端音频阶段，没有要求本机播放遵守这些边界。

实际依据：

- `apps/gateway/src/modules/presentation/domain/policy.ts:27` 明确拒绝 `presentation_silent`；第 28 行拒绝 `profile_use_denied`；第 33 行处理手动播放是否服从安静时段。
- `apps/gateway/src/modules/presentation/application/service.ts:429` 在创建音频任务时核验策略；第 847 行再次核验播放相关策略。
- `apps/web/src/presentation/playback.ts:62` 起要求播放许可和有效 fence，随后续租并在失效时停止。

后果：读取文本的权限被解释成朗读权限；即使没有外发合成，也会绕开设备静音及撤权边界。仅增加 `localService` 检查、点击确认或页面隐藏停止，均不能替代这些许可。

建议：P1 使用现有授权播放路径；若当前结果尚无可用授权引用，就保留文字并明确收听尚不可用。删除独立本机 TTS 承诺。验收覆盖静音、无授权引用、撤权和租约失效，禁止回退到直接朗读正文。

### 2. [P1] 新首页“无自动朗读”与现有常驻自动播放组件冲突，方案缺少整合决定

位置：`C:/WorkSpace/Octoooo/docs/plan/2026-10-13-ai-native/PLAN.md:24`，同文件第 47 行。

触发路径：设备已开启现有 TTS，新首页显示期间收到 `presentation.speech` 的 `auto` 或 `hitl` 消息。即使新 Tasks 组件完全不主动播放，父组件中的现有订阅仍可能朗读。

实际依据：

- `apps/web/src/device/device.tsx:80` 在 ready 状态下对所有页面挂载 `DevicePresentation`。
- `apps/web/src/presentation/device.tsx:75`–91 接收推送；第 83 行调用 `playback.existing()`，第 88 行调用 `playback.reference(..., "auto")`。
- 第 100 行的 effect 依赖没有当前页面或当前对象，单纯切换首页/会话不会重新建立播放边界。

后果：v1 的“用户明确点击才读”“对象改变立即停”无法靠新首页自身实现；只测默认关闭 TTS 的夹具可能错误判定“无自动朗读”通过。

建议：明确新首页是否卸载现有呈现组件，或提供显式禁用自动订阅、绑定当前对象的模式；避免两个播放控制器并存。组件验收应从 TTS 已开启状态进入首页，再注入 `auto`/`hitl` 消息，并检查离开页面、切换对象和开始录音后的播放行为。

## 覆盖与判断

已只读核对：

- PLAN v1 的产品入口、九设备表、阶段依赖及验收边界。
- `device/tasks.tsx`、`device/device.tsx`、`shared/microphone.tsx`。
- `packages/client/src/session.ts`、`protocol/src/resources.ts`。
- v2 Agent HTTP 入口及相关服务入口。
- Owner 的个人设备输入授权页面、Android 与 Apple `PersonalInputClient`。
- 呈现组件、SpeechPlayback、服务端呈现策略与授权检查。

未发现需要否定整体方向的其他阻塞：

- v2 已授权会话与个人 v3 精确授权分离符合当前源码。
- 录音产生草稿、明确发送、未知请求先查 receipt、保留原 ID 的要求有现实落点。
- P1 不冒充完整个人 Agent 首页，后续个人输入、成果、移动端和硬件分期合理。
- 浏览器夹具、远端服务与真机验收的证明范围区分明确。

九设备表可作为目标规划，但不代表九端实现已获准上线。尤其手表的“一句回应”后续必须落为可信设备接续或既有允许的回应能力：`apps/gateway/src/adapters/sqlite/personal-device-input-permissions.ts:36`、`:52` 当前明确禁止 watch 直接授权/使用任务派发。这是 P5 细化时必须保留的现有边界，不要求 P1 扩大实现。

## 未验与限制

未运行构建、测试、浏览器、远端 Agent、ASR、音频服务或任何硬件；未对九个平台进行完整源码审计。未修改任何文件，未执行评审材料给出的实施命令。工作区存在网站和 Windows 原生在途改动，未纳入本次候选或评审结论。

两项收听缺口修订并复核后，可以继续评估 P1 开始实施；实现完成后仍须单独运行其退出条件。
