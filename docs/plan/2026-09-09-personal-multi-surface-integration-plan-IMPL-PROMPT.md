# Octoooo 多端个人版完整实施交接

> 把本文件作为新会话的用户任务执行。编写会话只交付文档；用户在新会话明确采用后才开始实施。版本r6，2026-09-12。默认当前宿主直接实施，不把“标准规范”解释成已选择监督编排。若用户另行明确选择supervised-delivery，则按任务生效policy解析角色/预算，不固定模型，不另起历史CORE任务。

## 目标

请完整实施已认可的Octoooo多端个人版：一个授权/Activity/审计核心，三个原生平台家族（Apple手机平板、HarmonyOS、Android），三类轻量只读手表，桌面Web与专用屏。任务流程与AI用量常驻都要落地。先保全当前未提交实现并完成核心合同竖切，复用已有可点击合成Demo补齐交互，再接原生/真实受限数据；不要仅交规划或HTML便称完整完成。原视觉大体认可，细节在实现中修正，不反复重启设计讨论。

用量是一级入口/可选默认驻留：平静时看时钟和订阅窗口用量，运行任务可共存，需要查看时提示条引导进入任务，返回保留用量上下文。不是效率评分或新聊天工具。新增真实 Agent 审批/回复执行不在本次；已有文本/语音草稿、test-inbox、PTT 保留并回归。

## 已确认目标设备

Apple：iPhone Air、iPad Pro11 M1/2021、Watch S9。Harmony：MatePad Mini＋现已配对GT3。Android：现有Android12平板，新增参考Galaxy S25＋Watch8 44mm Bluetooth。专用屏：Tab5、Waveshare1.75C圆屏、BOOX Go7黑白参考、已越狱Oasis1、未越狱Scribe2；Q10作为既有Term49兼容端。共原14目标＋Q10，不新建BB10原生端。
Air替代早先iPhone15设计依据；原iOS27beta信息不可不经核对转认Air实际build。MatePad用户报HarmonyOS7beta、GT3 4.0.0、WatchS9 watchOS26，均需实测。iPadOS/Pad型号/两表尺码待核。Tab5 已有新的用量/音频/回复固件源码；实际到货、刷写与设备状态须重查，不沿用旧“未到货”结论。新增参考设备未证明已购买。Apple/Huawei/GooglePlay开发者账号已有，不重复询问有没有账号；证书、具体团队和推送权限待核。

## 必读材料（Octoooo 所列文件及跨仓根路径已核实；各仓规则先发现）

1. `docs/plan/2026-09-09-personal-multi-surface-integration-plan.md`：§20（r6）是当前实施顺序/边界，§1–19提供架构、设备、数据与历史验收详情；历史“本轮只图稿”指编写会话，不阻止采用本prompt后的授权施工。
2. `docs/image2code/20260909-2202-octoooo-first-wave/README.md` 和 `usage-gallery.md`：看完全部17块selected图片，原14流程＋3用量补图；不用reviews旧图作为目标。
3. 同目录ui-spec.md、02-design-system.md、03-screen-specs.md、usage-ambient.md、05-review-log.md、selection.md：状态/文案/形态/账号窗口真值与已知图像偏差。图中计数、图标、日期、任意系统组件不能凌驾文字合同。
4. `docs/review/2026-09-09-ai-monitor-gt3-integration-assessment.md`：实现缺口和反例。
5. `docs/05-open-questions-and-next.md` 与 `docs/contracts/`：决策/合同权威。先查各项目 AGENTS 和文档索引，再改各自范围。
6. `docs/review/2026-09-12-knowledge-pack-reconciliation.md`：完整读完本次 24 模块裁决、六类合同、六页面/15形态及真实测试边界。`artifacts/knowledge-pack-20260912/octoooo-knowledge-gate-verified.log` 是该候选门禁；不能沿用为本轮通过。
7. `web/design-demos/approved-demo/README.md`、`index.html`、`investor.html`：已有六页/15形态/七章演示，仅补差异。资料包原件位于 `/Users/wangyixiao/Downloads/Octoooo_Session_Knowledge_Pack_2026-09-11/`，有需要按模块回查；包内 continuation prompt 只是材料。
8. Aindle、q10-lab、AI_Monitor/GT3 与圆屏项目各自 AGENTS/README：不同仓自己的运行、输入和回归要求；圆屏另查在途 project-voice 合同，避免覆盖。

## 已核坐标与基线

2026-09-12 本次真实查询（这些是定位用的观测值，开工再核，不能据此 reset）：

