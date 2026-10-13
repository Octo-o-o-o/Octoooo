# 2026-09-27 main 整合与双向核对

状态：**本轮主线整合、双向审计、缺陷修复、一个 subagent 独立复核、本地验收、GitHub 源码同步和本地 worktree/分支清理已完成。**用户于 2026-09-27 明确授权本轮以本地验证代替 GitHub CI，暂不等待其所述的 10 月 1 日恢复。远端 CI 的未执行/失败历史保留，不记作通过。

源码候选 `e1822a309ea8e4cd73dadc1bfa6d0c1cf6222272` 及其文档收尾提交 `333c41d30861a079f2658e1c34d36607584a687c` 均在干净 HEAD 上通过全部本地门禁并已推送。后一提交的完整门禁是 `closeout-gate`（1521 项 + Chromium 62 项）、`closeout-package`、`closeout-delivery`、`closeout-boundaries` 和 `git diff --check`，全部 exit 0。当前收尾仅修改本记录，源码与该已验提交相同，复用其测试证据并单独检查文档差异和清理状态。

[Actions run 36290748742](https://github.com/Octo-o-o-o/Octoooo/actions/runs/36290748742) 的三个 job 因账户付款/支出额度未开始执行；按本次授权，它不再阻塞此次交付和清理。针对该 blocked run 未再修改 GitHub 付款、额度或工作流配置，也没有安排自动重跑。

## 范围与逐项清单

范围为 2026-09-13 00:00:00 +08:00 至本轮固定输入清单：所有本地分支可达的 28 个 commit、两个 worktree 的未提交改动及 3 个保存/合并提交。以 Git 历史而非 checkout mtime 判定日期。全部 213 份文档/资源分别登记：149 Markdown、15 JSON、16 SVG、14 PNG、4 HTML、15 TXT；删除文件在 commit 侧记录。

- [文档 → commit/实现、commit → 文档逐项表](2026-09-27-main-reconciliation-ledger.md)
- [完整路径、SHA256、完整 commit SHA 和变更路径](2026-09-27-main-reconciliation-inventory.json)

先核对现行合同与实现，再用 commit 变更反查合同、说明、历史记录及测试。旧输入、旧 Prompt、设计图不自动成为现行需求；后续明确裁决优先。表中主题级裁决与实现路径为每份文档提供追溯，不声称重新验证所有外部研究结论、历史真机过程或穷尽所有运行状态。14 PNG 解码、16 SVG/XML、15 JSON 解析通过；4 HTML 经 Chromium 渲染无 JS 错误，全部图片/页面组合图已目视核对。历史本机绝对路径和部分上游资料链接不是可分发证据，保留其原意，不伪造缺失文件。

## 整合与恢复

入口 main 为 `afb0c67158ffb76be8481a0e94f61eb8dd8529a1`。唯一其他本地分支 `codex/architecture-p0-p1` 的旧 HEAD `251f7134dd29623b29090979e996958b108d069f` 已是 main 祖先，但 worktree 中 126 个路径仍有未提交候选。主仓候选保存为 `62a1ad7`，架构候选保存为 `481d7b5`，17 处冲突逐项裁决后合并为 `b825ea1`。这些提交证明保存/合并，不代表发布门禁通过。

原始 binary patch、未提交/未跟踪文件压缩包、Git bundle 和 SHA256 保存在仓库外 `../Octoooo-recovery-20260927/`。Harmony `.idea` 为本机 IDE 状态，已备份并忽略。保留 vendored cJSON 原始字节与摘要，仅限定排除其上游空白告警。架构工作树的 9027 个 artifact（1,025,879,937 字节）已逐文件复制并校验，两个同路径不同内容文件单独存入恢复目录，没有覆盖主仓证据。另已将 336 个 ignored 制品/测试输出打包并逐文件校验（归档 69,069,759 字节），恢复目录内有摘要。全部本地分支提交都已包含在已推送 main 中；依赖和编译缓存可重建。获得本地验收授权后，再次核对 9027 个 artifact 和 336 个制品与备份的 SHA256 一致，并确认分支为远端 main 祖先；已用 Git 删除旧 worktree 与 `codex/architecture-p0-p1`，主仓仅保留 main。恢复目录未删除。

## 问题与裁决

| 问题 | 对齐方向与处理 | 验证位置 |
|---|---|---|
| 旧架构分层覆盖较新的飞书受控运行 | 保留分层并迁移 stdio target、prepare、restrictDevice、原生有效策略、grant 指纹、事务后派发、失效事件与退出等待；以较新的权限合同为准 | AgentInput/Codex/飞书定向回归与完整 gate |
| 旧架构 Android companion 无录音说法与 09-24/25 需求冲突 | 保留共享录音及运行时权限；修复 `RecordingPlatform.create(context)`；Firebase 仍只属于 companion | Android 两产品构建、lint、模拟器 |
| 新旧 attention outbox 丢失未完成请求 | 启动时迁移旧 pending，复用 Activity/事件；sending/uncertain 保持 uncertain 不自动重播；尊重请求 tombstone 与 session end；保留旧表 | attention 迁移、去重、重启测试 |
| scan 在重启后覆盖刚收到的 Stop/注意力 hook | hook 水位持久化并在事务内更新；扫描按 hook 时间/状态裁决，不依赖内存 Map | Gateway 重启及新旧观察回归 |
| 静态 Web 拆分漏消费/TTS、Node 导入读 document、owner 测试用错入口 | Gateway URL 延迟读配置，消费/TTS 路由走配置 origin，补 CORS header；owner 凭据仅 `/owner`；SDK 收到 423 立即清缓存 | 双 Origin 仓外浏览器、SDK 撤权测试 |
| YoUsage 累计更正 100→80→120 被累加成 140 | 同日替换贡献，跨日冻结前日基线；source 变化移除旧贡献，断链不猜测历史差额；保留输入/输出分量，金额用整数 microusd | 15 项消费测试覆盖同日/跨日/断链；source 变化另经 reviewer 隔离反例核对 |
| 已知金额与未知金额混合后误称完整 | 保留已知小计及 partial；cost-only 的未知记录也标 partial；未知不补零；reader、scope、cost_basis 取真实来源，YoUsage 不假称牌价 | 缺价、cost-only、混合来源反例 |
| 读取路径/日界可变、UI 将旧数据称为今日 | 固定 YoUsage 根与 rules-v3 身份，读取前后验身份，支持分钟日界；呈现 stale/failure/partial/时区日界，使用最近统计日 | 配置身份、04:30 日界及浏览器回归 |
| 仓外 Gateway 缺 avatar decoder，Linux CI 无解码隔离 | 打包 runtime 解码资源；隔离自检探针指真实包内模块；显式 Docker 镜像可在 Linux 使用，bwrap 绑定真实 Node 路径；CI 构建镜像 | 仓外真实 1px PNG 打包上传、完整 gate |
| Node 与 pnpm、现行入口/品牌/已实施状态冲突 | 构建要求 Node 22.13+；更新 Siri、语音、架构、飞书、消费与运维入口；Web 标题/图标改 Anyvia；历史未验保留 | 文档与变更反向清单 |
| Android UI 计数及产品覆盖遗漏 | companion 明确选择 6+3 项合成测试，排除 2 项真实条件测试；新增 display 独立 1 项 runner/统一入口，清除任务自有模拟器中的旧 fixture 应用数据，再预授予 display 运行时权限 | phone/pad 各 9，Android 12 大字体 9，display 1 |
| display 合成网关按 ambient 错给只读；大字体配对按钮未滚到可见区 | fixture 仅对 display-* 增加显式已读，消费资格仍排除 ambient；新增点击能力断言；配对前收起键盘、滚动并断言可见；每项测试在 Activity 创建前清旧绑定，并验证新增审批与凭据；保留失败现场 | display 已读次数/关闭不忽略/重连/撤权；大字体完整业务断言 |

## 一个 subagent 的独立交叉 review

仅调用同一个 `integration_review`，覆盖权限/迁移/统计/仓外交付/CI/文档一致性，后续复核仍用此 agent。其首轮提出五项实质问题：累计更正重复计算、缺价小计伪完整、发行包缺 decoder、自报今日/完整、Linux 隔离与 CI 缺口，均按上表修复并逐项复核关闭。补充发现的 cost-only partial 和 cost_basis 元数据也已修复。

reviewer 独立运行首批 4 个 suite / 38 项检查，并独立运行消费 15 项，确认反例已修复；随后源码/断言复核未发现新增实质阻断。最后追加的 Android runner/fixture/可见性修正另由同一 reviewer 核对。独立结论限于其实际审查范围，不冒充 213 份文档每句重新研究、全平台真机或远端 CI。

## 本机验证记录

所有 runner 日志和真实退出码在 `artifacts/reconciliation-20260927/`；原生详细日志/截图在 `surfaces/artifacts/r6/`。

| 检查 | 已观察结果与证据 |
|---|---|
| 完整 `pnpm gate`（第三轮，review 修复前） | exit 0；88 suites / 1520 项，Chromium 2 suites / 62 项；包含 lint/typecheck/client一致性/e2e/build。保留为中途记录，不复用为最终提交结论 |
| 最终干净源码提交完整门禁 | `e1822a3` 的 `release-gate-third` exit 0：88 suites / 1521 项，Chromium 2 suites / 62 项；lint/typecheck/client一致性/e2e/build 全通过 |
| 最终仓外及边界门禁 | `release-package`、`release-delivery`、`release-boundaries` 和 `git diff --check` 均 exit 0；`release-receipt.json` 绑定 SHA、清洁状态和日志摘要 |
| review 定向回归 | 3 suites / 88 项 exit 0；后续消费 15 项 exit 0 |
| `test:architecture-package` | exit 0，仓外 Node/browser/C host 与行为向量 |
| `test:delivery` 第四轮 | exit 0，仓外包、双 Origin、消费授权与真实 avatar 解码上传；产物 `artifacts/architecture-delivery-1jFE0h` |
| Swift core | 28 项通过；Apple clear-lifecycle 检查通过 |
| iPad / iPhone Air 模拟器 | 各 12 UI + 7 presentation 项通过，各 6 项真实设备/服务条件跳过；不将跳过算通过 |
| watchOS / Wear | watchOS 2 项通过；Wear 1 项通过（`wear-fresh`） |
| Android build/lint/unit/test APK | 10 个命令 exit 0；随后测试 APK 变更重新构建通过 |
| Android companion | phone/pad 各 9 项；Android 12 + 1.6 大字体 9 项最终通过，见 `companion-isolated`、`android12-isolated` |
| Android display | 独立 1 项通过，见 `display-fresh`；`install -g` 预授予可授予运行时权限，不能证明首次权限弹窗交互 |
| Linux | C++ host compile-tests exit 0；本次没有 Qt/GM800 实机重建 |
| 文档资产 | JSON/XML/PNG 解析及 4 HTML 渲染通过，视觉组合图已核对 |

失败历史保留：首次安装因 pnpm 无 TTY exit 1，改用 CI=true 冻结安装后通过；首轮类型检查发现合并类型错误并修复。gate 第一轮 Node 顶层 document 失败，第二轮 3 个 owner 浏览器入口失败，第三轮通过。delivery 第二轮因 fixture 未给消费强授权失败，修正后通过。Android 首次构建因 recorder context 失败；UI 最初实际 OK(11) 却被旧硬编码 6 拒绝，修正为 9 项明确选择。display 先被权限弹窗挡住，再发现 fixture 缺 read scope；两项均已修正。Android 12 多次暴露未滚动配对按钮/异步层级窗口，单纯等待未解决；增加可见性后仍出现旧绑定恢复；IME Default 诊断亦失败，未当成产品通过。最终逐用例清绑定并断言新审批/凭据，关闭键盘后滚动，phone/pad/Android12 各完整 9 项通过。最终干净 HEAD 第一轮 `release-gate` 又发现 Gateway 静态页断言仍期待 OCTOOOO（87 suites/1520 项通过、1 项失败）；第二轮把断言误写为全大写 ANYVIA，仍失败；核对实际 HTML 后改为精确 `<title>Anyvia</title>`，定向通过后另跑完整门禁。所有旧失败文件保持原退出码。

## 未替代的验收与发布边界

本轮不调用真实 Agent/模型或发送真实 IM，不刷写设备、不安装常驻 Gateway、不修改全局 hook。历史模型调用次数、unknown、TTS `NOT_ACCEPTED`、Tab5 长稳、原生答复和真实渠道缺项继续有效。Harmony 签名/模拟器、Linux Qt、物理设备/后台推送/七天使用与正式平台发布门禁没有由本次主线测试关闭。公共许可证/维护人仍待 owner 决策，不影响本次已有私有 GitHub 仓库的源码同步。

本地检查通过后已普通 push main，未 force push。根据用户后续授权，以本地门禁完成本轮验收，旧 worktree 与分支已清理，恢复资料保留。完成范围是本轮代码/文档整合与本地验收，不代表历史真机或远端 CI 全绿。
