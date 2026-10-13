# feat/tab5-firmware 独立只读验收报告

> 最终裁决：**REJECT**
>
> H3 原 `journal_mode` finding 已修复；但生产调用链仍有两个 P1 红灯：H1 的外层递归清理可删除 helper 刻意保留的外部替换文件，H2 的真实 SQLite backup 内容仍在 exclusive 占位关闭后按路径 reopen 写入。

## 1. 身份与范围

- 仓库：`<repo-root>`
- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- `main` / merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- HEAD 相对 `main` 4 个提交：`7ab4349`、`4b89195`、`9abd41b`、`e1e7d99`
- `git remote -v` 无输出。
- 当前状态：32 个 tracked dirty、36 个 untracked、0 个 staged。
- tracked diff：`32 files changed, 3238 insertions(+), 524 deletions(-)`，完整 diff 共 4,651 行，已全部读回。
- 已完整读取 [实施计划](../../docs/09-cross-device-hardening-IMPL-PROMPT.md#L1) 和 [上一份 REJECT](../../docs/review/2026-08-30-cross-device-hardening-final-independent-rereview.md#L1)；后者仅作为待复核清单。

本次没有读取真实 `.env`/secret，没有启动 Gateway、Chromium、launchd、Tailscale 或生产服务，没有修改文件、commit 或 push。报告因只读约束仅在本回复交付。

## 2. H1–M2 台账

| 项目 | 状态 | 独立结论 |
|---|---:|---|
| H1 identity-check cleanup | ❌ | helper 已无 unlink，且 hook 后会二次校验；但 backup/preflight 随后递归删除整个临时容器，可删除外部替换文件和 recovery。P1。最终 lstat→rename 仍有 P2 竞态。 |
| H2 exclusive writer | ❌ | helper 自身确实同一 fd 写完且无 `O_TRUNC`；但数据库 backup 只用 helper 写 0 字节，随后 `better-sqlite3.backup(path)` 重新按路径打开并写真实内容。P1。 |
| H3 Store 失败原子性 | ⚠️ | 原 `DELETE→WAL` 持久变化已静态修复；恢复失败会与原异常聚合。测试覆盖真实 WAL 切换及 schema/data/version/inode/sidecar/listing，但本会话 0 tests，且缺 close-failure 确定性测试。无当前 P1 核心红灯。 |
| M1 runtime env / env:init | ⚠️ | runtime env 使用同一 `O_NOFOLLOW` fd 校验、读取、前后 fstat；`env:init` 已 compare→capture→compare→exclusive publish。测试设计闭环，但未实际运行。 |
| M2 cleanup reporting | ⚠️ | `changed`、`absent`、identity-missing 均明确进入 `AggregateError`，三条确定性测试已补；但外层 `rmSync` 自身失败时仍可覆盖原聚合错误。P2。 |

`⚠️` 主要反映本会话无法执行任何 test body，不代表代码失败或通过。

## 3. Findings

### P0

无。

### P1 — H1：外层递归清理绕过 fail-closed helper

`captureOwnedPathFailClosed()` 已不再 unlink，并会在 hook 后重新检查 inode，见 [src/private-fs.ts:97](../../src/private-fs.ts#L97) 至 [src/private-fs.ts:117](../../src/private-fs.ts#L117)。

但其生产调用者会无条件删除整个容器：

- backup SQLite 校验完成或失败后递归删除临时目录：[src/backup.ts:65](../../src/backup.ts#L65)、[src/backup.ts:79](../../src/backup.ts#L79)。
- backup 创建失败时递归删除整个 partial：[src/backup.ts:304](../../src/backup.ts#L304)。
- preflight copy-check 同样递归删除临时目录：[src/preflight.ts:397](../../src/preflight.ts#L397)、[src/preflight.ts:437](../../src/preflight.ts#L437)。

因此，在与 H1 单测相同的并发替换模型下，即使 helper 返回 `changed` 并保留替换文件，外层 `rmSync(..., { recursive: true })` 仍会删除它及 recovery。该行为还与 runbook“代码不会自动恢复或删除 recovery”的承诺冲突，见 [docs/08-runbook.md:58](../../docs/08-runbook.md#L58)。

现有测试只直接调用 helper 注入竞态，例如 [tests/private-fs.test.ts:1344](../../tests/private-fs.test.ts#L1344)，没有穿过 backup/preflight 外层 cleanup，属于调用链覆盖缺口。

### P1 — H2：真实 SQLite backup 仍是 create-close-reopen

当前 helper 自身是正确的：exclusive open 后由同一 fd `writeFully`、fsync，见 [src/private-fs.ts:951](../../src/private-fs.ts#L951) 至 [src/private-fs.ts:972](../../src/private-fs.ts#L972)。

但数据库备份路径是：

1. [src/backup.ts:216](../../src/backup.ts#L216) 用 helper exclusive 创建文件，只写入 0 字节并关闭；
2. [src/backup.ts:222](../../src/backup.ts#L222) 再调用 `sourceDatabase.backup(databaseBackup)` 写真实数据库内容；
3. 当前安装的 `better-sqlite3` 先按路径 `fs.access` 判断文件已存在，再启动 native backup，见 [backup.js:27](../../node_modules/better-sqlite3/lib/methods/backup.js#L27)；
4. native 实现重新以 `SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE` 打开路径，未携带 exclusive/no-follow 保证，见 [backup.cpp:62](../../node_modules/better-sqlite3/src/objects/backup.cpp#L62)。

这正是 H2 禁止的 reservation-close-path-reopen。并发替换为另一个普通文件或 symlink 后，真实 backup 内容可能写入外部目标。

[tests/private-fs.test.ts:1488](../../tests/private-fs.test.ts#L1488) 只证明 helper payload 使用同一 fd，没有覆盖 `better-sqlite3.backup()` 调用链，因此不能证明数据库备份满足 H2。

### P2 — H1 最终 lstat→rename 竞态仍在，测试标题过度覆盖

新增 `beforeRename` hook 实际执行在最终一次 `lstat` 之前：

- hook：[src/private-fs.ts:97](../../src/private-fs.ts#L97)
- 最终身份检查：[src/private-fs.ts:103](../../src/private-fs.ts#L103)
- rename：[src/private-fs.ts:117](../../src/private-fs.ts#L117)

测试在 hook 中替换文件，见 [tests/private-fs.test.ts:1357](../../tests/private-fs.test.ts#L1357)，因此证明的是“替换发生在最终检查前”。它没有覆盖第 110 行检查通过后到第 117 行 rename 之间的真实窗口；该窗口仍可把外部文件移动到 recovery。单独看 helper 时数据未删除，故列 P2；外层递归删除则已构成前述 P1。

### P2 — M2 外层 cleanup 仍可能掩盖原异常

`copyRegularFileNoFollow()` 当前会把原始错误与具体 cleanup 结果聚合，见 [src/private-fs.ts:1084](../../src/private-fs.ts#L1084) 至 [src/private-fs.ts:1114](../../src/private-fs.ts#L1114)。对应测试已覆盖：

- `changed`：[tests/private-fs.test.ts:1247](../../tests/private-fs.test.ts#L1247)
- `absent`：[tests/private-fs.test.ts:1284](../../tests/private-fs.test.ts#L1284)
- identity-missing：[tests/private-fs.test.ts:1313](../../tests/private-fs.test.ts#L1313)

但 backup/preflight 的 `finally` 或 catch 直接调用 `rmSync`。若该删除也失败，JavaScript 会用删除异常覆盖原 `AggregateError`，而不是再次聚合。M2 helper 已闭环，调用者仍未闭环。

### P2 — H3 测试与边界缺口

H3 核心修复成立：

- 读取原 mode：[src/store.ts:155](../../src/store.ts#L155)
- 切换 WAL 并在事务中迁移/校验：[src/store.ts:156](../../src/store.ts#L156)
- 异常时先恢复 mode、再 close：[src/store.ts:174](../../src/store.ts#L174)
- 恢复或 close 失败时以原异常为首项和 `cause` 聚合：[src/store.ts:194](../../src/store.ts#L194)

真实 WAL 切换测试见 [tests/gateway.test.ts:1191](../../tests/gateway.test.ts#L1191)；统一 helper 会比较 journal mode、schema/user version、DB inode、sidecar existence、目录 listing 和数据，见 [tests/gateway.test.ts:676](../../tests/gateway.test.ts#L676)。恢复失败聚合测试见 [tests/gateway.test.ts:1259](../../tests/gateway.test.ts#L1259)。

缺口：

- 定向搜索未发现 `Database.prototype.close` 故障注入测试；close 聚合目前只有静态代码证据。
- `Gateway.initializePersistence()` 仍在 `new Store()` 成功提交后才执行 `afterStore`/`EventJournal`，见 [src/gateway.ts:171](../../src/gateway.ts#L171)。现有 afterStore 测试先建成当前 schema/WAL，见 [tests/gateway.test.ts:1357](../../tests/gateway.test.ts#L1357)，不能证明 legacy DELETE DB 在 Gateway 下游失败时不变。按本次明确的 Store-constructor 边界不提升为 P1；若要求整个 Gateway persistence 初始化原子，则需提升并修复。

## 4. M1 正向证据

- runtime env 的实际内容从 `O_NOFOLLOW` 打开的同一 fd 读取，读取前后比较 inode、mode、nlink、size、mtime、ctime 和内容长度，见 [src/private-fs.ts:879](../../src/private-fs.ts#L879)；入口调用见 [src/runtime-env.ts:32](../../src/runtime-env.ts#L32)。
- `env:init` 先比较 snapshot，再 capture 并二次比较，最后 exclusive publish，见 [src/local-env.ts:294](../../src/local-env.ts#L294)。
- owner 提交前替换、检查后更新和重入测试分别见 [tests/preflight.test.ts:1522](../../tests/preflight.test.ts#L1522)、[tests/preflight.test.ts:1585](../../tests/preflight.test.ts#L1585)、[tests/preflight.test.ts:1647](../../tests/preflight.test.ts#L1647)。

未发现 M1 P0/P1 代码红灯。

## 5. 计划安全红线

- ✅ HTTP/WS reply 仍只写 `test-inbox`：[src/gateway.ts:542](../../src/gateway.ts#L542)、[src/gateway.ts:658](../../src/gateway.ts#L658)、[src/store.ts:479](../../src/store.ts#L479)；事件为 `sideEffectAllowed: false`：[src/activity-service.ts:182](../../src/activity-service.ts#L182)。
- ✅ 客户端 pairing 消息仅允许 `type/device_id/label`，不能自报 target：[src/gateway.ts:731](../../src/gateway.ts#L731)。
- ✅ 数据库存 `token_hash`，批准事件不写明文 token：[src/store.ts:335](../../src/store.ts#L335)、[src/gateway.ts:483](../../src/gateway.ts#L483)；每次已认证 WS 动作前会重新检查 `revoked_at`：[src/gateway.ts:642](../../src/gateway.ts#L642)。
- ✅ `env:init` 输出结构只有状态、键名、mode、recovery 状态，不输出值：[src/local-env.ts:556](../../src/local-env.ts#L556)。
- ✅ Web 动态内容仅见 `textContent`/`replaceChildren`，未发现 `innerHTML`：[web/app.js:39](../../web/app.js#L39)。
- ✅ 本次未操作真实 `.env`、launchd、Tailscale、固件或生产服务；dirty diff 未触及 firmware manifest 实现。
- ⚠️ owner-controlled logical target、device lifecycle 和完整 P1/P2 功能完成度不是本次 H1–M2 聚焦复审的重新认证范围。

## 6. 本会话真实门禁

安全静态门禁：

```text
$ env -u FORCE_COLOR CI=true node_modules/.bin/tsc --noEmit -p tsconfig.json --pretty false
exit 0；无输出

$ env -u FORCE_COLOR CI=true node_modules/.bin/eslint . --no-cache
exit 0；无输出

$ git diff --check --no-ext-diff
exit 0；无输出

$ node --check scripts/{endpoint,redact-paths,launchd,backup}.mjs
$ node --check web/{device-id,app}.js
全部 exit 0；无输出

$ rg -n 'unlinkSync|O_TRUNC' src/private-fs.ts
exit 1；无匹配
```

聚焦 Vitest：

```text
RUN  v4.1.11 <repo-root>

FAIL  tests/gateway.test.ts
FAIL  tests/preflight.test.ts
FAIL  tests/private-fs.test.ts
Error: EPERM: operation not permitted, mkdir '/tmp/.../ssr'

Test Files  3 failed (3)
Tests  no tests
Duration  173ms
```

这是只读沙箱在测试收集前阻止 Vitest 创建 SSR 临时目录：**0 tests**，不能算代码失败，也不能算通过。

未运行 `pnpm gate`、浏览器、E2E、build 或 preflight。用户转述的“13 files/342 Node tests、1 file/2 Chromium tests、E2E、build exit 0”仅记为外部主会话证据，没有替代本次代码审读或独立测试。

## 7. 修复清单

1. **H2 必修**：让真实 SQLite snapshot 内容也受同一 exclusive identity 保护；不能先创建空文件再把 path 交给会 reopen 的 API。增加 reservation 后替换为普通文件/symlink 的生产调用链测试。
2. **H1 必修**：移除 backup/preflight 对可能含外部替换或 recovery 的无条件递归删除。按 inode 跟踪每个本次创建项，无法证明 ownership 时保留并聚合报告。
3. **调用链测试必补**：测试必须穿过 `createBackup()`、`verifyBackup()`、preflight copy-check，而不只直接调用 helper。
4. **M2 补强**：外层 temp/partial cleanup 失败时，用 `AggregateError([original, cleanup])` 保留原错误。
5. **H3 补测**：注入 close 失败并断言原异常位于 `errors[0]` 且为 `cause`；明确 Gateway 下游初始化是否也属于原子边界。
6. 在可写但完全隔离、不加载真实配置的环境重跑聚焦测试和完整 `pnpm gate`。

# 最终裁决：REJECT

H3 原 P1 已修复，M1 与 M2 helper 也明显改善；但 H1 外层递归删除和 H2 SQLite backup path-reopen 都是当前生产调用链中的 P1 代码红灯，不满足 ACCEPT 条件。