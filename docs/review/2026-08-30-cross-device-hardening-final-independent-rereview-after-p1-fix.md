# 跨设备加固最终 readback

> 最终判定：**REJECT**
>
> H1/H2/H3/M1/M2 的原 P1 问题基本关闭，但 P1.1、P1.2、P1.3 仍有具体阻断问题。门禁全绿不能覆盖这些失败路径。

## 原子结论

| 项目 | 状态 |
|---|---:|
| H1 cleanup ownership | ⚠️ 部分 |
| H2 exclusive SQLite writer | ✅ 完成 |
| H3 Store 构造失败原子性 | ✅ 完成 |
| M1 runtime env / env:init 并发 | ✅ 完成 |
| M2 cleanup 错误传播 | ⚠️ 部分 |
| P1.1 设备 lifecycle | ⚠️ 部分，存在 P1 blocker |
| P1.2 logical target | ⚠️ 部分，legacy schema 不完整 |
| P1.3 证据 helper/template | ⚠️ 部分，存在 P1 blocker |

共发现两个 High、一个 Medium 阻断问题。

## 身份与范围

本会话只读命令复核结果：

- branch：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- merge-base with main：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- `main..HEAD`：4 个真实提交
- 当前工作树：39 个 tracked dirty、42 个 untracked、0 个 staged
- merge-base 至当前 tracked 内容：68 files，8027 insertions、309 deletions
- 已通过 `git status --short`、`rg --files` 和直接读取覆盖相关 untracked 文件；未把 `git diff` 当作 untracked 清单。

没有读取真实 `.env`，没有联网、启动 Gateway/Chromium/launchd/Tailscale/生产服务、执行 build、commit 或 push。

## 门禁证据

主会话提供的 host evidence：

- `env -u FORCE_COLOR CI=true pnpm gate`：exit 0
- lint：exit 0
- typecheck：exit 0
- Node Vitest：14 files / 376 tests passed
- Chromium：1 file / 3 tests passed
- E2E：passed；双 WebSocket surface、read convergence、offline reconnect 成立，`reply_side_effect_allowed=false`
- build：exit 0
- `git diff --check`：exit 0

本验收会话独立执行：

```text
git diff --check --no-ext-diff                         exit 0
tsc --noEmit -p tsconfig.json --pretty false           exit 0
eslint . --no-cache                                    exit 0
node --check scripts/device-evidence.mjs               exit 0
node --check web/device-id.js                          exit 0
node --check web/app.js                                exit 0
```

门禁没有被弱化：`pnpm gate` 仍依次包含 lint、typecheck、Node tests、独立 Chromium tests、E2E 和 build；Node 配置排除 browser 文件，但专用 browser config 明确重新包含它。

不过现有门禁没有覆盖下面的 lifecycle 审计失败路径，也没有把敏感 sentinel 放入允许输出的 evidence 字段，因此不足以支持 ACCEPT。

## H1/H2/H3/M1/M2 对账

| 项目 | 状态 | 实际证据 |
|---|---:|---|
| H1 | ⚠️ | cleanup 已改为按 dev/ino 整体 quarantine，不再 unlink/rm：`src/private-fs.ts:95-165`、`:214-278`；backup/preflight 已使用 fail-closed tracker：`src/backup.ts:77-103`、`src/preflight.ts:405-457`。生产链测试见 `tests/ops.test.ts:977`、`:1013`、`:1088`。原 P1 删除漏洞关闭；`lstat` 到 `rename` 仍有同 UID 竞态：`src/private-fs.ts:121-135`，保留为 P2。 |
| H2 | ✅ | SQLite 用只读连接 `serialize()`，Buffer 直接交给 exclusive writer：`src/backup.ts:245-258`；写入在同一 fd 完成：`src/private-fs.ts:1021-1055`。专项测试明确禁止旧 `backup(path)`：`tests/ops.test.ts:885-916`。 |
| H3 | ✅ | journal mode、迁移、sidecar 校验处于失败恢复边界：`src/store.ts:175-220`。测试覆盖 legacy rollback、WAL 恢复、恢复失败聚合和 close 失败：`tests/gateway.test.ts:1036`、`:1198`、`:1266`、`:1364`。 |
| M1 | ✅ | runtime env 通过同一 `O_NOFOLLOW` fd 校验、读取及前后 `fstat`：`src/private-fs.ts:960-999`；env:init 为 compare→capture→compare→exclusive publish：`src/local-env.ts:294-353`。测试覆盖检查后并发更新：`tests/preflight.test.ts:1742`、`tests/private-fs.test.ts:1915`。 |
| M2 | ⚠️ | `changed`、`absent`、身份缺失及 cleanup 异常均与原错误聚合，原错误保持为 `errors[0]`/`cause`：`src/private-fs.ts:1171-1201`；专项测试见 `tests/private-fs.test.ts:1249`、`:1286`、`:1346`。成功 quarantine 的具体 recovery 位置仍不返回，属于 P2 运维可见性问题。 |

