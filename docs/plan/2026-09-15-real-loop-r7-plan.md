# Octoooo r7：从软件候选到真实日用闭环（2026-09-15）

> 地位：r6（[个人多端方案 §20](2026-09-09-personal-multi-surface-integration-plan.md)）的后续修订。r6 定义了合同与六阶段；截至 `50b1534`，核心软件竖切、Web/Tab5/Passport、语音助手与注意力桥接已在主线，门禁全绿。r7 只回答一个问题：**离“真实来源 → 一个核心 → 多台真实设备看到同一份任务/事项/用量，跨端已读、勿扰、离线、撤销都成立”还差什么，按什么顺序补。** 本文不改 r6 的设备目标、合同与红线；与 r6 冲突处以本文为准，冲突项已在 §7 列出。

## 1. 当前真实状态（2026-09-15 实测，开工必须重核）

| 层 | 事实 | 证据 |
|---|---|---|
| 仓库 | `main` = `50b153445a4acce86244dd4e3057932b6205dc0e`，工作树干净，已推 `origin/main` | `git status -sb` |
| 门禁 | eslint / tsc / vitest 1179 / Chromium 45 / Firefox+WebKit 定向 / e2e / build 全部 exit 0 | [09-15 复核 §4](../review/2026-09-15-knowledge-pack-followup.md) |
| 运行中网关 | pid 38839，`tsx src/index.ts`，监听 `192.168.31.132:8788`，代码是 09-14 23:31 的工作树，**不含**桥接与来源任务视图 | `lsof -p 38839` |
| `.env` | `OCTO_HOST=127.0.0.1 OCTO_PORT=8787 OCTO_URL=http://127.0.0.1:8787`，与实际监听不一致；8787 被 yousage-relay 占用；CLI 默认打到 8787 得 `bad-request` | `octo context` |
| 来源 | codex / cursor / claude-code 三个 hook 来源都在上报（host MacBook-Pro.local），`health` 全部 unknown；codex 9 个任务 unknown、claude-code 23 个 unknown | `octo sources list` |
| 设备 | 131 台 active：probe 2、s2gate 126（均为历史测试设备）、真实设备 web 1、passport 1、tab5 1；三台真实设备都是 legacy 路由授权，无显式 query grant，无 `quota:view` | `octo devices list` |
| context | `home`，2026-09-05 起未变 | `octo context` |
| 用量 | 后端 + Web 用量页已实现；线上无设备持有 `quota:view`；CodexBar 采样是否配置无证据 | `.env` 键名含 `OCTO_QUOTA_COMMAND` |
| 通知 | Mac/ntfy 适配存在；APNs/FCM/Harmony 推送默认关闭；设备 TLS 监听默认关闭 | [r6-surfaces](../profiles/r6-surfaces.md) |
| 原生端 | `~/WorkSpace/AI_Monitor-r6-20260912-01a095b3/mobile/{apple,android,harmonyos,shared}` 有 r6 候选与 `scripts/apple-*.py` 等入口；非 Git；模拟器级证据，无实体安装 | 目录实测 |
| 弱屏 | Aindle r6 候选（Oasis/Scribe 输出服务 8792）、q10-lab r6、圆屏 round-agent-monitor r6 各自存在；均无 C2 实机记录 | 目录实测 |
| T0 原会话 | 七种模式全部 NOT_VERIFIED；Codex `thread/read` 只有 fixture transport | `docs/agent-connection-matrix.json` |
| 七天记录 | 未开始 | r6-surfaces |

## 2. 目标与完成定义

**目标**：用现有三台真实设备（Web、Tab5、Passport）加一台 iPhone（Air）和 Watch S9 跑通 r6 §20.5 的完整故事，且真实来源、真实用量、真实通知、真实撤销、真实恢复各有一份证据，再进入七天日用。其余形态（Android、Harmony、GT3、BOOX、Kindle、Q10、圆屏）保持 r6 范围，本轮只做“不阻塞主故事”的软件准备，不承诺实机。

**完成定义（每项独立记录，不合并成一个百分比）**：

