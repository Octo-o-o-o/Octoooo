# P0 对抗复审报告

## 身份与范围

- 仓库：`<repo-root>`
- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- `main` / merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- HEAD 相对 merge-base 共 4 个提交。
- 暂存区为空；tracked 工作区 stat 为 `32 files changed, 2614 insertions(+), 522 deletions(-)`，另有未跟踪 P0 源码、测试和文档。
- 仅读取计划第 1–94 行；未读取或评价 P1/P2、固件内容。
- 共使用 12/12 组 shell 命令，没有写报告文件。

## Findings

### Critical

无。

### High

#### H1. 身份检查与删除不是原子操作，替换文件仍可能被删

[PrivateCreationTracker.rollback](../../src/private-fs.ts#L78) 先 `lstat` 并比较 dev/ino，随后再按路径 `unlinkSync`/`rmdirSync`；[copyRegularFileNoFollow](../../src/private-fs.ts#L745) 同样先检查目标 inode，再执行 `unlinkSync`。若并发进程在检查通过后、删除前替换路径，删除会落到替换文件。

现有测试只覆盖“替换发生在身份检查之前”，没有覆盖这个 check-then-unlink 窗口：[tests/private-fs.test.ts:1214](../../tests/private-fs.test.ts#L1214)。

这使“identity-based rollback”及“copy cleanup 不删除替换文件”仍不成立。

#### H2. 备份写入存在 create-close-reopen 截断竞态

[writePrivateFileExclusive](../../src/private-fs.ts#L711) 先创建并关闭文件，随后重新按路径用 `O_TRUNC` 打开。并发替换成另一个普通文件时，`O_NOFOLLOW` 不会阻止其被截断和写入。

该函数直接用于数据库、JSONL 和 manifest 备份产物：[src/backup.ts:215](../../src/backup.ts#L215)。本轮搜索未发现该函数的直接竞态测试。应使用创建时取得的同一个 fd 完成写入、校验和关闭。

#### H3. `Store` 构造中途失败无法可靠关闭或回滚 SQLite 产物

[Gateway.initializePersistence](../../src/gateway.ts#L171) 只有 `new Store()` 成功返回后才赋值 `storeInternal`。但 [Store 构造函数](../../src/store.ts#L72) 会依次打开数据库、切换 WAL、执行迁移、检查 sidecar，没有异常时的显式 `database.close()`。

因此构造阶段失败时：

- Gateway catch 中的 `this.storeInternal?.close()` 看不到该实例；
- 新建 SQLite sidecar 没有记录进 `PrivateCreationTracker`；
- 既有数据库可能已执行部分迁移，而 tracker 不会恢复既有文件内容。

现有“既有 DB 不变”测试使用已经迁移到当前 schema 的数据库，并在构造成功后的 `afterStore` 注入失败，[tests/gateway.test.ts:871](../../tests/gateway.test.ts#L871)，没有覆盖构造/迁移中途失败。

### Medium

#### M1. runtime env 与 `env:init` 仍有路径替换/丢更新窗口

[src/runtime-env.ts:16](../../src/runtime-env.ts#L16) 先验证 mode/nlink，再通过另一次路径打开读取；并发替换成普通但过宽或 hardlink 文件后，第二次读取只检查文件类型。

`env:init` 也在读取原文件后无 inode/version 复核地 `renameSync` 覆盖目标，[src/local-env.ts:235](../../src/local-env.ts#L235)。并发 owner 修改可能被无 `--replace` 的操作覆盖。现有测试均在调用前布置缺陷，没有覆盖调用中的替换。

#### M2. copy cleanup 错误被明确静默吞掉

[copyRegularFileNoFollow](../../src/private-fs.ts#L783) 的清理分支捕获所有检查/删除错误后直接忽略，可能留下部分目标而只报告原始写入错误。Gateway 自身会聚合关闭、listener 和 rollback 错误，但该 helper 不满足“cleanup 错误不静默”，也没有对应故障注入测试。

### Low

无。

## 旧 findings 与新增竞态

| 条目 | 状态 | 判定 |
|---|---:|---|
| 旧 H1：中间 symlink / 缺失叶 alias collision | ✅ | 逐段 `lstat`、系统 alias canonical、lexical/realpath/inode 碰撞已实现并有矩阵测试。 |
| 旧 H2：dotenv 在元数据校验前读取 | ✅ | index/CLI/backup 均先走 runtime-env；CLI `main()` rejection 已 catch 并脱敏。 |
| 旧 H3：backup 绕过安全策略并 chmod 既有目录 | ✅ | 既有目录/文件严格拒绝；verify 在临时目录复制验证，源备份树有指纹测试。 |
| 旧 H4：Gateway bind 前落盘 | ✅ | `start()` 明确先 bind、再初始化持久化；端口占用零落盘测试存在。 |
| 旧 M1：no-replace 覆盖 `OCTO_URL` | ✅ | 单进程路径已保留已有 URL；不一致时落盘前失败。 |
| 旧 M2：primitive cleanup stack 泄漏 | ✅ | primitive 使用 stackless error，并统一经过 browser redactor。 |
| 旧 M3：漏掉 localhost/展开 IPv6 | ✅ | localhost、IPv6、IPv4-mapped IPv6 及普通标签负例齐全。 |
| 新 R1：身份检查后到 unlink 前替换 | ❌ | 可删除并发替换文件。 |
| 新 R2：exclusive writer 创建后重新 `O_TRUNC` | ❌ | 可截断并发替换文件。 |
| 新 R3：Store 构造/迁移失败 | ❌ | 实例不可关闭、sidecar 未跟踪、既有 DB 变更不可回滚。 |
| 新 R4：runtime env 验证与读取分离 | ❌ | 并发替换可绕过 mode/nlink 验证。 |
| 新 R5：env:init 读取后无版本检查地 rename | ❌ | 无 `--replace` 仍可能覆盖并发修改。 |

## P0 台账

| 范围 | 状态 | 证据与缺口 |
|---|---:|---|
| P0.1 Web device ID/诊断/reset | ✅ | [device-id.js](../../web/device-id.js#L19) 覆盖 randomUUID、96-bit fallback、无 Crypto 失败；[app.js](../../web/app.js#L37) 展示诊断并在确认后关闭 socket、清除旧 key、reload；DOM 使用 `textContent`/节点 API。 |
| P0.2 真实浏览器 smoke | ✅ | [browser.test.ts](../../tests/browser.test.ts#L99) 导入并启动 Playwright Chromium，覆盖配对、收显、reply、read、reload、reconnect 和 fallback；[package.json](../../package.json#L24) 已接入 `test:browser` 与 `gate`。执行通过仅有宿主转录。 |
| P0.3 env/init/preflight/launchd | ❌ | no-replace、canonical `loadConfig()`、只读 SQLite copy-check、backup verify 和 preflight-before-write 均有实现；但 H1–H3、M1–M2 使持久化和运行配置安全闭环未完成。runbook 文案未在命令上限内独立复读，不作为拒绝主因。 |
| CLI 特别复测 | ✅ | [cli.ts](../../src/cli.ts#L193) 的 `main()` rejection 经 `redactErrorMessage` 输出；[cli.test.ts](../../tests/cli.test.ts#L143) 使用目录型 `DOTENV_CONFIG_PATH`，断言无路径、stack、stdout。 |
| reply 副作用红线 | ✅ | HTTP/WS 均返回 `destination: "test-inbox"`；事件记录为 `side_effect_allowed=false`，宿主 E2E 转录也明确为 false。 |
| revoke 在线 session | ✅ | 每次已认证 WS 动作前重新读取 device，并在 revoked 时拒绝，[gateway.ts:638](../../src/gateway.ts#L638)。 |
| exact secret / 路径 / 地址脱敏 | ✅ | 单一 SoT 覆盖 exact secret、POSIX/Windows/UNC、localhost、IPv4、IPv4-mapped/IPv6；browser、Gateway、CLI/index/backup/launchd 异常出口已接线。 |
| pairing target 与 token 单次返回 | ⚠️ | 审阅到的 Web 请求没有客户端 target，DB schema 仅存 `token_hash`；批准路由的全部恶意 extra-key 分支未在命令额度内展开读取。不是本次拒绝主因。 |

## 本会话命令证据

- `CI=true pnpm lint`：`LINT_EXIT=0`
- `CI=true pnpm typecheck`：`TYPECHECK_EXIT=0`
- `git diff --check 876c08db…`：`DIFF_CHECK_EXIT=0`
- 纯测试尝试：Vitest 在执行测试前需要写 `node_modules/.vite-temp`，被只读沙箱以 `EPERM` 拒绝；没有测试体运行，因此不能记作通过或测试红灯。
- 未运行任何需要 `mkdtemp`、监听端口或 Chromium 的测试，也未运行会生成 `dist` 的 build。

## 宿主证据转录

[host gate evidence](../../docs/review/2026-08-28-cross-device-hardening-p0-host-gate-evidence.md#L356) 最新 CLI 返工段转录：

- `CI=true pnpm gate` exit 0；
- Node Vitest：13 files / 321 tests；
- Playwright Chromium：1 file / 2 tests；
- E2E 通过且 reply side effect 为 false；
- build exit 0。

以上仅为宿主转录，未冒充本会话重跑结果。

## Secret 与副作用说明

本会话未读取 `.env` 内容，未输出真实 secret，未调用 Tailscale、`launchctl`，未启动生产服务，未修改文件、commit 或 push。Vitest 的临时写入尝试被只读沙箱拒绝，没有实际落盘。

P0 REJECT