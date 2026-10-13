# W-fix 缺陷修复包 · 实施证据（2026-09-02）

> 合同：[docs/17](../17-w-fix-IMPL-PROMPT.md)。本文件只记录本次实施会话内真实命令与
> 原始输出摘录；原始截图与 DB/journal 落 gitignored `docs/private/w-fix/`，此处只留脱敏摘要。
> 基线 HEAD `71135e33441c78f591fa279fe182bd8ab545e357`（分支 `feat/tab5-firmware`），
> 工作树含大量与本任务无关的未提交改动，因此各项验收均以 focused 门禁与 shasum 基线判定，
> 不以 `git diff` 判定。**唯一一次完整 `pnpm gate` 依合同留到独立零上下文语义评审 GREEN
> 之后，本会话没有跑。**

## 0. 开工基线（docs/17 §3）

```text
shasum -a 256 docs/contracts/* > /tmp/w-fix-contracts-baseline.txt   # exit 0
bbb7175199d0e10472707c26552985f1858f0133460acb378e44b53478fa200c  docs/contracts/README.md
d25ed012c7ef32ab6a8e9abc7163f5c3de7fcd1871c2ca082cd5f83e2a5d90fc  docs/contracts/activity.schema.json
9c6771bbb8b18712f2c97857ae9959ab5ada532872be509a330c7a0c9c508a77  docs/contracts/event-envelope.schema.json
07c4c801be4559880295763a8043d580b3dcec106cc232724ca6936369113279  docs/contracts/provider-inventory.schema.json

python3 ~/.octoworkflow/candidate_fingerprint.py
{"algorithm": "git-diff-v1", "fingerprint": "58d2602958001e7b8690d54ea3e5e6820290331eaf6cbfd44eb6921702eed192", "head": "71135e33441c78f591fa279fe182bd8ab545e357"}
```

环境备注（不改产品代码即可复现）：

- `pnpm <script>` 在本机非 TTY 下会先做运行前依赖校验并试图清空 `node_modules`
  （`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`）。本会话所有门禁改用
  `pnpm --config.verify-deps-before-run=false <script>`：只跳过该校验，脚本本身与
  `package.json` 定义完全一致，未改动 `node_modules`。原因（lockfile 与已安装状态是否一致）
  留 owner 处置。
- `python3 ~/.octoworkflow/validate_handoff.py docs/17-w-fix-IMPL-PROMPT.md` 现返回
  `policy_revision_mismatch`（合同钉 `2.4.1`，本机 policy 已升 `2.4.2`）。依全局规则
  「钉住的 2.4.1 冻结 policy 继续有效，全局升级不自动重签」按原合同实施，此处如实留痕。

## 1. F1 · Web 离线操作反馈

改动文件：`web/app.js`、`tests/browser.test.ts`。

- `send()` 现返回布尔（socket `OPEN` 时发送并返回 `true`，否则 `false`）；pairing / auth /
  ping / 重连路径未改，仍忽略返回值，未加任何 `state.authed` 前置。
- 三入口在未发送时调用 `reportUnsent()`：toast（`bad` 样式）+ 设置页「最近错误」同文案
  「连接断开，操作未提交，重连后请重试」；卡片不做乐观变更；列表行内回发、详情回发、独立
  composer 的输入文本只在真正发出后才清空；详情浮层只在动作真正发出后才关闭。
- 「禁用按钮 vs 点击后提示」择一：采用点击后提示（不引入按钮态与重连时的再启用逻辑）。
- 不做离线队列、自动重放、协议改动。

### focused 门禁（真实输出摘录）

```text
pnpm --config.verify-deps-before-run=false lint        → $ eslint .        exit 0
pnpm --config.verify-deps-before-run=false typecheck   → $ tsc --noEmit    exit 0
pnpm --config.verify-deps-before-run=false test:browser
 Test Files  2 passed (2)
      Tests  14 passed (14)      # browser.test.ts 6（含新增离线三入口用例）+ browser-ui.test.ts 8
   Duration  8.78s
```

新增用例 `断线时三入口动作不静默：反馈可见、卡片不变、输入保留、详情不关` 逐入口断言：
(a) toast 与 `#last-error` 出现失败文案（每次点击前先隐藏旧 toast，避免沿用上一条反馈）；
(b) `.activity h3` 仍为原卡片且计数为 1；(c) 行内 / 详情 / composer 输入值保留；
(d) `#detail` 保持可见；重启网关后 composer 保留文本直接重发入 `test-inbox`，标已读重试后
卡片按权威状态消失。既有离线用例（服务端离线变更后 sync、双 context 收敛）保持通过。

### 浏览器证据（脚本驱动的真实 Chromium + 真实网关，非人工手测）