| 编号 | 可判定条件 | 反例 |
|---|---|---|
| D1 | 重启后的网关运行 `50b1534` 或更新的提交，`.env` 与监听端点一致，`octo` 三条只读命令返回 200 | CLI 仍 `bad-request` |
| D2 | active 设备只剩真实设备；每台有显式 query grant（来源身份 key + 需要时 `quota:view`）；撤销测试设备前有备份且已验证可恢复 | 撤销后无法恢复、真实设备被误撤 |
| D3 | 三个来源 `health=healthy`，Web 来源任务页显示真实“进行中/等待处理”，过期观测显示“无法确认”且不计入进行中 | unknown 被显示为 0 或“已停止” |
| D4 | Codex 或 Claude 真实等待批准时，收到恰好一条“<来源> 任务等待你处理”事项；在 Web 标记已读后 Tab5/Passport 不再显示未读；原任务状态不变 | 收到两条、或已读改变来源状态 |
| D5 | Web 用量页显示真实账号/窗口，采样失败保留历史并标过期，未知不为 0 | 采样失败显示 0% |
| D6 | context=dnd 时新事项不触发任何外部提醒，但 Web/Tab5 主动打开仍能看到；恢复 home 后不重播历史提醒 | dnd 期间事项消失或恢复后补响 |
| D7 | iPhone 安装 AI_Monitor Apple 候选，配对为独立设备，显示同一事项/来源/用量；Watch S9 只读摘要；撤销 iPhone 后不再获取新数据，Watch 不随之扩权 | 模拟器截图代替实机 |
| D8 | 一条真实通知链（Mac 通知或 APNs/ntfy 之一）在 100 事件测试中记录到达率/P95/重复，结果按实测填写 | 用 provider accepted 代替显示 |
| D9 | 设备 TLS 入口启用后，owner/source/test-inbox 接口不可经该入口访问；撤销与重连清屏 | 公网可达 owner 路由 |
| D10 | 从含已撤销设备的备份用 prepare-restore 恢复到隔离目录，旧凭据不复活 | 恢复后旧 token 可用 |
| D11 | 七天记录有真实起止时间、逐日故障与修复，未满七天记 pending | 计划写成完成 |

## 3. 七个阶段与出口

顺序按依赖排列；P3 以后可以并行准备，但实机动作各自过检查点。

### P0 运维对齐（本机，owner 在场）

1. `pnpm backup` 生成一致快照并校验（runbook §7），记录路径。
2. 核对网关启动方式（launchd 或前台命令），把 `.env` 的 HOST/PORT/URL 改成实际监听值，或把监听改回 `.env`；二选一，写入 runbook。
3. 用新提交重启网关（含桥接与来源任务视图），`GET /health` 与 `octo context/devices list/sources list` 三条只读命令通过。
4. 确认三个来源 hook 在重启后继续上报（等待一次真实 Codex/Claude 会话事件）。

出口：D1。检查点 CP-A 在第 5 步之前。

5. **CP-A 后**：撤销 probe/s2gate 共 128 台测试设备（脚本化、逐台记录、可从备份恢复），保留 web/passport/tab5。

### P1 真实来源与用量

1. 来源健康：让 CodexBar 采样（`OCTO_QUOTA_COMMAND`）与 hook 观测把 `source_health` 从 unknown 变为 healthy/unreachable；未配置的来源如实 `unconfigured`。
2. 用量：配置 CodexBar CLI 命令，采样两个真实账号窗口；Web 用量页显示；采样失败与过期语义按合同验证。
3. Codex 只读会话：在 owner 明确指定的一个 app-server 会话上跑 `thread/read` 只读适配器（T0 矩阵 `codex-app-server` 从 NOT_VERIFIED 变为 observe 已验或明确不可用）。不启动新 turn，不 resume。
4. 桥接实测：让一个 Codex/Claude 会话进入等待批准，核对 D4。

出口：D3、D4、D5。

### P2 三台真实设备的对象授权与故事回放

1. 为 web/passport/tab5 各设显式 query grant：来源身份 key（`octo sources list` 的 `identity_key`）、必要的 `activity_ids`/`source_ids:["webhook"]`、Web 加 `quota:view`；先预览再 `--apply`。
2. 回放 r6 §20.5 故事：详情不自动读 → Web 显式已读 → Tab5/Passport 收敛 → dnd 仍可查 → 离线/重连 → 撤销一台后清屏 → 重新配对。
3. Tab5/Passport 若需新固件（语音助手、分页），经 CP-B 刷写；刷前备份 NVS/分区并记录序列号。

出口：D2、D6。

### P3 iPhone + Watch（AI_Monitor Apple 候选）

1. 在 `AI_Monitor-r6-20260912-01a095b3/mobile/apple` 用 `scripts/apple-first-build.py`/`apple-integration-run.py` 复现模拟器绿；核对 Team/bundle/entitlements。
2. 设备 TLS 入口：先局域网自签或私有 CA（`OCTO_DEVICE_TLS_ENABLED` 与证书/私钥），iPhone 信任该 CA；owner/source 路由仍只在 loopback。
3. CP-B 后：真机安装、配对为独立设备、显式 grant、故事回放；Watch S9 独立受限身份，只读摘要。
4. APNs：显式 ENABLED、密钥只在网关环境；通知固定文案；镜像与原生提醒只选一条路径并记录。

出口：D7、D9（局域网版）。

### P4 外网与通知测量

1. 消费入口：优先已验证入口；没有则按 r6 §10 用 cloudflared 只暴露设备路由，管理面不出。地区、TLS、隐私实测后才启用。
2. 通知：ntfy（away）与 Mac（home）各跑 100 事件到达率/P95/重复；APNs 若已开同样测。
3. 勿扰组与拒绝权限组按 r6-surfaces 表记录。

