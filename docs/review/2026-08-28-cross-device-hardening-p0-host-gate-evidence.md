# P0 主机门禁证据

> 证据日期：2026-08-28
> 分支：`feat/tab5-firmware`
> HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
> 说明：本文件只记录主机普通执行环境的真实命令结果，供只读独立评审对照；不包含实施方自述、
> secret、真实 IP、tailnet 域名或绝对本机路径。

## 首轮 P0 主机门禁

命令：

```sh
CI=true pnpm gate
```

退出码：`0`。

原始结果摘要：

```text
Test Files  10 passed (10)
Tests       57 passed (57)

Test Files  1 passed (1)
Tests       2 passed (2)

{"status":"passed","chain":"source -> gateway -> two websocket surfaces -> test-inbox","visible_within_ms":6,"read_convergence_within_ms":1,"offline_reconnect_converged":true,"reply_side_effect_allowed":false}

tsc -p tsconfig.build.json
exit_code=0
```

Chromium smoke 由 `tests/browser.test.ts` 启动真实 Playwright Chromium 并加载产品 URL，不是 raw
WebSocket client。

## 首轮 readback 返工后的主机门禁

命令：

```sh
CI=true pnpm gate
```

退出码：`0`。

原始结果摘要：

```text
Test Files  10 passed (10)
Tests       68 passed (68)

Test Files  1 passed (1)
Tests       2 passed (2)

{"status":"passed","chain":"source -> gateway -> two websocket surfaces -> test-inbox","visible_within_ms":6,"read_convergence_within_ms":1,"offline_reconnect_converged":true,"reply_side_effect_allowed":false}

tsc -p tsconfig.build.json
exit_code=0
```

## 最终缺陷修补后的稳定性与完整门禁

先连续执行三次真实 Chromium smoke：

```sh
CI=true pnpm test:browser
CI=true pnpm test:browser
CI=true pnpm test:browser
```

三次退出码均为 `0`；每次均为：

```text
Test Files  1 passed (1)
Tests       2 passed (2)
```

随后执行：

```sh
CI=true pnpm gate
```

退出码：`0`。原始结果摘要：

```text
eslint .
tsc --noEmit

Test Files  10 passed (10)
Tests       82 passed (82)

Test Files  1 passed (1)
Tests       2 passed (2)

{"status":"passed","chain":"source -> gateway -> two websocket surfaces -> test-inbox","visible_within_ms":5,"read_convergence_within_ms":1,"offline_reconnect_converged":true,"reply_side_effect_allowed":false}

tsc -p tsconfig.build.json
exit_code=0
```

门禁后另行核验：`git diff --check` 退出码为 `0`；仓库根目录没有遗留 `.env.p0*`；真实 `.env`
仍为 mode `0600`、size `455`，且 inode 与 mtime 均与修补前相同。当前进程环境中也没有继承
`OCTO_*` 变量。

## M1/M2/L1/L2 清洁重做后的主机门禁

先执行聚焦回归：

```sh
CI=true pnpm exec vitest run tests/endpoint.test.ts tests/preflight.test.ts tests/ops.test.ts tests/cli.test.ts
```

退出码：`0`；结果为 `4 passed / 51 tests passed`。

随后连续执行三次真实 Chromium smoke：

```sh
CI=true pnpm test:browser
CI=true pnpm test:browser
CI=true pnpm test:browser
```

三次退出码均为 `0`；每次均为 `1 passed / 2 tests passed`。

最后执行：

```sh
CI=true pnpm gate
```

退出码：`0`。原始结果摘要：

```text
eslint .
tsc --noEmit

Test Files  11 passed (11)
Tests       92 passed (92)

Test Files  1 passed (1)
Tests       2 passed (2)

{"status":"passed","chain":"source -> gateway -> two websocket surfaces -> test-inbox","visible_within_ms":6,"read_convergence_within_ms":1,"offline_reconnect_converged":true,"reply_side_effect_allowed":false}

tsc -p tsconfig.build.json
```

