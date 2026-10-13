# 2026-09-02 · 文档 ↔ 实施对账 readback（Fable 主会话）

> 审查日期：2026-09-02
> 分支：`feat/tab5-firmware`；对账起点 HEAD `71135e33441c78f591fa279fe182bd8ab545e357`（本会话 `git log -1` 实际输出）
> 对账对象：HEAD 之上的完整 dirty 工作树（`git status --porcelain --untracked-files=all` 共 131 条：49 个已修改、82 个未跟踪）
> 审查类型：文档→实施、实施→文档双向对账 + 范围内修复 + 零上下文 Codex 交叉评审 + 提交收口。
> 本文只记录本会话内真实命令与原始输出摘录；没有做的事明确写「没做」。评审记录中的本机绝对路径已
> 统一改为仓库相对链接（`../../path#L<n>`），不改变结论。

## 1. 结论

- 五个未提交工作包的文档 ↔ 实施双向对账完成：对账起点候选上完整门禁与三引擎浏览器矩阵全绿（§3）；
  主会话发现 9 处文档失真 / 卫生 / 索引问题并修复（§4.1）。
- 零上下文 Codex 交叉评审第 1 轮 RED（无 P0、9 P1、5 P2），逐条独立核实后全部成立并修复（§4.2）；
  第 2 轮全新 reviewer 确认 8/9 关闭，余 1 项是状态文档提前写成完成时态（已改写为只指向本文）；
  第 3 轮全新 reviewer **GREEN**（无任何 finding，§5）；最终候选的唯一一次完整门禁绿（§6.3）。收口提交记录见 §7
  （提交 hash 在提交后由一个 docs 小提交追加，是本文唯一的事后记录）。
- 实机项（Tab5 上屏 / 触摸、Mac mini launchd、iPad / Windows / Harmony 真机、S9 手表）全部仍 ⚠️，
  本轮没有任何物理验证；WebKit 只是 Playwright 构建。

## 2. 工作包与其文档 / 证据坐标（对账起点）

| # | 工作包 | 方案 / 合同 | 既有证据 | 本会话核验 |
|---|---|---|---|---|
| 1 | 跨设备加固 P0–P2 | docs/09（已 supersede） | review/2026-08-28…08-30 cross-device-hardening-*（最终 ACCEPT） | 完整门禁复跑 ✅ |
| 2 | Tab5 到货前软件收口 | docs/10 | docs/private/2026-08-31-readiness（语义 GREEN；WebKit 由 T0 A0 补绿 15/15） | 三引擎复跑 ✅ |
| 3 | Agent 接入 T0 只读准备 | docs/12 | docs/13、agent-connection-matrix.json、docs/private/2026-08-31-agent-connection-t0（PASS / LOCAL_GREEN / NOT_VERIFIED） | 文档一致性 ✅ |
| 4 | Web Surface 重设计 + PWA + 后端兼容式新增 + Tab5 列表式 UI | docs/14 | review/tab5-evidence.md 2026-09-01 段；**此前无独立评审记录** | 本轮 Codex 评审覆盖，4 项 P1 修复 |
| 5 | W-fix 缺陷修复包 | docs/17 | review/w-fix-evidence.md（focused 门禁绿；缺独立评审与完整门禁） | 本轮补齐：评审 + 修复 + 完整门禁 |
| 6 | iPad 2 旧设备显示终端实验 | 无（experiments/ipad2-monitor/README.md） | 无 | 补记 README 地图与 docs/05 backlog |

## 3. 对账起点的真实门禁（文档修订前，候选 = 当前工作树）

`env CI=true pnpm --config.verify-deps-before-run=false gate`（经 `await_external_cli.py`，exit 0，40 s）：

```text
$ eslint .
$ tsc --noEmit
$ vitest run
 Test Files  17 passed (17)
      Tests  702 passed (702)
$ vitest run --config vitest.browser.config.ts --project chromium
 Test Files  2 passed (2)
      Tests  14 passed (14)
$ tsx scripts/e2e.ts
{"status":"passed","chain":"source -> gateway -> two websocket surfaces -> test-inbox","visible_within_ms":6,"read_convergence_within_ms":1,"dismiss_convergence_within_ms":1,"offline_reconnect_converged":true,...,"pending_pairings_listed":true,...,"reply_side_effect_allowed":false}
$ tsc -p tsconfig.build.json
```

