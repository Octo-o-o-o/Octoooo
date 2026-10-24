---
status: active
date: 2026-10-22
scope: development-governance
owner: repository-owner
---

# 开发规范与门禁改进方案

本方案合并两份规范审计，按当前 Windows 工作区核实，由两个 subagent 分别审查门禁/CI、规范/交付，再交叉复评实施差异。首批审查均独立于实现；后续 fixture 调查候选的贡献与独立复核归属见 §6。结论：现有契约权威、证据分层、私有数据保护和未知结果保留继续成立；优先修复检查覆盖与合入闭环，不重建另一套治理体系。

状态：按用户选定的“补完其余检查、保留超时红项”范围交付，以 §7 最终结果为准。未形成可合入或可发布结论。该状态只描述本工作包，不替代产品决策和其他实施台账。

## 1. 采纳、修正与暂缓

| 议题 | 核验结论 | 处理 |
| --- | --- | --- |
| 核心基础设施隔离 | 原规则先允许全部 `node:`，精确排除漏掉 fs/promises、net、tls、module、worker_threads | 改为精确能力清单，保留 crypto/perf_hooks；加允许/拒绝反例 |
| 平台测试入口 | Linux 会跳过 Windows 专属浏览器用例；Windows 的 delivery 脚本不是 browser suite | Windows 单独 Chromium；Linux 显式 Firefox/WebKit；保留平台未验边界 |
| 触发范围 | Windows 漏 runtime/patch/agent-host；多设备任务漏公共构建输入 | 登记输入、平台、前置和实际验收命令，校验 workflow 不漂移 |
| 规则同步 | 当前版本文案落后；共享 AGENTS 仍为未跟踪候选 | 版本引用配置权威；补 Windows 指南；交付前包含共享规则，不提交 local |
| 生成物治理 | 新品牌候选有只读模式但未接 CI，生成可掩盖提交漂移 | Windows 五个输出在生成前检查；全量 raster 检查先解决跨平台字体差异 |
| 合入闭环 | 已有 PR 模板与证据要求，但候选范围、红项归属、复评触发不够集中 | 在 CONTRIBUTING 补完成定义，复用既有 manifest/fingerprint |
| 安全维护 | 有依赖锁定与权限规则，缺统一扫描及例外流程 | 首批补维护规范；自动扫描后续单独验证，当前不能宣称已部署 |
| 文档与基本一致性 | 存在机器绝对链接和当前入口缺项；并非完全没有 Windows 文档 | 当前入口与新文档先治理；历史冻结证据不批量改写 |
| 价格时效 | gate 要求余期超过八天；运行时也拒绝过期证据 | 保留检查，输出技术截止并在余期十四天内提示，补刷新流程 |

第一份审计需纠正：当前 gate 技术截止是北京时间 **2026-11-01 08:00**，不是证据到期的 11-09 08:00；到期前七天提醒已晚。OctoDesk 已有带要求数量/唯一性检查的台账生成器，但缺独立持续校验。SBOM 有生成与消费检查，ignored 不等于不可复现。导航、决策记录和工作包进度可以分工，不能仅因多个文件存在就要求合并成第四份总账。

未复算“217 断链 / 167 零入链”等全量统计，不把这些数字作为实施验收依据。未验证在线定价、远端 branch protection 或 required checks。

## 2. 首批实施范围

1. `scripts/workspace-boundaries.ts`：精确允许核心当前使用的 Node 能力；拒绝文件/网络/模块加载器及未登记子路径。适配器仍可使用基础设施。这是静态导入边界，不是任意 JavaScript 能力沙箱，不宣称能拦截全局 fetch 等所有动态副作用。
2. 三个 workflow：补触发输入；setup-node 读取 `.node-version`；Windows 先装 Chromium、再只读检查品牌、再构建；Windows browser 单独执行。公共 Linux gate 之后执行 Firefox/WebKit。
3. [登记表](../../.github/development-checks.json) 与 `check:development-policy`：检查事件/输入、平台、实际检查命令、生成前顺序、条件表达式及不可忽略失败；纳入日常 gate。注册范围有限，不推断所有测试都已覆盖，也不推断远端运行结果。
4. [贡献指南](../../CONTRIBUTING.md)、[Windows 指南](../development-windows.md)、开发指南、PR 模板和 [安全规范](../../SECURITY.md)：补候选范围、基线/新增/归因未知失败、独立复核与证据失效条件；保持签名/安装/真机/真实服务各自独立。
5. 价格脚本仅增加日期与临近边界提示，未联网刷新、未改变有效期、未移动或放宽检查。
6. 当前文档入口补本方案与 10-22 产品候选指针，不改写历史裁定或验收结果。

