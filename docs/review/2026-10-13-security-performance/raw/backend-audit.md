# 后端安全与性能只读审计原稿

日期：2026-10-13；候选 HEAD：578de7478fb8336ff016e688c6efff92e18f1372（git rev-parse HEAD 实测一致）。本稿是发现审计，不是完整验收 GREEN。三条发现待另一个 fresh 只读 reviewer 独立反证。未修业务代码、未访问真实服务/模型/数据库、未读 .env，所有验证仅使用内存模拟对象或内存文件。

## 范围与实际覆盖

已先读 C:\WorkSpace\AGENTS.md、README.md、apps/gateway/package.json；读取 review skill wrapper、完整 review prompt 及运行约定。本次不启动外部 CLI 或正式 V4 交付编排。git status 所见已有网站和 Windows 桌面修改全部保留。

盘点：rg --files apps/gateway/src 得 595 个文件，另盘点 protocol 与 packages/connector-api。595 是范围文件数，不是已完整审计文件数；父任务 source-inventory.json 记录范围 hash。

完整深读的核心链/小文件：

- WS/HTTP 边界：gateway/transport.ts、origin.ts、validation.ts、identity-http.ts、resources-http.ts；protocol-adapter.ts 定向完整读 HTTP入口、acceptSocket/handleSocketMessage 鉴权、handlePairRequest、handleSocketAuth附近、notifyPairingApproved、requireDevice、readJsonBytes、sendSocket（其余 presentation/assistant 非完整）。
- 配对至 token：security.ts、modules/identity/application/pairing-request.ts、administration.ts、adapters/sqlite/identity.ts；protocol.ts 的 tuple 和序列化相关函数；设备 TLS allowlist；旁证 Tab5 send_authentication 和 Kconfig 默认 ID/label。
- 同步：modules/sync/application/service.ts、adapters/sqlite/sync.ts 全文；入口 resources-http；authorization/application/service.ts 授权和 captureLegacy 部分。
- 日志：events.ts 全文、private-fs.ts 的 readRegularFileBuffer 完整实现。
- Agent 受控执行：gateway/agent-input-http.ts、modules/agent-input/application/dispatcher.ts 全文；service.ts 的 grant/allowed/valid/readyToSend/steer/tick 路径定向读取。
- 外部连接器：packages/connector-api/src/http.ts 的配置、request/response、session/turn绑定和关闭链，source-http.ts 全文；protocol 的 schema-runtime.ts、owner-schema-runtime.ts。

抽样/定向阅读（不代表模块整体验收）：

- gateway.ts 启停和服务装配、workers；store.ts 入口。
- 个人资料：gateway/personal-http.ts 路由、owner前置门槛、local unlock和dispatch分支；personal-device-http.ts 全文；personal-write-boundary-http.ts；personal-data-access.ts 开头和权限类型；personal-vault.ts 仅关键字定位 unlock/generation/crypto（未完整解锁/授权/删除链）；personal-search-index SQL定位。
- 备份：backup.ts 前90行与路径校验，backup-cloud/envelope.ts、http.ts 全文（加密解封、域名/DNS/字节界限）；没有完整审计 cloud service/OAuth/restriction witness/恢复事务。
- 采样：session-scan.ts 配置、scanSessions、SessionScanner完整函数和进程扫描位置；windows-process-list.ts全文；session-local.ts文件读限制和walkFiles。quota仅看gateway接线，未完整读官方账号读取器。

明确未验：595个后端文件余下大部仅文件清单/搜索定位；个人MCP/OAuth全链、所有provider原生进程隔离、native push、Feishu、STT/语音、头像解码、附件和密钥轮换全链、全部SQL迁移/恢复升级、protocol全部schema语义、各平台实际执行。未做全量gate、负载测试、网络攻击实验、生产容量测量、Windows ACL实机验收、CVE研究。因此没有发现问题的抽样区域不能视为安全证明。

## B-01 / P1：匿名配对重连仅凭公开 tuple 复用挑战，另一连接可收到批准后的设备 token

定位：apps/gateway/src/gateway/protocol-adapter.ts:734（找现存配对）、750（将其 code 赋给当前匿名 session）、841（广播批准）、852（明文 token）；gateway/identity-http.ts:44 附近 owner 批准后 notifyApproved。firmware/tab5/main/Kconfig.projbuild:35、41 给默认 tab5-desk / Anyvia Tab5，octo_network.c:711 起生成固定形状请求。