脚本：会话 scratchpad `evidence/f1-offline-evidence.ts`（in-process `Gateway`，`ntfy: null`、
`callback: null`，不触碰真实 ntfy topic）。截图 14 张 + `steps.json` 落
`docs/private/w-fix/f1-offline-2026-09-02/`（gitignored；含测试设备 id 与 correlation_id，
不含 token）。步骤与结果：

| 步骤 | 结果（来自 steps.json） | 截图 |
|---|---|---|
| 两个独立 context（surface A/B）配对并收显同一事项 | 均可见 | 01 |
| `gateway.stop()` | A 顶栏「已断开，正在重连」 | 02 |
| A 列表：填回发文本 → 标为已读 / 回发 / 关闭 | 三次均 toast「连接断开，操作未提交，重连后请重试」，卡片仍在、计数 1、回发文本保留 | 03-05 |
| A 详情：填回发文本 → 回发 / 标为已读 / 关闭 | 三次均反馈，`detailOpen=true`，文本保留，卡片仍在 | 06-08 |
| A 独立 composer 回发 | 反馈出现，输入保留 | 09 |
| 设置页「最近错误」 | 同文案 | 10 |
| 同端口重启网关 | A/B 434 ms 内重连，卡片仍在，composer 文本保留 | 11 |
| composer 重试 | `test-inbox` 收到，输入清空 | 12 |
| A 标为已读重试 | A 65 ms 清空，**B 67 ms 收敛为 0** | 13-14 |

已核对截图 03/07/14 与上表一致。

### 观察（不在 F1 范围，记 Deferred P2 候选，不当轮修）

- 列表卡片的行内回发输入在每次 `sync` / `activity.*` 触发的 `renderInbox()` 重绘时被重建，
  重连后（以及在线期间任何事项更新时）正在输入的文本都会丢失（`listReplyAfterSync=""`）。
  这是与 `send()` 无关的既有渲染行为；F1 只保证失败时刻不清空。详情浮层与独立 composer
  的输入为静态节点，不受影响。

## 2. F2 · Tab5 行内时间本地化

改动文件：`firmware/tab5/main/Kconfig.projbuild`、`firmware/tab5/main/octo_ui.c`、
`firmware/tab5/README.md`。

- `OCTO_TZ_OFFSET_MINUTES`：int，默认 480，`range -720 840`，help 说明只影响显示、
  存储与协议保持 UTC；
- `octo_local_hhmm()`（`#if CONFIG_OCTO_UI_STAGE_FULL` 内）：仅当 `T` 在第 11 位、第 14 位
  为 `:`、末尾为 `Z` 且 HH/MM 为合法数字时换算，跨日与负值回绕到 0..1439；其余返回 false，
  行内回退显示原串（长度足够时仍取第 11 字符起的后缀，同时修掉原来对短串 `+11` 的越界读）；
- 详情页时间保持 ISO 原文，尾随 `Z` 时追加 ` UTC` 标注；
- README §2 增加该 menuconfig 项说明，§3.5「UTC HH:MM」改为「按 `OCTO_TZ_OFFSET_MINUTES`
  换算的本地 HH:MM（默认 +480）」。

### 换算函数自测（宿主 `cc -std=c11 -Wall -Wextra -Werror`，函数体由 `octo_ui.c` 标记段抽取）

```text
PASS  2026-09-02T23:30:00.000Z      +480 -> 07:30
PASS  2026-09-02T03:00:00.000Z      -480 -> 19:00
PASS  2026-09-02T00:10:00.000Z       -30 -> 23:40
PASS  2026-09-02T23:59:00.000Z      +840 -> 13:59
PASS  2026-09-02T00:00:00.000Z      -720 -> 12:00
PASS  2026-09-02T12:00:00.000Z        +0 -> 12:00
PASS  2026-09-02T23:30Z             +480 -> 07:30
PASS  2026-09-02T23:30:00+08:00 / -05:00、空格代 T、非数字、24:00、23:60、garbage、空串 -> 回退原串
failures=0
```

### 真实构建（ESP-IDF v5.5.5，构建目录 = manifest 目录）

```text
idf.py -B build-stage1-wfix -D SDKCONFIG=.../build-stage1-wfix/sdkconfig \
  -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.stage1" set-target esp32p4 build
=== stage1 exit=0 ===   octoooo_tab5.bin binary size 0xe40b0
idf.py -B build-stage2-wfix -D SDKCONFIG=.../build-stage2-wfix/sdkconfig \
  -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.stage2" set-target esp32p4 build
=== stage2 exit=0 ===   octoooo_tab5.bin binary size 0x159960
```

两次构建日志均含 `Building C object .../octo_ui.c.obj`，`main/octo_ui.c` 无 warning/error
（日志中的 warning 全部来自 managed_components）。两个生成的 `sdkconfig` 均含
`CONFIG_OCTO_TZ_OFFSET_MINUTES=480`，stage 选择分别为 MINIMAL / FULL。

