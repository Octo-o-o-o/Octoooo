# 2026-10-25 Code Simplifier 后续批次

状态：本轮计划候选已逐项梳理，安全简化、授权的 Apple 前置处理、测试与独立复核完成；候选保留在独立工作树，未提交、合并或发布。普通权限 gate 仍为 FAIL（87 个 Windows symlink EPERM），相关四文件已通过管理员补验，不能改写为整条 gate 成功。承接 [分阶段计划](../plan/2026-10-25-code-simplifier.md)，基线仍为 `1b9966cd73145dfe4fa70278cf52ddb4e1a596a5`，另保留首批未提交候选。本文不改变产品裁定、联合验收或合入批准状态。

## 授权、隔离与范围

Owner 本轮要求连续推进第二批及后续，使用多个 subagent，并保持独立工作树、小步修改、行为等价、测试和独立复核。继续采用官方 Code Simplifier 的规则，未安装或调用同名 Claude 插件。三个原 subagent 并行只读分析 Web、Gateway/工具链/共享包、Host/原生端，Windows 候选由主 agent 单独写入。新上下文 reviewer 未参与补丁设计或实施，按 `review` 技能只读复核。

Windows 继续使用本聊天附属 worktree，未覆盖主工作区。Mac 另选同一精确基线的干净来源建立新 worktree，保留正在使用的主仓和其他候选；远端任务使用自己的构建输出。依赖、产物、真实配置及运行数据库不从活动 checkout 复制。未修改鉴权、合同、生成物权威、数据库迁移、安全设置、真实账号或未知结果恢复流程。

## 各批次处理

| 批次 | 处理 | 行为边界 |
| --- | --- | --- |
| 第二批 Gateway | 展开 `UsageFacts.list` 的分组循环和四级排序表达式 | 同一 Map/数组、插入顺序、原地排序、fresh 求值次序及 `NaN` 的短路行为 |
| 第二批 Web | 用量底部列表提取两个文件内文本格式函数 | null 先于金额；余额/今日费用原文；币种符号、两位小数与本地化 token；授权/刷新/effect 不变 |
| 第二批 Owner 导航 | `NO_CHANGE` | 已有唯一按钮渲染入口；额外组件或分组抽象没有明确收益 |
| 第三批统计 | 只展开原有逐日双循环，非匹配日期跳过 | 不索引化、不改算法；30 天窗口、来源顺序、BigInt、未知值与异常传播不变 |
| 第四批 Host 版本 | 展开解析和比较的长表达式，给局部变量明确名称 | 接受范围、前导零拒绝、安全整数限制、BigInt prerelease、比较顺序、安全版本下限不变 |
| 第四批 relay/schema | `NO_CHANGE` | 小量重复不足以抵消不同恢复域的耦合；不新增通用错误或 schema helper |
| 第四批 Host main | 保留专项，不改 | 拆分会触及 lazy import、锁、闭包和关闭顺序，尚无完整 CLI 生命周期基线 |
| 第四批 HTTP parser | 暂不改 | 原生产测试有平台条件，缺半包/冲突 header/尾随字节等边界的充分动态基线；不绕过检查 |
| 共享包 | 两项均 `NO_CHANGE` | 两处单行摘要转换不值得抽象；流读取的取消、closed 检查和未知送达语义不同 |
| Windows 托盘 | 展开 Badge 优先级与 Detail 文案分支；增加 11 个状态文案断言 | warning 优先、数量 `+`、stale 与 incomplete 提示优先级、身份重置、轮询不变 |
| macOS 托盘 | 一行修复后基线及整理候选均通过；独立复核无阻塞 | Badge/Detail 等价展开；绘制参数、MainActor、轮询/身份/网络不变；原编译 FAIL 保留 |
| iOS 状态文案 | 授权的合成场景、两视图测试及文件内去重完成，独立复核无阻塞 | 两视图各 8 条准确状态文案不变；未知 ID/原因披露保持；新增场景精确隔离，未改发送/重试逻辑 |
| Android/其他平台 | 本次无补丁 | Android 配色映射已清楚；不为减少重复跨产品强行统一 |
| Node 导入库文件名 | 保留已复现问题，未修复 | 修复失败构建属于行为改变，作为独立工具链事项，不混入本轮等价简化 |

## 验证记录

证据在各候选忽略的 `artifacts/code-simplifier-20261025-continuation/`；首批证据保留在原目录。最终字节以本轮文件摘要和补丁标识，HEAD 不能单独标识脏候选。

