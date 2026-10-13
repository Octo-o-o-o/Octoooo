# 跨设备预演与 Tab5 到货测试就绪度 readback

> 审查日期：2026-08-28
> 对账计划：`docs/07-IMPL-PROMPT-full-v1.md`
> 审查分支：`feat/tab5-firmware`
> merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
> 审查 HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
> 审查类型：实施后 readback；本轮只列问题与可实施清单，不修改产品代码、不改 Tailscale、
> 不注册 launchd、不停止现有进程。

## 结论

**Tab 5 到货前可以并且应该先用手机、Pad、MacBook Pro、Mac mini 和 Windows 主机测试。**
这些设备都可以作为独立 Web Surface；Harmony/Android 手机上的 ntfy 已有真机收推和点击回调证据。
不过，当前状态还不是“把地址发给各设备即可开测”：需要先完成浏览器兼容修复和稳定运行入口配置。

本轮重新核对后，完整织网 v1 的代码主体仍然成立，但发现此前纯 WebSocket 测试没有覆盖的真实浏览器
问题：`web/app.js` 在首次打开时无条件调用 `crypto.randomUUID()`。该 API 只在 secure context
可用；用 `http://<LAN-IP>` 或普通 `http://<Tailscale-IP>` 打开时可能在生成设备 ID 处直接失败。
这与 D5“任何设备的浏览器都能开”的目标冲突，因此 D5 从此前静态 readback 的 ✅ 下调为 ⚠️。

当前就绪度分为四层：

- 核心网关、契约、路由、状态收敛和安全回程自动门禁：✅；
- ntfy 手机收推与点击 acknowledgement：✅，已有真机证据；
- 多台真实浏览器设备：⚠️，先修 secure-context 兼容并配置专用 HTTPS 入口；
- Tab 5 屏幕、触摸、P4/C6、Wi-Fi 与实机断线恢复：⚠️，必须等硬件到货。

## 审查边界与现场状态

- `git status --short --branch` 显示分支为 `feat/tab5-firmware`，审查开始时无未提交改动。
- 当前仓库 `.env` 只存在 `OCTO_NTFY_SERVER`、`OCTO_NTFY_TOPIC` 两个键；本轮只读取键名，
  没有打印值。当前 shell 也没有 `OCTO_*` 环境变量。
- `src/config.ts:74-107` 强制要求强 `OCTO_SOURCE_TOKEN`、`OCTO_OWNER_TOKEN`；启用 ntfy 时还要求
  完整的 HTTPS callback base 与 callback secret。因此当前仓库 `.env` 不是完整常驻运行配置。
- 默认端口 `8787` 当前由另一个本地 Node 服务占用，`/health` 返回 HTTP 400，不是 Octoooo。
- 另有一个运行在临时目录、监听 loopback 端口 `18787` 的 Octoooo 测试实例，`/health` 返回
  `{"status":"ok","version":"1.0.0"}`；它不是当前仓库的稳定运行实例，也未被当前 Tailscale
  Serve 路由引用，不能当作长期测试入口。
- Tailscale 后端为 `Running`、本机在线；现有 Serve 配置转发到本机 `18080` 和 `8787`，均不是上述
  临时 Octoooo 实例。现有路由属于其他服务，配置 Octoooo 时不得覆盖或重置它们。
- 没有安装顶层 Playwright/Puppeteer 浏览器测试依赖，也没有浏览器测试配置或测试文件。
- 当前仓库 SQLite `integrity_check=ok`，但设备数为 0，且数据文件尚未出现最新代码会创建的
  `context_state` 表。启动最新版会以 `CREATE TABLE IF NOT EXISTS` 自动迁移；正式预演前仍应先备份，
  或直接使用隔离测试数据库和 JSONL。

本轮没有安装服务、修改系统路由、写入真实凭据、清理临时实例或执行任何刷写动作。

## Findings（按严重度）

### 高：远程 Web Surface 的首次打开依赖 secure context