manifest（`pnpm firmware:manifest`，同一目录，均 exit 0）与独立 `stat -f '%z'` /
`shasum -a 256` 对账一致：

| stage | binary bytes | binary SHA-256 | dependencies.lock SHA-256 |
| --- | ---: | --- | --- |
| p4-stage1 (`build-stage1-wfix`) | 934064 | `cd0b3752e1caec872ae70d1e85da7555f83d412dcb2aaf287c6a3baf77e4bb96` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |
| p4-stage2 (`build-stage2-wfix`) | 1415520 | `8e6023eef63d41173849dc6ce9001b0495a99f242086a00a326b4ece4a5e327b` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |

manifest 记录 commit `71135e33…`、`dirty: true`、ESP-IDF `5.5.5`，mode `0600`。

⚠️ **实机项照旧待 Tab5 到货**：行内时间上屏、详情 UTC 标注、触摸与回绕显示均未在硬件上
验证，本节只是构建级 + 宿主自测证据，不得报成端到端通过。

## 3. F3 · 契约文档诚实化注记

只编辑 `docs/contracts/README.md`，新增「实现现状注记（2026-09-02）」小节（三条：
acknowledged 死状态/死事件当前不产生、delivery 无 read 对应终态、正式裁决归 docs/05 §3.1-2）。

```text
shasum -a 256 docs/contracts/* 与 §0 基线程序化对比：
CHANGED docs/contracts/README.md                  bbb7175199d0 -> 7034126716cb
SAME    docs/contracts/activity.schema.json
SAME    docs/contracts/event-envelope.schema.json
SAME    docs/contracts/provider-inventory.schema.json

pnpm --config.verify-deps-before-run=false test:contracts   → exit 0
 Test Files  1 passed (1)
      Tests  21 passed (21)
```

## 3.5 2026-09-02 复审修正（Codex 零上下文评审 P1-WFIX-F2-RAW-FALLBACK）

首轮实施的行内回退分支取第 11 字符起的后缀（`raw + 11`），与 docs/17 F2「非 `Z` 后缀或格式异常
一律回退显示原串」不符（§2 首段的描述就是这一偏差）。修正：`octo_ui.c` 回退分支改为原样显示完整
`created_at`（宽度不够时由 LVGL 省略号截断，完整时间进详情），`firmware/tab5/README.md` §3.5 同步；
`octo_local_hhmm()` 与 Kconfig 未变。修正后在同一 `build-stage1-wfix` / `build-stage2-wfix` 目录
增量重建并重新生成 manifest（结果见下表；实机项照旧 ⚠️）：

```text
idf.py -B build-stage1-wfix build   → Building C object …/octo_ui.c.obj … octoooo_tab5.bin binary size 0xe40b0 … Project build complete.  === stage1 exit=0 ===
idf.py -B build-stage2-wfix build   → Building C object …/octo_ui.c.obj … octoooo_tab5.bin binary size 0x1598e0 … Project build complete. === stage2 exit=0 ===
pnpm firmware:manifest --stage p4-stage1 --build-dir firmware/tab5/build-stage1-wfix   → exit 0
pnpm firmware:manifest --stage p4-stage2 --build-dir firmware/tab5/build-stage2-wfix   → exit 0
```

旧 manifest 先重命名为 `octoooo-build-manifest.prev-<UTC>.json` 保留（manifest 写入是独占创建，不覆盖）。
新 manifest 记录 commit `71135e33…`、`dirty: true`、ESP-IDF `5.5.5`，mode `0600`，并与独立
`stat -f '%z'` / `shasum -a 256` 程序化对账一致：

| stage | binary bytes | binary SHA-256 | dependencies.lock SHA-256 |
| --- | ---: | --- | --- |
| p4-stage1 (`build-stage1-wfix`) | 934064 | `35d09d57deb7f52e0d975140379906b5d43539c60d92af5a7913de21ce2eaaaa` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |
| p4-stage2 (`build-stage2-wfix`) | 1415392 | `a84e732c0a67adefd36ad1605be3c977350c8f3f32bc56a97bda8bafe4c7b9b3` | `bd6973be36ac97b0b42666126357565828b5231d6f6acb30f59562cd49618b9c` |

（Stage 2 二进制比修正前小 128 字节：回退分支不再做 `strlen` 判断。实机行内显示仍 ⚠️ 待 Tab5 到货。）

## 4. 状态

- F1 / F2 / F3 focused 验收均通过；F2 实机项 ⚠️；
- 待办（本会话不做）：独立零上下文语义评审 → GREEN 后唯一一次完整 `pnpm gate`；
- 没做的事：未跑 `pnpm gate`；未做人工手测（浏览器证据为脚本驱动）；未触碰真实 ntfy；
  未改任何 schema JSON、WS 协议、`send()` 握手/心跳路径、固件 acknowledged 分支；未 commit。
