# W03 不可变资料历史：实施设计

状态：设计供后续实施，尚未接线或验收。2026-10-09 对当前生产代码只读检查；本文件不关闭 W03。历史保留指正常编辑不可覆盖已保存版本，不意味着删除后必须保留敏感正文。

## 需求依据与边界

- `baseline/01-架构数据安全与技术栈.md` §3/5/6：PersonalRecord 当前投影、来源和版本；正文与来源详情信封加密，AAD 绑定 owner/object/revision；删除清投影、索引、派生资料，只保留非敏感 tombstone。
- `baseline/09-冻结合同与验收样例.md` §G/H/K/M/N：锁态和代次；快照枚举精确不可变对象版本；登记新增持久对象；发送前必须验证当前 record revisions；限制日志与恢复隔离；不得以当前密钥删除冒称历史备份擦除。
- `experience/10-AI原生入口与首页修订.md`：可观察记录与业务权威分离，保留记录不等于永久保留明文。
- `experience/11-外部问答个人空间与成果定稿.md` §2：每个空间服务端强制隔离；切空间不恢复旧权限；导入文本不伪装节点当时观察事实。本文只设计 PersonalRecord 历史，不把 ArtifactVersion 或原生线程历史混为同一对象。
- `experience/14` 的完整记录/详情页面方向适用于窄屏历史；不用不可访问的半屏抽屉承载全部历史。

当前 `personal-vault.ts::put` 对同 id UPSERT，因此 edit/confirm 覆盖旧密文；`personal_audit` 只有操作与版本，没有旧正文。不能把 audit 中的 revision 当成可以重建旧正文的证据。

## 持久模型与加密

新增 `personal_record_versions`，主键 `(record_id, revision)`；字段建议为 `space_id, envelope, recorded_at, evidence_kind, erased_at`。`record_id/revision/space_id` 是检索和 AAD 所需受控元数据，不落 text、semanticKey、source 详情、purposes 或明文摘要。`evidence_kind` 仅有限枚举 `observed_write | migrated_snapshot`。排序使用 revision，不依赖 wall clock 单调。当前 `personal_objects(kind='record')` 仍是唯一当前版本投影。

第一版可复用现有 record envelope：一次新版本加密产生随机 DEK/nonce，将同一份密文分别写入当前投影与版本行。现有 AAD 已包含 `[anyvia-personal-v1,nodeId,owner,record,recordId,spaceId,revision]`，历史解密必须从可信 SQL 查询得到的 identity/revision 构造相同 AAD，不能信任请求提供的对象身份。复制既有完整密文不是第二次使用同 nonce 加密新内容；禁止对相同 revision 再加密替换正文。

读取后校验 payload.id/revision/spaceId 与外层一致；篡改行身份、空间、revision、wrapped key 或 envelope 都应拒绝。不存在记录和其他空间记录对 owner API 使用一致 404 语义，禁止通过游标泄露跨空间存在性。

不另建明文历史搜索索引。历史只在本人明确展开版本时解密；不得加入 `records()`、`contextPreview()`、dispatch validate 的候选集合。不能通过历史行的 confirmed 状态或旧 grant 获得当前权利。若将来增加“据此创建新版本”，必须走新 owner 操作、当前 CAS/期限/来源/限制检查，不能直接把历史行换回投影，也不能复活已删除来源。

正常写入只允许 INSERT，PK 冲突必须报错，禁止 INSERT OR REPLACE/UPSERT。不可变约束与删除必须兼容：唯一允许的敏感内容变更为删除路径将 envelope 清空并设置 erased_at（或物理删除版本正文行，另留最小 tombstone）。若用 SQL trigger 防修改，明确只允许这一受控清除形态；不允许旧正文恢复。SQLite 文件完全被管理员篡改不在本地 API 防护承诺内。

## 同事务写入与旧库迁移