门禁后另行核验：`git diff --check` 退出码为 `0`；仓库根目录没有遗留 `.env.p0*`；真实 `.env`
仍为 mode `0600`、size `455`、inode `689279924`、mtime seconds `1787904746`，与本轮施工前一致。

主机补充反例发现：`OCTO_HOST=127.0.0.1` 与不带显式端口的
`OCTO_URL=http://127.0.0.1` 仍被 endpoint resolver 接受为 port 80，而 `loadConfig()` 会让 Gateway
监听默认 port 8787。该项不被上述门禁覆盖，交由本轮零上下文复审核定；在关闭前不得据门禁绿灯宣告
P0 完成。

## 清洁复审第一次返工后的主机门禁

独立复审报告
`docs/review/2026-08-28-cross-device-hardening-p0-clean-rereview.md` 的 2 Medium / 2 Low 返工后，先执行：

```sh
CI=true pnpm exec vitest run tests/preflight.test.ts tests/endpoint.test.ts tests/ops.test.ts tests/cli.test.ts tests/gateway.test.ts
```

退出码：`0`；结果为 `5 passed / 60 tests passed`。

主机专项探针随后确认：

- 在进程 umask `022` 下新建并启动隔离 Gateway，HTTP 投递返回 201；data/log 目录 mode 均为 700，
  SQLite 主文件、WAL、SHM 与 JSONL mode 均为 600；
- 完全缺省、host-only、port-only、匹配的 URL-only 均解析到 `127.0.0.1:8787`，并与
  `loadConfig()` 一致；host + 默认 HTTP 80 URL 与外部 URL-only 均由 resolver 和 `loadConfig()`
  同时拒绝；
- backup 使用带空格的伪绝对路径失败时只输出 `SQLite 文件不存在：[path]`，不再包含伪路径。

连续三次执行：

```sh
CI=true pnpm test:browser
```

三次退出码均为 `0`；每次均为 `1 passed / 2 tests passed`。

最后执行：

```sh
CI=true pnpm gate
```

退出码：`0`。原始结果摘要：

```text
eslint .
tsc --noEmit

Test Files  11 passed (11)
Tests       100 passed (100)

Test Files  1 passed (1)
Tests       2 passed (2)

{"status":"passed","chain":"source -> gateway -> two websocket surfaces -> test-inbox","visible_within_ms":5,"read_convergence_within_ms":1,"offline_reconnect_converged":true,"reply_side_effect_allowed":false}

tsc -p tsconfig.build.json
```

门禁后 `git diff --check` 退出码为 `0`，无 `.env.p0*` 遗留。真实 `.env` 仍为 mode `0600`、
size `455`、inode `689279924`、mtime seconds `1787904746`，与返工前一致。

## P0-A canonical endpoint / callback / ntfy 独立复核

2026-08-29 在同一实施会话第一次返工后，主机复核先确认两条原始反例已经关闭：

- `::ffff:0.0.0.0`、`::ffff:0:0` 及展开、大小写、方括号等价形式统一 canonical 为 `::`；
  未设置严格值 `OCTO_ALLOW_REMOTE=true` 时在进入 `listen` 前拒绝，授权后的 Gateway 实际地址为
  `::`；`::ffff:127.0.0.1` 不被误判为 wildcard；
- 任一 `OCTO_NTFY_TOPIC/SERVER/TOKEN` 键只要存在就进入 ntfy 完整校验；合法 topic 与 callback
  已给定时，显式空或纯空白 server/token 分别被对应校验拒绝；server 键缺失才使用官方默认地址，
  token 键缺失仍允许匿名配置。

随后独立执行：

```sh
CI=true pnpm exec vitest run tests/endpoint.test.ts tests/adapters.test.ts tests/preflight.test.ts tests/ops.test.ts tests/gateway.test.ts tests/cli.test.ts --reporter=dot
CI=true pnpm lint
CI=true pnpm typecheck
git diff --check 876c08db220f24838f4bfac42b880b9b7fcb7d05
```

