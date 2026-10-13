# 最终原子验收：REJECT

当前实现关闭了 P1.1、P1.2 和 runbook P2 红灯，但 P1.3 仍允许明确的 credential/topic-like 值进入证据输出；此外 H1 的最终 `lstat → rename` 所有权竞态仍存在。按“所有项目全部满足才 ACCEPT”的规则，结论只能是 **REJECT**。

## 审查身份与范围

- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- `main` / merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- `main..HEAD`：4 个提交
- 无 Git remote
- 当前工作树：0 staged、39 tracked dirty、43 untracked
- tracked diff：39 files，5426 insertions，584 deletions
- 审查前后工作树计数一致，未修改任何文件
- 未读取 `.env`，未启动 Gateway、Chromium、launchd、Tailscale 或生产服务，未 commit/push

按 `impl-review` 的证据纪律，本报告只采用当前代码、当前只读命令输出，以及用户明确允许引用的主会话门禁证据；因本次要求只读，没有写入 review 文件。

## Findings

### High — P1.3：较短的明确 credential/topic-like 值仍可进入 JSON 与 Markdown

当前 detector 只把以下值视为敏感：

- 连续至少 32 个 `[A-Za-z0-9_-]` 字符；
- 或包含 `token/topic/secret/passwd/password/hash`；
- 或命中 IP、tailnet 等规则。