触发前提：攻击者能连网关 /ws，恰在合法设备未批准窗口知道或猜中 device_id、label、协议、capabilities、profile tuple。攻击者不需知道六位 code 或 owner token，提交相同 pair.request 即被绑定同一个 pendingCode。owner核对合法设备上显示的原code并批准后，两个socket都收到相同设备token。

影响：取得被批准设备的实际身份和它当前/未来所授范围；不是自动取得 owner 或任意agent执行权限。随后按该身份读取Activity/额度或使用已另授功能，具体取决于owner scopes/grants。合法用户确认了正确六位码仍不能区分另一匿名接收者。

现有防护与反证：

- owner批准、24+字符静态密钥、设备token hash/timingSafeEqual、已配对ID拒绝409均存在；漏洞发生在批准前挑战复用、批准后交付环节，不绕过批准本身。
- Origin检查挡跨站浏览器，但无Origin native客户端合法通过；TLS确保传输安全，不能识别两个独立客户端的tuple占有权；设备TLS入口仍允许pair.request。
- 随机且不可知的device_id提高攻击前提，但tuple未被约定为秘密，Tab5有公开默认配置；不能把所有客户端都当作高熵秘密ID。
- 重连复用是合理需求，不能凭非秘密tuple证明是原客户端。

隔离验证：实际 GatewayProtocolAdapter 的 handlePairRequest、notifyPairingApproved、sendSocket 在内存mock上运行；仅替换pairing持久化和sendPairingRequired展示，未替换批准广播或序列化。两个匿名peer都得到fixture-only-token。真实命令 node --import tsx --input-type=module，经PowerShell here-string stdin；退出0；输出：

```json
{"pending":1,"output":[{"peer":"legitimate","type":"pairing.approved","device_id":"tab5-demo","role":"surface","target":"tab5","scopes":["activity:view"],"token":"fixture-only-token"},{"peer":"attacker","type":"pairing.approved","device_id":"tab5-demo","role":"surface","target":"tab5","scopes":["activity:view"],"token":"fixture-only-token"}]}
```

修复建议：绑定最初连接；如需断线重连，在首次请求返回单独高熵恢复秘密并仅存hash，复用必须证明秘密，不能仅匹配tuple。批准token只交付当前合法拥有挑战的通道；重新生成code须通知/失效旧挑战而非向任意同tuple广播。
验收：两个匿名同tuple socket只能一个获得挑战所有权/批准token；不带恢复证明的重连失败；持正确证明可恢复；旧连接/已批准/过期/撤销后的证明不能复用；在普通入口与设备TLS入口分别验。
现在价值：配对是所有设备信任起点，修复直接保护正常owner批准流程，建议优先于性能优化。

## B-02 / P2：空delta也持久化整份visible集合并保留七天，同步成本随历史对象和请求数相乘

定位：modules/sync/application/service.ts:15、41、54、103、114、129；adapters/sqlite/sync.ts:18、49-57；gateway/resources-http.ts:29。

触发前提：已配对且有activity:view的客户端反复读取/v2/sync/delta（合法轮询或失控客户端均可）。每次即便changes为空，仍全量items投影、产生新UUID游标、序列化所有已知对象ID，旧游标不被消费。prune仅删expires_at到期行，新旧delta cursor都可保存7天，且最旧cursor position会保留对应change log。没有服务端每设备cursor数量/字节上限。

影响：请求O(全部历史activity及投影)而不是O(delta)，SQLite存储O(七天请求数×已知对象ID量)，且每次prune无expires索引全表过滤。1000个UUID对象单visible_json约48KB，一分钟一次持续7天理论约484MB/设备，仅为JSON载荷估算、不是生产测量，还未包含SQLite/WAL/索引。多个设备/更频繁轮询放大。不是未认证攻击。

实测：实际ConsistentSync +内存repository；1000对象，完整snapshot后100次无变化delta。输出：

```json
{"objects":1000,"emptyDeltaCalls":100,"retainedDeltaCursors":101,"visibleBytes":4848101,"fullActivityLists":101,"allFutureExpiry":true}
```

命令node --import tsx --input-type=module，退出0。mock prune是no-op，因此另以SQL实现反证：所有行expiry都在未来，真实prune也不会删除这些行。没有实测SQLite文件占用/延迟，4,848,101是所有retained visible_json UTF-8字节之和。

现有防护与替代解释：limit 1–200、MAX_DELTA 10000、15分钟snapshot TTL和7天cursor TTL存在；均不限制空delta游标生成率或全visible拷贝。保留旧游标支持重试/分叉合理，不建议直接删除父cursor破坏离线客户端，但应有有界重放窗口/共享状态。授权fingerprint/active重新核对存在，本发现不是可见性越权。