| 检查 | 原实现 | 修改后 |
| --- | --- | --- |
| Gateway 用量三个文件 | 首批同字节基线 45 PASS | `batch2-gateway.log`：45 PASS |
| Web 既有受影响行为 | `baseline-web.log`：5 PASS / 30 未筛选 | `candidate-web.log`：两文件全部 36 PASS，无跳过 |
| 新增 Web 行为断言 | `baseline-web-expanded.log`：3 PASS / 19 未筛选 | 已包含在上述完整 36 项中，不重复计数 |
| Host 版本边界和升级/回滚 | `baseline-release-expanded.log`：30 PASS | `batch4-release.log`：30 PASS |
| Windows 原生托盘 | 新断言先在旧实现运行：12 共享 fixture、11 文案状态，轮询/身份/配对检查通过 | 同组检查通过；两份 `tray-states.png` SHA-256 完全相同 |
| macOS 原生托盘 | 原实现首次编译 FAIL；授权的一行修复后，19 源编译和实际检查通过 | 19 源编译、12 场景、11 Detail 断言与轮询/配对检查通过；结果 JSON/PNG 与修复后基线字节相同 |
| iOS 两视图状态文案 | 原工程准备失败保留；XcodeGen 后旧映射 UI 2/2 PASS | 最终 App build PASS；同两项 UI 2/2 PASS、0 失败/跳过 |
| 日常门禁 | 首批普通权限有 87 个 symlink EPERM | 完整结束，退出 1：3508 PASS / 87 FAIL / 30 SKIP；失败名称与首批完全一致，全为 symlink EPERM |
| 四文件管理员补验 | 首批 290 PASS / 2 SKIP | 本候选 290 PASS / 2 SKIP，退出 0；与全量存在重叠，不相加或覆盖 gate FAIL |
| 独立复核 | 未参与实施的新上下文 | 各批静态无阻塞，动态证据、最终 15 文件字节、失败归属均独立核对；不是合入批准 |

新增 Web 测试经真实本地 Gateway 软件夹具、显式授权、Device 配对与实际 React 页面验证金额/null/0/token、冲突、过期与订阅排除；订阅在 Gateway 已被过滤，不单独声称覆盖组件防御过滤分支。统计增强覆盖两个来源累计、30 行及首末日、缺失保持未知；没有宣称新增超安全整数的动态覆盖，本轮 BigInt 算法未改。

独立 reviewer 另从基线与候选源码提取函数，仅在内存转译执行差分：版本比较 676 组、新鲜度 576 组、quota 140 组（含 `getTime()` 轨迹）、搜索事件 252 组、统计 7 组均一致。统计样本含超安全整数、null/0、来源累计与非法输入传播；这属于函数/模拟事件证据，不代替浏览器或平台验收。

Windows 锁定 .NET SDK 10.0.401 按仓库 SHA-512 独立下载验证，仅发布 C# 工程至本轮目录。`--tray-check` 在读取真实 home/启动网关之前返回；没有安装、签名、真实服务或物理托盘验收。旧/新图像摘要均为 `ed9e3ad867e8f5458475ebdb619430cfbaf7c3535f14b91377754d6d7087cf72`。

Web 首次重建失败保存在 `web-build.log`：父命令使用 Corepack 11.20.0，递归命令误解析全局 pnpm 12.9.0，报 `ERR_PNPM_BAD_PM_VERSION`。仅为本轮子进程加入固定运行时/Corepack 的任务 shim，未改变 packageManager 或放宽校验；`web-build-pinned.log` 重建通过。Firefox/WebKit 的首批环境缺口尚未解决，不能用 Chromium 代替。

Apple 预检在 MacBook Pro 既有 SSH 连接上只读核验后，建立独立 worktree；使用 Xcode 27.1、Swift 6.4 及独立 module cache。macOS 的 19 份完整桌面源码基线编译失败，具体是 `TrayState.swift:122`，而 `BrandAssets.generated.swift:15` 的返回类型为 `NSImage`。没有修改生成权威或应用 proposed repair，没有运行失败制品。远端仅 `TrayCheck.swift` 增加断言，尚未通过执行，不合入 Windows 候选。

本轮远端证据已传回 `macos-ios-investigation-evidence.zip`，SHA-256 为 `2e867ad93b395090a90675831659dc877b54249184c2135afeb8cf703de867f1`，解包内容保存在同目录的 `macos-ios-investigation/`，含原编译日志、命令、哈希、test-only patch、未应用的一行修复以及 iOS 最小合成测试方案。所有模拟器本轮尚未启动，真实账号/设备未涉及。已向 owner 询问是否扩展至最小修复与合成补测；等待期间只继续现有候选的验证，不应用依赖该决定的改动。