见 [scripts/device-evidence.mjs:54](../../scripts/device-evidence.mjs#L54)、[scripts/device-evidence.mjs:59](../../scripts/device-evidence.mjs#L59)、[scripts/device-evidence.mjs:60](../../scripts/device-evidence.mjs#L60)。

这不能覆盖常见的较短、带明确 provider 前缀的 credential/topic-like 值。例如：

```text
docs/review/glpat-12345678901234567890.md
docs/review/ntfy-a1b2c3d4e5f6g7h8.md
```

本会话执行源码同款正则，真实输出为：

```json
[
  {
    "value":"docs/review/glpat-12345678901234567890.md",
    "path_allowed":true,
    "credential_blocked":false,
    "keyword_blocked":false,
    "network_blocked":false
  },
  {
    "value":"docs/review/ntfy-a1b2c3d4e5f6g7h8.md",
    "path_allowed":true,
    "credential_blocked":false,
    "keyword_blocked":false,
    "network_blocked":false
  }
]
```

把第一项作为真实 `evidence_path` 输入 CLI 后，程序越过了全部输入校验，直到尝试创建输出目录时才因只读沙箱报错：

```text
EPERM: operation not permitted, mkdir '[path]
device_evidence_exit=1
```

因此这不是“被 detector 拒绝”；在正常可写环境中，它会由 [scripts/device-evidence.mjs:159](../../scripts/device-evidence.mjs#L159) 保留，并分别进入 Markdown 行 [scripts/device-evidence.mjs:201](../../scripts/device-evidence.mjs#L201) 和 JSON/Markdown 文件 [scripts/device-evidence.mjs:289](../../scripts/device-evidence.mjs#L289)。

新增的 36 字符 sentinel 测试确实能命中当前 `CREDENTIAL_LIKE` 分支，不再是完全虚假的测试：[tests/device-evidence.test.ts:240](../../tests/device-evidence.test.ts#L240)。但它只证明“≥32 连续字符”会被拒绝，没有覆盖上述常见短前缀 credential/topic；原先对正常输入做“不包含 sentinel”的循环仍不能证明 detector 覆盖率：[tests/device-evidence.test.ts:102](../../tests/device-evidence.test.ts#L102)。

风险：把真实 PAT、短 topic 或类似标识误填为 `device_id`/`evidence_path` 时，会原样进入机器摘要和 Markdown，违反 P1.3 的值级防泄漏要求。

### Low / P2 — H1：最终身份检查与 rename 之间仍可移动外部替换文件

cleanup 在第二次 `lstat` 校验后按路径执行 `renameSync`：[src/private-fs.ts:121](../../src/private-fs.ts#L121)、[src/private-fs.ts:135](../../src/private-fs.ts#L135)。

同 UID 并发进程若恰在两者之间：

1. 移走本次 owned 文件；
2. 在原路径创建外部文件；
3. cleanup 会把外部文件移动到随机 recovery；
4. rename 后身份检查会返回 `changed`，但原路径已经被扰动。

现在不会再 unlink/rm，外部内容仍保留，因此原 High 删除漏洞已经关闭；但完整的 cleanup ownership 不变量仍非原子。现有 `beforeRename` 测试 seam 在第二次 `lstat` 之前运行，[tests/private-fs.test.ts:1359](../../tests/private-fs.test.ts#L1359)，没有覆盖真正的最终窗口。

由于本次验收规定 H1 必须完整满足，本项保持 ⚠️，并参与原子拒绝。

除上述两项外，无其他阻断 finding。

## H1/H2/H3/M1/M2 对账矩阵

| 项目 | 状态 | 当前结论与证据 |
|---|---:|---|
| H1 cleanup ownership | ⚠️ | 已移除 unlink/rm 删除链，capture 后还会再次核验身份：[private-fs.ts:95](../../src/private-fs.ts#L95)、[private-fs.ts:141](../../src/private-fs.ts#L141)。生产链也采用整目录 quarantine。但最终 `lstat→rename` 竞态仍在，见 Finding 2。 |
| H2 exclusive SQLite writer | ✅ | 只读 SQLite 连接调用 `serialize()`：[backup.ts:245](../../src/backup.ts#L245)；Buffer 直接交给 exclusive writer：[backup.ts:258](../../src/backup.ts#L258)；创建、短写循环及 fsync 均使用同一 fd：[private-fs.ts:1033](../../src/private-fs.ts#L1033)。测试明确禁止旧 `backup(path)`：[ops.test.ts:885](../../tests/ops.test.ts#L885)。 |
| H3 Store 构造失败原子性 | ✅ | WAL 切换、迁移、sidecar finalization 与最终验证置于恢复边界：[store.ts:175](../../src/store.ts#L175)；迁移本身在单一事务内：[store.ts:179](../../src/store.ts#L179)；失败恢复 journal mode、关闭并聚合恢复异常：[store.ts:194](../../src/store.ts#L194)。afterMigrate 回滚与 WAL 恢复测试见 [gateway.test.ts:1036](../../tests/gateway.test.ts#L1036)、[gateway.test.ts:1198](../../tests/gateway.test.ts#L1198)。 |
| M1 runtime env / env:init 并发 | ✅ | 实际读取通过 `O_NOFOLLOW` fd，并在读前后 `fstat`：[private-fs.ts:960](../../src/private-fs.ts#L960)；env 更新采用 compare→capture→compare→exclusive publish：[local-env.ts:294](../../src/local-env.ts#L294)。最终 rename 窗口并发更新回归见 [preflight.test.ts:1742](../../tests/preflight.test.ts#L1742)。 |
| M2 cleanup 错误传播 | ✅ | `changed`、`absent`、身份缺失和异常均进入 `AggregateError`，原错误保持为首项和 cause：[private-fs.ts:1068](../../src/private-fs.ts#L1068)、[private-fs.ts:1161](../../src/private-fs.ts#L1161)。专项测试见 [private-fs.test.ts:1249](../../tests/private-fs.test.ts#L1249)、[private-fs.test.ts:1286](../../tests/private-fs.test.ts#L1286)、[private-fs.test.ts:1315](../../tests/private-fs.test.ts#L1315)。 |

## P1/P2 对账

| 项目 | 状态 | 结论 |
|---|---:|---|
| P1.1 device lifecycle | ✅ | 状态变更与 SQLite 审计已进入同一 Store 事务：[store.ts:492](../../src/store.ts#L492)、[store.ts:510](../../src/store.ts#L510)。SQLite 审计失败会整体 rollback；成功后同步失效 session，再尝试 JSONL：[gateway.ts:548](../../src/gateway.ts#L548)、[gateway.ts:599](../../src/gateway.ts#L599)。 |
| P1.2 logical target migration | ✅ | fresh 与重建 schema 都有 `NOT NULL CHECK`：[store.ts:233](../../src/store.ts#L233)、[store.ts:351](../../src/store.ts#L351)；旧数据按规则回填并重建：[store.ts:331](../../src/store.ts#L331)。测试直接验证 `notnull=1`、CHECK、NULL/非法 insert/update 拒绝：[core.test.ts:324](../../tests/core.test.ts#L324)。失败后 schema/data 回滚与重启收敛见 [core.test.ts:392](../../tests/core.test.ts#L392)。 |
| P1.3 evidence | ❌ | 根目录、字符集、扩展名和 Markdown cell 转义已经实现，但值级 detector 对较短 credential/topic-like 值不完整，见 Finding 1。 |
| P2 runbook backup 叙述 | ✅ | runbook 已明确写为只读连接 `serialize()` snapshot + exclusive fd：[08-runbook.md:234](../../docs/08-runbook.md#L234)，与实际 [backup.ts:245](../../src/backup.ts#L245) 一致；生产源码已无 `better-sqlite3.backup(path)` 调用。 |

## P1.1 原子性、重启与 WebSocket 专项结论

P1.1 当前语义成立：

- `revokeDevice`/`rotateDevice` 在一个 SQLite transaction 内同时写 mutation 与 event；`appendEvent` 抛错会使事务回滚。
- mutation 提交后，`invalidateDeviceSessions()` 先把 session 标为未认证并删除 `deviceId/tokenHash`，socket 发送/关闭失败均不能恢复认证：[gateway.ts:1040](../../src/gateway.ts#L1040)。
- 任意后续旧 WS 入站消息都会重新比较数据库 token hash 与 session token hash：[gateway.ts:737](../../src/gateway.ts#L737)。
- 两条服务端 broadcast 路径都会要求 session 仍为 authenticated，并重新读取数据库 device/target/revoked 状态：[gateway.ts:985](../../src/gateway.ts#L985)、[gateway.ts:1065](../../src/gateway.ts#L1065)。
- broadcast 本身没有独立比较 `session.tokenHash`，但生产代码中 token mutation 只有上述两个 Gateway 调用点，且 commit 与 session invalidation 之间没有 `await`；因此当前进程内不存在 rotate 后旧 session 继续保持 authenticated 的事件循环窗口。
- JSONL 写失败不会回滚已经成功交付的 rotate/revoke；SQLite event 保留为 durable outbox。启动初始化会执行 `reconcileJsonl()`：[gateway.ts:187](../../src/gateway.ts#L187)、[events.ts:117](../../src/events.ts#L117)，因此重启后会补写缺失事件。
- 失败注入覆盖 JSONL、SQLite audit、在线 session 和旧 token：[gateway.test.ts:1763](../../tests/gateway.test.ts#L1763)、[gateway.test.ts:1857](../../tests/gateway.test.ts#L1857)、[gateway.test.ts:1899](../../tests/gateway.test.ts#L1899)。

## 门禁证据

主会话提供、用户明确允许引用的当前实现门禁事实：

- `git diff --check`：exit 0
- 聚焦 Vitest：5 files / 79 tests passed，exit 0
- `pnpm gate`：exit 0
- ESLint：通过
- `tsc --noEmit`：通过
- Node Vitest：14 files / 381 tests passed
- Chromium Vitest：1 file / 3 tests passed
- E2E：`status=passed`、`offline_reconnect_converged=true`、`reply_side_effect_allowed=false`
- build：通过

本验收会话独立执行：

```text
git diff --check --no-ext-diff                    exit 0
./node_modules/.bin/tsc --noEmit ...              exit 0
./node_modules/.bin/eslint . --no-cache           exit 0
node --check scripts/device-evidence.mjs          exit 0
```

聚焦 Vitest 本会话也尝试运行，但只读沙箱禁止 Vite 创建配置缓存，未进入测试执行：

```text
Startup Error
EPERM: operation not permitted, open
.../node_modules/.vite-temp/vitest.config.ts.timestamp-....mjs
```

因此没有把这次尝试写成“测试通过”；79/381 通过数字仅引用用户提供的主会话证据。

## 最终判定

# REJECT

阻断原因：

1. P1.3 仍允许明确的短 credential/topic-like 值通过 detector 并进入 JSON/Markdown。
2. H1 的最终 identity-check→rename 所有权窗口仍未完全原子化；在本次“所有 H1–M2 必须满足”的规则下，⚠️ 不能算 ACCEPT。

其余 P1.1、P1.2、H2、H3、M1、M2 以及 runbook P2 已按当前代码闭环。