修复建议：空delta在合理续期策略下复用cursor；共享/去重visible状态，按设备限制活cursor链及字节；给expiry/prune合适索引；避免空变化时全量投影但保留授权变化reset逻辑。限制方案必须兼容重试和断线恢复。
验收：1000/10000对象，1000空delta不产生1000份visible完整副本；重放旧cursor仍符合合同；撤权、删除、跨页、cursor gap仍返回正确reset/remove；验证实际SQLite字节/事件循环延迟。
现在价值：直接压缩长期日用同步和备份数据，单人多设备也可受益；需先确认真实客户端调用频率再排容量阈值。

## B-03 / P2：每次事件追加仍同步整读JSONL，缓存event_id未消除O(日志大小)写路径

定位：apps/gateway/src/events.ts:113-115、140-143；private-fs.ts:1010-1015。append在SQLite提交后调用writeJsonl（events.ts:103-109），reconcile也调用同方法。

触发前提：正常日志累计增长并继续产生事件。writeJsonl总先调用discardIncompleteJsonlTail，该函数为检查最后一个换行先readRegularFileBuffer整读；后者openSync+readFileSync(fd)返回整个文件Buffer。即便jsonlIds缓存已热且文件完整仍执行。

影响：单事件同步读取O(L)历史日志且分配O(L)缓冲，网关同Node事件循环被阻塞；持续追加总体累计读量呈O(N²)（事件长度近似固定）。巨大日志也可能使读Buffer失败，进入补偿/导出错误路径。此稿不宣称数据已丢失或已测生产OOM。

反证：events.ts:40注释声称写路径不再每事件整读，但缓存仅优化jsonlEventIds，未覆盖此前tail检查；尾部损坏修复需求合理，却只需正常路径读取末字节，异常时有界向后扫描。OS页缓存可能减少物理磁盘读，不能消除内存复制/同步JS路径成本。

隔离验证：用TypeScript transpileModule编译原events.ts至CommonJS，在vm中替换private-fs读/追加为纯内存文件适配；真实writeJsonl方法，预热jsonlIds，初始1MiB完整换行日志，3次追加。退出0，输出：

```json
{"initialLogBytes":1048576,"eventWrites":3,"fullLogReads":3,"readBytes":3145803,"cachedIds":3}
```

这证明每次调用整读helper，不是磁盘基准。private-fs真实实现另由完整源码核对。
修复建议：保留安全打开/文件身份检查，正常尾部只读最后字节；损坏时用分块逆向搜索换行，或在已验证单写者下追踪本进程追加边界。启动reconcile与热路径分开；不移除崩溃修复逻辑。
验收：正常完整日志追加的读取字节不随既有日志大小增长；覆盖空文件、部分尾行、append失败截断、重启补偿、文件身份变化；以隔离10/100MiB fixture测事件循环延迟/读字节，不触碰实际日志。
现在价值：所有事件写入共同热路径，收益不限某一功能，且能降低匿名配对刷事件等输入的放大效应。

## 非正式发现与需补证的性能候选

- 未认证pair.request无速率/并发配对上限的代码迹象：每个新device/变更tuple可写pairing.requested事件；pairings过期清理存在，append-only事件日志不随之清理。未做网络层限流部署调查或端到端容量实验，不另列确定DoS严重度；B-03会放大此路径。
- 默认session scan开启，scanSessions和scanSessionTokens在主线程做同步目录/文件遍历；MAX_SESSIONS在收集完后slice，walkFiles不设总遍历预算；Windows进程查询execFileSync最多等5秒。这是确定同步设计，但真实工作目录规模和P95卡顿未测，不把5秒timeout冒充必然每分钟卡5秒。建议隔离构造文件树/慢进程适配测量后再定级。
- captureLegacy逐设备全历史扫描、snapshot每页JSON.parse整个snapshot并逐activity检查，可能造成N×页数/设备成本；未量化生产基数，不另列独立缺陷。

## 尚未独立核验与交接

本作者对B-01至B-03做了源码反证与上述内存验证；尚不是另一fresh reviewer核验。父任务应安排独立会话重读当前源码/夹具，尤其确认B-01非秘密tuple是否有其他所有权证明、B-02是否存在本稿漏掉的cursor回收、B-03是否被其他调用层缓存绕过。任何冲突保留，不按多数投票决定。
