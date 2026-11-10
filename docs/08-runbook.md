# 08 · 完整织网 v1 运行手册

> 本手册使用公开占位符，不记录 owner 的真实 topic、token、IP、tailnet 域名或本机绝对路径。
> 当前软件状态与历史门禁分别见 [文档入口](README.md) 和 [主线核对](review/2026-09-27-main-reconciliation.md)。docs/10 是历史阶段，不能作为重复施工入口。r6 对象授权/分页与设备入口配置见 [合同](contracts/1.2.0/README.md) 和 [平台说明](profiles/r6-surfaces.md)。原生客户端源码在本仓 `surfaces/` 的相应平台工程；真实部署、来源、通知与实体设备的历史/未验边界分别记录，本手册不代替相应授权与验收。

## 1. 安全边界

- 网关默认只监听 `127.0.0.1`；只有需要局域网 Tab5/浏览器访问时才改为明确内网 IP。
- 若监听 `0.0.0.0` 或 `::`，必须同时设置 `OCTO_ALLOW_REMOTE=true`；这不是首选。
- HTTP/WebSocket 明文只用于可信局域网。跨越不可信网络时必须在 owner 控制的 HTTPS/WSS 入口后面。
- `.env`、SQLite、JSONL、备份与 launchd 日志都可能含私有数据，只保存在本机且权限从严。
- Surface 回发只能进入 `test-inbox`。任何时候都不得把它接到 shell、文件工具、网络工具或真实
  agent 会话。
- 本手册不会安装 hook、注册 launchd 或刷写 Tab5；这些动作都由 owner 在对应步骤显式执行。

## 2. 首次准备

要求 Node.js ≥22.13 与 pnpm 11。进入仓库后：

```sh
pnpm install --frozen-lockfile
pnpm env:init -- --env-file .env
pnpm build
```

`.env.example` 只作键名参考。已有 `.env` 时用 `env:init` 补缺键，默认不覆盖已有值；不要
`cp .env.example .env` 覆盖已有配置。

若已有运行数据，再收紧默认运行目录；自定义路径按同样原则处理：

```sh
test ! -d data || chmod 700 data
test ! -d logs || chmod 700 logs
test ! -d backups || chmod 700 backups
test ! -f data/octoooo.sqlite || chmod 600 data/octoooo.sqlite
test ! -f logs/events.jsonl || chmod 600 logs/events.jsonl
```

分别用 `openssl rand -hex 32` 生成 `OCTO_SOURCE_TOKEN`、`OCTO_OWNER_TOKEN` 和可选的
`OCTO_CALLBACK_SECRET`，三者不得复用。不要把命令输出粘到日志、issue 或 Git。也可以用本地
配置生成器补齐 gitignored 文件；它只打印键名和写入状态，不打印值，默认不覆盖已有键：

```sh
pnpm env:init -- --env-file .env
# 确认轮换 secret 或覆盖已有非 secret 参数时才加 --replace
```

生成器可接受 `--host`、`--port`、`--url`、`--db-path`、`--event-log`、`--devices-path`、
`--callback-base`。`--host`/`--port` 变更时会同步 `OCTO_URL`；已有 ntfy 但缺 callback 时会在
落盘前失败，必须显式传 `--callback-base`。已有 ntfy 在补齐 callback 后保留。文件权限为 `600`。
成功输出只含状态、键名、mode 和 `recovery` 状态，不含路径或值。pnpm 自身也有 `--env-file`，所以
工具参数前必须留 `--`，否则会变成 pnpm 去读那个文件。

### Fail-closed recovery 文件

更新既有 `.env` 成功时，旧内容会保留为同目录 `<env-file>.octoooo-recovery-<pid>-<random>`。JSON
输出只报告 `recovery: "retained" | "none"`，不会打印 recovery 路径或任何值。`.env.octoooo-recovery-*`
只属于 local-env 原子覆盖。

通用持久化启动、写入、备份校验、preflight 的 SQLite copy-check，以及备份 `.partial-*`
无论成功或失败，本次 owned 原路径都原地 retained：代码不按 pathname 做 rename、unlink、rmdir
或 rm，也不生成通用 `.octoooo-recovery-*`。身份匹配时保留原路径；changed/absent/indeterminate
会明确失败，且仍不删除或改写路径上的现有内容。成功或失败后都可能留下 tmp 目录（如
`octoooo-verify-sqlite-*`、`octoooo-preflight-sqlite-*`）和备份 `.partial-*`。目录应为 `0700`，
其中复制的 SQLite 应为 `0600`。它们不是可自动删除的垃圾。

owner 处理时先停 gateway，再逐个核对类型、权限、来源与内容：SQLite 用 `PRAGMA integrity_check`，
文本用只读比较。然后明确选择保留、按 §10 恢复，或手工删除。retained tmp/partial 必须逐个核验后
手工处理，禁止 glob 批删。禁止把 env recovery `source` 到 shell，禁止在服务运行时混用 main
DB/WAL/SHM/recovery。若不确定，保留文件并记录，不要猜。

启动或安装前应先做只读检查。它复用 `loadConfig()`，不会为了检查而迁移数据库或创建生产数据：

