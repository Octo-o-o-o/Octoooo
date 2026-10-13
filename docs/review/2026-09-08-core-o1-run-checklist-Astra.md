# CORE O1 可审阅运行准备清单

日期：2026-09-08。只准备、不执行。人的维护偏好、收益与继续使用意愿**不得代填**。
精确清理对象若不能安全确定则写「未确认、不执行」。软件候选 ≠ 已可运行。

## 1. 试用边界（合同要求，参数待确认）

| 项 | 状态 |
| --- | --- |
| 单主机 | 待确认（目标主机 / 运行用户未由 owner 指定） |
| 单来源 | 待确认；软件侧示例为 Claude Code `permission_prompt`，真实 settings 未绑定 |
| 两个 Web 端 | 待确认（两台真实设备，不是两个浏览器测试 context） |
| 一个通知通道 | 待确认（Mac 或 ntfy；未验系统重连打扰） |

## 2. 精确清理 ID

**未确认、不执行。** 本会话未读真实运行库正文或设备 ID，不得按历史 `s2gate-*` 前缀拼造 revoke/dismiss 对象。授权运行窗口需对照当时任务回执 / 创建记录列出精确 ID 与理由。

## 3. cutover / 部署参数

| 参数 | 状态 |
| --- | --- |
| 目标主机 / 用户 / host / port / URL / 路径 | 待确认 |
| inventory / data / log | 待确认；软件默认 `devices.yaml`、临时测试路径，不是生产路径 |
| cutover 是否结束 | 未读真实 cutover 控制面；**未确认** |
| 端口冲突时 | 不杀其它服务；不改项目默认端口 |

只读真实配置元信息不是本清单必要条件；本次如实缺失。

## 4. 备份与回退（可审阅模板；unknown 仍明确）

只给草稿，**不执行**真实主机操作。入口用仓库现有 `pnpm env:init` / `pnpm preflight` / `pnpm backup` / `pnpm launchd`。
下列占位符未由 owner 指定则保持 unknown，不得用历史前缀或本机路径填入。

| 占位符 | 含义 | 状态 |
| --- | --- | --- |
| `<REPO>` | 目标仓库工作副本绝对路径 | unknown |
| `<ENV_FILE>` | 运行 env 文件，默认 `<REPO>/.env` | unknown；须已 gitignore 且权限 600 |
| `<BACKUP_DIR>` | `OCTO_BACKUP_DIR`，默认 `backups` | unknown |
| `<DB_PATH>` | `OCTO_DB_PATH`，默认 `data/octoooo.sqlite` | unknown |
| `<EVENT_LOG>` | `OCTO_EVENT_LOG`，默认 `logs/events.jsonl` | unknown |
| `<INVENTORY>` | `OCTO_DEVICES_PATH`，默认 `devices.yaml` | unknown |
| `<OCTO_HOST>` | `OCTO_HOST`，默认 `127.0.0.1` | unknown；须与 URL host 一致 |
| `<OCTO_PORT>` | `OCTO_PORT`，默认 `8787` | unknown；须与 URL port 一致，非默认端口不可省略 |
| `<OCTO_URL>` | `OCTO_URL`，默认 `http://127.0.0.1:8787` | unknown；须与 HOST/PORT 指向同一监听端点 |
| `<VERIFIED_BACKUP>` | 已 `pnpm backup verify` 通过的一组目录 | unknown；恢复前必须先 verify |
| `<PREPARED_RESTORE>` | `pnpm backup prepare-restore` 输出的新目录，必须尚不存在 | unknown；旧备份不直接上线 |
| `<RESCUE_DIR>` | 停机后本机救援目录 | unknown；恢复失败时反向移回 |

### 4.1 停止服务

```sh
# 仅当该主机确已用 launchd 安装本服务。未安装则跳过，不杀未知占用端口的进程。
cd <REPO>
pnpm launchd status
pnpm launchd stop
pnpm launchd status   # 预期无法 print 到 running pid；若仍 running 则中止后续步骤
```

未安装 launchd 时的前台进程：**未确认、不执行**。不得对未知 PID 执行 kill。

### 4.2 隔离救援备份（真实窗口前）

