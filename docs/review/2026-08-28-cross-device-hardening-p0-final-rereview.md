# 跨设备加固 P0 独立复审报告

## 结论

**REJECT**

- Findings：**0 High / 2 Medium / 2 Low**
- 九项返工矩阵：**7 ✅ / 2 ⚠️ / 0 ❌**
- P0.1：✅
- P0.2：✅
- P0.3：⚠️
- 上次 H1、M1 的明确反例主体已修复，L2 已修复；L1 仍未闭合，并发现两个新的 P0 配置边界问题。

## 审查坐标

- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- merge-base 后 4 个真实提交：
  - `7ab4349 docs: 完成 full v1 对账收口`
  - `4b89195 fix: 强制事件关联标识贯穿契约`
  - `9abd41b feat: 完成部署运维与安全 source hook`
  - `e1e7d99 feat: 实现 Tab5 双阶段固件与配套 C6 构建`
- 当前工作树：17 个 tracked 修改、18 个 untracked 文件；暂存区为空。
- 相对 merge-base 的 tracked diff：51 个文件，3911 additions / 40 deletions。
- 仓库根及子目录没有 `AGENTS.md`；已完整读取全局 `~/.codex/AGENTS.md`。
- 仅审 P0，未要求或评价 P1/P2。
- 审查前后 `git status --short --branch` 一致，未修改工作树或运行态。

## Findings

### Medium M1：`env:init` 参数解析仍非 fail-closed，缺值或未知写法可错误重写默认 `.env`

证据：

- 普通 `option()` 直接把下一项当值，不拒绝下一个 flag：`src/local-env.ts:126-129`。
- 只有 `--env-file` 使用 `requiredOption()`：`src/local-env.ts:131-139`、`src/local-env.ts:536-549`。
- 未识别参数不会报错；找不到精确的 `--env-file` 时直接退回 `.env`：`src/local-env.ts:536-560`。
- `--replace` 只按是否存在判断：`src/local-env.ts:552`。
- 随后会轮换 secret 并原子替换目标：`src/local-env.ts:504-524`。
- 当前负例只覆盖 `--env-file --replace`，没有覆盖其他值参数或未知参数：`tests/preflight.test.ts:1009-1054`。

复现路径（因会修改真实配置，本会话未执行）：

```sh
pnpm env:init -- --db-path --replace
```

`--replace` 会被同时解释为 `OCTO_DB_PATH` 的值和 replace flag，随后默认 `.env` 被写成无效配置并轮换 secret。

另一个常见路径：

```sh
pnpm env:init -- --env-file=.env.test --replace
```

精确匹配找不到 `--env-file`，`--env-file=.env.test` 又被静默忽略，最终目标仍是默认 `.env`。

影响：

- 可能意外轮换生产 source/owner/callback secret；
- 可能写入无效 host、DB、callback 等配置；
- 违反“完整验证参数后才产生副作用”的 fail-closed 要求。

最小修复：

- 在调用 `initLocalEnv()` 前使用严格参数解析；
- 所有值参数都拒绝缺值或以下一 flag 充当值；
- 未识别参数必须失败；
- `--name=value` 要么明确支持，要么明确拒绝，不能静默回退默认目标。

应补测试：

- `--db-path --replace`、`--host --replace`、`--callback-base --replace`；
- 未识别 flag、重复 flag；
- `--env-file=.env.test`；
- 断言错误时目标 hash、mode、mtime、临时文件及输出均不变。

### Medium M2：preflight、Gateway 与客户端仍未共享完整的端口语义

证据：

- `loadConfig()` 使用 `Number.parseInt()`，会接受部分数字：`src/config.ts:87-90`。
- preflight URL 检查用解析后的 port 覆盖原始值，掩盖非法语法：`src/preflight.ts:329-339`。
- port 为 0 时直接跳过绑定检查：`src/preflight.ts:168-170`。
- Gateway 对 port 0 会让内核分配实际端口：`src/gateway.ts:112-125`、`src/gateway.ts:148-155`。
- CLI/Mac 则仍从原始环境构造 `:0` 或非法 URL：`src/local-env.ts:225-254`、`src/cli.ts:60`、`src/adapters/mac-surface.ts:18`。
- 当前测试把持久配置中的 port 0 视为正常：`tests/preflight.test.ts:627-665`。

本会话只读探针真实结果：

```text
loadConfig(OCTO_PORT="8787junk") -> ok, port=8787
gatewayOrigin(OCTO_PORT="8787junk") -> Invalid URL

runPreflight(OCTO_PORT="0junk"):
config=ok
url=ok
port=ok
```

