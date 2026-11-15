# Antigravity 生命周期与提问观测 Hook（可选）

Anyvia 默认已通过本机会话扫描读取 `~/.gemini/{antigravity,antigravity-cli,antigravity-ide}` 下的会话摘要与子代理层级。
若希望在 Antigravity 发起 `ask_question` 或回合开始/结束时即时推送状态更新与提醒，可按需启用此非阻塞观测 hook。

## 边界说明

- `hooks/observe.mjs` 立即向 `stdout` 输出 `{}` 并退出，不会拦截工具调用或修改审批决定。
- `antigravity-hook` 仅读取 `conversationId`、`hookEventName`、`toolCall.{id,name}` 与结束状态（`terminationReason` / `fullyIdle`），忽略用户输入、工作区路径与工具参数。
- 提醒事项仅作观察通知；关闭或标记已读不会替你在 Antigravity 中回答问题。

## 配置方式

1. 先在仓库根目录完成一次构建（确保 `dist/cli.js` 存在）并配置好本机 Gateway 的观察凭据（见根目录 `docs/08-runbook.md`）。
2. 将 `hooks.json.example` 中的 `/ABSOLUTE/PATH/TO/Octoooo` 替换为本仓库绝对路径，合并到所需宿主的 `hooks.json`：
   - Antigravity App：`~/.gemini/antigravity/hooks/hooks.json`
   - Antigravity CLI：`~/.gemini/antigravity-cli/hooks/hooks.json`
   - Antigravity IDE：`~/.gemini/antigravity-ide/hooks/hooks.json`（或工作区 `.agent/hooks/hooks.json`）
