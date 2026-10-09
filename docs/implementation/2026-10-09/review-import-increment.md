# PersonalImport 独立增量 review

2026-10-09 19:17 +08:00。范围仅为 PersonalImport 解析、事务、删除抑制、来源拓扑和 preview/commit 边界；**不是最终四路 review 或完整导入/移动端验收**。只读生产实现，新增独立测试 `tests/personal-import-review.test.ts`；无生产代码、共享依赖或日用数据修改。

本轮未发现可复现的新增阻塞安全缺陷。新增六项测试均通过，全部使用 SQLite `:memory:` 和合成来源，验证结果如下：

| 用例 | 实际结果 |
|---|---|
| UPGRADE.T02.351 JSON 自称 owner + confirmed | 导入强制变 external_agent/candidate；不进入上下文、不创建 dispatch |
| UPGRADE.T02.352 preview 后本人新增冲突偏好 | commit 重新检查，实际返回 conflicted；上下文只含新确认的本人偏好 |
| UPGRADE.T02.353 派生记录猜测目标库已有 ID | 批次图外引用 rejected；commit 被拒；资料/source/audit 无残留 |
| UPGRADE.T02.354 同根来源已存在另一空间 | 不返回跨空间 duplicate recordId；目标空间不新增、不泄露来源记录，commit 原子拒绝 |
| UPGRADE.T02.355 删除后改写导出内部 ID 再导入 | 根来源 namespace/event tombstone 仍生效；改图 ID 不使旧根和派生复活，无暂存残留 |
| UPGRADE.T02.356 preview 后删除目标祖先 | restriction/epoch 变化使旧绑定失效；迟到 commit 拒绝且无派生写入 |

证据：`test-results/complete-upgrade/20261009T111717009782Z-import-independent-review-v2/`，6/6、exit0，sourceChangedDuringCheck=false、artifactChangedDuringCheck=false。定向 ESLint exit0。这些断言直接操作实际 Vault/Import/SQLite 代码，不是模拟 importer。

## 已核实的边界

- JSON 严格白名单与大小/条数限制先解析，拒绝 grants/recovery 等额外字段；旧用途与用户所选用途取交集。文件声明的 actor/state 不自动变为可信本人输入。
- `PersonalImport` 构造时要求 Vault 的同一个 Database 实例；prepare 在事务中执行后主动回滚，commit 重新解析并使用事务完成实际写入。现有测试注入后项 audit 失败；本轮另外验证来源错误、跨空间和删除竞态不会保留部分 writes。
- JSON 派生关系只能指向本次导入批次中映射后的节点，不接受传入目标库 ID 直接拼接。重复来源比较包括正文、用途、源修订和重映射后的派生链。
- commit 校验输入 digest、node、vaultGeneration、authorityEpoch、restrictionSequence；内容/目标/用途/锁代次/删除限制变化拒绝旧提交。它不是服务端保存的不可变呈现 challenge，也不授予外部行动权。

## 预览一致性的准确解释

binding 固定的是输入与权限/限制代次，不冻结逐项分类或创建计数。新增记录/候选确认未必提升 authorityEpoch，因此同一个 preview 的候选可能在 commit 时变成 conflicted/duplicate；跨临界过期也可能变 expired_skipped。实施者确认此设计，测试已核实其为安全降级：不自动确认、不扩权、不覆盖本人事实，返回实际 commit report。

前端必须用 commit 实际报告替换 preview 结果，不能沿用旧计数宣称成功；若将来产品需要“批准所见逐项结果”的严格合同，则应新增资料/呈现代次与服务端结果绑定。本轮没有将这种更强的新合同强加给当前仅导入候选的 API，也没有把允许重算误报为越权。

## 初次失败及校正记录

初轮 `20261009T111615242073Z-import-independent-review` 为1通过/4失败，保留原证据：三项把业务拒绝错误地预期为 prepare 抛异常，实际新 API 已改为返回 `state=rejected` 逐项报告；修正为同时检查 rejected、commit拒绝和数据库不变。一项最初要求并发新增资料必须让 preview 失效；核对实际 binding 合同后改为验证 commit 重新分类且冲突资料绝不进入上下文。没有为通过而放宽数据安全或事务断言。

## 本轮未证明

这些 JSON 来源 ID 是不受信导入材料的声明，不是外部平台签名来源认证；候选确认仍需明确本人操作。纯文本内容恶意指令的下游模型处理、真实浏览器文件导入 UI、跨设备同步、附件、大库性能、真实备份与无损全部历史往返均不由本次六项测试证明。对应范围保留原台账状态。
