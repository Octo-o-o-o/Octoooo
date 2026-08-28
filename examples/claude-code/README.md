# Claude Code → Octoooo source hook 示例

本示例使用 Claude Code 官方 `SessionEnd` hook：一个会话真正终止时投递一条 Activity，而不是在
每个 turn 的 `Stop` 事件都推送。它只发送固定标题和枚举化退出原因，不读取或发送
`transcript_path`、`cwd`、session id、最后回复或任何对话正文。

当前 Claude Code hook 规范见
[官方 Hooks reference](https://code.claude.com/docs/en/hooks#sessionend)：`SessionEnd` 每个会话一次，
默认超时 1.5 秒；示例显式设置 10 秒，且该事件不能改变或阻止会话结束。

## 启用前准备

先确保 Octoooo gateway 可达，再在**启动 Claude Code 的环境**中提供：

```sh
export OCTOOOO_ROOT=/path/to/Octoooo
export OCTO_URL=http://127.0.0.1:8787
export OCTO_SOURCE_TOKEN=<same-strong-source-token-as-Octoooo>
export OCTO_HOOK_LABEL="Claude Code"
```

不要把真实 token 写进本目录的示例 JSON 或任何会提交的 settings 文件。若需要持久保存环境变量，
使用 owner 自己权限为 `600` 的私有环境文件或凭据管理方式。

把 `settings.json.example` 中的 `SessionEnd` 条目手工合并到以下任一位置：

- `~/.claude/settings.json`：用户级；
- 目标项目的 `.claude/settings.local.json`：项目本地且不提交；
- 目标项目的 `.claude/settings.json`：会被共享，启用前必须确认团队都接受该 hook。

本仓只交付 `.example`，不会替你修改任何现有 Claude Code 配置。Claude Code command hook 以当前
用户权限执行；启用前应读完脚本并在 `/hooks` 中确认加载来源。

## 无副作用测试

可先把 `OCTO_URL` 指向一个本地测试 server，并向脚本 stdin 传入官方格式的最小事件：

```sh
printf '%s' '{"hook_event_name":"SessionEnd","reason":"other"}' | \
  node "$OCTOOOO_ROOT/examples/claude-code/hooks/session-end.mjs"
```

正式测试后用 `pnpm exec tsx src/cli.ts inbox` 无法看到这条 source Activity；应在 Web/Mac Surface
或 Activity 数据中观察它。这个 source hook 只创建 Activity，和 Surface 回程的 `test-inbox`
是两条方向相反的路径。
