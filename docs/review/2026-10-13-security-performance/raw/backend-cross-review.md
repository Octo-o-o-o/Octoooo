# 后端三项独立交叉复核

日期：2026-10-13。候选：`578de7478fb8336ff016e688c6efff92e18f1372` + 当前 dirty 工作区（HEAD 实测一致）。原稿：`docs/review/2026-10-13-security-performance/raw/backend-audit.md`，未修改。

本 reviewer 独立读取实际源码并重新设计夹具；不执行原作者夹具。先读工作区规则、review skill wrapper/正文/运行约定。本次是既定三项只读反证，不是正式 V4 编排或全仓安全验收。未读 .env、实际日志、数据库或凭据；未开启监听、部署、模型调用；所有夹具经 stdin 执行，仅有合成数据与 :memory: SQLite。唯一落盘成果是本报告。

| 项目 | 结论 | 复核严重度 |
|---|---|---|
| B-01 同 tuple 匿名连接共享批准 token | confirmed | P1，需能接入且命中合法待批准窗口与 tuple |
| B-02 空 delta 全量投影与游标复制 | confirmed | P2，已授权同步容量问题，生产容量数字仍是估算 |
| B-03 JSONL 热路径同步整读 | confirmed | P2，算法成本成立，未实测生产延迟/OOM |

## B-01：入口没有补偿挑战所有权的防护

证据链：

- `apps/gateway/src/gateway/transport.ts:21` upgrade 检查 readiness、Origin 和 /ws；`gateway/origin.ts:5` 无 Origin 的 native 请求可通过。`apps/gateway/src/gateway.ts:411` 将连接交给 acceptSocket。
- `gateway/protocol-adapter.ts:484` 为每个连接创建匿名 session；`:527` 检查设备入口 allowlist，`:534` 匿名 pair.request 直接进入处理。`device-ingress.ts:34` 确实允许 pair.request；`:15` TLS 配置仅提供服务器 key/cert/minVersion，无客户端证书所有权绑定。
- `gateway/protocol-adapter.ts:734` 查同 device_id 未决配对；`:738` 比较 tuple，`:750` 把已有 code 绑定当前匿名 session。没有原连接身份、恢复秘密或挑战签名。`:1566` 的实际 sendPairingRequired 同样会把 code 返回另一个匹配者。
- `gateway/identity-http.ts:30` owner 校验、`:44` Feishu 专用入口保护存在；`:45` 生成 token，`:47` 调批准，`:51` notifyApproved。普通设备不属于 Feishu channel 时，后者不是连接所有权证明。
- `modules/identity/application/service.ts:10` 核 target、code 存在/未使用/未过期；`administration.ts:18` 重绑授权并做 profile/consumption 合法性检查。两者没有请求 socket 信息，不能在批准时分辨两个已共享 code 的匿名 session。`adapters/sqlite/identity.ts:68` 保存批准设备，并按 code 更新 approved_at。
- `gateway/protocol-adapter.ts:841` 按 pendingCode 遍历所有开放 socket；`:852` 将同一 token 放入消息。`:1460` 的 sendSocket 授权有效性保护仅针对已认证 session；当前接收者均未认证，不会补救。

独立夹具覆盖：真实 GatewayProtocolAdapter 构造器、acceptSocket、注册的 message listener、handleSocketMessage、handlePairRequest、sendPairingRequired、sendSocket；两个 EventEmitter socket，一个普通、一个加入实际 deviceSockets WeakSet。通过真实 identityHttp POST 批准路由，owner/channel 检查使用计数 stub，administration/持久化为合成 stub，notifyApproved 连接实际广播。未替换任何 token 分发/序列化或 pair 分支。请求只有 type/device_id/label，没有 code 或认证 token；缺省协议是合法旧协议路径。批准 scopes 为 activity:view，target 为合法 web-surface。

命令形态为 PowerShell here-string 管道 `node --import tsx --input-type=module`，退出 0：

```json
{"pending":1,"ownerChecks":1,"channelChecks":1,"normalApproved":"pairing.approved","deviceIngressApproved":"pairing.approved","sameToken":true,"tokenPrinted":false}
```

夹具断言：只创建一个 pending；两个 pair.required code 相等；两个最终消息类型是 pairing.approved，token 相等。所有计时器 finally 关闭。使用真实 issueToken 创建的是内存测试随机值，不是任何已有凭据，未打印。

反证与范围收窄：首次测试照概念使用 target=tab5，被真实 HTTP parseTarget 拒绝（退出1）。`protocol/src/types.ts:138` 实际只允许 web-surface/mac-notification。原稿展示的 target:tab5 是底层广播 mock 数据，不能拿它直接证明完整 HTTP 批准链；本次改用真实有效 target 后依然复现，因此此差异不否定漏洞。正常 owner 批准确实仍然必要；不意味着能绕过 owner、获得 owner 身份或所有 agent 权限。已配对 ID、过期 code、未知高熵 tuple 都会挡住特定尝试。攻击者必须接入网关且匹配待批 tuple，设备入口存在也不等于公网可达。未验证生产网络、真实 TLS 握手或 Tab5 固件部署默认值。

修复建议边界：首次连接拥有挑战，重连须证明独立高熵恢复秘密；不能把已公开的六位 code 当作恢复秘密，因为这里第二个连接已可取到它。批准只交付拥有者通道。简单关闭旧连接或选择最后/最先同 tuple socket 可能造成抢占/拒绝服务，且需要处理批准与断线竞态；必须保留可验证恢复机制。P1 成立于配对信任边界泄露，但不能写成无前提远程接管。

