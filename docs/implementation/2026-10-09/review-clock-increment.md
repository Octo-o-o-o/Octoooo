# 持久 expiry clock 独立增量审查

这是 W03 局部独立审查，不是最终四路 review 或完整验收。审查范围为 vault/schema/dispatch/import 与 vault port；审查者仅新增独立测试和本文，不改生产。

最新状态：实现者修复后，独立 **8/8 tests passed**，定向 ESLint exit 0；证据 `test-results/complete-upgrade/20261009T114946384296Z-personal-clock-independent-fixed/`，source/artifact 均未变。CLOCK-01/02 在本次局部范围已独立复验关闭。下文保留原失败事实与证据，不用修复后的通过覆盖历史失败。

## CLOCK-01：旧库迁移忽略已持久化的时间下界（已修复并复验）

`migratePersonalSchema` 将新增 personal_vault_clock 初始化为 0，即使旧库 personal_dispatch_clock 已保存更高且有效的 high_water。墙钟回拨时，先前到期的 confirmed 内容可重新进入 contextPreview。此问题与无法恢复旧版从未持久化的只读历史不同：这里的时间证据确实已落库。

独立攻击回归 UPGRADE.T02.454：保存 validUntil=T+1000 的记录；失败的 dispatch 操作在 T+2000 持久化 dispatch clock；模拟旧库无 vault_clock 后以 T+500 迁移、解锁。修复前预期 context 为空，实际返回旧记录。修复后原断言通过。

修复读取 vault/dispatch 共同高水位；迁移还继承现有 objects/audit/restrictions/dispatch 有效持久时间。元数据非整数、负值或超过安全整数拒绝，不以 SQL MAX 掩盖异常。完全没有持久化的旧只读观察依然无法重建，此限制未虚假关闭。

原失败证据 `test-results/complete-upgrade/20261009T114008781780Z-personal-clock-legacy-floor/`：4 pass / 1 fail，source/artifact 均未变。原攻击回归保留在 `tests/personal-clock-review.test.ts`，修复未跳过它。

## 已验证的边界

- T02.451：保存过程审计触发器失败导致业务回滚，high_water 保留；后续回拨不能读回过期资料或新增资料。
- T02.452：导入 preview 的试写整体回滚，不保留内容；有效时间仅采样一次且观察值保留。
- T05.251：已观察未来时间后，读取在查询校验阶段失败，回拨仍不能新建空范围 grant。
- T02.453：clock 数据损坏时拒绝读取和新增，密文记录不变。
- 四项独立测试及定向 ESLint 均通过；证据 `20261009T113939257470Z-personal-clock-independent-v2`。更早 `113911083446Z-personal-clock-independent` 是测试 oracle 错误：不存在空间在观察时间之前即被拒绝，不能声称发生了未来观察；改用观察后的查询验证失败，未改生产。

源码同时核对既有 provider 测试：真实 close/reopen、初始化审计失败、不保留 key/partial vault、锁态记录读取不观察时间、关闭数据库后的 dispose、未知外层事务拒绝。未把阅读这些测试等同独立再次执行全部测试。

## CLOCK-02：出站第二次观察的未来时间未纳入资料库下界（已修复并复验）

vault 嵌套记录操作复用 operationClock，preview 仅一次采样。但 dispatch 公共入口另调用 dispatch.now，import.commit 另调用 import.now，即同一服务操作两个墙钟观察。

T02.455 实证当前 schema 同样可复活过期内容：dispatch 入口 vault 时间为 T；dispatch 独立观察 T+2000 并持久化，随后因意图不存在而失败。墙钟回拨 T+500 后，vault 高水位仍为 T，因此 expiry=T+1000 的资料重新进入 context。测试用两个注入 clock 模拟两次 OS 采样间前跳，未篡改 clock 表。出站 validate 自身有第二时间 expiry 检查，本次证明的是资料库读上下文复活，不夸大为外部 payload 已释放。

证据 `20261009T114131739224Z-personal-clock-two-observations`：4 pass / 2 fail，source/artifact 未变；两个失败为 CLOCK-01/02。已向主线和实现者反馈，建议统一持久时间下界，不能只补旧库迁移。

修复后 dispatch/import 的 service clock 在 vault 边界一次采样并共享 wall/effective，读取两张 clock 的共同 floor，独立提交后才进入业务事务。T02.455 通过（测试允许完全消除第二采样，也允许保留观察但不遗忘；当前生产采用单次服务clock观察）。新增 T02.456 独立计数，import.commit 与失败 dispatch 操作各调用 clock 一次。

## 纯收紧操作与回滚再验证

新增 T05.252：已 admitted 的意图占用预算，未来只读观察后回拨；本地 cancel 能转 unknown。再注入 revoke 审计失败，authorityEpoch/授权业务事务回滚，预算和时间高水位保留；移除故障后 revoke 成功且提升epoch，未知副作用的预算仍不释放，旧 permit 不能消费。与上述原6项一起8/8通过。

本次独立测试未重复所有真实磁盘 close/reopen 与平台全门禁；后续全仓回归仍需绑定最终源码/制品证据。不可变历史设计是另一个尚未实施的工作项，不能因clock修复标为W03整体完成。
