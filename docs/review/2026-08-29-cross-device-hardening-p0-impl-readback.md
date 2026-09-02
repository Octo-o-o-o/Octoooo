# Octoooo 跨设备加固 P0 实施后只读 Readback

## 1. 评估范围与仓库实况

本次仅评估 `docs/09-cross-device-hardening-IMPL-PROMPT.md` 的 P0.1、P0.2、P0.3，以及用户指定的三组 P0 安全闭环；未评估 P1/P2，未继承其他 review 文档的结论。

已完整读取用户指定文件及其直接调用链，包括 `src/cli.ts`、`src/callbacks.ts`、`src/routing.ts`、三个 adapter、browser diagnostics、Claude hook、`.env.example`、`.gitignore` 和测试/构建配置。所有相关 untracked 文件均逐一读取，没有只看 commit diff。

仓库身份复核：

```text
branch:     feat/tab5-firmware
HEAD:       7ab4349e538870bae1c116e9d782e125fff55b2d
merge-base: 876c08db220f24838f4bfac42b880b9b7fcb7d05
```

均与任务给定值一致。

相对 merge-base 的 tracked 改动：

```text
64 files changed, 4922 insertions(+), 227 deletions(-)
```

当前工作树共 62 个状态项：32 个 tracked 修改、30 个 untracked。最终 `git status --short --untracked-files=all`：

```text
 M .gitignore
 M docs/08-runbook.md
 M eslint.config.js
 M examples/claude-code/hooks/session-end.mjs
 M package.json
 M pnpm-lock.yaml
 M scripts/backup.mjs
 M scripts/e2e.ts
 M scripts/launchd.mjs
 M src/activity-service.ts
 M src/adapters/mac-notifier.ts
 M src/adapters/mac-surface.ts
 M src/adapters/ntfy.ts
 M src/callbacks.ts
 M src/cli.ts
 M src/config.ts
 M src/events.ts
 M src/gateway.ts
 M src/index.ts
 M src/providers.ts
 M src/security.ts
 M src/store.ts
 M tests/adapters.test.ts
 M tests/cli.test.ts
 M tests/gateway.test.ts
 M tests/ops.test.ts
 M tsconfig.build.json
 M tsconfig.json
 M vitest.config.ts
 M web/app.js
 M web/index.html
 M web/styles.css
?? docs/09-cross-device-hardening-IMPL-PROMPT.md
?? docs/review/2026-08-28-cross-device-and-tab5-readiness-impl-readback.fable.md
?? docs/review/2026-08-28-cross-device-hardening-p0-clean-rereview-after-fix.md
?? docs/review/2026-08-28-cross-device-hardening-p0-clean-rereview.md
?? docs/review/2026-08-28-cross-device-hardening-p0-final-rereview.md
?? docs/review/2026-08-28-cross-device-hardening-p0-final-review.md
?? docs/review/2026-08-28-cross-device-hardening-p0-host-gate-evidence.md
?? docs/review/2026-08-28-cross-device-hardening-p0-readback.md
?? docs/review/2026-08-28-cross-device-hardening-p0-rereview.md
?? scripts/endpoint.d.mts
?? scripts/endpoint.mjs
?? scripts/launchd.d.mts
?? scripts/redact-paths.d.mts
?? scripts/redact-paths.mjs
?? src/client-error.ts
?? src/endpoint.ts
?? src/local-env.ts
?? src/preflight.ts
?? src/private-fs.ts
?? src/redact.ts
?? src/test-support/browser-diagnostics.ts
?? tests/browser-diagnostics.test.ts
?? tests/browser.test.ts
?? tests/endpoint.test.ts
?? tests/preflight.test.ts
?? tests/private-fs.test.ts
?? tests/web-device-id.test.ts
?? vitest.browser.config.ts
?? web/device-id.d.ts
?? web/device-id.js
```

## 2. Findings

### Critical

无 actionable finding。

### High

#### H1. 中间路径 symlink 与缺失叶 alias collision 仍能通过安全检查

位置：

- `src/private-fs.ts:88-103`
- `src/private-fs.ts:183-241`
- `src/private-fs.ts:336-439`
- `tests/private-fs.test.ts:380-390`

反例数据流：

1. `lstatSync` 只检查完整路径的最后一个组件；中间组件若是 symlink 且目标下相应子目录已经存在，返回的是目标子目录属性。
2. `assertSafeReadableFile()` 同样只排除最终组件 symlink。
3. 缺失叶在 `identityFor()` 中只有 lexical identity，不会 canonicalize 最近存在的父目录。
4. 现有“中间 symlink”测试使用的是不存在的 `nested`，递归检查恰好停在 symlink 本身；没有覆盖 symlink 目标中子目录已经存在的情形。

