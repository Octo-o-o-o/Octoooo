# W02/W04 出站事务底座

状态：`implemented_unverified`。本实现是持久化出站许可与预算底座，尚无真实 connector worker、远端认证 permit 通道或真实源端回执验收，因此 W02/W04 整包不能标 `passed`。不提供任何绕过原生批准、sandbox 或平台限制的路径。

## 代码与装配

- `apps/gateway/src/adapters/sqlite/personal-dispatch.ts`：`PersonalDispatch` 服务、effect digest、删除传播 helper。
- `tests/personal-dispatch.test.ts`：22 个用户结果/故障边界测试。
- 复用 `personal_objects` 的 AEAD 对象：`dispatch_grant`、`dispatch_budget`、`dispatch`；`personal_dispatches` 存无正文状态与引用；新增 `personal_dispatch_clock` 仅保存时间高水位，已登记恢复对象清单。不新增明文正文表。
- 主线已将服务装配到 Gateway 并接 owner 配置/入队/查看 API；本文件不为未检查的主线 HTTP 测试背书。HTTP 明示 `executionConnected:false`，没有直接暴露 admit/consume/reconcile。
- `PersonalVault.deleteRecord` 在原删除事务调用 `redactPersonalDispatchRecords`；vault 对服务对象的读写维持锁态检查、AEAD 和 revision CAS。

## 事务与状态合同

`createGrant` 由已认证本人调用，绑定 host、connection、session、nativeRequestId、资料空间/用途/ID、确切 effect digest、期限及次数/费用上限。费用以明确的 `costUnit` 和整数微单位保存。授权创建不等于设备/connector 身份认证，也不是原生批准回执。

`enqueue` 在一个 SQLite immediate 事务写入加密意图、pending 状态与审计。对同 dispatch ID 的相同规范化内容返回已有状态，内容不同拒绝；状态为 unknown/failed/cancelled 时不会重新排队。过期后的原请求仍可幂等读取状态，新请求必须通过期限检查。正文最多 64 KiB。

`admit` 是撤销竞态的线性化点：同一同步事务重新验证 vault 解锁、非恢复隔离、epoch/generation/restriction 水位、grant revision/状态/期限、宿主与原生请求、效果摘要、资料的当前 revision/用途/确认状态，并原子预留次数和最大费用、写 admitted 与审计。授权的 recordIds 与意图的 recordRevisions 键集合必须精确一致，省略任何授权资料或插入额外资料均拒绝。两 worker 竞争同一授权最后一次额度只一个成功。已存在的 admitted 或 unknown 永不重新签发 permit。

短效 permit 使用 256 位随机 bearer 值，数据库加密对象只保存其摘要。最长30秒并受授权/意图期限限制。`consumePermit` 只向绑定且已认证的 host/connection 交付一次正文，使用时再次检查撤销/锁态代次和参数绑定。事务完成后宿主立即在事务外调用原生接口；该最后一段网络接线本轮未实现。已经交付正文后撤销不能保证源端未执行，必须按在途处理。

`markUnknown`、重启隔离和 permit 失效均保留预算。没有 lease 到期重排逻辑。`cancel(id, expectedRevision)` 采用 CAS：pending→cancelled；admitted→unknown，明确不承诺原任务已停止。`reconcile` 仅可被可信 connector 核对器调用；超时、取消请求或本地错误不得被转换为 not_executed。确认的重复同一回执幂等，不同回执冲突保留人工核对。只有可证明未执行才释放调用额度；实际完成/失败结算真实成本。真实成本超过预留时仍如实入账并阻止后续超额度 admission，不虚构供应商绝对账单上限。

删除来源会擦除所有引用该资料的 dispatch 正文，包括已取消/未知/已完成对象；同时核对意图版本集合和加密授权 recordIds，兼容旧版遗漏版本引用的记录。pending 取消，admitted 转 unknown，旧 permit 失效。binding/digest/reservation/receipt 保留用于核对。正文擦除不代表外部源端遗忘，也不代表历史 SQLite 页或离线备份已经安全擦除。删除和出站正文擦除同事务，审计失败会整体回滚。

恢复隔离阻止创建行动授权与 admission；正常重启将 admitted 转 unknown。预算保留在加密对象内，不能通过重启释放。时间高水位在每次有副作用服务操作前独立 immediate 事务提交，后续过期、认证、审计或业务失败不回滚此水位。服务拒绝外层事务包裹，以免调用者回滚时间观察；删除 helper 仍在源删除事务内执行。真实 SQLite 关闭/重新打开后仍拒绝较低时间，直到可信时间追上高水位。恢复旧归档的时间新鲜度仍依赖隔离与外部可信限制 checkpoint，不能声称单靠归档自己的时间可证明最新。

## 必须保留的未完成边界

1. 任意 JSON 意图队列本身不是完整 processing/disclosure grant。当前已强制授权资料集合与意图版本集合完全一致，空/部分集合不能绕过。自动整理与编译上下文仍须由可信 context compiler 完成，并与分别授予的 processing/disclosure 权限对接；未接 compiler 前不将此能力宣传为完整自动资料披露授权。
2. `hostId`/`connectionId` 参数必须来自认证 transport 主体；不能从未认证正文自报。permit 尚无远程 TLS/OAuth/host key 包装。真正远端 worker、原生幂等/对账和 coverage-gap 策略尚未接线。
3. 原生批准还必须绑定 immutable presentation、request revision、可选项、device challenge、加强认证和原生政策。此服务不替代 W05 人类决定合同，也没有代表自动批准功能。
4. 当前预算粒度为授权，尚未实现账户/供应商/订阅池跨设备去重、持久恢复限制日志新鲜度、历史归档擦除与备份后端验证。实际 provider 不能给出费用严格上限时，只能诚实显示风险估算及约束。
5. pending metadata 列表与服务操作已可由 worker 使用，但真实 host、源端 ACK 及故障恢复未验收。不得把内存数据库契约测试标为 provider conformance。

## 验证证据

2026-10-09 19:10:50 +08:00，明确 Node `v22.23.2` 执行：

```powershell
& 'C:/Users/satan/AppData/Roaming/fnm/node-versions/v22.23.2/installation/node.exe' node_modules/vitest/vitest.mjs run --project node tests/personal-dispatch.test.ts tests/personal-vault.test.ts --maxWorkers=1
```

结果：2 files / 32 tests pass，其中 dispatch 22、vault 10。覆盖：同ID幂等/冲突/过期；最后额度竞争；审计故障回滚；撤销在 admission 前后；锁定；资料删除/版本变化/空或部分集合；错 host/token/重复permit；ACK丢失；重启；恢复隔离；持久时钟高水位与失败尝试；成本超预留；正文擦除/失败回滚/旧记录遗漏引用；取消CAS；非JSON稀疏数组与隐藏回执字段拒绝。使用真实 better-sqlite3 与 AEAD，包含临时磁盘 SQLite 关闭/重开验证；无真实外部效果。

定向 ESLint 对两个新 TS 文件通过。此前并行 UI 测试的 TS2722 已消除，本轮 `pnpm exec tsc --noEmit` 退出码0。候选 SHA、运行制品 hash 和最终统一回归仍待主线冻结，不能沿用本测试结果认证重新打包后的制品。