四条命令退出码均为 `0`；Vitest 结果为 `6 passed / 71 tests passed`。门禁后仓库根目录无
`.env.p0*` 或 env-init 临时文件遗留；真实 `.env` 仍为 mode `0600`、size `455`、inode
`689279924`、mtime seconds `1787904746`、link count `1`，与本轮施工前一致。

本节只验收 P0-A；P0-B 持久化路径安全与 P0-C 错误出口仍需分别实施和复审。

## P0-B persistent path / symlink / hardlink / permissions 独立复核

2026-08-29 对 P0-B 第一版做主机对抗检查时，确认了四类缺口：preflight 漏检
`-journal`、Gateway 晚失败会留下部分 DB/JSONL、单次 `writeSync` 未处理短写，以及测试矩阵只抽样
部分 SQLite sidecar。按一次红灯规则退回原 Grok 实施会话返工后，主机重新独立执行：

```sh
CI=true pnpm exec vitest run tests/private-fs.test.ts tests/preflight.test.ts tests/core.test.ts tests/gateway.test.ts tests/ops.test.ts tests/routing.test.ts tests/cli.test.ts tests/endpoint.test.ts tests/adapters.test.ts tests/convergence.test.ts tests/contracts.test.ts
CI=true pnpm lint
CI=true pnpm typecheck
git diff --check 876c08db220f24838f4bfac42b880b9b7fcb7d05
```

四条命令退出码均为 `0`；Vitest 结果为 `11 passed / 202 tests passed`。随后以仓库已安装的
`tsx` 直接运行独立主机探针，原始摘要为：

```text
journal_mode=rejected permissions=failed
journal_hardlink=rejected permissions=failed
provider_symlink=rejected artifacts=zero
bare_0755_parent=rejected artifacts=zero
runtime_collision=rejected artifacts=zero
unicode_append=roundtrip bytes=10241
host_probes=passed count=6
```

由此确认：SQLite 主文件及 `-wal/-shm/-journal`、JSONL、provider、env 的文件类型与碰撞检查不再
抽样；可写文件要求 exact `0600` 且 link count 为 `1`；provider 只要求安全普通可读文件且不被
静默改 mode；Gateway 在创建 Store/EventJournal 前完成路径、provider 类型及清单 contract 的只读
校验；JSONL 使用 UTF-8 `Buffer` 偏移循环处理短写。

探针前后真实 `.env` 均为 mode `0600`、size `455`、inode `689279924`、mtime seconds
`1787904746`、link count `1`。本节只验收 P0-B；P0-C 错误出口仍需单独实施和复审。

## P0-C path redaction / WebSocket / browser failure exits 独立复核

2026-08-29 对 P0-C 第一版做宿主对抗检查时，确认两条真实反例：普通 `Error` 只要消息含“不存在”
就会被旧关键词分类原样回传，以及 24–39 字符 callback secret 不会被 40+ credential 正则遮盖。
同时发现 browser diagnostics 复制了第二份 credential 正则。按一次红灯规则退回原 Grok 会话后，
实现改为 typed `ClientError`，所有未知 `Error` 不再按文本分类；exact secret、地址、路径和 stack
统一由 `scripts/redact-paths.mjs` 这一份 SoT 处理。

主机重新运行原始反例，结果为：

```text
unknown_keyword_error_fixed=true
unknown_keyword_error_leaked_path=false
callback_secret_log_leak=false
internal_log_path_leak=false
```

随后独立执行：

```sh
CI=true pnpm exec vitest run tests/preflight.test.ts tests/gateway.test.ts tests/ops.test.ts tests/browser-diagnostics.test.ts
CI=true pnpm test:browser
CI=true pnpm lint
CI=true pnpm typecheck
git diff --check 876c08db220f24838f4bfac42b880b9b7fcb7d05
```