## P1.1 设备 lifecycle

| 验收点 | 状态 | 证据 |
|---|---:|---|
| owner API list/revoke/rotate | ✅ | `src/gateway.ts:522-595` |
| CLI 入口和提示 | ✅ | `src/cli.ts:81-165`、`:242-244`；测试 `tests/cli.test.ts:181-309` |
| list/revoke 无 hash；rotate 单次返回明文 | ✅ happy path | PublicDevice 查询排除 hash：`src/store.ts:413-481`；rotate 响应：`src/gateway.ts:569-594` |
| 稳定错误 | ✅ | `src/store.ts:456-467`；不存在、已撤销、非 surface 测试：`tests/core.test.ts:218-288` |
| SQLite 重启持久化 | ✅ | `tests/core.test.ts:291-321` |
| 旧 token 与在线 session 失效 | ⚠️ | 正常成功路径会关闭 session：`src/gateway.ts:1007-1018`，测试 `tests/gateway.test.ts:1590-1761`；但审计失败路径不成立，见 Finding 1。 |
| Web revoke 后真实重新配对 | ✅ | Web 删除 token 并请求配对：`web/app.js:156-166`；真实 Chromium 测试：`tests/browser.test.ts:339-398` |
| 审计及 contract | ⚠️ | 契约存在且不允许 token 字段：`docs/contracts/event-envelope.schema.json:479-514`、`:650-670`；但 mutation 与审计不原子，见 Finding 1。 |

## P1.2 logical target

| 验收点 | 状态 | 证据 |
|---|---:|---|
| fresh DB target schema | ✅ | `src/store.ts:233-241` |
| legacy 映射 | ⚠️ | ID 映射规则正确：`src/store.ts:304-314`；但迁移列缺少 canonical 约束，见 Finding 3。 |
| owner allowlist target | ✅ API 层 | `src/gateway.ts:468-472`、`:1088-1093`；CLI 强制 `--target`：`src/cli.ts:81-108` |
| 客户端不能伪造 | ✅ | pair request 仅接受 type/device_id/label：`src/gateway.ts:813-823`；测试 `tests/gateway.test.ts:1763-1822` |
| broadcast/sync 按 DB target | ✅ | `src/gateway.ts:934-1005`、`:1021-1037` |
| 两 Mac 与 Web 双向隔离 | ✅ | `tests/gateway.test.ts:1824-1948` 同时验证在线正负投递与重连过滤。spy 恢复后仍读取已持久化的强制 routing event，并未退回默认双目标，因此不是所提示的假阳性。 |
| 文档与 Mac 使用提示 | ✅ | `src/adapters/mac-surface.ts:74-87`、`docs/08-runbook.md:193-209`、`README.md:43-48` |

## P1.3 证据 helper/template

| 验收点 | 状态 | 证据 |
|---|---:|---|
| 版本化模板、逐设备字段 | ✅ | `docs/device-evidence-template.json:1-33`、`scripts/device-evidence.mjs:7-65` |
| JSON + Markdown、自动/物理分离 | ✅ | `scripts/device-evidence.mjs:174-199`、`:237-271` |
| 物理 pass 强制降为 warning | ✅ | `scripts/device-evidence.mjs:157-169`；测试 `tests/device-evidence.test.ts:77-109` |
| CLI 临时数据 E2E | ✅ | `tests/device-evidence.test.ts:241-277` |
| strict key allowlist | ✅ | `scripts/device-evidence.mjs:9-32`、`:71-87`、`:118-155` |
| token/topic 等不得进入输出 | ❌ | 只按字段名阻断，允许字段中的敏感值会原样输出；现有 sentinel 断言存在假覆盖，见 Finding 2。 |
| IP/tailnet/绝对路径/危险相对路径 | ✅ 已测主要路径 | `scripts/device-evidence.mjs:54-112`；测试 `tests/device-evidence.test.ts:111-239` |
| 输出位置 gitignored | ✅ | runbook 使用 `docs/private/device-evidence`：`docs/08-runbook.md:178-189`；`docs/private/` 在 `.gitignore:1-2` |

## Findings

### High — P1.1 mutation、审计、rotate session 失效不原子

rotate 先永久更新 token hash，再写审计，最后才失效在线 session并返回新 token：

- mutation：`src/gateway.ts:569-570`
- audit：`src/gateway.ts:571-592`
- session invalidation / response：`src/gateway.ts:593-594`
- audit 本身可在 JSONL 或 SQLite 写入处失败：`src/events.ts:91-92`