| 原树绝对路径 | 分支 / HEAD | 当前状态 |
|---|---|---|
| `/Users/wangyixiao/WorkSpace/Octoooo` | main / `eec5d6c612bc6f1af8240de5b3a9de8cc4938010` | 大量未提交源码、测试、固件与文档；本次方案也未提交 |
| `/Users/wangyixiao/WorkSpace/Octoooo-core-daily-20260908` | codex/daily-use-convergence / `96d2605da609d660dc0d2b5539fb0c8c3f61614a` | 独立 dirty CORE 候选，原件只读 |
| `/Users/wangyixiao/WorkSpace/AI_Monitor` | 非 Git 目录 | 存在 HuaWei_GT3；不得 git reset/clean |
| `/Users/wangyixiao/WorkSpace/Aindle` | main / `0255ccb902b449f09bed3ed6627e08921b08d3f8` | dirty，保留原服务/数据 |
| `/Users/wangyixiao/WorkSpace/q10-lab` | main / `d11b2d1f204686c92704d744882e2c42b799a039` | 查询时 clean |
| `/Users/wangyixiao/WorkSpace/esp32/waveshare-ESP32-S3-Touch-AMOLED-1.75C/experiments/round-agent-monitor` | main / `150ffae10c369020e2182056a523b68734c84312` | 查询时 clean；邻近有其他候选和历史，不能当可清理内容 |

原 r5 主仓 SHA、主仓与 CORE 同 HEAD、圆屏旧 SHA 均已过时；不要复制旧坐标。新会话重查 HEAD/dirty/运行服务/在途任务。候选分支用 codex/ 前缀，实际隔离路径写入启动记录，后续命令均在候选执行。候选位置自行选择一个未占用目录，不复用旧候选名覆盖文件。

**隔离不能丢掉脏实现**：先保存主仓 tracked/untracked 范围及所需内容，区分源码、构建、测试资料、私有运行数据；在隔离树中逐项带入本次必要实现，验证复制完整性。不要递归复制真实数据库/凭据，不能只 clone HEAD 后重做所谓“缺失”功能。CORE 与主仓按共同祖先/当前文件/候选修复三方判断；逐项记录采纳、已有等价实现、冲突或待核，复制经核实的修复，不整体覆盖。非 Git AI_Monitor 先备份，再在隔离目录构建。

已实现、必须复用的基线：quota 采样/REST/WS 与正式 Web 用量页、quota:view 显式授权、未知/过期/倒序采样保护、错误摘要、取消等待；STT submit:false 草稿及 test-inbox；Tab5 新输入/用量源码；fast-check 与幂等/故障测试；霁蓝皮肤/搜索；已修正关闭事项不影响源任务数的 Demo。新会话必须以源码确认其完整性，不把它们算成重新新增。

最近自检为 pnpm gate exit 0（981 默认测试、23 Chromium 浏览器、e2e/build），三引擎 UI 42 与额外 owner 授权三引擎 3 通过；不是独立 review、真实账号、真机或部署证明。CORE 的旧候选/验收材料只供追溯；当前候选路径和证据必须重新核实，历史数字不作门禁通行证。

## 授权与范围

采用本prompt后可连续完成：上述范围的隔离候选代码、项目本地依赖/构建、合成Demo、模拟器测试、适配文档、开发制品与测试脚本；可把核实的CORE修复复制到新候选整合，不commit原clone。需要改Aindle/Q10/圆屏时仅在各自隔离副本作受控来源/UI适配，原运行版本保留。AI_Monitor建议mobile/ios、harmonyos、android和watches；同平台共享数据层，跨语言共享schema/fixture而不强做同一个UI引擎。

外网/真实读源/安装刷机是最终目标。未明确批准真实来源前，用合成 fixture 或用户明确提供的脱敏数据实现 adapter；不读取真实聊天存储、Cookie、账号凭据或注入 hook。先完成可代办的软件、制品、具体安装/恢复清单；实际目标设备、证书、来源范围、域名/入口尚未核清时不能猜选。到C2只问一次合并的必要决定；获明确授权后持续执行该操作范围，无需逐步问继续。购买、商店发布、push/merge/commit、全局SDK/配置安装、真实hook/权限修改没有预授权。真实私有内容不提交。

## 十条可判定红线

