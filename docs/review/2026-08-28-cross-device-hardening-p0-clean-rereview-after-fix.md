# 跨设备加固 P0 独立对抗验收报告

> 日期：2026-08-28  
> 审查目录：`<repo-root>`  
> 审查方式：零上下文、只读；未修改文件，未 commit/push  
> 验收基线：`876c08db220f24838f4bfac42b880b9b7fcb7d05`

## TL;DR

**REJECT**

- Findings：**0 High / 4 Medium / 3 Low**
- P0.1：✅ 完成
- P0.2：⚠️ 主功能完成，失败证据脱敏未闭合
- P0.3：⚠️ 部分完成
- 上次 M1：⚠️ 参数和落盘顺序已修，但 canonical 配置仍有 fail-open
- 上次 M2：⚠️ 默认矩阵已修，但 `localhost` 仍可产生监听/消费者分裂
- 上次 L1：⚠️ 常见路径和指定错误出口已修，扩展 UNC、WS 与浏览器失败出口仍遗漏
- fresh permission：⚠️ 标准 fresh 路径有真实 700/600 证据，但自定义路径、symlink、路径冲突仍不安全

阻断项不是门禁本身，而是门禁未覆盖的可接受配置与错误路径：

1. IPv6 wildcard 等价写法可绕过 `OCTO_ALLOW_REMOTE=true`；
2. `localhost` 被 Gateway 原样解析、被消费者改写为 `127.0.0.1`；
3. callback/ntfy 接受非 HTTP(S) loopback URL、无 topic 的 ntfy server，以及复用的 source/owner/callback secret；
4. 持久化路径助手会 chmod 既有父目录、跟随 symlink，并允许 DB/JSONL/provider 路径相撞。

## 审查坐标

- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- 实际 merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- merge-base 后提交：

  - `7ab4349e538870bae1c116e9d782e125fff55b2d docs: 完成 full v1 对账收口`
  - `4b8919511f6c00d98e2009f9cab6849d83dd5bc0 fix: 强制事件关联标识贯穿契约`
  - `9abd41b31eb94990b59f1dd325b57b2f58c56bd5 feat: 完成部署运维与安全 source hook`
  - `e1e7d99e362555560c2fab3ff36eb4d784f7dca8 feat: 实现 Tab5 双阶段固件与配套 C6 构建`

- 相对 merge-base 的 tracked `numstat` 条目：56
- 审查结束时工作树：24 个 tracked change、25 个 untracked，共 49 项
- `git diff --check 876c08db220f24838f4bfac42b880b9b7fcb7d05`：退出 0

验收 SoT：

- `docs/09-cross-device-hardening-IMPL-PROMPT.md:40-93`
- `docs/review/2026-08-28-cross-device-hardening-p0-clean-rereview.md`
- `docs/review/2026-08-28-cross-device-hardening-p0-host-gate-evidence.md:158-210`

## Findings

### Medium M-01：IPv6 wildcard 等价写法绕过远程监听确认

`canonicalListenHost()` 已能把 IPv6 等价写法归一为 `::`，但 `assertListenHost()` 只比较原始字符串：

- `scripts/endpoint.mjs:10-20`：IPv6 canonicalization；
- `scripts/endpoint.mjs:79-91`：只拦截字面量 `0.0.0.0`、`::`，随后返回原始 host；
- `src/config.ts:125-132`：`loadConfig()` 接受该结果；
- `src/gateway.ts:112-125`：Gateway 将其直接传给 `server.listen()`。

本会话只读纯函数探针：

```json
{"host":"0:0:0:0:0:0:0:0","canonical":"::","result":"ACCEPT","origin":"http://[::]:8787"}
{"host":"0000:0000:0000:0000:0000:0000:0000:0000","canonical":"::","result":"ACCEPT","origin":"http://[::]:8787"}
{"host":"::0","canonical":"::","result":"ACCEPT","origin":"http://[::]:8787"}
{"host":"0:0::0","canonical":"::","result":"ACCEPT","origin":"http://[::]:8787"}
```

这些配置均未设置 `OCTO_ALLOW_REMOTE=true`，却等价于监听全部 IPv6 网卡。

影响：

- 绕过 runbook 明示的远程监听安全确认；
- 在存在 IPv6 路由的主机上，服务可意外暴露到非 loopback 接口；
- `env:init` 的最终 `loadConfig()` 也会接受，因而可真实落盘。

最小修复：

