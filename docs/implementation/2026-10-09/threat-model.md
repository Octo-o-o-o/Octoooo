# Anyvia 升级威胁模型（W01 初稿，未验收）

权威域是用户可控的单写者节点。边界包括 owner/受限设备、connector-host、provider/原生线程、辅助模型、MCP client、备份服务、浏览器和原生通知。未知文档与模型输出不成为 owner 授权；活动/已读不成为业务批准。当前文档描述需要实施并检验的控制，没有声称现有系统已满足。

| 攻击路径 | 资产 / 关键边界 | 必须落实的防护与失败行为 | 关联 SEC / 可执行用例目标 |
|---|---|---|---|
| 恶意文档 → 候选 → 模型 → 越权出站 | 私人资料、Grant、Mandate、外部动作 | 根来源/taint；候选不自动确认为事实；processorReadGrant 与 recipientDisclosureGrant 分开；确定性效果校验、最终 admission、硬限制不可被 token 裁剪 | SEC-01/02/03/06；UPGRADE.T01.001、UPGRADE.T03.001、UPGRADE.T02.001 |
| 被盗手机 / XSS 卡片 → 调包批准 | 冻结呈现、原生 request、owner 身份 | 服务端 presentation/challenge 绑定确切参数与效果、owner/设备/会话、epoch/revision/expiry；一次消费；高影响加强认证绑定本次操作；原端取消立即使旧卡失效 | SEC-04/05/08；UPGRADE.T04.001、UPGRADE.T10.001 |
| 旧备份 → 旧授权 / 已删除内容 → 自动代表 | 删除/限制日志、历史 grants、outbox | 数据与限制水位独立验证；隔离恢复、新 epoch；逐连接/委托重新授权；不恢复旧副作用；旧实例撤销能力单列，未知保持未知 | SEC-09/10；UPGRADE.T11.001、UPGRADE.T12.001 |
| 被盗 connector → 跨 Case/空间读取 | host key、token audience、scope、session binding | stdio 也有受限主体；MCP metadata 不作身份；精确 host/instance/session、固定 endpoint/workspace、TLS/SSRF/DNS 重绑定防护；撤销关闭长连接/refresh/push/dispatch | SEC-02/05/06；UPGRADE.T01.002、UPGRADE.T10.002 |
| 云端归档被复制 → 离线解密 / 合法旧 manifest 回滚 | 加密正文、对象密钥、恢复包、配置和 checkpoint | 标准 AEAD/AAD/唯一 nonce；恢复密钥独立保护；key/config/object/restriction GC pin；manifest 完整性不冒称新鲜度；云版本/回收站限制明确 | SEC-07/09/10；UPGRADE.T11.002、UPGRADE.T11.003 |
| 两 worker/两 host 抢最后额度 → 重复消费 | dispatchId、reservation、次数/费用 | 单事务唯一 admission、原子预算；admitted 无 ACK 不回 pending；unknown 不释放/重复预留；真实对账后结算 | SEC-01/03；UPGRADE.T03.002、UPGRADE.T05.001 |
| 锁库/撤销竞态 → 晚到解密/模型流泄露 | vaultGeneration、缓存、索引、MCP/模型流 | 锁定先拒新解密与 admission，再隔离 worker、清理缓存；返回正文前重新核验；已披露字节保留真实边界 | SEC-02/06/08；UPGRADE.T02.003、UPGRADE.T05.002 |
| 时钟回拨 / schema 漂移 → 过期许可复活 | 租约/expiry、协议能力、授权服务 | 单调计时辅助；不可置信时钟停止新自动行动；协议变化降为只读/手动，不默认允许或改终端模拟 | SEC-02/03/05；UPGRADE.T03.003、UPGRADE.T06.001 |
| 远端成果/系统分享 → SSRF/执行/路径越界 | 媒体、附件、隔离预览、节点网络 | 精确来源/版本/hash、大小/MIME/路径验证、受限 URL 获取、沙箱预览、公式/宏不执行；分享 caller 不授予权限 | SEC-05/08；UPGRADE.T07.001、UPGRADE.T10.003 |

上述 UPGRADE 编号是待实现测试目标；除 baseline 明确的样例外，必须在实际测试文件写出 fixture、precondition、action、faultPoint、expectedLocalState、expectedRemoteEffect，再绑定执行证据。不能仅凭本表关闭 SEC。

不在“不可读取”保证内：管理员或已解锁进程完全失陷、OS swap/core dump 的绝对擦除、外部已取得副本、用户另存/离线旧备份。需要默认少留正文、关闭敏感崩溃报告、明确本地存储保护和受控导出，但不能宣称远程抹除所有副本。传输加密不代替端点边界。
