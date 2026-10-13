# REJECT

当前 dirty 工作树仍有 3 个阻断代码验收的事实问题：H3 post-commit 初始化原子性、H1 私有临时文件 pathname 清理竞态、M2 cleanup 异常覆盖原错误。最近复审遗留的“测试全局临时目录清理”和 P1.2 Tab5 配对命令已经修正；三套固件及 manifest 的当前大小和 SHA 也独立对账一致。

## 身份与工作树边界

实际命令：

```text
git branch --show-current
git rev-parse HEAD
git merge-base HEAD main
git rev-list --count main..HEAD
git status --short --branch
```

原始结果摘要：

```text
branch: feat/tab5-firmware
HEAD: 7ab4349e538870bae1c116e9d782e125fff55b2d
merge-base/main: 876c08db220f24838f4bfac42b880b9b7fcb7d05
ahead of main: 4 commits
tracked modified: 41
untracked: 48
staged: 0
tracked diff: 5583 insertions, 584 deletions
```

`git diff --cached --quiet` → exit 0，暂存区为空。48 个 untracked 文件均列入当前验收范围；文件名扫描未发现 `probe/debug/scratch/sentinel/temp/tmp` 遗留。固件 build 目录受 `.gitignore` 第 27 行覆盖。

本次没有读取真实 `.env`，没有操作 launchd、Tailscale、设备、Gateway 或生产服务，也没有修改、commit 或 push。

## 计划逐项对账

