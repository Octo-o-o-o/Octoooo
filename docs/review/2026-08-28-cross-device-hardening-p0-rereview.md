# P0 返工独立 readback

结论：**P0 当前不可接受，修复清单 1–9 并未全部修对。**

台账为 **3 ✅ / 6 ⚠️ / 0 ❌**；发现 **0 高 / 5 中 / 3 低**。其中 **2、4、5、7、9 属于同一修复条目的第二次红灯**。按全局规则，不应再退回原实施会话继续返工，应以本报告和原计划启动新的零上下文实施会话。

本轮纯只读，未修改工作树，未读取或输出真实 `.env` 值，未接触 Grok 事件流或实施推理。按要求报告未落盘。

## 审查坐标

- 分支：`feat/tab5-firmware`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- `main..HEAD`：4 个真实提交：
  - `7ab4349 docs: 完成 full v1 对账收口`
  - `4b89195 fix: 强制事件关联标识贯穿契约`
  - `9abd41b feat: 完成部署运维与安全 source hook`
  - `e1e7d99 feat: 实现 Tab5 双阶段固件与配套 C6 构建`
- 相对 HEAD：14 个已跟踪修改、13 个未跟踪文件；暂存区为空。
- 已跟踪 diff：`479 insertions / 59 deletions`。
- 审查前后 `git status` 一致。
- 仓库内无额外 `AGENTS.md`，实际读取并遵守全局 `~/.codex/AGENTS.md`。

## 修复清单 1–9 台账

| # | 状态 | 复核结论 |
|---|---|---|
| 1 | ⚠️ | dotenv 有效值、原行保留、最后重复键 replace 均已修对；但写入只有“内容 rename 原子性”，`rename` 后 `chmod` 失败会在报错同时留下已轮换的新配置，事务语义不原子。属于新红。 |
| 2 | ⚠️ **第二次红** | 产品代码在内存复现中能正确处理 export/注释/引号/空白/重复键/CRLF 的 replace，但正式测试只完整覆盖 no-replace；replace 仅覆盖重复键，没有覆盖其余语法矩阵。 |
| 3 | ✅ | `buildIsolatedEnv()` 会删除继承环境中的全部 `OCTO_*`，再从指定文件加载；launchd 显式传实际 `.env`。合法 shell 值不能蒙混。 |
| 4 | ⚠️ **第二次红** | owner 权限、既有普通文件、WAL/SHM、备份目录的主体检查已加入；但 env 类型检查发生在读取之后、缺失 DB/log 目录不检查最近可写祖先，SQLite 检查也不能保证不创建 WAL/SHM 辅助文件。 |
| 5 | ⚠️ **第二次红** | 标准 IPv4 host/port 已同步和校验；但 helper 自己生成的 IPv6 URL 会被自己拒绝，并放行带错误 pathname 的 URL。 |
| 6 | ✅ | 已启用 ntfy 且缺 callback 时在任何写入前失败；补 callback 后生成独立 callback secret。内存故障注入确认原文件与临时文件均无变化。 |
| 7 | ⚠️ **第二次红** | `install --replace` 可放行健康 listener，但“同服务”只由任意 HTTP responder 返回 `status=ok` 判定；未核对 launchd label、plist 或服务身份，未知占用者可蒙混。 |
| 8 | ✅ | 首选路径保留完整 UUID，fallback 为 12 bytes/96 bit；旧 localStorage ID 原样复用。 |
| 9 | ⚠️ **第二次红** | 成功 JSON 已去掉路径；但带空格的绝对路径仍泄露片段，preflight 的 env 文件类型错误还会绕过 redactor 输出完整源码绝对路径栈。 |

## 中风险 findings

### M1：配置写入的失败语义仍不原子

