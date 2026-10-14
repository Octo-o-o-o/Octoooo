# AI Native 重构实施与验收记录

> 2026-10-13 21:16 更新：源码候选 `cf135f8`。四设备均已安装本轮候选，安装版本与验收限制见[真机记录](hardware-installed.md)。完整 PLAN 仍为 **INCOMPLETE**，未合并发布。下面原始 P1 历史记录保留，不代表当前完整能力。

冻结设计：reviewed ZIP SHA256 `1cdb4485ec656f7a34457e344663b60f27ffc36bb0f71e7436a71ba5f4c81fad`；[PLAN](../../plan/2026-10-13-ai-native/PLAN.md)。

当前实现：

- Web Owner→Device：Owner 当前事项入口传精确 node/space/case/revision，只接受完全匹配的 Device 许可，不替代授权。
- Web Device：真实 v3 精确事项/连接/模型预算入口、本机加密 outbox、明确发送前持久化原请求、未知回执核对。许可过期或目录消失后仍可解锁原请求；隐藏锁定、请求取消与身份隔离。当前成果按 case/space 授权展开，读取前后复核授权、校验固定版本字节/hash，显式双版本比较。手机下一句入口在成果之前，不被长画布淹没。无自动派发，无虚构 Agent 完成状态。
- Linux：墨色当前意图、大字分页结果、明确目标、录音和文字草稿核对、固定原请求恢复。新增只针对当前已完成请求和 revision 的 manual 授权音频请求，复用播放许可和租约；自动播放仍静音。录音、离开、换目标、公共待机取消。v2 与 v3 显式分开。新增 v3 个人事项精确许可、模型预算说明、转写草稿核对、原请求编号落盘与重启后仅查回执；HTTP 上传不可回卷，避免 Qt 在断线时自动重放 POST。v3 当前事项成果按独立 device grant 展开，读取前后复核、字节/hash 校验、双固定版本比较、来源详情与全文翻页；隐私退出清 reader 与窗口分页缓存。v3 成果音频/段位、持久加密草稿与跨端接续仍未完成。
- Tab5 / Passport：识别后编辑与独立发送、冻结目标、原 ID 回执核对、真实结果分页、断连清理、迟到 HTTP 世代隔离。新增明确请求当前结果音频；Tab5 独立听/停按钮，Passport 短按确定听、长按下停止、按住确定继续说。共享 leased PCM 管线，不直接朗读文字。固件编译通过不等于麦克风/扬声器或实体键通过。
- 圆屏：新的 `firmware/round-175c` USB companion 生产适配，圆心分页展示显式共享的 v3 摘要、触摸翻页/长按隐藏。OX2F 帧携带板端截止时间与隐私代次，丢弃过期渲染和隐藏前旧帧。当前只读摘要，**没有音频/独立 Agent 派发**，不能称完整 D/E/F。

- Apple Watch：可选当前意图首页，一句输入在首屏；手表加密保存、明确接续、手机明确另存，未增加腕端派发/批准。42mm watchOS 模拟器输入可点击、界面截图通过；iOS 当前意图首页回归通过。

本轮主要证据：

| 候选 | 检查 | 结果 / 原始日志 SHA256 |
|---|---|---|
| `2afb4dd` | Linux Qt 构建、测试、窗口截图 | PASS；`/tmp/anyvia-focus-fixes-linux.log`，`4c0040ba02bd48e48172da577cc36d1b85f6a940d9f6551331362cdbbb863db3` |
| `8b12276` | Tab5/Passport ESP-IDF 构建、Passport LVGL 夹具 | PASS；`/tmp/anyvia-focus-pending-01.log`，`f4f5582262ab11b98b519117e267bf99cd0644692a13cfb8f066129ce673cd10` |
| `2fd63f4` | packages/Web 生产构建、typecheck/ESLint、客户端与真实隔离 Gateway 授权成果读/撤销、Chromium UI/加密草稿 | PASS；`/tmp/anyvia-personal-canvas-check-03.log`，`62045632f1ebed4977af9c04b12c730b8212fb55bb333634e17f72bf603a2b37` |
| `b231ebc` | Linux Qt 构建/测试：新增 manual 精确引用、拒旧版、隐私取消；既有租约回归 | PASS；`/tmp/anyvia-linux-listen-02.log`，`a21d2818cea7c8bc4457b3c0240e14c9cb8e632c7b309412150f383b5307cff9`；新 manual UI 尚未完成真实 TTS 播放链路 |
| `70ce847` | Chromium 真组件输入/原回执/版本比较、320/390/768 首屏下一句及1440布局 | PASS；`/tmp/anyvia-focus-layout-01.log`，`7d342f29e3df4bc4ce07c9412c00a6f85026fa2f033c69a0070ff90f68eac6c8` |
| `91ec6fc` | Mac ESP-IDF 5.5.5 三固件、共享 C manual 播放和拒绝许可、圆屏截止/代次 C 测试 | PASS；`/tmp/anyvia-board-listen-02.log`，`1b7dd734f135425ee92b95d01cac5508e9b505eb4909a9a3c9d0bb4161a95cfe` |
| `91ec6fc` | Windows bundled Python/Pillow 五项圆屏测试，真实 host 主循环渲染期间过期反例 | PASS；`firmware/round-175c/tests`；合成 USB/时钟，无真实板卡 |

