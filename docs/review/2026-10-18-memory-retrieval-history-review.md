# 历史样本离线探针审查入口

2026-10-18。本轮对象为[历史样本续作](../implementation/2026-10-18-memory-retrieval-history.md)中的离线模块和合成测试，产品运行时未接入，P1真实收益/成本门槛未过，整体INCOMPLETE。

非作者 fresh 只读 reviewer `/root/memory_history_probe_review` 审阅固定公开副本，核对7文件SHA，首次提出两项真实边界问题。主持新增用例实际复现旧代码2失败/7通过，修复后两文件14项通过；原reviewer已复核并确认两项关闭，无修复引入的新实质问题，整体仍INCOMPLETE。

| 发现 | 处置与证据 |
| --- | --- |
| P2：B2先按score/id截40，再按score/recent重排，41条同分时丢最新记录 | SQLite在LIMIT前即按最终score/updated/id排序，updated为UNINDEXED；新增41条同分反例，原失败及修后通过均保留 |
| P3：预算1–25字节被接受，空封装已26字节 | 按实际空封装字节数设置最低预算，新增1/25拒绝与26恰好容纳测试 |
| 首次完整gate类型失败 | `maxBytes`增加number注解，保留原失败；不改运行预算或算法阈值 |

最终受审离线模块SHA256 `c3bac632cefda8bbca2ae4185ea2fb662e5b140b5e2098c372bc76cca6e3779f`；测试SHA256 `45cbd052a3c4165369dccea373229561984ae364f5c282ac2cc713a503c31517`。固定公开对象位于本轮仓外 `public-review-candidate/review-fixes/`；两份完整原稿为 `independent-review-r1.md`、`independent-review-r2.md`。

主持在修复后的同一候选重新运行完整 `pnpm gate`，exit0，2568通过/59跳过，日志 `repo-gate-reviewed.log`。这是本候选作者门禁，不冒充reviewer重新执行或P1 GREEN。此前2566通过仅对应修复前候选，首次类型失败和两反例失败未覆盖。

隐私与覆盖限制：私人原查询、来源正文/refs和密钥未发给reviewer，审阅仅限代码、合成测试、匿名聚合和公开合同。reviewer没有核私人来源真实性、加密读取器/复核页生命周期、全仓引用或实际日用数据；没有执行测试、联网或写文件。主持另有真实SQLite基线重放、加密材料和本地复核页QA，不能折算成这些范围的独立通过。

本人标签、无答案与gold/pooled口径、新未看来源家族、完整编译/token预算、资源和真实收益，以及P1产品链/SLO/14天20次日用仍未验。独立复核只关闭本轮两项代码问题，不触发P1或采用GO。
