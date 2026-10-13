# 跨设备加固 P0 对抗性实施验收报告

## TL;DR

**结论：REJECT。**

- 九项返工台账：**7 ✅ / 2 ⚠️ / 0 ❌**。
- Findings：**1 High / 1 Medium / 2 Low**。
- P0.1 Web ID：✅
- P0.2 真实 Chromium：✅
- P0.3 本地配置、preflight、launchd：⚠️
- 最新主机 gate 与 Chromium 三连跑均为绿色，但未覆盖本轮发现的反例。
- 阻断项：
  1. 配置生成器可把 secret 写入任意 tracked 文件，违反“只写 gitignored 本地文件”的 P0 红线。
  2. URL 一致性仍存在合法 IPv6 错拒和缺失/保留错误 URL 的误放行。
  3. 路径脱敏仍未满足“所有错误和输出不泄露绝对路径或路径片段”。

## 1. 审查坐标

- 仓库：`[repo]`
- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- `main..HEAD` 共 4 个本轮真实 `git log` 提交：
  - `7ab4349 docs: 完成 full v1 对账收口`
  - `4b89195 fix: 强制事件关联标识贯穿契约`
  - `9abd41b feat: 完成部署运维与安全 source hook`
  - `e1e7d99 feat: 实现 Tab5 双阶段固件与配套 C6 构建`
- 暂存区为空。
- 工作树：16 个 tracked 修改、13 个 untracked 文件；tracked diff 为 `532 insertions / 65 deletions`。
- 审查前后 `git status` 一致。
- 仓库内未发现额外 `AGENTS.md`。
- 仅审 P0；未审 P1/P2。
- 未读取 Grok session、events JSONL 或实施推理。
- 未读取 `.env` 内容。审查前后仅 `stat`，均为：
  - mode `600`
  - size `455`
  - mtime `2026-08-28T16:12:26+0800`

## 2. 方法与证据边界

按 `impl-review` 的证据纪律执行：

1. 完整读取 P0 计划、第二轮 rereview、历史 host evidence、另外两份相关 untracked review、完整 runbook。
2. 阅读当前全部 tracked diff、13 个相关 untracked 文件、package scripts、浏览器与 preflight 测试。
3. 静态追踪配置、preflight、launchd、Web ID、真实浏览器及 reply 调用链。
4. 使用假文件操作、管道输入及纯函数探针复现边界，不实际改文件。
5. 当前只读环境未运行会创建临时数据库、Vite 缓存或 Chromium profile 的门禁；不把这种限制误判为产品失败。
6. 历史 host evidence 与本轮主会话新证据、当前只读证据分别记录，不相互冒充。

## 3. Findings

### High H1：配置生成器可覆盖任意 tracked 文件并写入新 secret

P0 红线要求生成器“只写 gitignored 本地文件”：`docs/09-cross-device-hardening-IMPL-PROMPT.md:30-31`。

实际实现：

- CLI 原样接受任意 `--env-file`：`src/local-env.ts:392-416`。
- `initLocalEnv()` 对目标没有仓库边界、gitignore、文件名或 tracked 状态检查：`src/local-env.ts:252-264`。
- 缺少 secret 时会生成并加入内容：`src/local-env.ts:360-373`。
- 最终对任意目标执行原子替换：`src/local-env.ts:379-380`、`src/local-env.ts:195-227`。
- `.gitignore` 中预期的配置范围是 `.env`、`.env.*`：`.gitignore:32-35`。
- 现有 CLI 测试只有临时 `.env` 正例，没有 tracked、仓库外或参数缺值负例：`tests/preflight.test.ts:872-888`。

本轮用完全假的写入/rename hook 指向 `package.json`，未真实修改文件：

```json
{
  "default_mode_accepts_tracked_destination": true,
  "repository_file_unchanged_by_mock": true
}
```

即使没有 `--replace`，普通 tracked 文件因不存在 `OCTO_*` 键，也会进入生成 secret 和 rename 路径。真实执行可损坏代码/文档、把新 secret 写入可提交文件并将其 mode 改为 600。

**判定：High，直接阻断 P0。**

### Medium M1：URL 一致性仍有三个未覆盖反例

#### 1. 合法展开式 IPv6 被 helper 自己拒绝

`loadConfig()` 接受所有 `isIP(host) !== 0` 的明确 IP：`src/config.ts:79-85`。但 URL 比较只去括号、转小写，没有把 IPv6 两边归一为同一规范形式：`src/local-env.ts:155-161`、`src/local-env.ts:170-193`。

本轮纯函数复现：

```json
{
  "canonical_config_accepts_expanded_ipv6": true,
  "helper_generated_url_matches": false
}
```

