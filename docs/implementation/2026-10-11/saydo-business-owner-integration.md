# SayDo 业务接线与部署配置

此记录描述 Anyvia 的 Owner/服务接线。Windows 命名管道、源端实际业务、模型 TLS fixture 与真实模型账户分别验收；本记录不替代这些证据。

## 服务边界

- Windows 服务组合在同一 SQLite 数据库装配 SayDo peer/key、业务、资料授权、候选权限与 Dispatch。Mac/Linux 的此命名管道业务入口返回明确不可用，不伪报已连接。
- `saydo-source:<connection UUID>` 由当前登记的 SayDo 对端解析；部署模型只能使用 `saydo-b1-model:` 命名空间。它们不借用 MCP 身份。
- Owner `/v3/owner/personal/saydo-business` 支持 list、model-info、register、run、status、revoke。登记必须使用源端原始 handoff；运行/状态读取绑定请求取消并重新检查 Owner 身份。
- 模型配置摘要、请求次数与保守费用上限供 Owner 明确核对；model-info 不返回凭据文件或凭据摘要。B1 要求分别授予源与模型接收资料的权限，并单独同意派生答案返回原 SayDo 实例。
- 新业务索引纳入 restore quarantine；删除事项会在同一事务擦除有索引及失去索引的加密业务对象。关闭 Gateway 会停止业务会话并等待清理。

## 私有部署配置

设置 `OCTO_SAYDO_B1_MODEL_CONFIG` 为私有配置文件的绝对路径。内容格式如下（示例不含实际凭据）：

```json
{
  "recipientId": "saydo-b1-model:personal",
  "credentialFile": "C:/private/anyvia/anthropic-key.txt",
  "maxOutputTokens": 1024,
  "maxCostMicros": 405120
}
```

凭据文件是独立私有文件，只含 API key。配置与凭据都由现有 private-fs 校验读取。模型使用既有版本固定的 Anthropic Messages 目标与价格证据编译器，不能通过 Owner 请求改变 URL 或模型。每请求限一次，输出上限 4096 tokens；费用配置必须覆盖编译器计算的保守上限，且价格证据不可过期。上述 405120 仅是 1024 输出 token 对应的当前编译器上限，实际以 model-info 返回为准。

启动时固定凭据摘要；运行前若文件内容变动则拒绝，不自动切换账户、刷新或重试。更换凭据需重启并重新核对目标及资料授权。缺少配置时仍可执行独立的候选业务，但 B1 不能执行。

## 本轮已执行验证

- `tests/saydo-business-wiring.test.ts`：私有配置/凭据漂移、事项删除擦除含孤立密文、HTTP 身份复检与连接断开取消，3 项通过。
- 与 `saydo-candidate-permissions`、`personal-controlled-reports` 联合运行：27 项通过。
- 接线阶段 root TypeScript 与限定文件 lint 通过；后续合同/UI生成后须再跑统一门禁。
- 真实 Gateway Node/Fastify 在 Mac 上确认 Owner 身份隔离与未配置平台返回 503；联合前述用例共 29 项通过。Windows 配置后的 200 路径另由 Windows 原生验收执行。

尚未据此宣称 Windows 原生、真实 Anthropic 账户、整个升级或部署通过。最终验收记录另附固定候选与测试日志。