```sh
pnpm preflight
```

缺 secret、ntfy 缺 callback、目标端口被占、权限过宽或 SQLite 损坏时会失败。launchd install
会先跑带 `--require-build` 的同一检查；失败时不写 plist、不 bootstrap。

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

另一个终端检查（`pnpm env:init` 只写 `.env`、不导出变量，所以直接写出与 `.env` 中 `OCTO_URL`
一致的地址，默认为 `http://127.0.0.1:8787`）：

```sh
curl --fail --silent http://127.0.0.1:8787/health
```

期望响应：

```json
{"status":"ok","version":"1.0.0"}
```

停止前台进程用 `Ctrl-C`；网关处理 `SIGINT`/`SIGTERM` 后关闭 WebSocket 与 SQLite。

### 常驻前台进程与端点对齐（未注册 launchd 时）

未按 §8 注册 launchd 的主机，正式网关以 nohup 前台进程常驻：

```sh
nohup env DOTENV_CONFIG_PATH=<正式 env 文件> node --import tsx src/index.ts >> logs/<名称>.log 2>&1 &
```

每次启动写同名 `logs/<名称>.session.json`（pid、cwd、config、log、previous_pid、started_at、reason），重启时据此核对 PID，
先 `kill -TERM <pid>` 并确认端口释放再启动。Agent hook（`octo observe …`）必须指向同一个 env 文件。

默认端口被其他服务占用时，网关改用明确的局域网 IP 与空闲端口。此时仓库默认 `.env` 的 `OCTO_HOST`、`OCTO_PORT`、
`OCTO_URL` 必须与正式 env 文件一致：CLI 不带 `DOTENV_CONFIG_PATH` 时读默认 `.env`，端点不一致会打到占用该端口的
其他服务并得到 `bad-request`。只修改这三项并事先备份；不要把一份 env 文件整体覆盖到另一份。重启前按 §7 备份；
当已有 14 组备份时，为不触发保留轮换可临时设置独立的 `OCTO_BACKUP_DIR`。

## 4. 配对、投递与查询

### Web Surface

浏览器打开 `$OCTO_URL/`。首次连接会显示六位配对码；核对正在操作的浏览器后批准：

```sh
pnpm exec tsx src/cli.ts pair approve <code> \
  --target web-surface \
  --role surface \
  --scopes activity:view,activity:read,reply:create,quota:view
```

未批准连接会在配对窗口过期后关闭。浏览器 token 只存于该浏览器的 localStorage。
`devices revoke` 后，已打开的 Web 页会丢掉旧 token 并回到等待新配对码；不要把旧 token 写回浏览器。

### Android 手机或平板扫码配对

先配置手机能够访问、且证书受手机信任的设备 HTTPS 入口；Windows 简洁面板显示的
`https://127.0.0.1:8787` 仅属于电脑本机，不能作为手机地址。已有的独立设备 TLS 入口或经明确启用的
Tailscale HTTPS 入口均可使用；Tailscale 入口提供完整网关访问，仍依赖原有认证，手机也必须能访问该 tailnet。
在主人端“配对与设备”的“添加手机或平板”中输入该 HTTPS 根地址，显示二维码；二维码只包含地址，不包含
Owner 凭据或设备 token。手机选择“连接我的网关”→“扫描二维码”，核对地址并请求配对，再在主人端核对
设备名称与六位配对码后批准。扫码本身不授予权限。也可在手机配对页手动输入地址。

### 配额/用量投影（可选）

网关默认向本机官方客户端读额度，不再用 CodexBar 的自动网页或浏览器 cookie：

- Codex：只读启动 `codex app-server`，调用 `account/rateLimits/read`；登录仍由 Codex 自己保管。
- Claude：只读钥匙串或 `~/.claude/.credentials.json` 里的 `claudeAiOauth`，请求官方 `GET /api/oauth/usage`；
  没有这份登录态时才退回状态栏快照 `OCTO_CLAUDE_USAGE_FILE`（超过 15 分钟视为没有会话）。
- DeepSeek：官方 API key 读余额，平台登录仍有效时再读当日消费；余额/当日消费以
  `money:balance:*` / `money:today:*` 前缀窗口进入 usage facts（metric 复用 `token_count`，显示层按前缀格式化 ¥/$）。
- Kimi：`KIMI_CODE_API_KEY` 或官方 CLI 未过期 access token。
- Grok Build：先问 `grok agent stdio` 的 `x.ai/billing`，该方法不存在时改用官方 CLI 登录态的 billing 接口。
- Cursor / Grok Bot：只读 Cursor 本地会话查询 `cursor.com` 用量接口。
- GLM / ZCode：`Z_AI_API_KEY` / `BIGMODEL_API_KEY` / `ZHIPU_API_KEY` / `ZHIPUAI_API_KEY` / `GLM_API_KEY` 或本机一行 key 文件。
- Devin 及任何仍靠浏览器 cookie 的来源不再主动抓取；旧窗口保留并标为历史采样。

