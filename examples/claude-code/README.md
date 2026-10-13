# Claude Code → Octoooo source hook 示例

本目录提供两个独立 command hook 示例。**首轮试用只合并 `Notification` / `permission_prompt`。**
不要顺手启用 idle、Stop，也不要把既有 `SessionEnd` 自动绑进首轮。

| 脚本 | 事件 | 发送内容 |
| --- | --- | --- |
| `hooks/permission-prompt.mjs` | `Notification` 且 `notification_type=permission_prompt` | 固定标题「Claude Code 需要确认」，固定正文「确认类型：permission_prompt」 |
| `hooks/session-end.mjs` | `SessionEnd` | 固定标题与枚举退出原因；**不**纳入本轮默认试用 |

两个脚本都不读取或转发 `message`、`title`、`transcript_path`、`cwd`、`session_id`、
`last_assistant_message` 或任何对话正文。`source` 仍由网关认证上下文写成 `webhook`，
脚本不加 `X-Octo-Source-Id` 或其它自报身份头。失败只写脱敏诊断；不重试、不以
`correlation_id` 去重。未知 Notification 类型以退出码 0 忽略。

当前 Claude Code hook 规范见
[官方 Hooks reference](https://code.claude.com/docs/en/hooks)。本机核验（2026-09-08）：
安装包 `@anthropic-ai/claude-code@2.1.259`（`/opt/homebrew/lib/node_modules/@anthropic-ai/claude-code`，
`claude --version` 同为 2.1.259）。发行物主要是 `bin/claude.exe`；从该二进制内嵌 Zod schema
`function Kl()` 读到 command hook 字段
`async:M().optional().describe("If true, hook runs in background without blocking")`，
另有 `timeout`、`statusMessage`。官方文档与该安装 schema 一致，故示例保留 `async: true`。
`async` 不等待命令结束。未执行真实 Claude 会话、未读取真实 settings、未向真实服务发送事件，
因此真实事件触发与异步丢送窗口仍未验证。

`async: true` 不等待传输完成，也不提供可靠投递：进程退出或会话结束仍可能丢掉未完成
发送。HTTP 响应丢失时结果未知，owner 收件箱提供找回路径。网络请求上限 5 秒；stdin
读取上限 32 KiB 且 5 秒有界。

## 启用前准备

先确保 Octoooo gateway 可达，再在**启动 Claude Code 的环境**中提供。`hooks/permission-prompt.mjs`
只读当前进程的 `process.env`，通过 `scripts/endpoint.mjs` 使用 `OCTO_HOST` / `OCTO_PORT` /
`OCTO_URL`；**不会**自动加载自定义 `.env` 或 `DOTENV_CONFIG_PATH`。`OCTO_URL` 必须与
`OCTO_HOST`/`OCTO_PORT` 指向同一监听端点；非默认端口必须同时导出 HOST 与 PORT，不能只设 URL。

```sh
export OCTOOOO_ROOT=/path/to/Octoooo
export OCTO_HOST=127.0.0.1
export OCTO_PORT=8787
export OCTO_URL=http://127.0.0.1:8787
export OCTO_SOURCE_TOKEN=<same-strong-source-token-as-Octoooo>
export OCTO_HOOK_LABEL="Claude Code"
```

若 `OCTO_HOST` 为 `0.0.0.0` 或 `::`（监听所有网卡，非 loopback），还须显式
`export OCTO_ALLOW_REMOTE=true`。不要把真实 token 写进本目录的示例 JSON 或任何会提交的
settings 文件。若需要持久保存环境变量，使用 owner 自己权限为 `600` 的私有环境文件或凭据
管理方式；hook 本身仍不会读取该文件，须在启动 Claude Code 的 shell 里导出。

把 `settings.json.example` 中的 **`Notification` / `permission_prompt` 条目**手工合并到以下
任一位置（保留你已有的其它 hooks，不要整文件覆盖）：

- `~/.claude/settings.json`：用户级；
- 目标项目的 `.claude/settings.local.json`：项目本地且不提交；
- 目标项目的 `.claude/settings.json`：会被共享，启用前必须确认团队都接受该 hook。

`SessionEnd` 条目仅作既有示例，首轮试用不要合并它。本仓只交付 `.example`，不会替你修改任何
现有 Claude Code 配置。Claude Code command hook 以当前用户权限执行；启用前应读完脚本并在
`/hooks` 中确认加载来源。

卸载：从同一 settings 文件删除本次加入的 `Notification` matcher（及你主动加入的
`SessionEnd` 条目），保留其余 hooks。

## 无副作用测试

可先把上述 `OCTO_HOST` / `OCTO_PORT` / `OCTO_URL` 指向一个本地测试 server：

```sh
printf '%s' '{"hook_event_name":"Notification","notification_type":"permission_prompt","message":"SECRET","title":"SECRET","transcript_path":"/secret.jsonl","cwd":"/secret","session_id":"secret","last_assistant_message":"SECRET"}' | \
  node "$OCTOOOO_ROOT/examples/claude-code/hooks/permission-prompt.mjs"
```

未知类型应被忽略（退出码 0，不发 HTTP）：

```sh
printf '%s' '{"hook_event_name":"Notification","notification_type":"idle_prompt"}' | \
  node "$OCTOOOO_ROOT/examples/claude-code/hooks/permission-prompt.mjs"
```

正式测试后用 `pnpm exec tsx src/cli.ts inbox` 无法看到这条 source Activity；应在 Web/Mac Surface
或 Activity 数据中观察它。这个 source hook 只创建 Activity，和 Surface 回程的 `test-inbox`
是两条方向相反的路径。
