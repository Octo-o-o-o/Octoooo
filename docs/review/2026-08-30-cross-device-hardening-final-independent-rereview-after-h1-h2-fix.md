# 跨设备加固最终独立验收报告

> 最终裁决：**REJECT**
>
> H1、H2、H3 的原 P1 阻断均已修复；但完整实施计划中的 P1.1 设备生命周期、P1.2 logical target、P1.3 多设备证据工具仍未实现，因此不能以门禁全绿替代验收。

## 1. 身份与范围

- 仓库：`<repo-root>`
- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- `main`：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- `main..HEAD`：4 个提交，依次为 `e1e7d99`、`9abd41b`、`4b89195`、`7ab4349`
- `git remote -v`：无输出
- worktree：仅当前 `<repo-root>`
- staged：0
- tracked dirty：32
- untracked：37
- 当前状态条目合计：69
- tracked diff：`3624 insertions(+), 525 deletions(-)`，完整 diff 5,037 行
- untracked 文件共 13,277 行

已完整枚举 tracked/untracked 状态，完整读取指定计划、指定旧报告及相关实现和测试。其余历史 review 文档仅作为工作树条目枚举，没有继承其结论。

本轮没有读取真实 `.env`/secret，没有修改文件，没有 commit/push，也没有启动 Gateway、Chromium、launchd、Tailscale、固件或生产服务。

## 2. Findings

### P0

无。

### P1-1：计划要求的设备 lifecycle 未实现，revoke 红线无法闭环