未动产品功能、共享合同导出或生成产物。原有 `@anyvia/connector-api/integration` 边界错误保留，不能顺手放宽成所有子路径。品牌 CI 接入依赖工作区已有未提交的品牌生成器、权威源及五个输出；交付时必须与该品牌候选一致，不能把这份 workflow 单独提交到缺少这些文件的旧 HEAD。

## 3. 后续批次与完成条件

按依赖推进，不替 owner 设日历排期或自动催办。责任归仓库维护者，具体实施会话在候选记录中认领。

| 批次 | 工作 | 完成条件 |
| --- | --- | --- |
| A：当前产品候选收口 | 归属并处理现存边界/类型红项；在匹配环境运行新增 CI 任务 | 同一候选的必跑项结果齐全；远端 CI 与本地分列；不以本轮 54 项代替全 gate |
| B：覆盖清单扩展 | 扩展现有登记表至其他平台、测试分类、平台 skip 和临时隔离；新用例不能无适用执行入口 | 删除入口/错误 skip 有反例；隔离记录原因、责任与恢复条件；无静默重跑掩盖失败 |
| B：当前 OctoDesk 台账 | 新增只读校验，独立于会写回状态的生成器 | 固定 J01–J22/P01–P08 分母、合法状态、PASS 证据关联、失败与未知结果保留；反例验证遗漏/伪 PASS |
| B：文档检查 | 先检查规范与新改文档的仓内链接、机器绝对链接、命令名；历史问题建立基线 | 解析围栏/锚点/行号/跨仓引用，避免误报；新增问题不能扩大；冻结来源不被自动修写 |
| B：依赖与凭据 | 先对待提交内容做高置信扫描，再建立运行时/工具/fixture 的依赖评估 | 输出仅路径/行号/规则，不输出秘密；合成 fixture 与真实风险可区分；例外有影响和复核触发；不把联网 audit 塞入全部离线 gate |
| C：异步代码与格式 | 选高风险模块试点类型感知 Promise 规则；明确例外；新增 EditorConfig 前处理冻结/生成文件范围 | 正反例可说明规则价值；不重排全仓，不为过规则自动吞异常 |
| C：生成器与文档元数据 | 扩展输入/输出/环境登记；新文档统一状态字段；全量品牌确定性另验 | 提交前漂移能拒绝，跨平台差异有明确权威环境；历史文件仅按证据确认 superseded |

不纳入本轮：全仓 Prettier、批量归档旧文档、commitlint/CODEOWNERS、未经论证的覆盖率阈值、统一所有文档语言、自动依赖升级、修改远端保护、发布或部署。

## 4. 双 subagent 审查与问题关闭

| 审查方向 | 初审发现 | 实施后复评 |
| --- | --- | --- |
| 门禁与 CI | 实测 node: 绕过；Windows browser 缺入口；路径漏项；brand 检查顺序 | 54 项通过；初版登记检查器 `if: false` 可绕过，经修复及 job/step 反例关闭；补登记实际多设备验收命令；无剩余限定范围阻塞发现 |
| 规范与交付 | 价格八天窗口、历史 hash 保护、状态职责、Windows 入口、安全维护 | 固定时钟验证正常/预警/边界通过/边界拒绝；要求补 native headers/lib 准备步骤，已补；无剩余限定范围阻塞发现 |

首批两个审查者均未参与文件实现，并彼此交叉核对结论；后续贡献与复核另见 §6。复评只覆盖本工作包差异，不是整个庞大工作树的独立验收。

## 5. 验证与限制（2026-10-22）