完整 preflight 在本只读 sandbox 中因目录写权限检查而总体失败；上述三个 endpoint 检查本身确实错误通过。

影响：

- preflight 可认可 Gateway 能启动、但 CLI/Mac 无法连接的配置；
- port 0 时 Gateway 实际监听随机端口，消费者却请求端口 0；
- canonical-origin 不变量只统一了字符串 helper，没有统一配置语法和实际监听语义。

最小修复：

- 对持久化/运维配置使用严格十进制端口解析；
- 拒绝尾随字符、小数及超界值；
- 拒绝持久配置中的 port 0，仅允许程序化测试直接构造 `GatewayConfig.port=0`；
- preflight 必须先检查原始端口语法，再把规范化 endpoint 交给所有消费者。

应补测试：

- `0`、`0junk`、`8787junk`、`8787.5`、前导零策略及 65535/65536；
- 对每个被接受配置，断言 Gateway 实际地址、CLI fetch URL 和 Mac WebSocket URL一致；
- preflight 不得通过客户端无法使用的 endpoint。

### Low L1：路径脱敏仍遗漏 Windows/URI 变体，Mac Surface 仍输出原生绝对路径栈

共享 redactor 位于 `scripts/redact-paths.mjs:1-14`，但其模式仍遗漏：

- 冒号后紧跟的 POSIX 路径；
- Windows 正斜杠路径；
- UNC 路径；
- Windows `file:///C:/...` URI，当前只替换 `file:///C`。

本会话纯函数探针真实输出：

```text
ENOENT:/srv/private/My Secret/config.env
open C:/Users/Alice/My Secret/file.env
open \\server\share\My Secret\file.env
open [path]:/Users/Alice/My Secret/file.env:10:2
```

此外，Mac Surface 的配置和 notifier 初始化均在模块顶层，且没有统一错误出口：`src/adapters/mac-surface.ts:3-30`。使用安全的 `.env.example` 执行当前 `dist/adapters/mac-surface.js` 时，在建立网络连接前即退出，但 stderr 包含：

```text
[repo]/dist/adapters/mac-surface.js:10
Error: 缺少环境变量 OCTO_CALLBACK_BASE_URL
    at required (file://[repo]/dist/adapters/mac-surface.js:10:15)
```

launchd status 已正确改为只输出结构化摘要：`scripts/launchd.mjs:223-248`。

影响：

- 用户名、目录结构、项目路径可进入日志或验收证据；
- “任意 POSIX、Windows、file URI、原生 stack”仍未满足。

最小修复：

- 扩展共享 redactor 以处理 UNC、drive-forward-slash、Windows file URI 和冒号边界；
- 将 Mac Surface 初始化放入 `main()`，统一 catch 后调用共享 redactor；
- 同样审视其他可执行入口的原始文件系统错误出口。

应补测试：

- 上述四个真实反例；
- 带空格、URL 编码空格和 UNC file URI；
- spawn 当前 dist Mac Surface，断言 stderr 不含 `file://`、源码名、绝对路径或原生栈。

### Low L2：仓库内 source hook 仍绕过 canonical-origin helper

- CLI 与 Mac 已使用共享 helper：`src/cli.ts:60`、`src/adapters/mac-surface.ts:18`。
- Claude SessionEnd hook 仍自行要求并解析 `OCTO_URL`：`examples/claude-code/hooks/session-end.mjs:41-42`。
- 当前测试只覆盖一个正确 URL：`tests/ops.test.ts:94-151`。

复现路径：

- 只有 `OCTO_HOST/OCTO_PORT`、缺 `OCTO_URL`：CLI/Mac 可派生 endpoint，hook 直接报缺变量。
- 带 pathname/query 的 `OCTO_URL`：CLI 拒绝，hook 用 `new URL("/v1/events", base)` 重置路径后继续。

影响：

- 同一配置在不同网络消费者中具有不同接受规则；
- preflight 无法代表 hook 的实际 URL 行为。

最小修复：

- 让 hook 复用可被 `.mjs` 与 TypeScript 同时加载的 endpoint resolver；
- 若 hook 确实需要独立公网/HTTPS endpoint，应改用独立变量并明确记录其安全策略。

应补测试：

- 跨 CLI、Mac、hook 的同一 URL 用例矩阵；
- 缺 URL、自定义端口、IPv6、path/query/hash、协议差异。

## 上次 H1 / M1 / L1 / L2 复核

