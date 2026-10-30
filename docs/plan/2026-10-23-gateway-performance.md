# 网关资源与性能复查及解决方案

日期：2026-10-23（Asia/Taipei）。研究基准：`a65fa427a30db2ee1cbe73aeccf8351178062de1`。范围是当前源码的个人网关、相关执行网关路径及本机正在运行的个人网关；仅研究，不实施、不部署、不提交。

**结论：没有证据说明当前本机网关持续高 CPU 或内存泄漏，但已用真实源码和隔离数据确认 9 类有解决价值的增长/重复工作问题。** 低成本先处理 pending 查询索引、过期扫描过滤和配对重试；公开静态资源交付也有明确收益。WebSocket重复全量同步与单帧预算应纳入连接优化；同步快照及空 delta 是更重要的规模瓶颈，应一起设计授权失效证明再改。扫描缓存只在启用相应来源时有收益。JSONL 重启对账值得有界化，但不应将历史索引的合理常驻成本称为泄漏。

研究已完成：宿主源码复查、隔离实测与3轮Pro征询结束，第3轮确认“可定稿，无阻塞项”。它续接 [10-13 后端性能审计](../review/2026-10-13-security-performance/performance-followup/raw/backend.md) 和 [10-20 收口记录](../review/2026-10-20-main-reconciliation.md)，不另造旧问题已修复的结论。

## 1. 证据与实际运行边界

- 本机现有 PID 96798 的 cwd 属于本项目，使用 `/Applications/Anyvia.app/Contents/Resources/node/bin/node`；只做 60 秒、5 秒一次健康检查和少量公开静态资源 GET，没有重启、注入负载或读取私有业务数据。
- 13 次 `/health` 均为 200，耗时 0.86–8.66 ms；RSS 224.27–224.77 MiB，累计 CPU 时间增加 0.56 秒，约等于采样期间一个逻辑核的 0.93%。这是短时观察，不能证明长期稳定，也不能用于推断具体模块 CPU。瞬时 `ps %cpu` 和累计 CPU 时间分开保存。[原始采样](2026-10-23-gateway-performance-evidence/runtime-sample.json)
- 当前服务实际 JS 响应为 1,958,357 bytes、`Cache-Control: no-store`，即使请求 `Accept-Encoding: gzip, br` 也没有 `Content-Encoding`、ETag。离线 gzip level 6 为 248,337 bytes（约少 87.3%）；没有改服务器。[现场响应元数据](2026-10-23-gateway-performance-evidence/live-static.json)
- 源码隔离实验使用本机现有 Node **22.23.2**、better-sqlite3 对应 SQLite **3.53.2**；生产进程使用 Node **22.23.4**，两者不能混为同一制品验收。SQLite 为真实内存数据库，文件为临时合成文件。计数具有直接证明力，毫秒值只代表本机本次实验，不能当客户、磁盘压力或跨设备 SLO。
- 初始 Node 26.12.1 因本地原生模块 ABI 127/147 不匹配而失败；随后 App 自带 Node 因库签名 Team ID 不同拒绝加载工作区模块；最后使用既有 Homebrew Node 22.23.2 成功。没有 rebuild、安装或修改签名。原失败单独保留于环境记录。
- 既有 `docs/review/2026-10-22-node-security-runtime-update.md`、`scripts/runtime/README.md` 的未提交修改保留。源文件摘要在证据清单中绑定；研究不认定运行中制品与 HEAD 字节一致。

## 2. 价值排序

