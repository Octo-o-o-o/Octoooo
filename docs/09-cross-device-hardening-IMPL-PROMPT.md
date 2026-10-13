# 09 · 跨设备预演与 Tab5 到货就绪加固实施 Prompt

> ⚠️ **已被 supersede**：当前可派发执行入口是
> [10-no-tab5-readiness-IMPL-PROMPT.md](10-no-tab5-readiness-IMPL-PROMPT.md)。
> 本文只保留历史功能/安全/物理证据条件，不再作为可派发施工入口；不改写下文历史 RED/ACCEPT。
> 实际 readback 与复审记录为 `docs/review/2026-08-28…2026-08-30-cross-device-hardening-*.md`
> （最终 ACCEPT 见 `2026-08-30-cross-device-hardening-final-independent-rereview-after-h3-h1-m2-fix.md`）；
> §7 所写的单一报告文件名未被采用。

> 本轮计划承接 `docs/review/2026-08-28-cross-device-and-tab5-readiness-impl-readback.fable.md`，
> 只修复该报告的 P0–P2 清单。施工由 Grok CLI `grok-4.6` + `xhigh` 完成；每批由零上下文
> Codex `gpt-5.6-sol` 独立 readback。禁止 commit、push、注册 launchd、修改活动中的 Tailscale
> Serve 配置、停止既有进程或写入/输出真实 secret。

## 1. 目标与完成定义

本轮完成后：

1. 新浏览器在 HTTPS 和没有 `crypto.randomUUID()` 的环境都能生成稳定设备 ID、进入配对；
2. 真实 Chromium 会加载产品 Web 页面并完成配对、收显、read、reply、reload 与 reconnect；
3. 本地运行配置可在不泄露 secret 的前提下生成/检查，端口冲突、坏 DB、权限问题会在启动或
   launchd install 前失败；
4. 多设备可 list/revoke/rotate，两个 Mac 可用不同 ID/token 映射到同一受 owner 控制的
   `mac-notification` logical target；
5. 有可重复运行的多设备验收工具与证据模板；
6. 每次实际固件刷写可生成不泄露 Wi-Fi/token 的 build manifest；
7. 全部门禁绿，最终独立 readback 没有 P0/P1 代码红灯。

物理 Tab5、真实手机/Pad/Windows 点击和 Mac mini 重启仍是 owner 协作证据，不得用模拟结果冒充。

## 2. 安全与范围红线

- Surface reply 仍只能写 `test-inbox`，`side_effect_allowed=false`；不得新增 shell/agent/tool 回程。
- pairing 的 logical target 只能由 owner approve 输入决定，不信任客户端自报 target、ID 前缀或 label。
- device token 只在批准/轮换的单次响应中返回；数据库只保存哈希，日志、测试快照和错误不得含 token。
- revoke 必须使旧 token 失败；已在线的被撤销 session 也必须被关闭或在后续动作前重新校验并拒绝。
- 运行配置生成器只写 gitignored 本地文件、默认 mode 600；不覆盖已有值，除非 owner 显式传
  `--replace`。任何输出只列键名/状态，不打印值。
- 不更改现有 `.env`、Tailscale Serve、launchd 注册或正在运行的进程。系统激活由主会话在 review
  通过后另行执行。
- Web UI 继续用 `textContent`；不得用不可信内容拼 `innerHTML`。
- 固件 manifest 不记录 Wi-Fi SSID/password、device token、callback secret、topic、真实 IP/tailnet
  域名或完整 sdkconfig 内容；允许记录非敏感配置摘要与文件 hash。
- 贴合现有风格、最小 diff；不做 Windows 原生 toast adapter，不扩展到真实 agent 渠道。
- 不 commit、不 push。

## 3. P0 · 真实浏览器与稳定运行前置

### P0.1 Web device ID 与诊断

实施：

- 将设备 ID 生成拆成可测试的小函数；优先 `crypto.randomUUID()`，缺失时用
  `crypto.getRandomValues()` 生成至少 96 bit 随机值；两者都不可用时显示明确错误而非静默重连。
- 页面展示不含 secret 的本机 device ID、当前 secure-context 状态和最后连接错误。
- 增加“重置本机身份”操作：明确确认后删除本地 device ID/token、关闭旧 socket 并重新加载/配对。
- 保持旧 localStorage key 兼容，已有浏览器不被无故重新配对。

验收：

- 单测覆盖 randomUUID 路径、getRandomValues fallback、持久化复用及无 Crypto 失败路径；
- DOM 渲染仍使用安全 API；
- lint/typecheck/test 全绿。

### P0.2 真实浏览器 smoke

实施：

- 使用项目内明确依赖的 Playwright/等价真实浏览器工具；不得只创建另一个 raw `ws` client。
- 启动临时隔离 Gateway（port 0、临时 DB/JSONL），Chromium 实际导航 `web/index.html` 的服务 URL；
- 测试首次配对码、owner approve、auth、Activity 可见、reply 进入 test-inbox、read 消失、reload 后复用
  身份、断开/恢复后的 sync；
- 另有自动测试强制覆盖 `randomUUID` 不可用的 fallback；
- 新增 `pnpm test:browser`，并纳入 `pnpm gate`。

验收：

- `pnpm test:browser` 真实启动 Chromium 且退出 0；
- 测试失败时保留可诊断文本，但不落 secret、token、真实私有地址；
- `pnpm gate` 包含该门禁且退出 0。

### P0.3 本地配置与 preflight

实施：

- 提供安全的本地配置生成/补全入口：生成独立强 source/owner/callback secret；可接受端口、DB、JSONL、
  callback base 等非 secret 参数；保留已有 ntfy 配置；文件 mode 600；不打印值。
