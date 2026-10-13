# Cross-device hardening 独立 readback 报告

## 身份与范围

本次仅审查当前实际工作树，未编辑文件、未读取真实 `.env`、未操作 launchd/Tailscale/生产服务，也未 commit/push。

- Branch：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- Merge-base with `main`：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- 工作树：39 个 tracked 文件未暂存、0 个 staged、44 个 untracked
- 最终复核：`git diff --check --no-ext-diff` → exit 0

已完整读取指定 SoT、两份历史复审、相关生产代码/测试及 [docs/08-runbook.md](../../docs/08-runbook.md)。

## 逐项矩阵

| 条目 | 结论 | 当前工作树核对 |
|---|---:|---|
| H1 | ⚠️ | 生产 fail-closed cleanup 已正确改成仅核验身份并保留原路径，不执行 pathname rename/unlink/rmdir/rm；backup/preflight/gateway 全链一致。但部分测试仍按全局 tmp 前缀差集递归删除，违反“只清理精确自有路径”的验收要求。 |
| H2 | ✅ | SQLite 备份通过 readonly `serialize()` 取得内容，再写入同一个 exclusive fd；未退回 `Database.backup(path)` 或重开截断。 |
| H3 | ✅ | WAL、迁移、hook、sidecar 校验处于同一事务；失败会回滚、恢复原 journal mode 并关闭连接，恢复错误聚合保留。 |
| M1 | ✅ | env 读取采用同 fd 前后身份核验；`.env.octoooo-recovery-*` 保持独立原子更新协议，未与通用 cleanup 混用。 |
| M2 | ✅ | 写入/复制/cleanup hook 的错误聚合保留原业务异常为 `AggregateError.errors[0]` 和 `cause`。 |
| P1.1 | ✅ | list/revoke/rotate 权限、SQLite 审计、旧 token/在线 session 失效和 JSONL outbox 补偿链完整。 |
| P1.2 | ⚠️ | 数据库 target 迁移、allowlist、广播与同步路径正确；但 Tab5 README 的 owner approval 命令缺少必填 `--target`，按当前 CLI 会失败。 |
| P1.3 | ✅ | 短 `glpat-*`、`ntfy-*` provider credential/topic 路径已 fail-closed；合法 `kind: "ntfy-mobile"` 不会被 provider 规则误杀。 |
| P2 | ❌ | SoT 要求的 firmware build manifest 生成器、三个 build manifest、敏感信息扫描和正/负向测试均未落地；现有 evidence 仍是无法自证当前二进制的旧哈希快照。 |

## H1 原子与对抗路径核对

生产实现已达到预期：

