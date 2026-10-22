# Local Gateway, Web and client delivery

> **AF00–AF08 当前候选**：下文 09-27 的 Developer ID / 公证与发布安排是历史制品证据，不能用于本次变更后的制品。本次候选只做本地 ad-hoc 打包和隔离安装走查；完整状态、最新制品路径和缺口见 [AF 执行记录](review/2026-09-29-modular-foundation-execution.md)。候选已于 2026-09-30 以 a700203 提交并于 2026-10-01 合入 main（含 Windows 桌面运行时），已推送 origin/main、未公开发布，也未替换日用实例。

## 新用户安装（2026-09-27 本地候选）

**普通 Mac 用户首选菜单栏 App + 内嵌完整面板；开发者/无桌面环境保留离线 npm 包。** 当前已有通过 Developer ID 签名和 Apple 公证的 macOS arm64 DMG，尚未公开 GitHub Release、官网安装包、EXE、Homebrew tap 或 npm registry 发布。根包仍为 `private: true`，不要猜测 npm 包名安装。

| 方式 | 当前判断 |
|---|---|
| macOS App / DMG | 普通用户首选：自带官方 Node、原生 SQLite、网关和 Web；无需终端、源码或用户 Node。当前只实测 Apple Silicon 本地候选 |
| 按平台构建的 npm `.tgz` | 适合开发者/无桌面主机；仍需 Node 22.13–22.x（含 npm），包内原生依赖必须匹配 OS/CPU/ABI |
| Homebrew | 后续可用 cask 分发同一个正式签名 App；无需再维护第二套服务生命周期。缺稳定下载地址与正式发布前不生成空 Formula |
| Windows EXE | 未签名候选已回传（`artifacts/windows-return-327845ce/`）并于 2026-10-01 合入 main（`surfaces/desktop/windows`、`scripts/build-windows.ps1`、CI `windows-desktop.yml`），Windows 11 x64 宿主验证见 [验证记录](2026-09-27-windows-validation.md)；签名与干净机器验收仍未完成。不能把 POSIX 权限代码或 Mac DMG 当作 Windows 支持 |
| Docker | 适合远程 API 服务；观察本机 Agent 涉及路径/挂载与权限，不作为本机默认入口 |

### Mac 用户从安装到日常使用

1. 拿到匹配架构的 DMG，打开后把 `Anyvia.app` 拖入 Applications，再打开 App。优先使用下文公证通过的 DMG。历史 ad-hoc 包不作为公开下载，不应通过关闭系统安全保护绕过签名或发布缺口。
2. 首次原生引导显示数据位置（默认 `~/.anyvia`）、本机端口和会话读取说明。点击「初始化并启动」。不扫描会话、不安装 hook、不接管 Agent、不启用模型/语音/外部通知。
3. 点击「打开完整面板」，管理身份由本机私有配置注入精确 `/owner` 主页面，不要求用户复制密钥。再明确点击「连接本机面板」，仅授予该面板事项查看、已读和测试回发权限。
4. 点击窗口顶部「发送测试消息」，在收件箱看到「本机连接已就绪」。这是本机链路验证；不代表真实 Agent、模型或远端设备已连接。
5. 后续从菜单栏打开完整面板。收件箱处理事项；设备页逐一批准/撤销设备；来源任务查看已接入来源；用量、语音、形象和权限在原有面板管理。原生文件选择/导出均须用户选择文件或保存位置。
6. 需要读取本机 Agent 会话时，停止网关，在原生设置明确开启并「保存并启动」。登录启动也是显式选择；本轮未改变实际用户的登录项。停止会记住停止状态；正常退出后再次打开，恢复上次运行意图。

菜单栏显示真实运行/停止/故障状态，提供打开面板、设置、启停、数据与日志目录、退出。关闭窗口继续运行；退出只停止 App 自己启动的子进程。已匹配的外部实例可以连接，但 App 不接管/停止它。占用端口的其他程序不被杀死。异常子进程退出显示故障，可明确重试；App 异常消失时子进程父进程监测负责退出。托盘采用系统 AppKit，设置用 SwiftUI，完整面板用 WKWebView；管理业务复用 Web，不另造第二套设备/授权逻辑。

