# 2026-09-12 资料包阅读、裁决与实施对应

本次完整阅读 `Octoooo_Session_Knowledge_Pack_2026-09-11`，结合当前源码与 CORE 独立候选核对后，实施了**正式 Web 用量入口、用量采样可靠性与隐私修复、演示任务计数修正**。没有新增运行依赖，也没有把演示或旧交接 prompt 当成全量跨平台施工授权。

状态：**本次范围的软件候选通过自检，未 commit / push / 部署，未做独立验收。** 不宣称 r5 S0–S5、15 台设备、原 Agent 会话接入或七天日用已完成。

## 1. 阅读覆盖与依据

- 57 个文件全部覆盖：47 个 Markdown、2 个 HTML、7 个 PNG、1 个 JSON。
- 19 份主指南、24 个模块摘录、2 份原始报告、Demo README、概念图 README 均已读。24 个模块与原报告重复部分核对文本一致性后复用阅读；原报告其余章节另读。
- 两份 HTML 的样式、数据、渲染、事件、持久化和演示入口全部检查。两个主体相同，仅默认进入演示的逻辑不同。
- 四张概念图和三张 Demo 截图逐张查看；JSON 的历史验证范围与限制已读。
- 对包内第 17 份清单的 **55 个载荷逐一重算大小和 SHA-256：55/55 匹配**。清单本身和第 18 份归档记录按其约定排除自引用；两份均已阅读。下载目录原件没有修改。

当前基线：`main`，HEAD 为本次查询得到的 `eec5d6c612bc6f1af8240de5b3a9de8cc4938010`。主仓开始时已有大量未提交代码，包含 quota、STT、Tab5、投影、fast-check、Web 霁蓝主题和搜索；因此本文不将这些既有内容算成本次新增。

另只读核对 `Octoooo-core-daily-20260908` 的工作树与 `src/visibility.ts`。该候选仍有独立改动，本次没有覆盖、合并或运行它。本文对“尚缺”的判断限于当前主仓与所核对证据，不等于其他所有会话/仓库均未实现。

仓库无 `docs/README.md`；入口回链放在根 README。本文件记录本次增量，不替代 [canonical 方案](../plan/2026-09-09-personal-multi-surface-integration-plan.md)（后续 r6 已在 §20 更新，不改本记录的历史验收范围）。

## 2. 真正值得现在实施的部分

| 发现与反例 | 本次落地 | 验收 |
|---|---|---|
| 网关已有 quota REST/WS，正式 Web 没有消费，只有演示用量页 | 新增一级「用量」入口及搜索入口；使用设备 token 读取 `/v1/quota` 并处理 `quota.sync/updated` | 浏览器实际配对、访问网关、显示两账号窗口 |
| 账号分组以字符串直接拼接，`ab+c` 与 `a+bc` 会串组 | provider/account 使用无歧义元组键；窗口仍按数据库复合键维护 | 回归验证两组分别为 20% 与 70% |
| 旧观测晚到会覆盖新观测；缺 `updatedAt` 时用读取时间冒充源采样时间 | SQL 按采样时间禁止倒退；无有效源采样时间的条目跳过，保留历史 | 旧 3% 不能覆盖新 20%；缺时间不导入；未来时间标 stale |
| 输出边界可破坏已有 quota schema | 身份过长拒绝而非截断串号；窗口时长须整数；无效重置时间变 null；展示文本按合同上限处理 | 无效字段/长身份反例与 Ajv 校验 |
| 全部 provider 失败仍可能记录“采样成功”；部分失败无提示 | 无有效窗口为失败；部分来源失败保留已成功窗口并显示摘要；失败也广播状态 | 全失败不产生成功时间，部分失败和失败通知可见 |
| 子进程错误通常包含完整命令、参数或 stderr | 状态只保留固定失败摘要；投影也屏蔽旧库中曾存的原始错误 | stderr 标记、旧错误标记均不出现在投影 |
| stop 只清定时器，活采样结束后仍可能写已关闭 SQLite | 取消活采样并等待 Promise 结束，网关随后关闭持久化 | 长命令取消后结束，无失败写入/关库后访问 |
| 页面容易把未配置、未知、过期混成零；断线后有陈旧显示风险 | 原始百分比不钳制；显示 source/received 时间和可信度；不做总余额/趋势；断线或撤销即清除；晚到 HTTP 响应不能恢复旧数据 | 132%、null、过期、拒绝权限、撤销清屏；390px 布局检查 |
| 用量权限需显式批准，不能给旧 token 静默加 scope | Web owner 配对增加默认不选的「允许查看账号用量」；旧设备 403 显示说明；API `no-store` | 有/无 scope 的 REST/WS 回归；owner 实际勾选后新设备取得权限；用量不写本地存储 |
| Demo 宣称源任务与事项状态独立，但关闭事项会减少 running/waiting | 两个仓库内 Demo 同步修正全局源任务计数；事项筛选计数仍只算可见事项；隐藏运行事项不再显示“任务已完成” | 两入口实际点击关闭 t3/t1 后仍为 3 running、1 waiting，attention 从 2 变 1 |
| 完整门禁中的 Mac 错误输出测试固定等待 800ms，在并行启动下误杀 | 等待实际诊断输出或进程结束，保留 5 秒上限与清理 | 修复后完整 gate 通过，失败前记录保留 |