本会话只读探针原始输出：

```json
{
  "parent_is_symlink": true,
  "intermediate_symlink_readable_accepted": true,
  "absent_alias_collision_accepted": true
}
```

因此 `/safe/link/existing/state.sqlite` 与 `/outside/existing/state.sqlite` 可在缺失时绕过碰撞检查；provider 等可读输入也可经中间 symlink 逃出预期目录。即使后续构造阶段再次识别碰撞，Store 已可能先创建或迁移数据库，不满足零落盘。

影响：持久化路径重定向、路径碰撞及零落盘闭环不成立。

最小修复：逐组件执行 no-follow 检查；对缺失叶使用“最近存在父目录 realpath + 未存在后缀”构造 identity；增加“symlink 目标已有完整子目录”的 DB/sidecar/JSONL/provider/env/collision 测试矩阵。

#### H2. `dev`/`start` 在校验 `.env` 元数据前已由 dotenv 跟随读取

位置：

- `src/index.ts:5-8`
- `src/config.ts:171-180`
- `package.json:16`
- `package.json:27`
- `scripts/backup.mjs:1-3`

`src/index.ts` 先执行：

```ts
await import("dotenv/config");
```

随后才调用 `loadConfig()`。`loadConfig()` 仅把 `envFile` 加入碰撞比较，没有要求其为 no-follow 普通文件、exact `0600`、`nlink=1`。`dev` 和 `start` 也没有前置运行 preflight。

本会话纯探针确认：

```json
{
  "env_target_is_symlink": true,
  "env_target_is_directory": false,
  "load_config_accepted": true
}
```

例如 `.env -> /outside/secrets.env` 会在安全检查之前被 dotenv 跟随读取；wide-mode 或 hardlink `.env` 也不会被直接运行入口拒绝。preflight 和 env 生成器自身的检查不能约束绕过它们的 `pnpm dev`、`pnpm start` 或 backup 入口。

影响：secret 文件 symlink/hardlink/mode 的 fail-closed 要求不成立。

最小修复：所有读取 `.env` 的入口先以 no-follow 方式验证普通文件、exact `0600`、`nlink=1`，再解析内容；不能在验证前导入 `dotenv/config`。

#### H3. backup 绕过持久化路径安全策略并会静默 chmod 已有目录

位置：

- `scripts/backup.mjs:3-14`
- `scripts/backup.mjs:55-89`
- `scripts/backup.mjs:97-138`
- `tests/ops.test.ts:47-98`
- `tests/ops.test.ts:412-457`

反例数据流：

- `existsSync()`、`new Database(path)`、`readFileSync()` 和 `statSync()` 都会跟随中间或最终 symlink。
- DB/JSONL 未检查 FIFO、mode、hardlink、路径碰撞。
- `mkdirSync(backupRoot, {recursive:true})` 后无条件 `chmodSync(backupRoot, 0o700)`；已有父目录或 symlink 目标会被修改。
- verify 路径也使用跟随式 `readFileSync/statSync`。
- 现有测试覆盖正常备份和错误输出脱敏，没有覆盖这些安全矩阵。

可能结果包括读取外部 symlink/hardlink 数据、在 FIFO 上阻塞，以及静默改变已有 backup 根目录权限。

最小修复：backup/verify 复用统一 private-fs no-follow 校验与碰撞规则；已有目录权限不合格时拒绝，不能自动 chmod；为 DB、sidecar、JSONL、backup root 和 manifest 增加完整反例矩阵。

#### H4. Gateway 仍在获得监听端口前创建/迁移数据库及 JSONL

位置：

- `src/gateway.ts:83-133`
- `src/store.ts:71-95`
- `src/events.ts:48-61`
- `src/index.ts:5-8`
- `tests/preflight.test.ts:498-560`
- `tests/ops.test.ts:327-395`

实际顺序：

1. `new Gateway()` 调用 `new Store()`。
2. Store 创建 SQLite、切换 WAL、执行 migration。
3. `new EventJournal()` 创建日志目录和 JSONL。
4. 之后 `gateway.start()` 才执行 `server.listen()`。

因此当直接运行 `dev/start` 并在 `listen()` 收到 `EADDRINUSE` 时，DB、WAL/SHM 及 JSONL 已可能创建或修改。

