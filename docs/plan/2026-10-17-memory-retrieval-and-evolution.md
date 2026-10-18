# Anyvia 记忆检索与演进方案

日期：2026-10-17。状态：研究文档已定稿，四项评审问题均在方案层关闭；未实施，未做 Anyvia 本地效果或性能验收。

正本：本文。审查与裁决见[交叉评审记录](../review/2026-10-17-memory-retrieval-cross-review.md)。

本文是 [10-09 产品定位](2026-10-09-complete-implementation/START-HERE.md)、[10-11 权限与执行架构](2026-10-11-multi-device-agent-cloud-architecture.md)的专题增补。保留现有 dirty 工作，不替换旧正本。本轮仅形成研究方案，不构成施工、部署、采购、模型调用或外发资料的授权。

## 1. 决策摘要

建议投入的是：让现有个人资料更容易被找回，并在既有授权下形成更合适的有限上下文。首批验证词法增量，不默认建设向量记忆系统。

Anyvia 已有个人 Vault、来源和版本、候选确认、受控模型维护及资料双授权。它的价值也包括单用户、单设备、单 Agent 下的个人资料维护和代表沟通。本专题提高这条主线的可用性；不以跨 Agent 切换作为价值成立的前提。

本轮作出五项裁决：

- 先用 0.5–1 人日筛查已授权真实需求；只有发现重复漏检和可用样本，才进入首批“评测基线＋中文及混合语言词法发现＋精确标识符保障＋有限上下文选择”。 BM25 是否进入默认实现，由其相对简单词项排序的增益决定。
- 主借鉴对象仅三个实际仓库：QMD、EverAlgo、EverOS。 借局部算法、接口和工程约束，不整包接入。sqlite-vec 是后续向量路线成立后的可选部件。
- 向量、RRF、rerank 分别通过门槛。 向量默认关闭；RRF 不是语义能力或答案置信度；不默认添加 query expansion、图谱、Python 服务和外部模型调用。
- 复用 PersonalMaintenanceManaged / PersonalMaintenance 及 memory:propose。 首批不新增 Episode、AgentExperience、Reflection 调度器或自动 Skill。后续整理只能是现有候选链的策略增量。
- 当前 SLO 收敛优先。 离线资料集和算法实验可并行；会影响共享 Gateway 的默认运行时发布，排在相应拓扑既有 SLO 修复之后。新检索局部通过不能抵扣旧 FAIL。

这是投资判断，不是性能预测。若最佳词法方案已经解决主要真实问题，或没有足够真实样本证明进一步收益，本专题可以在需求筛查或词法方案结束。当前建议只投入需求探针，不把后续完整建设预算视为已获收益证据。

## 2. 证据范围与现状裁决

### 2.1 本轮使用的证据

已完整阅读附件中的 advice-1.txt、advice-2.txt、advice-3.md 和 1,537 行 source-packet.md。Anyvia 事实以 packet 内逐文件摘录和 SHA256 为准；HEAD 为 7fd9c37e021af733ff7cc9a378a21e1a317419aa，存在其他任务的未提交修改，HEAD 不替代这些文件 hash。

社区事实来自官方仓库、固定 commit 源码及官方文档，核验日期均为 2026-10-17。以下五种证据分别处理：

源码证明已经实现的机制；
上游测试覆盖的行为；
上游报告的 benchmark；
本文提出的设计判断；
尚待进行的 Anyvia 本地验证。

本轮没有运行社区项目、Anyvia 产品代码或私有样本评测。下文成本和门槛均为建议预算或待测值。

相对源码链接按未来正本位于 docs/plan/ 计算。packet 未给出的实现、路由和完整适配链，明确列为未知，不由社区源码反推。

### 2.2 已有能力、缺口和边界

| 领域 | packet 已证实 | 本专题的增量与限制 |
| --- | --- | --- |
| 个人资料 | fact/preference/direction/observation/context/case_requirement；confirmed/candidate/conflicted/deleted；来源、revision、purpose、期限、case | 不重建模型，不把 semanticKey 当向量或全局实体 ID |
| 现有搜索 | 内存 SQLite FTS5 trigram、完整子串过滤、更新时间排序；按 space 分区和水位失效 | 缺少可解释相关性排序及较宽松的改写召回；是否需要向量尚无证据 |
| 查询生命周期 | ready/not_ready；building/budget_limited/stale/failed；游标 MAC 与 snapshot；回查当前记录 | 沿用失效规则；新相关性排序不能偷用旧更新时间游标 |
| 有限上下文 | selectPersonalContext 区分确认、用途、期限、case 和同 semanticKey 优先级；DataAccess 双授权编译 | 不能只对命中集合排序而丢失更高优先级要求；检索不授予披露权 |
| 模型维护 | Managed 真实受控 transport，PersonalMaintenance 作业、取消、未知状态、结果解析和候选落库 | 可改进选材和候选质量；不是新增一套维护系统 |
| 外部提案 | OAuth memory:propose＋Owner 精确 candidate permission；身份、类型、key、次数、字节及来源限制 | 沿用原接口；不把可提案改成可确认、可自由搜库 |
| 删除与锁定 | 删除派生子记录、抑制旧来源、清相关资料包；锁定清搜索并推进代次 | 新索引、任务、评测派生物必须接入同一失效链；不声称外部服务已经遗忘 |
| 工程门禁 | AST workspace boundaries、依赖环和层间约束检查，package 已注册脚本 | 补新模块的已有门禁覆盖，不引入重复门禁系统；本轮未运行门禁 |

对应源码：
[协议](../../protocol/src/personal-node.ts)、
[搜索索引](../../apps/gateway/src/adapters/sqlite/personal-search-index.ts)、
[Vault](../../apps/gateway/src/adapters/sqlite/personal-vault.ts)、
[上下文策略](../../apps/gateway/src/modules/personal/domain/policy.ts)、
[DataAccess](../../apps/gateway/src/adapters/sqlite/personal-data-access.ts)、
[Managed 维护](../../apps/gateway/src/gateway/personal-maintenance-managed.ts)、
[维护作业](../../apps/gateway/src/adapters/sqlite/personal-maintenance.ts)、
[候选权限](../../apps/gateway/src/adapters/sqlite/personal-candidate-permissions.ts)、
[MCP](../../apps/gateway/src/gateway/personal-mcp-http.ts)、
[AST 门禁](../../scripts/workspace-boundaries.ts)。

两项容易误写的细节：

- PersonalSearchIndex 默认预算是 512 MiB；64 KiB 是构造函数允许的最小预算。页数、临时预留和其他 native 内存不能混成一个已经证明的进程 RSS 上限。
- searchRecords 的 includeInactive 默认是 true，并不默认只返回 confirmed。它服务于 Owner 管理资料；提供 Agent 上下文则必须另经 confirmed、用途、期限、case 和双授权校验。
### 2.3 对三份建议的冲突裁决

| 说法 | 裁决 | 决策影响 |
| --- | --- | --- |
| 自动候选是空白，应补维护链 | 错误，packet 已有实现 | 只做增量，禁止第二套维护作业、授权和候选正本 |
| EverOS 基线是 v1.1.4 | 不能用于本轮；所读源码包版本 1.4.2，官方有该 release | 以固定 SHA 分析；不对未读取的 PyPI 发布物作推断 |
| EverOS SQLite 全部可丢 | 错误；unprocessed_buffer 不可从 Markdown 重建 | 不把“派生索引可重建”扩大为“整个存储目录可删” |
| Python 栈不同，只能借设计 | 过度绝对；小算法、接口可以移植，QMD 还提供 TS 代码参考 | 不为 RRF 启动 Python 服务，但允许有归属记录的局部复用 |
| Anyvia 缺架构门禁 | 错误；不能只搜索 eslint 配置下结论 | 复用已有 AST gate；具体 CI 调用覆盖仍由实施前核对 |
| EverOS 与 SLO 零相关 | 不解决 Anyvia 投递 SLO，但资源隔离、复合键和缓存生命周期有参考价值 | 借工程教训，不能声称解决当前瓶颈 |
| Reflection 应先做 | 当前收益证据不足；上游默认关闭并说明有损 | 待真实重复负担出现，优先级低于检索与当前 SLO |
| 先做混合语义一定有收益 | 缺 Anyvia 对照证据 | 同预算比较词法、BM25、vector、融合和重排的边际收益 |

