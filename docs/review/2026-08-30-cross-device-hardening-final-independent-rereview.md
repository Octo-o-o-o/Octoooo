# feat/tab5-firmware dirty working tree 独立只读验收报告

> **最终裁决：REJECT**
>
> 当前存在 1 个明确的 **P1 代码红灯：H3**。`Store` 构造失败仍会永久改变既有数据库的 `journal_mode`，不满足原子语义。该结论直接来自当前代码与当前测试断言，不依赖旧报告或未能运行的动态测试。

## 1. 身份与范围

- 仓库：`<repo-root>`
- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- 本地 `main` / merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- HEAD 比本地 `main` 领先 4 个提交；`git remote -v` 无输出。
- 暂存区为空。
- 当前 dirty 状态：

```text
tracked_dirty=32
untracked=35
staged_entries=0
```

- tracked diff stat：

```text
32 files changed, 3055 insertions(+), 524 deletions(-)
```

已完整读取：

- [实施计划](../../docs/09-cross-device-hardening-IMPL-PROMPT.md#L1) 全部 184 行。
- [上一轮 atomic rereview](../../docs/review/2026-08-29-cross-device-hardening-p0-atomic-rereview.md#L1) 全部 92 行；其结论仅作为待核问题，未直接继承。
- 32 个 tracked 文件的完整 diff，包括 `src/store.ts`、`src/gateway.ts`、`src/activity-service.ts`、全部现有 tracked 测试、CLI/脚本、Web 和配置改动。
- 23 个相关 untracked 源码/测试：`scripts/{endpoint,redact-paths}.{mjs,d.mts}`、`scripts/launchd.d.mts`，`src/{backup,client-error,endpoint,local-env,preflight,private-fs,redact,runtime-env}.ts`、`src/test-support/browser-diagnostics.ts`，6 个 untracked 测试、`vitest.browser.config.ts`、`web/device-id.{js,d.ts}`。

未读取真实 `.env` 或 secret，未启动/修改 launchd、Tailscale、Gateway 或生产服务，未修改文件、commit 或 push。报告因只读约束仅在本回复中输出，未写入仓库。

## 2. H1–M2 验收台账

按 `impl-review` 证据口径，✅ 需要当前代码与本会话实际动态测试共同支撑；因 Vitest 未能进入测试收集，静态闭环项标为 ⚠️。

| 项目 | 状态 | 当前结论 |
|---|---:|---|
| H1 identity-check-to-unlink | ⚠️ | 原 check→unlink 漏洞已从代码移除；失败文件只隔离到 recovery，不再 unlink。确定性测试已补，但本会话未运行。仍有 check→rename 的 P2 竞态。 |
| H2 exclusive writer reopen/O_TRUNC | ⚠️ | 源码无 `O_TRUNC`，exclusive 创建所得 fd 直接完成全部写入和 fsync；回归测试存在但未运行。 |
| H3 Store 构造失败原子语义 | ❌ | `journal_mode=WAL` 在迁移事务之前永久写入，构造失败不恢复；当前测试甚至明确期望失败后仍为 WAL。P1 红灯。 |
| M1 runtime env / env:init | ⚠️ | runtime env 已采用同一 fd 校验和读取；`env:init` 会 capture、复核后再 exclusive publish，原丢更新窗口已闭合。测试存在但未运行。 |
| M2 copy cleanup reporting | ⚠️ | `changed`、`absent` 会带结果聚合；identity 缺失也会提升为 cleanup error。缺少 absent/identity-missing 的确定性测试，identity-missing 文案也未说明具体原因。 |

## 3. Findings

### P1 — H3：构造失败仍永久改变既有 DB

当前构造顺序是：

1. 打开既有数据库；
2. 在 [src/store.ts:116](../../src/store.ts#L116) 执行持久化的 `PRAGMA journal_mode = WAL`；
3. 到 [src/store.ts:119](../../src/store.ts#L119) 才开始迁移事务；
4. `afterMigrate`、sidecar 校验等失败时，[src/store.ts:134](../../src/store.ts#L134) 的 catch 只关闭连接，不恢复原 journal mode。

因此，一个原本使用 `DELETE` journal mode 的合法既有 DB，在 `afterMigrate` 抛错后虽然 schema/data 会回滚，数据库仍被永久切换为 WAL。

现有回归测试直接证实并接受了这一变化：

- 测试标题声称“保持既有 legacy DB 不变”，见 [tests/gateway.test.ts:996](../../tests/gateway.test.ts#L996)。
- 注入 `afterMigrate` 异常见 [tests/gateway.test.ts:1029](../../tests/gateway.test.ts#L1029)。
- 失败后却明确断言 `journal_mode === "wal"`，见 [tests/gateway.test.ts:1050](../../tests/gateway.test.ts#L1050)。

这不是测试证据不足，而是当前实现和测试共同确认的持久状态变化，故定为 **P1**。

附带覆盖缺口：`Gateway.initializePersistence()` 在 [src/gateway.ts:177](../../src/gateway.ts#L177) 完成 `Store` 后，`afterStore` 或 [EventJournal 构造](../../src/gateway.ts#L181) 仍可失败。现有 afterStore 测试先用 `new Store()` 建成当前 schema，见 [tests/gateway.test.ts:1237](../../tests/gateway.test.ts#L1237)，未覆盖“legacy DB 被迁移后，下游初始化失败”。若原子边界要求覆盖整个 persistence 初始化，该路径也需处理。

### P2 — H1：删除竞态关闭，但 check→rename 仍会移动外部替换文件

当前 cleanup：

- 在 [src/private-fs.ts:87](../../src/private-fs.ts#L87) 读取路径身份；
- [src/private-fs.ts:93](../../src/private-fs.ts#L93) 比对；
- [src/private-fs.ts:101](../../src/private-fs.ts#L101) rename 到随机 recovery；
- capture 前后再次校验身份，最终只返回 `"quarantined"`，见 [src/private-fs.ts:131](../../src/private-fs.ts#L131)。

针对相关文件的静态搜索结果：

```text
NO_MATCH: O_TRUNC|unlinkSync
```

原 H1 的“检查后替换 recovery、随后 unlink 外部文件”已经真正消失。新增测试也确定性替换了 capture 路径并验证外部文件存活，见 [tests/private-fs.test.ts:1307](../../tests/private-fs.test.ts#L1307)。

但第 93 行身份检查与第 101 行 rename 仍不是原子操作。并发进程可在两者之间替换原路径，此时外部替换文件会被移动到 recovery；数据仍保留，但原路径被移走。该问题不再是 H1 的删除漏洞，按当前影响定为 P2 availability/fail-closed 完整性问题。

### P2 — M2：代码已报告 cleanup failure，但分支回归不完整

`copyRegularFileNoFollow()` 当前行为：

- identity 无法获得时，显式加入 cleanup error，见 [src/private-fs.ts:1066](../../src/private-fs.ts#L1066)。
- identity 存在时，不论返回 `changed`、`absent`、`indeterminate` 或 `quarantined`，都会把具体结果加入错误，见 [src/private-fs.ts:1070](../../src/private-fs.ts#L1070) 和 [src/private-fs.ts:1080](../../src/private-fs.ts#L1080)。
- 原始操作错误与 cleanup error 被放入 `AggregateError`，见 [src/private-fs.ts:1089](../../src/private-fs.ts#L1089)。

`changed` 分支已有确定性测试，见 [tests/private-fs.test.ts:1241](../../tests/private-fs.test.ts#L1241)，但它只断言聚合错误数量和顶层消息，没有断言嵌套错误确实包含 `changed`。

完整读取和定向搜索没有发现：

- cleanup 返回 `absent` 的确定性测试；
- destination 已创建但首次 `fstatSync` 失败、identity 仍为 null 的确定性测试；
- identity-missing 错误原因的明确诊断文本。

因此 M2 的代码路径已不再静默，但回归闭环尚不完整。

## 4. H2 与 M1 静态闭环证据

### H2

exclusive writer 在 [src/private-fs.ts:935](../../src/private-fs.ts#L935) 仅打开一次目标，随后在 [src/private-fs.ts:952](../../src/private-fs.ts#L952) 使用同一 fd 写入，在 [src/private-fs.ts:956](../../src/private-fs.ts#L956) fsync。copy 路径同样从 [src/private-fs.ts:1038](../../src/private-fs.ts#L1038) 的 exclusive fd 直接写到 [src/private-fs.ts:1053](../../src/private-fs.ts#L1053)。

对应测试逐次比较 fd inode 与路径 inode并强制短写，见 [tests/private-fs.test.ts:1375](../../tests/private-fs.test.ts#L1375)。

未发现 reopen 或 `O_TRUNC`。

### M1

runtime env：

- [src/runtime-env.ts:36](../../src/runtime-env.ts#L36) 的路径预检后，实际读取调用安全 fd reader。
- [src/private-fs.ts:865](../../src/private-fs.ts#L865) 用 `O_NOFOLLOW` 打开；
- 同一 fd 在读取前后 `fstatSync`，并比较 inode、mode、link、size、mtime、ctime 和内容长度，见 [src/private-fs.ts:868](../../src/private-fs.ts#L868)。
- 0644 路径替换测试见 [tests/private-fs.test.ts:1699](../../tests/private-fs.test.ts#L1699)。

`env:init`：

- 先比较原 snapshot，见 [src/local-env.ts:301](../../src/local-env.ts#L301)；
- rename 后重新读取 capture 并与预期比较，见 [src/local-env.ts:317](../../src/local-env.ts#L317)；
- 不一致时仅在目标仍 absent 时 exclusive 恢复最新内容，见 [src/local-env.ts:322](../../src/local-env.ts#L322)；
- 成功发布也使用 exclusive create，见 [src/local-env.ts:344](../../src/local-env.ts#L344)。

原“snapshot compare 后、最终 rename 前”的确定性测试已补在 [tests/preflight.test.ts:1585](../../tests/preflight.test.ts#L1585)，断言 owner 更新仍位于 `.env` 且 recovery 被保留。

## 5. 计划红线检查

当前 dirty 改动中未发现以下红线回归：

- HTTP/WS reply 仍只进入 `test-inbox`，见 [src/gateway.ts:542](../../src/gateway.ts#L542)、[src/gateway.ts:658](../../src/gateway.ts#L658)；事件仍为 `sideEffectAllowed: false`，见 [src/activity-service.ts:182](../../src/activity-service.ts#L182)。
- reply 仅写 `test_inbox` 表，见 [src/store.ts:428](../../src/store.ts#L428)。
- pairing 客户端消息只接受 `type/device_id/label`，不能自报 target，见 [src/gateway.ts:731](../../src/gateway.ts#L731)。此处只判断红线，没有重新评价 P1.2 是否完整实现。
- DB 插入字段为 `token_hash`，见 [src/store.ts:282](../../src/store.ts#L282)；批准前先 hash，见 [src/gateway.ts:474](../../src/gateway.ts#L474)。
- Web 动态内容继续使用 `textContent`/`replaceChildren`，见 [web/app.js:37](../../web/app.js#L37)、[web/app.js:65](../../web/app.js#L65)。
- device ID fallback 使用 12 字节、即 96 bit 随机数，见 [web/device-id.js:19](../../web/device-id.js#L19)。
- 本轮相关 dirty diff 未触及固件 manifest 源码；没有执行任何固件、launchd、Tailscale 或真实服务操作。

## 6. 本会话门禁与原始输出

以下安全静态门禁均为本会话真实执行：

```text
$ node_modules/.bin/tsc --noEmit -p tsconfig.json --pretty false
exit 0；stdout/stderr 为空

$ node_modules/.bin/eslint . --no-cache
exit 0；stdout/stderr 为空

$ git diff --check --no-ext-diff
exit 0；stdout/stderr 为空

$ node --check scripts/endpoint.mjs &&
  node --check scripts/redact-paths.mjs &&
  node --check scripts/launchd.mjs &&
  node --check web/device-id.js &&
  node --check web/app.js
exit 0；stdout/stderr 为空
```

定向 Vitest 的实际命令：

```text
$ node_modules/.bin/vitest run \
    tests/private-fs.test.ts tests/preflight.test.ts tests/gateway.test.ts \
    --configLoader runner --no-cache --reporter=verbose \
    -t 'capture 路径被替换|exclusive 创建得到的同一个 fd|afterMigrate 失败|检查后 rename 前|changed 清理结果|校验后读取前'
```

原始输出摘录：

```text
RUN  v4.1.11 <repo-root>

FAIL  tests/gateway.test.ts
FAIL  tests/preflight.test.ts
FAIL  tests/private-fs.test.ts
Error: EPERM: operation not permitted, mkdir
'/var/folders/.../T/W3ZsJJZfxDtDSFZcGU9oY/ssr'

Test Files  3 failed (3)
Tests  no tests
Duration  200ms (transform 0ms, setup 0ms, import 0ms, tests 0ms)
```

这是只读沙箱在测试收集前阻止 Vitest 创建临时 SSR 目录，不能解释为实现测试失败，也不能算测试通过。默认 config loader 的第一次尝试同样因无法创建 `node_modules/.vite-temp/...mjs` 而失败。

因此本会话明确未运行：

- 任何实际 Vitest test body；
- `pnpm test`、`pnpm test:browser`、`pnpm e2e`、`pnpm build`、`pnpm gate`；
- `preflight`，以避免解析真实 `.env`、端口或生产数据库；
- 任何浏览器、服务或系统集成门禁。

最终重新执行 `git status --short` 后仍为 32 tracked dirty、35 untracked、0 staged；测试尝试未改变工作树。

## 7. 修复清单

1. **必须修复 H3：**
   - 明确定义失败时需恢复的状态至少包括原 `journal_mode`、schema/data/version、sidecar 和目录构成。
   - 任何发生在构造返回前的异常都必须恢复原 journal mode；恢复失败需与原始错误聚合报告。
   - 将测试初始 mode 明确设为 `delete`，删除当前失败后 `expect(...).toBe("wal")` 的断言，改为与构造前完全一致。
   - 增加 legacy DB + `afterStore`/EventJournal 下游失败测试，若原子边界包含整个 persistence 初始化。

2. **补强 H1：**
   - 增加“身份检查后、rename 前替换原路径”的确定性 seam/test。
   - 最稳妥的设计是先在随机私有路径完成写入，再发布，避免失败清理时对共享目标路径做 compare-then-rename；否则需明确记录接受的 recovery/路径迁移语义。

3. **补齐 M2：**
   - 分别覆盖 `changed`、`absent`、首次 `fstatSync` 失败导致 identity 缺失。
   - 断言 `AggregateError.errors` 中同时保留原始写错误和具体 cleanup 原因。
   - identity 缺失消息应明确说明“无法确认已创建目标身份”，而不只是泛化的“清理失败”。

4. 在可写、隔离且不加载真实配置的环境重新运行聚焦测试及完整 `pnpm gate`，记录本次 dirty bytes 对应的真实输出。

# 最终裁决：REJECT

H1、H2、M1 的核心修复在当前源码中已静态闭环，M2 已停止静默降级但测试覆盖不完整；然而 **H3 仍有确定的 P1 持久状态原子性红灯**。因此不满足“全部 H1/H2/H3/M1/M2 均无 P0/P1 代码红灯才可 ACCEPT”的条件。