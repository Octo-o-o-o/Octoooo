# 08 · 完整织网 v1 运行手册

> 本手册使用公开占位符，不记录 owner 的真实 topic、token、IP、tailnet 域名或本机绝对路径。
> 截止 2026-08-28，launchd 部署包已生成并通过静态验证，但尚未在本机或 Mac mini 注册；真实
> 部署时机仍由 owner 决定。

## 1. 安全边界

- 网关默认只监听 `127.0.0.1`；只有需要局域网 Tab5/浏览器访问时才改为明确内网 IP。
- 若监听 `0.0.0.0` 或 `::`，必须同时设置 `OCTO_ALLOW_REMOTE=true`；这不是首选。
- HTTP/WebSocket 明文只用于可信局域网。跨越不可信网络时必须在 owner 控制的 HTTPS/WSS 入口后面。
- `.env`、SQLite、JSONL、备份与 launchd 日志都可能含私有数据，只保存在本机且权限从严。
- Surface 回发只能进入 `test-inbox`。任何时候都不得把它接到 shell、文件工具、网络工具或真实
  agent 会话。
- 本手册不会安装 hook、注册 launchd 或刷写 Tab5；这些动作都由 owner 在对应步骤显式执行。

## 2. 首次准备

要求 Node.js ≥20 与 pnpm 11。进入仓库后：

```sh
pnpm install --frozen-lockfile
cp .env.example .env
chmod 600 .env
pnpm build
```

若已有运行数据，再收紧默认运行目录；自定义路径按同样原则处理：

```sh
test ! -d data || chmod 700 data
test ! -d logs || chmod 700 logs
test ! -d backups || chmod 700 backups
test ! -f data/octoooo.sqlite || chmod 600 data/octoooo.sqlite
test ! -f logs/events.jsonl || chmod 600 logs/events.jsonl
```

分别用 `openssl rand -hex 32` 生成 `OCTO_SOURCE_TOKEN`、`OCTO_OWNER_TOKEN` 和可选的
`OCTO_CALLBACK_SECRET`，三者不得复用。不要把命令输出粘到日志、issue 或 Git。

本机开发保持：

```dotenv
OCTO_HOST=127.0.0.1
OCTO_URL=http://127.0.0.1:8787
```

Tab5 或同一局域网其他设备需要访问时，将两项都改为 Mac 的明确局域网 IP。Tab5 本身不运行
Tailscale，不能直接把普通 tailnet 地址当作它的 Wi-Fi 网关地址。ntfy 点击回调若经 Tailscale
Serve 暴露给 tailnet，应保持 HTTPS 且确认 Funnel 未启用。

## 3. 前台启动与健康检查

开发模式：

```sh
pnpm dev
```

生产构建模式：

```sh
pnpm build
pnpm start
```

另一个终端检查：

```sh
curl --fail --silent "$OCTO_URL/health"
```

期望响应：

```json
{"status":"ok","version":"1.0.0"}
```

停止前台进程用 `Ctrl-C`；网关处理 `SIGINT`/`SIGTERM` 后关闭 WebSocket 与 SQLite。

## 4. 配对、投递与查询

### Web Surface

浏览器打开 `$OCTO_URL/`。首次连接会显示六位配对码；核对正在操作的浏览器后批准：

```sh
pnpm exec tsx src/cli.ts pair approve <code> \
  --role surface \
  --scopes activity:view,activity:read,reply:create
```

未批准连接会在配对窗口过期后关闭。浏览器 token 只存于该浏览器的 localStorage。

### 发一条 Activity

```sh
pnpm exec tsx src/cli.ts send "hello" --title "Octoooo 测试"
```

也可直接调用 webhook：

```sh
curl --fail --silent --request POST "$OCTO_URL/v1/events" \
  --header "Authorization: Bearer $OCTO_SOURCE_TOKEN" \
  --header 'Content-Type: application/json' \
  --data '{"title":"Octoooo 测试","body":"hello"}'
```

### 无工具回程与路由解释

```sh
pnpm exec tsx src/cli.ts inbox
pnpm exec tsx src/cli.ts context
pnpm exec tsx src/cli.ts context home
pnpm exec tsx src/cli.ts context away
pnpm exec tsx src/cli.ts context dnd
pnpm exec tsx src/cli.ts why <activity-id>
```

