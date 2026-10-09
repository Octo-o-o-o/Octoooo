# W03 严格资料搜索基准：准备与测量台账

状态：**原始实现压测因预算失败中止；优化后已在同100k富语料fixture完成5冷＋300预热＋6000实测。温查询本机达标，5次冷启动仍失败。**这不是冻结§J完整验收；后端附件模块并行开发，证据保留真实sourceChanged标志。

## 冻结合同与实际机器

依据 `baseline/09-冻结合同与验收样例.md` §J、`baseline/05-完整实施步骤与测试验收.md` §4（性能预算实际在§4），以及 `personal-search-design.md`。

| 合同 | 实施口径/当前状态 |
|---|---|
| 100000记录、平均1KiB、中英各半 | 固定100000当前逻辑记录，每条正文严格1024 UTF-8 bytes；50000中文、50000英文。正文总102400000B，不把字符数当字节数。 |
| ≥20资料范围 | 20个独立个人空间，每空间5000当前记录。空间分区优化不得缩全库样本。 |
| 10%历史/失效/冲突 | 4000有旧版本的当前记录＋3000过期＋3000冲突，互斥共10000；额外4000旧版密文，物理历史版本104000，当前记录不被抵扣。 |
| 10000事项事件 | 将走真实 `/v1/events` 生成10000 synthetic legacy Activity，明确不是尚未接线的新Case事件域。 |
| 10GiB独立实际附件 | **not_run**：尚无完整附件领域与备份/GC接线。当前不创建虚假附件文件，不把10GiB随机填盘算验收。后续真实流式加密写入前再次核磁盘并记录文件hash、实际占用、快照/删除恢复。 |
| 8GiB参考节点 | **未验**：本机AMD Ryzen 7 8745H、16逻辑处理器、物理内存30923472896B（约28.8GiB）。本机结果只属此profile；Node heap限额不能冒称整机8GiB。 |
| 索引/缓存总≤1GiB | 待记生产ledger与native/RSS/V8/external峰值，所有分区与查询临时集合合计。账本估算不是实际RSS证明。 |
| 10并发读取＋3活动连接 | 真实10个HTTP读取客户端；3个认证设备WebSocket及实际事件接收，不是3个空配置，也不冒称provider会话。缺真实provider组合单列未验。 |
| ≥1000查询 | 固定100预热/轮，2000实测/轮，3轮；全部20空间，中英短词/高频/无命中/精确/首20项及nextCursor存在性。不剔除not_ready、排队、错误和超时。 |
| cold≤30秒且显示进度 | 5次新进程；记录KDF、首空间ready、全部所需空间覆盖和首结果；不清OS缓存则称进程冷，不称磁盘冷。只有一个驻留分区时明确不能同时声称20空间ready。 |
| API p95≤300ms、context≤1s | 真实Gateway HTTP端到端测量，不用私有方法速度替代。当前contextPreview仅记自身，不能替代完整W05编译。 |
| 新事件到可见卡片p95≤1s | 待真实浏览器可见测量；WS到达不等同可见卡片。 |

2026-10-09准备时C盘任务目录可用约656601427968B，足以容纳计划fixture。但这只证明当前容量，真实10GiB附件写入前仍须重查，且不应为未接线领域提前填满磁盘。

## 生成路径与禁止混用

脚本 `scripts/benchmark-personal-search.ts`；所有输出只在 `artifacts/complete-upgrade-search-benchmark/`。不接受用户自选DB路径，不读取.env、不修改日用库；每次prepare创建新时间戳目录，拒覆盖已有fixture.sqlite。公开固定测试口令/token明确仅供loopback synthetic fixture，不能用于产品账户。

`--plan` 已执行，写 `benchmark-plan.json`，包含机器/磁盘/版本、完整数量、预算及已知偏差。`--prepare` **2026-10-09 20:42:44—20:46:51已执行成功**：

