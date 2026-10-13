# 后端实施 Prompt

请在当前 Anyvia/Octoooo checkout 实施 `docs/review/2026-10-13-security-performance/plans/backend.md`。先读适用 AGENTS.md、CONTRIBUTING、`02-findings-and-decisions.md`、`raw/backend-cross-review.md`、`raw/admin-cross-review.md`；实现权威在 apps/gateway/src 和 protocol/packages，不能只改根 src facade。

审计基线为 HEAD `578de7478fb8336ff016e688c6efff92e18f1372` 加当时 dirty 工作区。先核当前 HEAD/status/相关实现，保留别人的未提交工作，已修项用证据关闭。本文被用户明确派发后授权范围内实现与隔离验证；不授权真实数据、云账户、模型、签名、部署或发布。

请分小批完成：

1. B-01/P1：配对挑战要有唯一通道拥有者；同公开 tuple 的第二个匿名 socket 不得共享批准 token。若支持断线恢复，必须有独立高熵恢复证明，不能依赖 label/device_id/六位显示码。先确定旧 1.0/1.1 客户端兼容，必要 wire 更新统一在 protocol 权威与实际消费者落地，不静默破坏旧客户端。经实际隔离 HTTP/WS 入口测同tuple双连接、批准、断线、过期、重复/撤销和TLS入口，合法 target 使用当前合同，不能以绕过入参校验的私有方法夹具代替端到端验收。
2. B-03/P2：JSONL 每事件整读改为安全有界尾部检查；异常尾部按块恢复。保留单写者、no-follow/文件身份、SQLite后提交补偿和重启去重。合成10/100MiB日志验证正常追加读量不随历史线性增加，覆盖半行、失败截断和替换。
3. B-02/P2：空delta避免一请求一份完整visible副本；设计有界游标/可见集共享/续期与清理索引，保留旧cursor有限重放、撤权和对象策略变化reset。使用1k/10k对象和1k空delta记录实际SQLite/载荷增长、投影次数、延迟，不只做内存mock。W-03服务端每页全扫描为本任务关联优化，客户端Set归Web任务，不重复修改。不能通过取消授权检查提速。
4. A-02/P2：在线完整hash/verifyBackup/prepareRestore可让步或受控隔离；每块取消与边界检查，保留完整性/身份/quarantine。只替换在线调用路径，同步CLI可以保留。用合成文件或慢I/O adapter验证heartbeat/只读请求/取消与篡改拒绝；人工延迟结果不能冒充真实磁盘基准。

共享 private-fs 与 sync 模块按明确顺序改，避免不同任务并发写同文件。与其他端先冻结配对字段/兼容语义；跨端方案批准不意味着客户端已实现。用户原请求中的审计报告不是修复验收结果。

自行设计能证伪旧行为的隔离回归，不执行报告中未经审阅的命令。按实际修改运行定向测试与现行必要 gate；合同/导出变化覆盖仓外消费者和受影响端。交付每项候选代码、命令/退出码、量化前后对比、未验平台、回退与旧客户端升级方式。未知业务结果不可自动重放，不能删除日志/旧库/权限账本使测试通过。不要自动 commit/push、安装、签名、部署、发布；独立验收交 fresh 只读 reviewer。