现有端口占用测试只覆盖只读 preflight 和 launchd 的调用顺序，没有覆盖直接 `new Gateway(...); await start()` 的零落盘保证。host evidence 中的 `runtime_collision=rejected artifacts=zero` 也不是 occupied-port 路径。

影响：明确要求的“Gateway 晚失败零落盘”不成立。

最小修复：二阶段初始化，先取得监听端口所有权，再构造持久化服务；后续失败须关闭 listener。增加直接 Gateway occupied-port 测试，并逐项比较 DB、`-wal/-shm/-journal`、JSONL 前后指纹及目录内容。

### Medium

#### M1. `env:init` 在未指定 `--replace` 时仍会覆盖已有 `OCTO_URL`

位置：

- `src/local-env.ts:331-369`
- `src/local-env.ts:379-383`

反例配置：

```dotenv
# 已有有效且独立的 source/owner secret
OCTO_URL=http://127.0.0.1:9999
# OCTO_HOST / OCTO_PORT 未设置
```

默认初始化会把缺失的 host/port 写为 `127.0.0.1:8787`，令 `hostOrPortWritten=true`，进而把已有 `OCTO_URL` 改写为 `http://127.0.0.1:8787`，即使 `replace=false`。

影响：违反“已有值默认不覆盖”，并可能静默改变消费者 endpoint。

最小修复：未给 `--replace` 时保留现有 URL；若它与将写入的 host/port 不一致，应 fail-closed 或从已有 URL 安全派生缺失项，而不是覆盖 URL。

#### M2. primitive cleanup failure 生成的 stack 未脱敏

位置：

- `src/test-support/browser-diagnostics.ts:11-20`
- `src/test-support/browser-diagnostics.ts:57-72`
- `tests/browser-diagnostics.test.ts:153-176`

`sanitizeBrowserError()` 只有在原值是 `Error` 时才替换 stack。原值为 string/object 时，新建 `Error` 自带的绝对源码路径 stack 被直接保留。

本会话探针：

```json
{
  "primitive_stack_has_repo_path": true,
  "cleanup_stack_has_repo_path": true
}
```

现有测试只抛出 `Error` 实例，没有覆盖 primitive rejection。

影响：browser cleanup/fallback 的失败出口可能泄漏工作区绝对路径。

最小修复：无论输入类型都脱敏最终生成的 stack；没有可信原始 stack 时仅保留已脱敏 message。补 string/object rejection 测试。

#### M3. 地址 redactor 漏掉展开形式 IPv6 loopback 和 `localhost`

位置：

- `scripts/redact-paths.mjs:1-7`
- `src/test-support/browser-diagnostics.ts:7-19`

当前仅匹配文本形式 `::1`。探针输出：

```json
{
  "expanded_loopback": "http://[0:0:0:0:0:0:0:1]:8787/ws",
  "localhost": "http://localhost:8787/ws",
  "cgnat": "http://[addr]:8787/ws"
}
```

POSIX/Windows/file URI/extended UNC/Unicode mixed UNC、RFC1918、CGNAT 和普通标签负例均按预期；缺口限于等价 loopback 表达。

影响：browser/page/HTTP/WS diagnostics 仍可能输出真实 loopback endpoint。

最小修复：解析并 canonicalize host token，覆盖展开/压缩 IPv6 loopback、IPv4-mapped loopback、方括号形式和 `localhost`；保留普通标签负例。

### Low

无 actionable finding。

## 3. P0 验收矩阵

### P0.1 / P0.2 / P0.3

| 验收项 | 状态 | Readback |
|---|---|---|
| P0.1 稳定 Web 设备身份 | ✅完成 | `randomUUID` 优先、12-byte/96-bit fallback、显式 crypto failure、身份持久化与 reset 均已实现；纯探针全部为 true。 |
| P0.2 真实 Chromium smoke | ⚠️部分 | 测试确实调用 Playwright Chromium 和 `page.goto()`，覆盖 pairing/approve/auth/visible/reply/read/reload；offline reconnect 通过停 Gateway、直接修改权威 Store 后重启验证，不是 raw WS 假阳性。host evidence 记录 Chromium 2/2 通过，但 browser diagnostics 仍有 M2/M3。 |
| P0.3 config/env/preflight/launchd | ⚠️部分 | 独立 secret、原子生成、0600、只输出键名、只读 preflight、SQLite 副本 integrity、launchd 前置 preflight 和 runbook 基本完成；但存在 H2、H3、H4、M1。 |

### 安全闭环 A：canonical endpoint / callback / ntfy / secrets

