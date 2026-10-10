# Grok Build ACP 真实 Owner 浏览器验收

独立公开测试库，实际 Chromium 156.0.8078.4、真实 Gateway 组合根与本机固定版本 Grok 1.0.50。使用已授权的本机 Grok 账户；真实凭据仅在宿主固定模型中继中使用，未拷入 Agent 子进程。没有 Playwright HTTP 拦截或替身模型。

第二轮通过：Owner 页面选择事项 → 核验受控原生会话 → 预览原话 → 明确同意单次订阅请求 → 发送 → 读取原生完整 `end_turn` 回复 → 派发 `acknowledged` → 首次设置识别 `currentRoundtrip: true`。公开回复为 `PUBLIC_OWNER_NATIVE_OK_73`。

第一轮真实来源同样完成，但前端契约遗漏 `acknowledged`，读取时触发 Owner 锁定。已修复为真实六种 Dispatch 状态，并将浏览器回归 fixture 改为 `acknowledged`。第一轮记录保留，没有重发其调用。第二轮使用新的独立库及新请求。两轮各一条来源请求；真实金额未知。

[机器证据](result.json)记录本次 Owner bundle hash、回执、runner 日志 hash；[页面截图](owner-native-reply.png)。这不是最终发布制品的同 hash 验收；最终完整门禁及日用切换另行记录。