| 上次项 | 状态 | 结论 |
|---|---|---|
| H1 任意目标写 secret | ✅ 原反例已关闭 | 仓库边界、文件名、文件类型、symlink ancestor、tracked 和 gitignore 在读取/secret 生成/写入前检查：`src/local-env.ts:288-324`、`:383-396`。只读探针中 symlink ancestor、tracked、未 ignore 均得到 `effects=0`。但新的参数解析 M1 仍使 env:init 总项不可接受。 |
| M1 IPv6、缺 URL、最终 URL | ✅ 原三个反例已关闭 | 展开式 IPv6 已规范化：`src/local-env.ts:166-223`；缺 URL 从 host/port 派生：`:225-250`；no-replace 最终值再次验证：`:469-479`。新端口语义见 M2。 |
| L1 路径脱敏 | ⚠️ 未关闭 | launchd status 和常见 POSIX/Windows 样例已修，但仍存在路径变体和 Mac 原生栈反例。 |
| L2 导入加载真实 `.env` | ✅ | `runCli` 导入不加载 dotenv，直接入口在 `main()` 中动态加载：`src/cli.ts:194-203`。当前 dist 导入探针为 `octoHostLoaded=false`；直接执行 dist 时确认 dotenv 已加载安全的指定 `.env.example`。 |

## 九项返工验收矩阵

| # | 状态 | 复核结论 |
|---|---|---|
| 1. env 原子替换 | ✅ | chmod/fsync/stat 均在 rename 前：`src/local-env.ts:326-358`。 |
| 2. dotenv replace/no-replace 矩阵 | ✅ | export、注释、引号、重复键及 CRLF 均有实现与测试：`src/local-env.ts:102-164`、`tests/preflight.test.ts:193-291`。 |
| 3. 隔离 shell `OCTO_*` | ✅ | 先删除继承值再读指定文件：`src/preflight.ts:68-83`。 |
| 4. 文件类型、祖先、SQLite/WAL/SHM 零生产写 | ✅ | `src/preflight.ts:127-166`、`:197-327`、`:391-468`。 |
| 5. canonical URL | ⚠️ | 上次 IPv6、缺 URL、最终值已修；非法/临时端口和脚本消费者仍不一致。 |
| 6. ntfy 缺 callback 写前失败 | ✅ | 检查发生在 secret 生成和写入前：`src/local-env.ts:481-517`。 |
| 7. launchd preflight 顺序及 status | ✅ | install 先 preflight：`scripts/launchd.mjs:154-185`；status 只输出摘要：`:223-248`。 |
| 8. Web ID 熵与旧 key | ✅ | 完整 UUID、96-bit fallback、旧 key 复用及无 Crypto 错误：`web/device-id.js:1-42`。 |
| 9. 输出和错误路径脱敏 | ⚠️ | 仍存在 L1 的 URI/Windows/native-stack 反例。 |

## P0 总体矩阵

| P0 项 | 状态 | 结论 |
|---|---|---|
| P0.1 Web device ID 与诊断 | ✅ | ID、fallback、诊断、重置、旧 key 和安全 DOM 均实现并覆盖。 |
| P0.2 真实浏览器 smoke | ✅ | `tests/browser.test.ts:140-343` 覆盖真实 Chromium pairing、visible、reply、read、reload、离线变化后 reconnect sync 及 fallback。 |
| P0.3 配置、preflight、launchd | ⚠️ | 主体完成，但 M1、M2、L1、L2 尚未闭合。 |

## 门禁与只读证据

指定 host evidence 记录：

- `CI=true pnpm test:browser` 连续三次退出 0，每次 1 file / 2 tests。
- `CI=true pnpm gate` 退出 0：
  - ESLint、typecheck 通过；
  - Node：10 files / 82 tests；
  - Browser：1 file / 2 tests；
  - E2E：passed，离线收敛为 true，reply side effect 为 false；
  - production build 通过。

本会话只读静态检查：

```text
git diff --check                         exit 0
./node_modules/.bin/tsc --noEmit         exit 0
./node_modules/.bin/eslint .             exit 0
node --check scripts/redact-paths.mjs    exit 0
node --check scripts/launchd.mjs         exit 0
```

依题意未重跑会创建临时 DB、浏览器 profile、监听端口或重写 dist 的完整 gate；完整门禁结论以指定 host evidence 为证。

## 最终判定

**REJECT。**

需先关闭两个 Medium 配置边界和两个 Low 但明确违反验收语义的输出/消费者问题，再进行新的零上下文只读复审。