计划明确要求 owner API/CLI `devices list/revoke/rotate`、审计事件、重启持久化和在线 session 失效，见 [实施计划:97](../../docs/09-cross-device-hardening-IMPL-PROMPT.md#L97)。

当前证据：

- CLI 的完整命令分派只有 `send`、`pair approve`、`inbox`、`context`、`why`，[src/cli.ts:53](../../src/cli.ts#L53)、[src/cli.ts:184](../../src/cli.ts#L184)。
- `devices` 表虽有 `revoked_at`，[src/store.ts:211](../../src/store.ts#L211)，但定向搜索只找到批准时将其重置为 `NULL`，[src/store.ts:335](../../src/store.ts#L335)；没有 list/revoke/rotate Store 方法。
- Gateway 没有 `/v1/devices` 管理路由或相应审计事件。
- 已认证客户端动作会重新检查 `revoked_at`，[src/gateway.ts:642](../../src/gateway.ts#L642)，HTTP 认证也会拒绝 revoked 设备，[src/gateway.ts:925](../../src/gateway.ts#L925)，但这只是未接通管理入口的底层校验。
- 新 Activity 广播只检查设备是否存在及 scope，没有检查 `revoked_at`，[src/gateway.ts:887](../../src/gateway.ts#L887)；状态广播甚至不重新读取设备，[src/gateway.ts:904](../../src/gateway.ts#L904)。即使外部直接把行标记 revoked，在线 session 仍可能继续收到数据。
- 在线动作返回“设备认证已失效”，[src/gateway.ts:643](../../src/gateway.ts#L643)，但 Web 只在错误恰好等于“设备认证失败”时清 token，[web/app.js:156](../../web/app.js#L156)，不能立即回到重新配对状态。

因此 token hash 本身没有回退，但 revoke/rotate 的产品闭环及在线失效安全红线未完成。

### P1-2：owner-controlled logical target 未实现

计划要求 target 持久化、旧库迁移、owner approve `--target`，以及路由不再依赖 device ID，[实施计划:112](../../docs/09-cross-device-hardening-IMPL-PROMPT.md#L112)。

当前实现：

- `Device` 类型没有 logical target，[src/types.ts:118](../../src/types.ts#L118)。
- `devices` 表没有 target 列，[src/store.ts:213](../../src/store.ts#L213)。
- owner approval 只接受 `role/scopes`，[src/gateway.ts:460](../../src/gateway.ts#L460)；CLI 同样没有 `--target`，[src/cli.ts:81](../../src/cli.ts#L81)。
- 路由仍硬编码“只有 ID 恰为 `mac-notification` 才是 Mac”，其他 ID 全部视为 Web，[src/gateway.ts:900](../../src/gateway.ts#L900)。
- Mac adapter 支持自定义唯一 ID，[src/adapters/mac-surface.ts:22](../../src/adapters/mac-surface.ts#L22)，但任何非固定 ID 的第二台 Mac 会被错误映射为 `web-surface`。

客户端 pairing 严格拒绝自报 target 是正确的，[src/gateway.ts:731](../../src/gateway.ts#L731)；问题是 owner 侧 target 功能完全缺失。

### P1-3：多设备证据工具和模板未交付

计划要求可重复运行的证据工具、模板和机器可读摘要，[实施计划:128](../../docs/09-cross-device-hardening-IMPL-PROMPT.md#L128)。

当前 [package.json:13](../../package.json#L13) 没有相应命令，完整文件枚举及定向搜索也未找到证据生成脚本或模板。现有 `scripts/e2e.ts` 是自动化 E2E，不包含逐物理设备记录、证据路径、ntfy ack、默认 ⚠️ 状态和脱敏机器摘要，不能替代 P1.3。

### P2-1：成功 verify/preflight 会静默长期保留完整 SQLite 临时副本

这是确定性的正常路径行为：

- backup verify 在系统 tmp 创建目录、复制数据库，成功后调用 `assertOwnedCleanupQuarantined()`，[src/backup.ts:77](../../src/backup.ts#L77)、[src/backup.ts:103](../../src/backup.ts#L103)。
- preflight 同样执行，[src/preflight.ts:405](../../src/preflight.ts#L405)、[src/preflight.ts:457](../../src/preflight.ts#L457)。
- `"quarantined"` 被视为无报告的成功结果，[src/private-fs.ts:242](../../src/private-fs.ts#L242)。
- 一次 `createBackup()` 会在 [src/backup.ts:260](../../src/backup.ts#L260) 和经由 [src/backup.ts:292](../../src/backup.ts#L292) 的 `verifyBackup()` 各生成并保留一份，即至少两个完整 SQLite tmp recovery 容器。

目录为 `0700`、文件为 `0600`、名称随机；没有发现普通跨用户读取路径。因此当前定为 **P2，而非 P0/P1**。但后果仍然明确：

- 完整数据库及可能的 WAL/SHM 内容在备份 retention 之外继续存在；
- 应用没有数量、容量或生命周期上限；
- 成功结果不返回 recovery 位置，owner 不易审计清理；
- 高频 preflight/backup 或大数据库可能造成长期磁盘增长，依赖系统 tmp 清理但代码没有保证。

### P2-2：cleanup 和 retention 仍有路径竞态

- 最终一次 `lstat` 身份检查与 `renameSync` 之间仍有窗口，[src/private-fs.ts:121](../../src/private-fs.ts#L121)、[src/private-fs.ts:135](../../src/private-fs.ts#L135)。替换会在 rename 后被识别为 `changed`，不会静默成功或删除，但可能已把外部替换移动到 recovery。
- tmp 目录记录 dev/ino 后又按路径执行 `chmodSync`，[src/backup.ts:84](../../src/backup.ts#L84)、[src/preflight.ts:413](../../src/preflight.ts#L413)。同 UID 极窄竞态下，替换为 symlink 可能导致 chmod 外部目标。
- retention 的 [src/backup.ts:296](../../src/backup.ts#L296) 至 [src/backup.ts:324](../../src/backup.ts#L324) 是对严格命名、明确过期完整备份的业务删除，不属于本轮 temp/partial cleanup 回退。但最终检查和递归删除之间仍可被同 UID 目录替换。

这些需要同 UID 并发介入且路径位于私有 `0700` 根目录，故当前定 P2，没有将 retention 的合法业务删除误判成原 H1 P1。

### P2-3：其他非阻断缺口

- 内存 Store 的 close-failure 聚合虽然保持 `errors[0]` 为原错误，但 `cause` 错误地指向 `closeError`，[src/store.ts:128](../../src/store.ts#L128)。文件持久化 H3 分支不受影响。
- runbook 仍称使用“在线 backup API”，[docs/08-runbook.md:198](../../docs/08-runbook.md#L198)，实际已经改为 `serialize()`。
- runbook 没有清楚说明每次成功 verify/preflight 也会在系统 tmp 保留完整 recovery 及其磁盘策略。
- 计划 P2 的固件 build manifest 生成器、敏感字段扫描和相应测试尚不存在，[实施计划:143](../../docs/09-cross-device-hardening-IMPL-PROMPT.md#L143)。

## 3. H1–H3 / M1–M2 台账

| 项目 | 状态 | 独立结论 |
|---|---:|---|
| H1 cleanup | ⚠️ | 原 P1 已修复：temp/partial 正常路径不再 recursive rm/unlink；目录按创建时 dev/ino 整体 quarantine；`changed/absent/indeterminate` 都进入失败。生产链测试真实穿过 `createBackup`、`verifyBackup`、preflight。仍有最终 lstat→rename、path chmod 和成功 quarantine 留存等 P2。 |
| H2 SQLite snapshot | ✅ | [src/backup.ts:245](../../src/backup.ts#L245) 从只读连接调用 `serialize()`，所得完整 Buffer 在 [src/backup.ts:258](../../src/backup.ts#L258) 交给同一 exclusive fd writer；不存在空占位后 `backup(path)` reopen。 |
| H3 Store 构造失败 | ✅ | 文件 Store 记录原 mode、失败时先恢复再 close，restore/close 错误以原异常为 `errors[0]` 和 `cause` 聚合，[src/store.ts:149](../../src/store.ts#L149)、[src/store.ts:174](../../src/store.ts#L174)。close-failure 测试确实命中 catch 中的 `database.close()`，[tests/gateway.test.ts:1357](../../tests/gateway.test.ts#L1357)。 |
| M1 runtime env / env:init | ✅ | runtime env 实际校验和读取发生在同一个 `O_NOFOLLOW` fd，[src/private-fs.ts:960](../../src/private-fs.ts#L960)；`env:init` 为 expected snapshot → compare → capture → compare → exclusive publish，[src/local-env.ts:294](../../src/local-env.ts#L294)。 |
| M2 error reporting | ⚠️ | helper 与外层 cleanup failure 均保持原异常为 `errors[0]`/`cause`，[src/private-fs.ts:267](../../src/private-fs.ts#L267)。但成功 `"quarantined"` 的位置和结果被静默丢弃，形成上述 P2 运维可见性问题。 |

H1 生产调用链测试包括：

- `createBackup` 强制 `serialize()` 且禁止 `backup()`：[tests/ops.test.ts:885](../../tests/ops.test.ts#L885)
- exclusive fd 写入中 path 被替换：[tests/ops.test.ts:916](../../tests/ops.test.ts#L916)
- verify 外部替换/recovery 保留：[tests/ops.test.ts:977](../../tests/ops.test.ts#L977)
- partial 失败整容器隔离：[tests/ops.test.ts:1013](../../tests/ops.test.ts#L1013)
- verify 成功后整个目录 changed 会失败：[tests/ops.test.ts:1088](../../tests/ops.test.ts#L1088)
- preflight 对应生产链：[tests/preflight.test.ts:1144](../../tests/preflight.test.ts#L1144)、[tests/preflight.test.ts:1236](../../tests/preflight.test.ts#L1236)

生产链覆盖 changed/replacement/cleanup error，但 absent/indeterminate 主要由 helper 测试和静态分支保证，尚非完整生产矩阵。

## 4. 指定旧 findings 修复状态

| 旧 finding | 当前状态 |
|---|---:|
| H1 外层 recursive rm 删除 helper 保留内容 | ✅ 已修复；temp/partial 已改为整个容器 quarantine |
| H2 空占位关闭后 `better-sqlite3.backup(path)` reopen | ✅ 已修复；当前为 `serialize()` Buffer → 同一 exclusive fd |
| H3 未恢复原 journal mode | ✅ 已修复 |
| H3 缺确定性 close-failure 测试 | ✅ 已补且测试注入有效 |
| M2 外层 cleanup 掩盖原异常 | ✅ 已修复，原错误保持首项和 cause |
| H1 最终 lstat→rename 窗口 | ⚠️ 仍为 P2 |
| M1 同 fd 与 compare-capture-publish | ✅ 再确认成立 |
| Gateway `afterStore` 是否属于 Store 原子边界 | ⚠️ 未扩展；本轮明确 H3 仅按 Store constructor 边界验收 |

## 5. 安全红线

- ✅ HTTP/WS reply 仍只写 `test-inbox`：[src/gateway.ts:542](../../src/gateway.ts#L542)、[src/gateway.ts:658](../../src/gateway.ts#L658)。
- ✅ reply 事件仍为 `side_effect_allowed=false`：[src/activity-service.ts:177](../../src/activity-service.ts#L177)。
- ✅ 数据库只保存 token hash，认证使用 timing-safe hash 比较：[src/security.ts:10](../../src/security.ts#L10)。
- ❌ revoke/rotate 管理、审计和在线 session 完整失效未实现；这是 P1-1。
- ✅ 客户端不能自报 target；但 owner target 功能也未实现。
- ✅ Web 动态内容使用 `textContent`/`replaceChildren`，[web/app.js:37](../../web/app.js#L37)、[web/app.js:55](../../web/app.js#L55)；未发现 `innerHTML` 等不安全 API。

## 6. 测试与静态证据

本会话真实执行：

```text
git diff --check --no-ext-diff
exit 0；无输出

env -u FORCE_COLOR CI=true node_modules/.bin/tsc --noEmit -p tsconfig.json --pretty false
exit 0；无输出

env -u FORCE_COLOR CI=true node_modules/.bin/eslint . --no-cache
exit 0；无输出

node --check scripts/{endpoint,redact-paths,launchd,backup}.mjs
node --check web/{device-id,app}.js
合并命令 exit 0；无输出

rg -n 'unlinkSync|rmdirSync|O_TRUNC|\.backup\(' \
  src/private-fs.ts src/backup.ts src/preflight.ts
exit 1；无匹配
```

聚焦 Vitest：

```text
env -u FORCE_COLOR CI=true pnpm exec vitest run \
  tests/private-fs.test.ts tests/ops.test.ts \
  tests/preflight.test.ts tests/gateway.test.ts

exit 1
Startup Error:
EPERM: operation not permitted, open
node_modules/.vite-temp/vitest.config.ts.timestamp-....mjs
```

这是只读沙箱在配置加载阶段禁止 Vite 写临时文件；没有任何 test body 被收集或执行，不能算代码红灯，也不能算本会话测试通过。

用户提供的宿主外部证据单独记录：

- `pnpm gate` exit 0；
- 13 files / 357 Node tests passed；
- 1 browser file / 2 Chromium tests passed；
- E2E passed，`reply_side_effect_allowed=false`；
- lint、typecheck、build 完成；
- 聚焦 4 files / 292 tests passed；
- `git diff --check` exit 0。

这些支持当前测试设计可运行，但不改变上述未实施 P1 功能的代码事实。

## 7. 最小修复清单

1. 实现 owner-authenticated `devices list/revoke/rotate` API、CLI、Store 操作及审计事件；list 不返回 hash，新 token 仅返回一次。
2. revoke/rotate 后关闭对应 socket，或至少在所有入站动作和出站 broadcast 前拒绝 revoked device；Web 收到失效错误后清 token 并回到配对。
3. 为 `devices` 增加 allowlisted logical target 及旧库迁移；owner approve 接受 `--target`，路由/sync/broadcast 从数据库读取。
4. 增加两个不同 Mac ID/token、非法 target、客户端伪造、重启持久化、旧 token、日志脱敏的专项测试。
5. 交付 P1.3 多设备证据模板、辅助命令和机器可读脱敏摘要。

成功 quarantine 生命周期、retention 竞态、内存 Store cause、runbook 和固件 manifest 属于 P2，可后续修复，但必须明确纳入运维策略。

# 最终裁决：REJECT

H1/H2/H3 的原 P1 已清除；本次拒绝源于完整计划中 P1.1–P1.3 仍未落地，而不是测试门禁状态。