仅当 `OCTO_QUOTA_OFFICIAL=0` 时才回退 `OCTO_QUOTA_COMMAND` 采样命令（官方读数开启时该命令不会执行）。
采样按 `OCTO_QUOTA_INTERVAL_MS`（默认 300000，下限 60000）周期进行，单次超时 `OCTO_QUOTA_TIMEOUT_MS`
（默认 90000），超过 `OCTO_QUOTA_STALE_MS`（默认 max(3×interval, 900000)）未更新的窗口在投影里
标 `stale:true`。采样失败只更新 sampler 状态、保留历史窗口；`used_percent` 原样透传不钳制。
持有 `quota:view` 的 Surface 认证后收 `quota.sync`，采样成功或失败时收 `quota.updated`；
`GET /v1/quota` 接受设备 token + `quota:view` 或 owner token。官方读取与回退命令都不可用时这些接口照常工作，
projection 如实报告 `sampler.configured:false`。

旧设备 token 不含 `quota:view`：不会收到 quota 数据（REST 403），不会崩溃。升级走再批准——
owner `devices revoke` 后重新配对（Tab5 先擦 NVS 再配对）；scope 扩张必须留下 owner 确认的
pairing 事件，不做静默迁移。

### 语音输入 STT（可选）

`.env` 设置 `OCTO_STT_COMMAND`（命令行模板，必须含 `{wav}` 占位符）后，持 `reply:create`
的 Surface 可经 WS `audio.begin/chunk/end` 上传 pcm-s16le 语音；网关包成临时 WAV 执行识别，
stdout 文本按与 `reply.submit` 相同的路径进 `test-inbox`。`OCTO_STT_TIMEOUT_MS` 默认 60000。
未配置时 `audio.result` 报告 `unconfigured`，音频直接丢弃。音频只驻留内存，WAV 只写
`$TMPDIR/octo-stt-*`（0600）且识别后即删；上限：单帧 32KB、累计 1 MiB、会话 120s。
回程边界不变：只进 `test-inbox`，`side_effect_allowed=false`。

设备语音助手（带 `conversation_id` 的音频或 `assistant.turn`）复用同一识别配置，但识别文本进入助手查询，
不写 `test-inbox`；契约见 [voice-assistant.md](contracts/voice-assistant.md)，接入与验收见
[设备接入指南](profiles/voice-assistant-onboarding.md)。本机可用 whisper.cpp：

```dotenv
OCTO_STT_COMMAND=/opt/homebrew/bin/whisper-cli -m /path/to/ggml-base.bin -l zh -nt -np --prompt 以下是普通话的句子，使用简体中文。 -f {wav}
OCTO_STT_TIMEOUT_MS=30000
```

修改后重启网关，再核对：

```sh
DOTENV_CONFIG_PATH=.env pnpm exec tsx src/cli.ts voice doctor --wav sample.wav
DOTENV_CONFIG_PATH=.env pnpm exec tsx src/cli.ts voice status
```

`voice doctor` 只输出可执行文件名、占位符与实测结果，`--show-text` 才显示识别文字；`voice status`
读取运行中网关的最近识别成败。网关日志 `voice.audio` / `voice.turn` / `voice.confirm` 只含阶段、标识、字节数、
耗时与错误码，不含音频或转写。“进行中的任务”来自来源任务观测（本机会话扫描近 3 天 Claude/Codex/Cursor/Grok/官方 Kimi Code 与 ZCode、DeepSeek Harness、CodeBuddy、WorkBuddy、OpenCode、Qwen、Qoder，
加上 Claude/Codex/Cursor hook）。设备需要 owner 设置含来源身份 key 的 query grant
才能看到（`octo sources list` 查 key，`octo devices query-grant` 先预览再 `--apply`）；未授权或来源未上报时助手如实说明，不回退为未读事项。
新出现的 `dsh` / `opencode` / `codebuddy` / `qwen` 等来源要再写入对应身份 key。手动补扫：`octo observe sessions`。`OCTO_SESSION_SCAN=0` 关闭自动扫描。
无订阅百分比的本机用量走 `/v2/usage` 的 `token_count`（24 小时 / 7 天），不写入旧 `/v1/quota`。
用量查询与用量页同一授权：设备需 `quota:view`，显式 grant 还要写入用量 key；空 grant 与尚无采样都说「暂无用量采样」，助手只读、不重置额度。

### Web Surface 界面（2026-09-01 重设计）

浏览器打开 `$OCTO_URL/` 后是单页应用，视图：收件箱（未读/已读/关闭/回发）、仪表盘
（常亮扫视，Widget 可在设置中开关）、历史（已读与已关闭）、设置（皮肤/e-ink/诊断/
重置身份）。owner 打开 `$OCTO_URL/owner`，在设置页粘贴 owner token 解锁管理面（仅当前会话）后，追加：回发
记录（test-inbox）、设备管理（list/revoke/rotate、待批准配对一键批准）与 context
切换（home/away/dnd）。皮肤三选一（控制台/纸墨/磷光）+ 墨水屏低功耗模式，均即时
生效并本地持久化；详情页可看「为什么推给我」路由解释（owner）。

界面可安装为主屏应用（PWA）：应用外壳离线可用，但 `/v1/*` 与健康检查永远走网络，
前台 Web 仍不承诺后台 push，离屏通知继续由 ntfy/Mac 通知通道承担。

