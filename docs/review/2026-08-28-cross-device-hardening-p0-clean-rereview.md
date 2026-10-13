# 跨设备加固 P0 独立只读验收报告

## 结论

**REJECT**

- Findings：**0 High / 2 Medium / 2 Low**
- P0.1：✅ 完成
- P0.2：✅ 完成
- P0.3：⚠️ 部分完成
- M1：⚠️ 语法反例已关闭，但完整 fail-closed 未闭合
- M2：⚠️ 严格持久端口已完成，端点一致性未完成
- L1：⚠️ 上一轮样例已修，但等价路径及可执行错误出口仍遗漏
- L2：✅ Claude SessionEnd hook 已复用 canonical resolver

指定的 `OCTO_HOST=127.0.0.1`、`OCTO_URL=http://127.0.0.1`、缺 `OCTO_PORT` 反例真实成立：Gateway 使用默认端口 8787，而 CLI、Mac Surface 和 SessionEnd hook 使用 HTTP 默认端口 80。它直接违反 M2 的端点一致性不变量，单独即可阻断 P0。

## 审查坐标

- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- merge-base 后 4 个真实提交：

  - `7ab4349e538870bae1c116e9d782e125fff55b2d docs: 完成 full v1 对账收口`
  - `4b8919511f6c00d98e2009f9cab6849d83dd5bc0 fix: 强制事件关联标识贯穿契约`
  - `9abd41b31eb94990b59f1dd325b57b2f58c56bd5 feat: 完成部署运维与安全 source hook`
  - `e1e7d99e362555560c2fab3ff36eb4d784f7dca8 feat: 实现 Tab5 双阶段固件与配套 C6 构建`

- 相对 merge-base 的 tracked diff：53 files，4093 insertions / 140 deletions。
- 当前工作树：20 个 tracked 修改、23 个 untracked 文件、暂存区为空。
- 审查结束时 `git status --short --branch` 与开始时文件集合一致；本会话未修改仓库。

## Findings

### Medium M1：参数语法已严格化，但最终配置仍不是完整 fail-closed

上一轮明确列出的参数反例已经关闭：

- `parseEnvInitArgs()` 拒绝缺值、未知参数和重复参数，并明确支持 `--name=value`：`src/local-env.ts:499-560`。
- 本会话纯函数探针确认：

```text
--db-path --replace       -> --db-path 缺少参数值
--host --replace          -> --host 缺少参数值
--callback-base --replace -> --callback-base 缺少参数值
--unknown                 -> 未知参数 --unknown
重复 --host               -> 重复参数 --host
--env-file=.env.test      -> 正确解析
```

但已识别参数的最终语义没有在写入前用 canonical 配置规则验证：

- `--host` 只赋值，不验证是否为 `localhost` 或 IP：`src/local-env.ts:471-480`。
- callback base 写入后也没有调用 `loadConfig()` 校验协议：`src/local-env.ts:399-420`。
- 随后生成或轮换 secret，并直接替换目标文件：`src/local-env.ts:422-450`。
- 相同值会被 `loadConfig()` 拒绝：`src/config.ts:38-45`、`src/config.ts:80-88`。

本会话使用内存 `fileOps`、不写磁盘的探针结果：

```json
{
  "invalid_host": {
    "result": "created",
    "host": "example.com",
    "load": "OCTO_HOST 只接受 localhost 或明确 IP，避免意外公网解析"
  },
  "invalid_callback": {
    "result": "created",
    "callback_scheme": "ftp",
    "load": "OCTO_CALLBACK_BASE_URL 必须使用 HTTPS"
  }
}
```

此外，preflight 自身仍使用宽松解析：

- `option()` 只寻找完全相同的 flag，并直接取下一项：`src/preflight.ts:41-44`。
- 未知参数不报错，`--env-file=.env.test` 会被忽略并回退到 `DOTENV_CONFIG_PATH` 或 `.env`：`src/preflight.ts:494-516`。
- `--require-build` 拼写错误也会被静默当作未指定。

影响：

- `env:init --replace` 可先轮换全部 secret、写入不可启动的配置，之后才由 preflight 发现；
- preflight 可能检查错误的 profile 或漏掉 owner 以为已启用的门禁。

最小修复：

1. 在 `replacePrivateFile()` 前，对最终合并后的有效环境执行与 `loadConfig()` 等价的完整验证；
2. 为 preflight 使用严格参数解析，未知、重复、缺值和不支持的 `--name=value` 一律失败；
3. 补非法 host、wildcard host、callback scheme、ntfy 参数及 preflight 错误 profile 测试，并断言目标 hash/mode/inode/mtime 与临时文件均不变。

### Medium M2：缺省 host/port 时 resolver 与实际 Gateway 地址分裂

严格持久端口本身已修复：

- `parsePersistentPort()` 只接受无前导零的 `1..65535`：`scripts/endpoint.mjs:65-77`。
- `loadConfig()`、env generator 和 resolver 均调用它：`src/config.ts:88`、`src/local-env.ts:302-304`、`scripts/endpoint.mjs:92-94`。
- 持久 port 0、尾随字符、小数和越界值已有测试：`tests/endpoint.test.ts:22-38`、`tests/endpoint.test.ts:134-162`。