数据与程序分离。目录 0700、配置/面板身份/外观布局设置 0600，替换或移除 App 保留数据。WebView 使用非持久数据仓；仅固定白名单外观/布局偏好与本机设备身份通过受限桥持久化，owner token 不写入浏览器持久存储/URL/日志。外部导航、iframe、弹窗被拦截；文件导出仅接受本机可信主页面的 blob。每次连接先以随机 challenge + owner HMAC 验证本机实例，核验前不向端口持有者发送 owner bearer。

升级：退出 App，备份完整 `~/.anyvia`，用匹配架构新版替换 App，启动并检查状态/测试消息。尚无自动更新服务。回滚需旧 App 和升级前匹配的数据备份；卸载只移除 App，数据由用户单独处理。登录项若曾启用，卸载前显式关闭。

跨设备不等于开箱自动开放网络：此候选默认只监听 loopback，原生宿主拒绝直接复用 LAN 监听配置。远端设备须通过受信任 TLS 入口/反向代理及既有设备配对方案；本轮没有公网暴露、自动证书、端到端远端设备或真实模型验收。全产品「下载即连所有设备」仍未完成。

维护者构建与本地走查（macOS 13+、匹配架构）：

```sh
pnpm build:desktop
python3 scripts/r6-isolated.py pnpm test:desktop
```

构建下载官方 Node 22.23.4 并校验官方 SHA256；将 runtime/Web/SQLite 放入 App，生成 ad-hoc 签名 DMG 与 `desktop-build.json`（明确标注未公证/未公开发布）。走查实际挂载只读 DMG、复制到含空格临时安装路径、卸载磁盘后以无用户 Node 的 PATH 启动原生 App，操作 WKWebView、真实临时网关及合成消息，测试身份撤销/重置、重启、冲突和卸载保留数据。CI 增加 macOS 桌面构建/走查；本地通过不代表远端 CI 已通过。

### 早期本地候选的验证与当时发布缺口

2026-09-27，macOS arm64 本地候选：

- 最终 `test:desktop` **29 项通过**：真实 DMG 挂载/复制/分离、无用户 Node PATH、首次连接/消息、外观保留、文件选择与导出对话框、撤销/重置、锁竞争、重启/故障、外部实例保护和卸载保留数据。文件选择/导出走查验证对话框及取消，没有把取消等同于实际导出内容验收。
- UI 工具实际点击原生引导、连接按钮、发送测试消息和退出菜单；已核对界面与消息，退出后 App 和自有网关均停止。菜单栏图标展开/登录项真实登录周期未做实际点击/系统重登验收。
- 单独异常终止演练：重新打开恢复运行意图，SIGKILL App 后子网关随父进程监测退出，均通过；未遗留本轮 App/网关进程。
- 最终 `test:installer`、完整 `gate`（1522 项测试、62 项 Chromium、E2E、构建）、`test:architecture-package`、`test:delivery`、架构边界和 `git diff --check` 均 exit 0。日志与逐项退出码在 `artifacts/desktop-validation/final/`。
- 一个 subagent 做只读交叉 review，复核并促成身份 bootstrap/事务保存、启动设置、故障停止等修复；文件/下载/偏好桥增量复核无剩余阻断项。它没有重新执行测试，不能将其源码 review 称为独立运行验收。

最终 DMG：`artifacts/architecture-delivery-GQhaZG/Anyvia-0.1.0-local-arm64.dmg`；同目录 `desktop-build.json` 有 SHA256 和签名/发布状态，`desktop-walkthrough.json` 有逐项结果，`desktop-panel.png` / `desktop-setup.png` 为真实原生走查截图。最终 npm 包在 `artifacts/architecture-delivery-5X9kKy/npm/`。早期 `native-1` 至 `native-3` 的失败日志保留；其导航断言、退出时序及 reset JS 返回值问题已修复并重跑，不抹掉旧 RED。

尚未完成的发布条件：Developer ID/hardened runtime 与公证、正式版本/下载地址/升级分发、Gatekeeper 从下载到安装的干净机器验证、真实登录项生命周期、Intel Mac/Linux 各自制品验证、Windows 签名与干净机器验收、远端 TLS/真实设备/模型服务验收。Windows 未签名候选已回传（`artifacts/windows-return-327845ce/`）并于 2026-10-01 合入 main；签名、干净 VM 与物理验收仍未完成，官网与 GitHub Release 仍未发布。该段为 09-27 本地制品检查点。随后源码与 CI 已推送 main；2026-10-02 核对发现最新远端 CI 失败，修复与新结果见[本周双向核对](review/2026-10-02-week-reconciliation.md)。未公开发布、注册实际用户登录项或替换现有网关。

