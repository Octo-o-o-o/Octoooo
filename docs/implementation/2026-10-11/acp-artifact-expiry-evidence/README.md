# ACP 保存成果与执行授权时效分离（2026-10-11）

已完成并加密保存的 ACP 原生回复文本快照，不再因两分钟 preview 或受控进程 lease 到期而失去读取、导入能力。保存记录读取仍核对当前 Owner 边界、恢复隔离、事项身份/版本/控制代次/硬规则、终态和完整文本 hash。成果来源适配器还核对当前连接的空间、类型、宿主、revision、epoch，并以现有连接 scoped lease 拒绝隔离或已失效来源。

新修改请求须原生 binding 当前有效、原会话 checkpoint 匹配，并创建新的 preview 和新的显式 consent；读取保存文本不能刷新旧授权，也不会调用原生 runtime。

`tests.log`：3 文件、14 测试通过。新 `T06.918–919` 使用真实文件 SQLite、加密 Vault、连接域、Dispatch、成果与附件域；时间前移至 preview 到期后和 native lease 到期后。实际覆盖读取与加密导入、runtime 已停止仍能读取、旧调用不重发、没有 consent 的新 revision 仅为草稿、过期草稿无法入队，以及连接/调用隔离、恢复隔离、事项删除、暂停和锁定继续拒绝。原生进程在该领域测试中为软件 fixture，不作为供应商实网证明。TypeScript、修改文件 lint 通过。