| 项目 | 状态 | Readback |
|---|---|---|
| wildcard、IPv4-mapped wildcard alias | ✅完成 | 等价 unspecified 地址统一 canonical；未授权 remote listen 被拒绝。 |
| localhost、URL-only、默认 host/port | ✅完成 | CLI、Mac adapter、hook 与 Gateway 的 origin/WS/events 派生一致；不一致 URL 被拒绝。 |
| callback scheme/userinfo/query/fragment | ✅完成 | 仅 HTTPS 或 HTTP loopback；userinfo、query、fragment、非法/空配置均拒绝。 |
| ntfy server/topic/token 空键和默认值 | ✅完成 | 键存在即完整校验；空白 server/token 拒绝；仅键缺失时使用默认/匿名。 |
| source/owner/callback secret 独立性 | ✅完成 | 强度与两两不同均在 config 加载时校验。 |

### 安全闭环 B：持久化路径

| 项目 | 状态 | Readback |
|---|---|---|
| DB 主文件及 `-wal/-shm/-journal` 最终组件 | ✅完成 | 普通文件、exact 0600、`nlink=1` 和全 sidecar 枚举已实现。 |
| JSONL 最终组件、短写与 Unicode | ✅完成 | no-follow append、Buffer 偏移循环和 Unicode roundtrip 已实现。 |
| provider 最终组件 | ✅完成 | 要求普通可读且不静默改 mode；最终 symlink/broken/directory/FIFO 拒绝。 |
| 中间 symlink / 缺失叶 alias collision | ❌未做 | H1 的现有子目录与缺失叶反例通过。 |
| runtime `.env` symlink/hardlink/mode | ❌未做 | H2：dotenv 在安全校验前读取。 |
| Gateway late failure 零落盘 | ❌未做 | H4：端口绑定晚于 Store/EventJournal 构造。 |
| backup 路径安全与已有父目录权限 | ❌未做 | H3：跟随 symlink/hardlink/FIFO，且无条件 chmod 已有 backup root。 |
| preflight 不创建/迁移生产 DB | ✅完成 | 使用副本做 integrity，且对生产 artifacts 前后 snapshot；静态调用链符合只读设计。 |

### 安全闭环 C：跨平台脱敏及失败出口

| 项目 | 状态 | Readback |
|---|---|---|
| POSIX/Windows/file URI/extended/Unicode/mixed UNC | ✅完成 | 当前 SoT 和 host focused tests 覆盖相应正例及普通标签负例。 |
| RFC1918/CGNAT/canonical `::1` | ✅完成 | 均被替换；canonical `::1` 当前输出虽为双层方括号，但不泄漏地址。 |
| 展开 IPv6 loopback/localhost | ❌未做 | M3 反例保持原文。 |
| 24–39 字符 callback、短 ntfy token | ✅完成 | exact-secret 替换先于通用 credential 正则，纯探针及 host evidence 均确认。 |
| HTTP/WS typed client error | ✅完成 | 只有 `HttpError`/`ClientError` 保留安全消息；未知普通 `Error` 固定为内部错误，不再按关键词透传。 |
| browser launch/main/fallback 的 Error 与页面诊断 | ✅完成 | 对 `Error` 实例及 page diagnostic 使用统一 SoT。 |
| browser primitive/cleanup stack | ❌未做 | M2 可回传当前仓库绝对路径。 |

### Web 与副作用红线

| 项目 | 状态 | Readback |
|---|---|---|
| 安全 DOM API | ✅完成 | Web 使用 `createElement`、`textContent`、`replaceChildren`；`rg` 未发现 `innerHTML/outerHTML/insertAdjacentHTML/document.write`。 |
| reply 仅进 test-inbox | ✅完成 | HTTP/WS reply 的 destination 均固定为 `test-inbox`。 |
| reply `side_effect_allowed=false` | ✅完成 | `ActivityService.reply()` 写入的 event 明确为 false。 |
| 不引入 agent/shell 回程 | ✅完成 | reply 调用链未发现 `child_process`、shell 或真实 agent 执行。 |
| `test:browser` 纳入总 gate | ✅完成 | `package.json:26` 明确包含。 |

## 4. 本会话命令与原始结果

### 当前 readback 会话

