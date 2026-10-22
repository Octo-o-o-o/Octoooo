# Anyvia 文档入口

[电池设备状态标识规范](brand/design-translation.md#电池设备状态标识统一规范2026-10-20)：所有有电池的设备默认在各页面右上角展示电量与网络信号融合标识；真实采样，明确区分低电、充电、断网和未知。

[最近两周主线整合与双向核对（10-20）](review/2026-10-20-main-reconciliation.md)：本机分支/副本盘点、252 条历史提交与 2398 个文档路径索引、代码与文档裁决、Windows HTTPS 实例绑定、跨端回归与独立审查。历史设备安装、完整产品验收、记忆需求门槛及多设备 SLO 分开记录。

[全局前端录音规范](brand/design-translation.md#跨端录音统一规范2026-10-19)：所有录音入口默认最长 180 秒，必须展示随真实麦克风音量变化且清晰可见的动效，并明确显示计时、停录、核对、发送与失败状态。已适配终端与真机验收分别记录。

[记忆检索与演进方案（10-17）](plan/2026-10-17-memory-retrieval-and-evolution.md)及[交叉评审](review/2026-10-17-memory-retrieval-cross-review.md)：研究已定稿；[10-18 离线探针与续作](implementation/2026-10-18-memory-retrieval-continuation.md)已进入主线，需求/收益门槛仍未成立、P1 未启动；向量与 Reflection 暂缓，不覆盖现有 SLO FAIL。

[记忆检索本地筛查（10-18）](implementation/2026-10-18-memory-retrieval.md)、[历史样本](implementation/2026-10-18-memory-retrieval-history.md)、[来源对应](implementation/2026-10-18-memory-retrieval-correspondence.md)、[双预算/资源](implementation/2026-10-18-memory-retrieval-local-labels.md)及[oMLX实测](implementation/2026-10-18-memory-retrieval-omlx.md)：已核8个原始任务及版本，完成本地Qwen3.5-9B两遍标注与共享身份2000 token／16KiB公平编译。前轮[36组诊断](implementation/2026-10-18-memory-retrieval-label-repair.md)及最新[19组历史补证](implementation/2026-10-18-memory-retrieval-history-completion.md)：原8查询不变，扩展104池37可判/67unknown；原19仍未判，实际完整预算历史直接支持缺口0，真实语料资源也有FAIL，P1未启动；最终gate为2593通过/59跳过。SLO既有FAIL保留，私人材料本地加密。[最新独立审查](review/2026-10-18-memory-retrieval-history-completion-review.md)仅覆盖离线方法，不代表产品验收。

[19组再现性与资源修复（10-18续）](implementation/2026-10-18-memory-retrieval-stability-performance.md)：固定payload20/20原样复现，失败分类校准未应用；原19仍unknown。8份真实语料warm资源守门通过，冷构建及旧峰值单列；专项31通过，全仓2601通过/59跳过/1失败仍未关闭。真实完整预算直接支持缺口仍0，P1未启动。[独立复评](review/2026-10-18-memory-retrieval-stability-performance-review.md)只覆盖当前离线修复，旧FAIL保留。

[记忆检索门禁续作（10-18）](implementation/2026-10-18-memory-retrieval-continuation.md)：已用真实TLS反例定位旧Host测试ACK竞态，在原30秒内等待完成与回执确认；不改生产协议。冻结来源结论不变时，仅修审计仍只覆盖1个直接支持任务/家族，不能满足P1需求收益门槛。本轮gate为2603通过/59跳过，旧失败保留；[独立复评](review/2026-10-18-memory-retrieval-continuation-review.md)无阻塞，P1仍未启动。

当前未提交候选（2026-10-19续作，main a486527a）：排队心跳与撤销的竞态已修复，新本地DMG完成32项隔离安装验证；14项本地required通过。最新同候选四拓扑仍全部FAIL：两非浏览器各11000任务/220000 ACK、控制错误0但SLO失败；两浏览器分别在7000/4000任务后缺终局覆盖，后续窗口NOT_RUN。两项仅局部改善的性能试验均撤回，PG kernel恢复原字节；SLO主导根因未闭合，未完成本次本地目标。见[当前执行记录](review/2026-10-12-multi-device-cloud-execution.md#local-continuation-20261019)、[使用指南](multi-device-cloud-usage.md)、[运维与恢复](multi-device-cloud-operations.md)。无提交、推送、部署、日用实例修改或真实付费资源。

本地整合与磁盘清理后的[一个续作 Prompt](plan/2026-10-13-multi-device-cloud-CONTINUE.md)及[最新清理/整合事实](review/2026-10-13-local-consolidation/README.md)。

当前关联项目：[Anyvia 与 Anyvia Assistant](project-relationship.md)；[Windows 双仓测试 prompt](windows-two-repositories-test-prompt.md)。

> 2026-09-16 显示名由 Octoooo 改为 Anyvia。CLI、环境变量、协议头、bundle id 与目录名未改；历史文档中的 Octoooo 指同一项目。

现行实现与运维从本页进入。带日期的评审、交接和原始输入保留其历史语义，不把旧状态当成当前状态，也不把方案当成已实现功能。

本周双向核对与最新修复见 [10-02 核对记录](review/2026-10-02-week-reconciliation.md)及[逐路径清单](review/2026-10-02-week-reconciliation-ledger.md)。当前主线状态见 [09-29 模块化底座执行记录](review/2026-09-29-modular-foundation-execution.md)；[09-27 整合与双向审计](review/2026-09-27-main-reconciliation.md)及[逐项清单](review/2026-09-27-main-reconciliation-ledger.md)为历史记录。开发与贡献从 [合同二开与本地检查](architecture-development.md)、[CONTRIBUTING](../CONTRIBUTING.md)、[合同包](../protocol/README.md)进入；菜单栏 App 首次引导、离线 npm 安装、仓外运行与回滚见[发行说明](architecture-delivery.md)。Mac 公证制品和验收边界见同页；Windows 源码已合入 main（`pnpm build:windows` / CI `windows-desktop.yml`），宿主验证结果见 [2026-09-27 Windows 验证记录](2026-09-27-windows-validation.md)，Windows 设备执行入口见[Windows 打包 Prompt](2026-09-27-windows-desktop-build-prompt.md)。

09-22 架构的[首轮实施](review/2026-09-22-architecture-p0-p1-execution.md)、[P2](review/2026-09-22-architecture-p2-execution.md)、[连续实施复核](review/2026-09-22-architecture-continuation-review.md)和[验收复核](review/2026-09-22-architecture-acceptance-review.md)是历史过程记录；其中“当前候选/下一步整合”不再代表主线尚未合并。后续物理设备、签名和真实服务验收仍遵循[环境清单](review/2026-09-22-architecture-environment-handoff.md)。本次源码整合及模拟器检查不关闭这些平台正式发布前的验收项。

| 入口 | 用途 |
|---|---|
| [多设备 Agent 调度与云端完整架构定稿（10-11）](plan/2026-10-11-multi-device-agent-cloud-architecture.md) · [完整实施Prompt](plan/2026-10-12-multi-device-agent-cloud-IMPL-PROMPT.md) · [双subagent交叉评审](review/2026-10-12-multi-device-cloud-cross-review.md) | 一个完整目标：Agent Host、自动调度、多租户、远程审批、可靠投递、托管执行、灾备与验收；Pro双轮复核及两名fresh subagent交叉评审完成；完整I0–I8交接、A01–A31验收与恢复边界已落盘；候选已整合到本地 main，最新完整性能仍 FAIL，当前事实见[执行记录](review/2026-10-12-multi-device-cloud-execution.md) |
| [模块化与开源工程底座最终方案（09-29）](plan/2026-09-29-modular-open-source-foundation.md) · [完整实施Prompt](plan/2026-09-29-modular-open-source-foundation-IMPL-PROMPT.md) · [交叉审查](review/2026-09-29-modular-foundation-cross-review.md) | 当前源码与旧P0–P8核查；5个workspace单元与AF00–AF08全程路线。三次Pro研究后，经1个subagent交叉审查并由宿主修订；新会话按Prompt连续实施，不逐阶段确认。授权范围内本地候选已实施；补充Linux arm64全量门禁和macOS x64/Rosetta交付、双架构DMG31项走查；实际阶段/证据/外部缺口统一见[AF执行记录](review/2026-09-29-modular-foundation-execution.md)，整体未完成 |
| [B1 可靠纯通知合同](../protocol/docs/contracts/source-delivery/README.md) | 来源隔离、事务幂等、受理查询与 pending 恢复；默认关闭、已并入 main（2026-10-01）、未部署；提供方本地 required 检查已通过，消费方自身准入与真实启用未执行；最新证据见 artifacts/b1-provider/2026-10-01/required-quota |
| [模块化底座 ADR](adr/0001-modular-foundation.md) · [未发布变更](../CHANGELOG.md) · [平台目录](platform-catalogue.json) | 实际技术裁决、兼容/回退、构建与真实设备/签名边界；许可和支持承诺未自动生效 |
| [HTTP/WS/CLI/IM 入口清单](api-entrypoints.json) | 当前入口、actor、领域写表上界与副作用；运行时权限仍由实现与负例门禁约束，写表为声明的上界，不等于每个授权分支都已执行 |
| [OpenAPI](../protocol/docs/api/openapi.json) / [AsyncAPI](../protocol/docs/api/asyncapi.json) / [合同索引](../protocol/docs/api/contract-index.json) | 从运行时路由与入口清单生成；未绑定响应 schema 的操作仍明确保留 wire 覆盖缺口 |
| [多端待确认与交互方案（09-23 定稿）](plan/2026-09-23-native-first-agent-attention.md) · [根因与最小接入增补（09-24）](plan/2026-09-24-agent-attention-root-cause-and-config.md) | 原机优先的观察/答复分离、三档设置；已融合 Fable 增补并修正根因强度。A0/A1 首批本地候选与自检已完成，见 canonical §11/§12（13 来源 HITL 覆盖与缺口）；未启用全局 hook、未部署，真实原生交互和各端后台展示待验；2026-10-01 会话活动时间候选见该方案 §13 |
| [Usage AI 消耗接入方案（09-23）](plan/2026-09-23-yousage-borrowing-assessment.md) | YoUsage/开源借鉴裁决、token与参考成本独立域、授权/UI/阶段验收；首批CodexBar + Web已实现、独立复核/完整本地门禁通过；默认关闭未部署 |
| [Usage AI 消耗启用说明](profiles/usage-consumption.md) / [首批验收](review/2026-09-23-consumption-implementation-result.md) / [多端导航验收](review/2026-09-23-consumption-navigation-result.md) / [设备概览验收](review/2026-09-23-consumption-ambient-result.md) | 固定读取器、明确日志根、OWNER授权、故障回滚及验证边界 |
| [实时语音运行时接入方案（09-23）](plan/2026-09-23-voice-runtime-borrowing-assessment.md) | Qwen 等六项目源码/文档研究、双 Pro 报告融合、复用现有 AgentInput/PresentationService；已推进内部会话边界候选，尚未装配实时 Provider/UI、未部署 |
| [多 Agent、多设备架构终稿（09-22）](review/2026-09-22-architecture-consolidated-final.md) · [首轮实施交接](review/2026-09-22-architecture-consolidated-final-IMPL-PROMPT.md) | 两份外部方案与 Fable 建议源码裁决；扩展边界、全平台归属、问题回报、验收/回滚及首轮实施交接；替代同日旧提案；架构候选已于 09-27 合并 main，现行验证见主线整合记录 |
| [IM 入口融合终稿](review/2026-09-22-im-entry-consolidated-final-Astra.md) / [C0 结果](review/2026-09-22-im-entry-C0-result-Astra.md) / [C0 复核](review/2026-09-22-im-entry-C0-review-Astra.md) / [首版连续实施 Prompt](review/2026-09-22-im-entry-C1-C3-IMPL-PROMPT-Astra.md) | 本主题唯一方案入口；C0 已复核；C1–C3 受限候选已完成[复核与四项修复](review/2026-09-22-im-entry-C1-C3-review-Astra.md)，最新见[收尾复核](review/2026-09-22-im-entry-C1-C3-closure-review-Astra.md)与[真实验收 Prompt / 信息表](review/2026-09-22-im-entry-REAL-ACCEPTANCE-PROMPT-Astra.md)，本轮见[连续收尾结果](review/2026-09-22-im-entry-C1-C3-closure-Astra.md)，原交接为[连续收尾 Prompt](review/2026-09-22-im-entry-C1-C3-CLOSURE-PROMPT-Astra.md)；完整 C3 续问/steer 仍关闭。见[运行合同与手册](profiles/feishu-private-channel.md)及[实施结果](review/2026-09-22-im-entry-C1-C3-result-Astra.md)；[正式应用及部分真实私聊验收](review/2026-09-22-im-entry-real-platform-result-Astra.md)已完成；[stdio 受控实例及协议修复](review/2026-09-23-im-entry-owned-runtime-result-Astra.md)已实现，07:39 最新 gate 1359/48；模型累计 5/8，真实飞书新会话原消息结果闭环、一次性额度拒绝、重启查询与撤权通过；补关 Goals/多代理等默认能力，完整 C3 仍关闭，手机完成显示已由本人确认；合成查询/中文分页/分项撤权已真实补验，未部署常驻 Gateway |
| [主线整合与双向核对（09-27）](review/2026-09-27-main-reconciliation.md) | 当前核对范围、缺陷裁决、门禁、review 和发布状态 |
| [r8 验收记录（09-20）](review/2026-09-20-r8-acceptance.md) | 历史记录。当时的三类金额单位没有进入现行合同；现行用量是 `used_percent` 与 `token_count`。该轮 Harmony 运行时、弱端和专用屏边界未关闭 |
| [资料包对照（09-12）](review/2026-09-12-knowledge-pack-reconciliation.md) · [r6 后复核（09-15）](review/2026-09-15-knowledge-pack-followup.md) | ChatGPT 资料包 24 环节与 Demo 的逐项裁决；09-15 记录 r6 之后仍成立的缺口、本次实施与未采纳项 |
| [决策与时间线](05-open-questions-and-next.md) | 已定方向及后续修订，以最新日期为准 |
| [运行手册](08-runbook.md) | 本机启动、配对、授权、备份与恢复 |
| [可选管理面补齐](plan/2026-09-20-optional-management-console.md) | 设备与 AI 接入清单、暂停/恢复、权限编辑及本轮验收范围；本地候选，未部署 |
| [全端 TTS 与用户自制形象融合终稿（09-23）](review/2026-09-23-tts-avatar-consolidated-final.md) · [实施结果](review/2026-09-23-tts-avatar-implementation-result.md) · [一次性实施 Prompt](review/2026-09-23-tts-avatar-IMPL-PROMPT.md) | 唯一现行方案；第十七轮已复核 Tab5 性能候选，补验断线恢复与录音/BGM 切换，修复低栈余量，C6 RPC 版本确认为 1.4.1。最终固件、历史长稳与未闭合边界见[现行评审](review/2026-09-23-tts-avatar-code-review.md)。前端适配另行处理；历史整体仍 NOT_ACCEPTED；源码已由 `4f62fc5` 收入 main，真机/长稳验收缺口保留 |
| [GM800 Linux 智慧屏方案](plan/2026-09-21-gm800-linux-display-plan.md) | 已定稿：独立弱屏 + Qt LinuxFB。2026-09-21 真机 LinuxFB 出图、网关可达；能力门未整体通过 |
| [核心协议](contracts/README.md) | 1.0/1.1 兼容和语音/用量边界 |
| [语音项目与任务会话方案＋实施 Prompt](plan/2026-09-21-voice-project-conversations.md) | 独立检查、双参考对照、项目新会话/原会话续问、queue/steer；本地候选，隔离原生与 iOS 模拟器已验，未部署 |
| [语音输入 UI 多端对齐方案（09-24）](plan/2026-09-24-voice-ui-surface-alignment.md) | anyvia-voice-pad-demo 为基线的分阶段对齐：iPad 主目标，Android 智慧屏/GM800 对齐，Android 伴随端、HarmonyOS 新增语音，Tab5/Passport 扩展项目模式；已由 `4f62fc5` 实施，`198604d` 补充走查修复；各端未闭合验收见方案和主线整合记录 |
| [设备语音助手契约](contracts/voice-assistant.md) | 能力协商、audio 上传与终态、助手查询、确认执行、迟到与隐私 |
| [语音助手设备接入](profiles/voice-assistant-onboarding.md) | 新设备适配接口、参考实现、诊断与分层验收清单 |
| [r6 增量协议](contracts/1.2.0/README.md) | 1.2 资源、对象授权、快照和增量 |
| [多端边界](profiles/r6-surfaces.md) | 各项目客户端、TLS、推送与 C2 未验事项 |
| [固件](../firmware/README.md) | Tab5 与 Passport 独立构建及历史真机记录 |
| [个人多端方案](plan/2026-09-09-personal-multi-surface-integration-plan.md) | r6 产品方向与范围；源码状态以当前核对为准 |
| [r7 真实闭环方案](plan/2026-09-15-real-loop-r7-plan.md) · [交接 prompt](plan/2026-09-15-real-loop-r7-plan-IMPL-PROMPT.md) · [执行记录](review/2026-09-15-r7-execution.md) | 从软件全绿到真实来源/设备/通知/恢复/七天日用；D1–D11 完成定义与 2026-09-15 逐项状态、仍待完成项 |
| [Siri / 快捷指令接入方案](plan/2026-09-16-siri-shortcuts-plan.md) · [交接 prompt](plan/2026-09-16-siri-shortcuts-plan-IMPL-PROMPT.md) · [执行记录](review/2026-09-16-siri-execution.md) | 已实施：设备入口 HTTP 文本助手、iOS App Shortcuts 与中文别名；P2 已在 iPhone Air 上跑通语音查询 |
| [助手用量查询](plan/2026-09-16-assistant-usage-plan.md) · [执行记录](review/2026-09-16-assistant-usage-execution.md) | 文本助手增加只读 `usage.overview`；现网已重启，iPhone Air 已装 1.0.3，HTTP 用量查询已验。2026-09-20 起 CodexBar `devin`、`grok`（Grok Build）与 `zai`（GLM）进入用量投影。2026-09-21 起网关扫描官方 Kimi Code / ZCode 及 DSH、CodeBuddy、OpenCode、Qwen、Qoder 等本机会话；Kimi / GLM 只投影订阅百分比，无订阅的 agent 投影 24h/7d token，同一 agent 内多 Provider 分账户展示 |
| [P240 可行性](P240_FEASIBILITY.md) | 音频、按键实测与尚不支持的功能 |

`00-inputs/` 是参考输入；`review/` 是带日期的历史证据与新审查；`device-surface-kit/` 和 `image2code/` 是合成设计材料。设计图不能证明原生实现、物理设备或真实来源完成。旧报告中的控制面绝对路径和 ignored artifact 只在当时本机有效，源码仓库不公开私有证据或凭据。历史架构剩余验收与整合准备：见 [连续实施记录追加段](review/2026-09-22-architecture-continuation-execution.md#剩余验收与整合准备2026-09-22-追加)，历史整合候选在 `artifacts/architecture-acceptance-integration/`；代码验收基线在 `artifacts/architecture-acceptance-review/`，包含当时后续文档与 Harmony 顺序补验的历史完整候选在 `artifacts/architecture-simulator-continuation/`。

最近一次一周源码整合、双向追踪、修复与验证见[10月4日核对报告](review/2026-10-04-week-reconciliation.md)。历史方案/设备/发布状态保持其各自证据边界。

多设备专项的当前操作入口见[多设备使用指南](multi-device-cloud-usage.md)与[运维/恢复指南](multi-device-cloud-operations.md)，结果以[唯一实施记录](review/2026-10-12-multi-device-cloud-execution.md)和仓外证据为准；全范围未完成。

2026-10-14 续作：公共完整门禁和适用本地平台检查已通过；基础及实际同步备库 full SLO 已通过；100 浏览器参与的两组完整 SLO 仍 FAIL，详见[当前实施记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-14-当前-main-本地续作公共门禁通过完整组合性能仍-fail)。

2026-10-14 追加三轮与远程 main 整合：保留刷新修复，性能实验回退；合并候选完整公共门禁、包消费与本地发行候选通过，完整浏览器 SLO 仍 FAIL。Git整合、推送和未验条件见[唯一实施记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-14-追加三轮与授权-git-整合)。

2026-10-15 历史复验：四对同库控制区分同步提交与准入，固定图只读原路径减为一次 SQL 往返。该轮普通／同步 SLO 通过及组合缺覆盖均为当时事实；当前结果已由文首 10-16 复验更新，原证据仍见[同一执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-15-同步提交与准入分离对照及只读往返修复)。

2026-10-16 历史轮次（E3）：三项局部性能试验经完整负载反证后撤回；保留等待分项诊断、同 PG 时钟测试参照及撤权观测收尾修正。当前四组均 11000 tasks／220000 ACK，两浏览器各 11000 原生 Paint，组合故障／重连／撤权／同步全表收敛已覆盖，但仅同步组本地 SLO 通过，普通主库故障及两浏览器仍 FAIL。完整公共 gate、94 Node／47 PG 等本地检查通过；Actions 预算及真实外部验收独立记录。详细逐窗口结果见[最新执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-16-浏览器等待分解与完整负载复验)。本轮没有提交、推送、部署或修改日用服务。

### 2026-10-19 等待链续作

原请求等待链新增独立单位/组/PID、实际准入、socket/解析、scheduler/Hub时序。保留调度租约有界批次和Hub按租户串行合并两项局部修复；当前同候选四拓扑仍FAIL，不能宣称SLO主导根因已经闭合。14项必需本地门和新桌面隔离32项通过。原始结果、限制及恢复证据见[本轮报告](/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/slo-chain-20261019T034439Z-743d46/REPORT.md)。

最新本地容量／等待链、三项性能候选撤回及桌面固定摘要构建结论，见 [多设备执行记录](review/2026-10-12-multi-device-cloud-execution.md) 的“2026-10-19 整链容量预算与逐请求等待链”。四拓扑 SLO 仍未通过。
