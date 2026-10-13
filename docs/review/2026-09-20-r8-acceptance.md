# r8 验收与修复（2026-09-20）

> 2026-09-22 并入 main：本文记录 09-20 分支上的 `used_tokens` / 金额候选。现行合同是 `used_percent` + `token_count`。并入时保留“非百分比不进旧进度条 / Tab5 百分比字段”的止错，没有把三类金额单位写回网关。

## 结论

**整体验收不通过；核心软件回归通过，不等于全端产品闭环完成。**

被验收提交：`b5cc797ad19c56aadd18603c99793c96e3eba1ae`，分支 `codex/ai-monitor-r8-integration`。在原集成 worktree 修复，未合并原仓 dirty 工作、未发布、未刷机。远端分支经 `git ls-remote` 确认指向该被验收提交。

- 核心合同较扎实：单位分列、币种参与身份、输入负例、旧百分比主键兼容、权限隔离都有实现和回归证据。
- 多端落地不完整：原提交扩展了核心与两个 HTML Demo，但原生 formatter、进度条和部分弱端消费者仍按百分比理解所有数值。旧 mock 通过没有覆盖本次新增语义。
- 报告准确性不合格：Harmony 原始失败被遗漏；watches 的 PARTIAL 被概括为全 0。截图数量和构建不能替代实际链路验收。
- 本轮修复后 Apple/Android 原生模拟器回归通过，Harmony 应用及测试 HAP 构建通过。但外部弱端、专用屏和真实环境仍有阻塞，不能宣称 GREEN。

本轮是当前会话对其他会话产物的审查，以及对自己修复的自检；没有调用新的独立验收代理，历史 C1 不转移为本轮独立 GREEN。

## 发现与处置

| 编号 | 严重度 | 发现 | 处置 / 状态 |
|---|---|---|---|
| F01 | P1 | Apple、Android、Harmony 实际 UI 为所有 usage 追加 `%`，金额/Token 也进入 0–100 进度条 | 已修：四 metric 分别显示；金额带币种并保留小数，未知保留未知；只有百分比绘制进度条。覆盖手机、平板、Apple Watch、BOOX/Wear 的共享路径 |
| F02 | P1 | Harmony→GT3 桥接和表端统一把 value 当百分比 | 已修：新增可选 `usage_label`，非百分比旧 `value` 置 null，避免旧表端误读；新表端显示单位。协议/逻辑测试通过，官方 HAP 未验 |
| F03 | P1 | Tab5 `parse_page_quota` 把所有 usage 写入百分比字段 | 已止错：旧控件只接受百分比/缺省 metric，拒收其他 metric；固件编译通过。**不是多单位 UI 完成**，完整展示仍待实施 |
| F04 | P1 | Q10、圆屏外部适配器仍把所有 value 当 `%`；Q10 先取整 | 未修改外部 dirty 副本。Q10 的 `ai-terminal/q10_monitor.py`、圆屏的 `mini/host/octoooo_projection.py` usage 分支均有源码实证。旧单测不覆盖多单位 |
| F05 | P1 | 弱端真实 PNG 请求失败，`verify-weak-surfaces.ts:43` 收到 409 | 两次实测失败（默认 Chrome、显式 Chrome for Testing）。直接调用生产 `htmlToPng(..., true)` 复现 `chrome screenshot timed out`。未用 mock 替代，未取消 profile 隔离或绕过授权/租约 |
| F06 | P1 | Harmony 被记录为 4/4 通过，实际第 5 项退出 1；watches 实际 PARTIAL | 已更正完成报告和 S3 记录。Harmony 实例目录为空，历史 emulator.log 明确实例不存在；phone 失败、pad 未运行。watches 当前重跑仍退出 2 / PARTIAL |
| F07 | P2 | schema 接受超过 JS 安全整数的 Token，而入口拒绝 | 已修 schema 上限 `9007199254740991`，补负例 |
| F08 | P1 | Aindle/Q10/圆屏实现仍在外部 dirty 副本，未包含在 b5cc797 | 未整包 stage 或覆盖；不能当成完整源码交付。需明确外部集成范围和固定基线后收口 |

外部源码位于工作区同级 `Aindle-r6-20260912-01a095b3`、`q10-lab-r6-20260912-01a095b3`、`round-agent-monitor-r6-20260912-01a095b3`。F05 渲染器为 Aindle 的 `packages/hub/src/png.ts`。这些路径不表示其内容已随本仓提交。

## 本轮验证

证据目录：`/tmp/octoooo-r8-acceptance.TjluA8`。退出码、日志 SHA-256、原生 results 路径及制品完整哈希见 [evidence JSON](2026-09-20-r8-acceptance-evidence.json)，日志内容已重新校验。

