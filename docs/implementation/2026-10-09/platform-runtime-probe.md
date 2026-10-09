# 跨平台运行环境只读预检

记录时间：2026-10-09。状态：**环境发现；不是 Anyvia 平台验证通过**。没有安装运行时、创建远端任务目录、修改 OctoDesk、系统、账户、钥匙串、SSH 配置或启动业务服务。

按用户维护的 `C:\Users\satan\Documents\Codex\2026-10-08\ssh-mac-windows-linux\outputs\Mac连接Windows与Linux指南.md` 操作，使用既有 `mac-octodesk-tail` 别名，显式 `BatchMode=yes`、`StrictHostKeyChecking=yes`、`ConnectTimeout=8`。未读取 shell 历史、账户秘密、SSH 私钥内容或钥匙串内容。

## 主线先前实际探测（由主 agent 提供，不冒称本 agent 重测）

| 环境 | 实际发现 | 不构成的结论 |
|---|---|---|
| Mac | 严格主机校验、BatchMode SSH 成功；macOS 27.2、arm64、Xcode 27.0、Swift 6.4 | 不证明已签名应用、Keychain、Anyvia 或原生模块运行通过 |
| Mac 非交互 PATH | 默认无 node/pnpm；两个明确候选 Node 路径中有一个报告 v26.8.2，当时未绑定路径 | 下方追加路径归属实测；不更改 PATH |
| WSL Ubuntu，用户 octoooo | Node v24.21.0；gcc、pkg-config、dbus-send 存在；libsecret-1.pc 不存在；当前 session `NameHasOwner org.freedesktop.secrets=false` | 不证明所有 Linux 桌面均无 Secret Service；不证明 Secret Service 正例可用 |

本表来源是主 agent 本轮工具实测的任务交接；原始日志由主线保存。下表和输出是本 agent 新的独立只读探测。

## Mac 追加实测

远端报告 UTC `2026-10-09T14:12:52Z`，用户 `wangyixiao`。

| 检查 | 实测结果 |
|---|---|
| `/opt/homebrew/bin/node --version` | `v26.8.2` |
| `/usr/local/bin/node` | 不存在或不可执行；没有读取目标内容 |
| `/Users/wangyixiao/.local/share/fnm/node-versions` | 目录不存在 |
| `/Users/wangyixiao/Library/Application Support/fnm/node-versions` | 目录不存在 |
| `/Users/wangyixiao/.fnm/node-versions` | 目录不存在 |
| `/Users/wangyixiao/.nvm/versions/node` | 目录不存在 |
| `/Users/wangyixiao/WorkSpace/Anyvia-complete-upgrade-20261009` | 不存在，也未创建 |
| `/Users/wangyixiao/WorkSpace` 所在磁盘 | `/dev/disk3s5`，Data 卷；可用 `260017504 KiB`，约 `248 GiB` |

Node 22 在以上明确的标准 fnm/nvm 版本目录内**没有被发现**。这不等于全机没有 Node 22；没有递归扫描家目录或读取用户配置来扩大结论。版本目录若存在，只会枚举一级子目录名。本轮四个目录均不存在。

第一次通过 PowerShell 标准输入发送只读 shell 脚本。Node、目录和目标路径结果均正常输出；最后 `df` 因尾行 CR 字符进入路径而返回 1。保留失败事实，不能把该整次执行记录成退出 0。随后用独立远端命令重试 `df`，退出 0，取得上述磁盘结果；未重试任何修改操作。

第一次执行输出（工具 chunk `b1c1a0`，退出 1；末行错误的 `\r` 为显式展示）：

```text
probe_utc=2026-10-09T14:12:52Z
user=wangyixiao
node_path=/opt/homebrew/bin/node v26.8.2
node_path=/usr/local/bin/node not_executable_or_absent
version_directory=/Users/wangyixiao/.local/share/fnm/node-versions
absent
version_directory=/Users/wangyixiao/Library/Application Support/fnm/node-versions
absent
version_directory=/Users/wangyixiao/.fnm/node-versions
absent
version_directory=/Users/wangyixiao/.nvm/versions/node
absent
isolated_target=/Users/wangyixiao/WorkSpace/Anyvia-complete-upgrade-20261009
target=absent
workspace_parent_disk_kib
df: /Users/wangyixiao/WorkSpace\r: No such file or directory
```

独立重试命令：

```powershell
& 'C:\Windows\System32\OpenSSH\ssh.exe' -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=8 mac-octodesk-tail '/bin/df -k /Users/wangyixiao/WorkSpace'
```

输出（工具 chunk `df4eb9`，退出 0）：

```text
Filesystem   1024-blocks      Used Available Capacity iused      ifree %iused  Mounted on
/dev/disk3s5   971298980 680281756 260017504    73% 7271369 2600175040    0%   /System/Volumes/Data
```

## 后续环境方案与未验证项

当前本地冻结验证组合使用 Node 22；Mac 的 Node 26 与 WSL 的 Node 24 仅被发现，不是本工程已验证的运行组合。后续平台任务应在独立任务目录建立明确版本的工具链和依赖，并在对应平台重建原生依赖；不可复制 Windows SQLite/原生二进制当作跨平台制品。此方案尚未执行。

Mac 隔离目标未占用且当前磁盘空间足以安排后续隔离环境准备，但未创建目录、复制源码、安装 Node/pnpm 或执行构建。空闲空间是瞬时观测，写入前需重新核查。没有触碰既有 `/Users/wangyixiao/WorkSpace/OctoDesk`。

Mac Keychain 仍需真实实现、签名/entitlements、运行账户及 GUI session 条件验证；本次没有调用任何 Keychain 操作。Linux 当前 WSL session 无 `org.freedesktop.secrets` owner，可作为不可用环境线索，不能替代真实 Secret Service 的解锁、取消、恢复和失败测试。未安装 libsecret 或 D-Bus 服务。桌面/移动系统入口、真机和完整 W03 验收均保持未完成。

## 主线追加：Mac 隔离 Node 22 已准备（2026-10-09 22:22）

在已确认不存在的新目录 `/Users/wangyixiao/WorkSpace/Anyvia-complete-upgrade-20261009/runtime` 中下载并解压官方 macOS arm64 Node 22.23.2 tar.gz。使用原 SSH 别名、BatchMode 和 StrictHostKeyChecking，curl 采用指南既有本机代理；未执行全局 installer、未更改 PATH/default、未改 OctoDesk。

发行来源：<https://nodejs.org/download/release/v22.23.2/>；官方校验清单：<https://nodejs.org/download/release/v22.23.2/SHASUMS256.txt>。目标 tar.gz SHA256 `61130f394c1630d211dd50aecc4353d379480f36d3ac913cd85dbba1aed585c6`，远端 `shasum -a 256 -c` 实际 OK。此处是 HTTPS 官方来源与 SHA256 校验，不冒称已验证 GPG 签名或最终 RC 供应链验收。

执行命令退出0，真实运行输出 version=v22.23.2、arch=arm64、platform=darwin、ABI=127；execPath=`/Users/wangyixiao/WorkSpace/Anyvia-complete-upgrade-20261009/runtime/node-v22.23.2-darwin-arm64/bin/node`。该目录目前仅运行时，不存在已安装/验收的 Anyvia 服务或签名 App；依赖、构建、Keychain、回归及真机交互仍未执行。

主线另只读执行 WSL `fnm list`，仅见 v24.21.0(default,lts-latest) 和 system；尚未准备 WSL 的 Node22。发现现有运行时不等于已验证完整Linux profile。