1. 在 wildcard 判断前执行 `canonicalListenHost()`；
2. `effectiveListenHost()` 返回 canonical host，Gateway 与 resolver 共用该值；
3. 测试 `::`、完整八组零、`::0`、`0:0::0` 等写法在 allow=false 时拒绝、allow=true 时接受；
4. env generator 负例同时断言目标 hash/mode/inode/mtime、输出及临时文件均不变。

### Medium M-02：`localhost` 的实际监听与消费者 endpoint 不一致

当前实现同时存在两套语义：

- `scripts/endpoint.mjs:10-13`：resolver 将 `localhost` 改写为 `127.0.0.1`；
- `scripts/endpoint.mjs:88-91`：`effectiveListenHost()` 返回原始 `localhost`；
- `src/config.ts:125-132`：Gateway config 保留 `localhost`；
- `src/gateway.ts:116-125`：Node 按 `localhost` 做 DNS 解析并监听；
- CLI、Mac、hook 分别在 `src/cli.ts:52-68`、`src/adapters/mac-surface.ts:18-55`、`examples/claude-code/hooks/session-end.mjs:37-45` 使用 canonical resolver。

本会话矩阵输出：

```json
{
  "name":"localhost",
  "result":"ACCEPT",
  "listen":"localhost:8787",
  "origin":"http://127.0.0.1:8787",
  "ws":"ws://127.0.0.1:8787",
  "events":"http://127.0.0.1:8787/v1/events"
}
```

当前主机的实际 DNS 顺序为：

```json
[
  {"address":"::1","family":6},
  {"address":"127.0.0.1","family":4}
]
```

因此该已接受配置存在 Gateway 绑定 `::1`、CLI/Mac/hook 连接 `127.0.0.1` 的确定风险。只读 sandbox 禁止监听端口，本报告没有把 listener 的 `EPERM` 当成产品失败；结论来自原样传参数据流及当前 DNS 顺序。

现有 endpoint 测试还显式跳过 IPv6 Gateway 启动，只比较 helper：`tests/endpoint.test.ts:304-308`；实际 Gateway 启动断言仅覆盖 IPv4：`tests/endpoint.test.ts:346-364`。

影响：

- Mac WS、CLI fetch 和 hook 可能全部连不到已成功启动的 Gateway；
- preflight 对同一配置可能成功绑定 `localhost`，却不能证明消费者地址可达；
- 违反 P0 要求的单一 endpoint 不变量。

最小修复：

- 让 `effectiveListenHost()` 返回 canonical bind address，例如把 `localhost` 固定为 `127.0.0.1`；或者所有消费者都保留 `localhost`，但不得一边解析、一边改写；
- 增加实际 Gateway 集成测试，覆盖 IPv4、IPv6、`localhost` 及所有被接受的缺省组合，并比较 `Gateway.address()`、CLI、Mac WS、hook URL。

### Medium M-03：callback、ntfy 与 secret 的 canonical 安全语义仍 fail-open

协议判断使用了错误的合取条件：

- `src/config.ts:44-53`：callback 只要 hostname 为字面量 `127.0.0.1`，任何协议都能通过；
- `src/config.ts:83-93`：ntfy server 同样如此；
- `src/config.ts:56-80`：没有 topic 时直接返回 `null`；
- `src/config.ts:96-110`：server 被视为“已启用”，但不强制 topic；
- `src/config.ts:139-144`、`src/security.ts:30-39`：三个 secret 分别检查长度，却不检查相互独立。

本会话 `loadConfig()` 只读探针：

```json
{"name":"ftp_callback","result":"ACCEPT","callback":"ftp://127.0.0.1/cb","ntfy":null}
{"name":"file_callback","result":"ACCEPT","callback":"file://127.0.0.1/tmp/cb","ntfy":null}
{"name":"query_callback","result":"ACCEPT","callback":"https://cb.example/base?x=1","ntfy":null}
{"name":"server_without_topic","result":"ACCEPT","callback":"https://cb.example/base","ntfy":null}
{"name":"ftp_ntfy","result":"ACCEPT","callback":"https://cb.example/base","ntfy":"ftp://127.0.0.1/pub"}
{"name":"same_secrets","result":"ACCEPT","callback":"https://cb.example/base","ntfy":null}
```

此外，callback adapter 使用字符串拼接：

- `src/adapters/ntfy.ts:18-25`
- `src/adapters/mac-notifier.ts:42-49`

例如 `https://cb.example/base?x=1` 会生成：

```text
https://cb.example/base?x=1/v1/callbacks/...
```