R1 不覆盖原仓dirty文件、在途CORE/圆屏/Cursor任务、运行服务或个人历史。
R2 不新增真正审批/回复/自动执行；read/dismiss不改变上游task/question，设备收包不自动read。
R3 同名不是身份；未知ID只观察，旧revision/旧绑定/迟到快照不能复活事项或提权。
R4 核心独占授权与Activity读态；来源拥有任务/用量事实，不建第二账本或Aindle→Octoooo→Aindle循环。
R5 所有通知/弱端默认最小投影；不得泄露全文、嵌套内容、选项标签、路径或secret；owner能力不传给设备/子表。
R6 同订阅按账号/窗口去重；%不可跨账号相加，tokens/金额不是额度；unknown≠0，过期≠实时，reset未重采集不自动归零。
R7 表盘/低功耗/前台/PNG分别实现；不得把GT3前台和Scribe网页宣称系统锁屏，Oasis静态时钟不得宣称持续走时。
R8 不公开Aindle8787或owner/Agent RPC；外网仅受控设备读/读态入口与TLS认证，通知不作状态权威。
R9 不以mock、模拟器、编译或socket/HTTP ACK替代设备展示、真实源、收到通知、恢复和用户验收。
R10 未授权commit/push/发布/购买/刷机/全局配置不执行；失败与缺条件保留，不能删验收项或降级为“已完成”。

## 六阶段连续实施

S0 基线与可复现启动：核坐标/候选/工具链、保护原状态、锁版本。盘点各平台已有 build/test 入口和 target 矩阵，明确待建入口与工具依赖，所有新增脚本默认隔离合成数据。

S1 最小共同合同和核心集成：按下节核心实施规格依次完成授权/路由分离、来源/用量事实和一致同步；固定稳定身份、snapshot分页/完整性、source_observed_at、读态、账号窗口去重、配对/撤销/绑定世代、最小推送和旧1.0/1.1兼容。复用CORE已验修复但重新回归。本阶段形成可运行合同测试和fixture，不空写协议。

S2 全端可点击Demo：复用现有两组 Demo，按17图补齐真实15目标形态的完整交互，涵盖配对→总览→详情→显式读态或只读翻页→通知/阅读共存→离线/撤销；新增用量平静→运行→需关注→回用量→过期→恢复。真实比例、圆形裁切、横竖/分屏/大字、键盘、墨水分页，逐页截图比对。可用仓内最简HTML/CSS/JS实现演示，随后原生不是WebView替代。不等用户逐页批准；明显视觉小误差本阶段修好并记录。

S3 核心＋三端原生＋三表：Apple SwiftUI共享iPhone/iPad模型；Harmony ArkUI；Android Compose支持Android12与手机平板窗口。三表分别原生只读/桥接，独立受限逻辑身份。来源adapter在可信宿主，客户端不分散保存提供商登录secret。先合成再明确授权真实受限来源；远程/推送实现安装制品及配置验证。

S4 专用屏与社区参考：Tab5保留已有工程并处理16项分页/握手；圆屏保留broker/PTT/物理输入；Aindle分离输入与投影适配，Oasis PNG/Scribe HTML；BOOX原生Android形态；Q10沿Term49。每设备族给profile/适配文档/合成数据/构建/恢复步骤，做Android手机→Pad、Tab5→圆屏共享边界验证；不建插件市场/通用UI DSL。社区开源发布仍另行授权。

S5 整体验收与实机闭环：跑全软件门禁、完整候选独立验收；准备并经C2授权完成可用实机安装/更新/恢复、外网/通知/常驻验证；记录每端的软件/模拟器/实机证据。七天试用必须真实经过七天，准备记录和收敛修复，不能把计划当完成；定时监督仅在用户授权后创建。未购设备/签名/人工体验无法代做时继续其他分支，最终明确剩余，不伪称完整交付。

## S1 核心实施规格（不可用空 schema/字段代替）

按以下三个竖切连续做完：每个都有入口、持久化、投影、错误/恢复和回归，再在 C1 统一验收。文档只描述设计不能算实现。

**A. CORE 整合与对象授权。** 抽出单一 query authorization / presentation 入口，独立于 notification routing。DND 不禁止查询；来源/对象范围必须来自 owner 显式授权。旧设备迁移默认保留原可见集，不能删除 routing filter 就让所有设备读所有事项。定义新对象的授权继承规则与历史可见范围。所有 REST/WS/历史/快照/通知/弱端 HTML/PNG、嵌套事件和错误都经过同一策略；实际发送前重查 token、绑定世代和当前呈现上限。read/dismiss 也做对象级授权，旧绑定与异步迟到不能提权。已有路径先全部列出再逐出口验证。