代码入口：[quota](../../src/quota.ts)、[store](../../src/store.ts)、[gateway](../../src/gateway.ts)、[Web](../../web/app.js)、[页面](../../web/index.html)、[样式](../../web/styles.css)、[Service Worker](../../web/sw.js)。测试：[quota 回归](../../tests/quota.test.ts)、[浏览器 UI](../../tests/browser-ui.test.ts)、[运维](../../tests/ops.test.ts)。

刷新视图只读取网关已采样数据，不请求真实 provider 立即采样。用量页可见且已连接时每分钟重读，后端负责 stale 判定。DND 不影响该接口的主动查询。新 Web 用量采用连接内存，不提供离线账号缓存；保留原应用壳缓存，版本升到 v3。

当前限制：quota 仍是单一 CLI 的 provider/account/window 投影，不是统一的多来源账单、token 或成本系统；被遗漏的旧窗口保留到历史中，并按来源时间过期。部分失败只有采样器摘要，尚无逐 provider 的错误合同。真实 CodexBar 凭据/账号调用没有在本次测试中启用。

## 3. 六类合同：保留边界，避免假完成

| 合同 | 当前证据与本次处理 | 后续必要工作 |
|---|---|---|
| SourceObservation / Task | 当前 `ActivityService.create` 创建 unread 事项；Claude SessionEnd 示例只产生固定标题事件，不是全量线程状态。Demo 的 source/task ID 是合成值 | 固定 source instance/host/session 身份、可观测时间和能力等级；真实运行/等待/完成从来源取得，不能反推自 read/dismiss |
| Activity / ReadState / Delivery | 现有 schema 1.0/1.1、事务、幂等读态与投递记录；本次保留并跑回归 | CORE 候选与主仓逐项整合，避免直接用旧报告判重做；不让推送 ACK 等同已读或任务完成 |
| DeviceAuthorization / Projection | 已有 owner 配对、hash token、撤销/轮换、scope、受限投影；本次补 quota 权限与缓存边界 | 活权限上限与历史路由上限需统一核对全部出口；不能靠客户端 CSS 隐藏高敏正文 |
| SyncSnapshot / Cursor | 当前 WS 重连全量 `sync`，已有读态/重连收敛测试；没有包中完整的 cursor/pagination 协议 | 先定义授权过滤、快照水位一致性、分页期间变更、移除/失效事件和重新同步语义；不凭一个 `cursor` 字段宣称实现 |
| NotificationPlan | 当前 `routing.ts` 有 home/away/dnd、原因与呈现档位 | 当前 `syncDevice/historyForDevice` 仍要求历史路由含设备目标；查询可见资格和主动通知需拆开。用量查询已独立，不代表 Activity 也独立 |
| Draft / ConfirmedHandoff | 既有 STT `submit:false` 返回草稿；`reply.submit` 进入无工具 test-inbox，保留 side-effect 禁止边界 | 真实交接后续独立实施：revision + 具名目标 + dispatch intent + 请求 ID + result_unknown 对账；不把 test-inbox 接 shell/键盘 |

