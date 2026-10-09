# Obligation / closure / Owner identity 增量独立审查

2026-10-10，baseline_inventory。这是 W04 当前增量审查，不是最终四路整体验收。范围为 SQLite Obligation、Case closure、Owner identity、HTTP 认证/取消、持久对象登记与恢复隔离。依据 baseline/09 §C、F、G、H；不以本地 Owner 判断冒充任何外部 provider 执行成功。

## 首轮已复现（原始红证据保留）

| 编号 | 严重性 | 实证与影响 | 修复约束 |
|---|---|---|---|
| OBL-01 / T03.470 | 高 | 独立 SQLite 第二连接在 prepareClosure 后清空已解决责任的 current envelope，原凭据仍成功关闭 Case。personal_obligation_state 仅由 projection INSERT/UPDATE 推进，正文损坏不改变 witness 绑定水位。 | 相关正文、历史引用与身份变化必须使旧扫描结果失效；不能仅增加一次最终状态字段读取，也不能同步重扫全部责任阻塞事件循环。 |
| OBL-02 / T03.471 | 高 | 旧写者先设 erased=1，正常 Case.delete 成功，却遗留 current 与两版历史的非空密文。擦除枚举依赖 erased=0，children guard 也未覆盖这部分正文。 | 先擦所有 current/history envelope 再允许 tombstone；处理旧库已有异常，不能让新守卫仅保护未来写入。不得将历史引用删除当正文删除。 |
| OBL-03 / T03.472 | 中 | 第二连接删除 version 1 引用后，已有 history cursor 静默返回空页。历史引用表没有相应不可变守卫/水位，历史被截断而无 gap 或失效提示。 | 阻止历史删改或推进读取水位并验证完整性；合法整 Case 删除仍可原子擦除。旧库不凭空补造缺失版本。 |

测试在任务专用临时 SQLite 中运行，两连接共享真实文件；未移除生产 trigger，未绕过加密构造伪造业务内容。T03.471/472 接受生产守卫直接拒绝旧写者动作；若允许写入，则要求后续删除/分页保持安全。

原始红证据保留：

- `test-results/complete-upgrade/20261009T162629018706Z-obligations-independent-red`：3/3 失败，source/artifact 均稳定。
- `test-results/complete-upgrade/20261009T162719238977Z-obligations-independent-six`：3 失败 / 3 通过，source/artifact 均稳定。指纹及 command/exit/log hash 在各目录 result.json；本次不是签名 RC。

## 已独立通过的边界

- T03.473：结项审计故障时 witness 消费、acceptance decision 与 Case 更新同事务回滚；移除故障后原凭据恰好成功一次；外部状态仍 unknown。
- T03.474：凭据不能用于另一个 Case；锁态拒绝；实际 quarantinePersonalWork 令旧凭据 consumed=1，不把 Case 改成完成。
- T03.475：get/list/history/version 读取不改变责任投影、历史、业务 audit 和 Case 密文对象。该断言不宣称 SQLite 整文件零写入。

## 代码核对与有限结论

Owner HTTP 先认证再读 body；写入接受严格 expected 节点/epoch/generation/restriction 绑定。Owner identity 使用已认证 vault status 中持久 owner_id（当前固定 owner）与 nodeId 组合，不由 token hash 派生，不能把字面 owner 当跨节点全局个人身份。既有 identity 测试覆盖 token 更换/重启与 owner_id 损坏锁定；本轮未重跑该文件。

prepareClosure 最多两项并发（WeakMap 以 vault 为键跨 route 实例共享），每批 32 项/约 8ms，单次 30s；复制输入，逐项核验未结责任和明确例外。HTTP 监听请求中断与未完成 response close，finally 解注册；既有真实 Node/Fastify 断连测试不由此次服务层测试替代。凭据 HMAC 绑定完整结项输入，数据库 IMMEDIATE 事务完成消费；恢复对象登记将 witness quarantine，责任/历史/验收保留。

这些边界不能弥补上表三项失效。当前 Owner 报告 source verification 为 unverified，resolve 是 Owner judgement；真实外部来源、主持交接及 provider 完整性缺口不在本次证据中被关闭。restore 测试只直接调用真实隔离函数，不等于新做完整备份恢复归档测试。迁移对旧库缺损历史的识别还需随修复补证。

## 修复复核与新增 legacy 反例

主线新增责任正文 INSERT/UPDATE/DELETE 与历史引用变更水位、首次升级水位推进、缺版本 count/min/max 校验，并去除删除枚举的 erased=0 筛选。独立再次运行原 470–475 均通过；此前红证据不覆盖或删除。T03.477 重建上一版 trigger 覆盖范围，实际准备凭据，第二连接破坏正文后调用生产 migratePersonalSchema：水位推进，旧凭据被拒，Case 仍 open。该迁移测试不等于所有历史发行升级已验。

新增 OBL-04 / T03.476（高）：旧写者已删除历史引用时，history 正确报缺版本，但 Case.delete 仍成功且遗留原历史密文。删除枚举与 guard 均依赖已丢失的引用，不能保护这条 legacy 路径。需按已知责任 ID 的固定对象命名补枚举并逐个 AEAD 身份核验，或明确拒绝不完整删除，不能成功声明擦净。

证据 `20261009T163154346008Z-obligations-orphan-migration-review`：8 项 7 通过 / 1 失败（仅 T03.476），source/artifact 均稳定。已交主线修复，等待保留原 oracle 复跑。专属独立测试现在覆盖 T03.470–477；不使用外部 provider 假成功。

主线补固定对象命名范围扫描后，T03.476 原 oracle 已绿。随后根据主线审查新增 OBL-05 / T03.478：未结责任被旧写者设 erased=1 后，以最新 sequence 重新 prepareClosure，仍生成 checked=0/batches=0 凭据。它与旧凭据未失效不同：这是新扫描误把被隐藏的责任当不存在。证据 `20261009T163358155366Z-obligations-hidden-responsibility-red`：9 项 8 通过 / 1 失败，仅 T03.478；source/artifact 均稳定。主线拟对 live Case 中 erased 责任拒绝读取/结项，而正常整 Case 删除继续清理全部密文。待修复后独立复验，原始红证据保留。

## 本增量最终复核

已独立只读核对正式修复：watermark 在 live Case 下拒绝 erased 责任；删除从已知责任 ID 枚举 current/固定历史对象并验证 AEAD Case 身份，允许已擦空 tombstone；新增 `(space_id,case_id,erased,id)` 索引支持每次水位检查。原独立 470–478 oracle 未削弱。

主线最终证据 `20261009T163650137524Z-obligations-hidden-index-regression`：4 文件 24 项全部通过，含独立 9 项与 10000 责任 / 20000 AEAD 版本规模用例；source/artifact 稳定。规模准备 4336.832ms、450 批，事件循环最大间隔 23.7465ms，结束 RSS 243421184 bytes（结束值不是进程峰值）。本代理按协调未重复启动同一规模负载；结果来源为主线原始证据，代码复核独立完成。

无 covering 索引的前轮 `20261009T163431497842Z` 保留真实 23 通过 / 1 超时失败，以及并行 UI 源变化标志，不以最终结果覆盖。五项已复现缺陷在当前增量原 oracle 下关闭；浏览器、真实 provider、跨平台/旧发行升级和最终产品验收不由本报告宣称通过。