| 条目 | 状态 | 当前工作树证据与结论 |
|---|---:|---|
| H1 cleanup 原子性 | ❌ | 通用 helper 已改成只核验并保留路径，不再 unlink/rename，见 [private-fs.ts:86](../../src/private-fs.ts#L86)。测试全局 temp 前缀清理已消除；但 launchd 与 firmware manifest 仍有 pathname 删除竞态，见 Findings。 |
| H2 exclusive writer | ⚠️ | 静态实现正确：exclusive 文件始终用首次打开的 fd 写入，[private-fs.ts:968](../../src/private-fs.ts#L968)、[private-fs.ts:1089](../../src/private-fs.ts#L1089)；SQLite backup 使用 readonly `serialize()` 后交给同一 fd，[backup.ts:245](../../src/backup.ts#L245)。`rg -n "O_TRUNC|\\.backup\\(" src scripts` → exit 1、无匹配。Vitest 未实际执行，故不能标 ✅。 |
| H3 Store/初始化失败语义 | ❌ | Store 构造内部的 WAL/迁移/sidecar/hook 已在同一事务中，[store.ts:163](../../src/store.ts#L163)；但 Store 成功提交后 Gateway 的后续初始化仍可失败并保留 legacy DB 的迁移/WAL 变化，详见 Findings。 |
| M1 runtime env/env:init 并发 | ⚠️ | runtime env 通过同一 `O_NOFOLLOW` fd 前后核验，[private-fs.ts:907](../../src/private-fs.ts#L907)；env:init 使用 compare→rename capture→再比较→exclusive publish，[local-env.ts:294](../../src/local-env.ts#L294)。测试覆盖检查后更新与重入，[preflight.test.ts:1814](../../tests/preflight.test.ts#L1814)、[preflight.test.ts:1876](../../tests/preflight.test.ts#L1876)，但未实际运行。未发现静态丢更新窗口。 |
| M2 copy/cleanup 错误 | ❌ | `changed`、`absent`、identity 缺失、hook 异常已显式聚合，[private-fs.ts:1118](../../src/private-fs.ts#L1118)；但 source fd 的 `finally` close 仍可覆盖已构造的 AggregateError，详见 Findings。 |
| P0.1 Web device ID | ⚠️ | randomUUID、96-bit fallback、持久化复用、明确失败和 reset 已实现，[device-id.js:19](../../web/device-id.js#L19)、[app.js:197](../../web/app.js#L197)；DOM 使用 `textContent/replaceChildren`。单测存在于 [web-device-id.test.ts:25](../../tests/web-device-id.test.ts#L25)，动态未验证。 |
| P0.2 真实 Chromium smoke | ⚠️ | 测试确实导入并启动 Playwright Chromium，覆盖配对、收显、reply、read、reload、断线同步与 fallback，[browser.test.ts:100](../../tests/browser.test.ts#L100)。`test:browser` 已进入 gate，[package.json:25](../../package.json#L25)。沙箱阻止 Vitest 收集，未实际启动 Chromium。 |
| P0.3 配置/preflight/launchd | ❌ | 配置生成、只读 preflight、权限/端口/坏库检查和 launchd-before-write 顺序均已落地，[preflight.ts:597](../../src/preflight.ts#L597)、[launchd.mjs:154](../../scripts/launchd.mjs#L154)。但 launchd 私有临时 plist 写入/失败清理仍违反 H1。 |
| P1.1 生命周期 | ⚠️ | owner API/CLI、SQLite 事务审计、公开响应去 hash、rotate/revoke 会话失效已实现，[store.ts:481](../../src/store.ts#L481)、[gateway.ts:528](../../src/gateway.ts#L528)、[cli.ts:115](../../src/cli.ts#L115)。专项测试存在于 [gateway.test.ts:1587](../../tests/gateway.test.ts#L1587)，动态未验证。 |
| P1.2 owner-controlled target | ⚠️ | 静态闭环成立：DB target 迁移与约束在 [store.ts:231](../../src/store.ts#L231)，owner target allowlist 在 [gateway.ts:468](../../src/gateway.ts#L468)，客户端自报 target 被拒；sync/broadcast 读取 DB target。两 Mac/Web 测试在 [gateway.test.ts:1931](../../tests/gateway.test.ts#L1931)。Tab5 命令现已带必填 `--target web-surface`，[firmware README:126](../../firmware/tab5/README.md#L126)，与 CLI [cli.ts:81](../../src/cli.ts#L81) 一致。仅因测试未运行标 ⚠️。 |
| P1.3 多设备证据 | ⚠️ | 模板、机器摘要、物理 pass 强制降 warning、敏感字段/地址/路径拒绝均存在，[device-evidence.mjs:7](../../scripts/device-evidence.mjs#L7)、[device-evidence.mjs:268](../../scripts/device-evidence.mjs#L268)。测试未实际运行。 |
| P2 固件 manifest | ❌ | 三阶段生成器、声明、script、测试、README、evidence 和三套实际 manifest 均存在，字段/哈希也独立一致；但生成器失败清理仍有 H1 竞态，且 ESP-IDF 三次 build 与 P2 Vitest 本会话无法重跑。 |

没有发现计划外功能扩张；真实设备和系统激活仍是计划第 6 节的 owner 协作项，不构成本次代码 REJECT 的理由。

## Findings

### High — H3：Gateway post-commit 初始化失败仍会改变 legacy DB

Store 在 [store.ts:176](../../src/store.ts#L176) 切换 WAL，并在 [store.ts:179](../../src/store.ts#L179) 至 193 执行、提交迁移。Store 内部失败时能够回滚迁移并恢复原 journal mode，这是正确的。

但 Gateway 初始化顺序为：

1. `new Store()` 成功返回并已经提交；
2. 才执行 `afterStore`；
3. 再创建 EventJournal、reconcile 和 services。

见 [gateway.ts:177](../../src/gateway.ts#L177)。其中任一步失败后，[gateway.ts:236](../../src/gateway.ts#L236) 只会 close Store 并调用 tracker rollback。既有 DB 不属于 tracker 创建的路径，因此 legacy schema 迁移和 `DELETE→WAL` 会保留。

现有 afterStore 测试 [gateway.test.ts:1457](../../tests/gateway.test.ts#L1457) 先通过 `new Store(databasePath)` 建成当前 schema/WAL，再拍快照，不能覆盖“legacy DELETE DB 被迁移后，下游失败”的情形。

这直接违反本次要求的“初始化任一点失败”和“不得因 post-commit 后续失败改变既有状态”。

### High — H1：两处生产私有临时文件仍按 pathname 删除

通用 private-fs 和最近复审指出的测试清理边界已经修好：

```text
rg -n -U 'readdirSync\(tmpdir\(\)\)|...' tests src scripts
exit 1
```

`tests/ops.test.ts` 现在通过 hook 记录本测试拥有的精确路径，再逐条删除，[ops.test.ts:904](../../tests/ops.test.ts#L904)；preflight 的 afterEach 也只清理本测试数组中的精确路径，[preflight.test.ts:206](../../tests/preflight.test.ts#L206)。

但生产仍有两处遗漏：

- launchd 在 [launchd.mjs:97](../../scripts/launchd.mjs#L97) 使用可预测的 `.tmp-<pid>` 路径，`writeFileSync` 也不是 exclusive/no-follow；失败时第 104 行无条件 `rmSync(path)`。
- firmware manifest 虽以 `"wx"` 和 0600 创建随机临时文件，但 [firmware-manifest.mjs:397](../../scripts/firmware-manifest.mjs#L397) 至 425 在失败时仍无条件 `unlinkSync(temporary)`。

并发进程可以在异常与删除之间移走 owned temp，再把外部文件放到同一路径；catch 随后删除外部替换。launchd 的确定性路径还允许在写入前预置 symlink/文件。

### Medium — M2：source fd close 异常会覆盖原业务/cleanup 错误

`copyRegularFileNoFollow()` 已正确把操作错误与 destination close、identity 缺失、`changed/absent/retained`、hook 异常组合为 AggregateError，[private-fs.ts:1108](../../src/private-fs.ts#L1108) 至 1148。

但抛出该 AggregateError 后仍会进入：

```ts
finally {
  if (destFd !== null) closeSync(destFd);
  closeSync(srcFd);
}
```

见 [private-fs.ts:1151](../../src/private-fs.ts#L1151)。如果 source close 抛错，JavaScript 的 `finally` 异常会覆盖 catch 中已构造的 AggregateError，原业务错误及前序 cleanup 报告全部丢失。目前 options 也没有 source-close 注入 seam，专项测试没有覆盖此路径。

## P2 独立固件核验

没有采用 manifest 自报值作为最终依据。我分别读取二进制和 lock，并使用独立 `stat`、SHA-256 计算与 manifest 比较：

| 阶段 | target | 实际 bytes | 实际 binary SHA-256 | 实际 lock SHA-256 |
|---|---|---:|---|---|
| P4 Stage 1 | `esp32p4` | 933680 | `206e0e2424bb7253540a8ce91a3b4377c682e873de64f91e94a21a069fe6123a` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |
| P4 Stage 2 | `esp32p4` | 1412496 | `eb49d2a156185822034bccf77920e409e375417dd43ef793d82068172503093d` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |
| C6 | `esp32c6` | 1116688 | `583f0ccabe4121b0dc19738372b7b9b264569a4c62cb09441c79770e4b0859be` | `f62d51e220dd158e84d7ed0211af71fcc69f97e139453708a0a2b5d11c5b8e61` |

独立比较脚本原始结尾：

```text
{"stage":"p4-stage1","match":true,...,"mode":384}
{"stage":"p4-stage2","match":true,...,"mode":384}
{"stage":"c6","match":true,...,"mode":384}
all_match=true
```

`mode=384` 即八进制 `0600`。三个 manifest 都记录：

```text
commit=7ab4349e538870bae1c116e9d782e125fff55b2d
dirty=true
ESP-IDF=5.5.5
```

实际 `project_description.json` 和 `config/sdkconfig.json` 也分别确认了：

- Stage 1：`esp32p4`、minimal；
- Stage 2：`esp32p4`、full；
- C6：`esp32c6`、coprocessor；
- 三者 `IDF_INIT_VERSION=5.5.5`；
- P4/C6 target、SDIO、RPC、Wi-Fi、BT 状态与 manifest 摘要一致。

三个实际 manifest 的独立递归敏感扫描均返回：

```text
hits:[]
```

对生产 scanner 直接输入 `http/https/ws/wss/file` URL、绝对路径、非 loopback IPv4、`.ts.net`、嵌套敏感 key，全部得到：

```text
evidence 含敏感值
evidence 含敏感字段
```

三个 `--evidence` 命令均 exit 0；额外核验 Stage 1 manifest 在 evidence 调用前后 mtime/ctime/size/SHA 完全相同，证明该模式没有写文件。包含绝对路径 sentinel 的失败调用 exit 1，输出仅为：

```json
{"error":"build directory 不存在"}
{"error":"无效参数: --stage"}
```

没有回显输入路径。

[tab5-evidence.md:41](../../docs/review/tab5-evidence.md#L41) 现已明确区分 2026-08-30 当前 manifest 与下方历史点时 SHA；表中当前三个 SHA 与本次独立结果一致。

限制：`idf.py` 当前不在 PATH，本会话也不能在只读沙箱重建 build 目录，所以不能声称三条 ESP-IDF build 命令在本会话 exit 0。

## 本次门禁

成功门禁：

```text
env -u FORCE_COLOR CI=true pnpm lint
exit 0
$ eslint .

env -u FORCE_COLOR CI=true pnpm typecheck
exit 0
$ tsc --noEmit

env -u FORCE_COLOR CI=true pnpm exec tsc -p tsconfig.build.json --noEmit
exit 0

git diff --check --no-ext-diff
git diff --cached --check --no-ext-diff
worktree_diff_check=0 cached_diff_check=0

node --check scripts/firmware-manifest.mjs
node --check scripts/device-evidence.mjs
node --check scripts/launchd.mjs
node --check web/device-id.js
node --check web/app.js
全部 exit 0
```

聚焦测试第一次在配置加载前失败：

```text
failed to load config
Error: EPERM: operation not permitted, open
node_modules/.vite-temp/vitest.config.ts.timestamp-....mjs
exit 1
```

改用 runner/no-cache 后仍在测试收集前被沙箱阻止：

```text
RUN v4.1.11
Test Files 5 failed (5)
Tests no tests
Error: EPERM: operation not permitted, mkdir '/var/.../ssr'
exit 1
```

因此本次实际执行测试数为 0，不能把它解释为测试通过或代码测试失败。未运行完整 `pnpm gate`、Chromium、E2E、会写 `dist/` 的 build，以及三次 ESP-IDF build。

## 最小修复清单

1. 将 legacy DB 的保护边界扩展到完整 Gateway persistence 初始化：任何 `afterStore`、EventJournal 或 reconcile 失败，都恢复原 schema/data/journal mode/WAL/SHM；补“legacy DELETE DB + afterStore 失败”确定性测试。
2. launchd temp 改用 `O_CREAT|O_EXCL|O_NOFOLLOW`、同 fd 写入/fchmod/fsync；manifest 同样在 rename 前完成所有 fd 级校验。失败后保留 owned temp 并显式报告，不再按 pathname `rmSync/unlinkSync`。
3. 重构 copy close 流程，分别捕获 destination/source close 错误，始终保留原错误为 `AggregateError.errors[0]` 和 `cause`；增加 source close 注入测试。
4. 在可写但完全隔离、不加载真实配置的环境重跑聚焦五文件、`pnpm test:browser`、E2E、build、完整 `pnpm gate` 和三套 ESP-IDF build/manifest 对账；这些全绿前不要进入系统激活。