前三个真正值得继续的工程包是：**CORE 差异整合与查询授权/路由分离 → 只读来源身份/新鲜度合同 → 一致快照及增量同步**。它们应先形成可审阅合同并过 r5 C1 独立验收，再成为新原生端共同基线。本次没有通过添加空表、空类或整套框架绕过这个前置条件。

## 4. M01–M24 全量裁决

“已有”只表示当前源码中可见；“本次补齐”范围以第 2 节为准；“调整后实施”保留价值与明确前置，不算已完成。

| 模块 | 裁决 | 当前对应与理由 |
|---|---|---|
| M01 Agent Sources | 调整后实施 | 复用 `examples/claude-code/` 和 `scripts/agent-connection-probe.mjs`。先只读来源身份/能力矩阵，随后明确区分 observe、official-handoff、resume-idle、live-control；不新开会话冒充接入原活会话 |
| M02 Usage and Cost | 本次补齐 quota 链路；成本源后置 | `src/quota.ts` 原已存在。本次接正式 Web、修身份/时间/失败语义；ccusage 只有真实成本需求再接，不和额度相加 |
| M03 Adapter Lifecycle | 本次补齐 quota 停止/故障 | 保留 `config/preflight`；借生命周期规则，不搬 Home Assistant。通用 adapter 抽象等待第二个真实实现验证 |
| M04 Contracts | 保留已有并补反例 | Ajv、版本投影、黄金样例已存在；不改本次 schema 版本。跨语言生成器应在字段稳定后引入，生成类型不替代权限测试 |
| M05 Activity Persistence | 不重复实施既有功能 | `activity-service/events/store` 已有事务与事件持久化，`tests/idempotency/reliability` 原已存在。CORE 独立候选不能整目录覆盖主仓；不安装 XState |
| M06 Synchronization | 调整后实施 | 保留 ws 与全量 sync；补 cursor 需要完整快照/过滤/失效合同。借 Matrix/Socket.IO 的恢复语义，不引入 Matrix 服务或更换传输 |
| M07 Attention Routing | 高价值下一批 | `routing.ts`/`octo why` 已有可解释决策；先解开查询与历史通知目标耦合，再加聚合/冷却；不部署 Alertmanager |
| M08 Notifications | 保留并逐端验证 | Mac/ntfy 已有；去重和回执语义优先于新通知平台。不引入 Novu；原生证书、手机手表镜像与后台行为另验 |
| M09 Device Trust | 本次补用量授权界面；信任协议保留待决 | 六位码、owner 批准、hash token、撤销/轮换已有。发现不等于批准；E1/Q9 不因本包解除；不自动安装发现/配对服务 |
| M10 Authorization | 本次修 quota 错误/缓存出口；Activity 调整后实施 | `presentation.ts` 已有摘要投影，CORE 有额外 visibility 逻辑；主仓当前呈现仍取历史路由，不声称全部动态降权已覆盖。不引入 OPA server |
| M11 Remote Access | 暂缓实际启用 | `endpoint/preflight` 与运维方案保留；选一条经批准的远程路径，不同时部署两套隧道；本次不改网络 |
| M12 Apple Clients | 保留原生方向，依赖 C1 | Watch Lite 只有合成 watchOS App/Widget；不存在由此证明的正式 iPhone/iPad 来源客户端。SwiftUI 路线保留，不改成统一 Web 壳 |
| M13 Android Clients | 保留方向，依赖 C1 | 当前仓库没有正式 Kotlin 客户端；HTML 手机/平板只是概念。一个 Compose 应用适配手机/平板，Wear OS 分支单验 |
| M14 Harmony / GT3 | 保留路线，分开验证 | 不能拿 Android 伴机替代既定 MatePad/GT3 组合。ArkUI/HTTPS 只读端与 GT3 安装、授权、具名收发探针分开；本次未操作设备 |
| M15 Web Cache | 本次实施 | 正式用量入口、明确 unknown/stale/no permission、no-store 和断线清屏；复用现有纯 JS/PWA。无需引入 Workbox/TanStack 或强迫 Q10 支持 Service Worker |
| M16 Embedded Firmware | 保留其他会话改动 | Tab5 已有 quota/audio/回复草稿及大量固件工作；本次没有改固件。LVGL/BSP 继续保留，圆屏不强制换协议，源码/构建/刷机/实测分别记 |
| M17 Eink Projection | 调整后实施 | 复用已有 Aindle/FBInk 思路；Oasis 图像和未越狱 Scribe 浏览器不同。先做安全投影/时间/撤销后的拒绝访问，不承诺远程擦除离线像素 |
| M18 Physical Input | 复用既有实验，不新开硬件线 | 仓内已有 P240 探测、Tab5 捕获/草稿；mi-ao 仅作为可选 Swift BLE/HID 薄桥。需要先证明比现有输入更方便且不会误投；不装全局监听或映射当前焦点窗口 |
| M19 Media Pipeline | 保留现有 STT | `src/stt.ts`、`audio.*` 已实现临时 WAV 与命令转写，测试原已有；本次 e2e 也覆盖合成识别。当前不需要 Pipecat/sherpa 全双工栈；未验证真实麦克风/模型 |
| M20 Confirmed Handoff | 后续独立范围 | 真实 Agent 写入不是本次目标，test-inbox 不升级为执行器。不部署 Temporal；有需要再做小型持久 dispatch/对账状态机 |
| M21 Observability | 本次补 quota 可诊断状态 | `event/correlation_id`、health、preflight、日志已有；失败摘要与尝试/成功时间可见，原始命令不外泄。暂不建 OTel/Kuma 后端 |
| M22 Testing | 本次深化已有工具 | fast-check 已在 package 与 property tests，不能再报为新引入。新增反例、真实网关浏览器测试、演示状态测试；修复固定等待引起的门禁不稳定 |
| M23 Release / Updates | 保留工具，未发布 | `scripts/launchd.mjs`、preflight、构建已有。Node 服务/Swift App/固件不共用一个更新器；无安装、全局配置、签名/发布动作 |
| M24 Backup / Recovery | 不替换现有一致快照 | `src/backup.ts` 用 SQLite serialize、文件校验与隔离验证，ops tests 已有。未来增加离机加密归档前先验证恢复与旧撤销 token；未部署 Litestream/restic，未演练真实生产恢复 |