#### 可选设备与 AI 管理（2026-09-20 本地候选）

打开 `$OCTO_URL/owner` → 设置 → OWNER 管理面 → 设备，查看已配对设备、实际来源实例与配置清单。配置允许、已配对和实时连接分别显示；没有 WS 连接不证明设备离线，来源健康报告过期也不表示任务已停止。管理面无需打开或解锁，日常消息仍按既有配对默认权限运行。

- **暂停/恢复接入**：设备身份、token 与权限保留，暂停时 HTTP 返回 423，WS 用 `authorization_changed` 清除投影并保留凭据；父端暂停同时阻断依赖它的子设备。恢复后使用原凭据重连。撤销仍要求重新配对；再次批准新配对会清除旧暂停状态。
- **配置权限**：编辑 role 允许的 scopes，可套用只读模板；自定义范围选择事项来源、任务实例、用量 key 和是否包括历史。默认 legacy 范围只有明确勾选自定义后才被替换；explicit 授权不会自动退回 legacy。父端约束、弱屏呈现上限仍有效。保存收缩权限会失效旧会话/同步游标；旧表单提交返回 409，需刷新。
- **AI / 任务来源**：从真实观测列出 source/host/instance，按 source_id 暂停该来源的所有实例上报。不停止外部 AI、不删除历史、不停止独立用量采样；静态 `ai-*` Provider 不自动映射成可控制来源。新增 adapter/凭据仍按接入手册配置。

管理接口：owner token 访问 `GET /v2/owner/management`；`PUT /v2/owner/management/device/<id>` 接受 `enabled`、`scopes`、`grant` 的增量，须附清单中的 `binding_id` 和 `generation`；`PUT /v2/owner/management/source/<source-id>` 接受 `{ "enabled": false }` 或 `true`。清单保留完整 owner scopes，不走 legacy 用量字段裁剪；不返回 token/hash。接口不通过公网设备入口开放。开关与审计存于 SQLite，既有备份覆盖它们；Console 不直接改 YAML/env。

### 发一条 Activity

```sh
pnpm exec tsx src/cli.ts send "hello" --title "Anyvia 测试"
```

也可直接调用 webhook。下面的 `$OCTO_URL` 与 `$OCTO_SOURCE_TOKEN` 必须已在**当前 shell** 里设置
——`pnpm env:init` 只写 `.env`、不导出变量，干净终端里它们会展开为空 URL 与空 Bearer；不想让
token 进入 shell 历史时用上面的 CLI `send`（它自行读取 `.env`）：

