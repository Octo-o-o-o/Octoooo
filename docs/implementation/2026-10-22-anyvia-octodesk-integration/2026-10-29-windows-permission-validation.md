# 2026-10-29 Windows 符号链接权限验证

本次四套专项回归通过：290 PASS、2 项既有 macOS 专用 SKIP、0 FAIL。之前完整门禁中的87个失败用例，按文件名和完整用例名逐一对应到本轮唯一的 PASS。产品源码和测试在运行前后没有变化。

## 原因与执行方式

使用同一个固定 Node 22.23.4 可执行文件，普通进程对文件链接、目录链接和断链三个真实 NTFS 操作均返回 `EPERM`；管理员桥进程对相同三种操作均创建了真实符号链接。原87项错误也全部为符号链接 `EPERM`。

保留普通开发环境。仅通过本机已安装、用户授权的管理员桥执行确实依赖该权限的四套测试：`consumption`、`ops`、`preflight`、`private-fs`。没有修改 UAC、系统权限分配、开发者模式、测试断言或产品门禁。

本轮桥审计 ID 为 `86bca2d0bc7841a695df13dfe1f1eac7`，`Elevated=true`、`ExitCode=0`、未超时，四套测试用时141.624秒。两项 SKIP 是既有 macOS 特定权限行为，未新增跳过项。

## 可复查证据

证据根目录为 `artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/`。

- [87项完整映射](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/windows-permission-87-mapping-1.json)
- [执行摘要和源码固定记录](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/windows-permission-checks-1-summary.json)
- [原始测试报告](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/windows-permission-checks-1.json)
- [管理员桥回执](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/windows-permission-bridge-1.json)
- [独立只读复核](../../../artifacts/connection-renewal-20261026/offline-joint-renewal-20261029/independent-review/windows-permission-87-review-1.md)

独立复核另外重算了87条映射，并确认1057项记录与冻结 Root D4 源码一致。测试原始日志 SHA256 为 `bc6de7fb4018af609eeb9900fe962c0f91bde815358b222b269f25d9653347a5`；JSON 报告为 `cb2ad75ea8acda9337ad15a8e4c837cff976bb62d3a503da5aac475e9b9256de`；独立报告为 `21a22b8873feab2dc83f76c15ad2a9b6dec2e2bc58c0fa360979a14027d6534d`。

## 后续运行与边界

需要重新检查相关权限用例时，可按证据目录的 `run-windows-permission-checks-1.ps1` / `.py` 核对固定运行时和四套命令，再以新的证据文件名运行；不要覆盖本次结果。普通开发、构建、类型检查继续使用普通进程，不能将管理员桥当作全部任务的默认入口。

普通进程的符号链接权限没有改变。之前完整门禁 `root-gate-2.log` 的退出码1及87项失败原样保留；本次只把这87项的当前专项验证补齐，没有重新运行完整门禁，也没有将历史失败改写为成功。此权限验证不代表三端续期、原实例或模型验收通过。