标准 `::1` 通过，但 `0:0:0:0:0:0:0:1` 以及展开式全局 IPv6 均被自身生成的压缩 URL 反拒。现有测试只覆盖 `::1`：`tests/preflight.test.ts:560-588`。

#### 2. 缺失 `OCTO_URL` 被 preflight 跳过

`assertUrlConsistency()` 对缺失 URL 直接返回：`src/preflight.ts:329-335`；该检查由 `runPreflight()` 调用：`src/preflight.ts:373-377`。

但 CLI 在缺失 URL 时固定使用 `127.0.0.1:8787`：`src/cli.ts:51-59`，Mac Surface 同样具有独立默认值：`src/adapters/mac-surface.ts:17-20`。因此自定义 `OCTO_PORT=19001`、遗漏 `OCTO_URL` 的配置可通过 URL 检查，CLI 却向错误端口发送 bearer token。

纯函数探针结果：

```json
{
  "config_port": 19001,
  "cli_exit": 0,
  "cli_uses_config_port": false
}
```

#### 3. no-replace 可成功保留错误 URL

当调用者提供正确 `options.url` 时，代码先验证“请求值”，再由 `nextManagedValue()` 因 no-replace 保留现有值，之后没有验证最终有效值：`src/local-env.ts:229-242`、`src/local-env.ts:314-321`。

复现：

```json
{
  "succeeded": true,
  "kept_existing_mismatch": true,
  "effective_url_matches": false
}
```

根 pathname、credentials、query、hash 的拒绝已经修对：`src/local-env.ts:183-191`、`tests/preflight.test.ts:560-602`；问题在 IPv6 规范化、URL 缺失和最终有效值校验。

**判定：Medium，阻断 P0。**

### Low L1：路径脱敏仍可泄露绝对路径或带空格片段

两份 redactor 都采用根目录 allowlist，且 `file://` 模式在空格处终止：

- `src/local-env.ts:71-84`
- `scripts/launchd.mjs:46-55`

本轮纯函数探针：

```json
{
  "file_uri_space_clean": false,
  "bin_path_clean": false,
  "generic_abs_clean": false
}
```

此外，`launchd status` 直接输出未经脱敏的 `launchctl print` stdout：`scripts/launchd.mjs:233-240`，可能包含 plist、Node、工作目录和日志的绝对路径。

现有测试只覆盖特定 `/Users/...` 文本及以 `at` 开头的栈行：`tests/preflight.test.ts:890-907`；没有覆盖：

- 非栈行中的带空格 `file://` URL；
- `/bin`、非 allowlist 根目录；
- `launchd status` 原始输出。

相关 untracked rereview 本身也残留绝对本机链接，例如 `docs/review/2026-08-28-cross-device-hardening-p0-rereview.md:42-56`。

**风险等级为 Low，但它直接违反第 9 项验收语义，因此仍阻断本次严格 P0 ACCEPT。**

### Low L2：Node 单测仍会副作用式读取真实 `.env`

`tests/cli.test.ts:2` 导入 `runCli`，而被导入模块顶层执行 `dotenv/config`：`src/cli.ts:3`。当前测试调用均显式传入假 env，例如 `tests/cli.test.ts:20-27`、`tests/cli.test.ts:51-58`，因此没有发现断言依赖真实值；该 import 也不是本次 diff 新增。

但主机 `pnpm test` 并非完全 hermetic，实际可能读取真实 `.env` 到测试进程。本轮没有读取其值，亦未发现值被输出。

**Low、非新增回归，不单独阻断 P0。**

## 4. 九项返工矩阵