- 提供 `pnpm preflight`，复用 canonical `loadConfig()`；检查配置、目标端口可绑定、build/dev 入口、
  devices 文件、目录/文件权限、SQLite `integrity_check` 与备份前置条件。
- preflight 默认只读；不得仅因检查而迁移数据库或创建生产数据。
- launchd install 在写 plist/bootstrap 前强制 preflight；失败时不改变 launchd 状态。
- runbook 增加隔离测试 profile、端口冲突、Tailscale Serve HTTPS 新增独立 listener 的说明，明确
  不重置现有 Serve 配置。

验收：

- 测试覆盖：缺 secret、ntfy 缺 callback、端口占用、权限过宽、损坏 DB、正常配置；
- launchd 测试证明 preflight 先于写 plist/bootstrap；
- 配置生成器测试证明不覆盖已有值、不打印 secret、mode 600；
- `pnpm lint && pnpm typecheck && pnpm test && pnpm test:browser && pnpm e2e && pnpm build` 全绿。

## 4. P1 · 多设备可管理与多 Mac 路由

### P1.1 设备生命周期

实施：

- owner 鉴权 API + CLI：`devices list`、`devices revoke <id>`、`devices rotate <id>`；
- list 不返回 token hash；revoke/rotate 写审计事件；rotate 的新明文 token 只返回一次；
- 旧 token 在 revoke/rotate 后认证失败；已有 session 立即关闭或在下一动作前拒绝；
- 对不存在/已撤销/非 surface 设备返回可判定错误。

验收：

- API、CLI、SQLite 重启持久化和在线 session 测试齐全；
- 日志与响应负例证明不泄露 token/hash；
- 撤销后的 Web 本地 token 会收到认证失败并回到重新配对状态。

### P1.2 owner-controlled logical surface target

实施：

- `devices` 持久化 logical target；安全迁移旧库：旧 `mac-notification` → `mac-notification`，其他旧设备
  → `web-surface`；
- `pair approve` 增加受 allowlist 限制的 `--target web-surface|mac-notification`；客户端请求不能指定；
- 路由、sync、broadcast 使用数据库 target，不再硬编码单一 device ID；
- Mac adapter 文档支持每台 Mac 唯一 ID/token，并要求批准时选择 Mac target。

验收：

- 两个不同 ID/token 的 Mac-like session 都收到 Mac route；Web session 只收 Web route；
- 客户端伪造 target 无效；非法 owner target 被拒；
- 旧数据库迁移与重启测试通过。

### P1.3 多设备证据工具

实施：

- 提供不含 secret 的验收记录模板和辅助命令/脚本，逐设备记录浏览器、pairing、visible/read/reply、
  offline sync、ntfy ack、时间与证据路径；
- 自动化能产生机器可读摘要；物理项目默认 ⚠️，不得自动写成 ✅。

验收：

- 用临时数据跑一遍，模板与机器摘要完整；
- 输出不含 token、topic、真实 IP/tailnet 域名或绝对本机路径。

P1 总门禁：`pnpm gate` + 新增的 device/route/evidence 专项测试全部退出 0。

## 5. P2 · 固件刷写追溯

实施：

- 提供 build manifest 生成工具，输入 P4 Stage 1、P4 Stage 2 或 C6 build 目录；
- 记录：UTC 时间、git commit/dirty 状态、ESP-IDF 版本、target/stage、app binary 相对路径、大小、SHA-256、
  dependencies.lock SHA-256、非敏感 config 摘要；
- 默认输出到对应 gitignored build 目录；提供 sanitized evidence 摘要模式；
- 检测并拒绝把 Wi-Fi、token、topic、callback、真实 URL/IP 或完整 sdkconfig 写入可提交 evidence；
- 更新 `firmware/tab5/README.md` 与 `docs/review/tab5-evidence.md` 的证据口径，说明历史 SHA 是点时证据。

验收：

- manifest 正例、缺 binary、脏工作树、敏感字段扫描测试；
- 使用 ESP-IDF v5.5.5 顺序构建 P4 Stage 1、P4 Stage 2、C6，三者退出 0；
- 为三套当前产物生成 manifest 并独立用 `stat`/`shasum -a 256` 复核；
- 最终 `pnpm gate` 退出 0。

## 6. 系统激活与真实设备验收（主会话执行）

代码 readback 通过后，由主会话执行，Grok 不执行：

1. 备份当前 `.env`、DB 与 Serve status（不打印 secret）；
2. 用配置工具补齐本地 test profile，选择现场确认空闲的 loopback 端口；
3. 启动当前仓库 Gateway，`/health` 返回 200；
4. 在不改变既有 Serve listener 的前提下新增独立 HTTPS listener，前后程序化对比既有路由；
5. 用本机真实 Chromium 完成 smoke；
6. owner 用 Harmony 手机实际打开 HTTPS URL、配对、收显、read/reply/重连；
7. 其他 Pad/Windows/Mac 逐台补证据；不可操作的设备保持 ⚠️；
8. owner 选定窗口后再执行 Mac mini launchd 和重启验收；
9. Tab5 到货后按 `firmware/tab5/README.md` 分 Stage 1/2 实测，C6 仅在明确握手错误时处理。

## 7. 独立 readback 门禁

每批实施结束后启动新的零上下文 Codex CLI：

- 固定 `codex exec -s read-only -C <repo> -m gpt-5.6-sol --json ... < /dev/null`；
- 读取本计划、readiness 报告和实际 diff；
- 逐项给 ✅/⚠️/❌/🔀、分级 findings、真实门禁输出与修复清单；
- 第一次红灯退回原 Grok session；第二次同一条仍红则停止原 session，按全局规则向 owner 报告后换
  新施工会话；
- 最终报告写 `docs/review/2026-08-28-cross-device-hardening-impl-readback.fable.md`。
