# 不可变资料历史独立增量审查

2026-10-09，审查范围为 W03 history backend/schema、Owner HTTP 与 schema 接线；**不是最终四角度完整 review 或 W03 整体验收**。独立审查者没有修改生产。审查前主线发现的旧写者删除投影仍保留历史正文漏洞由实现者修复，本报告不把它归为自己的新发现。

结论：本次范围未发现额外阻塞缺陷。新增独立回归 `tests/personal-history-review.test.ts` **5/5 通过**，定向 ESLint（含 browser-ui 媒体诊断类型修订）exit0。证据 `test-results/complete-upgrade/20261009T120757214163Z-personal-history-independent/`，sourceChangedDuringCheck=false、artifactChangedDuringCheck=false；该 scoped 指纹不是签名 RC 证明。

## 独立实测

| 用例 | 实际验证 |
|---|---|
| UPGRADE.T02.551 | root→child→grandchild，根与子来源改写、孙确认形成6个历史版本。编辑不能去掉累积derivedFrom。删根清全部6份 envelope，并抑制原/新来源跨空间重新导入；旧子版本不可读取。 |
| UPGRADE.T02.552 | 历史正文先清除后，在删除审计点注入故障。当前投影、历史、source suppression、限制水位、审计、vault和dispatch业务状态整笔回滚；原游标仍合法。移除故障后删除成功，历史游标不可再读。 |
| UPGRADE.T02.553 | history列表与单版读取不变业务快照，SQLite total_changes不增加。篡改HMAC游标的before字段被拒；删除另一记录推进限制水位，使原记录签名分页游标失效。 |
| UPGRADE.T02.554 | admitted已有预算预留，恢复隔离后变unknown；本人仍可显式查看历史。旧permit不能消费、不能重授grant，未知副作用预算不释放。 |
| UPGRADE.T02.555 | 真实Gateway HTTP：source凭据无读取权，owner读取历史返回no-store；错空间404，unsafe integer/非规范revision400；锁定后列表与单版均423。 |

以上使用隔离内存库或 r6Gateway 临时数据，不接日用实例。新增文件在执行前一次性落盘并通知主线冻结，运行后仅更新文档。

## 源码与合同核对

- `personal-vault.ts::put` 仅在事务内追加 `(record_id,revision)` 历史并更新当前投影，同一次加密密文复制，AAD绑定node/owner/kind/id/space/revision；读取旧版还核验payload身份和updatedAt。确认操作新增revision，候选的旧状态不被覆盖。
- `deleteRecordAt` 求累积派生闭包，清每个id全部历史envelope再清当前投影；旧来源记录保持suppressed；出站payload清理仍在同一事务。历史不是context或dispatch的另一路输入。
- `personal-schema.ts` 有持久迁移标记。首次只复制真实当前revision，标migrated_snapshot；first_revision记录可证明的起点。后续缺历史、gap、错误空间/正文/时间、仍有正文的deleted/missing投影拒启动，不默默补造。只读审阅了实现者T02.508/509/511等覆盖，本次未将这些源码阅读冒称自己的迁移实测。
- INSERT-only历史、禁止直接DELETE；允许的UPDATE只为清除envelope/设置erased_at。投影insert/update需匹配历史，erase/remove守卫防旧写者绕过历史清除；守卫的来源/删除意图授权仍依赖应用层，不能承诺防任意本地管理员篡改SQLite。
- history query按record_id/revision keyset有界查询；详情单版解密。游标HMAC绑定node/space/id/vaultGeneration/restrictionSequence/初页上界/下一页边界。附加确认不漂移旧分页，删除/限制/锁定/恢复使旧游标失效。历史可过期但明确historical，不续期或授予权利。
- `personal-routes.ts` 两条GET已登记，`personal-http.ts` 显式分支处理（不落context默认分支），入口先context.owner；`owner-contracts.ts` / `owner-schema-runtime.ts` 注册，`docs/api-entrypoints.json`列出对应生产入口。
- 两份合同源与生产镜像hash相同：history `6f4a72e724b7cdb5f19a055ef9178ae7a46e8506e72ad285b8976e4e7413b80b`；version `0233d4f47bea2a8a7a441e72989f0d6c47ea2451178a1ef0d50afb930651ac2b`。字段限制含bounded entries、安全整数revision、historical=true，拒额外response字段。

## 保持未完成的范围

历史正文仍可能存在于旧备份/WAL或外部已经披露的副本，清当前envelope不能冒称这些副本已经密码学擦除。当前恢复隔离测试不证明云后端限制日志新鲜度、所有备份副本删除、真实迁移/回退、10万条性能、密钥轮换或真实设备体验已通过。

本次没有新增历史导出格式，也没有把现有最新记录JSON导出称为完整版本往返；没有增加“恢复历史为当前权利”的操作。历史UI由其他实现与审查者负责，不用本次Owner HTTP通过替代三引擎/移动/无障碍证据。最终全仓回归及候选验收仍由主线汇总准确结果。