### Developer ID 公证制品与 Windows 交接（2026-09-27）

当前 macOS arm64 制品：`artifacts/architecture-delivery-o0sdGf/Anyvia-0.1.0-notarized-arm64.dmg`。

- SHA256：`2ca6271803b21a59d3887862bdf6655bdce416de929a8d6283b027e98dd0d08e`。
- 签名：Developer ID Application: Yixiao Wang (5CS6HUB4P2)，可信时间戳，App/Node/SQLite 启用 hardened runtime。Node 仅加 `allow-jit`；未关闭 library validation。Mac 13+ 为构建目标，本次运行机为 macOS 27.2 arm64，不能代替其他系统版本实测。
- Apple App 公证：`545a4998-a166-42df-ac9a-6d263f0f83c3`，Accepted；DMG 公证：`f29c4b80-68d8-4b0e-964e-7fd00947e61a`，Accepted。App 与 DMG 均已 staple，验证成功。提交的 DMG 与附票后 DMG 哈希不同是附票导致的，发布校验使用上述最终哈希。
- 从这一个最终 DMG 只读挂载、复制、分离后，29 项原生走查通过。`test:installer`、完整 gate（1522 tests / 62 Chromium / E2E / build）、architecture-package、delivery、架构边界与 diff 检查全部 exit 0；证据在 `artifacts/notarized-validation/final/`，App/DMG 公证日志和走查报告在制品目录。
- `syspolicy_check distribution` 实测通过，签名/票据检查通过。**本机既有 Gatekeeper 为 `assessments disabled`；未修改该全局设置。spctl 的 accepted 带 security-disabled override，不能据此宣称启用默认策略的干净 Mac 首装通过。** 实际安全策略状态另存 `installed-system-policy.json` / `gatekeeper-assessment.json`。真实登录周期、干净 Mac、Intel Mac 仍未验收。

复现签名/公证流程（凭据仅取本机 Keychain，不进入源码或证据包）：

```sh
ANYVIA_SIGN_IDENTITY='Developer ID Application: <your identity>' pnpm build:desktop
# 用上一步输出的 desktop-build.json 路径；只有授权发布者可提交 Apple 公证
ANYVIA_NOTARY_PROFILE='<existing Keychain profile>' pnpm exec tsx scripts/notarize-desktop.ts /absolute/path/desktop-build.json
python3 scripts/r6-isolated.py pnpm test:desktop --artifact /absolute/path/desktop-build.json
```

公证脚本保留提交 ID/Apple log，超时不重复提交未知状态的任务；制品字节发生变化时拒绝复用旧提交。已完成公证不等于公开发布。Windows 未签名候选已回传（`artifacts/windows-return-327845ce/`）并于 2026-10-01 合入 main（47e1a8e）；Windows 签名与干净机器验收仍未完成，官网与 GitHub Release 仍未发布，Mac 单端同样未提前发布。

Windows 唯一执行交接见 [Windows 原生打包 Prompt](2026-09-27-windows-desktop-build-prompt.md)。配套 `artifacts/windows-handoff/Anyvia-Windows-handoff-20260927.zip` 包含固定 baseCommit、tracked patch、全部本轮 untracked 源文件与完整候选哈希清单。Windows 端要验证输入完整性并真正实现 ACL/托盘/安装器，不是只在旧 GitHub main 上执行一个命令。回传须包含 EXE、源码增量、哈希及实测证据；共享代码变动后需重新整合、验证和公证 Mac 包再统一发布。签名不明或 required gate 未关闭的 Windows 制品不标成正式验收通过。

### npm 离线安装