| 验证 | 结果与范围 |
| --- | --- |
| 边界与登记回归 | 两文件 54 项 PASS；含子路径/加载器拒绝、缺 CI 命令/路径、检查顺序、吞失败和禁用条件反例 |
| 登记一致性 | PASS；三份 workflow 与已登记范围一致 |
| Windows 品牌只读检查 | PASS，五个输出；未生成、未验全部平台 raster |
| 本轮 TS 文件 ESLint | PASS；不代表整仓 lint |
| 价格当前检查与边界 | PASS；正常、十四天预警及八天严格边界均验证；未更新官方证据 |
| 当前规范链接 / diff 空白 | 五份现行指南 17 个本地文件链接目标存在（未验锚点、非全仓扫描）；`git diff --check` PASS，已有换行转换提示保留 |
| 整仓边界 | FAIL：`integration-transactions.ts` 引用 `@anyvia/connector-api/integration`，原有候选问题保留 |
| 根 TypeScript 检查 | FAIL：`product-navigation-ui.test.ts` 的 Window 声明及两个隐式 any 与已有记录一致；`personal-integration-identities.ts` 的 AuthenticatedSession 未导出为当前额外观察，未做基线复现，归因未知 |
| 完整 gate / browser 全集 / 托管 CI | NOT_RUN；当前整仓红项未收口，不能宣称合入通过 |

首次尝试直接调用 `node_modules/typescript/bin/tsc` 因本仓包别名布局不存在而失败；改用项目实际 `.bin/tsc.cmd --noEmit` 得到上述类型结果。该命令选择错误与产品类型错误分别保留。

本轮前置基线 HEAD 为 `a65fa427`；工作区已有大量未提交产品工作。本次候选文件清单/哈希、基线状态和验证摘要保存在本机 `artifacts/development-standards-20261022-162452/`，不将未提交候选描述为干净发布 commit。未提交、推送、安装、发布或修改远端设置。

## 6. 后续实施与复验（2026-10-22）

本节是 §2–§5 首批快照之后的进展，不把历史失败删除或改成当时通过。新增验证在独立工作树进行；主工作区其他在途改动保留，不提交或推送。

- 原有边界红项：仅允许核心通过 erased type-only 导入已公开的 `@anyvia/connector-api/integration`；运行时导入仍拒绝。执行接口类型移到 execution/ports，application 保留再导出，personal/ports 不再反向依赖 application。解析覆盖 `import = require`，有正负例。
- 原有类型红项：浏览器测试显式引用已有桌面 Window 声明；身份适配器导入已由其产品候选修正，本工作包未重写。根类型检查与完整边界检查已复测通过，完整 gate 待最终记录。
- 登记扩展至全部 7 份 workflow；补 macOS 全 Node/native/Chromium。进一步追踪确认 Windows 原有 `test-windows-architecture.ps1 -Firmware` 已覆盖 native 全集，因此不重复添加子集；修正该入口使用 `r6-isolated.py` 验证项目 runtime。测试分类与直接 AST 条件登记纳入 gate，外部双仓/资源前置和隔离单独记录，不把 skip 计为产品通过。
- 新增当前规范文档检查、凭据候选扫描、OctoDesk 台账结构检查、EditorConfig 与 Promise 规则试点。文档保护源和链接目标；凭据扫描覆盖 staged、UTF-16 与 Git binary 属性反例。台账仍为 30 项 NOT_RUN，不因结构检查升级。
- 根依赖审计发现 17 条公告，涉及 6 个包；定向更新兼容补丁并保留原始审计，独立冻结安装与根审计均通过，审计结果为 0。独立 OpenClaw macOS fixture 另用 scoped override 修补 npm 11.21.1（bundled brace-expansion 5.0.12）和 MCP SDK 1.32.1；OpenClaw 本体固定版本及 integrity 不变，只有 13 个依赖条目变化，独立锁审计为 0。旧锁保留在本轮证据中，新输出目录带依赖修订号，闭包同时绑定根 package 与锁哈希；前置校验拒绝旧锁、版本回退和 integrity 篡改。macOS 实际安装、签名验证、生命周期与闭包软件测试仍为 NOT_RUN，锁审计不替代它们。
- 全仓 lint 的 47 项红项已修正为类型导入、明确的测试类型、页面上下文 globalThis 和等价控制字符表达式，没有禁用规则；独立 reviewer 穷举 1,114,112 个 Unicode 码点确认表达式等价。全仓 lint 和根/examples/Web 类型检查复测通过。
- Windows 负载客户端原来用 POSIX mode bits 误判私有配置，改用已有 handle-bound 私有读写函数，保留 DACL、链接与文件身份检查，IPC 断连保持原始请求未决、不重放。两个 GET API 台账补齐已有术语的授权读取说明，并由生成器更新 API 索引。
- 浏览器红项分为旧品牌选择器、关闭动画时序和真实 hover 对比度问题。测试改为定位当前可见品牌图及等待弹窗关闭后检查 open 状态，仍保留 CSP、同源、路径逃逸和业务断言；Owner 选中导航悬停继续使用 accent/contrast，4.5 阈值不变。兼容入口的构建产物测试移入串行 smoke，Windows/macOS 补入口，Linux 保留完整 gate 入口；15 秒期限及原断言未改。
- 架构包的 API 索引预检提前到清空旧生成目录之前；真实负例中旧索引被拒绝，已有 192 个生成文件哈希不变。这只保证 API 索引失败前保留输出，不宣称整个构建具备原子性。独立消费者检查分开 stdout JSON 与 stderr 诊断，并按本次打包版本、文件名和完整性值更新本地包的临时锁条目；第三方依赖图仍必须与模板一致。