| 命令 | 退出码 | 原始结果摘要 |
|---|---:|---|
| `git branch --show-current && git rev-parse HEAD && git merge-base HEAD main` | 0 | `feat/tab5-firmware`；HEAD 与 merge-base 如第 1 节。 |
| `git status --short --untracked-files=all` | 0 | 32 tracked 状态项、30 untracked；完整列表见第 1 节。 |
| `git diff --shortstat 876c08db...` | 0 | `64 files changed, 4922 insertions(+), 227 deletions(-)`。 |
| `git diff --check 876c08db220f24838f4bfac42b880b9b7fcb7d05` | 0 | 无输出。 |
| `CI=true pnpm lint` | 0 | `eslint .` 完成，无错误。 |
| `CI=true pnpm typecheck` | 0 | `tsc --noEmit` 完成，无错误。 |
| 聚焦 `pnpm exec vitest run`：7 个指定测试文件 | 1 | 在加载配置前因 `EPERM` 无法创建 `node_modules/.vite-temp/...`；未执行测试。 |
| 直接 Vitest `--configLoader runner`：同 7 文件 | 1 | 7 suites failed、`Tests no tests`；原因是 sandbox 拒绝创建系统 temp SSR 目录。 |
| `CI=true pnpm test:browser` | 1 | 配置加载前因 `.vite-temp` 的 `EPERM` 失败；未启动 Chromium、测试数为 0。 |
| Web unsafe DOM `rg` | 1 | 无匹配；该退出码表示 `rg` 未找到模式。 |
| device-id 内联纯探针 | 0 | `uuid_path=true`、`fallback_96bit=true`、`persistent_reuse=true`、`explicit_failure=true`、`identity_cleared=true`。 |
| endpoint 内联矩阵 | 0 | mapped wildcard、localhost、default URL/WS 正常；port 80 mismatch 与 foreign URL-only 均拒绝。 |
| callback/ntfy config 矩阵 | 0 | `invalid_cases=11,rejected=11,valid_callback=true,valid_ntfy=true`。 |
| 合并路径/浏览器/地址纯探针 | 0 | 暴露 H1、M2、M3；完整 JSON 见对应 finding。 |
| `.env` 仅元数据检查 | 0 | `non_symlink`、mode `600`、nlink `1`、inode `689279924`、mtime `1787904746`、size `455`；未发现 env-init temp。 |
| 最终工作树状态摘要 SHA-256 | 0 | `a0408442ab08b899419136a5fa2761b3dd602620c3cf374bb378cec9c8fbf953`。 |

Vitest/Chromium 的退出 1 是只读 sandbox 临时文件权限限制，不能解释为产品测试失败，也不能解释为通过。

### Host evidence：仅转录并核对，未在本会话重跑

来源：`docs/review/2026-08-28-cross-device-hardening-p0-host-gate-evidence.md`。

| Host evidence | 文档记录 |
|---|---|
| P0-A focused | 4 条命令 exit 0；6 files / 71 tests passed。 |
| P0-B focused | 4 条命令 exit 0；11 files / 202 tests passed；6 个宿主探针报告 passed。 |
| P0-C focused | 5 条命令 exit 0；4 files / 61 tests passed；Playwright 1 file / 2 tests passed。 |
| 最终 `CI=true pnpm gate` | exit 0；eslint 0、typecheck 0、Node Vitest 13 files / 218 tests、Chromium 1 file / 2 tests、E2E visible/read/offline reconnect passed、build 0。 |
| `.env` host 元数据 | mode 0600、size 455、inode 689279924、mtime 1787904746、nlink 1；与本会话只读检查一致。 |

这些 host 结果与当前 package scripts、测试文件和主要 happy path 相符，但没有覆盖本报告的以下反例：已有后代的中间 symlink、缺失叶 alias collision、直接 runtime dotenv、backup 安全矩阵、Gateway occupied-port 构造顺序、primitive browser stack、展开 IPv6 loopback。因此 host 全绿不能覆盖当前代码红灯。

## 5. 敏感值与副作用说明

- 本会话未读取或打印 `.env` 内容，只使用 `lstat/stat/find` 检查类型、mode、nlink、inode、mtime、size 和临时文件名。
- 未运行 `env:init`、backup、Gateway、E2E 或浏览器 smoke；未创建/迁移生产 DB。
- 未调用 Tailscale、`launchctl`、进程管理或外部网络；未执行任何对外动作。
- 未修改任何文件，未 commit/push。最终完整工作树状态与开始时相同。
- Vitest/pnpm 尝试创建缓存或系统临时目录时被 sandbox 以 `EPERM` 拒绝；没有把这些环境失败冒充产品结论。
- host evidence 记录实施阶段曾因错误参数转发重建 gitignored `.env`；这是历史副作用，不是本评估会话产生，也不构成 `.env` 配置验收。
- Tab5/真实外设到货证据不属于本次 P0 代码判定，未作为拒绝原因。

## 6. 最终判定

P0 REJECT