```sh
curl --fail --silent --request POST "$OCTO_URL/v1/events" \
  --header "Authorization: Bearer $OCTO_SOURCE_TOKEN" \
  --header 'Content-Type: application/json' \
  --data '{"title":"Anyvia 测试","body":"hello"}'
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

`home` / `away` / `dnd` 只影响**之后新建**的 Activity，不会重放历史消息：

- `home`：新 Activity 只到 Web 与 Mac 本地呈现，不推 ntfy；
- `away`：新 Activity 只到 ntfy。未配置 ntfy 时不会凭空出现推送；
- `dnd`：不向任何外部 Surface 推送，只留 Activity 收件箱。

切回 `home` **不会**自动重投已经在 `away`/`dnd` 下创建的旧 Activity。前台 Web 不承诺后台 push。

### 设备列表、撤销与轮换

owner 使用 `OCTO_OWNER_TOKEN`：

```sh
pnpm exec tsx src/cli.ts devices list
pnpm exec tsx src/cli.ts devices rotate <device-id>
pnpm exec tsx src/cli.ts devices revoke <device-id>
```

`rotate` 的明文 token 只在这一次 JSON 输出中出现，随后只保存哈希。`revoke` 会使该设备的在线
session 立即失效；Web Surface 收到认证失败后会删除本地旧 token 并自动回到等待配对。list/revoke
输出不含 token 或 hash。

### 跨设备验收记录

用仓库内模板记录每台设备的 pairing / visible / read / reply / offline_sync / ntfy_ack，不要把
token、topic、IP 或绝对路径写进输入：

```sh
pnpm evidence:devices -- --input docs/device-evidence-template.json --output docs/private/device-evidence
```

输出是 `summary.json` 与 `summary.md`。仓库模板默认是 skipped/warning，不表示本轮已经跑过。
`class=physical` 的条目即使输入写成 pass，也会被降为 warning / ⚠️；自动 helper 不会把物理设备
标成 ✅。人工在真机上点过之后仍保持 ⚠️，直到 owner 亲自改记录。Playwright WebKit 条目不得写成
Safari/iPad 真机通过。

## 5. Surface 操作

### Mac 通知

`OCTO_MAC_DEVICE_ID` 是可选覆盖。未设置时，Mac Surface 用本机 hostname 规范化（trim +
lowercase）后的 SHA-256 前 12 个十六进制字符派生 `mac-<hash>`，避免多台 Mac 撞上同一默认
id。不要把原 hostname 写进日志或文档。每台 Mac 使用自己的 device id 和只存在该机 `.env`
的 `OCTO_MAC_DEVICE_TOKEN`；不要在多台机器之间复制同一 ID 或 token，也不要把真实值写入
文档或 Git。前台启动：

```sh
pnpm surface:mac
```

隔离 rehearsal 时改用 §12 的 `octo_rehearsal pnpm surface:mac`，不要在已有正式 `OCTO_*` 的 shell 里直接启动。

首次运行会输出 `mac.pairing.required` 和配对码。批准时必须指定 Mac 逻辑目标：

```sh
pnpm exec tsx src/cli.ts pair approve <code> --target mac-notification
```

JSON 响应里的 device token 只出现这一次；把它写入该 Mac 本地 `.env` 的 `OCTO_MAC_DEVICE_TOKEN`，
不要写进本文档。之后重启 adapter 应直接认证。

若安装了 `terminal-notifier`，可把其明确绝对路径写入本地 `OCTO_TERMINAL_NOTIFIER`；否则回落到
`osascript`，但回落通知不具备点击 acknowledgement。

### ntfy

只在 `.env` 同时配置 ntfy topic、callback base URL 与 callback secret 时启用。手机点击只把
`ntfy-mobile` delivery 记为 `acknowledged`，不会把 Activity 改为 `read`。topic 和 token 不应进入
Git；测试完成后按需轮换测试 topic。

#### 签名回调的 HTTPS 入口

`OCTO_CALLBACK_BASE_URL` 必须是手机可达的 HTTPS 地址；`127.0.0.1` 只适合本机测试。不要把网关的
HTTP 监听直接暴露到公网，而是在本机起只放行签名回调的代理，再由 owner 控制的 HTTPS 入口指向它：

```sh
nohup node scripts/callback-proxy.mjs <代理端口> http://<网关监听地址>:<端口> >> logs/callback-proxy.log 2>&1 &
tailscale funnel --bg --https=<独立端口> http://127.0.0.1:<代理端口>
```

代理只监听 `127.0.0.1`，只转发 `POST`/`OPTIONS /v1/callbacks/ntfy/<activity-id>/<signature>`（无查询串），
其余一律 404，签名仍由网关校验。Funnel 使用独立端口，不改已有 serve 配置。备份正式 env 文件后只改
`OCTO_CALLBACK_BASE_URL=https://<入口域名>:<独立端口>` 并重启网关。启用后经该 HTTPS 地址逐一确认
`/v1/owner/*`、`/v1/devices`、`/v1/test-inbox`、`/v2/owner/*`、`POST /v1/events`、`POST /v2/source-observations`、
设备 read/dismiss 与 mac 回调均为 404，伪造签名的 ntfy 回调为 401，并保存输出。回退：
`tailscale funnel --https=<独立端口> off`、停代理、还原 env 备份并重启。

#### 设备入口中继（原生 App 需要 HTTPS 时）

原生 App（如 `surfaces/mobile/apple`）只接受 `https` 网关地址。网关自带的设备 TLS 入口要求 owner 监听只绑 loopback，
会切断仍走局域网 HTTP 的 Tab5/Passport；此时改用本机设备入口中继，同一 HTTPS 入口同时承载设备与签名回调：

```sh
nohup node --import tsx src/device-relay.ts <中继端口> http://<网关监听地址>:<端口> >> logs/device-relay.log 2>&1 &
tailscale funnel --bg --https=<独立端口> http://127.0.0.1:<中继端口>
```

中继只监听 `127.0.0.1`，HTTP 只转发设备入口白名单（与 `OCTO_DEVICE_TLS_ENABLED` 入口相同：同步快照/增量、用量、来源观测、
事项列表与 read/dismiss、推送登记、文本助手 `POST /v1/assistant/turns` 与 `POST /v1/assistant/confirmations`）和 ntfy 签名回调；
WebSocket 只接 `/ws`，客户端文本帧与二进制帧都按 JSON 解析，
只放行 `pair.request`、`auth`、`activity.read`、`activity.dismiss`、`ping`，其余回 error 帧不转发。鉴权仍由网关完成，
配对批准与 grant 修改仍只在本机 owner 入口执行。启用后经 HTTPS 地址复测 owner/source/test-inbox/事件写入/配对批准均为 404、
无凭据设备路由为 401、无凭据 `POST /v1/assistant/turns` 为 401、带设备凭据的文本查询为 200 且含 `speech`、
WS 助手与音频消息被拒，并保存输出。回退：停中继（回调仍需时改回 `scripts/callback-proxy.mjs`）。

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

SQLite 使用只读连接上的 `serialize()` 得到一致 snapshot，再由同一 exclusive fd 写入备份文件，
因此网关运行时也能获得包含已提交 WAL 数据的快照。JSONL 复制只保留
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

owner 确认部署窗口后安装。install 会先执行 `preflight --require-build`；配置、端口、权限或
数据库检查失败时不会改 launchd 状态。

```sh
pnpm preflight -- --require-build
pnpm launchd install
pnpm launchd status
```

已有 plist 时默认拒绝覆盖。更新正在运行的服务时，**先显式停服**，再 preflight，最后
`install --replace`：

```sh
pnpm launchd stop
pnpm preflight -- --require-build
pnpm launchd install --replace
```