实际入口：`pnpm preflight` → `tsx src/preflight.ts`；`pnpm backup` → `node scripts/backup.mjs`。
`preflight --env-file` **只影响该子进程**（`src/preflight.ts` `buildIsolatedEnv` 会剥掉继承的 `OCTO_*` 再读文件）。后续 `backup` 不会继承这次预检环境。
`backup` 通过 `src/runtime-env.ts` 的 `DOTENV_CONFIG_PATH`（缺省 `<REPO>/.env`）选文件，且 **不会覆盖进程里已有的 `OCTO_*`**。因此每个需要读配置的命令都要指向同一 `<ENV_FILE>`，并先 `unset` 当前 shell 的 `OCTO_*`，避免预检 A、备份 B。

`pnpm backup` JSON 的 `.backup` **已经是完整绝对目录**（`src/backup.ts` `createBackup` 返回值）。`verify` 直接用该路径，不要再拼 `<BACKUP_DIR>/`。

本段是可审阅模板，**不是**授权执行真实主机操作。下列命令可用合成临时 env / 双 inventory 核验选对备份对象；真实参数仍 unknown。

```sh
cd <REPO>
# 确认 <ENV_FILE> 存在、已被 gitignore、权限 600。不要覆盖已有 .env。
# pnpm env:init                  # 仅当 <ENV_FILE> 尚不存在

# 卸掉当前 shell 中可能指向另一套路径的 OCTO_*，再让同一文件生效。
unset OCTO_DB_PATH OCTO_EVENT_LOG OCTO_DEVICES_PATH OCTO_BACKUP_DIR OCTO_BACKUP_KEEP \
      OCTO_HOST OCTO_PORT OCTO_URL OCTO_SOURCE_TOKEN OCTO_OWNER_TOKEN \
      OCTO_NTFY_SERVER OCTO_NTFY_TOPIC OCTO_NTFY_TOKEN OCTO_NTFY_PRIORITY \
      OCTO_CALLBACK_BASE_URL OCTO_CALLBACK_SECRET OCTO_NODE_PATH

export DOTENV_CONFIG_PATH=<ENV_FILE>

pnpm preflight -- --env-file "$DOTENV_CONFIG_PATH"

# 直接调用同一脚本，避免 pnpm 的运行日志混入待解析 JSON；.backup 已是绝对路径。
backup_json=$(node scripts/backup.mjs)
backup_dir=$(printf '%s' "$backup_json" | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>{const j=JSON.parse(s);if(typeof j.backup!=="string"||!j.backup.startsWith("/")) process.exit(2);process.stdout.write(j.backup)})')
pnpm backup verify "$backup_dir"
```

`pnpm backup` 会把实际 `OCTO_DEVICES_PATH` 复制为 bundle 内 `devices.yaml`，并包含 `octoooo.sqlite`、`events.jsonl`、三份 contract schema。verify 输出必须含 `"status":"verified"`，且 `"backup"` 等于上面的 `$backup_dir`。

`pnpm launchd` 安装预检固定读取 `<REPO>/.env`（`scripts/launchd.mjs` `--env-file` 写死该路径），**没有**自定义 env-file 参数。若试用 `<ENV_FILE>` 不是 `<REPO>/.env`，不要用 launchd install 指向另一套数据；未确认、不执行。

额外救援副本（与 backup bundle 分开，供回滚）：

```sh
rescue_dir=$(mktemp -d "<RESCUE_DIR>.XXXXXX")
# 路径按 <ENV_FILE> 的 OCTO_* 替换，不要假设默认。
test -e <DB_PATH> && mv <DB_PATH> "$rescue_dir/octoooo.sqlite"
test -e <DB_PATH>-wal && mv <DB_PATH>-wal "$rescue_dir/octoooo.sqlite-wal"
test -e <DB_PATH>-shm && mv <DB_PATH>-shm "$rescue_dir/octoooo.sqlite-shm"
test -e <EVENT_LOG> && mv <EVENT_LOG> "$rescue_dir/events.jsonl"
test -e <INVENTORY> && cp -p <INVENTORY> "$rescue_dir/devices.yaml"
chmod 700 "$rescue_dir"
```