外部项目判断以本包给出的研究材料作为参考，本次没有重新认证其最新版 API、许可或平台兼容性。由于没有引入新的外部服务/依赖，此项不被包装成新的上游调研结果。

## 5. 六页面与十五形态对应

| Demo 页面 | 正式产品对应 | 本次结论 |
|---|---|---|
| overview 工作总览 | 当前收件箱/仪表盘 | 保留视觉；未接 TaskObservation 前不复制运行/等待 KPI。修正 Demo 的读态误改源计数 |
| tasks 任务与事项 | `Activity` 收件箱/历史/详情/显式读态 | 已有事项能力，不等于源任务工作台；后续按第 3 节模型扩展 |
| usage 用量 | 本次新增正式「用量」 | 真 REST/WS；不复制合成 token/金额曲线 |
| devices 设备空间 | owner 设备/配对/撤销页 + 概念预览 | 增加可选 quota 权限；Demo 的强弱设备标签不是实际授权证据 |
| routing 注意力路由 | owner context + `octo why` | `work` 是 Demo 场景名，不机械替换实际 `home`；Activity 主动查询解耦仍待完成 |
| about 产品边界 | README、方案与本对应记录 | 继续说明合成、只读、test-inbox 和真实交接边界 |

| Demo 形态 | 当前可验证对应 | 保留的未完成项 |
|---|---|---|
| Web/PWA | 正式 Web；本次三引擎 UI | 真账号持续采样与日用 |
| iPhone | HTML 概念与响应式 Web | 正式 SwiftUI 工程、签名、安装、后台 |
| iPad | HTML 概念与既有旧 iPad 实验 | 正式原生客户端/目标实机 |
| Android 手机 | HTML 概念 | Kotlin/Compose 与真机 |
| Android 平板 | HTML 概念 | 与手机共享模型后的分栏/真机 |
| HarmonyOS 平板 | HTML 概念 | ArkUI 工程、目标设备与推送 |
| Apple Watch | `experiments/watch-lite/` 合成原生 W0 | 真实来源、伴机/后台、目标手表 |
| Wear OS | HTML 圆表概念 | 工程、镜像去重、安装/耗电 |
| HUAWEI GT3 | HTML 概念；本仓未验证原生桥 | 指定伴机组合能力探针与安装 |
| Tab5 | `firmware/tab5/` 已有用量和语音草稿源码 | 本次未编译/刷机/实测，不覆盖已有设备工作 |
| ESP32 圆屏 | HTML 概念 | 既有独立固件的协议适配、真实显示/输入 |
| BOOX | HTML 概念 | Android 能力与刷新/触摸实测 |
| Kindle Oasis | HTML 只读图像概念 | FBInk/KUAL 链路、安全图像访问、真实残影/恢复 |
| Kindle Scribe | HTML 低频浏览器概念 | 前台浏览器/TLS/布局实测，不能当可装 FBInk |
| BlackBerry Q10 | HTML 方屏/QWERTY 概念 | 既有独立兼容消费者的真实运行证据 |