1. 用真实Gateway创建数据库/schema，Owner API初始化vault；真实source API生成10000 synthetic Activity。所有网络仅临时loopback端口，完成后stop。
2. 等生产 `personal_search_state` schema可用；保留生产trigger，不手工禁用history/search约束。创建20空间后，使用明确测试恢复口令在内存取得fixture vault key，按现有AEAD/AAD生成真实密文。
3. 每500条一个同步事务，先真实history INSERT再current INSERT及keyed source digest；让生产projection触发器推进search change sequence。不会调用100000次现有O(n)saveRecord，也不把本生成时间当真实用户导入吞吐。
4. 每个版本都有独立随机DEK/nonce；相同版本在current/history只复制完整既有密文。SHA256绑定随机实例库与逻辑数据，seed只是语料/分类生成规则，不声称随机密文每次字节一致。
5. 每空间前10项覆盖中英文与所有特殊类别，共200样本用生产 `recordVersion` 解密，并校验原文与1024B长度。记录当前/history count、scope映射、逻辑hash与最终DB/script hash。不得用fixture通过冒称真实provider接入。

明文检索 sentinel 只出现在脚本生成算法和运行内存，DB/WAL/日志不应含实际生成的完整sentinel。fixture manifest不写实际用户数据。索引泄漏检查应扫描数据库、WAL、临时文件和实际运行日志，不能仅检查表名。用户显式导出与压测oracle若需保留明文必须独立标识，不能污染默认严格vault的磁盘无明文判断。

复跑准备命令（本机Node22，已冻结search schema）：

```powershell
& 'C:\Users\satan\AppData\Roaming\fnm\node-versions\v22.23.2\installation\node.exe' node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-search.ts --plan
# --prepare 创建完整新fixture；不是性能验收命令。
```

## 执行前检查清单与结果输出

- source/artifact/生产协议/schema/脚本/fixture哈希；真实Node/binding/SQLite编译选项；机器与磁盘；无重复旧benchmark writer。
- 数量/文本字节/状态/空间/历史起点全部核验；独立查询oracle；生产解密200样本；全量密文正确性和重启migration检查。
- 冷启动独立进程，生产not_ready/building/ready真实状态；不得忙轮询挤掉事件循环；每次API延迟包含ready等待或如实计入not_ready。
- 10并发与3认证WS实际流量及收发计数；既有Activity存量不代替实时事件到卡片指标。
- 原始逐请求JSONL与轮次/预热标识；按API/查询类别/空间换入记录p50/p95/p99/max与所有错误；预算阈值固定。
- 每分区ledger、node RSS/native/V8/external、事件循环延迟、冷/热区分；锁态销毁、已删/旧generation/错空间结果反例必须正确。
- 附件、Case、真实provider、W05编译、8GiB参考均单列not_run/blocked，不能将局部100k搜索结果标为冻结09§J完整通过。

准备验证：生成脚本定向ESLint exit0；全仓tsc此次因同时开发中的searchRecords/rebuildRecordSearch方法及新schema生成未完成而失败，未出现本脚本诊断。后续schema冻结后再做完整类型检查。没有执行小规模替代100k并将其称验收。

## 完整fixture实测证据

目录 `artifacts/complete-upgrade-search-benchmark/2026-10-09T12-42-44-314Z/`。100000 current、104000 history、20空间、10000真实HTTP Activity写入；200样本生产recordVersion解密通过。生成时间约247秒，不是用户导入性能。每条1024B由丰富确定性中英词句和变化引用编号构成，仅末尾最多两位ASCII对齐，不用空格填充。

- DB SHA256：`5ec9b0f5a8716bd4bcae15de6432df6778b2425ad9d1ffb3771cd3556b33925c`（prepare关闭并checkpoint时）。
- 逻辑当前记录 SHA256：`f5bb013ae61836a1212667e913aaa05e78aad94a2879eff0374a1d86d9088c7e`。
- generator SHA256：`6f726d32403f18b36ba89dae6873bcbe83699c00c14bffff2cc747f04d54b43f`。
- evidence：`test-results/complete-upgrade/20261009T124242051531Z-search-fixture-100k-prepare-v2` exit0；sourceChanged=true，artifactChanged=false。新增测量helper和并行开发均在工作树，不能称签名RC。

