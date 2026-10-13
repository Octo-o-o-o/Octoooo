# 2026-09-16 Siri / 快捷指令执行记录（P2 部分）

依据 [方案](../plan/2026-09-16-siri-shortcuts-plan.md) 与 [IMPL-PROMPT](../plan/2026-09-16-siri-shortcuts-plan-IMPL-PROMPT.md)。实施者是同一会话，本文是候选自检记录，不是独立验收。不写 token、serial、Team、入口域名或设备凭据。

## 1. 授权与范围

owner 于 2026-09-16 确认：把签名 Debug 装到 **iPhone Air**，并由 owner 用手机 Siri 与 HomePod 自测。本段只做重启网关/中继、安装与无凭据公网探针。未装 Watch，未改 Funnel/serve，未代替开启 HomePod 个人请求，未做 S1–S4 / A1–A5 / A7 取证。

## 2. 坐标

| 项 | 值 |
|---|---|
| HEAD | `1e49fcaf3ad34f89ba6a46a0174aa153b266c792`（工作树含未提交 P0/P1） |
| 重启前网关 | pid 6359，`192.168.31.132:8788`，`DOTENV_CONFIG_PATH=.env.ai-passport` |
| 重启前中继 | pid 97270，`127.0.0.1:18810` → `http://192.168.31.132:8788` |
| 重启后网关 | pid 55158，同地址端口 |
| 重启后中继 | pid 55159，同地址端口 |
| Funnel | `:10000` → `127.0.0.1:18810`，未改 |
| 安装目标 | 实体 iPhone Air（iOS 27.0，开发者模式开），无线配对 |

## 3. 运维动作

1. 隔离备份：`OCTO_BACKUP_DIR=backups/siri-p2-20260916`，`pnpm backup` → `status=verified`，`event_records=1534`，目录 `backups/siri-p2-20260916/20260916T113116915Z-2d2f2e8a`。独立 `pnpm backup verify` 同为 verified。exit 0。
2. SIGTERM 旧 pid 6359 / 97270；用同一 env 与同一中继参数拉起新进程。监听复核：网关 `192.168.31.132:8788`，中继 `127.0.0.1:18810`。
3. 签名制品 `/tmp/anyvia-siri-derived/Build/Products/Debug-iphoneos/Octoooo.app`（树 SHA256 `1e529abef4bb9816de3919a1a6db24bb15eae411afd61ef5eae29be4ca6bd6bc`，15 文件）经 `devicectl device install app` 装到 iPhone Air。`info.outcome=success`，bundle `org.octoooo.r6.apple`，exit 0。
4. `devicectl device process launch` 拉起 App，outcome success。

## 4. 无凭据探针（脱敏）

均不带设备 token：

| 路径 | 结果 |
|---|---|
| 本机 `POST /v1/assistant/turns` | 401 `缺少设备认证` |
| 中继 `POST /v1/assistant/turns` | 401 `缺少设备认证` |
| Funnel `POST /v1/assistant/turns` | 401 `缺少设备认证` |
| Funnel `POST /v1/events` | 404 `设备入口不支持此请求` |
| Funnel WS 先收 `hello`，再发 `assistant.turn` | `error`：`设备入口仅支持查询与读态` |

带凭据 200+`speech` 未做：owner 未当场提供设备 token，且不从本机 Keychain/库表导出。

## 5. 验收

| 项 | 状态 |
|---|---|
| A1–A5 | 待 owner（手机 Siri / HomePod 自测） |
| A6 | 未通过（CP-1：`eslint .` 被越界 `anyvia-site` 挡住；`vitest` 1 条 HEAD 固件更名残留） |
| A7 | 待 owner；Info.plist 仅登记阿尼娅/安妮娅/阿妮亚（installd 上限 3，隧道未进别名） |

## 6. 快捷指令未登记（二次安装）

owner 在「快捷指令」搜 Anyvia 为空。根因：`AppShortcutsProvider` 只编进 Extension，主 App 没有 `Metadata.appintents`，系统不登记。已把同一套 Intent 源编进主 App，别名改为文档要求的字典格式，签名重装到 iPhone Air。`xcodebuild` iphoneos **BUILD SUCCEEDED / exit 0**；`devicectl install` exit 0。主包现含 `Metadata.appintents`（`AnyviaShortcuts`）。当时设备锁屏，远程 launch 被拒，需 owner 解锁后打开一次 App 再搜快捷指令。

owner 回报「所有快捷指令」色块里仍无 Anyvia。那是用户自建指令列表，不是 App Shortcuts。另外主包 SSU 当时只有 `locale: en`，Extension 还保留第二份 `AppShortcutsProvider`。已改为开发语言 `zh-Hans`、补 `AppShortcuts.xcstrings`、Extension 不再编译 Provider、版本 `1.0.1 (2)`，签名重装并成功 launch。owner 确认快捷指令流程已通。随后发现 1.0.1 的 SSU `+applicationName` 只有 `Anyvia`，中文别名未进入语音模型。已去掉会冲掉别名的 `InfoPlist.strings`，版本 `1.0.2 (3)` 的 SSU 含 Anyvia/阿尼娅/安妮娅/阿妮亚（中英 locale），签名重装并 launch。产品中文名「隧道」仍未进别名（系统最多 3 个）。未 commit。

## 7. 未越界

未改 Funnel/serve、`.env*`、`firmware/`、`web/`、`$HOME`。未 commit/push。未装 Watch。未开启 HomePod 个人请求。备份写在隔离目录，未轮换默认 `backups/`。