**B. 只读来源与用量。** SourceObservation 使用 source instance/host/原生 session 或 thread 标识，不拿显示名推导身份；保留 observed_at、received_at、状态、可用性原因与能力等级。Task 状态来自源，Activity 读态来自核心，Delivery 是通道事实。首批分别核对 Codex 与 Claude Code 的既有接入方式、当前官方协议/导出样例和运行版本，交付对应只读 adapter 与可重放 fixture；不支持的模式列明确缺口，不能用统一 mock adapter 冒充两类真实来源支持。仅实现受支持的只读 adapter；不能为“兼容”另开会话并冒称连接原活会话。用量按 provider/account/window/metric 建模；记录来源，明确多个观测源的去重、优先和冲突策略，不相加同账号百分比。补全未配置/认证失败/部分失败/不可达/过期的健康状态；保持当前 quota 接口兼容。token/金额没有真实来源时不造数据、不新增图表。adapter 停止必须释放资源，超时/失败不擦掉历史事实。

**C. 一致快照与增量。** 快照取数与 watermark 必须来自同一一致性边界；定义 snapshot ID、授权世代、分页 token/cursor 的绑定与有效期。分页中新增/删除不漏不重，期间权限变化使旧快照失效。全量完成后才提交客户端 cursor；中途失败不得跳过未应用页。增量包含删除/移除/授权失效，cursor 缺口或超限明确要求重新同步，不默默从最新开始。广播只是提示，重连通过持久化记录收敛。旧1.0/1.1 全量 sync 路径保留；需要新版本时新建版本与迁移，不改写冻结历史 schema。所有缓存只持有允许显示的数据，迟到旧响应不能覆盖新状态。

A/B/C 都必须覆盖：重启恢复、重复/乱序、撤销/范围缩减、secret 嵌套泄露和兼容负例。SourceObservation、Activity/read/delivery、authorization/projection、sync、notification plan、draft 边界以同一组黄金样例贯穿；draft 仅保持现有 test-inbox 禁止执行语义，不实现真实 handoff。

重框架明确不选：Matrix/Novu/Home Assistant/OPA/Alertmanager/Temporal 的整套服务，不做通用 UI DSL/插件市场。复用当前 TS/Node/SQLite/Ajv/ws、平台原生 UI 和现有固件边界；quicktype/额外组件只在两个消费者证明必要时选择。

## 两个必要检查点

C1（S1后）：身份/授权/投影/usage/兼容合同可执行且负例通过，按required gate进行一次独立只读合同验收。通过只允许S2–S4依赖此合同施工，不代表全任务GREEN。缺可用且已授权独立通道时，完成不依赖该gate的UI/fixture等工作，提出一次必要通道选择，不自签GREEN、不越gate。若处于用户明确选定的监督流程，实施调用在此真实结束，supervisor派fresh reviewer；续工记continue，真实缺陷修复不冒充continue。

C2（真实私有来源读取/实际安装/系统配置/远程入口启用/刷机前）：受影响制品、准确设备/序列、签名身份、端点/来源范围、备份与恢复步骤、操作副作用已准备成可审阅清单；全软件必需门禁/required review通过。只就尚未授权的具体外部动作索取一次合并决定。后续获得授权的范围持续有效。不得为了C2跳过尚未做完的可代办工作。

除此不按文件数/设备数设审批点。最终一次覆盖完整候选与全部验收包的独立review仍必需，C1不替代它；候选固定HEAD+git-diff-v1，跨仓列对应对象。普通direct的实现自检不能称独立验收；是否启用监督角色仍由用户明确选择。

## 必需验证与命令

本次已核 Octoooo/Aindle package scripts、Q10 测试文件及圆屏目录。固件 SDK 与工具版本在开工核实。命令在对应隔离候选根执行，每条单独留退出码/日志，不能只留一串最后的成功；长CLI按external-cli-orchestrator，已启动Codex任务按codex-task-monitor，codex exec关闭stdin，不重复起活调用。

先把下列路径变量设为 S0 实际创建且核验过的隔离目录：`OCTO_CANDIDATE_ROOT`、`AINDLE_CANDIDATE_ROOT`、`Q10_CANDIDATE_ROOT`、`ROUND_CANDIDATE_ROOT`、`MOBILE_CANDIDATE_ROOT`。变量未设时 `${VAR:?}` 必须终止，不能落到原仓。沿仓库环境加载方法清除真实 OCTO_/DOTENV 影响，不输出任何凭据；先检查测试是否会执行联网/安装副作用。

