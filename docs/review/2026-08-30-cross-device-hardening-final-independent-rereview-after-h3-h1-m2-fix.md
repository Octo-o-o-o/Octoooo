# Cross-device hardening 最终独立验收报告

## Verdict：ACCEPT

当前 dirty working tree 中，上一轮 H3、H1、M2 三个红灯均已从代码上闭环；重新检查 H2、M1 也未发现回归。**无阻断性发现。**

本结论是当前工作树字节的代码验收，不表示相关改动已包含在 HEAD。由于只读沙箱禁止创建临时文件和监听 loopback，功能性 Vitest/Chromium/E2E 未能独立复跑；这一限制不伪装为测试通过。

## Base、HEAD 与工作树状态

本会话实际执行：

```text
branch: feat/tab5-firmware
HEAD: 7ab4349e538870bae1c116e9d782e125fff55b2d
main: 876c08db220f24838f4bfac42b880b9b7fcb7d05
merge-base: 876c08db220f24838f4bfac42b880b9b7fcb7d05
main..HEAD: 4 commits
```

HEAD 提交来自本会话 `git log main..HEAD`：

```text
7ab4349 docs: 完成 full v1 对账收口
4b89195 fix: 强制事件关联标识贯穿契约
9abd41b feat: 完成部署运维与安全 source hook
e1e7d99 feat: 实现 Tab5 双阶段固件与配套 C6 构建
```

当前工作树：

```text
tracked modified: 41
untracked: 49
staged: 0
tracked diff: 41 files changed, 5855 insertions(+), 588 deletions(-)
git diff --cached --quiet: exit 0
git diff --check: exit 0
git diff --cached --check: exit 0
remote: 无输出
```

因此验收对象是 **HEAD 上的当前未暂存、含 untracked 文件的 dirty working tree**。`src/private-fs.ts`、`src/local-env.ts`、firmware manifest 及其部分测试仍是 untracked，不能将本次验收结果归因于 `7ab4349`。

## H1/H2/H3/M1/M2 对账

| 项目 | 代码对账 | 本会话动态证据 | 结论 |
|---|---:|---:|---|
| H1 原子临时文件与清理竞态 | ✅ | ⚠️ 沙箱阻断 | 两个 writer 均使用不可预测临时名和 exclusive/no-follow 语义，同 fd 写入、校权、同步和关闭；失败路径不再按 pathname 删除或改权限。竞态测试确实移动 owned inode、放入外部替换并验证二者保留。 |
| H2 exclusive writer same-fd | ✅ | ⚠️ 沙箱阻断 | 初始 exclusive fd 完成写入，没有成功路径 reopen 或 `O_TRUNC`；SQLite backup 使用 `serialize()` 后交给 exclusive writer。 |
| H3 Gateway 初始化原子边界 | ✅ | ⚠️ 沙箱阻断 | migration 在显式事务中保持未提交，直至 afterStore、EventJournal、reconcile 和服务构造全部完成；失败统一 rollback、恢复原 journal mode、关闭连接。 |
| M1 runtime env / env:init 竞态 | ✅ | ⚠️ 沙箱阻断 | runtime env 在同一 no-follow fd 上读前/读后核验；env:init 的 compare→capture→再次核验→exclusive publish 能保留检查后的并发更新。 |
| M2 copy source-close 错误 | ✅ | ⚠️ 沙箱阻断 | source close 失败被加入既有 AggregateError，不再覆盖复制/cleanup 错误；原错误保持 `errors[0]`/`cause`，destination close/source close 各至多执行一次。 |

这里的 ⚠️ 只表示本会话无法取得功能测试绿灯，不是实现缺陷。

### H1 — ✅ 代码闭环

Launchd：