本轮一次错误的检查编排让会重建共享输出的架构包检查与 Node/browser 同时运行。它因主工作区与冻结快照的合同字节不同而遇到索引漂移，并清空旧输出；受影响两轮日志保留为 `node-invalid-concurrent-build.log`、`browser-invalid-concurrent-build.log`，不作候选通过或产品失败证据。此后按快照自身权威生成索引，并把生成型检查与消费者验证串行安排。主工作区仍可能有其他工作包继续变更，最终证据只覆盖记录哈希的快照。

第三轮完整 gate 的构建、lint、类型和静态门禁通过，但 Node 留下 6 项失败，原日志保留为 `gate-full-attempt3-six-failures.log`。后续将备份两处普通文件创建改为既有私有文件 helper，配对关闭并保留精确文件身份；管理员回归 5 文件 21 项通过。这里的 mode 777 是封装层对“不满足私有权限”的标记，不是对实际 Everyone 权限的判断。工作区执行测试改用小型真实 Git seed，保留真实 clone/worktree/patch、并发内容保护及原超时上限。Promise 与 traceability 检查器回归移至串行 tooling，完整 gate、Windows 和 macOS 均有入口；实际 lint 与 traceability 检查仍在日常 gate。私有入口启动单独复现超时后，发现普通入口会先加载无关 execution 依赖；现改为按显式模式加载，普通入口先校验 env 再加载业务模块。原 20 秒启动期限及 12 秒拒绝期限保持不变，定向 20 项通过，正常启动约 9.5 秒。另修补拒绝测试的证据漏洞：必须无启动错误、无信号退出、明确 exit 1，并匹配安全拒绝文案；不再把超时的 null 状态当作拒绝。补强后复验与最终完整 gate 结果另记。
随后补强安全拒绝文案的定向复验仍为 20 项 PASS（其余 142 项因本次筛选未执行），正常启动约 5.8 秒。普通权限备份回归 4 文件 20 项 PASS。交叉复评补充了两个真实构建入口 smoke：execution/recovery 的相对路径必须由对应 compose 返回单条脱敏 INVALID_REQUEST，同时确认普通 .env 目录未被读取或改写；它们不代表真实模式服务验收。

交付脚本 `test:delivery` 只重建 Web，不重编译 Gateway。`architecture-delivery-rMG9a5` 的 source/Web 流程通过，不能据此声称新 Node 入口构建通过；第一次 smoke 误用了旧 Node 构建，6 项通过、1 项超时，日志 `validation-test-smoke-stale-node-build.log` 保留为构建候选失配。随后完整 `pnpm build` 通过，重建后的 smoke 与最终 gate 单独记录。
Windows native 使用现有 MSVC 与任务目录内的官方 LLVM 21.1.8；下载 SHA256 核验通过。尝试 VS Clang 组件安装超时的审计保留，随后撤销新增组件选择并确认 VS `isComplete/isLaunchable=true`、无需重启；未遗留未完成安装状态。native 全集 8 文件 10 项通过，但 ASan 的 Windows interception 警告及 C 编译弃用警告保留，不宣称 Linux/macOS sanitizer 或真机验证完成。