npm 支持[本地 tarball 安装](https://docs.npmjs.com/cli/v11/commands/npm-install/)。Node 的[单文件可执行程序](https://nodejs.org/download/release/latest-jod/docs/api/single-executable-applications.html)对原生 addon 仍需额外资源装载处理，所以不能把现有 JS 换成 `.exe` 就宣称支持 Windows。

维护者生成安装包：

```sh
pnpm build:installer
# 输出 JSON 中的 tarball 是可交付文件；同目录有 SHA256SUMS。
python3 scripts/r6-isolated.py pnpm test:installer
```

安装包只适用于生成它的 OS、CPU 和 Node ABI。包内声明 OS/CPU 与 Node 22 限制，启动时再核对 ABI；不要使用 `--force` 绕过，也不要把 macOS 包复制到 Linux。每个平台须自己构建并走查。现有 CI 增加 macOS/Linux 安装检查，不意味着远端已通过；Linux 发行版/libc、Intel Mac 和 Windows 均不能由 Apple Silicon 本地走查代验。

用户收到包及校验和后，在 macOS/Linux 终端执行（把文件路径替换为收到的实际路径）：

```sh
# 在 SHA256SUMS 所在目录，macOS 用 shasum；Linux 也可用 sha256sum -c
shasum -a 256 -c SHA256SUMS
npm install --global --prefix "$HOME/.local" --offline --ignore-scripts --no-audit --no-fund /absolute/path/anyvia-gateway-local-0.1.0-local.1.tgz
"$HOME/.local/bin/anyvia" start
```

`start` 首次自动创建 `~/.anyvia`（0700）和 `gateway.env`（0600），生成独立 source/owner 密钥，默认只监听 `127.0.0.1:8787`，提供 Web 与 API。默认关闭本机会话扫描、语音供应商及外部消息服务。它以前台运行，关闭终端或 Ctrl+C 即停止。端口冲突会失败，不会终止现有网关或自动换端口。

在另一个终端执行：

```sh
"$HOME/.local/bin/anyvia" status
"$HOME/.local/bin/anyvia" owner-token
```

浏览器打开启动输出中的 `/owner`，在设置页输入刚取得的 owner token；进入「设备」批准当前浏览器的配对申请，再进入收件箱。管理入口首次使用无需先配对。普通 `/` 入口仍是设备配对入口，不能解锁 OWNER。密钥不放进 URL、启动日志或安装包；`owner-token` 是明确显示密钥的本地命令，勿把其输出粘贴到问题报告。

发一条实际本机消息验证：

```sh
"$HOME/.local/bin/anyvia" cli send "hello Anyvia"
```

旧 `send` 使用 1.0 合同，设备端可能显示「有敏感事项」摘要，这是既有隐私策略；已解锁 OWNER 可在收件箱切到「全部」核对原文。

`anyvia cli` 复用原 `octo` 子命令及鉴权，自动读取同一私有配置。`anyvia --help` 查看安装入口；可用 `ANYVIA_HOME` 或紧跟子命令的 `--home <directory>` 选择独立实例，例如 `anyvia cli --home /private/state send hello`。所有子命令忽略当前工作目录 `.env` 及继承的 `OCTO_*`，以实例 `gateway.env` 为准。改变端口、启用 LAN、Agent、语音或飞书时编辑该文件并重启，配置键见仓库 `.env.example` 和对应运行手册。LAN/TLS、真实 Agent、模型账号和原生通知需要单独配置与验收，首次本机安装不会自动获得这些能力。

升级：Ctrl+C 停止此实例，备份整个实例目录（包含 SQLite/JSONL/配置），核对新包平台及 SHA256，重跑安装命令，然后启动并执行 `status`。包与数据分离，重装不轮换密钥、不覆盖数据。回滚须用旧包和升级前匹配的数据备份；不得假设旧版本可以读取新数据库。

卸载程序：`npm uninstall --global --prefix "$HOME/.local" @anyvia/gateway-local`。实例数据有意保留；确认已有可恢复备份后由用户另行清理。本候选不注册后台服务、不修改 shell profile、不安装全局 hook。现有仓库 `launchd` 命令仍面向源码部署，不能套用到此安装目录。

验收入口 `test:installer` 从包安装到临时 prefix，使用空 cache 和含空格路径，验证幂等初始化/文件权限、仓外启动、继承配置隔离、HTTP 鉴权、浏览器首次解锁/批准配对/接收 CLI 消息、端口冲突、正常停止、状态失败退出码、重装后密钥及 SQLite 状态保留、卸载保留数据。测试的消息与身份均为合成数据；本地 npm 安装通过不等于 npm registry 发布、独立验收或跨平台通过。

上一阶段 npm 本机验证（不是后续桌面改动的门禁结果）：macOS arm64、Node v22.23.2，`test:installer`、完整 `gate`（1521 项测试、62 项 Chromium、E2E、构建）、`test:architecture-package`、`test:delivery`、架构边界检查与 `git diff --check` 最终均 exit 0。私有本机证据在 `artifacts/installer-validation/`；最终安装包和截图在 `artifacts/architecture-delivery-CpBhJ9/`。中途发现并修复 npm 漏带原生 SQLite、首装 OWNER 配对循环，以及配对后导航兼容问题；`install-1.json` / `install-2.json` / `gate-2.json` 等旧失败结果保留，不改称通过。后续首装 CLI 消息原文断言曾失败，原因是既有隐私摘要，最终同时检查设备收到对应 Activity 与 OWNER 可读原文。没有 commit、push、发布 registry/Release、安装常驻服务或替换现有运行实例。

## 现有分离式 Gateway/Web 开发交付

This is a local candidate distribution, not a public release. Run `pnpm build:delivery` from the repository. It prints a new `artifacts/architecture-delivery-*` directory containing `gateway`, `web`, `client`, `connector` and a SHA256 manifest. No existing delivery is overwritten. `pnpm test:delivery` actually copies these directories outside the checkout and runs a synthetic source plus a second-origin browser. `gateway` includes runtime JS, schemas, inventory, native SQLite and required native-loader dependencies; it needs only compatible Node, not tsx, a source checkout or the build cwd. Native binary ABI/OS/CPU must match the manifest.

Run gateway-only from any cwd:

```sh
OCTO_SOURCE_TOKEN='<distinct strong local source secret>' \
OCTO_OWNER_TOKEN='<distinct strong local owner secret>' \
OCTO_DB_PATH='/absolute/private/state.sqlite' \
OCTO_EVENT_LOG='/absolute/private/events.jsonl' \
OCTO_SESSION_SCAN=false \
OCTO_WEB_ORIGINS='https://your-static-web.example' \
node /absolute/delivery/gateway/start.mjs
```

Choose private runtime paths and actual strong distinct secrets; the example placeholders are not credentials. The launcher does not read `.env` or change HOME. The independent launcher defaults session scanning off. Session scanning must be explicitly configured for the intended host; synthetic validation disables it. `pnpm build` builds the React products as well as the Gateway; `pnpm start` retains same-origin static hosting. Set `OCTO_SERVE_WEB=false` for API-only mode through the existing launcher. `OCTO_WEB_ORIGINS` accepts exact HTTPS origins or loopback HTTP development origins only; there is no wildcard or cookie credential mode. Reverse proxies must preserve the actual public Host and TLS scheme; do not disable Origin checks to repair proxy configuration.

For local static development, run `ANYVIA_GATEWAY_ORIGIN=http://127.0.0.1:<gateway-port> PORT=<static-port> node /absolute/delivery/web/serve.mjs` and allow that exact static origin on the gateway. The provided development server binds loopback and defaults to `web/device`. Run a second server with `ANYVIA_WEB_PRODUCT=owner` and a distinct port/origin for `web/owner`; allow both exact origins on the Gateway. `ANYVIA_WEB_PRODUCT=legacy` explicitly serves the preserved old artifact for rollback and compatibility regression. For production static hosting, inject a public `<meta name="anyvia-gateway" content="https://gateway.example">` into the HTML; never inject owner/source/callback secrets. TLS remains the hosting operator's responsibility; no deployment is included.

The default `/` page is device-only. `/owner` is the explicit embedded management entry. Owner credentials stay in the Owner client memory and are cleared on lock; the verified native desktop bridge transfers its credential once without Web Storage. Prefer separate trusted admin and device hosting origins to isolate browser storage; paths on one origin are not an XSS security boundary. The TS SDK cannot call owner or source APIs. Device pairing and authorization remain server-authoritative; changing a Web URL cannot grant access. The Mac notification tool remains a trusted-host component requiring a shared callback secret, and is not included as a device-only independent app.

The Web task panel selects an already bound, authorized native session, submits a stable request ID, shows this device's queue/receipt, and queries again after refresh or reconnect. A lost HTTP receipt never creates another request ID automatically. Full cross-device conversation sharing remains an optional separate grant decision. The existing reply-to-test-inbox feature is not Agent approval.

Rollback: stop the unique gateway worker; back up the entire SQLite DB using the existing `pnpm backup` workflow plus its JSONL and matching configuration. Keep `attention_intents`, the current `agent_attention_*` tables and all queued/unknown input rows. The current worker adopts legacy pending intents while preserving their Activity/event references; sending/uncertain delivery is not replayed. Old code may read the DB but does not recover new pending intents; retain them and restore a compatible worker to drain. Do not downgrade by deleting the table or replaying uncertain external notifications. JSONL reconciles from SQLite; it is not the primary commit authority. Upgrade tests use temporary old databases only.

Legacy attention delivery states describe an attempt: sending/uncertain remains uncertain on migration; completed maps to published. The current AgentAttention outbox retries pending publication with the same durable Activity/event (at-least-once); published means the publication callback returned, not that every channel was delivered. Per-device/push/ntfy delivery records retain channel-specific status. Failures of local SQLite creation roll back Activity, event and intent linkage together.

Keep old artifacts, dependency notices and ignored backups. Local build manifests mark dirty source and unsigned local gateway/Web output; they do not certify product signing, installation, actual Agent operations, physical devices, remote CI or sustained use. Product source/consumer modes are indexed in the development guide and canonical platform matrix.

## 隔离恢复与防重放

先停止唯一 Gateway worker，保全当前数据库、WAL、JSONL及配置，并核对已发送的原生命令；优先向前修复。程序回退不等于回滚账本。不要把旧备份直接覆盖正在使用的数据库，也不要用旧二进制尝试未经验证的 down migration。

`pnpm backup verify <backup-directory>` 只验证完整性，不证明外部副作用安全。`pnpm backup prepare-restore <backup-directory> <new-directory>` 生成独立恢复副本，原备份不变：撤销所有旧设备凭据与 grant，删除旧配对、同步 cursor/snapshot、媒体引用与 IM action；保留原生命令ID、会话绑定、结果及去重账本。queued/dispatching/delivered 命令转为 delivery_unknown，暂停旧会话；未完成提醒及 IM 输出转为 uncertain/unknown，IM 输入隔离且渠道关闭；未终结媒体任务与播放租约失效。`restore.json`记录各表处理数量和数据库哈希，不包含正文或凭据。

该副本必须先在独立目录、独立端口与禁用外部渠道/自动启动的配置中检查。使用新的 owner/source 凭据；既有设备重新配对并显式重新授权，从完整快照开始。通过 Owner 的 unknown 核对入口逐项查原生结果，保留无法证明的 unknown；不能把查询不到直接当作从未发送或自动重试。IM 恢复输入保留供审计，不能重新入队；需要新请求时由操作者明确提交。恢复工具不会复制媒体秘密、启用渠道、迁移日用服务或自动发出任何网络请求。恢复测试覆盖本地合成账本，不替代有真实外部副作用实例的人工核对。


## AF foundation candidate and later release procedure

Run all commands from the checkout root with the locked toolchain. Preserve prior artifacts; each builder creates a fresh directory.

1. Run the required commands in [CONTRIBUTING](../CONTRIBUTING.md), native checks for affected families and `python3 scripts/test-clean-source.py --output artifacts/clean-source-check` with a new path. A dirty-source export verifies construction, not release eligibility.
2. `python3 scripts/r6-isolated.py pnpm test:delivery` produces the Gateway, two Web products, client and Connector example; `test:installer` produces the platform-specific npm tarball; `test:desktop` produces and tests the local ad-hoc Mac DMG. Use the actual returned directory and inspect its smoke/installation/desktop reports. No builder installs a daily service.
3. Retain `manifest.json`, `THIRD_PARTY_NOTICES.txt`, `sbom.cdx.json`, installer `SHA256SUMS` and desktop build metadata with their artifact. The manifest records source file hashes, HEAD, dirty state, dependency runtime/ABI and output hashes. This is local provenance, not a signed remote attestation. Verify file hashes before copying and again at the destination.
4. Before a later public release, obtain the rights/support decision, authorized clean release commit, all applicable remote required checks and per-platform install/signing evidence. Rebuild on that commit, sign using the separately authorized procedure above, then verify the exact signed bytes and install on the target's normal security policy. A local ad-hoc test or historical notarization cannot fill these fields.
5. Publication remains a separate explicit action. Keep previous packages and recovery evidence. If a check fails, retain the artifact/log, stop the dependent release action, fix the cause and rerun affected gates; do not change budgets, grants or unknown handling to pass.

For independent Web updates, deploy only the chosen static product after its prior-Gateway compatibility test; keep exact Gateway Origin allowlists and avoid embedding credentials. For local rollback choose the preserved compatible program/Web artifact, re-pair if needed, and follow restore quarantine above. Do not downgrade the business database or resurrect old grants.