- 默认 suffix 来自 `randomBytes(8)`，临时名同时包含 pid 和随机值：[scripts/launchd.mjs:97](../../scripts/launchd.mjs#L97)、[scripts/launchd.mjs:108](../../scripts/launchd.mjs#L108)。
- 创建 flags 明确包含 `O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW`：[scripts/launchd.mjs:111](../../scripts/launchd.mjs#L111)。
- 创建所得同一 descriptor 执行 write、`fchmod`、`fstat`、`fsync`、close：[scripts/launchd.mjs:119](../../scripts/launchd.mjs#L119)。
- catch 只尝试关闭仍打开的 fd；没有 `rmSync`、`unlinkSync` 或 pathname `chmod`：[scripts/launchd.mjs:134](../../scripts/launchd.mjs#L134)。

Firmware manifest：

- 临时名包含 `randomBytes(8)`：[scripts/firmware-manifest.mjs:397](../../scripts/firmware-manifest.mjs#L397)。
- `"wx"` 是 exclusive-create；已存在的文件或 symlink 不会被跟随打开：[scripts/firmware-manifest.mjs:406](../../scripts/firmware-manifest.mjs#L406)。
- 同 fd 完成 write、`fchmod`、`fstat`、`fsync`、close：[scripts/firmware-manifest.mjs:407](../../scripts/firmware-manifest.mjs#L407)。
- 失败路径不再按 pathname 清理，仅在 descriptor 仍打开时 close：[scripts/firmware-manifest.mjs:421](../../scripts/firmware-manifest.mjs#L421)。

两个确定性竞态测试均符合要求：

- Launchd 测试把真正的 temporary inode rename 到 `movedOwned`，在原 temporary pathname 放入外部文件，注入 lint 失败，再同时验证外部替换和 moved owned plist：[tests/ops.test.ts:334](../../tests/ops.test.ts#L334)。
- Manifest 测试同样移动 owned manifest、写入同路径外部替换、抛出 rename 错误，并验证两份文件均存在且保持 0600：[tests/firmware-manifest.test.ts:219](../../tests/firmware-manifest.test.ts#L219)。

### H2 — ✅ 无回归

通用 exclusive writer 使用 `O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW`：[src/private-fs.ts:28](../../src/private-fs.ts#L28)。创建后的同一 fd 一直用于 `fstat`、完整写入、`fchmod`、`fsync` 和 close：[src/private-fs.ts:968](../../src/private-fs.ts#L968)。

SQLite backup 不再创建占位后按路径 reopen；它先对 readonly 数据库执行 `serialize()`，再把 Buffer 交给 exclusive writer：[src/backup.ts:243](../../src/backup.ts#L243)。

本会话扫描：

```text
rg -n "O_TRUNC|\.backup\(" src scripts
exit 1
```

即扫描范围内无匹配。same-fd 回归测试还会比较写入 fd inode 与目标 pathname inode：[tests/private-fs.test.ts:1515](../../tests/private-fs.test.ts#L1515)。

### H3 — ✅ 上一轮红灯已闭环

Store 支持延迟初始化提交：

- SQLite 切到 WAL 后执行 `BEGIN IMMEDIATE`，migration、sidecar finalization、hook 和校验均留在未提交事务内：[src/store.ts:187](../../src/store.ts#L187)、[src/store.ts:217](../../src/store.ts#L217)。
- `commitInitialization()` 是唯一提交点：[src/store.ts:267](../../src/store.ts#L267)。
- `rollbackInitialization()` 先 rollback，再恢复启动前 journal mode、关闭连接；恢复失败时原始错误仍为 `errors[0]` 和 `cause`：[src/store.ts:275](../../src/store.ts#L275)。

Gateway 的实际顺序为：

1. `new Store(..., deferInitializationCommit: true)`；
2. `afterStore`；
3. `new EventJournal`；
4. `reconcileJsonl()`；
5. `new ActivityService`；
6. `new RoutingService`；
7. `store.commitInitialization()`。

证据在 [src/gateway.ts:193](../../src/gateway.ts#L193)。上述任一步抛错均进入同一 catch，并调用 `store.rollbackInitialization(error)`：[src/gateway.ts:218](../../src/gateway.ts#L218)。

Gateway 外层需要聚合 tracker/listener 清理错误时，也会把 SQLite rollback aggregate 展开，维持原异常在 `errors[0]` 和 `cause`：[src/gateway.ts:73](../../src/gateway.ts#L73)。

新增回归不是当前 schema/WAL 的假 fixture：

- 明确创建 SQLite 文件并设置 `journal_mode = DELETE`；
- 写入 legacy-only 表和数据；
- 在 Gateway `afterStore` 注入失败；
- 重开数据库检查原 inode、目录 listing、sidecar 集合、journal mode、integrity、schema/version 和 legacy 数据；
- 断言迁移生成的 `devices` 表不存在，JSONL 内容不变。

测试见 [tests/gateway.test.ts:1508](../../tests/gateway.test.ts#L1508)，完整状态比较 helper 见 [tests/gateway.test.ts:698](../../tests/gateway.test.ts#L698)。

### M1 — ✅ 无回归

Runtime env 的真实读取通过 `O_NOFOLLOW` 打开一次 fd，并在同一 fd 上执行读前、读后 `fstat`，比较 inode、mode、nlink、size 和时间信息：[src/private-fs.ts:907](../../src/private-fs.ts#L907)。运行时加载入口最终调用该读取函数：[src/runtime-env.ts:32](../../src/runtime-env.ts#L32)。

`env:init` 对已存在文件采用：

- 初始 snapshot 比较；
- rename 到随机 recovery；
- 对 captured inode/content 再比较；
- 仅通过 exclusive writer 发布新文件；
- 若捕获到检查后的 owner 更新，则恢复最新内容而不覆盖。

见 [src/local-env.ts:294](../../src/local-env.ts#L294)。

确定性测试在真实 rename 前修改目标，随后验证外部更新仍是 `.env` 当前内容，且 recovery 也保存该内容：[tests/preflight.test.ts:1814](../../tests/preflight.test.ts#L1814)。runtime env 的 0644 交换测试见 [tests/private-fs.test.ts:1960](../../tests/private-fs.test.ts#L1960)。

### M2 — ✅ 上一轮红灯已闭环

`PrivateCopyOptions` 现在提供类型明确的 fd-close seam：

- `PrivateCloseSync = (fd: number) => void`；
- `closeSync?: PrivateCloseSync`。

见 [src/private-fs.ts:1061](../../src/private-fs.ts#L1061)。

错误路径中 destination fd 被 close 后立即设为 `null`，因此不会在尾部重复关闭：[src/private-fs.ts:1134](../../src/private-fs.ts#L1134)。统一尾部随后至多关闭一次剩余 destination fd和一次 source fd：[src/private-fs.ts:1179](../../src/private-fs.ts#L1179)。

若已有复制/cleanup AggregateError，source-close error 会追加到原 `errors`，message 保持原 aggregate，`cause` 仍指向原始 `errors[0]`：[src/private-fs.ts:1075](../../src/private-fs.ts#L1075)、[src/private-fs.ts:1193](../../src/private-fs.ts#L1193)。

两个专项回归分别验证：

- 复制成功但 source close 失败时，destination 内容完整且为 0600：[tests/private-fs.test.ts:1439](../../tests/private-fs.test.ts#L1439)。
- 先发生零写入/retained cleanup，再发生 source close 失败时，原复制错误仍为第一项和 cause，close 错误仅追加在后：[tests/private-fs.test.ts:1467](../../tests/private-fs.test.ts#L1467)。

## Findings

**无阻断性发现。**

### 运行证据限制——非代码 finding

只读沙箱不允许测试创建系统临时目录，也不允许监听 `127.0.0.1`。因此 H1/H2/H3/M1/M2 的文件系统功能断言未在本会话真正进入主体。没有把这些 `EPERM` 解释成实现失败或测试通过。

## 本会话亲自运行的命令

成功：

```text
env -u FORCE_COLOR CI=true pnpm lint
$ eslint .
exit 0

env -u FORCE_COLOR CI=true pnpm typecheck
$ tsc --noEmit
exit 0

env -u FORCE_COLOR CI=true pnpm exec tsc -p tsconfig.build.json --noEmit
exit 0

node --check scripts/launchd.mjs
exit 0

node --check scripts/firmware-manifest.mjs
exit 0

git diff --check --no-ext-diff
exit 0

git diff --cached --check --no-ext-diff
exit 0
```

对 relevant untracked 文件还逐个执行了 `git diff --no-index --check /dev/null <file>`；`src/private-fs.ts`、`src/local-env.ts`、manifest 与三份相关测试均完成内容检查，未报告 whitespace error。

定向测试尝试：

```text
env -u FORCE_COLOR CI=true ./node_modules/.bin/vitest run \
  tests/private-fs.test.ts \
  tests/gateway.test.ts \
  tests/ops.test.ts \
  tests/firmware-manifest.test.ts \
  tests/preflight.test.ts \
  --configLoader runner --no-cache --pool=threads \
  --no-file-parallelism --reporter=verbose
```

原始结果摘要：

```text
Test Files  5 failed (5)
Tests       257 failed | 7 passed | 50 skipped (314)
Errors      4 errors
exit 1

主要错误：
EPERM: operation not permitted, mkdtemp '/var/.../T/octoooo-...-XXXXXX'
listen EPERM: operation not permitted 127.0.0.1
```

这些是沙箱环境阻断，H1/H2/H3/M1/M2 核心回归没有取得本会话动态绿灯。

未运行：

- 完整 `CI=true pnpm gate`
- `pnpm test:browser` / Chromium
- `pnpm e2e`
- 会写 `dist/` 的 `pnpm build`
- 三套 ESP-IDF build、flash 或 manifest 重新生成
- 任何真实 Gateway/production service 操作
- `launchctl`
- Tailscale
- 真实 firmware flash

## 最终边界声明

**当前工作树的 H1/H2/H3/M1/M2 代码验收已完成并 ACCEPT。** 除外层 `codex exec -o` 写入本报告外，本会话没有修改源码或文档；没有 commit、push，也没有读取、`stat`、`cat` 或 `grep` 真实 `.env`，未触碰 launchd、Tailscale、真实固件或生产服务。
