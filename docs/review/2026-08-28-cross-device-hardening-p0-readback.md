# P0.1–P0.3 独立实施 readback

## TL;DR

结论：**0 ✅ / 3 ⚠️ / 0 ❌ / 0 🔀**。

- P0.1 主体已实现，专项单测通过；但首选 `randomUUID()` 路径只保留约 44 bit 随机量。
- P0.2 测试代码确实启动 Playwright Chromium 并导航产品页，不是 raw `ws`；reply 安全不变量也成立。但当前只读沙箱无法启动 Vitest/Chromium，因此不能判定真实浏览器门禁已绿。
- P0.3 有两项高严重度缺陷：env 生成器会在合法 dotenv 语法下违背“不覆盖/正确轮换”，launchd preflight 又可能验证继承自安装 shell 的配置而非 launchd 实际使用的 `.env`。
- `CI=true pnpm gate` **退出 1**。失败点是只读沙箱禁止 Vitest 创建临时文件，不是测试断言失败；但按证据纪律，全门禁仍只能记红/未验证。
- 共发现：**2 高 / 3 中 / 2 低**。按全局规则，这是首轮红灯，应退回原实施会话按修复清单返工。

本轮未修改工作树。

## 审查坐标与改动面

- 分支：`feat/tab5-firmware`
- merge-base：`876c08db220f24838f4bfac42b880b9b7fcb7d05`
- HEAD：`7ab4349e538870bae1c116e9d782e125fff55b2d`
- `main..HEAD`：4 个真实提交：
  - `7ab4349` docs: 完成 full v1 对账收口
  - `4b89195` fix: 强制事件关联标识贯穿契约
  - `9abd41b` feat: 完成部署运维与安全 source hook
  - `e1e7d99` feat: 实现 Tab5 双阶段固件与配套 C6 构建
- 当前 P0 实施全部未提交；暂存区为空。
- 相对 HEAD：14 个已跟踪修改、11 个未跟踪文件；已跟踪部分为 `388 insertions / 57 deletions`。
- 仓库内未找到额外 `AGENTS.md`，实际生效的是全局指令。
- 审查前后 `git status` 一致。

## P0.1–P0.3 对账台账

| 计划项 | 状态 | 独立判断 |
|---|---|---|
| P0.1 Web device ID 与诊断 | ⚠️ | fallback 使用 12 byte `getRandomValues()`、持久化、明确无 Crypto 错误、诊断 UI、确认后重置及旧 key 兼容均已实现；6 个专项单测真实通过。但首选 UUID 被截到 12 个字符，仅留下约 44 bit 随机量，弱于 fallback。完整 gate 未绿。 |
| P0.2 真实浏览器 smoke | ⚠️ | `tests/browser.test.ts:132-294` 导入 Playwright `chromium`，以 port 0 和临时 DB/JSONL 启动 Gateway，并在 `:145`、`:271` 用 `page.goto(address.url)` 加载真实产品页；覆盖 pairing、visible、reply、read、reload、reconnect/sync 及 fallback。`package.json:24,26` 已纳入 gate。代码层无 raw-ws 冒充，但本会话无法真正启动 Chromium，故不能给 ✅。 |
| P0.3 本地配置与 preflight | ⚠️ | 独立强 secret、600 mode、只读 SQLite 检查、launchd preflight 顺序和覆盖保护主体存在；但 env round-trip、配置一致性、权限判定和 launchd 配置来源仍有实质缺陷，其中两项为高严重度。 |

## Findings

### 高：env 生成器不具备 dotenv 兼容的“不覆盖/轮换”语义

证据：

- `src/local-env.ts:58-72` 自定义解析器不支持 dotenv 的 `export`、行尾注释等语法。
- `src/local-env.ts:86-95` 会重新序列化所有识别到的键值行。
- `src/local-env.ts:103-119` 永远操作第一个重复键；dotenv 实际以最后一个键为有效值。
- 实际内存文件系统复现输出：

```json
{
  "export_no_replace_changed_effective_value": true,
  "inline_comment_changed_effective_value": true,
  "duplicate_replace_left_effective_old_value": true,
  "cli_output_contains_path": true
}
```

影响：