五条命令退出码均为 `0`；聚焦 Vitest 为 `4 passed / 61 tests passed`，真实 Playwright Chromium
为 `1 passed / 2 tests passed`。覆盖内容包括 Windows extended/Unicode/mixed UNC 与普通标签负例、
HTTP/WS typed client error 保留、含旧关键词的未知 I/O 错误固定为“网关内部错误”、短 callback/ntfy
凭据的 warning/stderr 精确脱敏，以及 Chromium launch/main/fallback/cleanup 的构造后 Error、stack 和
页面诊断脱敏；browser happy path 的 pairing、visible、reply、read、reload、offline reconnect 与
fallback 仍通过。

门禁及探针后真实 `.env` 仍为 mode `0600`、size `455`、inode `689279924`、mtime seconds
`1787904746`、link count `1`。P0-A、P0-B、P0-C 的分段宿主复核至此完成；P0 是否整体 ACCEPT
仍以接下来的完整 `pnpm gate` 和零上下文 Codex readback 为准。

## P0 精确回滚竞态返工后的完整宿主门禁

2026-08-29，针对完整 P0 readback 后续发现的 Gateway 启动回滚竞态与文件拷贝异常返回值，新增了
创建身份 tracker、同路径 inode 替换保护、非空目录保护和对应回归用例。宿主先执行：

```sh
CI=true pnpm exec vitest run tests/private-fs.test.ts tests/preflight.test.ts tests/core.test.ts tests/gateway.test.ts tests/ops.test.ts tests/routing.test.ts tests/cli.test.ts tests/endpoint.test.ts tests/adapters.test.ts tests/convergence.test.ts tests/contracts.test.ts --reporter=dot
```

退出码为 `0`，结果为 `11 passed / 308 tests passed`。新增反例覆盖：`writeSync` 返回负数、超出请求
长度或小数；拷贝失败时目标路径被外部文件替换；Gateway `afterStore` 阶段数据库或事件日志同路径被
外部文件替换；外部 `0644` 日志触发晚失败；既有有效 SQLite 在晚失败后身份、内容和目录构成不变。

静态与聚焦门禁随后执行：

```sh
CI=true pnpm lint
CI=true pnpm typecheck
CI=true pnpm exec vitest run tests/private-fs.test.ts tests/gateway.test.ts --reporter=dot
git diff --check 876c08db220f24838f4bfac42b880b9b7fcb7d05
```

四条命令退出码均为 `0`；聚焦测试为 `2 passed / 157 tests passed`。

最后执行：

```sh
CI=true pnpm gate
```

退出码为 `0`，真实阶段摘要：

```text
eslint .                                      exit 0
tsc --noEmit                                  exit 0
Node Vitest: 13 files / 320 tests             passed
Playwright Chromium: 1 file / 2 tests         passed
E2E: source -> gateway -> two websocket surfaces -> test-inbox
     visible/read/offline reconnect            passed
tsc -p tsconfig.build.json                    exit 0
```

完整门禁前后真实 `.env` 均为 mode `0600`、size `455`、inode `689279924`、mtime seconds
`1787904746`、link count `1`；仓库根目录没有 `.env.p0*` 或 `.env.tmp-*` 遗留。本节仅记录宿主
命令证据，不替代零上下文 readback。

### CLI runtime env 异常出口返工

零上下文复审使用非普通 `DOTENV_CONFIG_PATH` 运行 CLI 时，发现旧入口会由 Node 打印含绝对路径的
stack。返工后宿主探针结果为：CLI 退出 `1`、stdout `0` 字节、stderr 仅
`环境文件不是普通文件`，且路径/stack 扫描退出 `0`。