[src/local-env.ts](../../src/local-env.ts#L310) 先写临时文件，再 `renameSync()`，随后才 `chmodSync()`；catch 只删除已经不存在的临时路径。

对当前构建物执行内存 fs 故障注入，令最终 `chmod` 失败：

```text
function_reported_failure=true
original_unchanged_after_failure=false
temp_left=false
```

因此不会出现半截文件，但可能出现“CLI 报失败、secret 实际已轮换”的状态；owner 重试会再次轮换并使客户端状态更难判断。

### M2：env 文件类型检查在真实 CLI 路径上不可达，并泄露路径

[buildIsolatedEnv()](../../src/preflight.ts#L63) 在读取前不验证普通文件；[CLI 入口](../../src/preflight.ts#L367) 先调用它，之后才有 [runPreflight 的类型检查](../../src/preflight.ts#L211)。

最小只读复现：

```text
$ node --import tsx src/preflight.ts -- --env-file web
exit_code=1
Error: EISDIR: illegal operation on a directory, read
    at buildIsolatedEnv ([repo]/src/preflight.ts:72:41)
```

这不是沙箱红灯。类型错误没有变成结构化 `env_file=failed`，且未经过路径脱敏。

### M3：运行路径与 WAL/SHM 检查仍会误放行或产生副作用

[assertPrivateIfExists()](../../src/preflight.ts#L119) 对不存在路径直接返回。因此 DB/log 的直接父目录不存在时，不会继续检查最近的已有祖先是否可遍历、可写。

只读复现把 DB/log 放到确认不可写的 `/System` 后代：

```json
{
  "system_ancestor_writable": false,
  "nonexistent_child_permissions_status": "ok"
}
```

此外，[assertSqlite()](../../src/preflight.ts#L184) 仅以 `readonly: true` 打开数据库，没有 immutable 或辅助文件前后核验。SQLite 官方说明：只读 WAL 数据库在目录可写时可以创建 `-wal`/`-shm`，所以当前实现不能保证 preflight 零写入。[SQLite 官方 WAL 文档](https://www.sqlite.org/wal.html)

现有测试没有 WAL/SHM 存在、缺失、错误类型或副作用用例。

### M4：URL 校验对受支持的 IPv6 错拒，对错误 path 错放

[urlMatchesListen()](../../src/local-env.ts#L140) 直接比较 `URL.hostname` 与未加括号的监听地址。真实输出：

```json
{
  "ipv4_self_url_matches": true,
  "ipv6_self_url_matches": false,
  "path_suffix_url_accepted": true
}
```

`OCTO_HOST=::1` 被 [loadConfig()](../../src/config.ts#L79) 接受，但 `listenUrl("::1")` 生成的 URL 会被 preflight 拒绝。

错误 path 更直接影响客户端：

```json
{
  "preflight_style_validator_accepts_path": true,
  "cli_requests_gateway_root": false,
  "cli_requests_nested_wrong_path": true
}
```

因为 [CLI](../../src/cli.ts#L59) 会把 `/v1/...` 拼到错误 path 后面。

### M5：`install --replace` 未证明占用者是同一 launchd 服务

[defaultPreflight()](../../scripts/launchd.mjs#L131) 只要是 replace 就传 `--allow-installed-listener`；[isHealthyOctoooo()](../../src/preflight.ts#L169) 仅验证 HTTP 200 和 `body.status === "ok"`，甚至不检查现有 health 中的 version。

内存模拟 `EADDRINUSE`，让无任何身份凭据的假 responder 返回 `status=ok`：

```json
{
  "responder_identity_proof_supplied": false,
  "generic_status_ok_allowed": true,
  "same_occupied_port_without_flag_failed": true
}
```

[现有测试](../../tests/preflight.test.ts#L289) 把一个手写 responder 命名为“既有 Octoooo”；所谓“未知占用者仍失败”只是关闭 allow flag 后重试同一 responder，并未测试未知者返回相同 health。

一旦误放行，[install()](../../scripts/launchd.mjs#L177) 会先备份/覆盖 plist，再 bootout/bootstrap；未知占用者仍占端口时，launchd 状态已改变而新 Gateway 无法启动。

## 低风险与覆盖缺口

- **L1，第二次红 #2**：[tests/preflight.test.ts](../../tests/preflight.test.ts#L95) 的 export/注释/引号/空白/CRLF 用例明确只有 no-replace；[replace 用例](../../tests/preflight.test.ts#L124) 只测重复键。虽然本会话内存执行当前构建物时全部行为为 true，正式回归门禁仍缺要求中的另一半矩阵。
- **L2，第二次红 #9**：带空格的虚拟绝对路径失败输出为 `...[path] With Space[path]...`，仍泄露路径片段。
- **L3**：[浏览器 reconnect 测试](../../tests/browser.test.ts#L209) 重启前后始终保留同一 DOM Activity，最后“reconnect sync”断言不要求离线期间状态发生变化，因此即使 reconnect 没收到新 sync 也可能通过。reload 已证明普通 sync，raw WS E2E 也覆盖离线收敛，所以这是浏览器层覆盖缺口，不是当前行为故障。

## 正向安全证据

内存执行当前 `initLocalEnv()` 构建物：

```json
{
  "no_replace": {
    "effective_source_unchanged": true,
    "owner_unchanged": true,
    "requested_port_not_applied": true,
    "export_line_preserved": true,
    "comment_quote_space_preserved": true,
    "duplicate_lines_preserved": true,
    "crlf_preserved": true,
    "output_has_no_path": true
  },
  "replace": {
    "source_rotated": true,
    "owner_rotated": true,
    "export_supported": true,
    "duplicate_removed": true,
    "quoted_spaced_port_replaced": true,
    "url_synchronized": true,
    "unrelated_line_preserved": true,
    "crlf_preserved": true,
    "output_has_no_path_or_values": true
  },
  "ntfy": {
    "failed_before_write": true,
    "original_unchanged": true,
    "no_temp_left": true
  }
}
```

ID、环境隔离及 reply 的只读复现：

```json
{
  "shell_octo_removed": true,
  "inherited_non_octo_kept": true,
  "random_uuid_bits_at_least_96": true,
  "fallback_bits": 96,
  "legacy_id_reused": true,
  "reply_side_effect_allowed_false": true,
  "reply_destination_test_inbox": true,
  "reply_count": 1
}
```

Reply 实际路径仍是 [ActivityService.recordReply()](../../src/activity-service.ts#L161) → SQLite `replies` → `test-inbox`；HTTP 与 WS 分别在 [gateway.ts](../../src/gateway.ts#L405) 和 [gateway.ts](../../src/gateway.ts#L510) 调用同一服务。未发现 shell、agent、tool 或 `child_process` 调用链。

## 门禁结果

本会话真实静态门禁：

```text
$ ./node_modules/.bin/eslint .
exit_code=0

$ ./node_modules/.bin/tsc --noEmit
exit_code=0

$ ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json
exit_code=0
```

正式 gate：

```text
$ CI=true pnpm gate
eslint: passed
tsc --noEmit: passed
vitest: startup failed
EPERM: operation not permitted, open '[repo]/node_modules/.vite-temp/...mjs'
exit_code=1
```

即便改用 `--configLoader native`，Vitest 仍在导入测试前因不能创建 `[tmp]/.../ssr` 失败，显示 `0 test`。这是**只读沙箱环境红灯**，不是断言或产品代码红灯。临时 HTTP listener 最小复现也被 sandbox 以 `EPERM` 禁止。

按你的要求对照 [host-gate-evidence](../../docs/review/2026-08-28-cross-device-hardening-p0-host-gate-evidence.md#L8)：

- 首轮主机 `CI=true pnpm gate`：退出 0，57 个 Node 测试、2 个 Chromium 测试通过；
- 返工后主机 `CI=true pnpm gate`：退出 0，68 个 Node 测试、2 个 Chromium 测试通过；
- E2E 与 build 均退出 0。

这些是指定证据文件中的主机客观记录，不冒充本会话命令。它们足以排除“测试 runner/Chromium 根本不能运行”，但无法推翻上述由真实代码与最小复现证明的逻辑红灯。

另：已跟踪 `git diff --check` 退出 0；未跟踪 host evidence 的 3 行 Markdown 尾部双空格会触发 whitespace 诊断，不影响产品行为。

## P0 接受判定

- P0.1 Web ID：**✅ 可接受**
- P0.2 真实浏览器：**⚠️ 主机 Chromium 已绿，但 reconnect sync 断言存在覆盖缺口**
- P0.3 本地配置/preflight/launchd：**⚠️ 不可接受**
- P0 总体：**不接受**

下一轮至少需关闭第二次红的 #4、#5、#7、#9，并补齐 #2 的正式测试矩阵；按全局处置规则，应换新的零上下文实施会话，不再沿用原实施会话。