- 默认非 `--replace` 调用可能改变已有有效 secret 或 ntfy 值。
- `--replace` 在重复键场景可能没有轮换真正生效的 secret。
- 可能导致现有客户端失效，或 owner 以为完成轮换但旧凭据仍有效。

### 高：launchd preflight 可能验证错误的配置来源

证据链：

- `src/preflight.ts:213-220` 将 `.env` 加载进已有 `process.env`，没有隔离或覆盖继承值。
- `scripts/launchd.mjs:136-139` 将安装 shell 的完整环境传给 preflight。
- launchd plist 只显式提供 `NODE_ENV`；正式进程由 `src/index.ts:1-6` 重新读取 `.env`。
- 最小复现：

```json
{
  "dotenv_default_kept_inherited_source": true,
  "canonical_config_passed_shadowed_values": true
}
```

因此，若安装 shell 已导出合法 `OCTO_*`，但 `.env` 缺失或含无效值，preflight 可以通过，而 launchd 启动后的 Gateway 仍可能失败。当前实现不能保证“安装前验证的就是将来运行的配置”。

### 中：权限和备份前置检查会接受不可用路径

`src/preflight.ts:44-45` 只检查 group/other 权限为零，没有确认 owner 的读、写、执行权限；`devices` 也只做存在性检查，`backup_prereq` 只检查脚本存在和目录是否“不过宽”。

实际内存复现：

```json
{
  "zero_owner_permission_env_accepted": true,
  "zero_owner_permission_runtime_paths_accepted": true,
  "zero_owner_permission_backup_dir_accepted": true
}
```

即 mode `000` 的 env、运行文件和备份目录都可被判为 OK。启动或备份仍会失败，未达到“权限问题在启动/install 前失败”的要求。

### 中：生成器能产出内部不一致或不可启动的 profile

两个实际复现：

```json
{
  "requested_port_written": true,
  "generated_url_matches_requested_port": false
}
```

只传 `--port` 时，`OCTO_PORT` 更新，但 `OCTO_URL` 仍使用默认端口；preflight 的 canonical `loadConfig()` 又不读取 `OCTO_URL`，因此可能错误放行，CLI/Mac Surface 随后连接错误服务。

```json
{
  "existing_ntfy_preserved": true,
  "callback_secret_generated": false,
  "generated_config_passed_canonical_load": false
}
```

已有 ntfy 配置但没有 callback base 时，默认生成器保留 ntfy，却不生成 callback secret，最终配置不能通过同一个 canonical `loadConfig()`。

### 中：运行中的 launchd 服务会阻断文档所述 `install --replace`

`src/preflight.ts:66-92` 要求端口可绑定；`scripts/launchd.mjs:165` 在任何 bootout 前运行 preflight。若已有 Gateway 正占用同一端口，`install --replace` 会在保存 plist/bootout 前因端口占用失败。

安全顺序是正确的，但当前 runbook 没有要求先显式停止旧服务，也没有让 preflight 区分“同一已安装服务”与未知占用者，导致正常升级路径不可用。

### 低：首选 UUID 路径只保留约 44 bit 随机量

`web/device-id.js:20-21` 使用：

```js
cryptoImpl.randomUUID().slice(0, 12)
```

12 个字符中包含一个连字符，实际只有 11 个十六进制字符，即约 44 bit。真实复现输出：

```json
{"preferred_path_random_bits_retained":44,"fallback_required_bits":96}
```

设备 ID 不是认证 secret，因此风险主要是身份碰撞和配对拒绝，但首选路径不应显著弱于 96-bit fallback。

### 低：env 成功输出可能泄露绝对路径

`src/local-env.ts:216-223` 将 `path: envFile` 原样写入 JSON。实际复现确认 `cli_output_contains_path=true`。这违反“输出只列键名/状态”的计划口径；若传入绝对路径，还会进入日志或 evidence。

## 正向安全证据

- 独立 secret、强度、成功输出不含值、600 mode：

```json
{
  "three_unique_secrets": true,
  "all_secrets_64_hex": true,
  "output_contains_no_secret_value": true,
  "requested_mode_600": true
}
```

- 坏 SQLite 被只读拒绝，检查没有改变文件或创建生产路径：

