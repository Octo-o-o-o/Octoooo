# 个人资料导入：当前实现与装配合同

实现：`apps/gateway/src/adapters/sqlite/personal-import.ts`。这是 W03 的资料导入增量，不是完整备份恢复、外部账户历史同步或全部 W03 验收。

`PersonalImport(db, vault)` 必须接入 vault 使用的同一个 `better-sqlite3` Database 对象。构造器通过 `vault.usesDatabase(db)` 强制检查；跨连接或另一个数据库被拒绝，防止预览回滚遗漏其他连接的写入。服务不读取文件、不解析远程 URL、不联网；API 接收用户明确选择的内容，真实用户文件不用于测试。

## 输入与来源

支持 `text`、`markdown`、`anyvia-json`。总文本上限 1 MiB，纯文本/Markdown 为单条、上限 64 KiB，JSON 至多 100 条。更大的文件不能静默截断。未知字段、来源格式、空间、用途、版本、过大正文和非法 JSON 均在写入前拒绝。

纯文本/Markdown 请求示例（只展示测试数据）：

```json
{
  "format": "markdown",
  "content": "用户已选择的文件内容",
  "spaceId": "unified",
  "purposes": ["delivery"],
  "semanticKey": "writing.notes",
  "source": { "namespace": "my-selected-notes", "eventId": "note-2026-10-09", "revision": 1 }
}
```

来源 namespace/eventId 由用户为同一文件明确选择并持续复用，不能每次重试随机生成。相同根来源、相同内容为 duplicate；同根内容/版本/范围变化不自动覆盖，返回 source_changed，需要显式资料编辑或另立确实不同的新依据。这里不承诺对用户另起来源标识的相似文字实现语义遗忘。

JSON 仅接受当前 `vault.exportSpace()` 的可读导出：`schemaVersion:1`、`recoveryPackage:false`、`space` 和 `records`。保留每条记录原有 namespace/eventId/revision，导入调用不能覆盖这些身份。原来的 confirmed/owner 标记不能带入目标节点的信任权。所有新记录标为候选，遇目标空间现有已确认的相同主题冲突时为 conflicted。当前 source.actor 使用 `external_agent` 表示不可信导入边界；这不声称本地文件由某个真实 Agent 生成。后续统一来源模型可以单列 imported_file，不能因名称变化丢失信任边界。

用户显式选择目标个人空间；原生 Agent 工作区不从文件自动配置。用途取文件用途与用户本次选择的交集，空交集拒绝整个批次；不提升为任意用途。原 caseId 保留为范围约束，不授予该 Case 或外部会话的控制权。导出记录之间的 derivedFrom 按依赖顺序重建为新记录 ID；缺失祖先、循环及被删除根被拒绝，不能悄悄去掉来源边。

已过期导出行报告 `expired_skipped`，不延长有效期、不写回可用记录。若其他条目依赖该被跳过祖先，批次拒绝。**全部历史含过期资料的完整往返仍未完成**，需要专用历史导入合同；当前 `saveRecord` 的过期限制不被绕过。

## 预览与提交

1. `prepare(input)` 完整解析、校验，在同一 SQLite 同步事务内经公开 `vault.saveRecord` 模拟保存，然后抛内部哨兵回滚数据、source 索引及审计。无网络调用，无持久明文，没有预览 token/正文缓存。
2. 返回 `state:preview` 或业务拒绝的 `state:rejected`，以及每个已检查条目的 candidate/conflicted/duplicate/expired_skipped/rejected、汇总和 binding。新条目的预览 recordId 为 null，不能拿它当真实产物。
3. binding 包含内容与目标/用途摘要、nodeId、vaultGeneration、authorityEpoch、restrictionSequence。摘要只用于匹配已预览的输入，不是授权令牌，不能向低权限主体暴露敏感内容摘要。
4. `commit(input, binding)` 重新解析并重新计算摘要，在事务内再次检查当前代次和权限水位。锁定后再解锁、删除/限制变化、目标/用途或内容替换使旧预览失效。
5. 保存经同一 vault 的授权、来源抑制、冲突及加密实现。任一阻塞或存储失败回滚整批；`PersonalImportError` 的 report.state 为 rejected、created 为 0。报告只包含检查到阻塞处的条目，不能把尚未检查的剩余条目视为通过；前面列为候选的条目亦未提交。

每条来源重复检测先在当前目标空间已授权解密记录中进行；跨空间已存在/删除根由 vault 的全局带密钥 source 索引拒绝，不为查重解密其他空间。导入不创建 Grant、委托、dispatch、旧 owner 会话或连接凭据，`authorityRestored` 恒为 false。确认候选须走独立本人操作。

## 网关和 UI 装配

生产组合根构造一份 `PersonalImport(store.database, personalVault)`，仅经 Owner 管理入口调用。实际路由为 POST `/v3/owner/personal/import`，正文包含 `action:prepare|commit`、`input`、提交时的 `binding`。DTO 在 `protocol/src/personal-node.ts`，OwnerClient 对响应执行 schema 校验。

预览的正常业务拒绝可使用 HTTP 200 加 report.state=rejected，因为没有提交；结构错误继续 400，锁态 423。commit 的 `PersonalImportError` 应返回 409 和受 schema 校验的报告，不将 rejected 写为成功。当前 OwnerClient 若仅保留错误 message，UI 应提示重新预览获取最新逐项拒绝报告，而不是自动重试 commit。

`apps/web/src/owner/personal-import.tsx` 让用户明确选择实际文件、上方目标空间和导入用途，显示预览数量、候选/冲突/重复/过期跳过，再由本人明确提交同一内容和 binding。若 prepare.state=rejected，禁用提交。确认导入不能勾选恢复旧授权。不得把本地解析或导入记录显示为原生会话已接通。正文仅在组件内存；锁定、切换空间、离开或页面隐藏使本地内容与预览失效，晚到响应受 generation 检查，网络请求在 15 秒后中止。提交响应未知时提示重新预览核对，不自动再次提交。

## 测试与未关闭项

`tests/personal-import.test.ts` 使用真实 SQLite 与 PersonalVault，覆盖预览零持久写入、加密、重复来源、确认状态不被重导覆盖、删除/跨空间抑制、导出派生图重建、用途收窄、冲突、批量回滚、摘要调包/代次失效、过期跳过、格式/大小、缺祖先/循环、存储故障和错误数据库装配。

测试结果保存在 `test-results/complete-upgrade/*-personal-import/`；以具体 result.json 的源码/制品指纹和日志为准。模块测试不代表生产 API/UI 装配、真机、真实导出格式兼容、完整恢复或 W03 性能已通过。较大文件的隔离解析、可验证第三方对话导出、历史过期导入、导入后辅助模型维护仍保留未完成范围。

`tests/personal-import-ui.test.ts` 使用真实 Chromium、生产 owner bundle 和真实 Gateway，检查文件上传、预览不写入、候选提交、来源去重、删除后重导受阻和锁定清理；证据以实际执行结果为准，不以存在测试代码为通过。