| ID | 真实问题与触发条件 | 本轮证据 | 建议 |
|---|---|---|---|
| G1 / PB-02 | 快照每页解析全快照、逐项查当前活动并复核权限，历史越大成本越高 | 3,000 条、50/页、60 页：180,000 次 getActivity，363,000 次 cap；累计 3,397.66 ms，最慢页 101.09 ms | 规模瓶颈优先；授权水位＋有界快照分页，保持全快照权限变更 reset 合同 |
| G2 | 空 delta 仍读取/物化全部活动并重新投影 | 3,000 条，10 次无变化请求：30,000 次 project、10 次全表列表，412.70 ms；游标确实复用 | 与 G1 共用失效证明，先建立安全空路径，再按变化集合增量投影 |
| G3 | 两个 500 ms 后台 worker 的 pending 查询需穿过终态历史 | 真实 schema、50,000 条终态：human 均值 1.17 ms，native 7.13 ms；部分索引实验避开历史，混合数据结果一致 | 低成本先做候选 partial index；仍需迁移、状态转换及真实容量验收 |
| G4 / PB-03 | 启用文件型 token 来源时，未变日志每轮重复整读解析 | 100×约128 KiB，连续两轮各读100次、13,119,300 bytes；第二轮同步16.23 ms，timer延迟17.71 ms | 有界事实缓存，先未变复用；之后才做追加增量/worker隔离 |
| G5 / PF-F2 | 公开静态资产同步整读、全局 no-store，无压缩/重验证 | 静态函数10次调用读10次；现网JS近1.96 MB，离线gzip约248 KB | 对精确公开资产manifest预压缩、ETag/缓存；个人API继续no-store |
| G6 | JSONL 冷对账整文件读/解析＋全事件ID常驻，启动峰值随历史增长 | 100k当前schema合法合成事件、55.5 MB文件：冷179.59 ms、对账返回后GC前heapUsed净增约97.48 MiB、GC后约6.98 MiB（非过程峰值）、100k ID保留 | 中优先级：流式恢复、分页DB对账和有界索引；不删除事件或放弃一致性 |
| G7 | WS认证后全量sync与当前客户端HTTP同步重复；单帧可越过发送前缓冲检查 | 2,200条×4,000字符：WS单帧10,036,471 bytes；真实DeviceClient又发44次snapshot＋1次delta，HTTP约10.21 MB | 为可协商客户端取消重复正文，补单帧预算；必须保留旧端兼容和投递合同 |
| G8 | 扫描过期文件时先读标题、后做history过滤 | 100个8天前DSH文件，3天窗口输出0条，仍读100次/13,113,900 bytes，18.11 ms | 极小改动：状态扫描循环先做相同年龄判断，再读标题 |
| G9 | 同连接重试配对，为单个原事件ID读取解析全部事件 | 10k无关事件＋1个挑战事件：一次重试hydrate 10,001条，60.36 ms，返回原challenge/event | 小改动：会话保存并绑定原挑战事件ID；无全局缓存 |

[G1–G5 的机器结果](2026-10-23-gateway-performance-evidence/probe-results.json)、[混合状态索引核对](2026-10-23-gateway-performance-evidence/index-check.json)、[G6结果](2026-10-23-gateway-performance-evidence/journal-results.json)。[WS实际传输](2026-10-23-gateway-performance-evidence/ws-results.json)、[当前客户端完整重复链](2026-10-23-gateway-performance-evidence/ws-client-results.json)、[Pro建议补证](2026-10-23-gateway-performance-evidence/followup-results.json)。这些证明问题在特定数据规模下可达，不证明本机真实库已达到该规模。

## 3. 各项最小解决方案与验收

### G1：快照分页全量复核