端点一致性仍有缺口：

- `loadConfig()` 对缺失 host/port 分别补 `127.0.0.1` 和 8787：`src/config.ts:80-88`。
- `gatewayOrigin()` 只有在 host、port 都显式存在时才同时比较；缺一项时只比较另一项，二者都缺时完全不比较：`scripts/endpoint.mjs:88-108`。
- Gateway 实际按 `loadConfig()` 得到的 host/port 监听：`src/gateway.ts:112-125`。
- CLI、Mac Surface、SessionEnd hook 分别使用 resolver：`src/cli.ts:60`、`src/adapters/mac-surface.ts:20`、`examples/claude-code/hooks/session-end.mjs:44`。

本会话直接加载当前源码的只读探针：

| 配置 | Gateway 实际监听 | CLI/Mac/hook resolver |
|---|---|---|
| host + 无端口 URL | `127.0.0.1:8787` | `127.0.0.1:80` |
| host + URL `:9999`，缺 port | `127.0.0.1:8787` | `127.0.0.1:9999` |
| port + 其他主机 URL，缺 host | `127.0.0.1:8787` | `192.0.2.10:8787` |
| 只给 URL | `127.0.0.1:8787` | `192.0.2.10:4321` |

当前 endpoint 测试只覆盖“三项齐全”或“URL 缺失但 host/port 齐全”：`tests/endpoint.test.ts:164-214`、`tests/endpoint.test.ts:261-288`，没有覆盖缺 host、缺 port、URL-only 的交叉矩阵。

影响：

- preflight 的 `config` 与 `url` 子检查可以分别接受配置，但实际客户端永远连不到该 Gateway；
- 三个消费者虽然复用了同一个 helper，却一致地指向错误地址。

最小修复：

1. resolver 先补齐与 `loadConfig()` 完全相同的默认 host/port，再校验显式 `OCTO_URL`；
2. URL-only、host-only/port-only 加 URL 时也必须与完整有效监听地址一致；
3. 对每个被接受组合启动临时 Gateway，断言 `Gateway.address()`、CLI fetch、Mac WS 和 hook events URL 全部一致。

### Low L1：路径变体和多个可执行错误出口仍未脱敏

上一轮四个具体样例以及 Mac 启动阶段已修复；本会话执行当前 `dist/adapters/mac-surface.js`，缺 callback 时只输出一行：

```text
缺少环境变量 OCTO_CALLBACK_BASE_URL
```

但共享 redactor 仍非全平台闭合。当前实现见 `scripts/redact-paths.mjs:1-25`，纯函数反例为：

```text
open //server/share/My Secret/file.env
  -> 原样保留

open \\server/share/My Secret/file.env
  -> 原样保留

open /Users/O'Brien/My Secret/file.env
  -> open [path]'Brien/My Secret/file.env
```

即正斜杠 UNC、混合分隔符 UNC，以及合法含撇号 POSIX 路径仍泄露。

可执行入口也未全部接入共享脱敏：

- backup 直接输出原生错误：`scripts/backup.mjs:203-216`；
- E2E 直接把 `error.message` 写入 JSON：`scripts/e2e.ts:246-253`；
- Mac Surface 的 WS message handler 可同步抛出 JSON 解析异常，`void present()` 的异步失败也没有 catch：`src/adapters/mac-surface.ts:52-95`；
- Gateway shutdown promise 没有 rejection 出口：`src/index.ts:20-25`。

本会话实际反例：

```text
env ... OCTO_DB_PATH='/private/octoooo-review/Secret Workspace/state.sqlite' \
  node scripts/backup.mjs create

SQLite 文件不存在：/private/octoooo-review/Secret Workspace/state.sqlite
```

```text
TSX_DISABLE_CACHE=1 TMPDIR='/private/octoooo-review/Secret Temp' \
  node --import tsx scripts/e2e.ts

{"status":"failed","error":"ENOENT: ... '/private/octoooo-review/Secret Temp/octoooo-e2e-XXXXXX'"}
```

影响：用户名、目录结构和项目位置仍可进入运行日志、CI 输出或验收证据。

最小修复：

- backup、E2E 及所有异步顶层出口统一使用共享 redactor；
- Mac message/notifier promise 增加统一的单行脱敏错误处理；
- 增加 forward-UNC、混合分隔符、含引号/撇号路径及各可执行入口的 spawn 负例。

### Low：新建运行数据的私有权限依赖外部 umask

preflight 对不存在的文件或目录只检查最近祖先是否可写，不检查该祖先是否私有，也不验证后续创建 mode：`src/preflight.ts:140-166`。

运行时：