这里统计的是 **Demo 的 15 种形态**，其中包含 Web、没有 Harmony 手机；不能直接当成 r5 的 15 个采购/交付目标一一通过。

## 6. 主指南、原报告、图像与历史证据逐项处理

| 文件/组 | 阅读后的对应 |
|---|---|
| 00 START_HERE | 用作资料索引；本次请求决定实施范围，内嵌执行句不自动启用 |
| 01 Timeline | 用于识别先后决策；当前源码优先于历史“未实现” |
| 02 Positioning | 保留低打扰/可信端定位，暂不新增竞品营销页面或未经验证指标 |
| 03 mi-ao Advice | M18/M20 边界；不跟随焦点窗口，不把实体按钮当审批 |
| 04 Research Map | 24 项逐条裁决见第 4 节 |
| 05 Architecture | 保持 TS/Node + SQLite + Ajv + ws 的薄核心，不搬大平台 |
| 06 Contracts | 六合同对应见第 3 节；源状态、事项读态、投递各自归属 |
| 07 Visual / 15 Devices | 延续现有霁蓝主题，设备图只作形态参考，见第 5 节 |
| 08 Code Map | 核对 HTML 渲染/事件；正式用量独立实现，Demo 只修语义 |
| 09 Fixtures | 八任务/三配额均为合成；不迁移固定时间、金额和进度到正式后端 |
| 10 Production Map | 本次补 quota 后端到 Web 的真实消费；其余按合同依赖裁决 |
| 11 Sequence / Gates | 保留 C1/C2 和软件/实机分级，不自动启动全部 r5 |
| 12 Acceptance | 旧 40 项结果只作历史；本次实际测试见第 7 节 |
| 13 Risks / Not Adopted | 重复建设、未知误报零、弱端泄露和原会话假接入均保留约束 |
| 14 Investor Narrative | 七章只作合成讲解；不发布、不加营收/用户数/性能主张 |
| 15 Continuation Prompt | 当材料阅读，未自动执行其中整套范围 |
| 16 Provenance | 区分历史来源、当前源码与本次验证，不把引用状态当当前兼容认证 |
| 17 Manifest | 55 载荷本次重新校验成功 |
| 18 Archive Validation | 已读归档过程与限制，不取代产品验收 |
| 原 Component 报告 | 与 24 摘录及其余优先级/依赖/来源/验收章节一并对应 |
| 原 Integrated 报告 | 对应组合选择、六合同、阶段前置和不引入重平台的裁决 |
| concepts README + 01 design_system | 保留配色/层级；不把图上的泛用指标当业务合同 |
| concepts 02 mobile_tablet_desktop | 手机/平板层级参考；实际控件与可访问性优先 |
| concepts 03 wearables_ambient | 腕上/常驻密度参考，不引入健康/专注时长功能 |
| concepts 04 interaction_model | 操作结构参考；任意审批示意不转成真实控制 |
| demo README + index/investor | 已核对完整交互与入口差异；仓库副本修复计数，归档原件不改 |
| demo validation-report.json | 历史 Chromium 40 pass，测试脚本不在包内；不报为本次重跑 40 项 |
| demo preview-overview/devices/presentation | 三张均查看，与 HTML 语义核对；不能证明原生/实机 |