`install --replace` 要求目标端口已经空闲。未知占用者一律失败，且发生在任何 plist 写入、
bootout 或 bootstrap 之前。不要对未知占用端口的进程执行 stop；若占用者是本服务，必须先
`pnpm launchd stop` 再安装。工具会先保留一份带时间戳的旧 plist。常用操作：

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

1. `pnpm launchd status` 输出的 `running` / `pid` / `state`（该摘要不含退出码；最近退出码用
   `launchctl print gui/$(id -u)/com.octoooo.gateway | grep -i 'last exit'` 查看）；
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
3. 用 `pnpm backup prepare-restore` 生成净化副本：撤销全部恢复设备、替换旧 token hash，清除配对 challenge、对象授权、sync 快照/cursor 和推送注册；
4. 把净化副本的两个文件先复制到 `.restore` 临时名，再原子改名到目标；
5. 启动服务并复核完整性、健康检查和 Activity 状态；所有设备必须由 owner 重新配对与授权。

示例：

```sh
pnpm backup prepare-restore <backup-directory> <new-prepared-directory>
recovery_dir=$(mktemp -d "$PWD/data/pre-restore.XXXXXX")
mv data/octoooo.sqlite "$recovery_dir/octoooo.sqlite"
test ! -e data/octoooo.sqlite-wal || mv data/octoooo.sqlite-wal "$recovery_dir/octoooo.sqlite-wal"
test ! -e data/octoooo.sqlite-shm || mv data/octoooo.sqlite-shm "$recovery_dir/octoooo.sqlite-shm"
test ! -e logs/events.jsonl || mv logs/events.jsonl "$recovery_dir/events.jsonl"
install -m 600 <new-prepared-directory>/octoooo.sqlite data/octoooo.sqlite.restore
install -m 600 <new-prepared-directory>/events.jsonl logs/events.jsonl.restore
mv data/octoooo.sqlite.restore data/octoooo.sqlite
mv logs/events.jsonl.restore logs/events.jsonl
pnpm launchd start
curl --fail --silent http://127.0.0.1:8787/health   # 按 .env 的 OCTO_URL 替换
sqlite3 data/octoooo.sqlite 'PRAGMA integrity_check;'
```

禁止直接启动旧备份数据库：备份内的撤销水位也会回滚，不能保证撤销后设备保持失效。原备份不被改写；`restore.json` 记录净化副本的 SHA256。JSONL 作为历史审计保留，不用于恢复授权。

`recovery_dir` 是回滚副本，不会被脚本自动删除。若恢复失败，保持 gateway 停止，按相反方向移回
该目录中的原文件，再启动并核验；不要在服务运行时混用不同备份组的 DB/WAL/JSONL。

## 11. 本地 CI 等价门禁

一条命令运行 lint、typecheck、全部单测、真实 Chromium smoke、端到端全链与生产构建：

```sh
pnpm gate
```

`pnpm test:browser` 会启动临时隔离 Gateway，并用 Playwright Chromium 实际打开 `web/index.html`。
`pnpm test:browser:all` 按 named project 依次跑 Chromium、Firefox、WebKit；缺引擎或启动失败必须
失败，不可 skip。WebKit 结果只证明 Playwright WebKit 构建，不是 Safari/iPad 真机。

安装与运行使用同一 `PLAYWRIGHT_BROWSERS_PATH`。未显式设置时，Vitest 与下面的安装命令都默认仓库
内 `.playwright-browsers`；已 export 自定义路径时，安装和 `pnpm test:browser*` 都必须带**同一个**
变量，不要混用 Playwright 全局 cache。

```sh
PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-.playwright-browsers}"
export PLAYWRIGHT_BROWSERS_PATH
pnpm exec playwright install chromium
pnpm exec playwright install firefox
pnpm exec playwright install webkit
pnpm test:browser
# 三引擎：pnpm test:browser:all
```

该命令必须能真正启动对应引擎。Grok/Seatbelt 等会拦截 Mach bootstrap 的沙箱里，浏览器可能
以 `SEGV_ACCERR` 退出；这不是测试降级，换到未沙箱化的本机终端再跑同一条命令。

浏览器测试失败时只保留可诊断文本；不会写出 device token、source/owner token 或真实私有地址。

## 12. 隔离 rehearsal profile 与独立 HTTPS 入口

跨设备预演必须使用隔离数据，不要复用默认 `.env` / DB / JSONL / backups。`pnpm preflight` 会清空
继承的全部 `OCTO_*` 再读 env 文件；Gateway / CLI / Mac Surface / backup 则只填充**尚未存在**的键。
因此不能只 `export DOTENV_CONFIG_PATH`：当前 shell 里已有的正式 `OCTO_*`（含 ntfy）会继续生效。

做法：用 `env -i` 开清洁子进程，只保留 `PATH`/`HOME`/`TMPDIR`，再交给 rehearsal 文件填全部
`OCTO_*`。不要只删几个已知变量，也不要在父 shell 里 `export`/`source` rehearsal 的 token。
不要从 `.env.example` 复制覆盖已有文件。默认不启用 ntfy。