| # | 状态 | 当前代码与测试 | 主机门禁证据 | 本轮只读复核 |
|---|---|---|---|---|
| 1. env 原子替换 | ✅ | temp 写入、chmod、fsync、stat 均在 rename 前，异常清理 temp：`src/local-env.ts:195-227`；正式 chmod 故障测试：`tests/preflight.test.ts:306-329` | 当前 77-test gate 通过 | 对 write/chmod/open/fsync/close/stat/rename 七个阶段逐一注入失败，均得到 `original_unchanged=true`、`temp_left=false`、`rename_completed=false` |
| 2. dotenv replace/no-replace 全矩阵 | ✅ | 使用 dotenv 取有效值并保留未改原行，按最后有效键替换/去重：`src/local-env.ts:101-153`、`src/local-env.ts:252-303`；两种矩阵：`tests/preflight.test.ts:148-246` | 当前 77-test gate 通过 | no-replace 的 export/注释/引号/空白/重复/CRLF 均保留；replace 的轮换、去重、CRLF、IPv6 URL 同步均为 true |
| 3. 隔离 shell `OCTO_*` | ✅ | 先删除所有继承 `OCTO_*`，再载入指定文件：`src/preflight.ts:68-83`；launchd 明确传 repo `.env`：`scripts/launchd.mjs:142-160`；测试：`tests/preflight.test.ts:802-839` | 当前 77-test gate 通过 | 使用 `.env.example` 复现：shell source/owner 未被采用、文件 host 被加载、非 OCTO 环境保留 |
| 4. env 类型、最近祖先、SQLite/WAL/SHM 零生产写 | ✅ | env 在 read 前验普通文件：`src/preflight.ts:68-81`；最近已有祖先：`src/preflight.ts:127-166`；SQLite 复制到私有临时目录后检查并核对生产 artifact：`src/preflight.ts:197-327`；权限与 WAL/SHM：`src/preflight.ts:387-465` | 当前 77-test gate 通过，包含正常/损坏/WAL/SHM/祖先专项 | CLI 对目录 env 返回结构化 `env_file=failed`，无原生栈；当前会话未因只读限制重复创建临时 DB |
| 5. IPv4/IPv6 与 root-origin URL 一致 | ⚠️ | 短式 IPv6、IPv4、path/query/hash 已修：`src/local-env.ts:155-193`、`tests/preflight.test.ts:560-602`；CLI 使用 origin：`src/cli.ts:59` | gate 绿色，但用例只覆盖 `::1` | 展开式 IPv6 自拒；缺 URL 被跳过；no-replace 可成功保留错误 URL。见 M1 |
| 6. ntfy 缺 callback 在写前失败 | ✅ | ntfy/callback 在文件写入前决定：`src/local-env.ts:337-373`；测试：`tests/preflight.test.ts:248-289` | 当前 77-test gate 通过 | 纯内存复现 `failed_before_write=true`；补 callback 后 topic 保留、callback secret 为独立 64 hex |
| 7. launchd replace 不信任任意 HTTP 200 | ✅ | preflight 现在不再有 allow-installed-listener/HTTP 健康绕过，端口 bind 失败即拒绝：`src/preflight.ts:168-195`；install 在任何输入、目录、plist、launchctl 前执行 preflight：`scripts/launchd.mjs:164-195`；runbook 要求先停旧服务：`docs/08-runbook.md:225-245` | 当前 77-test gate 通过；相关测试：`tests/preflight.test.ts:377-440`、`tests/ops.test.ts:222-287` | hook 探针得到 `order=["preflight"]`，未进入 plist/bootout/bootstrap |
| 8. Web ID 熵与旧 key 兼容 | ✅ | 完整 UUID、12-byte fallback、明确无 Crypto 错误、旧 key 复用：`web/device-id.js:1-42`；测试：`tests/web-device-id.test.ts:25-89` | 当前 Node gate 及真实 Chromium fallback 通过 | 纯函数复现：完整 UUID、96-bit fallback、legacy reuse、无 Crypto 明确错误均为 true |
| 9. 输出与错误不泄露路径 | ⚠️ | env/preflight 普通成功输出已去路径，常见带空格 POSIX 栈已处理：`src/local-env.ts:71-84`、`src/preflight.ts:494-545` | 当前 gate 绿色 | `file://` 带空格、非 allowlist 根路径及 raw launchd status 仍泄漏。见 L1 |

汇总：**7 ✅ / 2 ⚠️ / 0 ❌**。

## 5. P0.1–P0.3 总体对账

| P0 项 | 状态 | 结论 |
|---|---|---|
| P0.1 Web device ID 与诊断 | ✅ | 完整 UUID、96-bit fallback、无 Crypto 错误、诊断 UI、确认重置、旧 localStorage key 兼容、安全 DOM 均已实现：`web/device-id.js:1-42`、`web/app.js:28-47`、`web/app.js:192-219`、`tests/web-device-id.test.ts:25-89` |
| P0.2 真实浏览器 smoke | ✅ | Playwright Chromium 实际导航产品页并完成 pairing、visible、reply、read、reload：`tests/browser.test.ts:103-215`；离线期直接改变权威 SQLite 状态，重启后 DOM 必须新增 offline Activity 并删除旧 Activity：`tests/browser.test.ts:217-285`；不是保留旧 DOM 的假阳性 |
| P0.3 本地配置与 preflight | ⚠️ | 原子性、dotenv、隔离、权限、SQLite、ntfy、launchd 顺序主体已完成，但任意目标写入 H1、URL M1 和输出 L1 未关闭 |

## 6. 安全边界复核