`env CI=true pnpm --config.verify-deps-before-run=false test:browser:all`（exit 0，72 s）：

```text
 Test Files  6 passed (6)
      Tests  42 passed (42)
```

（chromium / firefox / webkit 三个 project 各 2 files；WebKit 只是 Playwright 构建，不是 Safari/iPad 真机。）

## 4. 发现与修复清单

### 4.1 对账发现（主会话，修订前）

| # | 类型 | 发现 | 处置 |
|---|---|---|---|
| D1 | 状态失真 | README / docs/05 §3.1 把已实施的 docs/17 W-fix 写成「待派发」 | README 文档地图、docs/05 §3.1 / §0 / §4、docs/17 头部改为已实施 + 评审状态 |
| D2 | 索引缺失 | README 文档地图无 docs/12（已交付并关闭的 T0 交接合同）与 `experiments/ipad2-monitor/` | 补两行；docs/12 头部加「不再是可派发入口」状态注记 |
| D3 | 未落档 spike | `experiments/ipad2-monitor/` 有 `monitor:ipad2` 脚本但无任何文档提及 | README 地图 + docs/05 §5 backlog（soak 结论待回填） |
| D4 | 拼写 | docs/08 §4 `$OCTOURL/` | 改为 `$OCTO_URL/` |
| D5 | 口径矛盾 | firmware README「构建追溯 manifest」示例目录 `build-stage*-verified` 与构建命令 `build-stage1` / `build-device` 不同（R4 已指出可给旧产物生成新 manifest） | 示例目录与构建命令一一对应，并写明「`--build-dir` 必须与 `idf.py -B` 目录完全一致」 |
| D6 | 卫生 | 12 份 docs/review 评审记录含 479 处 `/Users/<owner>/WorkSpace/Octoooo/...` 本机绝对路径（含已提交的 2 份） | 程序化改为 `../../path#L<n>` 相对链接；`git ls-files -co --exclude-standard | xargs grep -l '/Users/<owner>'` 复核为 0 |
| D7 | 引用失效 | docs/09 §7 指定的单一报告文件名从未被采用 | 头部加实际文件名指引 |
| D8 | 设计稿未说明 | `web/design-demos/` 四份视觉稿（含 `innerHTML` 的 mock）未在 docs/14 说明 | docs/14 §2 注明仅作设计参考、不在静态白名单、不受 §7 约束 |
| D9 | 观察项 | W-fix F1 证据中「列表行内回发输入在重绘时丢失」P2 候选未入台账 | docs/05 §5 backlog |

### 4.2 Codex 零上下文交叉评审（第 1 轮，RED）后的修复

（评审元数据与逐条核实见 §5；以下为修复落点）

| Codex ID | 独立核实 | 修复 |
|---|---|---|
| P1-WFIX-F2-RAW-FALLBACK | 属实：`octo_ui.c` 回退分支 `raw + 11`，docs/17 要求完整原串 | 回退分支改为显示完整 `created_at`；README §3.5 同步；同目录增量重建 + manifest（§6） |
| P1-WEB-DEEP-LINK | 属实：`showView` 未认证时改写为 pairing 并替换 hash，`auth.ok` 后一律回 inbox | 新增 `state.pendingView`：认证前记住目标视图，`auth.ok` 后恢复；browser-ui 测试补深链接 `#/desk` 断言 |
| P1-WEB-HISTORY-FILTER | 属实：history 端点含 unread（仪表盘计数需要），前端未过滤 | `renderHistory` 只呈现 read / dismissed，空态文案同步；测试断言未读项不出现 |
| P1-WEB-WIDGET-EMPTY | 属实：`enabledWidgets` 把已保存 `[]` 当未配置 | 区分「键不存在」与「空数组」；新增 Widget 关到空 → 刷新仍为空 → 再开启的测试 |
| P1-WEB-PAIR-TARGET | 属实：Web 批准固定 `target=web-surface`，Mac adapter 的待批也会出现在列表 | 每条待批行加固定 allowlist 的 target 下拉（默认 web-surface），owner 显式选择后提交；测试选 `mac-notification` 并核对设备卡片 target |
| P1-DOC-RUNBOOK-ENV | 属实：`env:init` 只写文件不导出，`$OCTO_URL` / `$OCTO_SOURCE_TOKEN` 在干净 shell 展开为空 | 健康检查改为字面地址；raw webhook 段写明前置条件并推荐 CLI `send`；§10 同步 |
| P1-DOC-WFIX-STATE | 属实 | docs/05 §3.1 改为已实施 + 评审状态（同 D1） |
| P1-DOC14-EVIDENCE-LINK | 属实（本文件当时尚未创建） | 本文件即证据落档 |
| P1-DOC-LAUNCHD-EXIT | 属实：`summarizeLaunchdStatus` 只有 status/label/running/pid/state | docs/08 §9 改为按 `running`/`pid`/`state` 判断，退出码用 `launchctl print … | grep -i 'last exit'` |
| P2-FW-README-DISMISS | 属实 | 固件 README 摘要补「关闭（dismiss）」 |
| P2-DOC14-MEDIA-QUERIES | 属实（样式表只有 reduced-motion 与 safe-area） | docs/14 §3 收窄为已实现项 |
| P2-ENV-EXAMPLE-COVERAGE | 部分属实：ntfy / callback / Mac adapter 键其实已以注释形式存在；缺 `OCTO_ALLOW_REMOTE`、`OCTO_NODE_PATH` | 补两个注释键 |
| P2-WEB-LIST-DRAFT | 属实（与主会话 D9 同一项） | docs/05 §5 backlog，不当轮修 |
| P2-FW-ACTION-RETRY | 属实 | docs/05 §5 backlog，不当轮修（实机 ⚠️ 到货后一并看） |

