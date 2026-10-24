# Source10 配对完成与 Source11 连接恢复锚（实施中）

2026-10-23，继续实施时的增量记录。整体仍为 `IN_PROGRESS`；30 项 J/P、真实 Native 配对、模型调用及 72h 均未验收。本页不覆盖此前失败或冻结 SDK31。

## 实施内容

普通 Gateway 现在组合 Original completion 服务和实际 Execution directory。Owner 有原记录列表/查询、Host completion 文件导入及继续按钮。服务逐步保存 `probe_requested → approval_requested → profile_approved → activation_requested → registering → active`，跨库调用之后查询原目录证据；Original intents.register 使用原 connection、Native instance/workspace、checkout/profile 和原 grant。profile 激活不代表任务执行成功。

每个推进步骤重新核实原 Owner 身份、scope、双签名及恢复水位；实际 Execution 提交处再次核对 Original setup 摘要，避免队列等待后旧授权或旧状态写入。Native 签名的 approvedAt 必须位于原邀请有效期内；导入时邀请可以已经过期，但当前原 grant/身份/恢复仍须有效。

新 proposal 在原 grant 同事务记录 `proposalIssuedAt`。旧 Source10 未截短的十分钟邀请可以从其签名 deadline 精确恢复发行时刻；若旧邀请被 grant deadline 截短且没有该时间，当前保持 `CAPABILITY_UNVERIFIED` 待核实，不延长邀请、不新建 operation 或编造时间。尚无证据表明真实已安装用户存在这类旧记录。

当批准意图已经持久、probe 已过期时，仅在 Original 同步边界再次查到原 Execution 批准回执不存在，才保存旧 probe/approval/manifest 到 `retiredProbes` 并请求新的只读探测。查询失败/未知不替换意图。准备阶段的 intent 可用已保存原 input 继续 prepare，不要求浏览器保留请求。

Native opaque instance/workspace/providerBuild 校验已改用原协议字符域；Execution SQLite/PG 仅对 `instances/provider=octodesk` 使用该域，其余 Host 标识符规则保留。Unicode 表单按协议字符数验证。

## 已有证据与限制

- 新 baseline：`artifacts/anyvia-octodesk-integration/baseline/2026-10-23T14-08-21.948Z/baseline-manifest.json`。HEAD `a65fa427a30db2ee1cbe73aeccf8351178062de1`，暂存 patch 0 bytes，原 dirty 已保留。
- Windows 原 symlink fixture 在管理员桥限定检查中 129 PASS / 1 macOS-only skip，Python 实际子进程 exit0，源码 0 drift。`limited-windows-2-receipt.json` 与日志为证。外层误拼 `exit \0` 导致桥审计 `333d4306b4754b89b71505e37862ac61` exit1；不把外层调用称为成功。此前缺 pnpm 和 PS5 NativeCommandError 审计均保留。
- 第二轮修复前作者 8 文件 32 项 PASS，`completion-3-tests-receipt.json` exit0、源码 0 drift。该结果未覆盖随后独立复评的三项反例。
- `review/pairing-unicode-host-dcdc7e63` 关闭旧 Unicode 有限分支，发现实际 Host/目录 opaque ID 和 UI UTF-16 限长问题。`review/pairing-completion-e416e15a` 实测旧六项 PASS，另保留三个 P2 反例 FAIL：过早 approvedAt、过期 probe 恢复卡住、durable intent 无普通恢复入口。该报告 SHA256 `39290d5114d9a7c723e5aca293b679f0667434b3456c12e17678d7c7e342cc7c`。
- 三项修复后独立复评 `review/pairing-completion-recheck-bf7a741c/REPORT.md` 18 项 PASS，报告 SHA256 `fc683938447161c36109d2f729fe98712757632bd40955c39bba6676d8a6966f`，29 文件无漂移，三个 P2 为 CLOSED_LIMITED_REVIEW。随后正常 build、根/示例/Web typecheck、lint PASS；这些结果早于 Source11 增量。
- Chromium 普通页面 3 项 PASS：实际隔离 Gateway + 软件 WebAuthn；配对恢复使用明确标注的 HTTP presentation overlay。核实同 setupId、unknown 后查询原记录、导入 completion、手机宽度、退出清屏。没有真实批准/probe。
- Source11 与恢复回归作者 8 文件 39 项 PASS；Source11 有限独立复评及完整门禁待完成。
- 正常合同生成已执行，未覆写 SDK31 tar、未封新私有候选。限定测试使用真实隔离 SQLite 与合成 Native/Recovery/认证数据；不能替代真实签名 Native probe、物理 UV、安装或联合验收。

## 当前运行边界

provider 会话已只读确认其 Windows Gateway/ingress/tunnel 及 Mini SSH 转发仍运行，且已停止源写入/构建；不得用本次隔离测试重启它们。MBP SSH 只读身份/工作目录清单已重新核实；尚未安装本次 Anyvia 候选。Native 新聊天继续维护自己的独立 checkout；其 CLI 生命周期报告不等于本方联合配对证据。