- Web 渲染继续使用 `textContent`、`replaceChildren` 和 DOM 创建 API：`web/app.js:55-108`；静态负例测试：`tests/web-device-id.test.ts:76-89`。
- reply 最终只写 SQLite reply 表并记 `destination=test-inbox`、`sideEffectAllowed=false`：`src/activity-service.ts:161-198`。
- HTTP 与 WS reply 均调用同一 `recordReply()`，没有新增 shell/agent/tool 路径：`src/gateway.ts:405-425`、`src/gateway.ts:510-529`。
- Browser smoke 查询的也是 owner 鉴权 `test-inbox`：`tests/browser.test.ts:176-186`。
- 当前 diff 与全部相关 untracked 文件的常见私钥/token 签名扫描未发现真实 secret；测试中为明确假值。
- `.env` 内容未读、未输出，元数据前后不变。

## 7. 门禁证据

### 7.1 本轮主会话提供的当前主机证据

这些是题面声明的 Grok 完成后独立主机会话事实，不冒充本只读会话命令：

```text
CI=true pnpm test:browser
连续 3 次 exit 0
每次：1 file / 2 tests passed
耗时约：2.11s、1.93s、1.95s
```

```text
CI=true pnpm gate
exit 0
eslint：通过
tsc --noEmit：通过
vitest：10 files / 77 tests passed
browser：1 file / 2 tests passed
E2E：
  status=passed
  visible_within_ms=5
  read_convergence_within_ms=1
  offline_reconnect_converged=true
  reply_side_effect_allowed=false
tsc build：通过
```

### 7.2 历史 host evidence

`docs/review/2026-08-28-cross-device-hardening-p0-host-gate-evidence.md:9-60` 只记录更早的 57-test 和 68-test 两轮结果。它证明此前主机 runner/Chromium 可用，但不是当前 77-test 工作树的替代证据。

### 7.3 本只读会话真实执行

```text
$ ./node_modules/.bin/eslint .
exit_code=0
stdout/stderr：空

$ ./node_modules/.bin/tsc --noEmit
exit_code=0
stdout/stderr：空

$ ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json
exit_code=0
stdout/stderr：空

$ git diff --check
exit_code=0
```

全部 13 个 untracked 文件尾随空白扫描：

```text
rg_exit=1
```

这里 `rg` 的 1 表示无匹配；包装命令已单独接受 0/1，没有把命令失败误读为业务结论。

本会话没有执行 `pnpm gate`、Vitest 或 Chromium，因为这些命令需要创建 Vite/SQLite/浏览器临时文件或监听端口；当前环境的只读限制不能作为产品红灯，也不能冒充主机通过。

## 8. 最小修复清单

1. **阻断任意目标写入**
   - CLI 在任何读取、生成 secret、创建 temp 前，解析并验证目标。
   - 只允许仓库内经 `git check-ignore` 确认的本地配置路径，或采用明确的 `.env`/`.env.*` allowlist。
   - 拒绝 tracked 文件、仓库外路径、目录、危险 symlink 和缺失 option value。
   - 增加 `package.json`、普通文档、仓库外路径、`--env-file --replace` 负例，并校验目标 hash/mode/临时文件均不变。

2. **闭合 URL 最终有效值**
   - 使用同一 URL/IP canonicalization 比较压缩及展开式 IPv6。
   - preflight 对缺失 `OCTO_URL` 明确失败，或从最终 host/port 得出唯一 canonical origin 并让所有消费者复用。
   - no-replace 时校验最终保留的 URL，而不是仅校验请求值。
   - 增加展开式 IPv6、缺 URL + 自定义端口、已有错误 URL + 正确请求值、Mac Surface origin 用例。

3. **统一并补全路径脱敏**
   - 只保留一个共享 redactor。
   - 覆盖带空格 `file://`、任意 POSIX 根、`/bin`、Windows 路径及非栈错误行。
   - `launchd status` 输出必须脱敏或改为结构化安全摘要。
   - 清理拟提交 review 文档中的本机绝对链接。

4. **门禁隔离补强（低风险）**
   - 将 `runCli` 可测试模块与 `dotenv/config` 可执行入口拆开，确保 Node 测试不读取真实 `.env`。
   - 用空环境执行一次完整 gate，证明没有真实配置依赖。

5. 修复后重新执行：
   - `CI=true pnpm test:browser` 连续三次；
   - `CI=true pnpm gate`；
   - `git diff --check`；
   - tracked/untracked secret、绝对路径和尾随空白扫描；
   - 新的零上下文只读 readback。

## 9. 最终判定

**REJECT。**

虽然第二轮的原子写入、dotenv 矩阵、env 类型、最近祖先、SQLite/WAL/SHM、launchd 占用处理和真实 Chromium 重连均已有可信修复，但当前仍存在 **1 个 High、1 个 Medium**，且九项中第 5、9 项未完全满足。依据题定规则，不能 ACCEPT。