`saveRecordAt` / `confirmRecordAt` 在现有同步事务中依次验证 CAS、构造新版本、加密、追加历史、更新当前投影、更新来源/限制、写审计。任一步失败全部回滚；persistent clock 仍在业务事务之前独立观察，不能随试写回滚。复用加密方法时返回或定位刚生成的 envelope，避免多次加密、旁路不一致或把历史写在 afterCommit。

源去重返回同一 existing record 时不新增历史；冲突候选本身是已持久化版本，应留 snapshot。确认候选生成下一个 revision 的 snapshot，包括当时 source actor 与 confirmed 状态，但 UI 明确区分来源 actor 和“本人确认”操作。删除 revision 只留非敏感删除事实，不附旧正文。

迁移在 `migratePersonalSchema` 建表并将现有非 deleted record 的**仅当前真实 revision**密文复制为 `migrated_snapshot`，不解密，所以锁态启动也能完成。比如现库只有 v7，历史只有 v7，UI 显示“从迁移时 v7 开始，较早正文不可恢复”；不得伪造 v1–v6、修改创建时间或把旧 audit 当版本正文。迁移可重入，目标同键若存在但内容不一致必须 fail closed，不悄悄覆盖。整个迁移同事务，中断后可复跑，不给运行中的旧写者继续覆盖数据；降级兼容按 baseline 09§I 决策。

区分“旧库没有历史表”与“已支持历史但数据不完整”：首次迁移允许 seed 当前版本，之后每个 current revision 都必须有历史行。用显式迁移标记/版本记录标识完成，防止每次启动自动补洞掩盖故障。旧 deleted 对象仅有空 envelope，绝不 seed 正文。历史 gap 明示，不用时间顺序推断不存在的版本。

## 删除、派生、恢复和备份

`deleteRecordAt` 已求当前记录的 derivedFrom 闭包，并保持编辑时累积 lineage。删除事务须对闭包每个 id：清当前 envelope；清**所有历史 revision**的 envelope；抑制所有旧 source digest；提升限制水位；清出站 payload；保留最小审计。历史自身不能被用来逃离派生闭包：一旦来源曾被编辑加入，当前累积 lineage 不得允许脱离。迁移无法证明早期已遗失的 lineage 时，不能声称已覆盖未保存历史；将该证据缺口明确标识。

若历史中保留的旧来源与当前来源不同，现有 personal_sources 应继续保留并一起 suppression；不能只按当前 source 重算。删除失败（任一历史清除/出站清除/audit）必须整笔回滚。已删除记录的历史 API 返回已删除或 404，不继续解密旧版本。

新增表进入 `personal-schema.ts::personalObjects` 登记，并补实际 CI 登记检查（当前 const 自身不证明 CI 已覆盖）。备份 manifest 枚举每个版本 envelope hash 与 key 版本，pin 必须覆盖新增表/对象。SQLite 快照可携带表，但这不等于云备份、key rotation、GC 和恢复完整性已经验证。

`quarantinePersonalWork` / `quarantineRestoredWork` 保留有效历史、删除 tombstone、vault/dispatch clocks、限制日志；恢复仍隔离行动权且不自动披露。缺限制新鲜度时允许 owner 明确查看隔离历史，不开放 agent/context 自动使用。可取得更新删除日志时先应用所有历史清除再开放读取。旧备份自身含旧 envelope 与 wrapped keys，可仍可解密，清当前表不是历史备份密码学销毁；云版本/回收站/离线副本的删除结果分别记录。

## Owner API 与 UI 接线

建议新增两条只读 Owner API：

| 接口 | 输出及约束 |
|---|---|
| `GET /v3/owner/personal/record-history?spaceId=&id=&limit=&cursor=` | 元数据页：revision、recordedAt、evidenceKind、当前 revision、历史起点/gap、nextCursor。默认20/max50；SQL按 revision DESC keyset 分页，禁止 OFFSET 全表解密。无正文。 |
| `GET /v3/owner/personal/record-version?spaceId=&id=&revision=` | 单版解密正文及来源/用途/期限，显式 historical=true。必须 owner 认证、vault unlocked、当前记录未删除且space一致；历史不能生成 dispatch。 |

