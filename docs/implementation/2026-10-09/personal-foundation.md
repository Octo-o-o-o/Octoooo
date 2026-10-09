# 个人资料底座：实现与剩余边界

2026-10-09；W01/W03/W06 进行中，不是工作包完成或最终验收。

生产路径：Gateway → composeServices → PersonalVault → 同一个 Store SQLite；HTTP 经现有 Fastify 注册、Origin 校验、Owner bearer、限长 JSON、no-store 返回。旧设备 QueryGrant、source token 均不扩权。React Owner 的个人资料入口使用现有 OwnerClient 与 AJV 响应合同。根 src 兼容层未另造实现。

初始资料库采用用户选择的恢复口令，经固定 scrypt 参数派生包装密钥，随机 vault key 包装每个对象的随机数据密钥；AES-256-GCM AAD 绑定节点/owner/对象类型/ID/空间/修订。正文、来源、用途、空间名称在加密对象内，数据库明示对象ID、类型、状态、空间ID、修订和时间。根密钥仅存加密包装，不用 Owner bearer 派生加密密钥。口令错误不会撤销独立的 Owner 会话。服务重启回到锁定。

当前可操作：创建/解锁/锁定、默认统一空间及新空间、资料创建/编辑/搜索、事实/偏好/方向/观察/情境/事项要求、候选确认、冲突拒绝、CAS、来源根删除抑制和派生链删除、按用途的 Owner 预览、可读 JSON 导出。明确输入与候选分开；短期情境到期不覆盖长期偏好。导出不是备份，也不包含恢复保障。

DELETE 以 root namespace/event 的 keyed digest 抑制旧来源的所有版本及跨空间重导入；本人再次明确输入需新 event ID。此策略保守抑制同源，不承诺任意相似文字的语义遗忘。已披露源端不被标为已删除。修改/删除推进限制水位和 epoch，未发意图失效；已 admitted 的结果仍需对账。

新增表列于 `personal-schema.ts` 的 personalObjects。恢复流程已调用 quarantinePersonalWork：新 epoch/generation、隔离标记、旧 pending/admitted 转 unknown；恢复后允许解锁查看，不自动恢复出站权限。此接线尚不等于全库持久对象登记/全后端恢复完成。

## 测试与审查

`tests/personal-vault.test.ts`、`personal-vault-gateway.test.ts` 的 10 项测试通过；加上旧 Owner 响应合同 5 项，记录在 evidence-index。覆盖真实 HTTP 装配、source 越权、锁定、重启、密文/AAD 篡改、跨空间、两候选并发确认、旧版本删除重放、晚到派生、事务审计失败回滚和异步初始化取消。

独立审查找到并修复：确认时重算冲突；删除抑制整个源事件；旧异步初始化不能清空新代次。保留第一次扩展回归失败（源码 AJV 加载表遗漏新合同），修复后复跑 15 项通过，不覆盖失败证据。

## 尚未完成，不能据此结项

- OS Keychain/DPAPI/Secret Service 自动解锁、分阶段轮换、受限常在线、恢复密钥生命周期及完整备份。
- 10 万记录索引与容量/延迟预算、分页检索、Markdown/TXT/对话导入、候选去重/过期治理与完整冲突合并体验。
- 本人身份强化、设备个人资料 grants、处理/披露双授权、MCP 与真实外部接入、事件同步及移动原生资料入口。
- 旧域明文字段迁移、全表 CI 注册、限制日志独立复制、最新删除水位验证、强删除所有管理副本。
- Case/mandate/human requests/decision challenge 与原生批准消费、来源原事件更完整的可信身份接线。

当前 Owner 上下文预览不产生外部披露许可。Anyvia 未因资料页面上线就具备通用问答 Agent。所有后续范围保留在需求矩阵。

## 后续增量记录

已接入 `PersonalImport` 与实际 Owner 文件选择/预览/提交：TXT/Markdown 单条64KiB、Anyvia可读JSON内容1MiB/100条，纯预览事务回滚，正式导入只产生候选或冲突，重复来源不新增，旧来源删除水位不被改ID绕过。过期历史明确跳过，无损历史往返仍未完成。HTTP在Owner验证之后给予足够JSON编码上限，解析仍执行实际内容限制；不扩大设备/source入口。详见personal-import.md。

编辑现在保留原派生删除链并拒绝环；Owner新建资料采用稳定草稿来源ID，HTTP同来源同内容返回原对象，异内容409。真实浏览器测试让POST成功后丢弃响应，再次点击保存仍只有一条。Owner页面同时展示连接节点地址/ID并提前说明未保存草稿在切后台时清除。

全仓回归还发现并修复初始化rollback已关闭SQLite后dispose再次访问数据库：已关闭时仍擦除密钥并终止旧KDF，退出先断开服务引用。原有4项启动失败回归已通过。架构门禁检出Vault/Dispatch依赖环，已改为modules/personal/ports/vault.ts明确接口，没有降低边界检查。

19:27的pnpm gate通过，112文件1401pass/2平台skip；后续有效期时钟保护属于新增量，需另行回归。完整W03及全产品范围依然未结项。