## 7. 本次验收与交付状态

| 检查 | 实际结果 |
|---|---|
| 首轮 focused quota | 10/10，通过 |
| 首轮 focused Web 用量 | 2/2，通过；其余测试被 `-t 用量` 筛掉，不计通过 |
| 首轮完整 gate | 失败：搜索页面数硬编码与 Mac 错误输出固定等待；已修复，未抹去日志 |
| 修复后 `pnpm gate` | **exit 0**：lint、typecheck、981/981 默认测试、23/23 Chromium 浏览器测试、e2e、build |
| 三引擎 UI `vitest ... tests/browser-ui.test.ts` | **42/42**（Chromium / Firefox / WebKit 各 14），exit 0；随后新增 owner 勾选断言再以 `-t owner` 三引擎 **3/3** 通过，其他 39 项为筛选跳过 |
| e2e | source → gateway → 两个 WS Surface → test-inbox；读/关闭/离线重连收敛；quota sync/REST；合成 audio recognized；side_effect_allowed=false |
| UI 查看 | 已查看本次 390px 霁蓝用量截图；测试验证页面不横向溢出。浏览器模拟不等于手机真机 |
| 下载归档完整性 | 55/55 大小和 SHA-256 匹配，原件未修改 |
| Git 空白检查 | `git diff --check` exit 0 |
| 独立 review / C1 | **本次未做**，不宣称独立 GREEN 或解除后续跨端合同门禁 |
| 真实来源/设备/远程/七天 | **本次未验**，也未启动部署/刷机/全局配置 |

上述测试次数不是独立用例总数相加：默认 Vitest 本身含 UI 文件，后续浏览器运行有重复覆盖。完整 gate 验的是当前含先前脏工作的主仓候选，不代表那些旧改动均已由本次独立审计。

本次日志、退出摘要、三引擎截图与**相对开始时已有工作**的增量 patch 保存于 [artifacts/knowledge-pack-20260912](../../artifacts/knowledge-pack-20260912/)。其中 `octoooo-knowledge-gate.log` 是首轮失败，`octoooo-knowledge-gate-final.log` 是首次修复通过记录，`octoooo-knowledge-gate-verified.log` 是补 owner 授权断言后的最终完整门禁记录；`changes-from-preexisting-work.patch` 用来区别本次修改与其他会话已有改动。

本次未改资料包原件、CORE clone、Tab5 固件、真实凭据、现有 Agent 会话或系统网络配置；未 commit / push。下一批应先处理第 3 节列出的核心合同与 C1，不能把今天新用量页的通过延伸为全部原生端/真实控制完成。