路由被拼进 query；fragment 情况则被放在 fragment 后，HTTP 请求不会抵达 callback 路径。

影响：

- `env:init` 与 preflight 可共同通过一个不可工作的 callback；
- ntfy server/token 存在但 topic 缺失时，配置被静默忽略；
- source 与 owner token 复用时，持有 source 凭据的一方同时获得 owner 权限；
- 与 `docs/08-runbook.md:38-40` 的“三者不得复用”安全规则不一致。

最小修复：

1. 仅接受 `https:`，或 `http:` 加 canonical loopback；拒绝 `file:`、`ftp:`、`ws:`；
2. URL 拒绝 username/password、query、fragment；使用 `new URL(relativePath, base)` 构造 callback；
3. 任何 ntfy server/token 配置都必须同时具有非空合法 topic 和完整 callback pair；
4. source、owner、callback secret 在最终配置中必须两两不同；
5. 保留当前“最终 `loadConfig()` 在 rename 前执行”的顺序，并补完整组合矩阵及无落盘指纹断言。

### Medium M-04：fresh 主路径权限已修，但自定义持久化路径仍会改父目录、跟随 symlink 或发生文件碰撞

权限助手当前行为：

- `src/private-fs.ts:4-7`：无条件 `mkdirSync(..., recursive)` 后 `chmodSync(path, 0700)`；
- `src/private-fs.ts:9-13`：遇到 symlink 或非普通文件只返回，不拒绝；
- `src/store.ts:60-72`：SQLite 打开前后调用该助手；
- `src/events.ts:41-50`、`:79-85`：JSONL 初始化及每次 append 调用；
- `src/preflight.ts:150-179`、`:216-230`：使用跟随 symlink 的 `statSync()`；
- `src/config.ts:133-138`：DB、JSONL、provider 路径之间没有碰撞检查。

本会话只读 stat/路径解析：

```text
755 .
700 data
700 logs
600 data/octoooo.sqlite
600 data/octoooo.sqlite-wal
600 data/octoooo.sqlite-shm
600 logs/events.jsonl

state.sqlite  -> parent <repo-root>
events.jsonl  -> parent <repo-root>
/tmp/octoooo.sqlite -> parent /tmp
```

因此直接启动 `OCTO_DB_PATH=state.sqlite` 会尝试把仓库根目录从 755 chmod 为 700；指向既有目录的 symlink 会让 `chmodSync()` 修改 symlink 目标。文件 symlink 则跳过 mode 修复，随后 SQLite/`appendFileSync()` 继续跟随它。

当前根目录 755 时 preflight 会拒绝裸路径，但这不保护绕过 preflight 的前台启动；位于已有 700 目录中的 symlink/collision 仍可能通过 preflight。

`loadConfig()` 还实际接受以下碰撞：

```text
DB=state.bin, JSONL=state.bin                    -> ACCEPT
DB=state.sqlite, JSONL=state.sqlite-wal          -> ACCEPT
JSONL=devices.yaml, provider=devices.yaml        -> ACCEPT
```

首个事件即可把 JSONL 追加到 SQLite、WAL、provider inventory，造成数据库或配置损坏。

影响：

- 修改不属于 Octoooo 的既有目录权限，可能破坏团队访问；
- symlink 目标可被追加 JSON 或交给 SQLite 打开；
- 合法通过 preflight 的路径组合可自毁数据库、WAL、设备清单或 `.env`；
- fresh 700/600 证据不能覆盖这些既有路径和生命周期场景。

最小修复：

1. 使用 `lstat`，对目录/文件 symlink、非预期类型直接失败；必要时使用 `O_NOFOLLOW`；
2. 只对本次新建的专用目录设置 700；既有目录应校验而不是无条件 chmod；
3. 对已存在安全文件保持 inode/mode，不做静默“修复”；
4. 对 DB 主文件、WAL/SHM/journal、JSONL、provider inventory 和 env file 做 lexical、realpath、inode 碰撞检查；
5. 测试覆盖 bare path、已有父目录、目录/文件 symlink、hardlink、文件碰撞、`:memory:`、Store reopen/close 和 WAL 重建。

### Low L-01：redactor 仍遗漏扩展及 Unicode UNC

当前 redactor 位于 `scripts/redact-paths.mjs:1-26`。

已确认关闭：

