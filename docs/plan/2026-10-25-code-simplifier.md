# 2026-10-25 Code Simplifier 分阶段梳理

后续授权与连续批次的当前结果见 [10-25 后续实施记录](../implementation/2026-10-25-code-simplifier-continuation.md)。下文保留首批当时的候选与验证记录；其文件摘要不代表后续改变的字节。

状态：分阶段计划、三路只读盘点和首批三个源码文件的整理已完成；候选保留在独立 worktree，未合并。普通权限 gate 仍为 FAIL（Windows symlink 夹具前置），相关文件已通过管理员补验；Firefox/WebKit 验证缺口保留。这不是整仓重构或合并批准。基线为 `1b9966cd73145dfe4fa70278cf52ddb4e1a596a5`。范围为 Anyvia 仓库内近期代码的可维护性盘点，以及 Web/Gateway 的三个内部实现文件。产品裁决与联合验收状态继续由原权威文档维护。

## 方法与隔离

采用 [Anthropic 官方 Code Simplifier agent 定义](https://github.com/anthropics/claude-plugins-official/blob/main/plugins/code-simplifier/agents/code-simplifier.md)（2026-10-25 读取）的行为保持、减少冗余和清晰优先原则。当前环境未安装可直接调用的同名插件，本轮将其规则用于三个 Codex subagent；没有宣称运行 Claude 插件或 Opus，也没有安装全局插件。仓库规范优先于通用风格建议。

启动时主工作树干净，随后发现另一个活动聊天正在更新接入文档。主目录中启动的基线检查已中止，不算 PASS；本轮没有在主目录应用源码补丁。后续工作转入专属 `code-simplifier-20261025` worktree，保持原始 commit，不携入另一聊天的在途内容。依赖、固定 Windows 运行时与原生测试模块在该 worktree 独立准备，未共享活动依赖目录或复制数据库。

并行规则：三个 subagent 只读源码并提供候选补丁；主 agent 是唯一写入者。共同文件、构建产物和最终检查串行协调。每次应用前复核文件与基线一致；出现外部改写则重新比对，不覆盖。鉴权、协议/公共导出、事务、迁移、未知结果、原生 bridge、真实运行配置和凭据均不在首批修改范围内。不会通过删除防御性代码、改门禁、批量格式化或统一旧产品标识来减少代码。

## 执行步骤

1. **固定基线。** 记录 commit、工作树与拟修改文件 SHA-256；独立准备锁定依赖和平台前置。跑未修改源码的日常门禁与受影响交互基线。保留失败原文，区分代码问题、平台前置和归属未知。
2. **三路并行盘点。** A 查看 Web 搜索/呈现，B 查看 Gateway 用量纯计算，C 查看 Host 内部辅助与高风险边界。每项给出位置、收益、不变量、现有测试和风险；没有低风险改动也可交付 0 个补丁。
3. **第一批小步简化。** 限定下表三个文件。主 agent 逐项检查与应用，不扩展到相邻功能；不改变签名、字符串、DOM、权限或持久化。搜索只抽出具名键盘处理函数，避免为两行选择动作再增加回调层。
4. **验证与交叉复核。** 应用后执行日常门禁、用量定向测试、搜索相关浏览器检查及文档/diff 检查。由没有编写这三个补丁的 Host subagent 独立复核最终 diff。变更若引入失败，则只修正本轮补丁并复验；不把旧失败当作无关结论。
5. **保留可审查候选，再推进下一批。** 保存文件清单、哈希、命令与结果；当前 worktree 作为候选，不自动提交、合并、推送、部署或清理其他 worktree。新批次从当时最新源码重新核对，不能直接重放本轮补丁。

首批源码补丁另存于证据目录的 `source-only.patch`。撤回时先核对当前三个文件仍匹配本记录的候选摘要，再逐块撤销本轮修改；有后续改动就人工比对，保留其他工作，不使用 reset/stash/clean/checkout 清空工作树。

## 第一批候选

| 工作项 | 文件 | 整理内容 | 必须保持 |
| --- | --- | --- | --- |
| W1 | `apps/web/src/shared/search-dialog.tsx` | 从 JSX 提取输入框与结果列表的具名键盘处理函数 | Escape 事件顺序；输入框首尾跳转的滚动选项；列表循环焦点；先关闭再选择；DOM/ARIA/文案及 effect 不变 |
| G1 | `apps/gateway/src/modules/usage/application/service.ts` | 缓存单次新鲜度计算中的时间解析，显式表达有效窗口与 reset 条件 | 未来观测、五分钟含等号边界、reset 时刻与 NaN 的原有语义；来源排序及授权不变 |
| G2 | `apps/gateway/src/modules/usage/application/quota-projection.ts` | 将布尔三元表达式改为顺序一致的短路条件 | NaN、未来采样、过期阈值和 `getTime()` 求值顺序/次数不变 |
| H0 | Agent Host（只读） | 首批不修改；重复逻辑大多涉及安全与恢复 | 不因追求改动数量合并 relay、schema 或生命周期 |

## 后续批次及进入条件

| 顺序 | 位置/机会 | 实施边界与进入条件 |
| --- | --- | --- |
| 第二批：Web 纯呈现 | `device/usage.tsx` 的用量标签与空值格式；`owner/product-menu.tsx` 的导航按钮表达式 | 一次一个组件；保持 null、币种、精度、中文及可访问性；先定位现有 UI 覆盖，必要时补真实行为断言 |
| 第二批：用量查询 | `usage/application/service.ts` 分组和多级排序 | 先保持算法与比较顺序，仅拆分表达；来源优先级、冲突和新鲜度必须有原行为基线 |
| 工具链专项 | Windows 新副本的 Node 导入库命名与原生 fixture 准备入口 | 本轮发现下载文件为 `node-v22.23.4-win-x64.lib`，Host 构建读取 `node.lib`；保留 ENOENT 复现。单独核对两条准备/构建路径及固定摘要，统一操作入口后验证全新副本；不混入本批三个源码补丁 |
| 第三批：统计聚合 | `shared/consumption.tsx` 的逐日汇总 | 涉及算法变化，另开候选；覆盖空值、重复来源、日期窗口与 BigInt 精度后再考虑索引化，不能作为格式整理混入 |
| 第四批：Host relay | `integration-source-relay.ts` / `integration-strong-relay.ts` 的错误分类重复 | 先评估纯分类谓词，保持不同 relay 的主体；覆盖共享错误外抛、carrier 隔离、epoch 变化、丢失 ACK 与未知结果不重放，需独立复核 |
| 第四批：Host schema | 两个 `integration-*-schema.ts` 的规范化与验证循环 | 属于迁移范围；冻结旧库样本，验证事务/guard/未知版本拒绝和中断恢复，再讨论抽取；不得统一 SQL 或改历史字节 |
| 第四批：Host 入口 | `main.ts` 的 CLI 分派、组合和关闭流程 | 先建立 CLI/退出行为基线；保持锁、lazy connector、参数校验、输出、回调捕获、关闭顺序和异常传播 |
| 第四批：HTTP 与版本 | `opencode-http.ts` 解码分支；`release.ts` 版本比较 | 分开候选；保持半包、限额、重复 header、尾随字节、未知投递，以及非法版本/前导零/最低安全版本与回滚语义 |
| 共享包低优先级 | `packages/client/src/personal-artifacts.ts:29`、`presentation.ts:52` 的 SHA-256 十六进制转换 | 目前各一行，暂不为两处重复新增抽象；若调用增多再评估包内 helper。保持 WebCrypto、小写补零、摘要检查和授权复核顺序，不引入 Node crypto |
| 共享包专项 | `packages/connector-api/src/http.ts:79–91`、`source-http.ts:58–68` 的有界流读取 | 仅考虑受限字节读取，不合并 transport。Source 在解码前核 closed/abort，Control 在解码后核 closed；保留未知送达与可再次采样的差异、body cancel、reader 释放和严格 UTF-8 语义 |
| Windows 托盘 | `surfaces/desktop/windows/Anyvia/TrayState.cs:46–48` 的 `Badge` / `Detail` 嵌套条件 | 可优先独立整理纯展示。保留警告优先级、数量 `+`、完整性与新鲜度文案；在 Windows 构建并跑原生 `--tray-check`。现有 fixture 覆盖徽标，但 `TrayCheck.cs` 未完整断言 Detail 文案，需补输出验证 |
| macOS 托盘 | `surfaces/desktop/macos/TrayState.swift:47–54` 的 `badge` / `detail` | 具备 Mac 环境后单独处理，以相同 fixture 跑本平台 `--tray-check` 和文案验证；保留 `@MainActor`、身份代际、轮询与 URLSession。C# 通过不能代替 Swift 验证 |
| iOS 状态文案 | `surfaces/mobile/apple/App/VoiceSheet.swift:696、1410` 的重复 `stateLabel` | 可评估文件私有纯函数；逐字保留 `delivery_unknown` 的不自动重发、请求 ID、原因与兜底文案。必须构建 App 并在模拟器验证两个视图全部状态；`swift test` 的 OctoCore 不编译该 App UI |
| 平台专项 | Windows 私有文件/进程，Linux worker，Swift/Kotlin/Qt/固件 | 各自 checkout、工具链和平台验收；Windows Node/浏览器结果不能替代 native、安装、签名、真机或真实对端验收 |

以下内容保持保护范围：`workspace-pending.tsx` 的撤权与迟到响应、quota 错误脱敏、tray 的 unknown/local_cap 完整性、公共合同与生成物。发现问题可单独登记，不顺手修复或扩展本批范围。

共享包即使只提取内部 helper，也须按仓库规则运行完整公共检查：`pnpm gate:full`、`pnpm test:architecture-package`、`pnpm test:delivery`、`pnpm test:workspace-packages` 及适用浏览器检查，并独立复核。client 可从 `personal-artifact-client` / `presentation-sdk` 的现有断言开始；connector 可从 `connector-http` / `external-sources` / `external-connectors` 开始，再补实际边界缺口。这些后续检查本轮均未执行。

Android `DisplayTheme.kt:30–72` 的浅深色映射目前清楚且圆角不同，继续引用生成配色权威，不建议为去重增加 palette 工厂。iOS 的 `ProjectVoiceLiveUITests` 和部分 `MobileLayoutUITests` 依赖明确配置的真实网关或物理设备，不能当成这次整理可直接启动的合成测试。

## 验证与证据

现行检查要求见 [贡献指南](../../CONTRIBUTING.md) 与 [Windows 开发](../development-windows.md)。本批不改变共享合同、SDK 导出、门禁或原生产品；因此独立包消费者、完整 native 集、安装签名与真实联合运行不在本批验证声明内。

本轮证据目录为 worktree 内忽略的 `artifacts/code-simplifier-20261025/`；测试浏览器记录另由既有测试写入 `test-results/`。原主目录同名证据中的 `baseline-aborted.txt` 仅解释中止检查，不可与隔离 worktree 的完成结果混用。

| 检查 | 基线 | 修改后 |
| --- | --- | --- |
| `python scripts/r6-isolated.py pnpm gate` | 构建/静态检查通过；Node 全量中止，不能计完整 PASS | 全量完成，退出 1：3479 passed / 87 failed / 30 skipped；87 个错误全部是 symlink EPERM |
| 用量：source-observations / session-tokens / quota | 3 文件 / 45 PASS | 3 文件 / 45 PASS |
| Chromium 搜索相关浏览器行为 | 4 PASS | 4 PASS，另 31 项未被筛选，不计通过 |
| Firefox/WebKit 搜索相关浏览器行为 | Firefox 启动失败；WebKit 未完成前置 | NOT_RUN，基线启动/下载问题未解决 |
| 文档链接、独立 diff 复核、`git diff --check` | 文档检查通过 | 文档检查通过，静态复核未见阻塞问题，diff 检查通过 |

受影响浏览器基线与候选使用相同测试筛选和已构建产物。测试文件中未选中的用例不能计入通过数。最终结果、失败归属及未验项在本节更新，不更改任何历史接入台账。

已保留的环境与基线事件：

- `baseline-gate.log`：首次隔离构建缺 `artifacts/windows-tools/node.lib`。核对锁定下载摘要后在同一工具目录补齐文件名；不完整的本轮 Host 构建请求保存在 `host-native-incomplete/`，没有删除原生模块或改门禁。补齐后使用 `baseline-gate-prepared.log` 重跑。
- 普通权限运行中，`private-fs`、`ops`、`preflight`、`consumption` 的 symlink/命名管道夹具失败。管理员桥仅复测这四个文件，`baseline-privileged-fixtures.log` 为 **4 文件、290 passed / 2 skipped**，审计 `2a8b9e9c29ce40419172ce0b07482a37`，退出 0。最初两次桥内 pnpm 路径解析失败也保留；确认桥内实际工具路径后才运行成功，没有调整系统权限。
- 修改后同样四个文件的 `candidate-privileged-fixtures.log` 为 **4 文件、290 passed / 2 skipped**，审计 `8b66d9019e0942538d0ef0ec782113dd`，退出 0。两项原有跳过没有删去或当作 PASS；该补验不能把普通权限下的整条 gate 命令改记为成功。
- `baseline-focused.log`：源码修改前 4 文件合计 **56 passed / 1 failed**，其中受影响的 3 文件共 45 项全部通过。唯一失败是 `opencode-task-opencode-invocations.test.ts` 的 `UPGRADE.T08.915` 缺少隔离副本内的官方原生测试程序，堆栈为 `openCodeTestBinary` 的 `ENOENT`。随后用已有 `scripts/prepare-opencode-tests.py` 在本副本准备官方固定版本 `1.18.35`，脚本验证 archive integrity 和 executable SHA-256；没有复制其他 checkout 的活动 native 输出或使用真实 Agent 账户。该文件随后在候选全量 Node 运行中通过；这是隔离软件 fixture 结果，不是实际 Agent 账户验收。
- `baseline-search-browsers.log`：Chromium 4 项通过，另外 6 项因锁定的 Firefox/WebKit 可执行文件缺失而失败。初次下载未取得进展，改用当前系统已配置代理（仅作用于下载进程），保留旧浏览器版本。Firefox 准备后，`baseline-search-firefox.log` 的 3 项均因启动 `spawn UNKNOWN` 而失败；WebKit 下载仍未取得进展，已停止。没有改系统安全设置或放宽测试。原失败和未验状态均保留。

独立复核的动态覆盖边界：选定搜索用例覆盖单结果 Enter、Escape、输入框 ArrowDown 等行为；未把输入框 ArrowUp 和列表首尾循环宣称为已获独立动态覆盖。这些分支在本批保留原语句顺序并做最终逐项静态核对。

候选全量 Node 结果为 **572 文件：553 passed / 4 failed / 15 skipped；3596 用例：3479 passed / 87 failed / 30 skipped**，耗时 1956.20 秒。失败文件只有 `private-fs`（62）、`ops`（23）、`preflight`（1）、`consumption`（1）；逐条核对的 87 个 `Error:` 都是创建 symlink 的 `EPERM`，与修改前已观察到的失败一致。上述四文件的补验结果单列，不能与全量通过数相加或覆盖全量的退出 1。没有发现新的源码失败；其余条件跳过没有提升为通过。

本批结论限定为：三个源码简化已实施，受影响定向测试与 Chromium 交互通过，完整构建/静态门禁通过，独立静态复核无阻塞发现。普通权限 gate、额外浏览器以及未开展的平台/真实服务验收保持各自边界。合入当前主工作区前需要重新核对该工作区的后续变化与适用验证，不能把本记录当作整仓发布批准。

未编写三个补丁的 Host subagent 已独立逐项复核最终源码，未发现阻塞问题；没有在该复核中执行测试，不能冒充动态验收。结论绑定以下 SHA-256，后续源码改变必须重新复核：

| 文件 | SHA-256 |
| --- | --- |
| `apps/web/src/shared/search-dialog.tsx` | `b4aa1acc4f0628f8d1f3dd42de0db4133c23591b922f72fee3b3ac607df2984e` |
| `apps/gateway/src/modules/usage/application/service.ts` | `f372ccca73a3eb53c2f7709d0a530577121d1947a1ebf1db6700f28738ed1e9f` |
| `apps/gateway/src/modules/usage/application/quota-projection.ts` | `2f2773212d4c5f51d04c604e97048641943c3941b1483b9d70c61b1a1f1a83eb` |
