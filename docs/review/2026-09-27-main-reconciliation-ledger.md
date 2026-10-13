# 2026-09-27 文档与 commit 双向清单

文件清单全量；按合同、实现入口、变更与自动化证据进行双向核对，不声称穷尽所有运行状态或重新验证历史外部研究/真机。SHA256对应清单生成时字节，后续修复由最终Git提交追溯。

原始28个commit + 3个保存/合并commit；213份文档/资源（149 Markdown、15 JSON、16 SVG、14 PNG、4 HTML、15 TXT）。docs外的README、构建说明也包含在内。删除文件由commit侧记录。新审计报告/清单属于本轮产物，不混入原始输入。

## Commit → 文档/实现

| Commit | 主题 | 文档数 | 裁决 |
|---|---|---:|---|
| `b825ea18` | merge: integrate architecture while preserving current control and voice features | 77 | 合并全部本地候选；17处冲突按新功能授权与原架构分层兼容裁决，未直接选整侧。 |
| `481d7b59` | feat: preserve architecture and cross-platform delivery candidate | 22 | 保存架构工作树126个路径；新旧功能冲突由merge与本次修复处理。 |
| `62a1ad73` | fix: preserve pending hook status precedence candidate for integration | 0 | 保存入口主仓扫描候选；补持久hook水位及重启回归。 |
| `afb0c671` | docs: 二轮真机走查验收记录（GM800 全链路/Android 双端/鸿蒙锁屏受限） | 1 | 历史真机走查增量；仍保留 Harmony 锁屏限制，不由本次源码测试改写。 |
| `198604da` | fix: 真机走查暴露的三个缺口 | 0 | 保留 PCM file 路径、Android RECORD_AUDIO 与未连接禁录；整合修复 recorder context。 |
| `107f6529` | docs(surfaces): artifacts 改为主仓内本地目录 | 1 | artifacts 本地目录符合当前实物；更新 docs/05 的当前说明。 |
| `573869b0` | fix: 让 Apple 门禁跟上 iPad 翻页布局与新交互 | 0 | 保留 iPad plain button/contentShape 与分页交互；当前模拟器复验。 |
| `4f62fc5d` | feat: 语音输入 UI 多端对齐 + 各端语音/项目模式与在途工作集成 | 60 | 含语音/TTS/avatar/consumption/Feishu 等多主题；逐文档按对应主题对照；发现并修复来源身份/统计、Owner与跨Origin缺口。 |
| `251f7134` | fix: 让完整门禁在本机跑完 | 0 | 保留 maxWorkers=2；并发上限不改变通过断言，完整 gate 仍必跑。 |
| `0d04d96b` | merge: 并入 r8 验收记录，用量合同保持 token_count | 41 | 合并裁决保留 token_count，不恢复旧三货币单位。 |
| `ff6050e6` | feat: 收进语音项目会话、Linux 智慧屏与多端锁屏更新 | 17 | 保留项目会话、弱屏/锁屏与 Linux UI；unknown 禁重发，平台范围见文档。 |
| `19dc6be7` | feat: 智慧屏、本机会话扫描与 GM800 Linux 方案草案 | 23 | 保留三日扫描、GM800 独立产品与弱屏协议；扫描重启覆写 hook 问题本轮修复。 |
| `05d43283` | fix: correct r8 native usage units and reconcile acceptance evidence | 7 | 后续修正优先：原生 token_count、分钟/金额不互相冒充；schema与跨端反例保留。 |
| `b5cc797a` | feat: r8 集成候选——CORE 台账并入 + usage 三类单位合同 + 全端验证记录 | 13 | 历史候选的三单位合同已被05d4328纠正，不回滚新合同；旧验收标历史。 |
| `f02781fc` | docs: 产品中文名改为“手边”，替换 Siri 方案、品牌文档与入口说明中的“隧道” | 7 | 中文名手边/应用显示Anyvia一致；内部Octoooo标识保留兼容。 |
| `e05c5787` | docs: 新主标的官网主视觉位图 | 1 | 官网主视觉为宣传图；品牌状态说明更新。 |
| `d97c26d0` | feat: 接入 Siri 文本助手与 App Shortcuts | 9 | HTTP设备助手/AppIntents共用确认流程；修正方案未实施状态。 |
| `542aca61` | docs: 品牌策略完整版与设计执行规范（视觉翻译表、图表规范、主标系统） | 14 | 品牌策略与视觉规范为设计依据；市场/路线内容不充当已交付功能。 |
| `966444f9` | docs: 新主标的横幅与五设备界面示意位图 | 4 | 横幅和五设备示意完整登记；不充当五设备真机验收。 |
| `ba8e34c8` | docs: 新主标的品牌规范单页位图 | 1 | 品牌规范位图保持原稿；结合SVG核对开放A。 |
| `89048d91` | chore: 移除误随 git mv 入库的旧 A/V 位图（artifacts/ 为 gitignore 目录） | 0 | 删除旧A/V宣传图符合后续定稿；Git历史和备份仍可恢复。 |
| `326bb2df` | feat: 主标换为“开放的 A”并全量替换品牌、官网与 Web Surface 图标 | 23 | 开放A替换图标；生成/派生资产保留，不反改回旧A/V方案。 |
| `4dc7308f` | fix: 官网 header 改为通栏 sticky 结构，页脚增加 OctoLab 与 GitHub 外链 | 0 | 官网sticky/footer是展示页改动，与Gateway授权无关；保留。 |
| `f9f426a6` | feat: 官网切换为暖色版设计并整合自托管安装章节 | 0 | 暖色官网/自托管展示保留，示例运行命令核对现行Node要求。 |
| `1e49fcaf` | feat: 产品定名 Anyvia，改显示名与入口文档并加入品牌源文件 | 27 | Anyvia显示名与内部包名/协议兼容标识分开；不机械替换所有Octoooo。 |
| `ede927aa` | refactor: 原 AI_Monitor r6 原生候选并入主仓 surfaces/ | 17 | 原生源码迁入surfaces，合同符号链接指向主仓；文档旧外仓路径更新。 |
| `2caccd78` | feat: r7 设备入口中继与 iPhone 实机闭环记录 | 4 | 设备中继只代理白名单与认证；补上后续glance路径，历史iPhone记录保留。 |
| `df74525c` | feat: r7 来源健康、等待处理新鲜期、签名回调代理与执行记录 | 7 | 保留来源健康、30分钟等待期、签名回调与代理；源码/负例纳入完整gate。 |
| `14fa186a` | docs: r7 真实闭环方案与新会话 IMPL-PROMPT | 3 | r7计划由后续执行报告承接；七天/实体缺项仍未验，不假装重跑。 |
| `50b15344` | feat: 设备语音助手、来源任务 Web 视图、needs_attention 事项桥接与同步日志裁剪 | 14 | 语音助手、来源任务和同步裁剪保留；助手与项目Agent控制授权区分。 |
| `16f18567` | feat: consolidate r6 and device work with audited authorization fixes | 67 | r6对象授权/一致同步/设备候选为基线；保留原生token与unknown边界，当前gate覆盖回归。 |