首次prepare普通mkdir被生产私有目录ACL检查拒绝，证据`20261009T124205403987Z-search-fixture-100k-prepare`保留；改为复用生产ensurePrivateDirectory创建专属fixture目录后重跑成功。未放宽ACL检查或修改系统策略。

测量脚本 `scripts/benchmark-personal-search-measure.ts` 先逐项通过生产recordVersion解密当前版本构造独立substring oracle，随后5个新进程冷启动，再3轮×2000查询，每轮100预热、10并发，20空间覆盖。唯一精确查询sentinel和匹配ID会明确写入synthetic oracle/请求证据；这些压测工件不算生产明文泄漏，严格库/日志另查。每个逻辑请求包含not_ready与重试等待。每100ms记录RSS/V8/external、资源maxRSS原值及KiB转换、全部分区ledger；maxRSS包含进程前序oracle开销，为保守whole-process值。

脚本定向ESLint通过。最新全仓tsc失败只见并行新增attachment DTO/Owner response/test尚未完成，未出现两benchmark脚本诊断，不能记全仓类型通过。

## 测量中已确认的预算失败（尚非最终汇总）

首两次进程冷启动从HTTP unlock开始到20空间全部取得结果为53.412s、60.417s，均超过30秒目标；解锁本身约118ms。每次20查询0错误/0oracle错误，但真实not_ready分别6784/7645次，未从端到端计时排除。结束只驻留15个partition，不是20个同时ready：512MiB默认reservation预算引起换出。首轮观测RSS峰602873856B，索引268292096B、reservation536584192B；maxRSS590224KiB（604389376B），与外部Windows WorkingSet数量级一致，正式汇总保留原始数值与外部采样。

2026-10-09T12:50:38Z 对fixture DB/WAL/SHM及生产Activity日志进行完整流式sentinel前缀扫描，均未命中；证据plaintext-sentinel-scan.json。此项只证明列出文件当时不含该前缀，不冒称全OS临时文件/pagefile证明。独立oracle和请求JSONL是明确标记的synthetic压测输出，不混作生产日志。

五次冷进程最终汇总 `cold-summary.json`：53.412/60.417/59.095/55.877/54.182秒，全部超过30秒；100次逻辑请求0错误/0错结果。各次最终15分区驻留，五次whole-process maxRSS最高688865280B。此峰值覆盖实际native+V8进程内存，未包含其他浏览器/操作系统/并行进程，更不能证明8GiB整机容量。3设备WS已真实完成pair/auth/sync后才进入计时查询。

查询oracle目前验证每次首20项顺序、空间和nextCursor存在性；不是逐页遍历性能，也不把substring搜索的否定/同义词命中当作语义推理准确率。

## 中止与局部性能结论（2026-10-09 20:57）

主线确认五冷失败后要求停止等待换入抖动。初版测量脚本无停止文件机制，故只对已验证benchmark PID23716的临时loopback61763发公开fixture Owner vault lock，让读请求返回423并正常执行finally关闭Gateway/三条WS；随后确认PID消失。未终止或访问日用服务。`measurement-cancellation.json`保存具体时间/原因。

**只完成第一轮100预热和313个实测样本，剩余5687实测not_run**。已完成313个的p50=48.196ms、p95=13517.221ms、p99=18502.963ms、max=19132.261ms，0正确性错误。这个局部p95已明显失败，但不是6000样本正式统计。人工锁定后5887条423（含后续200预热）仅为受控终止副产物，不能计入性能、产品失败率或宣称完成。原始JSONL完整保留；自动summary加上明确partial/superseded标识，最终以`measurement-partial-summary.json`为准。

runner `20261009T124849224953Z-search-100k-http-measure` exit0仅表示脚本完成正常清理；sourceChanged=true、artifactChanged=true，均保留，不表示检查点稳定或性能通过。后续已为helper加入fixture根`STOP-MEASUREMENT`文件轮询，支持worker边界/重试循环受控退出、remainingNotRun及partial标识；启动发现旧STOP会拒绝，必须明确清除已确认的停止标记才能新跑。此helper修改定向ESLint通过。