### 4.3 还原 DB + JSONL + inventory

必须先 `pnpm backup verify <VERIFIED_BACKUP>`。`<VERIFIED_BACKUP>` 就是 §4.2 解析出的绝对 `$backup_dir`，不要再拼 `<BACKUP_DIR>`。同一组文件，不要混用不同 backup 目录。

```sh
cd <REPO>
unset OCTO_DB_PATH OCTO_EVENT_LOG OCTO_DEVICES_PATH OCTO_BACKUP_DIR OCTO_BACKUP_KEEP \
      OCTO_HOST OCTO_PORT OCTO_URL OCTO_SOURCE_TOKEN OCTO_OWNER_TOKEN
export DOTENV_CONFIG_PATH=<ENV_FILE>
pnpm backup prepare-restore <VERIFIED_BACKUP> <PREPARED_RESTORE>
install -m 600 <PREPARED_RESTORE>/octoooo.sqlite <DB_PATH>.restore
install -m 600 <PREPARED_RESTORE>/events.jsonl <EVENT_LOG>.restore
install -m 600 <VERIFIED_BACKUP>/devices.yaml <INVENTORY>.restore
mv <DB_PATH>.restore <DB_PATH>
mv <EVENT_LOG>.restore <EVENT_LOG>
mv <INVENTORY>.restore <INVENTORY>
chmod 600 <DB_PATH> <EVENT_LOG> <INVENTORY>
```

2026-09-13 修订：必须使用净化副本，全部恢复设备的旧凭据/授权、配对 challenge、sync cursor 和推送注册已失效；启动后 owner 重新配对授权。原备份及 JSONL 历史不改写。

SQLite sidecar：若救援时已移走 `-wal`/`-shm`，不要把另一组 sidecar 配到新 DB。缺 sidecar 时由 SQLite 自行创建。

### 4.4 权限 / sidecar / 服务状态核验

```sh
stat -f '%Lp %N' <DB_PATH> <EVENT_LOG> <INVENTORY> <BACKUP_DIR>
# 文件 600，备份根与 data/logs 目录 700
ls -l <DB_PATH>-wal <DB_PATH>-shm 2>/dev/null || true
sqlite3 <DB_PATH> 'PRAGMA integrity_check;'
pnpm launchd start          # 仅当原先由 launchd 托管
pnpm launchd status
curl --fail --silent <OCTO_URL>/health
```

失败时保持服务停止，把 §4.2 救援目录中的原文件反向移回，再 start 并重做本节核验。不要在运行中混用不同 backup 组。

### 4.5 恢复原流程

核验通过后，按试用前的通知路径继续（原 Agent 提示仍保留，直到 owner 确认可切）。不新增定时备份服务。

## 5. hook 合并 / 卸载草稿

真实 settings **未编辑**。上游 `async: true` 已从本机安装 `@anthropic-ai/claude-code@2.1.259` 的 `bin/claude.exe` 内嵌 command-hook schema（`async:M().optional().describe("If true, hook runs in background without blocking")`）核到；真实 Notification 触发与异步丢送窗口仍未验。

**不要**把 `SessionEnd`、idle、Stop 绑进首轮。token 不写入 JSON。

环境（启动 Claude Code 的 shell，不写进 settings）。`permission-prompt.mjs` 只读 **当前进程** `process.env`，经 `scripts/endpoint.mjs` 校验 `OCTO_HOST` / `OCTO_PORT` / `OCTO_URL`；**不会**自动加载自定义 `.env` 或 `DOTENV_CONFIG_PATH`。只设 `OCTO_URL` 时，未导出的 HOST/PORT 会落到默认 `127.0.0.1:8787`，合法非默认端口会在发送前被拒绝。

```sh
export OCTOOOO_ROOT=<REPO>          # unknown
export OCTO_HOST=<OCTO_HOST>        # 须与 URL host 一致；loopback 例 127.0.0.1
export OCTO_PORT=<OCTO_PORT>        # 须与 URL port 一致；非默认端口必须显式导出
export OCTO_URL=<OCTO_URL>          # 例 http://127.0.0.1:<OCTO_PORT>
export OCTO_SOURCE_TOKEN=<same-strong-source-token-as-Octoooo>  # 不写入文件
# 仅当 OCTO_HOST 为 0.0.0.0 或 ::（监听所有网卡，非 loopback）时需要：
# export OCTO_ALLOW_REMOTE=true
```