```text
/Users/O'Brien/My Secret/file.env   -> [path]
/Users/demo/My%20Secret/file.env    -> [path]
C:\Users\Jane Doe\secret.env        -> [path]
C:/Users/Jane Doe/secret.env        -> [path]
\\server\share\My Secret\file.env   -> [path]
\\server/share\My Secret/file.env   -> [path]
//server/share/My Secret/file.env   -> [path]
file:///Users/.../My%20Secret/...   -> [path]
```

普通标签未被误判：

```text
READY: ok
C: drive label
phase A:B/C
label alpha:beta
ENOENT: no such file
```

仍可复现：

```text
\\?\UNC\server\share\My Secret\file.env
  -> 原样保留

\\服务器\共享\秘密\file.env
  -> 原样保留

//服务器/共享/秘密/file.env
  -> //服务器[path]
```

影响：Windows 扩展路径、非 ASCII 主机/共享名仍可能进入日志或 CI 证据。

最小修复：识别 `\\?\UNC\`、`\\?\C:\`、Unicode UNC server/share 和混合分隔符；保持现有普通标签负例。

### Low L-02：Gateway WebSocket 将内部文件错误原样返回客户端

HTTP 路径已正确隐藏未知内部错误：`src/gateway.ts:436-445`。

但 WS 路径：

- `src/gateway.ts:472-540` 捕获所有错误并直接发送 `error.message`；
- 未认证的 `pair.request` 会调用 `journal.append()`：`src/gateway.ts:543-600`；
- `src/events.ts:79-84` 的原生 `appendFileSync()` 错误可包含完整 JSONL 路径。

因此运行中出现 `ENOENT`、`EACCES` 等文件错误时，未经认证的 WS 客户端可能收到绝对路径。该数据流不依赖 sandbox 探针。

最小修复：

- 仅对 `HttpError`/显式客户端校验错误返回原消息；
- 未知内部错误统一返回“网关内部错误”；
- 服务端记录一行经过共享 redactor 的诊断；
- 回归测试注入 journal/notifier I/O 失败并扫描响应、stderr 及 unhandled rejection。

### Low L-03：浏览器 smoke 的失败输出绕过自身 sanitizer

`tests/browser.test.ts:34-45` 定义了 token、地址和路径 sanitizer，但失败出口没有完整使用：

- Chromium 启动失败保留 raw message 和 raw `cause`：`tests/browser.test.ts:109-120`；
- 主 smoke 将 raw `error.message` 拼入异常，并保留 raw `cause`：`:286-291`；
- fallback 测试连页面诊断也未调用 `sanitize()`，并保留 raw `cause`：`:336-341`；
- cleanup 错误同样没有统一脱敏：`:128-137`。

绿色 smoke 不执行这些失败路径。网络错误通常包含临时 loopback URL；Vitest 还可能打印原始 cause/stack，因此不能满足“失败时可诊断但不落 token、真实地址”的完整保证。

最小修复：

- 对异常消息和页面诊断整体调用 `sanitize()`；
- 不附带 raw `cause`，或只附带重新构造的脱敏 cause；
- fallback 与 browser launch 使用同一 helper；
- 增加强制失败测试，扫描 stdout/stderr/report 中的 source token、owner token、issued device token、loopback/private address 和绝对路径。

## P0 完整对账

| 条目 | 状态 | 证据与结论 |
|---|---|---|
| P0.1 Web device ID 与诊断 | ✅ | `web/device-id.js:1-42` 实现 UUID、12-byte/96-bit fallback、复用、清除和明确失败；`web/app.js:31-42` 展示 device ID、secure context、last error，`:192-219` 完成确认、断 socket、清身份和停止重连。全 `web/` 未发现 `innerHTML`、`outerHTML`、`insertAdjacentHTML`、`document.write`。 |
| P0.2 真实浏览器 smoke | ⚠️ | `tests/browser.test.ts:140-293` 覆盖真实 Chromium、pair/approve/auth、visible、reply、read、reload、身份复用、断线和 authoritative sync；`:295-343` 覆盖 fallback。`package.json:24-26` 已纳入 gate。功能链路有主机绿灯，但失败输出存在 L-03。 |
| P0.3 本地配置与 preflight | ⚠️ | generator、严格 CLI、最终 load、preflight、launchd 顺序和 runbook 主体已实现；M-01、M-02、M-03、M-04、L-01、L-02 未关闭。 |

P0.1 的本会话纯函数探针结果：

```json
{
  "uuid":"web-12345678-1234-4234-8234-123456789abc",
  "fallback":"web-abababababababababababab",
  "reused":"web-existing",
  "cleared":[null,null],
  "unavailable":"当前环境缺少可用的 Web Crypto，无法生成本机设备 ID"
}
```

## 上次重点问题状态

| 上次条目 | 状态 | 本轮结论 |
|---|---|---|
| M1 · env:init/preflight fail-closed | ⚠️ | `src/local-env.ts:422-445` 已做到最终语义检查和 `loadConfig()` 均在原子替换前；secret 只在内存生成。两个 CLI 也已严格拒绝未知、重复、缺值、布尔带值和位置参数。但 wildcard、callback、ntfy、secret 独立性等 canonical 验证仍 fail-open。 |
| M2 · endpoint 默认规则 | ⚠️ | 全缺省、缺 URL、缺 host、缺 port、匹配 URL-only、HTTP 80 及 host/port mismatch 已修；`localhost` 仍分裂，wildcard alias 另有安全问题。 |
| L1 · 路径/stack 与错误出口 | ⚠️ | backup、E2E、Mac 同步/异步通知、Gateway shutdown 已关闭；扩展/Unicode UNC、Gateway WS 和 browser failure 仍可输出 raw 信息。 |
| fresh permission | ⚠️ | 标准 fresh data/log、DB/WAL/SHM/JSONL 已有主机真实 700/600 证据；但自定义父目录、symlink 和路径碰撞仍不安全。 |
| L2 · SessionEnd resolver | ✅ | `examples/claude-code/hooks/session-end.mjs:44` 直接调用 `gatewayEventsUrl(process.env)`。 |

### 参数与 profile 探针

`parseEnvInitArgs()` 和 `parsePreflightArgs()` 已分别确认：

```text
未知参数             -> 拒绝
重复参数             -> 拒绝
缺少 value           -> 拒绝
--replace=true       -> 拒绝
--require-build=true -> 拒绝
位置参数             -> 拒绝
--env-file=.env.test -> 正确解析
```

显式不存在 profile 的真实 CLI 探针：

```sh
TSX_DISABLE_CACHE=1 node --import tsx src/preflight.ts -- \
  --env-file=.env.profile-that-does-not-exist
