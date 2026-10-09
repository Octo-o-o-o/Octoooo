# W03 个人资料不可变历史后端

2026-10-09 实施说明。W03 仍为 in progress；此文记录已落地的历史后端及证据，不代替完整版本化备份、规模和最终产品验收。设计依据见 `personal-history-design.md`。

## 已实现

`personal_record_versions` 持久化真实 record revision 的 AEAD envelope、space/id/revision、记录时间、起始版本、证据类型和擦除标记；`personal_history_migrations` 标识历史迁移已完成。两表已进入持久对象 registry，restore 策略 retain。

新建、编辑、确认在当前同步事务内先追加历史，再更新当前投影、来源/限制/审计。新版本只 INSERT；来源幂等重试不追加版本。每版沿用一次生成的密文，AAD 仍绑定 node/owner/record/id/space/revision，不重新使用 nonce 加密另一份内容。历史读取校验 payload 的 id/revision/spaceId/updatedAt 与外层身份一致。

数据库 trigger 拒绝历史内容覆盖、物理删历史行及没有对应历史的当前投影写入。唯一历史正文变更是单向擦除。旧写者若直接设置投影 deleted、改变身份/空间/种类或物理删除，却未清历史正文，会被拒绝；不能静默丢失版本或留下可读旧正文。

删除复用当前来源派生闭包，同事务清除闭包所有当前正文、每个历史版本正文、旧来源重导能力和出站 payload；保留必要 tombstone、限制与审计。失败整体回滚。此行为不证明旧备份、下载文件或外部副本已擦除。

## 旧库迁移

只在迁移标记尚未完成时 seed 现有未删除记录的真实当前版本。例如旧库只保有 v7，就只产生 v7，证据为 migrated_snapshot、起始版本为 7；不伪造 v1–v6，不从 audit 推导正文。新写版本标 observed_write。

迁移、标记、检查同事务；故障可回滚重试。first_revision 保留预期历史起点，检测最早版或中间版被移除；迁移完成后缺洞拒绝启动，不自动补造历史。已删除或缺失投影却仍有未擦历史正文也拒绝启动。读取可明确展示 earlierVersionsUnavailable，不把迁移缺口伪装为完整记录。

## 窄只读接口

- `recordHistory(spaceId,id,limit=20,cursor?)` 返回元数据页：currentRevision、highestRevision、historyStartRevision、earlierVersionsUnavailable、entries、nextCursor。默认 20，上限 50，SQL keyset 降序分页，多取 1 行判断下一页，不批量解密正文。
- 游标以分域 HMAC 绑定 node、space、record、vault generation、restriction sequence、初页最高 revision 和下一页边界；严格大小及 schema 校验。追加确认版不会进入既有分页上界；限制变化、锁定/重启或恢复使旧游标失效。
- `recordVersion(spaceId,id,revision)` 返回 `{historical:true,record,recordedAt,evidenceKind}`。要求解锁、当前记录未删除、空间一致；不存在与错空间均为 404。拒绝超过当前 revision 的版本。
- 两方法均为零写入，不修改时钟。历史可包含已过期、候选或旧 confirmed 内容，但不进入 records/contextPreview/dispatch 当前授权集合，也不提供恢复旧版行动权的 API。共享 DTO 由 protocol 定义，HTTP/UI 接线由主线负责。

## 验证与剩余范围

后端定向执行：2026-10-09 20:06:47 开始，17.78 秒，8 文件、79/79 测试通过；包含历史 17 条用例及原 vault/dispatch/import/clock 与三类真实 Gateway 回归。覆盖真实磁盘 close/reopen、密文无输入正文、版本/CAS/幂等、五个事务阶段故障、导入 preview 无残留、HMAC 分页与错空间/节点/代次、AEAD 交换/身份篡改、派生历史全清及失败回滚、真实 v7 迁移/中断/缺洞、旧 confirmed 不恢复行动权。定向 ESLint 通过；该轮全仓 TypeScript 曾发现另一分支 browser-ui 诊断对象的可选字段错误，已反馈主线，不将该轮 tsc 记为通过。

独立审查证据已读取：`test-results/complete-upgrade/20261009T120757214163Z-personal-history-independent/`，20:07:57–20:08:05 +08:00，5/5 通过，source/artifact 检查期间未变化。独立用例覆盖多来源编辑后的三级派生六个历史版本擦除、删除审计失败回滚、GET 零写与游标水位、恢复 unknown/预算保留和真实 HTTP 边界。详见 `review-history-increment.md`。

目前规模验证仅含 75 版本、64 KiB 正文与索引查询计划；不能称已完成 baseline 冻结 10 万条压力验收。普通导出仍是当前空间可读 JSON，不是完整历史恢复包。历史版本专用 backup manifest/pin、云备份/密钥轮换/GC、多设备恢复限制新鲜度、真实移动设备和完整 onboarding 仍须分别实施与验收。此文未把正在进行的三引擎历史 UI 回归或后续 full 预先记为通过。