- 计划 D5 明确要求“任何设备的浏览器都能开”：`docs/07-IMPL-PROMPT-full-v1.md:72`。
- `web/app.js:21-27` 在 localStorage 尚无设备 ID 时无条件执行 `crypto.randomUUID()`。
- MDN 将 `Crypto.randomUUID()` 标为仅 secure context 可用；`localhost`/`127.0.0.1` 是可信来源
  例外，但普通 LAN IP 和 tailnet IP 的 HTTP 页面不是该例外。
- `web/app.js:96-120` 的配对/认证路径必然调用 `deviceId()`，因此异常发生在首次配对之前。
- 当前测试只用 Node `ws` 直接模拟两个 Surface，没有加载 `web/app.js`，所以门禁不会发现该问题。

影响：手机、Pad、Windows 或另一台 Mac 直接打开文档中建议的 `http://<Mac-LAN-IP>` 时，首配对可能
无法开始。已在同一浏览器保存过 device ID 的会话不代表新设备路径可用。

建议修复：

1. 对 `crypto.randomUUID` 做 feature detection；不可用时用 `crypto.getRandomValues()` 生成足够随机的
   本地设备 ID。后者是 Crypto 中可在 insecure context 使用的方法。
2. 页面显式显示当前 origin、是否 `isSecureContext`、WebSocket 连接错误和可操作的恢复提示。
3. Tailscale 设备统一通过 Tailscale Serve 的 HTTPS 地址访问；不要使用裸 tailnet HTTP 地址。
4. Tab 5 不受这个浏览器 API 影响，它仍走固件 WebSocket client。

参考：

- [MDN: Crypto.randomUUID()](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID)
- [MDN: Crypto.getRandomValues()](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues)
- [MDN: Secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts)

### 高：当前没有可持续、可被其他设备正确访问的 Octoooo 运行入口

- 当前仓库 `.env` 不满足 `src/config.ts:25-71`、`:74-107` 的完整配置约束。
- 默认 `8787` 端口已被其他服务占用。
- 临时 Octoooo 实例仅绑定 loopback，且当前 Tailscale Serve 没有转发到它。
- `docs/08-runbook.md:44-50` 的 LAN 方案还会遇到上一条真实浏览器 secure-context 问题。

影响：设备虽然都显示 Tailscale 已连接，仍不等于已经有正确的 Octoooo URL。继续沿用当前 Serve
配置会访问错误服务；直接执行会重置 Serve 配置的命令又可能破坏现有服务。

建议修复：

1. 在被忽略的本地运行配置中补齐强 source/owner token、callback secret、数据库和日志路径；
   topic 不写入 Git。
2. 运行前探测并选择实际空闲端口；不要继续假定 `8787` 或 `18787` 可用。
3. 预演阶段先绑定 loopback，使用隔离的测试 DB/JSONL；为 Octoooo 新增独立的 Tailscale Serve
   HTTPS listener/路由，保留现有路由。
4. Tab 5 到货后，它不能运行 Tailscale，需要通过可信 LAN 到达 Mac。届时可在明确测试窗口绑定
   Mac 的 LAN IP；若必须监听 `0.0.0.0`，同时设置 `OCTO_ALLOW_REMOTE=true` 并确认暴露范围。