- Store 创建目录时未指定 mode，SQLite 主文件/WAL/SHM 也没有显式 chmod：`src/store.ts:61-69`。
- EventJournal 会把 JSONL 文件 chmod 为 600，但目录仍用默认 mode：`src/events.ts:72-78`。
- launchd 模板的 `Umask=63`（077）能保护 launchd 场景：`deploy/launchd/com.octoooo.gateway.plist.template:31-32`；前台 `pnpm dev` 没有同等保证。

本会话当前前台环境：

```json
{"umask":"22","default_directory_mode":"755","default_file_mode":"644"}
```

因此 fresh/custom profile 若位于非私有祖先下，preflight 不能保证启动后 DB 及 sidecar 保持私有。默认仓库现有 `data/`、`logs/` 为 700，且 launchd 有 077 umask，所以定级为 Low。

最小修复：

- 运行时显式创建 700 目录并保证 DB/WAL/SHM 为 600，或在 preflight 中拒绝无法保证这些 mode 的 fresh 路径；
- 在可写主机测试中完成 `preflight → Gateway start → stat`，逐项断言 DB、WAL、SHM、JSONL 和目录 mode。

本会话尝试在临时目录执行该动态探针时，被只读 sandbox 在 `mkdtemp` 阶段以 `EPERM` 拒绝，未创建任何文件；上述结论来自明确的创建代码和当前 umask，而非伪造的运行结果。

## P0 完整对账

| 条目 | 状态 | 验收结论 |
|---|---|---|
| P0.1 Web device ID 与诊断 | ✅ | `web/device-id.js:19-42` 实现 UUID、96-bit fallback、持久化和无 Crypto 错误；旧 key 与 merge-base 一致。诊断与重置见 `web/app.js:37-42`、`:192-219`。全 web 目录未发现 `innerHTML` 等危险 API。 |
| P0.2 真实浏览器 smoke | ✅ | Playwright 为明确依赖，`pnpm test:browser` 已纳入 gate：`package.json:18-26`、`:44`。`tests/browser.test.ts:140-343` 覆盖真实 Chromium、pair、visible、reply、read、reload、身份复用、断线重连 sync 和 fallback。 |
| P0.3 配置与 preflight | ⚠️ | generator、preflight、launchd 顺序、SQLite copy 检查和 runbook 主体均已实现，但 M1、M2、L1 以及 fresh 权限保证仍未闭合。 |

## M1/M2/L1/L2 状态

| 项目 | 状态 | 结论 |
|---|---|---|
| M1 参数 fail-closed | ⚠️ | 上一轮缺值、未知、重复和 `--name=value` 反例已关闭；最终配置语义与 preflight 自身参数解析仍 fail-open。 |
| M2 持久端口及 endpoint 一致性 | ⚠️ | 持久端口严格解析已完成；缺省 host/port 时实际 Gateway 与所有消费者分裂。 |
| L1 路径/stack 与错误出口 | ⚠️ | 已修常见 POSIX、drive、反斜杠 UNC、file URI 和 Mac 启动错误；仍有标准路径变体及多个 raw 可执行出口。 |
| L2 SessionEnd canonical resolver | ✅ | hook 直接调用 `gatewayEventsUrl(process.env)`，不再自行解析 `OCTO_URL`；行为上的剩余问题归入 M2。 |

## 门禁与测试证据

本会话实际执行的只读门禁：

```text
./node_modules/.bin/tsc --noEmit                                      exit 0
./node_modules/.bin/eslint .                                         exit 0
git diff --check 876c08db220f24838f4bfac42b880b9b7fcb7d05          exit 0
node --check scripts/endpoint.mjs                                    exit 0
node --check scripts/redact-paths.mjs                                exit 0
node --check scripts/launchd.mjs                                     exit 0
node --check examples/claude-code/hooks/session-end.mjs              exit 0
```

指定主机证据文件记录的最新结果（本只读会话未冒充重跑）：

- `CI=true pnpm gate`：退出 0；
- Node：11 files / 92 tests；
- Browser：1 file / 2 tests；
- E2E 与 build 通过；
- `CI=true pnpm test:browser` 连续三次均为 2/2。

完整 gate、Chromium、临时 SQLite 与 build 会写临时数据、监听端口或重写 ignored `dist/`，依题意未在只读 sandbox 重跑。绿色门禁不覆盖本报告的缺省端点、最终配置语义及路径变体反例。

## 修复清单

1. 修复 resolver：先补齐完整默认监听地址，再比较任何显式 URL，并补缺 host/port/URL 的完整矩阵。
2. 在 env 原子替换前验证最终有效配置；让 preflight 参数解析严格失败。
3. 统一 backup、E2E、Mac 异步事件和 shutdown 的脱敏错误出口，并补全跨平台路径样例。
4. 对 fresh DB、WAL、SHM、JSONL 和目录显式保证私有 mode。
5. 修复后重新执行聚焦测试、连续三次真实 Chromium smoke 和完整 `CI=true pnpm gate`。

## 最终判定

**REJECT。**

M2 指定反例及三个等价组合均成立；同时 M1 和 L1 仍有未关闭的 P0 代码红灯。当前绿色门禁不足以宣告 P0 完成。