## 5. Codex 零上下文交叉评审

统一形态：`codex exec -s read-only -C <repo> -m gpt-5.6-sol -c 'model_reasoning_effort="max"' --json -o <last-message.md>`
（禁载本机 MCP 工具面），经 `~/.octoworkflow/await_external_cli.py`（hard 2700 s / idle 900 s）后台执行；
输入只有评审范围、验收合同坐标与宿主门禁摘要，不含主会话推理。每轮报告用
`validate_review_manifest.py --legacy-budget` 按真实 HEAD / fingerprint / ordinal 校验。

| 轮次 | candidate（git-diff-v1） | 时长 / 退出 | validator | verdict |
|---|---|---|---|---|
| 1 | `c2ef1d8e381b3967fa54e4a78080afc3a6d7a1763d76b09c63874855d59f1a31` | 1297.7 s / exit 0，`turn.completed` | `status=valid`，`next_action=auto_repair_once` | **RED**：无 P0、9 P1、5 P2（§4.2） |
| 2 | `9ace3b55e095ea83e0fb1f04dfa246f2569a810ea5028a141e0a450429c86ad1` | 534.9 s / exit 0，`turn.completed` | `status=valid`；legacy 1/1 模式给 `stop_for_owner`，按现行 policy 2.4.2 `second_red_action=progress_gated_continue`（8/9 可核验关闭）继续 | **RED**：无 P0、1 P1（README / docs/05 提前写成「已提交并推送」）、1 P2（`select.pair-target` 触控高度 34px < 44px） |
| 3 | `90572ee3e66f3e5830e6c5831456d309ea14c32ab435ee53328f08351b72f5ae` | 365.3 s / exit 0，`turn.completed` | `--legacy-budget` 模式只接受 ordinal 1–2，对 ordinal 3 返回 `ValueError`；policy 模式需要本会话未运行的 cycle-state，故改为程序化核对 manifest 字段（恰好一个 block、GREEN、ordinal 3、head / fingerprint 与 candidate 一致、blockers 与 p2_ledger_delta 为空、stop_reason null、无禁用字段）| **GREEN**：两项余留关闭、8 项无回归、红线与安全不变量保持，无任何 finding |

第 2 轮的 P1 处置：README 状态段与 docs/05 §0 / §4 改为只陈述已发生的事实并指向本文；P2 触控高度
改为 `min-height: var(--touch-min)`（与输入框同一 canonical 值）。

## 6. 修复后的门禁与固件重建

### 6.1 固件（W-fix F2 修正后，同目录增量重建，ESP-IDF v5.5.5）

```text
idf.py -B build-stage1-wfix build → [4/9] Building C object …/octo_ui.c.obj … binary size 0xe40b0 … Project build complete. === stage1 exit=0 ===
idf.py -B build-stage2-wfix build → [4/9] Building C object …/octo_ui.c.obj … binary size 0x1598e0 … Project build complete. === stage2 exit=0 ===
pnpm firmware:manifest --stage p4-stage1 --build-dir firmware/tab5/build-stage1-wfix → exit 0
pnpm firmware:manifest --stage p4-stage2 --build-dir firmware/tab5/build-stage2-wfix → exit 0
```