出口：D8、D9。

### P5 弱屏与其他形态（不阻塞主故事）

- Aindle 输出服务（8792）接 Core 设备入口，Oasis PNG / Scribe HTML 各出一张真实投影；Q10 绑定文件与 TLS 能力单验；圆屏经宿主 bridge 消费投影，保留 PTT。
- Android 平板、Harmony MatePad 用各自候选走到“可安装制品 + 模拟器故事”；GT3 继续暂缓。

出口：每形态一行“软件/模拟器/实机”三格，未做填未做。

### P6 恢复演练、独立验收与七天日用

1. `prepare-restore` 恢复演练（D10）。
2. 完整门禁 + 独立只读 review（按 OctoWorkFlow 任务配置）。
3. 七天日用记录：每日一行（遗漏、错投、重复强提醒、过期误显、人工救援、耗电）。
4. 收口文档：runbook、r6-surfaces 实机矩阵、docs/05 当前增量、agent-connection-matrix。

出口：D11 与全部 D 条目的最终状态表。

## 4. 检查点（共 2 个）

| id | 位置 | 有限验收 | 通过后允许 |
|---|---|---|---|
| CP-A | P0 第 5 步前 | 备份存在且 `octo`/runbook 校验通过；撤销清单只含 probe/s2gate 前缀；真实设备 id 已白名单 | 批量撤销测试设备并继续 P1–P2 软件动作 |
| CP-B | 任一实体动作前（刷写 Tab5/Passport、iPhone/Watch 安装、启用公网入口、写入推送密钥） | 目标设备序列号/型号/系统版本、制品 hash、恢复命令、回退物已记录；owner 一次性确认该阶段的全部实体动作 | 该阶段列出的实体动作；下一阶段再过一次 CP-B |

不设按文件数或轮次的检查点。

## 5. 红线（可判定）

1. 不撤销 web/passport/tab5 三台真实设备；撤销前必须有已验证备份。
2. 不改运行中网关的数据库文件；只经 CLI/REST 与 prepare-restore。
3. `.env`、密钥、备份、`data/`、`build*/` 不进提交；推送密钥只在网关环境。
4. owner、source、test-inbox、Agent RPC 路由不经设备 TLS/公网入口暴露。
5. read/dismiss 不改变来源观测；桥接事项每次进入 needs_attention 只有一条。
6. 未授权不 resume/fork/发起 Codex turn，不读取 transcript/Cookie/凭据。
7. 模拟器、编译成功、provider accepted 不写成实机/显示证据。
8. 未知不显示为 0；过期不显示为实时；reset 未重采样不归零。
9. 手表与子设备不继承手机 full grant。
10. 不新增真实 Agent 审批/键盘注入/回复执行。
11. 每个实体动作前有回退物；恢复失败保留现场。
12. 未满七天不报七天完成。

## 6. 门禁命令

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"   # 本机 shell 无 pnpm；需要 pnpm 时用 corepack pnpm
./node_modules/.bin/eslint . && ./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/vitest run --config vitest.browser.config.ts --project chromium
./node_modules/.bin/vitest run --config vitest.browser.config.ts --project firefox --project webkit tests/browser-ui.test.ts
./node_modules/.bin/tsx scripts/e2e.ts
./node_modules/.bin/tsc -p tsconfig.build.json
python3 scripts/verify-r6.py            # 完整候选门禁（含 surface-lab）
```

线上只读核对（端点以实际监听为准）：

```sh
OCTO_HOST=192.168.31.132 OCTO_PORT=8788 OCTO_URL=http://192.168.31.132:8788 DOTENV_CONFIG_PATH=.env ./node_modules/.bin/tsx src/cli.ts devices list
```

AI_Monitor Apple：`python3 scripts/apple-first-build.py`、`apple-integration-run.py`（在候选目录）；Aindle：`npm run check`；固件：各自 `firmware/*/README.md` 的 IDF 构建与 `scripts/verify-tab5-render.py`。

## 7. 与 r6 的差异

- r6 S1–S2 已完成，本文不重复；S3–S5 收窄为“先 Apple 一部手机一块表”，Android/Harmony/GT3 降为不阻塞主故事的准备项。
- r6 未预见的三项运维事实进入 P0：端口不一致、128 台测试设备、网关运行旧代码。
- 注意力桥接是 r6 之后新增行为，P1 必须实测其通知副作用。

## 8. 授权边界

采用本方案的会话可连续执行：本仓代码/测试/文档、隔离候选、本机只读查询、备份生成与校验、合成/模拟器验证。以下各需 owner 在对应检查点一次性确认：重启网关与 `.env` 修改（P0）、批量撤销测试设备（CP-A）、刷写/安装/公网入口/推送密钥（CP-B）。commit/push 按用户当次明确授权；不购买、不上架、不改全局配置。