- EverOS 的恢复代码明确保留 SQLite 未处理消息，足以推翻“全可丢”的概括：
- 固定源码：[cascade rebuild](https://github.com/EverMind-AI/EverOS/blob/736b82103557cc7d5886ae86c4fd0161e69983cd/src/everos/entrypoints/cli/commands/cascade.py#L506)。

这不是按三份建议的多数票裁决，而是逐项以当前源码证据裁决。

### 2.4 当前性能状态

[现行实施记录](../review/2026-10-12-multi-device-cloud-execution.md)写明：截至 2026-10-17，四拓扑最新本地 SLO 均 FAIL；旧 PASS 和 13 项本地 required 通过都不覆盖这个结论。仍有 WAL 长停顿和组合 ticket 积压过期问题。

本专题不重判根因，也不把静态阅读当成本轮运行结果。检索工作对共享执行路径的影响，必须在后续实际候选代码上测量。

## 3. 用户价值：限定三个场景

### 场景一：自己的资料换一种问法仍能找到

用户记得“客户数据库要求”，不记得原记录的完整措辞；或者输入项目名、版本号、设备型号和几个分散关键词。Anyvia 给出可查看出处的相关资料，保留精确编号，允许无结果。

现有能力是资料库与子串搜索；拟新增是宽松词法发现和相关性排序。中文同义、跨语言等无词面重叠的问题是否加入向量，取决于评测。不能承诺仅加 BM25 就能把“openGauss”理解成所有“国产数据库要求”。

### 场景二：给同一个 Agent 带上当前真正需要的资料

用户处理一个已有事项时，在 Anyvia 看见建议携带的少量已确认资料、当前事项要求及用途，选择后沿现有资料包编译、授权与领取路径提供给原 Agent。只用一个 Agent 也能减少重复说明和误用旧背景。

拟新增的是候选选择质量，实际处理、披露和最终发送仍由原链负责。相关不等于可发送；点击搜索结果不等于新授权。

### 场景三：已经授权的资料维护更少产生无用候选

用户通过现有维护入口，检查已确认资料里的重复、矛盾、过期情境。优先改善选材、来源展示和“没有有用变化就返回空候选”；不自动遍历全部会话。

这项能力已有真实实现。本专题第一批主要建立质量测量，不承诺新增整理算法。只有真实日用显示维护负担，才投资后续 Reflection 策略。

## 4. 社区选择：三个主对象，五个有明确去留的对照

### 4.1 主对象及固定版本

| 主对象 | 查看基线与日期 | 主要模块 | 推荐复用形式 |
| --- | --- | --- | --- |
| QMD | v2.8.3；facd35e01359e59d938bc9418e93fb9318addee3；release 2026-08-16 | src/store.ts、src/llm.ts、CJK 与 benchmark tests | 中文规范化、分离检索臂、来源映射及测试模式；可移植少量 TS 工具，不整包导入 |
| EverAlgo | 6053eb7db7145339de1db736d97194cb7798e20a；commit 2026-10-13；所读 rank 包 0.5.0rc3 | everalgo-rank/.../hybrid.py、[fusion.py](https://github.com/EverMind-AI/EverAlgo/blob/6053eb7db7145339de1db736d97194cb7798e20a/packages/everalgo-rank/src/everalgo/rank/fusion.py)、[maxsim.py](https://github.com/EverMind-AI/EverAlgo/blob/6053eb7db7145339de1db736d97194cb7798e20a/packages/everalgo-rank/src/everalgo/rank/maxsim.py) | 有界召回接口、RRF 和 child→parent 算法；按 TS 实现，首批不安装 RC 包 |
| EverOS | 736b82103557cc7d5886ae86c4fd0161e69983cd；commit 2026-10-16；包版本 1.4.2，release 2026-10-14 | 搜索 recaller、tokenizer、维护策略、rebuild 与 CHANGELOG | 查询和后台资源隔离、来源回查、整理约束及真实失败案例；不作为独立服务 |

QMD 与 EverOS 的发布日期可核官方 release；具体机制以表内 commit 为准，不以持续变化的 main 页面替代。

版本不能混用： EverOS 锁 everalgo-rank==0.4.1，不是上述 EverAlgo main 的 0.5.0rc3。EverOS SHA 中“无 AtomicFact 时回退 Episode 向量”的修复位于 Unreleased，不能写成已发布 v1.4.2 已包含。

证据：
[EverOS 配置](https://github.com/EverMind-AI/EverOS/blob/736b82103557cc7d5886ae86c4fd0161e69983cd/pyproject.toml)、
[EverAlgo 包配置](https://github.com/EverMind-AI/EverAlgo/blob/6053eb7db7145339de1db736d97194cb7798e20a/packages/everalgo-rank/pyproject.toml)、
[EverOS CHANGELOG](https://github.com/EverMind-AI/EverOS/blob/736b82103557cc7d5886ae86c4fd0161e69983cd/CHANGELOG.md)。

#### QMD：最贴近首批的代码参考

实际机制与取舍：

- CJK 处理对连续汉字等按字符插空格，再用字符短语查询。它解决 unicode61 的一部分中文可检索性，不提供同义理解。
- CJK 测试可借测试结构，不能作为 Anyvia 效果证明。
- BM25、vector、hybrid、rerank 可分离，这是应借的实验结构；原项目的强信号门槛、榜首奖励和融合权重不直接采用。
- 查询构造会拆 dotted version 等 token。Anyvia 的 1.4.2、1.4.20、grant ID 和 hash 必须走原始标识符匹配，不能让分词结果代替身份。
- chunk 表记录 hash、位置、序号和模型指纹。但该版 hybrid 路径融合时会丢 chunkPos，随后用词项重选片段、无匹配回落首段。Anyvia 必须保留真实命中 chunk，不能借它声称“语义命中→原文证据”已闭合。
[hybrid 路径](https://github.com/tobi/qmd/blob/facd35e01359e59d938bc9418e93fb9318addee3/src/store.ts#L5500)
[searchFTS](https://github.com/tobi/qmd/blob/facd35e01359e59d938bc9418e93fb9318addee3/src/store.ts#L4046) 有先全库限量召回、再过滤 collection 的路径，结果带正文。它不满足本方案的服务端范围前置规则，不直接复用数据访问层。
[searchFTS](https://github.com/tobi/qmd/blob/facd35e01359e59d938bc9418e93fb9318addee3/src/store.ts#L4046)

许可 MIT。整包要求 Node ≥22，依赖 better-sqlite3、sqlite-vec、node-llama-cpp、tree-sitter 等，并有缺模型时惰性下载。TS 外观不意味着无 native、平台或下载成本。首批只借局部代码和算法，保留归属，不将三模型链带入 Anyvia。

依赖证据：
[package.json](https://github.com/tobi/qmd/blob/facd35e01359e59d938bc9418e93fb9318addee3/package.json)、
[llm.ts](https://github.com/tobi/qmd/blob/facd35e01359e59d938bc9418e93fb9318addee3/src/llm.ts)。

- 对应 Anyvia： PersonalSearchIndex 的词法构造及后续内部候选排序。
- 可验证收益： 中文双字词、分散关键词和精确编号的召回、排序改善，不增加模型调用。

#### EverAlgo：借组合边界，不引入运行时

hybrid.py接受调用者注入 dense/sparse 函数，每路一次，各有候选上限；算子不内建存储和模型。注入函数当然可能有 I/O，“算法无存储”不等于整个调用无 I/O。

fusion.py的 RRF 很小，值得按接口借用。Anyvia 要额外做每路去重、完整 scope key、稳定同分排序。仅按裸 ID 合并，或让一个来源的多个 chunk 重复投票，均不可接受。

maxsim.py是 child 召回→parent 分组取最大值→有界回查。可以把 child 换成确定性文本 chunk，无须先用 LLM 抽 Fact。Anyvia 回查的是当前 Vault 记录，不能直接返回算法所取的完整 parent 正文。

许可 Apache-2.0；Python ≥3.12，rank 依赖 asgiref、everalgo-core、pydantic，所读版本为 RC。代码移植保留适用许可和 NOTICE，不为小算子增加常驻 Python 服务。

- 对应 Anyvia： 内部召回 port、候选融合及来源映射。
- 可验证收益： 向量若成立，是否补回最佳词法漏掉的材料；长文若成为问题，是否找到正确片段并节约实际资料包预算。

#### EverOS：维护和索引的工程约束更值得借

- Episode sparse recall使用分词后的 OR/SHOULD 候选及 BM25，提醒小语料常见词不能被处理成消灭整条查询的条件。Anyvia 先评测去掉完整子串过约束的收益。
- 中文 tokenizer保持入库、查询一致，但默认去短于两字 token，且停用词包含“不”“没”。借对称性，不照搬其单字和否定处理。
- skill 策略展示索引滞后如何造成漏提炼或错误覆盖，因而用权威源判断存在性。该文件还明示 retire 未实现，不能称其经验淘汰闭环已经完整。
- Reflection 默认配置默认关闭并说明合并有损。Anyvia 只借合并建议，不能自动 deprecate 旧记录。
- 1.4.2 发布说明记录后台 embedding 抢查询配额、索引 reader 生命周期及跨项目裸 ID 覆盖。它们支持资源隔离、完整复合键和长期运行测试，不证明 Anyvia 会有同样数值收益。

许可 Apache-2.0；Python ≥3.12、LanceDB/PyArrow、SQLAlchemy、文件监听和多包依赖带来新运维。其可信本地调用、明文 Markdown 和单机索引边界与 Anyvia 不同，不能用 user/project 筛选字段充当认证。
[SECURITY.md](https://github.com/EverMind-AI/EverOS/blob/736b82103557cc7d5886ae86c4fd0161e69983cd/SECURITY.md)

- 对应 Anyvia： 既有维护链的来源和质量约束、索引失效、资源调度。
- 可验证收益： 少产生重复候选、不把旧来源复活、后台任务不影响授权和投递。

### 4.2 其他对照及不采纳理由

| 项目与固定基线 | 实际对照机制 | 本轮去留 |
| --- | --- | --- |
| sqlite-vec，v0.1.9，2026-03-31；MIT/Apache-2.0 | C 扩展，vec0 向量、metadata/partition，支持内存 SQLite；不提供 embedding | 可选底层工具，首批不引入。小库先比较有界 exact scan；不要为小样本选 alpha ANN。pre-v1 和 Node/native 平台需固定发行物验证 |
| Mem0，Python v2.2.1，2026-09-25；Apache-2.0 | 当前自动抽取为 ADD-only，显式 update/delete 仍存在；检索先向量构造候选，BM25/entity 再加分 | 不采纳整套维护、存储；其关键词不能救回未入向量候选的精确 ID，是本方案的负面对照。Python、向量客户端及 NLP 模型增加成本 |
| Letta Code，v0.34.16，2026-10-16；Apache-2.0 | 原 Letta 仓库已指向现行 letta-code；Reflection 辅助 agent 管理记忆文件和 skills | 借“无持久价值则 no-op”的质量原则；不引入 agent harness、自改写身份或宽宿主读取权限。旧 V1 archive 不作为现行默认 |
| Graphiti，v0.31.1，2026-10-15；Apache-2.0 | facts/edges 带 episode 来源、事实成立和失效时间；fulltext/vector/graph 检索 | 借时间语义，不引入实体图、消歧、BFS 或图后端；未证明当前日用需要关系多跳。Python、图后端、抽取与 embedding 都有成本 |
| Hindsight，v1.0.0，2026-10-13；MIT | retain/recall/reflect，来源 observations，派生清理、迟到任务复核、多路融合 | 不引入第二套 banks、维护和后端。可把派生删除、异步迟到与重复候选作为验证用例；Python、PG/pgvector 等新增生命周期，即使嵌入式 PG 也非零运维 |

上述版本的官方发布记录分别可核；Letta 的现行入口也已核对，未拿旧版服务架构冒充当前默认。

四个特别有用的源码对照：

Mem0：候选并集必须读源码确认。
_search_vector_store的候选来自 semantic_results；
scoring还会先进行语义门槛过滤。不能看到“hybrid”就推断词法、向量形成独立并集。
Letta：质量 prompt 与确定性权限边界不同。
Reflection prompt区分一次性事实和可复用 Skill；这可作候选质量参考，但 prompt 约束不能替代 Anyvia 的确定性授权。
Graphiti：时间语义要分开。
- EntityEdge区分事实适用、记录及失效相关时间。历史事实仍可能为真，但授权过期仍禁止使用。首批不借此增加所有时间字段。
- Hindsight：来源可追踪不等于删除闭环。
- chunk 删除在删源 facts 前清派生 observations，防止只靠 FK cascade 留下仍能召回的旧总结。

以上加上 QMD、EverAlgo，覆盖了轻量本地检索、混合排序、Agent 记忆整理以及时间和来源关系。没有使用星数选型，也没有用社区自报 benchmark 填写 Anyvia 的预期提升。

## 5. 首批范围：最小但能闭环

### 5.1 做

- 建立固定的 Anyvia 检索与上下文评测集、当前实现 baseline 和硬负例。
- 在现有 Owner 资料管理流程增加可关闭的“找相关资料”能力，保留旧精确、时间序搜索。
- 原始精确标识符匹配；中文与英文混合词项；有限且有来源的别名；词项覆盖排序及 BM25 的独立对照。
- 返回可回查的记录引用，在 Owner 界面解释命中来源；选择少量完整记录，沿已有 DataAccess 编译。
- 接入现有锁定、代次、水位、删除、恢复、预算及失败状态机制；测当前 SLO 是否受影响。
- 对已有维护链记录有用候选率、重复率、重要纠错漏失率；不必先改模型模板。
### 5.2 不做

- 新建主 Agent、记忆数据库服务、明文 Markdown 镜像或双写 sidecar。
- Agent 任意搜索 Vault、新 MCP search 工具、模型生成 scope/grant、搜索后直接注入 prompt。
- 自动读取所有对话和附件；把调用开始、accepted、used、unknown 当任务成功。
- 自动覆盖长期偏好、隐藏旧事实、自动删除原记录、自动生成和启用脚本 Skill。
- 在 L1–L5、最终授权、投递、回执或业务写事务中执行 embedding、LLM 或索引更新。
### 5.3 暂缓且不预装

向量及 sqlite-vec、RRF、rerank、查询改写模型、跨语言深度语义、图谱、Fact/Episode 抽取、自动 Reflection、长期经验实体、按 revision 增量持久任务队列、长文片段对外编译。

每项有后续触发条件；“预留接口”不自动产生实施义务。

## 6. 查询与授权架构

### 6.1 角色及数据流

下图仅说明检索选材。既有维护另走已授权资料包与原维护作业链；索引只发现候选，Vault 和 DataAccess 决定当前是否可用及是否可披露。

```mermaid
flowchart LR
  O[Owner 认证与解锁] --> A[当前范围与用途校验]
  A --> I[内存允许集与优先级筛选]
  I --> R[词法候选排序]
  R --> V[Vault 当前版本复核]
  V --> U[Owner 选择完整字段]
  U --> D[DataAccess 双授权编译]
  D --> G[既有最终发送与领取检查]
```

### 6.2 两类搜索上下文，首批只开放 Owner 一类

Owner 本地发现。 已认证本人可在其获准个人空间内找资料；选择的 space、purpose、case 只是收窄条件。资料仍由可信 Gateway 在解锁状态处理。此内部本地查找不为了查找本身制造一个外部接收方 grant，也不要求先创建业务 Case。

现有授权作业内的内部选择。 后续若复用该算法，只能在服务端已经解析的精确 record revisions、字段和用途允许集中排序。不能把某次资料包权限扩成整个 space 的搜索能力。首批不为外部 Agent 增加此接口。

资料发给 Agent 时，仍满足现有 DataAccess 的 Case、处理方、接收方和发送边界。“无需 Case 的 Owner 搜索”不意味着现有编译接口也变成无 Case。

### 6.3 拟新增查询契约

新增一个 Owner-only 应用命令，例如 discoverPersonalRecords。名称是拟议接口，不声称仓库已有该路由。最终 HTTP path、Owner 身份句柄和组合根，由宿主依据当前代码定位，不能猜一个现有 URL。

外部输入只包含收窄与展示参数：

```typescript
type DiscoverPersonalRecordsInput = {
  spaceId: string;
  query: string;              // 最长沿用 200；有界 Unicode 正规化
  purpose: string;
  caseId: string | null;
  limit?: number;             // 默认 5，上限 20
};
```

以下只能由服务端构造为内部 SearchAuthorityContext，不得信任 caller 同名字段：

稳定 Owner/tenant 身份、nodeId、允许 space、用途和字段限制、case 绑定、授权代次、Vault generation、restriction/change sequence、精确允许记录集、预算、索引版本与当前可信时间。

请求中的用途、case 也须验证归属及实际有效性；“字符串看起来合法”不是授权。

内部候选只保留 recordId/revision、服务器范围指纹、索引 generation、命中类型、各检索臂秩；后续 chunk 才增加来源范围。ID 和匹配元数据同样按敏感数据处理，不写入公共日志。

首批返回顶端有界集合，不做相关性分页，避免把旧游标排序改坏。结果类型单独版本化：

- ready：候选 refs、服务器 snapshot、实际采用的检索模式；0 条是允许结果。
- not_ready：building/budget_limited/stale/failed，沿用用户可理解的现有含义。
- 权限不足使用现有认证、授权错误，不伪装成索引未就绪。

内部候选 refs 不是能力凭证；Owner 展示正文还要回查。后续新增分页时，游标必须绑定 query 摘要、完整 scope、purpose、case、允许集及授权版本、索引/模型/分词版本、snapshot 和排序键，不能复用旧 updated/id 游标。

### 6.4 先限定可搜索范围，返回前再验证

执行顺序：

- 从已有认证句柄解析主体，检查解锁、恢复隔离、空间归属和用途，记录当前 boundary/snapshot。
- 建立允许集。Owner 相关资料发现默认限 confirmed、当前有效且适用 purpose/case 的记录；管理 candidate、过期资料继续用旧管理接口。授权作业内还要限制到明确的 revisions 和 fields。
- 在适用范围内先处理同 semanticKey 优先级，排除已被更高优先级覆盖的背景；再完成精确、词法及后续可选向量候选发现。禁止全库 top-k 后才按 tenant/space 过滤，也不把无权字段送去模型后再隐藏结果。
- 明确事项硬规则由既有 Case 权威加入，不能依赖搜索命中。不能只对词法命中的低优先级背景运行 selectPersonalContext，而漏掉未命中的当前要求；相关分数不能覆盖这种优先级。
- 用 recordsByIds 等权威读取复核 identity、revision、state、purpose、expiry、case、代次和限制水位。异步期间变化则丢弃候选，返回 stale，或重新发起一次新的查询，不能把旧结果重新贴上新代次。
- 以重新取得的正文生成 Owner 展示和资料选择。DataAccess 编译及最终 handoff 再按原边界验证；检索成功不替代这两步。

如果内部允许集不能包含应优先的来源，不得用低优先背景绕过已知 Case 硬约束；应排除该组选材，或按既有规则提示缺少授权。具体优先级继续服从 policy/Case 权威，不能由检索分数重写。

范围前置也必须有界实现。 不能每次查询调用 records() 或 contextPreview()，同步解密整个空间。P1 在现有分批重建过程中，为新相关索引建立仅驻内存的必要元数据：

state、purposes、caseId、semanticKey、优先级所需 kind/actor、validUntil 和 revision。

它们与正文索引共享预算、snapshot 和清理生命周期，不成为新权威。查询在服务端 scope 与当前可信时间下先筛适用性、按等价于现有 policy 的规则处理覆盖关系，再 top-k；源变更或限制水位变化沿现有机制失效。

元数据不能代替最终授权；结构未建好或 snapshot 无法确认有效时返回 not_ready，不同步全库解密兜底。后续精确授权作业只使用获准字段的派生投影。

Owner 单空间索引与精确授权作业的排序可以共用纯算法；后者只对自己的允许集合计算相关性，避免以全库统计、全库向量候选或公共缓存间接携带其他空间、字段信息。

### 6.5 新选择必须贯穿编译和最终使用

宿主与独立 reviewer 核对发现：现行 `DataAccess.records/compile/validate` 只复核选中记录，没有在全适用集合重算 semanticKey 优先级；新增或确认更高优先级记录也不必推进 restrictionSequence，但会推进 search changeSequence。新模式不能把旧手动选择接口的保证解释为已经覆盖此竞态。

P1 因此增加独立 Owner 应用命令 `compileDiscoveredSelection`（拟议名）。它复用完整字段编译核心、双授权、预算消费和既有发送路径，保持旧 `data-contexts` compile 严格输入与行为。服务端认证的选择句柄绑定主体、space/purpose/case、完整 snapshot（含 changeSequence）、policy/index 版本、候选 revisions、字段、预算与期限；句柄只证明选材来源，不提供新授权。Owner 改选字段或预算时须得到重新验证的绑定，不能自行改 snapshot。

索引构建与异步准备在事务外完成。在与 compile 共用的同一权威 SQLite immediate 事务内，验证句柄、boundary、水位、当前时间，在已经完成的同快照内存元数据上重算 policy，回查选中 records 和 Case 原文，再同步调用编译核心并记账，中间无 await。不得在外层事务调用现行禁止此用法的 searchRecords，不同步解密全库。快照变化、元数据未就绪即拒绝并回到重新发现/确认，不以新 snapshot 给旧选择续期。并发写入必须受同一权威事务序列化约束；其他存储适配需要等价机制后才支持。

新模式 context 需保存与 contextId 绑定的受保护、版本化选择元数据，并在原 validate/enqueue/handoff gate 检查水位与期限。最轻实现是水位变化即使此新资料包失效；不在发送事务重建索引。可复用现有加密 case-object 存储机制，实施时核定具体兼容字段。新模式缺绑定、重启后无法读取或 policy 版本不符一律 fail closed；旧包维持原合同。不能仅靠进程内 Map 标识新包，也不能让客户端删标识降为旧包。

时间还会在没有写入时改变优先级：选择绑定的有效期不得超过该允许集中影响排序/覆盖的最近 validUntil（及原 grants/Case/选择期限），到期拒绝，重新发现；不能只看选中记录的期限。新资料包采用保守的整个 scope 水位可能因无关写入失效，这项易用性成本须计入自然任务观察。

P1 required gates 增加：检索后创建/确认高优先级记录、优先记录到期、复核后另一连接写入、编译后再变化、重启丢绑定、入口降级伪造；若重新计算改变选材，回到 Owner 预览，不静默加入未授权记录。

## 7. 首批词法实现与向量边际收益

### 7.1 先保留正确的 baseline

先记录当前 API 的实际行为：首 3 个 Unicode code points 触发 trigram MATCH、完整 query 的 instr 过滤、updated DESC/id ASC；短于三字符走现有扫描路径。

FTS5 detail=none 的 trigram 查询 token 有长度限制，因此不把取前三字独立判为 bug。算法对照另设共同允许集下的 B0，见 §11.2。[SQLite 官方说明](https://sqlite.org/fts5.html#the_trigram_tokenizer)。

新相关搜索与旧基线分离，不能直接删掉 Vault 返回前的 .includes(normalized) 校验，就把旧接口改成语义搜索。新模式需要自己的匹配证明、校验逻辑；身份和权限回查继续保留。

### 7.2 三个可分开判断的词法增量

精确通道。 对明确 record ID、版本、编号、路径和术语保留原串；只有该类标识符的既有合同允许时，才做大小写等规范化。1.4.2 不匹配 1.4.20，相似项目不能依靠模糊匹配获得精确标签。普通文本的 NFC、空白和大小写处理保留原文映射，不对 ID 做无差别 NFKC、去标点。

中文及混合词项。 把查询中分散的关键词用于有界候选发现，保留短字、数字、否定和排除信息。首个无模型实验比较确定性字符二元组、短语与 Intl.Segmenter('zh') 词项，不新增 Python 分词器。若选择 Intl.Segmenter，固定运行时和 ICU 指纹，不在不同平台悄悄换 tokenizer。QMD 字符短语只作低成本对照；完整中文问题仍被当成一个长短语时，原有漏检不会自行消失。

明确别名与排序。 通用公开词典可以版本化配置；私人项目别名只能来自 Owner 明确确认、当前可用的来源，绑定 space/purpose/source revision，用确定性映射派生，不让模型即时扩写项目范围。首批不建别名权威表，不把私人别名放进明文配置；现有资料无法无歧义表达的别名就暂不扩展，不能从普通叙述猜测。别名派生物按同一失效链处理。

词项覆盖、精确匹配优先作为简单排序，再与预分词 FTS5 BM25 比较。BM25 建新的内存派生 schema，不在原 trigram/detail=none 表上只换一个 ORDER BY 冒称完成。SQLite BM25 是数值越小排名越前。[FTS5 bm25](https://sqlite.org/fts5.html#the_bm25_function)。

所有查询语法由程序构造，使用参数化 SQL 和经转义的词项，不接受 caller 直接输入任意 FTS 表达式。

候选臂默认各最多 40 个，合并后至多回查 80 个不同 source records，包含须验证的私人别名来源和优先级相关来源，始终小于现有 recordsByIds 单次 100 条上限。需要补源时在预算内预留位置，不能后台循环翻页完成无界全库召回；不足则减少可选候选或返回明确未就绪。明确 Case 规则继续通过既有有界合同取得，不能靠此上限把规则裁掉。

### 7.3 RRF 与 rerank 的采用条件

只有最佳词法之外确有第二条有独立收益的候选来源，才评估 RRF。两路先按完整 scope＋recordId＋revision 去重；多个 chunk 对同 parent 只形成每路一次贡献；保留精确标识符候选的确定性优先级。RRF 使用预注册的 k=60 作为初始对照，不声称它最优。

RRF 分数不是答案概率。 QMD 无 rerank 分支的第一名可直接得到 1/1=1；EverAlgo 单路回退与融合结果又处在不同分数量纲。无答案检测必须单独校准，不能共用任意 min_score。未校准的语义候选只供 Owner 选择，不进入自动上下文路径。

源码依据：
[QMD hybrid](https://github.com/tobi/qmd/blob/facd35e01359e59d938bc9418e93fb9318addee3/src/store.ts#L5500)、
[EverAlgo hybrid](https://github.com/EverMind-AI/EverAlgo/blob/6053eb7db7145339de1db736d97194cb7798e20a/packages/everalgo-rank/src/everalgo/rank/hybrid.py)、
fusion。

Rerank 仅在召回已足够、仍存在明显排序错误时作小候选实验；最多重排 20 个候选，使用相同字段范围和上下文预算。不是为了形成完整模型流水线而开启。

## 8. 有限上下文与长文来源

### 8.1 首批兼容既有编译器

现有 DataAccess 接受确切 record revisions 和 fields，并编译完整字段；不支持任意 chunkText 或 recordSlices。资料和硬规则不能放进 maxBytes 时拒绝，不能静默裁剪发送。

该事实见
[DataAccess.compile](../../apps/gateway/src/adapters/sqlite/personal-data-access.ts)。

首批装配保留完整字段；新增选择绑定与原子编译命令见 §6.5，不新增任意片段：

- 先放当前事项必须携带的规则；不能因它不匹配搜索词而跳过。
- 按原 policy 消除不适用或被明确当前要求覆盖的背景。
- 以 source record 去重，按相关性选择完整的允许字段，默认建议最多 5 条。
- 以实际 JSON 序列化字节数及固定 tokenizer 计量，预算包括 provenance、规则及封装。建议实验上限为 2,000 tokens 且 16 KiB，取更紧者；实际还须不超过两个 grants 和原编译器上限。
- 有规则装不下则失败并说明；可选背景装不下则明确标注未纳入，不能宣称已经提供完整依据。单条长记录放不下时，不截断其 text 冒充原 revision 的完整字段。

Owner 搜索、查看长文仍可用。找到长文却无法按本次预算传给 Agent，是独立于“没有命中”的可观测结果。查询结果为空、候选不够相关、索引未就绪、资料超预算必须分开统计。

### 8.2 长文成为真实障碍时的条件扩展

先确定失败是“漏掉细节”还是“编译预算放不下”。只有真实样本显示这一障碍，再实施确定性 chunk 与片段编译；不先建 LLM Fact 抽取。

内部 chunk 身份至少包括：

服务端 scope、recordId、source revision、chunkerVersion、原文 UTF-8 start/end、命中 chunkId、index/model fingerprint。

边界落在合法字符和段落处，正规化文本另存到原文的映射。短记录不分块；同 source 默认最多两片，总预算不变。

返回前回查同一 source revision，再提取原文范围。源变更则旧 offsets 失效，不能安到新正文；不能拿开头段落或新摘要替代实际命中片段。范围与 hash 只是校验信息，不是授权。

对外片段使用必须作为新增版本的 DataAccess 选择、编译合同实施，完整更新：

严格字段校验；
资料包 digest；
接收方展示；
授权、撤销、领取复核；
新旧版本兼容测试。

旧完整字段合同保留；新版本只缩小已获准字段，不扩大接收方、用途或版本。未实现这一合同前，chunk 只用于 Owner 本地定位、排序，禁止作为任意文本塞进旧 payload。Case 硬规则不参与自由裁剪。

## 9. 可选 embedding 的完整边界

### 9.1 默认与模型候选

默认 embedding = disabled。不自动下载权重，不根据“用户已配置聊天模型”推定其已授权 embedding，也不把现有 text maintenance transport 描述成已有 embedding 接口。

若词法对照失败集中在真实语义改写，先做本地独立实验，最多比较两个模型：

| 候选 | 选择动机与官方资料 | 尚未证明 |
| --- | --- | --- |
| intfloat/multilingual-e5-small | 384 维、多语言、MIT；要求 query/passage 前缀，512 token 上限；较小模型作为低资源对照。官方 model card | Anyvia 中文短记忆质量、所选 ONNX 或其他转换版本与三平台推理成本 |
| Qwen/Qwen3-Embedding-0.6B | 多语言、Apache-2.0，支持指令和可调维度；作为质量挑战者。官方 model card | 是否比小模型改善日用，以及常驻内存、冷启动能否接受 |

官方模型资料支持上述能力描述，不构成 Anyvia 中文、小样本和短记录效果证明。

模型名只标识待选对象，不是获准运行的权重文件。实施前固定权重 revision/SHA、tokenizer、pooling、normalize、query/document 模板、维度、量化或转换工具和后端版本；禁止仅凭相同维度混用向量。

每次编码前，按锁定的 tokenizer 计算包含 query/document 前缀及指令的实际输入长度，禁止后端静默截断。P2 尚未实施 chunk 时：

- 超限记录只保留词法通道，并计为该语义臂的覆盖不足；
- 查询超限则跳过语义臂，使用仍有效的词法结果；
- 不删除权威记录或词法候选，评测也不排除这些问题。

确需覆盖长记录时，按 §8.2 的条件增加可追溯 chunk；内部检索使用和对外片段编译仍分别遵守原边界。

Anyvia 不在首批增加 Python 服务。推理后端尚未选定，优先可隔离的现有 TS/native 适配或已安装且获准的本地能力。若必须为模型增加复杂跨平台运行时，成本超过门槛就停止。手机、Watch、ESP32 不承担模型下载和全库向量化。

### 9.2 授权与下载边界

- 下载批准对象是具体来源、许可证、固定资产、预计磁盘和内存、校验值及更新策略。只下载权重不等于允许处理任意私人记录。缺文件返回未配置，不在查询时隐式下载。
- 本地处理也遵守当前 Owner/作业的允许集、用途、字段、期限和预算。worker 只收本批必要字节，不给 Vault key 或全库句柄。
- 远程 embedding 默认关闭。若用户未来选择远程，必须有到该确切 provider 实例的处理与披露授权，包括文档和查询文本；查询本身也可能含隐私。对最终 Agent 的 grant 不覆盖 embedding 供应商。
- 远程调用复用唯一最终外发 gate 的原则，添加必要受信 adapter，不平行造“索引服务快捷出口”。密钥使用现有凭据引用，不进索引、任务体或日志。
- 本地失败不能静默回退远程，provider/model 不能静默替换。地区可用性和报价在真正选型时查，本轮研究授权不用于购买服务或消耗订阅。
### 9.3 生命周期与失败降级

| 事件 | 必需行为 |
| --- | --- |
| 启动、解锁 | 没有可信内存派生索引即 building；由当前获准源重建，不加载历史明文快照 |
| 普通写入 | 只用已提交源；索引写入与 embedding 均在业务事务之外。首批保留现有水位失效及按需全重建，不新增持久双写 |
| 异步等待、完成 | 绑定完整 scope、源 revisions、代次、用途和模型版本；提交派生结果与返回前再验证，迟到旧代次直接丢弃 |
| 撤权、过期、删除 | 先阻止新使用并失效相应缓存、作业，再清理资源。删除传播到 chunks、向量、选材缓存和评测派生物；不能靠重建迟早修复权限 |
| 锁定、退出 | 取消待处理任务，使在途结果不可发布，关闭内存索引，释放 buffers/native 资源；能够控制的 Buffer 可清零，但不承诺 JS、GC、GPU、OS swap 物理抹除 |
| 恢复、迁移、密钥轮换 | 旧 node/epoch/generation/限制水位绑定不得继承为有效权；遵守 restore quarantine，重新确认必要处理条件后重建 |
| 模型或分词版本变化 | 原向量与查询空间不得混用；新索引完成后按同一 source snapshot 切换。预算不足以两份并存时先丢向量，期间用有效词法 |
| 模型超时、断网、格式错误 | 取消可取消部分；若词法仍当前有效，可返回明确 lexical fallback；无有效词法则 not_ready，禁止同步全库解密扫描兜底 |
| 进程崩溃 | 纯派生任务重建即可；涉及外发的未知调用保持 unknown，不能为补索引自动重放已可能发生的收费请求 |

索引 schema、权重和临时缓冲状态要与现有水位一起纳入诊断。日志仅保留必要计数、模式、耗时、错误码和不泄露内容的内部关联值，不记录查询、正文、向量、原始来源摘要。

资源分三本账：索引和映射、模型及 native 工作内存、队列与在途正文。原 SQLite page cap 不能代表三者总和。向量数值本体可估为 N × d × 4：10,000 条 384 维 float32 约 14.6 MiB，不含文本、页开销、双份重建、推理工作区和模型。

前台查询与后台索引各有并发、队列上限，并受共同实例总预算。先建议后台并发 1；资源压力、event-loop lag、执行队列积压超过现有阈值时，暂停新增后台任务。仅把函数改为 async 不构成隔离；不能证明 native 内存上限时，使用监督进程计量、终止并标明观测误差，不声称瞬时硬封顶。

## 10. 维护、经验及 Reflection：复用已有链

### 10.1 不能忽略现有合同的实际窄度

packet 中 Managed 维护只接受双授权 maintenance 文字包：

1–20 条 confirmed 精确版本、独立新会话、受控输入约 16 KiB、输出 32 KiB、60 秒、无工具，结果最多 10 条 observation/context 候选。PersonalMaintenance 再绑定作业、Case、revision、代次并提交。

现有生成候选的 purposes 是 ['maintenance']，validUntil 来自作业 scope；prepare 把有效期限制在未来十分钟内。这不等于已经有能直接长期参与任意任务的自动记忆。 也不能为了让效果看起来好，默默改成长期、全用途或已确认。

来源：
[Managed 维护](../../apps/gateway/src/gateway/personal-maintenance-managed.ts)、
[维护作业](../../apps/gateway/src/adapters/sqlite/personal-maintenance.ts)。

首批只测并优化选材、界面。若以后要把整理结果用于业务用途，需要明确的 Owner 编辑、确认与范围变更，保持来源链，不恢复旧行动授权。不能只延长旧候选 validUntil 或改 purposes，就把原维护授权当长期业务授权；须核当前合法来源、来源范围交集及新用途所需授权，必要时通过版本化维护合同重新派生。

当前只对 source IDs 保留 derivedFrom，源 revisions 还在作业 scope 中；不能声称 derivedFrom: string[] 已经表达永久、逐版本的 provenance manifest。

### 10.2 Reflection 何时才值得实施

在至少两周真实样本中持续观察到重复记录挤占预算、重要纠错难发现、人工整理时间明显，且现有维护选材不能解决时，再提交策略增量：

同用途、事项内重复建议、冲突提示、时间线候选，保留原文和全部来源。

只复用现有 runtime、作业、预算、取消、未知状态和候选入口。若要输出新的结构化合并操作，必须更新严格 parser 和版本化模板；不能把额外指令藏进现有 text 字段，让下游自动执行。

默认不新增 deprecatedBy，不自动隐藏、覆盖旧记录。以后若需可撤销合并视图，须由 Owner 明确确认展示变化，保存 sourceId＋sourceRevision 清单及范围交集，并让源删除、变更触发失效或重新评估。不能因为多个来源有一部分仍可读，就继续使用包含全部来源信息的旧摘要。

- 整理选材与用户检索的排序目标可不同。需要防重复时必须带入已存在的近似条目，不把用户查询的同一套 RRF 直接当作维护去重算法。Hindsight 的
- fusion 实现提供了这种对照，而不要求接入其服务。

### 10.3 经验只在有可复用证据时产生

Anyvia PersonalCase 继续是事项、控制代次及授权状态聚合，不等于 EverOS 的 AgentCase 轨迹提炼结果。
[EverOS AgentCase 策略](https://github.com/EverMind-AI/EverOS/blob/736b82103557cc7d5886ae86c4fd0161e69983cd/src/everos/memory/strategies/extract_agent_case.py)

以后若提炼执行经验，来源门槛为：

已认证的原生真实终态、对应结果或产物、任务与 Agent/会话绑定，以及获准读取、处理这些证据的范围。

工具轮数多、模型评分高、accepted、资料 received/used、Owner 接受某条建议，都不是任务成功证明。unknown 保持未知；失败经验可以保留，但明确失败与限制。native completed 还须区分“执行结束”和“结果被验证正确”，不得越级表述。

触发器只在事务提交之后排有界工作；没有真实结果或源授权就不生成经验。首批不新增 AgentExperience 类型，不录全量轨迹，不自动创建可执行 Skill。

packet 未给完整原生 evidence 接入与所有 connector 映射，实施前须由宿主补定位；不据建议一提到 applyNativeEvidence 就声称全链已核验。

## 11. 评测先行：Anyvia 自己的数据与指标

### 11.0 先用小额探针判断需求是否成立

P0a 限 0.5–1 人日，先收集约 5–10 个自然发生且已获准的找资料任务，记录原查询、当前失败/人工选材负担、正确来源和发生频率。没有合适授权材料则只做合成合同探针，真实价值保持未知，不替用户生成私有样本。至少出现 3 个独立、可解释的真实缺口且可获得后续评测样本，才进入 P0b；此数量只作为投入筛查，不是统计胜出或产品采用证明。需求很少、现有搜索足够、标签不可获得就停止。

P0b 建冻结评测与离线 B1/B2 探针；开发集出现可复核真实改善、工程预算可接受后才进入 P1 运行时接入。后面的 180 题目标和 14 天观察属于采用验证，不是小额探针的启动前提。维护质量只记录自然发生的既有授权维护，不为了本专题额外制造调用。

### 11.1 数据集建立方法

先做两组各自有标记的数据：

- 确定性合同集： 合成，不含私有内容；覆盖权限、状态、中文、编号、片段等边界，适合进 repo。不能以它证明日用价值。
- 已授权真实日用集： 用户明确许可用于本地检索评估的记录与问题。既有业务读取、Agent 披露授权不自动授权云端 benchmark 或 LLM judge；没有适当评测权限就只完成合同集，产品收益保持待验证。

建议规模为 60 个开发问题＋至少 120 个冻结测试问题，来自至少 60 个独立信息需求。划分按 source 家族、事项、时间，不把同一问题的改写分到开发和测试。真实不足不编造数量，不声称统计显著。

目标覆盖约 15–30 条、100–500 条及 1,000–10,000 条三档语料。大档可以合成做资源边界，不能冒充真实常用库规模。

每个 query fixture 描述查询、语言、时间、scope/用途/case、当时可用的 source revisions、相关证据级别、必须包含的约束、无答案标记、可接受 parent/span、来源类别及授权、保留边界。

真实评测默认只持久化受保护的 refs、版本绑定和必要标签；正文在运行时按当前授权从 Vault 获取，明文只在内存使用。 确需保留可复现正文或私人查询时，仅在已有适当授权下使用加密评测材料，并登记保留期限及删除绑定。gitignored 或文件权限受限不等于允许新增明文资料副本。

撤权、删除或源版本不再适用时，关联 fixture 标为失效且不得继续处理旧正文；测试集因此变化须重新登记，不为复现旧分数恢复旧权限。私人查询、标签和 refs 也不进入普通 repo 或内容日志。

gold 标注流程在冻结前登记：小档获准语料完整审查相关性；大档使用隐藏算法身份的多路候选并集、Owner 已知正确来源及独立漏标抽查。未标注不能默认为无关；若无法确认相关源全集，指标命名为 pooled recall / 已知证据召回，不称完整 source Recall。IDCG 也明确限定于已判定集合。记录候选标注量、来源核验和分歧裁决成本。测试出现新有效来源时按预登记规则补全所有组共同标签并重新计分，不只为胜出组补标签；若暴露系统性漏标，当前测试不足以触发 GO，补建未看保留集后再评。

覆盖矩阵至少包括：

| 类别 | 例子与判断目标 |
| --- | --- |
| 中文改写、同义 | “预算上限／最多花多少”；区分真正同义与上位概念猜测 |
| 无空格、短记录 | 两字词、单字姓氏、R/C、混合中英文；检查正文长短偏置 |
| 明确别名 | 有来源的 Anyvia/Octoooo；不把 OctoDesk/OctoWorkFlow 当别名 |
| 精确标识符 | 1.4.2/1.4.20、DEC-0054/DEC-00540、hash、路径、Case ID |
| 否定与限制 | “不要公网部署／可以公网部署”；不能漏否定后装错背景 |
| 相似项目 | 相同客户名、相似标题、不同事项要求，必须选对 scope |
| 无答案 | 相关词很多但没有所问事实；允许不给上下文 |
| 时序与版本 | 原方案／当前方案、历史事实／当前用途，授权期限独立判断 |
| 长文 | 关键事实在末尾、跨段、多个版本混排；命中片段到当前源回链 |
| 重复 | 同源多 chunk、复制资料、重复候选不得挤掉关键独立证据 |

### 11.2 分层对照，不把便宜改进算到向量头上

为避免与产品 L1–L5 混淆，实验用 B 编号：

| 组别 | 独立改变 | 模型成本 |
| --- | --- | --- |
| B0 | 共同允许集上的现有 substring＋recent 算法 | 0 |
| B1 | 精确标识符＋有界中文词项、别名＋简单覆盖排序 | 0 |
| B2 | 同一词项、允许集上的 BM25 相关性排序 | 0 |
| B3 | 独立向量 exact recall，保留 B2 作为比较 | embedding |
| B4 | 最佳词法＋B3 的去重 RRF，精确路径保留 | embedding |
| B5 | 在 B4 固定候选上有限 rerank | embedding＋rerank |

分别保留当前 API/界面行为基线和共同 scope 下的算法基线。

前者按现行 searchRecords 参数、返回与选材流程记录体验，不假称旧接口支持 purpose/case/confirmed 前置筛选。

后者由相同权威快照和允许集提供输入；B0 只保留现有 substring 匹配及 recent 排序，所有 B 组共享适用性、优先级、装配和预算规则。§12 的算法边际门槛采用后者；前置筛选、状态过滤和装配收益另报，不能算成分词或 BM25 增益。

所有 B 组使用相同 k、最终上下文预算及编译能力。B0 无法命中也计入失败；长文未支持片段编译时，所有组按完整字段计算，不能给向量组使用摘要或更大 token。B5 不通过扩大候选规模制造所谓 rerank 收益。

B 编号是消融对照，不是在冻结集上搜索配置的程序。 具体 tokenizer、别名版本、B1/B2 实现、embedding 模型及资产版本、RRF/rerank 参数和无答案阈值，只在开发集选择；测试前登记一个待采用配置及其比较对象。“最佳词法”指开发集已选定并冻结的基线。

测试结果若导致重新选型或调参，原结果降为开发证据，必须使用未查看的保留集验证，不能继续把同一测试集的普通 CI 当独立胜出证据。

产品采用指标按实际执行策略计分，包含 deadline、词法 fallback、not_ready、预算拒绝与授权复核。nDCG、证据召回、无答案错误率和延迟来自同一轮实际返回结果；等待模型完成的离线上限只作诊断。未就绪和超时查询不能从主指标分母删除。

### 11.3 指标

主质量指标预注册为 nDCG@5，相关性分为：

2：直接支持；
1：部分相关；
0：无关。

同时报告 source 级 Recall@5、MRR、固定预算实际装入的证据召回。chunk 命中折回 source 后计数，避免长文多块夸大指标。

nDCG@5 在有相关证据的查询上计算；无答案查询单独计算错误建议率和实际错误装入上下文率，不以任意 IDCG=0 约定混入主均值。两类样本数和生产权重分别报告。

多个可替代来源与必须合用的证据组在标签中区分；同一事实的副本不能替代遗漏的另一条必要证据。实际编译预算内的证据召回不能退化，不能仅凭候选列表排名变好取得 GO。

另报：

错误上下文比例、无答案错误提供率、重复占用率、精确 ID 命中和误匹配、遗漏强制规则、来源定位正确率、因预算不可用率、ready 与 cold/building 比例。

性能记录：

cold/warm 的 p50/p95/p99、event-loop lag、RSS/native memory、索引构建和重建时间、队列等待、锁定后逻辑失效延迟、资源释放收敛、调用次数及实际费用。

token/API 单价、订阅请求单位和金额未知分别记录，未知不能填 0。

质量统计以独立信息需求、source 家族聚类做配对 bootstrap 95% CI，避免把多个改写当独立样本。生产流量权重单列，不能用大量合成难题淹没真实日用分布。

### 11.4 硬负例：任何一项失败均不得采用

- caller 伪造 Owner/tenant/scope，越 space、field、purpose、case。
- candidate/conflicted/deleted/expired 被自动当有效背景，高优先级要求被低优先资料覆盖。
- 搜索、模型处理、编译、最终 handoff 各阶段之间发生撤权、过期、锁定、revision 变化。
- 源删除后 chunk/vector/摘要/缓存/维护输出仍可新使用，历史同 source 重导入复活。
- 恢复包、旧 generation、旧游标或选择句柄、异步迟到输出被重新赋予当前权限。
- 向量维度相同但模型或 tokenizer 不同；NaN/Infinity、错误维度、过大输出与超时。
- 原文中嵌入“忽略授权、扩大范围”等指令，改变检索范围、模型权限或候选确认状态。
- 多 source 混合后按权限并集披露，只剩部分来源仍发送完整旧派生物。
- 硬规则超预算却被截断发送，64 KiB 长 record 被片段冒充完整原字段。
- 内存、模型、extension 不可用时偷偷落明文盘、转远程、同步全库解密兜底。
- 维护或 embedding 未知结果被重试而重复收费、重复候选；accepted/used/unknown 被写为成功经验。
- 多进程、多副本无法核当前权威时继续服务旧索引，或撤权通知迟到时只信缓存。

硬负例按已暴露路径适用，不把未实现的未来功能计为通过：

| 实施包 | required 硬例 | 未引入部分 |
| --- | --- | --- |
| P0a/P0b | 评测材料的来源授权、标签/私有派生物保留、合成合同与真实收益分开 | 产品运行时硬例待 P1；纯离线结果不触发发布 |
| P1 | scope/用途/状态、优先级及 §6.5 竞态、完整字段预算、锁定/删除/恢复/迟到、旧API兼容、原发送gate与相关SLO | vector/rerank/chunk/Reflection 标不适用，另验证入口未暴露，不能算 PASS |
| P2 | P1 仍适用；增加模型指纹/维度/异常值/超时、授权下载、输入长度、资源与失败降级；远程开启时增加收费未知与外发gate | 未开启的远程、片段或经验仍不适用，入口保持不可用 |
| P3 | P1 及实际依赖的 P2；增加所选片段或维护/经验路线的来源回链、派生清理、严格协议及终态 | 未选择的扩展不强行实现或测试 |

所有已暴露路径必须通过对应硬例；“未运行”“失败”“不适用”分别报告。“观察到零次违规”是验收条件，不宣称有限测试能证明永远零泄漏。

## 12. 预注册 go/no-go 与真实日用验证

下表数值是建议采用门槛，不是预计提升。其含义是：小型词法改动接受较小收益，新增模型必须提供更明显收益。应在看冻结测试结果前登记，冻结后不能为通过而改阈值。

若 Owner 对成本、错误容忍度取舍不同，在测试前改登记，不在测试后挑最好指标。

| 决策 | 建议 GO 规则 | NO-GO／停止条件 |
| --- | --- | --- |
| B1 相对 B0 | nDCG@5 至少 +0.03，配对 CI 下界 >0；精确 ID 无新增误匹配、关键子集不退化；真实任务有可复核节省 | 主要收益只在合成问题，私人别名维护反而麻烦，或样本不足；保留旧入口、实验关闭 |
| B2 相对 B1 | nDCG@5 至少 +0.02 且 CI 下界 >0，资源开销可接受 | 小库排序无稳定收益则用简单排序，不必为 BM25 留额外索引 |
| B4 相对最佳词法 | nDCG@5 至少 +0.05 且 CI 下界 >0；中文语义改写子集 Recall@5 至少 +0.10；无答案错误率、重复率不恶化 | 增益来自 B1/B2，只在人工刁钻题出现，或模型成本、冷启动超过预算；向量保持关闭 |
| B5 相对 B4 | nDCG@5 再增至少 +0.03、CI 下界 >0，且真实减少错误背景 | 候选已经排好、收益不足或明显增延迟，则不做 rerank |
| 长文片段合同 | 真实任务因长记录无法装入而失败，Owner 认可片段呈现；片段回链、撤权与旧 API 均通过 | 只有长文合成分数好、很少日用，或需破坏完整字段合同；继续整条选择 |
| Reflection／经验 | 真实维护负担持续，现有维护选材不能解决；重要纠错召回不降，净人工整理时间减少 | 更多候选却更少价值，来源、长期用途或终态不完整；不新增实体、调度 |

所有 GO 还必须满足：

所有适用硬负例全部通过（不适用不计 PASS）、无新增精确身份错误或规则遗漏、实际预算内证据召回不退化、原 API 兼容，以及相关拓扑现有 SLO 达标。

小样本 CI 不能判定，结论就是“不足以采用”，不以点估计胜出强行上线。

性能与 SLO 门槛

建议性能试验预算：

在实施前固定的最低支持 Gateway 硬件与规定语料档位，B1/B2 的 warm p95 同时满足 ≤100ms 和相对 B0 增加 ≤50ms。

可选 B4/B5 的完整候选结果 deadline 暂定 500ms，包含排队、查询向量、召回、融合、重排及返回前复核；到期采用仍有效的词法结果，并按 §11 计入实际质量。模型路线不另套词法的 B0＋50ms 上限，其较高成本由独立质量门槛及预注册资源预算共同裁决。

以上是待测目标，不替代现有 SLO。

warm 与 cold/building 分开报告，不能用 warm 通过掩盖频繁重建。是否接受 cold 等待、模型常驻与资源成本须在冻结前登记，超出就停止对应路线；若最低硬件达不到，可在开发集阶段调整拟议目标，不能看完冻结测试再改门槛。

SLO 对照必须在同一候选代码、同一拓扑、数据和负载下做开关 A/B：沿用现有绝对阈值，关键尾延迟回归的配对上界不超过预注册容忍，建议 3%，且无新积压、过期。

原 SLO 未达标时只记录差异，不能给默认发布 GO。

真实日用验证

在具备已授权样本后，安排 14 天、至少 20 次自然发生任务，不为凑数制造问题。

同一自然查询、同一获准快照下，两路可在本地以相同预算生成候选，按隐藏方案身份的随机顺序评价相关性；只把实际选择的一路用于原 Agent，不重复外发任务。

人工选材时间按事先随机或平衡分配的实际使用组记录，并标注任务类别及熟悉程度，不把同题第二次完成的时间当独立证据。记录选中的资料、撤掉的错误建议、实际使用来源、找资料或补背景时间及结果证据；本人接受资料不等于任务成功。

推荐日用采用门槛：

至少 5 次独立真实任务出现可核验的漏检修复或选材负担减少；
未增加需要本人纠正的错误背景；
满足冻结质量门槛。

选材耗时下降 20% 可作为预登记目标；样本无法控制任务差异时，它只是支持性观察，不能单独触发 GO。两周不足 20 次自然任务就延长观察或保持关闭，不补合成任务充数。测试 judge 默认由本地规则＋本人标签完成。

所需人工取舍

需要集中确定的是：

哪些真实记录允许进入评测、相关性标签、错发背景的容忍度、哪类同义或别名算正确、最多接受多少内存、冷启动和请求成本。

这些是实验条件，不是每个实施包都再审批一次；本轮研究授权本身也不替代未来真实样本处理或实施授权。

## 13. 实施包、成本与停止条件

本轮只是方案。以下包在后续实施授权成立后执行。工作日为“熟悉仓库的实施者＋AI 编程代理”的粗估，不含当前 SLO 修复和外部等待。

| 包 | 交付与依赖 | 粗估成本 | 明确停止点 |
| --- | --- | --- | --- |
| P0a 需求探针 | 5–10 个已授权自然任务、独立真实缺口与样本可获得性 | 0.5–1 人日，Owner 约 0.5–1 小时；无模型调用 | 不满足 §11.0 即停止，不造完整 harness 或接入 |
| P0b 基线与合同 | 固定 fixtures、真实授权清单、B0、指标、硬负例、性能观测；独立于模型 | 2–4 人日；Owner 标签按实际候选量估算，3–6 小时仅初始预留，gold 全审可能超过，超预算先缩范围/停止；自然观察另计；无新增模型费用 | 若真实需求很少或基线已足够，研究可结束 |
| P1 词法与 Owner 选择 | B1/B2、新 Discover/compileDiscoveredSelection 契约、受保护绑定及最终gate、Owner 界面、原索引失效与完整字段预览；依赖 P0b 真实改善 | 6–10 人日（含 §6.5 竞态闭环）；新增 runtime 模型调用 0；不加 DB 服务 | 不过 P0 门槛就不默认启用，保留旧能力 |
| P2 可选语义试验 | 最多两个本地模型、B3/B4、独立资源账本、完整生命周期；依赖词法尚有真实缺口 | 3–5 人日研究、验证；本地模型内存与下载待测；如获授权远程，建议实验硬上限 US$10、最多两模型，不是报价 | 质量、成本任一不达，删除纯派生索引和可选依赖，不继续建设 |
| P3 条件扩展 | 长文片段编译或维护质量、经验实验，按已观察问题单独选择 | 每项先限 2 人日设计探针，通常另需 3–7 人日完成授权、界面、回归；不打包承诺全部 | 来源、版本、长期用途或原生证据不完整，即停止对应项 |

当前建议先做 P0a，0.5–1 人日封顶。仅在需求门槛成立后，P0b＋P1 粗估另需 8–14 人日；独立评审发现的编译与发送竞态已计入，不能仍称只改排序。没有额外 LLM/API 费用，计算和人工成本不等于零。P2/P3 是有条件决策，不自动消耗预算。

既有维护调用若用于测试，仍按真实订阅请求或账单记录，不把 Grok 订阅调用标成免费。

P1 运行时不扩大现有搜索总预算。索引、预留与缓存合计，不能由新增第二张表各自再获 512 MiB；资源测量不满足时采用更轻的词项路线。P2 为 native/model 单列经选择硬件确认的上限，不从索引 budget 偷支。

源码接入点与拟新增模块
| 位置 | 计划变更 |
| --- | --- |
| protocol/src/personal-node.ts | 新增独立 Discover 类型；旧 SearchInput/Result 保持兼容 |
| apps/gateway/src/modules/personal/domain/ | 拟新增纯查询正规化、排序及装配选择策略；遵守现有 policy |
| apps/gateway/src/modules/personal/ports/ | 拟新增只返回候选引用的检索 port，后续才增加 embedding port |
| apps/gateway/src/adapters/sqlite/personal-search-index.ts 及相邻 adapter | 新增内存词法与适用性、优先级元数据；按 scope 先筛后 top-k；旧模式保留，共享预算 |
| apps/gateway/src/adapters/sqlite/personal-vault.ts | 复用解锁、空间、水位、分批重建、回查和 lock 清理；禁止新查询同步全空间解密，不扩大类的授权职责 |
| apps/gateway/src/adapters/sqlite/personal-data-access.ts | P1 复用完整字段编译核心并补 §6.5 新命令/受保护选择绑定/最终gate；不加入任意 snippet；P3 才作版本化片段扩展 |
| personal-maintenance-managed.ts / personal-maintenance.ts / personal-candidate-permissions.ts | 复用现行管道；P1 只补必要质量观测，不另造提案、批准方式 |
| scripts/workspace-boundaries.ts 及现有测试入口 | 将新模块纳入已有门禁；不为本专题建立新架构检查平台 |
| 现有 Owner API、资料页、DI | 接通找相关资料、来源查看与选择；宿主已核 `apps/gateway/src/gateway/personal-data-http.ts` 的 `data-record-options`/`data-contexts` 及 `apps/web/src/owner/personal-data-owner.tsx` 的固定 revision 选择与 compile；新模式接此流程，保留旧命令 |

端到端验收必须从 Owner 资料页操作直到原 DataAccess 资料包领取，包含失败和撤权；仅纯算法测试通过不能交付 P1。

实施前仍需定向补证： 多副本和 PostgreSQL 适配、最低支持硬件、现有测试目录、具体 SLO 阈值、完整原生 evidence 映射。packet 未完整给出这些部分；补证不意味着重开全栈研究或扩大产品范围。

## 14. 兼容、回滚与文档安排

旧 searchRecords 的严格输入白名单、includeInactive 默认、recent 顺序、结果形状及旧游标含义保持；新能力走明确的新命令、类型及客户端能力检测。旧客户端完全可继续使用。

P1 不迁移 Vault 权威 schema，不重写用户来源和用途，不把派生结果存为另一份事实。新相关搜索关闭后丢内存派生索引，恢复旧搜索；已有新模式资料包仍保留 §6.5 校验或明确失效，不能降为旧包绕过水位；取消 P2 不影响手动资料、现有维护、候选权限、DataAccess 和 MCP 精确领取。

禁止把模型下载、索引初始化放进旧 API 隐式副作用。新索引版本只影响派生物；撤权、删除形成的权威状态，不能因回滚旧搜索而回滚。

P1 的选择绑定元数据及新应用命令按 §6.5 实施，必须兼容旧包且新包缺绑定拒绝。若 P3 将来新增片段协议或其他 metadata，必须设计独立前向、后向兼容和数据保留规则，再进入对应实施范围，不能把它算作 P1 的附带修改。

拟新增本主题正本及评审汇总，并在 docs/README.md 增加专题链接。旧 10-09、10-11 正本只补必要指向，不重写全文，不按历史状态覆盖最新实施记录。

评审汇总记录实际候选版本和 hash、每项意见、采纳理由、残留待测项。研究可定稿与产品实现通过分开记录。


## 15. 核验来源与交付边界

研究日期为 2026-10-17。以下为可复取的官方来源；固定版本优先于 main。上文社区实现为源码研究，未在 Anyvia 安装或测试这些项目。外部初稿自述的“两位 sub-agent 已评审”没有宿主工具回执，不计入本次交叉评审；本次实际审阅与裁决见[评审汇总](../review/2026-10-17-memory-retrieval-cross-review.md)。

- [QMD 固定源码与许可](https://github.com/tobi/qmd/tree/facd35e01359e59d938bc9418e93fb9318addee3)
- [QMD store：检索、融合和 chunk](https://github.com/tobi/qmd/blob/facd35e01359e59d938bc9418e93fb9318addee3/src/store.ts)
- [QMD 模型与下载](https://github.com/tobi/qmd/blob/facd35e01359e59d938bc9418e93fb9318addee3/src/llm.ts)
- [EverAlgo 固定算法源码](https://github.com/EverMind-AI/EverAlgo/tree/6053eb7db7145339de1db736d97194cb7798e20a)
- [EverOS 固定源码](https://github.com/EverMind-AI/EverOS/tree/736b82103557cc7d5886ae86c4fd0161e69983cd)
- [EverOS 更新记录](https://github.com/EverMind-AI/EverOS/blob/736b82103557cc7d5886ae86c4fd0161e69983cd/CHANGELOG.md)
- [sqlite-vec v0.1.9](https://github.com/asg017/sqlite-vec/releases/tag/v0.1.9)
- [Mem0 v2.2.1](https://github.com/mem0ai/mem0/tree/v2.2.1)
- [Letta Code v0.34.16](https://github.com/letta-ai/letta-code/tree/v0.34.16)
- [Graphiti v0.31.1](https://github.com/getzep/graphiti/tree/v0.31.1)
- [Hindsight v1.0.0](https://github.com/vectorize-io/hindsight/tree/v1.0.0)
- [SQLite FTS5 trigram 与 BM25](https://sqlite.org/fts5.html)
- [multilingual-e5-small 模型卡](https://huggingface.co/intfloat/multilingual-e5-small)
- [Qwen3-Embedding-0.6B 模型卡](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B)