如果审计写入失败：

1. API 返回 500；
2. 新 token hash 已持久化，但新明文 token没有返回；
3. 在线 session 尚未执行 invalidation；
4. session 只保存 device ID：`src/gateway.ts:46-51`；
5. 后续 WS 动作仅复核设备存在及 `revoked_at`，不复核当前 token hash：`src/gateway.ts:720-727`。

因此旧 rotate session 可以继续操作，设备又失去了可恢复的新 token。这同时破坏“写审计”“一次明文 rotate”及“旧 token/在线 session 失效”。

现有 lifecycle 测试 `tests/gateway.test.ts:1590-1761` 只覆盖 audit 成功路径，没有注入 EventJournal 失败。

### High — P1.3 敏感值可经允许字段进入 JSON/Markdown

`assertNoSecretKeys()` 只检查字段名：`scripts/device-evidence.mjs:75-87`。唯一自由文本输出字段 `evidence_path` 只阻止地址、URL 和路径模式，没有检测 credential-like 或 topic-like 值：`:89-112`；之后被原样插入 Markdown：`:174-199`。

测试中的主要“输出不含 sentinel”循环位于 `tests/device-evidence.test.ts:102-105`，但对应有效输入 `:77-80` 根本没有包含这些 sentinel。token/topic 测试 `:111-183` 只是把它们放进本来就不在 allowlist 的字段，证明了 key allowlist，不能证明允许字段的值不会泄漏。

因此把敏感值伪装成相对 evidence 文件名时，当前 helper 会写入 `summary.json` 和 `summary.md`。

### Medium — P1.2 legacy migration 没有生成 canonical target schema

新数据库声明：

```text
target TEXT NOT NULL CHECK (...)
```

见 `src/store.ts:233-241`。

旧数据库迁移却仅执行：

```text
ALTER TABLE devices ADD COLUMN target TEXT
```

再做回填，见 `src/store.ts:304-314`。迁移后的列仍可为 NULL 或任意文本；hydrate 直接把数据库值视为 DeviceTarget：`src/store.ts:484-495`。

`tests/core.test.ts:324-360` 只检查两条 legacy 数据的回填值，没有检查 `PRAGMA table_info`、CHECK 约束或非法/NULL 插入被拒。由于 broadcast/sync 将数据库 target 作为权威路由值，这个 schema 差异应关闭。

### P2 — runbook 与 H2 实现不一致

`docs/08-runbook.md:236` 仍称使用 SQLite online backup API；实际实现是 `serialize()`，见 `src/backup.ts:245-258`。这不是当前拒绝主因，但应修正文档。

## 修复清单

1. 将 lifecycle mutation 与 durable DB audit 纳入同一事务，并为 JSONL 使用可恢复 outbox/reconciliation；任何失败不得留下“token 已轮换但未返回”的状态。
2. rotate/revoke mutation 一旦提交，session invalidation 必须不依赖后续 audit I/O 成功；增加 EventJournal JSONL/SQLite 两类失败注入测试。
3. 对 evidence 所有允许输出值执行 value-level 敏感检查；至少严格限定 `evidence_path` 的根目录、字符集与扩展名，并安全转义 Markdown。
4. 把 credential、topic、地址、tailnet、绝对路径及危险相对路径 sentinel 真正放进允许输入字段；断言 CLI stderr、JSON、Markdown 和失败后的输出目录均无泄漏。
5. legacy devices 表通过表重建或等价机制获得 `NOT NULL` 与 allowlist `CHECK`；测试约束本身，而不只检查回填样例。
6. 将 runbook 的 backup 实现描述改为 `serialize()` snapshot。

## 残余人工/物理验收边界

以下仍不属于自动 ACCEPT 证据：

- Harmony 手机、Pad、Windows、两台真实 Mac 的点击和重连；
- Mac mini launchd 注册、进程自动拉起及真实重启；
- Tailscale Serve listener 变更与既有路由保持；
- Tab5 上屏、Wi‑Fi、触摸和刷写；
- 真实物理 evidence 项必须继续保持 ⚠️，不得由 helper 自动升级。

## 最终验收判定

# REJECT

主要原因是 P1.1 的 rotate/audit/session 失败语义和 P1.3 的允许字段敏感值泄漏；legacy target schema 也尚未达到 canonical 状态。

另有交付限制：独立 `codex exec -m gpt-5.6-sol -s read-only` 及 `--ephemeral` 启动均在审查前因 Codex state DB 只读而 exit 1，属于非配额失败，不能按规则换通道。因此本次没有生成 CLI `-o` review 文件；仓库状态未被修改。