修复后必须原100k富语料fixture、5冷进程、每轮100预热＋2000实测×3完整重跑，不缩数据、空间、并发或抬高验收预算。当前完整§J、8GiB参考、附件/Case/provider/可见卡片/W05均未通过或未验。

## 搜索优化后完整复跑（独立于上述失败）

沿用原fixture，执行`--measure 2026-10-09T12-42-44-314Z`，证据`20261009T125946280388Z-search-100k-http-optimized`。通过tsx直接加载生产TS，因此本次search-index/vault源码立即生效；生成协议仍由runner单独记录。运行初始SHA256：search-index=`b88750e24e8f93d25244722462e7a769497a43c9c24e543af60d983378a65d36`，vault=`30db5420e0af69f9858e1dac9206d58a53dc7888be4729b04e4f038c94d61e02`，measure helper=`7a14f4774d245b69a058f093d391f85dff96efb67b905e577c266a2c34e2bd48`。并行附件开发可能改变工作树/构建，不能假称稳定签名RC；本机同时有开发活动，也不是独占硬件实验。

首冷49.912s仍超过30秒，但20/20空间现可同时驻留，index188497920B、reservation376995840B，0查询错误。继续其余四冷和完整6000温查询，尚不提前宣布通过。

### 最终结果：温查询通过，冷启动失败，整体合同未通过

测量2026-10-09T12:59:48.868Z—13:06:59.055Z，helper通过tsx加载生产TS；同原100k/20空间/1024B正文fixture，512MiB生产默认reservation预算不变。

| 项目 | 完整结果 |
|---|---|
| 正式样本 | 6000=3×2000，另300=3×100预热；每轮10并发 |
| HTTP与oracle错误 | 0/0；正式请求6000 attempts，0 not_ready；预热7603 not_ready全部记录 |
| 正式p50/p95/p99/max | 61.093/74.939/85.383/138.135ms |
| 三轮p95 | 79.873/74.247/72.348ms，均≤300ms |
| 五次冷：unlock→20空间全部覆盖 | 49.912/49.623/52.176/50.392/51.509s，**全部>30s** |
| 冷进程正确性 | 100请求0错误/0错结果；每次结束20/20分区驻留 |
| 索引/保守reservation峰值 | 188497920/376995840B |
| 温进程100ms采样RSS / OS high-water maxRSS | 608120832 / 630509568B（maxRSS原值615732KiB） |
| 五冷＋温进程中最大whole-process high-water | 630509568B，小于1GiB；只限实测本机profile |
| 真实设备WS活动 | 3条认证连接各收到3条实测轮次事件；不是provider会话或可见卡片延迟 |
| 事件循环p95/max | 56.918/655.884ms，包含首轮建索引预热 |

正式原始数据`measure-2026-10-09T12-59-48-868Z-requests.jsonl`，含完整逐请求round/warmup/space/query/time/attempts/notReady/error/oracle；完整指标和逐100ms内存轨迹见同名.json。冷进程JSON与`optimized-summary-and-drift.json`提供五冷、指纹和漂移清单。`external-working-set-optimized.json`另存Windows外部采样佐证，采样窗口不冒称整轮最高值。

runner exit0，sourceChanged=true/artifactChanged=true。源码前SHA256=`d1af3df9eec8e4367b0ae8106bdd953e72bc4d6650f94e8da88349f180705cb2`，后=`372e0532e4c2f120ce7829098e58945f237765c27a0a4d938cd8af8d02673f05`。逐文件核对仅7项附件/备份/UI/测试：backup.ts、personal-attachment-http.ts、web owner/client.ts、personal-attachments.tsx、owner-response-contracts.test.ts、personal-attachments-backup.test.ts、personal-attachments-ui.test.ts。**search-index/vault/benchmark helper及schema源码未变化**。构建输出另有并行build漂移（完整路径清单见JSON）；本测量直接加载TS，仍不把该工作树称稳定签名RC。