```json
{
  "corrupt_sqlite_rejected": true,
  "inspected_file_unchanged": true,
  "production_path_not_created": true
}
```

- reply 实际服务调用结果：

```json
{
  "side_effect_allowed": false,
  "destination_is_test_inbox": true,
  "stored_only_in_test_inbox": true
}
```

对应代码为 `src/activity-service.ts:161-198`；Gateway 和 E2E 还分别在 `tests/gateway.test.ts:189-200`、`scripts/e2e.ts:168-181` 断言同一不变量。未发现 reply 接入 shell、agent 或 tool 的调用链。

- launchd 顺序测试真实通过：`tests/ops.test.ts:153-219`。
- 原覆盖保护仍存在于 `scripts/launchd.mjs:89-106`；对已存在目标的只读验证返回退出码 1，并要求显式 `--replace`。

## 门禁结果

以下摘录仅把绝对路径替换为 `[repo]` 或 `[tmp]`。

### `git diff --check`

```text
$ git diff --check HEAD --
exit_code=0
```

未跟踪文件另行逐一运行 `git diff --no-index --check`：

```text
untracked_whitespace_diagnostics=none
```

### 静态门禁

```text
$ ./node_modules/.bin/eslint .
exit_code=0

$ ./node_modules/.bin/tsc --noEmit
exit_code=0

$ ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json
exit_code=0
```

三条命令均无 stdout/stderr。

### Web device ID 专项

```text
Test Files  1 passed (1)
Tests       6 passed (6)
exit_code=0
```

### launchd 顺序专项

```text
Test Files  1 passed (1)
Tests       1 passed | 3 skipped (4)
exit_code=0
```

### 正式 gate

```text
$ CI=true pnpm gate
$ eslint .
$ tsc --noEmit
$ vitest run
Error: EPERM: operation not permitted, open
'[repo]/node_modules/.vite-temp/vitest.config.ts....mjs'
[ELIFECYCLE] Command failed with exit code 1.
```

结论：`lint`、`typecheck` 已执行并通过；`pnpm test` 在载入配置前被只读沙箱阻止。`test:browser`、`e2e`、`build` 因 shell 短路未执行。正式 gate 为红，不能记绿。

### 真实浏览器门禁

```text
$ CI=true pnpm test:browser
Error: EPERM: operation not permitted, open
'[repo]/node_modules/.vite-temp/vitest.browser.config.ts....mjs'
exit_code=1
```

进一步核对：

```text
configured_browser_binary_present=true
configured_chromium_launch=failed:
browserType.launch: EPERM: operation not permitted, mkdtemp '[tmp]/playwright-artifacts-...'
```

因此本会话没有取得“Chromium 实际启动且退出 0”的运行证据。

## 修复清单

1. 用与 dotenv 一致的解析规则修改 env 工具；未修改行必须原样保留。覆盖/轮换应按最后有效键处理并清除歧义重复项。
2. 增加 `export`、行尾注释、引号、空白、重复键、CRLF 的“不覆盖/replace”测试。
3. launchd preflight 使用隔离环境，只从 launchd 实际将读取的 `.env` 构造 `loadConfig()` 输入；增加“shell 值合法但文件无效必须失败”的测试。
4. 权限检查同时验证文件类型、owner 所需权限、devices 可读、DB/日志可写、目录可遍历写入、WAL/SHM 和备份目录前置条件。
5. 生成器在 host/port 改变时同步生成或强制要求匹配的 `OCTO_URL`；preflight 增加 URL 与监听端点一致性检查。
6. 已启用 ntfy 而缺 callback base 时，在落盘前明确失败并要求 `--callback-base`；提供后生成独立 callback secret。
7. 为运行中的 launchd 更新设计明确流程：显式停服后 preflight，或识别同 label 的健康旧实例；补 `install --replace` 集成测试。
8. UUID 首选路径保留完整 UUID，或标准化为至少 96 bit；旧 localStorage ID 继续直接复用。
9. env CLI 成功/错误输出移除或脱敏路径，只保留状态、键名和 mode。
10. 在允许临时文件、端口和 Chromium 的独立终端重新运行 `CI=true pnpm gate` 与 `CI=true pnpm test:browser`；两者退出 0 后才能将 P0.1/P0.2/P0.3 升为 ✅。