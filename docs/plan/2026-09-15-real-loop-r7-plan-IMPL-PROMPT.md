# Octoooo r7 真实闭环实施交接（IMPL-PROMPT）

> 把本文件整体作为新会话的用户任务。编写会话（2026-09-15）只交付文档；新会话由用户明确采用后才开始实施。默认当前宿主直接实施；若用户另行选择 supervised-delivery，按任务生效 policy 解析角色与预算。

## 任务

以 `docs/plan/2026-09-15-real-loop-r7-plan.md` 为方案，把 Octoooo 从“软件门禁全绿”推进到“真实来源 → 一个核心 → 多台真实设备的日用闭环”：P0 运维对齐 → P1 真实来源与用量 → P2 三台真实设备授权与故事回放 → P3 iPhone+Watch → P4 外网与通知测量 → P5 弱屏准备 → P6 恢复演练、独立验收与七天记录。完成定义是方案 §2 的 D1–D11，每条独立给证据，不合并成百分比。

## 先固定坐标（开工第一步，漂移即更新并标注）

编写会话实测值，不是保证：

| 项 | 值 |
|---|---|
| 仓库 | `/Users/wangyixiao/WorkSpace/Octoooo`，`main` = `50b153445a4acce86244dd4e3057932b6205dc0e`，工作树干净，已推 `origin/main`（私有仓） |
| 运行中网关 | pid 38839，`node --import tsx src/index.ts`，监听 `192.168.31.132:8788`，代码为 09-14 23:31 工作树（无桥接、无来源任务视图） |
| `.env` | HOST `127.0.0.1`、PORT `8787`、URL `http://127.0.0.1:8787`，与监听不一致；8787 被 yousage-relay 占用 |
| 只读 CLI | 必须同时覆盖 `OCTO_HOST=192.168.31.132 OCTO_PORT=8788 OCTO_URL=http://192.168.31.132:8788` |
| 线上设备 | 131 active：probe 2、s2gate 126（测试）、`web-5f1a4bbd63214518f5750647`、`passport-4c11ae30b870`、`tab5-desk`（真实，legacy 授权，无 quota:view） |
| 线上来源 | codex / cursor / claude-code，host `MacBook-Pro.local`，health 全 unknown |
| context | `home` |
| 原生候选 | `/Users/wangyixiao/WorkSpace/AI_Monitor-r6-20260912-01a095b3`（非 Git；`mobile/{apple,android,harmonyos,shared}`，`scripts/apple-*.py` 等） |
| 弱屏候选 | `/Users/wangyixiao/WorkSpace/Aindle-r6-20260912-01a095b3`（dirty 37）、`/Users/wangyixiao/WorkSpace/q10-lab-r6-20260912-01a095b3`（dirty 4）、`/Users/wangyixiao/WorkSpace/round-agent-monitor-r6-20260912-01a095b3`（dirty 9） |
| 其他进程 | 同目录有 Cursor agent worker；`data/octoooo.sqlite-wal` 由网关持续写入 |
| 本机 shell | 没有 `pnpm`；用 `/opt/homebrew/opt/node@22/bin` 下的 node 与 `./node_modules/.bin/*`，需要 pnpm 时 `corepack pnpm` |

用真实命令重核以上每一行后再动手；任何一项不同就以实测为准并写进启动记录。

## 必读（路径已核实存在）

1. `docs/plan/2026-09-15-real-loop-r7-plan.md`：全部，尤其 §2 完成定义、§3 阶段、§4 检查点、§5 红线。
2. `docs/plan/2026-09-09-personal-multi-surface-integration-plan.md` §20：r6 边界与合同顺序；§20.5 是要回放的故事。
3. `docs/review/2026-09-15-knowledge-pack-followup.md`：已实现的来源任务视图、桥接、同步裁剪及其语义；§5 未采纳项。
4. `docs/review/2026-09-13-main-reconciliation.md`：r6 合并裁决、备份净化、已知未验项。
5. `docs/contracts/1.2.0/README.md`：来源观测、query grant 格式（来源身份 key 与单任务 key）、快照/增量、桥接与裁剪规则。
6. `docs/contracts/voice-assistant.md` §4–§6：查询口径（healthy 才计数）、确认执行、幂等。
7. `docs/profiles/r6-surfaces.md`：每种 Surface 的身份/呈现/构建边界，安装前与恢复五步，实机与七天记录要求。
8. `docs/08-runbook.md` §2、§7、§8、§10、§12、§13：首次准备、备份、launchd、恢复、隔离 profile 与 HTTPS 入口、设备测试矩阵。
9. `docs/15-device-enrollment-design.md` §8–§9 与 `docs/05-open-questions-and-next.md` Q9：网关真实性（E1）仍待决，配对二维码不解决伪造网关。
10. `docs/agent-connection-matrix.json`：T0 七模式全部 NOT_VERIFIED；只读 `thread/read` 的验证边界。
11. 各候选目录自己的 README/AGENTS（AI_Monitor `README-r6.md`、Aindle `docs/r6-output.md`、q10-lab、圆屏）：各自门禁与运行要求，先发现再改。

