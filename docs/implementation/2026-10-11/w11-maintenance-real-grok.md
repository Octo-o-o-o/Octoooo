# W11 真实维护模型验收（2026-10-11）

已在独立临时 SQLite 数据库中，使用两条公开虚构 Aurora 日程记录完成一次真实 Grok 4.6 调用。数据链为确认记录 → 本地处理授权与确切模型接收方披露授权 → maintenance 资料包 → 显式模型/来源/一次订阅费用确认 → 同一 Dispatch 最终资料写入门禁 → 原生完整 end_turn → model 待确认候选。

实际返回一条日期冲突观察，引用两个原始记录；原文和已确认状态保持不变。Dispatch 调用已结算 1 次，记账 1,000,000 subscription-request 微单位，不代表 USD；providerReceiptId 为 null，金额未知。披露预算已消费且不退还。来源回执 remoteAcceptance 仍保留 unknown，不能据此声称收款对账或业务执行完成。

机器证据见 [w11-maintenance-real-grok-evidence.json](w11-maintenance-real-grok-evidence.json)。实际独立脚本、临时数据库、完整结果和 bounded runner summary 保留在 `/Users/wangyixiao/WorkSpace/Anyvia-mac-continuation-tools-20261010/mac-sandbox-probe/maintenance-roundtrip2.*`。`roundtrip1` 在会话准备的本地事务检查处失败，尚未提交模型调用；修复后新建了独立数据库、会话和任务，未复用原 ID。此次实际新增模型调用共 1 次，未重试已消费调用。

真实认证仅由父进程受控 relay 读取和注入；原生子进程使用临时占位凭据，证据中不保存账号密钥。此证据覆盖真实服务/存储/原生模型链；Owner 三引擎交互另由浏览器回归覆盖，未将该真实调用冒充浏览器端到端验证。

适配器相关回归：`tests/personal-maintenance-managed.test.ts`、`tests/personal-maintenance.test.ts`、`tests/personal-data-access.test.ts` 合计 34/34 PASS；TypeScript 检查 PASS。覆盖真实数据双授权、单一派发与双预算、最后写入前撤权、身份变更、未知不重发和取消后迟到输出。
