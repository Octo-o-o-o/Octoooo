# 资料授权 Owner 增量

2026-10-10 03:17，W05/R03/R06/R15 仍 in_progress；本检查点不代表 MCP、真实供应商或完整产品验收。

正式页面与双 HTTP 入口现在提供处理方读取、接收方披露两个独立列表，明确当前预算和不可变版本历史。用户从已确认记录选择精确版本与字段，分别授权、编译、排队；任何列表读取或查看历史都不创建新行动权。游标绑定 Owner/node/space 和当前账本水位，另一 SQLite 连接写入后旧游标失效。锁定、隐藏、撤销及身份边界变化清除旧选择；迟到回复不重新填入旧界面。当前远端主体尚未注册，因此页面不会假报远端已连接。

新历史表纳入备份注册；迁移仅记录可验证的当前历史起点，不伪造缺失版本。源资料/事项删除清除当前与全部历史授权正文，保留最小认证删除标记与必要预算。root 独立复核发现：由较旧历史触发删除且投影丢失时，旧实现没有验证真实当前正文，并可能写入错误的版本号。T04.654/655 固定实际失败，修复后验证当前 AEAD 身份与版本并原子回滚异常，不能仅信 SQL erased 标志。

正式验证：

- `20261009T190753808708Z-data-owner-formal-service-fixed`：8 文件、96/96；包含真实 SQLite、Node/Fastify、资料/派发、Mandate/认证关联回归，源码和制品稳定。
- `20261009T191106218551Z-data-owner-formal-visual-three-engines`：三浏览器 3/3，源码和制品稳定；实际 Owner 页面授权/编译/排队及撤销/锁定旅程。已查看 390px Chromium 授权后页面截图，未横向溢出。页面仍有工程字段，完整品牌与非开发者 onboarding 尚未完成。
- API 生成、packages/Web 构建、类型、边界、lint 已通过，精确命令在 evidence-index。类型检查与 Web 构建并行导致 artifactChanged=true，未冒称稳定制品检查。
- 初次正式 service `20261009T190604518856Z-data-owner-formal-service` 93 pass/1 fail：旧 T04.606 期待删除后仍可读授权正文。按现行删除合同改为验证 404、SQL erased/revoked 与认证 tombstone，保留原编译包擦除及禁止重排队断言；失败证据保留。

冻结原实现包 38 文件 SHA256 `a2bd60c1621e1ffb7dc99eebe6537ccbe18b89d22347346f89fd33f66d744fd5`，独立删除修复包 SHA256 `90e082636fd5255d02d9606c62518acc2647eff80ff99ab486730c6c124251ba`。root 校验 raw base 后集成，补齐两个 Vitest 注册并规范双份 schema 换行。所有审查材料及正式截图归档 `evidence/data-owner/review-and-formal-browser.zip`，54 个材料文件，SHA256 `2000efffa1edee27351afc3e501ce6de3e661783f49b6c59aabdbd8b488af34d`，ZIP CRC 与逐成员 SHA 已核验。

Owner 回执只表达 not_sent / queued / unknown / handed_to_host；最后一项也不证明远端读取、使用或执行。真实 MCP 安装身份、OAuth 和消费者正在后续增量实施，没有用本地队列替代真实外部能力。
