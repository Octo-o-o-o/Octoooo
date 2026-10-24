# Source10 与普通 Native 配对产品：进行中

日期：2026-10-23。仓库 HEAD 仍为 `a65fa427a30db2ee1cbe73aeccf8351178062de1`，包含大量保留的在途修改。本文是当前工程记录，**不是完整接入、安装或联合验收通过声明**。权威验收分母仍为 [账本](acceptance-ledger.json) 的 J01–J22、P01–P08，30 项全部 `NOT_RUN`；整体 `IN_PROGRESS`，本任务真实 OctoDesk/模型调用为 0，72 小时 soak 尚未开始。并行 provider 任务已有自己的真实账号调用，不能把本任务的 0 泛化为全仓。

Source10 在 Original Personal 保存固定的 pairing setup、operation/input digest、connection/真实 typed target/profile ID 和 immutable metadata 水位。它是技术 saga；授权仍是原 Personal Dispatch scope。intent 先持久并确认 Recovery，再向原 Execution 目录保留不可执行的目标/profile；原 scope 与 Gateway 单签 proposal 在同一个 Personal 事务提交，最后再确认新的 Recovery 水位才返回公开文件。待验证 profile 的 provider 列表为空，没有新增通用 Execution grant、模型预算或 Native 执行权。

实际 Source9/Use5 原 7 个 migrator 的 14 份源/转译文本已在修改前捕获，归档 manifest 为 `37e46b5873165d94840a71cc923a99f649c953741fccdda3f08fa4c2411ec009`。Source10 逐版本原子迁移，支持中断后继续；旧严格 Source9 reader 拒绝新库，未知版本、半套结构、未锚定 setup 及弱化 trigger 均 fail closed。迁移不补造批准或 Native 结果。迁移测试中的整库比较改为 Buffer.equals，仍逐字节比较，没有改超时阈值或改成部分摘要。

作者已验证 Source10 7 文件 26 项、最初 saga/atomic/Host directory 3 文件 11 项；新增公开文件合同后，相关 5 文件 19 项和当时根类型检查通过。覆盖实际隔离 Original/Execution 两库的并发同输入、异输入冲突、放置已提交而 ACK 丢失、proposal 水位未确认、最后提交前 Host security fence 变化和部分 profile 丢失。Native、Recovery 端口和软件认证器仍是明示 fixture，不能替代真实联合结果。

独立 `pairing-original-2e915070` 静态 65 项首末一致，确认 P2：新 builder 错将 Native opaque token 当 Host identifier。真实带 `/` 的 Namespace/purpose 失败已留存，修复后通过。有限复评 `pairing-opaque-fix-e2ab2e58` 的 13 项首末一致，原 slash 分支 `CLOSED_STATIC`，但同一 P2 仍 `OPEN_STATIC`：builder 和旧 canonical Namespace helper 用 UTF-16 单元数，与 schema 的 Unicode 字符数不一致。129 个非 BMP 字符的实际作者复现和修复正在进行。独立动态全部 `NOT_RUN`，不以测试数量替代闭合。

Host 和 Owner 产品接线仍在实施。新公开 setup-file 外封装签入实际 checkout/profile/space/connector/Host generation/fence；内层仍是 SDK31 原 Native invite wire。Host 使用本机既有 enrollment key 补签，Native public health 的实例公钥/指纹需独立核对；本机私有 credential/profile、journal key 和不可覆盖的候选配置由向导生成。新 Owner 表单走原同源 BFF、显式 Owner→execution identity link 和原权限服务。尚需补齐批准导入、真实 probe 后激活、重载恢复和完整产品主旅程，不能把“文件已下载”显示为连接成功。

新 2 个 Host setup-file/proposal 严格 schema、公开黄金向量和 Owner 响应 schema 已进入受控生成器；当前生成 232 schema / 697 outputs。第一次 CRLF、consumer map、API index、mirror 缺项的构建失败全部保留，随后通过正常生成入口修复。冻结 `contract/1.19.0-candidate.1` 的 SDK31 tar/manifest 未覆盖；当前工作区新增 Host/Owner API 尚未封成新的独立安装包。Host 新生命周期测试首轮 3 FAIL 是 fixture 把 bootstrap 文件包装器当 envelope，Web 类型首轮 FAIL 是能力列表的 string 类型；已修复源码，后续验证结果另记，不冒 PASS。

Native 后续公开白名单已核源/目标首末 hash、尺寸和路径边界：proposal-version 49 文件、ui-decision-receipts 46 文件、replication-bodyless 56 文件（均含 manifest）。intake 分别为 `3cf26a739a5b1d49f12f9bbc2b3a88e6613358618db177203d4b7f67dc58dbde`、`41f8ac1fe9058c2fdef1a020205295759ae12cdbd86645457c3753287f4812be`、`03a880d49b0c1e1892941c2b68fdbda2f98769955225f71264558b7355962a8d`。对方原 GUI/迁移/组件结果与 build22–25 的预算 FAIL 分列保留，真实 proposal decision 0、联合未验，不提升本方门禁。

另已接收 Native endpoint-discovery 13 个公开文件，intake `b1dab7016fdc3ff23153db488a3d0c32155b2e158d6a4674a1110a78a74e02a3`。实际 handshake v1 仅 socket/version/pid/brandId/startedAt，原 human-cli token 在独立文件。Host 新 reader 只读用户选目录中的公开 locator；路径/进程存活不是认证，之后仍须 scoped credential 和 pinned Native signed probe。此前“handshake 包含 secret”的判断已纠正，不作为事实。源码注释不代表 Windows pipe DACL/OS secure storage 已验。

完整门禁继续开放：原 pnpm offline/frozen 正常校验已恢复且依赖/native/link/锁文件未变；gate41 在 build/lint/types 后因陈旧 Web mirror 失败，已通过正常 build:web-client 生成。gate44 到 Node suite 后观察到 ops 23、preflight 1、consumption 1 个失败，且根在该轮中改了源文件，故是混合源码候选，后来仅停止自己核实的 Vitest 进程树。该轮 `INTERRUPTED`，剩余检查 `NOT_RUN`，不能称稳定候选通过。Windows fixture 权限原因尚需实际失败栈确认。原四拓扑 full SLO FAIL 原样保留。

逐次日志在 `baseline/2026-10-22T05-50-19.916Z/pairing-*.log`，review 在 `review/pairing-*`。这些源码/组件证据不关闭实际 Source10 Recovery、物理 UV、Native14 assurance、Source compiler 原审批/持久 nonce、lossless Memory、全部控制/UI/平台/provider/官方客户端或长稳门禁。

交接时更新：Unicode残留已保留实际2 FAIL并修 builder/canonical 的字符计数，Host文件补本地发布中断恢复和已保存profile复核。最新 `pairing-32` 7文件24项、`pairing-33` 根/示例/Web类型、`pairing-34` lint作者完成exit0；实际退出码与日志摘要另存 `pairing-handoff-observed-results.json`，不是独立动态证据。有限Unicode修复独立复评、Host/Owner新产品review仍未完成。普通symlink fixture EPERM已明确复现；首次管理员检查wrapper因PowerShell5 NativeCommandError失去可靠测试结果，审计已保存，按用户要求转交接后未再起复验。最新总体判断和断点见 [缺口核查](2026-10-23-handoff-gap-audit.md)。
