# backend 性能优化实施 prompt

先读 C:/WorkSpace/AGENTS.md、仓库规则、docs/review/2026-10-13-security-performance/performance-followup/README.md、02-standard-optimizations.md、03-measurement-and-guardrails.md，以及对应原稿和cross裁决。原有安全/性能方案仍有效；本prompt是补充，不能把审计发现视为已经修复。

在独立候选中核对dirty状态、HEAD、workspace包realpath及实际process.version。本轮发现contracts/client junction跨checkout、真实Node24与profile横幅22不符；不要擅自重装现有工作区依赖或覆盖别人修改。先固定正确候选再测。仅在执行本prompt获得实施授权后修改对应代码；不部署、不调用真实账户/Agent、不读私有日志。以合成数据建立前后对照，记录操作计数、时间/内存及测试边界。保留授权、幂等、取消、文件完整性及离线安全合同，不用删验证或扩大缓存范围换性能。

先实施PB-01：不存在/空/过期/无锁Devin候选时零进程枚举，多root共享一次快照，保留失败时PID探测语义。PB-03给token日志做有界文件身份/mtime/size摘要缓存，未变二轮读取0，时间窗口照常推进；追加/替换/截断/轮转/坏压缩均验，不把不完整扫描当完整usage。

PB-02与旧B-02/W-03/M-04协作，但服务端独立验：快照每页重复全JSON及全对象授权查询改为有一致性保证的授权revision/变更水位及有界页面；不能只检查本页。100/1000/10000活动固定50分页计数，和撤权/父设备/敏感级别/source变化/TTL/重放事务测一起通过。旧空delta游标存储、过期索引和JSONL尾读另分可review提交，不能因本批新增就遗漏。

PF-F2是后端静态HTTP入口责任：全局当前no-store，只对公开hash JS/CSS覆盖缓存；预压缩br/gzip协商、Vary/ETag/304、HTML/SW重验证、避免热请求同步整读。私有API/附件策略不改。500ms队列索引先EXPLAIN和容量测，没证据不批量加索引。