`inbox` 只查询 Surface 回发；source 创建的 Activity 不会出现在这里。`why` 应同时给出“约束：”
与“偏好：”理由。

## 5. Surface 操作

### Mac 通知

前台启动：

```sh
pnpm surface:mac
```

首次运行会输出 `mac.pairing.required` 和配对码。批准命令的 JSON 响应包含设备 token；仅把它写入
本地 `.env` 的 `OCTO_MAC_DEVICE_TOKEN`，不要写进本文档。之后重启 adapter 应直接认证。

若安装了 `terminal-notifier`，可把其明确绝对路径写入本地 `OCTO_TERMINAL_NOTIFIER`；否则回落到
`osascript`，但回落通知不具备点击 acknowledgement。

### ntfy

只在 `.env` 同时配置 ntfy topic、callback base URL 与 callback secret 时启用。手机点击只把
`ntfy-mobile` delivery 记为 `acknowledged`，不会把 Activity 改为 `read`。topic 和 token 不应进入
Git；测试完成后按需轮换测试 topic。

### Tab5

构建、配对、P4/C6 刷写与实机验收见
[`firmware/tab5/README.md`](../firmware/tab5/README.md)。设备未到货前只认可构建证据，不认可上屏、
Wi-Fi、触摸或端到端结论。

## 6. Claude Code SessionEnd source 示例

示例与启用说明在 [`examples/claude-code/`](../examples/claude-code/README.md)。仓库只提供非活动的
`settings.json.example`，不会改 `~/.claude/settings.json` 或任何项目的 `.claude` 配置。

该 hook 一次会话只投递一次固定摘要，不读取 transcript、cwd 或最后回复。启用后在 Claude Code
`/hooks` 中核对配置来源；关闭时从实际 settings 文件删除对应条目即可。

## 7. 备份与校验

SQLite 使用在线 backup API，因此网关运行时也能获得包含 WAL 数据的一致快照。JSONL 复制只保留
截至读取时的完整换行记录；若恰遇半条追加，manifest 会记录
`omitted_partial_event_record=true`。默认保留最近 14 组，仅删除备份根目录内符合严格时间戳格式的
旧备份目录。

创建：

```sh
pnpm backup
```

输出中的 `backup` 是本次目录。每组包含：

- `octoooo.sqlite`；
- `events.jsonl`；
- `manifest.json`（大小、SHA-256、事件行数与时间）。

再次独立校验：

```sh
pnpm backup verify <backup-directory>
```

只有输出 `status=verified`、SQLite `integrity_check=ok`、JSONL 全行可解析且 SHA-256 一致时，才把
该目录视为可恢复备份。备份目录默认权限为 `700`，文件为 `600`。

## 8. launchd 部署到 Mac mini

这是 owner 协作点。先在目标 Mac mini 完成 §2、前台启动和 `pnpm gate`，再决定安装时机。
本方案是当前登录用户的 LaunchAgent：登录后自动启动，不是登录前运行的 root LaunchDaemon。

只渲染和校验 plist，不注册服务：

```sh
render_dir=$(mktemp -d)
pnpm launchd render "$render_dir/com.octoooo.gateway.plist"
/usr/bin/plutil -lint "$render_dir/com.octoooo.gateway.plist"
```

生成器优先使用当前 `PATH` 中的绝对 Node 路径；需要固定其他安装时先设置 `OCTO_NODE_PATH`。Node
大版本或安装位置变化后，应重新 `render` 并在维护窗口 `install --replace`。

owner 确认部署窗口后安装：

```sh
pnpm launchd install
pnpm launchd status
```

已有 plist 时默认拒绝覆盖；确认更新时使用 `pnpm launchd install --replace`，工具会先保留一份带
时间戳的旧 plist。常用操作：

```sh
pnpm launchd stop
pnpm launchd start
pnpm launchd restart
pnpm launchd status
```

卸载会 bootout 并删除生成的 LaunchAgent plist，但不删除仓库、`.env`、数据库、日志或备份：

```sh
pnpm launchd uninstall
```

### 自动拉起验收