调用链：[`resources-http.ts`](../../apps/gateway/src/gateway/resources-http.ts) → [`ConsistentSync.snapshot`](../../apps/gateway/src/modules/sync/application/service.ts#L64) → [`SqliteSyncRepository`](../../apps/gateway/src/adapters/sqlite/sync.ts) / [`Store.getActivity`](../../apps/gateway/src/store.ts#L1110)。`items_json` 存整份快照，每页 JSON.parse 全量；`for (const item of items)` 复核所有活动。总读取约为 `N × ceil(N/pageSize)`。100/1,000/3,000 条分别为200/20,000/180,000次读取，证明不是某个单次慢查询。

**不能直接只检查当前页。** 当前合同要求已经发送或尚未发送的任一快照活动敏感级别/source授权变化均使快照 reset；删除活动时仍允许冻结快照完成、随后delta收敛。15分钟TTL、设备fingerprint、父设备撤权、事务内重验必须保留。

方案分两步：先建立涵盖全部写入口的活动授权变更水位（尤其 sensitivity/source，含导入、迁移、直接SQL路径），设备授权继续独立fingerprint；水位不变复用已经验证的快照结论，有变化保守 reset 或核对变化对象。失效证明须覆盖既有授权复核的全部可变依赖和写入口，包括legacy授权记录、活动序号、设备及父设备依赖，不能仅跟踪sensitivity/source。创建快照时在同一事务原子捕获证明；每次分页须在同一事务内核对证明并读取正文。仍保持整快照授权变化复核/reset合同，以及删除、source/usage时间变化时冻结快照完成再由delta收敛的语义。随后把快照改成有序、可定位的行/页记录，按ordinal读取当前页，避免每页解码整份JSON。旧快照在过渡期可继续旧路径或按协议明确 reset，不能静默部分读取。

验收：100/1k/10k活动下，无变化完整分页总活动复核不再按N×页数增长；每页读取/解码随页长有界。对任意位置的sensitivity/source降级、设备/父设备撤权、TTL、重启、分页重放、插入/删除均保持当前语义。记录实际SQLite查询数、单页事件循环最大停顿、同步总耗时和多设备并发请求分布，不预先承诺加速倍数。另验分页跨时间边界，以及证明核对与正文读取间撤权不能产生越权页。回滚保留旧实现读取，未兼容的派生快照安全失效，不迁移/删除原业务活动。

### G2：空 delta 全量投影

[`service.ts:108–140`](../../apps/gateway/src/modules/sync/application/service.ts#L108) 在读出变化后仍调用 `this.items()`；[`Store.listActivities(true)`](../../apps/gateway/src/store.ts#L1119) 全表读取并hydrate，包括历史终态。即使返回0 changes、复用旧token，CPU/分配仍与活动总数有关。旧B-02“空游标无限写入”已修复，不能把它和本项混为一谈。

方案：保留 `refreshTimedProjections`、active/fingerprint/期限检查和变更连续性检查，建立与G1一致的对象授权失效证明；只有数据库水位、权限水位、时间投影均未改变时才返回安全空结果，且不延长原游标寿命。还须证明该cursor的visible membership完整；旧CursorRow没有新证明，不能凭high===position认定完整，须完整校验或明确reset取得新基线，不静默改写旧token语义。有变化时按变化ID有界读取/授权，visible membership改为可增量查询的持久结构；不要为解决CPU问题每请求复制整个visible集合。持久membership按不可变cursor版本/分支隔离；按(kind,id)去重只能减少正文读取，不改变from/through/has_more，remove只针对本分支已知键；无法完整枚举受影响ID时走旧路径或reset。当前TTL临近时的续期仍需兼容。

验收：无变化且时间边界未变化时，活动正文读取/投影为0；源状态变stale、usage过期、对象/设备撤权仍产生正确变化或reset；隐藏对象不泄露tombstone ID，游标gap及跨设备重放继续拒绝，重启后结果一致。旧token并发分叉、重放及重启后不得互相污染，分页跨时间边界也必须收敛。回滚到原投影路径；任何不能证明稳定的分支先保守走旧路径。

### G3：pending 查询缺少匹配索引

[`HumanResponseWorker.tick`](../../apps/gateway/src/adapters/sqlite/human-response-worker.ts#L11) 和 [`PersonalNativeStatus.tick`](../../apps/gateway/src/adapters/sqlite/personal-native-status.ts#L57) 每500 ms执行。`LIMIT 4` 限制返回条数，不限制为找到pending而访问的历史。EXPLAIN显示前者沿dispatch主键范围过滤state，后者沿attempt主键范围逐项查dispatch。没有称“完全没有索引”；现有主键索引存在，只是不匹配pending选择性。

最小候选：`CREATE INDEX ... ON personal_dispatches(id) WHERE state='pending'`。仅在隔离内存DB尝试，50k全部终态的耗时降至亚毫秒量级；50k混合记录、三个游标位置、ANALYZE后六组返回结果完全一致，native计划保留小结果排序。不要按微秒结果承诺产品倍数，也不要先重写两个worker。

实施时新增幂等迁移；确认所有目标SQLite版本支持并实际选用，检查写放大、pending集中时退化及归档策略。验收需含0/1/多条pending、pending→admitted/unknown/failed、erased/quarantined、崩溃重启、并发worker及“不重放unknown”的原断言。事件唤醒＋低频兜底可在索引收益实测后再做。回滚只撤销新增索引，不改变outbox状态。

### G4：token 文件重复解析

[`session-tokens.ts`](../../apps/gateway/src/adapters/session-tokens.ts#L35) 的DSH/CodeBuddy/Qwen/Qoder文件分支调用 [`readTextFile/parseJsonl`](../../apps/gateway/src/adapters/session-local.ts#L192)。单文件8 MiB上限、七天mtime过滤、scanner inFlight均有效；它们不限制文件数量，也不缓存未变事实。状态扫描500条上限不约束token路径。OpenCode是SQL路径，不套用本结论。安装器默认关闭扫描，CLI缺省解析开启；本次未读取实际网关私有配置，故不声称日用实例触发本项。

先缓存文件身份、size/mtime/可用ctime和parser版本对应的按时间桶事实，设置条数、估算字节、TTL/LRU上限。每轮按当前时间重算24h/7d，不能缓存永远不衰减的总数；轮转、截断、同长替换、损坏压缩和时钟回退要失效。追加解析应作为后续独立优化，保留残尾。预算耗尽必须上报不完整，不将部分扫描写成完整零值或触发全量forget。

验收：同输入第二轮文本读/解析/解压为0（stat可保留）；24h/7d跨界、修改/轮转/截断和坏压缩等价基线；缓存峰值受限，驱逐只影响性能。只有实测仍有主循环停顿才增加受限worker；不把整个用户home复制到worker/缓存。回滚清掉派生缓存即可。

### G5：公开资产交付

[`static.ts`](../../apps/gateway/src/gateway/static.ts) 每次同步读文件；[`protocol-adapter.ts`](../../apps/gateway/src/gateway/protocol-adapter.ts#L265) 统一no-store，静态分支未覆盖。静态函数实验2MiB×10次调用读20MiB，只证明重复读；当前服务的实际响应另有独立证据，不能将实验磁盘命中速度当网络性能。

方案：构建阶段生成精确公开asset manifest和gzip/br；内容寻址JS/CSS采用不可变缓存，非hash资源重验证。HTML/SW按实际更新策略处理；Owner HTML含元数据注入和路径重写，ETag须基于最终字节。只对明确公开资源生效，个人API、附件、凭据和用户响应继续no-store。解析Accept-Encoding q值，尊重identity禁用；Vary/ETag随表示正确变化。使用异步安全流或有字节上限的不可变文件缓存，并关闭客户端取消后的fd。

验收：同内容压缩/identity字节解码一致，正确304、协商拒绝、无额外私有可缓存路径；新版本旧hash引用可用；实际包内预压缩文件齐全；重复打开页面传输字节和端到端耗时单独计量。回滚关闭该manifest特例，不改变权限/CSP，不删除用户数据。

### G6：JSONL 重启峰值和长期ID集合

[`events.ts:132–166`](../../apps/gateway/src/events.ts#L132) 的冷加载仍整读文件并split/parse、建立全ID Set；[`Store.listEventIds`](../../apps/gateway/src/store.ts#L1312) 也一次取全部ID。当前正常append的尾部检查已改为有界读取，不存在旧版每事件整读尾修复的结论。

100k合法事件隔离复现冷对账179.59 ms；对账返回后、主动GC前heapUsed净增102,212,192 bytes，GC后净增7,321,264 bytes，常驻ID100k。未测过程最高峰值，GC后净增也不能全部归因于ID Set。RSS在对账返回时较基线增约143.50 MiB，属于该合成进程的分配观察，并非生产泄漏证据。本实验DB和JSONL均已有完整历史，不是缺失导出或崩溃恢复验收；正常启动发生在ready之前，主要表现为启动峰值/恢复延迟。运行中导出失败后的reconcile也调用同路径，但本轮没有注入现网失败。

先做流式JSONL解析、DB按稳定键分页/迭代；这两项本身不消除全量ID Set的O(E)常驻成本，有界索引/checkpoint须单独证明恢复和精确去重。再设计可重建的有界导出索引或明确的导出checkpoint。索引不得成为唯一真相，文件替换、截断、坏尾、SQLite已提交但JSONL失败、重复event ID及崩溃恢复必须仍可对账。不能直接删除旧日志、清空Set或只相信文件长度。若引入索引，须验证独占writer与文件身份/版本，旧版本回滚应能够忽略派生索引并完整重建。

验收：0/10k/100k/更大合成历史下冷峰值不随整个JSONL字节同时装入，DB对账也有界；正常append不整读历史；原故障/权限/链接替换用例继续通过。原事件与恢复材料保留，保留策略是另一个产品决策。

### G7：WS初始全量帧与客户端分页同步重复

[`handleSocketAuth`](../../apps/gateway/src/gateway/protocol-adapter.ts#L837) 无条件调用 [`DeviceActivityQuery.sync`](../../apps/gateway/src/modules/activity/application/device-query.ts#L27)，将所有可见未读/未dismiss活动作为一个`sync`消息发送；不是全部终态历史。调用`sendSocket`之前，`DeviceActivityQuery.sync`已经枚举活动并可能执行`recordDelivery`；进入`sendSocket`后才检查既有`bufferedAmount`，然后重投影、编码和发送，没有把本帧预计字节加入预算。

实际隔离Gateway+WS：2,200条×4,000字符，单帧10,036,471 bytes；发送前buffer=0，发送后10,036,481 bytes，超过8,388,608门槛；本次send+最终投影约95.09 ms，不含进入sendSocket之前的枚举/投递。这证明门槛不限制一次大帧，不证明慢消费者泄漏或攻击。

[`DeviceSession`](../../packages/client/src/session.ts#L138) 收到auth.ok即开始HTTP同步，收到sync也只再次触发同步，不使用其中activity正文。随后用真实当前DeviceSession/DeviceClient接同一类隔离Gateway，收到上述10.04 MB WS帧，同时请求44次snapshot和1次delta，HTTP正文总10,209,862 bytes，最终缓存2,200条，插桩实验整次约3.30秒，含`response.clone().text()`计量开销，不作为无插桩产品耗时。44页＋1次delta是一次HTTP全量分页及dirty尾随delta，不是两次HTTP全量。合成活动预先标记delivered，隔离了新增投递事件成本；首次未投递场景还有`recordDelivery`，本轮未以该计数估算。

方案：新增**明确协商**的轻量失效/同步信号，只有证明客户端使用新分页合同的连接才省略全量正文，旧协议保留兼容路线。当前客户端严格验证hello capability白名单，不能直接全局广告一个新能力而使旧端拒连。对legacy单帧做编码前有界条目/字节规划及最终编码字节校验；超限要给可用的分页恢复/升级策略，不能静默截断或制造无限重连。发送前检查`已有缓冲＋本帧字节`，进程总连接预算另行量测。

必须显式处理DeviceActivityQuery.list中的`recordDelivery`副作用：不能省略正文后仍谎称全部活动已投递，也不能悄悄取消既有delivery事件语义。新分页合同须规定实际页交付或确认对应的幂等投递记录，授权仍在最终发出边界复核。仅对升级且经服务端明确确认新能力的客户端启用；旧连接hello能力集合保持兼容，不能凭现有1.1协议号判断支持。兼容legacy、wearable和quota独立路径。轻量通知订阅须先于snapshot水位，保留single-flight/dirty尾随追赶，以及断线/撤权后的代次失效、清缓存和拒绝迟到页。投递仅覆盖原sync适用活动，不能把snapshot终态历史重标delivered；页/回执重放须幂等，HTTP写出不等于设备确认。本轮预先delivered夹具只证明重复正文，首次投递迁移必须单独验收。

验收：新客户端连接不再先接收等量全量活动正文；最终缓存/授权/投递事件一致；legacy、部分连接、撤权、重连、单帧临界值和慢消费均可恢复。单帧/连接缓冲有可验证预算；不能把增加ws入站maxPayload当作出站修复。协议迁移与回滚须保留可协商回退，不能先破坏旧端。

### G8：过期文件先解析标题后过滤

[`scanDsh`](../../apps/gateway/src/adapters/session-scan.ts#L782) 先调用dshTitle整读JSONL，再由maybeObserve做history判断；CodeBuddy/Qwen/Qoder类似但读head/tail，不能把后者说成整读。当前合成100个8天前DSH文件在3天history下无输出，仍读13.11 MB。压缩DSH可能额外同步解压，源码可见，本轮未运行真实zstd。

最小修改仅放在这四个**状态扫描循环**：取得mtime后先执行与maybeObserve相同的年龄判定，再解析标题。不要给共享标题helper增加全局3天限制，以免破坏显式历史标题查询；7天token窗口独立。验收含恰好边界、mtime无效、未来时间、普通/压缩过期文件、显式旧标题查询；输出、排序不变，过期正文读和解压为0，允许目录枚举/stat。无需worker/缓存，无数据迁移，回滚恢复判断位置。

### G9：配对重试全量事件解析

[`handlePairRequest`](../../apps/gateway/src/gateway/protocol-adapter.ts#L741) 识别同连接、同tuple活挑战重试后，以null事件ID进入 [`sendPairingRequired`](../../apps/gateway/src/gateway/protocol-adapter.ts#L1595)，后者调用`listEvents().reverse().find()`。每个无关事件均被JSON解析和schema校验；本轮10k无关合法事件＋原挑战实测hydrate10,001次，重试仍返回相同事件ID和配对码。

最小方案是在ClientSession保存pendingCode对应的原eventId，创建挑战时两者一起设置，复用时核对同挑战/tuple，批准、拒绝、过期或关闭后一起失效。无需全局缓存、无需改事件格式。若没有可证明的会话绑定则走受限精确仓储查询或原安全回退，不猜测subject映射、不扫描后拿“最近设备事件”代替具体挑战。

验收：100/10k/100k无关历史下同挑战重试不解析无关事件；返回原ID；其他socket不能接管，同tuple/不同tuple、过期/重建和批准token投递边界不变。低频但低成本，可独立实施；回滚为旧查询，数据保持。

## 4. 已关闭旧指控与待测范围

| 领域 | 当前核对 | 裁决及下一证据 |
|---|---|---|
| JSONL每事件整读 | `repairPrivateJsonlTail`正常只读尾字节，坏尾逆向分块 | 旧B-03热路径不重新立项；G6是冷加载/缓存规模 |
| 空delta每请求新cursor | 原测试及本轮计数确认复用，不延期 | 旧B-02写放大已修；G2是剩余CPU路径 |
| 没装Devin仍枚举进程 | 当前先取近期rows，空则return | 不复报原PB-01；有候选但无锁/多根的重复枚举可后测 |
| 在线备份完整校验阻塞 | hash/verify/prepare已用受限Worker，在线caller仍重验边界 | 不声称全链已异步；分块写入/fsync、打包/加密、Windows取消/资源释放仍需专测 |
| WS任意无界发送缓冲 | 8MiB bufferedAmount保护、32KiB入站maxPayload、认证超时和close清理存在 | 不能称无背压；单帧缺口已由G7确认；大量连接总预算及close滞留仍待压力证据 |
| 后台任务叠加 | scanner/quota、source delivery、attention已有单飞/停止逻辑 | 不建议盲目加并发；当前4文件30测试通过含worker生命周期，不等于所有provider生命周期 |
| MCP请求 | 全局32/身份4并发及rate限制存在 | 不立无并发限制问题；取消/慢客户端需单独压力测量 |
| 语音/助手 | 音频字节/时长/STT并发、TTL/sweep/stop，助手会话和轮数上限存在 | 多设备总峰值/失败STT drain待测，不凭Map字段判泄漏 |
| 私人检索 | 内存SQLite、max_page_count、reservation预算存在 | 不能把512MiB预算当实际常驻；冷建/锁定销毁与峰值需读取相应证据/专项，不重复旧结论 |
| execution/PG多副本 | pool_max显式范围，scheduler协调和原事务权威仍存在；历史四拓扑完整SLO仍FAIL | 本轮未开PG/10000连接/100浏览器，旧失败保持未关闭。需按原request/PID分开准入、锁等待、WAL、CPU和返回等待，不用微基准或扩大pool宣称解决 |
| 长期磁盘增长 | events/审计/终态/outbox保留具有恢复与幂等意义 | 未测现网各表/文件增长；不建议直接清理。先只读规模、增长斜率、索引和保留需求 |
| 真实泄漏/OS资源 | 60秒RSS稳定，未做72h、fd长期趋势、真实平台矩阵 | 没有证据证明泄漏；不把短采样当排除证明 |

覆盖的是关键网关链路，不能声称枚举了所有输入下的一切问题。未验证包括生产库容量/完整查询计划、真实外部provider、Windows/Linux性能、多设备高并发、HA/PG完整SLO及长稳。对应的调查不自动转为缺陷。

## 5. 执行顺序与完成条件

1. **第一批，成本小且证据明确：** G3索引＋原状态机回归，G8过期状态过滤、G9原挑战事件ID绑定；G5公开asset manifest/压缩/缓存另作局部候选；各自独立提交候选和回滚。不能直接在日用数据库加索引或替换包。
2. **第二批，规模路径：** G1/G2共同设计授权失效证明及存储迁移，G7同步检查协议与投递迁移，先保证语义与复杂度计数，再跑同负载前后对照。若真实使用已存在大历史同步卡顿，将该批提前。
3. **第三批，条件触发：** 对启用扫描的部署做G4；对大事件历史做G6。先取不含业务内容的规模/阶段指标，再选择缓存容量和批大小。
4. **独立容量课题：** execution/PG沿原失败证据做一次有新增信息的因果对照；不把个人网关的九项优化与四拓扑SLO关闭绑定。

性能验收需同候选身份、相同数据/硬件/运行时，保留原失败和不稳定窗口。记录进程CPU时间、RSS/heap/external、事件循环分布、查询数/扫描数、IO字节、连接/fd、缓存峰值与失效率。指标按阶段报告；诊断profile本身也应有开/关成本对照。所有优化须保留授权、撤销、幂等、持久化与未知状态不重放。

## 6. 研究复核与复现

通过用户明确调用的pro-research，使用Oracle账号a（注册表仅此账号，因此没有双账号扇出）完成3轮，均在同一 [Pro研究会话](https://chatgpt.com/c/6adb4d39-59b4-83e8-a78d-f3f67e706ca1)。三轮均核对实际`requestedKey=gpt-6-pro`、页面Pro思考档、完成终态及发送后的具名附件卡片；第3轮结论“可定稿，无阻塞项”。这是方案征询和修订复核，不是fresh独立产品验收。

| 轮次 | 意见与宿主裁决 | 状态 |
|---|---|---|
| R1 | 采纳同步/扫描/静态等问题；pending与WS补真实schema和连接实证；新增G8/G9复现。PG/备份/长期释放线索保留待测 | 实证补充完成，原失败保存 |
| R2 | 认可九项证据和排序；要求G1/G2补全部授权依赖及旧游标完整性/分叉，G7补升级协商/投递时序，G5/G6收紧测量口径 | 宿主对照源码全部采纳，实质差异送原会话R3 |
| R3 | 确认指定缺口在研究方案层关闭，无阻塞项；G5正文“请求”改为“函数调用” | 文案统一，研究定稿；实施验收仍未运行 |

[复核回执及摘要](2026-10-23-gateway-performance-evidence/pro-review.json)与[宿主逐轮裁决](2026-10-23-gateway-performance-evidence/review-disposition.md)保留意见来源。过程目录：`/Users/wangyixiao/.octoworkflow/local/research/2026-10-23-anyvia-gateway-performance/`。本项目报告是增量结论正本，原研究回复不直接视为项目事实。首轮的pending查询“待补证”和WS单帧“待测”已由本轮真实schema/实际连接实验提升为确认；两项Pro新增线索G8/G9也已实测。首轮其余PG候选窗口、备份暂存等保留待测，未扩成已确认缺陷。

可复现脚本：[基础探针](2026-10-23-gateway-performance-evidence/probe.ts)、[混合索引核对](2026-10-23-gateway-performance-evidence/index-check.ts)、[事件冷恢复探针](2026-10-23-gateway-performance-evidence/journal-probe.ts)。从项目根用可加载当前ABI的Node 22及tsx执行；journal需`--expose-gc`。它们只写自己的证据及临时合成数据；更换平台/Node/SQLite须记录新基线，不能覆盖原结果。

初始journal/配对扩展探针误用了仓库旧`activity.acknowledged`fixture，当前schema不接受。配对探针如实失败；初始journal结果虽跑完，也不作为“合法事件”基线。保留`.initial-fixture`脚本/日志/结果，改成当前合法`activity.read/status=read`并增加schema前置断言后重跑，正文G6/G9均引用修正后的结果。详见[环境与初始失败](2026-10-23-gateway-performance-evidence/environment.md)。

本轮已有测试：`tests/sync.test.ts`、`tests/session-scan.test.ts`、`tests/session-tokens.test.ts`、`tests/gateway-workers.test.ts`，4文件30项PASS，[完整日志](2026-10-23-gateway-performance-evidence/regression.log)。产品未实施，因此没有修后性能PASS、全仓门禁、部署或客户验收结论。
