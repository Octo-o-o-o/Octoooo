# 2026-09-16 助手用量查询执行记录

依据 [用量方案](../plan/2026-09-16-assistant-usage-plan.md)。实施者是同一会话，本文是候选自检记录，不是独立验收。不写 token、serial、Team、入口域名或设备凭据。

## 1. 授权与范围

owner 于 2026-09-16 授权：安装到 iPhone Air、重启现网网关，并做完整验收。未装 Watch，未改 Funnel/serve、`.env*`、`firmware/`、`web/`。未 commit/push。未代替解锁手机或对 Siri / HomePod 说话。

## 2. 坐标

| 项 | 值 |
|---|---|
| HEAD | `f02781fca7889a250bb5bcb68829490a7b3cbfe9`（工作树含未提交用量增量） |
| 重启前网关 | pid 55158，`192.168.31.132:8788`，`DOTENV_CONFIG_PATH=.env.ai-passport` |
| 重启前中继 | pid 55159，`127.0.0.1:18810` → `http://192.168.31.132:8788` |
| 重启后网关 | pid 48122，同地址端口 |
| 重启后中继 | pid 48167，同地址端口 |
| Funnel | `:10000` → `127.0.0.1:18810`，未改 |
| 安装目标 | 实体 iPhone Air（iOS 27.0，开发者模式开），无线配对 |

## 3. 运维动作

1. 隔离备份：`OCTO_BACKUP_DIR=backups/usage-p2-20260916`，`pnpm backup` → `status=verified`，`event_records=1543`，目录 `backups/usage-p2-20260916/20260916T153448904Z-69a413f8`。独立 `pnpm backup verify` 同为 verified。exit 0。
2. 签名 Debug：`xcodebuild` iphoneos **BUILD SUCCEEDED / exit 0**；制品 `CFBundleShortVersionString=1.0.3`、`CFBundleVersion=4`。SSU 含「用量 / 查看用量」与 Anyvia/阿尼娅 同义词。
3. SIGTERM 旧 pid 55159 / 55158；用同一 env 与同一中继参数拉起。监听复核：网关 `192.168.31.132:8788`，中继 `127.0.0.1:18810`，`/health` 200。
4. `devicectl device install app` 装到 iPhone Air。`info.outcome=success`，bundle `org.octoooo.r6.apple`，设备侧 `version=1.0.3` / `bundleVersion=4`，exit 0。
5. `devicectl device process launch` 被拒：设备锁屏。需 owner 解锁后打开一次 App，Siri 才会吃到新快捷指令。

## 4. 现网探针（脱敏）

无凭据：

| 路径 | 结果 |
|---|---|
| 本机 `POST /v1/assistant/turns` | 401 `缺少设备认证` |
| 中继 `POST /v1/assistant/turns` | 401 `缺少设备认证` |
| Funnel `POST /v1/assistant/turns` | 401 `缺少设备认证` |
| Funnel `POST /v1/events` | 404 `设备入口不支持此请求` |
| Funnel WS 先收 `hello`，再发 `assistant.turn` | `error`：`设备入口仅支持查询与读态` |

带临时 surface 身份（查询后已 revoke，`revoked_at` 已写入）：

| 话语 | HTTP | intent / status | 要点 |
|---|---|---|---|
| 查看用量 | 200 | `usage.overview` / completed | `speech` 含已用比例与旧采样收尾；正文无账号原文 |
| 第一条详细说说 | 200 | `item.detail` / completed | `speech` 含窗口与已用比例 |
| 把第一条标为已读 | 200 | `activity.mark_read` / failed | `unsupported_target` |
| 查看未读事项 | 200 | `activities.unread` / completed | 仍可问事项 |

owner 用量事实 18 条，与助手列出的 18 项一致。查询未改采样。

## 5. 验收

| 项 | 状态 |
|---|---|
| 规则与 HTTP 用量（单元/契约） | 通过（此前 focused vitest） |
| 现网重启后用量查询 | 通过（临时设备，已撤销） |
| 无凭据边界 | 通过 |
| 制品安装 1.0.3 | 通过 |
| Siri / HomePod 说「阿尼娅用量」 | 待 owner：手机当时锁屏，远程 launch 被拒 |

## 6. 未越界

未改 Funnel/serve、`.env*`、`firmware/`、`web/`、`$HOME`。未 commit/push。未装 Watch。未从 Keychain/库表导出 iPhone token。备份写在隔离目录，未轮换默认 `backups/`。