1. `pnpm launchd status` 记录当前 `pid`；
2. 明确核对 PID 后执行 `kill -TERM <gateway-pid>`；
3. 等待至少 5 秒，再次运行 `pnpm launchd status`；
4. 新 PID 与旧 PID 不同，且 `$OCTO_URL/health` 返回 200，才算 kill 后自动拉起通过；
5. 目标 Mac mini 重启并完成用户登录后，再核验一次健康检查和重启前 Activity 状态。

本仓只验证了 plist 渲染与 `plutil`，没有替 owner 执行以上注册、kill 或重启步骤。

## 9. 日志与诊断

前台日志输出为 JSON。launchd 模式查看：

```sh
tail -n 100 logs/gateway.stdout.log
tail -n 100 logs/gateway.stderr.log
tail -n 100 logs/events.jsonl
```

SQLite 基础检查：

```sh
sqlite3 data/octoooo.sqlite 'PRAGMA integrity_check;'
sqlite3 data/octoooo.sqlite 'SELECT status, COUNT(*) FROM activities GROUP BY status;'
```

若 `.env` 使用了自定义路径，相应替换上面的默认路径。常见定位顺序：

1. `pnpm launchd status` 是否存在 PID、最近退出码是否为 0；
2. stderr 是否为缺少环境变量、权限过宽、端口占用或 provider inventory 错误；
3. `/health` 是否可达；
4. Surface 是否先收到 `hello`，再完成 `pair.request`/`auth`；
5. `logs/events.jsonl` 是否有同一 `correlation_id` 的创建、路由与状态事件；
6. `octo why` 是否能从 Ledger 解释目标。

浏览器设备 token 失效时，先清除该站点的 localStorage，再刷新。若原 device id 仍占用，使用新的
浏览器 profile 或清除 `octoooo.deviceId` 生成新 ID，再由 owner 批准；不要直接编辑 token hash。
Tab5 的 NVS 恢复另见固件说明。

## 10. 从备份恢复

恢复会替换权威状态，必须先选定同一组已通过 `pnpm backup verify` 的 SQLite 与 JSONL，并在维护
窗口执行。以下使用默认路径；自定义路径必须逐项替换，不要凭猜测操作。

1. `pnpm launchd stop`，确认 gateway 已退出；
2. 创建本地救援目录，并把当前数据库、WAL、SHM 与 JSONL **移动**进去保留回滚能力；
3. 把同一备份组的两个文件先复制到 `.restore` 临时名，再原子改名到目标；
4. 启动服务并复核完整性、健康检查和 Activity 状态。

示例：

```sh
pnpm backup verify <backup-directory>
recovery_dir=$(mktemp -d "$PWD/data/pre-restore.XXXXXX")
mv data/octoooo.sqlite "$recovery_dir/octoooo.sqlite"
test ! -e data/octoooo.sqlite-wal || mv data/octoooo.sqlite-wal "$recovery_dir/octoooo.sqlite-wal"
test ! -e data/octoooo.sqlite-shm || mv data/octoooo.sqlite-shm "$recovery_dir/octoooo.sqlite-shm"
test ! -e logs/events.jsonl || mv logs/events.jsonl "$recovery_dir/events.jsonl"
install -m 600 <backup-directory>/octoooo.sqlite data/octoooo.sqlite.restore
install -m 600 <backup-directory>/events.jsonl logs/events.jsonl.restore
mv data/octoooo.sqlite.restore data/octoooo.sqlite
mv logs/events.jsonl.restore logs/events.jsonl
pnpm launchd start
curl --fail --silent "$OCTO_URL/health"
sqlite3 data/octoooo.sqlite 'PRAGMA integrity_check;'
```

`recovery_dir` 是回滚副本，不会被脚本自动删除。若恢复失败，保持 gateway 停止，按相反方向移回
该目录中的原文件，再启动并核验；不要在服务运行时混用不同备份组的 DB/WAL/JSONL。

## 11. 本地 CI 等价门禁

一条命令运行 lint、typecheck、全部单测、端到端全链与生产构建：

```sh
pnpm gate
```

Tab5 属于独立 ESP-IDF 工程，P4 Stage 1、P4 Stage 2 与配套 C6 的构建命令及证据见
[`docs/review/tab5-evidence.md`](review/tab5-evidence.md)。硬件到货后还必须补照片、串口与触摸证据。