| 检查 | 实际结果 | 边界 |
|---|---|---|
| `pnpm lint && pnpm typecheck && pnpm test && pnpm test:contracts && pnpm test:browser:all && pnpm e2e && pnpm build` | 退出 0；61 文件 / 1221 tests，contracts 55，browser 135 | `core-final.log`；首次新增测试有 TS 类型错误，修正后重跑，首次失败保留于 `core.log` |
| `swift test` | 退出 0；15 tests | 包含新增单位、币种、未知、金额精度测试 |
| Android core 单测及 app/wear build/lint | 退出 0；core 10 tests | 两个 XML suite 均 0 failures/errors |
| `verify-surfaces.sh --platform apple --mode mock` | 退出 0；5/5 | 最终应用构建与完整原生模拟器 UI 回归 |
| `verify-surfaces.sh --platform android --mode mock` | 退出 0；4/4 | 手机、平板、Android 12 大字；并非 BOOX 实机 |
| `verify-surfaces.sh --platform watches --mode mock` | 退出 2；5 项成功、平台 PARTIAL | watchOS/Wear 回归及 GT3 协议/桥接单测通过；缺官方 GT3 HAP |
| Harmony `hvigorw … module=entry@default / entry@ohosTest … assembleHap` | 两次构建退出 0 | 最终 UI 代码及测试包编译；没有原生运行时通过证据 |
| `idf.py -C <candidate>/firmware/tab5 -B <candidate>/build/tab5 build`（绝对路径） | 退出 0 | ESP-IDF 5.5.5；`tab5-final.log`，未 flash |
| Q10 `python3 -m unittest ai-terminal/test_q10_monitor.py` | 退出 0；44 tests | 旧百分比/读态回归，不能关闭 F04 |
| `pnpm exec tsx scripts/verify-weak-surfaces.ts` | 退出 1；PNG 409 | F05 未关闭，未用替代 renderer 修绿 |
| Demo Chromium 场景遍历 | 15 页 / 238 场景，0 结构失败 | 动画完成后逐场景核 active id、资源加载、脚本错误、干净截图存在性；非人工逐像素验收 |

新增合同测试使用真实测试 Gateway HTTP：五份 usage（含同 metric 的 USD/CNY）通过 snapshot；仅授权 USD 后只含一个 key，delta 只返回该 key且保留单位；设备投影不泄露私有 account。原有撤销、无权限、跨版本门禁一并回归。

新单位专用覆盖为 Swift/Kotlin 单测、实际 Harmony/GT3 逻辑的 TypeScript 转译测试和 HTTP 集成测试。原生端到端合成服务器仍主要发送百分比；不能夸大为所有单位已在真实提供商和真机验收。

## 原始证据复核

- 25 个提交文件及 Git 对象存在；不能从文件数推出全端适配完成。
- 原 S3 四个平台全部 19 个单项日志与 results 的 SHA-256 一致。Harmony 的失败就在同一 results.json，不能只摘录成功项。
- 当前 `shots/` 238、`shots-clean/` 239，共 477；原报告 475 是早先数量。238 个声明场景都有干净截图，按实际清单核对而非只数总数。
- 人工查看桌面/手机恢复态、原生 Android 用量画面；示例中的 Token/金额分列。属于抽样视觉检查，不是 477 张人工全量签收，更非 15 个真实硬件验收。
- CORE candidate-14 manifest、历史基线与 delta 可读取；没有沿用旧 GREEN，也没有重新宣称对“20 个冲突全 OURS”的历史逐块语义裁决做了独立签收。
- 圆屏旧报告的 3 个 voice-health error 保留；没有在在途 dirty 语音环境上强行修改/重跑整套环境探测测试。不能仅凭文件 dirty 得出“非本轮引入”的因果结论，须固定外部基线后复现。

## 可选管理 Console 与发布边界

**r8 不是此前可选 Console 的完整交付。** 该集成提交没有 `/v2/owner/management` 与对应统一管理 UI；相关修改仍在原 `Octoooo` worktree 未提交工作中。未擅自把原仓助手、用量、设备等并行修改整体合入。

Console 原则不变：默认接入后可用，不打开 Console 也不受影响；主动进入后做设备/AI 清单、暂停/恢复、移除和权限管理。它应与默认数据通路解耦；Demo 的“设备/设置”导航不代表功能闭环。

在 F04/F05/F08、Harmony 原生运行时和专用屏完整多单位展示关闭前，**禁止称为全端完成或发布 GREEN**。旧 Q10/圆屏临时使用时只授权百分比 usage key，不能开放 Token/金额并容忍错误百分比。

真机安装/签名/flash、GT3 官方 HAP、外网 TLS、真实推送/来源、恢复演练、七天使用仍未完成。软件缺陷、环境缺失、物理及长期运行证据分别列出，不笼统称为“均非可代办”。

本轮仅提交当前 Octoooo 分支修复及验收记录，未推送、未 merge、未部署。GT3 单测生成的随机 message_id/fallback 已恢复本轮前状态；原有截图、浏览器链接、外部 dirty 工作保留。Apple 三个测试模拟器已回到本轮前 Shutdown 状态。

首次 Tab5 构建使用相对 `-B`，生成在候选外；已确认目录由本轮创建、工程路径指向本候选，将其完整移到证据目录 `tab5-first-build/` 保留。随后以绝对路径在候选内重新构建成功，evidence 中的最终固件哈希取自后者，不沿用旧产物。