补充运行证据：

| 候选 | 检查 | 结果 / 日志 SHA256 |
|---|---|---|
| `f3bb915` | 三板固件构建、共享 C manual 音频、圆屏租约 | PASS；`/tmp/anyvia-board-listen-03.log`，`ae42c129d89252a58d48c359fed7a714716de07a66387e5154eea93d1ec25132` |
| `f3bb915` | Passport 真实 LVGL listen/stop/sleep | PASS；`/tmp/anyvia-passport-listen-ui-02.log`，`45de3553032146b78b2896dcdef65a0308c00c7760bb92b0638eeb6043dda84d` |
| `ce59f79` | Web Owner 精确事项接续、Web/客户端门禁及 Chromium | PASS；`/tmp/anyvia-focus-context-02.log`，`768083e62af595a3864f99df3cdb62e435147a7c737f4da03028b5240eb8797c` |
| `eb1bbf0` / `c249a3f` | iOS 当前首页 UI / watchOS 42mm 首屏可点击 | iOS 首次 PASS；Watch 首次容器类型断言失败，修正测试后 PASS：`/tmp/anyvia-watch-focus-02.log`，`deac9bb793e1d603ddf9bdc884625dfc306624af757cfdfd7d202f0cdd4fcede` |
| `bcda976` | Linux 实际 HTTPS 断线只 POST 一次、重启仅查原 ID、隐私取消；Qt 构建/回归 | PASS；`/tmp/anyvia-linux-personal-05.log`，`f506b2a14d0ef7f9dfd378985073bfeebbbb339f884a2b42dd206cf9420fef2c`；保留此前失败日志 |
| `ffa1359` | Linux TLS 成果/比较/损坏字节/读后撤权、Qt 窗口翻页及缓存清理、全 display 测试 | PASS；`/tmp/anyvia-linux-artifacts-03.log`，`e7a84c461a1e3db31b847af22bca448dce8116e413a4a93e4d7b163bfa050443` |
| `f645021` | GM800 ARM64 / Qt5.15.3 原生构建 | 编译链接成功，二进制 SHA256 `8372cb2aba5999a74eae7969aebaa380e048fd4b26f6aab215820c6460711ba6`；尾部 `file` 不存在使总脚本退出127，不能记总门禁 PASS；未安装，且尚未包含 ffa1359 缓存修复 |

以上 HTTPS/界面使用隔离合成夹具，不是远端真人 Agent、真实 ASR/TTS 或四台设备硬件闭环。

独立评审：[旧全量 RED](reviews/full-plan-gap-accept.md)、[Web a1f90dc RED](reviews/personal-focus-review-a1f90dc.md)、[Web 2fd63f4 修复增量](reviews/personal-canvas-review-2fd63f4.md)、[Linux/圆屏 b231ebc RED](reviews/linux-round-review-b231ebc.md)。旧 RED 保留；[固件收听 91ec6fc RED](reviews/speech-round-review-91ec6fc.md) 的 Tab5 目标切换停播问题已由 [f3bb915 增量复核](reviews/tab5-stop-review-f3bb915.md) 验证修复。新增 [Linux v3 1d6cf3d RED](reviews/linux-personal-review-1d6cf3d.md) 与 [bcda976 修复增量](reviews/linux-personal-review-bcda976.md)；[Linux 成果 f645021 RED](reviews/linux-artifacts-review-f645021.md) 的窗口缓存问题由 [ffa1359 复核](reviews/linux-canvas-cache-review-ffa1359.md) 接受修复。各项均为限定范围接受，不是完整 PLAN GREEN。

Firefox/WebKit 浏览器安装因下载超时未完成；只报告 Chromium 通过。原全量 Node 门禁遗留失败没有被这些局部 PASS 覆盖。跨端交接、v3 授权简报/段位、原生端完整体验、真实 Agent/ASR/TTS 样本及四硬件最终安装配对仍未完成。手机/平板/手表真机按用户指示延后；不算通过。设备目前没有安装上述新候选，GM800 仍可能显示此前部分版本。

---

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