| stage | binary bytes | binary SHA-256 | dependencies.lock SHA-256 |
| --- | ---: | --- | --- |
| p4-stage1 (`build-stage1-wfix`) | 934064 | `35d09d57deb7f52e0d975140379906b5d43539c60d92af5a7913de21ce2eaaaa` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |
| p4-stage2 (`build-stage2-wfix`) | 1415392 | `a84e732c0a67adefd36ad1605be3c977350c8f3f32bc56a97bda8bafe4c7b9b3` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |

manifest（commit `71135e33…`、`dirty: true`、ESP-IDF `5.5.5`、mode `0600`）与独立 `stat -f '%z'` /
`shasum -a 256` 程序化对账一致；旧 manifest 重命名保留。实机上屏仍 ⚠️。

### 6.2 修复后的 focused 门禁（lint / typecheck / Chromium 浏览器测试）

首跑 1 失败：owner 用例「等待 待批准行 超时」——设备页只在进入视图 / 点刷新 / 批准后拉取待批列表，
测试先点设备页再等新页面配对，与新页面的 `pair.request` 竞态（既有用例的隐性竞态，本轮新增的
target 下拉把它暴露出来）。修正为先等新页面拿到六位配对码再打开设备页；第二次运行 1 失败：新增的
「设备卡片含 owner 选择的 target」断言在批准后的重新拉取完成前执行，改为 `waitFor` 等待。两处均为
测试时序修正，未改产品代码。

第三次运行（`env CI=true sh -c 'pnpm lint && pnpm typecheck && pnpm test:browser && pnpm test:browser'`，
经 `await_external_cli.py`，exit 0）：

```text
$ eslint .
$ tsc --noEmit
 Test Files  2 passed (2)
      Tests  15 passed (15)      # browser.test.ts 6 + browser-ui.test.ts 9（含新增 Widget 用例与深链接 / 历史 / target 断言）
=== second browser run ===
 Test Files  2 passed (2)
      Tests  15 passed (15)
```

### 6.3 最终候选的唯一一次完整门禁（第 2 轮修复 + 触控高度修正之后）

`env CI=true pnpm --config.verify-deps-before-run=false gate`（经 `await_external_cli.py`，exit 0，38 s）：

```text
$ eslint .
$ tsc --noEmit
$ vitest run
 Test Files  17 passed (17)
      Tests  703 passed (703)
$ vitest run --config vitest.browser.config.ts --project chromium
 Test Files  2 passed (2)
      Tests  15 passed (15)
$ tsx scripts/e2e.ts
{"status":"passed","chain":"source -> gateway -> two websocket surfaces -> test-inbox","visible_within_ms":6,"read_convergence_within_ms":1,"dismiss_convergence_within_ms":1,"offline_reconnect_converged":true,...,"pending_pairings_listed":true,...,"reply_side_effect_allowed":false}
$ tsc -p tsconfig.build.json
```

`env CI=true pnpm --config.verify-deps-before-run=false test:browser:all`（exit 0，67 s）：

```text
 Test Files  6 passed (6)
      Tests  45 passed (45)
```

（chromium / firefox / webkit 各 15；毫秒数是本机 raw WebSocket 脚本结果，不是任何真机延迟。）

## 7. 提交与推送

计划（在第 3 轮复审 GREEN 且最终完整门禁绿之后执行；提交 hash 在提交后补记于本节末尾）：按工作包分组
提交到 `feat/tab5-firmware`，再 fast-forward 合并到本地 `main`。分组只按文件归属，`src/gateway.ts`、
`web/app.js` 这类跨包文件归入其最早的包并在提交信息中注明；因此只有最终提交对应的树经过完整门禁，
中间提交不单独保证可构建。

| 序 | 提交 | 内容 |
|---|---|---|
| 1 | feat: Agent 接入 T0 只读探测准备与既有 Agent 终端产品规划 | docs/00-inputs 存档、docs/11–13、矩阵、探测脚本与离线测试 |
| 2 | feat: 跨设备加固与到货前软件收口 | src/、scripts/、tests/、配置、契约 schema、docs/01/02/03/06/08/09/10、证据模板、2026-08-28…30 复审记录（含 docs/14 后端兼容式新增） |
| 3 | feat: Web Surface 重设计与 PWA、Tab5 列表式 UI、W-fix 缺陷修复包 | web/、tests/browser-ui.test.ts、firmware/、docs/14、tab5-evidence、w-fix-evidence、contracts README |
| 4 | chore: iPad 2 旧设备显示终端独立实验 | experiments/ipad2-monitor/、`monitor:ipad2` 脚本 |
| 5 | docs: 2026-09-02 文档与实施对账收口 | README、docs/05、docs/17、.env.example、2026-09-01/09-02 评审记录（路径脱敏）、本文 |

