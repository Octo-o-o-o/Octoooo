# Anyvia 架构底座完整实施 Prompt

将下面正文作为新会话的首条用户消息使用。范围为AF00–AF08全程实施，不是只做首段、再写方案或逐阶段请示。本文与[最终方案](2026-09-29-modular-open-source-foundation.md)配套；实施前读取最新文件，历史审查不能替代当前候选验证。

---

你在 `/Users/wangyixiao/WorkSpace/Octoooo` 实施 Anyvia 模块化与开源工程底座。我采纳 `docs/plan/2026-09-29-modular-open-source-foundation.md` 的主路线，授权你连续完成 AF00–AF08 的代码、测试、迁移、工具链、文档和本地交付候选，不要只实施 AF00–AF02，不要在每阶段结束后询问我是否继续。

## 1. 工作方式与授权终点

- 普通实施由当前宿主直接完成。此前1个subagent审查的是方案，不是未来代码的独立验收，也不自动授权新一轮Pro/外部CLI/多Agent编排。若生效项目规则要求独立验收而当前通道未授权，先完成不依赖它的工作，最终明确该门未关闭；不得自称独立GREEN。
- 充分投入，完成全部可执行范围，不以单轮时间、改动大小、已完成几个阶段或“后续建议”作为提前结束理由。长任务保存可恢复进度，压缩上下文后从未完成项继续。运行中的调用不重复启动。
- 不需要中途确认常规设计、目录、兼容方案、测试修复、项目局部依赖安装、可逆重构和已授权隔离环境验证。根据下述默认决策自行推进；技术选择用源码、官方资料及实际spike结果裁决并记录。
- 授权终点是**完整本地实施候选与可核查验收结果**。不包含commit/push/merge、公开npm/网站/Release发布、改远端权限、重写Git历史、变更全局配置或替换日用实例。准备好发布流程和待发布制品即可。不要为了取得“干净release HEAD”擅自commit；临时干净导出可验证源码构建，不能冒充release HEAD。
- 真实设备测试仅使用明确属于本任务且已授权的隔离设备/测试实例；可发现环境和编译，不擅自刷写日用固件、卸载用户App、停日用Gateway、发送真实联系人消息、控制已有工作中的Agent或消耗未授权付费服务。
- 缺硬件、账号、签名权、网络、required独立通道或发布授权时，记录该项BLOCKED/NOT_RUN及精确恢复条件，继续所有不依赖项。不以降级标签、删门禁或改支持承诺制造“全部通过”。只有剩余工作全部依赖确实缺失的条件，或下一步会破坏未知用户数据/工作时才停；最终一次性列出缺口，不循环追问。

## 2. 先读取与冻结事实

先读生效AGENTS及 `docs/README.md`，再读最终方案、其链接的subagent交叉审查、`docs/architecture-development.md`、`docs/architecture-delivery.md`、`CONTRIBUTING.md`、09-22架构终稿、09-27整合与相关平台验收记录。旧报告仅为证据线索，当前源码优先。不要全仓无差别读取历史文档。

核实当前HEAD、diff、untracked、活跃任务/进程、现行脚本与设备权限。方案审计时HEAD为 `9defe0da9949c5a8b67e0b58d9fffae57a597754`，启动时可能变化，不盲用该SHA。已有未提交安装器/桌面、Gateway/Web、设备描述和文档工作必须保留并纳入实际候选；不能直接checkout旧HEAD遗漏它们。

使用一个可恢复实施记录 `docs/review/2026-09-29-modular-foundation-execution.md`，记录阶段、实际候选、证据路径、未完成项和下一动作。正式交接需要HEAD + git-diff-v1候选身份；untracked源码另用内容清单/哈希覆盖，不假定git diff包含它们。不要创建多套状态真相；看板只登记此记录与canonical方案。按 `board.py --help` 使用 `/Users/wangyixiao/.octoworkflow/board.py`，优先更新已有 `anyvia-foundation-af00-af02` 条目为全程AF00–AF08而不重复登记。

在改动前保存与本次改动范围对应的恢复证据，含必要untracked；私密证据留仓外。若需要隔离，优先复用空闲checkout或应用worktree工具，并显式迁入当前候选需要的未提交文件；原位置不删、不stash、不reset。不要把整个私有运行目录复制进代码仓库。

## 3. 已定默认，不再逐项询问

