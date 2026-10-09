# W03 严格资料搜索基准：准备与测量台账

状态：**方案与隔离 fixture 生成器已准备，最终100k数据尚未生成，性能测量未运行**。生产 search schema/API 仍在接线；等待实现者冻结后 seed。本文和计划JSON不计入性能通过数。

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
| ≥1000查询 | 固定100预热/轮，2000实测/轮，3轮；全部20空间，中英短词/高频/无命中/精确/分页。不剔除not_ready、排队、错误和超时。 |
| cold≤30秒且显示进度 | 5次新进程；记录KDF、首空间ready、全部所需空间覆盖和首结果；不清OS缓存则称进程冷，不称磁盘冷。只有一个驻留分区时明确不能同时声称20空间ready。 |
| API p95≤300ms、context≤1s | 真实Gateway HTTP端到端测量，不用私有方法速度替代。当前contextPreview仅记自身，不能替代完整W05编译。 |
| 新事件到可见卡片p95≤1s | 待真实浏览器可见测量；WS到达不等同可见卡片。 |

2026-10-09准备时C盘任务目录可用约656601427968B，足以容纳计划fixture。但这只证明当前容量，真实10GiB附件写入前仍须重查，且不应为未接线领域提前填满磁盘。

## 生成路径与禁止混用

脚本 `scripts/benchmark-personal-search.ts`；所有输出只在 `artifacts/complete-upgrade-search-benchmark/`。不接受用户自选DB路径，不读取.env、不修改日用库；每次prepare创建新时间戳目录，拒覆盖已有fixture.sqlite。公开固定测试口令/token明确仅供loopback synthetic fixture，不能用于产品账户。

`--plan` 已执行，写 `benchmark-plan.json`，包含机器/磁盘/版本、完整数量、预算及已知偏差。`--prepare` **尚未执行**：

1. 用真实Gateway创建数据库/schema，Owner API初始化vault；真实source API生成10000 synthetic Activity。所有网络仅临时loopback端口，完成后stop。
2. 等生产 `personal_search_state` schema可用；保留生产trigger，不手工禁用history/search约束。创建20空间后，使用明确测试恢复口令在内存取得fixture vault key，按现有AEAD/AAD生成真实密文。
3. 每500条一个同步事务，先真实history INSERT再current INSERT及keyed source digest；让生产projection触发器推进search change sequence。不会调用100000次现有O(n)saveRecord，也不把本生成时间当真实用户导入吞吐。
4. 每个版本都有独立随机DEK/nonce；相同版本在current/history只复制完整既有密文。SHA256绑定随机实例库与逻辑数据，seed只是语料/分类生成规则，不声称随机密文每次字节一致。
5. 每空间前10项覆盖中英文与所有特殊类别，共200样本用生产 `recordVersion` 解密，并校验原文与1024B长度。记录当前/history count、scope映射、逻辑hash与最终DB/script hash。不得用fixture通过冒称真实provider接入。

明文检索 sentinel 只出现在脚本生成算法和运行内存，DB/WAL/日志不应含实际生成的完整sentinel。fixture manifest不写实际用户数据。索引泄漏检查应扫描数据库、WAL、临时文件和实际运行日志，不能仅检查表名。用户显式导出与压测oracle若需保留明文必须独立标识，不能污染默认严格vault的磁盘无明文判断。

复跑准备命令（本机Node22，先等待schema冻结）：

```powershell
& 'C:\Users\satan\AppData\Roaming\fnm\node-versions\v22.23.2\installation\node.exe' node_modules/tsx/dist/cli.mjs scripts/benchmark-personal-search.ts --plan
# --prepare 在生产schema冻结后才执行；不是性能验收命令。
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