```

退出 1，输出以：

```json
{"name":"env_file","status":"skipped","detail":"未找到环境文件"}
```

开头，随后因隔离环境缺 `OCTO_SOURCE_TOKEN` 失败。这证明等号写法没有回退读取真实 `.env`。

## Endpoint 等价矩阵

下表中的“Gateway”是 `loadConfig()` 产生并由 `src/gateway.ts:119` 传给 `server.listen()` 的监听输入；CLI、Mac、hook 均使用同一 resolver。

| 配置 | Gateway 输入 | resolver | 结论 |
|---|---|---|---|
| 全缺省 | `127.0.0.1:8787` | `127.0.0.1:8787` | ✅ |
| 缺 URL | 显式 host/port | 从 host/port 派生 | ✅ |
| 缺 host，port + 匹配 URL | `127.0.0.1:port` | 相同 | ✅ |
| 缺 port，host + `:8787` URL | `host:8787` | 相同 | ✅ |
| 匹配 URL-only | `127.0.0.1:8787` | 相同 | ✅ |
| 缺 port，URL 使用 HTTP 默认 80 | 默认 Gateway 为 8787 | 拒绝 URL | ✅ fail-closed |
| 显式 port 80 + 无端口 URL | `127.0.0.1:80` | `http://127.0.0.1` | ✅ |
| host/port 不匹配 | — | 同时拒绝 | ✅ |
| IPv4 | 原值 | 相同 | ✅ |
| 展开 IPv6 loopback | 展开写法 | canonical `::1` | ✅ 语义一致；未动态 bind |
| `localhost` | DNS 解析 `localhost` | 强制 `127.0.0.1` | ❌ M-02 |
| IPv6 wildcard 等价写法 | `::` 等价地址 | `::` | ❌ 未经 allow 即接受 |

现有 host evidence 动态确认了默认、host-only、port-only、匹配 URL-only 和主要拒绝矩阵；没有覆盖 `localhost`、wildcard aliases 或实际 IPv6 Gateway 地址。

## Fresh permission 与只读性

主机证据明确记录了在 umask `022` 下：

```text
data/log                         700
SQLite 主文件/WAL/SHM/JSONL      600
```

当前仓库只读 stat 也为相同 mode，但当前状态不是 fresh 存在性证明。