完整SHA、每个commit的全部变更路径及文档反向映射见[机器可读清单](2026-09-27-main-reconciliation-inventory.json)。0份文档的修复由关联合同及本表补充说明，不为小修复制设计方案。

## 文档 → Commit/实施裁决

| 文档/资源 | 类型 | 对应 Commit | 实施主题/裁决 |
|---|---|---|---|
| [CONTRIBUTING.md](../../CONTRIBUTING.md) | 现行说明/合同 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [README.md](../../README.md) | 现行说明/合同 | `b825ea18` `4f62fc5d` `f02781fc` `1e49fcaf` `ede927aa` `16f18567` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [docs/00-inputs/2026-09-23-tts-avatar/README.md](../../docs/00-inputs/2026-09-23-tts-avatar/README.md) | 外部输入（不自动采纳） | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/00-inputs/2026-09-23-tts-avatar/pro-A.md](../../docs/00-inputs/2026-09-23-tts-avatar/pro-A.md) | 外部输入（不自动采纳） | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/00-inputs/2026-09-23-tts-avatar/pro-B.md](../../docs/00-inputs/2026-09-23-tts-avatar/pro-B.md) | 外部输入（不自动采纳） | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/01-background.md](../../docs/01-background.md) | 现行说明/合同 | `f02781fc` `1e49fcaf` `16f18567` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/02-inventory.md](../../docs/02-inventory.md) | 现行说明/合同 | `0d04d96b` `ff6050e6` `19dc6be7` `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/05-open-questions-and-next.md](../../docs/05-open-questions-and-next.md) | 现行说明/合同 | `b825ea18` `4f62fc5d` `0d04d96b` `ff6050e6` `19dc6be7` `b5cc797a` `d97c26d0` `ede927aa` `2caccd78` `df74525c` `16f18567` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [docs/06-glossary.md](../../docs/06-glossary.md) | 现行说明/合同 | `0d04d96b` `ff6050e6` `19dc6be7` `16f18567` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/08-runbook.md](../../docs/08-runbook.md) | 现行说明/合同 | `0d04d96b` `ff6050e6` `19dc6be7` `d97c26d0` `1e49fcaf` `ede927aa` `2caccd78` `df74525c` `50b15344` `16f18567` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [docs/11-existing-agent-terminals-plan.md](../../docs/11-existing-agent-terminals-plan.md) | 现行说明/合同 | `0d04d96b` `b5cc797a` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/16-watch-surface-plan.md](../../docs/16-watch-surface-plan.md) | 现行说明/合同 | `0d04d96b` `b5cc797a` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/21-daily-use-convergence-plan-Astra.md](../../docs/21-daily-use-convergence-plan-Astra.md) | 现行说明/合同 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md](../../docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md) | 方案/交接（按后续裁决） | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/P240_FEASIBILITY.md](../../docs/P240_FEASIBILITY.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [docs/README.md](../../docs/README.md) | 现行说明/合同 | `b825ea18` `481d7b59` `4f62fc5d` `0d04d96b` `ff6050e6` `19dc6be7` `05d43283` `d97c26d0` `1e49fcaf` `df74525c` `14fa186a` `50b15344` `16f18567` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [docs/architecture-delivery.md](../../docs/architecture-delivery.md) | 现行说明/合同 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/architecture-development.md](../../docs/architecture-development.md) | 现行说明/合同 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/brand/README.md](../../docs/brand/README.md) | 现行说明/合同 | `f02781fc` `542aca61` `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/anyvia-mark-black.svg](../../docs/brand/anyvia-mark-black.svg) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/anyvia-mark-white-on-black.svg](../../docs/brand/anyvia-mark-white-on-black.svg) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/anyvia-mark.svg](../../docs/brand/anyvia-mark.svg) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/chart-kit.html](../../docs/brand/chart-kit.html) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/chart-style.md](../../docs/brand/chart-style.md) | 现行说明/合同 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/design-translation.md](../../docs/brand/design-translation.md) | 现行说明/合同 | `f02781fc` `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-android-bg-fg.svg](../../docs/brand/export/anyvia-android-bg-fg.svg) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-favicon-16.png](../../docs/brand/export/anyvia-favicon-16.png) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-favicon-180.png](../../docs/brand/export/anyvia-favicon-180.png) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-favicon-192.png](../../docs/brand/export/anyvia-favicon-192.png) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-favicon-32.png](../../docs/brand/export/anyvia-favicon-32.png) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-favicon-512.png](../../docs/brand/export/anyvia-favicon-512.png) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-favicon.svg](../../docs/brand/export/anyvia-favicon.svg) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-ios-dark-1024.png](../../docs/brand/export/anyvia-ios-dark-1024.png) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-ios-dark.svg](../../docs/brand/export/anyvia-ios-dark.svg) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-ios-light-1024.png](../../docs/brand/export/anyvia-ios-light-1024.png) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-ios-light.svg](../../docs/brand/export/anyvia-ios-light.svg) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-watch-mono-1024.png](../../docs/brand/export/anyvia-watch-mono-1024.png) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/export/anyvia-watch-mono.svg](../../docs/brand/export/anyvia-watch-mono.svg) | 视觉/示意资源 | `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/mark-system.html](../../docs/brand/mark-system.html) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/raster/anyvia-banners-source.png](../../docs/brand/raster/anyvia-banners-source.png) | 视觉/示意资源 | `966444f9` `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/raster/anyvia-brand-sheet.png](../../docs/brand/raster/anyvia-brand-sheet.png) | 视觉/示意资源 | `ba8e34c8` `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/raster/anyvia-hero.png](../../docs/brand/raster/anyvia-hero.png) | 视觉/示意资源 | `e05c5787` `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/raster/anyvia-readme-hero.png](../../docs/brand/raster/anyvia-readme-hero.png) | 视觉/示意资源 | `966444f9` `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/raster/anyvia-social-banner.png](../../docs/brand/raster/anyvia-social-banner.png) | 视觉/示意资源 | `966444f9` `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/raster/anyvia-ui-boards.png](../../docs/brand/raster/anyvia-ui-boards.png) | 视觉/示意资源 | `966444f9` `326bb2df` `1e49fcaf` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/strategy/01-competitor-map.svg](../../docs/brand/strategy/01-competitor-map.svg) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/strategy/02-strategy-to-visual.svg](../../docs/brand/strategy/02-strategy-to-visual.svg) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/strategy/03-90-day-roadmap.svg](../../docs/brand/strategy/03-90-day-roadmap.svg) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/strategy/04-swot-tows.svg](../../docs/brand/strategy/04-swot-tows.svg) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/strategy/05-value-ladder.svg](../../docs/brand/strategy/05-value-ladder.svg) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/strategy/06-journey.svg](../../docs/brand/strategy/06-journey.svg) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/strategy/07-180-day-roadmap.svg](../../docs/brand/strategy/07-180-day-roadmap.svg) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/strategy/08-overview.svg](../../docs/brand/strategy/08-overview.svg) | 视觉/示意资源 | `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/brand/strategy/2026-09-16-brand-strategy.md](../../docs/brand/strategy/2026-09-16-brand-strategy.md) | 现行说明/合同 | `f02781fc` `542aca61` | 品牌/宣传：保留开放A和手边定名；位图是宣传示意；修正新版仍待生成的旧状态；不将设计图当运行验收 |
| [docs/contracts/1.2.0/README.md](../../docs/contracts/1.2.0/README.md) | 现行说明/合同 | `b825ea18` `481d7b59` `0d04d96b` `19dc6be7` `05d43283` `b5cc797a` `df74525c` `50b15344` `16f18567` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [docs/contracts/1.2.0/delta-page.schema.json](../../docs/contracts/1.2.0/delta-page.schema.json) | 机器合同/证据 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/contracts/1.2.0/snapshot-page.schema.json](../../docs/contracts/1.2.0/snapshot-page.schema.json) | 机器合同/证据 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/contracts/1.2.0/source-observation-input.schema.json](../../docs/contracts/1.2.0/source-observation-input.schema.json) | 机器合同/证据 | `b825ea18` `4f62fc5d` `0d04d96b` `19dc6be7` `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/contracts/1.2.0/source-observation.schema.json](../../docs/contracts/1.2.0/source-observation.schema.json) | 机器合同/证据 | `b825ea18` `4f62fc5d` `0d04d96b` `19dc6be7` `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/contracts/1.2.0/sync-item.schema.json](../../docs/contracts/1.2.0/sync-item.schema.json) | 机器合同/证据 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/contracts/1.2.0/usage-view.schema.json](../../docs/contracts/1.2.0/usage-view.schema.json) | 机器合同/证据 | `0d04d96b` `19dc6be7` `05d43283` `b5cc797a` `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/contracts/README.md](../../docs/contracts/README.md) | 现行说明/合同 | `0d04d96b` `b5cc797a` `50b15344` `16f18567` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [docs/contracts/event-envelope.schema.json](../../docs/contracts/event-envelope.schema.json) | 机器合同/证据 | `b825ea18` `4f62fc5d` `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/contracts/quota.schema.json](../../docs/contracts/quota.schema.json) | 机器合同/证据 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/contracts/voice-assistant.md](../../docs/contracts/voice-assistant.md) | 现行说明/合同 | `0d04d96b` `19dc6be7` `d97c26d0` `df74525c` `50b15344` | 助手/Siri：Siri 已落盘状态对齐 d97c26d；音频/文本设备入口说明对齐白名单；确认与业务副作用继续分离 |
| [docs/device-evidence-template.json](../../docs/device-evidence-template.json) | 机器合同/证据 | `0d04d96b` `ff6050e6` `19dc6be7` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/device-surface-kit/README.md](../../docs/device-surface-kit/README.md) | 现行说明/合同 | `0d04d96b` `19dc6be7` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [docs/device-surface-kit/html/L49-android-smart-display.html](../../docs/device-surface-kit/html/L49-android-smart-display.html) | 视觉/示意资源 | `0d04d96b` `19dc6be7` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/device-surface-kit/html/index.html](../../docs/device-surface-kit/html/index.html) | 视觉/示意资源 | `0d04d96b` `19dc6be7` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/device-surface-kit/octoooo.devices.md](../../docs/device-surface-kit/octoooo.devices.md) | 现行说明/合同 | `0d04d96b` `ff6050e6` `19dc6be7` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/device-surface-kit/octoooo.layouts.md](../../docs/device-surface-kit/octoooo.layouts.md) | 现行说明/合同 | `0d04d96b` `19dc6be7` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/p240_button_map.md](../../docs/p240_button_map.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [docs/p240_hub_reverse.md](../../docs/p240_hub_reverse.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [docs/p240_usb_inventory.md](../../docs/p240_usb_inventory.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [docs/plan/2026-09-09-personal-multi-surface-integration-plan-IMPL-PROMPT.md](../../docs/plan/2026-09-09-personal-multi-surface-integration-plan-IMPL-PROMPT.md) | 方案/交接（按后续裁决） | `16f18567` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/plan/2026-09-09-personal-multi-surface-integration-plan.md](../../docs/plan/2026-09-09-personal-multi-surface-integration-plan.md) | 方案/交接（按后续裁决） | `16f18567` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/plan/2026-09-15-real-loop-r7-plan-IMPL-PROMPT.md](../../docs/plan/2026-09-15-real-loop-r7-plan-IMPL-PROMPT.md) | 方案/交接（按后续裁决） | `14fa186a` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/plan/2026-09-15-real-loop-r7-plan.md](../../docs/plan/2026-09-15-real-loop-r7-plan.md) | 方案/交接（按后续裁决） | `14fa186a` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/plan/2026-09-16-assistant-usage-plan.md](../../docs/plan/2026-09-16-assistant-usage-plan.md) | 方案/交接（按后续裁决） | `0d04d96b` `19dc6be7` | 助手/Siri：Siri 已落盘状态对齐 d97c26d；音频/文本设备入口说明对齐白名单；确认与业务副作用继续分离 |
| [docs/plan/2026-09-16-siri-shortcuts-plan-IMPL-PROMPT.md](../../docs/plan/2026-09-16-siri-shortcuts-plan-IMPL-PROMPT.md) | 方案/交接（按后续裁决） | `f02781fc` `d97c26d0` | 助手/Siri：Siri 已落盘状态对齐 d97c26d；音频/文本设备入口说明对齐白名单；确认与业务副作用继续分离 |
| [docs/plan/2026-09-16-siri-shortcuts-plan.md](../../docs/plan/2026-09-16-siri-shortcuts-plan.md) | 方案/交接（按后续裁决） | `f02781fc` `d97c26d0` | 助手/Siri：Siri 已落盘状态对齐 d97c26d；音频/文本设备入口说明对齐白名单；确认与业务副作用继续分离 |
| [docs/plan/2026-09-20-optional-management-console.md](../../docs/plan/2026-09-20-optional-management-console.md) | 方案/交接（按后续裁决） | `0d04d96b` `19dc6be7` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/plan/2026-09-21-gm800-linux-display-plan.md](../../docs/plan/2026-09-21-gm800-linux-display-plan.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` `0d04d96b` `ff6050e6` | GM800/Linux：保留弱屏身份、显式授权、PCM支持及网络恢复；host检查与既有真机记录分开；新走查覆盖旧未配对叙述 |
| [docs/plan/2026-09-21-gm800-linux-display-proposal.md](../../docs/plan/2026-09-21-gm800-linux-display-proposal.md) | 方案/交接（按后续裁决） | `0d04d96b` `ff6050e6` `19dc6be7` | GM800/Linux：保留弱屏身份、显式授权、PCM支持及网络恢复；host检查与既有真机记录分开；新走查覆盖旧未配对叙述 |
| [docs/plan/2026-09-21-voice-project-conversations-IMPL-PROMPT.md](../../docs/plan/2026-09-21-voice-project-conversations-IMPL-PROMPT.md) | 方案/交接（按后续裁决） | `0d04d96b` `ff6050e6` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/plan/2026-09-21-voice-project-conversations.md](../../docs/plan/2026-09-21-voice-project-conversations.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` `0d04d96b` `ff6050e6` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/plan/2026-09-22-anyvia-research-convergence.md](../../docs/plan/2026-09-22-anyvia-research-convergence.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/plan/2026-09-22-codex-remote-feishu-borrowing-assessment-Astra.md](../../docs/plan/2026-09-22-codex-remote-feishu-borrowing-assessment-Astra.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/plan/2026-09-22-codex-remote-feishu-borrowing-assessment.fable.md](../../docs/plan/2026-09-22-codex-remote-feishu-borrowing-assessment.fable.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/plan/2026-09-22-codex-remote-feishu-file-inventory-Astra.md](../../docs/plan/2026-09-22-codex-remote-feishu-file-inventory-Astra.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/plan/2026-09-22-cross-surface-tts-avatar-PRO-REVIEW-PROMPT.md](../../docs/plan/2026-09-22-cross-surface-tts-avatar-PRO-REVIEW-PROMPT.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/plan/2026-09-22-cross-surface-tts-avatar.md](../../docs/plan/2026-09-22-cross-surface-tts-avatar.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/plan/2026-09-22-modular-architecture.md](../../docs/plan/2026-09-22-modular-architecture.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/plan/2026-09-23-native-first-agent-attention.md](../../docs/plan/2026-09-23-native-first-agent-attention.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 来源/注意力：保留观察与原生答复分离；修复 hook 状态重启持久性及旧请求 tombstone 迁移；未闭合原生来源不称可答复 |
| [docs/plan/2026-09-23-voice-runtime-borrowing-assessment.md](../../docs/plan/2026-09-23-voice-runtime-borrowing-assessment.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/plan/2026-09-23-yousage-borrowing-assessment.md](../../docs/plan/2026-09-23-yousage-borrowing-assessment.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 消耗/统计：按实际多来源实施更新说明；修复 YoUsage 身份、日界、token 分量及 reader 元数据；保留未知与现金边界；补设备 glance 入口 |
| [docs/plan/2026-09-24-agent-attention-root-cause-and-config.md](../../docs/plan/2026-09-24-agent-attention-root-cause-and-config.md) | 方案/交接（按后续裁决） | `b825ea18` `4f62fc5d` | 来源/注意力：保留观察与原生答复分离；修复 hook 状态重启持久性及旧请求 tombstone 迁移；未闭合原生来源不称可答复 |
| [docs/plan/2026-09-24-voice-ui-surface-alignment.md](../../docs/plan/2026-09-24-voice-ui-surface-alignment.md) | 方案/交接（按后续裁决） | `b825ea18` `afb0c671` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/profiles/feishu-private-channel.md](../../docs/profiles/feishu-private-channel.md) | 现行说明/合同 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/profiles/r6-surfaces.md](../../docs/profiles/r6-surfaces.md) | 现行说明/合同 | `0d04d96b` `ff6050e6` `19dc6be7` `d97c26d0` `ede927aa` `2caccd78` `df74525c` `16f18567` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/profiles/usage-consumption.md](../../docs/profiles/usage-consumption.md) | 现行说明/合同 | `b825ea18` `4f62fc5d` | 消耗/统计：按实际多来源实施更新说明；修复 YoUsage 身份、日界、token 分量及 reader 元数据；保留未知与现金边界；补设备 glance 入口 |
| [docs/profiles/voice-assistant-onboarding.md](../../docs/profiles/voice-assistant-onboarding.md) | 现行说明/合同 | `0d04d96b` `ff6050e6` `19dc6be7` `d97c26d0` `50b15344` | 助手/Siri：Siri 已落盘状态对齐 d97c26d；音频/文本设备入口说明对齐白名单；确认与业务副作用继续分离 |
| [docs/review/2026-09-05-main-consolidation-Astra.md](../../docs/review/2026-09-05-main-consolidation-Astra.md) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-05-watch-lite-deferred-p2-Astra.md](../../docs/review/2026-09-05-watch-lite-deferred-p2-Astra.md) | 历史证据/实施记录 | `0d04d96b` `b5cc797a` `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-05-watch-lite-readback-Astra.md](../../docs/review/2026-09-05-watch-lite-readback-Astra.md) | 历史证据/实施记录 | `0d04d96b` `b5cc797a` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-08-core-daily-deferred-p2-Astra.md](../../docs/review/2026-09-08-core-daily-deferred-p2-Astra.md) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-08-core-daily-readback-Astra.md](../../docs/review/2026-09-08-core-daily-readback-Astra.md) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-08-core-o1-run-checklist-Astra.md](../../docs/review/2026-09-08-core-o1-run-checklist-Astra.md) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-08-watch-lite-w0-history-archive-Astra.md](../../docs/review/2026-09-08-watch-lite-w0-history-archive-Astra.md) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-09-ai-monitor-gt3-integration-assessment.md](../../docs/review/2026-09-09-ai-monitor-gt3-integration-assessment.md) | 历史证据/实施记录 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-12-knowledge-pack-reconciliation.md](../../docs/review/2026-09-12-knowledge-pack-reconciliation.md) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-12-r6-C1-candidate.md](../../docs/review/2026-09-12-r6-C1-candidate.md) | 历史证据/实施记录 | `16f18567` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-13-main-reconciliation.md](../../docs/review/2026-09-13-main-reconciliation.md) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-13-r6-duplicate-consolidation.md](../../docs/review/2026-09-13-r6-duplicate-consolidation.md) | 历史证据/实施记录 | `16f18567` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-13-r6-final-candidate.md](../../docs/review/2026-09-13-r6-final-candidate.md) | 历史证据/实施记录 | `16f18567` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-15-knowledge-pack-followup.md](../../docs/review/2026-09-15-knowledge-pack-followup.md) | 历史证据/实施记录 | `50b15344` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-15-r7-execution.md](../../docs/review/2026-09-15-r7-execution.md) | 历史证据/实施记录 | `2caccd78` `df74525c` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/2026-09-16-assistant-usage-execution.md](../../docs/review/2026-09-16-assistant-usage-execution.md) | 历史证据/实施记录 | `0d04d96b` `19dc6be7` | 助手/Siri：Siri 已落盘状态对齐 d97c26d；音频/文本设备入口说明对齐白名单；确认与业务副作用继续分离 |
| [docs/review/2026-09-16-siri-execution.md](../../docs/review/2026-09-16-siri-execution.md) | 历史证据/实施记录 | `d97c26d0` | 助手/Siri：Siri 已落盘状态对齐 d97c26d；音频/文本设备入口说明对齐白名单；确认与业务副作用继续分离 |
| [docs/review/2026-09-20-r8-acceptance-evidence.json](../../docs/review/2026-09-20-r8-acceptance-evidence.json) | 历史证据/实施记录 | `0d04d96b` `05d43283` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-20-r8-acceptance.md](../../docs/review/2026-09-20-r8-acceptance.md) | 历史证据/实施记录 | `0d04d96b` `05d43283` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-20-r8-completion-report.md](../../docs/review/2026-09-20-r8-completion-report.md) | 历史证据/实施记录 | `0d04d96b` `05d43283` `b5cc797a` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-20-r8-integration-startup.md](../../docs/review/2026-09-20-r8-integration-startup.md) | 历史证据/实施记录 | `0d04d96b` `b5cc797a` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-20-r8-s2-demo-coverage.md](../../docs/review/2026-09-20-r8-s2-demo-coverage.md) | 历史证据/实施记录 | `0d04d96b` `b5cc797a` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-20-r8-s3-native-mock.md](../../docs/review/2026-09-20-r8-s3-native-mock.md) | 历史证据/实施记录 | `0d04d96b` `05d43283` `b5cc797a` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-20-r8-s4-specialized-surfaces.md](../../docs/review/2026-09-20-r8-s4-specialized-surfaces.md) | 历史证据/实施记录 | `0d04d96b` `b5cc797a` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [docs/review/2026-09-22-architecture-acceptance-review-IMPL-PROMPT.md](../../docs/review/2026-09-22-architecture-acceptance-review-IMPL-PROMPT.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-acceptance-review.md](../../docs/review/2026-09-22-architecture-acceptance-review.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-consolidated-final-IMPL-PROMPT.md](../../docs/review/2026-09-22-architecture-consolidated-final-IMPL-PROMPT.md) | 历史证据/实施记录 | `481d7b59` `4f62fc5d` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-consolidated-final.md](../../docs/review/2026-09-22-architecture-consolidated-final.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` `4f62fc5d` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-continuation-execution.md](../../docs/review/2026-09-22-architecture-continuation-execution.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-continuation-review-IMPL-PROMPT.md](../../docs/review/2026-09-22-architecture-continuation-review-IMPL-PROMPT.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-continuation-review.md](../../docs/review/2026-09-22-architecture-continuation-review.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-environment-handoff.md](../../docs/review/2026-09-22-architecture-environment-handoff.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-p0-p1-execution.md](../../docs/review/2026-09-22-architecture-p0-p1-execution.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-p0-p1-review-IMPL-PROMPT.md](../../docs/review/2026-09-22-architecture-p0-p1-review-IMPL-PROMPT.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-p0-p1-review.md](../../docs/review/2026-09-22-architecture-p0-p1-review.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-p2-execution.md](../../docs/review/2026-09-22-architecture-p2-execution.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-p2-review-IMPL-PROMPT.md](../../docs/review/2026-09-22-architecture-p2-review-IMPL-PROMPT.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-architecture-p2-review.md](../../docs/review/2026-09-22-architecture-p2-review.md) | 历史证据/实施记录 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [docs/review/2026-09-22-im-entry-C0-result-Astra.md](../../docs/review/2026-09-22-im-entry-C0-result-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-C0-review-Astra.md](../../docs/review/2026-09-22-im-entry-C0-review-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-C1-C3-CLOSURE-PROMPT-Astra.md](../../docs/review/2026-09-22-im-entry-C1-C3-CLOSURE-PROMPT-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-C1-C3-IMPL-PROMPT-Astra.md](../../docs/review/2026-09-22-im-entry-C1-C3-IMPL-PROMPT-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-C1-C3-closure-Astra.md](../../docs/review/2026-09-22-im-entry-C1-C3-closure-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-C1-C3-closure-review-Astra.md](../../docs/review/2026-09-22-im-entry-C1-C3-closure-review-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-C1-C3-result-Astra.md](../../docs/review/2026-09-22-im-entry-C1-C3-result-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-C1-C3-review-Astra.md](../../docs/review/2026-09-22-im-entry-C1-C3-review-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-IMPL-PROMPT-Astra.md](../../docs/review/2026-09-22-im-entry-IMPL-PROMPT-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-REAL-ACCEPTANCE-PROMPT-Astra.md](../../docs/review/2026-09-22-im-entry-REAL-ACCEPTANCE-PROMPT-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-consolidated-final-Astra.md](../../docs/review/2026-09-22-im-entry-consolidated-final-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-22-im-entry-real-platform-result-Astra.md](../../docs/review/2026-09-22-im-entry-real-platform-result-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-23-consumption-ambient-result.md](../../docs/review/2026-09-23-consumption-ambient-result.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 消耗/统计：按实际多来源实施更新说明；修复 YoUsage 身份、日界、token 分量及 reader 元数据；保留未知与现金边界；补设备 glance 入口 |
| [docs/review/2026-09-23-consumption-implementation-result.md](../../docs/review/2026-09-23-consumption-implementation-result.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 消耗/统计：按实际多来源实施更新说明；修复 YoUsage 身份、日界、token 分量及 reader 元数据；保留未知与现金边界；补设备 glance 入口 |
| [docs/review/2026-09-23-consumption-navigation-result.md](../../docs/review/2026-09-23-consumption-navigation-result.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 消耗/统计：按实际多来源实施更新说明；修复 YoUsage 身份、日界、token 分量及 reader 元数据；保留未知与现金边界；补设备 glance 入口 |
| [docs/review/2026-09-23-consumption-plan-review.md](../../docs/review/2026-09-23-consumption-plan-review.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 消耗/统计：按实际多来源实施更新说明；修复 YoUsage 身份、日界、token 分量及 reader 元数据；保留未知与现金边界；补设备 glance 入口 |
| [docs/review/2026-09-23-im-entry-owned-runtime-result-Astra.md](../../docs/review/2026-09-23-im-entry-owned-runtime-result-Astra.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 受控 Agent/飞书：保留最新原生有效策略与一次额度/unknown 门禁；现行配置文档对齐09-23实测；历史模型调用账本保留，本次无真实调用 |
| [docs/review/2026-09-23-tts-avatar-IMPL-PROMPT.md](../../docs/review/2026-09-23-tts-avatar-IMPL-PROMPT.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/review/2026-09-23-tts-avatar-REMEDIATION-PROMPT.md](../../docs/review/2026-09-23-tts-avatar-REMEDIATION-PROMPT.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/review/2026-09-23-tts-avatar-code-review.md](../../docs/review/2026-09-23-tts-avatar-code-review.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/review/2026-09-23-tts-avatar-consolidated-final.md](../../docs/review/2026-09-23-tts-avatar-consolidated-final.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/review/2026-09-23-tts-avatar-implementation-result.md](../../docs/review/2026-09-23-tts-avatar-implementation-result.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [docs/review/2026-09-24-native-first-attention-implementation.md](../../docs/review/2026-09-24-native-first-attention-implementation.md) | 历史证据/实施记录 | `b825ea18` `4f62fc5d` | 来源/注意力：保留观察与原生答复分离；修复 hook 状态重启持久性及旧请求 tombstone 迁移；未闭合原生来源不称可答复 |
| [docs/review/main-reconciliation/alternative-paths.json](../../docs/review/main-reconciliation/alternative-paths.json) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/main-reconciliation/commits.json](../../docs/review/main-reconciliation/commits.json) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/main-reconciliation/documents.json](../../docs/review/main-reconciliation/documents.json) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/main-reconciliation/main-private-history.json](../../docs/review/main-reconciliation/main-private-history.json) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/main-reconciliation/private-history.json](../../docs/review/main-reconciliation/private-history.json) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [docs/review/tab5-evidence.md](../../docs/review/tab5-evidence.md) | 历史证据/实施记录 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [examples/claude-code/README.md](../../examples/claude-code/README.md) | 现行说明/合同 | `16f18567` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [experiments/usage-consumption/README.md](../../experiments/usage-consumption/README.md) | 现行说明/合同 | `b825ea18` `4f62fc5d` | 消耗/统计：按实际多来源实施更新说明；修复 YoUsage 身份、日界、token 分量及 reader 元数据；保留未知与现金边界；补设备 glance 入口 |
| [experiments/watch-lite/AINDLE-REFERENCE.md](../../experiments/watch-lite/AINDLE-REFERENCE.md) | 现行说明/合同 | `16f18567` | 核心/同步/恢复：按现行合同与源码校验；旧读态不表示原任务结束；对象授权、版本与恢复门禁保留；历史验收不冒充当前 |
| [experiments/watch-lite/README.md](../../experiments/watch-lite/README.md) | 现行说明/合同 | `16f18567` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [firmware/README.md](../../firmware/README.md) | 现行说明/合同 | `50b15344` `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/CMakeLists.txt](../../firmware/ai-passport/CMakeLists.txt) | 构建/上游资料 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/README.md](../../firmware/ai-passport/README.md) | 现行说明/合同 | `b825ea18` `4f62fc5d` `50b15344` `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/assets/WAKE_MUSIC.md](../../firmware/ai-passport/assets/WAKE_MUSIC.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/components/bsp/CMakeLists.txt](../../firmware/ai-passport/components/bsp/CMakeLists.txt) | 构建/上游资料 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/components/bsp/LOCAL_CHANGES.md](../../firmware/ai-passport/components/bsp/LOCAL_CHANGES.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/fonts/OFL.txt](../../firmware/ai-passport/fonts/OFL.txt) | 构建/上游资料 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/fonts/README.md](../../firmware/ai-passport/fonts/README.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/main/CMakeLists.txt](../../firmware/ai-passport/main/CMakeLists.txt) | 构建/上游资料 | `b825ea18` `4f62fc5d` `50b15344` `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/main/font-characters.txt](../../firmware/ai-passport/main/font-characters.txt) | 构建/上游资料 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/main/small-font-characters.txt](../../firmware/ai-passport/main/small-font-characters.txt) | 构建/上游资料 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/ai-passport/tests/CMakeLists.txt](../../firmware/ai-passport/tests/CMakeLists.txt) | 构建/上游资料 | `b825ea18` `4f62fc5d` `50b15344` `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/shared/fonts/OFL.txt](../../firmware/shared/fonts/OFL.txt) | 构建/上游资料 | `b825ea18` `4f62fc5d` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/tab5/CMakeLists.txt](../../firmware/tab5/CMakeLists.txt) | 构建/上游资料 | `b825ea18` `4f62fc5d` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/tab5/README.md](../../firmware/tab5/README.md) | 现行说明/合同 | `b825ea18` `4f62fc5d` `50b15344` `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/tab5/components/m5stack_tab5/API.md](../../firmware/tab5/components/m5stack_tab5/API.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/tab5/components/m5stack_tab5/CMakeLists.txt](../../firmware/tab5/components/m5stack_tab5/CMakeLists.txt) | 构建/上游资料 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/tab5/components/m5stack_tab5/README.md](../../firmware/tab5/components/m5stack_tab5/README.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [firmware/tab5/main/CMakeLists.txt](../../firmware/tab5/main/CMakeLists.txt) | 构建/上游资料 | `b825ea18` `4f62fc5d` `50b15344` `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [protocol/README.md](../../protocol/README.md) | 现行说明/合同 | `b825ea18` `481d7b59` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [surfaces/HuaWei_GT3/PROJECT_REQUIREMENTS.md](../../surfaces/HuaWei_GT3/PROJECT_REQUIREMENTS.md) | 现行说明/合同 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/HuaWei_GT3/README.md](../../surfaces/HuaWei_GT3/README.md) | 现行说明/合同 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/HuaWei_GT3/desktop/README.md](../../surfaces/HuaWei_GT3/desktop/README.md) | 现行说明/合同 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/HuaWei_GT3/desktop/requirements.txt](../../surfaces/HuaWei_GT3/desktop/requirements.txt) | 构建/上游资料 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/HuaWei_GT3/docs/2026-09-09-octoooo-integration-proposal.md](../../surfaces/HuaWei_GT3/docs/2026-09-09-octoooo-integration-proposal.md) | 现行说明/合同 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/HuaWei_GT3/docs/M1.md](../../surfaces/HuaWei_GT3/docs/M1.md) | 现行说明/合同 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/HuaWei_GT3/docs/compat.md](../../surfaces/HuaWei_GT3/docs/compat.md) | 现行说明/合同 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/HuaWei_GT3/protocol/README.md](../../surfaces/HuaWei_GT3/protocol/README.md) | 现行说明/合同 | `ede927aa` | 分层/独立交付：保留分层；补回新 stdio/受限控制策略、关闭等待与事务边界；旧 attention 迁移不重播 uncertain；仓外包/双 Origin/边界检查 |
| [surfaces/HuaWei_GT3/protocol/version.md](../../surfaces/HuaWei_GT3/protocol/version.md) | 现行说明/合同 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/HuaWei_GT3/watch/README.md](../../surfaces/HuaWei_GT3/watch/README.md) | 现行说明/合同 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/README-r6.md](../../surfaces/README-r6.md) | 现行说明/合同 | `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/README.md](../../surfaces/README.md) | 现行说明/合同 | `b825ea18` `481d7b59` `107f6529` `0d04d96b` `ff6050e6` `19dc6be7` `ede927aa` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
| [surfaces/linux/display/CMakeLists.txt](../../surfaces/linux/display/CMakeLists.txt) | 构建/上游资料 | `0d04d96b` `ff6050e6` | GM800/Linux：保留弱屏身份、显式授权、PCM支持及网络恢复；host检查与既有真机记录分开；新走查覆盖旧未配对叙述 |
| [surfaces/linux/display/README.md](../../surfaces/linux/display/README.md) | 现行说明/合同 | `b825ea18` `481d7b59` `4f62fc5d` `0d04d96b` `ff6050e6` | GM800/Linux：保留弱屏身份、显式授权、PCM支持及网络恢复；host检查与既有真机记录分开；新走查覆盖旧未配对叙述 |
| [surfaces/linux/display/packaging/apt-bootstrap.txt](../../surfaces/linux/display/packaging/apt-bootstrap.txt) | 构建/上游资料 | `0d04d96b` `ff6050e6` | GM800/Linux：保留弱屏身份、显式授权、PCM支持及网络恢复；host检查与既有真机记录分开；新走查覆盖旧未配对叙述 |
| [tests/firmware/tab5-render/CMakeLists.txt](../../tests/firmware/tab5-render/CMakeLists.txt) | 构建/上游资料 | `50b15344` `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [tools/avatar-decoder/README.md](../../tools/avatar-decoder/README.md) | 现行说明/合同 | `b825ea18` `4f62fc5d` | 语音/TTS/形象：新录音/UI优先于旧架构 companion 无录音说法；跨 Origin 资源补齐；独立 Owner 入口；历史 NOT_ACCEPTED/真机缺项保留 |
| [tools/p240_hid_probe/README.md](../../tools/p240_hid_probe/README.md) | 现行说明/合同 | `16f18567` | 设备/固件：保留产品独立工具链、设备故障与恢复证据；C host/协议检查不代替刷写或物理验收 |
| [web/design-demos/approved-demo/README.md](../../web/design-demos/approved-demo/README.md) | 现行说明/合同 | `16f18567` | 入口/运维：现行入口改指09-27记录、/owner与Node22.13；区分源码合并、实际部署和既有设备报告 |
| [web/design-demos/octoooo-surfaces/README.md](../../web/design-demos/octoooo-surfaces/README.md) | 现行说明/合同 | `16f18567` | 原生端/共享协议：迁入路径对齐 surfaces；token_count保留且不恢复旧 monetary 三单位；Android共享录音/产品隔离，Apple核心与模拟器验证 |