`localSearchBudgetPass=true`仅表示本机完整温搜索p95与正确性达标；`fullFrozenContractPass=false`。冷启动尚待优化或明确阻塞；本次未注入10GiB真实附件负载，新Case、真实provider3连接、8GiB参考整机、W05编译和可见卡片等均未验，不因并行附件代码新增而追认该负载已测。

## ready-clock后第三轮（2026-10-09，完整完成）

同fixture/固定查询/512MiB预算再次完整5冷＋300预热＋6000，runner `20261009T131219297247Z-search-100k-ready-clock`。运行初始vault源码SHA256=`db1c1c0fed163c178e43623069970ed47a55a861579e19eb26bab0ed5a334731`；search-index与helper保持上一轮hash。前两冷50.095/50.172秒，仍未达到30秒；0错误、20/20分区驻留。目前没有冷预算改善的实证。原失败与优化后完整6000原始结果均保留。

完成后将原始请求JSONL、统计、分区/内存轨迹、fixture公开manifest/校验和runner双指纹以ZIP压缩到本目录`evidence/search-benchmark/`，附每成员SHA256与归档SHA256；不归档私钥、vault key、日用数据或近1GB测试DB，公开synthetic query/sentinel明确标记。

第三轮6000实测＋300预热全部完成：p50/p95/p99/max=67.017/83.066/88.497/142.164ms，三轮p95=82.717/79.502/84.472ms，0 HTTP错误/0 oracle错误，正式not_ready=0。三条WS各收到3事件；index/reservation峰值仍188497920/376995840B，温进程maxRSS607985664B。原始数据`measure-2026-10-09T13-12-22-004Z-requests.jsonl`。

五冷50.095/50.172/55.501/65.015/58.511秒，均失败，均20分区驻留、0结果错误。ready-clock修复没有达到冷启动预算的实证，不将源码改动自动算性能提升。

第三轮sourceBefore=`dad1aedc4554c867be9f6ebd0ca3d0865eed41aad4b96efd0acf1b9c81ba88a8`，after=`d1569c9ff1136e83ffc7c9a07d829c1b1ae03180b2a51c388890acacbf49535f`。20个源码/contract变化属于并行附件关联接线，包括personal-schema和personal-http/routes；search-index、personal-vault及两benchmark脚本未变。不能笼统称全部生产输入冻结，完整逐文件清单见`ready-clock-summary-and-drift.json`，生成产物也如实记录漂移。runner exit0只是测量完成；完整合同仍false。

## CPU实证与第四轮优化

独立诊断`20261009T132012316507Z-search-cold-cpu-profile`使用同fixture/10并发/20ms重试，Node `--cpu-prof --import tsx`，source/artifact均未变。诊断覆盖20空间51.167秒；进程CPU profile总墙钟56.126秒，包含启动和迁移，不作为无探针性能验收。归因：buildSearchBatch inclusive35.686秒；append self19.528秒（包括同步SQLite INSERT及FTS trigger native，不能仅凭JS采样再拆其内部）；SQL prepare self6.663秒；idle5.188秒=9.24%；migration inclusive3.561秒；searchRecords/readiness inclusive1.482秒。

prepare调用栈中，read→requireUnlocked→row占2.004秒、read→aad→row占1.593秒、append重新prepare占1.939秒。100ms分区轨迹显示每空间实际已观察构建约2.237–2.960秒（不含队列和首个采样前片段）。**推翻此前unref/20ms轮询是主要瓶颈的假设**：idle仅9.24%，主要消耗在同步构建。生产使用setImmediate，压测轮询20ms仍计入端到端，不修改以制造通过。

据此实施prepared INSERT/metadata/scan statement复用；每同步batch一次nodeId/key解密context，仍调用原AAD方法、不持有到partition、不复制vault key、不改变DEK清零。32条/~8ms、512MiB、双snapshot与持久clock保护均保留。新增合法异ID密文AAD移植拒绝，以及真实第二SQLite连接在append中commit删除/代次变化后整批cache清除回归。6文件90tests通过，tsc/eslint0；随后第四轮同规格5冷＋6000已完整完成，结果见下，冷预算仍失败。

