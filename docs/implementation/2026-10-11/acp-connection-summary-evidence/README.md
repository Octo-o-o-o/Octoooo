# ACP 连接摘要与会话状态证据

本轮修复把连接页面的两种证据分开：当前有效受控会话显示运行中；已保存的完整正常结束回复显示历史任务往返。`end_turn` 不自动关闭原生会话。没有有效 Owner/连接租约、scope 进程/账户/传输证据或 policy 到期时不标为运行中。scope 结束后再次刷新连接显示已结束，已保存回复与历史摘要仍保留。

## 验证结果

- 5 个 Node 测试文件，21 项通过：managed ACP 生命周期、加密 SQLite/Dispatch 回复与过期读取、实际软件 ACP 子进程握手 HTTP、连接生命周期及恢复。
- Chromium、Firefox、WebKit 各 1 项浏览器测试通过；12 项因 `-t T07.877` 明确过滤未运行。涵盖未准备 → 运行中 → 完整回复 → 停止后保留历史，以及截断回复不可报告完成、单次同意和不重发。
- root TypeScript、web TypeScript、局部 ESLint 通过；Owner build 通过。
- 列表与 profiles 仅输出既有公开元数据和固定证据摘要；测试核对配置路径、凭据字段、prompt、reply、native session/runtime ID 未出现在普通列表/profile 响应中。列表投影不修改持久连接、不产生授权或派发。
- 原生操作后的父卡片刷新保留已加载页，避免把后续页当前请求组件卸载。

## 证据边界

`tests.log` 中 managed scope 生命周期使用软件 fixture，不是本次真实 Grok 账户执行。HTTP 握手测试启动实际独占 Node ACP 软件进程；持久化检查使用真实 SQLite/Vault/Dispatch。

`browser.log` 与三引擎截图是实际浏览器、实际 Owner bundle，ACP HTTP 响应由明确标识的 UI fixture 提供；它们验证显示与刷新行为，不冒充真实模型回复。`*-engine-and-bundle.json` 记录各浏览器版本与 bundle hash。截图中公开回复包含转义的 HTML 文本，未执行脚本。

此前主会话的真实 Grok 账户浏览器证据独立保留于 `../grok-owner-browser-evidence/`；本轮没有重发其请求，没有新消耗真实账户用量。尚未把本轮截图称为真实 Grok 账户的新截图或最终发布制品同 hash 验收。

初次浏览器启动因未指定已有浏览器缓存而未启动；指定现有 PLAYWRIGHT_BROWSERS_PATH 后通过。新增负例测试最初缺少测试事务、随后补齐；仅测试夹具修复。未安装任何浏览器或依赖，未 commit/push。