Tailscale 官方说明 Serve 可在 tailnet 内为本机服务提供私有 HTTPS 反向代理：
[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)、
[Serve CLI](https://tailscale.com/docs/reference/tailscale-cli/serve)。

### 中：门禁没有运行真实浏览器

- `tests/convergence.test.ts:118-205` 和 `scripts/e2e.ts:119-243` 均使用 Node `ws` 客户端。
- `package.json` 没有真实浏览器测试脚本；顶层依赖检查也未找到 Playwright/Puppeteer。
- 当前 `pnpm gate` 能证明协议、网关和数据库行为，但不能证明 HTML/JS 在 Safari、Chrome、Edge、
  Harmony/Android WebView 中可以启动、配对和交互。

建议增加最小浏览器 smoke：首次打开生成 ID、显示配对码、owner 批准、收显、read、reply、刷新后
复用 token、断网/恢复。至少跑 Chromium；Safari/iPad/Harmony 保留人工设备矩阵。

### 中：launchd 安装缺少运行前 preflight

`scripts/launchd.mjs:109-129` 只确认 `.env`、构建物和目录存在及权限，不解析配置、不检查端口占用、
数据库迁移/完整性或 `/health`。在当前 `.env` 不完整且默认端口冲突的现场直接 install，可能得到
KeepAlive 反复拉起又立即退出的服务。

建议新增 `pnpm preflight`，并让 launchd install 强制调用它：

- 复用 `loadConfig()` 验证全部配置，但绝不打印 secret；
- 检查监听地址和端口是否可绑定；
- 检查 build、devices 文件、DB/JSONL/目录权限；
- 对既有 DB 先做备份和 `integrity_check`；
- 启动后等待 `/health` 成功，否则 install 失败并保留可诊断日志。

### 中：两台 Mac 不能以独立凭据同时作为原生 Mac 通知 Surface

- `src/adapters/mac-surface.ts:17-22` 默认设备 ID 是 `mac-notification`，虽然可通过 env 改名。
- `src/gateway.ts:712-714` 只有 ID 精确等于 `mac-notification` 才映射到 Mac 路由；其他 ID 都映射
  到 `web-surface`。

因此一个 Mac 可独立使用原生通知；第二台 Mac 若使用唯一设备 ID，就不会收到 `mac-notification`
目标。复制同一 ID/token 虽可能让两个连接都收到消息，但无法独立撤销和审计，不应作为正式方案。

短期测试：只让一台 Mac 开原生 adapter，另一台使用浏览器。长期修复：在 owner 批准的设备记录中
保存受控的 logical surface target，路由按该字段而非硬编码设备 ID；不要信任客户端自报前缀。

### 低：多设备凭据生命周期仍是 backlog

`docs/05-open-questions-and-next.md:202-211` 已将 revoke/rotate、陈旧设备清理和审计列为 backlog。
数据库虽有 `revoked_at`，当前没有设备 list/revoke/rotate CLI。大量浏览器配对后，清浏览器数据会留下
不可管理的旧记录。

建议在扩大测试前至少增加：`devices list`、`devices revoke <id>`、token rotate/re-pair 审计事件，
以及 Web 端“显示/复制本机 device ID、重置本机身份”的入口。

### 低：固件二进制 SHA 不是可重复构建标识

本轮三套固件再次真实构建通过，但重新构建后的 SHA 与历史证据不同。Stage 1/2 配置明确为
`CONFIG_APP_REPRODUCIBLE_BUILD is not set`、`CONFIG_APP_COMPILE_TIME_DATE=y`；C6 也启用了 compile time date。
因此 `docs/review/tab5-evidence.md` 中的历史 SHA 是当次构建证据，不能被解释为永久 canonical 二进制。

建议二选一：启用并验证 ESP-IDF reproducible build；或为每次实际刷写生成独立 build manifest，记录
commit、ESP-IDF、dependencies.lock hash、sdkconfig 摘要、大小、SHA 和刷写端口。设备专用 Wi-Fi 与 URL
配置仍只留在 gitignored build 目录，不提交。

## D1–D9 重新对账

| 项目 | 状态 | 本轮判断 |
|---|---|---|
| D1 核心契约 | ✅ | 契约、reference validator 与负例仍完整；本轮无新发现。 |
| D2 薄网关 | ✅ | 配对、鉴权、WS/HTTP、事件账本与安全回程实现仍成立。 |
| D3 Activity 服务 | ✅ | 权威状态、per-device delivery、在线/离线收敛测试通过。 |
| D4 source adapters | ✅ | webhook/CLI 与非活动 hook 示例仍成立。 |
| D5 surface adapters | ⚠️ | ntfy 真机与 Mac adapter 成立；真实远程浏览器首配对存在 secure-context 缺口，多 Mac 原生身份也未泛化。 |
| D6 Tab5 adapter | ⚠️ | P4 Stage 1/2 与 C6 均构建通过；实机屏幕、触摸、无线与刷写仍待到货。 |
| D7 路由与 Ledger | ✅ | home/away/dnd、why 与持久化测试仍通过；跨设备 Web 测试必须显式设 `context home`。 |
| D8 部署运维交付物 | ✅ | launchd、备份和 runbook 文件已交付；真实部署验收仍是外部 ⚠️，且建议先补 preflight。 |
| D9 工程质量 | ⚠️ | Node gate 全绿，但“全链”只到 raw WebSocket client，未加载实际 Web app，未能捕获 D5 问题。 |

汇总：**6 ✅ / 3 ⚠️ / 0 ❌**。没有证据表明核心协议或安全边界失败；三个 ⚠️ 分别是浏览器真实路径、
Tab 5 物理路径和真实浏览器门禁覆盖。

## Tab 5 到货前的设备测试矩阵

| 设备 | 现在可测 | 推荐入口 | 可以验证 | 边界 |
|---|---|---|---|---|
| Harmony/Android 手机 | ✅ ntfy；⚠️ Web 待 P0 | ntfy 官方 app；Tailscale Serve HTTPS Web | 收推、点击 ack；前台收显/read/reply/重连 | 浏览器后台会被冻结，不能替代 push |
| Android/MatePad 等 Pad | ⚠️ 待 P0 | Tailscale Serve HTTPS Web；可用时加 ntfy/PWA | 大屏 Web 交互、已读收敛、离线恢复 | 取决于浏览器兼容与后台策略 |
| iPad | ⚠️ 待 P0 | Safari + Tailscale Serve HTTPS；可选 ntfy iOS | Web 全链、触摸、前后台恢复 | Safari 后台 WebSocket 不保证常驻 |
| MacBook Pro | ⚠️ Web 待 P0；✅ 单机原生 adapter | HTTPS Web；一台 Mac 的 terminal-notifier | Web 全链、原生通知点击 ack、前台网关 | 不是理想的长期常驻主机 |
| Mac mini | ⚠️ 待配置 | 网关宿主 + launchd；也可开 Web/原生通知 | 常驻、kill 拉起、登录后重启恢复、持久化 | 当前尚未注册 launchd；LaunchAgent 需用户登录 |
| Windows 主机 | ⚠️ 待 P0 | Chrome/Edge + Tailscale Serve HTTPS | Web 收显、read/reply、刷新与断线恢复 | 当前没有原生 Windows toast adapter |

ntfy 官方文档列出 Android、iOS app 与 PWA 订阅方式：
[ntfy: Subscribe from your phone](https://docs.ntfy.sh/subscribe/phone/)。

## 到货前建议实施顺序

### P0：开始多设备测试前必须完成

1. **修 Web device ID 生成**：`randomUUID` feature detection + `getRandomValues` fallback；补连接/安全
   上下文错误提示。
2. **加真实浏览器 smoke**：至少覆盖 Chromium 的首次配对、收显、read、reply、刷新复用和重连；把它
   纳入 `pnpm gate` 或单独的明确门禁。
3. **建立隔离运行 profile**：补齐本地 secret，选择经检查的空闲端口，使用专用测试 DB/JSONL，
   显式 `context home`；不把任何值写入 Git。
4. **新增独立 Tailscale Serve HTTPS 入口**：保留现有两个路由，仅新增 Octoooo 专用 listener/route；
   用手机和至少另一台电脑实际打开并配对。
5. **补运行/launchd preflight**：配置、端口、权限、DB 备份/完整性、build 和健康检查。

完成这五项后，就可以在 Tab 5 未到货时把除硬件外的大部分验收真实跑完。

### P1：建议在扩大设备数量前完成

1. `devices list/revoke/rotate` 与审计事件；
2. owner-controlled logical surface target，支持两台 Mac 独立原生通知身份；
3. Web 显示可辨识的 device ID/本机标签并提供安全重置；
4. 多设备人工验收脚本和证据模板，记录设备、浏览器、在线/离线、时间上限和结果。

### P2：可在等货期间完成，但不阻塞首轮预演

1. 固件 reproducible build 或每次刷写 manifest；
2. 一键生成 Tab 5 到货验收目录、串口日志占位和照片清单；
3. Windows 原生 toast adapter（只有 owner 明确需要时再立项；浏览器已覆盖 v1）。

## Tab 5 到货前可真实完成的验收

在 P0 完成后，按以下顺序用真实设备执行：

1. 手机、Pad、Windows、MacBook 各打开同一个 HTTPS Web URL；每台出现独立六位配对码，逐台核对
   后 owner 批准。未批准设备不得收到 Activity。
2. 执行 `context home`，投递一条 Activity；所有在线 Web Surface 与启用的单台 Mac 通知在 2 秒内
   可见，手机收到 ntfy。
3. 任一 Web Surface 点 read；其他在线 Web Surface 在 2 秒内消失。
4. 让一台设备离线，再从另一台点 read；离线设备恢复后以 `sync` 收敛，不再显示已读 Activity。
5. 从每种浏览器各回发一条固定测试文本；只能在 `octo inbox` 出现，事件
   `side_effect_allowed=false`，不得触发 shell、文件、网络或 agent。
6. 点击 ntfy action；delivery 变为 acknowledged，但 Activity 的 read 状态不变。
7. 分别切换 home/away/dnd，验证：home 到 Web/Mac，away 改走 ntfy，dnd 只落收件箱；每次用
   `octo why <activity-id>` 核对理由。
8. 刷新浏览器、重启网关、关闭再打开 Tailscale，验证 token 重认证与权威状态恢复。
9. owner 选定窗口后，在 Mac mini 执行 launchd install、kill 自动拉起、用户登录后的重启持久化验收。

浏览器 Web Surface 是前台实时面，不是系统级后台推送。手机/Pad 锁屏或浏览器退后台时应以 ntfy
作为提醒通道，回到页面后再依靠 WebSocket reconnect + sync 收敛。

## Tab 5 到货后的完整实机验收

### A. 到货记录与防误刷

1. 拍照记录产品背标、屏幕/触控驱动型号和包装内容；M5Stack 说明 2025-10-14 后批次可能从
   ILI9881C/GT911 切换为 ST7123。
2. 当前锁定的 `espressif/m5stack_tab5 1.2.0~1` 已包含两种板型的 I2C 自动探测：
   `firmware/tab5/managed_components/espressif__m5stack_tab5/src/bsp_display.c:123-153`，因此先用同一固件
   观察串口识别结果，不预制两套固件。
3. 明确区分 P4 USB 端口与 C6 专用下载接口；不得凭端口名猜测。
4. M5Stack 的 P4 下载模式操作是连接供电后按住 reset 约 2 秒，内部绿灯快速闪烁后松开。

官方资料：

- [M5Stack Tab5 产品、下载模式与硬件资料](https://docs.m5stack.com/en/core/Tab5)
- [M5Stack Tab5 C6 Wi-Fi 出厂固件恢复](https://docs.m5stack.com/zh_CN/guide/restore_factory/m5tab5_c6_wifi)

### B. Stage 1：只验 P4、屏幕和 BSP

1. 加载已验证的 ESP-IDF `v5.5.5`。
2. 从当前 commit 重新构建 Stage 1，记录 build manifest。
3. 只刷 P4；确认串口 `stage1-minimal`、文字、颜色、方向、背光和稳定重启。
4. 拍屏幕与串口证据；Stage 1 未通过时不进入联网阶段。

### C. Stage 2：生成设备专用构建

当前通用 Stage 2 验证产物的 `CONFIG_OCTO_GATEWAY_WS_URL=""`，它只能证明编译通过，**不能直接作为
到货刷写镜像**。必须按 `firmware/tab5/README.md:72-98` 新建 gitignored `build-device`：

1. 配置 2.4 GHz Wi-Fi SSID/password；
2. 配置 Mac 的可信 LAN `ws://<Mac-LAN-IP>:<port>/ws`，不是 Tailscale 地址；
3. 配置唯一稳定的 `tab5-*` device ID、可辨识 label 和固定低风险 reply；
4. 构建并只刷 P4，保留串口全日志。

### D. C6 策略

Tab 5 的 ESP32-C6 出厂默认已有 Wi-Fi SDIO 固件。首轮必须保留它；只有 P4 串口出现明确
ESP-Hosted 初始化/版本握手失败时，才用专用下载接口和匹配线序的 USB-TTL/官方 Downloader 刷写
本仓配套 C6。若需恢复出厂镜像，按 M5Stack 官方指南用 M5Burner。不要把 P4 的普通刷写端口当作 C6。

### E. 配对、交互和恢复验收

1. 首次启动必须显示六位配对码；owner 未批准前不显示 Activity。
2. owner 只批准 `activity:view,activity:read,reply:create`；确认 token 写入 P4 NVS 且日志不打印。
3. `context home` 后投递 Activity；Tab 5 显示标题和正文。
4. Tab 5 点 read；至少两个真实 Web Surface 在 2 秒内消失。
5. 再发一条并点 Tab 5 固定回复；只能出现在 `octo inbox`，无任何工具副作用。
6. ntfy action 只记 acknowledged，不改变 read；与 Tab 5 read 分别验证。
7. 断 Wi-Fi/关网关/恢复网络，确认自动重连和 authoritative sync。
8. P4 断电重启，确认 NVS token 重认证；网关重启后 Activity、delivery、context 和 ledger 保持。
9. 最后再做 Mac mini launchd kill 拉起与用户登录后的整机重启联合验收。
10. 将照片、原始串口日志、构建 manifest、命令结果和每项时延补入
    `docs/review/tab5-evidence.md`；没有真实证据的项目继续标 ⚠️。

## 本轮真实门禁与构建证据

### Node 全门禁

本会话运行 `pnpm gate`，退出码 0：

- Test Files：`8 passed (8)`；
- Tests：`43 passed (43)`；
- E2E：`visible_within_ms=6`、`read_convergence_within_ms=1`；
- `offline_reconnect_converged=true`；
- `reply_side_effect_allowed=false`；
- 最终 TypeScript build 通过。

上述结果证明 raw WebSocket 全链和安全边界，不等价于真实浏览器已通过。

### ESP-IDF 构建

本会话使用 `ESP-IDF v5.5.5` 依次重建三套工程，三条 build 命令均退出 0 并输出
`Project build complete`：

| 产物 | 大小 | 当前 SHA-256 |
|---|---:|---|
| P4 Stage 1 `octoooo_tab5.bin` | 933680 bytes | `d20904b296f946b4d5243c36775bf496d3c3996389e7352994dad8054fa66190` |
| P4 Stage 2 `octoooo_tab5.bin` | 1412496 bytes | `2dabb29f3910d5f340441c6fd30e1a424cc1099d02a13624afb823e7c9055bc9` |
| C6 `octoooo_tab5_c6.bin` | 1116688 bytes | `7da278f3144ae1cba76bd74f69aff18594c81072ea7b06b1b7f0b3432836754a` |

这些是本次重建证据，不是可重复构建承诺，也不是设备专用可直接刷写的 Stage 2 镜像。

## 修复清单（只列不修）

| 优先级 | 修复项 | 完成判据 |
|---|---|---|
| P0 | Web ID secure-context fallback | 新浏览器在 HTTPS 与普通可信 LAN HTTP 环境都能生成稳定 ID、进入配对，刷新后 ID 不变 |
| P0 | 真实浏览器 smoke | Chromium 实际加载页面并通过 pairing/visible/read/reply/reload/reconnect，命令退出 0 |
| P0 | 隔离运行 profile + 独立 Serve HTTPS | repo 的稳定实例 health=200；手机/Pad/Windows/Mac 均访问同一 HTTPS URL；现有 Serve 路由不变 |
| P0 | runtime/launchd preflight | 缺 secret、端口冲突、权限过宽、DB 异常时安装前失败；正常配置启动后 health=200 |
| P1 | 设备 list/revoke/rotate | 独立设备可列出、撤销后认证失败、轮换可审计，且不打印 token |
| P1 | 多 Mac logical target | 两台 Mac 使用不同 ID/token 均可按 `mac-notification` 目标收取并可独立撤销 |
| P1 | 多设备验收证据工具 | 每台真实设备逐项记录配对、收显、read、reply、离线恢复及时间 |
| P2 | 固件可重复构建或 manifest | 同策略下 SHA 可解释；实际刷写的 commit/toolchain/config/hash/port 可追溯 |

建议下一实施批次只做 P0 四项并跑真实设备矩阵；通过后再决定 P1。Tab 5 到货不需要等待 P1，
但需要一个已经稳定通过 P0 的网关和 HTTPS Web 对照面。