后续交叉复评中，治理 reviewer 提供的临时 OpenClaw fixture 锁候选被本工作包采用，因此不将其对该锁的自验称为独立实现验收。最终 fixture 锁、版本/SRI 约束与闭包差异由未参与其实现的门禁 reviewer 独立复核；两人交换结论，限定范围未发现新增实现阻塞。完整验收仍取决于最终检查结果，不把审查无阻塞等同于全仓可合入。

本次原始日志与候选哈希位于本机 `artifacts/development-standards-followup-20261022-164143/`；首次文档行号解析、登记生成和复测中的失败日志保留。最终验证结果、双 reviewer 复评和仍未验证范围在完成本轮检查后记录于此。

## 7. 按用户选定范围交付（2026-10-22）

用户在出现时快时慢的超时后明确选择：**补完其余检查，保留超时红项并交付当前结果**。因此本工作包以可审查改动、原始失败与后续检查证据交付，不继续反复重跑 Node，不宣称默认门禁全绿、允许合入或产品验收完成。其他在途改动保留，未提交或推送。

本轮冻结源码为独立 Windows 工作树，基线 `a65fa427a30db2ee1cbe73aeccf8351178062de1`，合同版本仍为 local.8；主工作区随后继续发展，不能把此处结果外推至它的所有新改动。源码清单共 9,852 文件，`final-gate-source-before.json` 的 SHA256 为 `dfd62aa9b39046602f9be043db8d91115ee58e30e458d3743f3123ab81f5f4c7`。该清单不包含 ignored 构建产物，实际构建与 smoke 证据另列。

| 检查 | 结果与边界 |
| --- | --- |
| 默认 `pnpm gate:full` 前半段 | 构建、全仓 lint、根/examples/Web 类型、登记/覆盖/文档/台账/价格、Web 客户端、边界与升级追踪全部 PASS |
| 默认双 worker Node 全集 | **FAIL**：445 文件中 428 PASS、2 FAIL、15 SKIP；2,859 项中 2,827 PASS、2 FAIL、30 SKIP。两项为 `idempotency` 与 `multi-device-capability-probe` 的原 30 秒超时；前者另有超时后清理 SQLite 的 EBUSY |
| 原红项在该默认轮次中的结果 | 工作区执行链、设置完成、备份文件均 PASS；private-fs 161 PASS/1 SKIP，真实启动约 11 秒。但后续单 worker 再次启动超时，**启动稳定性仍未关闭** |
| 两个新超时文件的单 worker 定向复验 | 2 文件 4 项 PASS；关键用例约 2.1 秒、1.4 秒。仅为定向证据，不替代默认全集结果 |
| 单 worker Node 整轮复验 | **未完成，已观察到 FAIL 后取消**：private-fs 的真实启动再次触发原 20 秒期限。按用户选择，仅停止本工作包管理员桥运行，保留 partial 日志及取消记录；桥断连不算干净完成或 PASS |
| 完整重建后的入口 smoke | 2 文件 7 项 PASS，含真实 execution/recovery 入口分支及安全拒绝；不是两模式真实服务验收 |
| 独立补跑 tooling | **FAIL**：5 文件中 3 PASS、2 FAIL；333 项中 331 PASS、2 FAIL。Promise 规则验证及 upgrade-traceability 的首个正例均触发原 30 秒期限；串行执行未关闭稳定性红项 |
| 独立补跑 smoke / native / e2e | smoke 2 文件 7 项 PASS；native 8 文件 10 项 PASS；e2e PASS。e2e 仅为合成来源→网关→两个 WebSocket→内置 test-inbox，保持 side_effect_allowed=false |
| 普通权限 Chromium 全集 | **FAIL**：47 文件中 46 PASS、1 FAIL；186 项中 185 PASS、1 FAIL。`personal-human-ui` T03.569 的认证器登记成功提示轮询失败（实际用例约 3.8 秒），并非 Vitest 整用例期限超时；功能或时序归因未关闭 |
| Chromium 红项定向核实 | 原文件、原断言和期限下，1 PASS/1 FAIL；同一提示轮询再次失败。不能归为整套并发才会出现的问题；后续凭据保存、硬件声明、口令清空及撤销断言未执行到，保持独立浏览器红项 |

