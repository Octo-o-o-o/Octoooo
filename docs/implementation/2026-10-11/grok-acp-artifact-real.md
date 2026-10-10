# Grok ACP 原生回复文本快照与原会话修改验收

2026-10-11。使用用户已授权的 Grok Build 账户、官方固定 1.0.50 二进制与真实 Grok 4.6 上游；仅发送公开测试文字。没有修改源账户文件，也没有把供应商凭据复制给子进程。子进程只持有随机本地 relay token；受控进程不能读取宿主私人文件、写工作区、启动其他可执行文件或访问无关网络。

生产服务链：`ManagedAcpInvocations → GrokMacScope → AcpTransport → GrokControlledRelay`；`PersonalAcpInvocations` 持久保存原生完整回复和终态，经同一 Dispatch 消费/对账。`PersonalAcpArtifacts → PersonalArtifacts → PersonalAttachments` 保存加密版本。修改草稿要求独立的明确用量确认，冻结原调用 ID、回复摘要、原成果/版本/hash，继续同一原生会话。

## 实际结果

- 第三轮通过：原生完整回复 `PUBLIC_ARTIFACT_ALPHA_42` 保存为第一版；修改要求将 ALPHA 改为 BETA，原会话返回 `PUBLIC_ARTIFACT_BETA_42`。第二版父版本、SHA-256、原生会话与两次独立 Dispatch 已验证，均有 terminal/end_turn 及 acknowledged 回执。
- 第一、二轮各自首轮回复成功，续接失败；保留未知派发与预算占用。第二轮捕获上游 HTTP 403。没有重发旧调用 ID。修正后将已核验前次回复作为明确标注的非指令上下文，与当前已授权问题一起传递；不把原生 CLI 附加的 system、工具或无关历史上传。
- 每轮使用新测试库、会话和调用身份。三轮共六个已入队提示，四个完整终态、两个未知。没有伪造账单或将未知记作零费用。订阅请求记账采用 1,000,000 微单位代表一次请求，货币金额仍未知。
- 新增 Grok TLS relay 回归核验随机本地凭据、固定目标/输出上限、拒绝重复请求、剔除非授权上下文，以及只延续冻结的前次原文。ACP 管理层回归覆盖逐次最终发送检查、取消、输出上限、禁止把维护资料会话转换成普通对话、持久来源与原版本链。

## 范围

这里的成果是明确命名的“原生回复文本快照”，不是 Grok 返回了原生文件附件。Office/PDF/图片的原生文件链由 OpenCode/OpenClaw 文件适配器与单独浏览器合同覆盖。本次实网证据直接调用真实生产领域服务与原生传输，不冒称完整浏览器或手机旅程；完整应用门禁、独立审查和日用切换由主任务统一完成。

脱敏原始结果与日志 hash：`grok-acp-artifact-real-evidence.json`。原始测试数据库、凭据引用和运行目录留在私有任务工具目录，不提交。