FTS进一步研究只读查官方文档：[SQLite FTS5 automerge/crisismerge](https://www.sqlite.org/fts5.html#the_automerge_configuration_option)。每次事务会增加索引段；默认automerge=4逐步合并，crisismerge=16可能在单条写入执行完整合并。调高/延迟合并会在构建速度、查询段数量和单批延迟之间交换成本，不能未经实测直接关闭合并或把同步长任务挪到ready前来掩盖预算。当前本轮未改变FTS合并参数或任何durability设置。

三轮原始归档：[search-benchmark-three-rounds.zip](evidence/search-benchmark/search-benchmark-three-rounds.zip)，3446696B，SHA256=`a9b3d9fb599b37b5328c7e6b69bcb44aad605ebac4c5f987ed6c89fb4364400f`；[逐文件索引](evidence/search-benchmark/index.json)。已逐成员解压SHA256和ZIP CRC校验，包括两轮完整6000、原partial、全部cold/CPU诊断/runner指纹/脚本快照，排除测试DB和Activity正文。

## 第四轮最终收口：生产SQL/解密context复用后

2026-10-09T13:26:20.264Z—13:33:00.003Z，runner `20261009T132617556859Z-search-100k-batch-context`。同原100k fixture、20空间、512MiB、10并发、三认证WS、固定5冷＋300预热＋6000实测，完整完成无缩量。已确认全部benchmark父/子进程退出，后续不再启动第五轮调参或profile。

| 指标 | 结果 |
|---|---|
| 正式p50/p95/p99/max | 48.957/66.1835/71.122/83.225ms |
| 三轮p95 | 68.903/65.489/61.900ms |
| 正式错误/错结果/not_ready | 0/0/0，6000 attempts |
| 预热 | 300，0错误；6626 not_ready全部保留 |
| 五冷覆盖全部20空间 | 45.430/47.145/54.595/49.515/44.722秒，**全部>30秒** |
| 五冷正确性 | 全部0错误/0错结果 |
| 索引/reservation峰值 | 188497920/376995840B，预算保持512MiB |
| 温进程RSS采样峰/maxRSS | 628727808/651243520B |
| 事件循环p95/max | 51.970/1038.615ms（含启动与预热；不把软8ms批次检查称每次native操作的硬上界） |
| 三WS事件 | 各3条 |

`localSearchBudgetPass=true`仅本机温搜索；`fullFrozenContractPass=false`。减少了重复SQL和metadata读取，温查询实测降低，但非独占硬件A/B实验，不声称统计显著提升比例。冷仍超标，8GiB参考及附件/Case/provider/W05/可见卡片联合合同仍未验。

sourceBefore=`0628ee6ecaa6344df27391c9ab4ef65b02524b091a1dbf99823df65e129ab552`，after=`d0d304e36ebb8130eb0a508166411673e0d4993172dc4a96a07805a2379ce3db`。7项漂移仅并行附件adapter/HTTP、api-entrypoints/openapi、附件benchmark和两附件测试；search-index、vault、search tests/helper未变。生成产物也有并行变化，均如实保留，非签名RC。

第四轮独立持久归档：[search-benchmark-batch-context.zip](evidence/search-benchmark/search-benchmark-batch-context.zip)，1058748B，SHA256=`cc99de291eb0b57b5e9500e3271c5f2f955185944eb4b063e6825e3477f0e36c`；[逐成员索引](evidence/search-benchmark/batch-context-index.json)。已CRC及所有解压成员SHA256核验，包含完整6000请求、五冷、内存轨迹、测试/runner指纹、代码快照。此前三轮ZIP不覆盖，四轮失败/改善证据均保留。

后续FTS建议只停留在研究：若继续，应在独立fixture实验比较prepared INSERT之后剩余的原生FTS token/merge成本与columnsize/合并策略，并同时测短事件响应和内存，不先混入生产。本次不更改自动合并、durability或调用频率。交回主线继续10GiB附件联合背景和其余W03工作。
