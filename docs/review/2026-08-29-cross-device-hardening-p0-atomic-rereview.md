结论：**P0 REJECT**。H2 已关闭；H1、M2 仍未关闭，H3、M1 仅部分关闭。共发现 2 High、2 Medium。

## 身份与范围

- 仓库：`<repo-root>`
- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- 本地 `main` / merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- HEAD 比本地 `main` 领先 4 个提交；无 upstream、无 remote。
- 暂存区为空；工作区有 32 个 tracked 文件未暂存修改，stat 为 `2707 insertions / 523 deletions`，另有 34 个 untracked 文件。
- 因此评审对象是“HEAD 上的当前 dirty working tree”，P0 实现不能归因于 HEAD commit。
- 只读取了 [P0 计划范围](../../docs/09-cross-device-hardening-IMPL-PROMPT.md#L40) 第 40–94 行、[上一轮 bounded rereview](../../docs/review/2026-08-29-cross-device-hardening-p0-bounded-rereview.md#L1) 和最新 [host gate evidence](../../docs/review/2026-08-28-cross-device-hardening-p0-host-gate-evidence.md#L393)。未读取或评价 P1/P2。

## Findings

### High — H1：identity check 到 unlink 的竞态仍存在

实现先把目标 `renameSync` 到随机 cleanup 路径，再检查该路径 inode，随后调用 hook，最后按路径 `unlinkSync`：[身份检查](../../src/private-fs.ts#L125)、[hook 窗口](../../src/private-fs.ts#L140)、[最终 unlink](../../src/private-fs.ts#L152)。

竞态只是从原路径移到了 `.octoooo-cleanup-*`：

1. `afterCapture` 时 cleanup 文件已经出现在父目录。
2. 并发进程枚举该目录，把 cleanup 文件移到别处，再在同名 cleanup 路径创建外部文件。
3. 第 152 行会删除这个外部文件，并错误返回 `"removed"`。

现有测试只在 capture 后重建原路径，[copy 测试](../../tests/private-fs.test.ts#L1242) 和 [tracker 测试](../../tests/private-fs.test.ts#L1383) 均未替换真正被 `unlinkSync` 的 cleanup 路径。

这会同时影响 tracker rollback、exclusive writer 失败清理及 copy 失败清理。

### High — H3：迁移提交后的构造失败仍会改变既有 DB

迁移事务在 [src/store.ts:106](../../src/store.ts#L106) 执行并提交；随后才切换 WAL 和 finalization：[src/store.ts:108](../../src/store.ts#L108)。如果这两步之一失败，catch 只做 sidecar finalization 和连接关闭，[src/store.ts:110](../../src/store.ts#L110)，没有恢复既有 DB。

可复现推理：

1. 准备一个需要迁移的既有合法 DB。
2. 允许 `foreign_keys` pragma 和迁移成功，但对 `journal_mode = WAL` 注入异常。
3. `new Store()` 抛错。
4. 重新打开 DB，可观察到迁移创建的表已经存在，因为迁移事务在异常前已提交；既有 DB 不受 tracker 回滚保护。

当前测试只覆盖“迁移事务内部失败”，[tests/gateway.test.ts:872](../../tests/gateway.test.ts#L872)；另一个 afterStore 测试使用已经处于当前 schema 的 DB，[tests/gateway.test.ts:921](../../tests/gateway.test.ts#L921)。二者都没有覆盖“迁移成功提交后、构造返回前失败”。

连接关闭、迁移内部 rollback、新 sidecar 跟踪已有改善，但既有 DB 语义尚未闭环。

### Medium — M1：runtime env 已修复，`env:init` 仍有最终丢更新窗口

runtime env 的安全检查和读取现在由同一 fd 完成：`O_NOFOLLOW` 打开后，在读取前后均 `fstatSync`，[src/private-fs.ts:806](../../src/private-fs.ts#L806)。对应 0644 替换测试在 [tests/private-fs.test.ts:1561](../../tests/private-fs.test.ts#L1561)。这一半关闭。

但 `env:init` 的 snapshot 比较与覆盖仍是两个 syscall：[assertExpectedPrivateFile](../../src/local-env.ts#L302) 后紧接 [renameSync](../../src/local-env.ts#L303)。非协作 owner/editor 可在二者之间修改目标，随后被 rename 无条件覆盖。

可用现有 `fileOps.renameSync` seam 确定性复现：override 在调用真实 rename 前先写入外部更新，再执行真实 rename；`initLocalEnv` 会成功返回，而外部更新丢失。固定 sibling lock 只能串行化遵守该锁的 `env:init` 实例，不能保护普通编辑器。

当前并发测试在 `beforeCommit` 中修改目标，[tests/preflight.test.ts:1550](../../tests/preflight.test.ts#L1550)，发生在 snapshot 比较之前，没有覆盖比较之后的窗口。

### Medium — M2：部分 cleanup 失败仍被静默降级为原始写错误

抛出的 cleanup 异常现在会被聚合，这是改善。但 `captureAndRemoveOwnedPath()` 的 `"changed"` / `"absent"` 返回值在 [src/private-fs.ts:1008](../../src/private-fs.ts#L1008) 被直接忽略；随后只抛原始写错误，[src/private-fs.ts:1033](../../src/private-fs.ts#L1033)。

现有测试已经提供确定性反例：

- 写入回调把本次创建文件移到 `movedOwned`，在原路径放外部替换文件，[tests/private-fs.test.ts:1226](../../tests/private-fs.test.ts#L1226)。
- cleanup 得到 `"changed"`，外部文件被保留，但部分 owned 文件也继续存在；测试明确断言它存在，[tests/private-fs.test.ts:1239](../../tests/private-fs.test.ts#L1239)。
- 调用方没有得到“cleanup 未完成”的聚合错误。

此外，如果目标 fd 已创建但第一次 `fstatSync` 失败，[destinationIdentity](../../src/private-fs.ts#L976) 仍为 null，代码同样不会报告无法安全清理该已创建目标。

## 五项复核

| 项目 | 状态 | 结论 |
|---|---:|---|
| H1 identity check → unlink 竞态 | ❌ | 随机 capture 降低碰撞概率，但 cleanup 路径本身仍有可确定复现的 check→unlink 竞态。 |
| H2 exclusive writer reopen/O_TRUNC | ✅ | 创建 fd 一直用于 `writeFully`，[src/private-fs.ts:877](../../src/private-fs.ts#L877)、[src/private-fs.ts:894](../../src/private-fs.ts#L894)；源码已无 `O_TRUNC` 或成功路径 reopen。 |
| H3 Store 构造失败语义 | ⚠️ | close、迁移内部事务、sidecar 跟踪已实现；迁移提交后的构造失败仍会改变既有 DB。 |
| M1 runtime env / env:init 并发 | ⚠️ | runtime env same-fd 已完成；snapshot compare 与最终 rename 仍非原子。 |
| M2 copy cleanup 错误 | ❌ | 抛出的 cleanup 错误会聚合，但 `"changed"` 结果及 identity 缺失路径仍未作为 cleanup failure 报告。 |

## 测试证据边界

本会话没有运行 Vitest、Playwright、E2E、build、服务或任何真实配置命令；也没有读取 `.env` 内容。仅执行的静态检查 `git diff --check 876c08db…` 退出 0，但它不覆盖 untracked P0 文件。

最新 host evidence 第 393–436 行转录称：

- 聚焦 `tests/preflight.test.ts`：`1 file / 46 tests passed`；
- `CI=true pnpm gate` exit 0；
- Node Vitest：`13 files / 330 tests`；
- Playwright Chromium：`1 file / 2 tests`；
- E2E、build 通过。

这些仅是 host evidence 转录，不是本会话运行结果。由于实现仍处于 dirty working tree，证据只记录 HEAD、没有绑定当前未提交内容的 checksum，不能单独证明当前字节与被测快照完全一致。

未修改文件、未启动服务、未调用 launchd/Tailscale、未 commit 或 push。

# P0 REJECT