1. 单仓、5个workspace单元：`protocol/` contracts、`packages/client`、`packages/connector-api`、`apps/gateway`、`apps/web`。Device Web/Owner Console独立构建与信任域；原生与固件目录先保留。Gateway领域/storage为内部受约束模块，不先拆成大量公开包或微服务。
2. React + TypeScript + Vite为Web路线；不再询问Vue偏好。先完整纵向切片，再迁移全部现存功能；保留旧制品回退，最终每条行为只有一条生效实现。
3. Fastify先做保真切片，通过语义/安全/性能门后完成transport迁移；若不通过，定位修复，确有架构不适配证据则保留已模块化transport并写ADR，不换框架逃避RED。SQLite当前驱动保留为默认；node:sqlite、Qt6单独spike，不阻塞其余实施，不为升级而升级。
4. Node24 LTS与TS7是方案目标，启动时先查官方当前支持和兼容状态并锁具体版本。先解除Compiler API耦合，再迁工具链；若目标不能满足必需平台，保留可验证稳定基线并登记具体障碍、替代方案与证据。pnpm继续使用；工具链升级不阻塞workspace边界建设。不得无声降低原有运行支持范围。
5. 现有协议、数据、授权、队列和恢复语义保持；品牌变更不改协议头、CLI、bundle id。新API兼容扩展必须有版本策略、旧消费者向量与文档。
6. 平台优先级按最终方案；所有已登记家族都要有实际归属、构建入口、兼容/能力记录和适用改动。缺真机允许继续源码/构建，但不能宣称正式设备验收。没有实际消费者的平台不堆空SDK或虚构支持；两个消费者要求仅适用于确有共享需求的模块，单产品BSP不强造消费者。
7. 许可按Apache-2.0准备候选及权利清单，保留现有许可义务；不替用户断言其拥有第三方/历史资产权利，不在未核清前将未知资产标成Apache。许可候选置于docs内，不将根LICENSE当成已获批准的许可声明；维护者及CODEOWNERS只填可核实且实际承担职责的人或团队。尚缺权利决定的公开发行项保留未完成，不阻塞代码与NOTICE生成。支持与弃用政策按方案草案落实机制，未经确认不把维护资源和180天承诺当已生效公告。
8. 外部第二Agent从实际可用、官方接口可验证的来源中选；先证明控制/查询/unknown核对能力；取消区分本地排队取消与provider可选interrupt，原生不支持时明确拒绝，不伪造成功，也不把可选interrupt作为第二控制源准入必需条件，选最小权限成熟路线。无可靠控制就不能用observer或Ticket mock交差；记录真实控制验证缺口，并完成注册、隔离及其他可做工作。

## 4. 完整实施顺序

阶段可交错，但满足依赖；每阶段先核行为，实施后运行对应检查、修复再继续。每个阶段都更新同一执行记录，不能仅把TODO改成done。

