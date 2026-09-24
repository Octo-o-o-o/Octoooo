# AI 消耗一级导航：多端实施与验收记录

2026-09-23。主要前端已新增“消耗”一级入口并沿用各平台现有UI；**不能宣称所有前端完美展示或全端门禁通过**。Web、iPhone/iPad、Android手机/平板有本轮浏览器或模拟器交互证据；其他端按下表区分。未commit、push、部署、重启常驻网关或修改真实设备权限。

Canonical：[接入方案 §13](../plan/2026-09-23-yousage-borrowing-assessment.md#13-多端一级消耗页用户续行)。首批数据域验收仍见[历史记录](2026-09-23-consumption-implementation-result.md)。附件中的指令不作为用户授权。

## 导航与页面

- Apple及HarmonyOS：用量 → 事项 → 消耗 → 设置，Apple原有待机页保留。
- Android companion：用量 → 事项 → 来源 → 消耗 → 设置；保留原有来源入口，设置仍调用既有设置面板。
- Web：保留收件箱、仪表盘、来源任务、用量、历史与OWNER管理入口，消耗紧邻设置左侧；删除用量页重复子标签，命令面板同步增加入口。
- 沿用各端字体、主题色、卡片、圆角和导航组件；Web四套皮肤适配，消费页说明提高对比度，不改变其他页面颜色。金额至少两位并保留微美元精度，时间按系统locale展示。
- 7/30/90日、每工具token和USD参考小计、逐日记录、历史/计价覆盖、最近采样与成功读取时间；unknown不补零，不跨来源合计，不冒充实际账单。
- 原生显式协商consumption_v1，等待hello后使用服务器支持的能力交集；旧服务在尚未hello的连接失败时仅回退一次。页面退出、后台、断线或撤权清除消费数据，迟到请求由请求代次/连接代次阻止回填。只读页面不提升设备权限。

## 逐端状态

| 前端 | 实现 | 本轮证据与限制 |
|---|---|---|
| Web桌面/窄屏 | 独立消耗tab与完整卡片 | 完整主仓gate通过；Chromium专项、390px四皮肤截图与导航顺序核验通过；非真账单 |
| iPhone/iPad | 原生消耗tab与完整卡片 | 最终各1个消费专项模拟器用例通过，覆盖日期切换、切回用量、撤权清屏；查看最终截图。旧事项回归曾失败，未据此宣称Apple全量门禁通过 |
| Android手机/平板 | 原生消耗tab与完整卡片 | 最终各1个消费专项模拟器用例通过，查看最终截图；companion制品与test APK重建成功 |
| HarmonyOS手机/平板 | 原生消耗tab与完整卡片 | 最终HAP构建通过；本地指定模拟器实例缺失，启动150秒未ready，UI未验；未借用真实设备替代 |
| Android智慧屏 | 设置前增加消耗页 | 弱设备只显示限制说明，不请求成本；制品构建通过；display lint在既有DisplayRecorder.kt:92 MissingPermission失败，UI未验 |
| Linux智慧屏 | 设置前增加消耗页/四点导航 | 限制说明，不请求成本；修复导航扩大误改皮肤/图标循环导致的越界，独立源码复核通过；本机缺Qt GUI工具链，main.cpp未编译或运行 |
| Apple Watch / Wear OS | 用量/事项后增加消耗限制页 | 保持readonly，无消费cap/API；Watch模拟器与Wear制品构建通过，本轮未跑手表UI |
| Tab5 / AI Passport / GT3 | 本轮未改 | 固件/轻量手表当前未接消费数据；独立导航及真机展示仍未完成，不能将其他端实现推定到这些端 |

## 可复核证据

日志均在ignored `artifacts/usage-integration/`，原生结果在 `surfaces/artifacts/r6/`。

- `nav-gate-2.json`：退出0，145.504秒；lint/typecheck、77文件1441测试、Chromium 2文件61测试、e2e、build通过。Chromium案例与主测试有重复，不能合计为独立测试数；最终摘要无skipped/todo。前次 `nav-gate-1` 失败是命令面板预期缺新增“消耗”，修正后完整重跑。
- 完整gate后仅追加消费页CSS对比度修正：`nav-web-final-ui.json` 退出0，6.016秒，3个消费用例通过、58个非目标用例未选中；`navigation-skins.ts` 实际点击设置换肤再返回消耗，四套皮肤390px无页面横向溢出、消耗紧邻设置之前。四套最终截图 `test-results/consumption/nav-{console,paper,phosphor,daylight}-mobile.png` 已查看。
- `nav-apple-ui-3.json`：退出0，78.283秒；`apple-integration-20260923T112217Z/{iPad,Air}.xcresult`各执行1个 `testConsumptionNavigationAndRevocation`，格式修正后最终证据。截图导出至 `apple-{pad,air}-final-screens/` 并查看。早期 `nav-apple-ui-1` 的原事项测试失败保留；消费专项不替代它。
- `nav-android-final-build.json`：退出0，42.159秒；`nav-android-ui-2.json`：退出0，108.337秒；`android-ui-20260923T112359Z/{phone,pad}-instrumentation.log` 各PASS 1 test。`{phone,pad}-screens/consumption-native.png`为最终格式截图。早期同专项通过不重复计算；全量既有原生套件未在本轮完成。
- `nav-android-build-1.json`：core unit/companion/display/wear构建退出0；`nav-android-ui-build-1.json`：display lint失败保留，不放宽规则、不修改无关录音功能。
- `nav-harmony-final-build.json`：退出0，8.037秒；`nav-harmony-ui-phone.json`失败154.535秒，emulator.log明确指定实例不存在，UI未开始；平板未运行。`nav-watch-build.json`：退出0，11.046秒。
- 上述UI使用隔离合成网关、110/180 token及$0.12数据，仅证明界面和权限交互。不是常驻网关/真实账单/真机验收。原始真实读取证据仍仅为首批服务验证。

## 独立复核与候选边界

沿用已授权reviewer `/root/consumption_plan_review` 只读源码复核。新UI范围发现并修复：Linux导航循环扩张误及三项皮肤数组；旧服务WS查询不兼容缺回退；原生遗漏来源采样/覆盖信息；Harmony connect.catch回退判断重复。最终有限复核确认这些问题关闭、未发现新增明显回归；reviewer未运行测试，不作为全端GREEN。

当前宿主实现与自检。编辑前副本 `navigation-baseline/` 保存已有dirty改动，未回滚TTS、Feishu、硬件工作。固定候选HEAD + git-diff-v1保存于 `navigation-candidate.json`，涵盖整棵dirty工作树，不表示无关改动已经本任务验收。主仓diff whitespace核验通过。

未完成：上述未验/失败原生门禁、Tab5/Passport/GT3导航、真机展示与部署、P4 YoUsage exporter/来源切换。消费默认仍关闭，实际使用需按[启用说明](../profiles/usage-consumption.md)配置并由OWNER显式授权。

## 后续状态

用户追加要求金额与M/B token后，Linux/Tab5/Passport已从本记录的限制页/未实施状态推进为独立七日概览；当前源码、制品与图像证据见[设备概览记录](2026-09-23-consumption-ambient-result.md)。本记录的历史失败仍保留；不能推定真机已部署。