先选一个经 `preflight` 确认可绑定的 loopback 空闲端口，再生成 gitignored `.env.rehearsal`。
`env:init` 不管理备份目录；把 `OCTO_BACKUP_DIR` 写进**同一文件**，这样 preflight 与运行时看到
同一 rehearsal 备份路径，不会写进默认 `backups/`。

每个相关终端都定义同一个包装函数，所有服务 / CLI / Mac / 备份 / 健康检查都走它：

```sh
pnpm env:init -- --env-file .env.rehearsal \
  --port <空闲端口> \
  --url http://127.0.0.1:<空闲端口> \
  --db-path data/rehearsal.sqlite \
  --event-log logs/rehearsal-events.jsonl
grep -q '^OCTO_BACKUP_DIR=' .env.rehearsal \
  || printf 'OCTO_BACKUP_DIR=backups/rehearsal\n' >> .env.rehearsal
chmod 600 .env.rehearsal

octo_rehearsal() {
  env -i \
    PATH="$PATH" \
    HOME="$HOME" \
    TMPDIR="${TMPDIR:-/tmp}" \
    DOTENV_CONFIG_PATH=.env.rehearsal \
    "$@"
}

octo_rehearsal pnpm preflight
octo_rehearsal pnpm dev
```

另一个终端重复定义 `octo_rehearsal`（不要 export 父 shell 的 `OCTO_*`）：

```sh
octo_rehearsal() {
  env -i \
    PATH="$PATH" \
    HOME="$HOME" \
    TMPDIR="${TMPDIR:-/tmp}" \
    DOTENV_CONFIG_PATH=.env.rehearsal \
    "$@"
}

curl --fail --silent "http://127.0.0.1:<空闲端口>/health"
octo_rehearsal pnpm exec tsx src/cli.ts send "rehearsal hello" --title "rehearsal"
octo_rehearsal pnpm exec tsx src/cli.ts inbox
octo_rehearsal pnpm exec tsx src/cli.ts pair approve <code> --target web-surface
octo_rehearsal pnpm surface:mac
octo_rehearsal pnpm backup
octo_rehearsal pnpm backup verify <backup-directory>
```

`.env.rehearsal` 与 rehearsal DB/JSONL/`backups/rehearsal` 均不得入库。`grep -q` 只判断键名是否
存在，不要 `cat`/`source` 该文件。`env:init` / `preflight` 的输出只含键名和状态。

### 端口冲突

不要假定 `8787` 或 `18787` 空闲。`pnpm preflight` 会尝试绑定 `OCTO_HOST:OCTO_PORT` 并立即释放。
若报告目标端口被占用，换一个空闲 loopback 端口，并同步修改 `OCTO_PORT` 与 `OCTO_URL`。不要去
停止占用该端口的既有进程。

### HTTPS 入口：独立根路径，本轮不改网络

产品页面、静态资源和 `/ws` 都挂在 **HTTP(S) 根路径**。不要把网关挂到任意子路径后再指望
`/ws` 或 `/styles.css` 自动可用。

现有 Tailscale Serve / Funnel 属于已有环境，**本轮禁止执行网络变更**：不要运行
`tailscale serve` / Funnel 安装或重置命令。若使用既有 HTTPS 入口：

1. 只读核对该入口是独立 root listener，而不是某个子路径；
2. 确认其对 tailnet-only 之后才分享给自己的设备；
3. 不要把私有域名或完整 status 贴进 Git。

同一可信 LAN 的临时 `http://<局域网IP>:<port>/` 仅限 owner 本人设备、明文、不开放公网，也不能
替代 HTTPS 入口。Tab5 没有 Tailscale，不能把普通 tailnet 地址当作它的 Wi-Fi 网关地址。

本手册不会替你执行 `tailscale serve`、Funnel、launchd 注册或真实 ntfy 推送。

## 13. 现有设备测试矩阵

下列步骤一律用 §12 的 `octo_rehearsal` 包装函数，不要只设 `DOTENV_CONFIG_PATH`。
手机 / Pad / Windows 只需浏览器，不要求安装 Node。
前台 Web 不承诺后台 push。WebKit 只是兼容预演；Safari / iPad / Harmony 真机仍由 owner 补证据。

| 设备 | 怎么测 | 本轮默认状态 |
|---|---|---|
| MacBook Pro | 本机 Chromium/Firefox/WebKit 或系统浏览器打开 rehearsal 根路径；可选 Mac 通知 adapter | 软件可测；物理证据 skipped |
| Mac mini | 浏览器打开同一 rehearsal 根路径。launchd 注册不在本轮执行 | 软件可测；真实注册 skipped |
| Windows | 只需浏览器打开 HTTPS 根路径或可信 LAN 的临时 HTTP | 未做现场证据，skipped |
| iPad Pro | 只需 Safari 打开入口。Playwright WebKit ≠ 本机 Safari | 未做现场证据，skipped |
| MatePad / Harmony / Android 手机平板 | companion 壳或浏览器打开入口 | 未做现场证据，skipped |
| GM800 安卓智慧屏 | 只装 `display` flavor（`org.octoooo.r6.display`），不要装 companion 手机/平板 APK；局域网网关 HTTP 仅 RFC1918 | 软件已分身份；真机日用未记为通过 |
| GM800 Linux 智慧屏 | 独立配对；`octo pair approve … --preset weak-display`；不要走 Web 默认批准 | 已配对、四页可翻真实投影；屏上语音已接，等真人说话 |
| Tab5 | 固件只构建与核验 manifest，不刷写 | 通用构建有；实机 skipped |
| Apple Watch / Apple TV / 音箱 / 其他 ESP32 | 未接入 | 明确未接入，skipped |