`tests/preflight.test.ts:1447-1451` 对 WAL/SHM 使用条件式断言，只能证明“存在时 mode 正确”，不能证明 sidecar 真实存在；该存在性由主机证据 `docs/review/2026-08-28-cross-device-hardening-p0-host-gate-evidence.md:169-176` 补足。

其他状态：

- `:memory:`：`src/private-fs.ts:16-18`、`src/store.ts:60-72` 明确跳过文件权限操作；`tests/preflight.test.ts:1473-1480` 有回归测试；
- preflight SQLite：`src/preflight.ts:342-391` 在私有临时副本执行 `integrity_check`，并比较生产 artifact 的 exists/size/mtime/mode/inode；
- 未发现 preflight 主动迁移或创建生产 DB；
- 剩余风险归入 M-04。

## 指定错误出口复核

| 出口 | 状态 | 证据 |
|---|---|---|
| backup 顶层 | ✅ | `scripts/backup.mjs:204-217` 使用 `redactErrorMessage()` |
| E2E 顶层 | ✅ | `scripts/e2e.ts:247-255` 使用共享 redactor |
| Mac 同步/异步通知 | ✅ | `src/adapters/mac-surface.ts:37-104` 同步 catch，`present/remove` promise 均有 catch |
| Mac 启动 | ✅ | `src/adapters/mac-surface.ts:125-132` |
| Gateway shutdown | ✅ | `src/index.ts:13-33` 明确处理 rejection |
| Gateway WS 内部错误 | ❌ | `src/gateway.ts:537-540` 原样发送 `error.message` |
| Browser smoke 失败 | ❌ | `tests/browser.test.ts:115-120`、`:286-291`、`:336-341` 保留 raw message/cause |

## 门禁证据

### 本只读会话实际执行

```text
./node_modules/.bin/tsc --noEmit
exit 0，无输出

./node_modules/.bin/eslint .
exit 0，无输出

git diff --check 876c08db220f24838f4bfac42b880b9b7fcb7d05
exit 0，无输出

node --check scripts/endpoint.mjs
node --check scripts/redact-paths.mjs
node --check scripts/backup.mjs
node --check scripts/launchd.mjs
node --check examples/claude-code/hooks/session-end.mjs
exit 0
```

尝试执行单个 Vitest 时，Vite 在测试收集前尝试写 `node_modules/.vite-temp`，被只读 sandbox 以 `EPERM` 拒绝；该结果没有计为产品测试失败。监听端口探针同样受 sandbox 限制，没有用其失败冒充产品失败。

### 指定主机证据

来自 `docs/review/2026-08-28-cross-device-hardening-p0-host-gate-evidence.md:158-210`，本会话未冒充重跑：

```text
聚焦测试：
5 files / 60 tests
exit 0

CI=true pnpm test:browser
连续三次，每次 1 file / 2 tests
三次 exit 0

CI=true pnpm gate
11 files / 100 Node tests
browser 2/2
E2E passed
build passed
exit 0
```

主机另确认：

- umask 022 下 fresh data/log=700；
- DB/WAL/SHM/JSONL=600，且 sidecar 真实存在；
-主要缺省 endpoint 矩阵一致；
- backup 带空格伪绝对路径已脱敏；
- 无 `.env.p0*` 遗留，真实 `.env` 未变化。

绿色门禁没有覆盖本报告的 wildcard alias、`localhost` DNS 分裂、非 HTTP(S) loopback callback、无 topic ntfy、secret 复用、路径碰撞/symlink，以及 WS/browser 失败出口。

## 最小修复清单

1. 统一 canonical bind host，先归一化再检查 wildcard，并关闭 `localhost` 地址分裂。
2. 重写 callback/ntfy URL 验证；拒绝非 HTTP(S)、userinfo、query、fragment，强制 topic 及 secret 两两独立。
3. 建立持久化路径安全不变量：拒绝 symlink/类型异常/路径碰撞，不 chmod 既有任意父目录。
4. 扩展 redactor 到 Windows extended path 与 Unicode UNC。
5. 对 Gateway WS 内部错误和 browser smoke 所有失败出口执行统一脱敏。
6. 新增上述反例测试；随后重新运行聚焦测试、三次 Chromium smoke 和完整 `CI=true pnpm gate`。

## 最终判定

**REJECT。**

P0.1 功能闭合，P0.2 主链路真实可运行，P0.3 的主要设施也已落地；但仍有 4 个 Medium 和 3 个 Low 的 P0 代码红灯。根据验收规则，在这些已接受配置与错误出口关闭前，不得宣告 P0 ACCEPT。