# W03 严格 vault 检索、索引预算与十万条验收设计

2026-10-09；provider_research 只读设计。源码冻结期间未修改生产、测试或台账，未生成压测通过结果。W03/W15 保持未完成；本文是可实施方案和待执行计划。

## 1. 冻结数值及出处

以下均来自本轮冻结 baseline 原文件，不使用 review-baseline 镜像。数值是目标，不是现有测量结果。

| 冻结原文摘引 | 精确出处与解释 |
|---|---|
| “10万条记录，平均正文1KiB，中文/英文各半” | [09 §J，第101行](../../plan/2026-10-09-complete-implementation/baseline/09-冻结合同与验收样例.md#j-可执行验收格式与体验出口)。正文长度按 UTF-8 字节计，不能把中文字符数当字节数。 |
| “至少20个资料范围，10%历史/失效/冲突” | 同上第101行。范围覆盖和特殊状态占比不能因分区而缩小。历史集合的计数口径须写入 W00 fixture manifest，不能临时改口径。 |
| “1万事项事件，10GiB附件独立存储” | 同上第101行。附件不能放入资料索引，也不能用只有声明大小的占位文件替代实存数据。 |
| “8GiB RAM参考节点，索引/缓存总上限1GiB” | 同上第101行。1 GiB 是索引与缓存合计，不是每空间或每 worker 各 1 GiB。 |
| “10并发读取、3活动连接” | 同上第101行。不能只跑串行调用或把未连接的配置项算活动连接。 |
| “记录cold unlock与warm query、预热次数、至少1000次查询样本” | 同上第101行。冷热数据、预热和查询样本分别记录。 |
| “cold unlock目标≤30s且逐步显示进度” | 同上第101行。分区未就绪必须明确，不能把仅口令校验成功时刻当完整可检索时刻。 |
| “预算不足分区加载，但不得变更样本规避” | 同上第101行。可改变驻留集合，不能减少总 fixture 或筛掉慢样本。 |
| “无模型的本地资料/待决 API p95 ≤300ms” | [05 §4，第63行](../../plan/2026-10-09-complete-implementation/baseline/05-完整实施步骤与测试验收.md#4-性能与可靠性预算本项目目标不是现有结果)。包含真实 API 路径；仅内存 SQL 微基准不够。 |
| “典型上下文筛选/编译 p95 ≤1s” | 同上第63行。当前 contextPreview 不能冒充尚未完整实现的编译/披露链路。 |
| “本地新事件到可见卡片 p95 ≤1s” | 同上第63行。索引构建不得阻塞该并行验收；模型转换异步，不能阻塞原文。 |

其他必守合同：baseline01 第69行规定硬禁止/有效授权必须确定性读取，不能被相关性或 token 预算挤掉；第71行要求中英检索、中文短词、同义、否定、更正和时间有效性；第73行要求删除传播到缓存/索引/派生内容。第79行明确：**默认严格 vault 只在解锁后内存建索引，锁定释放，受控临时文件也不得含明文**；设备加密卷上的持久索引是显式选择、默认不开。09 第133行要求按授权分区、返回正文前再验证 record/grant/删除水位/代次，未就绪不能伪装空集；第69行明确不承诺绝对擦除 OS swap/core dump 或抵御本机完全失陷。

台账文字待主线解除冻结后校正：requirements.json 多处“持久可重建搜索索引……未验收”容易误读为默认必须持久化。冻结合同要求的是**可重建索引**；默认持久明文 FTS/vector 反而违反 baseline01 第79行。本文不修改该台账。

## 2. 当前真实瓶颈

以当前源码为依据，以下为复杂度分析，不是已经取得的性能数据：

- `personal-vault.ts::recordsAt` 对空间所有未删除对象 `.all()`，解密全部后再按有效期及字符串包含过滤，返回完整数组。SQL 范围索引仅限制空间，不能减去正文解密、JSON 对象分配和排序/响应成本。空搜索同样全量。
- `contextPreview` 先运行 records，再在 `policy.ts::selectPersonalContext` 按用途/事项/状态分组。分组以数组展开追加，在大量相同 semanticKey 下会反复复制，最坏可达平方级；没有实际完整上下文编译预算合同。
- 保存/确认每次再次解密空间所有记录判断冲突；编辑为查循环又全量解密一次。连续导入 k 条时，既有 N 条加每条重新扫描，接近 O(kN+k²)，不能用只测最终搜索掩盖写入瓶颈。
- 删除先加载全空间，在 while 中反复扫描派生关系；长链最坏 O(N²)。历史版本全擦除本身按受影响版本量计，不应通过省略历史来“优化”。
- dispatch 获取已知 recordIds 时也经 `records(space)` 扫描；import `apply` 已全量读取一次，但后续 save 仍重复扫描。导出返回全量正文 JSON 也会放大峰值，需独立流式/分页方案，不能计作缓存预算之外的无限数组。
- 历史 metadata keyset 分页已是有界读取，不是当前正文检索瓶颈；当前 75 版本/64 KiB 测试不构成十万条验收。

## 3. 建议实施路径：SQLite 持久密文 + 可销毁内存索引

### 3.1 存储与执行边界

持久 SQLite 继续只存现有允许的元数据、密文正文、历史、来源 keyed digest、限制和最小变更日志。不得把 semanticKey、purposes、caseId、词项、向量、source 详情搬到明文持久索引；也不以稳定词项哈希偷偷建立默认盲索引，后者会引入频率/关联泄漏并改变告知边界。

建议一个专用索引子进程管理按 owner/node/space/vaultGeneration 分区的 SQLite `:memory:` 数据库；私有 IPC，不开放 HTTP/任意 SQL，不拥有写 grant/outbox 的能力。解锁材料仅通过受控内存 IPC 交给所需读取方，不进 argv/env/日志；或者由 vault 主进程以有界批次解密后发送可转移 buffer。两种方式需选定并写清密钥持有者，不能同时无上限复制正文。子进程可只读访问密文 DB，写入权限保留在节点权威服务。

SQLite 官方说明 `:memory:` 不打开数据库磁盘文件，连接关闭即消失；不能误写成 `./:memory:`。临时表/排序仍须显式 `temp_store=MEMORY` 并检查实际编译配置，不能仅凭 API 名称宣称无磁盘 spill。[SQLite 内存数据库](https://www.sqlite.org/inmemorydb.html)、[temp_store](https://www.sqlite.org/pragma.html#pragma_temp_store)。索引连接禁止 ATTACH 文件、backup 到文件、持久 FTS、SQL trace 正文；通过真实文件访问观测与 sentinel 扫描验证，而非只检查主 DB。

### 3.2 先拆确定性读取，再做相关性检索

新增窄服务方法：按 ids 读取当前版本、按用途/事项选择已确认且有效记录、按 semanticKey/kind/case 精确查冲突、按 parentId 遍历派生闭包、分页列出当前资料。内存普通 SQLite 表保存这些派生字段和关系，建立精确 B-tree 索引；权威正文仍以持久密文对应的 current revision 为准。委托、硬禁止、授权规则走确定性路径，不经全文候选截断。未加载所需分区则返回 not_ready，不能把漏掉硬规则解释为允许。

dispatch 已知 recordIds 应直接查持久当前投影的 id+space+revision 并逐条解密验证，不为一小份披露扫描整个空间。此变更须保留最终 epoch/restriction/expiry/CAS 校验以及 unknown 预算语义。

冲突和派生检查使用同一业务事务的 overlay：读取已就绪的只读基准索引，加上该事务尚未提交的新增/修改/删除。批次只构建一次 overlay，后续记录就地更新；导入 prepare 回滚时丢弃整个 overlay。不能提前修改全局索引再寄望 rollback 清理。未就绪时可明确等待分区，或使用正确但较慢的确定性扫描并计入时延；禁止漏查后保存为 confirmed。

### 3.3 中英文搜索

第一条可实现路线是内存 FTS5 trigram 支持长度至少三 Unicode 字符的原文子串候选，内存一/二字词 posting 索引处理中文短词与一/二字符查询；逐候选按同一规范化规则做原文验证。英文需要明确词、前缀及子串模式，不依赖中文文本天然被 unicode61 正确分词。FTS5 官方明确 trigram 的短于三字符全文查询不匹配，因此不得只建 trigram 就宣布“中文短词已完成”。[FTS5 trigram 限制](https://www.sqlite.org/fts5.html#the_trigram_tokenizer)

统一版本化 Unicode 规范化、大小写和标点规则；默认用户输入是字面查询，转义 FTS 表达式，SQL 参数绑定。明确的同义词表可做候选扩展，但不把否定词当停用词，不将“不要 X”简化成允许 X；原文、修订、来源和有效性决定最终语义。可选本地向量仅补背景相关性，不作为安装前提或权限依据。词表/tokenizer 的变更使旧内存分区失效并重建。

全文只召回 id/revision/评分，有限条目再解密返回；默认建议 20、上限建议 50，并显式 cursor/hasMore（这是拟议 API 数值，不是 baseline 冻结数值）。单字高频命中不得一次解密全部数据。索引不完整时返回覆盖状态，绝不用 topK 截断后的空结果表示全空间无资料。

### 3.4 重建、变更与删除

状态机建议 locked → building → ready / partial / failed；每空间记录 generation、snapshot/change sequence、indexed/total、预计字节和最后错误。冷解锁先显示口令处理、当前空间索引进度、其他分区进度；只在覆盖可证明时显示 ready。

当前 authority/restriction 不在每次新建或确认时递增，不能单独当搜索新鲜度。建议新增持久**纯元数据** `personal_search_changes` 或等价空间变更序号：同业务事务登记 space/id/revision/operation/sequence，不记词项、正文或明文摘要。索引是可丢弃投影；afterCommit 只唤醒，漏通知后按序号补拉。rollback/导入 preview 不能留下变更事件。

在一致密文快照上按 keyset、有界批次重建，记录起点序号；完成后追上增量，再发布可用覆盖。若追不上、发现序号缺口、发生解密错误或超预算，显式 partial/failed，不能宣布完整无命中。读响应交付前由权威服务复核 current revision、空间、资格、共享保守时间、vaultGeneration 与限制水位；索引在相关提交后落后时，重试或返回 not_ready，不能仅过滤掉旧项后伪装完整答案。

删除提交先使旧代次/限制失效，再清索引词项、关系、正文缓存、分页缓存、worker 临时 buffer；清理失败则销毁对应内存分区并隔离旧结果。持久历史、来源抑制、出站 payload 清除仍由现有原子事务完成。worker 迟到消息必须携 generation/sequence 且在主进程再次校验；锁定先阻止新解密/回复，终止敏感任务并关闭内存连接/worker。终止进程是释放资源措施，不承诺取证级擦除 swap、崩溃转储或旧备份。

## 4. 1 GiB 预算执行

建议初始分配（待实测调整，总额不能提高）：640 MiB 索引页/词项；128 MiB 精确字段和派生图；64 MiB 已解密展示缓存；64 MiB 批次/IPC/query 缓冲；128 MiB 运行时及临时增长余量，合计 1024 MiB。各数值是工程提案，冻结要求只有总上限 1 GiB。多个范围和十个查询共享一个预算，不复制十份索引。

预算管理在分配前预留，限制每批解密条数/字节、并发 query scratch 与响应正文量，按 LRU 驱逐可重建分区。监测整个索引进程 RSS 及主进程持有的相关缓存/IPC 内存，不能只报 SQLite page_count 或 V8 heapUsed；二者遗漏 native allocator、buffer 和其他缓存。附件独立流式处理，不纳入全文索引，但附件缓冲仍计相关缓存。

可在独立索引进程设置 SQLite `hard_heap_limit` 作为 native SQL 内存防线；该 PRAGMA 只能降低限制，不能重新提高，所以不要随空间加载在主权威 DB 进程任意调它。[SQLite hard_heap_limit](https://www.sqlite.org/pragma.html#pragma_hard_heap_limit) 它不是 Node/IPC/总 RSS 上限。Node heap 参数同样不是总 native 内存上限。接近预算先退避/驱逐，不够则明确 not_ready；OOM 后丢弃内存索引、安全重建，不能自动改为磁盘明文临时表。峰值实际超过 1 GiB 即预算失败，不能用均值掩盖。

超大单空间可按不含明文的稳定 id 范围分块驻留；跨块搜索需要覆盖所有相关块，未覆盖时展示 partial/继续加载。不能以“已就绪块 p95”替代完整查询预算。索引构建放在有界调度批次中，避免 better-sqlite3 同步大循环阻塞 Owner 锁定、撤销、WebSocket 与新事件呈现。

## 5. 真实数据集与压测计划（尚未执行）

1. **冻结 fixture 与 oracle。** 在 W00 写 generator 版本、seed、UTF-8 字节分布、哈希、各范围和状态计数、查询期望。建议保守采用 100,000 个当前逻辑记录，50,000 中文/50,000 英文，正文合计 102,400,000 字节；20 个范围至少全覆盖。将其中 4,000 标为有历史修订、3,000 过期、3,000 冲突，历史修订额外保留而不减少十万当前记录，清楚列出逻辑记录与物理版本计数。最终分布先登记，不在运行后调整。添加否定、更正、同义、混合中英、稀有/高频短词、多个用途、候选/删除与恶意输入，oracle 用独立确定性遍历计算。
2. **真实落盘。** 通过生产加密/来源/版本路径生成，无 mock query；建库耗时单列，不能用单空间极少记录替代。写入 10,000 事项事件；10 GiB 合成附件真实加密流式落盘，非稀疏占位、非纯零可压缩假容量，记录总逻辑/物理字节与摘要。若附件生产能力未接通，单独登记 blocked/not_run，不能以任意文件填满算完整附件验收。
3. **参考环境。** 登记实际普通 x64/arm64 机型、CPU、存储、8 GiB 可用参考内存配置、OS/runtime/binding/SQLite 编译选项、加密/KDF、应用与 fixture 哈希。优先隔离测试节点，不用日用实例。较大宿主上的独立 8 GiB 测试 VM 可测虚拟化 profile，但不能冒称已测另一原生架构。缺机器登记外部阻塞。
4. **负载。** 保持十个并发读取客户端与三个真实活动连接；记录连接类型、认证与实际事件/请求速率，不能用三个配置行或空连接当业务负载。若冻结 profile 指定 provider 连接，则缺账户不能换成 mock 后宣布通过。无模型为核心测量，模型/网络/推送延迟另列。
5. **冷启动。** 至少五次新进程/锁定清理后的真实解锁，明确 OS 文件页缓存是否冷；分开记录 KDF、首个授权分区 ready、要求范围覆盖完成、UI 进度及首条可用结果。没有清 OS 缓存就不称磁盘冷。给出全部冷启动耗时和最大值；不得用后台尚未就绪的早期 UI 时刻躲过 30s 目标。
6. **查询样本。** 每轮建议 2,000 次测量（高于至少 1,000），固定 100 次预热及查询顺序/seed，至少三轮；覆盖全部 20 范围、命中/未命中、中文一/二字、三字以上、英文、变体/否定、更正、失效/冲突排除、高频词、分页及上下文。缓存命中和分区换入分别标记，所有用户请求留在端到端分母；超时、排队、失败、not_ready 不得剔除。报告每 API/场景及整体 p50/p95/p99/max、样本数、错误率和 cache/partition hit ratio。
7. **并行写与故障。** 同负载交错新建/编辑/确认、导入 preview/commit、删除含多层派生、锁/解锁、过期跨界及时间回拨、worker crash、取消重建、DB busy/磁盘满。验证成功提交仅一次、无过期复活、无已删/越空间/旧 generation 正文，返回未就绪诚实；记录写 p95 和事件循环延迟，但不擅自给 baseline 未规定的写延迟盖章。
8. **泄漏与预算。** peak RSS/native/V8/external、缓存账本、分区数、查询 scratch、DB/WAL/temp/日志/支持包和所有子进程文件写入都留证。加入唯一敏感 sentinel 并扫描实际文件和日志；排除明确的用户明文导出 fixture 后，其余持久输出不得出现 sentinel。锁定后索引不可访问且旧回包无效，重建结果对 oracle 相同。不能据内存释放宣称 OS 取证擦除。
9. **真实产品出口。** 通过 Gateway HTTP 和浏览器观察分页、加载/未就绪/错误、锁定和结果，不只调用私有 SQL；新事件到卡片独立测 p95≤1s。上下文 ≤1s 只有完整 W05 编译接线后才可验收；当前预览数据只能记录自身指标。
10. **归档与判断。** 为各用例分配独立 `UPGRADE.T14.*`，保存需求/profile/fixture/precondition/action/fault/expected-local/remote/evidence/command/result 字段、开始结束时间、原始逐请求数据、命令退出码、source/artifact/fixture/工具链哈希。结果区分 pass/fail/skip/block/not_run。超 300ms/1s/30s 或峰值 1 GiB 如实失败，定位 decrypt/index/render/queue，改后沿用同一 fixture 重跑；不能缩数据、预删状态、换大机或只挑命中样本。

## 6. 建议实施顺序与完成条件

先补私有 current-by-id/分页 API 与 O(N²) 分组/派生扫描治理；再实现内存分区、精确索引和事务 overlay；随后全文短词/中英候选、持久变更序号与重建；接 UI 进度/partial/锁态清理；最后使用上述完整 fixture 做安全与性能联合验证。性能优化不得放松既有 history INSERT-only、来源 suppression、shared clock floor、dispatch 最终 admission 或 unknown 预算规则。

完成条件不是“SQLite FTS 表建出来”或小库查询快：默认无持久明文、查询完整性和权限正确、删除/锁定/重建竞态通过，完整十万 fixture 在冻结参考 profile 满足预算，并且未完成的 W05/附件/provider/真实设备部分各有准确状态和证据。本设计本身不关闭任何这些能力。

## 7. 2026-10-09 实施增量（非完整预算验收）

生产已接 `PersonalVault.searchRecords(input)` / `rebuildRecordSearch(spaceId)`，默认每页 20、最大 50；包含 inactive 默认 true。游标 HMAC 绑定 node/space/generation/restriction/change sequence/query/filter/排序末项，在返回 building 前拒绝旧游标。ready 返回正文前从当前加密投影读取并校验 revision/identity，再检查最新水位。

新增 metadata-only `personal_search_state`，record 投影 INSERT/UPDATE/DELETE 触发器与业务事务同成败。外层事务中拒绝构建/查询；rollback 不污染 ready cache。提交成功后旧 cache 清理，跨 SQLite 连接的变更在检索边界和 builder 边界检测。锁定/关闭同步关闭全部内存连接并取消队列。

每空间独立 SQLite `:memory:`，显式 `temp_store=MEMORY`，检查编译 TEMP_STORE=0 并拒绝不安全构建。持久数据库无 FTS/vector/搜索正文。>=3 字符使用 trigram 候选并 literal 复核；1/2 字符扫描该空间内存索引，不把这条路径称为常数时间。单 builder 按最多 32 条及约 8ms 让出事件循环；一次大记录处理不能保证硬 8ms 上界。默认共享 512MiB：账本以 SQLite 页面分配×2，加每条构建的保守临时成本预留；LRU 可回收无人领取结果，失败或超预算显式 not_ready，不返回假空记录。账本不等于进程 RSS，完整 1GiB 目标仍需实际峰值测量。

2026-10-09 20:30:05 服务回归：7 文件 88/88 通过，新增 UPGRADE.T02.701–707 覆盖分页/字面查询、旧游标、rollback、20 空间并发、无人领取结果与低预算、损坏密文、真实磁盘跨连接失效与不持久明文、过期回拨。定向 ESLint 0。主线协议重建、HTTP/浏览器、独立 100k 压测在本记录时尚待执行。`records()`、save/confirm 的冲突扫描、context、派生闭包仍有 O(n) 或更高路径；不据此关闭 W03、10万记录完整预算或 W05 上下文验收。

### 本地提交与跨连接清理边界

本地成功写入/删除在 `withObservedTime` 最外层 finally、业务事务提交之后比较 durable sequence 并立即关闭旧索引；失败事务 sequence 回滚，保留未污染 cache。跨 SQLite 连接没有进程间即时通知，下一次 `status()`、search 或 builder 批次观察到 generation/restriction/change sequence 变化即关闭全部旧分区。Owner 通常每 8 秒轮询状态，这不是硬时限或实时撤回 SLA。status 仅增加读取，不增加持久写入；真实双连接测试直接外部删除后只调用 status 验证释放，不靠 search 隐式清理。

后续性能增量新增 `recordsByIds` 有界最多 100 个 current record PK 查找，dispatch grant 与最终 admission 不再解密整个 scope，也不使用 search cache。context 优先级分组改为单遍 Map，保持同级顺序；删除在一次原有 scope 读取后建反向邻接并 BFS，避免逐层全库重复扫描，所有历史擦除/来源抑制/出站unknown预算操作仍在原事务。save/confirm 冲突扫描和 context 全scope解密仍未消除，完整 100k 合同保持待验收。