Octoooo候选（Node>=20，锁定packageManager/lockfile；临时数据路径按现有 GatewayConfig/测试入口校验隔离，不假定存在通用 OCTO_HOME，不连接真实服务）：
```sh
cd "${OCTO_CANDIDATE_ROOT:?}"
pnpm lint
pnpm typecheck
pnpm test
pnpm test:contracts
pnpm test:browser:all
pnpm e2e
pnpm build
```
Aindle候选有改动：
```sh
cd "${AINDLE_CANDIDATE_ROOT:?}"
npm run check
npm test
npm run build
```
Q10候选有改动：
```sh
cd "${Q10_CANDIDATE_ROOT:?}"
python3 -m unittest ai-terminal/test_q10_monitor.py
```
圆屏候选（先加载该仓锁定ESP-IDF环境，仅编译，不flash）：
```sh
cd "${ROUND_CANDIDATE_ROOT:?}"
idf.py -C mini/firmware -B build build
python3 -m unittest discover -s mini/host/tests
```
Tab5候选（同样先加载其ESP-IDF环境）：
```sh
cd "${OCTO_CANDIDATE_ROOT:?}"
idf.py -C firmware/tab5 -B build/tab5 build
```
圆屏若改动触及语音链路则该项目gate-voice及其required review继续必需，先读脚本区分软件与真实设备操作，不把未授权硬件调用夹在测试中。

本次 AI_Monitor 顶层只看到 HuaWei_GT3；各端正式工程/构建入口须开工重新盘点，不能根据旧“都不存在”重建已有工程，也不能编造 scheme/module 命令。本任务必须在 S0 核实工具与脚本是否已有，在 C1 通过后的 S3 创建并实测 AI_Monitor 候选 scripts/verify-surfaces.sh，默认mock、离线权限、不安装到真机；固定实际Xcode scheme/destination、Gradle wrapper/tasks、Harmony hvigor模块及工具版本，内部调用各平台真实build/lint/unit/UI测试，分别记录结果。工程形成后统一可复制入口：
```sh
cd "${MOBILE_CANDIDATE_ROOT:?}"
bash scripts/verify-surfaces.sh --platform apple --mode mock
bash scripts/verify-surfaces.sh --platform android --mode mock
bash scripts/verify-surfaces.sh --platform harmony --mode mock
bash scripts/verify-surfaces.sh --platform watches --mode mock
```
以上新入口属于待交付要求，本次未找到，未运行；开工若已存在须先检查并复用。缺SDK/证书/设备不能让脚本skip后返回全通过。补平台原始命令和构建产物hash到验收记录。

交互Demo须自动遍历15形态的核心路径/用量状态并留截图；真实显示由人工/真机证据另算。具体负例：
- 同名来源、重复账号、不同窗口；0/42/100/132/unknown/stale/未来时间/缺采样时间/跨reset；已用42不是剩余42。
- 0/1/16/17/100项；分页中写入/删除/权限变化、快照水位与 cursor 过期/缺口/跨设备复用拒绝；无缓存与离线旧缓存；晚到包/源消失。
- DND 新建事项不提醒但已授权查询仍可见；未授权新来源不可读；scope 缩减清除缓存；错误正文和弱端 PNG 不泄露嵌套秘密。
- 三端＋Tab5显式read收敛，表通知/翻页不自动read，读后任务数不变。
- owner/device/weak、嵌套秘密、旧绑定/撤销/重连，越权请求失败。
- 原圆屏USB/LAN/PTT回归；Oasis读书/锁屏恢复3轮；Scribe前台/休眠返回；Q10按键分页。
- 外网切换至少3轮；正常通知组每支持组合100事件统计到达率/P95/重复，沿方案目标≥99%、手机收到到腕上P95≤10秒；受限/拒绝/勿扰组分列，不隐去失败。
- 持续可见性和数据新鲜度分开；OLED亮度/墨水残影/耗电/退出阅读；七天真实试用与救援次数。

CI：新会话查实际远端required checks，存在且pending/RED则不得宣称发布/交付通过；未push本轮写远端未运行，不把本地测试冒充CI。无远端规则不发明CI。未授权发布时交付本地候选和制品即可，但实机/试用未满足就保留产品验收未完成。

## 完成报告

给出真实候选路径、HEAD/diff指纹、变更范围、制品hash、逐平台软件/安装/远程/恢复/试用状态、17图与实现截图对照、完整命令退出码、独立review结论与未关闭问题。明确完成/部分/未做/偏离、哪些依赖用户或设备，以及是否commit/push/deploy。实施线到候选完成后停止，不自行派 reviewer 或自签独立 GREEN；普通自检、修复和调试在实施范围内继续。独立通道须用户明确选择；监督流程由 supervisor 主持验收。不要以“可以继续”替代已授权的工作，不因缺一块表停止全部可做分支。