### 双 Web 预演（期望）

1. **双 Web 配对**：两个浏览器 context/窗口打开 rehearsal 根路径，分别批准 `--target web-surface`。未批准的窗口不应出现 Activity。
2. **投递**：`octo send` 一条明确标为测试的 Activity；两个窗口都看到同一标题。
3. **≤2s 已读**：一处点「标为已读」，另一处在 2 秒内旧卡片消失。
4. **reply → inbox**：在 Web 回发测试文本，然后 `octo inbox` 只能看到这条回复，看不到 source Activity。
5. **离线恢复**：关掉其中一个窗口，另一处标已读；重新打开后旧卡片必须消失。
6. **刷新**：刷新后仍显示同一 device id、无需重新配对，未读仍在。
7. **撤销后重配**：`devices revoke <id>` 后该窗口回到等待配对；批准新码后能再收显。
8. **网关重启持久化**：停掉 rehearsal 网关再按同一 profile 启动，已配对窗口重连后看到权威状态，而不是离线前的旧 DOM。
9. **backup verify**：`octo_rehearsal pnpm backup` 再 `octo_rehearsal pnpm backup verify <dir>`，输出 `status=verified`。备份目录必须是 rehearsal 文件里的 `OCTO_BACKUP_DIR`，不要写入默认 `backups/`。

context 切到 `away`/`dnd` 后再 `send`，home 的 Web **不应**出现这条新 Activity；切回 `home` 也不会把刚才那些消息补投过来。

Tab5 属于独立 ESP-IDF 工程，P4 Stage 1、P4 Stage 2 与配套 C6 的构建命令及证据见
[`docs/review/tab5-evidence.md`](review/tab5-evidence.md)。硬件到货后还必须补照片、串口与触摸证据。

## r6 多设备候选

设备入口、推送、共享语义、逐设备安装/恢复与实机待验矩阵见 [r6 surfaces](profiles/r6-surfaces.md)。候选软件结果与实际已安装版本分别报告；禁止把旧固件历史当成本候选实机证据。

原生 Apple / Android / HarmonyOS / 手表工程自 2026-09-15 起位于主仓 [surfaces/](../surfaces/README.md)（原 `~/WorkSpace/AI_Monitor-r6-20260912-01a095b3`），入口 `bash surfaces/scripts/verify-surfaces.sh --platform <apple|android|harmony|watches> --mode mock`；制品目录仍在原候选位置，经 `surfaces/artifacts` 符号链接访问，不入库。

安卓智慧屏制品是 `:app:assembleDisplayDebug`，包名 `org.octoooo.r6.display`，配对码标签「Anyvia 智慧屏」。主人端批准时按弱面给 `activity:view` / `activity:read` / `quota:view`，不要给 reply 或执行。`--preset weak-display` 会接着写入一份**实时** query grant（当前来源身份 key + 用量 key + 事项来源，`include_history`），锁屏任务、用量页和语音查询共用；不要复制另一台智慧屏的历史 activity id / 单任务 key。已配对设备补授权：`octo devices query-grant <id> --live` 预览，`--live --apply` 写入。companion 制品 `:app:assembleCompanionDebug` 仍是手机/平板，不要装到 GM800。

同机 Ubuntu 面是另一台弱屏（库存 `gm800-smart-display-linux`，标签「Anyvia 智慧屏 Linux」）。批准必须显式弱屏范围，不要点 Web 通用批准，也不要用 CLI 默认 scopes（二者都带 `reply:create`）：

```text
octo pair approve <code> --target web-surface --preset weak-display
octo devices query-grant <id> --live --apply   # 已配对设备补同一份实时授权
```

Linux 客户端与真机能力门见 [方案](plan/2026-09-21-gm800-linux-display-plan.md)。2026-09-21 Ubuntu `eth0` 为 `192.168.31.13`，已向本机网关 `192.168.31.132:8788` 取到 HTTP 200。`anyvia` 跑过 `/tmp/fb_probe`（Qt 5.15 LinuxFB），**不是**四页客户端或配对通过。

继续（设备保持 Ubuntu，串口 `/dev/cu.usbmodem114201`）：

1. 看屏：应是红/绿/蓝/浅灰四带，中央「Anyvia LinuxFB」。红带若在物理底，记为相对 fb 倒装。
2. 对着设备说话后再采 `arecord -D hw:0,0 -f S16_LE -r 16000 -c 4`；空闲 RMS≈33 不算通过。原生是 4 声道，上传前要真实下混。
3. 点屏做九点（`gslX6801` / `event2`）。Wi-Fi `.ko` 仍缺，继续用网线。
4. 批准仍必须 `--preset weak-display`。不要装桌面。