游标绑定 nodeId、spaceId、recordId、vaultGeneration、restrictionSequence、初页上界 revision、下一页边界；使用 HMAC 完整性和严格大小/schema 检查。历史读取以请求开始的 revision 上界得到稳定分页；新增版不插入旧分页，UI可刷新；删除/锁定/代次变化使旧游标失效并清屏。不要将 text/query/secret 放 URL。响应设 no-store，正文不进 SW、localStorage、indexedDB 或遥测。认证凭据复用现有 OwnerClient，不新建弱端读取权限。

生产集成点：

1. `protocol/src/personal-node.ts` 新增历史 DTO；`protocol/docs/contracts/owner/` 与 `docs/contracts/owner/` 镜像，`owner-contracts.ts`、`owner-schema-runtime.ts` 注册；生成 contracts 后做合同/API索引检查。
2. `apps/gateway/src/gateway/personal-routes.ts` 增 route 元数据；`personal-http.ts` 显式处理 route，禁止目前 GET 默认分支误落 context-preview；`docs/api-entrypoints.json` 相应构建输入同步。
3. `apps/gateway/src/adapters/sqlite/personal-vault.ts` 增窄只读 history methods，不加入 `PersonalDispatchVault` port，防下游获得历史枚举能力；上述保存/确认/删除迁移接入。
4. `apps/web/src/owner/personal.tsx` 增“版本历史”入口；可拆 `personal-history.tsx`。分页列表与单版详情在手机为完整页面/可返回路由，显示当前/历史、候选/确认、来源/到期及迁移缺口。无自动“恢复此版”按钮。
5. 复用现有 client invalidation、visibilitychange、vaultGeneration/space 保护，所有明文状态在锁定/注销/切空间/隐藏清理，AbortController + 请求epoch防晚到内容填回。删除后清列表、详情和缓存；键盘/读屏可读版本状态。

普通导入/导出仍不得把版本历史当可操作恢复包。若扩展导出，需要显式 schema/versioned history 数据格式和提示；导回只能成为新的 external candidate，不能携入 owner actor、历史确认、旧 grants 或精确本地 audit 身份。当前 anyvia-json 的最新记录导出不能被宣称完整历史往返，W03该项保持未关闭直到真实实现测试。

## 高风险验收用例

以下为待实施测试清单，未运行，不得计入通过数：

- 连续保存/编辑/确认得到不同 revision 且旧正文不变；重复来源重试不增版本；两个 writer 同 revision CAS 仅一个成功。
- 在历史INSERT、当前UPSERT、来源、限制、审计各阶段注入失败，记录与历史共同回滚；clock不回退。导入 preview 无历史残留，commit 原子保存整批历史。
- 改 recordId/space/revision、交换其他对象/版本 envelope、替换 key/nonce/tag 均不泄露正文；磁盘/WAL/日志无输入明文。
- 历史 confirmed/已过期/已撤销版本无法进入 context、createGrant/enqueue/admit/consume；禁止以历史revision冒充当前CAS。
- 根源编辑多次、来源变化、派生多层后删除，所有版本 envelope、来源、出站payload一起清除；旧图重导被抑制；任何清除失败不留下部分“成功”。
- 首次旧库只有v7只seed v7；deleted不seed；迁移中断/重入；完成后缺版本不自动补洞；旧写者和降级测试明确。
- Owner/session身份、错空间、伪造/超长游标、游标跨节点/代次/撤销/删除/恢复重放；页间新增版稳定，页间删除立即失效。拒绝请求无记录存在性泄露。
- 锁定、切空间、注销、隐藏、网络中断及晚到历史响应后无正文残留；移动全页、键盘读屏、空历史/迁移gap/错误可恢复。
- 一致快照期间编辑/删除/GC，恢复每个保留revision可验证；旧限制日志、丢失key、旧manifest保持隔离；历史原文从不恢复旧行动权。
- baseline 09§J 冻结10万条数据，分页SQL查询计划、解密数量和响应大小受限；不能一次加载所有历史。单版64KiB正文及最大source边界实测。