### 5.1 合并：只追加本次 `permission_prompt` command

本次绑定（必须整条全等，不能 substring）：

```json
{
  "type": "command",
  "command": "node \"${OCTOOOO_ROOT}/examples/claude-code/hooks/permission-prompt.mjs\"",
  "timeout": 10,
  "async": true
}
```

若目标 settings **已经含有完全相同**的 `Notification` / `matcher=permission_prompt` / 上述 command 条目，本次**不新增**。卸载时也视为 preexisting，**不删除**（那不是本次加入的）。

若尚无 `hooks.Notification`，合并后应等价于：

```json
{
  "hooks": {
    "Notification": [
      {
        "matcher": "permission_prompt",
        "hooks": [
          {
            "type": "command",
            "command": "node \"${OCTOOOO_ROOT}/examples/claude-code/hooks/permission-prompt.mjs\"",
            "timeout": 10,
            "async": true
          }
        ]
      }
    ]
  }
}
```

若已有 `matcher === "permission_prompt"` 的 object，只把本次 command **追加进该 object 的 `hooks[]`**，保留同组其它 command。若只有其它 matcher（例如 `idle_prompt`），保留它们，再追加一个 `permission_prompt` object。不要整段替换 `hooks` 或整个 `Notification` 数组。

`SessionEnd` 示例不得并入。其它已有事件（`PreToolUse` 等）原样保留。

### 5.2 卸载：只移除本次新增的 `hooks[]` 成员

精确匹配（四项全等才删该 command，不删 matcher object 里其它 command）：

- 位于 `hooks.Notification` 数组；
- 所在 object 的 `matcher === "permission_prompt"`；
- `type === "command"` 且 `command` 与 §5.1 字符串全等（不要 `includes` / substring）；
- `timeout === 10` 且 `async === true`。

不要删除：

- 同一 `hooks[]` 里其它 command（即使 command 包含相近路径）；
- 同一 `Notification` 数组里其它 matcher；
- 其它事件名下的 hook；
- 安装前已存在的完全相同条目（见 preexisting）。

若该 matcher 的 `hooks[]` 删空，再删除这个 matcher object；若 `Notification` 数组因此为空，可删除该键。其它 matcher / 事件保持不动。

可在临时文件执行的函数（不写真实 settings）：

```js
const PERMISSION_PROMPT_BINDING = {
  type: "command",
  command: 'node "${OCTOOOO_ROOT}/examples/claude-code/hooks/permission-prompt.mjs"',
  timeout: 10,
  async: true,
};

function hookEquals(hook, expected) {
  return (
    hook !== null &&
    typeof hook === "object" &&
    hook.type === expected.type &&
    hook.command === expected.command &&
    hook.timeout === expected.timeout &&
    hook.async === expected.async
  );
}

function alreadyHasBinding(settings, expected = PERMISSION_PROMPT_BINDING) {
  const items = settings?.hooks?.Notification ?? [];
  return items.some(
    (item) =>
      item?.matcher === "permission_prompt" &&
      Array.isArray(item.hooks) &&
      item.hooks.some((hook) => hookEquals(hook, expected)),
  );
}

function installPermissionPromptHook(settings, expected = PERMISSION_PROMPT_BINDING) {
  const next = structuredClone(settings);
  if (alreadyHasBinding(next, expected)) return { settings: next, added: false };
  if (next.hooks === undefined || next.hooks === null || typeof next.hooks !== "object") {
    next.hooks = {};
  }
  if (!Array.isArray(next.hooks.Notification)) next.hooks.Notification = [];
  let matcher = next.hooks.Notification.find((item) => item?.matcher === "permission_prompt");
  if (matcher === undefined) {
    matcher = { matcher: "permission_prompt", hooks: [] };
    next.hooks.Notification.push(matcher);
  }
  if (!Array.isArray(matcher.hooks)) matcher.hooks = [];
  matcher.hooks.push({ ...expected });
  return { settings: next, added: true };
}

function uninstallPermissionPromptHook(
  settings,
  expected = PERMISSION_PROMPT_BINDING,
  preexisting = false,
) {
  const next = structuredClone(settings);
  if (preexisting) return { settings: next, removed: false };
  const items = Array.isArray(next.hooks?.Notification) ? next.hooks.Notification : [];
  for (const item of items) {
    if (item?.matcher !== "permission_prompt" || !Array.isArray(item.hooks)) continue;
    item.hooks = item.hooks.filter((hook) => !hookEquals(hook, expected));
  }
  if (next.hooks && Array.isArray(next.hooks.Notification)) {
    next.hooks.Notification = next.hooks.Notification.filter((item) => {
      if (item?.matcher !== "permission_prompt") return true;
      return Array.isArray(item.hooks) && item.hooks.length > 0;
    });
    if (next.hooks.Notification.length === 0) delete next.hooks.Notification;
  }
  return { settings: next, removed: true };
}
```