- [src/private-fs.ts:86](../../src/private-fs.ts#L86) 的身份捕获只执行 `lstat`、比较和 hook；不再修改 pathname。
- `retained`、`changed`、`absent` 明确返回；无法确定身份时显式抛错且不改路径。
- tracker rollback 和断言位于 [src/private-fs.ts:135](../../src/private-fs.ts#L135)、[src/private-fs.ts:204](../../src/private-fs.ts#L204)；错误聚合位于 [src/private-fs.ts:214](../../src/private-fs.ts#L214)。
- exclusive write/copy 使用原 fd，见 [src/private-fs.ts:968](../../src/private-fs.ts#L968) 和 [src/private-fs.ts:1068](../../src/private-fs.ts#L1068)。
- backup verify/partial、preflight copy-check、gateway rollback 分别接入相同语义：
  [src/backup.ts:77](../../src/backup.ts#L77)、
  [src/backup.ts:240](../../src/backup.ts#L240)、
  [src/preflight.ts:405](../../src/preflight.ts#L405)、
  [src/gateway.ts:222](../../src/gateway.ts#L222)。
- [src/local-env.ts:294](../../src/local-env.ts#L294) 的 recovery rename 是 `.env` 独立原子发布协议；runbook 也在 [docs/08-runbook.md:53](../../docs/08-runbook.md#L53) 与通用 retained cleanup 分开说明。

测试已覆盖零写、部分写、成功/失败 tmp retained、0700/0600、无通用 recovery、确定性竞态、movedOwned 与外部 replacement 同时保留，以及 hook 异常顺序，主要见：

- [tests/private-fs.test.ts:1198](../../tests/private-fs.test.ts#L1198)
- [tests/private-fs.test.ts:1360](../../tests/private-fs.test.ts#L1360)
- [tests/private-fs.test.ts:1403](../../tests/private-fs.test.ts#L1403)
- [tests/ops.test.ts:1028](../../tests/ops.test.ts#L1028)
- [tests/preflight.test.ts:1204](../../tests/preflight.test.ts#L1204)
- [tests/gateway.test.ts:916](../../tests/gateway.test.ts#L916)

但测试清理仍有明确缺口：`newTmpPaths()` 会收集全局 `tmpdir()` 中所有“测试开始后出现且匹配前缀”的目录，随后 `removeLocated()` 递归删除，见 [tests/ops.test.ts:889](../../tests/ops.test.ts#L889) 和 [tests/ops.test.ts:907](../../tests/ops.test.ts#L907)。preflight 测试存在相同模式，见 [tests/preflight.test.ts:1158](../../tests/preflight.test.ts#L1158) 及 [tests/preflight.test.ts:206](../../tests/preflight.test.ts#L206)。并发进程创建的同前缀目录可能被误删。

## 生命周期、迁移、device evidence 与广播

- revoke/rotate 的 SQLite 变更和审计在同一事务，见 [src/store.ts:492](../../src/store.ts#L492)；在线连接与后续 HTTP/WS 请求都会重新核验 token/revoked 状态，见 [src/gateway.ts:1040](../../src/gateway.ts#L1040)。
- target schema、迁移及约束位于 [src/store.ts:231](../../src/store.ts#L231)；同步及两条广播路径均使用数据库中的 target/scope/revoked 状态，见 [src/gateway.ts:953](../../src/gateway.ts#L953)。
- `device-evidence` 的 provider 检测位于 [scripts/device-evidence.mjs:59](../../scripts/device-evidence.mjs#L59)。对 `kind` 字段仅接受明确 allowlist，因此 `ntfy-mobile` 合法；其他字段仍执行 provider、token/topic 和路径 fail-closed 检查。
- 用户指定的两种短路径已有直接测试，见 [tests/device-evidence.test.ts:207](../../tests/device-evidence.test.ts#L207)。
- 广播、同步、事件契约未发现退化；revoke/rotate 在任何异步等待前完成 session 失效，reply 仍保持 test-inbox 语义。

## 发现

### 高：P2 firmware build manifest 整体缺失

SoT 在 [docs/09-cross-device-hardening-IMPL-PROMPT.md:143](../../docs/09-cross-device-hardening-IMPL-PROMPT.md#L143) 要求生成包含构建时间、commit、IDF、target、stage、binary 相对路径、大小、SHA256、依赖哈希和非敏感配置的 manifest，并要求敏感扫描及正/负向测试。

当前检索结果：

- 未找到对应 manifest 生成器或 package command。
- 未找到 positive、missing binary、dirty tree、sensitive value 测试。
- 三个实际 build 目录均没有该 manifest。

当前二进制实测为：

```text
stage1:  933680 bytes  d20904b296f946b4d5243c36775bf496d3c3996389e7352994dad8054fa66190
stage2: 1412496 bytes  2dabb29f3910d5f340441c6fd30e1a424cc1099d02a13624afb823e7c9055bc9
c6:     1116688 bytes  7da278f3144ae1cba76bd74f69aff18594c81072ea7b06b1b7f0b3432836754a
```

而 [docs/review/tab5-evidence.md:60](../../docs/review/tab5-evidence.md#L60)、[docs/review/tab5-evidence.md:89](../../docs/review/tab5-evidence.md#L89)、[docs/review/tab5-evidence.md:129](../../docs/review/tab5-evidence.md#L129) 记录的是不同旧哈希，且没有明确标为历史 point-in-time 证据。哈希不同本身不证明当前固件无效，但证明 P2 所要求的可追溯性尚未建立。

### 中：对抗测试 cleanup 可能删除并发目录

上述 `tmpdir()` 前缀差集加递归删除不是“精确定位的自有临时路径”，因此 H1 测试验收只能判定为部分完成。

### 中：Tab5 配对命令缺少必填 target

[firmware/tab5/README.md:102](../../firmware/tab5/README.md#L102) 的 `pair approve` 示例没有 `--target web-surface`，而 [src/cli.ts:81](../../src/cli.ts#L81) 已将 target 设为必填。照文档执行会直接失败。

## 动态门禁证据

本 reviewer 在当前工作树实际执行：

- `env -u FORCE_COLOR CI=true pnpm typecheck` → exit 0
- 聚焦 `eslint` → exit 0
- `node --check scripts/device-evidence.mjs` → exit 0
- `git diff --check --no-ext-diff` → exit 0

用户提供并明确允许纳入的宿主门禁证据：

- 聚焦 H1/H2/H3 测试：299 tests passed
- 加入 device-evidence：305 tests passed
- core/gateway/device-evidence/contracts/cli：80 tests passed
- 完整 `pnpm gate`：Node 381 tests、Chromium 3 tests、E2E、build 全绿

这些宿主结果没有冒充成本 reviewer 重跑结果。本 read-only sandbox 中未重复运行会创建缓存和临时文件的 Vitest/full gate。现有全绿门禁不能补足 P2，因为对应实现和测试本身尚不存在。

## 最小修复清单

1. 按 SoT 实现 firmware manifest 生成、敏感扫描及四类正/负向测试，并为 stage1、stage2、C6 当前构建生成独立 manifest。
2. 更新 firmware README/evidence，明确历史快照与当前 manifest 的关系，并用独立 `stat`/`shasum` 验证三个构建。
3. 将 H1 测试改为记录并只删除本测试实际创建的精确路径，移除全局前缀差集递归清理。
4. 为 Tab5 approval 示例补充 `--target web-surface`，然后重新执行完整门禁和三个 firmware build/manifest 门禁。

## 最终原子结论

# REJECT

P2 缺失属于明确 blocker；H1 测试清理和 P1.2 文档调用点也仍为部分实现。