随后执行 `CI=true pnpm typecheck`、`CI=true pnpm lint`、CLI/private-fs/Gateway 聚焦测试和
`git diff --check 876c08db220f24838f4bfac42b880b9b7fcb7d05`，四项均退出 `0`；聚焦结果为
`3 passed / 165 tests passed`。最终再次执行 `CI=true pnpm gate`，退出 `0`：Node Vitest
`13 files / 321 tests`、真实 Chromium `1 file / 2 tests`、E2E 与 build 均通过。门禁前后真实
`.env` 的 mode `0600`、size `455`、inode `689279924`、mtime seconds `1787904746`、link count
`1` 完全相同，且没有 `.env.p0*` 或 `.env.tmp-*` 遗留。

## P0 完整宿主门禁

2026-08-29 在三段修复全部完成后执行：

```sh
CI=true pnpm gate
```

退出码为 `0`，真实阶段摘要：

```text
eslint .                                      exit 0
tsc --noEmit                                  exit 0
Node Vitest: 13 files / 218 tests             passed
Playwright Chromium: 1 file / 2 tests         passed
E2E: source -> gateway -> two websocket surfaces -> test-inbox
     visible/read/offline reconnect            passed
tsc -p tsconfig.build.json                    exit 0
```

完整门禁前后真实 `.env` 均为 mode `0600`、size `455`、inode `689279924`、mtime seconds
`1787904746`、link count `1`；仓库根目录没有 `.env.p0*`、`.env.tmp-*` 或 env-init 临时文件遗留。
本节是主机执行证据，不替代零上下文 Codex 对计划与实际代码的 readback 结论。

## P0 原子竞态返工后的完整宿主门禁

2026-08-29，本轮收口 bounded rereview 的 H1/H2/H3/M1/M2：identity-safe cleanup、same-fd exclusive
writer、Store 构造失败 cleanup、runtime env same-fd snapshot、env:init 固定 sibling lock + 提交前
snapshot compare、copy cleanup error aggregation。

env:init 新增两个确定性测试：提交前 owner 并发替换时拒绝覆盖且保留外部更新；固定锁拒绝重入且
外层成功后清理锁。

宿主先执行聚焦独立门禁：

```sh
CI=true pnpm exec eslint tests/preflight.test.ts
CI=true pnpm exec tsc --noEmit
CI=true pnpm exec vitest run tests/preflight.test.ts
```

三条命令退出码均为 `0`；Vitest 结果为 `1 file / 46 tests passed`。

随后执行完整独立门禁：

```sh
CI=true pnpm gate
```

退出码为 `0`，真实阶段摘要：

```text
eslint .                                      exit 0
tsc --noEmit                                  exit 0
Node Vitest: 13 files / 330 tests             passed
Playwright Chromium: 1 file / 2 tests         passed
E2E: source -> gateway -> two websocket surfaces -> test-inbox passed
     visible_within_ms=4
     read_convergence_within_ms=1
     offline_reconnect_converged=true
     reply_side_effect_allowed=false
tsc -p tsconfig.build.json                    exit 0
```

完整门禁前后真实 `.env` 均为 mode `0600`、size `455`、inode `689279924`、mtime seconds
`1787904746`、link count `1`；未读取内容。`git diff --check` 退出码为 `0`；仓库中未发现
`.env.p0*`、`*.octoooo-lock`、`*.tmp-*`、`*.octoooo-cleanup-*` 残留。本节仅记录宿主命令证据，
不替代接下来的零上下文 Codex readback。

## 现场副作用记录

第一轮 Grok 施工曾用未加 `--` 的 `pnpm env:init --env-file ...` 探测 pnpm 参数转发。pnpm 吞掉该
参数后，脚本按默认目标重建了 gitignored `.env`。证据：文件 birth/mtime 为该命令执行时间；Grok
事件流同时记录临时目标未生成。过程中未打印 secret 值。

当前只保留这一事实，不把 `.env` 视为已验收配置。系统激活前必须：

1. 只读取键名验证构成，不输出值；
2. 用修复后的工具在正确 `--` 参数形式下生成/校验目标 profile；
3. 校验 callback、端口、DB/JSONL 和 Tailscale Serve 目标；
4. `pnpm preflight` 与 `/health` 均通过后才使用。