混合 matcher 合成样例（卸载后应只少本次 command）：

```json
{
  "hooks": {
    "Notification": [
      {
        "matcher": "permission_prompt",
        "hooks": [
          {
            "type": "command",
            "command": "node \"${OCTOOOO_ROOT}/examples/claude-code/hooks/permission-prompt.mjs\"",
            "timeout": 10,
            "async": true
          },
          { "type": "command", "command": "echo keep-sibling", "timeout": 5 }
        ]
      },
      {
        "matcher": "idle_prompt",
        "hooks": [{ "type": "command", "command": "echo idle" }]
      }
    ],
    "PreToolUse": [
      { "matcher": "*", "hooks": [{ "type": "command", "command": "echo pre" }] }
    ]
  }
}
```

卸载后 `permission_prompt.hooks` 只剩 `echo keep-sibling`；`idle_prompt` 与 `PreToolUse` 不变。


## 6. 维护责任与检查节奏

| 项 | 状态 |
| --- | --- |
| 维护负责人 | 待 owner 确认 |
| 检查节奏 | 待确认；建议模板：试用开始与结束各备份一次，不可替代数据前再定周期 |
| 数据增长记录 | 模板见下；起止 DB/JSONL/备份大小待实测 |

## 7. 收益 / 成本记录模板（空，待试用填写）

- 实际收益实例：
- 减少的反复检查 / 漏处理：
- 新增重复提醒次数：
- 解锁与找到原会话的步骤：
- 维护时间：
- 数据增长（DB / JSONL / 备份起止）：
- 成本是否可接受、是否愿继续：

无样本则价值未验证。有收益且 owner 认为成本可接受并愿继续，才建议扩围；否则保留修复、先定位成本。

## 8. 退出（可审阅模板）

真实窗口、主机、精确清理 ID 仍 **未确认、不执行**。

1. 按 §5.2 只移除本次 `permission_prompt` command hook item；保留其它 hooks。
2. 若本窗口确已 `pnpm launchd install`：

```sh
cd <REPO>
pnpm launchd stop
pnpm launchd status    # 预期不再 running
# 仅当 owner 明确要求卸掉 LaunchAgent 时：
# pnpm launchd uninstall   # 不删仓库、.env、DB、JSONL、备份
```

   未安装则跳过。不要 `bootout` 其它 label。
3. 保留 `<DB_PATH>`、`<EVENT_LOG>`、`<INVENTORY>`、`<BACKUP_DIR>` 与 §4.2 救援目录。原 Agent / 系统通知流程不因本服务停止而自动恢复配置；owner 自行继续使用原通道。
4. 数据删除、revoke/dismiss 精确 ID：**未确认、不执行**。不得按 `s2gate-*` 或其它历史前缀批量处理。

## 9. 判定

本清单**可审阅、不可执行**。缺确认项：主机、用户、URL、精确清理 ID、维护负责人、检查节奏、通知通道、两个真实 Web 端、cutover 状态。不把本文件写成 `SOFTWARE_READY` 或 O1 已完成。