## B-02：用真实 SQLite 仓储反证 no-op prune 的疑问

证据：`modules/sync/application/service.ts:41` 每次 randomUUID + insertCursor；`:54` items 全量 listActivities(true)、投影、排序；`:103` delta 入口；`:114` 即便 changes=[] 也算完整 visible；`:129` 每次再存 known。`adapters/sqlite/sync.ts:18` 游标表只有主键；`:49` prune 只删除到期游标，`:53` 最早活 cursor 继续保留 change log，`:57` 直接 INSERT。`gateway/resources-http.ts:29` 需要 activity:view。仓库搜索 sync_cursors 的其他出现为备份表清理列表，不是请求热路径回收机制。

独立夹具使用 Node 内置 `node:sqlite` DatabaseSync(':memory:')、真实 SqliteSyncRepository 和 ConsistentSync，而非内存模拟 prune。创建四张合成空触发表、1000个随机 UUID activity，预置一个未到期 delta cursor，watermark=0；真实仓储每次 BEGIN/COMMIT；连续100次空 delta 后读取实际 SQLite count/visible_json 字节总量，随后再重放最初 cursor。授权 stub 固定 active/fingerprint、投影返回合成 activity；source/usage 为空。

stdin 执行 `node --import tsx --input-type=module`，退出0：

```json
{"cursors":101,"visibleBytes":4848101,"fullActivityScans":101,"replayOriginalAccepted":true,"prune":["SCAN sync_cursors"]}
```

注意：cursors/visibleBytes 在100次 delta 后统计；fullActivityScans 在额外一次旧 cursor 重放后统计，因此为101。额外重放又生成一个 cursor。EXPLAIN QUERY PLAN 实际报告 SCAN sync_cursors。所有空结果和101行断言通过。真实 prune 没有删除尚未过期的副本，证实原作者 no-op prune 没有伪造核心现象。

防护/边界：TTL 将留存时间限制为七天；limit/MAX_DELTA 限制返回及变更窗口；授权指纹改变触发 reset，均未阻止空轮询复制。可见对象可能因授权减少，不能把所有历史对象都说成传给设备；但 listActivities(true) 仍进入全量扫描和逐项投影。排序额外成本可能高于线性，所以原稿 O(历史对象) 更适合作“至少全量规模”描述。空间随请求数量与 known 集合大小相乘，受保留窗口限制，并非每个有限设备永远不回收。484MB 是特定轮询假设下纯 JSON 十进制估算，未验客户端实际频率、WAL/页数、文件体积和生产响应时间。此处 node:sqlite 验证 SQL 语义，不是生产 better-sqlite3 驱动/事务或性能等价证明。

修复应保留重放与离线合同：空 delta 可以复用/有界续期 cursor，visible 状态共享去重；不要简单删父 cursor。减少投影前仍须正确检测授权/对象敏感度变化。expires 索引减少 prune 查询成本，但单加索引不会消除副本空间。P2 保留。

## B-03：热缓存甚至重复 event_id 也不会绕过整读

证据：`events.ts:103` append 提交后 writeJsonl；`:113` writeJsonl 在判断缓存前必调 discardIncompleteJsonlTail；`:140` tail helper 无条件 readRegularFileBuffer；`private-fs.ts:1010` 安全打开后 `:1015` readFileSync(fd) 读取完整文件。已认证/未认证输入来源与该性能机制无关；正常事件足以触发。`events.ts:41` 的缓存注释只对 ID 扫描优化成立。

独立夹具对实际 events.ts 用 TypeScript transpileModule 转成 CommonJS 并加载进 vm；只替换 private-fs 为内存 Buffer，使用真实 EventJournal.writeJsonl；绕过构造器以避免任何实际路径创建，预热 jsonlIds。分别构造64KiB和1MiB、末字节为换行的合成文件；写 event_id one、two，再重复 two。记录每次 readRegularFileBuffer 请求时的文件长度并断言两次实际 append、三次全量 helper 调用。stdin `node`，退出0：

```json
[{"initialBytes":65536,"readSizes":[65536,65555,65574],"appends":2,"duplicateAlsoReads":true},{"initialBytes":1048576,"readSizes":[1048576,1048595,1048614],"appends":2,"duplicateAlsoReads":true}]
```

结论：完整日志、缓存已热、重复事件都无法跳过 tail 整读。夹具验证调用次数/尺寸随日志线性增长，真实 helper 完整读取由源码另证；不是磁盘基准。没有复现事件循环延迟、真实 Buffer 峰值、OOM或数据丢失。OS 缓存可能缓和磁盘 I/O，不取消同步整文件读取及内存缓冲成本。

修复需保留安全文件打开/身份校验与崩溃恢复：正常尾部只读末字节，损坏尾部有界分块回扫；启动恢复另处理。仅使用 jsonlIds 来跳过完整性校验会改变损坏修复行为，不能作为未经验证的直接修复。P2 保留；O(N²)累计读量需日志持续保留、记录大小近似固定的前提，不宣称任何具体时间必崩溃。

## 未验与结论使用限制

三项机制均被独立重读和合成运行证据确认；没有 rejected 项。本次不证明整个后端安全，也不意味着全量 gate 通过。未启动服务、未做真实网络攻击、TLS握手、实际持久数据库/日志负载、跨平台验收或已有客户端重连回归。B-01 的完整持久化批准只做静态复核，HTTP路由运行中的 administration 为 stub；B-02 使用真实 SQL 但合成授权；B-03 的文件系统是纯内存替身。保留这些边界，不把局部夹具称端到端生产复现。