下一步继续完成实际普通 UI → 原授权 → Host 补签 → Native 原用户批准 → completion → signed probe → 同 ID 查询/有限任务链。随后推进全部 A 包、稳定候选 full gates、真实官方客户端联合 runner 和满足前置条件后的 72h；不存在因本页有限检查而结束实施的阶段。

## Source11 前向迁移与恢复边界

`integration-connection:*` 现在纳入 Original metadata 事件和 Recovery 的精确对象集合。每次 connectionMetadata/stage/执行送出边界读取连接时核对对象 revision/digest；register 相同值重试也先校验旧锚，不能补录缺失证据。新对象和锚在同一 Original 事务提交，原 grant、身份与独立 Recovery freshness 仍是必需条件。

Source10→11 仅在没有旧 connection 对象或其事件时添加版本栅栏；发现任何旧对象（包括错 kind）或部分事件，明确 `Unanchored integration connection requires operator reconciliation`，该步事务不改库。不会自动重新签名、重新授权或重放 unknown。历史 Source1→10 迁移分段提交，不能把这一保证扩称整条 Source1→11 全部回滚。新库启动再核对 connection 对象与最新 metadata revision 的对应关系。

升级前须停止该安装自己的写入，保留原数据库及其 WAL 的一致备份，并用匹配旧版本的只读工具核实是否存在旧 connection/unknown。当前尚未实现含旧 connection 的显式人工对账迁移产品流程，因此这类安装升级保持 BLOCKED，不可删除旧行来升级。已 Source11 的库不能直接用 Source10 runtime 降级；回滚必须选择升级前一致备份，并与独立 Recovery 对账，水位不一致仍隔离，不能恢复后重放。没有在 provider 运行库或 Native 库执行此迁移。

捕获实际 Source10 已构建迁移器为 `tests/fixtures/migrations/original-memory-source10-use5/source10.mjs`，SHA256 `af416ec42093afe27abce84cf3e52c0f31532f36473f8c997267c6f15ea30c0c`，manifest 保留输入实际哈希。测试其拒绝 Source11、11 注入失败无变更、重试、legacy 未锚对象/事件拒绝、同 revision 改密文、实际旧密文回滚及单边丢失。旧 Source5/6 Memory 迁移样本明确不创建未来连接锚，仍保存其原 Memory 密文、额度与 unknown；连接迁移由独立反例覆盖。

SDK 源版本现为 `0.1.0-local.32`，待正常生成、独立安装/向量/peer兼容后封 `1.19.0-candidate.2`。现阶段无可消费 tar，SDK31 冻结目录未覆盖。

## 23:40 当前候选复验与开放项

Source11 独立有限 review 为 13 PASS（作者 8 + 独立 5），报告 `review/source11-anchor-3c529d7e/REPORT.md` SHA256 `8d062a3db3d1828bac0c7a1026cb0b56c3d880458edef5f6c2275ffdf164221d`。它不覆盖真实 Recovery、安装或 Native。随后 full gate 的类型环发现通过独立 completion-port 类型文件拆分消除；行为实现未因此改变。

同一 baseline 新日志 `completion-source11-gate-full-1..4` 全保留。依次为 pnpm 启动检查失败、Web 生成物漂移、类型依赖环、全量 Node 15 FAIL / 3251 PASS / 30 skip。第 4 次管理员桥 audit `b34ad8924bfb404aa66b1fe4575929fc` 实际 exit1、非超时、stderr 空；child exit1、sourceDrift=[]，log SHA256 `e5b8c52fc2e58ed3c5069e57ffaf8f7bd166abcb19bba912ebf8c2b419c30a58`。tooling/smoke/native/browser/e2e 未执行到，不能宣称 full gate PASS。

第 4 次失败具体包括 API 索引测试旧 URN 前缀假设、Memory Source11 迁移终点/新增 connection 事件数量、Source link 测试合成 Execution port 缺 readCurrent，以及入口启动超过原 Windows 20 秒 deadline。前几项按实际合同/记录更新并保留否定断言；启动失败另行诊断，不延长阈值。

独立静态 `owner-request-boundaries-bd6c4072` 发现 2 P2：合法大 completion 被 64 KiB BFF 拒绝、Native ID 仍按 UTF-16 误拒。现 BFF 有界请求为 320 KiB，容纳 UI 256 KiB 文件及包络；Native workspace/object 使用原 integrationOpaqueToken，Host identifier 未放宽。作者新 HTTP/字符边界及相关回归 5 文件 35 PASS（见 `completion-source11-targeted-1-observed.json`，这是工具完成结果记录，不冒充独立 raw log）。独立动态复评仍待结果。

用户看到的日常 Mac OctoDesk 默认云端 deepseek-flash 经 Native 会话只读核实存在；先前 0 models 指另一隔离验收 profile。Native 正通过 owned 验收窗口正式账户登录/同步，不能把日常模型目录当该验收实例已可调用。当前模型仍 0；Native 单实例 128 次/100万 token 持久 campaign 已有作者实现，但最终 provider 上界和双 Native 节点共享扣账仍待闭合。两边不各建一份预算，不复制凭据或 live DB。14 个敏感动作的本地 Original UV 已有组件，Native 可验证/一次消费的共同 UV wire 尚无；Native14 继续拒绝。