随后 owner 明确选择「允许最小修复和合成补测」。macOS 与 iOS 分别使用两个独立远端 worktree、各自输出目录；上段是授权前预检状态，原失败保持。iOS 仅扩展现有 `--scenario` 的合成 fixture，不引入真实网关或账号；先运行旧映射的两个视图测试，再实施文件内去重。

macOS 完成包 `macos-verified-candidate-evidence.zip` 的 SHA-256 为 `79935818ac681346dbeca34d0a681d24dd436cb596e311dd10dfdbaba15c6839`。修复后基线与候选各自完整编译 19 份源码、运行实际 `--tray-check`，均退出 0。两阶段其余输入、参数及 11 条断言相同，仅 `TrayState.swift` 改变。结果 JSON 摘要同为 `e27b8e6509dd646c6aab27041df6c61ae36db68998285c0fdfa7d4080e2e3e90`，PNG 摘要同为 `6c0032e8ece8b38a4c9df1eb92ec209005cd18f8e6cac4b00a801e84cc59c6d5`。独立 reviewer 已核对所有输入、实际退出码、测试执行路径及图像，未发现阻塞问题。既有 capture warnings 保留；签名、DMG、安装、真实菜单栏交互和服务均 NOT_RUN。

iOS 初次新增测试基线在 App 编译阶段退出 65，UI 未执行：已受控的 `UiPalette.generated.swift` 未被旧 pbxproj 收录，继而出现 SwiftUI 诊断。按既有 `project.yml` 使用 XcodeGen 2.45.4 生成工程后越过该错误；生成前后工程/plist、权威摘要及 diff 单列，不作为三个源码/测试补丁混入。原映射两个视图的新增 UI 用例已 2/2 PASS；去重后的完整 App build 通过，同两项 UI 2/2 PASS，无跳过。不能把这记为未经工程准备的旧 pbxproj 直接构建通过。

iOS 完成包 `ios-verified-candidate-evidence.zip` 的 SHA-256 为 `1275f5902e9838fffa69ffbecbae539264088761eeede1d6cda588824327ccf5`。独立 reviewer 核实 70 个包条目、旧/新源码、两个实际视图入口、每项测试的八条查询以及 xcresult 摘要；最终构建以 `final-build-complete` 为准，中间提取版本日志另行保留。UI 证明无障碍文本存在，未宣称所有文字同时处于视口或布局无裁切；未知结果不重放的业务路径未改，文本测试不冒充重放安全测试。专用模拟器已 Shutdown。完整 iOS UI 套件、物理设备、真实网关/Agent/账号及签名发布均 NOT_RUN。

## 收口要求

普通权限全量结果为 **572 文件：553 PASS / 4 FAIL / 15 SKIP；3625 用例：3508 PASS / 87 FAIL / 30 SKIP**，Node 阶段 1895.89 秒。87 个失败名称逐条与首批已观察失败相同：`private-fs` 62、`ops` 23、`preflight` 1、`consumption` 1；所有错误均为创建 symlink 的 EPERM。没有观察到新增源码失败。构建、lint、类型、Web 一致性、边界、追踪与其余前置检查均通过。

管理员桥仅对上述四文件补验，得到 **290 PASS / 2 SKIP**、退出 0、未超时，审计 ID `25fb07d9188c4596abf31fd9e2552958`。这些用例与全量重叠，不把两次通过数相加，原有 skip 不升为 PASS。未改变 UAC、安全设置或门禁。

Node gate 完成后，才将五个 Apple 文件按原基线与已审查候选的双重 SHA-256 护栏逐字节导入；它们对应前述各自平台的独立验证，未改变已跑完门禁的 TS/测试输入。最终候选包含 **15 个源码/测试文件 + 3 个文档文件**。全部源码/测试字节与独立 reviewer 已审查清单完全一致；没有导入 XcodeGen 的工程/plist 差异，也没有覆盖其他开发。

最终源码清单与哈希在证据目录 `candidate-source-manifest.json`；独立审查清单为 `expected-reviewed-source-hashes.json`（清单本身 SHA-256：`9c373e737de798840ef1bac0f3cd3822eb0ebaedeb177938ca8784aa0bbdc6eb`）。`candidate-source.patch` 保留首批以来累计源码/测试补丁，`continuation-only.patch` 只包含本次续做相对起始候选的变化。两份补丁均通过 `git apply --check --reverse`，没有实际执行撤销；文档与 `git diff --check` 通过。若后续字节改变，必须重新比对，不自动反向覆盖新的开发。

保留原失败、额外浏览器缺口和平台/真实服务未验边界。今后如需进入 Host 生命周期重构、HTTP parser 或工具链缺陷修复，应单独建立相应基线与验收范围；本轮不为追求改动数量合并独立安全/恢复域。合入时需重新核对主工作区的同期开发。