## 允许改与不允许改

允许：本仓代码/测试/文档；各 r6 候选目录内的隔离改动（不覆盖其原运行版本）；本机备份生成与校验；只读查询线上网关；合成/模拟器验证；经检查点确认后的 P0 运维动作与 CP-B 实体动作。

不允许：改运行中网关的数据库文件；提交 `.env`/密钥/备份/`data/`/`build*/`；改 `$HOME` 全局配置；`git reset/clean` 任何候选或非 Git 目录；购买、上架、开源发布；未经当次授权的 commit/push；resume/fork/发起 Codex turn；读取 transcript/Cookie/凭据；撤销三台真实设备。

## 红线（可判定，共 12 条）

见方案 §5，逐条照用。补充判定方式：
- R1/R11：任何撤销、刷写、安装、启用入口前，启动记录里必须先有“备份路径 + 校验命令输出 + 回退命令”。
- R4：`curl` 经设备 TLS/公网入口访问 `/v1/owner/*`、`/v1/test-inbox`、`POST /v1/events` 必须 401/404，并保存输出。
- R5：桥接实测时同一会话连续两次 hook 只产生一条事项（`GET /v1/owner/activities?status=all` 计数）。
- R7：每条实机证据带设备型号、系统 build、制品 hash、时间；模拟器截图单独标注。

## 阶段授权终点

| 阶段 | 授权终点 |
|---|---|
| P0 | 备份、`.env` 对齐方案、重启命令与只读验证可直接做；**重启网关与修改 `.env` 前向用户报告一次并等确认**；撤销测试设备只在 CP-A 通过后 |
| P1 | 配置 CodexBar 采样命令、来源健康、桥接实测可直接做；绑定真实 Codex app-server 会话只读需用户指定会话 |
| P2 | query grant 预览可直接做，`--apply` 前列出每台设备的 grant 全文给用户看一次；固件刷写走 CP-B |
| P3 | 构建、模拟器、TLS 证书生成可直接做；真机安装、信任 CA、APNs 密钥走 CP-B |
| P4 | 100 事件测量脚本与本地/ntfy 测量可直接做；公网入口启用走 CP-B |
| P5 | 各候选软件与模拟器可直接做；实机不在本轮承诺 |
| P6 | 恢复演练到隔离目录可直接做；独立 review 按用户选择的入口；七天记录每日追加，不预填 |

一个阶段的授权不传给下一阶段。commit/push：本 prompt 不授权；候选完成后停在“未提交”并报告 diff 范围，由用户当次决定。

## 检查点（共 2 个）

- **CP-A**（P0 第 5 步前）：验收 = 备份存在且校验通过 + 撤销清单只含 `probe-`/`s2gate-` 前缀且恰好 128 台 + 三台真实设备 id 在白名单。通过后允许批量撤销并继续 P1–P2 软件动作。
- **CP-B**（每个实体动作阶段前，P2/P3/P4 各一次）：验收 = 目标设备型号/序列号/系统版本、制品 hash、恢复命令与回退物已写入记录。通过后允许该阶段列出的实体动作。

到检查点时结束当前实施调用并报告；不自审、不派 reviewer。

## 门禁（完整可复制）

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo
export PATH="/opt/homebrew/opt/node@22/bin:$PATH"
./node_modules/.bin/eslint . && ./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/vitest run --config vitest.browser.config.ts --project chromium
./node_modules/.bin/vitest run --config vitest.browser.config.ts --project firefox --project webkit tests/browser-ui.test.ts
./node_modules/.bin/tsx scripts/e2e.ts
./node_modules/.bin/tsc -p tsconfig.build.json
git diff --check
python3 scripts/verify-r6.py
```

`tests/preflight.test.ts` 会 spawn `pnpm`：在 PATH 前置一个 `pnpm` 垫片（内容 `exec /opt/homebrew/opt/node@22/bin/corepack pnpm "$@"`），不要全局 `corepack enable`。focused 运行只覆盖受影响文件，最终仍跑完整链。其他候选用各自门禁：AI_Monitor `python3 scripts/apple-integration-run.py` 等；Aindle `npm run check`；固件按各自 README 与 `scripts/verify-tab5-render.py`。远端无 required CI；本地链全绿才可报候选完成。

## 汇报格式

每阶段结束与最终结束都按：完成 / 部分 / 未做 / 偏离 四栏；每个“完成”附命令、退出码、证据路径（截图、日志、设备型号）；D1–D11 逐条填“通过 / 未通过 / 未开始 / 待 owner”，不预填通过；未越界证明：`git status --short` 范围、未触碰的目录清单、未执行的实体动作清单。

## 结束条件

候选完成（所有可代做项完成、检查点前停下、证据齐全）即停止实施线；不进入独立 review，不 commit/push。七天记录未满七天时以 pending 结束当次调用，由用户决定何时续工（续工是 continue，不计 repair）。