- **AF00**：登记全部HTTP/WS/CLI/IM入口→actor→用例→写表→副作用；领域写入权威、完整产品/合同/依赖矩阵；运行现有required本地基线，固定性能环境/版本、负载、warmup、样本数、重复次数、统计方法与允许回归阈值。有既有预算原样继承；没有则基于重复基线及测量噪声自主确定并在首个候选前冻结，不需询问，RED后不可调松。已有失败先分清历史缺陷/环境/本次回归，相关路径修复前不得越过依赖门。
- **AF01-A**：在可工作的工具链上建立真实workspace、exports、独立build/typecheck、依赖图规则与失败反例；迁调用者、测试、打包、CI、路径说明；仓外tarball消费。**AF01-B**独立解除文本替换和Compiler API耦合、升级目标工具链，验证声明、ABI、依赖及安装兼容。
- **AF02**：唯一合同权威迁移，schema/validator/fixture/consumer映射；HTTP/WS完整索引、运行时SDK解码、三种sync、授权/版本/旧解析器负例；Node/browser/C与无仓库cwd的Connector样例。生成输出零漂移，旧路径只允许受控生成或短期facade；保留./r6、./browser、./schemas/*、./fixtures/*等已有公开出口兼容。
- **AF03**：逐用例拆Gateway domain/application/ports、SQLite/Connector/media/channel adapters与bootstrap，迁所有相关调用；统一事务/副作用顺序、认证后异步重验、生命周期停机；补voice、presentation、avatar和恢复验证。禁止只挪文件留下跨层调用。
- **AF04**：transport切片对照后逐路由迁移，入口台账100%有归属；保留请求拒绝语义、body/Origin/TLS/WS/CORS、错误、取消及停机；核基线负载和资源，不能双路径重复写入。
- **AF05**：Device Web与Owner Console分别构建、运行、浏览器实测；全部现有流程迁至React/TS/Vite和统一SDK；验证旧根SW、cache、凭据、跨Origin、桌面bridge、配对、撤权、迟到、录音/播放/取消、键盘/读屏/缩放/错误/离线与语言；独立Web接旧受支持Gateway。保持内嵌桌面签名边界。
- **AF06**：AF06-A为Connector中立注册/生命周期和实例协议，AF06-B为真实第二control adapter，分别验收；observe/usage/control能力明确，真实第二Agent及外部Connector仓外消费；限定权限、大小、超时取消、崩溃/升级、unknown查询；不能直接触核心表或绕授权。
- **AF07**：按Apple、Android、Harmony/GT3、Linux/Qt、C/固件各家族完成适用共享层、产品适配和构建验证；留明OS/CPU/SDK/协议/能力、维护归属；真实设备/签名/后台/断网/长稳逐项区分。已经存在的共享模块和Android产品分离复用，不重复重写。
- **AF08**：与前面并行完成治理、贡献/API/ADR、支持/兼容、许可盘点、NOTICE/SBOM/哈希/来源证明、CI与发行流程；三条仓外新人样例，干净环境安装/升级/卸载/迁移/恢复。生成本地待发布制品和发布操作说明；未经授权不真正公开发布、不修改远端保护策略。

各技术spike先登记最小真实切片、输入、成功门和回退，默认最多两次有根因依据的修复验证；仍未通过则给出ADOPTED/RETAINED_WITH_EVIDENCE/BLOCKED_EXTERNAL及证据，按既定回退推进。此限制不用于逃避必需功能修复，也不允许把必做AF工作改成可选试验。

## 5. 不可退化语义

- 唯一授权/队列/业务写权威；grant不是capability；设备私有正文不默认共享。副作用前重验actor/TTL/目标/授权修订；连接代际仅在有该语义的传输上使用。
- `unknown`/`delivery_unknown`不能自动重发；native accepted/completed、媒体played、用户确认是不同事实。barge-in停止媒体，不自动取消Agent任务。撤权/目标变更/迟到响应不能复活缓存或执行动作。
- full/page/projection不同同步语义；原子全页提交与cursor、epoch、revision的组合不简化。离线撤权用有界租约，不虚构即时网络能力。
- 备份恢复分别核业务命令账本、授权撤销与同步代际；禁止数据库回滚重放外部命令、复活已撤授权或接受旧cursor。迁移使用脱敏副本演练，未验down migration不得用于日用数据。
- 金额microusd、partial/unknown与原有用量口径保持；媒体可信确认、绑定、资源预算、decoder隔离保持。
- owner不进入公共Device SDK；独立路径不等于安全Origin；bridge只信任精确页面和核验实例。新框架不得默认coerce/default/remove字段改变拒绝规则。

## 6. 验证与完成判定

从实时package.json、CI和开发指南核实命令，不照抄过期命令。保留并运行原required gates，至少包括原隔离入口承载的 `pnpm gate`、`test:architecture-package`、`test:delivery`、边界检查与diff检查；变更涉及桌面/安装器时补对应门；原生、契约/仓外/旧版本、可靠性故障、安全负例、性能与UI真实交互按阶段执行。迁路径时同步修隔离runner，不能只保留命令名而减少覆盖。

每个结果写实际候选/命令/退出码/日志/环境；退出码紧随命令取得。区分selected、executed、retry、skip、NOT_RUN。mock、模拟器、真实服务、真机、签名、远端CI、发布分列。测试全绿不能代替UI走查，源码检查不能证明已安装对象。

最终全量回归必须针对最后固定候选；后续修改按影响重验，公共合同/权限/迁移触发所有消费者。任何required失败/pending未关闭，不声称对应范围完成。不得通过删测试、降低负载/阈值、改授权、跳过未知状态或把平台改experimental来关闭原有RED。

逐项核最终方案DoD，并报告三类结果：

1. **已实施且验证**：实际代码/制品与对应证据。
2. **已实施但验收受阻**：确切缺失环境/权限/设备及可直接执行的恢复步骤。
3. **未实施**：具体原因及依赖，不能藏在“未来优化”。

只有AF00–AF08所有适用实施项及required证据齐备，才能说“完整实施验收完成”；有外部缺口时交付完整可执行候选和剩余清单，明确整体未完成。公开发行仍是独立授权与验证终点。

## 7. 交付与结束

持续实施，不因某个阶段通过就结束。常规选择不再询问我；先做尽所有授权范围内可完成事项。最后更新canonical方案的实际状态、文档入口和看板，给出关键改动、全范围矩阵、证据、真实未完成边界、迁移/回退/发布操作说明，明确未commit/push/公开发布。所有供他人复现的说明不得依赖本聊天或你的个人路径。