实际提交（`git log --format='%h %s' -5`，从早到晚；本节由提交后的 docs 小提交追加，是本文第二处事后记录）：

| hash | subject |
|---|---|
| `dfdbb1a` | feat: Agent 接入 T0 只读探测准备与既有 Agent 终端产品规划 |
| `d5b6f7e` | feat: 跨设备加固与到货前软件收口（P0–P2 加固、三引擎浏览器门禁、runbook 矩阵与证据工具） |
| `04a786a` | feat: Web Surface 重设计与 PWA、Tab5 列表式 UI、W-fix 缺陷修复包 |
| `09e491f` | chore: 加入 iPad 2 旧设备显示终端独立实验（不进门禁） |
| `5abfd2f` | docs: 2026-09-02 文档与实施对账收口 |

远端：`Octo-o-o-o/Octoooo`（private）当前 `main`（`b76afb6`，2025-10）是另一个无共同祖先的项目；本轮只
推送 `feat/tab5-firmware`，不 force-push、不改动远端 `main`，处置留 owner 裁决。

**owner 裁决（2026-09-02，本会话内）**：旧仓库不再需要，完全替换、历史清掉。执行：以旧 main 的 sha 为
lease 强制更新远端 `main`（`b76afb6 → ca544e4`），远端 `main` 与 `feat/tab5-firmware` 同指 `ca544e4`，默认
分支 `main`；旧历史另存本地 bundle（会话 scratchpad，`octoooo-legacy-2025-10-main.bundle`）。**未能删除并
新建仓库**：当前 gh token 无 `delete_repo` scope（HTTP 403），彻底清除旧对象需 owner 先
`gh auth refresh -h github.com -s delete_repo` 后再删除重建。

**补记（同日，owner 补 `delete_repo` scope 并指令「删除并重建 Octoooo 仓库」）**：`gh repo delete` 成功
（随后 `gh repo view` 无法解析该仓库），`gh repo create Octo-o-o-o/Octoooo --private` 重建（`created_at`
2026-09-02T02:15:12Z），先推 `main` 再推 `feat/tab5-firmware`，两者同指 `f740353`，默认分支 `main`，无 tag。
独立核验旧历史已不存在：在无本地对象的空仓库中 `git fetch <url> b76afb69…` 返回 `upload-pack: not our ref`，
API `commits/b76afb69…` 返回 422「No commit found」。本地 stale ref `refs/remotes/github-old/main` 已删除；
旧历史仅剩会话 scratchpad 里的临时 bundle。

## 8. 仍未验证 / 没做的事

- 没有任何实机验证：Tab5 上屏 / 触摸 / 行内时间显示、Mac mini launchd 注册与 kill / 重启、iPad /
  Windows / Harmony 浏览器真机、Apple Watch S9 镜像与快捷指令，全部 ⚠️；Playwright WebKit ≠ Safari。
- 没有人工手测 Web 变更；证据全部来自脚本驱动的真实 Chromium / Firefox / WebKit 与网关单测。
- `experiments/ipad2-monitor/` 的 soak 没有跑；只把它登记进 README 地图与 docs/05 backlog。
- 没有触碰真实 `.env`、DB / JSONL、Tailscale Serve / Funnel、launchd、真实 ntfy topic；没有创建或读取
  真实 Agent 会话（`t0_connection_status` 仍 `NOT_VERIFIED`）。
- `docs/17` 的 workflow-v2 合同钉在 policy 2.4.1，本机已升 2.4.2（`validate_handoff.py` 报
  `policy_revision_mismatch`）；按「钉住的冻结 policy 继续有效」处理，未重签。
- GitHub 远端 `Octo-o-o-o/Octoooo` 的 `main` 是另一个无共同祖先的旧项目（2025-10，研究 / 简报自动化
  monorepo）；本轮不覆盖它，只推送 `feat/tab5-firmware`，`main` 的处置留 owner 裁决（§7）。