曾观测到系统可用物理内存约 320 MiB，幂等性用例从上一轮约 1.3 秒增至约 45 秒；这些支持资源压力解释，但没有证明它是唯一原因。没有增加超时、删除断言、改变跳过条件或关闭其他任务。默认双 worker、tooling 的稳定性及启动超时根因仍为开放红项。

Chromium 前置另有执行环境差异：普通 shell 可见既有 Playwright 1.64.0 的 headless shell 1248，并能使用同一项目 runtime 启动 Chromium 156.0.8078.4；管理员环境中 Node 的 existsSync 返回 false。未确定可见性差异根因，未修改 ACL 或安全设置，改在普通 shell 运行浏览器全集。两种权限下的启动日志与管理员失败日志均保留，不把启动前失败算作用例已有效执行。

主工作区收尾扫描的 620 个候选文件中，三个新增 PEM 动态拼接表达式被原扫描器误报为私钥；核实它们调用运行时导出并编码，不含硬编码密钥。本工作包没有修改这三个产品/测试文件，而是在 `scripts/check-secrets.ts` 按 PEM payload 字符识别，保留实际换行、转义换行、传统加密头和各类私钥块，并补 PKCS8 ENCRYPTED 检测。交叉复评指出首版会漏报静态分段拼接；已通过等长空白处理相邻字符串连接符，保持原行号和原始内容 fingerprint，并补三种引号正例。最终 `tests/secret-policy.test.ts` 共 27 项通过，相关 ESLint 通过。这两个文件属于冻结清单之后的主工作区收尾增量，未写入验证快照；它们仅使用该次定向回归证据，不宣称已在上述默认全集中验证。检测仍限于明确支持的高置信模式，不执行源码求值，也不构成全部历史或凭据审计。

历史通过仍保留精确范围：独立架构包消费 14 项、公用工作区包消费 9 项、根和 OpenClaw fixture 的锁审计为 0 条已报告漏洞。fixture 审计不等于 macOS 安装/签名/生命周期验证；`test:delivery` 的 source/Web 通过也不代替 Node 产物构建证据。未验证托管 CI、远端 required checks、macOS/Linux 当前候选、真实双仓/真机/真实账号、生产配对或 72 小时长稳。

主工作区最终登记、现行文档检查通过；修复后的 `--changed` 凭据扫描覆盖 620 个候选文件，无高置信命中。`git diff --check` 通过，换行转换提示保留。最终逐文件复核确认冻结源码 9,852 文件无差异，前后清单 SHA256 完全一致。该次读取时主工作区相对快照已有 116 个内容不同文件及 45 个新增文件，包含本轮报告、PEM 修复和其他任务的在途变化；这不是归属清单，也不表示它们都经过冻结快照验证。详见 `final-source-verification.json`，未覆盖他人改动。

后续恢复验证时优先处理三个独立问题：Node/启动超时的资源与生命周期归因、tooling 子进程期限稳定性、T03.569 登记响应与可见状态的诊断。保持原始期限和安全断言，以明确候选重新验证；主工作区合同与其他改动更新后，不能复用本次冻结清单的全仓证据作为最新候选通过证明。远端必需检查与其他平台仍需各自在相应环境确认。

最终两位 subagent 已完成只读交叉复评，分别核对原始日志、失败/取消状态、清单哈希和主工作区 PEM 增量，并交换结论。在本工作包限定实现范围内未发现新增未修复阻塞；支持按用户选定范围交付当前结果，但默认 Node、tooling 与 Chromium 的 FAIL 仍开放，不形成全绿或合入批准。fixture 候选贡献的独立性限制仍按 §6 记录，未用互相同意替代验证。

本轮证据目录仍为 `artifacts/development-standards-followup-20261022-164143/`；`gate-full-attempt4-resource-timeouts.log`、`node-serial-partial-cancelled.log`、`timeout-retest-single-worker.log`、`final-tooling.log`、`browser-ordinary-final.log`、`browser-human-targeted.log` 与取消审计分别保留。
